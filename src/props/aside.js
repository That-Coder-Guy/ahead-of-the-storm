// Work on another thread. aside(url, name, ...args) starts a module as a worker, sends it the arguments and resolves to its answer; where
// that fails (no module workers, a strict host, no answer for a long time) the page calls the function `name` of that module itself. Such a module ends with a line
// that answers messages when it runs as a worker, and it imports nothing: workers have no import map, and every file costs them a round trip.
const idle = [], PATIENCE = 9000; // ms
const start = url => { const w = new Worker(url, { type: 'module' }); idle.push(w); return w; };
const ask = (url, message, w = start(url)) => new Promise((ok, fail) => { w.onmessage = e => ok(e.data); w.onerror = e => { e.preventDefault(); fail(e); }; w.postMessage(message); setTimeout(fail, PATIENCE); });
const here = async (url, name, args, why) => { console.warn(`${name}() runs on the page:`, why?.message || 'no worker'); await new Promise(r => setTimeout(r, 0)); return (await import(url))[name](...args); };
export async function aside(url, name, ...args) { try { return await ask(url, args); } catch (e) { return here(url, name, args, e); } }
const other = () => new URL('./apart.js', import.meta.url).href /* asked late: this file may itself run from memory, without an address */, core = () => import.meta.resolve('three').replace('three.module', 'three.core'), prepared = [];
/** Start workers for later calls of apart(url, …) and let them load that module meanwhile */
export const prepare = (url, count) => { try { for (let i = 0; i < count; i++) { const w = start(other()); w.postMessage([core(), url]); prepared.push([url, w]); } } catch { /* then apart() does without */ } };
/** The same for a function whose module does import others, three.js (its core, without the renderer) among them. Its answer is plain data; arrays are handed over, not copied. See apart.js. */
export async function apart(url, name, ...args) {
  const i = prepared.findIndex(p => p[0] === url), w = i < 0 ? undefined : prepared.splice(i, 1)[0][1];
  try { return await ask(other(), [core(), url, name, args], w); } catch (e) { return here(url, name, args, e); }
}
/** Send the workers home. Not before the graphics process has nothing to do: the page waits until they are gone, and one that has drawn on a canvas waits for that process. */
export const dismiss = () => { for (const w of idle.splice(0)) w.terminate(); };
