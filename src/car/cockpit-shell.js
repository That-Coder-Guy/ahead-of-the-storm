// The truck seen from outside: roof, doors, cab corners, fenders, wheel wells, sills. Nobody sees this from the driver's seat, so cockpit.js fetches it only
// for a camera outside (cam=). The front face is in cockpit-face.js, what is behind the cab in cockpit-tail.js.
// The skin of the cab is one body, a function that knows its distance from any point (cabin()); the panels are cut out of it, so they fit by themselves.
import * as THREE from 'three';
import { RAKE, SIDE_SKIN, SIDE_WINDOW, REAR_WINDOW, SIDE_GLASS_Z, CAB, DOOR, sideGlassX, windshieldPoint, table } from '../core/dims.js';
import { HOOD_GAP, ROOF_PROFILE, ROOF_CROWN, CAB_BACK, ARCH_FRONT, gapX } from '../core/body-lines.js';
import { Builder, grid, facing, fillet, roundRect, plate, roundBox, lathe, tube, at, lerp, clamp, ss, warp } from './cockpit-geo.js';
import { fit, even, inside, near, roundCut, leave, gradient, skin, lines } from './cockpit-skin.js';
import { buildHood } from './cockpit-hood.js';
import { buildFace } from './cockpit-face.js';
import { createShellMaterials } from './cockpit-shell-mat.js';
import { PANES, paneGeometry } from './glass-geometry.js';
import { PAL } from './cockpit-palette.js';

// ---------------------------------------------------------------- lines of the body
const NECK = 1.163, GAP = 0.0025, HEM = 0.002, EDGE = GAP + HEM; // height of the belt in the measured section; half a shut line; the rolled edge
/** The belt: the thin step under the windows, which falls with the hood toward the lamps [z, y] */
const belt = fit([[-2.15, 1.056], [-2.02, 1.080], [-1.69, 1.110], [-1.34, 1.128], [-1.05, 1.136], [-0.895, 1.139], [-0.3, 1.150], [0.168, 1.157], [0.37, 1.161]], 4);
const low = fit(SIDE_SKIN.filter(([y]) => y > 0.70 && y < 1.17), 4), high = fit(SIDE_SKIN.filter(([y]) => y > 1.16 && y < 1.71), 3);
/** How far the flank stands back from the section at the door, toward the front [z, x] */
const plan = fit([[0.30, 0], [0, -0.001], [-0.64, -0.007], [-1.0, -0.0115], [-1.3, -0.0125], [-1.7, -0.034], [-1.887, -0.050], [-2.02, -0.066], [-2.1, -0.074]], 5), planX = z => (z > 0.1 ? 0 : plan(z) - plan(0.1));
const sill = y => { const t = clamp((0.66 - y) / 0.279); return 0.802 + 0.1635 * Math.pow(1 - Math.pow(t, 2.3), 1 / 2.05); };
/** The channel along the lower flank: soft above, a crisp shoulder below */
const channel = y => (y > 0.64 && y < 0.72 ? 0.0105 * ss(0.717, 0.694, y) * ss(0.6525, 0.6605, y) : 0);
const groove = h => (h > -0.004 && h < 0.06 ? 0.0030 * ss(-0.0015, 0.0035, h) * (1 - ss(0.006, 0.055, h)) : 0);
/** Half width of the flank at height y below the belt, b = the belt there */
function flank(y, b) { const v = y > 0.80 ? 0.80 + (y - 0.80) * (NECK - 0.80) / (b - 0.80) : y, k = ss(0.655, 0.715, y); return (k < 1 ? sill(y) * (1 - k) : 0) + (k > 0 ? low(v) * k : 0) - channel(y); }
export const flankAt = (y, z) => flank(y, belt(z)) + planX(z);
const above = z => { const b = belt(z); return y => { const h = y - b, s = high(b) - low(NECK); return high(y) - s * (1 - ss(0, 0.15, h)) - groove(h); }; };
const sideX = (y, z) => { const b = belt(z), h = y - b; if (h < -0.004) return flank(y, b) + planX(z); const o = above(z)(y); if (h > 0.004) return o + planX(z); const f = flank(y, b), k = ss(-0.004, 0.004, h); return lerp(f, o, k) + planX(z); };

