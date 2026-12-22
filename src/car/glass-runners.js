// The drops big enough to run. A few hundred on the CPU: each sits in the water texture like any other bead until the force
// on it beats the contact angle, then slides, wanders, swallows what it meets and leaves a thin broken trail.
// Also keeps a coarse map of how loaded with water each patch of glass is, which decides where drops start to run.
const CELL = 0.03;

export class Runners {
  /** field: WaterField to write into; force(m, out) and pane list with rects in metres; rnd: () => 0..1 */
  constructor(field, { force, rects, max, rnd }) {
    Object.assign(this, { field, force, rects, max, rnd }); this.n = 0;
    this.x = new Float32Array(max); this.y = new Float32Array(max); this.vx = new Float32Array(max); this.vy = new Float32Array(max);
    this.R = new Float32Array(max); this.trail = new Float32Array(max); this.age = new Float32Array(max); this.pane = new Uint8Array(max); this.ph = new Float32Array(max);
    const [w, h] = field.size; this.gw = Math.ceil(w / CELL); this.gh = Math.ceil(h / CELL); this.load = new Float32Array(this.gw * this.gh);
    this.f = [0, 0]; this.moving = 0; this.extra = 0; this.extras = new Float32Array(400 * 6); this.nExtra = 0;
  }
  clear() { this.n = 0; this.load.fill(0); this.nExtra = 0; }
  cell(x, y) { const i = Math.min(this.gw - 1, Math.max(0, x / CELL | 0)), j = Math.min(this.gh - 1, Math.max(0, y / CELL | 0)); return j * this.gw + i; }
  spawn(x, y, R, pane) { if (this.n >= this.max) return; const i = this.n++; this.x[i] = x; this.y[i] = y; this.vx[i] = this.vy[i] = 0; this.R[i] = R; this.trail[i] = 0.004; this.age[i] = 0; this.pane[i] = pane; this.ph[i] = this.rnd() * 100; }
  kill(i) { const j = --this.n; for (const a of [this.x, this.y, this.vx, this.vy, this.R, this.trail, this.age, this.pane, this.ph]) a[i] = a[j]; }
  /** leave a bead that belongs to the glass from now on */
  bead(x, y, R, slope = 0.7, dx = 0, dy = -1) {
    if (this.nExtra >= 400) return; const e = this.extras, o = this.nExtra++ * 6;
    e[o] = x; e[o + 1] = y; e[o + 2] = Math.max(R, this.field.mm * 1.15); e[o + 3] = slope; e[o + 4] = dx; e[o + 5] = dy;
  }

