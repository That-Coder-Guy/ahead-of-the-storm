// Eye adaptation, white balance, sun glare, bloom, AgX tone mapping, FXAA, grain.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { Pass, makeRT } from './pass.js';

export function createPost(ctx) {
  const { renderer } = ctx;
  const LEVELS = 6; let mips = [], ups = [], ldr;
  const u = v => ({ value: v });
  const src = u(null), low = u(null), texel = u(new THREE.Vector2());
  // Bloom: ever smaller copies, then back up. The first copy takes each four pixels alone, tames what is very bright and drops what is no
  // number: at under two percent of the picture it can do without a wide blur, and the next step has one. On the way up the blur is a tent of
  // 1 2 1 texels each way, which four looks between the texels give.
  const first = new Pass(/* glsl */`uniform sampler2D tSrc;
    void main(){ vec3 c = min(textureLod(tSrc, vUv, 0.0).rgb, 4000.0); if (!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0); gl_FragColor = vec4(c/(1.0 + max(c.r, max(c.g, c.b))*0.02), 1.0); }`, { tSrc: src }, { name: 'bloom-first' });
  const TENT = 'uniform vec2 uTexel; vec3 tent(sampler2D t){ vec2 o = uTexel*0.5; return (textureLod(t, vUv + o, 0.0).rgb + textureLod(t, vUv - o, 0.0).rgb + textureLod(t, vUv + vec2(o.x, -o.y), 0.0).rgb + textureLod(t, vUv + vec2(-o.x, o.y), 0.0).rgb)*0.25; }\n';
  const down = new Pass(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; vec3 s(vec2 o){ return textureLod(tSrc, vUv + o*uTexel, 0.0).rgb; }
    void main(){ vec3 c = s(vec2(0.))*0.125; c += (s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.)))*0.125;
      c += (s(vec2(-2.,0.)) + s(vec2(2.,0.)) + s(vec2(0.,-2.)) + s(vec2(0.,2.)))*0.0625; c += (s(vec2(-2.,-2.)) + s(vec2(2.,-2.)) + s(vec2(-2.,2.)) + s(vec2(2.,2.)))*0.03125; gl_FragColor = vec4(c, 1.0); }`,
    { tSrc: src, uTexel: texel }, { name: 'bloom-down' });
  const up = new Pass(`${TENT} uniform sampler2D tSrc, tLow; void main(){ gl_FragColor = vec4(mix(textureLod(tSrc, vUv, 0.0).rgb, tent(tLow), 0.62), 1.0); }`, { tSrc: src, tLow: low, uTexel: texel }, { name: 'bloom-up' });
  // ---- metering, in 1×1 targets.
  // meter: r adapted ln(average luminance), g spread of ln(luminance) through the windshield, ba ln(R/G), ln(B/G) of the light falling on the scene
  const float = renderer.extensions.has('EXT_color_buffer_float');
  const one = () => makeRT(1, 1, { type: float ? THREE.FloatType : THREE.HalfFloatType, min: THREE.NearestFilter, mag: THREE.NearestFilter });
  const exp = [one(), one()], sunSeen = [one(), one()]; let ei = 0;
  const adapt = new Pass(SKY_LIB + /* glsl */`uniform sampler2D tSrc, tPrev; uniform float uDt, uSnap, uStrike; /* uStrike: the eye does not adapt to a flash */
    float ll(vec2 p){ return log(clamp(lum(textureLod(tSrc, p, 0.0).rgb), 1e-5, 60.0)); }
    vec4 ease(vec4 a, vec4 b, vec4 rate){ vec4 d = b - a; return a + sign(d)*min(abs(d), max(abs(d)*(1.0 - exp(-uDt*rate)), ${float ? '0.0' : '0.0045'})); } /* a half-float target cannot store smaller steps */
    void main(){ float s = 0.0, w = 0.0, m = 0.0, m2 = 0.0, n = 1e-4;
      for (int j = 0; j < 12; j++) for (int i = 0; i < 16; i++) { vec2 p = (vec2(float(i), float(j)) + 0.5)/vec2(16., 12.); vec2 q = (p - vec2(0.5, 0.56))*vec2(1.7, 2.0); float k = exp(-dot(q, q)*1.6) + 0.04; float l = ll(p); s += k*l; w += k; }
      float t = s/w;
      for (int j = 0; j < 6; j++) for (int i = 0; i < 12; i++) { vec2 p = vec2(0.24, 0.45) + (vec2(float(i), float(j)) + 0.5)/vec2(12., 6.)*vec2(0.56, 0.38); float l = ll(p); if (l > t - 2.5) { m += l; m2 += l*l; n += 1.0; } }
      float spread = sqrt(max(m2/n - m*m/(n*n), 0.0));
      vec3 E = (ambient(vec3(0.,1.,0.)) + ambient(vec3(0.,0.,1.))*0.5 + ambient(vec3(0.,0.,-1.))*0.5)*0.6 + uKeyColor*(0.35 + 0.65*max(uKeyDir.y, 0.0))*cloudShadow(uCarPos)/PI;
      vec4 now = vec4(t, spread, log(max(E.r, 1e-6)/max(E.g, 1e-6)), log(max(E.b, 1e-6)/max(E.g, 1e-6))), was = texelFetch(tPrev, ivec2(0), 0);
      gl_FragColor = uSnap > 0.5 ? now : ease(was, now, vec4(t > was.r ? mix(2.4, 0.35, uStrike) : 0.6, 0.8, 0.7, 0.7)); }`,
    { ...U, tSrc: src, tPrev: u(null), uDt: u(0.016), uSnap: u(1), uStrike: u(0) }, { name: 'metering' });
  // how much of the solar disc reaches the eye past clouds, roof, pillars and wires, read back from the finished picture
  const sunLook = new Pass(/* glsl */`uniform sampler2D tSrc, tPrev; uniform vec4 uSun; uniform vec2 uDisc; uniform float uDt, uSnap;
    void main(){ vec3 c = vec3(0.0); if (uSun.z < 0.0 && all(greaterThan(uSun.xy, vec2(-0.004))) && all(lessThan(uSun.xy, vec2(1.004))))
        for (int j = 0; j < 7; j++) for (int i = 0; i < 7; i++) { vec2 o = (vec2(float(i), float(j)) - 3.0)/3.0; if (dot(o, o) < 1.0) c += min(max(textureLod(tSrc, uSun.xy + o*uDisc, 0.0).rgb - 12.0, 0.0), 4000.0)/29.0; }
      if (!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0);
      gl_FragColor = vec4(uSnap > 0.5 ? c : mix(texelFetch(tPrev, ivec2(0), 0).rgb, c, 1.0 - exp(-uDt*22.0)), 1.0); }`,
    { tSrc: src, tPrev: u(null), uSun: u(new THREE.Vector4()), uDisc: u(new THREE.Vector2()), uDt: adapt.uniforms.uDt, uSnap: adapt.uniforms.uSnap }, { name: 'sun-look' });
  // What every pixel shares (exposure, white balance, contrast, the strength of the glare) is worked out once per corner of the triangle.
  const EYE_GLSL = 'flat varying vec4 vGain, vGlare; flat varying vec3 vWide, vLook; const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);';
  // the two colour matrices AgX starts with, as one: sRGB → Rec. 2020 → AgX inset (see three's tonemapping chunk)
  const m3 = m => `mat3(${m.map(x => x.toFixed(9)).join(',')})`, mul = (a, b) => [0, 1, 2].flatMap(c => [0, 1, 2].map(r => a[r] * b[c * 3] + a[r + 3] * b[c * 3 + 1] + a[r + 6] * b[c * 3 + 2]));
  const INSET = mul([0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859], [0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956]);
  const tone = new Pass(/* glsl */`${EYE_GLSL} uniform sampler2D tSrc, tBloom; uniform float uBloom, uNight; uniform vec2 uTan; uniform vec3 uSunEye;
    vec3 agx(vec3 c){ c = clamp((log2(max(${m3(INSET)}*c, 1e-10)) + 12.47393)*(1.0/16.499999), 0.0, 1.0);
      c = (((((15.5*c - 40.14)*c + 31.96)*c - 6.868)*c + 0.4298)*c + 0.1191)*c - 0.00232;
      c = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405)*c;
      return clamp(mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187)*pow(max(c, 0.0), vec3(2.2)), 0.0, 1.0); }
    void main(){ vec3 c = min(textureLod(tSrc, vUv, 0.0).rgb, 4000.0); if (!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0);
      c = mix(c, textureLod(tBloom, vUv, 0.0).rgb, uBloom)*vGain.rgb;
      /* glare: light scattered in the windshield, the lens and the eye */
      if (vGlare.a > 0.0) { vec3 ray = normalize(vec3((vUv*2.0 - 1.0)*uTan, -1.0)); float th = degrees(length(ray - uSunEye));
        c += (vGlare.rgb*(0.50*exp(-th/0.85) + 0.030/(1.0 + th*th/9.0)) + vWide*0.0050/(1.0 + th*th/200.0))*vGlare.a; }
      vec2 q = vUv - 0.5; c *= 1.0 - 0.55*dot(q, q); float l = dot(c, LUM);
      if (uNight > 0.0) { c = mix(c, l*vec3(0.80, 0.95, 1.22), 0.45*uNight*exp(-l*9.0)); l = dot(c, LUM); } /* rod vision */
      c = agx(c*pow((l + 0.055)/0.215, vLook.x)); /* the offset keeps the cabin's shadows open */
      c = pow(c, vec3(1.18)); l = dot(c, LUM); c = max(mix(vec3(l), c, vLook.y), 0.0);
      c = mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114))); }`,
    { tSrc: src, tBloom: u(null), tExp: u(null), tSun: u(null), uSun: sunLook.uniforms.uSun, uSunEye: u(new THREE.Vector3()), uTan: u(new THREE.Vector2()), uClear: u(0), uDazzle: u(1), uBloom: u(0.045), uNight: U.uNight }, { name: 'tone', vertex: { head: EYE_GLSL + 'uniform sampler2D tExp, tSun; uniform float uNight, uClear, uDazzle;', main: /* glsl */`
      vec4 mt = texelFetch(tExp, ivec2(0), 0);
      /* exposure follows the time of day; where the scene is darker than a clear sky at this hour it follows only in part, so a storm looks dark */
      float e = 0.205*exp(-0.80*mt.r + clamp(0.22*(mt.r - uClear), -0.50, 0.0)*(1.0 - uNight))*uDazzle;
      /* the eye discounts part of the light's colour, never all of it */
      vec2 il = clamp(mt.ba, vec2(-0.6, -3.0), vec2(1.6, 0.6)); float strong = clamp(length(il*vec2(1.0, 0.6)) - 0.15, 0.0, 1.4); vec3 light = exp(vec3(il.x, 0.0, il.y));
      vec3 g = exp(-vec3(il.x*(il.x > 0.0 ? 0.44 : 1.0), 0.0, il.y*(il.y < 0.0 ? 0.27 : 0.9))*(1.0 - uNight)); vGain = vec4(g*(dot(light, LUM)/dot(g*light, LUM))*e, 1.0);
      vec3 sun = texelFetch(tSun, ivec2(0), 0).rgb, hue = sun/max(dot(sun, LUM), 1e-4); float sl = dot(sun, LUM)*e;
      vGlare = vec4(mix(vec3(1.0), hue, 0.55), sl > 0.01 ? sqrt(sl)*min(sl, 1.0) : 0.0); vWide = mix(vec3(1.0), hue, 0.8);
      /* a scene lit flat gets the contrast a photographer would give it */
      vLook = vec3(mix(mix(1.34, 1.10, smoothstep(0.35, 1.1, mt.g)), 1.0, uNight) - 1.0, 1.24 - 0.22*strong, 0.0);` } });
  // ln(average luminance) of this view under a clear sky, against the sine of the sun's elevation (measured)
  const CLEAR = [[-0.2, -7.1], [-0.148, -7.07], [-0.088, -6.48], [-0.04, -4.85], [0.01, -2.85], [0.045, -2.0], [0.097, -1.4], [0.186, -1.0], [0.37, -0.7], [1, -0.6]];
  const clearLevel = y => { let i = 1; while (i < CLEAR.length - 1 && y > CLEAR[i][0]) i++; const [a, b] = [CLEAR[i - 1], CLEAR[i]]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))); };
  const eye = new THREE.Vector3(), m4 = new THREE.Matrix4(); let dazzle = 0;
  /** Where the sun is on screen, and how hard lightning is hitting the eye. */
  function aim(dt) {
    const cam = ctx.camera, t = Math.tan(cam.fov * Math.PI / 360), S = tone.uniforms;
    eye.copy(U.uSunDir.value).applyMatrix4(m4.extractRotation(cam.matrixWorld).transpose()); S.uSunEye.value.copy(eye); S.uTan.value.set(t * cam.aspect, t);
    const z = Math.min(eye.z, -1e-3); S.uSun.value.set(0.5 - eye.x / z / (t * cam.aspect) * 0.5, 0.5 - eye.y / z / t * 0.5, eye.z, 0); sunLook.uniforms.uDisc.value.set(0.0046 / (t * cam.aspect) * 0.5, 0.0046 / t * 0.5);
    S.uClear.value = clearLevel(U.uSunDir.value.y);
    let f = 0; U.uFlashPos.value.forEach((p, i) => { f += U.uFlashI.value.getComponent(i) / (1 + p.distanceToSquared(U.uCarPos.value) / 6e6); });
    f *= 1 - U.uFlashEye.value.x; dazzle = f > dazzle ? f : dazzle + (f - dazzle) * (1 - Math.exp(-dt * 5)); S.uDazzle.value = 1 / (1 + 2.6 * dazzle); adapt.uniforms.uStrike.value = Math.min(1, dazzle * 12);
  }
  const fxaa = new Pass(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uTime, uReach;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
    void main(){ vec2 t = uTexel; vec4 m = textureLod(tSrc, vUv, 0.0);
      float nw = textureLod(tSrc, vUv + vec2(-t.x, t.y), 0.0).a, ne = textureLod(tSrc, vUv + t, 0.0).a, sw = textureLod(tSrc, vUv - t, 0.0).a, se = textureLod(tSrc, vUv + vec2(t.x, -t.y), 0.0).a;
      float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se))); vec3 c = m.rgb;
      if (hi - lo > max(0.045, hi*0.11)) { vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float r = max((nw + ne + sw + se)*0.03125, 0.0078); d = clamp(d/(min(abs(d.x), abs(d.y)) + r), -uReach, uReach)*t;
        vec3 a = 0.5*(textureLod(tSrc, vUv + d*(1.0/3.0 - 0.5), 0.0).rgb + textureLod(tSrc, vUv + d*(2.0/3.0 - 0.5), 0.0).rgb); vec4 b = vec4(a*0.5, 0.0) + 0.25*(textureLod(tSrc, vUv - d*0.5, 0.0) + textureLod(tSrc, vUv + d*0.5, 0.0));
        float lb = dot(b.rgb, vec3(0.299, 0.587, 0.114)); c = lb < lo || lb > hi ? a : b.rgb; }
      float g = h(gl_FragCoord.xy + fract(uTime)*311.0) - 0.5; c += g*0.016*(1.0 - 0.6*m.a); gl_FragColor = vec4(c, 1.0); }`, { tSrc: src, uTexel: texel, uTime: U.uTime, uReach: u(ctx.quality.msaa ? 1.5 : 8) }, { name: 'fxaa' });
  let snap = 3;
  ctx.bus.on('snapExposure', () => { snap = 3; });

  return {
    /** 1×1 float texture, r = adapted ln(average luminance) */
    get exposureTexture() { return exp[ei].texture; }, get exposureTarget() { return exp[ei]; },
    tone, up,
    resize(w, h) {
      [...mips, ...ups, ldr].forEach(t => t?.dispose()); mips = []; ups = [];
      for (let i = 0, a = w >> 1, b = h >> 1; i < LEVELS; i++, a >>= 1, b >>= 1) { mips.push(makeRT(a, b, {})); if (i < LEVELS - 1) ups.push(makeRT(a, b, {})); }
      ldr = makeRT(w, h, { type: THREE.UnsignedByteType });
    },
    render(tex, dt) {
      let s = tex; const W = ldr.width, H = ldr.height;
      src.value = s; first.render(renderer, mips[0]); s = mips[0].texture;
      for (let i = 1; i < LEVELS; i++) { src.value = s; texel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height); down.render(renderer, mips[i]); s = mips[i].texture; }
      let l = mips[LEVELS - 1];
      for (let i = LEVELS - 2; i >= 0; i--) { src.value = mips[i].texture; low.value = l.texture; texel.value.set(1 / l.width, 1 / l.height); up.render(renderer, ups[i]); l = ups[i]; }
      src.value = mips[Math.min(3, LEVELS - 1)].texture; adapt.uniforms.tPrev.value = exp[ei].texture; adapt.uniforms.uDt.value = dt; adapt.uniforms.uSnap.value = snap > 0 ? 1 : 0; snap--;
      aim(dt); sunLook.uniforms.tPrev.value = sunSeen[ei].texture; ei ^= 1; adapt.render(renderer, exp[ei]);
      src.value = tex; sunLook.render(renderer, sunSeen[ei]);
      tone.uniforms.tBloom.value = ups[0].texture; tone.uniforms.tExp.value = exp[ei].texture; tone.uniforms.tSun.value = sunSeen[ei].texture; texel.value.set(1 / W, 1 / H); tone.render(renderer, ldr);
      src.value = ldr.texture; fxaa.render(renderer, null);
    },
  };
}
