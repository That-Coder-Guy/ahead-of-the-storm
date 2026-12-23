// Modelling toolkit for the truck: smooth grids, sweeps, bevelled plates, rounded boxes, and a Builder that
// merges parts into one buffer with per-vertex material data so the whole cabin is a couple of draw calls.
import * as THREE from 'three';

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const rnd = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

let DETAIL = 1;
/** Tessellation multiplier for the primitives below, set from the quality level before building. */
export const setDetail = k => { DETAIL = k; };
const fewer = (n, min) => Math.max(Math.min(n, min), Math.round(n * DETAIL));

/** Indexed geometry from flat arrays, with area-weighted smooth normals. */
export function geoFrom(pos, idx, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv || (pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return smooth(g);
}
export function smooth(g) {
  const p = g.attributes.position.array, ix = g.index.array, n = new Float32Array(p.length);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z; n[b] += x; n[b + 1] += y; n[b + 2] += z; n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}
export function flip(g) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; return g; }

/** Moves every point of a part and works out its normals again. */
export function warp(g, f) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { const q = f(p[i], p[i + 1], p[i + 2]); p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2]; } return smooth(g); }

/** f(u,v) → [x,y,z], nu × nv cells. Outward normal is dP/du × dP/dv. Closed directions share their seam. */
export function grid(nu, nv, f, { closeU = false, closeV = false, us, vs } = {}) {
  const cu = closeU ? nu : nu + 1, cv = closeV ? nv : nv + 1, pos = [], uv = [], idx = [];
  for (let j = 0; j < cv; j++) for (let i = 0; i < cu; i++) { const u = us ? us[i] : i / nu, v = vs ? vs[j] : j / nv; const p = f(u, v, i, j); pos.push(p[0], p[1], p[2]); uv.push(u, v); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * cu + i, b = j * cu + (i + 1) % cu, c = ((j + 1) % cv) * cu + (i + 1) % cu, d = ((j + 1) % cv) * cu + i;
    idx.push(a, b, c, a, c, d);
  }
  return geoFrom(pos, idx, uv);
}
/** The cells of a grid that keep(i, j) wants; the shading stays that of the whole */
export const cells = (g, across, keep) => { const h = g.clone(), ix = g.index.array, out = []; for (let i = 0; i < ix.length; i += 6) if (keep(i / 6 % across, Math.floor(i / 6 / across))) out.push(...ix.slice(i, i + 6)); h.setIndex(out); return h; };
const signedVolume = g => { const p = g.attributes.position.array, ix = g.index.array; let v = 0; for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return v; };
/** Make a (nearly) closed surface face outward. */
export const outward = g => (signedVolume(g) < 0 ? flip(g) : g);
/** Make an open surface face a point. */
export function facing(g, q) {
  const p = g.attributes.position.array, n = g.attributes.normal.array; let s = 0;
  for (let i = 0; i < p.length; i += 3) s += n[i] * (q[0] - p[i]) + n[i + 1] * (q[1] - p[i + 1]) + n[i + 2] * (q[2] - p[i + 2]);
  return s < 0 ? flip(g) : g;
}

/** Loft through rings (arrays of [x,y,z], equal length). closed: ring loops. caps: close both ends with rounded-off fans. */
export function loft(rings, { closed = true, caps = false } = {}) {
  const n = rings[0].length;
  let R = rings;
  if (caps) { // shrink copies toward the ring centre give the caps a soft edge
    const cen = r => { const c = [0, 0, 0]; r.forEach(p => { c[0] += p[0] / n; c[1] += p[1] / n; c[2] += p[2] / n; }); return c; };
    const cap = r => { const c = cen(r); return [r.map(p => p.map((x, k) => lerp(x, c[k], 0.5))), r.map(() => c)]; };
    const a = cap(rings[0]), b = cap(rings[rings.length - 1]); R = [a[1], a[0], ...rings, ...b];
  }
  const g = grid(closed ? n : n - 1, R.length - 1, (u, v, i, j) => R[j][i], { closeU: closed });
  return closed ? outward(g) : g;
}

