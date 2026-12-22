// Farm and small-town architecture. Each function returns a BufferGeometry with its origin on the ground at the
// footprint centre, front facing +Z. Walls run 1 m below ground so sloping sites never show daylight.
import { Geo } from './geo.js';
import { MAT } from './material.js';

const WHITE = [0.62, 0.61, 0.57], TRIM = [0.66, 0.65, 0.61], GALV = [0.50, 0.51, 0.52], CONC = [0.40, 0.385, 0.35], ROOF_DARK = [0.075, 0.07, 0.068], RED = [0.24, 0.035, 0.022], DARK = [0.03, 0.028, 0.026];
const BASE = -1;
let FAR = false; // while true, builders leave out everything smaller than a pixel at a kilometre
/** simplified version of a building for distant instances */
export function far(build) { FAR = true; try { return build(); } finally { FAR = false; } }

/** gable-roofed block. axis of the ridge: x. Returns wall top. */
function gable(g, cx, cz, L, W, h, pitch, wall, wcol, roof, rcol, over = 0.4) {
  const x0 = cx - L / 2, x1 = cx + L / 2, z0 = cz - W / 2, z1 = cz + W / 2, rise = W / 2 * pitch;
  g.use(wall, wcol);
  g.wall(x0, z1, x1, z1, BASE, h, x0); g.wall(x1, z0, x0, z0, BASE, h, x0);
  for (const [x, a, b] of [[x1, z1, z0], [x0, z0, z1]]) { g.wall(x, a, x, b, BASE, h, 0); g.poly([[x, h, a], [x, h, b], [x, h + rise, cz]], [[0, h], [W, h], [W / 2, h + rise]]); }
  slopes(g, cx, cz, L, [[W / 2, h], [0, h + rise]], roof, rcol, over); return h + rise;
}
/** roof planes for a symmetrical profile of [half-width, height] points from eave to ridge (gambrel roofs have three) */
function slopes(g, cx, cz, L, prof, roof, rcol, over = 0.4, th = 0.14) {
  const x0 = cx - L / 2 - over, x1 = cx + L / 2 + over; const p = prof.map(q => [...q]);
  const d = [p[0][0] - p[1][0], p[0][1] - p[1][1]], l = Math.hypot(...d); p[0][0] += d[0] / l * over; p[0][1] += d[1] / l * over; // eave overhang
  for (const s of [1, -1]) {
    let v = 0;
    for (let k = 0; k < p.length - 1; k++) {
      const [w0, y0] = p[k], [w1, y1] = p[k + 1], len = Math.hypot(w0 - w1, y1 - y0); g.use(roof, rcol);
      const a = [x0, y0 + th, cz + s * w0], b = [x1, y0 + th, cz + s * w0], c = [x1, y1 + th, cz + s * w1], e = [x0, y1 + th, cz + s * w1]; const u0 = [0, v], u1 = [x1 - x0, v], u2 = [x1 - x0, v + len], u3 = [0, v + len];
      if (s > 0) g.poly([a, b, c, e], [u0, u1, u2, u3]); else g.poly([b, a, e, c], [u1, u0, u3, u2]);
      if (FAR) { v += len; continue; }
      const lo = q => [q[0], q[1] - th, q[2]]; g.use(MAT.PLAIN, TRIM); // underside and fascia
      if (s > 0) g.poly([lo(b), lo(a), lo(e), lo(c)]); else g.poly([lo(a), lo(b), lo(c), lo(e)]);
      for (const [q, r, f] of [[b, c, s > 0], [a, e, s < 0]]) { if (f) g.poly([lo(q), lo(r), r, q]); else g.poly([lo(r), lo(q), q, r]); }
      if (k === 0) { if (s > 0) g.poly([lo(a), lo(b), b, a]); else g.poly([lo(b), lo(a), a, b]); }
      v += len;
    }
  }
}
/** framed window or door lying on a wall that faces +z (use push() to turn it) */
function window_(g, x, y, z, w, h, { frame = TRIM, mull = true } = {}) {
  g.use(MAT.GLASS, DARK); g.poly([[x - w / 2, y - h / 2, z + 0.012], [x + w / 2, y - h / 2, z + 0.012], [x + w / 2, y + h / 2, z + 0.012], [x - w / 2, y + h / 2, z + 0.012]]); if (FAR) return;
  const f = 0.1; g.use(MAT.PLAIN, frame); g.box(x, y + h / 2 + f / 2, z + 0.03, w + 2.6 * f, f * 1.2, 0.09); g.box(x, y - h / 2 - f / 2, z + 0.04, w + 2.6 * f, f, 0.12); g.box(x - w / 2 - f / 2, y, z + 0.025, f, h, 0.07); g.box(x + w / 2 + f / 2, y, z + 0.025, f, h, 0.07);
  if (mull) g.box(x, y, z + 0.02, w, 0.055, 0.05);
}

