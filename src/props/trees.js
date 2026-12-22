// Trees of the Plains: cottonwood, elm/hackberry and eastern redcedar.
// They grow in a worker (tree-mesh.js). Far trees are impostors baked at start-up with colour, normal and leafiness, so
// they are lit by exactly the same model as the real ones.
import * as THREE from 'three';
import { createWorldMaterial } from './shader.js';
import { Pass } from '../core/pass.js';
import { geometryOf } from './pool.js';

// species index is baked in the vertex shader through uLeaf (albedo) per variant
export const TREES = [
  { name: 'cottonwoodA', kind: 'cottonwood', leaf: [0.074, 0.104, 0.028], bark: [0.20, 0.175, 0.145] },
  { name: 'cottonwoodB', kind: 'cottonwood', leaf: [0.080, 0.108, 0.030], bark: [0.21, 0.185, 0.155] },
  { name: 'elmA', kind: 'elm', leaf: [0.054, 0.082, 0.024], bark: [0.13, 0.11, 0.09] },
  { name: 'elmB', kind: 'elm', leaf: [0.060, 0.086, 0.026], bark: [0.13, 0.115, 0.095] },
  { name: 'cedarA', kind: 'cedar', leaf: [0.044, 0.056, 0.026], bark: [0.13, 0.085, 0.06] },
  { name: 'cedarB', kind: 'cedar', leaf: [0.050, 0.060, 0.030], bark: [0.13, 0.085, 0.06] },
];

const SWAY = /* glsl */`
/* wind response of a tree: whole-crown lean plus branch and leaf motion */
vec3 treeSway(vec3 base, float h, float flex, float phase, float leaf, float seed){
  vec2 w = stormWind(base.xz); float ws = length(w); vec2 d = w/max(ws, 0.1); float t = uTime + seed*40.0; float k = ws*0.0042;
  float gust = 0.7 + 0.3*sin(t*0.7 + base.z*0.01) + 0.2*sin(t*1.9 + seed*9.0); float a = flex*flex;
  vec3 o = vec3(d.x, 0.0, d.y)*k*h*a*gust*(1.0 + 0.35*sin(t*(1.6 + seed) + phase*0.5));
  o += vec3(sin(t*2.3 + phase), 0.6*sin(t*3.1 + phase*1.7), cos(t*2.7 + phase*1.3))*flex*(0.02 + ws*0.009);
  o += leaf*vec3(sin(t*9.0 + phase*7.0), sin(t*11.0 + phase*5.0), cos(t*10.0 + phase*3.0))*(0.006 + 0.0026*ws);
  o.y -= dot(o.xz, o.xz)*0.03; return o;
}`;
const FOLIAGE = /* glsl */`
void foliage(inout Surface s, vec3 leafCol, float bright, vec2 tilt, float oc, float seed, vec3 P, vec3 V){
  float ws = length(stormWind(P.xz)); float flip = smoothstep(9.0, 24.0, ws)*smoothstep(0.45, 0.8, fract(bright*7.3 + tilt.x*3.1 + sin(uTime*3.0 + P.y + P.x*0.7)*0.25)); // undersides show in a gale
  vec3 c = leafCol*(0.30 + 1.15*bright)*(0.55 + 0.45*oc)*mix(vec3(1.0), vec3(1.22, 1.06, 0.75), fract(seed*13.7)*0.55); c = mix(c, c*0.75 + vec3(0.045, 0.055, 0.035), flip*0.7);
  s.albedo = c; s.normal = normalize(s.normal + vec3(tilt.x, tilt.y*0.6, tilt.x*tilt.y*2.0)*0.75); s.roughness = 0.85; s.specular = 0.5;
  s.normal = normalize(s.normal + V*max(0.45 - dot(s.normal, V), 0.0)); // leaves at the silhouette are not mirrors s.sss = 0.75; s.ao = oc;
}`;

