// Working instruments: cluster face, needles, odometer, telltales, shift pointer, radio with clock and thermometer, heater panel.
import * as THREE from 'three';
import { Builder, plate, roundRect, roundBox, lathe, at, clamp, ss, grid } from './cockpit-geo.js';
import { createCabinMaterial } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';
import { BEZEL, CLUSTER, CLUSTER_FACE, RADIO, HVAC } from './cockpit-dash.js';
import { FACE, GAUGES, ODO, PRNDL, TELL, drawFace, drawTelltales, drawDigits, drawRadio, drawHvac, createDisplay } from './cockpit-print.js';

const INK = /* glsl */`
  vec3 ink = texture2D(tPrint, vUv).rgb;
  s.albedo = mix(mix(mix(s.albedo, vec3(0.36, 0.37, 0.38), ink.b), vec3(0.75, 0.095, 0.018), ink.g), vec3(1.15, 1.15, 1.10)*mix(2.2, 1.0, uCabinLight), ink.r);
  s.emissive += (ink.r*uInkGlow + ink.g*vec3(1.0, 0.20, 0.04)*0.8)*instLevel()*uCabinLight;`;
const GREEN = new THREE.Vector3(0.40, 1.0, 0.52);

const BULBS = ['0.10,1.0,0.22', '0.10,1.0,0.22', '0.08,0.22,1.0', '0.15,1.0,0.30', '1.0,0.42,0.03', '1.0,0.07,0.02', '1.0,0.07,0.02', '1.0,0.07,0.02', '1.0,0.07,0.02'];

/** The materials, before there is anything to put them on */
export function gaugeMaterials() {
  const print = () => createCabinMaterial({ uniforms: { tPrint: { value: null }, uInkGlow: { value: GREEN } }, fragmentPars: 'uniform sampler2D tPrint; uniform vec3 uInkGlow;', surface: INK });
  const tellMat = createCabinMaterial({ uniforms: { tPrint: { value: null }, uTell: { value: new Float32Array(TELL.length) } }, fragmentPars: `uniform sampler2D tPrint; uniform float uTell[${TELL.length}];`, surface: /* glsl */`
    int id = int(floor(vUv.x)); float k = texture2D(tPrint, vec2(vUv.x/${TELL.length}.0, vUv.y)).r; vec3 tc = ${BULBS.map((c, i) => (i < BULBS.length - 1 ? `id == ${i} ? vec3(${c}) : ` : `vec3(${c})`)).join('')};
    s.albedo = mix(s.albedo, tc*0.04 + 0.012, k); s.emissive += tc*k*uTell[id]*instLevel()*3.2;` });
  const odoMat = createCabinMaterial({ uniforms: { tPrint: { value: null }, uOdo: { value: new Float32Array(7) } }, fragmentPars: 'uniform sampler2D tPrint; uniform float uOdo[7];', surface: /* glsl */`
    int id = int(floor(vUv.x)); float cx = fract(vUv.x), cyl = (vUv.y - 0.5)*1.12; float k = textureGrad(tPrint, vec2(cx, (uOdo[id] + 0.5 + cyl)*0.1), vec2(dFdx(vUv.x), dFdx(vUv.y)*0.1), vec2(dFdy(vUv.x), dFdy(vUv.y)*0.1)).r;
    float lo = id == 6 ? 1.0 - k : k; float edge = smoothstep(0.0, 0.05, cx)*smoothstep(1.0, 0.95, cx)*(1.0 - 1.6*cyl*cyl*cyl*cyl*8.0);
    s.albedo = mix(vec3(0.012), vec3(0.55, 0.55, 0.51), lo)*edge; s.roughness = 0.6; s.emissive += lo*edge*vec3(0.40, 1.0, 0.52)*instLevel()*uCabinLight*(id == 6 ? 0.35 : 0.6);` });
  const needleMat = createCabinMaterial({ surface: 's.emissive += step(0.2, vCol.r)*vec3(1.0, 0.16, 0.03)*instLevel()*uCabinLight*1.5;' });
  const lensMat = createCabinMaterial({ surface: 's.albedo = vec3(0.0); s.roughness = 0.20; s.emissive = vec3(0.0); vec2 lq = vLocal.xy*31.0; float smear = texture2D(tNoise, lq*vec2(0.5, 0.9)).r; s.roughness += 0.10*smoothstep(0.3, 0.9, smear); s.albedo = vec3(0.005)*(0.6 + 0.8*smear); gSpec = 0.20*(0.35 + 0.65*smoothstep(-0.02, 0.055, vLocal.y));' });
  lensMat.transparent = true; // the lens leans so that the brow keeps most of the windshield out of it: a soft sheen at the top, never a bar over the numerals
  lensMat.blending = THREE.CustomBlending; lensMat.blendSrc = THREE.OneFactor; lensMat.blendDst = THREE.OneFactor; lensMat.depthWrite = false;
  const dispMat = createCabinMaterial({ uniforms: { tPrint: { value: null } }, fragmentPars: 'uniform sampler2D tPrint;', surface: 'float k = texture2D(tPrint, vUv).r; s.albedo = vec3(0.006); s.roughness = 0.12; s.emissive = vec3(0.16, 1.0, 0.72)*k*max(instLevel()*1.5, 0.22*(1.0 - uCabinLight));' });
  return { face: print(), radio: print(), heater: print(), tell: tellMat, odo: odoMat, needle: needleMat, lens: lensMat, display: dispMat, plain: createCabinMaterial() };
}

