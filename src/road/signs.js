// Road signs, delineators and their posts. What stands where is a pure function of the mile index, so the same
// signs are always in the same places; the few hundred instances near the truck are re-listed once per mile.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { MILE, PERIOD, ROAD, groundHeight, hash, roadSlope, roadX, roadY, roadYaw } from '../core/world.js';
import { createSignArt, MARKER, PLATE, TOWNS } from './signart.js';
import { ROAD_LIB } from './shared.glsl.js';
import { LOG_N } from './textures.js';

const MAX = 384, REACH = 2;                    // instance capacity; miles listed on each side of the truck
const FIRST_MILEPOST = 218;                    // milepost at world z = 0; numbers fall going west
const mod = (n, m) => ((n % m) + m) % m;

// ------------------------------------------------------------------------------------------- where things stand
/** Curve, hill and no-passing positions repeat with the terrain: find them once. */
function surveyRoad(zones) {
  const step = PERIOD / LOG_N, curves = [], hills = [], pennants = []; const k = i => (roadSlope((i + 4) * step) - roadSlope((i - 4) * step)) / (8 * step);
  let best = null;
  for (let i = 0; i <= LOG_N; i++) { const c = k(i); if (Math.abs(c) > 2.7e-4 && i < LOG_N) { if (!best || Math.sign(best.c) !== Math.sign(c)) { if (best) curves.push(best); best = { c, a: i * step, b: i * step }; } best.b = i * step; if (Math.abs(c) > Math.abs(best.c)) best.c = c; } else if (best) { curves.push(best); best = null; } }
  const grade = z => (roadY(z + 30) - roadY(z - 30)) / 60; let last = -1e9;
  for (let z = 0; z < PERIOD; z += 40) for (const dir of [-1, 1]) if (grade(z) * dir < -0.0315 && z - last > 3000) { hills.push({ z, dir }); last = z; }
  zones.forEach((zone, w) => { const dir = w ? 1 : -1; for (let i = 0; i < LOG_N; i++) if (zone[i] && !zone[mod(i - dir, LOG_N)]) pennants.push({ z: i * step, dir }); });
  return { curves, hills, pennants };
}
const TOWN_LINE = [['HOLLIS', 47], ['CEDAR FORK', 88], ['DUNMORE', 131], ['TARRANT', 176]];   // miles west of world zero, repeating every 200
const townsFrom = (z, dir) => TOWN_LINE.map(([name, m]) => [name, mod(dir < 0 ? m + z / MILE : -m - z / MILE, 200)]).map(([a, m]) => [a, Math.round(m)]).filter(t => t[1] > 6).sort((a, b) => a[1] - b[1]).slice(0, 2);
const roadName = n => (hash(n, 5) < 0.72 ? `${mod(410 + n, 900)} RD` : ['OLD MILL RD', 'SHELL CREEK RD', 'CO RD ' + mod(27 - n, 90), 'CORDER RD', 'WINDY HILL RD'][Math.floor(hash(n, 6) * 5)]);

