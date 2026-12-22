// Black Angus. Bodies are smooth-blended distance fields meshed at start-up; legs, head and tail move in the shader.
// Cow space: nose toward −Z, feet at y = 0, withers about 1.35 m.
import { groundHeight } from '../core/world.js';
import { surfaceNets, smin, cone, ellipsoid } from './geo.js';
import { Pool, basis } from './pool.js';
import { MAT, propMaterial } from './material.js';

const HIDE = [0.016, 0.0145, 0.0135], HOOF = [0.05, 0.042, 0.035], MUZZLE = [0.03, 0.027, 0.027];

/** pose: 'stand' | 'graze' | 'lie' */
function cowField(pose) {
  const lie = pose === 'lie', dy = lie ? -0.62 : 0; const graze = pose === 'graze';
  const ny = 1.12 + dy, hy = graze ? 0.46 : 1.30 + dy, hz = graze ? -1.42 : -1.32, my = graze ? 0.12 : 1.08 + dy, mz = graze ? -1.62 : -1.64; // neck, head, muzzle
  const ey = hy + (graze ? 0.10 : 0.07), ez = hz + (graze ? 0.12 : 0.05);
  return (x, y, z) => {
    const ax = Math.abs(x);
    // barrel, deep chest, hips, belly
    let d = ellipsoid(x, y, z, 0, 0.95 + dy, 0.05, 0.40, 0.46, 0.90); d = smin(d, ellipsoid(x, y, z, 0, 0.95 + dy, -0.55, 0.32, 0.46, 0.42), 0.22); d = smin(d, ellipsoid(x, y, z, 0, 1.06 + dy, 0.68, 0.30, 0.36, 0.40), 0.2);
    d = smin(d, cone(x, y, z, 0, 1.31 + dy, -0.5, 0, 1.33 + dy, 0.78, 0.09, 0.08), 0.18); // topline: Angus are flat-backed
    d = smin(d, cone(ax, y, z, 0.17, 1.24 + dy, 0.72, 0.19, 1.0 + dy, 0.92, 0.1, 0.12), 0.14); // hooks and pins
    // parts too far away to blend in are left out, which changes nothing: smin(d, e, k) = d where e > d + k
    if ((z + 0.3) * 0.55 < d + 0.2) {
      d = smin(d, cone(x, y, z, 0, ny, -0.62, 0, hy, hz, 0.31, 0.17, 0.66), 0.2); d = smin(d, cone(x, y, z, 0, 0.78 + dy, -0.86, 0, graze ? 0.75 : 0.98 + dy, -1.05, 0.15, 0.10, 0.55), 0.2); // brisket
      d = smin(d, cone(x, y, z, 0, hy, hz, 0, my, mz, 0.14, 0.098, 0.88), 0.07); d = smin(d, cone(x, y, z, 0, hy + 0.06, hz + 0.05, 0, hy - 0.05, hz - 0.12, 0.135, 0.11, 0.9), 0.06);
      d = smin(d, cone(ax, y, z, 0.11, ey, ez, 0.28, ey - 0.03, ez + 0.05, 0.045, 0.028), 0.03); // ears
    }
    if (!lie) { if (y - 1.08 < d + 0.1) for (let i = 0; i < 2; i++) {
      const f = i === 0, lx = f ? 0.17 : 0.18, lz = f ? -0.55 : 0.70, kz = f ? lz - 0.02 : lz + 0.16; const st = (x > 0) === f ? 0.05 : -0.05; // slightly staggered stance
      d = smin(d, cone(ax, y, z, lx, f ? 0.78 : 0.88, lz, lx, 0.47, kz + st, f ? 0.15 : 0.20, 0.07), 0.1); d = smin(d, cone(ax, y, z, lx, 0.47, kz + st, lx, 0.10, (f ? lz : lz + 0.08) + st, 0.065, 0.052), 0.03); d = smin(d, cone(ax, y, z, lx, 0.08, (f ? lz : lz + 0.08) + st, lx, 0.03, (f ? lz : lz + 0.08) - 0.04 + st, 0.06, 0.07), 0.03);
    } } else { d = smin(d, cone(ax, y, z, 0.24, 0.16, -0.6, 0.27, 0.09, -0.95, 0.12, 0.07), 0.08); d = smin(d, cone(ax, y, z, 0.32, 0.2, 0.62, 0.42, 0.10, 0.2, 0.16, 0.07), 0.1); d = Math.max(d, 0.01 - y); }
    if (!lie) d = smin(d, ellipsoid(x, y, z, 0, 0.62, 0.52, 0.13, 0.12, 0.17), 0.1);
    if (1 - z < d + 0.05) { d = smin(d, cone(x, y, z, 0, 1.27 + dy, 1.05, 0, lie ? 0.25 : 0.62, 1.16, 0.035, 0.022), 0.05); d = smin(d, cone(x, y, z, 0, lie ? 0.25 : 0.62, 1.16, 0, lie ? 0.12 : 0.40, 1.15, 0.03, 0.045), 0.02); }
    return d;
  };
}
/** parts: 0 body, 1/2/3/4 legs, 5 head and neck, 6 tail */
function cow(pose, cell) {
  const lie = pose === 'lie', graze = pose === 'graze';
  return surfaceNets(cowField(pose), [-0.6, -0.06, -1.95], [0.6, 1.62, 1.35], cell, (x, y, z) => {
    let part = 0; if (!lie && y < 0.78 && z > -1.05 && z < 1.02 && !(graze && z < -0.95)) part = z < 0.1 ? (x > 0 ? 1 : 2) : (x > 0 ? 3 : 4); if (z < -0.85 && (graze || y > 0.9 || lie)) part = 5; if (z > 1.04) part = 6;
    return { mat: MAT.COAT, col: !lie && y < 0.07 ? HOOF : (z < (graze ? -1.58 : -1.66) ? MUZZLE : HIDE), part };
  }).build();
}

