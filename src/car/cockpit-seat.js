// Bench, belts, floor and pedals.
import { CAB } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, sweep, tube, lathe, loft, curve, at, lerp, clamp, ss, circle, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { printed } from './cockpit-touch.js';

export function buildSeat(B) {
  bench(B); belts(B); floor(B); pedals(B);
}

const HALF = 0.739, PITCH = 0.030, GROUPS = [-0.44, 0, 0.44], FAR = 0.05;
/** Rolled pleats, three groups of four between five stitched lines: how far across a roll (0 seam .. 1 crest), how far to the next seam in metres, how deep inside a group */
const pleat = x => { for (const c of GROUPS) { const q = (x - c) / PITCH; if (Math.abs(q) < 2.0001) return { puff: Math.pow(Math.abs(Math.sin(q * Math.PI)), 0.55), gap: Math.abs(q - Math.round(q)) * PITCH, inside: 1 }; } return { puff: 0, gap: Math.min(FAR, ...GROUPS.map(c => Math.abs(Math.abs(x - c) - 2 * PITCH))), inside: 0 }; };
/** Points along a section [z, y] with their length from its start; marks [z, y] get a row of their own and close neighbours */
function section(pts, marks) {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const on = marks.map(m => { let b = 0; pts.forEach((p, i) => { if (Math.hypot(p[0] - m[0], p[1] - m[1]) < Math.hypot(pts[b][0] - m[0], pts[b][1] - m[1])) b = i; }); return s[b]; });
  const all = [...new Set([...s, ...on.flatMap(m => [-0.016, -0.007, -0.003, 0, 0.003, 0.007, 0.016].map(d => m + d))].map(v => +v.toFixed(5)))].sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i - 1] > 0.0012);
  return { on, rows: all.map(v => { let i = 1; while (i < s.length - 1 && s[i] < v) i++; const t = clamp((v - s[i - 1]) / (s[i] - s[i - 1])), j = Math.max(1, i - 1), k = Math.min(s.length - 1, i + 1), dz = pts[k][0] - pts[j - 1][0], dy = pts[k][1] - pts[j - 1][1], l = Math.hypot(dz, dy); return { z: lerp(pts[i - 1][0], pts[i][0], t), y: lerp(pts[i - 1][1], pts[i][1], t), s: v, nz: -dy / l, ny: dz / l }; }) };
}

