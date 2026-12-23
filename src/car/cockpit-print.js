// The instrument face: where every dial sits, how value turns into angle, and the drawing of its print, warning lamps and drum digits.
// Traced from a photo of the real one: U = 65.3 mm is the radius of the speedometer; origin at its hub, x right, y up; angles anticlockwise from 3 o'clock.
import * as THREE from 'three';
import { CLUSTER, table } from '../core/dims.js';
import { CPU, FONT, RAD, sheet, texture } from './cockpit-sheet.js';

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
const KMH = table([[10, 188.0], [20, 175.5], [30, 162.9], [40, 147.5], [50, 135.3], [60, 121.7], [70, 106.4], [80, 91.7], [90, 79.2], [100, 64.8], [110, 49.9], [120, 37.9], [130, 24.0], [140, 9.1], [150, -4.4], [160, -15.9]], true);
/** Drums: middle of the first one, width of one, height. count includes the tenths. */
export const ODO = { x: -1.423 * U, y: -0.662 * U, cw: 0.0943 * U, ch: 0.0068, count: 7 }, TRIP = { x: -2.53 * U, y: -0.662 * U, cw: 0.120 * U, ch: 0.0068, count: 4 };
export const PRNDL = { y: -0.357 * U, bar: -0.505 * U, marks: ['P', 'R', 'N', 'D', '3', '2', '1'], x: [-0.384, -0.258, -0.126, 0, 0.128, 0.257, 0.386].map(x => x * U) };

