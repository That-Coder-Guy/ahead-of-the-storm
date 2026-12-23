// Inner door panels: one moulding with armrest, latch, window crank, speaker, map pocket and reflector. The right door mirrors the left.
import { grid, facing, fillet, roundRect, plate, roundBox, sweep, curve, tube, lathe, loft, at, lerp, clamp, ss, circle, warp } from './cockpit-geo.js';
import { BELT, table } from '../core/dims.js';
import { PAL } from './cockpit-palette.js';

const Z0 = -0.965, Z1 = 0.222, sill = z => lerp(BELT.y0, BELT.y1, (z - BELT.z0) / (BELT.z1 - BELT.z0)), hump = (x, w) => Math.exp(-(x / w) * (x / w));
/** Face of the panel, |x| by height: a broad roll under the window, from there almost upright */
const PROFILE = fillet([[0.880, 1.151], [0.866, 1.1595, 0.006], [0.829, 1.147, 0.026], [0.823, 1.070, 0.10], [0.831, 0.900, 0.20], [0.827, 0.640], [0.826, 0.470]], { closed: false, seg: 6, step: 0.028 });
const PLAIN = table(PROFILE.slice(PROFILE.findIndex(([, y]) => y < 1.14)).map(([x, y]) => [y, x]).reverse());
/** Rear edge of the panel by height: it draws in below the armrest and ends in a wide curve */
const REAR = table([[0.470, 0.060], [0.485, 0.095], [0.520, 0.124], [0.580, 0.146], [0.680, 0.160], [0.800, 0.184], [0.900, 0.208], [1.000, 0.220], [1.100, Z1], [1.130, 0.219], [1.150, 0.210], [1.160, 0.202]]);
const ARM = { z0: -0.402, z1: 0.140, y: 0.983 }, LATCH = { z: -0.594, y: 0.991 }, HOLD = { z: -0.330, half: 0.036, y: 1.0350 };
/** The slot for the fingers above the front end of the armrest: deep under a hard upper edge */
const slot = (z, y) => 0.030 * ss(HOLD.y, HOLD.y - 0.0065, y) * ss(HOLD.half, HOLD.half - 0.013, Math.abs(z - HOLD.z)) * ss(0.960, 0.990, y);
// finer where the slot is
const FINE = [1.045, 1.0385, 1.0355, 1.0335, 1.0315, 1.0295, 1.0270, 1.0230, 1.0160, 1.0060, 0.9900, 0.9700], ROWS = [...PROFILE.filter(([, y]) => y > 1.132), ...[1.126, 1.116, 1.104, 1.090, 1.070].map(y => [PLAIN(y), y]), ...FINE.map(y => [PLAIN(y), y]), ...PROFILE.filter(([, y]) => y < 0.965)];
const COLS = [...Array.from({ length: 57 }, (_, i) => lerp(Z0, Z1, i / 56)).filter(z => Math.abs(z - HOLD.z) > 0.055), ...Array.from({ length: 19 }, (_, i) => HOLD.z + Math.sign(i - 9) * [0, 0.010, 0.018, 0.0235, 0.0265, 0.0295, 0.0325, 0.0360, 0.0420, 0.0500][Math.abs(i - 9)])].sort((a, b) => a - b).map(z => (z - Z0) / (Z1 - Z0));
/** How far the moulding stands out from the plain face: it swells into the armrest, hollows for the hand and behind the latch, and carries a soft ridge in front of the armrest */
const relief = (z, y) => {
  const along = ss(ARM.z0 - 0.02, ARM.z0 + 0.14, z) * ss(ARM.z1 + 0.045, ARM.z1 - 0.10, z), d = y - ARM.y;
  return along * (d > 0 ? 0.020 * hump(d, 0.055) : 0.020 * hump(d, 0.018)) - slot(z, y)
    + 0.007 * hump(z + 0.462 + 0.25 * (y - 0.9), 0.040) * ss(1.04, 0.93, y) * ss(0.66, 0.78, y) - 0.005 * hump(y - 1.085, 0.030) * ss(-0.93, -0.80, z)
    - 0.025 * ss(1.0, 0.72, Math.hypot((z + 0.580) / 0.112, (y - 0.995) / 0.055));
};
const faceX = (z, y) => PLAIN(y) - relief(z, y), lip = table([[-1.01, 0.742], [-0.94, 0.738], [-0.86, 0.722], [-0.76, 0.690], [-0.68, 0.666], [-0.62, 0.652], [-0.50, 0.643], [-0.22, 0.640]]);

