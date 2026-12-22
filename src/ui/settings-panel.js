// "More settings": everything except the two big sliders. Native radios, ranges and checkboxes.
import { h, id, setText } from './dom.js';

const STORAGE_KEY = 'plains-storm-settings-v1'; // written by main.js; only read here
const HASH = '#settings=';

/** Settings carried over a reload in the address, for frames without storage. Returns them once and tidies the address. */
export function carriedSettings() {
  if (!location.hash.startsWith(HASH)) return null;
  try {
    const data = JSON.parse(decodeURIComponent(location.hash.slice(HASH.length)));
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* only cosmetic */ }
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

/** defaults: { key: () => value } for settings the player has not touched yet */
export function createSettingsPanel(ctx, set, defaults = {}) {
  const { settings } = ctx, syncs = [];
  const bootQuality = ctx.quality.name;

  function choice(key, label, options, note) {
    const name = id(key);
    const radios = options.map(([v, text]) => {
      const input = h('input', { type: 'radio', name, value: v, onchange: () => set({ [key]: v }) });
      return { v, input, el: h('label', {}, input, h('span', {}, text)) };
    });
    syncs.push(() => radios.forEach(r => { r.input.checked = settings[key] === r.v; }));
    return h('fieldset.choice', {}, h('legend', {}, label), h('div.options', {}, ...radios.map(r => r.el)), note && h('p.note', {}, note));
  }
  function slider(key, label, { min, max, step, format }) {
    const inputId = id(key), out = h('output', { for: inputId });
    const input = h('input', { type: 'range', id: inputId, min, max, step, oninput: () => { set({ [key]: +input.value }); show(+input.value); } });
    const show = v => { setText(out, format(v)); input.setAttribute('aria-valuetext', format(v)); input.style.setProperty('--f', (v - min) / (max - min)); };
    syncs.push(() => { input.value = settings[key]; show(settings[key]); });
    return h('div.field', {}, h('label', { for: inputId }, label), out, input);
  }
  function toggle(key, label, note) {
    const noteId = note && id('note');
    const input = h('input', { type: 'checkbox', 'aria-describedby': noteId, onchange: () => set({ [key]: input.checked }) });
    syncs.push(() => { input.checked = !!(settings[key] ?? defaults[key]?.()); });
    return h('div.toggle', {}, h('label', {}, input, h('span', {}, label)), note && h('p.note', { id: noteId }, note));
  }

  // Quality is baked in when the page loads, so it needs an explicit reload.
  const reload = h('div.reload', { hidden: true },
    h('p.note', {}, 'Reloads the game. Your drive starts over from the title screen; your settings stay.'),
    h('button.plain', { type: 'button', onclick: () => reloadWith(settings) }, 'Apply and reload'));
  syncs.push(() => { reload.hidden = settings.quality === bootQuality; });

  const el = h('div.more', {},
    h('div.column', {},
      choice('timeFlow', 'Clock speed', [[0, 'Frozen'], [1, 'Real time'], [30, '30x'], [120, '120x']], 'How fast the sun moves while you drive.'),
      choice('units', 'Units', [['mph', 'Miles'], ['kmh', 'Kilometers']]),
      toggle('tornado', 'Tornado', 'Forms at the leading edge as the storm gets close.')),
    h('div.column', {},
      choice('quality', 'Graphics quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]),
      reload,
      toggle('adaptive', 'Adaptive resolution', 'Lowers the resolution when the frame rate drops.'),
      toggle('readout', 'Show readout while driving', 'Speed, storm distance, wind and time, top left.')),
    h('div.column.last', {},
      slider('volume', 'Volume', { min: 0, max: 1, step: 0.05, format: v => (v ? `${Math.round(v * 100)}%` : 'Muted') }),
      slider('fov', 'Field of view', { min: 45, max: 90, step: 1, format: v => `${v}°` }),
      slider('sensitivity', 'Mouse sensitivity', { min: 0.2, max: 3, step: 0.1, format: v => `${v.toFixed(1)}x` }),
      toggle('reduceFlashes', 'Reduce lightning flashes', 'For photosensitivity. Each strike becomes one soft, dim glow.')));

  return { el, sync() { for (const f of syncs) f(); } };
}

/** Reload so a new quality level takes effect, also when storage is blocked or the address already names a quality. */
function reloadWith(settings) {
  const { quality } = settings; let stored; try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY))?.quality; } catch { /* storage unavailable */ }
  try {
    const url = new URL(location.href);
    if (stored === quality && !url.searchParams.has('q')) { location.reload(); return; }
    url.searchParams.set('q', quality); if (stored !== quality) url.hash = HASH + encodeURIComponent(JSON.stringify(settings));
    location.replace(url);
  } catch { location.reload(); }
}
