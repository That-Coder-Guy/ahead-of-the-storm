// Drawing paper for everything printed inside the truck: a canvas in metres that becomes a texture.
import * as THREE from 'three';

export const FONT = '"Helvetica Neue", Arial, "Liberation Sans", sans-serif', RAD = Math.PI / 180;
export const CPU = { willReadFrequently: true };        // a canvas on the graphics card would wait until the driver is done compiling

export function texture(canvas, renderer, mips = true) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = mips; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
}
/** 2-D context with metres as units, +y up, (ox, oy) in the middle; the text helper keeps glyphs upright. Its colours are ink masks, coloured in the
    shader (cockpit-instrument.js): R white ink, lit from behind; G orange ink; B grey ink, not lit. */
export function sheet(w, h, px, ox = 0, oy = 0) {
  const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * h / w); const g = c.getContext('2d', CPU), k = px / w; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const X = x => (x - ox + w / 2) * k, Y = y => (h / 2 - y + oy) * k; g.lineCap = 'butt';
  const p = {
    c, g, k, X, Y,
    ink: s => { g.fillStyle = g.strokeStyle = { white: '#f00', red: '#0f0', grey: '#00f', off: '#000' }[s] || s; },
    line: (x0, y0, x1, y1, t) => { g.lineWidth = t * k; g.beginPath(); g.moveTo(X(x0), Y(y0)); g.lineTo(X(x1), Y(y1)); g.stroke(); },
    arc: (x, y, r, a0, a1, t) => { g.lineWidth = t * k; g.beginPath(); g.arc(X(x), Y(y), r * k, -a0 * RAD, -a1 * RAD, a1 > a0); g.stroke(); },
    tick: (x, y, a, r0, r1, t) => p.line(x + Math.cos(a * RAD) * r0, y + Math.sin(a * RAD) * r0, x + Math.cos(a * RAD) * r1, y + Math.sin(a * RAD) * r1, t),
    text: (s, x, y, size, { weight = 500, align = 'center', squeeze = 1, space = 0 } = {}) => { g.font = `${weight} ${size * k}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; if ('letterSpacing' in g) g.letterSpacing = `${space * k}px`; g.save(); g.translate(X(x), Y(y) + size * k * 0.04); g.scale(squeeze, 1); g.fillText(s, 0, 0); g.restore(); },
    path: (pts, close = true) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); if (close) g.closePath(); },
  };
  return p;
}
