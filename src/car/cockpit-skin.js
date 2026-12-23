// Toolkit for large smooth sheet metal. A panel is a surface f(u, v) → [x, y, z] of which cut(p) leaves a piece; its edge is rolled over and turned in like
// real sheet. Normals come from the surface itself, not from the triangles: light runs over a panel, and from one panel to the next, without a wave.
import * as THREE from 'three';

/** Smooth curve through measured points [x, y] by least squares. The figures are rounded to a millimetre, which straight lines or a spline would show as
    dents in every reflection. Goes on straight beyond the ends. */
export function fit(pts, deg) {
  const a = Math.min(...pts.map(p => p[0])), b = Math.max(...pts.map(p => p[0])), n = deg + 1, T = t => { const v = [1, t]; for (let k = 2; k < n; k++) v.push(2 * t * v[k - 1] - v[k - 2]); return v; }, A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (const [x, y, w = 1] of pts) { const v = T((2 * x - a - b) / (b - a)); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += w * v[i] * v[j]; A[i][n] += w * v[i] * y; } }
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = 0; r < n; r++) if (r !== i) { const k = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= k * A[i][c]; } }
  const c = A.map((r, i) => r[n] / r[i]), at = t => { let p = 0, q = 0; for (let k = n - 1; k > 0; k--) { const s = 2 * t * p - q + c[k]; q = p; p = s; } return t * p - q + c[0]; };
  const k = 2 / (b - a), e = 1e-4, y0 = at(-1), y1 = at(1), s0 = (at(-1 + e) - y0) / e * k, s1 = (y1 - at(1 - e)) / e * k;
  return x => (x < a ? y0 + s0 * (x - a) : x > b ? y1 + s1 * (x - b) : at((x - a) * k - 1));
}
/** A measured outline [a, b], evenly divided and with its corners rounded off by averaging */
export function even(pts, step, passes = 3, closed = false) {
  const P = closed ? [...pts, pts[0]] : pts, l = [0]; for (let i = 1; i < P.length; i++) l.push(l[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = l[l.length - 1], n = Math.max(2, Math.round(L / step)); let out = [], i = 1;
  for (let k = 0; k <= n - (closed ? 1 : 0); k++) { const d = k / n * L; while (i < l.length - 1 && l[i] < d) i++; const t = (d - l[i - 1]) / (l[i] - l[i - 1]); out.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t]); }
  const m = out.length; for (let p = 0; p < passes; p++) out = out.map((q, k) => (!closed && (k === 0 || k === m - 1) ? q : [0, 1].map(c => (out[(k + m - 1) % m][c] + 2 * q[c] + out[(k + 1) % m][c]) / 4)));
  return out;
}
/** Signed distance to an outline, positive inside */
export function inside(poly) {
  const n = poly.length, a = new Float64Array(poly.flat());
  return (x, y) => {
    let d = 1e9, w = false;
    for (let i = 0, j = n - 1; i < n; j = i++) { const ax = a[j * 2], ay = a[j * 2 + 1], bx = a[i * 2], by = a[i * 2 + 1], ex = bx - ax, ey = by - ay, px = x - ax, py = y - ay, t = Math.min(1, Math.max(0, (px * ex + py * ey) / (ex * ex + ey * ey || 1e-12))), qx = px - ex * t, qy = py - ey * t, q = qx * qx + qy * qy; if (q < d) d = q; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) w = !w; }
    return w ? Math.sqrt(d) : -Math.sqrt(d);
  };
}
/** Distance to an open line */
export function near(line) { const a = new Float64Array(line.flat()), n = line.length; return (x, y) => { let d = 1e9; for (let i = 1; i < n; i++) { const ax = a[i * 2 - 2], ay = a[i * 2 - 1], ex = a[i * 2] - ax, ey = a[i * 2 + 1] - ay, px = x - ax, py = y - ay, t = Math.min(1, Math.max(0, (px * ex + py * ey) / (ex * ex + ey * ey || 1e-12))), q = (px - ex * t) ** 2 + (py - ey * t) ** 2; if (q < d) d = q; } return Math.sqrt(d); }; }
/** Two solids cut into each other with a rounded edge: a, b = distances to their surfaces, r = how far from the edge the rounding begins */
export const roundCut = (a, b, r) => { const p = Math.max(a + r, 0), q = Math.max(b + r, 0); return Math.min(Math.max(a, b), -r) + (p || q ? Math.hypot(p, q) : 0); };
/** Where a ray from inside a body leaves it. F: roughly the distance to its surface, negative inside */
export function leave(F, o, d, t = 0.1) { const at = t => F(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t); for (let i = 0; i < 9; i++) { const f = at(t); if (Math.abs(f) < 2e-6) break; const k = (at(t + 5e-4) - f) / 5e-4; t -= Math.max(-0.05, Math.min(0.05, f / Math.max(0.2, k))); } return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; }
export const gradient = (F, h = 6e-4) => p => { const [x, y, z] = p, a = F(x + h, y, z) - F(x - h, y, z), b = F(x, y + h, z) - F(x, y - h, z), c = F(x, y, z + h) - F(x, y, z - h), l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };

