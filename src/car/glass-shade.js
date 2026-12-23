// How the glass and the water on it look: refraction of the finished exterior frame, glints, veils and tints.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { WORLD_LIB, SKY_LIB } from '../core/glsl.js';
import { DASH, HOOD, BED, MAP, padY } from '../core/dims.js';
import { HOOD_GLSL } from '../core/body-lines.js';
import { WINDOW_GLSL } from './glass-geometry.js';
import { BLADES } from './glass-wipers.js';
import { C, COAT_GLSL } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';

const f = x => x.toFixed(4), rgb = c => `vec3(${c.map(f).join(', ')})`;

/* Light that is the same (or changes slowly) over a whole pane is worked out at its corners, not at every pixel. */
const LIGHT = ['vec3 vAmb', 'vec3 vUp', 'vec3 vFlash', 'vec3 vFlashUp', 'vec3 vHood', 'float vSun'].map(v => `varying ${v};`).join(' ') + ` /*
  vAmb: glow of the surroundings, vUp: skylight from above, vFlash: lightning on the pane, vFlashUp: on the dash, vHood: light the hood throws back, vSun: sunlight here */`;
const VERT = windshield => /* glsl */`
${SKY_LIB}
attribute vec3 aT; varying vec3 vPos, vT, vN, vTruck; varying vec2 vUv; ${LIGHT} uniform float uWetBody;
void main(){
  vUv = uv; vTruck = position; mat3 R = mat3(modelMatrix); vT = R*aT; vN = R*normal; vPos = (modelMatrix*vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix*(modelViewMatrix*vec4(position, 1.0));
  vec3 up = vec3(0.0, 1.0, 0.0), d = normalize(vPos - uCamPos); vUp = ambient(up); vAmb = (ambient(-d) + vUp)*0.5; vSun = cloudShadow(uCamPos)*step(0.0, uKeyDir.y); vFlash = flashIrradiance(vPos, normalize(vN)); vFlashUp = flashIrradiance(uCamPos, up);
  vHood = vUp + flashIrradiance(uCamPos, up)/PI; ${windshield
    ? `vHood = (vHood + uKeyColor*cloudShadow(uCarPos)*max(uKeyDir.y, 0.0)/PI)*${rgb(PAL.paintTop.c)}*(1.0 - 0.18*uWetBody);`
    : `vHood *= ${rgb(PAL.bed.c.map(x => x * 0.6))};`}
}`;

/** Black ceramic border, 1 = solid: a thin line on top, 20 mm at the sides, 30 at the bottom, lower corners rounded, the edge fading out in dots */
const FRIT = /* glsl */`float frit(vec2 uv){
  vec2 e = vec2((1.0 - abs(uv.x*2.0 - 1.0))*(984.0 - 235.0*uv.y) - 20.0, uv.y*705.0 - 30.0), q = min(e - 115.0, 0.0);   /* mm inside the border */
  float d = min(q.x < 0.0 && q.y < 0.0 ? 115.0 - length(q) : min(e.x, e.y), (1.0 - uv.y)*705.0 - 8.0); return smoothstep(5.0, -1.0, d); }`;

/** What laminated glass lets through: a breath of green, darker at grazing angles, blue shade band on top (paler in red light: pink morning
    clouds would turn leaf green behind it, which no eye used to that light sees), ceramic border.
    Needs frit() and vPos, vN, vUv. Everything outside the pane is seen through this, the water and dirt included. */
