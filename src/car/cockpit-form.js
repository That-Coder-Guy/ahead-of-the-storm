// The shape of the truck: which builders make it, and cab() and rest(), which run them and put the triangles in the order the driver sees them. That is most of a
// second of plain arithmetic, so both run beside the page (apart() in props/aside.js) from the moment main.js knows the quality. Nothing here may touch the page or WebGL. More in ARCHITECTURE.md, How the cab is put together.
import * as THREE from 'three';
import { WHEEL, EYE } from '../core/dims.js';
import { Builder, at, setDetail } from './cockpit-geo.js';
import { arrange, facingOnly } from './cockpit-view.js';
import { buildDash, mapGeometry } from './cockpit-dash.js';
import { buildCab } from './cockpit-cab.js';
import { buildDoors } from './cockpit-door.js';
import { buildSeat } from './cockpit-seat.js';
import { buildWheel, buildColumn, buildShifter } from './cockpit-wheel.js';
import { buildHood, buildAntenna } from './cockpit-hood.js';
import { buildBed } from './cockpit-bed.js';
import { buildSkins, buildShadowBody } from './cockpit-exterior.js';
import { PAL } from './cockpit-palette.js';
import { touchMaps } from './cockpit-touch.js';

/** What the truck is made of. Each entry is a function that adds parts to a Builder, in truck space; the column's are in the space of the wheel. */
const CABIN = [buildDash, buildCab, buildDoors, buildSeat], COLUMN = [buildColumn]; // cab, seen from inside
const BODY = [buildHood, buildSkins];                                               // painted outside, seen through the glass
const BEHIND = [buildBed];                                                          // in the outside picture: seen in the mirrors and through the rear window
const NO_SHADE = ['visor', 'print', 'recessRim', 'faceplate'].map(k => PAL[k]), CLOSING = [PAL.seal, PAL.felt, PAL.gap], box = new THREE.Vector3(); // materials of parts the sun need not know: small, or covered by the headliner anyway
/** Does a part cast a shadow in the cab? The larger ones do; of rubber and dark backing only the long pieces, which keep the sun out of the joints */
export const casts = (g, m) => { g.computeBoundingBox(); return g.boundingBox.getSize(box).length() > (CLOSING.includes(m) ? 0.18 : 0.09) && !NO_SHADE.includes(m); };

export const WHEEL_AT = at(...WHEEL.center, -WHEEL.tilt);
const parts = list => { const b = new Builder(); list.forEach(f => f(b)); return b.parts; }, whole = p => { const b = new Builder(); b.parts = p; return b.build(); };
const flat = all => Object.fromEntries(Object.entries(all).map(([k, g]) => [k, apiece(g)])), apiece = g => ({ index: g.index.array, attributes: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.array, a.itemSize]])) });
/** One of the parts as a geometry again, on the page */
export const geometry = f => { const g = new THREE.BufferGeometry(); for (const k in f.attributes) g.setAttribute(k, new THREE.BufferAttribute(...f.attributes[k])); return g.setIndex(new THREE.BufferAttribute(f.index, 1)); };

/** The cab. detail: see setDetail. cull: leave out what the driver cannot see. Returns its parts, flat, and what the driver sees of it, in bands */
export function cab(detail, cull) {
  setDetail(detail);
  const list = parts(CABIN); for (const [g, m] of parts(COLUMN)) { g.applyMatrix4(WHEEL_AT); list.push([g, m]); }
  // the sun only needs the larger pieces
  const solid = list.filter(p => casts(...p));
  const all = { cabin: whole(list), cabinShade: whole(solid) }; return { parts: flat(all), views: [arrange(all.cabin, cull)] };
}

/** Everything else: also the triangles of the wheel that he sees, and the maps of cockpit-touch.js */
export function rest(detail, cull) {
  setDetail(detail);
  const painted = m => m === PAL.paint || m === PAL.paintTop, body = parts(BODY), all = { paint: whole(body.filter(p => painted(p[1]))), body: whole(body.filter(p => !painted(p[1]))) };
  Object.assign(all, { wheel: whole(parts([buildWheel])), shifter: whole(parts([buildShifter])), antenna: whole(parts([buildAntenna])), bed: whole(parts(BEHIND)), shadow: whole(parts([buildShadowBody])), map: whole(mapGeometry().map(g => [g, { c: [0.6, 0.6, 0.6], r: 0.72, l: 1, s: 0.35, d: 0 }])) });
  // a wheel turns, so for it the driver may be anywhere around its axis
  const e = new THREE.Vector3(...EYE).applyMatrix4(WHEEL_AT.clone().invert()), r = Math.hypot(e.x, e.y), round = Array.from({ length: 48 }, (_, i) => [Math.cos(i / 48 * 2 * Math.PI) * r, Math.sin(i / 48 * 2 * Math.PI) * r, e.z]);
  return { parts: flat(all), wheelSeen: cull ? facingOnly(all.wheel, round, [0.33, 0.33, 0.26]) : null, views: [all.paint, all.body].map(g => arrange(g, cull)), touch: touchMaps() };
}
