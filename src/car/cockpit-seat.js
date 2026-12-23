// Bench, belts, floor and pedals.
import { CAB } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, sweep, tube, at, lerp, clamp, ss } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

export function buildSeat(B) {
  bench(B); belts(B); floor(B); pedals(B);
}

const HALF = 0.739, PITCH = 0.030, GROUPS = [-0.44, 0, 0.44];
/** Rolled pleats, three groups of four: height above the plain vinyl by x */
const pleat = x => { for (const c of GROUPS) { const q = (x - c) / PITCH; if (Math.abs(q) < 2) return 0.007 * Math.pow(Math.abs(Math.sin(q * Math.PI)), 0.45); } return 0; };

function bench(B) {
  const cols = [-HALF, -0.733, -0.72, -0.705, -0.69, -0.679, -0.64, -0.59, -0.545]; for (const c of GROUPS) { for (let i = -16; i <= 16; i++) cols.push(c + i * PITCH / 8); for (const d of [0.105, 0.150, 0.195, 0.238]) if (c + d < 0.53) cols.push(c + d); } cols.push(0.545, 0.59, 0.64, 0.679, 0.69, 0.705, 0.72, 0.733, HALF); // close together only where the pleats are
  const xs = [...new Set(cols.map(x => +x.toFixed(4)))].sort((a, b) => a - b).map(x => x / (2 * HALF) + 0.5), nx = xs.length - 1;
  const wrap = (sec, f) => facing(grid(nx, sec.length - 1, (u, v, i, j) => f((u - 0.5) * 2 * HALF, sec[j], j), { us: xs }), [0, 60, 0]);
  const side = x => 0.030 * Math.pow(clamp((Math.abs(x) - HALF + 0.06) / 0.06), 2.5);                                               // the ends round off
  // cushion [z, y, how much of a pleat]: underside, front roll, top falling 12 degrees to the back
  const cu = fillet([[-0.330, 0.700], [-0.385, 0.712, 0.03], [-0.402, 0.800, 0.06], [-0.375, 0.886, 0.07], [0.080, 0.788], [0.200, 0.770]], { closed: false, seg: 8, step: 0.05 });
  const cuAt = (x, [z, y]) => { const k = ss(-0.41, -0.36, z) * ss(0.80, 0.84, y + (z + 0.36) * 0.21), sit = 0.016 * Math.exp(-(((Math.abs(x) - 0.43) / 0.17) ** 2) - ((z + 0.05) / 0.20) ** 2), e = side(x); return [x, y - e - sit * k + pleat(x) * ss(0.78, 0.84, y + (z + 0.36) * 0.21), z + e * (y < 0.84 ? 1 : 0)]; }; B.add(wrap(cu, cuAt), PAL.seat);
  // back, 24 degrees from upright, a tuck across it at half height, over the top and down behind
  const bk = fillet([[0.045, 0.745], [0.040, 0.800, 0.05], [0.215, 1.255, 0.045], [0.262, 1.291, 0.035], [0.310, 1.268, 0.03], [0.322, 1.10], [0.310, 0.60]], { closed: false, seg: 7, step: 0.04 });
  const bkAt = (x, [z, y]) => { const front = 1 - ss(0.20, 0.25, z), tuck = 0.010 * Math.exp(-(((y - 1.045) / 0.010) ** 2)), sit = 0.012 * Math.exp(-(((Math.abs(x) - 0.43) / 0.18) ** 2) - ((y - 0.95) / 0.13) ** 2), e = side(x), p = (pleat(x) * ss(0.02, 0.03, Math.abs(y - 1.045)) - tuck - sit) * front * ss(0.79, 0.83, y); return [x, y - e * ss(1.2, 1.29, y) + p * 0.4, z - p * 0.9 + e * front]; }; B.add(wrap(bk, bkAt), PAL.seat);
  for (const s of [-1, 1]) { // closed ends
    for (const [sec, f] of [[cu, cuAt], [bk, bkAt]]) B.add(facing(plateYZ(sec.map(p => { const q = f(s * HALF, p); return [q[2], q[1]]; }), s * HALF), [s * 3, 0.9, 0]), PAL.seat);
    // head restraint, wider below than on top
    B.add(roundBox(0.360, 0.205, 0.100, 0.042, { n: [8, 5, 3], seg: 5, deform: ([x, y, z]) => { const t = clamp(y / 0.205 + 0.5); return [s * 0.431 + x * lerp(1, 0.76, t), 1.3775 + y, 0.262 + z * lerp(1, 0.85, t) + y * 0.12 + 0.35 * x * x]; } }), PAL.seat);
    // riser with two windows
    B.add(plate(roundRect(0.400, 0.210, 0.02, -0.150, 0.610), [roundRect(0.10, 0.09, 0.02, -0.255, 0.615), roundRect(0.10, 0.09, 0.02, -0.045, 0.615)], { depth: 0.006, bevel: 0.002, max: 0.08 }), PAL.trim, at(s * 0.700, 0, 0, 0, s * Math.PI / 2, 0, [-s, 1, 1]));
  }
  B.add(facing(grid(20, 3, (u, v) => [lerp(-0.70, 0.70, u), lerp(CAB.floorY, 0.72, v), lerp(-0.353, -0.330, v)]), [0, 0.7, -2]), PAL.trim);
}
/** flat panel in the plane x = const from a [z, y] outline */
function plateYZ(o, x) { const g = plate(o, [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.09 }), p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { const z = p[i], d = p[i + 2]; p[i] = x - d; p[i + 2] = z; const nz = n[i], nx = -n[i + 2]; n[i] = nx; n[i + 2] = nz; } return g; }

