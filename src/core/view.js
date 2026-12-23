// The driver's head: sits in the cab, leans with the truck, looks into corners.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { EYE, LEAN, HEADLAMPS, RAKE } from './dims.js';
import { SHIFT } from './vehicle.js';
import { PERIOD, MILE } from './world.js';
import { createChase } from './chase.js';

// One headlamp, a rectangular sealed beam H6054: 65 W high, 35 W low, one filament at a time. [strength in 1000 candela, middle right, width, middle up, height] of
// four lobes exp(-((h - m)/w)²), h and v sines of the angles. Fitted to the legal limits for this type (FMVSS 108, type B) within 3 % of the longer formula they were worked out with.
const LOW = [[13.18, 4.28, 3.27, 0.102], [0.0387, 0.0098, 0.0009, 0], [0.0651, 0.1674, 0.3981, 0.688], [-0.0293, -0.0424, -0.0562, -0.004], [0.0225, 0.0304, 0.0498, 0.217]];
const HIGH = [[32.36, 10.03, 2.07, 0.12], [0, 0, 0, 0], [0.0617, 0.1413, 0.3801, 0.688], [-0.0018, -0.0077, -0.0304, -0.004], [0.0366, 0.0494, 0.0688, 0.217]];
const PEAK = 19.3, HOT = 300, GLASS = [1, 0.68, 0.42]; // 1000 candela where the low beam is brightest; what that is in units of the scene at night, at 1 m; colour, 3100 K to an eye half used to it
const TAIL = 0.012, STOP = 0.110, BACK = 0.180; // tail lamp, stop or turn lamp, reversing lamp straight behind, 1000 candela
/** The lamps by the hour. The night of the game is lifted several hundred times over a real one so that it can be driven in, and the lamps with it; by day they are what they are, 40 times weaker. */
const lampGain = dark => HOT * 40 ** (dark - 1), ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How far the light, not the clock, is on its way to night, 0..1: from sunset on, and under a storm from the hour before it, dry shelf cloud included */
const darkness = (y, storm) => Math.max(1 - ss(-0.17, 0, y), 0.85 * storm.strength * ss(-2800, -300, storm.s) * (1 - ss(12000, 19000, storm.s)) * (1 - ss(-0.02, 0.12, y)));
function setBeam(on, dark) {
  const k = Math.min(1, Math.max(0, on - 1)), B = U.uBeam.value; for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) { const a = LOW[r][i], b = HIGH[r][i]; B[r].setComponent(i, r === 0 ? (a + (b - a) * k) * Math.min(1, on) / PEAK : r === 2 || r === 4 ? 1 / (a + (b - a) * k) : a + (b - a) * k); }
  const g = lampGain(dark); U.uLamp.value.set(GLASS[0] * g, GLASS[1] * g, GLASS[2] * g, 0.68 * (1 - k)); return g / PEAK;
}

