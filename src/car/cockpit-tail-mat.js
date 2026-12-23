// What the back half of the truck is made of, seen from outside: faded paint with rust and road dirt, lamps, the underside, tyres and rims. Its shape is in cockpit-tail.js.
import * as THREE from 'three';
import { WHEELS } from '../core/dims.js';
import { createBodyMaterial } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';
import { tailPrints, DECAL } from './cockpit-tail-print.js';
import { TREAD } from './cockpit-tail-shape.js';

const TAU = Math.PI * 2, vec = (a, n = 3) => a.toFixed(n);
const outside = o => createBodyMaterial({ cabin: false, ...o });
/** The light worked out for the inside of the bed does not apply out here: put back what it took */
const OPEN = 'if (inBed > 0.5) { gBed = 0.0; gSun = 1.0; s.ao = 1.0; if (paint > 0.5) { float nv2 = max(abs(dot(s.normal, V)), 1e-3); gCoat = min(coatMirror(nv2, s.roughness, uWetBody)/max(envBRDF(vec3(0.04), s.roughness, nv2).x, 1e-4), 1.0); } }';

const SKIN = /* glsl */`${OPEN}
  if (paint > 0.5 && vT.z > 2.94 && tn.z > 0.8) { vec2 q = (vT.xy - vec2(${vec(DECAL.x0)}, ${vec(DECAL.y0)}))/vec2(${vec(DECAL.x1 - DECAL.x0)}, ${vec(DECAL.y1 - DECAL.y0)});
    float k = q == clamp(q, 0.0, 1.0) ? texture2D(tDecal, q).r*(1.0 - 0.55*smoothstep(0.70, 0.80, grit)*smoothstep(0.4, 0.7, mid)) : 0.0; s.albedo = mix(s.albedo, vec3(0.37, 0.365, 0.35), k*0.92); s.roughness = mix(s.roughness, 0.42, k); gCoat = mix(gCoat, 0.6, k); }
  if (paint > 0.5) { /* rust eats out from the lip of the arch and sits in the lower seam of the gate; road dirt on the lower flanks */
    float n = texture2D(tNoise, vT.zy*vec2(9.0, 11.0)).r, n2 = texture2D(tNoise, vT.zy*vec2(41.0, 37.0) + 0.3).r, reach = 0.0024 + 0.017*smoothstep(0.52, 0.80, texture2D(tNoise, vT.zy*2.6 + 0.4).r);
    float d = vUv.x + (n2 - 0.5)*0.007 + (n - 0.5)*0.005, ru = 1.0 - smoothstep(reach*0.35, reach, d), halo = 1.0 - smoothstep(reach, reach*2.2 + 0.002, d);
    s.albedo = mix(s.albedo*mix(1.0, 0.72, halo), mix(vec3(0.150, 0.052, 0.020), vec3(0.060, 0.026, 0.014), n), ru); s.roughness = mix(s.roughness, 0.9, max(ru, 0.5*halo)); gCoat *= 1.0 - max(ru, 0.4*halo);
    float low = (1.0 - smoothstep(0.40, 0.70, vT.y))*(0.75 + 0.5*big)*(1.0 - 0.6*uWetBody)*smoothstep(0.35, 1.30, vT.z); s.albedo = mix(s.albedo, vec3(0.20, 0.165, 0.12), low*0.22); s.roughness = mix(s.roughness, 0.7, low*0.6); gCoat *= 1.0 - low*0.5;
    s.ao *= mix(1.0, smoothstep(0.60, 0.80, vT.y), 0.75*smoothstep(2.90, 2.95, vT.z)*step(abs(vT.x), 0.82)*step(0.8, tn.z));     /* the bumper hides the road from the foot of the gate */
    float gap = step(2.80, vT.z)*max(smoothstep(0.4, 0.8, abs(tn.x))*step(abs(abs(vT.x) - 0.803), 0.012), smoothstep(0.15, 0.55, tn.y)*step(abs(vT.x), 0.82)*step(abs(vT.y - 0.695), 0.012)); s.ao *= 1.0 - 0.9*gap; gCoat *= 1.0 - gap; gSun *= 1.0 - gap; }  /* the walls of the gaps round the gate see no more than the wall across */
  else if (vT.z > 2.925 && vT.y < 0.645 && vCol.r < 0.03) { /* the bumper has been stepped on and backed into: rust where the paint went */
    float top = smoothstep(0.7, 0.9, tn.y); vec2 q = top > 0.5 ? vT.xz : vec2(vT.x, vT.y + vT.z*0.5); float n = texture2D(tNoise, q*6.0).r, n2 = texture2D(tNoise, q*27.0 + 0.4).r, n3 = texture2D(tNoise, q*1.3 + 0.37).r;
    float edge = smoothstep(0.622, 0.632, vT.y)*smoothstep(3.096, 3.104, vT.z)*(1.0 - top) + (1.0 - smoothstep(0.466, 0.476, vT.y)), ch = smoothstep(0.66, 0.70, n*0.40 + n2*0.24 + n3*0.36 + 0.07*edge);
    s.albedo = mix(vec3(0.0125)*(1.0 + 0.9*n), mix(vec3(0.080, 0.032, 0.014), vec3(0.028, 0.016, 0.011), n2), ch); s.roughness = mix(0.58 + 0.2*n2, 0.88, ch); gCoat *= 0.45*(1.0 - ch); s.ao *= 0.55 + 0.45*smoothstep(2.975, 3.05, vT.z);
    /* two worn treads to stand on, each with ribs along it */
    vec2 t = abs(vec2(abs(vT.x) - 0.600, vT.z - 3.036)) - vec2(0.235, 0.034); if (top > 0.5 && max(t.x, t.y) < 0.0) { float w = fwidth(vT.z)/0.0085, rib = fract((vT.z - 3.002)/0.0085), up = mix(0.5, smoothstep(0.10, 0.25, rib)*(1.0 - smoothstep(0.60, 0.75, rib)), 1.0 - smoothstep(0.3, 0.8, w)); s.albedo = mix(vec3(0.006), vec3(0.030, 0.029, 0.027), up); s.roughness = 0.8; gCoat *= 0.5; } }
  s.ao *= 1.0 - 0.45*smoothstep(0.62, 0.42, vT.y)*max(-tn.y, 0.0); if (tn.z < -0.5 && vT.y < 0.72) { s.ao *= 0.12; gCoat = 0.0; }`;

