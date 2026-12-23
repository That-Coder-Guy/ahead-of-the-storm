// Shared GLSL: uniform declarations, sky lookups, storm field, fog, shadows and the one surface-lighting model.
import { WORLD_GLSL } from './world.js';
import { PRECIP_NOISE_SCALE } from './storm-consts.js';
import { ROOF, CAB, RAKE } from './dims.js';

const f2 = x => x.toFixed(2);

export const UNIFORMS_GLSL = /* glsl */`
#define PI 3.14159265359
uniform float uTime; uniform vec3 uCamPos; uniform vec4 uOrigin; uniform vec2 uRes; uniform float uMirror;
uniform vec3 uSunDir, uMoonDir, uKeyDir, uKeyColor; uniform float uNight;
uniform sampler2D tDome, tIrr, tSkyView, tCloudShadow, tNoise;
uniform vec4 uCloudShadowRect; uniform vec3 uHaze;
uniform vec4 uStorm, uWind; uniform vec3 uFlashPos[4]; uniform vec4 uFlashI, uFlashEye;
uniform vec3 uCarPos, uCarFwd, uHeadPos[2], uHeadDir; uniform float uHeadlight, uCabinLight; uniform vec4 uBeam[5], uLamp;
`;

export const COMMON_GLSL = /* glsl */`
float sat(float x){ return clamp(x, 0.0, 1.0); }
vec3 sat3(vec3 x){ return clamp(x, 0.0, 1.0); }
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz)*q.zy); }
float ign(vec2 px){ return fract(52.9829189*fract(dot(px, vec2(0.06711056, 0.00583715)))); }

/* Direction → uv for tDome, tIrr and tSkyView. Equirect, with v stretched so the horizon gets most of the texels. */
float riseToV(float y){ float e = asin(clamp(y, -1.0, 1.0))/(0.5*PI); return 0.5 + 0.5*sign(e)*sqrt(abs(e)); }
vec2 dirToUV(vec3 d){ return vec2(atan(d.z, d.x)/(2.0*PI) + 0.5, riseToV(d.y)); }
vec3 uvToDir(vec2 uv){
  float s = uv.y*2.0 - 1.0; float e = sign(s)*s*s*0.5*PI; float a = (uv.x - 0.5)*2.0*PI;
  return vec3(cos(e)*cos(a), sin(e), cos(e)*sin(a));
}
vec3 domeRadiance(vec3 d, float lod){ return textureLod(tDome, dirToUV(d), lod).rgb; }
/* irradiance/PI arriving on a surface facing n: multiply by albedo */
vec3 ambient(vec3 n){ return textureLod(tIrr, dirToUV(n), 0.0).rgb; }

/* ---- storm field. s = metres behind the gust front (negative: ahead of the storm). Mirrored in storm.js ---- */
float stormS(vec2 p){ return uStorm.x - p.y; }
float stormRain(vec2 p){           /* rain intensity at the ground 0..1 */
  float s = stormS(p), x = p.x + uOrigin.x + uStorm.y;
  if (s < -1900.0 || s > 20500.0) return 0.0;
  float n = textureLod(tNoise, vec2(x, s)*${PRECIP_NOISE_SCALE}, 0.0).r;
  float n2 = textureLod(tNoise, vec2(x + 3100.0, s*0.6)*${PRECIP_NOISE_SCALE}*2.7, 0.0).g;
  float e = s + (n - 0.5)*2600.0;
  float drops = 0.045*smoothstep(-1800.0, -1200.0, s)*(1.0 - smoothstep(-700.0, -350.0, s));
  float core = smoothstep(500.0, 1900.0, e)*(1.0 - smoothstep(5000.0, 7200.0, e))*mix(0.55, 1.0, smoothstep(0.35, 0.62, n2));
  float strat = 0.0;
  if (s > 6000.0) { float band = smoothstep(0.44, 0.58, textureLod(tNoise, vec2((x + 700.0)*0.75, s*1.5)*${PRECIP_NOISE_SCALE}, 0.0).g);
    strat = smoothstep(7600.0, 9000.0, e)*(1.0 - smoothstep(14500.0, 18500.0, e))*mix(0.05, 0.46, band); }
  return uStorm.z*max(drops, max(core, strat));
}
float stormWet(vec2 p){            /* how wet the ground is 0..1 */
  float s = stormS(p);
  return min(1.0, uStorm.z*1.6)*smoothstep(500.0, 2100.0, s)*(1.0 - smoothstep(24000.0, 34000.0, s));
}
vec2 stormWind(vec2 p){            /* mean wind (x,z) m/s near the ground */
  float s = stormS(p);
  vec2 inflow = vec2(1.6, -5.0)*(1.0 + 0.7*smoothstep(-12000.0, -4000.0, s))*(1.0 - 0.75*smoothstep(-2500.0, -400.0, s))*uStorm.z;
  float g = smoothstep(-320.0, -60.0, s);
  vec2 outflow = vec2(3.0, 24.0)*mix(1.0, 0.42, smoothstep(300.0, 5500.0, s))*mix(1.0, 0.35, smoothstep(9000.0, 20000.0, s))*uStorm.z;
  return mix(inflow, outflow, g);
}

/* ---- light helpers ---- */
/* Lightning. Mostly directional: a close bolt is one hard source, the rest is what the cloud and the ground throw back. */
vec3 flashSeen(float e){ e *= 5.0*uFlashEye.x; return e/(1.0 + uFlashEye.y*e)*vec3(0.74, 0.84, 1.0); }   /* the exposure follows the dark; without this a far strike would turn dusk into noon */
vec3 flashIrradiance(vec3 P, vec3 N){
  if (uFlashI.x + uFlashI.y + uFlashI.z + uFlashI.w <= 0.0) return vec3(0.0);
  float e = 0.0;
  for (int i = 0; i < 4; i++) {
    float I = i==0?uFlashI.x:i==1?uFlashI.y:i==2?uFlashI.z:uFlashI.w;
    if (I <= 0.0) continue;
    vec3 d = uFlashPos[i] - P; float r2 = dot(d, d);
    e += I*(0.17 + 0.83*max(dot(N, d)*inversesqrt(r2), 0.0))/(1.0 + r2/6.0e6);
  }
  return flashSeen(e);
}
float cloudShadow(vec3 P){
  /* project along the key light to the ground plane the map was built on (y = 0) */
  vec2 q = P.xz - uKeyDir.xz*(P.y/max(uKeyDir.y, 0.05));
  vec2 uv = (q - uCloudShadowRect.xy)/uCloudShadowRect.z + 0.5;
  return textureLod(tCloudShadow, uv, 0.0).r;
}
/* Irradiance (perpendicular) from the truck's headlights at P, direction to the lamp in Lout. One sealed beam a side, H6054: four soft lobes, wide and tall
   as uBeam says (core/view.js, where the figures come from). h, v: sine of the angle right of and above the axis, which spares every arc tangent.
   Low beam: the hot spot lies a little to the right and below the horizon, and the light to the left is held down for those who come the other way. */
vec3 headlightAt(vec3 P, int i, out vec3 Lout){
  vec3 d = P - uHeadPos[i]; float r2 = dot(d, d); d *= inversesqrt(r2); Lout = -d;
  if (uHeadlight <= 0.001) return vec3(0.0);
  vec3 f = uHeadDir; float z = dot(d, f); if (z <= 0.02) return vec3(0.0);
  float h = d.z*f.x - d.x*f.z, v = d.y - f.y*z; vec4 a = (h - uBeam[1])*uBeam[2], b = (v - uBeam[3])*uBeam[4], e = uBeam[0]*exp(-a*a - b*b);
  float left = 1.0 - uLamp.w*(1.0 - smoothstep(-0.0244, 0.0175, h))*smoothstep(-0.0209, -0.0079, v);
  float I = dot(e.xyz, vec3(left))*(1.0 + 0.10*sin(h*92.0 + 2.2*sin(h*39.0) + float(i)*2.1)) + e.w;   /* the flutes of the lens leave streaks */
  I *= smoothstep(0.02, 0.55, z);            /* the lamp bowl hides the filament long before 90 degrees: no edge beside the truck */
  return uLamp.rgb*(I/(r2 + 1.0));
}

/* ---- fog ---- */
vec3 precipColor(vec3 dir){        /* radiance of a thick curtain of rain */
  return ambient(vec3(0.,1.,0.))*vec3(0.40, 0.43, 0.44) + domeRadiance(normalize(vec3(dir.x, 0.12, dir.z)), 5.0)*0.35;
}
const float PRECIP_EXT = 0.0042;    /* extinction per metre at rain intensity 1 */
bool rainless(vec2 a, vec2 b){ float s0 = stormS(a), s1 = stormS(b); return max(s0, s1) < 0.0 || min(s0, s1) > 24000.0; }
float pathRain(vec2 a, vec2 b){    /* mean rain intensity on the way from a to b. Changes slowly with b: surfaces take it per vertex */
  float t = 0.0; for (int i = 0; i < 5; i++) t += stormRain(mix(a, b, (float(i) + 0.5)*0.2));
  return t*0.2;
}
float precipTau(vec3 a, vec3 b){   /* optical depth of rain between two points near the ground */
  float L = length(b - a); if (L < 1.0 || rainless(a.xz, b.xz)) return 0.0;
  return pathRain(a.xz, b.xz)*L*PRECIP_EXT;
}
vec3 hazeColor(vec3 dir){ return domeRadiance(normalize(vec3(dir.x, max(dir.y, 0.018), dir.z)), 3.0); }
vec3 fogged(vec3 col, vec3 P, float tau){   /* tau: optical depth of the rain */
  vec3 d = P - uCamPos; float L = length(d); vec3 dir = d/max(L, 1e-3);
  vec3 fl = flashIrradiance(P, vec3(0.,1.,0.));
  vec3 T = exp(-uHaze*L);
  col = col*T + (hazeColor(dir) + fl*0.05)*(1.0 - T);
  if (tau > 0.001) { float Tp = exp(-tau); col = col*Tp + (precipColor(dir)*0.87 + fl*0.09)*(1.0 - Tp); }   /* 0.87: matches the rain curtain the sky draws */
  return col;
}
vec3 applyFog(vec3 col, vec3 P){ return fogged(col, P, precipTau(uCamPos, P)); }
/* the same with the mean rain intensity on the way already known */
vec3 applyFog(vec3 col, vec3 P, float rain){ float L = distance(P, uCamPos); return fogged(col, P, L < 1.0 || rainless(uCamPos.xz, P.xz) ? 0.0 : rain*L*PRECIP_EXT); }
`;

