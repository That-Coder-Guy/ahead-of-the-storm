// One-shot and looped sounds of the truck itself, computed once at load. Pure functions: each returns {rate, ch:[Float32Array, …]}.
import { Rand, Svf, Modes } from './kernels.js';

const RATE = 32000;
/** fill a buffer sample by sample: f(t, i) → value, or [left, right] when stereo */
export function render(seconds, f, { rate = RATE, stereo = false, peak = 0.8, fadeIn = 0.001, fadeOut = 0.02 } = {}) {
  const n = Math.round(seconds * rate), ch = stereo ? [new Float32Array(n), new Float32Array(n)] : [new Float32Array(n)]; let top = 1e-9;
  for (let i = 0; i < n; i++) { const v = f(i / rate, i); if (stereo) { ch[0][i] = v[0]; ch[1][i] = v[1]; top = Math.max(top, Math.abs(v[0]), Math.abs(v[1])); } else { ch[0][i] = v; top = Math.max(top, Math.abs(v)); } }
  const a = Math.round(fadeIn * rate), b = Math.round(fadeOut * rate);
  for (const c of ch) for (let i = 0; i < n; i++) c[i] *= (peak ? peak / top : 1) * Math.min(1, a ? i / a : 1, b ? (n - 1 - i) / b : 1);
  return { rate, ch };
}
const decay = (t, tau) => (t < 0 ? 0 : Math.exp(-t / tau));
const bell = (t, a, b) => { const x = (t - a) / (b - a); return x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) ** 2; };
const modes = (r, n, f0, f1, d0, d1, spread = 0.6) => new Modes(RATE, Array.from({ length: n }, (_, i) => { const t = (i + r.next()) / n; return [f0 * (f1 / f0) ** t, d0 * (d1 / d0) ** t, 1 - 0.6 * t, r.bi() * spread]; }));

