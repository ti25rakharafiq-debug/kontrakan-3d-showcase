/**
 * admin-security.js
 * Vault3D Admin Security  (window.Vault3D.AdminSecurity)
 * Muat SESUDAH properties-data.js dan SEBELUM app-ui.js.
 *
 *  - Pemicu tersembunyi: 5 ketukan pada #secret-owner-trigger dalam 2,5 detik.
 *  - Verifikasi PIN SHA-256 (Web Crypto, dengan cadangan JavaScript murni yang hasilnya identik).
 *  - 3 kali salah berturut-turut: form terkunci 60 detik, tetap berlaku setelah halaman dimuat ulang.
 *
 * Batasan: semua ini berjalan di browser, jadi hanya pembatas tampilan, bukan pengaman data.
 */
(function (window, document) {
  'use strict';

  const Vault3D = (window.Vault3D = window.Vault3D || {});

  const TRIGGER_SELECTOR = '#secret-owner-trigger';
  const TAPS_REQUIRED = 5;
  const TAP_WINDOW_MS = 2500;
  const MAX_FAILS = 3;
  const LOCK_MS = 60000;
  const LOCK_KEY = 'vault3d.kontrakan.adminlock.v1';
  const DEFAULT_PIN = '1234';
  const MIN_PIN_LENGTH = 4;

  const $ = (id) => document.getElementById(id);

  /* ---------- SHA-256 ---------- */
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function utf8Bytes(text) {
    const binary = unescape(encodeURIComponent(text));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function toHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Fallback(bytes) {
    const total = Math.ceil((bytes.length + 9) / 64) * 64;
    const data = new Uint8Array(total);
    data.set(bytes);
    data[bytes.length] = 0x80;

    const view = new DataView(data.buffer);
    view.setUint32(total - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(total - 4, (bytes.length << 3) >>> 0);

    const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);

    for (let offset = 0; offset < total; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
      }

      let [a, b, c, d, e, f, g, h] = hash;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }

      [a, b, c, d, e, f, g, h].forEach((value, i) => {
        hash[i] = (hash[i] + value) >>> 0;
      });
    }

    return hash.map((v) => v.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(text) {
    const bytes = utf8Bytes(text);
    const subtle = window.crypto && window.crypto.subtle;
    if (subtle) {
      try {
        return toHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));
      } catch (error) {
        return sha256Fallback(bytes);
      }
    }
    return sha256Fallback(bytes);
  }

  async function hashPin(plainPin) {
    const pin = String(plainPin == null ? '' : plainPin).trim();
    if (pin.length < MIN_PIN_LENGTH) throw new Error('PIN minimal ' + MIN_PIN_LENGTH + ' karakter.');
    return sha256Hex(pin);
  }

  /* ---------- Status kunci ---------- */
  let memoryLock = { fails: 0, until: 0 };
  let storageBroken = false;

  function writeLock(state) {
    memoryLock = { fails: state.fails, until: state.until };
    try {
      window.localStorage.setItem(LOCK_KEY, JSON.stringify(memoryLock));
      storageBroken = false;
    } catch (error) {
      storageBroken = true;
    }
  }

  function readLock() {
    let state = memoryLock;
    if (!storageBroken) {
      try {
        const stored = JSON.parse(window.localStorage.getItem(LOCK_KEY));
        if (stored) state = stored;
      } catch (error) {
        state = memoryLock;
      }
    }

    const now = Date.now();
    let fails = Number(state.fails) || 0;
    let until = Number(state.until) || 0;

    if (until && until <= now) {
      fails = 0;
      until = 0;
      writeLock({ fails, until });
    } else if (until - now > LOCK_MS) {
      /* Jam HP dimundurkan: sisa kunci tidak boleh lebih dari 60 detik. */
      until = now + LOCK_MS;
      writeLock({ fails, until });
    }

    return { fails, until };
  }

  function getLockRemaining() {
    const { until } = readLock();
    return until ? Math.ceil((until - Date.now()) / 1000) : 0;
  }

  function isLocked() {
    return getLockRemaining() > 0;
  }

  /* ---------- Tampilan form login ---------- */
  let countdownTimer = null;

  function showError(message) {
    const box = $('admin-login-error');
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
  }

  function setFormDisabled(disabled) {
    ['admin-pin-input', 'admin-login-btn'].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = disabled;
    });
  }

  function stopCountdown() {
    if (countdownTimer === null) return;
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }

  function paintCountdown() {
    const seconds = getLockRemaining();
    if (seconds > 0) {
      setFormDisabled(true);
      showError('Terlalu banyak percobaan salah. Coba lagi dalam ' + seconds + ' detik.');
      return;
    }
    stopCountdown();
    setFormDisabled(false);
    showError('Kunci dibuka. Silakan masukkan PIN lagi.');
  }

  /* Panggil setiap kali modal admin dibuka. Return true bila form masih terkunci. */
  function refreshLockUI() {
    if (!isLocked()) {
      stopCountdown();
      setFormDisabled(false);
      return false;
    }
    const input = $('admin-pin-input');
    if (input) input.value = '';
    paintCountdown();
    if (countdownTimer === null) countdownTimer = window.setInterval(paintCountdown, 250);
    return true;
  }

  /* ---------- Verifikasi PIN ---------- */
  let verifying = false;

  function result(ok, reason) {
    const { fails } = readLock();
    return {
      ok,
      reason,
      attemptsLeft: Math.max(0, MAX_FAILS - fails),
      remaining: getLockRemaining()
    };
  }

  async function matches(pin) {
    const config = Vault3D.Store ? Vault3D.Store.getConfig() : {};
    const stored = String(config.adminPinHash || '').toLowerCase();
    const expected = /^[0-9a-f]{64}$/.test(stored)
      ? stored
      : await sha256Hex(String(config.adminPin || DEFAULT_PIN));
    return (await sha256Hex(pin)) === expected;
  }

  async function verifyPin(plainPin) {
    if (refreshLockUI()) return result(false, 'locked');
    if (verifying) return result(false, 'busy');

    const pin = String(plainPin == null ? '' : plainPin).trim();
    if (!pin) {
      showError('Masukkan PIN terlebih dahulu.');
      return result(false, 'empty');
    }

    verifying = true;
    try {
      if (await matches(pin)) {
        writeLock({ fails: 0, until: 0 });
        showError('');
        return result(true, 'ok');
      }

      const fails = readLock().fails + 1;
      if (fails >= MAX_FAILS) {
        writeLock({ fails, until: Date.now() + LOCK_MS });
        refreshLockUI();
        return result(false, 'locked');
      }

      writeLock({ fails, until: 0 });
      showError('PIN salah. Sisa percobaan: ' + (MAX_FAILS - fails) + '.');
      return result(false, 'wrong');
    } finally {
      verifying = false;
    }
  }

  /* ---------- Pemicu tersembunyi ---------- */
  function glint(element, strength) {
    const glow = '0 0 ' + (6 + strength * 4) + 'px rgba(212, 175, 55, ' + (0.55 + strength * 0.2) + ')';
    if (typeof element.animate === 'function') {
      element.animate(
        [
          { textShadow: '0 0 0 rgba(212, 175, 55, 0)' },
          { textShadow: glow, offset: 0.35 },
          { textShadow: '0 0 0 rgba(212, 175, 55, 0)' }
        ],
        { duration: 360, easing: 'ease-out' }
      );
      return;
    }
    element.style.textShadow = glow;
    window.setTimeout(() => {
      element.style.textShadow = '';
    }, 220);
  }

  function injectTriggerStyle() {
    if ($('vault3d-admin-trigger-style')) return;
    const style = document.createElement('style');
    style.id = 'vault3d-admin-trigger-style';
    style.textContent = TRIGGER_SELECTOR + '{-webkit-user-select:none;user-select:none;' +
      '-webkit-tap-highlight-color:transparent;touch-action:manipulation;cursor:default}';
    document.head.appendChild(style);
  }

  let unbindCurrent = null;

  /* Pasang sekali. Memanggil ulang akan mengganti listener lama. Return fungsi pelepas. */
  function bindSecretTrigger(onUnlock) {
    if (typeof onUnlock !== 'function') throw new TypeError('bindSecretTrigger membutuhkan fungsi callback.');
    if (unbindCurrent) unbindCurrent();
    injectTriggerStyle();

    let taps = [];

    function handleClick(event) {
      const target = event.target && event.target.closest ? event.target.closest(TRIGGER_SELECTOR) : null;
      if (!target) {
        taps = [];
        return;
      }

      const now = Date.now();
      taps = taps.filter((time) => now - time <= TAP_WINDOW_MS);
      taps.push(now);

      if (taps.length >= TAPS_REQUIRED) {
        taps = [];
        onUnlock();
      } else if (taps.length >= 3) {
        glint(target, taps.length - 3);
      }
    }

    document.addEventListener('click', handleClick, true);

    const unbind = () => {
      document.removeEventListener('click', handleClick, true);
      taps = [];
      if (unbindCurrent === unbind) unbindCurrent = null;
    };
    unbindCurrent = unbind;
    return unbind;
  }

  Vault3D.AdminSecurity = Object.freeze({
    bindSecretTrigger,
    verifyPin,
    hashPin,
    isLocked,
    getLockRemaining,
    refreshLockUI
  });
})(window, document);
