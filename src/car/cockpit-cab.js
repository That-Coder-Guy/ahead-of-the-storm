// The cab around the driver: pillars, door frames, doors, headliner, visors, rear wall, floor, seat, belts, pedals.
import { windshieldPoint } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, sweep, tube, lathe, loft, at, lerp, clamp, ss, circle } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

/** Lateral position (|x|) of the side-glass plane at height y: it contains the windshield's side edges. */
export const sideX = y => 0.80 - 0.135 * (y - 1.115) / 0.66;
/** Side window opening, [z, y] corners: front bottom, front top, rear top, rear bottom. */
export const SIDE_WINDOW = [[-0.798, 1.100], [-0.312, 1.672], [0.355, 1.684], [0.430, 1.100]];
/** Rear window: centre z, half width, y range */
export const REAR_WINDOW = { z: 0.69, hw: 0.555, y0: 1.190, y1: 1.700, r: 0.055 };

const both = (B, g, m) => { B.add(g, m); B.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1])); };

export function buildCab(B) {
  pillars(B); doors(B); roof(B); rear(B); floor(B); seat(B); belts(B); pedals(B);
}

/** Ring sweep along a path in the side plane. path: [z,y][]; section: [outward from the window, toward the cabin][] */
function sideRail(path, section) {
  const n = path.length; const rings = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)]; let tz = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tz, ty); tz /= l; ty /= l; const mz = -ty, my = tz; // left normal; path runs front-bottom → top → rear-bottom so this points away from the opening
    return section.map(([o, c]) => { const y = p[1] + my * o; return [sideX(y) - c, y, p[0] + mz * o]; });
  });
  return loft(rings);
}

function pillars(B) {
  // A-pillar cover, from the windshield seal back to the door frame. +x side; mirrored for the other
  const sec = fillet([[0.022, -0.012, 0.005], [0.030, 0.010, 0.014], [0.026, 0.036, 0.016], [0.004, 0.056, 0.006], [-0.022, 0.056], [-0.036, 0.0], [-0.012, -0.022]], { seg: 5 });
  const rings = []; for (let i = 0; i <= 28; i++) { const v = lerp(-0.12, 1.07, i / 28), w = windshieldPoint(1, v), room = lerp(SIDE_WINDOW[0][0], SIDE_WINDOW[1][0], (w[1] - 1.1) / 0.572) - 0.062 - w[2]; const fat = 1 + 0.5 * ss(0.8, 1, v); rings.push(sec.map(([dx, dz]) => [w[0] - dx * fat, w[1], w[2] + (dz > 0 ? dz * room / 0.056 : dz)])); }
  both(B, loft(rings), PAL.trimLight);
  // assist handle on the passenger pillar
  const hp = [0.16, 0.22, 0.32, 0.55, 0.62, 0.68].map((v, i) => { const w = windshieldPoint(1, v); const off = [0.022, 0.056, 0.066, 0.066, 0.056, 0.022][i]; return [w[0] - off, w[1], w[2] + 0.022]; });
  B.add(tube(hp, 0.0095, { n: 30, m: 10 }), PAL.trimDark);
  // black gasket along the foot and the head of the windshield (the pillar covers hide it at the sides)
  for (const [v, k] of [[0, 1], [1, -1]]) B.add(facing(grid(40, 3, (u, w, i, j) => { const p = windshieldPoint(lerp(0.004, 0.996, u), v), a = [0, 0.003, 0.013, 0.016][j], up = j === 1 || j === 2 ? 1 : 0; return [p[0], p[1] + k * a * 0.74 - 0.003 * up, p[2] + k * a * 0.67 + 0.004 * up]; }), [0, 1.4, 1]), PAL.rubber);
  // door frame in body colour with weatherstrip and glass run
  const path = fillet([[SIDE_WINDOW[0][0] - 0.018, SIDE_WINDOW[0][1] - 0.02], [...SIDE_WINDOW[1], 0.05], [...SIDE_WINDOW[2], 0.05], [SIDE_WINDOW[3][0] + 0.003, SIDE_WINDOW[3][1] - 0.02]], { closed: false, seg: 9, step: 0.03 });
  both(B, sideRail(path, fillet([[0.004, -0.016], [0.004, 0.010, 0.005], [0.038, 0.014, 0.008], [0.044, -0.018]], { seg: 4 })), PAL.paintInner);
  both(B, sideRail(path, fillet([[0.036, 0.002], [0.037, 0.0165, 0.004], [0.049, 0.0175, 0.005], [0.054, 0.002]], { seg: 4 })), PAL.rubber);
  both(B, sideRail(path, fillet([[-0.007, -0.012], [-0.006, 0.0035, 0.003], [0.006, 0.0075, 0.003], [0.008, -0.012]], { seg: 3 })), PAL.rubber);
  // B-pillar cover, floor to roof, from the door seal round to the rear wall
  // its front edge stays tucked behind the seal: straight up the back of the window, then forward round the seal's upper corner
  const [cz, cy] = [SIDE_WINDOW[2][0] - 0.052, SIDE_WINDOW[2][1] - 0.050], bend = y => (y > cy ? cz + Math.sqrt(Math.max(0, 0.099 ** 2 - (y - cy) ** 2)) : 9);
  const bp = facing(grid(8, 40, (u, v) => { const y = v < 0.6 ? lerp(0.48, 1.60, v / 0.6) : lerp(1.60, 1.708, (v - 0.6) / 0.4), zf = Math.min(0.478 - 0.075 * ss(1.1, 1.7, y), bend(y)), x = sideX(Math.max(y, 1.1)) - 0.008; const a = u; return [x - 0.034 * Math.sin(Math.min(1, a * 2.2) * Math.PI / 2) - 0.05 * ss(0.5, 1, a), y, lerp(zf, 0.692, a)]; }), [0, 1.1, 0.2]);
  both(B, bp, PAL.trimLight);
}

