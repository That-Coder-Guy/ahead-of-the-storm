// The man at the wheel, for the view from outside: cap, short beard, work shirt with the sleeves rolled up, jeans, boots. A body has no flat panels to bend, so most of him is a field of
// distances (soft unions of eggs and bones) with a skin of triangles laid over its zero, in cells as fine as each place needs. He is built in the pose of a straight road, in truck
// space, and carries for each corner the two bones it hangs on and how much of the sky it sees; cockpit-driver-move.js bends him. Runs on a worker, like cockpit-outside-form.js, which calls it.
import * as THREE from 'three';
import { EYE, WHEEL, DASH } from '../core/dims.js';
import { Builder, geoFrom, grid, curve, outward, facing, flip, loft, lerp, clamp, ss, at } from './cockpit-geo.js';
import { through } from './cockpit-windows.js';
import { sector } from './cockpit-bake.js';
import { PAL } from './cockpit-palette.js';

const DEG = Math.PI / 180, X = EYE[0], V3 = THREE.Vector3;
// ---- the skeleton, shared with the page. Metres, truck space; `s` −1 his left side, 1 his right
export const ROOT = 0, CHEST = 1, HEAD = 2, UPPER = 3, FORE = 5, HAND = 7, BONES = 9;    // the last three: + 0 left, + 1 right
export const HIP = [X, 0.880, -0.010], NAPE = [X, 1.335, 0.150];                          // the chest leans about one, the head turns about the other
export const HOLD = -14 * DEG;                                                            // where the right hand holds the rim, in the wheel's own circle, 0 = three o'clock; the left one mirrors it
export const ARM = [0.285, 0.252];                                                        // shoulder to elbow to wrist
export const shoulder = s => new V3(X + s * 0.186, 1.262, 0.098), pole = s => new V3(s * 0.62, -1, 0.10); // which way the elbow hangs
const WRIST = [0.027, -0.036, 0.080];                                                     // seen from the middle of the grip: out from the wheel's centre, along the rim, toward the driver
const WHEEL_AT = at(...WHEEL.center, -WHEEL.tilt), TO_WHEEL = WHEEL_AT.clone().invert();
export const wrist = s => { const a = HOLD + WRIST[1] / WHEEL.radius, r = WHEEL.radius + WRIST[0]; return new V3(s * Math.cos(a) * r, Math.sin(a) * r, WRIST[2]).applyMatrix4(WHEEL_AT); };
const _u = new V3(), _p = new V3();
/** Where the elbow must be for the hand to reach from S to W */
export function elbow(S, W, hang, out) {
  const [a, b] = ARM, d = Math.min(_u.copy(W).sub(S).length(), (a + b) * 0.998); _u.normalize(); const along = (a * a - b * b + d * d) / (2 * d);
  _p.copy(hang).addScaledVector(_u, -hang.dot(_u)).normalize(); return out.copy(S).addScaledVector(_u, along).addScaledVector(_p, Math.sqrt(Math.max(a * a - along * along, 0)));
}

// ---- fields: distance to a shape, negative inside
const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const ball = (x, y, z, a, b, c, r) => len(x - a, y - b, z - c) - r;
const egg = (x, y, z, a, b, c, r, s, t) => { x -= a; y -= b; z -= c; const k = len(x / r, y / s, z / t); return k < 1e-4 ? -Math.min(r, s, t) : k * (k - 1) / len(x / (r * r), y / (s * s), z / (t * t)); };
/** a rod from A to B, ra thick at one end and rb at the other */
const rod = (x, y, z, a, b, c, d, e, f, ra, rb) => { d -= a; e -= b; f -= c; x -= a; y -= b; z -= c; const h = clamp((x * d + y * e + z * f) / (d * d + e * e + f * f)); return len(x - d * h, y - e * h, z - f * h) - ra - (rb - ra) * h; };
const join = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; }, carve = (a, b, k) => -join(-a, b, k); // soft union; b taken out of a
const dice = (i, j, k) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1103515245); return ((h ^ h >>> 16) & 0xffff) / 32767.5 - 1; };
/** smooth noise, −1 .. 1, one bump per unit */
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); x -= i; y -= j; z -= k; x *= x * (3 - 2 * x); y *= y * (3 - 2 * y); z *= z * (3 - 2 * z);
  const f = (b, c) => lerp(dice(i, j + b, k + c), dice(i + 1, j + b, k + c), x); return lerp(lerp(f(0, 0), f(1, 0), y), lerp(f(0, 1), f(1, 1), y), z);
}
/** Folds of cloth: round ridges, narrow valleys between them */
const fold = (x, y, z) => { const n = noise(x, y, z); return 3 * Math.sqrt(n * n + 0.05) - 1.3; };

