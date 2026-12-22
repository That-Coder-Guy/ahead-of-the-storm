// Black Angus. Bodies are meshed at start-up (cow-mesh.js); legs, head and tail move in the shader.
import { groundHeight } from '../core/world.js';
import { Pool, basis, geometryOf } from './pool.js';
import { propMaterial } from './material.js';

/** aInst: x seed, y wear, z walk phase (rad), w walk amount 0..1 */
export const cattleMaterial = () => propMaterial({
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

/** meshes: from cow-mesh.js. Position is a pure function of how close the gust front is, so herds are right after any time jump. */
export function createHerds(ctx, mat, meshes) {
  const pools = meshes.map(([near, far]) => [new Pool(ctx, geometryOf(near), mat, 70, { near: true, far: true, name: 'props:cow' }), new Pool(ctx, geometryOf(far), mat, 160, { name: 'props:cow-far' })]);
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
