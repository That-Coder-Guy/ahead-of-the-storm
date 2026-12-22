// Cabin materials. Light inside a cab arrives through four windows, so instead of the open-sky ambient the
// interior uses transfer weights baked per vertex (cockpit-bake.js): how much of each of 8 sky sectors a point sees
// past the roof, pillars, dash and seats. Multiplied by the live sky each frame, the cabin follows sunset, storm and lightning.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { U, BLACK } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { DETAIL_TILE } from './cockpit-detail.js';

/** Representative directions of the 8 sectors (truck space). Classification lives in cockpit-bake.js. */
export const SECTORS = [
  [0, -0.32, -1], [0, 0.17, -1], [0, 0.85, -1],     // ahead: ground and hood, horizon, sky
  [-1, -0.35, -0.15], [-1, 0.40, -0.15],            // left: ground, sky
  [1, -0.35, -0.15], [1, 0.40, -0.15],              // right
  [0, 0.10, 1],                                     // behind
].map(d => new THREE.Vector3(...d).normalize());

/** Uniforms owned by the cockpit, refreshed in cockpit.js */
export const C = {
  uTruckInv: { value: new THREE.Matrix4() },         // render space → truck space
  uSec: { value: SECTORS.map(d => d.clone()) },      // sector directions, render space
  uSecAvg: { value: new Float32Array(8) },           // mean weights over the cabin, for the bounce term
  uSunIn: { value: 0 },                              // fraction of cabin surfaces the sun reaches
  tDetail: { value: null },
  tCabLight: { value: null },                        // 10×1: radiance (and its luminance) of the 8 sectors, bounced light, level of the instrument lighting
  tExpo: { value: BLACK },                           // 1×1, adapted ln(luminance): the driver keeps the dimmer in step with the dark
  uWetBody: { value: 0 },                            // water on the bodywork 0..1
  uDropT: { value: 0 },
  uAir: { value: 0 },                                // airspeed over the hood, m/s
  uOncoming: { value: new THREE.Vector4(0, 0, 0, 0) },// brightest other headlights: render position, luminous strength
};
/** GLSL needing envBRDF: how much sky the old clear coat mirrors. The coat has gone chalky, so at the driver's grazing angle it stops far
    short of the full Fresnel rise and the red stays red whichever way the truck points; a film of water brings the mirror back. */
export const COAT_GLSL = /* glsl */`
float coatMirror(float NoV, float rough, float wet){ float e = envBRDF(vec3(0.04), rough, NoV).x, cap = mix(0.17, 0.38, wet); return cap*(1.0 - exp(-e/cap)); }
`;
/** GLSL: highlights on bevels thinner than a pixel break into dashes; spread them by how fast the geometric normal turns across the pixel. */
const SPEC_AA = /* glsl */`
float steadyRough(vec3 n, float rough){ vec3 a = dFdx(n), b = dFdy(n); float k = min((dot(a, a) + dot(b, b))*1.6, 0.55), al = rough*rough; return sqrt(sqrt(min(al*al + k, 1.0))); }
`;
/** GLSL: radiance of lit instrument print. */
export const INST_GREEN = 'vec3(0.42, 1.0, 0.55)';

