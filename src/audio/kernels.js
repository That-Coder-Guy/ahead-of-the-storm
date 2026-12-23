// Continuous sound sources as plain sample-by-sample DSP classes. No WebAudio in here, so the same code runs in an
// AudioWorklet (worklet.js, or a blob built by kernelSource()), in a ScriptProcessor fallback, or in Node for tests.
//
// Every kernel: static params = {name: default}, new Kernel(sampleRate), process(L, R, n, p) which overwrites L and R.
// Parameter changes are smoothed inside, so the game can simply write targets once per frame.
//
// `out` is where the listener is: 0 in the cab, 1 some metres behind the truck. What only the cab makes of a sound (panels, floor, leaks) fades with it. At 0
// every factor made of it is exactly 1 or 0, so the cab sounds, sample by sample, as if the parameter did not exist.

export class Rand { // xorshift32: fast noise that never repeats audibly
  constructor(seed) { this.s = (seed * 2654435761) | 1; }
  next() { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s; return (s >>> 0) / 4294967296; }
  bi() { return this.next() * 2 - 1; }
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732; }
  /** number of events this block when `mean` are expected */
  poisson(mean) { let k = 0, p = this.next(); const l = Math.exp(-Math.min(mean, 60)); while (p > l && k < 80) { p *= this.next(); k++; } return k; }
}

export class Svf { // state variable filter; read .lp .bp .hp after tick()
  constructor(sr, f = 1000, q = 0.707) { this.sr = sr; this.a = this.b = 0; this.lp = this.bp = this.hp = 0; this.set(f, q); }
  set(f, q) { const g = Math.tan(Math.PI * Math.min(f, this.sr * 0.45) / this.sr); this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2; }
  tick(x) {
    const v3 = x - this.b, v1 = this.a1 * this.a + this.a2 * v3, v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.lp = v2; this.bp = v1 * this.k; this.hp = x - this.bp - v2; return v2;
  }
}

export class Modes { // bank of decaying sine modes that are struck: [frequency, decay s, gain, pan −1..1]
  constructor(sr, list) {
    const n = this.n = list.length; for (const k of ['c', 'r', 's', 'y1', 'y2', 'x', 'gl', 'gr']) this[k] = new Float64Array(n);
    list.forEach(([f, d, g, pan = 0], i) => {
      const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, r = Math.exp(-1 / (d * sr));
      this.c[i] = 2 * r * Math.cos(w); this.r[i] = r * r; this.s[i] = Math.sin(w); this.gl[i] = g * Math.sqrt(0.5 - pan * 0.5); this.gr[i] = g * Math.sqrt(0.5 + pan * 0.5);
    });
    this.l = this.rt = 0;
  }
  hit(i, a) { this.x[i] += a; }
  tick() {
    const { n, c, r, s, y1, y2, x, gl, gr } = this; let l = 0, rt = 0;
    for (let i = 0; i < n; i++) { const y = c[i] * y1[i] - r[i] * y2[i] + x[i] * s[i] + 1e-20; x[i] = 0; y2[i] = y1[i]; y1[i] = y; l += y * gl[i]; rt += y * gr[i]; }
    this.l = l; this.rt = rt;
  }
}

export class Body { // resonances of the cab, driven continuously: [frequency, Q, gain, pan]; unity gain at each peak
  constructor(sr, list) { this.f = list.map(([f, q]) => new Svf(sr, f, q)); this.gl = list.map(([, , g, p = 0]) => g * Math.sqrt(0.5 - p * 0.5)); this.gr = list.map(([, , g, p = 0]) => g * Math.sqrt(0.5 + p * 0.5)); this.l = this.r = 0; }
  tick(a, b) { let l = 0, r = 0; const { f, gl, gr } = this; for (let i = 0; i < f.length; i++) { f[i].tick(i & 1 ? a : b); const y = f[i].bp; l += y * gl[i]; r += y * gr[i]; } this.l = l; this.r = r; }
}

export class Delay { // fractional delay line
  constructor(size) { this.m = (1 << Math.ceil(Math.log2(size + 4))) - 1; this.d = new Float32Array(this.m + 1); this.w = 0; }
  write(x) { this.d[this.w = (this.w + 1) & this.m] = x; }
  add(off, x) { this.d[(this.w + off) & this.m] += x; }
  /** used as an event queue: take what is due now and clear the slot */
  take() { this.w = (this.w + 1) & this.m; const x = this.d[this.w]; this.d[this.w] = 0; return x; }
  read(t) { const i = Math.floor(t), f = t - i, a = this.d[(this.w - i) & this.m], b = this.d[(this.w - i - 1) & this.m]; return a + (b - a) * f; }
}

export class Wander { // sum of slow random curves at several rates, rms 1 (ticked once per block)
  constructor(rand, blockRate, freqs) { this.r = rand; this.f = freqs.map(f => { const a = 1 - Math.exp(-2 * Math.PI * f / blockRate); return { a, y: 0, z: 0, g: Math.sqrt(2 / a) * 1.0 }; }); this.v = 0; }
  tick() { let v = 0; for (const o of this.f) { o.y += o.a * (this.r.gauss() * o.g - o.y); o.z += o.a * 3 * (o.y - o.z) * 0.33; v += o.z; } return this.v = v / Math.sqrt(this.f.length); }
}

