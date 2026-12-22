// Soft volumetric weather near the ground: the gust front's rolling dust wall, curtains of rain sweeping over the
// road, headlight beams in the rain and fog wisps after it.
//
// The exterior scene has no depth texture to read, so the ray march is cut into slabs of view depth ("slices").
// They are marched into a small atlas before the scene is drawn, blurred into one texture each, then composited as screen-filling
// quads that sit at the near depth of their slab and are depth tested: a power pole at 60 m hides the slabs behind it and
// wears the ones in front of it.
//
// Each texture holds its slab summed up with everything in front of it, and each sample of the picture takes the one sum
// that ends in front of it (the stencil buffer sees to that), instead of up to eight layers blended on top of each other.
// One draw call writes four of these textures, which is what every WebGL2 device can do.
//
// The main view is marched right after the sky is drawn: by then it is known what the cab hides (U.tHidden), and the
// light is this frame's. The rear view is marched when the mirror is about to be drawn, which is not every frame.
// ctx.pipeline.weather() gives a small copy of the main view's weather without that gap, for whoever paints what drops on the
// glass see in front of the cab's own parts.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { terrainHeight } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { Pass, makeRT } from '../core/pass.js';
import { fxMaterial, addMesh, PREMULTIPLIED, ORDER, LOBE_GLSL, mod, sstep } from './common.js';

const SLICES = 8, COLS = 4, ROWS = 2;
const NEAR_CUTS = [0.65, 9, 20, 38, 70, 130, 260, 560, 2000];
const DUST_TOP = 360, FRONT_LEAD = 440, BACK = 1900, DUST_FROM = -720;   // tallest dust; how far (m) ahead of and behind the gust front it can be; no noise brings it further ahead than DUST_FROM
const GRAIN = 6;                                    // the far wall is drawn with texels of this many metres, but of one to two pixels
const CURTAIN = 160, CURTAIN_Y = 96, FOG_CELL = 256;  // the drifting noise repeats after this many metres

