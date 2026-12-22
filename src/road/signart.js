// Artwork for every sign, drawn at real MUTCD sizes in metres into two canvas atlases:
// a fixed one, and a small one that is repainted as mile numbers, road names and town distances change.
import * as THREE from 'three';
import { letter } from './lettering.js';

const WHITE = '#dcdcd6', YELLOW = '#f0ae08', GREEN = '#0a6340', RED = '#a01219', BLACK = '#121212', BLUE = '#12427e';
const SIZE = 2048;

const round = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
/** panel with a contrasting border line, origin at its centre */
const panel = (g, w, h, bg, line, inset = 0.012, lw = 0.016, r = 0.045) => { g.fillStyle = bg; g.fillRect(-w / 2 - 0.05, -h / 2 - 0.05, w + 0.1, h + 0.1); if (line) { g.strokeStyle = line; g.lineWidth = lw; round(g, -w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, r); g.stroke(); } };
/** warning signs are squares standing on a corner: the art is drawn upright inside a rotated panel */
const warning = art => g => { panel(g, 0.762, 0.762, YELLOW, BLACK, 0.016, 0.016, 0.04); g.save(); g.rotate(-Math.PI / 4); art(g); g.restore(); };

const cow = g => { // standing cow, facing left
  g.fillStyle = BLACK; g.beginPath(); g.moveTo(-0.235, -0.075); g.lineTo(-0.262, -0.02); g.lineTo(-0.238, 0.004); g.lineTo(-0.196, -0.012); g.lineTo(-0.150, 0.03); g.lineTo(-0.142, 0.075);
  g.lineTo(-0.150, 0.185); g.lineTo(-0.118, 0.185); g.lineTo(-0.108, 0.082); g.lineTo(-0.088, 0.185); g.lineTo(-0.058, 0.185); g.lineTo(-0.066, 0.075); g.quadraticCurveTo(0.03, 0.095, 0.105, 0.062); g.lineTo(0.128, 0.092); g.lineTo(0.118, 0.185); g.lineTo(0.150, 0.185);
  g.lineTo(0.166, 0.092); g.lineTo(0.178, 0.185); g.lineTo(0.208, 0.185); g.lineTo(0.200, 0.06); g.quadraticCurveTo(0.222, 0.0, 0.214, -0.07); g.lineTo(0.236, -0.02); g.lineTo(0.238, 0.07); g.lineTo(0.250, 0.07); g.lineTo(0.250, -0.03); g.quadraticCurveTo(0.235, -0.105, 0.195, -0.108);
  g.quadraticCurveTo(0.02, -0.088, -0.115, -0.108); g.lineTo(-0.170, -0.098); g.lineTo(-0.182, -0.132); g.lineTo(-0.196, -0.098); g.closePath(); g.fill();
};
const truck = g => { // truck on a downgrade
  g.save(); g.rotate(0.21); g.fillStyle = BLACK; g.fillRect(-0.225, -0.135, 0.265, 0.165); g.fillRect(-0.225, 0.036, 0.40, 0.022);
  g.beginPath(); g.moveTo(0.055, 0.03); g.lineTo(0.055, -0.095); g.lineTo(0.118, -0.095); g.lineTo(0.152, -0.035); g.lineTo(0.205, -0.022); g.lineTo(0.205, 0.05); g.lineTo(0.055, 0.05); g.fill();
  g.fillStyle = YELLOW; g.beginPath(); g.moveTo(0.074, -0.076); g.lineTo(0.108, -0.076); g.lineTo(0.130, -0.034); g.lineTo(0.074, -0.034); g.fill();
  for (const x of [-0.178, -0.105, 0.155]) { g.fillStyle = YELLOW; g.beginPath(); g.arc(x, 0.062, 0.042, 0, 7); g.fill(); g.fillStyle = BLACK; g.beginPath(); g.arc(x, 0.062, 0.031, 0, 7); g.fill(); }
  g.restore(); g.fillStyle = BLACK; g.beginPath(); g.moveTo(-0.27, 0.055); g.lineTo(0.27, 0.172); g.lineTo(0.27, 0.198); g.lineTo(-0.27, 0.198); g.fill();
};
const curveArrow = dir => g => { // W1-2
  g.save(); g.scale(dir, 1); g.strokeStyle = BLACK; g.lineWidth = 0.062; g.beginPath(); g.moveTo(-0.075, 0.27); g.lineTo(-0.075, 0.12); g.quadraticCurveTo(-0.075, 0.0, 0.0, -0.075); g.lineTo(0.062, -0.137); g.stroke();
  g.fillStyle = BLACK; g.beginPath(); g.moveTo(0.158, -0.233); g.lineTo(0.140, -0.052); g.lineTo(-0.023, -0.215); g.fill(); g.restore();
};
const wagon = (g, x, y, s) => { // covered wagon and a pair of oxen, as on the state route marker
  g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = BLACK; g.beginPath(); g.moveTo(0.02, -0.02); g.quadraticCurveTo(0.03, -0.60, 0.16, -0.62); g.quadraticCurveTo(0.5, -0.50, 0.84, -0.66); g.quadraticCurveTo(0.96, -0.55, 0.92, -0.02); g.closePath(); g.lineWidth = 0.05; g.strokeStyle = BLACK; g.stroke();
  for (const k of [0.24, 0.47, 0.70]) { g.lineWidth = 0.025; g.beginPath(); g.moveTo(k, -0.03); g.quadraticCurveTo(k + 0.03, -0.35, k, -0.57); g.stroke(); } g.fillRect(0.0, -0.03, 0.95, 0.14);
  for (const k of [0.2, 0.76]) { g.lineWidth = 0.045; g.beginPath(); g.arc(k, 0.2, 0.16, 0, 7); g.stroke(); g.lineWidth = 0.018; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(k - Math.cos(a) * 0.15, 0.2 - Math.sin(a) * 0.15); g.lineTo(k + Math.cos(a) * 0.15, 0.2 + Math.sin(a) * 0.15); g.stroke(); } }
  for (const o of [-0.62, -1.18]) { g.beginPath(); g.ellipse(o + 0.24, -0.08, 0.23, 0.12, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(o - 0.02, -0.13, 0.09, 0.07, -0.5, 0, 7); g.fill(); for (const l of [0.08, 0.15, 0.34, 0.41]) g.fillRect(o + l, 0.0, 0.035, 0.34); }
  g.fillRect(-0.95, 0.02, 0.98, 0.022); g.restore();
};

