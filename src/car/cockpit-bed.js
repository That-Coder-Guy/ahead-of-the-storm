// The load bed: the model, the light that reaches into it, and thirty years of wear. Drawn twice, in the cockpit for a look over the shoulder
// and in the outside scene for the mirrors. BED in dims.js gives the inner faces; the shader works out sky and sun from that box.
import { BED, CAB } from '../core/dims.js';
import { grid, facing, fillet, roundRect, plate, roundBox, lathe, at, lerp, ss } from './cockpit-geo.js';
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
        /* thirty years of hay, gravel and fence posts: long scratches to primer and steel, worn rib crowns, rust where water stands */
        float wall = 1.0 - abs(tn.y), side = step(0.5, abs(tn.x)); vec2 q = wall > 0.5 ? vec2(side > 0.5 ? vT.z : vT.x, vT.y) : vT.zx; float low = 1.0 - smoothstep(0.0, 0.30, vT.y - ${g(BED.floor)});
        float a = texture2D(tNoise, q*vec2(0.33, 14.0) + 0.3).r, b = texture2D(tNoise, (q + vec2(q.y*0.45, 0.0))*vec2(0.9, 31.0) + 0.7).r, patchy = texture2D(tNoise, q*1.7 + 0.13).r;
        float wear = 0.8*smoothstep(0.71, 0.80, a + 0.20*(patchy - 0.5) + 0.10*low) + 0.6*smoothstep(0.72, 0.80, b + 0.22*(patchy - 0.5) + 0.06*low), crown = (1.0 - wall)*smoothstep(${g(BED.floor + 0.004)}, ${g(BED.floor + 0.010)}, vT.y)*smoothstep(0.38, 0.60, patchy + 0.2*mid);
        wear = sat(max(wear*mix(0.55, 1.0, max(low, 1.0 - wall)), crown*0.45)); float rust = smoothstep(0.52, 0.70, patchy*0.7 + mid*0.3 + 0.10*low)*mix(0.35, 0.8, 1.0 - wall);
        base = mix(base, mix(vec3(0.098, 0.090, 0.084), vec3(0.082, 0.034, 0.017), sat(rust*1.4)), wear); base = mix(base, vec3(0.070, 0.029, 0.015), rust*0.35);
        float grime = (1.0 - wall)*smoothstep(0.35, 0.75, big + 0.3*mid)*0.55 + wall*low*0.4; base = mix(base, vec3(0.115, 0.095, 0.070), grime*(1.0 - 0.5*uWetBody)); rough = mix(rough, 0.72, max(wear, grime));`;

/** Outer skin of the bed side [x, y], and the wheel house: its outline [z, y] and its section [x, y] */
const OUTER = [[0.888, 1.213], [0.909, 1.170], [0.908, 1.158], [0.917, 1.143], [0.928, 1.112], [0.938, 1.081], [0.951, 1.025], [0.960, 0.961], [0.966, 0.885], [0.974, 0.844], [0.970, 0.776], [0.965, 0.715], [0.958, 0.638]];
const HOUSE = [[1.318, 0.733], [1.359, 0.804], [1.417, 0.875], [1.473, 0.929], [1.532, 0.979], [1.556, 0.996], [1.65, 0.996], [1.76, 0.996], [1.87, 0.996], [1.974, 0.996], [2.032, 0.951], [2.088, 0.900], [2.135, 0.848], [2.178, 0.793], [2.212, 0.733]];
const HOUSE_SIDE = [[0.624, 0.733], [0.625, 0.798], [0.628, 0.857], [0.633, 0.909], [0.638, 0.944], [0.648, 0.967], [0.673, 0.988], [0.690, 0.992], [0.708, 0.993], [0.830, 0.996]];

export function buildBed(D) {
  const { x: X, z0, z1, floor: F, rim: R } = BED, zc = (z0 + z1) / 2, L = z1 - z0;
  // where the rail's inner edge runs: it narrows toward the gate
  const edge = z => lerp(0.810, 0.786, (z - z0) / L), wallY = [0, 0.10, 0.25, 0.50, 0.540, 0.561, 0.60, 0.640, 0.653, 0.70, 0.85, 0.97, 1];
  for (const s of [-1, 1]) {
    // side wall with its full-length shelf at y 1.008 .. 1.053
    D.add(facing(grid(24, wallY.length - 1, (u, v, i, j) => [s * (X + 0.012 * (1 - ss(0.52, 0.56, wallY[j]) + ss(0.62, 0.655, wallY[j]))), lerp(F, R - 0.01, wallY[j]), lerp(z0, z1, u)]), [0, 1.0, zc]), PAL.bed);
    // rail: flat, its lip turned down 35 mm; stake holes with boxes under them
    const rail = fillet([[0, -0.035], [0, 0, 0.006], [0.082, 0.0, 0.010], [0.082, -0.012]], { closed: false, seg: 4 });
    D.add(facing(grid(20, rail.length - 1, (u, v, i, j) => { const z = lerp(0.402, z1 + 0.02, u); return [s * (edge(z) + rail[j][0]), R + rail[j][1], z]; }), [s * 0.8, 3, zc]), PAL.bed);
    for (const [z, x] of [[0.526, 0.8395], [1.680, 0.828], [2.833, 0.816]]) {
      D.add(plate(roundRect(0.038, 0.054, 0.006), [], { depth: 0.001, bevel: 0.0003, seg: 1, max: 0.1 }), PAL.gap, at(s * x, R + 0.0008, z, -Math.PI / 2));
      D.add(roundBox(0.040, 0.154, 0.070, 0.006, { n: 1 }), PAL.bed, at(s * (x + 0.012), R - 0.09, z));
    }
    D.add(facing(grid(20, OUTER.length - 1, (u, v, i, j) => [s * OUTER[j][0], OUTER[j][1], lerp(BED.outerFront, z1 + 0.02, u)]), [s * 4, 1, zc]), PAL.paint);
    // wheel house: each point of the outline swings from the floor to the full height as it goes toward the wall
    D.add(facing(grid(HOUSE.length - 1, HOUSE_SIDE.length - 1, (u, v, i, j) => { const [x, y] = HOUSE_SIDE[j], k = (y - F) / 0.263, [z, h] = HOUSE[i]; return [s * x, Math.max(F - 0.002, F + (h - F) * k), 1.765 + (z - 1.765) * (0.93 + 0.07 * (1 - k * k))]; }), [0, 1.6, 1.765]), PAL.bed);
  }
  // gate and bulkhead: seven upright pressed panels each
  const pressed = (pitch, w, y0, y1, d) => (x, y) => { let k = 0; for (let c = -3; c <= 3; c++) k = Math.max(k, ss(w / 2 + 0.012, w / 2 - 0.006, Math.abs(x - c * pitch))); return d * k * ss(y0 - 0.010, y0 + 0.010, y) * (1 - ss(y1 - 0.010, y1 + 0.010, y)); };
  const gate = pressed(0.215, 0.138, 0.765, 1.151, 0.008), head = pressed(0.211, 0.150, 0.774, 1.120, 0.005);
  const W = X + 0.013; // as far as the walls go, or daylight shows in the corners
  D.add(facing(grid(130, 36, (u, v) => { const x = lerp(-W, W, u), y = lerp(F, R - 0.006, v); return [x, y, z1 + gate(x, y) * (y < 0.973 ? 1.6 : 1)]; }), [0, 1.1, 0]), PAL.bed);
  D.add(facing(grid(130, 30, (u, v) => { const x = lerp(-W, W, u), y = lerp(F, R, v); return [x, y, z0 - head(x, y)]; }), [0, 1.1, 2]), PAL.bed);
  D.add(roundBox(1.60, 0.480, 0.062, 0.012, { n: [8, 3, 1], seg: 4 }), PAL.paint, at(0, R - 0.246, z1 + 0.051));
  for (const [x, y] of [[0, 1.041], [-0.036, 1.104], [0.036, 1.104]]) D.add(lathe([[0, 0], [0.008, 0], [0.008, 0.003], [0.004, 0.005], [0, 0.005]], 10), PAL.seal, at(x, y, z1 - 0.001, 0, Math.PI));
  // floor: fifteen flat-topped beads, each with two real flanks so its edges stay straight
  const pitch = 0.1089, rib = [-W]; for (let i = -7; i <= 7; i++) for (const o of [-0.029, -0.026, -0.021, 0.021, 0.026, 0.029]) rib.push(i * pitch + o); rib.push(W); rib.sort((a, b) => a - b);
  const top = x => { const q = Math.abs(x - Math.round(x / pitch) * pitch); return 0.011 * (1 - ss(0.021, 0.029, q)); }, vz = [0, 0.012, 0.03, ...Array.from({ length: 13 }, (_, i) => 0.06 + i * 0.90 / 12), 0.978, 0.988, 1], ends = v => ss(0.005, 0.03, v) * (1 - ss(0.975, 0.99, v));
  D.add(facing(grid(rib.length - 1, vz.length - 1, (u, v) => [u, F + top(u) * ends(v), lerp(z0 - 0.012, z1 + 0.012, v)], { us: rib, vs: vz }), [0, 5, 1.7]), PAL.bed);
}
