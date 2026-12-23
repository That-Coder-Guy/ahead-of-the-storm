// What is printed, lit or turned by hand in the dash: radio with its clock, heater, lamp switch, the small switches, brake release, lighter.
// The dash itself: cockpit-dash.js. All print is on one sheet and in one mesh.
import { grid, plate, roundRect, roundBox, lathe, at, circle, clamp, fillet } from './cockpit-geo.js';
import { createCabinMaterial, INST_LIGHT } from './cockpit-mat.js';
import { glsl3, kit, quad, setPrint } from './cockpit-instrument.js';
import { onPanel, stand, onBag, BRAKE, UNIT } from './cockpit-dash.js';
import { RADIO, HVAC, CELL, SIDE, drawPanel, createDisplay } from './cockpit-panel-print.js';
import { PAL } from './cockpit-palette.js';
import * as THREE from 'three';

/** Inks of the sheet: white, lit from behind by small bulbs; red and blue of the heater's arc, lit weakly; shade */
const INK = /* glsl */`
  vec3 ink = texture2D(tPrint, vUv).rgb; float shade = min(ink.g, ink.b); ink.gb -= shade; if (vCol.r > 0.3 && ink.r + shade < 0.04) discard; // letters sunk into the airbag door
  s.albedo = mix(mix(mix(s.albedo, vec3(0.50, 0.020, 0.018), ink.g), vec3(0.012, 0.22, 0.62), ink.b), ${glsl3(PAL.print.c)}, ink.r)*(1.0 - 0.75*shade);
  s.emissive += (ink.r*${INST_LIGHT} + ink.g*vec3(0.8, 0.05, 0.03) + ink.b*vec3(0.03, 0.28, 0.9))*instLevel()*uCabinLight*(vCol.r < 0.025 ? 1.0 : 0.0);`;

/** The materials, before there is anything to put them on */
export function radioMaterials() {
  const uniforms = () => ({ tPrint: { value: null } }), fragmentPars = 'uniform sampler2D tPrint;';
  const display = createCabinMaterial({ uniforms: uniforms(), fragmentPars, surface: 'float k = texture2D(tPrint, vUv).r; s.albedo = vec3(0.010); s.roughness = 0.10; s.emissive = vec3(0.12, 0.80, 1.0)*k*max(instLevel()*1.5, 0.22*(1.0 - uCabinLight));' });
  return { print: createCabinMaterial({ uniforms: uniforms(), fragmentPars, surface: INK }), display, plain: createCabinMaterial() };
}

/** Lays a part, drawn round its origin, on its cell of the sheet */
const inked = (g, name, cx = 0, cy = 0) => { const c = CELL[name], x = c[0] - cx, y = c[1] - cy, p = g.attributes.position.array, uv = g.attributes.uv.array; for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = (p[i * 3] + x) / SIDE + 0.5; uv[i * 2 + 1] = (p[i * 3 + 1] + y) / SIDE + 0.5; } return g; };
const slab = (w, h, r, depth = 0.005, bevel = 0.0014, holes = []) => plate(roundRect(w, h, r), holes, { depth, bevel, seg: 3, max: 0.03 });

/** Knob of the heater and of the lamp switch: a flat disc in a dark ring, across it a fat ridge with ribs down its flanks and one white line */
function ridged(b, M, r, turn, line = 1) {
  b.add(lathe([[r + 0.0014, 0], [r + 0.0014, 0.0008], [r + 0.0002, 0.0010], [r + 0.0002, 0.0002]], 40), PAL.gap, M); b.add(lathe([[r, 0], [r, 0.0085], [r * 0.985, 0.0096], [r * 0.95, 0.0100], [0, 0.0102]], 44), PAL.knob, M);
  const K = M.clone().multiply(at(0, 0, 0, 0, 0, turn)), w = 0.0136;
  b.add(roundBox(r * 1.93, w, 0.0175, 0.0062, { n: [8, 2, 2], seg: 4, deform: ([x, y, z]) => { const t = Math.abs(x) / r; return [x, y * (1 - 0.10 * t * t), z - (z > 0 ? 0.0030 * t * t : 0)]; } }), PAL.knob, K.clone().multiply(at(0, 0, 0.0118)));
  for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) b.add(roundBox(0.0013, 0.0040, 0.0011, 0.0005, { n: 1, seg: 2 }), PAL.knob, K.clone().multiply(at(i * 0.0043, s * 0.0052, 0.0183, -s * 0.75)));
  b.add(roundBox(r * 1.56, 0.0014, 0.0008, 0.0003, { n: [6, 1, 1], seg: 1, deform: ([x, y, z]) => [x, y, z - 0.0026 * (x / r) ** 2] }), PAL.print, K.clone().multiply(at(-r * 0.10 * line, -0.0026, 0.0201)));
}
/** Radio knob: a soft black cap with a small pointer */
function cap(b, x, y, r, turn) {
  b.add(lathe([[r + 0.0022, -0.0008], [r + 0.0020, 0.0006], [r + 0.0004, 0.0002]], 32), PAL.gap, at(x, y, 0)); b.add(lathe([[r, -0.001], [r * 0.985, 0.0070], [r * 0.93, 0.0105], [r * 0.80, 0.0126], [r * 0.55, 0.0136], [0, 0.0140]], 36), PAL.key, at(x, y, 0));
  b.add(roundBox(0.0052, 0.0022, 0.0060, 0.0008, { n: 1, seg: 2 }), PAL.key, at(x, y, 0, 0, 0, turn).multiply(at(-r - 0.0012, 0, 0.0040)));
}