// name: [width m, height m, pixels per metre, art, corner radius]. shape: 0 rounded rectangle, 1 octagon, 2 pennant
const ART = {
  speed: { w: 0.762, h: 0.914, px: 620, draw(g) { panel(g, 0.762, 0.914, WHITE, BLACK); letter(g, 'SPEED', 0, -0.330, 0.117, { squeeze: 0.93 }); letter(g, 'LIMIT', 0, -0.163, 0.117, { squeeze: 0.93 }); letter(g, '65', 0, 0.165, 0.345, { squeeze: 0.90, weight: 1.06 }); } },
  route: { w: 0.61, h: 0.61, px: 720, draw(g) { panel(g, 0.61, 0.61, BLACK); g.fillStyle = WHITE; round(g, -0.283, -0.283, 0.566, 0.566, 0.05); g.fill(); wagon(g, 0.045, -0.175, 0.165); letter(g, 'NEBRASKA', 0, -0.075, 0.048, { squeeze: 0.98 }); letter(g, '92', 0, 0.112, 0.265, { squeeze: 0.95 }); } },
  west: { w: 0.61, h: 0.305, px: 620, draw(g) { panel(g, 0.61, 0.305, WHITE, BLACK, 0.01, 0.012, 0.03); letter(g, 'WEST', 0, 0, 0.152); } },
  east: { w: 0.61, h: 0.305, px: 620, draw(g) { panel(g, 0.61, 0.305, WHITE, BLACK, 0.01, 0.012, 0.03); letter(g, 'EAST', 0, 0, 0.152); } },
  curveL: { w: 0.762, h: 0.762, px: 560, turn: 1, draw: warning(curveArrow(-1)) },
  curveR: { w: 0.762, h: 0.762, px: 560, turn: 1, draw: warning(curveArrow(1)) },
  hill: { w: 0.762, h: 0.762, px: 560, turn: 1, draw: warning(truck) },
  crossroad: { w: 0.762, h: 0.762, px: 560, turn: 1, draw: warning(g => { g.fillStyle = BLACK; g.fillRect(-0.038, -0.28, 0.076, 0.56); g.fillRect(-0.235, -0.038, 0.47, 0.076); }) },
  cattle: { w: 0.762, h: 0.762, px: 560, turn: 1, draw: warning(cow) },
  winds: { w: 0.762, h: 0.762, px: 640, turn: 1, draw: warning(g => { letter(g, 'GUSTY', 0, -0.155, 0.105); letter(g, 'WINDS', 0, 0.0, 0.105); letter(g, 'AREA', 0, 0.155, 0.105); }) },
  water: { w: 0.762, h: 0.762, px: 640, turn: 1, draw: warning(g => { letter(g, 'WATCH', 0, -0.205, 0.088, { squeeze: 0.9 }); letter(g, 'FOR', 0, -0.082, 0.088, { squeeze: 0.9 }); letter(g, 'WATER', 0, 0.042, 0.088, { squeeze: 0.9 }); letter(g, 'ON ROAD', 0, 0.166, 0.088, { squeeze: 0.78 }); }) },
  stop: { w: 0.762, h: 0.762, px: 560, shape: 1, draw(g) { g.fillStyle = WHITE; g.fillRect(-0.45, -0.45, 0.9, 0.9); g.fillStyle = RED; g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, r = 0.365 / Math.cos(Math.PI / 8); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); letter(g, 'STOP', 0, 0, 0.254, { color: WHITE, squeeze: 0.86 }); } },
  noPass: { w: 1.22, h: 0.914, px: 440, shape: 2, draw(g) { panel(g, 1.22, 0.914, YELLOW); g.strokeStyle = BLACK; g.lineWidth = 0.02; g.lineJoin = 'round'; g.beginPath(); g.moveTo(-0.592, -0.418); g.lineTo(0.545, 0); g.lineTo(-0.592, 0.418); g.closePath(); g.stroke(); letter(g, 'NO', -0.40, -0.165, 0.115); letter(g, 'PASSING', -0.20, 0, 0.115, { squeeze: 0.92 }); letter(g, 'ZONE', -0.33, 0.165, 0.115); } },
  adopt: { w: 1.22, h: 0.914, px: 520, draw(g) { panel(g, 1.22, 0.914, BLUE, WHITE); letter(g, 'ADOPT A HIGHWAY', 0, -0.30, 0.092, { color: WHITE, squeeze: 0.88 }); g.fillStyle = WHITE; g.fillRect(-0.545, -0.195, 1.09, 0.43); letter(g, 'WILLOW TABLE', 0, -0.075, 0.105, { color: BLUE, squeeze: 0.95 }); letter(g, '4-H CLUB', 0, 0.105, 0.105, { color: BLUE, squeeze: 0.95 }); letter(g, 'NEXT 2 MILES', 0, 0.335, 0.082, { color: WHITE, squeeze: 0.9 }); } },
};
export const MARKER = { w: 0.254, h: 0.610 }, PLATE = { w: 0.914, h: 0.229 }, TOWNS = { w: 1.98, h: 0.762 };
export const DYN = { W: 1024, H: 1536 };

