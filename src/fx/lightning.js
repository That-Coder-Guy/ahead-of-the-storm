// Lightning channels. Every cloud-to-ground 'lightning' event gets its own fractal, branching 3-D channel; some
// in-cloud events become crawlers spreading under the cloud. Drawn as camera-facing HDR ribbons that never get
// thinner than about a pixel; bloom does the rest.
import * as THREE from 'three';
import { hash, groundHeight } from '../core/world.js';
import { U } from '../core/uniforms.js';
import { FX_LIB, FX_VERT_LIB, fxMaterial, addMesh, ORDER, sstep } from './common.js';

const POOL = 4, NODES = 2600;

const VERT = FX_VERT_LIB + /* glsl */`
attribute vec3 aDir; attribute vec4 aLook;            /* side ±1, brightness, position along the discharge 0..1, 1 = main channel */
uniform vec3 uLevel; uniform vec4 uKind;              /* main, branches, growth; x: crawler */
varying vec3 vL; varying float vX, vT; varying vec2 vW;
void main(){
  vec3 P = (modelMatrix*vec4(position, 1.0)).xyz, V = P - uCamPos; float dist = length(V); V /= dist;
  float px = pixelAt(dist), core = max(0.55*px, 0.16*mix(0.4, 1.0, aLook.y)), H = max(5.0*px, 2.6);
  vec3 side = cross(aDir, V); float sl = length(side); side = sl > 1e-3 ? side/sl : vec3(0.0);
  vec3 W = P + side*aLook.x*H; vX = aLook.x*H; vW = vec2(core, H);
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));

  float I = aLook.y*mix(uLevel.y, uLevel.x, aLook.w)*smoothstep(uLevel.z, uLevel.z - 0.04, aLook.z);
  /* a real channel is centimetres wide; far away it covers less and less of the pixel */
  I *= pow(min(1.0, 1500.0/dist), 0.55);
  /* swallowed by the cloud above, and hidden by the shelf cloud (430 m up along the leading edge) when that is in between */
  float n = textureLod(tNoise, vec2(P.x + P.z, P.y)/900.0, 0.0).r;
  if (uKind.x < 0.5) {
    float sc = stormS(uCamPos.xz), sp = stormS(P.xz); I *= smoothstep(1010.0, 760.0, P.y + (n - 0.5)*260.0);
    if (sc < -300.0 && sp > sc + 1.0) { float yc = mix(uCamPos.y, P.y, clamp((-150.0 - sc)/(sp - sc), 0.0, 1.0)); I *= smoothstep(560.0, 390.0, yc + (n - 0.5)*160.0); }
  } else I *= 0.35 + 1.1*smoothstep(0.35, 0.65, n);
  float thin = mix(0.35, 1.0, sat(aLook.y*1.6)); vT = thin; vL = vec3(I)*exp(-uHaze*dist)*exp(-0.35*precipTau(uCamPos, P));
  if (I < 1e-4) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = /* glsl */`
