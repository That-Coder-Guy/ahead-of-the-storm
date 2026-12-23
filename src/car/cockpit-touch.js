// The fine surface of what the driver touches: lettering pressed into the airbag pad, print on the stalk, ribs of the pedals, stitched seams of
// the bench, scales of the rubber floor. All of it is flat or nearly so, so it lives in two small textures and a few lines in the cabin shader.
import * as THREE from 'three';
import { FONT, CPU } from './cockpit-sheet.js';

/** Fractions added to the detail layer of a palette entry (the texture array rounds them off): what vUv means on that part.
    PRINT: a place on the sheet below. SEAMS: metres to the nearest seam that runs along / across. FLOOR: metres on the unrolled mat.
    HOLES: those of the headliner, which are drawn in cockpit-mat.js. The mode is the fraction rounded to tenths, so stay clear of .05, .15 .. */
export const PRINT = 0.1, SEAMS = 0.2, FLOOR = 0.3, HOLES = 0.38;

const MM = 0.0003, W = 1024, H = 896;                   // metres per pixel, size of the sheet
/** Where each print lies, in pixels: left, top, width, height */
const PLACE = { pad: [4, 4, 784, 516], gas: [800, 4, 184, 434], brake: [4, 536, 500, 210], stalk: [520, 536, 440, 132], park: [520, 684, 268, 204], push: [800, 684, 100, 48], hazard: [800, 748, 56, 56], hood: [4, 760, 334, 64], blank: [920, 690, 60, 60] };
/** Give a part the print `name`: at(position) → [x, y] in metres from the middle of the print, y up. Without it: the part's own x and y. */
export function printed(g, name, at) {
  const [l, t, w, h] = PLACE[name], p = g.attributes.position.array, uv = g.attributes.uv.array, c = (x, m) => Math.max(-m, Math.min(m, x));
  for (let i = 0, k = 0; i < p.length; i += 3, k += 2) { const [x, y] = at ? at(p[i], p[i + 1], p[i + 2]) : [p[i], p[i + 1]]; uv[k] = (l + w / 2 + c(x / MM, w / 2 + 1)) / W; uv[k + 1] = (t + h / 2 - c(y / MM, h / 2 + 1)) / H; } return g;
}

