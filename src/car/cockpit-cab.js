// The greenhouse from inside: pillar covers and seals round the side windows, headliner, header, visors, rear panel, interior mirror housing.
import { MIRROR, REAR_WINDOW, SIDE_GLASS_Z, SIDE_WINDOW, sideGlassX, sideSkinX, windshieldPoint } from '../core/dims.js';
import { cabBackZ } from '../core/body-lines.js';
import { grid, facing, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, circle, warp, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { MIRRORS } from './cockpit-mirror.js';

const both = (B, g, m) => { B.add(g, m); B.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1])); };
/** Height on the windshield, 0..1, of a level y at its side edge */
const edgeV = y => (y - 1.215) / 0.461;
/** Inner face of the panel behind the seat */
export const rearZ = y => cabBackZ(y) - 0.030;
const HEAD_X = 0.665, HEADER_Z = 0.172;
const headFront = x => { const p = windshieldPoint(clamp(x / 1.38 + 0.5), 1); return [p[0], p[1] - 0.004, p[2] + 0.006]; };
/** Headliner: straight from the top of the glass up to 1.752 over the seat, crowned across */
export function linerY(x, z) {
  const f = headFront(x), t = clamp((z - f[2]) / 0.50), k = t - 0.10 * ss(0.5, 1, t) * (1 - t) * 2; return lerp(f[1], 1.752 - 0.042 * Math.pow(Math.min(1.1, Math.abs(x) / HEAD_X), 3), k);
}

export function buildCab(B) {
  sides(B); seals(B); ceiling(B); visors(B); rearPanel(B); interiorMirror(B);
}

/** One smooth cover per side, all round the window except the sill: along the windshield, over the window, down the back pillar to the rear panel. */
function sides(B) {
  // [window edge z, y] → [outer edge x, y, z]
  const front = y => { const p = windshieldPoint(1, edgeV(y)); return [p[0] - 0.001, p[1], p[2] + 0.002]; }, top = (z, x = HEAD_X) => [x + 0.004, linerY(x, z) + 0.024, z], back = y => [sideSkinX(y) - 0.068, y, rearZ(y) + 0.012];
  const outer = (z, y) => (z < -0.42 ? front(y) : z < -0.39 ? front(1.690) : z < -0.25 ? top(-0.43, 0.683) : z < 0.10 ? top(z) : y > 1.60 ? [HEAD_X + 0.02, 1.725, 0.300] : back(y));
  const path = [[-0.945, 1.080], ...SIDE_WINDOW, [0.168, 1.080]].map(([z, y]) => ({ e: [z, y], o: outer(z, y) })), n = path.length, N = 64, M = 10;
  const len = [0]; for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(path[i].e[0] - path[i - 1].e[0], path[i].e[1] - path[i - 1].e[1]));
  both(B, facing(grid(N, M, (u, q) => {
    const d = u * len[n - 1]; let i = 1; while (i < n - 1 && len[i] < d) i++; const t = (d - len[i - 1]) / (len[i] - len[i - 1]), a = path[i - 1], b = path[i], z = lerp(a.e[0], b.e[0], t), y = lerp(a.e[1], b.e[1], t), o = a.o.map((c, k) => lerp(c, b.o[k], t));
    const x0 = sideGlassX(Math.max(y, 1.144)) - 0.013, h = 0.016 * Math.sin(Math.PI * q) * (z < 0.1 ? 1 : 1.6), run = Math.hypot(o[0] - x0, o[1] - y, o[2] - z) || 1, back = z > 0.1 && y < 1.66; // the hollow between the two edges is filled by a soft bulge toward the cabin
    return [lerp(x0, o[0], q) - h * (back ? 0.9 : Math.min(1, run / 0.08) * 0.96), lerp(y, o[1], q) - (z > -0.35 && z < 0.1 ? h : 0), lerp(z, o[2], back ? Math.sin(q * Math.PI / 2) * 0.4 + q * 0.6 : q) + (z < -0.35 ? h * 0.26 : back ? -h * 0.4 : 0)];
  }), [0, 1.3, -0.1]), PAL.trim);
  // lower part of the back pillar, beside the seat
  both(B, facing(grid(8, 10, (u, v) => { const y = lerp(0.47, 1.10, v); return [lerp(0.842, 0.800, ss(0, 1, u)), y, lerp(0.166, 0.345, u)]; }), [0, 0.8, -0.3]), PAL.trim);
  // dark shell behind doors, pillars and kick panels, so no daylight shows through joints
  both(B, facing(grid(16, 6, (u, v) => { const y = lerp(0.44, 1.150, v); return [Math.min(0.872, sideSkinX(y) - 0.04), y, lerp(-1.13, 0.36, u)]; }), [0, 0.8, -0.2]), PAL.gap);
}

