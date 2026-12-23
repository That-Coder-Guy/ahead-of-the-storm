// Glass panes and the shared description of the windshield surface, in JS and in GLSL.
// "m" everywhere below means metres on the unrolled windshield: m = uv * GLASS_SIZE, x to the right, y up the glass.
import * as THREE from 'three';
import { windshieldPoint, GLASS_SIZE, SIDE_WINDOW, SIDE_GLASS_Z, REAR_WINDOW, sideGlassX, table } from '../core/dims.js';

/** GLSL twin of windshieldPoint(), plus the outward frame, used by the wiper vertex shader. */
export const WINDSHIELD_GLSL = /* glsl */`
vec3 windshieldPos(vec2 g){
  float s = g.x*2.0 - 1.0, v = g.y, k = s*s, k3 = k*k*k, b = 0.04*v*(1.0 - v);
  return vec3(s*(0.842 - 0.152*v), 1.248 + 0.457*v - (1.0 - v)*0.033*pow(abs(s), 2.6) - v*0.029*k + 0.777*b,
    -1.133 + 0.565*v + (1.0 - v)*(0.1264*k + 0.0416*k3) + v*(0.0531*k + 0.0299*k3) - 0.629*b);
}
/* tangents along +u and +v and the normal pointing out of the cab */
void windshieldFrame(vec2 g, out vec3 T, out vec3 B, out vec3 N){
  const float e = 0.004;
  T = normalize(windshieldPos(g + vec2(e, 0.0)) - windshieldPos(g - vec2(e, 0.0)));
  B = normalize(windshieldPos(g + vec2(0.0, e)) - windshieldPos(g - vec2(0.0, e)));
  N = normalize(cross(B, T)); B = cross(T, N);
}
/* The glass is a tenth wider than its uv metres at the cowl, a quarter at the corners there, and narrower at the roof. This turns true metres
   on the glass around g, x along +u, into "m", so that a stamp put into the water texture is round and of the right size on the pane. */
mat2 trueMetres(vec2 g){
  const float e = 0.004; vec3 U = (windshieldPos(g + vec2(e, 0.0)) - windshieldPos(g - vec2(e, 0.0)))/(2.0*e), V = (windshieldPos(g + vec2(0.0, e)) - windshieldPos(g - vec2(0.0, e)))/(2.0*e);
  float u = length(U), lean = dot(U, V)/u, up = length(V - U*(lean/u)); return mat2(${GLASS_SIZE[0].toFixed(3)}/u, 0.0, -${GLASS_SIZE[0].toFixed(3)}*lean/(u*up), ${GLASS_SIZE[1].toFixed(3)}/up);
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

// ---------------------------------------------------------------- door glass and rear window
// The panes reach to the outer edge of their mouldings, whose 20 mm cover the rim. The door glass starts where the mirror's black foot ends.
const lerp = (a, b, t) => a + (b - a) * t, flip = l => l.map(([z, y]) => [y, z]);
const Y0 = 1.135, Y1 = 1.684, RIM = 0.010, FRONT = SIDE_GLASS_Z - RIM, BACK = 0.19;
const frontLine = table(flip(SIDE_WINDOW.slice(0, 10))), backLine = table(flip(SIDE_WINDOW.slice(9).reverse()));
/** where the side window starts and ends at height y */
export const windowFront = y => Math.max(frontLine(y), SIDE_GLASS_Z), windowBack = backLine;
/** The door glass is a curved sheet: its height is measured along the curve, so that water on it keeps its shape */
const curve = []; { let l = 0; for (let i = 0; i <= 40; i++) { const y = lerp(Y0, Y1, i / 40); if (i) l += Math.hypot(y - curve[i - 1][1], sideGlassX(y) - sideGlassX(curve[i - 1][1])); curve.push([l, y]); } }
const DOOR_W = BACK - FRONT, DOOR_H = curve[40][0], doorY = table(curve, true), W = REAR_WINDOW, REAR_W = 2 * W.half0 + 2 * RIM, REAR_H = Math.hypot(W.y1 - W.y0, W.z1 - W.z0) + 2 * RIM, rise = REAR_H / (REAR_H - 2 * RIM), edge = RIM / REAR_H;

/** GLSL: how far a point (z, y) of the door glass is inside the visible opening, m. The frame's lines, straightened to 5 mm. */
export const WINDOW_GLSL = /* glsl */`
float inWindow(vec2 p){ return min(p.x - max(${SIDE_GLASS_Z}, ${SIDE_GLASS_Z} + 1.035*(p.y - 1.307)), min(min(0.178 - p.x, 1.680 - p.y), p.y - 1.150)); }`;

/**
 * Side panes share one water texture ("atlas"). rect = [x, y, w, h] of each pane in atlas metres.
 * u runs to the right as seen from the driver: toward the front on the left door, toward the back on the right door.
 */
export const ATLAS = { size: [2 * DOOR_W + 0.03, DOOR_H + REAR_H + 0.03], split: DOOR_W + 0.015, rearY: DOOR_H + 0.015 };
const door = side => (u, v) => { const y = doorY(v * DOOR_H); return [side * sideGlassX(y), y, side < 0 ? lerp(BACK, FRONT, u) : lerp(FRONT, BACK, u)]; };
/** where the glass starts and ends at height v, as u counted from the back */
const ends = v => { const y = doorY(v * DOOR_H), f = z => (BACK - z) / DOOR_W; return [f(windowBack(y)), f(windowFront(y) - RIM)]; };
export const PANES = [
  { name: 'left',  rect: [0, 0, DOOR_W, DOOR_H], point: door(-1), span: ends },
  { name: 'right', rect: [DOOR_W + 0.03, 0, DOOR_W, DOOR_H], point: door(1), span: v => ends(v).map(u => 1 - u).reverse() },
  { name: 'rear',  rect: [0, DOOR_H + 0.03, REAR_W, REAR_H], point: (u, v) => { const t = (v - edge) * rise; return [(0.5 - u) * REAR_W, lerp(W.y0, W.y1, t), lerp(W.z0, W.z1, t)]; }, span: v => { const h = (lerp(W.half0, W.half1, (v - edge) * rise) + RIM) / REAR_W; return [0.5 - h, 0.5 + h]; } },
];
