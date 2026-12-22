// The night sky as points: the bright stars of a June night over Nebraska where they really are, and a few thousand
// faint ones scattered with a realistic magnitude distribution. Occluded by the marched clouds.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { hash } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { siderealAngle } from '../core/astro.js';

const LAT = 41.2 * Math.PI / 180;
// right ascension (h), declination (deg), magnitude, colour index B−V
const BRIGHT = [
  14.26, 19.18, -0.05, 1.23, 18.62, 38.78, 0.03, 0.0, 19.85, 8.87, 0.76, 0.22, 20.69, 45.28, 1.25, 0.09, 16.49, -26.43, 1.06, 1.83, 13.42, -11.16, 0.98, -0.23,
  10.14, 11.97, 1.36, -0.11, 11.06, 61.75, 1.79, 1.07, 11.03, 56.38, 2.37, -0.02, 11.90, 53.69, 2.44, 0.0, 12.26, 57.03, 3.31, 0.08, 12.90, 55.96, 1.77, -0.02, 13.40, 54.93, 2.23, 0.02, 13.79, 49.31, 1.86, -0.19,
  2.53, 89.26, 1.98, 0.6, 14.85, 74.16, 2.08, 1.47, 15.35, 71.83, 3.0, 0.05, 15.58, 26.71, 2.23, -0.02, 17.58, 12.56, 2.07, 0.15, 17.94, 51.49, 2.23, 1.52, 17.51, 52.30, 2.79, 0.98,
  20.37, 40.26, 2.23, 0.67, 19.51, 27.96, 3.08, 1.13, 19.75, 45.13, 2.87, -0.03, 20.77, 33.97, 2.48, 1.03, 19.77, 10.61, 2.72, 1.52, 19.92, 6.41, 3.71, 0.86, 18.98, 32.69, 3.24, -0.05, 18.83, 33.36, 3.45, 0.0,
  16.0, -22.62, 2.32, -0.12, 16.09, -19.81, 2.62, -0.07, 15.98, -26.11, 2.89, -0.19, 16.60, -28.22, 2.82, -0.25, 16.84, -34.29, 2.29, 1.15, 17.56, -37.10, 1.63, -0.22, 17.62, -43.0, 1.87, 0.4, 17.71, -39.03, 2.41, -0.22,
  18.40, -34.38, 1.85, -0.03, 18.92, -26.30, 2.02, -0.22, 19.04, -29.88, 2.6, 0.08, 18.35, -29.83, 2.7, 1.38, 18.47, -25.42, 2.81, 1.04, 18.76, -26.99, 3.17, -0.11, 19.12, -27.67, 3.32, 1.19, 18.10, -30.42, 2.99, 1.0,
  14.75, 27.07, 2.37, 0.97, 13.91, 18.40, 2.68, 0.58, 14.53, 38.31, 3.03, 0.19, 15.03, 40.39, 3.5, 0.97, 15.26, 33.31, 3.47, 0.95, 16.69, 31.60, 2.81, 0.65, 16.50, 21.49, 2.77, 0.94, 16.71, 38.92, 3.53, 0.92, 17.0, 30.93, 3.92, -0.01, 17.25, 24.84, 3.14, 0.08,
  11.82, 14.57, 2.14, 0.09, 10.33, 19.84, 2.08, 1.15, 11.24, 20.52, 2.56, 0.12, 11.24, 15.43, 3.34, -0.01, 12.93, 38.32, 2.9, -0.12, 13.04, 10.96, 2.83, 0.94, 12.69, -1.45, 2.74, 0.36, 12.26, -17.54, 2.59, -0.11, 12.57, -23.40, 2.65, 0.89, 12.50, -16.52, 2.95, -0.05, 12.17, -22.62, 3.0, 1.33,
  15.28, -9.38, 2.61, -0.11, 14.85, -16.04, 2.75, 0.15, 15.74, 6.43, 2.63, 1.17, 16.24, -3.69, 2.73, 1.58, 16.62, -10.57, 2.56, 0.02, 17.17, -15.72, 2.43, 0.06, 22.10, 58.2, 3.4, 0.4, 21.31, 62.59, 2.44, 0.22, 21.48, 70.56, 3.23, -0.22, 0.15, 59.15, 2.27, 0.34, 0.68, 56.54, 2.23, 1.17, 0.95, 60.72, 2.47, -0.15, 1.43, 60.24, 2.68, 0.13,
  23.08, 15.21, 2.49, -0.04, 23.06, 28.08, 2.42, 1.67, 0.22, 15.18, 2.83, -0.23, 0.14, 29.09, 2.06, -0.11, 21.74, 9.88, 2.39, 1.53, 1.16, 35.62, 2.05, 1.58, 22.96, -29.62, 1.16, 0.09, 5.28, 46.0, 0.08, 0.8, 7.58, 31.89, 1.58, 0.03, 7.76, 28.03, 1.14, 1.0, 7.66, 5.22, 0.34, 0.42, 9.46, -8.66, 1.98, 1.44, 3.41, 49.86, 1.79, 0.48, 3.14, 40.96, 2.12, -0.05,
];

