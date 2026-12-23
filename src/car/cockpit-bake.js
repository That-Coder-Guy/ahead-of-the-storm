// Load-time light bake. For several hundred directions the cab is rendered to a depth map and every vertex checks whether it can
// see out that way. The cosine-weighted result is summed into 8 sky sectors (SECTORS in cockpit-mat.js) and stored as vertex attributes.
// All of it waits for nothing: the attributes are there at once, and get their values when the driver and the graphics card are done.
import * as THREE from 'three';

const W = 512, RES = 640;            // width of the result texture, size of the depth map
const CENTER = [0, 1.12, -0.38], HALF = 1.45;

/** Which of the 8 SECTORS a direction belongs to */
export const sector = d => { const x = Math.abs(d.x); return -d.z > x * 0.8 ? (d.y < 0 ? 0 : d.y < 0.37 ? 1 : 2) : d.z > x * 0.9 ? 7 : (d.x < 0 ? 3 : 5) + (d.y < 0 ? 0 : 1); };

/** Both programs, so that they can be asked for before the truck is built: [depth of the cab, one point per vertex into two attachments] */
export const bakeMaterials = () => [
  new THREE.ShaderMaterial({ name: 'cab-depth', side: THREE.DoubleSide, colorWrite: false, vertexShader: 'void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' }),
  new THREE.ShaderMaterial({
    name: 'cab-windows', glslVersion: THREE.GLSL3, uniforms: { uDir: { value: new THREE.Vector3() }, uM: { value: new THREE.Matrix4() }, uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, tD: { value: null }, uRows: { value: 1 } },
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `in float aI; uniform vec3 uDir; uniform mat4 uM; uniform float uRows; uniform highp sampler2D tD; flat out float vW;
      void main(){ float c = dot(normal, uDir); vW = 0.0;
        if (c > 0.0) { vec4 q = uM*vec4(position + normal*0.004 + uDir*0.004, 1.0); vec3 s = q.xyz*0.5 + 0.5; ivec2 p = ivec2(floor(s.xy*${RES}.0 - 0.5)); float vis = 0.0;
          for (int k = 0; k < 4; k++) { float d = texelFetch(tD, clamp(p + ivec2(k & 1, k >> 1), ivec2(0), ivec2(${RES - 1})), 0).r; vis += step(s.z, d + 0.0012); }
          vW = c*vis*0.25; }
        gl_Position = vec4((vec2(mod(aI, ${W}.0), floor(aI/${W}.0)) + 0.5)/vec2(${W}.0, uRows)*2.0 - 1.0, 0.0, 1.0); gl_PointSize = 1.0; }`,
    fragmentShader: 'flat in float vW; uniform vec4 uA, uB; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; void main(){ if (vW <= 0.0) discard; o0 = uA*vW; o1 = uB*vW; }',
  }),
];

