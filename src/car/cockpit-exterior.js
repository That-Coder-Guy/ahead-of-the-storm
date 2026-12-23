// The truck from outside, as far as every ride needs it: the skins that keep the sun out of the cab, and the body that casts its shadow on the world.
// What one sees of it standing beside it is in cockpit-tail.js.
import { AXLES, RAKE, REAR_WINDOW, SIDE_MIRROR, SIDE_WINDOW, WHEELS, sideSkinX, table, windshieldPoint } from '../core/dims.js';
import { ARCH_FRONT, ARCH_REAR, cabBackZ, gapX, gapY, hoodLipZ, hoodY, roofY } from '../core/body-lines.js';
import { grid, facing, fillet, plate, roundBox, tube, lathe, at, lerp, clamp, warp } from './cockpit-geo.js';
import { windowBack } from './glass-geometry.js';
import { bedSkin, corner, cornerEnds, hemFront, hemRear, rearZ } from './cockpit-tail-shape.js';
import { PAL } from './cockpit-palette.js';

/** Roof, doors, corners, back and underside of the cab. They stand in the cockpit's scene: they shade the cab, and the driver sees the odd edge of them. */
export function buildSkins(X) {
  X.add(facing(grid(32, 18, (u, v) => { const x = lerp(-0.719, 0.719, u), zf = windshieldPoint(clamp(x / 1.38 + 0.5), 1)[2] - 0.004, z = lerp(zf, 0.312, v); return [x, roofY(x, z), z]; }), [0, 9, 0.2]), PAL.paintTop);
  for (const s of [-1, 1]) {
    X.add(facing(grid(16, 16, (u, v) => { const y = lerp(0.40, 1.163, v); return [s * sideSkinX(y), y, lerp(-0.925, cabBackZ(y), u)]; }), [s * 5, 1, 0]), PAL.paint);
    X.add(facing(grid(4, 14, (u, v) => { const y = lerp(1.163, 1.715, v); return [s * sideSkinX(y), y, lerp(windowBack(y) + 0.004, cabBackZ(y), u)]; }), [s * 5, 1, 0]), PAL.paint);
  }
  const W = REAR_WINDOW, out = [0.42, 0.809, 1.05, 1.163, 1.344, 1.52, 1.701, 1.742].map(y => [sideSkinX(y), y]), hole = fillet([[-W.half0, W.y0, W.r], [W.half0, W.y0, W.r], [W.half1, W.y1, W.r], [-W.half1, W.y1, W.r]], { seg: 4 });
  X.add(facing(warp(plate([...out, ...out.map(([x, y]) => [-x, y]).reverse()], [hole], { depth: 0.010, bevel: 0.002, seg: 1, max: 0.2 }), (x, y, z) => [x, y, cabBackZ(y) + z]), [0, 1, 5]), PAL.paint);
  X.add(facing(grid(6, 6, (u, v) => [lerp(-0.90, 0.90, u), 0.42, lerp(-1.05, 0.36, v)]), [0, -5, 0]), PAL.gap);
}

/** Casts the truck's shadow on road, grass, rain and on itself: single sheets, about a centimetre inside the skin one sees. Open where there is glass,
 *  closed under the bed and the seats, cut out round the wheels, which stand on the road and not on the body that leans over them. */
