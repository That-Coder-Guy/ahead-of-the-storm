// Cloud shadow map: the fraction of direct sun or moonlight that reaches the ground plane, top-down around the camera.
// Clouds and, near the ground, the rain itself: a low sun does not shine through kilometres of downpour.
// Drawn strip by strip into a back buffer; a finished map replaces the visible one, so a refresh never shows seams.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { DENSITY_GLSL } from './density.js';

const FRAG = SKY_LIB + DENSITY_GLSL + /* glsl */`
uniform vec3 uRect, uL;                             /* rect: centre x,z in render space, size */
void main(){
  vec2 p = uRect.xy + (vUv - 0.5)*uRect.z;
  vec3 q = vec3(p.x + uOrigin.x, 0.0, uStorm.x - p.y), L = vec3(uL.x, uL.y, -uL.z);
  float end = min(15800.0/L.y, 120000.0), t = 380.0/max(L.y, 0.2), tau = 0.0, dist;
  t += 200.0*ign(gl_FragCoord.xy);
  for (int i = 0; i < 56; i++) {
    if (t > end || tau > 24.0) break;
    float sig = cloudSigma(q + L*t, 7.6, 1, dist);
    float dt = max(dist*0.7, 170.0 + t*0.006); if (L.y*t < CU_LOW) dt = min(dt, max(CU_LOW/L.y - t, 170.0)); tau += sig*dt; t += dt;
  }
  /* rain between here and the sun, up to the height of the cloud base. The leading edge keeps some of the evening light
     that slips in under the storm: water scatters most of what it stops almost straight ahead */
  float rainEnd = min(1100.0/L.y, 14000.0), dr = rainEnd/14.0, wet = 0.0, j = ign(gl_FragCoord.xy + 17.0);
  for (int i = 0; i < 14; i++) { float r = (float(i) + j)*dr; wet += stormRain(p + vec2(L.x, -L.z)*r)*smoothstep(SOUTH_X + 1200.0, SOUTH_X + 5200.0, q.x + L.x*r); }
  tau += 2.0*wet*dr*PRECIP_EXT*0.55*mix(0.16, 1.0, smoothstep(700.0, 2300.0, q.z));
  gl_FragColor = vec4(max(exp(-tau*0.5) - 2e-5, 0.0), 0.0, 0.0, 1.0);
}`;

export function createCloudShadow(ctx, shared) {
  const SIZE = 44000, res = ctx.quality.clouds < 0.5 ? 256 : 512, STRIPS = 16;
  const make = () => makeRT(res, res, { format: THREE.RedFormat, type: THREE.HalfFloatType });
  const rts = [make(), make()];
  const uRect = { value: new THREE.Vector3(0, 0, SIZE) }, uL = { value: new THREE.Vector3(0, 1, 0) };
  const pass = new Pass(FRAG, { ...U, ...shared, uRect, uL, tCloudShadow: { value: null } }); pass.material.name = 'sky-shadow';
  let front = 0, strip = 0; const shown = [0, 0], next = [0, 0]; // world centres
  const drawStrip = (i, n) => {
    const rt = rts[1 - front], h = res / n; rt.scissorTest = n > 1; rt.scissor.set(0, i * h, res, h);
    uRect.value.set(next[0] - ctx.origin.x, next[1] - ctx.origin.z, SIZE); pass.render(ctx.renderer, rt);
  };
  const begin = () => {
    next[0] = ctx.camera.position.x + ctx.origin.x; next[1] = ctx.camera.position.z + ctx.origin.z;
    uL.value.copy(U.uKeyDir.value); uL.value.y = Math.max(uL.value.y, 0.05); uL.value.normalize();   // cloudShadow() clamps the same way
  };
  const flip = () => { front ^= 1; shown[0] = next[0]; shown[1] = next[1]; strip = 0; };
  return {
    pass,
    update(all) {
      if (all) { begin(); drawStrip(0, 1); flip(); }
      else { if (strip === 0) begin(); drawStrip(strip, STRIPS); if (++strip === STRIPS) flip(); }
      U.tCloudShadow.value = rts[front].texture;
      U.uCloudShadowRect.value.set(shown[0] - ctx.origin.x, shown[1] - ctx.origin.z, SIZE, 0);
    },
  };
}
