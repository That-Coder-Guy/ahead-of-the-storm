// A small stroke alphabet in the manner of US highway signs: constant stroke width, flat terminals, compact bowls.
// Glyphs are SVG paths on a 10-unit cap height; [advance width, path of the stroke centreline].
const STROKE = 1.6, GAP = 1.75;
const G = {
  A: [7.8, 'M.55 10.4L3.6.6H4.2L7.25 10.4M1.7 7H6.1'], B: [6.8, 'M.8 0V10M.8.8H3.9A2 2 0 0 1 3.9 4.8H.8M3.9 4.8A2.2 2.2 0 0 1 3.9 9.2H.8'],
  C: [6.8, 'M6 3.5V3.3A2.6 2.5 0 0 0 .8 3.3V6.7A2.6 2.5 0 0 0 6 6.7V6.5'], D: [6.8, 'M.8 0V10M.8.8H3.4A2.6 2.6 0 0 1 6 3.4V6.6A2.6 2.6 0 0 1 3.4 9.2H.8'],
  E: [6, 'M.8 0V10M.8.8H5.9M.8 5H5M.8 9.2H5.9'], F: [5.9, 'M.8 0V10M.8.8H5.9M.8 5H5'], G: [7, 'M6.1 3.4V3.3A2.65 2.5 0 0 0 .8 3.3V6.7A2.65 2.5 0 0 0 6.1 6.7V5.6H3.7'],
  H: [6.8, 'M.8 0V10M6 0V10M.8 5H6'], I: [1.6, 'M.8 0V10'], J: [6, 'M5.2 0V6.9A2.2 2.3 0 0 1 .8 6.9V6.3'], K: [7, 'M.8 0V10M6.5-.4L1.1 6.4M2.9 4.3L6.6 10.4'],
  L: [5.6, 'M.8 0V9.2H5.6'], M: [8.2, 'M.8 10V0M7.4 10V0M.9-.4L4.1 7.2L7.3-.4'], N: [6.9, 'M.8 10V0M6.1 10V0M.7-.4L6.2 10.4'],
  O: [7, 'M3.5.8A2.7 2.7 0 0 1 6.2 3.5V6.5A2.7 2.7 0 0 1 .8 6.5V3.5A2.7 2.7 0 0 1 3.5.8Z'], P: [6.6, 'M.8 0V10M.8.8H3.6A2.25 2.25 0 0 1 3.6 5.3H.8'],
  Q: [7, 'M3.5.8A2.7 2.7 0 0 1 6.2 3.5V6.5A2.7 2.7 0 0 1 .8 6.5V3.5A2.7 2.7 0 0 1 3.5.8ZM3.9 7L6.5 10.2'], R: [6.8, 'M.8 0V10M.8.8H3.6A2.25 2.25 0 0 1 3.6 5.3H.8M3.5 5.3L6.1 10.4'],
  S: [6.7, 'M5.8 3A2.45 2.2 0 0 0 .9 3C.9 5.7 5.9 4.3 5.9 7A2.55 2.2 0 0 1 .8 7'], T: [6, 'M0 .8H6M3 0V10'], U: [6.8, 'M.8 0V6.6A2.6 2.6 0 0 0 6 6.6V0'],
  V: [7.4, 'M.6-.4L3.5 9.4H3.9L6.8-.4'], W: [9.6, 'M.6-.4L2.7 9.8L4.8.8L6.9 9.8L9-.4'], X: [7, 'M.5-.4L6.5 10.4M6.5-.4L.5 10.4'], Y: [7.2, 'M.5-.4L3.6 5.5L6.7-.4M3.6 5.2V10'], Z: [6.4, 'M.4.8H5.5L.9 9.2H6.1'],
  0: [6.8, 'M3.4.8A2.6 2.8 0 0 1 6 3.6V6.4A2.6 2.8 0 0 1 .8 6.4V3.6A2.6 2.8 0 0 1 3.4.8Z'], 1: [3.4, 'M2.4 10V.2L.2 2.2'], 2: [6.5, 'M.9 3.3V3.1A2.35 2.3 0 0 1 5.6 3.1C5.6 5.4 1.3 6.9 1 9.2H6.1'],
  3: [6.5, 'M.9 2.9A2.3 2.1 0 1 1 3.2 4.8H2.3M3.2 4.8A2.4 2.2 0 1 1 .8 7'], 4: [7.2, 'M5 10V-.2L.8 7H7.1'], 5: [6.6, 'M5.7.8H1.5L1.2 4.9C2.4 3.7 5.8 3.8 5.8 6.6A2.5 2.6 0 0 1 .8 7'],
  6: [6.6, 'M5.6 2.9A2.4 2.1 0 0 0 .8 3.3V6.7M3.3 4.2A2.5 2.5 0 1 1 3.29 4.2'], 7: [6.2, 'M0 .8H5.2L1.9 10.4'], 8: [6.7, 'M3.35.8A2.1 2 0 1 1 3.34.8M3.35 4.8A2.5 2.2 0 1 1 3.34 4.8'],
  9: [6.6, 'M1 7.1A2.4 2.1 0 0 0 5.8 6.7V3.3M3.3.8A2.5 2.5 0 1 1 3.29.8'], '-': [4, 'M.4 5H3.6'], '.': [1.7, 'M.85 8.4V10'], '/': [5, 'M.5 10.4L4.5-.4'], ' ': [3.4, ''],
};
const cache = {};

export function textWidth(s, h, squeeze = 1) { let w = 0; for (const c of s) w += (G[c] || G[' '])[0] + GAP; return (w - GAP) * h / 10 * squeeze; }

/** Draw capitals and digits centred on (x, y). h: cap height. squeeze: narrower alphabet series. fit: largest allowed width. */
export function letter(g, s, x, y, h, { color = '#000', squeeze = 1, align = 0.5, weight = 1, fit = 1e9 } = {}) {
  const w0 = textWidth(s, h, squeeze); if (w0 > fit) squeeze *= fit / w0;
  const k = h / 10; g.save(); g.translate(x - textWidth(s, h, squeeze) * align, y - h / 2); g.scale(k * squeeze, k); g.strokeStyle = color; g.lineWidth = STROKE * weight; g.lineCap = 'butt'; g.lineJoin = 'miter'; g.miterLimit = 3;
  for (const c of s) { const [w, d] = G[c] || G[' ']; if (d) { g.save(); g.beginPath(); g.rect(-1, 0, w + 2, 10); g.clip(); g.stroke(cache[c] ||= new Path2D(d)); g.restore(); } g.translate(w + GAP, 0); }
  g.restore();
}