/**
 * us, vs: the lines of the grid, closer together where the shape needs it. cut(p, u, v): metres to the edge of the panel, positive on it.
 * out: a point on the side the panel faces, or normal(p). hem: radius of the rolled edge, depth: how far it is turned in (0: no edge), level: straight in, whichever way the panel leans. uv: metres; u counts to 100 round the rolled edge, by which the paint knows how deep in a gap it is.
 */
export function skin(f, us, vs, { cut, out, normal, hem = 0.002, depth = 0.012, seg = 3, eps = 7e-4, back = 0, level = false } = {}) {
  const pos = [], nor = [], uv = [], D = [], idx = [], nu = us.length, nv = vs.length, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  const steep = (u, v) => unit(cross(sub(f(u + eps, v), f(u - eps, v)), sub(f(u, v + eps), f(u, v - eps))));
  let turn = 1; if (!normal && out) { let s = 0; for (const i of [0.2, 0.5, 0.8]) for (const j of [0.2, 0.5, 0.8]) { const u = us[Math.round(i * (nu - 1))], v = vs[Math.round(j * (nv - 1))], n = steep(u, v), q = sub(out, f(u, v)); s += n[0] * q[0] + n[1] * q[1] + n[2] * q[2]; } turn = s < 0 ? -1 : 1; }
  const dist = (u, v, p) => (cut ? cut(p || f(u, v), u, v) : 1);
  const add = (u, v, d) => { const p = f(u, v), n = normal ? normal(p, u, v) : steep(u, v).map(x => x * turn); pos.push(p[0] - n[0] * back, p[1] - n[1] * back, p[2] - n[2] * back); nor.push(...n); uv.push(u, v); D.push(d); return D.length - 1; };
  // grid points close to the edge are moved onto it, so that no slivers are left
  const id = new Int32Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    let u = us[i], v = vs[j], d = dist(u, v); const du = Math.min(i ? us[i] - us[i - 1] : 1, i < nu - 1 ? us[i + 1] - us[i] : 1), dv = Math.min(j ? vs[j] - vs[j - 1] : 1, j < nv - 1 ? vs[j + 1] - vs[j] : 1), m = Math.min(du, dv);
    if (cut && Math.abs(d) < m * 0.45 && i && j && i < nu - 1 && j < nv - 1) {
      let a = u, b = v, e = d; for (let k = 0; k < 4 && Math.abs(e) > 1e-6; k++) { const h = 2e-4, gu = (dist(a + h, b) - e) / h, gv = (dist(a, b + h) - e) / h, g2 = Math.max(gu * gu + gv * gv, 0.2); a -= e * gu / g2; b -= e * gv / g2; e = dist(a, b); }
      if (Math.abs(a - u) < du * 0.4 && Math.abs(b - v) < dv * 0.4 && Math.abs(e) < 5e-5) { u = a; v = b; d = 0; }
    }
    id[j * nu + i] = d > -0.08 || !cut ? add(u, v, d) : -1;
  }
  const mids = new Map(), meet = (a, b) => {
    const k = a < b ? a * 1e6 + b : b * 1e6 + a; let m = mids.get(k); if (m !== undefined) return m;
    let t0 = 0, t1 = 1, d0 = D[a], d1 = D[b], u = 0, v = 0; for (let i = 0; i < 5; i++) { const t = t0 + (t1 - t0) * d0 / (d0 - d1); u = uv[a * 2] + (uv[b * 2] - uv[a * 2]) * t; v = uv[a * 2 + 1] + (uv[b * 2 + 1] - uv[a * 2 + 1]) * t; const d = dist(u, v); if (Math.abs(d) < 1e-6) break; if (d > 0 === d0 > 0) { t0 = t; d0 = d; } else { t1 = t; d1 = d; } }
    mids.set(k, m = add(u, v, 0)); return m;
  };
  const tri = (a, b, c) => {
    if (a < 0 || b < 0 || c < 0) return; const q = [a, b, c], o = []; if (q.every(i => D[i] <= 0) && (q.some(i => D[i] < 0) || dist((uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3, (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3) < 1e-5)) return; // three points on the edge: in a corner of the panel, or outside it
    for (let i = 0; i < 3; i++) { const p = q[i], n = q[(i + 1) % 3]; if (D[p] >= 0) o.push(p); if (D[p] > 0 && D[n] < 0 || D[p] < 0 && D[n] > 0) o.push(meet(p, n)); }
    for (let i = 2; i < o.length; i++) if (o[0] !== o[i - 1] && o[i] !== o[i - 1] && o[0] !== o[i]) idx.push(o[0], o[i - 1], o[i]);
  };
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) { const a = id[j * nu + i], b = id[j * nu + i + 1], c = id[(j + 1) * nu + i + 1], d = id[(j + 1) * nu + i]; if (a < 0 || b < 0 || c < 0 || d < 0) { tri(a, b, c); tri(a, c, d); } else if ((D[a] > 0) + (D[c] > 0) >= (D[b] > 0) + (D[d] > 0)) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); } }
  // turn the triangles the way the normals look
  let s = 0; const P = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], N = i => [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]]; for (let i = 0; i < idx.length; i += 3) { const g = cross(sub(P(idx[i + 1]), P(idx[i])), sub(P(idx[i + 2]), P(idx[i]))), n = N(idx[i]); s += g[0] * n[0] + g[1] * n[1] + g[2] * n[2]; }
  if (s < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  // the rolled edge along the cut
  if (cut && depth) {
    const edges = new Map(), key = (a, b) => a * 1e6 + b; for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + (k + 1) % 3]; edges.set(key(a, b), [a, b]); }
    const rim = [...edges.values()].filter(([a, b]) => D[a] === 0 && D[b] === 0 && !edges.has(key(b, a))), away = new Map();
    for (const [a, b] of rim) { const t = sub(P(b), P(a)); for (const i of [a, b]) { const o = cross(t, N(i)), q = away.get(i) || [0, 0, 0]; away.set(i, [q[0] + o[0], q[1] + o[1], q[2] + o[2]]); } }
    const rings = new Map(); for (const [i, w] of away) {
      const n = N(i), k = w[0] * n[0] + w[1] * n[1] + w[2] * n[2], o = unit([w[0] - n[0] * k, w[1] - n[1] * k, w[2] - n[2] * k]), p = P(i), r = [i];
      for (let q = 1; q <= seg + 1; q++) { const a = Math.min(q / seg, 1) * Math.PI / 2, c = Math.cos(a), t = Math.sin(a), in_ = hem * (1 - c), far = q > seg ? depth - hem : 0; pos.push(p[0] + o[0] * hem * t - n[0] * (in_ + far), p[1] + o[1] * hem * t - n[1] * (in_ + (level ? 0 : far)), p[2] + o[2] * hem * t - n[2] * (in_ + far)); nor.push(n[0] * c + o[0] * t, n[1] * c + o[1] * t, n[2] * c + o[2] * t); uv.push(100 * Math.min(q / seg, 1), uv[i * 2 + 1]); r.push(pos.length / 3 - 1); }
      rings.set(i, r);
    }
    for (const [a, b] of rim) { const A = rings.get(a), B = rings.get(b); for (let q = 0; q <= seg; q++) idx.push(A[q], A[q + 1], B[q + 1], A[q], B[q + 1], B[q]); }
  }
  // drop what nothing uses
  const used = new Map(), P2 = [], N2 = [], U2 = [], I2 = idx.map(i => { let k = used.get(i); if (k === undefined) { used.set(i, k = P2.length / 3); P2.push(...P(i)); N2.push(...N(i)); U2.push(uv[i * 2], uv[i * 2 + 1]); } return k; });
  const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', P2, 3], ['normal', N2, 3], ['uv', U2, 2]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s)); g.setIndex(I2); return g;
}
/** Grid lines from a to b about `step` apart, with extra ones at the places named */
export function lines(a, b, step, ...extra) {
  const n = Math.max(1, Math.round((b - a) / step)), l = Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n), x = extra.flat().filter(v => v > a && v < b), m = Math.min(step * 0.3, 0.004);
  return [...l.filter((v, i) => i === 0 || i === n || x.every(q => Math.abs(q - v) > m)), ...x].sort((p, q) => p - q);
}
