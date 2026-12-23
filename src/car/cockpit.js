// The truck around the driver. Builds the cab, bakes how much sky every surface sees, and animates wheel, needles, mirrors and antenna.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { WHEEL, EYE, ANTENNA } from '../core/dims.js';
import { LAYER } from '../core/pipeline.js';
import { Builder, at, clamp, setDetail } from './cockpit-geo.js';
import { createDetailTexture } from './cockpit-detail.js';
import { createCabinMaterial, createBodyMaterial, createCabLight, C, SECTORS } from './cockpit-mat.js';
import { driverView, facingOnly, viewPlanes, beforeCockpit } from './cockpit-view.js';
import { bakeMaterials, bakeWindows } from './cockpit-bake.js';
import { through } from './cockpit-windows.js';
import { buildDash, mapGeometry, MAP_POSE } from './cockpit-dash.js';
import { buildCab } from './cockpit-cab.js';
import { buildDoors } from './cockpit-door.js';
import { buildSeat } from './cockpit-seat.js';
import { buildWheel, buildColumn, buildShifter, SHIFT_STEP } from './cockpit-wheel.js';
import { buildHood, buildAntenna } from './cockpit-hood.js';
import { buildBed } from './cockpit-bed.js';
import { buildSkins, buildShadowBody } from './cockpit-exterior.js';
import { createGauges, gaugeMaterials } from './cockpit-gauges.js';
import { createRadio, radioMaterials } from './cockpit-radio.js';
import { createMirrors, MIRRORS } from './cockpit-mirror.js';
import { PAL } from './cockpit-palette.js';
import { drawMap } from './cockpit-panel-print.js';
import { TOUCH, drawTouch } from './cockpit-touch.js';

/** What the truck is made of. Each entry is a function that adds parts to a Builder, in truck space; the column's are in the space of the wheel. */
const CABIN = [buildDash, buildCab, buildDoors, buildSeat], COLUMN = [buildColumn]; // cab, seen from inside
const BODY = [buildHood, buildSkins];                                               // painted outside, seen through the glass
const BEHIND = [buildBed];                                                          // in the outside picture: seen in the mirrors and through the rear window
const NO_SHADE = ['visor', 'print', 'recessRim', 'faceplate'].map(k => PAL[k]), CLOSING = [PAL.seal, PAL.felt, PAL.gap], box = new THREE.Vector3(); // materials of parts the sun need not know: small, or covered by the headliner anyway
/** Does a part cast a shadow in the cab? The larger ones do; of rubber and dark backing only the long pieces, which keep the sun out of the joints */
export const casts = (g, m) => { g.computeBoundingBox(); return g.boundingBox.getSize(box).length() > (CLOSING.includes(m) ? 0.18 : 0.09) && !NO_SHADE.includes(m); };

const WHIP = ANTENNA.length + 0.020;                    // tip of the antenna above its foot
let M, relief;

/** Everything that others can work on meanwhile: the driver compiles the programs, a worker draws the relief of the surfaces. */
export function begin(ctx) {
  setDetail({ low: 0.5, medium: 0.7 }[ctx.quality.name] ?? 1); const { texture, ready } = createDetailTexture(ctx.renderer); C.tDetail.value = texture; relief = ready; ready.catch(() => {});
  const antenna = createBodyMaterial({ transparent: true, uniforms: { uWhip: { value: new THREE.Vector2() } }, vertexPars: 'uniform vec2 uWhip; varying float vThin;', fragmentPars: 'varying float vThin;', surface: `alpha = vThin; /* wrapped in a wire spiral, one turn every 12 mm; far away it blurs to a dull black */
    if (vLocal.y > 0.045) { float turn = 0.5 + 0.5*sin(vLocal.y*523.6 + atan(vLocal.z, vLocal.x)), fine = 1.0 - smoothstep(0.004, 0.011, fwidth(vLocal.y)); s.albedo = mix(vec3(0.016), mix(vec3(0.004), vec3(0.045), turn*turn), fine); s.roughness = mix(0.6, mix(0.8, 0.35, turn), fine); }`, vertexLocal: /* glsl */`
    /* a wire thinner than a pixel is drawn 1.4 pixels wide and see-through in proportion, so it neither dashes nor crawls */
    float bk = max(pos.y, 0.0)/${WHIP.toFixed(3)}; vThin = 1.0;
    if (pos.y > 0.045 && pos.y < ${(WHIP - 0.008).toFixed(4)}) { float w = -(modelViewMatrix*vec4(0.0, pos.y, 0.0, 1.0)).z, r = max(length(pos.xz), 1e-5), need = 1.4*w/(projectionMatrix[1][1]*uRes.y); if (need > r) { vThin = max(r/need, 0.25); pos.xz *= need/r; } }
    pos.z += 0.10*max(pos.y, 0.0); pos.xz += uWhip*bk*bk; pos.y -= dot(uWhip, uWhip)*bk*0.6;` }); antenna.depthWrite = true;
  M = { cabin: createCabinMaterial(TOUCH), body: createBodyMaterial(), paint: createBodyMaterial({ paintOnly: true }), outside: createBodyMaterial({ cabin: false }), antenna, bake: bakeMaterials(), gauges: gaugeMaterials(), radio: radioMaterials(), mirrors: createMirrors(ctx),
    map: createCabinMaterial({ uniforms: { tPrint: { value: null } }, fragmentPars: 'uniform sampler2D tPrint;', side: THREE.DoubleSide, surface: 'vec3 pr = texture2D(tPrint, vUv*vec2(0.55, 0.52) + 0.2).rgb; pr *= pr*0.95; s.albedo = pr*0.62*mix(0.90, 1.0, smoothstep(0.0, 0.02, abs(vUv.x - 0.5)));' }) };
  const cast = [M.cabin, M.body, M.paint, M.outside, M.map];
  return { plain: [...cast, antenna, ...Object.values(M.gauges), ...Object.values(M.radio), ...M.mirrors.meshes.map(m => m.material), ...cast.map(m => m.userData.depth), ...M.bake] };
}

