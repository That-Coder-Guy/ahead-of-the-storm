// Turns the sparse, jittered cloud rays into a stable full-resolution image: every frame shades one ray per block of
// pixels, history is reprojected by where the cloud really was last frame, and fresh samples land on the pixels they hit.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { IDLE_GLSL } from './lead.js';

const FRAG = SKY_LIB + IDLE_GLSL + /* glsl */`
layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oFlash;
uniform sampler2D tCur, tAux, tFlash, tHist, tHistF; uniform vec2 uRayRes, uJit, uHistRes; uniform float uDiv, uLow; uniform vec4 uFlashKeep; uniform bool uFlashOn;
uniform vec3 uRight, uUp, uFwd, uShift;
/* Catmull-Rom in 9 bilinear taps: repeated reprojection does not blur the clouds away */
vec4 history(vec2 uv){
  vec2 p = uv*uHistRes, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f*(-0.5 + f*(1.0 - 0.5*f)), w1 = 1.0 + f*f*(-2.5 + 1.5*f), w2 = f*(0.5 + f*(2.0 - 1.5*f)), w3 = f*f*(-0.5 + 0.5*f);
  vec2 w12 = w1 + w2, a = (c - 1.0)/uHistRes, b = (c + w2/w12)/uHistRes, e = (c + 2.0)/uHistRes;
  vec4 s = textureLod(tHist, vec2(b.x, b.y), 0.0)*w12.x*w12.y
    + textureLod(tHist, vec2(a.x, b.y), 0.0)*w0.x*w12.y + textureLod(tHist, vec2(e.x, b.y), 0.0)*w3.x*w12.y
    + textureLod(tHist, vec2(b.x, a.y), 0.0)*w12.x*w0.y + textureLod(tHist, vec2(b.x, e.y), 0.0)*w12.x*w3.y;
  float w = w12.x*w12.y + (w0.x + w3.x)*w12.y + w12.x*(w0.y + w3.y);
  return max(s/w, 0.0);
}
/* a neighbour that was not renewed in this frame, while the ray in our own block was */
bool stale(ivec2 k, ivec2 own){ return (((k.x ^ own.x) | (k.y ^ own.y)) & 8) != 0 && rests(k); }
void main(){
  vec2 rp = vUv*uRayRes - uJit; ivec2 c = ivec2(floor(rp)), hi = ivec2(uRayRes) - 1, own = clamp(c, ivec2(0), hi);      /* the jitter can point past the edge */
  vec3 d = normalize(uFwd + (vUv.x*2.0 - 1.0)*uRight + (vUv.y*2.0 - 1.0)*uUp);
  if (d.y < uLow*2.0) { oCol = vec4(0.0, 0.0, 0.0, 1.0); oFlash = vec4(0.0); return; }     /* ground: the march leaves it empty too */
  bool rest = seen(d, uRayRes, uSwing ? 1.0 : 0.0) && idle(own, uRayRes); float near = 1e9, ws = 0.0, ww = 0.0, best = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) near = min(near, texelFetch(tAux, clamp(c + ivec2(i, j), ivec2(0), hi), 0).r);
  /* where was this bit of cloud on last frame's screen? */
  vec4 q = uPrevVP*vec4(d*min(near, 150.0)*1000.0 + uShift, 1.0); vec2 uv = q.xy/q.w*0.5 + 0.5;
  if (rest) { oCol = history(uv); oFlash = uFlashOn ? textureLod(tHistF, uv, 0.0) : vec4(0.0); return; }
  bool ok = uAge > 0.5 && q.w > 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))), turned = uSwing && ok;
  vec4 m1 = vec4(0.0), m2 = vec4(0.0), sharp = vec4(0.0), wide = vec4(0.0), fl = vec4(0.0), mn = vec4(1e9), mx = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 k = clamp(c + ivec2(i, j), ivec2(0), hi); bool old = stale(k, own); vec2 o = vec2(c + ivec2(i, j)) + 0.5 - rp;
    vec4 v; if (old && turned) v = textureLod(tHist, uv + o/uRayRes, 0.0); else v = texelFetch(tCur, k, 0);     /* a resting neighbour shows what was there before the turn */
    float r2 = dot(o, o), a = exp(-r2*2.2), b = old ? 0.0 : exp(-r2*uDiv*uDiv*0.9);
    m1 += v; m2 += v*v; mn = min(mn, v); mx = max(mx, v); wide += v*a; ww += a; sharp += v*b; ws += b; best = max(best, b);
  }
  if (uFlashOn) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 k = clamp(c + ivec2(i, j), ivec2(0), hi); vec2 o = vec2(c + ivec2(i, j)) + 0.5 - rp; vec4 v;
    if (stale(k, own) && turned) v = textureLod(tHistF, uv + o/uRayRes, 0.0); else v = texelFetch(tFlash, k, 0);
    fl += v*exp(-dot(o, o)*2.2);
  }
  wide /= ww; fl /= ww; if (!ok) { oCol = wide; oFlash = fl; return; }
  vec4 cur = mix(wide, sharp/max(ws, 1e-6), smoothstep(0.02, 0.3, best)); m1 /= 9.0; vec4 sd = sqrt(max(m2/9.0 - m1*m1, 0.0));
  vec4 h = history(uv);
  vec4 lo = min(mn, m1 - sd*1.5) - 0.004*m1, up = max(mx, m1 + sd*1.5) + 0.004*m1; h = clamp(h, lo, up);
  float al = max(1.0/(uAge + 1.0), 0.03)*mix(0.35, 1.0, best); al = max(al, mix(0.0, 0.10, best));
  oCol = mix(h, cur, uAge < 3.0 ? max(al, 0.4) : al);
  oFlash = uFlashOn ? mix(fl, textureLod(tHistF, uv, 0.0), uFlashKeep*0.90) : vec4(0.0);
}`;

export function createTemporal(ctx) {
  const local = { tHidden: U.tHidden, tCur: { value: null }, tAux: { value: null }, tFlash: { value: null }, tHist: { value: null }, tHistF: { value: null }, uHistRes: { value: new THREE.Vector2() }, uAge: { value: 0 }, uRest: { value: false }, uSwing: { value: false }, uDiv: { value: 2 }, uFlashKeep: { value: new THREE.Vector4() }, uShift: { value: new THREE.Vector3() }, uPrevVP: { value: new THREE.Matrix4() } };
  let hist = null, k = 0;
  return {
    local,
    /** build the pass with the camera basis uniforms shared with the marcher */
    init(cam) { this.pass = new Pass(FRAG, { ...U, ...cam, ...local }, { mrt: true }); this.pass.material.name = 'sky-temporal'; },
    resize(w, h) { hist?.forEach(t => t.dispose()); hist = [0, 1].map(() => makeRT(w, h, { count: 2 })); local.uHistRes.value.set(w, h); local.uAge.value = 0; },
    resolve(renderer, ray) {
      local.tCur.value = ray.textures[0]; local.tAux.value = ray.textures[1]; local.tFlash.value = ray.textures[2];
      local.tHist.value = hist[k].textures[0]; local.tHistF.value = hist[k].textures[1]; k ^= 1;
      this.pass.render(renderer, hist[k]); local.uAge.value++;
    },
    get color() { return hist[k].textures[0]; }, get flash() { return hist[k].textures[1]; },
  };
}
