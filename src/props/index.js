// Roadside and distant objects. layout.js decides what stands where, roadside.js handles poles and fences; this file
// streams sections, picks the level of detail, moves what moves and answers collision queries.
import * as THREE from 'three';
import { MILE, groundHeight } from '../core/world.js';
import { propMaterial } from './material.js';
import { Pool, basis } from './pool.js';
import { LineBatch } from './lines.js';
import { createLights, BLINK } from './lights.js';
import { createTrees, treeMaterials, TREES } from './trees.js';
import { createRoadside } from './roadside.js';
import { createBirds } from './birds.js';
import { cattleMaterial, createHerds } from './cattle.js';
import { createMachinery, machineMaterials } from './machinery.js';
import { aside } from './aside.js';
import { makeSection, windFarm, FARM_EVERY, FARM_PHASE } from './layout.js';
import * as B from './buildings.js';
import { debugView } from './debug.js';

const IDENTITY = basis(0);
let M, cows, grown;

/** Everything that others can work on meanwhile: the driver compiles the big programs, two workers make the cows and the trees. */
export function begin(ctx) {
  const q = ctx.quality.props, low = ctx.quality.name === 'low', here = f => new URL(f, import.meta.url).href;
  M = { solid: propMaterial({ name: 'props:solid' }), cattle: cattleMaterial(), machines: machineMaterials(), trees: treeMaterials(ctx, q < 0.7 ? [85, 110] : q < 0.9 ? [110, 140] : [150, 185]) };
  cows = aside(here('./cow-mesh.js'), 'cows'); grown = aside(here('./tree-mesh.js'), 'grove', low ? 512 : 1024); cows.catch(() => {}); grown.catch(() => {});
  const all = [M.solid, M.cattle, ...M.machines, M.trees.materials[0], M.trees.impostor];
  return { plain: [M.trees.portrait], instanced: [...all, ...all.map(m => m.userData.depth)] };
}

