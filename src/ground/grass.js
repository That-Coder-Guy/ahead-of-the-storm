// Modelled grass. Every blade is real geometry (no alpha), lit per vertex: a blade is only a pixel or two wide, so that is
// both cheaper and calmer than per-pixel shading, and MSAA does the antialiasing.
//
// Nested bands of world-snapped, instanced tiles surround the camera. A band's tile is one static mesh of blades
// sorted by a random rank; the vertex shader compares the rank with the wanted density, so blades grow in one by one as
// the camera approaches. Widths never fall below about a pixel, which keeps 30 m/s passes free of shimmer.
import * as THREE from 'three';
import { LIGHTING_GLSL } from '../core/glsl.js';
import { hash } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { TileLayer, Nursery, PLANT_GLSL, deal, plantTexture } from './tiles.js';
import { VERTEX_SHADOWS, TRUCK_GAP } from './shared.js';
import { createForbs } from './forbs.js';
import { G, landGLSL, PALE_GLSL, STAND_GLSL, CANOPY_GLSL, MOTTLE, CLUMP, HEADS } from './land.js';

/*  size    tile edge, m
 *  cells   the tile is culled in cells × cells pieces
 *  density blades per m² at quality 1
 *  segs    segments per blade (2·segs+1 vertices)
 *  fade    [in0, in1, out0, out1] distance from the camera, m
 *  px      minimum blade width in pixels
 *  width   multiplies the natural blade width */
export const BANDS = [
  { name: 'verge', size: 2, cells: 2, density: 400, segs: 4, fade: [-2, -1, 5, 9.5], px: 1.15, width: 0.9 },
  { name: 'near', size: 4, cells: 2, density: 175, segs: 4, fade: [-2, -1, 14, 25], px: 1.0, width: 1.0 },
  { name: 'mid', size: 8, cells: 2, density: 70, segs: 2, fade: [13, 24, 40, 66], px: 1.1, width: 1.3 },
  { name: 'far', size: 24, cells: 3, density: 15, segs: 1, fade: [38, 62, 80, 165], px: 1.1, width: 1.8 },
  { name: 'field', size: 64, cells: 2, density: 0.9, segs: 1, fade: [70, 150, 220, 420], px: 1.0, width: 4 },   // tufts a pixel high: they keep the open range from looking like smooth cloth
];

/** a coarse stand that only the rear-view camera sees */
const REAR_BAND = { name: 'rear', size: 8, cells: 2, density: 20, segs: 2, fade: [-2, -1, 28, 70], px: 1.3, width: 1.8 };

const VERGE_REACH = 1.7;                             // the short mown strip keeps its dense blades this much further out

/* The arc of a blade: point, tangent T and height hy above the root at t along it */
const ARC = /* glsl */`
vec3 bladeAt(vec3 root, float len, vec2 bend, vec2 shake, float phase, float push, float t, out vec3 T, out float hy){
  bend += shake*0.3*sin(phase + t*2.0); float th = max(length(bend), 0.03); vec2 bd = bend/th; th = min(th, 2.2);
  /* wind pushes the whole stem over from its foot; droop only curls the upper part */
  float a0 = th*0.42*sat(push/th*0.9), k = max(th - a0, 0.02), a = a0 + k*t, hx = len*(cos(a0) - cos(a))/k; hy = len*(sin(a) - sin(a0))/k;
  T = vec3(bd.x*sin(a), cos(a), bd.y*sin(a)); return root + vec3(bd.x*hx, max(hy, 0.0), bd.y*hx);
}
`;

