// The shape of the dashboard as one solid, and the tool that lays panels on it. The real one is a pad of soft vinyl over a few bodies that flow into
// each other (pod, passenger's hood, valley between them, knee panel, ends); here each body is a distance and they are joined with round fillets, so
// no edge is ever sharp and every panel, door and vent cut out of the surface is flush with its neighbours and shares their normals.
import { padY, windshieldPoint } from '../core/dims.js';
import { fillet, lerp, clamp, ss } from './cockpit-geo.js';
import * as THREE from 'three';

/** Smooth curve through [x, y] points in rising order of x, without overshoot; flat beyond the ends. Read from a table: the shape asks a million times. */
export function flow(pts) {
  const f = exact(pts), a = pts[0][0], N = 600, k = N / (pts[pts.length - 1][0] - a), T = Float64Array.from({ length: N + 2 }, (_, i) => f(a + i / k)); return x => { const u = (x - a) * k; if (u <= 0) return T[0]; if (u >= N) return T[N]; const i = u | 0; return T[i] + (T[i + 1] - T[i]) * (u - i); };
}
function exact(pts) {
  const n = pts.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return x => { if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1]; let i = 0; while (x > pts[i + 1][0]) i++; const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, u = 1 - t; return u * u * (1 + 2 * t) * pts[i][1] + t * t * (3 - 2 * t) * pts[i + 1][1] + h * t * u * (u * m[i] - t * m[i + 1]); };
}
/** Both at once / either of the two, with the corner between them rounded to radius r */
const both = (a, b, r) => { const p = Math.max(a + r, 0), q = Math.max(b + r, 0); return Math.min(-r, Math.max(a, b)) + Math.sqrt(p * p + q * q); };
const either = (a, b, r) => { const p = Math.max(r - a, 0), q = Math.max(r - b, 0); return Math.max(r, Math.min(a, b)) - Math.sqrt(p * p + q * q); };

// ---------------------------------------------------------------- the bodies
/** Height of the glass over a point of the dash, or 9 where it is not under the glass */
function glassAt(x, z) { let a = -0.25, b = 1; const P = v => windshieldPoint(clamp(x / (0.842 - 0.152 * v) * 0.5 + 0.5, -0.1, 1.1), v); if (P(b)[2] < z) return 9; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (P(m)[2] < z) a = m; else b = m; } return P(a)[1]; }
const GRID = [161, 41, -0.83, 0.83, -1.16, -0.60]; let glassMap; // asked for thousands of times, so it is worked out once
function glassOver(x, z) {
  const [nx, nz, x0, x1, z0, z1] = GRID; if (!glassMap) { glassMap = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) glassMap[j * nx + i] = glassAt(lerp(x0, x1, i / (nx - 1)), lerp(z0, z1, j / (nz - 1))); }
  const u = clamp((x - x0) / (x1 - x0)) * (nx - 1), v = clamp((z - z0) / (z1 - z0)) * (nz - 1), i = Math.min(nx - 2, u | 0), j = Math.min(nz - 2, v | 0), a = u - i, b = v - j, k = j * nx + i, g = glassMap;
  return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + nx] * (1 - a) + g[k + nx + 1] * a) * b;
}
/** Top of the pad: level from pillar to pillar, falling in a long curve at both ends, always clear of the glass. On the passenger's side a shallow tray runs along the brow. */
export function padTop(x, z) {
  const e = x < 0 ? clamp((-x - 0.615) / 0.165) : clamp((x - 0.655) / 0.125), g = glassOver(x, z) - 0.016;
  const p = padY(z) - 0.078 * e * e - 0.0045 * ss(0.235, 0.275, x) * ss(0.63, 0.59, x) * ss(-0.845, -0.815, z) * ss(-0.735, -0.760, z), d = p - g; return d > 0.02 ? g : d > -0.02 ? p - (d + 0.02) ** 2 / 0.08 : p;
}
// how far back each body reaches, by height. The face of the pod leans 18 degrees in the middle and stands almost upright at the driver's vent; under it the knee panel folds away
const podMid = flow([[0.885, -0.784], [0.930, -0.745], [0.975, -0.708], [1.010, -0.678], [1.040, -0.650], [1.062, -0.614], [1.078, -0.590], [1.092, -0.5815], [1.108, -0.5855], [1.200, -0.615], [1.335, -0.6585]]);
const podLeft = flow([[0.885, -0.790], [0.935, -0.740], [0.980, -0.702], [1.030, -0.660], [1.070, -0.636], [1.095, -0.625], [1.130, -0.621], [1.230, -0.624], [1.335, -0.640]]);
const valley = flow([[0.885, -0.784], [0.950, -0.735], [1.020, -0.694], [1.070, -0.683], [1.130, -0.684], [1.200, -0.690], [1.270, -0.700], [1.335, -0.716]]);
const hoodAt = flow([[0.885, -0.784], [0.901, -0.775], [0.950, -0.738], [1.010, -0.694], [1.050, -0.669], [1.085, -0.661], [1.120, -0.664], [1.150, -0.669], [1.200, -0.671], [1.335, -0.677]]);
const capX = flow([[-1.06, 0.808], [-0.900, 0.803], [-0.822, 0.794], [-0.775, 0.783], [-0.729, 0.765], [-0.660, 0.7385], [-0.560, 0.700]]); // the ends seen from above: they face the doors
const hill = (x, m, w) => Math.exp(-(((x - m) / w) ** 2)), belly = (x, y) => (0.052 * hill(x, -0.405, 0.125) + 0.016 * hill(x, -0.745, 0.048) - 0.015 * hill(x, -0.615, 0.062) - 0.013 * hill(x, -0.185, 0.080)) * ss(1.078, 1.000, y) * lerp(0.62, 1, ss(0.885, 0.960, y))
  + 0.022 * hill(x, -0.431, 0.105) * ss(1.066, 1.018, y) * lerp(0.35, 1, ss(0.900, 0.985, y)); // two hollows for the knees, between them a full belly that comes out as a lip under the column
