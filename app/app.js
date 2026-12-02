/* פנוי · mobile app (PWA) — demo build with simulated sensor data.
   Security: strict mode, DOM built only with createElement(NS)/textContent,
   stored data is validated on read, nothing is sent to any server. */
(function () {
  'use strict';

  /* ================= helpers ================= */
  var NS = 'http://www.w3.org/2000/svg';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function svgEl(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function rand() {
    if (window.crypto && window.crypto.getRandomValues) { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] / 4294967296; }
    return Math.random();
  }
  var store = {
    get: function (key, fallback, validate) {
      try {
        var raw = window.localStorage.getItem('panui.' + key);
        if (raw === null) return fallback;
        var v = JSON.parse(raw);
        return validate && !validate(v) ? fallback : v;
      } catch (e) { return fallback; }
    },
    set: function (key, v) { try { window.localStorage.setItem('panui.' + key, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
    clear: function () {
      try { Object.keys(window.localStorage).forEach(function (k) { if (k.indexOf('panui.') === 0) window.localStorage.removeItem(k); }); } catch (e) { /* ignore */ }
    }
  };
  var isBool = function (v) { return typeof v === 'boolean'; };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ================= settings ================= */
  var settings = {
    ev: store.get('ev', false, isBool),
    acc: store.get('acc', false, isBool),
    vibrate: store.get('vibrate', true, isBool),
    fast: store.get('fast', false, isBool)
  };

  /* ================= city model ================= */
  var W = 400, H = 700, HALF = 25, M_PER_PX = 1.1;
  var HROADS = [{ c: 150, name: 'שד׳ הדקל' }, { c: 360, name: 'רח׳ התאנה' }, { c: 570, name: 'רח׳ הרימון' }];
  var VROADS = [{ c: 110, name: 'רח׳ האורן' }, { c: 290, name: 'רח׳ הזית' }];
  HROADS.forEach(function (r, i) { r.key = 'h' + i; r.type = 'h'; });
  VROADS.forEach(function (r, i) { r.key = 'v' + i; r.type = 'v'; });
  var ROADS = HROADS.concat(VROADS);

  var svg = $('[data-map]');
  svgEl('rect', { x: 0, y: 0, width: W, height: H, 'class': 'm-block' }, svg);
  HROADS.forEach(function (r) {
    svgEl('rect', { x: 0, y: r.c - HALF, width: W, height: HALF * 2, 'class': 'm-road' }, svg);
    svgEl('line', { x1: 0, y1: r.c, x2: W, y2: r.c, 'class': 'm-lane' }, svg);
  });
  VROADS.forEach(function (r) {
    svgEl('rect', { x: r.c - HALF, y: 0, width: HALF * 2, height: H, 'class': 'm-road' }, svg);
    svgEl('line', { x1: r.c, y1: 0, x2: r.c, y2: H, 'class': 'm-lane' }, svg);
  });
  HROADS.forEach(function (r) {
    var t = svgEl('text', { x: 200, y: r.c - HALF - 8, 'text-anchor': 'middle', 'class': 'm-label' }, svg); t.textContent = r.name;
  });
  VROADS.forEach(function (r, i) {
    var y = i === 0 ? 470 : 250;
    var t = svgEl('text', { x: 0, y: 0, 'text-anchor': 'middle', 'class': 'm-label', transform: 'translate(' + (r.c + HALF + 14) + ' ' + y + ') rotate(90)' }, svg); t.textContent = r.name;
  });

  // spots
  var spots = [];
  function blocked(a0, a1, roads) { return roads.some(function (r) { return a1 > r.c - HALF - 8 && a0 < r.c + HALF + 8; }); }
  HROADS.forEach(function (r) {
    [r.c - HALF + 1, r.c + HALF - 12].forEach(function (y) {
      for (var x = 6; x + 30 <= W - 6; x += 37) {
        if (blocked(x, x + 30, VROADS)) continue;
        spots.push({ x: x, y: y, w: 30, h: 11, cx: x + 15, cy: y + 5.5, road: r });
      }
    });
  });
  VROADS.forEach(function (r) {
    [r.c - HALF + 1, r.c + HALF - 12].forEach(function (x) {
      for (var y = 6; y + 30 <= H - 6; y += 37) {
        if (blocked(y, y + 30, HROADS)) continue;
        spots.push({ x: x, y: y, w: 11, h: 30, cx: x + 5.5, cy: y + 15, road: r });
      }
    });
  });
  var spotLayer = svgEl('g', {}, svg);
  spots.forEach(function (s, i) {
    s.id = 200 + i;
    s.free = rand() < 0.27;
    s.ev = i % 7 === 2;
    s.acc = i % 12 === 7;
    s.node = svgEl('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: 3, 'class': 'spot', tabindex: 0, role: 'button' }, spotLayer);
    s.node.addEventListener('click', function (e) { e.stopPropagation(); showSpot(s); });
    s.node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showSpot(s); } });
    if (s.ev) svgEl('circle', { cx: s.cx, cy: s.cy, r: 3, 'class': 's-ev' }, spotLayer);
    if (s.acc) svgEl('circle', { cx: s.cx, cy: s.cy, r: 3.5, 'class': 's-acc' }, spotLayer);
  });
  var spotById = {};
  spots.forEach(function (s) { spotById[s.id] = s; });

  var routeEl = svgEl('polyline', { points: '', 'class': 'route' }, svg);
  var pinEl = svgEl('g', { 'class': 'pin' }, svg);
  svgEl('path', { d: 'M0 0c-8-11-13-16-13-23a13 13 0 0 1 26 0c0 7-5 12-13 23z' }, pinEl);
  svgEl('circle', { cx: 0, cy: -23, r: 4.5 }, pinEl);
  var carRing = svgEl('circle', { r: 10, 'class': 'car-ring' }, svg);
  var carEl = svgEl('circle', { r: 8, 'class': 'car' }, svg);

  /* ================= state ================= */
  var car = { x: 30, y: HROADS[2].c };
  var dest = { x: 345, y: 255 };
  var target = null;
  var driving = null;
  var parked = store.get('parked', null, function (v) {
    return v && typeof v.id === 'number' && spotById[v.id] && typeof v.since === 'number' && v.since <= Date.now();
  });
  var watched = store.get('watched', ['h0'], function (v) {
    return Array.isArray(v) && v.every(function (k) { return typeof k === 'string' && ROADS.some(function (r) { return r.key === k; }); });
  });
  var unread = 0;

  if (parked) {
    var ps = spotById[parked.id];
    ps.free = false; ps.mine = true;
    car.x = ps.cx; car.y = ps.cy;
  }

  function placeCar() { carEl.setAttribute('cx', car.x); carEl.setAttribute('cy', car.y); carRing.setAttribute('cx', car.x); carRing.setAttribute('cy', car.y); }
  function placePin() { pinEl.setAttribute('transform', 'translate(' + dest.x + ' ' + dest.y + ')'); }
  placeCar(); placePin();

  /* ================= rendering ================= */
  function matches(s) { return (!settings.ev || s.ev) && (!settings.acc || s.acc); }
  function paint(s) {
    var c = 'spot ';
    if (s.mine) c += 'spot--mine';
    else if (s === target) c += 'spot--target';
    else c += s.free ? 'spot--free' : 'spot--taken';
    if (!matches(s) && !s.mine) c += ' spot--hidden';
    s.node.setAttribute('class', c);
    s.node.setAttribute('aria-label', 'חניה ' + s.id + ' ב' + s.road.name + ' – ' + (s.mine ? 'החניה שלך' : s.free ? 'פנויה' : 'תפוסה'));
  }
  function counts() {
    var vis = spots.filter(matches);
    var free = vis.filter(function (s) { return s.free; }).length;
    $('[data-free]').textContent = String(free);
    $('[data-occ]').textContent = vis.length ? Math.round(100 * (1 - free / vis.length)) + '%' : '–';
  }
  function paintAll() { spots.forEach(paint); counts(); }
  $('[data-sensors]').textContent = spots.length + ' חיישנים מחוברים';

  var sheet = $('[data-sheet]'), sheetTitle = $('[data-sheet-title]'), sheetText = $('[data-sheet-text]');
  var findBtn = $('[data-find]'), goBtn = $('[data-go]');
  function setSheet(title, text, found) {
    sheetTitle.textContent = title;
    sheetText.textContent = text;
    sheet.classList.toggle('is-found', !!found);
  }

  var toastEl = $('[data-toast]'), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 3200);
  }

  /* ================= routing (grid streets) ================= */
  function snap(p) {
    var best = null;
    ROADS.forEach(function (r) {
      var d = r.type === 'h' ? Math.abs(p.y - r.c) : Math.abs(p.x - r.c);
      if (!best || d < best.d) best = { d: d, r: r };
    });
    return best.r.type === 'h' ? { x: p.x, y: best.r.c, road: best.r } : { x: best.r.c, y: p.y, road: best.r };
  }
  function len(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
    return L;
  }
  function routeFromH(px, hy, s) {           // start on a horizontal road at (px, hy)
    if (s.road.type === 'h') {
      if (s.road.c === hy) return [[s.cx, hy]];
      var bestPts = null;
      VROADS.forEach(function (v) {
        var p = [[v.c, hy], [v.c, s.road.c], [s.cx, s.road.c]];
        if (!bestPts || len([[px, hy]].concat(p)) < len([[px, hy]].concat(bestPts))) bestPts = p;
      });
      return bestPts;
    }
    return [[s.road.c, hy], [s.road.c, s.cy]];
  }
  function buildRoute(from, s) {
    var st = snap(from);
    var start = [[from.x, from.y], [st.x, st.y]];
    var best = null;
    var consider = function (pts) { if (!best || len(pts) < len(best)) best = pts; };
    if (st.road.type === 'h') {
      consider(start.concat(routeFromH(st.x, st.y, s)));
    } else {
      if (s.road === st.road) consider(start.concat([[st.x, s.cy]]));
      HROADS.forEach(function (h) { consider(start.concat([[st.x, h.c]], routeFromH(st.x, h.c, s))); });
    }
    best.push([s.cx, s.cy]);
    return best;
  }
  function walkM(s) { return Math.round(Math.hypot(s.cx - dest.x, s.cy - dest.y) * M_PER_PX / 10) * 10; }

  /* ================= actions ================= */
  function showSpot(s) {
    var tags = [];
    if (s.ev) tags.push('עמדת טעינה ⚡');
    if (s.acc) tags.push('חניית נכים ♿');
    setSheet('חניה #' + s.id + ' · ' + s.road.name,
      (s.mine ? 'זו החניה שלך 🚙' : s.free ? 'פנויה עכשיו ✓' : 'תפוסה כרגע') +
      (tags.length ? ' · ' + tags.join(' · ') : '') + ' · ' + walkM(s) + ' מ׳ מהיעד', s.free);
    if (s.free && !driving && !parked) { setTarget(s); }
  }

  function setTarget(s, prefix) {
    target = s;
    var pts = buildRoute(car, s);
    routeEl.setAttribute('points', pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' '));
    var drive = Math.round(len(pts) * M_PER_PX / 10) * 10;
    var mins = Math.max(1, Math.round(drive / 250));
    setSheet((prefix || 'נמצאה חניה!') + ' #' + s.id + ' · ' + s.road.name,
      'נסיעה ' + drive + ' מ׳ (~' + mins + ' דק׳) · הליכה ליעד ' + walkM(s) + ' מ׳ · סיכוי שתישאר פנויה ' + (93 - Math.min(40, mins * 4)) + '%', true);
    goBtn.hidden = false;
    paintAll();
    return pts;
  }

  function findParking(prefix) {
    if (parked) { toast('אתם כבר חונים. סיימו את החניה בלשונית "החניה שלי".'); return; }
    var c = spots.filter(function (s) { return s.free && matches(s); });
    if (!c.length) {
      target = null; routeEl.setAttribute('points', ''); goBtn.hidden = true;
      setSheet('אין כרגע חניה מתאימה', 'נעדכן אתכם ברגע שתתפנה אחת. אפשר גם להפעיל התראה לרחוב בלשונית "התראות".', false);
      paintAll(); return;
    }
    c.sort(function (a, b) { return walkM(a) - walkM(b); });
    setTarget(c[0], prefix);
  }

  function startDriving() {
    if (!target) return;
    var pts = buildRoute(car, target);
    driving = { pts: pts, i: 1, last: null };
    goBtn.hidden = true;
    findBtn.disabled = true;
    hideHint();
    sheetText.textContent = 'מנווט… בעוד ' + Math.round(len(pts) * M_PER_PX) + ' מ׳ החניה מימין 🔊';
    if (reduceMotion) { car.x = target.cx; car.y = target.cy; placeCar(); arrive(); return; }
    requestAnimationFrame(step);
  }
  function step(ts) {
    if (!driving) return;
    if (driving.last === null) driving.last = ts;
    var dt = Math.min(0.12, (ts - driving.last) / 1000); driving.last = ts;
    var speed = settings.fast ? 260 : 150;
    var move = speed * dt;
    while (move > 0 && driving.i < driving.pts.length) {
      var p = driving.pts[driving.i];
      var dx = p[0] - car.x, dy = p[1] - car.y, d = Math.abs(dx) + Math.abs(dy);
      if (d <= move) { car.x = p[0]; car.y = p[1]; move -= d; driving.i++; }
      else { car.x += Math.sign(dx) * Math.min(Math.abs(dx), move); car.y += Math.sign(dy) * Math.min(Math.abs(dy), move); move = 0; }
    }
    placeCar();
    var remaining = len([[car.x, car.y]].concat(driving.pts.slice(driving.i)));
    routeEl.setAttribute('points', [[car.x, car.y]].concat(driving.pts.slice(driving.i)).map(function (q) { return q[0] + ',' + q[1]; }).join(' '));
    sheetText.textContent = 'מנווט… עוד ' + Math.round(remaining * M_PER_PX / 10) * 10 + ' מ׳ 🔊';
    if (driving.i >= driving.pts.length) { arrive(); return; }
    requestAnimationFrame(step);
  }
  function arrive() {
    var s = target;
    driving = null; findBtn.disabled = false; routeEl.setAttribute('points', '');
    if (!s.free) { findParking('החניה נתפסה ממש לפני – הנה חלופה:'); return; }
    s.free = false; s.mine = true; target = null;
    parked = { id: s.id, since: Date.now() };
    store.set('parked', parked);
    setSheet('חנית! 🎉', 'חניה #' + s.id + ' ב' + s.road.name + '. שמרנו את המיקום והפעלנו טיימר בלשונית "החניה שלי".', true);
    buzz([60, 40, 60]);
    toast('החניה נשמרה ✓');
    paintAll(); renderParked();
  }

  function unpark() {
    if (!parked) return;
    var s = spotById[parked.id];
    s.mine = false; s.free = true;
    parked = null; store.set('parked', null);
    var st = snap(car); car.x = st.x; car.y = st.y; placeCar();
    paintAll(); renderParked();
    toast('המקום פונה – נהג אחר כבר רואה אותו ירוק 💚');
    setSheet('לאן נוסעים?', 'הקישו על המפה כדי לבחור יעד חדש.', false);
  }

  /* ================= map taps (choose destination) ================= */
  var hint = $('[data-hint]');
  function hideHint() { hint.classList.add('is-gone'); }
  svg.addEventListener('click', function (e) {
    if (driving) return;
    var m = svg.getScreenCTM();
    if (!m) return;
    var pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    var p = pt.matrixTransform(m.inverse());
    dest.x = Math.max(14, Math.min(W - 14, p.x));
    dest.y = Math.max(28, Math.min(H - 4, p.y));
    placePin(); hideHint();
    target = null; routeEl.setAttribute('points', ''); goBtn.hidden = true; paintAll();
    setSheet('יעד חדש נבחר 📍', parked ? 'אתם חונים כרגע. כדי לחפש חניה חדשה – סיימו את החניה הנוכחית.' : 'לחצו "מצא לי חניה" כדי למצוא את החניה הפנויה הקרובה ביותר ליעד.', false);
  });
  findBtn.addEventListener('click', function () { hideHint(); findParking(); });
  goBtn.addEventListener('click', startDriving);

  /* ================= simulation ================= */
  function tick() {
    var n = 1 + (rand() < 0.45 ? 1 : 0);
    for (var k = 0; k < n; k++) {
      var s = spots[Math.floor(rand() * spots.length)];
      if (s.mine) continue;
      var change = s.free ? rand() < 0.5 : rand() < 0.24;
      if (!change) continue;
      s.free = !s.free;
      paint(s);
      if (s.free && watched.indexOf(s.road.key) !== -1 && matches(s)) notifyFree(s);
      if (s === target && !s.free) {
        if (driving) {
          var pts = buildRoute(car, s); // keep heading there; re-plan below
          var alt = spots.filter(function (x) { return x.free && matches(x); }).sort(function (a, b) { return walkM(a) - walkM(b); })[0];
          if (alt) { target = alt; driving.pts = buildRoute(car, alt); driving.i = 1; toast('החניה נתפסה – מנתבים מחדש לחניה #' + alt.id); paintAll(); }
          else { driving.pts = pts; }
        } else {
          findParking('החניה נתפסה – מצאנו חלופה:');
        }
      }
    }
    counts();
  }
  var tickTimer = null;
  function restartSim() { clearInterval(tickTimer); tickTimer = setInterval(tick, settings.fast ? 500 : 1300); }

  /* ================= alerts ================= */
  var feed = $('[data-feed]'), badge = $('[data-badge]');
  function buzz(pattern) { if (settings.vibrate && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* ignore */ } } }
  function notifyFree(s) {
    if (feed.firstElementChild && feed.firstElementChild.classList.contains('muted')) feed.removeChild(feed.firstElementChild);
    var li = document.createElement('li');
    var dot = document.createElement('span'); dot.className = 'dot dot--free';
    var txt = document.createElement('span'); txt.textContent = 'התפנתה חניה #' + s.id + ' ב' + s.road.name;
    var t = document.createElement('time'); t.textContent = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    li.appendChild(dot); li.appendChild(txt); li.appendChild(t);
    feed.insertBefore(li, feed.firstChild);
    while (feed.children.length > 12) feed.removeChild(feed.lastChild);
    if (currentTab !== 'alerts') { unread++; badge.textContent = String(unread); badge.hidden = false; }
    if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification('פנוי · התפנתה חניה', { body: s.road.name + ' – חניה #' + s.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'panui-free', renotify: true });
      }).catch(function () { /* ignore */ });
    }
  }
  function renderStreets() {
    var ul = $('[data-streets]');
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    ROADS.forEach(function (r) {
      var li = document.createElement('li');
      var info = document.createElement('div');
      var name = document.createElement('div'); name.textContent = r.name;
      var meta = document.createElement('div'); meta.className = 'street-meta';
      var freeHere = spots.filter(function (s) { return s.road === r && s.free; }).length;
      meta.textContent = freeHere + ' פנויות כרגע';
      info.appendChild(name); info.appendChild(meta);
      var sw = document.createElement('span'); sw.className = 'switch';
      var input = document.createElement('input'); input.type = 'checkbox'; input.checked = watched.indexOf(r.key) !== -1;
      input.setAttribute('aria-label', 'התראה כשמתפנה חניה ב' + r.name);
      input.addEventListener('change', function () {
        watched = watched.filter(function (k) { return k !== r.key; });
        if (input.checked) watched.push(r.key);
        store.set('watched', watched);
        toast(input.checked ? 'נודיע כשתתפנה חניה ב' + r.name : 'ההתראה ל' + r.name + ' בוטלה');
      });
      var track = document.createElement('span'); track.className = 'track';
      sw.appendChild(input); sw.appendChild(track);
      li.appendChild(info); li.appendChild(sw);
      ul.appendChild(li);
    });
  }
  var permBtn = $('[data-notif-perm]');
  if (!('Notification' in window)) permBtn.hidden = true;
  permBtn.addEventListener('click', function () {
    Notification.requestPermission().then(function (p) {
      toast(p === 'granted' ? 'התראות מערכת הופעלו ✓' : 'ההתראות לא אושרו – אפשר לשנות בהגדרות הדפדפן');
    });
  });

  /* ================= parked view ================= */
  var timerEl = $('[data-timer]');
  function renderParked() {
    $('[data-parked-empty]').hidden = !!parked;
    $('[data-parked-card]').hidden = !parked;
    if (!parked) return;
    var s = spotById[parked.id];
    $('[data-parked-street]').textContent = s.road.name;
    $('[data-parked-spot]').textContent = 'חניה #' + s.id + (s.ev ? ' · עמדת טעינה' : '') + ' · מאז ' + new Date(parked.since).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    updateTimer();
  }
  function updateTimer() {
    if (!parked) return;
    var sec = Math.max(0, Math.floor((Date.now() - parked.since) / 1000));
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    timerEl.textContent = pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor(sec / 60) % 60) + ':' + pad(sec % 60);
  }
  setInterval(updateTimer, 1000);
  $('[data-unpark]').addEventListener('click', unpark);
  $('[data-show-car]').addEventListener('click', function () {
    switchTab('map');
    var s = spotById[parked.id];
    showSpot(s);
    carRing.setAttribute('r', '16');
    setTimeout(function () { carRing.setAttribute('r', '10'); }, 2500);
  });

  /* ================= settings view ================= */
  $$('[data-set]').forEach(function (input) {
    var key = input.getAttribute('data-set');
    input.checked = !!settings[key];
    input.addEventListener('change', function () {
      settings[key] = input.checked;
      store.set(key, input.checked);
      if (key === 'fast') restartSim();
      if ((key === 'ev' || key === 'acc') && target && !matches(target) && !driving) { target = null; routeEl.setAttribute('points', ''); goBtn.hidden = true; }
      paintAll();
    });
  });
  $('[data-reset]').addEventListener('click', function () {
    if (!window.confirm('למחוק את כל ההגדרות, ההתראות והחניה השמורה מהמכשיר?')) return;
    store.clear();
    window.location.reload();
  });

  // install prompt (Chrome / Android / desktop)
  var deferredPrompt = null, installBtn = $('[data-install]');
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; installBtn.hidden = false; });
  installBtn.addEventListener('click', function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.finally(function () { deferredPrompt = null; installBtn.hidden = true; });
  });
  window.addEventListener('appinstalled', function () { toast('פנוי הותקנה במסך הבית 🎉'); installBtn.hidden = true; });
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  if (standalone) $('[data-install-box]').hidden = true;

  /* ================= tabs ================= */
  var currentTab = 'map';
  function switchTab(name) {
    currentTab = name;
    $$('.tab').forEach(function (t) {
      var on = t.getAttribute('data-tab') === name;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    $$('.view').forEach(function (v) {
      var on = v.id === 'view-' + name;
      v.hidden = !on; v.classList.toggle('is-active', on);
    });
    if (name === 'alerts') { unread = 0; badge.hidden = true; renderStreets(); }
    if (name === 'parked') renderParked();
  }
  $$('.tab').forEach(function (t) { t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); }); });

  /* ================= boot ================= */
  paintAll();
  renderParked();
  restartSim();
  if (parked) setSheet('אתם חונים 🚙', 'חניה #' + parked.id + ' ב' + spotById[parked.id].road.name + '. הטיימר רץ בלשונית "החניה שלי".', true);

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () { /* offline support unavailable */ });
    });
  }
})();
