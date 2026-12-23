// Light on the outside of the truck. From out here paint and chrome show the road, the grass and the horizon, so the surroundings are photographed all round
// the truck, one side of a cube a frame. Paint itself is shaded as the driver sees it (cockpit-mat.js), only what it mirrors comes from that cube.
import * as THREE from 'three';
import { U } from '../core/uniforms.js';
import { createWorldMaterial } from '../core/material.js';
import { createBodyMaterial, BODY_AMBIENT, C } from './cockpit-mat.js';
import { beforeCockpit } from './cockpit-view.js';
import { WHEELS, AXLES } from '../core/dims.js';

const SIZE = 512;
const AROUND = /* glsl */`
uniform samplerCube tAround; uniform vec3 uAround;               /* the cube and the point it was taken from */
/* what a mirror at P sees along R. The road is a plane, so its picture is moved to fit the place; the sky is far away. Rough surfaces see a blur of nine looks */
vec3 around(vec3 P, vec3 R, float rough){
  vec3 d = R; float down = -R.y, h = max(P.y - uCarPos.y, 0.02); if (down > 0.004) { float t = min(h/down, 80.0); d = P + R*t - uAround; d = mix(normalize(d), R, smoothstep(40.0, 80.0, t)); }
  vec3 w = fwidth(R); float a = rough*rough, lod = clamp(log2(max(a*0.75, max(max(w.x, w.y), w.z)*0.30)*${SIZE.toFixed(1)} + 1.0), 0.0, 6.5);
  d = normalize(d); vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(d, t1), c = textureLod(tAround, d, lod).rgb*0.2; float r = a*1.1;
  for (int i = 0; i < 8; i++) { float g = float(i)*0.7854 + 0.3, q = (i & 1) == 0 ? r : r*0.55; c += textureLod(tAround, d + t1*(cos(g)*q) + t2*(sin(g)*q), lod).rgb*0.1; } return c; }
`;
/** Paint, plastic and chrome: the material of the hood, with the surroundings in it. Faded paint keeps a thin, still glossy coat over the dull red */
const REFLECT = BODY_AMBIENT.replace(/vec3 ambientSpecular[^\n]*\n/, AROUND + /* glsl */`
float gGloss = -1.0;                                              /* share of a sharp reflection over the blurred one; -1: worked out from the roughness */
vec3 ambientSpecular(vec3 P, vec3 R, float rough){ vec3 c = around(P, R, rough); if (gGloss < 0.0) gGloss = 0.80*smoothstep(0.50, 0.42, rough); if (gGloss > 0.0) c = mix(c, around(P, R, 0.13), gGloss); return c*gCoat; }
`);
/** Flanks keep less dust than what lies flat */
const CLEAN = 's.albedo = mix(s.albedo, vCol.rgb*(1.0 - 0.18*uWetBody), 0.6*(1.0 - sat(no.y*1.6)));';
const SPLASH = '0.22*(n*0.35 + texture2D(tNoise, vT.zy*2.3).r*0.65 - 0.5)';                /* upper edge of the road dirt, n = fine noise */
const FINISH = /* glsl */`
      if (paint > 0.5 && vMat.y < 0.5 && inBed < 0.5) { ${CLEAN} gCoat = 1.0; gGloss = 0.80*(1.0 - 0.75*sat(no.y))*(1.0 - 0.6*uWetBody) + 0.6*uWetBody; float n = texture2D(tNoise, vT.zy*vec2(9.0, 11.0)).r, low = (1.0 - smoothstep(0.42, 0.78, vT.y + ${SPLASH}))*(1.0 - 0.6*uWetBody); s.albedo = mix(s.albedo, vec3(0.20, 0.165, 0.12), low*0.34); s.roughness = mix(s.roughness, 0.7, low*0.6); gGloss *= 1.0 - low;   /* road dirt, as on the bed */
        float in_ = smoothstep(35.0, 100.0, vUv.x); gSun *= 1.0 - in_; s.ao *= 1.0 - 0.93*in_; gCoat = (1.0 - 0.95*in_)*(1.0 - low*0.5); }   /* little light gets into the shut lines */
      s.ao *= mix(0.45, 1.0, smoothstep(0.28, 0.62, vT.y + 0.25*sat(-no.y)));     /* close over the road little sky is left */
`;

