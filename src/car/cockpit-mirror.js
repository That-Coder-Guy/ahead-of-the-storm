// Mirror glass. Each pixel reflects the view ray about the (flat or convex) glass and follows it into the rear-view render, so the picture shifts
// correctly with the driver's head. That render is taken from behind the interior mirror; for the door mirrors the ray is followed to the road or to
// what stands on it, with the distances the render keeps in alpha. The truck's own flank and the cab interior are added by ray casting.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { EYE, MIRROR, SIDE_MIRROR, REAR_WINDOW as RW, BODY, BED, CAB, RAKE, AXLES, WHEELS, SIDE_SKIN, table } from '../core/dims.js';
import { fillet, geoFrom, lerp, ss } from './cockpit-geo.js';
import { C } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';
import { sheet, texture } from './cockpit-sheet.js';

const nrm = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, f = x => x.toFixed(4);
/** Glass poses. look: what the driver sees in the middle, truck space (the body leans forward, so level is (0, −.026, 1)); n is the surface normal, halfway
    between his eye and that. curve: radians of convexity per metre; the left glass is flat. M puts mirror space, glass in XY facing +Z, into the truck. */
export const MIRRORS = [
  { id: 0, c: [-SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z], w: SIDE_MIRROR.w, h: SIDE_MIRROR.h, look: [-0.065, -0.050, 1], curve: 0 },
  { id: 1, c: [SIDE_MIRROR.x, SIDE_MIRROR.y, SIDE_MIRROR.z], w: SIDE_MIRROR.w, h: SIDE_MIRROR.h, look: [0.12, -0.055, 1], curve: 0.75 },
  { id: 2, c: MIRROR.center, w: MIRROR.w, h: MIRROR.h, look: MIRROR.look, curve: 0 },
].map(m => {
  const e = nrm(EYE.map((x, i) => x - m.c[i])), a = nrm(m.look), n = nrm(e.map((x, i) => x + a[i]));
  const Z = new THREE.Vector3(...n), X = new THREE.Vector3(0, 1, 0).cross(Z).normalize(), Y = new THREE.Vector3().crossVectors(Z, X);
  return { ...m, n, M: new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(...m.c) };
});

/** Outline of the interior mirror, e inside a rounded rectangle of w × h: the upper edge is bowed, the lower corners are rounder. The shell in cockpit-cab.js uses the same. */
export const insideOutline = (w, h, e = 0) => { const x = w / 2 - e, y = h / 2 - e; return fillet([[-x, -y, 0.027 - e], [x, -y, 0.027 - e], [x, y - 0.0035, 0.023 - e], [0, y + 0.0015, 9], [-x, y - 0.0035, 0.023 - e]], { seg: 7 }); };
/** Outline of the glass, e metres outside its edge: N points [x, y] in mirror space, always the same ones, so that rings can be joined. The door mirrors are
    landscape blocks, wide round corners away from the truck, tight ones beside it, and the edge beside it slants in toward the top. */
export function mirrorOutline(m, e = 0, N = 88) {
  const w = m.w / 2, h = m.h / 2, s = m.id === 1 ? -1 : 1;
  const o = m.id === 2 ? insideOutline(m.w + 0.018, m.h + 0.018, 0.009) : fillet([[w * 0.88, -h, 0.022], [0, -h - 0.0015, 0.5], [-w * 0.94, -h * 0.94, 0.034], [-w - 0.001, 0, 0.3], [-w * 0.95, h * 0.90, 0.052], [0, h + 0.002, 0.5], [w, h * 0.97, 0.016]].reverse(), { seg: 8 });
  const L = [0], n = o.length, dir = i => { const a = o[i % n], b = o[(i + 1) % n]; return Math.atan2(b[1] - a[1], b[0] - a[0]); }; for (let i = 0; i < n; i++) { const a = o[i], b = o[(i + 1) % n], t = dir(i + 1) - dir(i + n - 1); L.push(L[i] + Math.hypot(a[0] - b[0], a[1] - b[1]) + 0.022 * Math.abs(Math.atan2(Math.sin(t), Math.cos(t)))); } // more points where it turns
  const P = []; let j = 0; for (let i = 0; i < N; i++) { const q = i / N * L[n]; while (L[j + 1] < q) j++; const f = (q - L[j]) / Math.max(1e-6, L[j + 1] - L[j]), a = o[j], b = o[(j + 1) % n]; P.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f)]); }
  return P.map((p, i) => { const a = P[(i + N - 1) % N], b = P[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / l, ny = (a[0] - b[0]) / l; return [s * (p[0] + nx * e), p[1] + ny * e, s * nx, ny]; });
}
/** The pane: its rim is ground to a bevel. aRim: which way the bevel leans, and how far in from it */
function pane(m) {
  const O = mirrorOutline(m), I = mirrorOutline(m, -0.0032), n = O.length, pos = [], uv = [], rim = [], idx = [], put = (x, y, r) => { pos.push(x, y, 0); uv.push(x, y); rim.push(...r); };
  O.forEach(p => put(p[0], p[1], [p[2], p[3], 0])); I.forEach(p => put(p[0], p[1], [0, 0, 1])); put(0, 0, [0, 0, 1]);
  for (let i = 0; i < n; i++) { const k = (i + 1) % n; idx.push(i, k, n + k, i, n + k, n + i, n + i, n + k, 2 * n); }
  if (m.id === 1) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const g = geoFrom(pos, idx, uv); g.setAttribute('aRim', new THREE.BufferAttribute(new Float32Array(rim), 3)); return g;
}