function seals(B) {
  // black channel round the pane. The line of SIDE_WINDOW is its outer edge
  const W = fillet(SIDE_WINDOW.map(([z, y], i) => [z, y, [0, 13].includes(i) ? 0.012 : 0.03]), { seg: 3, step: 0.04 }), n = W.length;
  const sec = fillet([[-0.016, 0.004], [0.003, 0.004], [0.003, -0.019, 0.005], [-0.016, -0.015, 0.004]], { seg: 3 }); // [away from the pane, out of the cabin]
  const rings = W.map(([z, y], i) => { const a = W[(i + n - 1) % n], b = W[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), mz = -(b[1] - a[1]) / l, my = (b[0] - a[0]) / l; return sec.map(([o, c]) => { const Y = y + my * o; return [sideGlassX(Y) + c, Y, z + mz * o]; }); });
  both(B, outward(grid(sec.length, n, (u, v, i, j) => rings[j][i], { closeU: true, closeV: true })), PAL.seal);
  // the foot of the door mirror: a black plate in the front corner, and the bar the pane runs in
  const tri = [[-0.895, 1.144], [-0.830, 1.245], [SIDE_GLASS_Z, 1.307], [SIDE_GLASS_Z, 1.145]];
  both(B, facing(warp(plate(tri.map(([z, y]) => [z, y]), [], { depth: 0.004, bevel: 0.001, seg: 1, max: 0.04 }), (z, y, d) => [sideGlassX(y) - 0.010 - d, y, z]), [0, 1.3, 0]), PAL.seal);
  both(B, loft([1.140, 1.18, 1.24, 1.314].map(y => fillet([[SIDE_GLASS_Z - 0.004, 0.004], [SIDE_GLASS_Z + 0.016, 0.004], [SIDE_GLASS_Z + 0.016, -0.014, 0.004], [SIDE_GLASS_Z - 0.004, -0.016, 0.004]], { seg: 2 }).map(([z, c]) => [sideGlassX(y) + c, y, z]))), PAL.seal);
  // round the windshield: along the foot, where the pad does not reach the glass
  B.add(facing(grid(40, 3, (u, w, i, j) => { const p = windshieldPoint(lerp(0.004, 0.996, u), 0), a = [0, 0.003, 0.011, 0.013][j], up = j === 1 || j === 2 ? 1 : 0; return [p[0], p[1] + a * 0.63 - 0.003 * up, p[2] + a * 0.78 + 0.004 * up]; }), [0, 1.4, 1]), PAL.seal);
}

function ceiling(B) {
  B.add(facing(grid(32, 20, (u, v) => { const k = u * 2 - 1, f = headFront(k * 0.69), z = lerp(f[2], HEADER_Z + 0.004, v), x = lerp(f[0], k * HEAD_X, Math.min(1, v * 4)); return [x, linerY(x, z), z]; }), [0, 0, 0]), PAL.headliner);
  // rear header: one smooth panel from the headliner round to the head of the window
  const prof = fillet([[HEADER_Z, 1.7505], [0.235, 1.745, 0.06], [0.290, 1.712, 0.05], [REAR_WINDOW.z1 - 0.020, REAR_WINDOW.y1 + 0.006]], { closed: false, seg: 6, step: 0.02 });
  B.add(facing(grid(28, prof.length - 1, (u, v, i, j) => { const x = lerp(-0.695, 0.695, u), a = Math.abs(x), [z, y] = prof[j]; return [x, y - (0.042 * Math.pow(a / HEAD_X, 3)) * (1 - 0.75 * j / (prof.length - 1)) - (j ? 0 : 0.0005), z]; }), [0, 1.2, -0.2]), PAL.trim);
  B.add(plate(roundRect(0.142, 0.057, 0.016), [], { depth: 0.012, bevel: 0.004, max: 0.03 }), PAL.trim, at(0, 1.733, 0.238, Math.PI / 2 + 0.28));                                    // dome lamp
  B.add(plate(roundRect(0.126, 0.041, 0.010), [], { depth: 0.006, bevel: 0.003, max: 0.03 }), { c: [0.55, 0.52, 0.43], r: 0.25, l: 4, s: 0, d: 0 }, at(0, 1.7300, 0.2371, Math.PI / 2 + 0.28));
  for (const s of [-1, 1]) B.add(tube([[s * 0.37, 1.722, 0.262], [s * 0.37, 1.712, 0.238], [s * 0.37, 1.700, 0.236], [s * 0.37, 1.693, 0.246]], 0.005, { n: 10, m: 8 }), PAL.trim); // coat hooks
}

