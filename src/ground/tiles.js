// World-snapped tiles of plants around the camera, drawn in chunks. A tile is cut into cells; the plants of a cell are listed in
// order of rank and dealt into chunks of equal size, so a cell whose best density is only 30 % needs little more than the first
// 30 % of its chunks.
//
// Most of what a vertex needs is the same for its whole blade, and graphics cards are slow at long vertex shaders. So the
// nursery first works out every plant in a fragment shader, one texel of four textures each, and the vertex shader reads that.
// Much of that in turn is the same in every frame. It is worked out when a chunk first comes into view and stays in the chunk's
// own bed until the bed is needed for another one.
import * as THREE from 'three';
import { hash, roadX, groundHeight, ROAD } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { U } from '../core/uniforms.js';
import { Pass } from '../core/pass.js';
import { LIT_FRAGMENT, WORLD_PARS } from './shared.js';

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

export const PLANT_GLSL = /* glsl */`
uniform highp usampler2D tPlants;
uvec4 plantAt(int slot){ return texelFetch(tPlants, ivec2(slot & ${WIDTH - 1}, slot >> ${Math.log2(WIDTH)}), 0); }
vec2 unpack16(uint v){ return vec2(v & 0xffffu, v >> 16u)/65535.0; }
/* eight orientations and a per-tile seed hide the repetition */
vec2 orient(vec2 r, int o){ if (o >= 4) r = r.yx; if ((o & 2) != 0) r.x = 1.0 - r.x; if ((o & 1) != 0) r.y = 1.0 - r.y; return r; }
/* nothing within \`reach\` metres of c can show at the sides of the picture */
bool offScreen(vec3 c, float reach){
  vec4 q = projectionMatrix*(viewMatrix*vec4(c, 1.0)); float k = projectionMatrix[0][0]; return abs(q.x) - q.w > reach*sqrt(k*k + 1.0);
}
uniform sampler2D tHidden;
bool covered(vec2 q){ return all(lessThan(abs(q), vec2(1.0))) && textureLod(tHidden, q*0.5 + 0.5, 0.0).r > 0.5; }
/* a point that is certainly in the picture */
bool visible(vec3 c){ vec4 q = projectionMatrix*(viewMatrix*vec4(c, 1.0)); return q.w > 0.5 && all(lessThan(abs(q.xy), q.ww)) && (uMirror > 0.5 || textureLod(tHidden, q.xy/q.w*0.5 + 0.5, 0.0).r < 0.5); }
/* no part of a stem can show that is \`wide\` metres across and passes through four points: all are beyond one edge of the picture or behind the solid cab */
bool unseen(vec3 s0, vec3 s1, vec3 s2, vec3 s3, float wide){
  mat4 M = projectionMatrix*viewMatrix, q = mat4(M*vec4(s0, 1.0), M*vec4(s1, 1.0), M*vec4(s2, 1.0), M*vec4(s3, 1.0)); vec4 e = vec4(wide*projectionMatrix[1][1] + 0.02);
  vec4 x = vec4(q[0].x, q[1].x, q[2].x, q[3].x), y = vec4(q[0].y, q[1].y, q[2].y, q[3].y), w = vec4(q[0].w, q[1].w, q[2].w, q[3].w);
  if (all(greaterThan(abs(x) - w, e)) && abs(dot(sign(x), vec4(1.0))) > 3.5 || all(greaterThan(-y - w, e))) return true;
  if (uMirror > 0.5 || any(lessThan(w, vec4(0.5)))) return false;
  vec4 o = e*0.5/w; x /= w; y /= w; for (int i = 0; i < 4; i++) if (!covered(vec2(x[i] - o[i], y[i])) || !covered(vec2(x[i] + o[i], y[i]))) return false;
  return true;
}
`;