export function createGauges(ctx, targets, M) {
  const { renderer, car, truck } = ctx; const meshes = [];
  const quad = (w, h, x = 0, y = 0) => { const g = grid(Math.max(2, Math.round(w / 0.03)), Math.max(2, Math.round(h / 0.03)), (u, v) => [x + (u - 0.5) * w, y + (v - 0.5) * h, 0]); return g; };
  const add = (build, mat, parent, matrix) => { const b = new Builder(); build(b); const m = new THREE.Mesh(b.build(), mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrix.copy(matrix); parent.add(m); targets.push({ geometry: m.geometry, matrix: matrix.clone() }); meshes.push(m); return m; };
  const print = (m, tex) => { m.uniforms.tPrint.value = tex; return m; };

  // ---- cluster face
  let metric = ctx.settings.units !== 'mph'; const faceTex = drawFace(renderer, metric);
  const plain = { c: [0.0085, 0.0085, 0.009], r: 0.62, l: 1, s: 0.5, d: 0 };
  add(b => b.add(quad(FACE.w, FACE.h), plain), print(M.face, faceTex), truck, CLUSTER_FACE);

  // ---- telltales: quads carry the cell number in uv.x
  const { uTell } = M.tell.uniforms;
  const spots = { left: [-0.0615, 0.0440, 0.0120], right: [0.0635, 0.0440, 0.0120], high: [0.0670, -0.0510, 0.0105], cruise: [-0.0640, -0.0455, 0.0110], engine: [0.1085, -0.0560, 0.0110], battery: [0.1235, -0.0560, 0.0095], oil: [0.1385, -0.0560, 0.0095], brake: [0.1830, 0.0350, 0.0105], belt: [0.1900, -0.0560, 0.0095] };
  add(b => TELL.forEach((n, i) => { const [x, y, s] = spots[n], g = quad(s, s, x, y), uv = g.attributes.uv.array; for (let k = 0; k < uv.length; k += 2) uv[k] = i + clamp(uv[k], 0.002, 0.998); b.add(g, plain, at(0, 0, 0.0002)); }), print(M.tell, drawTelltales(renderer)), truck, CLUSTER_FACE);

  // ---- odometer: seven drums, tenths inverted
  const { uOdo } = M.odo.uniforms;
  add(b => { for (let i = 0; i < 7; i++) { const g = quad(ODO.cw * 0.96, ODO.ch, ODO.x + (i - 2.5) * ODO.cw + 0.0012 * (i === 6 ? 1 : 0), ODO.y), uv = g.attributes.uv.array; for (let k = 0; k < uv.length; k += 2) uv[k] = i + clamp(uv[k], 0.01, 0.99); b.add(g, plain, at(0, 0, 0.0003)); } }, print(M.odo, drawDigits(renderer)), truck, CLUSTER_FACE);

  // ---- needles: tapered blade with a tail and a black hub
  const red = { c: [0.72, 0.085, 0.018], r: 0.45, l: 4, s: 0, d: 0 }, needles = {};
  for (const k in GAUGES) {
    const q = GAUGES[k], big = q.R > 0.04, w = big ? 0.0016 : 0.0012, tail = big ? 0.012 : 0.005;
    const mesh = add(b => {
      b.add(roundBox(q.len + tail, w * 2, 0.0011, 0.0005, { n: [8, 1, 1], seg: 2, deform: p => { const t = (p[0] + (q.len + tail) / 2) / (q.len + tail); return [p[0] + (q.len - tail) / 2, p[1] * (1 - 0.72 * t), p[2]]; } }), red, at(0, 0, 0.0045));
      const r = big ? 0.0068 : 0.0042; b.add(lathe([[r * 0.9, 0], [r, 0.0055], [r * 0.93, 0.0068], [r * 0.7, 0.0073], [0, 0.0074]], 28), PAL.blackPlastic);
    }, M.needle, truck, CLUSTER_FACE);
    needles[k] = { q, mesh, v: q.lo, vel: 0, base: CLUSTER_FACE.clone().multiply(new THREE.Matrix4().makeTranslation(q.x, q.y, 0)) };
  }
  // shift pointer: a small orange bar over the selected letter
  const pointer = add(b => b.add(roundBox(0.0058, 0.0009, 0.0008, 0.0003, { n: 1, seg: 1 }), red, at(0, -0.0042, 0.0012)), M.needle, truck, CLUSTER_FACE);
  const pBase = CLUSTER_FACE.clone(); let pPos = 0;

  // ---- clear lens over the cluster: only its reflections are drawn
  const lens = add(b => b.add(grid(24, 10, (u, v) => { const x = (u - 0.5) * CLUSTER.w * 0.985, y = (v - 0.5) * CLUSTER.h * 0.97; return [x, y, 0.030 - 0.010 * (2 * v - 1) ** 2 - 0.02 * (1 - v)]; }), { c: [0, 0, 0], r: 0.09, l: 4, s: 0, d: 0 }), M.lens, truck, CLUSTER_FACE); lens.renderOrder = 20;

  // ---------------------------------------------------------------- radio
  const RM = BEZEL.clone().multiply(at(RADIO.x, RADIO.y, -0.002)); const rp = { c: [0.017, 0.017, 0.018], r: 0.40, l: 1, s: 0.4, d: 0.2 };
  const withUv = (g, w, h) => { const p = g.attributes.position.array, uv = g.attributes.uv.array; for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = p[i * 3] / w + 0.5; uv[i * 2 + 1] = p[i * 3 + 1] / h + 0.5; } return g; };
  add(b => b.add(withUv(plate(roundRect(RADIO.w, RADIO.h, 0.003), [roundRect(0.094, 0.0185, 0.0015, 0, 0.0140, 2), roundRect(0.102, 0.0095, 0.001, 0, -0.0088, 2)], { depth: 0.006, bevel: 0.0008, seg: 2, max: 0.03 }), RADIO.w, RADIO.h), rp), print(M.radio, drawRadio(renderer)), truck, RM);
  const display = createDisplay(renderer);
  add(b => { b.add(withUv(quad(0.0935, 0.0180), 0.0935, 0.0180), plain); }, print(M.display, display.texture), truck, RM.clone().multiply(at(0, 0.0140, -0.0022)));
  const knob = (b, x, y, r, h, M = null) => { const k = M ? M.clone().multiply(at(x, y, 0)) : at(x, y, 0); const o = []; for (let i = 0; i <= 3; i++) o.push([r * (1 - 0.03 * i), h * (0.35 + i * 0.2)]); b.add(lathe([[r * 1.25, -0.001], [r * 1.25, 0.0008], [r * 1.05, 0.0016], ...o, [r * 0.86, h], [0, h + 0.0004]], 32), PAL.blackPlastic, k); for (let i = 0; i < 24; i++) b.add(roundBox(0.0008, 0.0008, h * 0.6, 0.0003, { n: 1, seg: 1 }), PAL.trimDark, k.clone().multiply(at(Math.cos(i / 24 * 6.283) * r, Math.sin(i / 24 * 6.283) * r, h * 0.55, 0, 0, i / 24 * 6.283))); b.add(roundBox(0.0010, r * 0.5, 0.0005, 0.0002, { n: 1, seg: 1 }), PAL.print, k.clone().multiply(at(0, r * 0.55, h + 0.0004))); };
  add(b => {
    knob(b, -0.0755, 0.002, 0.0105, 0.013); knob(b, 0.0755, 0.002, 0.0105, 0.013);
    for (let i = 0; i < 6; i++) b.add(roundBox(0.0165, 0.0060, 0.0050, 0.0012, { n: 1, seg: 2 }), PAL.trimDark, at(-0.0475 + i * 0.019, -0.0195, -0.0002));
    b.add(plate(roundRect(0.100, 0.0085, 0.0008, 0, -0.0088, 2), [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.03 }), PAL.blackPlastic, at(0, 0, -0.0022, 0.10)); // cassette door
    b.add(roundBox(0.098, 0.0016, 0.004, 0.0006, { n: 2, seg: 1 }), PAL.black, at(0, -0.0136, -0.001));
    b.add(plate(roundRect(RADIO.w + 0.002, RADIO.h + 0.002, 0.002), [], { depth: 0.002, bevel: 0.0004, seg: 1, max: 0.05 }), PAL.black, at(0, 0, -0.0065));
  }, M.plain, truck, RM);

  // ---------------------------------------------------------------- heater panel: mode slider, temperature slider, fan knob
  const HM = BEZEL.clone().multiply(at(HVAC.x, HVAC.y, -0.003));
  add(b => b.add(withUv(plate(roundRect(HVAC.w, HVAC.h, 0.005), [roundRect(0.112, 0.0040, 0.0018, -0.0275, 0.0125, 2), roundRect(0.112, 0.0040, 0.0018, -0.0275, -0.0125, 2)], { depth: 0.005, bevel: 0.0008, seg: 2, max: 0.03 }), HVAC.w, HVAC.h), rp), print(M.heater, drawHvac(renderer)), truck, HM);
  add(b => {
    b.add(plate(roundRect(HVAC.w, HVAC.h, 0.005), [], { depth: 0.002, bevel: 0.0004, seg: 1, max: 0.05 }), PAL.black, at(0, 0, -0.0065));
    for (const [x, y] of [[-0.030, 0.0125], [-0.062, -0.0125]]) b.add(roundBox(0.0085, 0.0135, 0.014, 0.0022, { n: 2, seg: 3, deform: p => [p[0] * (1 - 0.25 * ss(0, 0.007, p[2])), p[1], p[2]] }), PAL.trimDark, at(x, y, 0.005));
    knob(b, 0.066, 0.0005, 0.0125, 0.016);
  }, M.plain, truck, HM);

  // ---------------------------------------------------------------- behaviour
  const temp = { f: 0 }; let first = true, startT = 0, dispT = 0; ctx.bus.on('start', () => { startT = ctx.time; });
  ctx.bus.on('settings', ({ patch }) => { if ('units' in patch) { const m = ctx.settings.units !== 'mph'; if (m !== metric) { metric = m; drawFace(renderer, metric, faceTex); } } });
  const m4 = new THREE.Matrix4();

  /** Air temperature outside, °F: an afternoon in June, then the cold outflow and the rain. */
  function outsideF() { const t = ctx.state.time, s = ctx.storm.s, k = ctx.storm.strength ?? 1; const day = 74 + 14 * Math.cos((t - 16.2) / 24 * Math.PI * 2); return day - k * (17 * ss(-250, 900, s) + 5 * (ctx.storm.rain || 0)) * (1 - 0.5 * ss(16000, 34000, s)); }

  function update(dt) {
    const mph = Math.abs(car.speed) * 2.23694, on = car.engineOn;
    const goal = { speed: mph, tach: on ? car.rpm / 1000 : 0, fuel: on ? 0.63 - Math.min(0.5, car.odometer / 480000) + 0.008 * Math.sin(ctx.time * 0.7) : 0, temp: on ? 0.44 : 0, oil: on ? 0.34 + 0.24 * clamp((car.rpm - 600) / 2200) : 0, volts: on ? 0.56 + 0.03 * clamp((car.rpm - 650) / 900) - 0.05 * U_lights(car) : 0 };
    for (const k in needles) {
      const n = needles[k], q = n.q, big = q.R > 0.04; const w = big ? 9 : 2.6, z = big ? 0.75 : 1.0; // damped spring: the big needles overshoot a touch
      if (first) { n.v = goal[k]; n.vel = 0; } else if (dt > 0) { const h = Math.min(dt, 0.033) / 2; for (let i = 0; i < 2; i++) { n.vel += ((goal[k] - n.v) * w * w - 2 * z * w * n.vel) * h; n.v += n.vel * h; } }
      const range = q.hi - q.lo, jit = big && k === 'speed' ? 0.0012 * Math.sin(ctx.time * 23) * clamp(mph / 50) + 0.002 * car.bump * Math.sin(ctx.time * 61) : 0;
      const a = (q.a0 + (q.a1 - q.a0) * clamp((n.v - q.lo) / range + jit, -0.02, 1.03)) * Math.PI / 180; n.mesh.matrix.copy(n.base).multiply(m4.makeRotationZ(a));
    }
    const pg = car.gearName === 'R' ? 1 : ctx.state.mode === 'menu' ? 0 : 3; pPos += (pg - pPos) * (first ? 1 : 1 - Math.exp(-dt * 12)); pointer.matrix.copy(pBase).multiply(m4.makeTranslation(PRNDL.x + (pPos - 2.5) * PRNDL.step, PRNDL.y, 0));
    // odometer: 184 320.6 on the clock already; higher drums turn only as the one below rolls over
    const dist = (184320.6 + car.odometer / (metric ? 1000 : 1609.344)) % 1e6, od = uOdo.value; let v = dist * 10, carry = v % 10; od[6] = carry; let whole = Math.floor(v / 10); let roll = Math.max(0, carry - 9);
    for (let i = 5; i >= 0; i--) { const d = whole % 10; od[i] = d + roll; roll = d === 9 ? roll : 0; whole = Math.floor(whole / 10); }
    // lamps
    const t = uTell.value, blink = car.signal && Math.sin(ctx.time * Math.PI * 2 * 1.45) > 0 ? 1 : 0, bulb = (i, to, k = 18) => { t[i] += (to - t[i]) * (1 - Math.exp(-Math.max(dt, 1e-4) * k)); }; const test = ctx.time - startT < 2.6 && startT > 0 ? 1 : 0;
    bulb(0, car.signal === -1 ? blink : 0, 26); bulb(1, car.signal === 1 ? blink : 0, 26); bulb(2, car.lights === 2 ? 1 : 0); bulb(3, car.cruise ? 1 : 0); bulb(4, test || !on ? 1 : 0); bulb(5, test || !on ? 1 : 0); bulb(6, test || !on ? 1 : 0); bulb(7, test || car.handbrake > 0.1 ? 1 : 0); bulb(8, test ? 1 : 0);
    // radio: clock and outside temperature
    const F = outsideF(); temp.f = first || !temp.f ? F : temp.f + (F - temp.f) * (1 - Math.exp(-dt * 0.12)); dispT -= dt || 0.016;
    if (dispT <= 0 || first) { dispT = 0.5; const min = Math.floor(ctx.state.time * 60 + 1e-6) % 1440, h = Math.floor(min / 60) % 12 || 12; display.set(`${h}:${String(min % 60).padStart(2, '0')}`, Math.round(metric ? (temp.f - 32) / 1.8 : temp.f), metric ? 'C' : 'F'); }
    first = false;
  }
  const U_lights = c => (c.lights ? 1 : 0);
  return { meshes, update, resync: () => { first = true; } };
}