function bench(B) {
  const cols = [0.739, 0.7385, 0.736, 0.731, 0.722, 0.708, 0.69, 0.665, 0.63, 0.59, 0.55, 0.525, 0.507].flatMap(x => [-x, x]); for (const c of GROUPS) { for (let i = -2; i <= 2; i++) for (const d of i < 2 ? [0, 0.08, 0.26, 0.5, 0.74, 0.92] : [0]) cols.push(c + (i + d) * PITCH); cols.push(c - 0.068, c + 0.068); }
  for (const s of [-1, 1]) cols.push(s * 0.09, s * 0.125, s * 0.17, s * 0.22, s * 0.27, s * 0.315, s * 0.35);
  const xs = [...new Set(cols.map(x => +x.toFixed(5)))].sort((a, b) => a - b), nx = xs.length - 1, us = xs.map(x => x / (2 * HALF) + 0.5);
  /** Skin stretched over a section. f(x, row) → [out along the section's normal, metres to the nearest cross seam] */
  const skin = ({ rows }, f, eye) => {
    const g = grid(nx, rows.length - 1, (u, v, i, j) => { const x = xs[i], r = rows[j], round = Math.max(0, (Math.abs(x) - HALF + 0.045) / 0.045), e = 0.040 * (1 - Math.sqrt(Math.max(0, 1 - round * round))), [o] = f(x, r); return [x, r.y + r.ny * (o - e), r.z + r.nz * (o - e)]; }, { us }), uv = g.attributes.uv.array;
    for (let j = 0, k = 0; j < rows.length; j++) for (let i = 0; i <= nx; i++, k += 2) { uv[k] = pleat(xs[i]).gap; uv[k + 1] = f(xs[i], rows[j])[1]; } return facing(g, eye);
  };
  const dent = (d, w) => Math.exp(-((d / w) ** 2)), cushion = (x, s) => 0.017 * dent(Math.abs(x) - 0.43, 0.20) * dent(s, 0.21);
  // cushion: underside, boxed front, a double seam, the big front roll, the top falling 12 degrees to the back
  const cu = section(fillet([[-0.300, 0.716], [-0.374, 0.722, 0.022], [-0.404, 0.815, 0.09], [-0.372, 0.889, 0.062], [0.090, 0.790], [0.200, 0.770]], { closed: false, seg: 9, step: 0.035 }), [[-0.400, 0.806]]), HEM = cu.on[0];
  B.add(skin(cu, (x, r) => { const { puff, gap, inside } = pleat(x), up = ss(HEM + 0.004, HEM + 0.045, r.s), d = Math.abs(r.s - HEM); return [(inside ? puff * 0.0078 - 0.0062 : -0.0062 * dent(gap, 0.013)) * up - cushion(x, r.z + 0.06) + 0.004 * (1 - up) * Math.sin(clamp((HEM - r.s) / 0.08) * Math.PI) - 0.0035 * dent(d, 0.0035), Math.min(d, FAR)]; }, [0, 60, -20]), PAL.seat);
  // back, 24 degrees from upright, over the top and down behind; each group of pleats is caught by a short tuck at half height and starts anew below it
  const bk = section(fillet([[0.045, 0.745], [0.040, 0.800, 0.05], [0.215, 1.255, 0.050], [0.262, 1.291, 0.035], [0.310, 1.268, 0.03], [0.322, 1.10], [0.310, 0.60]], { closed: false, seg: 7, step: 0.035 }), [[0.1346, 1.045]]), TUCK = bk.on[0];
  B.add(skin(bk, (x, r) => {
    const { puff, gap, inside } = pleat(x), front = 1 - ss(0.215, 0.262, r.z), low = ss(0.79, 0.84, r.y), d = r.s - TUCK, side = inside ? 1 : Math.exp(-((Math.min(...GROUPS.map(c => Math.abs(Math.abs(x - c) - 2 * PITCH))) / 0.020) ** 2));
    const rise = d > 0 ? ss(0, 0.012, d) : lerp(0.18, 1, ss(0.0, 0.11, -d)), lie = 0.015 * dent(Math.abs(x) - 0.43, 0.20) * dent(r.y - 0.94, 0.15), bolster = 0.010 * ss(0.50, 0.66, Math.abs(x)) * ss(1.28, 1.15, r.y);
    return [front * low * ((inside ? puff * 0.0082 * rise - 0.0062 : -0.0062 * dent(gap, 0.013)) - lie + bolster - side * (0.013 * dent(d, 0.0055) + 0.006 * dent(d + 0.012, 0.030))), front > 0.5 && inside ? Math.min(Math.abs(d), FAR) : FAR];
  }, [0, 60, -40]), PAL.seat);
  const plain = g => { const uv = g.attributes.uv.array; uv.fill(FAR); return g; };
  for (const s of [-1, 1]) { // closed ends
    for (const sec of [cu, bk]) B.add(plain(facing(plateYZ(sec.rows.filter((_, i, l) => !(i % 2) || i === l.length - 1).map(r => [r.z - r.nz * 0.040, r.y - r.ny * 0.040]), s * HALF), [s * 3, 0.9, 0])), PAL.seat);
    headRest(B, s, plain);
    // riser: moulded plastic with two rounded windows, bolted to the floor
    B.add(plate(roundRect(0.400, 0.210, 0.02, -0.150, 0.610), [roundRect(0.10, 0.09, 0.022, -0.255, 0.615, 6), roundRect(0.10, 0.09, 0.022, -0.045, 0.615, 6)], { depth: 0.012, bevel: 0.004, max: 0.08 }), PAL.trim, at(s * 0.700, 0, 0, 0, s * Math.PI / 2, 0, [-s, 1, 1]));
  }
  B.add(facing(grid(20, 3, (u, v) => [lerp(-0.70, 0.70, u), lerp(CAB.floorY, 0.735, v), lerp(-0.353, -0.330, v)]), [0, 0.7, -2]), PAL.trim);
}
/** Head restraint in vinyl: a rounded trapezoid, wider below than on top, its two shells joined by a seam round the edge. It sits almost on the backrest, its posts in black sleeves. */
function headRest(B, s, plain) {
  const out = fillet([[-0.180, 0.004, 0.030], [0.180, 0.004, 0.030], [0.168, 0.120, 0.12], [0.128, 0.188, 0.055], [-0.128, 0.188, 0.055], [-0.168, 0.120, 0.12]], { seg: 6, step: 0.028 }), c = [0, 0.092], T = 0.052, n = out.length;
  const D = [1, 0.992, 0.97, 0.93, 0.87, 0.78, 0.64, 0.44, 0.22, 0], ring = (k, z) => out.map(([x, y]) => [lerp(c[0], x, k), lerp(c[1], y, k), z]);                             // front and back shells: domed, with a tight edge
  const g = outward(loft([...D.slice().reverse().map(k => ring(k, -T * Math.pow(1 - Math.pow(k, 5), 0.42) - 0.003)), ring(0.990, 0), ...D.map(k => ring(k, T * 0.9 * Math.pow(1 - Math.pow(k, 5), 0.42) + 0.003))])), uv = plain(g).attributes.uv.array;
  for (let j = 0; j < 2 * D.length + 1; j++) for (let i = 0; i < n; i++) uv[(j * n + i) * 2 + 1] = Math.min(FAR, Math.abs(j - D.length) * 0.006 + (Math.abs(j - D.length) > 1 ? 0.01 : 0));
  B.add(g, PAL.seat, at(s * 0.431, 1.2935, 0.268, -0.14)); for (const x of [-0.075, 0.075]) B.add(roundBox(0.040, 0.022, 0.034, 0.006, { n: 1, seg: 2 }), PAL.seal, at(s * 0.431 + x, 1.291, 0.268));
}
/** flat panel in the plane x = const from a [z, y] outline */
function plateYZ(o, x) { const g = plate(o, [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.09 }), p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { const z = p[i], d = p[i + 2]; p[i] = x - d; p[i + 2] = z; const nz = n[i], nx = -n[i + 2]; n[i] = nx; n[i + 2] = nz; } return g; }

