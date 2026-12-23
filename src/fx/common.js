// Shared pieces of the weather effects: a tiling 3-D noise texture, GLSL helpers and an instanced-quad builder.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { hash } from '../core/world.js';
import { BODY, BED, ROOF } from '../core/dims.js';
import { HOOD_GLSL } from '../core/body-lines.js';
import { aside } from '../props/aside.js';
import { clamp01 } from './noise.js';

export { clamp01 };
export const mod = (a, n) => ((a % n) + n) % n;
export const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Draw order of the transparent layers, far things first. Opaque scenery is 0. */
export const ORDER = { BOLT: 10, VOLUME: 20, DRIFT: 30, PUFF: 32, SPLASH: 35, INSECT: 38, RAIN: 40 };

/** What bakeNoise3D makes, baked beside the main thread while the rest of the game loads. Ask for it early. */
export async function noise3D(N = 48) {
  const data = await aside(new URL('./noise.js', import.meta.url).href, 'bakeNoise3D', N), t = new THREE.Data3DTexture(data, N, N, N);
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
${HOOD_GLSL}
bool insideTruck(vec3 P){
  vec3 q = (uTruckInv*vec4(P, 1.0)).xyz;
  if (abs(q.x) > 0.97 || q.z < ${BODY.nose} || q.z > ${BODY.tail}) return false;
  float roof = q.z < -1.133 ? hoodTop(q.xz) : q.z > ${BED.outerFront.toFixed(1)} ? ${BED.rim} : mix(1.25, ${ROOF.y}, smoothstep(-1.133, -0.48, q.z));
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