/* The first third of the work: what never changes about a blade, found once when its place comes into view. In tPlants: root x, z | rndA, rndB | rndC, rank/2, all 16 bit */
const SEED = {
  pars: /* glsl */`
${landGLSL(true)}
${PLANT_GLSL}
uniform vec3 uBand;
`,
  main: /* glsl */`
  int way = int(aTile.z); uvec4 blade = plantAt((way >> 4) + plant); way &= 15;
  float seed = aTile.w; vec2 p = aTile.xy + orient(unpack16(blade.x), way & 7)*uBand.x;
  vec2 rn = unpack16(blade.y); float rA = fract(rn.x + seed*3.17), rB = fract(rn.y + seed*5.31), rC = fract(unpack16(blade.z).x + seed*7.73), some = 1.0;
  Land l = landAt(p);
  if (l.kind == 1.0) { /* young corn: blades gather into plants along the rows */
    float c0 = l.rowAxis > 0.5 ? p.x + uOrigin.x : p.y + uOrigin.z; float c1 = (floor(c0/0.762) + 0.5)*0.762 - c0;
    float e0 = l.rowAxis > 0.5 ? p.y + uOrigin.z : p.x + uOrigin.x; float e1 = (floor(e0/0.20) + 0.5)*0.20 - e0;
    p += l.rowAxis > 0.5 ? vec2(c1, e1) : vec2(e1, c1);
    vec2 stray = hash22(floor(vec2(c0/0.762, e0/0.20)) + 7.0) - 0.5; p += stray*0.09 + (vec2(rA, rB) - 0.5)*0.03; if (stray.x*stray.y > 0.20) some = 0.3;
  }
  vec2 qw = p + uOrigin.xy + l.warp; float clump = ${CLUMP};

  /* ---- what kind of blade */
  bool corn = l.kind == 1.0, wheat = l.kind == 2.0, dry = rC <= l.dry;                      /* dry: last year's straw */
  bool head = wheat ? rB <= 0.55 : l.kind == 0.0 && l.h > 0.22 ? rB <= 0.025 + 0.04*l.fresh : false; /* seed head on a thin culm */
  float len = l.h*mix(0.62, 1.22, rA*rA*0.5 + rB*0.5)*(dry ? 1.12 : 1.0)*max(1.0 + clump*(corn ? 0.0 : 1.1)*smoothstep(0.10, 0.36, l.h), 0.45);
  if (corn) len = l.h*mix(0.7, 1.25, rA);
  if (head) len = l.h*mix(1.15, 1.55, rA);
  float r2 = fract(rA*7.0 + rC*3.0), tone = (${MOTTLE})*(1.0 + clump*CLUMP_TONE), dull = mix(0.78, 1.0, smoothstep(0.12, 0.34, l.h));    /* turf is duller, as in the terrain shader */
  bool browned = !dry && !head && r2 > 0.55 && !corn; vec3 tip = browned ? l.straw*0.9*tone*dull : vec3(0.0);
  if (head) tip = (wheat ? vec3(0.36, 0.265, 0.125) : mix(vec3(0.310, 0.258, 0.122), vec3(0.240, 0.192, 0.105), r2))*dull;
  A = uvec4(packPlace((p - aTile.xy)/uBand.x), floatBitsToUint(groundHeight(p) - 0.015), packColour((dry ? l.straw : l.green)*tone*dull), packColour(landAlbedo(l)));
  B = uvec4(packColour(tip), pack8(vec4(l.h, l.cover, l.dry, l.bloom)), pack8(vec4(l.heads, clump*0.5 + 0.5, some*l.cover, (float(head) + 2.0*float(wheat) + 4.0*float(corn) + 8.0*float(dry) + 16.0*float(browned))/255.0)), packHalf2x16(vec2(len, tone)));
`,
};

