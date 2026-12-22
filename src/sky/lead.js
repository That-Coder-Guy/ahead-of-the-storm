// Three ways to march less without changing what is seen.
// lead: how far a small bundle of rays gets before any of them could meet cloud or rain. The view march starts there instead
// of leaping through the same clear air a hundred times over. The number of leaps that would have taken comes along, because
// the march gives up after so many, which is part of how the far horizon looks. And behind the last place where any of them
// could meet something, the march is over.
// rest: once the picture has settled only every other tile of rays is renewed in a frame, and only one in four where the direction
// has been in view for a while and the head is still. temporal.js moves along what is there: fewer rays make it slower to change,
// not coarser, and clouds take their time.
// idle: rays the cab hides. They are renewed in turn, one tile in eight per frame, so that the picture behind a pillar or the
// roof is there, finished, when a turn of the head uncovers it.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { DENSITY_GLSL } from './density.js';

export const CELL = 8;                              // rays per side of a bundle

export const IDLE_GLSL = /* glsl */`
uniform sampler2D tHidden, tLead; uniform mat4 uPrevVP; uniform float uAge; uniform int uTurn; uniform bool uRest, uSwing;
bool hidden(vec2 uv){ return textureLod(tHidden, uv, 0.0).r > 0.5; }
/* is it this tile's turn to rest? */
bool rests(ivec2 ray){ return uRest && texelFetch(tLead, ray >> 3, 0).a < 0.0; }
/* was this direction on last frame's screen, at least this many rays from its edge? */
bool seen(vec3 d, vec2 res, float margin){ vec4 p = uPrevVP*vec4(d, 0.0); return all(lessThan(abs(p.xy), (1.0 - 2.0*margin/res)*p.w)); }
/* is this ray of the low-resolution picture left as it was? */
bool idle(ivec2 ray, vec2 res){
  if (rests(ray)) return true; ivec2 t = ray >> 3; if (!uRest || (t.x*3 + t.y*5 + uTurn) % 8 == 1) return false;
  vec2 uv = (vec2(ray) + 0.5)/res, e = 2.0/res;      /* its neighbours and what the filter makes of it must be hidden too */
  return hidden(uv) && hidden(uv + e) && hidden(uv - e) && hidden(uv + vec2(e.x, -e.y)) && hidden(uv + vec2(-e.x, e.y));
}
`;

const FRAG = SKY_LIB + DENSITY_GLSL + IDLE_GLSL + /* glsl */`
uniform vec2 uCells; uniform float uSpread, uLow; uniform vec3 uRight, uUp, uFwd;
/* how often what this tile shows has been renewed since it came into view. tLead is the last frame's here */
float renewed(ivec2 t, vec3 d){
  vec4 p = uPrevVP*vec4(d, 0.0); if (uAge < 1.0 || p.w <= 0.0) return 0.0; vec2 r = (p.xy/p.w + 1.0)/uCells; float a = 99.0;
  for (int i = 0; i < 4; i++) { vec2 k = r + vec2(float(i & 1), float(i >> 1))*0.75 - 0.375; if (k != clamp(k, vec2(0.0), vec2(textureSize(tLead, 0)))) return 0.0; a = min(a, abs(texelFetch(tLead, ivec2(k), 0).a)); }
  return a;
}
void main(){
  vec2 ndc = gl_FragCoord.xy*uCells - 1.0; vec3 d = normalize(uFwd + ndc.x*uRight + ndc.y*uUp); float lead = 0.0, n = 0.0, end = 1000.0;
  ivec2 b = ivec2(gl_FragCoord.xy); int turn = b.x*3 + b.y*5 + uTurn; float age = max(renewed(b, d), 0.5);
  if (uRest && ((turn & 1) == 0 || (turn & 3) == 3 && age > 24.0 && !uSwing)) age = -age; else age = min(age + 1.0, 60.0);
  if (age < 0.0 && seen(d, 2.0/uCells, 1.2)) { gl_FragColor = vec4(0.0, 0.0, 0.0, age); return; }      /* all of it was in view */
  if (d.y > uLow - uSpread) {
    d.y = max(d.y, 0.0015); d = normalize(d); vec3 ro = vec3(uCamPos.x + uOrigin.x, uCamPos.y, uStorm.x - uCamPos.z), rd = vec3(d.x, d.y, -d.z);
    float tEnd = min(130000.0, (16200.0 - ro.y)/d.y), t = 0.0, before = 0.0, dy = max(d.y - uSpread, 0.0015), tCu = reachesHeight(CU_LOW, ro.y, dy), tHigh = reachesHeight(CU_HIGH, ro.y, dy); bool clear = true;
    for (int i = 0; i < 96; i++) {
      vec3 q = ro + rd*t; q.y += t*t*7.85e-8; float dist, least = 40.0 + t*0.004; cloudSigma(q, 0.0, -1, dist);
      dist = (dist - uSpread*t)*0.8; bool storm = dist < least; float cu = (gLeapCu - uSpread*t)*0.8, both = min(dist, cu);
      if (both < least || t > tEnd) { if (clear) lead = t; clear = false; }
      if (t > tEnd) { if (end > 999.0) end = lead*0.001; break; }
      if (clear) { float next = min(t + min(both, 6000.0), t < tCu ? tCu + 1.0 : 1.0e6), per = 0.5/(0.72*max(gLeap, 100.0)); n += (next - before)*per; before = t; t = next; }
      else { /* and where, after that, is the last place one of them could? */
        float next = t + max(dist, 150.0 + t*0.01); if (t < tHigh) { next = min(next, tHigh + 1.0); end = next*0.001; } if (storm) end = next*0.001; t = next;
      }
    }
    if (clear) lead = t; if (t < tEnd) end = 1000.0;
  }
  gl_FragColor = vec4(lead*0.000998, n, end*1.002, age);        /* km, rounded to the safe side. Alpha: renewed so often, negative if the tile rests */
}`;

export function createLead(ctx, shared, cam, past) {
  const local = { uCells: { value: new THREE.Vector2() }, uSpread: { value: 0 } }, pass = new Pass(FRAG, { ...U, ...shared, ...local, uLow: cam.uLow, uRight: cam.uRight, uUp: cam.uUp, uFwd: cam.uFwd, uTurn: cam.uTurn, tLead: { value: null }, uPrevVP: past.uPrevVP, uAge: past.uAge, uRest: past.uRest, uSwing: past.uSwing }, { name: 'sky-lead' });
  let rts = null;
  return {
    pass,
    /** w, h: size of the ray target */
    resize(w, h) {
      rts?.forEach(t => t.dispose()); rts = [0, 1].map(() => makeRT(Math.ceil(w / CELL), Math.ceil(h / CELL), { min: THREE.NearestFilter, mag: THREE.NearestFilter }));
      local.uCells.value.set(2 * CELL / w, 2 * CELL / h);
    },
    /** ray: angle between neighbouring rays */
    render(ray) { local.uSpread.value = ray * (CELL / 2 + 1) * 1.42; pass.uniforms.tLead.value = rts[0].texture; pass.render(ctx.renderer, rts[1]); rts.reverse(); cam.tLead.value = rts[0].texture; },
  };
}
