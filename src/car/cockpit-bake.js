// Load-time light bake. For several hundred directions the cab is rendered to a depth map and every vertex checks whether it can
// see out that way. The cosine-weighted result is summed into 8 sky sectors (SECTORS in cockpit-mat.js) and stored as vertex attributes.
import * as THREE from 'three';

const W = 512;                       // result texture width
const CENTER = [0, 1.12, -0.15], HALF = 1.62;

export function bakeWindows(renderer, targets, casters, { directions = 384, res = 640 } = {}) {
  // targets: [{ geometry, matrix? }] geometries that receive aW0/aW1; casters: [{ geometry, matrix? }], all in truck space
  const count = targets.reduce((n, t) => n + t.geometry.attributes.position.count, 0), H = Math.ceil(count / W);
  const P = new Float32Array(count * 3), Nn = new Float32Array(count * 3), I = new Float32Array(count); let o = 0; const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const t of targets) {
    const p = t.geometry.attributes.position, n = t.geometry.attributes.normal; if (t.matrix) nm.getNormalMatrix(t.matrix); t.offset = o;
    for (let i = 0; i < p.count; i++, o++) { v.fromBufferAttribute(p, i); if (t.matrix) v.applyMatrix4(t.matrix); v.toArray(P, o * 3); v.fromBufferAttribute(n, i); if (t.matrix) v.applyMatrix3(nm).normalize(); v.toArray(Nn, o * 3); I[o] = o; }
  }
  // ---- depth pass
  const drt = new THREE.WebGLRenderTarget(res, res, { depthBuffer: true, format: THREE.RedFormat }); drt.depthTexture = new THREE.DepthTexture(res, res, THREE.FloatType); drt.depthTexture.minFilter = drt.depthTexture.magFilter = THREE.NearestFilter;
  const dm = new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, vertexShader: 'void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  const ds = new THREE.Scene(); for (const c of casters) { const m = new THREE.Mesh(c.geometry, dm); m.frustumCulled = false; if (c.matrix) { m.matrixAutoUpdate = false; m.matrix.copy(c.matrix); } ds.add(m); } ds.updateMatrixWorld(true); ds.matrixWorldAutoUpdate = false;
  const cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 6);
  // ---- accumulation: one point per vertex into a W × H target with two attachments
  const acc = new THREE.WebGLRenderTarget(W, H, { count: 2, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P, 3)); pg.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); pg.setAttribute('aI', new THREE.BufferAttribute(I, 1));
  const uni = { uDir: { value: new THREE.Vector3() }, uM: { value: new THREE.Matrix4() }, uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, tD: { value: drt.depthTexture } };
  const pm = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: uni, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `in float aI; uniform vec3 uDir; uniform mat4 uM; uniform highp sampler2D tD; flat out float vW;
      void main(){ float c = dot(normal, uDir); vW = 0.0;
        if (c > 0.0) { vec4 q = uM*vec4(position + normal*0.004 + uDir*0.004, 1.0); vec3 s = q.xyz*0.5 + 0.5; ivec2 p = ivec2(floor(s.xy*${res}.0 - 0.5)); float vis = 0.0;
          for (int k = 0; k < 4; k++) { float d = texelFetch(tD, clamp(p + ivec2(k & 1, k >> 1), ivec2(0), ivec2(${res - 1})), 0).r; vis += step(s.z, d + 0.0012); }
          vW = c*vis*0.25; }
        gl_Position = vec4((vec2(mod(aI, ${W}.0), floor(aI/${W}.0)) + 0.5)/vec2(${W}.0, ${H}.0)*2.0 - 1.0, 0.0, 1.0); gl_PointSize = 1.0; }`,
    fragmentShader: 'flat in float vW; uniform vec4 uA, uB; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; void main(){ if (vW <= 0.0) discard; o0 = uA*vW; o1 = uB*vW; }',
  });
  const pts = new THREE.Points(pg, pm); pts.frustumCulled = false; const ps = new THREE.Scene(); ps.add(pts); const nc = new THREE.Camera();
  const keep = renderer.getRenderTarget(); renderer.setRenderTarget(acc); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(0, 1);
  const d = new THREE.Vector3(), c0 = new THREE.Vector3(...CENTER), norm = directions / 4; // Σ cos over a hemisphere of a uniform sphere set
  for (let i = 0; i < directions; i++) {
    const y = 1 - (i + 0.5) / directions * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996323; d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    if (d.y > 0.86) continue;                                  // straight up is always roof
    const hx = Math.abs(d.x); let k; if (-d.z > hx * 0.8) k = d.y < 0 ? 0 : d.y < 0.37 ? 1 : 2; else if (d.z > hx * 0.9) k = 7; else k = (d.x < 0 ? 3 : 5) + (d.y < 0 ? 0 : 1);
    cam.position.copy(c0).addScaledVector(d, 3); cam.up.set(0, 1, 0); cam.lookAt(c0); cam.updateMatrixWorld();
    renderer.setRenderTarget(drt); renderer.clear(); renderer.render(ds, cam);
    uni.uDir.value.copy(d); uni.uM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const w = [0, 0, 0, 0, 0, 0, 0, 0]; w[k] = 1 / norm; uni.uA.value.set(...w.slice(0, 4)); uni.uB.value.set(...w.slice(4));
    renderer.setRenderTarget(acc); renderer.render(ps, nc);
  }
  // ---- read back, smooth over the mesh, store
  const out = [0, 1].map(k => { const h = new Uint16Array(W * H * 4); renderer.readRenderTargetPixels(acc, 0, 0, W, H, h, undefined, k); const f = new Float32Array(h.length); for (let i = 0; i < h.length; i++) f[i] = THREE.DataUtils.fromHalfFloat(h[i]); return f; });
  renderer.setRenderTarget(keep); drt.depthTexture.dispose(); drt.dispose(); acc.dispose(); pg.dispose(); pm.dispose(); dm.dispose();
  const avg = new Float32Array(8);
  for (const t of targets) {
    const n = t.geometry.attributes.position.count, ix = t.geometry.index.array, nn = t.geometry.attributes.normal.array;
    const edges = new Uint32Array(ix.length * 2), share = new Float32Array(n).fill(1); let ne = 0; // neighbours with a similar normal only, so creases stay crisp
    for (let i = 0; i < ix.length; i++) { const p = ix[i], q = ix[i % 3 === 2 ? i - 2 : i + 1]; if (nn[p * 3] * nn[q * 3] + nn[p * 3 + 1] * nn[q * 3 + 1] + nn[p * 3 + 2] * nn[q * 3 + 2] < 0.9) continue; edges[ne++] = p * 4; edges[ne++] = q * 4; share[p] += 0.5; share[q] += 0.5; }
    [0, 1].forEach(k => {
      let a = out[k].slice(t.offset * 4, (t.offset + n) * 4);
      for (let pass = 0; pass < 2; pass++) {
        const b = a.slice();
        for (let i = 0; i < ne; i += 2) { const p = edges[i], q = edges[i + 1]; b[p] += a[q] * 0.5; b[p + 1] += a[q + 1] * 0.5; b[p + 2] += a[q + 2] * 0.5; b[p + 3] += a[q + 3] * 0.5; b[q] += a[p] * 0.5; b[q + 1] += a[p + 1] * 0.5; b[q + 2] += a[p + 2] * 0.5; b[q + 3] += a[p + 3] * 0.5; }
        for (let i = 0; i < n; i++) for (let m = 0; m < 4; m++) b[i * 4 + m] /= share[i]; a = b;
      }
      for (let i = 0; i < n; i++) for (let m = 0; m < 4; m++) avg[k * 4 + m] += a[i * 4 + m] / count;
      t.geometry.setAttribute('aW' + k, new THREE.BufferAttribute(a, 4));
    });
  }
  return avg;
}
