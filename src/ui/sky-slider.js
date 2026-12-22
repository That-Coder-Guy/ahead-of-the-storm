// Time of day: a strip showing 24 hours of sky, with the sun's and moon's real paths drawn through it.
import { sunDirection, moonDirection } from '../core/astro.js';
import { h, svg, clamp } from './dom.js';
import { pictureSlider } from './picture-slider.js';
import { clock, daylightNote } from './format.js';

const DEG = 180 / Math.PI;
const HORIZON = 0.72;                   // fraction of the strip's height where the ground starts
const STEP = 5;                         // minutes

// Sky colour by sun altitude in degrees: [altitude, overhead, near the horizon]
const SKY = [
  [-18, [6, 8, 15], [11, 14, 23]],
  [-11, [11, 17, 34], [25, 31, 49]],
  [-6, [22, 34, 63], [74, 68, 90]],
  [-2.5, [40, 60, 96], [176, 108, 80]],
  [1, [64, 92, 134], [226, 143, 78]],
  [6, [76, 118, 165], [230, 184, 128]],
  [14, [72, 125, 182], [204, 207, 192]],
  [35, [58, 118, 186], [168, 200, 219]],
  [75, [48, 108, 180], [156, 195, 221]],
];
function skyAt(altitude) {
  let i = 0;
  while (i < SKY.length - 2 && altitude > SKY[i + 1][0]) i++;
  const [a0, z0, h0] = SKY[i], [a1, z1, h1] = SKY[i + 1], t = clamp((altitude - a0) / (a1 - a0), 0, 1);
  const lerp = (p, q) => `rgb(${p.map((c, k) => Math.round(c + (q[k] - c) * t)).join(' ')})`;
  return [lerp(z0, z1), lerp(h0, h1)];
}

/** Height in the strip for a direction's y component (sine of altitude). */
const yFor = (sine, H) => H * HORIZON - sine * (sine > 0 ? H * HORIZON - 14 : H * (1 - HORIZON) * 1.6);

function paintSky(canvas, W, H) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const g = canvas.getContext('2d'); if (!g) return;
  g.scale(dpr, dpr);
  const ground = H * HORIZON;
  for (let x = 0; x < W; x += 2) {      // each column is the sky at that minute, seen from overhead down to the horizon
    const alt = Math.asin(sunDirection((x + 1) / W * 24)[1]) * DEG, [top, low] = skyAt(alt);
    const fill = g.createLinearGradient(0, 0, 0, ground); fill.addColorStop(0, top); fill.addColorStop(1, low);
    g.fillStyle = fill; g.fillRect(x, 0, 2, ground);
  }
  g.fillStyle = '#171c16'; g.fillRect(0, ground, W, H - ground);
}

function pathLine(direction, W, H, visible) {
  let d = '', pen = false;
  for (let i = 0; i <= 144; i++) {
    const s = direction(i / 6)[1];
    if (!visible(s)) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${(i / 144 * W).toFixed(1)} ${yFor(s, H).toFixed(1)}`; pen = true;
  }
  return d;
}

export function createSkySlider({ sunrise, sunset, get, set }) {
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const paths = svg({ class: 'paths' });
  const sun = h('i.sun'), moon = h('i.moon');
  const cursor = h('span.cursor', {}, moon, sun);
  let H = 1;

  return pictureSlider({
    name: 'Time of day', className: 'sky',
    picture: [canvas, paths, cursor],
    axis: [
      { at: 0, text: 'Midnight', cls: 'optional' },
      { at: sunrise / 24, text: `Sunrise ${clock(sunrise)}`, short: clock(sunrise) },
      { at: 0.5, text: 'Noon' },
      { at: sunset / 24, text: `Sunset ${clock(sunset)}`, short: clock(sunset) },
    ],
    picks: [
      { text: 'Dawn', value: 5.75 },    // twenty minutes before the sun shows
      { text: 'Noon', value: 12 },
      { text: 'Afternoon', value: 17, extra: true },
      { text: 'Golden hour', value: 20.75 }, // the sun is a hand's breadth above the horizon
      { text: 'Dusk', value: 21.25 },
      { text: 'Night', value: 23 },
    ],
    pickTolerance: 0.06, // hours
    get, set,
    range: () => ({ min: 0, max: 1440 - STEP, step: STEP }),
    toInput: hours => hours * 60, fromInput: minutes => minutes / 60,
    fraction: hours => hours / 24, fromFraction: f => clamp(Math.round(f * 1440 / STEP) * STEP, 0, 1440 - STEP) / 60,
    describe: hours => ({ value: clock(hours), detail: daylightNote(hours, sunrise, sunset) }),
    layout(W, height) {
      H = height; paintSky(canvas, W, H);
      const tick = t => `<path class="tick" d="M${(t / 24 * W).toFixed(1)} ${H * HORIZON}V${H}"/>`;
      paths.setAttribute('viewBox', `0 0 ${W} ${H}`);
      paths.innerHTML = `<path class="moon-path" d="${pathLine(moonDirection, W, H, s => s > 0)}"/>`
        + `<path class="sun-path below" d="${pathLine(sunDirection, W, H, s => s < 0.02)}"/>`
        + `<path class="sun-path" d="${pathLine(sunDirection, W, H, s => s > -0.02)}"/>`
        + `<path class="horizon" d="M0 ${H * HORIZON}H${W}"/>` + tick(sunrise) + tick(12) + tick(sunset);
    },
    place(hours, x) {
      cursor.style.transform = `translateX(${x.toFixed(1)}px)`;
      const s = sunDirection(hours)[1], m = moonDirection(hours)[1];
      sun.style.top = `${yFor(s, H).toFixed(1)}px`; sun.classList.toggle('set', s < -0.01);
      moon.style.top = `${yFor(m, H).toFixed(1)}px`; moon.hidden = m < 0.02 || s > 0;
    },
  });
}
