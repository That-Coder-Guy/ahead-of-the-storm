// The storm's large-scale shape, baked into a 2D map in storm coordinates so that the ray marcher only pays one fetch
// for an arbitrarily detailed layout of towers. u ↔ world x (north), v ↔ s (metres behind the gust front).
//   r  height of the convective cloud top, m. Outside the towers it keeps falling with a bounded slope (TOP_SLOPE),
//      so (y − r)/TOP_SLOPE is a usable distance bound anywhere: that is what lets rays take huge steps through clear air.
//   g  height of the cloud base, m
//   b  half thickness of the anvil, m. Negative outside it, again with a bounded slope
//   a  streakiness 0..1 of the anvil (fibres radiating from the updraughts)
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { SKY_LIB } from '../core/glsl.js';
import { Pass, makeRT } from '../core/pass.js';

const SLOPE = /* glsl */`
#define TOP_SLOPE 3.6
#define SOUTH_X -7600.0                             /* world x where the line of towers ends, about 20 degrees left of the road */
/* how far the gust front trails its most advanced point, which is by the road */
float frontLag(float x){ float d = x - 1500.0, s = max(-3500.0 - x, 0.0); return 2000.0*(1.0 - exp(-d*d/1.7e8)) + s*s/(s + 5000.0)*1.2; }
`;
export const MAP = { x: 150000, s0: -52000, s1: 58000 };

/* The shelf cloud is the same function of x and height all along the front. Texels are 8 m apart by the road, more in the distance */
const SHELF_Y = 3400, SHELF_W = 4096, SHELF_H = 512, SHELF_U = (1 / 1.09).toFixed(6), SHELF_V = (0.27 / 1.09).toFixed(6);
export const STORMMAP_GLSL = /* glsl */`
${SLOPE}
uniform sampler2D tStormMap;
uniform sampler2D tShelfMap;
vec4 stormMap(vec2 xs){ return textureLod(tStormMap, vec2(xs.x/${MAP.x}.0 + 0.5, (xs.y + ${-MAP.s0}.0)/${MAP.s1 - MAP.s0}.0), 0.0); }
/* r how far the face of the shelf lies behind its nose, g which part of a tier (0 top edge … 1 crown), b height of the lip, a the nose, in s */
vec4 shelfMap(float x, float y){ return textureLod(tShelfMap, vec2(x/(abs(x) + 30000.0)*${SHELF_U} + ${SHELF_V}, y/${SHELF_Y}.0), 0.0); }
`;

