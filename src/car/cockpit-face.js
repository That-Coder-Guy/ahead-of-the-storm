// The front of the truck: one dull blue-gray moulding from fender to fender with grille, sealed beams, side markers and park lamps; chrome bumper, air dam.
// The moulding is a surface that follows the V of the hood's lip, given by u (metres from the middle, round the corner beside the lamps) and y.
import { HOOD_LIP } from '../core/body-lines.js';
import { HEADLAMPS } from '../core/dims.js';
import { Builder, grid, facing, fillet, roundRect, plate, roundBox, lathe, loft, at, lerp, clamp, ss, warp } from './cockpit-geo.js';
import { fit, even, inside, skin, lines } from './cockpit-skin.js';
import { bowtie, flankAt } from './cockpit-shell.js';
import { PAL } from './cockpit-palette.js';

const FACE = -2.366, XA = 0.790, RC = 0.112;              // foremost line of the moulding; where its corner begins; radius of that
const vee = fit(HOOD_LIP.map(([x, z]) => [x, z - HOOD_LIP[0][1], x ? 1 : 40]), 3), T0 = Math.atan((vee(XA) - vee(XA - 0.002)) / 0.002);
const bow = fit([[0.697, -0.013], [0.732, -0.009], [0.779, -0.005], [0.831, -0.002], [0.883, 0], [0.921, 0], [0.996, -0.004], [1.026, -0.009]], 3);
/** Plan of the moulding: [x, z, outward normal x, z]. On the centre line it looks straight ahead, so that both halves meet there */
function planAt(u) {
  if (u < XA) { const x = Math.max(u, 0), k = (vee(x + 1e-3) - vee(Math.max(x - 1e-3, 0))) / (x > 1e-3 ? 2e-3 : x + 1e-3) * Math.min(1, x / 0.012), l = Math.hypot(1, k); return [u, FACE + vee(x), k / l, -1 / l]; }
  const t = T0 + (u - XA) / RC; return [XA + RC * (Math.sin(t) - Math.sin(T0)), FACE + vee(XA) + RC * (Math.cos(T0) - Math.cos(t)), Math.sin(t), -Math.cos(t)];
}
const uAt = x => (x < XA ? x : XA + RC * (Math.asin(Math.min(1, Math.sin(T0) + (x - XA) / RC)) - T0)), END = XA + RC * (1.52 - T0), EDGE_X = XA + RC * (Math.sin(1.52) - Math.sin(T0));
const bar = (y, c, h) => { const t = clamp(1 - Math.abs(y - c) / h); return Math.sqrt(t * (2 - t)); };
/** How far the moulding stands out. The bars of the grille are bulged and run out into the flat posts beside the lamps; below them a skirt steps back */
function relief(u, y) {
  const k = 1 - ss(0.500, 0.565, u), b = 0.009 * Math.max(bar(y, 0.8545, 0.036), bar(y, 0.695, 0.024)) * k + 0.0105 * bar(y, 1.004, 0.032);
  return bow(y) + b - 0.018 * ss(0.679, 0.669, y);
}
/** Its ends follow the barrel of the fender behind them */
const swell = (u, y) => (u < XA ? 0 : (flankAt(clamp(y, 0.70, 1.0), -2.108) - 0.0008 - EDGE_X) * ss(XA + 0.01, END, u));
const face = (u, y, out = 0) => { const [x, z, nx, nz] = planAt(u), d = relief(u, y) * (1 - ss(XA, END, u)) + out; return [x + nx * d + swell(u, y), y, z + nz * d]; };
const flat = (u, y, out) => { const [x, z, nx, nz] = planAt(u), d = bow(y) * (1 - ss(XA, END, u)) + out; return [x + nx * d + swell(u, y), y, z + nz * d]; }; // the same without the bars

const ROWS = [[0.717, 0.820], [0.889, 0.984]], GRILLE = 0.530;
const rect = (x0, x1, y0, y1, r) => fillet([[x0, y0, r], [x1, y0, r], [x1, y1, r], [x0, y1, r]], { seg: 6 });
const LAMP = { u0: 0.584, u1: uAt(0.8175), y0: 0.8105, y1: 0.977 }, AMBER = { u0: uAt(0.8215), u1: 0.8865, y0: 0.805, y1: 0.974 }, PARK = { u0: 0.589, u1: 0.8855, y0: 0.7255, y1: 0.793 };
const box = (o, g = 0, r = 0.008) => rect(o.u0 - g, o.u1 + g, o.y0 - g, o.y1 + g, r);
const SLOTS = [[0.030, 0.240], [0.300, 0.510]];            // in the skirt over the bumper

