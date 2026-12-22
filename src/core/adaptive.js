// Adaptive resolution: trades pixels for frame rate, ignores hitches, and climbs back when there is room again.

const SLOW = 21.5, PACED = 18.6;        // ms: worse than ~47 fps for a while → fewer pixels; a steady 60 Hz counts as good
const DOWN = 0.87, FLOOR = 0.5, WINDOW = 90;

export function createAdaptive({ getScale, setScale, enabled, onStruggle }) {
  const ring = new Float32Array(WINDOW), sorted = new Float32Array(WINDOW);
  let n = 0, i = 0, skip = 4, clock = 0, nextLook = 0, slowFor = 0, goodFor = 0, wait = 5, probing = 0, before = 0, locked = 0, frames = 0;
  const clear = (skipFrames = 3) => { n = i = 0; skip = skipFrames; slowFor = goodFor = 0; };
  const at = q => sorted[Math.min(n - 1, Math.floor(n * q))];
  const change = s => { setScale(s); clear(4); };
  const api = {
    fps: 60, struggling: false,
    /** forget the past: after a resize, a pause in rendering or a tab switch */
    reset: () => clear(4),
    get state() { return { scale: getScale(), median: n ? at(0.5) : 0, samples: n, wait, locked, struggling: api.struggling }; },
    /** ms since the previous frame */
    frame(ms) {
      if (skip > 0) { skip--; return; }
      ring[i] = Math.min(ms, 400); i = (i + 1) % WINDOW; n = Math.min(n + 1, WINDOW); clock += ms / 1000; frames++;
      if (clock < nextLook) return; const span = Math.max(0.5, clock - nextLook + 0.5); nextLook = clock + 0.5;
      if (n < 8) return;
      sorted.set(ring.subarray(0, n)); sorted.subarray(0, n).sort(); const median = at(0.5), p75 = at(0.75); api.fps = 1000 / median;
      if (!enabled()) return;
      const s = getScale(); if ((locked -= span) > 0) return;
      // hopeless from the very first frames: no point in walking down the stairs
      if (frames < 40 && median > 100 && s > FLOOR) { before = median; change(FLOOR); return; }
      // the median says the load is real; a handful of hitches cannot move it
      const slow = median > SLOW || (p75 > SLOW * 1.25 && median > PACED);
      slowFor = slow ? slowFor + span : 0; goodFor = !slow && p75 < PACED * 1.06 ? goodFor + span : 0;
      if (slowFor >= 1.5) {
        if (probing) { probing = 0; wait = Math.min(wait * 2, 90); change(Math.max(FLOOR, s * DOWN)); return; } // that step up was too much: stay away from it for longer
        if (s > FLOOR + 1e-3) { if (!before) before = median; change(Math.max(FLOOR, s * (median > 45 ? 0.7 : DOWN))); return; }
        // At the floor and still slow. If fewer pixels did not help, the pixels were not the problem (slow CPU, 30 Hz screen).
        if (slowFor >= 4) { const helped = before && median < before * 0.9; if (!api.struggling) { api.struggling = true; onStruggle?.(median); } if (!helped && before) { locked = 60; before = 0; change(1); } }
      } else if (goodFor >= (probing ? 6 : wait)) {
        if (probing) { probing = 0; wait = Math.max(5, wait * 0.6); goodFor = 0; if (s >= 1) before = 0; }
        else if (s < 1) { probing = s; change(Math.min(1, s / DOWN)); }
        api.struggling = false;
      }
    },
  };
  return api;
}
