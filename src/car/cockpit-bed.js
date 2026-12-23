// The load bed: the model, the light that reaches into it, and thirty years of wear. Drawn twice, in the cockpit for a look over the shoulder
// and in the outside scene for the mirrors. BED in dims.js gives the inner faces; the shader works out sky and sun from that box.
import * as THREE from 'three';
import { BED, CAB } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, lathe, tube, curve, geoFrom, at, lerp, ss } from './cockpit-geo.js';
import { PAL } from './cockpit-palette.js';

const g = x => x.toFixed(3);
/** Light reaching the inside of the bed is worked out from its box shape: sky left over between the walls, and the walls' own shade. */
export const BED_LIGHT = /* glsl */`
float bedSky(vec3 p, vec3 n){
  float h = max(${g(BED.rim)} - p.y, 0.0), k = 1.0; vec4 d = max(vec4(${g(BED.x)} - p.x, p.x + ${g(BED.x)}, ${g(BED.z1)} - p.z, p.z - ${g(BED.z0)}), 0.004);
  vec4 b = 0.5*(1.0 - d/sqrt(d*d + h*h)); k = 1.0 - dot(b, vec4(1.0)); float wall = 1.0 - abs(n.y);                   /* what the walls leave of the sky over the floor */
  return clamp(mix(k, 0.62*(1.0 - 0.55*h/(h + 0.12)), wall)*(0.45 + 0.55*smoothstep(0.0, 0.05, min(p.y - ${g(BED.floor)} + 0.05*(1.0 - wall), min(min(d.x, d.y), min(d.z, d.w)) + 0.05*wall))), 0.06, 1.0);
}
float bedSun(vec3 p, vec3 l){
  if (l.y < 0.02) return 0.0; vec3 q = p + l*max(${g(BED.rim)} - p.y, 0.0)/l.y; float w = 0.012 + 0.02*length(q - p);
  float s = smoothstep(-w, w, ${g(BED.x)} + 0.004 - abs(q.x))*smoothstep(-w, w, ${g(BED.z1)} + 0.004 - q.z);
  vec3 c = p + l*max(p.z - ${g(CAB.backZ)}, 0.0)/max(-l.z, 1e-3); if (l.z < 0.0) s *= smoothstep(1.735, 1.785, c.y);                 /* the cab stands in front */
  return s;
}
`;
/** GLSL for the paint inside the bed (detail layer 5): goes into the surface hook of createBodyMaterial, which has vT, tn, big, mid, base and rough */
export const BED_WEAR = /* glsl */`
        /* thirty years of hay, gravel and fence posts: short scratches along the floor to primer and steel, worn crowns of the beads, dirt and rust specks in the valleys. Walls and rail only faded and nicked */
        float wall = 1.0 - abs(tn.y), side = step(0.5, abs(tn.x)), rail = smoothstep(${g(BED.rim - 0.014)}, ${g(BED.rim - 0.006)}, vT.y), ground = smoothstep(0.75, 0.25, wall)*(1.0 - rail)*smoothstep(${g(BED.floor + 0.10)}, ${g(BED.floor + 0.05)}, vT.y); vec2 q = wall > 0.5 ? vec2(side > 0.5 ? vT.z : vT.x, vT.y) : vT.zx; float low = 1.0 - smoothstep(0.0, 0.22, vT.y - ${g(BED.floor)});
        float a = texture2D(tNoise, q*vec2(1.7, 41.0) + 0.3).r, b = texture2D(tNoise, (q + vec2(q.y*0.6, 0.0))*vec2(2.9, 57.0) + 0.7).r, patchy = texture2D(tNoise, q*1.3 + 0.13).r, fine = texture2D(tNoise, q*13.0 + 0.41).r, bead = smoothstep(${g(BED.floor + 0.003)}, ${g(BED.floor + 0.009)}, vT.y);
        float wear = ground*(0.75*smoothstep(0.60, 0.74, a + 0.30*(patchy - 0.5)) + 0.55*smoothstep(0.62, 0.74, b + 0.30*(patchy - 0.5))) + (1.0 - ground)*0.40*smoothstep(0.74, 0.84, b)*smoothstep(0.52, 0.64, patchy + 0.06*low); wear = sat(max(wear, ground*bead*0.65*smoothstep(0.46, 0.66, patchy*0.55 + fine*0.45)));
        float film = sat(ground*(0.18 + 0.42*smoothstep(0.35, 0.65, big*0.6 + fine*0.4)*(1.0 - 0.6*bead)) + (1.0 - ground)*(0.05 + 0.26*wall*low + 0.10*(1.0 - wall))*(0.6 + 0.8*fine))*(1.0 - 0.6*uWetBody), rust = (0.25 + 0.75*ground)*smoothstep(0.66, 0.76, fine*0.6 + patchy*0.4)*(1.0 - 0.5*bead);
        base *= 1.0 - 0.22*ground; base = mix(base, vec3(0.105, 0.094, 0.088)*(1.0 - 0.45*uWetBody), wear*0.8); base = mix(base, vec3(0.080, 0.056, 0.040), film); base = mix(base, vec3(0.085, 0.030, 0.013), rust*0.7); rough = mix(rough, 0.62, max(max(wear*0.6, film), rust)); rough = max(rough, 0.45*ground);`;