/** Everything in the mile east of… i.e. world z in [k·MILE, (k+1)·MILE). dir −1: read by westbound drivers. */
function listMile(k, road, art, add) {
  const base = k * MILE, h = i => hash(k, i, 41), taken = [];
  const offer = (item) => { if (taken.some(t => t.dir === item.dir && Math.abs(t.z - item.z) < 70)) return; if (Math.abs(item.z - Math.round(item.z / MILE) * MILE) < 30) return; taken.push(item); add(item); };
  // --- the crossroad at this mile line: stop signs, name plates, four delineators
  const cz = base, cx = roadX(cz), name = roadName(k), plate = art.plate(k, name), hwy = art.plate(1000 + 7, 'HWY 92');
  for (const sx of [1, -1]) {
    const x = cx + sx * 9.4, z = cz - sx * 5.6, ground = groundHeight(x, z), eye = roadY(cz) - ground;
    add({ x, z, yaw: sx * Math.PI / 2, dir: 0, post: 0, boards: [{ ...art.art.stop, y: eye + 1.85 }, { ...plate, y: eye + 2.42, both: 1, turnY: Math.PI / 2 }, { ...hwy, y: eye + 2.66, both: 1 }] });
  }
  for (const sx of [1, -1]) for (const sz of [1, -1]) add({ x: roadX(cz + sz * 10.5) + sx * 6.15, z: cz + sz * 10.5, yaw: roadYaw(cz), dir: 0, post: 2, boards: [] });
  // --- mile marker, both faces of the road
  const mz = base + 402, mile = mod(FIRST_MILEPOST + k, 460) + 1; for (const dir of [-1, 1]) offer({ z: mz, dir, u: 6.35, post: 0, low: 1, boards: [{ ...art.marker(k, mile), low: 1 }] });
  // --- facts of the road
  const local = mod(base, PERIOD), inMile = z => mod(z - local, PERIOD);
  for (const c of road.curves) for (const dir of [-1, 1]) { const start = dir < 0 ? c.b + 170 : c.a - 170, d = inMile(start); if (d < MILE) offer({ z: base + d, dir, boards: [{ ...art.art[(c.c > 0) === (dir < 0) ? 'curveR' : 'curveL'] }] }); }
  for (const p of road.hills) { const d = inMile(p.z - p.dir * 160); if (d < MILE) offer({ z: base + d, dir: p.dir, boards: [{ ...art.art.hill }] }); }
  for (const p of road.pennants) { const d = inMile(p.z); if (d < MILE) offer({ z: base + d, dir: p.dir, u: -7.4, post: 1, boards: [{ ...art.art.noPass }] }); }
  for (const c of road.curves) for (let z = Math.ceil(c.a / 64) * 64; z < c.b; z += 64) { const d = inMile(z); if (d < MILE) { const wz = base + d, sx = c.c > 0 ? -1 : 1; if (Math.abs(wz - Math.round(wz / MILE) * MILE) > 20) add({ x: roadX(wz) + sx * 6.2, z: wz, yaw: roadYaw(wz), dir: 0, post: 2, boards: [] }); } }
  // --- the rest is a sparse, fixed rotation; west and east bound are out of step
  const put = (dir, p, u, ...names) => { const z = dir < 0 ? base + MILE - p : base + p; offer({ z, dir, u, post: names[0] === 'adopt' ? 1 : 0, boards: names.map(n => ({ ...art.art[n] })) }); };
  const towns = dir => { const z = dir < 0 ? base + MILE - 930 : base + 930, lines = townsFrom(z, dir); offer({ z, dir, u: 7.9, post: 1, boards: [{ ...art.towns(dir < 0 ? 0 : 1, lines) }] }); };
  for (const dir of [-1, 1]) {
    const m = mod(dir < 0 ? -k : k + 5, 13), j = h(dir + 2) * 120;
    if (m === 0) put(dir, 1455, 7.1, 'crossroad'); if (m === 1) { put(dir, 150, 7.1, dir < 0 ? 'west' : 'east', 'route'); put(dir, 345, 7.1, 'speed'); towns(dir); }
    if (m === 2) put(dir, 640 + j, 7.1, 'winds'); if (m === 4) put(dir, 560 + j, 7.1, 'cattle'); if (m === 6) { put(dir, 190, 7.1, 'speed'); put(dir, 1040 + j, 7.1, 'water'); }
    if (m === 8) put(dir, 700 + j, 7.6, 'adopt'); if (m === 9) put(dir, 170, 7.1, dir < 0 ? 'west' : 'east', 'route'); if (m === 10) towns(dir); if (m === 11) put(dir, 260 + j, 7.1, 'speed');
  }
}