/** near trees */
function treeMaterial(sp, tLeaf, fadeRange, msaa) {
  return createWorldMaterial({
    name: 'props:tree', side: THREE.DoubleSide, alphaToCoverage: msaa, uniforms: { tLeaf, uLeaf: { value: new THREE.Vector3(...sp.leaf) }, uBark: { value: new THREE.Vector3(...sp.bark) }, uLod: { value: new THREE.Vector2(...fadeRange) } }, defines: msaa ? { A2C: '' } : {},
    vertexPars: SWAY + /* glsl */`attribute vec4 aT, aInst; varying vec4 vT; flat varying float vSeed; varying float vFade; uniform vec2 uLod;`,
    vertexLocal: `vT = aT; vSeed = aInst.x;`,
    vertexWorld: /* glsl */`{ vec3 b = M[3].xyz; wp.xyz += treeSway(b, wp.y - b.y, aT.z, aT.y, aT.x, aInst.x); vFade = smoothstep(uLod.x, uLod.y, distance(b, uCamPos));
      #ifdef DEPTH_ONLY
        if (vFade > 0.5) wp.xyz = b;
      #else
        if (vFade >= 1.0) wp.xyz = b;
      #endif
    }`,
    fragmentPars: FOLIAGE + /* glsl */`varying vec4 vT; flat varying float vSeed; varying float vFade; uniform sampler2D tLeaf; uniform vec3 uLeaf, uBark;`,
    surface: /* glsl */`
      if (ign(gl_FragCoord.xy) < vFade) discard;
      vec4 lf = texture2D(tLeaf, vUv); vec3 bk = texture2D(tNoise, vec2(vUv.x*1.4, vUv.y*0.13) + vSeed).rgb; vec3 bk2 = texture2D(tNoise, vec2(vUv.x*3.7, vUv.y*0.4) + vSeed).rgb;
      if (vT.x > 0.5) {
        #ifdef A2C
          alpha = sat((lf.a - 0.5)/max(fwidth(lf.a), 0.08) + 0.5);
        #else
          alpha = step(0.5, lf.a);
        #endif
        if (alpha < 0.05) discard;
        if (!gl_FrontFacing) s.normal = -s.normal; /* crown normals point outward on both sides */
        foliage(s, uLeaf, sat(lf.r*mix(0.62, 1.38, fract(vT.y*3.7))), lf.gb*2.0 - 1.0, vT.w, vSeed, P, V);
      } else {
        float ridge = smoothstep(0.35, 0.65, bk.r*0.6 + bk2.r*0.4); s.albedo = uBark*(0.45 + 0.8*ridge); s.roughness = 0.92; s.ao = vT.w*(0.6 + 0.4*ridge); s.normal = normalize(s.normal + (bk2 - 0.5)*0.8);
      }
      s.albedo *= 1.0 - 0.3*stormWet(P.xz);`,
    depthAlpha: 'if (vT.x > 0.5) alpha = step(0.45, textureLod(tLeaf, vUv, 1.0).a);',
  });
}

/** far trees: camera-facing cards with baked colour and normals; instances are (seed, atlas cell, half width, height) */
function impostorMaterial(tImp0, tImp1, cols, fadeRange, msaa) {
  return createWorldMaterial({
    name: 'props:impostor', side: THREE.DoubleSide, alphaToCoverage: msaa, uniforms: { tImp0, tImp1, uGrid: { value: new THREE.Vector2(4, 3) }, uLeafC: { value: cols }, uLod: { value: new THREE.Vector2(...fadeRange) } }, defines: msaa ? { A2C: '' } : {},
    vertexPars: SWAY + /* glsl */`attribute vec4 aInst; varying vec2 vCell; varying vec3 vR, vF; flat varying vec2 vI; varying float vFade, vDist; uniform vec2 uLod, uGrid;`,
    vertexWorld: /* glsl */`{
      vec3 b = M[3].xyz; vec3 f = uCamPos - b; f.y = 0.0; float dist = length(f); vFade = smoothstep(uLod.x, uLod.y, dist); vDist = dist; f /= max(dist, 1e-3); vec3 upv = vec3(0.,1.,0.);
      #ifdef DEPTH_ONLY
        f = normalize(uKeyDir); upv = normalize(cross(cross(upv, f), f)*-1.0 + vec3(0.0, 1e-4, 0.0)); if (vFade < 0.5) b.y -= 200.0;
        b -= f*aInst.z*position.y; // lean the card behind the crown so the tree does not shade its own picture
      #endif
      vec3 r = normalize(cross(vec3(0.,1.,0.), f)); float cell = floor(aInst.y + 0.5), mir = fract(aInst.x*5.77) < 0.5 ? -1.0 : 1.0;
      wp.xyz = b + r*(position.x*aInst.z*mir) + upv*(position.y*aInst.w - 0.15);
      wp.xyz += treeSway(b, position.y*aInst.w, position.y*0.8, aInst.x*6.0, 0.0, aInst.x)*vec3(1.0, 0.0, 1.0);
      if (vFade <= 0.0) wp.xyz = b;
      vCell = (vec2(position.x*0.5 + 0.5, position.y) + vec2(mod(cell, uGrid.x), floor(cell/uGrid.x)))/uGrid; vR = r*mir; vF = f; vI = vec2(aInst.x, floor(cell*0.5 + 0.01));
    }`,
    fragmentPars: FOLIAGE + /* glsl */`varying vec2 vCell; varying vec3 vR, vF; flat varying vec2 vI; varying float vFade, vDist; uniform sampler2D tImp0, tImp1; uniform vec3 uLeafC[12];`,
    surface: /* glsl */`
      if (ign(gl_FragCoord.xy) >= vFade) discard;
      vec4 a = texture2D(tImp0, vCell), b = texture2D(tImp1, vCell); float cov = a.a;
      #ifdef A2C
        alpha = sat(mix((cov - 0.45)/max(fwidth(cov), 0.10) + 0.5, cov*1.7, smoothstep(250.0, 900.0, vDist)));
      #else
        alpha = step(mix(0.45, 0.3, smoothstep(250.0, 900.0, vDist)), cov);
      #endif
      if (alpha < 0.05) discard;
      a.rgb /= max(cov, 0.02); b /= max(cov, 0.02); vec3 n = b.xyz*2.0 - 1.0; s.normal = normalize(vR*n.x + vec3(0.,1.,0.)*n.y + vF*n.z);
      if (a.g > 0.5) foliage(s, uLeafC[int(vI.y*2.0 + 0.5)], a.r, vec2(0.0), a.b, vI.x, P, V); else { s.albedo = uLeafC[int(vI.y*2.0 + 0.5) + 1]*0.8; s.roughness = 0.9; s.ao = a.b; }
      s.albedo *= 1.0 - 0.3*stormWet(P.xz);`,
    depthAlpha: 'alpha = step(0.4, textureLod(tImp0, vCell, 1.0).a);',
  });
}

