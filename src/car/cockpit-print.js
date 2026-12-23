// The instrument face: where every dial sits, how value turns into angle, and the drawing of its print, warning lamps and drum digits.
// Traced from a flattened photo of the real one: U = 65.3 mm is the radius of the speedometer; origin at its hub, x right, y up; angles anticlockwise from 3 o'clock.
import * as THREE from 'three';
import { CLUSTER, table } from '../core/dims.js';
import { RAD, sheet, texture } from './cockpit-sheet.js';

const U = CLUSTER.U, steps = (from, by, deg) => deg.map((a, i) => [from + i * by, a]);
/** What the printed sheet covers, metres */
export const FACE = { x: -0.10 * U, y: 0.16 * U, w: 5.56 * U, h: 2.30 * U };
/** Dials: middle, radius of the ticks, length of the needle, metres; angle = table of [value, degrees], straight lines between. */
export const GAUGES = {
  speed: { x: 0, y: 0, R: 0.0653, len: 0.061, at: steps(0, 5, [198.0, 190.6, 180.2, 171.0, 159.5, 147.2, 137.4, 127.1, 115.1, 102.8, 91.1, 81.0, 70.3, 57.6, 46.7, 36.9, 25.7, 13.8, 2.3, -7.9, -17.1]) },
  tach: { x: -0.0957, y: -0.0118, R: 0.0550, len: 0.051, at: steps(0, 0.5, [197.3, 189.0, 178.2, 168.5, 156.2, 143.9, 133.9, 122.5, 110.1, 97.4, 86.0, 75.8, 63.1]) },
  fuel: { x: 0.0946, y: 0.0124, R: 0.0249, len: 0.023, at: steps(0, 0.25, [132.5, 111.4, 90.8, 69.9, 49.3]) },
  volts: { x: 0.1444, y: 0.0124, R: 0.0249, len: 0.023, at: steps(9, 2.5, [134.5, 113.0, 90.5, 68.0, 46.5]) },
  oil: { x: 0.0946, y: -0.0276, R: 0.0249, len: 0.023, at: steps(0, 20, [134.0, 112.2, 90.8, 69.2, 47.6]) },
  temp: { x: 0.1444, y: -0.0276, R: 0.0249, len: 0.023, at: [[100, 133.2], [155, 111.8], [210, 91.0], [235, 69.8], [260, 48.3]] },
};
for (const k in GAUGES) { const q = GAUGES[k]; q.lo = q.at[0][0]; q.hi = q.at[q.at.length - 1][0]; q.deg = table(q.at, true); }
const KMH = table([[0, 198.0], [10, 188.0], [20, 175.5], [30, 162.9], [40, 147.5], [50, 135.3], [60, 121.7], [70, 106.4], [80, 91.7], [90, 79.2], [100, 64.8], [110, 49.9], [120, 37.9], [130, 24.0], [140, 9.1], [150, -4.4], [160, -15.9]], true);
/** Drums: middle of the first one, from one to the next, width and height of one. count includes the tenths. */
export const ODO = { x: -1.4225 * U, y: -0.6637 * U, cw: 0.0952 * U, w: 0.0885 * U, ch: 0.0062, count: 7 }, TRIP = { x: -2.5576 * U, y: -0.6720 * U, cw: 0.1342 * U, w: 0.0940 * U, ch: 0.0060, count: 4 };
export const PRNDL = { y: -0.357 * U, bar: -0.505 * U, marks: ['P', 'R', 'N', 'D', '3', '2', '1'], x: [-0.384, -0.258, -0.126, 0, 0.128, 0.257, 0.376].map(x => x * U) };

// ---------------------------------------------------------------- lettering
/** The wide squarish letters of the dash, as strokes, because no font on the player's computer is sure to look like them. [width, strokes]; strokes are separated
    by |, their points are x,y or x,y,radius of the bend, z closes. The unit is the height of a capital. 0..1 is the middle of the pen at either side of the
    letter; what goes beyond is cut off square at its edges. */
