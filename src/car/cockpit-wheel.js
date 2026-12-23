// Steering wheel, column, stalk, shift lever. Wheel space: XY is the wheel plane, +Z faces the driver, origin at the wheel's centre.
import { WHEEL } from '../core/dims.js';
import { grid, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, circle, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { printed } from './cockpit-touch.js';

export const RIM = { R: WHEEL.radius, r: 0.01475 };     // centre line and half thickness
const RAD = Math.PI / 180, TAU = Math.PI * 2, WAVES = 54, mm = pts => pts.map(p => [p[0] / 1000, p[1] / 1000]);

// ---- outlines of the right half in millimetres, traced from a photo taken square on. The gaps are where the pad ends and a spoke goes on.
const PAD = { top: [[0, 42], [48, 41.8], [80, 41.6], [93, 40]], gapUp: [[93, 40], [102, 35], [108.5, 27], [112.5, 17], [113.8, 8.5]], side: [[113.8, 8.5], [109, 1], [104.5, -10], [101.5, -20], [99, -36], [98, -52], [99, -68], [102, -82], [105.6, -92]], gapLow: [[105.6, -92], [102.5, -99], [97, -105.5], [90.5, -110.5], [82.7, -114]], arch: [[82.7, -114], [75, -106], [66, -100.5], [55, -97.2], [38, -95.4], [0, -95]] };
const UPPER = [[60, 33], [93, 41], [112, 44], [128, 51.5], [141, 60], [150, 70], [160, 85], [174, 60], [179, 20], [176, -8], [166, 2], [160, 15], [150, 22], [138, 19.5], [124, 13], [113.8, 8.5], [70, -4]];
const LOWER = [[72, -72], [105.6, -92], [118, -97.6], [131, -97], [145, -88.5], [156, -73], [163, -56], [174, -52], [160, -92], [128, -128], [88, -157], [48, -174], [54, -166], [73, -157.5], [85.5, -146], [87.5, -131], [82.7, -114], [54, -90]];
const flatten = o => Float64Array.from(o.flatMap(([x, y], i) => { const j = o[(i + o.length - 1) % o.length]; return [x, y, j[0] - x, j[1] - y]; })), spokes = [flatten(mm(UPPER)), flatten(mm(LOWER))], padRight = mm([...PAD.top, ...PAD.gapUp.slice(1), ...PAD.side.slice(1), ...PAD.gapLow.slice(1), ...PAD.arch.slice(1)]), padEdge = flatten([...padRight, [0, -0.04]]);

/** Signed distance to an outline in the plane, negative inside; o holds each corner and the way to the one before. */
function inside(o, x, y) {
  let d = 1e9, s = 1; for (let i = 0; i < o.length; i += 4) {
    const ex = o[i + 2], ey = o[i + 3], wx = x - o[i], wy = y - o[i + 1], t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), qx = wx - ex * t, qy = wy - ey * t; d = Math.min(d, qx * qx + qy * qy);
    const a = wy >= 0, b = wy < ey, c = ex * wy > ey * wx; if (a === b && b === c) s = -s;
  } return s * Math.sqrt(d);
}
const SPOKE = 0.0106;                                   // how round the edges of the spokes are
const reach = (line, x, y) => { let d = 1e9; for (let i = 1; i < line.length; i++) { const [ax, ay] = line[i - 1], ex = line[i][0] - ax, ey = line[i][1] - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)); d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t)); } return d; };
/** front of the pad, puffed up a little; at its corners it is level with the spokes */
const dome = (x, y) => -0.0015 - 0.0135 * (0.72 * (x / 0.113) ** 2 + 0.36 * ((y + 0.03) / 0.075) ** 2);