const PARS = /* glsl */`
uniform vec3 uSec[8]; uniform mat4 uTruckInv; uniform float uSunIn; uniform sampler2D tCabLight; uniform vec4 uOncoming;
/* what the low beams make of the road and the ditch in front of the hood, seen from the cab */
vec3 beamGlow(){ return vec3(1.0, 0.84, 0.62)*0.015*min(uHeadlight, 1.6); }
float instLevel(){ return texelFetch(tCabLight, ivec2(9, 0), 0).r; }
`;
/** Light that is the same everywhere in the cab, worked out once a frame. */
export function createCabLight() {
  const rt = makeRT(10, 1, { min: THREE.NearestFilter, mag: THREE.NearestFilter }), pass = new Pass(SKY_LIB + PARS.replace('float instLevel', 'float unused') + /* glsl */`
    uniform sampler2D tExpo; uniform float uSecAvg[8];
    vec3 sector(int i){ return textureLod(tDome, dirToUV(uSec[i]), i == 1 ? 4.5 : 5.5).rgb + (i == 0 ? beamGlow() : i == 1 ? beamGlow()*0.30 : vec3(0.0)); }
    void main(){ int i = int(gl_FragCoord.x);
      if (i < 8) { vec3 L = sector(i); gl_FragColor = vec4(L, lum(L)); return; }
      if (i == 9) { gl_FragColor = vec4(clamp(0.108*pow(exp(texelFetch(tExpo, ivec2(0), 0).r)/0.05, 0.62), 0.004, 0.7), 0.0, 0.0, 1.0); return; }
      vec3 B = vec3(0.0); for (int k = 0; k < 8; k++) B += uSecAvg[k]*sector(k);
      B = B*0.50 + uKeyColor/PI*(uSunIn*cloudShadow(uCarPos)*0.20);   /* light that has bounced around the cab once or more */
      gl_FragColor = vec4(mix(vec3(lum(B)), B, 0.75), 1.0); }`, { ...U, ...C, tCabLight: { value: null } }, { name: 'cab-light' });
  C.tCabLight.value = rt.texture; return renderer => pass.render(renderer, rt);
}
const CABIN_VERT = /* glsl */`
attribute vec4 aCol, aMat;
#ifndef DEPTH_ONLY
varying vec4 vCol, vMat; varying vec3 vE, vD, vT; varying float vOpen, vCloud; varying vec3 vB; centroid varying vec3 vNc;
${PARS}
attribute vec4 aW0, aW1;
#endif`;
const CABIN_VWORLD = /* glsl */`
#ifndef DEPTH_ONLY
  vCol = aCol; vMat = aMat; vT = (uTruckInv*wp).xyz; vNc = wn;
  { vec3 E = vec3(0.0), D = vec3(0.0); float o = 0.0, dl = 1e-5;
    for (int i = 0; i < 8; i++) { float w = i < 4 ? aW0[i] : aW1[i - 4]; vec4 L = texelFetch(tCabLight, ivec2(i, 0), 0); E += w*L.rgb; D += w*L.a*uSec[i]; dl += w*L.a; o += w; }
    vE = mix(vec3(lum(E)), E, 0.68); vD = D/dl; vOpen = o; vB = texelFetch(tCabLight, ivec2(8, 0), 0).rgb; vCloud = cloudShadow(wp.xyz); }
#endif`;

// Reflections: which window does the mirror ray leave through? Everything else is dim interior.
const CABIN_AMBIENT = /* glsl */`
${PARS}
varying vec3 vE, vD, vT, vB; varying float vOpen, vCloud;
vec3 gN0; float gSpec = 1.0;   /* unperturbed normal, a share of the reflections; set in the surface hook */
float rectMask(vec2 p, vec2 lo, vec2 hi, float s){ vec2 a = smoothstep(lo - s, lo + s, p), b = 1.0 - smoothstep(hi - s, hi + s, p); return a.x*a.y*b.x*b.y; }
float windowMask(vec3 p, vec3 d, float rough){
  float m = 0.0, w = 0.012 + rough*0.22;
  float t = ((p.z + 0.98)*0.66 - (p.y - 1.115)*0.60)/-(d.z*0.66 - d.y*0.60);              /* windshield plane */
  if (t > 0.0) { vec3 q = p + d*t; float v = (q.y - 1.115)/0.66; m = rectMask(vec2(q.x/mix(0.775, 0.635, sat(v)), q.y), vec2(-1.0, 1.125), vec2(1.0, 1.755), w*min(t, 1.0) + 0.006); }
  if (abs(d.x) > 1e-3) { float sx = sign(d.x); t = (sx*0.74 - p.x)/d.x; vec3 q = p + d*t; float f = mix(-0.79, -0.305, (q.y - 1.1)/0.58); m = max(m, rectMask(q.zy, vec2(f, 1.115), vec2(0.41, 1.66), w*min(t, 1.0) + 0.006)); }
  if (d.z > 1e-3) { t = (0.69 - p.z)/d.z; vec3 q = p + d*t; m = max(m, rectMask(q.xy, vec2(-0.55, 1.20), vec2(0.55, 1.69), w*min(t, 1.0) + 0.006)); }
  return m;
}
vec3 ambientDiffuse(vec3 P, vec3 N){
  float k = 1.0 + 1.25*dot(N - gN0, vD);                        /* relief shades against the main light direction */
  return (vE*max(k, 0.15) + vB*(0.22 + 0.78*sqrt(sat(vOpen*1.6))))*mix(2.3, 1.0, uNight);     /* a driver's eyes open up to the shade in here more than one exposure can */
}
vec3 ambientSpecular(vec3 P, vec3 R, float rough){
  vec3 rt = normalize(mat3(uTruckInv)*R); float m = windowMask(vT, rt, rough); float vis = sat(vOpen*5.0 + 0.1);
  /* window glass and a camera balanced for the interior take the edge off a deep blue sky */
  vec3 sky = m > 0.004 ? domeRadiance(R, 0.8 + rough*7.0) : vec3(0.0); if (rt.z < 0.0) sky += beamGlow()*0.6*smoothstep(0.12, -0.22, rt.y);
  sky = mix(vec3(lum(sky)), sky, 0.62); return mix(vB*0.55*(0.3 + 0.7*vis), sky*0.93, m*vis);
}
`;