const LENS = /* glsl */`${OPEN}
  float kind = floor(vMat.w + 0.5); vec2 q = vUv; vec3 glow = vec3(0.0), red = vec3(1.0, 0.018, 0.008); s.albedo = vCol.rgb; s.roughness = mix(max(vMat.x, 0.27), 0.08, uWetBody); gCoat = 1.0;
  if (kind < 2.5) { gCoat = mix(0.15, 1.0, smoothstep(0.001, 0.006, min(min(q.x - 0.010, vT.z - 2.840), min(q.y - 0.816, 1.171 - q.y)))); /* tail lamp: a dark strip inboard, prisms above, a square grid below, the clear pane for reversing */
    float strip = 1.0 - smoothstep(0.0285, 0.0300, q.x), clear = step(0.0355, q.x)*step(q.x, 0.0910)*step(0.8445, q.y)*step(q.y, 0.8800), rim = step(0.0325, q.x)*step(q.x, 0.0940)*step(0.8415, q.y)*step(q.y, 0.8830)*(1.0 - clear), foot = 1.0 - smoothstep(0.8405, 0.8415, q.y), lit = (1.0 - strip)*(1.0 - foot);
    float upper = smoothstep(1.0335, 1.0345, q.y), px = length(fwidth(q)); vec2 c = fract(q/vec2(0.0062, 0.0046)) - 0.5; float soft = 1.0 - smoothstep(0.0012, 0.0045, px);
    float grid = (1.0 - smoothstep(0.30, 0.48, max(abs(c.x), abs(c.y))))*soft + 0.62*(1.0 - soft), prism = 0.5 + 0.5*soft*sin((q.y + 0.6*abs(fract(q.x/0.012) - 0.5)*0.012)*2600.0), rib = 0.5 + 0.5*(1.0 - smoothstep(0.0008, 0.003, px))*sin(q.y*1250.0);
    vec2 u = vec2(q.x - 0.075, q.y - 1.105), d = vec2(q.x - 0.075, (q.y - 0.955)*0.8); float up = exp(-dot(u, u)*330.0), dn = exp(-dot(d, d)*300.0), bowl = 0.75 + 0.45*exp(-pow(u.y/0.045, 2.0)) + 0.55*exp(-pow(d.y/0.045, 2.0));   /* the bulbs; silver behind the lens throws the light back */
    s.albedo = mix(vec3(0.085, 0.0018, 0.004), vec3(0.235, 0.0035, 0.007)*bowl*mix(0.45 + 0.85*grid, 0.86 + 0.22*prism, upper), lit); s.albedo = mix(s.albedo, vec3(0.40, 0.33, 0.31)*(0.45 + 0.75*rib), clear); s.albedo = mix(s.albedo, vec3(0.05, 0.002, 0.003), rim*0.8);
    glow = red*((0.16 + 1.6*dn + 1.1*up)*(kind < 1.5 ? uTail.y : uTail.z)*4.6 + (0.12 + 1.5*dn + 0.7*up)*uTail.x*0.9)*mix(0.35 + 0.95*grid, 0.75 + 0.35*prism, upper)*mix(0.10, 1.0, lit)*(1.0 - clear) + vec3(1.0, 0.90, 0.72)*uTail.w*clear*(0.5 + rib)*(1.2 + 9.0*exp(-pow((q.x - 0.063)/0.016, 2.0)));
  } else if (kind < 3.5) { float r = 0.5 + 0.5*sin(q.x*1150.0)*(1.0 - smoothstep(0.0010, 0.0035, length(fwidth(q)))); s.albedo = vec3(0.30, 0.005, 0.009)*(0.55 + 0.7*r); glow = red*uStop*(0.5 + r)*4.5*(0.55 + 0.6*exp(-q.x*q.x*500.0)); }
  else if (kind < 4.5) { float r = 0.5 + 0.5*sin(q.x*900.0)*(1.0 - smoothstep(0.0012, 0.004, length(fwidth(q)))); s.albedo = vec3(0.42, 0.41, 0.38)*(0.45 + 0.6*r)*mix(1.0, 0.5, smoothstep(0.010, 0.018, abs(q.y))); }
  else if (kind < 5.5) glow = vec3(1.0, 0.82, 0.55)*uTail.x*3.0;
  else { vec2 p = q/vec2(0.305, 0.152) + 0.5; s.albedo = pow(texture2D(tPlate, p).rgb, vec3(2.2))*(0.86 + 0.14*mid); s.albedo = mix(s.albedo, vec3(0.20, 0.17, 0.12), 0.25*smoothstep(0.5, 0.8, mid)*(1.0 - p.y)); s.roughness = 0.45; s.ao = 0.75; gCoat = 0.5; glow = s.albedo*vec3(1.0, 0.80, 0.52)*uTail.x*0.10*(0.35 + 1.4*pow(abs(p.x*2.0 - 1.0), 2.0)); }
  s.emissive += glow*mix(0.030, 1.0, smoothstep(0.0, 0.6, lum(ambient(vec3(0.0, 1.0, 0.0)))));   /* the eye opens at night; a lamp stays red and does not burn out to white */`;

