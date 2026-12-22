// What grows where, how the wind moves it and how a stand of grass catches light.
// One GLSL library used by the terrain fragment shader AND the blade vertex shaders, so near grass, far grass
// and bare ground always agree on colour, height and gusts.
import * as THREE from 'three';
import { MILE, ROAD, roadX, hash } from '../core/world.js';
import { sampleNoise } from '../core/uniforms.js';

export const PARCEL = MILE / 2;       // fields are half-mile (160 acre) quarter sections
export const KIND = { PRAIRIE: 0, CORN: 1, WHEAT: 2, HAY: 3 };

// The three random numbers of every parcel the land can show, for the shaders: exactly hash(ix, iz, 57 | 131 | 211) cut to 24 bits.
const PARCELS = 80;                   // parcels across, half of them south of the highway
function parcelTexture() {
  const d = new Float32Array(PARCELS * 1024 * 4), h = (x, z, c) => Math.floor(hash(x, z, c) * 16777216) / 16777216;
  for (let z = 0, i = 0; z < 1024; z++) for (let x = -PARCELS / 2; x < PARCELS / 2; x++, i += 4) { d[i] = h(x, z, 57); d[i + 1] = h(x, z, 131); d[i + 2] = h(x, z, 211); }
  const t = new THREE.DataTexture(d, PARCELS, 1024, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}

/** Uniforms owned by this module, shared by reference between all of its materials. */
export const G = {
  uParcelBase: { value: 0 },                      // parcel index (along z) of the start of the origin's mile, modulo 1024
  tParcels: { value: parcelTexture() },
  uGustOff: { value: [0, 0, 0, 0] },              // metres the gust pattern has drifted: xy inflow, zw outflow
  uPx: { value: 0.0008 },                         // radians per pixel
  uGrassFar: { value: 150 },                      // where modelled grass has completely handed over to the terrain shader
};

// ---- parcel lookup, mirrored in GLSL below
const mod = (a, b) => ((a % b) + b) % b;
/** What is planted in the half-mile parcel containing a world position: { kind, tall 0..1 (ungrazed), ix, iz } */
export function parcelAt(x, z) {
  const north = x - roadX(z) > 0, i = Math.floor(x / PARCEL);
  const ix = north ? Math.max(i, 0) : Math.min(i, -1), iz = Math.floor(z / PARCEL);
  const r = hash(ix, mod(iz, 1024), 57);
  return { kind: r < 0.075 ? KIND.CORN : r < 0.135 ? KIND.WHEAT : r < 0.18 ? KIND.HAY : KIND.PRAIRIE, tall: hash(ix, mod(iz, 1024), 131), ix, iz };
}

/** GLSL for a tNoise coordinate rotated by `deg` with one tile every ~`size` m. Rotation and odd sizes hide the texture's
 *  repetition; the z factors are whole multiples of 1/PERIOD so nothing jumps when the origin wraps. `q` = P.xz + uOrigin.xy */
export function uv(size, deg, stretch = 1, v = 'q') {
  const [a, b, c, d] = uvMatrix(size, deg, stretch).map(x => x.toFixed(10));
  return `vec2(dot(${v}, vec2(${a}, ${b})), dot(${v}, vec2(${c}, ${d})))`;
}
function uvMatrix(size, deg, stretch = 1) {
  const c = Math.cos(deg * Math.PI / 180) / size, s = Math.sin(deg * Math.PI / 180) / size, k = x => Math.round(x * 16384) / 16384;
  return [c, k(s), -s * stretch, k(c * stretch)];
}
export const CLOVER_MIN = 0.575;
const CLOVER = [uvMatrix(97, 41), uvMatrix(410, -15)];
/** The clover patch field in JS (world coordinates), without its finest octave: lets whole tiles of flowers be skipped */
export function cloverAt(x, z) {
  const [m, n] = CLOVER;
  return sampleNoise(m[0] * x + m[1] * z, m[2] * x + m[3] * z, 1) * 0.7 + sampleNoise(n[0] * x + n[1] * z, n[2] * x + n[3] * z, 0) * 0.3;
}
/** No less than `clover` of landAt() below: with its finest octave, which rides on the warped coordinates */
const WARP = [uvMatrix(2310, 23), uvMatrix(540, -38), uvMatrix(17, -17)];
export function bloomAt(x, z) {
  const [m, n, o] = WARP, a = sampleNoise(m[0] * x + m[1] * z, m[2] * x + m[3] * z, 1) - 0.5, b = sampleNoise(n[0] * x + n[1] * z + 0.37, n[2] * x + n[3] * z + 0.37, 1) - 0.5;
  const u = x + b * 24 + a * 70, v = z + b * 17 - a * 50, d = sampleNoise(o[0] * u + o[1] * v, o[2] * u + o[3] * v, 0) - 0.5;
  const t = Math.min(1, Math.max(0, (cloverAt(x, z) + d * 0.15 + 0.01 - CLOVER_MIN) / (0.72 - CLOVER_MIN))); return t * t * (3 - 2 * t);
}
/** metre-scale brightness mottling, shared by blades and terrain. `qw` = q + Land.warp, which breaks up the tiling */
export const MOTTLE = `1.0 + (LN(${uv(27, 65, 1, 'qw')}).r - 0.5)*0.85 + (LN(${uv(7.3, -28, 1, 'qw')}).r - 0.5)*0.55`;

export const HEADS = 'vec3(0.300, 0.238, 0.142)';       // albedo of ripening seed heads

/** @param {boolean} vertex true for vertex shaders, which have no implicit derivatives */
export const landGLSL = vertex => {
/* tNoise where only some pixels want it: the mip level cannot come from the neighbours */
const gust = (size, deg, stretch, v, shift = '') => vertex ? `LN(${uv(size, deg, stretch, v)}${shift})` : `textureGrad(tNoise, ${uv(size, deg, stretch, v)}${shift}, ${uv(size, deg, stretch, 'qx')}, ${uv(size, deg, stretch, 'qy')})`;
return /* glsl */`
#define HEADS ${HEADS}
#define CLUMP_TONE 0.85
#define CLOVER_MIN ${CLOVER_MIN}
#define PARCEL ${PARCEL.toFixed(3)}
#define FENCE ${ROAD.fenceLine.toFixed(1)}
#define LN(uv) ${vertex ? 'textureLod(tNoise, uv, 0.0)' : 'texture2D(tNoise, uv)'}
uniform highp sampler2D tParcels; uniform float uParcelBase, uPx, uGrassFar; uniform vec4 uGustOff;
${vertex ? '' : 'vec2 qx, qy;   /* how q changes from pixel to pixel, for lookups inside a branch */'}

/* 1 inside |d| < halfWidth, with a soft edge; in fragment shaders also filtered to the pixel so thin lines fade instead of dashing */
float band(float d, float halfWidth, float soft){
  float fw = ${vertex ? '0.0' : 'fwidth(d)'}; float e = max(soft, fw);
  return (1.0 - smoothstep(halfWidth - e*0.5, halfWidth + e*0.5, abs(d)))*min(1.0, 2.0*halfWidth/max(fw, 1e-4));
}
struct Land {
  float u;       // signed distance from the highway centreline
  float kind;    // 0 prairie/pasture, 1 corn, 2 wheat, 3 hay
  float h;       // canopy height, m
  float cover;   // 0 bare … 1 closed stand
  float dry;     // share of last year's straw
  vec3 green;    // albedo of this year's leaves
  vec3 straw;    // albedo of dry stems
  float gravel;  // section roads and shoulders
  float dirt;    // tracks, bare patches
  float rowAxis; // crops: 0 rows run north-south (x), 1 rows run along z
  float fresh;   // 0 dull … 1 lush
  vec2 warp;     // offset for fine tiling patterns
  float heads;   // 0..1 haze of ripening seed heads over a tall stand
  float bloom;   // how much sweet clover and other flowers grow here
};

Land landAt(vec2 p){
  Land l; vec2 q = p + uOrigin.xy;
  float X = q.x, zs = p.y + uOrigin.z;
  l.u = p.x - roadX(p.y); float au = abs(l.u);
  float cd = crossDist(p.y);
  vec4 a = LN(${uv(2310, 23)}), b = LN(${uv(540, -38)} + 0.37);
  l.warp = (b.g - 0.5)*vec2(24.0, 17.0) + (a.g - 0.5)*vec2(70.0, -50.0); vec2 qw = q + l.warp;
  vec4 c = LN(${uv(71, 52, 1, 'qw')} + 0.11), d = LN(${uv(17, -17, 1, 'qw')});
  float na = a.r - 0.5, nb = b.r - 0.5, nc = c.r - 0.5, nd = d.r - 0.5;

  /* ---- which field is this */
  float fx = X/PARCEL, fz = zs/PARCEL;
  float ix = l.u > 0.0 ? max(floor(fx), 0.0) : min(floor(fx), -1.0), iz = mod(floor(fz) + uParcelBase, 1024.0);
  vec3 lot = texelFetch(tParcels, ivec2(clamp(int(ix) + ${PARCELS / 2}, 0, ${PARCELS - 1}), int(iz)), 0).xyz; float r = lot.x, tall = lot.y, r3 = lot.z;   /* hash() of world.js, so JS knows what is planted where */
  float xl = X - ix*PARCEL, zl = fract(fz)*PARCEL;            /* position inside the parcel */
  float edgeZ = min(zl, PARCEL - zl), road = au - FENCE;       /* the parcel next to the highway is bounded by the fence */
  float edgeX = l.u > 0.0 ? min(ix < 0.5 ? road : xl, PARCEL - xl) : min(ix > -1.5 ? road : PARCEL - xl, xl);
  float edge = min(edgeZ, edgeX);
  l.kind = r < 0.075 ? 1.0 : r < 0.135 ? 2.0 : r < 0.18 ? 3.0 : 0.0;
  if (l.kind == 1.0 && r3 < 0.35) edge = min(edge, 392.0 - length(vec2(xl, zl) - 0.5*PARCEL)); /* centre-pivot circle, grass in the corners */
  if (edge < 5.0 + nb*4.0) l.kind = 0.0;
  l.rowAxis = step(0.5, fract(r3*7.0));

  /* ---- mixed-grass prairie: broad soft patches of lush, dull and russet */
  float lush = sat(0.46 + na*1.7 + nb*1.5 + nc*0.75 + (tall - 0.5)*0.24);
  float rs = smoothstep(0.46, 0.66, b.g + nc*0.35 + (1.0 - lush)*0.12);      /* little bluestem keeps its red-brown stems */
  l.fresh = lush;
  l.green = mix(vec3(0.118, 0.128, 0.040), vec3(0.066, 0.108, 0.026), lush);
  l.green = mix(l.green, vec3(0.078, 0.106, 0.050), sat(rs*0.6));
  l.straw = mix(vec3(0.275, 0.222, 0.106), vec3(0.222, 0.162, 0.080), rs);
  l.dry = mix(0.40, 0.09, lush) + rs*0.10;
  float graze = mix(0.20, 0.58, smoothstep(0.25, 0.8, tall));
  l.h = max(graze*(0.72 + 1.2*(nc + 0.6*nd) + 0.5*(lush - 0.5) + 0.35*rs), 0.13);
  l.cover = 1.0; l.dirt = 0.0; l.gravel = 0.0;

  /* thin soil and cattle-worn patches */
  float worn = smoothstep(0.66, 0.74, c.r*0.55 + b.r*0.25 + a.g*0.25 + nd*0.35)*(1.0 - 0.6*lush);
  l.dirt = max(l.dirt, worn*0.9);
  /* two-rut track just inside the fence on some parcels, wandering a little */
  if (r3 > 0.45) {
    float w = (au - FENCE - 7.5) + 2.2*sin(q.y*0.0245437) + 1.1*sin(q.y*0.0797670 + 2.0);
    float rough = nd*0.25 + (LN(${uv(3.1, 9)}).r - 0.5)*0.5;
    float rut = max(band(w - 0.82, 0.17 + rough*0.5, 0.22), band(w + 0.82, 0.17 - rough*0.5, 0.22));
    l.dirt = max(l.dirt, rut*smoothstep(-0.12, 0.10, nb + nd + rough*0.7 + 0.05)); l.h *= mix(1.0, 0.38, 1.0 - smoothstep(0.9, 1.7, abs(w)));
  }

  /* ---- crops */
  if (l.kind == 1.0) { l.green = vec3(0.056, 0.088, 0.027); l.dry = 0.0; l.h = 0.50*(0.9 + nc*0.7); l.dirt = 0.0; l.cover = 1.0; }
  else if (l.kind == 2.0) { float ripe = sat(0.86 + nb*1.5 + na*0.8); l.green = mix(vec3(0.115, 0.128, 0.040), vec3(0.232, 0.180, 0.070), ripe); l.straw = vec3(0.345, 0.255, 0.112); l.dry = 0.35 + 0.5*ripe; l.h = 0.78*(0.96 + nc*0.25); l.dirt = 0.0; }
  else if (l.kind == 3.0) { l.green = mix(vec3(0.105, 0.135, 0.040), vec3(0.075, 0.120, 0.030), sat(0.5 + nb*2.0)); l.dry = 0.22; l.h = 0.16; l.dirt *= 0.4; }

  /* ---- highway right of way: mown next to the shoulder, rank smooth brome out to the fence */
  if (au < FENCE + 0.6) {
    float mown = 1.0 - smoothstep(10.2, 11.6, au + nc*3.0 + nd*0.8);
    l.kind = 0.0; l.green = mix(mix(vec3(0.092, 0.122, 0.036), vec3(0.062, 0.108, 0.026), sat(0.45 + nc*2.0 + nb)), vec3(0.105, 0.128, 0.042), mown*0.7);
    l.straw = vec3(0.256, 0.208, 0.108); l.dry = mix(0.12, 0.24, mown);
    l.h = mix(0.62*(1.0 + nc*1.3 + nd*0.8), 0.165*(1.0 + nd*1.6 + nc), mown); l.dirt = 0.0;
    float gr = 1.0 - smoothstep(-0.25, 0.55, au - 5.35 - nd*1.6);      /* ragged edge where weeds creep into the gravel */
    l.gravel = max(l.gravel, gr);
  }
  /* ---- gravel section roads: every mile across the highway, and along x = n miles */
  float mx = abs(X) > 0.5*MILE ? abs(mod(X + 0.5*MILE, MILE) - 0.5*MILE) : 1e4;
  float rd = min(cd, mx);
  if (rd < 14.0) {
    float verge = 1.0 - smoothstep(5.0, 11.0, rd + nc*5.0);
    l.h = mix(l.h, 0.22 + 0.25*sat(nd*2.0 + 0.5), verge); if (rd < 8.5) { l.kind = 0.0; l.dirt = 0.0; }
    float ap = 1.0 - smoothstep(4.1, 13.0, au);                       /* the road module flares an apron where the gravel meets the highway */
    l.gravel = max(l.gravel, band(rd - nd*1.3, ROAD_CROSS + 0.25 + (rd == cd ? 3.0*ap*ap : 0.0), 0.9));
  }
  float clover = smoothstep(CLOVER_MIN, 0.72, LN(${uv(97, 41)}).g*0.7 + LN(${uv(410, -15)}).r*0.3 + nd*0.15);
  l.bloom = clover*(l.kind == 0.0 ? 1.0 : 0.0)*smoothstep(0.2, 0.4, l.h)*(au < FENCE + 2.0 || rd < 14.0 ? 1.0 : 0.22);
  l.heads = l.kind == 0.0 ? smoothstep(0.26, 0.55, l.h)*sat(0.25 + 3.0*(nc + 0.5*nb) + 0.6*l.dry) : 0.0;
  l.green *= 1.32; l.straw *= 1.25;                            /* single leaves are brighter than a self-shaded stand */
  l.h = clamp(l.h, 0.06, 1.0);
  l.cover = (1.0 - l.gravel)*(1.0 - 0.94*l.dirt);
  return l;
}
/* mean over the visible top of the stand, where taller straw and seed heads are over-represented */
vec3 landAlbedo(Land l){ return mix(l.green, l.straw, min(l.dry*1.3 + 0.07*smoothstep(0.15, 0.4, l.h), 1.0))*1.10; }

/* ---- wind over the grass. xy: lean direction*angle (rad), z: 0..1 how strongly a gust is turning pale undersides up, w: local speed */
vec4 grassWind(vec2 p){
  vec2 q = p + uOrigin.xy; float s = stormS(p); float g = smoothstep(-320.0, -60.0, s);
  vec2 W = stormWind(p); float v = length(W);
  /* waves are long across the wind, short along it, and ride on a slower, larger envelope */
  vec2 qa = q - uGustOff.xy, qb = q - uGustOff.zw;
  float ga = 0.0, gb = 0.0;
  if (g < 1.0) ga = ${gust(290, 12, 2.3, 'qa')}.r*0.62 + ${gust(1130, -20, 1, 'qa', ' + 0.3')}.g*0.38;
  if (g > 0.0) gb = ${gust(270, -9, 2.4, 'qb')}.r*0.45 + ${gust(118, 14, 3.4, 'qb', ' + 0.7')}.r*0.27 + ${gust(1010, 25, 1, 'qb')}.g*0.28;
  float n = mix(ga, gb, g); float wave = smoothstep(0.42, 0.62, n);
  float edge = exp(-pow((s + 150.0)/110.0, 2.0))*sat(uStorm.z*1.5);   /* the front itself: one hard shove */
  float vg = v*(0.45 + 0.95*wave) + 10.0*edge;
  float ang = 1.52*(1.0 - exp(-vg/9.0));
  return vec4(W/max(v, 0.01)*ang, sat((wave*0.85 + edge*0.5)*smoothstep(1.5, 20.0, vg)*1.15), vg);
}
`; };

/** Albedo of a leaf when a gust turns up its pale underside: w = grassWind().z */
export const PALE_GLSL = /* glsl */`
vec3 windPale(vec3 alb, float w){ return mix(alb, mix(vec3(1.02, 1.0, 0.74)*lum(alb)*1.85, alb*1.65, 0.5), w*0.85); }
`;

/** Tufts: tone and height structure half a metre to two metres across, shared by blades and terrain so a sward keeps its
 *  light and dark pattern across the hand-over. Mean 0, about -0.5..0.5; mip-mapping fades it out in the terrain shader. */
export const CLUMP = `((LN(${uv(5.3, 47, 1, 'qw')}).r - 0.5)*1.25 + (LN(${uv(2.17, -11, 1, 'qw')}).r - 0.5)*0.95)`;

/** The closed stand seen from outside, as one surface. Distant blades converge on exactly this, so where modelled grass ends
 *  nothing changes. `tone` carries the mottling (mean 1), `tuft` -0.5..0.5 opens and closes the canopy. Needs PALE_GLSL. */
export const STAND_GLSL = /* glsl */`
struct Stand { vec3 alb; vec3 T; float seen; float ao; float low; };
Stand standAt(Land l, vec4 w, vec3 N, vec3 V, float dist, vec3 base, float tone, float tuft){
  tone = mix(tone, 1.0, 0.35*smoothstep(80.0, 400.0, dist));      /* foreshortening packs the mottling into stripes: calm them */
  Stand c; c.alb = base*tone;
  c.alb = mix(c.alb, vec3(0.34, 0.27, 0.030), l.bloom*0.13*smoothstep(20.0, 70.0, dist));             /* flowers too small to model from here */
  c.alb = mix(c.alb, HEADS*tone, 0.16*l.heads);
  c.alb = windPale(c.alb, w.z);
  c.T = normalize(vec3(w.x, 1.35 + cos(length(w.xy))*0.4, w.y));
  float Ly = max(dot(N, uKeyDir), 0.0) + 0.10, Vy = max(dot(N, V), 0.0) + 0.03;
  c.low = 1.0 - smoothstep(0.12, 0.34, l.h);                    /* cropped turf: more stubble and thatch in view, less glow */
  c.alb = mix(c.alb, c.alb*0.62 + vec3(0.040, 0.030, 0.014), c.low*0.8);
  c.seen = Ly/(Ly + Vy); c.seen = mix(c.seen, 1.0, 0.6*pow(sat(dot(V, uKeyDir)), 8.0));  /* no visible self-shadow when looking down-sun */
  c.ao = mix(0.92, 0.55, sat(Vy*1.4))*(1.0 + tuft*0.5);
  return c;
}
`;

/** Light model for a stand of grass. Needs SHADOW_GLSL and LIGHTING_GLSL. */
export const CANOPY_GLSL = /* glsl */`
/* Leaves are thin: light arriving on the far side comes through, yellower. */
const vec3 LEAF_T = vec3(1.18, 1.10, 0.42);
/* Radiance/irradiance of leaves with tangent T. mean=1: averaged over every rotation of the leaf about its own stem
   (closed form of ∫ n·v n·l), so a distant field equals the sum of its blades. mean=0: this blade's own normal N. */
vec3 leafScatter(vec3 alb, vec3 T, vec3 N, float mean, float thru, vec3 V, vec3 L){
  float nl = dot(N, L); float r0 = max(nl, 0.0), t0 = max(-nl, 0.0);
  float tl = dot(T, L), tv = dot(T, V); vec3 lp = L - T*tl, vp = V - T*tv;
  float sl = sqrt(max(1.0 - tl*tl, 1e-4)), sv = sqrt(max(1.0 - tv*tv, 1e-4));
  float cp = clamp(dot(lp, vp)/(sl*sv), -1.0, 1.0), ph = acos(cp), sp = sqrt(1.0 - cp*cp);
  float r1 = (sp + (PI - ph)*cp)*0.25*sl, t1 = (sp - ph*cp)*0.25*sl;
  return alb/PI*(mix(r0, r1, mean) + LEAF_T*thru*mix(t0, t1, mean));
}
/* sun: visibility of the key light inside the stand, ao: sky visibility, flash: lightning */
vec3 grassShade(vec3 alb, vec3 T, vec3 N, float mean, float thru, float sun, float ao, float gloss, vec3 flash, vec3 P, vec3 V){
  vec3 c = leafScatter(alb, T, N, mean, thru, V, uKeyDir)*uKeyColor*sun;
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 nv = normalize(V - T*dot(T, V) + up*0.55);
  float r2 = max(V.x*V.x + V.z*V.z, 1e-8), away = atan(-V.z, -V.x)/(2.0*PI) + 0.5, b = 0.35 - V.y;       /* two looks past the leaf share a compass bearing */
  vec3 au = ambient(up), av = ambient(nv), ab = textureLod(tIrr, vec2(away, riseToV(b*inversesqrt(r2 + b*b))), 0.0).rgb;
  c += alb*(av*0.62 + au*0.30 + ab*LEAF_T*thru*0.30)*ao;
  /* waxy sheen: long highlight around the stem, plus the pale sky mirrored at grazing angles */
  vec3 H = normalize(V + uKeyDir); float th = dot(T, H); float F = 0.04 + 0.96*pow(1.0 - sat(dot(V, H)), 5.0);
  c += uKeyColor*sun*gloss*F*pow(max(1.0 - th*th, 0.0), 14.0)*0.42;
  float graz = pow(1.0 - sat(abs(V.y)), 4.0);
  c += textureLod(tDome, vec2(away, riseToV(0.35*inversesqrt(r2 + 0.1225))), 6.0).rgb*(0.012 + 0.030*graz)*gloss*ao;
  c += alb/PI*flash*ao;
  if (uHeadlight > 0.001) for (int i = 0; i < 2; i++) { vec3 L; vec3 E = headlightAt(P, i, L); if (E.x > 1e-5) c += leafScatter(alb, T, N, mean, thru, V, L)*E*(0.25 + 0.5*ao); }
  return c;
}
`;
