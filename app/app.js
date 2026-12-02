/* פנוי · mobile app (PWA) — real Jerusalem city-centre streets (OpenStreetMap),
   simulated parking sensors. Security: strict mode, DOM via createElement/textContent only,
   stored data validated on read, no personal data leaves the device. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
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
  var isName = function (v) { return typeof v === 'string' && v.length > 0 && v.length < 80; };

  var settings = {
    ev: store.get('ev', false, isBool),
    acc: store.get('acc', false, isBool),
    vibrate: store.get('vibrate', true, isBool),
    fast: store.get('fast', false, isBool)
  };
  var parkedState = store.get('parkedJlm', null, function (v) { return v && typeof v.id === 'number' && typeof v.since === 'number' && v.since <= Date.now(); });
  var watched = store.get('watchedJlm', null, function (v) { return Array.isArray(v) && v.length <= 50 && v.every(isName); });

  /* ---------- UI refs ---------- */
  var sheet = $('[data-sheet]'), sheetTitle = $('[data-sheet-title]'), sheetText = $('[data-sheet-text]');
  var findBtn = $('[data-find]'), goBtn = $('[data-go]');
  var hint = $('[data-hint]'), loading = $('[data-loading]');
  var toastEl = $('[data-toast]'), toastTimer = null;
  var feed = $('[data-feed]'), badge = $('[data-badge]');
  var unread = 0, currentTab = 'map', engine = null, currentRoute = null;

  function setSheet(title, text, found) { sheetTitle.textContent = title; sheetText.textContent = text; sheet.classList.toggle('is-found', !!found); }
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('is-on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 3400);
  }
  function buzz(p) { if (settings.vibrate && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* ignore */ } } }
  function hideHint() { hint.classList.add('is-gone'); }
  var m10 = function (m) { return Math.round(m / 10) * 10; };
  function tags(s) { var t = []; if (s.ev) t.push('⚡ טעינה'); if (s.acc) t.push('♿ נכים'); return t.length ? ' · ' + t.join(' · ') : ''; }

  function describeRoute(r, prefix) {
    var mins = Math.max(1, Math.round(r.driveM / 300));
    setSheet((prefix || 'נמצאה חניה!') + ' ' + r.spot.name,
      'חניה #' + r.spot.id + tags(r.spot) + ' · נסיעה ' + m10(r.driveM) + ' מ׳ (~' + mins + ' דק׳) · הליכה ליעד ' + m10(engine.walkM(r.spot)) + ' מ׳', true);
    goBtn.hidden = false;
  }

  /* ---------- engine callbacks ---------- */
  function onCounts(c) {
    $('[data-free]').textContent = String(c.free);
    $('[data-near]').textContent = String(c.near);
  }
  function onSpotEvent(s) {
    if (!s.free || !watched || watched.indexOf(s.name) === -1) return;
    if ((settings.ev && !s.ev) || (settings.acc && !s.acc)) return;
    if (feed.firstElementChild && feed.firstElementChild.classList.contains('muted')) feed.removeChild(feed.firstElementChild);
    var li = document.createElement('li');
    var dot = document.createElement('span'); dot.className = 'dot dot--free';
    var txt = document.createElement('span'); txt.textContent = 'התפנתה חניה ב' + s.name + ' (#' + s.id + ')';
    var t = document.createElement('time'); t.textContent = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    li.appendChild(dot); li.appendChild(txt); li.appendChild(t);
    feed.insertBefore(li, feed.firstChild);
    while (feed.children.length > 15) feed.removeChild(feed.lastChild);
    if (currentTab !== 'alerts') { unread++; badge.textContent = unread > 99 ? '99+' : String(unread); badge.hidden = false; }
    if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification('פנוי · התפנתה חניה', { body: s.name + ' – חניה #' + s.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'panui-free', renotify: true });
      }).catch(function () { /* ignore */ });
    }
  }
  function onSpotClick(s) {
    var status = s.mine ? 'זו החניה שלכם 🚙' : s.free ? 'פנויה עכשיו ✓' : 'תפוסה כרגע';
    setSheet(s.name + ' · חניה #' + s.id, status + tags(s) + ' · ' + m10(engine.walkM(s)) + ' מ׳ מהיעד', s.free);
  }
  function onArrive(s) {
    findBtn.disabled = false; currentRoute = null;
    parkedState = { id: s.id, since: Date.now() };
    store.set('parkedJlm', parkedState);
    setSheet('חניתם ב' + s.name + '! 🎉', 'חניה #' + s.id + '. שמרנו את המיקום והפעלנו טיימר בלשונית "החניה שלי".', true);
    buzz([60, 40, 60]); toast('החניה נשמרה ✓'); renderParked();
  }

  /* ---------- actions ---------- */
  function find(prefix) {
    if (!engine) return;
    if (engine.parked()) { toast('אתם כבר חונים – סיימו חניה בלשונית "החניה שלי"'); return; }
    hideHint();
    var r = engine.find();
    currentRoute = r;
    if (!r) { goBtn.hidden = true; setSheet('אין כרגע חניה מתאימה', 'נסו להסיר סינון, או הפעילו התראה לרחוב בלשונית "התראות".', false); return; }
    describeRoute(r, prefix);
  }
  findBtn.addEventListener('click', function () { find(); });
  goBtn.addEventListener('click', function () {
    if (!engine || !engine.drive()) return;
    goBtn.hidden = true; findBtn.disabled = true; hideHint();
    sheetTitle.textContent = 'מנווטים ל' + (currentRoute ? currentRoute.spot.name : 'חניה');
  });

  $$('[data-presets] button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!engine || engine.isDriving()) return;
      var lat = parseFloat(b.getAttribute('data-lat')), lon = parseFloat(b.getAttribute('data-lon'));
      if (!isFinite(lat) || !isFinite(lon)) return;
      $$('[data-presets] button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      engine.setDest([lat, lon]); engine.focus([lat, lon], 17);
      goBtn.hidden = true; hideHint();
      setSheet('יעד: ' + b.textContent, engine.parked() ? 'אתם חונים כרגע. כדי לחפש חניה חדשה – סיימו את החניה הנוכחית.' : 'לחצו "מצא לי חניה" – נמצא את החניה הפנויה הכי קרובה ליעד.', false);
    });
  });

  /* ---------- alerts view ---------- */
  function renderStreets() {
    var ul = $('[data-streets]');
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    if (!engine) return;
    engine.streets().slice(0, 30).forEach(function (st) {
      var li = document.createElement('li');
      var info = document.createElement('div');
      var name = document.createElement('div'); name.textContent = st.name;
      var meta = document.createElement('div'); meta.className = 'street-meta';
      meta.textContent = st.free + ' פנויות מתוך ' + st.total + ' חיישנים';
      info.appendChild(name); info.appendChild(meta);
      var sw = document.createElement('span'); sw.className = 'switch';
      var input = document.createElement('input'); input.type = 'checkbox'; input.checked = watched.indexOf(st.name) !== -1;
      input.setAttribute('aria-label', 'התראה כשמתפנה חניה ב' + st.name);
      input.addEventListener('change', function () {
        watched = watched.filter(function (k) { return k !== st.name; });
        if (input.checked) watched.push(st.name);
        store.set('watchedJlm', watched);
        toast(input.checked ? 'נודיע כשתתפנה חניה ב' + st.name : 'ההתראה ל' + st.name + ' בוטלה');
      });
      var track = document.createElement('span'); track.className = 'track';
      sw.appendChild(input); sw.appendChild(track);
      li.appendChild(info); li.appendChild(sw); ul.appendChild(li);
    });
  }
  var permBtn = $('[data-notif-perm]');
  if (!('Notification' in window)) permBtn.hidden = true;
  permBtn.addEventListener('click', function () {
    Notification.requestPermission().then(function (p) { toast(p === 'granted' ? 'התראות מערכת הופעלו ✓' : 'ההתראות לא אושרו – אפשר לשנות בהגדרות הדפדפן'); });
  });

  /* ---------- parked view ---------- */
  var timerEl = $('[data-timer]');
  function renderParked() {
    var p = engine && engine.parked();
    $('[data-parked-empty]').hidden = !!p;
    $('[data-parked-card]').hidden = !p;
    if (!p) return;
    $('[data-parked-street]').textContent = p.name;
    $('[data-parked-spot]').textContent = 'ירושלים · חניה #' + p.id + (p.ev ? ' · עמדת טעינה' : '') + ' · מאז ' + new Date(parkedState.since).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    updateTimer();
  }
  function updateTimer() {
    if (!parkedState || !engine || !engine.parked()) return;
    var sec = Math.max(0, Math.floor((Date.now() - parkedState.since) / 1000));
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    timerEl.textContent = pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor(sec / 60) % 60) + ':' + pad(sec % 60);
  }
  setInterval(updateTimer, 1000);
  $('[data-unpark]').addEventListener('click', function () {
    if (!engine) return;
    engine.unpark(); parkedState = null; store.set('parkedJlm', null);
    renderParked(); toast('המקום פונה – נהג אחר כבר רואה אותו ירוק 💚');
    setSheet('לאן נוסעים במרכז ירושלים?', 'בחרו יעד למעלה או הקישו על המפה.', false);
  });
  $('[data-show-car]').addEventListener('click', function () {
    var p = engine && engine.parked();
    if (!p) return;
    switchTab('map'); engine.focus(p.ll, 18); onSpotClick(p);
  });

  /* ---------- settings ---------- */
  $$('[data-set]').forEach(function (input) {
    var key = input.getAttribute('data-set');
    input.checked = !!settings[key];
    input.addEventListener('change', function () {
      settings[key] = input.checked; store.set(key, input.checked);
      if (!engine) return;
      if (key === 'fast') engine.restartSim();
      if (key === 'ev' || key === 'acc') engine.setFilters(settings);
    });
  });
  $('[data-reset]').addEventListener('click', function () {
    if (!window.confirm('למחוק את כל ההגדרות, ההתראות והחניה השמורה מהמכשיר?')) return;
    store.clear(); window.location.reload();
  });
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

  /* ---------- tabs ---------- */
  function switchTab(name) {
    currentTab = name;
    $$('.tab').forEach(function (t) {
      var on = t.getAttribute('data-tab') === name;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    $$('.view').forEach(function (v) { var on = v.id === 'view-' + name; v.hidden = !on; v.classList.toggle('is-active', on); });
    if (name === 'map' && engine) setTimeout(engine.invalidate, 0);
    if (name === 'alerts') { unread = 0; badge.hidden = true; renderStreets(); }
    if (name === 'parked') renderParked();
  }
  $$('.tab').forEach(function (t) { t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); }); });

  /* ---------- boot ---------- */
  function boot() {
    if (!window.PanuiEngine) { loading.textContent = 'שגיאה בטעינת המפה'; loading.classList.add('is-error'); return; }
    window.PanuiEngine.create({
      container: $('[data-map]'),
      dataUrl: '../data/jerusalem-center.json',
      dest: [31.78219, 35.21966],            // כיכר ציון
      carStart: [31.78690, 35.21530],
      startCenter: [31.78300, 35.21700],
      zoom: 16,
      fast: function () { return settings.fast; },
      onCounts: onCounts,
      onSpotEvent: onSpotEvent,
      onSpotClick: onSpotClick,
      onArrive: onArrive,
      onDest: function () {
        hideHint(); goBtn.hidden = true; currentRoute = null;
        $$('[data-presets] button').forEach(function (x) { x.classList.remove('is-on'); });
        setSheet('יעד חדש נבחר 📍', engine && engine.parked() ? 'אתם חונים כרגע. כדי לחפש חניה חדשה – סיימו את החניה הנוכחית.' : 'לחצו "מצא לי חניה" כדי למצוא את החניה הפנויה הקרובה ביותר ליעד.', false);
      },
      onDrive: function (m) { sheetText.textContent = 'עוד ' + m10(m) + ' מ׳ · החניה תהיה מימין 🔊'; },
      onReroute: function (s) { toast('החניה נתפסה – מנתבים מחדש ל' + s.name); buzz(80); },
      onTargetLost: function (r) {
        currentRoute = r;
        if (r) describeRoute(r, 'החניה נתפסה – חלופה:'); else { goBtn.hidden = true; setSheet('החניה נתפסה', 'אין כרגע חלופה מתאימה.', false); }
      },
      onNoSpot: function () { findBtn.disabled = false; setSheet('אין חניה פנויה כרגע', 'נסו שוב בעוד רגע.', false); }
    }).then(function (e) {
      engine = e;
      engine.setFilters(settings);
      if (!watched) {
        var gj = engine.streets().filter(function (s) { return s.name.indexOf('ג׳ורג׳') !== -1 || s.name.indexOf("ג'ורג'") !== -1; })[0];
        watched = gj ? [gj.name] : [];
      }
      if (parkedState && engine.restoreParked(parkedState.id)) {
        var p = engine.parked();
        setSheet('אתם חונים ב' + p.name + ' 🚙', 'חניה #' + p.id + '. הטיימר רץ בלשונית "החניה שלי".', true);
      } else if (parkedState) { parkedState = null; store.set('parkedJlm', null); }
      $('[data-sensors]').textContent = engine.spots.length.toLocaleString('he-IL') + ' חיישנים · ירושלים';
      loading.hidden = true;
      renderParked();
    }).catch(function () {
      loading.textContent = 'לא הצלחנו לטעון את המפה. בדקו חיבור לאינטרנט ונסו שוב.';
      loading.classList.add('is-error');
    });
  }
  boot();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () { /* offline support unavailable */ });
    });
  }
})();