function doors(B) {
  const Z0 = -0.925, Z1 = 0.468;
  // inner skin: rolled sill, face, slight waist, map-pocket swell
  const prof = fillet([[0.802, 1.092], [0.790, 1.101, 0.005], [0.766, 1.100, 0.014], [0.757, 1.00], [0.757, 0.72, 0.04], [0.752, 0.50]], { closed: false, seg: 6, step: 0.03 });
  const sk = facing(grid(48, prof.length - 1, (u, v, i, j) => { const z = lerp(Z0, Z1, u), [x, y] = prof[j]; const edge = 0.010 * (ss(0.985, 1, u) + 1 - ss(0, 0.015, u)); return [x + edge, y - edge * 0.6, z]; }), [0, 1.3, 0]);
  both(B, sk, PAL.door);
  // felt wipe and glass slot
  both(B, facing(grid(30, 1, (u, v) => [0.8015 + v * 0.018, 1.0925 - v * 0.004, lerp(Z0 + 0.10, Z1 - 0.03, u)]), [0, 3, 0]), PAL.black);
  // outer half of the door top, painted
  const op = fillet([[0.8155, 1.075], [0.8175, 1.0955, 0.004], [0.870, 1.094, 0.03], [0.945, 1.060, 0.05], [0.968, 0.98]], { closed: false, seg: 6 });
  both(B, facing(grid(24, op.length - 1, (u, v, i, j) => [op[j][0], op[j][1], lerp(-0.90, 0.50, u)]), [1.2, 2.5, 0]), PAL.paintInner);
  const RY = Math.PI / 2; // plates are built facing +Z; the left door faces +X
  const L = (x, y, z, rx = 0) => at(-x, y, z, rx, RY, 0);
  const put = (g, m, x, y, z, rx) => { const M = L(x, y, z, rx); B.add(g, m, M); B.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1]).multiply(M)); };
  // in plate coordinates +X runs toward −Z (forward)
  put(plate(fillet([[-0.36, -0.105, 0.03], [0.44, -0.105, 0.03], [0.52, 0.055, 0.05], [-0.36, 0.055, 0.03]], { step: 0.09 }), [], { depth: 0.006, bevel: 0.004, seg: 2, max: 0.09 }), PAL.doorInsert, 0.7515, 0.985, -0.04);
  put(plate(fillet([[-0.40, -0.115, 0.03], [0.80, -0.115, 0.05], [0.80, 0.085, 0.05], [-0.40, 0.085, 0.03]], { step: 0.08 }), [], { depth: 0.03, bevel: 0.012, seg: 4, max: 0.08 }), PAL.door, 0.727, 0.645, 0.02);
  put(roundBox(1.02, 0.012, 0.05, 0.005, { n: [10, 1, 2] }), PAL.black, 0.7415, 0.734, -0.18);
  // armrest with pull cup
  put(roundBox(0.40, 0.052, 0.070, 0.020, { n: [14, 2, 3], seg: 4, deform: p => [p[0], p[1] + 0.006 * Math.cos(p[0] * 7) - 0.010 * ss(0.10, 0.20, p[0]), p[2] - 0.022 * ss(0.05, 0.20, p[0])] }), PAL.door, 0.727, 0.885, 0.10);
  put(roundBox(0.10, 0.004, 0.026, 0.0015, { n: 2 }), PAL.black, 0.716, 0.9125, 0.03);
  // window crank
  put(lathe([[0, -0.004], [0.021, -0.004], [0.021, 0.004], [0.017, 0.010], [0, 0.0115]], 26), PAL.trimDark, 0.7515, 0.835, -0.30);
  put(loft([[-0.004, 0.012, 0.010, 0.006], [0.03, 0.017, 0.009, 0.005], [0.085, 0.024, 0.008, 0.0045], [0.108, 0.027, 0.009, 0.0045]].map(([x, z, w, t]) => circle(1, 12).map(([a, b]) => [x, a * w, z + b * t])), { caps: true }), PAL.chromeDull, 0.7515, 0.835, -0.30, 0.3);
  put(lathe([[0, 0.02], [0.008, 0.020], [0.0085, 0.026], [0.012, 0.034], [0.0125, 0.046], [0.009, 0.053], [0, 0.0545]], 20), PAL.trimDark, 0.7515, 0.835 - 0.030, -0.402);
  // latch handle in its chrome cup
  put(plate(roundRect(0.118, 0.050, 0.014), [], { depth: 0.006, bevel: 0.003, max: 0.03 }), PAL.trimDark, 0.7485, 1.012, -0.33);
  put(roundBox(0.092, 0.022, 0.008, 0.0038, { n: [6, 2, 1], deform: p => [p[0], p[1], p[2] + 0.006 * Math.cos(p[0] * 30)] }), PAL.chrome, 0.742, 1.012, -0.333);
  // lock pin through the sill
  const pin = lathe([[0, 0], [0.0036, 0], [0.0036, 0.020], [0.0060, 0.0225], [0.0062, 0.030], [0.0048, 0.0345], [0, 0.0355]], 16);
  both(B, pin.clone().applyMatrix4(at(0.780, 1.099, 0.33, -Math.PI / 2)), PAL.trimDark);
  // speaker grille
  const sg = []; for (let i = -6; i <= 6; i++) { const w = 2 * Math.sqrt(Math.max(0, 0.068 ** 2 - (i * 0.0098) ** 2)); if (w > 0.03) sg.push(roundRect(w, 0.0052, 0.0024, 0, i * 0.0098, 2)); }
  put(plate(Array.from({ length: 40 }, (_, i) => [Math.cos(i / 40 * 6.28318) * 0.082, Math.sin(i / 40 * 6.28318) * 0.082]), sg, { depth: 0.008, bevel: 0.0014, seg: 1, max: 0.08 }), PAL.trimDark, 0.721, 0.640, -0.56);
}

