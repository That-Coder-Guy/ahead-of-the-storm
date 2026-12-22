// Black Angus: smooth-blended distance fields turned into meshes. Runs in a worker (aside.js), so no imports in here.
// Cow space: nose toward −Z, feet at y = 0, withers about 1.35 m.

// ---------------------------------------------------------------- signed distance helpers + naive surface nets
/** Growing list of vertices with the attributes of Geo (geo.js), kept in typed arrays */
class Net {
  constructor(n = 4096) { this.n = this.k = 0; this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.t = new Float32Array(n * 2); this.c = new Float32Array(n * 3); this.m = new Float32Array(n * 2); this.i = new Uint32Array(n * 12); }
  vert(x, y, z, nx, ny, nz, s) {
    const v = this.n++, a = v * 3, b = v * 2, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); if (a === this.p.length) for (const k of 'pqtcmi') { const o = this[k]; (this[k] = new o.constructor(o.length * 2)).set(o); }
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.q[a] = nx * l; this.q[a + 1] = ny * l; this.q[a + 2] = nz * l; this.t[b] = z; this.t[b + 1] = y; this.c.set(s.col, a); this.m[b] = s.mat; this.m[b + 1] = s.part || 0; return v;
  }
  tri(a, b, c) { const k = this.k; if (k + 3 > this.i.length) { const o = this.i; (this.i = new Uint32Array(o.length * 2)).set(o); } this.i[k] = a; this.i[k + 1] = b; this.i[k + 2] = c; this.k = k + 3; }
  get attributes() { const { n } = this; return { position: this.p.slice(0, n * 3), normal: this.q.slice(0, n * 3), uv: this.t.slice(0, n * 2), aCol: this.c.slice(0, n * 3), aMat: this.m.slice(0, n * 2), index: n < 65535 ? Uint16Array.from(this.i.subarray(0, this.k)) : this.i.slice(0, this.k) }; }
}

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
/** distance to a capsule whose radius changes linearly from ra to rb; optional squash on x */
function cone(px, py, pz, ax, ay, az, bx, by, bz, ra, rb, sx = 1) {
  px /= sx; ax /= sx; bx /= sx;
  const dx = bx - ax, dy = by - ay, dz = bz - az, qx = px - ax, qy = py - ay, qz = pz - az;
  const t = Math.min(1, Math.max(0, (qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz)));
  const x = qx - dx * t, y = qy - dy * t, z = qz - dz * t; return (Math.sqrt(x * x + y * y + z * z) - (ra + (rb - ra) * t)) * Math.min(1, sx); // Math.hypot is ten times slower
}
function ellipsoid(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const x = (px - cx) / rx, y = (py - cy) / ry, z = (pz - cz) / rz, k = Math.sqrt(x * x + y * y + z * z);
  return (k - 1) * Math.min(rx, ry, rz);
}
/** mesh the zero set of f inside [min,max] with cell size h. paint(x,y,z) → {mat,col,part}. f must be close to a distance: blocks
    of samples too far from the surface to touch it only get their sign. */