function belts(B) {
  const strap = (pts, up) => sweep(pts, fillet([[-0.0235, -0.0006], [0.0235, -0.0006], [0.0235, 0.0006], [-0.0235, 0.0006]], { seg: 1 }), { up });
  for (const s of [-1, 1]) {
    B.add(strap([[s * 0.728, 1.462, 0.268], [s * 0.752, 1.30, 0.262], [s * 0.768, 1.05, 0.250], [s * 0.772, 0.80, 0.235], [s * 0.772, 0.66, 0.225]], [1, 0, 0]), PAL.belt);
    B.add(roundBox(0.014, 0.060, 0.075, 0.006, { n: 2 }), PAL.trim, at(s * 0.728, 1.480, 0.270, 0, 0, s * 0.33));
    B.add(plate(roundRect(0.056, 0.060, 0.008), [roundRect(0.046, 0.010, 0.002, 0, 0.014, 2)], { depth: 0.003, bevel: 0.0008, max: 0.03, back: true }), PAL.steel, at(s * 0.762, 0.95, 0.242, 0, -s * Math.PI / 2));
    B.add(roundBox(0.075, 0.170, 0.200, 0.022, { n: 3, deform: p => [p[0] * (1 - 0.3 * clamp(p[1] / 0.17 + 0.5)), p[1], p[2]] }), PAL.trim, at(s * 0.785, 0.610, 0.215));           // retractor box on the sill
  }
  for (const x of [-0.17, -0.10, 0.17]) { // three buckles, the middle seat's belongs to the driver's side
    B.add(roundBox(0.036, 0.090, 0.022, 0.006, { n: 2 }), PAL.charcoal, at(x, 0.862, 0.050, -0.35)); B.add(roundBox(0.022, 0.020, 0.006, 0.002, { n: 1 }), PAL.buckle, at(x, 0.900, 0.024, -0.35));
  }
}

function floorY(x, z) {
  const top = z < -0.28 ? lerp(0.683, 0.640, (z + 0.90) / 0.62) : lerp(0.640, 0.584, clamp((z + 0.28) / 0.342)), hump = ss(-0.139 - 0.09, -0.139 + 0.01, x) * ss(0.201 + 0.09, 0.201 - 0.01, x);
  const toe = z > -0.946 ? CAB.floorY : z > -1.05 ? lerp(0.595, CAB.floorY, (z + 1.05) / 0.104) : 0.595 + (-1.05 - z) * 4.0; return Math.max(lerp(CAB.floorY, top, hump), toe);
}
function floor(B) {
  const zs = [-1.205, -1.18, -1.15, -1.12, -1.09, -1.07, -1.05, -1.03, -1.0, -0.97, -0.946, -0.92, ...Array.from({ length: 22 }, (_, i) => -0.88 + i * 0.0565), 0.345];
  B.add(facing(grid(56, zs.length - 1, (u, v) => { const x = lerp(-0.835, 0.835, u); return [x, floorY(x, v), v]; }, { vs: zs }), [0, 2, 0]), PAL.floor);
  B.add(facing(grid(20, 6, (u, v) => [lerp(-0.88, 0.88, u), lerp(0.60, 1.20, v), -1.16]), [0, 0.9, 0]), PAL.gap);                        // firewall
  for (const s of [-1, 1]) {
    B.add(facing(grid(24, 4, (u, v, i, j) => [s * [0.870, 0.850, 0.800, 0.794, 0.790][j], [0.560, 0.548, 0.544, 0.538, 0.518][j], lerp(-0.93, 0.13, u)]), [0, 1.2, 0]), PAL.trim); // sill plate
    B.add(facing(grid(8, 8, (u, v) => [s * lerp(0.800, 0.850, ss(0, 1, u)), lerp(0.52, 1.00, v), lerp(-1.12, -0.935, u)]), [0, 0.8, 0]), PAL.trim);  // kick panel ahead of the door
  }
}

function pedals(B) {
  const ped = (x, y, z, w, h, tilt, top) => {
    const M = at(x, y, z, tilt); B.add(roundBox(w, h, 0.014, 0.006, { n: 3 }), PAL.seal, M);
    for (let i = 0; i < 5; i++) B.add(roundBox(w * 0.84, h * 0.07, 0.004, 0.0015, { n: 2, seg: 1 }), PAL.seal, M.clone().multiply(at(0, (i - 2) * h * 0.17, 0.0075)));
    B.add(tube([[x, y, z - 0.012], [x, lerp(y, top[0], 0.4), z - 0.050], [x, ...top]], 0.008, { n: 10, m: 8 }), PAL.gap);
  };
  ped(-0.445, 0.719, -0.889, 0.150, 0.063, -0.45, [1.067, -1.017]); ped(-0.290, 0.710, -0.970, 0.055, 0.130, -0.50, [1.000, -1.060]); ped(-0.730, 0.780, -0.870, 0.080, 0.060, -0.35, [1.020, -0.980]);
}
