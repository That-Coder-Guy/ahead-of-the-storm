// Colours (linear) and finishes of the 1997 Work Truck: Victory Red gone chalky, gray vinyl inside. Estimated from photos in neutral light,
// hue better than brightness. r: roughness, m: metalness, l: detail layer, s: relief strength, d: how much dust it holds.
import { LAYER_VINYL, LAYER_PLASTIC, LAYER_CLOTH, LAYER_FELT, LAYER_SMOOTH } from './cockpit-geo.js';
const V = LAYER_VINYL, P = LAYER_PLASTIC, C = LAYER_CLOTH, F = LAYER_FELT, S = LAYER_SMOOTH;
const RED = [0.287, 0.016, 0.018], CHARCOAL = [0.027, 0.028, 0.033];
export const PAL = {
  // ---- cab
  trim: { c: [0.262, 0.250, 0.244], r: 0.60, l: V, s: 0.8, d: 0.4 },              // interior gray: dash, doors, pillars, rear header
  trimFine: { c: [0.262, 0.250, 0.244], r: 0.52, l: P, s: 0.35, d: 0.3 },         // the same in hard plastic: handles, bezels, brackets
  seat: { c: [0.305, 0.296, 0.283], r: 0.42, l: V, s: 1.0, d: 0.2 },              // vinyl bench and head restraints
  belt: { c: [0.280, 0.270, 0.260], r: 0.85, l: C, s: 0.5, d: 0.1 },
  headliner: { c: [0.580, 0.550, 0.490], r: 0.55, l: V + 0.25, s: 0.6, d: 0 },    // vinyl; the quarter asks for its holes (cockpit-mat.js)
  visor: { c: [0.232, 0.222, 0.216], r: 0.95, l: F, s: 1.0, d: 0 },               // covered in cloth of the trim's colour
  doorCarpet: { c: [0.200, 0.194, 0.192], r: 1.0, l: F, s: 2.4, d: 0.2 },         // fuzzy lower face of the doors
  mesh: { c: [0.045, 0.044, 0.045], r: 0.75, l: C, s: 2.0, d: 0.3 },             // speaker cloth
  flag: { c: [0.600, 0.040, 0.026], r: 0.45, l: S, s: 0, d: 0.1 },                // "unlocked", beside the door handle
  jamb: { c: [0.042, 0.003, 0.004], r: 0.60, l: S, s: 0, d: 0 },                  // painted frame of the door, seen in the depth between two seals
  label: { c: [0.62, 0.62, 0.60], r: 0.6, l: S, s: 0, d: 0 },
  domeLens: { c: [0.600, 0.500, 0.350], r: 0.28, l: S, s: 0, d: 0 },              // milky
  readLens: { c: [0.200, 0.200, 0.195], r: 0.12, l: S, s: 0, d: 0 },              // clear, over a dull bowl
  border: { c: [0.007, 0.007, 0.008], r: 0.25, l: S, s: 0, d: 0 },                // black print on glass
  floor: { c: [0.010, 0.010, 0.012], r: 0.55, l: P, s: 1.6, d: 0.7 },             // black rubber
  wheelRim: { c: CHARCOAL, r: 0.40, l: V, s: 0.22, d: 0.05 },
  charcoal: { c: CHARCOAL, r: 0.55, l: V, s: 0.55, d: 0.25 },                     // airbag pad, column, stalk, shifter, window crank
  recess: { c: [0.023, 0.023, 0.024], r: 0.50, l: P, s: 0.6, d: 0.3 },            // the dark hollow in the dash
  recessRim: { c: [0.023, 0.023, 0.024], r: 0.35, l: P, s: 0.4, d: 0.3 },
  faceplate: { c: [0.016, 0.016, 0.017], r: 0.60, l: P, s: 0.4, d: 0.2 },         // radio and heater
  radioWindow: { c: [0.016, 0.016, 0.017], r: 0.08, l: S, s: 0, d: 0 },
  knob: { c: [0.141, 0.147, 0.150], r: 0.40, l: P, s: 0.4, d: 0.2 },              // heater and lamp switch
  clusterPlate: { c: [0.013, 0.013, 0.014], r: 0.85, l: P, s: 0.5, d: 0 },
  print: { c: [0.75, 0.76, 0.73], r: 0.6, l: S, s: 0, d: 0 },
  needle: { c: [1.0, 0.48, 0.017], r: 0.45, l: S, s: 0, d: 0 },
  needleSmall: { c: [1.0, 0.38, 0.026], r: 0.45, l: S, s: 0, d: 0 },
  warning: { c: [0.91, 0.16, 0.017], r: 0.45, l: S, s: 0, d: 0 },                 // blocks on the dials, the light bar under the gear letters
  buckle: { c: [0.68, 0.114, 0.038], r: 0.45, l: S, s: 0, d: 0.1 },
  reflector: { c: [0.223, 0.004, 0.006], r: 0.15, l: S, s: 0, d: 0.1 },           // in the door
  steel: { c: [0.36, 0.35, 0.34], r: 0.42, m: 1, l: P, s: 0.4, d: 0.2 },          // tongues, screws
  // ---- outside
  paint: { c: RED, r: 0.30, l: S, s: 0, d: 0.8 },                                 // sides and gate
  paintTop: { c: [0.342, 0.048, 0.045], r: 0.50, l: S, s: 0, d: 0.8 },            // hood and roof, which the sun has bleached
  chalk: { c: [0.491, 0.138, 0.138], r: 0.70, l: S, s: 0, d: 0.8 },               // patches on those two, blended in by the shader
  bed: { c: [0.220, 0.008, 0.009], r: 0.35, l: 5, s: 0, d: 0.9 },                 // the same red inside the bed, scuffed; its floor is rougher (shader)
  grille: { c: [0.054, 0.065, 0.080], r: 0.55, l: P, s: 0.6, d: 0.6 },            // grille and lamp surrounds, one dull blue-gray moulding
  mirrorShell: { c: [0.005, 0.005, 0.006], r: 0.40, l: P, s: 0.5, d: 0.3 },
  cowl: { c: [0.019, 0.021, 0.024], r: 0.72, l: P, s: 1.0, d: 0.8 },
  cowlBleached: { c: [0.093, 0.093, 0.093], r: 0.85, l: P, s: 1.0, d: 0.8 },
  airDam: { c: [0.012, 0.012, 0.014], r: 0.75, l: P, s: 0.8, d: 0.8 },
  chrome: { c: [0.552, 0.565, 0.578], r: 0.05, m: 1, l: S, s: 0, d: 0.1 },
  chromeWorn: { c: [0.552, 0.565, 0.578], r: 0.15, m: 1, l: S, s: 0, d: 0.3 },
  gold: { c: [0.552, 0.371, 0.107], r: 0.30, l: S, s: 0, d: 0.1 },                // bowtie
  amber: { c: [0.610, 0.107, 0.004], r: 0.10, l: S, s: 0, d: 0.1 },
  parkLens: { c: [0.672, 0.617, 0.479], r: 0.20, l: S, s: 0, d: 0.1 },
  tailLamp: { c: [0.250, 0.003, 0.008], r: 0.08, l: S, s: 0, d: 0.1 },
  wheelPaint: { c: [0.380, 0.380, 0.370], r: 0.40, l: S, s: 0, d: 0.6 },
  tyre: { c: [0.022, 0.022, 0.022], r: 0.87, l: P, s: 0.8, d: 0.8 },
  tyreDusty: { c: [0.100, 0.098, 0.094], r: 0.87, l: P, s: 0.8, d: 0.8 },
  bumper: { c: [0.021, 0.020, 0.023], r: 0.45, l: P, s: 0.6, d: 0.6 },            // painted steel step
  // ---- both
  seal: { c: [0.007, 0.007, 0.008], r: 0.75, l: P, s: 0.7, d: 0.4 },
  gap: { c: [0.004, 0.004, 0.004], r: 0.95, l: P, s: 0, d: 0 },                   // depths nobody looks into
};