export function buildFace(X, lamps) {
  const holes = [...ROWS.map(([a, b]) => inside(rect(-GRILLE, GRILLE, a, b, 0.018))), inside(box(LAMP, 0, 0.012)), inside(box(AMBER)), inside(box(PARK)), ...SLOTS.map(([a, b]) => inside(rect(a, b, 0.640, 0.668, 0.010)))];
  const us = [0, 0.0005, ...lines(0.012, 0.485, 0.03, SLOTS.flat()), ...lines(0.497, 0.60, 0.008), ...lines(0.615, 0.77, 0.03), ...lines(0.785, END, 0.0085)], vs = [...lines(0.622, 0.662, 0.013), ...lines(0.666, 0.73, 0.0055), ...lines(0.74, 0.785, 0.015), ...lines(0.790, 0.8125, 0.0032), ...lines(0.8175, 0.900, 0.0062), ...lines(0.915, 0.965, 0.0166), ...lines(0.972, 1.022, 0.005)];
  // the emblem's place, the openings, and the outer edges
  X.both(skin(face, us, vs, { cut: (p, u, y) => Math.min(1.019 - y, END - 0.004 - u, ...holes.map(h => -h(u, y) - 0.006)), out: [0, 0.9, -9], hem: 0.006, depth: 0.045, seg: 4, level: true }), PAL.grille);
  const row = (n, f, m) => X.both(facing(f, [0, 0.9, -9]), m), blade = (y, a, b, h, d, back) => {
    const strip = q => grid(18, q.length - 1, (u, v, i, j) => flat(lerp(a, b, u), y + q[j][1], q[j][0] - back)); row(0, strip([[-0.002, -h], [0, -h * 0.4], [0, h * 0.4], [-0.002, h]]), PAL.grilleEdge);
    X.both(facing(strip([[-0.002, h], [-d, h]]), [0, 9, -2.3]), PAL.radiator); X.both(facing(strip([[-d, -h], [-0.002, -h]]), [0, -9, -2.3]), PAL.radiator);
  };
  for (const [a, b] of ROWS) {
    for (const k of [1 / 3, 2 / 3]) blade(lerp(a, b, k), 0, GRILLE + 0.008, 0.0016, 0.024, 0.010);          // two thin bars across
    for (const x of [0.1325, 0.3975]) for (const [q, m] of [[[[-0.0015, -1], [0, -0.4], [0, 0.4], [-0.0015, 1]], PAL.grilleEdge], [[[-0.014, -1], [-0.0015, -1]], PAL.radiator], [[[-0.0015, 1], [-0.014, 1]], PAL.radiator]]) // a thin fin in the middle of every cell
      X.both(facing(grid(q.length - 1, 1, (u, v, i, j) => flat(x + q[i][1] * 0.0011, lerp(a - 0.004, b + 0.004, j), q[i][0] - 0.013)), q.length > 2 ? [x, 0.9, -9] : [x + q[0][1] * 9, 0.9, -2.5]), m);
    for (const x of [0, 0.265]) { // uprights: half-round, set back, with a soft foot on the bar
      const foot = y => Math.pow(clamp(1 - (y - a) / 0.016), 2) + 0.4 * Math.pow(clamp(1 - (b - y) / 0.012), 2), w = y => 0.0125 + 0.007 * foot(y), out = y => -0.021 + 0.007 * foot(y);
      const g = facing(grid(10, 16, (u, v) => { const y = lerp(a - 0.002, b + 0.002, v), t = (u * 2 - 1) * Math.PI / 2, s = Math.sin(t) * w(y), c = Math.cos(t), p = flat(Math.abs(x + s), y, out(y) - 0.013 * (1 - c) - (Math.abs(u - 0.5) > 0.499 ? 0.03 : 0)); return [x + s < 0 ? -p[0] : p[0], p[1], p[2]]; }), [x, 0.9, -9]); x ? X.both(g, PAL.grille) : X.add(g, PAL.grille);
    }
  }
  // dark space behind, with the tubes of the radiator just visible
  X.both(facing(grid(8, 1, (u, v) => { const p = flat(lerp(0, 0.60, u), 0.9, -0.105); return [p[0], lerp(0.60, 1.02, v), p[2]]; }), [0, 0.9, -9]), PAL.gap);
  for (let i = 0; i < 17; i++) X.both(facing(grid(2, 2, (u, v, a, j) => { const p = flat(lerp(0, 0.575, u), 0.9, -0.085 - [0.004, 0, 0.004][j]); return [p[0], 0.70 + i * 0.0175 + lerp(-0.0035, 0.0035, v), p[2]]; }), [0, 0.9, -9]), PAL.radiator);
  X.both(facing(grid(10, 1, (u, v) => { const p = flat(lerp(0, uAt(0.80), u), 1.01, -0.030 - 0.30 * v); return [p[0] * (1 - 0.02 * v), 1.0125, p[2]]; }), [0, 9, -3]), PAL.gap); // closes the gap under the hood's lip
  X.both(facing(grid(10, 1, (u, v) => flat(lerp(0.54, END - 0.01, u), lerp(0.62, 1.012, v), -0.075)), [0, 0.9, -9]), PAL.gap);
  for (const [a, b] of SLOTS) X.both(facing(grid(10, 1, (u, v) => flat(lerp(a - 0.004, b + 0.004, u), lerp(0.636, 0.672, v), -0.0345)), [0, 0.9, -9]), PAL.gap); // black depth close behind the slots
  // below the skirt a shelf runs forward to the bumper, with two soft steps
  const shelf = even([[0.645, -0.034], [0.634, -0.028], [0.631, -0.018], [0.633, 0.004], [0.638, 0.010], [0.639, 0.028], [0.643, 0.033], [0.644, 0.060]], 0.006, 2);
  X.both(facing(grid(40, shelf.length - 1, (u, v, i, j) => flat(lerp(0, END - 0.004, u), shelf[j][0], shelf[j][1] * (1 - 0.6 * ss(XA, END, u * END)))), [0, 9, -6]), PAL.grille);
  emblem(X); lampSide(X, lamps); bumper(X);
}

