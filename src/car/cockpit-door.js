// Inner door panels: one moulding with armrest, latch, window crank, speaker, map pocket and reflector. The right door mirrors the left.
import { grid, facing, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, circle } from './cockpit-geo.js';
import { BELT } from '../core/dims.js';
import { PAL } from './cockpit-palette.js';

const Z0 = -0.965, Z1 = 0.222, sill = z => lerp(BELT.y0, BELT.y1, (z - BELT.z0) / (BELT.z1 - BELT.z0));
/** Face of the panel, |x| by height */
const PROFILE = fillet([[0.874, 1.150], [0.852, 1.156, 0.004], [0.832, 1.148, 0.014], [0.824, 1.00], [0.830, 0.76, 0.05], [0.826, 0.47]], { closed: false, seg: 6, step: 0.03 });
const faceX = y => { for (let i = 1; i < PROFILE.length; i++) if (PROFILE[i][1] <= y && i > 8) { const [a, b] = [PROFILE[i - 1], PROFILE[i]]; return lerp(a[0], b[0], clamp((y - a[1]) / (b[1] - a[1]))); } return 0.826; };
const lip = z => lerp(0.640, 0.740, ss(-0.55, -0.98, z)) + 0.02 * ss(-0.24, -0.60, z); // edge of the map pocket, rising to the front

export function buildDoors(B) {
  const both = (g, m) => { B.add(g, m); B.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1])); };
  // parts are drawn as on paper: x forward along the door, y up, z out of the panel toward the driver
  const L = (z, y, out, rx = 0, rz = 0) => at(-faceX(y) + out, y, z, rx, Math.PI / 2, rz), put = (g, m, ...p) => { const M = L(...p); B.add(g, m, M); B.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1]).multiply(M)); };
  both(facing(grid(48, PROFILE.length - 1, (u, v, i, j) => { const z = lerp(Z0, Z1, u), [x, y] = PROFILE[j], e = 0.012 * (ss(0.985, 1, u) + 1 - ss(0, 0.015, u)); return [x + e, y - e * 0.5, z]; }), [0, 1.3, 0]), PAL.trim);
  both(facing(grid(30, 1, (u, v) => { const z = lerp(-0.94, Z1 - 0.004, u); return [lerp(0.850, 0.886, v), lerp(1.1555, Math.max(1.1575, sill(z) + 0.006), v), z]; }), [0, 3, 0]), PAL.seal); // felt wipe along the glass: it rises to the seal, or daylight shows between the two
  // armrest: one long sausage, thick at the back, with a pull hollow behind its front end
  put(loft(Array.from({ length: 25 }, (_, i) => { const t = i / 24, x = lerp(-0.13, 0.40, t), k = Math.pow(Math.sin(Math.PI * clamp(0.04 + t * 0.92)), 0.38), y = 0.012 * t; return circle(1, 20).map(([a, b]) => { const w = Math.sign(a) * Math.pow(Math.abs(a), 0.8), h = Math.sign(b) * Math.pow(Math.abs(b), 0.8); return [x, y + h * 0.045 * k, w * 0.064 * k * (1 - 0.25 * t)]; }); }), { caps: true }), PAL.trim, 0, 0.978, 0);
  // latch: a leaning egg-shaped bezel round a hollow, black handle standing in it
  const egg = (w, h) => Array.from({ length: 40 }, (_, i) => { const a = i / 40 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 0.8) * w, Math.sign(s) * Math.pow(Math.abs(s), 0.85) * h * (1 + 0.12 * c)]; });
  put(plate(egg(0.105, 0.063), [egg(0.078, 0.043)], { depth: 0.012, bevel: 0.007, seg: 4, max: 0.04 }), PAL.trim, -0.60, 0.992, 0.010, 0, 0.12);
  put(plate(egg(0.080, 0.045), [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.03 }), PAL.trim, -0.60, 0.992, 0.0015, 0, 0.12);
  put(tube([[0, -0.036, 0], [0, -0.028, 0.012], [0, 0.0, 0.018], [0, 0.028, 0.012], [0, 0.036, 0]], 0.0075, { n: 16, m: 10 }), PAL.charcoal, -0.605, 0.992, 0.002);
  put(roundBox(0.018, 0.030, 0.010, 0.003, { n: 2 }), PAL.charcoal, -0.650, 0.996, 0.004); put(roundBox(0.012, 0.007, 0.010, 0.002, { n: 1 }), PAL.warning, -0.650, 1.006, 0.0055);
  // window crank, all charcoal
  put(lathe([[0, -0.004], [0.0235, -0.004], [0.0235, 0.004], [0.019, 0.012], [0, 0.014]], 26), PAL.charcoal, -0.750, 0.838, 0);
  put(loft([[-0.004, 0.014, 0.011, 0.007], [0.03, 0.020, 0.010, 0.006], [0.085, 0.030, 0.009, 0.005], [0.110, 0.034, 0.010, 0.005]].map(([x, z, w, t]) => circle(1, 12).map(([a, b]) => [x, a * w, z + b * t])), { caps: true }), PAL.charcoal, -0.750, 0.838, 0, 0, 1.15);
  put(lathe([[0, 0.030], [0.009, 0.030], [0.0095, 0.036], [0.012, 0.044], [0.0125, 0.056], [0.009, 0.063], [0, 0.0645]], 20), PAL.charcoal, -0.750 - 0.045, 0.838 + 0.100, 0);
  // map pocket: a second shell in front of the lower half, open at the top
  both(facing(grid(40, 12, (u, v, i, j) => { const z = lerp(-0.985, -0.232, u), end = Math.pow(clamp((u - 0.93) / 0.07), 2) + 0.35 * Math.pow(clamp((0.05 - u) / 0.05), 2), y = lerp(0.47, lip(z), Math.min(1, j / 9)), x = lerp(0.778, 0.832, end); return j <= 9 ? [x + 0.012 * (1 - Math.min(1, j / 9)), y, z] : [x + (j - 9) * 0.0045, y + [0, 0.004, 0.003, -0.030][j - 9], z]; }), [0, 1.1, -0.4]), PAL.trim);
  // speaker behind fine black mesh
  put(plate(circle(0.076, 40), [], { depth: 0.004, bevel: 0.003, max: 0.03 }), PAL.recess, -0.895, 0.607, 0.050);
  // reflector and louvres
  put(plate(roundRect(0.130, 0.020, 0.009), [], { depth: 0.006, bevel: 0.003, max: 0.03 }), PAL.reflector, -0.010, 0.695, 0.004);
  for (let i = 0; i < 8; i++) put(roundBox(0.250 - i * 0.004, 0.009, 0.010, 0.004, { n: [4, 1, 1] }), PAL.trim, -0.083, 0.652 - i * 0.020, 0.001, 0, -0.06);
}
