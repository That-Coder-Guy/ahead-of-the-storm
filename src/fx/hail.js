// Hail: stones falling, hopping off the road, the verge and the hood, and lying about where the core has passed.
import * as THREE from 'three';
import { LAYER } from '../core/pipeline.js';
import { FX_VERT_LIB, TRUCK_GLSL, quadGeometry, randoms, fxMaterial, addMesh, PREMULTIPLIED, ORDER, mod, sstep } from './common.js';

const FALL = 0, HOP = 1, LIE = 2, HOOD = 3, BOX = [26, 12, 26], SPEED = 19;
const COUNT = { [FALL]: 1100, [HOP]: 1300, [LIE]: 5200, [HOOD]: 70 };

const VERT = FX_VERT_LIB + TRUCK_GLSL + /* glsl */`
attribute vec4 aSeed; uniform float uAmount, uExposure; uniform vec3 uOff, uVel, uCamVel; uniform vec4 uCell; uniform mat4 uTruck;
varying vec4 vCol; varying vec3 vQ; varying vec3 vAmb;
/* height of a stone t seconds after it lands: a good hop, then smaller ones */
float hop(float t, float v0, out float vy){
  vy = 0.0; float v = v0;
  for (int i = 0; i < 3; i++) { float T = v/4.905; if (t < T) { vy = v - 9.81*t; return t*(v - 4.905*t); } t -= T; v *= 0.42; }
  return 0.0;
}
void main(){
  float dia = 0.008 + 0.014*aSeed.w*aSeed.w, keep = uAmount; vec3 P, v = vec3(0.0); vec3 fwd = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z); float vis = 1.0;
#if MODE == 0
  vec3 box = vec3(${BOX.map(v => v + '.0').join(',')}), ctr = uCamPos + vec3(fwd.x, 0.1, fwd.z)*box*0.36, rel = mod(aSeed.xyz*box + uOff - ctr, box) - 0.5*box;
  P = ctr + rel; v = uVel; vec3 e = 1.0 - smoothstep(0.38, 0.5, abs(rel)/box); vis = e.x*e.y*e.z;
#elif MODE == 1
  float c = uTime*(0.75 + 0.4*aSeed.z) + aSeed.w*37.0, k = floor(c), t = (c - k)/(0.75 + 0.4*aSeed.z), vy; vec2 r = hash22(aSeed.xy*419.0 + k*vec2(0.417, 1.913));
  vec2 dir = vec2(aSeed.z*2.0 - 1.0, fract(aSeed.w*13.0)*2.0 - 1.0)*1.3 + uVel.xz*0.06, span = vec2(22.0, 32.0), ctr = uCamPos.xz + fwd.xz*span*0.42;
  P.xz = ctr + mod(r*span - ctr, span) - 0.5*span + dir*t; float h = hop(t, 1.6 + 3.2*fract(aSeed.x*17.0), vy);
  float u = abs(P.x - roadX(P.z)); if (u > ROAD_SHOULDER) h *= 0.35;           /* grass swallows them */
  P.y = groundHeight(P.xz) + h + dia*0.5; v = vec3(dir.x, vy, dir.y); vis = 1.0 - smoothstep(0.75, 1.0, t);
#elif MODE == 2
  float near = step(aSeed.z, 0.55); vec2 span = mix(vec2(46.0, 64.0), vec2(20.0, 22.0), near), ctr = uCamPos.xz + fwd.xz*span*0.44, off = mix(uCell.zw, uCell.xy, near);
  vec2 q = mod(aSeed.xy*span + off - ctr, span) - 0.5*span; P.xz = ctr + q; vec2 e = 1.0 - smoothstep(0.40, 0.5, abs(q)/span); vis = e.x*e.y;
  float n = textureLod(tNoise, (P.xz + uOrigin.xy)/16.0, 0.0).r, u = abs(P.x - roadX(P.z));
  P.y = groundHeight(P.xz) + dia*0.4; dia *= 0.85;
  /* wheels and run-off sweep the lanes, stones gather in the verge */
  keep *= (0.35 + 1.1*smoothstep(0.35, 0.65, n))*mix(1.0, 0.45, smoothstep(0.8, 0.3, abs(abs(u - 1.8) - 0.85))*step(u, 3.6));
#else
  float c = uTime*(1.1 + 0.5*aSeed.z) + aSeed.w*37.0, k = floor(c), t = (c - k)/(1.1 + 0.5*aSeed.z), vy; vec2 r = hash22(aSeed.xy*419.0 + k*vec2(0.417, 1.913));
  float h = hop(t, 1.3 + 2.2*fract(aSeed.x*17.0), vy); vec3 q = vec3((r.x*2.0 - 1.0)*0.80, h + dia*0.5, mix(-1.22, -2.2, r.y)); q.y += hoodTop(q.xz);
  vec3 w = transpose(mat3(uTruck))*(uVel*0.35 - uCamVel); q.xz += (vec2(aSeed.z - 0.5, 0.2)*1.4 + w.xz*0.35*min(t, 0.4))*t;   /* the slipstream carries them back over the cab */
  if (q.z > -1.13 + 1.24*max(q.y - 1.25, 0.0) || abs(q.x) > 0.84 || h <= 0.0) vis = 0.0;
  P = (uTruck*vec4(q, 1.0)).xyz; v = uCamVel + mat3(uTruck)*vec3(0.0, vy, 0.0);
#endif
  float dist = distance(P, uCamPos), px = pixelAt(dist); vec3 V = (P - uCamPos)/dist, tail = (v - uCamVel)*uExposure;
#if MODE == 2
  tail = vec3(0.0);                                 /* the road under us is not motion blurred either */
#endif
  float d = max(dia, px*1.1), cover = (dia*dia)/(d*d); tail -= V*dot(tail, V); float L = length(tail);
  vec3 ax = tail/max(L, 1e-4) + vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y)*step(L, 1e-4); ax = normalize(ax); vec3 side = normalize(cross(ax, V));
  vec3 W = P + side*position.x*d*0.5 + ax*(position.y - 0.5)*(L + d);
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));
#if MODE == 0 || MODE == 1
  if (insideTruck(P)) vis = 0.0;
#endif
  float a = vis*(MODE == 3 ? 1.0 : smoothstep(1.4, 3.8, dist))*cover*mix(1.0, d/(L + d), 0.62);
  if (fract(aSeed.w*7.77 + aSeed.x) > keep || a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  /* white ice: lit from above, darker below */
  vec3 direct = uKeyColor*cloudShadow(P)*0.16 + flashIrradiance(P, vec3(0.,1.,0.))*0.28;
  direct += min(uHeadlight, 1.0)*vec3(0.030, 0.026, 0.020);  /* glow of the lit rain ahead */
  if (uHeadlight > 0.001) { vec3 L0, L1; direct += (headlightAt(P, 0, L0) + headlightAt(P, 1, L1))*0.26; }
  vCol = vec4((ambient(vec3(0.,1.,0.)) + direct)*0.72, a); vAmb = (ambient(normalize(vec3(-V.x, 0.25, -V.z)))*0.5 + domeRadiance(normalize(vec3(V.x, 0.3, V.z)), 5.0)*0.45 + direct*0.5)*0.70; vQ = vec3(position.x, (position.y*2.0 - 1.0)*(L + d)/d, L/d);
}`;
const FRAG = /* glsl */`
varying vec4 vCol; varying vec3 vQ; varying vec3 vAmb;
void main(){
  float y = sign(vQ.y)*max(abs(vQ.y) - vQ.z, 0.0), r2 = vQ.x*vQ.x + y*y; float a = smoothstep(1.0, 0.72, r2)*vCol.a; if (a <= 0.0) discard;
  vec3 c = mix(vAmb, vCol.rgb, clamp(0.55 + 0.55*vQ.y/(1.0 + vQ.z), 0.0, 1.0)); gl_FragColor = vec4(c*a, a);
}`;

