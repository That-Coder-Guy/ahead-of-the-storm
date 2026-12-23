// Pickup truck dynamics: 4-wheel suspension, tyre slip with a friction circle, automatic gearbox, wind and wet roads.
// The truck is a 1997 Chevrolet C1500 Work Truck: 4.3 V6 (L35), 4L60-E automatic, 3.08 axle, empty, driver aboard. Mass, centre of gravity and inertia
// were measured by NHTSA, the torque curve and the ratios are GM's; what no source gave is fitted. `node tools/drive-check.mjs` compares the result with road tests.
import { AXLES, BODY, WHEELS as RIM, table } from './dims.js';
import { groundHeight, surfaceAt, roadX, roadYaw, ROAD, hash } from './world.js';

const G = 9.81;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const TRUCK = { mass: 1927, Iz: 4705, Iy: 4382, Ix: 762, a: 1.418, b: AXLES.rear - AXLES.front - 1.418, trackF: RIM.trackF, trackR: RIM.trackR, hcg: 0.665, wheelR: RIM.rRoll, width: BODY.halfWidth * 2, length: BODY.tail - BODY.nose };
/** car.x, y, z is the centre of gravity. The body is drawn this far behind it, so that its axles are where the physics has them (core/view.js) */
export const SHIFT = -AXLES.front - TRUCK.a;
const BASE = TRUCK.a + TRUCK.b, RPM = 9.5493;      // wheelbase; rad/s → rev/min
export const STEERING = 15.5, LOCK = 0.604;        // hand wheel : road wheels (mean of the two), and how far they turn: three turns of the wheel, a 13.3 m circle

// ---- engine and gearbox
const GEARS = [3.06, 1.63, 1.0, 0.70], EFF = [0.86, 0.88, 0.91, 0.88], REV = -2.29, FINAL = 3.08, IDLE = 625, CUT = 5600, SPEED_CUT = 43.8;
/** Full throttle, Nm at rpm, as GM prints it; a hot day and the fan belt keep 7 % */
const full = table([[0, 230], [600, 285], [1000, 310], [1500, 326], [2000, 334], [2500, 341], [2800, 346], [3000, 344], [3500, 341], [4000, 330], [4400, 324], [4500, 315], [5000, 272], [5500, 217], [5600, 205]]);
const drag = n => 34 + 0.0125 * n;                  // what the engine itself takes to turn, Nm
/** How full the cylinders get. A throttle plate a fifth open already feeds a slowly turning engine most of what it can take */
const fill = (t, n) => { const x = 15400 / Math.max(n, 500); return (1 - Math.exp(-x * Math.pow(t, 1.4))) / (1 - Math.exp(-x)); };
/** Torque converter: what the pump takes is (rpm / K)²; K grows as the turbine catches up. 1650 rpm with the wheels held and the pedal down */
const K0 = 94.6, slack = table([[0, 1], [0.4, 1.02], [0.6, 1.06], [0.7, 1.10], [0.8, 1.18], [0.86, 1.28], [0.9, 1.42], [0.94, 1.75], [0.97, 2.4], [1, 9]]);
/** When the gearbox changes, m/s by throttle. Up: the chart for this axle to half throttle, from there straight to 4900 rpm. It goes down much later than it goes up, or it would hunt. */
const kmh = pts => { const f = table(pts.map(([t, v]) => [t, v / 3.6])); return t => f(t); };
const UP = [kmh([[0, 20], [0.1, 21], [0.2, 26], [0.3, 28], [0.4, 32], [0.5, 34], [1, 67]]), kmh([[0, 36], [0.1, 37], [0.2, 51], [0.3, 57], [0.4, 63], [0.5, 70], [1, 126]]), kmh([[0, 58], [0.1, 61], [0.2, 73], [0.3, 83], [0.4, 100], [0.45, 400]])];
const DOWN = [kmh([[0, 15], [0.5, 20], [0.75, 30], [1, 48]]), kmh([[0, 28], [0.3, 32], [0.5, 50], [0.75, 72], [1, 106]]), kmh([[0, 54], [0.25, 56], [0.5, 75], [0.7, 98], [0.85, 160]])];
const SHIFT_TIME = 0.45, LOCK_AT = 68 / 3.6;        // seconds a change takes, at 55 % torque; the converter locks above this speed in top gear

