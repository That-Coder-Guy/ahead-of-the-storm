// The driver's head: sits in the cab, leans with the truck, looks into corners.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { EYE, HEADLAMPS, RAKE } from './dims.js';
import { SHIFT } from './vehicle.js';
import { PERIOD, MILE } from './world.js';

export function createView(ctx) {
  const { car, camera } = ctx;
  // Pose: how the car stands on the road, at its centre of gravity. The truck matrix, truck space → render space, adds what is fixed: the body sits
  // SHIFT behind that point and leans nose-down by RAKE. The driver's head, the lamps and the road go by the pose; everything bolted on goes by the matrix.
  const pose = new THREE.Quaternion(), rake = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -RAKE);
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const head = new THREE.Vector3(), vel = new THREE.Vector3(); let back = 0, lead = 0, jolt = 0, joltT = 0; const p = ctx.params;
  ctx.bus.on('crash', e => { jolt = Math.min(1, e.speed / 26); joltT = 0; }); ctx.bus.on('reset', () => { jolt = 0; });
  const view = {
    look: [0, 0], pose,
    /** dt: seconds of driving (tiny while paused). realDt: seconds on the wall, so the driver can still turn his head */
    update(dt, realDt = dt) {
      const o = ctx.origin;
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
      const yaw = (p.yaw ?? 0) + ctx.input.lookX + lead + back * 2.75, pitch = (p.pitch ?? -0.035) + ctx.input.lookY; view.look[0] = yaw; view.look[1] = pitch;
      v.set(EYE[0] + head.x + Math.sin(yaw) * -0.05, EYE[1] + head.y, EYE[2] + head.z).applyMatrix4(ctx.truck.matrixWorld); camera.position.copy(v);
      const jk = jolt * jolt * Math.exp(-joltT * 2.2); // the head whips and settles after a hard hit
      e.set(pitch + head.y * 0.15 - jk * 0.20 * Math.cos(joltT * 17), yaw + jk * 0.10 * Math.sin(joltT * 13), -head.x * 0.25 + jk * 0.13 * Math.sin(joltT * 19)); q.setFromEuler(e); camera.quaternion.copy(pose).multiply(q); // level along the road, not along the hood
      if (p.cam) { const c = p.cam; camera.position.copy(ctx.truck.position); camera.position.x += c[0]; camera.position.y += c[1]; camera.position.z += c[2]; camera.rotation.set(p.pitch ?? 0, p.yaw ?? 0, 0, 'YXZ'); }
      camera.fov = ctx.settings.fov; camera.aspect = ctx.pipeline.width / ctx.pipeline.height; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      // shared uniforms that follow the truck
      U.uOrigin.value.set(o.x, ((o.z % PERIOD) + PERIOD) % PERIOD, ((o.z % MILE) + MILE) % MILE, 0);
      U.uCarPos.value.copy(ctx.truck.position); U.uCarFwd.value.set(-Math.sin(car.yaw), 0, -Math.cos(car.yaw));
      for (let i = 0; i < 2; i++) U.uHeadPos.value[i].fromArray(HEADLAMPS[i]).applyMatrix4(ctx.truck.matrixWorld);
      U.uHeadDir.value.set(0, 0, -1).applyQuaternion(pose); // aimed at the road, whatever the rake
      U.uTime.value = ctx.time;
    },
  };
  return view;
}
