// What you hear with the truck stopped before the storm: meadow birds by day, crickets and frogs by night, wind in the grass.
// Loops are written with wrap-around, so they repeat seamlessly; bird phrases are one-shots. Pure functions → {rate, ch}.
import { Rand, Svf } from './kernels.js';
import { render, loopable } from './foley.js';

const TAU = Math.PI * 2;
/** glide between [t, frequency] points on a log scale */
const glide = (pts, t) => { let i = 0; while (i < pts.length - 2 && t > pts[i + 1][0]) i++; const [a, f] = pts[i], [b, g] = pts[i + 1], x = Math.min(1, Math.max(0, (t - a) / (b - a))), s = x * x * (3 - 2 * x); return f * (g / f) ** s; };
/** notes: [start, length, [[t,f]…] relative 0..1, level, vibrato Hz, vibrato depth]; sung by a small syrinx: nearly pure tone, breathy edges */
function sing(notes, tail = 0.35, seed = 1) {
  const end = Math.max(...notes.map(n => n[0] + n[1])) + tail, rate = 22050, r = new Rand(seed), out = render(end, () => 0, { rate, peak: 0 }), o = out.ch[0];
  for (const [t0, len, pts, a, vf = 0, vd = 0] of notes) { let ph = r.next() * TAU; const n0 = Math.round(t0 * rate), n = Math.round(len * rate); for (let i = 0; i < n; i++) { const x = i / n, t = i / rate, f = glide(pts, x) * (1 + vd * Math.sin(TAU * vf * t)); ph += TAU * f / rate; const e = Math.min(1, x / 0.12) * Math.min(1, (1 - x) / 0.22), env = e * e * (3 - 2 * e) * a; o[n0 + i] += (Math.sin(ph) + 0.10 * Math.sin(2 * ph + 0.4) + 0.03 * Math.sin(3 * ph)) * env * (1 + 0.05 * r.bi()); } }
  // open country has no walls: only a couple of faint, dull returns from the ground and the ditch
  let lp = 0; const d1 = Math.round(0.021 * rate), d2 = Math.round(0.047 * rate); for (let i = d2; i < o.length; i++) { lp += 0.35 * (o[i - d1] * 0.18 + o[i - d2] * 0.12 - lp); o[i] += lp; } let p = 0; for (const v of o) p = Math.max(p, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] *= 0.7 / p; return out;
}

