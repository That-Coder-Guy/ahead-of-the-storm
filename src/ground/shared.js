// Vertex-shader snippets shared by blades and flowers.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { UNIFORMS_GLSL, COMMON_GLSL, SHADOW_GLSL } from '../core/glsl.js';
import { WORLD_GLSL } from '../core/world.js';
import { BODY } from '../core/dims.js';

// The shared shadow lookup, made legal for vertex shaders: no gl_FragCoord, and D3D has no textureLod for comparison samplers there.
export const VERTEX_SHADOWS = SHADOW_GLSL.replaceAll('gl_FragCoord.xy', 'shadowSeed').replace(/texture(?:Lod|Grad)\(t, (.*?), (?:0\.0|vec2\(0\.0\), vec2\(0\.0\))\);/, 'texture(t, $1);');

/** Distance outside the truck's footprint, m (negative inside) */
export const TRUCK_GAP = /* glsl */`
float truckGap(vec2 p){
  vec2 d = p - uCarPos.xz, f = normalize(uCarFwd.xz + 1e-6); vec2 a = abs(vec2(dot(d, vec2(-f.y, f.x)), dot(d, f) + ${((BODY.nose + BODY.tail) / 2).toFixed(3)})) - vec2(1.02, ${((BODY.tail - BODY.nose) / 2 + 0.05).toFixed(2)});
  return length(max(a, 0.0)) + min(max(a.x, a.y), 0.0);
}`;

export const LIT_FRAGMENT = 'centroid varying vec3 vCol; void main(){ gl_FragColor = vec4(max(vCol, 0.0), 1.0); }';   // centroid: thin triangles must not extrapolate under MSAA
export const WORLD_PARS = UNIFORMS_GLSL + WORLD_GLSL + COMMON_GLSL;

/** A surface that is lit entirely in the vertex shader, haze included: `vertex` sets vec3 `at` (render space) and vCol, or leaves early through DROP. */
export function vertexLit({ name, uniforms, pars, vertex }) {
  return new THREE.ShaderMaterial({
    name, uniforms: { ...U, ...uniforms }, side: THREE.DoubleSide,
    vertexShader: `${WORLD_PARS}
#define DROP { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
centroid varying vec3 vCol;
${pars}
void main(){
  vCol = vec3(0.0); vec3 at;
${vertex}
  gl_Position = projectionMatrix*(viewMatrix*vec4(at, 1.0));
}`,
    fragmentShader: LIT_FRAGMENT,
  });
}
