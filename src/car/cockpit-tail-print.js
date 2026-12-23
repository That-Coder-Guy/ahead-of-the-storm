// What is printed on the back of the truck: decals of the tailgate, licence plate, lettering moulded into the tyres. Drawn at load, only for the view from outside.
import * as THREE from 'three';
import { sheet, texture } from './cockpit-sheet.js';

/** Letters as heavy strokes in a box w wide and 1 high, t = half the stroke: [points, start is an end of the letter, end is one] */
const ring = (w, t) => [[[t, t], [t, 1 - t], [w - t, 1 - t], [w - t, t], [t, t]]], GLYPH = {
  C: (w, t) => [[[[w - t, 0.66], [w - t, 1 - t], [t, 1 - t], [t, t], [w - t, t], [w - t, 0.34]], 1, 1]], H: (w, t) => [[[[t, 0], [t, 1]], 1, 1], [[[w - t, 0], [w - t, 1]], 1, 1], [[[t, 0.5], [w - t, 0.5]], 0, 0]],
  E: (w, t) => [[[[w, 1 - t], [t, 1 - t], [t, t], [w, t]], 1, 1], [[[t, 0.5], [w * 0.93, 0.5]], 0, 1]], V: (w, t) => [[[[t * 1.05, 1], [w / 2, t * 1.4], [w - t * 1.05, 1]], 1, 1]],
  R: (w, t) => [[[[t, 0], [t, 1 - t], [w - t, 1 - t], [w - t, 0.40], [t, 0.40]], 1, 0], [[[w * 0.52, 0.40], [w - t * 1.2, 0]], 0, 1]], O: (w, t) => [ring(w, t)], 0: (w, t) => [ring(w, t)],
  L: (w, t) => [[[[t, 1], [t, t], [w, t]], 1, 1]], T: (w, t) => [[[[0, 1 - t], [w, 1 - t]], 1, 1], [[[w / 2, 1 - t], [w / 2, 0]], 0, 1]],
  W: (w, t) => [[[[t, 1], [w * 0.27, t * 1.5], [w * 0.5, 0.86], [w * 0.73, t * 1.5], [w - t, 1]], 1, 1]], '/': (w, t) => [[[[t, -0.05], [w - t, 1.05]], 1, 1]],
  1: (w, t) => [[[[w * 0.1, 1 - t], [w - t, 1 - t], [w - t, 0]], 1, 1]], 5: (w, t) => [[[[w, 1 - t], [t, 1 - t], [t, 0.56], [w - t, 0.56], [w - t, t], [0, t]], 1, 1]],
};
/** A word of such letters, y = foot, h = height, spans = [x0, x1] of each. With `line` only their outline, that wide, is left. */
function word(p, text, y, h, stroke, line, spans, lean = 0) {
  const { g, k } = p, letters = [...text].flatMap((c, i) => { const [a, b] = spans[i]; return GLYPH[c]((b - a) / h, stroke / 2 / h).map(([pts, s0, s1]) => [pts.map(([u, v]) => [a + (u + lean * v) * h, y + v * h]), s0, s1]); });
  const trace = inset => { for (const [q, s0, s1] of letters) {
    const P = q.map(o => o.slice()), n = q.length - 1, loop = q[0][0] === q[n][0] && q[0][1] === q[n][1] && n > 2, R = stroke * 0.62 * k, pt = o => [p.X(o[0]), p.Y(o[1])], pull = (i, j) => { const l = Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]); for (const c of [0, 1]) P[i][c] -= (q[i][c] - q[j][c]) / l * inset; };
    if (s0) pull(0, 1); if (s1) pull(n, n - 1); g.lineWidth = (stroke - inset * 2) * k; g.lineJoin = 'miter'; g.miterLimit = 6; g.beginPath();
    if (loop) { const mid = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]; g.moveTo(...pt(mid)); for (let i = 1; i <= n; i++) g.arcTo(...pt(q[i % n]), ...pt(i < n ? q[i + 1] : mid), R); g.closePath(); }
    else { // square corners are round, sharp ones stay sharp
      g.moveTo(...pt(P[0])); for (let i = 1; i < n; i++) { const a = P[i - 1], b = P[i], c = P[i + 1], sq = Math.abs((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) < 0.02 * h * h; if (sq && !lean) g.arcTo(...pt(b), ...pt(c), R); else g.lineTo(...pt(b)); } g.lineTo(...pt(P[n]));
    } g.stroke();
  } };
  p.ink('white'); trace(0); if (line) { p.ink('off'); trace(line); }
}

/** Where the texture lies on the gate, truck space */
export const DECAL = { x0: -0.72, x1: 0.80, y0: 0.735, y1: 0.925 };
function decals() {
  const p = sheet(DECAL.x1 - DECAL.x0, DECAL.y1 - DECAL.y0, 3072, (DECAL.x0 + DECAL.x1) / 2, (DECAL.y0 + DECAL.y1) / 2);
  word(p, 'CHEVROLET', 0.817, 0.090, 0.0225, 0.0052, [[-0.675, -0.541], [-0.506, -0.382], [-0.349, -0.237], [-0.219, -0.078], [-0.057, 0.066], [0.090, 0.229], [0.254, 0.365], [0.383, 0.503], [0.521, 0.643]]);
  word(p, 'W/T', 0.752, 0.040, 0.0095, 0, [[0.409, 0.468], [0.466, 0.496], [0.494, 0.535]], 0.18); word(p, '1500', 0.756, 0.027, 0.0082, 0.0021, [[0.640, 0.658], [0.665, 0.698], [0.705, 0.740], [0.747, 0.782]], 0.12);
  const bow = (a, b) => { p.path([[-0.034, 0.007], [-0.012, 0.007], [-0.013, 0.015], [0.016, 0.015], [0.014, 0.007], [0.034, 0.007], [0.030, -0.007], [0.012, -0.007], [0.013, -0.015], [-0.016, -0.015], [-0.014, -0.007], [-0.030, -0.007]].map(([x, y]) => [0.597 + x * a, 0.769 + y * b])); p.g.fill(); }; p.ink('white'); bow(1, 1); p.ink('off'); bow(0.88, 0.70); return p.c;
}
/** A plate that nobody has: blue on white */
function licence() {
  const p = sheet(0.305, 0.152, 512), { g, c } = p; g.fillStyle = '#e6e8e6'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = g.fillStyle = '#1b2c63'; g.lineWidth = 3; g.strokeRect(9, 9, c.width - 18, c.height - 18);
  p.text('NEBRASKA', 0, 0.056, 0.021, { weight: 700, space: 0.004 }); p.text('86\u2013T417', 0, -0.006, 0.078, { weight: 700, squeeze: 0.80, space: 0.004 }); p.text('COMMERCIAL', 0, -0.060, 0.012, { weight: 700, space: 0.003 }); return c;
}
/** Once around the side of the tyre */
function mould() {
  const L = Math.PI * 2 * 0.272, p = sheet(L, 0.030, 2048); p.ink('white'); for (const [t, u, h] of [['ALL  SEASON', 0.13, 0.020], ['P235/75R15  105S', 0.36, 0.012], ['STEEL BELTED RADIAL', 0.62, 0.012], ['M+S', 0.83, 0.016]]) p.text(t, (u - 0.5) * L, 0, h, { weight: 800, space: 0.003 }); return p.c;
}
export function tailPrints(renderer) { const m = texture(mould(), renderer); m.wrapS = THREE.RepeatWrapping; return { decals: texture(decals(), renderer), licence: texture(licence(), renderer), mould: m }; }
