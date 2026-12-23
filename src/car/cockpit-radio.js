// Radio with its clock and thermometer, and the heater panel below it: the live parts in the right half of the dark recess.
import { plate, roundRect, roundBox, at, ss, circle } from './cockpit-geo.js';
import { createCabinMaterial } from './cockpit-mat.js';
import { kit, knob, overall, printMaterial, quad, setPrint } from './cockpit-instrument.js';
import { PANEL } from './cockpit-dash.js';
import { RADIO, HVAC, KEYS, drawRadio, drawHvac, createDisplay } from './cockpit-panel-print.js';
import { PAL } from './cockpit-palette.js';

/** The materials, before there is anything to put them on */
export function radioMaterials() {
  const display = createCabinMaterial({ uniforms: { tPrint: { value: null } }, fragmentPars: 'uniform sampler2D tPrint;', surface: 'float k = texture2D(tPrint, vUv).r; s.albedo = vec3(0.016); s.roughness = 0.08; s.emissive = vec3(0.12, 0.80, 1.0)*k*max(instLevel()*1.5, 0.22*(1.0 - uCabinLight));' });
  return { radio: printMaterial(), heater: printMaterial(), display, plain: createCabinMaterial() };
}

export function createRadio(ctx, targets, M) {
  const add = kit(ctx.truck, targets), { renderer } = ctx, place = r => PANEL.clone().multiply(at(r.x, (r.y - 1.184) / Math.cos(0.108), 0)), WIN = { x: 0.030, y: 0.0160, w: 0.106, h: 0.034 };
  // ---- radio: faceplate with a window, two knobs, two tone sliders, one bar of keys
  const RM = place(RADIO).multiply(at(0, 0, 0.012));
  add(b => b.add(overall(plate(roundRect(RADIO.w, RADIO.h, 0.008), [roundRect(WIN.w, WIN.h, 0.003, WIN.x, WIN.y, 2), roundRect(0.0030, 0.026, 0.0014, -0.0475, 0.018, 2), roundRect(0.0030, 0.026, 0.0014, -0.0325, 0.018, 2)], { depth: 0.012, bevel: 0.0015, seg: 2, max: 0.03 }), RADIO.w, RADIO.h), PAL.faceplate), setPrint(M.radio, drawRadio(renderer)), RM);
  const display = createDisplay(renderer); add(b => b.add(quad(WIN.w * 0.88, WIN.w * 0.88 * 144 / 768), PAL.radioWindow), setPrint(M.display, display.texture), RM.clone().multiply(at(WIN.x, WIN.y, -0.0018)));
  add(b => {
    b.add(quad(WIN.w + 0.004, WIN.h + 0.004, WIN.x, WIN.y), PAL.radioWindow, at(0, 0, -0.0022)); b.add(quad(0.03, 0.034, -0.040, 0.018), PAL.gap, at(0, 0, -0.006));
    knob(b, -0.078, 0.0185, 0.0125, 0.015, PAL.charcoal); knob(b, -0.078, -0.0205, 0.0125, 0.015, PAL.charcoal); for (const [x, y] of [[-0.0475, 0.0185], [-0.0325, 0.0210]]) b.add(roundBox(0.0075, 0.0055, 0.008, 0.0012, { n: 1, seg: 2 }), PAL.charcoal, at(x, y, 0.002));
    KEYS.forEach(k => b.add(roundBox(0.0188, 0.0120, 0.0060, 0.0015, { n: 1, seg: 2 }), PAL.charcoal, at(k.x, k.y + 0.002, 0.0006)));
  }, M.plain, RM);
  // ---- heater: three knobs
  const HM = place(HVAC).multiply(at(0, 0, 0.008));
  add(b => b.add(overall(plate(roundRect(HVAC.w, HVAC.h, 0.008), [], { depth: 0.008, bevel: 0.0015, seg: 2, max: 0.03 }), HVAC.w, HVAC.h), PAL.faceplate), setPrint(M.heater, drawHvac(renderer)), HM);
  add(b => HVAC.knobs.forEach((x, i) => { b.add(plate(circle(0.0165, 30), [], { depth: 0.012, bevel: 0.002, max: 0.02 }), PAL.knob, at(x, -0.002, 0.012)); b.add(roundBox(0.0075, 0.031, 0.011, 0.002, { n: 2 }), PAL.knob, at(x, -0.002, 0.015, 0, 0, [0.9, 0.5, -0.4][i])); b.add(roundBox(0.0016, 0.012, 0.0006, 0.0002, { n: 1, seg: 1 }), PAL.print, at(x, -0.002, 0.0206, 0, 0, [0.9, 0.5, -0.4][i]).multiply(at(0, 0.0085, 0))); }), M.plain, HM);

  // ---------------------------------------------------------------- behaviour
  /** Air temperature outside, °F: an afternoon in June, then the cold outflow and the rain. */
  function outsideF() { const t = ctx.state.time, s = ctx.storm.s, k = ctx.storm.strength ?? 1; const day = 74 + 14 * Math.cos((t - 16.2) / 24 * Math.PI * 2); return day - k * (17 * ss(-250, 900, s) + 5 * (ctx.storm.rain || 0)) * (1 - 0.5 * ss(16000, 34000, s)); }
  let first = true, shown = 0, wait = 0;
  function update(dt) {
    const F = outsideF(); shown = first ? F : shown + (F - shown) * (1 - Math.exp(-dt * 0.12)); wait -= dt || 0.016; if (wait > 0 && !first) return;
    first = false; wait = 0.5; const metric = ctx.settings.units !== 'mph', min = Math.floor(ctx.state.time * 60 + 1e-6) % 1440, h = Math.floor(min / 60) % 12 || 12; display.set(`${h}:${String(min % 60).padStart(2, '0')}`, Math.round(metric ? (shown - 32) / 1.8 : shown), metric ? 'C' : 'F');
  }
  return { update, resync: () => { first = true; } };
}
