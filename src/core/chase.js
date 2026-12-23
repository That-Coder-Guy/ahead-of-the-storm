// The camera outside: it follows the truck at a few metres and circles it with the mouse. Whatever it looks at it looks past the truck, so the road and the storm stay in view.
import { groundHeight, surfaceAt } from './world.js';

const REACH = 7.4, NEAREST = 3.6, AIM = [0, 1.55, 0.35];  // metres from the aim, at most and at least; the aim, in the truck's own directions
const DOWN = -0.125, LIFT = 0.075;                       // rad. The camera stands above the aim, but looks out over it: the truck sits low in the picture and the sky gets the upper half
const GRASS = 0.75, NEAR = 0.6;                          // metres: the lens keeps above tall grass; the camera's near plane
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), near = a => Math.atan2(Math.sin(a), Math.cos(a)), WIDE = Math.tan(31 * Math.PI / 180);

export function createChase(ctx) {
  const { car, camera } = ctx; let fresh = true, heading = 0, y = 0, lag = 0, shake = 0, room = 1, low = 0; ctx.bus.on('crash', e => { shake = Math.min(1, e.speed / 26); }); ctx.bus.on('reset', () => { fresh = true; });
  /** Something solid within r metres that the camera must not stand in or behind. Vehicles go by: traffic.js leaves out the one the lens is in */
  const solid = (x, z, r) => { if (car.collide) for (const o of car.collide(x, z, r)) if (o.type === 'hard' && !String(o.id).startsWith('vehicle:')) return true; return false; };
  /** Share of the way from the aim back to the camera that is free */
  function clear(ax, az, dx, dz, reach) {
    if (!solid(ax + dx * reach / 2, az + dz * reach / 2, reach / 2 + 0.6)) return 1;
    for (let r = Math.min(NEAREST, reach); ; r += 0.6) { const q = Math.min(r, reach); if (solid(ax + dx * q, az + dz * q, 0.6)) return Math.max(NEAREST, r - 0.6) / Math.max(reach, NEAREST); if (r >= reach) return 1; }
  }
  return {
    /** Take the place behind the truck at once */
    cut() { fresh = true; },
    /** yaw, pitch: how far the player looks aside. back: from ahead of the truck, looking back. Returns [yaw, pitch] of the camera against the truck */
    update(dt, yaw, pitch, back) {
      const first = fresh; if (fresh) { fresh = false; heading = car.yaw; y = car.y; lag = shake = 0; }
      heading += near(car.yaw - heading) * (1 - Math.exp(-dt * 4.5)); y += (car.y - y) * (1 - Math.exp(-dt * 9)); // it swings round after the truck, and does not share the bumps
      const pull = clamp(car.accel[2] * 0.09, -0.5, 0.45); lag += (pull - lag) * (1 - Math.exp(-dt * 2.2)); shake *= Math.exp(-dt * 3.5); // falls behind under gas, closes up on the brakes
      const half = Math.tan(ctx.settings.fov * Math.PI / 360), far = (REACH + lag) * Math.sqrt(WIDE / half) * Math.max(1, 0.68 / camera.aspect); // a wide lens goes closer; an upright screen needs more room
      const a = heading + yaw + (back ? Math.PI : 0), tilt = clamp(DOWN + pitch, -1.35, 0.75), s = Math.sin(car.yaw), c = Math.cos(car.yaw), dx = Math.sin(a), dz = Math.cos(a), ax = car.x + s * AIM[2], az = car.z + c * AIM[2];
      const free = clear(ax, az, dx, dz, far * Math.cos(tilt)); room = first ? free : room + (free - room) * (1 - Math.exp(-dt * (free < room ? 14 : 1.6))); // quick to step out of a wall, slow to go back
      const reach = far * room, x = ax + dx * reach * Math.cos(tilt), z = az + dz * reach * Math.cos(tilt), over = NEAR * half + 0.12 + (surfaceAt(x, z) === 'grass' ? GRASS : 0); low = first ? over : low + (over - low) * (1 - Math.exp(-dt * 6));
      const h = Math.max(y + AIM[1] - Math.sin(tilt) * reach, groundHeight(x, z) + low); // held up by the ground it goes on looking where the player looks
      camera.position.set(x - ctx.origin.x, h, z - ctx.origin.z);
      const k = shake * shake * 0.03; camera.rotation.set(tilt + LIFT + k * Math.sin(ctx.time * 41), a + k * Math.sin(ctx.time * 33 + 1), 0, 'YXZ'); return [near(a - car.yaw), tilt + LIFT];
    },
  };
}
