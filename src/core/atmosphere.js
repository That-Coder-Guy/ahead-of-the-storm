// Physically based clear-sky atmosphere (after Hillaire 2020): transmittance + multiple-scattering LUTs,
// and a per-frame sky-view LUT lit by both the sun and the moon. Also decides the key light.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { Pass, makeRT } from './pass.js';
import { sunDirection, moonDirection } from './astro.js';

export const SUN_E0 = 20;       // top-of-atmosphere solar irradiance in scene units
export const MOON_E0 = 0.024;   // full-ish moon, lifted ~400x above reality so nights are playable

const Rg = 6360, Rt = 6460;     // km
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], MIE_S = 7.5e-3, MIE_E = 8.6e-3, OZO = [0.65e-3, 1.881e-3, 0.085e-3];

export const ATMOS_GLSL = /* glsl */`
const float RG = 6360.0, RT = 6460.0;
const vec3 RAY = vec3(${RAY.join(',')}); const float MIE_S = ${MIE_S}, MIE_E = ${MIE_E}; const vec3 OZO = vec3(${OZO.join(',')});
uniform sampler2D tTrans, tMulti;
void medium(float h, out vec3 ray, out float mie, out vec3 ext){
  float r = exp(-h/8.0), m = exp(-h/1.2), o = max(0.0, 1.0 - abs(h - 25.0)/15.0);
  ray = RAY*r; mie = MIE_S*m; ext = ray + MIE_E*m + OZO*o;
}
float raySphere(vec3 o, vec3 d, float R){ float b = dot(o, d), c = dot(o, o) - R*R, q = b*b - c; if (q < 0.0) return -1.0; q = sqrt(q); float n = -b - q, f = -b + q; return n > 0.0 ? n : (f > 0.0 ? f : -1.0); }
vec2 transUV(float r, float mu){
  float H = sqrt(RT*RT - RG*RG), rho = sqrt(max(r*r - RG*RG, 0.0));
  float d = max(0.0, -r*mu + sqrt(max(r*r*(mu*mu - 1.0) + RT*RT, 0.0)));
  float a = RT - r, b = rho + H; return vec2((d - a)/(b - a), rho/H);
}
vec3 transmittance(float r, float mu){ return textureLod(tTrans, transUV(r, mu), 0.0).rgb; }
vec3 multiScat(float r, float mu){ return textureLod(tMulti, vec2(mu*0.5 + 0.5, (r - RG)/(RT - RG)), 0.0).rgb; }
float phaseR(float c){ return 3.0/(16.0*PI)*(1.0 + c*c); }
float phaseM(float c){ const float g = 0.78; float k = 3.0/(8.0*PI)*(1.0 - g*g)/(2.0 + g*g); return k*(1.0 + c*c)/pow(1.0 + g*g - 2.0*g*c, 1.5); }
/* sunlight colour (transmittance) at height h km above ground for light direction L */
vec3 lightAt(float h, vec3 L){ float r = RG + h; float mu = L.y; float hz = -sqrt(max(1.0 - (RG/r)*(RG/r), 0.0)); return transmittance(r, mu)*smoothstep(hz - 0.009, hz + 0.009, mu); }
`;

