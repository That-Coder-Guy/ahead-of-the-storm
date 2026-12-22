// Everything the road shaders sample, baked once at start-up:
//   asphalt / gravel  tiling close-up detail (normal.xy, tone, height), rendered on the GPU
//   strip             texture array of 32 m long pieces of road: tar snakes, cracks, patches, dips
//   log               1-D table along the terrain period: where passing is forbidden, per direction
import * as THREE from 'three';
import { Pass, makeRT } from '../core/pass.js';
import { PERIOD, roadY } from '../core/world.js';

export const TILE = 2;            // metres covered by the asphalt and gravel tiles
export const STRIP_LEN = 32;      // metres along the road per strip piece (divides 512, so it survives rebases)
export const STRIP_WIDTH = 12.8;  // metres across, centred on the road
export const STRIP_LAYERS = 4;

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

function bakeTile(renderer, body, size, reliefTexels, aniso) {
  const rt = makeRT(size, size, { type: THREE.UnsignedByteType, mips: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  rt.texture.anisotropy = aniso;
  const pass = new Pass(CELLS + body + /* glsl */`
    void main(){
      float e = 1.0/${size}.0; vec2 c = mat(vUv);
      float dx = mat(vUv + vec2(e, 0.)).x - mat(vUv - vec2(e, 0.)).x, dy = mat(vUv + vec2(0., e)).x - mat(vUv - vec2(0., e)).x;
      vec2 g = -vec2(dx, dy)*${reliefTexels.toFixed(2)}; g /= sqrt(1.0 + dot(g, g));
      gl_FragColor = vec4(g*0.5 + 0.5, c.y/2.4, c.x);
    }`);
  pass.render(renderer, rt); renderer.setRenderTarget(null);
  pass.material.dispose();
  return rt.texture;
}

// ------------------------------------------------------------------------------------------- 32 m strips
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A wandering line from a to b (metres: [u, z]); every point also gets a relative width. */
function wander(r, a, b, amp, step = 0.12) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(L / step)), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  const w = [[0.9, r() * 6], [2.3, r() * 6], [5.1, r() * 6], [11, r() * 6]], k = [1, 0.5, 0.28, 0.12], pts = [];
  let jag = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = t * L; let o = 0; w.forEach((q, j) => { o += k[j] * Math.sin(s * q[0] + q[1]); });
    jag = jag * 0.72 + (r() - 0.5) * 0.45; o = (o * 0.45 + jag) * amp * Math.min(1, Math.min(t, 1 - t) * 12 + 0.25);
    pts.push([a[0] + (b[0] - a[0]) * t + nx * o, a[1] + (b[1] - a[1]) * t + ny * o, 0.75 + 0.5 * r()]);
  }
  return pts;
}

