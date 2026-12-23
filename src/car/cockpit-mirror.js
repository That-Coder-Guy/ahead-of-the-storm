// Mirror glass. Each pixel reflects the view ray about the (slightly convex) glass, then looks that direction up in the rear-view
// render, so the picture shifts correctly with the driver's head. The truck's own flank and the cab interior are added analytically.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { EYE, MIRROR, SIDE_MIRROR, REAR_WINDOW as RW, BODY, BED, DOOR, CAB } from '../core/dims.js';
import { fillet, roundRect, plate } from './cockpit-geo.js';
import { C } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';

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

/** Where the rear camera stands: the driver's eye as the interior mirror shows it (core/pipeline.js) */
const CAM = (m => { const k = 2 * EYE.reduce((s, x, i) => s + (x - m.c[i]) * m.n[i], 0); return EYE.map((x, i) => x - k * m.n[i]); })(MIRRORS[2]);

export function createMirrors(ctx) {
  const uRearRot = { value: new THREE.Matrix3() }, uRearTan = { value: new THREE.Vector2(1, 1) };
  const m4 = new THREE.Matrix4();
  const meshes = MIRRORS.map(m => {
    const inside = m.id === 2;
    const mat = createWorldMaterial({
      name: 'mirror' + m.id, cabin: true, fog: false, unlit: true,
      uniforms: { ...C, uRearRot, uRearTan, uN: { value: new THREE.Vector3(...m.n) }, uX: { value: new THREE.Vector3().setFromMatrixColumn(m.M, 0) }, uY: { value: new THREE.Vector3().setFromMatrixColumn(m.M, 1) }, uHalf: { value: new THREE.Vector2(m.w / 2, m.h / 2) }, uCurve: { value: m.curve } },
      defines: inside ? { INSIDE: '' } : {},
      vertexPars: '#ifndef DEPTH_ONLY\nvarying vec3 vT; uniform mat4 uTruckInv;\n#endif', vertexWorld: '#ifndef DEPTH_ONLY\nvT = (uTruckInv*wp).xyz;\n#endif',
      fragmentPars: /* glsl */`
        #ifndef DEPTH_ONLY
        varying vec3 vT; uniform sampler2D tRear; uniform mat4 uTruckInv; uniform mat3 uRearRot; uniform vec2 uRearTan, uHalf; uniform vec3 uN, uX, uY; uniform float uCurve, uWetBody, uDropT, uSunIn;
        vec3 rearView(vec3 d){ vec3 r = uRearRot*d; float z = max(-r.z, 0.05); vec2 uv = r.xy/(z*uRearTan)*0.5 + 0.5; uv = vec2(1.0 - clamp(uv.x, 0.004, 0.996), clamp(uv.y, 0.012, 0.988));
          vec2 px = 0.5/vec2(textureSize(tRear, 0)); return 0.25*(textureLod(tRear, uv + px, 0.0).rgb + textureLod(tRear, uv - px, 0.0).rgb + textureLod(tRear, uv + vec2(px.x, -px.y), 0.0).rgb + textureLod(tRear, uv + vec2(-px.x, px.y), 0.0).rgb); }
        #endif`,
      surface: /* glsl */`
        vec2 q = vUv/uHalf; vec3 n = normalize(uN + (uX*vUv.x + uY*vUv.y)*uCurve); float spot = 0.0, grime = texture2D(tNoise, vUv*9.0 + 0.3).r;
        vec2 ed = smoothstep(vec2(0.0), vec2(0.0035), uHalf - abs(vUv)); float edge = ed.x*ed.y;
        n = normalize(n + (uX*sign(q.x)*(1.0 - ed.x) + uY*sign(q.y)*(1.0 - ed.y))*0.12);            /* ground edge bevel */
        #ifndef INSIDE
        if (uWetBody > 0.001) { /* clinging drops act as tiny lenses, a few run */
          for (int k = 0; k < 2; k++) { float c = k == 0 ? 0.0125 : 0.0065; vec2 p = vUv/c + float(k)*7.7; vec2 id = floor(p), h = hash22(id + floor(uDropT*0.10 + hash12(id + 3.0)*9.0)*31.0), f = fract(p) - 0.5 - (h - 0.5)*0.5;
            float r = 0.11 + 0.27*fract(h.x*5.7), l = length(f*vec2(1.0, 0.88))/r, on = step(h.y, uWetBody*(k == 0 ? 0.34 : 0.40))*(1.0 - smoothstep(0.88, 1.0, l)); n = normalize(n + (uX*f.x + uY*f.y)/r*on*0.42); spot = max(spot, on*smoothstep(0.55, 1.0, l)); }
        }
        #endif
        vec3 v = normalize((uTruckInv*vec4(uCamPos, 1.0)).xyz - vT), r = reflect(-v, n), to = r;
        #ifndef INSIDE
          /* the picture was taken from inside, over the bed; out here only road lies below. So what the bed hides is filled by squeezing the last bit of road above its rim */
          float lim = -${f(CAM[1] - BED.rim)}*max(abs(to.x)/(${f(BODY.halfWidth + 0.01)} - sign(to.x)*${f(CAM[0])}), max(to.z, 0.05)/${f(BODY.tail + 0.02 - CAM[2])}), low = to.y/lim; if (low > 0.6) to.y = lim*(1.0 - 0.4*exp(1.5 - 2.5*low));
        #endif
        vec3 c = rearView(to);
        #ifdef INSIDE
          float t = (${f((RW.z0 + RW.z1) / 2)} - vT.z)/max(r.z, 0.05); vec2 h = vT.xy + r.xy*t; vec2 a = vec2((abs(h.x) - ${f(RW.half0 - 0.03)} + ${f((RW.half0 - RW.half1) / (RW.y1 - RW.y0))}*(h.y - ${f(RW.y0)}))*0.94, abs(h.y - ${f((RW.y0 + RW.y1) / 2)}) - ${f((RW.y1 - RW.y0) / 2 - 0.03)}) + ${f(RW.r)}; float d = length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - ${f(RW.r)};   /* a trapezoid */
          vec3 room = (ambient(vec3(0.,1.,0.))*0.05 + domeRadiance(uCarFwd, 5.0)*0.10 + uKeyColor*uSunIn*0.012)*(h.y > 1.70 ? vec3(${PAL.headliner.c.join(', ')}) : vec3(${PAL.trim.c.join(', ')})); room = mix(vec3(lum(room)), room, 0.6);
          room *= smoothstep(0.0, 0.016, d)*0.75 + 0.25;                                                /* rubber seal */
          vec2 hr = vT.xy + r.xy*((0.29 - vT.z)/max(r.z, 0.05)); float rest = 0.0;
          for (int k = 0; k < 2; k++) { vec2 b = abs(hr - vec2(k == 0 ? -0.431 : 0.431, 1.392)) - vec2(0.155, 0.088) + 0.04; float s2 = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.04; rest = max(rest, 1.0 - smoothstep(-0.002, 0.003, s2)); }
          c = mix(c*vec3(0.90, 0.93, 0.92), room, smoothstep(-0.0025, 0.0025, d)); c = mix(c, room*0.7, rest);
        #else
          /* our own flank: cab and bed side */
          float sx = sign(vT.x), t = (sx*${f(BODY.halfWidth)} - vT.x)/r.x; vec3 h = vT + r*t; float fz = max(fwidth(h.z), 1e-4);
          float top = h.z < ${f(CAB.backZ)} ? 1.163 : ${f(BED.rim)};
          if (t > 0.0 && h.y < top && h.y > 0.42 && h.z < ${f(BODY.tail)}) {
            vec3 bn = normalize(vec3(sx, 0.10 + 0.9*smoothstep(top - 0.085, top, h.y) + 0.35*smoothstep(0.95, 0.75, h.y)*-1.0, 0.0)); vec3 wn = transpose(mat3(uTruckInv))*bn, wr = transpose(mat3(uTruckInv))*reflect(r, bn);
            vec3 E = ambient(wn) + uKeyColor/PI*max(dot(wn, uKeyDir), 0.0)*cloudShadow(uCarPos); float F = 0.04 + 0.16*pow(1.0 - abs(dot(r, bn)), 5.0);
            c = vec3(${PAL.paint.c.join(',')})*E*(1.0 - F) + domeRadiance(normalize(wr), 2.5)*F; float g = sat(0.020/fz)*(1.0 - smoothstep(0.5, 1.0, abs(h.z - ${f((CAB.backZ + BED.outerFront) / 2)})/max(fz, 0.015))) + sat(0.007/fz)*(1.0 - smoothstep(0.5, 1.0, abs(h.z - ${f(DOOR.rearZ)})/max(fz, 0.0035))); c *= 1.0 - 0.9*sat(g);
          }
        #endif
        float haze = 0.018 + 0.03*smoothstep(0.45, 0.8, grime);
        c = c*vec3(0.80, 0.83, 0.82)*(1.0 - spot*0.35) + ambient(transpose(mat3(uTruckInv))*uN)*haze*0.5;
        s.emissive = c*mix(0.35, 1.0, edge);`,
    });
    const g = plate(inside ? insideOutline(m.w + 0.018, m.h + 0.018, 0.009) : roundRect(m.w, m.h, 0.024, 0, 0, 8), [], { depth: 0.002, bevel: 0.0008, seg: 1, max: 0.2 });
    const mesh = new THREE.Mesh(g, mat); mesh.matrixAutoUpdate = false; mesh.matrix.copy(m.M); mesh.name = 'mirror' + m.id; return mesh;
  });
  return {
    meshes,
    update() { // orientation of the rear camera this frame, as truck space → rear camera space
      const cam = ctx.pipeline.poseRear(); m4.extractRotation(cam.matrixWorld).transpose().multiply(ctx.truck.matrixWorld); uRearRot.value.setFromMatrix4(m4);
      const t = Math.tan(cam.fov * Math.PI / 360); uRearTan.value.set(t * cam.aspect, t);
    },
  };
}
