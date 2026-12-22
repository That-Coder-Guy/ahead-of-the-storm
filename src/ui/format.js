// Turning simulation numbers into plain sentences. No DOM in here.
import { STORM_SPEED } from '../core/storm.js';

export const KM_PER_MILE = 1.609344;
const HIGHWAY_SPEED = 29;               // m/s, 65 mph

export const isMetric = settings => settings.units !== 'mph';

/** Whole minutes of the running clock. Rounded down, like the clock in the dashboard. */
const minuteOf = hours => Math.floor(hours * 60 + 1e-6);

export function clock(hours) {
  const minutes = ((minuteOf(hours) % 1440) + 1440) % 1440;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Between two moments as they are displayed, so that the sum always adds up for the reader. */
function span(from, to) {
  const total = minuteOf(to) - minuteOf(from), h = Math.floor(total / 60), m = total % 60;
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ');
}

/** What the light is doing at this hour. */
export function daylightNote(t, sunrise, sunset) {
  if (t < sunrise) return `Sunrise in ${span(t, sunrise)}`;
  if (t < sunset) return `Sunset in ${span(t, sunset)}`;
  return `${span(sunset, t)} after sunset`;
}

/** Nearest half mile, or nearest kilometre. */
export function distance(km, settings) {
  const metric = isMetric(settings), v = metric ? km : km / KM_PER_MILE;
  const r = metric ? Math.round(v) : Math.round(v * 2) / 2;
  return `${r || 0} ${metric ? 'km' : 'mi'}`;
}

export function speed(ms, settings) {
  return isMetric(settings) ? `${Math.round(ms * 3.6)} km/h` : `${Math.round(ms * 2.23694)} mph`;
}

/**
 * Headline and detail for the distance to the gust front. Negative km: it has already gone over.
 * west: how fast the truck is going toward the storm, m/s, or null on the title screen, where the drive has yet to start.
 */
export function stormNote(km, settings, west = null) {
  const behind = -km * 1000;            // same scale as storm.s, see ARCHITECTURE.md
  if (km > 0.75) {
    const closing = (west ?? HIGHWAY_SPEED) + STORM_SPEED;
    if (closing < 0.5) return { value: distance(km, settings), detail: 'You are outrunning it' };
    const minutes = km * 1000 / closing / 60;
    const when = minutes < 1.5 ? 'About a minute' : minutes < 90 ? `About ${Math.round(minutes)} min` : 'Over an hour';
    const how = west === null ? `at ${isMetric(settings) ? '105 km/h' : '65 mph'} west` : Math.abs(west) < 1.5 ? 'if you stay here' : 'at your speed';
    return { value: distance(km, settings), detail: `${when} away ${how}` };
  }
  if (behind < 300) return { value: 'Arriving', detail: 'The gust front is about to hit' };
  if (behind < 1500) return { value: 'Overhead', detail: 'Hard wind and dust, rain starting' };
  if (behind < 7500) return { value: 'Overhead', detail: 'Heavy rain, hail likely' };
  if (behind < 20000) return { value: `${distance(-km, settings)} past`, detail: 'Showers behind the storm' };
  return { value: `${distance(-km, settings)} past`, detail: 'The rain is ending' };
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Wind as [x, z] velocity (north, east) → the direction it blows from. */
export function windFrom([north, east]) {
  const a = Math.atan2(-east, -north);
  return POINTS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
}
