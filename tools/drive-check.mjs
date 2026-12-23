// Does the truck drive like a 1997 C1500 with the V6? Runs the vehicle without a browser and prints what the sources or the sums say beside what the model does.
//   node tools/drive-check.mjs [--base folder]            the manoeuvres; --base runs another checkout (its src/) for comparison
//   node tools/drive-check.mjs --soak 20 [--seeds 4]      autopilot for so many simulated minutes at several places, in fair weather, the gust front, rain and night
//   node tools/drive-check.mjs --hands 5                  a person with a keyboard or a pad holds the lane, dodges and brakes for so many minutes
// Exits 1 when a figure is outside its range. Sources and sums: SPEC section 13 and physics.md of the truck research.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { parseArgs } from './browser.mjs';

const args = parseArgs(), root = path.resolve(args.base || path.join(path.dirname(fileURLToPath(import.meta.url)), '..')), load = f => import(pathToFileURL(path.join(root, 'src', f)).href);
// The manoeuvres need a test track: with globalThis.flat set, the land the truck sees is level asphalt without an end and the road runs straight.
registerHooks({ load(url, context, next) { const r = next(url, context); if (url.endsWith('/core/world.js')) r.source = String(r.source).replace(/export function (groundHeight|roadX|roadYaw)\(([^)]*)\) \{/g, '$& if (globalThis.flat) return 0;').replace(/export function surfaceAt\([^)]*\) \{/, "$& if (globalThis.flat) return 'asphalt';"); return r; } });
const [V, W, S, UNI, T] = await Promise.all(['core/vehicle.js', 'core/world.js', 'core/storm.js', 'core/uniforms.js', 'road/traffic.js'].map(load));
const DT = 1 / 60, MPH = 0.44704, G = 9.81, DEG = 180 / Math.PI, pad = (s, n) => String(s).padEnd(n);

/** The parts of the game a truck needs: a bus, the weather, the clock, other traffic if asked for. */
async function world({ z = 400, storm = 60000, noise = 5000, traffic = false, tod = 14, skip = 0 } = {}) {
  const on = {}, bus = { on: (n, f) => { (on[n] ||= []).push(f); return () => {}; }, emit: (n, e) => { for (const f of on[n] || []) f(e); } };
  const none = { add() {}, remove() {} }, ctx = { bus, settings: { reduceFlashes: false }, state: { mode: 'drive', time: tod, skyJump: 0 }, time: 0, dt: DT, test: true, origin: { x: 0, z: 0 }, scene: none, shadows: none, storm: { rain: 0, wet: 0, wind: [0, 0], gust: 0 } };
  const car = ctx.car = V.createVehicle(ctx); car.reset(z); ctx.storm = S.createStorm(ctx); ctx.storm.place(storm); ctx.storm.noiseX = noise; ctx.storm.sample();
  UNI.U.uSunDir.value.set(0, tod > 20.8 || tod < 5 ? -0.3 : 0.6, 0.5).normalize();
  const cars = traffic ? await T.createTraffic(ctx, T.trafficUniforms()) : null; if (cars) for (let i = 0; i < skip; i++) cars.spawn(null); if (cars) cars.list.length = 0;
  const input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, analog: false };
  return { ctx, car, input, cars, step(change) { Object.assign(input, change); ctx.time += DT; car.step(DT, input); ctx.storm.step(DT); cars?.update(DT); } };
}
/** The test track in still air, dry or wet */
async function track({ wet = 0, wind = [0, 0] } = {}) { globalThis.flat = true; const w = await world(); w.ctx.storm = { rain: 0, wet, wind, gust: 0 }; w.step = change => { Object.assign(w.input, change); w.ctx.time += DT; w.car.step(DT, w.input); }; return w; }

const rows = []; let bad = 0;
const row = (what, spec, model, lo, hi, note = '') => { const v = [model].flat(), a = [lo].flat(), b = [hi].flat(), ok = lo === undefined || v.every((x, i) => x >= a[i] && x <= b[i]); if (!ok) bad++; rows.push([what, spec, v.map(x => (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(Math.abs(x) >= 10 ? 1 : 2))).join('  '), ok ? '' : 'OFF', note]); };
/** Keeps the speed in a curve, as a rope from in front would */
const tow = (c, v) => { const k = v / Math.max(Math.hypot(c.vx, c.vz), 1); c.vx *= k; c.vz *= k; };
const pose = car => ({ x: car.x, z: car.z, yaw: car.yaw });