function roof(B) {
  const HL = (x, z) => 1.772 - 0.072 * Math.pow(Math.abs(x) / 0.672, 4) - 0.022 * ss(0.45, 0.69, z) - 0.006 * (1 - ss(-0.36, -0.1, z));
  const zf = x => windshieldPoint(x / 0.665 * 0.5 + 0.5, 1)[2] + 0.030;
  B.add(facing(grid(36, 24, (u, v) => { const x = lerp(-0.672, 0.672, u), z = lerp(zf(x), 0.70, v); return [x, HL(x, z), z]; }), [0, 0, 0]), PAL.headliner);
  // header rail across the top of the windshield
  const hs = fillet([[-0.004, 0.012], [-0.006, -0.010, 0.006], [0.030, -0.026, 0.012], [0.066, -0.018, 0.006], [0.068, 0.012]], { seg: 4 }); // [back, up]
  const rings = []; for (let i = 0; i <= 40; i++) { const u = lerp(-0.0, 1.0, i / 40), p = windshieldPoint(u, 0.985); rings.push(hs.map(([b, y]) => [p[0], p[1] + y - 0.002, p[2] + b])); }
  B.add(loft(rings), PAL.trimLight);
  // sun visors, folded up
  for (const s of [-1, 1]) {
    B.add(plate(roundRect(0.395, 0.150, 0.030, 0, 0, 6, 0.03), [], { depth: 0.015, bevel: 0.0065, seg: 4, max: 0.05, back: true, bulge: (x, y) => 0.002 * Math.cos(y * 18) }), PAL.visor, at(s * 0.375, 1.731, -0.205, Math.PI / 2 - 0.10));
    B.add(tube([[s * 0.60, 1.744, -0.292], [s * 0.57, 1.736, -0.283], [s * 0.18, 1.736, -0.283], [s * 0.155, 1.750, -0.285]], 0.0038, { n: 24, m: 8 }), PAL.chromeDull);
    B.add(lathe([[0, 0], [0.018, 0], [0.018, 0.004], [0.010, 0.010], [0, 0.011]], 20), PAL.trimLight, at(s * 0.600, 1.758, -0.292, Math.PI / 2));
  }
  // dome lamp
  B.add(plate(roundRect(0.115, 0.062, 0.012), [], { depth: 0.012, bevel: 0.004, max: 0.03 }), { ...PAL.trimLight, c: [0.42, 0.40, 0.35] }, at(0, 1.760, 0.12, Math.PI / 2));
  B.add(plate(roundRect(0.080, 0.044, 0.008), [], { depth: 0.006, bevel: 0.003, max: 0.03 }), { c: [0.55, 0.54, 0.50], r: 0.25, l: 4, s: 0, d: 0 }, at(0, 1.755, 0.12, Math.PI / 2));
}