const roofLine = fit(ROOF_PROFILE.filter(([z]) => z < 0.24), 6), crown = (k => x => k[0] * x * x + k[1] * x ** 4)([-0.0417, -0.088]), backZ = fit(CAB_BACK.filter(([, y]) => y > 0.41 && y < 1.68).map(([z, y]) => [y, z]), 5);
/** z of the windshield's surface, carried on past its edges */
function glassZ(x, y) { let v = (y - 1.248) / 0.457, s = 0; for (let i = 0; i < 4; i++) { s = Math.min(Math.abs(x) / (0.842 - 0.152 * v), 1.2); v = (y - 1.248 + (1 - v) * 0.033 * s ** 2.6 + v * 0.029 * s * s - 0.0311 * v * (1 - v)) / 0.457; } return windshieldPoint((s + 1) / 2, v)[2]; }
/** Distance from the skin of the cab, about, in metres; negative inside. x ≥ 0 */
export function cabin(x, y, z) {
  x = Math.abs(x); const side = (x - sideX(y, z)) * 0.95, roof = y - roofLine(z) - crown(x);
  let a = z > 0.1 ? roundCut(side, z - backZ(y), 0.08) : side; a = roundCut(a, roof, z > 0.1 ? 0.042 : 0.037);
  if (z < -0.30 && y > 1.10) a = roundCut(a, (glassZ(x, y) - 0.002 - z) * 0.63 - Math.max(0, 1.238 - y), roof > -0.06 ? lerp(0.012, 0.045, ss(-0.01, -0.06, roof)) : 0.045); // the pillar widens to a foot where it meets the fender
  return a;
}
const outward = gradient(cabin);

/** Points on the cab. a: z along the side; behind 0.25 it runs round the corner and on across the back. v: height; above 1.64 it goes over the edge of the roof */
const A0 = 0.25, V0 = 1.64, R = 0.10;
function cabSide(a, v) {
  const y = Math.min(v, V0), tilt = Math.max(0, v - V0) / R, t = clamp((a - A0) / 0.12, 0, 1) * Math.PI / 2, over = Math.max(0, a - A0 - 0.12), x = (y > 0.72 ? sideX(y, Math.min(a, A0)) : 0.90 - Math.max(0, 0.5 - y) * 0.9) - R;
  const h = Math.cos(tilt); return leave(cabin, [x - over, y, Math.min(a, A0)], [Math.cos(t) * h, Math.sin(tilt), Math.sin(t) * h]);
}
/** The roof and the back below it. s: z, then over the rear edge and down */
function cabTop(x, s) { const Z = 0.23, t = clamp((s - Z) / 0.10, 0, Math.PI / 2), d = Math.max(0, s - Z - 0.10 * Math.PI / 2); return leave(cabin, [x, 1.68 - d, Math.min(s, Z)], [0, Math.cos(t), Math.sin(t)]); }

