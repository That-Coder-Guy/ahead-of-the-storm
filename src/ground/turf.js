// A tiling close-up of matted grass seen from above, painted stroke by stroke at start-up: it is what lies between and
// beneath the modelled blades. r: light/dark of the leaf on top, g: 0 green … 1 straw, b: how open the mat is (gaps show soil).
import * as THREE from 'three';
import { hash } from '../core/world.js';

const N = 512, STROKES = 5200;

export function createTurfTexture() {
  const d = new Uint8Array(N * N * 4), depth = new Float32Array(N * N).fill(-1);
  for (let i = 0; i < N * N; i++) { const n = hash(i, 3, 91); d[i * 4] = 34 + n * 34; d[i * 4 + 1] = 200; d[i * 4 + 2] = 220; d[i * 4 + 3] = 255; }
  for (let k = 0; k < STROKES; k++) {
    const h = c => hash(k, c, 4711), layer = k / STROKES;                // later strokes lie on top and catch more light
    const x0 = h(1) * N, y0 = h(2) * N, a = h(3) * 6.2832, len = 40 + 95 * h(4), bend = (h(5) - 0.5) * 1.6, w = 1.3 + 2.3 * h(6);
    const dry = h(7) < 0.42 - 0.16 * layer ? 1 : 0, tone = (0.34 + 0.52 * layer) * (0.72 + 0.56 * h(8));
    const steps = Math.ceil(len * 1.4);
    let x = x0, y = y0;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, ang = a + bend * t, half = w * (t < 0.2 ? 0.6 + 2 * t : 1 - (t - 0.2) / 0.8) * 0.5 + 0.35;
      x += Math.cos(ang) * len / steps; y += Math.sin(ang) * len / steps;
      const nx = -Math.sin(ang), ny = Math.cos(ang), z = layer + 0.12 * Math.sin(t * Math.PI);
      for (let off = -half; off <= half; off += 0.6) {
        const px = Math.floor(x + nx * off), py = Math.floor(y + ny * off), q = (((py % N) + N) % N) * N + (((px % N) + N) % N);
        if (z < depth[q]) continue; depth[q] = z;
        const fold = 1 + 0.22 * off / half, v = tone * fold * (0.72 + 0.4 * Math.sin(t * 2.6));
        d[q * 4] = Math.min(255, Math.max(0, v * 255)); d[q * 4 + 1] = dry * 255; d[q * 4 + 2] = Math.max(0, 1 - layer * 1.6) * 90;
      }
    }
  }
  let r = 0, g = 0; for (let i = 0; i < N * N; i++) { r += d[i * 4]; g += d[i * 4 + 1]; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return { texture: t, mean: [r / (N * N * 255), g / (N * N * 255)] };
}
