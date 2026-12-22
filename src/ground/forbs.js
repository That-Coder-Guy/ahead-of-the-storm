// Flowering plants scattered through the grass: mostly yellow sweet clover, which lines Nebraska roads in June, with a
// little white yarrow and purple bergamot. World-snapped tiles hold a fixed set of plants each, thinned by the `bloom` field of
// the land. Most places have none, so the few plants that can grow are found here and drawn one instance each.
import * as THREE from 'three';
import { LIGHTING_GLSL } from '../core/glsl.js';
import { groundHeight, hash, roadX, crossDist, ROAD } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { G, landGLSL, CANOPY_GLSL, cloverAt, bloomAt, CLOVER_MIN } from './land.js';
import { VERTEX_SHADOWS, TRUCK_GAP, vertexLit } from './shared.js';

const SIZE = 12, PER_TILE = 90, FADE = [-2, -1, 40, 66];
const BRANCHES = 5, LEAVES = 4, RACEMES = 10, QUADS = BRANCHES * (1 + LEAVES + RACEMES), WIDE = QUADS * 3 + 1;
/* position: corner of a small quad as factors of its half axes, quad of the plant. normal.x: 0 stem, 1 leaf, 2 flower.
   tPlants, a row per plant 1 m tall: centre, random | half axis a | half axis b of every quad, then root x, z in the tile, rank, random.
   aPlant: the plant's foot (render space), 8·row + orientation, random */
const PARS = /* glsl */`
vec2 shadowSeed;
${VERTEX_SHADOWS}
${LIGHTING_GLSL}
${landGLSL(true)}
${CANOPY_GLSL}
${TRUCK_GAP}
attribute vec4 aPlant; uniform highp sampler2D tPlants; uniform vec4 uFade; uniform float uDetail;
`;
const WORLD = /* glsl */`
  int row = int(aPlant.z), quad = int(position.z)*3; float part = normal.x, turn = float(row & 7)*0.7854; row >>= 3;
  vec2 p = aPlant.xy; vec4 self = texelFetch(tPlants, ivec2(${WIDE - 1}, row), 0);
  float dist = distance(p, uCamPos.xz), rnd = fract(self.w + aPlant.w*3.7), r2 = fract(rnd*13.7);
  Land l = landAt(p); float gap = truckGap(p);
  float want = l.bloom*l.cover*(1.0 - smoothstep(uFade.z, uFade.w, dist))*step(0.12, gap)*uDetail;
  float grow = smoothstep(self.z, self.z + 0.12, want*1.12);
  if (grow <= 0.0) DROP
  float kind = rnd < 0.80 ? 0.0 : rnd < 0.93 ? 1.0 : 2.0;      /* sweet clover, yarrow, bergamot */
  float tall = (kind < 0.5 ? mix(0.75, 1.25, r2) : mix(0.45, 0.65, r2))*max(l.h/0.6, 0.6)*mix(0.3, 1.0, grow);
  float cs = cos(turn + rnd*40.0), sn = sin(turn + rnd*40.0); mat2 R = mat2(cs, sn, -sn, cs);
  /* the quad grows around its middle with distance */
  vec4 q0 = texelFetch(tPlants, ivec2(quad, row), 0); float tint = q0.w; vec3 qa = texelFetch(tPlants, ivec2(quad + 1, row), 0).xyz, qb = texelFetch(tPlants, ivec2(quad + 2, row), 0).xyz;
  vec3 arm = qa*position.x; if (part < 0.5) q0.xyz += qb*position.y; else arm += qb*position.y; shadowSeed = (q0.xyz + arm).xz*917.0 + 13.0;
  vec3 mid = q0.xyz*tall; float d3 = max(dist, 1.0);
  vec3 off = arm*(part < 0.5 ? 1.0 : tall); float sz = length(arm)*tall; float need = uPx*0.6*d3;
  off *= clamp(need/max(sz, 1e-4), 1.0, part < 0.5 ? 3.0 : 2.2);
  if (part > 1.5) off *= kind < 0.5 ? vec3(1.0) : kind < 1.5 ? vec3(2.6, 0.25, 2.6) : vec3(1.7, 0.5, 1.7);
  vec3 v = mid + off; v.xz = R*v.xz; vec3 N = normalize(cross(qa, qb)); N.xz = R*N.xz; if (part > 0.5) v.xz *= mix(1.0, 0.8, l.fresh);
  vec4 w = grassWind(p); float hh = sat(v.y/max(tall, 0.05));
  float sway = sin(uTime*(3.0 + 2.0*r2) + rnd*30.0 + v.y*2.0)*0.014*w.w;
  vec2 lean = w.xy*0.8*(1.0 + sway) + vec2(-w.y, w.x)*sway*0.6; float ang = length(lean)*hh; vec2 ld = lean/max(length(lean), 1e-3);
  float y0 = v.y; v.xz += ld*sin(ang)*y0*0.75; v.y = y0*mix(1.0, cos(ang), 0.85);
  at = vec3(p.x, groundHeight(p), p.y) + v;
  vec3 P = at, Vv = normalize(uCamPos - P); if (dot(N, Vv) < 0.0) N = -N;
  vec3 stem = l.green*0.9, leaf = l.green*mix(0.85, 1.25, tint);
  vec3 fl = kind < 0.5 ? mix(vec3(0.72, 0.56, 0.05), vec3(0.52, 0.46, 0.08), tint) : kind < 1.5 ? vec3(0.62, 0.60, 0.52) : vec3(0.36, 0.19, 0.42);
  vec3 alb = part < 0.5 ? stem : part < 1.5 ? leaf : fl*mix(0.75, 1.1, tint);
  float wet = stormWet(p); alb *= mix(1.0, 0.72, wet);
  float over = smoothstep(0.5, 1.0, v.y/max(l.h, 0.1));
  float Ly = max(uKeyDir.y, 0.0) + 0.16, sun = exp(-0.62*(1.0 - over)/Ly)*cloudShadow(P); if (sun > 0.0) sun *= shadowMaps(P, vec3(0.0, 1.0, 0.0));
  vCol = applyFog(grassShade(alb, normalize(vec3(ld.x*sin(ang), 1.0, ld.y*sin(ang))), N, 0.55, 0.8, sun, mix(0.35, 1.0, over), 0.6 + wet, flashIrradiance(P, vec3(0.0, 1.0, 0.0)), P, Vv), P);
`;