const CABIN_FRAG = /* glsl */`
centroid varying vec3 vNc; varying vec4 vCol, vMat; uniform sampler2DArray tDetail; uniform mat4 modelMatrix;
const vec4 DETAIL_SCALE = vec4(${DETAIL_TILE.map(t => (1 / t).toFixed(3)).join(', ')});
/* triplanar relief: tilts n (object space), returns cavity; adds unresolved relief to rough */
float detailNormal(vec3 p, vec3 dx, vec3 dy, inout vec3 n, float layer, float amount, inout float rough){
  vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z; float k = layer < 0.5 ? DETAIL_SCALE.x : layer < 1.5 ? DETAIL_SCALE.y : layer < 2.5 ? DETAIL_SCALE.z : DETAIL_SCALE.w; p *= k;
#ifdef RARE_DETAIL                                                   /* explicit slopes, so that surfaces without relief can skip the lookups */
  dx *= k; dy *= k; vec4 a = textureGrad(tDetail, vec3(p.zy, layer), dx.zy, dy.zy), b = textureGrad(tDetail, vec3(p.xz, layer), dx.xz, dy.xz), c = textureGrad(tDetail, vec3(p.xy, layer), dx.xy, dy.xy);
#else
  vec4 a = texture(tDetail, vec3(p.zy, layer)), b = texture(tDetail, vec3(p.xz, layer)), c = texture(tDetail, vec3(p.xy, layer));
#endif
  vec2 sa = a.xy*2.0 - 1.0, sb = b.xy*2.0 - 1.0, sc = c.xy*2.0 - 1.0;
  vec3 g = w.x*vec3(0.0, sa.y, sa.x) + w.y*vec3(sb.x, 0.0, sb.y) + w.z*vec3(sc, 0.0);
  float var = max(dot(w, vec3(a.z, b.z, c.z))*0.5 - dot(g, g), 0.0)*amount*amount;
  float al = rough*rough; rough = sqrt(sqrt(sat(al*al + var*0.7)));
  n = normalize(n - g*amount); return dot(w, vec3(a.w, b.w, c.w));
}
${SPEC_AA}`;
// Glow from the instrument panel and the radio on whatever faces them, and another driver's headlights sweeping through the windows.
const SPILL = /* glsl */`
/* how much of the reflections a hemisphere this closed leaves */
float glossOpen(float ao, float rough, float NoV){ return sat(pow(NoV + ao, exp2(-16.0*rough - 1.0)) - 1.0 + ao); }
/* shadeSurface() without what does nothing in here: vOpen already dims the light through the windows, so no second occlusion, and the truck's
   own headlights start ahead of everything in this scene */
vec3 shadeCabin(Surface s, vec3 P, vec3 V){
  vec3 N = s.normal, c = s.albedo*(1.0 - s.metalness), F0 = mix(vec3(0.04*s.specular), s.albedo, s.metalness); float NoV = max(abs(dot(N, V)), 1e-3);
  vec3 eb = envBRDF(F0, s.roughness, NoV); vec3 col = c*ambientDiffuse(P, N);
  if (gSpec > 0.0) col += ambientSpecular(P, reflect(-V, N), s.roughness)*eb*gSpec;
  if (dot(N, uKeyDir) > 0.0) { float sh = shadowMaps(P, N)*vCloud; if (sh > 0.0) col += directLight(s, V, uKeyDir, uKeyColor*sh); }
  if (dot(uFlashI, vec4(1.0)) > 0.0) col += (c/PI + eb*0.25)*flashInCab(P, N)*s.ao;
  return col;
}
vec3 instrumentSpill(vec3 p, vec3 n){
  if (uCabinLight <= 0.0) return vec3(0.0);
  vec3 c = vec3(-0.40, 1.145, -0.675) - p; float r2 = dot(c, c); vec3 d = c*inversesqrt(r2);
  float e = max(dot(n, d)*0.75 + 0.25, 0.0)*max(-d.z*0.9 + 0.1, 0.0)/(r2 + 0.016)*0.075;
  vec3 c2 = vec3(0.075, 0.995, -0.625) - p; float q2 = dot(c2, c2); vec3 d2 = c2*inversesqrt(q2); float e2 = max(dot(n, d2), 0.0)*max(-d2.z, 0.0)/(q2 + 0.004)*0.0025;
  return mix(${INST_GREEN}, vec3(1.0), 0.42)*(e + e2 + 0.34*exp(-3.4*sqrt(r2)))*min(instLevel(), 0.24)*uCabinLight;
}
vec3 oncoming(vec3 P, vec3 N, vec3 V, vec3 albedo, float metal, float rough){
  if (uOncoming.w <= 0.0) return vec3(0.0);
  vec3 L = uOncoming.xyz - P; float r2 = dot(L, L); L *= inversesqrt(r2); float NoL = dot(N, L); if (NoL <= 0.0) return vec3(0.0);
  float m = windowMask(vT, normalize(mat3(uTruckInv)*L), 0.04); if (m <= 0.0) return vec3(0.0);
  float a = max(rough*rough, 0.02); vec3 F0 = mix(vec3(0.04), albedo, metal);
  return vec3(1.0, 0.92, 0.80)*uOncoming.w/(r2 + 4.0)*m*NoL*(albedo*(1.0 - metal)/PI + F0*min(D_GGX(sat(dot(N, normalize(V + L))), a)*V_Smith(max(dot(N, V), 1e-3), NoL, a), 20.0));
}`;

