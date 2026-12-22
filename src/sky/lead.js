// Two ways to march less without changing what is seen.
// lead: how far a small bundle of rays gets before any of them could meet cloud or rain. The view march starts there instead
// of leaping through the same clear air a hundred times over. The number of leaps that would have taken comes along, because
// the march gives up after so many, which is part of how the far horizon looks.
// idle: rays the cab hides. They are renewed in turn, one tile in eight per frame, so that the picture behind a pillar or the
// roof is there, finished, when a turn of the head uncovers it.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { DENSITY_GLSL } from './density.js';

export const CELL = 8;                              // rays per side of a bundle

export const IDLE_GLSL = /* glsl */`
uniform sampler2D tHidden; uniform mat4 uPrevVP; uniform float uAge; uniform int uTurn;
bool hidden(vec2 uv){ return textureLod(tHidden, uv, 0.0).r > 0.5; }
/* is this ray of the low-resolution picture left as it was? Its neighbours and what the filter makes of it must be hidden too */
bool idle(ivec2 ray, vec2 res){
  vec2 uv = (vec2(ray) + 0.5)/res, e = 2.0/res; if (uAge < 16.0 || ((ray.x >> 3)*3 + (ray.y >> 3)*5 + uTurn) % 8 == 0) return false;
  return hidden(uv) && hidden(uv + e) && hidden(uv - e) && hidden(uv + vec2(e.x, -e.y)) && hidden(uv + vec2(-e.x, e.y));
}
`;

const FRAG = SKY_LIB + DENSITY_GLSL + /* glsl */`
uniform vec2 uCells; uniform float uSpread; uniform vec3 uRight, uUp, uFwd;
void main(){
  vec2 ndc = gl_FragCoord.xy*uCells - 1.0; vec3 d = normalize(uFwd + ndc.x*uRight + ndc.y*uUp); float t = 0.0, n = 0.0;
  if (d.y > -0.06 - uSpread) {
    d.y = max(d.y, 0.0015); d = normalize(d); vec3 ro = vec3(uCamPos.x + uOrigin.x, uCamPos.y, uStorm.x - uCamPos.z), rd = vec3(d.x, d.y, -d.z);
    float tEnd = min(130000.0, (16200.0 - ro.y)/d.y), dy = max(d.y - uSpread, 0.0015), k = CU_LOW - ro.y, before = 0.0, tCu = k > 0.0 ? 2.0*k/(dy + sqrt(dy*dy + 3.14e-7*k)) : 0.0;
    for (int i = 0; i < 80; i++) {
      vec3 q = ro + rd*t; q.y += t*t*7.85e-8; float dist; cloudSigma(q, 0.0, -1, dist); dist = min((dist - uSpread*t)*0.8, 6000.0);
      if (dist < 40.0 + t*0.004 || t > tEnd) break;
      float next = t < tCu ? min(t + dist, tCu + 1.0) : t + dist, per = 0.5/(0.72*max(gLeap, 100.0)); n += (next - before)*per; before = t; t = next;
    }
  }
  gl_FragColor = vec4(t*0.000998, n, 0.0, 1.0);        /* km, rounded down */
}`;

export function createLead(ctx, shared, cam) {
  const local = { uCells: { value: new THREE.Vector2() }, uSpread: { value: 0 } }, pass = new Pass(FRAG, { ...U, ...shared, ...local, uRight: cam.uRight, uUp: cam.uUp, uFwd: cam.uFwd }, { name: 'sky-lead' });
  let rt = null;
  return {
    pass, get texture() { return rt.texture; },
    /** w, h: size of the ray target */
    resize(w, h) {
      rt?.dispose(); rt = makeRT(Math.ceil(w / CELL), Math.ceil(h / CELL), { format: THREE.RGFormat, min: THREE.NearestFilter, mag: THREE.NearestFilter });
      local.uCells.value.set(2 * CELL / w, 2 * CELL / h);
    },
    /** ray: angle between neighbouring rays */
    render(ray) { local.uSpread.value = ray * (CELL / 2 + 1) * 1.42; pass.render(ctx.renderer, rt); },
  };
}