/** Pressed sheet metal: a flat sheet facing +Z with trays pushed into it, each {o: outline [x, y]…, d: depth, w: width of its flank, kids: trays in its floor}.
    Everything shares its points, so the light rolls over the edges. */
function pressed(outline, trays) {
  const pos = [], idx = [], V = a => a.map(p => new THREE.Vector2(p[0], p[1])), ccw = a => (THREE.ShapeUtils.area(V(a)) > 0 ? a : a.slice().reverse()), put = (o, z) => o.map(p => { pos.push(p[0], p[1], z); return pos.length / 3 - 1; });
  const inset = (o, d) => o.map((p, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1, nx = -(p[1] - a[1]) / l1 - (b[1] - p[1]) / l2, ny = (p[0] - a[0]) / l1 + (b[0] - p[0]) / l2, k = 2 * d / Math.max(nx * nx + ny * ny, 0.5); return [p[0] + nx * k, p[1] + ny * k]; });
  const face = (o, ids, kids, z) => {
    const K = kids.map(t => ({ ...t, o: ccw(t.o) })), I = K.map(t => put(t.o, z)), all = [ids, ...I].flat(); for (const t of THREE.ShapeUtils.triangulateShape(V(o), K.map(t => V(t.o)))) idx.push(all[t[0]], all[t[1]], all[t[2]]);
    K.forEach((t, k) => { let prev = I[k], shape = t.o; for (let q = 1; q <= 5; q++) { const f = q / 5; shape = inset(t.o, t.w * f); const cur = put(shape, z - t.d * ss(0, 1, f)), n = cur.length; for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(prev[i], prev[j], cur[j], prev[i], cur[j], cur[i]); } prev = cur; } face(shape, prev, t.kids || [], z - t.d); });
  };
  const o = ccw(outline); face(o, put(o, 0), trays, 0); return geoFrom(pos, idx);
}
const box = (x0, y0, x1, y1, r = 0, seg = 5) => fillet([[x0, y0, r], [x1, y0, r], [x1, y1, r], [x0, y1, r]], { seg });

/** Outer skin of the bed side [x, y], and the wheel house: its outline [z, y] */
const OUTER = [[0.876, 1.2212], [0.884, 1.217], [0.888, 1.213], [0.899, 1.193], [0.909, 1.170], [0.907, 1.164], [0.908, 1.158], [0.917, 1.143], [0.928, 1.112], [0.938, 1.081], [0.951, 1.025], [0.960, 0.961], [0.966, 0.885], [0.974, 0.844], [0.970, 0.776], [0.965, 0.715], [0.958, 0.638]];
const HOUSE = [[1.318, 0.733], [1.359, 0.804], [1.417, 0.875], [1.473, 0.929], [1.532, 0.979], [1.575, 0.9945], [1.65, 0.996], [1.765, 0.996], [1.88, 0.996], [1.950, 0.9945], [2.000, 0.976], [2.032, 0.951], [2.088, 0.900], [2.135, 0.848], [2.178, 0.793], [2.212, 0.733]];
const HOLES = [[0.526, 0.8395], [1.680, 0.828], [2.833, 0.816]];
/** The cuts in the shelf along the wall [from, to] */
const SCOOPS = [[0.590, 0.680], [1.240, 1.380], [1.855, 1.990], [2.510, 2.690]];
/** The bed narrows behind the wheel arch */
const narrow = z => 0.034 * ss(2.05, 2.85, z);

