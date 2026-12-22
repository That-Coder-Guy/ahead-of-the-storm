// The one cloud density function, shared by the view march, the light march and the cloud-shadow map.
//
// Space: "storm space" q = (world x, height, s) in metres, s = distance behind the gust front (+s = −Z = west).
// Everything drifts with the storm, so nothing here jumps on a rebase and clouds stay put between frames.
//
// Clouds are described as displaced distance fields: smooth large shapes (baked storm map, analytic shelf, fair-weather
// cumulus, tornado) from which billowy noise is subtracted. `dist` is a conservative distance to the next cloud, which
// lets rays leap through clear air and land precisely on hard cauliflower edges.
import { STORMMAP_GLSL } from './stormmap.js';

export const DENSITY_GLSL = STORMMAP_GLSL + /* glsl */`
precision highp sampler3D;
uniform sampler3D tVol;
uniform float uFair;       /* how much fair-weather cumulus the time of day supports, 0..1 */
uniform vec4 uTornado;     /* world x, s, strength, age */

const float ANVIL_Y = 11500.0, CU_BASE = 1650.0, CU_LOW = 1500.0, CU_HIGH = 4000.0;   /* the last two: fair-weather cumulus stays between them */
const mat3 TILT = mat3(0.80, 0.36, -0.48, -0.60, 0.48, -0.64, 0.0, 0.80, 0.60);

/* what the last call to cloudSigma found, for shading */
float gLump;               /* 0 in the creases between lumps … 1 on their crowns */
float gBase;               /* height above the local cloud base, m */
float gThin;               /* 1 in anvil and other icy, translucent cloud */
float gDust;               /* tornado debris */
float gCover;              /* metres of storm tower above the point */
float gAnvil;              /* metres of anvil above the point */
float gSkipAnvil = 0.0;    /* set by callers that account for the anvil themselves */

float anvilSigma(float hA){ return mix(0.003, 0.018, smoothstep(150.0, 1100.0, hA)); }

/* Metres behind the nose of the shelf cloud. The outflow bulges out along the road and trails to the sides. */
float shelfU(vec2 xs){
  float w = textureLod(tNoise, vec2(xs.x + uStorm.y, 500.0)/52000.0, 3.0).r - 0.5;
  return xs.y + 900.0 - frontLag(xs.x) - w*1300.0;
}
/* Shelf cloud (arcus): one heavy lip rolled forward over the outflow, a few wind-smoothed tiers climbing back into the
   storm above it, hollow behind ("whale's mouth"). Tiers differ in thickness and reach, run into each other and die out. */
float shelfDist(vec3 q, float u, out float plate){
  float X = q.x + uStorm.y;
  vec2 w1 = textureLod(tNoise, vec2(X/21000.0, q.y/9000.0 + 0.1), 1.0).rg - 0.5;
  float w2 = textureLod(tNoise, vec2(X/7300.0 + 0.4, q.y/5200.0), 0.0).g - 0.5;          /* leaning ribs, smeared upward */
  float bottom = 480.0 + 150.0*w1.x + 40.0*w2;
  float y = q.y - bottom, t = max(y, 0.0)/1000.0;
  float face = 900.0*t*sqrt(t) + 260.0*(w2 + w1.y)*smoothstep(0.0, 0.5, t);
  /* the lip: a rounded nose about 500 m deep */
  float n = clamp(y/620.0, -0.3, 1.6) - 0.42; face -= 620.0*exp(-n*n*5.5)*(0.75 + 0.9*w1.y);
  /* fine irregular laminations, a hundred metres or so, that merge and break */
  float lam = textureLod(tNoise, vec2(X/11500.0 + 0.3, (y + 0.05*X)/1250.0), 0.0).g - 0.5; face -= 260.0*lam*smoothstep(-0.1, 0.25, t);
  /* tiers above it */
  float k = max((y - 560.0)/(430.0 + 260.0*w1.y) + w1.x*2.6 + w2*0.35, 0.0), i = floor(k), f = k - i;
  float reach = smoothstep(0.42, 0.66, textureLod(tNoise, vec2(X/26000.0 + i*0.371, i*0.23 + 0.2), 2.0).r)*smoothstep(480.0, 760.0, y);
  face -= reach*300.0*f*f*(3.0 - 2.0*f)*(1.0 - smoothstep(0.80, 1.0, f))*1.5/(1.0 + 0.7*t);
  plate = clamp(mix(0.52, 0.22 + 0.62*f, reach) + lam*0.95, 0.0, 1.0);
  float under = bottom + 700.0*smoothstep(150.0, 1700.0, u);                              /* the mouth */
  float end = (SOUTH_X - 1500.0 - q.x)*0.7;                                             /* it peters out at the southern end */
  return max(max((face - u)*0.66, under - q.y), max(q.y - 3000.0, end));
}

/**
 * Extinction (1/m) at q. lod: mip level for the 3D noise. oct: 0 smooth shape only, 1 large lumps, 2 + small lumps, 3 + detail.
 * dist: safe-ish distance to cloud, negative inside. Outside CU_LOW…CU_HIGH it knows nothing of the fair-weather cumulus: whoever
 * leaps by it from below must stop at CU_LOW.
 * oct −1: only dist, and this time a lower bound that counts rain as cloud (lead.js).
 */
float cloudSigma(vec3 q, float lod, int oct, out float dist){
  vec4 m = stormMap(q.xz); float y = q.y, s = q.z; gThin = 0.0; gDust = 0.0; gLump = 0.6;
  m.x -= (1.0 - uStorm.z)*30000.0; m.z -= (1.0 - uStorm.z)*3000.0;
  float notch = 0.0; if (uTornado.z > 0.0) { vec2 tc = q.xz - uTornado.xy; notch = uTornado.z*exp(-dot(tc, tc)/6.0e6); m.y += 480.0*notch; }     /* rain-free base round the tornado */
  gBase = y - m.y; gCover = max(m.x - y, 0.0); gAnvil = y < ANVIL_Y ? 2.0*max(m.z, 0.0) : 0.0;
  float body = max((y - m.x)/TOP_SLOPE, m.y - y);
  float anvil = abs(y - ANVIL_Y - 500.0*smoothstep(0.0, -20000.0, s)) - m.z + gSkipAnvil*1.0e5;

  /* fair-weather cumulus: flat bases, tops from the peaks of a smooth noise field, grouped by a slower one */
  float cu = 1.0e5, fair = uFair*(1.0 - smoothstep(-19000.0, -9000.0, s) + smoothstep(30000.0, 42000.0, s));
  fair *= 1.0 - 0.8*smoothstep(-300.0, 700.0, m.z);                          /* they die in the shade of the anvil */
  if (fair > 0.0 && y > CU_LOW && y < CU_HIGH) {
    float up = y - CU_BASE; vec2 c = vec2(q.x + uStorm.y, s) + vec2(0.05, -0.16)*up + 45.0*sin(vec2(up*0.0105 + 1.0, up*0.0083));   /* leaning with the wind, bulging */
    float cell = textureLod(tNoise, c/15500.0, 0.0).g*0.7 + textureLod(tNoise, c/9100.0 + 0.37, 0.0).g*0.3;
    float e = cell + 0.55*(textureLod(tNoise, c/97000.0, 1.0).r - 0.5) - 0.70 - 0.2*(1.0 - fair);
    float tur = textureLod(tNoise, c/5300.0 + 0.71, 0.0).g + 0.5*(textureLod(tNoise, c/2300.0 + 0.2, 0.0).g - 0.5);
    e += (tur - 0.5)*0.03;
    /* a wide level base, steep shoulders, several turrets of different height on top; growth follows the width of the cloud */
    float h = e > 0.0 ? sqrt(e)*(1050.0 + 1500.0*smoothstep(0.30, 0.74, tur)) : e*9000.0;
    cu = max(CU_BASE - y, (y - CU_BASE - h)/2.4);
    if (cu < min(body, anvil)) { gBase = y - CU_BASE; gCover = max(h - gBase, 0.0); }
  }
  float d = min(min(body, anvil), cu);
  float u = -1.0e5, plate = 0.0, shelf = 1.0e5;
  if (y < 4200.0 && abs(s) < 9000.0) {
    u = shelfU(q.xz);
    if (u < -2600.0) shelf = -1200.0 - u; else if (u > 4600.0) shelf = u - 4200.0;
    else shelf = max(shelfDist(q, u, plate), u - 4200.0);
    shelf += (1.0 - uStorm.z)*3000.0;
  }
  /* rotating wall cloud and funnel */
  float fun = 1.0e5, wFun = 0.0, wScud = 0.0;
  if (uTornado.z > 0.0 && y < 2500.0) {
    vec2 a = vec2(uTornado.x + 130.0*sin(y*0.0042 + uTornado.w*0.11) + (1100.0 - y)*0.22, uTornado.y + 90.0*sin(y*0.0053 + 1.3 + uTornado.w*0.07) - (1100.0 - y)*0.15);
    vec2 tc = q.xz - uTornado.xy; shelf += 1800.0*notch;   /* dry air wraps round it: no shelf or scud here */
    float r = length(q.xz - a), h = clamp(y/1000.0, 0.0, 1.3);
    float R = 38.0 + 75.0*h + 430.0*h*h*h;
    fun = max(r - R, (1.0 - uTornado.z)*950.0 - y);
    float wall = max(length(tc*vec2(0.8, 1.0)) - 850.0 - 0.8*(y - 700.0), 720.0 + 0.10*tc.x - y); fun = min(fun, max(wall, y - 1350.0));
    float dust = length(vec3((q.xz - a).x, (y - 20.0)*1.3, (q.xz - a).y)) - 170.0*uTornado.z; gDust = smoothstep(140.0, -60.0, dust);
    fun = min(fun, dust); wFun = smoothstep(150.0, -50.0, fun - min(d, shelf))*(1.0 - 0.93*smoothstep(560.0, 900.0, y));
  }
  d = min(min(d, shelf), fun);
  if (oct < 0) { /* less the most that displacement can add to each */
    dist = min(min(body - 430.0 - mix(300.0, 1050.0, smoothstep(300.0, 2600.0, y - m.y)), anvil - 600.0), min(min(shelf - 430.0, fun - 500.0), (cu - 450.0)*0.4));
    dist = min(dist, max(max(-900.0 - s, s - 25000.0), max(SOUTH_X + 1200.0 - q.x, y - m.y))); if (y < 1000.0 && u > 0.0 && u < 5000.0) dist = min(dist, 0.0); return 0.0;
  }
  if (oct == 0) { dist = d; gThin = anvil < min(body, shelf) ? 1.0 : 0.0; return clamp(-d/500.0, 0.0, 1.0)*mix(0.016, anvilSigma(m.z), gThin); }
  if (d > 1500.0) { dist = d - 900.0; return 0.0; }

  /* ---- displacement */
  vec3 b = q + vec3(uStorm.y, -4.0*uStorm.w, 0.0);
  float wAnv = smoothstep(300.0, -300.0, anvil - min(body, min(shelf, cu)));
  float wShelf = smoothstep(200.0, -200.0, shelf - min(body, cu)); float wCu = step(cu, min(body, min(anvil, shelf)));
  float ragged = 1.0 - smoothstep(300.0, 2600.0, gBase);                    /* near the base: broad undulations, not turrets */
  float low = step(body, cu)*(1.0 - smoothstep(900.0, 4300.0, gBase));       /* below ~4 km the inflow is smooth and banded */
  float A1 = mix(1500.0, 420.0, ragged); A1 = mix(A1, 200.0, wAnv); A1 = mix(A1, 110.0, wShelf); A1 = mix(A1, 240.0, wCu);
  /* the wind drags the lower edge of the shelf straight; behind it the roof of the "whale's mouth" is torn and churning */
  float mouth = wShelf*smoothstep(350.0, 1300.0, u)*step(y, 1500.0), hem = mix(1.0, mix(0.30, 1.0, smoothstep(420.0, 1100.0, y)), wShelf*(1.0 - mouth)); A1 *= hem*(1.0 + 1.2*mouth);
  A1 *= 1.0 - 0.96*wFun; /* cumulus bases are level */ float flat_ = mix(1.0, mix(0.22, 1.0, smoothstep(0.0, 420.0, gBase)), wCu); A1 *= flat_;
  bool scud = oct >= 2 && y < 1000.0 && u > 100.0 && u < 5000.0;
  /* no lump reaches this far out */
  if (!scud && d > A1 + (oct < 2 ? 0.0 : mix(mix(mix(mix(610.0, 360.0, low), 405.0, wAnv), 345.0, wShelf), 405.0, wCu))) { dist = d - 0.6*A1; return 0.0; }
  vec4 n1 = textureLod(tVol, b*vec3(1.0, 1.25, 1.0)/9500.0, lod - 7.2);
  float lump1 = mix(n1.g, n1.r*0.6 + 0.2, 0.25);
  float disp = (lump1 - 0.52)*2.0*A1;
  gLump = lump1;
  /* mammatus: pouches hanging in fields from the underside of the anvil near the towers. Elsewhere the ice is smooth */
  float mam = wAnv*step(y, ANVIL_Y)*smoothstep(-15000.0, -5000.0, s)*(1.0 - smoothstep(3000.0, 8000.0, s))*smoothstep(500.0, 900.0, m.z);
  if (mam > 0.0) mam *= smoothstep(0.47, 0.60, textureLod(tNoise, b.xz/43000.0 + 0.55, 1.0).r);

  if (oct >= 2 && d - disp < 700.0) {
    /* some of the storm boils and some of it is worn smooth: without this the texture is a carpet */
    float rough = smoothstep(0.36, 0.60, textureLod(tNoise, vec2(b.x + y*0.7, s + y*0.4)/17000.0, 1.0).r);
    vec3 sq = mix(mix(vec3(1.0), vec3(0.62, 1.0, 0.80), low), vec3(0.42, 0.9, 0.55), wShelf); sq = mix(sq, vec3(1.0, 0.5, 0.35), wAnv*(1.0 - mam));
    vec4 n2 = textureLod(tVol, (TILT*(b*sq + vec3(0.0, 1.5*uStorm.w, 0.0)))/2600.0 + n1.a*0.12, lod - 5.35);
    float A2 = mix(430.0, 240.0, low)*mix(0.45, 1.12, rough); A2 = mix(A2, 18.0 + 330.0*mam, wAnv); A2 = mix(A2, 140.0*hem + 130.0*mouth, wShelf); A2 = mix(A2, 290.0*flat_, wCu);
    A2 *= 1.0 - 0.90*wFun*(1.0 - gDust);
    disp += (n2.g - 0.52)*2.0*A2; gLump = gLump*0.35 + n2.g*0.65;
    if (oct >= 3 && d - disp < 160.0) {
      vec3 n3 = textureLod(tVol, (b*sq + vec3(0.0, 3.0*uStorm.w, 0.0)).zxy/610.0 + n2.a*0.2, lod - 3.25).gba;
      float A3 = mix(mix(115.0, 80.0, low)*mix(0.5, 1.1, rough), 75.0, wShelf); A3 = mix(A3, 12.0 + 45.0*mam, wAnv); A3 = mix(A3, 115.0*flat_, wCu); A3 *= 1.0 - 0.75*wFun;
      disp += (n3.y*0.7 + n3.x*0.3 - 0.5)*2.0*A3; gLump = gLump*0.75 + n3.y*0.25;
    }
    /* shading follows the shape: where the surface is smooth there are no creases to darken */
    gLump = mix(mix(0.52, gLump, mix(0.55, 1.0, rough)), 0.50 + (gLump - 0.5)*mix(0.08, 0.9, mam), wAnv);
  }
  if (wShelf > 0.0) { gLump = mix(gLump, clamp(plate + (gLump - 0.5)*1.15, 0.0, 1.0), wShelf*0.8*smoothstep(1300.0, 500.0, u)); }
  d -= disp > 0.0 ? disp*mix(0.72, 1.0, wAnv) : disp; gThin = wAnv;        /* crowns are held back, or they break off as floating balls */
  /* scud: a few torn, soft fragments hanging from the base just behind the shelf */
  if (scud) {
    vec4 sv = textureLod(tVol, b*vec3(1.0, 1.9, 1.0)/1900.0, lod - 4.9); float f = sv.r*0.62 + sv.b*0.10 + 0.28*textureLod(tVol, b.zyx/640.0, lod - 3.3).b;
    float band = smoothstep(260.0, 900.0, y)*smoothstep(100.0, 900.0, u)*(1.0 - smoothstep(1800.0, 5000.0, u));
    float sc = (0.955 - f - 0.30*band*uStorm.z + notch)*1100.0; if (sc < d) { d = sc; wScud = 1.0; gLump = mix(0.25, 0.7, sv.b); }
  }
  dist = d;
  float soft = mix(mix(130.0, 420.0, wAnv), 380.0, wScud); soft = mix(mix(soft, mix(190.0, 35.0, smoothstep(0.30, 0.62, gLump)), wCu), 55.0, wShelf);
  float sig = mix(mix(mix(0.030, 0.045, wCu), 0.012, wScud), anvilSigma(m.z), wAnv); sig = mix(sig, 0.035, wShelf);
  if (wFun > 0.0) { soft = mix(soft, mix(30.0, 160.0, gDust), wFun); sig = mix(sig, mix(0.045, 0.014, gDust), wFun); gLump = mix(gLump, 0.35, wFun); }
  return clamp(-d/soft, 0.0, 1.0)*sig;
}
`;
