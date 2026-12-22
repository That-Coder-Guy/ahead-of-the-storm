// Skeletons grow by space colonisation (branches chase free light inside a crown envelope), thickness follows the pipe
// model, leaves are textured sprays. Runs in a worker (aside.js), so no imports in here.

/** The same as in core/world.js */
function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- leaf sprays
/** 2×2 atlas. r: brightness, g/b: leaf tilt (−1…1 → 0…1), a: cover. Mips keep the covered area constant.
    Returns the levels as { data, width, height }. */
function leafAtlas(size = 1024) {
  const cv = typeof document === 'undefined' ? new OffscreenCanvas(size, size) : document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d', { willReadFrequently: true }), S = size / 2; let n = 0; const R = () => hash(n++, 71);
  const leaf = (x, y, r, a, w, sh) => { // heart/deltoid leaf
    c.save(); c.translate(x, y); c.rotate(a); c.scale(1, w); const v = Math.round(255 * Math.min(1, sh)); c.fillStyle = `rgb(${v},${(0.15 + 0.7 * R()) * 255 | 0},${(0.15 + 0.7 * R()) * 255 | 0})`;
    c.beginPath(); c.moveTo(r * 1.1, 0); c.quadraticCurveTo(r * 0.35, r * 0.75, -r * 0.45, r * 0.8); c.quadraticCurveTo(-r * 0.95, r * 0.5, -r * 0.75, 0); c.quadraticCurveTo(-r * 0.95, -r * 0.5, -r * 0.45, -r * 0.8); c.quadraticCurveTo(r * 0.35, -r * 0.75, r * 1.1, 0); c.fill(); c.restore();
  };
  for (let q = 0; q < 4; q++) {
    const ox = (q & 1) * S, oy = (q >> 1) * S; c.save(); c.beginPath(); c.rect(ox + 3, oy + 3, S - 6, S - 6); c.clip();
    if (q < 3) { // a drooping twig with side twigs; root at the bottom centre
      for (let layer = 0; layer < 2; layer++) for (let b = 0; b < 9; b++) {
        const t = b / 8, side = b & 1 ? 1 : -1; const x0 = S * (0.5 + 0.03 * Math.sin(b * 1.7 + q)), y0 = S * (0.97 - 0.62 * t); const len = S * (0.44 - 0.22 * Math.abs(t - 0.45)) * (0.75 + 0.45 * R()), an = -Math.PI / 2 + side * (1.15 - 0.75 * t) + (R() - 0.5) * 0.4;
        if (!layer) { c.strokeStyle = 'rgb(70,128,128)'; c.lineWidth = S * 0.007; c.beginPath(); c.moveTo(ox + S * 0.5, oy + S); c.lineTo(ox + x0, oy + y0); c.lineTo(ox + x0 + Math.cos(an) * len, oy + y0 + Math.sin(an) * len); c.stroke(); }
        const m = q === 1 ? 13 : 9; for (let k = 0; k < m; k++) { const s = (k + 0.7 + R() * 0.6) / m; const r = S * (q === 1 ? 0.026 : 0.036) * (0.7 + 0.6 * R()); leaf(ox + x0 + Math.cos(an) * len * s + (R() - 0.5) * S * 0.11, oy + y0 + Math.sin(an) * len * s + (R() - 0.5) * S * 0.11, r, R() * 6.283, 0.45 + 0.55 * R(), (layer ? 0.62 : 0.42) + 0.38 * R()); }
      }
    } else { // redcedar: dense scaly sprays
      for (let k = 0; k < 620; k++) { const t = R(), y0 = S * (0.97 - 0.8 * t), w = S * 0.42 * Math.pow(1 - t, 0.6) * (0.4 + 0.6 * R()), sd = R() < 0.5 ? -1 : 1, x0 = S * 0.5 + sd * w * R(); const an = -Math.PI / 2 + sd * (0.35 + 0.6 * R()), l = S * (0.04 + 0.06 * R()); const v = 255 * (0.35 + 0.6 * R()) | 0; c.strokeStyle = `rgb(${v},${(0.2 + 0.6 * R()) * 255 | 0},${(0.2 + 0.6 * R()) * 255 | 0})`; c.lineWidth = S * (0.008 + 0.008 * R()); c.lineCap = 'round'; c.beginPath(); c.moveTo(ox + x0, oy + y0); c.quadraticCurveTo(ox + x0 + Math.cos(an) * l * 0.5, oy + y0 + Math.sin(an) * l * 0.5, ox + x0 + Math.cos(an - sd * 0.3) * l, oy + y0 + Math.sin(an - sd * 0.3) * l); c.stroke(); }
    }
    c.restore();
  }
  let lv = c.getImageData(0, 0, size, size).data, s = size; const mips = [];
  // colour of empty texels: neutral, so filtering never pulls in black
  const base = new Uint8Array(lv.length); for (let i = 0; i < lv.length; i += 4) { const a = lv[i + 3]; if (a > 8) { base[i] = lv[i]; base[i + 1] = lv[i + 1]; base[i + 2] = lv[i + 2]; } else { base[i] = 150; base[i + 1] = base[i + 2] = 128; } base[i + 3] = a; }
  const cover = (d, k) => { let m = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * k > 127) m++; return m / (d.length / 4); }; const target = cover(base, 1); mips.push({ data: base, width: s, height: s }); let cur = base;
  while (s > 1) {
    const h = s >> 1, o = new Uint8Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { let r = 0, g = 0, b = 0, a = 0, w = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const p = ((y * 2 + j) * s + x * 2 + i) * 4, A = cur[p + 3] + 1; r += cur[p] * A; g += cur[p + 1] * A; b += cur[p + 2] * A; a += cur[p + 3]; w += A; } const p = (y * h + x) * 4; o[p] = r / w; o[p + 1] = g / w; o[p + 2] = b / w; o[p + 3] = a / 4; }
    cur = o; const out = new Uint8Array(o); if (h >= 4) { let lo = 0.5, hi = 4; for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (cover(o, m) < target) lo = m; else hi = m; } for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, out[i] * hi); }
    mips.push({ data: out, width: h, height: h }); s = h;
  }
  return mips;
}

