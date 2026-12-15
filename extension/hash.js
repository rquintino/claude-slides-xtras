// "Keep slide titles in memory only": slide ids are saved as salted hashes and
// runs are saved without titles. Pure functions, shared by the extension and the
// Node tests.
//
// The salt is a random value saved next to the data. It keeps titles from being
// readable in storage. It does not stop someone with access to this Chrome
// profile from testing a title they already know.
const DXHash = (() => {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  // SHA-256 of the UTF-8 bytes of `str`, as lowercase hex.
  function sha256(str) {
    const bytes = new TextEncoder().encode(str);
    const len = bytes.length, blocks = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(blocks);
    m.set(bytes);
    m[len] = 0x80;
    const bits = len * 8;
    for (let i = 0; i < 8; i++) m[blocks - 1 - i] = Math.floor(bits / 2 ** (8 * i)) & 0xff;
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < blocks; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = (m[off + 4 * i] << 24) | (m[off + 4 * i + 1] << 16) | (m[off + 4 * i + 2] << 8) | m[off + 4 * i + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, k] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      const add = [a, b, c, d, e, f, g, k];
      for (let i = 0; i < 8; i++) h[i] = (h[i] + add[i]) | 0;
    }
    return h.map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
  }

  const SALT = /^[0-9a-f]{32}$/;
  const HASHED = /^h:[0-9a-f]{32}$/;
  const isSalt = v => typeof v === "string" && SALT.test(v);
  const isHashed = v => typeof v === "string" && HASHED.test(v);
  // A new random salt (128 bits).
  function newSalt() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  }
  // The saved form of slide `id` of deck `slug`. Already hashed ids stay as they are.
  const sid = (salt, slug, id) => isHashed(id) ? id : "h:" + sha256(salt + "\n" + slug + "\n" + id).slice(0, 32);

  // Optional marks with every id passed through `f`, duplicates removed.
  const mapSkips = (list, f) => [...new Set(list.map(f))];

  // A copy of `run` with every slide id passed through `f`. With `dropTitles`, no
  // titles are kept. Two ids that map to the same one are added together.
  function mapRun(run, f, dropTitles) {
    const out = { ...run, slides: {}, order: [] };
    for (const id of run.order) {
      const s = run.slides[id];
      if (!s) continue;
      const to = f(id);
      if (to === "__proto__") continue;
      const prev = Object.prototype.hasOwnProperty.call(out.slides, to) ? out.slides[to] : null;
      if (prev) { prev.ms += s.ms; prev.visits += s.visits; if (!prev.title && !dropTitles) prev.title = s.title; continue; }
      out.slides[to] = { ...s, title: dropTitles ? "" : s.title };
      out.order.push(to);
    }
    return out;
  }

  return { sha256, newSalt, isSalt, isHashed, sid, mapSkips, mapRun };
})();
