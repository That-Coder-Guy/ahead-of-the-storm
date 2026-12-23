// Things the gust front picks up: grass clippings and leaves in the air, tumbleweeds bounding over the highway.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { LAYER } from '../core/pipeline.js';
import { groundHeight, hash } from '../core/world.js';
import { BODY } from '../core/dims.js';
import { SHIFT } from '../core/vehicle.js';
import { FX_VERT_LIB, TRUCK_GLSL, quadGeometry, randoms, fxMaterial, addMesh, ORDER, mod, sstep } from './common.js';

const BOX = [38, 9, 48], BITS = 520;
const VERT = FX_VERT_LIB + TRUCK_GLSL + /* glsl */`
attribute vec4 aSeed; uniform vec3 uOff[3], uCamVel, uWindNow; uniform float uAmount; varying vec4 vCol; varying vec2 vQ;
mat3 turn(vec3 a, float t){ float c = cos(t), s = sin(t); vec3 k = a*(1.0 - c); return mat3(k.x*a + vec3(c, s*a.z, -s*a.y), k.y*a + vec3(-s*a.z, c, s*a.x), k.z*a + vec3(s*a.y, -s*a.x, c)); }
void main(){
  int cls = int(aSeed.w*2.999); vec3 box = vec3(${BOX.map(v => v.toFixed(1)).join(',')}), fwd = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  vec3 ctr = vec3(uCamPos.x + fwd.x*box.x*0.36, 0.0, uCamPos.z + fwd.z*box.z*0.36); float ph = aSeed.x*50.0, f = 0.8 + 1.7*aSeed.y;
  /* eddies carry them about their mean path */
  vec3 w = vec3(sin(uTime*f + ph), 0.0, cos(uTime*f*0.8 + ph*1.7))*0.9; vec3 rel = mod(aSeed.xyz*box + uOff[cls] + w - ctr, box) - 0.5*box;
  vec3 P = ctr + rel; P.y = groundHeight(P.xz) + 0.03 + box.y*aSeed.y*aSeed.y*(0.55 + 0.45*sin(uTime*f*1.9 + ph*3.0));
  bool leaf = aSeed.w > 0.82; vec2 size = leaf ? vec2(0.020, 0.050) : vec2(0.0035, 0.05 + 0.09*fract(aSeed.w*9.0));
  vec3 V = P - uCamPos; float dist = length(V); V /= dist; float px = pixelAt(dist);
  mat3 R = turn(normalize(aSeed.zxy - 0.5 + vec3(0.01)), uTime*(6.0 + 9.0*aSeed.z) + ph);
  vec3 ax = R*vec3(0., 1., 0.)*size.y, sd = R*vec3(1., 0., 0.)*size.x, N = R*vec3(0., 0., 1.);
  vec3 vel = uWindNow*(0.62 + 0.12*float(cls)) + vec3(0.0, 2.0*cos(uTime*f*1.9 + ph*3.0), 0.0), tail = (vel - uCamVel)/90.0; tail -= V*dot(tail, V);
  if (dot(tail, ax) < 0.0) tail = -tail;
  float wpx = max(length(sd - V*dot(sd, V)), 0.6*px), cover = clamp(length(sd - V*dot(sd, V))/wpx, 0.25, 1.0); sd = normalize(cross(ax + tail, V))*wpx;
  vec3 W = P + sd*position.x + (ax + tail)*(position.y - 0.5);
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));
  vec3 e = 1.0 - smoothstep(0.38, 0.5, abs(rel)/box); float a = e.x*e.z*cover*pow(size.y/(size.y + length(tail)), 0.6)*smoothstep(1.8, 4.5, dist);
  if (aSeed.z*0.999 > uAmount || a < 0.01 || insideTruck(P)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = fract(aSeed.w*31.0); vec3 alb = leaf ? mix(vec3(0.07, 0.09, 0.03), vec3(0.16, 0.10, 0.05), k) : mix(vec3(0.28, 0.22, 0.11), vec3(0.12, 0.13, 0.05), k*k);
  vec3 E = ambient(vec3(0.,1.,0.))*0.6 + ambient(-V)*0.5 + uKeyColor*cloudShadow(P)*0.32*abs(dot(N, uKeyDir)) + flashIrradiance(P, vec3(0.,1.,0.))*0.32;
  if (uHeadlight > 0.001) { vec3 L0, L1; E += (headlightAt(P, 0, L0) + headlightAt(P, 1, L1))*0.28; }
  vCol = vec4(alb*E, a); vQ = position.xy;
}`;
const FRAG = 'varying vec4 vCol; varying vec2 vQ; void main(){ float t = vQ.y*2.0 - 1.0; float a = vCol.a*smoothstep(1.0, 0.6, abs(vQ.x) + 0.35*t*t); if (a <= 0.0) discard; gl_FragColor = vec4(vCol.rgb, a); }';

