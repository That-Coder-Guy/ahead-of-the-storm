// Sun, moon and star orientation for central Nebraska (41.2°N 99°W) in mid June, clock time = CDT.
// Axes: +X north, +Z east, +Y up.
const LAT = 41.2 * Math.PI / 180;
const SOLAR_NOON = 13.6;              // CDT
const SUN_DEC = 23.1 * Math.PI / 180;
const MOON_DEC = -9 * Math.PI / 180;
const MOON_LAG = 9.1;                 // moon transits this many hours after the sun (waxing gibbous)

function horizontal(H, dec) {
  const sl = Math.sin(LAT), cl = Math.cos(LAT), sd = Math.sin(dec), cd = Math.cos(dec);
  return [cl * sd - sl * cd * Math.cos(H), sl * sd + cl * cd * Math.cos(H), -cd * Math.sin(H)];
}
const hourAngle = t => (t - SOLAR_NOON) * Math.PI / 12;

export const sunDirection = t => horizontal(hourAngle(t), SUN_DEC);
export const moonDirection = t => horizontal(hourAngle(t - MOON_LAG), MOON_DEC);
/** Rotation of the celestial sphere (radians) about the pole for star fields. */
export const siderealAngle = t => hourAngle(t) * 1.0027 + 1.4;
/** Unit vector to the north celestial pole. */
export const POLE = [Math.cos(LAT), Math.sin(LAT), 0];

const cosH0 = -Math.tan(LAT) * Math.tan(SUN_DEC);
const refr = 0.07; // hours gained by refraction and the solar disc
export const SUNRISE = SOLAR_NOON - Math.acos(cosH0) * 12 / Math.PI - refr;
export const SUNSET = SOLAR_NOON + Math.acos(cosH0) * 12 / Math.PI + refr;