export function createView(ctx) {
  const { car, camera } = ctx;
  // Pose: how the car stands on the road, at its centre of gravity. The truck matrix, truck space → render space, adds what is fixed: the body sits
  // SHIFT behind that point and leans nose-down by RAKE. The driver's head, the lamps and the road go by the pose; everything bolted on goes by the matrix.
  const pose = new THREE.Quaternion(), rake = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -RAKE);
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const head = new THREE.Vector3(), vel = new THREE.Vector3(); const lit = [0, 0, 0]; let back = 0, lead = 0, jolt = 0, joltT = 0; const p = ctx.params;
  ctx.bus.on('crash', e => { jolt = Math.min(1, e.speed / 26); joltT = 0; }); ctx.bus.on('reset', () => { jolt = 0; });
  const chase = createChase(ctx); let asked = false; const truck = () => ctx.modules.cockpit?.exterior;
  const view = {
    look: [0, 0], pose, outside: false,
    /** In the seat or behind the truck. The parts seen only from outside may have to be built first: update() makes the cut when they are there */
    async goOutside(on = !asked) {
      if (on && !truck()) return; asked = on; ctx.bus.emit('control', { name: 'view', value: on ? 'outside' : 'inside' });
      if (on) try { await truck().prepare(); } catch (e) { console.warn('view from outside:', e); asked = false; ctx.bus.emit('control', { name: 'view', value: 'failed' }); }
    },
    /** dt: seconds of driving (tiny while paused). realDt: seconds on the wall, so the driver can still turn his head */
    update(dt, realDt = dt) {
      const o = ctx.origin, now = asked && truck().ready;
      if (now !== view.outside) { view.outside = ctx.pipeline.outside = now; truck().show(now); ctx.input.lookX = ctx.input.lookY = back = lead = 0; chase.cut(); ctx.bus.emit('snapExposure'); }
      pose.setFromEuler(e.set(car.pitch, car.yaw, -car.roll));
      ctx.truck.position.set(0, 0, SHIFT).applyQuaternion(pose); ctx.truck.position.x += car.x - o.x; ctx.truck.position.y += car.y; ctx.truck.position.z += car.z - o.z;
      ctx.truck.quaternion.copy(pose).multiply(rake); ctx.truck.updateMatrixWorld(true);
      ctx.truckExterior.position.copy(ctx.truck.position); ctx.truckExterior.quaternion.copy(ctx.truck.quaternion);
      // head on a damped spring, pushed around by what the body feels
      const a = car.accel; const n = 4; const h = Math.min(dt, 0.05) / n;
      for (let i = 0; i < n; i++) {
        vel.x += (-a[0] * 0.55 - head.x * 160 - vel.x * 17) * h; vel.y += (-a[1] * 0.8 - head.y * 190 - vel.y * 15) * h; vel.z += (a[2] * 0.55 - head.z * 150 - vel.z * 17) * h;
        head.addScaledVector(vel, h);
      }
      const reach = 0.07 + 0.11 * jolt; head.clampScalar(-reach, reach); joltT += dt; jolt *= Math.exp(-dt * 1.7);
      back += ((ctx.input.lookBack ? 1 : 0) - back) * (1 - Math.exp(-realDt * 9)); lead += (car.steer * 0.55 - lead) * (1 - Math.exp(-dt * 3));
      const yaw = (p.yaw ?? 0) + ctx.input.lookX + lead - back * 2.85, pitch = (p.pitch ?? -0.035) + ctx.input.lookY - back * 0.065; view.look[0] = yaw; view.look[1] = pitch;
      if (view.outside) [view.look[0], view.look[1]] = chase.update(dt, ctx.input.lookX, ctx.input.lookY, ctx.input.lookBack); else {
      const lean = ss(1.2, 2.5, Math.abs(yaw)); // over the shoulder the driver leans to the middle of the cab, or he would see nothing but his head restraint
      v.set(EYE[0] + head.x + Math.sin(yaw) * -0.05 * (1 - lean) + LEAN[0] * lean, EYE[1] + head.y + LEAN[1] * lean, EYE[2] + head.z + LEAN[2] * lean).applyMatrix4(ctx.truck.matrixWorld); camera.position.copy(v);
      const jk = jolt * jolt * Math.exp(-joltT * 2.2); // the head whips and settles after a hard hit
      e.set(pitch + head.y * 0.15 - jk * 0.20 * Math.cos(joltT * 17), yaw + jk * 0.10 * Math.sin(joltT * 13), -head.x * 0.25 + jk * 0.13 * Math.sin(joltT * 19)); q.setFromEuler(e); camera.quaternion.copy(pose).multiply(q); // level along the road, not along the hood
      }
      if (p.cam) { const c = p.cam; camera.position.copy(ctx.truck.position); camera.position.x += c[0]; camera.position.y += c[1]; camera.position.z += c[2]; camera.rotation.set(p.pitch ?? 0, p.yaw ?? 0, 0, 'YXZ'); }
      camera.fov = ctx.settings.fov; camera.aspect = ctx.pipeline.width / ctx.pipeline.height; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      // shared uniforms that follow the truck
      U.uOrigin.value.set(o.x, ((o.z % PERIOD) + PERIOD) % PERIOD, ((o.z % MILE) + MILE) % MILE, 0);
      U.uCarPos.value.copy(ctx.truck.position); U.uCarFwd.value.set(-Math.sin(car.yaw), 0, -Math.cos(car.yaw));
      for (let i = 0; i < 2; i++) U.uHeadPos.value[i].fromArray(HEADLAMPS[i]).applyMatrix4(ctx.truck.matrixWorld);
      U.uHeadDir.value.set(0, 0, -1).applyQuaternion(pose); // aimed at the road, whatever the rake
      const unit = setBeam(U.uHeadlight.value, darkness(U.uSunDir.value.y, ctx.storm)), stop = Math.min(1, car.brake * 4), blink = car.signal && Math.sin(ctx.time * 6.2832 * 1.45) > 0 ? 1 : 0, bulb = 1 - Math.exp(-dt * 22); // stop and turn share a filament
      lit[0] += ((car.signal === -1 ? blink : stop) - lit[0]) * bulb; lit[1] += ((car.signal === 1 ? blink : stop) - lit[1]) * bulb; lit[2] += ((car.gear < 0 ? 1 : 0) - lit[2]) * bulb; const tail = car.lights ? TAIL : 0;
      U.uTailLight.value.set((tail + STOP * lit[0]) * unit, (tail + STOP * lit[1]) * unit, BACK * lit[2] * unit); U.uTime.value = ctx.time;
    },
  };
  return view;
}
