// Dashboard: padded top with binnacle, bezel with cluster/radio/heater openings, vents, glovebox, knee panel.
import * as THREE from 'three';
import { windshieldPoint } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, tube, lathe, at, lerp, clamp, ss } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

/** Instrument opening and face, truck space. Shared with cockpit-gauges.js */
export const CLUSTER = { x: -0.40, y: 1.139, w: 0.412, h: 0.138 };
/** Bezel plane: local XY → truck space. Leans away from the driver at the top. */
export const BEZEL = at(0, 1.0, -0.632, -0.165);
const LEAN = 0.165, clusterY = (CLUSTER.y - 1.0) / Math.cos(LEAN) + 0.002;
/** Plane of the instrument face, sunk behind the bezel. */
export const CLUSTER_FACE = BEZEL.clone().multiply(at(CLUSTER.x, clusterY, -0.0615));
export const RADIO = { x: 0.085, y: 0.004, w: 0.182, h: 0.054 };   // centre on the bezel plane
export const HVAC = { x: 0.085, y: -0.066, w: 0.182, h: 0.052 };

const lip = 0.020;                                     // thickness of the pad's rolled edge

/** Rear edge of the pad seen from behind: [x, y, tangent-normal nx, ny, hump 0..1] */
function padEdge() {
  const base = 1.129, top = 1.249;
  const pts = fillet([[-0.752, base - 0.012], [-0.735, base, 0.02], [-0.655, base, 0.045], [-0.622, top - 0.006, 0.050], [-0.40, top + 0.010, 0.9], [-0.178, top - 0.006, 0.050], [-0.142, base, 0.045], [0.735, base, 0.02], [0.752, base - 0.012]], { closed: false, seg: 8, step: 0.016 });
  return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty); tx /= l; ty /= l; return [p[0], p[1], -ty, tx, clamp((p[1] - base) / (top - base))]; });
}

