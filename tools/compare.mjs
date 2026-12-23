// Did a change alter the picture? Renders the same moments in two copies of the game and measures the difference.
//   git worktree add --detach ../base main
//   node tools/compare.mjs --base ../base [--quality high] [--only storm,night] [--scale 1] [--w 1600 --h 900] [--gpu intel]
//        [--extra "tod=8&storm=2;;…"]   more scenes            [--out shots/compare]   where the pictures go
//        [--live]                       live-game cadence for shadows and mirrors (both copies)
// Per scene:  tone   largest change of an 8×8 block's average, in 1/255 steps (99.9th percentile and mean)  → a shift you could see
//             detail ratio of fine contrast, new ÷ old (whole picture; worst of a 4×3 grid)                 → blur or added noise
//             flicker  frame-to-frame change of fine detail, new ÷ old                                       → shimmer in motion
//             pixel  mean difference per pixel. High with everything else flat only means noise fell elsewhere.
// Pictures of the old copy are cached in <base>/shots/ref. Writes <scene>.png: old | new | difference ×8.  Exits 1 if a scene is flagged.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer } from './serve.mjs';
import { launch, openGame, parseArgs } from './browser.mjs';

const args = parseArgs(), W = +(args.w || 1600), H = +(args.h || 900), quality = args.quality || 'high', out = path.resolve(args.out || 'shots/compare');
const SCENES = {
  opening: 'tod=20.7&storm=9.656&speed=29', noon: 'tod=13&storm=25&speed=29', afternoon: 'tod=17&storm=4&speed=29', shelf: 'tod=18.5&storm=0.8&speed=20',
  rain: 'tod=16&storm=-1.5&speed=27', rainDusk: 'tod=20.4&storm=-1&speed=27', tornado: 'tod=19&storm=3&tornado=1&speed=20', sunrise: 'tod=6.6&storm=14&speed=29',
  dusk: 'tod=21.3&storm=6&speed=29', night: 'tod=23.5&storm=2&speed=27', nightClear: 'tod=1&storm=40&speed=27', left: 'tod=17.5&storm=6&yaw=80&speed=27',
  right: 'tod=9&storm=6&yaw=-75&speed=27', dash: 'tod=15&storm=5&pitch=-28&speed=27', behind: 'tod=20.2&storm=5&yaw=165&speed=20', up: 'tod=17&storm=2&pitch=18&speed=20',
  roadside: 'tod=18&storm=8&cam=9,1.2,380&yaw=20', parked: 'tod=11&storm=10&speed=0',
  // a vehicle behind, seen in a door mirror: it has to stay in one piece. mirror70 also has the thin poles
  mirror12: 'tod=13&storm=30&speed=0&z=-2500&yaw=0.72&pitch=-0.225&fov=16&follow=12', mirror30: 'tod=13&storm=30&speed=0&z=-2500&yaw=-1.12&pitch=-0.155&fov=12&follow=30',
  mirror70: 'tod=13&storm=30&speed=0&z=-2500&yaw=0.72&pitch=-0.225&fov=16&follow=70', mirrorNight: 'tod=23&storm=30&speed=0&z=-2500&yaw=0.72&pitch=-0.225&fov=16&follow=30',
};
const wanted = typeof args.only === 'string' ? args.only.split(',') : Object.keys(SCENES), list = wanted.map(k => { if (!SCENES[k]) throw new Error('no scene ' + k); return [k, SCENES[k]]; });
if (typeof args.extra === 'string') args.extra.split(';;').forEach((q, i) => list.push([`extra${i}`, q]));
const base = path.resolve(args.base || '../base'), head = execFileSync('git', ['-C', base, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const ref = path.join(base, 'shots/ref', `${head}-${quality}-${W}x${H}${args.live ? '-live' : ''}${args.gpu ? '-' + args.gpu : ''}`); fs.mkdirSync(ref, { recursive: true });
const newDir = path.join(out, 'new'); fs.mkdirSync(newDir, { recursive: true });

async function shoot(browser, port, q, file) { // two successive frames: file-a.png, file-b.png
  const { page, errors } = await openGame(browser, port, `${q}&q=${quality}&ui=0`);
  const behind = +(q.match(/follow=(\d+)/)?.[1] || 0); // our own word, not the game's: stands the first vehicle so many metres behind, in our lane by day and in the other at night, where its headlamps show
  if (behind) await page.evaluate((d, mine) => { const g = window.__game; Object.assign(g.traffic[0], { dir: mine ? 1 : -1, z: g.car.z + d, u: mine ? -1.85 : 1.85, side: 0, speed: 0, cruise: 0, age: 10, crashed: false }); }, behind, !/tod=23/.test(q));
  if (args.live) await page.evaluate('window.__game.test = false');
  await page.evaluate(() => window.__frames(90)); await page.screenshot({ path: file + '-a.png' });
  await page.evaluate(() => window.__frames(0)); await page.screenshot({ path: file + '-b.png' });
  await page.close(); return errors;
}

/** Runs in an empty page. */
async function diff(urls) {
  const load = async u => { const im = new Image(); im.src = u; await im.decode(); const c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height); };
  const [A, A2, B, B2] = await Promise.all(urls.map(load)), W = A.width, H = A.height, n = W * H;
  const Y = d => { const y = new Float32Array(n); for (let i = 0, k = 0; i < n; i++, k += 4) y[i] = 0.299 * d.data[k] + 0.587 * d.data[k + 1] + 0.114 * d.data[k + 2]; return y; };
  const ya = Y(A), yb = Y(B), ya2 = Y(A2), yb2 = Y(B2);
  let pixel = 0; for (let k = 0; k < n * 4; k += 4) pixel += Math.abs(A.data[k] - B.data[k]) + Math.abs(A.data[k + 1] - B.data[k + 1]) + Math.abs(A.data[k + 2] - B.data[k + 2]); pixel /= n * 3;
  const S = 8, bw = Math.floor(W / S), bh = Math.floor(H / S), tone = []; let mean = 0, at = [0, 0, 0];
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const s = [0, 0, 0]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = ((j * S + y) * W + i * S + x) * 4; for (let c = 0; c < 3; c++) s[c] += B.data[k + c] - A.data[k + c]; } const v = Math.max(...s.map(Math.abs)) / 64; tone.push(v); mean += v; if (v > at[0]) at = [v, i * S, j * S]; }
  tone.sort((a, b) => a - b); mean /= tone.length;
  const GX = 4, GY = 3, ga = new Float64Array(12), gb = new Float64Array(12), fa = new Float64Array(12), fb = new Float64Array(12);
  const hp = (y, i) => y[i] - (y[i - 1] + y[i + 1] + y[i - W] + y[i + W]) / 4;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, g = (y * GY / H | 0) * GX + (x * GX / W | 0), a = hp(ya, i), b = hp(yb, i); ga[g] += Math.abs(a); gb[g] += Math.abs(b); fa[g] += Math.abs(a - hp(ya2, i)); fb[g] += Math.abs(b - hp(yb2, i)); }
  const sum = a => a.reduce((s, v) => s + v, 0), px = n / 12, ratio = (b, a) => (b + 0.15 * px) / (a + 0.15 * px); let worst = 1; for (let g = 0; g < 12; g++) { const r = ratio(gb[g], ga[g]); if (Math.abs(Math.log(r)) > Math.abs(Math.log(worst))) worst = r; }
  const c = new OffscreenCanvas(W * 3, H), x = c.getContext('2d'), D = new ImageData(W, H); for (let k = 0; k < n * 4; k += 4) { for (let q = 0; q < 3; q++) D.data[k + q] = Math.abs(A.data[k + q] - B.data[k + q]) * 8; D.data[k + 3] = 255; }
  x.putImageData(A, 0, 0); x.putImageData(B, W, 0); x.putImageData(D, W * 2, 0); const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768));
  return { tone: tone[Math.floor(tone.length * 0.999)], mean, at, detail: ratio(sum(gb), sum(ga)), worst, flicker: ratio(sum(fb), sum(fa)), pixel, png: btoa(s) };
}

