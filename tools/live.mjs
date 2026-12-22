// The live loop (no test mode) on autopilot: frame pacing, main-thread time, garbage and what the resolution controller does.
//   node tools/live.mjs [--q "tod=20.7&storm=9.656"] [--quality high] [--gpu intel] [--seconds 20] [--mode drive|menu|paused] [--trace] [--root dir]
//        --trace   print resolution scale @ median frame time / GPU time every half second
//        --top 30  main-thread self time by function (sampled; run without it for the frame figures)
//        --alloc 30  bytes allocated by function (sampled, collected ones included)
//        --eval js run in the page before measuring
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, lockGpu, openGame, parseArgs } from './browser.mjs';

const args = parseArgs(), secs = +(args.seconds || 20), mode = args.mode || 'drive';
const { server, port } = await startServer(0, args.root ? path.resolve(args.root) : undefined); await lockGpu(args.gpu || 'fast');
const browser = await launch({ gpu: args.gpu, w: +(args.w || 1600), h: +(args.h || 900), flags: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  const { page, errors, ms } = await openGame(browser, port, `${args.q || ''}${args.quality ? `&q=${args.quality}` : ''}`, { test: false });
  await page.evaluate(mode => {
    const g = window.__game, L = window.__live = { t: [], cpu: [], draws: 0, trace: [], heap: [] };
    if (mode !== 'menu') { g.startDrive(); g.car.autopilot = true; g.car.cruise = 29; g.bus.emit('autopilot', true); g.car.autopilot = true; }
    if (mode === 'paused') g.setMode('paused');
    let last = 0; const raf = n => { if (last) L.t.push(n - last); last = n; requestAnimationFrame(raf); }; requestAnimationFrame(raf);
    const r = g.pipeline.render; g.pipeline.render = (...a) => { L.draws++; return r(...a); };
    const native = window.requestAnimationFrame; window.requestAnimationFrame = f => native.call(window, f === raf ? f : n => { const a = performance.now(); f(n); L.cpu.push(performance.now() - a); }); // main.js asks again every frame, so its loop is caught from the next frame on
    setInterval(() => { L.trace.push([performance.now(), g.pipeline.scale, g.adaptive?.state.median, g.adaptive?.state.gpu]); L.heap.push(performance.memory.usedJSHeapSize); }, 500);
  }, mode);
  if (args.eval) console.log('eval →', JSON.stringify(await page.evaluate(args.eval)));
  const cdp = await page.createCDPSession(); if (args.alloc) await cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  if (args.top) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  await new Promise(r => setTimeout(r, secs * 1000));
  const profile = args.top && (await cdp.send('Profiler.stop')).profile, heap = args.alloc && (await cdp.send('HeapProfiler.stopSampling')).profile;
  const r = await page.evaluate(() => { const g = window.__game, L = window.__live; return { ...L, size: [g.pipeline.width, g.pipeline.height], quality: g.quality.name, state: g.adaptive.state, speed: g.car.speed }; });
  const line = a => { const p = [...a].sort((x, y) => x - y), at = k => p[Math.floor((p.length - 1) * k)]?.toFixed(2); return `p50 ${at(0.5)}  p95 ${at(0.95)}  p99 ${at(0.99)}  max ${at(1)} ms`; };
  let grown = 0, gc = 0; for (let i = 1; i < r.heap.length; i++) { const d = r.heap[i] - r.heap[i - 1]; if (d > 0) grown += d; else if (d < -2e5) gc++; }
  console.log(`■ ${args.q || 'defaults'}  ${r.quality}  ${mode}  loaded in ${ms} ms, now ${r.size.join('×')} (scale ${r.state.scale.toFixed(2)}), ${r.speed.toFixed(1)} m/s`);
  console.log(`  frames  ${line(r.t)}  (${r.t.length} in ${secs} s, ${r.draws} drawn)`); console.log(`  script  ${line(r.cpu)}  total ${(r.cpu.reduce((a, b) => a + b, 0) / secs / 10).toFixed(1)}% of the main thread`);
  console.log(`  garbage ${(grown / 1e6 / secs * 60).toFixed(0)} MB a minute, ${gc} collections seen, heap ${(Math.min(...r.heap) / 1e6).toFixed(0)}–${(Math.max(...r.heap) / 1e6).toFixed(0)} MB`);
  if (args.trace) console.log('  ' + r.trace.map(([, s, m, g]) => `${s.toFixed(2)}@${m?.toFixed(0)}/${g?.toFixed(0)}`).join(' '));
  const where = f => `${f.functionName || '(anonymous)'}  ${f.url.split('/').slice(-2).join('/').slice(-40)}:${f.lineNumber + 1}:${f.columnNumber + 1}`, list = (by, n, unit) => { for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, n)) console.log(`  ${(v / r.t.length).toFixed(4)} ${unit}/frame  ${k}`); };
  if (heap) { const by = new Map(); (function walk(n, up) { const k = where(n.callFrame) + (n.callFrame.url || !up ? '' : `  ← ${up.functionName || '(anonymous)'} ${up.url.split('/').slice(-2).join('/')}`); by.set(k, (by.get(k) || 0) + n.selfSize / 1000); n.children.forEach(c => walk(c, n.callFrame)); })(heap.head); list(by, +args.alloc, 'kB'); }
  if (profile) {
    const by = new Map(), N = new Map(profile.nodes.map(n => [n.id, n])); profile.samples.forEach((s, i) => { const k = where(N.get(s).callFrame); by.set(k, (by.get(k) || 0) + profile.timeDeltas[i] / 1000); });
    list(by, +args.top, 'ms');
  }
  for (const e of errors) console.log('  ' + e.slice(0, 400));
} finally { await browser.close(); server.close(); }
process.exit(0);