/** Draws the pictures of the far trees */
const portraitMaterial = tLeaf => new THREE.ShaderMaterial({ name: 'tree-portrait', side: THREE.DoubleSide, uniforms: { tLeaf, uPass: { value: 0 } },
  vertexShader: 'attribute vec4 aT; varying vec4 vT; varying vec2 vU; varying vec3 vN; void main(){ vT = aT; vU = uv; vN = mat3(modelViewMatrix)*normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tLeaf; uniform float uPass; varying vec4 vT; varying vec2 vU; varying vec3 vN; void main(){ vec4 l = texture2D(tLeaf, vU); vec3 n = normalize(vN); if (vT.x > 0.5) { if (l.a < 0.5) discard; n = normalize(n + vec3(l.g*2.0 - 1.0, l.b*1.2 - 0.6, 0.0)*0.6); } gl_FragColor = uPass < 0.5 ? vec4(vT.x > 0.5 ? clamp(l.r*mix(0.62, 1.38, fract(vT.y*3.7)), 0.0, 1.0) : 0.5, vT.x, vT.w, 1.0) : vec4(n*0.5 + 0.5, 1.0); }` });

const COLS = 4, ROWS = 3;
const reach = g => { const b = g.boundingBox; return [Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z) * 1.02, b.max.y * 1.02]; }; // half width and height of a picture

/** Render each variant from two sides into atlases. 0: (brightness, isLeaf, occlusion, cover) premultiplied; 1: view normal. */
function bake(renderer, mat, geos, cell) {
  const rt = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(cell * COLS, cell * ROWS, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, samples: 4 }); t.texture.anisotropy = 4; return t; });
  const sc = new THREE.Scene(), me = new THREE.Mesh(geos[0], mat); me.frustumCulled = false; sc.add(me); const cam = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 200);
  const old = renderer.getRenderTarget(), col = new THREE.Color(); renderer.getClearColor(col); const oa = renderer.getClearAlpha(); renderer.setClearColor(0, 0);
  for (let p = 0; p < 2; p++) {
    mat.uniforms.uPass.value = p; renderer.setRenderTarget(rt[p]); renderer.clear();
    geos.forEach((g, k) => { const [hw, h] = reach(g); me.geometry = g; for (let v = 0; v < 2; v++) { const c = k * 2 + v; me.rotation.y = v * 1.9; cam.left = -hw; cam.right = hw; cam.top = h; cam.bottom = 0; cam.position.set(0, 0, 60); cam.updateProjectionMatrix(); rt[p].viewport.set((c % COLS) * cell, Math.floor(c / COLS) * cell, cell, cell); rt[p].scissor.copy(rt[p].viewport); rt[p].scissorTest = true; renderer.setRenderTarget(rt[p]); renderer.render(sc, cam); } });
  }
  renderer.setRenderTarget(old); renderer.setClearColor(col, oa); return rt.map(t => t.texture);
}

/** The materials, before there is anything to put them on. near: distances between which the real trees give way to pictures */
export function treeMaterials(ctx, near) {
  const msaa = ctx.quality.msaa > 0, tLeaf = { value: null }, tImp = [{ value: null }, { value: null }], cols = TREES.flatMap(t => [new THREE.Vector3(...t.leaf), new THREE.Vector3(...t.bark)]);
  return { near, tLeaf, tImp, portrait: portraitMaterial(tLeaf), impostor: impostorMaterial(...tImp, cols, near, msaa), materials: TREES.map(t => treeMaterial(t, tLeaf, near, msaa)) };
}
/** M: treeMaterials(), grown: grove() of tree-mesh.js */
export function createTrees(ctx, M, { leaves, meshes }) {
  const { data, width } = leaves[0], t = M.tLeaf.value = new THREE.DataTexture(data, width, width, THREE.RGBAFormat, THREE.UnsignedByteType); t.mipmaps = leaves; t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  const geos = meshes.map(geometryOf);
  Pass.later.push(() => { bake(ctx.renderer, M.portrait, geos, ctx.quality.name === 'low' ? 256 : 512).forEach((t, i) => { M.tImp[i].value = t; }); M.portrait.dispose(); });
  const card = new THREE.BufferGeometry(); card.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); card.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); card.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); card.setIndex([0, 1, 2, 0, 2, 3]); card.computeBoundingSphere();
  return { geos, card, dims: geos.flatMap(g => [reach(g), reach(g)]), near: M.near, impostor: M.impostor, materials: M.materials, height: geos.map(g => g.boundingBox.max.y) };
}