// ---------------------------------------------------------------- cuts
const doorFront = fit([[0.42, -0.925], [0.66, -0.968], [0.90, -0.999], [1.03, -0.991], [1.15, -0.970], [1.215, -0.950]], 3), doorRear = y => (y < 1.17 ? DOOR.rearZ : lerp(DOOR.rearZ, 0.205, ss(1.10, 1.80, y) * 1.15));
/** The ditch between door and roof [z, y] and where it runs across the roof's edge [z, x] */
const DITCH = even([[-0.487, 1.674], [-0.470, 1.681], [-0.395, 1.715], [-0.314, 1.731], [-0.172, 1.741], [0.092, 1.747], [0.24, 1.748]], 0.02, 2), ditchX = table(DITCH.map(([z, y]) => { let lo = 1.55, hi = 1.95; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (cabSide(z, m)[1] < y) lo = m; else hi = m; } return [z, cabSide(z, lo)[0]]; }));
const glassEdge = y => 0.842 - 0.152 * (y - 1.215) / 0.461, TRIM = 0.009; // the black strip round the windshield covers so much of the paint's edge
const atGlass = (p, d) => (p[1] > 1.18 && p[2] < glassZ(p[0], p[1]) + 0.04 ? p[0] - glassEdge(p[1]) - d : 1);
const WINDOW = even(fillet(SIDE_WINDOW.map(([z, y], i) => [z, y, [0, 13].includes(i) ? 0.012 : 0.05]), { seg: 4 }), 0.02, 1, true), inWindow = inside(WINDOW);
const W = REAR_WINDOW, rearHole = g => fillet([[-W.half0 - g, W.y0 - g, W.r], [W.half0 + g, W.y0 - g, W.r], [W.half1 + g, W.y1 + g, W.r], [-W.half1 - g, W.y1 + g, W.r]], { seg: 6 }), inRear = inside(rearHole(0));
export const ARCH = even([...ARCH_FRONT.slice(0, -1), [-1.066, 0.380]], 0.012, 5), archDist = near(ARCH), inArch = inside([...ARCH, [-1.066, 0.2], [-1.991, 0.2]]);
const HANDLE = { z: 0.140, y: 1.002, w: 0.174, h: 0.080 }, inHandle = inside(roundRect(HANDLE.w - 0.005, HANDLE.h - 0.005, 0.013, HANDLE.z, HANDLE.y));

const doorCut = p => Math.min(p[2] - doorFront(p[1]) - EDGE, doorRear(p[1]) - EDGE - p[2], p[1] - DOOR.bottomY - EDGE, p[1] > 1.62 ? p[0] - ditchX(p[2]) - EDGE : 1, atGlass(p, TRIM), -inWindow(p[2], p[1]) - 0.005, p[1] < 1.1 ? -inHandle(p[2], p[1]) - 0.001 : 1);
const SEAM = 0.655;                                        // the corner of the cab is a panel of its own; its seam runs over the roof's edge to the rear window
const cornerCut = p => Math.min(p[2] - doorRear(p[1]) - EDGE, p[1] - CAB.rockerY - HEM, p[1] > 1.45 ? p[0] - SEAM - 0.003 : 1, p[2] > 0.28 ? -inRear(p[0], p[1]) - 0.002 : 1);
const roofCut = p => { const x = Math.abs(p[0]), h = windshieldPoint(clamp(x / 1.38 + 0.5), 1); return Math.min(p[2] < 0.205 ? ditchX(p[2]) - EDGE - x : SEAM - 0.003 - x, p[1] > 1.69 ? 1 : -inRear(p[0], p[1]) - 0.002, p[2] < -0.3 ? p[2] - h[2] - 0.010 : 1); };

