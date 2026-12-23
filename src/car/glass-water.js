// Water on a pane of glass, simulated on the GPU.
//
// State texture (half float, one texel ≈ 0.7–1.4 mm of glass):
//   r  water height in mm
//   g  smear: a film too thin to act as a lens (wiper streaks, dried trails); only scatters light
//   b  splash: white spray of an impact, gone in a tenth of a second
//   a  curvature the surface tension pulls this puddle towards, 1/mm (2 × contact slope / radius)
//
// Each step: one full pass (surface tension, film flow, evaporation, wipers), then three batches of small instanced quads:
//   impacts  placed entirely in the vertex shader from a hash, thousands per second at no CPU cost
//   erase    the path a running drop swept this step
//   drops    running drops and the beads they leave, from the CPU (glass-runners.js)
//
// Surface tension: inside a puddle  h += k·(laplacian(h) + a)  with the contact line pinned. Its rest state is
// laplacian(h) = −a, a paraboloid for a round drop, so drops are true lenses and merged ones round off by themselves.
import * as THREE from 'three';
import { noiseTex } from '../core/uniforms.js';
import { Pass, makeRT } from '../core/pass.js';
import { BLADE_ENDS_GLSL } from './glass-wipers.js';

const HASH = /* glsl */`
float h11(float p){ p = fract(p*0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec4 h41(vec2 p){ vec4 q = fract(vec4(p.xyxy)*vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw)*q.zywx); }
`;

const WIPER_GLSL = /* glsl */`
uniform vec4 uWiper[2];     /* pivot (m), the shortest and longest reach along the line of the blade */
${BLADE_ENDS_GLSL}
uniform vec2 uWiperOff;     /* how far that line passes from the pivot */
uniform vec4 uWiperMove[2]; /* angle before, angle now, direction (+1 up, −1 down, 0 still), water pushed ahead 0..1 */
uniform vec2 uWiperFlex;    /* how far the blade ends trail the middle, before / now (m, signed) */
float bladeAngle(float a, float flex, float s, vec2 w){ float x = (s - w.x)/(w.y - w.x)*2.0 - 1.0; return a - flex*x*x/max(s, 0.05); }
`;

/* the blades' directions before and now, and how far their ends stray from them */
const BLADES = 'flat varying vec4 vBlade0, vBlade1; flat varying float vSlack;', BLADE_VERT = { head: `${BLADES} ${WIPER_GLSL} vec4 dirs(vec4 m){ return vec4(cos(m.x), sin(m.x), cos(m.y), sin(m.y)); }`,
  main: 'vBlade0 = dirs(uWiperMove[0]); vBlade1 = dirs(uWiperMove[1]); vSlack = 1.1*max(abs(uWiperFlex.x), abs(uWiperFlex.y));' };

