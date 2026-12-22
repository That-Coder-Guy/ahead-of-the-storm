// Steering wheel, column, stalks. Wheel space: XY is the wheel plane, +Z faces the driver, origin at the wheel centre.
import { grid, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, circle, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

export const RIM = { R: 0.1775, r: 0.0125 };           // centre line and thickness; outer edge = dims radius

export function buildWheel(W) {
  const N = 144, M = 18, TAU = Math.PI * 2;
  // rim: slightly flattened section, finger scallops on the back, a little fatter where hands rest
  const spokes = [-0.17, Math.PI + 0.17, -1.02, Math.PI + 1.02];
  W.add(outward(grid(N, M, (u, v) => {
    const a = u * TAU, b = v * TAU; const near = Math.max(...spokes.map(s => Math.exp(-((Math.atan2(Math.sin(a - s), Math.cos(a - s)) / 0.16) ** 2))));
    const rest = Math.exp(-(((Math.atan2(Math.sin(Math.abs(Math.atan2(Math.cos(a), Math.sin(a))) - 0.95), Math.cos(Math.abs(Math.atan2(Math.cos(a), Math.sin(a))) - 0.95))) / 0.35) ** 2));
    const back = clamp(-Math.sin(b)), scal = 0.0011 * back * Math.cos(a * 44); const r = RIM.r * (1 + 0.05 * near + 0.05 * rest) + scal;
    const R = RIM.R + Math.cos(b) * r * 0.96; return [Math.cos(a) * R, Math.sin(a) * R, Math.sin(b) * r * 1.10];
  }, { closeU: true, closeV: true })), PAL.wheelRim);
  // mould parting line on the inside of the rim
  W.add(tube(Array.from({ length: 96 }, (_, i) => { const a = i / 96 * TAU, R = RIM.R - RIM.r * 0.965; return [Math.cos(a) * R, Math.sin(a) * R, -0.0005]; }), 0.0005, { n: 96, m: 4, closed: true, up: [0, 0, 1], smoothPath: false }), PAL.padSeam);
  // spokes: loft from the hub to the rim, dished back toward the column
  for (const a of spokes) {
    const low = Math.abs(Math.sin(a)) > 0.5, c = Math.cos(a), s = Math.sin(a), rings = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, R = lerp(0.040, RIM.R - 0.003, t), w = (low ? lerp(0.022, 0.0125, ss(0, 0.8, t)) : lerp(0.027, 0.0165, ss(0, 0.8, t))) + 0.006 * ss(0.85, 1, t), th = lerp(0.011, 0.0075, t), z = lerp(-0.030, -0.001, Math.pow(t, 1.4));
      rings.push(circle(1, 20).map(([p, q]) => { const e = Math.sign(p) * Math.pow(Math.abs(p), 0.7), f = Math.sign(q) * Math.pow(Math.abs(q), 0.75); return [c * R - s * e * w, s * R + c * e * w, z + f * th]; }));
    }
    W.add(loft(rings), PAL.wheelPad);
  }
  // airbag pad: soft domed trapezoid with a stepped lower lip
  const pad = fillet([[-0.068, -0.066, 0.026], [0.068, -0.066, 0.026], [0.090, 0.020, 0.035], [0.074, 0.054, 0.030], [-0.074, 0.054, 0.030], [-0.090, 0.020, 0.035]], { seg: 8, step: 0.008 });
  const dome = (x, y) => { const d = (x / 0.095) ** 2 + ((y + 0.004) / 0.072) ** 2; return 0.016 * (1 - clamp(d) ** 1.3) - 0.0022 * ss(-0.030, -0.042, y + 0.8 * x * x); };
  W.add(plate(pad, [], { depth: 0.042, bevel: 0.012, seg: 5, max: 0.0085, bulge: dome }), PAL.wheelPad, at(0, 0, -0.012));
  // cruise buttons on the right spoke
  for (const s of [-1, 1]) {
    W.add(plate(roundRect(0.034, 0.022, 0.005), [], { depth: 0.008, bevel: 0.0015, max: 0.02 }), PAL.trimDark, at(s * 0.118, -0.022, -0.004, 0, s * 0.10, -s * 0.17));
    for (const k of [-1, 1]) W.add(roundBox(0.013, 0.016, 0.005, 0.002, { n: 2 }), PAL.wheelPad, at(s * 0.118 + k * 0.0075, -0.022 - k * s * 0.0013, -0.0025, 0, s * 0.10, -s * 0.17));
  }
  W.add(lathe([[0.045, -0.13], [0.050, -0.055], [0.066, -0.046], [0.070, -0.034], [0.05, -0.030]], 36), PAL.wheelPad);
}