export function buildBed(D) {
  const sides = (g, m) => { D.add(g, m); D.add(g, m, at(0, 0, 0, 0, 0, 0, [-1, 1, 1])); }; // the right side, and its mirror image
  walls(sides); rails(sides); wheelHouse(sides); bulkhead(D); gate(D); cables(sides); floor(D); outerSkin(sides);
}

const F = BED.floor, R = BED.rim, X = BED.x, Z0 = BED.z0, Z1 = BED.z1, END = 2.806; // END: where the pillar beside the gate begins
function walls(sides) {
  const P = [[0.490, 0.788], [1.232, 0.788], [1.350, 0.934], [0.490, 0.934]], Q = [[2.290, 0.773], [2.752, 0.773], [2.778, 0.944], [2.160, 0.938]], tray = o => ({ o: fillet(o.map(p => [...p, 0.026]), { seg: 5 }), d: 0.0055, w: 0.013 });
  const flat = pressed([[Z0 - 0.014, F - 0.002], [END + 0.01, F - 0.002], [END + 0.01, 1.004], [Z0 - 0.014, 1.004]], [tray(P), tray(Q)]); sides(flat.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)).setPosition(X, 0, 0)), PAL.bed);
  // above a sharp edge the wall steps back 20 mm behind a rounded shelf, which is cut away in four places. [how far outward, y]
  const shelf = [[0, 1.004], [0.0035, 1.0065], [0.0020, 1.011], [-0.0055, 1.019], [-0.0085, 1.028], [-0.0060, 1.038], [0.0030, 1.048], [0.0140, 1.054], [0.0190, 1.060], [0.0200, 1.075], [0.0200, 1.10], [0.0200, 1.192]], cut = [[0, 1.004], [0.0035, 1.0065], [0.0060, 1.009], [0.0110, 1.013], [0.0150, 1.018], [0.0180, 1.025], [0.0195, 1.034], [0.0200, 1.045], [0.0200, 1.055], [0.0200, 1.075], [0.0200, 1.10], [0.0200, 1.192]];
  const zs = [Z0 - 0.014, END + 0.01, 0.56, 0.72, 0.95, 1.10, 1.20, 1.44, 1.62, 1.82, 2.03, 2.25, 2.45, 2.74]; for (const [a, b] of SCOOPS) for (const e of [a, b]) for (const k of [-0.016, -0.011, -0.006, 0, 0.006, 0.011, 0.016]) zs.push(e + k); zs.sort((a, b) => a - b);
  const open = z => Math.max(...SCOOPS.map(([a, b]) => ss(a - 0.014, a + 0.014, z) * ss(b + 0.014, b - 0.014, z)));
  sides(facing(grid(zs.length - 1, shelf.length - 1, (u, v, i, j) => { const k = open(zs[i]); return [X + lerp(shelf[j][0], cut[j][0], k), lerp(shelf[j][1], cut[j][1], k), zs[i]]; }), [0, 1.0, 1.7]), PAL.bed);
  // pillar beside the gate: a box that comes inward as far as the gate, its top cut off at a slant
  const edge = y => lerp(0.815, 0.789, ss(F, 1.16, y)), ys = [F - 0.002, 0.80, 0.90, 1.0, 1.08, 1.150, 1.156, 1.178, 1.183], sec = [[END - 0.004, X + 0.022], [END, X + 0.006], [END + 0.006, 0], [END + 0.012, -0.002], [Z1 - 0.006, -0.002], [Z1 - 0.001, 0.001], [Z1 + 0.002, 0.008], [Z1 + 0.002, 0.060]];
  sides(facing(grid(sec.length - 1, ys.length - 1, (u, v, i, j) => { const y = ys[j], [z, o] = sec[i], top = 0.030 * ss(1.150, 1.183, y); return [i < 2 ? o : edge(y) + o + top, y, z]; }), [0, 1.0, 1.7]), PAL.bed);
}