const STEP = wipers => /* glsl */`
uniform sampler2D tState, tNoise; uniform vec2 uTexel, uSize; uniform float uDt, uMM, uEvap, uScroll, uSeed;
${wipers ? BLADES + WIPER_GLSL : ''}
vec4 at(vec2 uv){ return textureLod(tState, uv, 0.0); }
FIELD
void main(){
  vec2 m = vUv*uSize; vec2 F = force(m); vec2 dir = normalize(F + vec2(1e-5, 0.0));
  /* thick film slides, the faster the thicker; thin water is held by the contact angle */
  vec4 s = at(vUv); float up = at(vUv - dir*uTexel*1.6).r, here = s.r;
  float mob = max(max(here, up) - 0.62, 0.0); vec2 vel = F*min(mob*mob*0.11, 0.05);
  vec2 q = vUv - vel*uDt/uSize; if (mob > 0.0) s = at(q);
  if (here <= 0.004) s.r *= 0.6;                             /* wetting dry glass costs the front its thickness */
  if (s.r > 0.004) {
    vec4 l = at(q - vec2(uTexel.x, 0.0)), r = at(q + vec2(uTexel.x, 0.0)), d = at(q - vec2(0.0, uTexel.y)), t = at(q + vec2(0.0, uTexel.y));
    vec4 wet = step(0.004, vec4(l.r, r.r, d.r, t.r)); float n = dot(wet, vec4(1.0));
    s.a = mix(s.a, (dot(vec4(l.a, r.a, d.a, t.a), wet) + s.a)/(n + 1.0), 0.5);
    /* a sheet of water is never flat: its rest thickness waves about and the waves travel with the flow */
    float cap = 0.95; if (n > 3.5 && s.r > 0.35) { vec2 w = m - dir*uScroll;
      float wave = textureLod(tNoise, w*vec2(5.2, 3.1), 0.0).g*0.65 + textureLod(tNoise, w*vec2(13.0, 7.0) + 0.37, 0.0).g*0.35; cap = mix(cap, 0.25 + 1.5*wave, smoothstep(0.35, 0.75, s.r)); }
    float k = min(0.17, uDt*11.0);   /* above 0.2 single texels start to flip-flop */
    float lap = l.r + r.r + d.r + t.r - 4.0*s.r;
    s.r += k*lap + k*uMM*uMM*s.a*(1.0 - s.r/cap);
    /* the flat inside of a sheet drains away unless new rain keeps feeding it; drops are curved all over and stay */
    s.a *= 1.0 - uDt*0.55*step(3.5, n)*(1.0 - smoothstep(0.10, 0.45, -lap/(uMM*uMM*max(s.a, 0.02))));
    s.r = min(s.r - uEvap, 2.4); s.a *= 1.0 - min(uEvap*4.0, 0.5);   /* less water, flatter drop */
  } else s.r = 0.0;
  if (s.r <= 0.006) { s.r = 0.0; s.a = 0.0; }
  s.g = max(s.g*(1.0 - uDt*0.55) - uDt*0.05, 0.0); s.b *= exp(-uDt*(s.b > 0.35 ? 9.0 : 18.0));
${wipers ? /* glsl */`
  for (int i = 0; i < 2; i++) {
    vec4 w = uWiper[i], mv = uWiperMove[i]; if (mv.z == 0.0) continue;
    vec2 p = m - w.xy; float o = i == 0 ? uWiperOff.x : uWiperOff.y; vec4 b = i == 0 ? vBlade0 : vBlade1;                      /* far ahead of the blade or behind its last place? sin x <= x, so nothing it can touch is left out */
    if ((b.z*p.y - b.w*p.x - o)*mv.z > 0.013 + vSlack || (b.x*p.y - b.y*p.x - o)*mv.z < -0.0023 - vSlack) continue;
    float r = sqrt(max(dot(p, p) - o*o, 1e-6)); if (r < w.z - 0.004 || r > w.w + 0.006) continue;   /* place along the blade when it gets here, and its angle then */
    float a = atan(p.y, p.x) - atan(o, r); w.zw = bladeEnds(i, a); float a0 = bladeAngle(mv.x, uWiperFlex.x, r, w.zw), a1 = bladeAngle(mv.y, uWiperFlex.y, r, w.zw);
    float half_ = 0.0022/r, past = (a - a1)*mv.z;               /* past > 0: still ahead of the blade */
    float edge = smoothstep(w.z - 0.004, w.z, r)*(1.0 - smoothstep(w.w, w.w + 0.0015, r));
    bool swept = past <= half_ && (a - a0)*mv.z >= -half_; if (!swept && (past <= 0.0 || past*r > 0.0128)) continue;   /* nowhere near the blade */
    float n1 = textureLod(tNoise, vec2(r*3.1 + float(i)*0.31, 0.5), 0.0).r, n2 = textureLod(tNoise, vec2(r*19.0, 0.13 + float(i)*0.4), 0.0).g;
    if (swept && edge > 0.0) {
      float streak = smoothstep(0.60, 0.80, n2)*0.55 + smoothstep(0.63, 0.70, n1)*0.6;  /* nicks in the rubber */
      s.g = mix(s.g, min(0.16 + 0.55*mv.w + streak*(0.35 + mv.w), 1.0), edge);
      s.r *= 1.0 - edge; s.a *= 1.0 - edge;
      /* the nicks leave thin lines that break up into beads */
      float cell = max(0.0030, uMM*0.0035); vec2 cb = floor(m/cell); vec4 bd = h41(cb + uSeed);
      if (streak > 0.35 && bd.x < 0.20*mv.w + 0.04) { float R = uMM*1.2 + bd.y*0.4, q2 = length(m - (cb + 0.35 + 0.3*bd.zw)*cell)*1000.0/R; if (q2 < 1.0) { s.r = max(s.r, 0.35*R*(1.0 - q2*q2)); s.a = 1.4/R; } }
    }
    /* what the blade pushes: a ridge in front of it, and beads spilled past the tip */
    float d = past*r*1000.0; float width = 3.2 + 5.0*mv.w*(0.5 + n1);
    if (d > 2.0 && d < 2.0 + width && edge > 0.5) { float x = (d - 2.0)/width; s.r = max(s.r, mv.w*2.6*x*(1.0 - x)*4.0*0.45); s.a = max(s.a, 0.35); }
    if (r > w.w && past <= half_ && (a - a0)*mv.z >= -half_ && h41(floor(m/0.004) + uSeed).y < 0.25*mv.w) { float x = (r - w.w)/0.006; s.r = max(s.r, (0.3 + 0.4*mv.w)*4.0*x*(1.0 - x)); s.a = max(s.a, 0.5); }
  }` : ''}
  gl_FragColor = clamp(s, 0.0, 4.0);
}`;

