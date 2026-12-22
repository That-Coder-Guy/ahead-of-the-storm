// One "uber" surface for every rigid prop: buildings, steelwork, wood, hay, cattle. A vertex attribute picks the kind,
// so a whole farmyard is a handful of instanced draws with a single shader.
import * as THREE from 'three';
import { createWorldMaterial } from './shader.js';

export const MAT = { PLAIN: 0, SIDING: 1, BOARD: 2, SHINGLE: 3, CORR_V: 4, CORR_H: 5, GLASS: 6, CONCRETE: 7, WOOD: 8, RUST: 9, COAT: 10, HAY: 11, HAY_END: 12, LAMP: 13, WATER: 14 };

export const PROP_ATTR = /* glsl */`
attribute vec3 aCol; attribute vec2 aMat;
attribute vec4 aInst;   // x: seed, y: weathering 0..1, z: tint/variant, w: free (animation phase)
attribute vec4 aLamp;   // yard light: position relative to the pool origin, w: intensity (0 = none)
varying vec3 vCol; flat varying float vMat; flat varying vec4 vInst; varying vec4 vLamp;
`;
export const PROP_VERT = /* glsl */`vCol = aCol; vMat = aMat.x; vInst = aInst; vLamp = vec4(aLamp.xyz + modelMatrix[3].xyz, aLamp.w);`;

/** Shared by props, trees and lights: how strongly automatic lights are switched on (photocell). */
export const PHOTOCELL = /* glsl */`float photocell(){ return 1.0 - smoothstep(0.035, 0.11, lum(ambient(vec3(0.,1.,0.)))); }`;