const VIEW = 'uniform vec3 uCam, uRight, uUp, uFwd;               /* right and up are scaled by tan(half fov) */\n';
// what is the same for all pixels: skylight, land height under the eye, and which way is up in the headlight beam
const MARCH_VERT = SKY_LIB + VIEW + /* glsl */`
varying vec2 vUv; flat varying vec3 vSky, vBeamUp; flat varying float vGround;
void main(){
  vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0);
  vSky = ambient(vec3(0.,1.,0.)); vGround = terrainHeight(uCam.xz); vBeamUp = cross(normalize(cross(uHeadDir, vec3(0.,1.,0.))), uHeadDir);
}`;
const DUST = SKY_LIB + LOBE_GLSL + VIEW + /* glsl */`
uniform sampler3D tNoise3; uniform sampler2D tMask;
uniform vec4 uRect;                                 /* NDC rectangle covered by a tile: min, max */
flat varying vec3 vSky, vBeamUp; flat varying float vGround;
uniform vec2 uTiles; uniform float uCuts[${SLICES + 1}];
uniform vec4 uAmount;                               /* dust, rain, fog, frame jitter */
uniform vec3 uCurtainOff, uFogOff;

/* ---- dust density (1/m). q: x north, y above ground, z = metres behind the front. */
float dustDensity(vec3 q, bool fine, out float crease){
  crease = 1.0;
  float t = uStorm.w;
  /* the head rolls: air rises up the leading face and is thrown back over the top */
  vec3 a = vec3(q.x + 2.0*t, q.y - 5.0*t, q.z)/vec3(640.0, 420.0, 640.0);
  float lobes = textureLod(tNoise, vec2(q.x/2600.0, 0.37 + t*0.0006), 0.0).r, e = q.z + ${FRONT_LEAD}.0 - 120.0 - (lobes - 0.5)*330.0;
  if (e < -222.0 || q.y > (185.0 + 190.0*lobes)*mix(1.0, 0.42, smoothstep(150.0, 1100.0, e - 218.0))) return 0.0;   /* not there yet or above the top, whatever lo will be (lo.g stays under 0.93) */
  vec2 lo = textureLod(tNoise3, a + vec3(0.13, 0.4, 0.0), 0.0).rg;
  e += (lo.r - 0.5)*300.0 + (lo.g - 0.45)*150.0;
  float top = (95.0 + 190.0*lobes + 170.0*(lo.g - 0.4))*mix(1.0, 0.42, smoothstep(150.0, 1100.0, e));
  e -= max(q.y - top*0.45, 0.0)*0.9;                /* the top leans back */
  if (e < 0.0 || q.y > top) return 0.0;
  float d = smoothstep(0.0, 60.0, e)*(1.0 - smoothstep(0.45*top, top, q.y))*(1.0 - smoothstep(420.0, 1650.0, e));
  if (fine) {
    vec2 hi = textureLod(tNoise3, vec3(q.x + 3.0*t, q.y - 9.0*t, q.z)/vec3(150.0, 110.0, 150.0), 0.0).rg;
    float b = hi.g*0.62 + hi.r*0.38; crease = smoothstep(0.25, 0.68, b);
    d *= smoothstep(0.30, 0.62, b + d*0.45);
  }
  return d*0.0100*(0.35 + 1.3*lo.r);
}
/* light on the dust. What all of a ray shares: */
vec3 gUp, gBack, gSun, gL3; float gRoof, gLobe;
void dustLight(vec3 dir, float under){
  /* light that has bounced about inside thick dust loses much of its own colour; the dust's takes over */
  gUp = mix(vec3(lum(vSky)), vSky, 0.6); gBack = ambient(normalize(vec3(-dir.x, 0.05, -dir.z))); gBack = mix(vec3(lum(gBack)), gBack, 0.6); gSun = mix(vec3(lum(uKeyColor)), uKeyColor, 0.65);
  gRoof = mix(0.76, 1.0, under);                    /* the shelf overhead hides half the sky from the dust */
  /* where most light comes from: the sun if it reaches the dust, otherwise the open sky ahead of the storm */
  gL3 = normalize(mix(vec3(0.15, 0.75, 0.65), vec3(uKeyDir.x, max(uKeyDir.y, 0.15), uKeyDir.z), sat(lum(uKeyColor*under)/(lum(uKeyColor*under) + 4.0*lum(gUp) + 1e-6))));
  gLobe = 0.55 + 0.16*min(lobe(dot(dir, uKeyDir), 0.55), 5.0);
}
/* and what is thrown back at one place. The directional derivative of density towards the light gives the billows their shape */
vec3 dustGlow(vec3 q, vec3 p, float crease, vec3 flash){
  float cr, d = uAmount.x*dustDensity(q + vec3(gL3.x, gL3.y, -gL3.z)*45.0, true, cr);
  float shade = exp(-d*170.0)*(0.45 + 0.55*crease), ao = mix(0.68, 1.0, smoothstep(0.0, 150.0, q.y));
  return vec3(0.73, 0.52, 0.31)*((gUp*0.70 + gBack*0.55)*gRoof*ao*(0.42 + 0.72*shade) + gSun*cloudShadow(p)*(0.10 + 0.40*shade)*gLobe + flash*0.085*(0.25 + 1.0*shade));
}
/* dust and the air between us and it: light, 1 − transmittance, and w, the distance of the dust weighted by how much of it is seen */
vec4 throughAir(vec3 dir, vec3 acc, float T, float dist, vec3 up){
  vec3 Th = exp(-uHaze*dist); acc = acc*Th + mix(hazeColor(dir), up, 0.75)*(1.0 - Th)*(1.0 - T);   /* the wall stands in front of the bright horizon the dome knows about */
  float tau = dist > 150.0 ? precipTau(uCam, uCam + dir*dist) : 0.0; if (tau > 0.001) { float k = exp(-tau); acc = acc*k; T = 1.0 - (1.0 - T)*k; }   /* rain only matters when the wall is seen from behind, through the storm */
  return vec4(acc, 1.0 - T);
}
`;