export class Hits { // impacts scheduled inside one block, bucketed by sample; no allocation while running
  constructor(cap = 512) { this.cap = cap; this.head = new Int16Array(4096).fill(-1); this.next = new Int16Array(cap); this.bank = new Uint8Array(cap); this.mode = new Uint8Array(cap); this.amp = new Float32Array(cap); this.n = 0; }
  push(at, bank, mode, amp) { if (this.n >= this.cap) return; const i = this.n++; this.bank[i] = bank; this.mode[i] = mode; this.amp[i] = amp; this.next[i] = this.head[at]; this.head[at] = i; }
}

export const smoothParams = (state, target, sr, n, tau) => {
  const k = 1 - Math.exp(-n / sr / tau), out = state.out; for (const key in target) state[key] = state[key] === undefined ? target[key] : state[key] + (target[key] - state[key]) * k;
  if (out !== undefined && out !== target.out) { const o = out + (target.out - out) * (1 - Math.exp(-n / sr / 0.07)); state.out = Math.abs(o - target.out) < 1e-4 ? target.out : o; } // the ear moves at one pace for all kernels: rig.js uses the same 0.07 s
  return state;
};

// ------------------------------------------------------------------------------------------------ V6
// 4.3 litre pushrod V6, 90 degrees, split crank pins and a balance shaft, firing order 1-6-5-4-3-2: one cylinder every 120 degrees, left and right bank by turns.
// So there is no V8 burble but an even drone on three beats a turn (84 Hz at 65 mph), with a coarser one at half that, because the two manifolds reach the
// one exhaust pipe at different lengths and never match quite. Then: Y piece → long pipe → muffler → floor and firewall of the cab.
export class EngineKernel {
  /** load 0..1: how full the cylinders are; whine: gear-tooth speed as road speed, whineA: how loud; cold 0..1: the clutch of the cooling fan still grips;
      front 0..1: how far round the truck the listener outside stands, 0 behind the tail pipe, 1 ahead of the grille */
  static params = { rpm: 625, load: 0, throttle: 0, run: 1, whine: 0, whineA: 0, cold: 0, out: 0, front: 0 };
  constructor(sr) {
    this.sr = sr; this.rand = new Rand(17); this.p = {}; this.theta = 0; this.fired = -1; this.ticked = -1; this.rpm = 625;
    this.wander = new Wander(new Rand(5), sr / 128, [0.35, 1.7]);
    this.strength = [1.03, 0.98, 1.04, 0.95, 1.01, 0.99];                                   // in firing order; even numbers are the right bank
    this.runner = [0.0, 0.35, 0.22, 0.10, 0.41, 0.28].map(ms => Math.round(ms * 0.001 * sr)); // cast manifolds: short, nearly alike
    this.side = [0, 1].map(i => ({ inject: new Delay(sr * 0.004), rise: 0, body: 0, pipe: new Delay(sr * 0.01), len: sr * [0.0036, 0.0051][i], lp: 0 }));
    this.pipe = new Delay(sr * 0.03); this.pipeLp = 0;
    this.muffA = new Delay(sr * 0.01); this.muffB = new Delay(sr * 0.02); this.mufLp = new Svf(sr, 720, 0.75); this.dc = 0; this.tail = new Svf(sr, 260, 0.5); this.rasp = new Svf(sr, 1300, 0.5);
    this.cab = new Body(sr, [[43, 1.6, 0.75], [82, 1.4, 0.72, -0.1], [131, 1.6, 0.40, 0.2], [186, 2.2, 0.85, -0.25], [262, 2.2, 0.90, 0.3], [385, 2.0, 0.75, -0.3]]);
    this.floor = new Svf(sr, 420, 0.6); this.block = new Modes(sr, [[540, 0.0035, 0.5, -0.1], [790, 0.0028, 0.42, 0.15], [1180, 0.002, 0.3, -0.2]]);
    this.tick = new Modes(sr, [[1650, 0.0022, 0.6, -0.15], [2550, 0.0016, 0.5, 0.2], [3900, 0.0011, 0.3, -0.1]]);
    this.intake = new Svf(sr, 240, 1.6); this.intake2 = new Svf(sr, 520, 0.9); this.inEnv = 0; this.fan = new Svf(sr, 500, 0.6); this.fanR = new Svf(sr, 500, 0.6);
    this.whinePh = 0; this.bladePh = 0;
  }
  process(L, R, n, target) {
    const { sr, rand, side, cab, block, tick, pipe } = this, p = smoothParams(this.p, target, sr, n, 0.035);
    const w = this.wander.tick(), run = Math.max(0, Math.min(1, p.run)), load = Math.max(0, Math.min(1, p.load * 0.7 + p.throttle * 0.3)), rpm = Math.max(120, p.rpm + w * (5 + 5 * (1 - load)));
    const step = rpm * 6 / sr;                                            // crank degrees per sample
    const overrun = Math.max(0, Math.min(1, (rpm - 1100) / 1200)) * Math.max(0, 1 - load * 9); // off throttle above idle: weak, irregular pulses
    const rough = Math.max(0, Math.min(1, (rpm - 3200) / 1600)), amp = (0.40 + 1.05 * load + 0.14 * rpm / 3000) * (1 - 0.35 * overrun), vary = 0.05 + 0.32 * overrun * overrun + 0.10 * rough + 0.05 * (1 - load) * Math.max(0, 1 - rpm / 1100);
    const kRise = 1 - Math.exp(-1 / ((0.00060 - 0.0003 * load) * sr)), kBody = Math.exp(-1 / ((0.0008 + 8 / (rpm * 6)) * sr));
    const kPipe = 1 - Math.exp(-2 * Math.PI * (560 + 800 * load) / sr), refl = 0.52 - 0.1 * load, long = sr * (0.0125 - 0.0014 * load); // hot gas carries sound faster
    const near = (0.12 - 0.03 * load) * (1 - p.out); // at idle the cab is quiet enough to hear the pipe itself
    const drive = 0.9 + 1.4 * load + 0.5 * rough, inKick = p.throttle ** 0.6 * (0.2 + 0.8 * Math.min(1, rpm / 3200)), kIn = Math.exp(-1 / ((26 / (rpm * 6)) * sr));
    this.intake.set(150 + rpm * 0.030, 1.5); this.intake2.set(390 + rpm * 0.08, 0.8); const spin = Math.min(rpm * 1.1, 2500 + 1700 * p.cold); this.fan.set(320 + spin * 0.14, 0.6); this.fanR.set(320 + spin * 0.14, 0.6);
    const fanA = 0.026 * Math.pow(spin / 2500, 1.9) * (1 + 1.8 * p.cold), blade = 2 * Math.PI * spin / 60 * 5 / sr, tickA = 0.008 + 0.009 * rpm / 3000, wh = 2 * Math.PI * (p.whine * 118) / sr, whA = Math.min(1, p.whine / 1.5) * 0.02 * p.whineA;
    const cabA = 1 - p.out, bay = 1 - p.out * (0.75 - 0.65 * p.front), tailA = p.out * (1 - 0.55 * p.front), burble = tailA * 0.36, raspA = tailA * (0.07 + 0.11 * load); // outside: the open end of the pipe, and little of what the hood covers
    for (let i = 0; i < n; i++) {
      this.theta += step; if (this.theta >= 720) this.theta -= 720;
      const k = Math.min(5, Math.floor(this.theta / 120));
      if (k !== this.fired) { // combustion
        this.fired = k; const a = amp * this.strength[k] * Math.max(0.05, 1 + vary * rand.gauss()) * run; side[k & 1].inject.add(1 + this.runner[k], a);
        for (let m = 0; m < 3; m++) block.hit(m, a * (0.028 + 0.075 * load) * (0.6 + 0.8 * rand.next())); this.inEnv += run;
      }
      const v = Math.floor(this.theta / 60); if (v !== this.ticked) { this.ticked = v; const a = tickA * (v & 1 ? 1 : 0.6) * (0.5 + rand.next()) * (v === 5 ? 1.5 : 1) * run; for (let m = 0; m < 3; m++) tick.hit(m, a * (0.6 + 0.8 * rand.next())); }
      const white = rand.bi(); let y2 = 0;
      for (let b = 0; b < 2; b++) {
        const s = side[b]; const x = s.inject.take(); // the pulse sits in a tiny queue so the lengths of the manifold matter
        s.body = s.body * kBody + x; s.rise += (s.body - s.rise) * kRise;
        const pulse = s.rise * (1 + (0.36 + 0.3 * rough) * white);        // hot turbulent gas
        const back = s.pipe.read(s.len); s.lp += (back - s.lp) * kPipe; const y = pulse - s.lp * 0.32; s.pipe.write(y); y2 += y * (b ? 0.76 : 1.24);
      }
      const back = pipe.read(long); this.pipeLp += (back - this.pipeLp) * kPipe; let gas = y2 - this.pipeLp * refl; pipe.write(gas); // the one pipe under the floor
      gas = Math.tanh(gas * drive * 0.55) / drive * 1.8;
      const m1 = this.muffA.read(sr * 0.0024) * 0.42; this.muffA.write(gas - m1); const m2 = this.muffB.read(sr * 0.0061) * -0.38; this.muffB.write(gas + m1 * 0.8 + m2);
      const ex = this.mufLp.tick(gas + m1 + m2); this.dc += (ex - this.dc) * (2 * Math.PI * 24 / sr); const air = ex - this.dc; // tail pipe radiates changes, not DC
      this.floor.tick(air); cab.tick(air * 0.16, air * 0.16); block.tick(); tick.tick();
      this.inEnv *= kIn; const suck = inKick * (this.inEnv * (0.55 + 0.9 * white)); this.intake.tick(suck); this.intake2.tick(suck);
      this.bladePh += blade; const chop = 1 + 0.35 * Math.sin(this.bladePh), moan = this.intake.bp * 0.20 + this.intake2.bp * 0.12; const f1 = this.fan.tick(white) * fanA * chop * run, f2 = this.fanR.tick(rand.bi()) * fanA * chop * run;
      this.whinePh += wh; const wn = whA ? Math.sin(this.whinePh) * whA + Math.sin(this.whinePh * 2.01) * whA * 0.3 : 0;
      let pipeEnd = 0; if (tailA) { this.tail.tick(air); this.rasp.tick(gas * (1 + 0.8 * white)); pipeEnd = (this.tail.lp * 0.4 + this.tail.bp) * burble + this.rasp.bp * raspA; } // a small opening gives off the bass badly, the rush of the gas well
      const mid = this.floor.lp * near + this.floor.bp * near * 0.45 + moan * bay + wn * bay;
      L[i] = mid + cab.l * cabA + block.l * bay + tick.l * bay + f1 * bay + pipeEnd; R[i] = mid + cab.r * cabA + block.rt * bay + tick.rt * bay + f2 * bay + pipeEnd;
    }
    if (this.whinePh > 1e4) this.whinePh %= 2 * Math.PI * 100; if (this.bladePh > 1e4) this.bladePh %= 2 * Math.PI;
  }
}

