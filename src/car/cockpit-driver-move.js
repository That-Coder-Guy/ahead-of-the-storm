// How the man at the wheel moves (his shape: cockpit-driver.js). His hands go round with the rim and, when that would twist them off, slide back along it, one after the other;
// the arms reach after them. The trunk gives way to what the truck does, the head looks into the curve. He is bent in the vertex shader; the page works out nine matrices a frame, and only while he can be seen.
import * as THREE from 'three';
import { EYE } from '../core/dims.js';
import { clamp, geometry } from './cockpit-geo.js';
import { createCabinMaterial } from './cockpit-mat.js';
import { PAL } from './cockpit-palette.js';
import { WHEEL_AT } from './cockpit-form.js';
import { BONES, ROOT, CHEST, HEAD, UPPER, FORE, HAND, HIP, NAPE, HOLD, shoulder, wrist, elbow, pole } from './cockpit-driver.js';

const DEG = Math.PI / 180, GRIPS = [-14, 44, 68, 90, 112, 136, 194, 255, 270, 285].map(d => d * DEG); // places on the rim where no spoke is in the way of the fingers
const FAR = 64 * DEG, SLIDE = 0.34, near = a => Math.atan2(Math.sin(a), Math.cos(a));                    // how far a hand goes along with the rim, seconds it takes to slide back
/** Single hairs over the skin, dense where the layer comes near that of felt; and what is sewn on a shirt: the strip with the buttons, two pockets, the seams of the sleeves */
const DRESS = /* glsl */`
  gSpec = vMat.x < 0.2 ? 1.0 : vUv.x < 0.5 ? 0.30 : 0.10;                    /* skin and cloth show no picture of the windows; eyes do */
  if (vUv.x < 0.5) { float dense = sat(4.0 - vMat.z), hair = texture2D(tNoise, vec2(atan(lp.x + ${-EYE[0]}, lp.z - ${(EYE[2] + 0.088).toFixed(3)})*0.42, lp.y*0.8)).a, k = smoothstep(0.30, 0.70, dense + (hair - 0.5)*3.4*dense*(1.0 - dense));
    s.albedo = mix(s.albedo, vec3(${PAL.hair.c.join(', ')})*(0.45 + 1.1*hair + 0.9*smoothstep(${(EYE[1] - 0.03).toFixed(3)}, ${(EYE[1] - 0.09).toFixed(3)}, lp.y)*hair*hair), k); }   /* the beard is going gray */
  else if (vUv.x > 1.5) { vec2 q = vec2(lp.x + ${-EYE[0]}, lp.y); float w = max(fwidth(q.x) + fwidth(q.y), 1e-5), front = step(lp.z, 0.06 + 0.33*(lp.y - 1.0))*step(vUv.x, 2.5), a = abs(q.x);
    #define SEAM(d) (sat(1.0 - (abs(d) - 0.0005)/w)*min(0.0012/w + 0.12, 1.0))
    vec2 b = abs(vec2(a - 0.085, q.y - 1.148)) - vec2(0.056, 0.063); float pocket = max(b.x, b.y), line = front*max(SEAM(abs(q.x + 0.004) - 0.0165), max(SEAM(pocket), SEAM(q.y - 1.172)*step(b.x, 0.0)));
    line = max(line, SEAM(vUv.y)*step(0.10, a)); vec2 c = vec2(q.x + 0.004, mod(q.y - 1.205, 0.082) - 0.041); float r = length(c), button = front*sat((0.0055 - r)/w + 0.5);
    s.albedo = mix(s.albedo*(1.0 - 0.42*line), vec3(0.36, 0.35, 0.31), button); }`;
const V3 = THREE.Vector3, M4 = THREE.Matrix4;