/** A chunk takes a block of 4 × plants/4 texels, ACROSS blocks stand side by side. BATCH chunks are one instance of the drawn mesh */
const ACROSS = 512, BATCH = 16;
export const PACK_GLSL = /* glsl */`
uint packColour(vec3 c){ c = clamp(c, 0.0, 65000.0); float e = max(floor(log2(max(max(c.r, c.g), max(c.b, 1e-6)))) + 1.0, -15.0); uvec3 m = min(uvec3(c*exp2(9.0 - e) + 0.5), 511u); return m.r | m.g << 9u | m.b << 18u | uint(e + 15.0) << 27u; }
vec3 unpackColour(uint v){ return vec3(uvec3(v, v >> 9u, v >> 18u) & 511u)*exp2(float(v >> 27u) - 24.0); }
uint pack8(vec4 v){ uvec4 b = uvec4(clamp(v, 0.0, 1.0)*255.0 + 0.5); return b.x | b.y << 8u | b.z << 16u | b.w << 24u; }
uint packPlace(vec2 v){ uvec2 b = uvec2(clamp((v + 0.25)/1.5, 0.0, 1.0)*65535.0 + 0.5); return b.x | b.y << 16u; }      /* in tiles; a plant can stand a little outside its own */
vec2 unpackPlace(uint v){ return vec2(v & 0xffffu, v >> 16u)*(1.5/65535.0) - 0.25; }
vec4 unpack8(uint v){ return vec4(uvec4(v, v >> 8u, v >> 16u, v >> 24u) & 255u)/255.0; }
`;

export class Nursery {
  constructor(renderer) {
    this.renderer = renderer; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.uHeight = { value: 64 };
    this.target = new THREE.WebGLRenderTarget(ACROSS * 4, this.uHeight.value, { count: 4, format: THREE.RGBAIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.quad = new THREE.BufferGeometry(); this.quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3)); this.quad.setIndex([0, 1, 2, 2, 1, 3]);
  }