/** targets: [{ geometry, matrix? }] geometries that receive aW0/aW1; casters: [{ geometry, matrix? }], all in truck space. Resolves to the mean weights. */
export async function bakeWindows(renderer, [dm, pm], targets, casters, { directions = 384 } = {}) {
  const count = targets.reduce((n, t) => n + t.geometry.attributes.position.count, 0), H = Math.ceil(count / W);
  const P = new Float32Array(count * 3), Nn = new Float32Array(count * 3), I = new Float32Array(count); let o = 0; const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const t of targets) {
    const p = t.geometry.attributes.position, n = t.geometry.attributes.normal; if (t.matrix) nm.getNormalMatrix(t.matrix); t.offset = o; t.n = p.count;
    if (t.matrix) for (let i = 0, k = o * 3; i < p.count; i++, k += 3) { v.fromBufferAttribute(p, i).applyMatrix4(t.matrix).toArray(P, k); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().toArray(Nn, k); } else { P.set(p.array, o * 3); Nn.set(n.array, o * 3); }
    o += p.count; t.weights = [0, 1].map(k => { const a = new THREE.BufferAttribute(new Float32Array(p.count * 4), 4); t.geometry.setAttribute('aW' + k, a); return a; });
  }
  for (let i = 0; i < count; i++) I[i] = i;
  // ---- depth pass
  const drt = new THREE.WebGLRenderTarget(RES, RES, { depthBuffer: true, format: THREE.RedFormat }); drt.depthTexture = new THREE.DepthTexture(RES, RES, THREE.FloatType); drt.depthTexture.minFilter = drt.depthTexture.magFilter = THREE.NearestFilter;
  const cab = new THREE.Mesh(merged(casters), dm); cab.frustumCulled = false; const ds = new THREE.Scene(); ds.add(cab); ds.matrixWorldAutoUpdate = false;
  const cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 6);
  // ---- accumulation
  const acc = new THREE.WebGLRenderTarget(W, H, { count: 2, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P, 3)); pg.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); pg.setAttribute('aI', new THREE.BufferAttribute(I, 1));
  const uni = pm.uniforms; uni.tD.value = drt.depthTexture; uni.uRows.value = H; const pts = new THREE.Points(pg, pm); pts.frustumCulled = false; const ps = new THREE.Scene(); ps.add(pts); ps.matrixWorldAutoUpdate = false; const nc = new THREE.Camera();
  await Promise.all([renderer.compileAsync(ds, cam), renderer.compileAsync(ps, nc)]);
  const list = [], norm = directions / 4; // Σ cos over a hemisphere of a uniform sphere set
  for (let i = 0; i < directions; i++) {
    const y = 1 - (i + 0.5) / directions * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996323, d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); if (d.y > 0.86) continue; // straight up is always roof
    list.push([d, sector(d)]);
  }
  const c0 = new THREE.Vector3(...CENTER), w = new Float32Array(8);
  for (let i = 0; i < list.length;) { // a few at a time: the page goes on in between
    const keep = renderer.getRenderTarget(); if (!i) { renderer.setRenderTarget(acc); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(0, 1); }
    for (const end = performance.now() + 12; i < list.length && performance.now() < end; i++) {
      const [d, k] = list[i]; cam.position.copy(c0).addScaledVector(d, 3); cam.up.set(0, 1, 0); cam.lookAt(c0); cam.updateMatrixWorld();
      renderer.setRenderTarget(drt); renderer.clear(); renderer.render(ds, cam);
      uni.uDir.value.copy(d); uni.uM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); w.fill(0); w[k] = 1 / norm; uni.uA.value.fromArray(w); uni.uB.value.fromArray(w, 4);
      renderer.setRenderTarget(acc); renderer.render(ps, nc);
    }
    renderer.setRenderTarget(keep); await new Promise(r => setTimeout(r, 0));
  }
  // ---- read back, smooth over the mesh, store
  const gl = renderer.getContext(), box = gl.createBuffer(), size = W * H * 16, out = [0, 1].map(() => new Float32Array(W * H * 4)), keep = renderer.getRenderTarget(); // three's own asynchronous reading begins with a question to the driver
  renderer.setRenderTarget(acc); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box); gl.bufferData(gl.PIXEL_PACK_BUFFER, size * 2, gl.STREAM_READ);
  for (const k of [0, 1]) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, k * size); } gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); renderer.setRenderTarget(keep);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost()) await new Promise(r => setTimeout(r, 4));
  gl.deleteSync(fence); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box); out.forEach((a, k) => gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, k * size, a)); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.deleteBuffer(box);
  for (const x of [drt.depthTexture, drt, acc, pg, cab.geometry, pm, dm]) x.dispose();
  const avg = new Float32Array(8);
  for (const t of targets) {
    const { n } = t, ix = t.geometry.index.array, nn = t.geometry.attributes.normal.array;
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
      t.weights[k].array.set(a); t.weights[k].needsUpdate = true;
    });
  }
  return avg;
}

/** One mesh of positions, in truck space */
function merged(parts) {
  const count = f => parts.reduce((n, { geometry: g }) => n + f(g), 0), pos = new Float32Array(count(g => g.attributes.position.count) * 3), idx = new Uint32Array(count(g => g.index.count)), p = new THREE.Vector3(); let v = 0, k = 0;
  for (const { geometry: g, matrix } of parts) {
    const a = g.attributes.position, ix = g.index.array; pos.set(a.array, v * 3); if (matrix) for (let i = v * 3, e = i + a.count * 3; i < e; i += 3) p.fromArray(pos, i).applyMatrix4(matrix).toArray(pos, i);
    for (let i = 0; i < ix.length; i++) idx[k++] = ix[i] + v; v += a.count;
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setIndex(new THREE.BufferAttribute(idx, 1));
}