const transFrag = /* glsl */`
void main(){
  float H = sqrt(RT*RT - RG*RG), rho = H*vUv.y, r = sqrt(rho*rho + RG*RG);
  float a = RT - r, b = rho + H, d = a + vUv.x*(b - a);
  float mu = d <= 0.0 ? 1.0 : clamp((H*H - rho*rho - d*d)/(2.0*r*d), -1.0, 1.0);
  vec3 o = vec3(0., r, 0.), dir = vec3(sqrt(1.0 - mu*mu), mu, 0.); vec3 od = vec3(0.0); float dt = d/48.0;
  for (int i = 0; i < 48; i++) { vec3 p = o + dir*(float(i) + 0.5)*dt; vec3 ra, e; float m; medium(length(p) - RG, ra, m, e); od += e*dt; }
  gl_FragColor = vec4(exp(-od), 1.0);
}`;
const multiFrag = /* glsl */`
void main(){
  float mu = vUv.x*2.0 - 1.0, r = RG + 0.01 + vUv.y*(RT - RG - 0.02); vec3 L = vec3(sqrt(1.0 - mu*mu), mu, 0.0), o = vec3(0., r, 0.);
  vec3 lum2 = vec3(0.0), fms = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    float k = float(i) + 0.5; float ph = acos(1.0 - 2.0*k/64.0), th = k*2.399963; vec3 d = vec3(sin(ph)*cos(th), cos(ph), sin(ph)*sin(th));
    float tg = raySphere(o, d, RG), tt = raySphere(o, d, RT); float tm = tg > 0.0 ? tg : tt; float dt = tm/20.0; vec3 T = vec3(1.0);
    for (int j = 0; j < 20; j++) {
      vec3 p = o + d*(float(j) + 0.5)*dt; float pr = length(p); vec3 ra, e; float m; medium(pr - RG, ra, m, e);
      vec3 st = exp(-e*dt), s = ra + m; float pm = dot(p, L)/pr; float sh = raySphere(p, L, RG) > 0.0 ? 0.0 : 1.0;
      vec3 in1 = s*transmittance(pr, pm)*sh/(4.0*PI);
      lum2 += T*(in1 - in1*st)/e; fms += T*(s - s*st)/e; T *= st;
    }
    if (tg > 0.0) { vec3 n = normalize(o + d*tg); float nl = max(dot(n, L), 0.0); lum2 += T*transmittance(RG, dot(n, L))*nl*0.2/PI; }
  }
  lum2 /= 64.0; fms /= 64.0; gl_FragColor = vec4(lum2/(1.0 - fms), 1.0);
}`;
const viewFrag = /* glsl */`
uniform vec2 uE;
void main(){
  vec3 d = uvToDir(vUv); vec3 o = vec3(0.0, RG + 0.45, 0.0);
  float tg = raySphere(o, d, RG), tt = raySphere(o, d, RT); float tm = tg > 0.0 ? tg : tt;
  float cs = dot(d, uSunDir), cm = dot(d, uMoonDir); vec2 pr = vec2(phaseR(cs), phaseR(cm)), pm = vec2(phaseM(cs), phaseM(cm));
  vec3 T = vec3(1.0), Lo = vec3(0.0); float prev = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = (float(i) + 1.0)/32.0; float t = tm*f*f; float dt = t - prev; vec3 p = o + d*(prev + dt*0.4); prev = t;
    float r = length(p); vec3 ra, e; float m; medium(r - RG, ra, m, e); vec3 st = exp(-e*dt); vec3 up = p/r; vec3 src = vec3(0.0);
    float mu = dot(up, uSunDir); float sh = raySphere(p, uSunDir, RG) > 0.0 ? 0.0 : 1.0;
    src += uE.x*(transmittance(r, mu)*sh*(ra*pr.x + m*pm.x) + multiScat(r, mu)*(ra + m));
    if (uE.y > 0.0) { mu = dot(up, uMoonDir); sh = raySphere(p, uMoonDir, RG) > 0.0 ? 0.0 : 1.0;
      src += uE.y*(transmittance(r, mu)*sh*(ra*pr.y + m*pm.y) + multiScat(r, mu)*(ra + m)); }
    Lo += T*(src - src*st)/e; T *= st;
  }
  /* airglow and unresolved starlight so moonless nights are not pure black */
  Lo += vec3(0.00028, 0.00034, 0.00050)*(0.6 + 0.8*exp(-abs(d.y)*6.0));
  gl_FragColor = vec4(Lo, 1.0);
}`;

/** Transmittance from the ground toward elevation sine mu, on the CPU. */
export function groundTransmittance(mu) {
  const o = [0, Rg + 0.45], d = [Math.sqrt(1 - mu * mu), mu];
  const b = o[1] * d[1], q = b * b - (o[1] * o[1] - Rt * Rt), tm = -b + Math.sqrt(q);
  const od = [0, 0, 0]; const n = 40; let prev = 0;
  for (let i = 0; i < n; i++) {
    const f = (i + 1) / n, t = tm * f * f, dt = t - prev, m = prev + dt / 2; prev = t;
    const h = Math.max(0, Math.hypot(d[0] * m, o[1] + d[1] * m) - Rg);
    const r = Math.exp(-h / 8), mi = Math.exp(-h / 1.2), oz = Math.max(0, 1 - Math.abs(h - 25) / 15);
    for (let c = 0; c < 3; c++) od[c] += (RAY[c] * r + MIE_E * mi + OZO[c] * oz) * dt;
  }
  return od.map(x => Math.exp(-x));
}