export function farmhouse() { // two-storey L-shaped house with a porch, c. 1915
  const g = new Geo(); const L = 10.5, W = 7.6, h = 5.7;
  gable(g, 0, 0, L, W, h, 0.82, MAT.SIDING, WHITE, MAT.SHINGLE, ROOF_DARK, 0.45);
  g.push(-2.4, 0, 5.2, Math.PI / 2); gable(g, 0, 0, 5.6, 5.4, h, 0.86, MAT.SIDING, WHITE, MAT.SHINGLE, ROOF_DARK, 0.4); g.pop(); // cross gable toward +z
  gable(g, 6.6, -1.1, 3.6, 5.0, 2.7, 0.5, MAT.SIDING, WHITE, MAT.SHINGLE, ROOF_DARK, 0.3); // kitchen lean-to
  g.use(MAT.CONCRETE, [0.24, 0.225, 0.2]); g.box(0, -0.35, 0, L + 0.12, 1.6, W + 0.12, 'b'); g.box(-2.4, -0.35, 5.2, 5.52, 1.6, 5.72, 'b');
  // windows
  for (const y of [1.9, 4.55]) { for (const x of [2.0, 4.1]) window_(g, x, y, W / 2, 0.85, 1.5); for (const x of [-3.7, -1.1]) window_(g, x, y, 8.0, 0.85, 1.5); }
  g.push(0, 0, 0, Math.PI); for (const y of [1.9, 4.55]) for (const x of [-3.6, -0.6, 3.2]) window_(g, x, y, W / 2, 0.85, 1.4); g.pop();
  g.push(0, 0, 0, Math.PI / 2); for (const x of [-1.6, 1.6]) window_(g, x, 4.55, L / 2, 0.85, 1.4); window_(g, 0, 7.1, L / 2, 0.6, 0.9); g.pop();
  g.push(0, 0, 0, -Math.PI / 2); for (const y of [1.9, 4.55]) for (const x of [-1.6, 1.6, 5.2]) window_(g, x, y, L / 2 - (x > 4 ? -0.05 : 0), 0.85, 1.4); g.pop();
  // porch in the angle of the L
  g.use(MAT.PLAIN, [0.30, 0.29, 0.27]); g.box(2.85, 0.25, 5.0, 4.8, 0.9, 2.5, 'b');
  g.use(MAT.SHINGLE, ROOF_DARK); g.poly([[0.3, 2.85, 6.55], [5.5, 2.85, 6.55], [5.5, 3.55, 3.8], [0.3, 3.55, 3.8]]); g.use(MAT.PLAIN, TRIM); g.box(2.9, 2.78, 6.5, 5.2, 0.24, 0.12); g.poly([[0.3, 2.7, 3.8], [5.5, 2.7, 3.8], [5.5, 2.7, 6.5], [0.3, 2.7, 6.5]]);
  g.poly([[5.5, 2.7, 6.55], [5.5, 2.7, 3.8], [5.5, 3.55, 3.8], [5.5, 2.85, 6.55]]);
  if (!FAR) for (const x of [0.7, 2.2, 3.7, 5.15]) g.box(x, 1.7, 6.1, 0.13, 2.0, 0.13);
  if (!FAR) g.box(2.9, 1.45, 6.1, 4.6, 0.07, 0.07); g.box(2.9, 0.85, 6.1, 4.6, 0.05, 0.05);
  window_(g, 1.1, 1.75, W / 2 + 0.01, 0.95, 2.1, { mull: false });
  g.use(MAT.CONCRETE, [0.19, 0.075, 0.05]); g.box(1.6, 8.9, -0.4, 0.62, 2.6, 0.62, 'b'); g.box(1.6, 10.22, -0.4, 0.78, 0.16, 0.78);
  return g.build();
}

export function ranchHouse() { // 1960s single-storey for town streets and newer farms
  const g = new Geo(); gable(g, 0, 0, 14, 8, 2.7, 0.36, MAT.SIDING, [0.42, 0.40, 0.34], MAT.SHINGLE, [0.11, 0.095, 0.085], 0.5);
  for (const x of [-5.2, -2.2, 1.6]) window_(g, x, 1.6, 4, 1.5, 1.1); window_(g, -0.4, 1.2, 4, 0.95, 2.05, { mull: false });
  g.use(MAT.PLAIN, TRIM); g.box(5, 1.15, 4.02, 2.9, 2.3, 0.06); g.push(0, 0, 0, Math.PI); for (const x of [-5, -1.5, 3.5]) window_(g, x, 1.6, 4, 1.2, 1.1); g.pop();
  return g.build();
}