/** Three-point belts at rest: from the guide on the pillar one length runs straight down into the retractor on the sill, the other holds the tongue and ends at the front of the same box. */
function belts(B) {
  const web = fillet([[-0.0235, -0.0007, 0.0004], [0.0235, -0.0007, 0.0004], [0.0235, 0.0007, 0.0004], [-0.0235, 0.0007, 0.0004]], { seg: 1 }), strap = (pts, up, n = 22) => sweep(curve(pts, n), web, { up });
  for (const s of [-1, 1]) {
    B.add(strap([[s * 0.722, 1.468, 0.262], [s * 0.752, 1.32, 0.268], [s * 0.776, 1.05, 0.262], [s * 0.788, 0.84, 0.262], [s * 0.792, 0.69, 0.262]], [1, 0, 0]), PAL.belt);
    B.add(strap([[s * 0.716, 1.466, 0.250], [s * 0.738, 1.32, 0.240], [s * 0.758, 1.12, 0.222], [s * 0.766, 0.985, 0.206]], [1, 0, 0.15]), PAL.belt); B.add(strap([[s * 0.767, 0.968, 0.204], [s * 0.776, 0.86, 0.176], [s * 0.783, 0.76, 0.148], [s * 0.786, 0.695, 0.134]], [1, 0, 0.1]), PAL.belt);
    // guide with its cover, orange stop, tongue
    B.add(roundBox(0.020, 0.074, 0.082, 0.009, { n: 1, seg: 3 }), PAL.trim, at(s * 0.728, 1.492, 0.268, 0, 0, s * 0.33)); B.add(roundBox(0.012, 0.012, 0.062, 0.0045, { n: 1, seg: 2 }), PAL.charcoal, at(s * 0.717, 1.466, 0.257, 0, 0, s * 0.33));
    B.add(roundBox(0.0050, 0.011, 0.054, 0.002, { n: 1, seg: 2 }), PAL.buckle, at(s * 0.7595, 1.075, 0.2165, 0.12));
    const T = at(s * 0.764, 0.975, 0.205, 0, -s * Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, s * 0.9)); B.add(plate(roundRect(0.060, 0.026, 0.006), [roundRect(0.049, 0.006, 0.002, 0, 0.003, 2)], { depth: 0.0032, bevel: 0.0008, max: 0.03, back: true }), PAL.steel, T); B.add(plate(roundRect(0.026, 0.044, 0.004, 0, -0.033), [roundRect(0.012, 0.010, 0.002, 0, -0.040, 2)], { depth: 0.0026, bevel: 0.0007, max: 0.03, back: true }), PAL.steel, T);
    // retractor under a large moulded box on the sill, its front corner cut away
    B.add(plate(fillet([[0.105, 0.520, 0.012], [0.265, 0.520, 0.075], [0.318, 0.600, 0.05], [0.318, 0.690, 0.020], [0.215, 0.700, 0.030], [0.105, 0.640, 0.030]]).map(([z, y]) => [-s * z, y]), [], { depth: 0.085, bevel: 0.014, seg: 4, max: 0.05 }), PAL.trim, at(s * 0.752, 0, 0, 0, -s * Math.PI / 2)); B.add(lathe([[0.011, -0.002], [0.011, 0.002], [0.007, 0.005], [0, 0.006]], 18), PAL.trim, at(s * 0.780, 0.682, 0.134, 0, -s * Math.PI / 2));
  }
  // three buckles on short stalks out of moulded wells in the cushion: the driver's, then a pair for the passenger and the middle seat
  for (const [x, lean] of [[-0.185, 0.10], [0.125, -0.12], [0.200, 0.06]]) {
    const y = 0.806, M = at(x, y, 0.028, -0.38, 0, lean); B.add(plate(fillet([[-0.036, -0.020, 0.018], [0.036, -0.020, 0.018], [0.028, 0.032, 0.022], [-0.028, 0.032, 0.022]]), [roundRect(0.040, 0.020, 0.008, 0, 0.004)], { depth: 0.010, bevel: 0.004, max: 0.03 }), PAL.buckleBody, at(x, y + 0.0045, 0.012, -Math.PI / 2 + 0.20)); B.add(facing(grid(1, 1, (u, v) => [lerp(-0.024, 0.024, u), 0, lerp(-0.016, 0.014, v)]), [0, 9, 0]), PAL.gap, at(x, y + 0.0005, 0.004, 0.20));
    B.add(roundBox(0.022, 0.060, 0.005, 0.002, { n: 1, seg: 2 }), PAL.charcoal, M.clone().multiply(at(0, 0.010, 0)));
    B.add(roundBox(0.046, 0.074, 0.026, 0.0065, { n: 2, seg: 3, deform: ([a, b, c]) => { const t = clamp(b / 0.074 + 0.5); return [a * lerp(0.80, 1.04, t), b, c * lerp(0.82, 1.06, t)]; } }), PAL.buckleBody, M.clone().multiply(at(0, 0.069, 0)));
    B.add(roundBox(0.036, 0.0215, 0.012, 0.003, { n: 1, seg: 3 }), PAL.buckle, M.clone().multiply(at(0, 0.0975, -0.0092))); B.add(roundBox(0.030, 0.003, 0.0045, 0.001, { n: 1, seg: 1 }), PAL.gap, M.clone().multiply(at(0, 0.1055, 0.0060)));                   // button in front, slot for the tongue behind it
  }
}

