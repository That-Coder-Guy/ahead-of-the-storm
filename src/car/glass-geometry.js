// Glass panes and the shared description of the windshield surface, in JS and in GLSL.
// "m" everywhere below means metres on the unrolled windshield: m = uv * GLASS_SIZE, x to the right, y up the glass.
import * as THREE from 'three';
import { windshieldPoint, GLASS_SIZE } from '../core/dims.js';

/** GLSL twin of windshieldPoint(), plus the outward frame, used by the wiper vertex shader. */
export const WINDSHIELD_GLSL = /* glsl */`
vec3 windshieldPos(vec2 g){
  float s = g.x*2.0 - 1.0, k = s*s;
  return vec3(s*mix(0.80, 0.665, g.y), 1.115 + 0.66*g.y - 0.012*k*g.y, -0.98 + 0.60*g.y + 0.075*k - 0.03*sin(g.y*3.14159265));
}
/* tangents along +u and +v and the normal pointing out of the cab */
void windshieldFrame(vec2 g, out vec3 T, out vec3 B, out vec3 N){
  const float e = 0.004;
  T = normalize(windshieldPos(g + vec2(e, 0.0)) - windshieldPos(g - vec2(e, 0.0)));
  B = normalize(windshieldPos(g + vec2(0.0, e)) - windshieldPos(g - vec2(0.0, e)));
  N = normalize(cross(B, T)); B = cross(T, N);
}`;

/**
 * A pane from a parametric surface f(u, v) → [x, y, z], u to the right as seen from the driver, v up.
 * Attributes: position, uv (0..1 over the pane), aT (tangent along +u), normal (out of the cab).
 * span(v) → [u0, u1] trims rows, for panes that are not rectangles.
 */
export function paneGeometry(f, nu, nv, span = () => [0, 1]) {
  const pos = [], uv = [], tan = [], nor = [], idx = [], e = 1e-3;
  const p = (u, v) => new THREE.Vector3(...f(u, v));
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const v = j / nv, [u0, u1] = span(v), u = u0 + (u1 - u0) * i / nu, T = p(u + e, v).sub(p(u - e, v)).normalize(), B = p(u, v + e).sub(p(u, v - e)).normalize();
    pos.push(...f(u, v)); uv.push(u, v); tan.push(...T.toArray()); nor.push(...B.cross(T).normalize().toArray());
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(tan, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

export const WINDSHIELD = { size: GLASS_SIZE, point: windshieldPoint };

// ---------------------------------------------------------------- door glass and rear window, cut to the cockpit's frames
const lerp = (a, b, t) => a + (b - a) * t;
const Y0 = 1.092, Y1 = 1.671;                                       // belt line felt → top of the frame
const sideX = y => 0.80 - 0.135 * (y - 1.115) / 0.66;               // the glass plane contains the windshield's side edges
const front = y => lerp(-0.804, -0.318, (y - 1.100) / 0.572), back = y => lerp(0.433, 0.358, (y - 1.100) / 0.584);
const FRONT = -0.815, BACK = 0.44;

/**
 * Side panes share one water texture ("atlas"). rect = [x, y, w, h] of each pane in atlas metres.
 * u runs to the right as seen from the driver: toward the front on the left door, toward the back on the right door.
 */
export const ATLAS = { size: [2.51, 1.18], split: 1.255, rearY: 0.615 };
const door = side => (u, v) => { const y = lerp(Y0, Y1, v); return [side * sideX(y), y, side < 0 ? lerp(BACK, FRONT, u) : lerp(FRONT, BACK, u)]; };
/** where the glass starts and ends at height v, as u counted from the back */
const ends = v => { const y = lerp(Y0, Y1, v), f = z => (BACK - z) / (BACK - FRONT); return [f(back(y)), f(front(y))]; };
export const PANES = [
  { name: 'left',  rect: [0.00, 0.00, 1.24, 0.60], point: door(-1), span: ends },
  { name: 'right', rect: [1.27, 0.00, 1.24, 0.60], point: door(1), span: v => ends(v).map(u => 1 - u).reverse() },
  { name: 'rear',  rect: [0.00, 0.63, 1.12, 0.53], point: (u, v) => [lerp(0.56, -0.56, u), lerp(1.18, 1.71, v), 0.692] },
];
