// Bodywork seen from the driver's seat (hood, fenders, cowl, door mirrors, antenna, roof skin) and the exterior shadow body.
import * as THREE from 'three';
import { HOOD, SIDE_MIRROR, MIRROR, EYE, windshieldPoint } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, tube, lathe, loft, at, lerp, clamp, ss, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { BED } from './cockpit-mat.js';
import { sideX } from './cockpit-cab.js';

// ---------------------------------------------------------------- hood
const noseZ = x => HOOD.endZ + 0.13 * Math.pow(Math.abs(x) / HOOD.halfWidth, 2.4);
/** Hood skin height. t 0 at the cowl → 1 at the nose */
export function hoodY(x, t) {
  const a = Math.abs(x), y = lerp(HOOD.y, HOOD.noseY, 0.25 * t + 0.75 * Math.pow(t, 1.9));
  const crease = lerp(0.52, 0.40, t), bulge = 0.013 * (1 - ss(crease - 0.022, crease + 0.040, a)) * (1 - 0.25 * t);
  return y - 0.013 + bulge - 0.006 * Math.pow(a / HOOD.halfWidth, 2) - 0.026 * Math.pow(clamp((a - crease) / (HOOD.halfWidth - crease)), 1.7);
}
const fenderTop = (z) => { const t = clamp((HOOD.startZ - z) / (HOOD.startZ - HOOD.endZ), -0.2, 1.05); return lerp(HOOD.y, HOOD.noseY, 0.25 * t + 0.75 * Math.pow(Math.max(0, t), 1.9)) - 0.044; };

