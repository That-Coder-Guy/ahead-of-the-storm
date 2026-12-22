// The shape of the land, defined once and mirrored exactly in GLSL (see WORLD_GLSL).
//
// Axes:  -Z = WEST (the direction you start driving),  +X = NORTH (right-hand side),  +Y = up. Metres.
// "World" coordinates are JS doubles. "Render" coordinates = world − origin, where origin is a multiple of
// REBASE metres and jumps as the car travels, so GPU floats stay small.

export const PERIOD = 16384;        // terrain repeats after this many metres along Z
export const REBASE = 512;
export const MILE = 1609.344;       // gravel section roads cross the highway every mile, at world z = n * MILE
export const ROAD = {
  laneWidth: 3.6,                   // centreline → edge line
  pavedHalf: 4.3,                   // asphalt edge
  shoulderHalf: 5.6,                // gravel shoulder edge
  ditchBottom: 9.5,                 // |u| of ditch bottom
  ditchDepth: 1.15,
  ditchOuter: 18,                   // natural terrain resumes here
  embankment: 0.6,                  // road surface height above natural terrain
  fenceLine: 19.5,                  // barbed-wire right-of-way fences run at this |u|
  poleLine: 15.0,                   // power poles stand at u = +poleLine (north side only)
  crossHalf: 3.4,                   // half width of the gravel section roads
};

const TAU = Math.PI * 2;
// [kx, kz, amplitude m, phase]  – wave numbers are integers per PERIOD so the land tiles along Z.
const WAVES = [
  [3, 5, 5.2, 0.4], [-4, 7, 3.6, 2.1], [6, -9, 2.6, 4.0], [9, 13, 1.7, 1.2],
  [-14, 12, 1.15, 5.3], [17, 21, 0.75, 0.9], [-26, 31, 0.42, 3.3], [38, 27, 0.26, 2.6],
];
// [k, amplitude m, phase]
const BENDS = [[3, 85, 0.7], [7, 13, 2.2], [13, 7, 4.4]];

export function terrainHeight(x, z) {
  let h = 0;
  for (const w of WAVES) h += w[2] * Math.sin(TAU / PERIOD * (w[0] * x + w[1] * z) + w[3]);
  return h;
}
export function roadX(z) {
  let x = 0;
  for (const b of BENDS) x += b[1] * Math.sin(TAU / PERIOD * b[0] * z + b[2]);
  return x;
}
/** dx/dz of the centreline */
export function roadSlope(z) {
  let s = 0;
  for (const b of BENDS) s += b[1] * TAU / PERIOD * b[0] * Math.cos(TAU / PERIOD * b[0] * z + b[2]);
  return s;
}
/** Yaw (three.js rotation.y) that faces along the road heading west (−Z). */
export function roadYaw(z) { return Math.atan(roadSlope(z)); }
export function roadY(z) { return terrainHeight(roadX(z), z) + ROAD.embankment; }
export function crossDist(z) { return Math.abs(((z % MILE) + 1.5 * MILE) % MILE - MILE / 2); }

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Ground height including highway embankment, crown, ditches and crossroads. World coords in, metres out. */
export function groundHeight(x, z) {
  const h = terrainHeight(x, z);
  const au = Math.abs(x - roadX(z));
  if (au >= ROAD.ditchOuter) return h;
  let p = -0.02 * Math.min(au, ROAD.pavedHalf) - 0.045 * Math.max(0, Math.min(au, ROAD.shoulderHalf) - ROAD.pavedHalf);
  const cross = 1 - sstep(ROAD.crossHalf + 0.6, ROAD.crossHalf + 5, crossDist(z));
  p -= sstep(ROAD.shoulderHalf, ROAD.ditchBottom, au) * ROAD.ditchDepth * (1 - cross);
  const t = sstep(ROAD.ditchBottom, ROAD.ditchOuter, au);
  return mix(roadY(z) + p, h, t);
}
function mix(a, b, t) { return a + (b - a) * t; }

