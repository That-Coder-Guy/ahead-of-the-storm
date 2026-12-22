// Deterministic scenery. The land is divided like the real Plains: one-mile sections between gravel roads. Each section
// is generated once from hash(section) into plain arrays; index.js decides what to draw at which detail.
import { groundHeight, roadX, hash, MILE } from '../core/world.js';
import { basis } from './pool.js';
import { BLINK } from './lights.js';

const SEED = 36;                                   // chosen so the first few miles have a good, sparse mix
const TAU = Math.PI * 2;
export const TOWN_EVERY = 11, TOWN_PHASE = 5;          // in sections (≈17.7 km)
export const FARM_EVERY = 21, FARM_PHASE = 6;          // wind farm spacing in sections (≈34 km)
const mod = (a, n) => ((a % n) + n) % n;

export function townAt(n) { // is there a town in section n? it sits just past the crossroad at the section's low-z end
  return mod(n + TOWN_PHASE, TOWN_EVERY) === 0 ? { n, side: hash(n, 3, SEED) < 0.5 ? 1 : -1 } : null;
}

export function makeSection(n) {
  const S = { n, z0: n * MILE, rigid: [], trees: [], lines: [], lights: [], solids: [], herds: [], mills: [], pumps: [], marks: {} };
  let hn = 0; const R = () => hash(n * 4096 + hn++, 7, SEED), pick = a => a[Math.floor(R() * a.length)], span = (a, b) => a + (b - a) * R();
  const claimed = []; // circles [x, z, r]
  const free = (x, z, r) => claimed.every(c => (c[0] - x) ** 2 + (c[1] - z) ** 2 > (c[2] + r) ** 2);
  const at = (side, u, z) => ({ x: roadX(z) + side * u, z });
  /** find room for a feature of radius r at road distance u0…u1; near = bias toward the road */
  const claim = (r, u0, u1, bias = 1.6, zfix) => { for (let k = 0; k < 8; k++) { const side = R() < 0.5 ? -1 : 1, z = zfix ? zfix() : S.z0 + r + 14 + R() * (MILE - 2 * r - 28), u = Math.max(u0, r + 26) + Math.pow(R(), bias) * (u1 - u0), p = at(side, u, z); if (free(p.x, z, r)) { claimed.push([p.x, z, r]); return { ...p, side, u }; } } return null; };
  const mark = (k, p) => (S.marks[k] ||= []).push([p.x, p.z]);
  const rigid = (kind, x, z, yaw = 0, o = {}) => { const s = o.s ?? 1; S.rigid.push({ kind, x, y: groundHeight(x, z) + (o.dy || 0), z, m: basis(yaw, o.sx ?? s, o.sy ?? s, o.sz ?? s), a: o.seed ?? R(), b: o.wear ?? 0.4, c: 0, d: o.lit ?? 1, lamp: o.lamp, range: o.range ?? 9000 }); if (o.box) S.solids.push({ x, z, hx: o.box[0] * s, hz: o.box[1] * s, yaw, id: kind }); if (o.round) S.solids.push({ x, z, r: o.round * s, id: kind, type: o.soft ? 'soft' : 'hard', item: o.soft ? S.rigid[S.rigid.length - 1] : undefined }); };
  const tree = (v, x, z, s) => { S.trees.push({ v, x, y: groundHeight(x, z), z, s, yaw: R() * TAU, seed: R() }); if (Math.abs(x - roadX(z)) < 260) S.solids.push({ x, z, r: (v < 2 ? 0.55 : v < 4 ? 0.3 : 0.9) * s, id: 'tree', type: 'hard' }); };
  const line = (a, b, r0, r1, col, rough, fade) => S.lines.push([...a, ...b, r0, r1, col, rough, fade]);

  const town = townAt(n) || (townAt(n + 1) ? 'edge' : null);
  if (town && town !== 'edge') buildTown(town);
  else {
    if (R() < 0.17) creek();
    if (R() < 0.22) pivot();
    if (R() < 0.50) farmstead();
    if (R() < 0.36) windmill();
    if (R() < 0.36) herd();
    if (R() < 0.34) bales();
    if (R() < 0.13) pumpjacks();
    if (R() < 0.45) loneTrees();
  }
  const belts = Math.floor(R() * 2.4); for (let i = 0; i < belts; i++) belt(R() < 0.45 ? 260 : 1200, R() < 0.5 ? 1400 : 3600);
  farHorizon();
  return S;

  // -------------------------------------------------------------- features
  function farmstead(fix) {
    // farmyards sit beside the gravel section road, a drive's length back from it
    const p = fix || claim(95, 130, 2600, 1.9, () => (R() < 0.5 ? S.z0 + span(75, 130) : S.z0 + MILE - span(75, 130))); if (!p) return; mark('farm', p);
    const yaw = -p.side * Math.PI / 2 + (R() < 0.4 ? Math.PI / 2 : 0), old = R(), wear = 0.15 + 0.75 * old; // front toward the highway or the side road
    const L = (lx, lz) => [p.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), p.z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
    const lampAt = L(-14, 6), lamp = [lampAt[0] + 1.3 * Math.cos(yaw), groundHeight(...lampAt) + 7.5, lampAt[1] - 1.3 * Math.sin(yaw), 26];
    const put = (k, lx, lz, turn, o = {}) => rigid(k, ...L(lx, lz), yaw + turn + (R() - 0.5) * 0.03, { lamp, ...o });
    rigid('yardPole', lampAt[0], lampAt[1], yaw, { lit: 1, range: 1500, round: 0.2 }); S.lights.push([lamp[0], lamp[1], lamp[2], 26, 1, 0.66, 0.34, BLINK.STEADY, true]);
    const lit = R() < 0.8 ? 1 : 0; put(R() < 0.72 ? 'farmhouse' : 'ranchHouse', 6, 0, 0, { wear: wear * 0.5, lit, box: [6.5, 5.5] });
    const flip = R() < 0.5 ? -1 : 1; if (R() < 0.8) put('barn', -44 * flip, -26, R() < 0.5 ? 0 : Math.PI / 2, { wear: 0.25 + 0.75 * old, lit: 0, s: span(0.85, 1.05), box: [9.8, 6.5] });
    if (R() < 0.75) put('machineShed', 40 * flip, -34, flip > 0 ? -Math.PI / 2 : Math.PI / 2, { wear: 0.2 + old * 0.4, lit: 0, s: span(0.8, 1.05), box: [12, 7] });
    const bins = 1 + Math.floor(R() * 3.6), bs = span(0.8, 1.15); if (R() < 0.8) for (let i = 0; i < bins; i++) put('grainBin', -6 + i * 9.2 * bs, -46 - (i & 1), 0, { s: bs * (i === bins - 1 ? 0.82 : 1), wear: 0.15 + 0.5 * old, round: 3.7 });
    if (R() < 0.3) put('silo', -58 * flip, -40, 0, { wear, s: span(0.85, 1.05), round: 2.6 }); put('propaneTank', 17, -9, 0.4, { wear: 0.3, range: 2500, round: 1.3 });
    if (R() < 0.35) put('machineShed', -20, -66, 0, { wear: 0.7, lit: 0, s: 0.55, box: [12, 7] });
    // windbreak on the north (+x) and west (−z) sides, where winter comes from: cedars outside, elms inside
    const N = 68, step = 6.2; for (let i = -9; i < 11; i++) { if (R() < 0.9) tree(4 + (R() * 2 | 0), p.x + N + 8 + span(-0.7, 0.7), p.z + i * 4.6 - 6 + span(-0.6, 0.6), span(0.85, 1.3)); if (i % 2 === 0 && R() < 0.85) tree(2 + (R() * 2 | 0), p.x + N, p.z + i * step * 0.8 + span(-1, 1), span(0.8, 1.1)); if (R() < 0.85) tree(4 + (R() * 2 | 0), p.x + i * 4.6 + 6 + span(-0.6, 0.6), p.z - N - 7, span(0.85, 1.3)); if (i % 2 === 0 && R() < 0.8) tree(2 + (R() * 2 | 0), p.x + i * 4.4 + span(-1, 1), p.z - N + 1, span(0.8, 1.1)); }
    for (let i = 0; i < 4; i++) if (R() < 0.7) { const q = L(span(-22, 26), R() < 0.6 ? span(13, 24) : span(-22, -14)); tree(R() < 0.35 ? pick([0, 1]) : 2 + (R() * 2 | 0), ...q, span(0.7, 1.0)); }
    if (R() < 0.4) millAt(...L(-26, -58), span(0.9, 1.05));
  }
  function millAt(x, z, s = 1) {
    const H = 10.5 * s, y = groundHeight(x, z), g = [0.27, 0.27, 0.26], w = 1.25 * s, foot = (k, t) => { const a = k * Math.PI / 2 + Math.PI / 4, r = w * 1.414 * (1 - t) + 0.12; return [x + Math.cos(a) * r, y - 0.2 + H * t, z + Math.sin(a) * r]; };
    for (let k = 0; k < 4; k++) { line(foot(k, 0), foot(k, 1), 0.055, 0.045, g, 0.55, 4000); for (let j = 1; j < 5; j++) line(foot(k, j * 0.2), foot(k + 1, j * 0.2), 0.03, 0.03, g, 0.55, 1500); for (let j = 0; j < 4; j++) { line(foot(k, j * 0.2 + 0.01), foot(k + 1, j * 0.2 + 0.2), 0.009, 0.009, g, 0.6, 700); line(foot(k + 1, j * 0.2 + 0.01), foot(k, j * 0.2 + 0.2), 0.009, 0.009, g, 0.6, 700); } }
    line([x, y, z], [x, y + H, z], 0.022, 0.022, [0.2, 0.17, 0.15], 0.7, 900); S.mills.push({ x, y: y + H - 0.2, z, s, seed: R(), wear: R(), yaw: 0, spin: R() * TAU }); S.solids.push({ x, z, r: 1.3 * s, type: 'hard', id: 'windmill' });
  }
  function windmill() { const p = claim(14, 45, 900, 1.8); if (!p) return; mark('windmill', p); millAt(p.x, p.z); const a = R() * TAU; rigid('stockTank', p.x + Math.cos(a) * 4.6, p.z + Math.sin(a) * 4.6, 0, { wear: 0.5, range: 1200, round: 1.6 }); if (R() < 0.35) tree(pick([1, 2, 3]), p.x + span(8, 13), p.z + span(-10, 10), span(0.6, 0.9)); }
  function bales() {
    const p = claim(120, 60, 420, 1.3); if (!p) return; mark('bale', p); const rows = 3 + (R() * 3 | 0), gap = span(26, 36), ax = R() < 0.5; // dropped by the baler every so often along each windrow
    for (let r = 0; r < rows; r++) { const o = R(); for (let i = -4; i < 5; i++) { if (R() < 0.42) continue; const a = (i + o * 0.8 + span(-0.18, 0.18)) * 24, b = (r - (rows - 1) / 2) * gap + span(-1.2, 1.2); const x = p.x + (ax ? a : b), z = p.z + (ax ? b : a); if (Math.abs(x - roadX(z)) < 27) continue; rigid('bale', x, z, (ax ? Math.PI / 2 : 0) + span(-0.35, 0.35), { wear: 0.5, range: 2600, round: 0.85, soft: true, s: span(0.95, 1.06) }); } }
  }
  function loneTrees() { const p = claim(24, 45, 1000, 1.5); if (!p) return; mark('tree', p); const k = R() < 0.55 ? 1 : 2 + (R() * 3 | 0); for (let i = 0; i < k; i++) tree(R() < 0.8 ? (R() * 2 | 0) : 2 + (R() * 2 | 0), p.x + (i ? span(-20, 20) : 0), p.z + (i ? span(-20, 20) : 0), (i ? span(0.55, 1) : span(0.85, 1.12))); }
  function belt(u0, u1) { // planted shelterbelt: two or three rows, dead straight, along a section or quarter line
    const alongX = R() < 0.55, len = span(180, 620), side = R() < 0.5 ? -1 : 1, z = alongX ? S.z0 + pick([0.012, 0.25, 0.5, 0.75, 0.988]) * MILE + (R() - 0.5) * 6 : S.z0 + span(0.05, 0.5) * MILE, u = span(u0, u1); if (townAt(n) && u < 1500) return;
    const rows = 2 + (R() < 0.4 ? 1 : 0), x0 = roadX(z) + side * u; let c = 0; const gaps = R() * 0.25; if (!mark.belt) mark('belt', { x: x0, z });
    for (let r = 0; r < rows; r++) { const ced = r === 0 || (r === 2 && R() < 0.5), st = ced ? 4.4 : 6.4; for (let d = 0; d < len; d += st) { if (hash(n * 97 + Math.floor(d / 28), r, 5) < gaps || R() < 0.07 || c++ > 230) continue; const off = r * 6.5 + span(-0.5, 0.5), a = d + span(-0.8, 0.8); const x = x0 + (alongX ? side * a : off), zz = z + (alongX ? off : a); tree(ced ? 4 + (R() * 2 | 0) : 2 + (R() * 2 | 0), x, zz, ced ? span(0.8, 1.35) : span(0.75, 1.15)); } }
  }
  function creek() { // cottonwoods strung along a draw
    const side = R() < 0.5 ? -1 : 1, z = S.z0 + span(0.25, 0.75) * MILE; let u = span(70, 420); const end = u + span(500, 2200), ph = R() * TAU; mark('creek', at(side, u, z)); while (u < end) { const zz = z + Math.sin(u * 0.006 + ph) * 70 + Math.sin(u * 0.017 + ph * 2) * 26; if (hash(n * 31 + Math.floor(u / 90), 9, SEED) < 0.68) { const p = at(side, u, zz + span(-13, 13)); if (free(p.x, p.z, 8)) { tree(R() < 0.72 ? (R() * 2 | 0) : 2 + (R() * 2 | 0), p.x, p.z, span(0.5, 1.02)); claimed.push([p.x, p.z, 6]); } } u += span(7, 24); }
  }
  function farHorizon() { // groves and other people's farms, 3–8 km off: only ever a few pixels tall
    for (let i = 0; i < 5; i++) { const side = R() < 0.5 ? -1 : 1, u = span(3000, 8000), z = S.z0 + R() * MILE, x = roadX(z) + side * u, k = 6 + R() * 26 | 0, ax = R() < 0.5, st = span(7, 12); for (let j = 0; j < k; j++) S.trees.push({ v: 2 + (R() * 4 | 0), x: x + (ax ? j * st : span(-8, 8)), y: groundHeight(x, z) - 0.3, z: z + (ax ? span(-8, 8) : j * st), s: span(0.9, 1.5), yaw: 0, seed: R() });
      if (R() < 0.4) { const y = groundHeight(x + 30, z + 20) + 8; S.lights.push([x + 30, y, z + 20, 26, 1, R() < 0.5 ? 0.66 : 0.85, R() < 0.5 ? 0.34 : 0.8, BLINK.STEADY]); rigid('barn', x + 40, z + 30, R() * 3, { lit: 0, wear: R() }); rigid('grainBin', x + 62, z + 20, 0, { wear: 0.2 }); } }
  }
  function pivot() { // quarter-mile centre pivot parked at some angle
    const side = R() < 0.5 ? -1 : 1, z = S.z0 + (R() < 0.5 ? 0.25 : 0.75) * MILE, u = 440 + R() * 700, c = at(side, u, z), a = R() * TAU, spans = 7, L = 54; const dx = Math.cos(a), dz = Math.sin(a), g = [0.42, 0.43, 0.43]; for (let i = 0; i <= spans; i++) { if (!free(c.x + dx * i * L, z + dz * i * L, 20)) return; } mark('pivot', { x: c.x + dx * 60, z: z + dz * 60 });
    const J = []; for (let i = 0; i <= spans; i++) { const x = c.x + dx * i * L, zz = z + dz * i * L; claimed.push([x, zz, 28]); J.push([x, groundHeight(x, zz), zz]); }
    for (let i = 0; i <= spans; i++) {
      const [x, y, zz] = J[i], top = 4.0; const leg = (lx, lz, t) => [x + (dx * lx - dz * lz) * t, y + 0.6 * t + top * (1 - t), zz + (dz * lx + dx * lz) * t]; const apex = [x, y + top, zz];
      if (i === 0) for (const [p, q] of [[1.6, 1.6], [1.6, -1.6], [-1.6, 1.6], [-1.6, -1.6]]) { const f = leg(p, q, 1); f[1] = y - 0.2; line(apex, f, 0.05, 0.05, g, 0.45, 2500); }
      else { rigid('pivotTower', x, zz, -a, { wear: 0.4, range: 1800, round: 1.4 }); for (const s of [-1, 1]) { line(apex, leg(0, s * 1.95, 1), 0.04, 0.04, g, 0.45, 2500); line([x + dx * 0.5, y + top - 0.1, zz + dz * 0.5], leg(0, s * 1.95, 1), 0.02, 0.02, g, 0.45, 900); } line(leg(0, -1.1, 0.55), leg(0, 1.1, 0.55), 0.02, 0.02, g, 0.45, 900); }
      if (i === spans) { line(apex, [x + dx * 14, y + 3.7, zz + dz * 14], 0.06, 0.05, g, 0.45, 2500); continue; }
      const B = J[i + 1], M = 7, P = [], Q = []; for (let k = 0; k <= M; k++) { const t = k / M, arc = 4 * t * (1 - t); const px = x + (B[0] - x) * t, py = y + (B[1] - y) * t + top + arc * 0.85, pz = zz + (B[2] - zz) * t; P.push([px, py, pz]); Q.push([px, py - 0.25 - arc * 0.95, pz]); }
      for (let k = 0; k < M; k++) { line(P[k], P[k + 1], 0.085, 0.085, g, 0.4, 5000); line(Q[k], Q[k + 1], 0.012, 0.012, g, 0.5, 700); if (k) { for (const s of [-1, 1]) { const q = [Q[k][0] - dz * s * 0.55, Q[k][1], Q[k][2] + dx * s * 0.55]; line(P[k], q, 0.022, 0.022, g, 0.5, 800); } line([Q[k][0] - dz * 0.55, Q[k][1], Q[k][2] + dx * 0.55], [Q[k][0] + dz * 0.55, Q[k][1], Q[k][2] - dx * 0.55], 0.02, 0.02, g, 0.5, 700); } }
      for (let k = 0; k < 16; k++) { const t = (k + 0.5) / 16, px = x + (B[0] - x) * t, pz = zz + (B[2] - zz) * t, gy = y + (B[1] - y) * t; line([px, gy + top + 3.4 * t * (1 - t), pz], [px, gy + 1.6, pz], 0.013, 0.02, [0.05, 0.05, 0.055], 0.7, 450); }
    }
  }
  function pumpjacks() { const k = 1 + (R() * 2.4 | 0); const p = claim(28, 60, 600, 1.7); if (!p) return; mark('pumpjack', p); for (let i = 0; i < k; i++) { const x = p.x + p.side * i * span(120, 170), z = p.z + (i ? span(-60, 60) : 0), s = span(0.85, 1.1), yaw = pick([0, 1, 2, 3]) * Math.PI / 2; S.pumps.push({ x, y: groundHeight(x, z), z, m: basis(yaw, s), a: R(), wear: 0.3 + 0.6 * R(), ph: R() * TAU }); S.solids.push({ x, z, hx: 1.3, hz: 4.6, yaw, id: 'pumpjack' }); } if (R() < 0.6) for (let i = 0; i < 2; i++) rigid('oilTank', p.x + 24, p.z + 18 + i * 5, 0, { wear: 0.4, round: 1.9, range: 5000 }); }
  function herd() {
    const p = claim(48, 34, 260, 1.9); if (!p) return; mark('cattle', p); const N = 9 + (R() * 20 | 0), cows = [], face = R() * TAU, fz = p.z + span(10, 60);
    const place = (f, sep, list) => { for (let k = 0; k < 40; k++) { const q = f(); if (list.every(c => (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 > sep * sep)) { list.push(q); return q; } } const q = f(); list.push(q); return q; };
    const A = [], B = [], edge = z => roadX(z) + p.side * 21.6; const len = Math.max(9, N * 0.95);
    for (let i = 0; i < N; i++) {
      const q = place(() => { const a = R() * TAU, r = Math.sqrt(-2 * Math.log(1 - R() * 0.93)) * 17; let x = p.x + Math.cos(a) * r * 0.8; const z = p.z + Math.sin(a) * r * 1.35; const e = edge(z); if ((x - e) * p.side < 2) x = e + p.side * span(2, 9); return [x, z]; }, 3.4, A);
      const b = place(() => { const z = fz + (R() + R() - 1) * len * 0.62; return [edge(z) + p.side * (1.0 + Math.pow(R(), 1.5) * 8), z]; }, 1.55, B); const h = R();
      cows.push({ ax: q[0], az: q[1], bx: b[0], bz: b[1], yaw: face + (R() - 0.5) * (R() < 0.25 ? 6 : 1.7), byaw: Math.PI + (R() - 0.5) * 0.7, pose: h < 0.60 ? 1 : h < 0.86 ? 0 : 2, s: span(0.93, 1.08) * (R() < 0.14 ? 0.66 : 1), seed: R(), lag: R(), walk: 0, x: q[0], z: q[1], y: 0, r: 0.75, type: 'hard', id: 'cow' });
    }
    S.herds.push({ x: p.x, z: p.z, cows });
  }
  function buildTown(t) { // a grain elevator, a water tower, a few blocks of trees and roofs
    const z = S.z0 + 330, u = 420 + 420 * R(), c = at(t.side, u, z), X = (a, b) => [c.x + t.side * a, z + b]; claimed.push([c.x + t.side * 200, z + 150, 520]); mark('town', c); mark('elevator', { x: c.x, z: z - 40 });
    const E = X(0, -40); rigid('elevator', ...E, Math.PI / 2, { wear: 0.5, range: 26000, box: [42, 9] }); S.lights.push([E[0], groundHeight(...E) + 55, E[1] - 13, 60, 1, 0.05, 0.02, BLINK.SLOW]); S.lights.push([E[0] - t.side * 9, groundHeight(...E) + 12, E[1] + 12, 40, 1, 0.8, 0.6, BLINK.STEADY]);
    const W = X(260, 190); mark('watertower', { x: W[0], z: W[1] }); rigid('waterTower', ...W, 0, { wear: 0.25, range: 26000, round: 6 }); S.lights.push([W[0], groundHeight(...W) + 38.5, W[1], 60, 1, 0.05, 0.02, BLINK.SLOW]);
    for (let bx = 0; bx < 4; bx++) for (let bz = 0; bz < 4; bz++) {
      const [ox, oz] = X(75 + bx * 92, 10 + bz * 100); if (bx < 3) { const y = groundHeight(ox + 40, oz) + 8; S.lights.push([ox + t.side * 44, y, oz - 6, 22, 1, 0.68, 0.36, BLINK.STEADY]); }
      for (let i = 0; i < 4; i++) { if (R() < 0.2) continue; const x = ox + (i & 1 ? 1 : -1) * 21 + span(-3, 3), zz = oz + (i >> 1 ? 1 : -1) * 23 + span(-3, 3), main = bx === 0 && bz < 2; if (Math.hypot(x - W[0], zz - W[1]) < 16) continue; const k = main ? 'shop' : R() < 0.5 ? 'farmhouse' : 'ranchHouse', yaw = (i >> 1 ? 0 : Math.PI) + (R() - 0.5) * 0.04; rigid(k, x, zz, yaw, { s: k === 'farmhouse' ? span(0.75, 0.95) : 1, wear: R() * 0.8, lit: 1, range: 9000, box: k === 'shop' ? [8, 5] : [6.5, 4.5] }); }
      for (let i = 0; i < 7; i++) if (R() < 0.85) tree(R() < 0.25 ? (R() * 2 | 0) : 2 + (R() * 2 | 0), ox + span(-42, 42), oz + (R() < 0.5 ? -1 : 1) * span(38, 46) * (R() < 0.6 ? 1 : 0.1), span(0.7, 1.1));
    }
  }
}

/** turbines of the wind farm belonging to index w (or null) → [{x,y,z,…}] */
export function windFarm(w) {
  const n = w * FARM_EVERY - FARM_PHASE, side = hash(w, 11, SEED) < 0.5 ? 1 : -1, zc = (n + 0.5) * MILE, T = []; let k = 0;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { const h = (a) => hash(w * 512 + k, a, SEED); k++; if (h(1) < 0.16) continue; const z = zc + (i - 4) * 640 + (h(2) - 0.5) * 260 + r * 170, u = 3600 + r * 1250 + (h(3) - 0.5) * 420, x = roadX(z) + side * u; T.push({ x, z, y: groundHeight(x, z), ph: h(4) * TAU, rpm: 9 + h(5) * 4, yaw: null, H: 88 }); }
  return { w, zc, T };
}
