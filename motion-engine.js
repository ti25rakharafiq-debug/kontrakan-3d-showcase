/*
 * motion-engine.js — Vault3D.Motion (Akun 5/7)
 * Mikro & Makro Scroll Choreography, 3D Tilt Bento, Magnetic Button, Count-Up.
 * API publik : Motion.init() | Motion.refresh() | Motion.animateCounters(opts) | Motion.destroy()
 * Catatan    : Tidak bergantung pada CSS lain. Style minimal disuntik sendiri (#motion-engine-style).
 *              Otomatis jeda saat #landing-view disembunyikan (Tur 3D aktif).
 *              Variabel CSS yang ditulis ke kartu: --mx, --my (persen), --mx-px, --my-px, --tilt-x, --tilt-y, --spot-o.
 */
(function (window, document) {
  'use strict';

  var V = (window.Vault3D = window.Vault3D || {});
  if (V.Motion && V.Motion.__ready) return;

  var CFG = {
    reveal: '.bento-tile, .marquee-section, .filter-bar, .property-card',
    tilt: '.bento-tile, .property-card',
    tiltSkip: '.leaflet-container, #map-container, [data-no-tilt]',
    hero: '.bento-hero',
    marquee: '.marquee-section',
    magnet: '.btn-primary',
    counters: '#stat-total, #stat-available, [data-count-up]',
    watch: '#property-grid, .bento-grid, [data-bento-grid]',
    staggerMs: 60,
    staggerCap: 10,
    revealMs: 760,
    revealDist: 28,
    ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
    tiltMax: 4,
    perspective: 1000,
    lift: -4,
    counterMs: 1600,
    parallaxY: 28,
    parallaxScale: 0.05,
    marqueeGain: 0.17,
    marqueeMin: -1.2,
    marqueeMax: 3.2,
    marqueeTau: 220,
    magnetPad: 32,
    magnetMaxX: 9,
    magnetMaxY: 7
  };

  var started = false;
  var reduced = false;
  var fine = false;
  var canTranslate = false;
  var styleEl = null;
  var progressEl = null;
  var progressCreated = false;
  var revealIO = null;
  var counterIO = null;
  var watchMO = null;
  var mqReduce = null;
  var mqFine = null;
  var rafTick = 0;
  var rafPointer = 0;
  var listeners = [];
  var heroEls = [];
  var marqueeAnims = [];
  var marqueeEls = [];
  var needCollect = true;
  var lastY = 0;
  var lastT = 0;
  var lastScrollAt = 0;
  var rate = 1;
  var appliedRate = 1;
  var progressShown = null;
  var ptr = { x: -1, y: -1, has: false };
  var activeTile = null;
  var activeRect = null;
  var magnetBtn = null;
  var magnetXY = { x: 0, y: 0 };
  var states = typeof WeakMap === 'function' ? new WeakMap() : null;
  var releaseTimers = [];
  var counters = [];

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeOutExpo(t) { return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); }
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }

  function landingHidden() {
    var l = $('landing-view');
    return l ? l.hidden : false;
  }

  function inViewport(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < (window.innerHeight || 0);
  }

  function injectStyle() {
    if ($('motion-engine-style')) { styleEl = $('motion-engine-style'); return; }
    styleEl = document.createElement('style');
    styleEl.id = 'motion-engine-style';
    styleEl.textContent =
      'html.motion-on .motion-pending{opacity:0}' +
      '.motion-tilting{transition:transform .14s ease-out,border-color .25s,box-shadow .25s,background-color .25s !important;will-change:transform}' +
      '.motion-releasing{transition:transform .55s ' + CFG.ease + ',border-color .25s,box-shadow .25s,background-color .25s !important}' +
      ':where(#scroll-progress-top){position:fixed;top:0;left:0;right:0;height:2px;z-index:3000;pointer-events:none;' +
      'background:linear-gradient(90deg,#d4af37,#f1d98a);transform-origin:0 50%;transform:scaleX(0);transition:opacity .3s}';
    document.head.appendChild(styleEl);
  }

  /* ---------- Preferensi sistem ---------- */
  function readPrefs() {
    reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    fine = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    canTranslate = !!(window.CSS && CSS.supports && CSS.supports('translate', '1px 1px'));
    document.documentElement.classList.toggle('motion-on', !reduced);
  }

  function applyPrefs() {
    readPrefs();
    if (reduced) {
      revealAllNow();
      releaseAll();
      heroEls.forEach(function (el) {
        var s = st(el);
        s.py = 0; s.sc = 1;
        compose(el);
      });
      setRate(1);
      rate = 1;
      counters.forEach(function (rec) { finishCounter(rec); });
    } else if (!fine) {
      releaseAll();
    }
    scanReveal();
    request();
  }

  function listenMq(mq, fn) {
    if (!mq) return;
    if (mq.addEventListener) mq.addEventListener('change', fn);
    else if (mq.addListener) mq.addListener(fn);
  }

  function unlistenMq(mq, fn) {
    if (!mq) return;
    if (mq.removeEventListener) mq.removeEventListener('change', fn);
    else if (mq.removeListener) mq.removeListener(fn);
  }

  /* ---------- Transform terpadu (tilt + parallax + lift) ---------- */
  function st(el) {
    var s = states ? states.get(el) : el.__motionState;
    if (!s) {
      s = { rx: 0, ry: 0, py: 0, sc: 1, lift: 0 };
      if (states) states.set(el, s); else el.__motionState = s;
    }
    return s;
  }

  function compose(el) {
    var s = st(el);
    var parts = [];
    if (s.rx || s.ry) {
      parts.push('perspective(' + CFG.perspective + 'px) rotateX(' + s.rx.toFixed(3) + 'deg) rotateY(' + s.ry.toFixed(3) + 'deg)');
    }
    var ty = s.py + s.lift;
    if (ty) parts.push('translate3d(0,' + ty.toFixed(2) + 'px,0)');
    if (s.sc !== 1) parts.push('scale(' + s.sc.toFixed(4) + ')');
    el.style.transform = parts.length ? parts.join(' ') : '';
  }

  /* ---------- Reveal berundak (IntersectionObserver) ---------- */
  function revealEl(el, delay) {
    el.setAttribute('data-motion', 'done');
    if (reduced || !el.animate) {
      el.classList.remove('motion-pending');
      return;
    }
    var anim = null;
    try {
      anim = el.animate([
        { opacity: 0, transform: 'translate3d(0,' + CFG.revealDist + 'px,0) scale(0.985)' },
        { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }
      ], { duration: CFG.revealMs, delay: delay, easing: CFG.ease, fill: 'backwards' });
    } catch (err) {
      anim = null;
    }
    el.classList.remove('motion-pending');
    if (anim) anim.onfinish = function () { try { anim.cancel(); } catch (e) {} };
  }

  function onReveal(entries) {
    var hits = entries.filter(function (e) { return e.isIntersecting; });
    if (!hits.length) return;
    hits.sort(function (a, b) {
      var ra = Math.round(a.boundingClientRect.top / 24);
      var rb = Math.round(b.boundingClientRect.top / 24);
      return ra !== rb ? ra - rb : a.boundingClientRect.left - b.boundingClientRect.left;
    });
    hits.forEach(function (entry, i) {
      revealIO.unobserve(entry.target);
      revealEl(entry.target, Math.min(i, CFG.staggerCap - 1) * CFG.staggerMs);
    });
  }

  function scanReveal() {
    var list = document.querySelectorAll(CFG.reveal);
    Array.prototype.forEach.call(list, function (el) {
      if (el.hasAttribute('data-motion')) return;
      if (reduced || !revealIO) {
        el.setAttribute('data-motion', 'done');
        el.classList.remove('motion-pending');
        return;
      }
      el.setAttribute('data-motion', 'wait');
      el.classList.add('motion-pending');
      revealIO.observe(el);
    });
  }

  function revealAllNow() {
    var list = document.querySelectorAll('[data-motion="wait"]');
    Array.prototype.forEach.call(list, function (el) {
      if (revealIO) revealIO.unobserve(el);
      el.setAttribute('data-motion', 'done');
      el.classList.remove('motion-pending');
    });
  }

  /* ---------- Progress bar atas, parallax hero, kecepatan marquee ---------- */
  function ensureProgress() {
    progressEl = $('scroll-progress-top');
    if (!progressEl) {
      progressEl = document.createElement('div');
      progressEl.id = 'scroll-progress-top';
      document.body.appendChild(progressEl);
      progressCreated = true;
    }
    progressEl.setAttribute('aria-hidden', 'true');
    progressEl.style.transformOrigin = '0 50%';
  }

  function showProgress(visible) {
    if (!progressEl || progressShown === visible) return;
    progressShown = visible;
    progressEl.style.opacity = visible ? '1' : '0';
  }

  function collectMarquee() {
    marqueeEls = Array.prototype.slice.call(document.querySelectorAll(CFG.marquee));
    marqueeAnims = [];
    marqueeEls.forEach(function (sec) {
      var list = [];
      if (sec.getAnimations) {
        try { list = sec.getAnimations({ subtree: true }); } catch (e) { list = []; }
      }
      list.forEach(function (a) {
        var t = null;
        try { t = a.effect && a.effect.getTiming ? a.effect.getTiming() : null; } catch (e) { t = null; }
        if (t && t.iterations === Infinity) marqueeAnims.push(a);
      });
    });
    needCollect = false;
  }

  function setRate(r) {
    appliedRate = r;
    marqueeAnims.forEach(function (a) {
      try { a.playbackRate = r; } catch (e) {}
    });
    marqueeEls.forEach(function (el) { el.style.setProperty('--marquee-rate', r.toFixed(3)); });
  }

  function collectHero() {
    heroEls = Array.prototype.slice.call(document.querySelectorAll(CFG.hero));
  }

  function request() {
    if (rafTick) return;
    if (!lastT || now() - lastT > 200) lastT = now() - 16;
    rafTick = window.requestAnimationFrame(tick);
  }

  function tick(ts) {
    rafTick = 0;
    if (landingHidden()) {
      showProgress(false);
      if (activeTile || magnetBtn) releaseAll();
      return;
    }

    var t = typeof ts === 'number' ? ts : now();
    var dt = Math.max(1, t - lastT);
    lastT = t;

    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var vy = (y - lastY) / dt;
    lastY = y;

    /* progress hairline emas */
    if (progressEl) {
      var max = Math.max(1, document.documentElement.scrollHeight - (window.innerHeight || 0));
      var p = clamp(y / max, 0, 1);
      progressEl.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      progressEl.style.setProperty('--scroll-progress', p.toFixed(4));
      showProgress(true);
    }

    /* parallax / scale mikro hero */
    if (!reduced && heroEls.length) {
      var hp = clamp(y / Math.max(320, (window.innerHeight || 700) * 0.9), 0, 1);
      heroEls.forEach(function (el) {
        var s = st(el);
        s.py = hp * CFG.parallaxY;
        s.sc = 1 - hp * CFG.parallaxScale;
        el.style.setProperty('--hero-progress', hp.toFixed(3));
        compose(el);
      });
    }

    /* kecepatan marquee mengikuti arah scroll lalu kembali normal */
    if (!reduced) {
      if (needCollect) collectMarquee();
      var target = clamp(1 + vy * CFG.marqueeGain * 16, CFG.marqueeMin, CFG.marqueeMax);
      rate += (target - rate) * (1 - Math.exp(-dt / CFG.marqueeTau));
      if (Math.abs(rate - 1) < 0.01 && Math.abs(vy) < 0.001) rate = 1;
      if (Math.abs(rate - appliedRate) > 0.002) setRate(rate);
    }

    /* tilt mengikuti scroll di bawah kursor yang diam */
    if (ptr.has && fine && !reduced) processPointer();

    var scrolling = t - lastScrollAt < 160;
    if (scrolling || Math.abs(rate - 1) > 0.005) request();
  }

  function onScroll() {
    if (landingHidden()) return;
    lastScrollAt = now();
    if (!rafTick) needCollect = true;
    activeRect = null;
    request();
  }

  /* ---------- Tilt 3D, spotlight kursor, magnetic button ---------- */
  function tileFromPoint(x, y) {
    var el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return null;
    var tile = el.closest(CFG.tilt);
    if (!tile) return null;
    if (tile.matches(CFG.tiltSkip) || tile.querySelector(CFG.tiltSkip)) return null;
    return tile;
  }

  function engageTile(tile) {
    clearReleaseTimer(tile);
    tile.classList.remove('motion-releasing');
    tile.classList.add('motion-tilting');
    tile.style.setProperty('--spot-o', '1');
    activeRect = tile.getBoundingClientRect();
  }

  function releaseTile(tile) {
    if (!tile) return;
    var s = st(tile);
    s.rx = 0; s.ry = 0; s.lift = 0;
    tile.classList.remove('motion-tilting');
    tile.classList.add('motion-releasing');
    tile.style.setProperty('--spot-o', '0');
    tile.style.setProperty('--mx', '50%');
    tile.style.setProperty('--my', '50%');
    tile.style.setProperty('--tilt-x', '0');
    tile.style.setProperty('--tilt-y', '0');
    compose(tile);
    var id = window.setTimeout(function () {
      tile.classList.remove('motion-releasing');
      if (!s.rx && !s.ry && !s.lift && !s.py && s.sc === 1) tile.style.transform = '';
    }, 620);
    releaseTimers.push({ el: tile, id: id });
  }

  function clearReleaseTimer(tile) {
    releaseTimers = releaseTimers.filter(function (r) {
      if (r.el === tile) { window.clearTimeout(r.id); return false; }
      return true;
    });
  }

  function updateTile(tile) {
    if (!activeRect) activeRect = tile.getBoundingClientRect();
    var r = activeRect;
    if (!r.width || !r.height) return;
    var px = clamp((ptr.x - r.left) / r.width, 0, 1);
    var py = clamp((ptr.y - r.top) / r.height, 0, 1);
    var s = st(tile);
    s.ry = (px - 0.5) * 2 * CFG.tiltMax;
    s.rx = (0.5 - py) * 2 * CFG.tiltMax;
    s.lift = CFG.lift;
    tile.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
    tile.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    tile.style.setProperty('--mx-px', (px * r.width).toFixed(1) + 'px');
    tile.style.setProperty('--my-px', (py * r.height).toFixed(1) + 'px');
    tile.style.setProperty('--tilt-x', s.rx.toFixed(2));
    tile.style.setProperty('--tilt-y', s.ry.toFixed(2));
    compose(tile);
  }

  function releaseMagnet() {
    if (!magnetBtn) return;
    var btn = magnetBtn;
    var cur = btn.style.translate;
    magnetBtn = null;
    magnetXY.x = 0; magnetXY.y = 0;
    btn.style.translate = '';
    if (cur && btn.animate) {
      try {
        btn.animate([{ translate: cur }, { translate: '0px 0px' }], { duration: 420, easing: CFG.ease });
      } catch (e) {}
    }
  }

  function updateMagnet() {
    if (!canTranslate) return;
    var btn = null;
    var el = document.elementFromPoint(ptr.x, ptr.y);
    if (el && el.closest) btn = el.closest(CFG.magnet);
    if (!btn && activeTile) {
      var list = activeTile.querySelectorAll(CFG.magnet);
      for (var i = 0; i < list.length; i++) {
        var rr = list[i].getBoundingClientRect();
        var pad = CFG.magnetPad;
        if (ptr.x >= rr.left - pad && ptr.x <= rr.right + pad && ptr.y >= rr.top - pad && ptr.y <= rr.bottom + pad) {
          btn = list[i];
          break;
        }
      }
    }
    if (btn !== magnetBtn) releaseMagnet();
    if (!btn) return;
    magnetBtn = btn;
    var r = btn.getBoundingClientRect();
    var cx = r.left + r.width / 2 - magnetXY.x;
    var cy = r.top + r.height / 2 - magnetXY.y;
    magnetXY.x = clamp((ptr.x - cx) * 0.28, -CFG.magnetMaxX, CFG.magnetMaxX);
    magnetXY.y = clamp((ptr.y - cy) * 0.35, -CFG.magnetMaxY, CFG.magnetMaxY);
    btn.style.translate = magnetXY.x.toFixed(2) + 'px ' + magnetXY.y.toFixed(2) + 'px';
  }

  function processPointer() {
    rafPointer = 0;
    if (!fine || reduced || landingHidden() || !ptr.has) { releaseAll(); return; }
    var tile = tileFromPoint(ptr.x, ptr.y);
    if (tile !== activeTile) {
      releaseTile(activeTile);
      activeTile = tile;
      if (tile) engageTile(tile);
    }
    if (activeTile) updateTile(activeTile);
    updateMagnet();
  }

  function onPointerMove(e) {
    if (!fine || reduced) return;
    if (e.pointerType && e.pointerType !== 'mouse') return;
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.has = true;
    if (!rafPointer) rafPointer = window.requestAnimationFrame(processPointer);
  }

  function releaseAll() {
    ptr.has = false;
    if (rafPointer) { window.cancelAnimationFrame(rafPointer); rafPointer = 0; }
    if (activeTile) { releaseTile(activeTile); activeTile = null; }
    activeRect = null;
    releaseMagnet();
  }

  /* ---------- Animated Number Counter ---------- */
  function parseCount(txt) {
    var m = String(txt == null ? '' : txt).trim().match(/^(-?\d{1,3}(?:\.\d{3})+|-?\d+)(\D.*)?$/);
    return m ? { n: parseInt(m[1].replace(/\./g, ''), 10), suffix: m[2] || '' } : null;
  }

  function fmt(n) {
    try { return new Intl.NumberFormat('id-ID').format(n); } catch (e) { return String(n); }
  }

  function writeCount(rec, n) {
    rec.last = fmt(n) + rec.suffix;
    rec.el.textContent = rec.last;
  }

  function cancelCount(rec) {
    if (rec.raf) { window.cancelAnimationFrame(rec.raf); rec.raf = 0; }
  }

  function finishCounter(rec) {
    cancelCount(rec);
    if (rec.target == null) return;
    writeCount(rec, rec.target);
    rec.shown = rec.target;
    rec.pending = false;
  }

  function runCounter(rec) {
    cancelCount(rec);
    if (rec.target == null) return;
    if (reduced) { finishCounter(rec); return; }
    rec.pending = false;
    var to = rec.target;
    var start = now();
    var step = function (ts) {
      var t = clamp(((typeof ts === 'number' ? ts : now()) - start) / CFG.counterMs, 0, 1);
      writeCount(rec, Math.round(to * easeOutExpo(t)));
      if (t < 1) {
        rec.raf = window.requestAnimationFrame(step);
      } else {
        rec.raf = 0;
        rec.shown = to;
      }
    };
    rec.raf = window.requestAnimationFrame(step);
  }

  function triggerCounter(rec) {
    if (!rec.pending || rec.target == null) return;
    if (!counterIO || (!landingHidden() && inViewport(rec.el))) runCounter(rec);
  }

  function syncCounter(rec) {
    var el = rec.el;
    if (el.textContent === rec.last) return;
    var p = parseCount(el.textContent);
    if (!p) { cancelCount(rec); rec.target = null; rec.shown = null; rec.last = el.textContent; return; }
    rec.suffix = p.suffix;
    if (p.n === rec.shown && !rec.raf) { rec.last = el.textContent; return; }
    if (rec.raf && p.n === rec.target) return;
    rec.target = p.n;
    rec.pending = true;
    cancelCount(rec);
    if (reduced) { rec.shown = p.n; rec.pending = false; rec.last = el.textContent; return; }
    writeCount(rec, 0);
    triggerCounter(rec);
  }

  function scanCounters() {
    var list = document.querySelectorAll(CFG.counters);
    Array.prototype.forEach.call(list, function (el) {
      var known = counters.filter(function (r) { return r.el === el; })[0];
      if (known) return;
      var rec = { el: el, target: null, suffix: '', shown: null, last: null, raf: 0, pending: false, mo: null };
      counters.push(rec);
      var attr = el.getAttribute('data-count-target');
      var p = parseCount(attr != null ? attr : el.textContent);
      if (p) {
        rec.target = p.n;
        rec.suffix = attr != null ? '' : p.suffix;
        if (reduced) {
          rec.shown = p.n;
          writeCount(rec, p.n);
        } else {
          rec.pending = true;
          writeCount(rec, 0);
        }
      } else {
        rec.last = el.textContent;
      }
      if (window.MutationObserver) {
        rec.mo = new MutationObserver(function () { syncCounter(rec); });
        rec.mo.observe(el, { childList: true, characterData: true, subtree: true });
      }
      if (counterIO) counterIO.observe(el);
      triggerCounter(rec);
    });
  }

  function animateCounters(opts) {
    var force = !!(opts && opts.force);
    scanCounters();
    counters.forEach(function (rec) {
      syncCounter(rec);
      if (rec.target == null) {
        var p = parseCount(rec.el.textContent);
        if (p) { rec.target = p.n; rec.suffix = p.suffix; }
      }
      if (rec.target == null) return;
      if (force || rec.shown !== rec.target) {
        rec.pending = true;
        cancelCount(rec);
        if (reduced) { finishCounter(rec); return; }
        writeCount(rec, 0);
        triggerCounter(rec);
      }
    });
  }

  function onCounterVisible(entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      counters.forEach(function (rec) {
        if (rec.el === entry.target) triggerCounter(rec);
      });
    });
  }

  /* ---------- Siklus hidup ---------- */
  function refresh() {
    if (!started) { init(); return; }
    readPrefs();
    collectHero();
    scanReveal();
    scanCounters();
    setupWatchers();
    needCollect = true;
    activeRect = null;
    request();
  }

  function setupWatchers() {
    if (!window.MutationObserver) return;
    if (!watchMO) watchMO = new MutationObserver(function () { scanReveal(); });
    Array.prototype.forEach.call(document.querySelectorAll(CFG.watch), function (el) {
      watchMO.observe(el, { childList: true });
    });
  }

  function init() {
    if (started) { refresh(); return V.Motion; }
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', init, { once: true });
      return V.Motion;
    }
    started = true;
    readPrefs();
    injectStyle();
    ensureProgress();

    if ('IntersectionObserver' in window) {
      revealIO = new IntersectionObserver(onReveal, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
      counterIO = new IntersectionObserver(onCounterVisible, { threshold: 0.3 });
    }

    collectHero();
    scanReveal();
    scanCounters();
    setupWatchers();

    mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    mqFine = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
    listenMq(mqReduce, applyPrefs);
    listenMq(mqFine, applyPrefs);

    on(window, 'scroll', onScroll, { passive: true });
    on(window, 'resize', function () { activeRect = null; request(); }, { passive: true });
    on(window, 'blur', releaseAll);
    on(document, 'pointermove', onPointerMove, { passive: true });
    on(document.documentElement, 'mouseleave', releaseAll);

    lastY = window.pageYOffset || 0;
    lastT = now() - 16;
    request();

    window.setTimeout(function () {
      /* jaring pengaman: tampilkan elemen yang terlihat tetapi masih tersembunyi */
      Array.prototype.forEach.call(document.querySelectorAll('[data-motion="wait"]'), function (el) {
        if (!landingHidden() && inViewport(el)) {
          if (revealIO) revealIO.unobserve(el);
          revealEl(el, 0);
        }
      });
    }, 4000);

    return V.Motion;
  }

  function destroy() {
    if (!started) return;
    started = false;
    releaseAll();
    releaseTimers.forEach(function (r) { window.clearTimeout(r.id); });
    releaseTimers = [];
    listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    listeners = [];
    unlistenMq(mqReduce, applyPrefs);
    unlistenMq(mqFine, applyPrefs);
    if (revealIO) { revealIO.disconnect(); revealIO = null; }
    if (counterIO) { counterIO.disconnect(); counterIO = null; }
    if (watchMO) { watchMO.disconnect(); watchMO = null; }
    if (rafTick) { window.cancelAnimationFrame(rafTick); rafTick = 0; }
    counters.forEach(function (rec) { cancelCount(rec); if (rec.mo) rec.mo.disconnect(); });
    counters = [];
    revealAllNow();
    Array.prototype.forEach.call(document.querySelectorAll('[data-motion]'), function (el) {
      el.removeAttribute('data-motion');
      el.classList.remove('motion-pending', 'motion-tilting', 'motion-releasing');
      if (el.style) el.style.transform = '';
    });
    setRate(1);
    marqueeAnims = [];
    rate = 1;
    document.documentElement.classList.remove('motion-on');
    if (progressCreated && progressEl && progressEl.parentNode) progressEl.parentNode.removeChild(progressEl);
    progressEl = null;
    progressCreated = false;
    progressShown = null;
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    styleEl = null;
  }

  V.Motion = {
    __ready: true,
    version: '2.0.0',
    config: CFG,
    init: init,
    refresh: refresh,
    animateCounters: animateCounters,
    destroy: destroy
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window, document);