const TINT_FN = windshield => /* glsl */`
vec3 glassTint(){
  float c = abs(dot(normalize(vPos - uCamPos), normalize(vN))), path = 1.0/sqrt(1.0 - (1.0 - c*c)*0.43), x = 1.0 - c;
  vec3 t = pow(vec3(0.80, 0.88, 0.84), vec3(path))*(1.0 - 1.0*x*x*x*x*x);
${windshield ? /* glsl */`  /* the blue band at the top. Three numbers measured under a blue sky turn the orange clouds of an evening neon green; the dye lets through more red than that sky contained to show it */
  t *= mix(vec3(1.0), mix(vec3(0.005, 0.156, 0.283), vec3(0.066, 0.108, 0.205), smoothstep(0.20, 0.75, 1.0 - uKeyColor.b/max(uKeyColor.r, 1e-4))), smoothstep(0.82, 0.90, vUv.y))*mix(1.0, 0.012, frit(vUv));` : ''}
  return t;
}`;

const HOOD_MASK = /* glsl */`/* The truck's own hood is not in the exterior frame. Where a ray from o along d (truck space) meets it: distance past the nose, distance from the middle, 1 if it does */
${HOOD_GLSL}
vec3 hoodHit(vec3 d, vec3 o){
#ifdef WINDSHIELD
  if (d.y > -0.02) return vec3(0.0); vec3 h = o + d*((1.18 - o.y)/d.y); for (int i = 0; i < 2; i++) h = o + d*((hoodTop(h.xz) - o.y)/d.y);                /* it slopes toward the nose: close in on the place */
  return vec3(h.z - ${f(HOOD.endZ + 0.07)} - abs(h.x)*(0.1 + 0.115*abs(h.x)), abs(h.x), step(h.y, o.y));
#else
  if (o.z < 0.25 || d.y > -0.02 || d.z < 0.05) return vec3(0.0); vec3 h = o + d*((${f(BED.rim)} - o.y)/d.y);                /* rear window: the load bed */
  return vec3(${f(BED.outerRear)} - h.z, abs(h.x), step(${f(BED.rim - 0.2)}, o.y)*0.98);
#endif
}
/* how much of it a hit shows; grow > 0 includes a margin around it */
float hoodMask(vec3 q, float grow){
#ifdef WINDSHIELD
  return q.z*smoothstep(-0.05 - grow, 0.05 - grow, q.x)*(1.0 - smoothstep(0.90 + grow, 0.96 + grow, q.y));   /* fenders included */
#else
  return q.z*smoothstep(-0.02 - grow, 0.02 - grow, q.x)*(1.0 - smoothstep(0.93 + grow, 0.97 + grow, q.y));
#endif
}
`;