function visors(B) {
  for (const s of [-1, 1]) {
    const o = fillet([[-0.205, -0.085, 0.03], [0.140, -0.085, 0.03], [0.205, -0.030, 0.03], [0.205, 0.085, 0.03], [-0.205, 0.085, 0.03]], { step: 0.04 }); // outer front corner cut along the pillar
    B.add(plate(o, [], { depth: 0.018, bevel: 0.008, seg: 4, max: 0.05, back: true, bulge: (x, y) => 0.002 * Math.cos(y * 18) }), PAL.visor, at(s * 0.360, 1.690, -0.390, Math.PI / 2 - 0.115, 0, 0, [s, 1, 1]));
    B.add(tube([[s * 0.600, 1.700, -0.420], [s * 0.560, 1.697, -0.462], [s * 0.50, 1.692, -0.466]], 0.0045, { n: 12, m: 8 }), PAL.trim);
  }
  // grab handle on the passenger's pillar only
  const hp = [0.30, 0.34, 0.42, 0.62, 0.70, 0.74].map((v, i) => { const w = windshieldPoint(1, v), off = [0.010, 0.040, 0.052, 0.052, 0.040, 0.010][i]; return [w[0] - off, w[1], w[2] + 0.055]; });
  B.add(tube(hp, t => 0.011 + 0.003 * Math.sin(t * Math.PI), { n: 30, m: 12 }), PAL.trim);
}

function rearPanel(B) {
  const W = REAR_WINDOW, trap = (e, r = W.r) => fillet([[-W.half0 - e, W.y0 - e, r], [W.half0 + e, W.y0 - e, r], [W.half1 + e, W.y1 + e, r], [-W.half1 - e, W.y1 + e, r]], { seg: 6, step: 0.08 });
  const out = [[0.80, 0.46], [0.86, 0.80], [0.855, 1.163], [0.830, 1.344], [0.775, 1.52], [0.722, 1.712]];
  B.add(facing(warp(plate([...out, ...out.map(([x, y]) => [-x, y]).reverse()], [trap(0.004)], { depth: 0.020, bevel: 0.005, max: 0.11 }), (x, y, z) => [x, y, rearZ(y) - z]), [0, 1.2, -1]), PAL.trim);
  const glassZ = y => lerp(W.z0, W.z1, (y - W.y0) / (W.y1 - W.y0));
  B.add(facing(warp(plate(trap(0.008), [trap(-0.030, 0.035)], { depth: 0.012, bevel: 0.004, max: 0.09 }), (x, y, z) => [x, y, glassZ(y) - 0.013 - z]), [0, 1.45, -1]), PAL.seal);
}

/** Shell of the interior mirror, its tab, and the short arm to a button on the windshield. */
function interiorMirror(B) {
  const m = MIRRORS[2], W = MIRROR.w + 0.018, H = MIRROR.h + 0.018;
  const ring = (e, z, k = 1) => roundRect((W - 2 * e) * k, (H - 2 * e) * k, Math.max(0.004, 0.034 - e) * k, 0, 0, 8).map(([x, y]) => [x, y, z]);
  B.add(loft([ring(0.0110, -0.001), ring(0.0100, 0.0030), ring(0.0060, 0.0050), ring(0.0016, 0.0032), ring(0, -0.002), ring(0.001, -0.016), ring(0.005, -0.028), ring(0, -0.036, 0.62), ring(0, -0.037, 0.02)]), PAL.mirrorShell, m.M);
  B.add(roundBox(0.030, 0.014, 0.006, 0.0028, { n: 2 }), PAL.mirrorShell, m.M.clone().multiply(at(0, -H / 2 - 0.004, -0.010)));
  const foot = [0, 1.622, -0.668], [x, y, z] = MIRROR.center;
  B.add(tube([[x, y, z - 0.034], [x, y + 0.012, z - 0.052], foot], 0.0075, { n: 10, m: 10 }), PAL.mirrorShell);
  B.add(roundBox(0.024, 0.040, 0.010, 0.004, { n: 2 }), PAL.mirrorShell, at(...foot, -0.89));
}
