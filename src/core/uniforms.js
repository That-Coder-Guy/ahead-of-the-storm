// One shared set of uniforms. Every material spreads these references ({...U}), so updating U.x.value here
// updates the whole world. NEVER replace a uniform object, only its .value.
import * as THREE from 'three';

const N = 256;
/** RGBA8, 256², tiling. r: gradient-noise fbm, g: single-octave gradient noise, b: worley (0 at cell centres), a: white noise */
function buildNoise() {
  const d = new Uint8Array(N * N * 4);
  let seed = 1337;
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0), ((seed ^ (seed >>> 13)) >>> 0) / 4294967296);
  const grads = new Float32Array(64 * 64 * 2);
  for (let i = 0; i < 64 * 64; i++) { const a = rnd() * Math.PI * 2; grads[i * 2] = Math.cos(a); grads[i * 2 + 1] = Math.sin(a); }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x, y, f, o) => {
    const xi = Math.floor(x * f), yi = Math.floor(y * f), xf = x * f - xi, yf = y * f - yi;
    const g = (ix, iy, dx, dy) => { const k = ((((iy % f) + f) % f + o * 7) & 63) * 64 + ((((ix % f) + f) % f + o * 13) & 63); return grads[k * 2] * dx + grads[k * 2 + 1] * dy; };
    const u = fade(xf), v = fade(yf);
    const a = g(xi, yi, xf, yf), b = g(xi + 1, yi, xf - 1, yf), c = g(xi, yi + 1, xf, yf - 1), e = g(xi + 1, yi + 1, xf - 1, yf - 1);
    return (a + (b - a) * u) + ((c + (e - c) * u) - (a + (b - a) * u)) * v;
  };
  const W = 12, pts = [];
  for (let i = 0; i < W * W; i++) pts.push(rnd(), rnd());
  const worley = (x, y) => {
    const xi = Math.floor(x * W), yi = Math.floor(y * W); let m = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, k = (((cy % W) + W) % W) * W + ((cx % W) + W) % W;
      const dx = cx + pts[k * 2] - x * W, dy = cy + pts[k * 2 + 1] - y * W; m = Math.min(m, dx * dx + dy * dy);
    }
    return Math.sqrt(m);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    let s = 0, a = 1, f = 4; for (let o = 0; o < 5; o++) { s += a * perlin(u, v, f, o); a *= 0.5; f *= 2; }
    d[i] = Math.max(0, Math.min(255, (s * 0.62 + 0.5) * 255));
    d[i + 1] = Math.max(0, Math.min(255, (perlin(u, v, 8, 9) * 0.75 + 0.5) * 255));
    d[i + 2] = Math.min(255, worley(u, v) * 200);
    d[i + 3] = rnd() * 255;
  }
  return d;
}
export const noiseData = buildNoise();
export const noiseTex = new THREE.DataTexture(noiseData, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.magFilter = THREE.LinearFilter;
noiseTex.generateMipmaps = true; noiseTex.anisotropy = 8; noiseTex.needsUpdate = true;

/** CPU bilinear lookup identical to textureLod(tNoise, vec2(u,v), 0.)[ch] */
export function sampleNoise(u, v, ch = 0) {
  const x = (u - Math.floor(u)) * N - 0.5, y = (v - Math.floor(v)) * N - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const g = (a, b) => noiseData[(((b + N) % N) * N + ((a + N) % N)) * 4 + ch] / 255;
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), e = g(xi + 1, yi + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (e - c) * fx) * fy;
}