function rear(B) {
  const W = REAR_WINDOW, yc = (W.y0 + W.y1) / 2, h = W.y1 - W.y0;
  B.add(plate(fillet([[-0.76, 0.47, 0.02], [0.76, 0.47, 0.02], [0.755, 1.10], [0.690, 1.775, 0.05], [-0.690, 1.775, 0.05], [-0.755, 1.10]], { step: 0.12, seg: 3 }), [roundRect(W.hw * 2, h, W.r, 0, yc, 6, 0.10)], { depth: 0.03, bevel: 0.006, max: 0.11 }), PAL.trimLight, at(0, 0, W.z, 0, Math.PI));
  const ring = roundRect(W.hw * 2 - 0.004, h - 0.004, W.r, 0, yc, 8, 0.05).map(p => [p[0], p[1], W.z + 0.004]);
  B.add(sweep(ring, circle(0.0085, 8), { closed: true, up: [0, 0, 1] }), PAL.rubber);
}

function floor(B) {
  const y = (x, z) => { const hump = 0.150 * Math.exp(-Math.pow(Math.abs(x) / 0.20, 3)) * (1 - 0.3 * ss(-0.2, 0.3, z)); const toe = 0.30 * Math.pow(clamp((-0.68 - z) / 0.32), 1.1); return 0.470 + Math.max(hump, toe) + 0.004 * Math.sin(x * 26) * Math.sin(z * 21) * 0.4; };
  B.add(facing(grid(48, 44, (u, v) => { const x = lerp(-0.77, 0.77, u), z = lerp(-1.005, 0.70, v); return [x, y(x, z), z]; }), [0, 2, 0]), PAL.floor);
  B.add(facing(grid(20, 10, (u, v) => [lerp(-0.80, 0.80, u), lerp(0.70, 1.04, v), -1.0]), [0, 0.9, 0]), PAL.gap);
  // dark inner shell behind the door skins and kick panels, so no daylight shows through joints
  for (const s of [-1, 1]) B.add(facing(grid(14, 6, (u, v) => [s * 0.800, lerp(0.42, 1.09, v), lerp(-1.0, 0.70, u)]), [0, 0.8, -0.2]), PAL.gap);
  // ribbed rubber mats
  for (const s of [-1, 1]) {
    const m = roundBox(0.44, 0.40, 0.010, 0.004, { n: [44, 3, 1], seg: 1, deform: p => { const X = s * 0.46 + p[0], Z = -0.47 - p[1]; const rib = 0.0025 * (Math.abs((p[0] * 60) % 1) < 0.5 ? 1 : 0) * (Math.abs(p[0]) < 0.19 && Math.abs(p[1]) < 0.17 ? 1 : 0); return [X, y(X, Z) + 0.008 + p[2] * 0.6 + rib * (p[2] > 0 ? 1 : 0), Z]; } });
    B.add(m, PAL.rubber);
  }
}

