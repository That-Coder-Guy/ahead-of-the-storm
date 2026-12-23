// The instrument cluster at work: dials and needles, drums, warning lamps, the light bar under the gear letters.
import * as THREE from 'three';
import { CLUSTER, table } from '../core/dims.js';
import { roundBox, lathe, at, clamp, lerp, ss, grid, plate, fillet } from './cockpit-geo.js';
import { createCabinMaterial, INST_LIGHT } from './cockpit-mat.js';
import { glsl3, kit, quad, setPrint } from './cockpit-instrument.js';
import { CLUSTER_FACE, OPENING } from './cockpit-dash.js';
import { FACE, GAUGES, ODO, TRIP, PRNDL, TELL, DIGIT, tellUv, drawFace, drawTelltales, drawDigits } from './cockpit-print.js';
import { PAL } from './cockpit-palette.js';

const DRUMS = ODO.count + TRIP.count, U = CLUSTER.U, DIALS = Object.values(GAUGES), BIG = 0.04, f = x => x.toFixed(5);
const HUB = big => (big ? 0.00925 : 0.00715), ROOT = big => (big ? 0.0023 : 0.0017), TIP = big => (big ? 0.00072 : 0.00058); // radius of the cap over the shaft; half widths of a needle
const FLAT = { l: 4, s: 0, d: 0 }, CAP = { c: [0.020, 0.020, 0.021], r: 0.62, l: 1, s: 0.35, d: 0.1 }, SLOT = { c: [0.003, 0.003, 0.003], r: 0.9, ...FLAT };

/** The bulbs behind the print stand by the two large dials; little of their light gets to the small ones. metres on the face */
const BULBS = /* glsl */`float bulbs(vec2 q){ float d = min(min(length(q - vec2(-0.112, 0.012)), length(q - vec2(-0.040, 0.030))), length(q - vec2(0.040, 0.030))); return (0.62 + 0.55*exp(-d*d/0.0011))*mix(1.0, 0.34, smoothstep(0.064, 0.080, q.x)); }`;

