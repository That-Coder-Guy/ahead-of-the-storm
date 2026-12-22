// World-snapped instanced tiles around the camera. The tile mesh lists its plants in order of rank, so a tile whose best
// density is only 30 % draws little more than the first 30 % of the index buffer: each layer owns a few meshes with different draw ranges.
import * as THREE from 'three';
import { hash, roadX, groundHeight, ROAD } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';

const PARTS = [0.12, 0.25, 0.45, 0.7, 1];
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class TileLayer {
  /** o: { name, size (m), fade [in0,in1,out0,out1] (m), geometry, material, order, vergeReach, skip } vergeReach stretches the fade
   *  next to the highway; skip(i, j, x, z) → true when nothing can grow in that tile */
  constructor(o) {
    Object.assign(this, o); this.vergeReach ||= 1;
    const span = Math.ceil(o.fade[3] * this.vergeReach / o.size) * 2 + 2, n = o.geometry.index.count;
    this.parts = PARTS.map(f => {
      const g = new THREE.InstancedBufferGeometry(); for (const k in o.geometry.attributes) g.setAttribute(k, o.geometry.attributes[k]);
      g.setIndex(o.geometry.index); g.setDrawRange(0, Math.ceil(n * f / 3) * 3);
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(span * span * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', attr);
      const mesh = new THREE.Mesh(g, o.material); mesh.frustumCulled = false; mesh.layers.set(o.layer ?? LAYER.NO_MIRROR); mesh.renderOrder = o.order;
      return { f, g, mesh, attr, n: 0 };
    });
  }

  addTo(group) { for (const p of this.parts) group.add(p.mesh); return this; }

  /** Choose the visible tiles. cx, cz: camera in world space */
  select(origin, cx, cz, frustum, sphere, detail = 1) {
    const S = this.size, [in0, in1, out0, out1] = this.fade, half = S * 0.7072, R = out1 * this.vergeReach, parts = this.parts;
    for (const p of parts) p.n = 0;
    const y = groundHeight(cx, cz) + 0.4;             // the land is flat enough over a layer's reach to share one height
    const i0 = Math.floor((cx - R) / S), i1 = Math.floor((cx + R) / S), j0 = Math.floor((cz - R) / S), j1 = Math.floor((cz + R) / S);
    for (let j = j0; j <= j1; j++) {
      const mz = (j + 0.5) * S, rx = roadX(mz);
      for (let i = i0; i <= i1; i++) {
        const mx = (i + 0.5) * S, d = Math.hypot(mx - cx, mz - cz), u = Math.abs(mx - rx), verge = this.vergeReach > 1 && u < 13, k = verge ? this.vergeReach : 1;
        if (d - half > out1 * k || d + half < in0 || u + half < ROAD.shoulderHalf - 0.6) continue;
        sphere.center.set(mx - origin.x, y, mz - origin.z); sphere.radius = half + 1.3 + 0.02 * d;
        if (!frustum.intersectsSphere(sphere) || (this.skip && this.skip(i, j, mx, mz))) continue;
        const want = Math.min(ss(in0, in1, d + half), 1 - ss(out0 * k, out1 * k, d - half)) * 1.15 * detail; if (want <= 0) continue;
        const p = parts.find(q => q.f >= want) || parts[parts.length - 1], a = p.attr.array, n = p.n++ * 4;
        a[n] = i * S - origin.x; a[n + 1] = j * S - origin.z; a[n + 2] = Math.floor(hash(i, j, 77) * 8) + (verge ? 8 : 0); a[n + 3] = hash(i, j, 78);
      }
    }
    for (const p of parts) {
      p.g.instanceCount = p.n; p.mesh.visible = p.n > 0;
      if (p.n) { p.attr.clearUpdateRanges(); p.attr.addUpdateRange(0, p.n * 4); p.attr.needsUpdate = true; }
    }
  }
}
