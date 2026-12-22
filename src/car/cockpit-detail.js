// Fine surface relief for the cabin: a small texture array holding vinyl grain, moulded plastic, seat cloth and headliner felt.
// Each texel stores slope x, slope y, slope variance and cavity, so mip-mapping fades relief into roughness instead of shimmering.
import * as THREE from 'three';

const N = 512;
/** tile size in metres per layer, must match DETAIL_SCALE in cockpit-mat.js */
export const DETAIL_TILE = [0.062, 0.050, 0.056, 0.060];

function rng(seed) { let s = seed; return () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; }; }

function valueNoise(f, seed) { // tiling, smooth, f cells across
  const r = rng(seed), g = new Float32Array(f * f).map(() => r()), out = new Float32Array(N * N), cell = new Uint16Array(N), next = new Uint16Array(N), ease = new Float64Array(N);
  for (let x = 0; x < N; x++) { const X = x / N * f, t = X - (X | 0); cell[x] = X | 0; next[x] = (cell[x] + 1) % f; ease[x] = t * t * (3 - 2 * t); }
  for (let y = 0, k = 0; y < N; y++) {
    const v = ease[y], r0 = cell[y] * f, r1 = next[y] * f;
    for (let x = 0; x < N; x++) { const u = ease[x], x0 = cell[x], x1 = next[x], a = g[r0 + x0], b = g[r0 + x1], c = g[r1 + x0], d = g[r1 + x1]; out[k++] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
  }
  return out;
}
function worley(cells, seed, warp) { // returns F2 − F1 in cell units
  const r = rng(seed), px = new Float32Array(cells * cells), py = new Float32Array(cells * cells); for (let i = 0; i < px.length; i++) { px[i] = 0.12 + 0.76 * r(); py[i] = 0.12 + 0.76 * r(); }
  const wx = valueNoise(24, seed + 1), wy = valueNoise(24, seed + 2), out = new Float32Array(N * N), wrap = Array.from({ length: cells + 6 }, (_, i) => (i - 3 + cells) % cells);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x, X = x / N * cells + (wx[k] - 0.5) * warp, Y = y / N * cells + (wy[k] - 0.5) * warp, xi = Math.floor(X), yi = Math.floor(Y); let a = 9, b = 9;
    for (let j = -1; j <= 1; j++) { const row = wrap[yi + j + 3] * cells; for (let i = -1; i <= 1; i++) { const c = row + wrap[xi + i + 3], dx = xi + i + px[c] - X, dy = yi + j + py[c] - Y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } }
    out[k] = Math.sqrt(b) - Math.sqrt(a);
  }
  return out;
}

const byte = v => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5 | 0);

export function createDetailTexture(renderer) {
  const H = [];
  { // 0: vinyl: pebbled cells separated by soft creases, with a few longer wrinkles (metres)
    const w = worley(34, 11, 0.9), n = valueNoise(96, 12), l = worley(9, 14, 1.4);
    H.push(w.map((d, i) => { const t = Math.min(1, d / 0.42); const s = t * t * (3 - 2 * t); const L = Math.min(1, l[i] / 0.10); return 0.00016 * s + 0.00003 * n[i] + 0.00005 * L; }));
  }
  { // 1: spark-eroded plastic
    const a = valueNoise(128, 21), b = valueNoise(64, 22), c = valueNoise(200, 23); H.push(a.map((v, i) => 0.000045 * v + 0.00004 * b[i] + 0.00002 * c[i]));
  }
  { // 2: seat cloth, plain weave with a slub
    const T = 44, n = valueNoise(48, 31), m = valueNoise(128, 32); const o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, X = x / N * T, Y = y / N * T, cx = X | 0, cy = Y | 0, fx = X - cx - 0.5, fy = Y - cy - 0.5; const over = (cx + cy) & 1;
      const warp = Math.sqrt(Math.max(0, 1 - 3.6 * fx * fx)) * (over ? 0.7 + 0.3 * Math.cos(fy * Math.PI) : 0.25), weft = Math.sqrt(Math.max(0, 1 - 3.6 * fy * fy)) * (over ? 0.25 : 0.7 + 0.3 * Math.cos(fx * Math.PI)); o[i] = 0.00035 * Math.max(warp, weft) * (0.75 + 0.5 * n[i]) + 0.00005 * m[i];
    }
    H.push(o);
  }
  { // 3: headliner: napped felt with tiny pin dimples
    const a = valueNoise(170, 41), b = valueNoise(60, 42), w = worley(26, 43, 1.2); H.push(a.map((v, i) => 0.00012 * v + 0.00010 * b[i] + 0.00005 * Math.min(1, w[i] * 3)));
  }
  const data = new Uint8Array(N * N * 4 * 4);
  H.forEach((h, L) => {
    const px2 = 2 * DETAIL_TILE[L] / N; let lo = 1, hi = 0, o = L * N * N * 4; for (const v of h) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let y = 0; y < N; y++) { const row = y * N, below = (y + 1) % N * N, above = (y + N - 1) % N * N;
      for (let x = 0; x < N; x++) {
        const sx = (h[row + (x + 1 & N - 1)] - h[row + (x - 1 & N - 1)]) / px2, sy = (h[below + x] - h[above + x]) / px2;
        data[o++] = byte(0.5 + 0.5 * sx); data[o++] = byte(0.5 + 0.5 * sy); data[o++] = byte((sx * sx + sy * sy) * 2); data[o++] = byte((h[row + x] - lo) / (hi - lo));
      }
    }
  });
  const t = new THREE.DataArrayTexture(data, N, N, 4); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  return t;
}