export const SHADOW_GLSL = /* glsl */`
uniform highp sampler2DShadow tShadow0, tShadow1, tShadow2;
uniform mat4 uShadowM0, uShadowM1, uShadowM2; uniform float uShadowOn;
float pcf(highp sampler2DShadow t, vec3 c, float r){
  if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
  vec2 px = r/vec2(textureSize(t, 0)); float a = ign(gl_FragCoord.xy)*6.2831; vec2 d = vec2(cos(a), sin(a)); float s = 0.0;
  for (int i = 0; i < 6; i++) { s += textureGrad(t, vec3(c.xy + sqrt((float(i) + 0.5)/6.0)*d*px, c.z), vec2(0.0), vec2(0.0)); d = mat2(-0.73736670, 0.67549268, -0.67549268, -0.73736670)*d; }   /* a spiral, one golden angle per step */
  return s/6.0;
}
/* 1 = lit. Geometry shadows only */
float shadowMaps(vec3 P, vec3 N){
  if (uShadowOn < 0.5) return 1.0;
#ifdef CABIN
  vec4 c = uShadowM2*vec4(P + N*0.006, 1.0); return pcf(tShadow2, c.xyz, 3.0);   /* as soft as the sun leaves the edge of a roof a metre away */
#else
  vec4 c = uShadowM0*vec4(P + N*0.05, 1.0);
  if (all(greaterThan(c.xyz, vec3(0.02))) && all(lessThan(c.xyz, vec3(0.98)))) return pcf(tShadow0, c.xyz, 1.8);
  c = uShadowM1*vec4(P + N*0.35, 1.0); return pcf(tShadow1, c.xyz, 1.5);
#endif
}
`;