/** Fillet the corners of a 2-D polyline. pts: [x,y,r?]. Returns a dense list of points. */
export function fillet(pts, { closed = true, seg = 5, step = 0 } = {}) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], r = p[2] || 0; if (!r || (!closed && (i === 0 || i === n - 1))) { out.push([p[0], p[1]]); continue; }
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; let ax = a[0] - p[0], ay = a[1] - p[1], bx = b[0] - p[0], by = b[1] - p[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); ax /= la; ay /= la; bx /= lb; by /= lb;
    const ang = Math.acos(clamp(ax * bx + ay * by, -1, 1)); const t = Math.min(r / Math.tan(ang / 2), la * 0.499, lb * 0.499), rr = t * Math.tan(ang / 2);
    let mx = ax + bx, my = ay + by; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml; const cx = p[0] + mx * rr / Math.sin(ang / 2), cy = p[1] + my * rr / Math.sin(ang / 2);
    const s0 = Math.atan2(p[1] + ay * t - cy, p[0] + ax * t - cx); let d = Math.atan2(p[1] + by * t - cy, p[0] + bx * t - cx) - s0; d = Math.atan2(Math.sin(d), Math.cos(d));
    for (let k = 0; k <= seg; k++) { const th = s0 + d * k / seg; out.push([cx + Math.cos(th) * rr, cy + Math.sin(th) * rr]); }
  }
  if (!step) return out;
  const res = []; const m = closed ? out.length : out.length - 1; // add points along long straights
  for (let i = 0; i < m; i++) { const a = out[i], b = out[(i + 1) % out.length], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < k; j++) res.push([lerp(a[0], b[0], j / k), lerp(a[1], b[1], j / k)]); }
  if (!closed) res.push(out[out.length - 1]);
  return res;
}
export const roundRect = (w, h, r, x = 0, y = 0, seg = 5, step = 0) => fillet([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]], { seg, step });

/** Sweep a closed 2-D section along a 3-D path. section: [[a,b]…] or t → section. Frames by parallel transport from `up`. */
export function sweep(path, section, { up = [0, 1, 0], closed = false, caps = true, twist } = {}) {
  const P = path.map(p => new THREE.Vector3(...p)), n = P.length, rings = [], X = new THREE.Vector3(), Y = new THREE.Vector3(...up), T = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = P[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = P[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    T.copy(b).sub(a).normalize(); X.crossVectors(T, Y).normalize(); if (!twist) Y.crossVectors(X, T).normalize(); const Yy = twist ? new THREE.Vector3().crossVectors(X, T).normalize() : Y;
    const s = typeof section === 'function' ? section(i / (closed ? n : n - 1)) : section;
    rings.push(s.map(([u, v]) => [P[i].x + X.x * u + Yy.x * v, P[i].y + X.y * u + Yy.y * v, P[i].z + X.z * u + Yy.z * v]));
  }
  if (closed) { const m = rings[0].length; return outward(grid(m, n, (u, v, i, j) => rings[j][i], { closeU: true, closeV: true })); }
  return loft(rings, { caps });
}
export const circle = (r, n = 10, ry = r) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * ry]);
/** Smooth curve through points (Catmull-Rom). */
export const curve = (pts, n = 24, closed = false, t = 0.5) => new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, 'centripetal', t).getPoints(n).slice(0, closed ? n : n + 1).map(p => [p.x, p.y, p.z]);
export const tube = (pts, r, { n = 24, m = 10, closed = false, up, smoothPath = true } = {}) => sweep(smoothPath ? curve(pts, n, closed) : pts, typeof r === 'function' ? t => circle(r(t), m) : circle(r, m), { closed, up });

