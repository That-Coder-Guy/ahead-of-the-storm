// What fills every pixel no geometry covers: clear sky, cirrus, Milky Way, moon, sun and rainbow behind the marched clouds.
// The same clear sky feeds the environment dome.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { ATMOS_GLSL } from '../core/atmosphere.js';
import { Pass } from '../core/pass.js';
import { CLOUD_LIGHT_GLSL } from './march.js';

const CLEAR_GLSL = /* glsl */`
uniform mat3 uCelestial;
/* thin ice cloud on a plane at 9.6 km. rgb premultiplied, a opacity */
vec4 cirrus(vec3 d){
  if (d.y < 0.02) return vec4(0.0);
  vec2 p = uCamPos.xz + d.xz*(9600.0/(d.y + 0.012)); vec2 q = vec2(p.x + uOrigin.x + uStorm.y*3.0, uStorm.x - p.y);
  vec2 w = vec2(textureLod(tNoise, q/71000.0, 5.0).r, textureLod(tNoise, q/71000.0 + 0.4, 5.0).r) - 0.5;
  float lod = clamp(log2(0.0012/(d.y*d.y)*9.6/0.12) - 1.0, 0.0, 6.0);
  vec2 f = mat2(0.94, 0.34, -0.34, 0.94)*q + w*9000.0;
  float a = textureLod(tNoise, vec2(f.x/11000.0, f.y/64000.0), lod).r, b = textureLod(tNoise, vec2(f.x/3700.0, f.y/31000.0) + 0.3, lod).r;
  float c = smoothstep(0.50, 0.78, textureLod(tNoise, q/137000.0 + 0.13, 0.0).r + (a - 0.5)*0.35)*smoothstep(0.30, 0.85, a*0.6 + b*0.4);
  float al = c*0.22*smoothstep(0.02, 0.13, d.y);
  float mu = dot(d, uCloudKey); vec3 E = uCloudE*lightAt(9.6, uCloudKey);
  return vec4((E*(hg(mu, 0.75)*0.55 + hg(mu, -0.1)*0.6)*0.9 + skyView(vec3(0.0, 1.0, 0.0))*0.4)*al, al);
}
vec3 clearSky(vec3 d){ vec3 c = skyView(d); vec4 k = cirrus(d); return c*(1.0 - k.a) + k.rgb; }
`;

