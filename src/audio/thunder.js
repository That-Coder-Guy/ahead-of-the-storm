// Thunder computed from the shape of the lightning channel.
//
// A discharge heats a crooked line several kilometres long all at once. Every few metres of it sends out a short N-shaped
// pressure wave, and we hear them in the order of their distance: a channel seen side-on arrives as one crack, a channel
// running away from us as a long roll, and every kink that happens to lie at a constant distance as a clap inside the
// roll. So: build the channel, sum the N-waves at their true arrival times, let the air eat the high frequencies by the
// distance each has travelled, and add echoes. Nothing is scripted; near strikes tear and slam, far ones mutter.
import { Rand } from './kernels.js';

export const SOUND_SPEED = 343;
export const THUNDER_RANGE = 25000;   // metres; beyond this thunder is refracted over your head

/** Points along the channel in metres, listener at the origin. Yields segments through `emit(x, y, z, length, weight)`. */
function channel(rand, type, D, bearing, y0, emit) {
  const dir = [Math.sin(bearing), -Math.cos(bearing)], base = [dir[0] * D, dir[1] * D];
  const walk = (x, y, z, dx, dy, dz, len, step, weight, wild, forks) => {
    let bx = 0, by = 0, bz = 0, cx = 0, cy = 0, cz = 0; // two scales of crookedness
    for (let s = 0; s < len; s += step) {
      if (rand.next() < step / 260) { bx = rand.gauss() * wild; by = rand.gauss() * wild * 0.6; bz = rand.gauss() * wild; }
      if (rand.next() < step / 45) { cx = rand.gauss() * wild * 0.8; cy = rand.gauss() * wild * 0.6; cz = rand.gauss() * wild * 0.8; }
      let ux = dx + bx + cx, uy = dy + by + cy, uz = dz + bz + cz; const l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
      const nx = x + ux * step, ny = Math.max(2, y + uy * step), nz = z + uz * step, mx = (x + nx) / 2, my = (y + ny) / 2, mz = (z + nz) / 2, r = Math.hypot(mx, my, mz) || 1;
      const along = Math.abs((ux * mx + uy * my + uz * mz) / r);        // sound leaves the channel mostly sideways
      emit(mx, my, mz, r, step * weight * (1 - 0.8 * along * along)); x = nx; y = ny; z = nz;
      if (forks && rand.next() < step / 420) walk(x, y, z, dx * 0.5 + rand.gauss() * 0.7, dy * 0.7, dz * 0.5 + rand.gauss() * 0.7, 120 + rand.next() * 500, step, weight * 0.35, wild, 0);
    }
    return [x, y, z];
  };
  const fine = D < 900 ? 7 : D < 3000 ? 9 : 16;
  let top = [base[0], y0, base[1]];
  if (type === 'CG') top = walk(base[0], 0, base[1], 0, 1, 0, y0 * 1.12, fine, 1, 0.38, 1);
  // the part nobody sees: kilometres of channel inside the cloud, feeding the ground stroke
  const arms = type === 'CG' ? 2 : 3;
  for (let k = 0; k < arms; k++) { const a = rand.next() * 6.283; walk(top[0], top[1], top[2], Math.cos(a), 0.10 * rand.gauss(), Math.sin(a), 1200 + rand.next() * (type === 'CG' ? 2600 : 4200), 18, type === 'CG' ? 0.5 : 0.6, 0.42, 1); }
}

/**
 * Generator: `const g = thunder(ev); while (!(r = g.next()).done);` → r.value = {rate, ch:[L,R], delay, level}.
 * Yields every ~800 inner iterations so the caller can spread the work over frames.
 * ev = {distance, type, strokes:[{t,amp}], energy, y0, seed, bearing}   bearing: radians, 0 ahead, + right
 */