const GLYPH = {
  0: [1.06, '0,0,.34 1,0,.34 1,1,.34 0,1,.34 z'], 1: [0.47, '-1,1 1,1 1,-.3'], 2: [1.06, '0,.62 0,1,.30 1,1,.32 1,.48,.26 0,.44,.30 0,0 1.3,0'], 3: [1.04, '0,.70 0,1,.28 .95,1,.30 .95,.53,.22 .36,.53|.5,.53 1,.53,.22 1,0,.32 0,0,.32 0,.30'],
  4: [1.13, '.84,-.3 .84,1 .62,1 -.04,.26 1.3,.26'], 5: [1.05, '1.3,1 .04,1 .01,.58 1,.60,.28 1,0,.32 0,0,.16 -.1,.16'], 6: [1.06, '1,.74 1,1,.26 0,1,.36 0,0,.36 1,0,.30 1,.57,.28 0,.57'], 7: [1.02, '-.3,1 1,1 .34,-.2'],
  8: [1.05, '.04,.53,.22 .96,.53,.22 .96,1,.26 .04,1,.26 z|0,0,.30 1,0,.30 1,.53,.24 0,.53,.24 z'], 9: [1.06, '0,.26 0,0,.26 1,0,.36 1,1,.36 0,1,.30 0,.43,.28 1,.43'],
  A: [1.08, '-.10,-.2 .5,1.06 1.10,-.2|.2,.24 .8,.24'], B: [1.05, '0,-.3 0,1 .95,1,.24 .95,.53,.20 0,.53|.4,.53 1,.53,.22 1,0,.26 -.2,0'], C: [1.05, '1,.70 1,1,.30 0,1,.38 0,0,.38 1,0,.30 1,.30'], D: [1.06, '0,0 0,1 1,1,.38 1,0,.38 z'], E: [0.96, '1.3,1 0,1 0,0 1.3,0|0,.51 .98,.51'],
  F: [0.94, '1.3,1 0,1 0,-.3|0,.48 .96,.48'], G: [1.06, '1,.72 1,1,.30 0,1,.38 0,0,.38 1,0,.30 1,.48 .55,.48'], H: [1.06, '0,-.3 0,1.3|1,-.3 1,1.3|0,.52 1,.52'], I: [0, '0,-.3 0,1.3'], K: [1.05, '0,-.3 0,1.3|1.05,1.15 .12,.42|.36,.56 1.05,-.15'], L: [0.94, '0,1.3 0,0 1.3,0'],
  M: [1.46, '0,-.3 0,1.3|1,-.3 1,1.3|0,1.12 .5,.04 1,1.12'], N: [1.08, '0,-.3 0,1.3|1,-.3 1,1.3|-.02,1.05 1.02,-.05'], O: [1.10, '0,0,.34 1,0,.34 1,1,.34 0,1,.34 z'], P: [1.04, '0,-.3 0,1 1,1,.28 1,.41,.28 0,.41'], R: [1.08, '0,-.3 0,1 1,1,.26 1,.45,.24 0,.45|.5,.45 1,.45,.20 1,-.3'],
  S: [1.04, '1,.74 1,1,.26 0,1,.28 0,.52,.24 1,.51,.24 1,0,.28 0,0,.28 0,.27'], T: [1.02, '-.3,1 1.3,1|.5,1 .5,-.3'], U: [1.06, '0,1.3 0,0,.38 1,0,.38 1,1.3'], V: [1.08, '-.06,1.15 .5,-.02 1.06,1.15'], Y: [1.06, '-.12,1.15 .5,.42 1.12,1.15|.5,.5 .5,-.3'],
  k: [0.80, '0,-.3 0,1.3|.95,.70 .10,.24|.38,.40 1.02,-.12'], m: [1.22, '0,-.3 0,.76|0,.68 .5,.68,.22 .5,-.3|.5,.68 1,.68,.22 1,-.3'], h: [0.82, '0,-.3 0,1.3|0,.68 1,.68,.24 1,-.3'], '/': [0.50, '0,-.1 1,1.1', 1], '-': [0.46, '-.3,.42 1.3,.42'], ' ': [0.50, ''],
};
/** Writes on a sheet: (text, middle x, y, height of the capitals, { w: width of the whole word, v: thickness of the uprights, t: of the level strokes, gap }), all lengths but the first four in heights. */
const letters = ({ g, X, Y, k }) => (s, x, y, h, { w, v = 0.225, t = 0.155, gap = 0.07, space = 0.5 } = {}) => {
  const set = [...String(s)].map(c => { const [a, d, tall] = GLYPH[c]; return { a: c === ' ' ? space : a || v, thin: !a, d, tall }; }), fixed = set.reduce((n, c) => n + (c.thin ? c.a : 0), 0), gaps = gap * (set.length - 1);
  const natural = set.reduce((n, c) => n + (c.thin ? 0 : c.a), 0), sx = w ? (w / h - gaps - fixed) / natural : 1; let at = x - (natural * sx + fixed + gaps) * h / 2;
  for (const { a, thin, d, tall } of set) {
    const W = thin ? a : a * sx, px = q => X(at + (v / 2 + q * (W - v)) * h), py = q => Y(y + (t / 2 + q * (1 - t) - 0.5) * h);
    if (d) {
      g.save(); g.beginPath(); g.rect(X(at) - (tall ? h * k : 0), Y(y + h / 2) - (tall ? 0.1 * h * k : 0), W * h * k + (tall ? 2 * h * k : 0), h * k * (tall ? 1.2 : 1)); g.clip(); g.beginPath();
      for (const line of d.split('|')) {
        const closed = line.endsWith('z'), P = line.replace(' z', '').split(' ').map(q => { const [a, b, r = 0] = q.split(',').map(Number); return [px(a), py(b), r * h * k]; }), n = P.length;
        const toward = (p, q, r) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), f = Math.min(r / l, 0.5); return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; };
        if (closed) g.moveTo((P[0][0] + P[n - 1][0]) / 2, (P[0][1] + P[n - 1][1]) / 2); else g.moveTo(P[0][0], P[0][1]);
        for (let i = closed ? 0 : 1; i < n; i++) { const p = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n]; if (p[2] && (closed || i < n - 1)) { const e = toward(p, a, p[2]), f = toward(p, b, p[2]), c = 0.62; g.lineTo(...e); g.bezierCurveTo(e[0] + (p[0] - e[0]) * c, e[1] + (p[1] - e[1]) * c, f[0] + (p[0] - f[0]) * c, f[1] + (p[1] - f[1]) * c, ...f); } else g.lineTo(p[0], p[1]); }
        if (closed) g.closePath();
      }
      g.scale(v / t, 1); g.lineWidth = t * h * k; g.lineJoin = 'miter'; g.miterLimit = 6; g.stroke(); g.restore(); // the pen is wider than high
    }
    at += (W + gap) * h;
  }
};

