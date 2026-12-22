// The view march. One program serves both the screen (low resolution, jittered every frame, accumulated in temporal.js)
// and the tiles of the environment dome.
// Outputs  0: rgb in-scattered radiance (premultiplied), a: transmittance
//          1: r mean cloud distance in km, g sunlit rain along the ray (for the rainbow)
//          2: response to a unit flash on each of the four lightning channels, so the flicker itself is never smeared in time
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { ATMOS_GLSL } from '../core/atmosphere.js';
import { Pass } from '../core/pass.js';
import { DENSITY_GLSL } from './density.js';
import { IDLE_GLSL, CELL } from './lead.js';

/** Direction and strength of the light that reaches cloud height: the sun until even the highest tops have lost it. */
export const CLOUD_LIGHT_GLSL = /* glsl */`
uniform vec3 uCloudKey; uniform float uCloudE;     /* direction to sun or moon, irradiance above the atmosphere */
uniform float uAirLit;                             /* how far the air near the ground is lit by it, rather than by a glow beyond the horizon */
float hg(float c, float g){ float g2 = g*g; return (1.0 - g2)/(4.0*PI*pow(max(1.0 + g2 - 2.0*g*c, 1e-4), 1.5)); }
vec3 skyView(vec3 d){ return textureLod(tSkyView, dirToUV(d), 0.0).rgb; }
`;