/** The same surroundings for a material that was made without them (the rear of the truck) */
function lend(m, own) {
  if (m.name !== 'truck-body' || m.uniforms.tAround) return; Object.assign(m.uniforms, own);
  m.fragmentShader = m.fragmentShader.replace(BODY_AMBIENT, () => REFLECT).replace(/gCoat = min\(coatMirror\([^;]*;/g, 'gCoat = 1.0;').replace(/s\.albedo = base\*[^;]*;/, m => `${m} if (paint > 0.5 && vMat.y < 0.5) { ${CLEAN} }`).replace('0.16*(n - 0.5)', SPLASH);
}

/** Lamps. Local geometry: uv in metres over the glass */
const LAMP_PARS = /* glsl */`
attribute vec4 aCol, aMat; varying vec4 vCol; varying vec3 vO, vX, vY, vZ; uniform mat4 uTruckInv;`;
export function createShellMaterials(ctx) {
  const { scene, truckExterior, renderer } = ctx, rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.LinearSRGBColorSpace });
  const cube = new THREE.CubeCamera(0.3, 30000, rt); cube.coordinateSystem = renderer.coordinateSystem; cube.updateCoordinateSystem();
  const own = { tAround: { value: rt.texture }, uAround: { value: new THREE.Vector3() } }, eye = new THREE.Vector3(), spot = new THREE.Vector3(0, 0.95, -1.0); let side = 0, jump = -1;
  /** One picture a frame; all six when the weather or the hour has been moved */
  beforeCockpit(ctx, (r, camera) => {
    const all = jump !== ctx.state.skyJump; jump = ctx.state.skyJump; cube.position.copy(spot).applyMatrix4(ctx.truck.matrixWorld); cube.updateMatrixWorld(); own.uAround.value.copy(cube.position);
    const cp = U.uCamPos.value, res = U.uRes.value, w = res.x, h = res.y, seen = truckExterior.visible; eye.copy(cp); cp.copy(cube.position); U.uMirror.value = 1; res.set(SIZE, SIZE); truckExterior.visible = false;
    for (let i = 0; i < (all ? 6 : 1); i++, side = (side + 1) % 6) { rt.texture.generateMipmaps = all ? i === 5 : true; r.setRenderTarget(rt, side); r.clear(); r.render(scene, cube.children[side]); }
    cp.copy(eye); U.uMirror.value = 0; res.set(w, h); truckExterior.visible = seen;
  });
  const shell = o => createBodyMaterial({ ...o, ambient: REFLECT, uniforms: own, surface: FINISH }), paint = shell({ paintOnly: true }), body = shell({});
  const lamp = (name, surface, pars = '') => createWorldMaterial({
    name, cabin: true, fog: false, unlit: true, uniforms: { ...C, ...own }, ambient: BODY_AMBIENT.replace(/vec3 ambientSpecular[^\n]*\n/, AROUND + 'vec3 ambientSpecular(vec3 P, vec3 R, float rough){ return around(P, R, rough); }\n'),
    vertexPars: '#ifndef DEPTH_ONLY\n' + LAMP_PARS + '\n#endif', vertexWorld: '#ifndef DEPTH_ONLY\nvCol = aCol; mat3 q = mat3(modelMatrix); vX = q[0]; vY = q[1]; vZ = q[2]; vO = (uTruckInv*wp).xyz;\n#endif',
    fragmentPars: '#ifndef DEPTH_ONLY\nvarying vec4 vCol; varying vec3 vO, vX, vY, vZ;\n' + pars + '\n#endif', surface,
  });
  // sealed beam: the view is bent by the flutes of the glass, meets the silvered bowl behind it, and leaves again through the glass toward whatever is out there.
  // A lit lamp shows its filament image across the bowl to whoever stands in the beam; from the side only a glow is left
  const beam = lamp('sealed-beam', /* glsl */`
    mat3 T = mat3(vX, vY, vZ); vec2 q = vec2((vO.x - sign(vO.x)*0.715), vO.y - 0.897); vec3 n = normalize(vNor), v = transpose(T)*V, l = transpose(T)*n;
    float zone = step(-0.030, q.y)*step(q.y, 0.038), pitch = zone > 0.5 ? 0.0052 : 0.0085, k = fract(q.x/pitch) - 0.5, seam = smoothstep(0.0012, 0.0004, abs(abs(q.y - 0.004) - 0.034)), far = 1.0 - smoothstep(0.25, 0.9, fwidth(q.x/pitch));
    vec3 bend = vec3(k*0.55*far, (zone > 0.5 ? 0.05 : 0.20)*sin(q.y*(zone > 0.5 ? 60.0 : 330.0))*far, 0.0), d = normalize(-v*vec3(1.0, 1.0, 1.5) + bend);
    d.z = max(d.z, 0.18);                                                          /* into the lamp, +z */
    /* bowl: a paraboloid 62 mm deep, cut off flat above and below like the real one */
    vec2 a = q, b = vec2(0.0); float t = 0.0; for (int i = 0; i < 5; i++) { b = a + d.xy*t; float z = 0.062*(1.0 - min(dot(b, b)/0.0115, 1.0)); t = mix(t, z/d.z, 0.8); } b = a + d.xy*t;
    vec3 m = normalize(vec3(-b*10.8, -1.0)), wall = m; float top = max(abs(b.y) - 0.063, 0.0), rim = smoothstep(0.0, 0.004, top); m = normalize(mix(m, vec3(0.0, -sign(b.y), -0.15), rim));
    vec3 o = reflect(d, m); o = normalize(o*vec3(1.0, 1.0, 0.8) + bend*0.8); if (o.z > -0.05) o = normalize(reflect(o, vec3(0.0, 0.0, -1.0))*vec3(1.0, 1.0, 1.0) - vec3(0.0, 0.0, 0.25));
    float bulb = smoothstep(0.013, 0.009, length(b*vec2(1.0, 1.25) - vec2(0.0, 0.004))); vec3 bowl = around(P, T*o, 0.22)*0.62*mix(1.0, 0.35, bulb)*mix(1.0, 0.55, rim);
    vec3 L; float r2 = dot(uCamPos - P, uCamPos - P); vec3 E = headlightAt(uCamPos, vO.x < 0.0 ? 0 : 1, L)*r2/0.0284;   /* what the beam sends this way, spread over the glass */
    float spot = exp(-dot(b, b)*900.0), on = min(uHeadlight, 1.0); vec3 warm = vec3(1.0, 0.68, 0.38);
    vec3 lit = min(E*(0.35 + 0.9*exp(-dot(q, q)*260.0)), vec3(60.0)) + warm*on*(0.05 + 0.5*spot + 6.0*bulb*smoothstep(0.004, 0.0015, abs(b.y - 0.004)))*(0.4 + 0.6*sat(v.z*-1.0));
    float NoV = max(dot(n, V), 0.02), F = 0.04 + 0.96*pow(1.0 - NoV, 5.0); vec3 gn = normalize(T*normalize(l + vec3(k*0.10*far, 0.0, 0.0)));
    s.normal = n; s.emissive = (bowl + lit)*(1.0 - F)*mix(1.0, 0.75, seam) + around(P, reflect(-V, n), 0.06)*F;
    float sh = dot(n, uKeyDir) > 0.0 ? cloudShadow(P)*shadowMaps(P, n) : 0.0; if (sh > 0.0) { float a2 = 0.09; vec3 h = normalize(V + uKeyDir); s.emissive += uKeyColor*sh*(0.05*D_GGX(sat(dot(gn, h)), 0.02) + 0.10*D_GGX(sat(dot(normalize(T*normalize(vec3(-bend.xy*0.9, -1.0))), h)), 0.10))*sat(dot(n, uKeyDir))*0.25; }`);
  // park lamp and side marker: coloured plastic with ribs on its inside over a pale housing
  const lens = lamp('lens', /* glsl */`
    float park = step(0.3, vCol.g), pitch = mix(0.0085, 0.0062, park), ribs = mix(0.35, 1.0, park), w = fwidth(vUv.x/pitch), x = fract(vUv.x/pitch) - 0.5, far = 1.0 - smoothstep(0.3, 0.9, w); vec3 n = normalize(vNor), side_ = normalize(cross(vec3(0.0, 1.0, 0.0), n));
    vec3 inner = normalize(n + side_*x*mix(0.35, 1.1, park)*far); float NoV = max(dot(n, V), 0.02), F = 0.04 + 0.96*pow(1.0 - NoV, 5.0), rib = mix(1.0, mix(0.72, 1.12, smoothstep(0.5, 0.1, abs(x))), far*ribs);
    float sun = dot(n, uKeyDir) > 0.0 ? cloudShadow(P)*shadowMaps(P, n)*max(dot(inner, uKeyDir), 0.0) : 0.0;
    vec3 body = vCol.rgb*rib*mix(0.75, 0.62, park)*(ambient(n)*0.8 + uKeyColor*sun/PI) + vCol.rgb*around(P, reflect(-V, inner), 0.25)*0.18;
    vec2 c = vUv - (park > 0.5 ? vec2(0.70, 0.758) : vec2(0.845, 0.89)); vec3 glow = vCol.rgb*mix(vec3(1.0, 0.8, 0.6), vec3(1.0, 0.62, 0.30), park)*min(uHeadlight, 1.0)*(0.10 + 0.9*exp(-dot(c, c)*mix(700.0, 260.0, park)))*mix(1.6, 2.6, park)*rib;
    s.normal = n; s.emissive = (body + glow)*(1.0 - F) + around(P, reflect(-V, n), 0.10)*F; if (sun > 0.0) s.emissive += uKeyColor*sun*0.04*D_GGX(sat(dot(n, normalize(V + uKeyDir))), 0.03);`);
  // the outer side of the panes: the sky and the plain in them, stronger the flatter one looks, over greenish tinted glass. The panes of glass.js are made to be looked through from inside
  const glass = createWorldMaterial({
    name: 'glass-outside', cabin: true, fog: false, unlit: true, transparent: true, uniforms: { ...C, ...own }, ambient: BODY_AMBIENT.replace(/vec3 ambientSpecular[^\n]*\n/, AROUND + 'vec3 ambientSpecular(vec3 P, vec3 R, float rough){ return around(P, R, rough); }\n'),
    surface: /* glsl */`vec3 n = normalize(vNor); float c = dot(n, V); if (c <= 0.0) discard; float F = 0.04 + 0.96*pow(1.0 - c, 5.0), f2 = 2.0*F/(1.0 + F), veil = 0.10;   /* both faces of the pane mirror; a trace of dust */
      float sun = dot(n, uKeyDir) > 0.0 ? cloudShadow(P)*shadowMaps(P, n) : 0.0; s.normal = n; alpha = f2 + (1.0 - f2)*0.30;
      s.emissive = (around(P, reflect(-V, n), 0.05)*f2 + (ambient(n) + uKeyColor*sun*max(dot(n, uKeyDir), 0.0)/PI)*vec3(0.012, 0.015, 0.014) + uKeyColor*sun*F*D_GGX(sat(dot(n, normalize(V + uKeyDir))), 0.012)*0.25)/alpha;`,
  }); glass.depthWrite = false;
  // under the truck the sky is hidden from the road. Where the sun reaches nothing is taken off, its shadow is drawn by the maps
  const G = { x: 0.90, z0: -2.35, z1: 3.02, h: 0.34 };
  const ground = createWorldMaterial({
    name: 'ground-under-truck', cabin: false, fog: false, unlit: true, transparent: true, vertexWorld: '#ifndef DEPTH_ONLY\nvRoad = position;\n#endif', vertexPars: '#ifndef DEPTH_ONLY\nvarying vec3 vRoad;\n#endif',
    fragmentPars: /* glsl */`#ifndef DEPTH_ONLY
varying vec3 vRoad;
float quarter(vec2 q){ float a = sqrt(1.0 + q.x*q.x), b = sqrt(1.0 + q.y*q.y); return (q.x/a*atan(q.y/a) + q.y/b*atan(q.x/b))/6.2831853; }   /* how much of the sky a rectangle overhead covers, corner by corner */
float tyre(vec2 p, vec2 c){ vec2 d = max(abs(p - c) - vec2(0.085, 0.075), 0.0); float l = length(d); return 0.92*exp(-l*l*420.0) + 0.45*exp(-l*9.0)*step(0.0001, l) + 0.45*step(l, 0.0001); }
#endif`,
    surface: /* glsl */`vec2 p = vRoad.xz; vec2 a = (vec2(-${G.x.toFixed(2)}, ${G.z0.toFixed(2)}) - p)/${G.h.toFixed(2)}, b = (vec2(${G.x.toFixed(2)}, ${G.z1.toFixed(2)}) - p)/${G.h.toFixed(2)};
      float roof = quarter(b) - quarter(vec2(a.x, b.y)) - quarter(vec2(b.x, a.y)) + quarter(a), t = 1.0; vec2 q = vec2(abs(p.x), p.y); t *= 1.0 - min(tyre(q, vec2(${WHEELS.trackF.toFixed(3)}, ${AXLES.front.toFixed(3)})), 0.97); t *= 1.0 - min(tyre(q, vec2(${WHEELS.trackR.toFixed(3)}, ${AXLES.rear.toFixed(3)})), 0.97);
      vec3 n = normalize(vNor); float sky = lum(ambient(n)), sun = lum(uKeyColor)*max(dot(n, uKeyDir), 0.0)/PI*cloudShadow(P)*shadowMaps(P, n); s.normal = n; s.emissive = vec3(0.0); alpha = (1.0 - (1.0 - 0.93*roof)*t)*sky/max(sky + sun, 1e-6);`,
  }); ground.depthWrite = false;
  return { paint, body, beam, lens, glass, ground, update() {},
    /** Gives parts made elsewhere the same reflections: those with a material of their own keep it (keep: true), the others get the one of the shell */
    dress(o, keep = false) { o.traverse(m => { if (!m.isMesh || m.material?.name !== 'truck-body') return; if (keep) lend(m.material, own); else if (!m.material.transparent) m.material = 'PAINT_ONLY' in m.material.defines ? paint : body; }); return o; } };
}
