// Dashboard of the 1997 truck: one level pad from pillar to pillar; under it the pod with the dark recess for instruments and radio, the passenger's
// cave with the airbag door, the glove door between two upright vents, the knee panel, and the ends that curve to the pillars.
// Its shape is in cockpit-dash-form.js; here it is cut into the real panels. What is printed or lit: cockpit-gauges.js (dials), cockpit-radio.js (the rest).
import { CLUSTER, MAP, padY, windshieldPoint } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, lathe, tube, curve, cells, at, lerp, clamp, ss, warp } from './cockpit-geo.js';
import { flow, frontZ, normal, padPoint, padTop, brow, WIDE, across, region, rect, sheet, roll, slopeOf } from './cockpit-dash-form.js';
import { PAL } from './cockpit-palette.js';
import * as THREE from 'three';
export { frontZ, padTop };

/** Plane of the dials: origin at the speedometer's hub, x right, y up the face, z toward the driver. Unit CLUSTER.U */
export const CLUSTER_FACE = at(...CLUSTER.hub, -CLUSTER.lean);
/** Opening of the cluster in that plane, in units: left, right, bottom, and its top at the left and at the right */
export const OPENING = { x0: -2.83, x1: 2.63, y0: -0.93, top0: 1.10, top1: 1.25 };
/** Panel behind radio, heater and switches: leans like the face of the pod. The parts on it stand in PANEL space: x as in the truck, y up the panel, z out of it. */
export const LEAN = 0.29, PANEL = at(0, 1.184, -0.640, -LEAN);
/** A place on that panel, given x and y in the truck */
export const onPanel = (x, y, z = 0, rz = 0) => PANEL.clone().multiply(at(x, (y - 1.184) / Math.cos(LEAN), z, 0, 0, rz));
const panelZ = y => -0.640 - (y - 1.184) * Math.tan(LEAN);
/** Where the units sit in it: [x, y, width, height, corner radius], height along the panel */
export const UNIT = { radio: [-0.081, 1.2560, 0.202, 0.086, 0.008], heater: [-0.0820, 1.1800, 0.201, 0.053, 0.008], pocket: [-0.0805, 1.1265, 0.148, 0.041, 0.010], blank: [-0.2165, 1.2720, 0.047, 0.054, 0.002], cargo: [-0.2165, 1.2265, 0.047, 0.038, 0.002], key: [-0.2165, 1.1825, 0.047, 0.050, 0.002], low1: [-0.2045, 1.1290, 0.051, 0.038, 0.002], low2: [-0.2585, 1.1290, 0.051, 0.038, 0.002] };

// ---------------------------------------------------------------- where the panels meet: outlines seen from behind, [x, y, corner radius]
const POD = region([[-0.7365, 1.091, 0.014], [0.1590, 1.091, 0.046], [0.1590, 1.3195, 0.095], [-0.7320, 1.3150, 0.080]], 12);
const RECESS_AT = [[-0.630, 1.1035, 0.030], [0.0410, 1.1100, 0.032], [0.0420, 1.3100, 0.040], [-0.619, 1.306, 0.036]], RECESS = region(RECESS_AT, 8);
const CAVE_AT = [[0.213, 1.1415, 0.026], [0.716, 1.1415, 0.026], [0.716, 1.317, 0.079], [0.213, 1.317, 0.079]], CAVE = region(CAVE_AT, 12);
const CUP = region([[0.0545, 1.0, 0], [0.30, 1.0, 0], [0.30, 1.204, 0], [0.145, 1.184, 0.03], [0.118, 1.178, 0.02], [0.0545, 1.178, 0.008]]), LAMP = region([[-0.80, 1.0, 0], [-0.635, 1.0, 0], [-0.635, 1.1735, 0.010], [-0.80, 1.1735, 0]]);
const KNEE = region([[-0.7365, 1.0905, 0.012], [0.134, 1.0905, 0], [0.183, 1.0300, 0.02], [0.2130, 1.0190, 0.003], [0.2150, 0.85, 0], [-0.80, 0.85, 0], [-0.7920, 0.900, 0]]);
/** The column goes through the dash here: an arch in the floor of the recess above, a notch in the knee panel below. x of its middle, half its width, foot and crown of the arch */
const WAY = { x: -0.4310, half: 0.0885, y0: 1.1087, y1: 1.1650 }, NOTCH = rect(WAY.x - WAY.half, 1.018, WAY.x + WAY.half, 1.16, 0.036);
const GLOVE_ALL = region([[0.2125, 0.85, 0], [0.7050, 0.85, 0], [0.7160, 0.985, 0.02], [0.7060, 1.1300, 0.012], [0.2125, 1.1340, 0.006], [0.2105, 1.0190, 0]]);
const VENTS = [{ x0: 0.2126, x1: 0.2872, y0: 1.0205, y1: 1.1335, out: 0 }, { x0: 0.6308, x1: 0.7056, y0: 1.0155, y1: 1.1300, out: 0.0085 }].map(v => ({ ...v, r: region([[v.x0, v.y0, 0.006], [v.x1 + v.out, v.y0, 0.006], [v.x1, v.y1, 0.006], [v.x0, v.y1, 0.006]]) }));
const OUTLET = region([[-0.0360, 0.85, 0], [0.1100, 0.85, 0], [0.1100, 1.0135, 0.006], [-0.0360, 1.0135, 0.022]]), ASH = region([[0.1115, 0.85, 0], [0.2300, 0.85, 0], [0.2130, 1.0170, 0], [0.1115, 1.0170, 0.004]]);
const GAP = 0.0007;                                     // half of the dark line between two panels
const GRIP = region([[0.0740, 1.1170, 0.014], [0.1220, 1.1170, 0.014], [0.1300, 1.1450, 0.004], [0.0660, 1.1450, 0.004]]), PULL = region([[0.1330, 0.9660, 0.008], [0.1870, 0.9660, 0.008], [0.1930, 0.9860, 0.003], [0.1290, 0.9860, 0.003]]), DISH = rect(0.3120, 1.0640, 0.4030, 1.1215, 0.016); // where fingers go in: cup holder, ashtray, glove door
/** Edge of a panel in the face of the dash: rolled in, then down past the dark sheet behind */
const EDGE = roll(0.0016, 0.0075, 2);

