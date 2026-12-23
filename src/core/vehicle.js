// Pickup truck dynamics: 4-wheel suspension, tyre slip with a friction circle, automatic gearbox, wind and wet roads.
import { AXLES, BODY } from './dims.js';
import { groundHeight, surfaceAt, roadX, roadYaw, ROAD, hash } from './world.js';

const G = 9.81;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const TRUCK = { mass: 2050, Iz: 4300, a: 1.418, b: AXLES.rear - AXLES.front - 1.418, track: 0.82, hcg: 0.72, wheelR: 0.37, width: BODY.halfWidth * 2, length: BODY.tail - BODY.nose };
/** car.x, y, z is the centre of gravity. The body is drawn this far behind it, so that its axles are where the physics has them (core/view.js) */
export const SHIFT = -AXLES.front - TRUCK.a;
const GEARS = [2.8, 1.55, 1.0, 0.70], FINAL = 3.73, REV = -2.3, IDLE = 680, REDLINE = 4900;
const torque = rpm => { const x = rpm / 1000; return Math.max(0, 210 + 175 * x - 34 * x * x) * (1 - 0.25 * clamp((rpm - 3500) / 1400, 0, 1)) * (rpm > REDLINE ? 0 : 1); }; // ~435 Nm at 2600, breathless above 3500
const SURF = {
  asphalt: { mu: 1.0, wet: 0.70, roll: 0.013, bump: 0.0025 }, shoulder: { mu: 0.68, wet: 0.55, roll: 0.03, bump: 0.012 },
  gravel: { mu: 0.62, wet: 0.52, roll: 0.03, bump: 0.014 }, grass: { mu: 0.55, wet: 0.36, roll: 0.075, bump: 0.034 },
};
// smooth 1-D/2-D value noise for road roughness
const vn = (x, y, k) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); const a = hash(xi, yi, k), b = hash(xi + 1, yi, k), c = hash(xi, yi + 1, k), d = hash(xi + 1, yi + 1, k); return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v - 0.5; };

const WHEELS = [[TRUCK.a, TRUCK.track], [TRUCK.a, -TRUCK.track], [-TRUCK.b, TRUCK.track], [-TRUCK.b, -TRUCK.track]]; // forward, left of the centre: FL FR RL RR
const SPRING = [39000, 39000, 34000, 34000], NOSE = -BODY.nose - SHIFT, TAIL = -BODY.tail - SHIFT; // N/m; ends of the body ahead of the centre of gravity
const ROUND = 0.95, CIRCLES = [NOSE - ROUND, (NOSE + TAIL) / 2, TAIL + ROUND]; // the body, for collisions: three circles along it
/** sideways force of an axle: slip angle, friction, load, and the longitudinal force it already carries */
const tyre = (a, mu, N, fx) => { const cap = Math.sqrt(Math.max(0.05, 1 - (fx / Math.max(1, mu * N)) ** 2)); return -mu * N * cap * Math.sin(1.45 * Math.atan(8.2 / Math.sqrt(mu) * a)); };
const pedal = (cur, to, up, dn, dt) => cur + clamp(to - cur, -dn * dt, up * dt);