/* centroid: a pixel that only clips the edge of a thin bevel would otherwise extrapolate its normal far past the edge and sparkle */
const CABIN_SURFACE = /* glsl */`
  s.normal = normalize(vNc)*sign(dot(s.normal, vNc) + 1e-6);
  vec3 no = normalize(transpose(mat3(modelMatrix))*s.normal); gN0 = s.normal;
  vec3 lp = vLocal; float layer = vMat.z, rough = vMat.x, cav = 1.0;
  float big = texture2D(tNoise, lp.xz*2.3 + lp.yy*vec2(1.7, 2.9)).r, fine = texture2D(tNoise, (lp.xz + lp.yy*vec2(0.7, 0.3))*17.0).a;
  if (layer < 3.5) { cav = detailNormal(lp, lp, lp, no, layer, vMat.w, rough); }
  s.normal = normalize(mat3(modelMatrix)*no);
  s.albedo = vCol.rgb*mix(0.78, 1.06, cav)*(0.94 + 0.12*big); s.metalness = vMat.y;
  s.roughness = steadyRough(normalize(vNor), sat(rough*(0.90 + 0.22*big)));
  /* dust settles on upward faces and survives in the relief */
  float up = sat((mat3(uTruckInv)*s.normal).y); float du = vCol.a*up*up*(0.55 + 0.5*smoothstep(0.30, 0.80, big))*(1.15 - 0.5*cav);
  s.albedo = mix(s.albedo, vec3(0.25, 0.225, 0.185), du*0.20); s.roughness = mix(s.roughness, 0.95, du*0.6);
  float NoV0 = max(abs(dot(s.normal, V)), 1e-3);
  s.ao = clamp(vOpen, 0.02, 1.0); float gloss = glossOpen(s.ao, s.roughness, NoV0);
  s.emissive = s.albedo*(1.0 - 0.75*s.metalness)*instrumentSpill(vT, mat3(uTruckInv)*s.normal) + oncoming(P, s.normal, V, s.albedo, s.metalness, s.roughness);
`;

/** Everything lit through the windows: dash, doors, seats, trim. Geometry comes from Builder + bake. */
export function createCabinMaterial(extra = {}) {
  return createWorldMaterial({
    name: 'cabin', cabin: true, fog: false, uniforms: { ...C, ...(extra.uniforms || {}) }, ambient: CABIN_AMBIENT,
    vertexPars: CABIN_VERT + (extra.vertexPars || ''), vertexLocal: extra.vertexLocal, vertexWorld: CABIN_VWORLD + (extra.vertexWorld || ''),
    fragmentPars: '#ifndef DEPTH_ONLY\n' + CABIN_FRAG + SPILL + (extra.fragmentPars || '') + '\n#endif', unlit: true,
    surface: CABIN_SURFACE + (extra.surface || '') + /* only the most closed-in corners lose their shine */ `gSpec *= ${extra.surface ? 'glossOpen(s.ao, s.roughness, NoV0)' : 'gloss'}/max(gloss, 0.02); s.emissive += shadeCabin(s, P, V);`, afterLight: extra.afterLight, side: extra.side, defines: extra.defines,
  });
}

