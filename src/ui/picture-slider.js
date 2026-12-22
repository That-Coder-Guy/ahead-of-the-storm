// A slider whose track is a picture. A real <input type="range"> underneath supplies keyboard and screen-reader
// behaviour; pointers are handled here so that touching anywhere on the picture drags, on every browser.
import { h, id, setText, clamp } from './dom.js';

export function pictureSlider(o) {
  const inputId = id('range');
  const input = h('input', { type: 'range', id: inputId, dir: o.rtl ? 'rtl' : null });
  const value = h('output.value', { for: inputId }), detail = h('span.detail');
  const picture = h('div.picture', {}, ...o.picture, input);
  const axis = h('div.axis', { 'aria-hidden': 'true' });
  const picks = o.picks.map(p => h('button', { type: 'button', class: p.extra && 'extra', onclick: () => commit(p.value) }, p.text));
  const el = h(`section.big-slider.${o.className}`, {},
    h('header', {}, h('label', { for: inputId }, o.name), h('span.reading', {}, value, detail)),
    picture, axis, h('div.picks', { role: 'group', 'aria-label': `${o.name}, quick picks` }, ...picks));

  let width = 0, shown = NaN, dirty = true;

  function commit(v) { o.set(v); render(v); }
  function render(v) {
    shown = v; dirty = false;
    const text = o.describe(v);
    setText(value, text.value); setText(detail, text.detail);
    input.value = o.toInput(v); input.setAttribute('aria-valuetext', `${text.value}. ${text.detail}`);
    o.place(v, clamp(o.fraction(v), 0, 1) * width);
    o.picks.forEach((p, i) => picks[i].setAttribute('aria-pressed', Math.abs(p.value - v) < o.pickTolerance));
  }

  function layout() {                   // on resize and when the units change
    const w = picture.clientWidth, height = picture.clientHeight; if (!w || !height) return;
    width = w; o.layout(w, height);
    for (const [k, v] of Object.entries(o.range())) input[k] = v;
    const labels = typeof o.axis === 'function' ? o.axis() : o.axis;
    axis.replaceChildren(...labels.map(l => {
      const s = h('span', {}, w < 430 && l.short ? l.short : l.text);
      if (l.cls) s.className = l.cls;
      s.style.left = `${(l.at * 100).toFixed(2)}%`; s.classList.toggle('start', l.at < 0.05); return s;
    }));
    // a label that is only nice to have gives way when it would run into the next one
    const spans = [...axis.children], boxes = spans.map(s => s.getBoundingClientRect());
    spans.forEach((s, i) => { if (s.classList.contains('optional')) s.hidden = boxes.some((b, k) => k !== i && b.width && b.left < boxes[i].right + 12 && b.right > boxes[i].left - 12); });
    dirty = true;
  }
  new ResizeObserver(layout).observe(picture);
  document.fonts?.addEventListener?.('loadingdone', layout); // the sign lettering is wider than the fallback

  input.addEventListener('input', () => commit(o.fromInput(+input.value)));
  const at = e => { const r = picture.getBoundingClientRect(); return o.fromFraction(clamp((e.clientX - r.left) / r.width, 0, 1)); };
  let dragging = null;
  picture.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    dragging = e.pointerId; try { picture.setPointerCapture(e.pointerId); } catch { /* still works inside the picture */ }
    input.focus({ preventScroll: true, focusVisible: false }); commit(at(e)); e.preventDefault();
  });
  picture.addEventListener('pointermove', e => { if (e.pointerId === dragging) { const v = at(e); if (v !== shown) commit(v); } });
  const stop = e => { if (e.pointerId === dragging) dragging = null; };
  picture.addEventListener('pointerup', stop); picture.addEventListener('pointercancel', stop);

  return {
    el, layout,
    /** Describe the same value again: something else it depends on has changed. */
    refresh() { dirty = true; },
    /** Follow the simulation. Cheap when nothing changed. */
    sync() { const v = o.get(); if (width && (dirty || Math.abs(v - shown) > 1e-4)) render(v); },
  };
}