const LENS = taps => /* glsl */`
uniform sampler2D tExterior, tState, tDirt; uniform mat4 modelMatrix;
uniform vec2 uProj, uTexel, uSize; uniform float uMM; uniform vec4 uRect; /* pane inside the water texture, in its uv: offset, scale */
varying vec3 vPos, vT, vN, vTruck; varying vec2 vUv; ${LIGHT}

/* the world in direction d: the frame already rendered where it is on screen, the sky dome elsewhere */
vec3 exteriorAt(vec3 d, float lod){
  vec3 e = mat3(viewMatrix)*d; vec2 uv = e.xy*uProj*(0.5/max(-e.z, 0.02)) + 0.5;
  vec2 b = smoothstep(vec2(-0.10), vec2(0.0), min(uv, 1.0 - uv)); float in_ = b.x*b.y*smoothstep(0.05, 0.2, -e.z);
  vec3 c = vec3(0.0); if (in_ < 0.999) c = domeRadiance(d, max(lod - 1.0, 1.0)); if (in_ > 0.001) c = mix(c, textureLod(tExterior, uv, lod).rgb, in_);
  return min(c, vec3(300.0));
}
${HOOD_MASK}/* The same paint as createBodyMaterial, simplified: weathered red, and as much mirrored sky as the coat gives at this angle */
vec3 withHood(vec3 c, vec3 d, vec3 o){
  float k = hoodMask(hoodHit(d, o), 0.0);
#ifndef WINDSHIELD
  if (k > 0.0) c = mix(c, vHood, k);
#else
  if (k > 0.0) { float rough = mix(0.32, 0.10, uWetBody); c = mix(c, vHood + domeRadiance(normalize(mat3(modelMatrix)*vec3(d.x, -d.y, d.z)), 0.5 + rough*7.5)*coatMirror(max(-d.y, 0.02), rough, uWetBody), k); }
#endif
  return c;
}
float H(vec2 uv){ return textureLod(tState, uv, 0.0).r; }

/* the same for every look of a pixel: view ray, glass frame, ray inside the water, axes of the truck, how far the straight view clears the hood */
vec3 gD, gT, gB, gN, gIn; mat3 gTruck; float gClear;

/* the film a blade leaves behind: too thin for drops, still enough to make the view swim */
vec3 film(vec2 uv, float s){
  vec2 m = uv*uSize; vec2 z = (textureLod(tNoise, m*vec2(3.1, 2.3), 0.0).rg - 0.5)*0.12*s + (textureLod(tNoise, m*vec2(11.0, 8.0) + 0.3, ${taps > 1 ? '1.0' : '0.0'}).gr - 0.5)*0.07*s;
  return exteriorAt(gD - 0.33*(z.x*gT + z.y*gB), 0.6 + 1.6*s);
}
/* a drop, puddle or sheet: h = heights at the centre, left, right, below, above (mm) */
vec4 lens(float c, vec4 h, float a){
  vec2 g = vec2(h.y - h.x, h.w - h.z)/(2.0*uMM); float gg = dot(g, g), tame = 1.0/(1.0 + 0.35*gg); g *= sqrt(tame); gg *= tame;        /* tame the texel-sized cliffs at rims */
  float bend = abs(h.x + h.y + h.z + h.w - 4.0*c)/(uMM*uMM);
  vec3 n = normalize(gN - g.x*gT - g.y*gB), col; float into = dot(gIn, n), k = 1.0 - 1.7689*(1.0 - into*into);
  if (k < 0.0) col = domeRadiance(reflect(gIn, n), 5.0)*0.12;                      /* total reflection: the dark rim */
  else {
    float root = sqrt(k), x = 1.0 - root, fres = 0.02 + 0.98*x*x*x*x*x; vec3 d2 = 1.33*gIn + (root - 1.33*into)*n;      /* refract(gIn, -n, 1.33): root is its cosine */
    col = exteriorAt(d2, clamp(log2(1.0 + 210.0*bend) - ${taps > 1 ? '1.0' : '0.3'}, 0.0, 6.5)); if (dot(gTruck[1], d2) < -0.02) col = withHood(col, d2*gTruck, vTruck);
    /* the sun or a lightning bolt focused by the lens */
    float s = dot(d2, uKeyDir); if (s > 0.8 && vSun > 0.0) col += uKeyColor*vSun*(exp((s - 1.0)*900.0)*9.0 + exp((s - 1.0)*60.0)*0.12);
    col *= (1.0 - fres)*mix(0.96, 0.80, smoothstep(0.35, 0.9, sqrt(gg)));
  }
  return vec4(col*a, a);
}
/* what the water around uv does to the view. Radiance times coverage, coverage in a */
vec4 water(vec2 uv, vec2 dx, vec2 dy){
  vec2 e = uTexel; vec4 w = vec4(0.0); float thin = 0.0, veil = 0.0, n = 0.0;
  for (int i = 0; i < ${taps}; i++) {
    vec2 p = uv${taps === 1 ? '' : ' + (i == 0 ? dx*-0.55 - dy*0.2 : i == 1 ? dx*0.2 - dy*0.55 : i == 2 ? dx*0.55 + dy*0.2 : dy*0.55 - dx*0.2)*1.25'}; vec4 s = textureLod(tState, p, 0.0), h = vec4(H(p - vec2(e.x, 0.0)), H(p + vec2(e.x, 0.0)), H(p - vec2(0.0, e.y)), H(p + vec2(0.0, e.y)));
    float a = smoothstep(0.012, 0.085, (s.r*2.0 + dot(h, vec4(1.0)))/6.0);
    if (a > 0.0) w += lens(s.r, h, a); else if (s.g > 0.06) { thin += s.g; veil += smoothstep(0.06, 0.25, s.g); n++; }
  }
  veil *= gClear; if (veil > 0.0) w += vec4(film(uv, thin/n)*veil, veil);          /* all looks go the same way through a film, one will do */
  return w/${taps.toFixed(1)};
}`;

