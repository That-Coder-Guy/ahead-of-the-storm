// Printed graphics: instrument face, telltales, odometer digits, radio and heater panels, radio display, road map.
// Canvas channels are ink masks, coloured in the shader: R white ink (back-lit), G red/orange ink, B grey ink (not lit).
import * as THREE from 'three';

export const FACE = { w: 0.402, h: 0.136 };            // metres
const FONT = '"Helvetica Neue", Arial, "Liberation Sans", sans-serif';
const RAD = Math.PI / 180;
const CPU = { willReadFrequently: true };               // a canvas on the graphics card would wait until the driver is done compiling
/** Gauge layout in face metres, angles in degrees anticlockwise from +x. value range → sweep. Shared with the needles. */
export const GAUGES = {
  speed: { x: 0, y: -0.0015, R: 0.0635, a0: 214, a1: -34, lo: 0, hi: 100, len: 0.050 },
  tach: { x: 0.1235, y: -0.0015, R: 0.0480, a0: 208, a1: -28, lo: 0, hi: 6, len: 0.0365 },
  fuel: { x: -0.1595, y: 0.0165, R: 0.0290, a0: 150, a1: 30, lo: 0, hi: 1, len: 0.0245 },
  temp: { x: -0.0965, y: 0.0165, R: 0.0290, a0: 150, a1: 30, lo: 0, hi: 1, len: 0.0245 },
  oil: { x: -0.1595, y: -0.0475, R: 0.0290, a0: 150, a1: 30, lo: 0, hi: 1, len: 0.0245 },
  volts: { x: -0.0965, y: -0.0475, R: 0.0290, a0: 150, a1: 30, lo: 0, hi: 1, len: 0.0245 },
};
export const ODO = { x: -0.0035, y: -0.0240, cw: 0.0047, ch: 0.0074 };
export const PRNDL = { x: 0.0005, y: -0.0368, step: 0.0088, marks: ['P', 'R', 'N', 'D', '2', '1'] };

function texture(canvas, renderer, mips = true) {
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = mips; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
}
/** 2-D context with metres as units, origin at the centre, +y up; text helper keeps glyphs upright. */
function sheet(w, h, px) {
  const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * h / w); const g = c.getContext('2d', CPU), k = px / w; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const X = x => (x + w / 2) * k, Y = y => (h / 2 - y) * k; g.lineCap = 'butt';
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