// The rim and the spokes are one casting: both meshes are laid on the surface of one soft union of their shapes, so that no edge shows where they meet.
const far = (a, b) => Math.sqrt(a * a + b * b);           // much quicker than Math.hypot, and asked for some hundred thousand times
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), ENDS = [15 * RAD, -47 * RAD];
/** thickness of the rim: hollows for the fingers on its inside and back, fading where the spokes come in */
function tubeAt(a, b) {
  const m = a > Math.PI / 2 ? Math.PI - a : a < -Math.PI / 2 ? -Math.PI - a : a, near = Math.max(...ENDS.map(e => Math.exp(-((Math.abs(wrap(m - e)) / 0.30) ** 4)))), back = near > 0.999 ? 0 : ss(0.04, 0.80, -0.80 * Math.cos(b) - 0.60 * Math.sin(b));
  return back === 0 ? RIM.r : RIM.r - 0.0013 * back * (1 - near) * Math.pow(0.5 - 0.5 * Math.cos(a * WAVES), 0.7);
}
const rimField = (x, y, z) => { const R = far(x, y); return far(R - RIM.R, z) - tubeAt(Math.atan2(y, x), Math.atan2(z, R - RIM.R)); };
function spokeField(k, x, y, z) { // half: only x > 0
  const R = far(x, y), from = k ? 0.140 : 0.112, t = ss(from, 0.172, R), h = lerp(0.0120, 0.0092, t), front = lerp(dome(x, y) - 0.0003, 0.0012, t), e = SPOKE, q = inside(spokes[k], x, y) + e, w = Math.abs(z - front + h) - h + e;
  const d = Math.min(Math.max(q, w), 0) + far(Math.max(q, 0), Math.max(w, 0)) - e; if (d > -0.015 && Math.max(x - 0.1138, y - 0.042, -0.114 - y) > 0.020) return d; // well clear of the pad
  const c = 0.0014 - inside(padEdge, x, y), m = Math.max(0.0022 - Math.abs(d - c), 0) / 0.0022; return Math.max(d, c) + m * m * 0.0022 / 4; // ends at the pad with a small round edge
}
function field(k, x, y, z) { x = Math.abs(x); const a = rimField(x, y, z), b = spokeField(k, x, y, z), K = 0.017, h = Math.max(K - Math.abs(a - b), 0) / K; return Math.min(a, b) - h * h * K / 4; }
const slope = (f, [x, y, z], E = 0.0002) => { const a = f(x + E, y - E, z - E), b = f(x - E, y - E, z + E), c = f(x - E, y + E, z - E), d = f(x + E, y + E, z + E), k = 0.25 / E; return [(a - b - c + d) * k, (d + c - a - b) * k, (b + d - a - c) * k]; };
/** Pull a point onto the surface; returns its normal, felt over the distance `wide`: the outlines are drawn with corners, which would show as dents in the shine */
function settle(p, f, turns = 3, wide = 0.0040) {
  let n; for (let i = 0; i < turns; i++) { n = slope(f, p); const v = f(p[0], p[1], p[2]); if (i && Math.abs(v) < 2.5e-5) break; const q = v / Math.max(0.2, n[0] ** 2 + n[1] ** 2 + n[2] ** 2); p[0] -= n[0] * q; p[1] -= n[1] * q; p[2] -= n[2] * q; } if (wide) n = slope(f, p, wide);
  const l = Math.hypot(...n) || 1; return n.map(v => v / l);
}

