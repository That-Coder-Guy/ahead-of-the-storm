// The front of the truck as the driver sees it: hood, fenders, cowl, door mirrors, antenna. The lines come from core/body-lines.js.
import { ANTENNA, windshieldPoint } from '../core/dims.js';
import { hoodY, hoodLipZ, hoodRearZ, gapY, gapX } from '../core/body-lines.js';
import { grid, facing, fillet, roundRect, roundBox, tube, lathe, loft, at, lerp, clamp, ss } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { MIRRORS } from './cockpit-mirror.js';

/** The hood with its two creases: between them the skin stands 9 mm prouder, over a ramp 33 mm wide. They fade out before both ends. */
export function hoodSkin(x, z) {
  const a = Math.abs(x), c = lerp(0.49, 0.53, clamp((z + 2.23) / 0.96)), step = ss(c, c + 0.033, a) * ss(-2.23, -2.05, z) * ss(-1.24, -1.30, z);
  return hoodY(x, z) - 0.009 * step * (1 - clamp((a - c) / (0.83 - c)) ** 2);
}

export function buildHood(X) {
  hood(X); fenders(X); cowl(X); sideMirrors(X);
}

function hood(X) {
  // the rim rolls under on all four sides so the shut lines read as real gaps; rows crowd together where the nose turns down
  const nx = 72, e = 4, vs = [0, 0.003, 0.007, 0.012, 0.03, 0.06, ...Array.from({ length: 26 }, (_, i) => 0.10 + i * 0.030), 0.875, 0.90, 0.92, 0.94, 0.955, 0.967, 0.978, 0.986, 0.992, 0.997, 1], nz = vs.length - 1;
  const q = s => [Math.sin(s * Math.PI / 2), 1 - Math.cos(s * Math.PI / 2)];
  X.add(facing(grid(nx, nz + 2 * e, (u, v, i, j) => {
    const ei = Math.max(0, e - i, i - (nx - e)) / e, e0 = Math.max(0, e - j) / e, e1 = Math.max(0, j - nz - e) / e, k = clamp((i - e) / (nx - 2 * e)) * 2 - 1, t = vs[clamp(j - e, 0, nz)];
    const z0 = lerp(hoodRearZ(Math.abs(k) * 0.84), hoodLipZ(Math.abs(k) * 0.796), t), x = k * (gapX(z0) - 0.008), z = lerp(hoodRearZ(Math.abs(x)) - 0.006, hoodLipZ(Math.abs(x)) + 0.004, t);
    const [sx, dx] = q(ei), [sz, dz] = q(e0), [sn, dn] = q(e1); return [x + Math.sign(k) * 0.006 * sx, hoodSkin(x, z) - 0.014 * dx - 0.016 * dz - 0.012 * dn, z + 0.006 * sz - 0.004 * sn];
  }), [0, 6, -1.8]), PAL.paintTop);
  for (const s of [-1, 1]) X.add(facing(grid(24, 1, (u, v) => { const z = lerp(-1.02, -2.21, u); return [s * (gapX(z) + lerp(-0.020, 0.012, v)), gapY(z) - 0.020, z]; }), [0, 6, -1.8]), PAL.gap); // dark channel under the shut lines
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

function cowl(X) {
  // black louvre panel, ribs front to back every 12 mm, from under the hood's rear edge to the foot of the glass
  const n = 280, row = [0, 0.18, 0.24, 0.80, 0.86, 1];
  X.add(facing(grid(n, 5, (u, v, i, j) => {
    const w = windshieldPoint(u, 0), x = w[0], a = Math.abs(x), z0 = hoodRearZ(a) - 0.02, z = lerp(z0, w[2] - 0.002, row[j]), slot = a < 0.76 && (j === 2 || j === 3) && (i % 4 > 1) ? 0.007 : 0;
    return [x, lerp(hoodY(Math.min(a, 0.83), hoodRearZ(a)) - 0.032, w[1] - 0.004, row[j]) - slot, z];
  }), [0, 5, 0]), PAL.cowl);
  for (const [x, z] of [[-0.66, -1.10], [0.10, -1.19]]) X.add(lathe([[0, 0], [0.030, 0], [0.028, 0.006], [0.018, 0.012], [0, 0.013]], 20), PAL.cowl, at(x, 1.216 - 0.03 * (Math.abs(x) / 0.83) ** 2.6, z + 0.012, -Math.PI / 2 + 0.1)); // pads round the wiper pivots
}

function sideMirrors(X) {
  for (const m of MIRRORS.slice(0, 2)) {
    const s = Math.sign(m.c[0]), W = m.w + 0.034, H = m.h + 0.024;
    // rim by constant inset so it overlaps the glass edge, then the domed shell shrinks away behind it
    const N = 56, res = (w, h, r, z) => { const o = roundRect(w, h, Math.min(r, w / 2, h / 2) * 0.999, 0, 0, 7, 0.03); let L = 0; const acc = [0]; for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; L += Math.hypot(a[0] - b[0], a[1] - b[1]); acc.push(L); } const out = []; let j = 0; for (let i = 0; i < N; i++) { const q = i / N * L; while (acc[j + 1] < q) j++; const f = (q - acc[j]) / Math.max(1e-6, acc[j + 1] - acc[j]), a = o[j], b = o[(j + 1) % o.length]; out.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f), z]); } return out; };
    const rim = [[0.0190, -0.003], [0.0180, 0.003], [0.0130, 0.0075], [0.007, 0.0090], [0.002, 0.0070], [0, 0.001], [0.0004, -0.018]].map(([e, z]) => res(W - 2 * e, H - 2 * e, 0.045 - e, z));
    const shell = [[0.985, -0.060, 0.045], [0.95, -0.090, 0.050], [0.84, -0.112, 0.055], [0.62, -0.123, 0.05], [0.30, -0.128, 0.03], [0.02, -0.129, 0.002]].map(([k, z, r]) => res(W * k, H * k, r * k, z));
    X.add(loft([...rim, ...shell]), PAL.mirrorShell, m.M);
    // short thick neck from the black plate in the window's front corner
    X.add(roundBox(0.150, 0.085, 0.075, 0.022, { n: 3, seg: 4 }), PAL.mirrorShell, at(s * 0.935, 1.205, -0.775, 0, s * 0.35, 0));
  }
}

/** Whip antenna on the right front fender: black, spiral-wrapped, leaning slightly back. It bends in the vertex shader, driven by y above the base. */
export function buildAntenna(A) {
  const L = ANTENNA.length, lean = 0.10, pts = []; for (let i = 0; i <= 24; i++) pts.push([0, i / 24 * L + 0.02, i / 24 * L * lean]);
  A.add(tube(pts, t => lerp(0.0032, 0.0016, t), { n: 24, m: 6, up: [0, 0, 1], smoothPath: false }), PAL.seal);
  A.add(lathe([[0, 0], [0.019, 0], [0.019, 0.004], [0.012, 0.014], [0.007, 0.030], [0.005, 0.040], [0, 0.041]], 16), PAL.seal, at(0, -0.004, 0, -Math.PI / 2));
  A.add(roundBox(0.006, 0.010, 0.006, 0.0029, { n: 1, seg: 3 }), PAL.seal, at(0, L + 0.024, L * lean));
}
