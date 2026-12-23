// The back half of the truck from outside: bed sides, gate, lamps, step bumper, what hangs underneath, and the four wheels. The driver never sees
// it (his mirrors have cockpit-bed.js), so cockpit.js loads this file only when the camera stands outside. Sections 6 and 11 of the measurements.
import * as THREE from 'three';
import { AXLES, RAKE, WHEELS } from '../core/dims.js';
import { cabBackZ } from '../core/body-lines.js';
import { Builder, geoFrom, grid, facing, roundRect, plate, roundBox, tube, sweep, curve, lathe, at, lerp, clamp, ss } from './cockpit-geo.js';
import { createWorldMaterial } from '../core/material.js';
import { createBodyMaterial } from './cockpit-mat.js';
import { buildBed } from './cockpit-bed.js';
import { PAL } from './cockpit-palette.js';
import { tailPrints, DECAL } from './cockpit-tail-print.js';
import { INNER, LAMP, ROWS, BAND, CROWN, TOP_Z, arch, archOut, bandFront, bandRear, archGap, bedSkin, corner, cornerEnds, groove, hemFront, hemRear, rearZ } from './cockpit-tail-shape.js';

const TAU = Math.PI * 2, vec = (a, n = 3) => a.toFixed(n);

// ------------------------------------------------------------------------------------------- bed sides
/** Steps across the band around the arch: dense where the flare bends */
const NEAR = [0, 0.004, 0.009, 0.016, 0.024, 0.033, 0.043, 0.054, 0.066, 0.078, 0.092, BAND];
/** Over the shoulder and a little way onto the flat of the rail, so that skin and rail may be worked on apart: [inward, y] */
const SHOULDER = [[0, 1.2165], [-0.0025, 1.2205], [-0.0065, 1.2232], [-0.013, 1.2240], [-0.026, 1.2240]], HEM = [[-0.018, 0.003], [-0.012, 0.0005]];

/** Normals of a grid from the lines through each point, not from its triangles: two sheets that meet get the same ones and no seam shows */
function even(g, nu, nv) {
  const p = g.attributes.position.array, n = g.attributes.normal.array, w = nu + 1, at_ = k => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]], len = a => Math.hypot(...a) || 1e-9;
  const line = (k, step, first, last) => { const m = at_(k), a = first ? null : at_(k - step).map((v, i) => m[i] - v), b = last ? null : at_(k + step).map((v, i) => v - m[i]); if (!a) return b; if (!b) return a; const la = len(a), lb = len(b); return a.map((v, i) => v / la * lb + b[i] / lb * la); };
  for (let j = 0; j <= nv; j++) for (let i = 0; i < w; i++) { const k = j * w + i, a = line(k, 1, i === 0, i === nu), b = line(k, w, j === 0, j === nv), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = len(c); if (l < 1e-12) continue; const f = Math.sign(c[0] * n[k * 3] + c[1] * n[k * 3 + 1] + c[2] * n[k * 3 + 2]) || 1; for (let q = 0; q < 3; q++) n[k * 3 + q] = c[q] / l * f; }
  return g;
}
function buildSides(B, s) {
  // u of the paint = distance to the arch, for the rust
  const nRow = ROWS.length + SHOULDER.length + HEM.length, uv = (g, f) => { const p = g.attributes.position.array, t = g.attributes.uv.array; for (let i = 0; i < p.length / 3; i++) t[i * 2] = f(p[i * 3 + 2], p[i * 3 + 1]); return g; };
  const row = (j, hem) => { // number of a row, height of the hem there → [height, inward]
    if (j < HEM.length) return [hem + HEM[j][1], HEM[j][0]]; j -= HEM.length; if (j >= ROWS.length) return [SHOULDER[j - ROWS.length][1], SHOULDER[j - ROWS.length][0]];
    const y = ROWS[j]; return [y < 0.505 ? lerp(hem, 0.505, (y - ROWS[0]) / (0.505 - ROWS[0])) : y, 0];
  };
  const skin = (z, y) => bedSkin(z, Math.min(y, 1.211));
  // ahead of the wheel; its front edge is rolled in toward the cab
  const roll = [[0.402, -0.045], [0.3995, -0.008], [0.4008, -0.0018], [0.406, 0]], N = 34;
  B.add(uv(even(facing(grid(roll.length + N - 1, nRow - 1, (u, v, i, j) => {
    let hem = 0.40, z = 0, inn = 0, y, dx; for (let k = 0; k < 2; k++) { [y, dx] = row(j, hem); const c = i - roll.length; if (c < 0) [z, inn] = roll[i]; else z = lerp(0.416, y < CROWN ? bandFront(y) : TOP_Z, c / (N - 1)); hem = hemFront(z); } return [s * (skin(z, y) + dx + inn), y, z];
  }), [s * 5, 0.8, 1]), roll.length + N - 1, nRow - 1), archGap), PAL.paint);
  // behind it, round the corner to the gap beside the gate, and into that gap
  const M = 26, K = 12;
  B.add(uv(even(facing(grid(M + K + 4 - 1, nRow - 1, (u, v, i, j) => {
    let hem = 0.45, y, dx, p; for (let k = 0; k < 2; k++) {
      [y, dx] = row(j, hem); const Y = Math.min(y, 1.211), [flat, bend, zc] = cornerEnds(Y), c = i - M;
      if (c < 0) { const z = lerp(y < CROWN ? bandRear(y) : TOP_Z, zc, i / (M - 1)); p = [skin(z, y), y, z]; }
      else p = c < K ? corner(lerp(bend, flat, (c + 1) / K), Y) : c === K ? corner(0.005, Y) : [INNER + (c === K + 1 ? 0.0015 : 0), y, rearZ(Y) - [0.0015, 0.006, 0.075][c - K - 1]];
      p[1] = y; hem = hemRear(p[2]);
    }
    const n = ss(2.80, 2.86, p[2]); return [s * (p[0] + dx * (1 - 0.7 * n)), p[1], p[2] + dx * n];
  }), [s * 5, 0.8, 4]), M + K + 4 - 1, nRow - 1), archGap), PAL.paint);
  // the band around the arch with its flare, and the lip turned in
  B.add(uv(even(facing(grid(arch.length - 1, NEAR.length - 1, (u, v, i, j) => { const z = arch[i][0] + archOut[i][0] * NEAR[j], y = arch[i][1] + archOut[i][1] * NEAR[j]; return [s * bedSkin(z, y), y, z]; }), [s * 5, 0.7, 1.78]), arch.length - 1, NEAR.length - 1), archGap), PAL.paint);
  const LIP = [[0, 0], [0.0025, 0.0022], [0.006, 0.0038], [0.011, 0.0042], [0.024, 0.0036]];
  B.add(uv(facing(grid(arch.length - 1, LIP.length - 1, (u, v, i, j) => { const [z, y] = arch[i]; return [s * (bedSkin(z, y) - LIP[j][0]), y - archOut[i][1] * LIP[j][1], z - archOut[i][0] * LIP[j][1]]; }), [s * 1.2, 0.55, 1.78]), () => 0.004), PAL.paint);
}

/** A panel lying on the rear corner, with round corners and an edge that rolls under: the lamp, and the rubber it sits in. uv = metres out from the gate, height */
function cornerPatch(s, grow, height) {
  const R = 0.010 + grow, y0 = LAMP.y0 - grow, y1 = LAMP.y1 + grow, us = [0, 0.012, 0.03, 0.06, ...Array.from({ length: 19 }, (_, i) => 0.10 + i * 0.80 / 18), 0.94, 0.97, 0.988, 1], vs = [0, 0.004, 0.010, 0.018, 0.03, ...Array.from({ length: 21 }, (_, i) => 0.05 + i * 0.90 / 20), 0.97, 0.982, 0.990, 0.996, 1], end = y => { const [, bend, zc] = cornerEnds(y, true); return bend + zc - LAMP.z; };
  const g = grid(us.length - 1, vs.length - 1, (u, v) => {
    const y = lerp(y0, y1, v), dy = Math.min(y - y0, y1 - y), cut = dy < R ? R - Math.sqrt(R * R - (R - dy) ** 2) : 0, m0 = LAMP.m - grow, m1 = end(y) + grow, m = lerp(m0 + cut, m1 - cut, u), e = Math.min(dy, m - m0, m1 - m);
    const p = corner(m, y, -0.002 + (height + 0.002) * Math.sqrt(1 - (1 - clamp(e / 0.004)) ** 2), true); return [s * p[0], p[1], p[2]];
  }, { us, vs }), t = g.attributes.uv.array; for (let i = 0; i < t.length; i += 2) { const y = lerp(y0, y1, t[i + 1]); t[i] = lerp(LAMP.m, end(y), t[i]); t[i + 1] = y; }
  return facing(g, [s * 4, 1, 5]);
}

