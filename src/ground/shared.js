// Vertex-shader snippets shared by blades and flowers.
import { SHADOW_GLSL } from '../core/glsl.js';

// The shared shadow lookup, made legal for vertex shaders: no gl_FragCoord, and D3D has no textureLod for comparison samplers there.
export const VERTEX_SHADOWS = SHADOW_GLSL.replaceAll('gl_FragCoord.xy', 'shadowSeed').replace(/texture(?:Lod|Grad)\(t, (.*?), (?:0\.0|vec2\(0\.0\), vec2\(0\.0\))\);/, 'texture(t, $1);');

/** Distance outside the truck's footprint, m (negative inside) */
export const TRUCK_GAP = /* glsl */`
float truckGap(vec2 p){
  vec2 d = p - uCarPos.xz, f = normalize(uCarFwd.xz + 1e-6); vec2 a = abs(vec2(dot(d, vec2(-f.y, f.x)), dot(d, f))) - vec2(1.02, 2.72);
  return length(max(a, 0.0)) + min(max(a.x, a.y), 0.0);
}`;
