// Konfigurasi otentikasi staf & owner (dimuat HANYA oleh admin/index.html, bukan portal konsumen).
// shortcut: SHA-256 client-side demo PINs (tanpa backend auth di GitHub Pages); ganti dengan Supabase Auth sebelum produksi multi-outlet.
window.DIMSUM_STAFF_CONFIG = (() => {
  const outletScopes = [
    ['sumatera', 'Jl Sumatera'],
    ['batukaru', 'Jl Gn Batukaru'],
    ['tukad-barito', 'Jl Tukad Barito'],
    ['padang-luwih', 'Jl Raya Padang Luwih'],
    ['living-world', 'Living World'],
    ['pemogan', 'Jl Raya Pemogan'],
    ['akasia', 'Jl Akasia'],
    ['ayani', 'Jl Ayani'],
    ['batubulan', 'Batubulan'],
    ['icon-mall', 'Icon Mall']
  ];

  const ADMIN_PIN_HASHES = {
    sumatera: 'fe675fe7aaee830b6fed09b64e034f84dcbdaeb429d9cccd4ebb90e15af8dd71',
    batukaru: 'b281bc2c616cb3c3a097215fdc9397ae87e6e06b156cc34e656be7a1a9ce8839',
    'tukad-barito': '8c9a013ab70c0434313e3e881c310b9ff24aff1075255ceede3f2c239c231623',
    'padang-luwih': '75992a5ac67ff644d3063976c2effd10bdd93fcc109798e3d5c1acf2e530d01a',
    'living-world': '7f861bcee185de001377d79e08af62e94b1e7718e2470e08520c917f8d953602',
    pemogan: '478c4ffb1cbcea37956a748e6c19d8eadd0a47e86f5e308d26cad39453b5d1ab',
    akasia: '2c8b871e52d4e5f5db5ff84a82a45327e20df77edef961c4b6fa0e9c3d97ce5b',
    ayani: '9aaf689fbcdfe9f64a071f9cbe28ae44193fa218e72af24456f44bed64583b4d',
    batubulan: '6ad4a6b1e5ea5569795e516d71909e0ce4809d9dc983d2c219144f684f816e12',
    'icon-mall': '7a5df5ffa0dec2228d90b8d0a0f1b0767b748b0a41314c123075b8289e4e053f',
    owner: '888df25ae35772424a560c7152a1de794440e0ea5cfee62828333a456a506e05'
  };

  const ADMIN_SCOPES = Object.fromEntries(
    outletScopes.map(([id, name]) => [id, { label: `Admin Cabang ${name}`, defaultBranch: id }])
  );
  ADMIN_SCOPES.owner = {
    label: 'Owner Dimsum Go! Mentai (10 Outlet)',
    defaultBranch: 'sumatera'
  };

  // Fallback SHA-256 deterministik jika crypto.subtle tidak tersedia (mis. non-HTTPS LAN / file://).
  function sha256FallbackHex(input) {
    const bytes = new TextEncoder().encode(String(input ?? ''));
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
    const H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const bitLen = bytes.length * 8;
    const padLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[bytes.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(padLen - 4, bitLen >>> 0, false);

    const rrot = (x, n) => (x >>> n) | (x << (32 - n));
    const w = new Uint32Array(64);
    for (let off = 0; off < padLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rrot(w[i - 15], 7) ^ rrot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rrot(w[i - 2], 17) ^ rrot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map((v) => v.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(str) {
    const text = String(str ?? '');
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {
        // Fallback jika subtle.digest ditolak di konteks non-aman
      }
    }
    return sha256FallbackHex(text);
  }

  return {
    ADMIN_PIN_HASHES,
    ADMIN_SCOPES,
    sha256Hex
  };
})();
