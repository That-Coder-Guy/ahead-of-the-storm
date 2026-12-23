// The outer skin of the bed as functions: half width by place and height, the wheel arch, the round rear corner. The visible skin (cockpit-tail.js)
// and the body that casts the shadow (cockpit-exterior.js) both follow it. Truck space, metres; from the section tables of the measurements.
import { table } from '../core/dims.js';
import { ARCH_REAR } from '../core/body-lines.js';
import { curve, lerp, clamp, ss } from './cockpit-geo.js';

/** A smooth line through the points of a table, without overshoot: straight pieces would show as facets in the shine */
function rows(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0]), n = p.length, d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(q[0] - p[i][0], 1e-9)), m = p.map((_, i) => { if (!i) return d[0]; if (i === n - 1) return d[n - 2]; const a = d[i - 1], b = d[i]; if (a * b <= 0) return 0; const h0 = p[i][0] - p[i - 1][0], h1 = p[i + 1][0] - p[i][0], w0 = 2 * h1 + h0, w1 = h1 + 2 * h0; return (w0 + w1) / (w0 / a + w1 / b); });
  return x => { if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1]; let i = 0; while (x > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t; return p[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + p[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2); };
}
/** Half width of the smooth skin by height [y, x], without groove, channel and flare: at the cab, through the arch, ahead of the lamp */
const FRONT = rows([[1.211, 0.8925], [1.170, 0.9075], [1.140, 0.9165], [1.095, 0.931], [1.049, 0.945], [0.992, 0.955], [0.934, 0.961], [0.872, 0.9655], [0.809, 0.967], [0.757, 0.965], [0.707, 0.962], [0.647, 0.962], [0.585, 0.957], [0.533, 0.947], [0.504, 0.937], [0.474, 0.927], [0.431, 0.903], [0.415, 0.890], [0.380, 0.868]]);
const MIDDLE = rows([[1.211, 0.889], [1.170, 0.909], [1.143, 0.917], [1.112, 0.928], [1.081, 0.938], [1.053, 0.945], [1.025, 0.951], [0.993, 0.9555], [0.961, 0.9585], [0.923, 0.961], [0.885, 0.9615], [0.844, 0.962], [0.776, 0.961], [0.715, 0.959], [0.638, 0.956], [0.541, 0.943], [0.486, 0.926], [0.455, 0.912], [0.420, 0.893], [0.380, 0.868]]);
const REAR = rows([[1.211, 0.868], [1.170, 0.879], [1.150, 0.886], [1.123, 0.895], [1.068, 0.911], [1.041, 0.918], [0.996, 0.925], [0.933, 0.931], [0.867, 0.934], [0.816, 0.934], [0.717, 0.931], [0.657, 0.929], [0.585, 0.911], [0.525, 0.890], [0.471, 0.859], [0.453, 0.839], [0.420, 0.810]]);
/** The rear face [y, z]: gate and corners down to the sill, below that the corners alone, which sweep forward to the bumper */
export const rearZ = rows([[1.224, 2.883], [1.218, 2.888], [1.190, 2.914], [1.168, 2.934], [1.150, 2.948], [1.130, 2.954], [1.110, 2.958], [1.068, 2.965], [0.984, 2.969], [0.943, 2.970], [0.875, 2.967], [0.802, 2.962], [0.715, 2.957], [0.656, 2.956], [0.597, 2.946], [0.555, 2.934], [0.505, 2.916], [0.475, 2.898], [0.461, 2.881], [0.452, 2.858], [0.443, 2.80]]);
/** Lower edge by z, ahead of the arch and behind it */
export const hemFront = table([[0.410, 0.428], [1.284, 0.380]]), hemRear = table([[2.266, 0.419], [2.558, 0.433], [2.744, 0.443], [2.858, 0.452]]);
/** Tail lamp: height, front end, and m = metres outward from the gap beside the gate, along the skin. INNER: the wall of that gap */
export const LAMP = { y0: 0.816, y1: 1.171, z: 2.840, m: 0.010 }, INNER = 0.806, TREAD = 0.0875; /* TREAD: half the width of a tyre where it meets the road */

