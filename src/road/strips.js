// The 32 m long pieces of road: tar snakes, cracks, patches and dips, painted with the 2-D canvas. Runs as a worker so that
// the page stays alive meanwhile (props/aside.js), or on the page itself where workers cannot paint. No imports: workers have no import map.
export const STRIP_LEN = 32;      // metres along the road per strip piece (divides 512, so it survives rebases)
export const STRIP_WIDTH = 12.8;  // metres across, centred on the road
export const STRIP_LAYERS = 4;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A wandering line from a to b (metres: [u, z]); every point also gets a relative width. */
function wander(r, a, b, amp, step = 0.12) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(L / step)), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  const w = [[0.9, r() * 6], [2.3, r() * 6], [5.1, r() * 6], [11, r() * 6]], k = [1, 0.5, 0.28, 0.12], pts = [];
  let jag = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = t * L; let o = 0; w.forEach((q, j) => { o += k[j] * Math.sin(s * q[0] + q[1]); });
    jag = jag * 0.72 + (r() - 0.5) * 0.45; o = (o * 0.45 + jag) * amp * Math.min(1, Math.min(t, 1 - t) * 12 + 0.25);
    pts.push([a[0] + (b[0] - a[0]) * t + nx * o, a[1] + (b[1] - a[1]) * t + ny * o, 0.75 + 0.5 * r()]);
  }
  return pts;
}

