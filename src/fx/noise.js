// The weather's 3-D noise. Runs as a worker (props/aside.js) and therefore imports nothing: `hash` is a copy of the one in core/world.js.
function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const clamp01 = x => Math.min(1, Math.max(0, x));

/** 3-D tiling noise, 48³ RG8. r: gradient-noise fbm, g: billows (inverted worley, two octaves). */
export function bakeNoise3D(N = 48) {
  const data = new Uint8Array(N * N * N * 2);
  const G = 16 * 16 * 16, grad = new Float32Array(G * 3);
  for (let i = 0; i < G; i++) { const u = hash(i, 71) * 2 - 1, a = hash(i, 72) * Math.PI * 2, r = Math.sqrt(1 - u * u); grad[i * 3] = r * Math.cos(a); grad[i * 3 + 1] = u; grad[i * 3 + 2] = r * Math.sin(a); }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10), mix = (a, b, t) => a + (b - a) * t;
  const perlin = (x, y, z, f) => {
    const xi = Math.floor(x * f), yi = Math.floor(y * f), zi = Math.floor(z * f), fx = x * f - xi, fy = y * f - yi, fz = z * f - zi;
    const g = (i, j, k) => { const n = (((zi + k) % f) * 256 + ((yi + j) % f) * 16 + ((xi + i) % f)) * 3; return grad[n] * (fx - i) + grad[n + 1] * (fy - j) + grad[n + 2] * (fz - k); };
    const u = fade(fx), v = fade(fy), w = fade(fz);
    return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), u), mix(g(0, 1, 0), g(1, 1, 0), u), v), mix(mix(g(0, 0, 1), g(1, 0, 1), u), mix(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  const worley = (x, y, z, f, s) => {
    const xi = Math.floor(x * f), yi = Math.floor(y * f), zi = Math.floor(z * f); let m = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const id = ((zi + k + f) % f) * 4096 + ((yi + j + f) % f) * 64 + ((xi + i + f) % f);
      const p = pts[s]; const dx = xi + i + p[id * 3] - x * f, dy = yi + j + p[id * 3 + 1] - y * f, dz = zi + k + p[id * 3 + 2] - z * f; m = Math.min(m, dx * dx + dy * dy + dz * dz);
    }
    return Math.sqrt(m);
  };
  const pts = [4, 9].map((f, s) => { const a = new Float32Array(f * 4096 * 3); for (let k = 0; k < f; k++) for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const id = k * 4096 + j * 64 + i; for (let c = 0; c < 3; c++) a[id * 3 + c] = hash(id, c, 90 + s); } return a; });
  let o = 0;
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, z = k / N;
    const p = perlin(x, y, z, 3) + 0.5 * perlin(x, y, z, 7) + 0.25 * perlin(x, y, z, 14);
    data[o++] = 255 * clamp01(0.5 + p * 0.72);
    data[o++] = 255 * clamp01(1 - (worley(x, y, z, 4, 0) * 0.72 + worley(x, y, z, 9, 1) * 0.36));
  }
  return data;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = e => { const data = bakeNoise3D(...e.data); self.postMessage(data, [data.buffer]); };
