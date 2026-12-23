// Two tandem wipers: the motor and linkage, the model, and the description of the blades the water simulation sweeps with.
// Both work in the unrolled glass plane (metres), so what the blade covers on screen is what gets wiped.
import * as THREE from 'three';
import { WIPERS, GLASS_SIZE, windshieldPoint } from '../core/dims.js';
import { createWorldMaterial } from '../core/material.js';
import { WINDSHIELD_GLSL } from './glass-geometry.js';
import { PANE_GLSL } from './glass-pane.js';
import { at, circle, fillet, lathe, loft, plate, warp } from './cockpit-geo.js';

const CYCLES = { 0.5: 0.72, 1: 0.75, 2: 1.12 };       // sweeps up-and-back per second
const PAUSE = 4.2;                                    // seconds between strokes when intermittent

/** As WIPERS, with the pivot in metres. The blade is no spoke of the pivot: its line passes at `offset`, because it sits askew on the arm. */
export const BLADES = WIPERS.map(w => ({ ...w, pivot: [w.pivot[0] * GLASS_SIZE[0], w.pivot[1] * GLASS_SIZE[1]] }));
/** The point `s` along the blade when it stands at angle t, `ahead` metres in front of the rubber */
export const bladePoint = (b, s, t, ahead = 0) => { const c = Math.cos(t), n = Math.sin(t), o = b.offset + ahead; return [b.pivot[0] + c * s - n * o, b.pivot[1] + n * s + c * o]; };
/** The other way round: which part of the blade passes over a point of the glass, and at what angle → [s, t] */
export const bladeAt = (b, x, y) => { const dx = x - b.pivot[0], dy = y - b.pivot[1], s = Math.sqrt(Math.max(dx * dx + dy * dy - b.offset * b.offset, 1e-6)); return [s, Math.atan2(dy, dx) - Math.atan2(b.offset, s)]; };

/* The unrolled glass is a drawing, not the pane: it is stretched at the roof and squeezed at the cowl. So that blade and arm keep their length while they
   turn, the places on the line where the blade starts and ends move a little with the angle. Worked out along the real pane, kept as a cubic in t. */
export const LENGTH = 0.457;
const onPane = m => windshieldPoint(m[0] / GLASS_SIZE[0], m[1] / GLASS_SIZE[1]);
const run = (a, b, n = 12) => { let l = 0, p = onPane(a); for (let i = 1; i <= n; i++) { const q = onPane([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); l += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); p = q; } return l; };
const solve = (f, lo, hi) => { for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; } return (lo + hi) / 2; };
/** cubic through four values at thirds of the sweep */
const cubic = (x, y) => { const c = [0, 0, 0, 0]; x.forEach((xi, i) => { let p = [y[i]]; x.forEach((xj, j) => { if (j !== i) { const d = xi - xj, q = p.map(k => -k * xj / d); p.forEach((k, n) => { q[n + 1] = (q[n + 1] || 0) + k / d; }); p = q; } }); p.forEach((k, n) => { c[n] += k; }); }); return c; };
for (const b of BLADES) {
  const angles = [0, 1, 2, 3].map(i => b.park + b.sweep * i / 3), mid0 = (b.r0 + b.r1) / 2; b.arm = run(b.pivot, bladePoint(b, mid0, b.park));
  const ends = angles.map(t => { const m = solve(s => run(b.pivot, bladePoint(b, s, t)) - b.arm, 0.3, 0.6), c = bladePoint(b, m, t); return [-1, 1].map(k => m + k * solve(h => run(c, bladePoint(b, m + k * h, t)) - LENGTH / 2, 0.15, 0.32)); });
  b.from = cubic(angles, ends.map(e => e[0])); b.to = cubic(angles, ends.map(e => e[1]));
}
const poly = (c, t) => c[0] + t * (c[1] + t * (c[2] + t * c[3]));
/** Where the blade starts and ends along its line at angle t → [s0, s1] */
export const bladeEnds = (b, t) => [poly(b.from, t), poly(b.to, t)];
/** The same in GLSL: vec2 bladeEnds(int blade, float t) */
export const BLADE_ENDS_GLSL = `vec2 bladeEnds(int i, float t){ ${BLADES.map((b, i) => `${i ? 'return' : 'if (i == 0) return'} ${[3, 2, 1, 0].map(k => `vec2(${b.from[k].toFixed(6)}, ${b.to[k].toFixed(6)})`).reduce((a, c) => `(${a}*t + ${c})`)};`).join(' ')} }`;