/** The wheel arch as a smooth line [z, y], with more points where the channel runs into it */
export const arch = (() => { const f = curve(ARCH_REAR.map(([z, y]) => [z, y, 0]), 900), out = [f[0].slice(0, 2)]; let run = 0; for (let i = 1; i < f.length; i++) { const [z, y] = f[i]; run += Math.hypot(z - f[i - 1][0], y - f[i - 1][1]); if (run > (y > 0.635 && y < 0.735 ? 0.006 : 0.020) || i === f.length - 1) { out.push([z, y]); run = 0; } } return out; })();
/** Away from the opening, at each of those points; along the lower edge at both ends */
export const archOut = arch.map(([, y], i) => { const a = arch[Math.max(0, i - 1)], b = arch[Math.min(arch.length - 1, i + 1)], s = i < arch.length / 2 ? -1 : 1, k = ss(0.56, 0.42, y); let z = a[1] - b[1], h = b[0] - a[0]; const l = Math.hypot(z, h); z = lerp(z / l, s, k); h = lerp(h / l, 0.05, k); const m = Math.hypot(z, h); return [z / m, h / m]; });
/** The band around it, in which the flare lies, is a strip of its own; the rest of the skin begins at its outer edge. Highest point of that edge, and its two flanks by height */
export const BAND = 0.112; const edge = arch.map(([z, y], i) => [z + archOut[i][0] * (BAND - 0.004), y + archOut[i][1] * (BAND - 0.004)]), crown = Math.max(...edge.map(p => p[1])), top = edge.findIndex(p => p[1] === crown);
export const CROWN = crown, TOP_Z = edge[top][0], bandFront = table(edge.slice(0, top + 1).map(([z, y]) => [y, z]).sort((a, b) => a[0] - b[0])), bandRear = table(edge.slice(top).map(([z, y]) => [y, z]).sort((a, b) => a[0] - b[0]));
/** Distance to the arch */
export const archGap = (z, y) => { let b = 1e9; for (let i = 1; i < arch.length; i++) { const [az, ay] = arch[i - 1], ez = arch[i][0] - az, ey = arch[i][1] - ay, t = clamp(((z - az) * ez + (y - ay) * ey) / (ez * ez + ey * ey)); b = Math.min(b, Math.hypot(z - az - ez * t, y - ay - ey * t)); } return b; };

/** Belt groove: the sheet steps in under a sharp edge at y 1.168 and swells out again. Lower channel: soft on top, a crisp round shoulder below */
export const groove = y => -0.0045 * (y > 1.163 ? ss(1.1705, 1.168, y) : 1 - ss(1.160, 1.142, y)), channel = y => -0.0115 * ss(0.722, 0.690, y) * ss(0.651, 0.661, y);
/** Half width of the outer skin of the bed. plain: without the pressed lines */
export function bedSkin(z, y, plain = false) {
  const base = z < 1.35 ? lerp(FRONT(y), MIDDLE(y), ss(0.4, 1.35, z)) : lerp(MIDDLE(y), REAR(y), Math.pow(clamp((z - 1.95) / 0.85), 1.25)); if (plain) return base;
  const d = z > 1.15 && z < 2.42 && y < 1 ? archGap(z, y) : 1; // the flare: a broad band standing out from the skin; the channel dies before it
  return base + groove(y) + channel(y) * ss(0.100, 0.140, d) + 0.0135 * ss(0.088, 0.048, d) - 0.003 * ss(0.016, 0, d);
}
const bends = (y, plain) => { const zr = rearZ(y), X = bedSkin(Math.min(zr - 0.05, 2.90), y, plain), r = Math.min(0.076, (X - INNER - 0.004) * 0.82); return [zr, X, r]; };
/** Where the rear corner starts and stops to bend, metres from the gap, and the z at which the side begins */
export const cornerEnds = (y, plain) => { const [zr, X, r] = bends(y, plain); return [X - r - INNER, X - r - INNER + r * Math.PI / 2, zr - r]; };
/** Plan of the rear corner at height y: the point m metres along the skin from the gap, `off` in front of it → [x, y, z] */
export function corner(m, y, off = 0, plain = false) {
  const [zr, X, r] = bends(y, plain), flat = X - r - INNER, bend = r * Math.PI / 2; if (m < flat) return [INNER + m, y, zr + off]; m -= flat;
  if (m < bend) { const a = m / r; return [X - r + Math.sin(a) * (r + off), y, zr - r + Math.cos(a) * (r + off)]; }
  const z = zr - r - (m - bend); return [bedSkin(z, y, plain) + off, y, z];
}
/** Heights of the rows of the skin: close together at the pressed lines */
export const ROWS = [0.444, 0.462, 0.48, 0.505, 0.53, 0.555, 0.58, 0.605, 0.63, 0.645, 0.650, 0.653, 0.656, 0.659, 0.664, 0.674, 0.688, 0.700, 0.711, 0.722, 0.735, 0.76, 0.785, 0.81, 0.835, 0.86, 0.88, 0.90, 0.915, 0.927, 0.935, 0.940, ...[0.0002, 0.0009, 0.002, 0.004].map(d => CROWN - d), CROWN, 0.948, 0.965, 0.99, 1.02, 1.05, 1.075, 1.10, 1.12, 1.135, 1.142, 1.150, 1.157, 1.163, 1.1665, 1.1678, 1.1692, 1.171, 1.176, 1.186, 1.198, 1.211].sort((a, b) => a - b);
