// Computes sounds beside the game instead of between its frames. A browser or page that forbids workers gets null back and
// does the same work on the main thread, a slice at a time.

export function createStudio() {
  const open = new Map(); let worker = null, id = 0;
  const close = () => { worker?.terminate(); worker = null; for (const done of open.values()) done(null); open.clear(); };
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { open.get(data.id)?.(data.result); open.delete(data.id); };
    worker.onerror = e => { e.preventDefault?.(); close(); }; worker.onmessageerror = close;
  } catch { /* not allowed here */ }
  /** job: 'library' | 'thunder' | 'tune'. Resolves to its result, or to null when there is no worker. */
  return (job, arg) => (worker ? new Promise(done => { open.set(++id, done); worker.postMessage({ id, job, arg }); }) : Promise.resolve(null));
}
