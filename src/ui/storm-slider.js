// Distance to the storm: a county road map with west on the left, as the drive runs. The grid is the real one-mile
// section grid at the scale of the slider, and the rain area behind the front is the size it is in the simulation.
import { h, svg, clamp } from './dom.js';
import { pictureSlider } from './picture-slider.js';
import { KM_PER_MILE, isMetric, stormNote } from './format.js';

const NEAR = -2 * KM_PER_MILE;          // km; the front can sit two miles past the truck: in the rain from the start
const FAR = 40.5 * KM_PER_MILE, EDGE = -3.4 * KM_PER_MILE; // what the map shows at its left and right ends
const fraction = km => (FAR - km) / (FAR - EDGE);

/** A bowed line across the map: furthest east where it crosses the highway. */
const bow = (dx, H, sweep) => `M${dx - sweep} -4Q${dx + sweep} ${H / 2} ${dx - sweep} ${H + 4}`;
function band(from, to, H) {            // area between two bowed lines, x measured west (negative) from the front
  const w = 13;
  return `${bow(-from, H, w)}L${-to - w} ${H + 4}Q${-to + w} ${H / 2} ${-to - w} -4Z`;
}
/** Cold-front triangles, as on a surface weather map, pointing the way the front moves. */
function teeth(H) {
  const w = 13, n = 4, out = [];
  const at = t => { const y = -4 + (H + 8) * t, k = 2 * t * (1 - t); return [-w + 2 * w * k, y]; };
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) / n, [x0, y0] = at(c - 0.062), [x1, y1] = at(c + 0.062), [x, y] = at(c);
    out.push(`M${x0.toFixed(1)} ${y0.toFixed(1)}L${(x + 10).toFixed(1)} ${y.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}Z`);
  }
  return out.join('');
}

const TRUCK = '<g><rect x="-11" y="-4.5" width="22" height="9"/><rect class="cab" x="-5" y="-3" width="3" height="6"/><rect class="cab" x="3" y="-3" width="6.5" height="6"/></g>';

export function createStormSlider({ settings, get, set, west }) {
  const map = svg({ class: 'map' }), front = svg({ class: 'front', overflow: 'visible' });
  const truck = svg({ class: 'truck', width: 1, height: 1 }, TRUCK), cursor = h('span.cursor', {}, front);
  const step = () => (isMetric(settings) ? 1 : 0.5 * KM_PER_MILE);
  const snap = km => clamp(Math.round(km / step()) * step(), NEAR, 40 * KM_PER_MILE);

  return pictureSlider({
    name: 'Distance to the storm', className: 'storm',
    picture: [map, cursor, truck],
    axis: () => (isMetric(settings) ? [60, 40, 20, 0].map((v, i) => ({ at: fraction(v), text: i ? `${v}` : `${v} km` }))
      : [40, 30, 20, 10, 0].map((v, i) => ({ at: fraction(v * KM_PER_MILE), text: i ? `${v}` : `${v} mi`, cls: i & 1 ? 'optional' : '' }))),
    picks: [                            // same order as the map, west to east
      { text: 'On the horizon', value: 32 * KM_PER_MILE },
      { text: 'Halfway', value: 15 * KM_PER_MILE, extra: true },
      { text: 'Closing in', value: 6 * KM_PER_MILE },
      { text: 'Close', value: 2.5 * KM_PER_MILE },
      { text: 'On top of you', value: NEAR },
    ],
    pickTolerance: 0.45,
    get, set,
    rtl: true,                          // the arrow keys then move the front the way they point
    range: () => { const u = isMetric(settings) ? 1 : KM_PER_MILE; return { min: Math.ceil(NEAR / u), max: Math.round(40 * KM_PER_MILE / u), step: step() / u }; },
    toInput: km => km / (isMetric(settings) ? 1 : KM_PER_MILE), fromInput: v => v * (isMetric(settings) ? 1 : KM_PER_MILE),
    fraction, fromFraction: f => snap(FAR - f * (FAR - EDGE)),
    describe: km => stormNote(km, settings, west()),
    layout(W, H) {
      const mile = W / ((FAR - EDGE) / KM_PER_MILE), zero = fraction(0) * W, mid = H / 2, px = km => km / KM_PER_MILE * mile;
      let roads = '';
      for (let i = -3; i <= 40; i++) { const x = (zero - i * mile).toFixed(1); roads += `M${x} 0V${H}`; }
      for (let y = mid % mile; y < H; y += mile) roads += `M0 ${y.toFixed(1)}H${W}`;
      map.setAttribute('viewBox', `0 0 ${W} ${H}`);
      map.innerHTML = `<path class="section" d="${roads}"/>`
        // a creek, the only thing out here that ignores the grid
        + `<path class="creek" d="M${W * 0.06} ${H + 2}C${W * 0.14} ${H * 0.55} ${W * 0.2} ${H * 1.05} ${W * 0.33} ${H * 0.72}S${W * 0.47} ${H * 0.95} ${W * 0.6} ${H * 0.8}S${W * 0.78} ${H * 0.7} ${W * 0.84} ${H + 2}"/>`
        + `<path class="highway-edge" d="M0 ${mid}H${W}"/><path class="highway" d="M0 ${mid}H${W}"/>`;
      truck.style.transform = `translate(${zero.toFixed(1)}px, ${mid}px)`;
      front.setAttribute('width', 1); front.setAttribute('height', H);
      front.innerHTML = '<defs><pattern id="ui-rain" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(24)"><path d="M1 0V5" class="rain-line"/></pattern></defs>'
        + `<path class="rain light" d="${band(px(8.5), px(21), H)}"/><path class="rain core" d="${band(px(0.8), px(8.5), H)}"/><path class="hatch" fill="url(#ui-rain)" d="${band(px(0.8), px(8.5), H)}"/>`
        + `<path class="line" d="${bow(0, H, 13)}"/><path class="teeth" d="${teeth(H)}"/>`;
    },
    place(km, x) { cursor.style.transform = `translateX(${x.toFixed(1)}px)`; },
  });
}