// Nothing but the wall, far away: one slab. Its smallest billows are some metres wide, so the picture is kept only as fine as that
// (see aim), and a ray ends where the dust has swallowed it, mostly a few steps in.
const FAR = DUST + /* glsl */`
void main(){
  vec2 ndc = mix(uRect.xy, uRect.zw, vUv);
  gl_FragColor = vec4(0.0);
#ifdef MASK
  if (textureLod(tMask, ndc*0.5 + 0.5, 0.0).r > 0.5) return;   /* nothing this texel could contribute to is in sight */
#endif
  vec3 d = uFwd + ndc.x*uRight + ndc.y*uUp; float len = length(d); vec3 dir = d/len;
  float s0 = stormS(uCam.xz), k = abs(d.z) < 1e-4 ? 1e-4 : -d.z, ta = (-${FRONT_LEAD}.0 - s0)/k, tb = (${BACK}.0 - s0)/k, a = max(uCuts[0], min(ta, tb)), b = max(ta, tb);    /* s = s0 + k t */
  float top = vGround + ${DUST_TOP + 14}.0;
  if (d.y > 1e-4) b = min(b, (top - uCam.y)/d.y); else if (uCam.y > top) a = max(a, (uCam.y - top)/max(-d.y, 1e-4));
  b = min(b, a + 2600.0/len);
  if (b <= a || uCam.y + d.y*a < terrainHeight(uCam.xz + d.xz*a) - 5.0 - 0.005*a) return;   /* a little lower than the picture will show: see COMPOSITE_VERT */
  float gy = terrainHeight(uCam.xz + d.xz*(a + b)*0.5), steps = ceil((b - a)*len/65.0), dt = (b - a)/steps, ds = dt*len, j = fract(ign(gl_FragCoord.xy) + uAmount.w), T = 1.0, dist = 0.0;
  vec3 mid = uCam + d*mix(a, b, 0.5), flash = flashIrradiance(mid, vec3(0.,1.,0.)), acc = vec3(0.0); dustLight(dir, cloudShadow(mid));
  for (float n = 0.0; n < steps && T > 0.01; n++) {
    float t = a + (n + j)*dt, crease; vec3 p = uCam + d*t, q = vec3(p.x + uOrigin.x, p.y - gy, stormS(p.xz));
    float ext = uAmount.x*dustDensity(q, true, crease); if (ext <= 1e-6) continue;
    float w = T*(1.0 - exp(-ext*ds)); acc += w*dustGlow(q, p, crease, flash); dist += w*t*len; T -= w;
  }
  float w = 1.0 - T; if (w > 1e-4) gl_FragColor = T > 0.01 ? throughAir(dir, acc, T, dist/w, gUp) : throughAir(dir, acc/w, 0.0, dist/w, gUp);
}`;

