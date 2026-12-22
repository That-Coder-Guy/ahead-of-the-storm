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
import { TileLayer, PLANT_GLSL, deal, plantTexture } from './tiles.js';
import { VERTEX_SHADOWS, TRUCK_GAP, vertexLit } from './shared.js';
import { createForbs } from './forbs.js';
import { G, landGLSL, PALE_GLSL, STAND_GLSL, CANOPY_GLSL, MOTTLE, CLUMP } from './land.js';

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
const VERT_PARS = /* glsl */`
#define VERGE_REACH ${VERGE_REACH.toFixed(2)}
vec2 shadowSeed;
${VERTEX_SHADOWS}
${LIGHTING_GLSL}
${landGLSL(true)}
${PALE_GLSL}
${STAND_GLSL}
${CANOPY_GLSL}
${PLANT_GLSL}
uniform vec4 uFade; uniform vec3 uBand; uniform float uDetail; /* uBand: tile size, minimum pixels, width factor; uDetail: run-time share of the blades */
${TRUCK_GAP}
`;

/* position = (side -1..1, t along the blade, blade of the chunk); a blade in tPlants: root x, z | rndA, rndB | rndC, rank/2, all 16 bit */
const VERT_WORLD = /* glsl */`
  int way = int(aTile.z); uvec4 blade = plantAt((way >> 4) + int(position.z)); way &= 15;
  vec2 rr = unpack16(blade.z); float rank = rr.y*2.0, seed = aTile.w, reach = way >= 8 ? VERGE_REACH : 1.0;   /* short mown grass needs its dense blades further out */
  vec2 spot = unpack16(blade.x), p = aTile.xy + orient(spot, way & 7)*uBand.x;
  float dist = distance(p, uCamPos.xz);
  float dens = smoothstep(uFade.x, uFade.y, dist)*(1.0 - smoothstep(uFade.z*reach, uFade.w*reach, dist))*uDetail;
  if (dens*1.15 <= rank || offScreen(vec3(p.x, uCarPos.y, p.y), 2.0 + 0.03*dist)) DROP
  vec2 rn = unpack16(blade.y); float rA = fract(rn.x + seed*3.17), rB = fract(rn.y + seed*5.31), rC = fract(rr.x + seed*7.73), side = position.x, t = position.y;
  shadowSeed = spot*917.0 + 13.0;
  Land l = landAt(p);
  if (l.kind == 1.0) { /* young corn: blades gather into plants along the rows */
    float c0 = l.rowAxis > 0.5 ? p.x + uOrigin.x : p.y + uOrigin.z; float c1 = (floor(c0/0.762) + 0.5)*0.762 - c0;
    float e0 = l.rowAxis > 0.5 ? p.y + uOrigin.z : p.x + uOrigin.x; float e1 = (floor(e0/0.20) + 0.5)*0.20 - e0;
    p += l.rowAxis > 0.5 ? vec2(c1, e1) : vec2(e1, c1);
    vec2 stray = hash22(floor(vec2(c0/0.762, e0/0.20)) + 7.0) - 0.5; p += stray*0.09 + (vec2(rA, rB) - 0.5)*0.03; if (stray.x*stray.y > 0.20) dens *= 0.3;
  }
  dens *= l.cover;
  float grow = smoothstep(rank, rank + 0.14, dens*1.15);
  if (grow <= 0.0) DROP

  /* ---- distant blades melt into the stand they belong to: single strokes lose their contrast, tufts keep theirs */
  vec2 qw = p + uOrigin.xy + l.warp; float clump = ${CLUMP}, melt = pow(smoothstep(4.0, 60.0, dist), 0.8);

  /* ---- what kind of blade */
  float dry = step(rC, l.dry);                              /* last year's straw */
  float head = l.kind == 2.0 ? step(rB, 0.55) : l.kind == 0.0 && l.h > 0.22 ? step(rB, 0.025 + 0.04*l.fresh) : 0.0; /* seed head on a thin culm */
  float len = l.h*mix(0.62, 1.22, rA*rA*0.5 + rB*0.5)*mix(1.0, 1.12, dry)*max(1.0 + clump*(l.kind == 1.0 ? 0.0 : 1.1)*smoothstep(0.10, 0.36, l.h), 0.45); float wid = mix(0.0036, 0.0078, rB);
  vec3 alb = mix(l.green, l.straw, dry);
  if (l.kind == 1.0) { wid = mix(0.022, 0.050, rA); len = l.h*mix(0.7, 1.25, rA); }
  if (dry > 0.5) wid *= 0.62;
  if (head > 0.5) { len = l.h*mix(1.15, 1.55, rA); wid = 0.0026; }
  wid *= mix(1.3, 1.0, smoothstep(0.10, 0.34, l.h));
  len *= mix(0.25, 1.0, grow);
  float gap = truckGap(p); if (gap < 0.45) { len *= mix(0.10, 1.0, smoothstep(0.0, 0.45, gap)); if (gap < 0.0) len = min(len, 0.05); }

  /* ---- shape: a constant-curvature arc. Bend vector = own droop + wind */
  vec4 w = grassWind(p);
  float az = rA*61.0 + rC*17.0; vec2 own = vec2(cos(az), sin(az));
  float stiff = head > 0.5 ? 0.65 : dry > 0.5 ? 0.75 : 1.0;
  float droop = l.kind == 1.0 ? mix(1.0, 2.0, rB) : head > 0.5 ? 0.22 : mix(0.22, 1.05, rB*rC + 0.3*rA)*stiff;
  float thrash = w.w*0.011*(0.35 + 0.65*w.z);
  float ph = rA*40.0 + dot(p + uOrigin.xy, vec2(0.7976700, 0.5000777)); float fl = sin(uTime*(5.0 + 5.0*rB) + ph)*0.7 + sin(uTime*(11.0 + 6.0*rC) + ph*1.7 + t*2.0)*0.3;
  vec2 bend = own*droop*(1.0 - 0.45*w.z) + w.xy*stiff*(0.75 + 0.5*rA) + (w.xy*0.45 + vec2(-w.y, w.x)*0.35 + own*0.15)*thrash*fl;
  if (gap < 0.6) { vec2 away = normalize(p - uCarPos.xz + 1e-4); bend += away*0.9*(1.0 - smoothstep(0.0, 0.6, gap)); }
  float th = max(length(bend), 0.03); vec2 bd = bend/th; th = min(th, 2.2);
  /* wind pushes the whole stem over from its foot; droop only curls the upper part */
  float a0 = th*0.42*sat(length(w.xy)*stiff/th*0.9), k = max(th - a0, 0.02), a = a0 + k*t;
  float hx = len*(cos(a0) - cos(a))/k, hy = len*(sin(a) - sin(a0))/k;
  vec3 root = vec3(p.x, groundHeight(p) - 0.015, p.y);
  vec3 c = root + vec3(bd.x*hx, max(hy, 0.0), bd.y*hx);
  vec3 T = vec3(bd.x*sin(a), cos(a), bd.y*sin(a));

  /* ---- width: the blade's own facing close up, turned toward the viewer as it approaches a pixel */
  vec3 Vv = normalize(uCamPos - c); float d3 = distance(uCamPos, c);
  float faz = az*1.7 + 1.0; vec3 Wo = vec3(cos(faz), 0.0, sin(faz)); Wo = normalize(Wo - T*dot(Wo, T));
  vec3 Wv = normalize(cross(T, Vv)); if (dot(Wo, Wv) < 0.0) Wo = -Wo;
  float need = (uMirror > 0.5 ? 0.00177 : uPx)*uBand.y*d3; float natural = wid*uBand.z*inversesqrt(uDetail); float face = smoothstep(0.35, 1.0, need/natural);
  vec3 W = normalize(mix(Wo, Wv, max(face, 0.25)));
  float prof = t < 0.35 ? mix(0.62, 1.0, t/0.35) : pow(max(1.0 - (t - 0.35)/0.65, 0.0), 0.75);
  if (l.kind == 1.0 && t < 0.3) prof *= mix(0.30, 1.0, t/0.3);
  float tip = 0.0;
  if (head > 0.5) { tip = smoothstep(0.62, 0.74, t); prof = mix(0.8, l.kind == 2.0 ? 3.0 : 1.7, tip)*(1.0 - 0.92*smoothstep(0.80, 1.0, t)); }
  float ww = max(natural*prof, need*sqrt(min(prof, 1.0)))*mix(0.35, 1.0, grow);
  at = c + W*(side*0.5*ww);

  /* ---- colour */
  float r2 = fract(rA*7.0 + rC*3.0);
  float calm = 1.0 - 0.8*melt;
  alb *= mix(1.0, mix(0.70, 1.36, r2), calm);
  alb = mix(alb, alb*vec3(1.22, 1.02, 0.72), (rB - 0.3)*0.6*calm);
  float tone = (${MOTTLE})*(1.0 + clump*CLUMP_TONE); alb *= tone;
  alb = mix(alb*mix(vec3(0.95, 0.80, 0.62), vec3(1.0), smoothstep(0.0, 0.35, t)), alb*vec3(1.12, 1.05, 0.95), 0.25*t);
  if (dry < 0.5 && r2 > 0.55 && l.kind != 1.0) alb = mix(alb, l.straw*0.9*tone, 0.6*(1.0 - 0.6*melt)*smoothstep(0.72, 1.0, t));      /* browned tips */
  if (tip > 0.0) alb = mix(alb, l.kind == 2.0 ? vec3(0.36, 0.265, 0.125) : mix(vec3(0.310, 0.258, 0.122), vec3(0.240, 0.192, 0.105), r2), tip);
  alb = windPale(alb, w.z*smoothstep(0.1, 0.5, t));
  alb *= mix(0.78, 1.0, smoothstep(0.12, 0.34, l.h));                                         /* turf is duller, as in the terrain shader */
  float wet = stormWet(p); alb *= mix(1.0, 0.62, wet);

  /* ---- light */
  vec3 N = normalize(cross(W, T)); if (dot(N, Vv) < 0.0) N = -N; N = normalize(N + W*side*0.35);
  float mean = max(melt, 0.25);
  vec3 P = at;
  float hh = sat(hy/max(mix(min(len, l.h), l.h, l.cover*l.cover), 0.03));     /* where the stand thins out nothing is left to shade a short blade */ float depth = max(1.0 - hh, 0.0);
  float Ly = max(uKeyDir.y, 0.0) + 0.16; float closed = smoothstep(0.05, 0.30, l.h)*l.cover;
  float sun = exp(-0.62*depth*closed/Ly); sun = mix(sun, 1.0, 0.35*pow(sat(dot(Vv, uKeyDir)), 8.0));
  /* neighbours throw shadows across each blade at a different height: crisp light and shade instead of a smooth ramp */
  float shade = smoothstep(-0.12, 0.12, t - fract(rA*17.0 + rC*9.0)*0.95); sun *= mix(1.0, mix(0.35, 1.22, shade), closed*calm);
  float ao = mix(1.0, 0.22 + 0.78*pow(hh, 0.85), closed*0.95);
  float thru = 0.75*(1.0 - 0.6*max(dry, tip));
  if (melt > 0.0) {
    Stand st = standAt(l, w, vec3(0.0, 1.0, 0.0), Vv, dist, landAlbedo(l), tone, clump*0.6);
    float lift = mix(1.0, mix(0.66, 1.16, hh)*mix(0.93, 1.07, r2), 1.0 - 0.7*smoothstep(130.0, 380.0, dist));      /* tops catch the light, feet stay in shade; what is left of one blade's own colour */
    st.alb = mix(st.alb, HEADS*tone, 0.38*l.heads*smoothstep(0.55, 1.0, t));      /* the haze of seed heads over a tall stand */
    alb = mix(alb, st.alb*mix(1.0, 0.62, wet), melt*0.92); T = normalize(mix(T, st.T, melt));
    sun = mix(sun, st.seen*lift, melt); ao = mix(ao, st.ao*lift, melt); thru = mix(thru, 0.75*(1.0 - 0.6*l.dry)*(1.0 - 0.5*st.low), melt);
  }
  sun *= shadowMaps(P, vec3(0.0, 1.0, 0.0))*cloudShadow(P);
  float gloss = mix((dry > 0.5 ? 0.5 : 1.0) + 1.2*wet, 0.7 + wet, melt);
  vCol = applyFog(grassShade(alb, T, N, mean, thru, sun, ao, gloss, P, Vv), P);
`;

