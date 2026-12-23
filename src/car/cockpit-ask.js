// Loaded by index.html ahead of everything else: two workers get ready to build the truck, the longest piece of work there is, before main.js knows how finely.
import { apart, prepare } from '../props/aside.js';

const FORM = new URL('./cockpit-form.js', import.meta.url).href; prepare(FORM, 2);
/** detail: see setDetail in cockpit-geo.js. cull: leave out what the driver cannot see. → promises of what cab() and rest() in cockpit-form.js return */
export const askForms = (detail, cull) => ['cab', 'rest'].map(f => { const p = apart(FORM, f, detail, cull); p.catch(() => {}); return p; });