export function buildDash(B) {
  const E = padEdge(), N = E.length;
  // ---------------------------------------------------------------- padded top: windshield → lip → rolled under
  const back = x => windshieldPoint((x / 0.80 + 1) / 2, 0)[2] + 0.012;
  const rows = []; // [t, kind]
  for (let i = 0; i <= 26; i++) rows.push(i / 26);
  const roll = 8, under = 6;
  const pad = grid(N - 1, rows.length - 1 + roll + under, (u, v, i, j) => {
    const [x, y, nx, ny, h] = E[i]; const zl = lerp(-0.604, -0.655, ss(0.1, 0.9, h));
    if (j < rows.length) { // top sheet, t: 0 at the windshield → 1 at the lip
      const t = rows[j], zb = back(x), z = lerp(zb, zl - lip * 0.5, t), base = 1.129, d = (zl - z);           // metres ahead of the lip
      const hump = 1 - ss(0.035, 0.27, d), crown = 0.007 * Math.sin(Math.min(1, t * 1.05) * Math.PI) - 0.012 * (1 - ss(0, 0.16, t));
      const tray = -0.006 * ss(0.10, 0.14, x) * (1 - ss(0.62, 0.66, x)) * ss(0.18, 0.26, t) * (1 - ss(0.80, 0.88, t)); // shallow moulded tray in front of the passenger
      return [x, Math.min(y, base) + Math.max(0, y - base) * hump + crown + tray, z];
    }
    const k = j - rows.length + 1;
    if (k <= roll) { const a = k / roll * Math.PI, r = lip / 2; const inn = r - Math.cos(a) * r, fw = Math.sin(a) * r; return [x - nx * inn, y - ny * inn, zl - r + fw]; }
    const q = (k - roll) / under; return [x - nx * lip, y - ny * lip, zl - lip / 2 - q * lerp(0.045, 0.075, h)];
  });
  B.add(facing(pad, [-0.1, 1.9, 0.6]), PAL.pad);
  // dark sill between the pad and the foot of the windshield, down to the firewall
  B.add(facing(grid(40, 3, (u, v, i, j) => { const w = windshieldPoint(u, 0); return [[w[0], 1.112, w[2] + 0.030], [w[0], 1.1115, w[2] + 0.010], [w[0], 1.098, w[2] - 0.002], [w[0], 1.03, -1.0]][j]; }), [0, 3, 0.5]), PAL.black);
  // stitched seam line along the roll: a thin raised bead
  B.add(tube(E.filter((_, i) => i % 2 === 0).map(([x, y, , , h]) => [x, y + 0.0004, lerp(-0.604, -0.655, ss(0.1, 0.9, h)) - 0.030]), 0.0011, { n: 180, m: 5 }), PAL.padSeam);

  // stops the light in the slit between the rolled edge and the wall of the instrument recess, at the upper corners of the hood
  for (const x of [-0.193, -0.607]) B.add(facing(grid(1, 1, (u, v) => [x + (u - 0.5) * 0.018, 1.187 + (v - 0.5) * 0.026, -0.700]), [-0.4, 1.53, 0.06]), PAL.black);
  // ---------------------------------------------------------------- defroster grilles
  for (const [cx, w] of [[-0.40, 0.44], [0.34, 0.44]]) {
    const holes = []; for (let i = 0; i < 26; i++) holes.push(roundRect(w / 26 - 0.0055, 0.024, 0.003, (i - 12.5) * w / 26, 0, 1));
    const g = plate(roundRect(w + 0.028, 0.044, 0.010), holes, { depth: 0.006, bevel: 0.001, max: 0.06, seg: 2 });
    const zc = back(cx) + 0.060; const M = at(cx, 1.1335, zc, -Math.PI / 2 + 0.05); B.add(g, PAL.trimDark, M);
    B.add(plate(roundRect(w + 0.01, 0.034, 0.004), [], { depth: 0.001, bevel: 0.0004, seg: 1, max: 0.08 }), PAL.black, at(cx, 1.1292, zc, -Math.PI / 2 + 0.05));
  }

  // ---------------------------------------------------------------- driver and centre bezel (local XY plane)
  const under2 = E.filter(e => e[0] > -0.72 && e[0] < 0.285).map(([x, y, nx, ny]) => [x - nx * lip * 0.7, (y - ny * lip * 0.7 - 1.0) / Math.cos(LEAN)]);
  const outline = [...under2, [0.285, -0.02], ...fillet([[0.285, -0.02], [0.262, -0.155, 0.03], [-0.108, -0.155, 0.03], [-0.150, 0.020, 0.03], [-0.72, 0.020, 0.012], [-0.72, 0.10]], { closed: false, step: 0.03 }).slice(1, -1)];
  const cy = clusterY;
  const vent = (x, y, w, h) => roundRect(w, h, 0.008, x, y, 4);
  const holes = [roundRect(CLUSTER.w, CLUSTER.h, 0.026, CLUSTER.x, cy, 8, 0.03), roundRect(RADIO.w + 0.004, RADIO.h + 0.004, 0.004, RADIO.x, RADIO.y, 3), roundRect(HVAC.w + 0.004, HVAC.h + 0.004, 0.006, HVAC.x, HVAC.y, 3), vent(0.022, 0.061, 0.098, 0.044), vent(0.150, 0.061, 0.098, 0.044), vent(-0.672, 0.062, 0.062, 0.050)];
  B.add(plate(outline, holes, { depth: 0.022, bevel: 0.0035, seg: 3, max: 0.040 }), PAL.bezel, BEZEL);
  // cluster tunnel: dark walls back to the instrument face
  const tun = [roundRect(CLUSTER.w - 0.001, CLUSTER.h - 0.001, 0.026, CLUSTER.x, cy, 8, 0.03)]; const tl = tun[0];
  B.add(facing(grid(tl.length, 5, (u, v, i, j) => { const p = tl[i % tl.length], s = 1 - j / 5 * 0.035; return [CLUSTER.x + (p[0] - CLUSTER.x) * s, cy + (p[1] - cy) * s, -0.010 - j / 5 * 0.052]; }, { closeU: true }), [CLUSTER.x, cy, -0.02]), PAL.blackPlastic, BEZEL);

  // ---------------------------------------------------------------- vents
  const louvre = (x, y, w, h, slats, fins) => {
    B.add(plate(roundRect(w + 0.004, h + 0.004, 0.008, x, y, 4), [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.05 }), PAL.black, BEZEL.clone().multiply(at(0, 0, -0.034)));
    const wl = roundRect(w, h, 0.008, x, y, 4, 0.02); B.add(facing(grid(wl.length, 3, (u, v, i, j) => [wl[i % wl.length][0], wl[i % wl.length][1], -0.012 - j / 3 * 0.022], { closeU: true }), [x, y, -0.02]), PAL.blackPlastic, BEZEL);
    for (let i = 0; i < slats; i++) B.add(roundBox(w - 0.002, 0.0022, 0.016, 0.0009, { n: 3, seg: 2 }), PAL.trimDark, BEZEL.clone().multiply(at(x, y + ((i + 0.5) / slats - 0.5) * (h - 0.004), -0.012, 0.32)));
    for (let i = 0; i < fins; i++) B.add(roundBox(0.0018, h - 0.004, 0.010, 0.0008, { n: 2, seg: 1 }), PAL.blackPlastic, BEZEL.clone().multiply(at(x + ((i + 0.5) / fins - 0.5) * (w - 0.006), y, -0.024, 0, 0.2)));
    B.add(roundBox(0.010, 0.009, 0.010, 0.002, { n: 1, seg: 2 }), PAL.trimDark, BEZEL.clone().multiply(at(x, y, -0.004)));
  };
  louvre(0.022, 0.061, 0.096, 0.042, 5, 8); louvre(0.150, 0.061, 0.096, 0.042, 5, 8); louvre(-0.672, 0.062, 0.060, 0.048, 5, 5);

  

  // ---------------------------------------------------------------- passenger side: upper face, glovebox with a real gap
  const PS = at(0, 1.0, -0.632, -0.165);
  B.add(plate(fillet([[0.264, -0.150, 0.010], [0.735, -0.150, 0.03], [0.742, 0.118, 0.01], [0.2885, 0.118], [0.2885, -0.020]], { step: 0.05 }), [roundRect(0.372, 0.150, 0.014, 0.515, -0.052, 5, 0.04), vent(0.690, 0.078, 0.062, 0.050)], { depth: 0.020, bevel: 0.003, seg: 3, max: 0.05 }), PAL.lower, PS);
  B.add(plate(roundRect(0.3655, 0.1435, 0.012, 0.515, -0.052, 5, 0.04), [], { depth: 0.018, bevel: 0.0035, seg: 4, max: 0.03, bulge: (x, y) => 0.004 * (1 - ((x - 0.515) / 0.183) ** 2) * (1 - ((y + 0.052) / 0.072) ** 2) }), PAL.lower, PS.clone().multiply(at(0, 0, 0.0015)));
  B.add(plate(roundRect(0.38, 0.156, 0.012, 0.515, -0.052), [], { depth: 0.002, bevel: 0.0004, seg: 1, max: 0.08 }), PAL.black, PS.clone().multiply(at(0, 0, -0.016)));
  B.add(roundBox(0.062, 0.020, 0.010, 0.004, { n: 3 }), PAL.blackPlastic, PS.clone().multiply(at(0.515, -0.004, 0.006))); // latch
  { const M0 = BEZEL.clone(); BEZEL.copy(PS); louvre(0.690, 0.078, 0.060, 0.048, 5, 5); BEZEL.copy(M0); }
  B.add(roundBox(0.36, 0.0022, 0.0022, 0.0009, { n: 6, seg: 1 }), PAL.chromeDull, PS.clone().multiply(at(0.515, 0.042, 0.0005)));

  // ---------------------------------------------------------------- knee panel under everything, folds back to the firewall
  const prof = fillet([[1.045, -0.640], [0.99, -0.628, 0.02], [0.855, -0.604, 0.03], [0.70, -0.612, 0.05], [0.655, -0.66, 0.03], [0.64, -0.92]], { closed: false, seg: 6, step: 0.02 });
  B.add(facing(grid(50, prof.length - 1, (u, v, i, j) => { const x = lerp(-0.752, 0.752, u), p = prof[j], c = 0.014 * ss(0.68, 0.76, Math.abs(x)); return [x, p[0] - c * (p[0] > 0.8 ? 0 : -1), p[1] - 0.012 - c * 2]; }), [0, 0.9, 1]), PAL.lower);
  // steering column cover split line and ashtray / cup holder drawer
  B.add(plate(roundRect(0.176, 0.040, 0.006, 0.085, -0.192, 4, 0.04), [], { depth: 0.012, bevel: 0.003, max: 0.03 }), PAL.lower, at(0, 1.0, -0.600, -0.10));
  B.add(roundBox(0.05, 0.008, 0.008, 0.003, { n: 2 }), PAL.trimDark, at(0.085, 0.796, -0.578, -0.1));
  // dash end caps
  for (const s of [-1, 1]) {
    const pr = fillet([[-0.92, 1.108], [-0.62, 1.112, 0.012], [-0.622, 0.86, 0.02], [-0.64, 0.66, 0.03], [-0.92, 0.64]], { step: 0.03 });
    B.add(facing(plateYZ(pr, s * 0.7525), [s * 2, 1, -0.7]), PAL.lower);
  }
}
/** flat panel in the plane x = const from a [z,y] outline */
function plateYZ(o, x) { const g = plate(o, [], { depth: 0.002, bevel: 0.0005, seg: 1, max: 0.06 }); g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0))); g.translate(x, 0, 0); return g; }