  /** seed, plant: GLSL of one plant, { pars, main }: have vec4 aTile, int plant (of the chunk). seed fills uvec4 A, B once; plant reads them with seedAt(0 | 1) and
   *  fills A, B, C, D (A.w not 0) in every frame, or leaves through DROP.
   *  aTile: xz of the tile corner (render space), first plant slot·16 + orientation 0..7 (+8: mown verge), random seed.
   *  vertex: GLSL of one vertex, { pars, main }: has A, B, C, D, t (along the blade) and side (-1..1), sets vec3 `at` (render space) and vCol */
  layer(name, segs, chunk, uniforms, seed, plant, vertex, attr, beds) {
    const uRow = { value: 0 }, uChunks = { value: 0 }, verts = segs * 2 + 1, high = chunk / 4, own = { ...U, ...uniforms, uRow, uChunks };
    /** draws one block of `count` textures per chunk at `place` */
    const sower = (step, count, { pars, main }, attrs, place, scene) => {
      const m = new THREE.ShaderMaterial({
        name: step + name, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { ...own, uHeight: this.uHeight, uHigh: { value: high }, tBeds: { value: null } },
        vertexShader: `attribute vec4 aTile; attribute float aBed; uniform int uRow; uniform float uHeight, uHigh; flat varying vec4 vTile; flat varying ivec4 vBlock;
        void main(){ vTile = aTile; int bed = int(aBed), at = ${place}; vBlock = ivec4(bed % ${ACROSS}*4, bed/${ACROSS}*int(uHigh), at % ${ACROSS}*4, ${count > 2 ? 'uRow + ' : ''}at/${ACROSS}*int(uHigh)); gl_Position = vec4((vec2(vBlock.zw) + position.xy*vec2(4.0, uHigh))/vec2(${ACROSS * 4}.0, uHeight)*2.0 - 1.0, 0.0, 1.0); }`,
        fragmentShader: `${['A', 'B', 'C', 'D'].slice(0, count).map((v, i) => `layout(location = ${i}) out highp uvec4 ${v};`).join(' ')}
flat varying highp vec4 vTile; flat varying highp ivec4 vBlock; uniform mat4 projectionMatrix; uniform highp usampler2D tBeds[2];
#define aTile vTile
#define DROP return;
#define seedAt(i) texelFetch(tBeds[i], vBlock.xy + spot, 0)
${WORLD_PARS}${PACK_GLSL}${pars}
void main(){
  ${count > 2 ? 'A = B = C = D' : 'A = B'} = uvec4(0u);
  ivec2 spot = ivec2(gl_FragCoord.xy) - vBlock.zw; int plant = spot.y*4 + spot.x;
${main}
}`,
      });
      const g = new THREE.InstancedBufferGeometry(), mesh = new THREE.Mesh(g, m); g.setAttribute('position', this.quad.attributes.position); g.setIndex(this.quad.index); for (const k in attrs) g.setAttribute(k, attrs[k]);
      mesh.frustumCulled = false; scene.add(mesh); Pass.all.push({ mesh }); return mesh;
    };
    beds.seeder = sower('seed-', 2, seed, { aTile: beds.tiles, aBed: beds.places }, 'bed', new THREE.Scene()); beds.seeder.parent.matrixWorldAutoUpdate = false; beds.seeder.material.uniforms.uHeight = beds.uHeight;
    const blocks = sower('sow-', 4, plant, { aTile: attr, aBed: beds.used }, 'gl_InstanceID', this.scene); blocks.material.uniforms.tBeds.value = beds.target.textures;
    const draw = new THREE.ShaderMaterial({
      name: 'grass-' + name, side: THREE.DoubleSide, fragmentShader: LIT_FRAGMENT,
      uniforms: { ...own, uShape: { value: new THREE.Vector4(verts, segs, chunk, high) }, tSown: { value: this.target.textures } },
      vertexShader: `${WORLD_PARS}${PACK_GLSL}uniform highp usampler2D tSown[4]; uniform int uRow, uChunks; uniform vec4 uShape; centroid varying vec3 vCol;
${vertex.pars}
void main(){
  vCol = vec3(0.0); gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  /* whole divisions in floating point: integer ones are slow */
  float id = float(gl_VertexID) + 0.5, of = floor(id/uShape.x), box = floor((of + 0.5)/uShape.z); int plant = int(of - box*uShape.z), corner = int(id - of*uShape.x), chunk = int(box) + gl_InstanceID*${BATCH};
  if (chunk >= uChunks) return;
  ivec2 texel = ivec2((chunk & ${ACROSS - 1})*4 + (plant & 3), uRow + (chunk >> ${Math.log2(ACROSS)})*int(uShape.w) + (plant >> 2)); uvec4 A = texelFetch(tSown[0], texel, 0); if (A.w == 0u) return;
  uvec4 B = texelFetch(tSown[1], texel, 0), C = texelFetch(tSown[2], texel, 0), D = texelFetch(tSown[3], texel, 0);
  bool tipmost = corner == int(uShape.y)*2; float t = tipmost ? 1.0 : pow(float(corner >> 1)/uShape.y, 0.9), side = tipmost ? 0.0 : (corner & 1) == 0 ? -1.0 : 1.0; vec3 at;
${vertex.main}
  gl_Position = projectionMatrix*(viewMatrix*vec4(at, 1.0));
}`,
    });
    const g = new THREE.InstancedBufferGeometry(), idx = [];
    for (let b = 0; b < BATCH * chunk * verts; b += verts) for (let s = 0; s < segs; s++) { const a = b + s * 2; idx.push(a, a + 1, a + 2); if (s < segs - 1) idx.push(a + 2, a + 1, a + 3); }
    g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
    return { mesh: new THREE.Mesh(g, draw), show: n => { blocks.geometry.instanceCount = uChunks.value = n; g.instanceCount = Math.ceil(n / BATCH); }, sower: blocks, uRow, high };
  }

  /** Work out the plants of these layers as `camera` sees them now */
  sow(layers, camera) {
    const r = this.renderer, was = r.getRenderTarget(); for (const l of layers) l.beds.dig(r, camera);
    let rows = 0; for (const m of this.scene.children) m.visible = false;
    for (const l of layers) { if (!l.count) continue; l.uRow.value = rows; rows += Math.ceil(l.count / ACROSS) * l.high; l.sower.visible = true; }
    if (rows > this.uHeight.value) { this.uHeight.value = Math.ceil(rows * 1.35); this.target.setSize(ACROSS * 4, this.uHeight.value); }
    if (rows) { r.setRenderTarget(this.target); r.render(this.scene, camera); } r.setRenderTarget(was);
  }
}