export function buildCabShell(X) {
  const rows = [lines(CAB.rockerY - 0.004, 0.64, 0.022, 0.392, 0.400, 0.412, 0.430), lines(0.6455, 0.72, 0.03, 0.651, 0.653, 0.655, 0.658, 0.661, 0.666, 0.694, 0.699, 0.704, 0.709, 0.714), lines(0.735, 1.08, 0.045), lines(1.10, 1.21, 0.012, Array.from({ length: 24 }, (_, i) => 1.128 + i * 0.0016)), lines(1.225, V0, 0.03), lines(V0 + 0.008, V0 + 0.135, 0.008)].flat();
  X.both(skin(cabSide, lines(-1.02, 0.262, 0.024, [0.049, 0.053, 0.060, 0.217, 0.222, 0.227, 0.231, 0.235, 0.239]), rows.filter(y => y > 0.40), { cut: doorCut, normal: outward }), PAL.paint);
  X.both(skin(cabSide, [...lines(0.19, 0.255, 0.012), ...lines(0.262, 0.37, 0.012), ...lines(0.38, 0.72, 0.05)], rows, { cut: cornerCut, normal: outward }), PAL.paint);
  X.add(skin(cabTop, lines(-0.74, 0.74, 0.037, [-0.68, -0.665, -0.645, 0.645, 0.665, 0.68]), [...lines(-0.60, 0.22, 0.03), ...lines(0.23, 0.387, 0.012), ...lines(0.40, 0.52, 0.02)], { cut: roofCut, normal: outward, depth: 0.010 }), PAL.paintTop);
  X.add(skin(cabTop, lines(-0.66, 0.66, 0.06), [...lines(0.66, 0.80, 0.02), ...lines(0.82, 1.67, 0.06)], { cut: p => Math.min(p[1] - CAB.rockerY - HEM, -inRear(p[0], p[1]) - 0.002), normal: outward }), PAL.paint);
  // black behind every shut line, so that no light shows through
  X.both(skin(cabSide, lines(-1.02, 0.36, 0.045), lines(0.42, 1.73, 0.045), { cut: p => Math.min(-inWindow(p[2], p[1]) + 0.004, atGlass(p, 0.002), p[2] - doorFront(p[1]) + 0.010, p[2] > 0.28 ? -inRear(p[0], p[1]) : 1), normal: outward, back: 0.013, depth: 0 }), PAL.gap);
  const under = L => X.both(facing(grid(L.length - 1, 2, (u, v, i, j) => { const p = L[i], a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], n = outward(p), t = [0, 1, 2].map(k => b[k] - a[k]), c = [t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]], l = Math.hypot(...c) || 1; return p.map((q, k) => q - n[k] * 0.009 + c[k] / l * (j - 1) * 0.017); }), [0.9, 2.6, 0]), PAL.gap);
  under(DITCH.map(([z, y]) => [ditchX(z), y, z])); under(lines(0.17, 0.44, 0.015).map(s => cabTop(SEAM, s)));
  // rubber round the rear window and the strip round the windshield
  X.add(warp(plate(rearHole(0.004), [rearHole(-0.022)], { depth: 0.012, bevel: 0.004, seg: 3, max: 0.05 }), (x, y, z) => [x, y, backZ(y) + 0.005 + z]), PAL.seal);
  X.add(facing(grid(40, 5, (u, v, i, j) => { const p = windshieldPoint(lerp(0.006, 0.994, u), 1 - [0.022, 0.020, 0.012, 0.004, 0, 0][j]); return [p[0], p[1] + [0, 0.003, 0.0045, 0.011, 0.015, 0.012][j], p[2] + [0, -0.001, 0, 0.007, 0.014, 0.022][j]]; }), [0, 9, -6]), PAL.seal);
  X.both(facing(grid(5, 30, (u, v, i) => { const y0 = lerp(-0.02, 1.018, v), e = [-0.013, -0.012, -0.004, 0.006, 0.0105, 0.011][i], h = [0, 0.003, 0.0045, 0.004, 0.002, -0.006][i], p = windshieldPoint(1, y0); return [p[0] + e, p[1] + h * 0.5, p[2] + e * 0.55 - h * 0.95]; }), [6, 5, -5]), PAL.seal);
  X.add(facing(grid(48, 4, (u, v, i, j) => { const p = windshieldPoint(u, [0.016, 0.010, -0.004, -0.030, -0.060][j]); return [p[0], p[1] + [0, 0.004, 0.005, 0.002, -0.010][j], p[2] - [0, 0.003, 0.004, 0.002, 0][j]]; }), [0, 9, -6]), PAL.seal);
  // black plate in the front corner of the window, on which the mirror stands
  const tri = [[-0.890, 1.148, 0.008], [-0.830, 1.240, 0.03], [-0.768, 1.312, 0.004], [-0.764, 1.150, 0.004]].map(([z, y, r]) => [-z, y, r]);
  X.both(warp(plate(fillet(tri, { seg: 4 }), [], { depth: 0.024, bevel: 0.005, seg: 3, max: 0.03 }), (a, y, d) => [sideX(y, -a) + 0.003 + d, y, -a]), PAL.mirrorShell);
  handle(X); sills(X);
}

