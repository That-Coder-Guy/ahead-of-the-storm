// What the weather does at road level: drops bursting on the asphalt and on the hood, and the sheet of fine spray
// (rain) or streaming dust (gust front) that the wind drives along the surface.
import * as THREE from 'three';
import { LAYER } from '../core/pipeline.js';
import { BODY } from '../core/dims.js';
import { HOOD_GLSL } from '../core/body-lines.js';
import { FX_LIB, FX_VERT_LIB, quadGeometry, randoms, fxMaterial, addMesh, PREMULTIPLIED, ORDER, mod, sstep } from './common.js';

// ---------------------------------------------------------------- splashes
const SPLASHES = 11000, HOOD_SPLASHES = 1100;
const SPLASH_VERT = FX_VERT_LIB + HOOD_GLSL + /* glsl */`
attribute vec4 aSeed; uniform float uAmount; uniform mat4 uTruck;
varying vec4 vCol; varying vec3 vQ; varying vec2 vId;
void main(){
  /* each instance is reborn at a new spot every cycle */
  float rate = 7.0 + 4.0*aSeed.z, c = uTime*rate + aSeed.w*61.0, k = floor(c), t = c - k;
  vec2 r = hash22(aSeed.xy*517.0 + k*vec2(0.731, 1.379)); float big = aSeed.z*aSeed.z; vec3 P; bool hide = false;
#ifdef HOOD
  vec3 h = vec3((r.x*2.0 - 1.0)*0.80, 0.0, mix(-1.22, -2.2, r.y)); h.y = hoodTop(h.xz) - 0.002; P = (uTruck*vec4(h, 1.0)).xyz;
  float size = 0.0025 + 0.0075*big;
#else
  /* two thirds of them close by, where single splashes can be made out */
  float span = aSeed.w < 0.62 ? 16.0 : 46.0; vec3 fwd = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  float ctr = uCamPos.z + sign(fwd.z)*span*0.44; float z = ctr + mod(r.y*span + uOrigin.w - ctr, span) - span*0.5;
  P = vec3(roadX(z) + (r.x*2.0 - 1.0)*5.4, 0.0, z); P.y = groundHeight(P.xz);
  vec2 q = P.xz - uCarPos.xz, f = uCarFwd.xz; hide = abs(dot(q, f) + ${((BODY.nose + BODY.tail) / 2).toFixed(3)}) < ${((BODY.tail - BODY.nose) / 2 - 0.1).toFixed(2)} && abs(dot(q, vec2(-f.y, f.x))) < 0.95;
  float size = 0.010 + 0.020*big;
#endif
  float dist = distance(P, uCamPos), px = pixelAt(dist); vec3 V = (P - uCamPos)/dist;
  float grow = 0.45 + 0.75*sqrt(t); vec2 s = vec2(size*grow, size*(0.5 + 1.1*t*(1.6 - t))*1.5);
  vec2 sp = max(s, vec2(px*0.8, px*1.2)); float a = uAmount*(1.0 - t)*0.75*pow((s.x*s.y)/(sp.x*sp.y), 0.8);
  vec3 side = normalize(vec3(-V.z, 0.0, V.x));
  vec3 W = P + side*position.x*sp.x + vec3(0.0, position.y*sp.y*1.6, 0.0);
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));
  if (hide || a < 0.01 || aSeed.y > uAmount*1.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 light = ambient(vec3(0.,1.,0.))*0.75 + domeRadiance(normalize(vec3(V.x, 0.35, V.z)), 5.0)*0.35 + flashIrradiance(P, vec3(0.,1.,0.))*0.3;
  if (uHeadlight > 0.001) { vec3 L0, L1; light += (headlightAt(P + vec3(0.,0.03,0.), 0, L0) + headlightAt(P + vec3(0.,0.03,0.), 1, L1))*0.30; }
  vCol = vec4(light, a); vQ = vec3(position.xy, t); vId = r;
}`;
const SPLASH_FRAG = /* glsl */`
varying vec4 vCol; varying vec3 vQ; varying vec2 vId;
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz)*q.zy); }
void main(){
  /* a low burst of water with a few beads flung out of it; at this size anything more regular looks drawn */
  float t = vQ.z, y = vQ.y; vec2 q = vec2(vQ.x, y*1.3);
  float lip = 0.25 + 0.45*t, a = 0.55*exp(-pow((abs(q.x + (vId.x - 0.5)*0.3) - lip*(0.6 + y))/0.16, 2.0) - y*(2.5 + 5.0*t))*(0.5 + vId.y) + 0.8*exp(-pow((y - 0.16)/0.13, 2.0) - q.x*q.x*(9.0 - 5.0*t));
  for (int i = 0; i < 3; i++) {
    vec2 h = hash22(vId*71.0 + float(i)*13.7); vec2 b = vec2((h.x*2.0 - 1.0)*(0.15 + 0.75*t), (0.25 + 0.75*h.y)*(0.35 + 2.3*t - 2.2*t*t)) - q;
    a += 0.8*exp(-dot(b, b)*(60.0 + 160.0*h.x));
  }
  a *= smoothstep(0.0, 0.12, y)*smoothstep(1.0, 0.7, y)*smoothstep(1.0, 0.6, abs(vQ.x));
  a = min(a*vCol.a, 0.8); if (a < 0.001) discard; gl_FragColor = vec4(vCol.rgb*a, a);   /* blending costs more than this shader */
}`;

