// Printed graphics of the dash that are not dials: radio, heater, lamp switch and the small switches share one sheet; the radio's display; the road map.
import * as THREE from 'three';
import { CPU, FONT, RAD, sheet, texture } from './cockpit-sheet.js';

/** Base AM/FM radio, 202 x 86 mm, and the heater with three knobs. Offsets from the middle of each, metres. */
export const RADIO = { x: -0.081, y: 1.256, w: 0.202, h: 0.086, knobs: [[-0.0692, 0.0168, 0.0108], [-0.0698, -0.0172, 0.0095]], window: [0.0345, 0.0236, 0.1280, 0.0292], digits: [0.0440, 0.0218, 0.0640, 0.0144], sliders: [[-0.0420, 0.0184], [-0.0420, -0.0179]], bar: [0.0314, -0.0171, 0.1188, 0.0258],
  keys: [[-0.0187, 0.0146], [-0.0009, 0.0148], [0.0205, 0.0112], [0.0345, 0.0112], [0.0482, 0.0112], [0.0620, 0.0114], [0.0795, 0.0088]] };
export const HVAC = { x: -0.0820, y: 1.180, w: 0.201, h: 0.053, knobs: [-0.0572, 0.0055, 0.0680], ky: -0.0028 };
/** Where each print lies on the sheet: middle and size, metres. The sheet is SIDE metres square. */
export const SIDE = 0.210, CELL = { radio: [0, 0.061, 0.202, 0.086], heater: [0, -0.011, 0.201, 0.053], lamp: [-0.069, -0.072, 0.068, 0.062], cargo: [-0.008, -0.061, 0.047, 0.038], key: [0.043, -0.066, 0.047, 0.050], brake: [-0.008, -0.092, 0.050, 0.020], bag: [0.043, -0.097, 0.040, 0.008], lighter: [0.086, -0.052, 0.018, 0.018] };