export function* thunder(ev) {
  const D = Math.max(40, ev.distance), rand = new Rand((ev.seed * 7919 | 0) + 13), rate = D < 1800 ? 32000 : D < 6000 ? 16000 : 8000;
  const flat = ev.type === 'CG' ? Math.sqrt(Math.max(0, D * D - 9e4)) : Math.sqrt(Math.max(0, D * D - ev.y0 * ev.y0));
  const seg = []; channel(rand, ev.type, Math.max(ev.type === 'CG' ? 35 : 0, flat), ev.bearing || 0, ev.y0, (x, y, z, r, w) => seg.push(r, x / r, w));
  yield; let near = 1e9, far = 0; for (let i = 0; i < seg.length; i += 3) { near = Math.min(near, seg[i]); far = Math.max(far, seg[i]); }
  const strokes = ev.strokes, tail = 3.2 + 2.2 * Math.min(1, D / 8000), last = strokes[strokes.length - 1].t, N = Math.ceil(Math.min(34, (far - near) / SOUND_SPEED + last + tail) * rate);
  // An N-wave is a jump, a steady fall and another jump, so it can be added as four numbers and integrated once at the end.
  const jump = [new Float64Array(N + 2), new Float64Array(N + 2)], ramp = [new Float64Array(N + 2), new Float64Array(N + 2)]; yield;
  const add = (t, T, a, pan) => { const n0 = Math.round(t * rate), m = Math.max(2, Math.round(T * rate)), n1 = n0 + m; if (n0 < 0 || n1 >= N) return; for (let c = 0; c < 2; c++) { const g = a * (c ? 1 + pan : 1 - pan); jump[c][n0] += g; jump[c][n1] += g; ramp[c][n0 + 1] -= 2 * g / m; ramp[c][n1 + 1] += 2 * g / m; } };
  let work = 0;
  for (const st of strokes) for (let i = 0; i < seg.length; i += 3) {
    const r = seg[i], w = seg[i + 2] * st.amp * (0.6 + 0.8 * rand.next()), sharp = rand.next() < 0.45 * (1 - r / 2200) ? 0.22 : 1, T = sharp * (0.0010 + 0.0062 * Math.sqrt(r / 5000)) * (0.6 + 0.9 * rand.next()) * (0.7 + 0.5 * ev.energy), t = st.t + (r - near) / SOUND_SPEED;
    const a = w / r * (sharp < 1 ? 1.5 : 1); add(t + rand.next() * 0.0015, T, a, seg[i + 1] * 0.45);
    // echoes from cloud base, hills of air and wet ground: later, duller, from anywhere
    for (let e = 0; e < 3; e++) add(t + 0.05 - Math.log(1 - rand.next() * 0.985) * (0.45 + 0.35 * e), T * (1.8 + e), a * (0.32 - 0.07 * e), rand.bi() * 0.6);
    if ((work += 4) > 800) { work = 0; yield; }
  }
  // integrate, then absorb: a gentle three-pole low-pass whose corner falls as the sound comes from farther away
  const ch = []; let peak = 0; const fcAt = r => Math.min(rate * 0.42, 95 + 1500 * Math.pow(1000 / r, 0.82) * (r < 1000 ? 1.5 - r / 2000 : 1));
  for (let c = 0; c < 2; c++) {
    const out = new Float32Array(N), J = jump[c], P = ramp[c]; let v = 0, sl = 0, a = 0, b = 0, d = 0, h = 0, hh = 0, k = 0; const kh = 1 - Math.exp(-2 * Math.PI * 14 / rate);
    for (let i = 0; i < N; i++) {
      if ((i & 255) === 0) k = 1 - Math.exp(-2 * Math.PI * fcAt(near + i / rate * SOUND_SPEED) / rate);
      sl += P[i]; v = (v + J[i] + sl) * 0.99998; a += k * (v - a); b += k * (a - b); d += k * 1.6 * (b - d) * 0.625; h += kh * (d - h); const y = d - h; hh += kh * (y - hh); const o = y - hh; out[i] = o; if (o > peak) peak = o; else if (-o > peak) peak = -o;
      if ((i & 8191) === 8191) yield;
    }
    ch.push(out); yield;
  }
  // Bring the loudest moment to a sensible level but keep the geometry: broadside channels stay louder than end-on ones.
  const level = Math.pow(ev.energy, 0.5) * Math.min(1.25, Math.pow(900 / D, 0.6)) * (1 - Math.min(1, Math.max(0, (D - 15000) / (THUNDER_RANGE - 15000)))), g = 1 / (peak + 1e-9), n0 = Math.round(0.004 * rate), nf = Math.round(1.2 * rate);
  // Ears and cabs compress: after the crack the boom must still be there. Slow gain riding, plus a hard edge on near strikes.
  const push = 1 + 1.6 * Math.max(0, 1 - D / 1500), ride = 0.30 + 0.03 * Math.max(0, 1 - D / 2500), rise = 1 - Math.exp(-1 / (0.004 * rate)), fall = 1 - Math.exp(-1 / (0.5 * rate)), [A, B] = ch; let env = 1;
  for (let i = 0; i < N; i++) {
    let a = A[i] * g, b = B[i] * g; const m = Math.max(Math.abs(a), Math.abs(b)); env += (m - env) * (m > env ? rise : fall); let k = Math.pow(Math.max(env, 0.004), -ride) * 0.8;
    if (i < n0) k *= i / n0; if (i > N - nf) k *= (N - i) / nf; a = Math.tanh(a * k * push) / push * (1 + 0.45 * (push - 1)); b = Math.tanh(b * k * push) / push * (1 + 0.45 * (push - 1)); A[i] = a; B[i] = b; if ((i & 4095) === 4095) yield;
  }
  return { rate, ch, delay: near / SOUND_SPEED, level };
}

/** The whole thing at once (tests, offline rendering). */
export function thunderNow(ev) { const g = thunder(ev); let r; while (!(r = g.next()).done); return r.value; }