export const LIGHTING_GLSL = /* glsl */`
struct Surface {
  vec3 albedo;      // linear
  vec3 normal;      // render space, unit
  float roughness;  // perceptual
  float metalness;
  float specular;   // multiplies the 4% dielectric reflectance (1 = normal)
  float ao;         // ambient visibility 0..1
  float sss;        // leaf-like translucency 0..1
  vec3 emissive;    // radiance
};
float D_GGX(float NoH, float a){ float a2 = a*a, f = (NoH*a2 - NoH)*NoH + 1.0; return a2/(PI*f*f + 1e-7); }
float V_Smith(float NoV, float NoL, float a){ return 0.5/max(mix(2.0*NoL*NoV, NoL + NoV, a), 1e-4); }
vec3 F_Schlick(vec3 F0, float u){ float k = 1.0 - u, k2 = k*k; return F0 + (1.0 - F0)*(k2*k2*k); }
vec3 envBRDF(vec3 F0, float rough, float NoV){
  vec4 r = rough*vec4(-1.,-0.0275,-0.572,0.022) + vec4(1.,0.0425,1.04,-0.04);
  float a = min(r.x*r.x, exp2(-9.28*NoV))*r.x + r.y; vec2 ab = vec2(-1.04, 1.04)*a + r.zw;
  return F0*ab.x + ab.y;
}
vec3 directLight(Surface s, vec3 V, vec3 L, vec3 E){
  float NoL = dot(s.normal, L); vec3 diff = s.albedo*(1.0 - s.metalness)/PI; vec3 c = vec3(0.0);
  if (NoL > 0.0) {
    vec3 H = normalize(V + L); vec3 F0 = mix(vec3(0.04*s.specular), s.albedo, s.metalness); float a = max(s.roughness*s.roughness, 0.002);
    c = (diff + min(D_GGX(sat(dot(s.normal, H)), a)*V_Smith(max(abs(dot(s.normal, V)), 1e-3), NoL, a), 60.0)*F_Schlick(F0, sat(dot(V, H))))*NoL;
  }
  if (s.sss > 0.0) { float back = sat(-NoL)*0.6 + 0.25*pow(sat(dot(-V, L)), 4.0); c += diff*s.sss*back*vec3(1.15, 1.25, 0.6); }
  return c*E;
}
#if defined(CABIN) && !defined(SKIN_OUTSIDE)
/* Lightning reaches the cabin only through the glass: follow the ray to the cab wall and see whether it leaves above the sill. */
vec3 flashInCab(vec3 P, vec3 N){
  if (uFlashI.x + uFlashI.y + uFlashI.z + uFlashI.w <= 0.0) return vec3(0.0);
  vec3 q = P - uCarPos, rt = vec3(-uCarFwd.z, 0.0, uCarFwd.x); vec3 p = vec3(dot(q, rt), q.y, dot(q, uCarFwd)); p.y += p.z*${RAKE};   /* the body leans forward */
  float inside = step(abs(p.x), 0.89)*step(p.y, ${f2(ROOF.y)})*step(${f2(-CAB.backZ)}, p.z)*step(p.z, 1.12);
  float e = 0.0;
  for (int i = 0; i < 4; i++) {
    float I = i==0?uFlashI.x:i==1?uFlashI.y:i==2?uFlashI.z:uFlashI.w; if (I <= 0.0) continue;
    vec3 d = uFlashPos[i] - P; float r2 = dot(d, d); d *= inversesqrt(r2); vec2 h = vec2(dot(d, rt), dot(d, uCarFwd));
    float t = min((h.x > 0.0 ? 0.87 - p.x : -0.87 - p.x)/(abs(h.x) < 1e-3 ? 1e-3 : h.x), (h.y > 0.0 ? 0.88 - p.z : ${f2(-CAB.backZ)} - p.z)/(abs(h.y) < 1e-3 ? 1e-3 : h.y));
    float y = p.y + d.y*max(t, 0.0); float open = smoothstep(1.17, 1.29, y)*(1.0 - smoothstep(1.62, 1.74, y));
    e += I*(0.02 + 0.75*open*max(dot(N, d), 0.0))/(1.0 + r2/6.0e6);
  }
  return mix(flashIrradiance(P, N), flashSeen(e), inside);
}
#else
#define flashInCab flashIrradiance
#endif
#ifndef CUSTOM_AMBIENT
/* diffuse ambient / PI and mirror radiance; replaceable per material through createWorldMaterial({ambient}) */
vec3 ambientDiffuse(vec3 P, vec3 N){ return ambient(N); }
vec3 ambientSpecular(vec3 P, vec3 R, float rough){ R.y = max(R.y, 0.0); return domeRadiance(normalize(R), 0.5 + rough*7.5); }
#endif
vec3 gBeam0 = vec3(0.0), gBeam1 = vec3(0.0), gLamp0 = vec3(0.0), gLamp1 = vec3(0.0);   /* our headlights at this point: irradiance, direction to the lamp. Left by shadeSurface for afterLight hooks */
/* Everything that lights a surface. V points to the camera. Returns radiance, no fog. */
vec3 shadeSurface(Surface s, vec3 P, vec3 V){
  vec3 c = vec3(0.0);
  if (s.sss > 0.0 || dot(s.normal, uKeyDir) > 0.0) { float sh = cloudShadow(P); if (sh > 0.0) c = directLight(s, V, uKeyDir, uKeyColor*(sh*shadowMaps(P, s.normal))); }
  vec3 F0 = mix(vec3(0.04*s.specular), s.albedo, s.metalness); float NoV = max(abs(dot(s.normal, V)), 1e-3);
  vec3 diff = s.albedo*(1.0 - s.metalness);
  c += diff*ambientDiffuse(P, s.normal)*s.ao;
  if (s.sss > 0.0) c += diff*ambientDiffuse(P, -s.normal)*s.ao*s.sss*0.5;
  vec3 R = reflect(-V, s.normal);
  float so = sat(pow(NoV + s.ao, exp2(-16.0*s.roughness - 1.0)) - 1.0 + s.ao);
  vec3 eb = envBRDF(F0, s.roughness, NoV);
  c += ambientSpecular(P, R, s.roughness)*eb*so;
  vec3 fl = flashInCab(P, s.normal); c += (diff/PI + eb*0.25)*fl*s.ao;
#ifndef CABIN                                /* the lamps are at the very front of the truck and shine away from all of it */
  if (uHeadlight > 0.001) {
    gBeam0 = headlightAt(P, 0, gLamp0); if (gBeam0.x > 1e-5) c += directLight(s, V, gLamp0, gBeam0);
    gBeam1 = headlightAt(P, 1, gLamp1); if (gBeam1.x > 1e-5) c += directLight(s, V, gLamp1, gBeam1);
  }
#endif
  return c + s.emissive;
}
`;

/** Everything a world shader needs, in order. */
export const WORLD_LIB = UNIFORMS_GLSL + WORLD_GLSL + COMMON_GLSL + SHADOW_GLSL + LIGHTING_GLSL;
/** For fullscreen passes that don't light surfaces (sky, clouds, post). */
export const SKY_LIB = UNIFORMS_GLSL + WORLD_GLSL + COMMON_GLSL;
