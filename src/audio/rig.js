// The sound rig: a WebAudio graph for one BaseAudioContext (live or offline) and the mapping from game state to sound.
//
//   kernels: engine, road, rain, wind ─► bus gains ─┐
//   one-shots (foley.js) ─► cab ────────────────────┤
//   thunder, birds, insects, horn ─► outside ─ glass ┼─► scene ─► limiter ─► soft clip ─► volume ─► out
//   radio ─► AM speaker ────────────────────────────┘
//
// While ctx.view.outside is on the listener rides along at the camera behind the truck (listen() below): the kernels get `out` = 1, the glass opens, what
// sounds in the cab sinks to a murmur, and one-shots that also sound outdoors reach the ear by a second way, `open`, which is shut in the cab.
import { KERNELS, kernelSource, Rand } from './kernels.js';
import { thunder, THUNDER_RANGE, SOUND_SPEED } from './thunder.js';
import { tune } from './radio.js';
import { roadX, crossDist, hash } from '../core/world.js';
import { TRUCK } from '../core/vehicle.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const db = x => 10 ** (x / 20);

// The mix, in dB. Reference: 60 mph on dry asphalt ≈ −27 dBFS RMS in total; a downpour is 9 dB above that, and a near
// strike still has somewhere to go.
const MIX = { engine: -4, road: 0, wind: -9.5, rain: 0.5, thunder: -2.5, nature: -8, foley: -9, radio: -20 };
const STORM = { rain: 5, wind: 8.5, mask: 2.5 }; // dB the rain and the wind grow by at full force, and how far the running gear sinks under them
const GLIDE = 0.07;               // s, time constant of the step out of the cab: 95 % of the way after 0.2 s
const VOICES = 8, PENDING = 14;   // thunder: how many may sound at once, how many may be in preparation
const BLINK = 1.45;               // turn-signal flashes per second, in phase with the lamp in src/car/cockpit-gauges.js
const SEAM_CELL = 11;             // metres; about half of these cells hold a tar seam

