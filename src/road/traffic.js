// The rare other driver: spawning, lane keeping, lamps, glow sprites, collision circles and the 'pass' event.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { ROAD, groundHeight, hash, roadX, roadYaw } from '../core/world.js';
import { TRAFFIC_SLOTS } from './shared.glsl.js';
import { breathe } from './textures.js';
import { PAL } from '../car/cockpit-palette.js';
import { PAINTS, TYPES } from './vehicles.js';
import { GLINT_FRAG, GLINT_VERT, VEHICLE_AMBIENT, VEHICLE_FRAG, VEHICLE_LOCAL, VEHICLE_SURFACE, VEHICLE_VERT } from './vehicle-shader.js';

const POOL = 3, SPRITES = 64, LANE = ROAD.laneWidth / 2;
const AHEAD = 4600, GONE = 3500;               // spawn distance, and how far behind a vehicle is forgotten
const RED = [1, 0.03, 0.012], AMBER = [1, 0.42, 0.05], HALOGEN = [1, 0.82, 0.58], LED = [0.95, 0.97, 1], OWN = PAL.paint.c;
const put = (a, i, x, y, z, w) => { a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = w; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Uniforms other road materials use to see nearby vehicles. Created first, filled by createTraffic. */
export function trafficUniforms() {
  const slots = () => new Float32Array(TRAFFIC_SLOTS * 4);
  return { uTPos: { value: slots() }, uTDir: { value: slots() }, uTCol: { value: slots() } };
}

const dynamic = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };

async function createMeshes(ctx) {
  const meshes = {};
  for (const [name, T] of Object.entries(TYPES)) {
    await breathe();
    const g = T.build().geometry(); g.setAttribute('iPaint', dynamic(POOL)); g.setAttribute('iState', dynamic(POOL));
    const look = {}; for (const k in T.look) look[k] = { value: T.look[k] };
    const mat = createWorldMaterial({ name: 'traffic', uniforms: look, vertexPars: VEHICLE_VERT, vertexLocal: VEHICLE_LOCAL, fragmentPars: VEHICLE_FRAG, ambient: VEHICLE_AMBIENT, surface: VEHICLE_SURFACE });
    const m = new THREE.InstancedMesh(g, mat, POOL); m.name = 'traffic:' + name; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.scene.add(m); ctx.shadows.add(m); meshes[name] = m;
  }
  return meshes;
}

function createGlints(ctx) {
  const quad = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position);
  const pos = dynamic(SPRITES), dir = dynamic(SPRITES), col = dynamic(SPRITES); g.setAttribute('iPos', pos); g.setAttribute('iDir', dir); g.setAttribute('iCol', col); g.instanceCount = 0;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'lamp-glints', uniforms: { ...U }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    vertexShader: SKY_LIB + GLINT_VERT, fragmentShader: GLINT_FRAG,
  }));
  mesh.name = 'lamp-glints'; mesh.frustumCulled = false; mesh.renderOrder = 20; ctx.scene.add(mesh);
  const P = pos.array, D = dir.array, C = col.array; let n = 0;
  return {
    mesh, begin() { n = 0; },
    /** p: render position, f: facing [x,z], sharp: 1 headlamp beam, 0 lens lamp */
    add(p, f, c, I, sharp, radius) {
      for (let halo = 0; halo <= sharp && n < SPRITES && I > 0; halo++, n++) { put(P, n * 4, p.x, p.y, p.z, radius); put(D, n * 4, f[0], sharp, f[1], halo); put(C, n * 4, c[0] * I, c[1] * I, c[2] * I, 0); }
    },
    end() { g.instanceCount = n; mesh.visible = n > 0; if (n) pos.needsUpdate = dir.needsUpdate = col.needsUpdate = true; },
  };
}