const IMPACT_VERT = panes => /* glsl */`
uniform vec2 uSize; uniform float uSeed, uAir, uMeanR, uHail, uMM; uniform vec4 uRect[${panes}]; uniform vec4 uShare;
varying vec2 vQ; varying vec4 vD; varying vec2 vS;
${HASH}
FIELD
void main(){
  float id = float(gl_InstanceID); vec4 a = h41(vec2(id*1.37 + 0.71, uSeed)), b = h41(vec2(id*2.11 + 9.3, uSeed + 41.7));
  int k = ${panes === 1 ? '0' : 'b.w < uShare.x ? 0 : b.w < uShare.y ? 1 : 2'};
  vec4 rc = uRect[k]; vec2 m = rc.xy + a.xy*rc.zw;
  bool hail = b.w*1.0 < uHail;
  /* contact radius in mm: many small ones, a few fat ones */
  float R = min(0.45 + uMeanR*(-log(max(a.z, 0.004)))*0.8, 6.0); R = max(R, uMM*1.2);
  float fast = clamp(uAir/30.0, 0.0, 1.0); float slope = mix(0.75, 0.42, fast*a.w);      /* a hard hit spreads out thinner */
  R *= 1.0 + 0.55*fast*a.w; if (hail) { R = 7.0 + 7.0*a.z; slope = 0.10; }
  vec2 dir = flowDir(m); float stretch = hail ? 1.0 : 1.0 + fast*(0.25 + 1.3*b.x*b.x);
  vec2 c = position.xy*1.25; vQ = c; vS = vec2(b.y*40.0, fast);
  float A = R*slope*0.5; vD = vec4(A, 2.0*slope/R, hail ? 1.0 : 0.30*fast*step(1.6, R), hail ? 1.0 : 0.0);
  m += onGlass(m)*(dir*c.y*stretch + vec2(dir.y, -dir.x)*c.x)*R*0.001;
  gl_Position = vec4(m/uSize*2.0 - 1.0, 0.0, 1.0);
}`;
const IMPACT_FRAG = /* glsl */`
uniform sampler2D tNoise; varying vec2 vQ; varying vec4 vD; varying vec2 vS;
void main(){
  float r = length(vQ), a = atan(vQ.y, vQ.x);
  float wob = textureLod(tNoise, vec2(vS.x + a*0.10, vS.x*0.37 + cos(a)*0.06), 0.0).g - 0.5;    /* no drop is a perfect circle */
  float rr = r*(1.0 + wob*(0.35 + 0.5*vS.y));
  float h = vD.x*max(1.0 - rr*rr, 0.0), spray = vD.z*smoothstep(1.2, 0.5, r);
  if (vD.w > 0.5) { /* hailstone: a white star of crushed ice and water, then nothing but wet specks */
    float ray = textureLod(tNoise, vec2(a*0.9 + vS.x, vS.x), 0.0).a; float star = smoothstep(1.1*ray + 0.15, 0.0, r);
    h = 0.35*star*step(0.55, textureLod(tNoise, vQ*0.05 + vS.x, 0.0).a); spray = 3.0*star;
  }
  if (h <= 0.0 && spray <= 0.0) discard;
  gl_FragColor = vec4(h, 0.0, spray, h > 0.0 ? vD.y : 0.0);
}`;