const podZ = (x, y) => lerp(podLeft(y), podMid(y), ss(-0.640, -0.440, x)) + belly(x, y) - 0.016 * ss(0.075, 0.175, x);
/** distance to the outline of a body whose corner at the upper end is round: corner (cx, cy), side +1 = its right end */
const shoulder = (x, y, cx, cy, r, side) => { const p = (x - cx) * side + r, q = y - cy + r; return p > 0 && q > 0 ? Math.sqrt(p * p + q * q) - r : Math.max(p, q) - r; };

/** The whole dash: below zero inside */
export function dash(x, y, z) {
  const C = 0.95; let f = (z - valley(y)) * C;
  if (x < 0.30) { const p = both(shoulder(x, y, 0.190, 1.343, 0.128, 1), (z - podZ(x, y)) * C, 0.034); f = x < 0.07 ? Math.min(p, f) : either(f, p, 0.032 * ss(0.07, 0.145, x)); }
  if (x > 0.12) { const h = both(both(shoulder(x, y, 0.2015, 1.343, 0.096, -1), shoulder(x, y, 0.750, 1.343, 0.112, 1), 0.02), (z - hoodAt(y)) * C, 0.016); f = x > 0.40 && x < 0.66 ? Math.min(f, h) : either(f, h, 0.030 * (x < 0.5 ? ss(0.40, 0.29, x) : ss(0.66, 0.76, x))); }
  const nose = 0.013 + 0.024 * Math.exp(-(((x - 0.190) / 0.035) ** 2)) + 0.007 * ss(0.23, 0.27, x);
  return both(both(y - padTop(x, z), f, nose), (Math.abs(x) - capX(z)) * C, 0.034);
}
/** Where the surface is, walking from p along ±d */
function land(p, d, reach = 0.5) {
  let t = 0, a = dash(p[0], p[1], p[2]), step = -a; let lo = a < 0 ? 0 : -reach, hi = a < 0 ? reach : 0;
  for (let i = 0; i < 40; i++) {
    let n = t + step; if (!(n > lo && n < hi)) n = (lo + hi) / 2; const b = dash(p[0] + d[0] * n, p[1] + d[1] * n, p[2] + d[2] * n); if (b < 0) lo = n; else hi = n;
    const k = (b - a) / (n - t); t = n; a = b; if (Math.abs(b) < 2e-6) break; step = k > 0.15 ? -b / k : -b;
  }
  return t;
}
/** Outward normal of the dash at a point of its surface */
export function normal(p) { const e = 4e-4, x = p[0], y = p[1], z = p[2], o = dash(x, y, z), a = dash(x + e, y, z) - o, b = dash(x, y + e, z) - o, c = dash(x, y, z + e) - o, l = Math.sqrt(a * a + b * b + c * c) || 1; return [a / l, b / l, c / l]; }