let COARSE = 1;
/** places along an axis: from, step, to, step, to … */
function ruler(...p) { const out = [p[0]]; for (let i = 1; i < p.length; i += 2) { const a = p[i - 1], n = Math.max(1, Math.round((p[i + 1] - a) / (p[i] * COARSE))); for (let k = 1; k <= n; k++) out.push(lerp(a, p[i + 1], k / n)); } return out; }
/** The skin of a field: one corner in every cell the surface passes through, drawn onto it. Where the lattice ends the skin stays open. keep(x, y, z): leaves out what other parts cover */
function skin(f, xs, ys, zs, keep) {
  const nx = xs.length, ny = ys.length, nz = zs.length, v = new Float32Array(nx * ny * nz), B = 4, id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) { // whole blocks far from the surface need one look
    const a = Math.min(i + B, nx) - 1, b = Math.min(j + B, ny) - 1, c = Math.min(k + B, nz) - 1, far = f((xs[i] + xs[a]) / 2, (ys[j] + ys[b]) / 2, (zs[k] + zs[c]) / 2), clear = Math.abs(far) > len(xs[a] - xs[i], ys[b] - ys[j], zs[c] - zs[k]) * 0.8 + 0.012;
    for (let r = k; r <= c; r++) for (let q = j; q <= b; q++) for (let p = i; p <= a; p++) v[id(p, q, r)] = clear ? far : f(xs[p], ys[q], zs[r]);
  }
  const pos = [], idx = [], own = new Int32Array(nx * ny * nz).fill(-1), E = 0.0016, ends = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7], step = [1, nx, nx * ny];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = id(i, j, k), at_ = c => v[o + (c & 1) + (c >> 1 & 1) * nx + (c >> 2) * nx * ny]; let m = 0, x = 0, y = 0, z = 0, n = 0; for (let c = 0; c < 8; c++) if (at_(c) < 0) m++; if (m === 0 || m === 8) continue;
    for (let e = 0; e < 24; e += 2) { const p = ends[e], q = ends[e + 1], a = at_(p), b = at_(q); if (a < 0 === b < 0) continue; const t = a / (a - b); x += lerp(p & 1, q & 1, t); y += lerp(p >> 1 & 1, q >> 1 & 1, t); z += lerp(p >> 2, q >> 2, t); n++; }
    x = lerp(xs[i], xs[i + 1], x / n); y = lerp(ys[j], ys[j + 1], y / n); z = lerp(zs[k], zs[k + 1], z / n); if (keep && !keep(x, y, z)) continue; own[o] = pos.length / 3; pos.push(x, y, z);
  }
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) for (let e = 0; e < 3; e++) { // a square across each edge of the lattice that the surface cuts
    if ((e === 0 ? i : e === 1 ? j : k) === (e === 0 ? nx : e === 1 ? ny : nz) - 1) continue; const o = id(i, j, k), a = v[o] < 0; if (a === v[o + step[e]] < 0) continue;
    const s = step[(e + 1) % 3], t = step[(e + 2) % 3], q = [own[o - s - t], own[o - t], own[o], own[o - s]]; if (q.some(c => c < 0)) continue; if (!a) q.reverse(); idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  const g = geoFrom(pos, idx), p = g.attributes.position.array, n = g.attributes.normal.array, hollow = new Float32Array(p.length / 3); // 1 in the open, less down in a fold
  for (let i = 0; i < p.length; i += 3) for (let turn = 0; turn < 2; turn++) { // onto the surface, whose slope is finer than the triangles
    const x = p[i], y = p[i + 1], z = p[i + 2], a = f(x + E, y - E, z - E), b = f(x - E, y - E, z + E), c = f(x - E, y + E, z - E), d = f(x + E, y + E, z + E), u = a - b - c + d, w = d + c - a - b, t = b + d - a - c, l = len(u, w, t) || 1;
    if (!turn) { const h = clamp((a + b + c + d) / 4, -0.004, 0.004); p[i] -= u / l * h; p[i + 1] -= w / l * h; p[i + 2] -= t / l * h; } else { n[i] = u / l; n[i + 1] = w / l; n[i + 2] = t / l; hollow[i / 3] = clamp(f(x + n[i] * 0.012, y + n[i + 1] * 0.012, z + n[i + 2] * 0.012) / 0.012); }
  } g.setAttribute('open', new THREE.BufferAttribute(hollow, 1)); return g;
}
const about = (g, x, y, z) => g.translate(x, y, z);
const mirror = g => { const h = g.clone(), p = h.attributes.position.array, n = h.attributes.normal.array, ix = h.index.array; for (let i = 0; i < p.length; i += 3) { p[i] = 2 * X - p[i]; n[i] = -n[i]; } for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } return h; };

