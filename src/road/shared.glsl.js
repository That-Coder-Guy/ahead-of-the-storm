// GLSL shared by the highway and the gravel roads: wetness model, rain rings, other vehicles' lamps and shadows,
// anisotropic sky reflections.
export const TRAFFIC_SLOTS = 3;

/** Replaces the default ambient lookups. Wet asphalt is a microfacet mirror seen at a grazing angle, so its lobe is
 *  stretched vertically: average several elevations instead of blurring in all directions. */
export const ROAD_AMBIENT = /* glsl */`
float gStretch = 0.0;                       /* 0 dry … 1 water film */
vec3 ambientDiffuse(vec3 P, vec3 N){ return ambient(N); }
vec3 ambientSpecular(vec3 P, vec3 R, float rough){
  R.y = max(R.y, 0.004);
  vec3 c = vec3(0.0);
  if (gStretch < 0.02) c = domeRadiance(normalize(R), 0.5 + rough*7.0);
  else {
    float a = rough*rough*2.2 + 0.004, lod = 0.4 + rough*5.0;
    c += domeRadiance(normalize(R + vec3(0., a*0.15, 0.)), lod)*0.34;
    c += domeRadiance(normalize(R + vec3(0., a*0.70, 0.)), lod)*0.30;
    c += domeRadiance(normalize(R + vec3(0., a*1.50, 0.)), lod)*0.22;
    c += domeRadiance(normalize(R + vec3(0., a*3.00, 0.)), lod + 0.5)*0.14;
  }
  return c;
}`;

