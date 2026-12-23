// Falling rain: motion-blurred streaks in three nested boxes that travel with the camera. The boxes wrap, so drops
// stay fixed in the air mass while the truck drives through them.
import * as THREE from 'three';
import { TAIL_LAMP } from '../core/dims.js';
import { FX_VERT_LIB, TRUCK_GLSL, quadGeometry, randoms, fxMaterial, addMesh, PREMULTIPLIED, ORDER, mod } from './common.js';

// size of the box, share of the drops, terminal speed (m/s), drop diameter (m)
const LAYERS = [
  { box: [11, 8, 11], share: 0.12, fall: 9.2, d: 0.0036 },
  { box: [24, 12, 24], share: 0.36, fall: 8.0, d: 0.0032 },
  { box: [64, 22, 64], share: 0.52, fall: 7.2, d: 0.0070 },
];
const COUNT = 24000;

const VERT = FX_VERT_LIB + TRUCK_GLSL + /* glsl */`
attribute vec4 aSeed; attribute float aLayer;
uniform vec3 uBox[3], uOff[3], uVel[3]; uniform float uDia[3], uExposure, uSlant; uniform vec3 uCamVel, uTailLight;
varying vec4 vCol; varying vec2 vQ;
void main(){
  int L = int(aLayer + 0.5); vec3 box = uBox[L];
  vec3 fwd = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  /* shift the box into the view, where the drops are needed */
  vec3 ctr = uCamPos + vec3(fwd.x, 0.12, fwd.z)*box*0.38;
  vec3 rel = mod(aSeed.xyz*box + uOff[L] - ctr, box) - 0.5*box, P = ctr + rel;
  /* every drop has its own slight slant from turbulence */
  vec3 vel = uVel[L] + vec3(aSeed.w - 0.5, 0.0, fract(aSeed.w*7.31) - 0.5)*uSlant;
  vec3 tail = (vel - uCamVel)*uExposure;            /* path relative to the moving eye while the shutter is open */
  vec3 A = P - tail*0.5, B = P + tail*0.5;
  vec3 toCam = uCamPos - P; float dist = length(toCam); vec3 V = -toCam/dist;
  float px = pixelAt(dist), dia = uDia[L]*(0.75 + 0.6*fract(aSeed.w*3.7));
  float width = max(dia, px*1.15);
  vec3 side = cross(normalize(tail + vec3(1e-4)), V); side = normalize(side + vec3(1e-4, 0.0, 0.0));
  vec3 axis = tail + normalize(tail + vec3(1e-4))*width;            /* seen end-on it is still a dot, not nothing */
  float streak = length(tail - V*dot(tail, V));                     /* apparent length */
  vec2 q = position.xy;                                             /* across −1…1, along 0…1 */
#ifdef COVERAGE
  /* one big triangle around the streak, with room for whole pixels (see the fragment shader) */
  q = vec2(q.x*(1.0 + 1.8*px/width), 0.5 + (q.y - 0.5)*(1.0 + min(1.8*px/(streak + 0.2*width), 6.0)));
#endif
  vec3 W = P + axis*(q.y - 0.5) + side*q.x*width*0.5;
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));

  vec3 edge = 1.0 - smoothstep(0.38, 0.5, abs(rel)/box);
  /* A drop covers dia/streak of the exposure. Raised to a gentler power: the eye integrates less than the arithmetic says */
  float cover = pow(clamp(dia/(streak + dia), 0.0, 1.0), 0.62)*(dia/width);
  float near = smoothstep(0.9, 2.6, dist);
  float a = (L == 0 ? 1.15 : L == 1 ? 1.6 : 2.1)*cover*edge.x*edge.y*edge.z*near;
  if (P.y < groundHeight(P.xz) || insideTruck(A) || insideTruck(B) || a < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec4(0.0); return; }

  /* A falling drop is a fish-eye lens: it shows the scene behind it upside down, mostly the brighter sky. */
  vec3 light = domeRadiance(normalize(vec3(V.x, 0.42, V.z)), 5.0)*0.50 + ambient(vec3(0.,1.,0.))*0.62;
  light += flashIrradiance(P, vec3(0.,1.,0.))*0.32;
  light += uKeyColor*cloudShadow(P)*0.035*min(lobe(dot(V, uKeyDir), 0.75), 14.0);
  if (uHeadlight > 0.001) { vec3 L0, L1; vec3 E = headlightAt(P, 0, L0) + headlightAt(P, 1, L1); light += E*(0.40/(1.0 + 0.45*E.r))*E.r/(E.r + 0.10); }
  if (max(uTailLight.x, max(uTailLight.y, uTailLight.z)) > 0.0) {   /* our tail lamps, from behind the lens: no light ahead of them */
    vec3 q = P - uCarPos + uCarFwd*${TAIL_LAMP[2]}, E = vec3(0.0); q.y -= ${TAIL_LAMP[1]}; float b = max(-dot(q, uCarFwd), 0.0), x = dot(q, vec3(-uCarFwd.z, 0.0, uCarFwd.x)), r2 = dot(q, q) - x*x + 0.02;
    for (int i = 0; i < 2; i++) { float d = x + (i == 0 ? ${TAIL_LAMP[0]} : -${TAIL_LAMP[0]}), k = r2 + d*d; E += (vec3(1.0, 0.020, 0.008)*(i == 0 ? uTailLight.x : uTailLight.y) + vec3(1.0, 0.78, 0.54)*uTailLight.z)*(b*b/(k*k)); }
    light += E*((uMirror > 0.5 ? 0.05 : 0.30)/(1.0 + 0.5*E.r));       /* in the coarse picture of the mirrors a lit drop would be a red stick */
  }
  a = min(a, 0.55); vCol = vec4(light*a, a); vQ = q;
}`;
// Blending into a multisampled picture is cheap for pixels covered whole and dear for the rest, and a streak is only a pixel or
// two wide. So with MSAA the triangle is larger than the streak and the share of the pixel it covers is worked out here.
const FRAG = /* glsl */`
varying vec4 vCol; varying vec2 vQ;
void main(){
#ifdef COVERAGE
  vec2 h = 1.0/max(vec2(length(vec2(dFdx(vQ.x), dFdy(vQ.x))), 2.0*length(vec2(dFdx(vQ.y), dFdy(vQ.y)))), 1e-4), c = vec2(vQ.x, vQ.y*2.0 - 1.0)*h;  /* half size and place in pixels */
#endif
  float e = 1.0 - vQ.x*vQ.x; if (min(e, min(vQ.y, 1.0 - vQ.y)) <= 0.0) discard;
#ifdef COVERAGE
  vec2 k = clamp(min(c + 0.5, h) - max(c - 0.5, -h), 0.0, 1.0); e *= k.x*k.y;
#endif
  gl_FragColor = vCol*(e*smoothstep(0.0, 0.3, vQ.y)*smoothstep(1.0, 0.7, vQ.y)*1.35);
}`;

