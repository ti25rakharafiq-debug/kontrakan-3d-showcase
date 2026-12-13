/**
 * properties-data.js
 * Sumber data tunggal + penyimpanan lokal untuk Vault3D.
 * Harus dimuat PERTAMA, sebelum scene-*.js, walkthrough-engine.js, dan app-ui.js.
 *
 * Catatan: perubahan lewat menu Admin hanya tersimpan di browser yang dipakai (localStorage).
 * Agar berlaku untuk semua pengunjung, ubah DEFAULT_CONFIG di file ini lalu push ulang.
 * PIN admin berada di sisi klien, jadi hanya pembatas tampilan, bukan pengaman data.
 *
 * v2.0:
 *  - adminPinHash : SHA-256 (64 heksadesimal) dari PIN. Jika terisi, adminPin diabaikan (null).
 *                   Buat dengan Vault3D.AdminSecurity.hashPin('PIN-baru').
 *  - themeDefault : "dark" atau "light".
 */
(function (window) {
  'use strict';

  var Vault3D = (window.Vault3D = window.Vault3D || {});
  Vault3D.SceneBuilders = Vault3D.SceneBuilders || {};

  Vault3D.DEFAULT_CONFIG = {
    ownerName: "Bapak Deni Priatno",
    creatorNote: "Website resmi informasi & tur virtual 3D kontrakan milik Bapak Deni Priatno. Dibuat oleh putranya untuk memudahkan calon penyewa melihat langsung tata ruang, lingkungan, dan ketersediaan unit secara transparan.",
    whatsappNumber: "6281200000000",
    adminPin: "1234",
    adminPinHash: "",
    themeDefault: "dark",
    properties: [
      {
        id: "palem-kondang-asri",
        name: "Rumah Palem Kondang Asri",
        category: "rumah",
        area: "Karawang",
        address: "Perumahan Palem Kondang Asri, Karawang Timur, Karawang",
        lat: -6.3265,
        lng: 107.3372,
        price: "Rp 1.300.000 / bulan",
        available: true,
        bedroomSide: "right",
        bathroomSide: "back-left",
        hasKitchen: true,
        doors: null,
        summary: "1 Unit Rumah Satuan • Carport luas berkanopi • Ruang Tamu • 2 Kamar Tidur (sisi kanan) • Dapur • Kamar Mandi (kiri belakang)"
      },
      {
        id: "rumah-kosambi",
        name: "Rumah Kosambi",
        category: "rumah",
        area: "Kosambi, Karawang",
        address: "Kawasan Perumahan Kosambi, Klari, Karawang",
        lat: -6.3492,
        lng: 107.3755,
        price: "Rp 1.200.000 / bulan",
        available: true,
        bedroomSide: "left",
        bathroomSide: "back-right",
        hasKitchen: true,
        doors: null,
        summary: "1 Unit Rumah Satuan • Teras depan • Ruang Tamu • 2 Kamar Tidur (sisi kiri) • Dapur & Kamar Mandi (kanan belakang)"
      },
      {
        id: "petakan-tuparev",
        name: "Kontrakan Petakan Tuparev (4 Pintu)",
        category: "petakan",
        area: "Tuparev, Karawang",
        address: "Jl. Tuparev (Belakang area Toko Baru), Karawang",
        lat: -6.3058,
        lng: 107.3014,
        price: "Rp 750.000 / bulan",
        available: true,
        bedroomSide: "inline",
        bathroomSide: "back-inline",
        hasKitchen: false,
        doors: [
          { number: 1, available: true },
          { number: 2, available: true },
          { number: 3, available: false },
          { number: 4, available: true }
        ],
        summary: "Kontrakan Petakan 4 Pintu • 3 Petak per pintu (Ruang Depan, Ruang Tengah, Kamar Mandi Dalam)"
      },
      {
        id: "petakan-kosambi",
        name: "Kontrakan Petakan Stasiun Kosambi (4 Pintu + Dapur)",
        category: "petakan",
        area: "Stasiun Kosambi, Karawang",
        address: "Dekat Stasiun Kosambi, Klari, Karawang",
        lat: -6.3524,
        lng: 107.3818,
        price: "Rp 850.000 / bulan",
        available: true,
        bedroomSide: "inline",
        bathroomSide: "back-inline",
        hasKitchen: true,
        doors: [
          { number: 1, available: true },
          { number: 2, available: true },
          { number: 3, available: true },
          { number: 4, available: false }
        ],
        summary: "Kontrakan Petakan 4 Pintu • 3 Petak + Dapur Kecil & Kamar Mandi Dalam • Teras & pagar depan"
      },
      {
        id: "rumah-banjar-ciamis",
        name: "Rumah Banjar, Ciamis",
        category: "rumah",
        area: "Banjar, Ciamis (Perbatasan Jateng)",
        address: "Perumahan dekat Jalan Nasional, Kota Banjar, Ciamis, Jawa Barat",
        lat: -7.3746,
        lng: 108.5341,
        price: "Rp 1.100.000 / bulan",
        available: false,
        bedroomSide: "left",
        bathroomSide: "back-right",
        hasKitchen: true,
        doors: null,
        summary: "1 Unit Rumah Satuan • Akses dekat Jalan Nasional • Ruang Tamu • 2 Kamar Tidur (sisi kiri) • Dapur & Kamar Mandi (kanan belakang)"
      }
    ]
  };

  var STORAGE_KEY = 'vault3d.kontrakan.config.v1';
  var FACTORY_PIN = '1234';
  var memoryConfig = null;
  var storageBroken = false;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isText(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function normalizePhone(value) {
    var digits = String(value || '').replace(/\D/g, '');
    if (digits.charAt(0) === '0') digits = '62' + digits.slice(1);
    else if (digits.charAt(0) === '8') digits = '62' + digits;
    return /^62\d{8,13}$/.test(digits) ? digits : '';
  }

  function normalizeHash(value) {
    var hex = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return /^[0-9a-f]{64}$/.test(hex) ? hex : '';
  }

  /* Bila hash aktif, PIN teks biasa dimatikan agar PIN lama tidak ikut berlaku. */
  function sealPin(config) {
    config.adminPinHash = normalizeHash(config.adminPinHash);
    if (config.adminPinHash) config.adminPin = null;
    return config;
  }

  /* Menimpa hanya field yang boleh diedit dan valid. Struktur denah tetap dari base. */
  function merge(base, patch) {
    var result = sealPin(clone(base));
    if (!patch || typeof patch !== 'object') return result;

    if (isText(patch.ownerName)) result.ownerName = patch.ownerName.trim();
    if (isText(patch.creatorNote)) result.creatorNote = patch.creatorNote.trim();
    if (normalizePhone(patch.whatsappNumber)) result.whatsappNumber = normalizePhone(patch.whatsappNumber);
    /* Hash menang atas PIN teks. PIN teks baru (selain bawaan) menghapus hash lama. */
    if (normalizeHash(patch.adminPinHash)) {
      result.adminPinHash = normalizeHash(patch.adminPinHash);
      result.adminPin = null;
    } else if (isText(patch.adminPin) && patch.adminPin.trim().length >= 4) {
      if (!result.adminPinHash || patch.adminPin.trim() !== FACTORY_PIN) {
        result.adminPin = patch.adminPin.trim();
        result.adminPinHash = '';
      }
    }
    if (patch.themeDefault === 'dark' || patch.themeDefault === 'light') result.themeDefault = patch.themeDefault;

    if (!Array.isArray(patch.properties)) return result;

    result.properties.forEach(function (property) {
      var over = patch.properties.filter(function (p) { return p && p.id === property.id; })[0];
      if (!over) return;

      ['name', 'area', 'address', 'price', 'summary'].forEach(function (key) {
        if (isText(over[key])) property[key] = over[key].trim();
      });
      ['lat', 'lng'].forEach(function (key) {
        if (typeof over[key] === 'number' && isFinite(over[key])) property[key] = over[key];
      });
      if (typeof over.available === 'boolean') property.available = over.available;

      if (property.doors && Array.isArray(over.doors)) {
        property.doors.forEach(function (door) {
          var match = over.doors.filter(function (d) { return d && d.number === door.number; })[0];
          if (match && typeof match.available === 'boolean') door.available = match.available;
        });
      }
    });

    return result;
  }

  function readStored() {
    if (storageBroken) return memoryConfig;
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : memoryConfig;
    } catch (error) {
      return memoryConfig;
    }
  }

  function emitChange(config) {
    if (typeof window.CustomEvent !== 'function' || !window.dispatchEvent) return;
    window.dispatchEvent(new window.CustomEvent('vault3d:config-changed', { detail: clone(config) }));
  }

  function getConfig() {
    return merge(Vault3D.DEFAULT_CONFIG, readStored());
  }

  /* Menerima config penuh atau sebagian. Return true jika tersimpan permanen di browser. */
  function saveConfig(cfg) {
    var next = merge(getConfig(), cfg);
    var persisted = true;
    memoryConfig = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      storageBroken = false;
    } catch (error) {
      storageBroken = true;
      persisted = false;
    }
    emitChange(next);
    return persisted;
  }

  function resetConfig() {
    memoryConfig = null;
    storageBroken = false;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      storageBroken = true;
    }
    var defaults = merge(Vault3D.DEFAULT_CONFIG, null);
    emitChange(defaults);
    return defaults;
  }

  /* PIN dan hash PIN sengaja tidak ikut diekspor (hash PIN pendek mudah ditebak). */
  function exportJson() {
    var data = getConfig();
    delete data.adminPin;
    delete data.adminPinHash;
    return JSON.stringify(data, null, 2);
  }

  function getProperty(id) {
    return getConfig().properties.filter(function (p) { return p.id === id; })[0] || null;
  }

  function isAvailable(property) {
    if (!property || !property.available) return false;
    if (!property.doors) return true;
    return property.doors.some(function (d) { return d.available; });
  }

  function buildWhatsAppUrl(property, doorNumber) {
    var config = getConfig();
    var unit = typeof property === 'string' ? getProperty(property) : property;
    var lines = [
      'Halo ' + config.ownerName + ',',
      'Saya melihat website tur virtual 3D kontrakan Bapak.'
    ];

    if (!unit) {
      lines.push('Boleh saya tahu unit mana yang saat ini kosong?');
    } else {
      var door = unit.doors
        ? unit.doors.filter(function (d) { return d.number === Number(doorNumber); })[0]
        : null;

      lines.push('');
      lines.push('Unit: ' + unit.name + (door ? ' - Pintu ' + door.number : ''));
      lines.push('Alamat: ' + unit.address);
      lines.push('Harga tertera: ' + unit.price);
      lines.push('');

      if (door && unit.available && door.available) {
        lines.push('Apakah Pintu ' + door.number + ' masih kosong? Saya ingin menjadwalkan survei.');
      } else if (door && isAvailable(unit)) {
        lines.push('Saya lihat Pintu ' + door.number + ' sudah terisi. Apakah pintu lain masih kosong dan bisa saya survei?');
      } else if (isAvailable(unit)) {
        if (unit.doors) {
          var vacant = unit.doors.filter(function (d) { return d.available; })
            .map(function (d) { return d.number; });
          lines.push('Di website tertera pintu kosong: ' + vacant.join(', ') + '.');
        }
        lines.push('Apakah unit ini masih tersedia? Saya ingin menjadwalkan survei.');
      } else {
        lines.push('Saya lihat unit ini sudah terisi. Kira-kira kapan akan tersedia lagi, atau adakah unit lain yang kosong?');
      }
    }

    lines.push('Terima kasih.');

    var phone = normalizePhone(config.whatsappNumber);
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(lines.join('\n'));
  }

  Vault3D.Store = {
    getConfig: getConfig,
    saveConfig: saveConfig,
    resetConfig: resetConfig,
    exportJson: exportJson,
    buildWhatsAppUrl: buildWhatsAppUrl,
    getProperty: getProperty,
    isAvailable: isAvailable,
    normalizePhone: normalizePhone
  };
})(window);