export function drawFace(renderer, metric, canvas) {
  const p = sheet(FACE.w, FACE.h, 2560, FACE.x, FACE.y), G = GAUGES, { g, X, Y, k } = p, wide = { weight: 600, squeeze: 1.28 }, t = (s, x, y, mm, o) => p.text(s, x * U, y * U, mm / 1000 * 1.36, { ...wide, ...o }); // sizes in the tables are heights of the capitals
  const ticks = (q, n, f, major, mid, ink = () => 'white') => { for (let i = 0; i <= n; i++) { const big = i % major === 0, m = !big && i % mid === 0; p.ink(ink(i)); p.tick(q.x, q.y, f(i), q.R - (big ? 0.0067 : m ? 0.0046 : 0.0036), q.R, big ? 0.0014 : m ? 0.0009 : 0.00055); } };
  // ---- speedometer. Outer ring in the player's unit, the other one inside. The needle works in mph
  const s = G.speed, MPH = { max: 100, deg: v => s.deg(v), at: [[-0.76, -0.26], [-0.79, -0.01], [-0.71, 0.27], [-0.55, 0.54], [-0.36, 0.72], [-0.03, 0.82], [0.285, 0.76], [0.55, 0.55], [0.69, 0.33], [0.76, 0.035], [0.68, -0.26]], step: 10 };
  if (!metric) { ticks(s, 100, i => s.deg(i), 10, 5); MPH.at.forEach(([x, y], i) => t(String(i * 10), x, y, 6.4)); t('MPH', -0.75, -0.44, 5.5); }
  else { ticks(s, 80, i => KMH(i * 2), 10, 5); for (let v = 0; v <= 160; v += 20) { const a = KMH(v) * RAD; t(String(v), Math.cos(a) * (v > 90 ? 0.72 : 0.77), Math.sin(a) * 0.80, 5.6, { squeeze: 1.15 }); } t('km/h', -0.75, -0.44, 5.0); }
  p.ink('grey');
  if (!metric) { for (let v = 10; v <= 160; v += 10) p.tick(0, 0, KMH(v), 0.64 * U, 0.68 * U, 0.0006); [[20, -0.54, 0.04], [40, -0.46, 0.31], [60, -0.30, 0.49], [80, -0.02, 0.60], [100, 0.26, 0.54], [120, 0.45, 0.33], [140, 0.52, 0.09], [160, 0.47, -0.16]].forEach(([v, x, y]) => t(String(v), x, y, 3.8)); t('km/h', -0.52, -0.19, 3.8); }
  else { for (let v = 0; v <= 100; v += 10) { const a = s.deg(v) * RAD; p.tick(0, 0, s.deg(v), 0.60 * U, 0.64 * U, 0.0006); t(String(v), Math.cos(a) * 0.50, Math.sin(a) * 0.52, 3.8); } t('MPH', -0.10, -0.19, 3.6); }
  // ---- tachometer
  ticks(G.tach, 60, i => G.tach.deg(i / 10), 10, 5); [[-2.08, -0.38], [-2.09, -0.16], [-2.06, 0.09], [-1.90, 0.30], [-1.69, 0.45], [-1.42, 0.47], [-1.17, 0.40]].forEach(([x, y], i) => t(String(i), x, y, 6.4)); t('RPM/1000', -1.49, 0.105, 5.5, { squeeze: 1.15 });
  // ---- four small dials: 17 ticks each; the ends that mean trouble are orange, with a block behind them
  const small = (q, ticksRed, blocks) => { for (let i = 0; i <= 16; i++) { const a = q.deg(q.at[Math.min(3, i >> 2)][0] + (q.at[Math.min(3, i >> 2) + 1][0] - q.at[Math.min(3, i >> 2)][0]) * (i / 4 - Math.min(3, i >> 2))), big = i % 4 === 0; p.ink(ticksRed.includes(i) ? 'red' : 'white'); p.tick(q.x, q.y, a, q.R - (big ? 0.0047 : 0.0033), q.R, big ? 0.0011 : 0.0005); } p.ink('red'); for (const [a, b] of blocks) p.arc(q.x, q.y, q.R - 0.0022, a, b, 0.0036); };
  small(G.fuel, [0], [[132.5, 122]]); small(G.volts, [0, 16], [[134.5, 123], [57, 46.5]]); small(G.oil, [0], []); small(G.temp, [16], []); p.ink('white');
  for (const [v, x, y] of [['E', 1.18, 0.36], ['1/2', 1.44, 0.45], ['F', 1.70, 0.37], ['9', 1.97, 0.35], ['14', 2.21, 0.46], ['19', 2.46, 0.35], ['0', 1.21, -0.27], ['40', 1.44, -0.16], ['80', 1.70, -0.27], ['100', 1.99, -0.26], ['210', 2.21, -0.155], ['260', 2.44, -0.26]]) t(v, x, y, v === '1/2' ? 3.8 : 4.5, { squeeze: 1.1 });
  const boxed = (x, y, w, h, r = 0.0004) => { g.beginPath(); g.roundRect(X(x - w / 2), Y(y + h / 2), w * k, h * k, r * k); };
  const pump = (x, y) => { p.ink('white'); boxed(x - 0.0006, y, 0.0034, 0.0054); g.fill(); p.ink('off'); boxed(x - 0.0006, y + 0.0013, 0.0020, 0.0014, 0.0001); g.fill(); p.ink('white'); boxed(x - 0.0006, y - 0.0028, 0.0046, 0.0007, 0.0001); g.fill(); g.lineWidth = 0.0005 * k; p.path([[x + 0.0011, y + 0.0002], [x + 0.0019, y + 0.0002], [x + 0.0019, y - 0.0016], [x + 0.0027, y - 0.0016], [x + 0.0027, y + 0.0014], [x + 0.0018, y + 0.0024]], false); g.stroke(); };
  const thermo = (x, y) => { p.ink('white'); g.beginPath(); g.arc(X(x), Y(y - 0.0014), 0.0011 * k, 0, 7); g.fill(); boxed(x, y + 0.0009, 0.0010, 0.0040); g.fill(); for (const d of [0.0020, 0.0010]) p.line(x + 0.0004, y + d, x + 0.0018, y + d, 0.0004); g.lineWidth = 0.0004 * k; g.beginPath(); for (let i = 0; i <= 20; i++) g[i ? 'lineTo' : 'moveTo'](X(x - 0.003 + i * 0.0003), Y(y - 0.0030 + 0.0003 * Math.sin(i * 1.25))); g.stroke(); };
  const can = (x, y) => { p.ink('white'); p.path([[x - 0.0026, y + 0.0006], [x + 0.0012, y + 0.0006], [x + 0.0030, y + 0.0016], [x + 0.0012, y - 0.0016], [x - 0.0026, y - 0.0016]]); g.fill(); boxed(x - 0.0008, y + 0.0014, 0.0014, 0.0008, 0.0001); g.fill(); g.beginPath(); g.arc(X(x + 0.0032), Y(y - 0.0004), 0.0005 * k, 0, 7); g.fill(); };
  const batt = (x, y) => { p.ink('white'); g.lineWidth = 0.0005 * k; boxed(x, y - 0.0002, 0.0058, 0.0036, 0.0003); g.stroke(); boxed(x - 0.0017, y + 0.0021, 0.0012, 0.0008, 0.0001); g.fill(); boxed(x + 0.0017, y + 0.0021, 0.0012, 0.0008, 0.0001); g.fill(); p.line(x - 0.0024, y, x - 0.0010, y, 0.0005); p.line(x + 0.0010, y, x + 0.0024, y, 0.0005); p.line(x + 0.0017, y - 0.0007, x + 0.0017, y + 0.0007, 0.0005); };
  pump(1.265 * U, 0.116 * U); batt(2.02 * U, 0.11 * U); can(1.24 * U, -0.51 * U); thermo(2.02 * U, -0.47 * U); p.ink('grey'); t('UNLEADED FUEL ONLY', 1.444, 0.643, 2.6, { squeeze: 1.1 });
  // ---- print under the dials
  p.ink('white'); PRNDL.marks.forEach((m, i) => t(m, PRNDL.x[i] / U, PRNDL.y / U, m === 'D' ? 3.6 : 5, { squeeze: 1.05 })); g.lineWidth = 0.0005 * k; boxed(PRNDL.x[3], PRNDL.y, 0.0062, 0.0062, 0.001); g.stroke();
  t('TRIP', -1.96, -0.67, 3.8); t('APPLY BRAKE TO SHIFT FROM PARK', 1.8275, -0.672, 2.5, { squeeze: 1.02 }); boxed(1.8275 * U, -0.670 * U, 1.405 * U, 0.112 * U, 0.0010); g.stroke();
  if (canvas) { canvas.image = p.c; canvas.needsUpdate = true; return canvas; }
  return texture(p.c, renderer);
}

