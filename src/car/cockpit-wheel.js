// Steering wheel, column, stalk, shift lever. Wheel space: XY is the wheel plane, +Z faces the driver, origin at the wheel's centre.
import { WHEEL } from '../core/dims.js';
import { grid, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, circle, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

export const RIM = { R: WHEEL.radius, r: 0.01475 };     // centre line and half thickness
const RAD = Math.PI / 180, SPOKES = [13, 167, -50, 230].map(a => a * RAD);

export function buildWheel(W) {
  const N = 150, M = 18, TAU = Math.PI * 2, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // rim: waves for the fingers on its inside and back, thicker where the spokes run in
  W.add(outward(grid(N, M, (u, v) => {
    const a = u * TAU, b = v * TAU, near = Math.max(...SPOKES.map(s => Math.exp(-((wrap(a - s) / 0.16) ** 2)))), back = clamp(-Math.sin(b) * 0.7 - Math.cos(b) * 0.7), r = RIM.r * (1 + 0.04 * near) - 0.0009 * back * (1 - Math.cos(a * 50));
    const R = RIM.R + Math.cos(b) * r; return [Math.cos(a) * R, Math.sin(a) * R, Math.sin(b) * r];
  }, { closeU: true, closeV: true })), PAL.wheelRim);
  // four broad soft spokes, dished back toward the column, flaring into the rim
  for (const a of SPOKES) {
    const c = Math.cos(a), s = Math.sin(a), rings = [], low = s < 0;
    for (let i = 0; i <= 18; i++) {
      const t = i / 18, R = lerp(0.045, RIM.R - 0.003, t), w = lerp(0.0175, 0.0185, t) + 0.014 * Math.pow(ss(0.62, 1, t), 2), th = lerp(0.013, 0.0095, t), z = lerp(low ? -0.022 : -0.016, -0.001, Math.pow(t, 1.4)), yc = -0.016 * (1 - t);
      rings.push(circle(1, 20).map(([p, q]) => { const e = Math.sign(p) * Math.pow(Math.abs(p), 0.8), f = Math.sign(q) * Math.pow(Math.abs(q), 0.8); return [c * R - s * e * w, s * R + c * e * w + yc, z + f * th]; }));
    }
    W.add(loft(rings), PAL.charcoal);
  }
  // airbag pad: a big puffy hourglass, 160 x 140, its corners running into the spokes
  const pad = fillet([[-0.052, -0.070, 0.012], [0.052, -0.070, 0.012], [0.076, -0.052, 0.020], [0.066, 0.004, 0.10], [0.080, 0.048, 0.022], [0.060, 0.068, 0.016], [-0.060, 0.068, 0.016], [-0.080, 0.048, 0.022], [-0.066, 0.004, 0.10], [-0.076, -0.052, 0.020]], { seg: 6, step: 0.010 });
  const seam = (v, at0) => 0.0014 * Math.exp(-(((v - at0) / 0.0011) ** 2)), dome = (x, y) => 0.017 * (1 - clamp((x / 0.088) ** 2 + (y / 0.078) ** 2) ** 1.4) - seam(y, 0.040 + 1.2 * x * x) - seam(y, -0.040 - 1.2 * x * x);
  W.add(plate(pad, [], { depth: 0.050, bevel: 0.016, seg: 6, max: 0.0075, bulge: dome }), PAL.charcoal, at(0, -0.025, 0.004));
  // its embossed sign, all one colour
  W.add(plate([[-0.0215, -0.0052], [-0.0085, -0.0052], [-0.0085, -0.0078], [0.0085, -0.0078], [0.0085, -0.0052], [0.0215, -0.0052], [0.0265, 0.0052], [0.0110, 0.0052], [0.0110, 0.0078], [-0.0110, 0.0078], [-0.0110, 0.0052], [-0.0165, 0.0052]], [], { depth: 0.002, bevel: 0.0006, seg: 2, max: 0.01 }), PAL.charcoal, at(0, -0.016, 0.0215));
  W.add(lathe([[0.046, -0.13], [0.048, -0.060], [0.052, -0.050], [0.053, -0.036], [0.04, -0.030]], 36), PAL.charcoal, at(0, -0.012, 0));
}

/** Column shroud, stalk, hazard button and ignition. Same space as the wheel, but they do not turn. */
export function buildColumn(K) {
  const ring = (z, w, h, y, r) => roundRect(w, h, r, 0, y, 6).map(([x, yy]) => [x, yy, z]);
  K.add(loft([ring(-0.080, 0.090, 0.098, -0.003, 0.034), ring(-0.077, 0.106, 0.114, -0.003, 0.034), ring(-0.086, 0.115, 0.125, -0.003, 0.032), ring(-0.18, 0.115, 0.125, -0.004, 0.030), ring(-0.32, 0.115, 0.130, -0.006, 0.030)]), PAL.charcoal);
  for (const s of [-1, 1]) K.add(roundBox(0.0014, 0.0018, 0.20, 0.0006, { n: [1, 1, 4], seg: 1 }), PAL.gap, at(s * 0.0576, -0.010, -0.19));          // seam between its two halves
  K.add(roundBox(0.016, 0.011, 0.016, 0.004, { n: 1 }), PAL.reflector, at(0.001, 0.0625, -0.1236));
  K.add(lathe([[0, -0.004], [0.020, -0.004], [0.020, 0.003], [0.016, 0.006], [0.0095, 0.0065], [0, 0.0065]], 26), PAL.charcoal, at(0.059, 0.003, -0.151, 0, Math.PI / 2)); K.add(roundBox(0.004, 0.019, 0.022, 0.002, { n: 1 }), PAL.steel, at(0.070, 0.003, -0.151));
  // one stalk for signals, beams and wipers: a fat barrel with a plain end cap and a paddle on top
  K.add(tube([[-0.050, -0.001, -0.109], [-0.075, -0.002, -0.106], [-0.120, -0.0035, -0.103], [-0.180, -0.005, -0.0996]], t => lerp(0.0085, 0.0115, ss(0.05, 0.35, t)), { n: 20, m: 16 }), PAL.charcoal);
  K.add(roundBox(0.036, 0.005, 0.014, 0.002, { n: 2 }), PAL.charcoal, at(-0.145, 0.0085, -0.1015));
}
/** Shift lever, drawn in P. It turns about the column (Z through the origin): SHIFT_STEP radians from letter to letter, clockwise. */
export const SHIFT_STEP = 7 * RAD;
export function buildShifter(S) {
  const p = [[0.045, 0.0005, -0.2183], [0.085, 0.020, -0.205], [0.118, 0.075, -0.165], [0.158, 0.112, -0.135], [0.186, 0.142, -0.118]];
  S.add(tube(p, 0.0065, { n: 26, m: 14 }), PAL.charcoal);
  S.add(tube([[0.176, 0.1315, -0.124], [0.186, 0.142, -0.118], [0.197, 0.153, -0.1135], [0.205, 0.161, -0.111]], t => lerp(0.0085, 0.0125, t) * Math.pow(Math.sin(clamp(0.12 + t * 0.80) * Math.PI), 0.35), { n: 18, m: 16 }), PAL.charcoal);
  S.add(lathe([[0.0, -0.006], [0.018, -0.006], [0.020, 0.004], [0.014, 0.014], [0, 0.015]], 20), PAL.charcoal, at(0.050, 0.0005, -0.2183, 0, Math.PI / 2));
}
