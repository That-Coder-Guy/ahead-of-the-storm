// Shared by the other tools: command line, a real-GPU Edge or Chrome, and pages that load three.js from node_modules.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

let up = path.dirname(fileURLToPath(import.meta.url)); while (!fs.existsSync(path.join(up, 'node_modules/three')) && path.dirname(up) !== up) up = path.dirname(up);
export const THREE_DIR = path.join(up, 'node_modules/three');

/** One measurement at a time per graphics card, across processes. */
export async function lockGpu(name = 'fast') {
  const dir = path.join(os.tmpdir(), `storm-gpu-${name}.lock`), pid = path.join(dir, 'pid');
  for (;;) {
    try { fs.mkdirSync(dir); fs.writeFileSync(pid, String(process.pid)); break; } catch { /* taken */ }
    try { process.kill(+fs.readFileSync(pid, 'utf8'), 0); } catch (e) { let age = 0; try { age = Date.now() - fs.statSync(dir).mtimeMs; } catch { /* gone */ } if (e.code !== 'EPERM' && age > 2000) fs.rmSync(dir, { recursive: true, force: true }); }
    await new Promise(r => setTimeout(r, 400));
  }
  const free = () => { try { if (fs.readFileSync(pid, 'utf8') === String(process.pid)) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* gone */ } };
  process.on('exit', free); return free;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (!a.startsWith('--')) { args._.push(a); continue; }
    const n = argv[i + 1]; if (n === undefined || n.startsWith('--')) args[a.slice(2)] = true; else { args[a.slice(2)] = n; i++; }
  }
  return args;
}

/** LUID of the first graphics card whose name matches, for Chromium's --use-adapter-luid (Windows only). */
function adapterLuid(match) {
  const ps = "Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\DirectX' | ForEach-Object { $p = Get-ItemProperty $_.PSPath; \"$($p.AdapterLuid)|$($p.Description)\" }";
  const line = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).split(/\r?\n/).find(l => new RegExp(match, 'i').test(l));
  if (!line) throw new Error(`no graphics card matches "${match}"`);
  const v = BigInt(line.split('|')[0]); return `${v >> 32n},${v & 0xffffffffn}`;
}

/** gpu: undefined = the fastest card, otherwise part of a card's name, e.g. "intel". */
export async function launch({ w = 1600, h = 900, gpu, flags = [] } = {}) {
  return puppeteer.launch({
    executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, protocolTimeout: 900000, defaultViewport: { width: w, height: h },
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${w},${h}`,
      gpu ? `--use-adapter-luid=${adapterLuid(gpu)}` : '--force_high_performance_gpu', ...flags],
  });
}

/** Answers requests for three.js on the CDN from node_modules. Only those are stopped: with every request stopped, modules that a worker imports from its own memory (props/apart.js) sometimes never arrive. */
export async function localThree(page) {
  const cdp = await page.createCDPSession(), base = 'https://cdn.jsdelivr.net/npm/three@';
  cdp.on('Fetch.requestPaused', ({ requestId, request: { url } }) => {
    const f = path.join(THREE_DIR, url.slice(base.length).replace(/^[\d.]+\//, '')), done = fs.existsSync(f) ? cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }, { name: 'access-control-allow-origin', value: '*' }], body: fs.readFileSync(f).toString('base64') }) : cdp.send('Fetch.continueRequest', { requestId });
    done.catch(() => {}); // the page may be gone
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: base + '*' }] });
}

/** Opens the game in test mode with the given query string and waits for it. Returns { page, errors, ms }. */
export async function openGame(browser, port, query, { test = true, before, start } = {}) {
  const page = await browser.newPage(), errors = [], seen = new Set();
  page.on('console', m => { const t = m.type(); if (t !== 'error' && t !== 'warn') return; const k = m.text().replace(/0x[0-9a-f]+/g, ''); if (!seen.has(k)) { seen.add(k); errors.push(`[${t}] ${m.text().slice(0, 1500)}`); } });
  page.on('pageerror', e => errors.push(`[pageerror] ${e.stack || e.message}`));
  await localThree(page);
  if (before) await page.evaluateOnNewDocument(before); await start?.(page);
  const t0 = Date.now(); await page.goto(`http://127.0.0.1:${port}/index.html?${test ? 'test=1&' : ''}${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.__ready === true || window.__failed', { timeout: 600000, polling: 50 });
  const failed = await page.evaluate('window.__failed || null'); if (failed) throw new Error(failed);
  return { page, errors, ms: Date.now() - t0 };
}