// ---------------------------------------------------------------- growth
function grow(spec, seed) {
  let hn = 0; const R = () => hash(hn++, seed, 17); const { H, crown, lobes, trunk, step = 0.45, infl = 5, kill = 0.95, points = 1100, tropism = 0.12 } = spec;
  // crown envelope = several ellipsoid lobes, so the outline is lumpy with gaps of sky
  const L = []; for (let i = 0; i < lobes; i++) { const a = i * 2.4 + R() * 0.7, up = i === 0 ? 1 : (i - 0.5 + (R() - 0.5) * 0.8) / lobes, d = i === 0 ? 0.1 : (0.42 + 0.42 * R()) * (1 - 0.55 * up * up); const r = crown * (0.30 + 0.30 * R()); L.push([Math.cos(a) * d * crown, trunk + (H - trunk) * (0.20 + 0.58 * up), Math.sin(a) * d * crown, r, r * (0.72 + 0.25 * R()) * Math.min(1, (H - trunk) / crown / 1.2)]); }
  const pts = []; while (pts.length < points) { const l = L[Math.floor(R() * L.length)]; const x = R() * 2 - 1, y = R() * 2 - 1, z = R() * 2 - 1, q = x * x + y * y + z * z; if (q > 1 || q < 0.12) continue; const Y = l[1] + y * l[4]; if (Y < trunk * 0.72 || Y > H) continue; pts.push([l[0] + x * l[3], Y, l[2] + z * l[3], 0, 1e9]); }
  const N = [{ p: [0, 0, 0], par: -1, kids: 0 }]; const lean = [(R() - 0.5) * 0.14, (R() - 0.5) * 0.14]; const NP = new Float64Array(3 * 8192); // node positions once more, packed for the search below
  const add = (p, par) => { NP.set(p, N.length * 3); N.push({ p, par, kids: 0 }); N[par].kids++; return N.length - 1; };
  let last = 0; for (let y = step; y < trunk; y += step) { const b = N[last].p; last = add([b[0] + (lean[0] + (R() - 0.5) * 0.12) * step, y, b[2] + (lean[1] + (R() - 0.5) * 0.12) * step], last); }
  let done = 0; const infl2 = infl * infl, kill2 = kill * kill;
  for (let it = 0; it < 90; it++) {
    for (const q of pts) if (q[4] >= 0) { const [x, y, z] = q; let near = q[3], best = q[4]; for (let i = done, k = i * 3, n = N.length; i < n; i++, k += 3) { const a = NP[k] - x, b = NP[k + 1] - y, c = NP[k + 2] - z, d = a * a + b * b + c * c; if (d < best) { best = d; near = i; } } q[3] = near; q[4] = best; }
    done = N.length; const pull = new Map(); let any = false;
    for (const q of pts) { if (q[4] < 0) continue; if (q[4] < kill2) { q[4] = -1; continue; } if (q[4] > infl2 && it > 14) continue; const p = N[q[3]].p, l = Math.sqrt(q[4]); const v = pull.get(q[3]) || [0, 0, 0]; v[0] += (q[0] - p[0]) / l; v[1] += (q[1] - p[1]) / l; v[2] += (q[2] - p[2]) / l; pull.set(q[3], v); }
    for (const [i, v] of pull) { if (N[i].kids > 2) continue; const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1, p = N[i].p, par = N[i].par >= 0 ? N[N[i].par].p : p; const d = [v[0] / l + (p[0] - par[0]) * 0.7 + (R() - 0.5) * 0.35, v[1] / l + (p[1] - par[1]) * 0.7 + tropism, v[2] / l + (p[2] - par[2]) * 0.7 + (R() - 0.5) * 0.35], m = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1; add([p[0] + d[0] / m * step, p[1] + d[1] / m * step, p[2] + d[2] / m * step], i); any = true; }
    if (!any || N.length > 5200) break;
  }
  // pipe model, from the tips down
  const e = 2.35; for (const n of N) n.a = 0; for (let i = N.length - 1; i >= 0; i--) { const n = N[i]; if (n.a === 0) n.a = Math.pow(0.011, e); n.r = Math.pow(n.a, 1 / e); if (n.par >= 0) N[n.par].a += n.a; }
  // remap so tips stay twig-thin and the trunk gets its real girth
  const r0 = N[0].r, tip = 0.011; for (const n of N) { n.tips = n.a / Math.pow(tip, e); n.r = 0.010 + (spec.r - 0.010) * Math.max(0, (n.r - tip) / (r0 - tip)); } for (let i = 0; i < 4 && i < N.length; i++) N[i].r *= 1 + 0.35 * (1 - i / 4); return N;
}