// ---------------------------------------------------------------- head. Its own space: 0 between the eyes, x to his right, z to the back
const EYES = [0.0315, 0, 0.0125], LID = 0.0132;
const band = z => 0.031 - 0.13 * z;                                                        // the edge of the cap: high on the brow, low at the back
/** beard and hair, how thick they are at a place, 0..1 */
function growth(x, y, z) {
  const a = Math.abs(x), lip = Math.hypot(a / 0.0180, (y + 0.0760) / 0.0046), edge = lerp(-0.060, -0.026, ss(0.004, 0.066, z)) + 0.0025 * noise(x * 160, 1, z * 160);
  const beard = ss(0, 0.012, edge - y) * ss(-0.150, -0.122, y + 0.35 * (0.05 - Math.min(z, 0.05))) * ss(0.092, 0.080, z) * ss(1, 1.35, lip), tash = ss(0.036, 0.026, a) * ss(-0.0535, -0.0585, y + 0.10 * a) * ss(0.014, 0, z) * ss(-0.078, -0.072, y) * ss(1, 1.3, lip);
  const front = lerp(0.066, 0.112, ss(-0.012, -0.030, y)), hair = ss(0.0835, 0.0800, a) * Math.max(ss(front - 0.004, front + 0.006, z) * ss(-0.092, -0.070, y - 0.10 * (0.17 - z)), ss(0.060, 0.066, z) * ss(0.084, 0.078, z) * ss(-0.036, -0.026, y));
  return [Math.max(beard, tash), hair];
}
function face(x, y, z) {
  const a = Math.abs(x); let d = egg(a, y, z, 0, 0.032, 0.088, 0.0755, 0.084, 0.094); if (d > 0.16) return d - 0.05;
  d = join(d, egg(a, y, z, 0, -0.030, 0.050, 0.0605, 0.078, 0.061), 0.030); d = join(d, rod(a, y, z, 0.046, -0.076, 0.070, 0.012, -0.105, 0.006, 0.015, 0.0155), 0.030); // skull, face, jaw
  d = join(d, ball(a, y, z, 0.0455, -0.024, 0.019, 0.0205), 0.024); d = join(d, rod(a, y, z, 0.012, 0.0185, -0.0055, 0.045, 0.0175, 0.010, 0.0070, 0.0055), 0.016);          // cheek bones, brow
  d = carve(d, ball(a, y, z, 0.0335, -0.001, -0.0165, 0.0165), 0.012);                                                                                                          // sockets
  d = join(d, rod(a, y, z, 0, 0.010, -0.0065, 0, -0.037, -0.0265, 0.0058, 0.0088), 0.011); d = join(d, ball(a, y, z, 0.0102, -0.0425, -0.0140, 0.0072), 0.008); d = carve(d, ball(a, y, z, 0.0062, -0.0515, -0.0185, 0.0034), 0.004); // nose
  d = join(d, rod(a, y, z, 0, -0.0685, -0.0165, 0.021, -0.0735, -0.0055, 0.0052, 0.0030), 0.006); d = join(d, rod(a, y, z, 0, -0.0805, -0.0140, 0.019, -0.0755, -0.0050, 0.0058, 0.0030), 0.006); d = carve(d, rod(a, y, z, 0, -0.0745, -0.0225, 0.024, -0.0745, -0.0085, 0.0016, 0.0012), 0.004); // lips
  let lid = ball(a, y, z, ...EYES, LID); const slit = egg(a, y, z, EYES[0] + 0.0005, -0.0012, -0.0015, 0.0140, 0.0046, 0.0100); d = carve(join(d, lid, 0.006), slit, 0.0025);
  // ears: a bent leaf with a hollow, its back edge standing off the head
  { const c = Math.cos(0.42), s = Math.sin(0.42), u = a - 0.0775, w = z - 0.092, p = u * c - w * s, q = u * s + w * c, t = y + 0.022; let e = egg(p + 0.05 * (t * t) / 0.03, t, q, 0.0035, 0, -0.10 * t, 0.0068, 0.0320, 0.0185); e = carve(e, egg(p, t, q, 0.0115, 0.002, 0.0010 - 0.10 * t, 0.0085, 0.0220, 0.0115), 0.006); d = join(d, e, 0.007); }
  // neck, its two cords, the larynx
  d = join(d, rod(a, y, z, 0, -0.050, 0.100, 0, -0.230, 0.120, 0.0540, 0.0590), 0.034); d = join(d, rod(a, y, z, 0.058, -0.050, 0.092, 0.018, -0.205, 0.082, 0.0110, 0.0090), 0.026); d = join(d, ball(a, y, z, 0, -0.142, 0.052, 0.0100), 0.022);
  if (d < 0.02 && y > -0.16) { const [b, h] = growth(x, y, z); if (b > 0) d -= b * (0.0042 + 0.0020 * noise(x * 210, y * 110, z * 210)); if (h > 0) d -= h * (0.0035 + 0.0020 * noise(x * 190, y * 80, z * 190)); }
  return d;
}
function head(B) {
  const xs = ruler(0, 0.0034, 0.058, 0.0044, 0.102), all = [...xs.slice(1).reverse().map(x => -x), ...xs], g = skin(face, all, ruler(-0.225, 0.0085, -0.130, 0.0034, 0.062), ruler(-0.044, 0.0033, 0.030, 0.0060, 0.066, 0.0040, 0.116, 0.0070, 0.205), (x, y, z) => y < band(z) + 0.012);
  const M = at(...EYE); g.userData.tint = (x, y, z, C) => {
    x -= EYE[0]; y -= EYE[1]; z -= EYE[2]; const a = Math.abs(x), [b, h] = growth(x, y, z), blot = noise(x * 60, y * 60, z * 60), mix = (c, k) => { for (let i = 0; i < 3; i++) C[i] = lerp(C[i], c[i], k); };
    // blood under nose, cheeks and ears; the shade a cap leaves over the eyes; sun on the neck
    mix([0.50, 0.215, 0.140], 0.40 * Math.max(Math.exp(-(a * a + (y + 0.040) ** 2) / 3.5e-4) * ss(0.0, -0.02, z), 0.8 * Math.exp(-((a - 0.045) ** 2 + (y + 0.030) ** 2) / 4e-4) * ss(0.03, 0, z), 0.8 * ss(0.077, 0.084, a), 0.45 * ss(-0.11, -0.15, y)));
    mix([0.24, 0.115, 0.075], 0.35 * Math.exp(-((a - 0.031) ** 2 / 3.6e-4 + (y - 0.002) ** 2 / 1.2e-4)) * ss(0.02, 0.005, z)); mix([0.22, 0.095, 0.072], 0.9 * ss(1.05, 0.8, Math.hypot(a / 0.0180, (y + 0.0760) / 0.0046)) * ss(0.01, 0, z)); mix([0.42, 0.27, 0.18], 0.15 * blot);
    const brow = ss(0.0062, 0.0030, Math.abs(y - 0.0170 - 0.0035 * Math.sin((a - 0.010) * 75))) * ss(0.008, 0.013, a) * ss(0.050, 0.040, a) * ss(0.03, 0.015, z), k = Math.max(b, h, 0.85 * brow);
    C[3] = lerp(C[3], PAL.hair.r, k); C[4] = lerp(C[4], PAL.hair.l, k); C[5] = lerp(C[5], PAL.hair.s, k); // single hairs are drawn by the shader, which takes the layer for their density
  };
  about(g, ...EYE); g.userData.bone = (x, y) => [HEAD, CHEST, ss(EYE[1] - 0.205, EYE[1] - 0.085, y)]; B.add(g, PAL.skin);
  // eyes: the white, the iris and the pupil are rings about the line of sight
  for (const s of [-1, 1]) {
    const r = 0.0126, e = outward(grid(16, 12, (u, v) => { const t = [0, 0.10, 0.19, 0.20, 0.34, 0.47, 0.50, 0.7, 0.9, 1.1, 1.3, 1.5, 1.7][Math.round(v * 12)], a = u * 2 * Math.PI; return [Math.sin(t) * Math.cos(a) * r, Math.sin(t) * Math.sin(a) * r, -Math.cos(t) * r]; }, { closeU: true }));
    const c = [EYE[0] + s * EYES[0], EYE[1] + EYES[1] - 0.0008, EYE[2] + EYES[2]]; e.applyMatrix4(at(...c, -0.03)); flag(e, 0); e.userData.bone = () => [HEAD, HEAD, 1];
    e.userData.tint = (x, y, z, C) => { const t = Math.acos(clamp((c[2] - z) / r, -1, 1)), set = t < 0.215 ? [0.004, 0.004, 0.004] : t < 0.49 ? [0.060, 0.042, 0.022] : [0.40, 0.37, 0.34]; for (let i = 0; i < 3; i++) C[i] = set[i]; }; B.add(e, PAL.eye);
  }
  cap(B, M);
}
/** Six panels stitched to a button, the front two standing up stiffly; a curved peak; at the back the hole over the strap */
function cap(B, M) {
  const SEAMS = [0, 60, 120, 180, 240, 300].map(d => d * DEG), us = [...new Set([...Array.from({ length: 61 }, (_, i) => i * 6 * DEG), ...SEAMS.flatMap(s => [-2.2, -0.9, 0.9, 2.2].map(d => s + d * DEG))].map(a => +((a + 2 * Math.PI) % (2 * Math.PI)).toFixed(5)))].sort((a, b) => a - b); us.push(us[0] + 2 * Math.PI);
  const ring = a => [Math.sin(a) * 0.0842, Math.cos(a), 0.0855 - Math.cos(a) * 0.1045];
  const place = (a, t) => { // t −1..0 the sweatband inside, 0..1 from the edge to the button
    const [x, f, z] = ring(a), up = Math.max(t, 0) * Math.PI / 2, y0 = band(z), stiff = ss(0.2, 0.9, f), w = Math.pow(Math.cos(up), lerp(0.62, 0.50, stiff)), h = Math.pow(Math.sin(up), 0.92) * (0.127 - y0), seam = Math.min(...SEAMS.map(s => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s))))) * 0.09 * Math.max(w, 0.1);
    const k = t < 0 ? 1 + 0.035 * t : 1 + 0.010 * Math.sin(up * 2) * (1 - stiff) * noise(a * 2.2, t * 4, 5) - 0.012 * Math.exp(-((seam / 0.0016) ** 2)); return [x * w * k, y0 + (t < 0 ? -0.006 * t : h), 0.0855 + (z - 0.0855) * w * k];
  };
  const vs = [-1, -0.05, 0, 0.03, 0.07, 0.11, 0.15, 0.19, 0.23, 0.28, 0.33, 0.38, 0.44, 0.50, 0.57, 0.64, 0.72, 0.80, 0.88, 0.94, 1], crown = outward(grid(us.length - 1, vs.length - 1, (u, v) => place(u, v), { us, vs })), uv = crown.attributes.uv.array.slice(), still = () => [HEAD, HEAD, 1];
  { const p = crown.attributes.position.array, n = crown.attributes.normal.array, w = us.length; for (let j = 0; j < vs.length; j++) { const a = j * w * 3, b = a + (w - 1) * 3; for (let k = 0; k < 3; k++) n[a + k] = n[b + k] = (n[a + k] + n[b + k]) / 2; } let i = p.length; while (i > p.length - w * 3) { i -= 3; n[i] = n[i + 2] = 0; n[i + 1] = 1; } }
  crown.userData.at = i => [uv[i * 2], uv[i * 2 + 1]]; crown.userData.tint = (x, y, z, C, i) => { const [a, t] = crown.userData.at(i), [, , rz] = ring(a), h = place(a, t)[1] - band(rz), seam = Math.min(...SEAMS.map(s => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s)))));
    const sweat = 1 - 0.20 * ss(0.022, 0.004, h) - 0.18 * (seam < 0.03 ? 1 : 0); for (let k = 0; k < 3; k++) C[k] *= t < 0 ? 0.35 : sweat; };
  crown.userData.bone = still; B.add(flag(crown, 1), PAL.cap, M);
  const gap = facing(grid(16, 6, (u, v) => { const q = u * 2 - 1, a = Math.PI + q * 0.36, up = Math.asin(((0.013 + 0.027 * v * Math.sqrt(1 - q * q * 0.98)) / (0.127 - band(ring(a)[2]))) ** (1 / 0.92)) * 2 / Math.PI, p = place(a, up); return [p[0], p[1], p[2] + 0.0008]; }), [0, 0.1, 9]); gap.userData.bone = still; B.add(flag(gap, 0), PAL.hair, M);
  const nu = 30, rows = [0, 0.12, 0.26, 0.4, 0.54, 0.68, 0.8, 0.9, 0.96, 0.99, 1], edge = [...rows.map(v => [v, 1]), ...rows.slice().reverse().map(v => [v, -1])]; // over the top and back underneath
  const peak = outward(grid(nu, edge.length - 1, (u, _, i, j) => {
    const [v, side] = edge[j], q = u * 2 - 1, a = q * 64 * DEG, [x0, , z0] = ring(a), L = 0.071 * Math.pow(Math.max(1 - Math.abs(q) ** 2.7, 0), 0.62), x = x0 * (1 + 0.02 * v), y = band(z0) + 0.001 - 0.018 * v * Math.min(L / 0.05, 1) - 0.023 * (x / 0.075) ** 2 * v * Math.min(L / 0.035, 1), t = 0.0017 * Math.sqrt(Math.max(1 - v ** 12, 0));
    return [x * 0.99, y + side * t, z0 * 0.96 + 0.0004 - L * v];
  })); const row = edge.length, over = new Float32Array(peak.attributes.position.count); for (let j = 0; j < row; j++) for (let i = 0; i <= nu; i++) over[j * (nu + 1) + i] = j < rows.length ? edge[j][0] : -1;
  peak.userData.tint = (x, y, z, C, i) => { const v = over[i], k = v < 0 ? 0.55 : 1 - 0.13 * (Math.abs(v * 7 % 1 - 0.5) < 0.12 ? 1 : 0); for (let n = 0; n < 3; n++) C[n] *= k; }; peak.userData.bone = still; B.add(flag(peak, 1), PAL.cap, M);
  const knob = skin((x, y, z) => egg(x, y, z, 0, 0, 0, 0.0065, 0.0035, 0.0065), ruler(-0.009, 0.003, 0.009), ruler(-0.006, 0.002, 0.006), ruler(-0.009, 0.003, 0.009)); knob.userData.bone = still; B.add(flag(knob, 1), PAL.cap, M.clone().multiply(at(0, 0.1285, 0.0855)));
}