const UNDER = /* glsl */`{ gBed = 0.0; gSun = 1.0; gCoat = 0.6;      /* what sky gets in under here comes low, past the sills and from behind */
  float deep = smoothstep(0.02, 0.60, min(1.0 - abs(vT.x), min(3.10 - vT.z, vT.z + 2.40))), hang = 1.0 - smoothstep(0.20, 0.62, vT.y); s.ao = mix(0.62, mix(0.07, 0.30, hang), deep)*(0.75 + 0.25*max(abs(tn.x), abs(tn.z)));
  float n = texture2D(tNoise, vT.zy*3.0 + vT.x*2.0).r, n2 = texture2D(tNoise, vT.zx*19.0 + vT.y*13.0).r; s.albedo = mix(s.albedo, mix(vec3(0.045, 0.026, 0.017), vec3(0.075, 0.062, 0.047), smoothstep(0.35, 0.7, n)), (1.0 - vMat.y)*(0.35 + 0.65*smoothstep(0.30, 0.75, n*0.45 + n2*0.55))*0.8*vCol.a); s.specular = 0.5; }`;

const TURN = /* glsl */`
  { float c = cos(uSpin), q = sin(uSpin); mat2 R = mat2(c, q, -q, c); pos.yz = R*pos.yz; nrm.yz = R*nrm.yz; }                /* the wheel turns, its foot stays flat */
  { float down = max(-uFlat - pos.y, 0.0), foot = smoothstep(-uFlat + 0.17, -uFlat, pos.y)*smoothstep(0.17, 0.02, abs(pos.z)), r = length(pos.yz); pos.y += down; pos.x += sign(pos.x)*0.012*foot*smoothstep(0.225, 0.285, r)*(1.0 - 0.6*smoothstep(0.335, 0.366, r)); }`;
