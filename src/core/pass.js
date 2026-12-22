// Fullscreen passes and render-target helpers.
import * as THREE from 'three';

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.Camera();

/** Fullscreen fragment pass. `varying vec2 vUv` is declared for you. Write gl_FragColor (or your own `layout` outs with {mrt:true}).
 *  opts.vertex: GLSL { head, main } for work that is the same for every pixel; hand it over in `flat` varyings. */
export class Pass {
  static later = [];                     // draws a texture once: jobs handed over here run when every program is ready, instead of waiting for the driver one by one
  static done = new WeakSet();           // materials of passes whose work is over
  static all = [];                       // every pass made so far, so that main.js can compile them behind the loading screen
  constructor(fragment, uniforms = {}, opts = {}) {
    this.material = new THREE.ShaderMaterial({
      name: opts.name || '', uniforms, defines: opts.defines || {}, depthTest: false, depthWrite: false, blending: opts.blending ?? THREE.NoBlending,
      glslVersion: opts.mrt ? THREE.GLSL3 : null, transparent: !!opts.transparent,
      vertexShader: `varying vec2 vUv; ${opts.vertex?.head || ''} void main(){ vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); ${opts.vertex?.main || ''} }`,
      fragmentShader: 'varying vec2 vUv;\n' + fragment,
    });
    if (opts.mrt) { this.material.vertexShader = this.material.vertexShader.replace('varying', 'out'); this.material.fragmentShader = this.material.fragmentShader.replace('varying', 'in'); }
    this.mesh = new THREE.Mesh(geo, this.material); this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.scene.matrixWorldAutoUpdate = false;
    this.uniforms = uniforms; Pass.all.push(this); this.material.addEventListener('dispose', () => Pass.done.add(this.material));
  }
  render(renderer, target = null, layer = 0) {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, cam);
  }
}

export function makeRT(w, h, o = {}) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: o.type ?? THREE.HalfFloatType, format: o.format ?? THREE.RGBAFormat,
    minFilter: o.min ?? THREE.LinearFilter, magFilter: o.mag ?? THREE.LinearFilter,
    wrapS: o.wrapS ?? THREE.ClampToEdgeWrapping, wrapT: o.wrapT ?? THREE.ClampToEdgeWrapping,
    generateMipmaps: !!o.mips, depthBuffer: !!o.depth, resolveDepthBuffer: false, stencilBuffer: !!o.stencil, resolveStencilBuffer: false, samples: o.samples ?? 0, count: o.count ?? 1, colorSpace: THREE.NoColorSpace,
  });
  if (o.mips && !o.min) for (const t of rt.textures) t.minFilter = THREE.LinearMipmapLinearFilter;
  return rt;
}