export function createRain(ctx, env) {
  const n = Math.round(COUNT * ctx.quality.rain), layer = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = (i * 0.618034) % 1; layer[i] = r < LAYERS[0].share ? 0 : r < LAYERS[0].share + LAYERS[1].share ? 1 : 2; } // any prefix has the right mix
  const g = quadGeometry(0, { aSeed: [4, randoms(n, 4, 1)], aLayer: [1, layer] });
  const whole = ctx.quality.msaa > 0; if (whole) { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 3, 0, 0, -1, 2, 0]), 3)); g.setIndex([0, 1, 2]); }
  const V = () => LAYERS.map(() => new THREE.Vector3()), u = value => ({ value });
  const un = {
    uBox: u(LAYERS.map(l => new THREE.Vector3(...l.box))), uOff: u(V()), uVel: u(V()), uDia: u(LAYERS.map(l => l.d)),
    uExposure: u(1 / 60), uSlant: u(1), uCamVel: u(new THREE.Vector3()), uTruckInv: env.uTruckInv,
  };
  const mesh = addMesh(ctx, g, fxMaterial('rain', un, VERT, FRAG, { ...PREMULTIPLIED, defines: whole ? { COVERAGE: '' } : {} }), ORDER.RAIN);
  const travelled = LAYERS.map(() => [0, 0, 0]);
  return {
    mesh,
    update(dt) {
      const { storm, car, origin: o } = ctx, rain = storm.rain;
      const d = Math.pow(rain, 0.75) * (1 - 0.35 * storm.hail); g.instanceCount = Math.round(n * Math.min(1, d)); mesh.visible = g.instanceCount > 8;
      if (!mesh.visible) return;
      const gust = 1 + storm.gust * 0.35 * (Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.41 + 1) + 0.4 * Math.sin(ctx.time * 3.1));
      LAYERS.forEach((l, i) => {
        const v = un.uVel.value[i].set(storm.wind[0] * gust * 0.8, -l.fall * (0.78 + 0.25 * rain), storm.wind[1] * gust * 0.8), t = travelled[i];
        t[0] = mod(t[0] + v.x * dt, l.box[0]); t[1] = mod(t[1] + v.y * dt, l.box[1]); t[2] = mod(t[2] + v.z * dt, l.box[2]);
        un.uOff.value[i].set(mod(t[0] - o.x, l.box[0]), t[1], mod(t[2] - o.z, l.box[2]));
      });
      un.uCamVel.value.set(car.vx, car.vy, car.vz); un.uSlant.value = 0.8 + 2.4 * storm.gust;
      un.uExposure.value = 1 / 75 + ctx.U.uNight.value / 90; // a camera (and the eye) opens up at night
    },
  };
}