export function buildBody(X) {
  // hood skin: the rim rolls under on all four sides so the shut lines read as real gaps
  const nx = 96, nz = 54, us = [], vs = [];
  for (let i = 0; i <= nx; i++) us.push(i / nx); for (let j = 0; j <= nz; j++) vs.push(j / nz);
  const e = 5; // rim rows
  X.add(facing(grid(nx, nz, (u, v, i, j) => {
    const ei = Math.max(0, e - i, i - (nx - e)) / e, ej0 = Math.max(0, e - j) / e, ej1 = Math.max(0, j - (nz - e)) / e;
    const x = (clamp((i - e) / (nx - 2 * e)) * 2 - 1) * (HOOD.halfWidth - 0.010), t = clamp((j - e) / (nz - 2 * e)); let z = lerp(HOOD.startZ - 0.012, noseZ(x) + 0.05, t), y = hoodY(x, t);
    const q = s => [Math.sin(s * Math.PI / 2), 1 - Math.cos(s * Math.PI / 2)]; const [sx, dx] = q(ei), [sz, dz] = q(ej0), [sn, dn] = q(ej1);
    return [x + Math.sign(x) * 0.010 * sx, y - 0.014 * dx - 0.016 * dz - 0.075 * dn, z + 0.012 * sz - 0.050 * sn];
  }, { us, vs }), [0, 6, -1.8]), PAL.paint);
  // dark channel under the shut lines
  for (const s of [-1, 1]) X.add(facing(grid(20, 1, (u, v) => [s * lerp(0.785, 0.835, v), fenderTop(lerp(-1.05, -2.5, u)) - 0.030, lerp(-1.05, -2.5, u)]), [0, 6, -1.8]), PAL.gap);
  // fenders: crown, shoulder, flank
  const cs = fillet([[0.8055, -0.045], [0.8065, 0.0005, 0.007], [0.880, 0.004, 0.10], [0.968, -0.055, 0.05], [0.978, -0.20], [0.972, -0.42]], { closed: false, seg: 8, step: 0.03 });
  for (const s of [-1, 1]) X.add(facing(grid(44, cs.length - 1, (u, v, i, j) => { const z = lerp(-0.90, -2.475, u), k = Math.pow(clamp((-2.22 - z) / 0.28), 2.0); const [x, y] = cs[j]; return [s * (x - 0.09 * k * ss(0.80, 0.97, x)), fenderTop(z) + y - 0.085 * Math.pow(clamp((-2.28 - z) / 0.19), 2) - 0.03 * k * ss(0.8, 0.97, x), z]; }), [s * 3, 4, -1.6]), PAL.paint);
  // cowl: textured black plastic with intake slots
  X.add(facing(grid(120, 10, (u, v) => { const x = lerp(-0.80, 0.80, u), zw = windshieldPoint(u, 0)[2] - 0.004, z = lerp(-1.165, zw, v); const slot = Math.abs(x) < 0.70 && v > 0.35 && v < 0.75 ? -0.006 * (Math.sin(x * 260) > 0 ? 1 : 0) : 0; return [x, lerp(1.074, 1.094, v) - 0.012 * Math.sin(v * Math.PI) - 0.040 * Math.pow(Math.abs(x) / 0.8, 5) + slot, z]; }), [0, 5, 0]), PAL.bodyBlack);
  // washer nozzles
  for (const x of [-0.42, 0.42]) X.add(roundBox(0.022, 0.010, 0.026, 0.004, { n: 2 }), PAL.bodyBlack, at(x, hoodY(x, 0.02) + 0.004, HOOD.startZ - 0.05, 0.05));

  // ---------------------------------------------------------------- roof skin, door skins, back of the cab: what blocks the sun
  X.add(facing(grid(24, 16, (u, v) => { const x = lerp(-1, 1, u), a = Math.abs(x), zf = windshieldPoint(u, 1)[2] - 0.012; const z = lerp(zf, 0.735, v), side = Math.pow(a, 7); return [x * 0.705, lerp(1.803 + 0.012 * Math.sin(v * Math.PI), 1.700, side) - 0.03 * Math.pow(v, 8), z]; }), [0, 9, 0.2]), PAL.paint);
  for (const s of [-1, 1]) {
    X.add(facing(grid(20, 10, (u, v) => { const y = lerp(0.42, 1.062, v); return [s * (0.968 + 0.012 * Math.sin(v * 2.6)), y, lerp(-0.935, 0.76, u)]; }), [s * 5, 1, 0]), PAL.paint);
    X.add(facing(grid(10, 10, (u, v) => { const y = lerp(1.05, 1.72, v); return [s * lerp(0.97 - 0.27 * ss(0, 1, v), sideX(y) + 0.02, 0.6 * (1 - u)), y, lerp(0.47 - 0.06 * v, 0.76, u)]; }), [s * 5, 1, 0]), PAL.paint);
  }
  X.add(facing(plate(fillet([[-0.97, 0.42], [0.97, 0.42], [0.95, 1.08, 0.05], [0.70, 1.77, 0.06], [-0.70, 1.77, 0.06], [-0.95, 1.08, 0.05]], { seg: 2 }), [roundRect(1.13, 0.525, 0.06, 0, 1.445, 3)], { depth: 0.01, bevel: 0.002, seg: 1, max: 0.4 }).applyMatrix4(at(0, 0, 0.745)), [0, 1, 5]), PAL.paint);
  X.add(facing(grid(6, 6, (u, v) => [lerp(-0.97, 0.97, u), 0.42, lerp(-1.05, 0.76, v)]), [0, -5, 0]), PAL.gap);
  sideMirrors(X); buildBed(X);
}

// ---------------------------------------------------------------- mirrors
const nrm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
/** Glass poses. n is the surface normal: halfway between the driver's eye and what the mirror should show. curve: radians of convexity per metre. */
export const MIRRORS = [
  { id: 0, c: [-SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z], w: SIDE_MIRROR.w, h: SIDE_MIRROR.h, aim: [-0.085, -0.045, 1], curve: 0.18 },
  { id: 1, c: [SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z], w: SIDE_MIRROR.w, h: SIDE_MIRROR.h, aim: [0.12, -0.045, 1], curve: 0.75 },
  { id: 2, c: [...MIRROR.center], w: MIRROR.w, h: MIRROR.h, aim: [0.0, -0.018, 1], curve: 0.0 },
].map(m => {
  const e = nrm([EYE[0] - m.c[0], EYE[1] - m.c[1], EYE[2] - m.c[2]]), a = nrm(m.aim), n = nrm([e[0] + a[0], e[1] + a[1], e[2] + a[2]]);
  const Z = new THREE.Vector3(...n), Xx = new THREE.Vector3(0, 1, 0).cross(Z).normalize(), Y = new THREE.Vector3().crossVectors(Z, Xx);
  return { ...m, n, M: new THREE.Matrix4().makeBasis(Xx, Y, Z).setPosition(...m.c) };
});

