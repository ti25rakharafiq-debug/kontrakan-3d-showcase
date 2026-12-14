/* Kontrakan Bapak Deni Priatno - rumah-kosambi & rumah-banjar-ciamis
 * Unit: meter. Fasad di z=0, interior ke arah -Z, kiri = -X, kanan = +X.
 * Return: { group, waypoints, doorsToAnimate }
 */
(function () {
  "use strict";
  var V3D = (window.Vault3D = window.Vault3D || {});
  function a5Run(name, scene, cfg) {
    var fn = (window.Vault3D && Vault3D[name]) || window[name];
    if (typeof fn !== "function") return null;
    try { return fn(scene, cfg); } catch (e) { console.warn("[Akun5] " + name + ": " + e.message); return null; }
  }
  V3D.SceneBuilders = V3D.SceneBuilders || {};

  var H = 3.0;    // tinggi plafon
  var WT = 0.14;  // tebal dinding

  function makeKit(T) {
    var cache = {};
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

    function mat(color, opt) {
      var key = color + "|" + JSON.stringify(opt || {});
      if (!cache[key]) cache[key] = new T.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.82, metalness: 0.02 }, opt || {}));
      return cache[key];
    }
    function hex(n) { return "#" + ("000000" + n.toString(16)).slice(-6); }

    // Tekstur prosedural: "tile", "paving", "roof", "wood"
    function tex(kind, base, line, rx, ry, rough) {
      if (typeof document === "undefined") return mat(base);
      var c = document.createElement("canvas");
      c.width = c.height = 256;
      var g = c.getContext("2d");
      g.fillStyle = hex(base);
      g.fillRect(0, 0, 256, 256);
      var i, j;
      for (i = 0; i < 700; i++) {
        g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.05)";
        g.fillRect(rnd() * 256, rnd() * 256, kind === "wood" ? 2 : 4, kind === "wood" ? 40 : 4);
      }
      g.strokeStyle = hex(line);
      g.lineWidth = 3;
      if (kind === "tile") {
        for (i = 0; i <= 2; i++) for (j = 0; j <= 2; j++) g.strokeRect(i * 128, j * 128, 128, 128);
      } else if (kind === "paving") {
        for (j = 0; j < 8; j++) for (i = -1; i < 5; i++) g.strokeRect(i * 64 + (j % 2) * 32, j * 32, 64, 32);
      } else if (kind === "roof") {
        for (j = 0; j < 8; j++) {
          g.fillStyle = "rgba(0,0,0,0.25)";
          g.fillRect(0, j * 32 + 27, 256, 5);
          for (i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 32, j * 32); g.lineTo(i * 32, j * 32 + 30); g.stroke(); }
        }
      } else {
        for (i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); }
      }
      var t = new T.CanvasTexture(c);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = 4;
      if ("colorSpace" in t) t.colorSpace = T.SRGBColorSpace;
      else t.encoding = T.sRGBEncoding;
      return new T.MeshStandardMaterial({ map: t, roughness: rough == null ? 0.75 : rough, metalness: 0.02 });
    }

    function mesh(p, geo, m, x, y, z) {
      var o = new T.Mesh(geo, typeof m === "number" ? mat(m) : m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      p.add(o);
      return o;
    }
    function box(p, w, h, d, m, x, y, z) { return mesh(p, new T.BoxGeometry(w, h, d), m, x, y, z); }
    function cyl(p, rt, rb, h, m, x, y, z) { return mesh(p, new T.CylinderGeometry(rt, rb, h, 16), m, x, y, z); }
    function ball(p, r, m, x, y, z) { return mesh(p, new T.SphereGeometry(r, 14, 10), m, x, y, z); }
    function glow(color) { return mat(color, { emissive: color, emissiveIntensity: 0.65 }); }

    // axis "x": dinding memanjang sumbu X pada z=at. axis "z": memanjang sumbu Z pada x=at.
    // holes: [pusat, lebar, y0, y1]. face: indeks sisi BoxGeometry yang dicat warna fasad.
    function wall(p, axis, at, a, b, inner, holes, outer, face) {
      var m = mat(inner);
      if (outer != null) { m = [m, m, m, m, m, m]; m[face] = mat(outer); }
      function seg(s, e, y0, y1) {
        if (e - s < 0.01 || y1 - y0 < 0.01) return;
        var mid = (s + e) / 2, len = e - s, y = (y0 + y1) / 2;
        if (axis === "x") box(p, len, y1 - y0, WT, m, mid, y, at);
        else box(p, WT, y1 - y0, len, m, at, y, mid);
      }
      var cur = a;
      (holes || []).slice().sort(function (q, r) { return q[0] - r[0]; }).forEach(function (h) {
        var s = h[0] - h[1] / 2, e = h[0] + h[1] / 2;
        seg(cur, s, 0, H);
        seg(s, e, 0, h[2]);
        seg(s, e, h[3], H);
        cur = e;
      });
      seg(cur, b, 0, H);
    }

    // Jendela + kusen + tirai. inward: +1/-1 arah ke dalam ruangan.
    function win(p, axis, at, c, w, y0, y1, inward, frame, curtain) {
      var g = new T.Group();
      var h = y1 - y0;
      if (axis === "x") g.position.set(c, y0, at);
      else { g.position.set(at, y0, c); g.rotation.y = Math.PI / 2; }
      p.add(g);
      var dir = inward, side = -inward;  // lokal +Z = dunia +Z (axis x) / +X (axis z)
      var glass = mat(0xbfe3f5, { transparent: true, opacity: 0.35, roughness: 0.08, emissive: 0x9fcbe0, emissiveIntensity: 0.3 });
      box(g, w, h, 0.02, glass, 0, h / 2, 0).castShadow = false;
      [0, h].forEach(function (y) { box(g, w + 0.1, 0.08, 0.2, frame, 0, y, 0); });
      [-w / 2, 0, w / 2].forEach(function (x) { box(g, 0.07, h, 0.2, frame, x, h / 2, 0); });
      box(g, w + 0.2, 0.05, 0.16, 0xd9d4cc, 0, -0.06, side * 0.12);
      if (curtain != null) {
        var z = dir * 0.15;
        [-1, 1].forEach(function (s) {
          for (var i = 0; i < 5; i++) cyl(g, 0.045, 0.06, h + 0.3, curtain, s * (w / 2 + 0.08 - i * 0.07), h / 2 - 0.02, z);
        });
        var rod = cyl(g, 0.018, 0.018, w + 0.4, 0x5a4634, 0, h + 0.17, z);
        rod.rotation.z = Math.PI / 2;
      }
    }

    // Daun pintu pada pivot engsel. yaw=0: daun memanjang ke +X dari engsel.
    function door(p, x, z, w, yaw, color) {
      var pivot = new T.Group();
      pivot.position.set(x, 0, z);
      pivot.rotation.y = yaw;
      p.add(pivot);
      box(pivot, w - 0.03, 2.14, 0.05, tex("wood", color, 0x4a2a16, 1, 1, 0.55), w / 2, 1.08, 0);
      [-0.032, 0.032].forEach(function (s) {
        [0.55, 1.55].forEach(function (y) { box(pivot, w * 0.62, 0.72, 0.012, color, w / 2, y, s); });
        ball(pivot, 0.035, mat(0xd8b45a, { metalness: 0.8, roughness: 0.25 }), w - 0.12, 1.05, s * 1.6);
      });
      return pivot;
    }
    function frameDoor(p, axis, at, c, w, color) {
      [-1, 1].forEach(function (s) {
        if (axis === "x") box(p, 0.07, 2.2, 0.18, color, c + s * (w / 2 + 0.035), 1.1, at);
        else box(p, 0.18, 2.2, 0.07, color, at, 1.1, c + s * (w / 2 + 0.035));
      });
      if (axis === "x") box(p, w + 0.14, 0.08, 0.18, color, c, 2.22, at);
      else box(p, 0.18, 0.08, w + 0.14, color, at, 2.22, c);
    }

    function plant(p, x, z, s) {
      cyl(p, 0.2 * s, 0.14 * s, 0.34 * s, 0xa85a3a, x, 0.17 * s, z);
      for (var i = 0; i < 9; i++) {
        var a = (i / 9) * Math.PI * 2;
        var leaf = ball(p, 0.17 * s, i % 2 ? 0x2f7d3a : 0x45964a, x + Math.cos(a) * 0.14 * s, (0.55 + (i % 3) * 0.13) * s, z + Math.sin(a) * 0.14 * s);
        leaf.scale.set(1, 0.35, 0.6);
        leaf.rotation.y = -a;
      }
    }
    function tree(p, x, z, s) {
      cyl(p, 0.12 * s, 0.18 * s, 2 * s, 0x6b4a30, x, s, z);
      ball(p, 0.95 * s, 0x3f7f3c, x, 2.4 * s, z);
      ball(p, 0.65 * s, 0x54944a, x + 0.55 * s, 2.0 * s, z + 0.2 * s);
    }

    return { T: T, mat: mat, tex: tex, mesh: mesh, box: box, cyl: cyl, ball: ball, glow: glow, wall: wall, win: win, door: door, frameDoor: frameDoor, plant: plant, tree: tree };
  }

  function bed(K, p, z, cover) {
    K.box(p, 2.05, 0.28, 1.45, 0x7a4b2a, -3.38, 0.2, z);
    K.box(p, 0.09, 0.95, 1.5, 0x5e371f, -4.37, 0.5, z);
    K.box(p, 1.95, 0.22, 1.36, 0xf6f3ee, -3.36, 0.45, z);
    K.box(p, 1.25, 0.07, 1.4, cover, -3.0, 0.59, z);
    [-0.33, 0.33].forEach(function (dz) {
      K.ball(p, 0.26, 0xffffff, -4.03, 0.64, z + dz).scale.set(0.8, 0.38, 1.1);
    });
  }
  function wardrobe(K, p, x, z, f) {  // f: arah muka lemari (+1/-1 sumbu Z)
    var wood = K.tex("wood", 0x9a6b41, 0x6d4526, 1, 1, 0.6);
    K.box(p, 1.3, 2.05, 0.55, wood, x, 1.025, z);
    K.box(p, 0.015, 1.9, 0.01, 0x3d2616, x, 1.03, z + 0.281 * f);
    [-0.09, 0.09].forEach(function (dx) { K.box(p, 0.025, 0.22, 0.04, 0xd8b45a, x + dx, 1.05, z + 0.295 * f); });
  }

  function interior(K, g, s) {
    var P = 0xf7f3ea;  // plester putih hangat
    var F = s.facade;

    var floor = K.tex("tile", s.floor, 0xb9ae9d, 9, 12, 0.22);
    K.box(g, 9, 0.1, 11.5, floor, 0, -0.05, -5.75);
    K.box(g, 9, 0.06, 11.5, 0xfbf9f4, 0, H + 0.03, -5.75);

    // Dinding luar
    K.wall(g, "x", 0, -4.5, 4.5, P, [[-2.75, 1.6, 0.9, 2.2], [1.0, 1.0, 0, 2.2], [3.0, 1.4, 0.9, 2.2]], F, 4);
    K.wall(g, "z", -4.5, -11.5, 0, P, [[-6.7, 1.1, 1.15, 2.2], [-1.5, 1.1, 1.15, 2.2]], F, 1);
    K.wall(g, "z", 4.5, -11.5, 0, P, [[-2.0, 1.2, 1.0, 2.2]], F, 0);
    K.wall(g, "x", -11.5, -4.5, 4.5, P, [[0.6, 1.2, 1.3, 2.15]], F, 5);

    // Sekat: 2 kamar di kiri
    K.wall(g, "z", -1.0, -11.5, 0, P, [[-5.6, 0.9, 0, 2.2], [-2.6, 0.9, 0, 2.2]]);
    K.wall(g, "x", -4.0, -4.5, -1.0, P);
    K.wall(g, "x", -8.0, -4.5, -1.0, P);

    // Pembatas ruang tamu - dapur
    K.wall(g, "x", -6.6, 2.4, 4.5, P);
    K.box(g, 3.4, 0.35, 0.16, P, 0.7, H - 0.175, -6.6);

    // Kamar mandi kanan belakang
    K.wall(g, "z", 2.0, -11.5, -8.6, P);
    K.wall(g, "x", -8.6, 2.0, 4.5, P, [[3.0, 0.9, 0, 2.2]]);

    // Jendela
    K.win(g, "x", 0, -2.75, 1.6, 0.9, 2.2, -1, s.frame, s.curtain);
    K.win(g, "x", 0, 3.0, 1.4, 0.9, 2.2, -1, s.frame, s.curtain);
    K.win(g, "z", -4.5, -1.5, 1.1, 1.15, 2.2, 1, s.frame, s.curtain);
    K.win(g, "z", -4.5, -6.7, 1.1, 1.15, 2.2, 1, s.frame, s.curtain);
    K.win(g, "z", 4.5, -2.0, 1.2, 1.0, 2.2, -1, s.frame, s.curtain);
    K.win(g, "x", -11.5, 0.6, 1.2, 1.3, 2.15, 1, s.frame, null);

    // Pintu (kamar & KM dibuat sudah terbuka agar aman dari clipping)
    K.frameDoor(g, "x", 0, 1.0, 1.0, s.frame);
    K.frameDoor(g, "z", -1.0, -2.6, 0.9, s.frame);
    K.frameDoor(g, "z", -1.0, -5.6, 0.9, s.frame);
    K.frameDoor(g, "x", -8.6, 3.0, 0.9, s.frame);
    K.door(g, -1.0, -3.05, 0.9, -Math.PI + 0.04, s.door);
    K.door(g, -1.0, -6.05, 0.9, -Math.PI + 0.04, s.door);
    K.door(g, 3.45, -8.6, 0.9, Math.PI / 2, 0x8fa6b5);

    // --- Ruang tamu ---
    K.box(g, 2.6, 0.015, 2.4, s.rug, 2.6, 0.01, -4.1);
    K.box(g, 0.85, 0.3, 2.1, s.sofa, 3.9, 0.27, -4.1);
    K.box(g, 0.22, 0.65, 2.1, s.sofa, 4.28, 0.68, -4.1);
    [-1.1, 1.1].forEach(function (d) { K.box(g, 0.9, 0.35, 0.18, s.sofa, 3.9, 0.54, -4.1 + d); });
    [-0.62, 0, 0.62].forEach(function (d) { K.box(g, 0.66, 0.13, 0.6, s.cushion, 3.82, 0.485, -4.1 + d); });
    K.box(g, 0.6, 0.06, 1.0, 0x8a5a34, 2.45, 0.42, -4.1);
    [[-0.23, -0.42], [0.23, -0.42], [-0.23, 0.42], [0.23, 0.42]].forEach(function (l) {
      K.box(g, 0.05, 0.39, 0.05, 0x3f2a1a, 2.45 + l[0], 0.195, -4.1 + l[1]);
    });
    K.cyl(g, 0.07, 0.05, 0.18, 0x4f8f8b, 2.45, 0.54, -3.9);
    K.box(g, 0.42, 0.42, 1.65, 0x6e4a30, -0.71, 0.24, -4.1);
    [-0.4, 0.4].forEach(function (d) { K.box(g, 0.01, 0.3, 0.72, 0x8d6342, -0.495, 0.25, -4.1 + d); });
    K.box(g, 0.05, 0.72, 1.25, 0x0d0f12, -0.9, 1.25, -4.1);
    K.box(g, 0.006, 0.64, 1.17, K.glow(0x1d3a55), -0.87, 1.25, -4.1);
    K.box(g, 0.03, 0.5, 0.7, 0x5a3a22, 4.41, 1.8, -4.1);
    K.box(g, 0.01, 0.4, 0.6, 0x8fbf9f, 4.39, 1.8, -4.1);
    K.plant(g, 4.05, -0.55, 1);

    // --- Kamar 1 & 2 ---
    bed(K, g, -1.5, s.cover1);
    bed(K, g, -6.7, s.cover2);
    wardrobe(K, g, -3.3, -3.65, 1);
    wardrobe(K, g, -3.2, -4.36, -1);
    [-0.45, -7.65].forEach(function (z) {
      K.box(g, 0.45, 0.5, 0.45, 0x80552f, -4.15, 0.25, z);
      K.cyl(g, 0.03, 0.06, 0.2, 0x444444, -4.15, 0.6, z);
      K.cyl(g, 0.09, 0.15, 0.18, K.glow(0xffd99a), -4.15, 0.77, z);
    });
    K.box(g, 1.2, 0.012, 0.8, s.rug, -2.4, 0.008, -2.7);
    K.box(g, 1.2, 0.012, 0.8, s.rug, -2.4, 0.008, -5.5);

    // --- Dapur ---
    var steel = K.mat(0xc9ced2, { metalness: 0.75, roughness: 0.28 });
    var splash = K.tex("tile", 0xeef3f2, 0xa9bcba, 8, 2, 0.2);
    K.box(g, 2.5, 0.82, 0.6, 0x8b5e3c, 0.55, 0.41, -11.12);
    K.box(g, 2.58, 0.08, 0.66, K.tex("tile", 0x54595e, 0x2e3235, 6, 2, 0.25), 0.55, 0.86, -11.09);
    K.box(g, 2.58, 0.36, 0.02, splash, 0.55, 1.08, -11.42);
    [-0.38, 0.24, 0.86, 1.48].forEach(function (x) {
      K.box(g, 0.56, 0.68, 0.02, 0xa9764e, x, 0.41, -10.81);
      K.box(g, 0.14, 0.02, 0.03, steel, x, 0.66, -10.79);
    });
    K.box(g, 0.6, 0.02, 0.42, steel, -0.2, 0.91, -11.1);
    K.box(g, 0.46, 0.006, 0.3, 0x6d757b, -0.2, 0.924, -11.08);
    K.cyl(g, 0.018, 0.018, 0.26, steel, -0.2, 1.05, -11.32);
    K.box(g, 0.03, 0.03, 0.2, steel, -0.2, 1.17, -11.23);
    K.box(g, 0.72, 0.07, 0.4, steel, 1.25, 0.94, -11.1);
    [1.07, 1.43].forEach(function (x) {
      K.cyl(g, 0.11, 0.11, 0.025, 0x1c1c1c, x, 0.99, -11.1);
      K.ball(g, 0.025, 0x222222, x, 0.94, -10.88);
    });
    K.cyl(g, 0.11, 0.09, 0.12, steel, 1.07, 1.06, -11.1);
    K.cyl(g, 0.16, 0.16, 0.34, 0x4caf50, 1.82, 0.19, -10.6);
    K.cyl(g, 0.07, 0.07, 0.08, 0x2e7d32, 1.82, 0.4, -10.6);
    K.box(g, 0.45, 0.6, 0.32, 0x9c6b45, 1.65, 1.85, -11.27);
    K.cyl(g, 0.16, 0.18, 0.24, 0xf1f1f1, 0.4, 1.02, -11.12);
    K.box(g, 0.6, 1.55, 0.6, 0xd5dade, -0.62, 0.775, -7.45);
    K.box(g, 0.02, 0.45, 0.04, steel, -0.31, 1.15, -7.25);
    K.frameDoor(g, "z", -0.93, -9.6, 0.85, s.frame);
    K.door(g, -0.91, -9.175, 0.85, Math.PI / 2, s.door);  // pintu belakang (dekoratif, tertutup)

    // --- Kamar mandi ---
    var bt = K.tex("tile", s.bath, 0xf4f8f8, 6, 5, 0.18);
    K.box(g, 2.36, 0.012, 2.76, K.tex("tile", 0x6f8f96, 0xdfe8e8, 6, 7, 0.3), 3.25, 0.007, -10.05);
    K.box(g, 2.36, 1.8, 0.02, bt, 3.25, 0.9, -11.42);
    K.box(g, 0.02, 1.8, 2.76, bt, 2.08, 0.9, -10.05);
    K.box(g, 0.02, 1.8, 2.76, bt, 4.42, 0.9, -10.05);
    var bak = K.tex("tile", 0x3d8fa6, 0xe8f4f6, 3, 3, 0.15);
    K.box(g, 0.85, 0.75, 0.08, bak, 2.52, 0.375, -10.55);
    K.box(g, 0.08, 0.75, 0.85, bak, 2.91, 0.375, -10.98);
    K.box(g, 0.76, 0.1, 0.78, bak, 2.49, 0.05, -10.98);
    K.box(g, 0.76, 0.02, 0.78, K.mat(0x5fc4dd, { transparent: true, opacity: 0.75, roughness: 0.05 }), 2.49, 0.64, -10.98);
    K.cyl(g, 0.08, 0.07, 0.11, 0xe0525a, 2.91, 0.81, -10.7);
    K.box(g, 0.03, 0.025, 0.22, 0xe0525a, 2.91, 0.84, -10.55);
    K.cyl(g, 0.02, 0.02, 0.18, steel, 2.45, 1.0, -11.34).rotation.x = Math.PI / 2;
    var w = K.mat(0xfdfdfb, { roughness: 0.15 });
    K.cyl(g, 0.17, 0.13, 0.38, w, 3.9, 0.19, -10.95);
    K.cyl(g, 0.24, 0.18, 0.1, w, 3.9, 0.43, -10.9);
    var seat = K.mesh(g, new K.T.TorusGeometry(0.18, 0.04, 8, 24), w, 3.9, 0.49, -10.9);
    seat.rotation.x = Math.PI / 2;
    K.box(g, 0.46, 0.42, 0.2, w, 3.9, 0.68, -11.3);
    K.cyl(g, 0.016, 0.016, 1.1, steel, 4.38, 1.55, -10.0);
    K.box(g, 0.24, 0.03, 0.05, steel, 4.27, 2.1, -10.0);
    K.cyl(g, 0.09, 0.05, 0.05, steel, 4.17, 2.07, -10.0);
    K.box(g, 0.04, 0.55, 0.4, 0xf2a65a, 4.38, 1.25, -9.1);
    for (var i = 0; i < 4; i++) K.box(g, 0.7, 0.04, 0.03, 0x78909c, 3.3, 2.3 + i * 0.09, -11.41);
    K.cyl(g, 0.07, 0.07, 0.008, steel, 3.3, 0.018, -10.2);
  }

  function lights(T, K, g) {
    var modern = parseInt(T.REVISION, 10) >= 155;
    g.add(new T.HemisphereLight(0xdcefff, 0x8a7a66, modern ? 1.25 : 0.6));
    var sun = new T.DirectionalLight(0xfff1d6, modern ? 1.9 : 0.8);
    sun.position.set(7, 12, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    var c = sun.shadow.camera;
    c.left = -14; c.right = 14; c.top = 14; c.bottom = -14; c.far = 45;
    sun.shadow.bias = -0.0005;
    g.add(sun);
    // [x, z, warna, intensitas]
    [[1.7, -3.0, 0xffe2bd, 9], [-2.7, -2.0, 0xffdcae, 6], [-2.7, -6.0, 0xffdcae, 6],
     [0.6, -9.2, 0xfff0d8, 8], [3.25, -10.0, 0xeaf6ff, 5]].forEach(function (l) {
      var p = new T.PointLight(l[2], modern ? l[3] : l[3] * 0.09, 8);
      p.position.set(l[0], 2.6, l[1]);
      g.add(p);
      K.cyl(g, 0.2, 0.24, 0.06, K.glow(0xfff4dc), l[0], H - 0.04, l[1]).castShadow = false;
    });
  }

  function exterior(T, K, g, s) {
    var sky = new T.Mesh(new T.SphereGeometry(70, 24, 16), new T.MeshBasicMaterial({ color: s.sky, side: T.BackSide, fog: false }));
    g.add(sky);
    K.box(g, 80, 0.1, 80, 0x6f9b55, 0, -0.17, 0);

    // Atap pelana bergenteng
    var roof = K.tex("roof", s.roof, s.roofLine, 10, 6, 0.7);
    var ang = Math.atan(1.8 / 6.35), len = Math.sqrt(6.35 * 6.35 + 1.8 * 1.8);
    K.box(g, 9.8, 0.12, len, roof, 0, 4.06, -2.575).rotation.x = ang;
    K.box(g, 9.8, 0.12, len, roof, 0, 4.06, -8.925).rotation.x = -ang;
    K.box(g, 9.9, 0.16, 0.24, s.roofLine, 0, 5.0, -5.75);
    var tri = new T.Shape();
    tri.moveTo(0, H); tri.lineTo(11.5, H); tri.lineTo(5.75, 4.9); tri.lineTo(0, H);
    [-4.5, 4.5].forEach(function (x) {
      var m = K.mesh(g, new T.ShapeGeometry(tri), K.mat(s.facade, { side: T.DoubleSide }), x, 0, 0);
      m.rotation.y = Math.PI / 2;
    });

    // Teras, pilar, atap teras
    K.box(g, 5.0, 0.1, 2.4, K.tex("tile", s.porch, 0x8d8378, 7, 4, 0.3), 1.3, -0.04, 1.27);
    K.box(g, 4.6, 0.09, 2.55, roof, 1.3, 2.78, 1.22).rotation.x = Math.atan(0.35 / 2.4);
    [-0.6, 3.2].forEach(function (x) {
      K.box(g, 0.34, 0.5, 0.34, s.plinth, x, 0.25, 2.2);
      K.cyl(g, 0.11, 0.13, 2.15, s.pillar, x, 1.55, 2.2);
      K.box(g, 0.32, 0.1, 0.32, s.pillar, x, 2.62, 2.2);
    });
    // Plin batu alam (tidak menutup pintu)
    var stone = K.tex("paving", s.plinth, 0x4c4742, 4, 1, 0.9);
    K.box(g, 4.95, 0.55, 0.05, stone, -2.025, 0.275, 0.095);
    K.box(g, 2.95, 0.55, 0.05, stone, 3.025, 0.275, 0.095);
    K.plant(g, -0.2, 0.55, 1);
    K.plant(g, 2.0, 0.5, 0.9);
    K.plant(g, -1.5, 0.8, 1.3);
    K.plant(g, 4.1, 0.8, 1.2);
    K.box(g, 0.18, 0.26, 0.1, K.glow(0xffd58a), 1.85, 2.0, 0.13);
  }

  function kosambiStreet(T, K, g) {
    K.box(g, 40, 0.06, 4.2, 0x4b4e52, 0, -0.09, 9.4);                      // jalan perumahan Kosambi
    for (var x = -18; x <= 18; x += 3) K.box(g, 1.3, 0.008, 0.12, 0xf1ead0, x, -0.055, 9.4);
    K.box(g, 40, 0.14, 0.25, 0xbfbab0, 0, -0.05, 7.15);                    // kanstin
    K.box(g, 40, 0.01, 0.4, 0x343b3d, 0, -0.11, 6.8);                      // selokan
    K.box(g, 3.2, 0.06, 4.4, K.tex("tile", 0xb8b2a6, 0x7d776d, 4, 6), 1.6, -0.09, 4.8);
    [-10.5, 10.5].forEach(function (nx, i) {                               // rumah tetangga
      K.box(g, 6, 2.8, 6, i ? 0xc9dbe6 : 0xead7c3, nx, 1.4, -3);
      K.box(g, 6.5, 0.25, 6.5, 0x8c4a3a, nx, 2.95, -3);
      K.box(g, 1.0, 2.1, 0.05, 0x6b452c, nx - 1.2, 1.05, 0.03);
      K.box(g, 1.8, 1.1, 0.05, 0x7fa9bd, nx + 1.1, 1.5, 0.03);
    });
    K.cyl(g, 0.06, 0.09, 4.2, 0x6c7378, -5.6, 2.1, 6.4);                   // lampu jalan
    K.box(g, 0.7, 0.08, 0.14, 0x6c7378, -5.3, 4.2, 6.4);
    K.ball(g, 0.12, K.glow(0xfff0b8), -5.0, 4.12, 6.4);
    K.tree(g, -6.2, 2.5, 0.9);
    K.tree(g, 6.5, 3.5, 0.8);
  }

  function banjarYard(T, K, g) {
    K.box(g, 9.6, 0.06, 5.6, K.tex("paving", 0x9d958a, 0x5f594f, 8, 6, 0.9), 0.4, -0.09, 5.2);
    [[-4.4, 0.3], [3.7, 5.4]].forEach(function (f) {                       // pagar rendah, celah gerbang
      var w = f[1] - f[0], mid = (f[0] + f[1]) / 2;
      K.box(g, w, 0.55, 0.18, 0xd9b877, mid, 0.2, 7.4);
      for (var x = f[0] + 0.15; x < f[1]; x += 0.3) K.box(g, 0.05, 0.5, 0.05, 0x4b3526, x, 0.72, 7.4);
    });
    [0.3, 3.7].forEach(function (x) { K.box(g, 0.32, 1.2, 0.32, 0xb8895a, x, 0.52, 7.4); });
    // Jalan Nasional di kejauhan (sisi kiri)
    K.box(g, 5.5, 0.06, 60, 0x3f4246, -15, -0.09, -4);
    for (var z = -32; z <= 24; z += 3.5) K.box(g, 0.14, 0.008, 1.7, 0xf4d03f, -15, -0.055, z);
    for (var p = -28; p <= 20; p += 2) K.box(g, 0.1, 0.7, 0.1, 0x8d969c, -11.8, 0.23, p);
    K.box(g, 0.07, 0.24, 50, K.mat(0xc7ced3, { metalness: 0.7, roughness: 0.35 }), -11.72, 0.55, -4);
    [-24, -17, -10, -3, 4, 11].forEach(function (tz, i) {
      K.tree(g, -19 - (i % 2), tz, 1.3);
      K.tree(g, -9.6, tz + 3, 0.75);
    });
    [-8, -2, 4].forEach(function (x, i) { K.tree(g, x, -17 - i, 1.5); });
    K.cyl(g, 0.05, 0.05, 2.4, 0x90979c, -11.2, 1.2, 3);
    var board = K.box(g, 2.0, 0.6, 0.06, 0x1f7a4a, -11.2, 2.5, 3);
    if (typeof document !== "undefined") {
      var c = document.createElement("canvas");
      c.width = 512; c.height = 154;
      var x2 = c.getContext("2d");
      x2.fillStyle = "#1f7a4a"; x2.fillRect(0, 0, 512, 154);
      x2.fillStyle = "#ffffff"; x2.font = "bold 46px sans-serif"; x2.textAlign = "center";
      x2.fillText("JALAN NASIONAL", 256, 64);
      x2.fillText("BANJAR - JATENG", 256, 124);
      var sign = new T.CanvasTexture(c);
      if ("colorSpace" in sign) sign.colorSpace = T.SRGBColorSpace;
      var face = new T.Mesh(new T.PlaneGeometry(1.96, 0.58), new T.MeshBasicMaterial({ map: sign }));
      face.position.set(0, 0, 0.035);
      board.add(face);
    }
    // Lubang angin klasik di atas jendela
    [-2.75, 3.0].forEach(function (x) {
      for (var i = 0; i < 5; i++) K.box(g, 0.16, 0.24, 0.05, 0x6b4128, x - 0.44 + i * 0.22, 2.5, 0.09);
    });
    K.box(g, 9.1, 0.12, 0.06, 0x8a5a36, 0, 2.9, 0.1);                      // lis profil
  }

  // [progress, posX, posZ, lihatX, lihatY, lihatZ] - tinggi mata 1.55 m
  var INSIDE = [
    [0.20, 1.0, 1.3, 1.0, 1.35, -2.0],
    [0.24, 1.0, -0.4, 1.8, 1.3, -4.0],
    [0.30, 1.1, -1.5, 3.8, 0.8, -4.2],
    [0.37, 1.1, -2.2, 3.9, 0.8, -4.3],
    [0.42, 0.6, -2.55, -1.0, 1.2, -2.8],
    [0.46, -0.4, -2.6, -3.0, 0.9, -2.0],
    [0.51, -1.6, -2.5, -3.8, 0.7, -1.4],
    [0.54, -1.5, -2.6, -3.6, 0.9, -3.4],
    [0.57, -0.2, -2.65, -1.2, 1.3, -5.0],
    [0.60, -0.1, -5.5, -2.0, 1.1, -5.7],
    [0.63, -0.6, -5.6, -3.4, 0.8, -6.3],
    [0.66, -1.7, -5.6, -3.8, 0.7, -6.7],
    [0.68, -0.4, -5.6, -0.4, 1.3, -9.0],
    [0.73, 0.4, -7.0, 0.7, 1.0, -11.3],
    [0.79, 0.6, -8.6, 0.9, 0.9, -11.3],
    [0.84, 1.3, -8.0, 0.3, 0.9, -11.2],
    [0.88, 2.95, -7.7, 3.0, 1.1, -9.8],
    [0.92, 2.98, -8.6, 3.4, 0.8, -10.9],
    [0.96, 3.0, -9.4, 3.9, 0.5, -11.1],
    [1.00, 3.0, -9.5, 2.4, 0.6, -11.1]
  ];

  function build(style, approach, decorate) {
    return function (arg) {
      var T = (arg && arg.THREE) || (arg && arg.Vector3 ? arg : null) || window.THREE;
      if (!T) throw new Error("Vault3D: THREE belum tersedia");
      var K = makeKit(T);
      var group = new T.Group();
      group.name = style.id;

      exterior(T, K, group, style);
      decorate(T, K, group);
      interior(K, group, style);
      lights(T, K, group);

      var main = K.door(group, 0.5, 0, 1.0, 0, style.door);
      var door = {
        name: "pintu-utama", pivot: main, door: main, object: main, mesh: main, axis: "y",
        triggerPct: 18, range: 2.5, pct: 20.5, startPct: 18, endPct: 20.5,
        openAt: 18, start: 18, end: 20.5,
        closedAngle: 0, openAngle: 1.65, targetAngle: 1.65, targetRotation: 1.65, targetRotationY: 1.65,
        update: function (progress) {
          var t = Math.min(1, Math.max(0, (progress - 18) / 2.5));
          main.rotation.y = 1.65 * t * t * (3 - 2 * t);
        }
      };
      main.userData.door = door;
      a5Run("setupLightingAndSwitches", group, { THREE: T, preset: "kosambi-banjar", id: style.id });
      a5Run("setupBathroomWaterPhysics", group, { THREE: T, preset: "kosambi", id: style.id });
      group.userData.kitchenAndDoors = a5Run("setupKitchenAndDoors", group, {
        THREE: T, profile: style.id, id: style.id, pivots: { "pintu-utama": main }
      });

      var waypoints = approach.concat(INSIDE).map(function (w, idx) {
        var pos = new T.Vector3(w[1], 1.55, w[2]);
        var look = new T.Vector3(w[3], w[4], w[5]);
        var pct = Math.round(w[0] * 1000) / 10;  // 0..1 -> 0..100
        return {
          pct: pct, progress: pct, scroll: pct, t: w[0],
          interior: idx >= approach.length,
          pos: pos, position: pos, target: look, lookAt: look
        };
      });

      return { group: group, waypoints: waypoints, doorsToAnimate: [door] };
    };
  }

  V3D.SceneBuilders["rumah-kosambi"] = build({
    id: "rumah-kosambi", facade: 0xe9ecea, roof: 0xa4483a, roofLine: 0x6f2c22, floor: 0xefeae0,
    porch: 0xcfc4b4, plinth: 0x77716a, pillar: 0xf4f1ea, frame: 0x6a4630, door: 0x8b5532,
    curtain: 0xd8c3a5, sofa: 0x5d7389, cushion: 0x7990a6, rug: 0xc9b79c, cover1: 0x6f9fb8,
    cover2: 0xc98a8a, bath: 0x9fd0d6, sky: 0xbfe1f6
  }, [
    [0.00, 3.8, 11.0, 0.0, 1.8, -1.0],
    [0.08, 2.4, 7.4, 0.6, 1.5, 0.0],
    [0.16, 1.0, 3.4, 1.0, 1.3, 0.0]
  ], kosambiStreet);

  V3D.SceneBuilders["rumah-banjar-ciamis"] = build({
    id: "rumah-banjar-ciamis", facade: 0xe6c27a, roof: 0x7b4a2c, roofLine: 0x4a2a18, floor: 0xeee3cf,
    porch: 0xb98d66, plinth: 0x6d5a48, pillar: 0xf0dcae, frame: 0x55331f, door: 0x6f3f22,
    curtain: 0x9c6b4a, sofa: 0x7a5640, cushion: 0xd9b36c, rug: 0x9e5b45, cover1: 0x7c9a6a,
    cover2: 0xc59a4a, bath: 0xa8cbb0, sky: 0xcbe4f2
  }, [
    [0.00, 6.2, 11.2, -2.0, 1.7, -1.0],
    [0.08, 2.2, 7.6, -0.4, 1.5, 0.0],
    [0.16, 1.0, 3.4, 1.0, 1.3, 0.0]
  ], banjarYard);
})();