/** western meadowlark: a few slow, clear, flute-like whistles, then a fast bubbling fall */
export function meadowlark(seed) {
  const r = new Rand(seed * 131 + 7), notes = [], k = 1900 + 350 * r.next(); let t = 0; const n = 2 + (r.next() * 2 | 0); let f = k * (1.05 + 0.25 * r.next());
  for (let i = 0; i < n; i++) { const g = k * [1, 1.335, 0.84, 1.19, 1.5][r.next() * 5 | 0], len = 0.17 + 0.16 * r.next(); notes.push([t, len, [[0, f * 1.02], [0.6, f], [1, f * (0.93 + 0.1 * r.next())]], 0.85]); t += len + 0.03 + 0.07 * r.next(); f = g; }
  const m = 6 + (r.next() * 4 | 0); for (let i = 0; i < m; i++) { const len = 0.045 + 0.05 * r.next(), top = k * (1.75 - 0.9 * i / m) * (0.85 + 0.3 * r.next()), dn = r.next() < 0.6 ? 0.66 : 1.4; notes.push([t, len, [[0, top], [0.5, top * (1 + dn) / 2], [1, top * dn]], 0.5 + 0.35 * r.next(), 95, 0.05]); if (r.next() < 0.45) notes.push([t + 0.012, len * 0.8, [[0, top * 0.62], [1, top * 0.8]], 0.3]); t += len * (0.85 + 0.35 * r.next()); }
  return sing(notes, 0.35, seed);
}
/** dickcissel: dick, dick, ciss-ciss-ciss – dry and insect-like, from a fence wire */
export function dickcissel(seed) {
  const r = new Rand(seed * 57 + 3), notes = []; let t = 0; for (let i = 0; i < 2 + (r.next() * 2 | 0); i++) { const f = 3500 + 300 * r.next(); notes.push([t, 0.045, [[0, f * 1.35], [0.4, f], [1, f * 0.8]], 0.9]); t += 0.19 + 0.04 * r.next(); } t += 0.05;
  for (let i = 0; i < 3 + (r.next() * 2 | 0); i++) { for (let k = 0; k < 7; k++) notes.push([t + k * 0.0145, 0.013, [[0, 5200], [1, 4100]], 0.6 - 0.04 * k]); t += 0.16; } return sing(notes, 0.3, seed);
}
/** mourning dove, far off in a shelter belt */
export function dove() { const f = 480; return sing([[0, 0.42, [[0, f], [0.45, f * 1.32], [1, f * 0.98]], 0.55], [0.55, 0.5, [[0, f * 1.02], [1, f * 0.97]], 0.8], [1.45, 0.46, [[0, f], [1, f * 0.97]], 0.75], [2.25, 0.5, [[0, f], [1, f * 0.95]], 0.7]], 0.4, 9); }
/** common nighthawk at dusk: a nasal, buzzing "peent" overhead */
export function nighthawk(seed) { const r = new Rand(seed), a = new Svf(22050, 3300, 3), b = new Svf(22050, 5200, 4); return render(0.36, t => { const e = Math.sin(Math.PI * Math.min(1, t / 0.33)) ** 0.8 * (t < 0.33 ? 1 : 0), p = Math.max(0, Math.sin(TAU * (108 + 14 * t) * t)) ** 6, n = Math.sin(TAU * (3150 + 500 * Math.sin(Math.PI * t / 0.33)) * t) + 0.35 * r.bi(); a.tick(n * p); b.tick(n * p); return (a.bp + b.bp * 0.5) * e; }, { rate: 22050 }); }
/** killdeer passing by at night */
export function killdeer(seed) { const r = new Rand(seed), n = []; let t = 0; for (let i = 0; i < 3 + (r.next() * 3 | 0); i++) { n.push([t, 0.13, [[0, 2900], [0.5, 3700], [1, 3500]], 0.5], [t + 0.15, 0.2, [[0, 3300], [0.3, 4100], [1, 2900]], 0.8]); t += 0.5 + 0.06 * r.next(); } return sing(n, 0.3, seed); }

/** add a decaying tone pulse into a looping stereo buffer */
function pulse(ch, rate, t, f, len, a, pan, shape = 1) { const N = ch[0].length, n0 = Math.round(t * rate), n = Math.round(len * rate), w = TAU * f / rate, gl = a * Math.sqrt(0.5 - pan / 2), gr = a * Math.sqrt(0.5 + pan / 2); for (let i = 0; i < n; i++) { const e = Math.sin(Math.PI * i / n) ** shape, v = Math.sin(w * i) * e, k = (((n0 + i) % N) + N) % N; ch[0][k] += v * gl; ch[1][k] += v * gr; } }
const stereo = (sec, rate) => ({ rate, ch: [new Float32Array(Math.round(sec * rate)), new Float32Array(Math.round(sec * rate))] });
const settle = (b, peak) => { let p = 1e-9; for (const c of b.ch) for (const v of c) p = Math.max(p, Math.abs(v)); for (const c of b.ch) for (let i = 0; i < c.length; i++) c[i] *= peak / p; return b; };