/** The load bed, truck space: inner faces of the four walls and the floor. Shared by the builder and the shader's occlusion. */
export const BED = { x: 0.862, z0: 0.800, z1: 2.672, floor: 0.778, rim: 1.236 };
const g = x => x.toFixed(3);
/* Work the shared lighting does for nothing here: a shadow lookup where the surface faces away from the sun, and the truck's own
   headlights, whose light starts ahead of everything in this scene. */
const NEEDLESS = /* glsl */`
float litSide(vec3 P, vec3 N){ return dot(N, uKeyDir) > 0.0 ? shadowMaps(P, N) : 0.0; }
vec3 noLamp(out vec3 L){ L = vec3(0.0); return vec3(0.0); }
#define shadowMaps(P, N) litSide(P, N)
#define headlightAt(P, i, L) noLamp(L)
`;
/** Light reaching the inside of the bed is worked out from its box shape: sky left over between the walls, and the walls' own shade. */
const BODY_AMBIENT = /* glsl */`
float gCoat = 1.0, gBed = 0.0, gSun = 1.0;                        /* share of the mirrored sky kept, inside the bed, sun past the bed walls; set in the surface hook */
vec3 ambientDiffuse(vec3 P, vec3 N){ return gBed > 0.5 ? ambient(normalize(N + vec3(0.0, 0.9, 0.0))) : ambient(N); }
vec3 ambientSpecular(vec3 P, vec3 R, float rough){ R.y = max(R.y, 0.0); vec3 c = domeRadiance(normalize(R), 0.5 + rough*7.5); return mix(vec3(lum(c)), c, 0.60 + 0.40*gCoat)*gCoat; }
${NEEDLESS}#define cloudShadow(P) (cloudShadow(P)*gSun)
`;
const BED_LIGHT = /* glsl */`
float bedSky(vec3 p, vec3 n){
  float h = max(${g(BED.rim)} - p.y, 0.0), k = 1.0; vec4 d = max(vec4(${g(BED.x)} - p.x, p.x + ${g(BED.x)}, ${g(BED.z1)} - p.z, p.z - ${g(BED.z0)}), 0.004);
  vec4 b = 0.5*(1.0 - d/sqrt(d*d + h*h)); k = 1.0 - dot(b, vec4(1.0)); float wall = 1.0 - abs(n.y);                   /* what the walls leave of the sky over the floor */
  return clamp(mix(k, 0.62*(1.0 - 0.55*h/(h + 0.12)), wall)*(0.45 + 0.55*smoothstep(0.0, 0.05, min(p.y - ${g(BED.floor)} + 0.05*(1.0 - wall), min(min(d.x, d.y), min(d.z, d.w)) + 0.05*wall))), 0.06, 1.0);
}
float bedSun(vec3 p, vec3 l){
  if (l.y < 0.02) return 0.0; vec3 q = p + l*max(${g(BED.rim)} - p.y, 0.0)/l.y; float w = 0.012 + 0.02*length(q - p);
  float s = smoothstep(-w, w, ${g(BED.x)} + 0.004 - abs(q.x))*smoothstep(-w, w, ${g(BED.z1)} + 0.004 - q.z);
  vec3 c = p + l*max(p.z - 0.755, 0.0)/max(-l.z, 1e-3); if (l.z < 0.0) s *= smoothstep(1.76, 1.80, c.y);                 /* the cab stands in front */
  return s;
}
`;