varying vec3 vL; varying float vX, vT; varying vec2 vW;
void main(){
  float x = abs(vX), k = clamp(1.0 - x/vW.y, 0.0, 1.0);
  float hot = exp(-pow(x/vW.x, 2.0)*0.9), sheath = exp(-x/(vW.x*2.4)), halo = k*k/(1.0 + pow(x/(vW.x*2.0), 2.0));
  gl_FragColor = vec4(vL*(hot*vec3(520.0, 500.0, 560.0) + (sheath*vec3(20.0, 17.5, 36.0) + halo*vec3(3.0, 2.7, 7.5))*vT), 1.0);
}`;
// overlapping pieces of the same ribbon must not add up into beads: keep the brightest
const BRIGHTEST = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

// a strike this close also lights the air and the ground around the point it hits
const GLOW_FRAG = FX_LIB + 'varying vec2 vQ; uniform vec3 uGlow; void main(){ float r = length(vQ); if (r > 1.0) discard; float k = 1.0 - r; gl_FragColor = vec4(uGlow*(k*k*k*k*7.0 + k*k*0.6), 1.0); }';

/** Builds the channel. Returns the number of nodes written; positions are relative to the strike point on the ground. */
function build(ev, crawler, height, pos, dir, look) {
  let n = 0, salt = Math.floor(ev.seed * 7919) | 0; const rnd = () => hash(salt++, 3, 11), sym = () => rnd() * 2 - 1;
  const strip = (pts, bright, main, s0, s1) => {
    const m = pts.length; if (n + m > NODES) return;
    for (let i = 0; i < m; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(m - 1, i + 1)], p = pts[i]; let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      const f = i / (m - 1), br = bright * (main ? 1 : Math.pow(1 - f, 0.8)) * (0.85 + 0.3 * rnd());
      for (let k = 0; k < 2; k++) { const q = (n + i) * 2 + k; pos[q * 3] = p[0]; pos[q * 3 + 1] = p[1]; pos[q * 3 + 2] = p[2]; dir[q * 3] = dx; dir[q * 3 + 1] = dy; dir[q * 3 + 2] = dz; look[q * 4] = k ? 1 : -1; look[q * 4 + 1] = br; look[q * 4 + 2] = s0 + (s1 - s0) * f; look[q * 4 + 3] = main ? 1 : 0; }
    }
    starts.push(n, m); n += m;
  };
  /** midpoint displacement; rough = sideways kick as a fraction of the segment length */
  const fractal = (a, b, minLen, rough, flat) => {
    let pts = [a, b];
    for (let guard = 0; guard < 9; guard++) {
      const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]); if (len < minLen) break;
      const out = [pts[0]]; const r = rough * (guard < 2 ? 1.0 : 0.85);
      for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), t = 0.5 + sym() * 0.12; out.push([p[0] + (q[0] - p[0]) * t + sym() * L * r, p[1] + (q[1] - p[1]) * t + sym() * L * r * (flat ? 0.25 : 0.55), p[2] + (q[2] - p[2]) * t + sym() * L * r], q); }
      pts = out;
    }
    return pts;
  };
  const branch = (from, along, len, bright, depth, s) => {
    const a = Math.atan2(along[2], along[0]) + sym() * 1.1, lift = crawler ? sym() * 0.12 : -(0.35 + rnd() * 0.75);
    const h = Math.cos(Math.atan(lift)), end = [from[0] + Math.cos(a) * len * h, from[1] + (crawler ? lift * len : lift * h * len), from[2] + Math.sin(a) * len * h]; if (!crawler && end[1] < 25) end[1] = 25 + rnd() * 60;
    const pts = fractal(from, end, crawler ? 60 : depth > 1 ? 14 : 9, 0.19, crawler), s1 = Math.min(1, s + len / (crawler ? 9000 : 2500)); strip(pts, bright, false, s, s1);
    if (depth < 3) for (let i = 2; i < pts.length - 2; i++) if (rnd() < (crawler ? 0.10 : 0.09)) { const p = pts[i - 1], q = pts[i], f = i / pts.length; branch(q, [q[0] - p[0], 0, q[2] - p[2]], len * (0.22 + 0.38 * rnd()) * (1 - f * 0.5), bright * (0.5 + 0.3 * rnd()) * (1 - f * 0.6), depth + 1, s + (s1 - s) * f); }
  };
  const starts = [];
  if (!crawler) {
    const lean = 260, top = [sym() * lean + sym() * 200, height, sym() * lean]; const main = fractal(top, [0, -2, 0], 8, 0.16, false); strip(main, 1, true, 0, 1);
    const many = 0.05 + 0.12 * rnd(); let last = -9; // some strikes are bare, some are trees
    for (let i = 3; i < main.length * 0.9; i++) if (i - last > 1 && rnd() < many) { last = i; const p = main[i - 1], q = main[i]; branch(q, [q[0] - p[0] + sym() * 6, 0, q[2] - p[2] + sym() * 6], q[1] * (0.12 + 0.75 * rnd() * rnd()), 0.05 + 0.40 * rnd() * rnd() * rnd(), 0, i / main.length * 0.5); }
  } else {
    const a0 = rnd() * 6.283, arms = 2 + (rnd() * 3 | 0);
    for (let k = 0; k < arms; k++) { const a = a0 + k / arms * 6.283 + sym() * 0.5, len = 2600 + rnd() * 5200, end = [Math.cos(a) * len, sym() * 120, Math.sin(a) * len], pts = fractal([0, 0, 0], end, 60, 0.15, true); strip(pts, 0.75, true, 0, 0.9);
      for (let i = 3; i < pts.length - 1; i++) if (rnd() < 0.12) { const p = pts[i - 1], q = pts[i], f = i / pts.length; branch(q, [q[0] - p[0], 0, q[2] - p[2]], len * (0.12 + 0.3 * rnd()), 0.5 * (1 - 0.5 * f), 1, 0.9 * f); } }
  }
  return { n, starts };
}

export function createLightning(ctx) {
  const o = ctx.origin, u = value => ({ value }), bolts = [];
  const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < POOL; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NODES * 6), 3)); g.setAttribute('aDir', new THREE.BufferAttribute(new Float32Array(NODES * 6), 3)); g.setAttribute('aLook', new THREE.BufferAttribute(new Float32Array(NODES * 8), 4)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(NODES * 6), 1)); g.setDrawRange(0, 0);
    const un = { uLevel: u(new THREE.Vector3()), uKind: u(new THREE.Vector4()) }, glow = { uGlow: u(new THREE.Vector3()), uSize: u(1) };
    const mesh = addMesh(ctx, g, fxMaterial('bolt', un, VERT, FRAG, BRIGHTEST), ORDER.BOLT); mesh.visible = false;
    const flare = addMesh(ctx, quad, fxMaterial('flare', glow, 'varying vec2 vQ; uniform float uSize; void main(){ vQ = position.xy; vec4 c = viewMatrix*modelMatrix[3]; c.xy += position.xy*uSize*vec2(1.0, 0.7); gl_Position = projectionMatrix*c; }', GLOW_FRAG, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }), ORDER.BOLT); flare.visible = false;
    bolts.push({ mesh, flare, g, un, glow, ev: null, age: 0, crawler: false, y: 0 });
  }

  function add(ev) {
    if (ctx.settings.reduceFlashes && !ctx.storm.flashes.includes(ev)) return; // the storm keeps only one gentle event at a time then
    const dist = Math.hypot(ev.x - ctx.car.x, ev.z - ctx.car.z), s = ctx.storm.frontZ - ev.z;
    const crawler = ev.type === 'IC'; if (dist > (crawler ? 24000 : 30000) || (crawler && hash(ev.seed * 1000 | 0, 5) > 0.45 && !ev.crawler)) return;
    const b = bolts.find(k => !k.ev) || bolts.reduce((a, k) => (k.age > a.age ? k : a));
    b.ev = ev; b.age = 0; b.crawler = crawler; b.y = groundHeight(ev.x, ev.z);
    // crawlers run along the underside of the anvil ahead of the storm, or of the main cloud deck once we are below it
    if (crawler) b.y = s < -800 ? 9700 : 900 + 1450 * sstep(9000, 16000, s) + 1650 * sstep(15000, 24000, s);
    const at = b.g.attributes, { n, starts } = build(ev, crawler, ev.y0 + 80, at.position.array, at.aDir.array, at.aLook.array), ix = b.g.index.array; let c = 0;
    for (let k = 0; k < starts.length; k += 2) for (let i = starts[k] * 2, e = (starts[k] + starts[k + 1] - 1) * 2; i < e; i += 2) { ix[c++] = i; ix[c++] = i + 1; ix[c++] = i + 3; ix[c++] = i; ix[c++] = i + 3; ix[c++] = i + 2; }
    for (const k of ['position', 'aDir', 'aLook']) { const a = at[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * 2 * a.itemSize); a.needsUpdate = true; }
    b.g.index.clearUpdateRanges(); b.g.index.addUpdateRange(0, c); b.g.index.needsUpdate = true; b.g.setDrawRange(0, c); b.un.uKind.value.x = crawler ? 1 : 0;
  }
  ctx.bus.on('lightning', add);
  // the first stroke only: it lights the branches, which the re-strikes leave dark
  const first = ev => { const a = ev.t, k = ev.strokes[0]; return k.amp * (Math.exp(-a / 0.05) + 0.10 * Math.exp(-a / 0.12)) * ev.energy; };

  return {
    bolts,
    update(dt) {
      for (const b of bolts) {
        const ev = b.ev; if (!ev) { b.mesh.visible = b.flare.visible = false; continue; }
        if (!ctx.storm.flashes.includes(ev)) ev.t += dt; // events the storm did not keep still need their clock
        const last = ev.strokes[ev.strokes.length - 1].t; if ((b.age = ev.t) > last + 0.9) { b.ev = null; b.mesh.visible = b.flare.visible = false; continue; }
        let main = ctx.storm.flashLevel(ev), br = first(ev) + main * 0.05, grow = 2;
        if (ctx.settings.reduceFlashes) { main = br = ev.energy * 0.05 * sstep(0, 0.12, ev.t) * (1 - sstep(0.25, last + 0.8, ev.t)); br *= 0.4; } // one slow, dim glow
        if (b.crawler) { grow = 1.1 * Math.pow(Math.min(1, ev.t / (last + 0.25)), 0.7) + 0.05; const env = 1 - sstep(last + 0.15, last + 0.85, ev.t); main = env * (0.008 + main * 0.03); br = main * 0.6; }
        const eye = U.uFlashEye.value.x ** 0.6; b.un.uLevel.value.set(main * eye, br * eye, grow); b.mesh.visible = main > 0.0008;
        b.mesh.matrix.makeTranslation(ev.x - o.x, b.y, ev.z - o.z);
        const d = Math.hypot(ev.x - ctx.car.x, ev.z - ctx.car.z); b.flare.visible = !b.crawler && d < 2500 && main > 0.02;
        if (b.flare.visible) { b.flare.matrix.makeTranslation(ev.x - o.x, b.y + 2, ev.z - o.z); b.glow.uSize.value = 34; const k = main * 2.6; b.glow.uGlow.value.set(0.80 * k, 0.78 * k, 1.05 * k); }
      }
    },
  };
}