/** form: his pieces, from driver() in cockpit-driver.js. → { meshes, update(dt) } */
export function createDriver(ctx, form) {
  const { car } = ctx, bones = Array.from({ length: BONES }, () => new M4()), toWheel = WHEEL_AT.clone().invert();
  const material = createCabinMaterial({ uniforms: { uBone: { value: bones } }, vertexPars: `\nattribute vec3 aBone; uniform mat4 uBone[${BONES}];\n`, vertexLocal: 'mat4 bend = uBone[int(aBone.x + 0.5)]*aBone.z + uBone[int(aBone.y + 0.5)]*(1.0 - aBone.z); pos = (bend*vec4(pos, 1.0)).xyz; nrm = normalize(mat3(bend)*nrm);', relief: DRESS });
  const meshes = form.map(f => { const m = new THREE.Mesh(geometry(f), material); m.frustumCulled = false; m.name = 'driver'; return m; });

  const X = new V3(), Y = new V3(), Z = new V3(), m = new M4(), e = new THREE.Euler();
  /** a bone from a to b, with the bend of the elbow for its other axis */
  const along = (a, b, side, out) => { Y.copy(b).sub(a).normalize(); X.copy(side).addScaledVector(Y, -side.dot(Y)).normalize(); Z.crossVectors(X, Y); return out.makeBasis(X, Y, Z).setPosition(a); };
  const lean = (out, at, x, y, z) => { out.makeRotationFromEuler(e.set(x, y, z, 'YXZ')); X.set(...at); Y.copy(X).applyMatrix4(out); return out.setPosition(X.sub(Y)); };
  const arms = [-1, 1].map((s, k) => {
    const S = shoulder(s), W = wrist(s), hang = pole(s), E = elbow(S, W, hang, new V3()), side = new V3().crossVectors(X.copy(E).sub(S), Y.copy(W).sub(E));
    return { k, S, W, hang, home: s > 0 ? HOLD : Math.PI - HOLD, upper: along(S, E, side, new M4()).invert(), fore: along(E, W, side, new M4()).invert(), grip: s > 0 ? GRIPS[0] : GRIPS[6], from: 0, t: 1, at: 0 };
  });
  const s = new V3(), w = new V3(), el = new V3(), side = new V3(), sway = { roll: 0, nod: 0, turn: 0 }; let idle = 0;

  const place = (a, grip) => near(grip + car.steeringWheel - a.home);
  /** Where each hand is on its way round, radians from its place on a straight road */
  function hold(dt) {
    idle = Math.abs(car.steeringWheel) < 0.5 ? idle + dt : 0;
    for (const a of arms) {
      const other = arms[1 - a.k];
      if (a.t >= 1) {
        const go = place(a, a.grip), late = Math.abs(go) > FAR * 1.5; a.at = go;
        if ((Math.abs(go) > FAR && (other.t >= 1 || late)) || (idle > 0.8 && other.t >= 1 && Math.abs(near(a.grip - a.home)) > 0.2)) {
          const want = idle > 0.8 ? 0 : -Math.sign(go) * 0.35; let best = a.grip, d = 9; for (const g of GRIPS) { const p = place(a, g), q = Math.abs(p - want) + (Math.abs(near(g - other.grip)) < 0.6 ? 2 : 0); if (Math.abs(p) < FAR && q < d) { d = q; best = g; } }
          if (best !== a.grip) { a.from = go; a.grip = best; a.t = 0; }
        }
      }
      if (a.t < 1) { a.t = Math.min(a.t + dt / SLIDE, 1); const k = a.t * a.t * (3 - 2 * a.t); a.at = a.from + (place(a, a.grip) - a.from) * k; }
      a.at = clamp(a.at, -1.75, 1.75);                              // the rim runs through his fingers rather than breaking them
    }
  }
  function update(dt) {
    const k = dt ? 1 - Math.exp(-dt * 5) : 1, [ax, , az] = car.accel, t = ctx.time, still = Math.sin(t * 1.55);      // breath: fifteen a minute
    sway.roll += (clamp(ax * 0.010, -0.06, 0.06) - sway.roll) * k; sway.nod += (clamp(az * 0.007, -0.05, 0.012) - sway.nod) * k; sway.turn += (clamp(car.steer * 1.5, -0.55, 0.55) - sway.turn) * (dt ? 1 - Math.exp(-dt * 3.2) : 1);
    const look = sway.turn + 0.05 * Math.sin(t * 0.37) * Math.sin(t * 0.23 + 1);
    lean(bones[CHEST], HIP, sway.nod * 0.6 + still * 0.0022, look * 0.06, sway.roll * 0.6);
    bones[HEAD].multiplyMatrices(bones[CHEST], lean(m, NAPE, sway.nod * 0.8 + 0.012 * Math.sin(t * 0.31), look * 0.9, -sway.roll * 0.5 + look * 0.07));
    hold(dt);
    for (const a of arms) {
      const hand = bones[HAND + a.k].makeRotationZ(a.at).premultiply(WHEEL_AT).multiply(toWheel);
      w.copy(a.W).applyMatrix4(hand); s.copy(a.S).applyMatrix4(bones[CHEST]); elbow(s, w, a.hang, el); side.crossVectors(X.copy(el).sub(s), Y.copy(w).sub(el));
      along(s, el, side, bones[UPPER + a.k]).multiply(a.upper); along(el, w, side, bones[FORE + a.k]).multiply(a.fore);
    }
  }
  bones[ROOT].identity(); update(0); return { meshes, update };
}