// ------------------------------------------------------------------------------------------- shaders
// Boards and posts share one motion: the post bends downwind and the board twists on it.
const VERT = /* glsl */`
attribute vec4 iBase, iSize, iRect, iInfo, iMore;   /* base xyz + yaw; w h centre-height roll; atlas rect; shape seed fall stiff; dyn both turnY sideways */
varying vec2 vSize; varying vec4 vInfo; varying vec2 vArt; varying vec3 vTan;
vec2 turn(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
void stand(inout vec3 p, inout vec3 n){
  vec2 w = stormWind(iBase.xz + modelMatrix[3].xz); float f = min(dot(w, w)/600.0, 1.4), t = uTime, sd = iInfo.y*40.0;
  float gust = 0.55 + 0.45*sin(t*1.1 + sd)*sin(t*0.37 + sd*0.7), flutter = sin(t*23.0 + sd) + 0.6*sin(t*31.0 + sd*1.7);
  float loose = 1.0 - iInfo.w, tw = loose*f*(0.10*gust*sin(t*7.3 + sd) + 0.035*flutter);
  p.xz = turn(p.xz, -tw); n.xz = turn(n.xz, -tw);
  p.xz = turn(p.xz, -iBase.w); n.xz = turn(n.xz, -iBase.w);
  float bend = f*(0.020*gust + 0.006*flutter)*loose + 0.003*f, h = max(p.y, 0.0); p.xz += normalize(w + 1e-4)*bend*h*h;
  p.xz += (vec2(fract(sd*3.1), fract(sd*5.3)) - 0.5)*0.05*h;                             /* never quite plumb */
  if (iInfo.z > 0.0) { p.yz = turn(p.yz, -1.42*iInfo.z); n.yz = turn(n.yz, -1.42*iInfo.z); p.y += 0.06*iInfo.z; } /* run over */
}`;
const FRAG = /* glsl */`
varying vec2 vSize; varying vec4 vInfo; varying vec2 vArt; varying vec3 vTan;           /* vInfo: shape seed dyn both */
uniform sampler2D tSigns, tSignsDyn;
float shapeEdge(vec2 q, vec2 size, float shape){                                         /* signed distance to the blank, metres */
  if (shape > 1.5) { vec2 p = q + vec2(0.5*size.x, 0.0); return max(-p.x, dot(vec2(p.x, abs(p.y)) - vec2(size.x, 0.0), normalize(vec2(0.5*size.y, size.x)))); }
  if (shape > 0.5) { vec2 a = abs(q); return max(max(a.x, a.y), (a.x + a.y)*0.70711) - 0.5*size.x; }
  vec2 a = abs(q) - 0.5*size + 0.04; return length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - 0.04;
}`;

