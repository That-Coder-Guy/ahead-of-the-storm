// The instrument cluster at work: dials and needles, drums, warning lamps, the light bar under the gear letters.
import * as THREE from 'three';
import { CLUSTER } from '../core/dims.js';
import { roundBox, lathe, at, clamp, lerp, grid } from './cockpit-geo.js';
import { createCabinMaterial, INST_LIGHT } from './cockpit-mat.js';
import { glsl3, kit, printMaterial, quad, setPrint } from './cockpit-instrument.js';
import { CLUSTER_FACE, OPENING } from './cockpit-dash.js';
import { FACE, GAUGES, ODO, TRIP, PRNDL, TELL, drawFace, drawTelltales, drawDigits } from './cockpit-print.js';
import { PAL } from './cockpit-palette.js';

const DRUMS = ODO.count + TRIP.count, U = CLUSTER.U;

/** The materials, before there is anything to put them on */
export function gaugeMaterials() {
  const tell = createCabinMaterial({ uniforms: { tPrint: { value: null }, uTell: { value: new Float32Array(TELL.length) } }, fragmentPars: `uniform sampler2D tPrint; uniform float uTell[${TELL.length}];`, surface: /* glsl */`
    int id = int(floor(vUv.x)); float k = texture2D(tPrint, vec2(vUv.x/${TELL.length}.0, vUv.y)).r; vec3 tc = ${TELL.map((t, i) => (i < TELL.length - 1 ? `id == ${i} ? ${glsl3(t.c)} : ` : glsl3(t.c))).join('')};
    s.emissive += tc*k*uTell[id]*instLevel()*3.2;` });
  const drums = createCabinMaterial({ uniforms: { tPrint: { value: null }, uOdo: { value: new Float32Array(DRUMS) } }, fragmentPars: `uniform sampler2D tPrint; uniform float uOdo[${DRUMS}];`, surface: /* glsl */`
    int id = int(floor(vUv.x)); float cx = fract(vUv.x), cyl = (vUv.y - 0.5)*1.12; float k = textureGrad(tPrint, vec2(cx, (uOdo[id] + 0.5 + cyl)*0.1), vec2(dFdx(vUv.x), dFdx(vUv.y)*0.1), vec2(dFdy(vUv.x), dFdy(vUv.y)*0.1)).r;
    bool tenths = id == ${ODO.count - 1} || id == ${DRUMS - 1}; float lo = tenths ? 1.0 - k : k; float edge = smoothstep(0.0, 0.05, cx)*smoothstep(1.0, 0.95, cx)*(1.0 - 1.6*cyl*cyl*cyl*cyl*8.0);
    s.albedo = mix(vec3(0.012), tenths ? vec3(0.62, 0.52, 0.33) : vec3(0.60, 0.60, 0.56), lo)*edge; s.roughness = 0.6; s.emissive += lo*edge*(tenths ? vec3(1.0, 0.42, 0.08) : ${INST_LIGHT})*instLevel()*uCabinLight*0.45;` });
  const needle = createCabinMaterial({ surface: 's.emissive += step(0.2, vCol.r)*vec3(1.0, 0.36, 0.03)*instLevel()*uCabinLight*1.5;' }), bar = createCabinMaterial({ surface: 's.emissive += vec3(1.0, 0.13, 0.02)*instLevel()*1.8;' });
  const lens = createCabinMaterial({ surface: 's.albedo = vec3(0.0); s.roughness = 0.20; s.emissive = vec3(0.0); vec2 lq = vLocal.xy*31.0; float smear = texture2D(tNoise, lq*vec2(0.5, 0.9)).r; s.roughness += 0.10*smoothstep(0.3, 0.9, smear); s.albedo = vec3(0.005)*(0.6 + 0.8*smear); gSpec = 0.20*(0.35 + 0.65*smoothstep(-0.02, 0.075, vLocal.y));' });
  lens.transparent = true; // the lens leans so that the brow keeps most of the windshield out of it: a soft sheen at the top, never a bar over the numerals
  lens.blending = THREE.CustomBlending; lens.blendSrc = THREE.OneFactor; lens.blendDst = THREE.OneFactor; lens.depthWrite = false;
  return { face: printMaterial(), tell, drums, needle, bar, lens, plain: createCabinMaterial() };
}

