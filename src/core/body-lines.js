// The lines of the sheet metal that more than one place has to know: the hood is drawn by the cockpit, reflected in the windshield and hit by
// hail and rain. Truck space, metres (dims.js). Section 6 of the measurements: GM's own drawing, checked against photos.
import { table } from './dims.js';

/** Centre line of the hood [z, y], from the lip on the grille back to the cowl */
export const HOOD_PROFILE = [[-2.354, 1.041], [-2.349, 1.053], [-2.338, 1.068], [-2.315, 1.086], [-2.288, 1.098], [-2.249, 1.113], [-2.208, 1.124], [-2.168, 1.134], [-2.127, 1.142], [-2.086, 1.149], [-1.957, 1.169], [-1.828, 1.188], [-1.698, 1.205], [-1.568, 1.220], [-1.449, 1.232], [-1.330, 1.243], [-1.211, 1.253]];
/** The gap between hood and fender [z, y]; it runs at x .801 in front to .846 at the cowl */
export const HOOD_GAP = [[-2.199, 1.018], [-2.193, 1.036], [-2.181, 1.051], [-2.163, 1.065], [-2.140, 1.075], [-2.110, 1.086], [-2.047, 1.101], [-1.909, 1.125], [-1.801, 1.141], [-1.694, 1.155], [-1.586, 1.166], [-1.478, 1.177], [-1.369, 1.187], [-1.270, 1.195], [-1.171, 1.202], [-1.072, 1.207], [-1.012, 1.210]];
/** Plan of the front lip and of the rear edge [x, z] */
export const HOOD_LIP = [[0, -2.354], [0.192, -2.334], [0.372, -2.306], [0.569, -2.264], [0.675, -2.237], [0.796, -2.201]], HOOD_REAR = [[0, -1.213], [0.238, -1.205], [0.437, -1.180], [0.585, -1.153], [0.728, -1.110], [0.839, -1.062]];

const profile = table(HOOD_PROFILE), gap = table(HOOD_GAP), sweep = table([[0, 0], [0.192, 0.020], [0.372, 0.048], [0.569, 0.090], [0.796, 0.153]]);
export const gapY = gap, hoodLipZ = table(HOOD_LIP, true), hoodRearZ = table(HOOD_REAR, true);
export const gapX = z => 0.846 - 0.045 * Math.min(1, Math.max(0, (z + 1.062) / -1.139));
/** The smooth height of the hood. The nose is a shallow V in plan, so in front the centre line's shape comes later the further out one goes. */
export function hoodY(x, z) {
  const a = Math.abs(x), c = profile(z - sweep(a) * Math.min(1, Math.max(0, (-1.8 - z) / 0.4))); return c - (c - gap(z)) * Math.min(1, a / 0.83) ** 2.6;
}
/** The same for shaders, within a centimetre between z −2.25 and −1.1 */
export const HOOD_GLSL = /* glsl */`
float hoodTop(vec2 p){ float a = min(abs(p.x)/0.83, 1.0), f = clamp((-1.8 - p.y)/0.4, 0.0, 1.0), z = p.y - f*abs(p.x)*(0.1 + 0.115*abs(p.x));
  float t = max(-1.21 - z, 0.0), n = max(t - 0.95, 0.0); return 1.253 - t*(0.0762 + t*0.0488) - n*n - 0.0535*pow(a, 2.6); }`;

/** Centre line of the roof and of the cab's back [z, y], and the crown of the roof [x, y] */
export const ROOF_PROFILE = [[-0.544, 1.722], [-0.524, 1.732], [-0.498, 1.742], [-0.472, 1.750], [-0.446, 1.756], [-0.401, 1.764], [-0.356, 1.770], [-0.312, 1.774], [-0.267, 1.777], [-0.222, 1.779], [-0.110, 1.784], [0, 1.787], [0.078, 1.788], [0.156, 1.787], [0.234, 1.785], [0.273, 1.781], [0.297, 1.772], [0.312, 1.756]];
export const ROOF_CROWN = [[0, 1.783], [0.169, 1.781], [0.340, 1.777], [0.457, 1.771], [0.574, 1.760], [0.667, 1.747], [0.682, 1.742], [0.699, 1.729], [0.719, 1.701]];
export const CAB_BACK = [[0.312, 1.756], [0.322, 1.722], [0.330, 1.669], [0.340, 1.588], [0.348, 1.520], [0.355, 1.452], [0.362, 1.379], [0.368, 1.306], [0.372, 1.243], [0.374, 1.180], [0.374, 0.696], [0.372, 0.579], [0.368, 0.469], [0.363, 0.415], [0.358, 0.391], [0.349, 0.387]];
/** Wheel arches [z, y]: flat-topped, not circles */
export const ARCH_FRONT = [[-1.991, 0.459], [-1.985, 0.659], [-1.977, 0.707], [-1.965, 0.743], [-1.947, 0.779], [-1.923, 0.809], [-1.898, 0.828], [-1.850, 0.849], [-1.791, 0.862], [-1.705, 0.871], [-1.569, 0.876], [-1.475, 0.877], [-1.401, 0.875], [-1.326, 0.867], [-1.265, 0.849], [-1.222, 0.822], [-1.180, 0.773], [-1.151, 0.717], [-1.124, 0.645], [-1.103, 0.563], [-1.088, 0.495], [-1.068, 0.387]];
export const ARCH_REAR = [[1.284, 0.380], [1.316, 0.434], [1.341, 0.527], [1.370, 0.641], [1.387, 0.696], [1.410, 0.744], [1.444, 0.785], [1.487, 0.812], [1.544, 0.829], [1.600, 0.837], [1.739, 0.843], [1.863, 0.843], [1.981, 0.836], [2.045, 0.825], [2.096, 0.806], [2.138, 0.773], [2.172, 0.721], [2.205, 0.642], [2.236, 0.547], [2.254, 0.473], [2.266, 0.419]];
/** Outer skin of the cab's back by height */
export const cabBackZ = table(CAB_BACK.map(([z, y]) => [y, z]).reverse());
const roofZ = table(ROOF_PROFILE), crown = table(ROOF_CROWN);
export const roofY = (x, z) => roofZ(z) - ROOF_CROWN[0][1] + crown(Math.abs(x));
