// The truck around the driver. Builds the cab, bakes how much sky every surface sees, and animates wheel, needles, mirrors and antenna.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { ANTENNA } from '../core/dims.js';
import { LAYER } from '../core/pipeline.js';
import { clamp, setDetail, geometry } from './cockpit-geo.js';
import { createDetailTexture } from './cockpit-detail.js';
import { createCabinMaterial, createBodyMaterial, createCabLight, C, SECTORS } from './cockpit-mat.js';
import { driverView, viewPlanes, beforeCockpit } from './cockpit-view.js';
import { bakeMaterials, bakeWindows } from './cockpit-bake.js';
import { through } from './cockpit-windows.js';
import { WHEEL_AT } from './cockpit-form.js';
import { MAP_POSE } from './cockpit-dash.js';
import { SHIFT_STEP } from './cockpit-wheel.js';
import { createGauges, gaugeMaterials } from './cockpit-gauges.js';
import { createRadio, radioMaterials } from './cockpit-radio.js';
import { createMirrors, MIRRORS } from './cockpit-mirror.js';
import { drawMap } from './cockpit-panel-print.js';
import { TOUCH, useTouch } from './cockpit-touch.js';

const WHIP = ANTENNA.length + 0.020;                    // tip of the antenna above its foot
let M, relief;