// ---------------------------------------------------------------- small things that make it somebody's truck
/** Pull-out cup holder with a paper coffee cup. */
export function buildCup(B) {
  const x = 0.085, y = 0.800, z = -0.520;
  B.add(roundBox(0.160, 0.012, 0.130, 0.005, { n: [6, 1, 5], seg: 3 }), PAL.trimDark, at(x, y, z - 0.005));
  const paper = { c: [0.60, 0.57, 0.50], r: 0.75, l: 1, s: 0.6, d: 0 }, sleeve = { c: [0.150, 0.098, 0.060], r: 0.92, l: 2, s: 0.5, d: 0 }, lid = { c: [0.028, 0.026, 0.025], r: 0.38, l: 1, s: 0.3, d: 0 };
  const M = at(x, y - 0.045, z, -Math.PI / 2);
  B.add(lathe([[0, 0.002], [0.0275, 0], [0.0285, 0.002], [0.0385, 0.108], [0.0395, 0.110], [0.0395, 0.112]], 40), paper, M);
  B.add(lathe([[0.0312, 0.034], [0.0322, 0.034], [0.0326, 0.036], [0.0374, 0.086], [0.0370, 0.088], [0.0355, 0.088]], 40), sleeve, M);
  B.add(lathe([[0.0385, 0.106], [0.0412, 0.106], [0.0415, 0.111], [0.0398, 0.114], [0.0385, 0.121], [0.0360, 0.1225], [0.0345, 0.119], [0.0, 0.1185]], 40), lid, M);
}
/** Road map folded to one panel, slightly sprung open. uv spans the printed sheet. Returned separately: it has its own texture. */
export function mapGeometry() {
  const fold = (k, lift) => grid(18, 14, (u, v) => { const x = (u - 0.5) * 0.225, y = (v - 0.5) * 0.105, open = (1 - v) * (1 - v); return [x + 0.0008 * k, 0.0011 * k + lift * open * 0.017 + 0.0012 * Math.sin(u * 6 + k * 2) * (1 - v), -y + 0.0006 * k]; });
  return [fold(0, 0), fold(1, 0.42), fold(2, 0.75), fold(3, 1)];
}
