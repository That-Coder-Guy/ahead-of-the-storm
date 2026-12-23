// The shape of the truck as others see it: the cab, the front and the bed with its wheels. A quarter of a million triangles that nobody needs from the driver's seat, so
// front(), back(), man() and tucked() run beside the page (apart() in props/aside.js) when somebody first asks for the view from outside. The same rules hold here as in cockpit-form.js: nothing may touch the page or WebGL.
import { windshieldPoint } from '../core/dims.js';
import { Builder, setDetail, apiece, grid, facing, lerp, at } from './cockpit-geo.js';
import { buildCabShell, buildFender, badge, tuck } from './cockpit-shell.js';
import { buildFace } from './cockpit-face.js';
import { buildHood } from './cockpit-hood.js';
import { buildBed } from './cockpit-bed.js';
import { buildSides, buildGate, buildBumper, buildLamps, buildFuelDoor, buildUnder, buildAxle, buildWheel, buildBrake } from './cockpit-tail.js';
import { INNER, corner } from './cockpit-tail-shape.js';
import { PANES, paneGeometry } from './glass-geometry.js';
import { driver, unbelted } from './cockpit-driver.js';
import { PAL } from './cockpit-palette.js';

const flat = all => Object.fromEntries(Object.entries(all).map(([k, g]) => [k, apiece(g.build ? g.build() : g)]));

/** Everything in front of z .385, by the material it gets (cockpit-outside.js): paint, body, the lamps, the panes, and the road under the truck */
export function front(detail) {
  setDetail(detail); const painted = new Builder(), body = new Builder(), all = new Builder(), hood = new Builder(), lamps = [];
  buildCabShell(all); buildFender(all); badge(all); buildFace(all, lamps);
  buildHood(hood); hood.parts = hood.parts.filter(p => p[1] === PAL.paintTop); // the hood itself is the one the driver sees
  for (const [g] of hood.parts) { const b = g.clone().translate(0, -0.006, 0), n = b.attributes.normal, i = b.index.array; for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]]; for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k)); all.add(b, PAL.gap); } // its underside, or one could look through between lip and grille
  for (const p of [...all.parts, ...hood.parts]) (p[1] === PAL.paint || p[1] === PAL.paintTop ? painted : body).parts.push(p);
  const road = facing(grid(10, 20, (u, v) => [lerp(-1.9, 1.9, u), 0.004, lerp(-3.4, 4.1, v)]), [0, 9, 0]);
  return { ...flat({ painted, body, road, windshield: paneGeometry(windshieldPoint, 24, 14) }), lamps: lamps.map(([g, name]) => [apiece(g), name]), panes: PANES.map(p => apiece(paneGeometry(p.point, 24, 14, p.span))) };
}

/** The bed, inside and out, and what stands on the road: wheels in the space of the hub (0 left, 1 right), brakes FL FR RL RR */
export function back(detail) {
  setDetail(detail); const skin = new Builder(), lens = new Builder(), under = new Builder(), inner = new Builder(), right = new Builder(), left = new Builder(), axle = new Builder();
  buildSides(skin, -1); buildSides(skin, 1); buildGate(skin); buildBumper(skin, lens); buildLamps(skin, lens); buildFuelDoor(skin); buildUnder(under); buildAxle(axle);
  // the inside of the bed as the mirrors know it, without its simple outer skin, trimmed to the round corners
  buildBed(inner); inner.parts = inner.parts.filter(p => p[1] !== PAL.paint);
  for (const [g] of inner.parts) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) { const z = p[i + 2] = Math.min(p[i + 2], 2.886); if (z < 2.78 || p[i + 1] < 1.17 || Math.abs(p[i]) < INNER) continue; let lo = 0, hi = 0.2; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (corner(m, 1.211)[2] > z) lo = m; else hi = m; } p[i] = Math.sign(p[i]) * Math.min(Math.abs(p[i]), Math.max(corner(lo, 1.211)[0] - 0.004, INNER)); } }
  buildWheel(right); const mirrored = at(0, 0, 0, 0, 0, 0, [-1, 1, 1]); for (const [g, m] of right.parts) left.add(g, m, mirrored);
  const brakes = [0, 1, 2, 3].map(i => { const b = new Builder(); buildBrake(b, i < 2, i % 2 ? 1 : -1); return apiece(b.build()); });
  return { ...flat({ skin, lens, under, inner, axle }), wheels: [left, right].map(b => apiece(b.build())), brakes };
}

/** Who drives it */
export const man = detail => driver(detail).map(apiece);

/** The corners of the cabin, with what stands out through the skin pushed back, and without the belt that the driver wears now */
export const tucked = (positions, colours) => unbelted(tuck(positions), colours);
