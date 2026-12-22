// Work on another thread. aside(url, name, ...args) starts a module as a worker, sends it the arguments and resolves to its answer; where
// that fails (no module workers, a strict host, no answer for a long time) the page calls the function `name` of that module itself. Such a module ends with a line
// that answers messages when it runs as a worker, and it imports nothing: workers have no import map, and every file costs them a round trip.
const idle = [], PATIENCE = 9000; // ms
export async function aside(url, name, ...args) {
  try {
    return await new Promise((ok, fail) => { const w = new Worker(url, { type: 'module' }); idle.push(w); w.onmessage = e => ok(e.data); w.onerror = e => { e.preventDefault(); fail(e); }; w.postMessage(args); setTimeout(fail, PATIENCE); });
  } catch { await new Promise(r => setTimeout(r, 0)); return (await import(url))[name](...args); }
}
/** Send the workers home. Not before the graphics process has nothing to do: the page waits until they are gone, and one that has drawn on a canvas waits for that process. */
export const dismiss = () => { for (const w of idle.splice(0)) w.terminate(); };
