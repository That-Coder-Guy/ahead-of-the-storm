// Tiling 3D noise for the clouds, generated on the GPU once at load.
//   r  Perlin–Worley: billowy, connected masses (large shapes)
//   g  inverted Worley fbm starting at 5 cells  (cauliflower lumps)
//   b  inverted Worley fbm starting at 11 cells (small lumps, edge erosion)
//   a  gradient-noise fbm (wisps, soft variation)
import * as THREE from 'three';
import { Pass } from '../core/pass.js';

const FRAG = /* glsl */`
uniform float uZ;
vec3 hash33(vec3 p){ p = fract(p*vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx)*p.zyx); }
/* distance to the nearest feature point, f cells per tile */
float worley(vec3 p, float f, float seed){
  p *= f; vec3 c = floor(p), q = p - c; float m = 9.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 o = vec3(float(i), float(j), float(k));
    vec3 h = hash33(mod(c + o, f) + seed); vec3 d = o + h - q; m = min(m, dot(d, d));
  }
  return sqrt(m);
}
float grad(vec3 p, float f, float seed){
  p *= f; vec3 c = floor(p), q = p - c, u = q*q*q*(q*(q*6.0 - 15.0) + 10.0); float r = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 o = vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
    vec3 g = normalize(hash33(mod(c + o, f) + seed)*2.0 - 1.0 + 1e-4);
    vec3 w = mix(1.0 - u, u, o); r += w.x*w.y*w.z*dot(g, q - o);
  }
  return r;
}
void main(){
  vec3 p = vec3(vUv, uZ);
  float pf = 0.0, a = 1.0, f = 4.0; for (int i = 0; i < 5; i++) { pf += a*grad(p, f, 7.0*float(i)); a *= 0.52; f *= 2.0; }
  float perlin = clamp(pf*0.85 + 0.5, 0.0, 1.0);
  float w0 = 1.0 - worley(p, 5.0, 11.0), w1 = 1.0 - worley(p, 10.0, 23.0), w2 = 1.0 - worley(p, 20.0, 37.0), w3 = 1.0 - worley(p, 40.0, 51.0);
  float lump = w0*0.6 + w1*0.27 + w2*0.13;
  float small = w1*0.0 + (1.0 - worley(p, 11.0, 71.0))*0.58 + (1.0 - worley(p, 23.0, 83.0))*0.28 + w3*0.14;
  float pw = clamp((perlin - (lump - 1.0))/(2.0 - lump)*1.25 - 0.18, 0.0, 1.0);
  gl_FragColor = vec4(pw, clamp(lump, 0.0, 1.0), clamp(small, 0.0, 1.0), perlin);
}`;

export function createCloudNoise(renderer, size = 128) {
  const rt = new THREE.WebGL3DRenderTarget(size, size, size, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false });
  const t = rt.texture;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = false;
  const uZ = { value: 0 }, pass = new Pass(FRAG, { uZ });
  Pass.later.push(() => {
    for (let z = 0; z < size; z++) {
      uZ.value = (z + 0.5) / size;
      if (z === size - 1) t.generateMipmaps = true;    // build the mip chain once, after the last slice
      pass.render(renderer, rt, z);
    }
    pass.material.dispose();
  });
  return t;
}
