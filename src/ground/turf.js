// A tiling close-up of matted grass seen from above, painted stroke by stroke at start-up: it is what lies between and
// beneath the modelled blades. r: light/dark of the leaf on top, g: 0 green … 1 straw, b: how open the mat is (gaps show soil).
// Runs as a worker (props/aside.js) and therefore imports nothing: `hash` is a copy of the one in core/world.js.
function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const N = 512; /* a power of two */
const STROKES = 5200;

/** → { data: N×N RGBA8, mean: averages of r and g } */
export function turf() {
  const d = new Uint8Array(N * N * 4), depth = new Float32Array(N * N).fill(-1);
  const top = new Int16Array(N * N).fill(-1), red = new Uint8Array(N * N), straw = new Uint8Array(STROKES), arches = [];
  for (let k = 0; k < STROKES; k++) {
    const h = c => hash(k, c, 4711), layer = k / STROKES;                // later strokes lie on top and catch more light
    const x0 = h(1) * N, y0 = h(2) * N, a = h(3) * 6.2832, len = 40 + 95 * h(4), bend = (h(5) - 0.5) * 1.6, w = 1.3 + 2.3 * h(6);
    const tone = (0.34 + 0.52 * layer) * (0.72 + 0.56 * h(8));
    straw[k] = h(7) < 0.42 - 0.16 * layer ? 255 : 0; const steps = Math.ceil(len * 1.4), arch = arches[steps] ||= Float64Array.from({ length: steps * 2 + 2 }, (_, i) => Math.sin((i >> 1) / steps * (i & 1 ? 2.6 : Math.PI)));
    let x = x0, y = y0;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, ang = a + bend * t, half = w * (t < 0.2 ? 0.6 + 2 * t : 1 - (t - 0.2) / 0.8) * 0.5 + 0.35;
      const nx = -Math.sin(ang), ny = Math.cos(ang), z = layer + 0.12 * arch[s * 2], light = 0.72 + 0.4 * arch[s * 2 + 1];
      x += ny * len / steps; y -= nx * len / steps;
      for (let off = -half; off <= half; off += 0.6) {
        const q = (Math.floor(y + ny * off) & N - 1) * N + (Math.floor(x + nx * off) & N - 1);
        if (z < depth[q]) continue; depth[q] = z; top[q] = k; red[q] = Math.min(255, Math.max(0, tone * (1 + 0.22 * off / half) * light * 255));
      }
    }
  }
  let r = 0, g = 0;
  for (let i = 0; i < N * N; i++) {
    const k = top[i]; d[i * 4 + 3] = 255; if (k < 0) { d[i * 4] = 34 + hash(i, 3, 91) * 34; d[i * 4 + 1] = 200; d[i * 4 + 2] = 220; } else { d[i * 4] = red[i]; d[i * 4 + 1] = straw[k]; d[i * 4 + 2] = Math.max(0, 1 - k / STROKES * 1.6) * 90; }
    r += d[i * 4]; g += d[i * 4 + 1];
  }
  return { data: d, mean: [r / (N * N * 255), g / (N * N * 255)] };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = () => { const t = turf(); self.postMessage(t, [t.data.buffer]); };
