// A CPU-driven pool of soft puffs: spray thrown up by tyres on a wet road, dust kicked up on gravel and grass.
// Used for our own truck (seen in the mirrors) and for any traffic the props module reports in ctx.traffic.
import * as THREE from 'three';
import { TRUCK } from '../core/vehicle.js';
import { groundHeight, surfaceAt, hash } from '../core/world.js';
import { FX_LIB, quadGeometry, fxMaterial, addMesh, PREMULTIPLIED, ORDER, clamp01, sstep } from './common.js';

const MAX = 640, F = 14; // fields: x y z vx vy vz size grow age life alpha seed dust drag
const VERT = FX_LIB + /* glsl */`
attribute vec4 aPos; attribute vec3 aLook;            /* xyz + size; alpha, seed, dustiness */
varying vec4 vCol; varying vec4 vQ; varying float vH;
void main(){
  vec3 P = aPos.xyz; float size = aPos.w; vec3 d = P - uCamPos; float dist = length(d); vec3 V = d/dist;
  vec2 c = vec2(position.x, position.y*2.0 - 1.0);
  vec3 r = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x), up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
  vec3 W = P + (r*c.x + up*c.y*0.8)*size;
  vH = (W.y - groundHeight(W.xz))/(0.35*size);        /* fades out where it meets the ground instead of being cut */
  gl_Position = projectionMatrix*(viewMatrix*vec4(W, 1.0));
  vec3 L = P + vec3(0.0, c.y*size*0.4, 0.0), light = (aLook.z > 0.5 ? mediumLight(L, V) : mediumLight(L, V)*0.68 + domeRadiance(normalize(vec3(V.x, 0.16, V.z)), 5.0)*0.30)*(0.85 + 0.15*c.y); /* spray hangs in the grey of the rain; it must not outshine the sky behind it */ vec4 f = fogTerms(P);
  vec3 tint = mix(vec3(0.80, 0.84, 0.86), vec3(0.62, 0.51, 0.37), aLook.z);
  float a = aLook.x*(uMirror > 0.5 ? smoothstep(3.0, 9.0, dist) : smoothstep(0.7, 2.2 + size*0.6, dist));
  vCol = vec4(light*tint*f.a + f.rgb, a); vQ = vec4(c, aLook.y*7.0, aLook.y*31.0);
  if (a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = /* glsl */`
