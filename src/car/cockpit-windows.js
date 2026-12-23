// Where the cab is open to the light: windshield, two door windows, rear window, each as a plane with an outline. The shaders ask which window a
// mirror ray or a lamp shines through (windowMask), and the page asks the same about the sun (through). Truck space.
import { SIDE_GLASS_Z, REAR_WINDOW as R } from '../core/dims.js';

const f = x => (+x.toFixed(5)).toString().replace(/^(-?\d+)$/, '$1.0');
// windshield: the straight line from its foot to its head, with a bow that grows with the square of x; the visible part of it. Doors: a plane that leans in with height
const FOOT = [1.248, -1.133], RUN = 0.565, RISE = 0.457, BOW = 0.1275, HALF = [0.800, 0.655], VIEW = [1.275, 1.690];
const LEAN = 0.345, SIDE = 1.2917, SILL = 1.167, HEAD = 1.660, AFT = 0.155, front = y => Math.max(SIDE_GLASS_Z, SIDE_GLASS_Z + 1.035 * (y - 1.307)) + 0.02;
const BACK = [R.y0 + 0.03, R.y1 - 0.03], BACK_Z = (R.z0 + R.z1) / 2, BACK_HALF = [R.half0 - 0.03, (R.half1 - R.half0) / (R.y1 - R.y0)];
const mid = ([a, b]) => f((a + b) / 2), half = ([a, b]) => f((b - a) / 2);

export const WINDOW_MASK_GLSL = /* glsl */`
/* 1 inside a rectangle given by its centre and half size, falling to 0 across a margin 2s wide on its edges; it is wider than that itself. No margin: the window lies behind the ray */
float rectMask(vec2 p, vec2 c, vec2 half_, float s){ if (s <= 0.0) return 0.0; vec2 t = clamp((half_ - abs(p - c))*(0.5/s) + 0.5, 0.0, 1.0); t *= t*(3.0 - 2.0*t); return t.x*t.y; }
float windowMask(vec3 p, vec3 d, float rough){
  float m = 0.0, w = 0.012 + rough*0.22;
  /* The glass is bowed: back at the sides by the square of x.
     Solved exactly. A rough surface right beside a pane (header, pillars) sends its rays along it, some out and some in: those within the width of the lobe
     fade instead of jumping between hit and miss from pixel to pixel */
  float k = d.x*${f(BOW)}, c = max((p.z - ${f(FOOT[1])})*${f(RISE)} - (p.y - ${f(FOOT[0])})*${f(RUN)} - ${f(BOW)}*p.x*p.x, 1e-4), b = d.y*${f(RUN)} - d.z*${f(RISE)} + 2.0*k*p.x, o = smoothstep(-w, w, b); b = max(b, 0.5*w); float t = 2.0*c/(b + sqrt(b*b + 4.0*k*d.x*c));
  vec3 q = p + d*t; m = o*rectMask(vec2(q.x/mix(${HALF.map(f)}, sat((q.y - ${f(FOOT[0])})/${f(RISE)})), q.y), vec2(0.0, ${mid(VIEW)}), vec2(1.0, ${half(VIEW)}), w*min(t, 1.0) + 0.006);
  float sx = d.x < 0.0 ? -1.0 : 1.0, den = sx*d.x + ${f(LEAN)}*d.y;
  if (den > -w) { o = smoothstep(-w, w, den); t = max(${f(SIDE)} - ${f(LEAN)}*p.y - sx*p.x, 1e-4)/max(den, 0.5*w); q = p + d*t; float a = max(${f(SIDE_GLASS_Z)}, ${f(SIDE_GLASS_Z)} + 1.035*(q.y - 1.307)) + 0.02; m = max(m, o*rectMask(q.zy, vec2(0.5*(${f(AFT)} + a), ${mid([SILL, HEAD])}), vec2(max(0.5*(${f(AFT)} - a), 0.001), ${half([SILL, HEAD])}), w*min(t, 1.0) + 0.006)); }
  if (d.z > 1e-3) { t = (${f(BACK_Z)} - p.z)/d.z; q = p + d*t; m = max(m, rectMask(vec2(q.x/(${f(BACK_HALF[0])} + ${f(BACK_HALF[1])}*(q.y - ${f(R.y0)})), q.y), vec2(0.0, ${mid(BACK)}), vec2(1.0, ${half(BACK)}), t > 0.0 ? w*min(t, 1.0) + 0.006 : 0.0)); }
  return m;
}`;

/** Does the ray from p along d ({x, y, z}) leave the cab through a window? 1 or 0. */
export function through(p, d) {
  const k = d.x * BOW, c = (p[2] - FOOT[1]) * RISE - (p[1] - FOOT[0]) * RUN - BOW * p[0] * p[0], b = d.y * RUN - d.z * RISE + 2 * k * p[0]; let t = 2 * c / Math.max(b + Math.sqrt(Math.max(b * b + 4 * k * d.x * c, 0)), 1e-5);
  if (t > 0) { const y = p[1] + d.y * t; if (y > VIEW[0] && y < VIEW[1] && Math.abs(p[0] + d.x * t) < HALF[0] + (HALF[1] - HALF[0]) * (y - FOOT[0]) / RISE) return 1; }
  const s = Math.sign(d.x) || 1, den = s * d.x + LEAN * d.y;
  if (den > 1e-3) { t = (SIDE - LEAN * p[1] - s * p[0]) / den; const y = p[1] + d.y * t, z = p[2] + d.z * t; if (t > 0 && y > SILL && y < HEAD && z > front(y) && z < AFT) return 1; }
  if (d.z > 0) { t = (BACK_Z - p[2]) / d.z; const y = p[1] + d.y * t; if (y > BACK[0] && y < BACK[1] && Math.abs(p[0] + d.x * t) < BACK_HALF[0] + BACK_HALF[1] * (y - R.y0)) return 1; } return 0;
}
