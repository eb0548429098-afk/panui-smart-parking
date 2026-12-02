/* פנוי · map engine (shared by the website demo and the phone app)
   Real Jerusalem city-centre streets from OpenStreetMap, simulated curb-side
   parking sensors along them, real one-way-aware routing (Dijkstra) on the street graph.
   Security: data is validated after load, nothing user-supplied is ever inserted as HTML. */
(function () {
  'use strict';

  // Official OSM tiles (free with attribution, light use). Darkened with a CSS filter on .pn-tiles.
  var TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';
  var COLORS = { free: '#22d17a', taken: '#ff5468', target: '#ffffff', mine: '#4cc3ff' };
  var SPACING = 7, END_GAP = 9, SIDE_OFFSET = 4.4, HALF_LEN = 2.5, SKIP = 0.3;
  var SPOT_MIN_ZOOM = 16;

  // Small seeded PRNG so spot ids/attributes are identical on every load (needed to restore "my parking").
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rand() {
    if (window.crypto && window.crypto.getRandomValues) { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] / 4294967296; }
    return Math.random();
  }

  /* -------- binary heap for Dijkstra -------- */
  function Heap() { this.a = []; }
  Heap.prototype.push = function (k, v) {
    var a = this.a; a.push([k, v]); var i = a.length - 1;
    while (i > 0) { var p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; var t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
  };
  Heap.prototype.pop = function () {
    var a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; var i = 0;
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; var t = a[m]; a[m] = a[i]; a[i] = t; i = m;
      }
    }
    return top;
  };
  Heap.prototype.size = function () { return this.a.length; };

  function validData(d) {
    return d && Array.isArray(d.names) && Array.isArray(d.ways) && Array.isArray(d.center) && d.center.length === 2 &&
      d.ways.every(function (w) {
        return Array.isArray(w) && w.length === 6 && typeof w[0] === 'number' && typeof w[2] === 'number' &&
          Array.isArray(w[4]) && Array.isArray(w[5]) && w[5].length === w[4].length * 2;
      });
  }

  function create(opts) {
    if (!window.L) return Promise.reject(new Error('Leaflet missing'));
    var L = window.L;
    var cb = function (name) { var f = opts[name]; return typeof f === 'function' ? f : function () {}; };

    return fetch(opts.dataUrl, { credentials: 'same-origin', cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('data ' + r.status); return r.json(); })
      .then(function (data) {
        if (!validData(data)) throw new Error('bad data');
        return build(data);
      });

    function build(data) {
      var lat0 = data.center[0], lon0 = data.center[1];
      var KX = 111320 * Math.cos(lat0 * Math.PI / 180), KY = 110540;
      var toXY = function (lat, lon) { return [(lon - lon0) * KX, (lat - lat0) * KY]; };
      var toLL = function (x, y) { return [lat0 + y / KY, lon0 + x / KX]; };
      var distLL = function (a, b) { var p = toXY(a[0], a[1]), q = toXY(b[0], b[1]); return Math.hypot(p[0] - q[0], p[1] - q[1]); };

      /* ---------- graph ---------- */
      var nodes = {};
      function node(id, lat, lon) {
        var n = nodes[id];
        if (!n) { var xy = toXY(lat, lon); n = nodes[id] = { id: id, lat: lat, lon: lon, x: xy[0], y: xy[1], out: [] }; }
        return n;
      }
      var prng = mulberry32(20261202);
      var spots = [];
      data.ways.forEach(function (w, wi) {
        var name = String(data.names[w[0]] || ''), cls = String(w[1]), ow = w[2], park = w[3] === 1, ids = w[4], c = w[5];
        var ns = ids.map(function (id, i) { return node(id, c[2 * i] / 1e5, c[2 * i + 1] / 1e5); });
        var slow = cls === 'living_street' ? 1.6 : cls === 'residential' ? 1.15 : 1;
        for (var i = 0; i < ns.length - 1; i++) {
          var a = ns[i], b = ns[i + 1], d = Math.hypot(b.x - a.x, b.y - a.y);
          if (ow >= 0) a.out.push({ to: b, d: d * slow });
          if (ow <= 0) b.out.push({ to: a, d: d * slow });
        }
        // No curb parking on the light-rail corridor (Jaffa Rd) or inside squares/roundabouts
        if (!park || !name || /^(יפו|כיכר|רחוב יפו)/.test(name)) return;
        // spots along the curb
        var sides = ow === 1 ? [1] : ow === -1 ? [-1] : [1, -1];
        var total = 0, segs = [];
        for (var k = 0; k < ns.length - 1; k++) {
          var L0 = Math.hypot(ns[k + 1].x - ns[k].x, ns[k + 1].y - ns[k].y);
          segs.push({ a: ns[k], b: ns[k + 1], s0: total, len: L0 }); total += L0;
        }
        if (total < 2 * END_GAP + SPACING) return;
        sides.forEach(function (side) {
          var si = 0;
          for (var s = END_GAP; s <= total - END_GAP; s += SPACING) {
            while (si < segs.length - 1 && s > segs[si].s0 + segs[si].len) si++;
            var sg = segs[si];
            if (prng() < SKIP || sg.len < 0.5) continue;
            var t = (s - sg.s0) / sg.len, ux = (sg.b.x - sg.a.x) / sg.len, uy = (sg.b.y - sg.a.y) / sg.len;
            var nx = uy * side, ny = -ux * side;
            var cx = sg.a.x + (sg.b.x - sg.a.x) * t + nx * SIDE_OFFSET, cy = sg.a.y + (sg.b.y - sg.a.y) * t + ny * SIDE_OFFSET;
            spots.push({
              id: 1000 + spots.length, name: name, way: wi,
              ll: toLL(cx, cy), a: toLL(cx - ux * HALF_LEN, cy - uy * HALF_LEN), b: toLL(cx + ux * HALF_LEN, cy + uy * HALF_LEN),
              node: side === 1 ? sg.a : sg.b,
              ev: prng() < 0.06, acc: prng() < 0.04,
              free: false, mine: false
            });
          }
        });
      });
      spots.forEach(function (s) { s.free = rand() < 0.24; });
      var byId = {};
      spots.forEach(function (s) { byId[s.id] = s; });

      /* ---------- map ---------- */
      var b = data.bbox;
      var map = L.map(opts.container, {
        center: opts.startCenter || data.center, zoom: opts.zoom || 17, minZoom: 15, maxZoom: 19,
        maxBounds: [[b[0] - 0.004, b[1] - 0.006], [b[2] + 0.004, b[3] + 0.006]], maxBoundsViscosity: 0.8,
        zoomControl: opts.zoomControl !== false, attributionControl: true, preferCanvas: false
      });
      map.attributionControl.setPrefix(false);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION, className: 'pn-tiles' }).addTo(map);

      var canvas = L.canvas({ padding: 0.3, tolerance: 5 });
      var spotLayer = L.layerGroup();
      var filters = { ev: false, acc: false };
      var target = null;
      var matches = function (s) { return (!filters.ev || s.ev) && (!filters.acc || s.acc); };
      function styleOf(s) {
        var col = s.mine ? COLORS.mine : s === target ? COLORS.target : s.free ? COLORS.free : COLORS.taken;
        var vis = s.mine || matches(s);
        return { color: col, opacity: vis ? (s.free || s.mine || s === target ? 0.95 : 0.38) : 0.06, weight: s === target || s.mine ? 8 : s.free ? 5 : 4 };
      }
      spots.forEach(function (s) {
        s.layer = L.polyline([s.a, s.b], L.extend({ renderer: canvas, lineCap: 'butt', interactive: true, bubblingMouseEvents: false }, styleOf(s)));
        s.layer.on('click', function () { cb('onSpotClick')(s); });
        spotLayer.addLayer(s.layer);
      });
      function restyle(s) { if (s.layer) s.layer.setStyle(styleOf(s)); }
      function restyleAll() { spots.forEach(restyle); }
      function syncZoom() {
        var show = map.getZoom() >= SPOT_MIN_ZOOM;
        if (show && !map.hasLayer(spotLayer)) map.addLayer(spotLayer);
        if (!show && map.hasLayer(spotLayer)) map.removeLayer(spotLayer);
        cb('onZoom')(show);
      }
      map.on('zoomend', syncZoom); syncZoom();

      // destination pin (pure CSS, no HTML injected)
      var dest = (opts.dest || data.center).slice();
      var destMarker = L.marker(dest, { icon: L.divIcon({ className: 'pn-pin', iconSize: [28, 38], iconAnchor: [14, 38] }), keyboard: false, interactive: false }).addTo(map);
      var walkCircle = L.circle(dest, { radius: 250, color: '#ffffff', weight: 1, opacity: 0.35, fillOpacity: 0.04, dashArray: '4 6', interactive: false }).addTo(map);

      // car
      var nodeList = Object.keys(nodes).map(function (k) { return nodes[k]; });
      function nearestNode(ll, needOut) {
        var p = toXY(ll[0], ll[1]), best = null, bd = Infinity;
        nodeList.forEach(function (n) { if (needOut && !n.out.length) return; var d = Math.hypot(n.x - p[0], n.y - p[1]); if (d < bd) { bd = d; best = n; } });
        return best;
      }
      var carNode = nearestNode(opts.carStart || data.center, true);
      var carLL = [carNode.lat, carNode.lon];
      var routeLine = L.polyline([], { color: '#4cc3ff', weight: 5, opacity: 0.95, dashArray: '10 9', className: 'pn-route', interactive: false }).addTo(map);
      var carMarker = L.circleMarker(carLL, { radius: 9, color: '#ffffff', weight: 3, fillColor: '#4cc3ff', fillOpacity: 1, className: 'pn-car', interactive: false }).addTo(map);

      /* ---------- routing ---------- */
      function dijkstra(src) {
        var dist = new Map(), prev = new Map(), h = new Heap();
        dist.set(src, 0); h.push(0, src);
        while (h.size()) {
          var top = h.pop(), d = top[0], u = top[1];
          if (d > dist.get(u)) continue;
          for (var i = 0; i < u.out.length; i++) {
            var e = u.out[i], nd = d + e.d;
            if (nd < (dist.has(e.to) ? dist.get(e.to) : Infinity)) { dist.set(e.to, nd); prev.set(e.to, u); h.push(nd, e.to); }
          }
        }
        return { dist: dist, prev: prev };
      }
      function pathTo(dj, n) {
        var out = [];
        for (var c = n; c; c = dj.prev.get(c)) out.push(c);
        return out.reverse();
      }
      function walkM(s) { return distLL(s.ll, dest); }

      function plan(fromNode, prefix) {
        var dj = dijkstra(fromNode);
        var c = spots.filter(function (s) { return s.free && matches(s) && dj.dist.has(s.node); });
        if (!c.length) return null;
        // score: walking matters most, driving distance a little
        c.sort(function (x, y) { return (walkM(x) + dj.dist.get(x.node) * 0.08) - (walkM(y) + dj.dist.get(y.node) * 0.08); });
        var s = c[0];
        var ns = pathTo(dj, s.node);
        var lls = (prefix || []).concat(ns.map(function (n) { return [n.lat, n.lon]; }));
        lls.push(s.ll);
        return { spot: s, nodes: ns, lls: lls, driveM: dj.dist.get(s.node) + distLL([s.node.lat, s.node.lon], s.ll) };
      }

      /* ---------- driving ---------- */
      var parked = null, driving = null, route = null;
      function setTarget(r) {
        var old = target; target = r ? r.spot : null; route = r;
        if (old) restyle(old);
        if (target) restyle(target);
        routeLine.setLatLngs(r ? r.lls : []);
      }
      function find() {
        if (parked || driving) return null;
        var r = plan(carNode, [carLL]);
        setTarget(r);
        if (r) map.fitBounds(L.latLngBounds(r.lls.concat([dest])).pad(0.25), { maxZoom: 18 });
        return r;
      }
      function drive() {
        if (!route || driving || parked) return false;
        var pts = route.lls.map(function (ll) { return toXY(ll[0], ll[1]); });
        driving = { pts: pts, i: 1, x: pts[0][0], y: pts[0][1], last: null, nodes: route.nodes, spot: route.spot };
        requestAnimationFrame(step);
        return true;
      }
      function remaining() {
        var d = 0, x = driving.x, y = driving.y;
        for (var i = driving.i; i < driving.pts.length; i++) { d += Math.hypot(driving.pts[i][0] - x, driving.pts[i][1] - y); x = driving.pts[i][0]; y = driving.pts[i][1]; }
        return d;
      }
      function step(ts) {
        if (!driving) return;
        if (driving.last === null) driving.last = ts;
        var dt = Math.min(0.5, (ts - driving.last) / 1000); driving.last = ts;
        var move = (opts.fast && opts.fast() ? 160 : 70) * dt;
        while (move > 0 && driving.i < driving.pts.length) {
          var p = driving.pts[driving.i], dx = p[0] - driving.x, dy = p[1] - driving.y, d = Math.hypot(dx, dy);
          if (d <= move) { driving.x = p[0]; driving.y = p[1]; move -= d; driving.i++; }
          else { driving.x += dx / d * move; driving.y += dy / d * move; move = 0; }
        }
        carLL = toLL(driving.x, driving.y);
        carMarker.setLatLng(carLL);
        var rest = [carLL].concat(driving.pts.slice(driving.i).map(function (q) { return toLL(q[0], q[1]); }));
        routeLine.setLatLngs(rest);
        if (opts.follow !== false && !map.getBounds().pad(-0.15).contains(carLL)) map.panTo(carLL, { animate: true, duration: 0.4 });
        cb('onDrive')(remaining());
        if (driving.i >= driving.pts.length) { arrive(); return; }
        requestAnimationFrame(step);
      }
      function nextNodeIndex() {
        // index (in route.nodes) of the next node the car will reach; pts[0] is the start position, pts[k] = nodes[k-1]
        return Math.min(driving.nodes.length - 1, Math.max(0, driving.i - 1));
      }
      function reroute() {
        var from = driving.nodes[nextNodeIndex()];
        var r = plan(from, [carLL]);
        if (!r) { driving = null; setTarget(null); cb('onNoSpot')(); return; }
        setTarget(r);
        var pts = r.lls.map(function (ll) { return toXY(ll[0], ll[1]); });
        driving.pts = pts; driving.i = 1; driving.x = pts[0][0]; driving.y = pts[0][1]; driving.nodes = r.nodes; driving.spot = r.spot;
        cb('onReroute')(r.spot);
      }
      function arrive() {
        var s = driving.spot;
        if (!s.free) { reroute(); if (driving) requestAnimationFrame(step); return; }
        driving = null;
        s.free = false; s.mine = true; parked = s; carNode = s.node; carLL = s.ll.slice();
        carMarker.setLatLng(carLL);
        setTarget(null);
        restyle(s);
        cb('onArrive')(s);
        cb('onCounts')(counts());
      }
      function unpark() {
        if (!parked) return;
        var s = parked; parked = null; s.mine = false; s.free = true; restyle(s);
        carLL = [s.node.lat, s.node.lon]; carMarker.setLatLng(carLL);
        cb('onCounts')(counts());
      }
      function restoreParked(id) {
        var s = byId[id];
        if (!s) return false;
        s.mine = true; s.free = false; parked = s; carNode = s.node; carLL = s.ll.slice();
        carMarker.setLatLng(carLL); restyle(s);
        return true;
      }

      /* ---------- simulation ---------- */
      var flipsPerTick = Math.max(3, Math.round(spots.length / 350));
      function tick() {
        if (opts.paused && opts.paused()) return;
        for (var k = 0; k < flipsPerTick; k++) {
          var s = spots[Math.floor(rand() * spots.length)];
          if (s.mine) continue;
          if (s.free ? rand() < 0.5 : rand() < 0.19) {
            s.free = !s.free; restyle(s);
            cb('onSpotEvent')(s);
            if (s === target && !s.free) {
              if (driving) reroute();
              else { var r = plan(carNode, [carLL]); setTarget(r); cb('onTargetLost')(r); }
            }
          }
        }
        cb('onCounts')(counts());
      }
      var timer = null;
      function restartSim() { clearInterval(timer); timer = setInterval(tick, opts.fast && opts.fast() ? 350 : 900); }
      restartSim();

      function counts() {
        var vis = spots.filter(matches), free = 0, near = 0;
        vis.forEach(function (s) { if (s.free) { free++; if (walkM(s) <= 250) near++; } });
        return { total: vis.length, free: free, near: near };
      }
      function setDest(ll) {
        dest = [ll[0], ll[1]];
        destMarker.setLatLng(dest); walkCircle.setLatLng(dest);
        if (!driving) setTarget(null);
        cb('onCounts')(counts());
      }
      if (opts.tapToSetDest !== false) {
        map.on('click', function (e) { if (driving) return; setDest([e.latlng.lat, e.latlng.lng]); cb('onDest')(dest); });
      }

      function streets() {
        var m = {};
        spots.forEach(function (s) { var o = m[s.name] || (m[s.name] = { name: s.name, total: 0, free: 0 }); o.total++; if (s.free) o.free++; });
        return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b2) { return b2.total - a.total; });
      }

      cb('onCounts')(counts());

      return {
        map: map, spots: spots,
        find: find, drive: drive, unpark: unpark, restoreParked: restoreParked,
        setDest: setDest, getDest: function () { return dest.slice(); },
        setFilters: function (f) {
          filters.ev = !!f.ev; filters.acc = !!f.acc;
          if (target && !matches(target) && !driving) setTarget(null);
          restyleAll(); cb('onCounts')(counts());
        },
        restartSim: restartSim, counts: counts, streets: streets,
        walkM: walkM, getSpot: function (id) { return byId[id] || null; },
        isDriving: function () { return !!driving; }, parked: function () { return parked; },
        focus: function (ll, z) { map.setView(ll, z || 18, { animate: true }); },
        carLatLng: function () { return carLL.slice(); },
        invalidate: function () { map.invalidateSize(); }
      };
    }
  }

  window.PanuiEngine = { create: create };
})();