/** Everything that others can work on meanwhile: the driver compiles the programs, a worker draws the relief of the surfaces. (Two more have been building the truck since main.js asked for ctx.forms.) */
export function begin(ctx) {
  setDetail(ctx.quality.detail); const { texture, ready } = createDetailTexture(ctx.renderer); C.tDetail.value = texture; relief = ready; ready.catch(() => {});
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

export async function create(ctx) {
  if (!M) begin(ctx);
  const { truck, truckExterior, renderer, car } = ctx, targets = [], casters = [], { cabin: cabinMat, body: bodyMat, paint: paintMat, outside: outMat, mirrors } = M; beforeCockpit(ctx, createCabLight());
  const [cab, rest] = await Promise.all(ctx.forms), form = { parts: { ...cab.parts, ...rest.parts }, views: [...cab.views, ...rest.views] }, make = (name, mat, parent, matrix) => { const m = new THREE.Mesh(geometry(form.parts[name]), mat); m.frustumCulled = false; if (matrix) { m.matrixAutoUpdate = false; m.matrix.copy(matrix); } parent?.add(m); return m; };
  const breathe = () => new Promise(r => setTimeout(r, 0)); // let the loading bar move

  // ---- everything that never moves, in one buffer
  const cabin = make('cabin', cabinMat), cabinShade = make('cabinShade', cabinMat, truck), bodies = [make('paint', paintMat, truck), make('body', bodyMat, truck)]; for (const m of [cabinShade, ...bodies]) m.layers.set(31); // layer 31: casts shadows, never drawn
  const wheel = make('wheel', cabinMat, truck, WHEEL_AT), shifter = make('shifter', cabinMat, truck, WHEEL_AT);
  const { uWhip } = M.antenna.uniforms, antenna = make('antenna', M.antenna, truck); antenna.position.set(...ANTENNA.base);
  useTouch(rest.touch);
  // paper map lying on the dash in front of the passenger
  M.map.uniforms.tPrint.value = drawMap(renderer);
  const map = make('map', M.map, truck, MAP_POSE);
  await breathe();

  targets.push({ geometry: cabin.geometry }, { geometry: wheel.geometry, matrix: WHEEL_AT }, { geometry: shifter.geometry, matrix: WHEEL_AT }, { geometry: map.geometry, matrix: map.matrix.clone() });
  const gauges = createGauges(ctx, targets, M.gauges), radio = createRadio(ctx, targets, M.radio); mirrors.meshes.forEach(m => truck.add(m)); await breathe();

  // ---- sun shadows inside the cab
  for (const m of [cabinShade, ...bodies, wheel, shifter, map]) { ctx.shadows.add(m, { near: false, far: false, cabin: true }); casters.push({ geometry: m.geometry, matrix: m.matrixAutoUpdate ? undefined : m.matrix.clone() }); }
  const baked = bakeWindows(renderer, M.bake, targets, casters, { directions: ctx.quality.name === 'low' ? 256 : 448 }).then(w => C.uSecAvg.value.set(w)); baked.catch(() => {});

  // ---- what the driver sees of all that
  const views = [cabin, ...bodies].map((m, i) => driverView(form.views[i], m.geometry, m.material, truck, i ? -1 : -3));
  const wheelSeen = new THREE.Mesh(new THREE.BufferGeometry(), cabinMat); wheelSeen.geometry.attributes = wheel.geometry.attributes; wheelSeen.geometry.setIndex(rest.wheelSeen ? new THREE.BufferAttribute(rest.wheelSeen, 1) : wheel.geometry.index); wheelSeen.matrixAutoUpdate = wheelSeen.frustumCulled = false; wheelSeen.matrix = wheel.matrix; wheelSeen.renderOrder = -4; truck.add(wheelSeen); wheel.layers.disable(LAYER.MAIN);
  views.forEach((v, i) => ctx.pipeline.occlude(v.meshes, i > 0)); // the cabin, then the truck's body

  // ---- outside: shadow body (seen by the shadow maps only) and the bed (in the mirrors, and past the rear window when he looks over his shoulder; ahead it is culled)
  const shadowBody = make('shadow', outMat, truckExterior); shadowBody.layers.set(31); ctx.shadows.add(shadowBody, { near: true, far: true });
  const bed = make('bed', outMat, truckExterior); bed.geometry.computeBoundingSphere(); bed.frustumCulled = true; ctx.pipeline.rearCam.layers.enable(LAYER.MIRROR_ONLY);

  // ---- seen from outside: the whole truck (cockpit-outside.js), which the driver never sees and does not pay for. Fetched when somebody asks, or once the drive is under way, so that the key answers at once
  let whole = null, coming = null; const drivers = [...views.flatMap(v => v.meshes), wheelSeen, bodies[0], ...mirrors.meshes];
  const exterior = {
    get ready() { return !!whole; },
    prepare() {
      return coming ||= Promise.all([import('./cockpit-outside.js'), baked]).then(([f]) => f.createOutside(ctx, { cabin, body: bodies[1], wheel, mirrors: mirrors.meshes })).then(w => { w.group.visible = false; truck.add(w.group); w.group.traverse(m => { if (m.isMesh && !m.material.transparent) ctx.shadows.add(m, { near: false, far: false, cabin: true }); }); whole = w; }) // the sun shines in through the panes
        .catch(e => { coming = null; throw e; });
    },
    show(on) { whole.group.visible = on; for (const m of drivers) m.visible = !on; const glass = ctx.modules.glass?.group; if (glass) glass.visible = !on; bed.layers.set(on ? LAYER.MIRROR_ONLY : LAYER.MAIN); },
  };
  if (!ctx.test) ctx.bus.on('start', () => { setTimeout(() => exterior.prepare().catch(() => {}), 5000); });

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
    wheel.matrix.copy(WHEEL_AT).multiply(q.makeRotationZ(car.steeringWheel)); wheel.matrix.elements[13] += shake;
    const gear = -SHIFT_STEP * (car.gearName === 'R' ? 1 : ctx.state.mode === 'menu' ? 0 : 3); shift += (gear - shift) * (dt ? 1 - Math.exp(-dt * 9) : 1); shifter.matrix.copy(WHEEL_AT).multiply(q.makeRotationZ(shift + shake * 6));
    // antenna: a damped rod pushed by the apparent wind and shaken by the road
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw), wx = (st.wind?.[0] ?? 0) - car.vx, wz = (st.wind?.[1] ?? 0) - car.vz, ax = wx * c - wz * s, az = wx * s + wz * c, sp = Math.hypot(ax, az), gust = 1 + (st.gust || 0) * 0.5 * Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.41 + 1);
    const tx = ax * sp * 0.00006 * gust, tz = az * sp * 0.00006 * gust, flutter = sp * 0.04; const steps = 4, h = Math.min(dt, 0.05) / steps;
    for (let i = 0; i < steps; i++) { const tt = ctx.time + i * h; whip.vx += ((tx - whip.x) * 900 - whip.vx * 5 + flutter * Math.sin(tt * 31.0) - car.accel[0] * 0.6) * h; whip.vz += ((tz - whip.z) * 900 - whip.vz * 5 + flutter * Math.sin(tt * 27.3 + 1) + car.accel[1] * 0.8) * h; whip.x += whip.vx * h; whip.z += whip.vz * h; }
    uWhip.value.set(clamp(whip.x, -0.4, 0.4), clamp(whip.z, -0.4, 0.4));
    gauges.update(dt); radio.update(dt); mirrors.update(dt, vib); if (ctx.view.outside) whole.update(dt); else { const planes = viewPlanes(ctx.camera, truck); for (const v of views) v.aim(planes); }
  }
  ctx.bus.on('start', () => { wet = -1; gauges.resync(); radio.resync(); });
  return { update, exterior, mirrors: MIRRORS, prewarm: () => Promise.all([relief, baked]) };
}