// ------------------------------------------------------------------------------------------- gate, bumper, lamps, fuel door
const clean = g => { const t = g.attributes.uv.array; for (let i = 0; i < t.length; i += 2) t[i] = 9; return g; }; // paint far from the arch: none of its rust
const span = (a, b, n) => Array.from({ length: n }, (_, i) => lerp(a, b, i / (n - 1)));
function buildGate(B) {
  const W = 0.800, hx = 0.089, hy = 0.045, yc = 1.028, half = [0.0755, 0.0805, hx - 0.006, hx, hx + 0.006, ...span(hx + 0.02, W - 0.02, 12), W - 0.004, W - 0.0012, W], xs = [...half.map(x => -x).reverse(), ...span(-0.062, 0.062, 5), ...half];
  const ys = [0.7015, 0.703, 0.707, 0.715, 0.73, 0.76, 0.80, 0.84, 0.88, 0.92, 0.95, ...[-hy - 0.006, -hy, -hy + 0.006, -0.0375, -0.0325, 0, 0.0325, 0.0375, hy - 0.006, hy, hy + 0.006].map(d => yc + d), 1.095, 1.12, 1.135, 1.142, 1.150, 1.157, 1.163, 1.1665, 1.1678, 1.1692, 1.171, 1.176, 1.186, 1.200, 1.212, 1.218], over = [[1.2215, 2.8845], [1.2205, 2.8812], [1.213, 2.8800]];
  B.add(clean(facing(grid(xs.length - 1, ys.length + 3, (u, v, i, j) => {
    const x = xs[i], e = Math.abs(x); if (j === 0) return [x, 0.704, 2.90]; if (j > ys.length) return [x, ...over[j - ys.length - 1]];
    const y = ys[j - 1], d = Math.max(e - hx, Math.abs(y - yc) - hy), hole = Math.max(e - 0.0805, Math.abs(y - yc) - 0.0375) < 1e-4 ? 1 : 0, deep = hole && Math.max(e - 0.0755, Math.abs(y - yc) - 0.0325) < 1e-4;
    return [x, y, rearZ(y) + 0.004 * (1 - (x / W) ** 2) + groove(y) * 0.9 - (y < 0.7025 ? 0.004 : 0) - (e > W - 0.001 ? 0.045 : e > W - 0.003 ? 0.0012 : 0) - 0.004 * ss(0.002, -0.006, d) - (deep ? 0.034 : 0)];
  }), [0, 0.95, 8])), PAL.paint);
  // the handle: a black bezel, a hollow behind it, the paddle across its upper half
  const lean = at(0, yc, rearZ(yc) + 0.0045, -0.05);
  B.add(plate(roundRect(0.170, 0.084, 0.011), [roundRect(0.142, 0.060, 0.007)], { depth: 0.012, bevel: 0.0035 }), PAL.bumper, lean);
  B.add(facing(grid(16, 12, (u, v) => { const a = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2; return [lerp(-0.074, 0.074, u), lerp(-0.033, 0.033, v), -0.007 - 0.021 * (1 - ss(0.70, 1, a))]; }), [0, 0, 1]), PAL.cowl, lean);
  B.add(roundBox(0.137, 0.030, 0.014, 0.005, { n: [4, 1, 1] }), PAL.bumper, lean.clone().multiply(at(0, 0.0135, -0.007, 0.18)));
  // darkness behind the gaps, the painted sill under the gate, the pivots
  B.add(facing(grid(2, 2, (u, v) => [lerp(-0.84, 0.84, u), lerp(0.66, 1.19, v), 2.900 - 0.02 * v]), [0, 1, 6]), PAL.gap);
  B.add(clean(roundBox(1.70, 0.070, 0.05, 0.008, { n: [4, 1, 1] })), PAL.paint, at(0, 0.664, 2.905));
  for (const s of [-1, 1]) B.add(lathe([[0, -0.02], [0.011, -0.02], [0.011, 0.006], [0.008, 0.009], [0, 0.009]], 14), PAL.axle, at(s * 0.803, 0.710, 2.945, 0, s * Math.PI / 2));
}

/** Step bumper. Two deep blocks and a hollow middle with the plate; sections [z, y] from the back edge of the top around to that of the bottom */
const BLOCK = [[2.966, 0.631], [2.970, 0.639], [3.040, 0.6395], [3.090, 0.639], [3.099, 0.637], [3.106, 0.631], [3.109, 0.622], [3.1085, 0.600], [3.107, 0.578], [3.1045, 0.572], [3.101, 0.568], [3.099, 0.560], [3.097, 0.540], [3.089, 0.512], [3.075, 0.488], [3.062, 0.474], [3.046, 0.466], [3.030, 0.464], [2.935, 0.464]];
const MIDST = [[2.966, 0.631], [2.970, 0.639], [2.995, 0.6395], [3.012, 0.639], [3.019, 0.637], [3.024, 0.632], [3.027, 0.622], [3.031, 0.600], [3.034, 0.578], [3.036, 0.560], [3.038, 0.542], [3.040, 0.520], [3.043, 0.503], [3.050, 0.496], [3.075, 0.4935], [3.096, 0.492], [3.103, 0.485], [3.098, 0.466], [2.935, 0.464]];
function buildBumper(B, L) {
  // stations along it: [x, how far around the end]
  const half = [[0.921, 1], [0.9205, 0.82], [0.9185, 0.62], [0.914, 0.40], [0.906, 0.22], [0.895, 0.09], [0.880, 0.02], [0.860, 0], ...[0.80, 0.70, 0.58, 0.46, 0.37, 0.335, 0.318, 0.30, 0.275, 0.25, 0.225, 0.205, 0.190, 0.175, 0.12, 0.06].map(x => [x, 0])], st = [...half.map(([x, e]) => [-x, e]), [0, 0], ...half.slice().reverse()];
  const rings = st.map(([x, e]) => { const a = Math.abs(x), k = ss(0.322, 0.186, a); return BLOCK.map(([z, y], i) => { const Z = Math.min(lerp(z, MIDST[i][0], k), 3.110 - 0.118 * e ** 1.6), Y = lerp(y, MIDST[i][1], k); return [x * (1 - (0.034 * ss(0.600, 0.485, Y) + 0.040 * ss(0.500, 0.464, Y) ** 2) * ss(0.35, 0.90, a)), Y, Z]; }); }), n = BLOCK.length;
  B.add(facing(grid(st.length - 1, n - 1, (u, v, i, j) => rings[i][j]), [0, 0.62, 9]), PAL.bumper);
  for (const r of [rings[0], rings.at(-1)]) { const s = Math.sign(r[0][0]); B.add(facing(grid(n - 1, 3, (u, v, i, j) => { const [x, y, z] = r[i]; return [x + s * 0.003 * Math.sin(j / 3 * Math.PI), y, lerp(z, 2.935, j / 3)]; }), [s * 5, 0.55, 2.9]), PAL.bumper); }
  // plate in the hollow, a lamp each side of it, the brackets
  const P = at(0, 0.567, 3.0435, 0.10); L.add(plate(roundRect(0.305, 0.152, 0.012), [], { depth: 0.0014, bevel: 0.0004, seg: 1, max: 0.2 }), { ...PAL.parkLens, r: 0.35, s: 6 }, P);
  for (const x of [-0.12, 0.12]) B.add(lathe([[0.0075, -0.001], [0.0075, 0.002], [0.005, 0.0035], [0, 0.0035]], 12), PAL.steel, P.clone().multiply(at(x, 0.066, 0.001)));
  for (const s of [-1, 1]) {
    const M = at(s * 0.250, 0.585, 3.0715, -0.03, -s * 0.52); B.add(roundBox(0.044, 0.028, 0.016, 0.005, { n: 1 }), PAL.chromeWorn, M); L.add(roundBox(0.028, 0.015, 0.006, 0.002, { n: 1 }), { ...PAL.parkLens, s: 5 }, M.clone().multiply(at(0, 0, 0.008)));
    B.add(roundBox(0.06, 0.10, 0.24, 0.008, { n: 1 }), PAL.frame, at(s * 0.545, 0.56, 2.90));
  }
}
function buildLamps(B, L) {
  for (const s of [-1, 1]) { B.add(cornerPatch(s, 0.0035, 0.0010), PAL.seal); L.add(cornerPatch(s, 0, 0.0034), { ...PAL.tailLamp, s: s < 0 ? 1 : 2 }); }
  // on the back edge of the roof: the high stop lamp with a cargo lamp either side
  const M = at(0, 1.7475, cabBackZ(1.7475) + 0.004, -0.16); B.add(plate(roundRect(0.332, 0.058, 0.014), [roundRect(0.310, 0.038, 0.006)], { depth: 0.034, bevel: 0.006 }), PAL.recess, M.clone().multiply(at(0, 0, 0.018)));
  for (const [w, x, s, c] of [[0.166, 0, 3, PAL.tailLamp], [0.069, -0.1195, 4, PAL.parkLens], [0.069, 0.1195, 4, PAL.parkLens]]) L.add(roundBox(w, 0.0375, 0.012, 0.0035, { n: [4, 2, 1] }), { ...c, s }, M.clone().multiply(at(x, 0, 0.0085)));
}
/** Fuel door, on the left alone: a flush disc in a thin dark gap, a finger notch in its rear edge */
function buildFuelDoor(B) {
  const z0 = 0.792, y0 = 0.799, R = 0.082, disc = (rs, f, n = 56) => facing(grid(n, rs.length - 1, (u, v, i, j) => { const a = i / n * TAU, z = z0 + Math.cos(a) * rs[j], y = y0 + Math.sin(a) * rs[j]; return [-(bedSkin(z, y, true) + f(rs[j])), y, z]; }, { closeU: true }), [-5, y0, z0]);
  B.add(disc([R - 0.0015, R + 0.0012], () => 0.0007), PAL.gap); B.add(clean(disc([R + 0.001, R + 0.0025, R + 0.007], r => 0.0012 - 0.0010 * (r - R - 0.001) / 0.006)), PAL.paint);
  B.add(clean(disc([0, 0.03, 0.06, R - 0.008, R - 0.003, R - 0.0015, R - 0.0008], r => 0.0017 - 0.0014 * ss(R - 0.004, R, r))), PAL.paint);
  B.add(facing(grid(16, 4, (u, v) => { const a = u * TAU, z = z0 + R + 0.001 + Math.cos(a) * 0.009 * v, y = y0 + Math.sin(a) * 0.015 * v; return [-(bedSkin(z, y, true) + 0.0021 - 0.0004 * v), y, z]; }, { closeU: true }), [-5, y0, z0]), PAL.gap);
}