/** Door handle: a black frame, the flap in its upper half, the finger hollow under it and the lock at its rear end */
function handle(X) {
  const { z, y, w, h } = HANDLE, M = at(sideX(y, z) - 0.001, y, z, -Math.atan2(sideX(y - 0.03, z) - sideX(y + 0.03, z), 0.06), Math.PI / 2, 0), put = (g, m, T) => X.both(g, m, T ? M.clone().multiply(T) : M), H = roundRect(w, h, 0.013, 0, 0, 5, 0.02), I = roundRect(w - 0.018, h - 0.018, 0.009, 0, 0, 5, 0.02);
  put(plate(H, [I], { depth: 0.012, bevel: 0.0035, seg: 3, max: 0.03 }), PAL.handle, at(0, 0, 0.0035));
  put(facing(grid(28, 12, (u, v) => { const a = lerp(-w / 2 + 0.002, w / 2 - 0.002, u), b = lerp(-h / 2 + 0.002, h / 2 - 0.002, v), e = Math.min(1, Math.min(u, 1 - u) * 9), f = Math.min(1, Math.min(v * 3.2, (1 - v) * 9)); return [a, b, -0.001 - 0.025 * Math.sqrt(e * (2 - e)) * Math.sqrt(f * (2 - f))]; }), [0, 0, 1]), PAL.handle);
  put(roundBox(w - 0.022, 0.034, 0.010, 0.004, { n: [6, 3, 1], deform: p => [p[0], p[1], p[2] - (p[1] + 0.017) * 0.10 + 0.0015] }), PAL.handle, at(0, 0.0125, 0.0005));
  put(roundBox(0.030, 0.026, 0.022, 0.003, { n: 1 }), PAL.handle, at(-w / 2 + 0.026, -h / 2 + 0.024, -0.010));
  put(lathe([[0, -0.002], [0.0085, -0.002], [0.0085, 0.001], [0.0072, 0.0018], [0.0062, 0.0005], [0, 0.0005]], 20), PAL.steel, at(-w / 2 + 0.026, -h / 2 + 0.024, 0.002)); put(roundBox(0.0012, 0.0075, 0.001, 0.0004, { n: 1 }), PAL.gap, at(-w / 2 + 0.026, -h / 2 + 0.024, 0.0026));
}

/** Rocker and what shows below it: the inner sill, the floor from below and the frame rails */
function sills(X) {
  X.both(facing(grid(1, 3, (u, v, i, j) => [[0.826, 0.79, 0.74, 0.70][j], [0.389, 0.384, 0.400, 0.440][j], lerp(-1.062, 0.352, u)]), [0.8, -5, 0]), PAL.under);
  X.add(facing(grid(1, 1, (u, v) => [lerp(-0.71, 0.71, u), 0.440, lerp(-1.10, 0.36, v)]), [0, -5, 0]), PAL.under);
  X.both(roundBox(0.070, 0.150, 2.62, 0.010, { n: 1, seg: 2, deform: p => [p[0], p[1], p[2]] }), PAL.under, at(0.405, 0.400, -0.925)); // frame rail
  X.add(roundBox(0.74, 0.07, 0.10, 0.01, { n: 1, seg: 2 }), PAL.under, at(0, 0.36, -0.35)); X.add(roundBox(0.34, 0.24, 0.80, 0.08, { n: 1, seg: 2 }), PAL.under, at(0, 0.40, -0.95)); // crossmember, gearbox
}