/** Split long edges until none exceeds `max`, without cracks. */
export function subdivide(pos, idx, max) {
  for (let pass = 0; pass < 9; pass++) {
    const mid = new Map(), next = []; const L2 = max * max;
    const long = (a, b) => { const dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2]; return dx * dx + dy * dy + dz * dz > L2; };
    const m = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; let v = mid.get(k); if (v === undefined) { v = pos.length / 3; pos.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2); mid.set(k, v); } return v; };
    for (let i = 0; i < idx.length; i += 3) {
      let a = idx[i], b = idx[i + 1], c = idx[i + 2]; let e = (long(a, b) ? 1 : 0) | (long(b, c) ? 2 : 0) | (long(c, a) ? 4 : 0);
      if (!e) { next.push(a, b, c); continue; }
      if (e === 7) { const x = m(a, b), y = m(b, c), z = m(c, a); next.push(a, x, z, x, b, y, z, y, c, x, y, z); continue; }
      while (!(e & 1) || (e & 4 && !(e & 2))) { const t = a; a = b; b = c; c = t; e = (e >> 1) | ((e & 1) << 2); } // rotate so ab (and bc) are the split edges
      const x = m(a, b); if (e & 2) { const y = m(b, c); next.push(x, b, y, a, x, y, a, y, c); } else next.push(a, x, c, x, b, c);
    }
    if (!mid.size) break; idx = next;
  }
  return idx;
}

/** Smallest distance from the points of one closed outline to the lines of another */
const between = (a, b) => { let d = Infinity; for (const p of a) for (let i = 0; i < b.length; i++) { const q = b[i], r = b[(i + 1) % b.length], x = r.x - q.x, y = r.y - q.y, t = clamp(((p.x - q.x) * x + (p.y - q.y) * y) / (x * x + y * y || 1)); d = Math.min(d, Math.hypot(p.x - q.x - x * t, p.y - q.y - y * t)); } return d; };

/**
 * Flat plate in the XY plane, front face at z = 0 looking +Z, `depth` thick behind it, bevelled edges and holes.
 * outline / holes: arrays of [x,y]. bulge(x,y) → z offset shapes the front.
 */
export function plate(outline, holes = [], { depth = 0.01, bevel = 0.0015, seg = 3, max = 0.03, bulge, back = false } = {}) {
  seg = fewer(seg, 2); max /= DETAIL;
  const V2 = a => a.map(p => new THREE.Vector2(p[0], p[1]));
  const ccw = (a, want) => { const v = V2(a); if ((THREE.ShapeUtils.area(v) > 0) !== want) v.reverse(); return v; };
  const O = ccw(outline, true), H = holes.map(h => ccw(h, false));
  const inset = (v, d) => v.map((p, i) => { // move along the averaged inner normal (material side is on the left)
    const a = v[(i + v.length - 1) % v.length], b = v[(i + 1) % v.length]; let e1x = p.x - a.x, e1y = p.y - a.y, e2x = b.x - p.x, e2y = b.y - p.y; const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1; e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    let nx = -(e1y + e2y), ny = e1x + e2x; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const k = Math.min(1.8, 1 / Math.max(0.3, nx * -e1y + ny * e1x)); return new THREE.Vector2(p.x + nx * d * k, p.y + ny * d * k);
  });
  // where a hole leaves only a narrow rim, the two bevels must not meet: beyond that the front face turns over and covers the hole
  for (const [i, h] of H.entries()) for (const l of [O, ...H.slice(0, i)]) { const gap = Math.min(between(h, l), between(l, h)); if (bevel > gap * 0.45) bevel = gap * 0.45; }
  const loops = [O, ...H], inner = loops.map(l => inset(l, bevel));
  const tri = THREE.ShapeUtils.triangulateShape(inner[0], inner.slice(1)); const flat = inner.flat(); const pos = []; flat.forEach(p => pos.push(p.x, p.y, 0)); let idx = []; tri.forEach(t => idx.push(...t));
  // bevel and side walls share the front rim vertices so shading rounds over the edge
  let base = 0;
  loops.forEach((l, k) => {
    const n = l.length; let prev = Array.from({ length: n }, (_, i) => base + i);
    const rings = []; for (let s = 1; s <= seg; s++) { const a = s / seg * Math.PI / 2; rings.push([inset(l, bevel * (1 - Math.sin(a))), -bevel * (1 - Math.cos(a))]); } rings.push([l, -bevel - (depth - bevel) * 0.15]); rings.push([l, -depth]);
    for (const [r, z] of rings) { const cur = r.map(p => { pos.push(p.x, p.y, z); return pos.length / 3 - 1; }); for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(prev[i], cur[i], cur[j], prev[i], cur[j], prev[j]); } prev = cur; }
    base += n;
  });
  if (back) { const b = pos.length / 3; flat.forEach(p => pos.push(p.x, p.y, -depth)); tri.forEach(t => idx.push(b + t[0], b + t[2], b + t[1])); }
  idx = subdivide(pos, idx, max);
  if (bulge) for (let i = 0; i < pos.length; i += 3) pos[i + 2] += bulge(pos[i], pos[i + 1]);
  const uv = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i], pos[i + 1]);
  return geoFrom(pos, idx, uv);
}

