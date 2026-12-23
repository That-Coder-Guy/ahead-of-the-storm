// Two tandem wipers: the motor and linkage, the model, and the description of the blades the water simulation sweeps with.
// Both work in the unrolled glass plane (metres), so what the blade covers on screen is what gets wiped.
import * as THREE from 'three';
import { WIPERS, GLASS_SIZE } from '../core/dims.js';
import { createWorldMaterial } from '../core/material.js';
import { WINDSHIELD_GLSL } from './glass-geometry.js';

const CYCLES = { 0.5: 0.72, 1: 0.75, 2: 1.12 };       // sweeps up-and-back per second
const PAUSE = 4.2;                                    // seconds between strokes when intermittent

/** As WIPERS, with the pivot in metres. The blade is no spoke of the pivot: its line passes at `offset`, because it sits askew on the arm. */
export const BLADES = WIPERS.map(w => ({ ...w, pivot: [w.pivot[0] * GLASS_SIZE[0], w.pivot[1] * GLASS_SIZE[1]] }));
/** The point `s` along the blade when it stands at angle t, `ahead` metres in front of the rubber */
export const bladePoint = (b, s, t, ahead = 0) => { const c = Math.cos(t), n = Math.sin(t), o = b.offset + ahead; return [b.pivot[0] + c * s - n * o, b.pivot[1] + n * s + c * o]; };
/** The other way round: which part of the blade passes over a point of the glass, and at what angle → [s, t] */
export const bladeAt = (b, x, y) => { const dx = x - b.pivot[0], dy = y - b.pivot[1], s = Math.sqrt(Math.max(dx * dx + dy * dy - b.offset * b.offset, 1e-6)); return [s, Math.atan2(dy, dx) - Math.atan2(b.offset, s)]; };

/** Model in blade space: x along the blade, y across it in the glass plane with the pivot at y 0 and the rubber at `offset`, z = height above the glass. */
function wiperGeometry(b) {
  const pos = [], nor = [], uv = [], idx = [], o = b.offset;
  /** swept box: stations [x, y, z, halfWidth, halfHeight], part = 1 flexes with the rubber */
  const strip = (st, part) => {
    for (let i = 0; i < st.length - 1; i++) {
      const p = st[i], q = st[i + 1], ring = s => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [s[0], s[1] + a * s[3], s[2] + c * s[4]]), P = ring(p), Q = ring(q);
      for (let k = 0; k < 4; k++) { const l = (k + 1) % 4, n = [[0, 0, -1], [0, 1, 0], [0, 0, 1], [0, -1, 0]][k], o = pos.length / 3; pos.push(...P[k], ...P[l], ...Q[l], ...Q[k]); for (let t = 0; t < 4; t++) { nor.push(...n); uv.push(part, 0); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    }
    for (const [s, d] of [[st[0], -1], [st[st.length - 1], 1]]) { const o = pos.length / 3; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(s[0], s[1] + a * s[3], s[2] + c * s[4]); nor.push(d, 0, 0); uv.push(part, 0); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  };
  const along = (x0, x1, n, f) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x0 + (x1 - x0) * t, ...f(t)]; });
  const L = b.r1 - b.r0, mid = b.r0 + L / 2;
  strip(along(b.r0, b.r1, 24, () => [o, 0.0042, 0.0014, 0.0042]), 1);                             // rubber squeegee
  strip(along(b.r0 + 0.004, b.r1 - 0.004, 24, () => [o, 0.0092, 0.0038, 0.0012]), 1);             // steel backing it rides in
  for (const s of [-1, 1]) strip(along(mid + s * L * 0.42, mid + s * L * 0.14, 10, t => [o, 0.0115 + 0.0060 * Math.sin(t * Math.PI), 0.0036, 0.0016]), 1); // claws
  strip(along(mid - L * 0.28, mid + L * 0.28, 16, t => [o, 0.0165 + 0.0085 * Math.sin(t * Math.PI), 0.0046 + 0.0014 * Math.sin(t * Math.PI), 0.0020]), 0.5); // main bridge
  strip([[mid - 0.016, o, 0.026, 0.0058, 0.0045], [mid + 0.016, o, 0.026, 0.0058, 0.0045]], 0.5);  // clip
  strip(along(0.075, mid - 0.004, 14, t => [o * (0.075 + t * (mid - 0.079)) / mid, 0.018 + 0.016 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.8), 0.0115 - 0.0060 * t, 0.0022]), 0);   // spring arm, straight from the pivot to the clip
  strip([[-0.018, 0, 0.016, 0.0125, 0.009], [0.02, o * 0.02 / mid, 0.016, 0.0125, 0.009], [0.085, o * 0.085 / mid, 0.018, 0.0085, 0.006]], 0); // knuckle over the pivot
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

