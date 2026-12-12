/* app-ui.js — Penghubung UI (index.html + styles.css), Leaflet Map, WalkthroughEngine, dan Admin Store */
(function (window, document) {
  'use strict';

  var V = window.Vault3D || {};
  var Store = V.Store;
  var Engine = V.WalkthroughEngine;

  var state = {
    filter: 'all',
    map: null,
    markerLayer: null,
    engineReady: false,
    currentProp: null,
    currentDoor: 1,
    landingScrollY: 0,
    ticking: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function getProperties() {
    return Store ? Store.getConfig().properties : [];
  }

  function isPropAvailable(prop) {
    return Store ? Store.isAvailable(prop) : Boolean(prop && prop.available);
  }

  function countAvailableUnits(list) {
    var total = 0;
    list.forEach(function (p) {
      if (!p.available) return;
      if (Array.isArray(p.doors) && p.doors.length) {
        total += p.doors.filter(function (d) { return d.available; }).length;
      } else {
        total += 1;
      }
    });
    return total;
  }

  function buildMapsUrl(prop) {
    if (typeof prop.lat === 'number' && typeof prop.lng === 'number' && isFinite(prop.lat) && isFinite(prop.lng)) {
      return 'https://www.google.com/maps?q=' + prop.lat + ',' + prop.lng;
    }
    return 'https://www.google.com/maps?q=' + encodeURIComponent(prop.address || prop.name);
  }

  function parseMapsLocation(input) {
    var s = String(input || '').trim();
    if (!s) return null;
    try { s = decodeURIComponent(s); } catch (e) {}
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
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          return { lat: lat, lng: lng };
        }
      }
    }
    return null;
  }

  /* ---------- Landing Page & Filter ---------- */
  function renderHeaderAndStats(list) {
    var cfg = Store.getConfig();
    if ($('hero-owner-name')) $('hero-owner-name').textContent = cfg.ownerName;
    if ($('hero-creator-note')) $('hero-creator-note').textContent = cfg.creatorNote;
    if ($('stat-total')) $('stat-total').textContent = String(list.length);
    if ($('stat-available')) $('stat-available').textContent = String(countAvailableUnits(list));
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

  function renderCards(shown) {
    var grid = $('property-grid');
    if (!grid) return;
    if (!shown.length) {
      grid.innerHTML = '<p class="hint">Tidak ada unit pada kategori filter ini.</p>';
      return;
    }

    grid.innerHTML = shown.map(function (p) {
      var avail = isPropAvailable(p);
      var badgeHtml = '<span class="badge ' + (avail ? 'badge-available' : 'badge-occupied') + '">' +
        (avail ? 'KOSONG / SIAP HUNI' : 'SUDAH TERISI') + '</span>';

      var doorsHtml = '';
      if (Array.isArray(p.doors) && p.doors.length) {
        doorsHtml = '<div class="door-list">' + p.doors.map(function (d) {
          var dAvail = p.available && d.available;
          return '<button type="button" class="door-chip ' + (dAvail ? 'available' : 'occupied') +
            '" data-open-id="' + esc(p.id) + '" data-open-door="' + d.number + '">' +
            'Pintu ' + d.number + ' • ' + (dAvail ? 'Kosong' : 'Terisi') + '</button>';
        }).join('') + '</div>';
      }

      var waHref = Store.buildWhatsAppUrl(p, null);

      return (
        '<article class="property-card" data-card-id="' + esc(p.id) + '">' +
          '<div class="card-head">' +
            '<h3 class="card-title">' + esc(p.name) + '</h3>' +
            badgeHtml +
          '</div>' +
          '<p class="card-meta">' + esc(p.area) + ' — ' + esc(p.address) + '</p>' +
          '<div class="card-price">' + esc(p.price) + '</div>' +
          '<p class="card-summary">' + esc(p.summary) + '</p>' +
          doorsHtml +
          '<div class="card-actions">' +
            '<button type="button" class="btn btn-primary" data-open-id="' + esc(p.id) + '">Lihat Tur 3D</button>' +
            '<a class="btn btn-ghost" href="' + esc(waHref) + '" target="_blank" rel="noopener noreferrer">Chat WhatsApp</a>' +
          '</div>' +
        '</article>'
      );
    }).join('');
  }

  function renderLanding() {
    var list = getProperties();
    renderHeaderAndStats(list);
    var shown = filterProperties(list);
    renderCards(shown);
    renderMapMarkers(shown);
  }

  /* ---------- Peta Leaflet ---------- */
  function initMap() {
    var box = $('map-container');
    if (!box || !window.L || state.map) return;
    state.map = window.L.map('map-container', { scrollWheelZoom: false }).setView([-6.35, 107.38], 10);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(state.map);
    state.markerLayer = window.L.layerGroup().addTo(state.map);
  }

  function renderMapMarkers(list) {
    if (!state.map || !state.markerLayer || !window.L) return;
    state.markerLayer.clearLayers();
    var bounds = [];

    list.forEach(function (p) {
      if (typeof p.lat !== 'number' || typeof p.lng !== 'number' || !isFinite(p.lat) || !isFinite(p.lng)) return;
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
          '<a class="btn btn-ghost" style="min-height:34px;padding:4px 10px;font-size:12px" href="' + esc(buildMapsUrl(p)) + '" target="_blank" rel="noopener noreferrer">Google Maps</a>' +
        '</div>';
      popup.querySelector('button').addEventListener('click', function () {
        openWalkthrough(p.id, 1);
      });

      window.L.marker([p.lat, p.lng], { icon: icon, title: p.name })
        .bindPopup(popup)
        .addTo(state.markerLayer);
      bounds.push([p.lat, p.lng]);
    });

    if (bounds.length) {
      state.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }

  /* ---------- Tur Virtual 3D ---------- */
  function fallbackRoomLabel(prop, pct) {
    if (pct < 20) return 'Tampak Depan & Lingkungan';
    if (pct < 45) return 'Ruang Tamu / Ruang Depan';
    if (pct < 68) {
      if (prop.category === 'petakan') return 'Ruang Tengah / Kamar Tidur';
      return prop.bedroomSide === 'left' ? '2 Kamar Tidur (Sisi Kiri)' : '2 Kamar Tidur (Sisi Kanan)';
    }
    if (pct < 86) {
      return prop.hasKitchen ? 'Area Dapur' : 'Area Cuci & Belakang';
    }
    if (prop.category === 'petakan') return 'Kamar Mandi Dalam';
    return prop.bathroomSide === 'back-left' ? 'Kamar Mandi (Kiri Belakang)' : 'Kamar Mandi (Kanan Belakang)';
  }

  function handleEngineProgress(info) {
    var pct = Math.round(info.pct || 0);
    if ($('scroll-percent')) $('scroll-percent').textContent = pct + '%';
    if ($('progress-bar')) $('progress-bar').style.width = (info.pct || 0) + '%';
    if ($('scroll-hint')) $('scroll-hint').hidden = pct > 3;

    var wp = info.currentWaypoint;
    var label = (wp && wp.label && !/^Titik \d+$/i.test(wp.label))
      ? wp.label
      : fallbackRoomLabel(state.currentProp, info.pct || 0);

    if ($('room-label')) $('room-label').textContent = label;
    if ($('room-detail') && state.currentProp) {
      var doorInfo = state.currentProp.doors ? ' • Pintu ' + state.currentDoor : '';
      $('room-detail').textContent = state.currentProp.area + doorInfo;
    }
  }

  function updateWalkthroughHud() {
    var prop = state.currentProp;
    if (!prop) return;

    var hasDoors = Array.isArray(prop.doors) && prop.doors.length > 0;
    var doorObj = hasDoors
      ? prop.doors.filter(function (d) { return d.number === state.currentDoor; })[0]
      : null;
    var unitAvail = doorObj ? (prop.available && doorObj.available) : isPropAvailable(prop);

    if ($('hud-property-name')) {
      $('hud-property-name').textContent = prop.name + (doorObj ? ' (Pintu ' + doorObj.number + ')' : '');
    }

    var doorSel = $('door-selector');
    if (doorSel) {
      doorSel.hidden = !hasDoors;
      if (hasDoors) {
        doorSel.querySelectorAll('.door-btn').forEach(function (btn) {
          var n = Number(btn.getAttribute('data-door'));
          var d = prop.doors.filter(function (x) { return x.number === n; })[0];
          btn.classList.toggle('is-active', n === state.currentDoor);
          btn.textContent = 'Pintu ' + n + (d && d.available && prop.available ? '' : ' (Terisi)');
        });
      }
    }

    if ($('cta-title')) {
      $('cta-title').textContent = prop.name + (doorObj ? ' • Pintu ' + doorObj.number : '');
    }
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
      if (!Engine) throw new Error('WalkthroughEngine tidak tersedia.');
      if (!state.engineReady) {
        Engine.init($('three-canvas-container'), handleEngineProgress);
        state.engineReady = true;
      }
      Engine.loadProperty(state.currentProp, state.currentDoor);
      Engine.setScrollProgress(0);
    } catch (err) {
      if (errEl) {
        errEl.textContent = 'Gagal memuat tampilan 3D: ' + err.message;
        errEl.hidden = false;
      }
    }
  }

  function openWalkthrough(propId, doorNumber) {
    var prop = Store.getProperty(propId);
    if (!prop) return;

    state.landingScrollY = window.scrollY || 0;
    state.currentProp = prop;
    if (Array.isArray(prop.doors) && prop.doors.length) {
      var requested = Number(doorNumber);
      var firstOpen = prop.doors.filter(function (d) { return d.available; })[0];
      state.currentDoor = requested || (firstOpen ? firstOpen.number : 1);
    } else {
      state.currentDoor = 1;
    }

    $('landing-view').hidden = true;
    $('walkthrough-view').hidden = false;
    window.scrollTo(0, 0);

    updateWalkthroughHud();
    loadCurrentScene();

    if (window.history && window.history.pushState) {
      window.history.pushState({ vault3dTour: prop.id }, '');
    }
  }

  function closeWalkthrough() {
    if ($('walkthrough-view').hidden) return;
    if (Engine && Engine.disposeScene) Engine.disposeScene();
    state.currentProp = null;
    $('walkthrough-view').hidden = true;
    $('landing-view').hidden = false;
    renderLanding();
    if (state.map) state.map.invalidateSize();
    window.scrollTo(0, state.landingScrollY);
  }

  function syncScrollProgress() {
    state.ticking = false;
    if ($('walkthrough-view').hidden || !Engine) return;
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var pct = Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100));
    Engine.setScrollProgress(pct);
  }

  /* ---------- Menu Admin ---------- */
  function renderAdminList() {
    var cfg = Store.getConfig();
    $('admin-wa-input').value = cfg.whatsappNumber || '';
    $('admin-pin-new').value = '';
    $('admin-export-output').hidden = true;
    $('admin-status').textContent = '';

    $('admin-property-list').innerHTML = cfg.properties.map(function (p) {
      var doorsEditor = '';
      if (Array.isArray(p.doors) && p.doors.length) {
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
    $('admin-pin-input').value = '';
    $('admin-login-error').hidden = true;
    $('admin-login').hidden = false;
    $('admin-panel').hidden = true;
    $('admin-modal').hidden = false;
    $('admin-pin-input').focus();
  }

  function closeAdminModal() {
    $('admin-modal').hidden = true;
  }

  function handleAdminLogin() {
    var pin = $('admin-pin-input').value.trim();
    if (pin === Store.getConfig().adminPin) {
      $('admin-login-error').hidden = true;
      $('admin-login').hidden = true;
      $('admin-panel').hidden = false;
      renderAdminList();
    } else {
      $('admin-login-error').hidden = false;
    }
  }

  function handleAdminSave() {
    var patch = { properties: [] };
    var rawWa = $('admin-wa-input').value.trim();
    var normalizedWa = Store.normalizePhone(rawWa);
    if (rawWa && !normalizedWa) {
      $('admin-status').textContent = 'Format nomor WhatsApp tidak valid (gunakan 628... atau 08...).';
      return;
    }
    if (normalizedWa) patch.whatsappNumber = normalizedWa;

    var newPin = $('admin-pin-new').value.trim();
    if (newPin) {
      if (newPin.length < 4) {
        $('admin-status').textContent = 'PIN baru minimal 4 karakter.';
        return;
      }
      patch.adminPin = newPin;
    }

    var errors = [];
    getProperties().forEach(function (p) {
      var item = {
        id: p.id,
        available: $('admin-property-list').querySelector('[data-admin-avail="' + p.id + '"]').checked,
        price: $('admin-property-list').querySelector('[data-admin-price="' + p.id + '"]').value.trim(),
        address: $('admin-property-list').querySelector('[data-admin-addr="' + p.id + '"]').value.trim()
      };

      var locText = $('admin-property-list').querySelector('[data-admin-loc="' + p.id + '"]').value.trim();
      var coords = parseMapsLocation(locText);
      if (coords) {
        item.lat = coords.lat;
        item.lng = coords.lng;
      } else if (locText) {
        errors.push(p.name + ': koordinat Google Maps tidak terbaca.');
      }

      if (Array.isArray(p.doors) && p.doors.length) {
        item.doors = p.doors.map(function (d) {
          var cb = $('admin-property-list').querySelector('[data-admin-door="' + p.id + ':' + d.number + '"]');
          return { number: d.number, available: cb ? cb.checked : d.available };
        });
        item.available = item.doors.some(function (d) { return d.available; });
      }

      patch.properties.push(item);
    });

    if (errors.length) {
      $('admin-status').textContent = errors.join(' ');
      return;
    }

    Store.saveConfig(patch);
    renderLanding();
    renderAdminList();
    $('admin-status').textContent = 'Perubahan berhasil disimpan di browser ini.';
  }

  function handleAdminExport() {
    handleAdminSave();
    var out = $('admin-export-output');
    out.value = Store.exportJson();
    out.hidden = false;
    out.select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(out.value).then(function () {
        $('admin-status').textContent = 'JSON berhasil disalin. Tempel ke Vault3D.DEFAULT_CONFIG di properties-data.js lalu push.';
      });
    } else {
      $('admin-status').textContent = 'Silakan salin JSON dari kotak di atas.';
    }
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    $('filter-bar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-filter');
      $('filter-bar').querySelectorAll('.filter-btn').forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      renderLanding();
    });

    $('property-grid').addEventListener('click', function (e) {
      if (e.target.closest('a')) return;
      var trigger = e.target.closest('[data-open-id]');
      if (trigger) {
        openWalkthrough(trigger.getAttribute('data-open-id'), trigger.getAttribute('data-open-door'));
        return;
      }
      var card = e.target.closest('[data-card-id]');
      if (card) openWalkthrough(card.getAttribute('data-card-id'), 1);
    });

    $('btn-back').addEventListener('click', function () {
      if (window.history && window.history.state && window.history.state.vault3dTour) {
        window.history.back();
      } else {
        closeWalkthrough();
      }
    });

    $('door-selector').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-door]');
      if (!btn || !state.currentProp) return;
      var nextDoor = Number(btn.getAttribute('data-door'));
      if (nextDoor === state.currentDoor) return;
      state.currentDoor = nextDoor;
      window.scrollTo(0, 0);
      updateWalkthroughHud();
      loadCurrentScene();
    });

    $('admin-open-btn').addEventListener('click', openAdminModal);
    $('admin-close-btn').addEventListener('click', closeAdminModal);
    $('admin-login-btn').addEventListener('click', handleAdminLogin);
    $('admin-pin-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') handleAdminLogin();
    });
    $('admin-save-btn').addEventListener('click', handleAdminSave);
    $('admin-export-btn').addEventListener('click', handleAdminExport);
    $('admin-reset-btn').addEventListener('click', function () {
      if (!window.confirm('Kembalikan semua pengaturan Admin ke bawaan properties-data.js?')) return;
      Store.resetConfig();
      renderLanding();
      renderAdminList();
      $('admin-status').textContent = 'Pengaturan dikembalikan ke bawaan.';
    });

    window.addEventListener('scroll', function () {
      if (state.ticking) return;
      state.ticking = true;
      window.requestAnimationFrame(syncScrollProgress);
    }, { passive: true });

    window.addEventListener('popstate', closeWalkthrough);
  }

  function boot() {
    initMap();
    bindEvents();
    renderLanding();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window, document);