/** gambrel barn; the instance's weathering decides how much red paint is left */
export function barn() {
  const g = new Geo(); const L = 19, W = 11.5, h = 4.6; const prof = [[W / 2, h], [W * 0.33, h + 3.9], [0, h + 5.9]];
  g.use(MAT.BOARD, RED); g.wall(-L / 2, W / 2, L / 2, W / 2, BASE, h, 0); g.wall(L / 2, -W / 2, -L / 2, -W / 2, BASE, h, 0);
  for (const s of [1, -1]) {
    const x = s * L / 2; g.use(MAT.BOARD, RED); g.wall(x, s * W / 2, x, -s * W / 2, BASE, h, 0);
    const pts = [[x, h, s * W / 2], [x, h, -s * W / 2], [x, prof[1][1], -s * prof[1][0]], [x, prof[2][1], 0], [x, prof[1][1], s * prof[1][0]]]; g.poly(pts, pts.map(p => [W / 2 - s * p[2], p[1]]));
    // big sliding doors with white X bracing, hay door under the peak
    g.push(x, 0, 0, s * Math.PI / 2); g.use(MAT.BOARD, RED.map(c => c * 0.8)); g.box(0, 1.75, 0.07, 3.8, 3.6, 0.1); g.use(MAT.PLAIN, WHITE);
    if (!FAR) for (const o of [-0.95, 0.95]) { g.box(o, 3.5, 0.14, 1.84, 0.14, 0.05); g.box(o, 0.1, 0.14, 1.84, 0.14, 0.05); g.box(o - 0.87, 1.8, 0.14, 0.14, 3.4, 0.05); g.box(o + 0.87, 1.8, 0.14, 0.14, 3.4, 0.05); g.bar([o - 0.85, 0.15, 0.14], [o + 0.85, 3.45, 0.14], 0.13, 0.04); g.bar([o + 0.85, 0.15, 0.15], [o - 0.85, 3.45, 0.15], 0.13, 0.04); }
    g.box(0, 3.72, 0.13, 7.8, 0.12, 0.1); g.use(MAT.PLAIN, DARK); g.box(0, 7.4, 0.03, 1.9, 2.0, 0.04); g.use(MAT.PLAIN, WHITE); g.box(0, 8.45, 0.06, 2.2, 0.14, 0.08); g.box(-1.02, 7.4, 0.06, 0.14, 2.1, 0.08); g.box(1.02, 7.4, 0.06, 0.14, 2.1, 0.08);
    if (!FAR) for (const o of [-3.6, 3.6]) window_(g, o, 2.0, 0, 0.7, 0.9); g.pop();
  }
  if (!FAR) for (const s of [0, Math.PI]) { g.push(0, 0, 0, s); for (const x of [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]) window_(g, x, 1.9, W / 2, 0.7, 0.8); g.pop(); }
  slopes(g, 0, 0, L, prof, MAT.CORR_V, [0.42, 0.42, 0.42], 0.5);
  // cupola
  g.use(MAT.BOARD, RED); g.box(0, h + 6.3, 0, 1.3, 1.5, 1.3, 'b'); g.use(MAT.CORR_V, GALV); const y = h + 7.05; for (const s of [0, 1, 2, 3]) { g.push(0, y, 0, s * Math.PI / 2); g.poly([[-0.85, 0, 0.85], [0.85, 0, 0.85], [0, 0.8, 0]]); g.pop(); }
  // lean-to along the back
  g.use(MAT.BOARD, RED); g.wall(L / 2 - 1, -W / 2 - 4, -L / 2 + 1, -W / 2 - 4, BASE, 2.5, 0); for (const s of [1, -1]) { const x = s * (L / 2 - 1), a = [x, BASE, -W / 2], b = [x, BASE, -W / 2 - 4], c = [x, 2.5, -W / 2 - 4], d = [x, 4.1, -W / 2]; const p = s > 0 ? [a, b, c, d] : [b, a, d, c]; g.poly(p, p.map(q => [q[2], q[1]])); }
  g.use(MAT.CORR_V, [0.42, 0.42, 0.42]); g.poly([[L / 2 - 0.7, 2.45, -W / 2 - 4.4], [-L / 2 + 0.7, 2.45, -W / 2 - 4.4], [-L / 2 + 0.7, 4.25, -W / 2], [L / 2 - 0.7, 4.25, -W / 2]]);
  return g.build();
}

export function machineShed() { // steel pole building
  const g = new Geo(); const L = 24, W = 14, h = 4.6; gable(g, 0, 0, L, W, h, 0.3, MAT.CORR_V, [0.50, 0.485, 0.43], MAT.CORR_V, [0.43, 0.44, 0.44], 0.25);
  g.use(MAT.CORR_V, [0.055, 0.10, 0.075]); g.wall(-L / 2, W / 2 + 0.03, L / 2, W / 2 + 0.03, BASE, 1.0, 0); g.wall(L / 2, -W / 2 - 0.03, -L / 2, -W / 2 - 0.03, BASE, 1.0, 0); g.wall(L / 2 + 0.03, W / 2, L / 2 + 0.03, -W / 2, BASE, 1, 0); g.wall(-L / 2 - 0.03, -W / 2, -L / 2 - 0.03, W / 2, BASE, 1, 0);
  g.use(MAT.CORR_V, [0.055, 0.10, 0.075]); g.box(-4, 2.1, W / 2 + 0.1, 6.4, 4.1, 0.08); g.use(MAT.PLAIN, [0.02, 0.02, 0.02]); g.box(4.2, 2.0, W / 2 + 0.05, 6, 4.0, 0.04); // one door open: black inside
  g.use(MAT.PLAIN, TRIM); g.box(0, 4.25, W / 2 + 0.12, 15, 0.16, 0.12); g.box(9.6, 1.1, W / 2 + 0.06, 0.95, 2.1, 0.05); g.box(L / 2 + 0.05, h / 2, W / 2 + 0.05, 0.15, h, 0.15); g.box(-L / 2 - 0.05, h / 2, W / 2 + 0.05, 0.15, h, 0.15);
  return g.build();
}