// mu: grip along the tyre (what the brakes get on all four wheels with ABS), dry and wet; sideways it is SIDE of that,
// the loaded front tyres less than the rear ones, so past the limit it ploughs straight on before the tail comes round.
export const DRAG = { air: 0.78, side: 3.2, roll: 0.0105 }; // N per (m/s)², head-on and from the side; per N of load on asphalt. From EPA's coast-down
const SIDE = [0.91, 1.02], SURF = {
  asphalt: { mu: 0.86, wet: 0.60, roll: DRAG.roll, bump: 0.0025 }, shoulder: { mu: 0.62, wet: 0.50, roll: 0.03, bump: 0.012 },
  gravel: { mu: 0.58, wet: 0.49, roll: 0.03, bump: 0.014 }, grass: { mu: 0.52, wet: 0.34, roll: 0.075, bump: 0.034 },
};
// smooth 1-D/2-D value noise for road roughness
const vn = (x, y, k) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); const a = hash(xi, yi, k), b = hash(xi + 1, yi, k), c = hash(xi, yi + 1, k), d = hash(xi + 1, yi + 1, k); return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v - 0.5; };

const WHEELS = [[TRUCK.a, TRUCK.trackF], [TRUCK.a, -TRUCK.trackF], [-TRUCK.b, TRUCK.trackR], [-TRUCK.b, -TRUCK.trackR]]; // forward, left of the centre: FL FR RL RR
// Wheel rates and dampers, N/m and N·s/m. The leaves of the live axle sit close together, so in roll they are softer than their rate (BAR < 0); a stabiliser bar holds the front.
const SPRING = [56000, 56000, 32000, 32000], DAMP = [3300, 3300, 2000, 2000], BAR = [45000 / (4 * TRUCK.trackF ** 2), (22000 - 2 * 32000 * TRUCK.trackR ** 2) / (4 * TRUCK.trackR ** 2)];
const ARM = 0.51, DIVE = 0.7; // height of the centre of gravity over the roll axis, with what the tyres add; share of braking and pulling that goes through the springs (the rest through the links)
const NOSE = -BODY.nose - SHIFT, TAIL = -BODY.tail - SHIFT; // ends of the body ahead of the centre of gravity
const ROUND = 0.95, CIRCLES = [NOSE - ROUND, (NOSE + TAIL) / 2, TAIL + ROUND]; // the body, for collisions: three circles along it
/** sideways force of an axle: slip angle, stiffness, friction, load, and the share of its grip the longitudinal force has already taken */
const FRONT = 6.5, REAR = 8.2, tyre = (a, B, mu, N, used) => -mu * N * Math.sqrt(Math.max(0.05, 1 - used * used)) * Math.sin(1.45 * Math.atan(B / Math.sqrt(mu) * a));
const slipFor = (g, B, mu) => Math.tan(Math.asin(Math.min(0.995, g)) / 1.45) / B * Math.sqrt(mu); // its inverse: the slip angle that uses the share g of the grip
/** The front wheels give way when they are pushed sideways (rubber bushings, the axle steering itself): radians per g */
const GIVE = 0.061;
/** Road-wheel angle for a steady curve. acc: sideways acceleration, + left. This is why an old pickup needs a good third of a turn where a car needs a nudge.
    front, rear: what each axle has to hold besides, against a side wind and the crown of the road, m/s² to the left; most: what the tyres are asked for at the most. */