/** The blades of one tile, and the mesh of one chunk of them */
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
  const pos = [], idx = [], n = band.segs * 2 + 1;
  for (let b = 0; b < chunk; b++) {
    for (let s = 0; s < band.segs; s++) { const t = Math.pow(s / band.segs, 0.9), a = b * n + s * 2; pos.push(-1, t, b, 1, t, b); idx.push(a, a + 1, a + 2); if (s < band.segs - 1) idx.push(a + 2, a + 1, a + 3); }
    pos.push(0, 1, b);
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return { geometry: g, ranks: cells, blades: plantTexture(tex) };
}

export function createGrass(ctx) {
  const q = ctx.quality.grass, lean = q < 0.5, group = new THREE.Group(); ctx.scene.add(group);
  const reach = Math.min(1, 0.42 + 0.58 * q);          // lower quality also pulls the bands in: the terrain shader takes over earlier
  G.uGrassFar.value = BANDS[3].fade[3] * reach;
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), uDetail = { value: 1 };
  const makeBand = (b, i) => {
    const count = Math.max(8, Math.round(b.density * b.size * b.size * (i ? q : Math.max(q, 0.4)) * (lean && i === 2 ? 0.75 : 1))), segs = lean ? Math.min(b.segs, i > 2 ? 1 : 2) : b.segs;
    const fade = i === 0 ? b.fade : b.fade.map(d => (d > 0 ? d * reach : d));
    const chunk = Math.round(288 / (2 * segs + 1)), { geometry, ranks, blades } = bladeTile({ ...b, segs }, count, chunk);
    const material = vertexLit({
      name: 'grass-' + b.name, pars: VERT_PARS, vertex: VERT_WORLD,
      uniforms: { ...G, uDetail, tPlants: { value: blades }, uFade: { value: new THREE.Vector4(...fade) }, uBand: { value: new THREE.Vector3(b.size, b.px * (ctx.quality.msaa ? 1 : 1.3), b.width * Math.pow(Math.min(q, 1), -0.55)) } },
    });
    return new TileLayer({ name: b.name, size: b.size, cells: b.cells, chunk, ranks, fade, geometry, material, order: i, vergeReach: i === 0 ? VERGE_REACH : 1, layer: b.name === 'rear' ? LAYER.MIRROR_ONLY : LAYER.NO_MIRROR }).addTo(group);
  };
  const bands = (lean ? BANDS.slice(0, 4) : BANDS).map(makeBand);
  bands.push(createForbs(q, uDetail).addTo(group));
  // the rear-view camera of pipeline.js, posed here too because it is only moved while rendering
  const rear = ctx.quality.mirror ? makeBand(REAR_BAND, 5) : null, rearCam = new THREE.PerspectiveCamera(26, 4, 0.6, 1000);
  if (rear) ctx.pipeline.rearCam.layers.enable(LAYER.MIRROR_ONLY);

  return {
    bands, group,
    /** Share of the modelled blades that is drawn, 0.2..1. Cheap enough to change every frame; the remaining blades widen a little. */
    get detail() { return uDetail.value; }, set detail(v) { uDetail.value = Math.min(1, Math.max(0.2, v)); },
    update(camera) {
      const o = ctx.origin; camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const b of bands) b.select(o, camera.position.x + o.x, camera.position.z + o.z, frustum, uDetail.value);
      if (rear) {
        const c = ctx.car; rearCam.position.set(c.x - o.x, c.y + 1.62, c.z - o.z); rearCam.rotation.set(-0.02 - c.pitch, c.yaw + Math.PI, 0, 'YXZ'); rearCam.updateMatrixWorld();
        frustum.setFromProjectionMatrix(pv.multiplyMatrices(rearCam.projectionMatrix, rearCam.matrixWorldInverse.copy(rearCam.matrixWorld).invert()));
        rear.select(o, c.x, c.z, frustum, uDetail.value);
      }
    },
  };
}
