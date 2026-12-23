// The greenhouse from inside: pillar covers and seals round the side windows, headliner, visors, grab handle, belt anchors, rear panel, interior mirror housing.
import { MIRROR, REAR_WINDOW, SIDE_GLASS_Z, SIDE_WINDOW, sideGlassX, sideSkinX, table, windshieldPoint } from '../core/dims.js';
import { cabBackZ } from '../core/body-lines.js';
import { grid, cells, facing, fillet, roundRect, plate, roundBox, sweep, tube, curve, lathe, loft, at, lerp, clamp, ss, circle, warp, outward } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';
import { MIRRORS, insideOutline } from './cockpit-mirror.js';

const MIRRORED = at(0, 0, 0, 0, 0, 0, [-1, 1, 1]), both = (B, g, m) => { B.add(g, m); B.add(g, m, MIRRORED); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Inner face of the panel behind the seat */
export const rearZ = y => cabBackZ(y) - 0.030;
const HEAD_X = 0.665, HEADER_Z = 0.172;
const headFront = x => { const p = windshieldPoint(clamp(x / 1.38 + 0.5), 1); return [p[0], p[1] - 0.004, p[2] + 0.006]; };
/** Headliner: straight from the top of the glass up to 1.752 over the seat, crowned across */
export function linerY(x, z) {
  const f = headFront(x), t = clamp((z - f[2]) / 0.50), k = t - 0.10 * ss(0.5, 1, t) * (1 - t) * 2; return lerp(f[1], 1.752 - 0.042 * Math.pow(Math.min(1.1, Math.abs(x) / HEAD_X), 3), k);
}
/** Outline of the side window [z, y] with its bends as curves: up the pillar, over the big arc, along the roof, down the back */
const ARCH = curve(SIDE_WINDOW.slice(0, 9).map(([z, y]) => [z, y, 0]), 44).map(([z, y]) => [z, y]);
const BACK_EDGE = SIDE_WINDOW.slice(9).map(([z, y], i) => [z, y, [0.40, 0.045, 0.09, 0.05, 0.014][i]]);

/** Where the cover of the back pillar is: x for a point beside the rear window, right side; sides() fills it in */
let pillarX;

export function buildCab(B) {
  sides(B); seals(B); ceiling(B); visors(B); handle(B); anchors(B); rearPanel(B); interiorMirror(B);
}

/** One smooth cover per side, all round the window except the sill: along the windshield, over the window, down the back pillar to the rear panel.
    Across, it is a side face and a front face with a broad roll between them, and small radii where it dives under the seals and the headliner. */
function sides(B) {
  const path = fillet([[-0.955, 1.050], ...ARCH, ...BACK_EDGE.slice(0, 4), [0.186, 1.165, 0.03], [0.234, 1.138, 0.02], [0.236, 1.060]], { closed: false, seg: 5, step: 0.030 }), n = path.length;
  const E = path.map(([z, y], i) => [sideGlassX(Math.max(y, 1.144)) - 0.013 - (z > 0.1 ? 0.030 * ss(1.20, 1.10, y) : 0), y, z]);
  // its other edge: the windshield, the headliner, the corner of the roof, the frame of the rear window
  const back = y => [sideSkinX(y) - 0.068, y, rearZ(y) + 0.012], edge = [];
  for (let i = 0; i <= 60; i++) { const p = windshieldPoint(0.9974, lerp(-0.36, 0.995, i / 60)); edge.push([p[0] - 0.001, p[1], p[2] + 0.002]); } // it laps over the black border, of which only a thin line shows
  for (let i = 0; i <= 40; i++) { const z = lerp(-0.474, 0.150, i / 40), x = lerp(0.685, 0.652, ss(-0.500, -0.330, z)); edge.push([x, linerY(x, z) - 0.001, z]); }
  edge.push([0.655, 1.7045, 0.185], [0.663, 1.703, 0.225], [0.674, 1.700, 0.262], [0.685, 1.691, 0.301], [0.689, 1.670, 0.311]); for (let i = 0; i <= 30; i++) edge.push(back(lerp(1.64, 1.04, i / 30)));
  const len = [0]; for (let i = 1; i < edge.length; i++) len.push(len[i - 1] + Math.hypot(...sub(edge[i], edge[i - 1]))); const onEdge = s => { let i = 1; while (i < len.length - 1 && len[i] < s) i++; const t = clamp((s - len[i - 1]) / (len[i] - len[i - 1])); return edge[i].map((c, k) => lerp(edge[i - 1][k], c, t)); };
  // straight across from every point of the window's edge; then evened out, so that the corners open like a fan
  const T = E.map((_, i) => unit(sub(E[Math.min(n - 1, i + 1)], E[Math.max(0, i - 1)]))); let S = [], from = 0; for (let i = 0; i < n; i++) { let s = from; while (s < len[len.length - 1] && dot(sub(onEdge(s), E[i]), T[i]) < 0) s += 0.004; S.push(from = s); }
  for (let k = 0; k < 14; k++) S = S.map((s, i) => (i && i < n - 1 ? (S[i - 1] + 2 * s + S[i + 1]) / 4 : s));
  const rings = E.map((e, i) => {
    const o = onEdge(S[i]), d = sub(o, e), L = Math.hypot(...d), a = unit(d); let nn = unit(cross(a, T[i])); if (dot(nn, sub([0, 1.35, -0.2], e)) < 0) nn = nn.map(x => -x);
    const [, y, z] = e, roof = ss(-0.50, -0.34, z) * ss(1.56, 1.66, y), rear = ss(0.10, 0.17, z) * (1 - roof * 0.5), H = lerp(lerp(0.0300, 0.0100, roof), 0.013, rear), k = lerp(0.54, 0.50, roof), under = lerp(-0.0005, -0.030, Math.max(roof, rear)); // at the windshield it ends on the glass
    return fillet([[-0.001, -0.022], [0, 0.0045, 0.0045], [k * L, H, lerp(0.30, 0.7, roof) * L], [L - 0.001, 0.0035, 0.006], [L + 0.001, under]], { closed: false, seg: 5 }).map(([p, q]) => { const s = clamp(p / L), h = q + 0.0022 * Math.sin(Math.PI * s); return [0, 1, 2].map(c => e[c] + a[c] * p + nn[c] * h); });
  });
  const post = path.map((p, i) => [p, rings[i]]).filter(([[z, y]]) => z > 0.12 && y > 1.2 && y < 1.66).map(([[, y], r]) => [y, table(r.map(p => [p[2], p[0]]))]).reverse();
  pillarX = (z, y) => { let i = 1; while (i < post.length - 1 && post[i][0] < y) i++; const [a, b] = [post[i - 1], post[i]]; return lerp(a[1](z), b[1](z), (y - a[0]) / (b[0] - a[0])); };
  both(B, facing(grid(rings[0].length - 1, n - 1, (u, v, i, j) => rings[j][i]), [0, 1.35, -0.2]), PAL.trim);
  // lower part of the back pillar, beside the seat
  both(B, facing(grid(12, 10, (u, v, i) => { const y = lerp(0.47, 1.10, v), r = [0.016, 0.004, 0][i] ?? 0; return [lerp(0.850, 0.800, ss(0, 1, u)) + r, y, [0.232, 0.234, 0.238][i] ?? lerp(0.238, 0.345, (i - 2) / 10)]; }), [0, 0.8, -0.3]), PAL.trim);
  // closing pieces: under the corner of the roof, and where window, door and pillar meet
  const under = [[0.600, 1.748], [0.640, 1.743], [0.660, 1.735], [0.680, 1.722], [0.690, 1.708], [0.700, 1.690], [0.708, 1.670], [0.7125, 1.655]]; // a centimetre under the skin, all along
  for (const [deep, pal] of [[[[0.130, 0], [0.225, 0]], PAL.recess], [[[0.225, 0], [0.290, 0], [0.310, 0.010], [0.322, 0.018]], PAL.trim]]) both(B, facing(grid(under.length - 1, deep.length - 1, (u, v, i, j) => { const [z, d] = deep[j]; return [under[i][0] - d, under[i][1] - d, z]; }), [0, 1.2, 0.2]), pal);
  both(B, facing(grid(1, 3, (u, v) => { const y = lerp(1.110, 1.225, v); return [sideGlassX(y) - 0.006, y, lerp(0.176, 0.262, u)]; }), [0, 1.2, 0.2]), PAL.seal);
  // dark shell behind doors, pillars and kick panels, so no daylight shows through joints
  both(B, facing(grid(16, 6, (u, v) => { const y = lerp(0.44, 1.150, v); return [Math.min(0.872, sideSkinX(y) - 0.04), y, lerp(-1.13, 0.36, u)]; }), [0, 0.8, -0.2]), PAL.recess); // and none falls through: this one casts a shadow
}

function seals(B) {
  // Between cover and pane: the round weatherstrip of the body, a glimpse of the painted door frame, the channel the pane runs in. The line of SIDE_WINDOW is the channel's outer edge
  const W = fillet([[...ARCH[0], 0.012], ...ARCH.slice(1), ...BACK_EDGE], { seg: 4, step: 0.06 }), n = W.length;
  const sec = fillet([[0.008, 0.004], [0.008, -0.0130], [0.0045, -0.0205, 0.0050], [-0.0050, -0.0205, 0.0050], [-0.0050, -0.0135], [-0.0062, -0.0130], [-0.0062, -0.0035], [-0.0090, -0.0035], [-0.0100, -0.0085, 0.0016], [-0.0165, -0.0070, 0.0016], [-0.0165, 0.004]], { seg: 4 }), N = sec.length; // [away from the pane, out of the cabin]
  const paint = sec.findIndex(([o, c]) => o === -0.0062 && c === -0.0130);
  const rings = W.map(([z, y], i) => { const a = W[(i + n - 1) % n], b = W[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), mz = -(b[1] - a[1]) / l, my = (b[0] - a[0]) / l; return sec.map(([o, c]) => { const Y = y + my * o; return [sideGlassX(Y) + c, Y, z + mz * o]; }); });
  const all = outward(grid(N, n, (u, v, i, j) => rings[j][i], { closeU: true, closeV: true }));
  const bare = (i, j) => i === paint && W[j][1] > 1.18 && W[(j + 1) % n][1] > 1.18; both(B, cells(all, N, (i, j) => !bare(i, j)), PAL.seal); both(B, cells(all, N, bare), PAL.jamb);
  // the foot of the door mirror: a black plate in the front corner, the bar the pane runs in, and the trim piece that hides the screws from inside
  const tri = [[-0.895, 1.144], [-0.830, 1.245], [SIDE_GLASS_Z, 1.307], [SIDE_GLASS_Z, 1.145]], inward = (g, off) => facing(warp(g, (z, y, d) => [sideGlassX(y) - off - d, y, z]), [0, 1.3, 0]);
  both(B, inward(plate(tri, [], { depth: 0.004, bevel: 0.001, seg: 1, max: 0.04 }), 0.010), PAL.seal);
  both(B, loft([1.140, 1.18, 1.24, 1.314].map(y => fillet([[SIDE_GLASS_Z - 0.004, 0.004], [SIDE_GLASS_Z + 0.016, 0.004], [SIDE_GLASS_Z + 0.016, -0.014, 0.004], [SIDE_GLASS_Z - 0.004, -0.016, 0.004]], { seg: 2 }).map(([z, c]) => [sideGlassX(y) + c, y, z]))), PAL.seal);
  both(B, inward(plate(fillet([[-0.787, 1.136], [-0.787, 1.284, 0.008], [-0.800, 1.268, 0.03], [-0.832, 1.228, 0.03], [-0.884, 1.146], [-0.888, 1.136]], { seg: 4, step: 0.03 }), [], { depth: 0.014, bevel: 0.006, seg: 3, max: 0.03, bulge: (z, y) => 0.012 * ss(1.24, 1.13, y) }), 0.026), PAL.trim);
  // round the windshield: along the foot, where the pad does not reach the glass
  B.add(facing(grid(40, 3, (u, w, i, j) => { const p = windshieldPoint(lerp(0.004, 0.996, u), 0), a = [0, 0.003, 0.011, 0.013][j], up = j === 1 || j === 2 ? 1 : 0; return [p[0], p[1] + a * 0.63 - 0.003 * up, p[2] + a * 0.78 + 0.004 * up]; }), [0, 1.4, 1]), PAL.seal);
}

const VISOR = { x: 0.360, z: -0.402, tilt: 0.105, roll: 0.064, drop: 0.0155 }; // it leans with the liner, both ways
const place = (M, p) => { const e = M.elements; return [0, 1, 2].map(k => e[k] * p[0] + e[k + 4] * p[1] + e[k + 8] * p[2] + e[k + 12]); };
/** Profile of the rear header panel, front to back [z, y]: a lip under the headliner, the flat with the lamp, a hollow, the roll above the window */
const HEADER = fillet([[HEADER_Z - 0.001, 1.757], [HEADER_Z - 0.001, 1.7455, 0.004], [0.252, 1.7385, 0.016], [0.263, 1.7245, 0.010], [0.284, 1.7225, 0.013], [0.304, 1.7030, 0.013], [REAR_WINDOW.z1 - 0.018, REAR_WINDOW.y1 + 0.004]], { closed: false, seg: 5 });
const headerY = (x, y, z) => y - 0.042 * Math.pow(Math.abs(x) / HEAD_X, 3) * (1 - 0.75 * clamp((z - HEADER_Z) / 0.13)), roofLine = table(HEADER.slice(3));

function ceiling(B) {
  // one moulded shell, let in a little where the visors rest
  const rest = (x, z) => 0.007 * ss(0.255, 0.195, Math.abs(Math.abs(x) - VISOR.x)) * ss(0.125, 0.080, Math.abs(z - VISOR.z));
  B.add(facing(grid(56, 34, (u, v) => { const k = u * 2 - 1, f = headFront(k * 0.69), z = lerp(f[2], HEADER_Z + 0.010, v), x = lerp(f[0], k * 0.672, Math.min(1, v * 4)); return [x, linerY(x, z) + rest(x, z), z]; }), [0, 0, 0]), PAL.headliner);
  // rear header: one smooth panel from the headliner round to the head of the window, with a joint at each corner cap
  const across = [...Array.from({ length: 13 }, (_, i) => 0.520 * i / 12), 0.543, 0.566, 0.590, 0.615, 0.640, 0.665, 0.690, 0.708].flatMap(x => (x ? [-x, x] : [0])).sort((a, b) => a - b);
  B.add(facing(grid(across.length - 1, HEADER.length - 1, (u, v, i, j) => { const x = across[i], [z, y] = HEADER[j]; return [x, headerY(x, y, z), z]; }), [0, 1.2, -0.2]), PAL.trim);
  // the joint: over the header, then down the panel behind the seat to the rubber of the window
  const joint = HEADER.map(([z, y], i) => { const a = HEADER[Math.max(1, i) - 1], b = HEADER[Math.min(HEADER.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.0004; return [z + (b[1] - a[1]) / l, headerY(0.520, y, z) - (b[0] - a[0]) / l]; }).slice(1).filter(([z, y]) => z < rearZ(y) - 0.0004);
  { const [, y] = joint[joint.length - 1]; for (let i = 0; i <= 9; i++) { const Y = lerp(y, REAR_WINDOW.y1 + 0.0045, i / 9), t = clamp((REAR_WINDOW.y1 + 0.011 - Y) / 0.007); joint.push([rearZ(Y) - 0.0004 + 0.007 * (1 - Math.sqrt(1 - t * t)), Y]); } }
  for (const s of [-1, 1]) {
    B.add(sweep(joint.map(([z, y]) => [s * 0.520, y, z]), circle(0.0007, 6), { up: [1, 0, 0] }), PAL.joint);
    // coat hook: a broad flat tongue off the roll, turned up at its tip, a screw in its foot
    B.add(sweep(curve([[s * 0.37, 1.7185, 0.292], [s * 0.37, 1.7100, 0.283], [s * 0.37, 1.7020, 0.266], [s * 0.37, 1.7020, 0.250], [s * 0.37, 1.7115, 0.241]], 14), t => circle(lerp(0.013, 0.0085, t * t), 12, lerp(0.0050, 0.0034, t)), { up: [0, 1, 0] }), PAL.trimFine);
    B.add(plate(roundRect(0.030, 0.024, 0.008), [], { depth: 0.008, bevel: 0.003, seg: 2 }), PAL.trimFine, at(s * 0.37, 1.7065, 0.2985, 0.75, Math.PI)); B.add(lathe([[0, 0], [0.0038, 0], [0.0038, 0.0008], [0, 0.0012]], 10), PAL.steel, at(s * 0.37, 1.7063, 0.2978, 0.75, Math.PI));
  }
  // dome lamp: milky in the middle, a clear ribbed reading lens each side, all in a thin black frame
  const L = at(0, roofLine(0.212) - 0.0050, 0.212, Math.PI / 2 + 0.085), put = (g, m, x = 0, z = 0) => B.add(g, m, L.clone().multiply(at(x, 0, z)));
  put(plate(roundRect(0.136, 0.052, 0.005), [0, -1, 1].map(k => roundRect(k ? 0.027 : 0.060, 0.042, 0.002, k * 0.0485, 0, 2)), { depth: 0.006, bevel: 0.0012, max: 0.05 }), PAL.recess);
  put(plate(roundRect(0.064, 0.046, 0.002, 0, 0, 2), [], { depth: 0.004, bevel: 0.001, seg: 1, max: 0.012, bulge: (x, y) => 0.0024 * (1 - (x / 0.032) ** 2) * (1 - (y / 0.023) ** 2) }), PAL.domeLens, 0, -0.0026);
  for (const k of [-1, 1]) put(facing(grid(1, 40, (u, v) => [(u - 0.5) * 0.029, (v - 0.5) * 0.045, 0.0008 * Math.cos(v * 20 * Math.PI)]), [0, 0, 9]), PAL.readLens, k * 0.0485, -0.0030);
}

/** Folded up under the roof: a cushion in cloth with a welt round it, on a rod in its outer front corner, its inner end in a clip. */
function visors(B) {
  const o = fillet([[-0.205, -0.085, 0.030], [0.128, -0.085, 0.045], [0.205, -0.022, 0.040], [0.205, 0.085, 0.034], [-0.205, 0.085, 0.034]], { seg: 6, step: 0.026 }), n = o.length;
  const nrm = o.map((_, i) => { const a = o[(i + n - 1) % n], b = o[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  const inset = (d, z) => o.map(([x, y], i) => [x + nrm[i][0] * d, y + nrm[i][1] * d, z]), soft = (x, y) => 0.0011 * Math.sin(x * 31 + 2.6 * Math.sin(y * 26)) * Math.sin(y * 37 + 1.3) + 0.0006 * Math.sin(x * 73 + y * 41);
  const rings = [inset(0.010, -0.0180), inset(0.003, -0.0160), inset(0, -0.0110), inset(0.0006, -0.0060), inset(0.0028, -0.0022), inset(0.0056, -0.0014), inset(0.0078, -0.0034), inset(0.0092, -0.0036), inset(0.0112, -0.0014), inset(0.0170, 0.0000), inset(0.0180, 0.0000)];
  const face = plate(inset(0.0172, 0), [], { depth: 0.002, bevel: 0.0003, seg: 1, max: 0.024, bulge: (x, y) => { const k = (1 - Math.pow(Math.min(1, Math.abs(x) / 0.19), 4)) * (1 - Math.pow(Math.min(1, y / 0.068), 2)); return 0.0001 + k * 0.0026 + soft(x, y) * Math.min(1, k * 2); } });
  for (const s of [-1, 1]) {
    const y = linerY(VISOR.x, VISOR.z) - VISOR.drop, M = at(s * VISOR.x, y, VISOR.z, 0, 0, -s * VISOR.roll, [s, 1, 1]).multiply(at(0, 0, 0, Math.PI / 2 - VISOR.tilt)), put = (g, m, ...p) => B.add(g, m, p.length ? M.clone().multiply(at(...p)) : M);
    put(facing(grid(n, rings.length - 1, (u, v, i, j) => rings[j][i], { closeU: true }), [0, 0, 1]), PAL.visor); put(face, PAL.visor);
    put(plate(roundRect(0.026, 0.015, 0.001, 0, 0, 1), [], { depth: 0.0010, bevel: 0.0003, seg: 1 }), PAL.label, -0.166, 0.052, 0.0022);
    // rod and its two-screw bracket in the corner by the pillar; the clip that holds the other end of the front edge
    const K = at(s * 0.624, linerY(0.624, -0.452) - 0.0045, -0.452, 0, 0, -s * 0.16, [s, 1, 1]).multiply(at(0, 0, 0, Math.PI / 2 - 0.10));
    B.add(plate(roundRect(0.036, 0.050, 0.009), [], { depth: 0.012, bevel: 0.003, max: 0.03 }), PAL.trimFine, K); for (const k of [-1, 1]) B.add(lathe([[0, 0], [0.0040, 0], [0.0036, 0.0012], [0, 0.0016]], 12), PAL.steel, K.clone().multiply(at(0.006, k * 0.0155, 0)));
    B.add(tube([place(K, [-0.004, 0, -0.004]), place(K, [-0.006, 0, 0.007]), place(K, [-0.018, -0.003, 0.0085]), ...[[0.196, -0.054, -0.009], [0.150, -0.056, -0.009]].map(p => place(M, p))], 0.0048, { n: 18, m: 10 }), PAL.trimFine);
    put(roundBox(0.014, 0.024, 0.018, 0.004, { n: 2 }), PAL.trimFine, -0.214, -0.062, -0.010); put(roundBox(0.022, 0.007, 0.008, 0.003, { n: 1 }), PAL.trimFine, -0.206, -0.076, -0.0065);
  }
}

/** On the passenger's pillar only: an oval grip, broad and flat at the top where a cap hides its bolt, curling back into the pillar below. */
function handle(B) {
  const N0 = [-0.90, -0.18, 0.40], p = [[0.700, -0.018], [0.662, 0.004], [0.600, 0.022], [0.500, 0.037], [0.390, 0.045], [0.300, 0.044], [0.245, 0.036], [0.216, 0.020], [0.211, 0.000], [0.224, -0.030]].map(([v, off]) => { const w = windshieldPoint(1, v); return [w[0] + 0.006 + N0[0] * (off + 0.022), w[1] + N0[1] * off, w[2] + 0.050 + N0[2] * (off + 0.022)]; });
  const wide = table([[0, 0.024], [0.3, 0.0215], [0.55, 0.0180], [0.8, 0.0165], [1, 0.014]]), thick = table([[0, 0.012], [0.25, 0.0095], [0.6, 0.0100], [0.85, 0.0105], [1, 0.010]]), P = curve(p, 40);
  const sec = t => circle(1, 22).map(([a, b]) => [Math.sign(a) * Math.pow(Math.abs(a), 0.72) * wide(t), Math.sign(b) * Math.pow(Math.abs(b), 0.80) * thick(t)]);
  B.add(sweep(P, sec, { up: N0, twist: true }), PAL.trimFine);
  const i = 9, T = unit(sub(P[i + 1], P[i - 1])), X = unit(cross(T, N0)), N = unit(cross(X, T)), cap = (w, h, e, m) => { const g = plate(roundRect(w, h, 0.007 * w / 0.021), [], { depth: 0.004, bevel: 0.001, seg: 2 }); B.add(warp(g, (x, y, z) => [0, 1, 2].map(k => P[i][k] + X[k] * x + T[k] * y + N[k] * (0.0104 + z + e - 11 * x * x))), m); };
  cap(0.0225, 0.0315, 0.0000, PAL.gap); cap(0.0205, 0.0295, 0.0006, PAL.trimFine);
}

/** Upper belt anchors: a slotted rail let into the back pillar, the slide on it that sets the height, and its release button. */
function anchors(B) {
  const K = at(0.728, 1.480, 0.270, 0, 0, 0.33), on = (g, m, ...p) => both(B, g.clone().applyMatrix4(K.clone().multiply(at(...p))), m);
  const rail = (g, m, off) => both(B, facing(warp(g, (a, b, c) => { const z = 0.270 + a, y = 1.516 + b, x = pillarX(z, y), n = unit([-1, (pillarX(z, y + 0.004) - x) / 0.004, (pillarX(z + 0.004, y) - x) / 0.004]); return [x, y, z].map((q, i) => q + n[i] * (c + off)); }), [0, 1.5, 0]), m); // it follows the curve of the cover
  rail(plate(roundRect(0.038, 0.186, 0.015), [roundRect(0.014, 0.160, 0.0068)], { depth: 0.007, bevel: 0.0025, max: 0.04 }), PAL.trimFine, 0.0045); rail(plate(roundRect(0.020, 0.166, 0.008), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.04 }), PAL.gap, 0.0022);
  on(roundBox(0.040, 0.070, 0.086, 0.011, { n: [1, 3, 3], deform: ([x, y, z]) => [x - (x < 0 ? 0.004 * (1 - (z / 0.043) ** 2) : 0), y, z * (1 - 1.6 * y)] }), PAL.trimFine, 0.010, 0.002, 0);
  on(roundBox(0.006, 0.013, 0.026, 0.0025, { n: 1 }), PAL.charcoal, -0.0135, 0.016, 0); on(roundBox(0.010, 0.004, 0.056, 0.0018, { n: 1 }), PAL.gap, -0.002, -0.0330, 0);
}

function rearPanel(B) {
  const W = REAR_WINDOW, trap = (e, r = W.r) => fillet([[-W.half0 - e, W.y0 - e, r], [W.half0 + e, W.y0 - e, r], [W.half1 + e, W.y1 + e, r], [-W.half1 - e, W.y1 + e, r]], { seg: 7, step: 0.08 });
  const out = [[0.80, 0.46], [0.86, 0.80], [0.855, 1.163], [0.815, 1.344], [0.760, 1.52], [0.732, 1.60], [0.719, 1.66], [0.714, 1.685], [0.710, 1.712]]; // ends behind the covers of the pillars, inside the round corner of the cab
  B.add(facing(warp(plate([...out, ...out.map(([x, y]) => [-x, y]).reverse()], [trap(0.004)], { depth: 0.020, bevel: 0.007, seg: 3, max: 0.18 }), (x, y, z) => [x, y, rearZ(y) - z]), [0, 1.2, -1]), PAL.trim);
  const glassZ = y => lerp(W.z0, W.z1, (y - W.y0) / (W.y1 - W.y0));
  // rubber round the pane, standing up a little, and the black print on the glass inside it
  B.add(facing(warp(plate(trap(0.008), [trap(-0.008, 0.036)], { depth: 0.014, bevel: 0.005, seg: 2, max: 0.25 }), (x, y, z) => [x, y, glassZ(y) - 0.014 - z]), [0, 1.45, -1]), PAL.seal);
  B.add(facing(warp(plate(trap(-0.004), [trap(-0.030, 0.034)], { depth: 0.004, bevel: 0.0004, seg: 1, max: 0.25 }), (x, y, z) => [x, y, glassZ(y) - 0.004 - z]), [0, 1.45, -1]), PAL.border);
}

/** Shell of the interior mirror, its tab, and the short arm to a button on the windshield. */
function interiorMirror(B) {
  const m = MIRRORS[2], H = MIRROR.h + 0.018, ring = (e, z, k = 1) => insideOutline(MIRROR.w + 0.018, H, e).map(([x, y]) => [x * k, y * k, z]);
  B.add(loft([ring(0.0116, -0.0020), ring(0.0112, 0.0022), ring(0.0098, 0.0040), ring(0.0070, 0.0048), ring(0.0036, 0.0036), ring(0.0010, 0.0008), ring(0, -0.0035), ring(0.0004, -0.0130), ring(0.0030, -0.0215), ring(0.0085, -0.0290), ring(0.0160, -0.0335), ring(0.0160, -0.0360, 0.62), ring(0.0160, -0.0372, 0.02)]), PAL.mirrorShell, m.M);
  // tab for the night position
  B.add(roundBox(0.026, 0.013, 0.007, 0.003, { n: 2, deform: ([x, y, z]) => [x * (1 + 0.10 * y / 0.0065), y, z + 0.12 * (y + 0.0065)] }), PAL.mirrorShell, m.M.clone().multiply(at(0, -H / 2 - 0.0035, -0.012)));
  // ball joint, arm, and the hood over the button on the glass
  const [, fy, fz] = windshieldPoint(0.5, 0.834), foot = [0, fy - 0.006, fz + 0.005], root = [0, -0.002, -0.032].map((x, i) => x + MIRROR.center[i]), dir = unit(sub(foot, root)), on = t => root.map((x, i) => x + dir[i] * t), span = Math.hypot(...sub(foot, root));
  B.add(sweep([0, 0.18, 0.34, 0.50, 0.70, 0.88, 1].map(t => on(t * span)), t => circle(table([[0, 0.0140], [0.18, 0.0140], [0.34, 0.0115], [0.7, 0.0110], [1, 0.0120]])(t), 14), { up: [1, 0, 0] }), PAL.mirrorShell);
  B.add(loft([[0, 0.0225, 0.026], [0.003, 0.0225, 0.026], [0.007, 0.0205, 0.024], [0.0115, 0.0160, 0.019], [0.0150, 0.0100, 0.012], [0.0162, 0.0010, 0.001]].map(([z, w, h]) => circle(w, 22, h).map(([x, y]) => [x, y + (y > 0 ? 0.004 * (1 - z / 0.016) : 0), z]))), PAL.mirrorShell, at(0, fy - 0.0008, fz + 0.0006, 0.89));
}