const DROP_VERT = /* glsl */`
attribute vec4 iA; attribute vec4 iB; uniform vec2 uSize; uniform float uErase; varying vec2 vQ; varying vec3 vD;
FIELD
/* iA: position now, position before (m). iB: radius (mm), stretch, contact slope, kind (1 = runner) */
void main(){
  vec2 c = position.xy*1.1; vQ = c; vD = vec3(iB.x*iB.z*0.5, 2.0*iB.z/iB.x, iB.w); float R = iB.x*0.001;
  vec2 d = iA.xy - iA.zw; float len = length(d); vec2 dir = len > 1e-6 ? d/len : vec2(0.0, -1.0), side = vec2(dir.y, -dir.x), p; mat2 G = onGlass(iA.xy);
  if (uErase > 0.5) { /* capsule from the tail of the old position to the new one */
    vec2 mid = 0.5*(iA.xy + iA.zw); float hl = 0.5*len + R*(0.8 + 0.6*iB.y); p = mid + dir*c.y*0.5*len + G*(dir*R*(c.y*(0.8 + 0.6*iB.y) - 0.35*(iB.y - 1.0)) + side*c.x*R*1.12); vD.x = hl/(R*1.12);
  } else p = iA.xy + G*(dir*c.y*R*(c.y < 0.0 ? iB.y : 1.0) + side*c.x*R);   /* long tail, round head */
  gl_Position = vec4(p/uSize*2.0 - 1.0, 0.0, 1.0);
}`;
const DROP_FRAG = /* glsl */`
varying vec2 vQ; varying vec3 vD;
void main(){ float h = vD.x*(1.0 - dot(vQ, vQ)); if (h <= 0.0) discard; gl_FragColor = vec4(h, vD.z*0.12, 0.0, vD.y); }`;
const ERASE_FRAG = /* glsl */`
varying vec2 vQ; varying vec3 vD;
void main(){ vec2 q = vec2(vQ.x, max(abs(vQ.y)*vD.x - vD.x + 1.0, 0.0)); if (dot(q, q) > 1.0) discard; gl_FragColor = vec4(0.0, 1.0, 1.0, 0.0); }`;

const quad = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];

