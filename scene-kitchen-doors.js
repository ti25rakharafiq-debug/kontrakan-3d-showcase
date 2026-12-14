/* Kontrakan Bapak Deni Priatno - AKUN 5/5: Kompor Gas Interaktif + Pintu Berengsel Fisik
 * API : Vault3D.setupKitchenAndDoors(scene, config)
 *   scene  : THREE.Group hasil builder (group / g)
 *   config : { THREE, profile, pivots?, exclude?, replaceLegacyHob?, stove?, doors? }
 *            profile: "rumah-kosambi" | "rumah-banjar-ciamis" | "palem-kondang-asri"
 * Return: { group, burners, doors, light, setBurner, toggleBurner, openDoor, closeDoor,
 *           toggleDoor, update(dt), dispose() }
 * Unit meter. Tidak menghapus / menulis ulang geometri bangunan; hob lama hanya di-hide
 * (visible=false) dan dipulihkan lewat dispose().
 */
(function (root) {
  "use strict";
  var V3D = (root.Vault3D = root.Vault3D || {});
  var PI = Math.PI;
  var KNOB_ANGLE = PI * 0.75;
  var FLAME_N = 20;

  /* ------------------------------------------------------------------ PROFIL KOORDINAT */
  var KOSAMBI = {
    stove: {
      x: 1.25, z: -11.1, baseY: 0.90, w: 0.74, d: 0.42, totalH: 0.075, grateH: 0.03, burnerDX: 0.18,
      legacy: { min: [0.88, 0.895, -11.33], max: [1.64, 1.14, -10.84], maxY: 1.005 }
    },
    doors: [
      { id: "pintu-utama", label: "Pintu Utama", hinge: [0.5, 0], w: 1.0, leafAxis: "x",
        closed: 0, open: PI / 2, initialOpen: false, engineDriven: true, h: 2.14, cy: 1.08 },
      { id: "pintu-kamar-1", label: "Pintu Kamar Tidur 1", hinge: [-1.0, -3.05], w: 0.9, leafAxis: "x",
        closed: -PI / 2, open: -PI + 0.035, initialOpen: true, h: 2.14, cy: 1.08 },
      { id: "pintu-kamar-2", label: "Pintu Kamar Tidur 2", hinge: [-1.0, -6.05], w: 0.9, leafAxis: "x",
        closed: -PI / 2, open: -PI + 0.035, initialOpen: true, h: 2.14, cy: 1.08 },
      { id: "pintu-kamar-mandi", label: "Pintu Kamar Mandi", hinge: [3.45, -8.6], w: 0.9, leafAxis: "x",
        closed: PI, open: PI / 2, initialOpen: true, h: 2.14, cy: 1.08 }
    ]
  };
  var PALEM = {
    stove: {
      x: 1.6, z: -13.58, baseY: 0.88, w: 0.84, d: 0.46, totalH: 0.10, grateH: 0.04, burnerDX: 0.2,
      legacy: { min: [1.15, 0.88, -13.86], max: [2.15, 1.20, -13.30], maxY: 1.03 }
    },
    doors: [
      { id: "pintu-utama", label: "Pintu Utama", hinge: [-1, 0], w: 1.0, leafAxis: "x",
        closed: 0, open: PI / 2, initialOpen: false, engineDriven: true, h: 2.07, cy: 1.04 },
      { id: "pintu-kamar-1", label: "Pintu Kamar Tidur 1", hinge: [0.5, -6.5], w: 0.9, leafAxis: "z",
        closed: 0, open: PI / 2, initialOpen: false, engineDriven: true, h: 2.07, cy: 1.04 },
      { id: "pintu-kamar-2", label: "Pintu Kamar Tidur 2", hinge: [0.5, -9.75], w: 0.9, leafAxis: "z",
        closed: 0, open: PI / 2, initialOpen: false, engineDriven: true, h: 2.07, cy: 1.04 },
      { id: "pintu-kamar-mandi", label: "Pintu Kamar Mandi", hinge: [-1.6, -12.75], w: 0.9, leafAxis: "z",
        closed: 0, open: -PI / 2, initialOpen: false, engineDriven: true, h: 2.07, cy: 1.04 }
    ]
  };
  var PROFILES = {
    "rumah-kosambi": KOSAMBI,
    "rumah-banjar-ciamis": KOSAMBI,
    "kosambi-banjar": KOSAMBI,
    "palem-kondang-asri": PALEM,
    "palem-kondang": PALEM
  };

  /* ------------------------------------------------------------------ UTIL */
  function warn(m) { if (root.console) console.warn("[Vault3D.Kitchen] " + m); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function now() { return (root.performance && root.performance.now ? root.performance.now() : Date.now()) * 0.001; }
  function normDt(dt) { dt = +dt || 0.016; if (dt > 1) dt *= 0.001; return clamp(dt, 0, 0.1); }
  // noise 0..1 (3 sinus tak-harmonik) untuk flicker
  function nz(t, k) {
    return 0.5 + 0.5 * (Math.sin(t * 17.3 + k * 2.399) * 0.55 + Math.sin(t * 31.7 + k * 4.117) * 0.3 + Math.sin(t * 53.1 + k * 1.31) * 0.15);
  }
  function isOn(s, fallback) {
    if (typeof s === "boolean") return s;
    if (typeof s === "number") return s > 0;
    if (s && typeof s === "object") {
      var v = s.on; if (v === undefined) v = s.value; if (v === undefined) v = s.active; if (v === undefined) v = s.state;
      if (typeof v === "boolean") return v;
    }
    return fallback;
  }
  function syncInteract(id, val) {
    var IX = root.Vault3D && Vault3D.Interact;
    if (IX && typeof IX.setState === "function" && typeof IX.get === "function" && IX.get(id)) {
      IX.setState(id, val, true);
    }
  }
  function register(mesh, def) {
    if (root.Vault3D && Vault3D.Interact && typeof Vault3D.Interact.register === "function") {
      try { Vault3D.Interact.register(mesh, def); return true; } catch (e) { warn("register gagal (" + def.id + "): " + e.message); }
    }
    return false;
  }

  /* ------------------------------------------------------------------ HOB LAMA (hide, bukan hapus) */
  function hideLegacyHob(T, scene, L) {
    scene.updateMatrixWorld(true);
    var inv = new T.Matrix4();
    if (inv.invert) inv.copy(scene.matrixWorld).invert(); else inv.getInverse(scene.matrixWorld);
    var region = new T.Box3(new T.Vector3(L.min[0], L.min[1], L.min[2]), new T.Vector3(L.max[0], L.max[1], L.max[2]));
    var b = new T.Box3(), hidden = [];
    scene.traverse(function (o) {
      if (!o.isMesh || !o.visible || (o.userData && o.userData.akun5)) return;
      b.setFromObject(o).applyMatrix4(inv);
      if (region.containsBox(b) && b.max.y <= L.maxY) { o.visible = false; hidden.push(o); }
    });
    return hidden;
  }

  /* ------------------------------------------------------------------ KOMPOR */
  function buildStove(T, scene, P, opt, idPrefix) {
    var phys = parseInt(T.REVISION, 10) >= 155;
    var geos = [], mats = [];
    function G(g) { geos.push(g); return g; }
    function Mt(m) { mats.push(m); return m; }
    function mk(geo, mat, x, y, z, parent, shadow) {
      var m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow !== false; m.receiveShadow = true;
      m.userData.akun5 = true;
      parent.add(m);
      return m;
    }

    var S = new T.Group();
    S.name = "kompor-gas"; S.userData.akun5 = true;
    S.position.set(P.x, P.baseY, P.z);
    scene.add(S);

    var H = P.totalH, W = P.w, D = P.d, DX = P.burnerDX, GH = P.grateH;
    var M = {
      steel: Mt(new T.MeshStandardMaterial({ color: 0xc7ccd1, metalness: 0.8, roughness: 0.3 })),
      top: Mt(new T.MeshStandardMaterial({ color: 0x17181a, metalness: 0.4, roughness: 0.35 })),
      iron: Mt(new T.MeshStandardMaterial({ color: 0x232426, metalness: 0.6, roughness: 0.5 })),
      brass: Mt(new T.MeshStandardMaterial({ color: 0xc9a04e, metalness: 0.8, roughness: 0.3 })),
      knob: Mt(new T.MeshStandardMaterial({ color: 0x1b1b1d, metalness: 0.1, roughness: 0.55 })),
      mark: Mt(new T.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 })),
      // opacity: 0 (visible tetap true agar THREE.Raycaster tetap mendeteksi tap/klik)
      hit: Mt(new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
    };

    // bodi + pelat atas
    mk(G(new T.BoxGeometry(W, H - 0.008, D)), M.steel, 0, (H - 0.008) / 2, 0, S);
    mk(G(new T.BoxGeometry(W - 0.03, 0.008, D - 0.03)), M.top, 0, H - 0.004, 0, S);

    // geometri nyala api: kerucut, gradasi vertex biru -> oranye
    var CH = 0.042;
    var coneGeo = G(new T.ConeGeometry(0.0085, CH, 6, 1, true));
    coneGeo.translate(0, CH / 2, 0);
    var pos = coneGeo.attributes.position, col = new Float32Array(pos.count * 3);
    for (var v = 0; v < pos.count; v++) {
      var t = clamp(pos.getY(v) / CH, 0, 1), r, g, bl;
      if (t < 0.55) { var u = t / 0.55; r = 0.12 + 0.2 * u; g = 0.38 + 0.3 * u; bl = 1.0; }
      else { var w2 = (t - 0.55) / 0.45; r = 0.32 + 0.68 * w2; g = 0.68 - 0.12 * w2; bl = 1.0 - 0.88 * w2; }
      col[v * 3] = r; col[v * 3 + 1] = g; col[v * 3 + 2] = bl;
    }
    coneGeo.setAttribute("color", new T.BufferAttribute(col, 3));
    var ringGeo = G(new T.TorusGeometry(0.05, 0.006, 6, 28));
    var sparkGeo = G(new T.SphereGeometry(0.006, 6, 4));
    var knobGeo = G(new T.CylinderGeometry(0.021, 0.024, 0.022, 16));
    var bezelGeo = G(new T.CylinderGeometry(0.03, 0.03, 0.006, 18));
    var markGeo = G(new T.BoxGeometry(0.005, 0.016, 0.004));
    var hitGeo = G(new T.BoxGeometry(0.11, 0.11, 0.09));
    var capGeo = G(new T.CylinderGeometry(0.044, 0.048, 0.014, 20));
    var baseGeo = G(new T.CylinderGeometry(0.064, 0.07, 0.01, 20));
    var barGeo = G(new T.BoxGeometry(0.2, 0.008, 0.01));
    var legGeo = G(new T.CylinderGeometry(0.005, 0.005, GH, 6));

    var burners = [];
    for (var i = 0; i < 2; i++) {
      var bx = i ? DX : -DX;
      var bg = new T.Group(); bg.position.set(bx, H, 0); bg.userData.akun5 = true; S.add(bg);
      mk(baseGeo, M.iron, 0, 0.005, 0, bg);
      mk(capGeo, M.brass, 0, 0.017, 0, bg);
      // tatakan panci: dua batang diagonal + 4 kaki
      [PI / 4, -PI / 4].forEach(function (a) { mk(barGeo, M.iron, 0, GH - 0.004, 0, bg).rotation.y = a; });
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) { mk(legGeo, M.iron, s[0] * 0.0707, GH / 2, s[1] * 0.0707, bg); });

      var fm = Mt(new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      var gm = Mt(new T.MeshBasicMaterial({ color: 0x57a8ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
      var sm = Mt(new T.MeshBasicMaterial({ color: 0xfff0b0 }));
      var fl = new T.Group(); fl.position.y = 0.024; fl.visible = false; fl.userData.akun5 = true; bg.add(fl);
      var ring = new T.Mesh(ringGeo, gm); ring.rotation.x = PI / 2; ring.position.y = 0.006; ring.userData.akun5 = true; fl.add(ring);
      var cones = [];
      for (var n = 0; n < FLAME_N; n++) {
        var a = (n / FLAME_N) * PI * 2;
        var holder = new T.Group();
        holder.position.set(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05);
        holder.rotation.y = -a;
        fl.add(holder);
        var cone = new T.Mesh(coneGeo, fm);
        cone.rotation.z = -0.22; cone.castShadow = false; cone.userData.akun5 = true;
        holder.add(cone);
        cones.push({ mesh: cone, k: n * 1.37 + i * 7.1 });
      }
      var sparks = [];
      for (var q = 0; q < 2; q++) {
        var sp = new T.Mesh(sparkGeo, sm); sp.visible = false; sp.userData.akun5 = true; bg.add(sp); sparks.push(sp);
      }

      // knop pemantik di panel depan
      var ky = (H - 0.008) * 0.5, kz = D / 2;
      var bezel = mk(bezelGeo, M.steel, bx, ky, kz + 0.002, S, false); bezel.rotation.x = PI / 2;
      var kp = new T.Group(); kp.position.set(bx, ky, kz + 0.004); kp.userData.akun5 = true; S.add(kp);
      var kb = mk(knobGeo, M.knob, 0, 0, 0.014, kp); kb.rotation.x = PI / 2;
      mk(markGeo, M.mark, 0, 0.012, 0.027, kp, false);
      var proxy = new T.Mesh(hitGeo, M.hit);
      proxy.position.set(bx, ky, kz + 0.02); proxy.userData.akun5 = true; proxy.userData.interactTarget = kb;
      proxy.name = "kompor-knop-" + (i + 1); S.add(proxy);

      var bId = (idPrefix ? idPrefix + ":" : "") + "kompor-tungku-" + (i + 1);
      burners.push({
        index: i, id: bId, label: "Kompor Gas - Tungku " + (i + 1),
        on: false, level: 0, knobP: 0, igniteIn: 0, registered: false,
        flame: fl, cones: cones, glowMat: gm, flameMat: fm, sparks: sparks, knob: kp, proxy: proxy
      });
    }

    var light = new T.PointLight(0xff9a4a, 0, 5, phys ? 2 : 1.5);
    light.name = "kompor-light"; light.castShadow = false;
    light.position.set(0, H + 0.4, 0.04);
    light.userData.akun5 = true; light.userData.noSwitch = true;
    S.add(light);

    var st = {
      group: S, burners: burners, light: light, dx: DX,
      lightPeak: (opt.lightPower || (phys ? 1.6 : 0.9)), geos: geos, mats: mats
    };
    return st;
  }

  function tickLight(st, t) {
    var a = st.burners[0].level, b = st.burners[1].level;
    var tot = Math.max(a, b) + 0.4 * Math.min(a, b);
    var pulse = 0.9 + 0.06 * Math.sin(t * 5.3) + 0.04 * Math.sin(t * 13.1 + 1.7) + 0.05 * (nz(t, 11) * 2 - 1);
    st.light.intensity = tot > 0.002 ? st.lightPeak * tot * pulse : 0;
    var s = a + b;
    st.light.position.x = s > 0.002 ? ((b - a) / s) * st.dx * 0.6 : 0;
  }

  function setBurner(b, on) {
    on = !!on;
    if (on !== b.on) {
      b.on = on;
      if (on) b.igniteIn = 0.14;   // jeda klik pemantik sebelum api menyala
    }
    syncInteract(b.id, b.on);
    return b.on;
  }

  function tickBurner(st, b, dt) {
    dt = normDt(dt);
    var t = now(), i, c, n, n2, h, s;
    b.knobP += ((b.on ? 1 : 0) - b.knobP) * Math.min(1, dt * 10);
    b.knob.rotation.z = -b.knobP * KNOB_ANGLE;

    if (b.on && b.igniteIn > 0) b.igniteIn -= dt;
    var target = (b.on && b.igniteIn <= 0) ? 1 : 0;
    var rate = (target > b.level ? 10 : 16) * dt;
    b.level += clamp(target - b.level, -rate, rate);

    var sparking = b.on && b.igniteIn > 0;
    for (i = 0; i < b.sparks.length; i++) {
      s = b.sparks[i];
      s.visible = sparking && Math.random() > 0.4;
      if (s.visible) s.position.set((Math.random() - 0.5) * 0.09, 0.03 + Math.random() * 0.02, (Math.random() - 0.5) * 0.09);
    }

    if (b.level <= 0.002) {
      b.level = 0; b.flame.visible = false; b.glowMat.opacity = 0;
    } else {
      b.flame.visible = true;
      b.flameMat.opacity = 0.35 + 0.57 * Math.min(1, b.level * 1.4);
      for (i = 0; i < b.cones.length; i++) {
        c = b.cones[i];
        n = nz(t, c.k); n2 = nz(t * 1.7, c.k + 5);
        h = b.level * (0.6 + 0.55 * n);
        c.mesh.scale.set(0.9 + 0.25 * n2, Math.max(0.001, h), 0.9 + 0.25 * n2);
        c.mesh.rotation.z = -0.22 + (n2 - 0.5) * 0.16;
        c.mesh.rotation.x = (n - 0.5) * 0.2;
      }
      b.glowMat.opacity = 0.55 * b.level * (0.8 + 0.2 * nz(t, 3 + b.index));
    }
    tickLight(st, t);
  }

  /* ------------------------------------------------------------------ PINTU */
  function findPivot(scene, x, z) {
    var found = null;
    scene.children.forEach(function (c) {
      if (found || c.isMesh || !c.children || !c.children.length) return;
      if (!c.isGroup && c.type !== "Group") return;
      if (Math.abs(c.position.x - x) < 0.01 && Math.abs(c.position.z - z) < 0.01 && Math.abs(c.position.y) < 0.01 &&
          c.children.some(function (k) { return k.isMesh; })) found = c;
    });
    return found;
  }

  function makeDoor(T, scene, D, opt, idPrefix) {
    var pivot = (opt.pivots && opt.pivots[D.id]) || findPivot(scene, D.hinge[0], D.hinge[1]);
    if (!pivot) { warn("pivot pintu tidak ditemukan: " + D.id); return null; }
    if (pivot.userData.akun5Door) return null;   // sudah dipasang (anti-ganda)

    // daun dipindah ke grup "inner" di bawah pivot engsel yang sama:
    // pivot luar tetap dipegang engine scroll, inner = offset manual (tap/klik)
    var inner = new T.Group(); inner.name = D.id + "-daun"; inner.userData.akun5 = true;
    var kids = pivot.children.slice();
    pivot.add(inner);
    kids.forEach(function (k) { inner.add(k); });
    pivot.userData.akun5Door = true;

    var w = D.w, h = D.h || 2.14, cy = D.cy || 1.08, dep = D.depth || 0.2;
    var geo = D.leafAxis === "x" ? new T.BoxGeometry(w, h, dep) : new T.BoxGeometry(dep, h, w);
    // opacity: 0 (visible tetap true agar THREE.Raycaster tetap mendeteksi tap/klik)
    var hitMat = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    var proxy = new T.Mesh(geo, hitMat);
    if (D.leafAxis === "x") proxy.position.set(w / 2, cy, 0); else proxy.position.set(0, cy, w / 2);
    proxy.name = D.id; proxy.userData.akun5 = true;
    inner.add(proxy);

    var regId = (idPrefix ? idPrefix + ":" : "") + D.id;
    var d = {
      id: D.id, regId: regId, label: D.label, cfg: D, pivot: pivot, inner: inner, proxy: proxy, kids: kids, geo: geo, hitMat: hitMat,
      closed: D.closed, open: D.open, angle: 0, vel: 0, target: 0,
      engineDriven: !!D.engineDriven, manual: false, lastOuter: 0, registered: false, lastSyncedOpen: null
    };
    if (d.engineDriven) {
      d.manual = false; d.lastOuter = pivot.rotation.y; d.angle = pivot.rotation.y; d.target = pivot.rotation.y;
    } else {
      pivot.rotation.y = 0;
      d.manual = true; d.angle = D.initialOpen ? D.open : D.closed; d.target = d.angle;
    }
    inner.rotation.y = d.manual ? d.angle - pivot.rotation.y : 0;
    return d;
  }

  function doorIsOpen(d) {
    if (d.manual) return Math.abs(d.target - d.open) < 1e-6;
    var o = d.pivot.rotation.y;
    return Math.abs(o - d.open) < Math.abs(o - d.closed);
  }

  function tickDoor(d, dt) {
    dt = normDt(dt);
    var outer = d.pivot.rotation.y;
    var moving = false;
    if (d.engineDriven) {
      // scroll menggerakkan pintu -> scroll menang (kamera harus bisa lewat)
      if (Math.abs(outer - d.lastOuter) > 1e-4) d.manual = false;
      d.lastOuter = outer;
    }
    if (d.manual) {
      var lo = Math.min(d.closed, d.open), hi = Math.max(d.closed, d.open);
      var steps = 2, hStep = dt / steps, k = 90, c = 2 * 0.85 * Math.sqrt(k);
      for (var s = 0; s < steps; s++) {
        var acc = k * (d.target - d.angle) - c * d.vel;
        d.vel += acc * hStep;
        var prev = d.angle;
        d.angle += d.vel * hStep;
        // batas fisik: tidak boleh melewati posisi tutup (dinding) atau buka penuh
        if (prev <= hi && d.angle > hi) { d.angle = hi; d.vel = 0; }
        else if (prev >= lo && d.angle < lo) { d.angle = lo; d.vel = 0; }
      }
      if (Math.abs(d.target - d.angle) < 0.0015 && Math.abs(d.vel) < 0.02) {
        d.angle = d.target; d.vel = 0;
      } else {
        moving = true;
      }
    }
    d.inner.rotation.y = d.manual ? d.angle - outer : 0;
    var curOpen = doorIsOpen(d);
    if (d.lastSyncedOpen !== curOpen) {
      d.lastSyncedOpen = curOpen;
      syncInteract(d.regId, curOpen);
    }
    return moving;
  }

  function setDoorOpen(d, open) {
    if (!d.manual) { d.manual = true; d.angle = d.pivot.rotation.y; d.vel = 0; d.lastOuter = d.pivot.rotation.y; }
    d.target = open ? d.open : d.closed;
    d.lastSyncedOpen = !!open;
    syncInteract(d.regId, !!open);
    return !!open;
  }
  function toggleDoor(d) { return setDoorOpen(d, !doorIsOpen(d)); }

  /* ------------------------------------------------------------------ ENTRY POINT */
  function setupKitchenAndDoors(scene, config) {
    config = config || {};
    var T = config.THREE || root.THREE;
    if (!T || !scene) { warn("THREE / scene belum tersedia"); return null; }
    var profKey = config.profile || config.id || config.preset || scene.name;
    var base = PROFILES[profKey];
    if (!base) { warn("profile tidak dikenal: " + profKey); return null; }
    if (scene.userData.kitchenAndDoors) return scene.userData.kitchenAndDoors;   // idempoten

    var idPrefix = config.id || config.profile || "";
    var P = Object.assign({}, base.stove, config.stove || {});
    var exclude = config.exclude || [];
    scene.updateMatrixWorld(true);

    var hidden = config.replaceLegacyHob === false ? [] : hideLegacyHob(T, scene, P.legacy);
    var st = buildStove(T, scene, P, config, idPrefix);
    var doors = [];
    base.doors.forEach(function (D) {
      if (exclude.indexOf(D.id) >= 0) return;
      var d = makeDoor(T, scene, Object.assign({}, D, (config.doors && config.doors[D.id]) || {}), config, idPrefix);
      if (d) doors.push(d);
    });

    // ---- registrasi ke registry interaksi Akun 2 (aman bila registry belum ada)
    st.burners.forEach(function (b) {
      b.registered = register(b.proxy, {
        id: b.id, label: b.label, group: "dapur", initialState: false,
        statusText: function (s) { return isOn(s, b.on) ? "Menyala" : "Mati"; },
        onToggle: function (state) { return setBurner(b, isOn(state, !b.on)); },
        onUpdate: function (dt) { tickBurner(st, b, dt); }
      });
    });
    doors.forEach(function (d) {
      var initOpen = doorIsOpen(d);
      d.lastSyncedOpen = initOpen;
      d.registered = register(d.proxy, {
        id: d.regId, label: d.label, group: "pintu", initialState: initOpen,
        statusText: function () { return doorIsOpen(d) ? "Terbuka" : "Tertutup"; },
        onToggle: function () { return toggleDoor(d); },
        onUpdate: function (dt) { return tickDoor(d, dt); }
      });
    });

    function doorById(id) {
      for (var i = 0; i < doors.length; i++) {
        if (doors[i].id === id || doors[i].regId === id) return doors[i];
      }
      return null;
    }

    var api = {
      group: st.group, burners: st.burners, doors: doors, light: st.light, hiddenLegacy: hidden,
      setBurner: function (i, on) { if (st.burners[i]) setBurner(st.burners[i], on); },
      toggleBurner: function (i) { var b = st.burners[i]; if (b) setBurner(b, !b.on); },
      openDoor: function (id) { var d = doorById(id); if (d) setDoorOpen(d, true); },
      closeDoor: function (id) { var d = doorById(id); if (d) setDoorOpen(d, false); },
      toggleDoor: function (id) { var d = doorById(id); if (d) toggleDoor(d); },
      // dipakai hanya bila Vault3D.Interact tidak ada (uji terpisah): panggil tiap frame
      update: function (dt) {
        st.burners.forEach(function (b) { if (!b.registered) tickBurner(st, b, dt); });
        doors.forEach(function (d) { if (!d.registered) tickDoor(d, dt); });
      },
      dispose: function () {
        var I = root.Vault3D && Vault3D.Interact;
        st.burners.forEach(function (b) { if (I && typeof I.unregister === "function") { try { I.unregister(b.id); } catch (e) {} } });
        doors.forEach(function (d) {
          if (I && typeof I.unregister === "function") { try { I.unregister(d.regId); } catch (e) {} }
          d.kids.forEach(function (k) { d.pivot.add(k); });
          d.pivot.remove(d.inner); d.pivot.userData.akun5Door = false;
          d.geo.dispose(); d.hitMat.dispose();
        });
        hidden.forEach(function (o) { o.visible = true; });
        scene.remove(st.group);
        st.geos.forEach(function (g) { g.dispose(); });
        st.mats.forEach(function (m) { m.dispose(); });
        st.light.intensity = 0;
        delete scene.userData.kitchenAndDoors;
      }
    };
    scene.userData.kitchenAndDoors = api;
    return api;
  }

  V3D.setupKitchenAndDoors = setupKitchenAndDoors;
})(typeof window !== "undefined" ? window : globalThis);