function casting(W) {
  // rim
  const N = WAVES * 7, M = 20, g = outward(grid(N, M, (u, v) => { const a = u * TAU, b = v * TAU, r = tubeAt(wrap(a), wrap(b)), R = RIM.R + Math.cos(b) * r; return [Math.cos(a) * R, Math.sin(a) * R, Math.sin(b) * r]; }, { closeU: true, closeV: true }));
  const p = g.attributes.position.array, n = g.attributes.normal.array, deep = new Uint8Array(p.length / 3);
  for (let i = 0; i < p.length; i += 3) { if (p[i] < -1e-6) continue; const x = p[i], m = Math.atan2(p[i + 1], x), k = m > -0.25 ? 0 : 1; if (Math.abs(m - ENDS[k]) > 0.62) continue; const s = spokeField(k, x, p[i + 1], p[i + 2]); if (s > 0.018) continue; deep[i / 3] = s < -0.004; const q = [p[i], p[i + 1], p[i + 2]], f = (a, b, c) => field(k, a, b, c); n.set(settle(q, f), i); p.set(q, i); const row = i / 3 % N, o = i + ((N * 1.5 - row) % N - row) * 3; if (o !== i) { const w = n.subarray(i, i + 3); p.set([-q[0], q[1], q[2]], o); n.set([-w[0], w[1], w[2]], o); deep[o / 3] = deep[i / 3]; } } // the left half is its mirror image
  const ix = Array.from(g.index.array), keep = []; for (let i = 0; i < ix.length; i += 3) if (!(deep[ix[i]] && deep[ix[i + 1]] && deep[ix[i + 2]])) keep.push(ix[i], ix[i + 1], ix[i + 2]); g.setIndex(keep); W.add(g, PAL.wheelRim);
  // spokes: rings across, from the pad to the middle of the rim
  const EDGE = [[mm([[93.5, 41.5], [112, 44], [128, 51.5], [141, 60], [150, 70], [156, 80], [161, 88]]), mm([[115.2, 8.8], [124, 13], [138, 19.5], [150, 22], [160, 15], [166, 2], [169, -10]])], [mm([[106.8, -92.4], [118, -97.6], [131, -97], [145, -88.5], [156, -73], [162, -58], [166, -48]]), mm([[83.2, -115.4], [87.5, -131], [85.5, -146], [73, -157.5], [56, -165.5], [44, -170], [36, -172]])]];
  const run = (line, m) => { const c = [0]; for (let i = 1; i < line.length; i++) c.push(c[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])); return Array.from({ length: m + 1 }, (_, j) => { const s = c[c.length - 1] * j / m; let i = 1; while (i < c.length - 1 && c[i] < s) i++; const t = (s - c[i - 1]) / (c[i] - c[i - 1]); return [lerp(line[i - 1][0], line[i][0], t), lerp(line[i - 1][1], line[i][1], t)]; }); };
  EDGE.forEach(([hi, lo], k) => {
    const S = 20, A = run(hi, S), B = run(lo, S), rings = [], normals = [], f = (x, y, z) => field(k, x, y, z);
    for (let i = -2; i <= S; i++) {
      const a = A[Math.max(i, 0)], b = B[Math.max(i, 0)], cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, ux = (a[0] - b[0]) / 2, uy = (a[1] - b[1]) / 2, R = Math.hypot(cx, cy), shrink = i === -2 ? 0.3 : i === -1 ? 0.8 : 1;
      const ring = circle(1, 28).map(([c, s]) => { const e = Math.sign(c) * Math.pow(Math.abs(c), 0.75) * 0.97, x = cx + ux * e, y = cy + uy * e, t = ss(k ? 0.140 : 0.112, 0.172, Math.hypot(x, y)), zc = lerp(dome(x, y) - 0.0123, -0.008, t); return [x, y, zc + s * 0.0105 * shrink]; });
      normals.push(ring.map(q => (i < 0 ? settle(q, f, 1, 0) : settle(q, f, 4, i < 2 ? 0.0010 : 0.0040)))); rings.push(ring);
    }
    for (const s of [1, -1]) { const G = grid(28, rings.length - 1, (u, v, i, j) => rings[j][i], { closeU: true }), P = G.attributes.position.array, V = G.attributes.normal.array; for (let j = 0, q = 0; j < rings.length; j++) for (let i = 0; i < 28; i++, q += 3) { V.set(normals[j][i], q); if (s < 0) { P[q] = -P[q]; V[q] = -V[q]; } } faceAlong(G); W.add(G, PAL.wheelRim); }
  });
}
/** Turn the triangles the way their normals point. */
function faceAlong(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array; for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3], u = [0, 1, 2].map(k => p[b + k] - p[a + k]), v = [0, 1, 2].map(k => p[c + k] - p[a + k]);
    if ((u[1] * v[2] - u[2] * v[1]) * (n[a] + n[b] + n[c]) + (u[2] * v[0] - u[0] * v[2]) * (n[a + 1] + n[b + 1] + n[c + 1]) + (u[0] * v[1] - u[1] * v[0]) * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  } return g;
}