// ---------------------------------------------------------------- the printed face
/** Inks (cockpit-gauges.js reads them): red = white print the bulbs shine through, green = orange print, blue = white print they hardly reach */
const LIT = '#f00', ORANGE = '#0f0', DIM = 'rgb(125,0,130)', UNLIT = 'rgb(16,0,204)', FAINT = 'rgb(4,0,141)';
export function drawFace(renderer, metric, canvas) {
  const p = sheet(FACE.w, FACE.h, 2560, FACE.x, FACE.y), G = GAUGES, { g, X, Y, k } = p, put = letters(p), t = (s, x, y, mm, o = {}) => put(s, x * U, y * U, mm / 1000, { ...o, w: o.w && o.w / 1000 });
  const ticks = (q, n, f, major, mid) => { for (let i = 0; i <= n; i++) { const big = i % major === 0, m = !big && i % mid === 0; p.tick(q.x, q.y, f(i), q.R - (big ? 0.0069 : m ? 0.0048 : 0.0036), q.R, big ? 0.00145 : m ? 0.00100 : 0.00052); } };
  // ---- speedometer. Outer ring in the player's unit, the other one inside, as on the Canadian face. The needle works in mph
  const s = G.speed, inner = { v: 0.20, t: 0.15, gap: 0.15 }, small = (deg, r, big) => p.tick(0, 0, deg, r * U - 0.00105, r * U + 0.00105, big ? 0.00090 : 0.00050); p.ink(LIT);
  if (!metric) {
    ticks(s, 100, s.deg, 10, 5); [[-0.757, -0.261], [-0.791, -0.007], [-0.707, 0.268], [-0.550, 0.535], [-0.360, 0.723], [-0.026, 0.815], [0.286, 0.758], [0.553, 0.551], [0.690, 0.326], [0.759, 0.036], [0.683, -0.260]].forEach(([x, y], i) => t(String(i * 10), x, y, 6.6)); p.ink(DIM); t('MPH', -0.742, -0.440, 5.2, { w: 20.4, gap: 0.16 });
    [0.638, 0.6355, 0.637, 0.637, 0.637, 0.637, 0.667, 0.714, 0.668, 0.654, 0.636, 0.6365, 0.622, 0.6375, 0.635, 0.609].forEach((r, i) => small(KMH(i * 10 + 10), r, i & 1));
    [[20, -0.536, 0.040], [40, -0.465, 0.306], [60, -0.299, 0.486], [80, -0.019, 0.659], [100, 0.262, 0.539], [120, 0.447, 0.330], [140, 0.515, 0.092], [160, 0.470, -0.160]].forEach(([v, x, y]) => t(String(v), x, y, 3.4, inner)); t('km/h', -0.516, -0.187, 4.0, { w: 16.2, v: 0.165, t: 0.13, gap: 0.16 });
  } else {
    ticks(s, 80, i => KMH(i * 2), 10, 5); [[0, -0.752, -0.261], [20, -0.700, 0.052], [40, -0.590, 0.450], [60, -0.325, 0.735], [80, -0.026, 0.815], [100, 0.335, 0.735], [120, 0.600, 0.470], [140, 0.700, 0.125], [160, 0.683, -0.260]].forEach(([v, x, y]) => t(String(v), x, y, 6.2, v > 99 ? { gap: 0.05 } : {})); p.ink(DIM); t('km/h', -0.749, -0.440, 5.4, { w: 21.5, v: 0.19, t: 0.14, gap: 0.14 });
    for (let v = 0; v <= 100; v += 10) small(s.deg(v), v === 50 ? 0.690 : 0.632, v % 20 === 0); for (const [v, x, y] of [[20, -0.460, 0.190], [40, -0.225, 0.500], [60, 0.180, 0.520], [80, 0.460, 0.235], [100, 0.455, -0.170]]) t(String(v), x, y, 3.4, inner); t('MPH', -0.450, -0.170, 3.4, { ...inner, gap: 0.2 });
  }
  // ---- tachometer. An automatic has no red zone
  p.ink(LIT); ticks(G.tach, 60, i => G.tach.deg(i / 10), 10, 5); [[-2.077, -0.376], [-2.102, -0.156], [-2.062, 0.093], [-1.901, 0.306], [-1.686, 0.452], [-1.417, 0.477], [-1.172, 0.404]].forEach(([x, y], i) => t(String(i), x, y, 6.4));
  t('RPM', -1.695, 0.110, 4.75, { w: 19.8, gap: 0.14 }); t('/', -1.500, 0.110, 4.75, { v: 0.15 }); t('1000', -1.294, 0.110, 4.75, { w: 20.0, gap: 0.09 });
  // ---- four small dials: 17 ticks each; the ends that mean trouble are orange, with a block beside them
  const dial = (q, orange, blocks, gone) => {
    for (let i = 0; i <= 16; i++) { if (gone.includes(i)) continue; const j = Math.min(3, i >> 2), a = q.at[j][1] + (q.at[j + 1][1] - q.at[j][1]) * (i / 4 - j), big = i % 4 === 0; p.ink(orange.includes(i) ? ORANGE : LIT); p.tick(q.x, q.y, a, q.R - (big ? 0.0049 : 0.0033), q.R + (big ? 0.0002 : 0), !big ? 0.00055 : i % 8 ? 0.0012 : 0.00135); }
    p.ink(ORANGE); for (const [a, b] of blocks) p.tick(q.x, q.y, a, q.R - 0.0034, q.R + 0.0001, b);
  };
  dial(G.fuel, [0], [[126.6, 0.0021]], [1]); dial(G.volts, [0, 16], [[125.0, 0.0035], [56.0, 0.0035]], [1, 2, 14, 15]); dial(G.oil, [0], [], []); dial(G.temp, [16], [], []); p.ink(LIT);
  const thin = { v: 0.20, t: 0.15 }; for (const [v, x, y, mm, w] of [['E', 1.186, 0.363, 4.25, 4.1], ['F', 1.702, 0.370, 4.25, 4.0], ['9', 1.970, 0.360, 3.8, 4.2], ['14', 2.210, 0.460, 3.7, 6.1], ['19', 2.462, 0.362, 3.7, 6.0], ['0', 1.208, -0.268, 3.8, 4.1], ['40', 1.447, -0.161, 3.8, 8.6], ['80', 1.697, -0.263, 3.7, 8.7], ['100', 1.994, -0.260, 3.7, 10.7], ['210', 2.211, -0.154, 3.7, 10.7], ['260', 2.444, -0.257, 3.7, 12.8]]) t(v, x, y, mm, { ...thin, w });
  t('1', 1.399, 0.453, 4.0, { ...thin, w: 1.75 }); t('/', 1.428, 0.453, 4.0, { v: 0.13, t: 0.13, w: 1.8 }); t('2', 1.482, 0.453, 4.0, { ...thin, w: 4.1 });
  // ---- signs beside them; no bulb behind, nor behind the two lines of small print
  p.ink(UNLIT); g.lineJoin = 'miter'; const at = (ox, oy, u) => (...q) => q.map(([x, y]) => [ox * U + x * u, oy * U + y * u]), draw = (pts, w, close) => { g.lineWidth = w * k; p.path(pts, close); g.stroke(); }, fill = pts => { p.path(pts); g.fill(); };
  { const q = at(1.270, 0.119, 0.001), w = 0.00045; draw(q([-3.0, 3.35], [-0.2, 3.35], [0.05, -3.2], [-3.2, -3.2]), w, true); draw(q([-3.0, 0.75], [-0.1, 0.75]), w); fill(q([-3.7, -2.95], [0.6, -2.95], [0.6, -3.65], [-3.7, -3.65])); draw(q([1.0, 3.2], [2.4, 1.7], [2.7, -2.1], [2.35, -2.7], [1.5, -2.65], [0.95, -1.8], [0.60, 0.35], [0, 0.72]), w); }
  { const q = at(2.018, 0.108, 0.001), w = 0.00045; draw(q([-3.7, 2.0], [3.7, 2.0], [3.7, -2.3], [-3.7, -2.3]), w, true); for (const s of [-1, 1]) fill(q([s * 2.0 - 0.85, 2.9], [s * 2.0 + 0.85, 2.9], [s * 2.0 + 0.85, 1.9], [s * 2.0 - 0.85, 1.9])); draw(q([-2.7, 0.3], [-1.2, 0.3]), w); draw(q([1.2, 0.3], [2.7, 0.3]), w); draw(q([1.95, 1.05], [1.95, -0.45]), w); }
  { const q = at(1.240, -0.510, 0.001), w = 0.00055; draw(q([-5.5, 2.05], [-3.55, 1.25], [-3.75, 0], [-5.75, 0.55]), w, true); draw(q([-3.6, 0.6], [-3.35, -2.1], [1.5, -2.1], [3.55, 1.0]), w); draw(q([-3.6, 0.6], [-0.55, 0.6], [0.95, 0.1], [3.6, 1.15], [5.35, 1.65]), w); fill(q([-2.3, 2.25], [-0.4, 2.25], [-0.95, 1.7], [-0.95, 0.6], [-1.9, 0.6], [-1.9, 1.7])); fill(q([5.15, 0.2], [5.6, -0.85], [5.15, -1.4], [4.7, -0.85])); }
  { const q = at(2.020, -0.484, 0.001), w = 0.00050, wave = (x0, x1, y) => q(...Array.from({ length: 25 }, (_, i) => { const x = x0 + (x1 - x0) * i / 24; return [x, y - 0.32 * Math.cos(x * 2.42)]; })); draw(q([0, 5.0], [0, -1.1]), 0.0009); for (const y of [3.7, 2.25, 0.8]) draw(q([0.4, y], [2.3, y]), w); g.lineJoin = 'round'; draw(wave(-4.4, -1.6, -0.7), w); draw(wave(1.6, 4.4, -0.7), w); draw(wave(-3.9, 3.9, -2.4), w); }
  p.ink(FAINT); t('UNLEADED', 1.246, 0.643, 3.35, { w: 26.3, v: 0.205, t: 0.16, gap: 0.09 }); t('FUEL', 1.546, 0.643, 3.35, { w: 11.9, v: 0.205, t: 0.16, gap: 0.09 }); t('ONLY', 1.745, 0.643, 3.35, { w: 12.2, v: 0.205, t: 0.16, gap: 0.09 });
  p.ink(UNLIT); t('APPLY BRAKE TO SHIFT FROM PARK', 1.826, -0.6705, 3.35, { w: 87.3, v: 0.19, t: 0.155, gap: 0.12, space: 0.42 }); g.lineWidth = 0.00055 * k; g.beginPath(); g.roundRect(X(1.125 * U), Y(-0.614 * U), 1.405 * U * k, 0.112 * U * k, 0.0017 * k); g.stroke();
  // ---- gears and counters
  p.ink(LIT); PRNDL.marks.forEach((m, i) => t(m, PRNDL.x[i] / U, PRNDL.y / U, m === 'D' ? 3.3 : 5, m === 'D' ? { w: 3.2, v: 0.25, t: 0.22 } : { v: 0.215, t: 0.15 })); g.lineWidth = 0.00060 * k; g.beginPath(); g.roundRect(X(-0.00262), Y(PRNDL.y + 0.00275), 0.00524 * k, 0.0055 * k, 0.0014 * k); g.stroke();
  p.ink(UNLIT); t('TRIP', -1.962, -0.672, 3.8, { w: 14.7, v: 0.19, t: 0.15, gap: 0.12 });
  if (canvas) { canvas.image = p.c; canvas.needsUpdate = true; return canvas; }
  return texture(p.c, renderer);
}