// ------------------------------------------------------------------------------------------------ tyres on the road
export class RoadKernel {
  static params = { speed: 0, asphalt: 1, gravel: 0, grass: 0, wet: 0, slip: 0, strip: 0, bump: 0, out: 0 };
  constructor(sr) {
    this.sr = sr; this.p = {}; const r = this.rand = new Rand(91);
    this.low = [new Svf(sr, 90, 0.8), new Svf(sr, 90, 0.8)]; this.roar = [new Svf(sr, 700, 0.6), new Svf(sr, 700, 0.6)]; this.hiss = [new Svf(sr, 3600, 0.5), new Svf(sr, 3600, 0.5)];
    this.swish = [new Svf(sr, 2400, 0.7), new Svf(sr, 2100, 0.7)]; this.swishEnv = [0, 0]; this.swishTo = [0, 0];
    this.cab = new Body(sr, [[41, 3, 1.0], [68, 3.5, 0.9, -0.2], [104, 3, 0.7, 0.2], [151, 3, 0.5, -0.3]]);
    // loose stones: short dull knocks for the crunch, ringing sheet metal for the ones that fly into the wheel wells
    this.crunch = new Modes(sr, Array.from({ length: 22 }, (_, i) => [260 * Math.pow(1.142, i) * (0.95 + 0.1 * r.next()), 0.0035 - 0.0001 * i, 0.5, r.bi() * 0.8]));
    this.ping = new Modes(sr, Array.from({ length: 12 }, (_, i) => [820 * Math.pow(1.13, i) * (0.96 + 0.08 * r.next()), 0.016 + 0.02 * r.next(), 0.5, i & 1 ? 0.75 : -0.75]));
    this.thump = new Modes(sr, [[52, 0.05, 1, -0.5], [61, 0.045, 1, 0.5], [88, 0.03, 0.6, -0.4], [97, 0.03, 0.6, 0.4]]);
    this.drops = new Modes(sr, Array.from({ length: 14 }, (_, i) => [420 * Math.pow(1.17, i), 0.0022, 0.5, r.bi() * 0.9]));
    this.squeal = [{ ph: 0, f: 760, y: new Svf(sr, 900, 2) }, { ph: 0, f: 1010, y: new Svf(sr, 1300, 2) }]; this.scrub = new Svf(sr, 800, 1.1); this.treadPh = 0; this.treadN = 0; this.stripPh = 0;
    this.slow = new Wander(new Rand(7), sr / 128, [0.6, 3]); this.fmN = 0; this.stick = 0; this.hits = new Hits();
  }
  process(L, R, n, target) {
    const { sr, rand: r } = this, p = smoothParams(this.p, target, sr, n, 0.05), v = Math.abs(p.speed), x = v / 27, w = this.slow.tick(), dt = n / sr; // x = 1 at 60 mph
    if (v < 0.02 && Math.abs(target.speed) < 0.02) { this.idle = (this.idle || 0) + dt; if (this.idle > 0.6) { L.fill(0); R.fill(0); return; } } else this.idle = 0; // parked: nothing to compute
    const wetA = p.wet * p.asphalt, move = Math.min(1, v / 1.5), o = p.out, cabA = 1 - o, under = 1 - 0.8 * o, wells = 1 - 0.5 * o; // no floor to drum on, no wheel wells around the ear: what is left is the tread itself, around 1 kHz
    const lowA = Math.pow(x, 1.05) * (0.40 * p.asphalt + 1.15 * p.gravel + 1.9 * p.grass) * (1 + 0.12 * w) * (1 + Math.min(2.5, p.bump * 1.8)) * under;
    const roarA = Math.pow(x, 1.7) * (0.135 * p.asphalt * (1 - 0.25 * p.wet) + 0.12 * p.gravel + 0.05 * p.grass), hissA = Math.pow(x, 1.6) * (0.02 * p.asphalt * (1 - 0.6 * o) + 0.20 * wetA + 0.04 * p.gravel) * (1 + 0.1 * o);
    const patchA = roarA * (1 - 0.6 * o), humA = roarA * 1.7 * o; // in the open the noise of a tyre peaks near 1 kHz and falls off quickly above
    const swA = Math.pow(Math.min(1.5, x), 0.8) * 0.36 * p.grass;
    for (let c = 0; c < 2; c++) { this.low[c].set(70 + 55 * Math.min(1.4, x), 0.8); this.roar[c].set(430 + 330 * Math.min(1.4, x) + 280 * o, 0.55); this.hiss[c].set((1700 + 1100 * Math.min(1.2, x)) * (1 - 0.2 * o), 0.5); }
    // scattered impacts for this block
    const loose = p.gravel, crunchRate = loose * v * 62 * dt; let k = r.poisson(crunchRate); const cg = 0.24 * (0.45 + 0.55 * Math.min(1.3, x)), hits = this.hits; hits.n = 0;
    while (k-- > 0) { const e = r.next(); hits.push(r.next() * n | 0, 0, r.next() * 22 | 0, cg * (0.15 + 1.6 * e * e * e * e)); }
    k = r.poisson(loose * Math.max(0, v - 3) * 0.42 * dt); while (k-- > 0) { const e = r.next(); hits.push(r.next() * n | 0, 1, r.next() * 12 | 0, 0.09 + 0.5 * e * e * e); }
    k = r.poisson(p.grass * v * 0.55 * dt); while (k-- > 0) hits.push(r.next() * n | 0, 2, r.next() * 4 | 0, (0.15 + 0.55 * r.next()) * Math.min(1.3, 0.3 + x));
    k = r.poisson(wetA * v * v * 1.1 * dt); while (k-- > 0) { const e = r.next(); hits.push(r.next() * n | 0, 3, r.next() * 14 | 0, 0.10 * (0.2 + 1.5 * e * e * e) * Math.min(1.3, x)); }
    // tyre squeal is stick-slip: it needs dry pavement; on anything loose or wet sliding is just a rushing scrape
    const sq = Math.max(0, p.slip - 0.22) / 0.78 * p.asphalt * (1 - 0.85 * p.wet) * Math.min(1, v / 5), sc = Math.min(1, p.slip * 1.4) * Math.min(1, v / 5) * (0.35 + 0.3 * p.gravel + 0.2 * p.grass);
    this.scrub.set(560 + 340 * p.asphalt + 160 * w, 0.8); const tread = 2 * Math.PI * v / 0.036 / sr, trA = 0.0085 * Math.pow(x, 1.6) * p.asphalt * (1 - 0.7 * p.wet), st = 2 * Math.PI * v / 0.32 / sr, stA = p.strip * Math.min(1, x * 1.5) * 0.19;
    for (let i = 0; i < n; i++) {
      for (let h = hits.head[i]; h >= 0; h = hits.next[h]) { const bank = hits.bank[h], m = hits.mode[h], a = hits.amp[h], s = r.next() < 0.5 ? -a : a; if (bank === 0) { this.crunch.hit(m, s); this.crunch.hit((m + 5) % 22, s * 0.5); } else if (bank === 1) { this.ping.hit(m, s); this.ping.hit((m + 3) % 12, s * 0.6); this.crunch.hit(m + 6, s * 0.6); } else if (bank === 2) { this.thump.hit(m, s); this.crunch.hit(m, s * 0.12); } else { this.drops.hit(m, s); this.drops.hit((m + 4) % 14, s * 0.7); } }
      hits.head[i] = -1; const n0 = r.bi(), n1 = r.bi(); const lo0 = this.low[0].tick(n0) * lowA, lo1 = this.low[1].tick(n1) * lowA;
      this.cab.tick(lo0, lo1);
      this.crunch.tick(); this.ping.tick(); this.thump.tick(); this.drops.tick(); this.roar[0].tick(n0); this.roar[1].tick(n1); this.hiss[0].tick(n0); this.hiss[1].tick(n1);
      // grass blades whip the axle and floor in clumps
      for (let c = 0; c < 2; c++) { if (r.next() < 26 / sr * (0.4 + x)) this.swishTo[c] = Math.pow(r.next(), 2) * 1.6 + 0.12; this.swishEnv[c] += (this.swishTo[c] - this.swishEnv[c]) * 90 / sr; }
      this.swish[0].tick(n0); this.swish[1].tick(n1);
      this.treadN += (n0 - this.treadN) * 0.004; this.treadPh += tread * (1 + this.treadN * 0.9); const tr = Math.sin(this.treadPh) * trA * (1 + 0.5 * w);
      let buzz = 0; if (stA > 1e-4) { this.stripPh += st; const s = Math.sin(this.stripPh); buzz = stA * (Math.max(0, s) * 1.5 - 0.48 + 0.45 * Math.sin(this.stripPh * 2 + 1) + 0.3 * Math.sin(this.stripPh * 3 + 2) + 0.24 * Math.sin(this.stripPh * 5) + 0.5 * n0 * Math.max(0, s)); }
      let sl = 0, sr_ = 0;
      if (sq > 1e-4 || this.stick > 1e-4) {
        this.stick += (sq - this.stick) * 30 / sr; this.fmN += (n1 - this.fmN) * 0.012;
        for (let c = 0; c < 2; c++) { const o = this.squeal[c]; o.ph += 2 * Math.PI * (o.f + 130 * p.slip + 60 * w) * (1 + this.fmN * 0.55) / sr; if (o.ph > 6.2831853) o.ph -= 6.2831853; const q = o.ph / 3.14159265 - 1; const s = o.y.tick(q + 0.5 * n0) && o.y.bp; if (c) sr_ += s; else sl += s; }
      }
      this.scrub.tick(n1); const scr = this.scrub.bp * sc * 0.30, sqA = this.stick * 0.085; const mid = tr + buzz + scr;
      L[i] = mid + lo0 * 0.55 + this.cab.l * cabA + this.roar[0].bp * patchA + this.hiss[1].bp * hissA + this.swish[0].bp * swA * this.swishEnv[0] + (this.crunch.l + this.ping.l * wells + this.thump.l * under + this.drops.l * wells) * move + (sl + sr_ * 0.5) * sqA + this.roar[0].lp * humA;
      R[i] = mid + lo1 * 0.55 + this.cab.r * cabA + this.roar[1].bp * patchA + this.hiss[0].bp * hissA + this.swish[1].bp * swA * this.swishEnv[1] + (this.crunch.rt + this.ping.rt * wells + this.thump.rt * under + this.drops.rt * wells) * move + (sr_ + sl * 0.5) * sqA + this.roar[1].lp * humA;
    }
    if (this.treadPh > 1e5) this.treadPh %= 2 * Math.PI; if (this.stripPh > 1e5) this.stripPh %= 2 * Math.PI;
  }
}