/** Everything on the glass except the tint. Output is premultiplied. */
function shade({ windshield, taps, dual }) {
  return /* glsl */`
#define CABIN
${windshield ? '#define WINDSHIELD' : ''}
${WORLD_LIB}
uniform float uWetBody;
${COAT_GLSL}
${LENS(taps)}
${FRIT}
${windshield ? '' : WINDOW_GLSL}
${TINT_FN(windshield)}
uniform float uFog, uDirt, uWet, uWater;${windshield ? ' uniform sampler2D tGlare;' : ''}
void main(){
  vec3 d = normalize(vPos - uCamPos), T = normalize(vT), N = normalize(vN), B = cross(T, N); T = cross(N, B);
  vec2 uv = uRect.xy + vUv*uRect.zw, mm = vUv*uRect.zw*uSize*1000.0;
  mat3 toTruck = transpose(mat3(modelMatrix));
  vec2 gx = dFdx(vUv), gy = dFdy(vUv);
  float sunSeen = vSun; vec3 amb = vAmb;
  vec4 o = vec4(0.0); float smear = 0.0;                                            /* premultiplied, alpha = what it hides */
  #define OVER(rgb, al) { float A_ = (al); o = vec4((rgb)*A_, A_) + o*(1.0 - A_); }
  if (uWater > 0.5) {
    /* ---- water: a few looks per pixel, spread over the blur circle of an eye focused on the road */
    vec3 dq = toTruck*d; gD = d; gT = T; gB = B; gN = N; gIn = refract(d, -N, 1.0/1.33); gTruck = mat3(modelMatrix); vec3 hood = hoodHit(dq, vTruck); gClear = 1.0 - hoodMask(hood, 0.06);
    vec4 w = water(uv, gx*uRect.zw, gy*uRect.zw);
${windshield ? '' : /* glsl */`    if (vTruck.z < 0.25) { /* near its edges the door glass has the outer half of the frame behind it */
      vec3 q = vTruck + dq*(0.022/max(abs(dq.x), 0.05)); w.rgb *= mix(0.05, 1.0, smoothstep(-0.006, 0.003, inWindow(q.zy))); }
`}    vec4 st = textureLod(tState, uv, 0.0); smear = st.g; float spray = min(st.b, 1.2); o = w;
    if (smear > 0.0 || spray > 0.0) {
      vec3 beyond = textureLod(tExterior, gl_FragCoord.xy/uRes, 4.5).rgb; beyond = mix(beyond, amb*0.10, hoodMask(hood, 0.0));   /* nothing bright shines through the hood */
      /* ---- a film too thin to refract just mists the view: micro-beads scatter light from around */
      float mist = smear*(1.0 - w.a)*(0.55 + 0.45*textureLod(tNoise, mm/28.0, 0.0).a);
      o += vec4(mix(beyond, amb, 0.35), 1.0)*0.20*mist*(1.0 - o.a);
      OVER(mix(amb, vec3(lum(amb)), 0.5)*1.25 + beyond*0.2, clamp(spray*0.55, 0.0, 0.75))
    }
  }
  /* ---- dirt: nearly invisible until the light comes from behind it */
  vec4 dirt = textureGrad(tDirt, ${windshield ? 'vUv, gx, gy' : 'vUv*0.62 + 0.21, gx*0.62, gy*0.62'});
${windshield ? '' : '  dirt.b = 0.0;   /* no wipers here */\n'}  float dust = (dirt.r*0.55 + dirt.a*0.35)*uDirt + dirt.b*(0.22 + 0.28*uDirt), k = dot(d, uKeyDir);
  float fwd = 0.03 + 0.55*exp((k - 1.0)*7.0) + 3.0*exp((k - 1.0)*60.0); float sh = sunSeen > 0.01 ? sunSeen : 0.0;
  vec3 lit = uKeyColor*sh*fwd*0.30 + amb*0.55 + vFlash*0.05;
  o.rgb += lit*dust*0.13; o.a += (1.0 - o.a)*dust*0.08;
  float bug = dirt.g*mix(1.0, 0.55, uWet); OVER((uKeyColor*sh*fwd*0.10 + amb*0.42)*vec3(0.62, 0.55, 0.34), bug*0.62)
  /* ---- all of the above sits on the outside, so it is seen through the tinted glass just like the road */
  vec3 T_ = glassTint(); o.rgb *= T_;
${windshield ? /* glsl */`
  o.rgb += textureLod(tGlare, gl_FragCoord.xy/uRes, 0.0).rgb*0.0035*(0.35 + smear + dirt.b*1.5);
  /* ---- the dash top mirrored in the inside of the glass */
  vec3 dt = toTruck*d, nt = toTruck*N, rt = reflect(dt, nt);
  float fall = rt.y - 0.17*rt.z; if (fall < -0.03) {   /* the pad slopes down to the glass */
    float t = (${f(padY(0))} + 0.17*vTruck.z - vTruck.y)/fall; vec3 q = vTruck + rt*t; float in_ = smoothstep(${f(DASH.frontZ)} - 0.02, ${f(DASH.frontZ)} + 0.05, q.z)*(1.0 - smoothstep(${f(DASH.backZ)} - 0.05, ${f(DASH.backZ)} + 0.03, q.z))*step(0.0, t);
    float cosi = abs(dot(dt, nt)), x5 = pow(1.0 - cosi, 5.0), F = 2.0*(0.043 + 0.957*x5);
    vec3 up = normalize(mat3(modelMatrix)*vec3(0.0, 1.0, 0.0)), P = (modelMatrix*vec4(q, 1.0)).xyz;
    float grain = 0.85 + 0.3*textureLod(tNoise, q.xz*3.0, 1.0).r, vent = 1.0 - 0.6*smoothstep(0.024, 0.018, abs(q.z + 0.874))*smoothstep(0.392, 0.385, abs(q.x));   /* defroster */
    float sky = max(dot(up, uKeyDir), 0.0)*vSun, lit_ = in_*sky > 0.0 ? shadowMaps(P, up)*sky : 0.0;
    vec2 mp = mat2(${f(Math.cos(MAP.turn))}, ${f(Math.sin(MAP.turn))}, ${f(-Math.sin(MAP.turn))}, ${f(Math.cos(MAP.turn))})*(q.xz - vec2(${f(MAP.x)}, ${f(MAP.z)})); mp = abs(mp) - vec2(${f(MAP.w / 2)}, ${f(MAP.h / 2)}); float map = smoothstep(0.004, -0.002, max(mp.x, mp.y));   /* the folded road map lying on the dash */
    vec3 dash = mix(${rgb(PAL.trim.c)}*grain*vent, vec3(0.44, 0.43, 0.38)*(0.7 + 0.6*textureLod(tNoise, q.xz*vec2(2.0, 9.0), 1.0).g), map)*(vUp*0.75 + uKeyColor*lit_/PI + vFlashUp*0.2);
    o.rgb += (dash*in_ + amb*0.006)*F;
  }` : /* glsl */`
  o.rgb += amb*0.004;`}
  /* ---- breath on the inside when the rain turns the glass cold: it starts in the corners */
  if (uFog > 0.001) {
    vec2 c = ${windshield ? 'abs(vUv*2.0 - 1.0)' : 'vec2(abs(vUv.x*2.0 - 1.0), 1.0 - vUv.y)'}; float edge = max(pow(c.x, 7.0), ${windshield ? 'max(smoothstep(0.30, 0.0, vUv.y)*0.0, pow(c.y, 9.0)*step(0.5, vUv.y))' : 'pow(c.y, 4.0)*0.7'});
    float n = textureLod(tNoise, mm/2600.0, 0.0).r; float fog = smoothstep(0.30, 1.35, edge*0.9 + (n - 0.5)*0.5 + uFog*0.45)*uFog*(0.93 + 0.14*textureLod(tNoise, mm/60.0, 0.0).a);
    OVER(mix(textureLod(tExterior, mix(gl_FragCoord.xy/uRes, vec2(0.5), 0.25), 7.5).rgb, amb, 0.6)*mix(vec3(1.0), T_, 0.7), clamp(fog*0.7, 0.0, 0.55))
  }
${windshield ? `  o *= 1.0 - frit(vUv);   /* the ceramic border is on the inside, it hides all of this */
` : ''}  o = clamp(o, vec4(0.0), vec4(400.0, 400.0, 400.0, 1.0)); if (!(o.r + o.g + o.b + o.a >= 0.0)) o = vec4(0.0);
  ${dual ? 'gl_FragColor = vec4(o.rgb, 1.0); behind = vec4(T_*(1.0 - o.a), 1.0);' : 'gl_FragColor = o;'}
}`;
}