export function createGauges(ctx, targets, M) {
  const { renderer, car } = ctx, hang = kit(ctx.truck, targets), add = (build, mat) => hang(build, mat, CLUSTER_FACE), plate = PAL.clusterPlate;
  let metric = ctx.settings.units !== 'mph'; const faceTex = drawFace(renderer, metric);
  add(b => b.add(quad(FACE.w, FACE.h, FACE.x, FACE.y), plate), setPrint(M.face, faceTex));
  // lamps and drums: quads carry the number of their cell in uv.x
  const cell = (g, i) => { const uv = g.attributes.uv.array; for (let k = 0; k < uv.length; k += 2) uv[k] = i + clamp(uv[k], 0.005, 0.995); return g; };
  const { uTell } = M.tell.uniforms, { uOdo } = M.drums.uniforms;
  add(b => TELL.forEach((t, i) => b.add(cell(quad(t.mm / 1000, t.mm / 1000, t.at[0] * U, t.at[1] * U), i), plate, at(0, 0, 0.0002))), setPrint(M.tell, drawTelltales(renderer)));
  add(b => { for (const [o, from] of [[ODO, 0], [TRIP, ODO.count]]) for (let i = 0; i < o.count; i++) b.add(cell(quad(o.cw * 0.96, o.ch, o.x + i * o.cw, o.y), from + i), plate, at(0, 0, 0.0003)); }, setPrint(M.drums, drawDigits(renderer)));

  // ---- needles: flat tapered bars without a tail, over black hubs
  const needles = {};
  for (const k in GAUGES) {
    const q = GAUGES[k], big = q.R > 0.04, w0 = big ? 0.0020 : 0.0014, w1 = big ? 0.00065 : 0.0005, r = big ? 0.00925 : 0.00715;
    const mesh = add(b => {
      b.add(roundBox(q.len, w0 * 2, 0.0010, 0.0004, { n: [8, 1, 1], seg: 2, deform: p => { const t = p[0] / q.len + 0.5; return [p[0] + q.len / 2, p[1] * lerp(1, w1 / w0, t), p[2]]; } }), big ? PAL.needle : PAL.needleSmall, at(0, 0, 0.0045));
      b.add(lathe([[r * 0.96, 0], [r, 0.0050], [r * 0.95, 0.0066], [r * 0.8, 0.0072], [0, 0.0074]], 28), PAL.charcoal);
    }, M.needle);
    needles[k] = { q, mesh, v: q.lo, vel: 0, base: CLUSTER_FACE.clone().multiply(new THREE.Matrix4().makeTranslation(q.x, q.y, 0)) };
  }
  const bar = add(b => b.add(quad(0.0029, 0.0048), PAL.warning, at(0, 0, 0.0004)), M.bar);
  add(b => b.add(lathe([[0.0035, 0], [0.0035, 0.008], [0.0055, 0.009], [0.0055, 0.016], [0.0045, 0.0175], [0, 0.0178]], 20), PAL.charcoal, at(-1.79 * U, -0.415 * U, 0)), M.plain); // stem that sets the trip counter back
  // clear lens over it all: only its reflections are drawn
  const O = OPENING, lens = add(b => b.add(grid(24, 10, (u, v) => { const x = lerp(O.x0, O.x1, u), y = lerp(O.y0 + 0.2, lerp(O.top0, O.top1, u), v); return [x * U * 0.985, y * U * 0.985, 0.036 - 0.010 * (2 * v - 1) ** 2 - 0.014 * (1 - v)]; }), { c: [0, 0, 0], r: 0.09, l: 4, s: 0, d: 0 }), M.lens); lens.renderOrder = 20;

  // ---------------------------------------------------------------- behaviour
  let first = true, startT = 0; ctx.bus.on('start', () => { startT = ctx.time; });
  ctx.bus.on('settings', ({ patch }) => { if ('units' in patch) { const m = ctx.settings.units !== 'mph'; if (m !== metric) { metric = m; drawFace(renderer, metric, faceTex); } } });
  const m4 = new THREE.Matrix4(), lamp = Object.fromEntries(TELL.map((t, i) => [t.id, i]));
  /** Drums from `from` on show `tenths`/10; a higher drum turns only while the one below rolls over. */
  const roll = (from, count, tenths) => { const od = uOdo.value; let whole = Math.floor(tenths / 10), carry = tenths % 10, turn = Math.max(0, carry - 9); od[from + count - 1] = carry; for (let i = count - 2; i >= 0; i--) { const d = whole % 10; od[from + i] = d + turn; turn = d === 9 ? turn : 0; whole = Math.floor(whole / 10); } };

  function update(dt) {
    const mph = Math.abs(car.speed) * 2.23694, on = car.engineOn, N = needles;
    // key off: speed, rpm and volts fall, the other three stay where they were
    const goal = { speed: mph, tach: on ? car.rpm / 1000 : 0, volts: on ? 14.0 - 0.3 * clamp((900 - car.rpm) / 300) - (car.lights ? 0.2 : 0) : 8.8, fuel: on || first ? 0.63 - Math.min(0.5, car.odometer / 480000) + 0.004 * Math.sin(ctx.time * 0.7) : N.fuel.v, temp: on || first ? 192 + 5 * Math.sin(ctx.time * 0.013) : N.temp.v, oil: on ? 26 + 31 * clamp((car.rpm - 600) / 1100) : first ? 40 : N.oil.v };
    for (const k in needles) {
      const n = needles[k], q = n.q, big = q.R > 0.04, span = q.hi - q.lo, w = big ? 9 : 2.6, z = big ? 0.75 : 1.0; // damped spring: the big needles overshoot a touch
      if (first) { n.v = goal[k]; n.vel = 0; } else if (dt > 0) { const h = Math.min(dt, 0.033) / 2; for (let i = 0; i < 2; i++) { n.vel += ((goal[k] - n.v) * w * w - 2 * z * w * n.vel) * h; n.v += n.vel * h; } }
      const jit = k === 'speed' ? 0.0012 * Math.sin(ctx.time * 23) * clamp(mph / 50) + 0.002 * car.bump * Math.sin(ctx.time * 61) : 0;
      n.mesh.matrix.copy(n.base).multiply(m4.makeRotationZ(q.deg(q.lo + span * clamp((n.v - q.lo) / span + jit, -0.02, 1.03)) * Math.PI / 180));
    }
    const gear = car.gearName === 'R' ? 1 : ctx.state.mode === 'menu' ? 0 : 3; bar.matrix.copy(CLUSTER_FACE).multiply(m4.makeTranslation(PRNDL.x[gear], PRNDL.bar, 0)); // it jumps
    const unit = metric ? 1000 : 1609.344; roll(0, ODO.count, (184320.6 + car.odometer / unit) % 1e6 * 10); roll(ODO.count, TRIP.count, (212.4 + car.odometer / unit) % 1e3 * 10); // it has been around already
    const t = uTell.value, blink = car.signal && Math.sin(ctx.time * Math.PI * 2 * 1.45) > 0 ? 1 : 0, bulb = (id, to, k = 18) => { const i = lamp[id]; t[i] += (to - t[i]) * (1 - Math.exp(-Math.max(dt, 1e-4) * k)); }; const test = ctx.time - startT < 2.6 && startT > 0 ? 1 : 0;
    bulb('left', car.signal === -1 ? blink : 0, 26); bulb('right', car.signal === 1 ? blink : 0, 26); bulb('high', car.lights === 2 ? 1 : 0); bulb('brake', test || car.handbrake > 0.1 ? 1 : 0); for (const id of ['engine', 'battery', 'gages']) bulb(id, test || !on ? 1 : 0); for (const id of ['belt', 'antilock', 'airbag']) bulb(id, test); bulb('drl', on && !car.lights ? 1 : 0);
    first = false;
  }
  return { update, resync: () => { first = true; } };
}
