// Runs on its own thread (see studio.js): sounds that take longer to compute than a frame lasts.
import { bakeLibrary } from './library.js';
import { thunderNow } from './thunder.js';
import { tuneNow } from './radio.js';

const JOBS = { library: bakeLibrary, thunder: thunderNow, tune: tuneNow };
onmessage = async ({ data: { id, job, arg } }) => {
  const result = await JOBS[job](arg), buffers = new Set();
  for (const r of result.ch ? [result] : Object.values(result).flat()) for (const c of r.ch) buffers.add(c.buffer);
  postMessage({ id, result }, [...buffers]);
};