/** Where the lasting part of every chunk in view is kept. A chunk's place: its tile, wrapped round a square that is wider than the layer reaches, and its number there */
class Beds {
  constructor(high, places, max) {
    const attr = n => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    Object.assign(this, { high, max, used: attr(1), tiles: attr(4), places: attr(1), bed: new Int32Array(places), uHeight: { value: 0 }, now: 0, ox: 0, oz: 0 });
    this.target = new THREE.WebGLRenderTarget(ACROSS * 4, 1, { count: 2, format: THREE.RGBAIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.clear(Math.ceil(max * 0.25 / ACROSS));
  }
  clear(rows = this.rows) {
    this.rows = rows; this.uHeight.value = rows * this.high; this.target.setSize(ACROSS * 4, rows * this.high); this.bed.fill(-1); this.fresh = 0;
    this.place = new Int32Array(rows * ACROSS).fill(-1); this.seen = new Uint32Array(rows * ACROSS); this.free = Array.from(this.place, (_, i) => i);
  }
  begin(origin) { this.now++; if (this.fresh && (this.ox !== origin.x || this.oz !== origin.z)) this.clear(); this.ox = origin.x; this.oz = origin.z; }
  drop(place) { const b = this.bed[place]; if (b < 0) return; this.bed[place] = this.place[b] = -1; this.free.push(b); }
  /** the bed of the chunk at `place`, a new one if need be; −1 if there is no room */
  find(place, x, z, which, seed) {
    let b = this.bed[place];
    if (b < 0) {
      if (!this.free.length) for (let i = 0; i < this.place.length; i++) if (this.seen[i] < this.now) this.drop(this.place[i]);
      if (!this.free.length || this.fresh >= this.max) return -1;
      b = this.free.pop(); this.bed[place] = b; this.place[b] = place; const n = this.fresh++, a = this.tiles.array; a[n * 4] = x; a[n * 4 + 1] = z; a[n * 4 + 2] = which; a[n * 4 + 3] = seed; this.places.array[n] = b;
    }
    this.seen[b] = this.now; return b;
  }
  dig(renderer, camera) {
    if (!this.fresh) return; for (const a of [this.tiles, this.places]) upload(a, this.fresh);
    this.seeder.geometry.instanceCount = this.fresh; this.fresh = 0; renderer.setRenderTarget(this.target); renderer.render(this.seeder.parent, camera);
  }
}
const upload = (a, n) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; };

export class TileLayer {
  /** o: { name, size (m), cells (per side), chunk (plants), ranks (from deal), fade [in0,in1,out0,out1] (m), layer(attribute) → from the nursery, order,
   *  vergeReach } vergeReach stretches the fade next to the highway */
  constructor(o) {
    Object.assign(this, o); this.vergeReach ||= 1; const C = o.cells, n = Math.PI * (o.fade[3] * this.vergeReach + o.size) ** 2 / (o.size * o.size);
    this.max = Math.ceil(n * o.ranks.reduce((s, c) => s + Math.ceil(c.ranks.length / o.chunk), 0));
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.each = o.ranks.reduce((s, c) => s + Math.ceil(c.ranks.length / o.chunk), 0); this.grid = Math.ceil(2 * o.fade[3] * this.vergeReach / o.size) + 2; this.tile = new Int32Array(this.grid ** 2 * 2).fill(1 << 30);
    this.beds = new Beds(o.chunk / 4, this.grid ** 2 * this.each, this.max);
    Object.assign(this, o.layer(this.attr, this.beds)); this.mesh.frustumCulled = false; this.mesh.layers.set(o.mask ?? LAYER.NO_MIRROR); this.mesh.renderOrder = o.order; this.count = 0; this.show(0);
    this.centres = Array.from({ length: 8 }, (_, w) => Float32Array.from(o.ranks.flatMap((_, c) => { let x = (c % C + 0.5) / C, z = (Math.floor(c / C) + 0.5) / C; if (w >= 4) [x, z] = [z, x]; if (w & 2) x = 1 - x; if (w & 1) z = 1 - z; return [x * o.size, z * o.size]; })));
    // chunks needed for a wanted density in steps of 1/64
    this.need = o.ranks.map(c => Uint16Array.from({ length: 65 }, (_, k) => Math.ceil(c.ranks.filter(r => r < k / 64).length / o.chunk)));
  }