export class WaterField {
  /**
   * size [w, h] in metres, mm per texel, field: GLSL `vec2 force(vec2 m)` (m/s² along the glass) and `vec2 flowDir(vec2 m)` (unit)
   * and `mat2 onGlass(vec2 m)` (true metres → metres of the texture),
   * uniforms for it, rects of the panes (metres), wipers: true to include the wiper code, maxDrops for the CPU batch
   */
  constructor(renderer, { size, mm, field, uniforms, rects, wipers, maxDrops, maxImpacts }) {
    this.renderer = renderer; this.size = size; this.mm = mm; this.maxDrops = maxDrops; this.maxImpacts = maxImpacts;
    const w = Math.round(size[0] * 1000 / mm), h = Math.round(size[1] * 1000 / mm); this.res = [w, h];
    this.rt = [makeRT(w, h), makeRT(w, h)]; this.cur = 0;
    const u = value => ({ value }), S = u(new THREE.Vector2(...size));
    this.u = { ...uniforms, tState: u(null), tNoise: u(noiseTex), uSize: S, uTexel: u(new THREE.Vector2(1 / w, 1 / h)), uMM: u(mm), uDt: u(1 / 60), uEvap: u(0), uScroll: u(0), uSeed: u(1),
      uAir: u(0), uMeanR: u(1), uHail: u(0), uRect: u(rects.map(r => new THREE.Vector4(...r))), uShare: u(new THREE.Vector4(1, 1, 1, 1)), uErase: u(1) };
    this.stepPass = new Pass((HASH + STEP(wipers)).replace('FIELD', field), this.u, { name: 'glass-water', vertex: wipers ? BLADE_VERT : undefined });
    this.scene = new THREE.Scene(); this.scene.name = 'glass-drops'; this.scene.matrixWorldAutoUpdate = false; this.cam = new THREE.Camera();
    const add = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
    const mul = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor };
    const mesh = (vert, frag, blend, extra = {}) => {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { ...this.u, ...extra }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, ...blend }));
      m.frustumCulled = false; this.scene.add(m); return m;
    };
    this.iA = new THREE.InstancedBufferAttribute(new Float32Array(maxDrops * 4), 4).setUsage(THREE.DynamicDrawUsage); this.iB = new THREE.InstancedBufferAttribute(new Float32Array(maxDrops * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.impacts = mesh(IMPACT_VERT(rects.length).replace('FIELD', field), IMPACT_FRAG, add);
    const DROP = DROP_VERT.replace('FIELD', field); this.erase = mesh(DROP, ERASE_FRAG, mul); this.drops = mesh(DROP, DROP_FRAG, add, { uErase: u(0) });
    for (const m of [this.erase, this.drops]) { m.geometry.setAttribute('iA', this.iA); m.geometry.setAttribute('iB', this.iB); }
    this.impacts.renderOrder = 0; this.erase.renderOrder = 1; this.drops.renderOrder = 2;
    this.evapDebt = 0; this.impactDebt = 0; this.seed = 1; this.clear();
  }
  get texture() { return this.rt[this.cur].texture; }
  clear() { for (const t of this.rt) { this.renderer.setRenderTarget(t); this.renderer.setClearColor(0x000000, 0); this.renderer.clear(true, false, false); } this.renderer.setClearColor(0x000000, 1); this.renderer.setRenderTarget(null); }

  /**
   * One step. impactsPerSecond over the whole field; moving = drops to erase+draw, extra = beads only to draw
   * window = [x0, y0, x1, y1] in metres limits the full pass to panes in view; (drops: both already written to iA/iB: first `moving` entries, then `extra`). full=false skips the full-screen pass this time.
   */
  step(dt, { impactsPerSecond = 0, moving = 0, extra = 0, evap = 0, full = true, window = null }) {
    const U_ = this.u, r = this.renderer; this.seed = (this.seed + 1) % 9973; U_.uSeed.value = this.seed;
    this.evapDebt += evap * dt; this.dtDebt = (this.dtDebt || 0) + dt;
    if (full) { // half floats would swallow tiny decrements, so evaporation is paid in visible steps
      const pay = this.evapDebt > 0.003 ? this.evapDebt : 0; this.evapDebt -= pay; U_.uEvap.value = pay; U_.uDt.value = Math.min(this.dtDebt, 0.05); this.dtDebt = 0;
      U_.tState.value = this.texture; this.cur ^= 1; const t = this.rt[this.cur];
      if (window) { const k = 1000 / this.mm; t.scissor.set(window[0] * k | 0, window[1] * k | 0, Math.ceil((window[2] - window[0]) * k), Math.ceil((window[3] - window[1]) * k)); t.scissorTest = true; }
      this.stepPass.render(r, t); t.scissorTest = false;
    }
    this.impactDebt = Math.min(this.impactDebt + impactsPerSecond * dt, this.maxImpacts); const n = Math.floor(this.impactDebt); this.impactDebt -= n;
    this.impacts.geometry.instanceCount = n; this.impacts.visible = n > 0;
    this.erase.geometry.instanceCount = moving; this.erase.visible = moving > 0;
    this.drops.geometry.instanceCount = moving + extra; this.drops.visible = moving + extra > 0;
    if (moving + extra) for (const a of [this.iA, this.iB]) { a.clearUpdateRanges(); a.addUpdateRange(0, (moving + extra) * 4); a.needsUpdate = true; }
    if (n || moving || extra) { r.setRenderTarget(this.rt[this.cur]); r.render(this.scene, this.cam); }
  }
}
