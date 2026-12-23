// Boot, module loading and the main loop.
import * as THREE from 'three';
import { U } from './core/uniforms.js';
import { REBASE } from './core/world.js';
import { SUNRISE, SUNSET } from './core/astro.js';
import { createStorm } from './core/storm.js';
import { createVehicle } from './core/vehicle.js';
import { createInput } from './core/input.js';
import { createView } from './core/view.js';
import { createAtmosphere } from './core/atmosphere.js';
import { createPipeline } from './core/pipeline.js';
import { createDefaultGround } from './core/ground-default.js';
import { createAdaptive, createGpuTimer, createPacer } from './core/adaptive.js';
import { QUALITY, createLearner, gpuName, guessQuality } from './core/quality.js';
import { Pass } from './core/pass.js';
import { dismiss } from './props/aside.js';
import { askForms } from './car/cockpit-ask.js';
export { QUALITY };

// ---------------------------------------------------------------- settings
const DEFAULTS = {
  timeOfDay: 20.7,        // hours, CDT: the last sun shows as a strip of gold under the storm
  stormKm: 9.656,         // distance to the gust front when a drive starts (6 miles)
  timeFlow: 1,            // sim clock multiplier: 0 frozen, 1 real, 30, 120
  quality: 'high', autoQuality: true, // autoQuality: nobody has picked a level yet, so guess one from the device
  units: 'mph', volume: 0.8, fov: 62, sensitivity: 1,
  tornado: false, reduceFlashes: false, adaptive: true,
  version: 2, driven: false, // driven: false until the first drive, which gets the best-looking storm
};
const FIRST_STORM = 0;      // noise offset of that storm: gold-rimmed towers on both sides of the road
const KEY = 'plains-storm-settings-v1';
const params = Object.fromEntries(new URLSearchParams(location.search)); const test = !!params.test;
const num = k => (params[k] !== undefined ? +params[k] : undefined);
const settings = { ...DEFAULTS };
if (!test) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (saved.version !== 2) { delete saved.timeOfDay; delete saved.stormKm; if (saved.quality && saved.quality !== 'high') saved.autoQuality = false; } // older defaults were saved as if chosen
    Object.assign(settings, saved, { version: 2 });
  } catch { /* storage unavailable */ }
  // a reload where storage is blocked can carry the settings in the address: ?settings=<JSON>
  try { const s = JSON.parse(params.settings || '{}'); for (const k in s) if (k in DEFAULTS && typeof s[k] === typeof DEFAULTS[k]) settings[k] = s[k]; } catch { /* malformed */ }
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ } };
if (params.tod) settings.timeOfDay = num('tod'); if (params.storm) settings.stormKm = num('storm'); if (params.q) { settings.quality = params.q; settings.autoQuality = false; } if (params.tornado) settings.tornado = params.tornado === '1'; if (params.fov) settings.fov = num('fov'); if (test && !params.flow) settings.timeFlow = 0;
if (!QUALITY[settings.quality]) { settings.quality = 'high'; settings.autoQuality = true; }

// ---------------------------------------------------------------- event bus
const handlers = {};
const bus = {
  on(n, f) { (handlers[n] ||= []).push(f); return () => { handlers[n] = handlers[n].filter(g => g !== f); }; },
  emit(n, d) { for (const f of handlers[n] || []) { try { f(d); } catch (e) { console.error(`handler for "${n}"`, e); } } },
};

// While the graphics process is held up it shows nothing new, and a page that has something to show would have to wait for it
let held = 0, latest = null; const hold = until => { held++; until.finally(() => { if (!--held && latest) progress(...latest); }); };
const progress = (t, f) => { bus.emit('progress', { text: t, fraction: f }); latest = held ? [t, f] : null; if (held) return; const a = document.getElementById('load-text'), b = document.getElementById('load-bar'); if (a) a.textContent = t; if (b) b.style.transform = `scaleX(${f})`; };

const MODULES = { // name → path; each exports async create(ctx) → { update(dt)?, prewarm?() }, and perhaps begin(ctx), see below
  sky: './sky/index.js', ground: './ground/index.js', road: './road/index.js', props: './props/index.js',
  cockpit: './car/cockpit.js', glass: './car/glass.js', fx: './fx/index.js', audio: './audio/index.js', ui: './ui/index.js',
};

