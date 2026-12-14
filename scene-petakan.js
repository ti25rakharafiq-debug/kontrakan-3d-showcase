/*
 * scene-petakan.js : 4-door row house (kontrakan petakan 4 pintu)
 * Builders: petakan-tuparev, petakan-kosambi
 * Input   : builder(2) or builder({ selectedDoorNumber: 2, THREE, addLights })
 * Output  : { group, waypoints, doorsToAnimate }
 * Axes    : metres, facade at z = 0, street at +z, interior toward -z
 */
(function () {
  "use strict";

  window.Vault3D = window.Vault3D || {};
  window.Vault3D.SceneBuilders = window.Vault3D.SceneBuilders || {};

  var UNIT_W = 3;
  var DOOR_DX = -0.65;
  var WIN_DX = 0.6;

  function roofY(z) { return 3.02 - 0.16 * z; }

  function readArgs(args) {
    var out = { THREE: window.THREE, door: 1, addLights: true };
    function setDoor(v) {
      var m = String(v).match(/\d+/);
      if (m && +m[0] >= 1 && +m[0] <= 4) out.door = +m[0];
    }
    if (window.Vault3D.selectedDoorNumber != null) setDoor(window.Vault3D.selectedDoorNumber);
    Array.prototype.forEach.call(args, function (a) {
      if (a == null) return;
      if (typeof a === "number" || typeof a === "string") { setDoor(a); return; }
      if (a.BoxGeometry && a.Group) { out.THREE = a; return; }
      if (a.THREE) out.THREE = a.THREE;
      if (a.selectedDoorNumber != null) setDoor(a.selectedDoorNumber);
      if (a.addLights === false) out.addLights = false;
    });
    return out;
  }

  function build(config, opts) {
    var THREE = opts.THREE;
    if (!THREE) throw new Error("scene-petakan.js: THREE is not available");

    var group = new THREE.Group();
    group.name = config.key;
    var doorsToAnimate = [];
    var cache = {};
    var selected = opts.door;
    var unitCenters = [-4.5, -1.5, 1.5, 4.5];
    var cx = unitCenters[selected - 1];
    var seed = 7;

    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    /* ---------- materials and textures ---------- */
    function mat(color, extra) {
      var key = color + "|" + JSON.stringify(extra || {});
      if (!cache[key]) {
        var p = { color: color, roughness: 0.85, metalness: 0 };
        for (var k in extra) p[k] = extra[k];
        cache[key] = new THREE.MeshStandardMaterial(p);
      }
      return cache[key];
    }

    function canvasTexture(w, h, draw) {
      if (typeof document === "undefined") return null;
      var c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      var g = c.getContext("2d");
      if (!g) return null;
      draw(g, w, h);
      var t = new THREE.CanvasTexture(c);
      if (THREE.SRGBColorSpace && "colorSpace" in t) t.colorSpace = THREE.SRGBColorSpace;
      else if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
      return t;
    }

    function tileMat(base, grout, w, h, size) {
      var t = canvasTexture(256, 256, function (g) {
        g.fillStyle = base;
        g.fillRect(0, 0, 256, 256);
        for (var i = 0; i < 260; i++) {
          g.fillStyle = "rgba(90,80,70," + (rand() * 0.07) + ")";
          g.fillRect(rand() * 256, rand() * 256, 3, 3);
        }
        g.strokeStyle = grout;
        g.lineWidth = 4;
        for (var p = 0; p <= 256; p += 128) {
          g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
          g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
        }
      });
      if (!t) return mat(base);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(w / (size * 2), h / (size * 2));
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, side: THREE.DoubleSide });
    }

    var M = {
      wall: mat(config.wallColor),
      inner: mat("#e9e2d0"),
      plinth: mat("#9b968a"),
      wood: mat("#4a2e1c", { roughness: 0.6 }),
      woodLight: mat("#8a623d", { roughness: 0.7 }),
      frame: mat("#2b1d14", { roughness: 0.6 }),
      iron: mat("#26282a", { roughness: 0.45, metalness: 0.6 }),
      glass: mat("#a9cbd6", { transparent: true, opacity: 0.28, roughness: 0.08, depthWrite: false }),
      concrete: mat("#8e8c86", { roughness: 0.95 }),
      plaster: mat("#a7a398", { roughness: 1 }),
      steel: mat("#c3c8cc", { roughness: 0.3, metalness: 0.75 }),
      white: mat("#f4f4ef", { roughness: 0.35 }),
      blue: mat("#2f6fb0", { roughness: 0.5 }),
      red: mat("#a8402f"),
      green: mat("#3f7d46"),
      fabric: mat("#476a78", { roughness: 1 })
    };

    /* ---------- geometry helpers ---------- */
    function add(mesh, x, y, z, parent) {
      mesh.position.set(x, y, z);
      (parent || group).add(mesh);
      return mesh;
    }
    function box(w, h, d, m, x, y, z, parent) {
      return add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z, parent);
    }
    function cyl(rt, rb, h, m, x, y, z, parent, seg) {
      return add(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 16), m), x, y, z, parent);
    }
    function plane(w, h, m, x, y, z, parent) {
      return add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), m), x, y, z, parent);
    }
    function floorPlane(w, d, m, x, y, z) {
      var p = plane(w, d, m, x, y, z);
      p.rotation.x = -Math.PI / 2;
      return p;
    }
    function beam(a, b, t, m) {
      var from = new THREE.Vector3(a[0], a[1], a[2]);
      var dir = new THREE.Vector3(b[0], b[1], b[2]).sub(from);
      var mesh = box(t, dir.length(), t, m, 0, 0, 0);
      mesh.position.copy(from).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      return mesh;
    }

    /* Wall in the XY plane with rectangular openings */
    function wall(x0, x1, height, z, thick, m, holes) {
      var xs = [x0, x1];
      holes.forEach(function (o) { xs.push(o.x0, o.x1); });
      xs.sort(function (a, b) { return a - b; });
      for (var i = 0; i < xs.length - 1; i++) {
        var a = Math.max(xs[i], x0), b = Math.min(xs[i + 1], x1);
        if (b - a < 0.001) continue;
        var mid = (a + b) / 2;
        var cuts = holes.filter(function (o) { return mid > o.x0 && mid < o.x1; })
          .sort(function (p, q) { return p.y0 - q.y0; });
        var y = 0;
        cuts.forEach(function (o) {
          if (o.y0 - y > 0.001) box(b - a, o.y0 - y, thick, m, mid, (y + o.y0) / 2, z);
          y = Math.max(y, o.y1);
        });
        if (height - y > 0.001) box(b - a, height - y, thick, m, mid, (y + height) / 2, z);
      }
    }
    function hole(x, w, y0, y1) { return { x0: x - w / 2, x1: x + w / 2, y0: y0, y1: y1 }; }

    function frameRect(x, y0, y1, w, z, depth) {
      var t = 0.06, h = y1 - y0;
      box(t, h, depth, M.frame, x - w / 2 + t / 2, y0 + h / 2, z);
      box(t, h, depth, M.frame, x + w / 2 - t / 2, y0 + h / 2, z);
      box(w, t, depth, M.frame, x, y1 - t / 2, z);
      if (y0 > 0.2) box(w, t, depth, M.frame, x, y0 + t / 2, z);
    }

    function curtain(x, z, w, yTop, h, color) {
      var geo = new THREE.PlaneGeometry(w, h, 16, 1);
      var p = geo.attributes.position;
      for (var i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / w) * Math.PI * 7) * 0.025);
      geo.computeVertexNormals();
      add(new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide, roughness: 1 })), x, yTop - h / 2, z);
    }

    function hingedDoor(name, hingeX, z, w, h, m, angle, start, end) {
      var pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.set(hingeX, 0.12, z);
      group.add(pivot);
      box(w, h, 0.045, m, w / 2, h / 2, 0, pivot);
      [0.27, 0.72].forEach(function (f) {
        box(w * 0.66, h * 0.34, 0.012, M.frame, w / 2, h * f, 0.028, pivot);
        box(w * 0.56, h * 0.29, 0.012, m, w / 2, h * f, 0.038, pivot);
      });
      [0.06, -0.06].forEach(function (dz) {
        add(new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), M.steel), w - 0.09, 0.98, dz, pivot);
      });
      return pivot;
    }

    /* start and end are scroll percentages (0..100), same scale as the waypoints */
    function registerDoor(pivot, angle, start, end) {
      pivot.userData = {
        openAngle: angle, startProgress: start, endProgress: end,
        startPct: start, endPct: end, triggerPct: end, range: [start, end]
      };
      doorsToAnimate.push({
        mesh: pivot, door: pivot, pivot: pivot, object: pivot, axis: "y",
        openAngle: angle, angle: angle, targetRotationY: angle,
        start: start, end: end, startProgress: start, endProgress: end,
        openAt: end, triggerProgress: end, range: [start, end],
        startPct: start, endPct: end, triggerPct: end
      });
    }

    /* ---------- ground, alley, front strip ---------- */
    box(24, 0.1, 26, mat("#6f6656", { roughness: 1 }), 0, -0.08, 1);
    box(20, 0.04, 5.2, M.concrete, 0, -0.01, 5.7);
    box(20, 0.03, 0.22, mat("#4e4c48"), 0, 0.012, 3.15);
    for (var s = -9; s <= 9; s += 2.2) box(0.02, 0.005, 5.2, mat("#6b6963"), s, 0.012, 5.7);
    box(12.6, 0.03, 1.55, mat("#8a806b", { roughness: 1 }), 0, 0, 2.15);
    box(1.5, 0.035, 1.55, M.concrete, -5.35, 0.015, 2.15);
    var pebbleGeo = new THREE.DodecahedronGeometry(0.035, 0);
    var tuftGeo = new THREE.ConeGeometry(0.05, 0.16, 5);
    for (var g = 0; g < 190; g++) {
      var gx = -4.4 + rand() * 10.6, gz = 1.5 + rand() * 1.25;
      if (g % 3 === 0) add(new THREE.Mesh(tuftGeo, mat(g % 2 ? "#5f7f37" : "#738f45")), gx, 0.09, gz);
      else add(new THREE.Mesh(pebbleGeo, mat(g % 2 ? "#a49c8c" : "#6e675b")), gx, 0.03, gz);
    }

    /* low unpainted cement wall, entrance gap on the left */
    box(10.9, 0.68, 0.14, M.plaster, 0.85, 0.34, 2.9);
    box(10.94, 0.06, 0.19, M.concrete, 0.85, 0.71, 2.9);
    box(0.16, 0.85, 0.18, M.plaster, -6.3, 0.425, 2.9);
    box(0.16, 0.85, 0.18, M.plaster, -4.56, 0.425, 2.9);

    /* small picket gate, standing open toward the street */
    var gate = new THREE.Group();
    gate.position.set(-6.2, 0, 2.92);
    gate.rotation.y = -1.45;
    group.add(gate);
    for (var b = 0; b <= 9; b++) {
      var bx = 0.04 + b * 0.15;
      box(0.025, 0.78, 0.025, M.iron, bx, 0.47, 0, gate);
      add(new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.08, 6), M.iron), bx, 0.9, 0, gate);
    }
    box(1.42, 0.035, 0.035, M.iron, 0.72, 0.2, 0, gate);
    box(1.42, 0.035, 0.035, M.iron, 0.72, 0.74, 0, gate);

    /* wooden A-frame drying rack */
    [4.3, 5.6].forEach(function (x) {
      beam([x, 0, 2.68], [x, 1.18, 2.38], 0.045, M.woodLight);
      beam([x, 0, 2.08], [x, 1.18, 2.38], 0.045, M.woodLight);
    });
    beam([4.2, 1.16, 2.38], [5.7, 1.16, 2.38], 0.04, M.woodLight);
    beam([4.25, 0.6, 2.535], [5.65, 0.6, 2.535], 0.03, M.woodLight);
    beam([4.25, 0.6, 2.225], [5.65, 0.6, 2.225], 0.03, M.woodLight);
    ["#b8473a", "#e6e1d3", "#3d5f8f"].forEach(function (c, i) {
      plane(0.34, 0.48, mat(c, { side: THREE.DoubleSide }), 4.55 + i * 0.4, 0.92, 2.41);
    });

    /* ---------- shell: slab, walls, ceiling ---------- */
    box(12, 0.12, 9, M.plinth, 0, 0.06, -4.5);
    box(12.4, 0.12, 1.45, M.concrete, 0, 0.06, 0.72);

    var gable = new THREE.Shape();
    gable.moveTo(0, 0);
    gable.lineTo(0, roofY(0) - 0.04);
    gable.lineTo(-9, roofY(-9) - 0.04);
    gable.lineTo(-9, 0);
    gable.lineTo(0, 0);
    var gableGeo = new THREE.ExtrudeGeometry(gable, { depth: 0.14, bevelEnabled: false });
    [-6, 6].forEach(function (x) {
      var side = add(new THREE.Mesh(gableGeo, M.wall), x + 0.07, 0, 0);
      side.rotation.y = -Math.PI / 2;
    });
    box(12.14, roofY(-9) - 0.04, 0.14, M.wall, 0, (roofY(-9) - 0.04) / 2, -9);
    [-3, 0, 3].forEach(function (x) { box(0.1, 2.75, 8.9, M.inner, x, 1.375, -4.5); });
    box(11.9, 0.04, 8.9, mat("#f1ede2", { side: THREE.DoubleSide }), 0, 2.77, -4.5);

    /* ---------- corrugated roof, fascia, posts ---------- */
    var zFront = 1.45, zBack = -9.25, run = zFront - zBack;
    var roofGeo = new THREE.PlaneGeometry(12.6, run * Math.sqrt(1 + 0.16 * 0.16), 560, 1);
    var rp = roofGeo.attributes.position;
    for (var i = 0; i < rp.count; i++) rp.setZ(i, Math.sin(rp.getX(i) * Math.PI * 2 / 0.18) * 0.025);
    roofGeo.rotateX(-Math.PI / 2);
    roofGeo.computeVertexNormals();
    var roof = add(new THREE.Mesh(roofGeo, mat("#8d9294", { side: THREE.DoubleSide, roughness: 0.9 })),
      0, roofY((zFront + zBack) / 2), (zFront + zBack) / 2);
    roof.rotation.x = Math.atan(0.16);
    box(12.64, 0.16, 0.06, M.wood, 0, roofY(zFront) - 0.07, zFront);
    [-6, -3, 0, 3, 6].forEach(function (x) {
      box(0.09, roofY(1.3) - 0.17, 0.09, M.wood, x, (roofY(1.3) - 0.17) / 2 + 0.12, 1.3);
      beam([x, roofY(1.42) - 0.09, 1.42], [x, roofY(0) - 0.09, 0], 0.08, M.wood);
    });

    /* ---------- facade: four bays ---------- */
    var dirt = canvasTexture(256, 64, function (ctx) {
      for (var k = 0; k < 520; k++) {
        var y = 64 - Math.pow(rand(), 2.2) * 62;
        ctx.fillStyle = "rgba(100,82,60," + (0.04 + rand() * 0.13) + ")";
        ctx.beginPath();
        ctx.arc(rand() * 256, y, 1 + rand() * 5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    var dirtMat = dirt ? new THREE.MeshStandardMaterial({ map: dirt, transparent: true, depthWrite: false }) : null;

    unitCenters.forEach(function (u, index) {
      var n = index + 1;
      var dx = u + DOOR_DX, wx = u + WIN_DX;

      wall(u - UNIT_W / 2, u + UNIT_W / 2, roofY(0) - 0.04, 0, 0.14, M.wall, [
        hole(dx, 0.9, 0, 2.1), hole(dx, 0.9, 2.15, 2.38),
        hole(wx, 1.2, 0.95, 2.1), hole(wx, 1.2, 2.15, 2.38)
      ]);
      if (dirtMat) {
        plane(0.4, 0.52, dirtMat, u - 1.3, 0.38, 0.073);
        plane(1.7, 0.52, dirtMat, u + 0.65, 0.38, 0.073);
      }

      frameRect(dx, 0.12, 2.1, 0.94, 0.02, 0.17);
      var door = hingedDoor("pintu-" + n, dx - 0.43, -0.02, 0.86, 1.92, M.wood);
      if (n === selected) registerDoor(door, 1.65, 13, 18);

      /* window with teralis and both bovenlicht */
      frameRect(wx, 0.95, 2.1, 1.2, 0.02, 0.17);
      box(0.045, 1.1, 0.06, M.frame, wx, 1.525, 0.02);
      plane(1.12, 1.07, M.glass, wx, 1.525, 0.0);
      for (var t = -3; t <= 3; t++) box(0.018, 1.1, 0.018, M.iron, wx + t * 0.155, 1.525, 0.115);
      [1.2, 1.85].forEach(function (y) { box(1.16, 0.018, 0.018, M.iron, wx, y, 0.115); });
      [[dx, 0.9], [wx, 1.2]].forEach(function (v) {
        frameRect(v[0], 2.15, 2.38, v[1], 0.02, 0.16);
        box(0.03, 0.22, 0.05, M.frame, v[0], 2.265, 0.02);
        plane(v[1] - 0.08, 0.18, M.glass, v[0], 2.265, 0);
      });
      box(1.3, 0.06, 0.16, M.concrete, wx, 0.92, 0.08);

      var label = canvasTexture(256, 80, function (ctx) {
        ctx.fillStyle = "#1f3d5a";
        ctx.fillRect(0, 0, 256, 80);
        ctx.strokeStyle = "#f3ead2";
        ctx.lineWidth = 6;
        ctx.strokeRect(6, 6, 244, 68);
        ctx.fillStyle = "#f3ead2";
        ctx.font = "bold 44px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("PINTU " + n, 128, 42);
      });
      var plaqueMat = label ? new THREE.MeshBasicMaterial({ map: label }) : M.blue;
      plane(0.5, 0.155, plaqueMat, dx, 2.488, 0.077);

      /* curtains: closed for other units, drawn aside for the selected one */
      if (n === selected) {
        curtain(wx - 0.48, -0.12, 0.22, 2.12, 1.2, config.curtain);
        curtain(wx + 0.48, -0.12, 0.22, 2.12, 1.2, config.curtain);
      } else {
        curtain(wx, -0.12, 1.2, 2.12, 1.2, config.curtain);
      }
      box(0.42, 0.015, 0.28, M.red, dx, 0.128, 0.42);
    });

    /* ---------- selected unit: interior ---------- */
    var doorX = cx + DOOR_DX;
    var floorA = tileMat("#d9d0bd", "#8f877a", 2.88, 3, 0.4);
    floorPlane(2.88, 2.93, floorA, cx, 0.123, -1.54);
    floorPlane(2.88, 2.96, floorA, cx, 0.123, -4.5);
    floorPlane(2.88, 1.36, tileMat("#b9b4a6", "#77736a", 2.88, 1.36, 0.3), cx, 0.123, -6.7);
    floorPlane(2.88, 1.55, tileMat("#7fa9b5", "#dfe9ea", 2.88, 1.55, 0.2), cx, 0.124, -8.18);

    /* Petak 1: front room */
    box(1.25, 0.012, 1.8, mat("#8e3f36", { roughness: 1 }), cx + 0.55, 0.131, -1.5);
    box(1.05, 0.008, 1.6, mat("#c59a63", { roughness: 1 }), cx + 0.55, 0.14, -1.5);
    box(0.62, 0.3, 1.65, M.fabric, cx + 1.08, 0.3, -1.5);
    box(0.17, 0.55, 1.65, M.fabric, cx + 1.33, 0.66, -1.5);
    [-2.37, -0.63].forEach(function (z) { box(0.62, 0.45, 0.14, M.fabric, cx + 1.08, 0.38, z); });
    [-1.9, -1.1].forEach(function (z, i) {
      var cushion = box(0.14, 0.34, 0.38, mat(i ? "#d7a54a" : "#e8e0cc"), cx + 1.17, 0.63, z);
      cushion.rotation.z = -0.18;
    });
    box(0.5, 0.05, 0.75, M.woodLight, cx + 0.38, 0.45, -1.5);
    [[-0.2, -0.32], [0.2, -0.32], [-0.2, 0.32], [0.2, 0.32]].forEach(function (o) {
      box(0.04, 0.3, 0.04, M.wood, cx + 0.38 + o[0], 0.28, -1.5 + o[1]);
    });
    cyl(0.05, 0.04, 0.09, M.white, cx + 0.34, 0.52, -1.35);
    cyl(0.07, 0.09, 0.16, M.green, cx + 0.42, 0.555, -1.72);
    box(0.03, 0.42, 0.6, M.frame, cx + 1.43, 1.65, -1.5);
    box(0.02, 0.34, 0.52, mat("#8fb3a2"), cx + 1.41, 1.65, -1.5);
    var shaft = plane(1.0, 1.5, new THREE.MeshBasicMaterial({
      color: "#fff2c4", transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false
    }), cx + WIN_DX, 0.93, -0.65);
    shaft.rotation.x = 0.85;

    /* partition 1 to 2: arch and tied curtain */
    wall(cx - 1.45, cx + 1.45, 2.75, -3, 0.1, M.inner, [hole(doorX, 0.9, 0, 2.15)]);
    frameRect(doorX, 0.12, 2.15, 0.96, -3, 0.13);
    var arch = add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.028, 8, 32, Math.PI), M.woodLight),
      doorX, 2.17, -2.935);
    arch.scale.y = 0.75;
    curtain(doorX - 0.34, -2.91, 0.18, 2.14, 1.95, config.curtain);
    curtain(doorX + 0.34, -2.91, 0.18, 2.14, 1.95, config.curtain);

    /* Petak 2: bedroom */
    box(1.22, 0.18, 1.94, M.wood, cx + 0.77, 0.21, -4.45);
    box(1.14, 0.18, 1.86, M.white, cx + 0.77, 0.39, -4.45);
    box(1.16, 0.05, 1.15, mat(config.blanket, { roughness: 1 }), cx + 0.77, 0.5, -4.1);
    box(0.7, 0.12, 0.34, mat("#f0d9c0", { roughness: 1 }), cx + 0.77, 0.54, -5.14);
    box(1.0, 1.9, 0.45, M.woodLight, cx + 0.9, 1.07, -5.69);
    [-0.25, 0.25].forEach(function (o) {
      box(0.47, 1.76, 0.02, M.wood, cx + 0.9 + o, 1.07, -5.455);
      box(0.025, 0.2, 0.03, M.steel, cx + 0.9 + o * 0.2, 1.1, -5.43);
    });
    [0.2, 1.3].forEach(function (o) {
      box(0.035, 1.5, 0.035, M.iron, cx + o, 0.87, -3.22);
      box(0.06, 0.03, 0.3, M.iron, cx + o, 0.135, -3.22);
    });
    box(1.14, 0.03, 0.03, M.iron, cx + 0.75, 1.62, -3.22);
    ["#2f4858", "#c96f4a", "#e9e4d8", "#566b3e"].forEach(function (c, k) {
      box(0.2, 0.6, 0.07, mat(c, { roughness: 1 }), cx + 0.37 + k * 0.25, 1.26, -3.22);
    });
    box(0.3, 0.42, 0.3, M.wood, cx + 1.26, 0.33, -5.22);
    cyl(0.09, 0.13, 0.16, mat("#ffd9a0", { emissive: "#ffb75a", emissiveIntensity: 0.8 }), cx + 1.26, 0.7, -5.22);

    /* partition 2 to 3 */
    wall(cx - 1.45, cx + 1.45, 2.75, -6, 0.1, M.inner, [hole(doorX, 0.9, 0, 2.15)]);
    frameRect(doorX, 0.12, 2.15, 0.96, -6, 0.13);

    /* Petak 3: kitchen (Kosambi) or wash area (Tuparev) */
    if (config.hasKitchen) {
      plane(1.2, 0.75, tileMat("#eef0ea", "#8ea6a0", 1.2, 0.75, 0.15), cx + 1.443, 1.3, -6.7)
        .rotation.y = -Math.PI / 2;
      box(0.52, 0.72, 1.15, M.woodLight, cx + 1.18, 0.48, -6.7);
      box(0.58, 0.06, 1.2, M.concrete, cx + 1.16, 0.87, -6.7);
      [-6.42, -6.98].forEach(function (z) { box(0.015, 0.56, 0.5, M.wood, cx + 0.915, 0.48, z); });
      box(0.38, 0.012, 0.36, M.steel, cx + 1.15, 0.906, -6.34);
      box(0.3, 0.012, 0.28, M.iron, cx + 1.15, 0.914, -6.34);
      cyl(0.018, 0.018, 0.24, M.steel, cx + 1.36, 1.02, -6.34);
      box(0.18, 0.025, 0.025, M.steel, cx + 1.28, 1.14, -6.34);
      box(0.36, 0.08, 0.58, M.steel, cx + 1.15, 0.94, -6.92);
      [-6.78, -7.06].forEach(function (z) {
        cyl(0.09, 0.09, 0.025, M.iron, cx + 1.13, 0.993, z);
        cyl(0.035, 0.035, 0.035, M.steel, cx + 1.13, 1.0, z);
      });
      cyl(0.14, 0.14, 0.09, M.iron, cx + 1.13, 1.055, -6.78);
      cyl(0.13, 0.13, 0.34, M.green, cx + 0.72, 0.29, -7.18);
      cyl(0.07, 0.07, 0.07, M.green, cx + 0.72, 0.495, -7.18);
      box(0.34, 0.8, 0.32, M.white, cx + 0.28, 0.52, -7.16);
      cyl(0.14, 0.14, 0.4, mat("#5aa9e6", { transparent: true, opacity: 0.65 }), cx + 0.28, 1.14, -7.16);
      cyl(0.05, 0.05, 0.07, M.blue, cx + 0.28, 1.375, -7.16);
      box(0.24, 0.03, 0.8, M.woodLight, cx + 1.32, 1.82, -6.7);
      for (var d = 0; d < 6; d++) {
        cyl(0.11, 0.11, 0.016, M.white, cx + 1.32, 1.945, -7.0 + d * 0.09).rotation.x = Math.PI / 2;
      }
      cyl(0.06, 0.05, 0.12, M.red, cx + 1.32, 1.895, -6.38);
    } else {
      [[0.55, -6.95, M.blue, 0.19], [1.05, -6.9, M.red, 0.22], [1.12, -6.35, M.green, 0.16]].forEach(function (p) {
        cyl(p[3], p[3] * 0.8, 0.32, p[2], cx + p[0], 0.28, p[1]);
        cyl(p[3] * 0.9, p[3] * 0.9, 0.012, M.iron, cx + p[0], 0.445, p[1]);
      });
      cyl(0.02, 0.02, 0.2, M.steel, cx + 1.34, 0.85, -6.9).rotation.z = Math.PI / 2;
      cyl(0.02, 0.02, 0.09, M.steel, cx + 1.25, 0.81, -6.9);
      box(0.03, 0.03, 0.8, M.steel, cx + 1.38, 1.5, -6.65);
      box(0.025, 0.55, 0.34, mat("#e0b34f", { roughness: 1 }), cx + 1.36, 1.22, -6.5);
      box(0.025, 0.45, 0.28, mat("#6b8fa8", { roughness: 1 }), cx + 1.36, 1.27, -6.9);
      beam([cx + 0.3, 0.14, -7.15], [cx + 0.42, 1.35, -7.32], 0.03, M.woodLight);
      box(0.28, 0.1, 0.12, mat("#b59b52"), cx + 0.3, 0.18, -7.15);
    }

    /* Kamar Mandi Dalam */
    wall(cx - 1.45, cx + 1.45, 2.75, -7.4, 0.1, M.inner, [hole(doorX, 0.8, 0, 2.05)]);
    frameRect(doorX, 0.12, 2.05, 0.86, -7.4, 0.13);
    var bathDoor = hingedDoor("pintu-kamar-mandi", doorX - 0.38, -7.43, 0.76, 1.87, mat(config.bathDoor));
    registerDoor(bathDoor, 1.65, 81, 86);
    plane(2.88, 1.55, tileMat("#cfe3e4", "#7f9fa3", 2.88, 1.55, 0.25), cx, 0.9, -8.922);
    [-1, 1].forEach(function (side) {
      plane(1.47, 1.55, tileMat("#cfe3e4", "#7f9fa3", 1.47, 1.55, 0.25), cx + side * 1.43, 0.9, -8.18)
        .rotation.y = -side * Math.PI / 2;
    });
    var tub = tileMat("#3f8fa3", "#d8ecee", 0.8, 0.7, 0.1);
    var tx = cx + 1.0, tz = -8.5;
    box(0.8, 0.7, 0.08, tub, tx, 0.47, tz - 0.36);
    box(0.8, 0.7, 0.08, tub, tx, 0.47, tz + 0.36);
    box(0.08, 0.7, 0.64, tub, tx - 0.36, 0.47, tz);
    box(0.08, 0.7, 0.64, tub, tx + 0.36, 0.47, tz);
    floorPlane(0.64, 0.64, mat("#4fb3d0", { transparent: true, opacity: 0.75, roughness: 0.05 }), tx, 0.72, tz);
    cyl(0.085, 0.07, 0.1, M.red, tx - 0.36, 0.87, tz + 0.12);
    box(0.03, 0.025, 0.2, M.red, tx - 0.36, 0.9, tz + 0.29);
    cyl(0.018, 0.018, 0.2, M.steel, tx, 1.05, -8.82).rotation.x = Math.PI / 2;
    box(0.58, 0.14, 0.72, M.white, cx + 0.12, 0.19, -8.52);
    box(0.2, 0.012, 0.44, mat("#9fb4b8", { roughness: 0.2 }), cx + 0.12, 0.266, -8.55);
    cyl(0.07, 0.07, 0.014, M.iron, cx + 0.12, 0.27, -8.69);
    [-0.19, 0.19].forEach(function (o) {
      box(0.13, 0.018, 0.34, mat("#dfe4e4"), cx + 0.12 + o, 0.268, -8.45);
    });
    box(0.56, 0.36, 0.03, M.frame, cx + 0.3, 2.15, -8.915);
    for (var v = 0; v < 4; v++) box(0.5, 0.03, 0.04, M.glass, cx + 0.3, 2.03 + v * 0.08, -8.89);
    cyl(0.06, 0.06, 0.012, M.iron, cx - 0.35, 0.131, -8.4);

    /* ---------- lights ---------- */
    var modern = parseInt(THREE.REVISION, 10) >= 155;
    [[-1.5, "#ffe2b8"], [-4.5, "#ffca85"], [-6.7, "#fff0d6"], [-8.2, "#e4f4ff"]].forEach(function (l) {
      add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: l[1] })),
        cx, 2.68, l[0]);
      if (opts.addLights) {
        add(new THREE.PointLight(l[1], modern ? 3.2 : 0.6, 4.2), cx, 2.4, l[0]);
      }
    });
    if (opts.addLights) {
      group.add(new THREE.HemisphereLight("#dcecff", "#6e604c", modern ? 1.3 : 0.55));
      add(new THREE.DirectionalLight("#fff1d8", modern ? 1.5 : 0.55), 6, 9, 10);
    }

    /* ---------- camera path ---------- */
    function wp(progress, label, px, py, pz, lx, ly, lz) {
      var pos = new THREE.Vector3(px, py, pz);
      var look = new THREE.Vector3(lx, ly, lz);
      var pct = Math.round(progress * 1000) / 10; /* 0..1 -> 0..100 */
      return {
        pct: pct, progress: pct, t: pct, scroll: pct, label: label,
        interior: pz < 0, /* facade is at z = 0, inside is -z */
        position: pos, pos: pos, lookAt: look, target: look
      };
    }
    var ax = doorX;
    var waypoints = [
      wp(0.00, "Tampak Depan 4 Pintu", ax * 0.25, 3.3, 13.0, ax * 0.25, 1.4, 0),
      wp(0.09, "Halaman", ax, 2.25, 6.2, ax, 1.35, 0),
      wp(0.15, "Teras Pintu " + selected, ax, 1.75, 2.9, ax, 1.3, 0),
      wp(0.18, "Pintu " + selected + " Terbuka", ax, 1.62, 1.9, ax, 1.3, -1),
      wp(0.22, "Masuk", ax, 1.58, 0.5, ax + 0.15, 1.25, -2),
      wp(0.32, "Ruang Depan", ax, 1.62, -0.55, cx + 0.8, 0.7, -1.8),
      wp(0.42, "Ruang Tamu", ax, 1.62, -1.6, cx + 0.4, 0.9, -2.9),
      wp(0.48, "Menuju Ruang Tengah", ax, 1.58, -2.5, ax, 1.3, -4.6),
      wp(0.58, "Ruang Tengah", ax, 1.62, -3.5, cx + 0.8, 0.55, -4.7),
      wp(0.68, "Kamar Tidur", ax, 1.62, -4.6, cx + 0.7, 0.85, -5.6),
      wp(0.74, "Menuju Belakang", ax, 1.58, -5.55, ax + 0.2, 1.2, -7.2),
      wp(0.81, config.hasKitchen ? "Dapur Kecil" : "Area Cuci", ax, 1.65, -6.25, cx + 1.1, 0.75, -6.95),
      wp(0.86, "Pintu Kamar Mandi", ax, 1.55, -6.85, ax, 1.05, -8.6),
      wp(0.93, "Kamar Mandi Dalam", ax, 1.62, -7.7, cx + 0.45, 0.5, -8.7),
      wp(1.00, "Kamar Mandi Dalam", ax + 0.2, 1.68, -7.95, cx + 0.75, 0.4, -8.7)
    ];

    group.userData = { title: config.title, selectedDoorNumber: selected, unitCenterX: cx };
    return { group: group, waypoints: waypoints, doorsToAnimate: doorsToAnimate };
  }

  var variants = [
    {
      key: "petakan-tuparev", title: "Kontrakan Petakan Tuparev - 4 Pintu", hasKitchen: false,
      wallColor: "#ece5d2", curtain: "#7d8f6a", blanket: "#7a4f63", bathDoor: "#5f7f86"
    },
    {
      key: "petakan-kosambi", title: "Kontrakan Petakan Stasiun Kosambi - 4 Pintu", hasKitchen: true,
      wallColor: "#efe9da", curtain: "#a3543f", blanket: "#3f6478", bathDoor: "#4f7392"
    }
  ];

  variants.forEach(function (config) {
    window.Vault3D.SceneBuilders[config.key] = function () {
      return build(config, readArgs(arguments));
    };
  });
})();