export function createVehicle(ctx) {
  const car = {
    // pose: world coordinates (doubles). y is the ground-plane reference of the body. yaw 0 faces −Z (west), + turns left
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
    vx: 0, vz: 0, vy: 0, yawRate: 0, pitchRate: 0, rollRate: 0,
    speed: 0,            // forward speed m/s, negative in reverse
    lateral: 0,          // sideways speed, + left
    accel: [0, 0, 0],    // body-frame acceleration felt by the driver: right, up, forward (m/s²)
    steer: 0,            // road-wheel angle rad, + left
    steeringWheel: 0,    // hand-wheel angle rad, + left (anticlockwise)
    throttle: 0, brake: 0, handbrake: 0, gear: 1, gearName: 'D', rpm: IDLE, engineLoad: 0,
    wheelSpin: 0,        // accumulated wheel angle
    slip: 0,             // 0..1 how much the tyres are sliding
    surface: ['asphalt', 'asphalt', 'asphalt', 'asphalt'], // FL FR RL RR
    offroad: 0, hydroplane: 0, bump: 0, odometer: 0,
    lights: 0,           // 0 off 1 low 2 high (what is actually on)
    lightMode: 'auto', wiperMode: 'auto', wiperSpeed: 0, // 0 off, 0.5 intermittent, 1 low, 2 high
    signal: 0, horn: false, engineOn: true, // engineOn goes false for a few seconds when a crash stalls it
    autopilot: false, cruise: 0, holdSpeed: 0, // holdSpeed: what the autopilot keeps when no cruise speed is set
    suspension: [0, 0, 0, 0],
    collide: null,       // set by props: (x, z, r) => [{x,z,r,type:'hard'|'soft',id}]
  };
  let shiftT = 0, steerIn = 0, lastV = [0, 0, 0], stall = 0, crashAt = -1e9;
  const facing = () => (Math.cos(car.yaw) >= 0 ? 1 : -1); // 1 westbound (−Z), −1 eastbound

  /** Back into the right-hand lane at `z`, pointing along the road. dir: 1 west, −1 east; by default the way the truck already faces. */
  car.reset = (z = car.z, dir = facing()) => {
    // not on top of another vehicle: back up until there is room to pull out around it
    const list = ctx.traffic || []; for (let k = 0; k < 6; k++) { const v = list.find(o => (o.z - z) * -dir > -o.length / 2 - 9 && (o.z - z) * -dir < o.length / 2 + 26 && o.dir === -dir); if (!v) break; z = v.z + dir * (v.length / 2 + 30); }
    car.z = z; car.x = roadX(z) + dir * ROAD.laneWidth * 0.5; car.yaw = roadYaw(z) + (dir > 0 ? 0 : Math.PI); car.y = groundHeight(car.x, z);
    car.vx = car.vz = car.vy = car.yawRate = car.pitchRate = car.rollRate = 0; car.pitch = car.roll = 0; car.speed = 0; car.gear = 1; car.steer = steerIn = 0; lastV = [0, 0, 0];
    car.engineOn = true; stall = 0; ap.lane = ap.want = 1; ap.stuck = 0;
  };
  car.setSpeed = v => { car.vx = -Math.sin(car.yaw) * v; car.vz = -Math.cos(car.yaw) * v; car.speed = v; lastV = [car.vx, 0, car.vz]; car.gear = v < 9 ? 1 : v < 17 ? 2 : v < 27 ? 3 : 4; };

  // ---- autopilot: holds the lane, keeps its distance, and overtakes when the other lane is clear for long enough
  const ap = { lane: 1, want: 1, stuck: 0 };    // lane 1 = ours, −1 = the oncoming one
  function autopilotInput(inp, dt) {
    const d = facing(), half = ROAD.laneWidth * 0.5, v = car.speed;
    let target = (car.cruise || car.holdSpeed || 27) * (1 - 0.35 * ctx.storm.rain), brake = 0, lead = null, gap = 1e9, oncoming = 1e9, beside = false;
    for (const o of ctx.traffic || []) {
      const ahead = (car.z - o.z) * d, u = (o.x - roadX(o.z)) * d, g = ahead - o.length / 2 - TRUCK.length / 2;
      if (o.dir === -d || (u > 0 && o.speed < 1)) { if (u > -0.6 && ahead > -(o.length / 2 + 14) && ahead < 260) beside ||= ahead < 40; if (u > -0.6 && ahead > 0 && g < gap) { gap = g; lead = o; } }
      else if (ahead > -8 && g < oncoming) oncoming = g;
    }
    const lv = lead ? (lead.dir === -d ? lead.speed : 0) : 0;
    if (lead) {
      const closing = Math.max(target, lv + 5) - lv, need = (gap + lead.length + 30) / Math.max(closing, 3); // seconds spent in the other lane
      const clear = oncoming > (Math.max(v, 12) + 31) * (need + 3) && (lv < 1 || ctx.storm.rain < 0.35);
      if (ap.want > 0) { if (clear && lv < target - 1.5 && gap < 45 + v * 1.6) ap.want = -1; } else if (!clear && gap > 14 && gap < 200) ap.want = 1;
      if (ap.want < 0) target = Math.min(44, Math.max(target, lv + 5));
    }
    if (ap.want < 0 && !beside && gap > 120) ap.want = 1; // past it
    ap.lane += clamp(ap.want - ap.lane, -dt * 0.62, dt * 0.62);
    if (lead && ap.lane > -0.35) { // still behind it
      target = Math.min(target, Math.max(0, lv + (gap - (7 + 1.9 * lv)) * 0.22));
      const need = Math.max(0, v - lv) ** 2 / (2 * Math.max(gap - 5, 0.5)); if (need > 1.6 || (gap < 5 && v > lv)) brake = clamp(need / 7, 0.15, 1);
    }
    const look = 8 + Math.abs(v) * 1.1, zt = car.z - d * look, e2 = ap.lane * (1.5 - 0.5 * ap.lane * ap.lane), xt = roadX(zt) + d * half * e2; // eased lane change
    const want = Math.atan2(-(xt - car.x) * 1, d * look); let e = want - car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
    const dv = target - v;
    ap.stuck = target > 3 && Math.abs(v) < 0.6 && ctx.state.mode !== 'paused' ? ap.stuck + dt : 0;
    if (ap.stuck > 4) { car.reset(); ctx.bus.emit('reset'); }
    return { ...inp, steerDirect: clamp(Math.atan(2 * (TRUCK.a + TRUCK.b) * Math.sin(e) / look) * (1 + 0.012 * v ** 2 / 9), -0.5, 0.5), throttle: brake ? 0 : clamp(dv * 0.25 + 0.22, 0, 0.8), brake: Math.max(brake, clamp(-dv * 0.12 - 0.15, 0, 0.6)), handbrake: 0 };
  }

  const H = 1 / 240;
  car.step = (dt, input) => {
    let inp = input;
    if (car.autopilot) { if (Math.abs(input.steer) > 0.05 || input.brake > 0.05) { car.autopilot = false; ctx.bus.emit('autopilot', false); } else inp = autopilotInput(input, dt); } else ap.lane = ap.want = 1;
    // ---- driver controls
    const v = Math.abs(car.speed), L = TRUCK.a + TRUCK.b;
    const maxSteer = Math.min(0.56, Math.atan(L * (input.analog ? 9 : 6.8) / Math.max(v * v, 1)) + 0.012);
    if (inp.steerDirect !== undefined) { car.steer += clamp(inp.steerDirect - car.steer, -0.5 * dt, 0.5 * dt); steerIn = car.steer / maxSteer; }
    else {
      const rate = input.analog ? 9 : (inp.steer === 0 || Math.sign(inp.steer) !== Math.sign(steerIn) ? 3.4 : 1.9);
      steerIn += clamp(inp.steer - steerIn, -rate * dt, rate * dt); car.steer = steerIn * maxSteer;
    }
    car.steeringWheel = car.steer * 15.5;
    // brake pedal doubles as reverse when stopped
    let thr = inp.throttle, brk = inp.brake;
    if (car.gear >= 0 && brk > 0.1 && car.speed < 0.4 && thr < 0.05 && !car.autopilot) { car.gear = -1; shiftT = 0.25; }
    if (car.gear < 0) { if (thr > 0.1 && car.speed > -0.6) { car.gear = 1; shiftT = 0.25; } else { const t = thr; thr = brk; brk = t; } }
    if (car.cruise && !car.autopilot && inp.throttle < 0.05 && car.gear > 0) { if (brk > 0.05) { car.cruise = 0; ctx.bus.emit('cruise', 0); } else thr = clamp((car.cruise - car.speed) * 0.35 + 0.2, 0, 0.85); }
    car.throttle = pedal(car.throttle, thr, 3.2, 6, dt); car.brake = pedal(car.brake, brk, 4, 8, dt); car.handbrake = inp.handbrake;
    car.gearName = car.gear < 0 ? 'R' : 'D';

    if (!car.engineOn && ((stall -= dt) < 0 || (stall < 2.2 && thr > 0.3))) car.engineOn = true;
    // whole substeps every frame, so the distance covered per frame follows the frame time exactly
    const t = Math.min(dt, 0.1), n = Math.max(1, Math.ceil(t / H - 1e-6)); for (let i = 0; i < n; i++) sub(t / n);
    // felt acceleration (smoothed) for the camera and sound
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const ax = (car.vx - lastV[0]) / dt, ay = (car.vy - lastV[1]) / dt, az = (car.vz - lastV[2]) / dt; lastV[0] = car.vx; lastV[1] = car.vy; lastV[2] = car.vz;
    const k = 1 - Math.exp(-dt * 14), felt = car.accel;
    felt[0] += (clamp(ax * c - az * s, -30, 30) - felt[0]) * k; felt[1] += (clamp(ay, -30, 30) - felt[1]) * k; felt[2] += (clamp(-ax * s - az * c, -30, 30) - felt[2]) * k;
    car.odometer += car.speed * dt;
  };

  const N = [0, 0, 0, 0], mus = [0, 0, 0, 0]; // load and friction of each wheel
  function sub(h) {
    const T = TRUCK, sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
    const fx = -sn, fz = -cs, lx = -cs, lz = sn;               // forward and left unit vectors (x,z)
    let u = car.vx * fx + car.vz * fz, v = car.vx * lx + car.vz * lz; const au = Math.abs(u);
    // ---- suspension: ground under each corner
    const cS = 3900; let Fz = 0, Mp = 0, Mr = 0, off = 0, bump = 0, roll = 0;
    const wet = ctx.storm.wet, rain = ctx.storm.rain;
    const hyd = clamp((au - 24) / 14, 0, 1) * clamp((rain - 0.45) * 2.2, 0, 1); car.hydroplane = hyd;
    for (let i = 0; i < 4; i++) {
      const lf = WHEELS[i][0], ll = WHEELS[i][1], wx = car.x + fx * lf + lx * ll, wz = car.z + fz * lf + lz * ll; const sf = surfaceAt(wx, wz), S = SURF[sf]; car.surface[i] = sf;
      const rough = (vn(wx * 1.1, wz * 1.1, 3) + 0.5 * vn(wx * 3.1, wz * 3.1, 5)) * S.bump * 2;
      const gnd = groundHeight(wx, wz) + rough;
      const y = car.y + lf * Math.sin(car.pitch) + ll * Math.sin(car.roll);       // body corner height; pitch + nose up, roll + left side up
      const vyW = car.vy + lf * car.pitchRate + ll * car.rollRate;
      const comp = gnd - y; const prev = car.suspension[i]; car.suspension[i] = comp; const vg = clamp((comp - prev) / h + vyW, -3, 3); // ground vertical speed
      const stat = T.mass * G * (i < 2 ? T.b : T.a) / (T.a + T.b) / 2;
      let F = stat + SPRING[i] * comp + cS * (vg - vyW); if (comp > 0.11) F += 160000 * (comp - 0.11); F = clamp(F, 0, 60000);
      N[i] = F; Fz += F; Mp += F * lf; Mr += F * ll; bump += Math.abs(vg) * 0.25;
      mus[i] = S.mu + (S.wet - S.mu) * wet; if (sf === 'asphalt') mus[i] *= 1 - 0.55 * hyd; if (sf !== 'asphalt') off += 0.25; roll += F * S.roll;
    }
    car.offroad = off; car.bump += (bump - car.bump) * 0.06;
    // ---- engine and gearbox
    const ratio = (car.gear > 0 ? GEARS[car.gear - 1] : REV) * FINAL; const wr = u / T.wheelR * ratio * 9.5493;
    const rpmT = car.engineOn ? Math.max(IDLE + car.throttle * 1100, wr) : 0; car.rpm += (rpmT - car.rpm) * Math.min(1, h * (shiftT > 0 ? 5 : 11));
    shiftT -= h;
    if (car.gear > 0 && shiftT < -0.6) {
      const upAt = 1750 + car.throttle * car.throttle * 2700, dnAt = 1050 + car.throttle * car.throttle * 1500;
      if (wr > upAt && car.gear < 4) { car.gear++; shiftT = 0.3; ctx.bus.emit('shift', car.gear); } else if (wr < dnAt && car.gear > 1) { car.gear--; shiftT = 0.25; ctx.bus.emit('shift', car.gear); }
    }
    const conv = 1 + 0.55 * clamp(1 - Math.abs(wr) / 1700, 0, 1);
    let Fd = shiftT > 0 || !car.engineOn ? 0 : torque(car.rpm) * car.throttle * ratio * 0.65 * conv / T.wheelR;
    if (Math.abs(wr) > REDLINE || u < -8) Fd = 0;
    if (car.throttle < 0.05) Fd += car.gear > 0 ? (u < 1.6 ? 700 * (1 - u / 1.6) * (car.brake > 0.05 || car.handbrake ? 0 : 1) : -28 * ratio * clamp(u / 6, 0, 1)) : 0;
    car.engineLoad += (car.throttle - car.engineLoad) * 0.02;
    // ---- longitudinal
    const muF = (mus[0] + mus[1]) / 2, muR = (mus[2] + mus[3]) / 2, NF = N[0] + N[1], NR = N[2] + N[3];
    const dirU = clamp(u / 0.4, -1, 1); const Bk = car.brake * 17500, Hb = car.handbrake * 7000;
    let FxF = -dirU * Math.min(Bk * 0.62, muF * NF * 0.93), FxR = Fd - dirU * (Bk * 0.38 + Hb); // ABS on the front
    const capR = muR * NR; let spin = 0; if (Math.abs(FxR) > capR) { spin = Math.min(1, Math.abs(FxR) / capR - 1); FxR = Math.sign(FxR) * capR * 0.93; }
    // ---- lateral, blended to kinematic at walking pace
    const lowK = clamp((au - 0.8) / 3, 0, 1); const ua = Math.max(au, 1.5);
    const aF = Math.atan2(v + T.a * car.yawRate, ua) - car.steer * Math.sign(u || 1), aR = Math.atan2(v - T.b * car.yawRate, ua);
    let FyF = tyre(aF, muF, NF, FxF), FyR = tyre(aR, muR, NR, FxR) * (car.handbrake > 0.5 && au > 2 ? 0.45 : 1);
    const slip = Math.max(clamp((Math.abs(aF) - 0.10) * 5, 0, 1), clamp((Math.abs(aR) - 0.10) * 5, 0, 1), spin, car.handbrake && au > 2 ? 0.7 : 0) * clamp(au / 4, 0, 1); car.slip += (slip - car.slip) * 0.03;
    // ---- air, wind, slope
    const Wx = ctx.storm.wind[0], Wz = ctx.storm.wind[1], g = 1 + ctx.storm.gust * 0.5 * Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.41 + 1); const rx = Wx * g - car.vx, rz = Wz * g - car.vz;
    const rf = rx * fx + rz * fz, rl = rx * lx + rz * lz, V = Math.hypot(rf, rl); const Af = 0.98 * V * rf, Al = 2.1 * V * rl;
    const e = 1.2, gx = (groundHeight(car.x + fx * e, car.z + fz * e) - groundHeight(car.x - fx * e, car.z - fz * e)) / (2 * e), gl = (groundHeight(car.x + lx * e, car.z + lz * e) - groundHeight(car.x - lx * e, car.z - lz * e)) / (2 * e);
    const grav = Fz > 1000 ? T.mass * G : 0;
    let Ff = FxF * Math.cos(car.steer) - FyF * Math.sin(car.steer) * lowK + FxR + Af - roll * dirU - grav * gx, Fl = (FyF * Math.cos(car.steer) + FyR) * lowK + Al - grav * gl;
    let Mz = (T.a * FyF * Math.cos(car.steer) - T.b * FyR) * lowK + Al * 0.25;
    if (lowK < 1) { // static friction + no-slip steering at low speed
      const hold = 1 - lowK; Fl += -v * T.mass * 12 * hold; const want = u * Math.tan(car.steer) / (T.a + T.b); Mz += (want - car.yawRate) * T.Iz * 18 * hold;
      if (au < 0.25 && (car.brake > 0.05 || car.handbrake || (car.throttle < 0.02 && Math.abs(gx) < 0.03))) Ff -= u * T.mass * 25;
    }
    const lift = Fz < 1500; if (lift) { Ff = Af; Fl = Al; Mz = 0; }
    car.vx += (fx * Ff + lx * Fl) / T.mass * h; car.vz += (fz * Ff + lz * Fl) / T.mass * h; car.yawRate += Mz / T.Iz * h;
    // ---- body
    car.vy += (Fz / T.mass - G) * h;
    const aFwd = Ff / T.mass + G * gx, aLat = Fl / T.mass + G * gl;
    car.pitchRate += (Mp - (car.pitch - 0) * 0 + T.mass * aFwd * T.hcg * 0.62) / 3600 * h - car.pitchRate * 0.6 * h; car.rollRate += (Mr - T.mass * aLat * T.hcg * -0.55) / 900 * h - car.rollRate * 0.6 * h;
    car.y += car.vy * h; car.pitch = clamp(car.pitch + car.pitchRate * h, -0.6, 0.6); car.roll = clamp(car.roll + car.rollRate * h, -0.6, 0.6);
    car.x += car.vx * h; car.z += car.vz * h; car.yaw += car.yawRate * h;
    car.wheelSpin += u / T.wheelR * h; car.speed = car.vx * fx + car.vz * fz; car.lateral = car.vx * lx + car.vz * lz;
    if (!Number.isFinite(car.x + car.y + car.z + car.yaw + car.vx)) { car.reset(Number.isFinite(car.z) ? car.z : 0); return; }
    // ---- obstacles: three circles along the body
    if (car.collide) for (const o of CIRCLES) {
      const cx = car.x + fx * o, cz = car.z + fz * o;
      for (const p of car.collide(cx, cz, ROUND)) {
        const dx = cx - p.x, dz = cz - p.z, d = Math.hypot(dx, dz) || 1e-3, pen = ROUND + p.r - d; if (pen <= 0) continue;
        const nx = dx / d, nz = dz / d, vn_ = car.vx * nx + car.vz * nz, sp = Math.hypot(car.vx, car.vz);
        if (p.type === 'soft') { const k = Math.exp(-h * 1.5); car.vx *= k; car.vz *= k; if (!p.hit) { p.hit = true; ctx.bus.emit('impact', { type: 'soft', speed: sp, id: p.id, x: p.x, z: p.z }); } continue; }
        car.x += nx * pen; car.z += nz * pen;
        // another vehicle moves and gives way; everything else stands still. Sheet metal folds: almost no bounce at speed.
        const o2 = p.id && ctx.traffic?.find(t => t.id === p.id), share = o2 ? (o2.type === 'semi' ? 0.94 : 0.5) : 1;
        const rel = vn_ - (o2 ? o2.dir * o2.speed * nz : 0); // closing speed along the contact normal
        if (rel < 0) {
          const hard = -rel, j = (1 + (hard > 5 ? 0.05 : 0.22)) * hard * share; car.vx += nx * j; car.vz += nz * j;
          if (o2) o2.speed = Math.max(0, o2.speed - o2.dir * nz * (1 - share) * hard);
          const rxz = (cx - car.x) * nz - (cz - car.z) * nx; car.yawRate += clamp(rxz * j * 0.17, -1.3, 1.3);
          if (hard > 0.8) {
            car.pitchRate -= Math.min(j, 12) * 0.03; ctx.bus.emit('impact', { type: 'hard', speed: hard, id: p.id, x: p.x, z: p.z });
            if (hard > 6 && ctx.time - crashAt > 1.5) {
              crashAt = ctx.time; const playing = ctx.state.mode === 'drive';
              if (playing && car.autopilot) { car.autopilot = false; ctx.bus.emit('autopilot', false); } if (car.cruise && playing) { car.cruise = 0; }
              if (hard > 12) { car.engineOn = false; stall = 3.5; }
              /** 'crash' {speed m/s, x, z, stalled}: anything harder than a bump. The view jolts, the glass may crack, the UI offers R */
              ctx.bus.emit('crash', { speed: hard, x: p.x, z: p.z, stalled: hard > 12 });
            }
          }
        }
      }
    }
  }
  car.reset(0);
  return car;
}