/** How the grip of the brake release is rounded */
const grip = (x, y) => -6 * (y + 0.002) ** 2 - 0.9 * x * x;

export function createRadio(ctx, targets, M) {
  const add = kit(ctx.truck, targets), { renderer } = ctx, I = new THREE.Matrix4(), on = u => onPanel(u[0], u[1], 0), RM = on(UNIT.radio), HM = on(UNIT.heater), KM = on(UNIT.key), CM = on(UNIT.cargo), W = RADIO.window, LM = stand(-0.6785, 1.1290, -0.0052);
  // ---- everything that carries print
  add(b => {
    const bar = roundRect(RADIO.bar[2] + 0.0010, RADIO.bar[3] + 0.0010, 0.0055, RADIO.bar[0], RADIO.bar[1]), wells = RADIO.sliders.map(([x, y]) => roundRect(0.0135, 0.0270, 0.0062, x, y));
    b.add(inked(slab(RADIO.w, RADIO.h, 0.008, 0.007, 0.0014, [roundRect(W[2], W[3], 0.0030, W[0], W[1], 3), bar, ...wells]), 'radio'), PAL.faceplate, RM); b.add(inked(slab(HVAC.w, HVAC.h, 0.008), 'heater'), PAL.faceplate, HM);
    b.add(inked(slab(0.0672, 0.0605, 0.009, 0.005, 0.0010), 'lamp'), PAL.faceplate, LM); b.add(inked(slab(0.047, 0.038, 0.002, 0.005, 0.0016, [roundRect(0.0290, 0.0245, 0.0025, 0, -0.0035)]), 'cargo'), PAL.recess, CM); b.add(inked(slab(0.047, 0.050, 0.002, 0.005, 0.0016), 'key'), PAL.recess, KM.clone().multiply(at(0, 0, 0.0004)));
    b.add(inked(grid(6, 4, (u, v) => { const x = (u - 0.5) * 0.048, y = (v - 0.5) * 0.018; return [x, y, grip(x, y) + 0.0004]; }), 'brake'), PAL.charcoal, BRAKE.at); b.add(inked(plate(circle(0.0064, 18), [], { depth: 0.001, bevel: 0.0002, seg: 1, max: 0.02 }), 'lighter'), PAL.faceplate, stand(0.0370, 0.9880, 0.0040));
    b.add(inked(quad(0.037, 0.0064), 'bag'), PAL.trim, onBag(0.5840, 1.1735, 0.0004));
  }, setPrint(M.print, drawPanel(renderer)), I);
  // ---- the display behind its dark window
  const display = createDisplay(renderer), D = RADIO.digits; add(b => b.add(quad(D[2], D[2] * 144 / 640), PAL.radioWindow), setPrint(M.display, display.texture), RM.clone().multiply(at(D[0], D[1], -0.0010)));
  // ---- plain parts
  add(b => {
    b.add(plate(fillet([[-0.0430, -0.0175, 0.008], [0.0430, -0.0175, 0.008], [BRAKE.w / 2, 0.0135, 0.007], [-BRAKE.w / 2, 0.0135, 0.007]], { seg: 5, step: 0.02 }), [], { depth: 0.045, bevel: 0.0060, seg: 5, max: 0.016, bulge: grip }), PAL.charcoal, BRAKE.at);
    const r = (g, mat, m) => b.add(g, mat, RM.clone().multiply(m)), h = (x, y = HVAC.ky) => HM.clone().multiply(at(x, y, 0));
    r(quad(W[2] + 0.003, W[3] + 0.003, W[0], W[1]), PAL.radioWindow, at(0, 0, -0.0014)); { const t = { knobs: RADIO.knobs }; t.knobs.forEach(([x, y, R], i) => { const k = new b.constructor(); cap(k, x, y, R, i ? 0.1 : -0.5); for (const [g, m] of k.parts) r(g, m, at(0, 0, 0)); }); }
    for (const [i, [x, y]] of RADIO.sliders.entries()) { r(quad(0.0145, 0.0280, x, y), PAL.faceplate, at(0, 0, -0.0045)); r(roundBox(0.0014, 0.0225, 0.0010, 0.0004, { n: 1, seg: 1 }), PAL.gap, at(x, y, -0.0043)); r(roundBox(0.0078, 0.0050, 0.0080, 0.0014, { n: 1, seg: 3 }), PAL.key, at(x, y + (i ? 0.0010 : -0.0015), -0.0010)); }
    // one long bar holds the keys, each a little dished
    r(slab(RADIO.bar[2], RADIO.bar[3], 0.0050, 0.006, 0.0022), PAL.key, at(RADIO.bar[0], RADIO.bar[1], 0.0022));
    for (const [x, w] of RADIO.keys) { r(slab(w + 0.0010, 0.0238, 0.0034, 0.001, 0.0003), PAL.gap, at(x, RADIO.bar[1], 0.0026)); r(plate(roundRect(w, 0.0228, 0.0030), [], { depth: 0.003, bevel: 0.0011, seg: 3, max: 0.006, bulge: (X, Y) => -0.0011 * clamp(1 - (X / (w * 0.42)) ** 2) * clamp(1 - (Y / 0.0095) ** 2) }), PAL.key, at(x, RADIO.bar[1], 0.0044)); }
    HVAC.knobs.forEach((x, i) => ridged(b, h(x), 0.0162, [0.26, -0.04, -0.20][i]));
    // cargo lamp: a dark rocker with three ribs
    b.add(roundBox(0.0258, 0.0214, 0.0100, 0.0024, { n: 2, seg: 3 }), PAL.rocker, CM.clone().multiply(at(0, -0.0035, 0.0008, 0.10))); for (let i = 0; i < 3; i++) b.add(roundBox(0.0190, 0.0013, 0.0020, 0.0006, { n: 1, seg: 2 }), PAL.rocker, CM.clone().multiply(at(0, 0.0032 - i * 0.0026, 0.0060 + 0.00025 * i, 0.10))); b.add(quad(0.031, 0.026, 0, -0.0035), PAL.gap, CM.clone().multiply(at(0, 0, -0.0035)));
    b.add(lathe([[0.0102, 0.0003], [0.0100, 0.0011], [0.0092, 0.0011], [0.0090, 0.0003]], 32), PAL.recessRim, KM.clone().multiply(at(0, -0.0088, 0.0004)));
    b.add(plate(fillet([[-0.0042, -0.0056, 0.0012], [0.0042, -0.0056, 0.0012], [0.0024, 0.0058, 0.0010], [-0.0024, 0.0058, 0.0010]], { seg: 3 }), [], { depth: 0.0030, bevel: 0.0008, seg: 2, max: 0.02 }), PAL.cream, KM.clone().multiply(at(0, -0.0088, 0.0024))); b.add(roundBox(0.0014, 0.0070, 0.0008, 0.0003, { n: 1, seg: 1 }), PAL.gap, KM.clone().multiply(at(0, -0.0090, 0.0028)));
    // lamp switch: knob, the wheel for the instrument light, the button of the dome lamp
    ridged(b, LM.clone().multiply(at(-0.0050, 0.0010, 0)), 0.0158, 0.10); b.add(roundBox(0.0128, 0.0300, 0.001, 0.0005, { n: 1, seg: 1 }), PAL.gap, LM.clone().multiply(at(0.0238, 0.0010, 0.0001)));
    { const wheel = LM.clone().multiply(at(0.0238, 0.0010, -0.0135, 0, Math.PI / 2)); b.add(lathe([[0, -0.0052], [0.0188, -0.0052], [0.0196, -0.0044], [0.0196, 0.0044], [0.0188, 0.0052], [0, 0.0052]], 48), PAL.knob, wheel); for (let i = -6; i <= 6; i++) { const a = i * 0.118 + Math.PI; b.add(roundBox(0.0014, 0.0013, 0.0100, 0.0005, { n: 1, seg: 2 }), PAL.knob, wheel.clone().multiply(at(Math.cos(a) * 0.0198, Math.sin(a) * 0.0198, 0, 0, 0, a))); } }
    b.add(lathe([[0.0062, 0], [0.0060, 0.0050], [0.0052, 0.0060], [0.0034, 0.0056], [0, 0.0052]], 24), PAL.knob, LM.clone().multiply(at(-0.0262, -0.0175, 0)));
  }, M.plain, I);

  // ---------------------------------------------------------------- behaviour: the clock; for a few seconds after the start, the station
  let first = true, wait = 0, station = 0;
  function update(dt) {
    wait -= dt || 0.016; station -= dt || 0; if (wait > 0 && !first) return; first = false; wait = 0.5;
    if (station > 0) { display.set(' 943', '.', 'FM'); return; }
    const min = Math.floor(ctx.state.time * 60 + 1e-6) % 1440, h = Math.floor(min / 60) % 12 || 12; display.set(String(h).padStart(2, ' ') + String(min % 60).padStart(2, '0'), ':', '');
  }
  return { update, resync: () => { first = true; station = 6; } };
}
