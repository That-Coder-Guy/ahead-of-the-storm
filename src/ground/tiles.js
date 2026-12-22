// World-snapped tiles of plants around the camera, drawn in chunks. A tile is cut into cells; the plants of a cell are listed in
// order of rank and dealt into chunks of equal size, so a cell whose best density is only 30 % needs little more than the first
// 30 % of its chunks. One layer is one draw: an instance is one chunk of one cell, and the vertex shader looks its plants up in a texture.
import * as THREE from 'three';
import { hash, roadX, groundHeight, ROAD } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LEAN = 1.6, WIDTH = 1024;       // how far a plant can stick out of its cell, m; width of the plant textures

/** Deals plants (x and z 0..1 in the tile, in order of rank) into cells and chunks. order: plant of every slot or -1, cells: { first, count } in slots */
export function deal(plants, cells, chunk) {
  const lists = Array.from({ length: cells * cells }, () => []), order = [], out = [];
  plants.forEach((p, i) => lists[Math.min(cells - 1, Math.floor(p.z * cells)) * cells + Math.min(cells - 1, Math.floor(p.x * cells))].push(i));
  for (const l of lists) { out.push({ first: order.length / chunk, ranks: l.map(i => plants[i].rank) }); order.push(...l); while (order.length % chunk) order.push(-1); }
  return { order, cells: out };
}

/** texels: Uint32Array, four per plant slot */
export function plantTexture(texels) {
  const h = Math.ceil(texels.length / 4 / WIDTH), d = new Uint32Array(WIDTH * h * 4); d.set(texels);
  const t = new THREE.DataTexture(d, WIDTH, h, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); t.internalFormat = 'RGBA32UI'; t.needsUpdate = true; return t;
}

/* aTile: xz of the tile corner (render space), first plant slot·16 + orientation 0..7 (+8: mown verge), random seed */
export const PLANT_GLSL = /* glsl */`
attribute vec4 aTile; uniform highp usampler2D tPlants;
uvec4 plantAt(int slot){ return texelFetch(tPlants, ivec2(slot & ${WIDTH - 1}, slot >> ${Math.log2(WIDTH)}), 0); }
vec2 unpack16(uint v){ return vec2(v & 0xffffu, v >> 16u)/65535.0; }
/* eight orientations and a per-tile seed hide the repetition */
vec2 orient(vec2 r, int o){ if (o >= 4) r = r.yx; if ((o & 2) != 0) r.x = 1.0 - r.x; if ((o & 1) != 0) r.y = 1.0 - r.y; return r; }
/* nothing within \`reach\` metres of c can show at the sides of the picture */
bool offScreen(vec3 c, float reach){
  vec4 q = projectionMatrix*(viewMatrix*vec4(c, 1.0)); float k = projectionMatrix[0][0]; return abs(q.x) - q.w > reach*sqrt(k*k + 1.0);
}
uniform sampler2D tHidden;
/* the solid cab covers this point of the outside view */
float covered(vec3 c){ vec4 q = projectionMatrix*(viewMatrix*vec4(c, 1.0)); return q.w > 0.1 ? step(0.5, textureLod(tHidden, q.xy/q.w*0.5 + 0.5, 0.0).r)*step(max(abs(q.x), abs(q.y)), q.w) : 0.0; }
`;