// ---------------------------------------------------------------- the model
const RUBBER = 0, BLACK = 1, STEEL = 2, STRIP = 3;               // materials, in uv.y; uv.x tells what moves with what: 0 arm, 1 blade
/** Block section for sweeps along x: w wide, z from lo to hi, the upper corners rounder */
const bar = (w, lo, hi, r = 0.0012) => fillet([[-w / 2, lo, r * 0.4], [w / 2, lo, r * 0.4], [w / 2, hi, r], [-w / 2, hi, r]], { seg: 2 });
/** Loft along x through [x, width, lowest z, highest z] */
const beam = (st, r) => loft(st.map(([x, w, lo, hi]) => bar(w, lo, hi, r).map(([y, z]) => [x, y, z])), { caps: true });

/** An 18-inch blade of the bridge type. x along it from the middle, y across it on the glass, z = height above the glass.
 *  One main bridge of two cheeks, riveted at each end to a yoke that holds the tip and, riveted to its other end, a small yoke. Six claws grip the rubber. */
function bladeParts(add) {
  const H = LENGTH / 2;
  // rubber: a lip that touches the glass, a thin neck, the back in which the steel strips lie
  const lip = [[-0.0004, 0], [0.0004, 0], [0.0011, 0.0036], [0.0030, 0.0042], [0.0033, 0.0052], [0.0010, 0.0058], [0.0036, 0.0064], [0.0040, 0.0084], [-0.0040, 0.0084], [-0.0036, 0.0064], [-0.0010, 0.0058], [-0.0033, 0.0052], [-0.0030, 0.0042], [-0.0011, 0.0036]];
  add(loft([-H, -H * 0.8, -H * 0.6, -H * 0.4, -H * 0.2, 0, H * 0.2, H * 0.4, H * 0.6, H * 0.8, H].map(x => lip.map(([y, z]) => [x, y, z])), { caps: true }), RUBBER);
  add(beam(Array.from({ length: 11 }, (_, i) => [(i / 5 - 1) * (H - 0.004), 0.0092, 0.0070, 0.0084]), 0.0003), STRIP);
  for (const s of [-1, 1]) add(beam([[s * (H - 0.009), 0.0100, 0.0058, 0.0100], [s * (H + 0.0005), 0.0094, 0.0056, 0.0094]], 0.0014), RUBBER);        // end caps
  for (const x of [-0.217, -0.119, -0.043, 0.043, 0.119, 0.217]) add(beam([[x - 0.0045, 0.0110, 0.0060, 0.0104], [x + 0.0045, 0.0110, 0.0060, 0.0104]], 0.0010), BLACK); // claws
  for (const s of [-1, 1]) {
    add(beam([[0.123, 0.0056, 0.0092, 0.0112], [0.108, 0.0058, 0.0098, 0.0128], [0.092, 0.0060, 0.0106, 0.0146], [0.080, 0.0060, 0.0108, 0.0152], [0.068, 0.0060, 0.0106, 0.0146], [0.052, 0.0058, 0.0098, 0.0128], [0.038, 0.0056, 0.0092, 0.0112]].map(([x, ...q]) => [s * x, ...q])), BLACK);   // small yoke
    add(beam([[0.223, 0.0074, 0.0092, 0.0116], [0.205, 0.0076, 0.0098, 0.0134], [0.180, 0.0078, 0.0108, 0.0160], [0.152, 0.0080, 0.0120, 0.0186], [0.127, 0.0080, 0.0128, 0.0198], [0.108, 0.0080, 0.0126, 0.0186], [0.090, 0.0078, 0.0118, 0.0172], [0.074, 0.0076, 0.0116, 0.0162]].map(([x, ...q]) => [s * x, ...q])), BLACK); // yoke to the tip
  }
  // main bridge
  const side = fillet([...[[-0.1350, 0.0142], [-0.1180, 0.0140], [-0.0900, 0.0172], [-0.0620, 0.0192], [-0.0370, 0.0196], [-0.0335, 0.0170]], ...[[0.0335, 0.0170], [0.0370, 0.0196], [0.0620, 0.0192], [0.0900, 0.0172], [0.1180, 0.0140], [0.1350, 0.0142]],
    [0.1355, 0.0224], [0.1235, 0.0224], [0.1210, 0.0214], [0.0900, 0.0246], [0.0600, 0.0270], [0.0370, 0.0282], [0.0340, 0.0302], [-0.0340, 0.0302], [-0.0370, 0.0282], [-0.0600, 0.0270], [-0.0900, 0.0246], [-0.1210, 0.0214], [-0.1235, 0.0224], [-0.1355, 0.0224]].map(p => [...p, 0.0009]), { seg: 1 });
  const holes = [-0.0088, 0.0088].map(x => circle(0.0028, 12).map(([a, b]) => [x + a, 0.0248 + b])), W = 0.0056;
  for (const s of [-1, 1]) add(warp(plate(side, holes, { depth: 0.0011, bevel: 0.0004, seg: 1, max: 0.2, back: true }), (x, h, d) => [x, s * (W + d), h]), BLACK);
  const web = (a, b, za, zb) => add(beam([[a, 2 * W - 0.0006, za - 0.0012, za], [(a + b) / 2, 2 * W - 0.0006, (za + zb) / 2 - 0.0008, (za + zb) / 2 + 0.0004], [b, 2 * W - 0.0006, zb - 0.0012, zb]], 0.0005), BLACK);
  web(-0.034, 0.034, 0.0299, 0.0299); for (const s of [-1, 1]) { web(s * 0.0344, s * 0.044, 0.0282, 0.0277); web(s * 0.098, s * 0.134, 0.0236, 0.0212); }                                                  // its back is open between these
  add(beam([[-0.013, 0.0084, 0.0168, 0.0278], [0.013, 0.0084, 0.0168, 0.0278]], 0.0016), BLACK);                                                    // the clip that holds the arm
  const rivet = lathe([[0, 0.0011], [0.0011, 0.0010], [0.0019, 0.0006], [0.0024, 0]], 10);
  for (const [x, z, y] of [[0.127, 0.0170, W], [0.080, 0.0134, 0.0038]]) for (const s of [-1, 1]) for (const k of [-1, 1]) add(rivet.clone().applyMatrix4(at(s * x, k * y, z, -k * Math.PI / 2)), STEEL);
}
/** The arm: a cap over the spindle, a hinge, a pressed channel that tapers, and the narrow strap that ends in the blade's clip. x along it, from the spindle */
function armParts(put, len) {
  // the arm heads a little past the blade and bends back to run beside it from there; the spindle stands proud of where the glass would go on under the cowl
  const BEND = 0.315, bow = x => (x < BEND ? 0.024 * x / BEND : 0.024 * (len - x) / (len - BEND)) - 0.0022 * Math.exp(-(((x - BEND) / 0.022) ** 2)), lift = x => 0.028 * Math.max(0, 1 - Math.max(x, 0) / 0.26) ** 1.6, add = (g, m) => put(warp(g, (x, y, z) => [x, y + bow(x), z + lift(x)]), m);
  const spin = lathe([[0.0085, -0.060], [0.0085, 0.010]], 14);
  add(spin, BLACK);
  add(beam([[-0.0165, 0.0180, 0.0070, 0.0190], [-0.0135, 0.0245, 0.0062, 0.0218], [-0.004, 0.0275, 0.0060, 0.0232], [0.022, 0.0275, 0.0068, 0.0240], [0.050, 0.0262, 0.0092, 0.0250], [0.0555, 0.0250, 0.0110, 0.0246]], 0.0034), BLACK);  // head with the spring's hinge
  add(beam([[0.0535, 0.0262, 0.0104, 0.0270], [0.060, 0.0268, 0.0112, 0.0286], [0.100, 0.0254, 0.0172, 0.0336], [0.150, 0.0232, 0.0230, 0.0374], [0.200, 0.0208, 0.0266, 0.0392], [0.250, 0.0182, 0.0282, 0.0394], [0.292, 0.0162, 0.0286, 0.0386], [0.298, 0.0146, 0.0292, 0.0380]], 0.0026), BLACK);
  for (const s of [-1, 1]) add(lathe([[0, 0.0012], [0.0024, 0.0010], [0.0032, 0]], 10).applyMatrix4(at(0.0600, s * 0.0134, 0.0188, -s * Math.PI / 2)), BLACK);        // hinge pin
  add(beam([[0.280, 0.0092, 0.0318, 0.0354], [0.300, 0.0092, 0.0320, 0.0354], [0.315, 0.0092, 0.0318, 0.0352], [0.330, 0.0092, 0.0314, 0.0348], [0.390, 0.0090, 0.0280, 0.0312], [0.440, 0.0088, 0.0232, 0.0268], [len - 0.012, 0.0088, 0.0216, 0.0264], [len + 0.010, 0.0088, 0.0216, 0.0264]], 0.0010), BLACK);
  add(lathe([[0.0030, -0.014], [0.0030, 0.002], [0, 0.0026]], 10).applyMatrix4(at(len, 0, 0.0240, -Math.PI / 2)), BLACK);            // the pin that goes through both cheeks
}
function wiperGeometry(b) {
  const pos = [], nor = [], uv = [], idx = [], part = k => (g, m) => { const o = pos.length / 3, n = g.attributes.position.count; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < n; i++) uv.push(k, m); for (const i of g.index.array) idx.push(o + i); };
  bladeParts(part(1)); armParts(part(0), b.arm);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