export function grainBin() { // 7.3 m corrugated bin, 5.6 m to the eave
  const g = new Geo(), r = 3.65, h = 5.6, seg = FAR ? 14 : 28; g.use(MAT.CONCRETE, CONC); g.lathe([[r + 0.25, BASE], [r + 0.25, 0.15], [r, 0.15]], seg, { flat: true });
  g.use(MAT.CORR_H, GALV); g.lathe([[r, 0.15], [r, h]], seg); g.use(MAT.PLAIN, [0.46, 0.47, 0.48]); g.lathe([[r + 0.13, h - 0.03], [0.45, h + 1.95]], seg, { flat: true }); g.lathe([[0.42, h + 1.85], [0.42, h + 2.2], [0, h + 2.4]], 12);
  if (FAR) return g.build();
  for (let k = 0; k < seg; k += 2) { const a = k / seg * 6.2832, c = Math.cos(a), s = Math.sin(a); g.bar([c * (r + 0.03), 0.2, s * (r + 0.03)], [c * (r + 0.03), h, s * (r + 0.03)], 0.07); g.bar([c * (r + 0.1), h + 0.02, s * (r + 0.1)], [c * 0.5, h + 1.97, s * 0.5], 0.05); }
  g.use(MAT.PLAIN, [0.40, 0.41, 0.41]); g.box(0, 1.35, r + 0.02, 0.9, 1.9, 0.12); for (const x of [-0.95, -0.55]) g.bar([x, 0.3, r + 0.18], [x, h + 0.3, r + 0.18], 0.04); for (let y = 0.6; y < h; y += 0.4) g.bar([-0.95, y, r + 0.18], [-0.55, y, r + 0.18], 0.03);
  return g.build();
}
export function silo() { // concrete stave silo with a steel dome
  const g = new Geo(), r = 2.45, h = 14; g.use(MAT.CONCRETE, [0.36, 0.35, 0.325]); g.lathe([[r, BASE], [r, h]], 24); g.use(MAT.PLAIN, GALV); const d = []; for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI / 2; d.push([Math.cos(a) * (r + 0.06), h + Math.sin(a) * 1.9]); } g.lathe(d, 24);
  g.use(MAT.PLAIN, [0.25, 0.22, 0.2]); for (let y = 0.7; y < h; y += 0.75) g.lathe([[r + 0.025, y], [r + 0.025, y + 0.05]], 24); g.use(MAT.PLAIN, [0.42, 0.42, 0.41]); g.box(r + 0.25, h / 2, 0, 0.6, h, 0.7, 'b'); return g.build();
}
export function propaneTank() {
  const g = new Geo(); g.use(MAT.PLAIN, WHITE); g.push(0, 0.95, 0, 0, 0, Math.PI / 2); g.lathe([[0, -1.6], [0.3, -1.55], [0.48, -1.35], [0.5, -1.2], [0.5, 1.2], [0.48, 1.35], [0.3, 1.55], [0, 1.6]], 14); g.pop(); g.use(MAT.CONCRETE, CONC); g.box(-0.9, 0, 0, 0.25, 1.1, 0.8, 'b'); g.box(0.9, 0, 0, 0.25, 1.1, 0.8, 'b'); return g.build();
}
export function yardPole() { // 8 m pole, lamp on an arm at (1.3, 7.6, 0)
  const g = new Geo(); g.use(MAT.WOOD, [0.17, 0.14, 0.115]); g.tube([0, BASE, 0], [0, 8, 0], 0.13, 0.09, 7, true); g.use(MAT.PLAIN, GALV); g.tube([0.05, 7.2, 0], [1.3, 7.75, 0], 0.025, 0.025, 5); g.lathe([[0.1, 7.7], [0.12, 7.9], [0, 7.95]], 8); g.push(1.3, -0.1, 0); g.lathe([[0.17, 7.7], [0.1, 7.88], [0, 7.92]], 10); g.use(MAT.LAMP, [1, 0.7, 0.4]); g.lathe([[0, 7.56], [0.12, 7.62], [0.15, 7.7]], 10); g.pop(); return g.build();
}
export function stockTank() { const g = new Geo(); g.use(MAT.CORR_H, GALV); g.lathe([[1.5, -0.4], [1.5, 0.62]], 24); g.lathe([[1.45, 0.62], [1.45, 0.45]], 24, { flat: true }); g.use(MAT.PLAIN, GALV); g.lathe([[1.52, 0.6], [1.48, 0.66], [1.43, 0.6]], 24); g.use(MAT.WATER, DARK); g.lathe([[1.46, 0.5], [0, 0.5001]], 24, { flat: true }); return g.build(); }