const SURFACE_LIB = /* glsl */`
varying vec3 vCol; flat varying float vMat; flat varying vec4 vInst; varying vec4 vLamp;
${PHOTOCELL}
/* antialiased "thin line every period": 1 on the line. w = line width, fw = footprint, all in metres */
float lines(float x, float period, float w, float fw){
  float d = abs(fract(x/period + 0.5) - 0.5)*period; float a = w*0.5 + fw*0.5;
  return (1.0 - smoothstep(max(w*0.5 - fw*0.5, 0.0), a, d))*min(1.0, w/max(fw, 1e-4) + 0.0)*(1.0 - smoothstep(0.45, 1.0, fw/period)) + (w/period)*smoothstep(0.45, 1.0, fw/period);
}
vec4 noiseG(vec2 p, vec2 a, vec2 b){ return textureGrad(tNoise, p, a, b); } // for use inside branches
void perturb(inout vec3 n, vec3 dir, float k){ n = normalize(n + (dir - n*dot(dir, n))*k); }
void propSurface(inout Surface s, vec3 P, vec3 V){
  vec2 uv = vUv; float seed = vInst.x, wear = vInst.y; int kind = int(vMat + 0.5);
  vec2 dx = dFdx(uv), dy = dFdy(uv); float fu = max(abs(dx.x) + abs(dy.x), 1e-4), fv = max(abs(dx.y) + abs(dy.y), 1e-4);
  // tangent frame following the metre uvs
  vec3 p1 = dFdx(P), p2 = dFdy(P), lx = dFdx(vLocal), ly = dFdy(vLocal); vec3 gn = s.normal; vec3 c2 = cross(p2, gn), c1 = cross(gn, p1);
  vec3 T = c2*dx.x + c1*dy.x, B = c2*dx.y + c1*dy.y; float im = inversesqrt(max(max(dot(T,T), dot(B,B)), 1e-12)); T *= im; B *= im;
  // (explicit gradients everywhere: the D3D compiler complains about implicit ones in a shader this branchy)
  vec4 big = noiseG(uv*0.045 + seed*7.1, dx*0.045, dy*0.045), mid = noiseG(uv*0.31 + seed*3.3, dx*0.31, dy*0.31), fine = noiseG(uv*2.3 + seed, dx*2.3, dy*2.3);
  float streak = noiseG(vec2(uv.x*0.9 + seed*5.0, uv.y*0.035 + seed), dx*vec2(0.9, 0.035), dy*vec2(0.9, 0.035)).r;    // rain-washed vertical streaks
  float grain = noiseG(vec2(uv.x*7.0 + seed*5.0, uv.y*0.22 + seed), dx*vec2(7.0, 0.22), dy*vec2(7.0, 0.22)).r;      // wood grain along v
  vec3 alb = vCol; float rough = 0.7, metal = 0.0, spec = 1.0, ao = 1.0; vec3 em = vec3(0.0);
  float low = 1.0 - smoothstep(0.0, 1.3, vLocal.y);        // splash zone near the ground
  vec3 dirt = vec3(0.16, 0.125, 0.085);
  if (kind == ${MAT.PLAIN}) {
    float g = smoothstep(0.5, 0.75, streak)*0.5 + smoothstep(0.55, 0.8, big.r)*0.35;
    alb = mix(alb, alb*0.45 + dirt*0.12, g*(0.35 + 0.65*wear)); rough = 0.55 + 0.2*mid.r;
  } else if (kind == ${MAT.SIDING}) {
    float lap = 0.14, y = fract(uv.y/lap); float fade = 1.0 - smoothstep(0.3, 0.9, fv/lap);
    float shade = (1.0 - 0.6*lines(uv.y, lap, 0.014, fv))*(1.0 - 0.10*(y - 0.5)*fade); perturb(s.normal, -B, 0.10*fade);
    alb *= shade*(0.93 + 0.14*mid.r); float g = smoothstep(0.52, 0.8, streak);
    alb = mix(alb, alb*vec3(0.58, 0.55, 0.48), g*(0.3 + 0.7*wear)); alb = mix(alb, vec3(0.24, 0.22, 0.19), smoothstep(0.60, 0.74, mid.r*0.5 + big.r*0.3 + streak*0.2 + low*0.06 + (wear - 0.5)*0.10)*wear*0.8); rough = 0.6;
  } else if (kind == ${MAT.BOARD}) {
    float w = 0.24; float id = floor(uv.x/w); float h = hash12(vec2(id, seed*91.0)); float gap = lines(uv.x, w, 0.012, fu);
    vec3 grey = mix(vec3(0.20, 0.18, 0.155), vec3(0.30, 0.275, 0.245), h)*(0.65 + 0.75*grain);
    vec3 paint = alb*(0.78 + 0.3*h)*(0.8 + 0.4*mid.r);
    float peel = smoothstep(0.50, 0.62, grain*0.45 + mid.r*0.40 + h*0.12 + (wear - 0.5)*0.55 + low*0.10 + (streak - 0.5)*0.35);
    alb = mix(paint, grey, peel)*(1.0 - 0.8*gap); perturb(s.normal, T, (h - 0.5)*0.12); rough = 0.85;
  } else if (kind == ${MAT.SHINGLE}) {
    float r = 0.14; float row = floor(uv.y/r); float tab = floor(uv.x/0.3 + 0.5*mod(row, 2.0)); float h = hash12(vec2(tab, row + seed*50.0));
    float fade = 1.0 - smoothstep(0.3, 1.0, max(fv/r, fu/0.3));
    alb *= mix(1.0, 0.72 + 0.56*h, fade)*(1.0 - 0.45*lines(uv.y, r, 0.02, fv))*(0.8 + 0.4*big.r); alb = mix(alb, alb*0.55, smoothstep(0.5, 0.75, streak)*0.6); rough = 0.93; spec = 0.6;
  } else if (kind == ${MAT.CORR_V} || kind == ${MAT.CORR_H}) {
    bool H = kind == ${MAT.CORR_H}; float x = H ? uv.y : uv.x, fx = H ? fv : fu, per = H ? 0.105 : 0.23; float fade = 1.0 - smoothstep(0.25, 0.7, fx/per);
    float ph = x/per*6.28318; perturb(s.normal, H ? B : T, cos(ph)*(H ? 0.55 : 0.42)*fade);
    float sheet = hash12(vec2(floor(uv.x/(H ? 2.7 : 0.92)), floor(uv.y/(H ? 1.12 : 40.0)) + seed*31.0)); // each sheet aged a little differently
    float seam = max(lines(uv.x, H ? 2.7 : 0.92, 0.025, fu), H ? lines(uv.y, 1.12, 0.02, fv) : 0.0);
    alb *= (0.84 + 0.22*sheet)*(0.88 + 0.24*big.r)*(1.0 - 0.45*seam)*(1.0 - 0.18*fade*(0.5 - 0.5*sin(ph)));
    float bare = step(0.38, min(vCol.r, vCol.b))*step(abs(vCol.r - vCol.b), 0.06);    // greyish colours are galvanised, others painted
    metal = mix(0.0, 0.75, bare); rough = mix(0.45, 0.42, bare) + 0.16*mid.r;
    float rust = smoothstep(0.62, 0.86, streak*0.45 + big.r*0.40 + fine.r*0.15 + (wear - 0.5)*0.34 + low*0.10 + seam*0.08)*0.85;
    alb = mix(alb, mix(vec3(0.20, 0.085, 0.035), vec3(0.10, 0.045, 0.025), fine.r), rust); metal *= 1.0 - rust; rough = mix(rough, 0.9, rust);
  } else if (kind == ${MAT.GLASS}) {
    alb = vec3(0.018, 0.02, 0.022); rough = 0.06; spec = 1.4; perturb(s.normal, T, (mid.g - 0.5)*0.03);
    float id = hash12(floor(vLocal.xy*0.55 + vLocal.zz*0.37) + seed*77.0); float on = photocell()*step(0.45, id)*vInst.w;
    em = mix(vec3(1.0, 0.62, 0.27), vec3(1.0, 0.78, 0.5), id)*on*0.22*(0.65 + 0.35*smoothstep(-0.3, 0.6, fract(uv.y*0.61)));
  } else if (kind == ${MAT.CONCRETE}) {
    alb *= 0.86 + 0.28*big.r; alb *= 1.0 - 0.10*lines(uv.y, 1.25, 0.06, fv); float g = smoothstep(0.46, 0.78, streak*0.7 + big.r*0.3);
    alb = mix(alb, alb*vec3(0.42, 0.40, 0.38), g*0.75); alb *= 0.92 + 0.16*fine.r; rough = 0.9; spec = 0.8;
  } else if (kind == ${MAT.WOOD}) {
    float crack = smoothstep(0.60, 0.74, grain)*(1.0 - smoothstep(0.01, 0.05, fu)); float g2 = noiseG(vec2(uv.x*3.1 + seed*9.0, uv.y*0.11), dx*vec2(3.1, 0.11), dy*vec2(3.1, 0.11)).r;
    alb *= 0.62 + 0.76*g2; alb = mix(alb, alb*vec3(0.42, 0.34, 0.28), smoothstep(2.4, 0.0, vLocal.y)*0.65); alb *= 1.0 - 0.7*crack;
    perturb(s.normal, T, (grain - 0.5)*0.9*(1.0 - smoothstep(0.01, 0.06, fu))); rough = 0.88; spec = 0.7;
  } else if (kind == ${MAT.RUST}) {
    float r = smoothstep(0.35, 0.7, mid.r*0.6 + fine.r*0.4 + (wear - 0.5)*0.8); alb = mix(alb, mix(vec3(0.19, 0.085, 0.04), vec3(0.09, 0.045, 0.03), fine.r), r);
    rough = mix(0.5, 0.92, r); metal = 0.3*(1.0 - r);
  } else if (kind == ${MAT.COAT}) {
    float fur = noiseG(vLocal.zy*vec2(1.9, 3.1) + seed, lx.zy*vec2(1.9, 3.1), ly.zy*vec2(1.9, 3.1)).r; float top = smoothstep(0.2, 0.9, s.normal.y);
    alb *= 0.7 + 0.6*fur; alb = mix(alb, vec3(0.085, 0.066, 0.045), (0.05*top + 0.30*(1.0 - smoothstep(0.05, 0.5, vLocal.y)))*smoothstep(0.35, 0.65, fur + seed*0.2));
    perturb(s.normal, vec3(fine.r - 0.5, fine.g - 0.5, mid.r - 0.5), 0.35); rough = 0.7; spec = 0.35; ao = mix(0.35, 1.0, smoothstep(-0.9, 0.3, s.normal.y));
  } else if (kind == ${MAT.HAY}) {
    float st = noiseG(vec2(uv.x*0.55 + seed, uv.y*5.0), dx*vec2(0.55, 5.0), dy*vec2(0.55, 5.0)).r, st2 = noiseG(vec2(uv.x*2.1, uv.y*11.0) + seed, dx*vec2(2.1, 11.0), dy*vec2(2.1, 11.0)).g;
    alb *= 0.45 + 0.7*st + 0.45*st2; alb = mix(alb, vec3(0.20, 0.17, 0.12), 0.45*smoothstep(0.35, 0.7, big.r + 0.25*s.normal.y)); perturb(s.normal, B, (st - 0.5)*1.6); perturb(s.normal, T, (st2 - 0.5)*0.8);
    alb *= 1.0 - 0.25*lines(uv.x, 0.11, 0.012, fu); rough = 0.95; spec = 0.4;
  } else if (kind == ${MAT.HAY_END}) {
    float r = length(uv), a = atan(uv.y, uv.x); float fr = max(fu, fv); float sp = r + a*0.012; float ring = textureLod(tNoise, vec2(sp*1.7 + seed, a*0.35), log2(max(fr*1.7*256.0, 1.0))).r;
    float coil = 0.5 + 0.5*sin(sp*78.0); coil = mix(0.5, coil, 1.0 - smoothstep(0.012, 0.05, fr));
    alb *= (0.40 + 0.75*ring)*(0.80 + 0.30*coil)*(0.7 + 0.5*fine.r); alb *= mix(0.55, 1.0, smoothstep(0.0, 0.12, r)); rough = 0.97; spec = 0.3; perturb(s.normal, T, (fine.r - 0.5)*1.2);
  } else if (kind == ${MAT.LAMP}) {
    em = vCol*photocell()*vInst.w*6.0; alb = vec3(0.6); rough = 0.3;
  } else {
    alb = vec3(0.012, 0.018, 0.016); rough = 0.05; spec = 1.0; s.normal = normalize(vec3(sin(P.x*9.0 + uTime*2.3)*0.02, 1.0, sin(P.z*11.0 + uTime*1.9)*0.02));
  }
  if (kind != ${MAT.GLASS} && kind != ${MAT.WATER} && kind != ${MAT.COAT}) {
    alb = mix(alb, dirt, low*(0.15 + 0.35*wear)*smoothstep(0.3, 0.7, mid.r)); ao *= 1.0 - 0.45*exp(-max(vLocal.y, 0.0)*3.0);
  }
  float wet = stormWet(P.xz); alb *= 1.0 - 0.42*wet*(1.0 - metal); rough = mix(rough, min(rough, 0.32), wet*0.75);
  // the farm's own yard light
  if (vLamp.w > 0.0) { vec3 d = vLamp.xyz - P; float r2 = dot(d, d); float nl = max(dot(s.normal, d)*inversesqrt(r2), 0.0); em += alb/PI*vLamp.w*photocell()*nl/(r2 + 2.0)*vec3(1.0, 0.72, 0.42); }
  s.albedo = min(alb, vec3(0.85)); s.roughness = rough; s.metalness = metal; s.specular = spec; s.ao = ao; s.emissive = em;
}`;

/** vertexLocal: extra GLSL that may animate pos/nrm/M by part (aMat.y) before the standard transform. */
export function propMaterial({ name = 'prop', vertexPars = '', vertexLocal = '', vertexWorld = '', uniforms, side } = {}) {
  return createWorldMaterial({
    name, uniforms, side: side ?? THREE.FrontSide,
    vertexPars: PROP_ATTR + vertexPars, vertexLocal: PROP_VERT + vertexLocal, vertexWorld,
    fragmentPars: SURFACE_LIB, surface: 'propSurface(s, P, V);',
  });
}
