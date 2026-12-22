// Colours (linear) and finishes. l: detail layer, s: relief strength, d: how much dust it holds.
import { LAYER_VINYL, LAYER_PLASTIC, LAYER_CLOTH, LAYER_FELT, LAYER_SMOOTH } from './cockpit-geo.js';
const V = LAYER_VINYL, P = LAYER_PLASTIC, C = LAYER_CLOTH, F = LAYER_FELT, S = LAYER_SMOOTH;
export const PAL = {
  pad: { c: [0.034, 0.034, 0.036], r: 0.56, l: V, s: 1.0, d: 0.75 },              // charcoal vinyl
  padSeam: { c: [0.024, 0.024, 0.026], r: 0.60, l: P, s: 0.5, d: 0.4 },
  bezel: { c: [0.050, 0.049, 0.048], r: 0.46, l: P, s: 0.8, d: 0.45 },
  lower: { c: [0.150, 0.136, 0.118], r: 0.55, l: V, s: 0.8, d: 0.4 },             // warm grey moulded trim
  door: { c: [0.158, 0.143, 0.124], r: 0.54, l: V, s: 0.9, d: 0.4 },
  doorInsert: { c: [0.098, 0.088, 0.078], r: 0.90, l: C, s: 0.9, d: 0.3 },
  trimDark: { c: [0.030, 0.030, 0.031], r: 0.50, l: P, s: 0.7, d: 0.5 },
  trimLight: { c: [0.215, 0.198, 0.172], r: 0.58, l: P, s: 1.0, d: 0.35 },        // pillar and header covers
  blackPlastic: { c: [0.016, 0.016, 0.017], r: 0.48, l: P, s: 0.6, d: 0.3 },
  black: { c: [0.006, 0.006, 0.006], r: 0.9, l: P, s: 0.4, d: 0.2 },
  rubber: { c: [0.018, 0.018, 0.018], r: 0.74, l: P, s: 0.7, d: 0.4 },
  headliner: { c: [0.330, 0.308, 0.268], r: 0.95, l: F, s: 1.0, d: 0 },
  visor: { c: [0.300, 0.278, 0.240], r: 0.62, l: V, s: 0.8, d: 0 },
  cloth: { c: [0.074, 0.067, 0.061], r: 0.95, l: C, s: 1.0, d: 0.2 },
  clothDark: { c: [0.060, 0.056, 0.053], r: 0.95, l: C, s: 1.0, d: 0.2 },
  seatVinyl: { c: [0.105, 0.095, 0.083], r: 0.50, l: V, s: 1.0, d: 0.2 },
  floor: { c: [0.032, 0.031, 0.030], r: 0.85, l: P, s: 1.6, d: 0.7 },
  belt: { c: [0.030, 0.029, 0.028], r: 0.75, l: C, s: 0.5, d: 0.1 },
  wheelRim: { c: [0.024, 0.024, 0.0245], r: 0.44, l: V, s: 0.22, d: 0.05 },
  wheelPad: { c: [0.032, 0.032, 0.0325], r: 0.54, l: V, s: 0.55, d: 0.25 },
  chrome: { c: [0.62, 0.62, 0.60], r: 0.16, m: 1, l: S, s: 0, d: 0.1 },
  chromeDull: { c: [0.50, 0.49, 0.47], r: 0.34, m: 1, l: S, s: 0, d: 0.1 },
  steel: { c: [0.36, 0.35, 0.34], r: 0.42, m: 1, l: P, s: 0.4, d: 0.2 },
  print: { c: [0.62, 0.62, 0.60], r: 0.6, l: S, s: 0, d: 0 },
  paint: { c: [0.138, 0.0096, 0.0132], r: 0.30, l: S, s: 0, d: 0.8 },             // faded dark red, the clear coat long since chalky (COAT_GLSL in cockpit-mat.js)
  paintInner: { c: [0.088, 0.0066, 0.0100], r: 0.28, l: S, s: 0, d: 0.3 },
  bodyBlack: { c: [0.020, 0.020, 0.021], r: 0.62, l: P, s: 1.0, d: 0.8 },
  bed: { c: [0.125, 0.0105, 0.0140], r: 0.52, l: 5, s: 0, d: 0.9 },                // same paint inside the load bed, scuffed
  mirrorShell: { c: [0.017, 0.017, 0.018], r: 0.82, l: S, s: 0, d: 0.3 },
  steelDull: { c: [0.150, 0.140, 0.128], r: 0.62, m: 0, l: P, s: 0.6, d: 0.7 },
  tyre: { c: [0.026, 0.025, 0.024], r: 0.86, l: P, s: 0.8, d: 0.8 },
  gap: { c: [0.004, 0.004, 0.004], r: 0.95, l: P, s: 0, d: 0 },
};
