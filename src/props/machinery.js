// Things that turn: farm windmills, oil pumpjacks, the wind farm on the horizon.
import { propMaterial } from './material.js';
import { Pool, basis } from './pool.js';
import { LineBatch } from './lines.js';
import * as B from './buildings.js';

const TAU = Math.PI * 2;
/** shortest signed angle from a to b */
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

const MILL_VERT = /* glsl */`
if (aMat.y > 0.5) { // the wheel spins about its axle
  float c = cos(aInst.w), q = sin(aInst.w); vec2 p = pos.xy - vec2(0.0, 0.12);
  pos.xy = vec2(p.x*c - p.y*q, p.x*q + p.y*c) + vec2(0.0, 0.12); nrm.xy = vec2(nrm.x*c - nrm.y*q, nrm.x*q + nrm.y*c);
}`;
const { PJ } = B, f2 = v => v.toFixed(2);
const PUMP_VERT = /* glsl */`{
  // four-bar linkage: crank → pitman → walking beam. (y, z) pairs. th = crank angle, be = beam angle
  float th = aInst.w, part = floor(aMat.y + 0.5); vec2 pc = vec2(${f2(PJ.crank[1])}, ${f2(PJ.crank[2])}), pin = pc + ${f2(PJ.throw)}*vec2(sin(th), cos(th));
  float dz = ${f2(PJ.rTail)} - pin.y, ty = pin.x + sqrt(${f2(PJ.pit ** 2)} - dz*dz), by = ${f2(PJ.beam[1])}, be = asin(clamp((ty - by)/${f2(PJ.rTail)}, -0.6, 0.6));
  if (part == 1.0) { vec2 v = rotYZ(vec2(pos.y - by, pos.z), cos(be), sin(be)); pos.y = v.x + by; pos.z = v.y; nrm.yz = rotYZ(nrm.yz, cos(be), sin(be)); }
  else if (part == 2.0) { vec2 v = pos.yz - pc; pos.yz = pc + vec2(v.x*sin(th) - v.y*cos(th), v.x*cos(th) + v.y*sin(th)); nrm.yz = vec2(nrm.y*sin(th) - nrm.z*cos(th), nrm.y*cos(th) + nrm.z*sin(th)); }
  else if (part == 3.0) { vec2 d = normalize(vec2(ty, ${f2(PJ.rTail)}) - pin); pos.yz = pin + vec2(pos.y*d.x - pos.z*d.y, pos.y*d.y + pos.z*d.x); }
  else if (part == 4.0) pos.y -= 3.75*be;
}`;

export const machineMaterials = () => [
  propMaterial({ name: 'props:windmill', vertexLocal: MILL_VERT }),
  propMaterial({ name: 'props:pumpjack', vertexPars: 'vec2 rotYZ(vec2 v, float c, float s){ return vec2(v.x*c + v.y*s, v.y*c - v.x*s); }', vertexLocal: PUMP_VERT }),
];
export function createMachinery(ctx, [mill, pump]) {
  const mills = new Pool(ctx, B.windmillHead(), mill, 12, { near: true, far: true });
  const pumps = new Pool(ctx, B.pumpjack(), pump, 10, { near: true, far: true });
  const blades = new LineBatch(ctx, 420, 1, 'props:turbines', 0); let time = 0; const air = [0, 0];
  const WHITE = [0.62, 0.63, 0.63], FAR = 40000;

  function turbine(t, dt) {
    const [wx, wz] = ctx.storm.windAt(t.z, air), want = Math.atan2(wx, wz); if (t.yaw === null) t.yaw = want;
    t.yaw += Math.max(-0.03 * dt, Math.min(0.03 * dt, turn(t.yaw, want))); t.ph += dt * t.rpm * TAU / 60; // nacelles slew slowly
    const sx = Math.sin(t.yaw), cz = Math.cos(t.yaw), hy = t.y + t.H, hx = t.x - sx * 4.5, hz = t.z - cz * 4.5; // rotor upwind of the tower
    blades.add(t.x, t.y, t.z, t.x, hy, t.z, 2.2, 1.35, WHITE, 0.5, FAR);
    blades.add(t.x - sx * 4, hy + 0.6, t.z - cz * 4, t.x + sx * 6, hy + 0.6, t.z + cz * 6, 1.9, 1.7, WHITE, 0.5, FAR);
    for (let i = 0; i < 3; i++) { // each blade in two pieces: thick root section, long taper
      const a = t.ph + i * TAU / 3, s = Math.sin(a), k = Math.cos(a), lx = cz * s, lz = -sx * s, m = 14, L = 56;
      blades.add(hx, hy, hz, hx + lx * m, hy + k * m, hz + lz * m, 1.0, 1.45, WHITE, 0.5, FAR);
      blades.add(hx + lx * m, hy + k * m, hz + lz * m, hx + lx * L, hy + k * L, hz + lz * L, 1.45, 0.25, WHITE, 0.5, FAR);
    }
  }
  return {
    update(dt, sections, farms) {
      time += dt; const { x: cx, z: cz } = ctx.car; mills.begin(); pumps.begin(); blades.begin();
      for (const S of sections.values()) {
        for (const m of S.mills) {
          if (Math.hypot(m.x - cx, m.z - cz) > 2500) continue; const [wx, wz] = ctx.storm.windAt(m.z, air), v = Math.hypot(wx, wz);
          const want = Math.atan2(-wx, -wz) + Math.sin(time * 0.31 + m.seed * 9) * 0.12; if (!m.set) { m.set = true; m.yaw = want; }
          m.yaw += turn(m.yaw, want) * Math.min(1, dt * (0.2 + v * 0.05)); m.spin += dt * Math.min(v * 0.62, 9.5) * (0.85 + 0.15 * Math.sin(time * 0.7 + m.seed * 5));
          mills.add(m.x, m.y, m.z, basis(m.yaw, m.s), m.seed, m.wear, 0, m.spin % TAU);
        }
        for (const p of S.pumps) if (Math.hypot(p.x - cx, p.z - cz) < 3500) pumps.add(p.x, p.y, p.z, p.m, p.a, p.wear, 0, (time * 0.82 + p.ph) % TAU);
      }
      for (const f of farms.values()) if (Math.abs(f.zc - cz) < 28000) for (const t of f.T) turbine(t, dt);
      mills.end(); pumps.end(); blades.end();
    },
  };
}
