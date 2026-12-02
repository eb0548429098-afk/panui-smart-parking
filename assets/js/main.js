/* פנוי · shared site behaviour
   Security notes: strict mode, no eval, no innerHTML with dynamic data,
   no third-party scripts. Everything is loaded from 'self' (see CSP). */
(function () {
  'use strict';

  var doc = document;
  doc.documentElement.classList.remove('no-js');

  // Frame-busting fallback (real protection = X-Frame-Options / frame-ancestors headers)
  if (window.top !== window.self) {
    try { window.top.location = window.self.location; } catch (e) { doc.documentElement.hidden = true; }
  }

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Mobile nav ---------- */
  var toggle = doc.querySelector('.nav-toggle');
  var links = doc.getElementById('nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!open));
      toggle.setAttribute('aria-label', open ? 'פתח תפריט' : 'סגור תפריט');
      links.classList.toggle('is-open', !open);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && links.classList.contains('is-open')) {
        links.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  }

  /* ---------- Year ---------- */
  doc.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = String(new Date().getFullYear());
  });

  /* ---------- Reveal on scroll ---------- */
  var reveals = doc.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Animated counters ---------- */
  function runCounter(el) {
    var target = parseFloat(el.getAttribute('data-count')) || 0;
    var prefix = el.getAttribute('data-prefix') || '';
    var suffix = el.getAttribute('data-suffix') || '';
    if (reduceMotion || target === 0) { el.textContent = prefix + target + suffix; return; }
    var start = null, dur = 1400;
    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = prefix + Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  var counterWrap = doc.querySelector('[data-counters]');
  if (counterWrap) {
    var nums = counterWrap.querySelectorAll('[data-count]');
    if ('IntersectionObserver' in window) {
      var cio = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { nums.forEach(runCounter); cio.disconnect(); }
      }, { threshold: 0.3 });
      cio.observe(counterWrap);
    } else { nums.forEach(runCounter); }
  }

  /* ---------- Live "free spots" chip on home ---------- */
  var liveFree = doc.querySelector('[data-live-free]');
  if (liveFree && !reduceMotion) {
    var n = 12;
    setInterval(function () {
      n = Math.max(4, Math.min(19, n + (Math.random() < 0.5 ? -1 : 1)));
      liveFree.textContent = String(n);
    }, 2600);
  }

  /* ---------- Technology: anatomy hotspots ---------- */
  var anatomy = doc.querySelector('[data-anatomy]');
  var anatomyList = doc.querySelector('[data-anatomy-list]');
  if (anatomy && anatomyList) {
    var items = anatomyList.querySelectorAll('li');
    var spots = anatomy.querySelectorAll('.hotspot');
    var select = function (i) {
      items.forEach(function (li, idx) { li.classList.toggle('is-active', idx === i); });
      spots.forEach(function (b, idx) {
        b.classList.toggle('is-active', idx === i);
        b.setAttribute('aria-pressed', String(idx === i));
      });
    };
    spots.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-target'), 10);
        if (i >= 0 && i < items.length) {
          select(i);
          if (window.innerWidth < 900) items[i].scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
        }
      });
    });
    select(0);
  }

  /* ---------- Technology: data pipeline animation ---------- */
  var pipeline = doc.querySelector('[data-pipeline]');
  if (pipeline) {
    var nodes = pipeline.querySelectorAll('.pipe-node');
    var idx = 0;
    var tick = function () {
      nodes.forEach(function (n, i) { n.classList.toggle('is-active', i === idx); });
      idx = (idx + 1) % nodes.length;
    };
    tick();
    if (!reduceMotion) setInterval(tick, 1100);
  }
})();