function rails(sides) {
  const edge = z => lerp(0.810, 0.786, (z - Z0) / (Z1 - Z0)), out = z => 0.877 - narrow(z), zs = Array.from({ length: 13 }, (_, i) => lerp(BED.outerFront + 0.002, Z1, i / 12));
  const lay = g => g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(0, R, 0)); // drawn as [z, x]
  sides(lay(pressed([...zs.map(z => [z, edge(z) + 0.007]), ...zs.slice().reverse().map(z => [z, out(z)])], HOLES.map(([z, x]) => ({ o: box(z - 0.027, x - 0.019, z + 0.027, x + 0.019, 0.005, 3), d: 0.013, w: 0.0018 })))), PAL.bed);
  // the inner edge rolls over and hangs down 35 mm; it returns outward, so that nobody sees under it
  const lip = [[0.0072, 0], [0.0040, -0.0003], [0.0014, -0.0018], [0, -0.005], [0, -0.032], [0.002, -0.0345], [0.0055, -0.035], [0.034, -0.0345]];
  sides(facing(grid(12, lip.length - 1, (u, v, i, j) => [edge(zs[i]) + lip[j][0], R + lip[j][1], zs[i]]), [0, 1.35, 1.7]), PAL.bed);
  for (const [z, x] of HOLES) {
    sides(plate(roundRect(0.0345, 0.0505, 0.004), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.1 }).applyMatrix4(at(x, R - 0.0105, z, -Math.PI / 2)), PAL.gap);
    if (z < END) { sides(roundBox(0.034, 0.126, 0.062, 0.005, { n: 1, seg: 3 }).applyMatrix4(at(x - 0.001, R - 0.091, z)), PAL.bed); sides(lathe([[0.0075, 0], [0, 0.0005]], 14).applyMatrix4(at(x - 0.0182, R - 0.050, z, 0, -Math.PI / 2)), PAL.gap); } // the box under the hole, with one round hole of its own; the last one is inside the pillar
  }
}

/** The outline swings over from the wall, rolls down to the inner face, and is round in plan at both ends */
function wheelHouse(sides) {
  const path = curve(HOUSE.map(([z, y]) => [z, y, 0]), 144).filter((p, i) => i % 4 === 0 || i > 122).map(p => [p[0], p[1] - F]); // close together where the dents are
  const DENTS = [0.028, 0.050, 0.072], across = [...[0, 0.014, ...DENTS.flatMap(d => [d - 0.008, d - 0.004, d, d + 0.004, d + 0.008])].map(o => [o, 0]), ...[0.3, 0.37, 0.44, 0.5, 0.58, 0.65, 0.72, 0.8, 0.9, 1].map(q => [0, q])], M = across.length - 1; // metres from the wall, then q as below
  const inner = z => { const d = Math.max(0, 0.090 - Math.min(z - 1.318, 2.212 - z)); return 0.0905 - Math.sqrt(Math.max(0, 0.0905 ** 2 - d * d)); };
  const sec = (z, h, out, q) => { const lo = 0.624 + inner(z), r = Math.min(0.058, h * 0.92), lean = 0.014 * ss(0, 0.21, h); // q 0 wall .. 1 floor
    if (q <= 0.3) { const k = q ? 1 : out / (X + 0.004 - lo - lean - r); return [lerp(X + 0.004, lo + lean + r, k), F + h - 0.004 * k * k * Math.min(1, h * 10)]; }
    if (q <= 0.8) { const a = (q - 0.3) / 0.5 * Math.PI / 2; return [lo + lean + r - Math.sin(a) * r, F + h - 0.004 * Math.min(1, h * 10) - r + Math.cos(a) * r]; }
    const k = (q - 0.8) / 0.2; return [lo + lean * (1 - k) ** 2, lerp(F + h - 0.004 * Math.min(1, h * 10) - r, F - 0.002, k)]; };
  const dent = (x, y, z) => { const e = ss(2.13, 2.15, z) * ss(0.805, 0.785, y); let k = 0; for (const c of DENTS) k = Math.max(k, 1 - Math.abs(X + 0.004 - c - x) / 0.008); return 0.008 * ss(0, 1, k) * e; }; // three small upright dents behind, next to the wall
  const g = facing(grid(path.length - 1, M, (u, v, i, j) => { const [z, h] = path[i], [x, y] = sec(z, Math.max(h, 0.0005), ...across[j]); return [x, y - (i % (path.length - 1) ? 0 : 0.006), z - dent(x, y, z)]; }), [0.3, 2.2, 1.765]); /* both feet end under the floor */ sides(g, PAL.bed);
  // the welded seam that follows it on the wall
  const seam = [[-0.004, 0], [-0.004, -0.0035], [0.006, -0.0045], [0.012, -0.003], [0.014, 0.001]];
  sides(facing(grid(path.length - 1, 4, (u, v, i, j) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), [o, x] = seam[j]; return [X + x, Math.max(F - 0.002, F + path[i][1] + (b[0] - a[0]) / l * o), path[i][0] - (b[1] - a[1]) / l * o]; }), [0, 1.0, 1.765]), PAL.bed);
}