/** Box with rounded edges, n subdivisions per axis (number or [x,y,z]); deform(p) edits points before normals are computed. */
export function roundBox(w, h, d, r, { n = 6, seg = 3, deform } = {}) {
  const pos = [], idx = [], layers = new Map(), H = [w / 2, h / 2, d / 2]; r = Math.min(r, ...H);
  seg = fewer(seg, 2); const N3 = (Array.isArray(n) ? n : [n, n, n]).map(k => (k > 20 ? k : fewer(k, 2)));
  const axis = k => { const c = [], L = H[k] - r, n = N3[k]; for (let i = 0; i < seg; i++) c.push([-L, -Math.cos(i / seg * Math.PI / 2)]); for (let i = 0; i <= n; i++) c.push([lerp(-L, L, i / n), 0]); for (let i = seg - 1; i >= 0; i--) c.push([L, Math.cos(i / seg * Math.PI / 2)]); return c; };
  const A = [axis(0), axis(1), axis(2)].map(c => c.map(([x, k]) => [x, k ? Math.sign(k) * Math.tan(Math.asin(Math.min(1, Math.abs(k))) * 0.5) : 0]));
  const same = (x, y, z) => { // faces share the points on their common edges, to 5 µm
    x = Math.round(x * 2e5); y = Math.round(y * 2e5) + x * 2 ** 24; z = Math.round(z * 2e5); let m = layers.get(z); if (!m) layers.set(z, m = new Map()); let v = m.get(y); if (v === undefined) m.set(y, v = pos.length / 3); return v;
  };
  for (let f = 0; f < 6; f++) {
    const k = f >> 1, s = f & 1 ? 1 : -1, a = (k + 1) % 3, b = (k + 2) % 3, id = [], q = [0, 0, 0], o = [0, 0, 0];
    for (let j = 0; j < A[b].length; j++) for (let i = 0; i < A[a].length; i++) {
      // direction on the rounded edge: project the cube-edge offsets onto a sphere
      q[k] = s * (H[k] - r); q[a] = A[a][i][0]; q[b] = A[b][j][0]; o[k] = s; o[a] = A[a][i][1]; o[b] = A[b][j][1];
      const l = Math.hypot(o[0], o[1], o[2]), x = q[0] + o[0] / l * r, y = q[1] + o[1] / l * r, z = q[2] + o[2] / l * r, v = same(x, y, z); if (v === pos.length / 3) pos.push(x, y, z); id.push(v);
    }
    const W = A[a].length; for (let j = 0; j < A[b].length - 1; j++) for (let i = 0; i < W - 1; i++) { const a0 = id[j * W + i], b0 = id[j * W + i + 1], c0 = id[(j + 1) * W + i + 1], d0 = id[(j + 1) * W + i]; const tri = (x, y, z) => { if (x !== y && y !== z && x !== z) s > 0 ? idx.push(x, y, z) : idx.push(x, z, y); }; tri(a0, b0, c0); tri(a0, c0, d0); }
  }
  const uv = []; for (let i = 0; i < pos.length; i += 3) { uv.push(pos[i], pos[i + 1]); if (deform) { const p = deform([pos[i], pos[i + 1], pos[i + 2]]); pos[i] = p[0]; pos[i + 1] = p[1]; pos[i + 2] = p[2]; } }
  return outward(geoFrom(pos, idx, uv));
}
/** Surface of revolution about +Z. prof: [radius, z]… from the back to the front. */
export const lathe = (prof, n0 = 24, n = fewer(n0, 12)) => outward(grid(n, prof.length - 1, (u, v, i, j) => [Math.cos(i / n * Math.PI * 2) * prof[j][0], Math.sin(i / n * Math.PI * 2) * prof[j][0], prof[j][1]], { closeU: true }));