/** Smeared light: grease streaks along the wiper arcs spread bright points into bars across the streaks. Soft, so half the resolution is plenty;
    drawn once the outside picture is finished, read by the windshield. */
const GLARE = /* glsl */`
${SKY_LIB}
uniform sampler2D tExterior; uniform mat4 modelMatrix; uniform vec4 uRect; uniform vec2 uSize, uFull; /* uFull: pixels of the outside picture */
varying vec3 vPos, vT, vN, vTruck; varying vec2 vUv; ${LIGHT}
#define WINDSHIELD
${HOOD_MASK}
void main(){
  vec2 mm = vUv*uRect.zw*uSize*1000.0, dx = dFdx(vUv)*uRect.zw, dy = dFdy(vUv)*uRect.zw, suv = gl_FragCoord.xy*2.0/uFull;
  vec3 d = normalize(vPos - uCamPos), beyond = mix(textureLod(tExterior, suv, 4.5).rgb, vAmb*0.10, hoodMask(hoodHit(transpose(mat3(modelMatrix))*d, vTruck), 0.0)), g = vec3(0.0);
  vec2 gd = normalize(mm - (mm.x < ${f(BLADES[1].pivot[0] * 1000)} ? vec2(${BLADES[0].pivot.map(x => f(x * 1000))}) : vec2(${BLADES[1].pivot.map(x => f(x * 1000))}))), px = normalize(vec2(dot(gd, vec2(dx.x, dy.x)), dot(gd, vec2(dx.y, dy.y))) + 1e-9);
  float asp = uFull.y/uFull.x, jit = ign(gl_FragCoord.xy) - 0.5;
  for (int i = 0; i < 14; i++) { /* spacing grows with distance and the mip level follows it, so the bar has no beads */
    float k_ = float(i < 7 ? i : i - 7) + 1.0 + jit*0.4, r = 0.0021*k_*k_ + 0.001; vec2 at = suv + px*(i < 7 ? r : -r)*vec2(asp, 1.0);
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue;
    g += max(textureLod(tExterior, at, clamp(log2(0.0042*k_*uFull.y) - 0.3, 1.0, 4.6)).rgb - beyond*2.0 - 0.02, 0.0)*exp2(-k_*0.5)*(1.0 - k_*k_/64.0);
  }
  gl_FragColor = vec4(min(g, vec3(40.0)), 1.0);
}`;