// ------------------------------------------------------------------------------------------- underneath
function buildUnder(D) {
  // tubs over the rear wheels, just under the wheel houses of the bed and like them round in plan at both ends; the floor is open there
  const T = [[1.262, 0.43], [1.285, 0.58], [1.3225, 0.720], [1.3265, 0.738], [1.365, 0.799], [1.422, 0.868], [1.477, 0.921], [1.535, 0.970], [1.578, 0.985], [1.65, 0.987], [1.765, 0.987], [1.88, 0.987], [1.947, 0.985], [1.996, 0.967], [2.027, 0.943], [2.083, 0.892], [2.130, 0.840], [2.172, 0.786], [2.2035, 0.738], [2.2075, 0.720], [2.250, 0.55], [2.275, 0.45]], wallX = z => { if (z < 1.322 || z > 2.208) return 0.645; const d = clamp(0.090 - Math.min(z - 1.318, 2.212 - z), 0, 0.090); return 0.7355 - Math.sqrt(0.0905 ** 2 - d * d); };
  for (const s of [-1, 1]) {
    D.add(facing(grid(T.length - 1, 3, (u, v, i) => { const [z, y] = T[i]; return [s * Math.min(lerp(wallX(z), 0.945, v), bedSkin(z, Math.max(y, 0.45)) - 0.013), y, z]; }), [s * 0.8, 0.5, 1.765]), PAL.well);
    D.add(facing(grid(T.length - 1, 1, (u, v, i, j) => [s * wallX(T[i][0]), j ? T[i][1] : Math.min(T[i][1], 0.62), T[i][0]]), [s * 3, 0.7, 1.765]), PAL.well);
    // the backs of the outer skin, seen from below and past the wheels
    for (const [a, b, hem] of [[0.405, 1.262, hemFront], [2.280, 2.86, hemRear]]) D.add(facing(grid(8, 6, (u, v) => { const z = lerp(a, b, u), y = lerp(hem(z) + 0.002, 0.735, v); return [s * (bedSkin(z, Math.max(y, 0.45), true) - 0.030), y, z]; }), [0, 0.6, 1.5]), PAL.well);
  }
  { const zs = [0.41, 0.70, 1.0, 1.3224, 1.3226, 1.335, 1.355, 1.38, 1.41, 1.60, 1.90, 2.12, 2.15, 2.175, 2.195, 2.2074, 2.2076, 2.50, 2.90]; D.add(facing(grid(4, zs.length - 1, (u, v, i, j) => { const z = zs[j], w = z > 1.3225 && z < 2.2075 ? wallX(z) + 0.001 : 0.94; return [lerp(-w, w, u), 0.722, z]; }), [0, -4, 1.6]), PAL.well); }
  D.add(facing(grid(4, 4, (u, v) => [lerp(-0.90, 0.90, u), lerp(0.70, 1.20, v), 0.402]), [0, 0.8, -3]), PAL.gap); D.add(facing(grid(4, 4, (u, v) => [lerp(-0.93, 0.93, u), lerp(0.40, 1.15, v), 0.392]), [0, 0.8, 9]), PAL.well);   // the back of the cab under the bed: nobody ever washed it
  for (const s of [-1, 1]) D.add(facing(grid(1, 4, (u, v) => [s * 0.002, lerp(0.40, 1.20, v), lerp(0.370, 0.404, u)]), [s * 9, 0.8, 0.39]), PAL.gap);   // no daylight across the truck through that slit
  for (const z of [0.480, 0.957, 1.382, 1.905, 2.427]) D.add(roundBox(z > 1.3 && z < 2.2 ? 1.22 : 1.80, 0.046, 0.049, 0.006, { n: 1 }), PAL.well, at(0, 0.699, z));
  // frame: rails that dip under the cab and rise over the axle (from the side view of GM's drawing), and what ties them together
  const rail = s => curve([[0.40, 0.450, -2.24], [0.40, 0.520, -2.02], [0.41, 0.562, -1.78], [0.42, 0.540, -1.45], [0.43, 0.450, -1.05], [0.43, 0.407, -0.80], [0.44, 0.407, 0.32], [0.50, 0.440, 0.62], [0.545, 0.560, 1.02], [0.548, 0.602, 1.30], [0.548, 0.603, 2.0], [0.548, 0.603, 2.87]].map(([x, y, z]) => [s * x, y, z]), 44);
  for (const s of [-1, 1]) D.add(sweep(rail(s), t => roundRect(0.062, lerp(0.168, 0.127, ss(0.45, 0.66, t)), 0.008, 0, 0, 2)), PAL.frame);
  for (const [z, y, w, h] of [[2.845, 0.603, 1.10, 0.11], [2.02, 0.632, 1.08, 0.06], [1.20, 0.60, 1.08, 0.07], [0.30, 0.40, 0.88, 0.07], [-0.62, 0.36, 0.86, 0.06], [-1.55, 0.37, 0.80, 0.09]]) D.add(roundBox(w, h, 0.07, 0.008, { n: 1 }), PAL.frame, at(0, y, z));
  // drive line, tank beside it, exhaust along the right and out behind the wheel
  D.add(roundBox(0.34, 0.30, 0.80, 0.06, { n: 3 }), PAL.axle, at(0.01, 0.47, -1.15)); D.add(tube([[0.01, 0.46, -0.80], [0.01, 0.45, -0.45], [0.02, 0.44, -0.10]], t => 0.15 - 0.075 * t, { n: 8, m: 14 }), PAL.exhaust); D.add(tube([[0.02, 0.44, -0.12], [0.01, 0.38, 0.75], [0, 0.318, 1.60]], 0.045, { n: 8, m: 14 }), PAL.frame);
  D.add(roundBox(0.36, 0.25, 0.94, 0.05, { n: 3 }), PAL.airDam, at(-0.27, 0.535, 0.86)); for (const z of [0.58, 1.12]) D.add(roundBox(0.372, 0.262, 0.036, 0.018, { n: 1 }), PAL.frame, at(-0.27, 0.535, z));
  D.add(tube([[0.22, 0.42, -0.95], [0.27, 0.36, -0.60], [0.29, 0.36, 0.0], [0.29, 0.38, 0.42]], 0.032, { n: 14, m: 12 }), PAL.exhaust); D.add(roundBox(0.24, 0.17, 0.56, 0.07, { n: 3 }), PAL.exhaust, at(0.29, 0.40, 0.68));
  const tip = [0.900, 0.280, 2.430]; D.add(tube([[0.31, 0.42, 0.94], [0.36, 0.50, 1.22], [0.42, 0.575, 1.55], [0.44, 0.580, 1.86], [0.49, 0.50, 2.08], [0.62, 0.395, 2.24], [0.77, 0.330, 2.345], tip], 0.030, { n: 40, m: 16 }), PAL.exhaust);
  { const d = new THREE.Vector3(0.130, -0.050, 0.085).normalize(), M = new THREE.Matrix4().compose(new THREE.Vector3(...tip).addScaledVector(d, 0.0025), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d), new THREE.Vector3(1, 1, 1));
    D.add(facing(grid(18, 3, (u, v, i, j) => [[0.0302, -0.02], [0.0305, 0], [0.0285, 0.0008], [0.0275, -0.0002]].map(([r, z]) => [Math.cos(u * TAU) * r, Math.sin(u * TAU) * r, z])[j], { closeU: true }), [0, 0, 1]), PAL.exhaust, M); D.add(facing(grid(18, 1, (u, v) => [Math.cos(u * TAU) * 0.028 * v, Math.sin(u * TAU) * 0.028 * v, -0.0001], { closeU: true }), [0, 0, 1]), PAL.gap, M); }
  for (const s of [-1, 1]) {
    // leaf springs outside the rails, their clamps and hangers, one shock ahead of the axle and one behind
    for (const [k, half] of [[0, 1], [1, 0.72], [2, 0.46], [3, 0.30]]) D.add(sweep(curve([[s * 0.645, 0.470 - k * 0.010 - (1 - half) * 0.05, 1.79 - 0.882 * half], [s * 0.645, 0.392 - k * 0.010, 1.55 + 0.10 * (1 - half)], [s * 0.645, 0.372 - k * 0.010, 1.79], [s * 0.645, 0.400 - k * 0.010, 2.10 - 0.12 * (1 - half)], [s * 0.645, 0.500 - k * 0.010 - (1 - half) * 0.06, 1.79 + 0.840 * half]], 18), roundRect(0.0635, 0.009, 0.002, 0, 0, 1)), PAL.frame);
    for (const [z, y] of [[0.908, 0.52], [2.630, 0.55]]) D.add(roundBox(0.075, 0.13, 0.05, 0.01, { n: 1 }), PAL.frame, at(s * 0.640, y, z));
    for (const dz of [-0.055, 0.055]) for (const dx of [-0.038, 0.038]) D.add(tube([[s * 0.645 + dx, 0.385, 1.79 + dz], [s * 0.645 + dx, 0.215, 1.79 + dz]], 0.007, { n: 1, m: 6, smoothPath: false }), PAL.frame);
    const a = [s * 0.40, 0.60, 1.79 + s * 0.30], b = [s * 0.50, 0.25, 1.79 + s * 0.09], mid = k => b.map((x, i) => lerp(a[i], x, k)); D.add(tube([a, mid(0.55)], 0.030, { n: 1, m: 12, smoothPath: false }), PAL.airDam); D.add(tube([mid(0.5), b], 0.020, { n: 1, m: 10, smoothPath: false }), PAL.steel);
    // front: lower arm and coil of each side
    D.add(plate([[0, -0.16], [0.24, -0.035], [0.27, 0], [0.24, 0.035], [0, 0.16]], [], { depth: 0.035, bevel: 0.006, seg: 1, max: 0.3 }), PAL.frame, at(s * 0.40, 0.31, AXLES.front, -Math.PI / 2, 0, 0, [s, 1, 1])); D.add(tube([[s * 0.52, 0.32, AXLES.front], [s * 0.47, 0.58, AXLES.front]], 0.062, { n: 1, m: 14, smoothPath: false }), PAL.frame);
  }
}
/** Rear axle, about its own middle: it goes up and down with the wheels */
function buildAxle(D) {
  D.add(lathe([[0, -0.70], [0.040, -0.70], [0.040, -0.17], [0.060, -0.12], [0.060, 0.12], [0.040, 0.17], [0.040, 0.70], [0, 0.70]], 16), PAL.axle, at(0, 0, 0, 0, Math.PI / 2)); D.add(roundBox(0.27, 0.285, 0.16, 0.075, { n: 3 }), PAL.axle, at(0.01, 0, 0.01));
  D.add(lathe([[0.142, 0], [0.142, 0.012], [0.130, 0.018], [0.118, 0.045], [0.080, 0.075], [0, 0.082]], 24), PAL.axle, at(0.01, 0, 0.075)); D.add(tube([[0.005, 0.01, -0.06], [0, 0.02, -0.21]], t => 0.075 - 0.02 * t, { n: 3, m: 14 }), PAL.axle);
  for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; D.add(lathe([[0, 0], [0.010, 0], [0.010, 0.006], [0, 0.006]], 12), PAL.axle, at(0.01 + Math.cos(a) * 0.130, Math.sin(a) * 0.130, 0.092)); }
}

