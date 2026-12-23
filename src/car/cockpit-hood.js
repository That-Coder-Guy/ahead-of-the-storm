// The front of the truck as the driver sees it: hood, fenders, cowl, door mirrors, antenna. The lines come from core/body-lines.js.
import { Vector3 } from 'three';
import { ANTENNA, sideSkinX, windshieldPoint } from '../core/dims.js';
import { hoodY, hoodLipZ, hoodRearZ, gapY, gapX } from '../core/body-lines.js';
import { grid, facing, fillet, roundRect, roundBox, tube, lathe, loft, at, lerp, clamp, ss } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { MIRRORS, mirrorOutline } from './cockpit-mirror.js';

/** The hood with its two creases: between them the skin stands 9 mm prouder. A sharp line outside, x = crease(z); from it a ramp climbs inboard and levels off softly,
    33 mm wide behind and half of that in front. It starts behind in the dent of a thumb and fades out before the nose. */
const crease = z => lerp(0.49, 0.53, clamp((z + 2.23) / 0.96));
/** hoodY lets the shut line's drop end at one z across the whole hood, which dents the nose in front of it; here the drop follows the V out to the lip. Lip and edge stay. */
const swept = (x, z) => { const a = Math.min(Math.abs(x), 0.796), f = clamp((-1.8 - z) / 0.4); return hoodY(x, z) + (gapY(z - (hoodLipZ(a) + 2.201) * f) - gapY(z)) * (a / 0.83) ** 2.6; };
const smooth = (x, z) => { const h = clamp((z - hoodLipZ(Math.abs(x))) * 0.5, 0, 0.022); return h ? (swept(x, z - h) + swept(x, z) * 2 + swept(x, z + h)) / 4 : swept(x, z); }; // takes the corners out of the tables
export function hoodSkin(x, z) {
  const top = smooth(x, z) + 0.0055 * Math.exp(-Math.hypot(x, 0.012) / 0.11) * ss(-2.34, -2.15, z), a = Math.abs(x) - crease(z), b = -1.262 - z; // a soft ridge runs down the middle
  // the field beside the crease lies lower; its rear corner is round, and its rear end a slope without any line
  const R = 0.055, p = Math.max(R - a, 0), q = Math.max(R - b, 0), end = q / (p + q + 1e-6), run = lerp(lerp(0.015, 0.033, ss(-2.1, -1.4, z)), 0.060, end), sharp = lerp(0.0022, 0.045, end), out = Math.hypot(p, q) - R; // metres out of the field
  if (out >= run + sharp) return top;
  const t = clamp((out + Math.hypot(out, sharp)) / 2 / run), up = t < 0.5 ? t * 4 / 3 : 1 - (1 - t) ** 2 * 4 / 3, wide = lerp(0.13, 0.31, ss(0, 0.45, b));
  return top - 0.0095 * (1 - up) * ss(-2.25, -2.02, z) * (1 - ss(0.02, wide, a));
}

export function buildHood(X) {
  hood(X); fenders(X); cowl(X); sideMirrors(X);
}

