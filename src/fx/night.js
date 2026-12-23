// Insects caught in the headlights on calm, dry June nights.
import * as THREE from 'three';
import { LAYER } from '../core/pipeline.js';
import { FX_VERT_LIB, TRUCK_GLSL, quadGeometry, randoms, fxMaterial, addMesh, PREMULTIPLIED, ORDER, mod, sstep } from './common.js';

const BOX = [18, 1.35, 46], COUNT = 150;
const VERT = FX_VERT_LIB + TRUCK_GLSL + /* glsl */`
attribute vec4 aSeed; uniform vec3 uOff, uCamVel; uniform float uAmount; varying vec4 vCol; varying vec2 vQ; varying float vSeed;
void main(){
  vec3 box = vec3(${BOX.map(v => v.toFixed(1)).join(',')}), ctr = vec3(uCamPos.x + uCarFwd.x*17.0, 0.0, uCamPos.z + uCarFwd.z*17.0);
  /* erratic flight: sums of slow loops, with the velocity to match */
  vec4 f = 1.3 + 3.2*aSeed.yzwx, ph = aSeed.zwxy*40.0 + uTime*f; vec3 w = vec3(sin(ph.x), 0.5*sin(ph.y), cos(ph.z))*0.45 + 0.12*vec3(sin(ph.w*2.7), cos(ph.x*3.1), sin(ph.y*2.9));
  vec3 vel = vec3(cos(ph.x)*f.x, 0.5*cos(ph.y)*f.y, -sin(ph.z)*f.z)*0.45;
  vec3 rel = mod(aSeed.xyz*box + uOff + w - ctr, box) - 0.5*box; vec3 P = ctr + rel; P.y = groundHeight(P.xz) + 0.12 + aSeed.y*box.y;
  vec3 V = P - uCamPos; float dist = length(V); V /= dist; vec3 tail = (vel - uCamVel)/200.0; tail -= V*dot(tail, V);
  float dia = 0.004 + 0.007*aSeed.w*aSeed.w, px = pixelAt(dist), d = max(dia, 1.2*px), L = length(tail); vec3 ax = L > 1e-5 ? tail/L : vec3(0.,1.,0.);
  vec3 W = P + normalize(cross(ax, V))*position.x*d*0.5 + ax*(position.y - 0.5)*(L + d);
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));
  vec3 L0, L1, E = headlightAt(P, 0, L0) + headlightAt(P, 1, L1); vec3 e = 1.0 - smoothstep(0.38, 0.5, abs(rel)/box);
  vec3 hd = P - uHeadPos[0]; float beam = E.r*(dot(hd, hd) + 1.0)/uLamp.r; E *= smoothstep(0.10, 0.40, beam);   /* only inside the beam proper: the stray light around it is too weak to show an insect */
  float flicker = 0.55 + 0.45*sin(uTime*170.0 + aSeed.w*60.0), a = uAmount*e.x*e.z*min(1.0, dia*dia/(d*d)*3.0)*pow(d/(L + d), 0.45)*smoothstep(1.4, 3.5, dist);
  if (a < 0.002 || insideTruck(P)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  a *= smoothstep(0.015, 0.06, E.r); if (a < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vCol = vec4(E*0.16*flicker*a, a); vQ = position.xy; vSeed = aSeed.w;
}`;
const FRAG = /* glsl */`varying vec4 vCol; varying vec2 vQ; varying float vSeed;
void main(){ /* wings catch the light in beats along the smear, and it tapers at both ends */
  float beat = 0.45 + 0.55*pow(0.5 + 0.5*sin(vQ.y*(5.0 + 9.0*vSeed) + vSeed*40.0), 1.5), taper = clamp(4.0*vQ.y*(1.0 - vQ.y), 0.0, 1.0);
  gl_FragColor = vCol*max(1.0 - vQ.x*vQ.x/max(taper, 0.05), 0.0)*taper*beat;
}`;

export function createInsects(ctx, env) {
  const u = value => ({ value }), un = { uOff: u(new THREE.Vector3()), uCamVel: u(new THREE.Vector3()), uAmount: u(0), uTruckInv: env.uTruckInv }, n = Math.round(COUNT * ctx.quality.rain);
  const mesh = addMesh(ctx, quadGeometry(n, { aSeed: [4, randoms(n, 4, 60)] }), fxMaterial('insects', un, VERT, FRAG, PREMULTIPLIED), ORDER.INSECT); mesh.layers.set(LAYER.NO_MIRROR);
  const d = [0, 0];
  return {
    update(dt) {
      const { storm, car, origin: o } = ctx, w = storm.wind;
      un.uAmount.value = ctx.U.uNight.value * Math.min(1, ctx.U.uHeadlight.value) * (1 - sstep(6, 9, Math.hypot(w[0], w[1]))) * (1 - sstep(0.02, 0.3, storm.wet)) * 0.9;
      mesh.visible = un.uAmount.value > 0.02; if (!mesh.visible) return;
      d[0] += w[0] * dt * 0.3; d[1] += w[1] * dt * 0.3; un.uOff.value.set(mod(d[0] - o.x, BOX[0]), 0, mod(d[1] - o.z, BOX[2])); un.uCamVel.value.set(car.vx, car.vy, car.vz);
    },
  };
}
