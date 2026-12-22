// Fallback sky: real atmosphere plus a flat dark storm deck. Used only when src/sky/index.js is absent or fails.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { ATMOS_GLSL } from './atmosphere.js';
import { Pass, makeRT } from './pass.js';

const DECK = /* glsl */`
float deckCover(vec2 p){ float s = stormS(p); float n = textureLod(tNoise, (p + uOrigin.xy)/8192.0, 0.0).r; s += (n - 0.5)*1500.0; return smoothstep(-300.0, 500.0, s)*(1.0 - smoothstep(23000.0, 30000.0, s))*uStorm.z; }
vec3 skyColor(vec3 d){
  vec3 c = textureLod(tSkyView, dirToUV(d), 0.0).rgb;
  if (d.y > 0.004) { vec2 p = uCamPos.xz + d.xz*(1200.0/d.y); float k = deckCover(p); vec3 amb = textureLod(tSkyView, dirToUV(vec3(0.,1.,0.)), 0.0).rgb + uKeyColor*0.01;
    float n = textureLod(tNoise, (p + uOrigin.xy)/4096.0, 0.0).r; c = mix(c, amb*(0.10 + 0.25*n), k*exp(-length(p - uCamPos.xz)/60000.0)); }
  return c;
}`;

export function createDefaultSky(ctx, domeRT) {
  const { lut } = ctx.atmosphere;
  const dome = new Pass(SKY_LIB + ATMOS_GLSL + DECK + /* glsl */`
    void main(){ vec3 d = uvToDir(vUv); vec3 c;
      if (d.y >= 0.0) c = skyColor(d);
      else { vec3 g = (ambient(vec3(0.,1.,0.)) + uKeyColor*max(uKeyDir.y, 0.0)*cloudShadow(vec3(uCamPos.x, 0., uCamPos.z))/PI)*vec3(0.10,0.12,0.05); c = mix(skyColor(normalize(vec3(d.x, 0.01, d.z))), g, smoothstep(0.0, -0.12, d.y)); }
      gl_FragColor = vec4(min(c, 200.0), 1.0); }`, { ...U, ...lut, tDome: { value: null } });
  const shadowRT = makeRT(128, 128, { type: THREE.HalfFloatType });
  const shadow = new Pass(SKY_LIB + DECK + `void main(){ vec2 p = uCloudShadowRect.xy + (vUv - 0.5)*uCloudShadowRect.z; p += uKeyDir.xz*(1500.0/max(uKeyDir.y, 0.08)); gl_FragColor = vec4(1.0 - 0.985*deckCover(p)); }`, { ...U, tCloudShadow: { value: null } });
  const background = new THREE.ShaderMaterial({
    name: 'sky-default', uniforms: { ...U, ...lut }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vec4 v = inverse(projectionMatrix)*vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix))*(v.xyz/v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: SKY_LIB + ATMOS_GLSL + DECK + /* glsl */`varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 c = d.y > 0.0 ? skyColor(d) : hazeColor(d);
        if (d.y > 0.0) { float k = dot(d, uSunDir); c += smoothstep(0.999985, 0.99999, k)*2500.0*lightAt(0.45, uSunDir)*(1.0 - deckCover(uCamPos.xz + d.xz*(1200.0/max(d.y, 0.004)))); }
        gl_FragColor = vec4(min(c, 4000.0), 1.0); }`,
  });
  return {
    background,
    render() {
      U.tCloudShadow.value = shadowRT.texture;
      U.uCloudShadowRect.value.set(ctx.camera.position.x, ctx.camera.position.z, 40000, 0);
      shadow.render(ctx.renderer, shadowRT);
      dome.render(ctx.renderer, domeRT);
    },
  };
}