/** Airbag pad: a soft hourglass stretched between its four edges, rolling over at the top, the sides and the bottom, cut off clean where the spokes begin */
function pad(W) {
  const mirror = l => l.map(([x, y]) => [-x, y]), T = mm(PAD.top), G1 = mm(PAD.gapUp), S = mm(PAD.side), G2 = mm(PAD.gapLow), A = mm(PAD.arch), smoothed = (l, n) => { const c = fillet(l.map((p, i) => (i && i < l.length - 1 ? [...p, 1] : p)), { closed: false, seg: 3 }), s = [0]; for (let i = 1; i < c.length; i++) s.push(s[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); return t => { const w = t * s[s.length - 1]; let i = 1; while (i < s.length - 1 && s[i] < w) i++; const k = (w - s[i - 1]) / (s[i] - s[i - 1] || 1); return [lerp(c[i - 1][0], c[i][0], k), lerp(c[i - 1][1], c[i][1], k)]; }; };
  const right = smoothed([...G1, ...S.slice(1), ...G2.slice(1)]), top = smoothed([...mirror(T).reverse(), ...T.slice(1)]), low = smoothed([...mirror(A), ...A.slice(0, -1).reverse()]);
  const near = [0, 0.004, 0.014, 0.030, 0.055, 0.090, 0.135], us = [...near, ...Array.from({ length: 17 }, (_, i) => 0.18 + i * 0.04), ...near.map(x => 1 - x).reverse()], vs = [...near.map(x => x * 1.1), ...Array.from({ length: 15 }, (_, i) => 0.195 + i * 0.61 / 14), ...near.map(x => 1 - x * 1.1).reverse()];
  const TL = [-0.093, 0.040], TR = [0.093, 0.040], BL = [-0.0827, -0.114], BR = [0.0827, -0.114], nu = us.length, nv = vs.length;
  const flat = (u, v) => { const r = right(v), l = [-r[0], r[1]], t = top(u), b = low(u); return [0, 1].map(k => lerp(l[k], r[k], u) + lerp(t[k], b[k], v) - lerp(lerp(TL[k], TR[k], u), lerp(BL[k], BR[k], u), v)); };
  const roll = (d, r) => (d >= r ? 0 : r - Math.sqrt(Math.max(r * r - (r - d) * (r - d), 0))), HALF = [[T, 0.015], [S, 0.017], [A, 0.022]], CUT = 0.0026;
  const g = grid(nu + 1, nv + 1, (_, __, i, j) => { // the outermost ring goes straight down: the walls
    const [x, y] = flat(us[clamp(i - 1, 0, nu - 1)], vs[clamp(j - 1, 0, nv - 1)]), wall = i === 0 || j === 0 || i === nu + 1 || j === nv + 1, ax = Math.abs(x), end = Math.min(reach(G1, ax, y), reach(G2, ax, y)); let q = roll(end, CUT) ** 3; for (const [l, r] of HALF) q += roll(reach(l, ax, y), lerp(SPOKE, r, ss(0, 0.040, end))) ** 3; // toward the spokes its edges take on their roundness
    return [x, y, wall ? -0.040 : dome(x, y) - Math.cbrt(q)];
  }); W.add(printed(outward(g), 'pad', (x, y) => [x, y + 0.0365]), PAL.pad);
}

export function buildWheel(W) {
  casting(W); pad(W);
  // the shell behind the pad and the neck down to the column
  const edge = [...padRight, ...padRight.slice(1, -1).reverse().map(([x, y]) => [-x, y])].flatMap((p, i, l) => { const b = l[(i + 1) % l.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - p[0], b[1] - p[1]) / 0.009)); return Array.from({ length: n }, (_, k) => [lerp(p[0], b[0], k / n), lerp(p[1], b[1], k / n)]); }); // close enough together for the neck to come out round
  const ring = (k, z, round) => { const o = edge.map(([x, y]) => { const a = Math.atan2(y + 0.03, x); return [lerp(x * k, Math.cos(a) * 0.046, round), lerp((y + 0.03) * k - 0.03, Math.sin(a) * 0.046 - 0.004, round), z]; }); return o; };
  W.add(outward(loft([ring(0.985, -0.016, 0), ring(0.985, -0.036, 0), ring(0.95, -0.046, 0.04), ring(0.86, -0.055, 0.25), ring(0.8, -0.061, 0.52), ring(0.8, -0.066, 0.76), ring(0.8, -0.072, 0.92), ring(0.8, -0.079, 1), ring(0.8, -0.092, 1)])), PAL.charcoal);
}