function sideMirrors(X) {
  for (const m of MIRRORS.slice(0, 2)) {
    const s = Math.sign(m.c[0]), W = m.w + 0.026, H = m.h + 0.026;
    // rim by constant inset so it overlaps the glass edge, then the shell shrinks away behind it
    const N = 56, res = (w, h, r, z) => { const o = roundRect(w, h, Math.min(r, w / 2, h / 2) * 0.999, 0, 0, 7, 0.03); let L = 0; const acc = [0]; for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; L += Math.hypot(a[0] - b[0], a[1] - b[1]); acc.push(L); } const out = []; let j = 0; for (let i = 0; i < N; i++) { const q = i / N * L; while (acc[j + 1] < q) j++; const f = (q - acc[j]) / Math.max(1e-6, acc[j + 1] - acc[j]), a = o[j], b = o[(j + 1) % o.length]; out.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f), z]); } return out; };
    const rim = [[0.0150, -0.003], [0.0140, 0.003], [0.0110, 0.0075], [0.006, 0.0090], [0.002, 0.0070], [0, 0.001], [0.0004, -0.018]].map(([e, z]) => res(W - 2 * e, H - 2 * e, 0.036 - e, z));
    const shell = [[0.955, -0.046, 0.040], [0.84, -0.070, 0.046], [0.62, -0.084, 0.050], [0.30, -0.089, 0.03], [0.02, -0.090, 0.002]].map(([k, z, r]) => res(W * k, H * k, r * k, z));
    X.add(loft([...rim, ...shell]), PAL.bodyBlack, m.M);
    // two-arm bracket to the door
    const root = [s * 0.955, 1.075, m.c[2] + 0.02], q = new THREE.Vector3(-s * W * 0.36, -H * 0.36, -0.055).applyMatrix4(m.M);
    const arm = [root, [s * 0.985, 1.12, m.c[2] + 0.005], [lerp(s * 0.985, q.x, 0.6), lerp(1.13, q.y, 0.6), q.z], q.toArray()];
    X.add(tube(arm, t => lerp(0.020, 0.014, t), { n: 18, m: 12, up: [0, 0, 1] }), PAL.bodyBlack);
    X.add(outward(roundBox(0.03, 0.055, 0.085, 0.012, { n: 3, seg: 4 })), PAL.bodyBlack, at(s * 0.955, 1.062, m.c[2] + 0.02, 0, 0, s * 0.25));
  }
}
/** Interior mirror shell and its stalk to the windshield. */
export function buildInteriorMirror(B) {
  const m = MIRRORS[2], W = m.w + 0.010, H = m.h + 0.010;
  const ring = (e, z, k = 1) => roundRect((W - 2 * e) * k, (H - 2 * e) * k, Math.max(0.004, 0.024 - e) * k, 0, 0, 8).map(([x, y]) => [x, y, z]);
  B.add(loft([ring(0.0072, -0.001), ring(0.0064, 0.0022), ring(0.0040, 0.0034), ring(0.0012, 0.0024), ring(0, -0.002), ring(0.001, -0.010), ring(0.004, -0.0165), ring(0, -0.0205, 0.62), ring(0, -0.021, 0.02)]), PAL.mirrorShell, m.M);
  const w = windshieldPoint(0.5, 0.905);
  B.add(tube([[m.c[0], m.c[1] + 0.012, m.c[2] - 0.018], [0, m.c[1] + 0.035, m.c[2] - 0.010], [0, w[1], w[2] + 0.004]], 0.0065, { n: 10, m: 10 }), PAL.blackPlastic);
  B.add(roundBox(0.026, 0.040, 0.006, 0.003, { n: 2 }), PAL.blackPlastic, at(0, w[1] - 0.005, w[2] + 0.0055, 0.74));
}

/** Whip antenna on the right front fender; bends in the vertex shader (y above the base drives it). */
export const ANTENNA = [0.872, 0, -1.30];
export function buildAntenna(A) {
  const y0 = fenderTop(ANTENNA[2]) + 0.004; ANTENNA[1] = y0; const pts = []; for (let i = 0; i <= 24; i++) pts.push([0, i / 24 * 0.80 + 0.03, 0]);
  A.add(tube(pts, t => lerp(0.0022, 0.0011, t), { n: 24, m: 6, up: [0, 0, 1], smoothPath: false }), PAL.steel);
  A.add(lathe([[0, 0], [0.017, 0], [0.017, 0.004], [0.010, 0.012], [0.006, 0.030], [0.004, 0.040], [0, 0.041]], 16), PAL.bodyBlack, at(0, -0.002, 0, -Math.PI / 2));
  A.add(roundBox(0.006, 0.010, 0.006, 0.0029, { n: 1, seg: 3 }), PAL.steel, at(0, 0.835, 0));
}