// ---------------------------------------------------------------- shirt. x from his middle, y and z of the truck
const REC = 0.33, CR = Math.cos(REC), SR = Math.sin(REC);
const lean = (y, z, b, c) => [(y - b) * CR + (z - c) * SR, (z - c) * CR - (y - b) * SR];    // the trunk lies in the seat: height along it, depth
const S1 = shoulder(1), W1 = wrist(1), E1 = elbow(S1, W1, pole(1), new V3()), REST = [S1, E1, W1].flatMap(p => [p.x - X, p.y, p.z]);
const CUFF = 0.30;                                                                          // the sleeves end this far down the forearm
function trunk(x, y, z) {
  const a = Math.abs(x), [u, w] = lean(y, z, 1.140, 0.078); let d = egg(a, u, w, 0, 0, -0.004, 0.172, 0.190, 0.120);
  const [p, q] = lean(y, z, 0.985, 0.022); d = join(d, egg(a, p, q, 0, 0, 0.002, 0.164, 0.160, 0.124), 0.10); d = join(d, egg(a, y, z, 0, 0.885, -0.008, 0.172, 0.095, 0.122), 0.05); // chest, belly, hips
  d = join(d, rod(a, y, z, 0.050, 1.290, 0.136, 0.180, 1.266, 0.104, 0.036, 0.047), 0.055); d = join(d, ball(a, y, z, 0, 1.268, 0.142, 0.064), 0.05); // shoulders, nape
  if (d > 0.03) return d;
  // creases: drawn from the armpits across the chest, heaped up over the belt where he sits, slack at the sides
  const pit = Math.exp(-((a - 0.135) ** 2 + (y - 1.175) ** 2) / 0.0035), sag = ss(1.10, 0.96, y), front = ss(0.06, -0.02, w);
  d -= pit * 0.0055 * fold(a * 7 + y * 17, y * 8 - a * 16, z * 7) + sag * 0.0095 * fold(x * 5.5 + 3, y * 27 + 1.6 * noise(x * 7, y * 5, 2), z * 7) + 0.0065 * fold(x * 8 + y * 7, y * 9 - x * 4, z * 8 + 9);
  if (front > 0) { const n = Math.abs(x + 0.004); d -= front * 0.0020 * ss(0.0165, 0.0135, n) - front * 0.0010 * Math.exp(-(((n - 0.0130) / 0.0016) ** 2)); const px = Math.abs(a - 0.085), py = Math.abs(y - 1.148); d -= front * 0.0020 * ss(0.0575, 0.0545, px) * ss(0.0645, 0.0615, py); } // button strip, two pockets
  return d;
}
/** the right sleeve, the left one is its mirror image. bare: the arm in it */
const [sx, sy, sz, ex, ey, ez, wx, wy, wz] = REST, FE = [wx - ex, wy - ey, wz - ez].map(v => v / ARM[1]), UE = [ex - sx, ey - sy, ez - sz].map(v => v / ARM[0]);
const alongFore = (x, y, z) => (x - ex) * FE[0] + (y - ey) * FE[1] + (z - ez) * FE[2], alongUpper = (x, y, z) => (x - sx) * UE[0] + (y - sy) * UE[1] + (z - sz) * UE[2], HALVE = FE.map((v, i) => v + UE[i]), over = 1 / len(...HALVE), pastElbow = (x, y, z) => ((x - ex) * HALVE[0] + (y - ey) * HALVE[1] + (z - ez) * HALVE[2]) * over; // metres beyond the plane that halves the elbow
function sleeve(x, y, z) {
  const t = alongFore(x, y, z), c = CUFF * ARM[1]; let d = join(rod(x, y, z, sx, sy, sz, ex, ey, ez, 0.0550, 0.0525), rod(x, y, z, ex, ey, ez, lerp(ex, wx, CUFF), lerp(ey, wy, CUFF), lerp(ez, wz, CUFF), 0.0525, 0.0500), 0.030);
  d = join(d, ball(x, y, z, sx - 0.012, sy - 0.006, sz - 0.004, 0.0530), 0.03); if (d > 0.03) return d;
  const u = alongUpper(x, y, z), bend = Math.exp(-(((x - ex) ** 2 + (y - ey) ** 2 + (z - ez) ** 2)) / 0.0045), top = Math.exp(-u * u / 0.006);
  d -= bend * 0.0110 * fold(u * 28 + 1.1 * noise(x * 14, y * 14, z * 14), x * 7, t * 9) + 0.0100 * (1 - bend) * fold(u * 17 + 2 + 0.8 * noise(x * 9, y * 9, 4), x * 8 + z * 5, y * 6) + top * 0.0050 * fold(x * 26, y * 9, z * 26);
  // rolled up: three thicknesses, one a little proud of the next, bunched where they turn
  const roll = ss(c - 0.046, c - 0.040, t) * ss(0.170, 0.210, u); if (roll > 0) d -= roll * (0.0050 + 0.0030 * ss(c - 0.030, c - 0.026, t) - 0.0045 * ss(c - 0.006, c, t) + 0.0020 * fold(t * 28, x * 18, y * 18));
  return Math.max(d, t - c);
}
/** Trunk and sleeves in one: they run into each other over the shoulder and part below the armpit */
const cloth = (x, y, z) => { const a = Math.abs(x), t = trunk(x, y, z); if (a < 0.10) return t; return join(t, sleeve(a, y, z), lerp(0.032, 0.006, ss(0.02, 0.11, alongUpper(a, y, z)))); };
/** The bare forearm: broad below the elbow, flat at the wrist, where it goes over into the hand */
const wristAxis = new V3(1, 0, 0).applyMatrix4(at(0, 0, 0, 0, 0, HOLD)).applyMatrix4(at(0, 0, 0, -WHEEL.tilt)).toArray();
function forearm(x, y, z) {
  const t = clamp(alongFore(x, y, z) / ARM[1]); let px = x - ex - FE[0] * t * ARM[1], py = y - ey - FE[1] * t * ARM[1], pz = z - ez - FE[2] * t * ARM[1]; const flat = ss(0.25, 0.95, t), k = (px * wristAxis[0] + py * wristAxis[1] + pz * wristAxis[2]) * 0.30 * flat;
  px += wristAxis[0] * k; py += wristAxis[1] * k; pz += wristAxis[2] * k; return len(px, py, pz) - lerp(0.0425, 0.0275, ss(0.22, 0.95, t)) - 0.003 * Math.exp(-(((t - 0.30) / 0.2) ** 2));
}
// The hand. a out from the wheel's centre, b along the rim, c toward him, all from the middle of the grip. The rim is a rod 15 mm thick along b
const FINGERS = [[0.0315, 0.97, 0.0092], [0.0105, 1.04, 0.0125], [-0.0100, 0.98, 0.0090], [-0.0290, 0.82, 0.0080]];
function hand(a, b, c) {
  let d = 1; const h = lerp(0.006, 0.016, ss(0, 0.045, c));
  for (const [t, k, r] of FINGERS) {
    const kn = [0.0335, t, -0.0125], p1 = [0.0335 - 0.0255 * k, t * 0.97, -0.0125 - 0.0245 * k], p2 = [p1[0] - 0.0300 * k, t * 0.94, p1[2] + 0.0165 * k], p3 = [p2[0] - 0.0005, t * 0.92, p2[2] + 0.0215 * k];
    let f = rod(a, b, c, ...kn, ...p1, r * 1.02, r * 0.95); f = join(f, rod(a, b, c, ...p1, ...p2, r * 0.97, r * 0.86), 0.003); f = join(f, rod(a, b, c, ...p2, ...p3, r * 0.86, r * 0.74), 0.003); d = Math.min(d, f);
    d = join(d, rod(a, b, c, ...kn, lerp(WRIST[0] + 0.004, kn[0], 0.12), lerp(WRIST[1], t, 0.35), lerp(WRIST[2], kn[2], 0.12), 0.0112, 0.0125), h);     // the bones of the back of the hand
  }
  d = join(d, egg(a, b, c, 0.0265, 0.006, 0.036, 0.0165, 0.032, 0.036), 0.014);                                                                                       // palm
  d = join(d, rod(a, b, c, 0.0250, 0.000, 0.058, 0.0165, 0.036, 0.036, 0.0145, 0.0118), 0.012); d = join(d, rod(a, b, c, 0.0165, 0.036, 0.036, 0.0030, 0.058, 0.0265, 0.0106, 0.0098), 0.005); d = join(d, rod(a, b, c, 0.0030, 0.058, 0.0265, -0.0060, 0.080, 0.0235, 0.0098, 0.0080), 0.004); // thumb, along the rim on his side
  return d;
}
const _q = new V3();
function limb(x, y, z) { // x from his middle
  let d = forearm(x, y, z); if (z > -0.18) return d; _q.set(x + X, y, z).applyMatrix4(TO_WHEEL); const r = Math.hypot(_q.x, _q.y) - WHEEL.radius, b = WHEEL.radius * (Math.atan2(_q.y, _q.x) - HOLD); if (Math.abs(b) > 0.16) return d; return join(d, hand(r, b, _q.z), 0.016);
}
const box = (p, m) => p.reduce((o, q) => o.map(([lo, hi], i) => [Math.min(lo, q[i] - m), Math.max(hi, q[i] + m)]), [[9, -9], [9, -9], [9, -9]]);
const flag = (g, k) => { const uv = g.attributes.uv.array; for (let i = 0; i < uv.length; i += 2) uv[i] = k; return g; };   // tells the shader what it draws on: 0 skin and hair, 1 plain, 2 shirt
function shirt(B) {
  const half = Math.max(sx, lerp(ex, wx, CUFF), ex) + 0.075, low = Math.min(0.905, ey - 0.06), front = Math.min(lerp(ez, wz, CUFF) - 0.075, -0.14);
  const g = about(flag(skin(cloth, ruler(-half, 0.0080, half), ruler(low, 0.0080, 1.345), ruler(front, 0.0080, 0.080, 0.0115, 0.222), (x, y, z) => y > 0.915 || Math.abs(x) > 0.19), 2), X, 0, 0), p = g.attributes.position.array, uv = g.attributes.uv.array;
  for (let i = 0; i < p.length; i += 3) { // where the sleeve is sewn in, and what is not sleeve
    const x = p[i] - X, a = Math.abs(x), y = p[i + 1], z = p[i + 2], on = ss(-0.012, 0.012, trunk(x, y, z) - sleeve(a, y, z)), u = alongUpper(a, y, z); uv[i / 3 * 2] = 2 + on; uv[i / 3 * 2 + 1] = a - 0.176 + 0.28 * (1.262 - y) + 3 * Math.max(u - 0.08, 0) - 9 * (1 - on) * Math.max(1.175 - y, 0);
  }
  g.userData.bone = (x, y, z) => {
    const s = x < X ? 0 : 1, a = Math.abs(x - X), u = alongUpper(a, y, z), on = ss(-0.012, 0.012, trunk(x - X, y, z) - sleeve(a, y, z)) * ss(0.10, 0.14, a), arm = Math.max(on, 0.55 * ss(0.12, 0.20, a) * ss(1.16, 1.22, y)) * ss(-0.055, 0.075, u);
    return on > 0.9 && u > 0.12 ? [FORE + s, UPPER + s, ss(-0.050, 0.050, pastElbow(a, y, z))] : arm > 0 ? [UPPER + s, CHEST, arm] : [CHEST, ROOT, ss(0.92, 1.06, y)];
  };
  g.userData.tint = (x, y, z, C) => { const k = 1 + 0.07 * noise(x * 30, y * 30, z * 30); for (let i = 0; i < 3; i++) C[i] *= k; }; B.add(g, PAL.shirt);
  // forearms, then hands in finer cells; they share a strip at the wrist
  const w = REST.slice(6), start = [0, 1, 2].map(i => lerp(REST[3 + i], REST[6 + i], CUFF - 0.16)), F = skin(limb, ...box([start, w], 0.056).map(([lo, hi]) => ruler(lo, 0.0080, hi)), (x, y, z) => alongFore(x, y, z) > (CUFF - 0.16) * ARM[1] && alongFore(x, y, z) < ARM[1] * 0.97);
  const c = new V3(WHEEL.radius + 0.012, 0, 0.030).applyMatrix4(at(0, 0, 0, 0, 0, HOLD)).applyMatrix4(WHEEL_AT), H = skin(limb, ruler(c.x - X - 0.062, 0.0042, c.x - X + 0.062), ruler(c.y - 0.110, 0.0042, c.y + 0.110), ruler(c.z - 0.105, 0.0042, c.z + 0.105), (x, y, z) => alongFore(x, y, z) > ARM[1] * 0.88);
  const flesh = (x, y, z, C) => { const n = noise(x * 90, y * 90, z * 90); C[0] *= 0.96 + 0.05 * n; C[1] *= 0.93 + 0.08 * n; C[2] *= 0.91 + 0.08 * n; }, hang = s => (x, y, z) => { if (s < 0) x = 2 * X - x; return [HAND + (s > 0), FORE + (s > 0), ss(ARM[1] - 0.050, ARM[1] + 0.012, alongFore(x - X, y, z))]; };
  for (const g of [about(F, X, 0, 0), about(H, X, 0, 0)]) for (const s of [1, -1]) { const h = s > 0 ? g : mirror(g); h.userData = { bone: hang(s), tint: flesh }; B.add(h, PAL.skin); }
  collar(B);
}
/** A turned-down collar, open in front, with the round neck of an undershirt in it */
function collar(B) {
  const n = 40, open = 0.30, centre = [1.304, 0.133], ring = (a, r, up) => { const f = Math.cos(a); return [Math.sin(a) * r, centre[0] - 0.028 * f + up * 0.96, centre[1] - f * r + up * 0.06]; }; // a: 0 in front
  // up inside, over the top, down outside to a point in front
  const g = grid(n, 13, (u, v, i, j) => {
    const a = lerp(open, 2 * Math.PI - open, u), f = ss(1.5, 0.35, Math.min(a, 2 * Math.PI - a)), stand = lerp(0.030, 0.026, f), drop = lerp(0.034, 0.064, f), wide = 1 + 0.12 * f, q = j / 13;
    if (q < 0.4) return ring(a, 0.0705 * wide, lerp(-0.010, stand, q / 0.4)); const t = (q - 0.4) / 0.6, th = Math.min(t / 0.25, 1) * Math.PI, d = Math.max(t - 0.25, 0) / 0.75; const p = ring(a, (0.0705 + 0.0035 * (1 - Math.cos(th))) * wide + 0.014 * d + 0.034 * f * d, stand + 0.0035 * Math.sin(th) - drop * d); for (let k = 0; k < 6; k++) { const gap = 0.0045 - trunk(...p); if (gap > 0) { p[2] -= gap * Math.cos(a) * 0.9; p[0] += gap * Math.sin(a) * 0.9; p[1] += gap * 0.5; } } return p;
  }); const h = flip(g.clone()), inner = h.attributes.normal.array, p = h.attributes.position.array; for (let i = 0; i < p.length; i++) p[i] += inner[i] * 0.0012; // cloth has two sides
  const chest = () => [CHEST, CHEST, 1]; for (const c of [g, h]) { about(c, X, 0, 0); c.userData.bone = chest; B.add(flag(c, 1), PAL.shirt); }
  const neck = loft(Array.from({ length: 37 }, (_, i) => { const a = i / 36 * 2 * Math.PI; return Array.from({ length: 8 }, (_, k) => { const t = k / 8 * 2 * Math.PI, q = ring(a, 0.0680 + 0.0045 * Math.cos(t), -0.006 + 0.0085 * Math.sin(t)); return [q[0] + X, q[1], q[2]]; }); })); neck.userData.bone = chest; B.add(flag(outward(neck), 1), PAL.undershirt);
}