/** The materials, before there is anything to put them on */
export function gaugeMaterials() {
  // print on the plate, with the shadows that needles and caps throw on it. Four samples a pixel: fine ticks stay sharp and hold still while the cab shakes
  const face = createCabinMaterial({ uniforms: { tPrint: { value: null }, uNeedle: { value: DIALS.map(() => new THREE.Vector2(1, 0)) } }, fragmentPars: `uniform sampler2D tPrint; uniform vec2 uNeedle[${DIALS.length}]; const vec4 DIAL[${DIALS.length}] = vec4[](${DIALS.map(q => `vec4(${f(q.x)}, ${f(q.y)}, ${f(q.len)}, ${f(HUB(q.R > BIG))})`).join(', ')}); ${BULBS}`, surface: /* glsl */`
    vec2 gx = dFdx(vUv), gy = dFdy(vUv), hx = gx*0.55, hy = gy*0.55;
    vec3 ink = 0.25*(textureGrad(tPrint, vUv + gx*0.125 + gy*0.375, hx, hy).rgb + textureGrad(tPrint, vUv - gx*0.125 - gy*0.375, hx, hy).rgb + textureGrad(tPrint, vUv + gx*0.375 - gy*0.125, hx, hy).rgb + textureGrad(tPrint, vUv - gx*0.375 + gy*0.125, hx, hy).rgb);
    s.albedo = mix(mix(s.albedo, ${glsl3(PAL.print.c)}, sat(ink.r + ink.b)), ${glsl3(PAL.warning.c)}, ink.g);
    vec2 q = vLocal.xy; float shade = 0.0;
    for (int i = 0; i < ${DIALS.length}; i++) { vec4 D = DIAL[i]; float big = step(0.04, D.z); vec2 d = q - D.xy - vec2(0.0009, -0.0022)*(0.7 + 0.3*big); float t = clamp(dot(d, uNeedle[i]), 0.0, D.z); shade = max(shade, max(0.75*(1.0 - smoothstep(-0.0004, 0.0016, length(d - uNeedle[i]*t) - mix(0.0020, 0.0006, t/D.z))), 0.8*(1.0 - smoothstep(-0.0015, 0.0045, length(d) - D.w)))); }
    s.albedo *= 1.0 - 0.72*shade; s.ao *= 1.0 - 0.5*shade;
    if (uCabinLight > 0.0) s.emissive += (ink.r*${INST_LIGHT} + ink.g*vec3(1.0, 0.24, 0.03)*1.5)*bulbs(q)*instLevel()*uCabinLight*1.12;` });
  // lamps only add light to the plate: nothing shows of them while they are off. aCol = colour, aMat.w = number
  const lampLevel = 'float lampLevel(){ float l = instLevel(); return l*(1.0 + 1.3*smoothstep(0.15, 0.6, l)); }'; // by day a lamp has the sky against it
  const add = m => { m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = m.blendDst = THREE.OneFactor; m.depthWrite = false; return m; };
  const tell = add(createCabinMaterial({ uniforms: { tPrint: { value: null }, uTell: { value: new Float32Array(TELL.length) } }, fragmentPars: `uniform sampler2D tPrint; uniform float uTell[${TELL.length}]; ${lampLevel}`, surface: 'float k = texture2D(tPrint, vUv).r*uTell[int(vMat.w + 0.5)]; if (k < 0.004) discard; gSpec = 0.0;', afterLight: 'col = vCol.rgb*k*lampLevel()*3.0;' }));
  // counters: digits on drums of 17 mm, a little below the plate
  const drums = createCabinMaterial({ uniforms: { tPrint: { value: null }, uOdo: { value: new Float32Array(DRUMS) } }, fragmentPars: `uniform sampler2D tPrint; uniform float uOdo[${DRUMS}];`, surface: /* glsl */`
    int id = int(floor(vUv.x)); float cx = fract(vUv.x), y = (vUv.y - 0.5)*${f(ODO.ch)}, turn = asin(clamp(y/0.0086, -0.9, 0.9)), roll = turn*${f(8.6 / DIGIT)};
    float k = textureGrad(tPrint, vec2(cx, (uOdo[id] + 0.5 + roll)*0.1), vec2(dFdx(vUv.x), dFdx(roll)*0.1)*0.6, vec2(dFdy(vUv.x), dFdy(roll)*0.1)*0.6).r;
    bool tenths = id == ${ODO.count - 1} || id == ${DRUMS - 1}; float lo = tenths ? 1.0 - 0.94*k : k, edge = smoothstep(0.0, 0.05, cx)*smoothstep(1.0, 0.95, cx)*cos(turn*1.6)*(1.0 - 0.65*smoothstep(0.0012, 0.0031, y));
    s.albedo = mix(vec3(0.010), tenths ? vec3(0.60, 0.42, 0.20) : vec3(0.60, 0.60, 0.56), lo)*edge; s.roughness = 0.6; s.emissive = lo*edge*(tenths ? vec3(1.0, 0.50, 0.14) : ${INST_LIGHT}*0.55)*instLevel()*uCabinLight*0.30;` });
  const needle = createCabinMaterial({ surface: `if (vCol.r > 0.2) { s.albedo *= vec3(1.55, 1.45, 0.6); s.emissive += vec3(1.0, 0.36, 0.012)*instLevel()*uCabinLight*mix(0.66, 1.0, step(0.43, vCol.g))*1.35; }` });
  const bar = add(createCabinMaterial({ fragmentPars: lampLevel, surface: 'gSpec = 0.0; vec2 b = abs(vUv - 0.5)*2.0; float core = 1.0 - max(b.x, b.y);', afterLight: 'col = vec3(1.0, 0.10 + 0.22*smoothstep(0.0, 0.8, core), 0.012)*smoothstep(0.0, 0.22, core)*lampLevel()*2.4;' }));
  const lens = add(createCabinMaterial({ surface: 's.albedo = vec3(0.0); s.roughness = 0.20; s.emissive = vec3(0.0); vec2 lq = vLocal.xy*31.0; float smear = texture2D(tNoise, lq*vec2(0.5, 0.9)).r; s.roughness += 0.10*smoothstep(0.3, 0.9, smear); s.albedo = vec3(0.013)*(0.6 + 0.8*smear); gSpec = 0.45;' }));
  return { face, tell, drums, needle, bar, lens, plain: createCabinMaterial() };
}