function build(count) {
  const tex = new Float32Array(WIDE * 4 * count), plants = []; let k = 0;
  const quad = (c, a, b, r) => { tex.set([...c, r, ...a, 0, ...b, 0], k); k += 12; };   // centre c, half axes a and b
  for (let i = 0; i < count; i++) {
    const h = (a, b = 0) => hash(i * 31 + b, a, 505); k = i * WIDE * 4;
    for (let b = 0; b < BRANCHES; b++) {
      const az = b * 2.4 + h(4, b), out = 0.10 + 0.15 * h(5, b), base = b === 0 ? 0 : 0.12 + 0.2 * h(6, b), top = b === 0 ? 1 : 0.66 + 0.28 * h(7, b), dx = Math.cos(az), dz = Math.sin(az);
      const at = t => [dx * out * t * (b ? 1 : 0.2), base + (top - base) * t, dz * out * t * (b ? 1 : 0.2)];
      const m = at(0.5), e = at(1), s = at(0);
      quad(m, [-dz * 0.0018, 0, dx * 0.0018], [(e[0] - s[0]) / 2, (e[1] - s[1]) / 2, (e[2] - s[2]) / 2], 0.5);
      for (let k = 0; k < LEAVES; k++) { // trifoliate leaves along the branch
        const t = 0.2 + 0.62 * (k + h(8, b * 9 + k)) / 4, c = at(t), a = h(9, b * 9 + k) * 6.28, s1 = 0.011 + 0.009 * h(10, b * 9 + k), up = 0.3 + 0.9 * h(11, b * 9 + k), r = 0.03;
        quad([c[0] + Math.cos(a) * r, c[1] + 0.012, c[2] + Math.sin(a) * r], [-Math.sin(a) * s1 * 0.6, 0, Math.cos(a) * s1 * 0.6], [Math.cos(a) * s1 * 1.5, s1 * up, Math.sin(a) * s1 * 1.5], h(12, b * 9 + k));
      }
      for (let k = 0; k < RACEMES; k++) { // slender racemes standing off the branch tips (flat heads for the other two plants)
        const t = 0.62 + 0.40 * (k + h(13, b * 17 + k)) / 10, c = at(t), a = h(14, b * 17 + k) * 6.28, l = 0.012 + 0.012 * h(15, b * 17 + k), o = 0.018 + 0.05 * h(18, b * 17 + k), up = 0.35 + 0.65 * h(16, b * 17 + k);
        quad([c[0] + Math.cos(a) * o, c[1] + o * 0.5, c[2] + Math.sin(a) * o], [-Math.sin(a) * 0.0030, 0, Math.cos(a) * 0.0030], [Math.cos(a) * l * (1 - up * 0.6), l * up, Math.sin(a) * l * (1 - up * 0.6)], h(17, b * 17 + k));
      }
    }
    const p = { x: h(1), z: h(2), rank: (i + 0.5) / count }; plants.push(p); tex.set([p.x, p.z, p.rank, h(3)], k);
  }
  const pos = [], part = [], idx = [];
  for (let q = 0; q < QUADS; q++) {
    const n = q % (1 + LEAVES + RACEMES), kind = n === 0 ? 0 : n <= LEAVES ? 1 : 2; idx.push(...[0, 1, 2, 0, 2, 3].map(i => q * 4 + i));
    for (const [s, t] of kind ? [[0, -1], [1.25, -0.1], [0, 1], [-1.25, -0.1]] : [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(s, t, q); part.push(kind, 0, 0); } // leaves and petals taper at both ends
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(part, 3)); g.setIndex(idx);
  const texture = new THREE.DataTexture(tex, WIDE, count, THREE.RGBAFormat, THREE.FloatType); texture.needsUpdate = true; return { geometry: g, texture, plants };
}

export function createForbs(q, uDetail) {
  const k = Math.min(1, 0.42 + 0.58 * q), fade = [FADE[0], FADE[1], FADE[2] * k, FADE[3] * k], { geometry, texture, plants } = build(Math.round(PER_TILE * Math.min(q, 1.2) * (q < 0.5 ? 0.5 : 1)));
  const material = vertexLit({ name: 'forbs', uniforms: { ...G, uDetail, tPlants: { value: texture }, uFade: { value: new THREE.Vector4(...fade) } }, pars: PARS, vertex: WORLD });
  const R = fade[3], max = 4096, attr = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute('aPlant', attr);
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.layers.set(LAYER.NO_MIRROR); mesh.renderOrder = 0; geometry.instanceCount = 0;
  /** What can grow in a tile, remembered: x, z in the tile, 8·row + orientation, 1 − rank/bloom at best. Most tiles have no clover at all */
  const known = new Map(), growing = (i, j) => {
    const key = i * 100003 + j; let list = known.get(key); if (list) return list;
    list = []; let any = false; const x0 = i * SIZE, z0 = j * SIZE, turn = Math.floor(hash(i, j, 77) * 8);
    for (let a = 0; a <= 4 && !any; a++) for (let b = 0; b <= 4; b++) if (cloverAt(x0 + a * SIZE / 4, z0 + b * SIZE / 4) > CLOVER_MIN - 0.03) { any = true; break; }
    if (any) plants.forEach((p, row) => {
      let x = p.x, z = p.z; if (turn & 1) [x, z] = [z, x]; if (turn >= 4) x = 1 - x; x *= SIZE; z *= SIZE;
      const roadside = Math.abs(x0 + x - roadX(z0 + z)) < ROAD.fenceLine + 2.1 || crossDist(z0 + z) < 14.1 || !(Math.abs(x0 + x) < 790), best = bloomAt(x0 + x, z0 + z) * (roadside ? 1 : 0.22) * 1.12;
      if (best > p.rank) list.push(x, z, row * 8 + turn, 1 - p.rank / best);
    });
    if (known.size > 5000) known.clear(); known.set(key, list); return list;
  };
  return {
    name: 'forbs', mesh, addTo(group) { group.add(mesh); return this; },
    select(origin, cx, cz, frustum, detail = 1) {
      const a = attr.array, y = groundHeight(cx, cz) + 0.5, P = frustum.planes; let n = 0;
      for (let j = Math.floor((cz - R) / SIZE); j <= Math.floor((cz + R) / SIZE); j++) for (let i = Math.floor((cx - R) / SIZE); i <= Math.floor((cx + R) / SIZE); i++) {
        const l = growing(i, j), tx = i * SIZE - origin.x, tz = j * SIZE - origin.z, seed = l.length && hash(i, j, 78);
        for (let k = 0; k < l.length && n < max; k += 4) {
          const x = tx + l[k], z = tz + l[k + 1], d = Math.hypot(x + origin.x - cx, z + origin.z - cz); if (d >= R || 1 - (1 - l[k + 3]) / detail <= THREE.MathUtils.smoothstep(d, fade[2], R)) continue;
          const v = 1.6 + 0.02 * d; let out = false; for (let s = 0; s < 4 && !out; s++) out = P[s].normal.x * x + P[s].normal.y * y + P[s].normal.z * z + P[s].constant < -v; if (out) continue;
          const b = n++ * 4; a[b] = x; a[b + 1] = z; a[b + 2] = l[k + 2]; a[b + 3] = seed;
        }
      }
      this.count = geometry.instanceCount = n; mesh.visible = n > 0; if (n) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * 4); attr.needsUpdate = true; }
    },
  };
}