export function drawFace(renderer, metric, canvas) {
  const p = sheet(FACE.w, FACE.h, 2560), G = GAUGES; const ang = (q, v) => q.a0 + (q.a1 - q.a0) * (v - q.lo) / (q.hi - q.lo);
  // ---- speedometer. The needle works in mph; km/h marks are placed at their true positions
  const s = G.speed, K = 1.609344;
  const scale = (max, step, minor, unit, r0, r1, rt, size, w) => {
    for (let v = 0; v <= max + 1e-6; v += minor) { const a = ang(s, v / unit), big = Math.abs(v / step - Math.round(v / step)) < 1e-6, mid = !big && Math.abs(v / (step / 2) - Math.round(v / (step / 2))) < 1e-6; p.ink('white'); p.tick(s.x, s.y, a, big ? r0 : mid ? lerp(r0, r1, 0.25) : lerp(r0, r1, 0.45), r1, big ? w : w * 0.55); }
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  if (!metric) {
    scale(100, 10, 2, 1, s.R - 0.0072, s.R, 0, 0, 0.00105); p.ink('white');
    for (let v = 0; v <= 100; v += 10) { const a = ang(s, v) * RAD, r = s.R - 0.0148 - (v === 100 ? 0.0018 : 0); p.text(String(v), s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, 0.0114, { weight: 700, squeeze: 0.90 }); }
    p.ink('grey'); for (let v = 0; v <= 160; v += 20) { const a = ang(s, v / K); p.tick(s.x, s.y, a, 0.0340, 0.0358, 0.0005); const r = 0.0302; p.text(String(v), s.x + Math.cos(a * RAD) * r, s.y + Math.sin(a * RAD) * r, 0.0040, { weight: 500 }); }
    p.ink('white'); p.text('MPH', s.x, s.y + 0.0205, 0.0046, { weight: 600, space: 0.0003 }); p.ink('grey'); p.text('km/h', s.x, s.y + 0.0140, 0.0038);
  } else {
    scale(160, 20, 5, K, s.R - 0.0072, s.R, 0, 0, 0.00105); p.ink('white');
    for (let v = 0; v <= 160; v += 20) { const a = ang(s, v / K) * RAD, r = s.R - 0.0140 - (v >= 100 ? 0.0010 : 0); p.text(String(v), s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, 0.0092, { weight: 700, squeeze: 0.86 }); }
    p.ink('grey'); for (let v = 0; v <= 100; v += 10) { const a = ang(s, v); p.tick(s.x, s.y, a, 0.0350, 0.0370, 0.0005); const r = 0.0313; p.text(String(v), s.x + Math.cos(a * RAD) * r, s.y + Math.sin(a * RAD) * r, 0.0038); }
    p.ink('white'); p.text('km/h', s.x, s.y + 0.0205, 0.0048, { weight: 600 }); p.ink('grey'); p.text('MPH', s.x, s.y + 0.0140, 0.0036);
  }
  p.ink('white'); p.arc(s.x, s.y, s.R + 0.0004, s.a0 + 0.4, s.a1 - 0.4, 0.0006);
  // ---- tachometer
  const t = G.tach; for (let v = 0; v <= 6.0001; v += 0.25) { const a = ang(t, v), big = Math.abs(v - Math.round(v)) < 1e-6, mid = Math.abs(v * 2 - Math.round(v * 2)) < 1e-6; p.ink(v >= 4.99 ? 'red' : 'white'); p.tick(t.x, t.y, a, t.R - (big ? 0.0060 : mid ? 0.0045 : 0.0030), t.R, big ? 0.00100 : 0.00055); }
  for (let v = 0; v <= 6; v++) { p.ink(v >= 5 ? 'red' : 'white'); const a = ang(t, v) * RAD, r = t.R - 0.0112; p.text(String(v), t.x + Math.cos(a) * r, t.y + Math.sin(a) * r, 0.0088, { weight: 700 }); }
  p.ink('red'); p.arc(t.x, t.y, t.R + 0.0016, ang(t, 5), ang(t, 6), 0.0014); p.ink('white'); p.arc(t.x, t.y, t.R + 0.0004, t.a0 + 0.4, ang(t, 5), 0.0006);
  p.ink('grey'); p.text('RPM', t.x, t.y - 0.0180, 0.0038, { weight: 600 }); p.text('× 1000', t.x, t.y - 0.0232, 0.0034);
  // ---- four small gauges
  const small = (q, labels, icon, redFrom) => {
    for (let i = 0; i <= 8; i++) { const v = i / 8, a = ang(q, v); const red = redFrom && redFrom(v); p.ink(red ? 'red' : 'white'); p.tick(q.x, q.y, a, q.R - (i % 4 === 0 ? 0.0056 : 0.0034), q.R, i % 4 === 0 ? 0.0010 : 0.0006); }
    p.ink('white'); p.arc(q.x, q.y, q.R + 0.0003, q.a0 + 0.8, q.a1 - 0.8, 0.0005);
    const put = (s2, a, r) => p.text(s2, q.x + Math.cos(a * RAD) * r, q.y + Math.sin(a * RAD) * r, 0.0056, { weight: 600 }); p.ink('white'); put(labels[0], q.a0 + 1, q.R - 0.0098); put(labels[1], q.a1 - 1, q.R - 0.0098); icon(q.x, q.y + 0.0100);
  };
  const { g, X, Y, k } = p; const box = (x, y, w, h, r = 0.0004) => { g.beginPath(); g.roundRect(X(x - w / 2), Y(y + h / 2), w * k, h * k, r * k); };
  const pump = (x, y) => { p.ink('white'); box(x - 0.0006, y, 0.0034, 0.0054); g.fill(); p.ink('off'); box(x - 0.0006, y + 0.0013, 0.0020, 0.0014, 0.0001); g.fill(); p.ink('white'); box(x - 0.0006, y - 0.0028, 0.0046, 0.0007, 0.0001); g.fill(); g.lineWidth = 0.0005 * k; p.path([[x + 0.0011, y + 0.0002], [x + 0.0019, y + 0.0002], [x + 0.0019, y - 0.0016], [x + 0.0027, y - 0.0016], [x + 0.0027, y + 0.0014], [x + 0.0018, y + 0.0024]], false); g.stroke(); };
  const thermo = (x, y) => { p.ink('white'); g.beginPath(); g.arc(X(x), Y(y - 0.0014), 0.0011 * k, 0, 7); g.fill(); box(x, y + 0.0009, 0.0010, 0.0040); g.fill(); for (const d of [0.0020, 0.0010]) p.line(x + 0.0004, y + d, x + 0.0018, y + d, 0.0004); g.lineWidth = 0.0004 * k; for (const yy of [-0.0030]) { g.beginPath(); for (let i = 0; i <= 20; i++) { const xx = -0.003 + i * 0.0003; const fn = i ? 'lineTo' : 'moveTo'; g[fn](X(x + xx), Y(y + yy + 0.0003 * Math.sin(i * 1.25))); } g.stroke(); } };
  const can = (x, y) => { p.ink('white'); p.path([[x - 0.0026, y + 0.0006], [x + 0.0012, y + 0.0006], [x + 0.0030, y + 0.0016], [x + 0.0012, y - 0.0016], [x - 0.0026, y - 0.0016]]); g.fill(); box(x - 0.0008, y + 0.0014, 0.0014, 0.0008, 0.0001); g.fill(); g.beginPath(); g.arc(X(x + 0.0032), Y(y - 0.0004), 0.0005 * k, 0, 7); g.fill(); };
  const batt = (x, y) => { p.ink('white'); g.lineWidth = 0.0005 * k; box(x, y - 0.0002, 0.0058, 0.0036, 0.0003); g.stroke(); box(x - 0.0017, y + 0.0021, 0.0012, 0.0008, 0.0001); g.fill(); box(x + 0.0017, y + 0.0021, 0.0012, 0.0008, 0.0001); g.fill(); p.line(x - 0.0024, y, x - 0.0010, y, 0.0005); p.line(x + 0.0010, y, x + 0.0024, y, 0.0005); p.line(x + 0.0017, y - 0.0007, x + 0.0017, y + 0.0007, 0.0005); };
  small(G.fuel, ['E', 'F'], pump, v => v < 0.1); small(G.temp, ['C', 'H'], thermo, v => v > 0.9); small(G.oil, ['L', 'H'], can, v => v < 0.1); small(G.volts, ['8', '18'], batt, v => v < 0.1 || v > 0.9);
  // ---- shift quadrant and odometer window
  p.ink('white'); PRNDL.marks.forEach((m, i) => p.text(m, PRNDL.x + (i - 2.5) * PRNDL.step, PRNDL.y, 0.0060, { weight: 700 })); p.ink('grey');
  g.lineWidth = 0.0004 * k; box(ODO.x + ODO.cw * 0.5 + 0.0012, ODO.y, ODO.cw * 7 + 0.0030, ODO.ch + 0.0016, 0.0008); g.stroke();
  // fine moulded frames around the gauge groups
  p.ink('#000014'); g.lineWidth = 0.0005 * k; box(-0.128, 0, 0.133, 0.128, 0.006); g.stroke();
  if (canvas) { canvas.image = p.c; canvas.needsUpdate = true; return canvas; }
  return texture(p.c, renderer);
}

/** Telltale atlas: one row of square cells. R = glyph. */
export const TELL = ['left', 'right', 'high', 'cruise', 'engine', 'battery', 'oil', 'brake', 'belt'];
export function drawTelltales(renderer) {
  const S = 128, n = TELL.length, c = document.createElement('canvas'); c.width = S * n; c.height = S; const g = c.getContext('2d', CPU); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, S); g.fillStyle = g.strokeStyle = '#f00'; g.lineJoin = 'round';
  const cell = (i, f) => { g.save(); g.translate(S * i + S / 2, S / 2); g.lineWidth = 8; g.beginPath(); f(); g.restore(); };
  const P = pts => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const arrow = s => () => { P([[-50 * s, 0], [-4 * s, -40], [-4 * s, -17], [44 * s, -17], [44 * s, 17], [-4 * s, 17], [-4 * s, 40]]); g.fill(); };
  cell(0, arrow(1)); cell(1, arrow(-1));
  cell(2, () => { g.arc(8, 0, 30, -Math.PI / 2, Math.PI / 2); g.lineTo(-4, 30); g.quadraticCurveTo(-14, 0, -4, -30); g.closePath(); g.fill(); g.beginPath(); for (let i = -2; i <= 2; i++) { g.moveTo(-18, i * 13); g.lineTo(-50, i * 13); } g.stroke(); });
  const word = (s, size, dy = 0) => () => { g.font = `700 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, dy); };
  cell(3, word('CRUISE', 32)); cell(4, () => { word('CHECK', 34, -18)(); word('ENGINE', 32, 18)(); });
  cell(5, () => { g.strokeRect(-42, -20, 84, 50); g.fillRect(-32, -34, 18, 12); g.fillRect(14, -34, 18, 12); g.moveTo(-30, 4); g.lineTo(-12, 4); g.moveTo(12, 4); g.lineTo(30, 4); g.moveTo(21, -5); g.lineTo(21, 13); g.stroke(); });
  cell(6, () => { P([[-44, -8], [14, -8], [46, -24], [14, 24], [-44, 24]]); g.fill(); g.fillRect(-26, -22, 22, 10); g.beginPath(); g.arc(48, 6, 6, 0, 7); g.fill(); });
  cell(7, word('BRAKE', 36)); cell(8, () => { g.arc(0, -32, 13, 0, 7); g.fill(); g.beginPath(); P([[-24, -12], [24, -12], [20, 40], [-20, 40]]); g.stroke(); g.beginPath(); g.moveTo(-20, 36); g.lineTo(20, -8); g.stroke(); });
  return texture(c, renderer);
}
/** Digits 0-9 stacked bottom to top (v = digit/10). */
export function drawDigits(renderer) {
  const W = 64, H = 100, c = document.createElement('canvas'); c.width = W; c.height = H * 10; const g = c.getContext('2d', CPU); g.fillStyle = '#000'; g.fillRect(0, 0, W, H * 10); g.fillStyle = '#f00'; g.font = `600 78px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) g.fillText(String(i), W / 2, H * (9 - i) + H * 0.54); const t = texture(c, renderer); t.wrapT = THREE.RepeatWrapping; return t;
}

