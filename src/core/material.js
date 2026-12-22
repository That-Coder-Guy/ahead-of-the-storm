// createWorldMaterial: every lit surface in the game goes through this so light, fog, shadows, lightning,
// headlights and storm darkness always agree.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { WORLD_LIB, UNIFORMS_GLSL, COMMON_GLSL } from './glsl.js';
import { WORLD_GLSL } from './world.js';

// shadow samplers and surface lighting are not needed in vertex shaders
const WORLD_LIB_VERT = UNIFORMS_GLSL + WORLD_GLSL + COMMON_GLSL;

/** Fog needs the rain between the camera and the surface: a slow function of place, so it is found per vertex */
const rainy = o => o.fog !== false;

const VERT = (o, depth) => /* glsl */`
${depth ? '#define DEPTH_ONLY' : ''}
${WORLD_LIB_VERT}
varying vec3 vPos; varying vec3 vNor; varying vec2 vUv; varying vec3 vLocal;${rainy(o) && !depth ? ' varying float vRain;' : ''}
${o.vertexPars || ''}
void main(){
  vec3 pos = position; vec3 nrm = normal; vUv = uv; vLocal = position;
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = modelMatrix*instanceMatrix;
  #endif
  ${o.vertexLocal || ''}
  vec4 wp = M*vec4(pos, 1.0);
  vec3 wn = normalize(mat3(M)*nrm);
  ${o.vertexWorld || ''}
  vPos = wp.xyz; vNor = wn;${rainy(o) && !depth ? ' vRain = pathRain(uCamPos.xz, wp.xz);' : ''}
  #if defined(CABIN) && !defined(USE_INSTANCING) && !defined(DEPTH_ONLY)
    gl_Position = projectionMatrix*(modelViewMatrix*vec4(pos, 1.0));
  #else
    gl_Position = projectionMatrix*(viewMatrix*wp);
  #endif
  ${o.vertexClip || ''}
}`;

const FRAG = o => /* glsl */`
${o.ambient ? '#define CUSTOM_AMBIENT' : ''}
${o.ambient ? WORLD_LIB.replace('struct Surface', o.ambient + '\nstruct Surface') : WORLD_LIB}
varying vec3 vPos; varying vec3 vNor; varying vec2 vUv; varying vec3 vLocal;${rainy(o) ? ' varying float vRain;' : ''}
${o.fragmentPars || ''}
void main(){
  vec3 P = vPos, V = normalize(uCamPos - vPos);
  Surface s; s.albedo = vec3(0.5); s.normal = normalize(vNor); s.roughness = 0.8; s.metalness = 0.0; s.specular = 1.0; s.ao = 1.0; s.sss = 0.0; s.emissive = vec3(0.0);
  float alpha = 1.0;
  #ifdef DOUBLE_SIDED
    if (!gl_FrontFacing) s.normal = -s.normal;
  #endif
  ${o.surface || ''}
  vec3 col = ${o.unlit ? 's.emissive' : 'shadeSurface(s, P, V)'};
  ${o.afterLight || ''}
  ${o.fog === false ? '' : 'col = applyFog(col, P, vRain);'}
  gl_FragColor = vec4(max(col, 0.0), alpha);
}`;
const DEPTH_FRAG = o => /* glsl */`
#define DEPTH_ONLY
${WORLD_LIB}
varying vec3 vPos; varying vec3 vNor; varying vec2 vUv; varying vec3 vLocal;
${o.fragmentPars || ''}
void main(){ float alpha = 1.0; ${o.depthAlpha || ''} if (alpha < 0.5) discard; gl_FragColor = vec4(1.0); }`;

/**
 * GLSL string hooks, all optional:
 *  vertexPars   declarations: attributes, varyings, uniforms, functions
 *  vertexLocal  edit `pos`, `nrm` (object space) and `M` (local→render, includes instanceMatrix)
 *  vertexWorld  edit `wp` (vec4, render space) and `wn`
 *  vertexClip   after gl_Position
 *  fragmentPars declarations
 *  surface      fill `s` (Surface struct, see glsl.js) and `alpha`; have P, V, vNor, vUv, vLocal
 *  afterLight   edit `col` before fog
 *  ambient      GLSL defining ambientDiffuse(P,N) and ambientSpecular(P,R,rough)
 *  depthAlpha   shadow pass: set `alpha` (<0.5 discards)
 * Other options: uniforms, defines, side, transparent, depthWrite, alphaToCoverage, blending, polygonOffset*,
 *  cabin:true (cockpit objects: uses cabin shadow map), fog:false, unlit:true.
 * The shadow-pass twin is at material.userData.depth.
 */
export function createWorldMaterial(o = {}) {
  const uniforms = { ...U, ...(o.uniforms || {}) };
  const defines = { ...(o.defines || {}) };
  if (o.cabin) defines.CABIN = '';
  const m = new THREE.ShaderMaterial({
    name: o.name || 'world', uniforms, defines, vertexShader: VERT(o, false), fragmentShader: FRAG(o),
    side: o.side ?? THREE.FrontSide, transparent: !!o.transparent, depthWrite: o.depthWrite ?? !o.transparent, depthTest: o.depthTest ?? true,
    blending: o.blending ?? THREE.NormalBlending, alphaToCoverage: !!o.alphaToCoverage,
    polygonOffset: !!o.polygonOffset, polygonOffsetFactor: o.polygonOffsetFactor ?? 0, polygonOffsetUnits: o.polygonOffsetUnits ?? 0,
  });
  m.userData.depth = new THREE.ShaderMaterial({
    name: (o.name || 'world') + ':depth', uniforms, defines, vertexShader: VERT(o, true), fragmentShader: DEPTH_FRAG(o),
    side: o.shadowSide ?? THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.6, polygonOffsetUnits: 3,
  });
  return m;
}