function surfaceNets(f, min, max, h, paint) {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const F = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
  const fill = (I, J, K, B) => { // B³ samples; tapering makes f a little steeper than a distance
    const mid = (B - 1) / 2, d = f(min[0] + (I + mid) * h, min[1] + (J + mid) * h, min[2] + (K + mid) * h);
    if (B > 1 && Math.abs(d) < h * (B + 1) / 2 * Math.sqrt(3) * 1.25) { for (let q = 0, b = B / 2; q < 8; q++) { const i = I + (q & 1) * b, j = J + (q >> 1 & 1) * b, k = K + (q >> 2) * b; if (i < nx && j < ny && k < nz) fill(i, j, k, b); } return; }
    for (let k = K; k < Math.min(K + B, nz); k++) for (let j = J; j < Math.min(J + B, ny); j++) for (let i = I; i < Math.min(I + B, nx); i++) F[id(i, j, k)] = d;
  };
  for (let k = 0; k < nz; k += 8) for (let j = 0; j < ny; j += 8) for (let i = 0; i < nx; i += 8) fill(i, j, k, 8);
  const V = new Int32Array(nx * ny * nz).fill(-1), g = new Net();
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const c = new Float32Array(8), O = [0, 1, 2, 3, 4, 5, 6, 7].map(q => id(q & 1, q >> 1 & 1, q >> 2));
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0, o = id(0, j, k); i < nx - 1; i++, o++) {
    let mask = 0; for (let q = 0; q < 8; q++) if (F[o + O[q]] < 0) mask |= 1 << q;
    if (mask === 0 || mask === 255) continue; for (let q = 0; q < 8; q++) c[q] = F[o + O[q]];
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) { if ((c[a] < 0) === (c[b] < 0)) continue; const t = c[a] / (c[a] - c[b]); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
    x = min[0] + (i + x / n) * h; y = min[1] + (j + y / n) * h; z = min[2] + (k + z / n) * h;
    const e = h * 0.35; const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    V[o] = g.vert(x, y, z, gx, gy, gz, paint(x, y, z));
  }
  const quad = (a, b, d, e, flip) => { if (a < 0 || b < 0 || d < 0 || e < 0) return; if (flip) { g.tri(a, d, b); g.tri(b, d, e); } else { g.tri(a, b, d); g.tri(b, e, d); } };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1, o = id(1, j, k), X = 1, Y = nx, Z = nx * ny; i < nx - 1; i++, o++) {
    const s = F[o] < 0;
    if (s !== F[o + X] < 0) quad(V[o - Y - Z], V[o - Z], V[o - Y], V[o], !s);
    if (s !== F[o + Y] < 0) quad(V[o - X - Z], V[o - Z], V[o - X], V[o], s);
    if (s !== F[o + Z] < 0) quad(V[o - X - Y], V[o - Y], V[o - X], V[o], !s);
  }
  return g.attributes;
}

// ---------------------------------------------------------------- the animal

const COAT = 10; // MAT.COAT of material.js
const HIDE = [0.016, 0.0145, 0.0135], HOOF = [0.05, 0.042, 0.035], MUZZLE = [0.03, 0.027, 0.027];