/** Radio face labels, 182 × 54 mm. */
export function drawRadio(renderer) {
  const p = sheet(0.182, 0.054, 1024); p.ink('white'); const s = 0.0030;
  ['1', '2', '3', '4', '5', '6'].forEach((t, i) => p.text(t, -0.0475 + i * 0.019, -0.0195, 0.0040, { weight: 600 }));
  p.text('VOL', -0.0755, -0.0215, s, { weight: 600 }); p.text('TUNE', 0.0755, -0.0215, s, { weight: 600 }); p.text('AM FM', -0.0755, 0.0215, s, { weight: 600 }); p.text('CLOCK', 0.0755, 0.0215, s, { weight: 600 });
  p.ink('grey'); p.text('AUTO REVERSE CASSETTE', 0, -0.0010, 0.0024, { space: 0.0002 }); return texture(p.c, renderer);
}
/** Heater panel, 182 × 52 mm. */
export function drawHvac(renderer) {
  const p = sheet(0.182, 0.052, 1024), { g, X } = p; p.ink('white');
  const modes = ['OFF', 'MAX', 'A/C', 'VENT', 'BI-LEV', 'HEAT', 'DEF']; modes.forEach((m, i) => p.text(m, -0.0795 + i * 0.0172, 0.0205, 0.0030, { weight: 600, squeeze: 0.95 }));
  p.text('COOL', -0.0755, -0.0215, 0.0030, { weight: 600 }); p.ink('red'); p.text('HOT', 0.0225, -0.0215, 0.0030, { weight: 600 });
  const w = g.createLinearGradient(X(-0.066), 0, X(0.016), 0); w.addColorStop(0, '#00a'); w.addColorStop(0.5, '#200'); w.addColorStop(1, '#0c0'); g.fillStyle = w; p.path([[-0.066, -0.0215], [0.016, -0.0232], [0.016, -0.0198]]); g.fill();
  p.ink('white'); for (let i = 0; i <= 4; i++) { const a = 220 - i * 65; p.text(['O', '1', '2', '3', '4'][i], 0.066 + Math.cos(a * RAD) * 0.0195, 0.0005 + Math.sin(a * RAD) * 0.0195, 0.0036, { weight: 600 }); } p.text('FAN', 0.066, -0.0225, 0.0030, { weight: 600 });
  return texture(p.c, renderer);
}