export function buildShadowBody(S) {
  const add = (nu, nv, f) => S.add(grid(nu, nv, f), PAL.paint), IN = 0.010, both = f => { f(-1); f(1); };
  const low = z => (z < -1.55 ? lerp(0.33, 0.455, clamp((z + 2.17) / 0.18)) : 0.39), archF = table(ARCH_FRONT), flank = table([[-2.18, 0.880], [-2.10, 0.893], [-1.70, 0.933], [-1.30, 0.957], [-1.0, 0.970]]), base = x => windshieldPoint(clamp(x / 1.684 + 0.5), 0);
  // hood back to the glass; the front in its shallow V: lip, lamps and grille, bumper, valance
  add(12, 10, (u, v) => { const x = lerp(-0.846, 0.846, u), z = lerp(hoodLipZ(Math.abs(x)) + 0.012, base(x)[2], v); return [x, Math.min(hoodY(x, z), v > 0.95 ? base(x)[1] : 9) - IN, z]; });
  const nose = [[1.035, 0.012], [0.96, 0.006], [0.70, 0.0], [0.665, -0.075], [0.50, -0.075], [0.46, -0.03], [0.335, 0.02]]; add(12, nose.length - 1, (u, v, i, j) => { const x = lerp(-0.880, 0.880, u); return [x, nose[j][0], hoodLipZ(Math.abs(x)) + nose[j][1]]; });
  both(s => {
    // fender and cab: columns through the points of the arch; the last row turns in over the shoulder of the fender
    const zs = [-2.178, -2.09, ...ARCH_FRONT.map(p => p[0]), -1.0, -0.5, 0, 0.364], row = [0, 0.35, 0.65, 0.84, 0.95, 1], W = SIDE_WINDOW.length;
    add(zs.length - 1, 5, (u, v, i, j) => { const z = zs[i], top = z < -0.99 ? gapY(z) : 1.163, y = lerp(z > -1.992 && z < -1.067 ? archF(z) : low(z), top, row[j]); return [s * (z < -0.99 && j === 5 ? gapX(z) : sideSkinX(z < -0.99 ? y - (top - 1.163) : y) * flank(z) / 0.970 - IN), y - (j === 5 ? IN : 0), z]; });
    // round the side window: pillars and the edge of the roof
    const rim = [[-0.99, 1.150], ...[0.08, 0.2, 0.42, 0.62, 0.85].map(v => { const p = windshieldPoint(1, v); return [p[2], p[1]]; }), [-0.44, 1.715], [-0.31, 1.738], [-0.15, 1.742], [0.05, 1.742], [0.31, 1.735], [0.350, 1.405], [0.362, 1.28], [0.366, 1.150]];
    add(W - 1, 1, (u, v, i, j) => { const [z, y] = j ? rim[i] : SIDE_WINDOW[i]; return [s * (sideSkinX(y) - IN), y, z]; });
    // bed: side with its arch, round the corner to the gate; over the rail and down into the bed; the wheel house
    const back = [0, 0.25, 0.5, 0.75, 1], bz = [0.41, 0.85, ...ARCH_REAR.map(p => p[0]), 2.45, 2.65], archR = table(ARCH_REAR), rows = [0, 0.3, 0.6, 0.85, 1];
    add(bz.length + back.length - 1, 5, (u, v, i, j) => {
      const z = bz[i], [flat, bend] = cornerEnds(0.95), hem = z ? (z > 1.283 && z < 2.267 ? archR(z) : z < 1.3 ? hemFront(z) : hemRear(z)) : 0.455, y = lerp(hem, 1.211, rows[Math.min(j, 4)]);
      const p = z ? [bedSkin(z, y, true) - IN, y, z] : corner(lerp(bend, flat, back[i - bz.length]), y, -IN, true); return j < 5 ? [s * p[0], y, p[2]] : [s * 0.822, 1.211, Math.min(p[2], 2.87)];
    });
    const H = [[1.32, 0.72], [1.42, 0.862], [1.54, 0.968], [1.76, 0.982], [1.97, 0.982], [2.09, 0.885], [2.21, 0.72]]; add(6, 2, (u, v, i, j) => [s * (j < 2 ? 0.64 : 0.945), j ? H[i][1] : 0.72, H[i][0]]);
    S.add(roundBox(0.05, 0.10, 2.4, 0.01, { n: 1, seg: 1 }), PAL.frame, at(s * 0.546, 0.60, 1.70)); S.add(roundBox(0.06, 0.15, 1.7, 0.01, { n: 1, seg: 1 }), PAL.frame, at(s * 0.435, 0.42, -0.25));
    // mirror and its foot
    S.add(roundBox(0.220, 0.146, 0.120, 0.04, { n: 1, seg: 2 }), PAL.mirrorShell, at(s * SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z - 0.06, 0, -s * 0.2)); S.add(roundBox(0.14, 0.075, 0.065, 0.02, { n: 1, seg: 1 }), PAL.mirrorShell, at(s * 0.935, 1.205, -0.775));
    const tyre = [[0, -0.09], [0.200, -0.10], [0.30, -0.112], [0.350, -0.094], [WHEELS.rDrawn - 0.004, -0.06], [WHEELS.rDrawn - 0.004, 0.06], [0.350, 0.094], [0.30, 0.112], [0.205, 0.10], [0.200, -0.02]];   // hollow outside, or it would shade its own disc
    for (const [z, t] of [[AXLES.front, WHEELS.trackF], [AXLES.rear, WHEELS.trackR]]) S.add(lathe(tyre, 32), PAL.tyre, at(s * t, WHEELS.hubY - z * RAKE, z, 0, s * Math.PI / 2));
  });
  // roof; back of the cab round its window; floor, seat and bench are one lid; bulkhead, floor and gate of the bed
  add(8, 7, (u, v) => { const x = lerp(-0.710, 0.710, u), z = lerp(windshieldPoint(clamp(x / 1.38 + 0.5), 1)[2], 0.305, v); return [x, roofY(x, z) - IN, z]; });
  const R = REAR_WINDOW, wide = y => lerp(R.half0, R.half1, clamp((y - R.y0) / (R.y1 - R.y0))), wall = (y0, y1, n, f) => add(6, n, (u, v) => { const y = lerp(y0, y1, v); return [f(y, u), y, cabBackZ(y) - IN]; }), side = y => sideSkinX(y) - IN;
  wall(0.40, R.y0, 4, (y, u) => lerp(-side(y), side(y), u)); wall(R.y1, 1.745, 2, (y, u) => lerp(-side(y), side(y), u)); both(s => wall(R.y0, R.y1, 3, (y, u) => s * lerp(wide(y), side(y), u)));
  add(2, 1, (u, v) => [lerp(-0.93, 0.93, u), 0.50, lerp(-1.08, 0.355, v)]);
  add(4, 1, (u, v) => [lerp(-0.88, 0.88, u), lerp(0.71, 1.211, v), 0.425]); add(4, 4, (u, v) => [lerp(-0.945, 0.945, u), 0.718, lerp(0.42, 2.92, v)]); add(4, 4, (u, v) => { const y = lerp(0.61, 1.211, v); return [lerp(-0.80, 0.80, u), y, rearZ(y) - 0.018]; });
  S.add(roundBox(1.80, 0.165, 0.180, 0.02, { n: 1, seg: 1 }), PAL.bumper, at(0, 0.552, 3.008)); add(16, 1, (u, v, i, j) => [Math.cos(u * Math.PI * 2) * 0.35, 0.33 + 0.18 * v, 2.413 + Math.sin(u * Math.PI * 2) * 0.35]); add(8, 1, (u, v) => [lerp(-0.35, 0.35, u), 0.42, 2.413 + (v * 2 - 1) * 0.35 * Math.sqrt(Math.max(1 - (u * 2 - 1) ** 2, 0))]);
  S.add(tube([[-0.7, WHEELS.hubY - AXLES.rear * RAKE, AXLES.rear], [0.7, WHEELS.hubY - AXLES.rear * RAKE, AXLES.rear]], 0.05, { n: 1, m: 6, smoothPath: false }), PAL.axle); S.add(roundBox(0.55, 0.24, 1.9, 0.03, { n: 1, seg: 1 }), PAL.axle, at(-0.05, 0.47, -1.30)); S.add(roundBox(0.36, 0.25, 0.94, 0.03, { n: 1, seg: 1 }), PAL.airDam, at(-0.27, 0.535, 0.86));
}