export function createAtmosphere(ctx) {
  const lin = { type: THREE.HalfFloatType, min: THREE.LinearFilter, mag: THREE.LinearFilter };
  const trans = makeRT(256, 64, lin), multi = makeRT(32, 32, lin);
  const view = makeRT(320, 200, { ...lin, wrapS: THREE.RepeatWrapping });
  const lut = { tTrans: { value: trans.texture }, tMulti: { value: multi.texture } };
  const head = SKY_LIB + ATMOS_GLSL;
  const uE = { value: new THREE.Vector2(SUN_E0, 0) };
  const transPass = new Pass(head + transFrag, { tTrans: { value: null }, tMulti: { value: null }, ...U }), multiPass = new Pass(head + multiFrag, { ...U, tTrans: lut.tTrans, tMulti: { value: null } });
  Pass.later.push(() => { transPass.render(ctx.renderer, trans); multiPass.render(ctx.renderer, multi); at[0] = 9; }); // whatever was drawn from the empty tables is void
  const viewPass = new Pass(head + viewFrag, { ...U, ...lut, uE }, { name: 'atmosphere' });
  U.tSkyView.value = view.texture;

  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // what the eye is used to in front of a storm: ln(average luminance) of the view against the sine of the sun's elevation, without the moon (measured)
  const DARK = [[-0.16, -7.8], [-0.088, -7.3], [-0.04, -5.7], [0.01, -3.7], [0.06, -2.6], [0.2, -1.5], [1, -0.5]];
  const at = [9, 9, 9, 0];              // what the sky-view LUT was last drawn for
  return {
    lut, uE,
    /** recompute sun, moon, key light and the sky-view LUT */
    update() {
      const t = ctx.state.time, s = sunDirection(t), m = moonDirection(t);
      U.uSunDir.value.set(...s); U.uMoonDir.value.set(...m);
      const night = 1 - ss(-0.19, -0.03, s[1]); U.uNight.value = night;
      // the moon only matters once the sun is well down
      const moonE = MOON_E0 * (1 - ss(-0.16, -0.08, s[1])) * ss(-0.05, 0.08, m[1]);
      uE.value.set(SUN_E0, moonE);
      { let i = 1; while (i < DARK.length - 1 && s[1] > DARK[i][0]) i++; const [a, b] = [DARK[i - 1], DARK[i]], sun = a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (s[1] - a[0]) / (b[0] - a[0])));
        const S = Math.min(1, Math.exp(0.8 * (Math.log(Math.exp(sun) + 0.052 * moonE * Math.min(1, Math.max(0, m[1]) / 0.3)) + 2))); U.uFlashEye.value.set(S ** 0.6, 0.12 * (1 / S - 1), S ** 0.55, 0.25 * (1 / S - 1)); }
      const sunVis = ss(-0.012, 0.012, s[1]);
      if (s[1] > -0.02) {
        const T = groundTransmittance(Math.max(s[1], 0)); U.uKeyDir.value.set(s[0], Math.max(s[1], 0.004), s[2]).normalize();
        U.uKeyColor.value.set(T[0], T[1], T[2]).multiplyScalar(SUN_E0 * sunVis);
      } else {
        const T = groundTransmittance(Math.max(m[1], 0)); U.uKeyDir.value.set(m[0], Math.max(m[1], 0.02), m[2]).normalize();
        U.uKeyColor.value.set(T[0], T[1], T[2]).multiplyScalar(moonE);
      }
      // the picture depends on nothing but the two directions and the moon's strength. 2.5e-5 rad is a step of a thousandth in brightness at dusk, where it changes fastest
      if (Math.abs(s[0] - at[0]) + Math.abs(s[1] - at[1]) + Math.abs(s[2] - at[2]) > 2.5e-5 || Math.abs(moonE - at[3]) > MOON_E0 * 5e-4) { at[0] = s[0]; at[1] = s[1]; at[2] = s[2]; at[3] = moonE; viewPass.render(ctx.renderer, view); }
    },
  };
}
