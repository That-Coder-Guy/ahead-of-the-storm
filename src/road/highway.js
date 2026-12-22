// The two-lane highway: a ribbon mesh that follows the land, and its asphalt / shoulder / wet-road shader.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { ROAD_AMBIENT, ROAD_LIB } from './shared.glsl.js';
import { STRIP_LEN, STRIP_WIDTH } from './strips.js';
import { TILE } from './textures.js';

const EDGE = 6.5;                                   // outermost column; the ragged gravel edge is cut inside this
const COLUMNS = [-EDGE, -6.0, -5.6, -4.95, -4.3, -3.0, -1.5, -0.3, 0, 0.3, 1.5, 3.0, 4.3, 4.95, 5.6, 6.0, EDGE];
const BLOCK = 64;                                   // the mesh moves in steps of this, so its vertices never swim
export const DASH_PERIOD = 16384 / 1344;            // 12.19 m = 40 ft, fitted to the terrain period

function ribbonGeometry() {
  const rows = [], reach = 8192;
  for (let z = 0; z < reach;) { rows.push(z); z += z < 192 ? 4 : z < 576 ? 8 : z < 1600 ? 16 : z < 3200 ? 32 : 64; } rows.push(reach);
  const zs = [...rows.slice(1).map(z => -z).reverse(), ...rows], C = COLUMNS.length, pos = [], idx = [];
  for (const z of zs) for (const u of COLUMNS) pos.push(u, 0, z);
  const near = zs.slice(1).map((_, r) => r).sort((a, b) => Math.abs(zs[a] + zs[a + 1]) - Math.abs(zs[b] + zs[b + 1])); // nearest first: hills hide what lies behind them
  for (const r of near) for (let c = 0; c < C - 1; c++) { const i = r * C + c; idx.push(i, i + C, i + 1, i + 1, i + C, i + C + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx); return g;
}

// What a pixel needs depends on where it lies: the driven lanes never show loose stone, the shoulder no asphalt. Only the
// textures that can be seen are read, each at up to 16 anisotropic samples a time.
const SURFACE = /* glsl */`
  float u = vRoad.x, au = abs(u), dist = length(P - uCamPos), zw = P.z + uOrigin.y;
  vec2 dx = dFdx(vec2(vRoad.x, P.z)), dy = dFdy(vec2(vRoad.x, P.z)); float fu = abs(dx.x) + abs(dy.x), fz = abs(dx.y) + abs(dy.y);   /* pixel footprint */
  float side = u < 0.0 ? -1.0 : 1.0;
  float near = 1.0 - smoothstep(6.0, 26.0, dist);

  /* ---- slow variation */
  float nA = texture2D(tNoise, vec2(u/17.0, P.z/64.0)).r, nB = texture2D(tNoise, vec2(u/3.1 + 0.4, P.z/8.0)).g, nC = texture2D(tNoise, vec2(u/0.9, P.z/0.5 + 0.2)).r;

  /* ---- junction: gravel dragged on to the asphalt, paint interrupted */
  float cd = crossDist(P.z), junction = 1.0 - smoothstep(${(3.4).toFixed(1)}, 10.0, cd);

  /* ---- ragged outer edge over the grass */
  float rag = 5.72 + (nB - 0.5)*0.9 + (nC - 0.5)*0.5 + 0.7*junction;
  if (au > rag - 0.25*(1.0 - near)*ign(gl_FragCoord.xy)) discard;

  /* ---- where the asphalt ends, and the loose stones thrown on to it there and at junctions */
  float edge = 4.30 + (nB - 0.5)*0.22 + (nC - 0.5)*0.10;
  float paved = 1.0 - smoothstep(edge - 0.5*max(fu, 0.012), edge + 0.5*max(fu, 0.012), au);
  float loose = smoothstep(1.0, 0.0, (edge - au)/0.75)*0.36 + junction*smoothstep(0.6, 4.2, au)*0.5;

  vec2 tuv = vec2(u, P.z)/${TILE.toFixed(1)}; vec3 dust = vec3(0.30, 0.245, 0.175);
  float path = 0.0, paint = 0.0, stone = 0.0, height = 0.0; vec2 bump = vec2(0.0); vec3 paintCol = vec3(0.0);

  if (paved > 0.0) { /* ======== asphalt */
    vec4 asp = textureGrad(tAsphalt, tuv, dx/${TILE.toFixed(1)}, dy/${TILE.toFixed(1)});

    /* ---- 32 m pieces of cracked and patched road, picked and mirrored at random */
    float zb = P.z/${STRIP_LEN.toFixed(1)}, bi = floor(zb), bh = hash12(vec2(mod(bi + uOrigin.y/${STRIP_LEN.toFixed(1)}, 512.0), 7.0));
    float worn = textureLod(tNoise, vec2(0.37, (zw + 0.5)/4096.0), 1.0).r;                    /* long good and bad stretches */
    float pick = bh + (worn - 0.5)*1.6, layer = pick < 0.22 ? 3.0 : pick < 0.52 ? 0.0 : pick < 0.84 ? 1.0 : 2.0; vec2 across1 = vec2((fract(bh*57.31) < 0.5 ? -1.0 : 1.0)/${STRIP_WIDTH.toFixed(1)}, 1.0/${STRIP_LEN.toFixed(1)});
    vec4 strip = textureGrad(tStrip, vec3(u*across1.x + 0.5, zb - bi, layer), dx*across1, dy*across1);

    float streak = textureGrad(tNoise, vec2(u*0.42, P.z/128.0 + 0.6), dx*vec2(0.42, 1.0/128.0), dy*vec2(0.42, 1.0/128.0)).r;   /* stretched along the direction of travel */
    float lane = au - 1.8, rut = (abs(lane) - 0.86)/0.30, centre = exp(-lane*lane*7.0);
    path = exp(-rut*rut)*(0.75 + 0.6*(streak - 0.2));
    float job = mod(floor(zw/1024.0), 16.0), age = hash12(vec2(job, 3.0));                               /* separately paved kilometre jobs */

    float tone = exp2((strip.b - 0.502)*2.3);
    vec3 base = vec3(0.140, 0.137, 0.130)*mix(0.86, 1.14, age);
    base *= (0.80 + 0.42*nA)*(0.90 + 0.22*nB)*(1.0 + 0.13*path - 0.20*centre*smoothstep(0.25, 0.75, streak + 0.12))*tone;
    float agg = asp.b/vMeans.x; base *= mix(1.0, agg, 0.92);
    /* outer 40 cm: never driven on, dust and sand collect there */
    float dusty = smoothstep(3.55, 4.35, au)*(0.35 + 0.6*nA) + junction*smoothstep(1.2, 4.2, au)*0.55;
    dusty *= 0.55 + 0.9*(1.0 - asp.a);
    float k = near*0.42, crack = smoothstep(k*0.75, 1.0 - k*0.75, strip.g + near*(nC - 0.5)*0.25), tar = smoothstep(k, 1.0 - k, strip.r + near*(nC - 0.5)*0.5);
    base = mix(base, dust*0.72, clamp(dusty, 0.0, 0.62)*(1.0 - tar*0.6));

    /* ---- paint. Weathered: gone from the high stones first, scrubbed by tyres and ploughs */
    float ends = smoothstep(6.0, 6.6, cd);                                                   /* lines stop at the side road */
    vec2 zone = step(0.5, textureLod(tRoadLog, vec2(zw/16384.0, 0.5), 0.0).rg);
    float wob = (nA - 0.5)*0.03;
    float white = boxCov(au, 3.60 + wob, 0.058, fu)*ends;
    float dashAt = zone.x > zone.y ? -0.10 : zone.y > zone.x ? 0.10 : 0.0;
    float yellow = max(boxCov(u, 0.10 + wob, 0.052, fu)*zone.x, boxCov(u, -0.10 + wob, 0.052, fu)*zone.y);
    yellow = max(yellow, boxCov(u, dashAt + wob, 0.052, fu)*pulseCov(zw, ${DASH_PERIOD.toFixed(6)}, 3.05, fz)*(1.0 - zone.x*zone.y));
    float scrub = 0.30 + 0.55*nA + 0.35*(nB - 0.5) + 0.22*(age - 0.5) + 0.35*junction;        /* 0 new … 1 gone */
    float hold = 1.0 - smoothstep(0.0, 0.42, scrub*1.25 - 0.62 + (asp.a - 0.52)*mix(0.0, 0.62, near) + (nC - 0.5)*0.55);
    hold = mix(0.60*(1.35 - scrub), hold, 0.35 + 0.65*near)*(1.0 - crack)*(1.0 - 0.93*tar);
    paint = max(white, yellow)*clamp(hold, 0.0, 0.94);
    paintCol = mix(vec3(0.56, 0.55, 0.52), vec3(0.50, 0.265, 0.028), step(white, yellow))*mix(1.0, 0.88 + 0.12*agg, near)*(1.0 - 0.25*dusty);

    base = mix(base, vec3(0.017, 0.016, 0.017), tar*0.93);
    base *= 1.0 - 0.80*crack;
    base = mix(base, paintCol, paint);
    s.albedo = base; s.roughness = mix(0.86, 0.70, path*0.8); s.specular = 0.85; s.ao = 1.0 - 0.55*crack;
    s.roughness = mix(s.roughness, 0.60, tar); s.roughness = mix(s.roughness, 0.62, paint);
    bump = (asp.rg*2.0 - 1.0)*mix(0.62, 0.40, path)*(1.0 - 0.85*tar)*(1.0 - 0.35*paint);
    float dip = (au - 4.12)/0.20;
    height = -0.0085*path + (strip.a - 0.502)*0.05 + (nA - 0.5)*0.011 + (nB - 0.5)*0.005 - 0.009*exp(-dip*dip) + asp.a*0.0022 + 0.003*tar;

    /* ---- milled rumble strip on the paved shoulder: 30 cm grooves, with gaps for cyclists */
    float rumbleOn = step(3.6, mod(zw, 16.0))*ends*smoothstep(9.0, 12.0, cd), rz = fract(P.z/0.32) - 0.5;
    float across = smoothstep(3.70, 3.76, au)*(1.0 - smoothstep(4.05, 4.11, au)), fadeR = 1.0 - smoothstep(0.10, 0.34, fz);
    float gz = rz/0.29, gu = (au - 3.905)/0.20, groove = max(0.0, 1.0 - gz*gz - gu*gu*gu*gu);     /* the drum leaves a shallow scallop */
    float gr = rumbleOn*smoothstep(0.0, 0.55, groove);
    s.albedo *= mix(1.0, 0.72 + 0.10*rz, mix(rumbleOn*across*0.45, gr, fadeR)); s.ao *= 1.0 - 0.30*gr*fadeR;
    bump.y += -rz*2.2*gr*fadeR; bump *= 1.0 - 0.4*gr; height -= 0.012*groove*gr;
  }

  if (loose > 0.0 || paved < 1.0) { /* ======== gravel shoulder, and stones on the asphalt */
    vec4 grv = textureGrad(tGravel, tuv, dx/${TILE.toFixed(1)}, dy/${TILE.toFixed(1)});
    stone = smoothstep(0.0, 0.05, grv.a - 1.0 + loose)*step(0.02, loose);
    float gtone = grv.b/vMeans.y; vec3 rockTint = mix(vec3(1.06, 0.98, 0.86), vec3(0.90, 0.95, 1.02), smoothstep(0.35, 0.75, nC));
    vec3 gravel = mix(dust, vec3(0.285, 0.255, 0.205)*rockTint, smoothstep(0.30, 0.52, grv.a))*(0.55 + 0.45*gtone)*(0.78 + 0.45*nA);
    float grown = smoothstep(4.75, 6.1, au + (nB - 0.5)*1.3 + (nC - 0.5)*0.7)*(1.0 - junction);  /* thatch creeping in from the ditch */
    gravel = mix(gravel, mix(vec3(0.13, 0.105, 0.05), vec3(0.052, 0.072, 0.022), smoothstep(0.42, 0.66, nB))*(0.6 + 0.8*nC), grown*0.85);
    s.albedo = mix(mix(s.albedo, gravel*1.05, stone), gravel, 1.0 - paved);
    s.roughness = mix(s.roughness, 0.93, max(1.0 - paved, stone)); s.specular = mix(s.specular, 0.6, 1.0 - paved);
    bump = mix(bump, (grv.rg*2.0 - 1.0)*0.95, max(1.0 - paved, stone));
    float drop = 1.0 - smoothstep(0.0, 0.10, abs(au - edge - 0.03));                             /* broken lip where the mat ends */
    s.albedo *= 1.0 - 0.28*drop*near; s.ao *= 1.0 - 0.3*drop*near*(1.0 - paved);
    height = mix(height, -0.0045 + 0.010*grv.a - 0.035*(nA - 0.5) - 0.018*(nB - 0.5), 1.0 - paved);
  }

  /* ======== water. wet: 0 dry, <0.3 spots, 0.5 film, 1 streaming */
  float wet = stormWet(P.xz), film = 0.0, pool = 0.0; vec2 ring = vec2(0.0);
  if (wet > 0.001) {
    float rain = stormRain(P.xz);
    float behind = smoothstep(9000.0, 24000.0, stormS(P.xz));                                 /* the wheel paths dry first */
    wet = clamp(wet*(1.0 + 0.30*(nB - 0.5)) - 0.35*behind*path*(1.0 - 0.6*wet), 0.0, 1.0);
    /* first big drops: dark coins that grow together */
    float want = smoothstep(0.0, 0.30, wet), spot = 0.0;
    if (dist < 30.0 && want < 1.0) for (int l = 0; l < 2; l++) {
      float dk = l == 0 ? 17.0 : 29.0; vec2 dq = P.xz*dk, dc = floor(dq), dh = hash22(mod(dc, 512.0*dk) + float(l)*31.0);   /* whole cells per 512 m, so a new origin leaves the drops where they are */
      float size = fract(dh.x*9.7), dr = 0.14 + 0.32*size*size; spot = max(spot, step(fract(dh.y*31.7), want*0.75)*(1.0 - smoothstep(dr*0.7, dr, length(dq - dc - dr - (1.0 - 2.0*dr)*dh))));
    }
    float damp = mix(want, max(spot, smoothstep(0.55, 1.0, want)), (1.0 - smoothstep(9.0, 30.0, dist))*(1.0 - smoothstep(0.75, 1.0, want)));
    film = smoothstep(0.34, 0.85, wet)*mix(0.80, 1.0, rain);
    float level = -0.0230 + 0.0140*wet*wet + 0.0055*rain;                                     /* metres, same datum as height */
    pool = smoothstep(-0.0012, 0.0022, level - height)*smoothstep(0.4, 0.7, wet);
    float soak = mix(0.46, 0.55, 1.0 - paved);
    vec3 wetAlb = s.albedo*soak; wetAlb *= mix(vec3(1.0), s.albedo/max(lum(s.albedo), 1e-3), 0.35);
    s.albedo = mix(s.albedo, mix(wetAlb, s.albedo*0.75, paint), damp); s.albedo *= 1.0 - 0.45*pool*(1.0 - 0.5*paint);
    float through = 1.0 - max(film, pool)*(0.96*pow5(1.0 - max(V.y, 0.0)));              /* light leaving the asphalt is partly turned back by the film */
    s.albedo *= through;
    float water = max(film*mix(0.45, 0.88, paved)*(1.0 - 0.5*stone), pool);
    bump *= mix(1.0, 0.34, film); bump *= 1.0 - 0.97*pool;
    /* the wind drags the water along: cat's-paws on standing water, sheets of sheen over the film */
    vec2 wd = normalize(uWind.xy + vec2(1e-3)), run = wd*uWind.w; float gale = smoothstep(4.0, 20.0, length(uWind.xy));
    vec2 rq = (vec2(u, P.z) - run*0.55)*vec2(1.0, 1.0)/0.9; float calm = 1.0 - smoothstep(6.0, 24.0, dist);
    if (calm*pool*gale > 0.0) { vec2 ax = dx/0.9, ay = dy/0.9; float r0 = textureGrad(tNoise, rq, ax, ay).g, r1 = textureGrad(tNoise, rq + vec2(0.016, 0.), ax, ay).g, r2 = textureGrad(tNoise, rq + vec2(0., 0.016), ax, ay).g; bump += vec2(r0 - r1, r0 - r2)*pool*gale*calm*0.32; }
    float sheen = textureGrad(tNoise, vec2(u*0.16, P.z*0.0625) - vec2(wd.x*0.16, wd.y*0.0625)*uWind.w*0.8, dx*vec2(0.16, 0.0625), dy*vec2(0.16, 0.0625)).r - 0.5;
    if (dist < 18.0 && rain > 0.01) ring = rainRings(P.xz, rain)*(1.0 - smoothstep(4.0, 16.0, dist))*max(pool, film*0.25)*0.22;
    bump += ring;
    float far = smoothstep(8.0, 60.0, dist);
    s.roughness = mix(mix(s.roughness, s.roughness*0.72, damp), mix(0.30, 0.25 - 0.22*sheen*(0.3 + 0.7*gale), paved), water*paved + film*0.35*(1.0 - paved));
    s.roughness = mix(s.roughness, 0.05 + 0.10*rain*far + 0.05*rain + 0.06*gale*far, pool);
    s.specular = mix(s.specular, 1.0, max(film*mix(0.4, 1.0, paved), pool)); s.ao = mix(s.ao, 1.0, pool);
    gStretch = max(film*mix(0.35, 1.0, paved), pool);
  }

  /* ---- normal: crown (softened at the crest), long grade, relief that fades before it can shimmer */
  float crown = -0.02*clamp(u/0.35, -1.0, 1.0)*step(au, 4.3) - 0.045*side*step(4.3, au);
  bump *= 1.0 - smoothstep(18.0, 70.0, dist);
  s.normal = normalize(vec3(-crown + bump.x, 1.0, -vRoad.y + bump.y));
  float occ = vehicleOcclusion(P); s.ao *= occ;
  vec3 beads = paint*paved*paintCol*(1.0 - 0.8*gStretch);`;

const AFTER = /* glsl */`
  if (gStretch > 0.02 && uHeadlight > 0.001) {   /* our own beams skip off a wet road instead of lighting it */
    float n0 = max(dot(s.normal, gLamp0), 0.0), n1 = max(dot(s.normal, gLamp1), 0.0);
    col -= s.albedo/PI*(gBeam0*(n0*pow5(1.0 - n0)) + gBeam1*(n1*pow5(1.0 - n1)))*gStretch*0.96;
  }
  col += retro(vec3(0., 1., 0.), beads, 0.75);
  col += vehicleLamps(s, P, V);
  if (gStretch > 0.02) {
    vec3 Rv = reflect(-V, s.normal); Rv.y = max(Rv.y, 0.001); vec4 m = vehicleMirror(P, Rv);
    if (m.a > 0.0) { vec3 eb = envBRDF(vec3(0.04), s.roughness, max(dot(s.normal, V), 1e-3)); vec3 body = m.rgb*ambient(vec3(Rv.x, 0.0, Rv.z))*0.8; col += m.a*gStretch*(1.0 - 0.6*stormRain(P.xz))*eb*(body - ambientSpecular(P, Rv, s.roughness)); }
  }`;

export function createHighway(ctx, tex, traffic) {
  const material = createWorldMaterial({
    name: 'highway', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, ambient: ROAD_AMBIENT,
    uniforms: { ...tex.uniforms, ...traffic.uniforms },
    vertexPars: 'varying vec2 vRoad; flat varying vec2 vMeans; uniform sampler2D tAsphalt, tGravel;',
    vertexWorld: /* glsl */`
      float z = wp.z, u = position.x, d = abs(z - uCamPos.z);
      wp.x = roadX(z) + u;
      wp.y = groundHeight(wp.xz) + 0.02 + 2.2e-4*max(d - 40.0, 0.0);
      wn = vec3(0., 1., 0.); vRoad = vec2(u, (roadY(z + 3.0) - roadY(z - 3.0))/6.0);
      vMeans = vec2(textureLod(tAsphalt, vec2(0.5), 11.0).b, textureLod(tGravel, vec2(0.5), 11.0).b);`,
    fragmentPars: /* glsl */`varying vec2 vRoad; flat varying vec2 vMeans; uniform sampler2D tAsphalt, tGravel, tRoadLog; uniform highp sampler2DArray tStrip;
float pow5(float x){ float y = x*x; return y*y*x; }` + ROAD_LIB,
    surface: SURFACE, afterLight: AFTER,
  });
  const mesh = new THREE.Mesh(ribbonGeometry(), material);
  mesh.name = 'highway'; mesh.frustumCulled = false; mesh.renderOrder = -5;
  ctx.scene.add(mesh);
  return { mesh, update() { mesh.position.set(0, 0, Math.round(ctx.car.z / BLOCK) * BLOCK - ctx.origin.z); } };
}
