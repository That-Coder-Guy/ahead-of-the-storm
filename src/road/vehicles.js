// Procedural traffic: sedan, crossover, pickup and tractor-trailer. Bodies are lofted through cross-sections along the
// length, so roof, glass and shoulders flow into each other; lamps, grille and shut lines are projected on in the shader.
// Vehicle space: −Z forward, origin on the ground under the middle, metres.
import * as THREE from 'three';

import { Builder, MAT } from './builder.js';
import { semi } from './semi.js';

/** Cross-section of a car. w: widest half width, yb: sill, belt/wb: shoulder, re/wt: roof (or bonnet) edge, yt: crown of the roof */
function sect(z, w, yb, belt, yt, o = {}) {
  const wb = o.wb ?? w - 0.045, wt = o.wt ?? wb - 0.16, re = o.re ?? belt + (yt - belt) * 0.62, cab = !!o.cab, y1 = yb + (belt - yb) * 0.42, y2 = yb + (belt - yb) * 0.74;
  const g0 = cab ? [wb - 0.035, belt + 0.02] : [wb - 0.03, belt + (re - belt) * 0.3], g1 = cab ? [wt + 0.028, re - 0.045] : [wb - 0.085, belt + (re - belt) * 0.75];
  return { z, tag: o.tag, pts: [[0, yb], [w - 0.17, yb], [w - 0.035, yb + 0.06], [w, y1], [w - 0.008, y2], [wb, belt], g0, g1, [wt, re], [wt * 0.55, yt - (yt - re) * 0.22], [0, yt]] };
}
const carIds = sections => (i, j) => {
  const a = sections[i], b = sections[i + 1];
  if (j === 0) return MAT.dark; if (j === 1) return MAT.trim;
  if (a.tag === 'ws' && j >= 8) return MAT.glass; if (a.tag === 'bl' && j >= 8) return MAT.glass;
  if (j === 6 && (a.tag === 'ws' || a.tag === 'side' || a.tag === 'bl') && b.tag !== 'end') return MAT.glass;
  if ((j === 5 || j === 6) && a.tag === 'pillar') return MAT.trim; if (j === 5 && ['ws', 'side', 'bl'].includes(a.tag)) return MAT.trim;
  return MAT.paint;
};
const mirrors = (b, x, y, z, s = 1) => b.mirrorBox(x, y, z, x + 0.17 * s, y + 0.13 * s, z + 0.09 * s, MAT.paint).mirrorBox(x + 0.012, y + 0.012, z + 0.085 * s, x + 0.158 * s, y + 0.118 * s, z + 0.094 * s, MAT.chrome);