export const ROAD_LIB = /* glsl */`
uniform vec4 uTPos[${TRAFFIC_SLOTS}];   /* xyz render space, ground centre; w: lamps on 0..1 */
uniform vec4 uTDir[${TRAFFIC_SLOTS}];   /* xy forward (x,z); z half length; w half width (0: slot unused) */
uniform vec4 uTCol[${TRAFFIC_SLOTS}];   /* rgb body colour, w height */

/* exact average of an interval [c−hw, c+hw] over a pixel of width fw */
float boxCov(float x, float c, float hw, float fw){ fw = max(fw, 1e-4); return max(0.0, min(x + 0.5*fw, c + hw) - max(x - 0.5*fw, c - hw))/fw; }
/* average of a pulse train: on for the first d of every T */
float pulseCov(float x, float T, float d, float fw){
  fw = max(fw, 1e-3); float a = x - 0.5*fw, b = x + 0.5*fw;
  return (floor(b/T)*d + min(mod(b, T), d) - floor(a/T)*d - min(mod(a, T), d))/fw;
}
/* rings of raindrops landing on water: returns a normal offset */
vec2 rainRings(vec2 p, float rain){
  vec2 n = vec2(0.0);
  for (int l = 0; l < 3; l++) {
    float size = l == 0 ? 0.17 : l == 1 ? 0.11 : 0.23; vec2 q = (l == 1 ? p.yx*vec2(1., -1.) : p)/size + float(l)*7.3, c = floor(q);
    float t = uTime*(l == 2 ? 1.35 : 1.9) + hash12(c + 3.7)*9.0, k = fract(t); vec2 h = hash22(mod(c, 512.0) + floor(t)*vec2(1.7, 3.1));
    if (fract(h.x*7.13 + h.y*3.77) > rain*1.25) continue;
    vec2 d = q - c - (0.3 + 0.4*h); float r = length(d), w = r - k*0.42; 
    n += d/max(r, 1e-3)*sin(w*70.0)*exp(-w*w*900.0)*(1.0 - k)*(1.0 - k);
  }
  return n;
}
/* ambient light blocked by vehicles standing over P, and their dark image in the wet road */
float vehicleOcclusion(vec3 P){
  float o = 1.0;
  for (int i = 0; i < ${TRAFFIC_SLOTS}; i++) { vec4 D = uTDir[i]; if (D.w <= 0.0) continue; vec2 d = P.xz - uTPos[i].xz;
    vec2 q = abs(vec2(dot(d, D.xy), dot(d, vec2(-D.y, D.x)))) - D.zw; float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    o *= 1.0 - 0.93*(1.0 - smoothstep(-0.55, 0.85, e)); }
  return o;
}
vec4 vehicleMirror(vec3 P, vec3 R){          /* rgb body radiance factor, a hit */
  vec4 res = vec4(0.0); float best = 1e9;
  for (int i = 0; i < ${TRAFFIC_SLOTS}; i++) { vec4 D = uTDir[i]; if (D.w <= 0.0) continue; vec3 d = P - uTPos[i].xyz; if (dot(d.xz, d.xz) > 9.0e4) continue;
    vec2 rt = vec2(-D.y, D.x); vec3 o = vec3(dot(d.xz, D.xy), d.y - uTCol[i].w*0.56, dot(d.xz, rt)), v = vec3(dot(R.xz, D.xy), R.y, dot(R.xz, rt)); v += step(abs(v), vec3(1e-5))*1e-5;
    vec3 h = vec3(D.z, uTCol[i].w*0.44, D.w), a = (-h*sign(v) - o)/v, b = (h*sign(v) - o)/v; float n = max(a.x, max(a.y, a.z)), f = min(b.x, min(b.y, b.z));
    if (f > max(n, 0.0) && n < best) { best = n; res = vec4(uTCol[i].rgb, smoothstep(0.0, 0.08*max(n, 1.0) + 0.05, f - max(n, 0.0))); } }
  if (res.a > 0.0) res.a *= exp(-max(best, 0.0)*(uHaze.y + 1.6*PRECIP_EXT*stormRain(P.xz)));   /* the air between dims it like the vehicle itself */
  return res;
}
/* light of other vehicles' lamps on the road */
vec3 vehicleLamps(Surface s, vec3 P, vec3 V){
  vec3 c = vec3(0.0); s.roughness = max(s.roughness, 0.13);
  for (int i = 0; i < ${TRAFFIC_SLOTS}; i++) { vec4 D = uTDir[i]; float on = uTPos[i].w; if (D.w <= 0.0 || on <= 0.0) continue;
    vec3 f = vec3(D.x, 0.0, D.y), rt = vec3(-D.y, 0.0, D.x), base = uTPos[i].xyz;
    for (int k = 0; k < 2; k++) {
      vec3 side = rt*D.w*(k == 0 ? 0.72 : -0.72);
      vec3 h = base + f*(D.z + 0.05) + side + vec3(0., 0.78, 0.), d = h - P; float r2 = dot(d, d), r = sqrt(r2); d /= r; float fw = -dot(d, f);
      if (fw > 0.0) { float az = dot(d, rt)/fw, el = d.y; float I = smoothstep(0.0, 2.6, fw*r)*(exp(-az*az*9.0) + 0.04)*(0.05 + smoothstep(0.004, 0.03, el)*exp(-el*3.0)); c += directLight(s, V, d, vec3(1.0, 0.90, 0.74)*on*I*85.0/(r2 + 1.0)); }
      h = base - f*(D.z + 0.03) + side + vec3(0., 0.95, 0.); d = h - P; r2 = dot(d, d); d /= sqrt(r2); fw = dot(d, f);
      if (fw > 0.0) c += directLight(s, V, d, vec3(1.0, 0.03, 0.015)*on*0.45*fw*fw/(r2 + 1.0));
    } }
  return c;
}
/* light sent straight back to the lamps by glass beads: E is irradiance on the surface */
vec3 retro(vec3 P, vec3 N, vec3 colour, float gain){
  vec3 c = vec3(0.0); if (uHeadlight <= 0.001 || uMirror > 0.5) return c;
  for (int i = 0; i < 2; i++) { vec3 L; vec3 E = headlightAt(P, i, L); c += E*sqrt(max(dot(N, L), 0.0)); }
  return c*colour*gain;
}
`;