// ---------------------------------------------------------------- jeans and boots
const LEG = { [1]: { hip: [0.090, 0.868, -0.020], knee: [0.128, 0.962, -0.440], ankle: [0.141, 0.640, -0.768], toe: [0.141, 0.716, -0.918], sole: [0, 0.577, 0.817] }, [-1]: { hip: [-0.090, 0.868, -0.020], knee: [-0.150, 0.968, -0.436], ankle: [-0.168, 0.640, -0.722], toe: [-0.180, 0.566, -0.890], sole: [0, 1, 0] } };
function trousers(s) {
  const { hip: h, knee: k, ankle: a } = LEG[s], th = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], lt = len(...th), sh = [a[0] - k[0], a[1] - k[1], a[2] - k[2]], ls = len(...sh);
  return (x, y, z) => {
    let d = join(rod(x, y, z, ...h, ...k, 0.0930, 0.0660), rod(x, y, z, ...k, ...a, 0.0640, 0.0580), 0.030); d = join(d, egg(x, y, z, s * 0.05, 0.895, -0.005, 0.125, 0.085, 0.125), 0.05); if (d > 0.03) return d;
    const u = ((x - h[0]) * th[0] + (y - h[1]) * th[1] + (z - h[2]) * th[2]) / lt, t = ((x - k[0]) * sh[0] + (y - k[1]) * sh[1] + (z - k[2]) * sh[2]) / ls, lap = Math.exp(-((u - 0.05) ** 2) / 0.006), bend = Math.exp(-((x - k[0]) ** 2 + (y - k[1]) ** 2 + (z - k[2]) ** 2) / 0.008), hem = ss(ls - 0.12, ls, t);
    return Math.max(d - lap * 0.0070 * fold(u * 24 + x * 9, x * 5, y * 6) - bend * 0.0050 * fold(u * 26, x * 8, t * 26) - hem * 0.0060 * fold(t * 24, x * 9, z * 9) - 0.0030 * fold(x * 9, u * 12, y * 8), t - ls + 0.012);
  };
}
function legs(B) {
  for (const s of [-1, 1]) {
    const { hip: h, knee: k, ankle: a, toe: t, sole: n } = LEG[s], bx = box([h, k, a], 0.105), g = about(skin(trousers(s), ruler(...(s < 0 ? [bx[0][0], 0.0125, 0.03] : [-0.03, 0.0125, bx[0][1]])), ruler(bx[1][0], 0.0125, 1.06), ruler(bx[2][0], 0.0125, 0.09), (x, y, z) => trunk(x, y, z) > -0.012), X, 0, 0); g.userData.tint = (x, y, z, C) => { const f = 1 + 0.55 * Math.exp(-(((x - X - lerp(h[0], k[0], clamp(-z / 0.44))) / 0.045) ** 2)) * ss(0.86, 0.98, y) * ss(-0.02, -0.12, z) + 0.12 * noise(x * 26, y * 26, z * 26); for (let i = 0; i < 3; i++) C[i] *= f; }; B.add(flag(g, 1), PAL.denim); // worn pale along the thighs
    // boot: from the ankle down to a sole that lies along the pedal or the floor
    const u = [t[0] - a[0], t[1] - a[1], t[2] - a[2]], under = (x, y, z) => (x - t[0]) * n[0] + (y - t[1]) * n[1] + (z - t[2]) * n[2], heel = [a[0] - u[0] * 0.18 - n[0] * 0.052, a[1] - u[1] * 0.18 - n[1] * 0.052, a[2] - u[2] * 0.18 - n[2] * 0.052];
    const boot = (x, y, z) => { let d = join(rod(x, y, z, ...a, ...t, 0.047, 0.036), rod(x, y, z, ...a, ...heel, 0.046, 0.036), 0.03); d = join(d, rod(x, y, z, a[0] + (k[0] - a[0]) * 0.25, a[1] + (k[1] - a[1]) * 0.25, a[2] + (k[2] - a[2]) * 0.25, ...a, 0.050, 0.048), 0.03); return Math.max(d - 0.003 * ss(-0.026, -0.030, under(x, y, z)), -under(x, y, z) - 0.038); };
    const bb = box([heel, a, t], 0.060); B.add(flag(about(skin(boot, ...bb.map(([lo, hi]) => ruler(lo, 0.0110, hi))), X, 0, 0), 1), PAL.boot);
  }
}

