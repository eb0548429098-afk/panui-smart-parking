/* פנוי · website live demo on the real Jerusalem city-centre map.
   Uses the shared engine (assets/js/engine.js). DOM output via textContent only. */
(function () {
  'use strict';

  var root = document.querySelector('[data-demo]');
  if (!root) return;
  var q = function (s) { return root.querySelector(s); };
  var nearEl = q('[data-near-count]'), freeEl = q('[data-free-count]'), totalEl = q('[data-total-count]');
  var resultEl = q('[data-result]'), logEl = q('[data-log]'), findBtn = q('[data-find]'), goBtn = q('[data-go]');
  var evF = q('[data-filter="ev"]'), accF = q('[data-filter="acc"]'), pauseEl = q('[data-pause]'), loading = q('[data-loading]');
  var engine = null, route = null;
  var m10 = function (m) { return Math.round(m / 10) * 10; };

  function setResult(lines, found) {
    while (resultEl.firstChild) resultEl.removeChild(resultEl.firstChild);
    lines.forEach(function (line, i) {
      var d = document.createElement(i === 0 ? 'strong' : 'div');
      d.textContent = line; resultEl.appendChild(d);
    });
    resultEl.classList.toggle('is-found', !!found);
  }
  function log(text, free) {
    var li = document.createElement('li');
    var dot = document.createElement('span'); dot.className = 'dot ' + (free ? 'dot--free' : 'dot--taken');
    li.appendChild(dot); li.appendChild(document.createTextNode(' ' + text));
    logEl.insertBefore(li, logEl.firstChild);
    while (logEl.children.length > 5) logEl.removeChild(logEl.lastChild);
  }
  function tagText(s) { var t = []; if (s.ev) t.push('עמדת טעינה'); if (s.acc) t.push('חניית נכים'); return t.length ? ' · ' + t.join(', ') : ''; }
  function describe(r, prefix) {
    var mins = Math.max(1, Math.round(r.driveM / 300));
    setResult([
      (prefix || 'נמצאה חניה!') + ' ' + r.spot.name + ' (#' + r.spot.id + ')',
      'נסיעה: ' + m10(r.driveM) + ' מ׳ (~' + mins + ' דק׳) לפי כיווני התנועה' + tagText(r.spot),
      'הליכה ליעד: ' + m10(engine.walkM(r.spot)) + ' מ׳'
    ], true);
    goBtn.hidden = false;
  }

  var logThrottle = 0;
  window.PanuiEngine && window.PanuiEngine.create({
    container: q('[data-map]'),
    dataUrl: 'data/jerusalem-center.json',
    dest: [31.78219, 35.21966],
    carStart: [31.78690, 35.21530],
    startCenter: [31.78330, 35.21700],
    zoom: 16,
    paused: function () { return pauseEl && pauseEl.checked; },
    onCounts: function (c) { nearEl.textContent = String(c.near); freeEl.textContent = c.free.toLocaleString('he-IL'); totalEl.textContent = c.total.toLocaleString('he-IL'); },
    onSpotEvent: function (s) {
      var now = Date.now();
      if (now - logThrottle < 700) return;
      logThrottle = now;
      log(s.name + ' #' + s.id + ' – ' + (s.free ? 'התפנתה' : 'נתפסה'), s.free);
    },
    onSpotClick: function (s) {
      setResult([s.name + ' · חניה #' + s.id, (s.mine ? 'החניה שלכם 🚙' : s.free ? 'פנויה ✓' : 'תפוסה') + tagText(s), 'מרחק הליכה ליעד: ' + m10(engine.walkM(s)) + ' מ׳'], s.free);
    },
    onDest: function () {
      goBtn.hidden = true; route = null;
      root.querySelectorAll('[data-presets] button').forEach(function (b) { b.classList.remove('is-on'); });
      setResult(['יעד חדש נבחר 📍', 'לחצו "מצא לי חניה ליד היעד".'], false);
    },
    onDrive: function (m) { setResult(['מנווטים ל' + (route ? route.spot.name : 'חניה') + '…', 'עוד ' + m10(m) + ' מ׳'], true); },
    onReroute: function (s) { setResult(['החניה נתפסה בדרך – מנתבים מחדש', 'חלופה: ' + s.name + ' (#' + s.id + ')'], true); },
    onTargetLost: function (r) { route = r; if (r) describe(r, 'החניה נתפסה – חלופה:'); else { goBtn.hidden = true; setResult(['החניה נתפסה', 'אין חלופה כרגע'], false); } },
    onNoSpot: function () { findBtn.disabled = false; setResult(['אין חניה פנויה כרגע'], false); },
    onArrive: function (s) {
      findBtn.disabled = false;
      setResult(['חניתם ב' + s.name + '! 🎉', 'חניה #' + s.id + '. לחצו שוב על "מצא לי חניה" כדי לפנות אותה ולהתחיל מחדש.'], true);
    }
  }).then(function (e) {
    engine = e;
    loading.hidden = true;
    log('מחובר · ' + e.spots.length.toLocaleString('he-IL') + ' חיישנים ב־' + e.streets().length + ' רחובות', true);
  }).catch(function () {
    loading.textContent = 'לא הצלחנו לטעון את מפת ירושלים. נסו לרענן את העמוד.';
    loading.classList.add('is-error');
  });

  findBtn.addEventListener('click', function () {
    if (!engine || engine.isDriving()) return;
    if (engine.parked()) engine.unpark();
    route = engine.find();
    if (!route) { goBtn.hidden = true; setResult(['אין כרגע חניה מתאימה', 'נסו להסיר סינון.'], false); return; }
    describe(route);
  });
  goBtn.addEventListener('click', function () {
    if (engine && engine.drive()) { goBtn.hidden = true; findBtn.disabled = true; }
  });
  [evF, accF].forEach(function (f) {
    if (f) f.addEventListener('change', function () { if (engine) engine.setFilters({ ev: evF.checked, acc: accF.checked }); });
  });
  root.querySelectorAll('[data-presets] button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!engine || engine.isDriving()) return;
      var lat = parseFloat(b.getAttribute('data-lat')), lon = parseFloat(b.getAttribute('data-lon'));
      if (!isFinite(lat) || !isFinite(lon)) return;
      root.querySelectorAll('[data-presets] button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      engine.setDest([lat, lon]); engine.focus([lat, lon], 17);
      goBtn.hidden = true; route = null;
      setResult(['יעד: ' + b.textContent, 'לחצו "מצא לי חניה ליד היעד".'], false);
    });
  });
})();
