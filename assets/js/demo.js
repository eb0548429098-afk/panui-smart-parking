/* פנוי · live parking simulation (app page)
   Pure client-side, random data. DOM is built with createElementNS +
   textContent only — no innerHTML, so nothing here can inject markup. */
(function () {
  'use strict';

  var root = document.querySelector('[data-demo]');
  if (!root) return;

  var NS = 'http://www.w3.org/2000/svg';
  var svg = root.querySelector('[data-map]');
  var freeEl = root.querySelector('[data-free-count]');
  var occEl = root.querySelector('[data-occupancy]');
  var resultEl = root.querySelector('[data-result]');
  var logEl = root.querySelector('[data-log]');
  var findBtn = root.querySelector('[data-find]');
  var evFilter = root.querySelector('[data-filter="ev"]');
  var accFilter = root.querySelector('[data-filter="acc"]');
  var pauseEl = root.querySelector('[data-pause]');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var W = 800, H = 520;
  var HROADS = [{ y0: 150, y1: 210, c: 180, name: 'שד׳ הדקל' }, { y0: 360, y1: 420, c: 390, name: 'רח׳ התאנה' }];
  var VROADS = [{ x0: 200, x1: 260, c: 230, name: 'רח׳ האורן' }, { x0: 540, x1: 600, c: 570, name: 'רח׳ הזית' }];
  var CAR = { x: 60, y: 390 };
  var DEST = { x: 680, y: 285 };
  var M_PER_PX = 0.9;

  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function overlaps(a0, a1, ranges) {
    return ranges.some(function (r) { return a1 > r[0] && a0 < r[1]; });
  }
  // Secure random when available (not security-critical here, but no reason not to)
  function rand() {
    if (window.crypto && window.crypto.getRandomValues) {
      var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] / 4294967296;
    }
    return Math.random();
  }

  /* ---------- Build static map ---------- */
  el('rect', { x: 0, y: 0, width: W, height: H, 'class': 'map-block' }, svg);
  HROADS.forEach(function (r) {
    el('rect', { x: 0, y: r.y0, width: W, height: r.y1 - r.y0, 'class': 'map-road' }, svg);
    el('line', { x1: 0, y1: r.c, x2: W, y2: r.c, 'class': 'map-lane' }, svg);
  });
  VROADS.forEach(function (r) {
    el('rect', { x: r.x0, y: 0, width: r.x1 - r.x0, height: H, 'class': 'map-road' }, svg);
    el('line', { x1: r.c, y1: 0, x2: r.c, y2: H, 'class': 'map-lane' }, svg);
  });
  // street labels
  var lab1 = el('text', { x: 120, y: 140, 'class': 'map-label', 'text-anchor': 'middle' }, svg); lab1.textContent = HROADS[0].name;
  var lab2 = el('text', { x: 400, y: 350, 'class': 'map-label', 'text-anchor': 'middle' }, svg); lab2.textContent = HROADS[1].name;
  var lab3 = el('text', { x: 0, y: 0, 'class': 'map-label', 'text-anchor': 'middle', transform: 'translate(282 70) rotate(90)' }, svg); lab3.textContent = VROADS[0].name;
  var lab4 = el('text', { x: 0, y: 0, 'class': 'map-label', 'text-anchor': 'middle', transform: 'translate(622 470) rotate(90)' }, svg); lab4.textContent = VROADS[1].name;

  /* ---------- Generate spots ---------- */
  var spots = [];
  var xInter = VROADS.map(function (r) { return [r.x0 - 10, r.x1 + 10]; });
  var yInter = HROADS.map(function (r) { return [r.y0 - 10, r.y1 + 10]; });

  HROADS.forEach(function (r) {
    [r.y0 + 1, r.y1 - 13].forEach(function (y) {
      for (var x = 8; x + 32 <= W - 8; x += 40) {
        if (overlaps(x, x + 32, xInter)) continue;
        spots.push({ x: x, y: y, w: 32, h: 12, cx: x + 16, cy: y + 6, road: r, dir: 'h' });
      }
    });
  });
  VROADS.forEach(function (r) {
    [r.x0 + 1, r.x1 - 13].forEach(function (x) {
      for (var y = 8; y + 32 <= H - 8; y += 40) {
        if (overlaps(y, y + 32, yInter)) continue;
        spots.push({ x: x, y: y, w: 12, h: 32, cx: x + 6, cy: y + 16, road: r, dir: 'v' });
      }
    });
  });

  var spotLayer = el('g', {}, svg);
  spots.forEach(function (s, i) {
    s.id = 100 + i;
    s.free = rand() < 0.28;
    s.ev = i % 7 === 3;
    s.acc = i % 11 === 5;
    s.node = el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: 3, 'class': 'spot', tabindex: 0, role: 'button' }, spotLayer);
    s.node.addEventListener('click', function () { describe(s); });
    s.node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); describe(s); } });
    if (s.ev) el('circle', { cx: s.cx, cy: s.cy, r: 3, 'class': 'spot-ev', 'pointer-events': 'none' }, spotLayer);
    if (s.acc) {
      el('circle', { cx: s.cx, cy: s.cy, r: 3.5, 'class': 'spot-acc', 'pointer-events': 'none' }, spotLayer);
    }
  });

  // route, car, destination
  var route = el('polyline', { points: '', 'class': 'route' }, svg);
  el('circle', { cx: CAR.x, cy: CAR.y, r: 10, 'class': 'car-me-ring' }, svg);
  el('circle', { cx: CAR.x, cy: CAR.y, r: 8, 'class': 'car-me' }, svg);
  var pin = el('g', { transform: 'translate(' + DEST.x + ' ' + DEST.y + ')' }, svg);
  el('path', { d: 'M0 0c-9-12-14-18-14-25a14 14 0 0 1 28 0c0 7-5 13-14 25z', fill: '#ffffff' }, pin);
  el('circle', { cx: 0, cy: -25, r: 5, fill: '#0b0f14' }, pin);
  var destLabel = el('text', { x: 0, y: 16, 'text-anchor': 'middle', 'class': 'map-label', fill: '#ffffff' }, pin);
  destLabel.textContent = 'היעד שלך';

  /* ---------- State helpers ---------- */
  var target = null;

  function matchesFilters(s) {
    if (evFilter && evFilter.checked && !s.ev) return false;
    if (accFilter && accFilter.checked && !s.acc) return false;
    return true;
  }
  function paint(s) {
    var cls = 'spot ' + (s === target ? 'spot--target' : (s.free ? 'spot--free' : 'spot--taken'));
    if (!matchesFilters(s)) cls += ' spot--hidden';
    s.node.setAttribute('class', cls);
    s.node.setAttribute('aria-label', 'חניה ' + s.id + ' ב' + s.road.name + ' – ' + (s.free ? 'פנויה' : 'תפוסה'));
  }
  function paintAll() { spots.forEach(paint); updateCounts(); }
  function updateCounts() {
    var visible = spots.filter(matchesFilters);
    var free = visible.filter(function (s) { return s.free; }).length;
    freeEl.textContent = String(free);
    occEl.textContent = visible.length ? Math.round(100 * (1 - free / visible.length)) + '%' : '–';
  }
  function setResult(lines, found) {
    while (resultEl.firstChild) resultEl.removeChild(resultEl.firstChild);
    lines.forEach(function (line, i) {
      var d = document.createElement(i === 0 ? 'strong' : 'div');
      d.textContent = line;
      resultEl.appendChild(d);
      if (i === 0) resultEl.appendChild(document.createElement('br'));
    });
    resultEl.classList.toggle('is-found', !!found);
  }
  function log(text, free) {
    var li = document.createElement('li');
    var dot = document.createElement('span');
    dot.className = 'dot ' + (free ? 'dot--free' : 'dot--taken');
    li.appendChild(dot);
    li.appendChild(document.createTextNode(' ' + text));
    logEl.insertBefore(li, logEl.firstChild);
    while (logEl.children.length > 5) logEl.removeChild(logEl.lastChild);
  }

  /* ---------- Routing (simple grid routing along road centres) ---------- */
  function buildPath(s) {
    var pts = [[CAR.x, CAR.y]];
    var h2 = HROADS[1].c;
    if (s.dir === 'h' && s.road.c === h2) {
      pts.push([s.cx, h2]);
    } else if (s.dir === 'v') {
      pts.push([s.road.c, h2], [s.road.c, s.cy]);
    } else {
      var best = VROADS.reduce(function (a, b) {
        return Math.abs(CAR.x - a.c) + Math.abs(a.c - s.cx) <= Math.abs(CAR.x - b.c) + Math.abs(b.c - s.cx) ? a : b;
      });
      pts.push([best.c, h2], [best.c, s.road.c], [s.cx, s.road.c]);
    }
    pts.push([s.cx, s.cy]);
    return pts;
  }
  function pathLength(pts) {
    var len = 0;
    for (var i = 1; i < pts.length; i++) len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
    return len;
  }
  function walk(s) { return Math.round(Math.hypot(s.cx - DEST.x, s.cy - DEST.y) * M_PER_PX / 10) * 10; }

  function describe(s) {
    var status = s.free ? 'פנויה ✓' : 'תפוסה';
    var extras = [];
    if (s.ev) extras.push('עמדת טעינה');
    if (s.acc) extras.push('חניית נכים');
    setResult([
      'חניה #' + s.id + ' · ' + s.road.name,
      'סטטוס: ' + status + (extras.length ? ' · ' + extras.join(', ') : ''),
      'הליכה ליעד: כ־' + walk(s) + ' מ׳'
    ], s.free);
  }

  function findSpot(reason) {
    var candidates = spots.filter(function (s) { return s.free && matchesFilters(s); });
    if (!candidates.length) {
      target = null;
      route.setAttribute('points', '');
      setResult(['אין כרגע חניה פנויה שמתאימה לסינון', 'נודיע לך ברגע שתתפנה אחת 🔔'], false);
      paintAll();
      return;
    }
    candidates.sort(function (a, b) { return walk(a) - walk(b); });
    target = candidates[0];
    var pts = buildPath(target);
    route.setAttribute('points', pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' '));
    var drive = Math.round(pathLength(pts) * M_PER_PX / 10) * 10;
    var mins = Math.max(1, Math.round(drive / 250));
    setResult([
      (reason || 'נמצאה חניה!') + ' #' + target.id + ' · ' + target.road.name,
      'נסיעה: ' + drive + ' מ׳ (~' + mins + ' דק׳) · הליכה ליעד: ' + walk(target) + ' מ׳',
      'הסיכוי שתהיה פנויה כשתגיע: ' + (92 - Math.min(40, mins * 4)) + '%'
    ], true);
    paintAll();
  }

  /* ---------- Simulation loop ---------- */
  function tick() {
    if (pauseEl && pauseEl.checked) return;
    var flips = 1 + (rand() < 0.4 ? 1 : 0);
    for (var k = 0; k < flips; k++) {
      var s = spots[Math.floor(rand() * spots.length)];
      var change = s.free ? rand() < 0.55 : rand() < 0.25;
      if (!change) continue;
      s.free = !s.free;
      log('#' + s.id + ' ' + s.road.name + ' – ' + (s.free ? 'התפנתה' : 'נתפסה'), s.free);
      if (s === target && !s.free) {
        findSpot('החניה נתפסה – מצאנו חלופה:');
      } else {
        paint(s);
      }
    }
    updateCounts();
  }

  findBtn.addEventListener('click', function () { findSpot(); });
  [evFilter, accFilter].forEach(function (f) {
    if (f) f.addEventListener('change', function () {
      if (target && !matchesFilters(target)) { target = null; route.setAttribute('points', ''); }
      paintAll();
    });
  });

  paintAll();
  log('המערכת מחוברת · ' + spots.length + ' חיישנים פעילים', true);
  setInterval(tick, reduceMotion ? 3000 : 1200);
})();