/** Flat bar with a low ridge along the middle, pointing along +x. The small ones are bottle-shaped, broad only near the shaft. */
const needleShape = (len, big) => { const z0 = 0.0042, r0 = HUB(big) * 0.6; return grid(12, 5, (u, v, i, j) => {
  const t = big ? u : 1 - ss(0.62, 0.10, u), w = lerp(ROOT(big), TIP(big), t) * (u > 0.985 ? 0.5 : 1), x = lerp(r0, len, u); return [x, [-1, -1, -0.12, 0.12, 1, 1][j] * w, z0 + [0, 0.0005, 0.0011, 0.0011, 0.0005, 0][j]];
}); };

export function createGauges(ctx, targets, M) {
  const { renderer, car } = ctx, hang = kit(ctx.truck, targets), add = (build, mat) => hang(build, mat, CLUSTER_FACE), black = { ...PAL.clusterPlate, s: 0.15 }, O = OPENING;
  let metric = ctx.settings.units !== 'mph'; const faceTex = drawFace(renderer, metric);
  add(b => b.add(quad(FACE.w, FACE.h, FACE.x, FACE.y), black), setPrint(M.face, faceTex));
  // lamps and drums: a drum's quad carries its number in uv.x, a lamp's in the material
  const cell = (g, i) => { const uv = g.attributes.uv.array; for (let k = 0; k < uv.length; k += 2) uv[k] = i + clamp(uv[k], 0.005, 0.995); return g; };
  const { uTell } = M.tell.uniforms, { uOdo } = M.drums.uniforms, { uNeedle } = M.face.uniforms;
  const lamps = add(b => TELL.forEach((t, i) => { const [w, h] = t.mm.map(x => x + 1), g = quad(w / 1000, h / 1000), uv = g.attributes.uv.array, p = g.attributes.position.array; for (let k = 0; k < uv.length / 2; k++) [uv[k * 2], uv[k * 2 + 1]] = tellUv(t, p[k * 3] * 1000, p[k * 3 + 1] * 1000); b.add(g, { c: t.c, ...FLAT, s: i }, at(t.at[0] * U, t.at[1] * U, 0.0003)); }), setPrint(M.tell, drawTelltales(renderer))); lamps.renderOrder = 10;
  add(b => { for (const [o, from] of [[ODO, 0], [TRIP, ODO.count]]) for (let i = 0; i < o.count; i++) b.add(cell(quad(o.w, o.ch, o.x + i * o.cw, o.y), from + i), black, at(0, 0, 0.0004)); }, setPrint(M.drums, drawDigits(renderer)));

  // ---- needles and their black caps
  const needles = {};
  for (const [i, k] of Object.keys(GAUGES).entries()) {
    const q = GAUGES[k], big = q.R > BIG, r = HUB(big);
    const mesh = add(b => { b.add(needleShape(q.len, big), big ? PAL.needle : PAL.needleSmall); b.add(lathe([[r * 0.97, 0], [r, 0.0010], [r, 0.0058], [r * 0.985, 0.0066], [r * 0.94, 0.0070], [0, 0.0071]], big ? 40 : 30), CAP); }, M.needle);
    needles[k] = { q, mesh, cast: uNeedle.value[i], v: q.lo, vel: 0, base: CLUSTER_FACE.clone().multiply(new THREE.Matrix4().makeTranslation(q.x, q.y, 0)) };
  }
  const bar = add(b => b.add(quad(0.0029, 0.0048), PAL.warning, at(0, 0, 0.0004)), M.bar); bar.renderOrder = 10;

  // ---- rim of the opening, moulded into the lens: round corners, large at the left, a flat arch over the column, two fine ridges
  const arch = x => O.y0 + 0.165 * ss(-1.36, -0.15, x) * ss(2.16, 1.02, x), rim = d => { // d = metres in from the opening
    const e = d / U, x0 = O.x0 + e, x1 = O.x1 - e, top = x => lerp(O.top0, O.top1, (x - O.x0) / (O.x1 - O.x0)) - e, low = Array.from({ length: 29 }, (_, i) => { const x = lerp(-1.40, 2.20, i / 28); return [x * U, (arch(x) + e) * U]; });
    return fillet([[x0 * U, (O.y0 + e) * U, 0.009 - d], ...low, [x1 * U, (O.y0 + e) * U, 0.008 - d], [x1 * U, top(x1) * U, 0.0115 - d], [x0 * U, top(x0) * U, 0.0245 - d]], { seg: 9, step: 0.03 });
  };
  add(b => {
    const far = 0.005 / U, frame = [[O.x0 - far, O.y0 - far], [O.x1 + far, O.y0 - far], [O.x1 + far, O.top1 + far], [O.x0 - far, O.top0 + far]].map(p => p.map(v => v * U));
    b.add(plate(frame, [rim(0.0004)], { depth: 0.0090, bevel: 0.0016, seg: 3, max: 0.06 }), PAL.recess, at(0, 0, 0.0088)); b.add(plate(rim(0.0010), [rim(0.0027)], { depth: 0.0060, bevel: 0.0008, seg: 3, max: 0.06 }), PAL.recess, at(0, 0, 0.0062));
    for (const o of [ODO, TRIP]) b.add(quad(o.cw * (o.count - 1) + o.w + 0.0012, o.ch + 0.0012, o.x + o.cw * (o.count - 1) / 2, o.y), SLOT, at(0, 0, 0.0002)); // slots of the counters
    for (const [x, y] of [[-0.334, -0.158], [0.336, -0.152], [-1.300, 0.020], [-1.690, -0.300]]) b.add(lathe([[0.0016, 0], [0.0015, 0.0004], [0.0008, 0.0006], [0, 0.0002]], 14), CAP, at(x * U, y * U, 0)); // screws that hold the plate
    b.add(lathe([[0.0040, 0], [0.0036, 0.0006], [0.0018, 0.0008], [0.0017, 0.0230], [0.0030, 0.0250], [0.0033, 0.0350], [0.0050, 0.0385], [0.0055, 0.0410], [0.0050, 0.0436], [0.0030, 0.0452], [0, 0.0457]], 20), CAP, at(-1.79 * U, -0.415 * U, 0)); // sets the trip counter back; long enough to reach out through the lens
  }, M.plain);
  // clear lens over it all: only its reflections are drawn
  const lens = add(b => b.add(grid(24, 10, (u, v) => { const x = lerp(O.x0, O.x1, u), y = lerp(arch(x), lerp(O.top0, O.top1, u), v); return [x * U, y * U, 0.034 - 0.012 * (2 * v - 1) ** 2 - 0.010 * (1 - v) - 0.006 * (2 * u - 1) ** 4]; }), { c: [0, 0, 0], r: 0.09, ...FLAT }), M.lens); lens.renderOrder = 20;

  // ---------------------------------------------------------------- behaviour
  const CRANK = 0.8, warmOil = table([[0, 0], [250, 12], [625, 26], [1100, 44], [1500, 55], [2100, 59], [3200, 57], [4100, 52], [5600, 48]]), temp = { v: 178 }; // seconds the starter turns; psi by rpm once the oil is warm; °F of the coolant
  let first = true, startT = -1e9; ctx.bus.on('start', ({ rolling } = {}) => { startT = rolling ? -1e9 : ctx.time; temp.v = rolling ? 178 : 152; });
  ctx.bus.on('settings', ({ patch }) => { if ('units' in patch) { const m = ctx.settings.units !== 'mph'; if (m !== metric) { metric = m; drawFace(renderer, metric, faceTex); } } });
  const m4 = new THREE.Matrix4(), lamp = Object.fromEntries(TELL.map((t, i) => [t.id, i])), signals = { slosh: 0, stalled: false };
  /** Drums from `from` on show `tenths`/10; a higher drum turns only while the one below rolls over. */
  const roll = (from, count, tenths) => { const od = uOdo.value; let whole = Math.floor(tenths / 10), carry = tenths % 10, turn = Math.max(0, carry - 9); od[from + count - 1] = carry; for (let i = count - 2; i >= 0; i--) { const d = whole % 10; od[from + i] = d + turn; turn = d === 9 ? turn : 0; whole = Math.floor(whole / 10); } };

  function update(dt) {
    if (car.engineOn && signals.stalled) startT = ctx.time - CRANK; signals.stalled = !car.engineOn; // it caught again after a stall: the lamps are tested as at any start
    const mph = Math.abs(car.speed) * 2.23694, since = ctx.time - startT, cranking = since >= 0 && since < CRANK, on = car.engineOn && !cranking, N = needles;
    const rpm = cranking ? 210 : !on ? car.rpm : Math.max(car.rpm, since < 2.4 && mph < 4 ? 680 + 820 * ss(0.8, 1.05, since) * (1 - ss(1.15, 2.3, since)) : 0); // revs up as it fires, as the sound does (audio/rig.js)
    // coolant: up to the thermostat in a few minutes, a little more under load
    const hot = 190 + 9 * clamp(car.engineLoad || 0) + 4 * Math.sin(ctx.time * 0.013); if (on) temp.v += (hot - temp.v) * (1 - Math.exp(-dt / 110));
    const oil = lerp(Math.min(58, warmOil(rpm) + 34), warmOil(rpm), ss(110, 172, temp.v)); // cold oil holds its pressure at idle
    signals.slosh += (0.010 * (car.accel?.[0] || 0) - 0.006 * (car.accel?.[2] || 0) - signals.slosh) * (1 - Math.exp(-dt * 0.9)); // petrol leans in bends and under braking
    // The key stays on when the engine dies: rpm and oil pressure drop, the battery alone holds a little over 12 volts
    const goal = { speed: mph, tach: rpm / 1000, volts: cranking ? 10.2 : !on ? 12.1 : 14.0 - 0.25 * ss(1000, 600, rpm) - 0.35 * ss(3200, 4600, rpm) - (car.lights ? 0.15 : 0), fuel: clamp(0.63 - car.odometer / 930000 + signals.slosh * 0.5, 0, 1), temp: temp.v, oil: on || cranking ? oil : 0 };
    if (first && cranking) { goal.tach = goal.oil = 0; goal.volts = 9; }
    for (const k in needles) {
      const n = needles[k], q = n.q, big = q.R > BIG, span = q.hi - q.lo, w = big ? 9 : 2.6, z = big ? 0.75 : 1.0; // damped spring: the big needles overshoot a touch
      if (first) { n.v = goal[k]; n.vel = 0; } else if (dt > 0) { const h = Math.min(dt, 0.033) / 2; for (let i = 0; i < 2; i++) { n.vel += ((goal[k] - n.v) * w * w - 2 * z * w * n.vel) * h; n.v += n.vel * h; } }
      const jit = k === 'speed' ? 0.0012 * Math.sin(ctx.time * 23) * clamp(mph / 50) + 0.002 * car.bump * Math.sin(ctx.time * 61) : 0, a = q.deg(q.lo + span * clamp((n.v - q.lo) / span + jit, -0.02, 1.03)) * Math.PI / 180;
      n.mesh.matrix.copy(n.base).multiply(m4.makeRotationZ(a)); n.cast.set(Math.cos(a), Math.sin(a));
    }
    const gear = car.gearName === 'R' ? 1 : ctx.state.mode === 'menu' ? 0 : 3; bar.matrix.copy(CLUSTER_FACE).multiply(m4.makeTranslation(PRNDL.x[gear], PRNDL.bar, 0)); // it jumps
    const unit = metric ? 1000 : 1609.344; roll(0, ODO.count, (184320.6 + car.odometer / unit) % 1e6 * 10); roll(ODO.count, TRIP.count, (212.4 + car.odometer / unit) % 1e3 * 10); // it has been around already
    // ---- lamps. Bulbs take a moment to glow and to die. At the start all that watch over something light up; the airbag's flashes seven times.
    // The belt lamp stays dark after that: the driver has buckled up
    const t = uTell.value, blink = ctx.audio ? ctx.audio.blink : car.signal && Math.sin(ctx.time * Math.PI * 2 * 1.45) > 0; let any = 0;
    const bulb = (id, to, k = 18) => { const i = lamp[id]; t[i] += ((to ? 1 : 0) - t[i]) * (1 - Math.exp(-Math.max(dt, 1e-4) * k)); if (t[i] < 0.004) t[i] = 0; any = Math.max(any, t[i]); }, until = s => since >= 0 && since < s, dead = !car.engineOn;
    bulb('left', car.signal === -1 && blink, 26); bulb('right', car.signal === 1 && blink, 26); bulb('high', car.lights === 2); bulb('drl', car.drl ?? (on && !car.lights && !(car.handbrake > 0.1)));
    bulb('brake', until(2.0) || car.handbrake > 0.1); bulb('engine', until(2.6) || dead); bulb('battery', until(1.3) || dead); bulb('gages', until(2.0) || dead || N.temp.v > 245); bulb('antilock', until(3.4)); bulb('airbag', until(7) && since % 1 < 0.5); bulb('belt', until(1.0));
    lamps.visible = any > 0; first = false;
  }
  return { update, resync: () => { first = true; } };
}