/* The second third: one blade as it stands in this frame */
const BLADE = {
  pars: /* glsl */`
#define VERGE_REACH ${VERGE_REACH.toFixed(2)}
${landGLSL(true)}
${PALE_GLSL}
${STAND_GLSL}
${PLANT_GLSL}
${ARC}
uniform vec4 uFade; uniform vec3 uBand; uniform float uDetail; /* uBand: tile size, minimum pixels, width factor; uDetail: run-time share of the blades */
${TRUCK_GAP}
`,
  main: /* glsl */`
  int way = int(aTile.z); uvec4 blade = plantAt((way >> 4) + plant); way &= 15;
  vec2 rr = unpack16(blade.z); float rank = rr.y*2.0, seed = aTile.w, reach = way >= 8 ? VERGE_REACH : 1.0;   /* short mown grass needs its dense blades further out */
  if (rank > 1.5) DROP
  uvec4 S = seedAt(0), Z = seedAt(1); vec2 p = aTile.xy + unpackPlace(S.x)*uBand.x;
  float dist = distance(p, uCamPos.xz);
  float dens = smoothstep(uFade.x, uFade.y, dist)*(1.0 - smoothstep(uFade.z*reach, uFade.w*reach, dist))*uDetail;
  if (dens*1.15 <= rank || offScreen(vec3(p.x, uCarPos.y, p.y), 2.0 + 0.03*dist)) DROP
  vec4 what = unpack8(Z.z); dens *= what.z; float grow = smoothstep(rank, rank + 0.14, dens*1.15);
  if (grow <= 0.0) DROP
  vec2 rn = unpack16(blade.y), size = unpackHalf2x16(Z.w); float rA = fract(rn.x + seed*3.17), rB = fract(rn.y + seed*5.31), rC = fract(rr.x + seed*7.73), clump = what.y*2.0 - 1.0, tone = size.y;
  vec4 how = unpack8(Z.y); Land l; l.h = how.x; l.cover = how.y; l.dry = how.z; l.bloom = how.w; l.heads = what.x;
  int kind = int(what.w*255.0 + 0.5); bool head = (kind & 1) != 0, corn = (kind & 4) != 0, dry = (kind & 8) != 0;

  /* ---- distant blades melt into the stand they belong to: single strokes lose their contrast, tufts keep theirs */
  float melt = pow(smoothstep(4.0, 60.0, dist), 0.8);
  float len = size.x*mix(0.25, 1.0, grow), wid = head ? 0.0026 : (corn ? mix(0.022, 0.050, rA) : mix(0.0036, 0.0078, rB))*(dry ? 0.62 : 1.0);
  wid *= mix(1.3, 1.0, smoothstep(0.10, 0.34, l.h));
  float gap = truckGap(p); if (gap < 0.45) { len *= mix(0.10, 1.0, smoothstep(0.0, 0.45, gap)); if (gap < 0.0) len = min(len, 0.05); }

  /* ---- shape: a constant-curvature arc. Bend vector = own droop + wind */
  vec4 w = grassWind(p);
  float az = rA*61.0 + rC*17.0; vec2 own = vec2(cos(az), sin(az));
  float stiff = head ? 0.65 : dry ? 0.75 : 1.0;
  float droop = corn ? mix(1.0, 2.0, rB) : head ? 0.22 : mix(0.22, 1.05, rB*rC + 0.3*rA)*stiff;
  float thrash = w.w*0.011*(0.35 + 0.65*w.z);
  float ph = rA*40.0 + dot(p + uOrigin.xy, vec2(0.7976700, 0.5000777));
  vec2 shake = (w.xy*0.45 + vec2(-w.y, w.x)*0.35 + own*0.15)*thrash;
  vec2 bend = own*droop*(1.0 - 0.45*w.z) + w.xy*stiff*(0.75 + 0.5*rA) + shake*sin(uTime*(5.0 + 5.0*rB) + ph)*0.7;
  if (gap < 0.6) { vec2 away = normalize(p - uCarPos.xz + 1e-4); bend += away*0.9*(1.0 - smoothstep(0.0, 0.6, gap)); }
  vec3 root = vec3(p.x, uintBitsToFloat(S.y), p.y); float natural = wid*uBand.z*inversesqrt(uDetail), phase = mod(ph*1.7 + uTime*(11.0 + 6.0*rC), 6.2831853);
  if (!visible(root)) { vec3 to[3]; for (int i = 0; i < 3; i++) { vec3 T; float hy; to[i] = bladeAt(root, len, bend, shake, phase, length(w.xy)*stiff, float(i + 1)/3.0, T, hy); }
    if (unseen(root, to[0], to[1], to[2], 1.5*max(natural*3.0, uPx*uBand.y*2.0*dist))) DROP }

  /* ---- colour */
  float r2 = fract(rA*7.0 + rC*3.0);
  float calm = 1.0 - 0.8*melt; vec3 alb = unpackColour(S.z);
  alb *= mix(1.0, mix(0.70, 1.36, r2), calm);
  alb = mix(alb, alb*vec3(1.22, 1.02, 0.72), (rB - 0.3)*0.6*calm);
  float wet = stormWet(p), soak = mix(1.0, 0.62, wet);
  vec3 P = root + vec3(0.0, len*0.5, 0.0), Vv = normalize(uCamPos - P);
  Stand st = standAt(l, w, vec3(0.0, 1.0, 0.0), Vv, dist, unpackColour(S.w), tone, 0.0);

  /* ---- light and air that do not change along a blade */
  float closed = smoothstep(0.05, 0.30, l.h)*l.cover, flash = flashIrradiance(P, vec3(0.0, 1.0, 0.0)).b;
  A = uvec4(floatBitsToUint(root.xz), packHalf2x16(vec2(root.y - uCamPos.y, phase)), packHalf2x16(vec2(max(len, 1e-3), natural)));
  B = uvec4(packHalf2x16(bend), packHalf2x16(shake), packHalf2x16(w.xy), packHalf2x16(vec2(max(mix(min(len, l.h), l.h, l.cover*l.cover), 0.03), mod(az*1.7 + 1.0, 6.2831853))));
  C = uvec4(packColour(alb*soak), packColour(unpackColour(Z.x)*soak), packColour(st.alb*soak), packColour(applyFog(vec3(0.0), P)));
  D = uvec4(packHalf2x16(vec2(precipTau(uCamPos, P), flash)), pack8(vec4(closed, cloudShadow(P), w.z, (1.0 - 0.6*l.dry)*(1.0 - 0.5*st.low))), pack8(vec4(clump*0.5 + 0.5, l.heads, tone*soak*0.25, wet)),
    pack8(vec4(grow, r2, fract(rA*17.0 + rC*9.0), what.w)));
`,
};