// ---------------------------------------------------------------- the driven sheet: one ribbon draped over the road
const RIBBON_Z = 120, SEG = 60, CELL = 32;            // metres ahead, segments, tiling cell
const SHEET_VERT = FX_VERT_LIB + /* glsl */`
uniform vec4 uSheet; uniform vec3 uTint;              /* water, dust */
varying vec3 vP; varying vec4 vFog; varying vec3 vLight; varying float vU;
void main(){
  float dir = -viewMatrix[2].z < 0.0 ? -1.0 : 1.0, d = position.y*position.y*${RIBBON_Z}.0 - 6.0;
  float z = uCamPos.z + dir*d, u = position.x*11.0; vec3 P = vec3(roadX(z) + u, 0.0, z); P.y = groundHeight(P.xz) + 0.07 + 0.0018*max(d, 0.0);
  vP = P; vU = u; vec3 V = normalize(P - uCamPos); vec3 L = P + vec3(0.0, 0.1, 0.0); vLight = mix(waterLight(L, V), mediumLight(L, V), uSheet.y/max(uSheet.x + uSheet.y, 1e-3)); vFog = fogTerms(P);
  gl_Position = projectionMatrix*(viewMatrix*vec4(P, 1.0));
}`;
const SHEET_FRAG = FX_LIB + /* glsl */`
uniform vec4 uSheet, uSheetOff;
varying vec3 vP; varying vec4 vFog; varying vec3 vLight; varying float vU;
void main(){
  vec2 p = vP.xz + uSheetOff.xy, p2 = vP.xz + uSheetOff.zw;
  /* streaks along the wind, warped so they snake */
  float warp = textureLod(tNoise, p/${CELL}.0, 0.0).r;
  float n1 = texture2D(tNoise, vec2(p.x/4.0 + warp*0.35, p.y/${CELL * 2}.0)).r, n2 = texture2D(tNoise, vec2(p2.x/${CELL / 4}.0 + warp*0.2, p2.y/${CELL * 2}.0)).r;
  float n3 = texture2D(tNoise, vec2(p.x/1.0 + warp*0.8, p.y/${CELL / 2}.0)).r;
  float s = smoothstep(0.48, 0.82, n1*0.42 + n2*0.46 + n3*0.26)*(0.35 + 0.9*smoothstep(0.35, 0.65, warp));
  vec3 V = vP - uCamPos; float D = length(V), graze = 1.0/(1.0 + 14.0*abs(V.y)/D);
  float edge = smoothstep(11.0, 5.0, abs(vU))*smoothstep(1.2, 4.0, D)*smoothstep(${RIBBON_Z}.0, 60.0, D);
  float a = s*edge*(uSheet.x*0.26*(0.30 + graze) + uSheet.y*0.55*(0.25 + graze));
  vec3 tint = (vec3(0.80, 0.84, 0.86)*uSheet.x + vec3(0.66, 0.47, 0.27)*uSheet.y)/max(uSheet.x + uSheet.y, 1e-3);
  a = min(a, 0.8); if (a <= 0.0) discard; gl_FragColor = vec4((vLight*tint*vFog.a + vFog.rgb)*a, a);
}`;

export function createGround(ctx, env) {
  const u = value => ({ value }), q = ctx.quality.rain;
  const amount = u(0), uTruck = u(ctx.truck.matrixWorld);
  const make = (n, scene, hood) => {
    const m = new THREE.Mesh(quadGeometry(Math.round(n * q), { aSeed: [4, randoms(Math.round(n * q), 4, hood ? 3 : 2)] }), fxMaterial('splash', { uAmount: amount, uTruck }, SPLASH_VERT, SPLASH_FRAG, { ...PREMULTIPLIED, defines: hood ? { HOOD: '' } : {} }));
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = hood ? -5 : ORDER.SPLASH; m.layers.set(LAYER.NO_MIRROR); scene.add(m); return m;
  };
  const splashes = make(SPLASHES, ctx.scene, false), hood = make(HOOD_SPLASHES, ctx.cockpit, true); // the hood is drawn in the cockpit scene

  // vertices across follow the crown of the road
  const ACROSS = [-11, -7.5, -5.6, -4.3, 0, 4.3, 5.6, 7.5, 11], N = ACROSS.length, pos = [], idx = [];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < N; j++) { pos.push(ACROSS[j] / 11, i / SEG, 0); if (i < SEG && j < N - 1) { const a = i * N + j; idx.push(a, a + 1, a + N + 1, a, a + N + 1, a + N); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const sheet = u(new THREE.Vector4()), off = u(new THREE.Vector4());
  const ribbon = addMesh(ctx, g, fxMaterial('sheet', { uSheet: sheet, uSheetOff: off }, SHEET_VERT, SHEET_FRAG, PREMULTIPLIED), ORDER.DRIFT); ribbon.layers.set(LAYER.NO_MIRROR);
  const drift = [0, 0, 0, 0];

  return {
    update(dt) {
      const { storm, origin: o } = ctx, rain = storm.rain;
      amount.value = sstep(0.04, 0.7, rain) * (rain > 0.03 ? 1 : 0); splashes.visible = hood.visible = amount.value > 0.02;
      const speed = Math.abs(storm.wind[1]);
      sheet.value.set(sstep(0.35, 0.95, rain) * sstep(5, 13, speed) * (1 - 0.65 * ctx.U.uNight.value), storm.dust * env.dry * sstep(8, 18, speed), 0, 0);
      ribbon.visible = sheet.value.x + sheet.value.y > 0.03; if (!ribbon.visible) return;
      const w = storm.wind, lcm = CELL * 2;
      drift[0] += w[0] * dt * 0.7; drift[1] += w[1] * dt * 0.75; drift[2] += w[0] * dt * 0.5; drift[3] += w[1] * dt * 0.55;
      off.value.set(mod(o.x - drift[0], lcm), mod(o.z - drift[1], lcm), mod(o.x - drift[2], lcm), mod(o.z - drift[3], lcm));
    },
  };
}
