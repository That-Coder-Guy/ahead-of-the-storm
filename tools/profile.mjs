// Where a frame's time goes, on a real GPU.
//   node tools/profile.mjs [--q "tod=20.7&storm=9.656&speed=27"] [--seq "q1;;q2"] [--quality high] [--w 1600 --h 900]
//        [--gpu intel]      use another graphics card, by part of its name
//        [--frames 240]     frames measured per scene (GPU pass times are averages per frame at the live game's cadence)
//        [--draws exterior] also time every draw of one pass (exterior, rear, near, far, cabin, cockpit)
//        [--root dir]       profile another copy of the game, e.g. a worktree of an older commit
//        [--json file]      save the figures
//        [--eval "js"]      run in the page before measuring (window.__game is the context)
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, lockGpu, openGame, parseArgs } from './browser.mjs';

const args = parseArgs(), W = +(args.w || 1600), H = +(args.h || 900), N = +(args.frames || 240);
const SCENES = ['tod=20.7&storm=9.656&speed=29', 'tod=17&storm=3&speed=29', 'tod=13&storm=-1.5&speed=25', 'tod=23&storm=1&speed=25'];
const seq = (typeof args.seq === 'string' ? args.seq.split(';;') : args.q ? [args.q] : SCENES).map(q => `${q}&q=${args.quality || 'high'}`);

/** Runs in the page. */
async function measure(N, draws) {
  const c = window.__game, r = c.renderer, gl = r.getContext(), pipe = c.pipeline, px = new Uint8Array(4);
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), live = [], sums = new Map(), counts = new Map(); let open = null, on = false, one = '';
  const wait = () => new Promise(ok => setTimeout(ok, 0));
  c.test = false; // far shadows and the rear view at the live game's cadence
  const begin = k => { if (!on || open) return false; const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); open = { k, q }; return true; };
  const end = () => { gl.endQuery(ext.TIME_ELAPSED_EXT); live.push(open); open = null; };
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  const collect = async () => { gl.flush(); let bad = 0; for (const { k, q } of live) { for (let i = 0; i < 4000 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); i++) await wait(); add(sums, k, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } if (gl.getParameter(ext.GPU_DISJOINT_EXT)) bad = 1; live.length = 0; return bad; };
  const name = (scene, cam) => {
    const t = r.getRenderTarget(), size = t ? `${t.width}x${t.height}` : 'screen', m = scene.children.length === 1 && scene.children[0].material;
    if (scene === c.scene) return cam === c.camera ? 'exterior' : cam === pipe.rearCam ? 'rear view' : cam.right > 100 ? 'shadow far' : 'shadow near';
    if (scene === c.cockpit) return cam === c.camera ? 'cockpit' : 'shadow cabin';
    return `${m?.name || scene.name || 'unnamed'}${/bloom/.test(m?.name || '') ? '' : ' ' + size}`;
  };
  const render = r.render, cpu = new Map(); let busy = false, tris = new Map();
  r.render = function (scene, cam) {
    if (busy) return render.call(r, scene, cam); busy = true; const k = name(scene, cam), a = performance.now(), t0 = r.info.render.triangles, c0 = r.info.render.calls; const mine = one ? false : begin(k); if (one && k.includes(one)) hook(scene, k);
    try { return render.call(r, scene, cam); } finally { if (mine) end(); busy = false; if (on) { add(cpu, k, performance.now() - a); const t = tris.get(k) || [0, 0]; t[0] += r.info.render.triangles - t0; t[1] += r.info.render.calls - c0; tris.set(k, t); } }
  };
  const hooked = new Set();
  function hook(scene) { scene.traverse(o => { if (!o.material || hooked.has(o)) return; hooked.add(o); const b = o.onBeforeRender, a = o.onAfterRender; let mine = false; o.onBeforeRender = function (R, S, C, G, M, g) { b.call(o, R, S, C, G, M, g); if (one && name(S, C).includes(one)) mine = begin('· ' + (o.name || M.name || o.type)); }; o.onAfterRender = function (...x) { if (mine) { end(); mine = false; } a.apply(o, x); }; }); }

  const mods = new Map(); for (const [n, m] of Object.entries(c.modules)) if (m?.update) { const f = m.update; m.update = function (...a) { const t = performance.now(); try { return f.apply(m, a); } finally { if (on) add(mods, n, performance.now() - t); } }; }
  const pr = pipe.render; let pipeMs = 0; pipe.render = () => { const t = performance.now(); pr(); if (on) pipeMs += performance.now() - t; };
  const run = async (n, sync) => { const t = []; for (let k = 0; k < n; k++) { const a = performance.now(); c.tick(1 / 60); if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); if (k % 12 === 11) await wait(); } return t; };

  await run(60, true);
  // 1. whole frames, nothing instrumented
  const wall = (await run(N, true)).sort((a, b) => a - b), at = f => +wall[Math.floor((wall.length - 1) * f)].toFixed(2);
  // 2. main-thread time alone
  on = true; const solo = ext; let cpuMs = 0; const b0 = gl.beginQuery; gl.beginQuery = gl.endQuery = () => {}; { const cq = gl.createQuery; gl.createQuery = () => ({}); await wait(); for (let k = 0; k < N; k++) { const a = performance.now(); c.tick(1 / 60); cpuMs += performance.now() - a; if (k % 4 === 3) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); await wait(); } } delete gl.createQuery; void cq; } delete gl.beginQuery; delete gl.endQuery; void b0; void solo; live.length = 0; on = false;
  const heap = performance.memory?.usedJSHeapSize;
  const cpuBy = new Map(cpu), modBy = new Map(mods), pipeBy = pipeMs, triBy = new Map([...tris].map(([k, v]) => [k, [...v]])); cpu.clear();
  // 3. GPU time per pass
  let bad = 0; if (ext) for (let k = 0; k < N; k += 12) { on = true; for (let j = 0; j < 12; j++) c.tick(1 / 60); on = false; bad += await collect(); }
  const passes = [...sums].map(([k, v]) => ({ pass: k, gpu: +(v / N).toFixed(3), cpu: +((cpuBy.get(k) || 0) / N).toFixed(3), tris: Math.round((triBy.get(k)?.[0] || 0) / N), calls: +((triBy.get(k)?.[1] || 0) / N).toFixed(1) })).sort((a, b) => b.gpu - a.gpu);
  // 4. GPU time per draw of one pass
  let perDraw = null; if (ext && draws) { sums.clear(); one = draws; const n = Math.min(N, 60); for (let k = 0; k < n; k += 4) { on = true; for (let j = 0; j < 4; j++) c.tick(1 / 60); on = false; await collect(); } perDraw = [...sums].map(([k, v]) => ({ draw: k, gpu: +(v / n).toFixed(3) })).sort((a, b) => b.gpu - a.gpu); one = ''; }
  r.render = render; delete c.tick.x;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpuName: gl.getParameter(info.UNMASKED_RENDERER_WEBGL), size: [pipe.width, pipe.height], frame: { p50: at(0.5), p95: at(0.95), p99: at(0.99) }, gpuTotal: +passes.reduce((s, p) => s + p.gpu, 0).toFixed(2), cpuTotal: +(cpuMs / N).toFixed(2), cpuPipeline: +(pipeBy / N).toFixed(2), modules: Object.fromEntries([...modBy].map(([k, v]) => [k, +(v / N).toFixed(3)])), tris: passes.reduce((s, p) => s + p.tris, 0), calls: Math.round(passes.reduce((s, p) => s + p.calls, 0)), heapMB: heap && Math.round(heap / 1e6), disjoint: bad, passes, draws: perDraw };
}