/** round bale lying on its side; axis along x, 1.5 m diameter. */
export function bale() {
  const g = new Geo(), r = 0.76, w = 0.62, col = [0.34, 0.265, 0.125]; g.push(0, r - 0.05, 0, 0, 0, Math.PI / 2);
  g.use(MAT.HAY, col); // rolled strands run around the bale
  const seg = 28; g.lathe([[r - 0.07, -w + 0.0], [r, -w + 0.09], [r + 0.015, 0], [r, w - 0.09], [r - 0.07, w]], seg);
  for (let k = 0; k < g.p.length; k += 3) { const y = g.p[k + 1]; if (y < 0.1) g.p[k + 1] = 0.1 + (y - 0.1) * 0.25; } // sits flat on the stubble
  for (const s of [-1, 1]) { g.use(MAT.HAY_END, col.map(c => c * 1.1)); const c = g.vert(0, s * (w - 0.03), 0, 0, s, 0, 0, 0), b = g.p.length / 3; for (let k = 0; k <= seg; k++) { const a = k / seg * 6.2832, R = r - 0.065; g.vert(Math.cos(a) * R, s * w, Math.sin(a) * R, 0, s, 0, Math.cos(a) * R, Math.sin(a) * R); } for (let k = 0; k < seg; k++) s > 0 ? g.i.push(c, b + k + 1, b + k) : g.i.push(c, b + k, b + k + 1); }
  g.pop(); return g.build();
}

export function elevator() { // concrete country grain elevator, ~52 m to the top of the headhouse
  const g = new Geo(), r = 4.1, h = 37; g.use(MAT.CONCRETE, [0.47, 0.46, 0.425]);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { g.push((i - 2) * r * 1.98, 0, s * r * 0.98); g.lathe([[r, BASE], [r, h]], 20); g.pop(); }
  g.box(0, h + 0.4, 0, r * 10, 0.8, r * 4, ''); g.box(-r * 1.2, h + 3.2, 0, r * 7.2, 5.2, 4.6, 'b'); g.box(r * 3.2, h + 8, 0, 8.5, 16, 8.5, 'b'); g.box(r * 3.2, h + 16.2, 0, 9.1, 0.5, 9.1);
  g.use(MAT.GLASS, DARK); for (let i = 0; i < 6; i++) for (const s of [0, Math.PI]) { g.push(0, 0, 0, s); const x = s ? 1 : -1; g.poly([[x * (r * 1.2) - 12 + i * 4.4, h + 3, 2.33], [x * r * 1.2 - 10.9 + i * 4.4, h + 3, 2.33], [x * r * 1.2 - 10.9 + i * 4.4, h + 4.6, 2.33], [x * r * 1.2 - 12 + i * 4.4, h + 4.6, 2.33]]); g.pop(); }
  for (const a of [0, 1, 2, 3]) { g.push(r * 3.2, 0, 0, a * Math.PI / 2); for (const y of [h + 4, h + 9, h + 13]) g.poly([[-0.6, y, 4.27], [0.6, y, 4.27], [0.6, y + 1.5, 4.27], [-0.6, y + 1.5, 4.27]]); g.pop(); }
  g.use(MAT.CORR_V, [0.45, 0.45, 0.44]); g.box(0, 3.4, r * 2 + 4, 16, 8.8, 7.5, 'b'); g.use(MAT.PLAIN, [0.02, 0.02, 0.02]); g.box(-3, 2.4, r * 2 + 7.8, 4.4, 4.8, 0.06); g.box(4, 2.4, r * 2 + 7.8, 4.4, 4.8, 0.06);
  // steel annex bins and the leg that feeds them
  g.use(MAT.CORR_H, GALV); for (const x of [-32, -47]) { g.push(x, 0, 1); g.use(MAT.CORR_H, GALV); g.lathe([[6.6, BASE], [6.6, 13]], 28); g.use(MAT.PLAIN, [0.46, 0.47, 0.48]); g.lathe([[6.8, 13], [0.6, 16.6], [0, 16.8]], 28, { flat: true }); g.pop(); }
  g.use(MAT.PLAIN, [0.45, 0.45, 0.44]); g.bar([-r * 4, h + 3, 0], [-32, 17.6, 1], 0.9); g.bar([-32, 17.8, 1], [-47, 17.8, 1], 0.8, 1.1);
  return g.build();
}
export function waterTower() { // multi-leg "tin man", 40 m
  const g = new Geo(), W = [0.60, 0.62, 0.63]; const H = 29, R = 4.6; g.use(MAT.PLAIN, W); const prof = [[0.9, H - 4.2]]; for (let k = 1; k <= 7; k++) { const a = -Math.PI / 2 + k / 7 * Math.PI / 2; prof.push([Math.cos(a) * R + 0.0, H + Math.sin(a) * 3.2 - 0.2]); } prof.push([R, H + 5]); g.lathe(prof, 28); g.lathe([[R + 0.25, H + 5], [0.3, H + 7.6], [0.18, H + 8.2], [0, H + 8.3]], 28, { flat: true });
  g.lathe([[R, H + 0.1], [R + 0.95, H + 0.1], [R + 0.95, H + 0.25], [R, H + 0.25]], 28, { flat: true }); g.lathe([[R + 0.93, H + 1.1], [R + 0.93, H + 1.2]], 28); g.lathe([[R + 0.93, H + 0.65], [R + 0.93, H + 0.7]], 28);
  g.tube([0, BASE, 0], [0, H - 3.5, 0], 0.65, 0.65, 14); const n = 6; const at = (k, y) => { const a = k / n * 6.2832, q = R + (H - y) * 0.09; return [Math.cos(a) * q, y, Math.sin(a) * q]; };
  for (let k = 0; k < n; k++) { g.tube(at(k, BASE), at(k, H), 0.27, 0.27, 8); for (const y of [9.7, 19.3]) g.bar(at(k, y), at(k + 1, y), 0.22); for (const [a, b] of [[0, 9.7], [9.7, 19.3], [19.3, H]]) { g.bar(at(k, a), at(k + 1, b), 0.05); g.bar(at(k + 1, a), at(k, b), 0.05); } }
  return g.build();
}
export function shopFront() { // false-front main-street block
  const g = new Geo(); gable(g, 0, 0, 16, 10, 3.6, 0.25, MAT.CORR_V, [0.43, 0.42, 0.4], MAT.CORR_V, [0.4, 0.4, 0.4], 0.1); g.push(0, 0, 0, Math.PI / 2); g.use(MAT.CONCRETE, [0.22, 0.10, 0.07]); g.box(0, 2.0, 8.1, 10.2, 6.6, 0.3, 'b'); window_(g, -2.8, 1.7, 8.25, 3.0, 1.9); window_(g, 2.8, 1.7, 8.25, 3.0, 1.9); window_(g, 0, 1.4, 8.25, 1.1, 2.3); g.pop(); return g.build();
}

