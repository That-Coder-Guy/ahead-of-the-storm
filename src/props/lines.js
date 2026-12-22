// Anything thinner than a pixel at viewing distance – wires, far poles and fence posts, lattice steel – is drawn as a
// camera-facing ribbon that is never narrower than about a pixel. Coverage is computed analytically (box filter over the
// pixel), so thin things get fainter instead of breaking up into crawling dashes, with or without MSAA.
import * as THREE from 'three';
import { createWorldMaterial } from './shader.js';

const VERT_PARS = /* glsl */`
attribute vec4 iA, iB, iC, iD;   // A: start xyz (pool space), radius | B: end | C: albedo, roughness | D: sag m, sway, phase, fade distance
varying vec3 vC; varying float vPx, vRp, vFade; varying vec3 vSide; flat varying float vRough;
`;
const VERT_WORLD = /* glsl */`
{
  vec3 a = iA.xyz + modelMatrix[3].xyz, b = iB.xyz + modelMatrix[3].xyz; float t = position.x;
  vec3 c = mix(a, b, t), tan_ = b - a; float sag = iD.x;
  if (sag > 0.0) {
    // catenary (parabola is within a millimetre here), blown out sideways and galloping a little in gusts
    float q = 4.0*t*(1.0 - t); vec2 w = stormWind(c.xz); vec3 h = normalize(vec3(-tan_.z, 0.0, tan_.x)); float ws = length(w);
    float push = dot(w, h.xz) + ws*0.35*(sin(uTime*0.9 + iD.z) + 0.6*sin(uTime*2.13 + iD.z*2.7));
    float ang = clamp(push*abs(push)*0.0022, -0.9, 0.9)*iD.y;
    float gal = sin(uTime*3.7 + iD.z*5.0 + t*6.2832)*sin(t*6.2832)*ws*0.0016*iD.y;
    c += (h*sin(ang) - vec3(0.0, cos(ang), 0.0))*q*sag + vec3(0.0, gal, 0.0);
    tan_ += (h*sin(ang) - vec3(0.0, cos(ang), 0.0))*4.0*(1.0 - 2.0*t)*sag;
  }
  vec3 toC = uCamPos - c; float dist = length(toC); vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float depth = max(dot(-toC, fwd), 0.3); float px = 2.0*depth/(projectionMatrix[1][1]*uRes.y);
  float r = mix(iA.w, iB.w, t), hw = r + px*0.75; vec3 sd = cross(tan_, toC); sd /= max(length(sd), 1e-6);
  wp.xyz = c + sd*position.y*hw; wn = toC/dist; vSide = sd; vPx = position.y*hw/px; vRp = r/px; vC = iC.rgb; vRough = iC.w;
  vFade = 1.0 - smoothstep(0.75, 1.0, dist/iD.w);
}`;
const SURFACE = /* glsl */`
  alpha = clamp(min(vPx + 0.5, vRp) - max(vPx - 0.5, -vRp), 0.0, 1.0)*vFade;
  if (alpha < 0.004) discard;
  float q = clamp(vPx/max(vRp, 0.8), -0.95, 0.95); s.normal = normalize(normalize(vNor)*sqrt(1.0 - q*q) + normalize(vSide)*q);
  float wet = stormWet(P.xz); s.albedo = vC*(1.0 - 0.4*wet); s.roughness = mix(vRough, 0.35, wet*0.6); s.ao = 0.9;`;

let material;
export class LineBatch {
  constructor(ctx, cap, segments, name, order = 1) {
    this.ctx = ctx; this.cap = cap; this.n = 0; this.ox = this.oz = 0;
    material ||= createWorldMaterial({ name: 'props:lines', side: THREE.DoubleSide, transparent: true, depthWrite: false, vertexPars: VERT_PARS, vertexWorld: VERT_WORLD, fragmentPars: 'varying vec3 vC; varying float vPx, vRp, vFade; varying vec3 vSide; flat varying float vRough;', surface: SURFACE });
    const g = this.g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
    for (let i = 0; i <= segments; i++) pos.push(i / segments, -1, 0, i / segments, 1, 0);
    for (let i = 0; i < segments; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    this.data = new Float32Array(cap * 16); this.buf = new THREE.InstancedInterleavedBuffer(this.data, 16, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    const m = this.mesh = new THREE.Mesh(g, material); m.frustumCulled = false; m.renderOrder = order; m.name = name; m.visible = false; ctx.scene.add(m);
  }
  begin() { this.n = 0; this.ox = this.ctx.origin.x; this.oz = this.ctx.origin.z; return this; }
  /** world-space line; r0/r1 radii in metres */
  add(ax, ay, az, bx, by, bz, r0, r1, col, rough, fade, sag = 0, sway = 0, phase = 0) {
    if (this.n >= this.cap) return; const d = this.data, o = this.n++ * 16;
    d[o] = ax - this.ox; d[o + 1] = ay; d[o + 2] = az - this.oz; d[o + 3] = r0; d[o + 4] = bx - this.ox; d[o + 5] = by; d[o + 6] = bz - this.oz; d[o + 7] = r1;
    d[o + 8] = col[0]; d[o + 9] = col[1]; d[o + 10] = col[2]; d[o + 11] = rough; d[o + 12] = sag; d[o + 13] = sway; d[o + 14] = phase; d[o + 15] = fade;
  }
  end() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * 16); this.buf.needsUpdate = true; this.place(); }
  place() { const o = this.ctx.origin; this.mesh.position.set(this.ox - o.x, 0, this.oz - o.z); }
}