// ---------------------------------------------------------------- fender
const FRONT = -2.112, NOSE = -2.10;                        // front edge beside the lamps; from here the top turns round the corner
const gapS = fit([...HOOD_GAP.map(([z, y]) => [Math.sqrt(z + 2.2005), y])], 6), gapTop = z => gapS(Math.sqrt(Math.max(z + 2.2005, 0)));
/** The arch stands out in a soft band that fades down both legs */
const flare = (y, z) => { if (z < -2.08 || z > -0.98 || y < 0.40) return 0; const d = archDist(z, y); return d > 0.10 ? 0 : 0.0115 * ss(0.095, 0.020, d) * ss(0.42, 0.74, y); };
/** v: height below the belt, as in the section of the door; from the belt (1.163) one unit up to the gap beside the hood. a: z, and round the front corner */
function fenderSkin(a, v) {
  const t = a < NOSE ? (NOSE - a) / 0.10 * Math.PI / 2 : 0, z = a < NOSE ? NOSE - 0.1005 * Math.sin(t) : a, k = Math.cos(t), b = Math.min(belt(Math.max(z, -2.16)), gapTop(z) - 0.006), gx = gapX(z) + 0.0025, wide = x => 0.803 + (x - 0.803) * k;
  if (v > NECK) {
    const q = 1 - (v - NECK), p = 1 - q, G = [gx, gapTop(z)], B = [wide(flank(b, b) + planX(z)), b], w = B[0] - G[0], h = G[1] - b, c = [G, [G[0] + w * 0.5, G[1] - w * 0.075], [B[0] - 0.18 * h, b + h * 0.55], B], f = [p * p * p, 3 * p * p * q, 3 * p * q * q, q * q * q]; // p = 1 at the gap
    const s = i => c[0][i] * f[0] + c[1][i] * f[1] + c[2][i] * f[2] + c[3][i] * f[3]; return [s(0) - 0.0018 * ss(0.0, 0.05, p) * (1 - ss(0.06, 0.4, p)) * k, s(1), z];
  }
  const y = v > 0.80 ? 0.80 + (v - 0.80) * (b - 0.80) / (NECK - 0.80) : v; return [wide(flank(y, b) + planX(z) + flare(y, z)), y, z];
}
const fenderCut = p => Math.min(doorFront(p[1]) - EDGE - p[2], -inArch(p[2], p[1]) - 0.003, p[1] - (p[2] < -1.5 ? 0.462 : CAB.rockerY), Math.max(p[2] - FRONT - 0.002, p[1] - 1.0105));