// ---------------------------------------------------------------- windmill, pumpjack, wind turbine hub, pivot tower, gate
/** Aermotor-style wheel and tail. origin = the tower top; wheel axis +z. part 1 = spins with the wind */
export function windmillHead() {
  const g = new Geo(); const Z = 0.42, R = 1.5; g.use(MAT.CORR_V, [0.45, 0.45, 0.45]);
  g.use(MAT.PLAIN, [0.42, 0.42, 0.41], 0); g.box(0, 0.1, 0.05, 0.24, 0.42, 0.55); // gearbox
  g.use(MAT.PLAIN, [0.40, 0.41, 0.41], 1);
  for (let k = 0; k < 18; k++) { // curved, pitched blades
    const a = k / 18 * 6.2832, a1 = a + 0.27, tw = 0.2; const q = (r, t, z) => [Math.cos(t) * r, Math.sin(t) * r + 0.12, Z + z];
    const A = q(0.52, a, 0.07), B = q(0.52, a1, -0.07), C = q(R, a1 + 0.02, -tw), D = q(R, a, tw * 0.6); g.poly([A, B, C, D]); g.poly([B, A, D, C]);
  }
  for (const r of [0.6, 1.32]) for (let k = 0; k < 18; k++) { const a = k / 18 * 6.2832, b = (k + 1) / 18 * 6.2832; g.bar([Math.cos(a) * r, Math.sin(a) * r + 0.12, Z - 0.05], [Math.cos(b) * r, Math.sin(b) * r + 0.12, Z - 0.05], 0.03); }
  for (let k = 0; k < 6; k++) { const a = k / 6 * 6.2832; g.bar([0, 0.12, Z], [Math.cos(a) * 1.3, Math.sin(a) * 1.3 + 0.12, Z - 0.05], 0.035); } g.push(0, 0.12, Z, 0, Math.PI / 2); g.lathe([[0.1, -0.1], [0.1, 0.12], [0, 0.16]], 10); g.pop();
  g.use(MAT.PLAIN, [0.42, 0.42, 0.41], 0); g.bar([0, 0.2, 0], [0, 0.35, -2.1], 0.05); g.bar([0, -0.1, 0], [0, 0.1, -2.1], 0.04); // tail bones and vane
  const V = [[0, -0.12, -1.5], [0, -0.35, -2.75], [0, 0.85, -2.75], [0, 0.55, -1.5]]; g.use(MAT.PLAIN, [0.36, 0.10, 0.07]); g.poly(V); g.poly([V[1], V[0], V[3], V[2]]);
  return g.build();
}
/** Conventional beam pump. parts: 0 static, 1 walking beam (pivots at PJ.beam), 2 crank (turns at PJ.crank), 3 pitman */
export const PJ = { beam: [0, 5.35, 0], crank: [0, 2.35, 2.9], rTail: 2.9, throw: 0.95, pit: 3.0 };
export function pumpjack() {
  const g = new Geo(), C = [0.055, 0.06, 0.06], Y = [0.42, 0.24, 0.02]; const [, by] = PJ.beam, [, cy, cz] = PJ.crank;
  g.use(MAT.CONCRETE, CONC, 0); g.box(0, -0.2, 1.0, 2.6, 0.9, 8.0, 'b'); g.use(MAT.RUST, C); for (const s of [-1, 1]) g.bar([s * 0.55, 0.42, -2.2], [s * 0.55, 0.42, 4.7], 0.22, 0.32);
  for (const s of [-1, 1]) { g.bar([s * 0.95, 0.4, -1.1], [s * 0.12, by - 0.2, 0], 0.2); g.bar([s * 0.95, 0.4, 1.1], [s * 0.12, by - 0.2, 0], 0.2); g.bar([s * 0.72, 1.8, -0.75], [s * 0.72, 1.8, 0.75], 0.1); } g.box(0, by - 0.12, 0, 0.7, 0.22, 0.5); g.bar([-0.7, 1.8, 0.75], [0.7, 1.8, 0.75], 0.1);
  g.box(0, 1.5, cz, 0.9, 1.9, 1.3); g.box(0, 0.95, 4.35, 0.75, 0.9, 0.9); g.use(MAT.RUST, Y); g.box(0.68, 1.35, 3.75, 0.1, 1.2, 1.9); // gearbox, motor, belt guard
  g.use(MAT.RUST, C, 1); g.box(0, by + 0.22, 0.0, 0.32, 0.55, 6.1); g.box(0, by + 0.1, PJ.rTail, 1.3, 0.25, 0.25);
  // horsehead: arc centred on the beam pivot
  g.use(MAT.RUST, Y); { const R = 3.75, seg = 7, a0 = -0.40, a1 = 0.36, w = 0.17; const at = (r, a) => [by + 0.1 + Math.sin(a) * r, -Math.cos(a) * r]; for (let k = 0; k < seg; k++) { const p = a0 + (a1 - a0) * k / seg, q = a0 + (a1 - a0) * (k + 1) / seg; const [y0, z0] = at(R, p), [y1, z1] = at(R, q); const inn = a => { const t = (a - a0) / (a1 - a0); return [by + 0.02 + t * 0.55, -2.75 - 0.15 * Math.sin(t * 3.1)]; }; const [yi0, zi0] = inn(p), [yi1, zi1] = inn(q); g.poly([[-w, y1, z1], [w, y1, z1], [w, y0, z0], [-w, y0, z0]]); g.poly([[w, y0, z0], [w, y1, z1], [w, yi1, zi1], [w, yi0, zi0]]); g.poly([[-w, y1, z1], [-w, y0, z0], [-w, yi0, zi0], [-w, yi1, zi1]]); } }
  g.use(MAT.RUST, C, 2); for (const s of [-1, 1]) { g.bar([s * 0.62, cy, cz], [s * 0.62, cy + 1.35, cz], 0.14, 0.34); g.use(MAT.RUST, Y); g.box(s * 0.78, cy + 0.95, cz, 0.22, 1.15, 1.35); g.use(MAT.RUST, C); }
  g.use(MAT.RUST, C, 3); for (const s of [-1, 1]) g.bar([s * 0.92, 0, 0], [s * 0.6, PJ.pit, 0], 0.09); // pitman arm in its own frame: foot at the crank pin
  g.use(MAT.PLAIN, [0.35, 0.35, 0.35], 4); g.tube([0, 1.2, -3.72], [0, 4.6, -3.72], 0.02, 0.02, 5); g.box(0, 3.2, -3.72, 0.35, 0.12, 0.12); // bridle and polished rod, moves up and down
  g.use(MAT.RUST, [0.2, 0.2, 0.2], 0); g.tube([0, -0.5, -3.72], [0, 1.25, -3.72], 0.13, 0.1, 8, true); g.tube([-0.5, 0.75, -3.72], [0.5, 0.75, -3.72], 0.06, 0.06, 6);
  return g.build();
}
export function oilTank() { const g = new Geo(); g.use(MAT.CORR_V, [0.33, 0.30, 0.24]); g.use(MAT.PLAIN, [0.33, 0.30, 0.23]); g.lathe([[1.85, -0.5], [1.85, 4.6]], 24); g.lathe([[1.9, 4.6], [0.2, 5.0], [0, 5.02]], 24, { flat: true }); g.use(MAT.PLAIN, [0.3, 0.28, 0.24]); g.tube([1.95, 0.2, 0.3], [1.95, 5.2, 0.3], 0.04, 0.04, 4); g.tube([1.95, 0.2, -0.3], [1.95, 5.2, -0.3], 0.04, 0.04, 4); for (let y = 0.5; y < 5; y += 0.45) g.bar([1.95, y, -0.3], [1.95, y, 0.3], 0.03); return g.build(); }
export function pivotTower() { // drive tower wheels of a centre pivot (the steelwork is drawn with lines)
  const g = new Geo(); for (const s of [-1, 1]) { g.push(0, 0.62, s * 2.05, 0, 0, Math.PI / 2); g.use(MAT.PLAIN, [0.022, 0.021, 0.02]); g.lathe([[0.36, -0.14], [0.58, -0.15], [0.64, -0.07], [0.64, 0.07], [0.58, 0.15], [0.36, 0.14]], 18, { flat: true }); g.use(MAT.PLAIN, GALV); g.lathe([[0.1, -0.05], [0.37, -0.1], [0.37, 0.1], [0.1, 0.05]], 14, { flat: true }); g.pop(); } g.use(MAT.PLAIN, GALV); g.bar([0, 0.72, -2.1], [0, 0.72, 2.1], 0.16, 0.12); g.box(0, 0.95, 0.2, 0.3, 0.35, 0.6); return g.build();
}
export function tubeGate() { // 4.9 m tubular farm gate, hinged at x = -2.45
  const g = new Geo(); g.use(MAT.PLAIN, [0.10, 0.17, 0.11]); const x0 = -2.4, x1 = 2.4; for (const y of [0.32, 0.5, 0.68, 0.88, 1.1, 1.32]) g.tube([x0, y, 0], [x1, y, 0], 0.021, 0.021, 6); for (const x of [x0, -0.8, 0.8, x1]) g.tube([x, 0.3, 0], [x, 1.34, 0], 0.022, 0.022, 6); return g.build();
}

