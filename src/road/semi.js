// A long-nosed conventional tractor with a raised-roof sleeper and a 53 ft dry van. Built from separate hard-edged volumes
// (hood, fenders, cab, sleeper) because that is what the eye checks when one comes past at 60 mph a few metres away.
// Vehicle space: −Z forward, origin on the ground under the middle, metres.
import { Builder, MAT } from './builder.js';

/** half ring of the hood: slab sides, a rolled shoulder and a slightly crowned top */
const hoodRing = (z, w, top, crown, r = 0.09) => ({ z, pts: [[0, 0.94], [w, 0.94], [w, top - r], [w - r * 0.3, top - r * 0.3], [w - r, top], [w * 0.45, top + crown * 0.75], [0.10, top + crown], [0, top + crown + 0.012]] });
/** half ring of cab and sleeper: sill, belt, window head, roof edge, crown */
const cabRing = (z, w, sill, belt, head, roof, rt, crown = 0.05) => ({ z, pts: [[0, sill], [w, sill], [w, belt], [w - (w - rt) * 0.55, head], [rt, roof], [rt * 0.6, roof + crown * 0.7], [0, roof + crown]] });

function tractor(b) {
  // ---- hood and radiator shell
  b.loft([hoodRing(-10.44, 0.51, 1.70, 0.045), hoodRing(-9.70, 0.62, 1.79, 0.06), hoodRing(-8.95, 0.77, 1.865, 0.065), hoodRing(-8.42, 0.90, 1.92, 0.06)], (i, j) => (j === 0 ? MAT.dark : MAT.paint));
  b.loft([hoodRing(-10.56, 0.50, 1.695, 0.05, 0.10), hoodRing(-10.43, 0.525, 1.725, 0.05, 0.10)].map(r => ({ z: r.z, pts: r.pts.map(([x, y]) => [x, y < 1 ? 0.76 : y]) })), () => MAT.chrome, MAT.chrome);
  b.box(-0.43, 0.83, -10.575, 0.43, 1.64, -10.55, MAT.grille);
  b.beam([0, 1.80, -10.44], [0, 1.965, -8.5], 0.022, 0.016, MAT.chrome);                         // hood hinge moulding
  b.box(-0.012, 1.76, -10.55, 0.012, 1.90, -10.50, MAT.chrome);                                  // ornament
  for (const y of [1.18, 1.27, 1.36]) b.mirrorBox(0.70, y, -9.18, 0.80, y + 0.035, -8.80, MAT.dark); // cooling louvres
  // ---- bumper: a rolled chrome channel swept back at the ends
  const xs = [-1.22, -1.17, -1.05, -0.6, 0, 0.6, 1.05, 1.17, 1.22], back = x => 0.20 * Math.pow(Math.max(0, Math.abs(x) - 0.85) / 0.37, 2);
  const roll = [[0.70, -0.52], [0.72, -0.62], [0.715, -0.66], [0.69, -0.685], [0.60, -0.695], [0.42, -0.695], [0.34, -0.68], [0.32, -0.65], [0.32, -0.55]];
  b.sheet(xs.map(x => roll.map(([y, z]) => [x, y, z - 10.08 + back(x)])), MAT.chrome, 50, true);
  b.box(-0.9, 0.38, -10.72, 0.9, 0.66, -10.60, MAT.dark);
  for (const s of [-1, 1]) {
    const S = p => [p[0] * s, p[1], p[2]], bar = (p, q, w, h, id) => b.beam(S(p), S(q), w, h, id);
    // ---- fender: swept over the wheel, with a turned-down lip, and a dark liner inside
    const R = 0.655, edge = [[0.50, 0], [0.80, 0.015], [1.08, 0.01], [1.17, -0.02], [1.205, -0.07], [1.21, -0.15]], arch = (k, list) => { const rows = []; for (let a = -14; a <= 196; a += 10) { const t = a * Math.PI / 180, c = Math.cos(t), n = Math.sin(t); rows.push(list.map(([x, d]) => S([x, 0.51 + n * (R + d) * 1.0 + k, -9.55 - c * (R + d) * (c < 0 ? 1.10 : 1.12)]))); } return rows; };
    b.sheet(arch(0, edge), MAT.paint, 40, s > 0); b.sheet(arch(-0.012, edge.slice(0, 5)), MAT.dark, 40, s < 0);
    // ---- lamp pod, turn signal, air cleaner, stack
    b.box(...(s > 0 ? [0.60, 0.845] : [-1.10, 0.845]), -10.60, ...(s > 0 ? [1.10, 1.135] : [-0.60, 1.135]), -10.36, MAT.chrome);
    b.box(...(s > 0 ? [0.625, 0.868] : [-1.075, 0.868]), -10.608, ...(s > 0 ? [1.075, 1.112] : [-0.625, 1.112]), -10.595, MAT.lens);
    b.box(...(s > 0 ? [1.08, 1.16] : [-1.15, 1.16]), -9.86, ...(s > 0 ? [1.15, 1.21] : [-1.08, 1.21]), -9.74, MAT.amber);
    b.lathe(1.075 * s, 1.30, -8.70, [[0.76, 0], [0.75, 0.10], [0.71, 0.155], [0.66, 0.175], [0.10, 0.175], [0.06, 0.16], [0, 0.12], [0, 0]], MAT.chrome, { axis: 'y', seg: 20 });
    bar([0.90, 1.45, -8.70], [1.02, 1.45, -8.70], 0.05, 0.04, MAT.chrome); bar([0.90, 1.88, -8.70], [1.02, 1.88, -8.70], 0.05, 0.04, MAT.chrome);
    b.lathe(1.10 * s, 0.95, -7.16, [[2.98, 0.055], [2.98, 0.068], [2.30, 0.068], [2.28, 0.066], [1.30, 0.066], [1.28, 0.098], [0.02, 0.098], [0, 0.09], [0, 0]], MAT.chrome, { axis: 'y', seg: 14 });
    // ---- west-coast mirrors on their tube frame, convex spot below
    b.box(...(s > 0 ? [1.31, 1.98] : [-1.51, 1.98]), -8.40, ...(s > 0 ? [1.51, 2.44] : [-1.31, 2.44]), -8.33, MAT.chrome); b.box(...(s > 0 ? [1.33, 1.77] : [-1.49, 1.77]), -8.39, ...(s > 0 ? [1.49, 1.94] : [-1.33, 1.94]), -8.33, MAT.trim);
    bar([0.95, 2.50, -8.14], [1.42, 2.50, -8.365], 0.022, 0.022, MAT.chrome); bar([0.97, 1.74, -8.22], [1.42, 1.74, -8.365], 0.022, 0.022, MAT.chrome); bar([1.42, 1.73, -8.365], [1.42, 2.51, -8.365], 0.020, 0.020, MAT.chrome);
    // ---- grab handles, door handle
    bar([1.02, 1.22, -7.20], [1.02, 2.10, -7.20], 0.026, 0.026, MAT.chrome); bar([0.965, 1.86, -7.52], [1.012, 1.86, -7.36], 0.02, 0.03, MAT.chrome);
    // ---- fuel tank with straps and steps, tool box, quarter fenders
    b.lathe(0.90 * s, 0.68, -7.86, [[0.72, 0], [0.72, 0.29], [0.68, 0.325], [-0.68, 0.325], [-0.72, 0.29], [-0.72, 0]], MAT.chrome, { axis: 'z', seg: 22 });
    for (const z of [-8.28, -7.44]) b.lathe(0.90 * s, 0.68, z, [[0.035, 0.32], [0.035, 0.334], [-0.035, 0.334], [-0.035, 0.32]], MAT.trim, { axis: 'z', seg: 22 });
    for (const y of [0.50, 0.86]) { const q = [1.10, y, -8.12, 1.29, y + 0.035, -7.62]; b.box(s > 0 ? q[0] : -q[3], q[1], q[2], s > 0 ? q[3] : -q[0], q[4], q[5], MAT.trim); }
    b.box(...(s > 0 ? [0.62, 0.40] : [-1.20, 0.40]), -6.98, ...(s > 0 ? [1.20, 0.92] : [-0.62, 0.92]), -6.02, MAT.chrome);
    const qf = []; for (let a = 60; a <= 190; a += 13) { const t = a * Math.PI / 180; qf.push([0.66, 1.24].map(x => S([x, 0.51 + Math.sin(t) * 0.60, -3.72 - Math.cos(t) * 0.60]))); } b.sheet(qf, MAT.chrome, 40, s > 0); b.sheet(qf, MAT.dark, 40, s < 0);
    // ---- sleeper window, shield between sleeper and trailer
    b.box(...(s > 0 ? [1.19, 2.02] : [-1.215, 2.02]), -6.22, ...(s > 0 ? [1.215, 2.36] : [-1.19, 2.36]), -5.80, MAT.trim); b.box(...(s > 0 ? [1.20, 2.045] : [-1.220, 2.045]), -6.195, ...(s > 0 ? [1.220, 2.335] : [-1.20, 2.335]), -5.825, MAT.glass);
    bar([0.94, 1.955, -8.475], [0.90, 2.63, -8.185], 0.035, 0.03, MAT.trim); bar([0.05, 1.99, -8.50], [0.55, 2.03, -8.482], 0.014, 0.018, MAT.trim); // windshield gasket, wiper
  }
  // ---- cab: near-vertical split windshield, flat doors
  const w = 0.98, rt = 0.90, cab = [cabRing(-8.46, w, 0.98, 1.88, 1.90, 1.93, rt, 0.03), cabRing(-8.17, w, 0.98, 1.88, 2.55, 2.64, rt), cabRing(-8.08, w, 0.98, 1.88, 2.57, 2.74, rt), cabRing(-8.02, w, 0.98, 1.88, 2.57, 2.76, rt), cabRing(-7.36, w, 0.98, 1.88, 2.57, 2.79, rt), cabRing(-6.98, w, 0.98, 1.88, 2.57, 2.79, rt)];
  b.loft(cab, (i, j) => (j === 0 ? MAT.dark : i === 0 && j >= 4 ? MAT.glass : (i === 0 || i === 3) && j === 2 ? MAT.glass : MAT.paint));
  b.beam([0, 1.96, -8.482], [0, 2.69, -8.165], 0.035, 0.03, MAT.trim); b.beam([-0.92, 1.955, -8.478], [0.92, 1.955, -8.478], 0.03, 0.03, MAT.trim);
  b.sheet([-1.0, -0.5, 0, 0.5, 1.0].map(x => [[2.75, -8.13], [2.70, -8.28], [2.595, -8.42]].map(([y, z]) => [x, y + 0.03 - 0.03 * x * x, z])), MAT.paint, 60, true);    // drop visor, both sides
  b.sheet([-1.0, -0.5, 0, 0.5, 1.0].map(x => [[2.75, -8.13], [2.70, -8.28], [2.595, -8.42]].map(([y, z]) => [x, y + 0.027 - 0.03 * x * x, z])), MAT.dark, 60, false);
  for (const x of [-0.72, -0.36, 0, 0.36, 0.72]) b.lathe(x, 2.785 + 0.03 * (1 - x * x), -8.10, [[0.06, 0], [0.055, 0.02], [0.02, 0.034], [0, 0.036]], MAT.amber, { axis: 'y', seg: 8 });
  b.lathe(-0.46, 2.88, -7.62, [[0.26, 0], [0.26, 0.05], [-0.10, 0.030], [-0.22, 0.045], [-0.26, 0.03], [-0.26, 0]], MAT.chrome, { axis: 'z', seg: 12 });       // air horn
  // ---- sleeper with its raised roof
  const W = 1.20, sl = (z, roof, r = 1.10, c = 0.05) => cabRing(z, W, 1.0, 1.9, roof - 0.16, roof, r, c);
  b.loft([sl(-7.03, 2.80, 1.06), sl(-6.98, 2.88), sl(-6.72, 3.34), sl(-6.44, 3.66), sl(-6.12, 3.82), sl(-5.62, 3.88), sl(-5.56, 3.86, 1.08)], (i, j) => (j === 0 ? MAT.dark : MAT.paint));
  b.mirrorBox(0.32, 3.02, -6.965, 0.85, 3.05, -6.90, MAT.trim);
  // ---- chassis
  b.box(-0.46, 0.70, -10.4, 0.46, 1.0, -2.6, MAT.dark); b.box(-0.9, 1.0, -4.9, 0.9, 1.13, -3.4, MAT.dark); b.box(-0.60, 0.35, -9.4, 0.60, 0.95, -8.5, MAT.dark);
  b.axle(1.03, -9.55, 0.51, 0.29).axle(0.96, -5.05, 0.51, 0.58, true).axle(0.96, -3.72, 0.51, 0.58, true);
  b.mirrorBox(0.66, 0.16, -2.95, 1.26, 0.98, -2.93, MAT.dark);
}

