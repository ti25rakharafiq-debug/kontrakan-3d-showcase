(function () {
'use strict';
window.Vault3D = window.Vault3D || {};
window.Vault3D.SceneBuilders = window.Vault3D.SceneBuilders || {};
  const a5Run = (name, scene, cfg) => {
    const fn = (window.Vault3D && Vault3D[name]) || window[name];
    if (typeof fn !== "function") return null;
    try { return fn(scene, cfg); } catch (e) { console.warn("[Akun5] " + name + ": " + e.message); return null; }
  };

window.Vault3D.SceneBuilders['palem-kondang-asri'] = function (THREE, helpers, propertyData, selectedDoorNumber) {
  const g = new THREE.Group(), V = THREE.Vector3, PI = Math.PI, doorsToAnimate = [];
  const phys = parseInt(THREE.REVISION, 10) >= 155;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ---------- materials & procedural textures ----------
  const mat = (c, r = 0.85, m = 0, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: r, metalness: m }, o));
  const canvas = (s, draw) => { const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s); return c; };
  const texture = (c, rx = 1, ry = 1) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
    if (THREE.SRGBColorSpace && 'colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace;
    else if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    return t;
  };
  const speckle = (base, dots, n) => canvas(256, (x, s) => {
    x.fillStyle = base; x.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) { x.fillStyle = dots[i % dots.length]; x.fillRect(rnd() * s, rnd() * s, 2, 2); }
  });
  const tiles = (base, grout, n) => canvas(256, (x, s) => {
    x.fillStyle = base; x.fillRect(0, 0, s, s); x.strokeStyle = grout; x.lineWidth = 3;
    for (let i = 0; i <= n; i++) { const p = i * s / n; x.strokeRect(p, 0, 0, s); x.strokeRect(0, p, s, 0); }
  });
  const terraTile = canvas(256, (x) => {
    x.fillStyle = '#d9bf98'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#a95a3a';
    [[0, 0], [256, 0], [0, 256], [256, 256]].forEach(p => { x.beginPath(); x.arc(p[0], p[1], 58, 0, 7); x.fill(); });
    x.save(); x.translate(128, 128);
    x.strokeStyle = '#8c4a30'; x.lineWidth = 6; x.rotate(PI / 4); x.strokeRect(-70, -70, 140, 140); x.rotate(-PI / 4);
    for (let i = 0; i < 8; i++) { x.rotate(PI / 4); x.fillStyle = i % 2 ? '#b96a45' : '#efe0c4'; x.beginPath(); x.ellipse(0, -44, 15, 36, 0, 0, 7); x.fill(); }
    x.fillStyle = '#7d3f28'; x.beginPath(); x.arc(0, 0, 17, 0, 7); x.fill(); x.restore();
    x.strokeStyle = '#8f8171'; x.lineWidth = 4; x.strokeRect(0, 0, 256, 256);
  });
  const marble = canvas(512, (x) => {
    x.fillStyle = '#efede8'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 38; i++) {
      const a = rnd() * 512, b = rnd() * 512;
      x.strokeStyle = 'rgba(125,128,135,' + (0.08 + rnd() * 0.22) + ')'; x.lineWidth = 0.5 + rnd() * 2;
      x.beginPath(); x.moveTo(a, b); x.bezierCurveTo(a + 40, b + rnd() * 60, a + 50, b - rnd() * 40, a + 120, b + 30); x.stroke();
    }
    x.strokeStyle = '#bdb9b0'; x.lineWidth = 3;
    [0, 256, 512].forEach(p => { x.strokeRect(p, 0, 0, 512); x.strokeRect(0, p, 512, 0); });
  });
  const roofC = canvas(256, (x) => {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const gr = x.createLinearGradient(0, j * 64, 0, j * 64 + 64);
      gr.addColorStop(0, '#5c2c1b'); gr.addColorStop(0.5, ['#a55335', '#985038', '#ae5e3b'][(i + j) % 3]); gr.addColorStop(1, '#54281a');
      x.fillStyle = gr; x.fillRect(i * 64, j * 64, 64, 64);
      x.fillStyle = '#3f1d12'; x.fillRect(i * 64, j * 64, 5, 64);
    }
  });
  const woodC = canvas(256, (x) => {
    x.fillStyle = '#8a5a33'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { x.fillStyle = 'rgba(55,28,10,' + rnd() * 0.3 + ')'; x.fillRect(rnd() * 256, 0, 1 + rnd() * 3, 256); }
  });

  const wood = mat(0xffffff, 0.55, 0, { map: texture(woodC) }), woodDark = mat(0xb98a68, 0.6, 0, { map: texture(woodC) });
  const cream = mat(0xf0e4c8), white = mat(0xebe9e2), trim = mat(0x9b8266, 0.6), concrete = mat(0x9c9a93, 0.95);
  const steel = mat(0xc7ccd1, 0.25, 0.85), dark = mat(0x1d1e21, 0.6, 0.3), brass = mat(0xc9a04e, 0.3, 0.8);
  const ceramic = mat(0xf7f8f6, 0.12), red = mat(0xb3261e, 0.3, 0.3), green = mat(0x2f8a45, 0.6), leaf = mat(0x4f8f3a, 0.8);
  const fabric = mat(0x4f6d7a, 1), glass = mat(0x9fc6d8, 0.05, 0.1, { transparent: true, opacity: 0.35 });
  const water = mat(0x58b5c9, 0.05, 0.1, { transparent: true, opacity: 0.75 });

  // ---------- geometry helpers ----------
  const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); p.add(o); return o; };
  const box = (w, h, d, m, x, y, z, p) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, p);
  const cyl = (a, b, h, m, x, y, z, p, s = 18) => add(new THREE.CylinderGeometry(a, b, h, s), m, x, y, z, p);
  const sph = (r, m, x, y, z, p) => add(new THREE.SphereGeometry(r, 14, 10), m, x, y, z, p);
  const tor = (R, r, m, x, y, z, p, arc = PI * 2) => add(new THREE.TorusGeometry(R, r, 8, 28, arc), m, x, y, z, p);
  const rod = (a, b, r, m, p) => {
    const A = new V(...a), d = new V(...b).sub(A), o = cyl(r, r, d.length(), m, 0, 0, 0, p, 8);
    o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new V(0, 1, 0), d.normalize()); return o;
  };
  const slab = (x0, x1, z0, z1, c, tile, rough, y = 0) =>
    box(x1 - x0, 0.1, z1 - z0, mat(0xffffff, rough, 0, { map: texture(c, (x1 - x0) / tile, (z1 - z0) / tile) }), (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
  // wall with openings; holes = [from, to, bottom, top] in ascending order
  const wall = (ax, f, a, b, holes = [], m = cream) => {
    const seg = (u0, u1, y0, y1) => {
      const l = u1 - u0, h = y1 - y0, c = (u0 + u1) / 2;
      if (l < 0.001 || h < 0.001) return;
      const x = ax === 'x' ? c : f, z = ax === 'x' ? f : c;
      box(ax === 'x' ? l : 0.12, h, ax === 'x' ? 0.12 : l, m, x, y0 + h / 2, z);
      if (y0 === 0) box(ax === 'x' ? l : 0.15, 0.1, ax === 'x' ? 0.15 : l, trim, x, 0.05, z);
    };
    let u = a;
    holes.forEach(([h0, h1, y0, y1]) => { seg(u, h0, 0, 3); seg(h0, h1, 0, y0); seg(h0, h1, y1, 3); u = h1; });
    seg(u, b, 0, 3);
  };
  const door = (x, z, ax, w, angle, start, end) => {
    const pv = new THREE.Group(); pv.position.set(x, 0, z); g.add(pv);
    const part = (u, y, len, h, t, m) => ax === 'x' ? box(len, h, t, m, u, y, 0, pv) : box(t, h, len, m, 0, y, u, pv);
    part(w / 2, 1.04, w - 0.02, 2.07, 0.05, wood);
    [0.55, 1.5].forEach(y => part(w / 2, y, w * 0.68, 0.72, 0.066, woodDark));
    part(w - 0.12, 1.05, 0.05, 0.05, 0.15, brass);
    [0, w].forEach(u => ax === 'x' ? box(0.07, 2.14, 0.17, woodDark, x + u, 1.07, z) : box(0.17, 2.14, 0.07, woodDark, x, 1.07, z + u));
    doorsToAnimate.push({ pivot: pv, door: pv, mesh: pv, object: pv, axis: 'y', closedAngle: 0, openAngle: angle, targetAngle: angle, targetRotationY: angle, pct: end, triggerPct: end, startPct: start, endPct: end });
  };
  const light = (x, y, z, color, power) => {
    const l = new THREE.PointLight(color, phys ? power * 8 : power, 7, phys ? 2 : 1);
    l.position.set(x, y, z); g.add(l);
  };
  const pendant = (x, z, color, power) => {
    rod([x, 3, z], [x, 2.6, z], 0.008, dark);
    add(new THREE.CylinderGeometry(0.08, 0.24, 0.18, 24, 1, true), mat(0xd9b36c, 0.6, 0.1, { side: THREE.DoubleSide }), x, 2.52, z);
    sph(0.07, mat(0xffffff, 0.4, 0, { emissive: color, emissiveIntensity: 1 }), x, 2.47, z);
    light(x, 2.35, z, color, power);
  };

  // ---------- sky, sun, street ----------
  const skyC = canvas(256, (x) => {
    const gr = x.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#5e9fe0'); gr.addColorStop(0.5, '#cfe8fa'); gr.addColorStop(1, '#f6ead2');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  });
  const sky = add(new THREE.SphereGeometry(55, 32, 16), new THREE.MeshBasicMaterial({ map: texture(skyC), side: THREE.BackSide, fog: false }), 0, 0, 0);
  g.add(new THREE.HemisphereLight(0xeaf4ff, 0x8a7458, phys ? 1.5 : 0.65));
  const sun = new THREE.DirectionalLight(0xfff0d2, phys ? 1.8 : 0.75);
  sun.position.set(7, 12, 11); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.001;
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 }); g.add(sun);

  box(30, 0.1, 40, mat(0x7d8a58, 1), 0, -0.3, -4);
  slab(-15, 15, 8.4, 14, speckle('#47494c', ['#2f3033', '#6b6d70'], 2600), 2, 0.95, -0.15);
  for (let x = -13; x <= 13; x += 3) box(1.4, 0.01, 0.09, white, x, -0.142, 11.3);
  box(30, 0.08, 0.5, mat(0x30332f, 1), 0, -0.24, 8.05);
  [7.73, 8.37].forEach(z => box(30, 0.2, 0.14, concrete, 0, -0.15, z));
  box(2.8, 0.08, 1.0, concrete, 0, -0.07, 8.05).rotation.x = 0.08;
  const ramp = box(7.4, 0.08, 2.7, concrete, 0, -0.11, 6.5); ramp.rotation.x = 0.055;

  // neighbours, boundary walls, trees
  [-1, 1].forEach(s => {
    box(4.5, 1.1, 0.16, white, s * 6.2, 0.4, 7.4); box(4.5, 0.1, 0.24, trim, s * 6.2, 1, 7.4);
    box(0.16, 1.2, 7.4, white, s * 3.95, 0.4, 3.7);
    box(3.6, 2.8, 5, mat(s < 0 ? 0xd7cbb5 : 0xc3d0c6), s * 6.6, 1.15, 0);
    const r = cyl(0, 3, 1.3, mat(0x8a4a34), s * 6.6, 3.2, 0, g, 4); r.rotation.y = PI / 4;
    [[5.4, 6.2], [8.5, 4.5], [9, 13.8]].forEach(([tx, tz]) => {
      cyl(0.09, 0.15, 2.2, woodDark, s * tx, 0.9, tz);
      for (let i = 0; i < 7; i++) add(new THREE.IcosahedronGeometry(0.45 + rnd() * 0.3, 1), mat([0x4f8f3a, 0x62a047, 0x3f7a32][i % 3], 0.95), s * tx + rnd() - 0.5, 2.2 + rnd(), tz + rnd() - 0.5);
    });
  });

  // ---------- facade, carport, gable roof ----------
  slab(-3.6, 3.6, 0, 5.2, terraTile, 0.4, 0.3);
  wall('x', 0, -3.5, 3.5, [[-1, 0, 0, 2.1], [0.9, 2.5, 0.9, 2.1]], white);
  door(-1, 0, 'x', 1, 1.68, 13, 18);
  box(1.58, 1.18, 0.02, glass, 1.7, 1.5, 0);
  [0.9, 1.7, 2.5].forEach(x => box(0.07, 1.26, 0.18, woodDark, x, 1.5, 0));
  [0.9, 2.1].forEach(y => box(1.68, 0.07, 0.18, woodDark, 1.7, y, 0));
  for (let x = 1.05; x < 2.45; x += 0.16) rod([x, 0.92, 0.1], [x, 2.08, 0.1], 0.011, dark);

  // rolling door kios
  box(2.1, 2.4, 0.06, dark, -2.35, 1.2, 0.08);
  for (let y = 0.1; y < 2.25; y += 0.11) rod([-3.3, y, 0.12], [-1.4, y, 0.12], 0.052, steel);
  box(2.15, 0.24, 0.2, mat(0x7d8287, 0.4, 0.7), -2.35, 2.42, 0.14);
  box(0.3, 0.05, 0.06, dark, -2.35, 0.25, 0.19);

  // door number plate
  const sign = canvas(256, (x) => {
    x.fillStyle = '#20493a'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#f5e7bd'; x.textAlign = 'center';
    x.font = 'bold 34px sans-serif'; x.fillText('PALEM KONDANG', 128, 70);
    x.font = 'bold 110px sans-serif'; x.fillText(String(selectedDoorNumber || 1), 128, 200);
  });
  box(0.4, 0.4, 0.03, mat(0xffffff, 0.5, 0, { map: texture(sign) }), 0.45, 1.75, 0.08);

  [-3.45, 3.45].forEach(x => box(0.18, 3, 0.18, white, x, 1.5, 4.75));
  box(7.2, 0.14, 0.18, woodDark, 0, 2.95, 4.75);
  const gable = new THREE.Shape(); gable.moveTo(-3.6, 3); gable.lineTo(3.6, 3); gable.lineTo(0, 4.55); gable.closePath();
  add(new THREE.ExtrudeGeometry(gable, { depth: 0.12, bevelEnabled: false }), white, 0, 0, 4.7);
  [-0.35, 0.35].forEach(x => [3.25, 3.6, 3.95].forEach(y => {
    box(0.28, 0.28, 0.02, dark, x, y, 4.83);
    [-0.14, 0.14].forEach(d => { box(0.32, 0.04, 0.07, concrete, x, y + d, 4.85); box(0.04, 0.32, 0.07, concrete, x + d, y, 4.85); });
    [-1, 1].forEach(s => { box(0.34, 0.025, 0.05, concrete, x, y, 4.85).rotation.z = s * PI / 4; });
  }));
  const roofM = mat(0xffffff, 0.75, 0, { map: texture(roofC, 4, 22) }), ang = Math.atan2(1.7, 3.95);
  [-1, 1].forEach(s => {
    box(4.34, 0.1, 19.4, roofM, s * 1.975, 3.82, -4.45).rotation.z = -s * ang;
    rod([s * 3.95, 2.95, 5.27], [0, 4.65, 5.27], 0.06, woodDark);
  });
  rod([0, 4.72, 5.3], [0, 4.72, -14.1], 0.11, mat(0x74382a, 0.7));

  // wooden bench
  [-3.28, -3.1, -2.92].forEach(x => box(0.15, 0.06, 1.8, wood, x, 0.45, 2.3));
  [0.72, 0.95].forEach(y => box(0.05, 0.14, 1.8, wood, -3.38, y, 2.3));
  [1.5, 3.1].forEach(z => { [-3.3, -2.9].forEach(x => box(0.07, 0.45, 0.07, woodDark, x, 0.22, z)); box(0.06, 0.62, 0.07, woodDark, -3.39, 0.72, z); });

  // parked motorbike
  const bike = new THREE.Group(); bike.position.set(1.9, 0, 2.6); bike.rotation.y = -0.22; g.add(bike);
  [-0.65, 0.68].forEach(z => {
    tor(0.26, 0.065, dark, 0, 0.33, z, bike).rotation.y = PI / 2;
    for (let i = 0; i < 5; i++) { const a = i * PI / 5, dy = Math.sin(a) * 0.22, dz = Math.cos(a) * 0.22; rod([0, 0.33 - dy, z - dz], [0, 0.33 + dy, z + dz], 0.009, steel, bike); }
  });
  box(0.3, 0.28, 0.5, dark, 0, 0.4, -0.02, bike);
  const body = sph(0.3, red, 0, 0.62, -0.35, bike); body.scale.set(0.65, 0.75, 1.6);
  box(0.26, 0.11, 0.7, dark, 0, 0.83, -0.28, bike);
  box(0.34, 0.6, 0.1, red, 0, 0.66, 0.42, bike).rotation.x = -0.35;
  box(0.26, 0.06, 0.4, dark, 0, 0.36, 0.3, bike);
  [-0.09, 0.09].forEach(x => rod([x, 0.33, 0.68], [x, 1.02, 0.46], 0.025, steel, bike));
  box(0.24, 0.18, 0.2, red, 0, 1, 0.5, bike); sph(0.07, ceramic, 0, 1, 0.61, bike);
  rod([-0.34, 1.08, 0.45], [0.34, 1.08, 0.45], 0.022, dark, bike);
  [-1, 1].forEach(s => { rod([s * 0.23, 1.08, 0.45], [s * 0.32, 1.28, 0.43], 0.01, steel, bike); sph(0.065, steel, s * 0.33, 1.3, 0.43, bike).scale.z = 0.35; });
  rod([0.19, 0.3, 0], [0.19, 0.38, -0.8], 0.055, steel, bike);
  box(0.16, 0.09, 0.07, mat(0xff3b2f, 0.2), 0, 0.68, -0.83, bike);
  rod([-0.05, 0.3, -0.1], [-0.27, 0.02, -0.1], 0.018, dark, bike);

  // hanging bird cages
  [-2.2, 2.2].forEach(x => {
    const z = 4.95;
    rod([x, 2.95, 4.8], [x, 2.62, z], 0.008, dark);
    [2.05, 2.4].forEach(y => { tor(0.2, 0.012, wood, x, y, z).rotation.x = PI / 2; });
    cyl(0.2, 0.2, 0.035, woodDark, x, 2.04, z);
    for (let i = 0; i < 14; i++) { const a = i / 14 * PI * 2, px = x + Math.cos(a) * 0.2, pz = z + Math.sin(a) * 0.2; rod([px, 2.05, pz], [px, 2.4, pz], 0.005, wood); }
    for (let i = 0; i < 4; i++) tor(0.2, 0.007, wood, x, 2.4, z, g, PI).rotation.y = i * PI / 4;
    rod([x - 0.18, 2.18, z], [x + 0.18, 2.18, z], 0.008, woodDark);
    sph(0.055, mat(0xf2c230), x, 2.23, z); sph(0.033, mat(0xf2c230), x + 0.04, 2.29, z);
  });

  // potted plants and coiled hose
  [[-3.15, 4.2, 1], [-2.7, 4.55, 0.75], [-3.15, 5, 0.9], [-2.45, 5.05, 0.6], [-3.2, 3.6, 0.65]].forEach(([x, z, s], n) => {
    cyl(0.2 * s, 0.13 * s, 0.34 * s, mat(n % 2 ? 0xb5603c : 0xe4ddd0), x, 0.17 * s, z);
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4, r = rnd() * 0.18 * s;
      const l = sph(0.09 * s, leaf, x + Math.cos(a) * r, (0.42 + rnd() * 0.35) * s, z + Math.sin(a) * r);
      l.scale.set(0.45, 1.7, 0.2); l.rotation.set(Math.sin(a) * 0.6, a, Math.cos(a) * 0.6);
    }
  });
  for (let i = 0; i < 6; i++) tor(0.2 - i * 0.008, 0.018, green, -3.43, 1.35 - i * 0.012, 4.88 + i * 0.012);
  rod([-3.25, 1.3, 4.9], [-3.0, 0.03, 4.85], 0.018, green);

  // ---------- interior shell ----------
  slab(-3.5, 3.5, -14, 0, marble, 0.8, 0.14, 0.004);
  box(7.1, 0.08, 14.1, mat(0xf6f1e4), 0, 3.04, -7);
  wall('z', -3.5, -14, 0); wall('z', 3.5, -14, 0);
  wall('x', -14, -3.5, 3.5, [[1, 2.2, 1.5, 2.2]]);
  wall('z', 0.5, -11, -4.5, [[-9.75, -8.85, 0, 2.1], [-6.5, -5.6, 0, 2.1]]);
  [-4.5, -7.75, -11].forEach(z => wall('x', z, 0.5, 3.5));
  wall('x', -11, -3.5, -1.6);
  wall('z', -1.6, -14, -11, [[-12.75, -11.85, 0, 2.1]]);
  door(0.5, -6.5, 'z', 0.9, 1.6, 45, 49);
  door(0.5, -9.75, 'z', 0.9, 1.6, 55, 60);
  door(-1.6, -12.75, 'z', 0.9, -1.6, 80, 86);

  // ---------- ruang tamu ----------
  box(1.9, 0.015, 2.5, mat(0x9d4f43, 1), -2.2, 0.015, -2.3);
  box(0.8, 0.3, 2.3, fabric, -3.0, 0.27, -2.3); box(0.2, 0.75, 2.3, fabric, -3.32, 0.6, -2.3);
  [-3.52, -1.08].forEach(() => 0);
  [-3.5, -1.1].forEach(z => box(0.85, 0.55, 0.18, fabric, -2.97, 0.4, z));
  [-3.05, -2.3, -1.55].forEach((z, i) => {
    box(0.65, 0.14, 0.72, mat(0x6b8a97, 1), -2.9, 0.49, z);
    box(0.14, 0.34, 0.4, mat([0xd9a441, 0xe8ded0, 0xb65f4a][i], 1), -3.14, 0.73, z).rotation.z = 0.18;
  });
  box(0.65, 0.05, 1.1, wood, -1.85, 0.42, -2.3); box(0.55, 0.012, 0.95, glass, -1.85, 0.452, -2.3);
  [-2.1, -1.6].forEach(x => [-2.78, -1.82].forEach(z => box(0.06, 0.4, 0.06, woodDark, x, 0.2, z)));
  cyl(0.05, 0.09, 0.22, ceramic, -1.85, 0.57, -2.55); sph(0.1, leaf, -1.85, 0.75, -2.55);
  pendant(-1.6, -2.3, 0xffd59a, 0.8);
  const clock = cyl(0.25, 0.25, 0.05, woodDark, -3.41, 2.25, -1.4, g, 32); clock.rotation.z = PI / 2;
  cyl(0.21, 0.21, 0.052, ceramic, -3.405, 2.25, -1.4, g, 32).rotation.z = PI / 2;
  rod([-3.37, 2.25, -1.4], [-3.37, 2.4, -1.4], 0.008, dark); rod([-3.37, 2.25, -1.4], [-3.37, 2.25, -1.29], 0.008, dark);
  box(0.04, 0.6, 0.9, woodDark, -3.42, 1.9, -2.9); box(0.045, 0.48, 0.78, mat(0x8fb7a2), -3.41, 1.9, -2.9);

  // ---------- kamar tidur 1 & 2 ----------
  [[-4.5, 0x3f6f8f], [-7.75, 0x9a5b6a]].forEach(([f, color]) => {
    const bz = f - 2.4;
    box(2, 0.28, 1.34, woodDark, 2.4, 0.18, bz); box(1.9, 0.2, 1.24, ceramic, 2.38, 0.42, bz);
    box(1.25, 0.07, 1.28, mat(color, 1), 2.05, 0.54, bz); box(0.09, 1.05, 1.34, wood, 3.39, 0.55, bz);
    [-0.3, 0.3].forEach(d => box(0.38, 0.13, 0.5, white, 3.05, 0.58, bz + d));
    box(1.3, 2.2, 0.52, wood, 2.7, 1.1, f - 0.34);
    [-0.32, 0.32].forEach(d => box(0.6, 2.05, 0.03, woodDark, 2.7 + d, 1.1, f - 0.61));
    [-0.07, 0.07].forEach(d => box(0.025, 0.3, 0.03, brass, 2.7 + d, 1.15, f - 0.64));
    box(0.45, 0.5, 0.42, wood, 3.2, 0.25, f - 1.42);
    cyl(0.03, 0.06, 0.24, brass, 3.2, 0.62, f - 1.42);
    cyl(0.1, 0.16, 0.2, mat(0xffe2b0, 0.8, 0, { emissive: 0xffb860, emissiveIntensity: 0.7 }), 3.2, 0.84, f - 1.42);
    light(2.6, 1.9, f - 1.6, 0xffc580, 0.7);
    box(0.05, 1, 1.1, woodDark, 3.42, 1.8, bz); box(0.055, 0.86, 0.96, mat(0xbfe0f2, 0.2, 0, { emissive: 0x6f94aa }), 3.41, 1.8, bz);
    box(0.08, 1.15, 0.22, mat(color, 1), 3.36, 1.8, bz - 0.65);
  });

  // ---------- dapur ----------
  const kt = mat(0xffffff, 0.2, 0, { map: texture(tiles('#e9e3d4', '#9a958a', 4), 7, 1) });
  box(4.2, 0.8, 0.62, wood, 1.2, 0.4, -13.6); box(4.3, 0.08, 0.68, kt, 1.2, 0.84, -13.59);
  for (let x = -0.55; x < 3.2; x += 0.7) { box(0.62, 0.66, 0.025, woodDark, x, 0.41, -13.28); box(0.2, 0.025, 0.04, steel, x, 0.65, -13.25); }
  box(0.75, 0.025, 0.5, steel, -0.2, 0.89, -13.58); box(0.6, 0.012, 0.36, mat(0x646b72, 0.3, 0.8), -0.2, 0.906, -13.56);
  rod([-0.2, 0.9, -13.82], [-0.2, 1.18, -13.82], 0.022, steel); rod([-0.2, 1.18, -13.82], [-0.2, 1.15, -13.6], 0.02, steel);
  box(0.82, 0.11, 0.44, steel, 1.6, 0.94, -13.58);
  [1.4, 1.8].forEach(x => {
    tor(0.11, 0.018, dark, x, 1.01, -13.6).rotation.x = PI / 2; cyl(0.045, 0.045, 0.03, brass, x, 1.01, -13.6);
    cyl(0.03, 0.03, 0.04, dark, x, 0.94, -13.34).rotation.x = PI / 2;
  });
  cyl(0.11, 0.1, 0.14, steel, 1.8, 1.09, -13.6); rod([1.9, 1.12, -13.6], [2.1, 1.14, -13.5], 0.015, dark);
  cyl(0.15, 0.15, 0.3, green, 3.15, 1.03, -13.6); cyl(0.07, 0.07, 0.07, green, 3.15, 1.22, -13.6);
  box(1.5, 0.05, 0.22, wood, -0.3, 1.65, -13.83);
  for (let i = 0; i < 7; i++) { const x = -0.95 + i * 0.21; cyl(0.06, 0.06, 0.18, mat([0xb8432f, 0xd9a02f, 0x5d7a35, 0x7a4b2b][i % 4], 0.3), x, 1.77, -13.83); cyl(0.064, 0.064, 0.03, dark, x, 1.875, -13.83); }
  [1, 1.6, 2.2].forEach(x => box(0.06, 0.76, 0.16, woodDark, x, 1.85, -14));
  [1.5, 2.2].forEach(y => box(1.26, 0.06, 0.16, woodDark, 1.6, y, -14));
  for (let y = 1.62; y < 2.15; y += 0.13) box(1.18, 0.02, 0.09, glass, 1.6, y, -14).rotation.x = 0.5;
  pendant(1.1, -12.5, 0xfff0d0, 0.8);

  // ---------- kamar mandi (kiri belakang) ----------
  slab(-3.44, -1.66, -13.94, -11.06, tiles('#7fa6b0', '#dfe8e8', 4), 0.8, 0.35, 0.012);
  const wt = w => mat(0xffffff, 0.15, 0, { map: texture(tiles('#dcecef', '#97b4ba', 2), w / 0.4, 4.5) });
  box(0.02, 1.8, 2.88, wt(2.88), -3.43, 0.9, -12.5);
  [-13.93, -11.07].forEach(z => box(1.76, 1.8, 0.02, wt(1.76), -2.55, 0.9, z));
  const bak = mat(0x5f9fb3, 0.15);
  [-13.87, -13.17].forEach(z => box(0.8, 0.75, 0.09, bak, -3.02, 0.38, z));
  [-3.38, -2.66].forEach(x => box(0.09, 0.75, 0.7, bak, x, 0.38, -13.52));
  box(0.66, 0.02, 0.62, water, -3.02, 0.62, -13.52);
  add(new THREE.SphereGeometry(0.11, 16, 8, 0, PI * 2, PI / 2, PI / 2), mat(0xe0527a, 0.35, 0, { side: THREE.DoubleSide }), -2.7, 0.86, -13.2);
  rod([-2.66, 0.86, -13.12], [-2.52, 0.88, -12.93], 0.018, mat(0xe0527a, 0.35));
  rod([-3.42, 1.05, -13.5], [-3.18, 1.05, -13.5], 0.022, steel); rod([-3.18, 1.05, -13.5], [-3.18, 0.96, -13.5], 0.018, steel);
  cyl(0.2, 0.13, 0.38, ceramic, -2.92, 0.2, -11.6);
  tor(0.17, 0.035, ceramic, -2.92, 0.41, -11.6).rotation.x = PI / 2;
  cyl(0.14, 0.14, 0.01, water, -2.92, 0.37, -11.6);
  box(0.16, 0.42, 0.46, ceramic, -3.31, 0.62, -11.6);
  cyl(0.09, 0.09, 0.008, dark, -2.4, 0.02, -12.7);
  box(0.6, 0.07, 0.04, mat(0xffffff, 0.3, 0, { emissive: 0xdff1ff, emissiveIntensity: 1 }), -2.5, 2.6, -13.9);
  light(-2.5, 2.4, -12.6, 0xe8f5ff, 0.9);

    a5Run("setupLightingAndSwitches", g, { THREE, preset: "palem-kondang", id: "palem-kondang-asri" });
    a5Run("setupBathroomWaterPhysics", g, { THREE, preset: "palem", id: "palem-kondang-asri" });
    g.userData.kitchenAndDoors = a5Run("setupKitchenAndDoors", g, {
      THREE, profile: "palem-kondang-asri", id: "palem-kondang-asri"
    });
  g.traverse(o => { if (o.isMesh && o !== sky) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });

  // ---------- camera path: [pct, posX, posZ, lookX, lookY, lookZ] ----------
  const waypoints = [
    [0, 1.6, 13.5, -0.3, 1.55, 0], [10, 0.6, 8.2, -0.4, 1.55, 0], [18, -0.5, 2.2, -0.5, 1.5, -2],
    [22, -0.5, 0.2, -1.2, 1.45, -3], [30, -0.6, -1.1, -2.8, 1.35, -2.5], [40, -0.7, -3.0, -2.6, 1.4, -3],
    [45, -0.8, -4.7, 0.8, 1.45, -6], [50, 0.05, -5.9, 2.6, 1.3, -6.4], [54, 0.05, -6.1, 3, 1.3, -6.8],
    [58, -0.7, -7.7, 0.8, 1.45, -9.2], [63, 0.05, -9.2, 2.8, 1.3, -9.8], [68, -0.5, -9.9, 0.3, 1.5, -14],
    [76, 0.3, -11.4, 0.8, 1.35, -14], [84, -0.3, -12.3, -2.5, 1.4, -12.3], [92, -1.6, -12.3, -3.2, 1.35, -12.8],
    [100, -2.1, -12.3, -3.2, 1.35, -13.4]
  ].map(([pct, px, pz, lx, ly, lz]) => ({ pct, pos: new V(px, 1.55, pz), lookAt: new V(lx, ly, lz) }));

  return { group: g, waypoints, doorsToAnimate };
};
})();