/* The last third: one vertex of a blade, t along it, side -1..1 */
const VERTEX = {
  pars: /* glsl */`
vec2 shadowSeed; uniform vec3 uBand; uniform float uPx;
#define HEADS ${HEADS}
${VERTEX_SHADOWS}
${LIGHTING_GLSL}
${PALE_GLSL}
${CANOPY_GLSL}
${ARC}
`,
  main: /* glsl */`
  vec2 a_ = unpackHalf2x16(A.z), b_ = unpackHalf2x16(A.w), c_ = unpackHalf2x16(B.w), d_ = unpackHalf2x16(D.x), wind = unpackHalf2x16(B.z); vec4 e_ = unpack8(D.y), f_ = unpack8(D.z), g_ = unpack8(D.w);
  vec3 root = vec3(uintBitsToFloat(A.x), a_.x + uCamPos.y, uintBitsToFloat(A.y)); float len = b_.x, natural = b_.y, full = c_.x, faz = c_.y, closed = e_.x, up = e_.z, clump = f_.x*2.0 - 1.0, wet = f_.w, grow = g_.x, r2 = g_.y;
  int kind = int(g_.w*255.0 + 0.5); bool head = (kind & 1) != 0, wheat = (kind & 2) != 0, corn = (kind & 4) != 0, dry = (kind & 8) != 0, browned = (kind & 16) != 0; shadowSeed = g_.yz*vec2(937.0, 651.0);
  float dist = distance(root.xz, uCamPos.xz), melt = pow(smoothstep(4.0, 60.0, dist), 0.8), calm = 1.0 - 0.8*melt;

  vec3 T; float hy; vec3 c = bladeAt(root, len, unpackHalf2x16(B.x), unpackHalf2x16(B.y), a_.y, length(wind)*(head ? 0.65 : dry ? 0.75 : 1.0), t, T, hy);

  /* ---- width: the blade's own facing close up, turned toward the viewer as it approaches a pixel */
  vec3 Vv = normalize(uCamPos - c); float d3 = distance(uCamPos, c);
  vec3 Wo = vec3(cos(faz), 0.0, sin(faz)); Wo = normalize(Wo - T*dot(Wo, T));
  vec3 Wv = normalize(cross(T, Vv)); if (dot(Wo, Wv) < 0.0) Wo = -Wo;
  float need = (uMirror > 0.5 ? 0.00177 : uPx)*uBand.y*d3, face = smoothstep(0.35, 1.0, need/natural);
  vec3 W = normalize(mix(Wo, Wv, max(face, 0.25)));
  float prof = t < 0.35 ? mix(0.62, 1.0, t/0.35) : pow(max(1.0 - (t - 0.35)/0.65, 0.0), 0.75);
  if (corn && t < 0.3) prof *= mix(0.30, 1.0, t/0.3);
  float tip = 0.0;
  if (head) { tip = smoothstep(0.62, 0.74, t); prof = mix(0.8, wheat ? 3.0 : 1.7, tip)*(1.0 - 0.92*smoothstep(0.80, 1.0, t)); }
  float ww = max(natural*prof, need*sqrt(min(prof, 1.0)))*mix(0.35, 1.0, grow);
  at = c + W*(side*0.5*ww);

  /* ---- colour along the blade */
  vec3 alb = unpackColour(C.x), end = unpackColour(C.y);
  alb = mix(alb*mix(vec3(0.95, 0.80, 0.62), vec3(1.0), smoothstep(0.0, 0.35, t)), alb*vec3(1.12, 1.05, 0.95), 0.25*t);
  if (browned) alb = mix(alb, end, 0.6*(1.0 - 0.6*melt)*smoothstep(0.72, 1.0, t));
  if (tip > 0.0) alb = mix(alb, end, tip);
  alb = windPale(alb, up*smoothstep(0.1, 0.5, t));

  /* ---- light */
  vec3 N = normalize(cross(W, T)); if (dot(N, Vv) < 0.0) N = -N; N = normalize(N + W*side*0.35);
  float mean = max(melt, 0.25), hh = sat(hy/full), depth = 1.0 - hh;     /* where the stand thins out nothing is left to shade a short blade */
  float Ly = max(uKeyDir.y, 0.0) + 0.16, down = pow(sat(dot(Vv, uKeyDir)), 8.0);
  float sun = mix(exp(-0.62*depth*closed/Ly), 1.0, 0.35*down);
  /* neighbours throw shadows across each blade at a different height: crisp light and shade instead of a smooth ramp */
  sun *= mix(1.0, mix(0.35, 1.22, smoothstep(-0.12, 0.12, t - g_.z*0.95)), closed*calm);
  float ao = mix(1.0, 0.22 + 0.78*pow(hh, 0.85), closed*0.95);
  float thru = 0.75*(1.0 - 0.6*max(float(dry), tip));
  if (melt > 0.0) { /* standAt() of land.js for a level stand */
    float lift = mix(1.0, mix(0.66, 1.16, hh)*mix(0.93, 1.07, r2), 1.0 - 0.7*smoothstep(130.0, 380.0, dist));      /* tops catch the light, feet stay in shade; what is left of one blade's own colour */
    float Sy = max(uKeyDir.y, 0.0) + 0.10, Vy = max(Vv.y, 0.0) + 0.03;
    vec3 stand = mix(unpackColour(C.z), HEADS*f_.z*4.0, 0.38*f_.y*smoothstep(0.55, 1.0, t));      /* the haze of seed heads over a tall stand */
    alb = mix(alb, stand, melt*0.92); T = normalize(mix(T, normalize(vec3(wind.x, 1.35 + cos(length(wind))*0.4, wind.y)), melt));
    sun = mix(sun, mix(Sy/(Sy + Vy), 1.0, 0.6*down)*lift, melt); ao = mix(ao, mix(0.92, 0.55, sat(Vy*1.4))*(1.0 + clump*0.3)*lift, melt); thru = mix(thru, 0.75*e_.w, melt);
  }
  sun *= e_.y; if (sun > 0.0) sun *= shadowMaps(at, vec3(0.0, 1.0, 0.0));
  float gloss = mix((dry ? 0.5 : 1.0) + 1.2*wet, 0.7 + wet, melt);
  vCol = grassShade(alb, T, N, mean, thru, sun, ao, gloss, d_.y*vec3(0.74, 0.84, 1.0), at, Vv)*exp(-uHaze*d3 - d_.x) + unpackColour(C.w);
`,
};