/** Where the rear camera stands: the driver's eye as the interior mirror shows it (core/pipeline.js) */
const CAM = (m => { const k = 2 * EYE.reduce((s, x, i) => s + (x - m.c[i]) * m.n[i], 0); return EYE.map((x, i) => x - k * m.n[i]); })(MIRRORS[2]);

/** Outer side of the bed [y, x], through the wheel arch, from the lower edge to the rail */
const BED_SKIN = [[0.419, 0.880], [0.455, 0.912], [0.486, 0.926], [0.541, 0.943], [0.638, 0.958], [0.715, 0.965], [0.776, 0.970], [0.844, 0.972], [0.885, 0.966], [0.923, 0.964], [0.961, 0.960], [0.993, 0.956], [1.025, 0.951], [1.053, 0.945], [1.081, 0.938], [1.112, 0.928], [1.143, 0.917], [1.160, 0.909], [1.166, 0.907], [1.172, 0.908], [1.195, 0.899], [1.210, 0.890], [1.218, 0.878], [1.223, 0.850]];
const Y0 = 0.38, Y1 = 1.76, ROWS = 256;
/** Half width of the body by height, as a texture: r = half width − 0.9, g = its slope, b = how dark the grooves are. Row 0 cab, row 1 bed */
function flankTexture() {
  const d = new Uint16Array(ROWS * 2 * 4), half = THREE.DataUtils.toHalfFloat;
  [SIDE_SKIN, BED_SKIN].forEach((T, r) => {
    const f = table(T), groove = r ? 1.166 : 1.163, W = y => f(y) - 0.012 * ss(0.650, 0.660, y) * ss(0.722, 0.700, y) - 0.004 * ss(groove + 0.010, groove, y) * ss(groove - 0.016, groove - 0.004, y);
    for (let i = 0; i < ROWS; i++) { const y = lerp(Y0, Y1, (i + 0.5) / ROWS), h = 0.004, k = (r * ROWS + i) * 4, dark = Math.max(0.75 * ss(0.011, 0.002, Math.abs(y - groove)), 0.45 * ss(0.012, 0.002, Math.abs(y - 0.713)));
      d[k] = half(W(y) - 0.9); d[k + 1] = half((W(y + h) - W(y - h)) / (2 * h)); d[k + 2] = half(dark); d[k + 3] = half(1); }
  });
  const t = new THREE.DataTexture(d, ROWS, 2, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
/** The words on the convex glass, etched near its lower edge */
function warning(renderer) {
  const p = sheet(0.128, 0.016, 1024); p.ink('white'); p.text('OBJECTS IN MIRROR ARE CLOSER', 0, 0.0040, 0.0056, { weight: 600, space: 0.0003 }); p.text('THAN THEY APPEAR', 0, -0.0040, 0.0056, { weight: 600, space: 0.0003 }); return texture(p.c, renderer);
}

/* How steeply the rear camera looks down over the closed gate, and where that line meets the road */
const DROP = (CAM[1] - BED.rim - 0.012) / (BODY.tail + 0.03 - CAM[2]), BEHIND = (CAM[1] + RAKE * CAM[2]) / (DROP - RAKE);

/* What the door mirrors need: the road and everything on it from where they stand, and the side of the truck. */
const OUTSIDE = /* glsl */`
uniform sampler2D tFlank;
const vec3 CAM = vec3(${CAM.map(f).join(', ')});
/* The road seen from the rear camera. The bed hides a stretch of it, which is made up from the road behind that, folded over: the lines stay where they belong. Where a vehicle
   stands on that road, it is taken from the other side of the centre line, or from the middle of that lane */
float centre(float z){ vec2 q = uCarPos.xz - uCarFwd.xz*z; return (q.x - roadX(q.y))*uCarFwd.z; }
bool taken(vec3 d, vec2 uv){ return textureLod(tRear, uv, 0.0).a*-(uRearRot*d).z > 1.22; }
vec3 roadAt(vec3 p){
  vec3 d = p - CAM; const float LOW = ${f(BEHIND)}; vec2 uv = rearUV(d);
  if (d.y < 0.0 && d.z < LOW && -d.y > ${f(DROP)}*d.z && abs(d.x)*${f(CAM[1] - BED.rim)} < -d.y*(${f(BODY.halfWidth + 0.02)} - sign(d.x)*CAM.x)) {
    d.z = LOW*1.07 + 0.3*(LOW - d.z); d.y = -CAM.y - ${f(RAKE)}*(d.z + CAM.z); float c = centre(d.z + CAM.z); d.x += c - centre(p.z); uv = rearUV(d);
    if (taken(d, uv)) { d.x = 2.0*(c - CAM.x) - d.x; uv = rearUV(d); if (taken(d, uv)) { d.x = c - 2.6 - CAM.x; uv = rearUV(d); } }
  }
  return rearView(uv);
}
/* What a ray from this glass meets in the rear picture. There it runs along a straight line, evenly in w = 1/depth: from its near end in to the road or the sky it is
   compared with the depths of the picture, and ends on the first face it goes through. Where it slips behind something it goes on; if it never comes out again, what it
   would see is hidden from the rear camera and is made up from beside that thing, folded over its edge. T: metres to the end, for the shadow on the road */
vec3 follow(vec3 p, vec3 r, out float T){
  vec3 q0 = uRearRot*(p - CAM), q = uRearRot*r; float rz = max(-q.z, 0.05), fall = r.y + ${f(RAKE)}*r.z, far = fall < -4e-4 ? (p.y + ${f(RAKE)}*p.z)/-fall : 1e5, z0 = -q0.z, end = 1.0/(z0 + rz*far); end *= smoothstep(0.004, 0.012, end); /* as the picture has it (core/pipeline.js) */
  vec2 k = vec2(-0.5, 0.5)/uRearTan, A = q.xy/rz*k + 0.5, B = (q0.xy - q.xy*(z0/rz))*k, size = vec2(textureSize(tRear, 0)), last = size*vec2(0.996, 0.988), first = size*vec2(0.004, 0.012);
  float state = 0.0, near = 0.4, front = near, edge = 0.0, a, w; const float STEPS = 40.0; T = far; /* state 1: behind something, 2: behind our own bed */
  #define DEPTH(w) texelFetch(tRear, ivec2(clamp((A + B*(w))*size, first, last)), 0).a
  #define SLACK (0.003 + 0.02*w)
  #define OURS(w, a) (a > ${f(1 / (BODY.tail + 0.6 - CAM[2]))} && abs(CAM.x - (A.x + B.x*(w) - 0.5)/(k.x*a)) < 1.1)
  for (float i = 0.0; i <= STEPS; i++) {
    float s = 1.0 - i/STEPS; w = end*0.5 + (near - end*0.5)*s*s; a = DEPTH(w); if (OURS(w, a)) { state = 2.0; if (w <= end) break; front = w; continue; }
    if (state == 2.0 && w <= end) break;
    if (a < w) { front = w; state = 0.0; continue; }
    if (state == 1.0 && a - w > SLACK) continue;
    float lo = front, hi = w, ah = a; if (state == 0.0) {
      for (int j = 0; j < 5; j++) { float m = 0.5*(lo + hi), am = DEPTH(m); if (am > m) { hi = m; ah = am; } else lo = m; }
      if (ah - hi > SLACK) { state = 1.0; edge = lo; continue; }
    } else if (state == 2.0) { /* the foot of a vehicle close behind us, below the edge of our gate */
      for (int j = 0; j < 5; j++) { float m = 0.5*(lo + hi), am = DEPTH(m); if (OURS(m, am)) lo = m; else hi = m; }
      vec2 foot = A + B*a; float rim = A.y + B.y*hi; if (abs(texelFetch(tRear, ivec2(clamp(vec2(foot.x, rim + 0.012)*size, first, last)), 0).a - a) > 2.0*SLACK) { state = 1.0; edge = a; continue; }   /* it passes beside it */
      T = (1.0/a - z0)/rz; return rearView(vec2(foot.x, rim + 0.012 + 0.5*max(rim - foot.y, 0.0)));
    }
    w = a = hi; for (int j = 0; j < 2; j++) { float b = textureLod(tRear, A + B*a, 0.0).a; if (abs(b - a) < SLACK) a = b; } if (abs(DEPTH(a) - a) > SLACK) a = hi;   /* smooth from pixel to pixel */
    T = (1.0/max(a, 1e-5) - z0)/rz; return rearView(A + B*a);
  }
  if (state == 2.0) return roadAt(p + r*min(far, 3000.0));
  vec2 uv = A + B*end; if (state == 1.0) { float e = A.x + B.x*edge; e += sign(e - uv.x)*0.003; uv.x = e + (e - uv.x)*0.6; for (float j = 1.0; j < 12.0; j++) { if (texelFetch(tRear, ivec2(clamp(uv*size, first, last)), 0).a < end*1.3 + 0.006) break; uv.x += sign(e - A.x - B.x*end)*(mod(j, 2.0)*2.0 - 1.0)*j*0.01; } }
  return rearView(uv);
}
/* half width of the body at a point beside it; behind the arch it narrows toward the lamp. sill = its lower edge */
float flankX(vec3 p, out vec4 k){
  float bed = step(${f((CAB.backZ + BED.outerFront) / 2)}, p.z); k = texture2D(tFlank, vec2((p.y - ${f(Y0)})/${f(Y1 - Y0)}, 0.25 + 0.5*bed)); if (p.z > ${f(BODY.tail)} || p.y > mix(1.735, ${f(BED.rim)}, bed)) return 0.0;
  float c = max(p.z - 2.885, 0.0); return 0.9 + k.r - bed*(0.007*(1.0 - smoothstep(1.24, 1.36, p.z)) + 0.034*smoothstep(2.05, 2.85, p.z) + 0.085 - sqrt(max(0.085*0.085 - c*c, 0.0)));
}
bool flank(vec3 p, vec3 r, out vec3 h, out vec4 k){
  float sx = sign(p.x), t0 = 0.02/r.z, dt = (${f(BODY.tail + 0.02)} - p.z)/r.z/16.0, a = t0, b = 0.0; h = p; k = vec4(0.0); if (sx*(p.x + r.x*dt*16.0) > ${f(BODY.halfWidth + 0.01)}) return false;
  for (int i = 1; i <= 16; i++) { b = t0 + float(i)*dt; vec3 q = p + r*b; if (sx*q.x < flankX(q, k)) { for (int j = 0; j < 7; j++) { float m = 0.5*(a + b); q = p + r*m; if (sx*q.x < flankX(q, k)) b = m; else a = m; } h = p + r*b; flankX(h, k); return h.y > ${f(Y0)}; } a = b; }
  return false;
}
/* the rear wheel arch: flat-topped; < 0 inside the opening, metres */
float arch(vec2 p){ float d = abs(p.x - 1.775)/0.491; return p.y < 0.38 && d < 1.0 ? -1.0 : max(p.y - (0.843 - 0.463*d*d*d*d*d), (d - 1.0)*0.491); }
vec3 flankColour(vec3 h, vec4 k, vec3 r, float spread){ /* spread: angle of a pixel; differences of h itself would jump where the flank ends */
  float sx = sign(h.x);
  float bed = step(${f((CAB.backZ + BED.outerFront) / 2)}, h.z), rear = smoothstep(2.05, 2.45, h.z)*(1.0 - smoothstep(2.6, 2.85, h.z)), A = bed > 0.5 ? arch(h.zy) : 1.0, lip = 1.0 - smoothstep(0.0, 0.07, abs(A - 0.02));
  vec3 bn = normalize(vec3(sx, -k.g + 0.12*lip*bed, bed*(0.06*rear + smoothstep(2.885, 2.965, h.z)*1.6))); mat3 out3 = transpose(mat3(uTruckInv)); vec3 wn = out3*bn, wr = normalize(out3*reflect(r, bn));
  vec3 l = mat3(uTruckInv)*uKeyDir; float sun = max(dot(bn, l), 0.0), nv = abs(dot(r, bn)), fz = max(spread*distance(h, vT)/max(nv, 0.03), 1e-4);
  vec3 E = ambient(wn) + uKeyColor/PI*sun*cloudShadow(uCarPos), paint = vec3(${PAL.paint.c.join(', ')}); float dirt = smoothstep(0.95, 0.45, h.y); paint = mix(paint, vec3(0.20, 0.17, 0.13), dirt*0.30*(1.0 - 0.6*uWetBody));
  /* the coat mirrors the plains: sky above, grass and road below, and only what is left of it after so many summers */
  float F = min(0.04 + 0.5*pow(1.0 - nv, 5.0), mix(0.12, 0.34, uWetBody))*(1.0 - 0.4*dirt); float down = smoothstep(0.08, -0.12, wr.y); wr.y = max(wr.y, 0.02); vec3 env = mix(domeRadiance(normalize(wr), 2.5), ambient(vec3(0.0, -1.0, 0.0)), down);
  vec3 c = paint*E*(1.0 - F) + env*F; float dark = k.b;
  if (bed < 0.5) {
    float cut = 1.0 - smoothstep(0.5, 1.0, abs(h.z - 0.244)/max(fz, 0.0035)); dark = max(dark, cut*sat(0.007/fz)*step(h.y, 1.70));
    vec2 w = vec2(h.z - 0.150, h.y - 1.002); if (abs(w.x) < 0.086 && abs(w.y) < 0.038) { c = vec3(0.006)*E + env*0.02; dark = 0.0; }                       /* door handle */
    float edge = max(max(h.z - 0.168, 1.166 - h.y), h.y - 1.68); if (edge < 0.0) { c = edge > -0.018 ? vec3(0.007)*E + env*0.02 : vec3(0.02)*E + env*(0.06 + 0.6*pow(1.0 - nv, 4.0)); dark = 0.0; }   /* door window in its seal */
  } else {
    vec2 tyre = vec2(h.z - ${f(AXLES.rear)}, h.y - ${f(WHEELS.hubY - AXLES.rear * RAKE)}); if (A < 0.0) { float R = length(tyre)/${f(WHEELS.rDrawn)}; c = R < 1.0 ? (R > 0.6 ? vec3(0.045) : vec3(0.20))*E*0.45 : vec3(0.004)*E; dark = 0.0; }
    if (h.z > 2.846 && h.y > 0.816 && h.y < 1.171) { c = vec3(${PAL.tailLamp.c.join(', ')})*E*1.2 + env*(0.05 + 0.5*pow(1.0 - nv, 5.0)); dark = 1.0 - smoothstep(0.002, 0.008, min(h.z - 2.846, min(h.y - 0.816, 1.171 - h.y))); }
    if (sx < 0.0) { float q = abs(length(h.zy - vec2(0.792, 0.799)) - 0.082); dark = max(dark, 0.7*(1.0 - smoothstep(0.002, 0.005 + fz*0.5, q))*sat(0.012/fz)); }                                                              /* fuel door */
  }
  dark = max(dark, sat(0.030/fz)*(1.0 - smoothstep(0.012, 0.018 + fz*0.5, abs(h.z - ${f((CAB.backZ + BED.outerFront) / 2)}))));                                            /* between cab and bed */
  return c*(1.0 - 0.92*dark);
}
/* the truck's own shadow beside it: where the way to the sun goes through bed or cab */
float bodyShade(vec3 p, vec3 l){
  if (l.y < 0.03) return 0.0; vec3 i = 1.0/(abs(l) + 1e-4)*sign(l + 1e-6); float sh = 0.0;
  for (int k = 0; k < 2; k++) { vec3 lo = k == 0 ? vec3(-0.93, 0.42, -2.3) : vec3(-0.76, 1.1, -0.75), hi = k == 0 ? vec3(0.93, 1.21, 2.94) : vec3(0.76, 1.77, 0.34), a = (lo - p)*i, b = (hi - p)*i, n = min(a, b), x = max(a, b); float s = min(x.x, min(x.y, x.z)) - max(n.x, max(n.y, n.z)); sh = max(sh, smoothstep(0.0, 0.10, s)); }
  return sh;
}
`;

export function createMirrors(ctx) {
  const uRearRot = { value: new THREE.Matrix3() }, uRearTan = { value: new THREE.Vector2(1, 1) }, tFlank = { value: flankTexture() };
  const m4 = new THREE.Matrix4();
  const meshes = MIRRORS.map(m => {
    const inside = m.id === 2;
    const mat = createWorldMaterial({
      name: 'mirror' + m.id, cabin: true, fog: false, unlit: true,
      uniforms: { ...C, uRearRot, uRearTan, uN: { value: new THREE.Vector3(...m.n) }, uX: { value: new THREE.Vector3().setFromMatrixColumn(m.M, 0) }, uY: { value: new THREE.Vector3().setFromMatrixColumn(m.M, 1) }, uCurve: { value: m.curve }, ...(inside ? {} : { tFlank }), ...(m.id === 1 ? { tWords: { value: warning(ctx.renderer) } } : {}) },
      defines: inside ? { INSIDE: '' } : m.id === 1 ? { WORDS: '' } : {},
      vertexPars: '#ifndef DEPTH_ONLY\nattribute vec3 aRim; varying vec3 vT, vRim; uniform mat4 uTruckInv;\n#endif', vertexWorld: '#ifndef DEPTH_ONLY\nvT = (uTruckInv*wp).xyz; vRim = aRim;\n#endif',
      fragmentPars: /* glsl */`
        #ifndef DEPTH_ONLY
        varying vec3 vT, vRim; uniform sampler2D tRear, tWords; uniform mat4 uTruckInv; uniform mat3 uRearRot; uniform vec2 uRearTan; uniform vec3 uN, uX, uY; uniform float uCurve, uWetBody, uDropT, uSunIn;
        vec2 rearUV(vec3 d){ vec3 r = uRearRot*d; float z = max(-r.z, 0.05); vec2 uv = r.xy/(z*uRearTan)*0.5 + 0.5; return vec2(1.0 - clamp(uv.x, 0.004, 0.996), clamp(uv.y, 0.012, 0.988)); }
        vec3 rearView(vec2 uv){ uv = clamp(uv, vec2(0.004, 0.012), vec2(0.996, 0.988)); vec2 px = 0.5/vec2(textureSize(tRear, 0));
          return 0.25*(textureLod(tRear, uv + px, 0.0).rgb + textureLod(tRear, uv - px, 0.0).rgb + textureLod(tRear, uv + vec2(px.x, -px.y), 0.0).rgb + textureLod(tRear, uv + vec2(-px.x, px.y), 0.0).rgb); }
        ${inside ? '' : OUTSIDE}
        #endif`,
      surface: /* glsl */`
        vec3 n = normalize(uN + (uX*vUv.x + uY*vUv.y)*uCurve); float spot = 0.0, grime = texture2D(tNoise, vUv*9.0 + 0.3).r, edge = vRim.z;
        n = normalize(n + (uX*vRim.x + uY*vRim.y)*0.12);            /* ground edge bevel */
        #ifndef INSIDE
        if (uWetBody > 0.001) { /* clinging drops act as tiny lenses, a few run */
          for (int k = 0; k < 2; k++) { float c = k == 0 ? 0.0125 : 0.0065; vec2 p = vUv/c + float(k)*7.7; vec2 id = floor(p), h = hash22(id + floor(uDropT*0.10 + hash12(id + 3.0)*9.0)*31.0), f = fract(p) - 0.5 - (h - 0.5)*0.5;
            float r = 0.11 + 0.27*fract(h.x*5.7), l = length(f*vec2(1.0, 0.88))/r, on = step(h.y, uWetBody*(k == 0 ? 0.34 : 0.40))*(1.0 - smoothstep(0.88, 1.0, l)); n = normalize(n + (uX*f.x + uY*f.y)/r*on*0.42); spot = max(spot, on*smoothstep(0.55, 1.0, l)); }
        }
        #endif
        vec3 v = normalize((uTruckInv*vec4(uCamPos, 1.0)).xyz - vT), r = reflect(-v, n);
        #ifdef INSIDE
          vec3 c = rearView(rearUV(r));
          float t = (${f((RW.z0 + RW.z1) / 2)} - vT.z)/max(r.z, 0.05); vec2 h = vT.xy + r.xy*t; vec2 a = vec2((abs(h.x) - ${f(RW.half0 - 0.03)} + ${f((RW.half0 - RW.half1) / (RW.y1 - RW.y0))}*(h.y - ${f(RW.y0)}))*0.94, abs(h.y - ${f((RW.y0 + RW.y1) / 2)}) - ${f((RW.y1 - RW.y0) / 2 - 0.03)}) + ${f(RW.r)}; float d = length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - ${f(RW.r)};   /* a trapezoid */
          vec3 room = (ambient(vec3(0.,1.,0.))*0.05 + domeRadiance(uCarFwd, 5.0)*0.10 + uKeyColor*uSunIn*0.012)*(h.y > 1.70 ? vec3(${PAL.headliner.c.join(', ')}) : vec3(${PAL.trim.c.join(', ')})); room = mix(vec3(lum(room)), room, 0.6);
          room *= smoothstep(0.0, 0.016, d)*0.75 + 0.25;                                                /* rubber seal */
          c = mix(c*vec3(0.90, 0.93, 0.92), room, smoothstep(-0.0025, 0.0025, d));
          /* head restraints, 360 wide below and 270 above, and the back of the bench they stand on */
          vec2 hr = vT.xy + r.xy*((0.29 - vT.z)/max(r.z, 0.05)); vec2 b = vec2(abs(abs(hr.x) - 0.431) - 0.158 + 0.24*(hr.y - 1.39), abs(hr.y - 1.392) - 0.088) + 0.045; float sd = min(length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.045, hr.y - 1.291);
          vec3 vinyl = room*${f(PAL.seat.c[1] / PAL.trim.c[1])}*(0.55 + 0.45*smoothstep(0.0, -0.05, sd)); c = mix(c, vinyl, 1.0 - smoothstep(-0.002, 0.003, sd));
        #else
          /* our own flank, else the road from where this glass sees it */
          vec3 h, c; vec4 k; bool own = flank(vT, r, h, k); float T; c = follow(vT, r, T); vec3 l = mat3(uTruckInv)*uKeyDir;
          float shade = T < 14.0 && r.y < 0.0 ? bodyShade(vT + r*T, l) : 0.0; if (shade > 0.0) { vec3 A = ambient(vec3(0.0, 1.0, 0.0)), K = uKeyColor/PI*max(uKeyDir.y, 0.0)*cloudShadow(uCarPos); c *= mix(vec3(1.0), A/(A + K), shade); }
          vec3 body = flankColour(h, k, r, max(length(dFdx(r)), length(dFdy(r)))); if (own) c = body;
        #endif
        #ifdef WORDS
          float ink = texture2D(tWords, (vUv - vec2(0.004, -0.0415))/vec2(0.128, 0.016) + 0.5).r*step(abs(vUv.x - 0.004), 0.064)*step(abs(vUv.y + 0.0415), 0.008); c = mix(c, c*0.35 + ambient(transpose(mat3(uTruckInv))*uN)*0.05, ink*0.85);
        #endif
        float haze = 0.018 + 0.03*smoothstep(0.45, 0.8, grime);
        c = c*vec3(0.80, 0.83, 0.82)*(1.0 - spot*0.35) + ambient(transpose(mat3(uTruckInv))*uN)*haze*0.5;
        s.emissive = c*mix(0.35, 1.0, smoothstep(0.0, 1.0, edge));`,
    });
    const mesh = new THREE.Mesh(pane(m), mat); mesh.matrixAutoUpdate = false; mesh.matrix.copy(m.M); mesh.name = 'mirror' + m.id; return mesh;
  });
  return {
    meshes,
    update() { // orientation of the rear camera this frame, as truck space → rear camera space
      const cam = ctx.pipeline.poseRear(); m4.extractRotation(cam.matrixWorld).transpose().multiply(ctx.truck.matrixWorld); uRearRot.value.setFromMatrix4(m4);
      const t = Math.tan(cam.fov * Math.PI / 360); uRearTan.value.set(t * cam.aspect, t);
    },
  };
}
