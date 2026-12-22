// Test bench, never loaded by the game. In the page (test mode):  import('/src/audio/debug.js').then(m => m.record({...}))
// Plays the real game loop against an OfflineAudioContext, one 60 Hz step at a time; returns 16-bit stereo PCM as base64
// plus timing and the count of non-finite samples.
import { bakeLibrary } from './library.js';
import { Rig } from './rig.js';
import { attach } from './index.js';

/** script(ctx, t, rig) runs before every frame (function or its source text); solo: names of the buses to keep */
export async function record({ seconds = 8, script = null, solo = null, rate = 48000, worklet = true, radio = false, settle = 0 } = {}) {
  const ctx = window.__game, oc = new OfflineAudioContext(2, Math.round(seconds * rate), rate);
  const rig = await new Rig(oc, await bakeLibrary()).init({ worklet }), detach = attach(ctx, () => rig); ctx.settings.volume = 1;
  if (typeof script === 'string') script = (0, eval)('(' + script + ')');
  for (let i = 0; i < settle * 60; i++) ctx.tick(1 / 60, false);
  if (solo) for (const k in rig.bus) if (!solo.includes(k)) rig.bus[k].disconnect(); if (radio) rig.setRadio(true);

  const ms = [];
  const frame = k => { if (script) script(ctx, k / 60, rig); ctx.tick(1 / 60, false); const a = performance.now(); rig.update(ctx, 1 / 60); ms.push(performance.now() - a); };
  frame(0); for (let k = 1; k < seconds * 60; k++) oc.suspend(k / 60).then(() => { try { frame(k); } catch (e) { console.error('audio debug', e); } oc.resume(); });
  const t0 = performance.now(), b = await oc.startRendering(), renderMs = Math.round(performance.now() - t0); detach(); rig.dispose();

  const n = b.length, L = b.getChannelData(0), R = b.getChannelData(1), pcm = new Int16Array(n * 2); let bad = 0;
  for (let i = 0; i < n; i++) { if (!Number.isFinite(L[i] + R[i])) bad++; pcm[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const bytes = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  ms.sort((a, b) => a - b); return { mode: rig.mode, rate, bad, updateMs: +(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(4), p99Ms: +ms[ms.length * 0.99 | 0].toFixed(2), worstMs: +ms[ms.length - 1].toFixed(2), renderMs, pcm: btoa(s) };
}
