// The truck from outside. So far: a plain body for its shadow on the world, and the skins that keep the sun out of the cab.
import { AXLES, BED, BODY, RAKE, REAR_WINDOW, SIDE_MIRROR, WHEELS, sideSkinX, windshieldPoint } from '../core/dims.js';
import { HOOD_PROFILE, ARCH_FRONT, ARCH_REAR, cabBackZ, roofY } from '../core/body-lines.js';
import { grid, facing, fillet, plate, roundBox, tube, lathe, at, lerp, clamp, warp } from './cockpit-geo.js';
import { windowBack } from './glass-geometry.js';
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

/** Casts the truck's shadow on road, grass and rain. The wheels stand on the road, not on the body, which leans over them. */
export function buildShadowBody(S) {
  // the rear arch stops under the floor of the bed: its crown lies above it, and an outline that crosses itself throws scales of shadow over the floor
  const side = [[-2.440, 0.455], [BODY.nose, 0.60], [-2.366, 0.70], ...HOOD_PROFILE.filter((_, i) => i % 2 === 0).map(([z, y]) => [z, y - 0.01]), [-1.10, 1.200], [0.372, 1.163], [0.374, 0.72], [2.952, 0.72], [2.95, 0.60], [2.858, 0.452], ...ARCH_REAR.filter(([, y]) => y < 0.70).reverse(), ...ARCH_FRONT.slice().reverse(), [-2.002, 0.314], [-2.317, 0.326]];
  S.add(plate(side.map(([z, y]) => [-z, y]), [], { depth: 1.86, bevel: 0.06, seg: 2, max: 9, back: true }), PAL.paint, at(0.93, 0, 0, 0, Math.PI / 2));
  S.add(roundBox(1.38, 0.05, 0.80, 0.02, { n: 2 }), PAL.paint, at(0, 1.755, -0.08));
  for (const s of [-1, 1]) {
    S.add(tube([[s * 0.86, 1.18, -0.93], [s * 0.70, 1.74, -0.42]], 0.045, { n: 4, m: 6 }), PAL.paint);
    S.add(roundBox(0.05, 0.60, 0.17, 0.02, { n: 2, deform: p => [p[0] + s * (0.80 - p[1] * 0.33), p[1] + 1.45, p[2] + 0.27 - p[1] * 0.09] }), PAL.paint);
    S.add(roundBox(0.227, 0.152, 0.13, 0.04, { n: 1 }), PAL.mirrorShell, at(s * SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z - 0.06, 0, -s * 0.2)); S.add(roundBox(0.14, 0.08, 0.07, 0.02, { n: 1 }), PAL.mirrorShell, at(s * 0.935, 1.205, -0.775));
    S.add(roundBox(0.14, 0.50, BODY.tail - BED.outerFront, 0.03, { n: 1 }), PAL.paint, at(s * 0.895, BED.rim - 0.262, (BODY.tail + BED.outerFront) / 2));
    for (const [z, t] of [[AXLES.front, WHEELS.trackF], [AXLES.rear, WHEELS.trackR]]) S.add(lathe([[0, -0.115], [0.29, -0.115], [0.355, -0.09], [WHEELS.rDrawn, 0], [0.355, 0.09], [0.29, 0.115], [0, 0.115]], 28), PAL.tyre, at(s * t, WHEELS.hubY - z * RAKE, z, 0, Math.PI / 2));
  }
  S.add(roundBox(1.62, 0.50, 0.08, 0.02, { n: 1 }), PAL.paint, at(0, BED.rim - 0.262, 2.93)); S.add(roundBox(1.78, 0.17, 0.17, 0.02, { n: 1 }), PAL.bumper, at(0, 0.55, 3.02));
  S.add(roundBox(1.56, 0.12, 0.04, 0.01, { n: 1 }), PAL.paint, at(0, 1.23, 0.355)); S.add(roundBox(1.36, 0.08, 0.05, 0.02, { n: 1 }), PAL.paint, at(0, 1.725, 0.31));
}
