// Dashboard: one level pad from pillar to pillar; under it the pod with the dark recess for instruments and radio, the passenger's cave,
// the lower panel, and the curved ends. The working parts inside the recess: cockpit-gauges.js (dials) and cockpit-radio.js (radio, heater).
import { DASH, CLUSTER, MAP, padY, table, windshieldPoint } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, lathe, tube, at, lerp, clamp, ss, warp } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import * as THREE from 'three';

/** Plane of the dials: origin at the speedometer's hub, x right, y up the face, z toward the driver. Unit CLUSTER.U */
export const CLUSTER_FACE = at(...CLUSTER.hub, -CLUSTER.lean);
/** Opening of the cluster in that plane, in units: left, right, bottom, and its top at the left and at the right */
export const OPENING = { x0: -2.83, x1: 2.63, y0: -0.93, top0: 1.10, top1: 1.25 };

// ---------------------------------------------------------------- the big surfaces
const podZ = table([[0.901, -0.770], [1.000, -0.690], [1.074, -0.590], [1.092, -0.570], [1.106, -0.569], [1.122, -0.588], [1.215, -0.620], [1.330, -0.657]]);
const passZ = table([[0.901, -0.775], [1.010, -0.708], [1.066, -0.665], [1.085, -0.661], [1.135, -0.671], [1.151, -0.683], [1.281, -0.692], [1.330, -0.686]]);
/** Rear face of the dash. The valley between pod and passenger side is one soft S; both ends fall away toward the pillars. */
export function frontZ(x, y) {
  const t = clamp((Math.abs(x) - 0.705) / 0.09), z = lerp(podZ(y), passZ(y), ss(0.150, 0.224, x)); return z - t * t * (x < 0 ? lerp(0.055, 0.240, ss(0.92, 1.08, y)) : lerp(0.050, 0.170, ss(0.92, 1.08, y)));
}
/** Height of the glass over a point of the dash, or 9 where it is not under the glass */
function glassAt(x, z) { let a = -0.25, b = 1; const P = v => windshieldPoint(clamp(x / (0.842 - 0.152 * v) * 0.5 + 0.5, -0.1, 1.1), v); if (P(b)[2] < z) return 9; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (P(m)[2] < z) a = m; else b = m; } return P(a)[1]; }
/** Top of the pad */
export function padTop(x, z) { const g = glassAt(x, z) - 0.016, p = padY(z) - 0.030 * Math.pow(clamp((Math.abs(x) - 0.70) / 0.10), 2), d = p - g; return d > 0.02 ? g : d > -0.02 ? p - (d + 0.02) ** 2 / 0.08 : p; }
const browZ = x => frontZ(x, 1.328) + 0.005, browY = x => padTop(x, browZ(x) - 0.014);

const END = 0.798;
function pad(B) {
  const xs = [-END, ...Array.from({ length: 81 }, (_, i) => -0.79 + i * 1.58 / 80), END], top = [0, 0.012, 0.03, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.96, 1], R = 0.014, roll = 8;
  const foot = x => windshieldPoint(clamp(x / 1.684 + 0.5), 0)[2] + 0.010;
  B.add(facing(grid(xs.length - 1, top.length + roll, (u, v, i, j) => {
    const x = xs[i], zb = browZ(x) - R; if (j < top.length) { const z = lerp(foot(x), zb, top[j]); return [x, padTop(x, z) - 0.004 * (1 - ss(0, 0.03, top[j])), z]; }
    const a = Math.min(roll - 1, j - top.length + 1) / (roll - 1) * Math.PI, last = j === top.length + roll ? 0.012 : 0; return [x, browY(x) - R + Math.cos(a) * R, zb + Math.sin(a) * R - last];
  }, { us: xs }), [0, 1.9, 0.6]), PAL.trim);
  // dark sill between the pad and the foot of the windshield, down to the firewall
  B.add(facing(grid(44, 3, (u, v, i, j) => { const w = windshieldPoint(u, 0), x = w[0] * (1 + 0.04 * Math.abs(2 * u - 1) ** 6); return [[x, w[1] - 0.014, w[2] + 0.030], [x, w[1] - 0.010, w[2] + 0.012], [x, w[1] - 0.006, w[2] + 0.001], [x, 1.03, -1.155]][j]; }), [0, 3, 0.5]), PAL.seal);
  for (const s of [-1, 1]) B.add(facing(grid(6, 1, (u, v) => { const z = lerp(-0.98, -0.80, u); return [s * lerp(END - 0.002, 0.880, v), padTop(s * END, z) - lerp(0.006, 0.030, v), z]; }), [0, 3, 0]), PAL.seal); // and beside its ends
  // defroster: one strip of thin slots in the middle
  const cells = []; for (let i = 0; i < 12; i++) for (let k = 0; k < 4; k++) cells.push(roundRect(0.054, 0.0042, 0.0018, (i - 5.5) * 0.0625, (k - 1.5) * 0.0092, 1));
  const tilt = -Math.PI / 2 - Math.atan(0.17), M = d => at(0.003, padY(-0.874) + d, -0.874, tilt);
  B.add(plate(roundRect(0.770, 0.047, 0.010), cells, { depth: 0.006, bevel: 0.0008, max: 0.08, seg: 2 }), PAL.trim, M(0.0028)); B.add(plate(roundRect(0.762, 0.040, 0.006), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.1 }), PAL.recess, M(0.0006));
}

