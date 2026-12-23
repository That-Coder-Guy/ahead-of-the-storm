// Cabin materials. Light inside a cab arrives through four windows, so instead of the open-sky ambient the
// interior uses transfer weights baked per vertex (cockpit-bake.js): how much of each of 8 sky sectors a point sees
// past the roof, pillars, dash and seats. Multiplied by the live sky each frame, the cabin follows sunset, storm and lightning.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { U, BLACK } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { DETAIL_TILE } from './cockpit-detail.js';
import { BED, CLUSTER } from '../core/dims.js';
import { WINDOW_MASK_GLSL } from './cockpit-windows.js';
import { BED_LIGHT, BED_WEAR } from './cockpit-bed.js';
import { PAL } from './cockpit-palette.js';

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
float steadyRough4(vec3 n, float r4){ vec3 a = dFdx(n), b = dFdy(n); return sqrt(sqrt(min(r4 + min((dot(a, a) + dot(b, b))*1.6, 0.55), 1.0))); }
float pow4(float x){ x *= x; return x*x; }
`;
/** GLSL: colour of lit instrument print, the warm white of small bulbs. */
export const INST_LIGHT = 'vec3(1.0, 0.72, 0.50)';

const PARS = /* glsl */`
uniform vec3 uSec[8]; uniform mat4 uTruckInv; uniform float uSunIn; uniform sampler2D tCabLight; uniform vec4 uOncoming;
/* what the low beams make of the road and the ditch in front of the hood, seen from the cab */
vec3 beamGlow(){ return uLamp.rgb*0.6e-4*min(uHeadlight, 1.6); }
float instLevel(){ return texelFetch(tCabLight, ivec2(9, 0), 0).r; }
`;
/** Light that is the same everywhere in the cab, worked out once a frame. */
export function createCabLight() {
  const rt = makeRT(10, 1, { min: THREE.NearestFilter, mag: THREE.NearestFilter }), pass = new Pass(SKY_LIB + PARS.replace('float instLevel', 'float unused') + /* glsl */`
    uniform sampler2D tExpo; uniform float uSecAvg[8];
    vec3 sector(int i){ return textureLod(tDome, dirToUV(uSec[i]), i == 1 ? 4.5 : 5.5).rgb + (i == 0 ? beamGlow()*0.33 : i == 1 ? beamGlow()*0.10 : vec3(0.0)); /* of what the beams make of the road the hood hides the most from everything but the eye: the roof stays darker than the sky */ }
    void main(){ int i = int(gl_FragCoord.x);
      if (i < 8) { vec3 L = sector(i); gl_FragColor = vec4(L, lum(L)); return; }
      if (i == 9) { gl_FragColor = vec4(clamp(0.108*pow(exp(texelFetch(tExpo, ivec2(0), 0).r)/0.05, 0.62), 0.004, 0.7), 0.0, 0.0, 1.0); return; }
      vec3 B = vec3(0.0); for (int k = 0; k < 8; k++) B += uSecAvg[k]*sector(k);
      B = B*0.34 + uKeyColor/PI*(uSunIn*cloudShadow(uCarPos)*0.20);   /* light that has bounced around the cab once or more: gray walls give back a quarter each time, most of it stays inside */
      gl_FragColor = vec4(mix(vec3(lum(B)), B, 0.75), 1.0); }`, { ...U, ...C, tCabLight: { value: null } }, { name: 'cab-light' });
  C.tCabLight.value = rt.texture; return renderer => pass.render(renderer, rt);
}
const CABIN_VERT = /* glsl */`
attribute vec4 aCol, aMat;
#ifndef DEPTH_ONLY
varying vec4 vCol, vMat; varying vec3 vT; varying float vCloud; centroid varying vec4 vEo; centroid varying vec3 vD, vNc;
${PARS}
attribute vec4 aW0, aW1;
#endif`;
const CABIN_VWORLD = /* glsl */`
#ifndef DEPTH_ONLY
  vCol = aCol; vMat = aMat; vT = (uTruckInv*wp).xyz; vNc = wn;
  { vec3 E = vec3(0.0), D = vec3(0.0); float o = 0.0, dl = 1e-5;
    for (int i = 0; i < 8; i++) { float w = i < 4 ? aW0[i] : aW1[i - 4]; vec4 L = texelFetch(tCabLight, ivec2(i, 0), 0); E += w*L.rgb; D += w*L.a*uSec[i]; dl += w*L.a; o += w; }
    vEo = vec4(mix(vec3(lum(E)), E, 0.68), o); vD = D/dl; vCloud = cloudShadow(wp.xyz); }
#endif`;

