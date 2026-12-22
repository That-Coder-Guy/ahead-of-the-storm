// Flowering plants scattered through the grass: mostly yellow sweet clover, which lines Nebraska roads in June, with a
// little white yarrow and purple bergamot. Same tile scheme as the grass: one static mesh holds a tile of plants,
// placement is thinned in the vertex shader by the `bloom` field of the land.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { LIGHTING_GLSL } from '../core/glsl.js';
import { hash } from '../core/world.js';
import { TileLayer } from './tiles.js';
import { G, landGLSL, CANOPY_GLSL, cloverAt, CLOVER_MIN } from './land.js';
import { VERTEX_SHADOWS, TRUCK_GAP } from './shared.js';

const SIZE = 12, PER_TILE = 90, FADE = [-2, -1, 40, 66];
const STEM = 0, LEAF = 1, FLOWER = 2;

/* position: offset from the plant's foot for a plant 1 m tall; normal: xyz of the part's facing;
   uv: (part, 0..1 random); aPlant: root x,z in the tile, rank, random; aMid: centre of the small quad (it grows around it with distance) */
const PARS = /* glsl */`
#define shadowSeed (position.xz*917.0 + 13.0)
${VERTEX_SHADOWS}
${LIGHTING_GLSL}
${landGLSL(true)}
${CANOPY_GLSL}
${TRUCK_GAP}
attribute vec4 aTile, aPlant; attribute vec3 aMid; uniform vec4 uFade; uniform float uDetail; centroid varying vec3 vCol;
`;
const WORLD = /* glsl */`
  vCol = vec3(0.0); wn = vec3(0.0, 1.0, 0.0); wp = vec4(0.0, 0.0, 0.0, 1.0);
  float turn = aTile.z*0.7854; vec2 rt = aPlant.xy; if (mod(aTile.z, 2.0) >= 1.0) rt = rt.yx; if (aTile.z >= 4.0) rt.x = 1.0 - rt.x;
  vec2 p = aTile.xy + rt*${SIZE.toFixed(1)}; float dist = distance(p, uCamPos.xz), rnd = fract(aPlant.w + aTile.w*3.7), r2 = fract(rnd*13.7);
  Land l = landAt(p); float gap = truckGap(p);
  float want = l.bloom*l.cover*(1.0 - smoothstep(uFade.z, uFade.w, dist))*step(0.12, gap)*uDetail;
  float grow = smoothstep(aPlant.z, aPlant.z + 0.12, want*1.12);
  if (grow <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float kind = rnd < 0.80 ? 0.0 : rnd < 0.93 ? 1.0 : 2.0;      /* sweet clover, yarrow, bergamot */
  float tall = (kind < 0.5 ? mix(0.75, 1.25, r2) : mix(0.45, 0.65, r2))*max(l.h/0.6, 0.6)*mix(0.3, 1.0, grow);
  float cs = cos(turn + rnd*40.0), sn = sin(turn + rnd*40.0); mat2 R = mat2(cs, sn, -sn, cs);
  vec3 mid = aMid*tall; float d3 = max(dist, 1.0);
  vec3 off = (position - aMid)*(uv.x < 0.5 ? 1.0 : tall); float sz = length(position - aMid)*tall; float need = uPx*0.6*d3;
  off *= clamp(need/max(sz, 1e-4), 1.0, uv.x < 0.5 ? 3.0 : 2.2);
  if (uv.x > 1.5) off *= kind < 0.5 ? vec3(1.0) : kind < 1.5 ? vec3(2.6, 0.25, 2.6) : vec3(1.7, 0.5, 1.7);
  vec3 v = mid + off; v.xz = R*v.xz; vec3 N = position*0.0 + normal; N.xz = R*N.xz; if (uv.x > 0.5) v.xz *= mix(1.0, 0.8, l.fresh);
  vec4 w = grassWind(p); float hh = sat(v.y/max(tall, 0.05));
  float sway = sin(uTime*(3.0 + 2.0*r2) + rnd*30.0 + v.y*2.0)*0.014*w.w;
  vec2 lean = w.xy*0.8*(1.0 + sway) + vec2(-w.y, w.x)*sway*0.6; float ang = length(lean)*hh; vec2 ld = lean/max(length(lean), 1e-3);
  float y0 = v.y; v.xz += ld*sin(ang)*y0*0.75; v.y = y0*mix(1.0, cos(ang), 0.85);
  wp.xyz = vec3(p.x, groundHeight(p), p.y) + v;
  vec3 P = wp.xyz, Vv = normalize(uCamPos - P); if (dot(N, Vv) < 0.0) N = -N;
  vec3 stem = l.green*0.9, leaf = l.green*mix(0.85, 1.25, uv.y);
  vec3 fl = kind < 0.5 ? mix(vec3(0.72, 0.56, 0.05), vec3(0.52, 0.46, 0.08), uv.y) : kind < 1.5 ? vec3(0.62, 0.60, 0.52) : vec3(0.36, 0.19, 0.42);
  vec3 alb = uv.x < 0.5 ? stem : uv.x < 1.5 ? leaf : fl*mix(0.75, 1.1, uv.y);
  float wet = stormWet(p); alb *= mix(1.0, 0.72, wet);
  float over = smoothstep(0.5, 1.0, v.y/max(l.h, 0.1));
  float Ly = max(uKeyDir.y, 0.0) + 0.16, sun = exp(-0.62*(1.0 - over)/Ly)*shadowMaps(P, vec3(0.0, 1.0, 0.0))*cloudShadow(P);
  vCol = applyFog(grassShade(alb, normalize(vec3(ld.x*sin(ang), 1.0, ld.y*sin(ang))), N, 0.55, 0.8, sun, mix(0.35, 1.0, over), 0.6 + wet, P, Vv), P);
`;

