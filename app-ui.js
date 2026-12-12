/* app-ui.js: landing, peta, tur 3D, WhatsApp, admin.
   API Store/Engine dibaca secara defensif lewat adapter di bagian atas. */
(function () {
  'use strict';

  var KEY = 'vault3d.ui.v1';
  var PETAKAN = ['petakan-tuparev', 'petakan-kosambi'];
  var ROOMS = [
    { from: 0, jump: 0, label: 'Tampak Depan & Lingkungan', chip: 'Depan' },
    { from: 20, jump: 35, label: 'Ruang Tamu', chip: 'Ruang Tamu' },
    { from: 45, jump: 55, label: 'Kamar Tidur (Sisi Kanan)', chip: 'Kamar' },
    { from: 68, jump: 78, label: 'Area Dapur', chip: 'Dapur' },
    { from: 88, jump: 95, label: 'Kamar Mandi Dalam', chip: 'Kamar Mandi' }
  ];
  var S = { filter: 'all', map: null, layer: null, engine: null, current: null, door: null,
            pct: 0, landingY: 0, unit: 100, ctaClosed: false, ctaForced: false, ticking: false };

  /* ---------- util ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function first() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return '';
  }
  function copyObj(o) { return JSON.parse(JSON.stringify(o || {})); }
  function toast(msg) {
    var t = $('v3d-toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  function loadSaved() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY)) || {};
      d.props = d.props || {};
      return d;
    } catch (e) { return { props: {} }; }
  }
  function persist(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); return true; }
    catch (e) { toast('Penyimpanan browser ditolak, perubahan tidak tersimpan.'); return false; }
  }

  /* ---------- adapter Store ---------- */
  function store() { return (window.Vault3D && window.Vault3D.Store) || {}; }
  function baseList() {
    var st = store(), list = null;
    ['getProperties', 'getAllProperties', 'getAll', 'list'].some(function (m) {
      if (typeof st[m] === 'function') {
        try { list = st[m](); } catch (e) { console.warn(e); }
      }
      return !!list;
    });
    list = list || st.properties || (window.Vault3D && (window.Vault3D.properties || window.Vault3D.PROPERTIES)) ||
      window.PROPERTIES_DATA || window.propertiesData || window.PROPERTIES || [];
    if (!Array.isArray(list)) {
      list = list.properties || Object.keys(list).map(function (k) {
        var o = copyObj(list[k]); o.id = o.id || k; return o;
      });
    }
    return list;
  }
  function baseConfig() {
    var st = store(), c = {};
    try {
      c = (st.getConfig && st.getConfig()) || (st.getSettings && st.getSettings()) || st.config || st.settings || {};
    } catch (e) { console.warn(e); }
    return {
      wa: String(first(c.whatsappNumber, c.whatsapp, c.waNumber, c.phone, st.whatsappNumber)).replace(/\D/g, ''),
      pin: String(first(c.adminPin, c.pin, '1234'))
    };
  }
  function waNumber() { return loadSaved().wa || baseConfig().wa; }
  function adminPin() { return loadSaved().pin || baseConfig().pin; }

  function isFree(v, fallback) {
    if (v === true) return true;
    if (v === false) return false;
    var s = String(v || '').toLowerCase();
    if (/terisi|occupied|penuh|disewa/.test(s)) return false;
    if (/kosong|available|siap|tersedia/.test(s)) return true;
    return fallback;
  }
  function doorList(raw) {
    var d = raw.doors || raw.units || raw.pintu;
    if (!d && PETAKAN.indexOf(raw.id) < 0) return [];
    var houseFree = isFree(first(raw.status, raw.available, raw.isAvailable), false);
    return [1, 2, 3, 4].map(function (n) {
      var item = null;
      if (Array.isArray(d)) {
        item = d.filter(function (x) {
          return x && Number(String(first(x.number, x.door, x.no, x.id)).replace(/\D/g, '')) === n;
        })[0] || d[n - 1];
      } else if (d) {
        item = first(d[n], d['pintu' + n], d['pintu-' + n]);
      }
      var st = item && typeof item === 'object' ? first(item.status, item.available, item.isAvailable) : item;
      return { n: n, free: isFree(st, houseFree) };
    });
  }
  function view(raw) {
    var o = loadSaved().props[raw.id] || {};
    var c = raw.coords || raw.coordinates || raw.location || {};
    var lat = first(o.lat, raw.lat, raw.latitude, Array.isArray(c) ? c[0] : c.lat);
    var lng = first(o.lng, raw.lng, raw.lon, raw.longitude, Array.isArray(c) ? c[1] : c.lng);
    var doors = doorList(raw).map(function (d) {
      var s = o.doors && o.doors[d.n];
      return { n: d.n, free: s ? s === 'kosong' : d.free };
    });
    var free = doors.length ? doors.some(function (d) { return d.free; })
      : isFree(first(o.status, raw.status, raw.available, raw.isAvailable), false);
    var price = first(o.price, raw.price, raw.priceMonthly, raw.harga);
    return {
      id: raw.id,
      title: first(raw.title, raw.name, raw.nama, raw.id),
      area: first(raw.area, raw.locationName, raw.district, typeof raw.location === 'string' ? raw.location : ''),
      address: first(o.address, raw.address, raw.alamat),
      price: price,
      priceText: price === '' ? 'Tanyakan harga' :
        (/^\d+$/.test(String(price)) ? 'Rp ' + Number(price).toLocaleString('id-ID') + ' / bulan' : String(price)),
      summary: first(raw.summary, raw.architecture, raw.description, raw.deskripsi),
      lat: lat === '' ? null : Number(lat),
      lng: lng === '' ? null : Number(lng),
      doors: doors,
      free: free,
      raw: raw
    };
  }
  function all() { return baseList().map(view); }
  function byId(id) { return all().filter(function (p) { return p.id === id; })[0]; }

  /* Objek properti gabungan, dengan bentuk data asli dipertahankan. */
  function merged(p) {
    var r = copyObj(p.raw), o = loadSaved().props[p.id] || {};
    var status = p.free ? 'KOSONG' : 'TERISI';
    if (typeof r.status === 'string' && r.status === r.status.toLowerCase()) status = status.toLowerCase();
    r.status = status;
    if ('available' in r) r.available = p.free;
    if ('isAvailable' in r) r.isAvailable = p.free;
    if (o.price !== undefined) r.price = o.price;
    if (o.address !== undefined) r.address = o.address;
    if (o.lat !== undefined) {
      r.lat = o.lat; r.lng = o.lng;
      if (Array.isArray(r.coords)) r.coords = [o.lat, o.lng];
      else if (r.coords) r.coords = { lat: o.lat, lng: o.lng };
      if (Array.isArray(r.coordinates)) r.coordinates = [o.lat, o.lng];
      else if (r.coordinates) r.coordinates = { lat: o.lat, lng: o.lng };
    }
    if (p.doors.length) {
      var key = r.units && !r.doors ? 'units' : 'doors';
      var old = r[key];
      var st = function (d) {
        var s = d.free ? 'KOSONG' : 'TERISI';
        return status === status.toLowerCase() ? s.toLowerCase() : s;
      };
      if (old && !Array.isArray(old)) {
        Object.keys(old).forEach(function (k) {
          var d = p.doors[Number(k.replace(/\D/g, '')) - 1];
          if (!d) return;
          if (old[k] && typeof old[k] === 'object') old[k].status = st(d); else old[k] = st(d);
        });
      } else {
        r[key] = p.doors.map(function (d, i) {
          var x = old && old[i] && typeof old[i] === 'object' ? old[i] : { number: d.n };
          x.status = st(d);
          return x;
        });
      }
    }
    return r;
  }

  function mapsUrl(p) {
    var q = p.lat != null ? p.lat + ',' + p.lng : encodeURIComponent((p.address || p.title) + ' ' + p.area);
    return 'https://www.google.com/maps?q=' + q;
  }
  function waUrl(p, door) {
    var num = waNumber(), url = '', st = store();
    if (typeof st.buildWhatsAppUrl === 'function') {
      try { url = st.buildWhatsAppUrl(merged(p), door || null) || ''; } catch (e) { console.warn(e); }
    }
    if (typeof url === 'string' && /wa\.me|whatsapp/.test(url)) {
      var own = loadSaved().wa;
      if (own) url = url.replace(/(wa\.me\/)\d*/, '$1' + own).replace(/(phone=)\d*/, '$1' + own);
      return url;
    }
    if (!num) return '';
    var d = door && p.doors[door - 1];
    var free = d ? d.free : p.free;
    var msg = 'Halo Bapak Deni Priatno, saya tertarik dengan ' + p.title + (d ? ' Pintu ' + door : '') +
      ' (' + (free ? 'status kosong' : 'status terisi') + ', ' + p.priceText + '). ' +
      (free ? 'Apakah masih tersedia dan kapan bisa survei?' : 'Kapan kira-kira akan kosong?');
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(msg);
  }
  function waLink(p, door, label, cls) {
    var url = waUrl(p, door);
    return '<a class="btn ' + cls + '" data-act="wa" target="_blank" rel="noopener" href="' + esc(url || '#') + '">' + label + '</a>';
  }
  function badge(free) {
    return '<span class="badge ' + (free ? 'free' : 'full') + '">' + (free ? '🟢 KOSONG / SIAP HUNI' : '🔴 SUDAH TERISI') + '</span>';
  }

  /* ---------- DOM & CSS ---------- */
  var CSS = [
    'body{margin:0;background:#0f141b;color:#e8edf3;font-family:system-ui,sans-serif}',
    '.v3d *{box-sizing:border-box}.v3d [hidden],.v3d[hidden]{display:none!important}',
    '.v3d .wrap{max-width:1080px;margin:0 auto;padding:14px}',
    '.v3d .btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:10px 14px;border:0;border-radius:12px;background:#263241;color:#fff;font:600 14px system-ui,sans-serif;text-decoration:none;cursor:pointer}',
    '.v3d .primary{background:#2563eb}.v3d .wa{background:#16a34a}.v3d .danger{background:#7f1d1d}',
    '.v3d header{display:flex;gap:10px;justify-content:space-between;align-items:flex-start}',
    '.v3d h1{font-size:20px;margin:0 0 6px}.v3d p{margin:6px 0;line-height:1.45;color:#b8c4d2}',
    '.v3d .tabs{display:flex;gap:8px;overflow-x:auto;padding:12px 0}.v3d .tabs .btn{white-space:nowrap}',
    '.v3d .on{background:#2563eb!important}',
    '#map-container{height:320px;border-radius:16px;overflow:hidden;background:#1b2430;position:relative;z-index:0}',
    '#property-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));margin-top:14px}',
    '.v3d .card{background:#18212c;border:1px solid #2a3646;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:8px}',
    '.v3d .card h2{font-size:17px;margin:0}.v3d .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
    '.v3d .badge{display:inline-block;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700}',
    '.v3d .free{background:#064e3b;color:#a7f3d0}.v3d .full{background:#7f1d1d;color:#fecaca}',
    '.v3d .chip{min-height:36px;padding:6px 10px;border-radius:99px;border:1px solid transparent;font-size:12px;font-weight:700;cursor:pointer}',
    '.v3d .pin{display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 6px #0008}',
    '.v3d .leaflet-popup-content{color:#111}',
    '#scroll-track{height:600vh}',
    '#v3d-stage{position:fixed;inset:0;z-index:1;background:#0b0f14}#v3d-stage canvas{display:block}',
    '#v3d-hud{position:fixed;left:0;right:0;top:0;z-index:20;padding:10px;background:linear-gradient(#000c,transparent)}',
    '#v3d-dock{position:fixed;left:0;right:0;bottom:0;z-index:20;padding:10px;background:linear-gradient(transparent,#000d)}',
    '#v3d-bar{height:6px;background:#fff3;border-radius:9px;overflow:hidden;margin:8px 0}#v3d-fill{height:100%;width:0;background:#38bdf8}',
    '#v3d-label{display:inline-block;background:#000b;padding:6px 12px;border-radius:99px;font-weight:700;font-size:13px}',
    '#v3d-jumps{display:flex;gap:6px;overflow-x:auto}#v3d-jumps .btn{white-space:nowrap}',
    '#v3d-cta{position:fixed;left:10px;right:10px;bottom:132px;z-index:30;max-width:460px;margin:0 auto;box-shadow:0 8px 30px #000a}',
    '#v3d-mini{position:fixed;right:12px;bottom:136px;z-index:25;width:54px;height:54px;border-radius:50%;font-size:22px}',
    '#admin-modal{position:fixed;inset:0;z-index:5000;background:#000c;overflow-y:auto;padding:14px}',
    '#admin-modal .panel{max-width:620px;margin:0 auto;background:#18212c;border-radius:16px;padding:14px}',
    '.v3d input,.v3d textarea{width:100%;min-height:42px;padding:9px;border-radius:10px;border:1px solid #3a485b;background:#0f141b;color:#fff;font-size:16px}',
    '.v3d label{display:block;font-size:12px;color:#b8c4d2;margin-top:8px}',
    '#v3d-toast{position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:6000;background:#111827;border:1px solid #475569;padding:10px 16px;border-radius:12px;opacity:0;pointer-events:none;transition:.2s;width:max-content;max-width:90vw}',
    '#v3d-toast.show{opacity:1}'
  ].join('\n');

  function build() {
    ['landing-view', 'walkthrough-view', 'admin-modal'].forEach(function (id) {
      if ($(id)) $(id).remove();
    });
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    var box = document.createElement('div');
    box.innerHTML =
      '<main id="landing-view" class="v3d"><div class="wrap">' +
      '<header><div><h1>🏘️ Kontrakan Bapak Deni Priatno</h1>' +
      '<p>Platform ini dibuat oleh anak Bapak Deni supaya calon penyewa bisa melihat tata ruang asli dalam 3D, ' +
      'mengecek ketersediaan terbaru, memastikan lokasi yang tepat, dan chat Bapak Deni Priatno langsung di WhatsApp.</p></div>' +
      '<button class="btn" data-act="admin">⚙️ Admin</button></header>' +
      '<nav class="tabs" id="v3d-tabs"></nav><div id="map-container"></div><section id="property-grid"></section>' +
      '</div></main>' +
      '<div id="walkthrough-view" class="v3d" hidden><div id="v3d-stage"></div><div id="scroll-track"></div>' +
      '<div id="v3d-hud"></div><div id="v3d-dock"><span id="v3d-label"></span><div id="v3d-bar"><div id="v3d-fill"></div></div>' +
      '<div id="v3d-jumps">' + ROOMS.map(function (r) {
        return '<button class="btn" data-act="jump" data-pct="' + r.jump + '">' + r.chip + '</button>';
      }).join('') + '</div></div>' +
      '<button id="v3d-mini" class="btn wa" data-act="cta" aria-label="WhatsApp">💬</button>' +
      '<div id="v3d-cta" class="card" hidden></div></div>' +
      '<div id="admin-modal" class="v3d" hidden></div><div id="v3d-toast" class="v3d"></div>';
    while (box.firstChild) document.body.appendChild(box.firstChild);
  }

  /* ---------- landing ---------- */
  function renderLanding() {
    var list = all();
    var shown = list.filter(function (p) { return S.filter === 'all' || p.free === (S.filter === 'free'); });
    $('v3d-tabs').innerHTML = [['all', 'Semua (' + list.length + ')'], ['free', '🟢 Kosong / Siap Huni'], ['full', '🔴 Sudah Terisi']]
      .map(function (t) {
        return '<button class="btn ' + (S.filter === t[0] ? 'on' : '') + '" data-act="filter" data-f="' + t[0] + '">' + t[1] + '</button>';
      }).join('');
    $('property-grid').innerHTML = !list.length
      ? '<p>Data properti tidak ditemukan. Pastikan properties-data.js dan Store dimuat sebelum app-ui.js.</p>'
      : shown.map(function (p) {
        var doors = p.doors.map(function (d) {
          return '<button class="chip ' + (d.free ? 'free' : 'full') + '" data-act="open" data-id="' + esc(p.id) + '" data-door="' + d.n + '">' +
            (d.free ? '🟢' : '🔴') + ' Pintu ' + d.n + '</button>';
        }).join('');
        return '<article class="card"><div>' + badge(p.free) + '</div><h2>' + esc(p.title) + '</h2>' +
          '<div>📍 ' + esc(p.area || p.address) + '</div><strong>' + esc(p.priceText) + '</strong><p>' + esc(p.summary) + '</p>' +
          (doors ? '<div class="row">' + doors + '</div>' : '') +
          '<button class="btn primary" data-act="open" data-id="' + esc(p.id) + '">🏠 Masuk Tur 3D (Scroll Ruangan)</button>' +
          waLink(p, null, '💬 Tanya via WA', 'wa') + '</article>';
      }).join('') || '<p>Belum ada unit pada filter ini.</p>';
    renderMarkers(shown);
  }

  function loadLeaflet(done) {
    if (window.L) return done();
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    var js = document.createElement('script');
    js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    js.onload = done;
    js.onerror = function () { $('map-container').innerHTML = '<p style="padding:14px">Peta gagal dimuat. Cek koneksi internet.</p>'; };
    document.head.appendChild(js);
  }
  function initMap() {
    if (!window.L || S.map) return;
    S.map = L.map('map-container', { scrollWheelZoom: false }).setView([-6.32, 107.31], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
    }).addTo(S.map);
    S.layer = L.layerGroup().addTo(S.map);
    renderLanding();
  }
  function renderMarkers(list) {
    if (!S.map) return;
    S.layer.clearLayers();
    var pts = [];
    list.forEach(function (p) {
      if (p.lat == null || !isFinite(p.lat) || !isFinite(p.lng)) return;
      var el = document.createElement('div');
      el.innerHTML = '<b>' + esc(p.title) + '</b><br>' + (p.free ? '🟢 Kosong' : '🔴 Terisi') +
        '<br><a target="_blank" rel="noopener" href="' + mapsUrl(p) + '">Buka Google Maps</a><br><button type="button">Masuk Tur 3D</button>';
      el.querySelector('button').onclick = function () { openTour(p.id); };
      L.marker([p.lat, p.lng], {
        title: p.title,
        icon: L.divIcon({
          className: '', iconSize: [22, 22], iconAnchor: [11, 26], popupAnchor: [0, -24],
          html: '<span class="pin" style="background:' + (p.free ? '#10b981' : '#dc143c') + '"></span>'
        })
      }).bindPopup(el).addTo(S.layer);
      pts.push([p.lat, p.lng]);
    });
    if (pts.length) S.map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  }

  /* ---------- adapter WalkthroughEngine ---------- */
  function createEngine(container, property, door) {
    var E = window.Vault3D && window.Vault3D.WalkthroughEngine;
    if (!E) throw new Error('WalkthroughEngine belum dimuat');
    var opts = { container: container, property: property, propertyId: property.id,
                 door: door, doorNumber: door, selectedDoor: door };
    var engine = E;
    if (typeof E === 'function') {
      var src = E.toString();
      var m = src.match(/constructor\s*\(([^)]*)/) || (/^class/.test(src) ? null : src.match(/^[^(]*\(([^)]*)/));
      var arg = m ? m[1].trim() : '';
      if (/^(\{|options|opts|config|params)/.test(arg)) engine = new E(opts);
      else {
        var host = container;
        if (/^canvas/i.test(arg)) {
          host = document.createElement('canvas');
          host.style.cssText = 'width:100%;height:100%';
          container.appendChild(host);
          opts.canvas = host;
        }
        engine = new E(host, property, opts);
      }
    }
    if (typeof engine.init === 'function') {
      if (engine === E) engine.init(container, property, opts);
      else engine.init.length ? engine.init(property, opts) : engine.init();
    }
    var load = engine.loadProperty || engine.load;
    if (typeof load === 'function') load.call(engine, property, door);
    if (typeof engine.start === 'function') engine.start();
    var fn = String(engine.setScrollProgress || '');
    S.unit = /Math\.min\(\s*1\s*,|,\s*0\s*,\s*1\s*\)|>\s*1\s*\?/.test(fn) ? 1 : 100;
    return engine;
  }
  function disposeEngine() {
    var e = S.engine;
    if (e) {
      try { (e.dispose || e.destroy || e.stop || function () {}).call(e); } catch (err) { console.warn(err); }
    }
    S.engine = null;
    $('v3d-stage').innerHTML = '';
  }
  function mountEngine() {
    disposeEngine();
    try {
      S.engine = createEngine($('v3d-stage'), merged(S.current), S.door);
    } catch (e) {
      console.error(e);
      $('v3d-stage').innerHTML = '<p style="padding:120px 16px">Tur 3D gagal dibuka: ' + esc(e.message) + '</p>';
    }
  }

  /* ---------- tur 3D ---------- */
  function openTour(id, door) {
    var p = byId(id);
    if (!p) return;
    S.landingY = window.scrollY;
    S.current = p;
    S.door = p.doors.length ? Number(door) || (p.doors.filter(function (d) { return d.free; })[0] || p.doors[0]).n : null;
    S.ctaClosed = S.ctaForced = false;
    $('landing-view').hidden = true;
    $('walkthrough-view').hidden = false;
    history.pushState({ v3dTour: true }, '');
    window.scrollTo(0, 0);
    renderHud();
    mountEngine();
    update();
  }
  function closeTour() {
    if ($('walkthrough-view').hidden) return;
    disposeEngine();
    S.current = null;
    $('walkthrough-view').hidden = true;
    $('landing-view').hidden = false;
    renderLanding();
    if (S.map) S.map.invalidateSize();
    window.scrollTo(0, S.landingY);
  }
  function renderHud() {
    var p = S.current, d = S.door && p.doors[S.door - 1], free = d ? d.free : p.free;
    $('v3d-hud').innerHTML = '<div class="row"><button class="btn" data-act="back">← Daftar Kontrakan</button>' + badge(free) + '</div>' +
      '<strong>' + esc(p.title) + '</strong><div class="row">' + p.doors.map(function (x) {
        return '<button class="chip ' + (x.free ? 'free' : 'full') + (x.n === S.door ? ' on' : '') + '" data-act="door" data-door="' + x.n + '">Pintu ' + x.n + '</button>';
      }).join('') + '</div>';
    $('v3d-cta').innerHTML = '<div class="row">' + badge(free) + '<button class="btn" data-act="cta-close">✕ Tutup</button></div>' +
      '<strong>' + esc(p.title) + (d ? ' · Pintu ' + S.door : '') + '</strong><div>' + esc(p.priceText) + '</div>' +
      '<a class="btn" target="_blank" rel="noopener" href="' + mapsUrl(p) + '">📍 Buka Titik Maps</a>' +
      waLink(p, S.door, '💬 Chat WhatsApp Bapak Deni Priatno', 'wa');
  }
  function switchDoor(n) {
    if (n === S.door) return;
    S.door = n;
    renderHud();
    var e = S.engine, fn = e && (e.setDoor || e.selectDoor);
    if (fn) fn.call(e, n); else mountEngine();
    update();
  }
  function maxScroll() { return Math.max(1, document.documentElement.scrollHeight - window.innerHeight); }
  function update() {
    S.ticking = false;
    if ($('walkthrough-view').hidden) return;
    S.pct = Math.min(100, Math.max(0, window.scrollY / maxScroll() * 100));
    if (S.engine && S.engine.setScrollProgress) S.engine.setScrollProgress(S.unit === 1 ? S.pct / 100 : S.pct);
    var room = ROOMS.filter(function (r) { return S.pct >= r.from; }).pop();
    $('v3d-fill').style.width = S.pct + '%';
    $('v3d-label').textContent = Math.round(S.pct) + '% • ' + room.label;
    if (S.pct < 80) S.ctaClosed = false;
    var show = S.ctaForced || (S.pct >= 85 && !S.ctaClosed);
    $('v3d-cta').hidden = !show;
    $('v3d-mini').hidden = show;
  }
  function onScroll() {
    if (S.ticking) return;
    S.ticking = true;
    requestAnimationFrame(update);
  }

  /* ---------- admin ---------- */
  function parseLocation(text) {
    var s = String(text || '').trim();
    try { s = decodeURIComponent(s); } catch (e) {}
    var n = '(-?\\d{1,3}(?:\\.\\d+)?)', sep = '\\s*,[\\s+]*';
    var pats = [
      '!3d' + n + '!4d' + n,
      '[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?' + n + sep + n,
      '/(?:search|place|dir)/' + n + sep + n,
      '@' + n + sep + n,
      '^(?:geo:)?\\(?' + n + '(?:\\s*,\\s*|\\s+)' + n + '\\)?(?:\\?.*)?$'
    ];
    for (var i = 0; i < pats.length; i++) {
      var m = s.match(new RegExp(pats[i]));
      if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return { lat: +m[1], lng: +m[2] };
    }
    return null;
  }
  function openAdmin() {
    $('admin-modal').innerHTML = '<div class="panel"><h1>🔒 Admin</h1><label>PIN</label>' +
      '<input id="adm-pin" type="password" inputmode="numeric" autocomplete="off">' +
      '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="login">Masuk</button>' +
      '<button class="btn" data-act="adm-close">Batal</button></div></div>';
    $('admin-modal').hidden = false;
    $('adm-pin').focus();
  }
  function toggle(key, free) {
    return '<button type="button" class="chip ' + (free ? 'free' : 'full') + '" data-act="toggle" data-key="' + key + '" data-v="' +
      (free ? 'kosong' : 'terisi') + '">' + (key === 'house' ? 'Rumah' : 'Pintu ' + key) + ': ' + (free ? 'KOSONG' : 'TERISI') + '</button>';
  }
  function setToggle(b, free) {
    var key = b.dataset.key;
    b.dataset.v = free ? 'kosong' : 'terisi';
    b.className = 'chip ' + (free ? 'free' : 'full');
    b.textContent = (key === 'house' ? 'Rumah' : 'Pintu ' + key) + ': ' + (free ? 'KOSONG' : 'TERISI');
  }
  function renderAdmin() {
    $('admin-modal').innerHTML = '<div class="panel"><h1>⚙️ Panel Admin</h1>' +
      '<p>Simpan hanya mengubah browser di HP ini. Agar dilihat pengunjung, salin JSON lalu tempel ke properties-data.js dan publikasikan. ' +
      'PIN hanya penghalang tampilan, bukan pengaman server.</p>' +
      '<label>Nomor WhatsApp (628…)</label><input id="adm-wa" inputmode="numeric" value="' + esc(waNumber()) + '">' +
      '<label>PIN baru (4-8 angka, kosongkan jika tetap)</label><input id="adm-newpin" type="password" inputmode="numeric" autocomplete="new-password">' +
      all().map(function (p) {
        return '<fieldset data-id="' + esc(p.id) + '" style="margin-top:12px;border:1px solid #3a485b;border-radius:12px;min-width:0">' +
          '<legend>' + esc(p.title) + '</legend><div class="row">' + toggle('house', p.free) +
          p.doors.map(function (d) { return toggle(d.n, d.free); }).join('') + '</div>' +
          '<label>Link Share Loc Google Maps atau lat, lng</label><input data-f="loc" value="' + (p.lat != null ? p.lat + ', ' + p.lng : '') + '">' +
          '<label>Harga</label><input data-f="price" value="' + esc(p.price) + '">' +
          '<label>Alamat</label><textarea data-f="address">' + esc(p.address) + '</textarea></fieldset>';
      }).join('') +
      '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="save">💾 Simpan</button>' +
      '<button class="btn" data-act="json">📋 Salin JSON Konfigurasi</button>' +
      '<button class="btn danger" data-act="reset">Reset perubahan di HP ini</button>' +
      '<button class="btn" data-act="adm-close">Tutup</button></div><textarea id="adm-json" rows="8" hidden></textarea></div>';
  }
  function save() {
    var data = loadSaved(), errors = [];
    var wa = $('adm-wa').value.replace(/\D/g, '').replace(/^0/, '62');
    var pin = $('adm-newpin').value.trim();
    if (wa && !/^62\d{8,13}$/.test(wa)) errors.push('Nomor WA harus diawali 628…');
    if (pin && !/^\d{4,8}$/.test(pin)) errors.push('PIN harus 4-8 angka');
    var base = {};
    baseList().forEach(function (r) { base[r.id] = r; });
    $('admin-modal').querySelectorAll('fieldset').forEach(function (fs) {
      var id = fs.dataset.id, raw = base[id], o = data.props[id] || {}, now = byId(id);
      var val = function (f) { return fs.querySelector('[data-f="' + f + '"]').value.trim(); };
      var loc = val('loc');
      if (loc && loc !== (now.lat != null ? now.lat + ', ' + now.lng : '')) {
        var c = parseLocation(loc);
        if (c) { o.lat = c.lat; o.lng = c.lng; }
        else errors.push(now.title + ': koordinat tidak terbaca' +
          (/goo\.gl/.test(loc) ? ' (link pendek: buka dulu di browser, lalu salin URL panjang atau koordinatnya)' : ''));
      }
      var price = val('price');
      if (price !== String(now.price)) o.price = /^\d+$/.test(price) ? Number(price) : price;
      if (val('address') !== String(now.address)) o.address = val('address');
      fs.querySelectorAll('[data-act="toggle"]').forEach(function (b) {
        var key = b.dataset.key, free = b.dataset.v === 'kosong';
        if (key === 'house') {
          if (!now.doors.length && free !== now.free) o.status = b.dataset.v;
        } else if (free !== now.doors[key - 1].free) {
          o.doors = o.doors || {};
          o.doors[key] = b.dataset.v;
        }
      });
      if (raw && Object.keys(o).length) data.props[id] = o;
    });
    if (errors.length) { toast(errors.join('. ')); return false; }
    if (wa) data.wa = wa;
    if (pin) data.pin = pin;
    if (!persist(data)) return false;
    renderLanding();
    if (S.current) { S.current = byId(S.current.id); renderHud(); }
    renderAdmin();
    toast('Perubahan tersimpan di HP ini.');
    return true;
  }
  function copyJson() {
    if (!save()) return;
    var json = JSON.stringify({ config: { whatsappNumber: waNumber() }, properties: all().map(merged) }, null, 2);
    var ta = $('adm-json');
    ta.value = json;
    ta.hidden = false;
    var manual = function () {
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      toast(ok ? 'JSON disalin.' : 'Salin manual dari kotak di bawah.');
    };
    if (navigator.clipboard) navigator.clipboard.writeText(json).then(function () { toast('JSON disalin.'); }, manual);
    else manual();
  }

  /* ---------- event ---------- */
  function onClick(ev) {
    var el = ev.target.closest && ev.target.closest('.v3d [data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (act === 'filter') { S.filter = el.dataset.f; renderLanding(); }
    else if (act === 'open') openTour(el.dataset.id, el.dataset.door);
    else if (act === 'back') history.back();
    else if (act === 'door') switchDoor(Number(el.dataset.door));
    else if (act === 'jump') window.scrollTo({ top: maxScroll() * el.dataset.pct / 100, behavior: 'smooth' });
    else if (act === 'cta') { S.ctaForced = true; update(); }
    else if (act === 'cta-close') { S.ctaForced = false; S.ctaClosed = true; update(); }
    else if (act === 'wa' && el.getAttribute('href') === '#') { ev.preventDefault(); toast('Nomor WhatsApp belum diisi. Atur di menu Admin.'); }
    else if (act === 'admin') openAdmin();
    else if (act === 'adm-close') $('admin-modal').hidden = true;
    else if (act === 'login') {
      if ($('adm-pin').value === adminPin()) renderAdmin(); else toast('PIN salah.');
    }
    else if (act === 'toggle') {
      var fs = el.closest('fieldset'), free = el.dataset.v !== 'kosong';
      setToggle(el, free);
      var doors = [].slice.call(fs.querySelectorAll('[data-act="toggle"]:not([data-key="house"])'));
      var house = fs.querySelector('[data-key="house"]');
      if (el === house) doors.forEach(function (b) { setToggle(b, free); });
      else if (doors.length) setToggle(house, doors.some(function (b) { return b.dataset.v === 'kosong'; }));
    }
    else if (act === 'save') save();
    else if (act === 'json') copyJson();
    else if (act === 'reset' && confirm('Hapus semua perubahan Admin di HP ini (termasuk PIN dan nomor WA)?')) {
      try { localStorage.removeItem(KEY); } catch (e) {}
      renderLanding();
      renderAdmin();
    }
  }

  function start() {
    build();
    document.addEventListener('click', onClick);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('popstate', closeTour);
    renderLanding();
    loadLeaflet(initMap);
  }

  window.Vault3D = window.Vault3D || {};
  window.Vault3D.UI = { openTour: openTour, closeTour: closeTour, parseLocation: parseLocation };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