// ------------------------------------------------------------------------------------------------ wind around the cab
// air = airspeed over the cab (m/s), side = crosswind share −1..1, gust = 0..1 turbulence, swell = the gust phase the
// truck is being pushed by (so you hear the shove), gap = leaks that whistle, dust = blown grit on the paint
export class WindKernel {
  static params = { air: 0, side: 0, gust: 0, swell: 0, gap: 0, dust: 0, out: 0 };
  constructor(sr) {
    this.sr = sr; this.p = {}; this.r = [new Rand(311), new Rand(719)]; const pair = (f, q) => [new Svf(sr, f, q), new Svf(sr, f, q)];
    this.pink = [new Float64Array(3), new Float64Array(3)]; this.body = pair(300, 0.5); this.buffet = pair(38, 0.9); this.edge = pair(1500, 0.7); this.grit = pair(5200, 0.7);
    this.g = [new Wander(new Rand(3), sr / 128, [0.13, 0.5, 1.6]), new Wander(new Rand(4), sr / 128, [0.3, 2.2, 6])]; this.flut = [new Wander(new Rand(8), sr / 128, [7, 14]), new Wander(new Rand(9), sr / 128, [7, 14])];
    // narrow leaks: each tone wanders on its own and only speaks when the flow over it is right
    this.leak = [[430, 0.55, -0.7, 28], [655, 0.42, 0.5, 40], [1240, 0.26, 0.8, 50]].map(([f, a, pan, q], i) => ({ f, a, pan, q, y: new Svf(sr, f, q), w: new Wander(new Rand(20 + i), sr / 128, [0.21, 0.9]), g: new Wander(new Rand(40 + i), sr / 128, [0.17, 0.6]), e: 0 }));
    this.grain = [0, 0];
  }
  process(L, R, n, target) {
    const { sr } = this, p = smoothParams(this.p, target, sr, n, 0.08); const slow = this.g[0].tick(), fast = this.g[1].tick();
    const turb = 0.05 + 0.45 * p.gust + 0.12 * Math.abs(p.side); const air = Math.max(0, p.air * (1 + 0.60 * p.gust * p.swell + turb * 0.55 * slow) + turb * 1.6 * fast), x = air < 27 ? air / 27 : 1 + (air / 27 - 1) * 0.22; // ears saturate: 120 mph must not bury everything else
    const o = p.out, wide = 1 + 0.8 * o; // open air rushes: higher and softer than the roar of a cab, nothing drums, nothing whistles
    const loud = (0.115 * Math.pow(x, 2.1) + 0.012 * Math.min(1, x * 3)) * (1 - 0.35 * o), buff = (0.10 + 0.75 * p.gust + 0.4 * Math.abs(p.side)) * 0.27 * Math.pow(x, 1.7) * (1 - 0.7 * o), edge = 0.050 * Math.pow(x, 2.9), pan = Math.max(-0.35, Math.min(0.35, p.side * 0.4));
    for (let c = 0; c < 2; c++) { this.body[c].set((170 + 620 * Math.min(1.8, x)) * wide, 0.55); this.buffet[c].set(24 + 16 * Math.min(1.8, x), 0.8); this.edge[c].set(900 + 1300 * Math.min(1.7, x), 0.8); this.flut[c].tick(); }
    const beat = 0.5 + 0.7 * p.gust, fl = [Math.max(0.2, 1 + turb * beat * this.flut[0].v), Math.max(0.2, 1 + turb * beat * this.flut[1].v)]; // the body panels drum when a gust hits
    for (const k of this.leak) { const w = k.w.tick(); k.y.set(k.f * (0.45 + 0.6 * Math.min(1.7, x) + 0.07 * w + 0.10 * turb * slow), k.q); const on = Math.max(0, Math.min(1, (air - 15) / 14)) * Math.max(0, Math.min(1, k.g.tick() * 0.9 + 0.15)); k.e = on * k.a * p.gap * (1 - o); }
    const gritRate = p.dust * (0.2 + x) * 2600 / sr, gritA = 0.085 * (1 - 0.6 * o);
    for (let i = 0; i < n; i++) {
      let o0 = 0, o1 = 0, wh = 0;
      for (let c = 0; c < 2; c++) {
        const r = this.r[c], w = r.bi(), b = this.pink[c]; b[0] = 0.99765 * b[0] + w * 0.0990460; b[1] = 0.96300 * b[1] + w * 0.2965164; b[2] = 0.57000 * b[2] + w * 1.0526913; const pk = (b[0] + b[1] + b[2] + w * 0.1848) * 0.3;
        this.body[c].tick(pk); this.buffet[c].tick(w); this.edge[c].tick(w); if (r.next() < gritRate) this.grain[c] = r.bi() * (0.2 + r.next()); else this.grain[c] *= 0.6; this.grit[c].tick(this.grain[c]); if (!c) wh = w;
        const y = this.body[c].lp * loud * 2.6 * fl[c] + this.buffet[c].lp * buff * 2.2 - this.edge[c].bp * edge * fl[c] + this.grit[c].bp * gritA; if (c) o1 = y; else o0 = y;
      }
      let l = o0 * (1 - pan) + o1 * 0.25, rr = o1 * (1 + pan) + o0 * 0.25;
      for (const k of this.leak) if (k.e > 1e-5) { k.y.tick(wh); const s = k.y.bp * k.e * 8.0; l += s * (1 - k.pan) * 0.5; rr += s * (1 + k.pan) * 0.5; }
      L[i] = l; R[i] = rr;
    }
  }
}