/** Full-window panel for the one thing the game cannot recover from by itself. */
function graphicsLost(ctx) {
  const reload = low => {
    if (low) { settings.quality = 'low'; settings.autoQuality = false; } save();
    try { const u = new URL(location.href); if (low) u.searchParams.set('q', 'low'); location.replace(u); if (!low) location.reload(); } catch { location.reload(); }
  };
  save(); ctx.stopped = true; if (ctx.state.mode === 'drive') ctx.setMode('paused'); if (document.pointerLockElement) document.exitPointerLock?.();
  try { ctx.modules.audio?.update?.(0, 1 / 60); } catch { /* silent already */ }
  const el = document.createElement('div'); el.id = 'lost'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-labelledby', 'lost-title');
  el.innerHTML = '<div><h2 id="lost-title">The graphics driver reset</h2><p>The picture is gone, but your settings are saved. Reload to start a new drive.</p><button type="button">Reload</button><button type="button">Reload at low quality</button></div>';
  const [a, b] = el.querySelectorAll('button'); a.onclick = () => reload(false); b.onclick = () => reload(true); if (settings.quality === 'low') b.remove();
  document.body.append(el); a.focus();
}

const port = new MessageChannel(); let turns = [];
port.port1.onmessage = () => { const now = turns; turns = []; for (const f of now) f(); };
/** Lets the page breathe; unlike setTimeout it comes back at once. */
const turn = () => new Promise(r => { turns.push(r); port.port2.postMessage(0); });