export function buildDoors(B) {
  const mir = at(0, 0, 0, 0, 0, 0, [-1, 1, 1]), both = (g, m) => { B.add(g, m); B.add(g, m, mir); };
  // parts are drawn as on paper: x forward along the door, y up, z out of the panel toward the driver; the left door, seen from its seat
  const put = (g, m, z, y, out, rx = 0, rz = 0, x = PLAIN(y)) => { const M = at(-x + out, y, z, rx, Math.PI / 2, rz); B.add(g, m, M); B.add(g, m, mir.clone().multiply(M)); };
  both(facing(grid(COLS.length - 1, ROWS.length - 1, (u, v, i, j) => { const [x, y] = ROWS[j], z = lerp(Z0, REAR(y), u), e = 0.013 * (Math.pow(ss(0.978, 1, u), 2) + Math.pow(ss(0.012, 0, u), 2)); return [x - (y < 1.135 ? relief(z, y) * ss(1.135, 1.115, y) : 0) + e, y - e * 0.5 * ss(1.09, 1.15, y), z]; }, { us: COLS }), [0, 1.3, 0]), PAL.trim);
  // what lies behind its rear edge: the painted door, then the weatherstrip against the back pillar
  both(facing(grid(1, 16, (u, v) => { const y = lerp(0.47, 1.150, v); return [0.8385 + 0.026 * ss(1.08, 1.150, y), y, lerp(REAR(y) - 0.012, 0.230 - 0.016 * ss(1.08, 1.150, y), u)]; }), [0, 1, 0]), PAL.jamb);
  both(tube([[0.896, 1.178, 0.176], [0.884, 1.171, 0.194], [0.869, 1.157, 0.211], [0.854, 1.135, 0.224], [0.843, 1.105, 0.230], [0.838, 1.06, 0.231], [0.838, 0.85, 0.231], [0.838, 0.50, 0.231]], 0.0080, { n: 36, m: 8 }), PAL.seal);
  both(facing(grid(30, 3, (u, v, i, j) => { const z = lerp(-0.94, 0.208, u), end = 0.010 * ss(0.965, 1, u); return [[0.8635, 0.8655, 0.873, 0.889][j], [1.1540, 1.1605, 1.1625, Math.max(1.1595, sill(z) + 0.006)][j] - end, z]; }), [0, 3, 0]), PAL.felt); // felt wipe along the glass: it rises to the seal, or daylight shows between the two
  put(lathe([[0, 0.0026], [0.0095, 0.0024], [0.0118, 0.0012], [0.0125, -0.003]].reverse(), 24), PAL.trim, -0.928, 1.095, 0.0015); // cap over the front screw

  // armrest: one long sausage grown out of the panel, thickest behind the middle; its front end curls back into the panel beside the hollow for the fingers
  const A = 34; put(loft(Array.from({ length: A + 1 }, (_, i) => { const a = (1 - Math.cos(Math.PI * i / A)) / 2, z = lerp(ARM.z1, ARM.z0, a), end = Math.pow(1 - Math.pow(Math.abs(2 * a - 1), 5.5), 0.42), h = lerp(0.0455, 0.0350, ss(0.35, 1, a)) * end, w = lerp(0.0400, 0.0320, ss(0.3, 1, a)) * end, out = lerp(0.036, 0.032, a) - 0.022 * ss(0.86, 1, a);
    return circle(1, 26).map(([p, q]) => [-z, 0.010 * ss(0.4, 1, a) + Math.sign(q) * Math.pow(Math.abs(q), 0.88) * h, out + Math.sign(p) * Math.pow(Math.abs(p), 0.86) * w]); })), PAL.trim, 0, ARM.y, 0);

  // latch: a leaning egg with a raised border round the hollow, a broad charcoal handle hinged at its front, and the lock with its red flag
  const scale = pts => pts.map(([x, y, r]) => [(362 - x) * 0.000513, (291 - y) * 0.000354, r ?? 0]);
  const egg = curve(scale([[112, 466], [86, 430], [82, 377], [102, 306], [150, 222], [220, 156], [315, 121], [430, 108], [535, 108], [600, 126], [638, 168], [646, 222], [630, 292], [595, 372], [552, 430], [490, 461], [400, 471], [270, 474], [160, 476]]), 76, true).map(([x, y]) => [x, y]);
  const open = fillet(scale([[203, 258, 0.004], [208, 410, 0.005], [486, 404, 0.014], [548, 318, 0.030], [592, 206, 0.030], [566, 143, 0.018], [420, 138, 0.060], [280, 158, 0.018], [258, 215, 0.010], [254, 262, 0.0095]]), { seg: 6, step: 0.02 });
  put(plate(egg, [open], { depth: 0.024, bevel: 0.0075, seg: 5, max: 0.024 }), PAL.trimFine, LATCH.z, LATCH.y, 0.0175);
  const blade = curve([[0.013, 0.053, -0.004], [0.014, 0.047, 0.0085], [0.019, 0.026, 0.0150], [0.021, 0.000, 0.0165], [0.018, -0.022, 0.0140], [0.009, -0.036, 0.0070], [-0.010, -0.039, 0.0010], [-0.040, -0.034, 0.0000], [-0.066, -0.028, -0.0005], [-0.092, -0.020, -0.0020]], 32);
  put(sweep(blade, t => circle(1, 16).map(([a, b]) => [Math.sign(a) * Math.pow(Math.abs(a), 0.75) * lerp(0.0125, 0.0050, ss(0.56, 0.74, t)), b * lerp(0.0048, 0.0036, t)]), { up: [0, 0, 1], twist: true }), PAL.charcoal, LATCH.z, LATCH.y, 0);
  put(plate(roundRect(0.046, 0.054, 0.004), [], { depth: 0.002, bevel: 0.0005, seg: 1 }), PAL.gap, LATCH.z - 0.0570, LATCH.y - 0.0155, 0.0025); put(roundBox(0.036, 0.022, 0.014, 0.004, { n: 2, deform: ([x, y, z]) => [x, y, z - 0.20 * (y - 0.011)] }), PAL.charcoal, LATCH.z - 0.0560, LATCH.y - 0.005, 0.0060); put(roundBox(0.022, 0.016, 0.006, 0.0015, { n: 1 }), PAL.flag, LATCH.z - 0.0500, LATCH.y - 0.0275, 0.0045);

  // window crank, all charcoal: domed hub, an arm that tapers and lifts off the door, a ribbed knob with a flat cap
  const K = [-0.750, 0.838], turn = 1.28, tip = [Math.cos(turn) * 0.108, Math.sin(turn) * 0.108];
  put(lathe([[0.0245, -0.006], [0.0245, 0.005], [0.0225, 0.009], [0.0165, 0.0125], [0.0145, 0.0160], [0.0110, 0.0185], [0, 0.0195]], 32), PAL.charcoal, ...K, 0);
  put(loft([[-0.0130, 0.0120, 0.004, 0.003], [-0.0115, 0.0130, 0.011, 0.0055], [-0.004, 0.0150, 0.0145, 0.007], [0.018, 0.0185, 0.0125, 0.0065], [0.060, 0.0265, 0.0098, 0.0058], [0.092, 0.0315, 0.0098, 0.0056], [0.108, 0.0330, 0.0100, 0.0054], [0.1165, 0.0332, 0.0070, 0.0044], [0.1185, 0.0332, 0.003, 0.002]].map(([x, z, w, t]) => circle(1, 16).map(([a, b]) => [x, Math.sign(a) * Math.pow(Math.abs(a), 0.7) * w, z + Math.sign(b) * Math.pow(Math.abs(b), 0.7) * t]))), PAL.charcoal, ...K, 0, 0, turn);
  put(warp(lathe([[0.0085, 0.034], [0.0110, 0.0395], [0.0128, 0.0410], [0.0128, 0.0600], [0.0118, 0.0622], [0.0098, 0.0626], [0.0096, 0.0618], [0, 0.0624]], 48), (x, y, z) => { const k = 1 + (z > 0.040 && z < 0.061 ? 0.035 * Math.cos(Math.atan2(y, x) * 16) : 0); return [x * k, y * k, z]; }), PAL.charcoal, K[0] - tip[0], K[1] + tip[1], 0, 0, 0, PLAIN(K[1]));

  // map pocket: a second shell in front of the lower half with a rolled lip that climbs to the front in an S; behind the lip it is open in the rear part and filled in front
  const shell = z => { const back = clamp((z + 0.275) / 0.043), nose = clamp((-0.900 - z) / 0.10); return lerp(lerp(0.774, 0.795, nose * nose), 0.830, 1 - Math.sqrt(1 - back * back)); }, open2 = z => ss(-0.655, -0.600, z) * ss(-0.236, -0.262, z);
  const row = (z, j) => { const x = shell(z), y = lip(z); return j <= 7 ? [x + 0.010 * Math.pow(1 - j / 7, 2), lerp(0.47, y - 0.016, j / 7)] : [[x - 0.0025, y - 0.014], [x - 0.0045, y - 0.008], [x - 0.0030, y - 0.0015], [x + 0.0015, y + 0.0015], [x + 0.0065, y + 0.0005], [lerp(x + 0.020, x + 0.0095, open2(z)), lerp(y + 0.003, y - 0.008, open2(z))], [lerp(0.833, x + 0.012, open2(z)), lerp(y + 0.007, y - 0.070, open2(z))]][j - 8]; };
  const zs = Array.from({ length: 53 }, (_, i) => (i < 40 ? lerp(-0.985, -0.300, i / 40) : lerp(-0.300, -0.232, (i - 40) / 12)));
  both(facing(grid(52, 7, (u, v, i, j) => { const z = zs[i], [x, y] = row(z, j); return [x, y, z]; }), [0, 1.1, -0.4]), PAL.doorCarpet);
  both(facing(grid(52, 7, (u, v, i, j) => { const z = zs[i], [x, y] = row(z, j + 7); return [x, y, z]; }), [0, 1.3, -0.4]), PAL.trim);
  // speaker behind woven cloth, let into the carpet with a soft edge
  put(plate(circle(0.077, 44), [], { depth: 0.004, bevel: 0.0025, max: 0.03, bulge: (x, y) => 0.003 * (1 - (x * x + y * y) / 0.0059) }), PAL.mesh, -0.868, 0.613, 0.0030, 0, 0, shell(-0.868) + 0.003);
  put(lathe([[0.0745, 0.0020], [0.0765, 0.0040], [0.0790, 0.0046], [0.0820, 0.0036], [0.0855, 0.0005], [0.0860, -0.004]].reverse(), 48), PAL.doorCarpet, -0.868, 0.613, 0.0010, 0, 0, shell(-0.868) + 0.003);

  // the joint above the louvres; the reflector in its shallow bed; the louvres, long soft ribs with round ends
  put(tube([[-0.160, 0.0, 0], [0.05, -0.002, 0], [0.235, 0.0, 0]], 0.0011, { n: 6, m: 6 }), PAL.gap, 0, 0.668, 0.0002);
  put(plate(roundRect(0.140, 0.029, 0.0135), [roundRect(0.131, 0.0205, 0.0098)], { depth: 0.006, bevel: 0.0022, max: 0.04 }), PAL.trim, -0.010, 0.697, 0.0022);
  put(plate(roundRect(0.133, 0.022, 0.0105), [], { depth: 0.006, bevel: 0.0025, max: 0.04 }), PAL.reflector, -0.010, 0.697, 0.0022);
  for (let i = 0; i < 8; i++) { const w = 0.245 - 0.0045 * i * i * 0.5, y = 0.648 - i * 0.0195; put(loft([-1, -0.985, -0.95, -0.88, 0, 0.88, 0.95, 0.985, 1].map(t => { const k = Math.sqrt(Math.max(0.001, 1 - Math.max(0, (Math.abs(t) - 0.88) / 0.12) ** 2)); return circle(1, 12).map(([a, b]) => [t * w / 2, a * 0.0085 * k, b * 0.0062 * k]); })), PAL.trim, -0.083, y, 0.0005, 0, -0.04); }
}
