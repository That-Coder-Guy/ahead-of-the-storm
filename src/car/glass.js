// Windshield, door glass, rear window, wipers, and the rain on them.
//   glass-geometry.js  the panes and the windshield surface in GLSL
//   glass-water.js     GPU water simulation (state texture per field)
//   glass-runners.js   CPU drops that run
//   glass-wipers.js    wiper motor and model
//   glass-dirt.js      baked dust, bugs, wiper haze
//   glass-shade.js     refraction, glints, light on dust and spray
//   glass-marks.js     what the glass maker printed in the corners
//   glass-pane.js      border, tint, blue band, the dash mirrored in the glass
import * as THREE from 'three';
import { makeRT } from '../core/pass.js';
import { WINDSHIELD, WINDSHIELD_GLSL, ATLAS, PANES, paneGeometry } from './glass-geometry.js';
import { WaterField } from './glass-water.js';
import { Runners } from './glass-runners.js';
import { createWipers, BLADES, bladePoint, bladeAt, bladeEnds } from './glass-wipers.js';
import { bakeDirt } from './glass-dirt.js';
import { createGlassMaterials } from './glass-shade.js';
import { glassMarks } from './glass-marks.js';
import { beforeCockpit } from './cockpit-view.js';

const LEVELS = { // mm per texel, looks per pixel, running drops, side pane rate
  low: { mm: 1.25, side: 1.4, taps: 1, runners: 110, impacts: 0.35 }, medium: { mm: 0.9, side: 1.1, taps: 1, runners: 220, impacts: 0.65 },
  high: { mm: 0.72, side: 0.9, taps: 4, runners: 380, impacts: 1 }, ultra: { mm: 0.58, side: 0.7, taps: 4, runners: 520, impacts: 1.2 },
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- forces along the glass (m/s² felt by a drop), GLSL and JS twins
// The windshield lies back 51° (the nose-down stance takes 1.5° off), which leaves two thirds of gravity along it. The air comes to rest low in the middle
// and speeds up from there, upward and out to the pillars, round which the glass turns away in its last quarter metre.
const [GW, GH] = WINDSHIELD.size;
const WS_FIELD = /* glsl */`
${WINDSHIELD_GLSL}
mat2 onGlass(vec2 m){ return trueMetres(m/vec2(${GW}, ${GH})); }
uniform float uWindAcc;
vec2 flowDir(vec2 m){ float x = m.x*${(1 / GW).toFixed(5)} - 0.5; return normalize(vec2(x*(1.0 + 5.0*x*x), 0.85)); }
vec2 force(vec2 m){ vec2 g = m/vec2(${GW}, ${GH}) - vec2(0.5, 0.0); return vec2(0.0, -6.4) + flowDir(m)*uWindAcc*(0.62 + 0.55*g.y + 1.4*g.x*g.x); }`;
const SIDE_FIELD = /* glsl */`
mat2 onGlass(vec2 m){ return mat2(1.0); }
uniform float uWindAcc;
float backSign(vec2 m){ return m.y > ${ATLAS.rearY.toFixed(4)} ? 0.0 : m.x < ${ATLAS.split.toFixed(4)} ? -1.0 : 1.0; }
vec2 flowDir(vec2 m){ return normalize(vec2(backSign(m), 0.12)); }
vec2 force(vec2 m){ return vec2(0.0, -9.4) + vec2(backSign(m), 0.10)*uWindAcc; }`;

export async function create(ctx) {
  const { renderer, truck, storm, car } = ctx, Q = LEVELS[ctx.quality.name] || LEVELS.high;
  let seed = 7; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0), ((seed ^ (seed >>> 13)) >>> 0) / 4294967296);

  // ---- water on the windshield
  const wsAcc = { value: 0 }, sideAcc = { value: 0 };
  const uWiper = { value: BLADES.map(b => { const e = Array.from({ length: 13 }, (_, i) => bladeEnds(b, b.park + b.sweep * (i / 10 - 0.1))); return new THREE.Vector4(...b.pivot, Math.min(...e.map(x => x[0])), Math.max(...e.map(x => x[1]))); }) }, uWiperMove = { value: BLADES.map(() => new THREE.Vector4()) }, uWiperFlex = { value: new THREE.Vector2() }, uWiperOff = { value: new THREE.Vector2(...BLADES.map(b => b.offset)) };
  const front = new WaterField(renderer, { size: WINDSHIELD.size, mm: Q.mm, field: WS_FIELD, uniforms: { uWindAcc: wsAcc, uWiper, uWiperMove, uWiperFlex, uWiperOff }, rects: [[0, 0, GW, GH]], wipers: true, maxDrops: Q.runners + 400, maxImpacts: 1200 });
  const sides = new WaterField(renderer, { size: ATLAS.size, mm: Q.side, field: SIDE_FIELD, uniforms: { uWindAcc: sideAcc }, rects: PANES.map(p => p.rect), wipers: false, maxDrops: 160 + 400, maxImpacts: 400 });
  const frontDrops = new Runners(front, {
    rects: [[0, 0, GW, GH]], max: Q.runners, rnd,
    force(x, y, o) { const u = x / GW - 0.5, gx = u * (1 + 5 * u * u), l = Math.hypot(gx, 0.85), a = wsAcc.value * (0.62 + 0.55 * y / GH + 1.4 * u * u); o[0] = gx / l * a; o[1] = -6.4 + 0.85 / l * a; },
  });
  const sideDrops = new Runners(sides, { rects: PANES.map(p => p.rect), max: 160, rnd, force(x, y, o, p) { const s = p === 2 ? 0 : p === 0 ? -1 : 1; o[0] = s * sideAcc.value; o[1] = -9.4 + 0.1 * sideAcc.value; } });

  const wipers = createWipers(ctx);
  // which grid cells each blade can reach and at what angle it gets there, so sweeping the CPU load map is a compare per cell
  const reach = BLADES.map(b => { const l = []; for (let j = 0; j < frontDrops.gh; j++) for (let i = 0; i < frontDrops.gw; i++) { const p = bladeAt(b, (i + 0.5) * 0.03, (j + 0.5) * 0.03); const [s0, s1] = bladeEnds(b, p[1]); if (p[0] > s0 && p[0] < s1) l.push([j * frontDrops.gw + i, p[1]]); } return l; });
  const carry = [0, 0]; const span = [[0, 0], [0, 0]];
  const swept = (x, y) => { if (!wipers.moving) return false; for (let i = 0; i < 2; i++) { const b = BLADES[i], [s, a] = bladeAt(b, x, y); if (a < span[i][0] - 0.004) continue; const [s0, s1] = bladeEnds(b, a); if (s < s0 || s > s1) continue; if (a >= span[i][0] - 0.004 && a <= span[i][1] + 0.012) return true; } return false; };

  // ---- panes
  const dual = renderer.extensions.has('WEBGL_blend_func_extended'); // two passes (tint, then the rest) where it is missing
  const dirt = bakeDirt(renderer, WINDSHIELD.size, ctx.quality.name === 'low' ? 1.5 : 0.75);
  const shared = { uProj: { value: new THREE.Vector2(1, 1) }, uFog: { value: 0 }, uDirt: { value: 1 }, uWet: { value: 0 } }, wet = [{ value: 0 }, { value: 0 }], tGlare = { value: null };
  const group = new THREE.Group(); group.name = 'glass'; truck.add(group); const mats = [];
  const addPane = (name, geo, water, o) => {
    const m = createGlassMaterials(water, { taps: Q.taps, dirt, shared, tGlare, dual, uWater: wet[water === front ? 0 : 1], ...o }); mats.push({ m: m.main, water });
    const main = new THREE.Mesh(geo, m.main); main.name = name; main.renderOrder = 21; main.frustumCulled = name !== 'windshield'; group.add(main);
    if (m.tint) { const tint = new THREE.Mesh(geo, m.tint); tint.name = name + '-tint'; tint.renderOrder = 20; tint.frustumCulled = main.frustumCulled; group.add(tint); }
    return { geo, m };
  };
  const ws = addPane('windshield', paneGeometry(WINDSHIELD.point, 40, 24), front, { windshield: true, rect: [0, 0, GW, GH] });
  group.add(glassMarks());
  for (const p of PANES) addPane('glass-' + p.name, paneGeometry(p.point, 16, 12, p.span), sides, { windshield: false, taps: Math.min(Q.taps, 4), rect: p.rect });

  // light smeared across the windshield: a pass of its own at half the resolution, between the outside picture and the cockpit
  const glare = new THREE.Scene(), pane = new THREE.Mesh(ws.geo, ws.m.glare); let glareRT = null; glare.add(pane); glare.matrixWorldAutoUpdate = false; pane.frustumCulled = false;
  const fit = ({ width, height }) => { glareRT?.dispose(); glareRT = makeRT((width + 1) >> 1, (height + 1) >> 1); tGlare.value = glareRT.texture; ws.m.glare.uniforms.uFull.value.set(width, height); };
  fit(ctx.pipeline); ctx.bus.on('resize', fit); renderer.compile(glare, ctx.camera);
  beforeCockpit(ctx, (r, camera) => { if (ctx.view.outside) return; pane.matrixWorld.copy(truck.matrixWorld); r.setRenderTarget(glareRT); r.clear(true, false, false); r.render(glare, camera); });

  /** the part of the side atlas worth simulating for where the driver looks: always the left door, the others when he turns his head */
  function inView() { const y = ctx.view ? ctx.view.look[0] : 0, h = (ctx.settings.fov || 62) / 57.3 * 0.9; const r = Math.cos(y) < Math.cos(2.1 - h), right = y - h < -0.7 || y + h > 5.4; return r ? [0, 0, ...ATLAS.size] : right ? [0, 0, ATLAS.size[0], ATLAS.rearY] : [0, 0, ATLAS.split, ATLAS.rearY]; }

  // ---- state
  let jump = ctx.state.skyJump, calm = 0, before = null, wash = 0, fog = 0, wetF = 0, wetS = 0, sideTick = 0;

  /** one simulation step of dt seconds */
  function simulate(dt, warm = false) {
    const wx = storm.wind[0], wz = storm.wind[1], sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), rain = storm.rain, hail = storm.hail || 0;
    const v = car.speed, head = v + (sy * wx + cy * wz), air = Math.max(Math.abs(head), 0), gusty = 1 + 0.18 * Math.sin(ctx.time * 1.7) * Math.sin(ctx.time * 0.61 + 1.0);
    const facing = head > 0 ? 1 : 0.25;
    wsAcc.value = 6.4 * (head * gusty / 17) ** 2 * (head > 0 ? 1 : 0.1); sideAcc.value = 9.4 * (head * gusty / 17) ** 2 * Math.sign(head);
    // ---- wipers
    wipers.step(dt, warm ? 0 : car.wiperSpeed, wetF);
    for (let i = 0; i < 2; i++) {
      const a0 = wipers.theta(i, wipers.prev), a1 = wipers.theta(i), lo = Math.min(a0, a1), hi = Math.max(a0, a1), mv = uWiperMove.value[i]; span[i][0] = lo; span[i][1] = hi;
      let got = 0, seen = 0; if (wipers.moving) { for (const [c, a] of reach[i]) if (a >= lo - 0.02 && a <= hi + 0.02) { got += frontDrops.load[c]; frontDrops.load[c] *= 0.1; seen++; } carry[i] = clamp(carry[i] * Math.exp(-dt * 2.2) + (seen ? got / seen : 0) * dt * 6, 0, 1); }
      mv.set(a0, a1, wipers.moving && wipers.dir ? wipers.dir : 0, carry[i]);
      if (wipers.moving && carry[i] > 0.12) { // the ridge lets go of a few drops, most of them at the turn
        const w = Math.abs(Math.sin(wipers.phase)); if (rnd() < carry[i] * dt * (w < 0.35 && wipers.dir > 0 && wipers.phase > 1.5 ? 60 : 3)) { const b = BLADES[i], [s0, s1] = bladeEnds(b, a1), p = bladePoint(b, s0 + rnd() * (s1 - s0), a1, wipers.dir * (0.006 + 0.005 * rnd())); frontDrops.spawn(p[0], p[1], 2.0 + rnd() * 1.4, 0); }
      }
    }
    uWiperFlex.value.set(wipers.prevFlex, wipers.flex);
    // ---- rain arriving. Falls at 7–8 m/s, comes at the truck's speed plus the wind
    const flux = Math.pow(rain, 1.25), hits = flux * facing * (0.30 + 0.70 * Math.min(air, 40) / 28), dry = rain < 0.004;
    const dryout = dt * (0.004 + air * 0.0008), had = [wetF, wetS];
    wetF = clamp(Math.max(wetF - dryout + hits * dt * 0.5, dry ? 0 : 0.05), 0, 1); wetS = dry ? Math.max(0, wetS - dryout) : 1;
    if (had[0] > 0 && wetF === 0) front.clear(); if (had[1] > 0 && wetS === 0) sides.clear();       // the last specks
    if (wetF > 0) {
      for (const u of [front.u, sides.u]) { u.uAir.value = air; u.uHail.value = hail * 0.0045; }
      front.u.uMeanR.value = 0.85 + 0.25 * (1 - rain) + 0.15 * rain; front.u.uScroll.value = (front.u.uScroll.value + dt * (wsAcc.value > 9 ? -0.11 : 0.11)) % 512;
      frontDrops.step(dt, { fill: hits * 0.75, shares: [1], swept });
      front.step(dt, { impactsPerSecond: hits * 9000 * Q.impacts, moving: frontDrops.moving, extra: frontDrops.extra, evap: 0.002 + air * 0.0004 + (dry ? 0.010 : 0) });
    }
    if (wetS > 0) {
      // door glass: rain only grazes it when moving, the wind behind the mirrors throws spray at it; the rear window sits in the lee
      const side = flux * (0.20 + 0.10 * Math.min(air, 40) / 28); sides.u.uShare.value.set(0.45, 0.90, 1, 1); sides.u.uMeanR.value = 0.75;
      sideDrops.step(dt, { fill: side * 1.6, shares: [1, 1, 0.3], swept: null });
      sides.step(dt, { impactsPerSecond: side * 5200 * Q.impacts, moving: sideDrops.moving, extra: sideDrops.extra, evap: 0.002 + air * 0.0004 + (dry ? 0.010 : 0), full: warm || (sideTick++ & 1) === 0, window: warm ? null : inView() });
    }
    wash = clamp(wash + hits * dt * 0.10, 0, 1); if (dry && storm.wet < 0.01) wash = Math.max(0, wash - dt * 0.002);
    const cold = sm(0.02, 0.3, rain) * (1 - 0.45 * sm(4000, 12000, storm.s || 0)); fog += (cold - fog) * (1 - Math.exp(-dt * (warm ? 0.6 : cold > fog ? 0.035 : 0.02)));
  }

  /** forget the old weather; if it is already raining, let it have rained for a while */
  function reset() {
    front.clear(); sides.clear(); frontDrops.clear(); sideDrops.clear(); wetF = wetS = wash = fog = carry[0] = carry[1] = 0;
    before = null; if (storm.wet > 0.3) wash = 1; if (storm.rain > 0.004) for (let i = 0; i < 45; i++) simulate(1 / 20, true);
  }

  /**
   * The storm slider and the clock both bump skyJump, on every step of a drag. Only a change of rain at the truck matters to the glass,
   * and working out what a new rain has left on it is 45 simulation steps, so that waits until the slider has rested for a moment.
   */
  function settle(realDt) {
    if (ctx.state.skyJump !== jump) { jump = ctx.state.skyJump; before ??= was; calm = 0.15; }
    was = { rain: storm.rain, wet: storm.wet };
    if (!before || (calm -= realDt) > 0) return;
    const b = before; before = null;
    if (Math.abs(b.rain - storm.rain) > 0.12 || b.rain > 0.004 !== storm.rain > 0.004 || Math.abs(b.wet - storm.wet) > 0.35) reset();
  }
  let was = { rain: storm.rain, wet: storm.wet };
  ctx.bus.on('start', reset);

  const module = {
    group, front, sides, frontDrops, sideDrops, wipers, shared, mats, simulate, reset,
    /** 0..1 how much water is on the windshield (audio, UI) */
    get wetness() { return wetF; },
    update(simDt, realDt = 1 / 60) {
      settle(realDt);
      if (simDt > 0) simulate(Math.min(simDt, 0.05));
      const e = ctx.camera.projectionMatrix.elements; shared.uProj.value.set(e[0], e[5]);
      shared.uFog.value = fog * 0.75; shared.uDirt.value = 1 - 0.85 * wash; shared.uWet.value = wash; wet[0].value = wetF > 0 ? 1 : 0; wet[1].value = wetS > 0 ? 1 : 0;
      for (const { m, water } of mats) m.uniforms.tState.value = water.texture;
    },
    prewarm() { // compile the simulation shaders and allocate their targets behind the loading screen
      frontDrops.spawn(0.7, 0.4, 3, 0); sideDrops.spawn(0.5, 0.3, 3, 0);
      for (const [w, d] of [[front, frontDrops], [sides, sideDrops]]) { d.bead(0.5, 0.5, 1); d.step(1 / 60, { fill: 0, shares: [1, 1, 1], swept: null }); w.step(1 / 60, { impactsPerSecond: 600, moving: d.moving, extra: d.extra }); }
      reset();
    },
  };
  return module;
}