const { server, port } = await startServer(0, args.root ? path.resolve(args.root) : undefined);
await lockGpu(args.gpu || 'fast');
const browser = await launch({ w: W, h: H, gpu: args.gpu, flags: ['--enable-precise-memory-info'] }), out = [];
try {
  for (const q of seq) {
    const { page, errors, ms } = await openGame(browser, port, q);
    if (args.eval) console.log('eval →', JSON.stringify(await page.evaluate(args.eval)));
    const r = await page.evaluate(`(${measure})(${N}, ${JSON.stringify(typeof args.draws === 'string' ? args.draws : '')})`); out.push({ q, load: ms, ...r });
    console.log(`\n■ ${q}   ${r.size.join('×')}   ${r.gpuName.replace(/^ANGLE \(|, D3D11.*/g, '').slice(0, 60)}   loaded in ${ms} ms${r.disjoint ? '   (timer was disturbed)' : ''}`);
    console.log(`  frame p50 ${r.frame.p50}  p95 ${r.frame.p95}  p99 ${r.frame.p99} ms   GPU ${r.gpuTotal} ms   main thread ${r.cpuTotal} ms (drawing ${r.cpuPipeline}; ${Object.entries(r.modules).map(([k, v]) => `${k} ${v}`).join(', ')})   ${(r.tris / 1e6).toFixed(2)} M triangles, ${r.calls} calls, heap ${r.heapMB} MB`);
    if (!args.brief) for (const p of r.passes) if (p.gpu > 0.004 || p.cpu > 0.02) console.log(`  ${p.pass.padEnd(34)} gpu ${p.gpu.toFixed(3).padStart(7)}  cpu ${p.cpu.toFixed(3).padStart(6)}  ${String(p.tris).padStart(8)} tris ${String(p.calls).padStart(6)} calls`);
    if (r.draws) for (const d of r.draws.slice(0, 40)) console.log(`    ${d.draw.padEnd(32)} gpu ${d.gpu.toFixed(3).padStart(7)}`);
    for (const e of errors) console.log('  ' + e.slice(0, 400));
    await page.close();
  }
} finally { await browser.close(); server.close(); }
if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(args.json, JSON.stringify(out, null, 1)); }