/** Rear face of the dash */
export function frontZ(x, y) { const p = [x, y, -0.66]; return -0.66 + land(p, [0, 0, 1]); }
/** Points of the pad: x across, s from the foot of the glass (0) along the top (1) and over the brow (2) to the level where the rear face takes over */
const BROW = Array.from({ length: 163 }, (_, i) => { const x = (i - 81) * 0.01; let y = 1.3285; const ok = () => { const z = frontZ(x, y); return z > -1.05 && normal([x, y, z])[1] < 0.90; }; if (Math.abs(x) > 0.6 || (x > 0.1 && x < 0.3)) { while (y > 1.18 && !ok()) y -= 0.004; if (y < 1.3285) for (let d = 0.002; d > 0.0002; d /= 2) { y += d; if (!ok()) y -= d; } } return y; }).map((y, i, a) => { const p = a[i - 1] ?? y, q = a[i + 1] ?? y; return Math.min(y, (p + 2 * y + q) / 4); });
/** Height at which the rear face takes over from the pad */
export const brow = x => { const u = clamp((x + 0.81) * 100, 0, 161.99), i = u | 0; return lerp(BROW[i], BROW[i + 1], u - i); };
/** Middle of the fan over the brow: inside the body, so farther back at the ends, where the caps turn away */
const pivot = x => { const o = PIV.get(x); if (o) return o; const p = [Math.min(1.262, brow(x) - 0.045), Math.min(-0.765, frontZ(x, 1.15) - 0.045)]; PIV.set(x, p); return p; }, PIV = new Map(), foot = x => windshieldPoint(clamp(x / 1.684 + 0.5), 0)[2] + 0.010;
let hint = 0.07;
export function padPoint(x, s) {
  const PIVOT = pivot(x);
  if (s <= 1) { const z = lerp(foot(x), PIVOT[1], s), y = padTop(x, z) - 0.004 * (1 - ss(0, 0.03, s)), p = [x, y, z], over = dash(x, y, z); return over > 1e-5 ? [x, y + land(p, [0, 1, 0]), z] : p; }
  const low = brow(x) - 0.0050, end = Math.atan2(low - PIVOT[0], frontZ(x, low) - PIVOT[1]), a = lerp(Math.PI / 2, end, Math.min(s, 2) - 1), d = [0, Math.sin(a), Math.cos(a)], q = [x, PIVOT[0] + d[1] * hint, PIVOT[1] + d[2] * hint], t = hint + land(q, d); hint = clamp(t, 0.03, 0.2);
  return [x, PIVOT[0] + d[1] * t, PIVOT[1] + d[2] * t];
}
/** Across the rear face at an even pace: near the ends it turns to face the doors, where x hardly grows. u → x; WIDE = u at the end */
const END = 0.8055, turnIn = (() => { const o = [[0, 0.68]]; let z = frontZ(0.68, 1.15), l = 0; for (let i = 1; i <= 60; i++) { const x = lerp(0.68, END, 1 - (1 - i / 60) ** 2), n = frontZ(x, 1.15); l += Math.hypot(x - o[o.length - 1][1], n - z); z = n; o.push([l, x]); } return o; })();
export const WIDE = 0.68 + turnIn[60][0], across = u => { const a = Math.abs(u) - 0.68; if (a <= 0) return u; let i = 0; while (i < 59 && turnIn[i + 1][0] < a) i++; const [l, x] = turnIn[i], [m, y] = turnIn[i + 1]; return Math.sign(u) * (x + (y - x) * clamp((a - l) / (m - l))); };