/** Part of the face of the dash inside box [x0, y0, x1, y1]: keep = distance inside its outline, lift(x, y) = how far it stands out, fine = [region, side] where the lift needs small triangles */
function face(B, box, keep, lift, { edge = EDGE, mat = PAL.trim, fine, leaf } = {}) {
  const e = 4e-4, N = !lift ? normal : (p, x, y) => { const [a, b, c] = normal([x, y, p[2] - lift(x, y)]), u = a / c - (lift(x + e, y) - lift(x - e, y)) / (2 * e), v = b / c - (lift(x, y + e) - lift(x, y - e)) / (2 * e), l = Math.sqrt(u * u + v * v + 1); return [u / l, v / l, 1 / l]; };
  return B.add(sheet(box, lift ? (x, y) => [x, y, frontZ(x, y) + lift(x, y)] : (x, y) => [x, y, frontZ(x, y)], N, keep, { edge, leaf, max: fine ? (x, y) => fine[0](x, y) > -0.007 ? fine[1] : 0.030 : 0.030 }), mat);
}
/** A finger's hollow under a hard upper lip, fading out below: region, depth */
const scoop = (r, depth) => { const [, y0, , y1] = r.box; return (x, y) => { const d = r(x, y); return d <= 0 ? 0 : -depth * ss(0, 0.007, Math.min(d, (y1 - y) * 3.2)) * (0.10 + 0.90 * clamp((y - y0) / (y1 - y0)) ** 0.8); }; };
/** Only the rim of a region counts, w wide inward */
const rimOf = (r, w) => (x, y) => { const d = r(x, y); return Math.min(d, w - d); };
/** A matrix that stands on the face with +Z out of it */
export const stand = (x, y, lift = 0) => { const z = frontZ(x, y), n = new THREE.Vector3(...normal([x, y, z])), X = new THREE.Vector3(0, 1, 0).cross(n).normalize(), Y = new THREE.Vector3().crossVectors(n, X); return new THREE.Matrix4().makeBasis(X, Y, n).setPosition(x + n.x * lift, y + n.y * lift, z + n.z * lift); };
/** A thin plate with holes laid on a surface z = f(x, y) */
const laid = (outline, holes, f, o = {}) => facing(warp(plate(outline, holes, { depth: 0.004, bevel: 0.0011, seg: 2, max: 0.03, ...o }), (x, y, d) => [x, y, f(x, y) + d]), [0, 1.3, 0.4]);
const box = (x0, y0, x1, y1, r, step = 0, seg = 5) => roundRect(x1 - x0, y1 - y0, r, (x0 + x1) / 2, (y0 + y1) / 2, seg, step);

// ---------------------------------------------------------------- pad, valley, passenger's hood, ends: one skin
const XS = [...Array.from({ length: 13 }, (_, i) => -across(WIDE - i * (WIDE - 0.69) / 12)), -0.665, -0.645, ...Array.from({ length: 21 }, (_, i) => -0.625 + i * 0.0365), 0.120, 0.133, 0.146, 0.158, 0.170, 0.182, 0.194, 0.206, 0.219, 0.233, 0.248, 0.265, 0.285, ...Array.from({ length: 10 }, (_, i) => 0.31 + i * 0.0365), ...Array.from({ length: 14 }, (_, i) => across(0.665 + (i + 1) * (WIDE - 0.665) / 14))];
const SS = [0, 0.02, 0.06, 0.14, 0.26, 0.40, 0.54, 0.66, 0.76, 0.84, 0.91, 0.96, 1, 1.15, 1.3, 1.43, 1.54, 1.63, 1.71, 1.79, 1.86, 1.93, 2];
function skin(B) {
  const g = grid(XS.length - 1, SS.length - 1, (u, v, i, j) => padPoint(XS[i], SS[SS.length - 1 - j])), p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) n.set(normal([p[i], p[i + 1], p[i + 2]]), i); B.add(g, PAL.trim);
  const keep = (u, y) => { const x = across(u); return Math.min(-POD(x, y), -CAVE(x, y), -Math.max(KNEE(x, y), GLOVE_ALL(x, y)), (brow(x) + GAP - y) * 0.6) - GAP; };
  B.add(sheet([-WIDE, 0.897, WIDE, 1.3290], (u, y) => { const x = across(u); return [x, y, frontZ(x, y)]; }, normal, keep, { edge: EDGE, open: (u, y) => y > brow(across(u)) - 0.0036 }), PAL.trim);
}
/** The rim of the cave rolls over twice before it falls to the wall behind the airbag door; at the foot of the wall it is a short roll into a dark crease */
const caveWall = (x, y) => { const c = Math.max(0, x < 0.293 ? (0.293 - x) / 0.08 : x > 0.636 ? (x - 0.636) / 0.08 : 0), t = clamp((y - 1.155) / 0.16); return lerp(-0.6880, -0.6990, clamp((y - 1.151) / 0.13)) - 0.0050 * ss(1.265, 1.310, y) - 0.0060 * c * c * t; };
function cave(B) {
  const loop = fillet(CAVE_AT, { seg: 14, step: 0.028 }), n = loop.length, R = [[0, 0], [0.0022, 0.02], [0.0045, 0.08], [0.0062, 0.19], [0.0070, 0.32], [0.0074, 0.37], [0.0092, 0.385], [0.0112, 0.43], [0.0128, 0.53], [0.0142, 0.68], [0.0160, 0.84], [0.0185, 0.95], [0.0215, 0.99], [0.0245, 1.008]];
  const g = loop.map(([x, y], i) => { const a = loop[(i + n - 1) % n], b = loop[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); const up = (b[0] - a[0]) / l; return [x, y, -(b[1] - a[1]) / l, up, frontZ(x, y), lerp(1, 0.30, ss(0.35, 0.95, up)), ss(0.5, 0.95, up)]; });
  B.add(facing(grid(n, R.length - 1, (u, v, i, j) => { const [x, y, a, b, z, narrow, low] = g[i], [o, h] = R[j], w = (o - 0.0022) * (o > 0.0022 ? narrow : 1), t = h + 0.12 * low * Math.sin(Math.PI * clamp(h * 1.1 - 0.1)), X = x + a * w, Y = y + b * w; return [X, Y, lerp(z - 0.0006, caveWall(X, Y), t)]; }, { closeU: true }), [0.46, 1.23, 0.5]), PAL.trim);
  const wall = region([[0.2250, 1.1440, 0.003], [0.7040, 1.1440, 0.003], [0.7040, 1.3010, 0.063], [0.2250, 1.3010, 0.063]], 12), bag = region([[0.3000, 1.1545, 0.004], [0.6205, 1.1520, 0.004], [0.6190, 1.2785, 0.012], [0.3010, 1.2820, 0.012]]), slope = slopeOf(caveWall);
  B.add(sheet([0.223, 1.141, 0.706, 1.305], (x, y) => [x, y, caveWall(x, y)], slope, (x, y) => Math.min(wall(x, y), -bag(x, y) - 0.0009), { edge: roll(0.0012, 0.005, 2) }), PAL.trim);
  const door = (x, y) => caveWall(x, y) + 0.0012, tear = 1.2085, half = (up) => (x, y) => Math.min(bag(x, y) - 0.0009, (y - tear) * up - 0.0002); // a faint line where it tears open
  for (const up of [1, -1]) B.add(sheet(up > 0 ? [0.299, tear - 0.001, 0.622, 1.283] : [0.299, 1.147, 0.622, tear + 0.001], (x, y) => [x, y, door(x, y)], slopeOf(door), half(up), { edge: roll(0.0010, 0.004, 2) }), PAL.trim);
  B.add(facing(grid(8, 8, (u, v) => { const x = lerp(0.29, 0.63, u), y = lerp(1.146, 1.29, v); return [x, y, caveWall(x, y) - 0.0045]; }), [0.4, 1.3, 1]), PAL.gap);
}

