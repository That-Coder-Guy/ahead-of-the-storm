// Headless screenshot / probe tool (real GPU through Edge).
//   node tools/shot.mjs --out shots/a.png --q "tod=18.5&storm=12&only=sky,ground" [--w 1600 --h 900]
//        [--settle 60]           frames to render after load before the shot
//        [--eval "js expr"]      evaluated in page after settling (may be async; window.__game is the ctx); result printed
//        [--after 30]            frames to render after --eval before the shot
//        [--seq "q1;;q2;;q3"]    several query strings in one browser → out-0.png, out-1.png ...
//        [--perf]                print frame timing (ms) measured with gl.finish()
// Prints every console error/warning and page error. Exits 1 if the page never became ready or threw.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { THREE_DIR } from './browser.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) { const n = process.argv[i + 1]; if (n === undefined || n.startsWith('--')) args[a.slice(2)] = true; else { args[a.slice(2)] = n; i++; } }
}
const W = +(args.w || 1600), H = +(args.h || 900);
const { server, port } = await startServer(0);
const browser = await puppeteer.launch({
  executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H },
  protocolTimeout: 300000,
});
let bad = false;
const seq = typeof args.seq === 'string' ? args.seq.split(';;') : [args.q || ''];
try {
  for (let i = 0; i < seq.length; i++) {
    const page = await browser.newPage();
    const seen = new Map();
    page.on('console', m => { const t = m.type(); if (!(t === 'error' || t === 'warn' || args.verbose)) return; const k = m.text().replace(/0x[0-9a-f]+/g, ''), n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n === 1) console.log(`[${t}]`, m.text().slice(0, 6000)); else if (n === 10) console.log(`[${t}] (repeating) `, m.text().slice(0, 120)); });
    page.on('pageerror', e => { bad = true; console.log('[pageerror]', e.stack || e.message); });
    await page.setRequestInterception(true);
    page.on('request', r => {
      const m = r.url().match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/(.*)$/);
      if (m) {
        const f = path.join(THREE_DIR, m[1]);
        if (fs.existsSync(f)) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) });
      }
      r.continue();
    });
    const t0 = Date.now();
    const q = seq[i];
    await page.goto(`http://127.0.0.1:${port}/index.html?test=1&${q}`, { waitUntil: 'domcontentloaded' });
    try {
      await page.waitForFunction('window.__ready === true || window.__failed', { timeout: 240000, polling: 100 });
    } catch { bad = true; console.log('TIMEOUT waiting for ready'); }
    const failed = await page.evaluate('window.__failed || null');
    if (failed) { bad = true; console.log('FAILED:', failed); }
    console.log(`#${i} "${q}" ready in ${Date.now() - t0} ms`);
    if (!failed) {
      await page.evaluate(n => window.__frames(n), +(args.settle || 60));
      if (args.eval) console.log('eval →', JSON.stringify(await page.evaluate(args.eval), null, 1));
      if (args.after || args.eval) await page.evaluate(n => window.__frames(n), +(args.after || 5));
      if (args.perf) console.log('perf →', JSON.stringify(await page.evaluate(() => window.__perf(60))));
    }
    if (args.out) {
      const out = seq.length > 1 ? args.out.replace(/\.png$/, `-${i}.png`) : args.out;
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      await page.screenshot({ path: out });
      console.log('saved', path.resolve(out));
    }
    await page.close();
  }
} catch (e) { bad = true; console.log('TOOL ERROR', e.message); }
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