// ---------------------------------------------------------------- warning lamps
const RED = [1.0, 0.085, 0.045], AMBER = [1.0, 0.47, 0.02], TEAL = [0.02, 1.0, 0.72];
/** Invisible when off: place in U, size in mm, colour of the light. No lamp for the cruise control, oil or theft alarm: the real one has none. */
export const TELL = [
  { id: 'left', at: [-1.03, 0.73], mm: [8.6, 9.3], c: TEAL }, { id: 'right', at: [0.97, 0.74], mm: [8.6, 9.3], c: TEAL }, { id: 'high', at: [-0.01, 0.39], mm: [10, 6.2], c: [0.01, 0.22, 1.0] }, { id: 'belt', at: [1.19, 0.84], mm: [10, 11.8], c: RED },
  { id: 'brake', at: [1.58, 0.82], mm: [17, 10.4], c: RED }, { id: 'antilock', at: [1.95, 0.85], mm: [11.4, 15.4], c: AMBER }, { id: 'gages', at: [-2.16, 0.95], mm: [12.9, 8.4], c: RED }, { id: 'battery', at: [-2.18, 0.71], mm: [12.9, 8.6], c: RED },
  { id: 'engine', at: [-2.55, 0.33], mm: [16.6, 12.6], c: AMBER }, { id: 'airbag', at: [-1.87, 0.90], mm: [10.4, 10.0], c: RED }, { id: 'drl', at: [-1.47, 0.91], mm: [9.6, 6.0], c: [0.04, 1.0, 0.12] },
];
const EDGE = 1.5, SHEET = { w: TELL.reduce((n, t) => n + t.mm[0] + 2 * EDGE, 0), h: 19 }; { let x = 0; for (const t of TELL) { t.x = x + EDGE + t.mm[0] / 2; x += t.mm[0] + 2 * EDGE; } }
/** Where a lamp lies on the common sheet: x, y in mm from its middle → uv */
export const tellUv = (t, x, y) => [(t.x + x) / SHEET.w, 0.5 + y / SHEET.h];
export function drawTelltales(renderer) {
  const p = sheet(SHEET.w / 1000, SHEET.h / 1000, 2048, SHEET.w / 2000, 0), { g, X, Y, k } = p, put = letters(p), m = 0.001, on = Object.fromEntries(TELL.map(t => [t.id, t.x])); g.lineJoin = 'miter';
  const mm = (id, pts) => pts.map(([x, y]) => [(on[id] + x) * m, y * m]), fill = (id, ...pts) => { p.ink(LIT); p.path(mm(id, pts)); g.fill(); }, line = (id, w, close, ...pts) => { p.ink(LIT); g.lineWidth = w * m * k; p.path(mm(id, pts), close); g.stroke(); }, arc = (id, x, y, r, a, b, w) => { p.ink(LIT); p.arc((on[id] + x) * m, y * m, r * m, a, b, w * m); }, dot = (id, x, y, r, ink = LIT) => { p.ink(ink); g.beginPath(); g.arc(X((on[id] + x) * m), Y(y * m), r * m * k, 0, 7); g.fill(); };
  const word = (id, s, x, y, h, w, o) => { p.ink(LIT); put(s, (on[id] + x) * m, y * m, h * m, { w: w * m, v: 0.19, t: 0.16, gap: 0.15, ...o }); };
  for (const [id, s] of [['left', -1], ['right', 1]]) fill(id, [s * -4.2, 2.1], [s * 0.2, 2.1], [s * 0.2, 4.6], [s * 4.3, 0], [s * 0.2, -4.6], [s * 0.2, -2.1], [s * -4.2, -2.1]);
  for (let i = -2; i <= 2; i++) line('high', 0.55, false, [-4.9, i * 1.28], [-1.3, i * 1.28]); p.ink(LIT); g.beginPath(); { const x = q => X((on.high + q) * m), y = q => Y(q * m); g.moveTo(x(-0.6), y(2.95)); g.bezierCurveTo(x(3.2), y(3.3), x(4.9), y(1.5), x(4.9), y(0)); g.bezierCurveTo(x(4.9), y(-1.5), x(3.2), y(-3.3), x(-0.6), y(-2.95)); g.quadraticCurveTo(x(-1.1), y(0), x(-0.6), y(2.95)); g.fill(); }
  line('battery', 0.95, true, [-5.9, 2.7], [5.9, 2.7], [5.9, -3.7], [-5.9, -3.7]); for (const s of [-1, 1]) fill('battery', [s * 3.4 - 1.05, 4.1], [s * 3.4 + 1.05, 4.1], [s * 3.4 + 1.05, 2.8], [s * 3.4 - 1.05, 2.8]); line('battery', 0.55, false, [-4.6, 0.1], [-2.2, 0.1]); line('battery', 0.55, false, [2.2, 0.1], [4.6, 0.1]); line('battery', 0.55, false, [3.4, 1.3], [3.4, -1.1]);
  // somebody sitting, belted
  dot('belt', -0.9, 4.45, 1.4); fill('belt', [-2.2, 2.35], [-1.5, 3.0], [0.3, 3.0], [1.1, 2.4], [2.3, -0.6], [2.5, -1.7], [-3.2, -1.7], [-3.1, 1.0]); line('belt', 0.9, false, [0.9, 2.6], [2.3, 4.35]); p.ink('#000'); g.lineWidth = 0.42 * m * k; p.path(mm('belt', [[-3.2, -1.75], [1.25, 3.35]]), false); g.stroke();
  line('belt', 0.95, false, [-4.7, -3.5], [-3.0, -2.2], [-0.3, -1.9], [2.4, -2.0], [4.7, -2.8]); line('belt', 1.15, false, [-2.4, -2.5], [-1.0, -5.3]); line('belt', 1.15, false, [1.8, -2.4], [1.0, -5.3]);
  for (const s of [-1, 1]) { const x = s * 4.25, y = 1.9; arc('brake', x, y, 2.55, 0, 360, 0.55); arc('brake', x, y, 3.65, 140, 220, 0.95); arc('brake', x, y, 3.65, -40, 40, 0.95); } line('brake', 0.5, false, [-4.25, 3.6], [-4.25, 1.2]); dot('brake', -4.25, 0.45, 0.32); word('brake', 'P', 4.35, 1.9, 2.9, 2.0, { v: 0.15, t: 0.14 }); word('brake', 'BRAKE', 0, -3.55, 2.9, 11.2, { v: 0.17, t: 0.15 });
  arc('antilock', 0, 4.5, 2.6, 0, 360, 0.55); arc('antilock', 0, 4.5, 3.75, 140, 220, 1.0); arc('antilock', 0, 4.5, 3.75, -40, 40, 1.0); word('antilock', 'ABS', 0, 4.5, 1.7, 3.6, { v: 0.17, t: 0.15 }); word('antilock', 'ANTI-', 0.6, -1.55, 2.9, 9.6, { v: 0.16, t: 0.14 }); word('antilock', 'LOCK', 0, -5.7, 2.9, 8.6, { v: 0.16, t: 0.14 });
  word('gages', 'CHECK', 0, 2.2, 3.5, 12.3); word('gages', 'GAGES', 0, -2.2, 3.5, 12.6); word('engine', 'SERVICE', 0, 4.3, 3.5, 16.2); word('engine', 'ENGINE', 0, 0, 3.5, 14.0); word('engine', 'SOON', 0, -4.3, 3.5, 10.8); word('airbag', 'AIR', 0, 2.7, 4.2, 7.8, { v: 0.17 }); word('airbag', 'BAG', 0, -2.7, 4.2, 10.0, { v: 0.17 });
  p.ink(LIT); g.lineWidth = 0.55 * m * k; g.beginPath(); { const x = q => X((on.drl + q) * m), y = q => Y(q * m); g.moveTo(x(0.6), y(2.5)); g.bezierCurveTo(x(3.4), y(2.8), x(4.5), y(1.3), x(4.5), y(0)); g.bezierCurveTo(x(4.5), y(-1.3), x(3.4), y(-2.8), x(0.6), y(-2.5)); g.quadraticCurveTo(x(0.1), y(0), x(0.6), y(2.5)); g.stroke(); } for (const y of [-1, 0, 1]) for (let i = 0; i < 3; i++) dot('drl', -0.9 - i * 1.4 - (y ? 0 : 0.3), y * 2.0, 0.62 - i * 0.13);
  return texture(p.c, renderer);
}
/** Digits 0-9 of the counters stacked bottom to top (v = digit/10), narrower and rounder than the print. A cell is DIGIT mm high, the distance from one to the next on the drum. */
export const DIGIT = 5.4;
export function drawDigits(renderer) {
  const p = sheet(0.0045, DIGIT * 0.010, 64, 0, DIGIT * 0.005), put = letters(p); p.ink(LIT);
  for (let i = 0; i < 10; i++) put(i, 0, (i + 0.5) * DIGIT / 1000, 0.0045, { w: i === 1 ? 0.0017 : 0.0034, v: 0.17, t: 0.15 });
  const t = texture(p.c, renderer); t.wrapT = THREE.RepeatWrapping; return t;
}
