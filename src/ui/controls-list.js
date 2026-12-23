import { h } from './dom.js';

const keys = (...names) => names.map(n => h('kbd', {}, n));

/** What the mouse does depends on whether the browser lets the page capture it. */
export const LOOK = { captured: 'Look around, after clicking the view', drag: 'Hold a button and drag to look around' };

/** Every control, grouped, for the Controls page. */
export function createControlsList() {
  const list = rows => h('dl.keys', {}, ...rows.map(([k, text]) => h('div', {}, h('dt', {}, ...k), h('dd', {}, text))));
  return h('div.controls', {},
    list([
      [keys('W', 'A', 'S', 'D'), 'Drive, or arrow keys'],
      [keys('Space'), 'Handbrake'],
      [keys('C'), 'Cruise control'],
      [keys('P'), 'Autopilot'],
      [keys('R'), 'Back on the road'],
    ]),
    list([
      [keys('V'), 'Wipers: auto, off, slow, fast'],
      [keys('H'), 'Headlights: auto, off, low, high'],
      [keys('Q', 'E'), 'Turn signals'],
      [keys('G'), 'Horn'],
      [keys('T'), 'Radio'],
      [keys('Esc'), 'Pause: time, storm, settings'],
    ]),
    list([
      [keys('Mouse'), h('span.look', {}, LOOK.captured)],
      [keys('O'), 'Outside view'],
      [keys('B'), 'Look back while held'],
      [keys('Gamepad'), 'Sticks steer and look, triggers are gas and brake'],
    ]));
}