const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/** Placement matrix: position, rotation (YXZ euler), scale. */
export const at = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), Array.isArray(s) ? _s.set(...s) : _s.set(s, s, s));

/** Detail-texture layers (see cockpit-mat.js). */
export const LAYER_VINYL = 0, LAYER_PLASTIC = 1, LAYER_CLOTH = 2, LAYER_FELT = 3, LAYER_SMOOTH = 4, LAYER_SKIN = 0.47; // skin: the vinyl grain, moulded. Other fractions: 0.1 to 0.38 cockpit-touch.js

/** Collects parts: add(geometry, material, matrix?). material = { c:[r,g,b] linear, r: roughness, m: metalness, l: detail layer, s: detail strength, d: dust 0..1, k: specular } */
export class Builder {
  constructor() { this.parts = []; }
  add(g, mat, M) {
    if (M) { g = g.clone(); g.applyMatrix4(M); if (M.determinant() < 0) { const n = g.attributes.normal.array.slice(); flip(g); g.attributes.normal.array.set(n); } }
    this.parts.push([g, mat]); return this;
  }
  /** Same part mirrored to the other side of the truck. */
  both(g, mat, M) { this.add(g, mat, M); return this.add(M ? g.clone().applyMatrix4(M) : g, mat, _m.clone().makeScale(-1, 1, 1)); }
  build() {
    let nv = 0, ni = 0; for (const [g] of this.parts) { nv += g.attributes.position.count; ni += g.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 4), mat = new Float32Array(nv * 4), idx = new Uint32Array(ni); let v = 0, k = 0;
    for (const [g, m] of this.parts) {
      const n = g.attributes.position.count; pos.set(g.attributes.position.array, v * 3); nor.set(g.attributes.normal.array, v * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, v * 2);
      const c = m.c, { d = 0.3, r: rough = 0.6, m: metal = 0, l = LAYER_PLASTIC, s = 1 } = m;
      for (let i = v * 4; i < (v + n) * 4; i += 4) { col[i] = c[0]; col[i + 1] = c[1]; col[i + 2] = c[2]; col[i + 3] = d; mat[i] = rough; mat[i + 1] = metal; mat[i + 2] = l; mat[i + 3] = s; }
      const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx[k + i] = ix[i] + v; k += ix.length; v += n;
    }
    const o = new THREE.BufferGeometry(); const set = (n, a, s) => o.setAttribute(n, new THREE.BufferAttribute(a, s));
    set('position', pos, 3); set('normal', nor, 3); set('uv', uv, 2); set('aCol', col, 4); set('aMat', mat, 4); o.setIndex(new THREE.BufferAttribute(idx, 1)); o.computeBoundingSphere(); return o;
  }
}

/** A geometry as plain arrays, to be handed from one thread to another, and back */
export const apiece = g => ({ index: g.index.array, attributes: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.array, a.itemSize, a.normalized]])) });
export const geometry = f => { const g = new THREE.BufferGeometry(); for (const k in f.attributes) g.setAttribute(k, new THREE.BufferAttribute(...f.attributes[k])); return g.setIndex(new THREE.BufferAttribute(f.index, 1)); };