const TINT = windshield => /* glsl */`
varying vec3 vPos, vN; varying vec2 vUv; uniform vec3 uCamPos;
${FRIT}
${TINT_FN(windshield)}
void main(){ gl_FragColor = vec4(glassTint(), 1.0); }`;

const TINT_VERT = 'varying vec3 vPos, vN; varying vec2 vUv; void main(){ vUv = uv; vN = mat3(modelMatrix)*normal; vPos = (modelMatrix*vec4(position, 1.0)).xyz; gl_Position = projectionMatrix*(modelViewMatrix*vec4(position, 1.0)); }';

/** Where a pixel can hand the blender two colours, one draw both tints what is behind the glass and adds what is on it. three.js knows
    neither the shader extension nor the blend factor, so these materials spell out the few lines it would have put in front of the shader… */
const RAW = { head: 'precision highp float; precision highp int; precision highp sampler2D; uniform mat4 viewMatrix;\n#define texture2D texture\n' };
RAW.vert = RAW.head + '#define attribute in\n#define varying out\nin vec3 position, normal; in vec2 uv; uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix;\n';
RAW.frag = '#extension GL_EXT_blend_func_extended : require\n' + RAW.head + '#define varying in\nlayout(location = 0, index = 0) out vec4 onGlass; layout(location = 0, index = 1) out vec4 behind;\n#define gl_FragColor onGlass\n';
/** … and set the factor by hand: three.js is told of a combination nothing else uses, then finds it already in place. */
const STAND_IN = THREE.DstAlphaFactor;
function blendTwo(renderer, scene, camera, geometry, { material: m }) {
  const gl = renderer.getContext(), src1 = renderer.extensions.get('WEBGL_blend_func_extended').SRC1_COLOR_WEBGL;
  renderer.state.setBlending(m.blending, m.blendEquation, m.blendSrc, m.blendDst, m.blendEquationAlpha, m.blendSrcAlpha, m.blendDstAlpha, m.blendColor, m.blendAlpha, m.premultipliedAlpha);
  gl.blendFuncSeparate(gl.ONE, src1, gl.ONE, src1);
}

