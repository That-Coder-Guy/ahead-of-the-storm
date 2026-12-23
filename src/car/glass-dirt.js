// What a week of gravel roads leaves on the glass. Baked once into a texture:
//   r  dust film and specks (washed off by rain)   g  bug splats   b  haze left at the ends of the wiper arcs   a  dried water spots
import { U } from '../core/uniforms.js';
import { Pass, makeRT } from '../core/pass.js';
import { BLADES } from './glass-wipers.js';

const v2 = p => `vec2(${p[0].toFixed(4)}, ${p[1].toFixed(4)})`;

export function bakeDirt(renderer, size, res) {
  const w = Math.round(size[0] * 1000 / res), h = Math.round(size[1] * 1000 / res), rt = makeRT(w, h, { type: 1009 /* UnsignedByteType */, mips: true });
  rt.texture.anisotropy = 4;
  const pass = new Pass(/* glsl */`
    uniform sampler2D tNoise;
    vec4 h41(vec2 p){ vec4 q = fract(vec4(p.xyxy)*vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw)*q.zywx); }
    vec4 N(vec2 p){ return textureLod(tNoise, p, 0.0); }
    float specks(vec2 m, float cell, float keep, float big){ /* one speck per cell, some missing; m in mm */
      vec2 c = floor(m/cell); vec4 a = h41(c + big*17.0); if (a.x > keep) return 0.0;
      vec2 p = (c + 0.2 + 0.6*a.yz)*cell; float r = mix(0.25, big, a.w*a.w); return (1.0 - smoothstep(r*0.5, r + 0.35, length(m - p)))*(0.4 + 0.6*fract(a.w*7.3));
    }
    void main(){
      vec2 size = ${v2(size)}, m = vUv*size, mm = m*1000.0;
      float cloudy = N(m*0.9).r*0.6 + N(m*3.3 + 0.4).r*0.4;
      float inArc = 0.0, arc = 0.0;
      ${BLADES.map(b => `{ vec2 p = m - ${v2(b.pivot)}; float r = sqrt(max(dot(p, p) - ${(b.offset ** 2).toFixed(6)}, 1e-6)), a = atan(p.y, p.x) - atan(${b.offset.toFixed(4)}, r);
        float in_ = smoothstep(${(b.r0 - 0.004).toFixed(4)}, ${(b.r0 + 0.004).toFixed(4)}, r)*(1.0 - smoothstep(${(b.r1 - 0.003).toFixed(4)}, ${(b.r1 + 0.002).toFixed(4)}, r))*smoothstep(${b.park.toFixed(3)}, ${(b.park + 0.01).toFixed(3)}, a)*(1.0 - smoothstep(${(b.park + b.sweep - 0.006).toFixed(3)}, ${(b.park + b.sweep + 0.004).toFixed(3)}, a));
        inArc = max(inArc, in_); float e = max(exp(-pow((r - ${(b.r1 + 0.003).toFixed(4)})/0.004, 2.0))*step(${b.park.toFixed(3)}, a)*step(a, ${(b.park + b.sweep).toFixed(3)}), exp(-pow((a - ${(b.park + b.sweep + 0.008).toFixed(3)})*r/0.005, 2.0))*step(${b.r0.toFixed(3)}, r)*step(r, ${b.r1.toFixed(3)}));
        arc = max(arc, e*(0.35 + 0.65*N(vec2(a*0.8 + r*2.0, r)).r)); arc = max(arc, in_*0.10*smoothstep(0.56, 0.72, N(vec2(r*4.7, a*0.05 + ${(b.r1 * 3).toFixed(2)})).r)); }`).join('\n')}
      float dust = cloudy*cloudy*0.55 + 0.9*specks(mm, 5.0, 0.55, 0.55) + 0.8*specks(mm + 3.1, 13.0, 0.4, 0.9) + 0.25*N(m*40.0).a*cloudy;
      float corner = smoothstep(0.75, 1.0, abs(vUv.x*2.0 - 1.0)) + smoothstep(0.80, 1.0, vUv.y)*0.6 + smoothstep(0.10, 0.0, vUv.y);
      dust = dust*mix(1.0, 0.30, inArc) + corner*0.22*cloudy;
      /* dried drops: thin rings */
      float spots = 0.0; for (int i = 0; i < 2; i++) { float cell = i == 0 ? 11.0 : 19.0; vec2 c = floor(mm/cell); vec4 a = h41(c + float(i)*77.0); if (a.x < 0.45) { vec2 p = (c + 0.3 + 0.4*a.yz)*cell; float r = 1.2 + 2.6*a.w, d = length(mm - p)*(1.0 + 0.18*(N(mm*0.03).g - 0.5)); spots += exp(-pow((d - r)/0.45, 2.0))*0.7 + 0.15*(1.0 - smoothstep(r - 0.6, r, d)); } }
      spots *= mix(1.0, 0.12, inArc)*smoothstep(0.38, 0.6, cloudy);
      /* bugs: they hit and smear up the glass */
      float bug = 0.0; for (int i = 0; i < 11; i++) {
        vec4 a = h41(vec2(float(i)*3.7 + 1.9, 5.3)), b = h41(vec2(float(i)*1.3 + 8.1, 2.7)); vec2 c = vec2(0.05 + 0.90*a.x, 0.16 + 0.78*a.y)*size*1000.0, d = mm - c; float s = 1.2 + 3.2*a.z*a.z;
        vec2 q = vec2(d.x*(1.0 + 0.0), d.y > 0.0 ? d.y*0.42 : d.y); float ang = atan(d.y, d.x), rough = N(vec2(ang*0.22 + b.x, b.y)).r;
        bug += (1.0 - smoothstep(0.4, 1.0, length(q)/(s*(0.55 + rough))))*(0.45 + 0.55*N(d*0.03 + b.xy).b);
        for (int j = 0; j < 7; j++) { vec4 e = h41(vec2(float(i*9 + j), 31.0)); vec2 o = vec2((e.x - 0.5)*5.0, (e.y - 0.12)*9.0)*s*0.6; bug += 0.8*(1.0 - smoothstep(0.2, 0.75, length((d - o)*vec2(1.0, 0.6))/(0.3 + 0.8*e.z))); }
      }
      gl_FragColor = vec4(dust, min(bug, 1.0), arc, spots); }`, { tNoise: U.tNoise });
  Pass.later.push(() => { pass.render(renderer, rt); renderer.setRenderTarget(null); pass.material.dispose(); });
  return rt.texture;
}
