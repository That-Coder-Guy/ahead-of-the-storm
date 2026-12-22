// Plays the real game (no test mode): menu → start → drive with keys → settings mid-drive → resume. Reports errors, 404s, frame pacing, memory.
//   node tools/smoke.mjs [seconds] [url of a hosted copy]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { startServer } from './serve.mjs';
const secs = +(process.argv[2] || 30); fs.mkdirSync('shots/smoke', { recursive: true });
const { server, port } = await startServer(0), url = process.argv[3] || `http://127.0.0.1:${port}/`;
const b = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--window-size=1600,900'], defaultViewport: { width: 1600, height: 900 }, protocolTimeout: 300000 });
const p = await b.newPage(); const log = [];
p.on('console', m => { if (['error', 'warn'].includes(m.type())) log.push(`[${m.type()}] ${m.text().slice(0, 400)}`); }); p.on('pageerror', e => log.push('[pageerror] ' + (e.stack || e.message)));
p.on('response', r => { if (r.status() >= 400) log.push(`[${r.status()}] ${r.url()}`); }); p.on('requestfailed', r => log.push(`[failed] ${r.url()} ${r.failure()?.errorText}`));
const wait = ms => new Promise(r => setTimeout(r, ms)); const ev = s => p.evaluate(s); const shot = n => p.screenshot({ path: `shots/smoke/${n}.png` });
const t0 = Date.now(); await p.goto(url); await p.waitForFunction('window.__ready || window.__failed', { timeout: 120000 });
console.log('ready', Date.now() - t0, 'ms', await ev('window.__failed || "ok"')); await wait(2500); await shot('1-menu');
const click = t => p.evaluate(t => { const e = [...document.querySelectorAll('button')].find(b => b.offsetParent && b.textContent.trim().startsWith(t)); if (!e) return false; e.click(); return true; }, t);
const state = () => ev('(()=>{const g=__game,c=g.car;return {mode:g.state.mode,mph:+(c.speed*2.237).toFixed(1),km:+(g.storm.distance/1000).toFixed(2),t:+g.state.time.toFixed(3),off:c.offroad,rain:+g.storm.rain.toFixed(2),scale:g.pipeline.scale,auto:c.autopilot,q:g.quality.name,mem:g.renderer.info.memory,heapMB:Math.round(performance.memory.usedJSHeapSize/1e6)}})()');
console.log('start clicked', await click('Start driving')); await wait(1500);
await ev(`window.__ft=[];(()=>{let l=performance.now();const f=n=>{__ft.push(n-l);l=n;requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
await p.keyboard.down('KeyW'); await wait(5000); await shot('2-drive'); await p.keyboard.up('KeyW'); console.log('after W', JSON.stringify(await state()));
await p.keyboard.press('KeyP'); await wait(secs * 1000); console.log('autopilot', JSON.stringify(await state())); await shot('3-later');
const ft = await ev('__ft.slice(30)'); ft.sort((a, b) => a - b); console.log('frame ms p50/p95/p99/max', [0.5, 0.95, 0.99, 1].map(q => ft[Math.min(ft.length - 1, ft.length * q | 0)].toFixed(1)).join(' / '), 'frames', ft.length);
await p.keyboard.press('Escape'); await wait(700); console.log('esc', JSON.stringify(await state())); await shot('4-pause');
await ev('__game.applySettings({timeOfDay: 17, stormKm: 1})'); await wait(1200); await shot('5-changed'); console.log('changed', JSON.stringify(await state()));
console.log('resume clicked', await click('Resume')); await p.keyboard.press('KeyP'); await wait(25000); await shot('6-gust'); console.log('gust', JSON.stringify(await state()));
await wait(35000); await shot('7-rain'); console.log('rain', JSON.stringify(await state()), 'lane u', await ev('import(new URL("src/core/world.js", document.baseURI).href).then(w=>+(__game.car.x-w.roadX(__game.car.z)).toFixed(2))'));
console.log(log.length ? [...new Set(log)].join('\n') : 'no console errors, warnings or failed requests');
await b.close(); server.close(); process.exit(0);