// ------------------------------------------------------------------------------------------- wheels
/** Surface of revolution about the axle, x outward. prof: [radius, x]: walked toward +x it faces away from the axle, walked inward it faces +x. bend(r, x, angle, j) → [r, x] */
function turned(prof, n, bend) {
  const p = [], uv = [], ix = [], m = prof.length; for (let j = 0; j < m; j++) for (let i = 0; i <= n; i++) { const a = i / n * TAU; let [r, x] = prof[j]; if (bend) [r, x] = bend(r, x, a, j); p.push(x, Math.sin(a) * r, Math.cos(a) * r); uv.push(i / n, j / (m - 1)); }
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = b + n + 1, d = a + n + 1; ix.push(a, c, b, a, d, c); }
  const g = geoFrom(p, ix, uv), N = g.attributes.normal.array; for (let j = 0; j < m; j++) { const a = j * (n + 1) * 3, b = a + n * 3, q = [0, 1, 2].map(k => N[a + k] + N[b + k]), l = Math.hypot(...q) || 1; for (let k = 0; k < 3; k++) N[a + k] = N[b + k] = q[k] / l; } return g;
}
const TREAD = 0.0875, crownR = x => WHEELS.rDrawn - 0.0065 * (x / TREAD) ** 2;
/** Tyre P235/75R15 on a 15 x 7 steel wheel with the plain black cap; the middle of the wheel at 0, its outer side toward +x. s: 1 rubber, 2 silver paint, 3 the rest */
function buildWheel(D) {
  const side = [[0.2145, 0.0885], [0.2185, 0.0945], [0.225, 0.1005], [0.232, 0.1050], [0.246, 0.1110], [0.262, 0.1155], [0.280, 0.1175], [0.297, 0.1168], [0.312, 0.1140], [0.3235, 0.1105], [0.3250, 0.1112], [0.3285, 0.1105], [0.3300, 0.1088], [0.338, 0.1055], [0.347, 0.1000], [0.354, 0.0945], [0.3585, 0.0900]];
  const tread = [-0.083, -0.071, -0.036, 0, 0.036, 0.071, 0.083].map(x => [crownR(x), x]); for (const c of [-0.0535, -0.0185, 0.0185, 0.0535]) for (const [d, o] of [[0, -0.0052], [0.0078, -0.0034], [0.0084, 0], [0.0078, 0.0034], [0, 0.0052]]) tread.push([crownR(c + o) - d, c + o]); tread.sort((a, b) => a[1] - b[1]);
  const prof = [...side.map(([r, x]) => [r, -x]), ...tread, ...side.slice().reverse()], first = side.length, last = first + tread.length;
  D.add(turned(prof, 112, (r, x, a, j) => [r, x + (j < first || j >= last ? 0 : 0.0024 * (Math.round(a / TAU * 112) % 2 ? 1 : -1) * ss(0.075, 0.055, Math.abs(x)))]), { ...PAL.tyre, s: 1 });
  // rim: flange, seat, hump, well, and on to the inner side
  D.add(turned([[0.2135, 0.0880], [0.2155, 0.0915], [0.2160, 0.0955], [0.2145, 0.0985], [0.2115, 0.0990], [0.2085, 0.0970], [0.2065, 0.0920], [0.2050, 0.0850], [0.2020, 0.0805], [0.1965, 0.0780], [0.1925, 0.0745], [0.1905, 0.0680], [0.1895, 0.0530], [0.1880, 0.0450], [0.1845, 0.0385], [0.1790, 0.0330], [0.1755, 0.0260], [0.1745, 0.0150], [0.1742, -0.0150], [0.1770, -0.0280], [0.1850, -0.0400], [0.1900, -0.0480], [0.1915, -0.0720], [0.1960, -0.0790], [0.2040, -0.0840], [0.2080, -0.0920], [0.2115, -0.0990], [0.2150, -0.0975], [0.2155, -0.0900]], 72), { ...PAL.wheelPaint, s: 2 });
  // disc: a deep dish inside a fat ring; its edge is flattened four times, which leaves the slots
  const slot = a => ss(27, 21, Math.abs(((a / (TAU / 4) + 0.5) % 1) - 0.5) * 90), dish = [[0.1745, 0.0040], [0.1715, 0.0110], [0.1660, 0.0230], [0.1580, 0.0370], [0.1500, 0.0455], [0.1425, 0.0490], [0.1350, 0.0480], [0.1285, 0.0430], [0.1220, 0.0345], [0.1165, 0.0245], [0.1110, 0.0150], [0.1050, 0.0090], [0.0970, 0.0065], [0.0800, 0.0060], [0.0300, 0.0060]], n = dish.length;
  const bent = d => (r, x, a, j) => { const i = d < 0 ? n - 1 - j : j, k = slot(a) * (i < 5 ? 1 - i / 5 : 0); return [r - 0.0185 * k, x + 0.012 * k + (d < 0 ? d : 0)]; }; D.add(turned(dish, 96, bent(1)), { ...PAL.wheelPaint, s: 2 }); D.add(turned(dish.slice().reverse(), 96, bent(-0.004)), { ...PAL.wheelPaint, s: 2 });
  // cap: a black plate that leaves the nuts bare, ribs between them running up to the raised middle
  D.add(turned([[0.0785, 0.0060], [0.0780, 0.0095], [0.0755, 0.0112], [0.0720, 0.0118], [0.0600, 0.0125], [0.0500, 0.0150], [0.0430, 0.0215], [0.0395, 0.0330], [0.0375, 0.0400], [0.0355, 0.0428], [0.0325, 0.0440], [0.0300, 0.0432], [0, 0.0436]], 60, (r, x, a, j) => [r, x + (j > 2 && j < 7 ? 0.0085 * ss(0.15, 0.85, 0.5 - 0.5 * Math.cos(a * 5)) * (1 - Math.abs(j - 5) / 3.2) : 0)]), { ...PAL.recessRim, s: 3 });
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU, M = at(0, Math.sin(a) * 0.0635, Math.cos(a) * 0.0635), hex = (r, h) => Array.from({ length: 12 }, (_, k) => { const t = Math.floor(k / 2) / 6 * TAU + (k % 2 ? 0.06 : -0.06); return [h, Math.sin(t) * r, Math.cos(t) * r]; }), R = [hex(0.0118, 0.008), hex(0.0118, 0.0285), hex(0.0108, 0.0315), hex(0.0070, 0.0322), hex(0.0066, 0.0300), hex(0.0001, 0.0295)];
    D.add(facing(grid(12, R.length - 1, (u, v, i, j) => R[j][i], { closeU: true }), [1, 0, 0]), { ...PAL.steel, s: 3, r: 0.5 }, M); D.add(turned([[0.0165, 0.0117], [0.0160, 0.0155], [0.0140, 0.0160], [0.0128, 0.0120]], 14), { ...PAL.recessRim, s: 3 }, M);
  }
  D.add(plate([[-0.019, 0.0032], [-0.006, 0.0032], [-0.0069, 0.0071], [0.0078, 0.0071], [0.0069, 0.0032], [0.019, 0.0032], [0.0172, -0.0032], [0.006, -0.0032], [0.0069, -0.0071], [-0.0078, -0.0071], [-0.0069, -0.0032], [-0.0172, -0.0032]], [], { depth: 0.0012, bevel: 0.0004, seg: 1, max: 0.1 }), { ...PAL.gold, s: 3 }, at(0.0446, 0, 0, 0, Math.PI / 2));
  D.add(tube([[0.074, 0.1885, 0], [0.090, 0.1835, 0]], t => 0.0052 - 0.001 * t, { n: 2, m: 8 }), { ...PAL.seal, s: 3 }, new THREE.Matrix4().makeRotationX(2.4));
}
/** Behind the wheels, not turning: a drum at the rear, disc and caliper in front. Seen through the slots and from the inner side */
function buildBrake(D, front, s) {
  const M = at(0, 0, 0, 0, 0, 0, [s, 1, 1]);
  D.add(turned(front ? [[0.147, -0.055], [0.147, -0.030], [0.145, -0.028], [0.095, -0.028], [0.090, -0.004], [0.05, 0], [0, 0]] : [[0.05, -0.115], [0.140, -0.110], [0.146, -0.095], [0.146, -0.090], [0.142, -0.086], [0.142, -0.020], [0.136, -0.010], [0.10, -0.004], [0, -0.004]], 36), front ? PAL.steel : PAL.axle, M);
  if (!front) return; D.add(turned([[0, -0.13], [0.06, -0.12], [0.075, -0.08], [0.147, -0.055]], 28), PAL.axle, M); D.add(roundBox(0.085, 0.17, 0.085, 0.02, { n: 2 }), PAL.axle, at(-s * 0.045, 0.02, 0.125, 0.15));
  D.add(tube([[-s * 0.10, 0.17, 0], [-s * 0.10, -0.12, 0]], 0.028, { n: 1, m: 10, smoothPath: false }), PAL.axle); D.add(tube([[-s * 0.11, -0.06, 0.02], [-s * 0.14, -0.05, 0.15], [-s * 0.38, -0.02, 0.17]], 0.013, { n: 8, m: 8 }), PAL.frame);
}