export function createSigns(ctx, tex, traffic) {
  const art = createSignArt(ctx), survey = surveyRoad(tex.zones);
  const names = ['iBase', 'iSize', 'iRect', 'iInfo', 'iMore'];
  const instanced = src => { const g = new THREE.InstancedBufferGeometry(); g.index = src.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, src.attributes[k]); for (const n of names) { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); } g.instanceCount = 0; return g; };
  const boardGeo = instanced(new THREE.PlaneGeometry(1, 1)), box = new THREE.BoxGeometry(1, 1, 1, 1, 4, 1); box.translate(0, 0.5, 0); const postGeo = instanced(box);

  const uniforms = { ...traffic.uniforms, tSigns: { value: art.staticTex }, tSignsDyn: { value: art.dynTex } };
  const boardMat = createWorldMaterial({
    name: 'sign-board', side: THREE.DoubleSide, uniforms, vertexPars: VERT, alphaToCoverage: ctx.quality.msaa > 0,
    vertexLocal: /* glsl */`
      vec2 q = position.xy*iSize.xy; vSize = iSize.xy; vInfo = vec4(iInfo.xy, iMore.xy); vArt = iRect.xy + uv*iRect.zw;
      pos = vec3(turn(q, iSize.w), 0.0); pos.y += iSize.z; pos.z = iMore.y > 0.5 ? 0.0 : 0.034; nrm = vec3(0., 0., 1.);
      pos.xz = turn(pos.xz, -iMore.z); nrm.xz = turn(nrm.xz, -iMore.z);
      stand(pos, nrm); pos += iBase.xyz; vTan = vec3(1., 0., 0.);`,
    fragmentPars: FRAG + ROAD_LIB,
    depthAlpha: 'alpha = shapeEdge((vUv - 0.5)*vSize, vSize, vInfo.x) < 0.0 ? 1.0 : 0.0;',
    surface: /* glsl */`
      vec2 q = (vUv - 0.5)*vSize; float edge = shapeEdge(q, vSize, vInfo.x), e = max(fwidth(edge), 1e-4);
      alpha = clamp(0.5 - edge/e, 0.0, 1.0); if (alpha < ${ctx.quality.msaa > 0 ? '0.02' : '0.5'}) discard;
      bool face = gl_FrontFacing || vInfo.w > 0.5;
      vec2 a = gl_FrontFacing ? vArt : vArt; vec2 dx = dFdx(vArt), dy = dFdy(vArt);
      if (!gl_FrontFacing && vInfo.w > 0.5) { a.x = vSwap - a.x; dx.x = -dx.x; dy.x = -dy.x; }
      vec3 ink = vInfo.z > 0.5 ? textureGrad(tSignsDyn, a, dx, dy).rgb : textureGrad(tSigns, a, dx, dy).rgb;
      float n = texture2D(tNoise, vUv*vSize*vec2(0.9, 0.35) + vInfo.y*7.0).r, fine = texture2D(tNoise, vUv*vSize*1.7 + vInfo.y).g;
      if (face) {
        s.albedo = ink*mix(1.0, 0.80 + 0.30*n, 0.7)*vec3(1.0, 0.985, 0.95); s.albedo = mix(s.albedo, vec3(0.24, 0.20, 0.14), 0.30*smoothstep(0.56, 0.80, n)); s.roughness = 0.42; s.specular = 0.9;
      } else { s.albedo = vec3(0.40, 0.405, 0.41)*(0.75 + 0.45*n); s.metalness = 0.25; s.roughness = 0.52 + 0.2*fine; }
      /* bolts, and on the odd sign what bored people with rifles do */
      float bolt = min(length(vec2(q.x, abs(q.y) - 0.36*vSize.y)), 9.0); if (vInfo.x < 0.5 && vSize.y > 0.5 && bolt < 0.009) { s.albedo = vec3(0.35); s.metalness = 0.6; ink *= 0.0; }
      if (vInfo.y > 0.72) for (int i = 0; i < 3; i++) { vec2 c = (hash22(vec2(vInfo.y*913.0, float(i)*7.0)) - 0.5)*vSize*0.7; float r = length(q - c); if (r < 0.026) { s.albedo = mix(s.albedo, vec3(0.30, 0.17, 0.10), smoothstep(0.026, 0.014, r)*0.8); ink *= smoothstep(0.012, 0.024, r); } if (r < 0.0055) s.albedo = vec3(0.01); }
      float wet = stormWet(P.xz); if (wet > 0.0) { s.roughness = mix(s.roughness, 0.16, wet); s.albedo *= 1.0 - 0.12*wet; }`,
    // microprismatic sheeting: about 100× the brightness of white paint when seen from beside the lamp
    afterLight: 'if (face) col += retro(s.normal, ink, 95.0); col += vehicleLamps(s, P, V)*0.6;',
  });
  boardMat.vertexShader = boardMat.vertexShader.replace('varying vec3 vTan;', 'varying vec3 vTan; varying float vSwap;').replace('vTan = vec3(1., 0., 0.);', 'vTan = vec3(1., 0., 0.); vSwap = 2.0*iRect.x + iRect.z;');
  boardMat.fragmentShader = boardMat.fragmentShader.replace('varying vec3 vTan;', 'varying vec3 vTan; varying float vSwap;');

  const postMat = createWorldMaterial({
    name: 'sign-post', uniforms, vertexPars: VERT,
    vertexLocal: /* glsl */`
      vSize = iSize.xy; vInfo = vec4(iInfo.xy, iMore.xy); vArt = vec2(position.y*iSize.y, position.x*iSize.x); vTan = normal;
      pos = position*vec3(iSize.x, iSize.y + 0.3, iSize.z); pos.y -= 0.3; pos.x += iMore.w;
      stand(pos, nrm); pos += iBase.xyz;`,
    fragmentPars: FRAG + ROAD_LIB,
    surface: /* glsl */`
      float kind = vInfo.x, y = vArt.x, n = texture2D(tNoise, vec2(y*0.7, vInfo.y*9.0 + vTan.x*0.3)).r, amber = 0.0; vec3 glass = vec3(0.0);
      if (kind > 1.5) { s.albedo = vec3(0.33, 0.33, 0.32)*(0.7 + 0.5*n); s.metalness = 0.12; s.roughness = 0.62; float d = length(vec2(vArt.y, y - vSize.y + 0.07)); if (abs(vTan.z) > 0.5 && d < 0.040) { glass = vec3(0.85, 0.86, 0.82); s.albedo = glass*0.55; s.metalness = 0.0; s.roughness = 0.2; } }
      else if (kind > 0.5) { float g = texture2D(tNoise, vec2(y*0.25 + vInfo.y, vArt.y*4.0 + vTan.x*0.4)).r; s.albedo = mix(vec3(0.20, 0.165, 0.125), vec3(0.30, 0.275, 0.24), g)*(0.7 + 0.5*n); s.roughness = 0.9; }
      else { s.albedo = vec3(0.34, 0.34, 0.335)*(0.72 + 0.5*n); s.metalness = 0.15; s.roughness = 0.6; float hole = length(vec2(fract(y/0.0254) - 0.5, vArt.y/0.0254)); s.albedo *= mix(0.72, smoothstep(0.17, 0.24, hole), 1.0 - smoothstep(0.1, 0.5, fwidth(y)/0.0254)); }
      s.ao = 0.55 + 0.45*smoothstep(0.0, 0.5, y); s.albedo *= mix(vec3(0.8, 0.72, 0.6), vec3(1.0), smoothstep(0.0, 0.35, y)); s.roughness = mix(s.roughness, 0.3, stormWet(P.xz));`,
    afterLight: 'col += retro(s.normal, glass, 160.0);',
  });
  const boards = new THREE.Mesh(boardGeo, boardMat), posts = new THREE.Mesh(postGeo, postMat);
  for (const m of [boards, posts]) { m.frustumCulled = false; ctx.scene.add(m); ctx.shadows.add(m, { near: true, far: false }); } boards.name = 'sign-boards'; posts.name = 'sign-posts';

  let centre = null, anchor = 0, items = [], down = new Set(), nb = 0, np = 0;
  const set = (geo, i, ...v) => names.forEach((n, k) => geo.attributes[n].array.set(v[k], i * 4));
  function build(k0) {
    const jump = centre === null || Math.abs(k0 - centre) > 1; centre = k0; anchor = k0 * MILE; items = []; nb = np = 0;
    const add = o => {
      if (o.x === undefined) { o.yaw = roadYaw(o.z) + (o.dir > 0 ? Math.PI : 0) + 0.05 * o.dir * -1; o.x = roadX(o.z) - o.dir * (o.u ?? 7.1); }
      const g = groundHeight(o.x, o.z), id = `sign:${Math.round(o.x * 10)}:${Math.round(o.z)}`, seed = hash(Math.round(o.x * 10), Math.round(o.z), 7), fall = down.has(id) ? 1 : 0;
      const base = [o.x, g, o.z - anchor, o.yaw]; let top = 1.05; const lift = roadY(o.z) - g;
      if (o.dir !== 0) { // stack boards upward from the regulation clearance
        let y = lift + (o.low ? 0.95 : 1.52); for (let i = o.boards.length - 1; i >= 0; i--) { const b = o.boards[i], hh = b.turn ? b.h * Math.SQRT2 : b.h; b.y = y + hh / 2; y += hh + 0.02; } }
      const stiff = o.post === 1 ? 1 : 0;
      for (const b of o.boards) { if (!b.both) top = Math.max(top, b.y + (b.turn ? b.h * 0.6 : b.h / 2) + (b.shape === 1 ? 0.05 : -0.02)); if (nb < MAX) set(boardGeo, nb++, base, [b.w, b.h, b.y, b.turn ? Math.PI / 4 : 0], b.rect, [b.shape, seed, fall, stiff], [b.dyn, b.both || 0, b.turnY || 0, 0]); }
      const kind = o.post || 0, wide = kind === 1 && o.boards[0].w > 0.8 ? [-0.32, 0.32].map(f => f * o.boards[0].w) : [0], w = kind === 2 ? 0.07 : kind === 1 ? 0.089 : 0.045;
      if (o.boards[0]?.shape === 2) { wide.length = 0; wide.push(-0.42, 0.05); }
      for (const f of wide) if (np < MAX) { set(postGeo, np++, base, [w, top, kind === 2 ? 0.02 : w, 0], [0, 0, 0, 0], [kind, seed, fall, stiff], [0, 0, 0, f]); }
      items.push({ x: o.x, z: o.z, r: 0.12, type: 'soft', id, hit: !!fall });
    };
    for (let k = k0 - REACH; k <= k0 + REACH; k++) listMile(k, survey, art, add);
    boardGeo.instanceCount = nb; postGeo.instanceCount = np;
    for (const g of [boardGeo, postGeo]) for (const n of names) g.attributes[n].needsUpdate = true;
    if (jump) art.flush(1e3);                                                                       // otherwise the new signs are miles away and can wait their turn
  }
  ctx.bus.on('start', () => { down.clear(); centre = null; });                                    // the highway department has been by
  return {
    boards, posts, art, survey, get items() { return items; },
    update() {
      const k = Math.floor(ctx.car.z / MILE); let rebuild = k !== centre;
      for (const p of items) if (p.hit && !down.has(p.id)) { down.add(p.id); rebuild = true; }        // someone just drove over it
      if (rebuild) build(k); else art.flush();
      boards.position.set(-ctx.origin.x, 0, anchor - ctx.origin.z); posts.position.copy(boards.position);
    },
  };
}
