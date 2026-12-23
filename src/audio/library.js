// Everything that can be computed ahead of time, rendered once while the game loads. Values are {rate, ch} (no WebAudio yet).
import * as F from './foley.js';
import * as N from './nature.js';
import { hiss, sferic } from './radio.js';

const vary = (n, f) => Array.from({ length: n }, (_, i) => () => f(i + 1));
const RECIPES = {
  seam: vary(3, F.seam), thud: vary(3, F.thud), crash: vary(2, F.crash), brush: vary(3, F.brush), whoosh: vary(2, F.whoosh),
  tick: () => F.relay(true), tock: () => F.relay(false), shifter: () => F.shifter(), starter: F.starter, horn: F.horn, antilock: F.antilock, gustHit: F.gustHit,
  wipeWet: vary(3, F.wipeWet), wipeDry: vary(4, F.wipeDry), flop: vary(2, F.wipeFlop), motor: F.wiperMotor,
  meadowlark: vary(5, N.meadowlark), dickcissel: vary(2, N.dickcissel), dove: N.dove, nighthawk: vary(2, N.nighthawk), killdeer: vary(2, N.killdeer),
  crickets: N.crickets, frogs: N.frogs, dayInsects: N.dayInsects, grass: N.grassWind,
  hiss, sferic: vary(5, sferic),
};

/** Renders all recipes; gives the browser a breath now and then so the loading screen can paint. */
export async function bakeLibrary() {
  const lib = {}; let t = performance.now();
  const one = async f => { if (performance.now() - t > 25) { await new Promise(r => setTimeout(r, 0)); t = performance.now(); } return f(); };
  for (const name in RECIPES) { const r = RECIPES[name]; if (Array.isArray(r)) { lib[name] = []; for (const f of r) lib[name].push(await one(f)); } else lib[name] = await one(r); }
  return lib;
}
