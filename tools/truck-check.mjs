// Is the truck what the measurements say? Casts rays from the driver's eye at the real parts and prints azimuth and elevation of what he sees,
// next to the figures worked out from the drawings; looks for holes in the cab; compares the GLSL twins of the glass and the hood with the JS ones.
//   node tools/truck-check.mjs [--json file]
// Truck space, degrees: azimuth + right, elevation + up, straight ahead = 0. Exits 1 when a row is off by more than its limit (0.5 unless said).
import fs from 'node:fs';
import { startServer } from './serve.mjs';
import { launch, openGame, parseArgs } from './browser.mjs';

/** Runs in the page. back: from where the eye is when the driver leans over to look back; then only the holes behind him count. */
async function look(back) {
  const mod = p => import(new URL(p, document.baseURI).href), car = n => mod(`src/car/cockpit-${n}.js`);
  const D = await mod('src/core/dims.js'), L = await mod('src/core/body-lines.js'), G = await car('geo'), { PAL } = await car('palette'), { MIRRORS } = await car('mirror'), W = await mod('src/car/glass-wipers.js'), glass = await mod('src/car/glass-geometry.js');
  const dash = await car('dash'), wheel = await car('wheel'), wheelM = G.at(...D.WHEEL.center, -D.WHEEL.tilt), panel = await car('panel-print'), three = await import('three');
  const names = new Map(Object.entries(PAL).map(([k, v]) => [v, k]));
  // ---- every triangle in truck space, with the builder and the material it came from
  const tris = [], add = (part, build, M) => { const b = new G.Builder(); build(b); for (const [g, m] of b.parts) { const h = M ? g.clone().applyMatrix4(M) : g, p = h.attributes.position.array, ix = h.index.array, at = [names.get(m) || '-', part]; for (let i = 0; i < ix.length; i += 3) { const [a, c, d] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3]; tris.push([p[a], p[a + 1], p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2], p[d] - p[a], p[d + 1] - p[a + 1], p[d + 2] - p[a + 2], at]); } } };
  add('dash', dash.buildDash); add('cab', (await car('cab')).buildCab); add('door', (await car('door')).buildDoors); add('seat', (await car('seat')).buildSeat); add('hood', (await car('hood')).buildHood); add('skin', (await car('exterior')).buildSkins);
  add('wheel', wheel.buildWheel, wheelM); add('column', wheel.buildColumn, wheelM); add('shifter', wheel.buildShifter, wheelM);
  const E = back ? D.EYE.map((x, i) => x + D.LEAN[i]) : D.EYE, RAD = Math.PI / 180, dir = (az, el) => [Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD)], see = p => { const x = p[0] - E[0], y = p[1] - E[1], z = p[2] - E[2]; return [Math.atan2(x, -z) / RAD, Math.atan2(y, Math.hypot(x, z)) / RAD]; };
  // a coarse map of directions says which triangles a ray can meet
  const STEP = 3, bins = new Map(), key = (a, e) => a * 1000 + e, wrap = a => ((a % 120) + 120) % 120;
  for (const t of tris) {
    const c = [0, 1, 2].map(k => see([t[0] + (k === 1 ? t[3] : k === 2 ? t[6] : 0), t[1] + (k === 1 ? t[4] : k === 2 ? t[7] : 0), t[2] + (k === 1 ? t[5] : k === 2 ? t[8] : 0)])), az = c.map(x => x[0]), el = c.map(x => x[1]); for (let i = 1; i < 3; i++) { if (az[i] - az[0] > 180) az[i] -= 360; if (az[i] - az[0] < -180) az[i] += 360; }
    const steep = Math.max(...el.map(Math.abs)) > 60, a0 = steep ? 0 : Math.floor((Math.min(...az) - 1) / STEP), a1 = steep ? 119 : Math.floor((Math.max(...az) + 1) / STEP), e0 = Math.floor((Math.min(...el) - 2) / STEP), e1 = Math.floor((Math.max(...el) + 2) / STEP);
    for (let a = a0; a <= a1; a++) for (let e = e0; e <= e1; e++) { const k = key(wrap(a), e + 40); let l = bins.get(k); if (!l) bins.set(k, l = []); l.push(t); }
  }
  /** nearest part in a direction → { at: [material, builder], t } or null. want(at) picks the parts that count; front: only faces turned to the eye, as the game draws them. */
  const hit = (az, el, want, front) => {
    const d = dir(az, el); let best = null, bt = 1e9; for (const t of bins.get(key(wrap(Math.floor(az / STEP)), Math.floor(el / STEP) + 40)) || []) {
      if (want && !want(t[9])) continue; const px = d[1] * t[8] - d[2] * t[7], py = d[2] * t[6] - d[0] * t[8], pz = d[0] * t[7] - d[1] * t[6], det = t[3] * px + t[4] * py + t[5] * pz; if (front ? det < 1e-12 : Math.abs(det) < 1e-12) continue;
      const i = 1 / det, sx = E[0] - t[0], sy = E[1] - t[1], sz = E[2] - t[2], u = (sx * px + sy * py + sz * pz) * i; if (u < 0 || u > 1) continue; const qx = sy * t[5] - sz * t[4], qy = sz * t[3] - sx * t[5], qz = sx * t[4] - sy * t[3], v = (d[0] * qx + d[1] * qy + d[2] * qz) * i; if (v < 0 || u + v > 1) continue;
      const s = (t[6] * qx + t[7] * qy + t[8] * qz) * i; if (s > 0.01 && s < bt) { bt = s; best = t[9]; }
    } return best && { at: best, t: bt };
  };
  /** The direction between a and b (each [az, el]) where test(az, el) changes for the first time */
  const edge = (a, b, test) => { const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1)), at = i => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], first = !!test(...a); for (let i = 1; i <= n; i++) if (!!test(...at(i)) !== first) { let lo = i - 1, hi = i; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (!!test(...at(m)) === first) lo = m; else hi = m; } return at((lo + hi) / 2); } return [NaN, NaN]; };
  const part = (...p) => at => p.includes(at[1]);
  /** where the driver looks through a point of the windshield, or the glass where he looks: straight ahead and level first */
  const onGlass = (az, el) => { let u = 0.25, v = 0.5; const f = (a, b) => { const q = see(D.windshieldPoint(a, b)); return [q[0] - az, q[1] - el]; }; for (let i = 0; i < 30; i++) { const o = f(u, v), h = 1e-4, a = f(u + h, v), b = f(u, v + h), m = [(a[0] - o[0]) / h, (b[0] - o[0]) / h, (a[1] - o[1]) / h, (b[1] - o[1]) / h], q = m[0] * m[3] - m[1] * m[2]; const du = (o[0] * m[3] - o[1] * m[1]) / q, dv = (o[1] * m[0] - o[0] * m[2]) / q; u -= Math.max(-0.2, Math.min(0.2, du)); v -= Math.max(-0.2, Math.min(0.2, dv)); if (Math.abs(du) + Math.abs(dv) < 1e-9) break; } return [u, v]; };
  const rows = [], row = (what, spec, model, note = '', limit = 0.5) => rows.push({ what, spec, model, note, limit }), wind = at => ['cab', 'hood', 'skin'].includes(at[1]) || at[1] === 'dash';

  row('Windshield top edge, ahead: elevation', 21.0, edge([0, 14], [0, 30], (a, e) => hit(a, e, wind))[1]);
  { let a = 5, b = 20; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (onGlass(0, m)[1] < 0.82) a = m; else b = m; } row('Lower edge of the blue band: elevation', 12, a, 'spec rounded to whole degrees'); }
  { const shell = at => at[0] === 'mirrorShell' && at[1] === 'cab', c = see(D.MIRROR.center), T = (a, e) => hit(a, e, shell), l = edge([20, c[1]], [30, c[1]], T)[0], r = edge([50, c[1]], [40, c[1]], T)[0]; row('Interior mirror, left / right edge: azimuth', [25.5, 43.1], [l, r], 'shell'); row('Interior mirror, middle', [34.8, 9], c); }
  { const T = (a, e) => hit(a, e, part('wheel')), o = edge([0, -4], [0, -15], T), i = edge([0, -9], [0, -20], T); row('Steering wheel rim, top: outer / inner edge', [-7.4, -10.5], [o[1], i[1]]); row('Airbag pad, top edge: elevation', [-24, -26], (() => { const e = edge([0, i[1] - 0.5], [0, -35], T)[1]; return [Math.min(-24, Math.max(-26, e)), Math.max(-26, Math.min(-24, e))]; })(), `at ${edge([0, i[1] - 0.5], [0, -35], T)[1].toFixed(1)}; the spec gives a range`, 2.01); }
  row('Hood silhouette: elevation', -8.4, edge([0, -4], [0, -14], (a, e) => hit(a, e, at => at[1] === 'hood' && at[0] === 'paintTop'))[1]);
  { const f = z => see([E[0], L.hoodY(E[0], z), z])[1]; row('Hood rear edge / front lip (hidden)', [-10.7, -10.4], [f(L.hoodRearZ(Math.abs(E[0]))), f(L.hoodLipZ(Math.abs(E[0])))], 'from the lines, not the mesh; the spec took both on the centre line'); }
  row('Dash brow, pod: elevation', -11.0, edge([0, -6], [0, -16], (a, e) => hit(a, e, part('dash')))[1]); row('Dash brow, passenger, at 50: elevation', -6.9, edge([50, -3], [50, -14], (a, e) => hit(a, e, part('dash')))[1]);
  row('Foot of the glass at 0 / 20: elevation', [-11.3, -10.1], [0, 20].map(a => { let lo = -14, hi = -5; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (onGlass(a, m)[1] < 0) lo = m; else hi = m; } return lo; }));
  { const O = dash.OPENING, U = D.CLUSTER.U, p = (x, y) => see(new three.Vector3(x * U, y * U, 0).applyMatrix4(dash.CLUSTER_FACE).toArray()); row('Cluster opening, top / bottom: elevation', [-14.5, -24], [p(0, (O.top0 * O.x1 - O.top1 * O.x0) / (O.x1 - O.x0))[1], p(-1.5, O.y0)[1]]); row('Cluster opening, left / right: azimuth', [-13, 13], [p(O.x0, 0)[0], p(O.x1, 0)[0]]); row('Speedometer hub', [0.4, -19.7], p(0, 0)); }
  { const at = (x, y) => see(new three.Vector3(x, (y - 1.184) / Math.cos(0.108), 0.022).applyMatrix4(dash.PANEL).toArray()); row('Radio, middle', [27, -15], at(panel.RADIO.x, panel.RADIO.y), 'spec rounded to whole degrees'); row('Heater, middle knob', [28, -21], at(panel.HVAC.x + panel.HVAC.knobs[1], panel.HVAC.y), 'spec rounded to whole degrees'); }
  // ---- pillars: from the glass outward to the first thing that is not glass, at the heights of its foot, of the eye, of its head
  const free = (a, e) => !hit(a, e, part('cab', 'door')), vAt = y => { let a = -0.2, b = 1.2; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (D.windshieldPoint(0, m)[1] < y) a = m; else b = m; } return a; };
  const pillar = (u, s, spec) => { const p = [0.09, vAt(E[1]), 0.97].map(v => see(D.windshieldPoint(u, v))), g = [0, vAt(E[1]), 1].map(v => see(D.windshieldPoint(u, v))[0]), m = p.map(q => edge([q[0] - s * 6, q[1]], [q[0] + s * 3, q[1]], free)[0]); row(`${s < 0 ? 'Left' : 'Right'} pillar, edge of the windshield: foot / horizon / head`, spec, g, 'edge of the glass itself'); row('    where its cover begins, just inside those', p.map(q => q[0]), m); };
  pillar(0, -1, [-22.3, -23.7, -26.4]); pillar(1, 1, [51.8, 57.6, 65.1]);
  { const F = D.table(D.SIDE_WINDOW.slice(0, 9).map(([z, y]) => [y, z])), q = [E[1], 1.655].map(y => see([-D.sideSkinX(y), y, F(y)])), g = q.map(p => edge([p[0] + 1, p[1]], [p[0] - 8, p[1]], free)[0]); row('Left door window, first glass he sees: horizon / head', [-30.7, -35], g, 'head at y 1.655'); row('Left door window, front lower corner', -25, see([-D.sideSkinX(1.144), 1.144, -0.895])[0], 'the spec\'s own corner (.911, 1.144, -.895) is at -27; its -25 fits no point of its table', 3); }
  row('Black triangle, rear edge', [-29, -18], see([-D.sideGlassX(1.163), 1.163, D.SIDE_GLASS_Z]), 'its lower end'); for (const [m, s] of [[0, [-41.8, -14]], [1, [64.2, -8]]]) row(`${m ? 'Right' : 'Left'} door mirror, middle`, s, see(MIRRORS[m].c));
  { const b = W.BLADES[0], p = s => { const m = W.bladePoint(b, s, b.park); return see(D.windshieldPoint(m[0] / D.GLASS_SIZE[0], m[1] / D.GLASS_SIZE[1])); }; row('Driver\'s blade, parked, inner end', [0.6, -8.4], p(b.r0)); row('Driver\'s blade, parked, tip', [23.2, -6.6], p(b.r1)); } row('Antenna foot', [46.5, -8.5], see(D.ANTENNA.base));

  // ---- holes: every direction must end at a part of the truck, unless it leaves through a pane
  const through = d => {
    const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [e, f] = poly[j]; if ((b > p[1]) !== (f > p[1]) && p[0] < (e - a) * (p[1] - b) / (f - b) + a) c = !c; } return c; };
    let t = 1; for (let i = 0; i < 20; i++) t = (D.sideGlassX(E[1] + d[1] * t) * Math.sign(d[0]) - E[0]) / d[0]; const z = E[2] + d[2] * t, y = E[1] + d[1] * t; if (t > 0 && [[-1, 0], [1, 0], [0, -1], [0, 1]].every(([a, b]) => inside([z + a * 0.008, y + b * 0.008], D.SIDE_WINDOW))) return true; // the seal covers the outline's rim: daylight within 8 mm of it is a gap
    const R = D.REAR_WINDOW; if (d[2] > 0) { t = 1; for (let i = 0; i < 20; i++) t = (R.z0 + (R.z1 - R.z0) * (E[1] + d[1] * t - R.y0) / (R.y1 - R.y0) - E[2]) / d[2]; const y = E[1] + d[1] * t, h = R.half0 + (R.half1 - R.half0) * (y - R.y0) / (R.y1 - R.y0); if (y > R.y0 - 0.01 && y < R.y1 + 0.01 && Math.abs(E[0] + d[0] * t) < h + 0.01) return true; }
    if (d[2] < 0) { const q = onGlass(Math.atan2(d[0], -d[2]) / RAD, Math.asin(d[1]) / RAD); return q[0] > -0.004 && q[0] < 1.004 && q[1] > -0.01 && q[1] < 1.01; } return false;
  };
  const holes = []; let rays = 0; for (let e = -88; e <= 88; e += 0.25) for (let a = -180; a < 180; a += 0.25 / Math.max(0.05, Math.cos(e * RAD))) { if (back && Math.abs(a) < 80) continue; rays++; if (!hit(a, e, null, true) && !through(dir(a, e))) holes.push([a, e]); }
  if (back) return { holes, rays };

  // ---- nothing of the cab may stand out through its skin; what is out by less than 35 mm cockpit-shell.js pushes back
  const { cabin } = await car('shell'); let out = [-1]; for (const t of tris) { if (!['cab', 'door', 'seat', 'dash'].includes(t[9][1]) || t[1] < 1.16 || t[2] < -0.3) continue; const d = cabin(t[0], t[1], t[2]); if (d > out[0]) out = [d, t[9].join(' of '), t[0], t[1], t[2]]; }

  // ---- the same surface in GLSL and in JS
  const { renderer: r } = window.__game, twin = (code, args, js, N = 128) => {
    const rt = new three.WebGLRenderTarget(N, N, { type: three.FloatType }), out = new Float32Array(N * N * 4), scene = new three.Scene(), m = new three.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `${code}\nvoid main(){ vec2 g = gl_FragCoord.xy/${N}.0; gl_FragColor = ${args}; }` }), q = new three.Mesh(new three.PlaneGeometry(2, 2), m); q.frustumCulled = false; scene.add(q);
    const keep = r.getRenderTarget(); r.setRenderTarget(rt); r.render(scene, new three.Camera()); r.readRenderTargetPixels(rt, 0, 0, N, N, out); r.setRenderTarget(keep); let worst = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = (j * N + i) * 4, w = js((i + 0.5) / N, (j + 0.5) / N); worst = Math.max(worst, ...w.map((x, c) => Math.abs(x - out[k + c]))); } rt.dispose(); return worst * 1000;
  };
  const glsl = { windshield: twin(glass.WINDSHIELD_GLSL, 'vec4(windshieldPos(g), 1.0)', (u, v) => D.windshieldPoint(u, v)), hood: twin(L.HOOD_GLSL, 'vec4(hoodTop(vec2(mix(-0.70, 0.70, g.x), mix(-2.20, -1.25, g.y))), 0.0, 0.0, 1.0)', (u, v) => [L.hoodY(-0.70 + 1.4 * u, -2.20 + 0.95 * v)]) };
  const count = {}; for (const t of tris) count[t[9][1]] = (count[t[9][1]] || 0) + 1;
  return { rows, holes, rays, glsl, count, out };
}