/** The mat follows the pan: flat under the heels, up the toe board, over a broad low tunnel that lies right of the middle, with the soft bulges of a sheet that was pressed over it */
function floorY(x, z) {
  const top = z < -0.28 ? lerp(0.683, 0.640, (z + 0.90) / 0.62) : lerp(0.640, 0.584, clamp((z + 0.28) / 0.342)), edge = (a, b) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); }, hump = edge(-0.139 - 0.105, -0.139 + 0.030) * edge(0.201 + 0.105, 0.201 - 0.030);
  const w = 0.030, soft = (a, b) => { const h = Math.max(w - Math.abs(a - b), 0) / w; return Math.max(a, b) + h * h * w / 4; }, swell = 0.016 * Math.exp(-(((x + 0.60) / 0.085) ** 2)) + 0.012 * Math.exp(-(((x + 0.33) / 0.05) ** 2)) + 0.014 * Math.exp(-(((x - 0.52) / 0.10) ** 2));
  const toe = z > -0.93 ? 0 : Math.max(lerp(0.595, CAB.floorY, (z + 1.05) / 0.104), 0.595 + (-1.05 - z) * 4.0) + swell * ss(-0.95, -1.06, z) * 3; return soft(lerp(CAB.floorY, top, hump), toe);
}
function floor(B) {
  const zs = [-1.128, -1.112, -1.096, -1.082, -1.070, -1.060, -1.050, -1.038, -1.022, -1.0, -0.978, -0.962, -0.948, -0.934, -0.918, -0.90, ...Array.from({ length: 13 }, (_, i) => -0.86 + i * 0.05), ...Array.from({ length: 6 }, (_, i) => -0.18 + i * 0.105)];
  const xs = [...Array.from({ length: 16 }, (_, i) => -0.835 + i * 0.0385), ...Array.from({ length: 11 }, (_, i) => -0.244 + i * 0.0136), -0.09, -0.03, 0.03, 0.09, 0.14, ...Array.from({ length: 11 }, (_, i) => 0.171 + i * 0.0136), ...Array.from({ length: 13 }, (_, i) => 0.345 + i * 0.04083)];
  const g = facing(grid(xs.length - 1, zs.length - 1, (u, v) => [u, floorY(u, v), v], { us: xs, vs: zs }), [0, 2, 0]), p = g.attributes.position.array, uv = g.attributes.uv.array, n = xs.length;
  for (let i = 0; i < n; i++) for (let j = zs.length - 1, s = 0; j >= 0; j--) { const k = j * n + i; if (j < zs.length - 1) s -= Math.hypot(p[k * 3 + 1] - p[(k + n) * 3 + 1], p[k * 3 + 2] - p[(k + n) * 3 + 2]); uv[k * 2 + 1] = s + zs[zs.length - 1]; }      // metres on the unrolled mat, so that the scales keep their size on the slopes
  for (let j = 0; j < zs.length; j++) { let s = 0, c = 0; for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; if (i) s += Math.hypot(p[k] - p[k - 3], p[k + 1] - p[k - 2]); uv[(j * n + i) * 2] = s; if (xs[i] <= 0.03) c = s; } for (let i = 0; i < n; i++) uv[(j * n + i) * 2] -= c; }
  B.add(g, PAL.floor);
  B.add(facing(grid(20, 6, (u, v) => [lerp(-0.88, 0.88, u), lerp(0.60, 1.20, v), -1.135]), [0, 0.9, 0]), PAL.gap);                       // firewall
  for (const s of [-1, 1]) {
    // sill plate with eight ribs lengthwise, rolling down to the mat
    const sill = [[0.870, 0.560], [0.862, 0.556]]; for (let i = 0; i < 8; i++) { const x = 0.858 - i * 0.0066, y = 0.5545 - i * 0.0009; sill.push([x, y], [x - 0.0010, y + 0.0013], [x - 0.0034, y + 0.0013], [x - 0.0044, y]); } sill.push([0.802, 0.5460], [0.796, 0.541], [0.793, 0.533], [0.791, 0.517]);
    B.add(facing(grid(5, sill.length - 1, (u, v, i, j) => [s * sill[j][0], sill[j][1], lerp(-0.93, 0.13, u)]), [0, 1.2, 0]), PAL.trim);
    // kick panel ahead of the door, with a soft fold where it turns toward the toe board
    B.add(facing(grid(10, 10, (u, v) => { const z = lerp(-1.128, -0.932, v), y = lerp(0.52, 1.00, u); return [s * (lerp(0.788, 0.846, ss(0, 1, v)) - 0.010 * Math.exp(-(((z + 1.03) / 0.03) ** 2))), y, z]; }), [0, 0.8, 0]), PAL.trim);
  }
  // hood release let into the driver's kick panel
  B.add(plate(roundRect(0.040, 0.112, 0.008), [], { depth: 0.002, bevel: 0.0008, max: 0.05 }), PAL.gap, at(-0.8285, 0.690, -0.976, 0, 1.27)); B.add(printed(roundBox(0.030, 0.100, 0.016, 0.005, { n: 3, deform: ([x, y, z]) => [x, y, z + 0.006 * Math.cos((y / 0.05 + 0.4) * 1.3)] }), 'hood', (x, y) => [y, -x]), PAL.controlPrint, at(-0.8255, 0.690, -0.976, 0, 1.27));
}

