// Point lights seen from far away: yard lights, street lights, aviation beacons. Each is a small sprite at least a
// pixel or two wide whose peak radiance follows intensity / distance², so a farm 10 km off is a faint star.
import * as THREE from 'three';
import { createWorldMaterial } from './shader.js';
import { PHOTOCELL } from './material.js';

/** blink modes */
export const BLINK = { STEADY: 0, FLASH: 1, SLOW: 2 };

export function createLights(ctx, cap = 160) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(12), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(8), 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), c = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute('lA', a); g.setAttribute('lC', c); g.instanceCount = 0;
  const m = createWorldMaterial({
    name: 'props:lights', transparent: true, unlit: true, fog: false, blending: THREE.AdditiveBlending,
    vertexPars: PHOTOCELL + 'attribute vec4 lA, lC; varying vec2 vQ; varying vec3 vL;',
    vertexWorld: /* glsl */`{
      vec3 b = lA.xyz + modelMatrix[3].xyz; vec3 d = b - uCamPos; float L = length(d); vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); float z = max(dot(d, fwd), 0.5), px = 2.0*z/(projectionMatrix[1][1]*uRes.y);
      float sg = max(0.16/px, 0.85); /* sigma of the disc in pixels */ float solid = px*px/(z*z); float I = lA.w; float k = floor(lC.w + 0.5);
      float on = k < 0.5 ? photocell() : k < 1.5 ? smoothstep(0.0, 0.06, fract(uTime/3.0))*(1.0 - smoothstep(0.34, 0.5, fract(uTime/3.0))) : pow(0.5 + 0.5*sin(uTime*2.1), 2.0);
      if (k > 0.5) on *= mix(0.25, 1.0, uNight) ; on *= mix(1.0, 0.25, smoothstep(0.0, 1.2, lum(ambient(vec3(0.,1.,0.)))));
      vec3 T = exp(-uHaze*L - precipTau(uCamPos, b)); vL = lC.rgb*T*on*min(I/(L*L*solid*6.2832*sg*sg), 30.0);
      vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); float h = 3.0*sg*px; if (on < 0.003) h = 0.0;
      wp.xyz = b - normalize(d)*0.4 + (rt*position.x + up*position.y)*h; vQ = position.xy*3.0;
    }`,
    fragmentPars: 'varying vec2 vQ; varying vec3 vL;', surface: 's.emissive = vL*exp(-0.5*dot(vQ, vQ)); if (max(s.emissive.r, s.emissive.b) < 1e-5) discard;',
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; ctx.scene.add(mesh);

  // pool of light on the ground under each nearby yard lamp
  const pg = new THREE.InstancedBufferGeometry(), pp = [], pi = []; const rings = [0, 3, 7, 12, 18, 26, 36, 50], S = 24; for (const r of rings) for (let k = 0; k < S; k++) pp.push(Math.cos(k / S * 6.2832) * r, 0, Math.sin(k / S * 6.2832) * r); for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < S; k++) { const p = i * S + k, q = i * S + (k + 1) % S; pi.push(p, q, p + S, q, q + S, p + S); }
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pp.length), 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pp.length / 3 * 2), 2)); pg.setIndex(pi); const pa = new THREE.InstancedBufferAttribute(new Float32Array(24 * 4), 4); pg.setAttribute('lA', pa); pg.instanceCount = 0;
  const pm = createWorldMaterial({
    name: 'props:lightpool', transparent: true, unlit: true, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexPars: PHOTOCELL + 'attribute vec4 lA; varying vec4 vA; varying float vOn;', vertexWorld: 'vec3 b = lA.xyz + modelMatrix[3].xyz; wp.xyz = vec3(b.x + position.x, 0.0, b.z + position.z); wp.y = groundHeight(wp.xz) + 0.12 + length(uCamPos - wp.xyz)*0.0006; vA = vec4(b, lA.w); vOn = photocell(); if (vOn < 0.01) wp.xyz = b;',
    fragmentPars: 'varying vec4 vA; varying float vOn;', surface: 'vec3 d = vA.xyz - P; float r2 = dot(d, d); float n = texture2D(tNoise, (P.xz + uOrigin.xy)/16.0).r; s.emissive = vec3(0.10, 0.085, 0.03)*(0.5 + n)*vec3(1.0, 0.72, 0.42)/PI*vA.w*vOn*d.y/(r2*sqrt(r2))*(1.0 - smoothstep(30.0, 49.0, length(d.xz)))*exp(-uHaze*length(uCamPos - P));',
  });
  const pools = new THREE.Mesh(pg, pm); pools.frustumCulled = false; pools.renderOrder = 0; ctx.scene.add(pools);

  let n = 0, np = 0, ox = 0, oz = 0; const o = ctx.origin;
  return {
    begin() { n = np = 0; ox = o.x; oz = o.z; },
    add(x, y, z, I, r, gr, b, mode) { if (n >= cap) return; a.setXYZW(n, x - ox, y, z - oz, I); c.setXYZW(n, r, gr, b, mode); n++; },
    pool(x, y, z, I) { if (np >= 24) return; pa.setXYZW(np++, x - ox, y, z - oz, I); },
    end() { g.instanceCount = n; pg.instanceCount = np; mesh.visible = n > 0; pools.visible = np > 0; a.needsUpdate = c.needsUpdate = pa.needsUpdate = true; this.place(); },
    place() { mesh.position.set(ox - o.x, 0, oz - o.z); pools.position.copy(mesh.position); },
  };
}