  addTo(group) { group.add(this.mesh); return this; }

  /** Choose the visible cells. cx, cz: camera in world space */
  select(origin, cx, cz, frustum, detail = 1) {
    const S = this.size, [in0, in1, out0, out1] = this.fade, half = S * 0.7072, R = out1 * this.vergeReach, { chunk, ranks, centres, need, max, beds, each, grid, tile } = this, a = this.attr.array, used = beds.used.array; beds.begin(origin);
    const e = S / this.cells / 2, C = ranks.length, P = this.side ||= new Float64Array(16), y = groundHeight(cx, cz) + 0.4; let n = 0;   // the land is flat enough over a layer's reach to share one height
    const i0 = Math.floor((cx - R) / S), i1 = Math.floor((cx + R) / S), j0 = Math.floor((cz - R) / S), j1 = Math.floor((cz + R) / S);
    for (let k = 0; k < 4; k++) { const p = frustum.planes[k], q = p.normal; P[k * 4] = q.x; P[k * 4 + 1] = q.z; P[k * 4 + 2] = q.y * y + p.constant; P[k * 4 + 3] = Math.abs(q.y); }
    /** a box around x, z is outside one of the side planes */
    const out = (x, z, h, v) => { for (let k = 0; k < 16; k += 4) if (P[k] * x + P[k + 1] * z + P[k + 2] < -(Math.abs(P[k]) + Math.abs(P[k + 1])) * h - P[k + 3] * v) return true; return false; };
    for (let j = j0; j <= j1; j++) {
      const mz = (j + 0.5) * S, rx = roadX(mz);
      for (let i = i0; i <= i1; i++) {
        const mx = (i + 0.5) * S, dx = mx - cx, dz = mz - cz, d = Math.sqrt(dx * dx + dz * dz), u = Math.abs(mx - rx), verge = this.vergeReach > 1 && u < 13, k = verge ? this.vergeReach : 1;
        if (d - half > out1 * k || d + half < in0 || u + half < ROAD.shoulderHalf - 0.6) continue;
        const v = 1.3 + 0.02 * d; if (out(mx - origin.x, mz - origin.z, S / 2 + LEAN, v)) continue;
        const turn = Math.floor(hash(i, j, 77) * 8), seed = hash(i, j, 78), at = centres[turn], x0 = i * S - cx, z0 = j * S - cz, tx = i * S - origin.x, tz = j * S - origin.z, w = turn + (verge ? 8 : 0);
        const g = (((i % grid) + grid) % grid) * grid + ((j % grid) + grid) % grid; if (tile[g * 2] !== i || tile[g * 2 + 1] !== j) { for (let k = 0; k < each; k++) beds.drop(g * each + k); tile[g * 2] = i; tile[g * 2 + 1] = j; }
        for (let c = 0; c < C; c++) {
          const x = at[c * 2], z = at[c * 2 + 1], ax = Math.abs(x0 + x), az = Math.abs(z0 + z);
          const nx = Math.max(ax - e, 0), nz = Math.max(az - e, 0), near = Math.sqrt(nx * nx + nz * nz), far = Math.sqrt((ax + e) * (ax + e) + (az + e) * (az + e));
          const want = ss(in0, in1, far) * (1 - ss(out0 * k, out1 * k, near)) * 1.15 * detail; if (want <= 0) continue;
          const m = need[c][Math.min(64, Math.ceil(want * 64))]; if (!m || Math.abs(x0 + x + cx - rx) + e < ROAD.pavedHalf || (C > 1 && out(tx + x, tz + z, e + LEAN, v))) continue;
          for (let q = 0, f = ranks[c].first; q < m && n < max; q++) {
            const which = (f + q) * chunk * 16 + w, bed = beds.find(g * each + f + q, tx, tz, which, seed); if (bed < 0) { beds.clear(beds.rows * 2); return this.select(origin, cx, cz, frustum, detail); }
            used[n] = bed; const b = n++ * 4; a[b] = tx; a[b + 1] = tz; a[b + 2] = which; a[b + 3] = seed;
          }
        }
      }
    }
    this.count = n; this.show(n); this.mesh.visible = n > 0;
    if (n) { upload(this.attr, n); upload(beds.used, n); }
  }
}