// ---------------------------------------------------------------- outlines
/** Distance to an outline of [x, y, r] corners, positive inside */
export function region(corners, seg = 6) {
  const P = fillet(corners, { seg }), n = P.length, box = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of P) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  const S = new Float64Array(n * 5); for (let i = 0, j = n - 1; i < n; j = i++) { const ex = P[i][0] - P[j][0], ey = P[i][1] - P[j][1]; S.set([P[j][0], P[j][1], ex, ey, 1 / (ex * ex + ey * ey || 1)], i * 5); }
  const [x0, y0, x1, y1] = box, f = (x, y) => {
    const out = Math.max(x0 - x, x - x1, y0 - y, y - y1); if (out > 0.007) return -out;
    let best = 1e9, inside = false; for (let i = 0; i < S.length; i += 5) {
      const wx = x - S[i], wy = y - S[i + 1], ex = S[i + 2], ey = S[i + 3]; let t = (wx * ex + wy * ey) * S[i + 4]; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy; if (d < best) best = d;
      if (wy < 0 !== wy < ey && wx < ex * wy / ey) inside = !inside;
    }
    return inside ? Math.sqrt(best) : -Math.sqrt(best);
  }; f.outline = P; f.box = box; return f;
}
export const rect = (x0, y0, x1, y1, r = 0.006) => region([[x0, y0, r], [x1, y0, r], [x1, y1, r], [x0, y1, r]]);
/** How the edge of a panel turns in: [outward, down, angle of the normal in degrees] from ring to ring */
export const roll = (r, depth, n = 3) => [...Array.from({ length: n }, (_, i) => { const a = (i + 1) / n * Math.PI / 2; return [Math.sin(a) * r, (1 - Math.cos(a)) * r, 90 * (i + 1) / n]; }), [r, depth, 90]];

/** Loops along keep = 0 inside a box [x0, y0, x1, y1], the kept side on their left. Squares are divided only where the line can pass, down to leaf. */
function trace([x0, y0, x1, y1], keep, tol, leaf) {
  const big = 16, cell = leaf * big, W = Math.ceil((x1 - x0) / cell) * big + 1, K = 8192, H = new Map(), next = new Map(), pts = [], cuts = new Map();
  const at = (i, j) => { const k = j * K + i; let h = H.get(k); if (h === undefined) { h = keep(x0 + i * leaf, y0 + j * leaf); if (h === 0) h = 1e-7; H.set(k, h); } return h; };
  const cut = (i, j, a, b) => { // on the edge from (i, j) to (i + a, j + b)
    const k = (j * K + i) * 2 + b; let v = cuts.get(k); if (v !== undefined) return v; let lo = 0, hi = 1, hl = at(i, j), hh = at(i + a, j + b), t = 0; for (let n = 0; n < 4; n++) { t = lo + (hi - lo) * hl / (hl - hh); const h = keep(x0 + (i + a * t) * leaf, y0 + (j + b * t) * leaf); if (Math.abs(h) < 1e-5) break; if (h > 0 === hl > 0) { lo = t; hl = h; } else { hi = t; hh = h; } }
    v = pts.length; pts.push([x0 + (i + a * t) * leaf, y0 + (j + b * t) * leaf]); cuts.set(k, v); return v;
  };
  const link = (a, b) => next.set(a, b), square = (i, j, n) => {
    if (n > 1) { const h = n / 2; if (Math.abs(at(i + h, j + h)) > h * leaf * 1.45) return; square(i, j, h); square(i + h, j, h); square(i, j + h, h); square(i + h, j + h, h); return; }
    const a = at(i, j) > 0, b = at(i + 1, j) > 0, c = at(i + 1, j + 1) > 0, d = at(i, j + 1) > 0, m = a + b * 2 + c * 4 + d * 8; if (m === 0 || m === 15) return;
    const S = () => cut(i, j, 1, 0), E = () => cut(i + 1, j, 0, 1), N = () => cut(i, j + 1, 1, 0), O = () => cut(i, j, 0, 1);
    switch (m) { case 1: link(S(), O()); break; case 2: link(E(), S()); break; case 3: link(E(), O()); break; case 4: link(N(), E()); break; case 6: link(N(), S()); break; case 7: link(N(), O()); break; case 8: link(O(), N()); break; case 9: link(S(), N()); break; case 11: link(E(), N()); break; case 12: link(O(), E()); break; case 13: link(S(), E()); break; case 14: link(O(), S()); break; case 5: link(S(), E()); link(N(), O()); break; case 10: link(O(), S()); link(E(), N()); break; }
  };
  for (let j = 0; j * leaf < y1 - y0; j += big) for (let i = 0; i < W - 1; i += big) square(i, j, big);
  // chain, then drop every point that lies within a twentieth of a millimetre of the line without it
  const loops = []; while (next.size) { const start = next.keys().next().value, l = []; let k = start; while (next.has(k)) { l.push(pts[k]); const n = next.get(k); next.delete(k); k = n; } if (l.length > 5) loops.push(thinned(l, tol)); } return loops.filter(l => l.length > 2 && Math.abs(area(l)) > 4e-6);
}
const area = l => { let a = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) a += l[j][0] * l[i][1] - l[i][0] * l[j][1]; return a / 2; };
function thinned(l, tol) {
  const n = l.length, on = new Uint8Array(n + 1), P = i => l[i % n], go = (a, b) => { const [ax, ay] = P(a), [bx, by] = P(b), dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); let w = 0, m = -1; for (let i = a + 1; i < b; i++) { const [x, y] = P(i), d = L > 1e-9 ? Math.abs((x - ax) * dy - (y - ay) * dx) / L : Math.hypot(x - ax, y - ay); if (d > w) { w = d; m = i; } } if (w > tol) { on[m] = 1; go(a, m); go(m, b); } };
  let far = 0, d = 0; for (let i = 1; i < n; i++) { const e = Math.hypot(l[i][0] - l[0][0], l[i][1] - l[0][1]); if (e > d) { d = e; far = i; } } on[0] = on[far] = 1; go(0, far); go(far, n); return l.filter((p, i) => on[i]);
}
const holds = (l, [x, y]) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < (l[j][0] - l[i][0]) * (y - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };

