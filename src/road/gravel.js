// Gravel section roads: one crosses the highway every mile and runs straight to the horizon on both sides.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { MILE, ROAD, groundHeight, roadX, roadY } from '../core/world.js';
import { ROAD_AMBIENT, ROAD_LIB } from './shared.glsl.js';
import { TILE } from './textures.js';

const REACH = 5200;                       // metres from the highway, further than the eye can follow it
const CROSSINGS = 5;                      // how many are drawn at once; further ones are thinner than a pixel and belong to the terrain shader

/** x: distance from the highway centreline, z: −1…1 across the road (edges widened into the apron in the shader). */
function stripGeometry() {
  const xs = [4.15, 4.7, 5.6, 6.6, 7.6, 8.6, 9.8, 11.2, 13, 15, 18, 22, 27]; let x = 27;
  while (x < REACH) { x += x < 90 ? 8 : x < 400 ? 16 : x < 1500 ? 32 : 64; xs.push(x); }
  const vs = [-1, -0.82, -0.5, 0, 0.5, 0.82, 1], pos = [], idx = [], C = vs.length;
  for (const a of xs) for (const v of vs) pos.push(a, 0, v);
  for (let r = 0; r < xs.length - 1; r++) for (let c = 0; c < C - 1; c++) { const i = r * C + c; idx.push(i, i + 1, i + C, i + 1, i + C + 1, i + C); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx); return g;
}

const SURFACE = /* glsl */`
  float au = vTrack.x, v = vTrack.y, av = abs(v), hw = vTrack.z, dist = length(P - uCamPos), near = 1.0 - smoothstep(6.0, 28.0, dist);
  /* seen edge-on a mile off, the strip is thinner than a pixel and would break into dashes: the terrain shader draws it from there on, filtered */
  { float mpp = max(fwidth(v), 1e-4); if (dist > 60.0 && smoothstep(2.0, 4.5, mpp) > 0.02 + 0.96*ign(gl_FragCoord.xy)) discard; }
  vec2 q = vec2(P.x, P.z)/${TILE.toFixed(1)};
  vec4 g1 = texture2D(tGravel, q), g2 = texture2D(tGravel, q.yx*0.5 + 0.37);
  float mean = textureLod(tGravel, q, 11.0).b;
  float nA = texture2D(tNoise, vec2(P.x/64.0, v/9.0 + vTrack.w*0.37)).r, nB = texture2D(tNoise, vec2(P.x/8.0, v/3.0 + 0.4)).g, nC = texture2D(tNoise, P.xz/vec2(1.0, 0.5)).r;
  /* two compacted tracks, loose rock thrown to the crown and the edges */
  float wander = (texture2D(tNoise, vec2(P.x/128.0, 0.13 + vTrack.w*0.1)).r - 0.5)*0.7;
  float track = exp(-pow((abs(v - wander) - 0.82)/0.34, 2.0))*(0.72 + 0.5*nA);
  float loose = clamp(1.0 - track*1.15 + (nB - 0.5)*0.6, 0.0, 1.0);
  float tone = mix(g2.b, g1.b, 0.6)/mean;
  vec3 dust = vec3(0.315, 0.262, 0.190), rock = vec3(0.275, 0.250, 0.205)*mix(vec3(1.05, 0.98, 0.88), vec3(0.92, 0.96, 1.0), nC);
  float show = smoothstep(0.26, 0.50, g1.a + 0.12*loose);
  vec3 a = mix(dust*(0.92 + 0.12*track), rock*(0.45 + 0.55*tone), show*(0.25 + 0.75*loose));
  a *= 0.80 + 0.40*nA; a *= 1.0 + 0.10*track;
  /* some of these roads are hardly used: thatch down the middle */
  float grassy = step(0.45, vTrack.w)*smoothstep(0.55, 0.15, abs(v - wander))*smoothstep(16.0, 60.0, au)*smoothstep(0.36, 0.62, nB + 0.25*nC);
  float rim = smoothstep(hw - 1.1, hw + 0.2, av + (nB - 0.5)*1.1 + (nC - 0.5)*0.5);
  vec3 weeds = mix(vec3(0.15, 0.12, 0.055), vec3(0.055, 0.078, 0.024), smoothstep(0.40, 0.66, nA*0.5 + nC*0.5))*(0.6 + 0.8*nC);
  a = mix(a, weeds, max(rim*0.8, grassy*0.75));
  s.albedo = a; s.roughness = 0.95; s.specular = 0.55;
  vec2 bump = (g1.rg*2.0 - 1.0)*mix(0.35, 0.95, loose);
  /* washboard where everyone brakes for the highway */
  float wash = smoothstep(75.0, 22.0, au)*smoothstep(5.0, 10.0, au)*track, wx = P.x/0.64 + (nA - 0.5)*1.4 + v*0.13, wf = 1.0 - smoothstep(0.15, 0.45, fwidth(P.x)/0.64);
  bump.x += cos(wx*2.0*PI)*0.23*wash*wf; s.albedo *= 1.0 + 0.07*sin(wx*2.0*PI)*wash*wf;
  float height = -0.030*track + (nB - 0.5)*0.050 + g1.a*0.010 + (nA - 0.5)*0.05;
  bump.y += (v - wander > 0.0 ? 1.0 : -1.0)*(abs(v - wander) - 0.82)*track*-0.16;
  float wet = stormWet(P.xz);
  if (wet > 0.001) {
    float rain = stormRain(P.xz), damp = smoothstep(0.0, 0.35, wet + (nC - 0.5)*0.2*(1.0 - wet));
    float pool = smoothstep(-0.002, 0.005, -0.052 + 0.034*wet*wet + 0.010*rain - height)*smoothstep(0.4, 0.8, wet)*(1.0 - rim)*(1.0 - 0.9*smoothstep(25.0, 130.0, dist));
    vec3 w = s.albedo*0.42; w *= mix(vec3(1.0), s.albedo/max(lum(s.albedo), 1e-3), 0.5); s.albedo = mix(s.albedo, w, damp);
    s.albedo = mix(s.albedo, vec3(0.055, 0.040, 0.026), pool*0.75);
    s.roughness = mix(mix(0.95, 0.62, damp), 0.05 + 0.10*rain*smoothstep(8.0, 60.0, dist), pool); s.specular = mix(s.specular, 1.0, damp);
    bump *= 1.0 - 0.96*pool; if (dist < 30.0 && rain > 0.01) bump += rainRings(P.xz, rain)*(1.0 - smoothstep(6.0, 18.0, dist))*pool*0.24;
    gStretch = max(pool, damp*0.3);
  }
  bump *= 1.0 - smoothstep(20.0, 80.0, dist);
  s.normal = normalize(vNor + vec3(bump.x, 0.0, bump.y));
  s.ao = vehicleOcclusion(P);
  if (av > hw - 0.15 + (nB - 0.5)*1.0 + (nC - 0.5)*0.5 - 0.2*(1.0 - near)*ign(gl_FragCoord.xy)) discard;`;