function hood(X) {
  // the rim rolls under on all four sides so the shut lines read as real gaps; rows crowd together where the nose turns down
  const e = 4, KC = 0.63, near = [-0.040, -0.033, -0.027, -0.021, -0.016, -0.012, -0.0085, -0.0055, -0.0032, -0.0016, -0.0005, 0.0005, 0.0016, 0.0032, 0.006, 0.011, 0.020]; // columns follow the crease: metres beside it
  const half = [[0, 0], [0.010, 0], [0.022, 0], [0.040, 0], ...Array.from({ length: 11 }, (_, i) => [0.07 + i / 11 * 0.50, 0]), ...near.map(o => [KC, o]), ...[0.69, 0.72, 0.76, 0.80, 0.84, 0.88, 0.91, 0.94, 0.965, 0.985, 1].map(k => [k, 0])];
  const ks = [...half.slice(1).reverse().map(([k, o]) => [-k, -o]), ...half], nx = ks.length - 1 + 2 * e, vs = [0, 0.003, 0.007, 0.012, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.085, ...Array.from({ length: 26 }, (_, i) => 0.10 + i * 0.030), 0.875, 0.90, 0.92, 0.94, 0.955, 0.967, 0.978, 0.986, 0.992, 0.997, 1], nz = vs.length - 1;
  const q = s => [Math.sin(s * Math.PI / 2), 1 - Math.cos(s * Math.PI / 2)];
  X.add(facing(grid(nx, nz + 2 * e, (u, v, i, j) => {
    const ei = Math.max(0, e - i, i - (nx - e)) / e, e0 = Math.max(0, e - j) / e, e1 = Math.max(0, j - nz - e) / e, [k, o] = ks[clamp(i - e, 0, ks.length - 1)], ak = Math.abs(k), t = vs[clamp(j - e, 0, nz)];
    const z0 = lerp(hoodRearZ(ak * 0.84), hoodLipZ(ak * 0.796), t), W = gapX(z0) - 0.008, x = k * W + Math.sign(k) * (crease(z0) - KC * W) * (ak < KC ? ak / KC : (1 - ak) / (1 - KC)) + o, z = lerp(hoodRearZ(Math.abs(x)) - 0.006, hoodLipZ(Math.abs(x)) + 0.004, t);
    const [sx, dx] = q(ei), [sz, dz] = q(e0), [sn, dn] = q(e1); return [x + Math.sign(k) * 0.006 * sx, hoodSkin(x, z) - 0.014 * dx - 0.016 * dz - 0.012 * dn, z + 0.006 * sz - 0.004 * sn];
  }), [0, 6, -1.8]), PAL.paintTop);
  for (const s of [-1, 1]) X.add(facing(grid(24, 1, (u, v) => { const z = lerp(-1.02, -2.21, u); return [s * (gapX(z) + lerp(-0.020, 0.012, v)), gapY(z) - 0.020, z]; }), [0, 6, -1.8]), PAL.gap); // dark channel under the shut lines
  // rubber lip under the rear edge, which closes the engine bay against the louvres
  const lip = fillet([[0.004, -0.020], [-0.010, -0.019, 0.003], [-0.012, -0.010, 0.004], [0.006, -0.008]], { closed: false, seg: 3 });
  X.add(facing(grid(36, lip.length - 1, (u, v, i, j) => { const x = lerp(-0.835, 0.835, u), z = hoodRearZ(Math.abs(x)); return [x, hoodY(x, z) + lip[j][1], z - lip[j][0]]; }), [0, 5, 2]), PAL.seal);
}