function emblem(X) {
  const lay = (g, d, k = 0) => X.add(warp(g, (x, y, z) => { const p = planAt(Math.abs(x)); return [x, y + 0.8535, FACE + (p[1] - FACE) * 0.6 - d - z - k * (1 - Math.min(1, Math.abs(x) / 0.1))]; }), PAL_OF.shift());
  const PAL_OF = [PAL.grille, PAL.gap, PAL.emblem], out = (w, h) => bowtie(w, h).map(([x, y]) => [-x, y]), grow = (d) => out(0.198, 0.068).map(([x, y]) => [x + Math.sign(x) * d, y + Math.sign(y) * d]);
  const flipX = g => { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } return g; };
  lay(flipX(plate(grow(0.0045).map(([x, y]) => [x, y, 0.004]).reduce((l, p) => (l.push(p), l), []), [], { depth: 0.034, bevel: 0.003, seg: 3, max: 0.03 })), 0.010);
  lay(flipX(plate(grow(0.0012), [], { depth: 0.010, bevel: 0.0005, seg: 1, max: 0.03 })), 0.0106);
  lay(flipX(plate(grow(-0.0010), [], { depth: 0.008, bevel: 0.0022, seg: 3, max: 0.02 })), 0.0125, 0.0022);
}

function lampSide(X, lamps) {
  // the hollow round the sealed beam: deep on the inner side, flush on the outer, because the lamp looks straight ahead and the face runs back
  const [lx, ly] = [HEADLAMPS[1][0], HEADLAMPS[1][1]], Z = -2.197, front = box(LAMP, 0.001, 0.012), back = rect(lx - 0.1265, lx + 0.1045, ly - 0.0835, ly + 0.0765, 0.014), n = front.length;
  const dense = l => l.flatMap((p, i) => { const q = l[(i + 1) % l.length], k = Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.03 ? 8 : 1; return Array.from({ length: k }, (_, j) => [lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]); });
  const F = dense(front), K = dense(back), ring = t => F.map(([u, y], i) => { const a = flat(u, y, -0.007), b = [K[i][0], K[i][1], Z - 0.001]; return a.map((c, k) => lerp(c, b[k], k === 2 ? t : t)); });
  X.both(facing(grid(F.length, 6, (u, v, i, j) => ring([0, 0.05, 0.25, 0.55, 0.85, 0.97, 1][j])[i], { closeU: true }), [lx, ly, -2.5]), PAL.grille); n;
  for (const x of [lx - 0.050, lx + 0.032]) X.both(facing(grid(8, 6, (u, v) => { const a = u * 2 - 1; return [x + a * 0.007, 0.8125 + 0.0095 * v * (1 - a * a) - 0.002 * (1 - v), lerp(Z - 0.040, Z + 0.004, v)]; }), [x, 3, -2.6]), PAL.grille); // two ribs rise from its floor to the lamp
  X.both(facing(grid(1, 1, (u, v) => [lx + lerp(-0.135, 0.115, u), ly + lerp(-0.092, 0.085, v), Z + 0.016]), [0, 0.9, -9]), PAL.gap);
  // retaining ring, then the lamp: a slightly domed glass, drawn with its bowl and filament by a material of its own
  const o = (g, r) => roundRect(0.200 + 2 * g, 0.142 + 2 * g, r, 0, 0, 6, 0.02);
  X.both(plate(o(0.0015, 0.0215), [o(-0.0035, 0.0175)], { depth: 0.010, bevel: 0.002, seg: 2, max: 0.03 }), PAL.lampRing, at(lx, ly, Z - 0.003, 0, Math.PI, 0));
  const lens = plate(o(-0.0025, 0.0185), [], { depth: 0.008, bevel: 0.0035, seg: 3, max: 0.012, bulge: (x, y) => 0.0065 * (1 - (x / 0.1) ** 2) * (1 - (y / 0.071) ** 2) }), beam = new Builder();
  for (const s of [-1, 1]) beam.add(lens, PAL.lampGlass, at(s * lx, ly, Z - 0.004, 0, Math.PI, 0)); lamps.push([beam.build(), 'beam']);
  // side marker and park lamp follow the face, each in a thin black gasket
  const glass = new Builder(), pane = (q, r, m, d) => { const h = inside(box(q, 0, r)); return skin((u, y) => flat(u, y, d), lines(q.u0, q.u1, q.u1 - q.u0 > 0.1 ? 0.022 : 0.008), lines(q.y0, q.y1, 0.015), { cut: (p, u, y) => h(u, y) - 0.0045, out: [2, 0.9, -9], hem: 0.0025, depth: 0.008 }); };
  for (const [q, m, d] of [[AMBER, PAL.amber, -0.001], [PARK, PAL.parkLens, -0.0015]]) {
    glass.both(pane(q, 0.008, m, d), m); const h = inside(box(q, 0.001, 0.008)), i = inside(box(q, -0.0055, 0.006));
    X.both(skin((u, y) => flat(u, y, d - 0.003), lines(q.u0, q.u1, 0.01), lines(q.y0, q.y1, 0.01), { out: [2, 0.9, -9] }), PAL.seal); h; i;
  }
  for (const y of [PARK.y0 + 0.009, PARK.y1 - 0.009]) { const p = planAt(PARK.u0 + 0.008), M = at(p[0] + p[2] * (bow(y) + 0.0005), y, p[1] + p[3] * (bow(y) + 0.0005), 0, Math.atan2(p[2], p[3]), 0); X.both(lathe([[0, 0], [0.0036, 0], [0.003, 0.0014], [0, 0.0018]], 14), PAL.gap, M); }
  lamps.push([glass.build(), 'lens']);
}