/** What shows black in the gaps: a sheet that follows the face a few millimetres behind it */
function behind(B) {
  const hole = (x, y) => Math.max(RECESS(x, y) + 0.004, CAVE(x, y) - 0.002, GRIP(x, y) + 0.004, PULL(x, y) + 0.004, DISH(x, y) + 0.003);
  B.add(sheet([-0.745, 0.898, 0.742, 1.322], (x, y) => { const p = [x, y, frontZ(x, y)], n = normal(p); return p.map((c, i) => c - 0.0085 * n[i]); }, p => normal(p), (x, y) => Math.min(-hole(x, y), Math.max(1.08 - y, POD(x, y) + 0.003, Math.min(1.145 - y, x - 0.2))), { edge: null, max: 0.045, bend: 0.95, tol: 0.0012, least: 0.014 }), PAL.gap);
  // under the lower edge the dash folds back, dark, to the firewall
  B.add(facing(grid(40, 3, (u, v, i, j) => { const x = lerp(-0.80, 0.80, u), z = Math.min(-0.76, frontZ(x, 0.901) - 0.003); return [x, [0.901, 0.893, 0.905, 0.98][j], [z, z - 0.05, -0.95, -1.15][j]]; }), [0, -3, 0]), PAL.gap);
}

// ---------------------------------------------------------------- the pod
/** Vents of the pod: outline, slots [left, right, y], thumb knobs [x, y] */
const DRIVER_VENT = { out: [[-0.7190, 1.1860, 0.020], [-0.6370, 1.1860, 0.014], [-0.6370, 1.3040, 0.007], [-0.6860, 1.3040, 0.038], [-0.7140, 1.2640, 0.075]], slots: Array.from({ length: 8 }, (_, i) => [-0.6425 - [0.038, 0.048, 0.056, 0.061, 0.0645, 0.067, 0.0685, 0.0690][i], -0.6425, 1.2880 - i * 0.0112]), knobs: [[-0.6620, 1.2488]] };
const CENTRE_VENT = [{ out: [[0.0520, 1.2462, 0.003], [0.1425, 1.2462, 0.003], [0.1360, 1.2720, 0.05], [0.0980, 1.3065, 0.05], [0.0520, 1.3065, 0.020]], slots: [0.034, 0.048, 0.056, 0.0615, 0.0655].map((w, i) => [i ? 0.0580 : 0.0620, 0.0580 + w, 1.2950 - i * 0.0104]), knobs: [[0.0750, 1.2600]] },
  { out: [[0.0530, 1.1860, 0.026], [0.1430, 1.1860, 0.034], [0.1430, 1.2447, 0.003], [0.0520, 1.2447, 0.003]], slots: [0.0705, 0.0700, 0.0685].map((w, i) => [0.0590, 0.0590 + w, 1.2350 - i * 0.0111]), knobs: [[0.0770, 1.2225]] }];
const INSERTS = [DRIVER_VENT, ...CENTRE_VENT].map(v => region(v.out, 8)), SWITCH = rect(-0.7120, 1.0985, -0.6450, 1.1590, 0.010);

/** A plate with round-ended slots [left, right, y], h = half their height */
function slotted(B, out, slots, h, lift, r = 0.0011, leaf) { const o = out.box; face(B, [o[0], o[1], o[2], o[3]], (x, y) => { let d = out(x, y); for (const [a, b, m] of slots) { const dy = Math.abs(y - m); if (dy < 0.012) { const dx = Math.max(a + h - x, x - b + h, 0); d = Math.min(d, Math.sqrt(dx * dx + dy * dy) - h); } } return d; }, lift, { mat: PAL.vent, edge: roll(r, 0.0050, 2), leaf }); }
function thumb(B, M) { B.add(roundBox(0.0072, 0.0165, 0.012, 0.0026, { n: 2 }), PAL.vent, M); for (let i = -2; i <= 2; i++) B.add(roundBox(0.0078, 0.0011, 0.0026, 0.0005, { n: 1, seg: 2 }), PAL.vent, M.clone().multiply(at(0, i * 0.0029, 0.0056 - 0.00035 * i * i))); }
function pod(B) {
  face(B, [-0.740, 1.086, 0.164, 1.327], (x, y) => Math.min(POD(x, y), -RECESS(x, y) + 0.0012, -INSERTS[0](x, y), -INSERTS[1](x, y), -INSERTS[2](x, y), -CUP(x, y), -LAMP(x, y), -NOTCH(x, y)) - GAP);
  // lamp switch: a block of its own, its plate sunk in a soft frame
  face(B, [-0.740, 1.086, -0.630, 1.180], (x, y) => Math.min(POD(x, y), LAMP(x, y), -SWITCH(x, y) + 0.0035) - GAP, null, { edge: roll(0.0030, 0.0075, 3) });
  // cup holder, shut: the panel under the centre vent, pulled out by its scoop
  face(B, [0.054, 1.086, 0.162, 1.195], (x, y) => Math.min(POD(x, y), CUP(x, y)) - GAP, scoop(GRIP, 0.0150), { fine: [GRIP, 0.0042] });
  for (const [i, v] of [DRIVER_VENT, ...CENTRE_VENT].entries()) {
    const c = i ? 0.100 : -0.679; slotted(B, INSERTS[i], v.slots, 0.0031, () => 0.0012);
    for (const [x, y] of v.knobs) thumb(B, stand(x, y, 0.0040)); const s = v.slots, y0 = s[s.length - 1][2] - 0.004, y1 = s[0][2] + 0.004; for (const k of [-0.017, 0.001, 0.019]) B.add(facing(grid(1, 1, (u, q) => { const y = lerp(y0, y1, q), x = c + k + 0.003 * u; return [x, y, frontZ(x, y) - 0.0050]; }), [0, 1.3, 1]), PAL.recess); // upright vanes deep in the slots
  }
}

