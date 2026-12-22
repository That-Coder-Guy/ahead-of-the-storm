// Mirror glass. Each pixel reflects the view ray about the (slightly convex) glass, then looks that direction up in the rear-view
// render, so the picture shifts correctly with the driver's head. The truck's own flank and the cab interior are added analytically.
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { roundRect, plate } from './cockpit-geo.js';
import { MIRRORS } from './cockpit-body.js';
import { C } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';

export function createMirrors(ctx) {
  const uRearRot = { value: new THREE.Matrix3() }, uRearTan = { value: new THREE.Vector2(1, 1) };
  const m4 = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YXZ');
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
        vec3 v = normalize((uTruckInv*vec4(uCamPos, 1.0)).xyz - vT), r = reflect(-v, n); vec3 c = rearView(r);
        #ifdef INSIDE
          float t = (0.69 - vT.z)/max(r.z, 0.05); vec2 h = vT.xy + r.xy*t; vec2 a = abs(h - vec2(0.0, 1.445)) - vec2(0.553, 0.2530) + 0.055; float d = length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - 0.055;
          vec3 room = (ambient(vec3(0.,1.,0.))*0.05 + domeRadiance(uCarFwd, 5.0)*0.10 + uKeyColor*uSunIn*0.012)*(h.y > 1.70 ? vec3(0.26, 0.25, 0.23) : vec3(0.19, 0.18, 0.165)); room = mix(vec3(lum(room)), room, 0.6);
          room *= smoothstep(0.0, 0.016, d)*0.75 + 0.25;                                                /* rubber seal */
          vec2 hr = vT.xy + r.xy*((0.40 - vT.z)/max(r.z, 0.05)); float rest = 0.0;
          for (int k = 0; k < 2; k++) { vec2 b = abs(hr - vec2(k == 0 ? -0.415 : 0.415, 1.468)) - vec2(0.125, 0.062) + 0.04; float s2 = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.04; rest = max(rest, 1.0 - smoothstep(-0.002, 0.003, s2)); }
          c = mix(c*vec3(0.90, 0.93, 0.92), room, smoothstep(-0.0025, 0.0025, d)); c = mix(c, room*0.7, rest);
        #else
          /* our own flank: cab and bed side */
          float sx = sign(vT.x), t = (sx*0.972 - vT.x)/r.x; vec3 h = vT + r*t; float fz = max(fwidth(h.z), 1e-4);
          if (t > 0.0 && h.y < 1.225 && h.y > 0.42 && h.z < 2.74) {
            vec3 bn = normalize(vec3(sx, 0.10 + 0.9*smoothstep(1.14, 1.225, h.y) + 0.35*smoothstep(0.95, 0.75, h.y)*-1.0, 0.0)); vec3 wn = transpose(mat3(uTruckInv))*bn, wr = transpose(mat3(uTruckInv))*reflect(r, bn);
            vec3 E = ambient(wn) + uKeyColor/PI*max(dot(wn, uKeyDir), 0.0)*cloudShadow(uCarPos); float F = 0.04 + 0.16*pow(1.0 - abs(dot(r, bn)), 5.0);
            c = vec3(${PAL.paint.c.join(',')})*E*(1.0 - F) + domeRadiance(normalize(wr), 2.5)*F; float g = sat(0.020/fz)*(1.0 - smoothstep(0.5, 1.0, abs(h.z - 0.785)/max(fz, 0.010))) + sat(0.007/fz)*(1.0 - smoothstep(0.5, 1.0, abs(h.z - 0.49)/max(fz, 0.0035))); c *= 1.0 - 0.9*sat(g);
          }
        #endif
        float haze = 0.018 + 0.03*smoothstep(0.45, 0.8, grime);
        c = c*vec3(0.80, 0.83, 0.82)*(1.0 - spot*0.35) + ambient(transpose(mat3(uTruckInv))*uN)*haze*0.5;
        s.emissive = c*mix(0.35, 1.0, edge);`,
    });
    const g = plate(roundRect(m.w, m.h, inside ? 0.020 : 0.024, 0, 0, 8), [], { depth: 0.002, bevel: 0.0008, seg: 1, max: 0.2 });
    const mesh = new THREE.Mesh(g, mat); mesh.matrixAutoUpdate = false; mesh.matrix.copy(m.M); mesh.name = 'mirror' + m.id; return mesh;
  });
  return {
    meshes,
    update() { // orientation the rear camera will use this frame (same formula as the pipeline), as truck space → rear camera space
      const c = ctx.car, cam = ctx.pipeline.rearCam; e.set(-0.02 - c.pitch, c.yaw + Math.PI, 0); m4.makeRotationFromEuler(e).transpose().multiply(ctx.truck.matrixWorld); uRearRot.value.setFromMatrix4(m4);
      const t = Math.tan(cam.fov * Math.PI / 360); uRearTan.value.set(t * cam.aspect, t);
    },
  };
}
