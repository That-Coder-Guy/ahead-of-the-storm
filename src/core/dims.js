// Shared cab dimensions so the interior, the glass, the wipers and the camera all line up.
// Truck space: origin on the ground under the truck centre, −Z forward, +X right, +Y up. Metres. Left-hand drive.
export const EYE = [-0.40, 1.53, 0.06];              // driver's eye point
export const WHEEL = { center: [-0.40, 1.13, -0.50], radius: 0.19, tilt: 0.42 }; // steering wheel; tilt = radians the top leans away from the driver
export const DASH = { topY: 1.135, frontZ: -0.98, backZ: -0.60, halfWidth: 0.76 };
export const HOOD = { startZ: -1.12, endZ: -2.55, y: 1.10, noseY: 1.02, halfWidth: 0.80 };
export const ROOF = { y: 1.80, frontZ: -0.38, backZ: 0.72, halfWidth: 0.66 };
export const MIRROR = { center: [0.0, 1.655, -0.44], w: 0.25, h: 0.062 };        // interior mirror, aimed at the driver
export const SIDE_MIRROR = { x: 1.06, y: 1.26, z: -0.72, w: 0.17, h: 0.20 };     // ±x
export const HEADLAMPS = [[-0.72, 0.86, -2.62], [0.72, 0.86, -2.62]];

/** Windshield surface. u: 0 = driver's (left) edge → 1 = right edge; v: 0 = cowl → 1 = roof. Returns [x, y, z]. */
export function windshieldPoint(u, v) {
  const s = u * 2 - 1, half = 0.80 + (0.665 - 0.80) * v;
  const bow = (1 - s * s);                          // curves forward in the middle
  return [s * half, 1.115 + (1.775 - 1.115) * v - 0.012 * (1 - bow) * v, -0.98 + 0.60 * v + 0.075 * (1 - bow) - 0.03 * Math.sin(v * Math.PI)];
}
/** Two wipers, parked low, both sweeping toward the driver's side (tandem). pivot in windshield uv. */
export const WIPERS = [
  { pivot: [0.10, -0.045], length: 0.56, park: 0.10, sweep: 1.62 },   // angles in radians from the +u direction in the unrolled glass plane (metres)
  { pivot: [0.52, -0.045], length: 0.52, park: 0.10, sweep: 1.62 },
];
export const GLASS_SIZE = [1.47, 0.89];             // approximate unrolled width and height in metres, for uv → metres