export class TileLayer {
  /** o: { name, size (m), cells (per side), chunk (plants), ranks (from deal), fade [in0,in1,out0,out1] (m), geometry (one chunk), material, order,
   *  vergeReach, skip } vergeReach stretches the fade next to the highway; skip(i, j, x, z) → true when nothing can grow in that tile */
  constructor(o) {
    Object.assign(this, o); this.vergeReach ||= 1; const C = o.cells, n = Math.PI * (o.fade[3] * this.vergeReach + o.size) ** 2 / (o.size * o.size);
    this.max = Math.ceil(n * o.ranks.reduce((s, c) => s + Math.ceil(c.ranks.length / o.chunk), 0));
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage); o.geometry.setAttribute('aTile', this.attr);
    this.mesh = new THREE.Mesh(o.geometry, o.material); this.mesh.frustumCulled = false; this.mesh.layers.set(o.layer ?? LAYER.NO_MIRROR); this.mesh.renderOrder = o.order; this.count = 0;
    this.centres = Array.from({ length: 8 }, (_, w) => Float32Array.from(o.ranks.flatMap((_, c) => { let x = (c % C + 0.5) / C, z = (Math.floor(c / C) + 0.5) / C; if (w >= 4) [x, z] = [z, x]; if (w & 2) x = 1 - x; if (w & 1) z = 1 - z; return [x * o.size, z * o.size]; })));
    // chunks needed for a wanted density in steps of 1/64
    this.need = o.ranks.map(c => Uint16Array.from({ length: 65 }, (_, k) => Math.ceil(c.ranks.filter(r => r < k / 64).length / o.chunk)));
    this.tiles = new Map();
  }

  addTo(group) { group.add(this.mesh); return this; }

  /** Choose the visible cells. cx, cz: camera in world space */
  select(origin, cx, cz, frustum, detail = 1) {
    const S = this.size, [in0, in1, out0, out1] = this.fade, half = S * 0.7072, R = out1 * this.vergeReach, { chunk, ranks, centres, need, max } = this, a = this.attr.array;
    const e = S / this.cells / 2, C = ranks.length, P = frustum.planes, y = groundHeight(cx, cz) + 0.4; let n = 0;   // the land is flat enough over a layer's reach to share one height
    const i0 = Math.floor((cx - R) / S), i1 = Math.floor((cx + R) / S), j0 = Math.floor((cz - R) / S), j1 = Math.floor((cz + R) / S);
    /** a box around x, z is outside one of the side planes */
    const out = (x, z, h, v) => { for (let k = 0; k < 4; k++) { const p = P[k], q = p.normal; if (q.x * x + q.y * y + q.z * z + p.constant < -(Math.abs(q.x) + Math.abs(q.z)) * h - Math.abs(q.y) * v) return true; } return false; };
    for (let j = j0; j <= j1; j++) {
      const mz = (j + 0.5) * S, rx = roadX(mz);
      for (let i = i0; i <= i1; i++) {
        const mx = (i + 0.5) * S, d = Math.hypot(mx - cx, mz - cz), u = Math.abs(mx - rx), verge = this.vergeReach > 1 && u < 13, k = verge ? this.vergeReach : 1;
        if (d - half > out1 * k || d + half < in0 || u + half < ROAD.shoulderHalf - 0.6) continue;
        const v = 1.3 + 0.02 * d; if (out(mx - origin.x, mz - origin.z, S / 2 + LEAN, v) || (this.skip && this.skip(i, j, mx, mz))) continue;
        const turn = Math.floor(hash(i, j, 77) * 8), seed = hash(i, j, 78), at = centres[turn], x0 = i * S - cx, z0 = j * S - cz, tx = i * S - origin.x, tz = j * S - origin.z, w = turn + (verge ? 8 : 0);
        for (let c = 0; c < C; c++) {
          const x = at[c * 2], z = at[c * 2 + 1], ax = Math.abs(x0 + x), az = Math.abs(z0 + z);
          const near = Math.hypot(Math.max(ax - e, 0), Math.max(az - e, 0)), far = Math.hypot(ax + e, az + e);
          const want = ss(in0, in1, far) * (1 - ss(out0 * k, out1 * k, near)) * 1.15 * detail; if (want <= 0) continue;
          const m = need[c][Math.min(64, Math.ceil(want * 64))]; if (!m || Math.abs(x0 + x + cx - rx) + e < ROAD.pavedHalf || (C > 1 && out(tx + x, tz + z, e + LEAN, v))) continue;
          for (let q = 0, f = ranks[c].first; q < m && n < max; q++) { const b = n++ * 4; a[b] = tx; a[b + 1] = tz; a[b + 2] = (f + q) * chunk * 16 + w; a[b + 3] = seed; }
        }
      }
    }
    this.count = this.mesh.geometry.instanceCount = n; this.mesh.visible = n > 0;
    if (n) { this.attr.clearUpdateRanges(); this.attr.addUpdateRange(0, n * 4); this.attr.needsUpdate = true; }
  }
}
