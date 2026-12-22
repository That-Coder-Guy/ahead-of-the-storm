// Everything the road shaders sample, baked once at start-up:
//   asphalt / gravel  tiling close-up detail (normal.xy, tone, height), rendered on the GPU
//   strip             texture array of 32 m long pieces of road: tar snakes, cracks, patches, dips (strips.js)
//   log               1-D table along the terrain period: where passing is forbidden, per direction
import * as THREE from 'three';
import { Pass, makeRT } from '../core/pass.js';
import { PERIOD, roadY } from '../core/world.js';
import { STRIP_LAYERS, drawStrip } from './strips.js';

export const TILE = 2;            // metres covered by the asphalt and gravel tiles
/** Let the page draw and answer in between long jobs */
export const breathe = () => new Promise(r => setTimeout(r, 0));

// ------------------------------------------------------------------------------------------- close-up detail tiles
const CELLS = /* glsl */`
  vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz)*q.zyx); }
  /* tiling voronoi with n cells per tile. x: distance to nearest border (0 on the border), yzw: random values of the cell */
  vec4 cells(vec2 uv, float n, float seed){
    vec2 p = uv*n, i = floor(p), f = p - i; float d1 = 9.0, d2 = 9.0; vec3 id = vec3(0.0);
    for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
      vec2 o = vec2(float(a), float(b)); vec3 r = h3(mod(i + o, n) + seed*17.3);
      vec2 q = o + 0.12 + 0.76*r.xy - f; q *= mix(vec2(0.86, 1.14), vec2(1.14, 0.86), r.z); float d = dot(q, q);
      if (d < d1) { d2 = d1; d1 = d; id = r; } else if (d < d2) d2 = d;
    }
    return vec4(sqrt(d2) - sqrt(d1), id);
  }
  float vnoise(vec2 uv, float n, float seed){
    vec2 p = uv*n, i = floor(p), f = p - i; f = f*f*(3.0 - 2.0*f);
    float a = h3(mod(i, n) + seed).x, b = h3(mod(i + vec2(1., 0.), n) + seed).x, c = h3(mod(i + vec2(0., 1.), n) + seed).x, d = h3(mod(i + 1.0, n) + seed).x;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }`;

// Worn hot-mix: 6–14 mm aggregate standing out of darker binder. Returns (height, tone)
const ASPHALT = /* glsl */`
  vec2 mat(vec2 uv){
    vec4 a = cells(uv, 150.0, 1.0), b = cells(uv + 0.37, 260.0, 2.0);
    float big = step(0.38, a.y)*smoothstep(0.02, 0.34, a.x), small = step(0.25, b.y)*smoothstep(0.02, 0.4, b.x);
    float grit = vnoise(uv, 480.0, 3.0);
    float h = max(big*(0.62 + 0.38*a.z), small*(0.34 + 0.34*b.z)) + 0.10*grit;
    float stone = big > small*0.6 ? a.w : b.w;                           /* each stone has its own shade */
    float shade = 0.72 + 0.62*stone + 0.9*smoothstep(0.93, 0.99, stone) - 0.35*smoothstep(0.10, 0.02, stone);
    float cover = max(big, small*0.85);
    return vec2(h, mix(0.52 + 0.22*grit, shade, cover));
  }`;

// Crushed rock and river gravel up to 5 cm lying in dust
const GRAVEL = /* glsl */`
  float dome(float x){ x = clamp(x*1.9, 0.0, 1.0); return x*(2.0 - x); }
  vec2 mat(vec2 uv){
    vec2 w = uv + (vec2(vnoise(uv, 40.0, 5.0), vnoise(uv, 40.0, 6.0)) - 0.5)*0.012;
    vec4 a = cells(w, 34.0, 7.0), b = cells(w + 0.21, 66.0, 8.0), c = cells(w + 0.55, 128.0, 9.0), d = cells(w + 0.1, 250.0, 10.0);
    float A = step(0.93, a.y)*dome(a.x - 0.14 - 0.1*a.w), B = step(0.66, b.y)*dome(b.x - 0.08 - 0.1*b.w);
    float C = step(0.35, c.y)*dome(c.x - 0.04), D = step(0.25, d.y)*dome(d.x - 0.02);
    float dust = vnoise(uv, 24.0, 11.0)*0.5 + vnoise(uv, 90.0, 12.0)*0.25 + vnoise(uv, 400.0, 13.0)*0.25;
    float base = 0.12 + 0.20*dust; float h = base, t = 0.92 + 0.22*dust;
    float hd = D*0.30, hc = C*(0.36 + 0.1*c.z), hb = B*(0.52 + 0.14*b.z), ha = A*(0.80 + 0.2*a.z);
    if (hd > h) { h = hd; t = 0.72 + 0.55*d.w; } if (hc > h) { h = hc; t = 0.66 + 0.62*c.w; }
    if (hb > h) { h = hb; t = 0.62 + 0.72*b.w; } if (ha > h) { h = ha; t = 0.66 + 0.7*a.w; }
    return vec2(h, t);
  }`;

/** Bakes the materials in two steps, heights first and slopes from those: far less shader to compile than evaluating the
 *  material at five points. The compiling happens in the driver's own time. */