async function manoeuvres() {
  // ---- rest
  { const w = await track(); for (let i = 0; i < 300; i++) w.step({}); const c = w.car; row('At rest: wheels to road, mm', '0', Math.max(...c.suspension.map(Math.abs)) * 1000, 0, 12, 'the grain of the road'); row('At rest: pitch, deg', '0: the rake is in view.js', c.pitch * DEG, -0.1, 0.1); row('Idle, rpm', '600-650', c.rpm, 590, 660); }
  // ---- full throttle from rest
  { const w = await track(), c = w.car; for (let i = 0; i < 60; i++) w.step({}); const x0 = c.odometer; let t = 0, flare = 0, t30 = 0, t60 = 0, quarter = 0, vq = 0, at = []; w.ctx.bus.on('shift', g => at.push(`${g}: ${(c.speed / MPH).toFixed(0)}`));
    while (t < 100) { w.step({ throttle: 1 }); t += DT; if (t < 1.2) flare = Math.max(flare, c.rpm); if (!t30 && c.speed > 30 * MPH) t30 = t; if (!t60 && c.speed > 60 * MPH) t60 = t; if (!quarter && c.odometer - x0 > 402.34) { quarter = t; vq = c.speed / MPH; } if (c.speed > 40 && c.speed > (w.top || 0)) w.top = c.speed; }
    row('0-30 mph, s', '3.7', t30, 3.2, 4.4); row('0-60 mph, s', '10.2 (9.8-11)', t60, 9.8, 11); row('Quarter mile, s / mph', '17.7 / 82', [quarter, vq], [17.2, 78], [18.6, 85]); row('Converter flare at the start, rpm', 'about 1650', flare, 1500, 2300, 'in the first 1.2 s'); row('Top speed, mph', '98 (fuel cut)', (w.top || c.speed) / MPH, 96.5, 99.5, `full-throttle shifts at mph: ${at.join(', ')}`); }
  // ---- cruise
  { const w = await track(), c = w.car; c.setSpeed(65 * MPH); c.cruise = 65 * MPH; for (let i = 0; i < 1800; i++) w.step({ throttle: 0 }); row('65 mph in top gear, rpm', '1685', c.rpm, 1655, 1720, `gear ${c.gear}, throttle ${c.throttle.toFixed(2)}, speed ${(c.speed / MPH).toFixed(1)}`); }
  // ---- coasting, 55 to 45 mph. EPA does it in neutral, so the engine's own drag is not in it
  { const w = await track(), c = w.car; c.setSpeed(57 * MPH); let t = 0; const F = v => V.DRAG?.air * v * v + V.DRAG?.roll * V.TRUCK.mass * G; for (let v = 55 * MPH; v > 45 * MPH; t += 0.01) v -= F(v) / (V.TRUCK.mass + 37) * 0.01; let t1 = 0, run = 0; while (c.speed > 45 * MPH && run < 60) { w.step({}); run += DT; if (c.speed < 55 * MPH) t1 += DT; } if (!args.base) row('Coast 55-45 mph out of gear, s', '15.5 (EPA)', t, 14.5, 16.5, 'from the drag figures'); row('Coast 55-45 mph in gear, s', '-', t1); }
  // ---- brakes
  for (const [wet, name, spec, lo, hi] of [[0, 'dry', '47 (47-50)', 45, 50.5], [1, 'wet', '65', 61, 70]]) { const w = await track({ wet }), c = w.car; c.setSpeed(60 * MPH); for (let i = 0; i < 30; i++) w.step({ throttle: 0.2 }); c.setSpeed(60 * MPH); const x = c.odometer, y0 = c.yaw; let dive = 0, side = 0, lock = 0, t = 0; const p0 = c.pitch; while (c.speed > 0.3 && t < 20) { w.step({ throttle: 0, brake: 1 }); t += DT; dive = Math.min(dive, c.pitch - p0); side = Math.max(side, Math.abs(c.yaw - y0)); lock = Math.max(lock, c.slip); } row(`60-0 mph ${name}, m`, spec, c.odometer - x, lo, hi, `yaw ${(side * DEG).toFixed(2)} deg`); if (!wet) row('    nose dips, deg', '1-1.6 at 0.85 g', -dive * DEG, 0.6, 2.2, 'the spec has 0.5-1 at 0.5 g'); }
  // ---- shifts at a steady foot
  { const spec = [[21, 37, 61], [26, 51, 73], [28, 57, 83], [32, 63], [34, 70]], chart = [0.1, 0.2, 0.3, 0.4, 0.5]; for (let k = 0; k < 5; k++) { const w = await track(), c = w.car, at = []; w.ctx.bus.on('shift', g => { if (g === at.length + 2) at.push(c.speed * 3.6); }); let hold = 0; for (let i = 0; i < 60 * 150 && at.length < 3; i++) { w.step({ throttle: chart[k] }); hold++; } const s = spec[k], n = s.length, m = at.slice(0, n); row(`Upshifts at ${chart[k] * 100} % throttle, km/h`, s.join('  '), m.length ? m : [0], s.slice(0, m.length || 1).map(x => x - 4), s.slice(0, m.length || 1).map(x => x + 5), m.length < n ? 'never fast enough for the next' : at.length > n ? `also ${at[n].toFixed(0)}` : ''); } }
  { const w = await track(), c = w.car, at = []; c.setSpeed(20); w.ctx.bus.on('shift', () => at.push(c.speed * 3.6)); for (let i = 0; i < 60 * 200 && c.speed > 1; i++) w.step({}); row('Coasting downshifts, km/h', '54  28  15', at.length ? at : [0], [50, 24, 11], [57, 31, 18]); }
  // ---- steady curves: turn the wheel slowly until the wanted sideways pull is there. The test holds the speed by hand.
  const curve = async (mph, g) => { const w = await track(), c = w.car, v = mph * MPH; c.setSpeed(v); let s = 0, roll0 = 0; for (let i = 0; i < 120; i++) { w.step({ steerDirect: 0, throttle: 0.2 }); } roll0 = c.roll; const n = 60 * 14; let sum = [0, 0, 0], k = 0; for (let i = 0; i < n; i++) { const a = c.yawRate * v; s += (g * G - a) * 0.010 * DT; tow(c, v); w.step({ steerDirect: s, throttle: 0.2 }); if (i > n - 240) { sum[0] += c.steeringWheel; sum[1] += c.roll - roll0; sum[2] += a / G; k++; } } return [sum[0] / k * DEG, sum[1] / k * DEG / (sum[2] / k), sum[2] / k]; };
  for (const [mph, g, spec, lo, hi] of [[30, 0.2, 48, 40, 56], [50, 0.3, 41, 35, 48], [65, 0.1, 11, 8, 14], [65, 0.3, 33, 24, 38], [65, 0.5, 57, 48, 72]]) { const r = await curve(mph, g); row(`Steering wheel, ${mph} mph ${g} g, deg`, spec, r[0], lo, hi, `reached ${r[2].toFixed(2)} g`); if (g === 0.3 && mph === 65) row('Roll, deg per g', '3.3 on the springs, 4.4 with tyres', Math.abs(r[1]), 3.3, 5.2); }
  // ---- limits
  for (const [wet, spec, lo, hi] of [[0, '0.75-0.80', 0.70, 0.82], [1, 'about 0.55', 0.48, 0.58]]) { const w = await track({ wet }), c = w.car, v = 18; c.setSpeed(v); let best = 0, s = 0, was = Math.atan2(c.vx, c.vz), pull = 0, out = ', and it ploughs on'; for (let i = 0; i < 60 * 8; i++) { s = Math.min(0.5, s + 0.06 * DT); tow(c, v); w.step({ steerDirect: s, throttle: 0.2 }); if (Math.abs(c.lateral) > 0.18 * v) { out = Math.sign(c.lateral) > 0 ? ', then the front goes' : ', then the tail comes round'; break; } const h = Math.atan2(c.vx, c.vz), turn = Math.atan2(Math.sin(h - was), Math.cos(h - was)); was = h; if (i > 60) { pull += (Math.abs(turn) / DT * v / G - pull) * 0.05; best = Math.max(best, pull); } } row(`Most sideways grip, ${wet ? 'wet' : 'dry'}, g`, spec, best, lo, hi, out.slice(2)); }
  { const w = await track(), c = w.car; for (let i = 0; i < 60; i++) w.step({}); let r = 1e9; for (let i = 0; i < 60 * 12; i++) { w.step({ steer: 1, throttle: c.speed < 2 ? 0.25 : 0 }); if (i > 240) r = Math.min(r, c.speed / Math.max(1e-3, Math.abs(c.yawRate))); } row('Turning circle, kerb to kerb, m', '13.3', 2 * Math.hypot(r + (V.TRUCK.trackF ?? 0.82), V.TRUCK.a + V.TRUCK.b) + 0.2, 12.8, 13.9); }
  // ---- a gust from the side: 24 m/s for two seconds, the wheel held still
  { const w = await track(), c = w.car; c.setSpeed(65 * MPH); for (let i = 0; i < 90; i++) w.step({ steerDirect: 0, throttle: 0.2 }); const p = pose(c), side = () => (c.x - p.x) * Math.cos(p.yaw) - (c.z - p.z) * Math.sin(p.yaw); w.ctx.storm.wind = [24 * Math.cos(p.yaw), -24 * Math.sin(p.yaw)]; const at = []; for (let i = 1; i <= 120; i++) { w.step({ steerDirect: 0, throttle: 0.2 }); if (i % 60 === 0) at.push(side()); } row('24 m/s gust from the side at 65 mph: drift after 1 and 2 s, m', '-', at, [0.2, 1], [1.3, 5.5], 'hands still on the wheel; 0.15 g by the sums'); }
  // ---- the same wind with a key driver who presses nothing: the wheel is held against it for him
  { const w = await track(), c = w.car; c.setSpeed(65 * MPH); c.cruise = 65 * MPH; for (let i = 0; i < 90; i++) w.step({ steer: 0 }); const x = c.x; w.ctx.storm.wind = [24, 0]; for (let i = 0; i < 180; i++) w.step({}); row('The same wind, no key pressed: drift after 3 s, m', '-', c.x - x, 0, 3.5, `heading off by ${(Math.abs(Math.atan2(c.vx, -c.vz)) * DEG).toFixed(2)} deg`); }
  // ---- left standing: on the steepest grade of the road, and across the bank of the ditch
  { globalThis.flat = false; let steep = [0, 0]; for (let z = -20000; z < 20000; z += 5) { const s = (W.groundHeight(W.roadX(z - 1) + 1.8, z - 1) - W.groundHeight(W.roadX(z + 1) + 1.8, z + 1)) / 2; if (s > steep[0]) steep = [s, z]; }
    const stand = async (z, u, input) => { const w = await world({ z }), c = w.car; w.ctx.storm = { rain: 0, wet: 0, wind: [0, 0], gust: 0 }; c.x = W.roadX(z) + u; c.y = W.groundHeight(c.x, z); const go = n => { for (let i = 0; i < n * 60; i++) { Object.assign(w.input, input); w.ctx.time += DT; c.step(DT, w.input); } }; go(3); const p = pose(c); go(20); return Math.hypot(c.x - p.x, c.z - p.z); };
    row('In D without a pedal: roll in 20 s, m', '0: a foot holds it', await stand(steep[1], 1.8, {}), 0, 0.03, `nose up a grade of ${(steep[0] * 100).toFixed(1)} %`); row('Parking brake, along and across the slope: creep in 20 s, m', '0  0', [await stand(steep[1], 1.8, { handbrake: 1 }), await stand(400, 7, { handbrake: 1 })], [0, 0], [0.03, 0.03], 'the same grade; the bank of the ditch'); }
  console.log(pad('', 62) + pad('should be', 36) + 'is'); for (const [a, b, c, d, e] of rows) console.log(pad(a, 62) + pad(b, 36) + pad(c, 20) + pad(d, 5) + e);
}