const px = (r, g, b, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
export const WHITE = px(255, 255, 255), BLACK = px(0, 0, 0);

const u = value => ({ value });
const V2 = (...a) => new THREE.Vector2(...a), V3 = (...a) => new THREE.Vector3(...a), V4 = (...a) => new THREE.Vector4(...a);

export const U = {
  // ---- frame
  uTime: u(0),                       // seconds since start (sim time; stops when paused)
  uCamPos: u(V3()),                  // camera of the pass being rendered, render space
  uOrigin: u(V4()),                  // x: origin.x, y: origin.z mod PERIOD, z: origin.z mod MILE
  uRes: u(V2(1, 1)),                 // pixel size of the target being rendered
  uMirror: u(0),                     // 1 while rendering the rear-view pass
  // ---- light (radiometric scale: clear noon sun irradiance ≈ 17, day sky radiance ≈ 1, full moon ≈ 0.02)
  uSunDir: u(V3(0, 1, 0)),           // the real sun, can be below the horizon
  uMoonDir: u(V3(0, 1, 0)),
  uKeyDir: u(V3(0, 1, 0)),           // whichever of sun/moon currently lights the scene
  uKeyColor: u(V3(1, 1, 1)),         // its irradiance at the ground after the atmosphere, BEFORE cloud shadow
  uNight: u(0),                      // 0 day … 1 full night
  tDome: u(BLACK),                   // equirect of full sky incl. clouds, mipmapped, linear HDR. use dirToUV()
  tIrr: u(BLACK),                    // cosine-convolved dome (irradiance / PI), same mapping
  tSkyView: u(BLACK),                // clear-sky atmosphere LUT (no clouds). use skyViewUV()
  tCloudShadow: u(WHITE),            // r: sunlight transmitted by clouds, top-down map
  uCloudShadowRect: u(V4(0, 0, 40000, 0)), // render-space centre xz, size in m
  tNoise: u(noiseTex),
  uHaze: u(V3(0.55e-4, 0.72e-4, 1.02e-4)), // extinction per metre near the ground
  // ---- shadow maps: 0 near, 1 far, 2 cabin
  tShadow0: u(null), tShadow1: u(null), tShadow2: u(null),
  uShadowM0: u(new THREE.Matrix4()), uShadowM1: u(new THREE.Matrix4()), uShadowM2: u(new THREE.Matrix4()),
  uShadowOn: u(1),
  // ---- storm
  uStorm: u(V4(-20000, 0, 1, 0)),    // x: render-space z of the gust front, y: x-offset for noise, z: strength 0..1, w: slow evolution time
  uWind: u(V4(0, 0, 0, 0)),          // xy: wind at the car (x,z m/s), z: gustiness 0..1, w: accumulated wind phase (m)
  uFlashPos: u([V3(), V3(), V3(), V3()]), // render space
  uFlashEye: u(V4(1, 0, 1, 0)),          // lightning for an eye used to the dark: gain and roll-off of what it lights, gain and roll-off of the glow in the clouds (atmosphere.js)
  uFlashI: u(V4()),                  // intensity of each flash channel now, 0 when dark
  // ---- the truck
  uCarPos: u(V3()),                  // render space, the origin of truck space: on the road, 1.55 m behind the front axle
  uCarFwd: u(V3(0, 0, -1)),
  uHeadPos: u([V3(), V3()]),
  uHeadDir: u(V3(0, 0, -1)),
  uHeadlight: u(0),                  // 0 off, 1 low beam, 2 high beam instead (smoothed); 0.15 daytime running lamps after dark
  uBeam: u([V4(), V4(), V4(), V4(), V4()]), // shape of the beam that burns now, four lobes: strength (1 = hot spot of the low beam), middle to the right, 1/width, middle up, 1/height, as sines
  uLamp: u(V4(1, 0.68, 0.42, 0)),    // rgb: irradiance at 1 m where the strength is 1; w: how far the light to the left is held down
  uTailLight: u(V3()),               // tail lamps, irradiance at 1 m straight behind each (only the rain shows it: the ground they light is out of sight of the seat): red of the left one, red of the right one, white of each when reversing
  uCabinLight: u(0),                 // instrument lighting 0..1
  // ---- screen inputs for the cockpit pass
  tExterior: u(BLACK),               // the finished HDR view outside the truck, mipmapped; uv = gl_FragCoord.xy/uRes
  tHidden: u(BLACK),                 // r = 1 where solid parts of the cab hide the outside view, shrunk by a few pixels; half size, nearest
  tRear: u(BLACK),                   // rear-view render (already flipped like a mirror)
};

const WIDTH = { 0x1406: 1, 0x8b50: 2, 0x8b51: 3, 0x8b52: 4 }, seen = new WeakSet(); // float, vec2, vec3, vec4
/** three.js remembers what it last sent for a single uniform, but flattens and sends every array again with every material, though they
    change once a frame or never. This gives the arrays of all finished programs the same memory. */
export function rememberArrays(programs) {
  for (const p of programs) {
    if (seen.has(p) || !p.isReady()) continue; seen.add(p);
    for (const u of p.getUniforms().seq) {
      const w = u.size && WIDTH[u.type]; if (!w) continue;
      const send = u.setValue, n = u.size * w, last = new Float64Array(n).fill(NaN); let k = 0, same = true;
      const check = x => { if (last[k] !== x) { last[k] = x; same = false; } k++; };
      u.setValue = function (gl, v) {
        k = 0; same = true; if (typeof v[0] === 'number') while (k < n) check(v[k]); else for (let i = 0; k < n; i++) { const e = v[i]; check(e.x); check(e.y); if (w > 2) check(e.z); if (w > 3) check(e.w); }
        if (!same) send.call(this, gl, v);
      };
    }
  }
}
