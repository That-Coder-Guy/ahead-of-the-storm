// Keyboard, mouse look, gamepad and touch, folded into one control state.
export function createInput(ctx) {
  const keys = new Set();
  const inp = {
    steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false, // steer + left
    lookX: 0, lookY: 0,       // mouse look offset, radians (+x left, +y up)
    lookBack: false,
    touch: { steer: 0, throttle: 0, brake: 0, active: false }, // written by the UI's touch controls
    keys,
  };
  const { car } = ctx;
  const driving = () => ctx.state.mode === 'drive';
  const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
  const actions = {
    KeyH: () => { car.lightMode = cycle(['auto', 'off', 'low', 'high'], car.lightMode); ctx.bus.emit('control', { name: 'lights', value: car.lightMode }); },
    KeyV: () => { car.wiperMode = cycle(['auto', 'off', 'low', 'high'], car.wiperMode); ctx.bus.emit('control', { name: 'wipers', value: car.wiperMode }); },
    KeyQ: () => { car.signal = car.signal === -1 ? 0 : -1; ctx.bus.emit('control', { name: 'signal', value: car.signal }); },
    KeyE: () => { car.signal = car.signal === 1 ? 0 : 1; ctx.bus.emit('control', { name: 'signal', value: car.signal }); },
    KeyC: () => { car.cruise = car.cruise ? 0 : Math.max(car.speed, 0) > 8 ? car.speed : 0; ctx.bus.emit('cruise', car.cruise); },
    KeyP: () => { car.autopilot = !car.autopilot; ctx.bus.emit('autopilot', car.autopilot); },
    KeyT: () => { ctx.audio?.toggleRadio?.(); ctx.bus.emit('control', { name: 'radio', value: !!ctx.audio?.radioOn }); },
    KeyO: () => { ctx.view.goOutside(); },
    KeyR: () => { car.reset(); car.cruise = 0; car.autopilot = false; ctx.bus.emit('reset'); },
  };
  inp.trigger = code => actions[code]?.();
  const GAME = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyB', 'KeyG', ...Object.keys(actions)]);
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && !e.repeat) { ctx.bus.emit('escape'); return; }
    if (!driving() || !GAME.has(e.code) || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); if (e.repeat) return; keys.add(e.code); actions[e.code]?.();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); if (driving() && !ctx.test) ctx.bus.emit('blur'); });

  // Mouse look: pointer lock if the browser allows it, otherwise drag.
  const el = ctx.renderer.domElement; let drag = false, idle = 0, everLocked = false, refused = false;
  const locked = () => document.pointerLockElement === el;
  document.addEventListener('pointerlockchange', () => { if (locked()) everLocked = true; });
  document.addEventListener('pointerlockerror', () => { if (!everLocked) refused = true; }); // a frame that forbids it: stop asking
  inp.lock = () => { if (refused) return; try { const p = el.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* drag still works */ } };
  el.addEventListener('pointerdown', e => { if (!driving()) return; if (e.pointerType === 'mouse') inp.lock(); drag = true; try { el.setPointerCapture(e.pointerId); } catch { /* fine */ } });
  addEventListener('pointerup', () => { drag = false; });
  addEventListener('pointermove', e => {
    if (!driving() || !(locked() || drag)) return;
    const k = 0.0022 * ctx.settings.sensitivity * (locked() ? 1 : 1.6); inp.lookX -= e.movementX * k; inp.lookY -= e.movementY * k; idle = 0;
    if (ctx.view.outside) { inp.lookX = Math.atan2(Math.sin(inp.lookX), Math.cos(inp.lookX)); inp.lookY = Math.max(-1.2, Math.min(0.8, inp.lookY)); } // all the way round the truck
    else { inp.lookX = Math.max(-2.7, Math.min(2.7, inp.lookX)); inp.lookY = Math.max(-0.75, Math.min(0.8, inp.lookY)); }
  });

  // Asking for gamepads makes the browser build a list of them. A pad announces itself, so without one a look now and then is enough.
  let padPrev = [], pads = 0, asked = 0; addEventListener('gamepadconnected', () => { pads++; }); addEventListener('gamepaddisconnected', () => { pads--; });
  const findPad = () => { if (pads <= 0 && ++asked % 30) return undefined; for (const p of navigator.getGamepads?.() || []) if (p && p.mapping === 'standard') return p; };
  /** Start or A in a menu: press the focused button, or the main one (Start driving / Resume). */
  function padMenu(kind) {
    const e = { kind, handled: false }; ctx.bus.emit('gamepad:menu', e); if (e.handled) return; // the UI may take over
    const a = document.activeElement, b = kind === 'accept' && a && a !== document.body && a.matches('button, input') && a.offsetParent ? a : [...document.querySelectorAll('#ui button.primary')].find(x => x.offsetParent);
    b?.click();
  }
  inp.update = dt => {
    const pad = findPad(), on = i => pad?.buttons[i]?.pressed && !padPrev[i];
    if (!driving()) {
      inp.steer = 0; inp.throttle = 0; inp.brake = 0; inp.handbrake = car.autopilot ? 0 : 1; car.horn = false; drag = false;
      // face the storm again behind the menu; the UI adds its own tilt to lookY, so only sideways looks are undone here
      inp.lookBack = false; inp.lookX -= inp.lookX * (1 - Math.exp(-dt * 7));
      if (on(9)) padMenu('start'); else if (on(0)) padMenu('accept'); if (on(1)) ctx.bus.emit('escape');
      if (pad || padPrev.length) padPrev = pad ? pad.buttons.map(b => b.pressed) : []; return;
    }
    const k = c => keys.has(c); let steer = (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0);
    let thr = k('KeyW') || k('ArrowUp') ? 1 : 0, brk = k('KeyS') || k('ArrowDown') ? 1 : 0, hb = k('Space') ? 1 : 0; inp.analog = false; let horn = k('KeyG'), back = k('KeyB');
    if (pad) {
      const dz = x => Math.abs(x) < 0.09 ? 0 : (x - Math.sign(x) * 0.09) / 0.91; const sx = -dz(pad.axes[0]);
      if (sx) { steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.6); inp.analog = true; }
      thr = Math.max(thr, pad.buttons[7].value); brk = Math.max(brk, pad.buttons[6].value); hb = Math.max(hb, pad.buttons[0].value); horn ||= pad.buttons[10]?.pressed; back ||= pad.buttons[11]?.pressed;
      const rx = dz(pad.axes[2]), ry = dz(pad.axes[3]); if (rx || ry) { inp.lookX += (-rx * (ctx.view.outside ? 3.1 : 1.9) - inp.lookX) * Math.min(1, dt * 8); inp.lookY += (-ry * 0.6 - inp.lookY) * Math.min(1, dt * 8); idle = 1; }
      if (on(3)) actions.KeyH(); if (on(1)) actions.KeyV(); if (on(4)) actions.KeyQ(); if (on(5)) actions.KeyE(); if (on(2)) actions.KeyC(); if (on(8)) actions.KeyO(); if (on(9)) ctx.bus.emit('escape');
      padPrev = pad.buttons.map(b => b.pressed);
    }
    if (inp.touch.active) { steer = inp.touch.steer || steer; thr = Math.max(thr, inp.touch.throttle); brk = Math.max(brk, inp.touch.brake); if (inp.touch.steer) inp.analog = true; }
    inp.steer = steer; inp.throttle = thr; inp.brake = brk; inp.handbrake = hb; car.horn = !!horn; inp.lookBack = !!back;
    // eyes drift back to the road when the mouse rests and we are moving
    idle += dt; if (idle > 1.4 && Math.abs(car.speed) > 3 && !drag) { const r = 1 - Math.exp(-dt * 1.6); inp.lookX -= inp.lookX * r; inp.lookY -= inp.lookY * r; }
  };
  return inp;
}
