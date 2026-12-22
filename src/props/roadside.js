// The two things that run beside every Nebraska highway: a three-phase power line and a barbed-wire fence.
// Everything is a pure function of integer indices (pole number, post number), so nothing is ever stored for the road
// already driven – except fence the truck has flattened.
import { groundHeight, roadX, roadYaw, crossDist, hash, MILE, ROAD } from '../core/world.js';
import { Pool, basis } from './pool.js';
import { LineBatch } from './lines.js';
import { propMaterial } from './material.js';
import * as B from './buildings.js';

export const POST = MILE / 320;        // 16.5 ft: one rod, the standard spacing
export const POLE_GAP = MILE / 21;     // 76.6 m
const CHUNK = 16;                      // fence posts per streamed chunk
const CORNER = 11.5;                   // half-width of the fence opening at a section road
const F = ROAD.fenceLine;
const WIRE = [0.30, 0.26, 0.23], WIRE_NEW = [0.50, 0.50, 0.50], ALU = [0.13, 0.13, 0.13];
const TGREEN = [0.055, 0.08, 0.055], WOODC = [0.19, 0.15, 0.115];
const HEIGHTS = [0.40, 0.66, 0.91, 1.16, 1.40];
const mod = (a, n) => ((a % n) + n) % n;

export function createRoadside(ctx) {
  const q = ctx.quality.props, mat = propMaterial({ name: 'props:roadside' });
  const pools = {
    pole: new Pool(ctx, B.powerPole(false), mat, 24, { near: true, far: true }),
    poleT: new Pool(ctx, B.powerPole(true), mat, 8, { near: true, far: true }),
    t: new Pool(ctx, B.tPost(), mat, 260, { near: true }),
    wood: new Pool(ctx, B.woodPost(), mat, 160, { near: true }),
    brace: new Pool(ctx, B.bracePost(), mat, 48, { near: true, far: true }),
    rail: new Pool(ctx, B.braceRail(), mat, 24, { near: true }),
    gate: new Pool(ctx, B.tubeGate(), mat, 8, { near: true, far: true }),
  };
  const lines = new LineBatch(ctx, 5200, 1, 'props:fence-lines'), wires = new LineBatch(ctx, 160, 20, 'props:power-lines');
  const meshRange = 2 * CHUNK * POST, postRange = 900 * (0.6 + 0.4 * q), wireRange = 330 * (0.55 + 0.45 * q);

  // ---------------------------------------------------------------- power line
  const poles = new Map();
  function pole(k) {
    let p = poles.get(k); if (p) return p;
    const z = (k + 0.5) * POLE_GAP, x = roadX(z) + ROAD.poleLine, h = i => hash(k, i, 401), y = groundHeight(x, z);
    const rx = (h(1) - 0.5) * 0.035, rz = (h(2) - 0.5) * 0.045 + (h(3) < 0.08 ? 0.05 : 0), yaw = roadYaw(z) + (h(4) - 0.5) * 0.05;
    const m = basis(yaw, 1, 0.97 + 0.06 * h(5), 1, rx, rz), P = B.POLE;
    const pt = (a, b, c) => [x + m[0] * a + m[3] * b + m[6] * c, y + m[1] * a + m[4] * b + m[7] * c, z + m[2] * a + m[5] * b + m[8] * c];
    p = {
      x, y, z, r: 0.17, type: 'hard', id: 'pole', m, seed: h(6), wear: h(7), tr: h(8) < 0.13, top: pt(0, P.H, 0),
      a: pt(-P.half, P.arm + 0.31, 0.14), b: pt(P.half, P.arm + 0.31, 0.14), c: pt(0, P.top - 0.04, 0), n: pt(0.2, P.neutral, 0), // wire attachments
      la: pt(-1.3, P.arm, 0.14), lb: pt(1.3, P.arm, 0.14),
    };
    poles.set(k, p); if (poles.size > 160) for (const j of poles.keys()) if (Math.abs(j - k) > 70) poles.delete(j);
    return p;
  }

  // ---------------------------------------------------------------- fence
  /** quarter-mile stretches share a style; null = no fence here */
  function stretch(side, p) {
    const s = Math.floor(p / 80), h = i => hash(s * 2 + (side > 0 ? 1 : 0), i, 733); if (h(0) < 0.10) return null;
    return { strands: h(1) < 0.45 ? 5 : 4, wood: h(2) < 0.22, rusty: h(3) < 0.6 };
  }
  const gateAt = (side, p) => {
    const s = Math.floor(p / 320); if (hash(s, side > 0 ? 1 : 0, 911) < 0.4) return false;
    return mod(p, 320) === 12 + Math.floor(hash(s, side > 0 ? 3 : 2, 911) * 290);
  };
  const open = p => crossDist(p * POST) < CORNER;                   // the gravel road goes through here
  const key = (side, p) => (side > 0 ? 'n' : 's') + p;
  const broken = new Map();                                        // span key → {t 0..1 fallen, dx, dz}
  const cache = new Map();
  function post(side, p) {
    const k = key(side, p); let o = cache.get(k); if (o) return o;
    const st = stretch(side, p), h = i => hash(p, i + (side > 0 ? 50 : 0), 547);
    if (!st || open(p)) { cache.set(k, o = { none: true }); return o; }
    const edgeE = !stretch(side, p - 1), edgeW = !stretch(side, p + 1), corner = open(p - 1) || open(p + 1) || edgeE || edgeW || gateAt(side, p) || gateAt(side, p - 1);
    const z = p * POST + (corner ? 0 : (h(1) - 0.5) * 0.35), x = roadX(z) + side * (F + (h(2) - 0.5) * 0.08), y = groundHeight(x, z);
    const kind = corner ? 'brace' : st.wood || mod(p, 20) === 7 || h(3) < 0.03 ? 'wood' : 't';
    o = {
      side, p, x, y, z, kind, st, rx: (h(4) - 0.5) * 0.10, rz: (h(5) - 0.5) * 0.10, seed: h(8), gate: gateAt(side, p), att: new Float32Array(15),
      yaw: roadYaw(z) + (side > 0 ? -1 : 1) * Math.PI / 2 + (h(6) - 0.5) * 0.3, sy: kind === 't' ? 0.94 + 0.1 * h(7) : 0.9 + 0.18 * h(7),
      toEast: open(p - 1) || edgeE, toWest: open(p + 1) || edgeW,
    };
    cache.set(k, o); if (cache.size > 2600) for (const [j, v] of cache) if (v.none || Math.abs(v.z - z) > 1600) cache.delete(j);
    return o;
  }
  /** post transform including damage: 9 numbers */
  function frame(o) {
    const a = broken.get(key(o.side, o.p)), b = broken.get(key(o.side, o.p - 1)), hit = a || b; let rx = o.rx, rz = o.rz, yaw = o.yaw;
    if (hit) { // spin so that local +z is the direction of travel, then pitch the post over along it
      const t = Math.max(a?.t || 0, b?.t || 0), e = t * t * (3 - 2 * t);
      yaw = Math.atan2(hit.dx, hit.dz); rx = e * (1.12 + 0.35 * o.seed) * (o.kind === 'brace' ? 0.35 : 1); rz = (o.seed - 0.5) * 0.5 * e;
    } else { // neighbours are pulled toward the gap
      const c = broken.get(key(o.side, o.p + 1)), d = broken.get(key(o.side, o.p - 2)), n = c || d;
      if (n && o.kind !== 'brace') rz += 0.22 * n.t * (c ? 1 : -1) * (o.side > 0 ? 1 : -1);
    }
    return basis(yaw, 1, o.sy, 1, rx, rz);
  }

  function addPoles(cz) {
    const k0 = Math.floor((cz - 2900) / POLE_GAP), k1 = Math.ceil((cz + 2900) / POLE_GAP); let prev = null;
    for (let k = k0; k <= k1; k++) {
      const p = pole(k), d = Math.abs(p.z - cz);
      if (d < 330) (p.tr ? pools.poleT : pools.pole).add(p.x, p.y, p.z, p.m, p.seed, p.wear);
      else {
        lines.add(p.x, p.y, p.z, ...p.top, 0.16, 0.11, [0.15, 0.125, 0.105], 0.85, 4000);
        if (d < 1700) lines.add(...p.la, ...p.lb, 0.055, 0.055, [0.17, 0.145, 0.12], 0.85, 1900);
        if (p.tr && d < 1500) lines.add(p.top[0] - 0.36, p.y + 7.3, p.z, p.top[0] - 0.36, p.y + 8.3, p.z, 0.22, 0.22, [0.3, 0.31, 0.32], 0.5, 1700);
      }
      if (prev && d < 1500) {
        const s = 0.85 + 0.25 * hash(k, 3, 77); let i = 0;
        for (const w of ['a', 'c', 'b', 'n']) { const low = w === 'n'; if (!low || d < 700) wires.add(...prev[w], ...p[w], 0.0095, 0.0095, ALU, 0.45, 1500, low ? s * 1.25 : s, 1, k * 1.7 + i++ * 0.9); }
      }
      prev = p;
    }
  }

  function addFence(side, cz) {
    const p0 = Math.floor((cz - postRange) / POST), p1 = Math.ceil((cz + postRange) / POST); let last = null;
    for (let p = p0; p <= p1; p++) {
      const o = post(side, p); if (o.none) { last = null; continue; }
      const d = Math.abs(o.z - cz), near = d < meshRange, wired = d < wireRange;
      if (!wired && d > 500 && (p & 1) && o.kind === 't') { last = null; continue; }
      const m = near || wired ? frame(o) : null;
      if (near) {
        pools[o.kind].add(o.x, o.y, o.z, m, o.seed, o.st.rusty ? 0.7 : 0.3);
        if (o.toEast !== o.toWest) addBrace(o, o.toEast ? 1 : -1);
      } else {
        const h = (o.kind === 'brace' ? 1.72 : 1.50) * o.sy, t = o.kind === 't', r = t ? 0.018 : o.kind === 'wood' ? 0.065 : 0.095;
        lines.add(o.x, o.y - 0.1, o.z, o.x + (m ? m[3] / o.sy * h : -o.rz * h), o.y + h * (m ? m[4] / o.sy : 1), o.z + (m ? m[5] / o.sy * h : 0), r, r * 0.95, t ? TGREEN : WOODC, 0.8, postRange);
      }
      if (wired) {
        const out = broken.has(key(side, p)) || broken.has(key(side, p - 1)) ? 0 : o.kind === 't' ? 0.022 : 0.075, att = o.att, n = o.st.strands;
        for (let i = 0; i < n; i++) { const h = HEIGHTS[i] * (n === 4 ? 1.08 : 1), k = i * 3; att[k] = o.x + m[3] * h + m[6] * out; att[k + 1] = Math.max(o.y + 0.03, o.y + m[4] * h + m[7] * out); att[k + 2] = o.z + m[5] * h + m[8] * out; }
        if (last) addSpan(side, p - 1, last, o, near);
      }
      last = wired ? o : null;
    }
  }
  /** H-brace of an end post: second post 2.4 m along the fence, rail between them, diagonal twist of wire */
  function addBrace(o, dir) {
    const z = o.z + dir * 2.4, x = roadX(z) + o.side * F, y = groundHeight(x, z);
    pools.brace.add(x, y, z, basis(o.seed * 6, 1, 0.94, 1, o.rx, o.rz), 1 - o.seed, 0.5); pools.rail.add(o.x, o.y, o.z, basis(Math.atan2((x - o.x) * dir, 2.4) + (dir > 0 ? 0 : Math.PI), 1, 1, 1, 0, 0), o.seed, 0.6);
    lines.add(o.x, o.y + 0.15, o.z, x, y + 1.2, z, 0.0055, 0.0055, WIRE, 0.55, 200);
  }
  function addSpan(side, p, a, b, near) {
    const cut = broken.get(key(side, p));
    if (a.gate) {
      if (near) { const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, y = groundHeight(x, z); pools.gate.add(x, y, z, basis(Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2, 1, 1, 1, 0, cut ? 0 : 0), b.seed, 0.4); }
      return;
    }
    const L = a.att, R = b.att, n = Math.min(a.st.strands, b.st.strands), c = b.st.rusty ? WIRE : WIRE_NEW;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (cut && (i & 1)) { lines.add(L[k], L[k + 1], L[k + 2], L[k] + (b.x - a.x) * 0.45 + cut.dx * cut.t, b.y + 0.05, L[k + 2] + (b.z - a.z) * 0.45 + cut.dz * cut.t, 0.0042, 0.0042, c, 0.55, wireRange); continue; } // snapped
      lines.add(L[k], L[k + 1], L[k + 2], R[k], R[k + 1], R[k + 2], 0.0042, 0.0042, c, 0.55, wireRange);
    }
  }
  /** fences also follow the gravel section roads away from the highway */
  function addSideFences(cz) {
    const n0 = Math.ceil((cz - 700) / MILE), n1 = Math.floor((cz + 700) / MILE);
    for (let n = n0; n <= n1; n++) for (const side of [-1, 1]) for (const e of [-1, 1]) {
      if (hash(n * 4 + (side > 0 ? 2 : 0) + (e > 0 ? 1 : 0), 5, 733) < 0.3) continue;
      const z = n * MILE + e * CORNER, x0 = roadX(z) + side * F; let a = null;
      for (let i = 0; i < 70; i++) {
        const x = x0 + side * i * POST, y = groundHeight(x, z), h = 1.46 + 0.08 * hash(i, n, 7), lx = (hash(i, n, 8) - 0.5) * 0.1, r = i ? 0.018 : 0.09;
        lines.add(x, y - 0.1, z, x + lx, y + h, z, r, r, i % 20 ? TGREEN : WOODC, 0.8, 800); const b = [x + lx * 0.8, y];
        if (a && i < 40) for (let j = 1; j < 5; j++) lines.add(a[0], a[1] + HEIGHTS[j] * 0.98, z, b[0], b[1] + HEIGHTS[j] * 0.98, z, 0.0042, 0.0042, WIRE, 0.55, 260);
        a = b;
      }
    }
  }
  function rebuild() {
    const cz = ctx.car.z; for (const k in pools) pools[k].begin(); lines.begin(); wires.begin();
    addPoles(cz); addFence(-1, cz); addFence(1, cz); addSideFences(cz);
    for (const k in pools) pools[k].end(); lines.end(); wires.end();
  }

  // ---------------------------------------------------------------- collision: one soft body per 5 m span
  const spans = new Map();
  function collide(x, z, r, out) {
    const k = Math.round(z / POLE_GAP - 0.5);
    for (let j = k - 1; j <= k + 1; j++) { const p = pole(j), dx = p.x - x, dz = p.z - z, w = r + p.r; if (dx * dx + dz * dz < w * w) out.push(p); }
    const u = x - roadX(z); if (Math.abs(Math.abs(u) - F) > r + 0.6) return;
    const side = u > 0 ? 1 : -1, p = Math.floor(z / POST);
    for (let j = p - 1; j <= p + 1; j++) {
      const a = post(side, j), b = post(side, j + 1); if (a.none || b.none) continue;
      const id = key(side, j), br = broken.get(id); if (br && br.t >= 1) continue;
      const ex = b.x - a.x, ez = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez))), px = a.x + ex * t, pz = a.z + ez * t;
      if ((px - x) ** 2 + (pz - z) ** 2 > (r + 0.05) ** 2) continue;
      let o = spans.get(id);
      if (!o) { o = { x: px, z: pz, r: 0.05, type: 'soft', id: 'fence:' + id, hit: broken.has(id) }; spans.set(id, o); if (spans.size > 600) spans.delete(spans.keys().next().value); }
      o.x = px; o.z = pz; out.push(o);
    }
  }
  const falling = [];
  ctx.bus.on('impact', e => {
    if (typeof e.id !== 'string' || !e.id.startsWith('fence:')) return; const id = e.id.slice(6); if (broken.has(id)) return;
    const c = ctx.car, l = Math.hypot(c.vx, c.vz) || 1, b = { t: 0, dx: c.vx / l, dz: c.vz / l }; broken.set(id, b); falling.push(b);
  });

  let atX = 1e9, atZ = 1e9;
  return {
    pools, lines, wires, collide, broken,
    update(dt) {
      if (falling.length) { for (let i = falling.length - 1; i >= 0; i--) { const b = falling[i]; b.t = Math.min(1, b.t + dt * 4.5); if (b.t >= 1) falling.splice(i, 1); } atZ = 1e9; }
      if (Math.abs(ctx.car.z - atZ) > 38 || Math.abs(ctx.car.x - atX) > 200) { atZ = ctx.car.z; atX = ctx.car.x; rebuild(); }
      else { for (const k in pools) pools[k].place(); lines.place(); wires.place(); }
    },
  };
}
