// Weather outside the glass: rain, spray, hail, dust, debris, lightning bolts, mist, insects.
import * as THREE from 'three';
import { makeRT } from '../core/pass.js';
import { noise3D, sstep } from './common.js';
import { createVolume } from './volume.js';
import { createRain } from './rain.js';
import { createGround } from './ground.js';
import { createPuffs } from './puffs.js';
import { createHail } from './hail.js';
import { createDebris } from './debris.js';
import { createLightning } from './lightning.js';
import { createInsects } from './night.js';

const noise = noise3D();                         // under way while other modules are being made

export async function create(ctx) {
  ctx.pipeline.rearCam.layers.enable(2);          // LAYER.MIRROR_ONLY: the pipeline does not switch it on itself
  const noise3 = await noise;
  /** slowly varying state derived from the storm, shared by all effects */
  const env = { dry: 1, fog: 0, uTruckInv: { value: new THREE.Matrix4() } };

  const before = new Set([...ctx.scene.children, ...ctx.cockpit.children]);
  const parts = {
    volume: createVolume(ctx, noise3), rain: createRain(ctx, env), ground: createGround(ctx, env), puffs: createPuffs(ctx, env),
    hail: createHail(ctx, env), debris: createDebris(ctx, env), lightning: createLightning(ctx, env), insects: createInsects(ctx, env),
  };
  const list = Object.values(parts), meshes = [...ctx.scene.children, ...ctx.cockpit.children].filter(m => !before.has(m));
  /** Browsers finish compiling a shader at its first draw. Draw everything once now, off screen, so nothing hitches later. */
  function prewarm() {
    const mine = new Set(meshes), rt = makeRT(16, 16, { depth: true }), r = ctx.renderer, cam = ctx.camera, mask = cam.layers.mask;
    for (const scene of [ctx.scene, ctx.cockpit]) {
      const seen = scene.children.map(m => m.visible); scene.children.forEach(m => { m.visible = mine.has(m); }); cam.layers.enableAll();
      const kept = meshes.map(m => m.geometry.instanceCount); meshes.forEach(m => { if (kept[meshes.indexOf(m)] !== undefined) m.geometry.instanceCount = Math.max(1, m.geometry.instanceCount); });
      r.setRenderTarget(rt); r.render(scene, cam);
      meshes.forEach((m, i) => { if (kept[i] !== undefined) m.geometry.instanceCount = kept[i]; }); scene.children.forEach((m, i) => { m.visible = seen[i]; });
    }
    cam.layers.mask = mask; parts.volume.prewarm(); r.setRenderTarget(null); rt.dispose();
  }

  return {
    env, parts, prewarm,
    update(dt) {
      const st = ctx.storm;
      env.dry = 1 - sstep(0.05, 0.6, st.wet);
      env.fog = sstep(0.3, 0.8, st.wet) * (1 - sstep(0.12, 0.4, st.rain));
      env.uTruckInv.value.copy(ctx.truck.matrixWorld).invert();
      for (const p of list) p.update(dt, env);
    },
  };
}