export function groundNormal(x, z, out, e = 0.6) {
  const dx = groundHeight(x + e, z) - groundHeight(x - e, z);
  const dz = groundHeight(x, z + e) - groundHeight(x, z - e);
  const l = Math.hypot(dx, 2 * e, dz);
  out.x = -dx / l; out.y = 2 * e / l; out.z = -dz / l;
  return out;
}

/** What a tyre is standing on: 'asphalt' | 'shoulder' | 'gravel' | 'grass' */
export function surfaceAt(x, z) {
  const au = Math.abs(x - roadX(z));
  if (au < ROAD.pavedHalf) return 'asphalt';
  if (crossDist(z) < ROAD.crossHalf) return 'gravel';
  if (au < ROAD.shoulderHalf) return 'shoulder';
  return 'grass';
}

/** Deterministic hash → [0,1). Use integer inputs (tile / feature index) for repeatable scenery. */
export function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const f = n => { const s = String(+n.toFixed(9)); return /[.e]/.test(s) ? s : s + '.0'; };
// All functions take RENDER-space xz. Needs uniform vec4 uOrigin (x, z mod PERIOD, z mod MILE, unused).
export const WORLD_GLSL = /* glsl */`
#define PERIOD ${f(PERIOD)}
#define MILE ${f(MILE)}
#define ROAD_LANE ${f(ROAD.laneWidth)}
#define ROAD_PAVED ${f(ROAD.pavedHalf)}
#define ROAD_SHOULDER ${f(ROAD.shoulderHalf)}
#define ROAD_DITCH ${f(ROAD.ditchBottom)}
#define ROAD_OUTER ${f(ROAD.ditchOuter)}
#define ROAD_CROSS ${f(ROAD.crossHalf)}
float terrainHeight(vec2 p){
  p += uOrigin.xy; float h = 0.0;
  ${WAVES.map(w => `h += ${f(w[2])}*sin(${f(TAU / PERIOD * w[0])}*p.x + ${f(TAU / PERIOD * w[1])}*p.y + ${f(w[3])});`).join('\n  ')}
  return h;
}
/* render-space x of the centreline at render-space z */
float roadX(float z){
  z += uOrigin.y;
  return ${BENDS.map(b => `${f(b[1])}*sin(${f(TAU / PERIOD * b[0])}*z + ${f(b[2])})`).join(' + ')} - uOrigin.x;
}
float roadSlope(float z){
  z += uOrigin.y;
  return ${BENDS.map(b => `${f(b[1] * TAU / PERIOD * b[0])}*cos(${f(TAU / PERIOD * b[0])}*z + ${f(b[2])})`).join(' + ')};
}
float roadY(float z){ return terrainHeight(vec2(roadX(z), z)) + ${f(ROAD.embankment)}; }
/* distance to the nearest section road centreline */
float crossDist(float z){ return abs(mod(z + uOrigin.z + 0.5*MILE, MILE) - 0.5*MILE); }
float groundHeight(vec2 p){
  float h = terrainHeight(p), rx = roadX(p.y);
  float au = abs(p.x - rx);
  if (au >= ROAD_OUTER) return h;
  float q = -0.02*min(au, ROAD_PAVED) - 0.045*max(0.0, min(au, ROAD_SHOULDER) - ROAD_PAVED);
  float cr = 1.0 - smoothstep(ROAD_CROSS + 0.6, ROAD_CROSS + 5.0, crossDist(p.y));
  q -= smoothstep(ROAD_SHOULDER, ROAD_DITCH, au)*${f(ROAD.ditchDepth)}*(1.0 - cr);
  float t = smoothstep(ROAD_DITCH, ROAD_OUTER, au);
  return mix(terrainHeight(vec2(rx, p.y)) + ${f(ROAD.embankment)} + q, h, t);
}
vec3 groundNormal(vec2 p, float e){
  float dx = groundHeight(p + vec2(e,0.)) - groundHeight(p - vec2(e,0.));
  float dz = groundHeight(p + vec2(0.,e)) - groundHeight(p - vec2(0.,e));
  return normalize(vec3(-dx, 2.0*e, -dz));
}
`;