const FRAG = SLOPE + /* glsl */`
uniform float uSeed;
float n2(vec2 p, float tile){ return textureLod(tNoise, p/tile, 0.0).r; }
float h1(float a, float b){ return hash12(vec2(a*1.37 + uSeed*0.0131, b*2.71 + 3.1)); }
float soft(float x, float w){ return 0.5*(x + sqrt(x*x + w*w)); }                 /* smooth max(x, 0) */
float smax(float a, float b, float k){ return b + soft(a - b, k); }
/* a flat-topped dome whose flanks fall at TOP_SLOPE */
float turret(vec2 p, vec2 c, float r, float top){ return top - TOP_SLOPE*soft(length(p - c) - r, r*0.55); }
void main(){
  vec2 p = vec2((vUv.x - 0.5)*${MAP.x}.0, ${MAP.s0}.0 + vUv.y*${MAP.s1 - MAP.s0}.0);
  float x = p.x, s = p.y; vec2 q = vec2(x + uSeed, s);
  /* The southern end of the line. A clear evening sky begins there, so the storm is always seen as a shape and not as a ceiling. */
  float xS = SOUTH_X + (h1(3.0, 9.0) - 0.5)*2200.0;
  float ends = smoothstep(xS - 5000.0, xS + 5000.0, x)*(1.0 - smoothstep(48000.0, 68000.0, x));

  /* ---- the convective line: one dominant supercell just north of the road, a flanking line of growing towers stepping
     down to the south of it, weaker cells along the line to the north */
  float H = -4.0e5; vec2 hero = vec2(5200.0 + (h1(1.0, 9.0) - 0.5)*1600.0, 5800.0);
  for (int k = 0; k <= 5; k++) {
    float fk = float(k), a = h1(fk, 1.0), b = h1(fk, 2.0), c = h1(fk, 3.0); bool main = k == 0;
    vec2 cc = main ? hero : vec2(fk*12000.0 + 6500.0 + (a - 0.5)*5000.0, 4600.0 + b*5600.0);
    float top = main ? 14900.0 : mix(8800.0, 13200.0, c)*mix(0.62, 1.0, ends);
    float r = main ? 3000.0 : 1700.0 + 2200.0*h1(fk, 4.0);
    if (abs(x - cc.x) > 26000.0) continue;
    H = smax(H, turret(p, cc, r, top), 700.0);
    /* flanking turrets, lower toward the front: the cauliflower steps of a growing cell */
    for (int j = 0; j < 8; j++) {
      float fj = float(j), u = h1(fk*17.0 + fj, 5.0), v = h1(fk*17.0 + fj, 6.0), w = h1(fk*17.0 + fj, 7.0);
      vec2 o; float t2, r2 = mix(550.0, 1650.0, w);
      if (main && j < 5) {                          /* the flanking line proper */
        float f = (fj + 0.8 + (u - 0.5)*0.5)/5.0; o = vec2(-3400.0 - (hero.x - 3400.0 - xS)*f*0.92, -1300.0 + f*2600.0 + (v - 0.5)*1500.0);
        t2 = mix(11200.0, 3600.0, pow(f, 0.8)) + (w - 0.5)*1900.0; r2 = mix(1500.0, 650.0, f);
      } else { o = vec2((u - 0.5)*11500.0 + (main ? 1500.0 : 0.0), -4600.0 + v*4600.0 + abs(u - 0.5)*2500.0); t2 = top*mix(0.26, 0.80, w*0.55 + v*0.45); }
      H = smax(H, turret(p, cc + o, r2, t2), 350.0);
    }
  }
  /* a low shoulder of cloud joins the shelf to the towers */
  float lag = frontLag(x), south = xS + 700.0 - x;
  H = smax(H, 3700.0 - 900.0*smoothstep(4000.0, 0.0, x - xS) - 2000.0*(1.0 - smoothstep(68000.0, 48000.0, x)) - TOP_SLOPE*soft(max(max(950.0 + lag*0.95 - s, s - 9000.0), south), 700.0), 400.0);
  /* the solid mass behind the leading towers, then the stratiform region sloping away */
  float fill = n2(vec2(q.x + 7000.0, 2000.0 + s*0.4), 95000.0) - 0.5, front = 7400.0 + fill*8000.0, wob = n2(vec2(q.x*0.2, s + uSeed), 42000.0) - 0.5;
  float box = max(max(front - s, s - 11000.0), max(xS + 4200.0 - x, x - 64000.0));
  H = smax(H, 10300.0 - 9000.0*max(fill, 0.0) - 2600.0*smoothstep(9000.0, 2000.0, x - xS) - TOP_SLOPE*soft(box, 1300.0), 500.0);
  float rear = 24500.0 + (n2(q, 70000.0) - 0.5)*9000.0;
  box = max(max(8200.0 - s, s - rear), max(xS + 1800.0 + wob*9000.0 - x, x - 66000.0));
  H = smax(H, 10400.0 - 0.18*max(s - 9000.0, 0.0) - TOP_SLOPE*soft(box, 1500.0), 600.0);

  /* ---- base: low and ragged by the rain core, rising under the stratiform rain */
  float nb = n2(q + 1900.0, 24000.0) - 0.5;
  float B = 1230.0 + nb*380.0 - 330.0*smoothstep(1200.0, 3600.0, s)*(1.0 - smoothstep(7000.0, 11000.0, s));
  B = mix(B, 900.0, smoothstep(4200.0, 1300.0, s - lag));                           /* where the shelf hangs from it */
  B += 1500.0*smoothstep(9000.0, 16000.0, s) + 1700.0*smoothstep(15000.0, 24000.0, s);

  /* ---- anvil: the wind aloft carries it east and north. It reaches far ahead of the cells north of the road and hardly
     overhangs the southern end, so its edge runs slantwise across the sky */
  float along = n2(vec2(q.x, 3300.0 + s*0.05), 120000.0) - 0.5, lobes = n2(vec2(q.x*1.0, 9000.0 + s*0.02), 30000.0) - 0.5;
  /* fibres follow the outflow, which fans out from the main updraught */
  vec2 rel = p - hero - vec2(0.0, 7000.0); float ang = atan(rel.x, -rel.y), rad = length(rel);
  float fan = 1.0 - smoothstep(4000.0, 9000.0, s); float st = textureLod(tNoise, vec2(ang*3.1 + uSeed*0.001, rad/110000.0), 0.0).r*0.55 + textureLod(tNoise, vec2(ang*9.0 + 0.3, rad/60000.0 + 0.4), 0.0).r*0.45;
  float st2 = n2(vec2(q.x*4.0, s*0.35), 30000.0); st = mix(st2, st, fan);
  float edge = mix(3500.0, 27000.0, smoothstep(xS - 3000.0, xS + 23000.0, x)) + (along*20000.0 + lobes*9000.0)*smoothstep(xS, xS + 16000.0, x) + (st - 0.5)*mix(2000.0, 7000.0, smoothstep(xS, xS + 20000.0, x)); edge = max(edge, 2500.0)*mix(0.5, 1.0, ends);
  float hA;
  if (s < 3000.0) { float u = (3000.0 - s)/edge; hA = u < 1.0 ? 1450.0*pow(1.0 - pow(u, 1.5), 1.25) : -(u - 1.0)*edge*0.12; }
  else { float back = 36000.0 + along*18000.0 + (st - 0.5)*7000.0; float u = (s - 3000.0)/back; hA = u < 1.0 ? 1450.0*pow(1.0 - u, 0.8)*(1.0 - 0.4*u) : -(u - 1.0)*back*0.12; }
  hA -= soft(x - 62000.0 - along*14000.0, 6000.0)*0.12;
  hA -= soft(xS + 3500.0 + lobes*6000.0 + (st2 - 0.5)*1500.0 - x, 2600.0)*0.21;
  hA = hA > 0.0 ? hA*mix(0.86 + 0.28*st, 0.45 + 1.1*st, smoothstep(800.0, 100.0, hA)) : hA;
  gl_FragColor = vec4(H, B, hA, st);
}`;

