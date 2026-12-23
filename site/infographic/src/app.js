(function () {
  'use strict';
  var root = document.documentElement;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var store = {
    get: function (k) { try { return window.localStorage.getItem('sll.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem('sll.' + k, v); } catch (e) { /* storage may be blocked */ } }
  };
  var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var KO = window.I18N_KO || {};

  /* theme: auto = no attribute, light/dark = data-theme, neon = data-skin */
  var themeSel = $('#theme-select');
  function applyTheme(v) {
    root.removeAttribute('data-theme');
    root.removeAttribute('data-skin');
    if (v === 'light' || v === 'dark') root.setAttribute('data-theme', v);
    else if (v === 'neon') root.setAttribute('data-skin', 'neon');
    else v = 'auto';
    themeSel.value = v;
  }
  themeSel.addEventListener('change', function () { applyTheme(themeSel.value); store.set('theme', themeSel.value); });

  /* source references: the ids of each data-src and its weakest grade as small text, at the end of the caption when the element has one; "provisional" follows the very id it is about */
  function clearRefs() { $$('.ref').forEach(function (x) { x.previousSibling.remove(); x.remove(); }); } /* the space before it goes with it */
  function showRefs(l) {
    clearRefs();
    var end = l === 'ko' ? '-ko' : '';
    $$('[data-src]:not(.nochip)').forEach(function (el) {
      var weak = (el.getAttribute('data-provisional-refs') || '').split(' '), ref = document.createElement('span');
      ref.className = 'ref';
      ref.innerHTML = el.getAttribute('data-src').split(' ').map(function (id) {
        return '<span><span class="mono">' + id + '</span>' + (weak.indexOf(id) >= 0 ? ' <span class="pv">' + el.getAttribute('data-pv' + end) + '</span>' : '') + '</span>';
      }).concat(el.getAttribute('data-gl' + end) || []).join(', ');
      var host = $('figcaption, caption', el) || el;
      host.appendChild(document.createTextNode(' '));
      host.appendChild(ref);
    });
    root.setAttribute('data-refs', '');
  }

  /* language: English is in the markup; Korean comes from the dictionary */
  function applyLang(l) {
    l = l === 'ko' ? 'ko' : 'en';
    root.setAttribute('lang', l);
    clearRefs(); /* so that the English kept below is the text alone */
    $$('[data-i18n]').forEach(function (el) {
      if (el.getAttribute('data-en') === null) el.setAttribute('data-en', el.innerHTML);
      var k = el.getAttribute('data-i18n');
      el.innerHTML = (l === 'ko' && KO[k] != null) ? KO[k] : el.getAttribute('data-en');
    });
    $$('[data-i18n-aria]').forEach(function (el) {
      if (el.getAttribute('data-en-aria') === null) el.setAttribute('data-en-aria', el.getAttribute('aria-label') || '');
      var k = el.getAttribute('data-i18n-aria');
      el.setAttribute('aria-label', (l === 'ko' && KO[k] != null) ? KO[k] : el.getAttribute('data-en-aria'));
    });
    $$('[data-i18n-alt]').forEach(function (el) {
      if (el.getAttribute('data-en-alt') === null) el.setAttribute('data-en-alt', el.getAttribute('alt') || '');
      var k = el.getAttribute('data-i18n-alt');
      el.setAttribute('alt', (l === 'ko' && KO[k] != null) ? KO[k] : el.getAttribute('data-en-alt'));
    });
    showRefs(l);
    store.set('lang', l);
  }
  $('#lang-toggle').addEventListener('click', function () { applyLang(root.getAttribute('lang') === 'ko' ? 'en' : 'ko'); });

  /* story mode: highlights the active step of the timeline and lineage figures while scrolling. The steps are in folds: turning it on opens them, turning it off closes the ones it opened */
  var storyBtn = $('#story-toggle');
  var storyNote = $('#story-note');
  var io = null;
  var opened = [];
  function activate(li) {
    var scope = li.closest('[data-story-root]');
    if (!scope) return;
    var n = li.getAttribute('data-step-li');
    $$('[data-step-li]', scope).forEach(function (x) { x.classList.toggle('is-active', x === li); });
    $$('[data-step]', scope).forEach(function (x) { x.classList.toggle('is-active', x.getAttribute('data-step') === n); });
  }
  function stopStory() {
    if (io) { io.disconnect(); io = null; }
    opened.forEach(function (d) { d.open = false; });
    opened = [];
    $$('.is-active').forEach(function (x) { if (x.hasAttribute('data-step') || x.hasAttribute('data-step-li')) x.classList.remove('is-active'); });
  }
  function setStory(on) {
    if (reduced.matches || !('IntersectionObserver' in window)) on = false;
    storyBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    stopStory();
    if (on) {
      root.setAttribute('data-story', 'on');
      opened = $$('details').filter(function (d) { return !d.open && $('[data-step-li]', d); });
      opened.forEach(function (d) { d.open = true; });
      $$('[data-story-root]').forEach(function (s) { var first = $('[data-step-li]', s); if (first) activate(first); });
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) activate(e.target); });
      }, { rootMargin: '-64% 0px -28% 0px', threshold: 0 }); /* a step is active while it crosses 64 to 72 per cent of the window, below the sticky figure (style.css, story mode) */
      $$('[data-step-li]').forEach(function (li) { io.observe(li); });
    } else {
      root.removeAttribute('data-story');
    }
    store.set('story', on ? 'on' : 'off');
  }
  function syncMotion() {
    storyBtn.setAttribute('aria-disabled', reduced.matches ? 'true' : 'false');
    storyNote.hidden = !reduced.matches;
    if (reduced.matches) setStory(false);
  }
  storyBtn.addEventListener('click', function () { if (!reduced.matches) setStory(storyBtn.getAttribute('aria-pressed') !== 'true'); });
  if (reduced.addEventListener) reduced.addEventListener('change', syncMotion);

  /* timeline: move measured_at, see which state each join attaches */
  var slider = $('#timeline-slider');
  var AXIS = 510, DRAW = 520, FEED = 540, SHOWN = 565, RUN = 4.5, SLA = 30, TESTED = 55; /* minutes since midnight and minutes */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clock(m) { return pad(Math.floor(m / 60)) + ':' + pad(Math.floor(m % 60)); }
  function clockS(m) { var s = Math.round(m * 60); return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60); }
  function updateTimeline() {
    var m = +slider.value, runStart = m - RUN, hold = runStart - DRAW;
    var state = m >= FEED ? 'gap' : 'agree';
    $('#tl-out').textContent = clock(m);
    slider.setAttribute('aria-valuetext', clock(m));
    $('#r-meas').textContent = clock(m);
    $('#r-run').textContent = clockS(runStart);
    $('#r-span').textContent = Math.round(m - DRAW) + ' min';
    $('#r-hold').textContent = hold.toFixed(1) + ' min';
    $$('#timeline, #join-result, #readings').forEach(function (x) { x.setAttribute('data-state', state); });
    $('#readings').setAttribute('data-hold', hold > TESTED ? 'over55' : (hold > SLA ? 'over30' : 'within'));
    $$('svg.tl').forEach(function (svg) { /* the wide and the narrow drawing: minute m is at x0 + (m - 08:30) * k, and the markup draws the measurement at SHOWN */
      var x0 = +svg.getAttribute('data-x0'), k = +svg.getAttribute('data-k'), x = x0 + (m - AXIS) * k;
      $$('.tl-move', svg).forEach(function (g) { g.setAttribute('transform', 'translate(' + (m - SHOWN) * k + ' 0)'); });
      $$('.tl-clock', svg).forEach(function (c) { c.textContent = clock(m); });
      $('.tl-wait', svg).setAttribute('width', (runStart - DRAW) * k);
      $$('[data-at]', svg).forEach(function (t) { /* near the right end a label stands before its line, so that it stays inside the drawing */
        var before = x > +t.getAttribute('data-at');
        t.setAttribute('text-anchor', before ? 'end' : 'start');
        t.setAttribute('x', t.getAttribute(before ? 'data-before' : 'data-after'));
      });
    });
  }
  slider.addEventListener('input', updateTimeline);

  /* architectures: the flags drive the outcome matrix (a design hypothesis, not a result); material_lot_links and equipment_links drive no row of it, they act only with a contamination event, and derivation_links drives none either, it acts only when harvests are pooled */
  var FLAGS = ['system_issued_id', 'two_clocks', 'available_at', 'instrument_state_snapshot', 'append_only_versions', 'write_time_keys', 'ingest_idempotency', 'audit_trail', 'material_lot_links', 'equipment_links', 'derivation_links'];
  var PRESETS = { A: [], B: ['system_issued_id', 'ingest_idempotency', 'audit_trail', 'equipment_links'], C: FLAGS };
  var ROWS = { /* p = flags that prevent, d = flags that let a rule detect (design hypothesis) */
    label: { p: ['system_issued_id'], d: ['two_clocks'] },
    feed: { p: ['two_clocks'], d: [] },
    rekey: { p: ['write_time_keys'], d: ['two_clocks'] },
    clock: { p: [], d: ['two_clocks'] },
    dup: { p: ['ingest_idempotency'], d: [] },
    rerun: { p: ['append_only_versions'], d: ['audit_trail'] },
    instr: { p: [], d: ['instrument_state_snapshot'] },
    late: { p: ['available_at'], d: [] },
    attr: { p: ['audit_trail'], d: [] },
    tech: { p: [], d: ['two_clocks'] }
  };
  function flagOn(name) { var el = $('#flag-' + name); return !!(el && el.checked); }
  function any(list) { return list.some(flagOn); }
  function updateMatrix() {
    Object.keys(ROWS).forEach(function (key) {
      var tr = $('#outcome-matrix tr[data-err="' + key + '"]');
      if (!tr) return;
      var out = any(ROWS[key].p) ? 'prevented' : (any(ROWS[key].d) ? 'detected' : 'invisible');
      tr.setAttribute('data-outcome', out);
      $$('td[data-col]', tr).forEach(function (td) {
        var now = td.getAttribute('data-col') === out;
        td.classList.toggle('is-now', now);
        if (now) td.setAttribute('aria-current', 'true'); else td.removeAttribute('aria-current');
      });
    });
    var current = FLAGS.filter(flagOn).sort().join(',');
    var match = 'custom';
    Object.keys(PRESETS).forEach(function (p) { if (PRESETS[p].slice().sort().join(',') === current) match = p; });
    $('#preset-readout').setAttribute('data-now', match);
    if (match !== 'custom') $('#rec-table').setAttribute('data-now', match); /* the record of the preset is marked in the table of the one sample; a set of flags of the reader's own has no column there */
    $$('#flag-presets [data-preset]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-preset') === match ? 'true' : 'false'); });
  }
  $$('#flag-toggles input[type=checkbox]').forEach(function (cb) { cb.addEventListener('change', updateMatrix); });
  $$('#flag-presets [data-preset]').forEach(function (b) {
    b.addEventListener('click', function () {
      var on = PRESETS[b.getAttribute('data-preset')];
      FLAGS.forEach(function (f) { $('#flag-' + f).checked = on.indexOf(f) >= 0; });
      updateMatrix();
    });
  });

  /* scroll hint: shown above wide diagrams and tables only when they overflow */
  function checkOverflow() {
    $$('.scroll-hint').forEach(function (h) {
      var s = h.nextElementSibling;
      if (s && s.scrollWidth > s.clientWidth + 1) h.setAttribute('data-on', ''); else h.removeAttribute('data-on');
    });
  }
  window.addEventListener('resize', checkOverflow);
  document.addEventListener('toggle', checkOverflow, true); /* what a fold holds has no width until it is open (the event does not bubble) */
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(checkOverflow);

  /* start-up: saved preferences, then the first paint of the interactive parts */
  applyTheme(store.get('theme') || 'auto');
  if (store.get('lang') === 'ko') applyLang('ko'); else showRefs('en');
  syncMotion();
  if (!reduced.matches && store.get('story') === 'on') setStory(true);
  updateTimeline();
  updateMatrix();
  checkOverflow();
})();