// ---------------------------------------------------------------- the passenger's lower half
function passenger(B) {
  // glove door: one convex skin, narrow between the vents, wide below them, with a dish for the latch at its upper left
  const glove = region([[0.2145, 0.9005, 0.003], [0.7070, 0.9005, 0.008], [0.7145, 0.985, 0.02], [0.7120, 1.0140, 0.004], [0.6305, 1.0140, 0.003], [0.6305, 1.1280, 0.008], [0.2875, 1.1325, 0.008], [0.2875, 1.0190, 0.003], [0.2120, 1.0190, 0.003]]);
  face(B, [0.2135, 0.898, 0.718, 1.138], (x, y) => glove(x, y) - GAP, (x, y) => { const d = DISH(x, y); return d > -0.004 ? -0.0115 * ss(-0.004, 0.010, d) : 0; }, { fine: [rimOf(DISH, 0.012), 0.0065] });
  const z = (x, y) => frontZ(x, y); B.add(laid(box(0.3410, 1.0755, 0.3950, 1.1090, 0.005, 0.012), [], (x, y) => z(x, y) + 0.0035 - 9 * (y - 1.092) ** 2, { depth: 0.014, bevel: 0.0040, seg: 4, max: 0.012 }), PAL.vent);
  B.add(laid(box(0.3260, 1.0770, 0.3400, 1.1075, 0.004, 0.01), [], (x, y) => z(x, y) + 0.0030 - 30 * (x - 0.334) ** 2 * 8 - 8 * (y - 1.092) ** 2, { depth: 0.012, bevel: 0.0035, seg: 4, max: 0.008 }), PAL.latch);
  // two upright barrels in frames
  for (const v of VENTS) {
    const x0 = v.x0 + 0.0065, x1 = v.x1 - 0.0065, y0 = v.y0 + 0.0060, y1 = v.y1 - 0.0100, yc = (y0 + y1) / 2, hole = rect(x0, y0, x1, y1, 0.003), bulge = (x, y) => frontZ(x, y) + 0.0035 - 1.6 * (y - yc) ** 2, n = 10, pitch = (y1 - y0 - 0.0165) / (n - 1);
    face(B, [v.x0 - 0.002, v.y0 - 0.002, v.x1 + v.out + 0.002, v.y1 + 0.002], (x, y) => Math.min(v.r(x, y) - GAP, -hole(x, y)), () => 0.0005, { mat: PAL.vent });
    slotted(B, rect(x0 + 0.0008, y0 + 0.0008, x1 - 0.0008, y1 - 0.0008, 0.003), Array.from({ length: n }, (_, i) => [x0 + 0.0038, x1 - 0.0038, y1 - 0.0095 - i * pitch]), 0.0032, (x, y) => 0.0035 - 1.6 * (y - yc) ** 2, 0.0007, 0.0011);
    const xk = (x0 + x1) / 2 + 0.002; thumb(B, stand(xk, yc - 0.012, 0.0068)); for (const k of [-0.016, 0, 0.016]) B.add(facing(grid(1, 2, (u, q) => { const y = lerp(y0 + 0.004, y1 - 0.004, q), x = xk + k + 0.0025 * u; return [x, y, bulge(x, y) - 0.0085]; }), [0, 1.3, 1]), PAL.recess);
  }
}

// ---------------------------------------------------------------- below the pod
function knee(B) {
  const low = y => y - 0.9000, slot = rect(-0.4560, 0.9560, -0.3520, 0.9800, 0.004), pocket = region([[-0.7600, 0.9560, 0.006], [-0.6680, 0.9560, 0.006], [-0.6615, 1.0000, 0.009], [-0.7665, 1.0000, 0.009]]);
  face(B, [-0.795, 0.896, 0.220, 1.0950], (x, y) => Math.min(KNEE(x, y), low(y), -NOTCH(x, y), -OUTLET(x, y), -ASH(x, y), -slot(x, y), -pocket(x, y)) - GAP);
  // two hinged covers over the outlets in one raised frame, the lighter where they meet
  const well = region([[-0.0215, 0.9170, 0.004], [0.0955, 0.9170, 0.004], [0.0955, 1.0010, 0.005], [-0.0215, 1.0010, 0.016]]), z = (x, y) => frontZ(x, y);
  face(B, [-0.039, 0.896, 0.113, 1.016], (x, y) => Math.min(OUTLET(x, y) - GAP, low(y) - GAP, -well(x, y)), () => 0.0010, { edge: roll(0.0024, 0.0075, 3) });
  for (const [a, b] of [[-0.0200, 0.0358], [0.0382, 0.0940]]) face(B, [a - 0.001, 0.916, b + 0.001, 1.002], (p => (x, y) => Math.min(p(x, y), well(x, y) - 0.0014))(rect(a, 0.9185, b, 1.0100, 0.003)), (x, y) => { const d = Math.hypot(x - 0.0370, y - 0.9880); return -0.0032 + 0.0012 * ss(0.918, 0.985, y) - 0.004 * ss(0.0125, 0.0100, d); }, { fine: [(x, y) => 0.008 - Math.hypot(x - 0.0370, y - 0.9880), 0.004] });
  B.add(lathe([[0.0098, -0.006], [0.0098, 0.0030], [0.0090, 0.0042], [0.0074, 0.0044], [0.0066, 0.0036], [0, 0.0036]], 26), PAL.faceplate, stand(0.0370, 0.9880));
  face(B, [0.109, 0.896, 0.217, 1.018], (x, y) => Math.min(ASH(x, y), low(y)) - GAP, scoop(PULL, 0.0110), { fine: [PULL, 0.0050] });
  // air for the knees: a dark box with its register deep inside
  { const x0 = -0.4585, x1 = -0.3495, y0 = 0.9535, y1 = 0.9825, D = d => (x, y) => z(x, y) - d; for (const [a, b] of [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]) B.add(facing(grid(6, 1, (u, v) => { const x = lerp(a[0], b[0], u), y = lerp(a[1], b[1], u); return [x, y, z(x, y) - lerp(0.004, 0.034, v)]; }), [(x0 + x1) / 2, 0.968, z(-0.404, 0.968) - 0.01]), PAL.trim);
    B.add(facing(grid(6, 1, (u, v) => { const x = lerp(x0, x1, u), y = lerp(y0, y1, v); return [x, y, z(x, y) - 0.030]; }), [-0.4, 0.968, 1]), PAL.gap);
    for (const y of [0.9620, 0.9680, 0.9740]) B.add(laid(box(-0.4560, y - 0.0009, -0.3520, y + 0.0009, 0.0006, 0.02), [], D(0.0085), { depth: 0.012, bevel: 0.0005, seg: 1 }), PAL.trim); for (const x of [-0.4220, -0.3860]) B.add(laid(box(x - 0.0011, 0.9560, x + 0.0011, 0.9800, 0.0006, 0.02), [], D(0.0070), { depth: 0.012, bevel: 0.0005, seg: 1 }), PAL.trim); B.add(laid(box(-0.4095, 0.9625, -0.3985, 0.9735, 0.0015), [], D(0.0040), { depth: 0.006, bevel: 0.0015 }), PAL.vent); }
}
/** The handle that lets the parking brake go: a fat grip across the edge of the panel, its print to the driver (cockpit-radio.js adds it) */
export const BRAKE = { x: -0.7140, y: 0.9790, w: 0.0990, h: 0.0310, at: at(-0.7140, 0.9785, frontZ(-0.7140, 0.9950) + 0.0070, -0.28) };