/** RGBA8 pixels of one piece. R tar, G open crack, B tone, A height (128 = neutral) */
export function drawStrip(layer, W, H) {
  const sx = W / STRIP_WIDTH, sy = H / STRIP_LEN, r = rng(911 + layer * 77);
  const canvas = fill => { const c = typeof document === 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d', { alpha: false, willReadFrequently: true }); g.fillStyle = fill; g.fillRect(0, 0, W, H); g.setTransform(sx, 0, 0, sy, W / 2, 0); g.lineCap = g.lineJoin = 'round'; return g; };
  const lines = canvas('#000');      // R tar, G open crack
  const body = canvas('#808000');    // R tone, G height (128 = neutral)
  lines.globalCompositeOperation = 'lighter';
  const stroke = (g, pts, width, style) => { // variable width, drawn as short segments
    g.strokeStyle = style;
    for (let i = 1; i < pts.length; i++) { g.lineWidth = width * (pts[i][2] + pts[i - 1][2]) * 0.5; g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke(); }
  };
  // The sealant is squeegeed over the crack: an uneven band that sometimes misses it
  const tar = (pts, width = 0.07) => { lines.globalCompositeOperation = 'lighten'; stroke(lines, pts, width, '#f00'); for (let i = 3; i < pts.length; i += 1 + (r() * 9 | 0)) if (r() < 0.3) { lines.fillStyle = '#e00000'; lines.beginPath(); lines.ellipse(pts[i][0], pts[i][1], width * (0.42 + r() * 0.22), width * (0.55 + r() * 0.9), 0, 0, 7); lines.fill(); } };
  const crack = (pts, width = 0.016, k = 1) => { lines.globalCompositeOperation = 'lighten'; stroke(lines, pts, width, `rgb(0,${255 * k | 0},0)`); stroke(body, pts, width * 9, 'rgba(118,112,0,0.35)'); };
  const across = (z, sealed, from = -4.35, to = 4.35, skew = 0.5) => {
    const pts = wander(r, [from, z + (r() - 0.5) * skew], [to, z + (r() - 0.5) * skew], 0.16);
    stroke(body, pts, 0.7, 'rgba(110,96,0,0.18)');                  // settled, darker with leaked water
    if (sealed) { tar(pts); if (r() < 0.55) { const k = pts.length * (0.2 + r() * 0.5) | 0, p = pts[k]; tar(wander(r, p, [p[0] + (r() < 0.5 ? 1 : -1) * (0.5 + r()), p[1] + (r() - 0.5) * 2.6], 0.14), 0.06); } }
    crack(pts, sealed ? 0.009 : 0.018, sealed ? 0.55 : 1);
  };
  const along = (u, z0, z1, sealed, amp = 0.12, width = 0.065) => { const pts = wander(r, [u, z0], [u + (r() - 0.5) * 0.25, z1], amp); if (sealed) tar(pts, width); else crack(pts, 0.015); return pts; };
  const alligator = (u, z, hw, hl) => {
    const g = 0.17, nx = Math.ceil(hw / g), nz = Math.ceil(hl / g), p = (i, j) => { const q = rng((i + 99) * 7919 + (j + 99) * 104729 + layer); return [u + (i + q() * 0.75) * g, z + (j + q() * 0.75) * g, 1]; };
    for (let i = -nx; i < nx; i++) for (let j = -nz; j < nz; j++) { const e = Math.hypot(i / nx, j / nz); if (e > 0.75 + r() * 0.3) continue; crack([p(i, j), p(i + 1, j)], 0.011, 0.9); crack([p(i, j), p(i, j + 1)], 0.011, 0.9); }
    body.fillStyle = 'rgba(96,84,0,0.45)'; body.beginPath(); body.ellipse(u, z, hw, hl, 0, 0, 7); body.fill();
  };
  const patch = (u0, z0, u1, z1, tone, seal = true) => {
    const j = () => (r() - 0.5) * 0.05; body.fillStyle = `rgba(${tone},${140 + r() * 14 | 0},0,0.93)`;
    const c = [[u0 + j(), z0 + j(), 1], [u1 + j(), z0 + j(), 1], [u1 + j(), z1 + j(), 1], [u0 + j(), z1 + j(), 1]];
    body.beginPath(); c.forEach((p, i) => (i ? body.lineTo(p[0], p[1]) : body.moveTo(p[0], p[1]))); body.closePath(); body.fill();
    // nothing older shows through the patch
    lines.globalCompositeOperation = 'source-over'; lines.fillStyle = '#000'; lines.fillRect(u0, z0, u1 - u0, z1 - z0);
    for (let i = 0; i < 4; i++) { const p = wander(r, c[i], c[(i + 1) % 4], 0.018); if (seal) tar(p, 0.075); else crack(p, 0.012, 0.8); }
  };
  const smear = (u, z, w, l, tone, a) => { const g = body.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(${tone},128,0,${a})`); g.addColorStop(1, `rgba(${tone},128,0,0)`); body.save(); body.translate(u, z); body.scale(w, l); body.fillStyle = g; body.beginPath(); body.arc(0, 0, 1, 0, 7); body.fill(); body.restore(); };
  // black tyre marks of a hard stop: two parallel streaks fading in
  const skid = (u, z0, len, drift) => { for (const o of [-0.8, 0.8]) for (let i = 0; i < 40; i++) { const t = i / 40; body.strokeStyle = `rgba(62,128,0,${0.05 + 0.28 * t * (r() < 0.12 ? 0.3 : 1)})`; body.lineWidth = 0.2; body.lineCap = 'butt'; body.beginPath(); body.moveTo(u + o + drift * t * t, z0 + len * t); body.lineTo(u + o + drift * (t + 0.025) ** 2, z0 + len * (t + 0.025)); body.stroke(); } body.lineCap = 'round'; };

  for (let i = 0; i < 5; i++) smear((r() - 0.5) * 8, r() * 32, 0.3 + r() * 0.8, 0.6 + r() * 3, r() < 0.6 ? 88 : 150, 0.35);
  if (layer === 0) {          // fair: thermal cracks, sealed in the last season but one
    across(6.4, true); across(20.6, true); across(27.3, false, -4.3, 0.3);
    along(-2.75, 9, 17.5, false); along(0.12, 1.5, 19, true, 0.05); along(4.02, 11, 25, false, 0.09);
  } else if (layer === 1) {   // heavily sealed
    across(3.2, true); across(13.8, true); across(14.9, true, -0.4, 4.3); across(25.4, true);
    along(0.1, 4, 28.5, true, 0.06, 0.08); const a = along(2.55, 2.5, 15.5, true, 0.2); along(-1.0, 12, 27, true, 0.22); along(-3.0, 1.5, 9, true, 0.16); along(3.3, 18, 30.5, false);
    for (let i = 12; i < a.length; i += 26) tar(wander(r, a[i], [a[i][0] + (r() - 0.5) * 1.6, a[i][1] + 0.5 + r() * 1.2], 0.1), 0.055);
  } else if (layer === 2) {   // patched
    across(2.6, true); across(29, true, -4.3, 1.4);
    alligator(-2.7, 21.5, 0.5, 2.6); alligator(-1.05, 23, 0.34, 1.2);
    patch(0.22, 7.2, 3.55, 13.4, 84); patch(-3.5, 14.2, -1.9, 16.1, 104); patch(2.1, 20.4, 3.3, 21.7, 66, false);
    along(0.1, 14, 30, true, 0.05); along(-3.9, 4, 13, false, 0.1);
    smear(-2.7, 26.6, 0.5, 0.5, 40, 0.8);                          // cold mix thrown in a hole
  } else {                    // good: one crack, a skid, some oil
    across(17.5, true); across(9.1, false, 0.4, 4.3); along(-0.12, 19, 30, true, 0.05);
    skid(1.9, 3.5, 11, 0.35); smear(1.75, 23.5, 0.16, 0.35, 34, 0.7); smear(1.85, 24.4, 0.07, 0.1, 34, 0.7); smear(-1.8, 12, 0.12, 0.2, 40, 0.6);
  }
  const [a, b] = [lines, body].map(g => new Uint32Array(g.getImageData(0, 0, W, H).data.buffer)); // little-endian: the low half holds R and G
  for (let i = 0; i < a.length; i++) a[i] = (a[i] & 0xffff) | (b[i] << 16);
  return new Uint8Array(a.buffer);
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = ({ data: [layer, W, H] }) => { const d = drawStrip(layer, W, H); self.postMessage(d, [d.buffer]); };