async function bakeTiles(renderer, size, aniso, specs) {
  const fine = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType, N = THREE.NearestFilter, cam = new THREE.Camera(), made = [];
  const pass = (body, uniforms) => { const p = new Pass(body, uniforms); Pass.all.pop(); made.push(p); return p; };       // nobody else needs these programs
  const mats = specs.map(s => pass(CELLS + s.body + 'void main(){ gl_FragColor = vec4(mat(vUv), 0.0, 1.0); }'));
  const slopes = pass(/* glsl */`
    uniform sampler2D tMat; uniform float uRelief;
    vec2 at(int x, int y){ return texelFetch(tMat, (ivec2(gl_FragCoord.xy) + ivec2(x, y) + ${size}) % ${size}, 0).rg; }
    void main(){
      vec2 c = at(0, 0), g = -vec2(at(1, 0).x - at(-1, 0).x, at(0, 1).x - at(0, -1).x)*uRelief; g /= sqrt(1.0 + dot(g, g));
      gl_FragColor = vec4(g*0.5 + 0.5, c.y/2.4, c.x);
    }`, { tMat: { value: null }, uRelief: { value: 0 } });
  await Promise.all(made.map(p => renderer.compileAsync(p.scene, cam)));
  const raw = makeRT(size, size, { type: fine, min: N, mag: N });
  const out = specs.map((s, i) => {
    const rt = makeRT(size, size, { type: THREE.UnsignedByteType, mips: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); rt.texture.anisotropy = aniso;
    mats[i].render(renderer, raw); slopes.uniforms.tMat.value = raw.texture; slopes.uniforms.uRelief.value = s.relief; slopes.render(renderer, rt); return rt.texture;
  });
  renderer.setRenderTarget(null); raw.dispose(); for (const p of made) p.material.dispose();
  return out;
}

// ------------------------------------------------------------------------------------------- 32 m strips
/** One piece of road, painted by a worker of its own */
const paintAside = (layer, W, H) => new Promise((ok, fail) => {
  const w = new Worker(new URL('./strips.js', import.meta.url), { type: 'module' });
  w.onmessage = e => { w.terminate(); ok(e.data); }; w.onerror = e => { e.preventDefault(); w.terminate(); fail(e); }; w.postMessage([layer, W, H]);
});

async function bakeStrips(size, aniso) {
  const W = size, H = size * 2, out = new Uint8Array(W * H * 4 * STRIP_LAYERS);
  await Promise.all(Array.from({ length: STRIP_LAYERS }, async (_, l) => { let d; try { d = await paintAside(l, W, H); } catch { await breathe(); d = drawStrip(l, W, H); } out.set(d, l * W * H * 4); }));
  const t = new THREE.DataArrayTexture(out, W, H, STRIP_LAYERS);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };  // the GPU has it, free 32 MB
  return t;
}

// ------------------------------------------------------------------------------------------- passing sight distance
export const LOG_N = 4096;
/** noPass[0]: westbound (−Z) traffic may not pass at index i (z = i·PERIOD/LOG_N); noPass[1]: eastbound. */
export function passingZones(minSight = 340) {
  const step = PERIOD / LOG_N, y = new Float32Array(LOG_N); for (let i = 0; i < LOG_N; i++) y[i] = roadY(i * step);
  const res = [-1, 1].map(dir => {
    const bad = new Uint8Array(LOG_N), n = Math.ceil(minSight / step);
    for (let i = 0; i < LOG_N; i++) {
      let m = -1e9; const eye = y[i] + 1.08;
      for (let k = 2; k <= n; k++) { const h = y[(i + dir * k + LOG_N * 2) % LOG_N], d = k * step; if ((h + 1.08 - eye) / d < m) { bad[i] = 1; break; } m = Math.max(m, (h - eye) / d); }
    }
    // zones shorter than 120 m or closer together than 120 m are merged, as a paint crew would
    const g = Math.round(120 / step), out = bad.slice();
    for (let i = 0; i < LOG_N; i++) if (bad[i]) for (let k = 1; k <= g; k++) if (bad[(i + k) % LOG_N]) { for (let j = 1; j < k; j++) out[(i + j) % LOG_N] = 1; }
    return out;
  });
  return res;
}

function bakeLog(zones) {
  const d = new Uint8Array(LOG_N * 4); for (let i = 0; i < LOG_N; i++) { d[i * 4] = zones[0][i] * 255; d[i * 4 + 1] = zones[1][i] * 255; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, LOG_N, 1); t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export async function createRoadTextures(ctx) {
  const r = ctx.renderer, q = ctx.quality.name, aniso = Math.min(q === 'low' ? 4 : 16, r.capabilities.getMaxAnisotropy());
  const tile = q === 'low' ? 512 : 1024;
  const strips = bakeStrips(q === 'low' || q === 'medium' ? 512 : 1024, aniso);
  const [[asphalt, gravel], strip] = await Promise.all([bakeTiles(r, tile, aniso, [{ body: ASPHALT, relief: 1.5 * tile / 1024 }, { body: GRAVEL, relief: 2.6 * tile / 1024 }]), strips]);
  const zones = passingZones();
  return { zones, uniforms: { tAsphalt: { value: asphalt }, tGravel: { value: gravel }, tStrip: { value: strip }, tRoadLog: { value: bakeLog(zones) } } };
}