/** A plate drawn in x and y and laid on the face of the dash, `lift` in front of it */
const onFace = (outline, holes, lift, o = {}) => facing(warp(plate(outline, holes, { depth: 0.006, bevel: 0.0025, seg: 2, max: 0.03, ...o }), (x, y, d) => [x, y, frontZ(x, y) + lift + d]), [0, 1.35, 0.4]);
/** The same for a small part: a matrix that stands on the face with +Z out of it */
const stand = (x, y, lift = 0) => { const e = 0.004, z = frontZ(x, y), n = new THREE.Vector3(z - frontZ(x + e, y), z - frontZ(x, y + e), e).normalize(), X = new THREE.Vector3(0, 1, 0).cross(n).normalize(), Y = new THREE.Vector3().crossVectors(n, X); return new THREE.Matrix4().makeBasis(X, Y, n).setPosition(x + n.x * lift, y + n.y * lift, z + n.z * lift); };
const box = (x0, y0, x1, y1, r, step = 0) => roundRect(x1 - x0, y1 - y0, r, (x0 + x1) / 2, (y0 + y1) / 2, 5, step);
/** A door or cover: dark gap all round, then the part itself */
function cover(B, outline, lift = 0.003, mat = PAL.trim, grow = 1.012) { const c = outline.reduce((s, p) => [s[0] + p[0] / outline.length, s[1] + p[1] / outline.length], [0, 0]); B.add(onFace(outline.map(([x, y]) => [x + (x - c[0]) * (grow - 1) + Math.sign(x - c[0]) * 0.0015, y + (y - c[1]) * (grow - 1) + Math.sign(y - c[1]) * 0.0015]), [], 0.0008, { depth: 0.003, bevel: 0.0006, seg: 1 }), PAL.gap); B.add(onFace(outline, [], lift), mat); }

function face(B) {
  const top = Array.from({ length: 61 }, (_, i) => { const x = lerp(-END, END, i / 60); return [x, browY(x) - 0.012]; }), outline = [...top, [END + 0.002, 1.08], [0.794, 0.915], [0.775, 0.901], [-0.775, 0.901], [-0.794, 0.915], [-END - 0.002, 1.08]];
  const recess = fillet([[-0.619, 1.304, 0.036], [0.054, 1.312, 0.036], [0.035, 1.122, 0.036], [-0.626, 1.106, 0.030]], { step: 0.03, seg: 7 }), cave = fillet([[0.213, 1.151, 0.026], [0.716, 1.151, 0.026], [0.716, 1.311, 0.075], [0.213, 1.311, 0.075]], { step: 0.03, seg: 9 });
  B.add(facing(warp(plate(outline, [recess, cave], { depth: 0.018, bevel: 0.005, seg: 3, max: 0.022 }), (x, y, d) => [x, y, frontZ(x, y) + d]), [0, 1.25, 1]), PAL.trim);
  // passenger's cave: back wall, and the airbag door in it
  B.add(facing(grid(20, 8, (u, v) => { const x = lerp(0.205, 0.724, u), y = lerp(1.143, 1.319, v); return [x, y, frontZ(x, y) - 0.012 - 0.008 * v]; }), [0.4, 1.3, 1]), PAL.trim);
  const bag = box(0.300, 1.151, 0.620, 1.279, 0.006, 0.04); B.add(onFace(bag.map(([x, y]) => [x + Math.sign(x - 0.46) * 0.002, y + Math.sign(y - 1.215) * 0.002]), [], -0.0142, { depth: 0.002, bevel: 0.0005, seg: 1 }), PAL.gap); B.add(onFace(bag, [], -0.0100, { depth: 0.008 }), PAL.trim);
  // under the lower edge it folds back, dark, to the firewall
  B.add(facing(grid(40, 3, (u, v, i, j) => { const x = lerp(-0.80, 0.80, u); return [x, [0.903, 0.888, 0.900, 0.98][j], [frontZ(x, 0.901) - 0.004, -0.850, -0.95, -1.15][j]]; }), [0, -3, 0]), PAL.gap);
}