const now = await startServer(0), old = await startServer(0, base), browser = await launch({ w: W, h: H, gpu: args.gpu }); let flagged = 0;
try {
  const lab = await browser.newPage();
  for (const [name, q] of list) {
    const r = path.join(ref, name + '-' + Buffer.from(q).toString('base64url').slice(-24)), f = path.join(newDir, name); if (!fs.existsSync(r + '-b.png')) await shoot(browser, old.port, q, r);
    const errors = await shoot(browser, now.port, q, f), url = p => 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
    const d = await lab.evaluate(diff, [r + '-a.png', r + '-b.png', f + '-a.png', f + '-b.png'].map(url)); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(d.png, 'base64'));
    const bad = d.tone > 6 || d.mean > 1 || Math.abs(Math.log(d.detail)) > 0.04 || Math.abs(Math.log(d.worst)) > 0.12 || d.flicker > 1.12 || errors.length; if (bad) flagged++;
    console.log(`${bad ? '✗' : '✓'} ${name.padEnd(11)} tone ${d.tone.toFixed(1).padStart(5)} (mean ${d.mean.toFixed(2)}, max ${d.at[0].toFixed(0)} at ${d.at[1]},${d.at[2]})  detail ×${d.detail.toFixed(3)} (worst ×${d.worst.toFixed(2)})  flicker ×${d.flicker.toFixed(2)}  pixel ${d.pixel.toFixed(2)}`);
    for (const e of errors) console.log('   ' + e.slice(0, 600));
  }
} finally { await browser.close(); now.server.close(); old.server.close(); }
console.log(flagged ? `${flagged} of ${list.length} scenes need a look: ${out}` : `all ${list.length} scenes match`); process.exit(flagged ? 1 : 0);
