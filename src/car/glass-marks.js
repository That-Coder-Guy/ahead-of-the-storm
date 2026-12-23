// The marks every windshield carries: the maker's block low in the passenger's corner and the small "AS1" under the blue band, whose line tells how
// far down it may reach. Printed to be read from outside, so the driver sees them the wrong way round. No real maker's name.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { windshieldPoint, GLASS_SIZE } from '../core/dims.js';

/** middle of the mark on the glass (uv), its size in metres, the part of the sheet it uses (pixels) */
const MARKS = [
  { at: [0.974, 0.795], size: [0.026, 0.0104], rect: [0, 0, 160, 64] },
  { at: [0.900, 0.215], size: [0.052, 0.0260], rect: [160, 0, 256, 128] },
], SHEET = [416, 128];

function sheet() {
  const c = document.createElement('canvas'); [c.width, c.height] = SHEET; const g = c.getContext('2d'); g.fillStyle = g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const say = (t, x, y, px, w) => { g.font = `600 ${px}px Arial, Helvetica, sans-serif`; g.fillText(t, x, y, w); };
  g.fillRect(14, 8, 132, 5); say('AS1', 80, 40, 44, 126);
  g.lineWidth = 4; g.beginPath(); g.ellipse(288, 26, 44, 19, 0, 0, Math.PI * 2); g.stroke(); say('SAFETY', 288, 27, 18, 70);
  say('LAMINATED  AS1', 288, 63, 22, 230); say('SOLAR  M 60', 288, 88, 20, 230); say('MADE IN U.S.A.', 288, 112, 17, 200);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

export function glassMarks() {
  const pos = [], uv = [], idx = [];
  for (const { at: [u, v], size: [w, h], rect: [x, y, rw, rh] } of MARKS) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const n = pos.length / 3; if (i < 0 && j < 0) idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    const p = windshieldPoint(u + i * w / 2 / GLASS_SIZE[0], v + j * h / 2 / GLASS_SIZE[1]); pos.push(p[0], p[1] - 0.0008, p[2] + 0.0006);   // a hair inside the glass
    uv.push((x + rw * (0.5 - i / 2)) / SHEET[0], 1 - (y + rh * (0.5 - j / 2)) / SHEET[1]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'glass-marks', uniforms: { ...U, tMarks: { value: sheet() } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `${SKY_LIB}\nvarying vec2 vUv; varying vec3 vAmb; void main(){ vUv = uv; vec3 up = vec3(0.0, 1.0, 0.0); vAmb = ambient(up) + flashIrradiance(uCamPos, up); gl_Position = projectionMatrix*(modelViewMatrix*vec4(position, 1.0)); }`,
    fragmentShader: 'uniform sampler2D tMarks; varying vec2 vUv; varying vec3 vAmb; void main(){ gl_FragColor = vec4(dot(vAmb, vec3(0.2126, 0.7152, 0.0722))*vec3(0.37, 0.37, 0.35), texture2D(tMarks, vUv).a*0.70); }' }));   /* grey ceramic: darker than the sky, paler than the grass */
  m.name = 'glass-marks'; m.renderOrder = 22; return m;
}