/** Vacuum-fluorescent radio display, redrawn when its text changes. */
export function createDisplay(renderer) {
  const c = document.createElement('canvas'); c.width = 768; c.height = 144; const g = c.getContext('2d', CPU), t = texture(c, renderer); let last = '';
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  const seg = (ch, x, y, w, h) => { // slanted seven-segment digit; unlit segments stay faintly visible
    const q = 11, S = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] };
    for (const n in S) { const [a, b, d, e] = S[n], on = (SEG[ch] || '').includes(n); g.strokeStyle = on ? '#fff' : '#0b0b0b'; g.lineWidth = q; g.lineCap = 'butt'; const dx = a === d ? 0 : 8, dy = a === d ? 8 : 0, sl = yy => (1 - yy) * 9; g.beginPath(); g.moveTo(x + a * w + dx + sl(b), y + b * h + dy); g.lineTo(x + d * w - dx + sl(e), y + e * h - dy); g.stroke(); }
  };
  return {
    texture: t,
    set(clock, temp, unit) {
      const key = clock + temp + unit; if (key === last) return; last = key; g.fillStyle = '#000'; g.fillRect(0, 0, 768, 144);
      const [h, m] = clock.split(':'); const H = h.padStart(2, ' '); seg(H[0], 34, 30, 40, 84); seg(H[1], 104, 30, 40, 84); g.fillStyle = '#fff'; g.fillRect(172, 50, 11, 11); g.fillRect(168, 86, 11, 11); seg(m[0], 200, 30, 40, 84); seg(m[1], 270, 30, 40, 84);
      const T = String(temp).padStart(3, ' '); [...T].forEach((ch, i) => seg(ch, 470 + i * 68, 30, 40, 84)); g.fillStyle = '#fff'; g.font = `700 46px ${FONT}`; g.textAlign = 'left'; g.fillText('°' + unit, 684, 62); g.font = `700 22px ${FONT}`; g.fillText('OUT', 414, 48); g.fillText('SIDE', 414, 72); g.fillRect(380, 26, 3, 92); t.needsUpdate = true;
    },
  };
}