function culvertGeometry() { // corrugated steel pipe along z, both ends open
  const R = 0.30, L = 7.3, A = 20, prof = [[-L, R - 0.03]]; const n = 26;
  for (let i = 0; i <= n; i++) { const t = i / n; prof.push([-L + 1.3 * t, R + 0.012 * Math.cos(i * Math.PI)]); }       // corrugations only where they can be seen
  for (let i = 0; i <= n; i++) { const t = i / n; prof.push([L - 1.3 * (1 - t), R + 0.012 * Math.cos(i * Math.PI)]); }
  prof.push([L, R - 0.03], [L - 1.6, R - 0.035], [L - 1.6, 0.001]);
  const back = [[-L + 1.6, 0.001], [-L + 1.6, R - 0.035]];
  const all = [...back, ...prof], pos = [], idx = [];
  for (const [z, r] of all) for (let a = 0; a <= A; a++) { const t = a / A * Math.PI * 2; pos.push(Math.cos(t) * r, Math.sin(t) * r, z); }
  for (let i = 0; i < all.length - 1; i++) for (let a = 0; a < A; a++) { const k = i * (A + 1) + a; idx.push(k, k + A + 1, k + 1, k + 1, k + A + 1, k + A + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function createGravelRoads(ctx, tex, traffic) {
  const material = createWorldMaterial({
    name: 'gravel-road', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3, ambient: ROAD_AMBIENT,
    uniforms: { ...tex.uniforms, ...traffic.uniforms },
    vertexPars: 'varying vec4 vTrack; attribute vec2 aSide;',      // aSide: ±1 which side of the highway, random value of the road
    vertexWorld: /* glsl */`
      float au = position.x, cz = wp.z - position.z, apron = 1.0 - smoothstep(4.1, 13.0, au);
      float hw = ROAD_CROSS + 0.35 + 3.0*apron*apron; float v = position.z*hw;
      wp.z = cz + v; wp.x = roadX(cz) + aSide.x*au;
      float d = length(wp.xz - uCamPos.xz);
      wp.y = groundHeight(wp.xz) + 0.03*(1.0 - position.z*position.z)*smoothstep(4.3, 9.0, au) + 0.012 + 3.0e-4*max(d - 40.0, 0.0);
      wn = groundNormal(wp.xz, 1.5); wn = normalize(wn + vec3(0., 0., v*0.012));
      vTrack = vec4(au, v, hw, aSide.y);`,
    fragmentPars: 'varying vec4 vTrack; uniform sampler2D tGravel;' + ROAD_LIB,
    surface: SURFACE, afterLight: 'col += vehicleLamps(s, P, V);',
  });
  const geo = stripGeometry(), sides = new THREE.InstancedBufferAttribute(new Float32Array(CROSSINGS * 2 * 2), 2); geo.setAttribute('aSide', sides);
  const mesh = new THREE.InstancedMesh(geo, material, CROSSINGS * 2); mesh.frustumCulled = false; mesh.renderOrder = -6; mesh.name = 'gravel-roads';
  const steel = createWorldMaterial({
    name: 'culvert', side: THREE.DoubleSide,
    surface: /* glsl */`
      float inside = step(length(vLocal.xy), 0.279), rust = texture2D(tNoise, vLocal.xz*vec2(0.9, 0.23)).r, depth = smoothstep(7.3, 6.1, abs(vLocal.z));
      s.albedo = mix(vec3(0.25, 0.25, 0.24), vec3(0.17, 0.085, 0.045), smoothstep(0.42, 0.66, rust + 0.25*step(vLocal.y, -0.1)))*mix(1.0, 0.35, inside); s.metalness = 0.1*(1.0 - inside); s.roughness = 0.62;
      s.ao = mix(1.0, 1.0 - 0.97*depth, inside)*(0.65 + 0.35*smoothstep(-0.3, 0.25, vLocal.y));`,
  });
  const pipes = new THREE.InstancedMesh(culvertGeometry(), steel, 6); pipes.frustumCulled = false; pipes.name = 'culverts';
  ctx.scene.add(mesh, pipes); ctx.shadows.add(pipes, { near: true, far: false });
  const M = new THREE.Matrix4(), E = new THREE.Euler(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1);
  let centre = null;
  return {
    mesh, pipes, material,
    update() {
      const n0 = Math.round(ctx.car.z / MILE), anchor = n0 * MILE;
      mesh.position.set(-ctx.origin.x, 0, anchor - ctx.origin.z); pipes.position.copy(mesh.position);
      pipes.visible = Math.abs(ctx.car.z - anchor) < 160;      // 60 cm of pipe end
      if (n0 === centre) return; centre = n0;
      for (let i = 0; i < CROSSINGS; i++) {
        const n = n0 + i - (CROSSINGS >> 1), z = n * MILE, h = ((Math.imul(n, 0x9e3779b1) >>> 8) & 1023) / 1024;
        for (let s = 0; s < 2; s++) {
          const k = i * 2 + s, sg = s ? 1 : -1; mesh.setMatrixAt(k, M.makeTranslation(0, 0, z - anchor)); sides.setXY(k, sg, h);
          // the pipe lies on the ditch bottom and shows a little at both ends
          const x = roadX(z) + sg * ROAD.ditchBottom, dy = groundHeight(roadX(z + 9) + sg * ROAD.ditchBottom, z + 9) - groundHeight(roadX(z - 9) + sg * ROAD.ditchBottom, z - 9);
          E.set(-Math.atan2(dy, 18), 0, 0); P.set(x, roadY(z) - 0.02 * ROAD.pavedHalf - ROAD.ditchDepth + 0.22, z - anchor);
          const near = i - (CROSSINGS >> 1) + 1; if (near >= 0 && near < 3) pipes.setMatrixAt(near * 2 + s, M.compose(P, Q.setFromEuler(E), S)); // too small to see a mile away
        }
      }
      mesh.instanceMatrix.needsUpdate = pipes.instanceMatrix.needsUpdate = sides.needsUpdate = true;
    },
  };
}