/**
 * A panel: the part of a surface inside the box where keep(x, y) is positive, its edges rolled in. P(x, y): point of the surface; N(p, x, y): its normal.
 * keep must not change faster than the distance does. open(x, y): true where the edge runs on under a neighbour and is not rolled.
 * The outline is followed first, then filled with triangles that are divided where the surface turns or a side is longer than max(x, y).
 */
export function sheet(box, P, N, keep, { edge = roll(0.0016, 0.007), max = 0.030, bend = 0.970, tol = 0.00010, least = 0.0036, leaf = 0.0020, open } = {}) {
  const r = edge ? edge[edge.length - 1][0] : 0, [bx0, by0, bx1, by1] = box, field = (x, y) => Math.min(keep(x, y) - r, x - bx0 - 1e-5, bx1 - x - 1e-5, y - by0 - 1e-5, by1 - y - 1e-5), lim = typeof max === 'number' ? () => max : max;
  const loops = trace([bx0 - 0.0007, by0 - 0.0007, bx1 + 0.0008, by1 + 0.0008], field, tol, leaf), outer = loops.filter(l => area(l) > 0).sort((a, b) => area(a) - area(b)), holes = outer.map(() => []); for (const l of loops) if (area(l) < 0) { const i = outer.findIndex(o => holds(o, l[0])); if (i >= 0) holes[i].push(l); }
  const X = [], Y = [], pos = [], nor = [], add = (x, y) => { const p = P(x, y), n = N(p, x, y); X.push(x); Y.push(y); pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); return X.length - 1; };
  let T = []; const V = v => new THREE.Vector2(v[0], v[1]); outer.forEach((o, i) => { const all = [...o, ...holes[i].flat()], at = all.map(p => add(p[0], p[1])); for (const t of THREE.ShapeUtils.triangulateShape(o.map(V), holes[i].map(h => h.map(V)))) T.push(at[t[0]], at[t[1]], at[t[2]]); });
  const M = 1 << 20, key = (a, b) => a < b ? a * M + b : b * M + a, cross = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
  for (let i = 0; i < T.length; i += 3) if (cross(T[i], T[i + 1], T[i + 2]) < 0) [T[i + 1], T[i + 2]] = [T[i + 2], T[i + 1]];
  const inCircle = (a, b, c, d) => { const ax = X[a] - X[d], ay = Y[a] - Y[d], bx = X[b] - X[d], by = Y[b] - Y[d], cx = X[c] - X[d], cy = Y[c] - Y[d]; return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay); };
  let slots = new Int32Array(0); const flips = most => { // no needles: turn the common side of two triangles wherever that makes them rounder
    let size = 1024; while (size < T.length * 2) size *= 2; if (slots.length !== size * 3) slots = new Int32Array(size * 3);
    for (let pass = 0; pass < most; pass++) {
      slots.fill(-1); const done = new Uint8Array(T.length / 3); let n = 0;
      for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) {
        const a = T[t + e], b = T[t + (e + 1) % 3], lo = a < b ? a : b, hi = a < b ? b : a; let k = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & (size - 1); while (slots[k * 3] >= 0 && (slots[k * 3] !== lo || slots[k * 3 + 1] !== hi)) k = (k + 1) & (size - 1);
        if (slots[k * 3] < 0) { slots[k * 3] = lo; slots[k * 3 + 1] = hi; slots[k * 3 + 2] = t + e; continue; } const o = slots[k * 3 + 2], f = o % 3, u = o - f; if (done[t / 3] || done[u / 3]) continue;
        const c = T[t + (e + 2) % 3], d = T[u + (f + 2) % 3]; if (inCircle(a, b, c, d) <= 1e-17 || cross(a, d, c) <= 1e-12 || cross(d, b, c) <= 1e-12) continue;
        T[t] = a; T[t + 1] = d; T[t + 2] = c; T[u] = d; T[u + 1] = b; T[u + 2] = c; done[t / 3] = done[u / 3] = 1; n++; break;
      }
      if (n < 3) break;
    }
  };
  flips(12); for (let round = 0; round < 8; round++) {
    const mid = new Map(), split = (a, b) => { const k = key(a, b); let m = mid.get(k); if (m === undefined) { const i = a * 3, j = b * 3, l = Math.hypot(pos[i] - pos[j], pos[i + 1] - pos[j + 1], pos[i + 2] - pos[j + 2]), c = nor[i] * nor[j] + nor[i + 1] * nor[j + 1] + nor[i + 2] * nor[j + 2]; const x = (X[a] + X[b]) / 2, y = (Y[a] + Y[b]) / 2; m = l > least && (c < bend || l > lim(x, y)) ? add(x, y) : -1; mid.set(k, m); } return m; }, U = [];
    for (let t = 0; t < T.length; t += 3) {
      let [a, b, c] = [T[t], T[t + 1], T[t + 2]], p = split(a, b), q = split(b, c), s = split(c, a); const n = (p >= 0) + (q >= 0) + (s >= 0);
      if (!n) U.push(a, b, c); else if (n === 3) U.push(a, p, s, p, b, q, s, q, c, p, q, s); else { while (p < 0 || (n === 2 && q < 0)) [a, b, c, p, q, s] = [b, c, a, q, s, p]; if (n === 1) U.push(a, p, c, p, b, c); else U.push(p, b, q, a, p, q, a, q, c); }
    }
    if (U.length === T.length) break; T = U; flips(round < 2 ? 6 : 3);
  }
  const out = T, uv = []; for (let i = 0; i < X.length; i++) uv.push(X[i], Y[i]);
  if (edge) {
    const free = new Map(); for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3], k = key(a, b); if (free.has(k)) free.delete(k); else free.set(k, [a, b]); }
    const rings = new Map(), turn = i => {
      let g = rings.get(i); if (g) return g; g = [i]; rings.set(i, g); const e = 3e-4, x = X[i], y = Y[i], n = [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], o = [field(x - e, y) - field(x + e, y), field(x, y - e) - field(x, y + e), 0], dn = o[0] * n[0] + o[1] * n[1]; for (let a = 0; a < 3; a++) o[a] -= n[a] * dn; const l = Math.hypot(...o) || 1, wide = Math.min(3, l / (Math.hypot(o[0], o[1]) || 1)); // as wide as drawn, also where the surface turns away
      const flat = open && open(x, y);
      for (let [s, d, deg] of edge) { if (flat) { s = deg = 0; d *= 0.05; } const c = Math.cos(deg * Math.PI / 180), q = Math.sin(deg * Math.PI / 180); g.push(pos.length / 3); for (let a = 0; a < 3; a++) { pos.push(pos[i * 3 + a] + o[a] / l * s * wide - n[a] * d); nor.push(n[a] * c + o[a] / l * q); } uv.push(x, y); } return g;
    };
    for (const [A, B] of free.values()) { const a = turn(A), b = turn(B); for (let k = 0; k < edge.length; k++) out.push(a[k], a[k + 1], b[k + 1], a[k], b[k + 1], b[k]); }
  }
  const g = new THREE.BufferGeometry(), set = (n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s)); set('position', pos, 3); set('normal', nor, 3); set('uv', uv, 2); g.setIndex(out); return g;
}
/** Normal of a surface z = f(x, y) */
export const slopeOf = f => p => { const e = 5e-4, a = (f(p[0] - e, p[1]) - f(p[0] + e, p[1])) / (2 * e), b = (f(p[0], p[1] - e) - f(p[0], p[1] + e)) / (2 * e), l = Math.hypot(a, b, 1); return [a / l, b / l, 1 / l]; };
