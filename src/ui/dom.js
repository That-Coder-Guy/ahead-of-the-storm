// Tiny DOM helpers shared by the UI files.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** h('button.primary', { type: 'button', onclick }, 'Text', childNode …) */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

/** An <svg> built from a markup string that this module wrote itself. */
export function svg(attrs, inner = '') {
  const el = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ 'aria-hidden': 'true', focusable: 'false', ...attrs })) el.setAttribute(k, v);
  el.innerHTML = inner;
  return el;
}

export const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const media = q => window.matchMedia?.(q) ?? { matches: false };
export const reducedMotion = media('(prefers-reduced-motion: reduce)');
export const coarsePointer = media('(hover: none) and (pointer: coarse)');

let uid = 0;
export const id = prefix => `ui-${prefix}-${++uid}`;
