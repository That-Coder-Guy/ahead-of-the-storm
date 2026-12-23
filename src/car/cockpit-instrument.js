// What the dials and the radio share: the shader of printed faces lit from behind, and a small kit for hanging their meshes in the truck.
import * as THREE from 'three';
import { Builder, grid, lathe, roundBox, at } from './cockpit-geo.js';
import { createCabinMaterial, INST_LIGHT } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';

export const glsl3 = c => `vec3(${c.map(x => (+x).toFixed(4)).join(', ')})`;
/** Ink masks of a sheet (cockpit-sheet.js) over the colour of the part: white ink lit from behind, orange ink, gray ink */
const INK = /* glsl */`
  vec3 ink = texture2D(tPrint, vUv).rgb;
  s.albedo = mix(mix(mix(s.albedo, vec3(0.36, 0.37, 0.38), ink.b), ${glsl3(PAL.warning.c)}, ink.g), ${glsl3(PAL.print.c)}, ink.r);
  s.emissive += ((ink.r + ink.b*0.18)*${INST_LIGHT} + ink.g*vec3(1.0, 0.30, 0.04)*0.8)*instLevel()*uCabinLight;`;
export const printMaterial = () => createCabinMaterial({ uniforms: { tPrint: { value: null } }, fragmentPars: 'uniform sampler2D tPrint;', surface: INK });
export const setPrint = (m, tex) => { m.uniforms.tPrint.value = tex; return m; };

/** Flat sheet in XY, finely divided so the baked light has points to sit on */
export const quad = (w, h, x = 0, y = 0) => grid(Math.max(2, Math.round(w / 0.03)), Math.max(2, Math.round(h / 0.03)), (u, v) => [x + (u - 0.5) * w, y + (v - 0.5) * h, 0]);
/** Stretch a part's texture over a w × h rectangle round its origin */
export const overall = (g, w, h) => { const p = g.attributes.position.array, uv = g.attributes.uv.array; for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = p[i * 3] / w + 0.5; uv[i * 2 + 1] = p[i * 3 + 1] / h + 0.5; } return g; };
/** add(build, material, matrix): one mesh in truck space that takes part in the light bake */
export const kit = (truck, targets) => (build, mat, matrix) => {
  const b = new Builder(); build(b); const m = new THREE.Mesh(b.build(), mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrix.copy(matrix); truck.add(m); targets.push({ geometry: m.geometry, matrix: matrix.clone() }); return m;
};
/** Round knob with a ribbed edge and a white line on its face */
export function knob(b, x, y, r, h, mat, z = 0) {
  const k = at(x, y, z), o = []; for (let i = 0; i <= 3; i++) o.push([r * (1 - 0.03 * i), h * (0.35 + i * 0.2)]);
  b.add(lathe([[r * 1.25, -0.001], [r * 1.25, 0.0008], [r * 1.05, 0.0016], ...o, [r * 0.86, h], [0, h + 0.0004]], 32), mat, k); for (let i = 0; i < 24; i++) b.add(roundBox(0.0008, 0.0008, h * 0.6, 0.0003, { n: 1, seg: 1 }), mat, k.clone().multiply(at(Math.cos(i / 24 * 6.283) * r, Math.sin(i / 24 * 6.283) * r, h * 0.55, 0, 0, i / 24 * 6.283))); b.add(roundBox(0.0010, r * 0.5, 0.0005, 0.0002, { n: 1, seg: 1 }), PAL.print, k.clone().multiply(at(0, r * 0.55, h + 0.0004)));
}
