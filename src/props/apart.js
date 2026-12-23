// The worker behind apart() in aside.js. It runs a function of a module that imports others. A worker has no import map and cannot be told what 'three'
// means, so the files are fetched as text (the page has them in its cache), their imports turned into addresses, and the result imported.
const files = new Map(), IMPORT = /((?:^|\n)\s*(?:import|export)\s[^'"`;]*?from\s*)'([^']+)'/g;
const file = (url, three) => { if (!files.has(url)) files.set(url, read(url, three)); return files.get(url); };
async function read(url, three) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); const text = await r.text(), to = new Map();
  await Promise.all([...text.matchAll(IMPORT)].map(async ([, , from]) => to.set(from, from === 'three' ? three : await file(new URL(from, url).href, three)))); // no two files may import each other
  return URL.createObjectURL(new Blob([text.replace(IMPORT, (_, head, from) => `${head}'${to.get(from)}'`)], { type: 'text/javascript' }));
}
/** The memory of all arrays in the answer, to be handed over and not copied */
const memory = (x, all = new Set()) => { if (ArrayBuffer.isView(x)) all.add(x.buffer); else if (x && typeof x === 'object') for (const k in x) memory(x[k], all); return all; };
// Some of the modules imported here are workers in their own right and would take over `onmessage`: this file listens in another way and lets them assign it to nothing
Object.defineProperty(self, 'onmessage', { set() {} });
addEventListener('message', async ({ data: [three, url, name, args] }) => {
  if (!name) { file(url, three).then(u => import(u)).catch(() => {}); return; } // only a hint what will be wanted
  try { const out = await (await import(await file(url, three)))[name](...args); postMessage(out, [...memory(out)]); } catch (e) { setTimeout(() => { throw e; }); } // thrown late, it reaches the page, which then does the work itself
});