/** field crickets (separate chirps) over a bed of tree crickets (an unbroken trill) */
export function crickets() {
  const sec = 13, rate = 16000, b = stereo(sec, rate), r = new Rand(61);
  for (let c = 0; c < 9; c++) { const near = r.next() ** 2, f = 4250 + 700 * r.next(), rateC = 1.4 + 1.3 * r.next(), count = Math.round(sec * rateC), pan = r.bi() * 0.9, a = 0.05 + 0.5 * near, off = r.next(); for (let k = 0; k < count; k++) { if (r.next() < 0.06) continue; const t = (k + off + r.bi() * 0.04) * sec / count, p = 3 + (r.next() * 1.4 | 0); for (let j = 0; j < p; j++) pulse(b.ch, rate, t + j * 0.031, f * (1 - 0.006 * j), 0.018, a * (0.6 + 0.2 * j), pan); } }
  for (let c = 0; c < 7; c++) { const f = 2750 + 500 * r.next(), pr = 44 + 9 * r.next(), count = Math.round(sec * pr), pan = r.bi(), a = 0.02 + 0.05 * r.next(), s = r.next() * 6; for (let k = 0; k < count; k++) pulse(b.ch, rate, k * sec / count, f, 0.6 / pr, a * (0.75 + 0.25 * Math.sin(TAU * (k / count * 2) + s)), pan); }
  return settle(b, 0.6);
}
/** boreal chorus frogs in a wet ditch: a thumb drawn along a comb */
export function frogs() {
  const sec = 17, rate = 11025, b = stereo(sec, rate), r = new Rand(83);
  for (let c = 0; c < 11; c++) { const every = 1.8 + 1.4 * r.next(), count = Math.round(sec / every), pan = r.bi() * 0.95, a = 0.08 + 0.6 * r.next() ** 3, f = 2500 + 500 * r.next(), off = r.next(); for (let k = 0; k < count; k++) { if (r.next() < 0.2) continue; let t = (k + off + r.bi() * 0.12) * sec / count; const n = 14 + (r.next() * 6 | 0); for (let j = 0; j < n; j++) { const x = j / n; pulse(b.ch, rate, t, f * (0.96 + 0.16 * x), 0.012, a * (0.25 + 0.75 * x), pan, 2); pulse(b.ch, rate, t, f * 1.31, 0.009, a * 0.35 * x, pan, 2); t += 0.052 - 0.014 * x; } } }
  return settle(b, 0.6);
}
/** summer afternoon: grasshoppers crackling and long dry insect buzzes that swell and stop */
export function dayInsects() {
  const sec = 15, rate = 24000, b = stereo(sec, rate), N = b.ch[0].length, r = new Rand(29);
  for (let c = 0; c < 12; c++) { const f = new Svf(rate, 5200 + 4200 * r.next(), 3 + 3 * r.next()), pan = r.bi(), len = 0.7 + 2.6 * r.next(), n0 = r.next() * N | 0, n = len * rate | 0, a = 0.05 + 0.35 * r.next() ** 2, pr = 26 + 60 * r.next(), gl = Math.sqrt(0.5 - pan / 2), gr = Math.sqrt(0.5 + pan / 2); for (let i = 0; i < n; i++) { const t = i / rate, e = Math.min(1, i / n * 3) * Math.min(1, (1 - i / n) * 9), p = Math.max(0, Math.sin(TAU * pr * t)) ** 2; f.tick(r.bi() * p); const v = f.bp * e * a, k = (n0 + i) % N; b.ch[0][k] += v * gl; b.ch[1][k] += v * gr; } }
  const bed = new Svf(rate, 7600, 4); for (let i = 0; i < N; i++) { const t = i / rate, k = TAU / sec; bed.tick(r.bi()); const v = bed.bp * 0.035 * (1 + 0.5 * Math.sin(t * k * 3)) * (0.7 + 0.3 * Math.sin(t * k * 540)); b.ch[0][i] += v * (1 + 0.4 * Math.sin(t * k * 2)); b.ch[1][i] += v * (1 - 0.4 * Math.sin(t * k * 2)); } // everything too far away to tell apart
  for (let c = 0; c < 26; c++) { const t0 = r.next() * sec, pan = r.bi(), a = 0.05 + 0.3 * r.next() ** 3, n = 5 + r.next() * 16 | 0; for (let j = 0; j < n; j++) pulse(b.ch, rate, t0 + j * (0.018 + 0.006 * r.next()), 6200 + 2600 * r.next(), 0.003, a, pan); }
  return settle(b, 0.55);
}
/** wind moving through knee-high grass: thousands of dry stems, in slow waves */
export function grassWind() {
  const rate = 24000, r = new Rand(47), f = [new Svf(rate, 3400, 0.5), new Svf(rate, 3000, 0.5)], g = [new Svf(rate, 900, 0.5), new Svf(rate, 1000, 0.5)], out = [0, 0]; let e = [0.5, 0.5], to = [0.5, 0.5], sp = [0, 0];
  const b = render(12, () => { for (let c = 0; c < 2; c++) { if (r.next() < 1.1 / rate) to[c] = 0.18 + 0.82 * r.next(); e[c] += (to[c] - e[c]) * 1.6 / rate; sp[c] += ((r.next() < 0.02 ? r.next() * 3 : 0) - sp[c]) * 0.02; const n = r.bi(); f[c].tick(n * (0.55 + sp[c] * 4)); g[c].tick(n); out[c] = (f[c].bp + g[c].bp * 0.4) * e[c]; } return out; }, { rate, stereo: true, fadeIn: 0, fadeOut: 0, peak: 0.5 });
  return loopable(b, 1);
}