const NEAR = DUST + /* glsl */`
/* ---- drifting water: rain curtains (thick sheets seen as veils) and ground fog */
float curtainDensity(vec3 p, float h){
  vec3 q = vec3(p.x, h, p.z) + uCurtainOff;
  float n = textureLod(tNoise3, q/vec3(${CURTAIN}.0, ${CURTAIN_Y}.0, ${CURTAIN}.0), 0.0).r*0.62 + textureLod(tNoise3, q.zxy/vec3(${CURTAIN / 4}.0, ${CURTAIN / 4}.0, ${CURTAIN_Y}.0), 0.0).r*0.38;
  float sheet = smoothstep(0.47, 0.70, n);
  return uAmount.y*(0.026*sheet + 0.012*exp(-max(h, 0.0)/0.9))*exp(-max(h, 0.0)/70.0);
}
float fogDensity(vec3 p, float h){
  vec3 q = vec3(p.x, h*4.0, p.z) + uFogOff;
  float n = textureLod(tNoise3, q/vec3(${FOG_CELL}.0, 160.0, ${FOG_CELL}.0), 0.0).r;
  float n2 = textureLod(tNoise3, q.zxy/vec3(${FOG_CELL / 4}.0, ${FOG_CELL / 4}.0, 40.0), 0.0).r;
  return uAmount.z*0.016*smoothstep(0.46, 0.74, n*0.72 + n2*0.28)*exp(-max(h, 0.0)/5.0);
}

void main(){
  vec2 g = vUv*uTiles; vec2 cell = floor(g); int i = int(cell.x + cell.y*uTiles.x + 0.5);
  vec2 ndc = mix(uRect.xy, uRect.zw, fract(g));
  vec3 d = uFwd + ndc.x*uRight + ndc.y*uUp; float len = length(d); vec3 dir = d/len;
  float a = uCuts[i], b = uCuts[i + 1];
  gl_FragColor = vec4(0.0);
#ifdef MASK
  if (textureLod(tMask, ndc*0.5 + 0.5, 0.0).r > 0.5) return;   /* nothing this texel could contribute to is in sight */
#endif
  bool wetAir = uAmount.y + uAmount.z > 0.001; float s0 = stormS(uCam.xz);    /* s = s0 - d.z t */
  /* clip to the storm slab (when only dust is about), to the top of the layer and to the ground */
  if (!wetAir) {
    float k = abs(d.z) < 1e-4 ? 1e-4 : -d.z;
    float ta = (-${FRONT_LEAD}.0 - s0)/k, tb = (${BACK}.0 - s0)/k;
    a = max(a, min(ta, tb)); b = min(b, max(ta, tb));
  }
  float gc = vGround, top = gc + 14.0 + (uAmount.x > 0.001 ? ${DUST_TOP}.0 : 60.0);
  if (d.y > 1e-4) b = min(b, (top - uCam.y)/d.y); else if (uCam.y > top) a = max(a, (uCam.y - top)/max(-d.y, 1e-4));
  if (a > 250.0) { if (uCam.y + d.y*a < terrainHeight(uCam.xz + d.xz*a) - 5.0) return; }   /* far away the depth test does the exact clipping */
  else if (d.y < -1e-4) { float t = max(uCam.y - gc, 0.5)/-d.y; t = max((uCam.y - terrainHeight(uCam.xz + d.xz*min(t, b)))/-d.y, 0.0); b = min(b, t*mix(1.0, 1.5, smoothstep(150.0, 700.0, t)) + 0.5); }
  b = min(b, a + 2600.0/len);
  if (b <= a) return;
  float gy = terrainHeight(uCam.xz + d.xz*(a + b)*0.5);

  float j = fract(ign(gl_FragCoord.xy) + uAmount.w);
  float dt = (b - a)/float(STEPS), ds = dt*len;
  float mu = dot(dir, uKeyDir);
  vec3 mid = uCam + d*mix(a, b, 0.5);
  float under = cloudShadow(mid); vec3 key = uKeyColor*under, flash = flashIrradiance(mid, vec3(0.,1.,0.));
  vec2 span = s0 - d.z*vec2(a, b);
  bool dusty = uAmount.x > 0.001 && max(span.x, span.y) > ${DUST_FROM}.0 && min(span.x, span.y) < ${BACK}.0; if (dusty) dustLight(dir, under);
  vec3 rainCol = wetAir ? precipColor(dir)*1.06 : vec3(0.0);
  vec3 acc = vec3(0.0); float T = 1.0, sDist = 0.0, w = 0.0;
  for (int n = 0; n < STEPS; n++) {
    float t = a + (float(n) + j)*dt; vec3 p = uCam + d*t; float h = p.y - gy;
    float sd = 0.0, sr = 0.0, sf = 0.0; vec3 e = vec3(0.0);
    if (dusty) {
      vec3 q = vec3(p.x + uOrigin.x, h, stormS(p.xz)); float cr;
      sd = uAmount.x*dustDensity(q, true, cr);
      if (a < 250.0) { float v = textureLod(tNoise3, (p + uCurtainOff).zyx/vec3(53.3333, 48.0, 40.0), 0.0).r; sd *= 0.12 + 1.75*smoothstep(0.34, 0.68, v); } /* gusts streaming past */
      if (sd > 1e-6) e += sd*dustGlow(q, p, cr, flash);
    }
    if (wetAir) {
      sr = curtainDensity(p, h); sf = uAmount.z > 0.001 ? fogDensity(p, h) : 0.0;
      e += (sr + sf)*(rainCol + key*0.10*min(lobe(mu, 0.7), 8.0) + flash*0.12);
    }
    float ext = sd + sr + sf, Ts = exp(-ext*ds), k = T*(1.0 - Ts)/max(ext, 1e-7);
    if (ext < 1e-6) k = T*ds;
    acc += e*k; sDist += t*len*k*ext; w += k*ext; T *= Ts;
  }
  /* the headlight beams: water or dust already in the air scatters them back. Sharp-edged, so sampled more finely */
  if (uHeadlight > 0.001 && a < 70.0) {
    float m = uAmount.y*0.0065 + uAmount.z*0.004 + w/max(b - a, 0.1)/len*0.6, dq = (b - a)/8.0; vec3 E = vec3(0.0), L0, L1;
    /* above the cutoff of the low beam (0.052 is the highest it gets, see headlightAt) only the weak light around it is left, which is quick to work out */
    vec3 qa = uCam + d*a - uHeadPos[0], qb = uCam + d*b - uHeadPos[0];
    if (uHeadlight <= 1.0 && dot(qa, vBeamUp - 0.052*uHeadDir) > 0.0 && dot(qb, vBeamUp - 0.052*uHeadDir) > 0.0) {
      if (a < 15.0) for (int n = 0; n < 8; n++) {          /* beyond that not even at night does any of it show */
        vec3 p = uCam + d*(a + (float(n) + j)*dq), p0 = p - uHeadPos[0], p1 = p - uHeadPos[1]; vec2 r2 = vec2(dot(p0, p0), dot(p1, p1)), z = vec2(dot(p0, uHeadDir), dot(p1, uHeadDir))*inversesqrt(r2);
        float e = dot(z*z*smoothstep(0.02, 0.55, z)/(r2 + 1.0), vec2(0.010*85.0*uHeadlight)); E += e*e/(e + 0.25);
      }
      E *= vec3(1.0, 0.86, 0.66);
    } else for (int n = 0; n < 8; n++) { vec3 p = uCam + d*(a + (float(n) + j)*dq); vec3 e = headlightAt(p, 0, L0) + headlightAt(p, 1, L1); E += e*e.r/(e.r + 0.25); }   /* stray light outside the beam is too weak to matter */
    acc += E*dq*len*m*0.06;
  }
  gl_FragColor = w > 1e-4 ? throughAir(dir, acc, T, sDist/w, mix(vec3(lum(vSky)), vSky, 0.6)) : vec4(acc, 1.0 - T);
}`;

