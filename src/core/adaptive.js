// Frame pacing: steady time steps, GPU time per frame, and a resolution that follows what the graphics card can do.

/** Turns the time between two frames into the time step of the simulation. Screens refresh evenly, but the times browsers
    report wobble by up to a millisecond, which shows as judder at speed: snap to whole refreshes and pay the rest back slowly. */
export function createPacer() {
  let period = 1000 / 60, owed = 0, odd = 0;
  return ms => {
    const n = Math.max(1, Math.round(ms / period)), off = ms - n * period;
    if (n > 4 || Math.abs(off) > 1.2) { if (++odd > 12 && ms > 3 && ms < 45) { period = ms; odd = 0; } const out = ms + owed; owed = 0; return out; }
    odd = 0; period += off / n * 0.04; owed += ms - n * period; const pay = owed * 0.08; owed -= pay; return n * period + pay;
  };
}

/** GPU milliseconds of a frame, sampled now and then without waiting, or null where the browser does not tell. */
export function createGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return null;
  let query = null, open = false, stale = false;
  return {
    begin() { if (query || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return; query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); open = true; stale = false; },
    end() { if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); open = false; } },
    /** a finished measurement, or 0 */
    read() {
      if (!query || open || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return 0;
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, bad = stale || gl.getParameter(ext.GPU_DISJOINT_EXT); gl.deleteQuery(query); query = null; return bad ? 0 : ms;
    },
    /** the measurement under way belongs to an old picture size */
    drop() { stale = true; },
  };
}

// In refreshes of a 55 to 60 Hz screen: an average frame longer than late is not steady. GPU time a new size is meant to take: aim (going
// down) or climb (going up), the browser needs the rest; below busy pixels are not to blame.
// HALF is for cards that cannot draw 60 a second even at the floor: they would show every other refresh anyway, so spend that on pixels.
const FULL = { aim: 0.87, climb: 0.75, busy: 0.78, late: 1.115 }, HALF = { aim: 1.6, climb: 1.44, busy: 1.53, late: 2.23 }, HOPELESS = 1.05;
const FLOOR = 0.5, STEP = 0.87, FIXED = 0.3, WINDOW = 90; // FIXED: share of the time at full size that no picture size changes, until measured

/**
 * Trades pixels for frame rate. Each change of size is a small jolt (the clouds gather anew), so there should be few: the first
 * step goes straight to the size that should fit, later ones only when the weather has changed the load. Hitches are ignored.
 * timer: see createGpuTimer; without one the time between frames has to do, and climbing back is trial and error.
 */
