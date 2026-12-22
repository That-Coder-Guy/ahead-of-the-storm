// The AM radio: a slow tune for one picked guitar and a pedal steel, written for this game, and played through a five-inch
// speaker with 5 kHz of bandwidth. The static is added live in rig.js, because it belongs to the lightning outside.
import { Rand, Svf } from './kernels.js';

const RATE = 11025, BPM = 58, BEAT = 60 / BPM;
const hz = m => 440 * 2 ** ((m - 69) / 12);
// 16 bars of 3/4, key of G. Per bar: bass note, then the chord picked in eighths (MIDI numbers).
const G = [43, [55, 59, 62, 67, 62]], C = [48, [55, 60, 64, 67, 64]], D = [50, [57, 62, 66, 69, 66]], Em = [40, [55, 59, 64, 67, 64]], Am = [45, [57, 60, 64, 69, 64]], Gb = [47, [55, 62, 67, 71, 67]];
const BARS = [G, G, C, G, Em, C, D, D, G, Gb, C, Am, G, D, G, G];
// pedal steel line: [beat, length in beats, note, note it bends up from, harmony]
const STEEL = [[3, 2.6, 71, 69, 67], [6, 2.7, 72, 71, 67], [9, 2.4, 71, 71, 67], [11.5, 3, 67, 66, 62], [15, 2.7, 67, 64, 64], [18, 4.6, 69, 67, 66], [24, 2.4, 74, 72, 71], [26.6, 3, 71, 71, 67], [30, 2.6, 72, 71, 67], [33, 2.6, 69, 67, 64], [36, 2.6, 71, 69, 67], [39, 2.6, 69, 69, 66], [42, 5, 67, 66, 59]];

/** Generator (it takes a moment): yields often, returns {rate, ch:[mono]} – a seamless loop of about 50 seconds. */
export function* tune() {
  const len = BARS.length * 3 * BEAT, N = Math.round(len * RATE), out = new Float32Array(N), r = new Rand(202);
  const pluck = (t, m, a) => { // Karplus-Strong string with a soft thumb
    const f = hz(m), P = RATE / f - 1.38 /* filter and buffer delay */, L = Math.floor(P - 0.2), frac = P - L, buf = new Float32Array(L + 1); let lp = 0; for (let i = 0; i <= L; i++) { lp += (r.bi() - lp) * 0.45; buf[i] = lp; } const pick = Math.max(2, Math.round(L * 0.17)); for (let i = L; i >= pick; i--) buf[i] -= buf[i - pick] * 0.7;
    let w = 0, prev = 0; const n0 = Math.round(((t % len) + len) % len * RATE), n = Math.round(RATE * Math.min(3.4, 1.4 + 160 / f)), damp = 0.9965 - 0.0009 * (f / 200); let ap = 0, ax = 0;
    for (let i = 0; i < n; i++) { const x = buf[w], y = (x * 0.62 + prev * 0.38) * damp; prev = x; const c = (1 - frac) / (1 + frac), z = c * y + ax - c * ap; ax = y; ap = z; buf[w] = z; w = (w + 1) % (L + 1); out[(n0 + i) % N] += x * a * Math.min(1, (n - i) / 900); }
  };
  for (let b = 0; b < BARS.length; b++) {
    const [bass, ch] = BARS[b], t = b * 3 * BEAT; pluck(t, bass, 1.15); for (let i = 0; i < ch.length; i++) { pluck(t + (i + 1) * BEAT / 2 + r.bi() * 0.012, ch[i], 0.55 + 0.2 * r.next() + (i === 1 ? 0.12 : 0)); yield; } if (b % 4 === 3) pluck(t + 2.5 * BEAT, bass + 2, 0.6); yield;
  }
  for (const [b, l, m, from, har] of STEEL) { // volume-pedal swells, slow bar vibrato, notes slid into
    const n0 = Math.round(b * BEAT * RATE), n = Math.round(l * BEAT * RATE * 1.12); let p1 = 0, p2 = 0; for (let i = 0; i < n; i++) {
      const t = i / RATE, x = i / n, s = Math.min(1, t / 0.22), sl = s * s * (3 - 2 * s), vib = 1 + 0.0045 * Math.sin(2 * Math.PI * 4.6 * t) * Math.min(1, t / 0.9), f = hz(from + (m - from) * sl) * vib, g = hz(har) * vib; p1 += 2 * Math.PI * f / RATE; p2 += 2 * Math.PI * g / RATE;
      const e = Math.min(1, t / 0.45) ** 1.5 * Math.min(1, (1 - x) / 0.3) * Math.exp(-t * 0.25), bright = 0.45 * Math.exp(-t * 0.8); const v = Math.sin(p1) + (0.35 + bright) * Math.sin(2 * p1) + bright * 0.6 * Math.sin(3 * p1 + 0.5) + bright * 0.3 * Math.sin(4 * p1); const h = Math.sin(p2) + 0.35 * Math.sin(2 * p2 + 1); out[(n0 + i) % N] += (v * 0.25 + h * 0.14) * e; if ((i & 4095) === 4095) yield; }
    yield;
  }
  // plate-like room of a small-town studio, then the transmitter's heavy hand on the compressor
  const combs = [557, 631, 709, 797].map(d => ({ d, b: new Float32Array(d), i: 0, l: 0 })), wet = new Float32Array(N); for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) { let y = 0; for (const c of combs) { const v = c.b[c.i]; c.l += (v - c.l) * 0.5; c.b[c.i] = out[i] + c.l * 0.78; c.i = (c.i + 1) % c.d; y += v; } wet[i] = y * 0.09; if ((i & 4095) === 0) yield; }
  let env = 0.3, peak = 0; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) { const x = out[i] + wet[i], a = Math.abs(x); env += (a - env) * (a > env ? 0.01 : 0.00012); if (pass) { out[i] = x / (0.12 + env); peak = Math.max(peak, Math.abs(out[i])); } if ((i & 4095) === 0) yield; }
  for (let i = 0; i < N; i++) out[i] *= 0.8 / peak; return { rate: RATE, ch: [out] };
}

/** The whole tune at once. */
export function tuneNow() { const g = tune(); let r; while (!(r = g.next()).done); return r.value; }

/** static between stations: hiss, and the fine crackle of every storm in the hemisphere; seamless loop */
export function hiss() {
  const n = RATE * 7, o = new Float32Array(n), r = new Rand(303), f = new Svf(RATE, 1900, 0.5); let c = 0; for (let i = 0; i < n; i++) { if (r.next() < 7 / RATE) c = r.bi() * (0.3 + 2.2 * r.next() ** 4); c *= 0.93; f.tick(r.bi() * 0.35 + c * (0.5 + r.bi())); o[i] = f.bp * 0.5; } return { rate: RATE, ch: [o] };
}
/** one lightning stroke as a receiver hears it: a tearing burst, no two alike */
export function sferic(seed) {
  const r = new Rand(seed), n = Math.round(RATE * (0.10 + 0.14 * r.next())), o = new Float32Array(n), f = new Svf(RATE, 1500, 0.5); let e = 1; for (let i = 0; i < n; i++) { if (r.next() < 90 / RATE) e = Math.max(e, 0.4 + r.next() * 0.8); e *= 0.9975; f.tick(Math.tanh(r.bi() * 3) * e); const x = i / n; o[i] = f.bp * (1 - x) * Math.min(1, i / 4); } return { rate: RATE, ch: [o] };
}