function drawStrip(layer, W, H) {
  const sx = W / STRIP_WIDTH, sy = H / STRIP_LEN, r = rng(911 + layer * 77);
  const canvas = fill => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { alpha: false, willReadFrequently: true }); g.fillStyle = fill; g.fillRect(0, 0, W, H); g.setTransform(sx, 0, 0, sy, W / 2, 0); g.lineCap = g.lineJoin = 'round'; return g; };
  const lines = canvas('#000');      // R tar, G open crack
  const body = canvas('#808000');    // R tone, G height (128 = neutral)
  lines.globalCompositeOperation = 'lighter';
  const stroke = (g, pts, width, style) => { // variable width, drawn as short segments
    g.strokeStyle = style;
    for (let i = 1; i < pts.length; i++) { g.lineWidth = width * (pts[i][2] + pts[i - 1][2]) * 0.5; g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke(); }
  };
  // The sealant is squeegeed over the crack: an uneven band that sometimes misses it
  const tar = (pts, width = 0.07) => { lines.globalCompositeOperation = 'lighten'; stroke(lines, pts, width, '#f00'); for (let i = 3; i < pts.length; i += 1 + (r() * 9 | 0)) if (r() < 0.3) { lines.fillStyle = '#e00000'; lines.beginPath(); lines.ellipse(pts[i][0], pts[i][1], width * (0.42 + r() * 0.22), width * (0.55 + r() * 0.9), 0, 0, 7); lines.fill(); } };
  const crack = (pts, width = 0.016, k = 1) => { lines.globalCompositeOperation = 'lighten'; stroke(lines, pts, width, `rgb(0,${255 * k | 0},0)`); stroke(body, pts, width * 9, 'rgba(118,112,0,0.35)'); };
  const across = (z, sealed, from = -4.35, to = 4.35, skew = 0.5) => {
    const pts = wander(r, [from, z + (r() - 0.5) * skew], [to, z + (r() - 0.5) * skew], 0.16);
    stroke(body, pts, 0.7, 'rgba(110,96,0,0.18)');                  // settled, darker with leaked water
    if (sealed) { tar(pts); if (r() < 0.55) { const k = pts.length * (0.2 + r() * 0.5) | 0, p = pts[k]; tar(wander(r, p, [p[0] + (r() < 0.5 ? 1 : -1) * (0.5 + r()), p[1] + (r() - 0.5) * 2.6], 0.14), 0.06); } }
    crack(pts, sealed ? 0.009 : 0.018, sealed ? 0.55 : 1);
  };
  const along = (u, z0, z1, sealed, amp = 0.12, width = 0.065) => { const pts = wander(r, [u, z0], [u + (r() - 0.5) * 0.25, z1], amp); if (sealed) tar(pts, width); else crack(pts, 0.015); return pts; };
  const alligator = (u, z, hw, hl) => {
    const g = 0.17, nx = Math.ceil(hw / g), nz = Math.ceil(hl / g), p = (i, j) => { const q = rng((i + 99) * 7919 + (j + 99) * 104729 + layer); return [u + (i + q() * 0.75) * g, z + (j + q() * 0.75) * g, 1]; };
    for (let i = -nx; i < nx; i++) for (let j = -nz; j < nz; j++) { const e = Math.hypot(i / nx, j / nz); if (e > 0.75 + r() * 0.3) continue; crack([p(i, j), p(i + 1, j)], 0.011, 0.9); crack([p(i, j), p(i, j + 1)], 0.011, 0.9); }
    body.fillStyle = 'rgba(96,84,0,0.45)'; body.beginPath(); body.ellipse(u, z, hw, hl, 0, 0, 7); body.fill();
  };
  const patch = (u0, z0, u1, z1, tone, seal = true) => {
    const j = () => (r() - 0.5) * 0.05; body.fillStyle = `rgba(${tone},${140 + r() * 14 | 0},0,0.93)`;
    const c = [[u0 + j(), z0 + j(), 1], [u1 + j(), z0 + j(), 1], [u1 + j(), z1 + j(), 1], [u0 + j(), z1 + j(), 1]];
    body.beginPath(); c.forEach((p, i) => (i ? body.lineTo(p[0], p[1]) : body.moveTo(p[0], p[1]))); body.closePath(); body.fill();
    // nothing older shows through the patch
    lines.globalCompositeOperation = 'source-over'; lines.fillStyle = '#000'; lines.fillRect(u0, z0, u1 - u0, z1 - z0);
    for (let i = 0; i < 4; i++) { const p = wander(r, c[i], c[(i + 1) % 4], 0.018); if (seal) tar(p, 0.075); else crack(p, 0.012, 0.8); }
  };
  const smear = (u, z, w, l, tone, a) => { const g = body.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(${tone},128,0,${a})`); g.addColorStop(1, `rgba(${tone},128,0,0)`); body.save(); body.translate(u, z); body.scale(w, l); body.fillStyle = g; body.beginPath(); body.arc(0, 0, 1, 0, 7); body.fill(); body.restore(); };
  // black tyre marks of a hard stop: two parallel streaks fading in
  const skid = (u, z0, len, drift) => { for (const o of [-0.8, 0.8]) for (let i = 0; i < 40; i++) { const t = i / 40; body.strokeStyle = `rgba(62,128,0,${0.05 + 0.28 * t * (r() < 0.12 ? 0.3 : 1)})`; body.lineWidth = 0.2; body.lineCap = 'butt'; body.beginPath(); body.moveTo(u + o + drift * t * t, z0 + len * t); body.lineTo(u + o + drift * (t + 0.025) ** 2, z0 + len * (t + 0.025)); body.stroke(); } body.lineCap = 'round'; };

  for (let i = 0; i < 5; i++) smear((r() - 0.5) * 8, r() * 32, 0.3 + r() * 0.8, 0.6 + r() * 3, r() < 0.6 ? 88 : 150, 0.35);
  if (layer === 0) {          // fair: thermal cracks, sealed in the last season but one
    across(6.4, true); across(20.6, true); across(27.3, false, -4.3, 0.3);
    along(-2.75, 9, 17.5, false); along(0.12, 1.5, 19, true, 0.05); along(4.02, 11, 25, false, 0.09);
  } else if (layer === 1) {   // heavily sealed
    across(3.2, true); across(13.8, true); across(14.9, true, -0.4, 4.3); across(25.4, true);
    along(0.1, 4, 28.5, true, 0.06, 0.08); const a = along(2.55, 2.5, 15.5, true, 0.2); along(-1.0, 12, 27, true, 0.22); along(-3.0, 1.5, 9, true, 0.16); along(3.3, 18, 30.5, false);
    for (let i = 12; i < a.length; i += 26) tar(wander(r, a[i], [a[i][0] + (r() - 0.5) * 1.6, a[i][1] + 0.5 + r() * 1.2], 0.1), 0.055);
  } else if (layer === 2) {   // patched
    across(2.6, true); across(29, true, -4.3, 1.4);
    alligator(-2.7, 21.5, 0.5, 2.6); alligator(-1.05, 23, 0.34, 1.2);
    patch(0.22, 7.2, 3.55, 13.4, 84); patch(-3.5, 14.2, -1.9, 16.1, 104); patch(2.1, 20.4, 3.3, 21.7, 66, false);
    along(0.1, 14, 30, true, 0.05); along(-3.9, 4, 13, false, 0.1);
    smear(-2.7, 26.6, 0.5, 0.5, 40, 0.8);                          // cold mix thrown in a hole
  } else {                    // good: one crack, a skid, some oil
    across(17.5, true); across(9.1, false, 0.4, 4.3); along(-0.12, 19, 30, true, 0.05);
    skid(1.9, 3.5, 11, 0.35); smear(1.75, 23.5, 0.16, 0.35, 34, 0.7); smear(1.85, 24.4, 0.07, 0.1, 34, 0.7); smear(-1.8, 12, 0.12, 0.2, 40, 0.6);
  }
  return [lines, body].map(g => g.getImageData(0, 0, W, H).data);
}

function bakeStrips(size, aniso) {
  const W = size, H = size * 2, out = new Uint8Array(W * H * 4 * STRIP_LAYERS);
  for (let l = 0; l < STRIP_LAYERS; l++) {
    const [a, b] = drawStrip(l, W, H); let k = l * W * H * 4;
    for (let i = 0; i < a.length; i += 4, k += 4) { out[k] = a[i]; out[k + 1] = a[i + 1]; out[k + 2] = b[i]; out[k + 3] = b[i + 1]; }
  }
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

export function createRoadTextures(ctx) {
  const r = ctx.renderer, q = ctx.quality.name, aniso = Math.min(q === 'low' ? 4 : 16, r.capabilities.getMaxAnisotropy());
  const tile = q === 'low' ? 512 : 1024;
  const zones = passingZones();
  return {
    zones,
    uniforms: {
      tAsphalt: { value: bakeTile(r, ASPHALT, tile, 1.5 * tile / 1024, aniso) },
      tGravel: { value: bakeTile(r, GRAVEL, tile, 2.6 * tile / 1024, aniso) },
      tStrip: { value: bakeStrips(q === 'low' || q === 'medium' ? 512 : 1024, aniso) },
      tRoadLog: { value: bakeLog(zones) },
    },
  };
}