// ------------------------------------------------------------------------------------------- materials
let look = {};   // what the paint mirrors: { ambient, uniforms } for createBodyMaterial, from whoever draws the cab
const outside = o => { const m = createBodyMaterial({ cabin: false, ...o, ambient: look.ambient, uniforms: { ...look.uniforms, ...o.uniforms } }); m.name = 'truck-tail'; return m; };
/** The light worked out for the inside of the bed does not apply out here: put back what it took */
const OPEN = 'if (inBed > 0.5) { gBed = 0.0; gSun = 1.0; s.ao = 1.0; if (paint > 0.5) { float nv2 = max(abs(dot(s.normal, V)), 1e-3); gCoat = min(coatMirror(nv2, s.roughness, uWetBody)/max(envBRDF(vec3(0.04), s.roughness, nv2).x, 1e-4), 1.0); } }';

const SKIN = /* glsl */`${OPEN}
  if (paint > 0.5 && vT.z > 2.94 && tn.z > 0.8) { vec2 q = (vT.xy - vec2(${vec(DECAL.x0)}, ${vec(DECAL.y0)}))/vec2(${vec(DECAL.x1 - DECAL.x0)}, ${vec(DECAL.y1 - DECAL.y0)});
    float k = q == clamp(q, 0.0, 1.0) ? texture2D(tDecal, q).r*(1.0 - 0.55*smoothstep(0.70, 0.80, grit)*smoothstep(0.4, 0.7, mid)) : 0.0; s.albedo = mix(s.albedo, vec3(0.37, 0.365, 0.35), k*0.92); s.roughness = mix(s.roughness, 0.42, k); gCoat = mix(gCoat, 0.6, k); }
  if (paint > 0.5) { /* rust eats out from the lip of the arch and sits in the lower seam of the gate; road dirt on the lower flanks */
    float n = texture2D(tNoise, vT.zy*vec2(9.0, 11.0)).r, n2 = texture2D(tNoise, vT.zy*vec2(41.0, 37.0) + 0.3).r, reach = 0.0024 + 0.017*smoothstep(0.52, 0.80, texture2D(tNoise, vT.zy*2.6 + 0.4).r);
    float d = vUv.x + (n2 - 0.5)*0.007 + (n - 0.5)*0.005, ru = 1.0 - smoothstep(reach*0.35, reach, d), halo = 1.0 - smoothstep(reach, reach*2.2 + 0.002, d);
    s.albedo = mix(s.albedo*mix(1.0, 0.72, halo), mix(vec3(0.150, 0.052, 0.020), vec3(0.060, 0.026, 0.014), n), ru); s.roughness = mix(s.roughness, 0.9, max(ru, 0.5*halo)); gCoat *= 1.0 - max(ru, 0.4*halo);
    float low = (1.0 - smoothstep(0.40, 0.70, vT.y))*(0.75 + 0.5*big)*(1.0 - 0.6*uWetBody)*smoothstep(0.35, 1.30, vT.z); s.albedo = mix(s.albedo, vec3(0.20, 0.165, 0.12), low*0.22); s.roughness = mix(s.roughness, 0.7, low*0.6); gCoat *= 1.0 - low*0.5;
    s.ao *= mix(1.0, smoothstep(0.60, 0.80, vT.y), 0.75*smoothstep(2.90, 2.95, vT.z)*step(abs(vT.x), 0.82)*step(0.8, tn.z)); }     /* the bumper hides the road from the foot of the gate */
  else if (vT.z > 2.925 && vT.y < 0.645 && vCol.r < 0.03) { /* the bumper has been stepped on and backed into: rust where the paint went */
    float top = smoothstep(0.7, 0.9, tn.y); vec2 q = top > 0.5 ? vT.xz : vec2(vT.x, vT.y + vT.z*0.5); float n = texture2D(tNoise, q*6.0).r, n2 = texture2D(tNoise, q*27.0 + 0.4).r, n3 = texture2D(tNoise, q*1.3 + 0.37).r;
    float edge = smoothstep(0.622, 0.632, vT.y)*smoothstep(3.096, 3.104, vT.z)*(1.0 - top) + (1.0 - smoothstep(0.466, 0.476, vT.y)), ch = smoothstep(0.66, 0.70, n*0.40 + n2*0.24 + n3*0.36 + 0.07*edge);
    s.albedo = mix(vec3(0.0125)*(1.0 + 0.9*n), mix(vec3(0.080, 0.032, 0.014), vec3(0.028, 0.016, 0.011), n2), ch); s.roughness = mix(0.58 + 0.2*n2, 0.88, ch); gCoat *= 0.45*(1.0 - ch); s.ao *= 0.55 + 0.45*smoothstep(2.975, 3.05, vT.z);
    /* two worn treads to stand on, each with ribs along it */
    vec2 t = abs(vec2(abs(vT.x) - 0.600, vT.z - 3.036)) - vec2(0.235, 0.034); if (top > 0.5 && max(t.x, t.y) < 0.0) { float w = fwidth(vT.z)/0.0085, rib = fract((vT.z - 3.002)/0.0085), up = mix(0.5, smoothstep(0.10, 0.25, rib)*(1.0 - smoothstep(0.60, 0.75, rib)), 1.0 - smoothstep(0.3, 0.8, w)); s.albedo = mix(vec3(0.006), vec3(0.030, 0.029, 0.027), up); s.roughness = 0.8; gCoat *= 0.5; } }
  s.ao *= 1.0 - 0.45*smoothstep(0.62, 0.42, vT.y)*max(-tn.y, 0.0); if (tn.z < -0.5 && vT.y < 0.72) { s.ao *= 0.12; gCoat = 0.0; }`;

