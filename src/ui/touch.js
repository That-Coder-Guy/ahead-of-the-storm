// Thumb controls: a steering bar on the left, pedals on the right, switches above the pedals.
import { h, clamp } from './dom.js';

const TRAVEL = 74;                      // pixels of thumb movement for full lock

export function createTouch(ctx) {
  const { touch } = ctx.input;
  const knob = h('i'), pad = h('div.steer', { role: 'slider', 'aria-label': 'Steering', 'aria-valuemin': -100, 'aria-valuemax': 100, 'aria-valuenow': 0 }, knob);
  let steerId = null, startX = 0;
  const steer = v => { touch.steer = -v; knob.style.transform = `translateX(${(v * TRAVEL).toFixed(1)}px)`; pad.setAttribute('aria-valuenow', Math.round(v * 100)); };
  pad.addEventListener('pointerdown', e => {
    if (steerId !== null) return; steerId = e.pointerId; e.preventDefault();
    const r = pad.getBoundingClientRect(); startX = clamp(e.clientX, r.left + r.width / 2 - TRAVEL * 0.6, r.left + r.width / 2 + TRAVEL * 0.6);
    pad.classList.add('held'); try { pad.setPointerCapture(steerId); } catch { /* fine */ }
  });
  pad.addEventListener('pointermove', e => { if (e.pointerId === steerId) steer(clamp((e.clientX - startX) / TRAVEL, -1, 1)); });
  const letGo = e => { if (e && e.pointerId !== steerId) return; steerId = null; pad.classList.remove('held'); steer(0); };
  pad.addEventListener('pointerup', letGo); pad.addEventListener('pointercancel', letGo);

  // Pedals are analogue: higher up the pedal is harder.
  function pedal(key, label) {
    const el = h(`div.pedal.${key}`, { role: 'button', 'aria-label': label }, h('span', {}, label)); let held = null;
    const press = e => { const r = el.getBoundingClientRect(); touch[key] = clamp(1.15 - (e.clientY - r.top) / r.height * 0.85, 0.3, 1); };
    const release = e => { if (e && e.pointerId !== held) return; held = null; touch[key] = 0; el.classList.remove('held'); };
    el.addEventListener('pointerdown', e => { held = e.pointerId; e.preventDefault(); el.classList.add('held'); press(e); try { el.setPointerCapture(held); } catch { /* fine */ } });
    el.addEventListener('pointermove', e => { if (e.pointerId === held) press(e); });
    el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
    return { el, release };
  }
  const brake = pedal('brake', 'Brake'), gas = pedal('throttle', 'Gas');
  const button = (code, text) => h('button', { type: 'button', onclick: () => ctx.input.trigger(code) }, text);
  const el = h('div.touch', { hidden: true }, pad,
    h('div.right', {},
      h('div.switches', {}, button('KeyV', 'Wipers'), button('KeyH', 'Lights'), button('KeyC', 'Cruise'), button('KeyO', 'View')),
      h('div.pedals', {}, brake.el, gas.el)));
  el.addEventListener('contextmenu', e => e.preventDefault());

  return {
    el,
    show(on) {
      if (el.hidden === !on) return;
      el.hidden = !on; touch.active = on;
      if (!on) { letGo(); brake.release(); gas.release(); }
    },
  };
}