function ends(B) {
  for (const s of [-1, 1]) {
    // what the door closes against, from the end of the skin to the pillar
    B.add(facing(grid(6, 1, (u, v) => { const z = lerp(-1.02, -0.80, u); return [s * lerp(0.8065, 0.880, v), padTop(s * 0.807, z) - lerp(0.004, 0.030, v), z]; }), [0, 3, 0]), PAL.seal);
    B.add(facing(grid(3, 4, (u, v) => { const x = lerp(0.770, 0.868, u); return [s * x, lerp(0.86, padTop(s * Math.min(x, 0.806), -0.905) - 0.004 - 0.030 * ss(0.806, 0.868, x), v), -0.905]; }), [0, 1.2, 5]), PAL.seal);
  }
}
const _v = new THREE.Vector3();
/** Stands on the end caps, which face the doors: found by the height and the distance along them */
export function onCap(s, y, z, lift = 0) {
  let a = 0.70, b = 0.809; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (frontZ(s * m, y) > z) a = m; else b = m; } const p = [s * a, y, frontZ(s * a, y)], n = new THREE.Vector3(...normal(p)), Z = new THREE.Vector3(0, 0, -s), Y = _v.set(0, 1, 0).addScaledVector(n, -n.y).normalize().clone(), X = new THREE.Vector3().crossVectors(Y, n);
  return new THREE.Matrix4().makeBasis(X, Y, n).setPosition(p[0] + n.x * lift, p[1] + n.y * lift, p[2] + n.z * lift);
}
function caps(B) {
  for (const s of [-1, 1]) {
    const D = onCap(s, 1.200, -0.729, 0.0002); B.add(lathe([[0.0355, -0.004], [0.0350, 0.0008], [0.0325, 0.0024], [0.0285, 0.0022], [0.0268, 0.0004], [0.0262, -0.004]], 40), PAL.vent, D); B.add(lathe([[0.0275, -0.0002], [0, 0.0002]], 28), PAL.gap, D);
    for (let i = -1; i <= 2; i++) { const o = (i - 0.5) * 0.0128, l = Math.sqrt(0.0268 ** 2 - o * o); B.add(roundBox(0.0034, 2 * l, 0.004, 0.0012, { n: 1, seg: 2 }), PAL.vent, D.clone().multiply(at(0, 0, 0, 0, 0, -0.62)).multiply(at(o, 0, 0.0006))); }
    const J = onCap(s, 1.132, -0.775); B.add(lathe([[0.0098, 0], [0.0092, 0.0022], [0.0062, 0.0028], [0.0045, 0.0014], [0, 0.0014]], 22), PAL.charcoal, J); B.add(tube([[0, 0, 0], [0, 0, 0.017]], 0.0036, { n: 2, m: 12, smoothPath: false, up: [0, 1, 0] }), PAL.charcoal, J); B.add(lathe([[0.0048, 0.017], [0.0048, 0.0195], [0.0036, 0.021], [0, 0.0212]], 16), PAL.charcoal, J);
  }
  // fuse cover, left only: straight toward the driver, round toward the pillar, a notch for the finger
  const F = onCap(-1, 1.030, -0.770, 0.0006), out = fillet([[-0.052, -0.052, 0.012], [0.036, -0.044, 0.030], [0.048, 0.046, 0.034], [-0.052, 0.052, 0.012]], { seg: 6, step: 0.02 }), nick = [-0.040, 0.034];
  B.add(plate(out.map(([x, y]) => [x * 1.022, y * 1.022]), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.03 }), PAL.gap, F); B.add(plate(out, [], { depth: 0.003, bevel: 0.0012, max: 0.03, bulge: (x, y) => -0.0045 * ss(0.013, 0.004, Math.hypot(x - nick[0], y - nick[1])) }), PAL.trim, F.clone().multiply(at(0, 0, 0.0012)));
}