/** One sheet for all of them. Ink masks, coloured in cockpit-radio.js: red = white ink, green = red ink, blue = blue ink, green and blue together = shade. */
export function drawPanel(renderer) {
  const p = sheet(SIDE, SIDE, 2048), { g, k } = p, W = '#f00', at = name => { const [ox, oy] = CELL[name]; return { X: x => p.X(x + ox), Y: y => p.Y(y + oy), t: (s, x, y, size, o) => p.text(s, x + ox, y + oy, size, { weight: 600, ...o }), l: (a, b, c, d, w) => p.line(a + ox, b + oy, c + ox, d + oy, w), arc: (x, y, r, a, b, w) => p.arc(x + ox, y + oy, r, a, b, w), dot: (x, y, r) => { g.beginPath(); g.arc(p.X(x + ox), p.Y(y + oy), r * k, 0, 7); g.fill(); }, poly: (pts, fill = true, w = 0.0005) => { p.path(pts.map(([x, y]) => [x + ox, y + oy])); if (fill) g.fill(); else { g.lineWidth = w * k; g.lineJoin = 'round'; g.stroke(); } } }; };
  const ink = c => { g.fillStyle = g.strokeStyle = c; }, S = { squeeze: 0.92 };
  { // radio
    const c = at('radio'); ink('#c00'); const small = 0.0032;
    c.t('VOLUME • BAL', -0.0725, 0.0330, small, S); c.t('RECALL', -0.0800, 0.0296, 0.0026, S); c.t('TUNE • FADE', -0.0712, -0.0032, small, S); c.t('AM-FM', -0.0782, -0.0066, 0.0026, S); c.t('TREB', -0.0560, 0.0044, 0.0028, S); c.t('BASS', -0.0560, -0.0308, 0.0028, S);
    for (const [y, a, b] of [[0.0168, 'R', 'L'], [-0.0172, 'F', 'R']]) { c.t(a, -0.0893, y + 0.0046, 0.0026); c.t(b, -0.0893, y - 0.0046, 0.0026); c.l(-0.0900, y, -0.0862, y, 0.0009); }
    for (const y of [0.0185, -0.0175]) for (let i = 0; i < 9; i++) c.l(-0.0546 - 0.0013 * i / 8 - 0.0002, y + 0.0090 - i * 0.00235, -0.0530, y + 0.0090 - i * 0.00235, 0.0008);
    c.t('SCAN', -0.0101, 0.0062, 0.0028, S); c.l(-0.0190, 0.0062, -0.0150, 0.0062, 0.0004); c.l(-0.0190, 0.0062, -0.0190, 0.0044, 0.0004); c.l(-0.0052, 0.0062, -0.0012, 0.0062, 0.0004); c.l(-0.0012, 0.0062, -0.0012, 0.0044, 0.0004);
    c.t('SEEK', -0.0101, 0.0014, 0.0032, S); for (const d of [-1, 1]) c.poly([[-0.0101 + d * 0.0060, 0.0033], [-0.0101 + d * 0.0060, -0.0001], [-0.0101 + d * 0.0096, 0.0016]], false, 0.0005);
    ['1', '3', '5', '7'].forEach((s, i) => c.t(s, 0.0205 + i * 0.0138, 0.0016, 0.0034)); for (let i = 0; i < 3; i++) c.dot(0.0274 + i * 0.0138, 0.0018, 0.0008); c.t('SET', 0.0795, 0.0016, 0.0030, S);
  }
  { // heater: fan, warmth, where the air goes
    const c = at('heater'), [a, b, m] = HVAC.knobs, y0 = HVAC.ky, deg = (x, d, r) => [x + Math.cos(d * RAD) * r, y0 + Math.sin(d * RAD) * r]; ink(W);
    for (let i = 0; i < 4; i++) { const w = i * 90 + 20, q = r => [-0.0890 + Math.cos(w * RAD) * r, 0.0140 + Math.sin(w * RAD) * r], n = [-Math.sin(w * RAD), Math.cos(w * RAD)], o = q(0.0021); g.lineWidth = 0.00045 * k; g.beginPath(); g.ellipse(c.X(o[0] + n[0] * 0.0006), c.Y(o[1] + n[1] * 0.0006), 0.0017 * k, 0.0012 * k, -w * RAD, 0, 7); g.stroke(); } c.dot(-0.0890, 0.0140, 0.0004);
    c.t('OFF', -0.0785, 0.0128, 0.0050, S); c.t('LO', -0.0632, 0.0176, 0.0050, S); c.t('HI', -0.0348, 0.0036, 0.0050, S); for (const d of [139, 76, 45]) { const p0 = deg(a, d, 0.0200), p1 = deg(a, d, 0.0228); c.l(...p0, ...p1, 0.0010); }
    // blue from cold and red from hot run past each other at the top, each tapering out
    const taper = (from, to, r, w, colour) => { ink(colour); g.beginPath(); for (let i = 0; i <= 40; i++) { const q = deg(b, from + (to - from) * i / 40, r + w * 0.5); g[i ? 'lineTo' : 'moveTo'](c.X(q[0]), c.Y(q[1])); } for (let i = 40; i >= 0; i--) { const t = i / 40, q = deg(b, from + (to - from) * t, r + w * 0.5 - w * (t > 0.35 ? 1 - (t - 0.35) / 0.65 * 0.92 : 1)); g.lineTo(c.X(q[0]), c.Y(q[1])); } g.closePath(); g.fill(); const e = deg(b, from, r); c.dot(...e, w / 2); };
    taper(154, 58, 0.0226, 0.0026, '#00f'); taper(6, 128, 0.0210, 0.0026, '#0f0'); ink(W);
    const sit = (x, y, s = 1) => { c.dot(x + 0.0019 * s, y + 0.0026 * s, 0.00085 * s); g.lineJoin = 'round'; g.lineCap = 'round'; c.l(x + 0.0010 * s, y + 0.0008 * s, x - 0.0002 * s, y - 0.0014 * s, 0.0013 * s); c.l(x - 0.0002 * s, y - 0.0016 * s, x - 0.0024 * s, y - 0.0006 * s, 0.0010 * s); c.l(x - 0.0024 * s, y - 0.0006 * s, x - 0.0036 * s, y - 0.0026 * s, 0.0009 * s); g.lineCap = 'butt'; };
    const arrow = (x, y, dx, dy, s = 1) => { c.l(x - dx * 0.0024 * s, y - dy * 0.0024 * s, x, y, 0.0006 * s); c.poly([[x + dx * 0.0010 * s, y + dy * 0.0010 * s], [x - dy * 0.0009 * s - dx * 0.0004 * s, y + dx * 0.0009 * s - dy * 0.0004 * s], [x + dy * 0.0009 * s - dx * 0.0004 * s, y - dx * 0.0009 * s - dy * 0.0004 * s]]); };
    const glass = (x, y, s) => { c.poly([[x - 0.0038 * s, y + 0.0014 * s], [x - 0.0020 * s, y + 0.0024 * s], [x, y + 0.0027 * s], [x + 0.0020 * s, y + 0.0024 * s], [x + 0.0038 * s, y + 0.0014 * s], [x + 0.0024 * s, y - 0.0016 * s], [x, y - 0.0010 * s], [x - 0.0024 * s, y - 0.0016 * s]], false, 0.0005 * s); for (const i of [-1, 0, 1]) { g.lineWidth = 0.0005 * s * k; g.beginPath(); for (let j = 0; j <= 10; j++) g[j ? 'lineTo' : 'moveTo'](c.X(x + i * 0.0012 * s + Math.sin(j / 10 * 6.28) * 0.0003 * s), c.Y(y - 0.0028 * s + j * 0.00043 * s)); g.stroke(); } };
    sit(m - 0.0226, 0.0040); arrow(m - 0.0252, 0.0064, 1, 0); sit(m - 0.0160, 0.0184); arrow(m - 0.0186, 0.0212, 1, 0); arrow(m - 0.0208, 0.0182, 0, -1); sit(m + 0.0010, 0.0210); arrow(m - 0.0026, 0.0214, 0, -1); sit(m + 0.0172, 0.0176); arrow(m + 0.0132, 0.0172, 0, -1); glass(m + 0.0150, 0.0226, 0.72); glass(m + 0.0236, 0.0046, 1.0);
    for (const [f, t] of [[153, 100], [80, 27]]) { const r = 0.0196, mid = (f + t) / 2; c.arc(m, y0, r, mid + 3, f - 3, 0.0005); c.arc(m, y0, r, t + 3, mid - 3, 0.0005); c.dot(...deg(m, mid, r), 0.0004); for (const [d, s] of [[f, 1], [t, -1]]) { const q = deg(m, d, r); arrow(q[0], q[1], -Math.sin(d * RAD) * s, Math.cos(d * RAD) * s, 0.7); } }
  }
  { // lamp switch
    const c = at('lamp'), sun = (x, y) => { g.lineWidth = 0.0005 * k; g.beginPath(); g.arc(c.X(x), c.Y(y), 0.0016 * k, 0, 7); g.stroke(); c.l(x - 0.0006, y - 0.0016, x - 0.0006, y - 0.0030, 0.0005); c.l(x + 0.0006, y - 0.0016, x + 0.0006, y - 0.0030, 0.0005); for (let i = 0; i < 7; i++) { const d = (-30 + i * 40) * RAD; c.l(x + Math.cos(d) * 0.0024, y + Math.sin(d) * 0.0024, x + Math.cos(d) * 0.0038, y + Math.sin(d) * 0.0038, 0.0005); } };
    ink('#d00'); c.t('OFF', -0.0275, 0.0030, 0.0046, S); sun(-0.0045, 0.0236); for (const d of [-1, 1]) { g.lineWidth = 0.0005 * k; g.beginPath(); g.arc(c.X(-0.0235 + d * 0.0014), c.Y(0.0210), 0.0011 * k, 0, 7); g.stroke(); for (const j of [-1, 0, 1]) c.l(-0.0235 + d * 0.0031, 0.0210 + j * 0.0007, -0.0235 + d * 0.0046, 0.0210 + j * 0.0014, 0.0004); }
    c.t('DOME OVERRIDE', -0.0010, -0.0226, 0.0038, { squeeze: 0.86 }); c.dot(0.0158, 0.0080, 0.0007); c.dot(0.0158, 0.0018, 0.0007);
  }
  { const c = at('cargo'); ink('#d00'); c.t('CARGO LAMP', 0, 0.0145, 0.0040, { squeeze: 0.90 }); }
  { // key that turns the passenger's airbag off
    const c = at('key'); ink('#d00'); c.t('PASSENGER', -0.0036, 0.0170, 0.0038, { squeeze: 0.86 }); c.t('AIR BAG OFF', 0, 0.0062, 0.0038, { squeeze: 0.86 }); c.l(-0.0007, 0.0024, 0.0007, 0.0024, 0.0014); c.l(0.0112, -0.0085, 0.0126, -0.0085, 0.0014); c.t('ON', 0.0164, -0.0085, 0.0038, { squeeze: 0.86 });
    c.dot(0.0128, 0.0190, 0.0013); g.lineCap = 'round'; c.l(0.0122, 0.0162, 0.0112, 0.0146, 0.0007); c.l(0.0112, 0.0146, 0.0130, 0.0140, 0.0007); c.l(0.0130, 0.0168, 0.0156, 0.0146, 0.0006); g.lineCap = 'butt'; c.dot(0.0152, 0.0176, 0.0011);
  }
  { const c = at('brake'); ink('#b00'); g.lineWidth = 0.0007 * k; g.beginPath(); g.arc(c.X(-0.0150), c.Y(0), 0.0038 * k, 0, 7); g.stroke(); c.t('P', -0.0150, 0, 0.0052); c.arc(-0.0150, 0, 0.0053, 140, 220, 0.0007); c.arc(-0.0150, 0, 0.0053, -40, 40, 0.0007); c.t('BRAKE', -0.0066, 0.0031, 0.0054, { align: 'left' }); c.t('RELEASE', -0.0066, -0.0031, 0.0054, { align: 'left' }); }
  { // letters sunk into the airbag door: shade along their upper edges, light along the lower
    const c = at('bag'), o = { weight: 700, space: 0.0002, squeeze: 1.1 }; ink('#600'); c.t('AIR BAG', 0, -0.0004, 0.0052, o); ink('#0aa'); c.t('AIR BAG', 0, 0.0002, 0.0052, o); }
  { const c = at('lighter'); ink('#e00'); g.save(); g.translate(c.X(0), c.Y(0)); g.rotate(-0.5); g.fillRect(-0.0010 * k, -0.0011 * k, 0.0052 * k, 0.0020 * k); g.fillRect(-0.0024 * k, -0.0011 * k, 0.0010 * k, 0.0020 * k); g.lineWidth = 0.0005 * k; g.beginPath(); g.moveTo(-0.0032 * k, -0.0008 * k); g.bezierCurveTo(-0.0046 * k, -0.0024 * k, -0.0026 * k, -0.0030 * k, -0.0040 * k, -0.0046 * k); g.stroke(); g.restore(); }
  return texture(p.c, renderer);
}