// ---------------------------------------------------------------- outside: simple body for shadows, and the bed as the mirrors see it
export function buildShadowBody(S) {
  const side = fillet([[-2.62, 0.42, 0.05], [-1.94, 0.42], [-1.94, 0.62, 0.1], [-1.70, 0.76, 0.2], [-1.38, 0.76, 0.2], [-1.14, 0.62, 0.1], [-1.14, 0.38], [1.36, 0.38], [1.36, 0.62, 0.1], [1.60, 0.76, 0.2], [1.92, 0.76, 0.2], [2.16, 0.62, 0.1], [2.16, 0.46], [2.74, 0.46, 0.03], [2.74, 0.80, 0.03], [0.78, 0.80], [0.76, 1.08], [-1.10, 1.09], [-2.50, 1.00, 0.08], [-2.66, 0.80, 0.08]], { seg: 2 });
  const g = plate(side.map(([z, y]) => [-z, y]), [], { depth: 1.90, bevel: 0.06, seg: 2, max: 9, back: true }); S.add(g, PAL.paint, at(0.95, 0, 0, 0, Math.PI / 2));
  S.add(roundBox(1.36, 0.05, 1.10, 0.02, { n: 2 }), PAL.paint, at(0, 1.785, 0.19));
  for (const s of [-1, 1]) {
    S.add(tube([[s * 0.80, 1.09, -0.92], [s * 0.67, 1.77, -0.33]], 0.045, { n: 4, m: 6 }), PAL.paint);
    S.add(roundBox(0.05, 0.72, 0.28, 0.02, { n: 2, deform: p => [p[0] + s * (0.735 - p[1] * 0.17), p[1] + 1.43, p[2] + 0.60 - p[1] * 0.10] }), PAL.paint);
    S.add(roundBox(0.05, 0.22, 0.19, 0.03, { n: 1 }), PAL.paint, at(s * SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z, 0, Math.PI / 2 - 0.2));
    S.add(roundBox(0.09, 0.44, 1.93, 0.03, { n: 1 }), PAL.paint, at(s * 0.90, 1.00, 1.76));
    for (const z of [-1.55, 1.80]) S.add(lathe([[0, -0.13], [0.30, -0.13], [0.36, -0.10], [0.37, 0], [0.36, 0.10], [0.30, 0.13], [0, 0.13]], 28), PAL.rubber, at(s * 0.82, 0.37, z, 0, Math.PI / 2));
  }
  S.add(roundBox(1.80, 0.44, 0.06, 0.02, { n: 1 }), PAL.paint, at(0, 1.00, 2.70));
  S.add(roundBox(1.20, 0.10, 0.03, 0.01, { n: 1 }), PAL.paint, at(0, 1.14, 0.72)); S.add(roundBox(1.40, 0.10, 0.05, 0.02, { n: 1 }), PAL.paint, at(0, 1.74, 0.72));
}
/** Load bed. Inner faces follow BED (cockpit-mat.js), whose box shape also drives the shader's occlusion and sun shade. */
export function buildBed(D) {
  const { x: X, z0, z1, floor: F, rim: R } = BED, L = z1 - z0, zc = (z0 + z1) / 2, H = R - F, axle = 1.80;
  const wall = (n, f, face) => { const vs = [0, 0.03, 0.06, 0.34, 0.365, 0.39, 0.415, 0.62, 0.645, 0.67, 0.695, 0.90, 0.925, 0.955, 0.98, 1]; return facing(grid(n, vs.length - 1, f, { vs }), face); };
  const swage = v => 0.007 * (ss(0.34, 0.39, v) - ss(0.39, 0.415, v) + ss(0.62, 0.67, v) - ss(0.67, 0.695, v)) + 0.024 * ss(0.90, 0.98, v) - 0.020 * (1 - ss(0, 0.06, v)) * 0.5; // two pressed beads and the return under the rail
  for (const s of [-1, 1]) {
    D.add(wall(30, (u, v) => [s * (X - swage(v)), F + v * H, lerp(z0, z1, u)], [0, 1.0, zc]), PAL.bed);
    D.add(roundBox(0.060, 0.50, L + 0.08, 0.020, { n: [2, 3, 10], seg: 4 }), PAL.paint, at(s * 0.930, R - 0.252, zc + 0.02));
    // rail: painted lip, then a black cap with stake pockets
    D.add(roundBox(0.122, 0.012, L + 0.07, 0.005, { n: [1, 1, 8] }), PAL.paint, at(s * 0.899, R - 0.0065, zc + 0.02));
    D.add(roundBox(0.092, 0.012, L + 0.03, 0.0058, { n: [2, 1, 8], seg: 4 }), PAL.bodyBlack, at(s * 0.905, R + 0.0045, zc));
    for (const z of [z0 + 0.12, zc - 0.03, z1 - 0.13]) {
      D.add(plate(roundRect(0.050, 0.086, 0.008), [roundRect(0.036, 0.068, 0.005)], { depth: 0.004, bevel: 0.0015, seg: 2, max: 0.1 }), PAL.bodyBlack, at(s * 0.905, R + 0.0135, z, -Math.PI / 2));
      D.add(plate(roundRect(0.038, 0.070, 0.005), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.1 }), PAL.gap, at(s * 0.905, R + 0.0112, z, -Math.PI / 2));
    }
    // tie-down loops
    for (const z of [z0 + 0.30, z1 - 0.26]) { D.add(tube([[s * (X + 0.004), F + 0.300, z - 0.030], [s * (X - 0.030), F + 0.292, z - 0.026], [s * (X - 0.036), F + 0.290, z], [s * (X - 0.030), F + 0.292, z + 0.026], [s * (X + 0.004), F + 0.300, z + 0.030]], 0.0055, { n: 18, m: 8 }), PAL.steelDull); D.add(plate(roundRect(0.094, 0.034, 0.010), [], { depth: 0.004, bevel: 0.0015, seg: 2, max: 0.1 }), PAL.steelDull, at(s * (X - 0.001), F + 0.300, z, 0, -s * Math.PI / 2)); }
    // wheel house
    const house = [[0, 0], [0.045, 0.175, 0.06], [0.16, 0.232, 0.10], [0.60, 0.232, 0.10], [0.715, 0.175, 0.06], [0.76, 0]], arch = fillet(house, { closed: false, seg: 6, step: 0.05 }), M = arch.length - 1;
    D.add(facing(grid(M, 7, (u, v, i, j) => { const [a, b] = arch[i], k = [0, 0.80, 0.93, 0.975, 1, 1, 1, 1][j], q = [1, 1, 0.985, 0.955, 0.90, 0.6, 0.3, 0][j], mid = 0.38; return [s * (X + 0.01 - k * 0.200), F - 0.004 + b * q, axle + (a - mid) * (0.94 + 0.06 * q)]; }), [s * 0.2, 1.5, axle]), PAL.bed);
  }
  // tailgate: pressed panel with a raised frame, three recesses, latch cover and top cap
  const us = Array.from({ length: 73 }, (_, i) => i / 72), vs = Array.from({ length: 29 }, (_, i) => i / 28);
  const press = (x, v) => { let k = 0; for (const c of [-0.56, 0, 0.56]) k = Math.max(k, ss(0.255, 0.232, Math.abs(x - c)) * ss(0.40, 0.345, Math.abs(v - 0.50))); return 0.014 * k; };
  D.add(facing(grid(72, 28, (u, v) => { const x = lerp(-X, X, u); return [x, F + v * H, z1 - 0.004 + press(x, v)]; }, { us, vs }), [0, 1.1, 0]), PAL.bed);
  for (const c of [-0.56, 0, 0.56]) for (const y of [0.38, 0.62]) D.add(roundBox(0.38, 0.020, 0.012, 0.0055, { n: [6, 1, 1] }), PAL.bed, at(c, F + H * y, z1 + 0.008));
  D.add(roundBox(1.74, 0.47, 0.030, 0.012, { n: [8, 3, 1], seg: 4 }), PAL.paint, at(0, R - 0.246, z1 + 0.042));
  D.add(roundBox(1.72, 0.012, 0.060, 0.0055, { n: [6, 1, 1], seg: 4 }), PAL.bodyBlack, at(0, R - 0.012, z1 + 0.024));
  D.add(roundBox(0.170, 0.062, 0.012, 0.005, { n: 2 }), PAL.bodyBlack, at(0, F + H * 0.86, z1 - 0.006)); D.add(roundBox(0.100, 0.020, 0.010, 0.004, { n: 2 }), PAL.gap, at(0, F + H * 0.86, z1 - 0.010));
  for (const s of [-1, 1]) { D.add(roundBox(0.040, 0.060, 0.030, 0.006, { n: 1 }), PAL.steelDull, at(s * (X - 0.024), F + H * 0.84, z1 - 0.014)); D.add(roundBox(0.004, H, 0.014, 0.001, { n: 1 }), PAL.gap, at(s * (X - 0.012), F + H / 2, z1 - 0.004)); }
  // bulkhead behind the cab
  D.add(wall(24, (u, v) => [lerp(-X, X, u), F + v * H, z0 + swage(v)], [0, 1.1, 2]), PAL.bed);
  // floor: pressed ribs running aft, each with two real flanks so its edges stay straight
  const rib = [], n = 12, pitch = 2 * X / n; rib.push(-X - 0.022); for (let i = 0; i < n; i++) { const c = -X + (i + 0.5) * pitch; for (const o of [-0.047, -0.044, -0.034, -0.031, 0.031, 0.034, 0.044, 0.047]) rib.push(c + o); } rib.push(X + 0.022);
  const top = x => { const q = Math.abs(((x + X) / pitch % 1) - 0.5) * pitch; return 0.011 * (1 - ss(0.0305, 0.0475, q)); }, ends = v => ss(0, 0.05, v) * (1 - ss(0.95, 1, v));
  const vz = [0, 0.015, 0.03, 0.05, ...Array.from({ length: 13 }, (_, i) => 0.1 + i * 0.8 / 12), 0.95, 0.97, 0.985, 1];
  D.add(facing(grid(rib.length - 1, vz.length - 1, (u, v) => [u, F + top(u) * ends(v), lerp(z0 - 0.012, z1 + 0.012, v)], { us: rib, vs: vz }), [0, 5, 1.7]), PAL.bed);
  // the spare, lying where it was thrown
  const T = at(0.20, F + 0.118, 2.13, -Math.PI / 2 + 0.03, 0.02);
  const tyre = fillet([[0.205, -0.085], [0.225, -0.105, 0.012], [0.310, -0.108, 0.035], [0.352, -0.075, 0.022], [0.360, 0, 0.2], [0.352, 0.075, 0.022], [0.310, 0.108, 0.035], [0.225, 0.105, 0.012], [0.205, 0.085], [0.200, 0]], { seg: 5 });
  D.add(outward(grid(84, tyre.length, (u, v, i, j) => { const [r, z] = tyre[j % tyre.length], a = i / 84 * Math.PI * 2, tread = r > 0.345 ? 0.006 * (Math.sin(a * 42 + (z > 0 ? 1.6 : 0)) > 0 ? 0 : 1) : 0; return [Math.cos(a) * (r - tread), Math.sin(a) * (r - tread), z]; }, { closeU: true, closeV: false })), PAL.tyre, T);
  D.add(lathe([[0.215, -0.09], [0.212, 0.086], [0.205, 0.090], [0.196, 0.072], [0.186, 0.030], [0.150, 0.020], [0.120, 0.042], [0.085, 0.048], [0.055, 0.044], [0.050, 0.030], [0, 0.030]], 48), PAL.steelDull, T);
  for (let i = 0; i < 5; i++) D.add(lathe([[0, 0], [0.011, 0], [0.011, 0.002], [0, 0.0025]], 10), PAL.gap, T.clone().multiply(at(Math.cos(i * 1.2566) * 0.072, Math.sin(i * 1.2566) * 0.072, 0.0475)));
  for (let i = 0; i < 10; i++) D.add(roundBox(0.034, 0.018, 0.002, 0.0009, { n: 1, seg: 1 }), PAL.gap, T.clone().multiply(at(Math.cos(i * 0.6283) * 0.158, Math.sin(i * 0.6283) * 0.158, 0.0225, 0, 0, i * 0.6283 + Math.PI / 2)));
}