export function createHail(ctx, env) {
  const u = value => ({ value }), q = ctx.quality.rain;
  const shared = { uExposure: u(1 / 75), uOff: u(new THREE.Vector3()), uVel: u(new THREE.Vector3()), uCamVel: u(new THREE.Vector3()), uCell: u(new THREE.Vector4()), uTruck: u(ctx.truck.matrixWorld), uTruckInv: env.uTruckInv };
  const falling = u(0), lying = u(0);
  const meshes = [FALL, HOP, LIE, HOOD].map(mode => {
    const n = Math.round(COUNT[mode] * q), m = addMesh(ctx, quadGeometry(n, { aSeed: [4, randoms(n, 4, 40 + mode)] }), fxMaterial('hail' + mode, { ...shared, uAmount: mode === LIE ? lying : falling }, VERT, FRAG, { ...PREMULTIPLIED, defines: { MODE: mode } }), ORDER.SPLASH);
    m.layers.set(LAYER.NO_MIRROR); if (mode === HOOD) { ctx.cockpit.add(m); m.renderOrder = -4; } return m;
  });
  const go = [0, 0, 0];
  return {
    update(dt) {
      const { storm, car, origin: o } = ctx, h = storm.hail;
      falling.value = h; lying.value = storm.strength * sstep(2300, 3400, storm.s) * (1 - sstep(6000, 9500, storm.s)) * 0.55;
      const on = h > 0.02; meshes[FALL].visible = meshes[HOP].visible = on; meshes[HOOD].visible = on; meshes[LIE].visible = lying.value > 0.02;
      if (!on && !meshes[LIE].visible) return;
      const v = shared.uVel.value.set(storm.wind[0] * 0.5, -SPEED, storm.wind[1] * 0.5);
      [v.x, v.y, v.z].forEach((s, i) => { go[i] = mod(go[i] + s * dt, BOX[i]); });
      shared.uOff.value.set(mod(go[0] - o.x, BOX[0]), go[1], mod(go[2] - o.z, BOX[2]));
      shared.uCell.value.set(mod(-o.x, 20), mod(-o.z, 22), mod(-o.x, 46), mod(-o.z, 64)); shared.uCamVel.value.set(car.vx, car.vy, car.vz);
    },
  };
}
