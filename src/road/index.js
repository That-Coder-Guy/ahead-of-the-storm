// The road and everything that belongs to the highway department, plus the odd fellow traveller.
//   highway.js   asphalt ribbon, paint, shoulders, water       gravel.js   section roads every mile, culverts
//   signs.js     signs, posts, delineators (signart, lettering) traffic.js  other vehicles (vehicles, vehicle-shader)
//   textures.js  start-up bakes (strips)                        shared.glsl.js  GLSL shared by the two road surfaces
//
// Published for other modules:
//   ctx.traffic   live array of { id, type, x, y, z, yaw, dir, speed, length, width, height, lights, brake } (world coordinates)
//   ctx.modules.road.spawn(type?, { gap, dir, speed, z, paint })     put a vehicle on the road (tests, scripted moments)
//   bus 'pass' { type, side (-1 left, +1 right), size, speed, distance, oncoming, id }         bus 'traffic:horn' { id, type, x, z, distance }
import { breathe, createRoadTextures } from './textures.js';
import { createHighway } from './highway.js';
import { createGravelRoads } from './gravel.js';
import { createSigns } from './signs.js';
import { createTraffic, trafficUniforms } from './traffic.js';

let tex;
export function begin(ctx) { tex = createRoadTextures(ctx); }

export async function create(ctx) {
  if (!tex) begin(ctx); const uniforms = trafficUniforms(), shared = { uniforms };
  const highway = createHighway(ctx, tex, shared), gravel = createGravelRoads(ctx, tex, shared); await breathe();
  const signs = createSigns(ctx, tex, shared); await breathe();
  const traffic = await createTraffic(ctx, uniforms);
  return {
    prewarm: () => tex.ready,
    highway, gravel, signs, traffic, spawn: traffic.spawn,
    update(dt) { highway.update(); gravel.update(); signs.update(); traffic.extra.items = signs.items; traffic.update(dt); },
  };
}