const WHEEL = /* glsl */`{ float c = cos(uSpin), q = sin(uSpin), kind = floor(vMat.w + 0.5), r = length(vLocal.yz), x = abs(vLocal.x), a = atan(vLocal.y, vLocal.z), turns = a/6.2831853; mat2 back = mat2(c, -q, q, c);
  vec3 nm = transpose(mat3(modelMatrix))*s.normal; nm.yz = back*nm.yz; vec2 er = vLocal.yz/max(r, 1e-4), et = vec2(er.y, -er.x);  /* in the wheel's own frame: outward, around */
  gBed = 0.0; gSun = 1.0; gCoat = kind == 2.0 ? 0.8 : 0.45; s.ao = 1.0; float px = length(fwidth(vLocal)), fine = 1.0 - smoothstep(0.0015, 0.006, px);
  if (kind < 1.5) {
    vec3 dn = vec3(0.0); float cut = 0.0, crown = ${vec(WHEELS.rDrawn, 4)} - 0.0065*x*x/${vec(TREAD * TREAD, 6)};
    if (x < 0.089 && r > 0.345) { /* tread: the ribs of the lathe cut across by slots and thin sipes, shifted from rib to rib */
      float rib = floor((vLocal.x + 0.0535)/0.0355 + 1.0), t = turns*62.0 + 0.37*rib + vLocal.x*(rib == 0.0 || rib > 3.5 ? 6.0 : 22.0), f = fract(t) - 0.5, slot = 1.0 - smoothstep(0.055, 0.085, abs(f)), sipe = 1.0 - smoothstep(0.03, 0.09, abs(fract(t*3.0) - 0.5));
      cut = max(smoothstep(0.0015, 0.006, crown - r), max(slot*0.85, sipe*0.5*fine)); dn.yz += et*(smoothstep(0.05, 0.075, abs(f))*(1.0 - smoothstep(0.075, 0.11, abs(f)))*sign(f)*0.5)*fine; s.albedo = mix(vec3(0.030, 0.029, 0.028), vec3(0.008), cut); s.ao = 1.0 - 0.75*cut; s.roughness = 0.86;
    } else if (r > 0.329) { /* shoulder: the slots run out over the edge */
      float f = fract(turns*62.0 + (vLocal.x > 0.0 ? 2.01 : -0.53)) - 0.5; cut = (1.0 - smoothstep(0.095, 0.125, abs(f)))*smoothstep(0.331, 0.337, r); dn.yz += et*sign(f)*smoothstep(0.06, 0.09, abs(f))*(1.0 - smoothstep(0.09, 0.13, abs(f)))*0.6*fine; s.albedo = mix(vec3(0.028, 0.027, 0.026), vec3(0.008), cut); s.ao = 1.0 - 0.6*cut;
    } else { /* sidewall: thin rings, the band with the lettering */
      float way = vLocal.x > 0.0 ? 1.0 : -1.0; vec2 q = vec2(turns*way, (r - 0.257)/0.030);
      if (q.y == clamp(q.y, 0.0, 1.0)) { float lod = max(log2(px*1200.0), 0.0), h = textureLod(tMould, q, lod).r, d1 = textureLod(tMould, q + vec2(0.0006, 0.0), lod).r - h, d2 = textureLod(tMould, q + vec2(0.0, 0.035), lod).r - h; dn.yz -= (et*d1*way + er*d2)*0.55*fine; s.albedo = mix(s.albedo, vec3(0.034), h*0.5); }
      float ring = exp(-pow((r - 0.2525)/0.0010, 2.0)) + exp(-pow((r - 0.2905)/0.0010, 2.0)) + exp(-pow((r - 0.2330)/0.0012, 2.0)); dn.yz += er*ring*0.35*fine; s.albedo = mix(vec3(0.022), vec3(0.036, 0.031, 0.026), 0.7*smoothstep(0.35, 0.75, big)) + 0.010*ring; s.roughness = 0.72; s.ao = mix(0.6, 1.0, smoothstep(0.215, 0.235, r));
    }
    float dust = (0.35 + 0.45*texture2D(tNoise, vLocal.zy*3.1).r)*(1.0 - 0.7*uWetBody); s.albedo = mix(s.albedo, vec3(${PAL.tyreDusty.c.join(', ')}), dust*(cut > 0.4 ? 0.7 : 0.30)); nm = normalize(nm + dn); nm.yz = transpose(back)*nm.yz; s.normal = normalize(mat3(modelMatrix)*nm); s.specular = 0.7;
  } else if (kind < 2.5) { /* silver paint, rust creeping in at the edge of the rim and round the slots */
    float n = texture2D(tNoise, vLocal.yz*3.3 + 0.3).r, n2 = texture2D(tNoise, vLocal.yz*vec2(29.0, 27.0) + 0.2).r, n3 = texture2D(tNoise, vLocal.zy*11.0).r, edge = smoothstep(0.196, 0.214, r) + 0.6*smoothstep(0.016, 0.0, abs(r - 0.164));
    float stain = smoothstep(0.35, 0.95, n*0.5 + n3*0.4 + 0.30*edge), ru = smoothstep(0.60, 0.80, n2*0.55 + n*0.30 + 0.17*edge)*(0.25 + 0.75*edge); s.albedo = mix(vCol.rgb*0.78, vec3(0.235, 0.165, 0.105), 0.68*stain); s.albedo = mix(s.albedo, vec3(0.120, 0.055, 0.026), ru*0.65); s.roughness = mix(vMat.x, 0.8, max(ru, stain*0.6));
    float well = smoothstep(0.169, 0.180, r)*(1.0 - smoothstep(0.196, 0.203, r)); s.ao = vLocal.x < -0.004 ? 0.30 : mix(1.0, mix(0.30, 0.95, smoothstep(0.015, 0.075, vLocal.x)), well)*mix(0.62, 1.0, max(smoothstep(0.02, 0.046, vLocal.x), smoothstep(0.17, 0.175, r)));
    s.albedo = mix(s.albedo, vec3(0.17, 0.145, 0.11), 0.30*(1.0 - 0.6*uWetBody)*smoothstep(0.2, 0.9, n + 0.35*well));
  } else s.ao = 0.7;
  s.ao *= mix(1.0, 0.30, smoothstep(0.50, 0.74, vT.y)*smoothstep(0.98, 0.86, abs(vT.x)))*mix(1.0, 0.35, smoothstep(0.80, 0.62, abs(vT.x)))*mix(0.35, 1.0, smoothstep(-0.05, 0.10, vT.y + vT.z*0.026));  /* the body over it, the dark side, the road under it */
}`;