/** Column shroud, stalk, hazard button and ignition. Same space as the wheel, but they do not turn. */
export function buildColumn(K) {
  /** rounded box section, r above and r2 below, with the same points at the same places whatever its size */
  const ring = (z, w, h, y, r, r2 = r) => { const o = [], c = [[1, -1, r2, -90], [1, 1, r, 0], [-1, 1, r, 90], [-1, -1, r2, 180]].map(([sx, sy, R, a]) => Array.from({ length: 9 }, (_, i) => { const t = (a + i * 11.25) * RAD; return [sx * (w / 2 - R) + Math.cos(t) * R, y + sy * (h / 2 - R) + Math.sin(t) * R]; })); c.forEach((q, i) => { const [a, b] = [q[8], c[(i + 1) % 4][0]]; o.push(...q); for (let k = 1; k < 6; k++) o.push([lerp(a[0], b[0], k / 6), lerp(a[1], b[1], k / 6)]); }); return o.map(([x, yy]) => [x, yy, z]); }, W = 0.115, H = 0.125;
  // a moulded box: the head around the lock and the switches; from there it flares toward the dash, sideways and down, until it fills the way cut out for it
  const TOP = 0.0410, BODY = [[-0.0955, W, 0.0815, 0.033, 0.028], [-0.130, W, 0.0820, 0.033, 0.028], [-0.158, 0.116, 0.0830, 0.033, 0.028], [-0.172, 0.119, 0.0855, 0.034, 0.029], [-0.186, 0.127, 0.0895, 0.036, 0.030], [-0.202, 0.138, 0.0935, 0.039, 0.032], [-0.220, 0.150, 0.0965, 0.043, 0.034], [-0.240, 0.160, 0.0980, 0.046, 0.035], [-0.262, 0.165, 0.0980, 0.048, 0.036], [-0.310, 0.166, 0.0980, 0.048, 0.036]]; // [z, width, underside, corner radii above and below]
  const box = ([z, w, low, r, r2], i = 0) => ring(z, w - 2 * i, TOP + low - 2 * i, (TOP - low) / 2, r - i, r2 - i);
  K.add(loft([ring(-0.0800, 0.066, 0.076, -0.012, 0.010), ...[0, 15, 30, 45, 60, 75].map(a => box([-0.0785 - 0.017 * (1 - Math.cos(a * RAD)), ...BODY[0].slice(1)], 0.017 * (1 - Math.sin(a * RAD)))), ...BODY.map(b => box(b))]), PAL.charcoal);
  for (const s of [-1, 1]) K.add(tube(BODY.slice(0, -1).map(([z, w, low]) => [s * (w / 2 - 0.0002), -0.0130 - 0.10 * (low - 0.0815), z]), 0.0007, { n: 2, m: 6, smoothPath: false }), PAL.gap);          // seam between its two halves
  // hazard warning: a red block with a triangle, standing up out of a slot
  K.add(plate(roundRect(0.0185, 0.019, 0.003), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.02 }), PAL.gap, at(-0.042, TOP + 0.0004, -0.1375, -Math.PI / 2)); // the slot
  K.add(printed(roundBox(0.0120, 0.0125, 0.018, 0.0022, { n: 2, seg: 3, deform: ([x, y, z]) => [x * (1 - 6 * z), y * (1 - 5 * z), z] }), 'hazard'), PAL.hazard, at(-0.042, TOP + 0.0020, -0.1370, -1.22));
  // ignition lock with its key, on the right
  const lock = at(0.0575, 0.003, -0.151, 0, Math.PI / 2); K.add(lathe([[0, -0.004], [0.0215, -0.004], [0.0215, 0.002], [0.020, 0.0045], [0.0175, 0.0052], [0.0165, 0.0040], [0.0160, 0.0026], [0.0120, 0.0026], [0.0115, 0.0050], [0.0105, 0.0058], [0, 0.0058]], 32), PAL.charcoal, lock);
  K.add(plate(fillet([[-0.0035, 0, 0.001], [0.0035, 0, 0.001], [0.0035, 0.004, 0.002], [0.0105, 0.009, 0.004], [0.0105, 0.025, 0.007], [-0.0105, 0.025, 0.007], [-0.0105, 0.009, 0.004], [-0.0035, 0.004, 0.002]]), [circle(0.0035, 14).map(([x, y]) => [x, y + 0.0195])], { depth: 0.0022, bevel: 0.0005, seg: 2, max: 0.03, back: true }), PAL.steel, at(0.063, 0.0015, -0.151, 0, 0, 0).multiply(at(0, 0, 0, 0, 0, -Math.PI / 2)).multiply(at(0, 0, 0, 0, 0.5)));
  for (let i = 0; i < 7; i++) K.add(roundBox(0.0024, 0.0028, 0.036, 0.0011, { n: 1, seg: 2 }), PAL.charcoal, at(0.0575, -0.026 - i * 0.0052, -0.147)); // ribs under it
  K.add(plate(roundRect(0.046, 0.066, 0.010), [roundRect(0.036, 0.056, 0.008)], { depth: 0.004, bevel: 0.0014, max: 0.03 }), PAL.charcoal, at(0.0735, -0.010, -0.2150, 0, Math.PI / 2 - 0.30)); K.add(plate(roundRect(0.040, 0.060, 0.009), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.03, bulge: (x, y) => 0.006 * Math.exp(-(x * x + (y - 0.006) ** 2) / 1.6e-4) }), PAL.seal, at(0.0725, -0.010, -0.2150, 0, Math.PI / 2 - 0.30)); // boot of the shift lever
  // the stalk comes out of a flat black plate on the left
  K.add(plate(roundRect(0.050, 0.058, 0.013), [], { depth: 0.002, bevel: 0.0008, max: 0.03 }), PAL.seal, at(-0.0578, 0.004, -0.112, 0, -Math.PI / 2)); K.add(plate(roundRect(0.032, 0.036, 0.010), [], { depth: 0.003, bevel: 0.0012, max: 0.03 }), PAL.charcoal, at(-0.0590, 0.002, -0.109, 0, -Math.PI / 2));
  stalk(K);
}
/** One stalk for signals, beams and wipers: a fat barrel whose outer half turns, a ring-shaped gap, a taper to the root, white print and a paddle on top. No cruise buttons: a plain end. */
function stalk(K) {
  const L = 0.132, R = 0.0115, M = at(-0.115, -0.0033, -0.1032, 0, 0, 0.030).multiply(at(0, 0, 0, 0, -Math.PI / 2 + 0.071)), prof = [[0, 0], [0.0070, 0], [0.0074, 0.0005], [0.0090, 0.0005], [0.0104, 0.0010], [0.0113, 0.0024], [R, 0.005], [R, 0.022], [R, 0.045], [R, 0.0625], [0.0111, 0.0633], [0.0099, 0.0636], [0.0099, 0.0644], [0.0111, 0.0647], [R, 0.0655], [0.0114, 0.080], [0.0106, 0.095], [0.0092, 0.112], [0.0079, 0.126], [0.0072, L]];
  const barrel = lathe(prof.map(([r, z]) => [r, L / 2 - z]), 40, 40); K.add(printed(barrel, 'stalk', (x, y, z) => [-z, Math.atan2(y, x) * R]), PAL.controlPrint, M); // lathe: about Z, its end toward the driver's left; angle 0 faces the driver
  K.add(printed(roundBox(0.030, 0.0165, 0.0075, 0.0026, { n: 2, seg: 3, deform: ([x, y, z]) => [x * (1 - 0.10 * (y / 0.0165 + 0.5)), y, z] }), 'push'), PAL.controlPrint, at(-0.115, -0.0033, -0.1032, 0, 0, 0.030).multiply(at(0.012, 0.0165, -0.002, 0, -0.071)));
}
/** Shift lever, drawn in P. It turns about the column (Z through the origin): SHIFT_STEP radians from letter to letter, clockwise. */
export const SHIFT_STEP = 7 * RAD;
export function buildShifter(S) {
  // a bent rod in a plastic sleeve: out of the column, a wide elbow, steeply up, then over toward the passenger into a knob that grows to its flat end
  S.add(tube([[0.048, -0.0045, -0.2220], [0.076, -0.0010, -0.2150], [0.105, 0.0150, -0.203], [0.125, 0.043, -0.186], [0.137, 0.075, -0.166], [0.149, 0.104, -0.149], [0.165, 0.124, -0.137], [0.184, 0.142, -0.125]], t => lerp(0.0091, 0.0082, t), { n: 40, m: 16 }), PAL.charcoal);
  const a = [0.1685, 0.1275, -0.1345], b = [0.212, 0.168, -0.107], prof = [[0, 0.0080], [0.01, 0.0088], [0.03, 0.0093], [0.12, 0.0098], [0.35, 0.0110], [0.60, 0.0126], [0.82, 0.0138], [0.90, 0.0139], [0.95, 0.0132], [0.985, 0.0112], [1.0, 0.0080], [1.006, 0.0030]];
  S.add(knob(prof, a, b), PAL.charcoal);
}
/** Turned shape along a line: prof = [place 0..1, radius] */
function knob(prof, a, b) { const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), d = a.map((v, k) => (b[k] - v) / L); return lathe(prof.map(([t, r]) => [r, t * L]), 28).applyMatrix4(at(...a, -Math.asin(d[1]), Math.atan2(d[0], d[2]))); }