/** The road map on the dash: invented county roads on cream paper. sRGB canvas. */
export function drawMap(renderer) {
  const W = 1024, H = 480, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', CPU); let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#ddd5bd'; g.fillRect(0, 0, W, H); g.fillStyle = '#d3d8b8'; for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(r() * W, r() * H, 60 + r() * 120, 30 + r() * 70, r() * 3, 0, 7); g.fill(); }
  g.strokeStyle = '#8fb4cf'; g.lineWidth = 4; for (let j = 0; j < 3; j++) { g.beginPath(); let y = 80 + j * 160; g.moveTo(0, y); for (let x = 0; x < W; x += 16) { y += (r() - 0.5) * 16; g.lineTo(x, y); } g.stroke(); }
  g.strokeStyle = '#b9b2a0'; g.lineWidth = 1.5; for (let x = 30; x < W; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 20; y < H; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  for (const [col, w, n] of [['#a8584c', 3, 4], ['#b98d4a', 4, 1]]) { g.strokeStyle = col; g.lineWidth = w; for (let i = 0; i < n; i++) { const y = (i + 0.6) / (n + 0.2) * H; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + (r() - 0.5) * 90, W * 0.6, y + (r() - 0.5) * 90, W, y + (r() - 0.5) * 60); g.stroke(); } }
  g.fillStyle = '#4a4640'; g.font = `500 15px ${FONT}`; for (const n of ['Dry Creek', 'Anselm', 'Weller', 'Tryon Jct', 'Broken Fork', 'Loup City Rd', 'Merrin', 'Oconto Flat', 'Sargo', 'Hyde', 'Callan']) { const x = 40 + r() * (W - 160), y = 24 + r() * (H - 40); g.beginPath(); g.arc(x - 8, y - 5, 3.4, 0, 7); g.fill(); g.fillText(n, x, y); }
  const t = texture(c, renderer); return t;
}