/** The materials { skin, lens, under, inner, wheel, spare }, and what moves with the car: turn(angle) of the wheels, lit(tail, left, right, back, stop) */
export function createTailMaterials(ctx) {
  const P = tailPrints(ctx.renderer), lamps = { uTail: { value: new THREE.Vector4() }, uStop: { value: 0 }, tPlate: { value: P.licence } }, uSpin = { value: 0 };
  const rolling = (uSpin, flat) => outside({ uniforms: { uSpin, uFlat: { value: flat }, tMould: { value: P.mould } }, vertexPars: 'uniform float uSpin, uFlat;', vertexLocal: TURN, fragmentPars: 'uniform float uSpin; uniform sampler2D tMould;', surface: WHEEL });
  return {
    skin: outside({ uniforms: { tDecal: { value: P.decals } }, fragmentPars: 'uniform sampler2D tDecal;', surface: SKIN }),
    lens: outside({ uniforms: lamps, fragmentPars: 'uniform vec4 uTail; uniform float uStop; uniform sampler2D tPlate;', surface: LENS }),
    under: outside({ surface: UNDER }),
    /* the floor of the bed runs on through the wheel houses, where one would see it from outside */
    inner: outside({ surface: 'if (vT.y < 0.748 && abs(tn.z) < 0.1 && abs(vT.z - 1.765) < 0.434) { float d = max(0.090 - (0.447 - abs(vT.z - 1.765)), 0.0); if (abs(vT.x) > 0.7175 - sqrt(0.00819 - d*d)) discard; }' }),
    wheel: rolling(uSpin, WHEELS.hubY), spare: rolling({ value: 0.4 }, 9),
    turn(angle) { uSpin.value = -(angle % TAU); }, lit(tail, left, right, back, stop) { lamps.uTail.value.set(tail, left, right, back); lamps.uStop.value = stop; },
  };
}