function seat(B) {
  // three-across bench: vinyl shell with raised pleated cloth panels
  const pleat = (x, w, k) => 0.0045 * Math.pow(Math.abs(Math.cos(x / w * Math.PI * k)), 0.35);
  const cushion = (cx, w, k) => {
    B.add(roundBox(w - 0.006, 0.170, 0.58, 0.055, { n: [10, 3, 14], seg: 5, deform: p => { const e = Math.abs(p[0]) / (w / 2); return [cx + p[0], 0.730 + p[1] + (p[1] > 0 ? 0.020 * ss(0.55, 0.95, e) - 0.020 * Math.exp(-(((p[2] - 0.06) / 0.22) ** 2)) * (1 - e * e) : 0) - 0.05 * (p[2] / 0.58), -0.005 + p[2]]; } }), PAL.seatVinyl);
    B.add(roundBox(w * 0.76, 0.030, 0.50, 0.013, { n: [44, 1, 7], seg: 2, deform: p => { const e = Math.abs(p[0]) / (w / 2); return [cx + p[0], 0.806 + p[1] + (p[1] > 0 ? pleat(p[0], w * 0.76, k) : 0) + 0.014 * ss(0.55, 0.95, e) - 0.020 * Math.exp(-(((p[2] - 0.06) / 0.22) ** 2)) * (1 - e * e) - 0.05 * (p[2] / 0.58), -0.012 + p[2]]; } }), PAL.cloth);
  };
  const lean = 0.30, base = [0.815, 0.235];
  const back = (cx, w, k, H) => {
    const P = (x, a, d) => { const h = a; return [cx + x, base[0] + h * Math.cos(lean) + d * Math.sin(lean), base[1] + h * Math.sin(lean) - d * Math.cos(lean)]; }; // a: up the backrest, d: toward the driver
    B.add(roundBox(w - 0.006, H, 0.135, 0.050, { n: [10, 14, 3], seg: 5, deform: p => { const e = Math.abs(p[0]) / (w / 2); return P(p[0] * (1 - 0.06 * ss(0.3, 0.5, p[1] / H)), p[1] + H / 2 - 0.03, p[2] + (p[2] > 0 ? 0.018 * ss(0.55, 0.95, e) : 0)); } }), PAL.seatVinyl);
    B.add(roundBox(w * 0.76, H * 0.80, 0.030, 0.013, { n: [44, 7, 1], seg: 2, deform: p => { const e = Math.abs(p[0]) / (w / 2); return P(p[0], p[1] + H * 0.47 - 0.02, 0.062 + p[2] + (p[2] > 0 ? pleat(p[0], w * 0.76, k) : 0) + 0.012 * ss(0.55, 0.95, e) + 0.008 * Math.sin((p[1] / H + 0.5) * 3.14)); } }), PAL.cloth);
  };
  for (const [cx, w, k, H] of [[-0.415, 0.52, 7, 0.60], [0.0, 0.305, 4, 0.545], [0.415, 0.52, 7, 0.60]]) { cushion(cx, w, k); back(cx, w, k, H); }
  // head restraints on twin posts
  for (const s of [-1, 1]) {
    B.add(roundBox(0.250, 0.125, 0.085, 0.036, { n: [8, 4, 3], seg: 5, deform: p => [s * 0.415 + p[0], 1.470 + p[1] * 1 + 0.02 * p[2], 0.408 + p[2] + p[1] * 0.24 + 1.4 * p[0] * p[0]] }), PAL.seatVinyl);
    for (const q of [-1, 1]) B.add(tube([[s * 0.415 + q * 0.055, 1.36, 0.392], [s * 0.415 + q * 0.055, 1.44, 0.412]], 0.0055, { n: 3, m: 10 }), PAL.chromeDull);
  }
}