export function createGlassMaterials(water, { windshield, taps, rect, dirt, shared, uWater, tGlare, dual }) {
  const [aw, ah] = water.size, own = {
    tState: { value: water.texture }, tDirt: { value: dirt }, uTexel: water.u.uTexel, uSize: water.u.uSize, uMM: { value: water.mm },
    uRect: { value: new THREE.Vector4(rect[0] / aw, rect[1] / ah, rect[2] / aw, rect[3] / ah) }, uWetBody: C.uWetBody, uWater, ...(windshield ? { tGlare } : {}), ...shared,
  };
  const base = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation };
  const look = { name: windshield ? 'windshield' : 'side-glass', uniforms: { ...U, ...own }, ...base, blendSrc: THREE.OneFactor }, vert = VERT(windshield), frag = shade({ windshield, taps, dual });
  const main = dual ? new THREE.RawShaderMaterial({ ...look, glslVersion: THREE.GLSL3, vertexShader: RAW.vert + vert, fragmentShader: RAW.frag + frag, blendDst: STAND_IN })
    : new THREE.ShaderMaterial({ ...look, vertexShader: vert, fragmentShader: frag, blendDst: THREE.OneMinusSrcAlphaFactor });
  if (dual) main.onBeforeRender = blendTwo;
  const tint = !dual && new THREE.ShaderMaterial({ name: 'glass-tint', uniforms: { uCamPos: U.uCamPos }, vertexShader: TINT_VERT, fragmentShader: TINT(windshield), ...base, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor });
  const glare = windshield && new THREE.ShaderMaterial({ name: 'windshield-glare', uniforms: { ...U, ...own, uFull: { value: new THREE.Vector2(1, 1) } }, vertexShader: VERT(true), fragmentShader: GLARE, side: THREE.DoubleSide, blending: THREE.NoBlending, depthTest: false, depthWrite: false });
  return { main, tint, glare };
}