/** Fixed column cover, stalk and ignition. Same space as the wheel but does not turn. */
export function buildColumn(K) {
  const ring = (z, w, h, y, r) => roundRect(w, h, r, 0, y, 6).map(([x, yy]) => [x, yy, z]);
  K.add(loft([ring(-0.052, 0.080, 0.064, -0.017, 0.028), ring(-0.056, 0.094, 0.077, -0.021, 0.028), ring(-0.066, 0.100, 0.084, -0.025, 0.026), ring(-0.14, 0.104, 0.092, -0.031, 0.026), ring(-0.27, 0.112, 0.106, -0.040, 0.030)]), PAL.trimDark);
  // split between the upper and lower halves
  for (const s of [-1, 1]) K.add(roundBox(0.0014, 0.0018, 0.19, 0.0006, { n: [1, 1, 4], seg: 1 }), PAL.black, at(s * 0.0522, -0.016, -0.165));
  // hazard button and ignition lock
  K.add(roundBox(0.012, 0.010, 0.012, 0.003, { n: 1 }), { c: [0.32, 0.03, 0.02], r: 0.45, l: 1, s: 0.4, d: 0.2 }, at(0, 0.0185, -0.085));
  K.add(lathe([[0, -0.004], [0.015, -0.004], [0.015, 0.004], [0.011, 0.006], [0.0075, 0.0065], [0, 0.0065]], 24), PAL.chromeDull, at(0.051, -0.030, -0.105, 0, Math.PI / 2));
  K.add(roundBox(0.005, 0.020, 0.018, 0.002, { n: 1 }), PAL.blackPlastic, at(0.061, -0.030, -0.105));
  // signal / wiper stalk on the left
  K.add(tube([[-0.044, 0.004, -0.088], [-0.075, 0.012, -0.082], [-0.125, 0.026, -0.070], [-0.158, 0.034, -0.062]], t => lerp(0.0062, 0.0072, t), { n: 20, m: 12 }), PAL.blackPlastic);
  K.add(tube([[-0.150, 0.032, -0.064], [-0.160, 0.0345, -0.0615], [-0.180, 0.039, -0.057], [-0.188, 0.041, -0.055]], t => 0.0088 * Math.pow(Math.sin(clamp(0.12 + t * 0.84) * Math.PI), 0.35), { n: 18, m: 14 }), PAL.trimDark);
}
/** Column shift lever, pivoting about the column axis (local Z through the origin). Angle 0 = level with the hub on the right. */
export function buildShifter(S) {
  S.add(tube([[0.046, 0, -0.092], [0.080, 0.001, -0.090], [0.130, 0.004, -0.074], [0.172, 0.006, -0.058]], 0.0052, { n: 24, m: 20 }), { ...PAL.chromeDull, r: 0.52 });
  S.add(tube([[0.160, 0.0055, -0.0625], [0.176, 0.006, -0.0565], [0.196, 0.007, -0.049], [0.206, 0.0075, -0.0455]], t => 0.0112 * Math.pow(Math.sin(clamp(0.10 + t * 0.87) * Math.PI), 0.4), { n: 18, m: 16 }), PAL.blackPlastic);
  S.add(lathe([[0.0, -0.004], [0.014, -0.004], [0.016, 0.004], [0.012, 0.012], [0, 0.013]], 20), PAL.trimDark, at(0.046, 0, -0.092, 0, Math.PI / 2));
}