// ------------------------------------------------------------------------------------------------ rain and hail on the truck
// Each drop is an individual strike on a random spot, which excites a few of that panel's modes. A handful per second are
// separate ticks; a couple of thousand per second fuse into the roar by themselves.
export class RainKernel {
  static params = { rain: 0, hail: 0, speed: 0, out: 0 };
  constructor(sr) {
    this.sr = sr; this.p = {}; const r = this.rand = new Rand(1213);
    const bank = (count, f0, f1, d0, d1, g0, g1, spread) => new Modes(sr, Array.from({ length: count }, (_, i) => { const t = (i + r.next() * 0.8) / count, f = f0 * Math.pow(f1 / f0, t); return [f, d0 * Math.pow(d1 / d0, t), g0 * Math.pow(g1 / g0, t), r.bi() * spread]; }));
    this.roof = bank(28, 150, 3400, 0.022, 0.0028, 0.34, 0.46, 0.85);  // headliner-damped steel just above your head
    this.hood = bank(12, 210, 1500, 0.034, 0.008, 0.40, 0.16, 0.5);    // farther away, behind glass
    this.glass = bank(16, 1150, 5200, 0.0040, 0.0012, 0.55, 0.40, 0.8); // windshield: thick and dead, just ticks
    this.steel = bank(26, 230, 6200, 0.050, 0.010, 0.42, 0.36, 0.9);   // hail makes the panels ring
    this.body = [new Svf(sr, 900, 0.5), new Svf(sr, 900, 0.5)]; this.top = [new Svf(sr, 2600, 0.5), new Svf(sr, 2600, 0.5)]; this.slow = new Wander(new Rand(77), sr / 128, [0.4, 1.5]); this.ear = 0; this.banks = [this.roof, this.hood, this.glass, this.steel]; this.hits = new Hits();
  }
  size() { const e = this.rand.next(); return 0.10 + 0.35 * e + 1.35 * Math.pow(e, 9); } // most drops are small, a few are fat
  process(L, R, n, target) {
    const { sr, rand: r, roof, hood, glass, steel } = this, p = smoothParams(this.p, target, sr, n, 0.25), dt = n / sr, rain = Math.max(0, p.rain) * (1 + 0.10 * this.slow.tick()), hits = this.hits; hits.n = 0;
    if (target.rain <= 0 && target.hail <= 0 && p.rain < 0.002 && p.hail < 0.004) { this.idle = (this.idle || 0) + dt; if (this.idle > 0.6) { L.fill(0); R.fill(0); return; } } else this.idle = 0;
    const run = 1 + Math.min(27, Math.max(0, p.speed)) / 9;                              // driving into it: more drops on the glass, harder
    if (rain > 0.002) {
      const dens = rain * 14 + 1250 * Math.pow(rain, 1.7), g = 0.052 * (0.75 + 0.35 * rain);
      let k = r.poisson(dens * dt); while (k-- > 0) { const s = this.size() * g; hits.push(r.next() * n | 0, 0, r.next() * 26 | 0, s); }
      k = r.poisson(dens * 0.5 * dt); while (k-- > 0) hits.push(r.next() * n | 0, 1, r.next() * 12 | 0, this.size() * g * 0.8);
      k = r.poisson(dens * 0.55 * run * dt); while (k-- > 0) hits.push(r.next() * n | 0, 2, r.next() * 16 | 0, this.size() * g * 1.1 * (0.7 + 0.3 * run));
    }
    if (p.hail > 0.004) { let k = r.poisson((3 + 34 * p.hail) * dt); while (k-- > 0) { const e = r.next(), a = (0.045 + 0.10 * e + 0.42 * Math.pow(e, 7)) * Math.min(1, 0.5 + p.hail); hits.push(r.next() * n | 0, r.next() < 0.33 ? 4 : 5, r.next() * 16 | 0, a); } }
    // outside it falls on road and grass all round: thousands of small splashes that fuse into a bright rush. The truck is one more drum, some metres off
    const o = p.out, shell = 1 - 0.8 * o, ring = 1 - 0.6 * o, ticks = 1 - 0.45 * o; if (o !== this.ear) { this.ear = o; for (let c = 0; c < 2; c++) { this.body[c].set(900 + 500 * o, 0.5); this.top[c].set(2600 + 1000 * o, 0.5); } }
    const ra = 0.105 * Math.pow(rain, 1.45) * (1 + 0.3 * o), ta = 0.050 * Math.pow(rain, 1.5) * (0.8 + 0.2 * run) * (1 + 0.35 * o);
    for (let i = 0; i < n; i++) {
      for (let h = hits.head[i]; h >= 0; h = hits.next[h]) {
        const id = hits.bank[h], ice = id > 3, bank = this.banks[ice ? id - 2 : id], m = hits.mode[h], a = hits.amp[h], s = r.next() < 0.5 ? -a : a, N = bank.n; bank.hit(m, s); bank.hit((m + 1 + (r.next() * 5 | 0)) % N, s * (0.3 + 0.6 * r.next())); bank.hit((m * 3 + 2) % N, s * 0.4 * r.bi());
        if (ice) { for (let q = 0; q < 6; q++) bank.hit(r.next() * N | 0, s * r.bi() * 0.9); roof.hit(r.next() * 8 | 0, s * 0.8); if (bank === glass) { glass.hit(m, s * 2.2); steel.hit(3, s * 0.3); } }
      }
      hits.head[i] = -1; roof.tick(); hood.tick(); glass.tick(); steel.tick(); const a = r.bi(), b = r.bi(); this.body[0].tick(a); this.body[1].tick(b); this.top[0].tick(a); this.top[1].tick(b);
      L[i] = roof.l * shell + hood.l * shell + glass.l * ticks + steel.l * ring + this.body[0].bp * ra + this.top[0].bp * ta; R[i] = roof.rt * shell + hood.rt * shell + glass.rt * ticks + steel.rt * ring + this.body[1].bp * ra + this.top[1].bp * ta;
    }
  }
}