/** Warning lamps, invisible when off: place in U, height in mm, colour of the light. The drawing is one row of square cells, R = glyph. */
export const TELL = [
  { id: 'left', at: [-1.03, 0.73], mm: 9, c: [0.10, 1.0, 0.22] }, { id: 'right', at: [0.97, 0.74], mm: 9, c: [0.10, 1.0, 0.22] }, { id: 'high', at: [-0.01, 0.39], mm: 9, c: [0.08, 0.22, 1.0] }, { id: 'belt', at: [1.19, 0.84], mm: 8, c: [1.0, 0.07, 0.02] },
  { id: 'brake', at: [1.58, 0.82], mm: 13, c: [1.0, 0.07, 0.02] }, { id: 'antilock', at: [1.95, 0.85], mm: 13, c: [1.0, 0.42, 0.03] }, { id: 'gages', at: [-2.16, 0.95], mm: 12, c: [1.0, 0.07, 0.02] }, { id: 'battery', at: [-2.18, 0.71], mm: 8, c: [1.0, 0.07, 0.02] },
  { id: 'engine', at: [-2.55, 0.33], mm: 13, c: [1.0, 0.42, 0.03] }, { id: 'airbag', at: [-1.87, 0.90], mm: 11, c: [1.0, 0.07, 0.02] }, { id: 'drl', at: [-1.47, 0.91], mm: 9, c: [0.15, 1.0, 0.30] },
];
export function drawTelltales(renderer) {
  const S = 128, n = TELL.length, c = document.createElement('canvas'); c.width = S * n; c.height = S; const g = c.getContext('2d', CPU); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, S); g.fillStyle = g.strokeStyle = '#f00'; g.lineJoin = 'round';
  const cell = (id, f) => { g.save(); g.translate(S * TELL.findIndex(t => t.id === id) + S / 2, S / 2); g.lineWidth = 8; g.beginPath(); f(); g.restore(); };
  const P = pts => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const arrow = s => () => { P([[-50 * s, 0], [-4 * s, -40], [-4 * s, -17], [44 * s, -17], [44 * s, 17], [-4 * s, 17], [-4 * s, 40]]); g.fill(); };
  const words = (...w) => () => { const size = w.length > 2 ? 28 : 32; g.font = `700 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; w.forEach((s, i) => g.fillText(s, 0, (i - (w.length - 1) / 2) * size * 1.1, 122)); };
  cell('left', arrow(1)); cell('right', arrow(-1));
  cell('high', () => { g.arc(8, 0, 30, -Math.PI / 2, Math.PI / 2); g.lineTo(-4, 30); g.quadraticCurveTo(-14, 0, -4, -30); g.closePath(); g.fill(); g.beginPath(); for (let i = -2; i <= 2; i++) { g.moveTo(-18, i * 13); g.lineTo(-50, i * 13); } g.stroke(); });
  cell('battery', () => { g.strokeRect(-42, -20, 84, 50); g.fillRect(-32, -34, 18, 12); g.fillRect(14, -34, 18, 12); g.moveTo(-30, 4); g.lineTo(-12, 4); g.moveTo(12, 4); g.lineTo(30, 4); g.moveTo(21, -5); g.lineTo(21, 13); g.stroke(); });
  cell('belt', () => { g.arc(0, -32, 13, 0, 7); g.fill(); g.beginPath(); P([[-24, -12], [24, -12], [20, 40], [-20, 40]]); g.stroke(); g.beginPath(); g.moveTo(-20, 36); g.lineTo(20, -8); g.stroke(); });
  cell('brake', words('BRAKE')); cell('antilock', words('ANTI-', 'LOCK')); cell('gages', words('CHECK', 'GAGES')); cell('engine', words('SERVICE', 'ENGINE', 'SOON')); cell('airbag', words('AIR BAG')); cell('drl', words('DRL'));
  return texture(c, renderer);
}
/** Digits 0-9 stacked bottom to top (v = digit/10). */
export function drawDigits(renderer) {
  const W = 64, H = 100, c = document.createElement('canvas'); c.width = W; c.height = H * 10; const g = c.getContext('2d', CPU); g.fillStyle = '#000'; g.fillRect(0, 0, W, H * 10); g.fillStyle = '#f00'; g.font = `600 78px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) g.fillText(String(i), W / 2, H * (9 - i) + H * 0.54); const t = texture(c, renderer); t.wrapT = THREE.RepeatWrapping; return t;
}
