/* lighting-switches.js : lampu ruangan + saklar fisik interaktif (Akun 3)
 *
 * Vault3D.setupLightingAndSwitches(group, {
 *   THREE, preset: "kosambi-banjar" | "palem-kondang",
 *   id,                  // awalan id saklar (mis. style.id)
 *   initialState: true,  // kondisi awal semua lampu
 *   ambient: 0.6         // pengali HemisphereLight asli, agar ON/OFF terasa
 * }) -> { rooms, toggle(key), update(dt) }
 *
 * Panggil SETELAH geometri dan lampu asli scene dibuat.
 */
(function () {
  "use strict";
  var V3D = (window.Vault3D = window.Vault3D || {});
  var PI = Math.PI, HALF = PI / 2;

  /* lamp : posisi sumber cahaya      cd : intensitas (r155+)    dist : jangkauan
   * adopt: PointLight asli yang diambil alih
   * glow : mesh emissive asli yang ikut nyala/mati
   * fix  : fixture baru ["disc", x, y, z, miringX] atau ["wall", x, y, z]
   * sw   : saklar [x, y, z, yaw] pada muka dinding (yaw 0 = menghadap +Z)
   */
  var PRESETS = {
    "kosambi-banjar": [
      { key: "teras", label: "Teras", lamp: [1.3, 2.55, 1.2], cd: 5, dist: 4.5,
        fix: ["disc", 1.3, 2.705, 1.2, Math.atan(0.35 / 2.4)], glow: [[1.85, 2.0, 0.13]],
        sw: [1.72, 1.2, 0.07, 0] },
      { key: "ruang-tamu", label: "Ruang Tamu", lamp: [1.7, 2.6, -3.0], cd: 9, dist: 7,
        adopt: [1.7, 2.6, -3.0], glow: [[1.7, 2.96, -3.0]],
        sw: [-0.93, 1.2, -1.74, HALF] },
      { key: "kamar-1", label: "Kamar Tidur 1", lamp: [-2.7, 2.6, -2.0], cd: 6, dist: 4.5,
        adopt: [-2.7, 2.6, -2.0], glow: [[-2.7, 2.96, -2.0], [-4.15, 0.77, -0.45]],
        sw: [-0.93, 1.2, -1.9, HALF] },
      { key: "kamar-2", label: "Kamar Tidur 2", lamp: [-2.7, 2.6, -6.0], cd: 6, dist: 4.5,
        adopt: [-2.7, 2.6, -6.0], glow: [[-2.7, 2.96, -6.0], [-4.15, 0.77, -7.65]],
        sw: [-0.93, 1.2, -4.95, HALF] },
      { key: "dapur", label: "Dapur", lamp: [0.6, 2.6, -9.2], cd: 8, dist: 5.5,
        adopt: [0.6, 2.6, -9.2], glow: [[0.6, 2.96, -9.2]],
        sw: [2.6, 1.2, -6.53, 0] },
      { key: "kamar-mandi", label: "Kamar Mandi", lamp: [3.25, 2.6, -10.0], cd: 5, dist: 3.8,
        adopt: [3.25, 2.6, -10.0], glow: [[3.25, 2.96, -10.0]],
        sw: [2.28, 1.2, -8.53, 0] }
    ],
    "palem-kondang": [
      { key: "teras", label: "Teras", lamp: [-0.5, 2.4, 0.45], cd: 5, dist: 6,
        fix: ["wall", -0.5, 2.45, 0.06],
        sw: [0.22, 1.2, 0.06, 0] },
      { key: "ruang-tamu", label: "Ruang Tamu", lamp: [-1.6, 2.35, -2.3], cd: 7, dist: 7,
        adopt: [-1.6, 2.35, -2.3], glow: [[-1.6, 2.47, -2.3]],
        sw: [0.66, 1.2, -4.44, 0] },
      { key: "ruang-tengah", label: "Ruang Tengah", lamp: [-1.5, 2.65, -7.75], cd: 6, dist: 5.5,
        fix: ["disc", -1.5, 2.97, -7.75, 0],
        sw: [0.44, 1.2, -4.75, -HALF] },
      { key: "kamar-1", label: "Kamar Tidur 1", lamp: [2.0, 2.65, -6.125], cd: 6, dist: 4.2,
        adopt: [2.6, 1.9, -6.1], glow: [[3.2, 0.84, -5.92]],
        fix: ["disc", 2.0, 2.97, -6.125, 0],
        sw: [0.44, 1.2, -5.38, -HALF] },
      { key: "kamar-2", label: "Kamar Tidur 2", lamp: [2.0, 2.65, -9.375], cd: 6, dist: 4.2,
        adopt: [2.6, 1.9, -9.35], glow: [[3.2, 0.84, -9.17]],
        fix: ["disc", 2.0, 2.97, -9.375, 0],
        sw: [0.44, 1.2, -8.65, -HALF] },
      { key: "dapur", label: "Dapur", lamp: [1.1, 2.35, -12.5], cd: 7, dist: 4.8,
        adopt: [1.1, 2.35, -12.5], glow: [[1.1, 2.47, -12.5]],
        sw: [-1.54, 1.2, -11.42, HALF] },
      { key: "kamar-mandi", label: "Kamar Mandi", lamp: [-2.5, 2.4, -12.6], cd: 6, dist: 3.8,
        adopt: [-2.5, 2.4, -12.6], glow: [[-2.5, 2.6, -13.9]],
        sw: [-1.54, 1.2, -11.65, HALF] }
    ]
  };

  function near(o, p) {
    return Math.abs(o.position.x - p[0]) < 0.03 &&
           Math.abs(o.position.y - p[1]) < 0.03 &&
           Math.abs(o.position.z - p[2]) < 0.03;
  }

  function setupLightingAndSwitches(group, config) {
    config = config || {};
    var T = config.THREE || window.THREE;
    var list = PRESETS[config.preset];
    if (!T || !group || !list) {
      console.warn("setupLightingAndSwitches: THREE, group, atau preset tidak valid");
      return null;
    }
    if (group.userData.lighting) return group.userData.lighting;

    var modern = parseInt(T.REVISION, 10) >= 155;
    var sceneId = config.id || config.preset;
    var startOn = config.initialState !== false;
    var ambient = config.ambient == null ? 0.6 : config.ambient;
    var original = group.children.slice();  // snapshot sebelum menambah apa pun

    original.forEach(function (o) {
      if (o.isHemisphereLight) o.intensity *= ambient;
    });

    function std(color, extra) {
      var p = { color: color, roughness: 0.5, metalness: 0.02 };
      for (var k in extra) p[k] = extra[k];
      return new T.MeshStandardMaterial(p);
    }
    var frameM = std(0xcfc8b8), bezelM = std(0x8f897e), rockerM = std(0xfaf9f5, { roughness: 0.3 }),
        baseM = std(0x6c655a, { metalness: 0.4 });

    function part(parent, w, h, d, m, x, y, z) {
      var o = new T.Mesh(new T.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    }

    function buildRoom(r) {
      var warm = r.key === "kamar-mandi" ? 0xeaf6ff : 0xffdcae;
      var glows = [];
      var offColor = new T.Color(0x8b877e);

      function addGlow(mesh) {
        var m = mesh.material.clone();  // material asli dipakai bersama, jadi di-clone
        mesh.material = m;
        glows.push({ m: m, on: m.color.clone() });
      }

      original.forEach(function (o) {
        if (o.isMesh && o.material.emissive && o.material.emissive.getHex() !== 0 &&
            (r.glow || []).some(function (p) { return near(o, p); })) addGlow(o);
      });

      if (r.fix) {
        var f = r.fix;
        var lampM = std(0xfff4dc, { emissive: warm, emissiveIntensity: 1 });
        var lampMesh;
        if (f[0] === "disc") {
          lampMesh = new T.Mesh(new T.CylinderGeometry(0.2, 0.24, 0.06, 20), lampM);
          lampMesh.position.set(f[1], f[2], f[3]);
          lampMesh.rotation.x = f[4];
          group.add(lampMesh);
        } else {
          part(group, 0.14, 0.3, 0.03, baseM, f[1], f[2], f[3] + 0.015);
          lampMesh = part(group, 0.16, 0.2, 0.09, lampM, f[1], f[2], f[3] + 0.075);
        }
        addGlow(lampMesh);
      }

      var light = r.adopt && original.filter(function (o) {
        return o.isPointLight && near(o, r.adopt);
      })[0];
      if (!light) {
        light = new T.PointLight(warm, 1, r.dist);
        group.add(light);
      }
      light.position.set(r.lamp[0], r.lamp[1], r.lamp[2]);
      light.distance = r.dist;
      light.decay = modern ? 2 : 1;
      var full = modern ? r.cd : r.cd * 0.1;

      // ---- saklar: hitbox transparan sebagai root agar mudah di-tap ----
      var s = r.sw;
      var hitGeo = new T.BoxGeometry(0.16, 0.22, 0.05);
      hitGeo.translate(0, 0, 0.025);
      var hit = new T.Mesh(hitGeo, std(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
      hit.name = "saklar-" + r.key;
      hit.position.set(s[0], s[1], s[2]);
      hit.rotation.y = s[3];
      group.add(hit);

      part(hit, 0.09, 0.13, 0.012, frameM, 0, 0, 0.006);
      part(hit, 0.062, 0.094, 0.006, bezelM, 0, 0, 0.014);
      var rocker = new T.Group();
      rocker.position.set(0, 0, 0.024);
      hit.add(rocker);
      part(rocker, 0.046, 0.078, 0.012, rockerM, 0, 0, 0);
      var ledM = std(0x6a5a3a, { emissive: 0xffa21f, emissiveIntensity: 0 });
      part(hit, 0.008, 0.008, 0.004, ledM, 0, -0.056, 0.014);  // menyala saat OFF

      var target = startOn, v = startOn ? 1 : 0, ticked = false;

      function paint() {
        light.intensity = full * v;  // intensity, bukan visible: hindari recompile shader
        glows.forEach(function (g) {
          g.m.emissiveIntensity = 1.1 * v;
          g.m.color.copy(offColor).lerp(g.on, v);
        });
        rocker.rotation.x = 0.22 - 0.44 * v;
        ledM.emissiveIntensity = 1 - v;
      }
      function step(dt) {
        ticked = true;
        var goal = target ? 1 : 0;
        if (v === goal) return;
        v += (goal - v) * (1 - Math.exp(-Math.min(dt || 0.016, 0.1) * 18));
        if (Math.abs(goal - v) < 0.01) v = goal;
        paint();
      }
      function set(on) {
        target = !!on;
        if (!ticked) { v = target ? 1 : 0; paint(); }  // tanpa loop update: langsung
      }
      paint();

      var IX = window.Vault3D && window.Vault3D.Interact;
      if (IX && IX.register) {
        IX.register(hit, {
          id: sceneId + ":saklar-" + r.key,
          label: "Saklar " + r.label,
          group: "lampu",
          initialState: startOn,
          onToggle: function (state) { set(typeof state === "boolean" ? state : !target); },
          onUpdate: function (dt, state) {
            if (typeof state === "boolean") target = state;
            step(dt);
          }
        });
      }

      return { set: set, step: step, isOn: function () { return target; }, light: light, mesh: hit };
    }

    var rooms = {};
    list.forEach(function (r) { rooms[r.key] = buildRoom(r); });

    var api = {
      rooms: rooms,
      // sinkron dengan Vault3D.Interact bila engine aktif
      toggle: function (key) {
        var r = rooms[key];
        if (!r) return;
        var next = !r.isOn();
        var IX = window.Vault3D && window.Vault3D.Interact;
        if (IX && IX.setState && IX.get && IX.get(sceneId + ":saklar-" + key)) {
          IX.setState(sceneId + ":saklar-" + key, next);
        } else {
          r.set(next);
        }
      },
      update: function (dt) { for (var k in rooms) rooms[k].step(dt); }
    };
    group.userData.lighting = api;
    return api;
  }

  V3D.setupLightingAndSwitches = setupLightingAndSwitches;
})();