/** The blades of one tile, dealt into chunks */
function bladeTile(band, count, chunk) {
  const key = band.segs * 1000 + band.size, blades = [], bits = v => Math.min(65535, Math.round(v * 65535));
  // bunch grass: about half of the blades stand in tufts of a hand's width, the rest fill in
  const clumps = Math.max(4, Math.round(band.size * band.size * 5.5));
  for (let b = 0; b < count; b++) {
    let x, z;
    if (hash(b, 1, key) < 0.55) {
      const c = Math.floor(hash(b, 2, key) * clumps), r = (0.03 + 0.13 * hash(c, 9, key)) * Math.sqrt(hash(b, 3, key)) * 1.4, a = hash(b, 4, key) * 6.2832;
      x = hash(c, 7, key) + Math.cos(a) * r / band.size; z = hash(c, 8, key) + Math.sin(a) * r / band.size; x -= Math.floor(x); z -= Math.floor(z);
    } else { x = hash(b, 5, key); z = hash(b, 6, key); }
    blades.push({ x, z, rank: (b + 0.5) / count, a: hash(b, 10, key), b: hash(b, 11, key), c: hash(b, 12, key) });
  }
  const { order, cells } = deal(blades, band.cells, chunk), tex = new Uint32Array(order.length * 4).fill(0xffffffff);
  order.forEach((i, k) => { if (i < 0) return; const b = blades[i]; tex[k * 4] = bits(b.x) + bits(b.z) * 65536; tex[k * 4 + 1] = bits(b.a) + bits(b.b) * 65536; tex[k * 4 + 2] = bits(b.c) + bits(b.rank / 2) * 65536; });
  return { ranks: cells, blades: plantTexture(tex) };
}