uniform sampler2D tNoise; varying vec4 vCol; varying vec4 vQ; varying float vH;
void main(){
  float r2 = dot(vQ.xy, vQ.xy); if (r2 > 1.0) discard;
  float n = texture2D(tNoise, vQ.xy*0.16 + vQ.zw).r*0.65 + texture2D(tNoise, vQ.xy*0.42 + vQ.wz).r*0.35;
  float a = vCol.a*smoothstep(0.0, 0.55, (1.0 - r2)*(1.0 - r2)*0.9 + n - 0.52)*(1.0 - r2)*clamp(vH, 0.0, 1.0); if (a <= 0.0) discard;
  float relief = 0.62 + 0.76*n + 0.10*vQ.y;           /* thicker lumps catch more light, the hollows between them stay dull */
  gl_FragColor = vec4(vCol.rgb*relief*a, a);
}`;

export function createPuffs(ctx, env) {
  const p = new Float64Array(MAX * F); let head = 0, seed = 0, live = 0;
  const g = quadGeometry(0, { aPos: [4, new Float32Array(MAX * 4)], aLook: [3, new Float32Array(MAX * 3)] });
  for (const k of ['aPos', 'aLook']) g.attributes[k].setUsage(THREE.DynamicDrawUsage);
  const mesh = addMesh(ctx, g, fxMaterial('puffs', {}, VERT, FRAG, PREMULTIPLIED), ORDER.PUFF);
  const rnd = () => hash(seed++, 5) * 2 - 1;

  /** Add one puff. World coordinates, metres, seconds. dust: 0 water … 1 dirt */
  function emit(x, y, z, vx, vy, vz, size, grow, life, alpha, dust, drag = 1.6) {
    const i = head * F; head = (head + 1) % MAX; live = MAX;
    p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = vx; p[i + 4] = vy; p[i + 5] = vz; p[i + 6] = size; p[i + 7] = grow; p[i + 8] = 0; p[i + 9] = life; p[i + 10] = alpha; p[i + 11] = hash(seed++, 6); p[i + 12] = dust; p[i + 13] = drag;
  }

  /** Emit behind one tyre for this step. acc: fractional particle carried over; returns the new carry.
   *  density: how thick the spray is. Our own is thin and stays low, because the mirror looks along both trails lengthwise. wide: metres it is spread sideways; the wider, the more and the thinner puffs */
  function wheel(x, z, vx, vz, surface, dt, acc, scale, density, wide = 0.12) {
    const v = Math.hypot(vx, vz), st = ctx.storm; if (v < 2.5) return 0;
    const wetRoad = surface === 'asphalt' ? st.wet : st.wet * 0.45, dirt = surface === 'asphalt' ? 0 : env.dry * (surface === 'grass' ? 0.45 : 1) * (1 - 0.75 * st.dust); // in the gust front it is torn away at once
    const spray = wetRoad * sstep(7, 27, v) * (0.35 + 0.65 * Math.min(1, st.rain * 1.6)), amount = Math.max(spray, dirt * sstep(2, 13, v));
    if (amount < 0.03) return 0;
    const dust = dirt > spray ? 1 : 0; acc += dt * (12 + 1.1 * v) * scale * (wide > 0.3 ? 2 : 1);
    for (; acc > 1; acc--) {
      const back = hash(seed++, 9) * dt, drag = dust ? 0.25 : 0.42;
      emit(x - vx * back + rnd() * wide, groundHeight(x, z) + 0.12 + 0.1 * scale, z - vz * back + rnd() * wide, vx * drag + rnd() * 1.1, dust ? 0.7 + 0.03 * v + rnd() * 0.5 : (0.35 + 0.02 * v + rnd() * 0.3) * scale, vz * drag + rnd() * 1.1,
        0.32 * scale, (dust ? 1.8 : 1.25) * scale, dust ? 2.8 + rnd() * 0.8 : 1.5 + rnd() * 0.5, amount * (dust ? 0.16 + density : density), dust);
    }
    return acc;
  }

  const surfaceIsLoose = s => s !== 'asphalt' && env.dry > 0.5;
  const ownCarry = [0, 0], carry = new Map();
  /** ctx.traffic may be an array or {vehicles|list: []}; each {x, z, yaw|heading, speed or vx/vz, length?, width?, active?} in world coordinates */
  const vehicles = () => { const t = ctx.traffic; return !t ? [] : Array.isArray(t) ? t : t.vehicles || t.list || t.cars || []; };

  return {
    emit, mesh,
    update(dt) {
      const { car, origin: o, storm } = ctx;
      if (dt > 0) {
        const s = Math.sin(car.yaw), c = Math.cos(car.yaw), out = ctx.view.outside; // from outside one looks across the trails, not along them: a cloud as wide as the truck, that leaves the tyres free
        for (let i = 0; i < 2; i++) {
          const l = (i ? -1 : 1) * (out ? 0.62 : TRUCK.trackR), b = TRUCK.b + (out ? 0.75 : 0.25), bx = car.x + s * b - c * l, bz = car.z + c * b + s * l, loose = surfaceIsLoose(car.surface[2 + i]);
          ownCarry[i] = out ? wheel(bx, bz, car.vx, car.vz, car.surface[2 + i], dt, ownCarry[i], 1.1, loose ? 0 : 0.17, 0.42) : wheel(bx, bz, car.vx, car.vz, car.surface[2 + i], dt, ownCarry[i], 1, loose ? 0.02 : 0.10);
        }
        for (const t of vehicles()) {
          if (!t || t.active === false || Math.abs(t.z - car.z) > 260) continue;
          const yaw = t.yaw ?? t.heading ?? 0, vx = t.vx ?? -Math.sin(yaw) * (t.speed || 0), vz = t.vz ?? -Math.cos(yaw) * (t.speed || 0), big = clamp01(((t.length || 5) - 5) / 12);
          const L = (t.length || 5) * 0.38, bx = t.x + Math.sin(yaw) * L, bz = t.z + Math.cos(yaw) * L; let k = carry.get(t) || 0;
          const half = (t.width || 1.9) * 0.44; for (const side of [-1, 1]) k = wheel(bx + Math.cos(yaw) * side * half, bz - Math.sin(yaw) * side * half, vx, vz, surfaceAt(bx, bz), dt * 0.7, k, 1 + big * 0.9, 0.24);
          carry.set(t, k);
        }
        if (carry.size > 40) carry.clear();
      }
      mesh.visible = live > 0; if (!live) return;
      const P = g.attributes.aPos.array, A = g.attributes.aLook.array; let n = 0;
      for (let i = 0; i < MAX * F; i += F) {
        if (p[i + 9] <= 0) continue;
        p[i + 8] += dt; const f = p[i + 8] / p[i + 9]; if (f >= 1) { p[i + 9] = 0; continue; }
        const k = 1 - Math.exp(-p[i + 13] * dt); // the puff takes on the speed of the wind
        p[i + 3] += (storm.wind[0] * 0.7 - p[i + 3]) * k; p[i + 5] += (storm.wind[1] * 0.7 - p[i + 5]) * k; p[i + 4] += (0.12 - p[i + 4]) * k;
        p[i] += p[i + 3] * dt; p[i + 1] += p[i + 4] * dt; p[i + 2] += p[i + 5] * dt; p[i + 6] += p[i + 7] * dt * (1 - 0.55 * f);
        const j = n * 4, m = n * 3; P[j] = p[i] - o.x; P[j + 1] = p[i + 1]; P[j + 2] = p[i + 2] - o.z; P[j + 3] = p[i + 6];
        const thin = 0.28 / Math.max(0.28, p[i + 6] * 0.55); // spreads, so it thins
        A[m] = p[i + 10] * (1 - f) * Math.min(1, p[i + 8] * 14) * Math.pow(thin, 0.5) * 1.5; A[m + 1] = p[i + 11]; A[m + 2] = p[i + 12]; n++;
      }
      live = n; g.instanceCount = n; mesh.visible = n > 0; if (!n) return;
      for (const k of ['aPos', 'aLook']) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    },
  };
}