// 3×3 tent: dissolves the sampling dither
const TENT = /* glsl */`uniform sampler2D tSrc; uniform vec2 uTiles;
vec4 tent(vec2 uv, vec2 lo, vec2 hi){
  vec2 px = 1.0/vec2(textureSize(tSrc, 0)); vec4 s = vec4(0.0);
  for (int j = -1; j <= 1; j += 2) for (int i = -1; i <= 1; i += 2) s += textureLod(tSrc, clamp(uv + vec2(float(i), float(j))*0.75*px, lo + 0.5*px, hi - 0.5*px), 0.0);
  return s*0.25;
}
`, BLUR = TENT + 'void main(){ gl_FragColor = tent(gl_FragCoord.xy/vec2(textureSize(tSrc, 0)), vec2(0.0), 1.0/uTiles); }';
// a row of the atlas: each slab blurred and summed up with everything in front of it
const SUM = TENT + /* glsl */`uniform sampler2D tFront, tMask; uniform float uRow;
layout(location = 0) out vec4 out0; layout(location = 1) out vec4 out1; layout(location = 2) out vec4 out2; layout(location = 3) out vec4 out3;
vec4 tile(float i){ vec2 c = vec2(i, uRow), n = vec2(${COLS}.0, ${ROWS}.0); return tent((c + vUv)/n, c/n, (c + 1.0)/n); }
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy); vec4 s = vec4(0.0);
#ifdef MASK
  if (texelFetch(tMask, px, 0).r > 0.5) { out0 = out1 = out2 = out3 = s; return; }
#endif
  if (uRow > 0.0) s = texelFetch(tFront, px, 0);
  ${[0, 1, 2, 3].map(i => `s += tile(${i}.0)*(1.0 - s.a); out${i} = s;`).join(' ')}
}`;
// where a texel, its blur and its filtering all end up behind the cab
const MASK = /* glsl */`uniform sampler2D tHidden; uniform vec2 uReach;
void main(){
  float m = 1.0; for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) m = min(m, textureLod(tHidden, vUv + vec2(float(i), float(j))*0.5*uReach, 0.0).r);
  gl_FragColor = vec4(m);
}`;