/** aInst: x seed, y wear, z walk phase (rad), w walk amount 0..1 */
const cattleMaterial = () => propMaterial({
  name: 'props:cattle', vertexLocal: /* glsl */`
  { float part = floor(aMat.y + 0.5), sd = aInst.x*6.2832, t = uTime;
    if (part > 0.5 && part < 4.5) { // walking: diagonal pairs swing about the hip
      float ph = aInst.z + ((part < 1.5 || part > 3.5) ? 0.0 : 3.1416); float w = sat((0.86 - pos.y)/0.86)*aInst.w; pos.z += sin(ph)*w*0.27; pos.y += max(cos(ph), 0.0)*w*0.10;
    } else if (part > 4.5 && part < 5.5) { float w = sat((-pos.z - 0.8)/0.8); pos.x += sin(t*0.35 + sd)*0.10*w*w; pos.y += (sin(t*0.9 + sd*2.0)*0.02 + sin(aInst.z*2.0)*0.03*aInst.w)*w; }
    else if (part > 5.5) { float w = sat((1.3 - pos.y)/0.9); pos.x += (sin(t*1.7 + sd) + 0.5*sin(t*4.1 + sd*3.0))*0.16*w*w; }
    pos.y += abs(sin(aInst.z))*0.015*aInst.w;
  }`,
});

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const blendAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const RANGE = 1700, DETAIL = 130; // m

/** Position is a pure function of how close the gust front is, so herds are right after any time jump. */
export async function createHerds(ctx, pause) {
  const mat = cattleMaterial(), pools = [];
  for (const p of ['stand', 'graze', 'lie']) { await pause(); pools.push([new Pool(ctx, cow(p, 0.036), mat, 70, { near: true, far: true, name: 'props:cow' }), new Pool(ctx, cow(p, 0.1), mat, 160, { name: 'props:cow-far' })]); }
  function moveCow(c, s, calm, dt) {
    const k = -3600 + c.lag * 1300, a = ss(k, k + 2000, s) * calm, tail = ss(k + 1700, k + 2300, s) * calm; // walk to the fence, then turn tail to the storm
    const x = c.ax + (c.bx - c.ax) * a, z = c.az + (c.bz - c.az) * a, moved = Math.hypot(x - c.x, z - c.z), speed = dt > 0 && moved < 5 ? moved / dt : 0;
    c.x = x; c.z = z; c.y = groundHeight(x, z); c.walk += (Math.min(speed / 1.1, 1.6) - c.walk) * Math.min(1, dt * 3);
    c.heading = blendAngle(blendAngle(c.yaw, Math.atan2(c.ax - c.bx, c.az - c.bz), ss(0, 0.04, a) * (1 - tail)), c.byaw, tail);
    c.phase = a * Math.hypot(c.bx - c.ax, c.bz - c.az) / (0.30 * c.s); c.now = a > 0.005 ? 0 : c.pose;
  }
  return {
    update(dt, sections) {
      const { x: cx, z: cz } = ctx.car; for (const [a, b] of pools) { a.begin(); b.begin(); }
      for (const S of sections.values()) for (const h of S.herds) {
        if (Math.hypot(h.x - cx, h.z - cz) > RANGE) continue; const s = ctx.storm.frontZ - h.z, calm = 1 - ss(9000, 16000, s);
        for (const c of h.cows) { moveCow(c, s, calm, dt); pools[c.now][Math.hypot(c.x - cx, c.z - cz) < DETAIL ? 0 : 1].add(c.x, c.y - 0.02, c.z, basis(c.heading, c.s), c.seed, 0.4, c.phase, Math.min(1, c.walk)); }
      }
      for (const [a, b] of pools) { a.end(); b.end(); }
    },
  };
}
