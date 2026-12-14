/* bathroom-water-physics.js — keran, pengisian bak, drain, dan overflow.
 * Muat SETELAH scene-kosambi-banjar.js & scene-palem-kondang.js. Satuan: meter, detik.
 * API: setupBathroomWaterPhysics(sceneGroup, { THREE, preset: "kosambi" | "palem" })
 */
(function () {
  "use strict";
  var V3D = (window.Vault3D = window.Vault3D || {});

  // Koordinat diambil dari geometri bak & kamar mandi di file scene asli.
  var PRESETS = {
    kosambi: { // dipakai rumah-kosambi & rumah-banjar-ciamis
      inner: { x0: 2.095, x1: 2.868, z0: -11.408, z1: -10.592 },
      outer: { x0: 2.095, x1: 2.95, z0: -11.408, z1: -10.51 },
      room:  { x0: 2.09, x1: 4.41, z0: -11.41, z1: -8.67, floor: 0.013 },
      bottom: 0.1, rim: 0.75,
      handle: [2.45, 1.035, -11.32], mouth: [2.45, 0.93, -11.255], addNozzle: true,
      lever: [2.7, 0.2, -10.49],
      oldWater: [2.49, 0.64, -10.98]
    },
    palem: {
      inner: { x0: -3.335, x1: -2.705, z0: -13.825, z1: -13.215 },
      outer: { x0: -3.42, x1: -2.615, z0: -13.915, z1: -13.125 },
      room:  { x0: -3.42, x1: -1.66, z0: -13.92, z1: -11.08, floor: 0.012 },
      bottom: 0.022, rim: 0.755,
      handle: [-3.3, 1.085, -13.5], mouth: [-3.18, 0.955, -13.5], addNozzle: false,
      lever: [-2.85, 0.2, -13.105],
      oldWater: [-3.02, 0.62, -13.52]
    }
  };

  var PUDDLE_VS = [
    "varying vec3 vP; varying vec3 vW;",
    "void main(){",
    "  vP = position;",
    "  vec4 w = modelMatrix * vec4(position, 1.0);",
    "  vW = w.xyz;",
    "  gl_Position = projectionMatrix * viewMatrix * w;",
    "}"
  ].join("\n");

  var PUDDLE_FS = [
    "uniform float uR, uTime, uAlpha, uFlow;",
    "uniform vec4 uTub;", // x0, z0, x1, z1
    "varying vec3 vP; varying vec3 vW;",
    "void main(){",
    "  vec2 p = vP.xz;",
    "  vec2 q = max(max(uTub.xy - p, p - uTub.zw), 0.0);",
    "  float d = length(q);",
    "  if (d <= 0.0) discard;", // tidak menggambar di dalam tapak bak
    "  float n = sin(p.x*13.0 + p.y*7.0) + sin(p.y*17.0 - p.x*5.0);",
    "  float edge = d + n * 0.03;",
    "  float mask = 1.0 - smoothstep(uR - 0.04, uR, edge);",
    "  if (mask <= 0.001) discard;",
    "  float wave = cos(d*70.0 - uTime*9.0) * uFlow * exp(-d*3.0);",
    "  vec3 N = normalize(vec3(wave*0.12 + sin(p.x*31.0 + uTime*1.7)*0.025, 1.0,",
    "                          wave*0.12 + sin(p.y*27.0 - uTime*1.3)*0.025));",
    "  vec3 V = normalize(cameraPosition - vW);",
    "  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);",
    "  vec3 L = normalize(vec3(0.3, 0.8, 0.5));",
    "  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 60.0);",
    "  float lip = smoothstep(uR - 0.09, uR - 0.03, edge);",
    "  vec3 col = mix(vec3(0.24, 0.48, 0.56), vec3(0.88, 0.95, 1.0), clamp(fres + lip*0.45, 0.0, 1.0));",
    "  float a = (0.34 + 0.45*fres + 0.2*lip) * mask * uAlpha;",
    "  gl_FragColor = vec4(col + spec, clamp(a + spec*mask*uAlpha, 0.0, 0.9));",
    "}"
  ].join("\n");

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function setupBathroomWaterPhysics(scene, config) {
    config = config || {};
    var THREE = config.THREE || window.THREE;
    if (!THREE || !scene) return null;
    if (scene.userData.bathWater) return scene.userData.bathWater; // cegah pasang ganda

    var c = Object.assign(
      { fillSeconds: 20, drainSeconds: 8, spreadSeconds: 30, drySeconds: 45, initialFill: 0 },
      PRESETS[config.preset || "kosambi"], config
    );
    var PI = Math.PI;
    var inner = c.inner, outer = c.outer, room = c.room;
    var iw = inner.x1 - inner.x0, id = inner.z1 - inner.z0;
    var icx = (inner.x0 + inner.x1) / 2, icz = (inner.z0 + inner.z1) / 2;
    var maxDepth = c.rim - c.bottom - 0.006;

    var root = new THREE.Group();
    root.name = "bathroom-water";
    scene.add(root);

    // Sembunyikan air statis bawaan scene (tidak dihapus).
    var hidden = [];
    scene.traverse(function (o) {
      var p = c.oldWater;
      if (o.isMesh && o.material && o.material.transparent &&
          Math.abs(o.position.x - p[0]) < 0.01 && Math.abs(o.position.y - p[1]) < 0.01 &&
          Math.abs(o.position.z - p[2]) < 0.01) {
        o.visible = false;
        hidden.push(o);
      }
    });

    /* ---------- helper ---------- */
    function std(color, extra) {
      return new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.3, metalness: 0.05 }, extra || {}));
    }
    function wet(color, opacity, extra) {
      return std(color, Object.assign({ transparent: true, opacity: opacity, depthWrite: false, roughness: 0.06 }, extra || {}));
    }
    function add(geo, m, x, y, z, parent) {
      var o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      (parent || root).add(o);
      return o;
    }
    function streakTexture(rx, ry) {
      if (typeof document === "undefined") return null;
      var cv = document.createElement("canvas");
      cv.width = 64; cv.height = 256;
      var g = cv.getContext("2d");
      g.fillStyle = "rgba(150,210,235,0.6)";
      g.fillRect(0, 0, 64, 256);
      for (var i = 0; i < 46; i++) {
        var x = (i * 29) % 64, y = (i * 97) % 256, h = 18 + (i * 13) % 50;
        g.fillStyle = "rgba(255,255,255," + (0.35 + (i % 5) * 0.13) + ")";
        g.fillRect(x, y, 2 + (i % 3), h);
        g.fillRect(x, y - 256, 2 + (i % 3), h);
      }
      var t = new THREE.CanvasTexture(cv);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      return t;
    }
    function hitBox(w, h, d, pos, name) {
      var m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
      var o = add(new THREE.BoxGeometry(w, h, d), m, pos[0], pos[1], pos[2]);
      o.name = name;
      return o;
    }

    var steel = std(0xc7ccd1, { metalness: 0.8, roughness: 0.25 });
    var red = std(0xd63c3c, { roughness: 0.35 });
    var dark = std(0x25282b, { metalness: 0.5, roughness: 0.4 });
    var yellow = std(0xf2b632, { roughness: 0.35 });

    /* ---------- keran ---------- */
    var tapHit = hitBox(0.22, 0.18, 0.22, c.handle, "keran-bak");
    var valve = new THREE.Group();
    tapHit.add(valve);
    add(new THREE.CylinderGeometry(0.018, 0.022, 0.05, 14), steel, 0, -0.015, 0, valve);
    add(new THREE.BoxGeometry(0.13, 0.022, 0.028), red, 0.035, 0.022, 0, valve);
    add(new THREE.SphereGeometry(0.022, 12, 8), red, 0.1, 0.022, 0, valve);
    if (c.addNozzle) {
      add(new THREE.CylinderGeometry(0.019, 0.019, c.handle[1] - 0.035 - c.mouth[1], 14), steel,
        c.mouth[0], (c.handle[1] - 0.035 + c.mouth[1]) / 2, c.mouth[2]);
    }

    /* ---------- drain: saringan di dasar + tuas di sisi luar ---------- */
    var holeX = icx + iw * 0.15, holeZ = icz + id * 0.15;
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.008, 20), dark, holeX, c.bottom + 0.004, holeZ);
    [0, PI / 2].forEach(function (a) {
      add(new THREE.BoxGeometry(0.09, 0.006, 0.012), steel, holeX, c.bottom + 0.01, holeZ).rotation.y = a;
    });
    var drainHit = hitBox(0.2, 0.2, 0.08, c.lever, "drain-bak");
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.016, 18), steel, 0, 0, -0.012, drainHit).rotation.x = PI / 2;
    var lever = new THREE.Group();
    drainHit.add(lever);
    add(new THREE.BoxGeometry(0.022, 0.11, 0.022), yellow, 0, -0.045, 0.008, lever);
    add(new THREE.SphereGeometry(0.022, 12, 8), yellow, 0, -0.1, 0.008, lever);

    /* ---------- air di dalam bak ---------- */
    var bodyGeo = new THREE.BoxGeometry(iw, 1, id);
    bodyGeo.translate(0, 0.5, 0);
    var body = add(bodyGeo, wet(0x3fa9c9, 0.4), icx, c.bottom, icz);
    var surfGeo = new THREE.PlaneGeometry(iw, id, 24, 24);
    surfGeo.rotateX(-PI / 2);
    var surface = add(surfGeo, wet(0x79d3ea, 0.62, { metalness: 0.15 }), icx, c.bottom, icz);
    body.renderOrder = 1; surface.renderOrder = 2;

    /* ---------- pancuran + riak ---------- */
    var streamTex = streakTexture(1, 2);
    var streamGeo = new THREE.CylinderGeometry(0.015, 0.012, 1, 12, 24, true);
    streamGeo.translate(0, -0.5, 0); // pangkal di mulut keran
    var streamBase = Float32Array.from(streamGeo.attributes.position.array);
    var stream = add(streamGeo, wet(streamTex ? 0xffffff : 0xbfe8f7, 0.82,
      { map: streamTex, emissive: 0x2c5566, side: THREE.DoubleSide }), c.mouth[0], c.mouth[1], c.mouth[2]);
    stream.renderOrder = 3;

    var ringMax = Math.max(0.05, Math.min(
      c.mouth[0] - inner.x0, inner.x1 - c.mouth[0],
      c.mouth[2] - inner.z0, inner.z1 - c.mouth[2]) - 0.006);
    var rings = [0, 1, 2].map(function () {
      var g = new THREE.RingGeometry(0.82, 1, 36);
      g.rotateX(-PI / 2);
      var o = add(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }),
        c.mouth[0], c.bottom, c.mouth[2]);
      o.renderOrder = 4;
      return o;
    });

    /* ---------- overflow: film di bibir + tirai air ---------- */
    var sheetTex = streakTexture(5, 1);
    var sheetMat = wet(sheetTex ? 0xffffff : 0x9fdcef, 0, { map: sheetTex, emissive: 0x1d3c49, side: THREE.DoubleSide });
    var fall = c.rim - room.floor;
    var ow = outer.x1 - outer.x0, od = outer.z1 - outer.z0;
    var sheets = new THREE.Group();
    root.add(sheets);
    add(new THREE.PlaneGeometry(ow, fall), sheetMat,
      (outer.x0 + outer.x1) / 2, room.floor + fall / 2, outer.z1 + 0.005, sheets);
    add(new THREE.PlaneGeometry(od, fall), sheetMat,
      outer.x1 + 0.005, room.floor + fall / 2, (outer.z0 + outer.z1) / 2, sheets).rotation.y = PI / 2;
    add(new THREE.BoxGeometry(ow, 0.01, outer.z1 - inner.z1), sheetMat,
      (outer.x0 + outer.x1) / 2, c.rim + 0.006, (inner.z1 + outer.z1) / 2, sheets);
    add(new THREE.BoxGeometry(outer.x1 - inner.x1, 0.01, inner.z1 - outer.z0), sheetMat,
      (inner.x1 + outer.x1) / 2, c.rim + 0.006, (outer.z0 + inner.z1) / 2, sheets);

    /* ---------- genangan lantai (dibatasi ukuran dinding dalam) ---------- */
    var floorGeo = new THREE.PlaneGeometry(room.x1 - room.x0, room.z1 - room.z0);
    floorGeo.rotateX(-PI / 2);
    floorGeo.translate((room.x0 + room.x1) / 2, room.floor + 0.004, (room.z0 + room.z1) / 2);
    var maxR = 0;
    [room.x0, room.x1].forEach(function (x) {
      [room.z0, room.z1].forEach(function (z) {
        var dx = Math.max(outer.x0 - x, x - outer.x1, 0), dz = Math.max(outer.z0 - z, z - outer.z1, 0);
        maxR = Math.max(maxR, Math.sqrt(dx * dx + dz * dz));
      });
    });
    var U = {
      uR: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: 0 }, uFlow: { value: 0 },
      uTub: { value: new THREE.Vector4(outer.x0, outer.z0, outer.x1, outer.z1) }
    };
    var puddle = add(floorGeo, new THREE.ShaderMaterial({
      uniforms: U, vertexShader: PUDDLE_VS, fragmentShader: PUDDLE_FS, transparent: true, depthWrite: false
    }), 0, 0, 0);

    /* ---------- simulasi ---------- */
    var baseId = c.id || c.preset || "bak";
    var tapId = baseId + "-keran", drainId = baseId + "-drain";
    var on = false, draining = false, registered = false;
    var fill = clamp01(c.initialFill), spill = 0, flow = 0, over = 0, drainAmt = 0, time = 0;

    function syncInteract(id, val) {
      var IX = window.Vault3D && window.Vault3D.Interact;
      if (IX && IX.setState && IX.get && IX.get(id)) IX.setState(id, val, true);
    }

    function level() { return c.bottom + fill * maxDepth; }

    function render(dt) {
      var ease = 1 - Math.exp(-dt * 9);
      valve.rotation.y += ((on ? -PI / 2 : 0) - valve.rotation.y) * ease;
      lever.rotation.z += ((draining ? PI / 2 : 0) - lever.rotation.z) * ease;

      var y = level(), i, x, z, r, h;
      var hasWater = fill > 0.002;
      body.visible = surface.visible = hasWater;
      if (hasWater) {
        body.scale.y = Math.max(0.001, y - c.bottom - 0.008);
        surface.position.y = y;
        var sp = surfGeo.attributes.position;
        var amp = 0.0012 + 0.0015 * flow;
        for (i = 0; i < sp.count; i++) {
          x = sp.getX(i); z = sp.getZ(i);
          h = amp * (Math.sin(x * 28 + time * 3) + Math.sin(z * 33 - time * 2.4)) * 0.5;
          r = Math.hypot(x + icx - c.mouth[0], z + icz - c.mouth[2]);
          h += flow * 0.007 * Math.sin(r * 95 - time * 18) * Math.exp(-r * 11);
          r = Math.hypot(x + icx - holeX, z + icz - holeZ);
          h -= drainAmt * 0.035 * Math.exp(-r * r / 0.004);
          sp.setY(i, Math.max(h, c.bottom - y + 0.003));
        }
        sp.needsUpdate = true;
        surfGeo.computeVertexNormals();
      }

      var len = Math.max(0.01, c.mouth[1] - y);
      stream.visible = flow > 0.01;
      if (stream.visible) {
        stream.scale.set(flow, len, flow);
        var p = streamGeo.attributes.position;
        for (i = 0; i < p.count; i++) {
          var by = streamBase[i * 3 + 1];
          var k = 1 + 0.2 * Math.sin(by * len * 90 + time * 26);
          p.setX(i, streamBase[i * 3] * k);
          p.setZ(i, streamBase[i * 3 + 2] * k);
        }
        p.needsUpdate = true;
        if (streamTex) streamTex.offset.y = (time * 3.2) % 1;
      }

      rings.forEach(function (o, n) {
        var ph = (time * 1.6 + n / 3) % 1;
        var s = 0.018 + ph * (ringMax - 0.018);
        o.visible = flow > 0.05;
        o.position.y = y + 0.009;
        o.scale.set(s, 1, s);
        o.material.opacity = (1 - ph) * 0.75 * flow;
      });

      sheets.visible = over > 0.01;
      sheetMat.opacity = 0.62 * over;
      if (sheetTex) sheetTex.offset.y = (time * 1.8) % 1;

      puddle.visible = spill > 0.001;
      U.uR.value = Math.sqrt(spill) * (maxR + 0.14);
      U.uAlpha.value = clamp01(spill * 8); // memudar di akhir pengeringan
      U.uTime.value = time;
      U.uFlow.value = over;
    }

    function step(dt) {
      dt = Math.min(Math.max(dt || 0, 0), 0.1); // hindari lompatan setelah tab tidak aktif
      time += dt;
      var ease = 1 - Math.exp(-dt * 10);
      flow += ((on ? 1 : 0) - flow) * ease;
      if (!on && flow < 0.01) flow = 0;

      if (draining) {
        fill = Math.max(0, fill - dt / c.drainSeconds);
        if (fill === 0) {
          draining = false;
          syncInteract(drainId, false);
        }
      } else if (on) {
        fill = Math.min(1, fill + flow * dt / c.fillSeconds);
      }
      var full = on && !draining && fill >= 1;
      spill = clamp01(spill + (full ? dt / c.spreadSeconds : -dt / c.drySeconds));
      over += ((full ? 1 : 0) - over) * (1 - Math.exp(-dt * 3));
      drainAmt += ((draining ? 1 : 0) - drainAmt) * ease;
      render(dt);
    }

    function setTap(state) {
      on = typeof state === "boolean" ? state : !on;
      if (on && draining) {
        draining = false; // membuka keran menutup sumbat
        syncInteract(drainId, false);
      }
      syncInteract(tapId, on);
      return on;
    }
    function toggleDrain() {
      draining = !draining && fill > 0;
      syncInteract(drainId, draining);
      return draining;
    }

    var api = {
      setTap: setTap,
      toggleTap: function () { return setTap(); },
      toggleDrain: toggleDrain,
      // Hanya untuk uji tanpa Vault3D.Interact; jika terdaftar, registry yang memanggil step.
      update: function (dt) { if (!registered) step(dt); },
      get state() { return { tapOn: on, draining: draining, fillLevel: fill, puddle: spill }; },
      dispose: function () {
        hidden.forEach(function (o) { o.visible = true; });
        root.traverse(function (o) {
          if (!o.isMesh) return;
          o.geometry.dispose();
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        });
        scene.remove(root);
        delete scene.userData.bathWater;
      }
    };

    if (window.Vault3D && window.Vault3D.Interact) {
      window.Vault3D.Interact.register(tapHit, {
        id: tapId, label: "Keran Bak Mandi", group: "kamar-mandi", initialState: false,
        onToggle: setTap,
        onUpdate: function (dt) { step(dt); } // satu-satunya penggerak simulasi
      });
      window.Vault3D.Interact.register(drainHit, {
        id: drainId, label: "Kuras Air Bak", group: "kamar-mandi", initialState: false,
        onToggle: toggleDrain
      });
      registered = true;
    }

    render(0);
    scene.userData.bathWater = api;
    return api;
  }

  V3D.setupBathroomWaterPhysics = window.setupBathroomWaterPhysics = setupBathroomWaterPhysics;

  /* ---------- pasang otomatis ke builder yang sudah ada ---------- */
  var SCENES = { "rumah-kosambi": "kosambi", "rumah-banjar-ciamis": "kosambi", "palem-kondang-asri": "palem" };
  V3D.SceneBuilders = V3D.SceneBuilders || {};
  Object.keys(SCENES).forEach(function (key) {
    var original = V3D.SceneBuilders[key];
    if (!original || original.__bathWater) return;
    var wrapped = function (arg) {
      var out = original.apply(this, arguments);
      var T = (arg && arg.Vector3 ? arg : arg && arg.THREE) || window.THREE;
      if (out && out.group) {
        try {
          out.waterPhysics = setupBathroomWaterPhysics(out.group, { THREE: T, preset: SCENES[key], id: key });
        } catch (e) {
          console.warn("bathroom-water-physics:", e);
        }
      }
      return out;
    };
    wrapped.__bathWater = true;
    V3D.SceneBuilders[key] = wrapped;
  });
})();
