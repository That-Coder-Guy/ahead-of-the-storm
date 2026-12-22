// The weather director: where the storm is, what it is doing at the truck, and when lightning strikes.
import { U, sampleNoise } from './uniforms.js';
import { PRECIP_NOISE_SCALE } from './storm-consts.js';

const K = +PRECIP_NOISE_SCALE;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export const STORM_SPEED = 19;        // m/s toward +Z (east)
// A passed storm rains itself out behind the truck; its successor then grows beyond the western horizon.
const DECAY = [29000, 36000], REFORM_AHEAD = 72000, GROW = 240; // s where it fades, where the next one starts, seconds it takes to build
const REFORM_SHIFT = 108500;          // the swap moves the clouds by whole tiles of their main noise, so the fair-weather sky hardly changes

export function createStorm(ctx) {
  const st = {
    frontZ: 0,            // world z of the gust front (double)
    strength: 1, grown: 1, // grown: 0..1 while a new storm builds; strength also falls as an old one dies
    noiseX: 0,
    age: 0,               // seconds of storm evolution
    // values at the truck, refreshed every step
    s: -1e5,              // metres behind the gust front, negative = still ahead of us
    rain: 0, wet: 0, hail: 0, wind: [0, 0], gust: 0, dust: 0,
    flashes: [],          // active lightning events
    nextStrike: 3,
    tornado: { on: false, x: 0, z: 0, strength: 0 }, // world coords
    /** Put the gust front `metres` ahead (west) of the truck. */
    place(metres, fresh = false) {
      st.frontZ = ctx.car.z - metres; st.grown = 1; if (fresh) st.noiseX = ctx.test ? 5000 : Math.random() * 16384; // a new storm; otherwise the same one, moved
      st.flashes.length = 0; st.nextStrike = ctx.test ? 1e9 : 1.5; ctx.state.skyJump++;
      st.sample();
    },
    get distance() { return ctx.car.z - st.frontZ; },
    rainAt, wetAt, windAt,
    sample() {
      const { x, z } = ctx.car;
      st.s = st.frontZ - z; st.strength = st.grown * (1 - ss(DECAY[0], DECAY[1], st.s));
      st.rain = rainAt(x, z); st.wet = wetAt(z); windAt(z, st.wind);
      st.hail = ss(0.86, 1, st.rain) * ss(2200, 3000, st.s) * (1 - ss(3800, 4600, st.s)) * st.strength;
      const eager = ss(-11000, -3500, st.s) * (1 - ss(-2200, -900, st.s)); // the air grows restless, then holds its breath
      st.gust = mix(0.15 + 0.35 * eager, 1, ss(-400, -50, st.s)) * mix(1, 0.3, ss(6000, 16000, st.s));
      st.dust = ss(-900, -250, st.s) * (1 - ss(500, 1300, st.s)) * st.strength;
    },
    step, strike,
  };

  // Mirrored in glsl.js: stormRain, stormWet, stormWind.
  function rainAt(x, z) {
    const s = st.frontZ - z; if (s < -1900 || s > 20500) return 0;
    const X = x + st.noiseX;
    const n = sampleNoise(X * K, s * K, 0), n2 = sampleNoise((X + 3100) * K * 2.7, s * 0.6 * K * 2.7, 1);
    const e = s + (n - 0.5) * 2600;
    const drops = 0.045 * ss(-1800, -1200, s) * (1 - ss(-700, -350, s));                              // a few fat ones, early
    const core = ss(500, 1900, e) * (1 - ss(5000, 7200, e)) * mix(0.55, 1, ss(0.35, 0.62, n2));
    const band = ss(0.44, 0.58, sampleNoise((X + 700) * K * 0.75, s * K * 1.5, 1));                       // then showers with gaps between them
    const strat = ss(7600, 9000, e) * (1 - ss(14500, 18500, e)) * mix(0.05, 0.46, band);
    return st.strength * Math.max(drops, core, strat);
  }
  function wetAt(z) { const s = st.frontZ - z; return Math.min(1, st.strength * 1.6) * ss(500, 2100, s) * (1 - ss(24000, 34000, s)); }
  /** [x, z] m/s; pass an array of your own to be filled if you ask often */
  function windAt(z, out = [0, 0]) {
    const s = st.frontZ - z, k = (1 + 0.7 * ss(-12000, -4000, s)) * (1 - 0.75 * ss(-2500, -400, s)) * st.strength, g = ss(-320, -60, s);
    const o = mix(1, 0.42, ss(300, 5500, s)) * mix(1, 0.35, ss(9000, 20000, s)) * st.strength;
    out[0] = mix(1.6 * k, 3 * o, g); out[1] = mix(-5 * k, 24 * o, g); return out;
  }

  let id = 0, lastSoft = -1e9;
  /** a spot `metres` ahead of the truck, within the windshield */
  const ahead = (metres, o = {}) => { const a = (Math.random() - 0.35) * 0.75 - ctx.car.yaw; return { ...o, x: ctx.car.x + Math.sin(a) * metres, z: ctx.car.z - Math.cos(a) * metres }; };
  /**
   * Lightning. Event emitted on ctx.bus as 'lightning':
   * { id, type:'CG'|'IC', x, z (world), y0 (cloud height m), strokes:[{t,amp}], t (age s), energy 0..1, distance (m, 3D from truck), seed }
   */
  function strike(opts = {}) {
    const r = Math.random;
    const type = opts.type || (r() < 0.42 ? 'CG' : 'IC');
    // inside the storm most ground strikes land where the driver is looking, close enough to matter
    if (type === 'CG' && opts.x === undefined && opts.z === undefined && opts.s === undefined && st.s > 300 && st.s < 15000 && r() < 0.6) opts = ahead(1300 + r() * 2700, opts);
    const s = opts.s ?? (type === 'CG' ? 400 + Math.pow(r(), 1.4) * 8500 : -1500 + r() * 12000);
    const x = opts.x ?? ctx.car.x + (r() * 2 - 1) * (7000 + Math.max(0, st.distance) * 0.55);
    const z = opts.z ?? st.frontZ - s;
    const y0 = type === 'CG' ? 1100 + r() * 300 : 2200 + r() * 4200;
    const strokes = [{ t: 0, amp: 1 }]; let t = 0;
    const n = type === 'CG' ? 1 + (r() * 4 | 0) : 2 + (r() * 5 | 0);
    for (let i = 0; i < n; i++) { t += 0.045 + r() * 0.13; strokes.push({ t, amp: 0.35 + r() * 0.65 }); }
    const energy = opts.energy ?? 0.35 + r() * 0.65;
    const distance = Math.hypot(x - ctx.car.x, type === 'CG' ? 300 : y0, z - ctx.car.z);
    const ev = { id: id++, type, x, z, y0, strokes, t: 0, energy, distance, seed: r() * 1000 };
    // with flashes reduced only one at a time, and never sooner than two seconds after the last
    if (st.flashes.length < (ctx.settings.reduceFlashes ? (ctx.time - lastSoft > 3.4 ? 1 : 0) : 4)) { st.flashes.push(ev); lastSoft = ctx.time; }
    ctx.bus.emit('lightning', ev);
    return ev;
  }
  /** instantaneous brightness of an event */
  st.flashLevel = ev => {
    let v = 0;
    for (const k of ev.strokes) { const a = ev.t - k.t; if (a >= 0) v += k.amp * (Math.exp(-a / 0.045) + 0.12 * Math.exp(-a / 0.22)); }
    return Math.min(1.3, v) * ev.energy * (ev.type === 'IC' ? 0.55 : 1);
  };

  /** One soft swell of light per event instead of its strokes. */
  const softLevel = ev => 0.05 * ev.energy * ss(0, 0.35, ev.t) * (1 - ss(0.5, 1.3, ev.t)) * (1 - 0.6 * U.uNight.value);

  let cues = [];
  /** A drive begins: strikes that make sure the first minutes have something to look at. */
  ctx.bus.on('start', () => { cues = []; if (st.s < -5500 && st.s > -30000) cues.push({ t: 9, m: 5200 }); if (st.s < -3600) cues.push({ s: -3500, m: 3600 }); });

  function step(dt) {
    st.age += dt;
    st.frontZ += STORM_SPEED * dt;
    // The old storm is gone and nothing of it is left in the sky: the next one takes its place, still invisible, and builds.
    if (st.s > DECAY[1] || st.distance > 80000) {
      if (st.s > 0) { st.frontZ -= REFORM_SHIFT; ctx.bus.emit('newstorm', {}); } else st.frontZ = ctx.car.z - REFORM_AHEAD; // or the truck fled east until the storm was lost from sight
      st.noiseX += REFORM_SHIFT; st.grown = 0; st.flashes.length = 0;
    }
    st.grown = Math.min(1, st.grown + dt / GROW);
    st.sample();
    for (const c of cues) { if (c.t !== undefined ? (c.t -= dt) <= 0 : st.s > c.s) { c.done = true; strike({ ...ahead(c.m), type: 'CG', energy: 1 }); } }
    if (cues.length && cues.some(c => c.done)) cues = cues.filter(c => !c.done);
    // lightning schedule: active storms ~ 10–16 flashes a minute within range
    st.nextStrike -= dt;
    if (st.nextStrike <= 0 && st.s < 16000 && st.strength > 0.6) {
      strike();
      const near = 1 - ss(0, 40000, Math.abs(st.distance));
      st.nextStrike = (Math.random() < 0.25 ? 0.4 : 1.5) + Math.random() * mix(9, 4.5, near);
    }
    for (let i = st.flashes.length - 1; i >= 0; i--) { const e = st.flashes[i]; e.t += dt; if (e.t > Math.max(e.strokes[e.strokes.length - 1].t + 0.9, ctx.settings.reduceFlashes ? 1.35 : 0)) st.flashes.splice(i, 1); }
    // optional tornado: right (north) of the road near the leading edge, drifting with the storm, inside the windshield until it is nearly abreast
    const T = st.tornado; const want = ctx.settings.tornado ? ss(-26000, -14000, st.s) * (1 - ss(5000, 8000, st.s)) : 0;
    T.on = want > 0.01; T.strength = want; T.x = 1500 + Math.sin(st.age * 0.004) * 250; T.z = st.frontZ + 250 + Math.sin(st.age * 0.0061) * 250;
  }

  st.writeUniforms = () => {
    const o = ctx.origin;
    U.uStorm.value.set(st.frontZ - o.z, st.noiseX, st.strength, st.age);
    U.uWind.value.set(st.wind[0], st.wind[1], st.gust, (U.uWind.value.w + Math.hypot(st.wind[0], st.wind[1]) * ctx.dt) % 65536);
    const soft = ctx.settings.reduceFlashes, level = U.uFlashI.value.set(0, 0, 0, 0);
    for (let i = 0; i < st.flashes.length; i++) { const e = st.flashes[i]; U.uFlashPos.value[i].set(e.x - o.x, e.type === 'CG' ? e.y0 * 0.7 : e.y0, e.z - o.z); level.setComponent(i, soft ? softLevel(e) : st.flashLevel(e)); }
  };
  return st;
}