function sedan() {
  const b = new Builder(), C = { cab: true }, S = [
    sect(-2.44, 0.58, 0.32, 0.56, 0.63), sect(-2.37, 0.76, 0.23, 0.64, 0.72), sect(-2.18, 0.865, 0.185, 0.735, 0.80), sect(-1.75, 0.905, 0.17, 0.83, 0.90), sect(-1.2, 0.915, 0.17, 0.90, 0.975), sect(-1.02, 0.917, 0.17, 0.915, 1.0, { tag: 'cowl' }),
    sect(-0.92, 0.918, 0.17, 0.92, 1.02, { ...C, wt: 0.80, re: 0.99, tag: 'ws' }), sect(-0.18, 0.92, 0.17, 0.935, 1.405, { ...C, wt: 0.60, re: 1.345, tag: 'side' }), sect(0.12, 0.92, 0.17, 0.94, 1.447, { ...C, wt: 0.60, re: 1.383, tag: 'pillar' }),
    sect(0.21, 0.92, 0.17, 0.94, 1.45, { ...C, wt: 0.60, re: 1.386, tag: 'side' }), sect(0.75, 0.918, 0.17, 0.95, 1.425, { ...C, wt: 0.585, re: 1.36, tag: 'side' }), sect(1.12, 0.915, 0.175, 0.955, 1.375, { ...C, wt: 0.565, re: 1.312, tag: 'bl' }),
    sect(1.86, 0.905, 0.19, 0.965, 1.075, { ...C, wt: 0.72, re: 1.05, tag: 'end' }), sect(2.02, 0.90, 0.20, 0.965, 1.055), sect(2.32, 0.865, 0.24, 0.93, 1.04), sect(2.42, 0.80, 0.30, 0.84, 0.95), sect(2.46, 0.70, 0.36, 0.74, 0.80)];
  b.loft(S, carIds(S)); mirrors(b, 0.90, 0.93, -0.72);
  b.box(-0.62, 0.18, -1.95, 0.62, 0.62, 1.9, MAT.dark); b.axle(0.80, -1.47, 0.335, 0.215).axle(0.80, 1.38, 0.335, 0.215);
  b.mirrorBox(0.40, 0.19, 2.40, 0.50, 0.25, 2.47, MAT.chrome);
  return b;
}
function crossover() {
  const b = new Builder(), C = { cab: true }, S = [
    sect(-2.34, 0.62, 0.38, 0.74, 0.86), sect(-2.27, 0.79, 0.28, 0.83, 0.94), sect(-2.08, 0.89, 0.24, 0.92, 1.01), sect(-1.65, 0.925, 0.23, 0.99, 1.07), sect(-1.24, 0.935, 0.23, 1.03, 1.115, { tag: 'cowl' }),
    sect(-1.14, 0.936, 0.23, 1.035, 1.13, { ...C, wt: 0.82, re: 1.10, tag: 'ws' }), sect(-0.46, 0.94, 0.23, 1.05, 1.61, { ...C, wt: 0.655, re: 1.545, tag: 'side' }), sect(0.02, 0.94, 0.23, 1.06, 1.675, { ...C, wt: 0.665, re: 1.605, tag: 'pillar' }), sect(0.12, 0.94, 0.23, 1.06, 1.68, { ...C, wt: 0.665, re: 1.61, tag: 'side' }),
    sect(0.98, 0.94, 0.23, 1.075, 1.665, { ...C, wt: 0.655, re: 1.595, tag: 'pillar' }), sect(1.08, 0.94, 0.23, 1.075, 1.66, { ...C, wt: 0.65, re: 1.59, tag: 'side' }), sect(1.72, 0.93, 0.24, 1.10, 1.61, { ...C, wt: 0.62, re: 1.545, tag: 'bl' }), sect(2.10, 0.915, 0.27, 1.12, 1.17, { ...C, wt: 0.74, re: 1.155, tag: 'end' }), sect(2.22, 0.89, 0.30, 1.05, 1.10), sect(2.30, 0.80, 0.38, 0.85, 0.95)];
  b.loft(S, carIds(S)); mirrors(b, 0.92, 1.05, -0.92, 1.1);
  b.mirrorBox(0.585, 1.60, -0.25, 0.615, 1.672, 1.45, MAT.trim); b.box(-0.62, 0.22, -1.9, 0.62, 0.72, 1.85, MAT.dark); b.axle(0.81, -1.40, 0.365, 0.235).axle(0.81, 1.35, 0.365, 0.235);
  return b;
}
function pickup() {
  const b = new Builder(), C = { cab: true }, S = [
    sect(-2.93, 0.86, 0.46, 0.98, 1.10, { wt: 0.78 }), sect(-2.86, 0.95, 0.36, 1.04, 1.16, { wt: 0.82 }), sect(-2.55, 0.99, 0.35, 1.10, 1.21, { wt: 0.84 }), sect(-1.75, 1.0, 0.36, 1.16, 1.27, { wt: 0.86 }), sect(-1.52, 1.0, 0.36, 1.17, 1.285, { tag: 'cowl', wt: 0.87 }),
    sect(-1.42, 1.0, 0.36, 1.175, 1.30, { ...C, wt: 0.88, re: 1.27, tag: 'ws' }), sect(-0.80, 1.0, 0.36, 1.19, 1.83, { ...C, wt: 0.715, re: 1.77, tag: 'side' }), sect(-0.18, 1.0, 0.36, 1.20, 1.915, { ...C, wt: 0.73, re: 1.845, tag: 'pillar' }), sect(-0.06, 1.0, 0.36, 1.20, 1.918, { ...C, wt: 0.73, re: 1.848, tag: 'side' }),
    sect(0.72, 1.0, 0.36, 1.205, 1.90, { ...C, wt: 0.725, re: 1.83, tag: 'bl' }), sect(0.86, 1.0, 0.36, 1.205, 1.23, { ...C, wt: 0.86, re: 1.225, tag: 'end' })];
  b.loft(S, carIds(S));
  const bed = [0.90, 1.6, 2.6, 2.84, 2.92].map((z, i) => { const d = i > 3 ? 0.03 : 0; return { z, pts: [[0, 0.50], [0.90, 0.50], [0.965 - d, 0.56], [1.0 - d, 0.78], [0.99 - d, 1.0], [0.97 - d, 1.27], [0.955 - d, 1.305], [0.90, 1.305], [0.86, 1.30], [0.86, 0.95], [0, 0.95]] }; });
  b.loft(bed, (i, j) => (j === 0 ? MAT.dark : j === 1 ? MAT.trim : j >= 8 && i < 3 ? MAT.dark : MAT.paint));
  b.box(-0.93, 0.95, 2.84, 0.93, 1.29, 2.92, MAT.paint);                                                     // tailgate
  b.box(-0.95, 0.47, 2.90, 0.95, 0.66, 3.04, MAT.chrome); b.box(-0.93, 0.44, -3.0, 0.93, 0.66, -2.84, MAT.chrome);
  mirrors(b, 0.99, 1.22, -1.22, 1.45); b.box(-0.66, 0.34, -2.5, 0.66, 0.85, 2.7, MAT.dark); b.axle(0.86, -1.92, 0.405, 0.27).axle(0.86, 1.78, 0.405, 0.27); b.mirrorBox(0.93, 0.36, -1.3, 1.0, 0.41, 0.8, MAT.trim);
  return b;
}
const V4 = (...a) => new THREE.Vector4(...a);
/** Shader and driving data. Rectangles are |x| centre, y centre, half width, half height; lamps are where glow sprites sit. */
export const TYPES = {
  sedan: { build: sedan, length: 4.9, width: 1.84, height: 1.45, axles: [-1.47, 1.38], cruise: 30.5, weight: 0.36, head: [0.66, 0.66, -2.40], tail: [0.66, 0.83, 2.44],
    look: { uKind: 0, uArch: V4(-1.47, 1.38, 99, 0.385), uHeadR: V4(0.63, 0.665, 0.19, 0.062), uGrilleR: V4(0, 0.475, 0.50, 0.135), uTailR: V4(0.63, 0.835, 0.21, 0.065), uShut: V4(-0.98, 0.17, 1.24, 0.94), uEnds: V4(-1.95, 2.10, 0.60, 0.42) } },
  suv: { build: crossover, length: 4.64, width: 1.88, height: 1.68, axles: [-1.40, 1.35], cruise: 30, weight: 0.24, head: [0.68, 0.84, -2.30], tail: [0.74, 0.98, 2.30],
    look: { uKind: 0, uArch: V4(-1.40, 1.35, 99, 0.425), uHeadR: V4(0.66, 0.845, 0.18, 0.062), uGrilleR: V4(0, 0.70, 0.46, 0.16), uTailR: V4(0.74, 0.98, 0.14, 0.10), uShut: V4(-1.08, 0.07, 1.05, 1.06), uEnds: V4(-1.85, 2.02, 0.72, 0.62) } },
  pickup: { build: pickup, length: 5.95, width: 2.0, height: 1.92, axles: [-1.92, 1.78], cruise: 30, weight: 0.26, head: [0.80, 0.90, -2.93], tail: [0.90, 1.06, 2.93],
    look: { uKind: 0, uArch: V4(-1.92, 1.78, 99, 0.475), uHeadR: V4(0.80, 0.905, 0.12, 0.105), uGrilleR: V4(0, 0.875, 0.62, 0.17), uTailR: V4(0.905, 1.06, 0.055, 0.17), uShut: V4(-1.36, -0.12, 0.80, 1.19), uEnds: V4(-2.60, 2.70, 0.55, 0.80) } },
  semi: { build: semi, length: 21.6, width: 2.59, height: 4.08, axles: [-9.55, -4.4, 8.2], cruise: 28.5, weight: 0.14, head: [0.85, 0.99, -10.70], tail: [1.02, 1.05, 10.87],
    look: { uKind: 1, uArch: V4(99, 99, 99, 0.60), uHeadR: V4(9, 9, 0.01, 0.01), uGrilleR: V4(9, 9, 0.01, 0.01), uTailR: V4(9, 9, 0.01, 0.01), uShut: V4(-8.10, -7.27, 99, 2.62), uEnds: V4(-99, 99, 0, 0) },
    // roof lamps [x, y, z, 1 = red at the rear]
    markers: [[-0.72, 2.83, -8.12, 0], [-0.36, 2.85, -8.12, 0], [0, 2.86, -8.12, 0], [0.36, 2.85, -8.12, 0], [0.72, 2.83, -8.12, 0], [-0.15, 4.01, 10.86, 1], [0, 4.01, 10.86, 1], [0.15, 4.01, 10.86, 1]] },
};
/** linear paint colours, commonest first */
export const PAINTS = [[0.72, 0.72, 0.70], [0.72, 0.72, 0.70], [0.36, 0.37, 0.38], [0.10, 0.105, 0.11], [0.016, 0.017, 0.019], [0.22, 0.012, 0.014], [0.014, 0.050, 0.19], [0.23, 0.19, 0.14], [0.045, 0.062, 0.05]];