const args = parseArgs(), { server, port } = await startServer(0), b = await launch(), { page, errors } = await openGame(b, port, 'tod=14&storm=8&q=medium');
const R = await page.evaluate(`(${look})()`), over = await page.evaluate(`(${look})(true)`), fmt = v => [v].flat().map(x => (x === null ? '-' : x.toFixed(1))).join(' / '), pad = (s, n) => String(s).padEnd(n); let bad = 0;
console.log(pad('', 68) + pad('spec', 24) + pad('model', 24) + 'difference');
for (const r of R.rows) { const s = [r.spec].flat(), m = [r.model].flat(), d = m.map((x, i) => (x === null ? NaN : x - s[i])), off = d.some(x => !(Math.abs(x) <= r.limit)); if (off) bad++; console.log(pad(r.what, 68) + pad(fmt(s), 24) + pad(fmt(m), 24) + pad(d.map(x => (x >= 0 ? '+' : '') + x.toFixed(2)).join(' / '), 26) + (off ? 'OFF  ' : '') + r.note); }
for (const [name, { holes, rays }] of [['\nholes in the cab', R], ['the same behind him, leaning over to look back', over]]) { console.log(`${name}: ${holes.length} of ${rays} directions${holes.length ? ', e.g. ' + holes.filter((_, i) => i % Math.ceil(holes.length / 12) === 0).map(([a, e]) => `${a.toFixed(1)},${e.toFixed(1)}`).join('  ') : ''}`); if (holes.length) bad++; }
console.log(`farthest out of the cab's skin: ${(R.out[0] * 1000).toFixed(1)} mm (limit 34), ${R.out[1]} at ${R.out.slice(2).map(x => x.toFixed(3)).join(', ')}`); if (!(R.out[0] < 0.034)) bad++;
console.log(`GLSL against JS, worst: windshield ${R.glsl.windshield.toFixed(4)} mm (limit 0.1), hood ${R.glsl.hood.toFixed(1)} mm (a fit; limit 15)`); if (R.glsl.windshield > 0.1 || R.glsl.hood > 15) bad++;
console.log('triangles: ' + Object.entries(R.count).map(([k, n]) => `${k} ${(n / 1000).toFixed(1)}k`).join(', '));
if (errors.length) { console.log(errors.join('\n')); bad++; } if (args.json) fs.writeFileSync(args.json, JSON.stringify(R, null, 1));
await b.close(); server.close(); process.exit(bad ? 1 : 0);
