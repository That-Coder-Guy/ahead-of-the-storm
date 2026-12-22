// Small mesh-building kit for props: boxes, tubes, lathes and a surface-nets mesher for organic shapes.
// Every vertex carries: position, normal, uv in METRES (so textures keep their scale), aCol (linear albedo) and
// aMat (x: surface kind, see MAT in material.js; y: animated part id).
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();

export class Geo {
  constructor() {
    this.p = []; this.n = []; this.t = []; this.c = []; this.m = []; this.i = [];
    this.M = new THREE.Matrix4(); this.stack = []; this.mat = 0; this.part = 0; this.col = [0.5, 0.5, 0.5];
  }
  /** choose the surface kind and colour for what follows */
  use(mat, col, part = this.part) { this.mat = mat; if (col) this.col = col; this.part = part; return this; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    this.stack.push(this.M.clone());
    this.M.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
    return this;
  }
  pop() { this.M = this.stack.pop(); return this; }
  vert(x, y, z, nx, ny, nz, u, v) {
    _v.set(x, y, z).applyMatrix4(this.M); _n.set(nx, ny, nz).applyMatrix3(_nm.setFromMatrix4(this.M)).normalize();
    this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z); this.t.push(u, v); this.c.push(...this.col); this.m.push(this.mat, this.part);
    return this.p.length / 3 - 1;
  }
  /** flat polygon (counter-clockwise seen from outside); uv projected along its own axes in metres. uAxis = first edge. */
  poly(pts, uv) {
    const a = pts[0], b = pts[1], c = pts[pts.length - 1];
    const e = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), f = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const nn = new THREE.Vector3().crossVectors(e, f).normalize(); const ue = e.normalize(), ve = new THREE.Vector3().crossVectors(nn, ue);
    const base = this.p.length / 3;
    pts.forEach((p, k) => {
      const d = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const u = uv ? uv[k][0] : d[0] * ue.x + d[1] * ue.y + d[2] * ue.z, v = uv ? uv[k][1] : d[0] * ve.x + d[1] * ve.y + d[2] * ve.z;
      this.vert(...p, nn.x, nn.y, nn.z, u, v);
    });
    for (let k = 1; k < pts.length - 1; k++) this.i.push(base, base + k, base + k + 1);
    return this;
  }
  /** vertical wall from (x0,z0) to (x1,z1), outside on the right-hand side when walking 0→1 seen from above. */
  wall(x0, z0, x1, z1, y0, y1, u0 = 0) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    return this.poly([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], [[u0, y0], [u0 + L, y0], [u0 + L, y1], [u0, y1]]);
  }
  /** axis-aligned box given by centre and size. skip: string of faces to omit, e.g. 'b' bottom */
  box(cx, cy, cz, sx, sy, sz, skip = '') {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.wall(x0, z1, x1, z1, y0, y1, x0); this.wall(x1, z0, x0, z0, y0, y1, x0); this.wall(x1, z1, x1, z0, y0, y1, z0); this.wall(x0, z0, x0, z1, y0, y1, z0);
    if (!skip.includes('t')) this.poly([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    if (!skip.includes('b')) this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    return this;
  }
  /** surface of revolution around y. profile: [[r,y],…] bottom → top. smooth normals along the profile unless flat. */
  lathe(profile, seg = 16, { flat = false, a0 = 0, a1 = Math.PI * 2 } = {}) {
    const uR = Math.max(...profile.map(q => q[0]));
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
      const nor = (i, j) => { const dr = profile[j][0] - profile[i][0], dy = profile[j][1] - profile[i][1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; };
      let nA = nor(k, k + 1), nB = nA;
      if (!flat) { if (k > 0) { const o = nor(k - 1, k); nA = [nA[0] + o[0], nA[1] + o[1]]; } if (k < profile.length - 2) { const o = nor(k + 1, k + 2); nB = [nB[0] + o[0], nB[1] + o[1]]; } }
      const base = this.p.length / 3;
      for (let s = 0; s <= seg; s++) {
        const a = a0 + (a1 - a0) * s / seg, c = Math.cos(a), d = -Math.sin(a);
        this.vert(c * r0, y0, d * r0, c * nA[0], nA[1], d * nA[0], a * uR, y0); this.vert(c * r1, y1, d * r1, c * nB[0], nB[1], d * nB[0], a * uR, y1);
      }
      for (let s = 0; s < seg; s++) { const q = base + s * 2; if (r0 > 1e-4) this.i.push(q, q + 2, q + 1); if (r1 > 1e-4) this.i.push(q + 1, q + 2, q + 3); }
    }
    return this;
  }
  /** tapered round bar between two points; uv.x around (m), uv.y along (m) */
  tube(a, b, r0, r1 = r0, seg = 6, caps = false) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(); d.divideScalar(L || 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    this.stack.push(this.M.clone()); this.M.multiply(new THREE.Matrix4().compose(A, q, new THREE.Vector3(1, 1, 1)));
    this.lathe(caps ? [[0, 0], [r0, 0], [r0, 0.0001], [r1, L], [r1, L + 0.0001], [0, L + 0.0002]] : [[r0, 0], [r1, L]], seg, { flat: caps });
    return this.pop();
  }
  /** rectangular bar between two points (lumber, angle iron) */
  bar(a, b, w, h = w) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
    const m = new THREE.Matrix4().lookAt(A, B, Math.abs(d.y) / L > 0.98 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).setPosition(A.add(B).multiplyScalar(0.5));
    this.stack.push(this.M.clone()); this.M.multiply(m); this.box(0, 0, 0, w, h, L); return this.pop();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 2)); g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- signed distance helpers + naive surface nets
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
/** distance to a capsule whose radius changes linearly from ra to rb; optional squash on x */
export function cone(px, py, pz, ax, ay, az, bx, by, bz, ra, rb, sx = 1) {
  px /= sx; ax /= sx; bx /= sx;
  const dx = bx - ax, dy = by - ay, dz = bz - az, qx = px - ax, qy = py - ay, qz = pz - az;
  const t = Math.min(1, Math.max(0, (qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz)));
  const x = qx - dx * t, y = qy - dy * t, z = qz - dz * t; return (Math.sqrt(x * x + y * y + z * z) - (ra + (rb - ra) * t)) * Math.min(1, sx); // Math.hypot is ten times slower
}
export function ellipsoid(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const x = (px - cx) / rx, y = (py - cy) / ry, z = (pz - cz) / rz, k = Math.sqrt(x * x + y * y + z * z);
  return (k - 1) * Math.min(rx, ry, rz);
}
/** mesh the zero set of f inside [min,max] with cell size h. paint(x,y,z) → {mat,col}. f must be close to a distance: blocks
    of samples too far from the surface to touch it only get their sign. */