export function buildFender(X) {
  const us = [...Array.from({ length: 13 }, (_, i) => NOSE - 0.0995 + i * 0.0083), ...lines(-2.09, -1.95, 0.014), ...lines(-1.93, -1.20, 0.03), ...lines(-1.185, -0.93, 0.014)];
  const vs = [...lines(CAB.rockerY - 0.01, 0.64, 0.022, 0.39, 0.40, 0.415), ...lines(0.6455, 0.72, 0.03, 0.651, 0.653, 0.655, 0.658, 0.661, 0.666, 0.694, 0.699, 0.704, 0.709, 0.714), ...lines(0.735, 0.99, 0.017), ...lines(1.01, 1.155, 0.025), 1.163, ...[0.02, 0.05, 0.09, 0.15, 0.23, 0.32, 0.42, 0.53, 0.64, 0.75, 0.85, 0.93, 0.985, 1].map(q => NECK + q)];
  const f = skin(fenderSkin, us, vs, { cut: fenderCut, out: [4, 2, -1.6], hem: 0.003, depth: 0.020 }); X.both(f, PAL.paint);
  // the edge along the hood rolls down into the gap
  X.both(facing(grid(us.length - 1, 4, (u, w, i, j) => { const a = Math.max(us[i], NOSE - 0.0995), p = fenderSkin(a, NECK + 1), q = j / 3 * Math.PI / 2; return j < 4 ? [p[0] - 0.003 * Math.sin(q), p[1] - 0.003 * (1 - Math.cos(q)), p[2]] : [p[0] - 0.003, p[1] - 0.022, p[2]]; }), [0, 3, -1.6]), PAL.paint);
  X.both(facing(grid(24, 1, (u, w) => { const z = lerp(-2.195, -1.0, u); return [gapX(z) - 0.022, lerp(0.92, gapTop(z) - 0.014, w), z]; }), [0, 1, -1.6]), PAL.gap); // inner side, seen between hood and grille
  X.add(facing(grid(1, 1, (u, w) => [lerp(-0.80, 0.80, u), lerp(0.44, 1.19, w), -1.16]), [0, 1, -3]), PAL.gap); // firewall
  // the well: a dark liner over the wheel, its inner wall, and the panel that closes the space ahead of the door
  const L = ARCH.map(([z, y], i) => { const a = ARCH[Math.max(0, i - 1)], b = ARCH[Math.min(ARCH.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [z - (b[1] - a[1]) / l * 0.018, y + (b[0] - a[0]) / l * 0.018]; });
  X.both(facing(grid(L.length - 1, 6, (u, w, i, j) => { const [z, y] = L[i], x = lerp(fenderSkin(clamp(z, -2.09, -0.95), clamp(y, 0.39, 1.0))[0] - 0.014, 0.50, w), k = Math.sin(w * Math.PI) * 0.03; return [x, y + k, z]; }), [0.7, 0.5, -1.55]), PAL.well);
  X.both(facing(grid(1, 1, (u, w) => [0.50, lerp(0.30, 0.93, w), lerp(-2.03, -1.05, u)]), [0.9, 0.6, -1.55]), PAL.well);
  X.both(facing(grid(1, 6, (u, w) => { const y = lerp(0.47, 0.99, w); return [lerp(0.50, fenderSkin(-2.02, y)[0] - 0.012, u), y, -2.020]; }), [0.7, 0.6, -3]), PAL.gap);
}

/** Low on the front of the door: a small bowtie and "1500" in thin pale lines, on black that shows as an edge all round. It reads from the left on both sides of the truck */
function badge(X) {
  const h = 0.0285, box = (a, b, c, d, r = 0.0008) => fillet([[a, b, r], [c, b, r], [c, d, r], [a, d, r]], { seg: 2 }), ring = x => [box(x - 0.025, -h / 2, x + 0.025, h / 2, 0.006), [box(x - 0.0200, -h / 2 + 0.0048, x + 0.0200, h / 2 - 0.0048, 0.0025)]], L = 0.0046;
  const five = x => fillet([[x - 0.024, -h / 2, 0.0008], [x + 0.024, -h / 2, 0.006], [x + 0.024, 0.0030, 0.006], [x - 0.0190, 0.0030, 0.0008], [x - 0.0190, h / 2 - L, 0.0008], [x + 0.023, h / 2 - L, 0.0008], [x + 0.023, h / 2, 0.0008], [x - 0.024, h / 2, 0.004], [x - 0.024, 0.0030 - L, 0.004], [x + 0.0190, 0.0030 - L, 0.002], [x + 0.0190, -h / 2 + L, 0.002], [x - 0.024, -h / 2 + L, 0.0008]], { seg: 2 });
  const tie = g => bowtie(0.066, 0.0285).map(([x, y]) => [x + Math.sign(x) * g, y + Math.sign(y) * g]), flat = (o, holes, d, b = 0.0006) => plate(o, holes, { depth: d, bevel: b, seg: 1, max: 0.05 });
  for (const s of [-1, 1]) {
    const z = -0.715, y = 0.6735, tilt = Math.atan2(sideX(0.664, z) - sideX(0.684, z), 0.02), put = (g, m, x, d) => X.add(g, m, at(s * (sideX(0.676, z) + 0.0010), y, z, 0, s * Math.PI / 2, 0).multiply(at(x, 0, d, -tilt * 0.5)));
    put(flat(box(-0.0535, -h / 2 - 0.003, 0.1265, h / 2 + 0.003, 0.004), [], 0.003), PAL.badge, 0, 0.0008); put(flat(tie(0.003), [], 0.003), PAL.badge, -0.089, 0.0008);
    for (const [o, holes] of [[box(-0.0490, -h / 2, -0.0440, h / 2), []], [five(-0.013), []], ring(0.042), ring(0.098)]) put(flat(o, holes, 0.0015), PAL.badgeLine, 0, 0.0020);
    put(flat(tie(0), [], 0.0015), PAL.emblem, -0.089, 0.0022);
  }
}
/** The outline of the emblem, w wide and h high */
export const bowtie = (w, h) => [[-0.5, -0.19], [-0.19, -0.19], [-0.19, -0.5], [0.17, -0.5], [0.17, -0.19], [0.40, -0.19], [0.5, 0.21], [0.19, 0.21], [0.19, 0.5], [-0.17, 0.5], [-0.17, 0.21], [-0.40, 0.21]].map(([x, y]) => [x * w, y * h]);

/** Seals and covers inside the cab were made to be seen from the seat; where one comes through the skin it is pushed back under it */
function tuck(g) {
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = [p.getX(i), p.getY(i), p.getZ(i)]; if (Math.abs(v[0]) < 0.6 || v[1] < 0.45 || v[2] < -1.02 || v[2] > 0.44) continue; const d = cabin(...v) + (v[2] < -0.92 ? 0.018 : 0.006); if (d > 0 && d < 0.035) { const n = outward(v); p.setXYZ(i, v[0] - n[0] * d, v[1] - n[1] * d, v[2] - n[2] * d); } }
  p.needsUpdate = true;
}

/** Everything in front of z .385. Returns a group in truck space; dress(o) gives other parts of the truck the same light. */
export function createShell(ctx) {
  const M = createShellMaterials(ctx), group = new THREE.Group(), body = new Builder(), painted = new Builder(), lamps = [];
  const hood = new Builder(); buildHood(hood); hood.parts = hood.parts.filter(p => p[1] === PAL.paintTop); // the hood itself is the one the driver sees
  const all = new Builder(); buildCabShell(all); buildFender(all); badge(all); buildFace(all, lamps); for (const [g] of hood.parts) { const b = g.clone().translate(0, -0.006, 0), n = b.attributes.normal, i = b.index.array; for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]]; for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k)); all.add(b, PAL.gap); } // its underside, or one could look through between lip and grille
  all.parts.push(...hood.parts);
  for (const p of all.parts) (p[1] === PAL.paint || p[1] === PAL.paintTop ? painted : body).parts.push(p);
  for (const [b, m] of [[painted, M.paint], [body, M.body]]) { const o = new THREE.Mesh(b.build(), m); o.frustumCulled = false; group.add(o); }
  for (const [g, name] of lamps) { const o = new THREE.Mesh(g, M[name]); o.frustumCulled = false; group.add(o); }
  for (const p of [{ point: windshieldPoint }, ...PANES]) { const o = new THREE.Mesh(paneGeometry(p.point, 24, 14, p.span), M.glass); o.frustumCulled = false; o.renderOrder = 22; group.add(o); } // what the glass mirrors on its outer side
  const road = new THREE.Mesh(facing(grid(1, 1, (u, v) => [lerp(-1.9, 1.9, u), 0.004, lerp(-3.4, 4.1, v)]), [0, 9, 0]), M.ground); road.rotation.x = RAKE; road.frustumCulled = false; road.renderOrder = -30; group.add(road);
  return { group, tuck, dress: M.dress, update: M.update };
}
