// Printed graphics of the dash that are not dials: radio and heater faces, the radio's display, the road map.
import * as THREE from 'three';
import { CPU, FONT, RAD, sheet, texture } from './cockpit-sheet.js';

/** Radio face, 202 x 86 mm: volume and tuning at the left, tone sliders, one long bar of keys under the window. */
export const RADIO = { x: -0.080, y: 1.258, w: 0.202, h: 0.086 }, HVAC = { x: -0.080, y: 1.184, w: 0.201, h: 0.053, knobs: [-0.0605, 0.0025, 0.0640] };
export const KEYS = ['\u25C0', '\u25B6', '1', '2', '3', '4', 'SET'].map((t, i) => ({ t, x: -0.032 + i * 0.0195, y: -0.0265 }));
export function drawRadio(renderer) {
  const p = sheet(RADIO.w, RADIO.h, 1024), o = { weight: 600 }; p.ink('white');
  KEYS.forEach(k => p.text(k.t, k.x, k.y - 0.0105, 0.0036, o)); p.text('SEEK', KEYS[0].x + 0.0098, KEYS[0].y + 0.0100, 0.0030, o);
  p.text('VOLUME', -0.078, 0.0010, 0.0030, o); p.text('TUNE', -0.078, -0.0375, 0.0030, o); p.text('TREB', -0.0475, 0.0360, 0.0028, o); p.text('BASS', -0.0325, 0.0360, 0.0028, o); return texture(p.c, renderer);
}
/** Heater, 201 x 53 mm: fan, temperature, where the air goes. */
export function drawHvac(renderer) {
  const p = sheet(HVAC.w, HVAC.h, 1024), { g, X, Y, k } = p, [a, b, c] = HVAC.knobs, R = 0.0205, o = { weight: 600 }, put = (s, x, deg, size = 0.0034) => p.text(s, x + Math.cos(deg * RAD) * (R + 0.002), Math.sin(deg * RAD) * R - 0.002, size, o); p.ink('white');
  put('OFF', a, 180); put('LO', a, 118); put('HI', a, 0); for (const d of [90, 62, 32]) p.tick(a, -0.002, d, 0.0190, 0.0205, 0.0008);
  const w = g.createLinearGradient(X(b - R), 0, X(b + R), 0); w.addColorStop(0, '#00c'); w.addColorStop(0.5, '#204'); w.addColorStop(1, '#0c0'); g.strokeStyle = w; g.lineWidth = 0.0024 * k; g.beginPath(); g.arc(X(b), Y(-0.002), R * k, -200 * RAD, 20 * RAD); g.stroke();
  p.ink('white'); for (const [i, d] of [188, 140, 90, 40, -8].entries()) { const x = c + Math.cos(d * RAD) * R, y = Math.sin(d * RAD) * R - 0.002; g.beginPath(); g.arc(X(x), Y(y + 0.0014), 0.0010 * k, 0, 7); g.fill(); p.line(x, y + 0.0004, x, y - 0.0020, 0.0009); p.line(x, y - 0.0020, x + 0.0018, y - 0.0020, 0.0008); if (i < 3) p.line(x - 0.0034, y, x - 0.0014, y, 0.0006); if (i > 1) p.line(x - 0.0034, y - 0.0026, x - 0.0014, y - 0.0026, 0.0006); }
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