const LENS = /* glsl */`${OPEN}
  float kind = floor(vMat.w + 0.5); vec2 q = vUv; vec3 glow = vec3(0.0), red = vec3(1.0, 0.018, 0.008); s.albedo = vCol.rgb; s.roughness = mix(max(vMat.x, 0.27), 0.08, uWetBody); gCoat = 1.0;
  if (kind < 2.5) { gCoat = mix(0.15, 1.0, smoothstep(0.001, 0.006, min(min(q.x - 0.010, vT.z - 2.840), min(q.y - 0.816, 1.171 - q.y)))); /* tail lamp: a dark strip inboard, prisms above, a square grid below, the clear pane for reversing */
    float strip = 1.0 - smoothstep(0.0285, 0.0300, q.x), clear = step(0.0355, q.x)*step(q.x, 0.0910)*step(0.8445, q.y)*step(q.y, 0.8800), rim = step(0.0325, q.x)*step(q.x, 0.0940)*step(0.8415, q.y)*step(q.y, 0.8830)*(1.0 - clear), foot = 1.0 - smoothstep(0.8405, 0.8415, q.y), lit = (1.0 - strip)*(1.0 - foot);
    float upper = smoothstep(1.0335, 1.0345, q.y), px = length(fwidth(q)); vec2 c = fract(q/vec2(0.0062, 0.0046)) - 0.5; float soft = 1.0 - smoothstep(0.0012, 0.0045, px);
    float grid = (1.0 - smoothstep(0.30, 0.48, max(abs(c.x), abs(c.y))))*soft + 0.62*(1.0 - soft), prism = 0.5 + 0.5*soft*sin((q.y + 0.6*abs(fract(q.x/0.012) - 0.5)*0.012)*2600.0), rib = 0.5 + 0.5*(1.0 - smoothstep(0.0008, 0.003, px))*sin(q.y*1250.0);
    vec2 u = vec2(q.x - 0.075, q.y - 1.105), d = vec2(q.x - 0.075, (q.y - 0.955)*0.8); float up = exp(-dot(u, u)*330.0), dn = exp(-dot(d, d)*300.0), bowl = 0.75 + 0.45*exp(-pow(u.y/0.045, 2.0)) + 0.55*exp(-pow(d.y/0.045, 2.0));   /* the bulbs; silver behind the lens throws the light back */
    s.albedo = mix(vec3(0.085, 0.0018, 0.004), vec3(0.235, 0.0035, 0.007)*bowl*mix(0.45 + 0.85*grid, 0.86 + 0.22*prism, upper), lit); s.albedo = mix(s.albedo, vec3(0.40, 0.33, 0.31)*(0.45 + 0.75*rib), clear); s.albedo = mix(s.albedo, vec3(0.05, 0.002, 0.003), rim*0.8);
    glow = red*((0.16 + 1.6*dn + 1.1*up)*(kind < 1.5 ? uTail.y : uTail.z)*4.6 + (0.12 + 1.5*dn + 0.7*up)*uTail.x*0.9)*mix(0.35 + 0.95*grid, 0.75 + 0.35*prism, upper)*mix(0.10, 1.0, lit)*(1.0 - clear) + vec3(1.0, 0.90, 0.72)*uTail.w*clear*(0.5 + rib)*(1.2 + 9.0*exp(-pow((q.x - 0.063)/0.016, 2.0)));
  } else if (kind < 3.5) { float r = 0.5 + 0.5*sin(q.x*1150.0)*(1.0 - smoothstep(0.0010, 0.0035, length(fwidth(q)))); s.albedo = vec3(0.30, 0.005, 0.009)*(0.55 + 0.7*r); glow = red*uStop*(0.5 + r)*4.5*(0.55 + 0.6*exp(-q.x*q.x*500.0)); }
  else if (kind < 4.5) { float r = 0.5 + 0.5*sin(q.x*900.0)*(1.0 - smoothstep(0.0012, 0.004, length(fwidth(q)))); s.albedo = vec3(0.42, 0.41, 0.38)*(0.45 + 0.6*r)*mix(1.0, 0.5, smoothstep(0.010, 0.018, abs(q.y))); }
  else if (kind < 5.5) glow = vec3(1.0, 0.82, 0.55)*uTail.x*3.0;
  else { vec2 p = q/vec2(0.305, 0.152) + 0.5; s.albedo = pow(texture2D(tPlate, p).rgb, vec3(2.2))*(0.86 + 0.14*mid); s.albedo = mix(s.albedo, vec3(0.20, 0.17, 0.12), 0.25*smoothstep(0.5, 0.8, mid)*(1.0 - p.y)); s.roughness = 0.45; s.ao = 0.75; gCoat = 0.5; glow = s.albedo*vec3(1.0, 0.80, 0.52)*uTail.x*0.10*(0.35 + 1.4*pow(abs(p.x*2.0 - 1.0), 2.0)); }
  s.emissive += glow*mix(0.06, 1.0, smoothstep(0.0, 0.6, lum(ambient(vec3(0.0, 1.0, 0.0)))));   /* the eye opens at night; a lamp stays red and does not burn out to white */`;

