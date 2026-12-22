// Soft volumetric weather near the ground: the gust front's rolling dust wall, curtains of rain sweeping over the
// road, headlight beams in the rain and fog wisps after it.
//
// The exterior scene has no depth texture to read, so the ray march is cut into slabs of view depth ("slices").
// They are marched into a small atlas before the scene is drawn, then composited as screen-filling quads that sit at
// the near depth of their slab and are depth tested: a power pole at 60 m hides the slabs behind it and wears the ones
// in front of it.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';
import { fxMaterial, addMesh, PREMULTIPLIED, ORDER, LOBE_GLSL, mod, sstep } from './common.js';

const SLICES = 8, COLS = 4, ROWS = 2;
const NEAR_CUTS = [0.65, 9, 20, 38, 70, 130, 260, 560, 2000];
const DUST_TOP = 360, FRONT_LEAD = 440;             // tallest dust; how far ahead (m) of the gust front the wall can reach
const CURTAIN = 160, CURTAIN_Y = 96, FOG_CELL = 256;  // the drifting noise repeats after this many metres

const MARCH = SKY_LIB + LOBE_GLSL + /* glsl */`
uniform sampler3D tNoise3;
uniform vec3 uCam, uRight, uUp, uFwd;               /* right and up are scaled by tan(half fov) */
uniform vec4 uRect;                                 /* NDC rectangle covered by a tile: min, max */
uniform vec2 uTiles; uniform float uCuts[${SLICES + 1}];
uniform vec4 uAmount;                               /* dust, rain, fog, frame jitter */
uniform vec3 uCurtainOff, uFogOff;

/* ---- dust density (1/m). q: x north, y above ground, z = metres behind the front. */
float dustDensity(vec3 q, bool fine, out float crease){
  crease = 1.0;
  float t = uStorm.w;
  /* the head rolls: air rises up the leading face and is thrown back over the top */
  vec3 a = vec3(q.x + 2.0*t, q.y - 5.0*t, q.z)/vec3(640.0, 420.0, 640.0);
  vec2 lo = textureLod(tNoise3, a + vec3(0.13, 0.4, 0.0), 0.0).rg;
  float lobes = textureLod(tNoise, vec2(q.x/2600.0, 0.37 + t*0.0006), 0.0).r;
  float e = q.z + ${FRONT_LEAD}.0 - 120.0 - (lobes - 0.5)*330.0 + (lo.r - 0.5)*300.0 + (lo.g - 0.45)*150.0;
  float top = (95.0 + 190.0*lobes + 170.0*(lo.g - 0.4))*mix(1.0, 0.42, smoothstep(150.0, 1100.0, e));
  e -= max(q.y - top*0.45, 0.0)*0.9;                /* the top leans back */
  if (e < 0.0 || q.y > top) return 0.0;
  float d = smoothstep(0.0, 60.0, e)*(1.0 - smoothstep(0.45*top, top, q.y))*(1.0 - smoothstep(420.0, 1650.0, e));
  if (fine) {
    vec2 hi = textureLod(tNoise3, vec3(q.x + 3.0*t, q.y - 9.0*t, q.z)/vec3(150.0, 110.0, 150.0), 0.0).rg;
    float b = hi.g*0.62 + hi.r*0.38; crease = smoothstep(0.25, 0.68, b);
    d *= smoothstep(0.30, 0.62, b + d*0.45);
  }
  return d*0.0100*(0.35 + 1.3*lo.r);
}

/* ---- drifting water: rain curtains (thick sheets seen as veils) and ground fog */
float curtainDensity(vec3 p, float h){
  vec3 q = vec3(p.x, h, p.z) + uCurtainOff;
  float n = textureLod(tNoise3, q/vec3(${CURTAIN}.0, ${CURTAIN_Y}.0, ${CURTAIN}.0), 0.0).r*0.62 + textureLod(tNoise3, q.zxy/vec3(${CURTAIN / 4}.0, ${CURTAIN / 4}.0, ${CURTAIN_Y}.0), 0.0).r*0.38;
  float sheet = smoothstep(0.47, 0.70, n);
  return uAmount.y*(0.026*sheet + 0.012*exp(-max(h, 0.0)/0.9))*exp(-max(h, 0.0)/70.0);
}
float fogDensity(vec3 p, float h){
  vec3 q = vec3(p.x, h*4.0, p.z) + uFogOff;
  float n = textureLod(tNoise3, q/vec3(${FOG_CELL}.0, 160.0, ${FOG_CELL}.0), 0.0).r;
  float n2 = textureLod(tNoise3, q.zxy/vec3(${FOG_CELL / 4}.0, ${FOG_CELL / 4}.0, 40.0), 0.0).r;
  return uAmount.z*0.016*smoothstep(0.46, 0.74, n*0.72 + n2*0.28)*exp(-max(h, 0.0)/5.0);
}

void main(){
  vec2 g = vUv*uTiles; vec2 cell = floor(g); int i = int(cell.x + cell.y*uTiles.x + 0.5);
  vec2 ndc = mix(uRect.xy, uRect.zw, fract(g));
  vec3 d = uFwd + ndc.x*uRight + ndc.y*uUp; float len = length(d); vec3 dir = d/len;
  float a = uCuts[i], b = uCuts[i + 1];
  gl_FragColor = vec4(0.0);
  bool wetAir = uAmount.y + uAmount.z > 0.001;
  /* clip to the storm slab (when only dust is about), to the top of the layer and to the ground */
  if (!wetAir) {
    float s0 = stormS(uCam.xz), k = abs(d.z) < 1e-4 ? 1e-4 : -d.z;    /* s = s0 + k t */
    float ta = (-${FRONT_LEAD}.0 - s0)/k, tb = (1900.0 - s0)/k;
    a = max(a, min(ta, tb)); b = min(b, max(ta, tb));
  }
  float gc = terrainHeight(uCam.xz), top = gc + 14.0 + (uAmount.x > 0.001 ? ${DUST_TOP}.0 : 60.0);
  if (d.y > 1e-4) b = min(b, (top - uCam.y)/d.y); else if (uCam.y > top) a = max(a, (uCam.y - top)/max(-d.y, 1e-4));
  if (a > 250.0) { if (uCam.y + d.y*a < terrainHeight(uCam.xz + d.xz*a) - 5.0) return; }   /* far away the depth test does the exact clipping */
  else if (d.y < -1e-4) { float t = max(uCam.y - gc, 0.5)/-d.y; t = max((uCam.y - terrainHeight(uCam.xz + d.xz*min(t, b)))/-d.y, 0.0); b = min(b, t*mix(1.0, 1.5, smoothstep(150.0, 700.0, t)) + 0.5); }
  b = min(b, a + 2600.0/len);
  if (b <= a) return;
  float gy = terrainHeight(uCam.xz + d.xz*(a + b)*0.5);

  float j = fract(ign(gl_FragCoord.xy) + uAmount.w);
  float dt = (b - a)/float(STEPS), ds = dt*len;
  float mu = dot(dir, uKeyDir);
  vec3 up = ambient(vec3(0.,1.,0.)), back = ambient(normalize(vec3(-dir.x, 0.05, -dir.z)));
  vec3 mid = uCam + d*mix(a, b, 0.5);
  /* light that has bounced about inside thick dust loses much of its own colour; the dust's takes over */
  up = mix(vec3(lum(up)), up, 0.6); back = mix(vec3(lum(back)), back, 0.6); vec3 sun = mix(vec3(lum(uKeyColor)), uKeyColor, 0.65);
  float under = cloudShadow(mid), roof = mix(0.76, 1.0, under);    /* the shelf overhead hides half the sky from the dust */
  vec3 key = uKeyColor*under, flash = flashIrradiance(mid, vec3(0.,1.,0.));
  /* where most light comes from: the sun if it reaches the dust, otherwise the open sky ahead of the storm */
  vec3 L3 = normalize(mix(vec3(0.15, 0.75, 0.65), vec3(uKeyDir.x, max(uKeyDir.y, 0.15), uKeyDir.z), sat(lum(key)/(lum(key) + 4.0*lum(up) + 1e-6))));
  vec3 hazeCol = mix(hazeColor(dir), up, 0.75);     /* the wall stands in front of the bright horizon the dome knows about */
  vec3 rainCol = wetAir ? precipColor(dir)*1.06 : vec3(0.0);
  vec3 acc = vec3(0.0); float T = 1.0, sDist = 0.0, w = 0.0;
  for (int n = 0; n < STEPS; n++) {
    float t = a + (float(n) + j)*dt; vec3 p = uCam + d*t; float h = p.y - gy;
    float sd = 0.0, sr = 0.0, sf = 0.0; vec3 e = vec3(0.0);
    if (uAmount.x > 0.001) {
      vec3 q = vec3(p.x + uOrigin.x, h, stormS(p.xz)); float cr, cr1;
      sd = uAmount.x*dustDensity(q, true, cr);
      if (a < 250.0) { float v = textureLod(tNoise3, (p + uCurtainOff).zyx/vec3(53.3333, 48.0, 40.0), 0.0).r; sd *= 0.12 + 1.75*smoothstep(0.34, 0.68, v); } /* gusts streaming past */
      if (sd > 1e-6) {
        /* light: directional derivative of density towards the sun gives the billows their shape */
        float d1 = uAmount.x*dustDensity(q + vec3(L3.x, L3.y, -L3.z)*45.0, true, cr1);
        float shade = exp(-d1*170.0)*(0.45 + 0.55*cr), ao = mix(0.68, 1.0, smoothstep(0.0, 150.0, h));
        e += sd*vec3(0.73, 0.52, 0.31)*((up*0.70 + back*0.55)*roof*ao*(0.42 + 0.72*shade) + sun*cloudShadow(p)*(0.10 + 0.40*shade)*(0.55 + 0.16*min(lobe(mu, 0.55), 5.0)) + flash*0.085*(0.25 + 1.0*shade));
      }
    }
    if (wetAir) {
      sr = curtainDensity(p, h); sf = uAmount.z > 0.001 ? fogDensity(p, h) : 0.0;
      e += (sr + sf)*(rainCol + key*0.10*min(lobe(mu, 0.7), 8.0) + flash*0.12);
    }
    float ext = sd + sr + sf, Ts = exp(-ext*ds), k = T*(1.0 - Ts)/max(ext, 1e-7);
    if (ext < 1e-6) k = T*ds;
    acc += e*k; sDist += t*len*k*ext; w += k*ext; T *= Ts;
  }
  /* the headlight beams: water or dust already in the air scatters them back. Sharp-edged, so sampled more finely */
  if (uHeadlight > 0.001 && a < 70.0) {
    float m = uAmount.y*0.0065 + uAmount.z*0.004 + w/max(b - a, 0.1)/len*0.6, dq = (b - a)/8.0; vec3 E = vec3(0.0), L0, L1;
    for (int n = 0; n < 8; n++) { vec3 p = uCam + d*(a + (float(n) + j)*dq); vec3 e = headlightAt(p, 0, L0) + headlightAt(p, 1, L1); E += e*e.r/(e.r + 0.25); }   /* stray light outside the beam is too weak to matter */
    acc += E*dq*len*m*0.06;
  }
  /* air between us and it. Rain attenuation only matters when the wall is seen from behind, through the storm */
  if (w > 1e-4) {
    float L = sDist/w; vec3 Th = exp(-uHaze*L); vec3 P = uCam + dir*L;
    acc = acc*Th + hazeCol*(1.0 - Th)*(1.0 - T);
    float tau = L > 150.0 ? precipTau(uCam, P) : 0.0; if (tau > 0.001) { float k = exp(-tau); acc = acc*k; T = 1.0 - (1.0 - T)*k; }
  }
  gl_FragColor = vec4(acc, 1.0 - T);
}`;