export async function create(ctx) {
  const pause = () => new Promise(r => setTimeout(r, 0)); // between slow steps: lets the loading bar move
  if (!M) begin(ctx);
  const q = ctx.quality.props, REACH = q < 0.7 ? 5 : 7;      // sections kept each way
  const road = createRoadside(ctx), lights = createLights(ctx), birds = createBirds(ctx), herds = createHerds(ctx, M.cattle, await cows), machinery = createMachinery(ctx, M.machines); await pause();

  // ---------------------------------------------------------------- pools
  const { solid } = M, pools = {};
  const near = { near: true };
  for (const [kind, build, cap, opt] of [
    ['farmhouse', B.farmhouse, 40], ['ranchHouse', B.ranchHouse, 40], ['barn', B.barn, 40], ['machineShed', B.machineShed, 24], ['grainBin', B.grainBin, 80], ['silo', B.silo, 12],
    ['propaneTank', B.propaneTank, 12, near], ['yardPole', B.yardPole, 12], ['stockTank', B.stockTank, 10, near], ['bale', B.bale, 90, near], ['oilTank', B.oilTank, 12], ['pivotTower', B.pivotTower, 24],
    ['elevator', B.elevator, 2], ['waterTower', B.waterTower, 2], ['shop', B.shopFront, 12],
  ]) pools[kind] = new Pool(ctx, build(), solid, cap, { far: true, ...opt, name: 'props:' + kind });
  const FAR = 1000; // m; beyond this simplified buildings that cast no shadow
  for (const kind of ['farmhouse', 'ranchHouse', 'barn', 'grainBin']) pools[kind].distant = pools[kind + 'Far'] = new Pool(ctx, B.far(B[kind]), solid, pools[kind].cap, { name: `props:${kind}-far` });
  const trees = createTrees(ctx, M.trees, await grown);
  const treeNear = trees.geos.map((g, i) => new Pool(ctx, g, trees.materials[i], 70, { near: true, far: true, name: 'props:' + TREES[i].name }));
  const treeFar = new Pool(ctx, trees.card, trees.impostor, 6000, { far: true, radius: 30, name: 'props:tree-cards' });
  const steel = new LineBatch(ctx, 3200, 1, 'props:steelwork');

  // ---------------------------------------------------------------- streaming
  const sections = new Map(), farms = new Map(); let staticDirty = true, itemsAt = [1e9, 1e9];
  function stream() {
    const c = Math.floor(ctx.car.z / MILE), all = !sections.has(c); let made = 0;   // after a jump build everything at once, otherwise one section per frame
    for (let d = 0; d <= REACH; d++) for (const n of d ? [c - d, c + d] : [c]) if (!sections.has(n) && (all || !made)) { sections.set(n, makeSection(n)); made++; staticDirty = true; }
    for (const n of sections.keys()) if (Math.abs(n - c) > REACH + 1) { sections.delete(n); staticDirty = true; }
    const w = Math.round((c + FARM_PHASE) / FARM_EVERY);
    for (const k of [w - 1, w, w + 1]) if (!farms.has(k)) farms.set(k, windFarm(k));
    for (const k of farms.keys()) if (Math.abs(k - w) > 1) farms.delete(k);
  }
  /** Far tree cards pick near/far detail in the shader, so they only change when sections stream in or out. */
  function fillCards() {
    treeFar.begin();
    for (const S of sections.values()) for (const t of S.trees) { const cell = t.v * 2 + (t.seed < 0.5 ? 0 : 1), d = trees.dims[cell]; treeFar.add(t.x, t.y, t.z, IDENTITY, t.seed, cell, d[0] * t.s, d[1] * t.s); }
    treeFar.end(); staticDirty = false;
  }
  function fillItems() {
    const { x: cx, z: cz } = ctx.car, reach = trees.near[1] + 30; itemsAt = [cx, cz];
    for (const k in pools) pools[k].begin(); for (const p of treeNear) p.begin(); steel.begin(); lights.begin();
    for (const S of sections.values()) {
      for (const i of S.rigid) {
        const d2 = (i.x - cx) ** 2 + (i.z - cz) ** 2; if (d2 > i.range * i.range) continue;
        const p = pools[i.kind]; (p.distant && d2 > FAR * FAR ? p.distant : p).add(i.x, i.y, i.z, i.m, i.a, i.b, i.c, i.d, i.lamp);
      }
      if (S.z0 < cz + reach && S.z0 + MILE > cz - reach) for (const t of S.trees) if ((t.x - cx) ** 2 + (t.z - cz) ** 2 < reach * reach) treeNear[t.v].add(t.x, t.y, t.z, basis(t.yaw, t.s), t.seed);
      for (const l of S.lines) if (Math.hypot(l[0] - cx, l[2] - cz) < l[10] + 60) steel.add(...l);
      for (const l of S.lights) { lights.add(...l); if (l[8] && Math.hypot(l[0] - cx, l[2] - cz) < 1600) lights.pool(l[0], l[1], l[2], l[3]); }
    }
    for (const f of farms.values()) if (Math.abs(f.zc - cz) < 30000) for (const t of f.T) lights.add(t.x, t.y + t.H + 3, t.z, 900, 1, 0.03, 0.015, BLINK.FLASH);
    for (const k in pools) pools[k].end(); for (const p of treeNear) p.end(); steel.end(); lights.end();
  }

  // ---------------------------------------------------------------- bales that were hit roll away in front of the truck
  const rolling = [], nearSolids = [], _r = new THREE.Matrix4(), _q = new THREE.Matrix4(), _v = new THREE.Vector3();
  ctx.bus.on('impact', e => {
    if (e.id !== 'bale') return; const c = ctx.car;
    for (const s of nearSolids) if (s.item && !s.rolling && s.x === e.x && s.z === e.z) { s.rolling = true; rolling.push({ s, vx: c.vx * 0.9, vz: c.vz * 0.9, a: 0, yaw: Math.atan2(c.vx, c.vz) }); }
  });
  function rollBales(dt) {
    for (let i = rolling.length - 1; i >= 0; i--) {
      const r = rolling[i], it = r.s.item, v = Math.hypot(r.vx, r.vz), k = Math.exp(-dt * 0.9); r.vx *= k; r.vz *= k; r.a += v * dt / 0.76; r.s.x += r.vx * dt; r.s.z += r.vz * dt;
      const e = _r.makeRotationY(r.yaw).multiply(_q.makeRotationX(r.a)).elements; it.m = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]; _v.set(0, 0.71, 0).applyMatrix4(_r); // keep the axle over the contact point
      it.x = r.s.x - _v.x; it.z = r.s.z - _v.z; it.y = groundHeight(r.s.x, r.s.z) + 0.71 - _v.y; if (v < 0.25) rolling.splice(i, 1);
    }
    itemsAt = [1e9, 1e9];
  }

  // ---------------------------------------------------------------- collision
  const out = [], boxes = new WeakMap(), before = ctx.car.collide; let nearAt = [1e9, 1e9];
  function gather() {
    const { x, z } = ctx.car; nearAt = [x, z]; nearSolids.length = 0;
    for (const S of sections.values()) {
      if (S.z0 > z + 80 || S.z0 + MILE < z - 80) continue;
      for (const s of S.solids) if (Math.abs(s.x - x) < 75 && Math.abs(s.z - z) < 75) nearSolids.push(s);
      for (const h of S.herds) if (Math.hypot(h.x - x, h.z - z) < 160) nearSolids.push(...h.cows);
    }
  }
  /** nearest point of a building's footprint, as a tiny hard circle; null if out of reach */
  function boxHit(s, x, z, r) {
    const dx = x - s.x, dz = z - s.z; if (dx * dx + dz * dz > (s.hx + s.hz + r) ** 2) return null;
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), lx = dx * c - dz * n, lz = dx * n + dz * c; let px = Math.max(-s.hx, Math.min(s.hx, lx)), pz = Math.max(-s.hz, Math.min(s.hz, lz));
    let b = boxes.get(s); if (!b) boxes.set(s, b = { type: 'hard', id: s.id, r: 0.02, x: 0, z: 0 }); b.r = 0.02;
    if (px === lx && pz === lz) { // centre is inside: push out through the nearest wall
      const ex = s.hx - Math.abs(lx), ez = s.hz - Math.abs(lz);
      if (ex < ez) { px -= Math.sign(lx || 1) * 0.1; b.r = ex + 0.1; } else { pz -= Math.sign(lz || 1) * 0.1; b.r = ez + 0.1; }
    } else if ((px - lx) ** 2 + (pz - lz) ** 2 > (r + 0.02) ** 2) return null;
    b.x = s.x + px * c + pz * n; b.z = s.z - px * n + pz * c; return b;
  }
  /** Everything the truck can hit near (x,z). The returned array is reused; the objects in it are stable. */
  ctx.car.collide = (x, z, r) => {
    out.length = 0; if (before) for (const p of before(x, z, r)) out.push(p);
    road.collide(x, z, r, out);
    for (const s of nearSolids) {
      if (s.hx !== undefined) { const b = boxHit(s, x, z, r); if (b) out.push(b); continue; }
      const dx = x - s.x, dz = z - s.z, w = r + s.r; if (dx * dx + dz * dz < w * w && !s.rolling) out.push(s);
    }
    return out;
  };

  // ---------------------------------------------------------------- frame
  const movers = [...Object.values(pools), ...treeNear, treeFar, steel, lights];
  function update(dt) {
    const c = ctx.car; stream(); road.update(dt); if (rolling.length) rollBales(dt);
    for (const m of movers) m.place();
    if (staticDirty) { fillCards(); fillItems(); } else if (Math.hypot(c.x - itemsAt[0], c.z - itemsAt[1]) > 22) fillItems();
    if (Math.hypot(c.x - nearAt[0], c.z - nearAt[1]) > 12) gather();
    machinery.update(dt, sections, farms); herds.update(dt, sections); birds.update(dt);
  }
  stream();
  const api = { update, sections, pools, trees, road, birds, prewarm() { debugView(ctx, api); } };
  return api;
}