/** Bodywork outside the cab: hood, fenders, mirror shells, cowl, bed. Open-sky light, weathered paint, rain. Detail layer 5 = scuffed paint in the bed. */
export function createBodyMaterial(extra = {}) {
  return createWorldMaterial({
    name: 'truck-body', cabin: extra.cabin ?? true, fog: false, defines: { RARE_DETAIL: '' }, uniforms: { ...C, ...(extra.uniforms || {}) }, vertexLocal: extra.vertexLocal, ambient: BODY_AMBIENT, transparent: extra.transparent,
    vertexPars: (extra.vertexPars || '') + 'attribute vec4 aCol, aMat;\n#ifndef DEPTH_ONLY\nvarying vec4 vCol, vMat; varying vec3 vT; centroid varying vec3 vNc; uniform mat4 uTruckInv;\n#endif',
    vertexWorld: '#ifndef DEPTH_ONLY\n vCol = aCol; vMat = aMat; vT = (uTruckInv*wp).xyz; vNc = wn;\n#endif',
    fragmentPars: '#ifndef DEPTH_ONLY\n' + CABIN_FRAG + COAT_GLSL + BED_LIGHT + (extra.fragmentPars || '') + /* glsl */`
      varying vec3 vT; uniform float uWetBody, uDropT, uAir; uniform mat4 uTruckInv;
      /* standing drops: slope from a jittered grid of domes; k = drop present */
      vec3 beads(vec2 p, float cell, float cover, float t){
        vec2 q = p/cell, id = floor(q), f = fract(q) - 0.5; vec2 h = hash22(id + floor(t + hash12(id)*7.0)*17.0); vec2 o = (h - 0.5)*0.55; float r = 0.10 + 0.26*fract(h.x*7.3 + h.y*3.1);
        float on = step(h.y*0.98, cover); vec2 d = f - o; float l = length(d)/r; float k = on*(1.0 - smoothstep(0.86, 1.0, l)); return vec3(d/r*k*1.1, k); }
      #endif`,
    surface: /* glsl */`
      s.normal = normalize(vNc);
      vec3 no = normalize(transpose(mat3(modelMatrix))*s.normal), tn = no; float layer = vMat.z, rough = vMat.x, cav = 1.0;
      float paint = step(3.5, layer), scuffed = step(4.5, layer), big = texture2D(tNoise, vT.xz*0.9 + vT.yy*0.7).r, mid = texture2D(tNoise, vT.xz*4.3 + vT.y*3.0).r, grit = texture2D(tNoise, vT.xz*21.0 + vT.yy*9.0).a;
      vec3 lx = dFdx(vLocal), ly = dFdy(vLocal), tx = dFdx(vT), ty = dFdy(vT);
      if (layer < 3.5) cav = detailNormal(vLocal, lx, ly, no, layer, vMat.w, rough);
      vec3 base = vCol.rgb; float inBed = step(${g(BED.z0 - 0.01)}, vT.z)*step(vT.z, ${g(BED.z1 + 0.012)})*step(abs(vT.x), ${g(BED.x + 0.012)})*step(vT.y, ${g(BED.rim)})*step(${g(BED.floor - 0.03)}, vT.y);
      if (paint > 0.5 && vMat.y < 0.5) {
        /* sun-tired clear coat on top panels: chalkier, paler; orange peel; washed-off dust film; bug specks */
        float up = sat(no.y); float tired = up*up*smoothstep(0.30, 0.80, big*0.85 + mid*0.15)*(1.0 - scuffed);
        base = mix(base, base*0.90 + vec3(0.020, 0.010, 0.009), tired); rough = mix(rough, rough + 0.06, tired);
        vec2 pe = texture2D(tNoise, vT.xz*7.0 + vT.yy*5.0).rg - 0.5; no = normalize(no + vec3(pe.x, 0.0, pe.y)*0.006);
        float film = vCol.a*(0.7 + 0.3*mid)*(0.35 + 0.65*up)*(1.0 - uWetBody); base = mix(base, vec3(0.27, 0.235, 0.18), film*mix(0.16, 0.30, scuffed)); rough = mix(rough, 0.55, film*0.25);
        float speck = smoothstep(0.985, 1.0, grit)*up*(1.0 - scuffed); base = mix(base, vec3(0.05, 0.045, 0.03), speck*0.5*vCol.a);
      }
      if (scuffed > 0.5) {
        /* thirty years of hay, gravel and fence posts: long scratches to primer and steel, worn rib crowns, rust where water stands */
        float wall = 1.0 - abs(tn.y), side = step(0.5, abs(tn.x)); vec2 q, qx, qy; if (wall < 0.5) { q = vT.zx; qx = tx.zx; qy = ty.zx; } else if (side > 0.5) { q = vT.zy; qx = tx.zy; qy = ty.zy; } else { q = vT.xy; qx = tx.xy; qy = ty.xy; } float low = 1.0 - smoothstep(0.0, 0.30, vT.y - ${g(BED.floor)});
        const vec2 fa = vec2(0.33, 14.0), fb = vec2(0.9, 31.0); const vec2 lean = vec2(0.45, 0.0);
        float a = textureGrad(tNoise, q*fa + 0.3, qx*fa, qy*fa).r, b = textureGrad(tNoise, (q + q.yx*lean)*fb + 0.7, (qx + qx.yx*lean)*fb, (qy + qy.yx*lean)*fb).r, patchy = textureGrad(tNoise, q*1.7 + 0.13, qx*1.7, qy*1.7).r;
        float wear = 0.8*smoothstep(0.71, 0.80, a + 0.20*(patchy - 0.5) + 0.10*low) + 0.6*smoothstep(0.72, 0.80, b + 0.22*(patchy - 0.5) + 0.06*low), crown = (1.0 - wall)*smoothstep(${g(BED.floor + 0.004)}, ${g(BED.floor + 0.010)}, vT.y)*smoothstep(0.38, 0.60, patchy + 0.2*mid);
        wear = sat(max(wear*mix(0.55, 1.0, max(low, 1.0 - wall)), crown*0.45)); float rust = smoothstep(0.52, 0.70, patchy*0.7 + mid*0.3 + 0.10*low)*mix(0.35, 0.8, 1.0 - wall);
        base = mix(base, mix(vec3(0.098, 0.090, 0.084), vec3(0.082, 0.034, 0.017), sat(rust*1.4)), wear); base = mix(base, vec3(0.070, 0.029, 0.015), rust*0.35);
        float grime = (1.0 - wall)*smoothstep(0.35, 0.75, big + 0.3*mid)*0.55 + wall*low*0.4; base = mix(base, vec3(0.115, 0.095, 0.070), grime*(1.0 - 0.5*uWetBody)); rough = mix(rough, 0.72, max(wear, grime));
      }
      if (uWetBody > 0.001) {
        /* rain: a sheet that runs aft with the airflow, beads where the wax still works */
        float up = sat(no.y); vec2 p = vT.xz; vec3 b = beads(p, 0.011, 0.75*uWetBody, uDropT*0.7) + beads(p + 3.7, 0.0063, 0.6*uWetBody, uDropT*0.4)*0.8;
        float run = texture2D(tNoise, vec2(p.x*7.0 + texture2D(tNoise, p*0.9).g*0.16, p.y*0.32 - uDropT*0.05*(1.0 + uAir*0.08))).r, sheet = smoothstep(0.46, 0.70, run)*smoothstep(0.35, 0.65, big)*uWetBody;
        float fade = 1.0 - smoothstep(0.0009, 0.0035, length(fwidth(vT.xz))); vec2 g = mix(b.xy*fade, vec2(run - 0.5, 0.0)*0.12, sheet);
        no = normalize(no + vec3(g.x, 0.0, g.y)*mix(0.25, 1.0, up)*0.8); rough = mix(rough, paint > 0.5 ? 0.05 : 0.24, uWetBody*max(0.75, sheet)); rough = mix(rough, 0.16, uWetBody*(1.0 - fade)); base *= 1.0 - 0.18*uWetBody;
      }
      s.normal = normalize(mat3(modelMatrix)*no); s.albedo = base*mix(0.85, 1.0, cav); s.roughness = steadyRough(normalize(vNor), rough); s.metalness = vMat.y; s.specular = 1.0;
      if (paint > 0.5 && vMat.y < 0.5) { float nv = max(abs(dot(s.normal, V)), 1e-3), e = envBRDF(vec3(0.04), s.roughness, nv).x; gCoat = min(coatMirror(nv, s.roughness, uWetBody)/max(e, 1e-4), 1.0); }
      /* the cowl well sees only a slot of sky between hood and glass */
      float well = step(-1.17, vT.z)*step(abs(vT.x), 0.803)*(1.0 - smoothstep(1.085, 1.098, vT.y))*step(vT.z, -0.88); s.ao = 1.0 - 0.75*well; s.specular = 1.0 - 0.9*well;
      if (inBed > 0.5) { gBed = 1.0; s.ao = bedSky(vT, tn); gSun = bedSun(vT, normalize(mat3(uTruckInv)*uKeyDir)); gCoat *= s.ao*s.ao*0.6; }
      ${extra.surface || ''}`,
  });
}