const TRIPS = [['fair', 60000, 14], ['before the front', 9000, 17], ['gust front and core', 1500, 18], ['rain, night', -4500, 23], ['showers, night', -9000, 2]];
/** Autopilot, the whole thing: lane error away from other vehicles, overtaking, hits, gaps, shifts per minute. */
async function soak(minutes, seeds) {
  console.log(pad('', 22) + 'lane error rms / 99 % / worst m   wheel rms deg/s   mean mph   shifts/min   off road %   passed   hits   closest m   resets');
  for (const [name, storm, tod] of TRIPS) {
    let sum = 0, n = 0, errs = [], shifts = 0, off = 0, hits = 0, resets = 0, passed = 0, near = 1e9, v = 0, frames = 0, turn = 0;
    for (let s = 0; s < seeds; s++) {
      const w = await world({ z: 400 + s * 5117, storm, noise: 5000 + s * 3331, traffic: true, tod, skip: s * 7 }), c = w.car, seen = new Map(); c.setSpeed(27); c.autopilot = true; c.cruise = 29;
      w.ctx.bus.on('shift', () => shifts++); w.ctx.bus.on('impact', e => { if (e.type === 'hard') hits++; }); w.ctx.bus.on('reset', () => resets++); w.ctx.bus.on('newstorm', () => w.ctx.storm.place(storm));
      const spawn = w.cars.spawn; let last = c.steeringWheel; for (let i = 0; i < minutes * 3600; i++) {
        if (i % 3600 === 1800) { const slow = (i / 3600 | 0) % 3; if (slow === 0) spawn(null, { gap: 700, dir: -1, speed: 19 + s % 3 }); else spawn(null, { gap: 1800 }); } // more company than the game sends
        w.step({}); const d = Math.cos(c.yaw) >= 0 ? 1 : -1, u = (c.x - W.roadX(c.z)) * d, busy = w.ctx.traffic.some(o => o.dir === -d && Math.abs(o.z - c.z) < 330); v += c.speed; frames++; off += c.offroad; turn += (c.steeringWheel - last) ** 2; last = c.steeringWheel;
        if (!busy && i > 300) { const e = Math.abs(u - 1.8); sum += e * e; n++; errs.push(e); }
        for (const o of w.ctx.traffic) { const g = Math.abs(o.z - c.z) - (o.length + V.TRUCK.length) / 2; const across = Math.abs((o.x - W.roadX(o.z)) * d - u); if (g < 0) { near = Math.min(near, across - (o.width + V.TRUCK.width) / 2); } else if (o.dir === -d && across < 1.5) near = Math.min(near, g); if (o.dir === -d) { const a = (c.z - o.z) * d > 0; if (seen.get(o.id) && !a) passed++; seen.set(o.id, a); } }
      }
    }
    errs.sort((a, b) => a - b); console.log(pad(name, 22) + [Math.sqrt(sum / n).toFixed(3), errs[errs.length * 0.99 | 0].toFixed(2), errs[errs.length - 1].toFixed(2)].join(' / ').padEnd(34) + (Math.sqrt(turn / frames) * 60 * DEG).toFixed(1).padEnd(18) + (v / frames / MPH).toFixed(1).padEnd(11) + (shifts / minutes / seeds).toFixed(2).padEnd(13) + (off / frames * 100).toFixed(2).padEnd(13) + String(passed).padEnd(9) + String(hits).padEnd(7) + near.toFixed(1).padEnd(12) + resets); if (hits || resets) bad++;
  }
}

