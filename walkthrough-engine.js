/* ============================================================================
 * walkthrough-engine.js
 * Vault3D Walkthrough Engine  (window.Vault3D.WalkthroughEngine)
 * Procedural PBR Textures     (window.Vault3D.TextureHelpers)
 *
 * Project : kontrakan-3d-showcase (3D virtual walkthrough Kontrakan Bapak Deni Priatno)
 * Requires: THREE (r128 - r16x, global `window.THREE`) loaded BEFORE this file.
 *
 * ---------------------------------------------------------------------------
 * KONTRAK SCENE BUILDER (Akun 2, 3, 4)
 *   window.Vault3D.SceneBuilders[propertyData.id](THREE, TextureHelpers, propertyData, doorNumber)
 *   harus mengembalikan object:
 *   {
 *     group:            THREE.Group (seluruh geometri properti),
 *     waypoints:        [{ id, label, pct, pos:[x,y,z], lookAt:[x,y,z], interior?:bool }],
 *                       -> milestone untuk tombol quick-jump (juga dipakai sebagai titik spline
 *                          kamera bila `cameraPath` tidak diberikan),
 *     cameraPath:       (opsional) [{ pos, lookAt, pct?, interior? }] titik kontrol spline yang lebih rapat,
 *     doorsToAnimate:   [{ pivot, openAngle, triggerPct, range? }],
 *     interiorLights:   (opsional) [{ x, y, z, color?, intensity?, distance? }],
 *     rooms:            (opsional) [{ x, z, y?, width, depth, height? }]  -> lampu hangat otomatis,
 *     onFrame:          (opsional) function (timeSec, progressPct, dt),
 *     animated:         (opsional) true bila ada objek yang bergerak tiap frame (update shadow tiap frame),
 *     background / fog: (opsional) override latar & kabut
 *   }
 *   Posisi boleh berupa array [x,y,z], THREE.Vector3, atau {x,y,z}.
 *
 * INTERAKSI (window.Vault3D.Interact), daftarkan DI DALAM SceneBuilder:
 *   var IX = window.Vault3D && window.Vault3D.Interact;
 *   if (IX) IX.register(mesh, { id, label, group, initialState, onToggle(state), onUpdate(dt, state),
 *                               onDispose(), statusText(state), maxDistance });
 *   - initialState boolean (atau {on:boolean}) dibalik otomatis, lalu onToggle menerima nilai baru.
 *   - onToggle boleh mengembalikan state pengganti (untuk state non-boolean).
 *   - onUpdate mengembalikan true bila ada objek bergerak (bayangan dihitung ulang).
 *   - Registry dikosongkan otomatis pada loadProperty() dan disposeScene().
 *
 * CATATAN TEKSTUR: gunakan H.makeMaterial(tex) + H.makeBox / H.makePlane (UV berskala meter,
 * repeat tetap 1,1). Untuk geometri kustom gunakan H.fitRepeat(tex, lebarMeter, tinggiMeter).
 * ========================================================================== */
