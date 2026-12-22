// Fallback ground + painted road, used only when src/ground or src/road are absent, so other modules can be developed alone.
import * as THREE from 'three';
import { createWorldMaterial } from './material.js';

export function createDefaultGround(ctx) {
  // polar grid centred on the camera, exponentially spaced rings
  const R = 150, A = 256, pos = [], idx = [];
  for (let r = 0; r <= R; r++) { const d = r === 0 ? 0 : 0.6 * Math.pow(24000 / 0.6, (r - 1) / (R - 1)); for (let a = 0; a < A; a++) { const t = a / A * Math.PI * 2; pos.push(Math.cos(t) * d, 0, Math.sin(t) * d); } }
  for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const b = (a + 1) % A, i = r * A + a, j = r * A + b; idx.push(i, j, i + A, j, j + A, i + A); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx);
  const m = createWorldMaterial({
    name: 'ground-default', side: THREE.DoubleSide,
    vertexWorld: 'wp.y = groundHeight(wp.xz);',
    surface: /* glsl */`
      float u = P.x - roadX(P.z), au = abs(u); float n = texture2D(tNoise, (P.xz + uOrigin.xy)/64.0).r; s.normal = groundNormal(P.xz, 0.4);
      s.albedo = mix(vec3(0.075, 0.11, 0.03), vec3(0.16, 0.16, 0.06), n); s.roughness = 0.95;
      if (crossDist(P.z) < ROAD_CROSS || au < ROAD_SHOULDER) { s.albedo = vec3(0.26, 0.22, 0.17); }
      if (au < ROAD_PAVED) { float wet = stormWet(P.xz); s.albedo = vec3(0.06)*(1.0 - 0.5*wet); s.roughness = mix(0.9, 0.12, wet);
        if (abs(au - ROAD_LANE) < 0.06) s.albedo = vec3(0.6); if (abs(u) < 0.06 && mod(P.z + uOrigin.y, 12.0) < 3.0) s.albedo = vec3(0.6, 0.4, 0.04); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; ctx.scene.add(mesh);
  return { update() { mesh.position.set(ctx.camera.position.x, 0, ctx.camera.position.z); } };
}