/* light that is the same for every ray. Worked out per vertex: the march is short of registers, and these take none */
const VERT = SKY_LIB + ATMOS_GLSL + CLOUD_LIGHT_GLSL + /* glsl */`
out vec2 vUv; flat out vec3 vTop, vGround, vDeep, vShade;
void main(){
  vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0);
  vec3 top = skyView(vec3(0.0, 1.0, 0.0))*0.5 + (skyView(normalize(vec3(0.0, 0.5, 1.0))) + skyView(normalize(vec3(0.0, 0.5, -1.0))))*0.25; vTop = mix(top, vec3(lum(top)), 0.30);
  vGround = domeRadiance(vec3(0.0, -1.0, 0.0), 5.0);
  /* the little daylight that soaks through ten kilometres of storm, slightly green */
  vDeep = (uCloudE*lightAt(9.0, uCloudKey)*max(uCloudKey.y, 0.0)/PI + vTop)*0.021*vec3(0.89, 1.03, 0.99) + vec3(0.00020, 0.00025, 0.00030);
  vec3 shade = ambient(vec3(0.0, 1.0, 0.0)); vShade = mix(shade, vec3(lum(shade)), 0.45)*0.75;
}`;
const FRAG = SKY_LIB + ATMOS_GLSL + DENSITY_GLSL + CLOUD_LIGHT_GLSL + IDLE_GLSL + /* glsl */`
flat in vec3 vTop, vGround, vDeep, vShade;
layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oAux; layout(location = 2) out vec4 oFlash;
uniform float uLow, uDomePass, uPix, uFrame; uniform float uSteps; uniform bool uFlashOn; uniform vec2 uRayRes, uJit; uniform vec3 uRight, uUp, uFwd;

const float SERVE = 0.06;                         /* how much opacity may gather before the light is looked for again */
const float HAZE_H = 1500.0;                       /* scale height of the haze */
vec3 aerial(float t, float y){ float k = max(y, 1.0)/HAZE_H; return exp(-uHaze*vec3(0.50, 0.47, 0.43)*t*(1.0 - exp(-k))/k); }

/* optical depth toward the light: five steps, each 2.75 times as long as the one before. Short ones carve the lumps, long ones are
   for the bulk of the storm and go first, because deep inside they alone settle the matter.
   up: distance to the surface from a point ho metres above */
float lightTau(vec3 q, vec3 L, float lod, float jit, float anv, float ho, bool lit, out float up){
  float tau = 0.0, dd; bool below = q.y < ANVIL_Y - 0.5*anv - 120.0; up = 0.0;
  for (int i = 0; i < 6; i++) {
    int j = i == 1 ? 3 : i == 2 ? 2 : i == 3 ? 4 : 5 - i; bool probe = i == 0;
    float seg = 70.0*exp2(1.4594316*float(j)), at = (seg - 70.0)/1.75;
    vec3 p = probe ? q + vec3(0.0, ho, 0.0) : q + L*(at + seg*(j < 2 ? 0.6 : 0.35 + 0.5*jit));   /* long steps are jittered, or their ends show as contours */
    if (probe || (p.y < 15500.0 && p.y > 0.0)) {
      float sig = cloudSigma(p, probe ? lod + 1.0 : max(lod, float(j) + 5.0), probe || j < 1 ? 2 : j < 4 ? 1 : 0, dd);
      if (probe) { up = dd; if (!lit) return 0.0; gSkipAnvil = below ? 1.0 : 0.0; continue; }
      tau += sig*seg;
      if (j == 2 && tau > 58.0) { tau += 7.5; break; }     /* solid cloud for more than a kilometre, so the short steps are in it too */
      if (tau > 90.0) break;
    }
  }
  gSkipAnvil = 0.0; if (tau > 90.0) return tau;
  /* the anvil is thin compared with the last steps, which would hit or miss it at random: they leave it out and it is added (and any tower poking through) where the light crosses it */
  if (below) {
    float k = (ANVIL_Y - q.y)/max(L.y, 0.02);
    if (k < 90000.0) {
      /* light diffuses through a kilometre or two of ice: its shadow has a wide soft edge and is never black */
      for (int j = 0; j < 3; j++) {
        float a = (float(j) + jit)*2.0944; vec4 m = stormMap(q.xz + L.xz*k + vec2(cos(a), sin(a))*1300.0); float ta = 2.0*max(m.z, 0.0)*anvilSigma(m.z)/max(L.y, 0.25);
        tau += (max(m.x - q.y - 2500.0, 0.0)*0.016 + 15.0*(1.0 - exp(-ta/15.0)))*uStorm.z*0.333;
      }
    }
  }
  return tau;
}

/* daylight reaching under the storm from its open front and rear edges */
float daylight(float s, float x, float front, float reach){ return max(max(exp(-max(s - front, 0.0)/reach), exp(-max(23500.0 - s, 0.0)/(reach*1.6))), exp(-max(x - SOUTH_X, 0.0)/(reach*1.2))); }

/* the ray so far */
vec3 C = vec3(0.0); float T = 1.0, wT = 0.0, wS = 0.0, bow = 0.0;
vec3 side, rainNear, hazeC, ph;
/* dt metres of cloud with light S coming out of it, and of rain */
void add(vec3 q, float t, float dt, float sig, vec3 S, float rain, float strand, float base, float lump, float cover){
  float sr = rain*PRECIP_EXT, st = sig + sr, a = 1.0 - exp(-st*dt), w = T*a; vec3 Ta = aerial(t, q.y); S *= sig;
  if (sr > 0.0) {
    /* rain near us is the colour the ground fog has; far rain is lit by its own surroundings */
    vec3 c = mix((vDeep*0.95 + side*0.070*daylight(q.z, q.x, 200.0, 2300.0) + vGround*0.03)*vec3(0.80, 1.0, 1.05), rainNear*0.85, 1.0 - smoothstep(700.0, 3600.0, t))*strand;
    /* sun shining into it from behind us or beside it */
    float sunny = cloudShadow(vec3(q.x - uOrigin.x, q.y, uStorm.x - q.z));
    S += (mix(c, vec3(lum(c)), 0.4) + uKeyColor*sunny*(0.045 + 0.35*ph.y))*sr;
    bow += T*(1.0 - exp(-sr*dt))*sunny;
  }
  S /= st;
  /* blue air in front of the dark underside would read as open sky: slate grey there, as the eye sees it */
  vec3 hazeU = mix(hazeC, vec3(lum(hazeC)), 0.70)*vec3(0.52, 0.56, 0.585);
  C += w*(S*Ta + mix(hazeC, hazeU*(sig > 0.0 ? 1.0 : 0.78), mix(0.55, 1.0, 1.0 - smoothstep(200.0, 3500.0, base))*smoothstep(500.0, 3000.0, cover + rain*3000.0))*(1.0 - Ta));
  if (uFlashOn) { /* lightning inside the cloud: diffusion falls off fast, crevices let more out than crowns */
    vec4 fxA = vec4(uFlashPos[0].x, uFlashPos[1].x, uFlashPos[2].x, uFlashPos[3].x) + uOrigin.x, fyA = vec4(uFlashPos[0].y, uFlashPos[1].y, uFlashPos[2].y, uFlashPos[3].y),
      fzA = uStorm.x - vec4(uFlashPos[0].z, uFlashPos[1].z, uFlashPos[2].z, uFlashPos[3].z);
    vec4 r2 = (fxA - q.x)*(fxA - q.x) + (fyA - q.y)*(fyA - q.y)*1.3 + (fzA - q.z)*(fzA - q.z);
    vec4 fc = exp(-sqrt(r2)/2600.0)/(1.0 + r2/1.6e6)*mix(1.6, 0.7, lump)*2.6 + 0.004/(1.0 + r2/6.0e7);
    vec4 fr = 0.24/(1.0 + r2/6.0e6);
    oFlash += w*lum(Ta)*(fc*sig + fr*sr)/st;
  }
  wT += w*t; wS += w; T *= 1.0 - a;
}

void main(){
  vec3 d; vec3 lead = vec3(0.0, 0.0, 1.0e6);
  if (uDomePass > 0.5) d = uvToDir(vec2(vUv.x, 0.5 + 0.5*vUv.y));
  else {
    if (idle(ivec2(gl_FragCoord.xy), uRayRes)) { /* what comes in from beyond the edge of the last frame has no past to live on */
      if (seen(uFwd + (vUv.x*2.0 - 1.0)*uRight + (vUv.y*2.0 - 1.0)*uUp, uRayRes, uSwing ? 4.0 : 2.5)) discard;
    }
    lead = texelFetch(tLead, ivec2(gl_FragCoord.xy)/${CELL}, 0).rgb*vec3(1000.0, 1.0, 1000.0); vec2 ndc = (gl_FragCoord.xy + uJit)/uRayRes*2.0 - 1.0; d = normalize(uFwd + ndc.x*uRight + ndc.y*uUp); }
  oCol = vec4(0.0, 0.0, 0.0, 1.0); oAux = vec4(200.0, 0.0, 0.0, 0.0); oFlash = vec4(0.0);
  if (d.y < uLow) return;                           /* always behind the ground */
  d.y = max(d.y, 0.0015); d = normalize(d);

  vec3 ro = vec3(uCamPos.x + uOrigin.x, uCamPos.y, uStorm.x - uCamPos.z), rd = vec3(d.x, d.y, -d.z);
  vec3 L = vec3(uCloudKey.x, uCloudKey.y, -uCloudKey.z); float mu = dot(rd, L);
  /* dual-lobe phase for three orders of scattering, each flatter and less attenuated than the last */
  ph = vec3(mix(hg(mu, 0.80), hg(mu, -0.20), 0.42), mix(hg(mu, 0.45), hg(mu, -0.12), 0.45), mix(hg(mu, 0.2), hg(mu, -0.05), 0.5));
  vec3 sky = skyView(d);
  /* faces we can see look back at us, so they are lit by the part of the sky behind the camera */
  side = domeRadiance(normalize(vec3(-d.x, 0.30, -d.z)), 5.5); side = mix(side, vec3(lum(side)), 0.72);
  rainNear = max(precipColor(d), vDeep*1.25);       /* rain scatters what little there is; without this the feedback through the dome dies out */

  /* haze under the storm is not sunlit */
  float jit = ign(gl_FragCoord.xy + 5.588238*mod(uFrame, 64.0));
  float lit = 0.0; for (int i = 0; i < 6; i++) { vec3 P = uCamPos + d*(2700.0*(float(i) + jit) + 200.0); P.y = min(P.y, 2500.0); lit += cloudShadow(P)*0.5; }
  vec3 shade = min(vShade, sky);
  /* a twilight sky glows far beyond the storm, not in the air in front of it: only haze that sees the sun takes its colour */
  hazeC = mix(shade, mix(sky, vec3(lum(sky)), 0.5), lit/3.0*uAirLit);

  float tEnd = min(min(130000.0, lead.z), (16200.0 - ro.y)/d.y), t = lead.x + 60.0*jit, n = lead.y, served = 1.0, tau = 0.0, du = 0.0, last = 0.0, tCu = reachesHeight(CU_LOW, ro.y, d.y);
  for (int i = 0; i < 160; i++) {
    /* on to the next sample inside cloud. A loop of its own, so that neighbouring rays light theirs side by side */
    vec3 q; float lod, sig, dt, rain, strand; bool cloud = false;
    for (int j = 0; j < 160; j++) {
      if (n >= uSteps || t > tEnd || T < 0.012) break;
      q = ro + rd*t; q.y += t*t*7.85e-8;            /* the earth curves away */
      float dist, fine = (30.0 + t*0.0035)*(1.0 + max(n - 90.0, 0.0)*0.05); n += 1.0;
      lod = log2(max(t*uPix, 1.0)); sig = cloudSigma(q, lod, 3, dist);
      dt = dist > 0.0 ? max(dist*0.72, fine*1.4) : fine;
      /* came in on a long step: back up, so that the surface is found at the same depth whatever the path to it */
      if (dist < 0.0 && last > fine*1.5) { t -= last*0.65; last = 0.0; continue; }
      /* the steps are budgeted as if the fair-weather layer had to be neared with care, also from above. That limits how far the
         clouds on the horizon can be seen, and the picture is balanced for it */
      if (dist > gLeap && uDomePass > 0.5) dt = max(gLeap*0.72, fine*1.4);      /* few steps, and all light in the cab hangs on them: walk */
      else if (dist > gLeap) {
        float o = max(gLeap*0.72, fine*1.4); if (dt > o) { dt = min(dt, 6000.0); if (q.y < CU_LOW) dt = max(min(dt, tCu - t), o); n += 0.5*dt*(1.0/o + 1.0/max(min(dist, cuLeap(q.y + d.y*dt))*0.72, fine*1.4)) - 1.0; }
      }

      float hurry = T < 0.03 ? 2.0 : 1.0; dt *= hurry; n += hurry - 1.0; last = dist > 0.0 ? dt : 0.0;      /* what little still comes through needs less care, but may not reach farther for it */
      rain = 0.0; strand = 1.0;
      if (gBase < -60.0 && q.z > -900.0 && q.z < 25000.0) {
        dt = min(dt, (700.0 + t*0.01)*hurry); vec2 pr = vec2(q.x - uOrigin.x, uStorm.x - q.z - q.y*0.35);
        rain = stormRain(pr)*(1.0 - smoothstep(-450.0, -60.0, gBase))*smoothstep(SOUTH_X + 1200.0, SOUTH_X + 5200.0, q.x);
        /* shafts: denser and thinner strands, leaning with the outflow */
        if (rain > 0.0) { float n = textureLod(tNoise, vec2(q.x + uStorm.y - q.y*0.10, q.z*0.35)/6100.0, 0.0).r; rain *= 0.45 + 1.1*n; strand = 1.18 - 0.36*n; }
      }
      cloud = sig > 0.0; if (cloud) break;
      if (rain > 0.001) add(q, t, dt, 0.0, vec3(0.0), rain, strand, gBase, gLump, gCover);
      t += dt*(0.9 + 0.2*jit);
    }
    if (!cloud) break;
    float base = gBase, lump = gLump, dust = gDust, cover = gCover, anv = gAnvil;
    vec3 E = uCloudE*lightAt(clamp(q.y*0.001, 0.05, 15.0), uCloudKey), S;
    /* one look toward the light serves the next few samples while they add little to the picture */
    float ho = 110.0 + t*0.010; served += T*(1.0 - exp(-(sig + rain*PRECIP_EXT)*dt)); if (served > SERVE) { served = 0.0; tau = lightTau(q, L, lod, fract(jit + n*0.618), anv, ho, E.x > 1e-6, du); }
    vec3 bt = exp(-tau*vec3(1.0, 0.30, 0.085));
    float powder = 1.0 - 0.55*exp(-tau*1.6 - lump*1.2);
    float ms = (bt.x*ph.x + bt.y*ph.y*0.8 + bt.z*ph.z*0.7)*powder*mix(1.75, 2.55, smoothstep(0.25, 0.7, lump));
    float openTop = exp(-cover/1500.0)*exp(-anv/900.0), under = 1.0 - smoothstep(-200.0, 2400.0, base);
    /* daylight dies away under the storm */
    float reach = mix(1.0, daylight(q.z, q.x, 300.0, 2600.0)*0.92 + 0.08, under*step(1.0, cover));
    float ao = mix(mix(0.40, 1.15, lump), 0.20 + 1.45*lump*lump + 0.25*lump, under*step(1.0, cover));
    /* does this bit of cloud face up or down? */
    float up = smoothstep(-1.0, 0.9, du/ho);
    up = mix(0.35, up, mix(0.55, 1.0, openTop));                    /* light under the anvil comes from everywhere */
    vec3 amb = (vTop*max(openTop, 0.22*exp(-cover/3500.0))*mix(0.15, 0.8, up) + (side*mix(0.13, 0.55, up) + vGround*mix(0.45, 0.05, up))*reach)*ao;
    amb *= mix(1.0, mix(0.22, 0.95, smoothstep(-900.0, 7500.0, base)), 1.0 - openTop);   /* darkest at the base */
    S = (E*ms + amb*mix(vec3(1.0), vec3(0.90, 1.01, 0.98), under*(1.0 - openTop))) + vDeep*(1.0 - openTop)*mix(0.5, 1.7, lump);
    S *= mix(1.0, mix(0.28, 1.0, smoothstep(-500.0, 0.0, base))*mix(0.75, 1.25, lump), step(1.0, cover));   /* the hollow underside of the shelf */
    if (dust > 0.0) S *= mix(vec3(1.0), vec3(0.62, 0.48, 0.34), dust);
    add(q, t, dt, sig, S, rain, strand, base, lump, cover);
    t += dt*(0.9 + 0.2*jit);
  }
  if (T < 0.02) { C /= 1.0 - T; T = 0.0; }
  oCol = vec4(min(C, 500.0), T); oAux = vec4((wS > 1e-3 ? wT/wS : 200000.0)*0.001, bow, 0.0, 0.0);
}`;

export function createMarcher(ctx, shared, past) {
  const local = { uLow: { value: 0 }, uDomePass: { value: 0 }, uPix: { value: 0.001 }, uFrame: { value: 0 }, uFlashOn: { value: false }, tLead: { value: null }, uTurn: { value: 0 }, uSteps: { value: 72 }, uRayRes: { value: new THREE.Vector2() }, uJit: { value: new THREE.Vector2() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() } };
  const pass = new Pass(FRAG, { ...U, ...ctx.atmosphere.lut, ...shared, ...local, uPrevVP: past.uPrevVP, uAge: past.uAge, uRest: past.uRest, uSwing: past.uSwing }, { mrt: true });
  pass.material.name = 'sky-march'; pass.material.vertexShader = VERT;
  return { pass, uniforms: local };
}