/** The parts nobody sees from the seat: cockpit-shell.js (cab, front) and cockpit-tail.js (bed, wheels). They take the place of the driver's painted skins and simple bed */
async function showOutside(ctx, { hidden, bed, extra, inner }) {
  const [shell, tail] = await Promise.all(['shell', 'tail'].map(f => import(`./cockpit-${f}.js`).catch(e => console.warn(e)))), S = shell.createShell(ctx), T = tail?.createTail(ctx), whole = T ? [S, T] : [S];
  S.tuck(inner); for (const o of hidden) { ctx.shadows.remove(o); o.removeFromParent(); } if (T) bed.layers.set(LAYER.MIRROR_ONLY); else ctx.truck.add(S.dress(bed));
  for (const w of whole) { ctx.truck.add(w.group); ctx.shadows.add(w.group, { near: false, far: false, cabin: true }); } if (T) S.dress(T.group, true); for (const o of extra) S.dress(o);
  return dt => { for (const w of whole) w.update(dt); };
}

export async function create(ctx) {
  if (!M) begin(ctx);
  const { truck, truckExterior, renderer, car } = ctx, targets = [], casters = [], { cabin: cabinMat, body: bodyMat, paint: paintMat, outside: outMat, mirrors } = M; beforeCockpit(ctx, createCabLight());
  const make = (build, mat, parent, matrix) => {
    const b = new Builder(); build(b); const m = new THREE.Mesh(b.build(), mat); m.frustumCulled = false; if (matrix) { m.matrixAutoUpdate = false; m.matrix.copy(matrix); } parent?.add(m); return m;
  };
  const breathe = () => new Promise(r => setTimeout(r, 0)); // let the loading bar move

  // ---- everything that never moves, in one buffer
  const wheelM = at(...WHEEL.center, -WHEEL.tilt);
  const parts = new Builder(); CABIN.forEach(f => f(parts)); { const k = new Builder(); COLUMN.forEach(f => f(k)); for (const [g, m] of k.parts) parts.add(g, m, wheelM); }
  const cabin = make(b => { b.parts = parts.parts; }, cabinMat); await breathe();
  // the sun only needs the larger pieces
  const solid = parts.parts.filter(p => casts(...p));
  const cabinShade = make(b => { b.parts = solid; }, cabinMat, truck); cabinShade.layers.set(31);                 // layer 31: casts shadows, never drawn
  const painted = m => m === PAL.paint || m === PAL.paintTop, bodyParts = new Builder(); BODY.forEach(f => f(bodyParts)); const bodies = [true, false].map(paint => { const m = make(b => { b.parts = bodyParts.parts.filter(p => painted(p[1]) === paint); }, paint ? paintMat : bodyMat, truck); m.layers.set(31); return m; });
  const wheel = make(buildWheel, cabinMat, truck, wheelM), shifter = make(buildShifter, cabinMat, truck, wheelM);
  const { uWhip } = M.antenna.uniforms, antenna = make(buildAntenna, M.antenna, truck); antenna.position.set(...ANTENNA.base);
  drawTouch();
  // paper map lying on the dash in front of the passenger
  M.map.uniforms.tPrint.value = drawMap(renderer);
  const map = make(b => mapGeometry().forEach(g => b.add(g, { c: [0.6, 0.6, 0.6], r: 0.72, l: 1, s: 0.35, d: 0 })), M.map, truck, MAP_POSE);
  await breathe();

  targets.push({ geometry: cabin.geometry }, { geometry: wheel.geometry, matrix: wheelM }, { geometry: shifter.geometry, matrix: wheelM }, { geometry: map.geometry, matrix: map.matrix.clone() });
  const gauges = createGauges(ctx, targets, M.gauges), radio = createRadio(ctx, targets, M.radio); mirrors.meshes.forEach(m => truck.add(m)); await breathe();

  // ---- sun shadows inside the cab
  for (const m of [cabinShade, ...bodies, wheel, shifter, map]) { ctx.shadows.add(m, { near: false, far: false, cabin: true }); casters.push({ geometry: m.geometry, matrix: m.matrixAutoUpdate ? undefined : m.matrix.clone() }); }
  const baked = bakeWindows(renderer, M.bake, targets, casters, { directions: ctx.quality.name === 'low' ? 256 : 448 }).then(w => C.uSecAvg.value.set(w)); baked.catch(() => {});

  // ---- what the driver sees of all that. A wheel turns, so for it he may be anywhere around its axis
  const cull = !ctx.params.cam, views = [driverView(cabin.geometry, cabinMat, truck, { cull, order: -3 }), ...bodies.map(m => driverView(m.geometry, m.material, truck, { cull, order: -1 }))];
  const wheelSeen = new THREE.Mesh(new THREE.BufferGeometry(), cabinMat); wheelSeen.geometry.attributes = wheel.geometry.attributes; wheelSeen.geometry.setIndex(wheel.geometry.index); wheelSeen.matrixAutoUpdate = wheelSeen.frustumCulled = false; wheelSeen.matrix = wheel.matrix; wheelSeen.renderOrder = -4; truck.add(wheelSeen); wheel.layers.disable(LAYER.MAIN);
  if (cull) { const e = new THREE.Vector3(...EYE).applyMatrix4(wheelM.clone().invert()), r = Math.hypot(e.x, e.y); wheelSeen.geometry.setIndex(new THREE.BufferAttribute(facingOnly(wheel.geometry, Array.from({ length: 48 }, (_, i) => [Math.cos(i / 48 * 2 * Math.PI) * r, Math.sin(i / 48 * 2 * Math.PI) * r, e.z]), [0.33, 0.33, 0.26]), 1)); }
  views.forEach((v, i) => ctx.pipeline.occlude(v.meshes, i > 0)); // the cabin, then the truck's body

  // ---- outside: shadow body (seen by the shadow maps only) and the bed (in the mirrors, and past the rear window when he looks over his shoulder; ahead it is culled)
  const shadowBody = make(buildShadowBody, outMat, truckExterior); shadowBody.layers.set(31); ctx.shadows.add(shadowBody, { near: true, far: true });
  const bed = make(b => BEHIND.forEach(f => f(b)), outMat, truckExterior); bed.geometry.computeBoundingSphere(); bed.frustumCulled = true; ctx.pipeline.rearCam.layers.enable(LAYER.MIRROR_ONLY);
  // seen from outside (cam=): the whole truck, which the driver never sees and never pays for. It stands in the cockpit's scene, drawn over the other one, where doors and bed cover the seats behind them
  const outside = ctx.params.cam && await showOutside(ctx, { hidden: [bodies[0], ...views[1].meshes], bed, extra: [...views[2].meshes], inner: cabin.geometry });

  // ---------------------------------------------------------------- per frame
  const q = new THREE.Matrix4(), q3 = new THREE.Matrix3(), sun = new THREE.Vector3(), whip = { x: 0, z: 0, vx: 0, vz: 0 }; let shift = 0, wet = -1, vib = 0, jump = ctx.state.skyJump, stormWet = 0, rainy = false;
  // points on the seat, dash, doors and floor that stand for "how sunny is it in here"
  const probes = [[-0.43, 0.95, 0.08], [0.43, 0.95, 0.08], [0, 0.84, -0.15], [-0.4, 1.31, -0.80], [0.4, 1.31, -0.80], [-0.76, 0.95, -0.2], [0.76, 0.95, -0.2], [0, 1.2, 0.20], [-0.3, 0.56, -0.7], [0.3, 0.56, -0.7]];

  function update(dt) {
    truck.updateMatrixWorld(true); q.copy(truck.matrixWorld).invert(); C.uTruckInv.value.copy(q); q3.setFromMatrix4(truck.matrixWorld);
    SECTORS.forEach((d, i) => C.uSec.value[i].copy(d).applyMatrix3(q3)); C.tExpo.value = ctx.pipeline.post.exposureTexture;
    sun.copy(U.uKeyDir.value).transformDirection(q); let n = 0; for (const p of probes) n += through(p, sun); C.uSunIn.value += (n / probes.length - C.uSunIn.value) * (dt ? 1 - Math.exp(-dt * 6) : 1);
    const st = ctx.storm, v = Math.abs(car.speed);
    // somebody else's headlights coming in through the glass: the brightest pair, weighted by their beam toward us
    const lamp = C.uOncoming.value; let best = 0; for (const o of ctx.traffic || []) {
      if (!(o.lights > 0.02)) continue; const f = o.length / 2, sx = -Math.sin(o.yaw), sz = -Math.cos(o.yaw), dx = car.x - (o.x + sx * f), dz = car.z - (o.z + sz * f), r2 = dx * dx + dz * dz; if (r2 > 90000 || r2 < 1) continue;
      const beam = Math.max(0, (dx * sx + dz * sz) / Math.sqrt(r2)) ** 6, high = o.type === 'semi' ? 1.6 : o.type === 'pickup' ? 1.2 : 0.9, E = 11 * o.lights * high * beam; if (E / r2 > best) { best = E / r2; lamp.set(o.x + sx * f - ctx.origin.x, o.y + (o.type === 'semi' ? 1.15 : 0.8), o.z + sz * f - ctx.origin.z, E); }
    } if (!best) lamp.w = 0;
    if (ctx.state.skyJump !== jump) { jump = ctx.state.skyJump; if (Math.abs((st.wet || 0) - stormWet) > 0.35 || (st.rain || 0) > 0.02 !== rainy) wet = -1; } stormWet = st.wet || 0; rainy = (st.rain || 0) > 0.02; // the storm was moved: the hood is as wet as it would be there
    // water on the paint: wets fast, dries slowly, quicker at speed
    const rain = clamp((st.rain || 0) * 2.5); if (wet < 0) wet = clamp((st.wet || 0) * (rain > 0.02 ? 1 : 0.3)); wet += rain > wet ? (rain - wet) * (1 - Math.exp(-dt * 0.35)) : (rain - wet) * (1 - Math.exp(-dt * (0.008 + v * 0.0012)));
    C.uWetBody.value = wet; C.uDropT.value += dt * ((st.rain || 0) * 3 + v * 0.05); C.uAir.value = v;
    // wheel and shifter
    vib += dt * (18 + car.rpm / 60 * 6.2832 * 0.5); const shake = (0.00012 + 0.00035 * clamp((900 - car.rpm) / 300)) * Math.sin(vib) + car.bump * 0.0006 * Math.sin(vib * 0.37);
    wheel.matrix.copy(wheelM).multiply(q.makeRotationZ(car.steeringWheel)); wheel.matrix.elements[13] += shake;
    const gear = -SHIFT_STEP * (car.gearName === 'R' ? 1 : ctx.state.mode === 'menu' ? 0 : 3); shift += (gear - shift) * (dt ? 1 - Math.exp(-dt * 9) : 1); shifter.matrix.copy(wheelM).multiply(q.makeRotationZ(shift + shake * 6));
    // antenna: a damped rod pushed by the apparent wind and shaken by the road
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw), wx = (st.wind?.[0] ?? 0) - car.vx, wz = (st.wind?.[1] ?? 0) - car.vz, ax = wx * c - wz * s, az = wx * s + wz * c, sp = Math.hypot(ax, az), gust = 1 + (st.gust || 0) * 0.5 * Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.41 + 1);
    const tx = ax * sp * 0.00006 * gust, tz = az * sp * 0.00006 * gust, flutter = sp * 0.04; const steps = 4, h = Math.min(dt, 0.05) / steps;
    for (let i = 0; i < steps; i++) { const tt = ctx.time + i * h; whip.vx += ((tx - whip.x) * 900 - whip.vx * 5 + flutter * Math.sin(tt * 31.0) - car.accel[0] * 0.6) * h; whip.vz += ((tz - whip.z) * 900 - whip.vz * 5 + flutter * Math.sin(tt * 27.3 + 1) + car.accel[1] * 0.8) * h; whip.x += whip.vx * h; whip.z += whip.vz * h; }
    uWhip.value.set(clamp(whip.x, -0.4, 0.4), clamp(whip.z, -0.4, 0.4));
    gauges.update(dt); radio.update(dt); mirrors.update(dt, vib); if (outside) outside(dt); const planes = viewPlanes(ctx.camera, truck); for (const v of views) v.aim(planes);
  }
  ctx.bus.on('start', () => { wet = -1; gauges.resync(); radio.resync(); });
  return { update, mirrors: MIRRORS, prewarm: () => Promise.all([relief, baked]) };
}
