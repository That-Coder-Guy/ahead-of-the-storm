// A loose flock (blackbirds, starlings) that comes streaming away from the storm every now and then.
import * as THREE from 'three';
import { createWorldMaterial } from './shader.js';
import { roadX, groundHeight, hash } from '../core/world.js';

export function createBirds(ctx) {
  const N = Math.round(90 * ctx.quality.props), g = new THREE.InstancedBufferGeometry();
  // body and two wings in the xz plane, nose toward −z. uv.x: 0 body … 1 wing tip, drives the wing beat
  const p = [0, 0, -0.13, 0.025, 0, 0.02, 0, 0, 0.16, -0.025, 0, 0.02, 0.02, 0.01, -0.06, 0.02, 0.01, 0.05, 0.19, 0.01, 0.03, -0.02, 0.01, -0.06, -0.02, 0.01, 0.05, -0.19, 0.01, 0.03, 0.12, 0.01, -0.05, -0.12, 0.01, -0.05];
  const w = [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0.55, 0.55];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.map(v => v * 1.6), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(w.flatMap(v => [v, 0]), 2));
  g.setIndex([0, 3, 1, 1, 3, 2, 4, 5, 10, 10, 5, 6, 7, 11, 8, 11, 9, 8]);
  const s = new Float32Array(N * 4); for (let i = 0; i < N * 4; i++) s[i] = hash(i, 5, 99);
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = N;
  const uFlock = { value: new THREE.Vector4() }, uDir = { value: new THREE.Vector4() };
  const mat = createWorldMaterial({
    name: 'props:birds', side: THREE.DoubleSide, uniforms: { uFlock, uDir }, vertexPars: 'attribute vec4 aB; uniform vec4 uFlock, uDir;',
    vertexWorld: /* glsl */`{
      float t = uTime, h = aB.x*6.2832; vec3 q = vec3(aB.y - 0.5, aB.z - 0.5, aB.w - 0.5); q *= 1.0 + 2.0*dot(q, q);
      vec3 dir = vec3(uDir.x, 0.0, uDir.y), side = vec3(-dir.z, 0.0, dir.x);
      // the flock folds and stretches as one body, each bird wanders a little inside it
      float along = q.x*34.0, wave = sin(along*0.11 - t*0.8), wave2 = sin(along*0.07 + t*0.53 + 1.0);
      vec3 c = uFlock.xyz + dir*along*(1.0 + 0.35*sin(t*0.3)) + side*(q.y*13.0*(1.2 + wave2*0.6) + wave*7.0) + vec3(0.0, q.z*7.0*(1.2 + wave) + wave2*4.0, 0.0);
      c += vec3(sin(t*1.7 + h), sin(t*2.1 + h*1.7)*0.6, cos(t*1.4 + h*2.3))*1.1;
      // short bursts of wing beats, then a glide
      float beat = sin(t*(24.0 + 7.0*aB.y) + h)*step(0.0, sin(t*1.3 + h*3.0) + 0.55), lift = uv.x*uv.x*(beat*0.16 + 0.03);
      vec3 o = side*position.x*(1.0 - abs(beat)*0.25*uv.x) + vec3(0.0, position.y + lift, 0.0) - dir*position.z;
      float px = 2.0*length(c - uCamPos)/(projectionMatrix[1][1]*uRes.y); o *= max(1.0, px*5.5); // never thinner than the pixels can hold
      wp.xyz = c + o; wn = normalize(vec3(-side.x*beat*uv.x*sign(position.x), 1.0, -side.z*beat*uv.x*sign(position.x)));
    }`,
    surface: 's.albedo = vec3(0.012, 0.012, 0.014); s.roughness = 1.0; s.specular = 0.2; s.normal = normalize(V + vec3(0.0, 0.3, 0.0)); // silhouettes, no glints',
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'props:birds'; ctx.scene.add(mesh);

  let wait = 6, live = null, k = 0;
  function spawn(ahead = 420) {
    const c = ctx.car, h = i => hash(k, i, 1234); k++;
    const side = h(1) < 0.5 ? -1 : 1, z = c.z - ahead;
    live = { x: roadX(z) + side * (20 + 90 * h(2)), z, y: 18 + 26 * h(3), a: (h(4) - 0.5) * 0.5, v: 15 + 5 * h(5), t: 0 };
  }
  return {
    spawn, get live() { return live; },
    update(dt) {
      if (!live) {
        wait -= dt; mesh.visible = false;
        if (wait <= 0) { wait = 45 + 90 * hash(k, 8, 1); const s = ctx.storm.s; if (s > -11000 && s < -250 && ctx.U.uSunDir.value.y > -0.08) spawn(520); }
        if (!live) return;
      }
      const o = ctx.origin; live.t += dt; live.z += Math.cos(live.a) * live.v * dt; live.x += Math.sin(live.a) * live.v * dt; mesh.visible = true;
      uFlock.value.set(live.x - o.x, groundHeight(live.x, live.z) + live.y, live.z - o.z, 0); uDir.value.set(Math.sin(live.a), Math.cos(live.a), 0, 0);
      if (live.z - ctx.car.z > 260 || live.t > 70) live = null;
    },
  };
}