function belts(B) {
  const strap = (pts, up) => sweep(pts, fillet([[-0.0235, -0.0006], [0.0235, -0.0006], [0.0235, 0.0006], [-0.0235, 0.0006]], { seg: 1 }), { up });
  for (const s of [-1, 1]) {
    B.add(strap([[s * 0.688, 1.500, 0.545], [s * 0.690, 1.30, 0.540], [s * 0.694, 1.05, 0.535], [s * 0.700, 0.80, 0.530], [s * 0.705, 0.60, 0.525]], [1, 0, 0]), PAL.belt);
    B.add(roundBox(0.012, 0.050, 0.070, 0.005, { n: 2 }), PAL.trimLight, at(s * 0.690, 1.515, 0.545));
    B.add(plate(roundRect(0.056, 0.060, 0.008), [roundRect(0.046, 0.010, 0.002, 0, 0.014, 2)], { depth: 0.003, bevel: 0.0008, max: 0.03, back: true }), PAL.chromeDull, at(s * 0.682, 0.92, 0.532, 0, -s * Math.PI / 2));
    B.add(roundBox(0.034, 0.075, 0.020, 0.005, { n: 2 }), PAL.trimDark, at(s * 0.155, 0.850, 0.200, -0.5));
  }
}

function pedals(B) {
  const ped = (x, y, z, w, h, tilt) => {
    const M = at(x, y, z, tilt); B.add(roundBox(w, h, 0.012, 0.005, { n: 3 }), PAL.rubber, M);
    for (let i = 0; i < 5; i++) B.add(roundBox(w * 0.82, h * 0.07, 0.004, 0.0015, { n: 2, seg: 1 }), PAL.rubber, M.clone().multiply(at(0, (i - 2) * h * 0.17, 0.0065)));
    B.add(tube([[x, y + h * 0.3, z - 0.01], [x, y + 0.13, z - 0.05], [x, y + 0.30, z - 0.09]], 0.006, { n: 10, m: 8 }), PAL.gap);
  };
  ped(-0.425, 0.640, -0.735, 0.115, 0.062, -0.55); ped(-0.262, 0.605, -0.765, 0.055, 0.130, -0.75); ped(-0.690, 0.625, -0.800, 0.062, 0.050, -0.5);
}