export const KERNELS = { engine: EngineKernel, road: RoadKernel, wind: WindKernel, rain: RainKernel };

/** Adapter registered in the AudioWorklet scope. */
export function registerKernels(kernels, Base, register, rate) {
  for (const name in kernels) {
    const K = kernels[name], names = Object.keys(K.params);
    register('plains-' + name, class extends Base {
      static get parameterDescriptors() { return names.map(n => ({ name: n, defaultValue: K.params[n], automationRate: 'k-rate' })); }
      constructor() { super(); this.kernel = new K(rate); this.v = {}; this.live = true; this.port.onmessage = () => { this.live = false; }; }
      process(_, [out], params) { for (const n of names) this.v[n] = params[n][0]; this.kernel.process(out[0], out[1] || out[0], out[0].length, this.v); return this.live; }
    });
  }
}

/** The same code as one classic script, for a blob: URL when the worklet file itself cannot be loaded. */
export function kernelSource() {
  const cls = { Rand, Svf, Modes, Body, Delay, Wander, Hits, EngineKernel, RoadKernel, WindKernel, RainKernel };
  return Object.entries(cls).map(([n, c]) => `const ${n} = ${c};`).join('\n') + `\nconst smoothParams = ${smoothParams};\n(${registerKernels})({ engine: EngineKernel, road: RoadKernel, wind: WindKernel, rain: RainKernel }, AudioWorkletProcessor, registerProcessor, sampleRate);`;
}
