/* app-ui.js v2.0 — Penghubung UI, Theme Switcher, Bento Cards, Peta Leaflet,
 * WalkthroughEngine, Stealth Admin, AmbientBg, dan Motion. */
(function (window, document) {
  'use strict';

  var V = window.Vault3D || {};
  var Store = V.Store;

  var THEME_KEY = 'vault3d.theme.v2';
  var LOCK_KEY = 'vault3d.admin.lock.v2';
  var MAX_ATTEMPTS = 3;
  var LOCK_MS = 60000;
  var TAP_COUNT = 5;
  var TAP_WINDOW_MS = 2500;

  var state = {
    filter: 'all',
    theme: 'dark',
    map: null,
    markerLayer: null,
    engineReady: false,
    currentProp: null,
    currentDoor: 1,
    landingScrollY: 0,
    ticking: false,
    closing: false,
    lastStats: '',
    failCount: 0,
    lockUntil: 0,
    lockTimer: null,
    verifying: false,
    saving: false,
    adminSession: false
  };

  /* ---------- Utilitas ---------- */
  function $(id) {
    return document.getElementById(id);
  }

  function on(el, type, handler, options) {
    if (el) el.addEventListener(type, handler, options);
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Modul dicari saat dipakai, baik sebagai window.X, window.Vault3D.X, maupun const global. */
  function getModule(name) {
    var ns = window.Vault3D || {};
    if (name === 'AdminSecurity') {
      return window.AdminSecurity || ns.AdminSecurity ||
        (typeof AdminSecurity !== 'undefined' ? AdminSecurity : null);
    }
    if (name === 'AmbientBg') {
      return window.AmbientBg || ns.AmbientBg ||
        (typeof AmbientBg !== 'undefined' ? AmbientBg : null);
    }
    if (name === 'Motion') {
      return window.Motion || ns.Motion || window.MotionEngine || ns.MotionEngine ||
        (typeof Motion !== 'undefined' ? Motion : null);
    }
    return null;
  }

  /* Panggil method modul dekoratif. Error di dalamnya tidak boleh mematikan UI utama. */
  function callModule(name, method) {
    var mod = getModule(name);
    if (!mod || typeof mod[method] !== 'function') return undefined;
    try {
      return mod[method].apply(mod, Array.prototype.slice.call(arguments, 2));
    } catch (err) {
      if (window.console) window.console.warn(name + '.' + method + ' gagal:', err);
      return undefined;
    }
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) { /* mode privat: cukup simpan di memori */ }
  }

  /* Lompat tanpa animasi, walaupun CSS memakai scroll-behavior: smooth. */
  function jumpTo(y) {
    var root = document.documentElement;
    var previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    root.style.scrollBehavior = previous;
  }

  function getProperties() {
    return Store ? Store.getConfig().properties : [];
  }

  function hasDoors(prop) {
    return Boolean(prop && Array.isArray(prop.doors) && prop.doors.length);
  }

  function isPropAvailable(prop) {
    return Store ? Store.isAvailable(prop) : Boolean(prop && prop.available);
  }

  function countAvailableUnits(list) {
    var total = 0;
    list.forEach(function (p) {
      if (!p.available) return;
      if (hasDoors(p)) {
        total += p.doors.filter(function (d) { return d.available; }).length;
      } else {
        total += 1;
      }
    });
    return total;
  }

  function hasCoords(prop) {
    return typeof prop.lat === 'number' && typeof prop.lng === 'number' &&
      isFinite(prop.lat) && isFinite(prop.lng);
  }

  function buildMapsUrl(prop) {
    if (hasCoords(prop)) return 'https://www.google.com/maps?q=' + prop.lat + ',' + prop.lng;
    return 'https://www.google.com/maps?q=' + encodeURIComponent(prop.address || prop.name);
  }

  function parseMapsLocation(input) {
    var s = String(input || '').trim();
    if (!s) return null;
    try { s = decodeURIComponent(s); } catch (e) { /* biarkan apa adanya */ }
    var num = '(-?\\d{1,3}(?:\\.\\d+)?)';
    var sep = '\\s*,[\\s+]*';
    var patterns = [
      '!3d' + num + '!4d' + num,
      '[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?' + num + sep + num,
      '/(?:search|place|dir)/' + num + sep + num,
      '@' + num + sep + num,
      '^(?:geo:)?\\(?' + num + '(?:\\s*,\\s*|\\s+)' + num + '\\)?(?:\\?.*)?$'
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = s.match(new RegExp(patterns[i]));
      if (m) {
        var lat = parseFloat(m[1]);
        var lng = parseFloat(m[2]);
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: lat, lng: lng };
      }
    }
    return null;
  }

  /* ---------- Tema Dark / Light ---------- */
  function resolveInitialTheme() {
    var saved = readStorage(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    var fallback = Store ? Store.getConfig().themeDefault : null;
    return fallback === 'light' ? 'light' : 'dark';
  }

  function updateThemeButton() {
    var btn = $('theme-toggle-btn');
    if (!btn) return;
    var isDark = state.theme === 'dark';
    var actionLabel = isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap';
    var icon = btn.querySelector('[data-theme-icon], .theme-icon');
    var label = btn.querySelector('[data-theme-label], .theme-label');

    if (icon && !icon.querySelector('svg') && icon.tagName.toLowerCase() !== 'svg') {
      icon.textContent = isDark ? '☀️' : '🌙';
    }
    if (label) label.textContent = isDark ? 'Terang' : 'Gelap';
    /* Tombol polos: isi teksnya. Tombol berisi SVG/elemen lain dibiarkan untuk diatur CSS. */
    if (!icon && !label && !btn.firstElementChild) {
      btn.textContent = isDark ? '☀️ Terang' : '🌙 Gelap';
    }
    btn.setAttribute('aria-label', actionLabel);
    btn.setAttribute('title', actionLabel);
    btn.setAttribute('aria-pressed', String(!isDark));
  }

  function applyTheme(theme, persist) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#f6f1e7' : '#0b1120');
    if (persist) writeStorage(THEME_KEY, state.theme);
    updateThemeButton();
    callModule('AmbientBg', 'setTheme', state.theme);
  }

  /* ---------- Landing Page: statistik, filter, bento cards ---------- */
  function setStat(id, value) {
    var el = $(id);
    if (!el) return;
    el.textContent = String(value);
    el.setAttribute('data-count', String(value));
    el.setAttribute('data-target', String(value));
  }

  function renderOwnerName(name) {
    var hero = $('hero-owner-name');
    var trigger = $('secret-owner-trigger');
    if (hero && trigger && hero !== trigger && hero.contains(trigger)) {
      trigger.textContent = name; /* jangan hapus elemen pemicu beserta listener-nya */
      return;
    }
    if (hero) hero.textContent = name;
    else if (trigger) trigger.textContent = name;
  }

  function renderHeaderAndStats(list) {
    var cfg = Store.getConfig();
    renderOwnerName(cfg.ownerName);
    if ($('hero-creator-note')) $('hero-creator-note').textContent = cfg.creatorNote;

    var available = countAvailableUnits(list);
    var signature = list.length + ':' + available;
    if (signature === state.lastStats) return;
    state.lastStats = signature;
    setStat('stat-total', list.length);
    setStat('stat-available', available);
    callModule('Motion', 'animateCounters');
  }

  function filterProperties(list) {
    return list.filter(function (p) {
      var avail = isPropAvailable(p);
      if (state.filter === 'available') return avail;
      if (state.filter === 'occupied') return !avail;
      if (state.filter === 'rumah') return p.category === 'rumah';
      if (state.filter === 'petakan') return p.category === 'petakan';
      return true;
    });
  }

  function doorChipsHtml(p) {
    if (!hasDoors(p)) return '';
    return '<div class="door-list" role="group" aria-label="Pilih pintu untuk Tur 3D">' +
      p.doors.map(function (d) {
        var open = p.available && d.available;
        return '<button type="button" class="door-chip ' + (open ? 'available' : 'occupied') +
          '" data-open-id="' + esc(p.id) + '" data-open-door="' + d.number + '">' +
          'Pintu ' + d.number + ' • ' + (open ? 'Kosong' : 'Terisi') + '</button>';
      }).join('') + '</div>';
  }

  function cardHtml(p) {
    var avail = isPropAvailable(p);
    return (
      '<article class="property-card' + (avail ? ' bento-featured' : '') + '" data-card-id="' + esc(p.id) + '">' +
        '<div class="card-head">' +
          '<h3 class="card-title">' + esc(p.name) + '</h3>' +
          '<span class="badge ' + (avail ? 'badge-available' : 'badge-occupied') + '">' +
            (avail ? 'KOSONG / SIAP HUNI' : 'SUDAH TERISI') + '</span>' +
        '</div>' +
        '<p class="card-meta">' + esc(p.area) + ' — ' + esc(p.address) + '</p>' +
        '<div class="card-price">' + esc(p.price) + '</div>' +
        '<p class="card-summary">' + esc(p.summary) + '</p>' +
        doorChipsHtml(p) +
        '<div class="card-actions">' +
          '<button type="button" class="btn btn-primary" data-open-id="' + esc(p.id) + '">Lihat Tur 3D</button>' +
          '<a class="btn btn-ghost" href="' + esc(Store.buildWhatsAppUrl(p, null)) +
            '" target="_blank" rel="noopener noreferrer">Chat WhatsApp</a>' +
        '</div>' +
      '</article>'
    );
  }

  function renderCards(shown) {
    var grid = $('property-grid');
    if (!grid) return;
    grid.innerHTML = shown.length
      ? shown.map(cardHtml).join('')
      : '<p class="hint">Tidak ada unit pada kategori filter ini.</p>';
    callModule('Motion', 'refresh');
  }

  function renderLanding() {
    if (!Store) return;
    var list = getProperties();
    var shown = filterProperties(list);
    renderHeaderAndStats(list);
    renderCards(shown);
    renderMapMarkers(shown);
  }

  /* ---------- Peta Leaflet ---------- */
  function initMap() {
    var box = $('map-container');
    if (!box || !window.L || state.map) return;
    state.map = window.L.map(box, { scrollWheelZoom: false }).setView([-6.35, 107.38], 10);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(state.map);
    state.markerLayer = window.L.layerGroup().addTo(state.map);

    /* Ukuran kartu bento bisa berubah setelah font/layout termuat. */
    if (window.ResizeObserver) {
      new window.ResizeObserver(function () {
        if (box.clientWidth && box.clientHeight) state.map.invalidateSize();
      }).observe(box);
    }
  }

  function renderMapMarkers(list) {
    if (!state.map || !state.markerLayer || !window.L) return;
    state.markerLayer.clearLayers();
    var bounds = [];

    list.forEach(function (p) {
      if (!hasCoords(p)) return;
      var avail = isPropAvailable(p);
      var color = avail ? '#34d399' : '#f43f5e';
      var icon = window.L.divIcon({
        className: '',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: '<span style="display:block;width:20px;height:20px;border-radius:50%;background:' + color +
          ';border:3px solid #0b1120;box-shadow:0 0 10px ' + color + '"></span>'
      });

      var popup = document.createElement('div');
      popup.innerHTML =
        '<strong>' + esc(p.name) + '</strong><br>' +
        '<span style="color:' + color + ';font-weight:700">' + (avail ? 'Kosong / Siap Huni' : 'Sudah Terisi') + '</span><br>' +
        '<small>' + esc(p.price) + '</small><br>' +
        '<div style="display:flex;gap:6px;margin-top:8px">' +
          '<button type="button" class="btn btn-primary" style="min-height:34px;padding:4px 10px;font-size:12px">Tur 3D</button>' +
          '<a class="btn btn-ghost" style="min-height:34px;padding:4px 10px;font-size:12px" href="' + esc(buildMapsUrl(p)) +
            '" target="_blank" rel="noopener noreferrer">Google Maps</a>' +
        '</div>';
      popup.querySelector('button').addEventListener('click', function () {
        openWalkthrough(p.id, null);
      });

      window.L.marker([p.lat, p.lng], { icon: icon, title: p.name })
        .bindPopup(popup)
        .addTo(state.markerLayer);
      bounds.push([p.lat, p.lng]);
    });

    if (bounds.length) state.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
  }

  /* ---------- Tur Virtual 3D ---------- */
  function getEngine() {
    return window.Vault3D && window.Vault3D.WalkthroughEngine;
  }

  function isTourOpen() {
    var view = $('walkthrough-view');
    return Boolean(view && !view.hidden);
  }

  function fallbackRoomLabel(prop, pct) {
    if (!prop) return '';
    var petakan = prop.category === 'petakan';
    if (pct < 20) return 'Tampak Depan & Lingkungan';
    if (pct < 45) return 'Ruang Tamu / Ruang Depan';
    if (pct < 68) {
      if (petakan) return 'Ruang Tengah / Kamar Tidur';
      return prop.bedroomSide === 'left' ? '2 Kamar Tidur (Sisi Kiri)' : '2 Kamar Tidur (Sisi Kanan)';
    }
    if (pct < 86) return prop.hasKitchen ? 'Area Dapur' : 'Area Cuci & Belakang';
    if (petakan) return 'Kamar Mandi Dalam';
    return prop.bathroomSide === 'back-left' ? 'Kamar Mandi (Kiri Belakang)' : 'Kamar Mandi (Kanan Belakang)';
  }

  function handleEngineProgress(info) {
    if (!state.currentProp || !info) return;
    var raw = info.pct || 0;
    var pct = Math.round(raw);
    if ($('scroll-percent')) $('scroll-percent').textContent = pct + '%';
    if ($('progress-bar')) $('progress-bar').style.width = raw + '%';
    if ($('scroll-hint')) $('scroll-hint').hidden = pct > 3;

    var wp = info.currentWaypoint;
    var label = (wp && wp.label && !/^Titik \d+$/i.test(wp.label))
      ? wp.label
      : fallbackRoomLabel(state.currentProp, raw);

    if ($('room-label')) $('room-label').textContent = label;
    if ($('room-detail')) {
      var doorInfo = hasDoors(state.currentProp) ? ' • Pintu ' + state.currentDoor : '';
      $('room-detail').textContent = state.currentProp.area + doorInfo;
    }
  }

  function updateWalkthroughHud() {
    var prop = state.currentProp;
    if (!prop) return;

    var doors = hasDoors(prop);
    var doorObj = doors
      ? prop.doors.filter(function (d) { return d.number === state.currentDoor; })[0]
      : null;
    var unitAvail = doorObj ? Boolean(prop.available && doorObj.available) : isPropAvailable(prop);
    var doorSuffix = doorObj ? ' • Pintu ' + doorObj.number : '';

    if ($('hud-property-name')) {
      $('hud-property-name').textContent = prop.name + (doorObj ? ' (Pintu ' + doorObj.number + ')' : '');
    }

    var selector = $('door-selector');
    if (selector) {
      selector.hidden = !doors;
      if (doors) {
        selector.querySelectorAll('.door-btn').forEach(function (btn) {
          var n = Number(btn.getAttribute('data-door'));
          var d = prop.doors.filter(function (x) { return x.number === n; })[0];
          btn.classList.toggle('is-active', n === state.currentDoor);
          btn.textContent = 'Pintu ' + n + (d && d.available && prop.available ? '' : ' (Terisi)');
        });
      }
    }

    if ($('cta-title')) $('cta-title').textContent = prop.name + doorSuffix;
    if ($('cta-price')) $('cta-price').textContent = prop.price;
    if ($('cta-status')) {
      $('cta-status').className = 'badge ' + (unitAvail ? 'badge-available' : 'badge-occupied');
      $('cta-status').textContent = unitAvail ? 'KOSONG / SIAP HUNI' : 'SUDAH TERISI';
    }
    if ($('cta-whatsapp')) {
      $('cta-whatsapp').href = Store.buildWhatsAppUrl(prop, doorObj ? doorObj.number : null);
    }
  }

  function loadCurrentScene() {
    var errEl = $('walkthrough-error');
    if (errEl) errEl.hidden = true;
    try {
      var engine = getEngine();
      if (!engine) throw new Error('WalkthroughEngine tidak tersedia.');
      if (!state.engineReady) {
        engine.init($('three-canvas-container'), handleEngineProgress);
        state.engineReady = true;
      }
      engine.loadProperty(state.currentProp, state.currentDoor);
      engine.setScrollProgress(0);
    } catch (err) {
      if (errEl) {
        errEl.textContent = 'Gagal memuat tampilan 3D: ' + err.message;
        errEl.hidden = false;
      }
    }
  }

  function openWalkthrough(propId, doorNumber) {
    var prop = Store.getProperty(propId);
    var landing = $('landing-view');
    var view = $('walkthrough-view');
    if (!prop || !landing || !view || isTourOpen()) return;

    state.landingScrollY = window.scrollY || 0;
    state.currentProp = prop;
    state.currentDoor = 1;
    if (hasDoors(prop)) {
      var requested = Number(doorNumber);
      var firstOpen = prop.doors.filter(function (d) { return d.available; })[0];
      state.currentDoor = requested || (firstOpen ? firstOpen.number : 1);
    }

    callModule('AmbientBg', 'pause');
    landing.hidden = true;
    view.hidden = false;
    document.body.classList.add('is-touring');
    jumpTo(0);

    updateWalkthroughHud();
    loadCurrentScene();

    if (window.history && window.history.pushState) {
      window.history.pushState({ vault3dTour: prop.id }, '');
    }
  }

  function closeWalkthrough() {
    state.closing = false;
    if (!isTourOpen()) return;

    var engine = getEngine();
    try {
      if (engine && engine.disposeScene) engine.disposeScene();
    } catch (err) {
      if (window.console) window.console.warn('disposeScene gagal:', err);
    }
    state.currentProp = null;
    $('walkthrough-view').hidden = true;
    $('landing-view').hidden = false;
    document.body.classList.remove('is-touring');
    callModule('AmbientBg', 'resume');

    if (state.map) state.map.invalidateSize();
    jumpTo(state.landingScrollY);
  }

  function requestCloseWalkthrough() {
    if (state.closing || !isTourOpen()) return;
    if (window.history && window.history.state && window.history.state.vault3dTour) {
      state.closing = true; /* cegah ketuk ganda mundur dua halaman */
      window.history.back();
    } else {
      closeWalkthrough();
    }
  }

  function syncScrollProgress() {
    state.ticking = false;
    var engine = getEngine();
    if (!isTourOpen() || !engine) return;
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    engine.setScrollProgress(Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)));
  }

  /* ---------- Keamanan PIN ---------- */
  function sha256Hex(text) {
    var subtle = window.crypto && window.crypto.subtle;
    if (!subtle || !window.TextEncoder) {
      return Promise.reject(new Error('SHA-256 butuh koneksi HTTPS atau localhost.'));
    }
    return subtle.digest('SHA-256', new window.TextEncoder().encode(text)).then(function (buffer) {
      return Array.prototype.map.call(new Uint8Array(buffer), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function isSha256(value) {
    return /^[a-f0-9]{64}$/i.test(String(value || ''));
  }

  function hashPin(pin) {
    var security = getModule('AdminSecurity');
    var job = security && typeof security.hashPin === 'function'
      ? Promise.resolve(security.hashPin(pin))
      : sha256Hex(pin);
    return job.then(function (hash) {
      if (typeof hash !== 'string' || hash.length < 4 || hash === pin) {
        throw new Error('hashPin tidak menghasilkan hash yang valid.');
      }
      return hash;
    });
  }

  function verifyPin(pin) {
    var stored = Store.getConfig().adminPin;
    var security = getModule('AdminSecurity');
    if (security && typeof security.verifyPin === 'function') {
      return Promise.resolve(security.verifyPin(pin, stored));
    }
    if (!isSha256(stored)) return Promise.resolve(pin === stored);
    return sha256Hex(pin).then(function (hash) { return hash === stored.toLowerCase(); });
  }

  /* Terima hasil boolean maupun objek. Apa pun selain "true" yang tegas dianggap gagal. */
  function readVerifyResult(result) {
    if (result === true) return { ok: true, lockMs: 0 };
    var out = { ok: false, lockMs: 0 };
    if (result && typeof result === 'object') {
      out.ok = result.ok === true || result.success === true || result.valid === true;
      var ms = Number(result.remainingMs || result.lockMs || result.retryAfterMs || 0);
      var sec = Number(result.remainingSeconds || result.retryAfter || 0);
      if (result.locked || result.lockedOut) out.lockMs = ms || (sec * 1000) || LOCK_MS;
    }
    return out;
  }

  function showLoginError(message) {
    var el = $('admin-login-error');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function lockRemainingMs() {
    return Math.max(0, state.lockUntil - Date.now());
  }

  function stopLockTimer() {
    if (state.lockTimer) window.clearInterval(state.lockTimer);
    state.lockTimer = null;
  }

  function refreshLockUi() {
    var left = lockRemainingMs();
    var btn = $('admin-login-btn');
    var input = $('admin-pin-input');
    if (btn) btn.disabled = left > 0;
    if (input) input.disabled = left > 0;

    if (left > 0) {
      showLoginError('Terlalu banyak percobaan. Coba lagi dalam ' + Math.ceil(left / 1000) + ' detik.');
      if (!state.lockTimer) state.lockTimer = window.setInterval(refreshLockUi, 500);
    } else if (state.lockTimer) {
      stopLockTimer();
      if ($('admin-login-error')) $('admin-login-error').hidden = true;
    }
  }

  function startLock(ms) {
    state.failCount = 0;
    state.lockUntil = Date.now() + ms;
    writeStorage(LOCK_KEY, String(state.lockUntil));
    refreshLockUi();
  }

  function handleAdminLogin() {
    if (state.verifying) return;
    if (lockRemainingMs() > 0) {
      refreshLockUi();
      return;
    }
    var input = $('admin-pin-input');
    var pin = input.value.trim();
    if (!pin) {
      showLoginError('Masukkan PIN.');
      return;
    }

    state.verifying = true;
    verifyPin(pin).then(function (result) {
      state.verifying = false;
      if ($('admin-modal').hidden) return;
      var outcome = readVerifyResult(result);

      if (outcome.ok) {
        state.failCount = 0;
        state.adminSession = true;
        input.value = '';
        $('admin-login-error').hidden = true;
        $('admin-login').hidden = true;
        $('admin-panel').hidden = false;
        renderAdminList();
        return;
      }

      input.value = '';
      state.failCount += 1;
      if (outcome.lockMs > 0 || state.failCount >= MAX_ATTEMPTS) {
        startLock(outcome.lockMs || LOCK_MS);
      } else {
        showLoginError('PIN salah. Sisa percobaan: ' + (MAX_ATTEMPTS - state.failCount) + '.');
      }
    }).catch(function (err) {
      state.verifying = false;
      showLoginError('Verifikasi PIN gagal: ' + err.message);
    });
  }

  /* ---------- Panel Admin ---------- */
  function setAdminStatus(message) {
    if ($('admin-status')) $('admin-status').textContent = message;
  }

  function renderAdminList() {
    var cfg = Store.getConfig();
    $('admin-wa-input').value = cfg.whatsappNumber || '';
    $('admin-pin-new').value = '';
    $('admin-export-output').hidden = true;
    setAdminStatus('');

    $('admin-property-list').innerHTML = cfg.properties.map(function (p) {
      var doorsEditor = '';
      if (hasDoors(p)) {
        doorsEditor = '<div class="door-list" style="margin-top:8px">' + p.doors.map(function (d) {
          return '<label class="switch">' +
            '<input type="checkbox" data-admin-door="' + esc(p.id) + ':' + d.number + '"' + (d.available ? ' checked' : '') + '>' +
            '<span>Pintu ' + d.number + ' Kosong</span>' +
          '</label>';
        }).join('') + '</div>';
      }

      return (
        '<div class="admin-row" data-admin-prop="' + esc(p.id) + '" style="display:block">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
            '<strong>' + esc(p.name) + '</strong>' +
            '<label class="switch">' +
              '<input type="checkbox" data-admin-avail="' + esc(p.id) + '"' + (p.available ? ' checked' : '') + '>' +
              '<span>Unit Kosong</span>' +
            '</label>' +
          '</div>' +
          doorsEditor +
          '<label>Harga Sewa</label>' +
          '<input type="text" data-admin-price="' + esc(p.id) + '" value="' + esc(p.price) + '">' +
          '<label>Link Share Loc Google Maps atau Koordinat (lat, lng)</label>' +
          '<input type="text" data-admin-loc="' + esc(p.id) + '" value="' + esc(p.lat + ', ' + p.lng) + '">' +
          '<label>Alamat</label>' +
          '<input type="text" data-admin-addr="' + esc(p.id) + '" value="' + esc(p.address) + '">' +
        '</div>'
      );
    }).join('');
  }

  function openAdminModal() {
    var modal = $('admin-modal');
    if (!modal || !modal.hidden || isTourOpen()) return;
    state.adminSession = false;
    $('admin-pin-input').value = '';
    $('admin-login-error').hidden = true;
    $('admin-login').hidden = false;
    $('admin-panel').hidden = true;
    modal.hidden = false;
    refreshLockUi();
    if (lockRemainingMs() === 0) $('admin-pin-input').focus();
  }

  function closeAdminModal() {
    var modal = $('admin-modal');
    if (!modal) return;
    modal.hidden = true;
    state.adminSession = false;
    stopLockTimer();
    if ($('admin-property-list')) $('admin-property-list').innerHTML = '';
    if ($('admin-export-output')) $('admin-export-output').value = '';
  }

  function collectAdminPatch() {
    var patch = { properties: [] };
    var errors = [];
    var list = $('admin-property-list');
    var rawWa = $('admin-wa-input').value.trim();
    var wa = Store.normalizePhone(rawWa);

    if (rawWa && !wa) errors.push('Format nomor WhatsApp tidak valid (gunakan 628... atau 08...).');
    if (wa) patch.whatsappNumber = wa;

    getProperties().forEach(function (p) {
      function field(attr) {
        return list.querySelector('[' + attr + '="' + p.id + '"]');
      }

      var unitChecked = field('data-admin-avail').checked;
      var item = {
        id: p.id,
        available: unitChecked,
        price: field('data-admin-price').value.trim(),
        address: field('data-admin-addr').value.trim()
      };

      var locText = field('data-admin-loc').value.trim();
      var coords = parseMapsLocation(locText);
      if (coords) {
        item.lat = coords.lat;
        item.lng = coords.lng;
      } else if (locText) {
        errors.push(p.name + ': koordinat tidak terbaca (link pendek maps.app.goo.gl harus dibuka dulu, lalu salin link panjangnya).');
      }

      if (hasDoors(p)) {
        var doorsChanged = false;
        item.doors = p.doors.map(function (d) {
          var cb = list.querySelector('[data-admin-door="' + p.id + ':' + d.number + '"]');
          var checked = cb ? cb.checked : d.available;
          if (checked !== d.available) doorsChanged = true;
          return { number: d.number, available: checked };
        });
        /* Sakelar unit yang diubah pengguna menang; jika tidak, ikuti perubahan pintu. */
        if (unitChecked === p.available && doorsChanged) {
          item.available = item.doors.some(function (d) { return d.available; });
        }
      }

      patch.properties.push(item);
    });

    return { patch: patch, errors: errors };
  }

  /* Mengembalikan Promise<boolean>: true bila perubahan sudah diterapkan. */
  function handleAdminSave() {
    if (!state.adminSession || state.saving) return Promise.resolve(false);

    var data = collectAdminPatch();
    var newPin = $('admin-pin-new').value.trim();
    if (newPin && newPin.length < 4) data.errors.push('PIN baru minimal 4 karakter.');
    if (data.errors.length) {
      setAdminStatus(data.errors.join(' '));
      return Promise.resolve(false);
    }

    state.saving = true;
    var pinJob = newPin ? hashPin(newPin) : Promise.resolve(null);
    return pinJob.then(function (hash) {
      state.saving = false;
      if (!state.adminSession) return false;
      if (hash) data.patch.adminPin = hash;
      var persisted = Store.saveConfig(data.patch);
      renderLanding();
      renderAdminList();
      setAdminStatus(persisted
        ? 'Perubahan berhasil disimpan di browser ini.'
        : 'Perubahan diterapkan, tetapi browser menolak menyimpan permanen.');
      return true;
    }).catch(function (err) {
      state.saving = false;
      setAdminStatus('Gagal menyimpan: ' + err.message);
      return false;
    });
  }

  function handleAdminExport() {
    handleAdminSave().then(function (saved) {
      if (!saved) return;
      var out = $('admin-export-output');
      out.value = Store.exportJson();
      out.hidden = false;
      out.select();
      var manual = 'Silakan salin JSON dari kotak di atas.';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out.value).then(function () {
          setAdminStatus('JSON disalin. Tempel ke Vault3D.DEFAULT_CONFIG di properties-data.js lalu push.');
        }, function () {
          setAdminStatus(manual);
        });
      } else {
        setAdminStatus(manual);
      }
    });
  }

  function handleAdminReset() {
    if (!state.adminSession) return;
    if (!window.confirm('Kembalikan semua pengaturan Admin ke bawaan properties-data.js? PIN juga kembali ke bawaan.')) return;
    Store.resetConfig();
    renderLanding();
    renderAdminList();
    setAdminStatus('Pengaturan dikembalikan ke bawaan.');
  }

  /* ---------- Pemicu rahasia Admin ---------- */
  function bindFallbackTrigger(el) {
    var taps = [];
    el.addEventListener('click', function () {
      var now = Date.now();
      taps = taps.filter(function (t) { return now - t <= TAP_WINDOW_MS; });
      taps.push(now);
      if (taps.length >= TAP_COUNT) {
        taps = [];
        openAdminModal();
      }
    });
  }

  function bindSecretAdmin() {
    var el = $('secret-owner-trigger') || $('hero-owner-name');
    if (!el) return;
    el.style.userSelect = 'none';
    el.style.webkitUserSelect = 'none';
    el.style.touchAction = 'manipulation';

    var security = getModule('AdminSecurity');
    if (security && typeof security.bindSecretTrigger === 'function') {
      try {
        security.bindSecretTrigger(openAdminModal);
        return;
      } catch (err) {
        if (window.console) window.console.warn('bindSecretTrigger gagal:', err);
      }
    }
    bindFallbackTrigger(el);
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    on($('theme-toggle-btn'), 'click', function () {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
    });

    on($('filter-bar'), 'click', function (e) {
      var btn = e.target.closest('[data-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-filter');
      $('filter-bar').querySelectorAll('[data-filter]').forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      renderLanding();
    });

    on($('property-grid'), 'click', function (e) {
      if (e.target.closest('a')) return;
      var trigger = e.target.closest('[data-open-id]');
      if (trigger) {
        openWalkthrough(trigger.getAttribute('data-open-id'), trigger.getAttribute('data-open-door'));
        return;
      }
      var card = e.target.closest('[data-card-id]');
      if (card) openWalkthrough(card.getAttribute('data-card-id'), null);
    });

    on($('btn-back'), 'click', requestCloseWalkthrough);

    on($('door-selector'), 'click', function (e) {
      var btn = e.target.closest('[data-door]');
      if (!btn || !state.currentProp) return;
      var nextDoor = Number(btn.getAttribute('data-door'));
      if (nextDoor === state.currentDoor) return;
      state.currentDoor = nextDoor;
      jumpTo(0);
      updateWalkthroughHud();
      loadCurrentScene();
    });

    on($('admin-close-btn'), 'click', closeAdminModal);
    on($('admin-login-btn'), 'click', handleAdminLogin);
    on($('admin-pin-input'), 'keydown', function (e) {
      if (e.key === 'Enter') handleAdminLogin();
    });
    on($('admin-save-btn'), 'click', handleAdminSave);
    on($('admin-export-btn'), 'click', handleAdminExport);
    on($('admin-reset-btn'), 'click', handleAdminReset);
    on($('admin-modal'), 'click', function (e) {
      if (e.target === $('admin-modal')) closeAdminModal();
    });
    on(document, 'keydown', function (e) {
      if (e.key === 'Escape' && $('admin-modal') && !$('admin-modal').hidden) closeAdminModal();
    });

    window.addEventListener('scroll', function () {
      if (state.ticking || !isTourOpen()) return;
      state.ticking = true;
      window.requestAnimationFrame(syncScrollProgress);
    }, { passive: true });

    window.addEventListener('popstate', closeWalkthrough);
  }

  function boot() {
    if (!Store) {
      var grid = $('property-grid');
      if (grid) grid.innerHTML = '<p class="hint">Data properti gagal dimuat. Muat ulang halaman.</p>';
      return;
    }
    if (window.history && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    state.lockUntil = Number(readStorage(LOCK_KEY)) || 0;
    applyTheme(resolveInitialTheme(), false);
    initMap();
    bindSecretAdmin();
    bindEvents();
    renderLanding();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window, document);
