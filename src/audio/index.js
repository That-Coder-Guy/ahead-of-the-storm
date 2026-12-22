// Sound for "Ahead of the storm": everything is synthesized. This file only deals with the browser: when a context may
// start, when it must sleep, and forwarding game events to the rig (rig.js), which does the work.
//
//   ctx.audio = { context, radioOn, toggleRadio(), blink, rig, start() }
//     blink: true while the turn-signal lamp should be lit (it follows the relay you hear)
import { bakeLibrary } from './library.js';
import { Rig } from './rig.js';
import { thunderNow } from './thunder.js';

/** Connect a rig to the game's event bus; returns a function that disconnects it. Shared with debug.js. */
export function attach(ctx, getRig) {
  const on = (name, f) => ctx.bus.on(name, ev => { const rig = getRig(); if (rig?.ready) f(rig, ev); });
  const off = ['lightning', 'wiper', 'impact', 'pass'].map(name => on(name, (rig, ev) => rig[name](ev || {}, ctx)));
  off.push(on('traffic:horn', (rig, ev) => rig.otherHorn(ev || {}, ctx)), on('shift', rig => rig.shift()), on('start', (rig, ev) => { if (!ev?.rolling) rig.startEngine(ctx.time); }));
  return () => off.forEach(f => f());
}

export async function create(ctx) {
  const lib = await bakeLibrary();
  thunderNow({ distance: 2500, type: 'CG', strokes: [{ t: 0, amp: 1 }], energy: 0.5, y0: 1200, seed: 1 }); // lets the JIT warm up, so the first strike does not hitch
  let startedAt = -1e9; ctx.bus.on('start', ev => { if (!ev?.rolling) startedAt = ctx.time; });
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac = null, rig = null, starting = false, dead = !AC, sleepAt = Infinity, radioOn = false;

  /** Needs a user gesture in real browsers. Resolves to true when sound is running; never throws. */
  async function start() {
    if (dead || starting) return false; starting = true;
    try {
      if (!ac) ac = new AC({ latencyHint: 'interactive' });
      if (ac.state !== 'running' && !document.hidden) ac.resume().catch(() => {});
      if (!rig) { rig = await new Rig(ac, lib).init(); if (radioOn) rig.setRadio(true); if (ctx.time - startedAt < 2) rig.startEngine(ctx.time); } // the click that starts the drive also wakes the sound
      return ac.state === 'running';
    } catch { dead = !rig; return false; } finally { starting = false; } // no sound card, blocked, …: the game goes on silently
  }
  const sleep = () => { if (ac?.state === 'running') ac.suspend().catch(() => {}); };
  const wake = () => { if (ac && ac.state !== 'running' && !document.hidden) ac.resume().catch(() => {}); };

  ctx.audio = {
    get context() { return ac; }, get rig() { return rig; }, get radioOn() { return radioOn; },
    get blink() { return !!ctx.car.signal && (rig?.ready && ac.state === 'running' ? rig.blink : Math.sin(ctx.time * Math.PI * 2 * 1.45) > 0); },
    toggleRadio() { radioOn = !radioOn; if (rig?.ready) rig.setRadio(radioOn); ctx.bus.emit('radio', radioOn); return radioOn; },
    start,
  };

  const gesture = () => { if (navigator.userActivation && !navigator.userActivation.isActive) return; if (!rig) start(); else if (ctx.state.mode !== 'paused') wake(); };
  for (const e of ['pointerdown', 'pointerup', 'keydown', 'touchend']) addEventListener(e, gesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep(); else if (ctx.state.mode !== 'paused') wake(); });
  ctx.bus.on('mode', ({ mode }) => { if (mode === 'paused') sleepAt = performance.now() + 450; else { sleepAt = Infinity; wake(); } }); // the fade needs a moment before the clock stops
  attach(ctx, () => rig);

  return {
    update(simDt) {
      if (!rig?.ready) return; if (performance.now() > sleepAt) { sleepAt = Infinity; sleep(); }
      if (ac.state === 'running') rig.update(ctx, simDt);
    },
  };
}