const UNDER = /* glsl */`{ gBed = 0.0; gSun = 1.0; gCoat = 0.6;      /* what sky gets in under here comes low, past the sills and from behind */
  float deep = smoothstep(0.02, 0.60, min(1.0 - abs(vT.x), min(3.10 - vT.z, vT.z + 2.40))), hang = 1.0 - smoothstep(0.20, 0.62, vT.y); s.ao = mix(0.62, mix(0.07, 0.30, hang), deep)*(0.75 + 0.25*max(abs(tn.x), abs(tn.z)));
  float n = texture2D(tNoise, vT.zy*3.0 + vT.x*2.0).r, n2 = texture2D(tNoise, vT.zx*19.0 + vT.y*13.0).r; s.albedo = mix(s.albedo, mix(vec3(0.045, 0.026, 0.017), vec3(0.075, 0.062, 0.047), smoothstep(0.35, 0.7, n)), (1.0 - vMat.y)*(0.35 + 0.65*smoothstep(0.30, 0.75, n*0.45 + n2*0.55))*0.8*vCol.a); s.specular = 0.5; }`;

const TURN = /* glsl */`
  { float c = cos(uSpin), q = sin(uSpin); mat2 R = mat2(c, q, -q, c); pos.yz = R*pos.yz; nrm.yz = R*nrm.yz; }                /* the wheel turns, its foot stays flat */
  { float down = max(-uFlat - pos.y, 0.0), foot = smoothstep(-uFlat + 0.17, -uFlat, pos.y)*smoothstep(0.17, 0.02, abs(pos.z)), r = length(pos.yz); pos.y += down; pos.x += sign(pos.x)*0.012*foot*smoothstep(0.225, 0.285, r)*(1.0 - 0.6*smoothstep(0.335, 0.366, r)); }`;
const WHEEL = /* glsl */`{ float c = cos(uSpin), q = sin(uSpin), kind = floor(vMat.w + 0.5), r = length(vLocal.yz), x = abs(vLocal.x), a = atan(vLocal.y, vLocal.z), turns = a/6.2831853; mat2 back = mat2(c, -q, q, c);
  vec3 nm = transpose(mat3(modelMatrix))*s.normal; nm.yz = back*nm.yz; vec2 er = vLocal.yz/max(r, 1e-4), et = vec2(er.y, -er.x);  /* in the wheel's own frame: outward, around */
  gBed = 0.0; gSun = 1.0; gCoat = kind == 2.0 ? 0.8 : 0.45; s.ao = 1.0; float px = length(fwidth(vLocal)), fine = 1.0 - smoothstep(0.0015, 0.006, px);
  if (kind < 1.5) {
    vec3 dn = vec3(0.0); float cut = 0.0, crown = ${vec(WHEELS.rDrawn, 4)} - 0.0065*x*x/${vec(TREAD * TREAD, 6)};
    if (x < 0.089 && r > 0.345) { /* tread: the ribs of the lathe cut across by slots and thin sipes, shifted from rib to rib */
      float rib = floor((vLocal.x + 0.0535)/0.0355 + 1.0), t = turns*62.0 + 0.37*rib + vLocal.x*(rib == 0.0 || rib > 3.5 ? 6.0 : 22.0), f = fract(t) - 0.5, slot = 1.0 - smoothstep(0.055, 0.085, abs(f)), sipe = 1.0 - smoothstep(0.03, 0.09, abs(fract(t*3.0) - 0.5));
      cut = max(smoothstep(0.0015, 0.006, crown - r), max(slot*0.85, sipe*0.5*fine)); dn.yz += et*(smoothstep(0.05, 0.075, abs(f))*(1.0 - smoothstep(0.075, 0.11, abs(f)))*sign(f)*0.5)*fine; s.albedo = mix(vec3(0.030, 0.029, 0.028), vec3(0.008), cut); s.ao = 1.0 - 0.75*cut; s.roughness = 0.86;
    } else if (r > 0.329) { /* shoulder: the slots run out over the edge */
      float f = fract(turns*62.0 + (vLocal.x > 0.0 ? 2.01 : -0.53)) - 0.5; cut = (1.0 - smoothstep(0.095, 0.125, abs(f)))*smoothstep(0.331, 0.337, r); dn.yz += et*sign(f)*smoothstep(0.06, 0.09, abs(f))*(1.0 - smoothstep(0.09, 0.13, abs(f)))*0.6*fine; s.albedo = mix(vec3(0.028, 0.027, 0.026), vec3(0.008), cut); s.ao = 1.0 - 0.6*cut;
    } else { /* sidewall: thin rings, the band with the lettering */
      float way = vLocal.x > 0.0 ? 1.0 : -1.0; vec2 q = vec2(turns*way, (r - 0.257)/0.030);
      if (q.y == clamp(q.y, 0.0, 1.0)) { float lod = max(log2(px*1200.0), 0.0), h = textureLod(tMould, q, lod).r, d1 = textureLod(tMould, q + vec2(0.0006, 0.0), lod).r - h, d2 = textureLod(tMould, q + vec2(0.0, 0.035), lod).r - h; dn.yz -= (et*d1*way + er*d2)*0.55*fine; s.albedo = mix(s.albedo, vec3(0.034), h*0.5); }
      float ring = exp(-pow((r - 0.2525)/0.0010, 2.0)) + exp(-pow((r - 0.2905)/0.0010, 2.0)) + exp(-pow((r - 0.2330)/0.0012, 2.0)); dn.yz += er*ring*0.35*fine; s.albedo = mix(vec3(0.022), vec3(0.036, 0.031, 0.026), 0.7*smoothstep(0.35, 0.75, big)) + 0.010*ring; s.roughness = 0.72; s.ao = mix(0.6, 1.0, smoothstep(0.215, 0.235, r));
    }
    float dust = (0.35 + 0.45*texture2D(tNoise, vLocal.zy*3.1).r)*(1.0 - 0.7*uWetBody); s.albedo = mix(s.albedo, vec3(${PAL.tyreDusty.c.join(', ')}), dust*(cut > 0.4 ? 0.7 : 0.30)); nm = normalize(nm + dn); nm.yz = transpose(back)*nm.yz; s.normal = normalize(mat3(modelMatrix)*nm); s.specular = 0.7;
  } else if (kind < 2.5) { /* silver paint, rust creeping in at the edge of the rim and round the slots */
    float n = texture2D(tNoise, vLocal.yz*3.3 + 0.3).r, n2 = texture2D(tNoise, vLocal.yz*vec2(29.0, 27.0) + 0.2).r, n3 = texture2D(tNoise, vLocal.zy*11.0).r, edge = smoothstep(0.196, 0.214, r) + 0.6*smoothstep(0.016, 0.0, abs(r - 0.164));
    float stain = smoothstep(0.35, 0.95, n*0.5 + n3*0.4 + 0.30*edge), ru = smoothstep(0.60, 0.80, n2*0.55 + n*0.30 + 0.17*edge)*(0.25 + 0.75*edge); s.albedo = mix(vCol.rgb, vec3(0.235, 0.165, 0.105), 0.68*stain); s.albedo = mix(s.albedo, vec3(0.120, 0.055, 0.026), ru*0.65); s.roughness = mix(vMat.x, 0.8, max(ru, stain*0.6));
    float well = smoothstep(0.169, 0.180, r)*(1.0 - smoothstep(0.196, 0.203, r)); s.ao = vLocal.x < -0.004 ? 0.30 : mix(1.0, mix(0.30, 0.95, smoothstep(0.015, 0.075, vLocal.x)), well)*mix(0.62, 1.0, max(smoothstep(0.02, 0.046, vLocal.x), smoothstep(0.17, 0.175, r)));
    s.albedo = mix(s.albedo, vec3(0.17, 0.145, 0.11), 0.30*(1.0 - 0.6*uWetBody)*smoothstep(0.2, 0.9, n + 0.35*well));
  } else s.ao = 0.7;
  s.ao *= mix(1.0, 0.30, smoothstep(0.50, 0.74, vT.y)*smoothstep(0.98, 0.86, abs(vT.x)))*mix(1.0, 0.35, smoothstep(0.80, 0.62, abs(vT.x)))*mix(0.35, 1.0, smoothstep(-0.05, 0.10, vT.y + vT.z*0.026));  /* the body over it, the dark side, the road under it */
}`;

