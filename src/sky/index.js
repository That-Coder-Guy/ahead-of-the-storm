// Sky, clouds and the storm. See density.js (what the clouds are), march.js (how they are lit), temporal.js (how the
// image is accumulated), shadow.js (sunlight on the ground), background.js (clear sky, sun, moon, rainbow), stars.js.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { makeRT } from '../core/pass.js';
import { SUN_E0 } from '../core/atmosphere.js';
import { createCloudNoise } from './noise.js';
import { createStormMap } from './stormmap.js';
import { createMarcher } from './march.js';
import { createTemporal } from './temporal.js';
import { createLead } from './lead.js';
import { createCloudShadow } from './shadow.js';
import { createBackground } from './background.js';
import { createStars } from './stars.js';

const DOME_W = 1024, DOME_H = 256;                   // upper hemisphere only, same mapping as dirToUV

/** three float/half targets: colour + transmittance, distance + rain, flash response */
function rayTarget(w, h, o = {}) {
  const rt = makeRT(w, h, { count: 3, ...o });
  rt.textures[1].format = THREE.RGFormat;
  return rt;
}

export async function create(ctx) {
  const { renderer, pipeline } = ctx, q = ctx.quality.clouds;
  const map = createStormMap(ctx);
  const shared = {
    tVol: { value: createCloudNoise(renderer, q < 0.5 ? 96 : 128) }, ...map.uniforms,
    uFair: { value: 1 }, uTornado: { value: new THREE.Vector4() }, uCloudKey: { value: new THREE.Vector3(0, 1, 0) }, uCloudE: { value: SUN_E0 }, uAirLit: { value: 1 },
  };
  const temporal = createTemporal(ctx);
  const marcher = createMarcher(ctx, shared, temporal.local), mu = marcher.uniforms, lead = createLead(ctx, shared, mu, temporal.local);
  temporal.init({ uRight: mu.uRight, uUp: mu.uUp, uFwd: mu.uFwd, uRayRes: mu.uRayRes, uJit: mu.uJit, uTurn: mu.uTurn, tLead: mu.tLead, uLow: mu.uLow, uFlashOn: mu.uFlashOn });
  const shadow = createCloudShadow(ctx, shared);
  const bg = createBackground(ctx, shared), stars = createStars(ctx, bg);

  // ---- targets
  const DIV = q < 0.5 ? 4 : q < 1 ? 3 : 2, STEPS = Math.round(64 + 64 * Math.min(q, 1.4));
  let ray = null, W = 0, H = 0;
  const domeClouds = rayTarget(DOME_W, DOME_H, { wrapS: THREE.RepeatWrapping });
  bg.own.tDomeClouds.value = domeClouds.texture;
  // the dome reuses the marcher program, blended over the previous pass so its noise averages out
  const pm = marcher.pass.material;
  const domeMat = new THREE.ShaderMaterial({
    name: 'sky-march-dome', uniforms: marcher.pass.uniforms, vertexShader: pm.vertexShader, fragmentShader: pm.fragmentShader, glslVersion: pm.glslVersion,
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendAlpha: 0.5,
    blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
  });
  const resize = () => {
    if (W === pipeline.width && H === pipeline.height) return;
    W = pipeline.width; H = pipeline.height; ray?.dispose();
    ray = rayTarget(Math.ceil(W / DIV), Math.ceil(H / DIV), { min: THREE.LinearFilter });
    temporal.resize(W, H); bg.own.tAuxLow.value = ray.textures[1]; lead.resize(ray.width, ray.height);
  };
  resize(); ctx.bus.on('resize', resize);

  // ---- per-frame state
  const viewInv = new THREE.Matrix4(), rot = new THREE.Matrix4(), was = new THREE.Vector3(), VP = new THREE.Matrix4();
  const last = { x: 0, y: 0, z: 0, ox: 0, front: 0 }, flashAt = [0, 1, 2, 3].map(() => new THREE.Vector3()), lit = [false, false, false, false];
  let jump = -1, frame = 0, tile = 0, settle = 0, unrest = 0;
  const TILES = 32;

  function lights() {
    const s = U.uSunDir.value;
    // the sun has left even the highest tops before -0.08, and the moon only fades in below that, so nothing jumps here
    const ss = THREE.MathUtils.smoothstep, sun = s.y > -0.08, m = U.uMoonDir.value;
    shared.uCloudKey.value.copy(sun ? s : m); shared.uCloudE.value = sun ? SUN_E0 * ss(s.y, -0.08, -0.06) : ctx.atmosphere.uE.value.y;
    shared.uAirLit.value = sun ? ss(s.y, -0.03, 0.07) : (1 - ss(s.y, -0.27, -0.16)) * ss(m.y, 0, 0.12);
    shared.uFair.value = 0.35 + 0.65 * THREE.MathUtils.smoothstep(s.y, 0.02, 0.5);
    const T = ctx.storm.tornado, w = shared.uTornado.value;
    if (T.on) w.set(T.x, ctx.storm.frontZ - T.z, T.strength, ctx.storm.age); else w.z = 0;
  }
  function camera() {
    const c = ctx.camera, t = Math.tan(c.fov * Math.PI / 360), e = c.matrixWorld.elements;
    mu.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(t * c.aspect); mu.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(t); mu.uFwd.value.set(-e[8], -e[9], -e[10]);
    temporal.local.uSwing.value = was.distanceTo(mu.uFwd.value) > 0.5 * t / H * DIV; was.copy(mu.uFwd.value);     // turned by more than a quarter of a ray
    // movement of this camera relative to the clouds since the previous frame
    const p = c.position, S = temporal.local.uShift.value;
    S.set((p.x + ctx.origin.x) - (last.x + last.ox), p.y - last.y, (p.z - U.uStorm.value.x) - (last.z - last.front));
    last.x = p.x; last.y = p.y; last.z = p.z; last.ox = ctx.origin.x; last.front = U.uStorm.value.x;
    temporal.local.uPrevVP.value.copy(VP);
    rot.extractRotation(c.matrixWorld); viewInv.copy(rot).transpose(); VP.multiplyMatrices(c.projectionMatrix, viewInv);
  }
  function screen(n) {
    const u = temporal.local, I = U.uFlashI.value; let struck = false;
    // a flash channel that moved belongs to a new bolt: forget its accumulated glow
    U.uFlashPos.value.forEach((p, i) => { const x = p.x + ctx.origin.x, z = p.z - U.uStorm.value.x, f = flashAt[i]; const same = Math.abs(f.x - x) + Math.abs(f.y - p.y) + Math.abs(f.z - z) < 30; f.set(x, p.y, z); const now = I.getComponent(i) > 0; u.uFlashKeep.value.setComponent(i, same && lit[i] ? 1 : 0); lit[i] = now; struck ||= now && !u.uFlashKeep.value.getComponent(i); });
    // the land reaches 24 km or more in all directions and is never lower than -16 m. A few rays below that are still in use at the horizon
    const between = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / H * DIV; mu.uLow.value = -(Math.max(ctx.camera.position.y, 0) + 16) / 24000 - 3 * between;
    // once the picture has settled most tiles of rays rest, in turn. A new bolt must light all of them at once
    mu.uTurn.value = (frame + 1) % 8; u.uRest.value = u.uAge.value > 15 && !struck; lead.render(between);
    for (let i = 0; i < n; i++) {
      frame++; mu.uTurn.value = frame % 8; mu.uFrame.value = frame % 1024; mu.uDomePass.value = 0; mu.uSteps.value = STEPS; mu.uFlashOn.value = I.x + I.y + I.z + I.w > 0; mu.uRayRes.value.set(ray.width, ray.height);
      // tiles that rest are renewed in every second or fourth frame. This lattice covers a block of pixels evenly at either pace
      const j = u.uRest.value ? frame >> 1 : frame; mu.uJit.value.set(j * 0.6893445 % 1 - 0.5, j * 0.2183556 % 1 - 0.5); u.uDiv.value = DIV;
      mu.uPix.value = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / H * 1.2;
      marcher.pass.render(renderer, ray);
      temporal.resolve(renderer, ray);
      if (i < n - 1) { u.uShift.value.set(0, 0, 0); u.uPrevVP.value.copy(VP); u.uFlashKeep.value.set(1, 1, 1, 1); }
    }
    bg.own.tClouds.value = temporal.color; bg.own.tFlashes.value = temporal.flash;
  }
  function dome(tiles, weight) {
    mu.uDomePass.value = 1; mu.uSteps.value = 44; mu.uFlashOn.value = false; mu.uPix.value = 0.006; domeMat.blendAlpha = weight;
    const p = marcher.pass, m = p.mesh.material; p.mesh.material = domeMat;
    const w = DOME_W / TILES; domeClouds.scissorTest = tiles < TILES;
    if (tiles >= TILES) p.render(renderer, domeClouds);
    else for (let i = 0; i < tiles; i++) { domeClouds.scissor.set(tile * w, 0, w, DOME_H); tile = (tile + 5) % TILES; p.render(renderer, domeClouds); }
    p.mesh.material = m;
    if (tiles > 1 || frame % 2) bg.dome.render(renderer, pipeline.domeRT);
  }

  pipeline.setSky({
    background: bg.material,
    render() {
      const jumped = jump !== ctx.state.skyJump; jump = ctx.state.skyJump;
      map.update(); lights(); stars.update(); camera();
      if (jumped) { temporal.local.uAge.value = 0; settle = 4; unrest = 120; }
      shadow.update(jumped);
      // the dome feeds back into cloud and rain colours, so let it converge over a few frames after a jump
      if (settle > 0) { dome(TILES, settle === 4 ? 1 : 0.6); settle--; } else dome(--unrest > 0 || ctx.settings.timeFlow > 10 ? 2 : 1, 0.5);      // in time-lapse the light changes from second to second
      screen(jumped ? 3 : 1);
    },
  });
  // compile everything in parallel, off the main thread where the driver allows it
  const cam = new THREE.Camera(), quad = m => { const s = new THREE.Scene(); s.add(new THREE.Mesh(marcher.pass.mesh.geometry, m)); return s; };
  await Promise.all([marcher.pass.material, lead.pass.material, temporal.pass.material, shadow.pass.material, bg.dome.material, bg.material].map(m => renderer.compileAsync(quad(m), cam)));

  return {
    /** for other modules and tests: the shared uniforms of the cloud field and the current screen-space cloud image (rgb, a = transmittance) */
    shared, get cloudTexture() { return temporal.color; },
  };
}