/** Defroster: one strip of thin slots in the middle of the pad, twelve cells of four */
function defroster(B) {
  const cells = Array.from({ length: 12 }, (_, i) => roundRect(0.054, 0.0320, 0, (i - 5.5) * 0.0625, 0)), tilt = -Math.PI / 2 - Math.atan(0.17), M = d => at(0.003, padY(-0.874) + d, -0.874, tilt);
  B.add(plate(roundRect(0.770, 0.047, 0.010), cells, { depth: 0.005, bevel: 0.0008, max: 0.2, seg: 1 }), PAL.trim, M(0.0022)); B.add(plate(roundRect(0.762, 0.040, 0.006), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.2 }), PAL.recess, M(0.0004));
  for (const k of [-1, 0, 1]) B.add(roundBox(0.752, 0.0042, 0.003, 0.0008, { n: [12, 1, 1], seg: 1 }), PAL.trim, M(0.0004).multiply(at(0, k * 0.0092, 0)));
  // dark sill between the pad and the foot of the windshield, down to the firewall
  B.add(facing(grid(44, 3, (u, v, i, j) => { const w = windshieldPoint(u, 0), x = w[0] * (1 + 0.04 * Math.abs(2 * u - 1) ** 6); return [[x, w[1] - 0.014, w[2] + 0.030], [x, w[1] - 0.010, w[2] + 0.012], [x, w[1] - 0.006, w[2] + 0.001], [x, 1.03, -1.155]][j]; }), [0, 3, 0.5]), PAL.seal);
}

// ---------------------------------------------------------------- the dark recess
const SPLIT = -0.2490;                                  // left edge of the switch panel; the dials lie deep behind it
/** Points of the recess' edge, moved inward by d; z on the face of the pod plus lift */
const rimLoop = fillet(RECESS_AT, { seg: 9, step: 0.030 }); { const [a, b] = RECESS_AT; for (const x of [WAY.x - WAY.half - 0.004, WAY.x + WAY.half + 0.004]) rimLoop.splice(rimLoop.findIndex(([X, y], i) => y < 1.2 && X > x), 0, [x, lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]))]); } // with a point on either side of the column, where it breaks off
function recess(B) {
  const n = rimLoop.length, N = rimLoop.map(([x, y], i) => { const a = rimLoop[(i + n - 1) % n], b = rimLoop[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }), zf = rimLoop.map(([x, y]) => frontZ(x, y));
  // a satin bead all round, standing a little proud of the pod
  const bead = [[-0.0022, -0.0050], [-0.0020, 0.0006], [-0.0008, 0.0019], [0.0010, 0.0021], [0.0026, 0.0010], [0.0040, -0.0016], [0.0052, -0.0050]];
  const atWay = i => rimLoop[i % n][1] < 1.2 && Math.abs(rimLoop[i % n][0] - WAY.x) < WAY.half + 0.0045;
  B.add(cells(facing(grid(n, bead.length - 1, (u, v, i, j) => [rimLoop[i][0] + N[i][0] * bead[j][0], rimLoop[i][1] + N[i][1] * bead[j][0], zf[i] + bead[j][1]], { closeU: true }), [-0.3, 1.21, 0.5]), n, i => !(atWay(i) && atWay(i + 1))), PAL.recessRim);
  // right half: from the bead a hollow slope to the panel. inner = the edge of the panel
  const inner = [[SPLIT, 1.3000], [0.0335, 1.3000, 0.022], [0.0310, 1.1070, 0.016], [SPLIT, 1.1070]], IN = region([[-0.40, 1.1070, 0], [0.0310, 1.1070, 0.016], [0.0335, 1.3000, 0.022], [-0.40, 1.3000, 0]], 8), start = rimLoop.map((p, i) => [p, i]).filter(([p]) => p[0] > SPLIT - 0.045);
  start.sort((a, b) => Math.atan2(a[0][1] - 1.2, a[0][0] + 0.32) - Math.atan2(b[0][1] - 1.2, b[0][0] + 0.32));
  const slope = start.map(([p, i]) => { let q = [p[0] + N[i][0] * 0.0052, p[1] + N[i][1] * 0.0052], d = IN(...q), Q = q; for (let k = 0; k < 6 && Math.abs(d) > 1e-4; k++) { const e = 1e-3, gx = (IN(Q[0] + e, Q[1]) - IN(Q[0] - e, Q[1])) / (2 * e), gy = (IN(Q[0], Q[1] + e) - IN(Q[0], Q[1] - e)) / (2 * e); Q = [Q[0] - gx * d, Q[1] - gy * d]; d = Math.max(IN(...Q), -0.019) ; if (d <= -0.019) d = IN(...Q); } return [q, Q, zf[i] - 0.0050]; });
  const T = [[0, 0], [0.12, 0.22], [0.28, 0.46], [0.48, 0.68], [0.70, 0.86], [0.88, 0.96], [1, 1]];
  B.add(facing(grid(slope.length - 1, T.length - 1, (u, v, i, j) => { const [q, Q, z] = slope[i], [t, k] = T[j], x = lerp(q[0], Q[0], t), y = lerp(q[1], Q[1], t); return [x, y, lerp(z, panelZ(y) - 0.0002, k)]; }), [-0.1, 1.21, 0.2]), PAL.recess);
  // the panel itself, with a pocket for every unit
  const U = Object.values(UNIT).map(([x, y, w, h, r]) => rect(x - w / 2 - 0.0012, y - (h / 2 + 0.0012) * Math.cos(LEAN), x + w / 2 + 0.0012, y + (h / 2 + 0.0012) * Math.cos(LEAN), r + 0.001)), left = region([[-0.2890, 1.0800, 0], [0.10, 1.0800, 0], [0.10, 1.32, 0], [SPLIT, 1.32, 0], [SPLIT, 1.1565, 0.004], [-0.2890, 1.1565, 0.006]]);
  const units = (x, y) => { let m = -1; for (const u of U) m = Math.max(m, u(x, y)); return m; }, nose = [0, Math.sin(LEAN), Math.cos(LEAN)];
  B.add(sheet([-0.2920, 1.100, 0.0380, 1.306], (x, y) => [x, y, panelZ(y)], () => nose, (x, y) => Math.min(IN(x, y) + 0.0024, left(x, y), -units(x, y)), { edge: roll(0.0020, 0.0060, 2), max: 0.045 }), PAL.recess);
  B.add(facing(grid(6, 4, (u, q, i, j) => { const y = [1.150, 1.1505, 1.19, 1.25, 1.306][j], x = lerp(SPLIT, 0.032, u); return [x, y, panelZ(y) - 0.0125]; }), nose), PAL.gap); // dark behind the joints of the units
  // the wall between dials and switches, and the short one under it
  const O = OPENING, UU = CLUSTER.U, v = new THREE.Vector3(), dial = (x, y) => v.set(x * UU, y * UU, 0.004).applyMatrix4(CLUSTER_FACE).toArray(), wallAt = (pts, back) => facing(grid(pts.length - 1, 3, (u, q, i) => { const a = pts[i], b = back[i]; return a.map((c, k) => lerp(c, b[k], q)); }), [-0.6, 1.25, -0.3]);
  { const ys = [1.150, 1.175, 1.200, 1.225, 1.250, 1.275, 1.300], f = ys.map(y => [SPLIT + 0.0005, y, panelZ(y) - 0.0030]), b = ys.map((y, i) => dial(O.x1, lerp(O.y0, O.top1, i / (ys.length - 1)))); B.add(wallAt(f, b), PAL.recess); }
  // left half: from the bead back to the dials. Roof and side are hollow
  const arch = x => O.y0 + 0.18 * ss(-0.75, 0.30, x) * ss(1.45, 0.47, x), deep = [], CORNER = -0.5995, ROWS = 18;
  for (let i = 0; i < n; i++) if (rimLoop[i][0] < (rimLoop[i][1] > 1.2 ? SPLIT + 0.03 : CORNER)) deep.push(i); deep.sort((a, b) => { const A = i => { let t = Math.atan2(rimLoop[i][1] - 1.207, rimLoop[i][0] + 0.32); return t < 0 ? t + 2 * Math.PI : t; }; return A(a) - A(b); });
  const across = x => lerp(O.x0, O.x1, clamp((x + 0.6225) / (SPLIT + 0.6225))), shaft = deep.map(i => { const [x, y] = rimLoop[i], X = across(x), t = (X - O.x0) / (O.x1 - O.x0), side = N[i][0] > 0.72, h = side ? clamp((y - 1.112) / (1.300 - 1.112)) : N[i][1] < 0 ? 1 : 0; return [[x + N[i][0] * 0.0052, y + N[i][1] * 0.0052, zf[i] - 0.0050], dial(X, lerp(arch(X), lerp(O.top0, O.top1, t), h))]; });
  const hollow = flow([[0, 0], [0.05, 0.10], [0.16, 0.25], [0.34, 0.44], [0.55, 0.62], [0.78, 0.82], [1, 1]]), inShaft = ([a, b], t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], hollow(t))];
  recessFloor(B, x => dial(across(x), arch(across(x))), shaft.map(s => Array.from({ length: ROWS + 1 }, (_, j) => inShaft(s, j / ROWS))), ROWS);
  // pocket below the heater: a real box
  { const [x, y, w, h] = UNIT.pocket, R = roundRect(w, h, 0.010, 0, 0, 5, 0.03), M = onPanel(x, y, -0.0055); B.add(facing(grid(R.length, 2, (u, q, i, j) => [R[i % R.length][0] * (1 - 0.03 * j), R[i % R.length][1] * (1 - 0.05 * j), -[0, 0.03, 0.075][j]]), [0, 0, 0.0]), PAL.recess, M); B.add(plate(roundRect(w, h, 0.006), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.05 }), PAL.recess, M.clone().multiply(at(0, 0, -0.074))); }
  // blanks
  for (const k of ['blank', 'low1', 'low2']) { const [x, y, w, h, r] = UNIT[k]; B.add(plate(roundRect(w, h, r), [], { depth: 0.005, bevel: 0.0016, seg: 3, max: 0.03 }), PAL.recess, onPanel(x, y, 0.0004)); }
  // round the column the panels are cut away; behind them it is dark
  B.add(facing(grid(16, 12, (u, q) => { const x = WAY.x + (u * 2 - 1) * (WAY.half + 0.006), y = lerp(1.004, lerp(WAY.y0, WAY.y1, Math.pow(1 - Math.pow(Math.abs(u * 2 - 1), 2.6), 0.4545)) - 0.004, q); return [x, y, frontZ(x, Math.min(y, 1.09)) - 0.026 - Math.max(0, y - 1.10) * SLANT]; }), [0, 1.3, 1]), PAL.gap);
}