// Reflections: which window does the mirror ray leave through? Everything else is dim interior.
const CABIN_AMBIENT = /* glsl */`
${PARS}
varying vec3 vT; varying float vCloud; centroid varying vec4 vEo; centroid varying vec3 vD;   /* centroid: on slivers thinner than a pixel the light would shoot far past its values at the corners and leave white specks */
/* light through the windows and, in its fourth part, how open the place is. In one, because Intel's driver hands on wrong values when a cabin material has two varyings more than these */
#define vE max(vEo.rgb, 0.0)
#define vOpen clamp(vEo.a, 0.0, 1.0)
vec3 gN0, gB; float gSpec = 1.0, gBlue = 1.0;   /* unperturbed normal, bounced light, a share of the reflections and of their colour; set in the surface hook */
${WINDOW_MASK_GLSL}
vec3 ambientDiffuse(vec3 P, vec3 N){
  float k = 1.0 + 1.25*dot(N - gN0, vD);                        /* relief shades against the main light direction */
  return (vE*max(k, 0.15) + gB*(0.95 + 0.50*N.y)*(0.22 + 0.78*sqrt(sat(vOpen*1.6))))*mix(1.35, 1.0, uNight);     /* a driver's eyes open up to the shade in here a little more than one exposure can. What has bounced around comes from the pale roof more than from the black floor */
}
vec3 ambientSpecular(vec3 P, vec3 R, float rough){
  vec3 rt = mat3(uTruckInv)*R; float m = windowMask(vT, rt, rough); float vis = sat(vOpen*5.0 + 0.1);
  /* window glass and a camera balanced for the interior take the edge off a deep blue sky */
  vec3 sky = m > 0.004 ? domeRadiance(R, 0.8 + rough*7.0) : vec3(0.0); if (rt.z < 0.0) sky += beamGlow()*(0.6 - 0.42*rough)*smoothstep(0.12, -0.22, rt.y);
  vec3 hue = vE + gB; hue = mix(hue/max(lum(hue), 1e-6), vec3(1.0), gBlue);       /* what black plastic mirrors takes the tint of the light in the cab, so at noon and at sunset it looks as neutral as the gray trim beside it */
  sky = mix(lum(sky)*hue, sky, 0.62*gBlue); return mix(mix(lum(gB)*hue, gB, gBlue)*0.55*(0.3 + 0.7*vis), sky*0.93, m*vis);
}
`;