function bulkhead(D) {
  const W = X + 0.022, one = c => ({ o: box(c - 0.075, 0.776, c + 0.075, 1.118, 0.025, 4), d: 0.005, w: 0.012 }), all = [-3, -2, -1, 0, 1, 2, 3].map(i => one(i * 0.211));
  D.add(pressed(box(-W, F - 0.004, W, R - 0.004), [{ o: box(-0.750, 0.757, 0.750, 1.150, 0.035), d: 0.003, w: 0.010, kids: all }]), PAL.bed, at(0, 0, Z0));
  const top = fillet([[Z0, -0.012], [Z0, 0, 0.005], [Z0 - 0.052, 0, 0.005], [Z0 - 0.052, -0.05]], { closed: false, seg: 4 }); D.add(facing(grid(4, top.length - 1, (u, v, i, j) => [lerp(-0.884, 0.884, u), R + top[j][1] - (Math.abs(lerp(-0.884, 0.884, u)) > 0.80 ? 0.0006 : 0), top[j][0]]), [0, 3, 0.42]), PAL.bed);
  D.add(plate(roundRect(0.0022, 0.050, 0.001), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.1 }), PAL.gap, at(0, R + 0.0006, Z0 - 0.026, -Math.PI / 2)); // its seam in the middle
}

function gate(D) {
  // seven upright recesses, deeper below a step
  const one = c => { const w = 0.069; return { o: box(c - w, 0.767, c + w, 1.150, 0.025, 4), d: 0.007, w: 0.012, kids: [{ o: box(c - w + 0.0125, 0.7795, c + w - 0.0125, 0.973, 0.014, 3), d: 0.0075, w: 0.011 }] }; };
  D.add(pressed([[-0.812, F + 0.004], [0.812, F + 0.004], [0.788, 1.196], [-0.788, 1.196]], [-3, -2, -1, 0, 1, 2, 3].map(i => one(i * 0.215))), PAL.bed, at(0, 0, Z1, 0, Math.PI));
  for (const s of [-1, 1]) D.add(facing(grid(1, 1, (u, v) => [s * lerp(0.778, 0.835, u), lerp(F - 0.01, 1.205, v), Z1 + 0.012]), [0, 1.0, 1.7]), PAL.gap); // dark behind the gaps beside it
  // rolled top edge, then the outer face: the line of the drawing, dark gaps at its ends
  const line = [[2.886, 1.196], [2.8845, 1.203], [2.8850, 1.210], [2.8885, 1.2155], [2.8940, 1.2175], [2.9010, 1.2145], [2.9150, 1.199], [2.9330, 1.174], [2.9440, 1.156], [2.9478, 1.1495], [2.9500, 1.142], [2.958, 1.110], [2.965, 1.068], [2.968, 0.984], [2.970, 0.943], [2.967, 0.875], [2.961, 0.802], [2.952, 0.715]];
  D.add(facing(grid(16, line.length - 1, (u, v, i, j) => { const x = lerp(-0.788, 0.788, u); return [x, line[j][1], line[j][0] - 0.006 * (Math.abs(x) / 0.788) ** 4 * Math.min(1, j / 6)]; }), [0, 2.0, 6]), PAL.paint);
  for (const s of [-1, 1]) {
    D.add(facing(grid(1, 9, (u, v, i, j) => [s * lerp(0.782, 0.796, u), line[j + 3][1] - 0.010, line[j + 3][0] - 0.006]), [0, 2.6, 5]), PAL.gap);
    D.add(facing(grid(8, 10, (u, v, i, j) => { const x = lerp(0.793, 0.876 - 0.032, u), k = Math.max(0, x - 0.80) / 0.075, [z, y] = line[j + 3]; return [s * x, y - 0.003 * u, z - 0.055 * (1 - Math.sqrt(Math.max(0, 1 - k * k))) * Math.min(1, j / 5)]; }), [0, 2.0, 6]), PAL.paint); // top of the corner post, down to the lamp
  }
  for (const [x, y] of [[0, 1.041], [-0.036, 1.104], [0.036, 1.104]]) D.add(lathe([[0.0100, 0], [0.0095, 0.002], [0.0075, 0.0042], [0.004, 0.0055], [0, 0.006]], 14), PAL.seal, at(x, y, Z1 + 0.007, 0, Math.PI));
}