/** Two canvases, one for heights and one for white ink, drawn in millimetres from the middle of a print, y up */
function pens() {
  const make = fill => { const c = typeof document === 'undefined' ? new OffscreenCanvas(W, H) : document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', CPU); g.fillStyle = fill; g.fillRect(0, 0, W, H); return g; }, relief = make('#808080'), ink = make('#000'), k = 0.001 / MM;
  const on = (g, name) => {
    const [l, t, w, h] = PLACE[name], X = x => l + w / 2 + x * k, Y = y => t + h / 2 - y * k; let shade = '#fff'; g.lineJoin = g.lineCap = 'round';
    const pen = {
      /** height in millimetres (relief) or 0..1 (ink) */
      set: v => { const b = Math.round(g === relief ? 128 + v * 100 : v * 255); shade = `rgb(${b},${b},${b})`; g.fillStyle = g.strokeStyle = shade; return pen; },
      path: (pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); if (close) g.closePath(); return pen; },
      line: (pts, w, close) => { pen.path(pts, close); g.lineWidth = w * k; g.stroke(); return pen; }, area: pts => { pen.path(pts, true); g.fill(); return pen; },
      /** a groove (h < 0) or a bead with a round bottom, w wide, on ground of height g0 */
      fold: (pts, h, w, close, g0 = 0) => { for (const t of [0.9, 0.7, 0.5, 0.3, 0.12]) pen.set(g0 + (h - g0) * Math.sqrt(1 - t * t)).line(pts, w * t, close); return pen; },
      rect: (x, y, w, h) => { g.fillRect(X(x - w / 2), Y(y + h / 2), w * k, h * k); return pen; }, dot: (x, y, r) => { g.beginPath(); g.arc(X(x), Y(y), r * k, 0, 7); g.fill(); return pen; },
      arc: (x, y, r, a, b, w) => { g.lineWidth = w * k; g.beginPath(); g.arc(X(x), Y(y), r * k, -b * Math.PI / 180, -a * Math.PI / 180); g.stroke(); return pen; },
      text: (s, x, y, size, width, weight = 700) => { g.font = `${weight} ${size * 1.38 * k}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.save(); g.translate(X(x), Y(y - size / 2)); g.scale(width * k / g.measureText(s).width, 1); g.fillText(s, 0, 0); g.restore(); return pen; }, // size: height of the capitals
    }; return pen;
  }; return { relief, ink, press: name => on(relief, name), print: name => on(ink, name) };
}
const BOWTIE = [[-26, -4.6], [-8.2, -4.6], [-8.2, -9], [11.2, -9], [11.2, -4.6], [20.6, -4.6], [26, 4.6], [8.2, 4.6], [8.2, 9], [-11.2, 9], [-11.2, 4.6], [-20.6, 4.6]];

function drawPad(P) { // from the middle of the print, 36.5 mm under the centre of the wheel
  const p = P.press('pad'), y0 = 36.5, seam = pts => { p.fold(pts, -0.9, 2.2); };
  const across = (f, a = 118) => Array.from({ length: 41 }, (_, i) => { const x = (i / 20 - 1) * a; return [x, f(Math.abs(x)) + y0]; });
  seam([[0, 24.5 + y0], [0, -4.5 + y0]]); seam([[0, -24.5 + y0], [0, -31 + y0]]); seam([[0, -41.5 + y0], [0, -52 + y0]]); seam([[0, -59 + y0], [0, -68 + y0]]);
  seam(across(x => 24.8 - 0.00042 * x * x)); seam(across(x => -68 - 26 * Math.pow(Math.max(0, x - 40) / 58, 1.7), 104));
  const tie = BOWTIE.map(([x, y]) => [x, y - 14.5 + y0]); p.fold(tie, -0.40, 4.4, true).fold(tie, 0.40, 2.4, true, -0.40);
  p.set(0.36).text('CHEVROLET', 0, -36 + y0, 6.4, 63); p.set(0.40).text('Supplemental Inflatable Restraint', 0, -55.5 + y0, 3.9, 77, 600);
  for (const s of [-1, 1]) { const x = s * 78, y = 12.5 + y0; p.set(-0.36).line([[x - 5, y + 1.3], [x + 1.5, y + 1.3], [x + 5, y + 4], [x + 5, y - 4], [x + 1.5, y - 1.3], [x - 5, y - 1.3]], 0.7, true); p.line([[x - 3.5, y - 1.5], [x - 3.5, y - 4], [x + 0.5, y - 4], [x + 0.5, y - 1.5]], 0.7); }
}
const WIPER = (p, x, y, k, spray) => { p.arc(x, y - 4 * k, 6.6 * k, 50, 130, 0.5).arc(x, y - 4 * k, 2.6 * k, 50, 130, 0.5); for (const a of [50, 130]) { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); p.line([[x + c * 2.6 * k, y + (s * 2.6 - 4) * k], [x + c * 6.6 * k, y + (s * 6.6 - 4) * k]], 0.5); } p.line([[x, y - 4.4 * k], [x, y + 2 * k]], 0.55); if (spray) for (const s of [-1, 1]) p.arc(x + s * 1.9 * k, y + 2.6 * k, 1.5 * k, 20, 160, 0.45); };
const LAMP = (p, x, y, dip) => { p.arc(x + 0.4, y, 2.1, -90, 90, 0.6).line([[x + 0.4, y + 2.1], [x - 0.7, y + 2.1], [x - 0.7, y - 2.1], [x + 0.4, y - 2.1]], 0.6); for (let i = 0; i < 5; i++) { const q = y + 1.9 - i * 0.95; p.line([[x - 4.6, q - (dip ? 0.8 : 0)], [x - 1.6, q]], 0.42); } };
function drawStalk(P) { // the driver's side of the barrel; x from its tip (−66) to its root (+66)
  const p = P.print('stalk').set(1), g = P.press('stalk'); for (const y of [16.5, -16.5]) for (let i = 0; i < 13; i++) g.set(0.45).line([[-36.5 + i * 1.15, y - 6], [-36.5 + i * 1.15, y + 6]], 0.55);
  p.set(0.82).text('WIPER', -29, 6.2, 3.3, 13.5).text('DELAY', -29, -5.6, 3.7, 13.5); WIPER(p, -29, 0.6, 0.85);
  p.text('MIST', -16.4, 8.0, 3.2, 9.5).area([[-10.4, 9.3], [-7.8, 9.3], [-9.1, 6.9]]).text('OFF', -15.2, 3.4, 3.2, 7.4).dot(-9.1, 3.4, 0.75); for (let i = 0; i < 5; i++) p.line([[-19 + i * 1.7, -0.4 - i * 2.05], [-8.4, -0.4 - i * 2.05]], 0.75);
  p.text('LOW', -14.6, -12.0, 3.2, 8).dot(-8.7, -12.0, 0.75);
  p.line([[-1, 5.0], [4.2, 5.0]], 1.1); for (const s of [-1, 1]) { const x = 11.4 + s * 3.9; p.line([[x + s * 3, 5.0], [x, 7.6], [x, 6.1], [x - s * 2.6, 6.1], [x - s * 2.6, 3.9], [x, 3.9], [x, 2.4]], 0.5, true); }
  WIPER(p, 3.8, -3.4, 0.95, true); LAMP(p, 14.4, -3.2); LAMP(p, 23, -3.2, true);
}
function drawPedals(P) {
  const b = P.press('brake'), rib = (p, x, y, w) => p.fold([[x - w / 2, y], [x + w / 2, y]], 0.55, 2.7); // low round ribs: steep ones flicker from the seat
  for (const [y0, n] of [[25.5, 7], [-7.5, 6]]) for (let i = 0; i < n; i++) for (const x of [-54, -18, 18, 54]) rib(b, x, y0 - i * 3.4, 34);
  const a = P.press('gas'); for (let i = 0; i < 34; i++) { const y = 59.4 - i * 3.6; for (const x of [-16.2, 0, 16.2]) if (y > -50 + Math.max(0, x + 4) * 1.4) rib(a, x, y, 12.6); }
  const q = P.press('park').set(1.1); for (let i = 0; i < 9; i++) q.line([[-32, 20 - i * 5], [32, 20 - i * 5]], 2.6);
}
function drawSmall(P) {
  const u = P.print('push').set(0.85); WIPER(u, -8.4, -0.2, 0.8, true); u.text('PUSH', 4.4, -0.8, 3.5, 11.5);
  P.print('hazard').set(0.75).line([[-4.2, -3.3], [4.2, -3.3], [0, 4]], 0.7, true).line([[-1.9, -2.1], [1.9, -2.1], [0, 1.2]], 0.55, true);
  P.print('hood').set(0.8).line([[-36, -2.5], [-28, -2.5], [-28, 1], [-32, 1], [-33.5, 3.6], [-36, 3.6], [-36, 1], [-44, 1], [-44, -2.5], [-41, -2.5]], 0.8).line([[-36.5, 3.8], [-43, 6.5]], 0.8).arc(-39, -2.5, 1.8, 0, 360, 0.8);
}

/** slope along x and y (±1), ink, share of the slope lost to smaller mips */
function pack(heights, inks) {
  const a = heights.getImageData(0, 0, W, H).data, b = inks.getImageData(0, 0, W, H).data, h = new Float32Array(W * H), q = new Float32Array(W * H), out = new Uint8Array(W * H * 4), K = 0.00001 / (2 * MM); new Uint32Array(out.buffer).fill(0x00007f7f); // flat, no ink; the canvas holds 100 steps to the millimetre
  for (let i = 0; i < h.length; i++) h[i] = a[i * 4]; for (let i = 2; i < q.length - 2; i++) q[i] = (h[i - 1] + h[i + 1]) * 0.24 + h[i] * 0.52; for (let i = W; i < q.length - W; i++) h[i] = (q[i - W] + q[i + W]) * 0.24 + q[i] * 0.52; // moulded edges are round
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, sx = (h[i + 1] - h[i - 1]) * K, sy = (h[i - W] - h[i + W]) * K, ss = sx * sx + sy * sy; if (b[i * 4]) out[i * 4 + 2] = b[i * 4]; if (ss > 1e-6) { out[i * 4] = 127.5 + sx * 127; out[i * 4 + 1] = 127.5 + sy * 127; out[i * 4 + 3] = Math.min(255, ss * 255); } }
  return out;
}

const CELL = [0.0095, 0.0082], N = 128;                 // one repeat of the scales is two rows of one
/** Rubber scales: rows of hexagons like shingles, each rising toward the driver and ending in a step */
function scales() {
  const h = new Float32Array(N * N), out = new Uint8Array(N * N * 4), M = 256 / N, [cx, cy] = CELL, at = (x, y) => h[(y & N - 1) * N + (x & N - 1)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const X = (i + 0.5) / N * cx, Y = (j + 0.5) / N * cy * 2; let best = 9, second = 9, dy = 0; // nearest and second nearest centre, wrapped
    for (let r = -1; r <= 2; r++) for (let c = -1; c <= 2; c++) { const px = (c + (r & 1) * 0.5) * cx, py = r * cy, d = Math.sqrt((X - px) ** 2 + (Y - py) ** 2); if (d < best) { second = best; best = d; dy = Y - py; } else if (d < second) second = d; }
    const rim = Math.min(1, (second - best) / 0.0022); h[j * N + i] = (0.00020 * (0.5 + dy / cy * 0.8) + 0.00012) * rim * (2 - rim);
  }
  const kx = N / (2 * cx), ky = N / (4 * cy); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * 4, sx = (at(i + 1, j) - at(i - 1, j)) * kx, sy = (at(i, j + 1) - at(i, j - 1)) * ky; out[o] = 127.5 + sx * 127; out[o + 1] = 127.5 + sy * 127; out[o + 2] = h[j * N + i] / 0.0003 * 255; out[o + 3] = Math.min(255, (sx * sx + sy * sy) * 255); }
  return out;
}
const slopes = (data, w, h, wrap) => { const t = new THREE.DataTexture(data, w, h); t.wrapS = t.wrapT = wrap; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };

const uniforms = { tTouch: { value: null }, tScales: { value: null } };
/** The two maps as bytes. Drawn beside the page (cockpit-form.js) */
export function touchMaps() { const P = pens(); drawPad(P); drawStalk(P); drawPedals(P); drawSmall(P); return [pack(P.relief, P.ink), scales()]; }
export function useTouch([touch, rubber]) { uniforms.tTouch.value = slopes(touch, W, H, THREE.ClampToEdgeWrapping); uniforms.tScales.value = slopes(rubber, N, N, THREE.RepeatWrapping); }

/** For createCabinMaterial: what turns these numbers into looks. Lookups inside the branches name their gradients (see Shader rules). */
export const TOUCH = {
  uniforms,
  fragmentPars: /* glsl */`
uniform sampler2D tTouch, tScales;
/* tilt n by a slope given along the texture's own axes; d: how far those move, in metres, from pixel to pixel */
vec3 press(vec3 n, vec3 P, vec2 slope, vec4 d){ vec3 px = dFdx(P), py = dFdy(P), a = cross(py, n), b = cross(n, px); float det = dot(px, a); return normalize(abs(det)*n - sign(det)*(dot(slope, d.xy)*a + dot(slope, d.zw)*b)); }
float pow2_(float x){ return x*x; }
/* 1 inside a rounded rectangle, a soft step at its edge */
float patch_(vec2 p, vec2 c, vec2 h, float r, float w){ vec2 q = abs(p - c) - h + r; return smoothstep(w, -w, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r); }
/* a row of stitches: dark thread on a line at distance d, dashes along s; finer than a pixel they melt into an even tone */
float stitch(float d, float s, float px){ float k = smoothstep(0.0045, 0.0011, px)*0.5, dash = 0.5 + k*2.0*(smoothstep(0.18, 0.30, abs(fract(s*222.0) - 0.5)) - 0.5); return dash*sat(1.0 - (abs(d) - 0.00035)/max(px, 0.0004))*min(1.0, 0.0007/max(px, 0.0004)); }`,
  relief: /* glsl */`
  { float mode = floor(fract(vMat.z)*10.0 + 0.5);   /* no layer may lie on a border: rounding would decide pixel by pixel */
    vec4 du = vec4(dFdx(vUv), dFdy(vUv)); vec3 dPx = dFdx(P), dPy = dFdy(P); float px = max(length(dPx), length(dPy)); gN0 = s.normal;
  if (mode == 1.0) {
    vec4 t = textureGrad(tTouch, vUv, du.xy, du.zw); vec2 g = t.xy*2.0 - 1.0; g *= step(0.012, abs(g));
    s.normal = press(s.normal, P, g*1.6, du*vec4(${(W * MM).toFixed(4)}, ${(-H * MM).toFixed(4)}, ${(W * MM).toFixed(4)}, ${(-H * MM).toFixed(4)}));
    s.roughness = sqrt(sqrt(min(pow4(s.roughness) + max(t.w - dot(g, g), 0.0)*0.7, 1.0))); s.albedo = mix(s.albedo*(1.0 - 0.35*sat(length(g)*1.4)), vec3(0.61, 0.61, 0.58), t.z);
  } else if (mode == 2.0) {
    /* light vinyl: the seams take dirt and shade, with stitches on either side of the cross seams; the skin has gone into soft creases */
    float along = vT.y - vT.z, groove = exp(-vUv.x*vUv.x/6e-6)*0.34 + exp(-vUv.y*vUv.y/6e-6)*0.5, fold = 0.0;
    s.albedo *= (1.0 - sat(groove))*(1.0 - 0.13*(stitch(vUv.x - 0.0008, along, px) + stitch(vUv.y - 0.0045, vT.x, px)));
    /* wrinkles lie across the places people sit on, a few millimetres apart from flat; the slope comes from three looks at stretched noise */
    float sit = exp(-pow2_((abs(vT.x) - 0.43)/0.20)), e = 0.004; vec2 q = vec2(vT.x*0.55 + along*0.12, along*1.5 + sin(vT.x*9.0)*0.05); vec4 dq = vec4(vec2(px*0.55, 0.0), vec2(0.0, px*1.5));
    vec3 h = vec3(textureGrad(tNoise, q, dq.xy, dq.zw).r, textureGrad(tNoise, q + vec2(e*0.55, 0.0), dq.xy, dq.zw).r, textureGrad(tNoise, q + vec2(0.0, e*1.5), dq.xy, dq.zw).r); h *= h;
    s.normal = normalize(s.normal - transpose(mat3(uTruckInv))*vec3(h.y - h.x, 0.6*(h.z - h.x), -(h.z - h.x))*(0.0045*(0.25 + 0.75*sit)/e)*step(vT.z, 0.25));
  } else if (mode == 3.0) {
    vec2 st = vUv/vec2(${CELL[0]}, ${CELL[1] * 2}); vec4 t = textureGrad(tScales, st, du.xy/vec2(${CELL[0]}, ${CELL[1] * 2}), du.zw/vec2(${CELL[0]}, ${CELL[1] * 2})); vec2 g = t.xy*2.0 - 1.0;
    /* smooth bands frame five fields in each footwell, a wider one follows the sill; the tunnel and the toe board are scales throughout */
    float ax = abs(vT.x - 0.02), field = 0.0, fw = max(px, 0.0008); vec2 p = vec2(ax, vT.z);
    for (int i = 0; i < 5; i++) field = max(field, patch_(p, vec2(0.500, -0.840 + float(i)*0.168), vec2(0.185, 0.066), 0.012, fw));
    float outer = max(1.0 - patch_(p, vec2(0.500, -0.500), vec2(0.225, 0.448), 0.03, fw), field)*smoothstep(0.735, 0.735 - 2.0*fw, ax + 0.0);
    s.normal = press(s.normal, P, g*outer, du); s.roughness = sqrt(sqrt(min(pow4(mix(0.60, 0.56, outer)) + max(t.w - dot(g, g), 0.0)*0.6*outer, 1.0)));
    /* rubbed smooth and shiny under the heels, gray with dust toward the edges and in the joints between the scales */
    float heel = exp(-dot((vT.xz - vec2(-0.40, -0.80))*vec2(3.2, 6.0), (vT.xz - vec2(-0.40, -0.80))*vec2(3.2, 6.0))), dust = texture2D(tNoise, vT.xz*0.55).r;
    s.albedo = vCol.rgb*mix(1.0, 0.75 + 0.45*t.z, outer) + vec3(0.008, 0.0075, 0.0066)*(0.75 + 0.25*(1.0 - t.z)*outer)*smoothstep(0.30, 0.75, dust)*(1.0 - 0.8*heel); s.roughness *= 1.0 - 0.28*heel;
  } }`,
};