function texture(canvas, aniso) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

export function createSignArt(ctx) {
  const aniso = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy());
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { alpha: false, willReadFrequently: true }); }; // painted by the CPU: the graphics card is busy compiling, and flush() reads back
  const g = mk(SIZE, SIZE); g.fillStyle = '#888'; g.fillRect(0, 0, SIZE, SIZE);
  // shelf packing with a gutter; art bleeds past the edge so mip levels stay clean
  const art = {}; let x = 0, y = 0, row = 0;
  for (const [name, a] of Object.entries(ART).sort((p, q) => q[1].h * q[1].px - p[1].h * p[1].px)) {
    const w = Math.ceil(a.w * a.px), h = Math.ceil(a.h * a.px), pad = 12; if (x + w + pad * 2 > SIZE) { x = 0; y += row; row = 0; } row = Math.max(row, h + pad * 2);
    g.save(); g.beginPath(); g.rect(x, y, w + pad * 2, h + pad * 2); g.clip(); g.translate(x + pad + w / 2, y + pad + h / 2); g.scale(a.px, a.px); a.draw(g); g.restore();
    art[name] = { w: a.w, h: a.h, shape: a.shape || 0, turn: a.turn || 0, dyn: 0, rect: [(x + pad) / SIZE, 1 - (y + pad + h) / SIZE, w / SIZE, h / SIZE] };
    x += w + pad * 2;
  }
  if (y + row > SIZE) console.warn('road signs: atlas overflow');

  const d = mk(DYN.W, DYN.H); d.fillStyle = GREEN; d.fillRect(0, 0, DYN.W, DYN.H);
  const cell = (cx, cy, pw, ph, size) => ({ ...size, shape: 0, turn: 0, dyn: 1, rect: [cx / DYN.W, 1 - (cy + ph) / DYN.H, pw / DYN.W, ph / DYN.H] });
  const slots = { marker: [], plate: [], towns: [] }, shown = {}, fresh = [];   // fresh: rectangles painted since the last flush
  const paint = (key, value, cx, cy, pw, ph, size, draw) => {
    if (shown[key] === value) return; shown[key] = value;
    d.save(); d.beginPath(); d.rect(cx - 6, cy - 6, pw + 12, ph + 12); d.clip(); d.fillStyle = GREEN; d.fillRect(cx - 6, cy - 6, pw + 12, ph + 12); d.translate(cx + pw / 2, cy + ph / 2); d.scale(pw / size.w, ph / size.h); draw(d); d.restore(); fresh.push([cx - 6, cy - 6, pw + 12, ph + 12]);
  };
  const dynTex = texture(d.canvas, aniso), staticTex = texture(g.canvas, aniso);
  const mod = (n, m) => ((n % m) + m) % m, at = new THREE.Vector2();
  let sent = false;
  return {
    art, staticTex, dynTex,
    /** mile marker artwork for a mile number (slots are shared modulo 8) */
    marker(n, mile) {
      const i = mod(n, 8), cx = 8 + i * 127, cy = 8, pw = 110, ph = 264;
      paint('m' + i, mile, cx, cy, pw, ph, MARKER, c => { panel(c, MARKER.w, MARKER.h, GREEN, WHITE, 0.008, 0.009, 0.025); letter(c, 'MILE', 0, -0.225, 0.062, { color: WHITE, squeeze: 0.78 }); const s = String(mile), h = s.length > 2 ? 0.112 : 0.125, y0 = 0.048 - (s.length - 1) * (h + 0.024) / 2; [...s].forEach((q, k) => letter(c, q, 0, y0 + k * (h + 0.024), h, { color: WHITE })); });
      return slots.marker[i] ||= cell(cx, cy, pw, ph, MARKER);
    },
    plate(n, text) {
      const i = mod(n, 16), cx = 8 + (i & 1) * 508, cy = 296 + (i >> 1) * 100, pw = 344, ph = 86;
      paint('p' + i, text, cx, cy, pw, ph, PLATE, c => { panel(c, PLATE.w, PLATE.h, GREEN, WHITE, 0.008, 0.009, 0.025); letter(c, text, 0, 0, 0.125, { color: WHITE, squeeze: 0.95, fit: 0.80 }); });
      return slots.plate[i] ||= cell(cx, cy, pw, ph, PLATE);
    },
    towns(i, lines) {
      const cx = 8 + i * 510, cy = 1112, pw = 496, ph = 191, t = lines.map(l => l.join(' ')).join('|');
      paint('t' + i, t, cx, cy, pw, ph, TOWNS, c => { panel(c, TOWNS.w, TOWNS.h, GREEN, WHITE, 0.016, 0.018, 0.06); lines.forEach((l, k) => { const y = (k - (lines.length - 1) / 2) * 0.29; letter(c, l[0], -0.88, y, 0.152, { color: WHITE, align: 0, squeeze: 0.95 }); letter(c, String(l[1]), 0.88, y, 0.152, { color: WHITE, align: 1, squeeze: 0.95 }); }); });
      return slots.towns[i] ||= cell(cx, cy, pw, ph, TOWNS);
    },
    /** Send up to `n` new cells to the GPU. Only what changed: the whole canvas would cost a visible hitch every mile */
    flush(n = 1) {
      if (!sent && fresh.length) { sent = dynTex.needsUpdate = true; fresh.length = 0; }
      for (; n > 0 && fresh.length; n--) { // turned upside down by hand: Firefox refuses to flip a part of a texture
        const [x, y, w, h] = fresh.shift(), top = d.getImageData(x, y, w, h).data, px = new Uint8Array(top.length); for (let j = 0, r = w * 4; j < h; j++) px.set(top.subarray((h - 1 - j) * r, (h - j) * r), j * r);
        dynTex.flipY = false; ctx.renderer.copyTextureToTexture(new THREE.DataTexture(px, w, h), dynTex, null, at.set(x, DYN.H - y - h)); dynTex.flipY = true;
      }
    },
  };
}
