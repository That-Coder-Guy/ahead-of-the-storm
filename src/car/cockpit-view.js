// Draw only what the driver can see. After the light bake, triangles that face away from everywhere his head can be are left out.
// The rest is put in order: three bands (roof, middle, floor), each sorted by direction around the head and, within a direction, nearest first,
// so that little is shaded twice. A band is one draw call that covers just the directions in view.
import * as THREE from 'three';
import { EYE, LEAN } from '../core/dims.js';

const HEAD = [0.24, 0.19, 0.19];               // how far the eye strays from EYE on each axis (view.js)
const EYES = [EYE, EYE.map((x, i) => x + LEAN[i])]; // ahead, and leaning over to look back; what neither sees is not seen on the way either
const BINS = 32, BANDS = [0.55, -0.62], RUN = 48; // directions per turn; elevations between the bands, rad; triangles that stay together
const TAU = Math.PI * 2;

/** Leave out what faces away from every eye point. eyes: [[x, y, z]…] in the space of the geometry, each with the reach of the head around it. */
export function facingOnly(g, eyes = EYES, reach = HEAD) {
  const p = g.attributes.position.array, ix = g.index.array, out = new Uint32Array(ix.length); let n = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, r = Math.abs(x) * reach[0] + Math.abs(y) * reach[1] + Math.abs(z) * reach[2];
    for (const e of eyes) if (x * (e[0] - p[a]) + y * (e[1] - p[a + 1]) + z * (e[2] - p[a + 2]) + r > 0) { out[n++] = ix[i]; out[n++] = ix[i + 1]; out[n++] = ix[i + 2]; break; }
  }
  return out.slice(0, n);
}

/** The bands of a mesh that stands still in truck space, as plain arrays: this part of the work needs no page (cockpit-form.js) */
export function arrange(geometry, cull = true) {
  const p = geometry.attributes.position.array, ix = cull ? facingOnly(geometry) : geometry.index.array, runs = []; let run = null;
  for (let i = 0; i < ix.length; i += 3) {
    let x = -EYE[0] * 3, y = -EYE[1] * 3, z = -EYE[2] * 3; for (let k = 0; k < 3; k++) { const o = ix[i + k] * 3; x += p[o]; y += p[o + 1]; z += p[o + 2]; }
    const flat = Math.hypot(x, z), e = Math.atan2(y, flat), key = (e > BANDS[0] ? 0 : e > BANDS[1] ? 1 : 2) * BINS + Math.min(BINS - 1, Math.floor((Math.atan2(x, -z) / TAU + 0.5) * BINS));
    if (!run || run.key !== key || run.n === RUN) runs.push(run = { key, at: i, n: 0, d: 0 }); run.n++; run.d += Math.hypot(flat, y);
  }
  for (const r of runs) r.d /= r.n; runs.sort((a, b) => a.key - b.key || a.d - b.d);
  const bands = []; let k = 0;
  for (let b = 0; b < 3; b++) {
    const start = [0], boxes = [], idx = [];
    for (let j = 0; j < BINS; j++) { const box = new THREE.Box3(), v = new THREE.Vector3(); for (; k < runs.length && runs[k].key === b * BINS + j; k++) for (let i = runs[k].at, e = i + runs[k].n * 3; i < e; i++) { idx.push(ix[i]); box.expandByPoint(v.fromArray(p, ix[i] * 3)); } boxes.push(box); start.push(idx.length); }
    if (!idx.length) continue;
    const all = new Uint32Array(idx.length * 2); all.set(idx); all.set(idx, idx.length); // twice around, so that any arc of directions is one stretch
    for (let j = 1; j <= BINS; j++) start.push(idx.length + start[j]);
    bands.push({ index: all, start, boxes: boxes.map(b => [b.min.toArray(), b.max.toArray()]), outline: outline(p, idx, start) });
  }
  return bands;
}