export function createGrass(ctx) {
  const q = ctx.quality.grass, lean = q < 0.5, group = new THREE.Group(); ctx.scene.add(group);
  const reach = Math.min(1, 0.42 + 0.58 * q);          // lower quality also pulls the bands in: the terrain shader takes over earlier
  G.uGrassFar.value = BANDS[3].fade[3] * reach;
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), uDetail = { value: 1 }, nursery = new Nursery(ctx.renderer);
  const makeBand = (b, i) => {
    const count = Math.max(8, Math.round(b.density * b.size * b.size * (i ? q : Math.max(q, 0.4)) * (lean && i === 2 ? 0.75 : 1))), segs = lean ? Math.min(b.segs, i > 2 ? 1 : 2) : b.segs;
    const fade = i === 0 ? b.fade : b.fade.map(d => (d > 0 ? d * reach : d));
    const chunk = 360 / (2 * segs + 1), { ranks, blades } = bladeTile({ ...b, segs }, count, chunk);
    const uniforms = { ...G, uDetail, tPlants: { value: blades }, uFade: { value: new THREE.Vector4(...fade) }, uBand: { value: new THREE.Vector3(b.size, b.px * (ctx.quality.msaa ? 1 : 1.3), b.width * Math.pow(Math.min(q, 1), -0.55)) } };
    return new TileLayer({ name: b.name, size: b.size, cells: b.cells, chunk, ranks, fade, order: i, vergeReach: i === 0 ? VERGE_REACH : 1, mask: b.name === 'rear' ? LAYER.MIRROR_ONLY : LAYER.NO_MIRROR, layer: (attr, beds) => nursery.layer(b.name, segs, chunk, uniforms, SEED, BLADE, VERTEX, attr, beds) }).addTo(group);
  };
  const blades = (lean ? BANDS.slice(0, 4) : BANDS).map(makeBand), bands = [...blades, createForbs(q, uDetail).addTo(group)];
  const rear = ctx.quality.mirror ? makeBand(REAR_BAND, 5) : null; if (rear) ctx.pipeline.rearCam.layers.enable(LAYER.MIRROR_ONLY);
  const look = (camera, layers, x, z) => { frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert())); for (const b of layers) b.select(ctx.origin, x, z, frustum, uDetail.value); };

  return {
    bands, group, nursery,
    /** Share of the modelled blades that is drawn, 0.2..1. Cheap enough to change every frame; the remaining blades widen a little. */
    get detail() { return uDetail.value; }, set detail(v) { uDetail.value = Math.min(1, Math.max(0.2, v)); },
    update(camera) { camera.updateMatrixWorld(); look(camera, bands, camera.position.x + ctx.origin.x, camera.position.z + ctx.origin.z); },
    /** just before the outside is drawn, when the shadows and the sky of this frame are ready */
    sow(camera) { nursery.sow(blades, camera); },
    lookBack(camera) { if (rear) { look(camera, [rear], ctx.car.x, ctx.car.z); nursery.sow([rear], camera); } },
  };
}