/** Vent: an insert with rounded slots over a dark box. slots: [left end, right end, height] */
function vent(B, outline, slots, knob, mat = PAL.trim) {
  B.add(onFace(outline, slots.map(([a, b, y]) => box(a, y - 0.0031, b, y + 0.0031, 0.003)), 0.0055, { depth: 0.006, bevel: 0.0012, max: 0.04 }), mat); B.add(onFace(outline, [], 0.0004, { depth: 0.002, bevel: 0.0004, seg: 1 }), PAL.gap);
  B.add(roundBox(0.010, 0.017, 0.012, 0.003, { n: 2 }), mat, stand(knob[0], knob[1], 0.009));
}

function fittings(B) {
  const pitch = 0.0109;
  // vents of the pod: tall D shapes, round side outward
  vent(B, fillet([[-0.726, 1.190, 0.014], [-0.637, 1.190, 0.010], [-0.637, 1.304, 0.008], [-0.690, 1.304, 0.045], [-0.726, 1.262, 0.05]], { step: 0.03 }), Array.from({ length: 8 }, (_, i) => [-0.645 - lerp(0.038, 0.070, Math.min(1, i / 4)), -0.645, 1.284 - i * pitch]), [-0.668, 1.246]);
  vent(B, fillet([[0.062, 1.247, 0.006], [0.150, 1.247, 0.006], [0.150, 1.268, 0.04], [0.118, 1.314, 0.045], [0.062, 1.314, 0.008]], { step: 0.03 }), Array.from({ length: 5 }, (_, i) => [0.068, 0.068 + lerp(0.038, 0.072, i / 4), 1.303 - i * pitch]), [0.086, 1.270]);
  vent(B, box(0.062, 1.193, 0.150, 1.243, 0.010, 0.03), Array.from({ length: 3 }, (_, i) => [0.068, 0.140, 1.230 - i * pitch * 1.1]), [0.086, 1.218]);
  // passenger's vents: upright barrels beside the glove door
  for (const [x0, y0, x1, y1] of [[0.217, 1.023, 0.286, 1.132], [0.637, 1.021, 0.700, 1.127]]) vent(B, box(x0, y0, x1, y1, 0.008, 0.03), Array.from({ length: 9 }, (_, i) => [x0 + 0.008, x1 - 0.008, y1 - 0.014 - i * 0.0100]), [(x0 + x1) / 2, (y0 + y1) / 2]);
  cover(B, fillet([[0.057, 1.102, 0.010], [0.152, 1.102, 0.014], [0.152, 1.183, 0.010], [0.060, 1.183, 0.010]], { step: 0.03 })); B.add(onFace(box(0.070, 1.130, 0.134, 1.152, 0.006), [], 0.0038, { depth: 0.002, bevel: 0.0006, seg: 1 }), PAL.recess); // cup holder, shut
  // lamp switch
  cover(B, box(-0.710, 1.104, -0.644, 1.166, 0.008), 0.004, PAL.faceplate); B.add(lathe([[0.019, 0], [0.018, 0.003], [0.0165, 0.004], [0.0155, 0.018], [0.012, 0.020], [0, 0.020]], 30), PAL.knob, stand(-0.682, 1.136, 0.004)); B.add(roundBox(0.007, 0.029, 0.010, 0.002, { n: 1 }), PAL.knob, stand(-0.682, 1.136, 0.026));
  B.add(lathe([[0.007, -0.004], [0.007, 0.004]], 18), PAL.charcoal, stand(-0.654, 1.140, 0.004).multiply(at(0, 0, 0, Math.PI / 2)));
  // glove door: convex, narrow between the vents, wide below them; latch at its upper left
  cover(B, fillet([[0.222, 0.910, 0.010], [0.706, 0.910, 0.030], [0.700, 1.008, 0.006], [0.629, 1.012, 0.006], [0.626, 1.133, 0.008], [0.296, 1.137, 0.008], [0.294, 1.014, 0.006], [0.222, 1.014, 0.006]], { step: 0.03 }), 0.004, PAL.trim, 1.004);
  B.add(onFace(box(0.325, 1.069, 0.413, 1.121, 0.012), [], 0.0046, { depth: 0.002, bevel: 0.0006, seg: 1 }), PAL.trim); B.add(onFace(box(0.340, 1.079, 0.402, 1.112, 0.006), [], 0.012, { depth: 0.008 }), PAL.trim); B.add(onFace(box(0.331, 1.080, 0.345, 1.111, 0.004), [], 0.010, { depth: 0.006 }), PAL.recess);
  // middle below: two hinged outlet covers with the lighter between them, the ashtray to the right
  cover(B, box(-0.038, 0.912, 0.104, 1.012, 0.010, 0.04), 0.003); for (const [a, b] of [[-0.031, 0.018], [0.050, 0.097]]) B.add(onFace(box(a, 0.925, b, 0.996, 0.008), [], 0.006, { depth: 0.004 }), PAL.trim);
  B.add(lathe([[0.012, 0], [0.012, 0.004], [0.009, 0.006], [0.009, 0.014], [0, 0.015]], 22), PAL.charcoal, stand(0.034, 0.986, 0.003)); cover(B, box(0.113, 0.908, 0.210, 1.017, 0.008, 0.04), 0.003); B.add(onFace(box(0.134, 0.972, 0.190, 0.990, 0.005), [], 0.0036, { depth: 0.002, bevel: 0.0005, seg: 1 }), PAL.recess);
  // under the column a slot of air for the knees; the handle that lets the parking brake go
  for (let i = 0; i < 3; i++) B.add(onFace(box(-0.456, 0.960 + i * 0.008, -0.352, 0.964 + i * 0.008, 0.002), [], 0.0008, { depth: 0.002, bevel: 0.0004, seg: 1 }), PAL.gap);
  B.add(roundBox(0.099, 0.031, 0.030, 0.009, { n: 2 }), PAL.charcoal, stand(-0.706, 0.979, 0.008));
  // ends: round demister, the switch the door presses, the fuse cover (left only)
  for (const s of [-1, 1]) {
    const D = stand(s * 0.760, 1.200, 0.001); B.add(lathe([[0.035, 0], [0.034, 0.003], [0.028, 0.004], [0.026, 0.001]], 30), PAL.trim, D); B.add(lathe([[0.026, 0.0005], [0, 0.0008]], 24), PAL.gap, D); for (let i = -2; i <= 2; i++) B.add(roundBox(0.0025, 2 * Math.sqrt(0.026 ** 2 - (i * 0.0095) ** 2), 0.003, 0.001, { n: 1, seg: 1 }), PAL.trim, D.clone().multiply(at(i * 0.0095, 0, 0.002)));
    B.add(tube([[0, 0, 0], [0, 0, 0.018]], 0.004, { n: 2, m: 10, smoothPath: false, up: [0, 1, 0] }), PAL.charcoal, stand(s * 0.782, 1.132)); B.add(lathe([[0.0095, 0], [0.008, 0.002], [0, 0.002]], 18), PAL.charcoal, stand(s * 0.782, 1.132));
  }
}

