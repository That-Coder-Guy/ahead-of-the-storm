// Where the loading time goes: the live game (no test mode) from navigation to ready, first visit and repeat visit.
//   node tools/load.mjs [--gpu intel] [--quality high] [--q "…"] [--runs 1] [--root dir] [--brief]
//        [--programs 15]   compile every shader program again in browsers without a shader cache, one at a time and all at once; list the slowest
//        [--repeat 1]      visits after the first          [--calls]  WebGL calls that blocked the page for more than 8 ms
//        [--timeline]      every program: asked for, ready
//        [--profile file]  also save a CPU profile of the last visit (open it in DevTools)
//        [--dump dir]      save the source of every program
//        [--eval "js"]     run in the page when it is ready
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, lockGpu, openGame, parseArgs } from './browser.mjs';

const args = parseArgs(), q = `${args.q || ''}${args.quality ? `&q=${args.quality}` : ''}`;

/** Runs in the page before anything else. */
function watch() {
  const L = window.__load = { phases: [], long: [], calls: [], programs: [], frames: [] }, P = WebGL2RenderingContext.prototype, src = new WeakMap(), of = new WeakMap(), now = () => performance.now();
  new PerformanceObserver(l => { for (const e of l.getEntries()) L.long.push([e.startTime, e.duration]); }).observe({ entryTypes: ['longtask'] });
  document.addEventListener('readystatechange', () => { if (document.readyState !== 'interactive') return; const t = document.getElementById('load-text'); L.phases.push([now(), t.textContent]); new MutationObserver(() => { if (L.phases.at(-1)?.[1] !== t.textContent) L.phases.push([now(), t.textContent]); }).observe(t, { childList: true, characterData: true, subtree: true }); });
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { const t = now(), r = o.apply(this, a), d = now() - t; f?.call(this, a, r, t); if (d > 8) L.calls.push([t, d, n, of.get(a[0])?.name || '']); return r; }; };
  for (const n of Object.getOwnPropertyNames(P)) if (typeof Object.getOwnPropertyDescriptor(P, n).value === 'function' && !['constructor', 'shaderSource', 'attachShader', 'linkProgram', 'deleteProgram'].includes(n)) wrap(n);
  wrap('shaderSource', ([s, text]) => src.set(s, text));
  wrap('attachShader', ([p, s]) => { if (!of.has(p)) of.set(p, { sh: [] }); of.get(p).sh.push(src.get(s)); });
  const open = new Set(); let ext;
  wrap('linkProgram', function ([p], r, t) { const e = of.get(p), text = e.sh.join('\0'); e.name = text.match(/#define SHADER_NAME (\S+)/)?.[1] || '"' + text.replace(/\s+/g, ' ').slice(-70, -20) + '"'; e.gl = this; e.p = p; e.at = t; e.size = text.length; ext ??= this.getExtension('KHR_parallel_shader_compile'); L.programs.push(e); open.add(e); });
  const forget = p => { for (const e of open) if (e.p === p) { e.done = now(); open.delete(e); } };
  const del = P.deleteProgram; P.deleteProgram = function (p) { forget(p); return del.call(this, p); };
  setInterval(() => { for (const e of open) if (ext && e.gl.getProgramParameter(e.p, ext.COMPLETION_STATUS_KHR)) { e.done = now(); open.delete(e); } }, 8);
  // not before the game is ready: a page that asks for frames waits for the graphics process, which would make loading look slower than it is
  const raf = n => { L.frames.push(n); requestAnimationFrame(raf); }, wait = setInterval(() => { if (document.body?.classList.contains('ready')) { clearInterval(wait); requestAnimationFrame(raf); } }, 20);
}

/** Runs in an empty page: every program compiled and linked by itself, or all requested at once. */
async function build(list, together) {
  const gl = document.createElement('canvas').getContext('webgl2'); for (const e of gl.getSupportedExtensions()) gl.getExtension(e); const out = [], t0 = performance.now(), pause = ms => new Promise(r => setTimeout(r, ms));
  for (const { name, sh } of list) {
    const t = performance.now(), p = gl.createProgram(); [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].forEach((k, i) => { const s = gl.createShader(k); gl.shaderSource(s, sh[i]); gl.compileShader(s); gl.attachShader(p, s); }); gl.linkProgram(p);
    if (together) { out.push(p); continue; } gl.getProgramParameter(p, gl.LINK_STATUS); out.push([name, performance.now() - t]); await pause(0);
  }
  if (!together) return out; const x = gl.getExtension('KHR_parallel_shader_compile'); while (!out.every(p => gl.getProgramParameter(p, x.COMPLETION_STATUS_KHR))) await pause(5); return performance.now() - t0;
}

const { server, port } = await startServer(0, args.root ? path.resolve(args.root) : undefined); await lockGpu(args.gpu || 'fast');
const ms = v => String(Math.round(v)).padStart(6), visits = ['first visit', ...Array(+(args.repeat ?? 1)).fill('repeat visit')]; let sources;
try {
  for (let run = 0; run < +(args.runs || 1); run++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storm-load-'));
    for (const [k, visit] of visits.entries()) {
      const browser = await launch({ gpu: args.gpu, flags: [`--user-data-dir=${dir}`] });
      try {
        let cdp; const start = async p => { if (args.profile && k === visits.length - 1) { cdp = await p.createCDPSession(); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); } };
        const { page, errors } = await openGame(browser, port, q, { test: false, before: `(${watch})()`, start });
        if (cdp) fs.writeFileSync(args.profile, JSON.stringify((await cdp.send('Profiler.stop')).profile)); if (args.eval) console.log('eval →', JSON.stringify(await page.evaluate(args.eval)));
        await new Promise(r => setTimeout(r, 5000));
        const r = await page.evaluate(() => { const L = window.__load; return { ...L, programs: L.programs.map(({ name, sh, at, done, size }) => ({ name, sh, at, done, size })), res: performance.getEntriesByType('resource').filter(e => /\/src\//.test(e.name)).reduce((m, e) => Math.max(m, e.responseEnd), 0), quality: __game.quality.name }; });
        const end = r.phases.find(p => p[1] === 'Ready')?.[0]; sources ??= r.programs;
        console.log(`\n■ ${visit} (${r.quality}): ready after ${Math.round(end)} ms, files in after ${Math.round(r.res)} ms, ${r.programs.length} programs (${new Set(r.programs.map(p => p.sh.join('\0'))).size} different), last one compiled at ${Math.round(Math.max(...r.programs.map(p => p.done || 0)))} ms`);
        if (!args.brief) r.phases.forEach(([t, text], i) => { const to = r.phases[i + 1]?.[0] ?? t; if (to > t) console.log(`  ${ms(t)} ${ms(to - t)} ms  ${text.padEnd(28)} blocked ${ms(r.long.reduce((s, [a, d]) => s + Math.max(0, Math.min(a + d, to) - Math.max(a, t)), 0))} ms, longest ${ms(Math.max(0, ...r.long.filter(l => l[0] >= t - 1 && l[0] < to).map(l => l[1])))}`); });
        const late = r.programs.filter(p => p.done - p.at > 250); if (visit !== 'first visit' && !args.brief) console.log(`  slow programs: ${late.map(p => `${p.name} ${Math.round(p.done - p.at)}`).join(', ')}`);
        if (args.timeline) for (const p of r.programs.filter(p => p.done).sort((a, b) => a.done - b.done || a.at - b.at)) console.log(`    ${ms(p.at)} to ${ms(p.done)} = ${ms(p.done - p.at)} ms  ${p.name}`);
        const twins = new Map(); for (const p of r.programs) { const k = p.sh.join('\0').replace(/#define SHADER_NAME .*/g, ''); twins.set(k, [...(twins.get(k) || []), p.name]); } for (const t of twins.values()) if (!args.brief && t.length > 1) console.log(`  compiled ${t.length} times: ${t.join(', ')}`);
        const f = r.frames.filter(t => t > end), p = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b), at = k => p[Math.floor((p.length - 1) * k)]?.toFixed(1);
        console.log(`  first 5 s after ready: ${p.length} frames, p50 ${at(0.5)}, p95 ${at(0.95)}, worst ${p.slice(-4).map(v => v.toFixed(0)).join(' ')} ms`);
        if (args.calls) for (const [t, d, n, name] of r.calls.filter(c => c[0] < end + 5000)) console.log(`    ${ms(t)} ${ms(d)} ms  ${n} ${name}`);
        for (const e of errors) console.log('  ' + e.slice(0, 400));
      } finally { await browser.close(); }
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (args.dump) { fs.mkdirSync(args.dump, { recursive: true }); sources.forEach((p, i) => fs.writeFileSync(path.join(args.dump, `${i}-${p.name.replace(/\W+/g, '_')}.glsl`), p.sh.join('\n// ---------------- fragment\n'))); }
  if (args.programs) {
    const uniq = [...new Map(sources.map(p => [p.sh.join('\0'), p])).values()], run = async together => { // a new browser each time: no cache of any kind
      const browser = await launch({ gpu: args.gpu, flags: ['--disable-gpu-shader-disk-cache', '--disable-gpu-program-cache'] }), page = await browser.newPage(); await page.goto(`http://127.0.0.1:${port}/tools/none`).catch(() => {});
      const r = await page.evaluate(`(${build})(${JSON.stringify(uniq.map(({ name, sh }) => ({ name, sh })))}, ${together})`); await browser.close(); return r;
    };
    const t = (await run(false)).map(([n, d], i) => ({ n, d, ...uniq[i] })).sort((a, b) => b.d - a.d);
    console.log(`\n■ ${t.length} programs one at a time: ${Math.round(t.reduce((s, x) => s + x.d, 0))} ms; all requested at once: ${Math.round(await run(true))} ms`);
    for (const x of t.slice(0, args.programs === true ? 25 : +args.programs)) console.log(`  ${ms(x.d)} ms  ${x.n.padEnd(26)} ${(x.size / 1000).toFixed(0)} kB, asked for at ${Math.round(x.at)}, done ${Math.round(x.done || 0)}`);
  }
} finally { server.close(); }
process.exit(0);