async function loadKernels(ac) { // → true when the worklet processors are registered
  if (!ac.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
  const viaBlob = async () => {
    const url = URL.createObjectURL(new Blob([kernelSource()], { type: 'text/javascript' }));
    try { await ac.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  };
  const viaFile = () => ac.audioWorklet.addModule(new URL('./worklet.js', import.meta.url).href);
  const ways = /^https?:/.test(import.meta.url) ? [viaFile, viaBlob] : [viaBlob]; // a page policy may forbid either one
  for (const way of ways) { try { await way(); return true; } catch { /* next */ } }
  return false;
}

export class Rig {
  /** ac: any BaseAudioContext; lib: result of bakeLibrary(); studio: see studio.js, without one everything is computed here */
  constructor(ac, lib, studio = () => Promise.resolve(null)) {
    this.ac = ac; this.lib = lib; this.studio = studio; this.ready = false; this.rand = new Rand(4242); this.last = new Map();
    this.thunders = []; this.playing = []; this.horns = []; this.radioOn = false; this.blink = false; this.out = 0; this.at = { x: 0, z: 0, yaw: 0 };
  }

  async init({ worklet = true } = {}) {
    const ac = this.ac;
    const G = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
    const F = (type, f, q = 0.7, gain = 0) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = gain; return b; };
    this.mode = worklet && await loadKernels(ac) ? 'worklet' : 'script';

    // ---- master chain. DynamicsCompressor adds make-up gain by itself, which `trim` takes out again.
    const scene = this.scene = G(0), low = F('highpass', 24, 0.6), limit = ac.createDynamicsCompressor(), trim = G(db(-4.3)), pre = G(1 / 1.5), clip = ac.createWaveShaper(); this.volume = G(0);
    limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.002; limit.release.value = 0.22;
    const curve = new Float32Array(4097); // straight up to 0.7, then bends and never reaches 1
    for (let i = 0; i < 4097; i++) { const x = (i / 2048 - 1) * 1.5, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); }
    clip.curve = curve; scene.connect(low).connect(limit).connect(trim).connect(pre).connect(clip).connect(this.volume).connect(ac.destination);

    // ---- buses
    const B = this.bus = {}; for (const k in MIX) B[k] = G(db(MIX[k]));
    this.cab = G(1); this.cab.connect(scene); this.bed = G(1); this.bed.connect(this.cab); for (const k of ['engine', 'road', 'wind', 'rain']) B[k].connect(this.bed); for (const k of ['foley', 'radio']) B[k].connect(this.cab);
    const shelf = this.outside = F('highshelf', 1900, 0.7, -5), panes = F('lowpass', 5200, 0.5); shelf.connect(panes).connect(scene); // through the closed windows
    B.thunder.connect(F('lowshelf', 75, 0.7, -5)).connect(shelf); B.nature.connect(shelf); // the deepest rumble would eat all the headroom
    // the cab is a small upholstered box: a handful of early reflections
    const ir = ac.createBuffer(2, Math.round(ac.sampleRate * 0.05), ac.sampleRate), r = new Rand(99);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let k = 0; k < 26; k++) { const t = 0.0018 + 0.045 * r.next() ** 1.5; d[Math.floor(t * ac.sampleRate)] += r.bi() * Math.exp(-t / 0.011); } }
    const room = ac.createConvolver(), damp = F('lowpass', 3200, 0.5), walls = G(0.32); room.normalize = false; room.buffer = ir; B.foley.connect(damp); B.rain.connect(damp); damp.connect(room).connect(walls).connect(this.bed);
    this.open = G(0); this.open.connect(F('highpass', 110, 0.6)).connect(this.cab); // outdoors a blow on the axle is a slap, without the boom of the floor

    // ---- sources
    this.k = {}; for (const name in KERNELS) { this.k[name] = this.kernel(name); this.k[name].node.connect(B[name]); }
    this.buf = {}; for (const k in this.lib) this.buf[k] = Array.isArray(this.lib[k]) ? this.lib[k].map(b => this.toBuffer(b)) : this.toBuffer(this.lib[k]);
    const loop = (name, dest) => { const g = G(0); this.loop(this.buf[name]).connect(g).connect(dest); return g; };
    this.loops = { crickets: loop('crickets', B.nature), frogs: loop('frogs', B.nature), dayInsects: loop('dayInsects', B.nature), grass: loop('grass', B.nature), motor: loop('motor', B.foley), antilock: loop('antilock', B.foley) };
    const grille = F('lowpass', 2100, 0.6), paper = F('lowpass', 3700, 0.9); grille.connect(scene); this.loops.horn = loop('horn', grille);

    // ---- AM radio: narrow band, small paper cone, slightly overdriven
    const drive = ac.createWaveShaper(), dc = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; dc[i] = Math.tanh(x * 1.7) / Math.tanh(1.7); } drive.curve = dc;
    this.radioIn = G(1); this.radioGain = G(0);
    this.radioIn.connect(F('highpass', 330, 0.8)).connect(drive).connect(F('lowpass', 3300, 0.7)).connect(paper).connect(F('peaking', 1250, 1.2, 6)).connect(this.radioGain).connect(B.radio);
    // what changes on the way out of the cab: [parameter, inside, outside]
    this.ways = [[B.foley.gain, db(MIX.foley), db(MIX.foley - 26)], [this.open.gain, 0, db(MIX.foley + 2)], [walls.gain, 0.32, 0], [B.radio.gain, db(MIX.radio), db(MIX.radio - 6)], [paper.frequency, 3700, 620],
      [B.nature.gain, db(MIX.nature), db(MIX.nature + 1.5)], [B.thunder.gain, db(MIX.thunder), db(MIX.thunder + 0.5)], [shelf.gain, -5, 0], [panes.frequency, 5200, 12000], [grille.frequency, 2100, 5200]];
    this.ready = true; return this;
  }

  toBuffer({ rate, ch }) { const a = this.ac.createBuffer(ch.length, ch[0].length, rate); ch.forEach((c, i) => a.copyToChannel(c, i)); return a; }
  loop(buffer) { const s = this.ac.createBufferSource(); s.buffer = buffer; s.loop = true; s.start(); return s; }

  /** One DSP kernel as a node plus a setter for its parameters. */
  kernel(name) {
    const { ac } = this, K = KERNELS[name];
    if (this.mode === 'worklet') {
      const node = new AudioWorkletNode(ac, 'plains-' + name, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }), p = {}, was = {}; for (const k in K.params) p[k] = node.parameters.get(k);
      return { node, set: (k, v) => { if (was[k] !== v && Number.isFinite(v)) p[k].value = was[k] = v; }, stop: () => node.port.postMessage(0) };
    }
    // no AudioWorklet (insecure origin, old browser): the same code on the main thread
    const node = ac.createScriptProcessor(1024, 0, 2), kernel = new K(ac.sampleRate), v = { ...K.params };
    node.onaudioprocess = e => { const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1); for (let i = 0; i < 1024; i += 128) kernel.process(L.subarray(i, i + 128), R.subarray(i, i + 128), 128, v); };
    return { node, set: (k, x) => { if (Number.isFinite(x)) v[k] = x; }, stop: () => { node.onaudioprocess = null; } };
  }

  /** glide an AudioParam, skipping writes that change nothing */
  to(param, v, tau = 0.05) {
    const old = this.last.get(param); if (!Number.isFinite(v) || (old !== undefined && Math.abs(old - v) < 1e-5 + 0.003 * Math.abs(old))) return;
    this.last.set(param, v); param.setTargetAtTime(v, this.ac.currentTime, tau);
  }

  /** play a one-shot (or a random one of several); returns the source. air: it also sounds outdoors */
  shot(buffer, { gain = 1, rate = 1, pan = 0, at = 0, bus = this.bus.foley, air = false, lowpass = 0, skip = 0 } = {}) {
    if (Array.isArray(buffer)) buffer = buffer[this.rand.next() * buffer.length | 0];
    const { ac } = this, s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = gain; let n = s.connect(g);
    if (lowpass) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; f.Q.value = 0.5; n = n.connect(f); }
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); n = n.connect(p); }
    if (skip) { const t = ac.currentTime + Math.max(0, at); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.09); }
    n.connect(bus); if (air) n.connect(this.open); s.start(ac.currentTime + Math.max(0, at), skip); s.onended = () => n.disconnect(); return s;
  }

  // ------------------------------------------------------------------------------------------------ events
  /** the listener takes his seat, or his place behind the truck; what is sounding goes on, no click */
  listen(out) {
    this.out = out; for (const k in this.k) this.k[k].set('out', out); for (const [param, inside, outside] of this.ways) param.setTargetAtTime(out ? outside : inside, this.ac.currentTime, GLIDE);
    for (const h of this.horns) h.d = 0; // a jump of the ear is no speed
  }

  /** {x, z, yaw} of who listens */
  ear({ car, camera, origin, view }) { if (!this.out) return car; const a = this.at; a.x = camera.position.x + origin.x; a.z = camera.position.z + origin.z; a.yaw = car.yaw + view.look[0]; return a; }

  /** where something is relative to the listener: {distance, bearing (0 ahead, + right), pan} */
  locate(game, x, z) {
    const ear = this.ear(game), dx = x - ear.x, dz = z - ear.z, sn = Math.sin(ear.yaw), cs = Math.cos(ear.yaw), ahead = -sn * dx - cs * dz, right = cs * dx - sn * dz, d = Math.hypot(dx, dz);
    return { distance: d, bearing: Math.atan2(right, ahead), pan: d > 0.1 ? right / d : 0 };
  }

  lightning(ev, game) {
    // An AM receiver hears the stroke itself, at the speed of light: that is why the crackle comes with the flash.
    if (this.radioOn) for (const s of ev.strokes) this.shot(this.buf.sferic, { gain: clamp(s.amp * ev.energy * 1.7 * (9000 / Math.max(2500, ev.distance)) ** 0.7, 0, 2.2), rate: 0.8 + 0.4 * this.rand.next(), at: s.t, bus: this.radioIn });
    if (!(ev.distance < THUNDER_RANGE)) return;
    const { bearing } = this.locate(game, ev.x, ev.z), q = this.thunders;
    const { distance, type, strokes, energy, y0, seed } = ev, sound = { distance, type, strokes, energy, y0, seed, bearing }, job = { gen: null, t0: game.time, due: game.time + Math.max(0, ev.distance - 60) / SOUND_SPEED, loud: ev.energy / Math.max(300, ev.distance), distance: ev.distance, out: null };
    if (q.length >= PENDING) { const faint = q.reduce((a, b) => (b.loud < a.loud ? b : a)); if (faint.loud >= job.loud) return; q.splice(q.indexOf(faint), 1); }
    q.push(job); this.studio('thunder', sound).then(r => { if (r) this.thunderDone(job, r); else job.gen = thunder(sound); });
  }
  thunderDone(job, r) { job.due = job.t0 + r.delay; job.buffer = this.toBuffer(r); job.out = { level: r.level }; }

  /** start the thunder that has arrived; without a studio also compute it, a slice at a time (light is fast, sound is slow: there is time) */
  stepThunder(now) {
    const q = this.thunders; if (!q.length) return;
    let next = null; for (const j of q) if (j.gen && !j.out && (!next || j.due < next.due)) next = j;
    if (next) {
      const left = next.due - now, budget = left > 4 ? 0.3 : clamp(1.1 / Math.max(0.1, left), 0.3, 4), t0 = performance.now();
      do { const r = next.gen.next(); if (r.done) { this.thunderDone(next, r.value); break; } } while (performance.now() - t0 < budget);
    }
    for (let i = q.length - 1; i >= 0; i--) {
      const j = q[i]; if (!j.out || now < j.due) continue; q.splice(i, 1); const list = this.playing = this.playing.filter(v => !v.done);
      if (list.length >= VOICES) { const v = list.reduce((a, b) => (b.loud < a.loud ? b : a)); if (v.loud > j.loud) continue; v.src.stop(); list.splice(list.indexOf(v), 1); }
      const g = this.ac.createBiquadFilter(); g.type = 'highshelf'; g.frequency.value = 260; g.gain.value = 11 / (1 + j.distance / 2500); g.connect(this.bus.thunder); const v = { loud: j.loud, done: false, src: this.shot(j.buffer, { gain: j.out.level, bus: g }) }; const end = v.src.onended; v.src.onended = () => { v.done = true; end(); g.disconnect(); }; list.push(v);
      // a close one takes your hearing for a moment: the steady noises step back and return
      const dip = Math.min(0.35, Math.max(0, j.out.level - 0.15) * 0.4), t = this.ac.currentTime, b = this.bed.gain; if (dip > 0.03) { b.cancelScheduledValues(t); b.setTargetAtTime(1 - dip, t, 0.12); b.setTargetAtTime(1, t + 1.6, 1.8); }
    }
  }

  wiper(ev, game) { // {phase: 'up' | 'down' | 'park', speed} from glass-wipers.js
    const glass = game.modules?.glass?.wetness, wet = clamp(glass === undefined ? game.storm.rain * 9 : glass * 6, 0, 1), rate = (ev.speed >= 2 ? 1.12 : 0.75) * 1.2, first = !this.wiping, r = this.rand; this.wiping = ev.phase !== 'park';
    if (!first) this.shot(this.buf.flop, { gain: ev.phase === 'down' ? 0.13 : 0.16, rate: 0.95 + 0.1 * r.next(), pan: ev.phase === 'down' ? -0.35 : 0.1 });
    if (ev.phase === 'park') return; const pan = ev.phase === 'up' ? -0.1 : 0.12;
    if (wet > 0.05) this.shot(this.buf.wipeWet, { gain: 0.13 * wet, rate, pan }); if (wet < 0.95) this.shot(this.buf.wipeDry, { gain: 0.17 * (1 - wet) ** 1.3, rate: rate * (0.9 + 0.2 * r.next()), pan });
  }

  impact(ev, game) {
    const v = Math.abs(ev.speed || 0), pan = ev.x !== undefined ? this.locate(game, ev.x, ev.z).pan : 0, r = this.rand;
    if (ev.type === 'soft') { this.shot(this.buf.brush, { gain: clamp(0.25 + v * 0.03, 0, 1), rate: 0.85 + 0.3 * r.next(), pan: pan * 0.6, air: true }); return; }
    this.shot(this.buf.crash, { gain: clamp(0.25 + v * 0.14, 0, 2.6), rate: clamp(1.25 - v * 0.02, 0.85, 1.2), pan: pan * 0.4, air: true }); if (v > 5) this.shot(this.buf.thud, { gain: 1.2, air: true });
  }

  /** Something large goes by. All optional: {speed (relative, m/s), distance (lateral, m), pan | side | x,z, size 0..1} */
  pass(ev, game) {
    const v = Math.abs(ev.speed ?? game.car.speed), size = ev.size ?? 0.6, d = Math.max(1.5, ev.distance ?? 3.6);
    const pan = ev.pan ?? (ev.side !== undefined ? Math.sign(ev.side) * 0.8 : ev.x !== undefined ? this.locate(game, ev.x, ev.z ?? game.car.z).pan : -0.8);
    const rate = clamp(v / 45, 0.35, 1.7), turn = this.out ? game.view.look[0] : 0, late = this.out && ev.oncoming ? 7 * Math.cos(turn) / v * rate : 0; // the camera meets it later than the cab, or before it when it looks back from ahead
    this.shot(this.buf.whoosh, { gain: clamp((v / 30) ** 1.5 * size * 3 / d, 0, 1.6), rate, pan: pan * Math.cos(turn), lowpass: this.out ? 9000 : 3500, skip: clamp(0.62 - late, 0.3, 0.75), air: true }); // the event comes as it draws level: join the recording just before its middle
  }

  /** Another driver leans on the horn: a short warning, then a long one that sweeps past. {id, type, x, z} */
  otherHorn(ev, game) {
    if (ev.x === undefined || this.horns.length >= 3) return; const { ac } = this, big = ev.type === 'semi', g = ac.createGain(), air = ac.createBiquadFilter(); g.gain.value = 0; air.type = 'lowpass'; air.Q.value = 0.5; air.frequency.value = 2500;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); g.connect(air).connect(pan).connect(this.outside);
    const src = (big ? [0.61, 0.735, 0.77, 0.925] : [1.0, 1.21]).map(k => { const s = this.loop(this.buf.horn); s.connect(g); return { s, k }; });
    this.horns.push({ id: ev.id, x: ev.x, z: ev.z, d: 0, v: 0, t: -this.locate(game, ev.x, ev.z).distance / SOUND_SPEED, end: 0.42 + (big ? 4.2 : 3.6), g, pan, air, src }); // it has to get here first
  }
  stepHorns(game, dt) {
    for (let i = this.horns.length - 1; i >= 0; i--) {
      const h = this.horns[i], v = game.traffic?.find?.(o => o.id === h.id); if (v) { h.x = v.x; h.z = v.z; }
      const at = this.locate(game, h.x, h.z), t = h.t += dt; if (h.d) h.v += (clamp((h.d - at.distance) / dt, -75, 75) - h.v) * 0.25; h.d = at.distance; if (h.v < -4 && t > 1.2) h.end = Math.min(h.end, t + 0.35); // lets go once it is past you
      const on = (t > 0 && t < 0.28) || (t > 0.42 && t < h.end); this.to(h.g.gain, on ? Math.min(1.1, 2.6 / (1 + h.d / 40)) : 0, on ? 0.015 : 0.03);
      this.to(h.air.frequency, (1200 + 5000 / (1 + h.d / 60)) * (1 + this.out), 0.05); if (h.pan.pan) this.to(h.pan.pan, at.pan * 0.8, 0.05); for (const { s, k } of h.src) this.to(s.playbackRate, k * SOUND_SPEED / (SOUND_SPEED - h.v), 0.04);
      if (t > h.end + 0.4) { for (const { s } of h.src) s.stop(); h.pan.disconnect(); this.last.delete(h.g.gain); this.horns.splice(i, 1); }
    }
  }

  shift() { this.shot(this.buf.seam, { gain: 0.10, rate: 1.15 }); } // automatic box: only a nudge through the floor
  startEngine(now) { this.crankAt = now; this.shot(this.buf.starter, { gain: 0.34, air: true }); }

  setRadio(on) {
    this.radioOn = on; if (!this.ready) return; this.to(this.radioGain.gain, on ? 1 : 0, 0.08); this.shot(this.buf.tick, { gain: 0.3, rate: 0.7 });
    if (on && !this.radioPlaying) { this.radioPlaying = true; const g = this.ac.createGain(); g.gain.value = 0.16; this.loop(this.buf.hiss).connect(g).connect(this.radioIn); this.studio('tune').then(r => { if (r) this.playTune(r); else this.tuneGen = tune(); }); }
  }
  stepRadio() { // the tune is computed when the radio is first switched on; until then: static, as if finding the station
    const t0 = performance.now(); do { const r = this.tuneGen.next(); if (r.done) { this.tuneGen = null; this.playTune(r.value); break; } } while (performance.now() - t0 < 0.6);
  }
  playTune(sound) { const g = this.ac.createGain(); g.gain.value = 0; this.to(g.gain, 0.55, 0.4); this.loop(this.toBuffer(sound)).connect(g).connect(this.radioIn); }

  // ------------------------------------------------------------------------------------------------ every frame
  /** game: {car, storm, state:{mode,time}, time, settings:{volume}, view, camera, origin}; dt = simulated seconds since the last call */
  update(game, dt) {
    if (!this.ready) return; const { car, storm, state } = game, now = game.time, menu = state.mode === 'menu', paused = state.mode === 'paused', K = this.k, still = menu && !car.autopilot, v = still ? 0 : car.speed, av = Math.abs(v); // behind the menu the truck stands parked
    this.to(this.volume.gain, clamp(game.settings.volume ?? 0.8, 0, 1) ** 1.7, 0.03); this.to(this.scene.gain, paused ? 0 : 1, paused ? 0.06 : 0.18); this.to(this.cab.gain, menu ? 0.45 : 1, 0.4);
    const out = game.view?.outside ? 1 : 0, front = out && 0.5 - 0.5 * Math.cos(game.view.look[0]); if (out !== this.out) this.listen(out);
    if (paused || dt <= 0) return; if (this.tuneGen) this.stepRadio(); this.stepThunder(now); this.stepHorns(game, dt);

    // ---- engine (with a cold start when a drive begins)
    if (car.cranking && !this.cranking) this.startEngine(now); this.cranking = car.cranking; // after a stall
    let run = menu ? 0 : car.engineOn ? 1 : car.rpm > 250 ? 0.3 : 0, rpm = car.rpm; const c = now - (this.crankAt ?? -1e9); // a dying engine still coughs a few times
    if (run && c >= 0 && c < 2.4 && av < 2) { if (c < 0.80) { run = 0; rpm = 210; } else rpm = Math.max(car.rpm, 625 + 800 * ss(0.8, 1.05, c) * (1 - ss(1.15, 2.3, c))); }
    K.engine.set('rpm', rpm); K.engine.set('throttle', menu ? 0 : car.throttle); K.engine.set('load', car.engineLoad); K.engine.set('run', run); const w = car.gear < 0 ? 1 : car.gear === 1 ? 0.35 : car.gear === 2 ? 0.12 : 0; K.engine.set('whine', menu ? 0 : av * (car.gear === 1 ? 1.34 : 1)); K.engine.set('whineA', w); K.engine.set('cold', car.cold); K.engine.set('front', front); // the low gears sing, reverse most
    if (this.gear !== undefined && (this.gear < 0) !== (car.gear < 0) && !menu) this.shot(this.buf.shifter, { gain: 0.5 }); this.gear = car.gear;

    // ---- tyres
    let asphalt = 0, gravel = 0, grass = 0; for (const s of car.surface) { if (s === 'asphalt') asphalt += 0.25; else if (s === 'grass') grass += 0.25; else gravel += 0.25; }
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw), T = K.road;
    T.set('speed', v); T.set('asphalt', asphalt); T.set('gravel', gravel); T.set('grass', grass); T.set('wet', clamp(storm.wet * 0.75 + storm.rain * 0.5, 0, 1)); T.set('slip', car.slip); T.set('strip', av > 0.5 ? this.rumbleStrip(car, fx, fz) : 0); T.set('bump', clamp(Math.abs(car.accel[1]) * 0.35, 0, 1.5));
    this.seams(car, av, fz, asphalt);
    const kick = Math.abs(car.accel[1]); this.thudWait = Math.max(0, (this.thudWait || 0) - dt); // suspension: a hard vertical kick, no more often than an axle can manage
    if (kick > 2.3 && kick > (this.kick || 0) && !this.thudWait && av > 0.6) { this.thudWait = 0.24; this.shot(this.buf.thud, { gain: clamp((kick - 1.6) * 0.15, 0.08, 1.5), rate: 0.9 + 0.25 * this.rand.next(), air: true }); } this.kick = kick;

    // ---- wind over the cab, in the frame of the truck; same gust phase as the force in vehicle.js, so you hear what shoves you
    const swell = Math.sin(now * 1.3) * Math.sin(now * 0.41 + 1), g = 1 + storm.gust * 0.5 * swell, Wx = storm.wind[0] * g, Wz = storm.wind[1] * g, W = Math.hypot(Wx, Wz), rx = Wx - (still ? 0 : car.vx), rz = Wz - (still ? 0 : car.vz), head = -(rx * fx + rz * fz), side = rx * -fz + rz * fx, air = Math.hypot(head, side), N = K.wind;
    N.set('air', air); N.set('side', side / Math.max(air, 6)); N.set('gust', storm.gust * W / (W + 7)); N.set('swell', swell); N.set('gap', ss(11, 21, W) * 0.9 + 0.1 * ss(24, 34, air)); N.set('dust', storm.dust * ss(9, 21, W));
    if (this.s < -235 && storm.s >= -235 && storm.s - this.s < 60 && storm.strength > 0.4) this.shot(this.buf.gustHit, { gain: 2.4 * storm.strength, bus: this.bus.wind }); this.s = storm.s; // the outflow arrives

    // ---- the storm takes over the cab: louder than the drive toward it, which it partly buries
    const force = clamp(storm.gust * W / (W + 7) / 0.72, 0, 1), pour = ss(0.12, 0.7, Math.max(storm.rain, storm.hail)), B = this.bus, under = db(-STORM.mask * Math.max(pour, force * 0.5));
    this.to(B.wind.gain, db(MIX.wind + STORM.wind * force), 0.12); this.to(B.rain.gain, db(MIX.rain + STORM.rain * pour), 0.4); this.to(B.engine.gain, db(MIX.engine) * under, 0.4); this.to(B.road.gain, db(MIX.road) * under, 0.4);

    // ---- rain and hail
    K.rain.set('rain', storm.rain); K.rain.set('hail', storm.hail); K.rain.set('speed', Math.max(0, head));

    // ---- controls
    const L = this.loops; this.to(L.horn.gain, car.horn ? 0.30 + 0.10 * front : 0, car.horn ? 0.012 : 0.03); this.to(L.motor.gain, this.wiping ? 0.022 : 0, 0.06); this.to(L.antilock.gain, 0.30 * car.abs, 0.02); this.flasher(car.signal, now);
    this.nature(state.time, storm, W, av, now, menu);
  }

  flasher(signal, now) {
    const on = !!signal && Math.sin(now * Math.PI * 2 * BLINK) > 0;
    if (on !== this.blink) this.shot(on ? this.buf.tick : this.buf.tock, { gain: 0.30, pan: -0.15, rate: 0.98 + 0.04 * this.rand.next() }); this.blink = on;
  }

  /** 0..1 how much of the truck runs on the milled grooves (same place as in src/road/highway.js) */
  rumbleStrip(car, fx, fz) {
    if (Math.abs(Math.abs(car.x - roadX(car.z)) - 3.9) > 1.7 || crossDist(car.z) < 10) return 0; let k = 0;
    for (let i = 0; i < 4; i++) { const lf = i < 2 ? TRUCK.a : -TRUCK.b, ll = i & 1 ? 0.815 : -0.815, wx = car.x + fx * lf + fz * ll, wz = car.z + fz * lf - fx * ll, au = Math.abs(wx - roadX(wz)); if (((wz % 16) + 16) % 16 > 3.6) k += 0.5 * ss(3.60, 3.76, au) * (1 - ss(4.05, 4.21, au)); }
    return Math.min(1, k);
  }

  /** irregular tar seams: front axle then rear axle, spaced by wheelbase and speed */
  seams(car, av, fz, asphalt) {
    const z = car.z + fz * TRUCK.a, prev = this.seamZ; this.seamZ = z; if (prev === undefined || Math.abs(z - prev) > 8 || av < 1.5 || asphalt < 0.5) return;
    const a = Math.min(z, prev), b = Math.max(z, prev);
    for (let k = Math.floor(a / SEAM_CELL); k <= Math.floor(b / SEAM_CELL); k++) {
      if (hash(k, 771) > 0.5) continue; const at = (k + hash(k, 772)) * SEAM_CELL; if (at < a || at >= b) continue;
      const gain = 0.30 * (0.25 + 0.9 * hash(k, 773) ** 2.5) * clamp(av / 24, 0.15, 1.2) * asphalt, rate = (0.85 + 0.3 * hash(k, 774) + av * 0.003) * (1 + 0.6 * this.out);
      this.shot(this.buf.seam, { gain, rate, air: true }); this.shot(this.buf.seam, { gain: gain * 0.8, rate: rate * 0.93, at: (TRUCK.a + TRUCK.b) / av, air: true });
    }
  }

  /** birds and insects: loud on a calm evening, gone well before the gust front, drowned by speed */
  nature(tod, storm, W, av, now, menu) {
    const L = this.loops, s = storm.s, dry = 1 - ss(0.02, 0.2, storm.rain), calm = Math.max(1 - ss(-7500, -2200, s), ss(27000, 31000, s)) * dry, hear = (1 - 0.94 * ss(0.5, 14, av)) * (menu ? 1.25 : 1);
    const night = Math.max(ss(20.4, 21.7, tod), 1 - ss(4.6, 5.8, tod)), day = ss(8.5, 11, tod) * (1 - ss(19.6, 21.0, tod));
    this.to(L.crickets.gain, 0.42 * night * calm * hear, 0.6); this.to(L.frogs.gain, 0.34 * night * calm * hear, 0.6); this.to(L.dayInsects.gain, 0.50 * day * dry * Math.max(1 - ss(-9000, -3500, s), ss(28000, 32000, s)) * hear, 0.6);
    this.to(L.grass.gain, 0.95 * ss(1, 18, W) ** 1.1 * (1 - 0.9 * ss(1, 12, av)) * (1 - 0.7 * storm.rain), 0.5);

    if (this.birdAt === undefined || now < this.birdAt - 40) this.birdAt = now + 1.2; if (now < this.birdAt) return;
    const r = this.rand, level = calm * hear * (1 - 0.6 * ss(6, 14, W)); let wait = 2.5 + 7 * r.next();
    if (level > 0.05) {
      const dawn = ss(4.9, 5.7, tod) * (1 - ss(9, 11, tod)), light = ss(5.0, 6.2, tod) * (1 - ss(20.7, 21.3, tod)), eve = ss(17, 19, tod) * (1 - ss(20.8, 21.3, tod)), dusk = ss(20.2, 20.7, tod) * (1 - ss(21.7, 22.4, tod)), x = r.next(); let pick = null;
      if (light > 0.05) pick = x < 0.5 ? 'meadowlark' : x < 0.76 ? 'dickcissel' : x < 0.86 && dawn + eve > 0.3 ? 'dove' : null;
      if (dusk > 0.05 && r.next() < dusk * 0.7) pick = 'nighthawk'; else if (!pick && night > 0.6 && x < 0.10) pick = 'killdeer';
      if (!pick) wait *= 0.7; else { const far = r.next() ** 0.7, own = pick === 'dove' ? 0.8 : pick === 'dickcissel' ? 0.6 : 1; this.shot(this.buf[pick], { gain: 0.42 * level * own * (0.85 - 0.72 * far) * (0.55 + 0.45 * Math.max(dawn, eve, dusk, 0.3)), rate: 0.97 + 0.06 * r.next(), pan: r.bi() * 0.9, bus: this.bus.nature, lowpass: 7000 - 4200 * far }); }
      wait *= 1 - 0.45 * Math.max(dawn, eve);
    }
    this.birdAt = now + wait;
  }

  dispose() { for (const k in this.k) this.k[k].stop(); this.volume.disconnect(); this.ready = false; }
}