/** tyre dropping over a tar seam: slap of the tread and one bounce of the axle */
export function seam(seed) {
  const r = new Rand(seed), lp = new Svf(RATE, 210 + 90 * r.next(), 0.9), f = 58 + 16 * r.next(); let ph = 0;
  return render(0.22, t => { ph += 2 * Math.PI * f * (1 + 0.5 * decay(t, 0.02)) / RATE; return Math.sin(ph) * decay(t, 0.045) * 0.8 + lp.tick(r.bi()) * decay(t, 0.024) * 4.2 + r.bi() * decay(t, 0.004) * 0.07; });
}
/** suspension bottoming: axle, bump stop, then whatever is loose in the cab and the bed */
export function thud(seed) {
  const r = new Rand(seed), lp = new Svf(RATE, 230, 0.8), rattle = modes(r, 12, 700, 4200, 0.012, 0.005), bed = modes(r, 8, 170, 900, 0.07, 0.03), f = 42 + 8 * r.next(); let ph = 0;
  const knocks = Array.from({ length: 9 }, () => 0.02 + 0.33 * r.next() ** 1.6);
  return render(0.7, (t, i) => {
    ph += 2 * Math.PI * f * (1 + 0.6 * decay(t, 0.03)) / RATE; if (i === 4) for (let k = 0; k < 8; k++) bed.hit(k, 0.7 * r.bi());
    for (const k of knocks) if (i === Math.round(k * RATE)) { const a = 0.22 * decay(k, 0.16); for (let m = 0; m < 4; m++) rattle.hit(r.next() * 12 | 0, a * r.bi()); bed.hit(r.next() * 8 | 0, a * 0.5); }
    rattle.tick(); bed.tick(); const lo = Math.sin(ph) * decay(t, 0.075) * 1.1 + lp.tick(r.bi()) * decay(t, 0.045) * 4; return [lo + bed.l + rattle.l, lo + bed.rt + rattle.rt];
  }, { stereo: true });
}
/** sheet metal and bumper into a post */
export function crash(seed) {
  const r = new Rand(seed), lp = new Svf(RATE, 320, 0.7), hp = new Svf(RATE, 2600, 0.7), steel = modes(r, 26, 140, 5200, 0.11, 0.012, 0.8), glass = modes(r, 10, 2600, 9000, 0.03, 0.012, 0.9); let crumple = 0;
  return render(1.3, (t, i) => {
    if (i === 8) for (let k = 0; k < 26; k++) steel.hit(k, r.bi() * 0.9);
    if (t < 0.22 && r.next() < 170 / RATE) { crumple = 1; for (let k = 0; k < 4; k++) steel.hit(r.next() * 26 | 0, r.bi() * 0.7 * decay(t, 0.09)); }
    if (t > 0.05 && t < 0.8 && r.next() < 60 * decay(t, 0.2) / RATE) for (let k = 0; k < 3; k++) glass.hit(r.next() * 10 | 0, r.bi() * 0.09);
    crumple *= 0.998; steel.tick(); glass.tick(); hp.tick(r.bi()); const lo = lp.tick(r.bi()) * decay(t, 0.07) * 5 + hp.bp * crumple * decay(t, 0.12) * 0.5; return [Math.tanh(lo + steel.l * 0.8) + glass.l, Math.tanh(lo + steel.rt * 0.8) + glass.rt];
  }, { stereo: true, peak: 0.95 });
}
/** fence wire, brush or a reflector stake going under the bumper */
export function brush(seed) {
  const r = new Rand(seed), a = new Svf(RATE, 2300, 0.7), b = new Svf(RATE, 700, 0.9), wire = modes(r, 9, 410, 5200, 0.13, 0.03, 0.9), snap = modes(r, 6, 300, 1700, 0.012, 0.006); let env = 0;
  return render(0.8, (t, i) => {
    if (i === 20) { for (let k = 0; k < 6; k++) snap.hit(k, r.bi()); for (let k = 0; k < 9; k++) wire.hit(k, r.bi() * 0.16); } if (t < 0.4 && r.next() < 60 / RATE) env = 0.4 + r.next(); env *= 0.9988; const n = r.bi(); a.tick(n); b.tick(n); snap.tick(); wire.tick();
    const s = (a.bp * 0.5 + b.bp * 0.7) * env * decay(t, 0.22); return [s + snap.l + wire.l, s * 0.8 + snap.rt + wire.rt];
  }, { stereo: true });
}
/** flasher relay under the dash: armature on, armature off */
export function relay(on) {
  const r = new Rand(on ? 5 : 9), m = new Modes(RATE, on ? [[1850, 0.0045, 1], [3120, 0.003, 0.7], [5400, 0.0016, 0.4], [420, 0.008, 0.5]] : [[1480, 0.005, 0.9], [2650, 0.003, 0.6], [4700, 0.0015, 0.3], [350, 0.009, 0.5]]);
  return render(0.07, (t, i) => { if (i === 3) for (let k = 0; k < 4; k++) m.hit(k, 0.8); if (i === 90) for (let k = 0; k < 4; k++) m.hit(k, 0.22); m.tick(); return m.l + r.bi() * decay(t, 0.0012) * 0.12; });
}
/** column shifter dropping into its detent, then the driveline taking up the slack */
export function shifter(seed = 3) {
  const r = new Rand(seed), lever = new Modes(RATE, [[610, 0.012, 1], [980, 0.009, 0.8], [1720, 0.005, 0.6], [2900, 0.003, 0.35]]), lp = new Svf(RATE, 180, 1), f = 66; let ph = 0;
  return render(0.5, (t, i) => { if (i === 10 || i === Math.round(0.055 * RATE) || i === Math.round(0.11 * RATE)) for (let k = 0; k < 4; k++) lever.hit(k, (i === 10 ? 0.4 : 0.7) * (0.6 + 0.5 * r.next())); lever.tick(); const u = t - 0.19; ph += 2 * Math.PI * f / RATE; return lever.l + (u > 0 ? (Math.sin(ph) * 0.9 + lp.tick(r.bi()) * 2.5) * decay(u, 0.045) * Math.min(1, u * 500) : 0); });
}
/** wiper stroke over wet glass: a soft wash of water with a faint rubber edge */
export function wipeWet(seed) {
  const r = new Rand(seed), a = new Svf(RATE, 1500, 0.6), b = new Svf(RATE, 4200, 0.8), lo = new Svf(RATE, 240, 0.9);
  return render(0.62, t => { const e = bell(t, -0.05, 0.62) ** 0.7, n = r.bi(); a.set(900 + 1500 * bell(t, 0, 0.62), 0.6); a.tick(n); b.tick(n); lo.tick(n); return (a.bp * 0.8 + b.bp * 0.35 + lo.bp * 0.35) * e * (0.75 + 0.25 * Math.sin(t * 95)); });
}
/** wiper stroke over nearly dry glass: the rubber sticks and slips, so it groans and squeaks */
export function wipeDry(seed) {
  const r = new Rand(seed), n = new Svf(RATE, 1900, 1.2), q = new Svf(RATE, 1150, 3), q2 = new Svf(RATE, 2500, 5); let ph = 0, jitter = 0; const f0 = 330 + 140 * r.next(), up = r.next() < 0.5 ? 1 : -1, at = 0.12 + 0.2 * r.next();
  return render(0.66, t => {
    const x = t / 0.66, speed = Math.sin(Math.PI * Math.min(1, x)); jitter += (r.bi() - jitter) * 0.01; const f = f0 * (0.6 + 0.65 * speed + 0.25 * up * (x - 0.5)) * (1 + jitter * 1.6); ph += f / RATE; if (ph > 1) ph -= 1;
    const saw = ph < 0.86 ? ph / 0.86 * 2 - 1 : 1 - (ph - 0.86) / 0.14 * 2, squeak = bell(t, at, at + 0.2) + 0.7 * bell(t, 0.42, 0.6), chatter = 0.5 + 0.5 * Math.sign(Math.sin(t * 2 * Math.PI * 31)); q.tick(saw); q2.tick(saw); n.tick(r.bi());
    return ((q.bp * 0.5 + q2.bp * 0.8) * squeak + n.bp * speed * (0.12 + 0.18 * chatter) + saw * 0.05 * chatter * speed) * Math.min(1, t * 60);
  });
}
/** blade flopping over at the end of the sweep */
export function wipeFlop(seed) {
  const r = new Rand(seed), m = new Modes(RATE, [[165, 0.02, 1], [310, 0.014, 0.8], [820, 0.006, 0.4], [1500, 0.004, 0.25]]), lp = new Svf(RATE, 500, 0.8);
  return render(0.14, (t, i) => { if (i === 5) for (let k = 0; k < 4; k++) m.hit(k, 0.7 + 0.3 * r.next()); m.tick(); return m.l + lp.tick(r.bi()) * decay(t, 0.012) * 0.9; });
}
/** worm-gear wiper motor behind the firewall, seamless one second loop */
export function wiperMotor() {
  const r = new Rand(31), lp = new Svf(RATE, 700, 0.7); const base = render(1, t => { const w = 2 * Math.PI * t; return Math.sin(w * 118) * 0.5 + Math.sin(w * 236 + 1) * 0.35 + Math.sin(w * 354 + 2) * 0.22 + Math.sin(w * 944) * 0.10 * (1 + 0.5 * Math.sin(w * 8)) + Math.sin(w * 1180 + 1) * 0.05; }, { fadeIn: 0, fadeOut: 0, peak: 0.5 });
  for (let i = 0; i < RATE; i++) base.ch[0][i] += lp.tick(r.bi()) * 0.03; return loopable(base, 0.05);
}
/** electric horn, seamless loop: the work truck has only one, a buzzing diaphragm behind the grille on a single note */
export function horn() {
  const f = 405, H = 22, out = render(0.4, t => { let v = 0; for (let h = 1; h <= H; h++) { const w = f * h; v += Math.sin(2 * Math.PI * w * t + h * h * 0.7) * Math.exp(-(((w - 2300) / 1500) ** 2)) * 0.9 + (h < 4 ? Math.sin(2 * Math.PI * w * t) * 0.28 / h : 0); } return v; }, { fadeIn: 0, fadeOut: 0, peak: 0.7 }); return out;
}
/** anti-lock brakes at work: the pump hums, the valves hammer eight times a second against the pedal; seamless half-second loop */
export function antilock() {
  const r = new Rand(61), knock = new Modes(RATE, [[74, 0.022, 1], [180, 0.012, 0.6], [410, 0.006, 0.35]]), lp = new Svf(RATE, 900, 0.7);
  let n = 0;
  return loopable(render(0.55, t => { if (t * 8 >= n) { n++; for (let k = 0; k < 3; k++) knock.hit(k, 0.8 + 0.3 * r.next()); } knock.tick(); const w = 2 * Math.PI * t; return knock.l + (Math.sin(w * 120) + 0.5 * Math.sin(w * 240 + 1)) * 0.10 + lp.tick(r.bi()) * 0.12; }, { fadeIn: 0, fadeOut: 0, peak: 0.6 }), 0.05);
}
/** something large going by: air first pushed, then torn; centre of the pass at 0.5 of the length */
export function whoosh(seed) {
  const r = new Rand(seed), a = new Svf(RATE, 500, 0.6), b = new Svf(RATE, 90, 0.8), c = new Svf(RATE, 2000, 0.6);
  return render(1.6, t => { const x = (t - 0.8) / 0.16, near = 1 / (1 + x * x), dop = 1 - 0.28 * Math.tanh(x * 0.9), n = r.bi(); a.set(650 * dop, 0.7); c.set(2300 * dop, 0.7); a.tick(n); b.tick(n); c.tick(n); return a.bp * near ** 0.8 + b.lp * near ** 1.5 * 3 + c.bp * near ** 1.6 * 0.6; }, { fadeIn: 0.15, fadeOut: 0.2 });
}
/** the gust front reaching the truck: a soft wall of air, the body rocks, trim creaks, grit sweeps over the paint */
export function gustHit() {
  const r = new Rand(404), lp = [new Svf(RATE, 55, 0.8), new Svf(RATE, 55, 0.8)], mid = [new Svf(RATE, 300, 0.6), new Svf(RATE, 300, 0.6)], grit = [new Svf(RATE, 5200, 0.8), new Svf(RATE, 4600, 0.8)], creak = modes(r, 14, 380, 2600, 0.02, 0.006, 0.8), out = [0, 0];
  return render(4.5, t => {
    const e = Math.min(1, t / 0.55) ** 2 * (0.55 * decay(t - 0.55, 0.35) + 0.45 * decay(Math.max(0, t - 0.55), 1.3)) || Math.min(1, t / 0.55) ** 2, shove = 1 + 0.5 * Math.sin(2 * Math.PI * 1.7 * t) * decay(t, 1.4);
    if (t > 0.35 && t < 2.6 && r.next() < 22 * decay(t - 0.35, 0.8) / RATE) for (let k = 0; k < 3; k++) creak.hit(r.next() * 14 | 0, r.bi() * 0.10); creak.tick();
    for (let c = 0; c < 2; c++) { const n = r.bi(); lp[c].tick(n); mid[c].set(180 + 700 * e, 0.6); mid[c].tick(n); grit[c].tick(r.next() < 0.05 ? r.bi() : 0); out[c] = lp[c].lp * e * 5 * shove + mid[c].bp * e * 0.8 + grit[c].bp * e * 0.5 + (c ? creak.rt : creak.l); } return out;
  }, { stereo: true, fadeOut: 0.8 });
}
/** starter motor turning the engine over until it catches */
export function starter() {
  const r = new Rand(77), m = new Svf(RATE, 900, 1.2), lp = new Svf(RATE, 260, 0.8), click = modes(r, 5, 500, 2600, 0.01, 0.004); let ph = 0, c = 0;
  return render(0.95, (t, i) => { if (i === 10 || i === Math.round(0.87 * RATE)) for (let k = 0; k < 5; k++) click.hit(k, r.bi() * 0.5); click.tick(); const on = Math.min(1, Math.max(0, (t - 0.05) * 14)) * Math.min(1, Math.max(0, (0.87 - t) * 22)); c = 0.5 + 0.5 * Math.sin(2 * Math.PI * 10 * t); /* six cylinders at 200 rpm */ ph += 2 * Math.PI * (330 + 26 * c) * (0.9 + 0.1 * on) / RATE; const s = Math.sin(ph) + 0.6 * Math.sin(ph * 2 + 1) + 0.45 * Math.sin(ph * 3) + 0.3 * Math.sin(ph * 5); m.tick(s + r.bi() * 0.9); lp.tick(r.bi()); return click.l + on * (m.bp * 0.35 * (1.15 - 0.5 * c) + lp.lp * (1 - c) * 1.4); });
}

/** cross-fade the end into the start so the buffer loops without a click (shortens it by `seconds`) */
export function loopable(b, seconds = 0.2) {
  const k = Math.round(seconds * b.rate), n = b.ch[0].length - k; return { rate: b.rate, ch: b.ch.map(c => { const o = c.slice(0, n); for (let i = 0; i < k; i++) { const x = i / k; o[i] = c[i] * Math.sqrt(x) + c[n + i] * Math.sqrt(1 - x); } return o; }) };
}