export function createVolume(ctx, noise3) {
  const q = ctx.quality.clouds, u = value => ({ value });
  const TW = q < 0.5 ? 256 : q < 0.9 ? 384 : 480, TH = Math.round(TW * 0.5625);
  const amount = u(new THREE.Vector4()), rearAmount = u(new THREE.Vector4()), curtainOff = u(new THREE.Vector3()), fogOff = u(new THREE.Vector3());
  const small = { type: THREE.UnsignedByteType, format: THREE.RedFormat, min: THREE.NearestFilter, mag: THREE.NearestFilter }, mask = makeRT(TW, TH, small);
  const masking = new Pass(MASK, { tHidden: U.tHidden, uReach: u(new THREE.Vector2(3.3 / TW, 3.3 / TH)) }, { name: 'volume-mask' });

  // ---- compositing quads
  const g = new THREE.InstancedBufferGeometry(), COLUMNS = 64, corners = [], order = []; // a quad in columns: the far wall's lower edge follows the land
  for (let i = 0; i <= COLUMNS; i++) { corners.push(i / COLUMNS, 0, 0, i / COLUMNS, 1, 0); if (i) { const k = i * 2; order.push(k - 2, k, k + 1, k - 2, k + 1, k - 1); } }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3)); g.setIndex(order);
  g.setAttribute('aSlice', new THREE.InstancedBufferAttribute(new Float32Array(SLICES).map((_, i) => SLICES - 1 - i), 1)); // far to near
  g.instanceCount = SLICES;
  const COMPOSITE_VERT = SKY_LIB + VIEW + /* glsl */`
    attribute float aSlice; uniform vec4 uRect; uniform vec2 uTiles, uWall; uniform float uCount, uCuts[${SLICES + 1}]; uniform sampler2D tFar;
    varying vec3 vUvT; flat varying vec2 vMax; flat varying int vSlab;
    void main(){
      vec4 c = projectionMatrix*vec4(0.0, 0.0, -max(uCuts[int(aSlice + 0.5)], 0.64), 1.0);
      vec2 q = position.xy, at = mix(uRect.xy, uRect.zw, q); float edge = 9.0;
      if (uWall.x > 0.0) {                          /* the far wall stops 5 m below the land where it begins, and shows land lying further away under that line */
        float y = at.y, one = 2.0/uRes.y;
        for (int i = 0; i < 4; i++) { vec3 d = uFwd + at.x*uRight + y*uUp; float h = terrainHeight(uCam.xz + d.xz*(uWall.x/max(d.z*uWall.y, 0.05))) - 5.0 - uCam.y; vec3 A = uFwd + at.x*uRight; y = (h*uWall.y*A.z - A.y*uWall.x)/(uUp.y*uWall.x - h*uWall.y*uUp.z); }
        at.y = max(at.y, y - one); q.y = (at.y - uRect.y)/(uRect.w - uRect.y); edge = (at.y - y)/one*0.5 + 0.5;    /* fades over two pixels */
      }
      bool far = uCount < 1.5; vUvT = vec3(far ? q/uTiles : q, edge); vMax = far ? 1.0/uTiles - 0.5/vec2(textureSize(tFar, 0)) : vec2(1.0); vSlab = far ? -1 : int(aSlice + 0.5);
      gl_Position = vec4(at, c.z/c.w, 1.0);
      if (aSlice > uCount - 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`, COMPOSITE_FRAG = `uniform sampler2D tFar, tSlab[${SLICES}]; varying vec3 vUvT; flat varying vec2 vMax; flat varying int vSlab;
    void main(){ vec2 uv = min(vUvT.xy, vMax); ${Array.from({ length: SLICES }, (_, i) => `if (vSlab == ${i}) gl_FragColor = textureLod(tSlab[${i}], uv, 0.0); else `).join('')}gl_FragColor = textureLod(tFar, uv, 0.0)*clamp(vUvT.z, 0.0, 1.0); }`;

  const makeView = (w, h, steps, amount, layer, defines) => {
    const un = {
      ...U, tNoise3: u(noise3), tMask: u(mask.texture), uCam: u(new THREE.Vector3()), uRight: u(new THREE.Vector3()), uUp: u(new THREE.Vector3()), uFwd: u(new THREE.Vector3()),
      uRect: u(new THREE.Vector4(-1, -1, 1, 1)), uTiles: u(new THREE.Vector2(COLS, ROWS)), uCuts: u(new Array(SLICES + 1).fill(1)), uWall: u(new THREE.Vector2()), // distance to the slab of dust when that is all there is, else 0; which way it lies along z
      uAmount: amount, uCurtainOff: curtainOff, uFogOff: fogOff,
    };
    const raw = makeRT(w * COLS, h * ROWS), soft = makeRT(w * COLS, h * ROWS), sums = [0, 1].map(() => makeRT(w, h, { count: COLS })), defs = (name, o) => ({ name, defines: { ...o, ...defines } });
    const march = (name, code, o) => { const p = new Pass(code, un, defs(name, o)); p.material.vertexShader = MARCH_VERT; return p; };
    const add = sums.map((_, i) => new Pass(SUM, { uTiles: un.uTiles, tSrc: u(raw.texture), tFront: u(i ? sums[0].textures[COLS - 1] : raw.texture), tMask: un.tMask, uRow: u(i) }, { ...defs('volume-sum'), mrt: true }));
    const count = u(0), mesh = layer !== null && addMesh(ctx, g, fxMaterial('slabs', { ...un, tFar: u(soft.texture), tSlab: u(sums.flatMap(t => t.textures)), uCount: count }, COMPOSITE_VERT, COMPOSITE_FRAG,
      { ...PREMULTIPLIED, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), ORDER.VOLUME);
    if (mesh) { mesh.layers.set(layer); mesh.visible = false; }
    return { un, raw, soft, sums, add, count, mesh, near: march('volume-march', NEAR, { STEPS: steps }), far: march('volume-march-far', FAR), blur: new Pass(BLUR, { tSrc: u(raw.texture), uTiles: un.uTiles }, { name: 'volume-blur' }) };
  };
  const main = makeView(TW, TH, q < 0.5 ? 3 : 4, amount, LAYER.NO_MIRROR, { MASK: '' }), rear = makeView(192, 48, 3, rearAmount, LAYER.MIRROR_ONLY, {}), whole = makeView(64, 36, 3, amount, null, {});
  for (const k of ['uCam', 'uRight', 'uUp', 'uFwd', 'uRect', 'uCuts']) whole.un[k].value = main.un[k].value;
  const ONE = new THREE.Vector2(1, 1), fill = v => { const r = ctx.renderer; if (v.count.value > 1) { v.near.render(r, v.raw); v.add.forEach((p, i) => p.render(r, v.sums[i])); } else { v.far.render(r, v.raw); v.blur.render(r, v.soft); } };
  /** Fill the slabs of one view, which is about to be drawn. */
  function render(v) { if (!v.mesh.visible) return; if (v === main) masking.render(ctx.renderer, mask); fill(v); v.mesh.material.stencilWrite = v.count.value > 1; }
  /** → null, or { texture, tiles, rect, count }: all of the main view's weather, premultiplied, in 1/tiles of the texture; rect: NDC min, max */
  ctx.pipeline.weather = () => { if (!main.mesh.visible) return null; fill(whole); return { texture: whole.count.value > 1 ? whole.sums[1].textures[COLS - 1] : whole.soft.texture, tiles: whole.count.value > 1 ? ONE : whole.un.uTiles.value, rect: main.un.uRect.value, count: 1 }; };
  const sky = ctx.pipeline.sky, drawSky = sky.render; sky.render = (...a) => { drawSky.apply(sky, a); render(main); };
  const before = ctx.scene.onBeforeRender; // the grass has work here too
  ctx.scene.onBeforeRender = (r, scene, camera, target) => { before.call(scene, r, scene, camera, target); if (camera !== ctx.pipeline.rearCam || !rear.mesh.visible) return; render(rear); r.setRenderTarget(target); };

  // ---- per-view setup
  /** The part of its targets a view uses: all, cut into one tile per slab, or as many texels as the far slab needs (w > 0). */
  function use(v, w, h) {
    const far = w > 0, R = v.raw; w = far ? Math.min(R.width, Math.ceil(w)) : R.width; h = far ? Math.min(R.height, Math.ceil(h)) : R.height;
    R.viewport.set(0, 0, w, h); v.soft.viewport.set(0, 0, w, h); if (far) v.un.uTiles.value.set(R.width / w, R.height / h); else v.un.uTiles.value.set(COLS, ROWS); v.count.value = far ? 1 : SLICES;
  }
  /** width: of the picture the view ends up in, in pixels. → is there anything to see? */
  function aim(v, cam, tanY, aspect, width, moist) {
    const e = cam.matrixWorld.elements, un = v.un, tx = tanY * aspect, R = un.uRight.value, Y = un.uUp.value, F = un.uFwd.value, C = cam.position;
    un.uCam.value.copy(C); R.set(e[0], e[1], e[2]).multiplyScalar(tx); Y.set(e[4], e[5], e[6]).multiplyScalar(tanY); F.set(-e[8], -e[9], -e[10]);
    const s = U.uStorm.value.x - C.z, ahead = -FRONT_LEAD - s, gap = Math.max(ahead, s - BACK), cuts = un.uCuts.value, r = un.uRect.value; // gap: distance to the slab of dust
    if (moist || gap <= 260) { r.set(-1, -1, 1, 1); NEAR_CUTS.forEach((c, i) => { cuts[i] = c; }); un.uWall.value.set(0, 0); use(v, 0); if (v === main) use(whole, 0); return true; }
    const to = ahead > 0 ? -1 : 1; un.uWall.value.set(gap, to); if (to * F.z + Math.abs(R.z) + Math.abs(Y.z) <= 0) return false; // looking away from it
    // The slab starts at a plane, so what lies under its top there, and above the lowest land, is a band of the screen with straight edges
    const line = (h, up) => { const k = Y.y * gap - h * to * Y.z; return k <= 0 ? up : -((F.y * gap - h * to * F.z) - up * Math.abs(R.y * gap - h * to * R.z)) / k; };
    r.set(-1, Math.max(-1, line(-21 - 0.005 * gap - C.y, -1)), 1, Math.min(1, line(terrainHeight(C.x + ctx.origin.x, C.z + ctx.origin.z) + DUST_TOP + 14 - C.y, 1))); if (r.w <= r.y) return false;
    cuts[0] = Math.max(0.65, 0.9 * gap / (Math.abs(F.z) + Math.abs(R.z) + Math.abs(Y.z))); cuts[1] = 60000; // nearest view depth of the wall on screen
    const tall = (r.w - r.y) / 2 / aspect, fine = width / Math.min(2, Math.max(1, GRAIN * width / (2 * tx * gap))); use(v, fine, fine * tall); if (v === main) use(whole, 64, 64 * tall);
    return true;
  }
  const drift = new THREE.Vector3();

  return {
    update(dt, env) {
      const { storm, car, camera, pipeline } = ctx, o = ctx.origin, w = storm.wind;
      // the wall exists wherever the front is within sight; it settles once rain has washed the air
      const s = storm.s, dust = storm.strength * sstep(-9000, -5500, s) * (1 - sstep(2600, 4200, s)) * env.dry;
      const rain = storm.rain > 0.02 ? storm.rain : 0, fog = env.fog > 0.02 ? env.fog : 0;
      amount.value.set(dust > 0.02 ? dust : 0, rain, fog, ctx.test ? 0 : (ctx.frame * 0.618034) % 1);
      rearAmount.value.copy(amount.value); rearAmount.value.y *= 0.55; // the mirror looks at the bright side of the sky: full curtains would leave nothing but a glowing panel
      main.mesh.visible = rear.mesh.visible = amount.value.x + rain + fog > 0; if (!main.mesh.visible) return;
      drift.x += w[0] * dt; drift.z += w[1] * dt; drift.y -= 5.5 * dt * rain;
      curtainOff.value.set(mod(o.x - drift.x, CURTAIN), mod(-drift.y, CURTAIN_Y), mod(o.z - drift.z, CURTAIN));
      fogOff.value.set(mod(o.x - drift.x * 0.5, FOG_CELL), ctx.time * 0.15, mod(o.z - drift.z * 0.5, FOG_CELL));
      const moist = rain + fog > 0;
      main.mesh.visible = aim(main, camera, Math.tan(camera.fov * Math.PI / 360), camera.aspect, pipeline.width, moist);
      const rc = pipeline.rearCam; // same pose the pipeline will give it this frame
      rc.position.set(car.x - o.x, car.y + 1.62, car.z - o.z).addScaledVector(U.uCarFwd.value, -0.4); rc.rotation.set(-0.02 - car.pitch, car.yaw + Math.PI, 0, 'YXZ'); rc.updateMatrixWorld();
      rear.mesh.visible = aim(rear, rc, Math.tan(rc.fov * Math.PI / 360), rc.aspect, U.tRear.value.image.width, moist);
    },
    prewarm() { const r = ctx.renderer; masking.render(r, mask); for (const v of [main, rear, whole]) { const was = v.count.value; v.count.value = SLICES; fill(v); v.count.value = 1; fill(v); v.count.value = was; } },
    main, rear,
  };
}