const steerFor = (v, acc, mu, front = 0, rear = front, most = 9) => {
  const f = clamp(acc + front, -most, most), r = clamp(acc + rear, -most, most), slip = (a, B) => Math.sign(a) * slipFor(Math.abs(a) / (mu * G), B, mu);
  return clamp(BASE * acc / Math.max(v * v, 1) + slip(f, FRONT) - slip(r, REAR) + GIVE * f / G, -LOCK, LOCK);
};
const STAND = 400; // sideways and lengthways stiffness of tyres that stand, 1/s²: they give 7 mm on a grade of 30 %
const CASTOR = 0.17; // the front wheels want to roll where the truck goes: when it swings round faster than asked, they turn against it, radians per rad/s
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
    throttle: 0, brake: 0, handbrake: 0, gear: 1, gearName: 'D', rpm: IDLE,
    engineLoad: 0,       // 0..1 how full the cylinders are
    lockup: 0,           // 0..1 converter clutch; it closes in top gear
    abs: 0,              // 0..1 the brakes are pulsing
    wheelSpin: 0,        // accumulated wheel angle
    slip: 0,             // 0..1 how much the tyres are sliding
    surface: ['asphalt', 'asphalt', 'asphalt', 'asphalt'], // FL FR RL RR
    offroad: 0, hydroplane: 0, bump: 0, odometer: 0,
    lights: 0,           // 0 off 1 low 2 high (what is actually on)
    lightMode: 'auto', wiperMode: 'auto', wiperSpeed: 0, // 0 off, 0.5 intermittent, 1 low, 2 high
    drl: true,           // daytime running lamps: the engine runs, the lamps are off, the parking brake is released (main.js)
    signal: 0, horn: false, engineOn: true, // engineOn goes false for a few seconds when a crash stalls it
    cranking: false,     // the starter is turning it over
    cold: 0,             // 1 after a start from rest, 0 a few minutes later: fast idle, roaring fan
    autopilot: false, cruise: 0, holdSpeed: 0, // holdSpeed: what the autopilot keeps when no cruise speed is set
    suspension: [0, 0, 0, 0],
    collide: null,       // set by props: (x, z, r) => [{x,z,r,type:'hard'|'soft',id}]
  };
  let shiftT = 0, steerIn = 0, lastV = [0, 0, 0], stall = 0, crashAt = -1e9, ratio = GEARS[0] * FINAL, from = ratio, give = 0, pull = 0, push = 0, lockWait = 0, dry = false, strain = false, held = 0, shove = 0, twist = 0, mu = 0.8; // dry: no fuel; held: what the cruise control has added; mu: sideways grip of the front wheels, as the driver feels it; shove: how the wind and the crown push the truck to the left, m/s²; twist: what the wind asks of the front axle beyond its share, because it pushes ahead of the centre of gravity
  ctx.bus.on('start', e => { car.cold = e?.rolling ? 0 : 1; });
  const rest = [0, 0, 0];                             // how far the tyres of the standing truck are bent: forward, left (m), turned (rad)
  const facing = () => (Math.cos(car.yaw) >= 0 ? 1 : -1); // 1 westbound (−Z), −1 eastbound

  /** Back into the right-hand lane at `z`, pointing along the road. dir: 1 west, −1 east; by default the way the truck already faces. */
  car.reset = (z = car.z, dir = facing()) => {
    // not on top of another vehicle: back up until there is room to pull out around it
    const list = ctx.traffic || []; for (let k = 0; k < 6; k++) { const v = list.find(o => (o.z - z) * -dir > -o.length / 2 - 9 && (o.z - z) * -dir < o.length / 2 + 26 && o.dir === -dir); if (!v) break; z = v.z + dir * (v.length / 2 + 30); }
    car.z = z; car.x = roadX(z) + dir * ROAD.laneWidth * 0.5; car.yaw = roadYaw(z) + (dir > 0 ? 0 : Math.PI); car.y = groundHeight(car.x, z);
    car.vx = car.vz = car.vy = car.yawRate = car.pitchRate = car.rollRate = 0; car.pitch = car.roll = 0; car.speed = 0; car.gear = 1; ratio = from = GEARS[0] * FINAL; car.steer = steerIn = give = pull = push = held = shove = twist = 0; rest.fill(0); car.lockup = lockWait = 0; car.rpm = IDLE; lastV = [0, 0, 0];
    car.engineOn = true; car.cranking = false; stall = 0; ap.lane = ap.want = 1; ap.stuck = ap.trim = 0;
  };
  car.setSpeed = v => { car.vx = -Math.sin(car.yaw) * v; car.vz = -Math.cos(car.yaw) * v; car.speed = v; lastV = [car.vx, 0, car.vz]; car.gear = v < 7 ? 1 : v < 14 ? 2 : v < 19 ? 3 : 4; ratio = from = GEARS[car.gear - 1] * FINAL; car.lockup = v > LOCK_AT ? 1 : 0; car.rpm = Math.max(IDLE, v / TRUCK.wheelR * ratio * RPM); shiftT = 0; };

  // ---- autopilot: holds the lane, keeps its distance, and overtakes when the other lane is clear for long enough
  const ap = car.ap = { lane: 1, want: 1, stuck: 0, trim: 0 };    // lane 1 = ours, −1 = the oncoming one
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
      const closing = Math.max(target, lv + 5) - lv, need = (gap + lead.length + 30) / Math.max(closing, 3) + Math.max(0, lv + closing - v) * 0.4; // seconds spent in the other lane; with 200 hp the speed takes a while to come
      const clear = oncoming > (Math.max(v, lv + closing) + 31) * (need + 3) && (lv < 1 || ctx.storm.rain < 0.35);
      if (ap.want > 0) { if (clear && lv < target - 1.5 && gap < 45 + v * 1.6) ap.want = -1; } else if (!clear && gap > 14 && gap < 200) ap.want = 1;
      if (ap.want < 0) target = Math.min(42, Math.max(target, lv + 5));
    }
    if (ap.want < 0 && !beside && gap > 120) ap.want = 1; // past it
    ap.lane += clamp(ap.want - ap.lane, -dt * 0.62, dt * 0.62);
    if (lead && ap.lane > -0.35) { // still behind it
      target = Math.min(target, Math.max(0, lv + (gap - (7 + 1.9 * lv)) * 0.22));
      const need = Math.max(0, v - lv) ** 2 / (2 * Math.max(gap - 5, 0.5)); if (need > 1.6 || (gap < 5 && v > lv)) brake = clamp(need / 8, 0.15, 1);
    }
    const look = 8 + Math.abs(v) * 1.1, zt = car.z - d * look, e2 = ap.lane * (1.5 - 0.5 * ap.lane * ap.lane), xt = roadX(zt) + d * half * e2; // eased lane change
    const want = Math.atan2(-(xt - car.x), d * look); let e = want - car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
    if (v > 5) ap.trim = clamp(ap.trim + (car.x - roadX(car.z) - d * half * ap.lane) * d * 0.08 * dt * (1 - Math.min(1, Math.abs(ap.want - ap.lane) * 4)), -0.6, 0.6); // leans against a steady side wind, m/s²
    const dv = target - v;
    ap.stuck = target > 3 && Math.abs(v) < 0.6 && ctx.state.mode !== 'paused' ? ap.stuck + dt : 0;
    if (ap.stuck > 4) { car.reset(); ctx.bus.emit('reset'); }
    const acc = clamp(2 * Math.sin(e) / look * v * v + ap.trim - shove * 0.8, -0.7 * mu * G, 0.7 * mu * G);
    return { ...inp, steerDirect: v > 4 ? steerFor(v, acc, mu) : clamp(Math.atan(2 * BASE * Math.sin(e) / look), -0.5, 0.5), throttle: brake ? 0 : hold(target, 0.25, dt), brake: Math.max(brake, clamp(-dv * 0.12 - 0.15, 0, 0.6)), handbrake: 0 };
  }
  /** The pedal that keeps a speed: what the road and the air ask for by guess, more when it falls short, and a slow correction */
  function hold(target, gain, dt) {
    const dv = target - car.speed, guess = 0.06 + 0.13 * (target / 29) ** 2; if (Math.abs(dv) < 6) held = clamp(held + dv * 0.03 * dt, -0.15, 0.6); else held *= 1 - Math.min(1, dt);
    return clamp((guess + held + dv * gain) * (1 - 0.6 * car.slip), 0, 1);
  }

  const H = 1 / 240;
  car.step = (dt, input) => {
    let inp = input;
    if (car.autopilot) { if (Math.abs(input.steer) > 0.05 || input.brake > 0.05) { car.autopilot = false; ctx.bus.emit('autopilot', false); } else inp = autopilotInput(input, dt); } else ap.lane = ap.want = 1;
    // ---- driver controls
    const v = Math.abs(car.speed);
    // Keys and stick ask for a curve, not for a wheel angle: how hard the truck turns follows them evenly although the wheel has to go ever further. Keys know only
    // all or nothing, so the end of their travel is a curve the tyres can hold on this road; a stick may ask for more and plough on. At a crawl it is the full lock.
    // Hands hold a wheel against side wind and the crown of the road without a thought. A key that is up cannot, so that much is held for it; not on the bank of a ditch.
    const most = Math.min((input.analog ? 0.96 : 0.80) * mu * G, Math.max(v * v, 1) * LOCK / BASE), was = car.steer;
    if (inp.steerDirect !== undefined) { car.steer += clamp(inp.steerDirect - car.steer, -0.5 * dt, 0.5 * dt); steerIn = clamp(car.yawRate * car.speed / most, -1, 1); }
    else {
      const rate = input.analog ? 9 : (inp.steer === 0 ? 2.4 : Math.sign(inp.steer) !== Math.sign(steerIn) ? 4 : 3.6 - 2.4 * Math.abs(steerIn)); // a tap must do something, holding the key goes on slowly
      steerIn += clamp(inp.steer - steerIn, -rate * dt, rate * dt); const hold = (1 - car.offroad) * clamp((v - 2) / 4, 0, 1), over = car.yawRate - steerIn * most / Math.max(v, 1), catching = v > 6 && over * car.yawRate > 0 ? Math.sign(over) * clamp((Math.abs(over) - 0.035) * CASTOR, 0, 0.14) : 0;
      car.steer = was + clamp(steerFor(v, steerIn * most, mu, -hold * (shove + twist / TRUCK.b), -hold * (shove - twist / TRUCK.a), Math.max(most, mu * G * 0.8)) - catching - was, -0.95 * dt, 0.95 * dt); // nobody turns the wheel faster than two and a half times a second
    }
    car.steeringWheel = car.steer * STEERING;
    // brake pedal doubles as reverse when stopped
    let thr = inp.throttle, brk = inp.brake;
    if (car.gear >= 0 && brk > 0.1 && car.speed < 0.4 && thr < 0.05 && !car.autopilot) { change(-1); }
    if (car.gear < 0) { if (thr > 0.1 && car.speed > -0.6) { change(1); } else { const t = thr; thr = brk; brk = t; } }
    if (car.cruise && !car.autopilot && inp.throttle < 0.05 && car.gear > 0) { if (brk > 0.05) { car.cruise = 0; ctx.bus.emit('cruise', 0); } else thr = hold(car.cruise, 0.3, dt); }
    else if (!car.autopilot) { held = 0; if (!input.analog) thr *= 1 - 0.55 * car.slip; } // a foot that feels the wheels spin eases off; a key cannot
    car.cold *= Math.exp(-dt / 50); car.throttle = pedal(car.throttle, thr, 3.2, 6, dt); car.brake = pedal(car.brake, brk, 4, 8, dt); car.handbrake = inp.handbrake;
    car.gearName = car.gear < 0 ? 'R' : 'D';

    if (!car.engineOn) { stall -= dt; if (stall < 2.2 && stall > 0.8 && thr > 0.3) stall = 0.8; car.cranking = stall < 0.8; if (stall < 0) { car.engineOn = true; car.cranking = false; } } // the starter needs most of a second
    // whole substeps every frame, so the distance covered per frame follows the frame time exactly
    const span = Math.min(dt, 0.1), n = Math.max(1, Math.ceil(span / H - 1e-6)); for (let i = 0; i < n; i++) sub(span / n);
    // felt acceleration (smoothed) for the camera and sound
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const ax = (car.vx - lastV[0]) / dt, ay = (car.vy - lastV[1]) / dt, az = (car.vz - lastV[2]) / dt; lastV[0] = car.vx; lastV[1] = car.vy; lastV[2] = car.vz;
    const k = 1 - Math.exp(-dt * 14), felt = car.accel;
    felt[0] += (clamp(ax * c - az * s, -30, 30) - felt[0]) * k; felt[1] += (clamp(ay, -30, 30) - felt[1]) * k; felt[2] += (clamp(-ax * s - az * c, -30, 30) - felt[2]) * k;
    car.odometer += car.speed * dt;
  };

  const change = gear => { from = ratio; car.gear = gear; shiftT = SHIFT_TIME; };
  const N = [0, 0, 0, 0], mus = [0, 0, 0, 0]; // load and friction of each wheel
  function sub(h) {
    const T = TRUCK, sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
    const fx = -sn, fz = -cs, lx = -cs, lz = sn;               // forward and left unit vectors (x,z)
    let u = car.vx * fx + car.vz * fz, v = car.vx * lx + car.vz * lz; const au = Math.abs(u);
    // ---- suspension: ground under each corner
    const was = car.suspension, barF = BAR[0] * (was[0] - was[1]), barR = BAR[1] * (was[2] - was[3]); let Fz = 0, Mp = 0, Mr = 0, off = 0, bump = 0, roll = 0;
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
      let F = stat + SPRING[i] * comp + DAMP[i] * (vg - vyW) + (i < 2 ? barF : barR) * (i & 1 ? -1 : 1); if (i > 1 && comp > 0.06) F += 30000 * (comp - 0.06); /* second stage of the leaves */ if (comp > 0.11) F += 160000 * (comp - 0.11); F = clamp(F, 0, 60000);
      N[i] = F; Fz += F; Mp += F * lf; Mr += F * ll; bump += Math.abs(vg) * 0.25;
      mus[i] = S.mu + (S.wet - S.mu) * wet; if (sf === 'asphalt') mus[i] *= 1 - 0.55 * hyd; if (sf !== 'asphalt') off += 0.25; roll += F * S.roll;
    }
    car.offroad = off; car.bump += (bump - car.bump) * 0.06;
    // ---- gearbox: changes by speed and throttle; the ratio slides over during a change while the engine is held back
    const t = car.throttle; shiftT -= h;
    if (car.gear > 0 && shiftT < -0.5 && au < 60) {
      const g = car.gear, up = g < 4 && u > UP[g - 1](t), dn = g > 1 && u < DOWN[g - 2](t);
      // driven out of top gear by a grade or a headwind, it goes back only when top gear can carry the load with a little to spare: no hunting
      if (dn) { strain = g === 4 && t > 0.35; change(g - 1); ctx.bus.emit('shift', car.gear); } else if (up && (!strain || pull < 0.82 * full(u / T.wheelR * GEARS[3] * FINAL * RPM) * 0.93 * GEARS[3] * FINAL * EFF[3] / T.wheelR)) { strain = false; change(g + 1); ctx.bus.emit('shift', car.gear); }
    }
    const goal = (car.gear > 0 ? GEARS[car.gear - 1] : REV) * FINAL, moving = shiftT > 0; ratio = moving && from * goal > 0 ? goal + (from - goal) * shiftT / SHIFT_TIME : goal;
    const wt = u / T.wheelR * ratio, turb = wt * RPM, eff = car.gear > 0 ? EFF[car.gear - 1] : EFF[0]; // speed of the turbine, rad/s and rpm
    // ---- engine: fuel off above 5600 rpm and 98 mph, back on a little below
    if (car.rpm > CUT || u > SPEED_CUT || u < -8) dry = true; else if (car.rpm < CUT - 120 && u < SPEED_CUT - 0.25 && u > -7.6) dry = false;
    const n = Math.max(car.rpm, 1), L = !car.engineOn || dry ? 0 : fill(t, n) * (moving ? 0.55 : 1), loss = car.engineOn || n > 60 ? drag(n) : 0;
    const Te = car.engineOn ? (full(n) * 0.93 + loss) * L - loss + clamp((IDLE + 60 + 280 * car.cold - n) * 1.1, 0, 130) : -loss * 1.6; // the last term is the idle valve
    // ---- converter: slips below, locks in top gear at a steady foot
    const lock = car.gear === 4 && !moving && car.brake < 0.05 && t > 0.03 && t < 0.8 && u > (car.lockup > 0 ? LOCK_AT - 1.7 : LOCK_AT); lockWait = lock ? lockWait + h : 0;
    car.lockup = clamp(car.lockup + (lockWait > 0.8 ? 1.6 : lock ? 0 : -5) * h, 0, 1);
    const sr = turb > 0 ? turb / n : 0, thin = 1 + 0.35 * clamp((1000 - n) / 350, 0, 1);  // near idle it takes less than the square says
    let Tp = 0, Tt = 0; if (sr <= 1) { const k = K0 * thin * slack(sr); Tp = (n / k) ** 2; Tt = Tp * Math.max(1, 2 - sr / 0.86); } else { const k = K0 * 1.25 * slack(1 / Math.min(sr, 2)); Tp = Tt = -((turb / k) ** 2); } // coasting: the wheels turn the engine
    const w0 = n / RPM, open = 1 - car.lockup, w1 = w0 + (Te - Tp * open) / 0.22 * h; let clutch = 0;
    if (car.lockup > 0) { clutch = clamp((w1 - wt) * 0.22 * 400 / (0.22 + 400 * h), -520 * car.lockup, 520 * car.lockup); }
    car.rpm = Math.max(0, (w1 - clutch / 0.22 * h) * RPM); if (!car.engineOn && car.rpm < 30) car.rpm = car.cranking ? 200 : 0; else if (car.cranking) car.rpm = Math.max(car.rpm, 200);
    const out = Tt * open + clutch; let Fd = car.engineOn || car.rpm > 60 ? out * ratio * (out > 0 ? eff : 1 / eff) / T.wheelR : 0;
    if (t < 0.02 && car.gear > 0 && u < (car.brake > 0.05 || car.handbrake ? 0.4 : 0.25)) Fd = 0; // a foot rests on the brake
    pull += (Math.max(Fd, 0) - pull) * Math.min(1, h * 5); car.engineLoad += (L - car.engineLoad) * Math.min(1, h * 9);
    // ---- longitudinal: brakes three quarters at the front, ABS on all four; the parking brake holds the rear wheels and can lock them
    const link = T.mass * push * T.hcg * (1 - DIVE) / BASE;                       // load that shifts through the links, not through the springs
    const muF = (mus[0] + mus[1]) / 2, muR = (mus[2] + mus[3]) / 2, NF = Math.max(0, N[0] + N[1] - link), NR = Math.max(0, N[2] + N[3] + link);
    const dirU = clamp(u / 0.4, -1, 1), capF = muF * NF, capR = muR * 0.93 * NR, Bk = car.brake * 18600, Hb = car.handbrake * 7000; let BF = Bk * 0.74, BR = Bk * 0.26, spin = 0, abs = 0;
    if (BF > capF) { BF = capF; abs = 1; } if (BR > capR) { BR = capR; abs = 1; } if (abs && au > 1.5) { const p = 1 + 0.05 * Math.sin(ctx.time * 50); BF *= p; BR *= p; } car.abs += ((au > 1.5 ? abs : 0) - car.abs) * Math.min(1, h * 25);
    let FxF = -dirU * BF, FxR = Fd - dirU * (BR + Hb); if (Math.abs(FxR) > capR) { spin = Math.min(1, Math.abs(FxR) / Math.max(capR, 1) - 1); FxR = Math.sign(FxR) * capR * 0.95; }
    // ---- lateral, blended to kinematic at walking pace
    const lowK = clamp((au - 0.8) / 3, 0, 1); const ua = Math.max(au, 1.5);
    const aF = Math.atan2(v + T.a * car.yawRate, ua) - (car.steer - give * lowK) * Math.sign(u || 1), aR = Math.atan2(v - T.b * car.yawRate, ua);
    const FyF = tyre(aF, FRONT, muF * SIDE[0], NF, FxF / Math.max(capF, 1)), FyR = tyre(aR, REAR, muR * SIDE[1], NR, FxR / Math.max(capR, 1)) * (car.handbrake > 0.5 && au > 2 ? 0.45 : 1);
    give += (GIVE * FyF * BASE / (T.mass * T.b * G) - give) * Math.min(1, h * 20); mu += (Math.max(0.2, muF * SIDE[0]) - mu) * Math.min(1, h * 6);
    const slip = Math.max(clamp((Math.abs(aF) - 0.12) * 5, 0, 1), clamp((Math.abs(aR) - 0.10) * 5, 0, 1), spin, abs * 0.3, car.handbrake && au > 2 ? 0.7 : 0) * clamp(au / 4, 0, 1); car.slip += (slip - car.slip) * 0.03;
    // ---- air, wind, slope
    const Wx = ctx.storm.wind[0], Wz = ctx.storm.wind[1], g = 1 + ctx.storm.gust * 0.5 * Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.41 + 1); const rx = Wx * g - car.vx, rz = Wz * g - car.vz;
    const rf = rx * fx + rz * fz, rl = rx * lx + rz * lz, V = Math.hypot(rf, rl); const Af = DRAG.air * V * rf, Al = DRAG.side * V * rl;
    const e = 1.2, gx = (groundHeight(car.x + fx * e, car.z + fz * e) - groundHeight(car.x - fx * e, car.z - fz * e)) / (2 * e), gl = (groundHeight(car.x + lx * e, car.z + lz * e) - groundHeight(car.x - lx * e, car.z - lz * e)) / (2 * e);
    const grav = Fz > 1000 ? T.mass * G : 0;
    let Ff = FxF * Math.cos(car.steer) - FyF * Math.sin(car.steer) * lowK + FxR + Af - roll * dirU - grav * gx, Fl = (FyF * Math.cos(car.steer) + FyR) * lowK + Al - grav * gl;
    shove += ((Al - grav * gl) / T.mass - shove) * Math.min(1, h * 5); twist += (Al * 0.25 / T.mass - twist) * Math.min(1, h * 5);
    let Mz = (T.a * FyF * Math.cos(car.steer) - T.b * FyR) * lowK + Al * 0.25;
    if (lowK < 1) { // static friction + no-slip steering at low speed
      const hold = 1 - lowK, grip = (muF * NF + muR * NR) / T.mass, want = u * Math.tan(car.steer) / BASE, foot = car.throttle < 0.02 && (au < 0.25 || u < 0 === car.gear > 0), stands = foot || car.brake > 0.05 || car.handbrake > 0; // with no pedal down a foot rests on the brake, also when the truck starts to roll against its gear
      // tyres that stand are springs, not syrup, or the truck would creep down every slope: they bend until they hold it, or it slides
      if (stands && au < 0.25 && Math.abs(v) < 0.25) { rest[0] += u * h; rest[1] += v * h; rest[2] += car.yawRate * h; } else rest.fill(0);
      const room = Math.max(0, (foot || car.brake > 0.05 ? grip : capR / T.mass) - Math.abs(FxF + FxR) / T.mass) * (au < 0.25 ? 1 : 0.35); rest[0] = clamp(rest[0], -room / STAND, room / STAND); rest[1] = clamp(rest[1], -grip / STAND, grip / STAND);
      if (foot || (stands && au < 0.25)) Ff -= clamp(u * 40 + rest[0] * STAND, -room, room) * T.mass;
      Fl -= clamp((v - T.b * want) * 40 + rest[1] * STAND, -grip, grip) * T.mass * hold; Mz += ((want - car.yawRate) * (stands ? 40 : 18) - rest[2] * STAND) * T.Iz * hold;
    }
    const lift = Fz < 1500; if (lift) { Ff = Af; Fl = Al; Mz = 0; }
    const Mx = T.mass + 37; car.vx += (fx * Ff / Mx + lx * Fl / T.mass) * h; car.vz += (fz * Ff / Mx + lz * Fl / T.mass) * h; // 37: the wheels have to be spun up too
    car.yawRate += Mz / T.Iz * h;
    // ---- body
    car.vy += (Fz / T.mass - G) * h;
    const aFwd = Ff / T.mass + G * gx, aLat = Fl / T.mass + G * gl; push = aFwd;
    car.pitchRate += (Mp + T.mass * aFwd * T.hcg * DIVE) / T.Iy * h - car.pitchRate * 0.6 * h; car.rollRate += (Mr + T.mass * aLat * ARM) / T.Ix * h - car.rollRate * 0.6 * h;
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