async function boot() {
  const canvas = document.getElementById('view'); if (test) document.getElementById('loading').remove();
  document.createElement('canvas').getContext('2d', { willReadFrequently: true }).fillRect(0, 0, 1, 1); // the first 2D canvas of a page calls the graphics process, which is about to be busy for seconds
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.autoClear = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.info.autoReset = false; renderer.debug.checkShaderErrors = test; // the check forces a slow synchronous link
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('This graphics card cannot draw HDR images (EXT_color_buffer_float is missing).');
  for (const x of ['OES_texture_float_linear', 'WEBGL_blend_func_extended']) renderer.extensions.has(x); renderer.capabilities.getMaxAnisotropy(); renderer.extensions.get('WEBGL_provoking_vertex')?.provokingVertexWEBGL(0x8E4D); /* first vertex: flat varyings without a geometry shader on Direct3D */ // asked now: once the driver compiles, each question waits for it
  // An idle graphics process looks only every 150 to 400 ms whether a program or a fence is ready. A flush wakes it
  const gl = renderer.getContext(), nudge = setInterval(() => gl.flush(), 4); const gpu = gpuName(gl); let learn = null;
  if (settings.autoQuality && !test) {
    const l = settings.learned; settings.quality = l?.gpu === gpu && QUALITY[l.quality] ? l.quality : guessQuality(renderer.getContext());
    learn = createLearner(gpu, settings.quality, l, x => { settings.learned = x; save(); });
  }
  const quality = { ...QUALITY[settings.quality] }; if (params.msaa) quality.msaa = num('msaa');
  const ctx = {
    THREE, renderer, U, bus, settings, quality, params: { yaw: num('yaw'), pitch: num('pitch'), cam: params.cam ? params.cam.split(',').map(Number) : null }, test,
    scene: new THREE.Scene(), cockpit: new THREE.Scene(), camera: new THREE.PerspectiveCamera(62, 16 / 9, 0.6, 45000),
    truck: new THREE.Group(), truckExterior: new THREE.Group(), // truck: child of the cockpit scene; truckExterior: child of the outside scene (shadow proxy, things seen in mirrors)
    origin: { x: 0, z: 0 },          // world position of render-space zero (multiples of REBASE)
    state: { mode: 'menu', time: settings.timeOfDay, skyJump: 0 }, // mode: menu | drive | paused
    time: 0, dt: 1 / 60, frame: 0, modules: {}, SUNRISE, SUNSET,
  };
  window.__game = ctx;
  const only = params.only !== undefined ? params.only.split(',') : null, skip = (params.skip || '').split(',');
  const names = Object.keys(MODULES).filter(n => (!only || only.includes(n)) && !skip.includes(n) && !(params.ui === '0' && n === 'ui'));
  // the shape of the truck takes other threads most of a second: the first thing to ask for
  if (names.includes('cockpit')) ctx.forms = askForms(quality.detail);
  ctx.cockpit.add(ctx.truck); ctx.scene.add(ctx.truckExterior);
  ctx.storm = { rain: 0, wet: 0, wind: [0, 0], gust: 0 };
  ctx.car = createVehicle(ctx); ctx.car.reset(num('z') ?? 400);
  ctx.storm = createStorm(ctx);
  ctx.input = createInput(ctx);
  const rebase = () => { const o = ctx.origin, nx = Math.round(ctx.car.x / REBASE) * REBASE, nz = Math.round(ctx.car.z / REBASE) * REBASE; if (Math.abs(ctx.car.x - o.x) > REBASE * 0.75 || Math.abs(ctx.car.z - o.z) > REBASE * 0.75) { const d = { dx: nx - o.x, dz: nz - o.z }; o.x = nx; o.z = nz; bus.emit('rebase', d); } };
  rebase();
  progress('Mixing the atmosphere', 0.05);
  const applySize = () => { const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality.dpr, Math.sqrt(quality.maxPixels / (w * h)))); renderer.setSize(w, h, false); ctx.pipeline?.resize(); ctx.adaptive?.reset(); ctx.wake?.(); };
  applySize();
  ctx.atmosphere = createAtmosphere(ctx);
  ctx.pipeline = createPipeline(ctx); ctx.pipeline.resize();
  ctx.view = createView(ctx);
  addEventListener('resize', applySize);

  ctx.applySettings = (patch = {}) => { // called by the UI whenever a setting changes; takes effect immediately
    const old = { ...settings }; Object.assign(settings, patch);
    if ('timeOfDay' in patch) { ctx.state.time = settings.timeOfDay; ctx.state.skyJump++; }
    if ('stormKm' in patch) ctx.storm.place(settings.stormKm * 1000);
    if ('quality' in patch) { settings.autoQuality = false; if (patch.quality !== old.quality) bus.emit('needsReload', { quality: patch.quality }); }
    save();
    bus.emit('settings', { patch, settings });
  };
  /** Start a fresh drive with the current settings. From the title screen the truck is already rolling and keeps rolling: the
      autopilot holds the lane for a few seconds unless the driver takes over sooner. 'start' carries { rolling }. */
  let handOver = 0;
  ctx.startDrive = () => {
    const car = ctx.car, v = ctx.state.mode === 'menu' && Math.cos(car.yaw) > 0.9 ? car.speed : 0, rolling = v > 5;
    ctx.storm.place(settings.stormKm * 1000); ctx.state.time = settings.timeOfDay;
    car.cruise = 0; car.holdSpeed = rolling ? v : 0; car.autopilot = rolling; handOver = rolling ? 4 : 0; if (!rolling) car.reset(car.z, 1);
    if (!settings.driven) { settings.driven = true; save(); }
    ctx.setMode('drive'); bus.emit('start', { rolling });
  };
  const taken = () => { handOver = 0; ctx.car.holdSpeed = 0; }; bus.on('autopilot', taken); bus.on('reset', taken); bus.on('cruise', () => { if (handOver > 0) ctx.car.autopilot = false; taken(); });
  ctx.setMode = m => { const from = ctx.state.mode; if (m === from) return; ctx.state.mode = m; bus.emit('mode', { mode: m, from }); };

  const labels = { sky: 'Building thunderheads', ground: 'Sowing grass', road: 'Paving the highway', props: 'Stringing fence wire', cockpit: 'Assembling the truck', glass: 'Fitting the windshield', fx: 'Seeding the rain', audio: 'Tuning the engine', ui: 'Almost there' };
  // ask for every file at once: one round trip to the server instead of one per module
  const loading = Object.fromEntries(names.map(n => [n, import(MODULES[n])])); for (const n of names) loading[n].catch(() => {});
  // The driver compiles on many threads while the next module builds, so every program is asked for as soon as its module has
  // made it: surfaces, their shadow twins and fullscreen passes, except those that baked a texture and are done.
  const passes = new THREE.Scene(), waiting = [], breathe = (ms = 0) => new Promise(r => setTimeout(r, ms)); let known = 0;
  const compile = () => {
    for (; known < Pass.all.length; known++) if (!Pass.done.has(Pass.all[known].material)) passes.add(Pass.all[known].mesh.clone());
    for (const s of [ctx.scene, ctx.cockpit, passes]) renderer.compile(s, ctx.camera); waiting.push(...ctx.shadows.compile());
  };
  // begin(ctx) hands out the work that others can do while the page is busy building: it starts workers and names the materials,
  // { plain, instanced }, whose programs take the driver longest. It runs before any create(), except that of the sky.
  const early = new THREE.Scene(), nothing = new THREE.BufferGeometry();
  const begin = async n => {
    const m = await loading[n]; if (!m.begin) return; const { plain = [], instanced = [] } = m.begin(ctx) || {}; if (test) return;
    for (const x of plain) early.add(new THREE.Mesh(nothing, x)); for (const x of instanced) early.add(new THREE.InstancedMesh(nothing, x, 1)); renderer.compile(early, ctx.camera); early.clear();
  };
  // wait for the graphics process without blocking the page: it works through everything the modules have queued up
  const drained = async () => { const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); for (let k = 0; k < 1500; k++) { await (k < 40 ? turn() : new Promise(r => setTimeout(r, 4))); if (gl.clientWaitSync(f, 0, 0) !== gl.TIMEOUT_EXPIRED) break; } gl.deleteSync(f); };
  // Direct3D compiles a shader with several targets once more at its first draw, and the graphics process does nothing else
  // meanwhile. Those draws go out as soon as their programs are ready, while there is still something to build; the clouds take
  // by far the longest, so near the end they wait until every program has been asked for.
  const ready = name => { const l = Pass.all.map(p => p.mesh.material).filter(m => m.name.startsWith(name)); return l.length > 0 && l.every(m => renderer.properties.get(m).currentProgram?.isReady()); }, first = test ? [] : [
    { of: 'ground', name: 'sow-', draw: g => { ctx.view.update(1 / 60); g.prewarm(); g.grass.sow(ctx.camera); } },
    { of: 'fx', name: 'volume-', draw: f => f.parts.volume.prewarm() },
    { of: 'sky', name: 'sky-', draw: () => { ctx.atmosphere.update(); ctx.pipeline.sky.render(); }, long: true },
  ];
  const drawFirst = more => { for (const d of [...first]) { const m = ctx.modules[d.of]; if (!m || (d.long && !more) || !ready(d.name)) continue; first.splice(first.indexOf(d), 1); d.draw(m); hold(drained()); } };
  const order = ['sky', 'ground', 'road', 'fx', 'glass', 'cockpit', 'props', 'audio', 'ui'].filter(n => names.includes(n)); let i = 0; const others = {}; if (!test) compile();
  for (const n of order) {
    progress(labels[n], 0.1 + 0.55 * i / names.length); await breathe(first.length ? 12 : 0); drawFirst(i++ < order.length - 3);
    try { const made = (await loading[n]).create(ctx).then(m => { ctx.modules[n] = m || {}; }); if (n === 'sky' || n === 'cockpit') { others[n] = made; made.catch(() => {}); } else await made; /* these two mostly wait for other threads */ if (n === order[0]) for (const k of ['road', 'cockpit', 'props']) if (names.includes(k)) await begin(k); if (!test) compile(); } catch (e) { console.error(`module "${n}" failed:`, e); }
  }
  for (const n of ['cockpit', 'sky']) try { await others[n]; } catch (e) { console.error(`module "${n}" failed:`, e); } drawFirst(true);
  if (!ctx.modules.ground) { ctx.modules.ground = createDefaultGround(ctx); if (!names.includes('ground')) names.unshift('ground'); }
  ctx.storm.place(settings.stormKm * 1000, true); if (!test && !settings.driven) { ctx.storm.noiseX = FIRST_STORM; ctx.storm.sample(); }
  if (params.speed) ctx.car.setSpeed(num('speed')); if (params.auto) { ctx.car.autopilot = true; ctx.car.cruise = num('speed') || 27; }
  if (test && params.mode !== 'menu') ctx.state.mode = params.mode || 'drive';

  // ---------------------------------------------------------------- one frame
  const tick = (dt, render = true) => {
    ctx.dt = dt; const run = ctx.state.mode !== 'paused';
    if (run) {
      ctx.time += dt; ctx.state.time = (ctx.state.time + dt * settings.timeFlow / 3600 + 24) % 24;
      ctx.input.update(dt);
      if (handOver > 0 && ctx.state.mode === 'drive') { const p = ctx.input; if (p.throttle > 0.05 || (handOver -= dt) <= 0) { taken(); ctx.car.autopilot = false; } }
      ctx.car.step(dt, ctx.input); rebase(); ctx.storm.step(dt); autoControls(dt);
    } else ctx.input.update(dt);
    ctx.storm.writeUniforms(); ctx.view.update(run ? dt : 1e-4, dt);
    for (const n of names) { const m = ctx.modules[n]; if (m?.update) { try { m.update(run ? dt : 0, dt); } catch (e) { if (!m._err) { m._err = true; console.error(`${n}.update`, e); } } } }
    if (render) { renderer.info.reset(); ctx.pipeline.render(); ctx.frame++; }
  };
  const autoControls = dt => {
    const c = ctx.car, s = ctx.storm; const y = U.uSunDir.value.y, dark = y < 0.11 || s.rain > 0.12 || (s.s > -500 && s.s < 14000 && y < 0.6) || (s.s > -10000 && s.s < 14000 && y < 0.22);
    c.lights = c.lightMode === 'auto' ? (dark ? 1 : 0) : { off: 0, low: 1, high: 2 }[c.lightMode];
    c.drl = c.engineOn && !c.lights && c.handbrake < 0.1; // daytime running lamps: the low beam at a fraction, tail lamps and dash dark. By day nobody in the cab sees it
    U.uHeadlight.value += ((c.lights || (c.drl && y < 0.02 ? 0.15 : 0)) - U.uHeadlight.value) * (1 - Math.exp(-dt * 14));
    U.uCabinLight.value += ((c.lights ? 1 : 0) - U.uCabinLight.value) * (1 - Math.exp(-dt * 5));
    c.wiperSpeed = c.wiperMode === 'auto' ? (s.rain > 0.45 ? 2 : s.rain > 0.12 ? 1 : s.rain > 0.015 ? 0.5 : 0) : { off: 0, low: 1, high: 2 }[c.wiperMode];
  };
  ctx.tick = tick;

  if (ctx.params.cam || params.view === 'outside') await ctx.view.goOutside(true);
  progress('Compiling shaders', 0.7); await breathe();
  ctx.view.update(1 / 60); ctx.storm.writeUniforms(); ctx.atmosphere.update();
  compile();
  const bar = setInterval(() => { drawFirst(true); const l = renderer.info.programs, k = l.filter(p => p.isReady()).length; progress('Compiling shaders', 0.7 + 0.24 * k / Math.max(1, l.length)); }, 40);
  try { await Promise.all([ctx.scene, ctx.cockpit, passes].map(s => renderer.compileAsync(s, ctx.camera)).concat(waiting)); } catch (e) { console.warn('compileAsync', e); }
  clearInterval(bar); for (const job of Pass.later) job(); ctx.state.skyJump++; // a sky drawn before its tables existed starts over
  for (const n of names) { try { await ctx.modules[n]?.prewarm?.(); } catch (e) { console.error(`${n}.prewarm`, e); } }
  if (!test) { try { await drained(); let k = 0; await ctx.pipeline.warm(() => (++k % 8 ? turn() : drained()), f => progress('Rolling out', 0.94 + 0.05 * f)); await drained(); } catch (e) { console.warn('warm-up', e); } }
  progress('Rolling out', 0.99); await breathe();
  tick(1 / 60); tick(1 / 60); clearInterval(nudge); dismiss(); bus.emit('snapExposure'); progress('Ready', 1);
  document.body.classList.add('ready'); bus.emit('ready');

  if (test) {
    window.__frames = async n => { for (let k = 0; k < n; k++) { tick(1 / 60); if (k % 20 === 19) await new Promise(r => setTimeout(r, 0)); } await new Promise(r => requestAnimationFrame(r)); tick(1 / 60); };
    window.__perf = async n => { const gl = renderer.getContext(), px = new Uint8Array(4), t = []; for (let k = 0; k < n; k++) { const a = performance.now(); tick(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); if (k % 10 === 9) await new Promise(r => setTimeout(r, 0)); } t.sort((a, b) => a - b); return { median: +t[n >> 1].toFixed(2), p95: +t[n * 0.95 | 0].toFixed(2), max: +t[n - 1].toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, size: [ctx.pipeline.width, ctx.pipeline.height] }; };
    window.__ready = true; return;
  }
  // ---------------------------------------------------------------- live loop with adaptive resolution
  const pipe = ctx.pipeline, timer = createGpuTimer(renderer.getContext()), pace = createPacer(); let last = performance.now();
  ctx.adaptive = createAdaptive({
    getScale: () => pipe.scale, setScale: s => { pipe.scale = s; pipe.resize(); const g = ctx.modules.ground?.grass; if (g && 'detail' in g) g.detail = Math.max(0.35, 1 - (1 - s) * 1.3); }, enabled: () => settings.adaptive, timer,
    onStruggle: ms => bus.emit('struggling', { fps: 1000 / ms, quality: quality.name }), // even the smallest picture is slow: the UI can offer a lower quality
  });
  bus.on('settings', ({ patch }) => { if ('adaptive' in patch && !patch.adaptive && pipe.scale !== 1) { pipe.scale = 1; pipe.resize(); } });
  // A paused picture comes to rest: once the eye and the clouds have settled, nothing is drawn until something changes.
  const REST = 8000, looked = [0, 0]; let busyUntil = 0; const wake = ctx.wake = () => { busyUntil = performance.now() + REST; };
  for (const e of ['mode', 'settings', 'resize', 'reset', 'snapExposure']) bus.on(e, wake); addEventListener('focus', wake);
  document.addEventListener('visibilitychange', () => { ctx.adaptive.reset(); wake(); });
  canvas.addEventListener('webglcontextlost', () => { if (!ctx.stopped) graphicsLost(ctx); });
  const resting = dt => {
    if (ctx.state.mode !== 'paused' || performance.now() < busyUntil) return false;
    const { input } = ctx; input.update(dt); ctx.modules.ui?.update(0, dt); // the menu still works, and may wake the picture
    if (Math.abs(input.lookX - looked[0]) + Math.abs(input.lookY - looked[1]) > 2e-4) wake();
    return performance.now() >= busyUntil;
  };
  const loop = now => {
    if (ctx.stopped) return; requestAnimationFrame(loop);
    const ms = now - last, dt = Math.min(Math.max(pace(ms) / 1000, 0.001), 0.1); last = now; if (resting(dt)) { ctx.adaptive.reset(); return; }
    if (!document.hidden) { ctx.adaptive.frame(ms); if (settings.autoQuality && settings.adaptive && ctx.state.mode === 'drive') learn?.(ms / 1000, ctx.adaptive.half ? 0 : pipe.scale, ctx.adaptive.gpu); } ctx.fps = ctx.adaptive.fps; looked[0] = ctx.input.lookX; looked[1] = ctx.input.lookY;
    timer?.begin(); try { tick(dt); } finally { timer?.end(); }
  };
  requestAnimationFrame(loop); window.__ready = true;
}

boot().catch(e => {
  console.error(e); window.__failed = String(e && e.stack || e);
  const t = document.getElementById('load-text'); if (t) t.textContent = 'The game could not start: ' + (e.message || e) + ' Try a current desktop browser with hardware acceleration turned on.';
});
