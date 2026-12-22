// How fast gust waves travel in each of the two air masses (x, z m/s): warm inflow ahead of the storm, cold outflow behind the gust front.
const out = [0, 0, 0, 0];
export function stormVelocity(storm) {
  const s = storm.s, k = Math.max(0.25, storm.strength ?? 1);
  // waves keep some of their speed when the mean wind drops, otherwise calm air would freeze the pattern
  out[0] = 1.5; out[1] = -4.6;
  const decay = s > 300 ? Math.max(0.35, 1 - (s - 300) / 9000) : 1;
  out[2] = 2.6 * k * decay; out[3] = 21 * k * decay;
  return out;
}