// ---------------------------------------------------------------- roadside line
export const POLE = { H: 10.6, arm: 9.75, half: 1.15, top: 10.9, neutral: 8.35 };
/** 3-phase distribution pole; crossarm along x. attachment points: (±half, arm+.28), (0, top), neutral */
export function powerPole(transformer) {
  const g = new Geo(); g.use(MAT.WOOD, [0.185, 0.15, 0.12]); g.tube([0, BASE, 0], [0, POLE.H, 0], 0.165, 0.105, 10, true);
  g.use(MAT.WOOD, [0.22, 0.185, 0.15]); g.box(0, POLE.arm, 0.14, 2.6, 0.115, 0.095); g.use(MAT.PLAIN, [0.30, 0.30, 0.29]);
  for (const s of [-1, 1]) { g.bar([s * 0.75, POLE.arm - 0.04, 0.17], [0, POLE.arm - 0.7, 0.13], 0.035, 0.012); }
  const ins = (x, y, z) => { g.use(MAT.PLAIN, [0.13, 0.12, 0.12]); g.tube([x, y, z], [x, y + 0.12, z], 0.012, 0.012, 5); g.use(MAT.PLAIN, [0.32, 0.33, 0.34]); g.lathe([[0.035, 0], [0.075, 0.015], [0.04, 0.05], [0.07, 0.07], [0.035, 0.11], [0.055, 0.13], [0, 0.17]].map(q => [q[0], q[1] + y + 0.09]), 10); };
  ins(-POLE.half, POLE.arm + 0.05, 0.14); ins(POLE.half, POLE.arm + 0.05, 0.14); ins(0, POLE.H, 0); g.use(MAT.PLAIN, [0.3, 0.3, 0.3]); g.box(0.13, POLE.neutral, 0, 0.12, 0.09, 0.07);
  g.use(MAT.PLAIN, [0.10, 0.085, 0.07]); g.tube([0.03, -0.5, 0.155], [0.02, POLE.neutral, 0.125], 0.006, 0.006, 4); // ground wire
  g.use(MAT.PLAIN, [0.55, 0.55, 0.52]); g.box(-0.02, 1.75, 0.158, 0.09, 0.13, 0.008);
  if (transformer) {
    g.push(-0.36, 7.75, 0.05); g.use(MAT.PLAIN, [0.30, 0.315, 0.32]); g.lathe([[0, -0.5], [0.2, -0.5], [0.225, -0.46], [0.225, 0.42], [0.24, 0.42], [0.24, 0.47], [0.12, 0.55], [0, 0.56]], 18); g.use(MAT.PLAIN, [0.14, 0.07, 0.05]); g.lathe([[0.03, 0.55], [0.055, 0.6], [0.03, 0.66], [0.055, 0.71], [0.03, 0.77], [0, 0.82]], 8); g.use(MAT.PLAIN, [0.28, 0.28, 0.28]); g.box(0.24, 0.25, 0, 0.12, 0.06, 0.16); g.box(0.24, -0.25, 0, 0.12, 0.06, 0.16); g.use(MAT.PLAIN, [0.05, 0.05, 0.05]); g.tube([0, 0.8, 0], [0.3, 1.9, 0.1], 0.008, 0.008, 4); g.pop();
    g.use(MAT.PLAIN, [0.34, 0.33, 0.32]); g.tube([-0.62, POLE.arm - 0.5, 0.2], [-0.52, POLE.arm - 0.02, 0.2], 0.035, 0.03, 6); // fused cutout
  }
  return g.build();
}
export function tPost() { // 1.5 m of studded steel T showing, white tip
  const g = new Geo(), h = 1.50; const seg = (y0, y1, c) => { g.use(MAT.PLAIN, c); g.box(0, (y0 + y1) / 2, 0.0, 0.036, y1 - y0, 0.006); g.box(0, (y0 + y1) / 2, -0.018, 0.005, y1 - y0, 0.034); }; seg(-0.4, h - 0.13, [0.055, 0.085, 0.055]); seg(h - 0.13, h, [0.55, 0.55, 0.52]);
  g.use(MAT.PLAIN, [0.055, 0.085, 0.055]); for (let y = 0.25; y < h - 0.15; y += 0.107) g.box(0, y, 0.006, 0.013, 0.013, 0.009); return g.build();
}
export function woodPost() { const g = new Geo(); g.use(MAT.WOOD, [0.25, 0.20, 0.155]); g.tube([0, -0.4, 0], [0.01, 1.52, 0], 0.07, 0.062, 8, true); return g.build(); }
export function bracePost() { const g = new Geo(); g.use(MAT.WOOD, [0.23, 0.185, 0.145]); g.tube([0, -0.4, 0], [0, 1.72, 0], 0.1, 0.092, 9, true); return g.build(); }
export function braceRail() { const g = new Geo(); g.use(MAT.WOOD, [0.19, 0.165, 0.14]); g.tube([0, 1.12, 0], [0, 1.12, 2.4], 0.05, 0.05, 7); return g.build(); }