export function createWipers(ctx) {
  const uFlex = { value: 0 }, uTilt = { value: 0 }, group = new THREE.Group(); group.name = 'wipers';
  const meshes = BLADES.map((b, i) => {
    const uBlade = { value: new THREE.Vector4(...b.pivot, b.park, b.r0) }, uEnd = { value: b.r1 };
    const mat = createWorldMaterial({
      name: 'wiper', cabin: true, side: THREE.DoubleSide, uniforms: { uBlade, uEnd, uFlex, uTilt }, transparent: true, depthWrite: true, fog: false,
      vertexPars: `uniform vec4 uBlade; uniform float uEnd, uFlex, uTilt; varying float vPart; ${WINDSHIELD_GLSL}`,
      vertexLocal: /* glsl */`{
        vPart = uv.x; vec3 q = position; float x = (q.x - uBlade.w)/(uEnd - uBlade.w)*2.0 - 1.0;
        if (uv.x > 0.7) q.y += -uFlex*x*x - uTilt*q.z*0.35;                      /* ends trail, the squeegee leans over */
        float c = cos(uBlade.z), sn = sin(uBlade.z); vec2 g = (uBlade.xy + vec2(c*q.x - sn*q.y, sn*q.x + c*q.y))/vec2(${GLASS_SIZE[0].toFixed(4)}, ${GLASS_SIZE[1].toFixed(4)});
        vec3 T, B, N; windshieldFrame(g, T, B, N); pos = windshieldPos(g) + N*(q.z + 0.0012);
        vec2 n2 = vec2(c*normal.x - sn*normal.y, sn*normal.x + c*normal.y); nrm = T*n2.x + B*n2.y + N*normal.z; }`,
      fragmentPars: 'varying float vPart;',
      surface: /* glsl */`
        float satin = step(vPart, 0.7); s.albedo = mix(vec3(0.018), vec3(0.022), satin); s.roughness = mix(0.75, 0.42, satin); s.specular = 1.0;
        if (dot(s.normal, V) < 0.0) s.normal = -s.normal;
        s.ao = 0.35; /* what faces the driver looks into the dark cab and the wet glass */`,
    });
    const m = new THREE.Mesh(wiperGeometry(b), mat); m.frustumCulled = false; m.renderOrder = 30; m.name = 'wiper' + i; group.add(m); m.userData.blade = uBlade; return m;
  });
  ctx.truck.add(group); ctx.shadows.add(group, { near: false, far: false, cabin: true });

  const st = {
    group, meshes, phase: 0, rate: 0, wait: 0, running: false, angle: 0, prev: 0, dir: 0, flex: 0, prevFlex: 0, moving: false,
    /** advance the motor. wetness 0..1 of the glass: dry rubber chatters */
    step(dt, speed, wetness) {
      const TAU = Math.PI * 2; st.prev = st.angle; st.prevFlex = st.flex;
      if (!st.running && speed > 0) { if (st.wait <= 0 || speed >= 1) { st.running = true; st.phase = 0; ctx.bus.emit('wiper', { phase: 'up', speed }); } else st.wait -= dt; }
      if (st.running) {
        st.rate += ((CYCLES[speed] ?? 0.75) - st.rate) * (1 - Math.exp(-dt * 7));
        const before = st.phase; st.phase += st.rate * dt * TAU;
        if (before < Math.PI && st.phase >= Math.PI) ctx.bus.emit('wiper', { phase: 'down', speed });
        if (st.phase >= TAU) {
          if (speed >= 1) { st.phase -= TAU; ctx.bus.emit('wiper', { phase: 'up', speed }); }
          else { st.phase = 0; st.rate = 0; st.running = false; st.wait = speed > 0 ? PAUSE : 0; ctx.bus.emit('wiper', { phase: 'park', speed }); }
        }
      } else if (speed === 0) st.wait = 0;
      // crank and rocker: quick through the middle, slightly slower going up against the wind
      const s = (1 - Math.cos(st.phase - 0.10 * Math.sin(st.phase))) / 2, w = Math.sin(st.phase);
      st.dir = st.running ? (st.phase < Math.PI ? 1 : -1) : 0;
      const dry = Math.max(0, 1 - wetness * 6), chatter = st.running ? Math.sin(ctx.time * 170) * (0.0006 + 0.0032 * dry) * Math.abs(w) : 0;
      st.angle = s + chatter; st.flex = w * st.rate * 0.006; uFlex.value = st.flex; uTilt.value += ((st.dir || 0.4) - uTilt.value) * (1 - Math.exp(-dt * 30));
      BLADES.forEach((b, i) => { meshes[i].userData.blade.value.z = b.park + b.sweep * st.angle; });
      st.moving = st.running;
    },
    theta: (i, a = st.angle) => BLADES[i].park + BLADES[i].sweep * a,
  };
  st.step(0, 0, 1); st.prev = st.angle;
  return st;
}
