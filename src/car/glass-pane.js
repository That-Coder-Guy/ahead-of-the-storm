// The windshield itself, for whatever is seen through it (glass-shade.js) or stands behind it (glass-wipers.js): the black border, the green tint
// with the blue band, and the dash mirrored in its inner face. GLSL; needs WORLD_LIB and `uniform mat4 modelMatrix` (truck space → render space).
import { DASH, MAP, padY } from '../core/dims.js';
import { PAL } from './cockpit-palette.js';

const f = x => x.toFixed(4), rgb = c => `vec3(${c.map(f).join(', ')})`;

/** Black ceramic border, 1 = solid, px = millimetres per pixel. What the covers of the pillars and the headliner leave of it to be seen from inside: a line on
    top, a little more at the sides, 30 mm at the foot with wide sweeps into the corners. Along the foot it ends in a screen of dots that shrink to nothing. */
export const FRIT_GLSL = /* glsl */`float frit(vec2 uv, float px){
  vec2 e = vec2((1.0 - abs(uv.x*2.0 - 1.0))*(984.0 - 235.0*uv.y), uv.y*705.0); if (min(e.x - 45.0, min(e.y - 175.0, 660.0 - e.y)) > 0.0) return 0.0;
  vec2 q = min(e - vec2(9.0, 30.0) - 130.0, 0.0), t = min(vec2(e.x - 9.0, 702.0 - e.y) - 14.0, 0.0);      /* mm inside the border, from the centres of the corner rounds */
  float d = min(q.x < 0.0 && q.y < 0.0 ? 130.0 - length(q) : min(e.x - 9.0, e.y - 30.0), t.x < 0.0 && t.y < 0.0 ? 14.0 - length(t) : 702.0 - e.y);
  float a = max(px, 0.3), solid = smoothstep(0.6*a, -0.6*a, d), fade = 1.0 - d/mix(2.5, 16.0, smoothstep(190.0, 70.0, e.y)); if (solid >= 1.0 || fade <= 0.0) return solid;
  float ink = 0.72*fade, r = 2.4; if (e.y > 190.0) return max(solid, ink); vec2 c = fract(mat2(0.7071, 0.7071, -0.7071, 0.7071)*uv*vec2(1570.0, 705.0)/r) - 0.5;
  float dots = smoothstep(0.5*a/r, -0.5*a/r, length(c) - 0.5642*sqrt(ink)); return max(solid, mix(dots, ink, smoothstep(0.25, 0.60, a/r))); }`;

/** What the laminated glass lets through: a breath of green, darker at grazing angles. c = cosine between view and glass. */
export const TINT_GLSL = /* glsl */`vec3 greenGlass(float c){ float x = 1.0 - c; return pow(vec3(0.80, 0.88, 0.84), vec3(1.0/sqrt(1.0 - (1.0 - c*c)*0.43)))*(1.0 - 1.0*x*x*x*x*x); }`;
/** The same with the blue shade band, whose strength was read off two photos by comparing clouds in it with the same clouds below: from nothing at
    84 % of the height to full at 95 %, red going first. The dye is clear blue, not a curtain: a third of the green and half the blue come through.
    Measured under a white sky it would turn the orange clouds of an evening neon green, so in red light it passes more red than that sky could show. */
export const BAND_GLSL = /* glsl */`vec3 glassTint(float c, vec2 uv, float px){
  vec3 t = greenGlass(c); float w = smoothstep(0.835, 0.95, uv.y);
  if (w > 0.0) t *= exp(w*mix(${rgb([0.030, 0.280, 0.480].map(Math.log))}, ${rgb([0.125, 0.205, 0.350].map(Math.log))}, smoothstep(0.20, 0.75, 1.0 - uKeyColor.b/max(uKeyColor.r, 1e-4))));
  return t*mix(1.0, 0.012, frit(uv, px));
}`;

/** The pale pad of the dash in the inside of the glass, the veil every driver of a truck with a gray interior knows at noon. p: where the look goes through
    the glass, dt: its direction, nt: normal of the glass, all in truck space; up: skylight, sun: 0..1. Fresnel for unpolarised light at the true
    angle (51° looking level), from the inner face and, dimmed by the tint, from the outer. */
export const PAD_GLSL = /* glsl */`vec3 padMirrored(vec3 p, vec3 dt, vec3 nt, vec3 up, float sun){
  vec3 rt = reflect(dt, nt); float fall = rt.y - 0.17*rt.z; if (fall > -0.03) return vec3(0.0);   /* the pad slopes down to the glass */
  float t = (${f(padY(0))} + 0.17*p.z - p.y)/fall; if (t < 0.0) return vec3(0.0); vec3 q = p + rt*t;
  float in_ = smoothstep(${f(DASH.frontZ)} - 0.02, ${f(DASH.frontZ)} + 0.05, q.z)*(1.0 - smoothstep(${f(DASH.backZ)} - 0.05, ${f(DASH.backZ)} + 0.03, q.z));
  float c = abs(dot(dt, nt)), g = sqrt(1.3104 + c*c), a = (g - c)/(g + c), b = (c*(g + c) - 1.0)/(c*(g - c) + 1.0), F = 0.5*a*a*(1.0 + b*b);
  vec3 tint = greenGlass(c); vec3 seen = F*(1.0 + (1.0 - F)*(1.0 - F)*tint*tint); if (in_ <= 0.0) return up*0.006*seen;
  vec3 n = normalize(mat3(modelMatrix)*vec3(0.0, 1.0, 0.0)), P = (modelMatrix*vec4(q, 1.0)).xyz;
  float grain = 0.85 + 0.3*textureLod(tNoise, q.xz*3.0, 1.0).r, vent = 1.0 - 0.6*smoothstep(0.024, 0.018, abs(q.z + 0.874))*smoothstep(0.392, 0.385, abs(q.x));   /* defroster */
  float sky = max(dot(n, uKeyDir), 0.0)*sun, lit = in_*sky > 0.0 ? shadowMaps(P, n)*sky : 0.0;
  vec2 mp = mat2(${f(Math.cos(MAP.turn))}, ${f(Math.sin(MAP.turn))}, ${f(-Math.sin(MAP.turn))}, ${f(Math.cos(MAP.turn))})*(q.xz - vec2(${f(MAP.x)}, ${f(MAP.z)})); mp = abs(mp) - vec2(${f(MAP.w / 2)}, ${f(MAP.h / 2)}); float map = smoothstep(0.004, -0.002, max(mp.x, mp.y));   /* the folded road map lying on the dash */
  vec3 pad = mix(${rgb(PAL.trim.c)}*grain*vent, vec3(0.44, 0.43, 0.38)*(0.7 + 0.6*textureLod(tNoise, q.xz*vec2(2.0, 9.0), 1.0).g), map);
  return (pad*in_*(up*0.65 + uKeyColor*lit/PI)*vec3(0.80, 0.88, 0.84) + up*0.006)*seen;     /* what lights the pad has come through the glass once already */
}`;
export const PANE_GLSL = [FRIT_GLSL, TINT_GLSL, BAND_GLSL, PAD_GLSL].join('\n');