/** pose: 'stand' | 'graze' | 'lie' */
function cowField(pose) {
  const lie = pose === 'lie', dy = lie ? -0.62 : 0; const graze = pose === 'graze';
  const ny = 1.12 + dy, hy = graze ? 0.46 : 1.30 + dy, hz = graze ? -1.42 : -1.32, my = graze ? 0.12 : 1.08 + dy, mz = graze ? -1.62 : -1.64; // neck, head, muzzle
  const ey = hy + (graze ? 0.10 : 0.07), ez = hz + (graze ? 0.12 : 0.05);
  return (x, y, z) => {
    const ax = Math.abs(x);
    // barrel, deep chest, hips, belly
    let d = ellipsoid(x, y, z, 0, 0.95 + dy, 0.05, 0.40, 0.46, 0.90); d = smin(d, ellipsoid(x, y, z, 0, 0.95 + dy, -0.55, 0.32, 0.46, 0.42), 0.22); d = smin(d, ellipsoid(x, y, z, 0, 1.06 + dy, 0.68, 0.30, 0.36, 0.40), 0.2);
    d = smin(d, cone(x, y, z, 0, 1.31 + dy, -0.5, 0, 1.33 + dy, 0.78, 0.09, 0.08), 0.18); // topline: Angus are flat-backed
    d = smin(d, cone(ax, y, z, 0.17, 1.24 + dy, 0.72, 0.19, 1.0 + dy, 0.92, 0.1, 0.12), 0.14); // hooks and pins
    // parts too far away to blend in are left out, which changes nothing: smin(d, e, k) = d where e > d + k
    if ((z + 0.3) * 0.55 < d + 0.2) {
      d = smin(d, cone(x, y, z, 0, ny, -0.62, 0, hy, hz, 0.31, 0.17, 0.66), 0.2); d = smin(d, cone(x, y, z, 0, 0.78 + dy, -0.86, 0, graze ? 0.75 : 0.98 + dy, -1.05, 0.15, 0.10, 0.55), 0.2); // brisket
      d = smin(d, cone(x, y, z, 0, hy, hz, 0, my, mz, 0.14, 0.098, 0.88), 0.07); d = smin(d, cone(x, y, z, 0, hy + 0.06, hz + 0.05, 0, hy - 0.05, hz - 0.12, 0.135, 0.11, 0.9), 0.06);
      d = smin(d, cone(ax, y, z, 0.11, ey, ez, 0.28, ey - 0.03, ez + 0.05, 0.045, 0.028), 0.03); // ears
    }
    if (!lie) { if (y - 1.08 < d + 0.1) for (let i = 0; i < 2; i++) {
      const f = i === 0, lx = f ? 0.17 : 0.18, lz = f ? -0.55 : 0.70, kz = f ? lz - 0.02 : lz + 0.16; const st = (x > 0) === f ? 0.05 : -0.05; // slightly staggered stance
      d = smin(d, cone(ax, y, z, lx, f ? 0.78 : 0.88, lz, lx, 0.47, kz + st, f ? 0.15 : 0.20, 0.07), 0.1); d = smin(d, cone(ax, y, z, lx, 0.47, kz + st, lx, 0.10, (f ? lz : lz + 0.08) + st, 0.065, 0.052), 0.03); d = smin(d, cone(ax, y, z, lx, 0.08, (f ? lz : lz + 0.08) + st, lx, 0.03, (f ? lz : lz + 0.08) - 0.04 + st, 0.06, 0.07), 0.03);
    } } else { d = smin(d, cone(ax, y, z, 0.24, 0.16, -0.6, 0.27, 0.09, -0.95, 0.12, 0.07), 0.08); d = smin(d, cone(ax, y, z, 0.32, 0.2, 0.62, 0.42, 0.10, 0.2, 0.16, 0.07), 0.1); d = Math.max(d, 0.01 - y); }
    if (!lie) d = smin(d, ellipsoid(x, y, z, 0, 0.62, 0.52, 0.13, 0.12, 0.17), 0.1);
    if (1 - z < d + 0.05) { d = smin(d, cone(x, y, z, 0, 1.27 + dy, 1.05, 0, lie ? 0.25 : 0.62, 1.16, 0.035, 0.022), 0.05); d = smin(d, cone(x, y, z, 0, lie ? 0.25 : 0.62, 1.16, 0, lie ? 0.12 : 0.40, 1.15, 0.03, 0.045), 0.02); }
    return d;
  };
}
/** parts: 0 body, 1/2/3/4 legs, 5 head and neck, 6 tail */
function cow(pose, cell) {
  const lie = pose === 'lie', graze = pose === 'graze';
  return surfaceNets(cowField(pose), [-0.6, -0.06, -1.95], [0.6, 1.62, 1.35], cell, (x, y, z) => {
    let part = 0; if (!lie && y < 0.78 && z > -1.05 && z < 1.02 && !(graze && z < -0.95)) part = z < 0.1 ? (x > 0 ? 1 : 2) : (x > 0 ? 3 : 4); if (z < -0.85 && (graze || y > 0.9 || lie)) part = 5; if (z > 1.04) part = 6;
    return { mat: COAT, col: !lie && y < 0.07 ? HOOF : (z < (graze ? -1.58 : -1.66) ? MUZZLE : HIDE), part };
  });
}
export const POSES = ['stand', 'graze', 'lie'];
/** For each pose the attributes of a near and a far mesh */
export const cows = () => POSES.map(p => [cow(p, 0.036), cow(p, 0.1)]);

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = () => { const m = cows(); self.postMessage(m, m.flat().flatMap(a => Object.values(a).map(v => v.buffer))); };