/** The belt he wears: from the guide on the pillar over the left shoulder down to the buckle, and back across his lap. The one that hangs at the door is taken away (unbelted) */
function belt(B) {
  const left = trousers(-1), right = trousers(1), body = (x, y, z) => Math.min(cloth(x, y, z), left(x, y, z), right(x, y, z)), n = new V3(), T = new V3(), S = new V3(), web = [[-0.0235, 0], [-0.0120, 0.0012], [0.0120, 0.0012], [0.0235, 0], [0.0120, -0.0012], [-0.0120, -0.0012]];
  const up = ([x, y, z]) => { const E = 0.012; n.set(body(x + E, y, z) - body(x - E, y, z), body(x, y + E, z) - body(x, y - E, z), body(x, y, z + E) - body(x, y, z - E)).normalize(); return body(x, y, z); };
  for (const [pts, taut] of [[[[-0.286, 1.462, 0.256], [-0.215, 1.408, 0.190], [-0.150, 1.345, 0.090], [-0.105, 1.255, -0.020], [-0.010, 1.130, -0.090], [0.090, 1.010, -0.120], [0.185, 0.925, -0.060], [0.240, 0.888, 0.012]], 0.14], [[[0.240, 0.885, 0.010], [0.170, 0.945, -0.080], [0.060, 0.955, -0.150], [-0.060, 0.955, -0.150], [-0.170, 0.945, -0.080], [-0.285, 0.800, 0.090]], 0]]) {
    const P = curve(pts, 46), N = [], m = P.length - 1; P.forEach((p, i) => { if (i < 2 || i > m - 2) return N.push(null); for (let k = 0; k < 7; k++) { const d = up(p) - 0.0035; if (d < 0 || i / m > taut) { p[0] -= n.x * d * 0.8; p[1] -= n.y * d * 0.8; p[2] -= n.z * d * 0.8; } } N.push(n.clone()); }); N[0] = N[1] = N[2]; N[m] = N[m - 1] = N[m - 2];
    for (let k = 0; k < 4; k++) for (let i = 1; i < m; i++) { N[i].add(N[i - 1]).add(N[i + 1]).normalize(); if (k < 2 && i > 1 && i < m - 1) for (let c = 0; c < 3; c++) P[i][c] = P[i][c] * 0.5 + (P[i - 1][c] + P[i + 1][c]) * 0.25; }
    const g = outward(grid(6, m, (u, v, i, j) => { const a = P[Math.max(j - 1, 0)], b = P[Math.min(j + 1, m)]; T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); S.crossVectors(T, N[j]).normalize(); const [w, h] = web[i % 6]; return [P[j][0] + X + S.x * w + N[j].x * (h + 0.002), P[j][1] + S.y * w + N[j].y * (h + 0.002), P[j][2] + S.z * w + N[j].z * (h + 0.002)]; }, { closeU: true }));
    g.userData.bone = (x, y) => [CHEST, ROOT, ss(0.92, 1.06, y) * ss(-0.27, -0.19, x - X)]; B.add(flag(g, 1), PAL.belt);
  }
}
/** The driver's belt at rest is part of the cabin (belts() in cockpit-seat.js). Its corners, known by place and colour, are drawn together into one point */
export function unbelted(p, col) { for (let i = 0, k = 0; i < p.length; i += 3, k += 4) if (p[i] < -0.70 && p[i + 1] > 0.68 && p[i + 1] < 1.475 && p[i + 2] > 0.10 && p[i + 2] < 0.30 && [PAL.belt, PAL.buckle, PAL.steel].some(m => Math.abs(col[k] - m.c[0]) + Math.abs(col[k + 1] - m.c[1]) < 1e-4)) { p[i] = -0.79; p[i + 1] = 0.69; p[i + 2] = 0.262; } return p; }