function pedals(B) {
  const bar = (pts, w, h) => sweep(curve(pts, 16), fillet([[-w / 2, -h / 2, 0.002], [w / 2, -h / 2, 0.002], [w / 2, h / 2, 0.002], [-w / 2, h / 2, 0.002]], { seg: 2 }), { up: [1, 0, 0] });
  /** ribbed rubber on a steel plate */
  const pad = (o, name, M, depth = 0.013) => { B.add(printed(plate(o, [], { depth, bevel: 0.0035, seg: 3, max: 0.03, bulge: (x, y) => -0.35 * y * y }), name), PAL.pedal, M); };
  // brake: a wide pad, a little narrower below, on a flat arm that comes down from the left of the column and bends over
  const br = at(-0.445, 0.719, -0.889, -0.50); pad(fillet([[-0.069, -0.0315, 0.006], [0.069, -0.0315, 0.006], [0.076, 0.0315, 0.005], [-0.076, 0.0315, 0.005]]), 'brake', br); B.add(bar([[-0.430, 0.730, -0.904], [-0.432, 0.775, -0.932], [-0.462, 0.870, -0.962], [-0.488, 0.960, -0.985], [-0.492, 1.067, -1.017]], 0.010, 0.026), PAL.seal);
  // accelerator: tall and narrow, its lower corner toward the door cut off, hinged on a rod
  const gas = at(-0.290, 0.712, -0.970, -0.52); pad(fillet([[-0.0275, -0.065, 0.005], [0.006, -0.065, 0.005], [0.0275, -0.036, 0.008], [0.0275, 0.065, 0.005], [-0.0235, 0.065, 0.005]]), 'gas', gas, 0.011); B.add(tube([[-0.290, 0.735, -0.990], [-0.288, 0.780, -1.030], [-0.262, 0.850, -1.060], [-0.262, 0.960, -1.085]], 0.0055, { n: 16, m: 8 }), PAL.seal);
  // parking brake: a small pad with thick ribs folded over the end of a heavy arm, high on the left
  const pk = at(-0.730, 0.780, -0.870, -0.42); pad(roundRect(0.080, 0.058, 0.007), 'park', pk, 0.030); B.add(bar([[-0.722, 0.786, -0.892], [-0.700, 0.810, -0.935], [-0.692, 0.880, -0.975], [-0.692, 1.010, -1.000]], 0.018, 0.034), PAL.seal);
}