const FRAG = SKY_LIB + ATMOS_GLSL + CLOUD_LIGHT_GLSL + CLEAR_GLSL + /* glsl */`
varying vec3 vDir;
uniform sampler2D tClouds, tFlashes, tAuxLow; uniform float uMoonE;
/* limb-darkened solar disc, 0.53 degrees across */
vec3 sunDisc(vec3 d){
  float s = length(cross(d, uSunDir)); if (dot(d, uSunDir) < 0.0 || s > 0.0049) return vec3(0.0);
  float m = sqrt(max(1.0 - s*s/(0.00468*0.00468), 0.0)); vec3 limb = 1.0 - vec3(0.45, 0.55, 0.68)*(1.0 - m);
  return limb*smoothstep(0.00475, 0.0045, s)*2600.0*lightAt(0.45, uSunDir);
}
vec4 moonDisc(vec3 d){
  const float R = 0.0056; vec3 M = uMoonDir; if (dot(d, M) < 0.99) return vec4(0.0);
  vec3 r = normalize(cross(vec3(0.38, 0.93, 0.0), M)), u = cross(M, r); vec2 p = vec2(dot(d, r), dot(d, u))/R; float q = dot(p, p); if (q > 1.08) return vec4(0.0);
  vec3 n = r*p.x + u*p.y - M*sqrt(max(1.0 - q, 0.0));
  float day = smoothstep(-0.02, 0.25, dot(n, uSunDir));
  float mar = textureLod(tNoise, p*0.13 + 0.21, 1.0).r*0.75 + textureLod(tNoise, p*0.33 + 0.62, 1.0).r*0.25;
  float ray = textureLod(tNoise, p*0.9 + 0.1, 0.0).r - 0.5;
  float alb = mix(0.36, 1.0, smoothstep(0.42, 0.56, mar + 0.10*p.x + 0.03)) + ray*0.22;
  return vec4(vec3(1.0, 0.96, 0.88)*(day*alb + 0.003)*lightAt(0.45, M), smoothstep(1.06, 0.96, q));
}
vec3 milkyWay(vec3 d){
  vec3 c = d*uCelestial;                                  /* transpose: horizon frame to equatorial */
  const vec3 pole = vec3(-0.8676, -0.1981, 0.4560), centre = vec3(-0.0548, -0.8734, -0.4838);
  float b = dot(c, pole), toC = dot(normalize(c - pole*b), centre); vec3 e = cross(pole, centre); float l = atan(dot(c, e), dot(c, centre));
  float n = textureLod(tNoise, vec2(l*0.40, b*1.1), 1.0).r, m = textureLod(tNoise, vec2(l*1.3 + 0.3, b*2.7), 0.0).r;
  float width = mix(0.11, 0.22, smoothstep(0.0, 1.0, toC)); float band = exp(-b*b/(width*width))*mix(0.35, 1.0, smoothstep(-0.4, 1.0, toC));
  float rift = 1.0 - 0.75*exp(-pow((b - 0.02 - (n - 0.5)*0.16)/0.045, 2.0))*smoothstep(-0.1, 0.6, toC);
  return vec3(0.92, 0.95, 1.05)*band*rift*mix(0.45, 1.5, n*0.6 + m*0.4)*0.0011;
}
/* one rainbow order; x = angle from the antisolar point in degrees */
vec3 bow(float x, float red, float violet){
  float k = (x - violet)/(red - violet);                  /* 0 violet … 1 red, smeared by the sun's width */
  vec3 c = vec3(exp(-pow((k - 0.98)/0.26, 2.0)) + 0.22*exp(-pow((k - 0.0)/0.20, 2.0)), exp(-pow((k - 0.60)/0.25, 2.0)), exp(-pow((k - 0.17)/0.25, 2.0)));
  return c;
}
void main(){
  vec3 d = normalize(vDir); vec3 up = vec3(d.x, max(d.y, 0.0015), d.z); vec3 c; float T; float rainLit = 0.0;
  if (uMirror > 0.5) { vec4 e = textureLod(tDome, dirToUV(normalize(up)), 0.0); T = e.a; vec3 fl = flashIrradiance(uCamPos, d); c = e.rgb + fl/(1.0 + 4.0*uNight*fl.b)*0.07*(1.0 - T); }   /* the dome leaves lightning out */
  else {
    vec2 uv = gl_FragCoord.xy/uRes; vec4 cl = textureLod(tClouds, uv, 0.0); T = cl.a;
    c = cl.rgb;
    if (T > 0.0) { vec3 back = clearSky(normalize(up)); if (uNight > 0.01) back += milkyWay(d)*uNight*smoothstep(0.02, 0.35, d.y); c += back*T; }     /* thick cloud ends at exactly 0 */
    /* a dark-adapted eye saturates: roll the glow off at night, so the lit cloud keeps its shape instead of burning out */
    float fl = dot(textureLod(tFlashes, uv, 0.0), uFlashI); c += fl*(1.0 - 0.45*uNight)/(1.0 + 26.0*uNight*fl)*vec3(0.74, 0.84, 1.0);
    rainLit = textureLod(tAuxLow, uv, 0.0).g;
  }
  if (d.y > -0.004) {
    c += sunDisc(d)*T*T;
    vec4 m = moonDisc(d); if (m.a > 0.0) c += m.rgb*m.a*T*T*mix(0.5, 0.24, uNight);
  }
  if (rainLit > 0.004 && uSunDir.y > 0.0 && uSunDir.y < 0.70) {
    float x = degrees(acos(clamp(-dot(d, uSunDir), -1.0, 1.0)));
    vec3 b = bow(x, 42.2, 40.5) + 0.32*bow(x, 50.4, 53.4) + 0.10*smoothstep(41.0, 38.0, x);
    c += b*uKeyColor*rainLit*0.020;
  }
  gl_FragColor = vec4(min(c, 4000.0), 1.0);
}`;

const DOME = SKY_LIB + ATMOS_GLSL + CLOUD_LIGHT_GLSL + CLEAR_GLSL + /* glsl */`
uniform sampler2D tDomeClouds;
void main(){
  vec3 d = uvToDir(vUv); vec3 h = normalize(vec3(d.x, max(d.y, 0.003), d.z));
  vec4 k = textureLod(tDomeClouds, vec2(vUv.x, max(dirToUV(h).y*2.0 - 1.0, 0.5/256.0)), 0.0);
  vec3 c = clearSky(h)*k.a + k.rgb;
  if (d.y < 0.0) {
    vec3 E = ambient(vec3(0.0, 1.0, 0.0)) + uKeyColor*max(uKeyDir.y, 0.0)*cloudShadow(vec3(uCamPos.x, 0.0, uCamPos.z))/PI;
    c = mix(c, E*vec3(0.10, 0.12, 0.05), smoothstep(0.0, -0.12, d.y)); k.a = 0.0;
  }
  gl_FragColor = vec4(min(c, 200.0), k.a);
}`;

export function createBackground(ctx, shared) {
  const own = { tClouds: { value: null }, tFlashes: { value: null }, tAuxLow: { value: null }, tDomeClouds: { value: null }, uCelestial: { value: new THREE.Matrix3() } };
  const uniforms = { ...U, ...ctx.atmosphere.lut, ...shared, ...own };
  const material = new THREE.ShaderMaterial({
    name: 'sky-background', uniforms, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vec4 v = inverse(projectionMatrix)*vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix))*(v.xyz/v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: FRAG,
  });
  const dome = new Pass(DOME, { ...uniforms, tDome: { value: null } }); dome.material.name = 'sky-dome';
  return { material, dome, own };
}