function trailer(b) {
  b.box(-1.295, 1.14, -5.32, 1.295, 4.08, 10.83, MAT.box);
  b.mirrorBox(1.18, 1.02, -5.30, 1.292, 1.15, 10.82, MAT.trim); b.box(-1.0, 0.98, -5.2, 1.0, 1.14, 10.7, MAT.dark);
  b.mirrorBox(1.14, 0.34, -0.6, 1.17, 1.04, 6.3, MAT.box);                                                    // side skirts
  b.mirrorBox(0.62, 0.30, -2.05, 0.74, 1.1, -1.9, MAT.trim); b.box(-1.1, 0.50, 10.62, 1.1, 0.60, 10.72, MAT.trim); b.mirrorBox(0.72, 0.5, 10.60, 0.82, 1.1, 10.70, MAT.trim);
  b.axle(0.96, 7.55, 0.51, 0.58, true).axle(0.96, 8.85, 0.51, 0.58, true); b.mirrorBox(0.66, 0.16, 9.55, 1.26, 0.98, 9.57, MAT.dark);
  for (const x of [-0.15, 0, 0.15]) b.box(x - 0.045, 3.99, 10.82, x + 0.045, 4.03, 10.845, MAT.red);
  b.mirrorBox(1.02, 0.99, 10.80, 1.2, 1.10, 10.85, MAT.red); b.mirrorBox(0.80, 0.99, 10.80, 0.98, 1.10, 10.85, MAT.red);
  for (const z of [-5.2, 2.6]) b.mirrorBox(1.29, 1.17, z, 1.305, 1.22, z + 0.1, MAT.amber);
}

export function semi() { const b = new Builder(); tractor(b); trailer(b); return b; }