/** Shade the truck keeps the sky off the road with: it only takes from the sky's share of the light. Lies on the road, multiplies what is drawn there */
const contact = () => createWorldMaterial({ name: 'truck-contact', fog: false, unlit: true, transparent: true, blending: THREE.CustomBlending, vertexPars: 'varying vec2 vR;', vertexLocal: 'vR = pos.xz;', fragmentPars: 'varying vec2 vR;', surface: /* glsl */`
  vec2 e = abs(vR - vec2(0.0, 0.33)) - vec2(0.80, 2.45); float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0), a = 0.10 + 0.90*smoothstep(-0.55, 0.62, d); a = mix(a, 1.0, smoothstep(0.55, 0.95, d));
  for (int i = 0; i < 4; i++) { vec2 q = vR - vec2(i % 2 == 0 ? ${vec(-WHEELS.trackF)} : ${vec(WHEELS.trackF)}, i < 2 ? ${vec(AXLES.front)} : ${vec(AXLES.rear)}), b = max(abs(q) - vec2(0.105, 0.115), 0.0); a *= 1.0 - 0.80*exp(-dot(b, b)*170.0) - 0.15*exp(-dot(b, b)*22.0); }
  vec3 up = vec3(0.0, 1.0, 0.0), sky = ambient(up); float sun = dot(uKeyColor, vec3(0.33))*max(uKeyDir.y, 0.0)/PI; if (sun > 0.0) sun *= cloudShadow(P)*shadowMaps(P, up); float part = lum(sky)/max(lum(sky) + sun, 1e-6); s.emissive = vec3(1.0 - (1.0 - a)*part);` });

// ------------------------------------------------------------------------------------------- put together
/** → { group, update(dt) }: the group is in truck space, for the scene in which the cab is drawn. It has the bed in it, inside and out */
export function createTail(ctx, mirrored = {}) {
  look = mirrored;
  const { car } = ctx, P = tailPrints(ctx.renderer), lamps = { uTail: { value: new THREE.Vector4() }, uStop: { value: 0 }, tPlate: { value: P.licence } }, uSpin = { value: 0 };
  const skinMat = outside({ uniforms: { tDecal: { value: P.decals } }, fragmentPars: 'uniform sampler2D tDecal;', surface: SKIN }), lensMat = outside({ uniforms: lamps, fragmentPars: 'uniform vec4 uTail; uniform float uStop; uniform sampler2D tPlate;', surface: LENS }), underMat = outside({ surface: UNDER });
  const wheelMat = (uSpin, flat) => outside({ uniforms: { uSpin, uFlat: { value: flat }, tMould: { value: P.mould } }, vertexPars: 'uniform float uSpin, uFlat;', vertexLocal: TURN, fragmentPars: 'uniform float uSpin; uniform sampler2D tMould;', surface: WHEEL });
  const group = new THREE.Group(), body = new Builder(), lens = new Builder(), under = new Builder(), inner = new Builder(); group.name = 'tail';
  const mesh = (g, mat, parent = group) => { const m = new THREE.Mesh(g.build ? g.build() : g, mat); m.frustumCulled = false; parent.add(m); return m; };
  buildSides(body, -1); buildSides(body, 1); buildGate(body); buildBumper(body, lens); buildLamps(body, lens); buildFuelDoor(body); buildUnder(under);
  // the inside of the bed as the mirrors know it, without its simple outer skin, trimmed to the round corners
  buildBed(inner); inner.parts = inner.parts.filter(p => p[1] !== PAL.paint);
  for (const [g] of inner.parts) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { const z = p[i + 2] = Math.min(p[i + 2], 2.886); if (z < 2.78 || p[i + 1] < 1.17 || Math.abs(p[i]) < INNER) continue; let lo = 0, hi = 0.2; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (corner(m, 1.211)[2] > z) lo = m; else hi = m; } p[i] = Math.sign(p[i]) * Math.min(Math.abs(p[i]), Math.max(corner(lo, 1.211)[0] - 0.004, INNER)); } }
  mesh(body, skinMat); mesh(lens, lensMat); mesh(under, underMat); mesh(inner, outside({ surface: 'if (vT.y < 0.748 && abs(tn.z) < 0.1 && abs(vT.z - 1.765) < 0.447) { float d = max(0.090 - (0.447 - abs(vT.z - 1.765)), 0.0); if (abs(vT.x) > 0.7175 - sqrt(0.00819 - d*d)) discard; }' }));   // the floor runs on through the wheel houses, where one would see it from outside

  // the wheels stand on the road, which leans the other way under the body
  const road = new THREE.Group(), right = new Builder(), left = new Builder(), rolling = wheelMat(uSpin, WHEELS.hubY); road.rotation.x = RAKE; group.add(road);
  buildWheel(right); for (const [g, m] of right.parts) left.add(g, m, new THREE.Matrix4().makeScale(-1, 1, 1)); const geo = [left.build(), right.build()];
  const wheels = [0, 1, 2, 3].map(i => { // FL FR RL RR, like car.suspension
    const s = i % 2 ? 1 : -1, front = i < 2, hub = new THREE.Group(), b = new Builder(); hub.position.set(s * (front ? WHEELS.trackF : WHEELS.trackR), WHEELS.hubY, front ? AXLES.front : AXLES.rear); road.add(hub); mesh(geo[i % 2], rolling, hub); buildBrake(b, front, s); mesh(b, underMat, hub); return hub;
  });
  { const m = contact(); m.blendSrc = THREE.DstColorFactor; m.blendDst = THREE.ZeroFactor; const g = mesh(grid(2, 6, (u, v) => [lerp(-1.9, 1.9, u), 0.006, lerp(-3.3, 4.0, v)]), m, road); if (g.geometry.attributes.normal.array[1] < 0) m.side = THREE.BackSide; }
  const axle = new THREE.Group(); axle.position.set(0, WHEELS.hubY, AXLES.rear); road.add(axle); { const b = new Builder(); buildAxle(b); mesh(b, underMat, axle); }
  { const spare = mesh(geo[1], wheelMat({ value: 0.4 }, 9)); spare.position.set(0, 0.416, 2.413); spare.rotation.z = -Math.PI / 2; }

  const lit = { tail: 0, left: 0, right: 0, back: 0, stop: 0 }, y = [0, 0, 0, 0];
  function update(dt) {
    const k = dt ? 1 - Math.exp(-dt * 22) : 1, brake = clamp(car.brake * 4), blink = car.signal && Math.sin(ctx.time * TAU * 1.45) > 0 ? 1 : 0, go = (n, to) => { lit[n] += (to - lit[n]) * k; };   // a bulb takes a tenth of a second
    go('tail', car.lights ? 1 : 0); go('left', car.signal === -1 ? blink : brake); go('right', car.signal === 1 ? blink : brake); go('back', car.gearName === 'R' ? 1 : 0); go('stop', brake); lamps.uTail.value.set(lit.tail, lit.left, lit.right, lit.back); lamps.uStop.value = lit.stop;   // stop and turn share the bulb
    uSpin.value = -(car.wheelSpin % TAU); wheels[0].rotation.y = wheels[1].rotation.y = car.steer;
    for (let i = 0; i < 4; i++) { y[i] += (clamp(car.suspension[i], -0.10, 0.10) - y[i]) * k; wheels[i].position.y = WHEELS.hubY + y[i]; }
    axle.position.y = WHEELS.hubY + (y[2] + y[3]) / 2; axle.rotation.z = Math.atan2(y[3] - y[2], WHEELS.trackR * 2);
  }
  update(0); return { group, update };
}