export function surfaceNets(f, min, max, h, paint) {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const F = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
  const fill = (I, J, K, B) => { // B³ samples; tapering makes f a little steeper than a distance
    const mid = (B - 1) / 2, d = f(min[0] + (I + mid) * h, min[1] + (J + mid) * h, min[2] + (K + mid) * h);
    if (B > 1 && Math.abs(d) < h * (B + 1) / 2 * Math.sqrt(3) * 1.25) { for (let q = 0, b = B / 2; q < 8; q++) { const i = I + (q & 1) * b, j = J + (q >> 1 & 1) * b, k = K + (q >> 2) * b; if (i < nx && j < ny && k < nz) fill(i, j, k, b); } return; }
    for (let k = K; k < Math.min(K + B, nz); k++) for (let j = J; j < Math.min(J + B, ny); j++) for (let i = I; i < Math.min(I + B, nx); i++) F[id(i, j, k)] = d;
  };
  for (let k = 0; k < nz; k += 8) for (let j = 0; j < ny; j += 8) for (let i = 0; i < nx; i += 8) fill(i, j, k, 8);
  const V = new Int32Array(nx * ny * nz).fill(-1), g = new Geo();
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const c = new Float32Array(8), O = [0, 1, 2, 3, 4, 5, 6, 7].map(q => id(q & 1, q >> 1 & 1, q >> 2));
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0, o = id(0, j, k); i < nx - 1; i++, o++) {
    let mask = 0; for (let q = 0; q < 8; q++) if (F[o + O[q]] < 0) mask |= 1 << q;
    if (mask === 0 || mask === 255) continue; for (let q = 0; q < 8; q++) c[q] = F[o + O[q]];
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) { if ((c[a] < 0) === (c[b] < 0)) continue; const t = c[a] / (c[a] - c[b]); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
    x = min[0] + (i + x / n) * h; y = min[1] + (j + y / n) * h; z = min[2] + (k + z / n) * h;
    const e = h * 0.35; const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const s = paint(x, y, z); g.use(s.mat, s.col, s.part || 0);
    V[o] = g.vert(x, y, z, gx, gy, gz, z, y);
  }
  const quad = (a, b, d, e, flip) => { if (a < 0 || b < 0 || d < 0 || e < 0) return; if (flip) g.i.push(a, d, b, b, d, e); else g.i.push(a, b, d, b, e, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1, o = id(1, j, k), X = 1, Y = nx, Z = nx * ny; i < nx - 1; i++, o++) {
    const s = F[o] < 0;
    if (s !== F[o + X] < 0) quad(V[o - Y - Z], V[o - Z], V[o - Y], V[o], !s);
    if (s !== F[o + Y] < 0) quad(V[o - X - Z], V[o - Z], V[o - X], V[o], s);
    if (s !== F[o + Z] < 0) quad(V[o - X - Y], V[o - Y], V[o - X], V[o], !s);
  }
  return g;
}