/** vertex layout: position, normal, uv, aT (x: leaf 1 / bark 0, y: sway phase, z: flex 0..1, w: crown occlusion) */
class TreeGeo {
  constructor() { this.p = []; this.n = []; this.t = []; this.a = []; this.i = []; }
  v(p, n, u, v, a) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.t.push(u, v); this.a.push(a[0], a[1], a[2], a[3]); return this.p.length / 3 - 1; }
  build() { return { position: new Float32Array(this.p), normal: new Float32Array(this.n), uv: new Float32Array(this.t), aT: new Float32Array(this.a), index: new (this.p.length / 3 < 65535 ? Uint16Array : Uint32Array)(this.i) }; }
}
const norm = v => { const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function broadleaf(spec, seed) {
  const N = grow(spec, seed), g = new TreeGeo(); let hn = 0; const R = () => hash(hn++, seed, 29); const c0 = [0, spec.trunk + (spec.H - spec.trunk) * 0.42, 0], cr = [spec.crown, (spec.H - spec.trunk) * 0.62, spec.crown];
  const rel = p => Math.hypot((p[0] - c0[0]) / cr[0], (p[1] - c0[1]) / cr[1], (p[2] - c0[2]) / cr[2]); const flex = p => Math.min(1, Math.max(0, p[1] - spec.trunk * 0.6) / spec.H * 0.5 + Math.hypot(p[0], p[2]) / spec.crown * 0.6);
  // rings shared along chains keep the bark continuous
  const ring = new Array(N.length).fill(null); const mk = (i, dir, seg) => { const n = N[i], u = norm(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(dir, u); const b = []; for (let k = 0; k <= seg; k++) { const a = k / seg * 6.2832, q = [0, 1, 2].map(j => u[j] * Math.cos(a) + w[j] * Math.sin(a)); b.push(g.v([0, 1, 2].map(j => n.p[j] + q[j] * n.r), q, k / seg * Math.max(0.12, n.r * 6), i * 0.45, [0, 0, flex(n.p), 0.45 + 0.55 * Math.min(1, rel(n.p))])); } return b; };
  for (let i = 1; i < N.length; i++) { const n = N[i], m = N[n.par]; if (n.tips < 1.5) continue; const seg = n.r > 0.16 ? 9 : n.r > 0.06 ? 6 : n.r > 0.025 ? 4 : 3; const dir = norm([0, 1, 2].map(k => n.p[k] - m.p[k])); let a = ring[n.par]; if (!a || a.length !== seg + 1 || m.r > n.r * 1.35) { const keep = m.r; m.r = Math.min(m.r, n.r * 1.25); a = mk(n.par, dir, seg); m.r = keep; } const b = ring[i] = mk(i, dir, seg); for (let k = 0; k < seg; k++) g.i.push(a[k], a[k + 1], b[k], a[k + 1], b[k + 1], b[k]); }
  // leaf sprays on thin twigs
  for (let i = 1; i < N.length; i++) {
    const n = N[i]; if (n.tips > (spec.leafy) || R() > spec.density) continue; const m = N[n.par], d = norm([0, 1, 2].map(k => n.p[k] - m.p[k])); const count = n.kids === 0 ? 2 : 1;
    for (let q = 0; q < count; q++) {
      const s = spec.leaf * (0.75 + 0.5 * R()); let up = norm([d[0] + (R() - 0.5) * 1.5, d[1] * 0.6 - spec.droop + (R() - 0.5) * 0.9, d[2] + (R() - 0.5) * 1.5]); const rnd = [R() - 0.5, R() - 0.5, R() - 0.5]; let sd = norm(cross(up, rnd)); const fn = cross(sd, up);
      const out = norm([(n.p[0] - c0[0]) / cr[0], (n.p[1] - c0[1]) / cr[1] + 0.25, (n.p[2] - c0[2]) / cr[2]]); const cell = R() < 0.72 ? spec.cell : 2, u0 = (cell & 1) * 0.5, v0 = (cell >> 1) * 0.5, ph = R() * 6.283, oc = Math.min(1, 0.22 + 0.78 * Math.pow(rel(n.p), 1.6)); const fl = flex(n.p);
      const b = []; for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { const p = [0, 1, 2].map(j => n.p[j] - d[j] * 0.1 + (sd[j] * x + up[j] * (y - 0.06)) * s + fn[j] * s * (0.10 - 0.4 * x * x - 0.25 * y * y)); const nn = norm([0, 1, 2].map(j => out[j] * 0.9 + fn[j] * 0.45 * Math.sign(fn[0] * out[0] + fn[1] * out[1] + fn[2] * out[2] || 1) + (sd[j] * x) * 0.5)); b.push(g.v(p, nn, u0 + (x + 0.5) * 0.5, v0 + (1 - y) * 0.5, [1, ph, fl, oc])); }
      g.i.push(b[0], b[1], b[2], b[0], b[2], b[3]);
    }
  }
  return g.build();
}
function cedar(spec, seed) { // dense ragged cone of sprays on a short trunk
  const g = new TreeGeo(); let hn = 0; const R = () => hash(hn++, seed, 31); const { H, crown } = spec; const b0 = [], b1 = []; for (let k = 0; k <= 6; k++) { const a = k / 6 * 6.2832; b0.push(g.v([Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14], [Math.cos(a), 0, Math.sin(a)], k / 6, 0, [0, 0, 0, 0.4])); b1.push(g.v([Math.cos(a) * 0.05, H * 0.8, Math.sin(a) * 0.05], [Math.cos(a), 0, Math.sin(a)], k / 6, 4, [0, 0, 0.5, 0.3])); } for (let k = 0; k < 6; k++) g.i.push(b0[k], b0[k + 1], b1[k], b0[k + 1], b1[k + 1], b1[k]);
  const lump = Array.from({ length: 5 }, () => [R() * 6.283, R(), 0.7 + 0.5 * R()]);
  for (let i = 0; i < 560; i++) { const t = Math.pow(R(), 0.8), a = R() * 6.283, y = H * (0.03 + 0.94 * t); let rad = crown * Math.pow(1 - t, 0.62) * (0.35 + 0.65 * Math.min(1, t * 6 + 0.55)); for (const l of lump) rad *= 1 + 0.16 * l[2] * Math.cos(a - l[0]) * Math.sin(t * 9 + l[1] * 6); const rr = rad * (0.55 + 0.45 * Math.sqrt(R())); const out = [Math.cos(a), 0, Math.sin(a)], p = [out[0] * rr * 0.72, y, out[2] * rr * 0.72]; const up = norm([out[0] * (0.75 - t * 0.35), 0.75 + 0.7 * t + (R() - 0.5) * 0.5, out[2] * (0.75 - t * 0.35)]), rnd = [R() - 0.5, R() - 0.5, R() - 0.5], sd = norm(cross(up, rnd)); const s = (0.85 + 0.5 * R()) * spec.leaf * (1 - 0.35 * t), ph = R() * 6.28, oc = 0.25 + 0.75 * Math.pow(rr / rad, 2); const b = []; for (const [x, v] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { const q = [0, 1, 2].map(j => p[j] + (sd[j] * x + up[j] * v) * s); b.push(g.v(q, norm([out[0] + sd[0] * x * 0.9, 0.30 + 0.5 * v, out[2] + sd[2] * x * 0.9]), 0.5 + (x + 0.5) * 0.5, 0.5 + (1 - v) * 0.5, [1, ph, 0.3 * t + 0.15, oc * (0.28 + 0.72 * v)])); } g.i.push(b[0], b[1], b[2], b[0], b[2], b[3]); }
  return g.build();
}

/** The six kinds of tree, in the order of TREES (trees.js) */
const KINDS = [
  () => broadleaf({ H: 21, crown: 9.5, lobes: 10, trunk: 3.6, r: 0.62, leafy: 4.4, density: 0.92, leaf: 1.45, droop: 0.35, cell: 0, points: 3400 }, 14),
  () => broadleaf({ H: 17, crown: 8.8, lobes: 8, trunk: 2.6, r: 0.55, leafy: 4.4, density: 0.86, leaf: 1.4, droop: 0.4, cell: 0, points: 3000 }, 23),
  () => broadleaf({ H: 12.5, crown: 5.8, lobes: 6, trunk: 2.2, r: 0.3, leafy: 4.4, density: 0.96, leaf: 1.35, droop: 0.2, cell: 1, points: 2300, step: 0.36, kill: 0.62 }, 37),
  () => broadleaf({ H: 10, crown: 5.2, lobes: 4, trunk: 1.7, r: 0.26, leafy: 4.4, density: 0.94, leaf: 1.3, droop: 0.25, cell: 1, points: 1800, step: 0.36, kill: 0.62 }, 53),
  () => cedar({ H: 6.8, crown: 2.1, leaf: 1.15 }, 61),
  () => cedar({ H: 5.0, crown: 2.0, leaf: 1.1 }, 67),
];
/** size: of the leaf atlas in pixels */
export const grove = size => ({ leaves: leafAtlas(size), meshes: KINDS.map(f => f()) });

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data }) => { const g = grove(...data); self.postMessage(g, [...g.leaves.map(m => m.data.buffer), ...g.meshes.flatMap(m => Object.values(m).map(a => a.buffer))]); };