/** The straps of the gate are steel cables in black sleeves. With the gate shut they hang folded in the corner. */
function cables(sides) {
  const a = [0.784, 1.090, 2.846], b = [0.752, 1.126, Z1 - 0.004];
  sides(tube([a, [0.779, 1.070, 2.852], [0.776, 0.990, 2.858], [0.772, 0.905, 2.862], [0.764, 0.872, 2.866], [0.755, 0.905, 2.870], [0.752, 0.990, 2.874], [0.752, 1.095, 2.879], b], 0.0028, { n: 34, m: 7 }), PAL.seal);
  const steel = PAL.steel; sides(tube([a, [0.7825, 1.078, 2.849]], 0.0046, { n: 2, m: 8 }), steel); sides(tube([b, [0.752, 1.105, 2.880]], 0.0046, { n: 2, m: 8 }), steel);
  sides(plate(roundRect(0.036, 0.074, 0.006), [roundRect(0.016, 0.028, 0.003, 0, 0.008, 3)], { depth: 0.002, bevel: 0.0008, seg: 1, max: 0.1 }).applyMatrix4(at(0.7905, 1.085, 2.846, 0, -Math.PI / 2)), steel); // striker the gate latches to
  sides(lathe([[0.010, 0], [0.010, 0.003], [0.006, 0.006], [0, 0.0065]], 14).applyMatrix4(at(0.752, 1.126, Z1, 0, Math.PI)), steel);
}

function floor(D) {
  // fifteen flat-topped beads, each with real flanks so that its edges stay straight; the outer two on each side make way for the wheel house
  const pitch = 0.1089, W = X + 0.013, rib = [-W, W]; for (let i = -7; i <= 7; i++) for (const o of [-0.0310, -0.0290, -0.0245, -0.0225, 0.0225, 0.0245, 0.0290, 0.0310]) { const x = i * pitch + o; if (Math.abs(x) < W) rib.push(x); } rib.sort((a, b) => a - b);
  const stops = [Z0 + 0.012, 1.292, 2.236, 2.782, 2.862], vz = [Z0 - 0.012, 0.7, 0.95, 1.6, 1.9, 2.45, 2.62, Z1 + 0.012, Z1 + 0.045]; for (const e of stops) for (const k of [-0.012, -0.007, 0, 0.007, 0.012]) vz.push(e + k); vz.sort((a, b) => a - b);
  const from = (z, a) => ss(a - 0.013, a + 0.013, z), height = (x, z) => { const i = Math.round(x / pitch), q = Math.abs(x - i * pitch), n = Math.abs(i); return 0.011 * (1 - ss(0.0215, 0.0315, q)) * (n < 6 ? from(z, stops[0]) * (1 - from(z, stops[4])) : from(z, stops[0]) * (1 - from(z, stops[1])) + from(z, stops[2]) * (1 - from(z, n === 7 ? stops[3] : stops[4]))); };
  D.add(facing(grid(rib.length - 1, vz.length - 1, (u, v, i, j) => [rib[i], F + height(rib[i], vz[j]), vz[j]]), [0, 5, 1.7]), PAL.bed);
}

/** The side of the bed as far as anybody sees it past the rail or in the mirrors' own picture */
function outerSkin(sides) {
  sides(facing(grid(24, OUTER.length - 1, (u, v, i, j) => { const z = lerp(BED.outerFront, Z1 + 0.012, u); return [OUTER[j][0] - narrow(z), OUTER[j][1] + (j ? 0 : 0.0016), z]; }), [4, 1, 1.7]), PAL.paint);
}