/** A dry tumbleweed: wiry stems forking away from one root, their ends curling round into a ragged ball. Radius about 1. */
function weedGeometry() {
  const pos = [], nor = [], idx = []; let salt = 0; const r = () => hash(salt++, 88), s = () => r() * 2 - 1, v = () => new THREE.Vector3(s(), s(), s());
  const root = new THREE.Vector3(0, -0.55, 0), out = new THREE.Vector3(), kink = new THREE.Vector3();
  const stem = (p, d, len, w, depth) => {
    const seg = depth > 1 ? 3 : 5, q = p.clone(), dir = d.clone().normalize(), side = v().cross(dir).normalize(), base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const f = i / seg, ww = w * (1 - 0.6 * f); pos.push(q.x - side.x * ww, q.y - side.y * ww, q.z - side.z * ww, q.x + side.x * ww, q.y + side.y * ww, q.z + side.z * ww);
      const n = q.clone().addScaledVector(out.crossVectors(side, dir), 0.6).normalize(); nor.push(n.x, n.y, n.z, n.x, n.y, n.z);
      if (i < seg) { const a = base + i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      if (depth < 3 && i > 0) for (let k = depth === 2 ? 1 : 2; k > 0; k--) if (r() < 0.62) stem(q.clone(), dir.clone().multiplyScalar(0.9).add(kink.set(s(), s(), s()).multiplyScalar(0.9)), len * (0.38 + 0.25 * r()), w * 0.62, depth + 1);
      q.addScaledVector(dir, len / seg); dir.add(kink.set(s(), s(), s()).multiplyScalar(0.30)); // zigzag from node to node
      const R = q.length(); if (R > 0.7) dir.addScaledVector(q, -(R - 0.55) * 1.6 / R).add(kink.set(0, 0.10, 0)); dir.normalize();
    }
  };
  for (let i = 0; i < 26; i++) { const d = v().normalize(); d.y = d.y * 0.9 + 0.55; stem(root, d, 1.25 + 0.5 * r(), 0.013, 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); return g;
}

export function createDebris(ctx, env) {
  const u = value => ({ value }), n = Math.round(BITS * ctx.quality.rain);
  const un = { uOff: u([0, 1, 2].map(() => new THREE.Vector3())), uCamVel: u(new THREE.Vector3()), uWindNow: u(new THREE.Vector3()), uAmount: u(0), uTruckInv: env.uTruckInv };
  const bits = addMesh(ctx, quadGeometry(n, { aSeed: [4, randoms(n, 4, 70)] }), fxMaterial('bits', un, VERT, FRAG), ORDER.SPLASH); bits.layers.set(LAYER.NO_MIRROR);
  const go = [[0, 0], [0, 0], [0, 0]];

  // ---- tumbleweeds
  const COUNT = 6, mesh = new THREE.InstancedMesh(weedGeometry(), createWorldMaterial({ name: 'tumbleweed', side: THREE.DoubleSide, defines: { DOUBLE_SIDED: '' }, surface: 's.albedo = vec3(0.27, 0.205, 0.12)*(0.55 + 0.6*length(vLocal)); s.roughness = 0.95; s.specular = 0.3; s.ao = 0.35 + 0.65*smoothstep(0.1, 0.95, length(vLocal)); s.sss = 0.25;' }), COUNT);
  mesh.frustumCulled = false; mesh.visible = false; ctx.scene.add(mesh); ctx.shadows.add(mesh, { near: true, far: false });
  const weeds = Array.from({ length: COUNT }, (_, i) => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.3, q: new THREE.Quaternion(), wait: i * 2.2, k: 0, drift: 0 }));
  const m4 = new THREE.Matrix4(), axis = new THREE.Vector3(), dq = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(); let salt = 0;
  const rnd = () => hash(salt++, 4, 21);
  function launch(w) {
    // upwind of the truck, off to one side, aimed to cross the road somewhere near it
    const { car, storm } = ctx, W = storm.wind, V = Math.hypot(W[0], W[1]) || 1, up = 45 + rnd() * 95 + Math.max(0, car.speed) * 2.5, side = (rnd() < 0.5 ? -1 : 1) * (6 + rnd() * 26);
    w.x = car.x - W[0] / V * up + side; w.z = car.z - W[1] / V * up; w.r = 0.24 + 0.24 * rnd(); w.y = groundHeight(w.x, w.z) + w.r; w.drift = -side / (up / (V * 0.55)) * (0.6 + rnd() * 0.9);
    w.vx = W[0] * 0.5 + w.drift; w.vz = W[1] * 0.5; w.vy = 0; w.on = true; w.k = 0.42 + 0.22 * rnd();
  }
  return {
    weeds, launch,
    update(dt) {
      const { storm, car, origin: o } = ctx, W = storm.wind, V = Math.hypot(W[0], W[1]);
      un.uAmount.value = sstep(9, 21, V) * (1 - sstep(0.25, 0.7, storm.rain)) * (0.35 + 0.65 * storm.dust); bits.visible = un.uAmount.value > 0.02;
      if (bits.visible) {
        go.forEach((g, i) => { const k = 0.62 + 0.12 * i; g[0] = mod(g[0] + W[0] * k * dt, BOX[0]); g[1] = mod(g[1] + W[1] * k * dt, BOX[2]); un.uOff.value[i].set(mod(g[0] - o.x, BOX[0]), 0, mod(g[1] - o.z, BOX[2])); });
        un.uCamVel.value.set(car.vx, car.vy, car.vz); un.uWindNow.value.set(W[0], 0, W[1]);
      }
      const blow = storm.dust > 0.25 && V > 11 && storm.wet < 0.4; let live = 0;
      for (const w of weeds) {
        if (!w.on) { if (blow && dt > 0 && (w.wait -= dt) < 0) { launch(w); w.wait = 2 + rnd() * 9; } else continue; }
        const gust = 1 + 0.35 * Math.sin(ctx.time * 1.7 + w.r * 40), air = w.y - groundHeight(w.x, w.z) - w.r, a = 1 - Math.exp(-dt * (air > 0.05 ? 1.1 : 0.8));
        w.vx += (W[0] * w.k * gust + w.drift - w.vx) * a; w.vz += (W[1] * w.k * gust - w.vz) * a; w.vy -= 6.5 * dt; // light for its size: falls slowly
        w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
        const g = groundHeight(w.x, w.z) + w.r * 0.86, sp = Math.hypot(w.vx, w.vz);
        if (w.y < g) { w.y = g; w.vy = Math.max(-w.vy * 0.45, 0) + (rnd() < 0.25 ? sp * 0.16 * rnd() : 0); }
        const s = Math.sin(car.yaw), c = Math.cos(car.yaw), dx = w.x - car.x, dz = w.z - car.z, fwd = -dx * s - dz * c, lat = dx * c - dz * s; // bounces off the truck
        if (Math.abs(lat) < 0.95 + w.r && fwd < -BODY.nose - SHIFT + w.r && fwd > -BODY.tail - SHIFT - w.r && w.y - car.y < 1.3) { w.vy = 3.2; w.vx += Math.sign(lat || 1) * c * 5 + car.vx * 0.5; w.vz += car.vz * 0.5 - Math.sign(lat || 1) * s * 5; w.y += 0.35; }
        axis.set(w.vz, 0, -w.vx).normalize(); dq.setFromAxisAngle(axis, sp / w.r * 0.8 * dt); w.q.premultiply(dq);
        if (dt > 0 && ((dx * W[0] + dz * W[1]) / (V || 1) > 45 || Math.abs(dx) > 90 || Math.abs(dz) > 320 || V < 4)) { w.on = false; continue; }
        mesh.setMatrixAt(live++, m4.compose(P.set(w.x - o.x, w.y, w.z - o.z), w.q, S.setScalar(w.r)));
      }
      mesh.count = live; mesh.visible = live > 0; if (live) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