  /**
   * rain 0..1 water arriving, fill = seconds⁻¹ at which patches fill, swept(x, y) → true where a wiper passed this step.
   */
  step(dt, { fill, shares, swept }) {
    const { load, rnd, f, field } = this, A = field.iA.array, B = field.iB.array; let k = 0;
    if (fill > 0) for (let p = 0; p < this.rects.length; p++) { // only touch cells of real panes
      const r = this.rects[p], s = fill * dt * shares[p], i1 = Math.min(this.gw, Math.ceil((r[0] + r[2]) / CELL)), j1 = Math.min(this.gh, Math.ceil((r[1] + r[3]) / CELL));
      for (let j = r[1] / CELL | 0; j < j1; j++) for (let i = r[0] / CELL | 0; i < i1; i++) { const c = j * this.gw + i; if (load[c] < 1.6) load[c] += s; }
    }
    // full patches let go
    for (let t = 0; t < 14 && fill > 0; t++) {
      const p = rnd() * this.rects.length | 0, r = this.rects[p], x = r[0] + rnd() * r[2], y = r[1] + rnd() * r[3], l = load[this.cell(x, y)];
      if (l > 0.35 && rnd() < (l - 0.2) * dt * 22) { this.spawn(x, y, 1.5 + rnd() * 1.1, p); load[this.cell(x, y)] *= 0.6; }
    }
    for (let i = this.n - 1; i >= 0; i--) {
      const x = this.x[i], y = this.y[i], r = this.rects[this.pane[i]]; let R = this.R[i];
      if (swept && swept(x, y)) { this.kill(i); continue; }
      this.force(x, y, f, this.pane[i]); const F = Math.hypot(f[0], f[1]) + 1e-6; this.age[i] += dt; this.ph[i] += dt;
      // the glass is not equally clean everywhere: retention varies from spot to spot
      const spot = 0.75 + 0.5 * Math.abs(Math.sin(x * 731.3 + this.ph[i] * 0.05) * Math.cos(y * 517.7)), drive = F * R * R / (7.3 * 3.6 * spot) - 1;
      const want = drive > 0 ? Math.min(0.045 * drive + 0.02, 0.55) : 0, wob = Math.sin(y * 210 + this.ph[i] * 3.1) * 0.35 + Math.sin(x * 330 + y * 95) * 0.3;
      const dx = f[0] / F, dy = f[1] / F, a = 1 - Math.exp(-dt * (want > 0 ? 5 : 14));
      this.vx[i] += ((dx + dy * wob) * want - this.vx[i]) * a; this.vy[i] += ((dy - dx * wob) * want - this.vy[i]) * a;
      const v = Math.hypot(this.vx[i], this.vy[i]);
      if (v < 0.004) { if (this.age[i] > 0.6 && drive < 0) { this.kill(i); continue; } this.R[i] = Math.min(R + load[this.cell(x, y)] * dt * 0.5, 2.9); continue; } // stuck: it is just a bead now, and grows with the rain
      const nx = x + this.vx[i] * dt, ny = y + this.vy[i] * dt;
      // swallow the beads on the way, pay for the trail
      const c = this.cell(nx, ny), eat = Math.min(load[c], v * dt * R * 0.05 * 20); load[c] = Math.max(0, load[c] - v * dt * 2.2);
      let vol = R * R * R; vol += eat * R * R * v * dt * 260; vol *= 1 - Math.min(0.5, v * dt * 1.6); R = Math.min(Math.cbrt(vol), 2.8); this.R[i] = R;
      this.trail[i] -= v * dt;
      if (this.trail[i] <= 0) { const u = rnd(); this.trail[i] = (0.0025 + 0.018 * u * u * u) * (0.6 + R * 0.25); this.bead(x - this.vx[i] / v * R * 0.0016 + (rnd() - 0.5) * R * 0.0008, y - this.vy[i] / v * R * 0.0016 + (rnd() - 0.5) * R * 0.0008, 0.35 + rnd() * rnd() * R * 0.6); }
      if (nx < r[0] || nx > r[0] + r[2] || ny < r[1] || ny > r[1] + r[3] || R < 0.7) { this.kill(i); continue; }
      const st = 1 + Math.min(2.2, v * 9); A[k * 4] = nx; A[k * 4 + 1] = ny; A[k * 4 + 2] = x; A[k * 4 + 3] = y; B[k * 4] = R; B[k * 4 + 1] = st; B[k * 4 + 2] = 0.8; B[k * 4 + 3] = 1; k++;
      this.x[i] = nx; this.y[i] = ny;
    }
    this.moving = k;
    const e = this.extras; for (let i = 0; i < this.nExtra && k < field.maxDrops; i++, k++) { const o = i * 6; A[k * 4] = e[o]; A[k * 4 + 1] = e[o + 1]; A[k * 4 + 2] = e[o] - e[o + 4] * 1e-4; A[k * 4 + 3] = e[o + 1] - e[o + 5] * 1e-4; B[k * 4] = e[o + 2]; B[k * 4 + 1] = 1.15; B[k * 4 + 2] = e[o + 3]; B[k * 4 + 3] = 0; }
    this.extra = k - this.moving; this.nExtra = 0;
  }
}