export function createAdaptive({ getScale, setScale, enabled, onStruggle, timer = null }) {
  const ring = new Float32Array(WINDOW), sorted = new Float32Array(WINDOW), cost = new Float32Array(9), costSorted = new Float32Array(9);
  let n = 0, i = 0, skip = 10, clock = 0, nextLook = 0, slowFor = 0, goodFor = 0, since = 0, wait = 4, tried = false, before = 0, locked = 0, m = 0, j = 0, seen = null, share = FIXED, rate = FULL, lid = 9, lidUntil = 0, lidFor = 30, from = 0, own = 0; // lid: a size that was tried from another one and too much
  const clear = (skipFrames = 3) => { n = i = m = j = 0; skip = skipFrames; slowFor = goodFor = 0; since = clock; nextLook = clock + 0.4; timer?.drop(); };
  const at = q => sorted[Math.min(n - 1, Math.floor(n * q))];
  const change = s => { setScale(s); clear(4); };
  /** the part of g ms measured at scale s that does not go with the pixels */
  const fixed = (g, s) => g * share / (share + (1 - share) * s * s);
  /** GPU ms at another scale */
  const predict = (g, s, to) => { const f = fixed(g, s); return f + (g - f) * (to * to) / (s * s); };
  const fit = (g, s, ms) => { const f = fixed(g, s), to = s * Math.sqrt(Math.max(0.05, (ms - f) / (g - f))); return to > 0.96 ? 1 : Math.max(FLOOR, to); };
  const api = {
    fps: 60, struggling: false,
    /** settled for every other refresh, with more pixels in return */
    get half() { return rate === HALF; },
    /** forget the past: after a resize, a pause in rendering or a tab switch */
    reset: () => { clear(4); seen = null; },
    get state() { return { scale: getScale(), half: api.half, median: n ? at(0.5) : 0, gpu: api.gpu, samples: n, wait, locked, struggling: api.struggling }; },
    gpu: 0,                              // GPU ms at the current size, 0 while unknown
    /** ms since the previous frame */
    frame(ms) {
      const g0 = timer?.read(); if (skip > 0) { skip--; return; }
      if (g0) { cost[j] = g0; j = (j + 1) % 9; m = Math.min(m + 1, 9); }
      ring[i] = Math.min(ms, 400); i = (i + 1) % WINDOW; n = Math.min(n + 1, WINDOW); clock += ms / 1000;
      if (clock < nextLook) return; const span = Math.max(0.4, clock - nextLook + 0.4); nextLook = clock + 0.4;
      if (n < 6) return;
      sorted.set(ring.subarray(0, n)); sorted.subarray(0, n).sort(); const median = at(0.5); api.fps = 1000 / median;
      let mean = 0, k = 0; for (; k < n * 0.95; k++) mean += sorted[k]; mean /= k; // without the worst few: a hitch says nothing about the load
      costSorted.set(cost.subarray(0, m)); costSorted.subarray(0, m).sort(); api.gpu = m > 2 || (m && costSorted[0] > 30) ? costSorted[m >> 2] : 0; // a low one: a frame interrupted by others takes longer, never shorter
      if (!enabled()) return;
      const s = getScale(), g = api.gpu || (timer && clock - since < 2 ? 0 : median); if ((locked -= span) > 0 || !g) return;
      const quick = at(0.1), odd = median > 21.5 ? median / 2 : median, beat = quick / Math.round(quick / 17.3), screen = Math.max(own = quick < own * 0.9 ? 0 : own, beat > 16 && beat < 18.6 ? Math.max(16.7, beat) : (odd > 12.9 && odd < 14.1) || (odd > 10.9 && odd < 11.5) ? odd : 16.7); // ms between refreshes, also when only every other one is met
      if (seen && Math.abs(seen.s - s) > 0.05) { const b = (seen.g - g) / (seen.s * seen.s - s * s), f = g - b * s * s; if (b > 0 && (g > rate.busy * screen || api.gpu)) share = Math.max(0.1, Math.min(0.8, f / (f + b))); seen = null; } // two sizes measured: now the share is known
      const slow = mean > rate.late * screen && g > rate.busy * screen; slowFor = slow ? slowFor + span : 0; goodFor = !slow && mean < rate.late * screen ? goodFor + span : 0;
      // quick to react in the first seconds; a size that has done well for a while is not given up for a short disturbance, least of all when the GPU should be in time
      if (slowFor > (g < rate.aim * screen ? 5 : (mean > 34 ? 0.4 : 1.2) * (clock - since > 6 ? 2.5 : 1))) {
        let back = 0; if (tried) { tried = false; wait = Math.min(wait * 2, 120); back = from; lid = s; lidUntil = clock + lidFor; lidFor = Math.min(lidFor * 2, 600); } // that step up was too much: stay away from it for longer
        const down = to => { before ||= median; seen = { s, g }; change(to); };
        if (rate === FULL && api.gpu && predict(g, s, FLOOR) > (s > FLOOR ? HOPELESS : FULL.aim) * screen && fit(g, s, HALF.aim * screen) > FLOOR && median > 24) { rate = HALF; down(fit(g, s, HALF.aim * screen)); onStruggle?.(median); return; }
        if (s > FLOOR + 1e-3) { down(back && back < s ? back : Math.min(fit(g, s, rate.aim * screen), Math.max(FLOOR, s * 0.94))); return; }
        // At the floor and still slow. If fewer pixels did not help, the pixels were not the problem (slow CPU, 30 Hz screen).
        if (slowFor >= 4) { const helped = before && median < before * 0.9; if (!api.struggling) { api.struggling = true; onStruggle?.(median); } if (!helped && before) { own = quick; locked = 60; before = 0; change(1); } }
      } else if (goodFor >= (tried ? 6 : wait)) {
        api.struggling = false; if (tried) { tried = false; wait = Math.max(4, wait * 0.6); goodFor = 0; if (s >= 1) before = 0; return; }
        if (api.half && predict(g, s, FLOOR) < FULL.climb * screen) { rate = FULL; tried = true; from = 0; seen = { s, g }; change(Math.min(s, fit(g, s, FULL.climb * screen))); return; } // the load is gone
        if (s >= 1) return;
        // up: with a clock on the GPU to the size that will fit. Blindly, or when its time looks like the whole frame (it was waiting, not working), one careful step
        const to = api.gpu ? fit(g, s, rate.climb * screen) : 0, next = Math.min(1, s / STEP);
        if (to > s * 1.05) { tried = true; from = s; seen = { s, g }; change(to); }
        else if ((next < lid * 0.99 || clock > lidUntil) && (!api.gpu || (g > median * 0.96 && goodFor >= wait * 3))) { tried = true; from = s; seen = { s, g }; change(next); }
      }
    },
  };
  return api;
}