/** Somebody at the controls: looks a second ahead, reacts a fifth of a second late, changes lanes and back every 20 s. On the keys he can only press or let go. */
async function hands(minutes) {
  console.log(pad('', 24) + 'lane error rms / worst m   key presses/min   left the road');
  for (const [name, storm] of [['dry', 60000], ['wet', -4500], ['gust front', 1200]]) for (const analog of [false, true]) for (const mph of [60, 80]) {
    const w = await world({ storm }), c = w.car, v0 = mph * MPH; c.setSpeed(v0); c.cruise = v0; let sum = 0, worst = 0, n = 0, presses = 0, away = 0, was = 0, down = 0; const late = [];
    for (let i = 0; i < minutes * 3600; i++) {
      const q = (i % 1200) / 60, k = Math.min(1, Math.max(0, q < 15 ? (q - 10) / 2.5 : (17.5 - q) / 2.5)), goal = 1.8 - 3.6 * k * k * (3 - 2 * k), z1 = c.z - Math.cos(c.yaw) * c.speed, x1 = c.x - Math.sin(c.yaw) * c.speed; late.push(x1 - W.roadX(z1) - goal); const e = late.length > 12 ? late.shift() : 0;
      let steer; if (analog) steer = Math.sign(e) * Math.min(1, Math.abs(e) * 0.3) ** 0.8; else { if (down > 0) down -= DT; else if (Math.abs(e) > 0.3 && i % 18 === 0) down = Math.min(0.32, Math.abs(e) ** 0.7 * 0.12); steer = down > 0 ? Math.sign(e) : 0; }
      if (steer && !was) presses++; was = steer; w.step({ steer, analog, throttle: 0 }); const u = c.x - W.roadX(c.z); if (!c.cruise) c.cruise = v0;
      if (q > 3 && q < 9.8) { const d = Math.abs(u - 1.8); sum += d * d; n++; worst = Math.max(worst, d); } if (Math.abs(u) > 5) { away++; c.reset(c.z, 1); c.setSpeed(v0); c.cruise = v0; late.length = 0; }
    }
    console.log(pad(`${name}, ${analog ? 'pad' : 'keyboard'}, ${mph}`, 24) + `${Math.sqrt(sum / n).toFixed(2)} / ${worst.toFixed(2)}`.padEnd(27) + (presses / minutes).toFixed(0).padEnd(18) + away);
  }
}

if (args.soak) await soak(+args.soak || 10, +args.seeds || 3); else if (args.hands) await hands(+args.hands || 5); else await manoeuvres();
process.exit(bad && !args.base ? 1 : 0);