// 3×3 tent inside each tile: dissolves the sampling dither
const BLUR = /* glsl */`uniform sampler2D tSrc; uniform vec2 uTiles;
void main(){
  vec2 px = 1.0/vec2(textureSize(tSrc, 0)), c = floor(vUv*uTiles)/uTiles, lo = c + 0.5*px, hi = c + 1.0/uTiles - 0.5*px; vec4 s = vec4(0.0);
  for (int j = -1; j <= 1; j += 2) for (int i = -1; i <= 1; i += 2) s += textureLod(tSrc, clamp(vUv + vec2(float(i), float(j))*0.75*px, lo, hi), 0.0);
  gl_FragColor = s*0.25;
}`;

export function createVolume(ctx, noise3) {
  const q = ctx.quality.clouds, u = value => ({ value });
  const TW = q < 0.5 ? 256 : q < 0.9 ? 384 : 480, TH = Math.round(TW * 0.5625);
  const amount = u(new THREE.Vector4()), rearAmount = u(new THREE.Vector4()), curtainOff = u(new THREE.Vector3()), fogOff = u(new THREE.Vector3());
  const makeView = (w, h, steps, amount) => {
    const un = {
      ...U, tNoise3: u(noise3), uCam: u(new THREE.Vector3()), uRight: u(new THREE.Vector3()), uUp: u(new THREE.Vector3()), uFwd: u(new THREE.Vector3()),
      uRect: u(new THREE.Vector4(-1, -1, 1, 1)), uTiles: u(new THREE.Vector2(COLS, ROWS)), uCuts: u(new Array(SLICES + 1).fill(1)),
      uAmount: amount, uCurtainOff: curtainOff, uFogOff: fogOff,
    };
    const src = MARCH, raw = makeRT(w * COLS, h * ROWS);
    return { un, count: SLICES, rt: makeRT(w * COLS, h * ROWS), raw, blur: new Pass(BLUR, { tSrc: u(raw.texture), uTiles: un.uTiles }), near: new Pass(src, un, { defines: { STEPS: steps } }), far: new Pass(src, un, { defines: { STEPS: 26 } }) };
  };
  const main = makeView(TW, TH, q < 0.5 ? 3 : 4, amount), rear = makeView(192, 48, 3, rearAmount);

  // ---- compositing quads
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aSlice', new THREE.InstancedBufferAttribute(new Float32Array(SLICES).map((_, i) => SLICES - 1 - i), 1)); // far to near
  g.instanceCount = SLICES;
  const cu = v => ({ a: u(v.rt.texture), r: v.un.uRect, t: v.un.uTiles, c: v.un.uCuts });
  const M = cu(main), R = cu(rear), counts = u(new THREE.Vector2(8, 8));
  const mat = fxMaterial('volume', { tMain: M.a, tRearV: R.a, uRectM: M.r, uRectR: R.r, uTilesM: M.t, uTilesR: R.t, uCutsM: M.c, uCutsR: R.c, uCounts: counts }, /* glsl */`
    attribute float aSlice; uniform float uMirror; uniform vec4 uRectM, uRectR; uniform vec2 uTilesM, uTilesR, uCounts; uniform float uCutsM[${SLICES + 1}], uCutsR[${SLICES + 1}];
    varying vec2 vUvT; varying vec4 vClamp;
    void main(){
      bool m = uMirror > 0.5; vec4 r = m ? uRectR : uRectM; vec2 tiles = m ? uTilesR : uTilesM; int i = int(aSlice + 0.5);
      float D = m ? uCutsR[i] : uCutsM[i]; vec4 c = projectionMatrix*vec4(0.0, 0.0, -max(D, 0.64), 1.0);
      vec2 cell = vec2(mod(aSlice, tiles.x), floor(aSlice/tiles.x + 0.001)); vUvT = (cell + position.xy)/tiles;
      vClamp = vec4(cell/tiles, (cell + 1.0)/tiles);
      gl_Position = vec4(mix(r.xy, r.zw, position.xy), c.z/c.w, 1.0);
      if (aSlice > (m ? uCounts.y : uCounts.x) - 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`, /* glsl */`
    uniform sampler2D tMain, tRearV; uniform float uMirror; varying vec2 vUvT; varying vec4 vClamp;
    void main(){
      vec2 px = 0.5/vec2(textureSize(tMain, 0));
      vec4 c = uMirror > 0.5 ? textureLod(tRearV, clamp(vUvT, vClamp.xy + 0.5/vec2(textureSize(tRearV, 0)), vClamp.zw - 0.5/vec2(textureSize(tRearV, 0))), 0.0) : textureLod(tMain, clamp(vUvT, vClamp.xy + px, vClamp.zw - px), 0.0);
      gl_FragColor = c;
    }`, PREMULTIPLIED);
  const mesh = addMesh(ctx, g, mat, ORDER.VOLUME); mesh.visible = false;

  // ---- per-view setup
  function aim(v, cam, tanY, aspect, pitch, moist) {
    const e = cam.matrixWorld.elements, un = v.un, tx = tanY * aspect;
    un.uCam.value.copy(cam.position); un.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(tx); un.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(tanY); un.uFwd.value.set(-e[8], -e[9], -e[10]);
    const s = U.uStorm.value.x - cam.position.z, gap = Math.max(-FRONT_LEAD - s, s - 1900); // distance to the slab of dust
    const far = !moist && gap > 260, cuts = un.uCuts.value, r = un.uRect.value;
    if (far) {
      const el = Math.atan(DUST_TOP / gap); // elevation of the highest dust → only that band of the screen is marched
      r.set(-1, Math.max(-1, Math.tan(-pitch - 0.05) / tanY - 0.25), 1, Math.min(1, Math.tan(Math.min(1.3, el - pitch)) / tanY * 1.35 + 0.12));
      if (r.w <= r.y) return 0;
      const fz = Math.abs(e[10]) + tx * Math.abs(e[2]) + tanY * Math.abs(e[6]); cuts[0] = Math.max(0.65, 0.9 * gap / fz); // nearest view depth of the wall on screen
      cuts[1] = 60000; un.uTiles.value.set(1, 1); v.count = 1; v.pass = v.far;
    } else { r.set(-1, -1, 1, 1); NEAR_CUTS.forEach((c, i) => { cuts[i] = c; }); un.uTiles.value.set(COLS, ROWS); v.count = SLICES; v.pass = v.near; }
    return v.count;
  }
  const drift = new THREE.Vector3(), save = new THREE.Vector3();

  return {
    update(dt, env) {
      const { storm, car, camera, pipeline } = ctx, o = ctx.origin, w = storm.wind;
      // the wall exists wherever the front is within sight; it settles once rain has washed the air
      const s = storm.s, dust = storm.strength * sstep(-9000, -5500, s) * (1 - sstep(2600, 4200, s)) * env.dry;
      const rain = storm.rain > 0.02 ? storm.rain : 0, fog = env.fog > 0.02 ? env.fog : 0;
      amount.value.set(dust > 0.02 ? dust : 0, rain, fog, ctx.test ? 0 : (ctx.frame * 0.618034) % 1);
      rearAmount.value.copy(amount.value); rearAmount.value.y *= 0.55; // the mirror looks at the bright side of the sky: full curtains would leave nothing but a glowing panel
      mesh.visible = amount.value.x + rain + fog > 0; if (!mesh.visible) return;
      drift.x += w[0] * dt; drift.z += w[1] * dt; drift.y -= 5.5 * dt * rain;
      curtainOff.value.set(mod(o.x - drift.x, CURTAIN), mod(-drift.y, CURTAIN_Y), mod(o.z - drift.z, CURTAIN));
      fogOff.value.set(mod(o.x - drift.x * 0.5, FOG_CELL), ctx.time * 0.15, mod(o.z - drift.z * 0.5, FOG_CELL));
      const moist = rain + fog > 0;
      const fwdY = -camera.matrixWorld.elements[9]; const n = aim(main, camera, Math.tan(camera.fov * Math.PI / 360), camera.aspect, Math.asin(fwdY), moist);
      const rc = pipeline.rearCam; // same pose the pipeline will give it this frame
      rc.position.set(car.x - o.x, car.y + 1.62, car.z - o.z).addScaledVector(U.uCarFwd.value, -0.4); rc.rotation.set(-0.02 - car.pitch, car.yaw + Math.PI, 0, 'YXZ'); rc.updateMatrixWorld();
      const m = aim(rear, rc, Math.tan(rc.fov * Math.PI / 360), rc.aspect, -0.02 - car.pitch, moist);
      counts.value.set(n, m); save.copy(U.uCamPos.value);
      for (const [v, on, cam] of [[main, n, camera], [rear, m, rc]]) if (on) { U.uCamPos.value.copy(cam.position); v.pass.render(ctx.renderer, v.raw); v.blur.render(ctx.renderer, v.rt); }
      U.uCamPos.value.copy(save);
    },
    prewarm() { for (const v of [main, rear]) { v.near.render(ctx.renderer, v.raw); v.far.render(ctx.renderer, v.raw); v.blur.render(ctx.renderer, v.rt); } },
    main, mesh,
  };
}