/** Hangs the bands that arrange() found into the scene. Returns their meshes and aim(planes), to be called before drawing with viewPlanes(). */
export function driverView(arranged, geometry, material, parent, order = 0) {
  const meshes = [], bands = arranged.map(({ index, start, boxes, outline: { start: from, position, index: corners } }) => {
    const g = new THREE.BufferGeometry(); for (const n in geometry.attributes) g.setAttribute(n, geometry.attributes[n]); g.setIndex(new THREE.BufferAttribute(index, 1));
    const o = { start: from, geometry: new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3)).setIndex(new THREE.BufferAttribute(corners, 1)) };
    const m = new THREE.Mesh(g, material); m.userData.outline = o.geometry; m.frustumCulled = false; m.renderOrder = order; parent.add(m); meshes.push(m); return { m, start, boxes: boxes.map(([a, b]) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b))), o };
  });
  return { meshes, aim(planes) {
    for (const { m, start, boxes, o } of bands) { // the arc is everything but the longest gap
      let gap = 0, end = 0, len = 0; for (let j = 0; j < BINS * 2; j++) { if (seen(planes, boxes[j % BINS])) len = 0; else if (++len > gap) { gap = len; end = j + 1; } }
      const a = end % BINS, n = Math.max(BINS - gap, 0); m.geometry.setDrawRange(start[a], start[a + n] - start[a]); o.geometry.setDrawRange(o.start[a], o.start[a + n] - o.start[a]); m.visible = n > 0;
    }
  } };
}

const CRUMB = 6e-6;                            // m², twice the area of the smallest triangle that counts for the outline
/** The same triangles for stamping out what the cab hides (pipeline.js): corners shared, positions alone, no crumbs. In the same order, so that
    the arc in view is one stretch here too. */
function outline(p, idx, start) {
  const bits = new Uint32Array(p.buffer, p.byteOffset, p.length), size = 2 ** Math.ceil(Math.log2(idx.length + 2)), slots = new Int32Array(size).fill(-1), corner = new Uint32Array(size), pos = [], out = [], at = [0];
  const share = i => {
    const a = bits[i * 3], b = bits[i * 3 + 1], c = bits[i * 3 + 2]; let h = Math.imul(a ^ Math.imul(b ^ Math.imul(c, 0x9e3779b1), 0x85ebca6b), 0xc2b2ae35); h = (h ^ h >>> 15) & size - 1;
    while (slots[h] >= 0) { const s = slots[h] * 3; if (bits[s] === a && bits[s + 1] === b && bits[s + 2] === c) return corner[h]; h = h + 1 & size - 1; }
    slots[h] = i; pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); return corner[h] = pos.length / 3 - 1;
  };
  for (let j = 1; j <= BINS; j++) {
    for (let i = start[j - 1]; i < start[j]; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > CRUMB) out.push(share(idx[i]), share(idx[i + 1]), share(idx[i + 2]));
    } at.push(out.length);
  }
  const n = out.length, all = new Uint32Array(n * 2); all.set(out); all.set(out, n); for (let j = 1; j <= BINS; j++) at.push(n + at[j]);
  return { start: at, position: new Float32Array(pos), index: all };
}
const seen = (planes, box) => { if (box.isEmpty()) return false; for (let k = 0; k < 4; k++) { const q = planes[k]; if (q.normal.x * (q.normal.x > 0 ? box.max.x : box.min.x) + q.normal.y * (q.normal.y > 0 ? box.max.y : box.min.y) + q.normal.z * (q.normal.z > 0 ? box.max.z : box.min.z) + q.constant < 0) return false; } return true; };

const frustum = new THREE.Frustum(), M = new THREE.Matrix4();
/** Planes of the view in truck space; the first four are its sides. (Near and far differ between the passes.) */
export const viewPlanes = (camera, truck) => frustum.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(truck.matrixWorld)).planes;

/** Run f(renderer) when the outside picture is finished and the cockpit is about to be drawn. */
export function beforeCockpit(ctx, f) {
  const s = ctx.cockpit, list = s.userData.before ||= [];
  if (!list.length) s.onBeforeRender = (r, scene, camera, target) => { if (camera !== ctx.camera) return; for (const g of list) g(r, camera); r.setRenderTarget(target); };
  list.push(f);
}