/** Vacuum-fluorescent display of the radio: the clock, or the station for a moment. Redrawn when its text changes. */
export function createDisplay(renderer) {
  const c = document.createElement('canvas'); c.width = 640; c.height = 144; const g = c.getContext('2d', CPU), t = texture(c, renderer); let last = '';
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  const seg = (ch, x, y, w, h) => { // slanted seven-segment digit; unlit segments stay faintly visible
    const q = 10, S = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] };
    for (const n in S) { const [a, b, d, e] = S[n], on = (SEG[ch] || '').includes(n); g.strokeStyle = on ? '#fff' : '#080808'; g.lineWidth = q; g.lineCap = 'butt'; const dx = a === d ? 0 : 7, dy = a === d ? 7 : 0, sl = yy => (1 - yy) * 9; g.beginPath(); g.moveTo(x + a * w + dx + sl(b), y + b * h + dy); g.lineTo(x + d * w - dx + sl(e), y + e * h - dy); g.stroke(); }
  };
  return {
    texture: t,
    /** four digits, a mark after the second (':' clock) or before the last ('.' station), the band */
    set(digits, mark, band) {
      const key = digits + mark + band; if (key === last) return; last = key; g.fillStyle = '#000'; g.fillRect(0, 0, 640, 144);
      [...digits].forEach((ch, i) => seg(ch, 150 + i * 78 + (i > 1 ? 22 : 0), 28, 44, 88)); g.fillStyle = '#fff'; if (mark === ':') { g.fillRect(313, 50, 11, 11); g.fillRect(309, 86, 11, 11); } else g.fillRect(389, 108, 11, 11);
      g.font = `700 34px ${FONT}`; g.textAlign = 'left'; if (band) g.fillText(band, 520, 112); t.needsUpdate = true;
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