const CABIN_FRAG = /* glsl */`
centroid varying vec3 vNc; varying vec4 vCol, vMat; uniform sampler2DArray tDetail; uniform mat4 modelMatrix;
const vec4 DETAIL_SCALE = vec4(${DETAIL_TILE.map(t => (1 / t).toFixed(3)).join(', ')});
/* triplanar relief: tilts n (object space), returns cavity; adds unresolved relief to r4, the fourth power of the roughness */
float detailNormal(vec3 p, inout vec3 n, float layer, float amount, inout float r4){
  vec3 w = n*n; w *= w*abs(n); w /= w.x + w.y + w.z; p *= layer < 0.4 ? DETAIL_SCALE.x : layer < 0.5 ? DETAIL_SCALE.x*1.9 : layer < 1.5 ? DETAIL_SCALE.y : layer < 2.5 ? DETAIL_SCALE.z : DETAIL_SCALE.w;
  vec4 a = texture(tDetail, vec3(p.zy, layer)), b = texture(tDetail, vec3(p.xz, layer)), c = texture(tDetail, vec3(p.xy, layer));
  vec2 sa = a.xy*2.0 - 1.0, sb = b.xy*2.0 - 1.0, sc = c.xy*2.0 - 1.0;
  vec3 g = w.x*vec3(0.0, sa.y, sa.x) + w.y*vec3(sb.x, 0.0, sb.y) + w.z*vec3(sc, 0.0);
  float var = max(dot(w, vec3(a.z, b.z, c.z))*0.5 - dot(g, g), 0.0)*amount*amount;
  r4 = sat(r4 + var*0.7);
  n = normalize(n - g*amount); return dot(w, vec3(a.w, b.w, c.w));
}
${SPEC_AA}
/* holes of 2 mm in the headliner, in staggered rows that are not quite even. Each is a soft spot as wide as the pixel needs; where the rows come
   closer than the pixels only their mean stays, so nothing shimmers */
float holes(vec2 p){
  vec2 q = p/vec2(0.0088, 0.0076), a = dFdx(p), b = dFdy(p); float row = floor(q.y); q.x += 0.5*mod(row, 2.0); vec2 id = vec2(floor(q.x), row), d = (fract(q) - 0.5 - (hash22(id + 91.0) - 0.5)*vec2(0.16, 0.12))*vec2(0.0088, 0.0076);
  float xx = 2.6e-7 + 0.22*(a.x*a.x + b.x*b.x), yy = 2.6e-7 + 0.22*(a.y*a.y + b.y*b.y), xy = 0.22*(a.x*a.y + b.x*b.y), det = xx*yy - xy*xy;
  float spot = 2.6e-7*1.35*inversesqrt(det)*exp(-0.5*(yy*d.x*d.x - 2.0*xy*d.x*d.y + xx*d.y*d.y)/det); return mix(spot, 0.033, smoothstep(1.6e-6, 5.5e-6, max(xx, yy)));
}`;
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
  if (dot(N, uKeyDir) > 0.0) { float sh = vCloud > 0.0 ? vCloud*shadowMaps(P, N) : 0.0; if (sh > 0.0) col += directLight(s, V, uKeyDir, uKeyColor*sh); }
  if (dot(uFlashI, vec4(1.0)) > 0.0) col += (c/PI + eb*0.25)*flashInCab(P, N)*s.ao;
  return col;
}
vec3 instrumentSpill(vec3 p, vec3 n){
  if (uCabinLight <= 0.0) return vec3(0.0);
  vec3 c = vec3(${CLUSTER.hub[0].toFixed(3)}, ${(CLUSTER.hub[1] + 0.02).toFixed(3)}, ${(CLUSTER.hub[2] + 0.05).toFixed(3)}) - p; float r2 = dot(c, c), i = inversesqrt(r2), r = r2*i; vec3 d = c*i;
  float e = max(dot(n, d)*0.75 + 0.25, 0.0)*max(-d.z*0.9 + 0.1, 0.0)/(r2 + 0.016)*0.045;
  vec3 c2 = vec3(-0.080, 1.255, -0.640) - p; float q2 = dot(c2, c2); vec3 d2 = c2*inversesqrt(q2); float e2 = max(dot(n, d2), 0.0)*max(-d2.z, 0.0)/(q2 + 0.004)*0.0025;
  return mix(${INST_LIGHT}, vec3(1.0), 0.30)*(e + e2 + 0.12*exp(-3.4*r))*min(instLevel(), 0.24)*uCabinLight;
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
  vec3 no = transpose(mat3(modelMatrix))*s.normal; gN0 = s.normal;   /* the matrices only turn: lengths stay */
  vec3 lp = vLocal; float layer = vMat.z, r4 = pow4(vMat.x), cav = 1.0; gB = texelFetch(tCabLight, ivec2(8, 0), 0).rgb;
  gBlue = mix(0.12, 1.0, smoothstep(0.03, 0.20, lum(vCol.rgb)));   /* black plastic shows nothing but what it mirrors: a camera set for the gray cab around it sees charcoal, neither navy nor brown */
  float big = texture2D(tNoise, lp.xz*2.3 + lp.yy*vec2(1.7, 2.9)).r;
  if (layer < 3.5) { cav = detailNormal(lp, no, layer, vMat.w, r4); }
  s.normal = mat3(modelMatrix)*no;
  if (layer < 0.5) { cav = mix(0.65, cav, 0.35); if (layer > 0.4) big = mix(0.5, big, 0.15); }   /* vinyl is one even tone, its grain shows by its shading; the moulded skin of the dash and doors more so */
  if (layer > 0.3 && layer < 0.4) cav -= 2.0*holes(lp.xz);
  s.albedo = vCol.rgb*mix(0.78, 1.06, cav)*(0.94 + 0.12*big); s.metalness = vMat.y;
  s.roughness = steadyRough4(normalize(vNor), min(r4*pow4(0.90 + 0.22*big), 1.0));
  /* dust settles on upward faces and survives in the relief */
  float up = sat((mat3(uTruckInv)*s.normal).y); float du = vCol.a*up*up*(0.55 + 0.5*smoothstep(0.30, 0.80, big))*(1.15 - 0.5*cav);
  s.albedo = mix(s.albedo, vec3(0.25, 0.225, 0.185), du*0.20); s.roughness = mix(s.roughness, 0.95, du*0.6);
  float NoV0 = max(abs(dot(s.normal, V)), 1e-3);
  s.ao = clamp(vOpen, 0.02, 1.0);
  s.emissive = s.albedo*(1.0 - 0.75*s.metalness)*instrumentSpill(vT, mat3(uTruckInv)*s.normal) + oncoming(P, s.normal, V, s.albedo, s.metalness, s.roughness);
`;

/** Everything lit through the windows: dash, doors, seats, trim. Geometry comes from Builder + bake. */
export function createCabinMaterial(extra = {}) {
  return createWorldMaterial({
    name: 'cabin', cabin: true, fog: false, uniforms: { ...C, ...(extra.uniforms || {}) }, ambient: CABIN_AMBIENT,
    vertexPars: CABIN_VERT + (extra.vertexPars || ''), vertexLocal: extra.vertexLocal, vertexWorld: CABIN_VWORLD + (extra.vertexWorld || ''),
    fragmentPars: '#ifndef DEPTH_ONLY\n' + CABIN_FRAG + SPILL + (extra.fragmentPars || '') + '\n#endif', unlit: true,
    surface: CABIN_SURFACE + /* relief: finer shape and print, before anything asks how the surface shines */ (extra.relief || '') + /* only the most closed-in corners lose their shine */ (extra.surface
      ? `float gloss = glossOpen(s.ao, s.roughness, NoV0); ${extra.surface} gSpec *= glossOpen(s.ao, s.roughness, NoV0)/max(gloss, 0.02);`
      : 'if (s.ao < 0.45) { float gloss = glossOpen(s.ao, s.roughness, NoV0); gSpec *= gloss/max(gloss, 0.02); }') + 's.emissive += shadeCabin(s, P, V);', afterLight: extra.afterLight, side: extra.side, defines: extra.defines,
  });
}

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
export const BODY_AMBIENT = /* glsl */`
float gCoat = 1.0, gBed = 0.0, gSun = 1.0;                        /* share of the mirrored sky kept, inside the bed, sun past the bed walls; set in the surface hook */
vec3 ambientDiffuse(vec3 P, vec3 N){ return gBed > 0.5 ? ambient(normalize(N + vec3(0.0, 0.9, 0.0))) : ambient(N); }
vec3 ambientSpecular(vec3 P, vec3 R, float rough){ float down = smoothstep(0.04 + 0.1*rough, -0.06 - 0.3*rough, R.y); R.y = max(R.y, 0.02); vec3 c = domeRadiance(normalize(R), 0.5 + rough*7.5); c = mix(c, ambient(vec3(0.0, -1.0, 0.0)), down); /* below the horizon the coat mirrors the land */ return mix(vec3(lum(c)), c, 0.60 + 0.40*gCoat)*gCoat; }
${NEEDLESS}#define cloudShadow(P) (cloudShadow(P)*gSun)
`;
/** Bodywork outside the cab: hood, fenders, mirror shells, cowl, bed. Open-sky light, weathered paint, rain. Detail layer 5 = scuffed paint in the bed.
    paintOnly: for parts of smooth paint, which then need not pay for the texture lookups of the others (a pixel pays for both sides of a branch). */
export function createBodyMaterial(extra = {}) {
  return createWorldMaterial({
    name: 'truck-body', cabin: extra.cabin ?? true, fog: false, defines: extra.paintOnly ? { PAINT_ONLY: '' } : {}, uniforms: { ...C, ...(extra.uniforms || {}) }, vertexLocal: extra.vertexLocal, ambient: extra.ambient || BODY_AMBIENT, transparent: extra.transparent,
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
      #ifndef PAINT_ONLY
      if (layer < 3.5) { float r4 = pow4(rough); cav = detailNormal(vLocal, no, layer, vMat.w, r4); rough = sqrt(sqrt(r4)); }
      #endif
      /* the limits lie clear of every face: on a face that is exactly at one, rounding would decide triangle by triangle */
      vec3 base = vCol.rgb; float inBed = step(${g(BED.z0 - 0.025)}, vT.z)*step(vT.z, ${g(BED.z1 + 0.018)})*step(abs(vT.x), ${g(BED.x + 0.030)})*step(vT.y, ${g(BED.rim - 0.003)})*step(${g(BED.floor - 0.03)}, vT.y);
      if (paint > 0.5 && vMat.y < 0.5) {
        /* sun-tired clear coat on top panels: chalkier, paler, in one broad fade down the middle (clouds of it would hide the creases); orange peel; washed-off dust film; bug specks */
        float up = sat(no.y); float tired = up*up*(1.0 - smoothstep(0.15, 0.80, abs(vT.x) + (big - 0.5)*0.35))*(1.0 - scuffed);
        base = mix(base, vec3(${PAL.chalk.c.join(', ')}), tired*0.34); rough = mix(rough, ${PAL.chalk.r.toFixed(2)}, tired*0.3);
        vec2 pe = texture2D(tNoise, vT.xz*7.0 + vT.yy*5.0).rg - 0.5; no = normalize(no + vec3(pe.x, 0.0, pe.y)*0.006);
        float film = vCol.a*(0.7 + 0.3*mid)*(0.35 + 0.65*up)*(1.0 - uWetBody); base = mix(base, vec3(0.27, 0.235, 0.18), film*mix(0.16, 0.30, scuffed)); rough = mix(rough, 0.55, film*0.25);
        float speck = smoothstep(0.985, 1.0, grit)*up*(1.0 - scuffed); base = mix(base, vec3(0.05, 0.045, 0.03), speck*0.5*vCol.a);
      }
      #ifndef PAINT_ONLY
      if (scuffed > 0.5) {
${BED_WEAR}
      }
      #endif
      if (uWetBody > 0.001) {
        /* rain: a sheet that runs aft with the airflow, beads where the wax still works */
        float up = sat(no.y); vec2 p = vT.xz; vec3 b = beads(p, 0.011, 0.75*uWetBody, uDropT*0.7) + beads(p + 3.7, 0.0063, 0.6*uWetBody, uDropT*0.4)*0.8;
        float run = texture2D(tNoise, vec2(p.x*7.0 + texture2D(tNoise, p*0.9).g*0.16, p.y*0.32 - uDropT*0.05*(1.0 + uAir*0.08))).r, sheet = smoothstep(0.46, 0.70, run)*smoothstep(0.35, 0.65, big)*uWetBody;
        float fade = 1.0 - smoothstep(0.0009, 0.0035, length(fwidth(vT.xz))); vec2 g = mix(b.xy*fade, vec2(run - 0.5, 0.0)*0.12, sheet);
        no = normalize(no + vec3(g.x, 0.0, g.y)*mix(0.25, 1.0, up)*0.8); rough = mix(rough, paint > 0.5 ? 0.05 : 0.24, uWetBody*max(0.75, sheet)); rough = mix(rough, 0.16, uWetBody*(1.0 - fade)); base *= 1.0 - 0.18*uWetBody;
      }
      s.normal = normalize(mat3(modelMatrix)*no); s.albedo = base*mix(0.85, 1.0, cav); s.roughness = steadyRough4(normalize(vNor), pow4(rough)); s.metalness = vMat.y; s.specular = 1.0;
      if (paint > 0.5 && vMat.y < 0.5) { float nv = max(abs(dot(s.normal, V)), 1e-3), e = envBRDF(vec3(0.04), s.roughness, nv).x; gCoat = min(coatMirror(nv, s.roughness, uWetBody)/max(e, 1e-4), 1.0); }
      /* the cowl lies in a trough between hood and glass and sees half the sky */
      float well = step(-1.225 + 0.21*vT.x*vT.x, vT.z)*step(abs(vT.x), 0.85)*(1.0 - smoothstep(1.222, 1.240, vT.y + 0.075*vT.x*vT.x))*step(vT.z, -0.94)*step(1.12, vT.y); s.ao = 1.0 - 0.55*well; s.specular = 1.0 - 0.8*well;
      if (inBed > 0.5) { gBed = 1.0; s.ao = bedSky(vT, tn); gSun = bedSun(vT, normalize(mat3(uTruckInv)*uKeyDir)); gCoat *= mix(s.ao*(0.25 + 0.75*s.ao), 0.35 + 0.65*s.ao, uWetBody); }
      ${extra.surface || ''}`,
  });
}
