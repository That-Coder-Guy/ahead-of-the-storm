// The camera outside: it follows the truck at a few metres and circles it with the mouse. Whatever it looks at it looks past the truck, so the road and the storm stay in view.
import { groundHeight } from './world.js';

const REACH = 7.4, AIM = [0, 1.55, 0.35], DOWN = -0.115; // metres from the aim; the aim, in the truck's own directions; where the camera looks by itself, rad
const LOW = 0.45;                                       // metres it keeps above the ground
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), near = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createChase(ctx) {
  const { car, camera } = ctx; let fresh = true, heading = 0, y = 0, lag = 0, shake = 0; ctx.bus.on('crash', e => { shake = Math.min(1, e.speed / 26); }); ctx.bus.on('reset', () => { fresh = true; });
  return {
    /** Take the place behind the truck at once */
    cut() { fresh = true; },
    /** yaw, pitch: how far the player looks aside. back: 0 behind the truck .. 1 ahead of it, looking back. Returns [yaw, pitch] of the camera against the truck */
    update(dt, yaw, pitch, back) {
      if (fresh) { fresh = false; heading = car.yaw; y = car.y; lag = shake = 0; }
      heading += near(car.yaw - heading) * (1 - Math.exp(-dt * 4.5)); y += (car.y - y) * (1 - Math.exp(-dt * 9)); // it swings round after the truck, and does not share the bumps
      const pull = clamp(car.accel[2] * 0.09, -0.5, 0.45); lag += (pull - lag) * (1 - Math.exp(-dt * 2.2)); shake *= Math.exp(-dt * 3.5); // falls behind under gas, closes up on the brakes
      const a = heading + yaw + back * Math.PI, tilt = clamp(DOWN + pitch, -1.35, 0.75), s = Math.sin(car.yaw), c = Math.cos(car.yaw), reach = (REACH + lag) * Math.cos(tilt);
      const ax = car.x + s * AIM[2], az = car.z + c * AIM[2], x = ax + Math.sin(a) * reach, z = az + Math.cos(a) * reach;
      let h = y + AIM[1] - Math.sin(tilt) * (REACH + lag); h = Math.max(h, groundHeight(x, z) + LOW); // held up by the ground it goes on looking where the player looks
      camera.position.set(x - ctx.origin.x, h, z - ctx.origin.z);
      const k = shake * shake * 0.03; camera.rotation.set(tilt + k * Math.sin(ctx.time * 41), a + k * Math.sin(ctx.time * 33 + 1), 0, 'YXZ'); return [near(a - car.yaw), tilt];
    },
  };
}
