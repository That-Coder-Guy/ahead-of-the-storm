// The measurements of the truck: a 1997 Chevrolet C1500 Work Truck, regular cab, 8-foot bed. Everything that has to line up reads them here.
// Truck space: origin on the centre line at road level, −Z forward, +X right, +Y up, metres, body level. The front axle is at z −1.550.
// How the body sits on its springs (RAKE) is in the truck matrix, not in these numbers: see core/view.js.
export const EYE = [-0.431, 1.470, 0.036];           // driver's eye point
export const LEAN = [0.28, 0.03, -0.15];             // how far it moves when he looks back: clear of his own head restraint, over the middle of the bench
export const WHEEL = { center: [-0.431, 1.227, -0.402], radius: 0.179, tilt: 0.44 }; // steering wheel: centre line of the rim, whose tube is 0.0295 thick; tilt = radians the top leans away from the driver
export const DASH = { topY: 1.335, frontZ: -1.13, backZ: -0.66, halfWidth: 0.80 };   // topY = the rear edge ("brow"), the highest line; from there the pad falls forward to y 1.255 at the glass
export const HOOD = { startZ: -1.213, endZ: -2.354, y: 1.253, noseY: 1.041, halfWidth: 0.80, halfWidthRear: 0.846 }; // noseY = front lip; the crest before it is at y 1.098, z −2.29
export const ROOF = { y: 1.787, frontZ: -0.56, backZ: 0.31, halfWidth: 0.682, liner: 1.752 };   // outer skin; liner = headliner over the seat
export const MIRROR = { center: [0, 1.590, -0.585], w: 0.232, h: 0.055, look: [0, -0.0523, 0.9986] }; // interior mirror, the glass. look = what the driver sees in its middle: straight back, 3° down
export const SIDE_MIRROR = { x: 1.090, y: 1.220, z: -0.70, w: 0.190, h: 0.125 };     // ±x, the glass. The housing spans x .970..1.197, y 1.145..1.297 and is .13 deep
export const TAIL_LAMP = [0.86, 0.995, 2.97];         // ± x: middle of the lens
export const HEADLAMPS = [[-0.715, 0.897, -2.25], [0.715, 0.897, -2.25]];

export const AXLES = { front: -1.550, rear: 1.790 };
export const RAKE = 0.026;                           // the empty truck stands this much nose-down, radians
export const WHEELS = { trackF: 0.808, trackR: 0.821, rDrawn: 0.367, rRoll: 0.355, hubY: 0.345, width: 0.235 }; // half tracks; hubY above the road, not in truck space
export const BODY = { nose: -2.448, tail: 2.970, bumper: 3.109, halfWidth: 0.970 };  // tail: the closed tailgate; bumper: the step behind it
export const BELT = { y0: 1.144, z0: -0.895, y1: 1.163, z1: 0.168, xOuter: 0.911, xGlass: 0.890 }; // lower edge of the side window, front to rear
export const DOOR = { frontZ: -0.970, rearZ: 0.244, rearZTop: 0.205, bottomY: 0.420, topY: 1.747 };
export const CAB = { backZ: 0.370, widest: 0.970, widestY: 0.809, rockerY: 0.387, floorY: 0.523 };
export const REAR_WINDOW = { y0: 1.294, y1: 1.684, half0: 0.762, half1: 0.625, z0: 0.362, z1: 0.320, r: 0.04 }; // a trapezoid that leans forward; r = corner radius
export const BED = { x: 0.822, z0: 0.445, z1: 2.886, floor: 0.733, rim: 1.223, outerFront: 0.400, outerRear: 2.970 };
export const CLUSTER = { hub: [-0.425, 1.190, -0.745], lean: 0.42, U: 0.0653 };      // centre of the speedometer; lean = radians the face leans, top forward; U = the unit of its drawing, m
export const HPOINT = [-0.431, 0.845, -0.019];       // the driver's hip
export const ANTENNA = { base: [0.85, 1.205, -1.18], length: 0.787 };

