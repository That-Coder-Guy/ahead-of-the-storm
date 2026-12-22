// InstancedMesh wrapper. Instances are written relative to a pool origin (a rebase multiple), so a floating-origin jump
// only moves the mesh. Pools are refilled whenever the truck has travelled some distance, not every frame.
import * as THREE from 'three';

/** What a worker made, as a geometry: { name: Float32Array, …, index } */
export function geometryOf({ index, ...attributes }) {
  const g = new THREE.BufferGeometry(); for (const k in attributes) g.setAttribute(k, new THREE.BufferAttribute(attributes[k], k === 'uv' || k === 'aMat' ? 2 : k === 'aT' ? 4 : 3));
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}

export class Pool {
  /** opt: near/far (shadow cascades), radius (instance bounding radius), layer, order */
  constructor(ctx, geometry, material, cap, opt = {}) {
    this.ctx = ctx; this.cap = cap; this.count = 0; this.ox = 0; this.oz = 0; this.r = opt.radius ?? (geometry.boundingSphere?.radius ?? 2) + 1;
    const g = this.g = geometry.clone(); // shares nothing dynamic between pools
    this.inst = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.lamp = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.inst.setUsage(THREE.DynamicDrawUsage); this.lamp.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aInst', this.inst); g.setAttribute('aLamp', this.lamp);
    const m = this.mesh = new THREE.InstancedMesh(g, material, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = 0; m.visible = false; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1); m.name = opt.name || material.name;
    if (opt.layer) m.layers.set(opt.layer); if (opt.order) m.renderOrder = opt.order;
    ctx.scene.add(m);
    if (opt.near || opt.far) ctx.shadows.add(m, { near: !!opt.near, far: !!opt.far });
  }
  begin() { this.count = 0; this.ox = this.ctx.origin.x; this.oz = this.ctx.origin.z; this.b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; return this; }
  /** world position; m = 9 numbers (columns of the rotation-scale part) or null; inst = [x,y,z,w]; lamp = world [x,y,z,w] or undefined */
  add(x, y, z, m, a = 0, b = 0, c = 0, d = 0, lamp) {
    const n = this.count; if (n >= this.cap) return; this.count++;
    const e = this.mesh.instanceMatrix.array, o = n * 16; x -= this.ox; z -= this.oz;
    e[o] = m[0]; e[o + 1] = m[1]; e[o + 2] = m[2]; e[o + 3] = 0; e[o + 4] = m[3]; e[o + 5] = m[4]; e[o + 6] = m[5]; e[o + 7] = 0; e[o + 8] = m[6]; e[o + 9] = m[7]; e[o + 10] = m[8]; e[o + 11] = 0;
    e[o + 12] = x; e[o + 13] = y; e[o + 14] = z; e[o + 15] = 1;
    const i = this.inst.array, q = n * 4; i[q] = a; i[q + 1] = b; i[q + 2] = c; i[q + 3] = d;
    const l = this.lamp.array; if (lamp) { l[q] = lamp[0] - this.ox; l[q + 1] = lamp[1]; l[q + 2] = lamp[2] - this.oz; l[q + 3] = lamp[3]; } else l[q + 3] = 0;
    const B = this.b; if (x < B[0]) B[0] = x; if (y < B[1]) B[1] = y; if (z < B[2]) B[2] = z; if (x > B[3]) B[3] = x; if (y > B[4]) B[4] = y; if (z > B[5]) B[5] = z;
  }
  end() {
    const m = this.mesh, n = this.count; m.count = n; m.visible = n > 0; if (!n) return;
    for (const [at, s] of [[m.instanceMatrix, 16], [this.inst, 4], [this.lamp, 4]]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * s); at.needsUpdate = true; }
    const B = this.b, s = m.boundingSphere; s.center.set((B[0] + B[3]) / 2, (B[1] + B[4]) / 2, (B[2] + B[5]) / 2); s.radius = Math.hypot(B[3] - B[0], B[4] - B[1], B[5] - B[2]) / 2 + this.r;
    this.place();
  }
  /** call every frame: follow the floating origin */
  place() { const o = this.ctx.origin; this.mesh.position.set(this.ox - o.x, 0, this.oz - o.z); }
}

/** rotation (yaw about y, optional lean) × scale as the 9 numbers Pool.add wants */
const _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
export function basis(yaw = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  _e.set(rx, yaw, rz, 'YXZ'); const a = _m.makeRotationFromEuler(_e).elements;
  return [a[0] * sx, a[1] * sx, a[2] * sx, a[4] * sy, a[5] * sy, a[6] * sy, a[8] * sz, a[9] * sz, a[10] * sz];
}