export async function createTraffic(ctx, uniforms) {
  const meshes = await createMeshes(ctx), glints = createGlints(ctx), car = ctx.car;
  /** ctx.traffic: live list, world coordinates. yaw like the truck's; dir −1 westbound, +1 eastbound */
  const list = ctx.traffic = [];
  const extra = { items: [] };                 // road signs that can be hit, supplied by index.js
  let serial = 0, timer = 0, started = false;
  const facing = () => (Math.cos(car.yaw) >= 0 ? -1 : 1);
  const wantLights = () => { const s = ctx.storm; return U.uSunDir.value.y < 0.09 || s.rain > 0.04 || (s.s > -2500 && s.s < 16000) ? 1 : 0; };

  function spawn(type, { gap = AHEAD, dir, speed, z, paint } = {}) {
    const n = serial++; dir ??= -facing();
    if (!type) { let r = hash(n, 11); type = Object.keys(TYPES).find(k => (r -= TYPES[k].weight) < 0) || 'sedan'; }
    if (list.filter(v => v.type === type).length >= POOL) return null;
    const T = TYPES[type], v = {
      id: 'vehicle:' + n, type, dir, x: 0, y: 0, z: z ?? car.z + facing() * gap, yaw: 0, pitch: 0, speed: speed ?? T.cruise * (0.93 + 0.14 * hash(n, 12)),
      length: T.length, width: T.width, height: T.height, lights: wantLights(), brake: 0,
      cruise: 0, u: -dir * LANE, side: 0, rolled: 0, age: 0, crashed: false, blink: 0, warned: false, passed: 0,
      paint: PAINTS[paint ?? Math.floor(hash(n, 13) * PAINTS.length)], seed: hash(n, 14), phase: hash(n, 15) * 100, circles: [],
    };
    v.cruise = v.speed; const k = Math.max(2, Math.round(T.length / T.width));
    for (let i = 0; i < k; i++) v.circles.push({ x: 0, z: 0, r: T.width / 2, type: 'hard', id: v.id, along: ((i + 0.5) / k - 0.5) * T.length });
    pose(v); list.push(v); return v;
  }

  /** Put a vehicle on the road surface at its z, resting on its first and last axles. */
  function pose(v) {
    const a = TYPES[v.type].axles, front = a[0], rear = a[a.length - 1], u = v.u + v.side;
    v.x = roadX(v.z) + u; v.yaw = roadYaw(v.z) + (v.dir > 0 ? Math.PI : 0);
    const zf = v.z - v.dir * front, zr = v.z - v.dir * rear, yf = groundHeight(roadX(zf) + u, zf), yr = groundHeight(roadX(zr) + u, zr); // model +z points backwards
    v.pitch = Math.atan2(yf - yr, rear - front); v.y = yf + Math.sin(v.pitch) * front + 0.02;
    const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw); for (const c of v.circles) { c.x = v.x + sn * c.along; c.z = v.z + cs * c.along; }
  }

  function drive(v, dt) {
    v.age += dt;
    let want = v.cruise * (1 - 0.34 * ctx.storm.rainAt(v.x, v.z)), hard = 3, dodge = false; if (v.crashed) { want = 0; hard = 7; }
    // ---- the player: follow, or react to somebody coming the wrong way
    const ahead = (car.z - v.z) * v.dir, lateral = car.x - roadX(car.z) - v.u, same = Math.cos(car.yaw) * -v.dir > 0;
    if (ahead > 0 && Math.abs(lateral) < 1.9) {
      const gap = ahead - v.length / 2 - 2.7;
      if (same || Math.abs(car.speed) < 2) {
        const vc = same ? car.speed : 0, need = 4 + v.speed * 1.6 + Math.max(0, v.speed * (v.speed - vc) / 6);
        if (gap < need) { want = Math.min(want, Math.max(0, vc + (gap - 6) * 0.35)); hard = gap < need * 0.4 ? 8 : 4; }
      } else if (gap < 330) {
        dodge = true; want = Math.min(want, 13); hard = 6;
        if (!v.warned && gap < 230) { v.warned = true; ctx.bus.emit('traffic:horn', { id: v.id, type: v.type, x: v.x, z: v.z, distance: ahead }); }
      }
    }
    for (const o of list) if (o !== v && o.dir === v.dir) { const g = (o.z - v.z) * v.dir - (o.length + v.length) / 2; if (g > 0 && g < 15 + v.speed * 1.8) want = Math.min(want, Math.max(0, o.speed + (g - 18) * 0.2)); }
    v.blink = dodge ? v.blink + dt : 0;
    const dv = clamp(want - v.speed, -hard * dt, 1.1 * dt); v.speed = Math.max(0, v.speed + dv);
    v.brake += ((dv < -1.4 * dt || (v.crashed && v.speed < 0.1) ? 1 : 0) - v.brake) * Math.min(1, dt * 12);
    // ---- a hand on the wheel is never quite still, less so in a crosswind
    const sway = 0.07 * Math.sin(v.age * 0.31 + v.phase) + 0.05 * Math.sin(v.age * 0.83 + v.phase * 2) + 0.05 * ctx.storm.gust * Math.sin(v.age * 2.1 + v.phase);
    v.side += ((dodge ? -v.dir * 2.3 : sway) - v.side) * Math.min(1, dt * (dodge ? 0.9 : 1.5));
    v.z += v.dir * v.speed * dt; v.rolled += v.speed * dt; v.lights += (wantLights() - v.lights) * Math.min(1, dt * 6); pose(v);
    // ---- one event as it goes by
    const now = Math.sign(v.z - car.z);
    if (v.passed && now && now !== v.passed) {
      const dx = v.x - car.x, dz = v.z - car.z, speed = Math.abs(v.dir * v.speed + Math.cos(car.yaw) * car.speed);
      if (speed > 4) ctx.bus.emit('pass', { type: v.type, side: dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw) < 0 ? -1 : 1, size: { semi: 1, pickup: 0.6 }[v.type] ?? 0.5, speed, distance: Math.abs(dx), oncoming: !same, id: v.id });
    }
    if (now) v.passed = now;
  }
  ctx.bus.on('impact', e => { const v = list.find(o => o.id === e.id); if (v) v.crashed = true; });
  ctx.bus.on('start', () => { list.length = 0; started = false; });

  // Collision. Another module may install its own car.collide before or after us, and may or may not call the previous one:
  // we keep ours on top, call theirs, and answer "nothing new" if theirs calls us back.
  let others = null, inside = false;
  function collide(x, z, r) {
    if (inside) return [];
    inside = true; let hits; try { hits = (others && others(x, z, r)) || []; } finally { inside = false; }
    let own = null;
    for (const v of list) if (Math.abs(v.z - z) < 16) for (const c of v.circles) if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + r) ** 2) (own ||= []).push(c);
    for (const p of extra.items) if (!p.hit && Math.abs(p.z - z) < 3 && (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r) ** 2) (own ||= []).push(p);
    return own ? [...hits, ...own] : hits;
  }

  const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), at = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), count = {};
  /** Is the camera outside within a metre of this vehicle, or in it? It would show its hollow inside all over the screen */
  function atLens(v) {
    const c = ctx.camera.position, dx = c.x + ctx.origin.x - v.x, dz = c.z + ctx.origin.z - v.z, s = Math.sin(v.yaw), k = Math.cos(v.yaw);
    return Math.abs(dx * s + dz * k) < v.length / 2 + 1 && Math.abs(dx * k - dz * s) < v.width / 2 + 1 && c.y < v.y + v.height + 1;
  }
  /** Write instances, glints and the road shader's view of the nearest vehicles. */
  function present() {
    const o = ctx.origin, outside = ctx.view.outside; for (const k in meshes) count[k] = 0; glints.begin();
    for (const v of list) {
      if (v.unseen = outside && atLens(v)) continue;
      const m = meshes[v.type], T = TYPES[v.type], i = count[v.type]++, a = m.geometry.attributes;
      E.set(v.pitch, v.yaw, 0); M.compose(at.set(v.x - o.x, v.y, v.z - o.z), Q.setFromEuler(E), ONE); m.setMatrixAt(i, M);
      const fade = clamp(v.age / 4, 0, 1), flash = v.blink % 0.5 > 0.25 ? 5 : 1, stop = Math.max(v.brake, v.crashed && v.age % 0.8 < 0.4 ? 1 : 0);
      a.iPaint.setXYZW(i, v.paint[0], v.paint[1], v.paint[2], v.seed); a.iState.setXYZW(i, v.lights * flash, stop, v.rolled % 1000, v.speed);
      const f = [-Math.sin(v.yaw), -Math.cos(v.yaw)], b = [-f[0], -f[1]], lamp = (p, s) => at.set(p[0] * s, p[1], p[2]).applyMatrix4(M);
      for (const s of [-1, 1]) {
        glints.add(lamp(T.head, s), f, v.seed < 0.45 ? HALOGEN : LED, (0.022 + 0.055 * v.lights) * 85 * flash * fade, 1, 0.085); // daytime running lamps, or low beam as seen from the other lane
        glints.add(lamp(T.tail, s), b, RED, (v.lights * 0.16 + stop * 1.1) * fade, 0, 0.09);
      }
      if (T.markers && v.lights > 0.05) for (const p of T.markers) glints.add(lamp(p, 1), p[3] ? b : f, p[3] ? RED : AMBER, 0.05 * v.lights * fade, 0, 0.04);
    }
    glints.end();
    for (const k in meshes) { const m = meshes[k]; m.count = count[k]; m.visible = count[k] > 0; if (m.visible) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iPaint.needsUpdate = true; m.geometry.attributes.iState.needsUpdate = true; } }
    const near = list.length > TRAFFIC_SLOTS ? list.slice().sort((a, b) => Math.abs(a.z - car.z) - Math.abs(b.z - car.z)) : list;
    const pos = uniforms.uTPos.value, dir = uniforms.uTDir.value, col = uniforms.uTCol.value; let i = 0; dir.fill(0);
    if (outside) { // our own truck: its tail lamps on the road and its image in a wet one
      const p = ctx.truck.position, s = Math.sin(car.yaw), c = Math.cos(car.yaw); put(pos, 0, p.x + s * 0.33, car.y, p.z + c * 0.33, -1); put(dir, 0, -s, -c, 2.78, 0.93); put(col, 0, OWN[0], OWN[1], OWN[2], 1.5); i = 4;
    }
    for (const v of near) { // the shaders stop at the first unused slot
      if (v.unseen || Math.abs(v.z - car.z) > 700) continue; if (i === TRAFFIC_SLOTS * 4) break;
      put(pos, i, v.x - o.x, v.y, v.z - o.z, v.lights); put(dir, i, -Math.sin(v.yaw), -Math.cos(v.yaw), v.length / 2, v.width / 2);
      const c = v.type === 'semi' ? PAINTS[0] : v.paint; put(col, i, c[0], c[1], c[2], v.height); i += 4;
    }
  }

  return {
    list, spawn, extra, meshes, glints,
    update(dt) {
      if (car.collide !== collide) { others = car.collide; car.collide = collide; }
      if (dt > 0 && ctx.state.mode === 'drive') {
        if (!started) { started = true; timer = 55; if (!list.length) spawn(null, { gap: 2700 }); }
        if ((timer -= dt) <= 0) { // one every minute and a half or so; one in six is somebody slower going our way
          const r = hash(serial, 21); timer = 45 + 110 * hash(serial, 22);
          if (r < 0.16 && car.speed > 25) spawn(null, { gap: 1500, dir: facing(), speed: 20 + 4 * hash(serial, 23) }); else spawn();
        }
      }
      if (dt > 0) for (let i = list.length - 1; i >= 0; i--) { const v = list[i]; drive(v, dt); const ahead = (v.z - car.z) * facing(); if (ahead < -GONE || ahead > AHEAD * 1.5) list.splice(i, 1); }
      present();
    },
  };
}
