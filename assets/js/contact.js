/* פנוי · contact form
   Client-side hardening (defence in depth — the SERVER must re-validate everything):
   - strict validation with length limits and allow-list patterns
   - control-character / markup stripping before anything is used
   - honeypot field + minimum fill time (simple bot traps)
   - client-side rate limiting
   - output only via textContent (never innerHTML)
   - optional same-origin POST (CSP connect-src 'self'); no third-party endpoints */
(function () {
  'use strict';

  var form = document.querySelector('[data-contact-form]');
  if (!form) return;

  // Set this to a same-origin endpoint (e.g. "/api/contact") once a backend exists.
  // While empty, the form runs in demo mode and nothing leaves the browser.
  var ENDPOINT = form.getAttribute('data-endpoint') || '';

  var statusEl = form.querySelector('[data-form-status]');
  var submitBtn = form.querySelector('[data-submit]');
  var charCount = form.querySelector('[data-char-count]');
  var openedAt = Date.now();
  var MIN_FILL_MS = 3000;
  var RATE_KEY = 'panui_contact_ts';
  var RATE_WINDOW_MS = 60 * 60 * 1000;
  var RATE_MAX = 3;
  var COOLDOWN_MS = 30 * 1000;

  var LIMITS = { name: 60, email: 120, phone: 20, message: 1000 };
  var ROLES = ['driver', 'city', 'engineer', 'investor', 'other'];
  var RE = {
    // letters (Hebrew/Latin/Arabic), spaces, apostrophes, hyphens, dots
    name: /^[\p{L}\p{M}][\p{L}\p{M}\s'’\-.]{1,59}$/u,
    email: /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9.\-]{1,253}\.[A-Za-z]{2,24}$/,
    phone: /^\+?[0-9\s\-()]{7,20}$/
  };

  function clean(value, max) {
    return String(value || '')
      .normalize('NFC')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '') // control + bidi-override chars
      .replace(/[<>]/g, '')   // no markup at all
      .trim()
      .slice(0, max);
  }

  function setError(name, msg) {
    var errEl = form.querySelector('[data-error-for="' + name + '"]');
    var input = form.elements[name];
    var field = input && input.closest ? input.closest('.field') : null;
    if (errEl) errEl.textContent = msg || '';
    if (field) field.classList.toggle('has-error', !!msg);
    if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function showStatus(msg, ok) {
    statusEl.textContent = msg;
    statusEl.className = 'form-status ' + (ok ? 'is-ok' : 'is-err');
  }

  function readTimestamps() {
    try {
      var raw = window.localStorage.getItem(RATE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      var now = Date.now();
      return arr.filter(function (t) { return typeof t === 'number' && now - t < RATE_WINDOW_MS; });
    } catch (e) { return []; }
  }
  function writeTimestamps(arr) {
    try { window.localStorage.setItem(RATE_KEY, JSON.stringify(arr)); } catch (e) { /* storage blocked: ignore */ }
  }

  function validate() {
    var data = {
      name: clean(form.elements.name.value, LIMITS.name),
      email: clean(form.elements.email.value, LIMITS.email).toLowerCase(),
      phone: clean(form.elements.phone.value, LIMITS.phone),
      role: clean(form.elements.role.value, 20),
      message: clean(form.elements.message.value, LIMITS.message),
      consent: !!form.elements.consent.checked
    };
    var ok = true;

    if (!data.name) { setError('name', 'נא למלא שם'); ok = false; }
    else if (!RE.name.test(data.name)) { setError('name', 'השם יכול לכלול רק אותיות, רווחים ומקף'); ok = false; }
    else setError('name', '');

    if (!data.email) { setError('email', 'נא למלא אימייל'); ok = false; }
    else if (!RE.email.test(data.email)) { setError('email', 'כתובת האימייל לא תקינה'); ok = false; }
    else setError('email', '');

    if (data.phone && !RE.phone.test(data.phone)) { setError('phone', 'מספר הטלפון לא תקין'); ok = false; }
    else setError('phone', '');

    if (ROLES.indexOf(data.role) === -1) data.role = 'other';

    if (data.message.length < 10) { setError('message', 'נא לכתוב לפחות 10 תווים'); ok = false; }
    else if (/(https?:\/\/|www\.)/i.test(data.message) && (data.message.match(/https?:\/\//gi) || []).length > 2) {
      setError('message', 'יותר מדי קישורים בהודעה'); ok = false;
    }
    else setError('message', '');

    if (!data.consent) { setError('consent', 'נדרש אישור כדי שנוכל לחזור אליך'); ok = false; }
    else setError('consent', '');

    return ok ? data : null;
  }

  // Live char counter
  form.elements.message.addEventListener('input', function () {
    charCount.textContent = String(form.elements.message.value.length);
  });
  // Validate a field when leaving it
  ['name', 'email', 'phone', 'message'].forEach(function (n) {
    form.elements[n].addEventListener('blur', function () { if (form.elements[n].value) validate(); });
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    statusEl.className = 'form-status';
    statusEl.textContent = '';

    // Bot trap 1: honeypot filled → pretend success, do nothing
    if (form.elements.website && form.elements.website.value) {
      showStatus('תודה! ההודעה התקבלה.', true);
      form.reset();
      return;
    }
    // Bot trap 2: submitted too fast
    if (Date.now() - openedAt < MIN_FILL_MS) {
      showStatus('נראה שהטופס נשלח מהר מדי. נסו שוב בעוד רגע.', false);
      return;
    }

    var data = validate();
    if (!data) {
      showStatus('יש שדות שצריך לתקן – מסומנים באדום.', false);
      var firstBad = form.querySelector('[aria-invalid="true"]');
      if (firstBad) firstBad.focus();
      return;
    }

    // Client-side rate limiting
    var stamps = readTimestamps();
    var last = stamps.length ? stamps[stamps.length - 1] : 0;
    if (Date.now() - last < COOLDOWN_MS) {
      showStatus('כבר שלחת הודעה ממש עכשיו. נסו שוב בעוד חצי דקה.', false);
      return;
    }
    if (stamps.length >= RATE_MAX) {
      showStatus('הגעת למספר ההודעות המרבי לשעה. נסו שוב מאוחר יותר.', false);
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'שולח…';

    var done = function (ok, msg) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'שליחה';
      showStatus(msg, ok);
      if (ok) {
        stamps.push(Date.now());
        writeTimestamps(stamps);
        form.reset();
        charCount.textContent = '0';
        openedAt = Date.now();
      }
    };

    if (!ENDPOINT) {
      // Demo mode: nothing is transmitted.
      setTimeout(function () {
        done(true, 'תודה, ' + data.name + '! ההודעה נקלטה (מצב הדגמה – באתר הזה עדיין אין שרת, ולכן שום מידע לא נשלח).');
      }, 600);
      return;
    }

    // Same-origin only; CSP connect-src 'self' blocks anything else anyway.
    var url;
    try { url = new URL(ENDPOINT, window.location.href); } catch (err) { done(false, 'שגיאת הגדרה.'); return; }
    if (url.origin !== window.location.origin) { done(false, 'שגיאת הגדרה.'); return; }

    var controller = 'AbortController' in window ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;

    fetch(url.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'strict-origin',
      body: JSON.stringify(data),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (res.ok) done(true, 'תודה! ההודעה נשלחה, נחזור אליך בהקדם.');
      else if (res.status === 429) done(false, 'יותר מדי בקשות. נסו שוב מאוחר יותר.');
      else done(false, 'משהו השתבש. נסו שוב מאוחר יותר.');
    }).catch(function () {
      if (timer) clearTimeout(timer);
      done(false, 'אין חיבור לשרת. נסו שוב מאוחר יותר.');
    });
  });
})();
