/* ============================================================================
 * ambient-bg.js — window.Vault3D.AmbientBg
 * Starfield 3 lapis + aurora lembut di belakang UI (Canvas 2D, maks. 60fps).
 * Mandiri: membuat #ambient-starfield bila belum ada, mengikuti
 * <html data-theme="dark|light">, dan jeda otomatis saat #walkthrough-view tampil.
 * API: init(), destroy(), setTheme('dark'|'light'), pause(), resume(), isRunning()
 * ========================================================================== */
(function (window, document) {
  'use strict';

  const Vault3D = (window.Vault3D = window.Vault3D || {});
  if (Vault3D.AmbientBg) return;

  const CANVAS_ID = 'ambient-starfield';
  const TOUR_ID = 'walkthrough-view';
  const FRAME_MS = 1000 / 60;
  const MAX_DPR = 2;
  const MARGIN = 40;
  const CORE = 0.16; // porsi inti terang di dalam sprite bintang

  // Urutan: far, mid, near
  const LAYERS = [
    { share: 0.50, radius: [0.5, 0.9], depth: 0.25, shift: 8, drift: 3 },
    { share: 0.32, radius: [0.8, 1.4], depth: 0.55, shift: 18, drift: 6 },
    { share: 0.18, radius: [1.3, 2.1], depth: 1.00, shift: 34, drift: 10 }
  ];

  const THEMES = {
    dark: {
      colors: ['#ffffff', '#bfdbfe', '#60a5fa', '#fde047'],
      aurora: ['212,175,55', '59,130,246'],
      auroraAlpha: 0.36, alpha: 1, scale: 1.3, blend: 'lighter'
    },
    light: {
      colors: ['#b45309', '#b45309', '#0369a1', '#334155'],
      aurora: ['245,158,11', '2,132,199'],
      auroraAlpha: 0.28, alpha: 0.95, scale: 1.45, blend: 'source-over'
    }
  };

  const S = {
    canvas: null, ctx: null, ownsCanvas: false,
    width: 0, height: 0, dpr: 1,
    particles: [], theme: 'dark', starSprites: [], auroraSprites: [],
    raf: 0, lastDraw: 0, nextDue: 0, time: 0,
    pointer: { x: 0, y: 0, targetX: 0, targetY: 0 },
    lastScrollY: 0, velocity: 0,
    manualPause: false, tourOpen: false, reducedMotion: null,
    events: null, observers: []
  };

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const random = (min, max) => min + Math.random() * (max - min);
  const wrap = (v, size) => {
    const span = size + MARGIN * 2;
    return ((((v + MARGIN) % span) + span) % span) - MARGIN;
  };
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
  const readTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

  /* Gradien dirender sekali ke offscreen canvas, jauh lebih ringan daripada shadowBlur. */
  function makeSprite(size, rgb, stops) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const half = size / 2;
    const gradient = g.createRadialGradient(half, half, 0, half, half, half);
    stops.forEach(([at, alpha]) => gradient.addColorStop(at, `rgba(${rgb},${alpha})`));
    g.fillStyle = gradient;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function buildSprites() {
    const theme = THEMES[S.theme];
    S.starSprites = theme.colors.map((hex) => makeSprite(64, rgbOf(hex), [
      [0, 1], [CORE, 0.95], [CORE + 0.07, 0.26], [0.55, 0.06], [1, 0]
    ]));
    S.auroraSprites = theme.aurora.map((rgb) => makeSprite(256, rgb, [
      [0, 1], [0.35, 0.55], [0.7, 0.14], [1, 0]
    ]));
  }

  function seedParticles(total) {
    const far = Math.round(total * LAYERS[0].share);
    const mid = Math.round(total * LAYERS[1].share);
    const counts = [far, mid, total - far - mid];
    S.particles = [];
    LAYERS.forEach((layer, index) => {
      for (let i = 0; i < counts[index]; i++) {
        S.particles.push({
          x: random(0, S.width),
          y: random(0, S.height),
          vx: random(-layer.drift, layer.drift),
          vy: random(-layer.drift, -layer.drift * 0.3),
          r: random(layer.radius[0], layer.radius[1]),
          depth: layer.depth,
          shift: layer.shift,
          color: Math.floor(Math.random() * THEMES.dark.colors.length),
          phase: random(0, Math.PI * 2),
          speed: random(0.6, 2.2)
        });
      }
    });
  }

  function resize() {
    if (!S.ctx) return;
    const w = window.innerWidth;
    let h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    if (!w || !h) return;

    let scaleX = S.width ? w / S.width : 1;
    let scaleY = S.height ? h / S.height : 1;

    // Address bar HP muncul/hilang: jangan geser bintang.
    if (w === S.width && dpr === S.dpr && Math.abs(h - S.height) < 160) {
      if (h <= S.height) return;
      scaleX = scaleY = 1;
    }

    S.particles.forEach((p) => { p.x *= scaleX; p.y *= scaleY; });
    S.width = w;
    S.height = h;
    S.dpr = dpr;
    S.canvas.width = Math.round(w * dpr);
    S.canvas.height = Math.round(h * dpr);
    S.canvas.style.width = `${w}px`;
    S.canvas.style.height = `${h}px`;
    S.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const total = w < 768 ? 75 : 140;
    if (S.particles.length !== total) seedParticles(total);
    if (!S.raf) draw(0);
  }

  function updateMotion(dt) {
    const ease = 1 - Math.exp(-5 * dt);
    S.pointer.x += (S.pointer.targetX - S.pointer.x) * ease;
    S.pointer.y += (S.pointer.targetY - S.pointer.y) * ease;

    const scrollY = window.scrollY || 0;
    const target = dt > 0 ? clamp((scrollY - S.lastScrollY) / dt, -3000, 3000) : 0;
    S.lastScrollY = scrollY;
    // Akselerasi cepat, perlambatan lembut.
    const rate = Math.abs(target) > Math.abs(S.velocity) ? 10 : 3.5;
    S.velocity += (target - S.velocity) * (1 - Math.exp(-rate * dt));
  }

  function drawAurora() {
    const { ctx, width: w, height: h, time: t, pointer } = S;
    const size = Math.max(w, h) * 0.95;
    const centers = [
      [w * 0.08 + Math.sin(t * 0.07) * w * 0.12 - pointer.x * 14,
        h * 0.10 + Math.cos(t * 0.05) * h * 0.08 - pointer.y * 14],
      [w * 0.92 + Math.cos(t * 0.06) * w * 0.10 - pointer.x * 22,
        h * 0.82 + Math.sin(t * 0.045) * h * 0.10 - pointer.y * 22]
    ];
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = THEMES[S.theme].auroraAlpha;
    centers.forEach(([x, y], i) => {
      ctx.drawImage(S.auroraSprites[i], x - size / 2, y - size / 2, size, size);
    });
  }

  function draw(dt) {
    const ctx = S.ctx;
    if (!ctx || !S.width) return;
    const theme = THEMES[S.theme];

    ctx.clearRect(0, 0, S.width, S.height);
    drawAurora();
    ctx.globalCompositeOperation = theme.blend;
    ctx.lineCap = 'round';

    for (const p of S.particles) {
      p.x = wrap(p.x + p.vx * dt, S.width);
      p.y = wrap(p.y + (p.vy - S.velocity * p.depth * 0.12) * dt, S.height);

      const x = p.x - S.pointer.x * p.shift;
      const y = p.y - S.pointer.y * p.shift;
      const twinkle = 0.68 +
        0.22 * Math.sin(S.time * p.speed + p.phase) +
        0.10 * Math.sin(S.time * p.speed * 2.3 + p.phase * 1.7);
      const alpha = theme.alpha * twinkle;
      const radius = p.r * theme.scale;
      const streak = clamp(S.velocity * p.depth * 0.016, -26, 26);

      if (Math.abs(streak) > 1.5) {
        ctx.globalAlpha = alpha * 0.45;
        ctx.strokeStyle = theme.colors[p.color];
        ctx.lineWidth = radius * 1.3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + streak);
        ctx.stroke();
      }

      const size = (radius / CORE) * 2;
      ctx.globalAlpha = alpha;
      ctx.drawImage(S.starSprites[p.color], x - size / 2, y - size / 2, size, size);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(now) {
    S.raf = window.requestAnimationFrame(frame);
    // Batasi 60fps juga pada layar 90/120Hz.
    if (now < S.nextDue - 2) return;
    S.nextDue = Math.max(S.nextDue + FRAME_MS, now + FRAME_MS / 2);
    const dt = S.lastDraw ? Math.min((now - S.lastDraw) / 1000, 0.05) : 0;
    S.lastDraw = now;
    S.time += dt;
    updateMotion(dt);
    draw(dt);
  }

  function start() {
    if (S.raf) return;
    S.lastDraw = 0;
    S.nextDue = 0;
    S.velocity = 0;
    S.lastScrollY = window.scrollY || 0;
    S.raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (S.raf) window.cancelAnimationFrame(S.raf);
    S.raf = 0;
  }

  /* Satu-satunya tempat yang memutuskan canvas berjalan atau berhenti. */
  function sync() {
    if (!S.ctx) return;
    S.canvas.style.visibility = S.tourOpen ? 'hidden' : 'visible';
    const reduced = S.reducedMotion.matches;
    if (S.manualPause || S.tourOpen || document.hidden || reduced) {
      stop();
      if (reduced && !S.tourOpen) {
        S.velocity = 0;
        S.pointer.x = S.pointer.y = 0;
        draw(0);
      }
    } else {
      start();
    }
  }

  function setTheme(name) {
    const next = name === 'light' ? 'light' : 'dark';
    if (next === S.theme && S.starSprites.length) return;
    S.theme = next;
    buildSprites();
    if (!S.raf) draw(0);
  }

  function resetPointer() {
    S.pointer.targetX = 0;
    S.pointer.targetY = 0;
  }

  function bindEvents() {
    S.events = new AbortController();
    const options = { passive: true, signal: S.events.signal };

    window.addEventListener('pointermove', (e) => {
      S.pointer.targetX = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      S.pointer.targetY = clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
    }, options);
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') resetPointer();
    }, options);
    window.addEventListener('pointercancel', resetPointer, options);
    document.documentElement.addEventListener('pointerleave', resetPointer, options);
    window.addEventListener('resize', resize, options);
    document.addEventListener('visibilitychange', sync, options);
    S.reducedMotion.addEventListener('change', sync, options);

    const themeObserver = new MutationObserver(() => setTheme(readTheme()));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    S.observers.push(themeObserver);

    const tour = document.getElementById(TOUR_ID);
    if (tour) {
      const tourObserver = new MutationObserver(() => {
        S.tourOpen = !tour.hidden;
        sync();
      });
      tourObserver.observe(tour, { attributes: true, attributeFilter: ['hidden'] });
      S.observers.push(tourObserver);
      S.tourOpen = !tour.hidden;
    }
  }

  function init() {
    if (S.ctx) return true;

    let canvas = document.getElementById(CANVAS_ID);
    S.ownsCanvas = !canvas;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = CANVAS_ID;
      document.body.prepend(canvas);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed', top: '0', left: '0', zIndex: '0', pointerEvents: 'none', display: 'block'
    });

    S.canvas = canvas;
    S.ctx = ctx;
    S.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    S.theme = readTheme();
    buildSprites();
    bindEvents();
    resize();
    sync();
    return true;
  }

  function destroy() {
    stop();
    if (S.events) S.events.abort();
    S.observers.forEach((observer) => observer.disconnect());
    S.observers = [];
    if (S.ownsCanvas && S.canvas) S.canvas.remove();
    S.canvas = S.ctx = S.events = null;
    S.particles = [];
    S.width = S.height = 0;
    S.manualPause = S.tourOpen = false;
    resetPointer();
  }

  Vault3D.AmbientBg = {
    init,
    destroy,
    setTheme,
    pause() { S.manualPause = true; sync(); },
    resume() { S.manualPause = false; sync(); },
    isRunning: () => S.raf !== 0
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window, document);