// ---------------------------------------------------------------- the dark recess
/** Panel behind radio, heater and switches: nearly upright. The parts on it stand in PANEL space: x, y as in the truck, z out of the panel. */
export const PANEL = at(0, 1.184, -0.656, -0.108);
const panelZ = y => -0.656 - (y - 1.184) * Math.tan(0.108), SPLIT = -0.252;
function recess(B) {
  const O = OPENING, U = CLUSTER.U, v = new THREE.Vector3(), dial = (x, y) => v.set(x * U, y * U, 0.004).applyMatrix4(CLUSTER_FACE).toArray(), front = (x, y) => [x, y, frontZ(x, y) - 0.010];
  // outline of the hole at the front and of the cluster at the back, side by side; at the corners toward the radio it steps back to the switch panel
  const A = [-0.624, 1.308], B1 = [SPLIT, 1.316], C1 = [SPLIT, 1.108], D = [-0.632, 1.100], arch = x => O.y0 + 0.18 * ss(-0.75, 0.30, x) * ss(1.45, 0.47, x), pairs = [];
  const side = (n, f, g) => { for (let i = 0; i < n; i++) pairs.push([f(i / n), g(i / n)]); }, mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)], pan = (x, y) => [x, y, panelZ(y)];
  side(14, t => front(...mix(A, B1, t)), t => dial(lerp(O.x0, O.x1, t), lerp(O.top0, O.top1, t))); side(1, () => front(...B1), () => dial(O.x1, O.top1)); side(8, t => pan(...mix(B1, C1, t)), t => dial(O.x1, lerp(O.top1, O.y0, t))); side(1, () => pan(...C1), () => dial(O.x1, O.y0));
  side(24, t => front(...mix(C1, D, t)), t => { const x = lerp(O.x1, O.x0, t); return dial(x, arch(x)); }); side(8, t => front(...mix(D, A, t)), t => dial(O.x0, lerp(O.y0, O.top0, t)));
  B.add(facing(grid(pairs.length, 6, (u, q, i) => { const [a, b] = pairs[i % pairs.length]; return a.map((c, k) => lerp(c, b[k], q)); }), [-0.43, 1.2, -0.66]), PAL.recess);
  // the shallow right half: walls, then the panel
  const wall = [[SPLIT, 1.318], [-0.10, 1.320], [0.060, 1.322], [0.060, 1.215], [0.040, 1.110], [-0.10, 1.108], [SPLIT, 1.108]], W = fillet(wall, { closed: false, step: 0.03 });
  B.add(facing(grid(W.length - 1, 2, (u, q, i) => { const a = front(...W[i]); return [a[0], a[1], lerp(a[2], panelZ(a[1]) - 0.002, q)]; }), [-0.1, 1.21, -0.62]), PAL.recess);
  B.add(facing(grid(12, 8, (u, q) => { const x = lerp(SPLIT, 0.066, u), y = lerp(1.100, 1.326, q); return [x, y, panelZ(y)]; }), [-0.1, 1.2, 1]), PAL.recess);
  const on = (x, y, z = 0) => PANEL.clone().multiply(at(x, (y - 1.184) / Math.cos(0.108), z)), block = (x, y, w, h, m = PAL.recess) => B.add(plate(roundRect(w, h, 0.004), [], { depth: 0.008, bevel: 0.002, max: 0.03 }), m, on(x, y, 0.007));
  // column of switches: blank, cargo lamp rocker, the key switch that turns the airbag off; two blanks below
  block(-0.2165, 1.276, 0.047, 0.054); block(-0.2165, 1.230, 0.047, 0.035); B.add(roundBox(0.036, 0.022, 0.010, 0.003, { n: 2 }), PAL.faceplate, on(-0.2165, 1.230, 0.009).multiply(at(0, 0, 0, 0.12)));
  block(-0.2165, 1.188, 0.047, 0.045); B.add(lathe([[0.013, 0], [0.012, 0.003], [0.009, 0.0035], [0, 0.0035]], 24), PAL.steel, on(-0.2165, 1.188, 0.007)); B.add(roundBox(0.0022, 0.013, 0.002, 0.0008, { n: 1, seg: 1 }), PAL.print, on(-0.2165, 1.188, 0.0106)); block(-0.2165, 1.143, 0.051, 0.030);
  // pocket below the heater
  B.add(plate(roundRect(0.156, 0.050, 0.012), [roundRect(0.142, 0.038, 0.009)], { depth: 0.012, bevel: 0.002, max: 0.03 }), PAL.recessRim, on(-0.080, 1.130, 0.011)); B.add(plate(roundRect(0.146, 0.042, 0.008), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.05 }), PAL.gap, on(-0.080, 1.130, 0.0012));
}

export function buildDash(B) {
  pad(B); face(B); fittings(B); recess(B);
}

/** Road map folded to one panel, lying on the pad: a closed packet with its top fold sprung open a little. The eye is barely above the pad, so loose sheets on
    top of each other would show as stripes. uv spans the printed sheet. It has a texture of its own (drawMap). */
export const MAP_POSE = at(MAP.x, padY(MAP.z) + 0.001, MAP.z, -Math.atan(0.17), MAP.turn);
export function mapGeometry() {
  const wave = (u, v) => 0.0045 + 0.0012 * Math.sin(u * 6) * (1 - v), P = (u, v, y) => [(u - 0.5) * MAP.w, y, (0.5 - v) * MAP.h], sheet = lift => grid(18, 14, (u, v) => P(u, v, wave(u, v) + lift * (1 - v) * (1 - v)));
  const edge = (u0, v0, u1, v1) => grid(18, 1, (t, k) => { const u = lerp(u0, u1, t), v = lerp(v0, v1, t); return P(u, v, wave(u, v) * k); });
  return [sheet(0), sheet(0.006), edge(0, 0, 1, 0), edge(1, 0, 1, 1), edge(1, 1, 0, 1), edge(0, 1, 0, 0)];
}