/** Fender sections [x, y] from the shut line over the shoulder to the flank, at three places; evenly spaced points, blended between */
const even = (pts, n) => { const l = [0]; for (let i = 1; i < pts.length; i++) l.push(l[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return Array.from({ length: n + 1 }, (_, k) => { const d = Math.pow(k / n, 1.4) * l[l.length - 1]; let i = 1; while (i < l.length - 1 && l[i] < d) i++; const t = clamp((d - l[i - 1]) / (l[i] - l[i - 1])); return [0, 1].map(c => lerp(pts[i - 1][c], pts[i][c], t)); }); };
const SECTIONS = [
  [-2.10, [[0.805, 1.089], [0.818, 1.085], [0.833, 1.077], [0.845, 1.068], [0.862, 1.042], [0.875, 0.997], [0.884, 0.947], [0.890, 0.897], [0.893, 0.837]]],
  [-1.70, [[0.820, 1.154], [0.835, 1.151], [0.853, 1.142], [0.869, 1.128], [0.877, 1.118], [0.884, 1.109], [0.901, 1.067], [0.914, 1.017], [0.923, 0.972], [0.929, 0.937], [0.932, 0.912], [0.933, 0.871]]],
  [-1.30, [[0.834, 1.193], [0.850, 1.190], [0.868, 1.181], [0.885, 1.165], [0.901, 1.141], [0.907, 1.132], [0.925, 1.087], [0.940, 1.032], [0.949, 0.982], [0.953, 0.942], [0.956, 0.912], [0.957, 0.882], [0.957, 0.863]]],
].map(([z, p]) => [z, even(p, 18)]);
export function fenderPoint(z, j) { // beyond the outer two sections the shape goes along with the shut line
  const i = z < -1.70 ? 0 : 1, [za, A] = SECTIONS[i], [zb, B] = SECTIONS[i + 1], t = clamp((z - za) / (zb - za)), zc = lerp(za, zb, t), a = A[j], b = B[j];
  return [lerp(a[0], b[0], t) + gapX(z) - gapX(zc), lerp(a[1], b[1], t) + gapY(z) - gapY(zc)];
}
function fenders(X) {
  for (const s of [-1, 1]) X.add(facing(grid(40, 20, (u, v, i, j) => {
    const z = lerp(-0.925, -2.27, u), k = clamp((-2.10 - z) / 0.17) ** 2, [x, y] = fenderPoint(Math.max(z, -2.199), Math.max(0, j - 2)), inner = Math.max(0, 2 - j) / 2; // front corners round off toward the lamps
    return [s * (lerp(x, 0.80, 0.55 * k) - 0.002 * inner), y - 0.05 * k - 0.030 * inner * inner, z];
  }), [s * 3, 4, -1.6]), PAL.paint);
}

const PIVOTS = [[-0.66, -1.10], [0.10, -1.19]];
function cowl(X) {
  // black louvre panel from under the hood's rear edge to the foot of the glass: fins every 12 mm that lean toward the driver's side, smooth ground round the wiper pivots
  const fins = 128, us = []; for (let i = -fins / 2; i <= fins / 2; i++) for (const [o, h] of [[-0.0048, 0], [-0.0034, 1], [0.0004, 1], [0.0014, 0]]) us.push([(i * 0.01225 + o) / 0.842, h]);
  const all = [[-1, 1], ...us, [1, 1]], row = [0, 0.16, 0.20, 0.79, 0.83, 1], y0 = a => hoodY(Math.min(a, 0.83), hoodRearZ(a)) - 0.030;
  X.add(facing(grid(all.length - 1, 5, (u, v, i, j) => {
    const w = windshieldPoint((all[i][0] + 1) / 2, 0), x = w[0], a = Math.abs(x), z0 = hoodRearZ(a) - 0.014, z = lerp(z0, w[2] - 0.002, row[j]);
    const plain = Math.min(...PIVOTS.map(([px, pz]) => Math.hypot((x - px) / 0.062, (z - pz) / 0.070))), deep = (j === 2 || j === 3) && !all[i][1] ? 0.011 * ss(0.95, 1.1, plain) : 0;
    return [x, lerp(y0(a), w[1] - 0.004, row[j]) - deep, z];
  }), [0, 5, 0]), PAL.cowl);
  for (const [x, z] of PIVOTS) { const a = Math.abs(x), z0 = hoodRearZ(a) - 0.014, w = windshieldPoint(x / 1.684 + 0.5, 0), y = lerp(y0(a), w[1] - 0.004, clamp((z - z0) / (w[2] - z0))); X.add(lathe([[0, 0.004], [0.018, 0.004], [0.020, 0.0055], [0.023, 0.006], [0.027, 0.004], [0.031, -0.003]], 24), PAL.cowl, at(x, y, z, -Math.PI / 2 + 0.1)); } // collars round the wiper pivots
}

function sideMirrors(X) {
  // the front of the block is a dome: round toward the outer end, boxy above, below and beside the truck. n = how square, by direction; q = distance from the middle, 1 at the edge
  const Q = [1, 0.996, 0.985, 0.965, 0.935, 0.89, 0.82, 0.72, 0.58, 0.40, 0.18, 0.002], DEEP = 0.118;
  for (const m of MIRRORS.slice(0, 2)) {
    const s = Math.sign(m.c[0]), ring = (e, z) => mirrorOutline(m, e).map(([x, y]) => [x, y, z]);
    // bezel: a lip round the sunk glass, a fine groove where it meets the block
    const rim = [[-0.0015, -0.0015], [0.0006, 0.0005], [0.0022, 0.0062], [0.0050, 0.0082], [0.0095, 0.0080], [0.0126, 0.0056], [0.0140, 0.0010], [0.0140, -0.0040], [0.0130, -0.0048], [0.0130, -0.0064], [0.0148, -0.0074]].map(([e, z]) => ring(e, z));
    const edge = mirrorOutline(m, 0.0155), mid = [s * -0.020, 0.002];
    const dome = Q.map(q => edge.map(([x, y]) => {
      const dx = x - mid[0], dy = y - mid[1], c = Math.atan2(Math.abs(dy) / 0.078, dx * s / 0.10), n = lerp(3.0, 9, ss(0.5, 1.5, c)) + 14 * ss(1.9, 2.6, c); // c: 0 at the outer end, half a turn beside the truck
      return [mid[0] + dx * q, mid[1] + dy * q * (1 - 0.05 * ss(1, 0.7, q)), -0.0090 - DEEP * Math.pow(1 - Math.pow(q, n), 0.62)];
    }));
    X.add(loft([...rim, ...dome]), PAL.mirrorShell, m.M);
    // foot over the black triangle, flowing into a short thick neck; the block folds on the seam between the two. [x, middle z, y, length, height, corner]
    const p = new Vector3(-s * 0.100, -0.006, -0.066).applyMatrix4(m.M), end = Math.abs(p.x) + 0.029; // ends well inside the block, whose side slants away in front
    const N = 36, around = (o, x, cz, cy) => Array.from({ length: N }, (_, i) => { // the outline o [z, y] met by N rays from the middle, so that a triangle can turn into a block
      const t = i / N * 2 * Math.PI, dz = Math.cos(t), dy = Math.sin(t); let k = 0; for (let j = 0; j < o.length; j++) { const [az, ay] = o[j], [bz, by] = o[(j + 1) % o.length], ez = bz - az, ey = by - ay, D = dz * ey - dy * ez; if (Math.abs(D) < 1e-9) continue; const r = ((az - cz) * ey - (ay - cy) * ez) / D, q = ((az - cz) * dy - (ay - cy) * dz) / D; if (r > 0 && q >= -1e-6 && q <= 1 + 1e-6) k = Math.max(k, r); }
      const y = cy + dy * k; return [s * (x < 0 ? sideSkinX(y) - x - 1 : x), y, cz + dz * k]; });
    const tri = e => fillet([[-0.903 + e * 1.6, 1.145 + e, 0.012], [-0.778 - e, 1.145 + e, 0.012], [-0.778 - e, 1.314 - e * 2, 0.012], [-0.832 + e * 1.2, 1.247 - e, 0.05]], { seg: 6 }), sec = ([x, z, y, l, h, r]) => around(roundRect(l, h, r, z, y, 6), x, z, y), mz = lerp(-0.806, p.z, 0.5);
    X.add(loft([around(tri(0), -0.955, -0.822, 1.200), around(tri(0), -1.004 + 0.012, -0.822, 1.200), around(tri(0.001), -1.004, -0.822, 1.200), around(tri(0.005), -1.008, -0.822, 1.200),
      ...[[0.916, -0.822, 1.206, 0.104, 0.112, 0.036], [0.927, -0.812, 1.210, 0.091, 0.105, 0.032], [0.944, mz, 1.210, 0.088, 0.103, 0.028], [0.9455, mz, 1.210, 0.083, 0.098, 0.027], [0.9485, mz, 1.210, 0.083, 0.098, 0.027], [0.950, mz, 1.210, 0.088, 0.104, 0.028], [end, p.z, p.y, 0.092, 0.110, 0.026]].map(sec)]), PAL.mirrorShell);
  }
}

/** Whip antenna on the right front fender: black, spiral-wrapped, leaning slightly back. It bends in the vertex shader, driven by y above the base. */
export function buildAntenna(A) {
  const L = ANTENNA.length; // upright here: the vertex shader widens it to a pixel around its axis, then leans it back
  A.add(tube(Array.from({ length: 25 }, (_, i) => [0, i / 24 * L + 0.02, 0]), t => lerp(0.0032, 0.0019, t), { n: 24, m: 6, up: [0, 0, 1], smoothPath: false }), PAL.seal);
  // bezel on the fender, nut, ferrule of the whip, ball
  A.add(lathe([[0, -0.008], [0.022, -0.008], [0.022, 0.001], [0.0205, 0.004], [0.014, 0.010], [0.0125, 0.016], [0.0095, 0.017], [0.0095, 0.025], [0.0080, 0.0265], [0.0058, 0.028], [0.0054, 0.044], [0.0036, 0.0455], [0, 0.0455]], 20), PAL.seal, at(0, -0.004, 0, -Math.PI / 2));
  A.add(roundBox(0.0066, 0.011, 0.0066, 0.0032, { n: 1, seg: 3 }), PAL.seal, at(0, L + 0.024, 0));
}