/** The dark floor in front of the dials. At the left a trough; under the switches it climbs to the panel; between them it rises to a broad arch over the column, whose
    face leans away from the driver by SLANT, with a rolled edge round the column. Three sections, front to back [z, y], run into one another from left to right.
    back(x): where it ends at the dials; sides: sections of the roof and the left side, which it goes on from, so that no seam shows */
const SLANT = 1.07;
function recessFloor(B, back, sides, rows) {
  const { x: xc, half, y0, y1 } = WAY, E = half + 0.005, zr = x => frontZ(x, 1.106) - 0.005, Z0 = zr(xc), up = y => Z0 - (y - y0) * SLANT, right = -0.2885, edge = 1.1555, left = sides[sides.length - 1];
  const TROUGH = [[0, 0.0003], [0.022, -0.0016], [0.044, 0.0002], [0.064, 0.0060], [0.082, 0.0142], [0.098, 0.0202], [0.114, 0.0234]].map(([d, h]) => [Z0 - d, y0 + h]), SWITCHES = [[Z0, y0 + 0.0020], [-0.6085, y0 + 0.0020], [-0.6185, 1.1155], [-0.6245, 1.1290], [-0.6300, 1.1450], [-0.6360, edge], [-0.6660, 1.1535]];
  /** the arch: up its leaning face to the ridge, which keeps the same distance from the column all round, then level toward the dials */
  const bow = (d, wide, foot, top) => lerp(foot, top, Math.pow(Math.max(0, 1 - Math.pow(d / wide, 2.6)), 0.4545)), arched = (x, side) => { const r = bow(Math.abs(x - xc), E + 0.013, side < 0 ? 1.1310 : edge - 0.0010, y1 + 0.0032), h = r - y0, z = up(r); return [...[0, 0.30, 0.60, 0.85].map(k => [up(y0 + h * k), y0 + h * k]), [z - 0.0035, r - 0.0012], [z - 0.0120, r], [lerp(z, back(x)[2], 0.55), lerp(r, back(x)[1], 0.45)]]; };
  const line = (x, w, side) => { const c = back(x), ARCH = arched(x, side), shift = zr(x) - Z0, P = (side < 0 ? TROUGH : SWITCHES).map((p, k) => { const s = side < 0 ? 1 - k / 7 : 1; return [x, lerp(p[1], ARCH[k][1], w), lerp(p[0], ARCH[k][0], w) + shift * s]; }); return curve([...P, [x, c[1], c[2]]], 90).map((p, i) => { const t = ss(0.55, 1, i / 90); return [lerp(x, c[0], t), p[1], p[2]]; }); };
  /** evenly along a line from its place s on */
  const even = (L, s = 0) => { const l = [0]; for (let i = 1; i < L.length; i++) l.push(l[i - 1] + Math.hypot(L[i][1] - L[i - 1][1], L[i][2] - L[i - 1][2])); const T = l[l.length - 1]; let i = 1; return Array.from({ length: rows + 1 }, (_, j) => { const w = lerp(s * T, T, j / rows); while (i < l.length - 1 && l[i] < w) i++; const t = clamp((w - l[i - 1]) / (l[i] - l[i - 1] || 1)); return L[i].map((c, k) => lerp(L[i - 1][k], c, t)); }); };
  /** where a line comes up to height y, 0..1 of its length */
  const reach = (L, y) => { let l = 0, at = 0; for (let i = 1, on = true; i < L.length; i++) { const d = Math.hypot(L[i][1] - L[i - 1][1], L[i][2] - L[i - 1][2]); if (on && L[i][1] >= y) { at = l + d * clamp((y - L[i - 1][1]) / (L[i][1] - L[i - 1][1] || 1)); on = false; } l += d; } return at / l; };
  const crown = x => bow(Math.abs(x - xc), E, y0, y1), span = (a, b, m, f = t => t) => Array.from({ length: m }, (_, i) => lerp(a, b, f(i / m)));
  const xs = [...span(rimLoop.reduce((m, [x, y]) => (y < 1.2 && x < -0.5995 ? Math.max(m, x) : m), -1), xc - E, 14, t => 1 - (1 - t) ** 1.6), ...span(xc - E, xc + E, 34, t => 0.5 - 0.5 * Math.cos(Math.PI * t)), ...span(xc + E, right, 8), right];
  const R = xs.map((x, i) => {
    const d = Math.abs(x - xc), side = Math.sign(x - xc) || 1, w = side < 0 ? 1 - ss(E, E + 0.075, d) : 1 - ss(E, right - xc, d), L = line(x, w, side), r = even(L, d < E - 1e-6 ? reach(L, crown(x)) : 0); if (i > 9) return r;
    const k = ss(0, 9, i); return r.map((p, j) => { const q = left[j]; return p.map((c, a) => lerp(q[a] + (a ? 0 : x - xs[0]) * (1 - j / rows), c, k)); }); // it grows out of the hollow at the left
  });
  for (let i = 1; i <= 5; i++) { const x = lerp(right, SPLIT, i / 5), c = back(x), top = [x, edge + 0.0004, panelZ(edge) - 0.0035]; R.push(Array.from({ length: rows + 1 }, (_, j) => { const t = ss(0.45, 1, j / rows); return [lerp(x, c[0], t), lerp(top[1], c[1], t * t), lerp(top[2], c[2], t)]; })); } // behind the upper edge of the panel with the switches
  // the corner at the left is drawn smooth: every point toward the middle of its neighbours
  const S = [...sides.slice(0, -1), ...R], a = sides.length - 5, b = sides.length + 11; for (let k = 0; k < 40; k++) for (let i = a; i < b; i++) for (let j = 1; j < rows; j++) S[i][j] = S[i][j].map((c, m) => c * 0.4 + 0.15 * (S[i - 1][j][m] + S[i + 1][j][m] + S[i][j - 1][m] + S[i][j + 1][m]));
  B.add(facing(grid(S.length - 1, rows, (u, v, i, j) => S[i][j]), [-0.43, 1.2, -0.55]), PAL.recess);
  // the edge round the column, rolled over and drawn in
  const rim = R.filter((_, i) => Math.abs(xs[i] - xc) < E + 1e-6).map(r => r[0]), n = [0, 1 / Math.hypot(1, 1 / SLANT), 1 / Math.hypot(1, SLANT)], prof = [[0, 0], [0.0016, 0.0002], [0.0032, 0.0011], [0.0045, 0.0028], [0.0050, 0.0050], [0.0050, 0.0300]];
  B.add(facing(grid(rim.length - 1, prof.length - 1, (u, v, i, j) => { const a = rim[Math.max(0, i - 1)], b = rim[Math.min(rim.length - 1, i + 1)], t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), q = i === 0 ? new THREE.Vector3(1, 0, 0) : i === rim.length - 1 ? new THREE.Vector3(-1, 0, 0) : t.cross(new THREE.Vector3(...n)).normalize(); return rim[i].map((c, k) => c + q.getComponent(k) * prof[j][0] - n[k] * prof[j][1]); }), [xc, 1.13, -0.55]), PAL.recessRim);
}

