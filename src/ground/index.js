// The land: terrain, grass and the wind moving through it.
import { MILE } from '../core/world.js';
import { stormVelocity } from './wind.js';
import { G } from './land.js';
import { createTerrain } from './terrain.js';
import { createGrass } from './grass.js';
export { parcelAt, KIND, PARCEL } from './land.js';

export async function create(ctx) {
  const terrain = createTerrain(ctx), grass = createGrass(ctx);
  ctx.bus.on('rebase', () => terrain.invalidate());
  const gust = G.uGustOff.value, back = ctx.pipeline.rearCam;
  ctx.scene.onBeforeRender = (renderer, scene, camera) => { if (camera === ctx.camera) grass.sow(camera); else if (camera === back) { terrain.lookBack(camera); grass.lookBack(camera); } else if (camera.userData.around) terrain.lookBack(camera); };
  return {
    terrain, grass,
    async prewarm() { await terrain.ready; this.update(0); },     // so that the first draws behind the loading bar have something to draw
    update(dt) {
      const o = ctx.origin;
      const sec = Math.floor(o.z / MILE); G.uParcelBase.value = (((sec * 2) % 1024) + 1024) % 1024;
      G.uPx.value = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / ctx.pipeline.height;
      // the two gust patterns drift with their own air mass; z wraps at PERIOD like every pattern
      const v = stormVelocity(ctx.storm); for (let i = 0; i < 4; i++) gust[i] += v[i] * dt;
      gust[1] %= 16384; gust[3] %= 16384;
      terrain.update(ctx.camera); grass.update(ctx.camera);
    },
  };
}