export function createWipers(ctx) {
  const uFlex = { value: 0 }, uTilt = { value: 0 }, group = new THREE.Group(); group.name = 'wipers';
  const meshes = BLADES.map((b, i) => {
    const uBlade = { value: new THREE.Vector4(...b.pivot, b.park, b.offset) }, uReach = { value: new THREE.Vector4() };
    const mat = createWorldMaterial({
      name: 'wiper', cabin: true, side: THREE.DoubleSide, uniforms: { uBlade, uReach, uFlex, uTilt }, transparent: true, depthWrite: true, fog: false,
      vertexPars: `uniform vec4 uBlade, uReach; uniform float uFlex, uTilt; flat varying float vKind; ${WINDSHIELD_GLSL}
#ifndef DEPTH_ONLY
varying vec3 vPane, vPaneN; varying vec2 vPaneUv; varying vec3 vPaneLight; varying float vPaneSun;
#endif`,
      vertexLocal: /* glsl */`{
        vKind = uv.y; vec3 q = position; float c = cos(uBlade.z), sn = sin(uBlade.z); vec2 d = vec2(c, sn), n2 = vec2(c*normal.x - sn*normal.y, sn*normal.x + c*normal.y), m;
        if (uv.x > 0.5) { float x = q.x/${(LENGTH / 2).toFixed(4)}; q.y -= uFlex*x*x + uTilt*max(0.0058 - q.z, 0.0)*0.55;                      /* its ends trail, the lip drags behind */
          m = d*(uReach.x + q.x*uReach.y) + vec2(-sn, c)*(uBlade.w + q.y); }
        else { d = d*uReach.x + vec2(-sn, c)*(uBlade.w - 0.0112); d *= inversesqrt(dot(d, d)); m = d*q.x*uReach.z + vec2(-d.y, d.x)*q.y; n2 = vec2(d.x*normal.x - d.y*normal.y, d.y*normal.x + d.x*normal.y); }
        vec2 g = (uBlade.xy + m)/vec2(${GLASS_SIZE[0].toFixed(4)}, ${GLASS_SIZE[1].toFixed(4)});
        vec3 T, B, N, foot = windshieldPos(g); windshieldFrame(g, T, B, N); pos = foot + N*(q.z + 0.0012); nrm = T*n2.x + B*n2.y + N*normal.z;
#ifndef DEPTH_ONLY
        /* where the driver's look at this point goes through the pane */
        vec3 eye = transpose(mat3(modelMatrix))*(uCamPos - modelMatrix[3].xyz), to = pos - eye; vPane = eye + to*(dot(foot - eye, N)/dot(to, N)); vPaneN = N;
        vec3 off = vPane - foot; vPaneUv = g + trueMetres(g)*vec2(dot(off, T), dot(off, B))/vec2(${GLASS_SIZE[0].toFixed(4)}, ${GLASS_SIZE[1].toFixed(4)});
        vPaneLight = ambient(vec3(0.0, 1.0, 0.0)); vPaneSun = cloudShadow(uCamPos)*step(0.0, uKeyDir.y);
#endif
      }`,
      fragmentPars: `#ifndef DEPTH_ONLY
flat varying float vKind; varying vec3 vPane, vPaneN; varying vec2 vPaneUv; varying vec3 vPaneLight; varying float vPaneSun; uniform mat4 modelMatrix;
${PANE_GLSL}
#endif`,
      surface: /* glsl */`
        bool steel = vKind > 1.5, black = vKind > 0.5; if (vKind > 2.5) { s.albedo = vec3(0.11, 0.115, 0.12); s.roughness = 0.6; } else { s.albedo = steel ? vec3(0.42) : black ? vec3(0.013, 0.013, 0.014) : vec3(0.017); s.metalness = steel ? 0.7 : 0.0; s.roughness = steel ? 0.38 : black ? 0.46 : 0.75; }
        if (dot(s.normal, V) < 0.0) s.normal = -s.normal;
        { vec3 a = dFdx(s.normal), b = dFdy(s.normal); s.roughness = sqrt(sqrt(min(pow(s.roughness, 4.0) + min((dot(a, a) + dot(b, b))*1.6, 0.55), 1.0))); }   /* edges thinner than a pixel must not sparkle */
        s.ao = 0.55; /* what faces the driver looks at the glass and past it into the dark cab */`,
      /* it stands outside: seen through the tint, the blue band and the border, behind what the pane mirrors of the dash */
      afterLight: /* glsl */`
        vec3 nt = normalize(vPaneN), dt = normalize(transpose(mat3(modelMatrix))*(P - uCamPos)); float cover = 1.0 - frit(vPaneUv, 1.2); col = col*glassTint(abs(dot(dt, nt)), vPaneUv, 1.2) + padMirrored(vPane, dt, nt, vPaneLight, vPaneSun)*cover;`,
    });
    const m = new THREE.Mesh(wiperGeometry(b), mat); m.frustumCulled = false; m.renderOrder = 30; m.name = 'wiper' + i; group.add(m);
    m.userData.turn = t => { const [s0, s1] = bladeEnds(b, t), mid = (s0 + s1) / 2; uBlade.value.z = t; uReach.value.set(mid, (s1 - s0) / LENGTH, Math.hypot(mid, b.offset - 0.0112) / b.arm, 0); }; return m;
  });
  ctx.truck.add(group); ctx.shadows.add(group, { near: false, far: false, cabin: true });

  const st = {
    group, meshes, phase: 0, rate: 0, wait: 0, running: false, angle: 0, prev: 0, dir: 0, flex: 0, prevFlex: 0, moving: false,
    /** advance the motor. wetness 0..1 of the glass: dry rubber chatters */
    step(dt, speed, wetness) {
      const TAU = Math.PI * 2; st.prev = st.angle; st.prevFlex = st.flex;
      if (!st.running && speed > 0) { if (st.wait <= 0 || speed >= 1) { st.running = true; st.phase = 0; ctx.bus.emit('wiper', { phase: 'up', speed }); } else st.wait -= dt; }
      if (st.running) {
        st.rate += ((CYCLES[speed] ?? 0.75) - st.rate) * (1 - Math.exp(-dt * 7));
        const before = st.phase; st.phase += st.rate * dt * TAU;
        if (before < Math.PI && st.phase >= Math.PI) ctx.bus.emit('wiper', { phase: 'down', speed });
        if (st.phase >= TAU) {
          if (speed >= 1) { st.phase -= TAU; ctx.bus.emit('wiper', { phase: 'up', speed }); }
          else { st.phase = 0; st.rate = 0; st.running = false; st.wait = speed > 0 ? PAUSE : 0; ctx.bus.emit('wiper', { phase: 'park', speed }); }
        }
      } else if (speed === 0) st.wait = 0;
      // crank and rocker: quick through the middle, slightly slower going up against the wind
      const s = (1 - Math.cos(st.phase - 0.10 * Math.sin(st.phase))) / 2, w = Math.sin(st.phase);
      st.dir = st.running ? (st.phase < Math.PI ? 1 : -1) : 0;
      const dry = Math.max(0, 1 - wetness * 6), chatter = st.running ? Math.sin(ctx.time * 170) * (0.0006 + 0.0032 * dry) * Math.abs(w) : 0;
      st.angle = s + chatter; st.flex = w * st.rate * 0.006; uFlex.value = st.flex; uTilt.value += ((st.dir || 0.4) - uTilt.value) * (1 - Math.exp(-dt * 30));
      BLADES.forEach((b, i) => { meshes[i].userData.turn(b.park + b.sweep * st.angle); });
      st.moving = st.running;
    },
    theta: (i, a = st.angle) => BLADES[i].park + BLADES[i].sweep * a,
  };
  st.step(0, 0, 1); st.prev = st.angle;
  return st;
}