(function (window, document) {
  'use strict';

  var V = (window.Vault3D = window.Vault3D || {});
  var H = {};       // TextureHelpers
  var Engine = {};  // WalkthroughEngine

  /* ------------------------------------------------------------------------
   * Utilities
   * ---------------------------------------------------------------------- */
  function def(v, d) { return v === undefined || v === null ? d : v; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  function toRGB(h) {
    if (typeof h === 'string') {
      h = h.replace('#', '');
      if (h.length === 3) h = h.split('').map(function (ch) { return ch + ch; }).join('');
      h = parseInt(h, 16);
    }
    return { r: (h >> 16) & 255, g: (h >> 8) & 255, b: h & 255 };
  }
  function c8(v) { return Math.max(0, Math.min(255, Math.round(v))); }
  function css(c, k, a) {
    k = k === undefined ? 1 : k;
    return 'rgba(' + c8(c.r * k) + ',' + c8(c.g * k) + ',' + c8(c.b * k) + ',' + (a === undefined ? 1 : a) + ')';
  }
  function rgbArr(arr, k) { return 'rgb(' + c8(arr[0] * k) + ',' + c8(arr[1] * k) + ',' + c8(arr[2] * k) + ')'; }

  function mkCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return { c: c, ctx: c.getContext('2d') };
  }

  // Gambar ulang elemen yang dekat tepi pada offset +-S agar tekstur seamless.
  function wrapDraw(S, x, y, r, fn) {
    for (var dx = -S; dx <= S; dx += S) {
      for (var dy = -S; dy <= S; dy += S) {
        if (x + dx + r < 0 || x + dx - r > S || y + dy + r < 0 || y + dy - r > S) continue;
        fn(x + dx, y + dy);
      }
    }
  }

  function noisePass(ctx, w, h, amp, R) {
    var id = ctx.getImageData(0, 0, w, h), d = id.data, i, n;
    for (i = 0; i < d.length; i += 4) {
      n = (R() - 0.5) * amp;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(id, 0, 0);
  }

  // Periodic value-noise (seamless) -------------------------------------
  function gridNoise(nx, ny, R) {
    var g = new Float32Array(nx * ny), i;
    for (i = 0; i < g.length; i++) g[i] = R();
    return g;
  }
  function sampleGrid(g, nx, ny, u, v) {
    var x = u * nx, y = v * ny, x0 = Math.floor(x), y0 = Math.floor(y);
    var fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var xa = ((x0 % nx) + nx) % nx, xb = (xa + 1) % nx;
    var ya = ((y0 % ny) + ny) % ny, yb = (ya + 1) % ny;
    var a = g[ya * nx + xa], b = g[ya * nx + xb], c = g[yb * nx + xa], d = g[yb * nx + xb];
    var top = a + (b - a) * fx, bot = c + (d - c) * fx;
    return top + (bot - top) * fy;
  }
  function makeFBM(seed, nx, ny, oct) {
    var R = rng(seed), gs = [], i, sx, sy;
    for (i = 0; i < oct; i++) {
      sx = nx << i; sy = ny << i;
      gs.push({ g: gridNoise(sx, sy, R), nx: sx, ny: sy });
    }
    return function (u, v) {
      var s = 0, a = 1, t = 0, k;
      for (k = 0; k < oct; k++) {
        s += sampleGrid(gs[k].g, gs[k].nx, gs[k].ny, u, v) * a;
        t += a; a *= 0.5;
      }
      return s / t;
    };
  }
  function hash2(a, b) {
    var s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  /* ------------------------------------------------------------------------
   * Color helpers (kompatibel r128 .. r16x)
   * ---------------------------------------------------------------------- */
  function col(hex) {
    var T = window.THREE, c = new T.Color(hex);
    var CM = T.ColorManagement;
    var managed = !!(CM && CM.enabled && CM.legacyMode !== true);
    if (!managed && c.convertSRGBToLinear) c.convertSRGBToLinear();
    return c;
  }
  H.col = col;

  function setSRGB(t) {
    var T = window.THREE;
    if (T.SRGBColorSpace !== undefined) t.colorSpace = T.SRGBColorSpace;
    else if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
  }

  /* ------------------------------------------------------------------------
   * Texture plumbing
   * ---------------------------------------------------------------------- */
  H.maxAnisotropy = 8;
  H.envMap = null;

  function makeTex(canvas, srgb) {
    var T = window.THREE, t = new T.CanvasTexture(canvas);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = H.maxAnisotropy;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.magFilter = T.LinearFilter;
    if (srgb) setSRGB(t);
    t.needsUpdate = true;
    return t;
  }

  function pack(colorCv, bumpCv, roughCv, spanX, spanY, bumpScale, name) {
    var tex = makeTex(colorCv, true);
    var bump = bumpCv ? makeTex(bumpCv, false) : null;
    var rough = roughCv ? makeTex(roughCv, false) : bump;
    tex.name = name;
    tex.userData = {
      procedural: true, name: name,
      spanX: spanX, spanY: spanY,           // ukuran 1 tile tekstur dalam meter
      bumpMap: bump, roughnessMap: rough, bumpScale: bumpScale
    };
    return tex;
  }

  H.fitRepeat = function (tex, widthM, heightM) {
    if (!tex) return tex;
    var u = tex.userData || {};
    var rx = Math.max(0.01, widthM / (u.spanX || 1));
    var ry = Math.max(0.01, heightM / (u.spanY || 1));
    [tex, u.bumpMap, u.roughnessMap].forEach(function (t) { if (t) t.repeat.set(rx, ry); });
    return tex;
  };

  var cache = {};
  H.cacheGet = function (key, factory) {
    if (!Object.prototype.hasOwnProperty.call(cache, key)) cache[key] = factory();
    return cache[key];
  };
  H.resetCache = function () { cache = {}; };

  H.applyGloss = function (m, intensity) {
    if (H.envMap && m) {
      m.envMap = H.envMap;
      m.envMapIntensity = def(intensity, 0.4);
      m.needsUpdate = true;
    }
    return m;
  };

  H.makeMaterial = function (tex, o) {
    o = o || {};
    var T = window.THREE, u = (tex && tex.userData) || {};
    var p = { map: tex, roughness: def(o.roughness, 1), metalness: def(o.metalness, 0) };
    if (u.bumpMap && o.bump !== false) { p.bumpMap = u.bumpMap; p.bumpScale = def(o.bumpScale, def(u.bumpScale, 0.5)); }
    if (u.roughnessMap && o.roughMap !== false) p.roughnessMap = u.roughnessMap;
    if (o.color !== undefined) p.color = col(o.color);
    if (o.side !== undefined) p.side = o.side;
    var m = new T.MeshStandardMaterial(p);
    if (o.gloss) H.applyGloss(m, o.gloss);
    return m;
  };

  H.mat = function (color, o) {
    o = o || {};
    var key = ['mat', color, def(o.roughness, 0.85), def(o.metalness, 0), def(o.opacity, 1), def(o.side, 0),
      def(o.emissive, 0), def(o.emissiveIntensity, 1), def(o.envIntensity, 0)].join('|');
    return H.cacheGet(key, function () {
      var T = window.THREE;
      var m = new T.MeshStandardMaterial({ color: col(color), roughness: def(o.roughness, 0.85), metalness: def(o.metalness, 0) });
      if (o.opacity !== undefined && o.opacity < 1) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = o.depthWrite === true; }
      if (o.side !== undefined) m.side = o.side;
      if (o.emissive !== undefined) { m.emissive = col(o.emissive); m.emissiveIntensity = def(o.emissiveIntensity, 1); }
      if (o.envIntensity) H.applyGloss(m, o.envIntensity);
      return m;
    });
  };

  /* ------------------------------------------------------------------------
   * 1. PROCEDURAL TEXTURES
   * ---------------------------------------------------------------------- */

  // ---- 1a. Carport patterned ceramic tile (terracotta-beige floral/geometric)
  var PAL_TILE_COLOR = { base: '#dcc3a0', corner: '#c9805a', line: '#b1673f', border: '#a85b36', diamond: '#efdcc0', petalA: '#b8512f', petalB: '#d68f5c', centre: '#7c3a22' };
  var PAL_TILE_BUMP = { base: '#8c8c8c', corner: '#a8a8a8', line: '#c0c0c0', border: '#d8d8d8', diamond: '#9a9a9a', petalA: '#e0e0e0', petalB: '#c8c8c8', centre: '#f0f0f0' };

  function drawPatternTile(ctx, x0, y0, ts, P) {
    var g = 4, cx = x0 + ts / 2, cy = y0 + ts / 2, i, dr = ts * 0.34;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0 + g, y0 + g, ts - 2 * g, ts - 2 * g); ctx.clip();
    ctx.fillStyle = P.base; ctx.fillRect(x0, y0, ts, ts);
    var corners = [[x0, y0], [x0 + ts, y0], [x0, y0 + ts], [x0 + ts, y0 + ts]];
    ctx.fillStyle = P.corner;
    corners.forEach(function (c) { ctx.beginPath(); ctx.arc(c[0], c[1], ts * 0.2, 0, 6.2832); ctx.fill(); });
    ctx.strokeStyle = P.line; ctx.lineWidth = 4;
    corners.forEach(function (c) { ctx.beginPath(); ctx.arc(c[0], c[1], ts * 0.27, 0, 6.2832); ctx.stroke(); });
    ctx.lineWidth = 8; ctx.strokeStyle = P.border; ctx.strokeRect(x0 + 18, y0 + 18, ts - 36, ts - 36);
    ctx.lineWidth = 3; ctx.strokeStyle = P.line; ctx.strokeRect(x0 + 30, y0 + 30, ts - 60, ts - 60);
    ctx.beginPath();
    ctx.moveTo(cx, cy - dr); ctx.lineTo(cx + dr, cy); ctx.lineTo(cx, cy + dr); ctx.lineTo(cx - dr, cy); ctx.closePath();
    ctx.fillStyle = P.diamond; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = P.border; ctx.stroke();
    for (i = 0; i < 8; i++) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * Math.PI / 4);
      ctx.beginPath(); ctx.ellipse(0, -ts * 0.14, ts * 0.045, ts * 0.11, 0, 0, 6.2832);
      ctx.fillStyle = (i % 2) ? P.petalA : P.petalB; ctx.fill();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, ts * 0.055, 0, 6.2832); ctx.fillStyle = P.centre; ctx.fill();
    ctx.fillStyle = P.border;
    [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].forEach(function (d) {
      ctx.beginPath(); ctx.arc(x0 + ts * d[0], y0 + ts * d[1], ts * 0.018, 0, 6.2832); ctx.fill();
    });
    ctx.restore();
  }

  H.createPatternedTileTexture = function () {
    var S = 1024, N = 4, ts = S / N, g = 4, tx, ty;
    var c = mkCanvas(S, S), b = mkCanvas(S, S), r = mkCanvas(S, S), R = rng(1207);
    c.ctx.fillStyle = '#8e7f6e'; c.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = '#101010'; b.ctx.fillRect(0, 0, S, S);
    r.ctx.fillStyle = '#e2e2e2'; r.ctx.fillRect(0, 0, S, S);
    for (ty = 0; ty < N; ty++) {
      for (tx = 0; tx < N; tx++) {
        var x0 = tx * ts, y0 = ty * ts;
        drawPatternTile(c.ctx, x0, y0, ts, PAL_TILE_COLOR);
        drawPatternTile(b.ctx, x0, y0, ts, PAL_TILE_BUMP);
        c.ctx.fillStyle = R() < 0.5 ? 'rgba(0,0,0,' + (R() * 0.07) + ')' : 'rgba(255,255,255,' + (R() * 0.06) + ')';
        c.ctx.fillRect(x0 + g, y0 + g, ts - 2 * g, ts - 2 * g);
        var gr = c.ctx.createLinearGradient(x0, y0, x0 + ts, y0 + ts);
        gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.07)');
        c.ctx.fillStyle = gr; c.ctx.fillRect(x0 + g, y0 + g, ts - 2 * g, ts - 2 * g);
        r.ctx.fillStyle = 'rgb(' + c8(105 + R() * 25) + ',' + c8(105 + R() * 25) + ',' + c8(105 + R() * 25) + ')';
        r.ctx.fillRect(x0 + g, y0 + g, ts - 2 * g, ts - 2 * g);
      }
    }
    noisePass(c.ctx, S, S, 12, R);
    return pack(c.c, b.c, r.c, 1.2, 1.2, 0.8, 'tile-patterned');
  };

  // ---- 1b. Glossy 40x40 residential floor tile
  H.createGlossyFloorTileTexture = function (baseHex, groutHex) {
    baseHex = def(baseHex, '#d9d5cc'); groutHex = def(groutHex, '#9b968c');
    var S = 1024, N = 4, ts = S / N, g = 3, tx, ty, v;
    var c = mkCanvas(S, S), b = mkCanvas(S, S), r = mkCanvas(S, S), R = rng(4021);
    var base = toRGB(baseHex), grout = toRGB(groutHex);
    c.ctx.fillStyle = css(grout, 1); c.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = '#0a0a0a'; b.ctx.fillRect(0, 0, S, S);
    r.ctx.fillStyle = 'rgb(215,215,215)'; r.ctx.fillRect(0, 0, S, S);
    for (ty = 0; ty < N; ty++) {
      for (tx = 0; tx < N; tx++) {
        var x0 = tx * ts, y0 = ty * ts, ix = x0 + g, iy = y0 + g, iw = ts - 2 * g;
        c.ctx.fillStyle = css(base, 0.95 + R() * 0.08); c.ctx.fillRect(ix, iy, iw, iw);
        c.ctx.save(); c.ctx.beginPath(); c.ctx.rect(ix, iy, iw, iw); c.ctx.clip();
        for (v = 0; v < 3; v++) {
          c.ctx.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,' + (0.08 + R() * 0.1) + ')' : 'rgba(90,80,70,' + (0.05 + R() * 0.07) + ')';
          c.ctx.lineWidth = 0.6 + R() * 1.6;
          c.ctx.beginPath(); c.ctx.moveTo(x0 + R() * ts, y0);
          c.ctx.bezierCurveTo(x0 + R() * ts, y0 + ts * 0.33, x0 + R() * ts, y0 + ts * 0.66, x0 + R() * ts, y0 + ts);
          c.ctx.stroke();
        }
        var gr = c.ctx.createLinearGradient(ix, iy, ix + iw, iy + iw);
        gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.03)'); gr.addColorStop(1, 'rgba(0,0,0,0.05)');
        c.ctx.fillStyle = gr; c.ctx.fillRect(ix, iy, iw, iw);
        c.ctx.restore();
        c.ctx.lineWidth = 2;
        c.ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        c.ctx.beginPath(); c.ctx.moveTo(ix, iy + iw); c.ctx.lineTo(ix, iy); c.ctx.lineTo(ix + iw, iy); c.ctx.stroke();
        c.ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        c.ctx.beginPath(); c.ctx.moveTo(ix + iw, iy); c.ctx.lineTo(ix + iw, iy + iw); c.ctx.lineTo(ix, iy + iw); c.ctx.stroke();
        b.ctx.fillStyle = 'rgb(190,190,190)'; b.ctx.fillRect(ix, iy, iw, iw);
        var rv = c8(55 + R() * 18);
        r.ctx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')'; r.ctx.fillRect(ix, iy, iw, iw);
      }
    }
    noisePass(c.ctx, S, S, 6, R);
    return pack(c.c, b.c, r.c, 1.6, 1.6, 0.35, 'tile-glossy');
  };

  // ---- 1c. Plaster wall (+ optional damp patina at the bottom)
  H.createPlasterWallTexture = function (baseHex, weatheredBottom) {
    baseHex = def(baseHex, '#e8e0cf');
    var S = 1024, i, R = rng(9091), c = mkCanvas(S, S), b = mkCanvas(S, S), base = toRGB(baseHex);
    c.ctx.fillStyle = css(base, 1); c.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = 'rgb(128,128,128)'; b.ctx.fillRect(0, 0, S, S);

    for (i = 0; i < 150; i++) {
      var x = R() * S, y = R() * S, rad = 40 + R() * 150, light = R() < 0.5, a = 0.02 + R() * 0.045;
      wrapDraw(S, x, y, rad, function (px, py) {
        var cc = light ? '255,255,255' : '60,50,35', bb = light ? '255,255,255' : '0,0,0';
        var gr = c.ctx.createRadialGradient(px, py, 0, px, py, rad);
        gr.addColorStop(0, 'rgba(' + cc + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + cc + ',0)');
        c.ctx.fillStyle = gr; c.ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        var gb = b.ctx.createRadialGradient(px, py, 0, px, py, rad);
        gb.addColorStop(0, 'rgba(' + bb + ',' + (a * 1.6) + ')'); gb.addColorStop(1, 'rgba(' + bb + ',0)');
        b.ctx.fillStyle = gb; b.ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      });
    }
    for (i = 0; i < 70; i++) {
      var sx = R() * S, sy = R() * S, sr = 60 + R() * 140, a0 = R() * 6.28, a1 = a0 + 0.6 + R(), lw = 12 + R() * 18;
      var sl = R() < 0.5, sa = 0.025 + R() * 0.03;
      wrapDraw(S, sx, sy, sr + 30, function (px, py) {
        c.ctx.strokeStyle = sl ? 'rgba(255,255,255,' + sa + ')' : 'rgba(70,55,40,' + sa + ')';
        c.ctx.lineWidth = lw; c.ctx.beginPath(); c.ctx.arc(px, py, sr, a0, a1); c.ctx.stroke();
        b.ctx.strokeStyle = sl ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
        b.ctx.lineWidth = lw; b.ctx.beginPath(); b.ctx.arc(px, py, sr, a0, a1); b.ctx.stroke();
      });
    }
    for (i = 0; i < 2200; i++) {
      var px2 = R() * S, py2 = R() * S, sz = 1 + R() * 1.5, dk = R() < 0.6;
      c.ctx.fillStyle = dk ? 'rgba(70,55,40,0.22)' : 'rgba(255,255,255,0.25)';
      c.ctx.fillRect(px2, py2, sz, sz);
      b.ctx.fillStyle = dk ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)';
      b.ctx.fillRect(px2, py2, sz, sz);
    }
    for (i = 0; i < 2; i++) {
      var kx = 100 + R() * 800, ky = 100 + R() * 600;
      c.ctx.strokeStyle = 'rgba(60,45,30,0.22)'; c.ctx.lineWidth = 1;
      c.ctx.beginPath(); c.ctx.moveTo(kx, ky);
      for (var s = 0; s < 14; s++) { kx += (R() - 0.5) * 22; ky += 8 + R() * 12; c.ctx.lineTo(kx, ky); }
      c.ctx.stroke();
    }
    noisePass(c.ctx, S, S, 16, R);
    noisePass(b.ctx, S, S, 60, R);

    if (weatheredBottom) {
      var top = S * 0.70;
      var edge = function (xx) {
        return top + Math.sin(xx / S * 6.2832 * 3) * 12 + Math.sin(xx / S * 6.2832 * 7 + 1.3) * 7 + Math.sin(xx / S * 6.2832 * 17 + 0.4) * 3;
      };
      var gr2 = c.ctx.createLinearGradient(0, S * 0.62, 0, S);
      gr2.addColorStop(0, 'rgba(72,78,58,0)'); gr2.addColorStop(0.18, 'rgba(72,78,58,0.20)');
      gr2.addColorStop(0.55, 'rgba(58,60,46,0.42)'); gr2.addColorStop(1, 'rgba(36,34,28,0.66)');
      c.ctx.fillStyle = gr2; c.ctx.beginPath(); c.ctx.moveTo(0, S);
      for (var xx = 0; xx <= S; xx += 8) c.ctx.lineTo(xx, edge(xx) - 28);
      c.ctx.lineTo(S, S); c.ctx.closePath(); c.ctx.fill();
      for (i = 0; i < 45; i++) {
        var stx = R() * S, stw = 3 + R() * 11, stl = 40 + R() * 180, sty = edge(stx);
        var sg = c.ctx.createLinearGradient(0, sty - stl, 0, sty + 20);
        sg.addColorStop(0, 'rgba(50,48,38,0)'); sg.addColorStop(1, 'rgba(50,48,38,' + (0.10 + R() * 0.14) + ')');
        c.ctx.fillStyle = sg; c.ctx.fillRect(stx, sty - stl, stw, stl + 20);
      }
      for (i = 0; i < 26; i++) {
        var mx = R() * S, my = S * (0.80 + R() * 0.2), mr = 20 + R() * 60;
        var mg = c.ctx.createRadialGradient(mx, my, 0, mx, my, mr);
        mg.addColorStop(0, 'rgba(60,80,40,' + (0.14 + R() * 0.14) + ')'); mg.addColorStop(1, 'rgba(60,80,40,0)');
        c.ctx.fillStyle = mg; c.ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
      }
      for (i = 0; i < 900; i++) {
        b.ctx.fillStyle = 'rgba(255,255,255,0.4)';
        b.ctx.fillRect(R() * S, S * (0.72 + R() * 0.28), 1 + R() * 2, 1 + R() * 2);
      }
    }
    return pack(c.c, b.c, null, 2.0, weatheredBottom ? 3.0 : 2.0, 0.5, 'plaster');
  };

  // ---- 1d. Wood grain
  function drawWood(ctx, S, dark, mode, seed) {
    var R = rng(seed), isB = mode === 'bump', i, j, x;
    var P = dark ? ['#3f2615', '#52331c', '#2f1b0e'] : ['#b17a45', '#c58e55', '#9a6a38'];
    var planks = 4, ph = S / planks;
    for (i = 0; i < planks; i++) {
      var y0 = i * ph, pc = Math.floor(R() * 3);
      ctx.fillStyle = isB ? 'rgb(120,120,120)' : P[pc];
      ctx.fillRect(0, y0, S, ph);
      for (j = 0; j < 46; j++) {
        var yy = y0 + R() * ph, amp = 1 + R() * 5, kk = 1 + Math.floor(R() * 3), ph0 = R() * 6.28;
        var lw = 0.5 + R() * 1.8, al = 0.08 + R() * 0.22, pick = R();
        ctx.strokeStyle = isB ? 'rgba(0,0,0,' + (al + 0.1) + ')' :
          (pick < 0.7 ? 'rgba(20,10,4,' + al + ')' : 'rgba(255,225,180,' + (al * 0.5) + ')');
        ctx.lineWidth = lw; ctx.beginPath();
        for (x = 0; x <= S; x += 8) {
          var y = yy + Math.sin(x / S * 6.2832 * kk + ph0) * amp;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      var hasKnot = R() < 0.55, kx = 90 + R() * (S - 180), ky = y0 + ph * (0.3 + R() * 0.4);
      if (hasKnot) {
        for (j = 5; j > 0; j--) {
          ctx.strokeStyle = isB ? 'rgba(0,0,0,0.35)' : 'rgba(25,12,5,0.30)'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.ellipse(kx, ky, j * 7, j * 3.2, 0, 0, 6.2832); ctx.stroke();
        }
        ctx.fillStyle = isB ? 'rgba(0,0,0,0.5)' : 'rgba(20,9,3,0.55)';
        ctx.beginPath(); ctx.ellipse(kx, ky, 4, 2.2, 0, 0, 6.2832); ctx.fill();
      }
      ctx.fillStyle = isB ? '#000' : 'rgba(10,5,2,0.85)'; ctx.fillRect(0, y0, S, 3);
      ctx.fillStyle = isB ? 'rgba(255,255,255,0.3)' : 'rgba(255,230,190,0.18)'; ctx.fillRect(0, y0 + 3, S, 1.5);
    }
  }
  H.createWoodTexture = function (dark) {
    var S = 512, c = mkCanvas(S, S), b = mkCanvas(S, S), seed = dark ? 3301 : 3302;
    drawWood(c.ctx, S, !!dark, 'color', seed);
    drawWood(b.ctx, S, !!dark, 'bump', seed);
    noisePass(c.ctx, S, S, 10, rng(seed + 1));
    return pack(c.c, b.c, null, 1.0, 1.0, 0.4, dark ? 'wood-dark' : 'wood-light');
  };

  // ---- 1e. Corrugated asbestos roof
  H.createCorrugatedRoofTexture = function () {
    var S = 512, c = mkCanvas(S, S), b = mkCanvas(S, S), R = rng(7311), x, y, k;
    var idc = c.ctx.createImageData(S, S), idb = b.ctx.createImageData(S, S);
    var streak = makeFBM(11, 28, 2, 3), blot = makeFBM(23, 5, 5, 4), moss = makeFBM(37, 6, 6, 4);
    for (y = 0; y < S; y++) {
      for (x = 0; x < S; x++) {
        var u = x / S, v = y / S, wave = Math.sin(u * 6.2832 * 8);
        var sh = 0.80 + 0.20 * wave;
        var s = streak(u, v), bl = blot(u, v), ms = moss(u, v);
        var dirt = 0.78 + 0.3 * bl - 0.28 * smoothstep(0.55, 0.9, s) * (0.4 + 0.6 * v);
        var m = smoothstep(0.62, 0.82, ms) * (0.3 + 0.7 * v);
        var n = (R() - 0.5) * 14;
        var r = 170 * sh * dirt - m * 50 + n, g = 168 * sh * dirt + m * 6 + n, bb = 160 * sh * dirt - m * 55 + n;
        k = (y * S + x) * 4;
        idc.data[k] = r; idc.data[k + 1] = g; idc.data[k + 2] = bb; idc.data[k + 3] = 255;
        var hv = c8(128 + wave * 110 + (bl - 0.5) * 20);
        idb.data[k] = hv; idb.data[k + 1] = hv; idb.data[k + 2] = hv; idb.data[k + 3] = 255;
      }
    }
    c.ctx.putImageData(idc, 0, 0); b.ctx.putImageData(idb, 0, 0);
    return pack(c.c, b.c, null, 1.0, 1.0, 1.2, 'roof-corrugated');
  };

  // ---- 1f. Terracotta clay roof tiles (genteng)
  function drawClayTiles(ctx, S, mode) {
    var isB = mode === 'bump', rows = 8, cols = 8, th = S / rows, tw = S / cols, over = 16, r, c;
    ctx.fillStyle = isB ? 'rgb(20,20,20)' : '#5a2a18'; ctx.fillRect(0, 0, S, S);
    for (r = rows; r >= -1; r--) {
      var rr = ((r % rows) + rows) % rows, off = (rr % 2) * tw / 2;
      for (c = -1; c <= cols; c++) {
        var cc = ((c % cols) + cols) % cols, ha = hash2(rr, cc), hb = hash2(cc, rr + 9.7);
        var x = c * tw + off + 1, y = r * th, w = tw - 2, hh = th + over;
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + hh - 14);
        ctx.quadraticCurveTo(x + w, y + hh, x + w - 14, y + hh); ctx.lineTo(x + 14, y + hh);
        ctx.quadraticCurveTo(x, y + hh, x, y + hh - 14); ctx.closePath();
        var gr = ctx.createLinearGradient(0, y, 0, y + hh);
        if (isB) { gr.addColorStop(0, 'rgb(200,200,200)'); gr.addColorStop(1, 'rgb(110,110,110)'); }
        else {
          var bc = hb < 0.12 ? [122, 92, 64] : [178, 84, 48], kk = 0.86 + ha * 0.3;
          gr.addColorStop(0, rgbArr(bc, kk * 1.08)); gr.addColorStop(0.8, rgbArr(bc, kk * 0.92)); gr.addColorStop(1, rgbArr(bc, kk * 0.6));
        }
        ctx.fillStyle = gr; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = isB ? 'rgba(0,0,0,0.6)' : 'rgba(40,15,8,0.35)';
        ctx.beginPath(); ctx.moveTo(x + w / 2, y + 4); ctx.lineTo(x + w / 2, y + hh - 6); ctx.stroke();
        ctx.lineWidth = 1.5; ctx.strokeStyle = isB ? 'rgba(255,255,255,0.4)' : 'rgba(255,200,160,0.25)';
        ctx.beginPath(); ctx.moveTo(x + w / 2 + 2, y + 4); ctx.lineTo(x + w / 2 + 2, y + hh - 6); ctx.stroke();
        var sg = ctx.createLinearGradient(0, y + hh, 0, y + hh + 10);
        sg.addColorStop(0, isB ? 'rgba(0,0,0,0.7)' : 'rgba(0,0,0,0.38)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg; ctx.fillRect(x, y + hh, w, 10);
      }
    }
  }
  H.createClayTileRoofTexture = function () {
    var S = 512, c = mkCanvas(S, S), b = mkCanvas(S, S), R = rng(5521), i;
    drawClayTiles(c.ctx, S, 'color'); drawClayTiles(b.ctx, S, 'bump');
    for (i = 0; i < 30; i++) {
      var mx = R() * S, my = R() * S, mr = 18 + R() * 40, ma = 0.10 + R() * 0.16;
      wrapDraw(S, mx, my, mr, function (px, py) {
        var gr = c.ctx.createRadialGradient(px, py, 0, px, py, mr);
        gr.addColorStop(0, 'rgba(70,90,45,' + ma + ')'); gr.addColorStop(1, 'rgba(70,90,45,0)');
        c.ctx.fillStyle = gr; c.ctx.fillRect(px - mr, py - mr, mr * 2, mr * 2);
      });
    }
    noisePass(c.ctx, S, S, 12, R);
    return pack(c.c, b.c, null, 1.2, 1.2, 1.1, 'roof-clay');
  };

  // ---- 1g. Asphalt
  H.createAsphaltTexture = function () {
    var S = 512, c = mkCanvas(S, S), b = mkCanvas(S, S), R = rng(6143), x, y, k, s;
    var idc = c.ctx.createImageData(S, S), idb = b.ctx.createImageData(S, S);
    var big = makeFBM(5, 4, 4, 4), patch = makeFBM(17, 10, 10, 3);
    for (y = 0; y < S; y++) {
      for (x = 0; x < S; x++) {
        var u = x / S, v = y / S;
        var v0 = 52 + big(u, v) * 18 + (patch(u, v) - 0.5) * 14, n = (R() - 0.5) * 26, sp = R();
        if (sp > 0.985) n += 45 + R() * 45; else if (sp < 0.01) n -= 25;
        var val = clamp(v0 + n, 0, 255);
        k = (y * S + x) * 4;
        idc.data[k] = val; idc.data[k + 1] = val + 1; idc.data[k + 2] = val + 4; idc.data[k + 3] = 255;
        var bv = clamp(val * 1.6, 0, 255);
        idb.data[k] = bv; idb.data[k + 1] = bv; idb.data[k + 2] = bv; idb.data[k + 3] = 255;
      }
    }
    c.ctx.putImageData(idc, 0, 0); b.ctx.putImageData(idb, 0, 0);
    for (k = 0; k < 3; k++) {
      var cx = 80 + R() * 350, cy = 80 + R() * 350, lw = 1.2 + R() * 1.2;
      c.ctx.strokeStyle = 'rgba(15,15,17,0.75)'; c.ctx.lineWidth = lw;
      b.ctx.strokeStyle = 'rgba(0,0,0,0.9)'; b.ctx.lineWidth = lw;
      c.ctx.beginPath(); b.ctx.beginPath(); c.ctx.moveTo(cx, cy); b.ctx.moveTo(cx, cy);
      for (s = 0; s < 26; s++) {
        cx += (R() - 0.5) * 26 + 4; cy += (R() - 0.3) * 18;
        c.ctx.lineTo(cx, cy); b.ctx.lineTo(cx, cy);
      }
      c.ctx.stroke(); b.ctx.stroke();
    }
    var ox = 150 + R() * 200, oy = 150 + R() * 200, og = c.ctx.createRadialGradient(ox, oy, 0, ox, oy, 60);
    og.addColorStop(0, 'rgba(10,10,12,0.35)'); og.addColorStop(1, 'rgba(10,10,12,0)');
    c.ctx.fillStyle = og; c.ctx.fillRect(ox - 60, oy - 60, 120, 120);
    return pack(c.c, b.c, null, 3.0, 3.0, 0.9, 'asphalt');
  };

  // ---- 1h. Grass
  var GRASS_COLS = ['74,122,46', '92,140,52', '60,104,38', '110,150,60', '132,150,70'];
  function drawGrass(ctx, S, mode, seed) {
    var R = rng(seed), isB = mode === 'bump', i, n = 13000;
    for (i = 0; i < n; i++) {
      var x = R() * S, y = R() * S, len = 6 + R() * 11, ang = -Math.PI / 2 + (R() - 0.5) * 1.1;
      var ci = Math.floor(R() * GRASS_COLS.length), a = 0.45 + R() * 0.45, lw = 0.9 + R() * 1.0;
      var gv = c8(90 + R() * 160), bend = (R() - 0.5) * 4;
      var xs = [0], ys = [0];
      if (x < 20) xs.push(S); else if (x > S - 20) xs.push(-S);
      if (y < 20) ys.push(S); else if (y > S - 20) ys.push(-S);
      ctx.strokeStyle = isB ? 'rgba(' + gv + ',' + gv + ',' + gv + ',' + a + ')' : 'rgba(' + GRASS_COLS[ci] + ',' + a + ')';
      ctx.lineWidth = lw;
      for (var xi = 0; xi < xs.length; xi++) {
        for (var yi = 0; yi < ys.length; yi++) {
          var px = x + xs[xi], py = y + ys[yi];
          ctx.beginPath(); ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + Math.cos(ang) * len * 0.5 + bend, py + Math.sin(ang) * len * 0.5, px + Math.cos(ang) * len, py + Math.sin(ang) * len);
          ctx.stroke();
        }
      }
    }
  }
  H.createGrassTexture = function () {
    var S = 512, c = mkCanvas(S, S), b = mkCanvas(S, S), x, y, k;
    var id = c.ctx.createImageData(S, S), patch = makeFBM(3, 4, 4, 4), dry = makeFBM(29, 3, 3, 3);
    for (y = 0; y < S; y++) {
      for (x = 0; x < S; x++) {
        var u = x / S, v = y / S, t = patch(u, v), d = smoothstep(0.62, 0.8, dry(u, v));
        var r = lerp(lerp(63, 110, t), 141, d * 0.7), g = lerp(lerp(107, 156, t), 154, d * 0.7), bb = lerp(lerp(39, 60, t), 72, d * 0.7);
        k = (y * S + x) * 4;
        id.data[k] = r; id.data[k + 1] = g; id.data[k + 2] = bb; id.data[k + 3] = 255;
      }
    }
    c.ctx.putImageData(id, 0, 0);
    drawGrass(c.ctx, S, 'color', 8123);
    b.ctx.fillStyle = 'rgb(70,70,70)'; b.ctx.fillRect(0, 0, S, S);
    drawGrass(b.ctx, S, 'bump', 8123);
    return pack(c.c, b.c, null, 4.0, 4.0, 0.6, 'grass');
  };

  /* ------------------------------------------------------------------------
   * 2. SHARED MESH BUILDERS
   * ---------------------------------------------------------------------- */
  function scaleBoxUV(geo, w, h, d, sx, sy) {
    var uv = geo.attributes.uv, L = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], f, i, k;
    for (f = 0; f < 6; f++) {
      for (i = 0; i < 4; i++) {
        k = f * 4 + i;
        uv.setXY(k, uv.getX(k) * L[f][0] / sx, uv.getY(k) * L[f][1] / sy);
      }
    }
    uv.needsUpdate = true;
  }

  // makeBox(w, h, d, material|colorHex, {x,y,z, base, rx,ry,rz, castShadow, receiveShadow, parent, name, worldUV})
  H.makeBox = function (w, h, d, material, o) {
    o = o || {};
    var T = window.THREE, m = material;
    if (typeof m === 'number' || typeof m === 'string') m = H.mat(m, o.matOpts);
    var geo = new T.BoxGeometry(w, h, d);
    var tex = m && m.map;
    if (tex && tex.userData && tex.userData.spanX && o.worldUV !== false) scaleBoxUV(geo, w, h, d, tex.userData.spanX, tex.userData.spanY);
    var mesh = new T.Mesh(geo, m);
    mesh.position.set(def(o.x, 0), def(o.y, 0) + (o.base ? h / 2 : 0), def(o.z, 0));
    mesh.rotation.set(def(o.rx, 0), def(o.ry, 0), def(o.rz, 0));
    mesh.castShadow = o.castShadow !== false;
    mesh.receiveShadow = o.receiveShadow !== false;
    if (o.name) mesh.name = o.name;
    if (o.parent) o.parent.add(mesh);
    return mesh;
  };

  // makePlane(w, d, material|colorHex, {vertical, x,y,z, ry, parent}) -> lantai (default) atau dinding vertikal (menghadap +z)
  H.makePlane = function (w, d, material, o) {
    o = o || {};
    var T = window.THREE, m = material;
    if (typeof m === 'number' || typeof m === 'string') m = H.mat(m, o.matOpts);
    var geo = new T.PlaneGeometry(w, d);
    var tex = m && m.map;
    if (tex && tex.userData && tex.userData.spanX && o.worldUV !== false) {
      var uv = geo.attributes.uv, i;
      for (i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tex.userData.spanX, uv.getY(i) * d / tex.userData.spanY);
      uv.needsUpdate = true;
    }
    var mesh = new T.Mesh(geo, m);
    if (!o.vertical) mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.y = def(o.ry, 0);
    mesh.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0));
    mesh.receiveShadow = o.receiveShadow !== false;
    mesh.castShadow = o.castShadow === true;
    if (o.parent) o.parent.add(mesh);
    return mesh;
  };

  function woodMatFor(dark) {
    return H.cacheGet('woodMat|' + !!dark, function () {
      return H.makeMaterial(H.cacheGet('woodTex|' + !!dark, function () { return H.createWoodTexture(!!dark); }), { roughness: 0.9, bumpScale: 0.4 });
    });
  }
  function glassMat() {
    return H.cacheGet('glassMat', function () {
      var T = window.THREE;
      var m = new T.MeshStandardMaterial({ color: col(0xa9d3e6), roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
      H.applyGloss(m, 0.9);
      return m;
    });
  }

  // makeDoorWithPivot({x,y,z,ry,width,height,hinge:'left'|'right',dark,color,frameColor})
  // Pintu menghadap +z; terbuka menjauhi penonton (ke -z).
  H.makeDoorWithPivot = function (o) {
    o = o || {};
    var T = window.THREE, w = def(o.width, 0.9), h = def(o.height, 2.1), th = def(o.thickness, 0.045);
    var left = (o.hinge || 'left') === 'left', fw = def(o.frameWidth, 0.07), fd = def(o.frameDepth, 0.16);
    var dark = o.dark !== false;
    var root = new T.Group(); root.name = o.name || 'door';
    root.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); root.rotation.y = def(o.ry, 0);
    var leafMat = o.color !== undefined ? H.mat(o.color, { roughness: 0.55, metalness: def(o.metalness, 0.1) }) : woodMatFor(dark);
    var frameMat = o.frameColor !== undefined ? H.mat(o.frameColor, { roughness: 0.8 }) : leafMat;
    var panelMat = o.color !== undefined ? H.mat(o.color, { roughness: 0.5, metalness: 0.1 }) : H.mat(dark ? 0x3a2312 : 0x9a6a3a, { roughness: 0.75 });

    var frame = new T.Group(); frame.name = 'doorFrame'; root.add(frame);
    H.makeBox(fw, h + fw, fd, frameMat, { x: -(w / 2 + fw / 2), y: (h + fw) / 2, parent: frame });
    H.makeBox(fw, h + fw, fd, frameMat, { x: (w / 2 + fw / 2), y: (h + fw) / 2, parent: frame });
    H.makeBox(w + 2 * fw, fw, fd, frameMat, { x: 0, y: h + fw / 2, parent: frame });

    var pivot = new T.Group(); pivot.name = 'doorPivot';
    pivot.position.set(left ? -w / 2 : w / 2, 0, 0); root.add(pivot);
    var lw = w - 0.01, lx = left ? lw / 2 + 0.005 : -(lw / 2) - 0.005;
    var leaf = H.makeBox(lw, h - 0.02, th, leafMat, { x: lx, y: h / 2, parent: pivot, name: 'doorLeaf' });

    [1, -1].forEach(function (s) {
      H.makeBox(lw - 0.26, (h - 0.3) * 0.42, 0.012, panelMat, { x: lx, y: h * 0.72, z: s * (th / 2 + 0.004), parent: pivot });
      H.makeBox(lw - 0.26, (h - 0.3) * 0.34, 0.012, panelMat, { x: lx, y: h * 0.28, z: s * (th / 2 + 0.004), parent: pivot });
    });

    var brass = H.mat(0xb08d3a, { metalness: 0.85, roughness: 0.32 });
    var hx = left ? lx + lw / 2 - 0.09 : lx - lw / 2 + 0.09;
    [1, -1].forEach(function (s) {
      H.makeBox(0.045, 0.16, 0.012, brass, { x: hx, y: 1.0, z: s * (th / 2 + 0.006), parent: pivot, castShadow: false });
      var post = new T.Mesh(new T.CylinderGeometry(0.008, 0.008, 0.035, 8), brass);
      post.rotation.x = Math.PI / 2; post.position.set(hx, 1.0, s * (th / 2 + 0.02)); pivot.add(post);
      var lev = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, 0.12, 8), brass);
      lev.rotation.z = Math.PI / 2; lev.position.set(hx + (left ? -0.05 : 0.05), 1.0, s * (th / 2 + 0.035)); pivot.add(lev);
    });

    var openAngle = left ? 1.75 : -1.75;
    var res = {
      group: root, pivot: pivot, door: leaf, frame: frame, width: w, height: h, openAngle: openAngle,
      toAnimate: function (triggerPct, angle, range) {
        return { pivot: pivot, openAngle: angle === undefined ? openAngle : angle, triggerPct: triggerPct, range: range };
      }
    };
    if (o.parent) o.parent.add(root);
    return res;
  };

  // makeWindowWithBars({x,y,z,ry,width,height,bars,type:'casement'|'jalousie',panes,frameColor})
  H.makeWindowWithBars = function (o) {
    o = o || {};
    var T = window.THREE, w = def(o.width, 1.0), h = def(o.height, 1.1), fw = def(o.frameWidth, 0.06), dp = def(o.depth, 0.12);
    var root = new T.Group(); root.name = o.name || 'window';
    root.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); root.rotation.y = def(o.ry, 0);
    var frameMat = o.frameColor !== undefined ? H.mat(o.frameColor, { roughness: 0.7 }) : woodMatFor(o.dark !== false);
    var iw = w - 2 * fw, ih = h - 2 * fw, i;
    var frame = new T.Group(); frame.name = 'windowFrame'; root.add(frame);
    H.makeBox(w, fw, dp, frameMat, { x: 0, y: fw / 2, parent: frame });
    H.makeBox(w, fw, dp, frameMat, { x: 0, y: h - fw / 2, parent: frame });
    H.makeBox(fw, ih, dp, frameMat, { x: -(w / 2 - fw / 2), y: h / 2, parent: frame });
    H.makeBox(fw, ih, dp, frameMat, { x: (w / 2 - fw / 2), y: h / 2, parent: frame });
    var gm = glassMat(), glass = new T.Group(); glass.name = 'windowGlass'; root.add(glass);
    if ((o.type || 'casement') === 'jalousie') {
      var n = Math.max(4, Math.round(ih / 0.09));
      for (i = 0; i < n; i++) {
        var slat = H.makeBox(iw, 0.004, 0.075, gm, { x: 0, y: fw + (i + 0.5) * ih / n, parent: glass, castShadow: false, receiveShadow: false });
        slat.rotation.x = 0.45;
      }
    } else {
      H.makeBox(iw, ih, 0.008, gm, { x: 0, y: h / 2, parent: glass, castShadow: false, receiveShadow: false });
      var panes = Math.max(1, def(o.panes, 1));
      for (i = 1; i < panes; i++) H.makeBox(0.035, ih, dp * 0.7, frameMat, { x: -iw / 2 + i * iw / panes, y: h / 2, parent: frame });
    }
    var steel = H.mat(0x2a2a2c, { metalness: 0.6, roughness: 0.5 }), nb = def(o.bars, 5), bz = dp / 2 + 0.015;
    for (i = 1; i <= nb; i++) {
      var bar = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, ih + 0.02, 8), steel);
      bar.position.set(-iw / 2 + i * iw / (nb + 1), h / 2, bz); bar.castShadow = true; root.add(bar);
    }
    H.makeBox(iw, 0.02, 0.02, steel, { x: 0, y: fw + ih * 0.33, z: bz, parent: root });
    H.makeBox(iw, 0.02, 0.02, steel, { x: 0, y: fw + ih * 0.66, z: bz, parent: root });
    H.makeBox(w + 0.14, 0.045, dp + 0.1, H.mat(0xbdb7ab, { roughness: 0.9 }), { x: 0, y: -0.0225, z: 0.05, parent: root });
    if (o.parent) o.parent.add(root);
    return { group: root, glass: glass, frame: frame };
  };

  // makeBed({x,y,z,ry,width,length,frameColor,sheet,blanket,pillow})  kepala di -z
  H.makeBed = function (o) {
    o = o || {};
    var T = window.THREE, w = def(o.width, 1.6), l = def(o.length, 2.0);
    var g = new T.Group(); g.name = o.name || 'bed';
    g.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); g.rotation.y = def(o.ry, 0);
    var wood = H.mat(def(o.frameColor, 0x5b3a22), { roughness: 0.7 });
    var sheet = H.mat(def(o.sheet, 0xdfe7ef), { roughness: 0.95 });
    var blanket = H.mat(def(o.blanket, 0x6f93b5), { roughness: 0.95 });
    var pillow = H.mat(def(o.pillow, 0xf4f2ec), { roughness: 0.95 });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) {
      H.makeBox(0.06, 0.06, 0.06, wood, { x: p[0] * (w / 2 - 0.02), y: 0, z: p[1] * (l / 2 - 0.02), base: true, parent: g });
    });
    H.makeBox(w + 0.1, 0.2, l + 0.08, wood, { y: 0.06, base: true, parent: g });
    H.makeBox(w, 0.2, l, sheet, { y: 0.26, base: true, parent: g });
    H.makeBox(w + 0.06, 0.05, l * 0.62, blanket, { y: 0.45, z: l / 2 - l * 0.31 + 0.015, base: true, parent: g });
    H.makeBox(0.55, 0.13, 0.36, pillow, { x: -w * 0.25, y: 0.46, z: -l / 2 + 0.3, base: true, parent: g });
    H.makeBox(0.55, 0.13, 0.36, pillow, { x: w * 0.25, y: 0.46, z: -l / 2 + 0.3, base: true, parent: g });
    H.makeBox(w + 0.12, 0.95, 0.07, wood, { y: 0, z: -l / 2 - 0.07, base: true, parent: g });
    H.makeBox(w + 0.12, 0.42, 0.06, wood, { y: 0, z: l / 2 + 0.07, base: true, parent: g });
    if (o.parent) o.parent.add(g);
    return g;
  };

  // makeSofa({x,y,z,ry,width,depth,color})  menghadap +z
  H.makeSofa = function (o) {
    o = o || {};
    var T = window.THREE, w = def(o.width, 1.9), d = def(o.depth, 0.85);
    var g = new T.Group(); g.name = o.name || 'sofa';
    g.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); g.rotation.y = def(o.ry, 0);
    var fabric = H.mat(def(o.color, 0x6a5b4d), { roughness: 0.95 });
    var cushion = H.mat(def(o.cushion, 0x7b6b5b), { roughness: 0.95 });
    var wood = H.mat(0x3b2616, { roughness: 0.7 });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) {
      H.makeBox(0.06, 0.12, 0.06, wood, { x: p[0] * (w / 2 - 0.08), y: 0, z: p[1] * (d / 2 - 0.08), base: true, parent: g });
    });
    H.makeBox(w, 0.2, d, fabric, { y: 0.12, base: true, parent: g });
    var armW = 0.18, n = Math.max(2, Math.round((w - 2 * armW) / 0.6)), sw = (w - 2 * armW) / n, i;
    for (i = 0; i < n; i++) {
      H.makeBox(sw - 0.02, 0.16, d - 0.24, cushion, { x: -w / 2 + armW + sw * (i + 0.5), y: 0.32, z: 0.08, base: true, parent: g });
      H.makeBox(sw - 0.04, 0.42, 0.16, cushion, { x: -w / 2 + armW + sw * (i + 0.5), y: 0.4, z: -d / 2 + 0.3, base: true, parent: g, rx: -0.12 });
    }
    H.makeBox(w - 2 * armW, 0.5, 0.18, fabric, { y: 0.32, z: -d / 2 + 0.09, base: true, parent: g });
    H.makeBox(armW, 0.34, d, fabric, { x: -w / 2 + armW / 2, y: 0.32, base: true, parent: g });
    H.makeBox(armW, 0.34, d, fabric, { x: w / 2 - armW / 2, y: 0.32, base: true, parent: g });
    if (o.parent) o.parent.add(g);
    return g;
  };

  // makeKitchenCounter({x,y,z,ry,length,depth,height,withSink,withStove,upper})  belakang di -z
  H.makeKitchenCounter = function (o) {
    o = o || {};
    var T = window.THREE, L = def(o.length, 2.4), D = def(o.depth, 0.6), Ht = def(o.height, 0.88);
    var g = new T.Group(); g.name = o.name || 'kitchenCounter';
    g.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); g.rotation.y = def(o.ry, 0);
    var body = H.mat(def(o.bodyColor, 0xcdbb9f), { roughness: 0.7 });
    var door = H.mat(def(o.doorColor, 0x8a6544), { roughness: 0.65 });
    var top = H.mat(0x2e2e30, { roughness: 0.25, metalness: 0.1, envIntensity: 0.4 });
    var steel = H.mat(0xc4c8cc, { metalness: 0.9, roughness: 0.3 });
    var dark = H.mat(0x1b1b1d, { roughness: 0.6, metalness: 0.3 });
    var i;
    H.makeBox(L, 0.1, D - 0.06, dark, { y: 0, base: true, z: 0.02, parent: g });
    H.makeBox(L, Ht - 0.14, D, body, { y: 0.1, base: true, parent: g });
    var n = Math.max(2, Math.round(L / 0.6)), cw = L / n;
    for (i = 0; i < n; i++) {
      H.makeBox(cw - 0.03, Ht - 0.2, 0.025, door, { x: -L / 2 + cw * (i + 0.5), y: 0.13, z: D / 2 + 0.012, base: true, parent: g });
      H.makeBox(0.012, 0.12, 0.02, steel, { x: -L / 2 + cw * (i + 0.5) + (i % 2 ? -0.1 : 0.1), y: Ht - 0.28, z: D / 2 + 0.035, parent: g, castShadow: false });
    }
    H.makeBox(L + 0.02, 0.04, D + 0.03, top, { y: Ht - 0.04, base: true, z: 0.012, parent: g });
    var tileMat = H.cacheGet('kitchenTileMat', function () {
      return H.makeMaterial(H.createGlossyFloorTileTexture('#e9eef0', '#c3cacd'), { roughness: 1, gloss: 0.3 });
    });
    H.makeBox(L, 0.5, 0.02, tileMat, { y: Ht, z: -D / 2 + 0.01, base: true, parent: g });
    if (o.withSink !== false) {
      var sx = -L * 0.25;
      H.makeBox(0.7, 0.012, 0.42, steel, { x: sx, y: Ht, z: 0.02, base: true, parent: g, castShadow: false });
      H.makeBox(0.5, 0.004, 0.26, dark, { x: sx, y: Ht + 0.012, z: 0.02, base: true, parent: g, castShadow: false });
      var stem = new T.Mesh(new T.CylinderGeometry(0.014, 0.014, 0.26, 10), steel);
      stem.position.set(sx, Ht + 0.13, -D / 2 + 0.1); stem.castShadow = true; g.add(stem);
      var spout = new T.Mesh(new T.CylinderGeometry(0.011, 0.011, 0.18, 10), steel);
      spout.rotation.x = Math.PI / 2; spout.position.set(sx, Ht + 0.26, -D / 2 + 0.19); g.add(spout);
    }
    if (o.withStove !== false) {
      var tx = L * 0.25;
      H.makeBox(0.7, 0.08, 0.4, dark, { x: tx, y: Ht, z: 0.02, base: true, parent: g });
      [-0.17, 0.17].forEach(function (dx) {
        var ring = new T.Mesh(new T.CylinderGeometry(0.085, 0.085, 0.012, 20), H.mat(0x3a3a3c, { metalness: 0.7, roughness: 0.4 }));
        ring.position.set(tx + dx, Ht + 0.086, 0.02); g.add(ring);
        var flame = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 0.008, 16), H.mat(0x111111, { roughness: 0.5 }));
        flame.position.set(tx + dx, Ht + 0.094, 0.02); g.add(flame);
        var knob = new T.Mesh(new T.CylinderGeometry(0.016, 0.016, 0.02, 10), steel);
        knob.rotation.x = Math.PI / 2; knob.position.set(tx + dx, Ht + 0.04, 0.225); g.add(knob);
      });
    }
    if (o.upper !== false) {
      var un = Math.max(2, Math.round(L / 0.6)), uw = L / un;
      H.makeBox(L, 0.62, 0.32, body, { y: Ht + 0.85, z: -D / 2 + 0.16, base: true, parent: g });
      for (i = 0; i < un; i++) H.makeBox(uw - 0.03, 0.56, 0.02, door, { x: -L / 2 + uw * (i + 0.5), y: Ht + 0.88, z: -D / 2 + 0.33, base: true, parent: g });
    }
    if (o.parent) o.parent.add(g);
    return g;
  };

  // makeBathroomFixtures({x,y,z,ry,width,depth,toilet:'seat'|'squat',basin,shower})  belakang di -z
  H.makeBathroomFixtures = function (o) {
    o = o || {};
    var T = window.THREE, w = def(o.width, 1.6), d = def(o.depth, 1.7);
    var g = new T.Group(); g.name = o.name || 'bathroomFixtures';
    g.position.set(def(o.x, 0), def(o.y, 0), def(o.z, 0)); g.rotation.y = def(o.ry, 0);
    var ceramic = H.mat(0xf6f6f2, { roughness: 0.15, envIntensity: 0.4 });
    var steel = H.mat(0xc4c8cc, { metalness: 0.9, roughness: 0.3 });
    var tx = -w / 2 + 0.38, tz = -d / 2 + 0.38, c;
    if ((o.toilet || 'seat') === 'squat') {
      H.makeBox(0.5, 0.03, 0.7, ceramic, { x: tx, y: 0, z: tz + 0.2, base: true, parent: g });
      c = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.035, 16), H.mat(0x101012, { roughness: 0.4 }));
      c.position.set(tx, 0.02, tz + 0.05); g.add(c);
      [-0.13, 0.13].forEach(function (dx) { H.makeBox(0.12, 0.02, 0.2, ceramic, { x: tx + dx, y: 0.03, z: tz + 0.2, base: true, parent: g }); });
    } else {
      var bowl = new T.Mesh(new T.CylinderGeometry(0.19, 0.13, 0.4, 24), ceramic);
      bowl.scale.z = 1.35; bowl.position.set(tx, 0.2, tz + 0.12); bowl.castShadow = bowl.receiveShadow = true; g.add(bowl);
      var ring = new T.Mesh(new T.TorusGeometry(0.17, 0.025, 8, 24), H.mat(0xfafafa, { roughness: 0.3 }));
      ring.rotation.x = Math.PI / 2; ring.scale.y = 1.35; ring.position.set(tx, 0.41, tz + 0.12); g.add(ring);
      H.makeBox(0.4, 0.4, 0.2, ceramic, { x: tx, y: 0.4, z: -d / 2 + 0.12, base: true, parent: g });
      c = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 0.02, 10), steel);
      c.position.set(tx, 0.81, -d / 2 + 0.12); g.add(c);
    }
    var bx = w / 2 - 0.4, bz = -d / 2 + 0.34;
    var tileMat = H.cacheGet('bakTileMat', function () {
      return H.makeMaterial(H.createGlossyFloorTileTexture('#cfe3e6', '#a9bcc0'), { roughness: 1, gloss: 0.25 });
    });
    H.makeBox(0.7, 0.75, 0.55, tileMat, { x: bx, y: 0, z: bz, base: true, parent: g });
    var water = H.makeBox(0.58, 0.004, 0.43, H.mat(0x5aa7b5, { opacity: 0.8, roughness: 0.05, metalness: 0.1 }), { x: bx, y: 0.66, z: bz, base: true, parent: g, castShadow: false });
    water.name = 'bakWater';
    var gay = new T.Mesh(new T.CylinderGeometry(0.07, 0.055, 0.08, 14, 1, true), H.mat(0x2d6fb0, { roughness: 0.4, side: 2 }));
    gay.position.set(bx + 0.12, 0.68, bz + 0.05); g.add(gay);
    H.makeBox(0.14, 0.012, 0.02, H.mat(0x2d6fb0, { roughness: 0.4 }), { x: bx + 0.22, y: 0.7, z: bz + 0.05, parent: g, castShadow: false });
    if (o.shower !== false) {
      var pipe = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 1.3, 8), steel);
      pipe.position.set(bx, 1.4, -d / 2 + 0.05); pipe.castShadow = true; g.add(pipe);
      var arm = new T.Mesh(new T.CylinderGeometry(0.01, 0.01, 0.2, 8), steel);
      arm.rotation.x = Math.PI / 2; arm.position.set(bx, 2.0, -d / 2 + 0.15); g.add(arm);
      var head = new T.Mesh(new T.CylinderGeometry(0.07, 0.025, 0.04, 16), steel);
      head.position.set(bx, 1.98, -d / 2 + 0.26); head.rotation.x = 0.4; g.add(head);
    }
    if (o.basin !== false) {
      var sx = -w / 2 + 0.25, sz = d / 2 - 0.5;
      H.makeBox(0.5, 0.14, 0.4, ceramic, { x: sx, y: 0.82, z: sz, base: true, parent: g });
      var pedestal = new T.Mesh(new T.CylinderGeometry(0.06, 0.08, 0.8, 12), ceramic);
      pedestal.position.set(sx, 0.4, sz); pedestal.castShadow = true; g.add(pedestal);
      var tap = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.12, 8), steel);
      tap.position.set(sx, 1.02, sz - 0.14); g.add(tap);
      H.makeBox(0.45, 0.6, 0.015, H.mat(0xdde6ea, { metalness: 0.95, roughness: 0.08, envIntensity: 0.9 }), { x: sx, y: 1.3, z: sz - 0.22, base: true, parent: g, castShadow: false });
    }
    c = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.006, 16), H.mat(0x2a2a2c, { metalness: 0.6, roughness: 0.5 }));
    c.position.set(0, 0.004, 0.1); g.add(c);
    if (o.parent) o.parent.add(g);
    return g;
  };

  /* ------------------------------------------------------------------------
   * 3. WALKTHROUGH ENGINE
   * ---------------------------------------------------------------------- */
  var TEX_KEYS = ['map', 'bumpMap', 'roughnessMap', 'normalMap', 'aoMap', 'emissiveMap', 'alphaMap', 'metalnessMap', 'lightMap', 'displacementMap'];

  var S = {
    zoom: 1, zoomTarget: 1, pinchDist: 0,
    renderer: null, scene: null, camera: null, container: null, onProgress: null,
    hemi: null, sun: null, camLight: null, sky: null, envRT: null,
    group: null, extraLights: [], ownedBackground: null,
    raf: 0, running: false, active: false, ctxLost: false,
    nextT: 0, shadowUntil: 0, sizeKey: '',
    lastT: 0, time: 0, target: 0, current: 0, prev: 0, walk: 0, walkPhase: 0, indoor: 0,
    waypoints: [], ctrlPcts: [], ctrlIndoor: [], posCurve: null, lookCurve: null,
    doors: [], onFrame: null, animated: false, shadowDirty: true,
    lastEmit: { pct: -999, idx: -2, end: null },
    tmpPos: null, tmpLook: null, tmpDir: null, tmpRight: null, resizeObs: null,
    isMobile: false, bound: false
  };

  function toV3(v) {
    var T = window.THREE;
    if (!v) return null;
    if (v.isVector3) return v.clone();
    if (Array.isArray(v) && v.length >= 3) return new T.Vector3(+v[0], +v[1], +v[2]);
    if (typeof v.x === 'number' && typeof v.y === 'number' && typeof v.z === 'number') return new T.Vector3(v.x, v.y, v.z);
    return null;
  }

  function skyMaterial() {
    var T = window.THREE;
    return new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new T.Vector3(0.31, 0.56, 0.82) },
        mid: { value: new T.Vector3(0.61, 0.78, 0.92) },
        hor: { value: new T.Vector3(0.90, 0.93, 0.96) },
        bot: { value: new T.Vector3(0.72, 0.71, 0.66) },
        sunDir: { value: new T.Vector3(0.55, 0.62, 0.42).normalize() }
      },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 bot; uniform vec3 sunDir; varying vec3 vD;' +
        'void main(){ float h = vD.y; vec3 c;' +
        'if(h > 0.0){ c = mix(hor, mid, smoothstep(0.0, 0.25, h)); c = mix(c, top, smoothstep(0.25, 0.9, h)); }' +
        'else { c = mix(bot, hor, smoothstep(-0.25, 0.0, h)); }' +
        'float s = max(dot(normalize(vD), normalize(sunDir)), 0.0);' +
        'c += vec3(1.0, 0.86, 0.6) * pow(s, 48.0) * 0.55 + vec3(1.0, 0.95, 0.8) * pow(s, 900.0) * 1.2;' +
        'gl_FragColor = vec4(c, 1.0); }'
    });
  }

  function buildEnv() {
    var T = window.THREE;
    try {
      if (!T.PMREMGenerator || !S.renderer) return;
      var pm = new T.PMREMGenerator(S.renderer), envScene = new T.Scene();
      var dome = new T.Mesh(new T.SphereGeometry(50, 24, 16), skyMaterial());
      envScene.add(dome);
      var rt = pm.fromScene(envScene, 0.04);
      if (S.envRT) S.envRT.dispose();
      S.envRT = rt; H.envMap = rt.texture;
      pm.dispose(); dome.geometry.dispose(); dome.material.dispose();
    } catch (e) { H.envMap = null; }
  }

  function disposeMaterial(m) {
    if (!m) return;
    TEX_KEYS.forEach(function (k) {
      var t = m[k];
      if (t && t.isTexture) {
        if (t.userData) {
          if (t.userData.bumpMap && t.userData.bumpMap.dispose) t.userData.bumpMap.dispose();
          if (t.userData.roughnessMap && t.userData.roughnessMap.dispose) t.userData.roughnessMap.dispose();
        }
        t.dispose();
      }
    });
    m.dispose();
  }

  function disposeObject(root) {
    if (!root) return;
    root.traverse(function (o) {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(disposeMaterial);
      if (o.isLight && o.shadow && o.shadow.map && o.shadow.map.dispose) o.shadow.map.dispose();
      if (o.isInstancedMesh && o.dispose) o.dispose();
    });
  }

  function clearProperty() {
    Interact.clear();
    if (S.group) {
      if (S.scene) S.scene.remove(S.group);
      disposeObject(S.group);
      S.group = null;
    }
    S.extraLights.forEach(function (l) { if (S.scene) S.scene.remove(l); if (l.dispose) l.dispose(); });
    S.extraLights = [];
    if (S.ownedBackground && S.scene) {
      if (S.scene.background === S.ownedBackground) S.scene.background = null;
      if (S.ownedBackground.dispose) S.ownedBackground.dispose();
    }
    S.ownedBackground = null;
    if (S.scene) {
      S.scene.fog = S.defaultFog || null;
    }
    S.doors = []; S.waypoints = []; S.ctrlPcts = []; S.ctrlIndoor = [];
    S.posCurve = null; S.lookCurve = null; S.onFrame = null; S.animated = false;
    H.resetCache();
    if (S.renderer) { S.renderer.renderLists.dispose(); }
  }

  function showFallbackMessage(container, msg) {
    if (!container) return;
    container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:24px;box-sizing:border-box;text-align:center;font:500 15px/1.5 system-ui,sans-serif;color:#e8e8e8;background:#1b1d22;">' + msg + '</div>';
  }

  function isPhoneOrDesktopSite() {
    var ua = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    var touch = (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var small = Math.min(window.screen.width || 9999, window.screen.height || 9999) <= 900;
    return ua || (touch && small);
  }
  function touchDist(t) {
    var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }
  // DPR dibatasi anggaran piksel: tetap tajam di layar kecil, ringan di "Situs Desktop" HP (viewport ~980px).
  function pixelRatioFor(w, h) {
    var budget = !S.isMobile ? 4.2e6 : ((navigator.hardwareConcurrency || 4) <= 4 ? 1.4e6 : 2.2e6);
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget / (w * h))));
  }
  function onResize() {
    if (!S.renderer || !S.container) return;
    var w = Math.max(1, S.container.clientWidth || window.innerWidth);
    var h = Math.max(1, S.container.clientHeight || window.innerHeight);
    var ratio = pixelRatioFor(w, h), key = w + 'x' + h + '@' + ratio.toFixed(3);
    if (key !== S.sizeKey) {   // hindari realokasi buffer saat address bar HP memicu resize berulang
      S.sizeKey = key;
      S.renderer.setPixelRatio(ratio);
      S.renderer.setSize(w, h, false);
    }
    S.camera.aspect = w / h;
    S.camera.fov = (w / h) < 1 ? 74 : 62;
    S.camera.zoom = S.zoom;
    S.camera.updateProjectionMatrix();
    S.shadowDirty = true;
  }

  function onVisibility() {
    if (document.hidden) pauseLoop();
    else if (S.active && !S.ctxLost) startLoop();
  }

  function onZoomWheel(e) {
    if (!S.active || (!e.ctrlKey && !e.metaKey)) return;
    e.preventDefault();
    Engine.setZoom(S.zoomTarget * (e.deltaY < 0 ? 1.08 : 0.92));
  }

  function bindGlobalEvents() {
    if (S.bound) return;
    S.bound = true;
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    var cv = S.renderer.domElement;
    cv.addEventListener('touchstart', function (e) {
      if (S.active && e.touches && e.touches.length === 2) S.pinchDist = touchDist(e.touches);
    }, { passive: true });
    cv.addEventListener('touchmove', function (e) {
      if (!S.active || !e.touches || e.touches.length !== 2) return;
      var d = touchDist(e.touches);
      if (S.pinchDist > 10 && d > 10) {
        e.preventDefault();
        var r = d / S.pinchDist;
        S.pinchDist = d;
        Engine.setZoom(S.zoomTarget * r);
      }
    }, { passive: false });
    cv.addEventListener('touchend', function (e) {
      if (!e.touches || e.touches.length < 2) S.pinchDist = 0;
    }, { passive: true });
    cv.addEventListener('dblclick', function () { Engine.resetZoom(); });
    window.addEventListener('wheel', onZoomWheel, { passive: false });
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); S.ctxLost = true; pauseLoop(); }, false);
    cv.addEventListener('webglcontextrestored', function () {
      S.ctxLost = false; buildEnv(); S.shadowDirty = true;
      if (S.active) startLoop();
    }, false);
    if (typeof window.ResizeObserver === 'function' && S.container) {
      S.resizeObs = new window.ResizeObserver(function () { onResize(); });
      S.resizeObs.observe(S.container);
    }
  }

  /* ---- Camera control points ---- */
  function fillPcts(arr) {
    var n = arr.length, i, j;
    if (!n) return;
    if (arr[0].pct === undefined || arr[0].pct === null || isNaN(arr[0].pct)) arr[0].pct = 0;
    if (arr[n - 1].pct === undefined || arr[n - 1].pct === null || isNaN(arr[n - 1].pct)) arr[n - 1].pct = 100;
    for (i = 1; i < n - 1; i++) {
      if (arr[i].pct === undefined || arr[i].pct === null || isNaN(arr[i].pct)) {
        j = i;
        while (j < n - 1 && (arr[j].pct === undefined || arr[j].pct === null || isNaN(arr[j].pct))) j++;
        var a = arr[i - 1].pct, b = arr[j].pct, k;
        for (k = i; k < j; k++) arr[k].pct = a + (b - a) * (k - i + 1) / (j - i + 1);
        i = j;
      }
    }
    for (i = 0; i < n; i++) {
      arr[i].pct = clamp(+arr[i].pct, 0, 100);
      if (i > 0 && arr[i].pct < arr[i - 1].pct) arr[i].pct = arr[i - 1].pct;
    }
  }

  function pickPos(p) { return toV3(p.pos || p.position || p.camera || p.cam); }
  function pickLook(p) { return toV3(p.lookAt || p.look || p.target); }
  function pickPct(p) { var v = p.pct !== undefined ? p.pct : (p.progress !== undefined ? p.progress : p.percent); return v === undefined ? undefined : +v; }
  function pickLabel(p, i) { return p.label || p.name || p.title || (p.id !== undefined ? String(p.id) : 'Titik ' + (i + 1)); }

  function buildControlPoints(srcPath) {
    var T = window.THREE, ctrl = [], i;
    for (i = 0; i < srcPath.length; i++) {
      var p = srcPath[i], pos = pickPos(p);
      if (!pos) { console.warn('[WalkthroughEngine] titik kamera ' + i + ' tanpa posisi valid, dilewati.'); continue; }
      ctrl.push({ pos: pos, look: pickLook(p), pct: pickPct(p), indoor: (p.interior === true || p.indoor === true || p.zone === 'interior' || p.zone === 'indoor') ? 1 : 0 });
    }
    for (i = 0; i < ctrl.length; i++) {
      if (!ctrl[i].look) {
        var dir = new T.Vector3();
        if (ctrl[i + 1]) dir.subVectors(ctrl[i + 1].pos, ctrl[i].pos);
        else if (ctrl[i - 1]) dir.subVectors(ctrl[i].pos, ctrl[i - 1].pos);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        dir.y *= 0.2; dir.normalize().multiplyScalar(3);
        ctrl[i].look = ctrl[i].pos.clone().add(dir);
      }
    }
    return ctrl;
  }

  function buildCurves(ctrl) {
    var T = window.THREE;
    var pp = ctrl.map(function (c) { return c.pos.clone(); });
    var lp = ctrl.map(function (c) { return c.look.clone(); });
    if (pp.length === 1) { pp.push(pp[0].clone().add(new T.Vector3(0, 0, -0.01))); lp.push(lp[0].clone()); ctrl.push({ pos: pp[1], look: lp[1], pct: 100, indoor: ctrl[0].indoor }); }
    S.posCurve = new T.CatmullRomCurve3(pp, false, 'centripetal');
    S.lookCurve = new T.CatmullRomCurve3(lp, false, 'centripetal');
    S.ctrlPcts = ctrl.map(function (c) { return c.pct; });
    S.ctrlIndoor = ctrl.map(function (c) { return c.indoor; });
  }

  function pctToT(p) {
    var a = S.ctrlPcts, n = a.length, i = 0, span, l;
    if (n < 2) return 0;
    if (p <= a[0]) return 0;
    if (p >= a[n - 1]) return 1;
    while (i < n - 2 && p > a[i + 1]) i++;
    span = a[i + 1] - a[i];
    l = span <= 1e-6 ? 0 : (p - a[i]) / span;
    return (i + l) / (n - 1);
  }

  function indoorAt(p) {
    var a = S.ctrlPcts, v = S.ctrlIndoor, n = a.length, i = 0, span, l;
    if (!n) return 0;
    if (p <= a[0]) return v[0];
    if (p >= a[n - 1]) return v[n - 1];
    while (i < n - 2 && p > a[i + 1]) i++;
    span = a[i + 1] - a[i];
    l = span <= 1e-6 ? 0 : (p - a[i]) / span;
    l = l * l * (3 - 2 * l);
    return lerp(v[i], v[i + 1], l);
  }

  function wpIndexAt(p) {
    var w = S.waypoints, i, idx = -1;
    for (i = 0; i < w.length; i++) { if (w[i].pct <= p + 0.01) idx = i; else break; }
    return idx < 0 && w.length ? 0 : idx;
  }

  function emit(force) {
    if (!S.onProgress) return;
    var p = S.current, idx = wpIndexAt(p), end = p >= 92;
    var moved = Math.abs(p - S.lastEmit.pct) >= 0.08;
    if (force || moved || idx !== S.lastEmit.idx || end !== S.lastEmit.end || (p === S.target && S.lastEmit.pct !== p)) {
      S.lastEmit = { pct: p, idx: idx, end: end };
      try {
        S.onProgress({ pct: p, currentWaypoint: S.waypoints[idx] || null, isAtEnd: end, waypointIndex: idx });
      } catch (e) { console.error('[WalkthroughEngine] onProgressUpdate error:', e); }
    }
  }

  /* ---- Frame update ---- */
  function applyCamera(p, dt, time) {
    var T = window.THREE;
    if (!S.posCurve) return;
    var t = pctToT(p);
    S.posCurve.getPoint(t, S.tmpPos);
    S.lookCurve.getPoint(t, S.tmpLook);
    S.tmpDir.subVectors(S.tmpLook, S.tmpPos).normalize();
    S.tmpRight.crossVectors(S.tmpDir, S.camera.up).normalize();
    var bob = Math.sin(S.walkPhase) * 0.028 * S.walk + Math.sin(time * 1.1) * 0.006;
    var sway = Math.sin(S.walkPhase * 0.5) * 0.012 * S.walk + Math.sin(time * 0.6) * 0.003;
    S.tmpPos.y += bob; S.tmpLook.y += bob * 0.6;
    S.tmpPos.addScaledVector(S.tmpRight, sway); S.tmpLook.addScaledVector(S.tmpRight, sway * 1.4);
    S.camera.position.copy(S.tmpPos);
    S.camera.lookAt(S.tmpLook);
    S.camera.rotateZ(Math.sin(S.walkPhase * 0.5) * 0.0035 * S.walk);
    S.camLight.position.set(S.tmpPos.x, S.tmpPos.y + 0.4, S.tmpPos.z);
    S.sky.position.copy(S.tmpPos);
  }

  function updateDoors(p, dt) {
    var a2 = 1 - Math.pow(1 - 0.12, dt * 60), i, d, tgt, k;
    for (i = 0; i < S.doors.length; i++) {
      d = S.doors[i];
      if (d.manual) continue;
      k = smoothstep(d.trigger, d.trigger + d.range, p);
      tgt = d.openAngle * k;
      var nv = d.cur + (tgt - d.cur) * a2;
      if (Math.abs(tgt - nv) < 0.0004) nv = tgt;
      if (nv !== d.cur) { d.cur = nv; d.pivot.rotation.y = d.base + nv; S.shadowDirty = true; }
    }
  }

  function updateLights(p, dt, a) {
    var i, L, dist, f, tgt;
    S.indoor += (indoorAt(p) - S.indoor) * (1 - Math.pow(1 - 0.08, dt * 60));
    S.hemi.intensity = lerp(0.85, 0.40, S.indoor);
    S.camLight.intensity = lerp(0.30, 0.80, S.indoor);
    for (i = 0; i < S.extraLights.length; i++) {
      L = S.extraLights[i];
      dist = S.camera.position.distanceTo(L.position);
      f = 1 - smoothstep(L.userData.reach * 0.7, L.userData.reach * 2.2, dist);
      tgt = L.userData.base * (0.25 + 0.75 * f);
      L.intensity += (tgt - L.intensity) * a;
    }
  }

  /* ------------------------------------------------------------------------
   * 4. INTERAKSI OBJEK 3D  (Vault3D.Interact)
   * ---------------------------------------------------------------------- */
  var TAP_MS = 220, TAP_PX = 10, CLICK_MS = 500, REACH = 8, HOVER_EVERY = 0.09, TOUCH_SLOP = 14;
  var UI_SELECTOR = 'a,button,input,select,textarea,label,summary,[role="button"],[role="dialog"],[data-no-3d],.leaflet-container';
  var SLOP_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];

  var Interact = {};
  var I = {
    items: [], byId: Object.create(null), byMesh: Object.create(null), autoId: 0, bound: false,
    ray: null, ndc: null, down: null, mouse: null, hoverT: 0, lastScroll: -1e9,
    tip: null, tipItem: null, tipUntil: 0, cursorEl: null
  };

  function nowMs() { return window.performance && window.performance.now ? window.performance.now() : Date.now(); }
  // Mode "Situs Desktop" di HP memperkecil halaman (scale < 1); ambang sentuh dikonversi ke ukuran layar.
  function viewScale() {
    var v = window.visualViewport && window.visualViewport.scale;
    return v > 0 && v < 1 ? v : 1;
  }
  function isWithin(node, root) {
    while (node) { if (node === root) return true; node = node.parent; }
    return false;
  }
  function chainVisible(node) {
    while (node) { if (node.visible === false) return false; node = node.parent; }
    return true;
  }
  function safeCall(entry, name, a, b) {
    try { return entry[name](a, b); }
    catch (e) {
      console.error('[Vault3D.Interact] ' + name + ' "' + entry.id + '" error:', e);
      if (name === 'onUpdate') entry.onUpdate = null;
    }
  }
  function wake() {
    S.shadowDirty = true;
    S.shadowUntil = S.time + 1.2;
    if (S.active && !S.running && !S.ctxLost && !document.hidden) startLoop();
  }

  function statusOf(e) {
    var s = e.state;
    if (e.statusText) { var t = safeCall(e, 'statusText', s); return t ? String(t) : ''; }
    if (typeof s === 'boolean') return s ? 'ON' : 'OFF';
    if (s && typeof s === 'object') {
      if (typeof s.status === 'string') return s.status;
      return typeof s.on === 'boolean' ? (s.on ? 'ON' : 'OFF') : '';
    }
    return s === undefined || s === null ? '' : String(s);
  }
  function tipText(e) { var st = statusOf(e); return e.label + (st ? ' [' + st + ']' : ''); }

  function setCursor(el) {
    if (I.cursorEl === el) return;
    if (I.cursorEl) I.cursorEl.style.cursor = '';
    I.cursorEl = el || null;
    if (el) el.style.cursor = 'pointer';
  }
  function hideTip() {
    I.tipItem = null; I.tipUntil = 0;
    if (I.tip) I.tip.style.display = 'none';
    setCursor(null);
  }
  function showTip(entry, x, y, ms) {
    if (!I.tip) {
      I.tip = document.createElement('div');
      I.tip.setAttribute('data-v3d-tip', '');
      I.tip.setAttribute('role', 'status');
      I.tip.style.cssText = 'position:fixed;z-index:60;pointer-events:none;white-space:nowrap;padding:.45em .8em;border-radius:.6em;' +
        'background:rgba(16,18,24,.9);color:#fff;border:1px solid rgba(255,255,255,.18);font-family:system-ui,sans-serif;font-weight:600;line-height:1.3;';
      document.body.appendChild(I.tip);
    }
    var tip = I.tip, k = 1 / viewScale();
    I.tipItem = entry;
    I.tipUntil = ms ? nowMs() + ms : 0;
    tip.style.fontSize = (13 * k) + 'px';
    tip.textContent = tipText(entry);
    tip.style.display = 'block';
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = clamp(x - w / 2, 4, Math.max(4, window.innerWidth - w - 4)) + 'px';
    tip.style.top = Math.max(4, y - h - 22 * k) + 'px';
  }

  // Objek pertama yang terlihat sepanjang sinar; dinding menghalangi, kaca tembus.
  function pickAt(x, y) {
    if (!S.renderer || !S.scene || !S.camera || !I.items.length) return null;
    var T = window.THREE, rect = S.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
    if (!I.ray) { I.ray = new T.Raycaster(); I.ndc = new T.Vector2(); }
    I.ndc.set((x - rect.left) / rect.width * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    S.scene.updateMatrixWorld();
    S.camera.updateMatrixWorld();
    I.ray.setFromCamera(I.ndc, S.camera);
    I.ray.far = I.items.reduce(function (m, e) { return Math.max(m, e.maxDistance); }, REACH);
    var hits = I.ray.intersectObjects(S.scene.children.filter(function (c) { return c !== S.sky; }), true);
    var i, o, entry, m;
    for (i = 0; i < hits.length; i++) {
      for (o = hits[i].object, entry = null; o; o = o.parent) {
        if (I.byMesh[o.uuid]) { entry = I.byMesh[o.uuid]; break; }
      }
      if (entry) {
        // mesh terdaftar boleh berupa hitbox tak terlihat, asalkan induknya tidak disembunyikan
        if (!chainVisible(entry.mesh.parent)) continue;
        return hits[i].distance <= entry.maxDistance ? entry : null;
      }
      o = hits[i].object;
      if (o.isPoints || o.isLine || o.isSprite || !chainVisible(o)) continue;
      m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || m.visible === false || (m.transparent && m.opacity < 0.5)) continue;
      return null;
    }
    return null;
  }
  function pickTap(x, y, touch) {
    var e = pickAt(x, y), r = TOUCH_SLOP / viewScale(), i;
    for (i = 0; !e && touch && i < SLOP_DIRS.length; i++) e = pickAt(x + SLOP_DIRS[i][0] * r, y + SLOP_DIRS[i][1] * r);
    return e;
  }

  // True bila event mengenai area 3D (kanvas atau lapisan transparan di atasnya), bukan tombol/panel HUD.
  function isSceneTarget(t) {
    if (!S.renderer || !S.container || !t) return false;
    var cv = S.renderer.domElement;
    if (t === cv || t === document.body || t === document.documentElement) return true;
    var view = (S.container.closest && S.container.closest('#walkthrough-view')) || S.container;
    if (!view.contains(t) || (t.closest && t.closest(UI_SELECTOR))) return false;
    var el, cs, r, c, a, area = window.innerWidth * window.innerHeight * 0.85;
    for (el = t; el && el !== view && !el.contains(cv); el = el.parentElement) {
      cs = window.getComputedStyle(el); r = el.getBoundingClientRect();
      c = /^rgba?\(([^)]+)\)/.exec(cs.backgroundColor || '');
      a = c ? (c[1].split(',').length > 3 ? parseFloat(c[1].split(',')[3]) : 1) : 0;
      if (r.width * r.height < area && (a > 0.3 || (cs.backgroundImage && cs.backgroundImage !== 'none'))) return false;
    }
    return true;
  }

  function travel(d, e) {
    var dx = e.clientX - d.x, dy = e.clientY - d.y;
    return Math.sqrt(dx * dx + dy * dy) * viewScale();
  }
  function onPointerDown(e) {
    if (e.isPrimary === false) { I.down = null; return; }   // jari kedua = pinch, bukan tap
    I.down = null;
    if (e.button > 0 || !isSceneTarget(e.target)) return;
    var touch = e.pointerType !== 'mouse';
    I.down = {
      id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, sy: window.scrollY || 0,
      touch: touch, moved: false, stopScroll: touch && nowMs() - I.lastScroll < 120
    };
  }
  function onPointerMove(e) {
    var d = I.down;
    if (d && d.id === e.pointerId && travel(d, e) >= TAP_PX) d.moved = true;
    if (e.pointerType !== 'mouse') return;
    if (!e.buttons && isSceneTarget(e.target)) I.mouse = { x: e.clientX, y: e.clientY, target: e.target };
    else { I.mouse = null; hideTip(); }
  }
  function onPointerUp(e) {
    var d = I.down;
    I.down = null;
    if (!d || d.id !== e.pointerId || d.moved || d.stopScroll) return;
    if (e.timeStamp - d.t >= (d.touch ? TAP_MS : CLICK_MS) || travel(d, e) >= TAP_PX) return;
    if (Math.abs((window.scrollY || 0) - d.sy) > 2) return;
    var entry = pickTap(e.clientX, e.clientY, d.touch);
    if (!entry) { hideTip(); return; }
    toggleEntry(entry);
    showTip(entry, e.clientX, e.clientY, 1800);
  }
  function onPointerCancel() { I.down = null; }
  function onPointerOut(e) { if (e.pointerType === 'mouse' && !e.relatedTarget) { I.mouse = null; hideTip(); } }
  function onScrollMark() { I.lastScroll = nowMs(); if (I.tipUntil) hideTip(); }

  var LISTENERS = [
    ['pointerdown', onPointerDown], ['pointermove', onPointerMove], ['pointerup', onPointerUp],
    ['pointercancel', onPointerCancel], ['pointerout', onPointerOut], ['scroll', onScrollMark]
  ];
  var LISTEN_OPTS = { capture: true, passive: true };
  function attachInteract() {
    if (I.bound) return;
    I.bound = true;
    LISTENERS.forEach(function (l) { window.addEventListener(l[0], l[1], LISTEN_OPTS); });
  }
  function detachInteract() {
    if (I.bound) LISTENERS.forEach(function (l) { window.removeEventListener(l[0], l[1], LISTEN_OPTS); });
    I.bound = false; I.down = null; I.mouse = null;
    hideTip();
    if (I.tip && I.tip.parentNode) I.tip.parentNode.removeChild(I.tip);
    I.tip = null;
  }

  function toggleEntry(e) {
    var s = e.state, r;
    if (typeof s === 'boolean') e.state = !s;
    else if (s && typeof s.on === 'boolean') s.on = !s.on;
    // pintu yang diklik lepas dari animasi scroll agar tidak saling timpa
    S.doors.forEach(function (d) { if (isWithin(d.pivot, e.mesh) || isWithin(e.mesh, d.pivot)) d.manual = true; });
    if (e.onToggle) { r = safeCall(e, 'onToggle', e.state); if (r !== undefined) e.state = r; }
    wake();
  }

  function updateInteract(dt) {
    var list = I.items.slice(), i, e;
    for (i = 0; i < list.length; i++) {
      if (list[i].onUpdate && safeCall(list[i], 'onUpdate', dt, list[i].state) === true) S.shadowDirty = true;
    }
    if (S.time < S.shadowUntil) S.shadowDirty = true;
    I.hoverT += dt;
    if (I.mouse && I.hoverT >= HOVER_EVERY) {
      I.hoverT = 0;
      e = pickAt(I.mouse.x, I.mouse.y);
      if (e) { showTip(e, I.mouse.x, I.mouse.y, 0); setCursor(I.mouse.target); }
      else if (!I.tipUntil) hideTip();
    }
    if (I.tipItem) {
      if (I.tipUntil && nowMs() > I.tipUntil) hideTip();
      else if (I.tip.textContent !== tipText(I.tipItem)) I.tip.textContent = tipText(I.tipItem);
    }
  }

  Interact.register = function (mesh, opts) {
    if (!mesh || !mesh.isObject3D) { console.warn('[Vault3D.Interact] register: objek bukan THREE.Object3D.'); return null; }
    opts = opts || {};
    var id = opts.id !== undefined ? String(opts.id) : 'obj' + (++I.autoId);
    var init = opts.initialState === undefined ? false : opts.initialState, k, copy;
    if (init && typeof init === 'object' && !Array.isArray(init)) {
      copy = {}; for (k in init) copy[k] = init[k]; init = copy;
    }
    Interact.unregister(id);
    if (I.byMesh[mesh.uuid]) Interact.unregister(I.byMesh[mesh.uuid].id);
    var e = {
      id: id, mesh: mesh, label: opts.label || id, group: opts.group || 'umum', state: init,
      onToggle: opts.onToggle || null, onUpdate: opts.onUpdate || null, onDispose: opts.onDispose || null,
      statusText: opts.statusText || null, maxDistance: opts.maxDistance > 0 ? +opts.maxDistance : REACH
    };
    I.items.push(e); I.byId[id] = e; I.byMesh[mesh.uuid] = e;
    return e;
  };
  Interact.unregister = function (id) {
    var e = I.byId[id];
    if (!e) return false;
    delete I.byId[id]; delete I.byMesh[e.mesh.uuid];
    I.items.splice(I.items.indexOf(e), 1);
    if (I.tipItem === e) hideTip();
    if (e.onDispose) safeCall(e, 'onDispose');
    return true;
  };
  Interact.clear = function () {
    I.items.slice().forEach(function (e) { Interact.unregister(e.id); });
    hideTip();
  };
  Interact.get = function (id) { return I.byId[id] || null; };
  Interact.list = function (group) { return I.items.filter(function (e) { return !group || e.group === group; }); };
  Interact.getState = function (id) { return I.byId[id] ? I.byId[id].state : undefined; };
  Interact.setState = function (id, value, silent) {
    var e = I.byId[id], r;
    if (!e) return false;
    e.state = value;
    if (!silent && e.onToggle) { r = safeCall(e, 'onToggle', value); if (r !== undefined) e.state = r; }
    wake();
    return true;
  };
  Interact.toggle = function (id) {
    if (!I.byId[id]) return false;
    toggleEntry(I.byId[id]);
    return true;
  };
  Interact.invalidateShadows = wake;

  /* ---- Kalibrasi scroll: redaman eksponensial + batas kecepatan (satuan % tur) ---- */
  var MOTION = { response: 6.5, maxSpeed: 45, minSpeed: 1.5 };
  function stepProgress(dt) {
    var diff = S.target - S.current, dist = Math.abs(diff);
    if (!dist) return;
    var step = dist * (1 - Math.exp(-MOTION.response * dt));
    step = Math.max(MOTION.minSpeed * dt, Math.min(step, MOTION.maxSpeed * dt)); // tidak melompat, tidak merayap
    S.current = step >= dist ? S.target : S.current + (diff > 0 ? step : -step);
  }

  function renderFrame(now) {
    var dt = Math.min(now - S.lastT, 0.1);
    S.lastT = now; S.time += dt;
    var a = 1 - Math.pow(1 - 0.085, dt * 60);
    stepProgress(dt);
    var p = S.current, vel = dt > 0 ? (p - S.prev) / dt : 0;
    S.prev = p;
    S.walk += (clamp(Math.abs(vel) / 18, 0, 1) - S.walk) * (1 - Math.pow(0.001, dt));
    S.walkPhase += dt * 7.0 * S.walk;

    if (Math.abs(S.zoomTarget - S.zoom) > 0.0005) {
      S.zoom += (S.zoomTarget - S.zoom) * a;
      S.camera.zoom = S.zoom;
      S.camera.updateProjectionMatrix();
    }
    applyCamera(p, dt, S.time);
    updateDoors(p, dt);
    updateLights(p, dt, a);

    if (S.onFrame) {
      try { S.onFrame(S.time, p, dt); } catch (e) { console.error('[WalkthroughEngine] onFrame error:', e); S.onFrame = null; }
    }
    updateInteract(dt);
    if (S.animated) S.shadowDirty = true;
    if (S.shadowDirty) { S.renderer.shadowMap.needsUpdate = true; S.shadowDirty = false; }
    S.renderer.render(S.scene, S.camera);
    emit(false);
  }

  function loop(ts) {
    if (!S.running) return;
    S.raf = window.requestAnimationFrame(loop);
    var now = ts * 0.001;
    if (S.lastT === 0) S.lastT = now - 0.016;
    if (now < S.nextT - 0.002) return;     // rata-rata 60 FPS, termasuk di layar 90/120Hz
    S.nextT = Math.max(S.nextT + 1 / 60, now);
    renderFrame(now);
  }

  function startLoop() {
    if (S.running || !S.renderer || S.ctxLost) return;
    S.running = true; S.lastT = 0; S.nextT = 0;
    S.raf = window.requestAnimationFrame(loop);
  }
  function pauseLoop() {
    S.running = false;
    if (S.raf) { window.cancelAnimationFrame(S.raf); S.raf = 0; }
  }

  /* ---- Fallback scene bila builder tidak ada / error ---- */
  function buildFallbackScene(data) {
    var T = window.THREE, g = new T.Group();
    var grassTex = H.createGrassTexture();
    H.makePlane(120, 120, H.makeMaterial(grassTex, { roughness: 1 }), { parent: g });
    var wall = H.makeMaterial(H.createPlasterWallTexture('#e6dcc6', true), { roughness: 1 });
    H.makeBox(8, 3, 6, wall, { x: 0, y: 0, z: -4, base: true, parent: g });
    var d = H.makeDoorWithPivot({ x: 0, y: 0, z: -0.99, width: 0.9, height: 2.1, parent: g });
    return {
      group: g,
      waypoints: [
        { id: 'start', label: 'Halaman', pct: 0, pos: [0, 1.6, 10], lookAt: [0, 1.4, -4] },
        { id: 'depan', label: 'Teras', pct: 60, pos: [0, 1.6, 3.5], lookAt: [0, 1.4, -4] },
        { id: 'akhir', label: 'Selesai', pct: 100, pos: [0, 1.6, 1.2], lookAt: [0, 1.4, -4] }
      ],
      doorsToAnimate: [d.toAnimate(70)],
      title: data && data.id
    };
  }

  /* ---- Public API ---- */
  Engine.version = '1.1.0';
  Engine.motion = MOTION;   // bisa disetel dari console: response, maxSpeed, minSpeed

  Engine.init = function (containerEl, onProgressUpdate) {
    var T = window.THREE;
    if (!T) { console.error('[WalkthroughEngine] THREE tidak ditemukan. Muat three.js sebelum walkthrough-engine.js.'); return false; }
    if (typeof containerEl === 'string') containerEl = document.querySelector(containerEl);
    if (!containerEl) { console.error('[WalkthroughEngine] container tidak valid.'); return false; }
    S.onProgress = typeof onProgressUpdate === 'function' ? onProgressUpdate : null;

    if (S.renderer) {
      if (S.container !== containerEl) {
        S.container = containerEl;
        containerEl.appendChild(S.renderer.domElement);
        if (S.resizeObs) { S.resizeObs.disconnect(); S.resizeObs.observe(containerEl); }
      }
      onResize(); S.lastEmit = { pct: -999, idx: -2, end: null };
      if (S.active) startLoop();
      return true;
    }

    var renderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      console.error('[WalkthroughEngine] WebGL tidak tersedia:', e);
      showFallbackMessage(containerEl, 'Perangkat atau browser ini tidak mendukung WebGL, sehingga tur 3D tidak dapat ditampilkan.');
      return false;
    }
    S.renderer = renderer; S.container = containerEl;
    S.isMobile = isPhoneOrDesktopSite();

    renderer.outputEncoding = T.sRGBEncoding;
    if (T.SRGBColorSpace !== undefined) renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;   // update hanya saat ada pintu/objek bergerak
    renderer.setClearColor(0xcfe0ee, 1);
    H.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);

    var cv = renderer.domElement;
    cv.style.display = 'block'; cv.style.width = '100%'; cv.style.height = '100%'; cv.style.outline = 'none';
    containerEl.appendChild(cv);

    S.scene = new T.Scene();
    S.defaultFog = new T.FogExp2(col('#dfe9f1'), 0.0085);
    S.scene.fog = S.defaultFog;

    S.camera = new T.PerspectiveCamera(62, 1, 0.05, 500);
    S.camera.position.set(0, 1.6, 10);
    S.tmpPos = new T.Vector3(); S.tmpLook = new T.Vector3(); S.tmpDir = new T.Vector3(); S.tmpRight = new T.Vector3();

    // Pencahayaan natural + arsitektural
    S.hemi = new T.HemisphereLight(col('#cfe4ff'), col('#7a6a55'), 0.85);
    S.scene.add(S.hemi);

    S.sun = new T.DirectionalLight(col('#fff0d4'), 1.35);
    S.sun.position.set(18, 28, 14);
    S.sun.castShadow = true;
    var smap = (S.isMobile && (navigator.hardwareConcurrency || 4) <= 4) ? 1024 : 2048;
    S.sun.shadow.mapSize.set(smap, smap);
    S.sun.shadow.bias = -0.0004; S.sun.shadow.normalBias = 0.03; S.sun.shadow.radius = 3;
    S.scene.add(S.sun); S.scene.add(S.sun.target);

    S.camLight = new T.PointLight(col('#ffdca8'), 0.30, 9, 2);
    S.scene.add(S.camLight);

    S.sky = new T.Mesh(new T.SphereGeometry(180, 24, 16), skyMaterial());
    S.sky.frustumCulled = false; S.sky.renderOrder = -1;
    S.scene.add(S.sky);

    buildEnv();
    bindGlobalEvents();
    onResize();
    S.active = true;
    startLoop();
    return true;
  };

  Engine.loadProperty = function (propertyData, doorNumber) {
    S.zoom = 1; S.zoomTarget = 1; if (S.camera) { S.camera.zoom = 1; S.camera.updateProjectionMatrix(); }
    var T = window.THREE;
    doorNumber = doorNumber === undefined ? 1 : doorNumber;
    if (!S.renderer) { console.error('[WalkthroughEngine] panggil init() sebelum loadProperty().'); return []; }
    propertyData = propertyData || {};
    clearProperty();
    S.active = true;

    var builders = V.SceneBuilders || {}, builder = builders[propertyData.id], result = null;
    if (typeof builder === 'function') {
      try { result = builder(T, H, propertyData, doorNumber); }
      catch (e) { console.error('[WalkthroughEngine] SceneBuilder "' + propertyData.id + '" error:', e); result = null; }
    } else {
      console.warn('[WalkthroughEngine] SceneBuilder untuk "' + propertyData.id + '" belum terdaftar, memakai scene cadangan.');
    }
    if (!result) { Interact.clear(); H.resetCache(); result = buildFallbackScene(propertyData); }
    attachInteract();

    var group = result.group || result.root || result.sceneGroup || (result.isObject3D ? result : null);
    var meta = result.isObject3D ? (result.userData || {}) : result;
    if (!group) group = new T.Group();
    S.group = group; S.scene.add(group);

    var pathSrc = meta.cameraPath || meta.cameraPoints || meta.path || null;
    var msSrc = meta.waypoints || meta.milestones || null;
    if (!pathSrc || !pathSrc.length) pathSrc = msSrc || [];
    var ctrl = buildControlPoints(pathSrc);
    if (!ctrl.length) {
      ctrl = [{ pos: new T.Vector3(0, 1.6, 8), look: new T.Vector3(0, 1.5, 0), pct: 0, indoor: 0 },
        { pos: new T.Vector3(0, 1.6, 2), look: new T.Vector3(0, 1.5, -4), pct: 100, indoor: 0 }];
    }
    fillPcts(ctrl);
    buildCurves(ctrl);

    // Milestone untuk tombol quick-jump
    var ms = [];
    if (msSrc && msSrc.length) {
      ms = msSrc.map(function (m) { return { src: m, pct: pickPct(m) }; });
    } else {
      pathSrc.forEach(function (m) { if (m && (m.label || m.milestone || m.name || m.title)) ms.push({ src: m, pct: pickPct(m) }); });
    }
    if (!ms.length) ms = [{ src: { label: 'Mulai' }, pct: 0 }, { src: { label: 'Selesai' }, pct: 100 }];
    fillPcts(ms);
    S.waypoints = ms.map(function (m, i) {
      var o = {}, k;
      for (k in m.src) { if (Object.prototype.hasOwnProperty.call(m.src, k)) o[k] = m.src[k]; }
      o.index = i; o.id = m.src.id !== undefined ? m.src.id : 'wp' + i; o.label = pickLabel(m.src, i); o.pct = m.pct;
      return o;
    });

    // Pintu
    var doorList = meta.doorsToAnimate || meta.doors || (group.userData && group.userData.doorsToAnimate) || [];
    S.doors = [];
    doorList.forEach(function (d) {
      var pivot = d && (d.pivot || d.mesh || d.object);
      if (!pivot) return;
      var trig = d.triggerPct !== undefined ? d.triggerPct : (d.trigger !== undefined ? d.trigger : d.pct);
      S.doors.push({
        pivot: pivot, base: pivot.rotation.y, cur: 0,
        openAngle: d.openAngle !== undefined ? d.openAngle : Math.PI / 2,
        trigger: trig === undefined ? 50 : +trig,
        range: Math.max(0.5, +(d.range !== undefined ? d.range : (d.openRange !== undefined ? d.openRange : 4)))
      });
    });

    S.onFrame = typeof meta.onFrame === 'function' ? meta.onFrame : null;
    S.animated = meta.animated === true;

    // Background / fog override dari builder
    if (meta.fog && meta.fog.isFog !== undefined) S.scene.fog = meta.fog;
    else if (meta.fog && meta.fog.isFogExp2) S.scene.fog = meta.fog;
    if (meta.background) {
      S.scene.background = meta.background.isColor || meta.background.isTexture ? meta.background : col(meta.background);
      if (meta.background.isTexture) S.ownedBackground = meta.background;
      S.sky.visible = false;
    } else { S.sky.visible = true; }

    // Lampu interior hangat (batas jumlah demi performa mobile)
    var maxL = S.isMobile ? 5 : 8, defs = [];
    (meta.interiorLights || []).forEach(function (l) {
      var p = toV3(l.pos || l.position || l);
      if (p) defs.push({ p: p, color: l.color, intensity: l.intensity, distance: l.distance });
    });
    (meta.rooms || []).forEach(function (r) {
      var c = r.center ? toV3(r.center) : (typeof r.x === 'number' && typeof r.z === 'number' ? new T.Vector3(r.x, (r.y || 0) + (r.height || 2.8) - 0.4, r.z) : null);
      if (c) defs.push({ p: c, color: r.color, intensity: r.intensity, distance: Math.max(r.width || 3, r.depth || 3) * 1.4 });
    });
    defs.slice(0, maxL).forEach(function (l) {
      var pl = new T.PointLight(col(l.color !== undefined ? l.color : '#ffd49a'), 0, l.distance || 7, 2);
      pl.position.copy(l.p);
      pl.userData = { base: l.intensity !== undefined ? l.intensity : 0.9, reach: l.distance || 7 };
      S.scene.add(pl); S.extraLights.push(pl);
    });

    // Anisotropy + bounding shadow dari jalur kamera
    group.traverse(function (o) {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        TEX_KEYS.forEach(function (k) { if (m[k] && m[k].isTexture && m[k].anisotropy < H.maxAnisotropy) m[k].anisotropy = H.maxAnisotropy; });
      });
    });
    var box = new T.Box3().setFromPoints(ctrl.map(function (c) { return c.pos; }));
    box.expandByScalar(16);
    var center = new T.Vector3(), sz = new T.Vector3();
    box.getCenter(center); box.getSize(sz);
    var radius = clamp(Math.max(sz.x, sz.z) * 0.5, 12, 60);
    var sc = S.sun.shadow.camera;
    sc.left = -radius; sc.right = radius; sc.top = radius; sc.bottom = -radius;
    sc.near = 1; sc.far = radius * 5;
    sc.updateProjectionMatrix();
    S.sun.target.position.copy(center);
    S.sun.position.copy(center).add(new T.Vector3(0.52, 0.72, 0.36).normalize().multiplyScalar(radius * 2));
    S.sun.target.updateMatrixWorld();
    S.shadowDirty = true;

    // Reset scroll 0%
    S.target = 0; S.current = 0; S.prev = 0; S.walk = 0; S.walkPhase = 0;
    S.indoor = indoorAt(0);
    S.lastEmit = { pct: -999, idx: -2, end: null };
    S.lastT = 0;
    applyCamera(0, 0.016, S.time);
    S.doors.forEach(function (d) { d.cur = 0; d.pivot.rotation.y = d.base; });
    S.camera.updateMatrixWorld();
    startLoop();
    emit(true);
    return S.waypoints.slice();
  };

  Engine.setScrollProgress = function (pct) {
    pct = +pct;
    if (isNaN(pct)) return;
    S.target = clamp(pct, 0, 100);
    if (S.active && !S.running && !S.ctxLost && !document.hidden) startLoop();
  };

  Engine.jumpToWaypoint = function (indexOrId, instant) {
    var i, w = S.waypoints, found = null;
    if (typeof indexOrId === 'number' && w[indexOrId]) found = w[indexOrId];
    else for (i = 0; i < w.length; i++) { if (w[i].id === indexOrId) { found = w[i]; break; } }
    if (!found) return null;
    Engine.setScrollProgress(found.pct);
    if (instant) { S.current = S.target; S.prev = S.target; }
    return found;
  };

  Engine.setZoom = function (z) {
    z = +z;
    if (isNaN(z)) return S.zoomTarget;
    S.zoomTarget = clamp(z, 1, 2.5);
    if (S.active && !S.running && !S.ctxLost && !document.hidden) startLoop();
    return S.zoomTarget;
  };
  Engine.resetZoom = function () { return Engine.setZoom(1); };

  Engine.getProgress = function () { return { current: S.current, target: S.target }; };
  Engine.getWaypoints = function () { return S.waypoints.slice(); };
  Engine.isRunning = function () { return S.running; };
  Engine.getRenderer = function () { return S.renderer; };
  Engine.getScene = function () { return S.scene; };
  Engine.getCamera = function () { return S.camera; };
  Engine.resize = onResize;
  Engine.pause = pauseLoop;
  Engine.resume = function () { if (S.renderer && S.active) startLoop(); };

  // Dipanggil saat kembali ke landing page: hentikan render + bebaskan memori GPU.
  Engine.disposeScene = function () {
    S.zoom = 1; S.zoomTarget = 1; if (S.camera) { S.camera.zoom = 1; S.camera.updateProjectionMatrix(); }
    S.active = false;
    pauseLoop();
    detachInteract();
    clearProperty();
    S.target = 0; S.current = 0; S.prev = 0; S.walk = 0;
    S.lastEmit = { pct: -999, idx: -2, end: null };
    if (S.renderer) S.renderer.clear();
  };

  // Pembersihan total (opsional, mis. saat halaman ditutup)
  Engine.destroy = function () {
    Engine.disposeScene();
    if (S.bound) {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('wheel', onZoomWheel);
      S.bound = false;
    }
    if (S.resizeObs) { S.resizeObs.disconnect(); S.resizeObs = null; }
    if (S.envRT) { S.envRT.dispose(); S.envRT = null; H.envMap = null; }
    if (S.sky) { S.sky.geometry.dispose(); S.sky.material.dispose(); }
    if (S.renderer) {
      if (S.renderer.domElement.parentNode) S.renderer.domElement.parentNode.removeChild(S.renderer.domElement);
      S.renderer.dispose();
      if (S.renderer.forceContextLoss) S.renderer.forceContextLoss();
    }
    S.renderer = null; S.scene = null; S.camera = null; S.container = null; S.sizeKey = '';
  };

  V.TextureHelpers = H;
  V.WalkthroughEngine = Engine;
  V.Interact = Interact;
  V.SceneBuilders = V.SceneBuilders || {};

})(window, document);