function build(count) {
  const pos = [], nor = [], uv = [], plant = [], mid = [], idx = [];
  const quad = (pl, c, a, b, part, r) => { // centre c, half axes a and b
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...a), new THREE.Vector3(...b)).normalize(), k = pos.length / 3;
    for (const [s, t] of part === STEM ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[0, -1], [1.25, -0.1], [0, 1], [-1.25, -0.1]]) { // leaves and petals taper at both ends
      pos.push(c[0] + a[0] * s + b[0] * t, c[1] + a[1] * s + b[1] * t, c[2] + a[2] * s + b[2] * t); nor.push(n.x, n.y, n.z); uv.push(part, r); plant.push(...pl);
      if (part === STEM) mid.push(c[0] + b[0] * t, c[1] + b[1] * t, c[2] + b[2] * t); else mid.push(...c);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (let i = 0; i < count; i++) {
    const h = (a, b = 0) => hash(i * 31 + b, a, 505), pl = [h(1), h(2), (i + 0.5) / count, h(3)];
    const branches = 5;
    for (let b = 0; b < branches; b++) {
      const az = b * 2.4 + h(4, b), out = 0.10 + 0.15 * h(5, b), base = b === 0 ? 0 : 0.12 + 0.2 * h(6, b), top = b === 0 ? 1 : 0.66 + 0.28 * h(7, b), dx = Math.cos(az), dz = Math.sin(az);
      const at = t => [dx * out * t * (b ? 1 : 0.2), base + (top - base) * t, dz * out * t * (b ? 1 : 0.2)];
      const m = at(0.5), e = at(1), s = at(0);
      quad(pl, m, [-dz * 0.0018, 0, dx * 0.0018], [(e[0] - s[0]) / 2, (e[1] - s[1]) / 2, (e[2] - s[2]) / 2], STEM, 0.5);
      for (let k = 0; k < 4; k++) { // trifoliate leaves along the branch
        const t = 0.2 + 0.62 * (k + h(8, b * 9 + k)) / 4, c = at(t), a = h(9, b * 9 + k) * 6.28, s1 = 0.011 + 0.009 * h(10, b * 9 + k), up = 0.3 + 0.9 * h(11, b * 9 + k), r = 0.03;
        quad(pl, [c[0] + Math.cos(a) * r, c[1] + 0.012, c[2] + Math.sin(a) * r], [-Math.sin(a) * s1 * 0.6, 0, Math.cos(a) * s1 * 0.6], [Math.cos(a) * s1 * 1.5, s1 * up, Math.sin(a) * s1 * 1.5], LEAF, h(12, b * 9 + k));
      }
      for (let k = 0; k < 10; k++) { // slender racemes standing off the branch tips (flat heads for the other two plants)
        const t = 0.62 + 0.40 * (k + h(13, b * 17 + k)) / 10, c = at(t), a = h(14, b * 17 + k) * 6.28, l = 0.012 + 0.012 * h(15, b * 17 + k), o = 0.018 + 0.05 * h(18, b * 17 + k), up = 0.35 + 0.65 * h(16, b * 17 + k);
        const ax = [Math.cos(a) * l * (1 - up * 0.6), l * up, Math.sin(a) * l * (1 - up * 0.6)];
        quad(pl, [c[0] + Math.cos(a) * o, c[1] + o * 0.5, c[2] + Math.sin(a) * o], [-Math.sin(a) * 0.0030, 0, Math.cos(a) * 0.0030], ax, FLOWER, h(17, b * 17 + k));
      }
    }
  }
  const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  f('position', pos, 3); f('normal', nor, 3); f('uv', uv, 2); f('aPlant', plant, 4); f('aMid', mid, 3); g.setIndex(idx);
  return g;
}

export function createForbs(q, uDetail) {
  const k = Math.min(1, 0.42 + 0.58 * q), fade = [FADE[0], FADE[1], FADE[2] * k, FADE[3] * k];
  const material = createWorldMaterial({
    name: 'forbs', side: THREE.DoubleSide, unlit: true, fog: false, uniforms: { ...G, uDetail, uFade: { value: new THREE.Vector4(...fade) } },
    vertexPars: PARS, vertexWorld: WORLD, fragmentPars: 'centroid varying vec3 vCol;', surface: 's.emissive = vCol;',
  });
  // remember which tiles have clover at all; most do not
  const bare = new Map(), skip = (i, j, x, z) => {
    const key = i * 100003 + j; let v = bare.get(key); if (v !== undefined) return v;
    v = true; for (let a = -2; a <= 2 && v; a++) for (let b = -2; b <= 2; b++) if (cloverAt(x + a * SIZE / 4, z + b * SIZE / 4) > CLOVER_MIN - 0.03) { v = false; break; }
    if (bare.size > 5000) bare.clear(); bare.set(key, v); return v;
  };
  return new TileLayer({ name: 'forbs', skip, size: SIZE, fade, geometry: build(Math.round(PER_TILE * Math.min(q, 1.2) * (q < 0.5 ? 0.5 : 1))), material, order: 0 });
}