const SHELF = SLOPE + /* glsl */`
/* Shelf cloud (arcus): one heavy lip rolled forward over the outflow, a few wind-smoothed tiers climbing back into the
   storm above it, hollow behind ("whale's mouth"). Tiers differ in thickness and reach, run into each other and die out. */
void main(){
  float v = (vUv.x - ${SHELF_V})/${SHELF_U}, x = 30000.0*v/(1.0 - abs(v)), X = x + uStorm.y, h = vUv.y*${SHELF_Y}.0;
  /* metres behind the nose: the outflow bulges out along the road and trails to the sides */
  float nose = frontLag(x) + (textureLod(tNoise, vec2(X, 500.0)/52000.0, 3.0).r - 0.5)*1300.0 - 900.0;
  vec2 w1 = textureLod(tNoise, vec2(X/21000.0, h/9000.0 + 0.1), 1.0).rg - 0.5;
  float w2 = textureLod(tNoise, vec2(X/7300.0 + 0.4, h/5200.0), 0.0).g - 0.5;          /* leaning ribs, smeared upward */
  float bottom = 480.0 + 150.0*w1.x + 40.0*w2;
  float y = h - bottom, t = max(y, 0.0)/1000.0;
  float face = 900.0*t*sqrt(t) + 260.0*(w2 + w1.y)*smoothstep(0.0, 0.5, t);
  /* the lip: a rounded nose about 500 m deep */
  float n = clamp(y/620.0, -0.3, 1.6) - 0.42; face -= 620.0*exp(-n*n*5.5)*(0.75 + 0.9*w1.y);
  /* fine irregular laminations, a hundred metres or so, that merge and break */
  float lam = textureLod(tNoise, vec2(X/11500.0 + 0.3, (y + 0.05*X)/1250.0), 0.0).g - 0.5; face -= 260.0*lam*smoothstep(-0.1, 0.25, t);
  /* tiers above it */
  float k = max((y - 560.0)/(430.0 + 260.0*w1.y) + w1.x*2.6 + w2*0.35, 0.0), i = floor(k), f = k - i;
  float reach = smoothstep(0.42, 0.66, textureLod(tNoise, vec2(X/26000.0 + i*0.371, i*0.23 + 0.2), 2.0).r)*smoothstep(480.0, 760.0, y);
  face -= reach*300.0*f*f*(3.0 - 2.0*f)*(1.0 - smoothstep(0.80, 1.0, f))*1.5/(1.0 + 0.7*t);
  gl_FragColor = vec4(face, clamp(mix(0.52, 0.22 + 0.62*f, reach) + lam*0.95, 0.0, 1.0), bottom, nose);
}`;

export function createStormMap(ctx) {
  const float = ctx.renderer.extensions.has('OES_texture_float_linear') && ctx.renderer.extensions.has('EXT_color_buffer_float');
  const rt = makeRT(1024, 1024, { type: float ? THREE.FloatType : THREE.HalfFloatType });
  const uSeed = { value: -1 }, pass = new Pass(SKY_LIB + '\n' + FRAG, { ...U, uSeed });
  const shelf = makeRT(SHELF_W, SHELF_H), shelfPass = new Pass(SKY_LIB + '\n' + SHELF, { ...U });
  return {
    uniforms: { tStormMap: { value: rt.texture }, tShelfMap: { value: shelf.texture } },
    /** rebakes only when a different storm was placed */
    update() {
      const seed = U.uStorm.value.y; if (seed === uSeed.value) return;
      uSeed.value = seed; pass.render(ctx.renderer, rt); shelfPass.render(ctx.renderer, shelf);
    },
  };
}
