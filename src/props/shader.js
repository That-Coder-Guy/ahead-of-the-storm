// createWorldMaterial, minus one compiler warning. ANGLE turns textureLod() on a shadow sampler into a gradient sample,
// and the D3D compiler warns about that inside the PCF loop. textureGrad with zero gradients is the same lookup.
// (Harmless and a no-op once src/core/glsl.js does this itself.)
import { createWorldMaterial as create } from '../core/material.js';

const quiet = s => s.replace(/textureLod\(t, vec3\((.*?), c\.z\), 0\.0\)/, 'textureGrad(t, vec3($1, c.z), vec2(0.0), vec2(0.0))');
export function createWorldMaterial(options) {
  const m = create(options), d = m.userData.depth;
  m.fragmentShader = quiet(m.fragmentShader); d.fragmentShader = quiet(d.fragmentShader);
  return m;
}
