// The truck seen from outside (the O key). The driver sees a cab whose far sides were left out and panes made to be looked through from within, so out here
// other parts take their place: the shell of the cab, the bed on its wheels, the whole cabin, simple tinted panes. Nothing of it is loaded, built or
// compiled before somebody asks. Then it happens beside the page and in small steps, and the truck keeps driving.
import * as THREE from 'three';
import { RAKE, WHEELS, AXLES } from '../core/dims.js';
import { apart, dismiss } from '../props/aside.js';
import { geometry, clamp } from './cockpit-geo.js';
import { createShellMaterials } from './cockpit-shell-mat.js';
import { createTailMaterials } from './cockpit-tail-mat.js';
import { createDriver } from './cockpit-driver-move.js';
import { createTint } from './glass-shade.js';

const FORM = new URL('./cockpit-outside-form.js', import.meta.url).href, TAU = Math.PI * 2;

/** cabin, body, wheel: meshes that carry the whole geometry of what the driver sees only in part. mirrors: the three glasses, whose own picture is made for his eye alone. → { group, update(dt) }, ready to be shown without a hitch */
export async function createOutside(ctx, { cabin, body, wheel, mirrors }) {
  const { car } = ctx, group = new THREE.Group(); group.name = 'outside';
  const { index, attributes } = cabin.geometry, breathe = () => new Promise(r => setTimeout(r, 0));
  const [F, B, tucked, D] = await Promise.all([apart(FORM, 'front', ctx.quality.detail), apart(FORM, 'back', ctx.quality.detail), apart(FORM, 'tucked', attributes.position.array, attributes.aCol.array), apart(FORM, 'man', ctx.quality.detail)]); dismiss(); await breathe();
  const S = createShellMaterials(ctx); await breathe(); const T = createTailMaterials(ctx); for (const k in T) if (T[k].isMaterial) S.lend(T[k]); await breathe();
  const mesh = (g, mat, { parent = group, order = 0 } = {}) => { const m = new THREE.Mesh(g.isBufferGeometry ? g : geometry(g), mat); m.frustumCulled = false; m.renderOrder = order; parent.add(m); return m; };

  // ---- the cab. Seals and covers that stand out through its skin are pushed back, in a copy: the driver's stay as they are
  const inside = new THREE.BufferGeometry(); for (const k in attributes) inside.setAttribute(k, attributes[k]); inside.setAttribute('position', new THREE.BufferAttribute(tucked, 3)); inside.setIndex(index);
  mesh(inside, cabin.material); mesh(body.geometry, S.body); const rim = mesh(wheel.geometry, wheel.material); rim.matrixAutoUpdate = false; rim.matrix = wheel.matrix;
  mesh(F.painted, S.paint); mesh(F.body, S.body); for (const [g, name] of F.lamps) mesh(g, S[name]);
  const tints = [createTint(true), createTint(false)]; [F.windshield, ...F.panes].forEach((g, i) => { const m = mesh(g, tints[Math.min(i, 1)], { order: 20 }); mesh(m.geometry, S.glass, { order: 22 }); }); // what a pane swallows, then what it mirrors
  const driver = createDriver(ctx, D); group.add(...driver.meshes);
  mirrors.forEach((g, i) => { const m = mesh(g.geometry, S.mirrors[i === 1 ? 1 : 0]); m.matrixAutoUpdate = false; m.matrix = g.matrix; });
  // ---- the bed
  for (const k of ['skin', 'lens', 'under', 'inner']) mesh(B[k], T[k]);
  // ---- what stands on the road, which leans the other way under the body
  const road = new THREE.Group(); road.rotation.x = RAKE; group.add(road); mesh(F.road, S.ground, { parent: road, order: -30 });
  const tyres = B.wheels.map(geometry), hubs = [0, 1, 2, 3].map(i => { // FL FR RL RR, like car.suspension
    const front = i < 2, hub = new THREE.Group(); hub.position.set((i % 2 ? 1 : -1) * (front ? WHEELS.trackF : WHEELS.trackR), WHEELS.hubY, front ? AXLES.front : AXLES.rear); road.add(hub); mesh(tyres[i % 2], T.wheel, { parent: hub }); mesh(B.brakes[i], T.under, { parent: hub }); return hub;
  });
  const axle = new THREE.Group(); axle.position.set(0, WHEELS.hubY, AXLES.rear); road.add(axle); mesh(B.axle, T.under, { parent: axle });
  const spare = mesh(tyres[1], T.spare); spare.position.set(0, 0.416, 2.413); spare.rotation.z = -Math.PI / 2;

  const lit = { tail: 0, left: 0, right: 0, back: 0, stop: 0 }, y = [0, 0, 0, 0];
  function update(dt) {
    const k = dt ? 1 - Math.exp(-dt * 22) : 1, brake = clamp(car.brake * 4), blink = car.signal && Math.sin(ctx.time * TAU * 1.45) > 0 ? 1 : 0, go = (n, to) => { lit[n] += (to - lit[n]) * k; }; // a bulb takes a tenth of a second
    go('tail', car.lights ? 1 : 0); go('left', car.signal === -1 ? blink : brake); go('right', car.signal === 1 ? blink : brake); go('back', car.gearName === 'R' ? 1 : 0); go('stop', brake); T.lit(lit.tail, lit.left, lit.right, lit.back, lit.stop); // stop and turn share the bulb
    T.turn(car.wheelSpin); hubs[0].rotation.y = hubs[1].rotation.y = car.steer;
    for (let i = 0; i < 4; i++) { y[i] += (clamp(car.suspension[i], -0.10, 0.10) - y[i]) * k; hubs[i].position.y = WHEELS.hubY + y[i]; }
    driver.update(dt); axle.position.y = WHEELS.hubY + (y[2] + y[3]) / 2; axle.rotation.z = Math.atan2(y[3] - y[2], WHEELS.trackR * 2);
  }
  update(0); await ctx.pipeline.rehearse(group); return { group, update };
}
