// Shared pieces of the weather effects: a tiling 3-D noise texture, GLSL helpers and an instanced-quad builder.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { hash } from '../core/world.js';

export const mod = (a, n) => ((a % n) + n) % n;
export const clamp01 = x => Math.min(1, Math.max(0, x));
export const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Draw order of the transparent layers, far things first. Opaque scenery is 0. */
export const ORDER = { BOLT: 10, VOLUME: 20, DRIFT: 30, PUFF: 32, SPLASH: 35, INSECT: 38, RAIN: 40 };

/** 3-D tiling noise, 48³ RG8. r: gradient-noise fbm, g: billows (inverted worley, two octaves). */
export function buildNoise3D(N = 48) {
  const data = new Uint8Array(N * N * N * 2);
  const G = 16 * 16 * 16, grad = new Float32Array(G * 3);
  for (let i = 0; i < G; i++) { const u = hash(i, 71) * 2 - 1, a = hash(i, 72) * Math.PI * 2, r = Math.sqrt(1 - u * u); grad[i * 3] = r * Math.cos(a); grad[i * 3 + 1] = u; grad[i * 3 + 2] = r * Math.sin(a); }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10), mix = (a, b, t) => a + (b - a) * t;
  const perlin = (x, y, z, f) => {
    const xi = Math.floor(x * f), yi = Math.floor(y * f), zi = Math.floor(z * f), fx = x * f - xi, fy = y * f - yi, fz = z * f - zi;
    const g = (i, j, k) => { const n = (((zi + k) % f) * 256 + ((yi + j) % f) * 16 + ((xi + i) % f)) * 3; return grad[n] * (fx - i) + grad[n + 1] * (fy - j) + grad[n + 2] * (fz - k); };
    const u = fade(fx), v = fade(fy), w = fade(fz);
    return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), u), mix(g(0, 1, 0), g(1, 1, 0), u), v), mix(mix(g(0, 0, 1), g(1, 0, 1), u), mix(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  const worley = (x, y, z, f, s) => {
    const xi = Math.floor(x * f), yi = Math.floor(y * f), zi = Math.floor(z * f); let m = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const id = ((zi + k + f) % f) * 4096 + ((yi + j + f) % f) * 64 + ((xi + i + f) % f);
      const p = pts[s]; const dx = xi + i + p[id * 3] - x * f, dy = yi + j + p[id * 3 + 1] - y * f, dz = zi + k + p[id * 3 + 2] - z * f; m = Math.min(m, dx * dx + dy * dy + dz * dz);
    }
    return Math.sqrt(m);
  };
  const pts = [4, 9].map((f, s) => { const a = new Float32Array(f * 4096 * 3); for (let k = 0; k < f; k++) for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const id = k * 4096 + j * 64 + i; for (let c = 0; c < 3; c++) a[id * 3 + c] = hash(id, c, 90 + s); } return a; });
  let o = 0;
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, z = k / N;
    const p = perlin(x, y, z, 3) + 0.5 * perlin(x, y, z, 7) + 0.25 * perlin(x, y, z, 14);
    data[o++] = 255 * clamp01(0.5 + p * 0.72);
    data[o++] = 255 * clamp01(1 - (worley(x, y, z, 4, 0) * 0.72 + worley(x, y, z, 9, 1) * 0.36));
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export const LOBE_GLSL = /* glsl */`
/* Forward/back scattering lobe used for droplets and dust, relative to isotropic = 1. mu = cos(view ray, light ray) */
float lobe(float mu, float g){ return (1.0 - g*g)/pow(max(1.0 + g*g - 2.0*g*mu, 1e-3), 1.5); }
`;
/** Everything a particle shader needs (goes in front of vertex and fragment code). */
export const FX_LIB = SKY_LIB + LOBE_GLSL + /* glsl */`
/* Radiance / albedo of a small cloud of particles at P as seen along V (unit, camera → P). */
vec3 mediumLight(vec3 P, vec3 V){
  vec3 c = ambient(vec3(0.,1.,0.))*0.62 + ambient(normalize(vec3(-V.x, 0.15, -V.z)))*0.38;
  float mu = dot(V, uKeyDir);
  c += uKeyColor*cloudShadow(P)*(0.16 + 0.07*min(lobe(mu, 0.6), 6.0));
  c += flashIrradiance(P, vec3(0.,1.,0.))*0.3;
  if (uHeadlight > 0.001) for (int i = 0; i < 2; i++) { vec3 L; vec3 E = headlightAt(P, i, L); c += E*0.22; }
  return c;
}
/* The same for water droplets, which mostly pass light on: they glow with the sky behind them. */
vec3 waterLight(vec3 P, vec3 V){ return mediumLight(P, V)*0.55 + domeRadiance(normalize(vec3(V.x, 0.16, V.z)), 5.0)*0.62; }
/* fog split in transmittance (a) and in-scatter (rgb) so it can be evaluated per vertex */
vec4 fogTerms(vec3 P){
  vec3 d = P - uCamPos; float L = length(d); vec3 dir = d/max(L, 1e-3); vec3 fl = flashIrradiance(P, vec3(0.,1.,0.));
  float T = exp(-uHaze.g*L); vec3 s = (hazeColor(dir) + fl*0.05)*(1.0 - T);
  float tau = precipTau(uCamPos, P); if (tau > 0.001) { float Tp = exp(-tau); s = s*Tp + (precipColor(dir)*0.87 + fl*0.09)*(1.0 - Tp); T *= Tp; }
  return vec4(s, T);
}
`;

/** Vertex shaders only (needs projectionMatrix) */
export const FX_VERT_LIB = FX_LIB + /* glsl */`
/* size of one pixel at view distance d, metres */
float pixelAt(float d){ return d*2.0/(projectionMatrix[1][1]*uRes.y); }
`;

/** Is a render-space point inside our own truck (cab, bed and hood)? Needs uniform mat4 uTruckInv. */
export const TRUCK_GLSL = /* glsl */`
uniform mat4 uTruckInv;
bool insideTruck(vec3 P){
  vec3 q = (uTruckInv*vec4(P, 1.0)).xyz;
  if (abs(q.x) > 1.0 || abs(q.z) > 2.75) return false;
  float roof = q.z < -1.0 ? 1.08 : q.z > 0.95 ? 1.25 : mix(1.08, 1.86, smoothstep(-1.0, -0.38, q.z));
  return q.y < roof;
}`;

/** Instanced quad: corner attribute `position` = (±1, 0..1, 0); per-instance attributes from `attrs` {name: [size, Float32Array]}. */
export function quadGeometry(count, attrs) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const k in attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(attrs[k][1], attrs[k][0]));
  g.instanceCount = count;
  return g;
}

/** `n` instances × `size` deterministic random numbers */
export function randoms(n, size, salt) { const a = new Float32Array(n * size); for (let i = 0; i < a.length; i++) a[i] = hash(i, salt, 17); return a; }

export function fxMaterial(name, uniforms, vertexShader, fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({ name: 'fx:' + name, uniforms: { ...U, ...uniforms }, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...extra });
}
/** Colour already multiplied by coverage: dst = src + dst*(1 − a) */
export const PREMULTIPLIED = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

export function addMesh(ctx, geometry, material, order) {
  const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.renderOrder = order; m.matrixAutoUpdate = false; ctx.scene.add(m); return m;
}