export function createStars(ctx, bg) {
  const pos = [], att = []; // celestial direction; magnitude, B−V, twinkle phase
  const put = (ra, dec, mag, bv) => { const c = Math.cos(dec); pos.push(c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec)); att.push(mag, bv, hash(pos.length, 77)); };
  for (let i = 0; i < BRIGHT.length; i += 4) put(BRIGHT[i] * Math.PI / 12, BRIGHT[i + 1] * Math.PI / 180, BRIGHT[i + 2], BRIGHT[i + 3]);
  const N = ctx.quality.clouds < 0.5 ? 4000 : 9000;
  for (let i = 0; i < N; i++) {
    const mag = Math.max(2.9, 6.9 + Math.log10(hash(i, 1) + 1e-6) / 0.50);
    put(hash(i, 2) * 6.283185, Math.asin(hash(i, 3) * 2 - 1), mag, -0.1 + 1.5 * hash(i, 4) ** 1.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('star', new THREE.Float32BufferAttribute(att, 3));
  const m = new THREE.ShaderMaterial({
    name: 'sky-stars', uniforms: { ...U, tClouds: bg.own.tClouds, uCelestial: bg.own.uCelestial }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false,
    vertexShader: SKY_LIB + /* glsl */`attribute vec3 star; uniform mat3 uCelestial; varying vec3 vC; varying float vR;
      void main(){ vec3 d = uCelestial*position; vec4 p = projectionMatrix*vec4(mat3(viewMatrix)*d, 1.0); gl_Position = d.y < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, p.w*0.99999, p.w);
        float am = 1.0/(d.y + 0.06), mag = star.x + 0.17*am; float px = max(uRes.y/900.0, 1.0);
        float tw = 1.0 + 0.30*min(am*0.14, 1.0)*sin(uTime*(7.0 + 9.0*star.z) + star.z*90.0);
        float f = pow(10.0, -0.4*mag)*tw; vR = 0.78;                                         /* a star is a point: the core is a pixel at any resolution */
        vec3 tint = star.y < 0.4 ? mix(vec3(0.72, 0.83, 1.25), vec3(1.0, 1.0, 1.02), clamp((star.y + 0.2)/0.6, 0.0, 1.0)) : mix(vec3(1.0, 1.0, 1.02), vec3(1.30, 0.86, 0.52), clamp((star.y - 0.4)/1.1, 0.0, 1.0));
        vC = tint*(pow(f, 0.62)*0.21 + 0.0016)*mix(1.0, px, 0.7)*uNight*uNight*exp(-vec3(0.10, 0.16, 0.3)*(am - 1.0)); gl_PointSize = 7.0; }`,
    fragmentShader: SKY_LIB + /* glsl */`uniform sampler2D tClouds; varying vec3 vC; varying float vR;
      void main(){ vec2 q = (gl_PointCoord - 0.5)*7.0; float r2 = dot(q, q); float T = textureLod(tClouds, gl_FragCoord.xy/uRes, 0.0).a;
        gl_FragColor = vec4(vC*(exp(-r2/(vR*vR)*0.9) + 0.010*exp(-r2*0.35))*T*T, 0.0); }`,
  });
  const mesh = new THREE.Points(g, m); mesh.frustumCulled = false; mesh.renderOrder = -999; mesh.layers.set(LAYER.NO_MIRROR); ctx.scene.add(mesh);
  const sl = Math.sin(LAT), cl = Math.cos(LAT);
  return {
    update() {
      const a = siderealAngle(ctx.state.time), c = Math.cos(a), s = Math.sin(a);
      // equatorial → horizon frame (x north, y up, z east) for local sidereal angle a
      bg.own.uCelestial.value.set(-sl * c, -sl * s, cl, cl * c, cl * s, sl, -s, c, 0);
      mesh.visible = U.uNight.value > 0.02;
    },
  };
}
