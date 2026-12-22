// Small mesh kit for the procedural vehicles: lofts, lathes, sheets, bars and boxes with smooth-or-creased normals.
import * as THREE from 'three';

/** Material ids, resolved in vehicle-shader.js */
export const MAT = { paint: 0, glass: 1, trim: 2, chrome: 3, tyre: 4, rim: 5, dark: 6, box: 7, amber: 8, red: 9, lens: 10, grille: 11 };

/** Collects triangles, then computes normals that are smooth except across creases. */
export class Builder {
  constructor() { this.p = []; this.m = []; this.w = []; this.n = []; }
  tri(a, b, c, id, wheel) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { this.m.push(id); this.w.push(...(wheel || [0, 0, 0])); } }
  quad(a, b, c, d, id, wheel) { this.tri(a, b, c, id, wheel); this.tri(a, c, d, id, wheel); }
  /** finish the triangles added since the last call as one part */
  part(crease = 38) {
    const s = this.n.length, e = this.p.length, cos = Math.cos(crease * Math.PI / 180), P = this.p, map = new Map(), fn = [];
    const key = i => ((Math.round(P[i] * 2000) + 65536) * 131072 + Math.round(P[i + 1] * 2000) + 65536) * 131072 + Math.round(P[i + 2] * 2000) + 65536; // half-millimetre cells, up to 32 m away
    for (let i = s; i < e; i += 9) {
      const u = [P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]], v = [P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1e-9; fn.push([...n, l]);
      for (let k = 0; k < 3; k++) { const q = key(i + k * 3); if (!map.has(q)) map.set(q, []); map.get(q).push(fn.length - 1); }
    }
    for (let i = s; i < e; i += 3) {
      const f = fn[Math.floor((i - s) / 9)], o = [0, 0, 0];
      for (const j of map.get(key(i))) { const g = fn[j]; if ((g[0] * f[0] + g[1] * f[1] + g[2] * f[2]) / (g[3] * f[3]) > cos) { o[0] += g[0]; o[1] += g[1]; o[2] += g[2]; } }
      const l = Math.hypot(...o) || 1; this.n.push(o[0] / l, o[1] / l, o[2] / l);
    }
    return this;
  }
  box(x0, y0, z0, x1, y1, z1, id) {
    const v = (a, b, c) => [a ? x1 : x0, b ? y1 : y0, c ? z1 : z0];
    this.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1), id); this.quad(v(1, 0, 0), v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), id); this.quad(v(1, 0, 1), v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), id);
    this.quad(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0), id); this.quad(v(0, 1, 1), v(1, 1, 1), v(1, 1, 0), v(0, 1, 0), id); this.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1), id);
    return this.part(1);
  }
  mirrorBox(x0, y0, z0, x1, y1, z1, id) { this.box(x0, y0, z0, x1, y1, z1, id); return this.box(-x1, y0, z0, -x0, y1, z1, id); }
  /** revolve [offset along axis, radius, material?] around an axis through (x,y,z); offsets must fall along the profile */
  lathe(x, y, z, prof, id, { axis = 'x', seg = 20, wheel = null } = {}) {
    const at = (o, r, a) => (axis === 'x' ? [x + o, y + r * Math.sin(a), z + r * Math.cos(a)] : axis === 'y' ? [x + r * Math.sin(a), y + o, z + r * Math.cos(a)] : [x + r * Math.cos(a), y + r * Math.sin(a), z + o]);
    for (let i = 0; i < prof.length - 1; i++) for (let k = 0; k < seg; k++) {
      const a = k / seg * Math.PI * 2, b = (k + 1) / seg * Math.PI * 2, [o0, r0, m] = prof[i], [o1, r1] = prof[i + 1], ids = m ?? id;
      const A = at(o0, r0, a), B = at(o0, r0, b), C = at(o1, r1, b), D = at(o1, r1, a);
      if (axis === 'x') { if (r0 > 1e-4) this.tri(A, B, C, ids, wheel); if (r1 > 1e-4) this.tri(A, C, D, ids, wheel); }
      else { if (r0 > 1e-4) this.tri(A, C, B, ids, wheel); if (r1 > 1e-4) this.tri(A, D, C, ids, wheel); }           // the other two axes are swept the opposite way round
    }
    return this.part(32);
  }
  /** square bar from a to b */
  beam(a, b, w, h, id) {
    const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], un = p => { const l = Math.hypot(...p); return p.map(v => v / l); };
    const d = un(sub(b, a)), s = un(cr(Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], d)), u = cr(d, s);
    const v = (i, j, k) => (k ? b : a).map((c, n) => c + s[n] * w * (i - 0.5) + u[n] * h * (j - 0.5));
    this.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1), id); this.quad(v(1, 0, 0), v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), id); this.quad(v(1, 0, 1), v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), id);
    this.quad(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0), id); this.quad(v(0, 1, 1), v(1, 1, 1), v(1, 1, 0), v(0, 1, 0), id); this.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1), id);
    return this.part(1);
  }
  /** surface through rows of points; the outside is where (next in row) x (next row) points */
  sheet(rows, id, crease = 40, flip = false) {
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < rows[i].length - 1; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j]; if (flip) this.quad(a, d, c, b, id); else this.quad(a, b, c, d, id); }
    return this.part(crease);
  }
  /** both wheels of an axle. dual: twin tyres */
  axle(track, z, r, width, dual = false) {
    const w = width / 2, R = r * 0.64;
    // from the outer face inwards; third entry: material of the band that starts here
    const face = dual ? [[w, 0, 5], [w - 0.02, R * 0.40, 5], [w - 0.17, R * 0.45, 5], [w - 0.16, R * 0.92, 5], [w - 0.01, R, 4], [w, r - 0.03, 4], [w - 0.03, r, 4], [0.03, r, 4], [0, r - 0.05, 4], [-0.03, r, 4]]
      : [[w - 0.02, 0, 5], [w - 0.02, R * 0.2, 5], [w - 0.045, R * 0.3, 5], [w - 0.03, R * 0.94, 5], [w + 0.004, R, 4], [w, r - 0.03, 4], [w - 0.03, r, 4]];
    const prof = [...face, [-w + 0.03, r, 4], [-w, r - 0.03, 4], [-w, r * 0.6, 4]];
    this.lathe(track, r, z, prof, 4, { seg: 24, wheel: [r, z, 1] });
    const left = prof.map(([o, q], i) => [-o, q, i > 0 ? prof[i - 1][2] : 4]).reverse();
    this.lathe(-track, r, z, left, 4, { seg: 24, wheel: [r, z, 1] });
    return this;
  }
  /** sections: [{z, pts: half ring from bottom centre to top centre}], ids(i, j): material of segment j between sections i and i+1 */
  loft(sections, ids, capId = 0) {
    const n = sections[0].pts.length, L = (s, j) => [-s.pts[j][0], s.pts[j][1], s.z], R = (s, j) => [s.pts[j][0], s.pts[j][1], s.z];
    for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = sections[i], b = sections[i + 1], id = ids(i, j); this.quad(R(a, j), R(a, j + 1), R(b, j + 1), R(b, j), id); this.quad(L(a, j), L(b, j), L(b, j + 1), L(a, j + 1), id); }
    const f = sections[0], b = sections[sections.length - 1];
    for (let j = 0; j < n - 1; j++) { this.quad(L(f, j), L(f, j + 1), R(f, j + 1), R(f, j), capId); this.quad(L(b, j), R(b, j), R(b, j + 1), L(b, j + 1), capId); }
    return this.part(34);
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.p.length / 3, a = (d, k) => new THREE.Float32BufferAttribute(d, k); const mat = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { mat[i * 4] = this.m[i]; mat[i * 4 + 1] = this.w[i * 3]; mat[i * 4 + 2] = this.w[i * 3 + 1]; mat[i * 4 + 3] = this.w[i * 3 + 2]; }
    g.setAttribute('position', a(this.p, 3)); g.setAttribute('normal', a(this.n, 3)); g.setAttribute('uv', a(new Float32Array(n * 2), 2)); g.setAttribute('aMat', a(mat, 4)); return g;
  }
}