/** Side window: outer edge of the black moulding, [z, y] around from the front lower corner. In front of z SIDE_GLASS_Z it is a black plate, the foot of the mirror. */
export const SIDE_WINDOW = [[-0.895, 1.144], [-0.830, 1.245], [-0.782, 1.307], [-0.650, 1.440], [-0.550, 1.537], [-0.450, 1.625], [-0.400, 1.660], [-0.310, 1.678], [-0.150, 1.688], [0.050, 1.692], [0.154, 1.667], [0.177, 1.405], [0.184, 1.280], [0.168, 1.163]];
export const SIDE_GLASS_Z = -0.782;
/** Half width of the outer skin by height, [y, x]: door and cab side from the rocker to the roof */
export const SIDE_SKIN = [[0.381, 0.802], [0.388, 0.834], [0.405, 0.874], [0.431, 0.906], [0.474, 0.930], [0.504, 0.940], [0.533, 0.950], [0.585, 0.960], [0.647, 0.965], [0.707, 0.965], [0.757, 0.968], [0.809, 0.970], [0.872, 0.969], [0.934, 0.964], [0.992, 0.958], [1.049, 0.948], [1.095, 0.934], [1.141, 0.918], [1.163, 0.911], [1.254, 0.891], [1.344, 0.867], [1.433, 0.838], [1.520, 0.804], [1.606, 0.767], [1.701, 0.719], [1.729, 0.699], [1.742, 0.682]];
/** The same for the side glass */
export const SIDE_GLASS = [[1.163, 0.890], [1.254, 0.871], [1.344, 0.847], [1.433, 0.818], [1.520, 0.784], [1.606, 0.747], [1.701, 0.699]];

/** Straight lines between [x, y] points in rising order of x; beyond the ends the last piece goes on when `extend` is set, else the end value holds. */
export const table = (pts, extend = false) => x => { let i = 1; while (i < pts.length - 1 && x > pts[i][0]) i++; const [a, b] = [pts[i - 1], pts[i]], t = (x - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * (extend ? t : Math.min(1, Math.max(0, t))); };
export const sideGlassX = table(SIDE_GLASS, true), sideSkinX = table(SIDE_SKIN);

/** The top of the dash falls forward from the brow to the glass */
export const padY = z => DASH.topY + (z - DASH.backZ) * 0.17;
/** The folded road map that lies on it: middle, how far it is turned, size. Its reflection in the windshield is worked out in glass-shade.js */
export const MAP = { x: 0.56, z: -0.93, turn: 0.22, w: 0.225, h: 0.105 };

/** Windshield. u 0 = driver's edge .. 1; v 0 = cowl .. 1 = roof. Fits the GM drawing to about 3 mm. Its twin in GLSL: glass-geometry.js */
export function windshieldPoint(u, v) {
  const s = u * 2 - 1, k = s * s, k3 = k * k * k, b = 0.04 * v * (1 - v);
  return [
    s * (0.842 - 0.152 * v),
    1.248 + 0.457 * v - (1 - v) * 0.033 * Math.pow(Math.abs(s), 2.6) - v * 0.029 * k + 0.777 * b,
    -1.133 + 0.565 * v + (1 - v) * (0.1264 * k + 0.0416 * k3) + v * (0.0531 * k + 0.0299 * k3) - 0.629 * b,
  ];
}
/** Unrolled width and height, for uv → metres. The true arc width is 1.737 at v 0, 1.567 at v .5 and 1.399 at v 1 */
export const GLASS_SIZE = [1.57, 0.72];

/** Wipers. A blade is the straight segment pivot + offset·n(t) + s·d(t), s in [r0, r1], with d = (cos t, sin t), n = (−sin t, cos t) and
 *  t = park + sweep·phase; r0 and r1 hold when parked (bladeEnds in glass-wipers.js has them for other angles), in metres on the unrolled glass (uv·GLASS_SIZE). pivot in uv. They park pointing at the passenger's side. */
export const WIPERS = [
  { pivot: [0.117, -0.054], offset: 0.126, r0: 0.208, r1: 0.645, park: 0.062, sweep: 1.40 },
  { pivot: [0.558, -0.062], offset: 0.138, r0: 0.228, r1: 0.642, park: -0.055, sweep: 1.40 },
];