/** Plan of the bumper's face, by index along its length, 1 cm apart. The middle has a slight fold like the hood */
const RUN = (() => { const z = fit([[0, -2.448, 9], [0.271, -2.416], [0.539, -2.364], [0.713, -2.319], [0.816, -2.289]], 3), l = Array.from({ length: 80 }, (_, i) => [i * 0.01, z(i * 0.01)]); return even([...l, [0.816, -2.288], [0.877, -2.254], [0.909, -2.206], [0.924, -2.140], [0.937, -2.018]], 0.0125, 14); })();
const SIDE = RUN.map((p, i) => { const a = RUN[Math.max(0, i - 1)], b = RUN[Math.min(RUN.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; });
const mixed = (L, i) => { const k = Math.min(L.length - 2, Math.max(0, Math.floor(i))), t = i - k; return L[k].map((a, c) => lerp(a, L[k + 1][c], t)); }, along = i => { const [x, z] = mixed(RUN, i), [a, b] = mixed(SIDE, i), l = Math.hypot(a, b); return [x, z, a / l, b / l]; }; // [x, z, outward normal]
/** Round the corner the flange on top is narrower than the bend, or it would fold over itself; on the end it is a rolled edge only */
const TIGHT = (() => { let l = RUN.map((p, i) => { const a = along(Math.max(0, i - 2)), b = along(Math.min(RUN.length - 1, i + 2)), bend = Math.hypot(b[2] - a[2], b[3] - a[3]) / 0.05; return Math.min(1, 0.62 / (bend * 0.056 + 1e-3), 1 - 0.45 * ss(-2.20, -2.03, p[1])); }); for (let k = 0; k < 10; k++) l = l.map((q, i) => (l[Math.max(0, i - 1)] + 2 * q + l[Math.min(l.length - 1, i + 1)]) / 4); return l.map(q => [q]); })();
/** Its section, from the lower edge over the face to the flange on top: [height, how far it stands out], measured */
const SECTION = even([[0.444, -0.075], [0.443, -0.055], [0.445, -0.035], [0.454, -0.017], [0.467, -0.008], [0.487, -0.002], [0.550, 0], [0.594, -0.0005], [0.620, -0.005], [0.638, -0.0125], [0.650, -0.022], [0.6565, -0.034], [0.6585, -0.046], [0.6585, -0.056]], 0.0058, 5);
function bumper(X) {
  const sec = j => mixed(SECTION, j);
  const at_ = (a, b) => { const [y, o] = sec(b / 0.0058), [x, z, nx, nz] = along(a / 0.0125), d = o * mixed(TIGHT, a / 0.0125)[0]; return [x + nx * d, y, z + nz * d]; }, us = Array.from({ length: RUN.length }, (_, i) => i * 0.0125), vs = Array.from({ length: SECTION.length }, (_, i) => i * 0.0058);
  // the lower rear corner is cut away
  const cut = p => Math.min(-2.022 - p[2], ((-2.022 - p[2]) * 0.13 + (p[1] - 0.565) * 0.055) / 0.141);
  X.both(skin(at_, us, vs, { cut, out: [0, 0.7, -9], hem: 0.002, depth: 0.018 }), PAL.chrome);
  X.both(facing(grid(us.length - 1, vs.length - 1, (u, v, i, j) => { const p = at_(us[i], vs[j]), back = Math.min(p[2] + 0.006, -2.030), y = Math.max(p[1], 0.572 - (-2.022 - back) * 2.36); return [Math.min(p[0], 0.985 * along(us[i] / 0.0125)[0]) - 0.004, y, back]; }), [0, 0.5, 0]), PAL.under); // its back
  // air dam, a black apron 13 cm behind the face
  const D = even([[0.470, 0], [0.420, 0], [0.345, -0.003], [0.326, -0.008], [0.316, -0.018], [0.314, -0.040]], 0.012, 2), m = RUN.findIndex(p => p[0] > 0.885);
  X.both(facing(grid(m, D.length - 1, (u, v, i, j) => { const [x, z, nx, nz] = along(i), d = D[j][1] - 0.122 - 0.02 * ss(0.6, 0.8, x); return [x + nx * d, D[j][0], z + nz * d + 0.10 * ss(m - 6, m, i)]; }), [0, 0.4, -9]), PAL.airDam);
  X.both(facing(grid(1, 1, (u, v) => [lerp(0, 0.78, u), 0.425, lerp(-2.32, -2.0, v)]), [0, -5, -2]), PAL.under); X.both(facing(grid(1, 1, (u, v) => [lerp(0, 0.50, u), 0.40, lerp(-2.0, -1.05, v)]), [0, -5, -2]), PAL.under);
}
