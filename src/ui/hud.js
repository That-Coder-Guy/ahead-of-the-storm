// What appears over the windshield while driving: key hints on the first drive, short messages, an optional readout.
import { h, setText } from './dom.js';
import { clock, distance, isMetric, speed, windFrom } from './format.js';

const HINT_SECONDS = 10, MESSAGE_SECONDS = 3;
const LIGHTS = { auto: 'Headlights automatic', off: 'Headlights off', low: 'Low beams', high: 'High beams' };
const VIEW = { outside: 'Outside view', inside: 'Driver’s seat', failed: 'The outside view could not be loaded' };
const WIPERS = { auto: 'Wipers automatic', off: 'Wipers off', low: 'Wipers slow', high: 'Wipers fast' };

/** readout(): should the readout be on? */
export function createHud(ctx, { onMenu, readout: readoutOn }) {
  const { bus, car, settings } = ctx;
  const hint = h('div.hint', { hidden: true });
  const message = h('p.message', { role: 'status' });
  const menuButton = h('button.menu-button', { type: 'button', onclick: onMenu, 'aria-label': 'Pause and settings' }, 'Menu');
  const cells = {};
  const readout = h('dl.readout', { hidden: true }, ...[['speed', 'Speed'], ['storm', 'Storm front'], ['wind', 'Wind'], ['time', 'Time']]
    .map(([k, label]) => h(`div.${k}`, {}, h('dt', {}, label), cells[k] = h('dd'))));
  const el = h('div.hud', {}, readout, h('div.top', {}, message, hint), menuButton);

  // ---- messages
  let messageLeft = 0, hintLeft = 0, lastCruise = 0;
  function say(text, seconds = MESSAGE_SECONDS) { setText(message, text); message.classList.add('on'); messageLeft = seconds; }
  bus.on('control', ({ name, value }) => { if (name === 'radio') return say(value ? 'Radio on' : 'Radio off'); const text = { lights: LIGHTS, wipers: WIPERS, view: VIEW }[name]?.[value]; if (text) say(text); });
  bus.on('cruise', v => {
    if (v) say(`Cruise set at ${speed(v, settings)}`);
    else say(lastCruise ? 'Cruise off' : `Cruise works above ${speed(8, settings)}`);
    lastCruise = v;
  });
  bus.on('autopilot', on => { if (ctx.state.mode === 'drive') say(on ? 'Autopilot on. Steer or brake to take over' : 'Autopilot off'); });
  bus.on('reset', () => say('Back on the road'));
  bus.on('crash', ({ stalled }) => { if (ctx.state.mode === 'drive') say(stalled ? 'The engine stalled. Press R to get back on the road' : 'Press R to get back on the road', 5); });
  bus.on('newstorm', () => { if (ctx.state.mode === 'drive') say('That storm has passed. Another is forming to the west', 7); });
  let slow = false;
  bus.on('struggling', ({ quality }) => { if (slow || quality === 'low' || ctx.state.mode !== 'drive') return; slow = true; say('Running slowly here. A lower graphics quality is under Menu, More settings', 7); });
  bus.on('start', () => { lastCruise = 0; messageLeft = 0; near = ctx.storm.distance; });

  // ---- the two moments of the storm worth a word: two miles to go, and the wall of wind
  const NEAR = 3218.7, GUST = -120;     // m to the front; the wind swings round as the front draws level
  let near = null;                      // distance at the last look; null: just moved by hand, so nothing has been crossed
  bus.on('settings', ({ patch }) => { if ('stormKm' in patch) near = null; });
  function watchStorm() {
    const d = ctx.storm.distance;
    if (near !== null && Math.abs(d - near) < 500 && ctx.storm.strength > 0.5) {
      if (near > NEAR && d <= NEAR) say(`Storm front ${isMetric(settings) ? '3 kilometers' : '2 miles'} west`, 5);
      else if (near > -GUST && d <= -GUST) say('Gust front', 4);
    }
    near = d;
  }

  // ---- key hints
  const item = (keys, text) => h('span', {}, ...keys.map(k => h('kbd', {}, k)), text);
  const look = h('span', {}, 'look');
  function showHint(touch) {
    hint.replaceChildren(...(touch
      ? [h('span', {}, 'Left thumb steers'), h('span', {}, 'Pedals on the right'), h('span', {}, 'Drag the view to look around'), ...(innerHeight > innerWidth ? [h('span', {}, 'Turn your phone sideways to see more')] : [])]
      : [item(['W', 'A', 'S', 'D'], 'or arrows to drive'), item(['Mouse'], look), item(['V'], 'wipers'), item(['H'], 'headlights'), item(['C'], 'cruise'),
        item(['P'], 'autopilot'), item(['B'], 'look back'), item(['O'], 'outside view'), item(['R'], 'back to road'), item(['Esc'], 'time of day, storm, settings')]));
    hint.hidden = false; hint.classList.remove('gone'); hintLeft = HINT_SECONDS;
  }

  let wait = 0;
  function updateReadout() {
    const { storm } = ctx, ahead = storm.distance;
    setText(cells.speed, speed(Math.abs(car.speed), settings));
    setText(cells.storm, `${distance(Math.abs(ahead) / 1000, settings)} ${ahead >= 0 ? 'W' : 'E'}`);
    setText(cells.wind, `${windFrom(storm.wind)} ${speed(Math.hypot(...storm.wind), settings)}`);
    setText(cells.time, clock(ctx.state.time));
  }

  return {
    el, say, showHint,
    /** The browser will not capture the mouse: say what works instead. */
    dragToLook(drag) { setText(look, drag ? 'drag to look' : 'look'); },
    /** dt: seconds of driving, 0 while paused */
    update(dt) {
      if (messageLeft > 0 && (messageLeft -= dt) <= 0) message.classList.remove('on');
      if (hintLeft > 0) { hintLeft -= dt; if (hintLeft <= 0.8) hint.classList.add('gone'); if (hintLeft <= 0) hint.hidden = true; }
      watchStorm();
      const full = readoutOn(), on = full || ctx.view.outside; if (readout.hidden === on) { readout.hidden = !on; wait = 0; } readout.classList.toggle('brief', !full); // out there no speedometer is in sight
      if (on && (wait -= dt) <= 0) { wait = 0.25; updateReadout(); }
    },
  };
}