/** On the lower half of the airbag door, where its letters are */
export const onBag = (x, y, lift) => { const n = new THREE.Vector3(...slopeOf(caveWall)([x, y])), X = new THREE.Vector3(0, 1, 0).cross(n).normalize(), Y = new THREE.Vector3().crossVectors(n, X); return new THREE.Matrix4().makeBasis(X, Y, n).setPosition(x, y, caveWall(x, y) + 0.0012 + lift); };

export function buildDash(B) {
  skin(B); cave(B); behind(B); pod(B); passenger(B); knee(B); ends(B); caps(B); defroster(B); recess(B);
}

/** Road map folded to one panel, lying on the pad and following it: a flat closed packet. The eye is barely above the pad, so loose sheets on
    top of each other would show as stripes. uv spans the printed sheet. It has a texture of its own (drawMap). */
export const MAP_POSE = at(MAP.x, padY(MAP.z) + 0.001, MAP.z, -Math.atan(0.17), MAP.turn);
export function mapGeometry() {
  const wave = (u, v) => 0.0014 + 0.0005 * Math.sin(u * 6) * (1 - v), q = new THREE.Vector3(), back = MAP_POSE.clone().invert(), P = (u, v, y) => { q.set((u - 0.5) * MAP.w, 0, (0.5 - v) * MAP.h).applyMatrix4(MAP_POSE); q.y = padTop(q.x, q.z) + y; return q.applyMatrix4(back).toArray(); }, sheet = lift => grid(18, 14, (u, v) => P(u, v, wave(u, v) + lift * (1 - v) * (1 - v)));
  const edge = (u0, v0, u1, v1) => grid(18, 1, (t, k) => { const u = lerp(u0, u1, t), v = lerp(v0, v1, t); return P(u, v, wave(u, v) * k); });
  return [sheet(0), sheet(0.0022), edge(0, 0, 1, 0), edge(1, 0, 1, 1), edge(1, 1, 0, 1), edge(0, 1, 0, 0)];
}