export function buildDriver(B) { head(B); shirt(B); belt(B); legs(B); }
/** Distance from a point of the truck to him, negative inside: to check what he runs into. The game does not ask */
export const field = (x, y, z) => { const a = Math.abs(x - X); return Math.min(cloth(x - X, y, z), limb(a, y, z), trousers(-1)(x - X, y, z), trousers(1)(x - X, y, z), face(x - EYE[0], y - EYE[1], z - EYE[2])); };

// ---------------------------------------------------------------- light. The cab was measured without him, so what each corner sees through the windows is worked out here, against a rough body of rods
const BODY = [[0, 0.95, 0.02, 0, 1.17, 0.08, 0.105], [-0.12, 1.24, 0.09, 0.12, 1.24, 0.09, 0.045], [0, 1.50, 0.115, 0, 1.44, 0.11, 0.066], [0, 1.40, 0.13, 0, 1.30, 0.14, 0.045], ...[-1, 1].flatMap(s => [[s * sx, sy, sz, s * ex, ey, ez, 0.040], [s * ex, ey, ez, s * wx, wy, wz, 0.030], [...LEG[s].hip, ...LEG[s].knee, 0.055]])];
function blocked(x, y, z, d) {
  if (d.z > 0) { const t = (0.215 - z - (1.255 - y) * 0.385) / (d.z - d.y * 0.385); if (t > 0 && y + d.y * t < 1.291) return true; const h = (0.225 - z) / d.z; if (h > 0 && Math.abs(x + d.x * h) < 0.16 && y + d.y * h < 1.475) return true; }                 // backrest, head restraint
  if (d.z < 0) { const t = (DASH.backZ - z) / d.z; if (t > 0 && y + d.y * t < DASH.topY) return true; }                                                                                                                                                                            // dash
  if (d.y > 0) { const t = (EYE[1] + 0.036 - y) / d.y, p = z + d.z * t - EYE[2]; if (t > 0.004 && Math.abs(x + d.x * t) < 0.070 && p > -0.085 && p < 0) return true; }                                                                                                                // peak of the cap
  for (const [a, b, c, e, f, g, r] of BODY) { // nearest approach of a ray and a rod
    const ux = e - a, uy = f - b, uz = g - c, wx_ = x - a, wy_ = y - b, wz_ = z - c, A = ux * ux + uy * uy + uz * uz, Bd = ux * d.x + uy * d.y + uz * d.z, C = ux * wx_ + uy * wy_ + uz * wz_, D = d.x * wx_ + d.y * wy_ + d.z * wz_, s0 = clamp((C - Bd * D) / Math.max(A - Bd * Bd, 1e-6)), t = Math.max(Bd * s0 - D, 0), s = clamp((C + t * Bd) / A);
    if (t > 0.012 && len(wx_ + d.x * t - ux * s, wy_ + d.y * t - uy * s, wz_ + d.z * t - uz * s) < r) return true;
  } return false;
}
function light(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, N = p.length / 3, DIRS = 200, w = new Float32Array(N * 8), dirs = []; for (let i = 0; i < DIRS; i++) { const y = 1 - (i + 0.5) / DIRS * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996323; if (y < 0.86) { const d = new V3(Math.cos(a) * r, y, Math.sin(a) * r); dirs.push([d, sector(d)]); } }
  const from = [0, 0, 0]; for (let i = 0; i < N; i++) { const k = i * 3; for (let c = 0; c < 3; c++) from[c] = p[k + c] + n[k + c] * 0.006; for (const [d, to] of dirs) { const c = n[k] * d.x + n[k + 1] * d.y + n[k + 2] * d.z; if (c > 0 && through(from, d) && !blocked(from[0] - X, from[1], from[2], d)) w[i * 8 + to] += c * 4 / DIRS; } }
  let a = w; const ix = g.index.array; for (let turn = 0; turn < 2; turn++) { const b = a.slice(), m = new Float32Array(N).fill(1); for (let i = 0; i < ix.length; i++) { const u = ix[i], v = ix[i % 3 === 2 ? i - 2 : i + 1]; m[u] += 0.5; m[v] += 0.5; for (let c = 0; c < 8; c++) { b[u * 8 + c] += a[v * 8 + c] * 0.5; b[v * 8 + c] += a[u * 8 + c] * 0.5; } } for (let i = 0; i < N; i++) for (let c = 0; c < 8; c++) b[i * 8 + c] /= m[i]; a = b; }
  for (const k of [0, 1]) { const o = new Float32Array(N * 4); for (let i = 0; i < N; i++) for (let c = 0; c < 4; c++) o[i * 4 + c] = a[i * 8 + k * 4 + c]; g.setAttribute('aW' + k, new THREE.BufferAttribute(o, 4)); } return g;
}
/** One part of him in one buffer: colours that vary from corner to corner, bones, light */
function whole(build) {
  const B = new Builder(); build(B); const g = B.build(), { position: { array: p }, aCol: { array: col }, aMat: { array: mat } } = g.attributes, bone = new Float32Array(p.length); let v = 0; const C = [];
  for (const [part, m] of B.parts) {
    const { tint, bone: on = () => [ROOT, ROOT, 1] } = part.userData, { count: n } = part.attributes.position, open = part.attributes.open?.array; for (let i = 0; i < n; i++, v++) {
      const k = v * 3, q = v * 4, [x, y, z] = [p[k], p[k + 1], p[k + 2]]; bone.set(on(x, y, z), k); C.length = 0; C.push(...m.c, mat[q], mat[q + 2], mat[q + 3]); tint?.(x, y, z, C, i); if (open) for (let c = 0; c < 3; c++) C[c] *= lerp(0.55, 1, open[i]); col.set([C[0], C[1], C[2]], q); mat[q] = C[3]; mat[q + 2] = C[4]; mat[q + 3] = C[5];
    }
  } g.setAttribute('aBone', new THREE.BufferAttribute(bone, 3)); light(g);
  for (const k of ['aCol', 'aW0', 'aW1']) g.setAttribute(k, new THREE.BufferAttribute(Uint16Array.from(g.attributes[k].array, x => Math.round(clamp(x) * 65535)), 4, true)); // half the memory
  return g.setIndex(new THREE.BufferAttribute(Uint16Array.from(g.index.array), 1));
}
/** Three pieces: none so large that handing it to the graphics card would hold up a frame */
export function driver(detail) { COARSE = 1 / clamp(detail, 0.7, 1); return [head, shirt, b => { legs(b); belt(b); }].map(whole); }
