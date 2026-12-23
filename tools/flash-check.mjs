// Does the picture flash? Intel's driver hands on wrong values when a material has too many varyings: green patches on the dash, now and then, only while
// standing still at night. Draws a standing truck frame by frame and counts pixels far greener than anything in the cab.
//   node tools/flash-check.mjs [--gpu intel] [--frames 90] [--root dir]      exits 1 when a frame has some
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, openGame, lockGpu, parseArgs } from './browser.mjs';

const args = parseArgs(), gpu = args.gpu || 'intel', free = await lockGpu(gpu), { server, port } = await startServer(0, args.root && path.resolve(args.root)), b = await launch({ gpu }); let bad = 0;
for (const quality of ['low', 'medium']) {
  const { page, errors } = await openGame(b, port, `tod=23&storm=30&speed=0&yaw=-0.3&pitch=-0.2&ui=0&quality=${quality}`);
  const [frames, pixels] = await page.evaluate(async n => {
    const g = window.__game, c = g.renderer.domElement, k = document.createElement('canvas'), x = k.getContext('2d', { willReadFrequently: true }); k.width = c.width; k.height = c.height; await window.__frames(60); g.test = false; let frames = 0, pixels = 0;
    for (let i = 0; i < n; i++) { // what lies below the windshield, without the lamps of the instruments
      g.tick(1 / 60); x.drawImage(c, 0, 0); const w = Math.round(k.width * 0.78), h = Math.round(k.height * 0.37), d = x.getImageData(Math.round(k.width * 0.125), Math.round(k.height * 0.52), w, h).data; let m = 0;
      for (let o = 0; o < d.length; o += 4) if (d[o + 1] > 90 && d[o + 1] > d[o] * 1.5 && d[o + 1] > d[o + 2] * 1.5) m++; if (m) { frames++; pixels += m; }
    } return [frames, pixels];
  }, +(args.frames || 90));
  console.log(`${gpu}, ${quality}: ${frames} frames with green flashes (${pixels} pixels)${errors.length ? '\n' + errors.join('\n') : ''}`); if (frames || errors.length) bad++; await page.close();
}
await b.close(); server.close(); free(); process.exit(bad ? 1 : 0);
