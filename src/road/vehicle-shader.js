// Shader hooks (createWorldMaterial) for the traffic bodies built in vehicles.js.

export const VEHICLE_VERT = /* glsl */`
attribute vec4 aMat, iPaint, iState;     /* aMat: material id, wheel radius, wheel z, turns · iPaint: rgb, seed · iState: lamps, brake, distance rolled, speed */
varying vec4 vPaint, vState; varying vec3 vMat; varying vec3 vObj;`;

export const VEHICLE_LOCAL = /* glsl */`
  vPaint = iPaint; vState = iState; vMat = vec3(aMat.x, position.y - aMat.y, position.z - aMat.z); vObj = nrm;
  if (aMat.w > 0.5) {
    float a = -iState.z/aMat.y, c = cos(a), n = sin(a); vec2 q = pos.yz - aMat.yz;
    pos.yz = aMat.yz + vec2(c*q.x - n*q.y, n*q.x + c*q.y); nrm.yz = vec2(c*nrm.y - n*nrm.z, n*nrm.y + c*nrm.z);
  }`;

export const VEHICLE_FRAG = /* glsl */`
varying vec4 vPaint, vState; varying vec3 vMat; varying vec3 vObj;
uniform float uKind;                    /* 1: the tractor-trailer, whose lamps and grille are geometry */
uniform vec4 uArch, uHeadR, uGrilleR, uTailR, uShut, uEnds;
float rectMask(vec2 p, vec4 r, float soft){ vec2 d = abs(vec2(abs(p.x) - r.x, p.y - r.y)) - r.zw; return 1.0 - smoothstep(-soft, soft, max(d.x, d.y)); }
bool inArch(vec3 q){                     /* wheel arches are cut out of the sheet metal */
  float d = 9.0; for (int i = 0; i < 3; i++) { float z = i == 0 ? uArch.x : i == 1 ? uArch.y : uArch.z; d = min(d, length(vec2(q.z - z, q.y - uArch.w + 0.05))); }
  return abs(q.x) > 0.55 && d < uArch.w && abs(vObj.x) > 0.25;
}`;

/** Bodywork mirrors the sky above the horizon, and the road and grass below it. */
export const VEHICLE_AMBIENT = /* glsl */`
vec3 ambientDiffuse(vec3 P, vec3 N){ return ambient(N); }
vec3 ambientSpecular(vec3 P, vec3 R, float rough){
  vec3 up = R; up.y = max(up.y, 0.0); vec3 sky = domeRadiance(normalize(up), 0.4 + rough*7.5);
  vec3 land = (ambient(vec3(0., 1., 0.)) + uKeyColor*max(uKeyDir.y, 0.0)*cloudShadow(P)/PI)*mix(vec3(0.082, 0.088, 0.052), vec3(0.100, 0.098, 0.093), smoothstep(-0.10, -0.45, R.y));   /* grass out to the horizon, asphalt underneath */
  return mix(land, sky, smoothstep(-0.06 - rough*0.3, 0.02 + rough*0.2, R.y));
}`;

export const VEHICLE_SURFACE = /* glsl */`
  float id = floor(vMat.x + 0.5); vec3 q = vLocal; float ao = 0.35 + 0.65*smoothstep(0.1, 0.9, q.y);
  if ((id < 0.5 || (id > 1.5 && id < 2.5)) && inArch(q)) discard;
  float grime = texture2D(tNoise, vec2(q.z*0.23, q.y*0.6) + vPaint.w*9.0).r, low = smoothstep(0.95, 0.15, q.y);
  float lamps = vState.x, brake = vState.y; vec3 glow = vec3(0.0);
  float px = max(fwidth(q.y), fwidth(q.x)), fz = fwidth(q.z);
  if (id < 0.5) {                        /* ---- paint, with lamps, grille and plates projected along the length */
    s.albedo = vPaint.rgb; s.roughness = 0.22; s.specular = 1.05;
    float front = step(q.z, uEnds.x)*smoothstep(-0.10, -0.28, vObj.z), rear = step(uEnds.y, q.z)*smoothstep(0.1, 0.28, vObj.z);
    float gr = rectMask(q.xy, uGrilleR, 0.006 + px)*front; vec4 rim = uGrilleR; rim.zw += 0.022;
    float chrome = rectMask(q.xy, rim, 0.004 + px)*front*(1.0 - gr);
    s.albedo = mix(s.albedo, vec3(0.012)*(0.6 + 0.8*step(0.35, fract(q.y*22.0))), gr); s.roughness = mix(s.roughness, 0.5, gr);
    s.albedo = mix(s.albedo, vec3(0.62), chrome); s.metalness = chrome;
    float plate = max(rectMask(q.xy, vec4(0., uGrilleR.y - uGrilleR.w*0.62, 0.155, 0.078), px)*front, rectMask(q.xy, vec4(0., uEnds.z, 0.155, 0.078), px)*rear);
    s.albedo = mix(s.albedo, vec3(0.55, 0.56, 0.58)*(0.75 + 0.25*step(0.03, abs(q.y - uEnds.z))), plate);
    float hd = rectMask(q.xy, uHeadR, 0.004 + px)*front; vec2 hc = (vec2(abs(q.x), q.y) - uHeadR.xy)*vec2(0.8, 1.0);
    s.albedo = mix(s.albedo, vec3(0.32, 0.33, 0.35), hd); s.roughness = mix(s.roughness, 0.08, hd); s.metalness = mix(s.metalness, 0.5, hd);
    glow += vec3(1.0, 0.93, 0.80)*hd*lamps*(exp(-dot(hc, hc)*420.0)*60.0 + 1.6);
    float tl = rectMask(q.xy, uTailR, 0.004 + px)*rear;
    float seam = min(abs(q.y - uTailR.y + uTailR.w + 0.05), max(abs(abs(q.x) - uTailR.x + uTailR.z*0.6), step(q.y, uTailR.y - uTailR.w - 0.05)));     /* boot lid and bumper joints */
    s.albedo *= 1.0 - 0.7*rear*(1.0 - smoothstep(0.004, 0.005 + px, seam))*min(1.0, 0.010/max(px, 0.004));
    s.albedo = mix(s.albedo, vec3(0.022), rear*step(q.y, uArch.w - 0.02)); s.roughness = mix(s.roughness, 0.55, rear*step(q.y, uArch.w - 0.02));
    s.albedo = mix(s.albedo, vec3(0.34, 0.008, 0.008), tl); s.roughness = mix(s.roughness, 0.12, tl); glow += vec3(1.0, 0.018, 0.008)*tl*(lamps*0.9 + brake*7.0);
    /* shut lines and door handles on the flanks */
    float flank = step(0.55, abs(vObj.x))*step(q.y, uShut.w)*step(0.30, q.y), cut = 0.0;
    for (int i = 0; i < 3; i++) { float z = i == 0 ? uShut.x : i == 1 ? uShut.y : uShut.z; cut = max(cut, 1.0 - smoothstep(0.003, 0.004 + fz, abs(q.z - z))); }
    s.albedo *= 1.0 - 0.75*cut*flank*min(1.0, 0.008/max(fz, 0.004));
    for (int i = 0; i < 2; i++) { float z = (i == 0 ? uShut.y : uShut.z) - 0.16; if (abs(q.z - z) < 0.09 && abs(q.y - uShut.w + 0.10) < 0.016 && flank > 0.0 && uKind < 0.5) s.albedo *= 0.35; }
    if (uKind > 0.5) {
      /* coachline along cab and sleeper, sleeper luggage door, rivet-free panel joints, hood-to-cowl gap */
      float side = step(0.75, abs(vObj.x)), wide = 0.75*min(1.0, 0.008/max(px, 0.004));
      float line = 1.0 - smoothstep(0.030, 0.032 + px, abs(q.y - 1.50 - 0.05*step(q.z, -8.45))); float line2 = 1.0 - smoothstep(0.008, 0.010 + px, abs(q.y - 1.42 - 0.05*step(q.z, -8.45)));
      vec3 coach = lum(vPaint.rgb) > 0.2 ? vec3(0.16, 0.012, 0.014) : vec3(0.55, 0.55, 0.53); if (q.z > -10.4 && q.y > 1.3) s.albedo = mix(s.albedo, coach, side*max(line, line2*min(1.0, 0.02/max(px, 0.01))));
      float d = max(abs(q.z + 6.52) - 0.33, abs(q.y - 1.18) - 0.13); s.albedo *= 1.0 - wide*side*(1.0 - smoothstep(0.003, 0.004 + px, abs(d)))*step(-7.0, q.z);
      if (q.z > -8.0 && q.z < -7.3 && side > 0.5) s.albedo *= 1.0 - wide*(1.0 - smoothstep(0.003, 0.004 + px, abs(q.y - 1.05)));
      ao = mix(ao, 1.0, 0.35); ao *= 1.0 - 0.45*(1.0 - smoothstep(0.0, 0.16, abs(q.z + 6.98)))*step(q.y, 2.8);   /* the slot between cab and sleeper */
    }
  } else if (id < 1.5) {                 /* ---- glass over a dark cabin: seat backs, a pale headliner, somebody at the wheel */
    s.albedo = vec3(0.016, 0.018, 0.018); s.roughness = 0.04; s.specular = 1.5;
    if (uKind > 0.5 && vObj.z < -0.5) {
      vec2 h = vec2(q.x + 0.46, q.y - 2.30); float man = 1.0 - smoothstep(0.0, 0.03 + px, min(length(h*vec2(1.0, 0.8)) - 0.085, (length((h + vec2(0.0, 0.33))*vec2(0.62, 1.0)) - 0.17)*0.8));
      s.albedo += man*mix(vec3(0.018, 0.020, 0.026), vec3(0.046, 0.031, 0.024), smoothstep(-0.14, -0.08, h.y)); s.albedo += vec3(0.020)*smoothstep(2.05, 2.0, q.y);
    }
  } else if (id < 2.5) { s.albedo = vec3(0.022); s.roughness = 0.55; }
  else if (id < 3.5) {
    s.albedo = vec3(0.60, 0.61, 0.62); s.metalness = 0.92; s.roughness = 0.17;
    if (uKind > 0.5 && vObj.z < -0.8 && q.z < -10.7) {      /* bumper: plate, tow-hook slots, fog lamps */
      float pl = rectMask(q.xy, vec4(0., 0.50, 0.155, 0.078), px), slot = rectMask(q.xy, vec4(0.36, 0.50, 0.07, 0.035), px); float fog = 1.0 - smoothstep(0.055, 0.058 + px, length(vec2(abs(q.x) - 0.72, q.y - 0.51)));
      s.albedo = mix(s.albedo, vec3(0.50, 0.52, 0.55)*(0.72 + 0.28*step(0.03, abs(q.y - 0.49))), pl); s.metalness *= 1.0 - max(pl, slot); s.albedo = mix(s.albedo, vec3(0.01), slot); s.albedo = mix(s.albedo, vec3(0.45, 0.42, 0.30), fog); s.metalness *= 1.0 - 0.6*fog;
    }
    if (uKind > 0.5 && q.y > 1.0 && q.y < 2.2 && q.z > -7.3 && q.z < -7.0) s.albedo *= 0.55 + 0.45*step(0.35, length(fract(vec2(q.y, atan(vObj.x, vObj.z)*0.098)/0.045) - 0.5))*1.0;   /* perforated heat shield */
  }
  else if (id < 4.5) { s.albedo = vec3(0.026, 0.025, 0.024); s.roughness = 0.88; s.specular = 0.7; }
  else if (id < 5.5) {                   /* ---- wheel: five double spokes that smear out with speed */
    float r = length(vMat.yz), a = atan(vMat.y, vMat.z), sp = smoothstep(-0.15, 0.25, cos(a*5.0) + 0.55 - r*0.6);
    sp = max(mix(sp, 0.55, smoothstep(3.0, 11.0, vState.w)), smoothstep(0.075, 0.06, r));
    s.albedo = mix(vec3(0.012), vec3(0.42, 0.43, 0.44), sp); s.metalness = 0.65*sp; s.roughness = 0.36;
    if (uKind > 0.5) {                   /* disc wheels: ten hand holes, ten nuts, a hub cap */
      float blur = smoothstep(2.0, 7.0, vState.w), ca = cos(a*10.0), hole = smoothstep(0.35, 0.60, ca)*(1.0 - smoothstep(0.018, 0.026, abs(r - 0.245))), nut = smoothstep(0.4, 0.8, -ca)*(1.0 - smoothstep(0.008, 0.014, abs(r - 0.165)));
      hole = mix(hole, 0.36*(1.0 - smoothstep(0.018, 0.026, abs(r - 0.245))), blur); nut = mix(nut, 0.0, blur);
      s.albedo = vec3(0.52, 0.53, 0.54)*(1.0 - 0.93*hole)*(1.0 - 0.45*nut)*mix(1.0, 0.55, smoothstep(0.010, 0.0, abs(r - 0.115))); s.metalness = 0.85*(1.0 - hole); s.roughness = 0.30;
    }
  } else if (id < 6.5) { s.albedo = vec3(0.010); s.roughness = 0.9; s.specular = 0.3; ao = 0.25; }
  else if (id < 7.5) {                   /* ---- sheet-and-post van trailer with conspicuity tape */
    float side = step(0.5, abs(vObj.x)), back = step(0.5, vObj.z), rib = abs(fract(q.z/0.61) - 0.5), pw = fz/0.61;
    s.albedo = vec3(0.66, 0.66, 0.64)*(0.86 + 0.20*grime); s.roughness = 0.42;
    s.albedo *= 1.0 - 0.13*side*(1.0 - smoothstep(0.02, 0.035 + pw, rib))*step(1.1, q.y)*min(1.0, 0.06/max(pw, 0.03));
    s.albedo *= 1.0 - 0.7*back*(1.0 - smoothstep(0.006, 0.014, abs(q.x)));
    s.albedo = mix(s.albedo, vec3(0.30), back*(1.0 - smoothstep(0.012, 0.022, min(abs(abs(q.x) - 0.42), abs(abs(q.x) - 0.86)))));
    float tape = (side*step(0.45, fract(q.z/1.4)) + back)*step(abs(q.y - 1.20), 0.028);
    s.albedo = mix(s.albedo, mix(vec3(0.62), vec3(0.42, 0.01, 0.012), step(0.5, fract((q.z*side + q.x*back)/0.46))), min(tape, 1.0));
    if (q.y < 1.12) s.albedo *= 0.75;
  } else if (id > 9.5 && id < 10.5) {    /* ---- quad headlamps behind clear lenses */
    vec2 c = vec2(abs(abs(q.x) - 0.85) - 0.112, q.y - 0.99); float r = length(c), bowl = 1.0 - smoothstep(0.092, 0.096 + px, r), hot = exp(-r*r*900.0);
    s.albedo = mix(vec3(0.035), vec3(0.55, 0.56, 0.58)*(0.35 + 0.65*smoothstep(0.02, 0.09, r))*(0.8 + 0.2*sin(q.x*190.0)*(1.0 - smoothstep(0.004, 0.02, px))), bowl); s.metalness = 0.6*bowl; s.roughness = 0.10; s.normal = normalize(s.normal + vec3(sign(q.x)*c.x*sign(abs(q.x) - 0.85), c.y, 0.0)*4.0*bowl);
    glow += vec3(1.0, 0.92, 0.78)*bowl*lamps*step(abs(q.x), 0.85 + 9.0*step(1.5, lamps))*(hot*26.0 + 0.9);  /* low beams inboard, all four when he flashes */
    glow += vec3(1.0, 0.92, 0.78)*bowl*lamps*step(0.85, abs(q.x))*0.35;
  } else if (id > 10.5) {                /* ---- grille: polished vertical bars over a black radiator */
    float pw = px/0.046, k = 1.0 - smoothstep(0.25, 0.8, pw), x = fract(q.x/0.046) - 0.5, bar = smoothstep(0.25 + pw, 0.25 - pw, abs(x)); bar = mix(0.5, bar, k);
    float rail = 1.0 - smoothstep(0.010, 0.012 + px, abs(abs(q.y - 1.235) - 0.14)); bar = max(bar, rail);
    s.albedo = mix(vec3(0.008), vec3(0.58), bar); s.metalness = 0.9*bar; s.roughness = mix(0.7, 0.2, bar); s.normal = normalize(s.normal + vec3(x*2.6*bar*k*(1.0 - rail), 0.0, 0.0));
    ao *= 0.55 + 0.45*bar;
  } else {                               /* ---- marker lamps */
    float red = step(8.5, id); s.albedo = mix(vec3(0.35, 0.12, 0.01), vec3(0.25, 0.006, 0.006), red); s.roughness = 0.2;
    glow += mix(vec3(1.0, 0.36, 0.03), vec3(1.0, 0.018, 0.008), red)*(lamps*3.0 + red*step(q.y, 2.0)*brake*8.0);
  }
  /* road film: anything that has crossed Nebraska in June is a little brown below the doors */
  float film = low*(0.18 + 0.75*grime)*0.55*(1.0 - 0.7*step(3.5, id))*(1.0 - 0.45*uKind);
  s.albedo = mix(s.albedo, vec3(0.17, 0.135, 0.095), film); s.roughness = mix(s.roughness, 0.75, film); s.metalness *= 1.0 - film;
  float wet = stormWet(P.xz); s.roughness = mix(s.roughness, min(s.roughness, 0.14), wet*0.8); s.albedo *= 1.0 - 0.25*wet*film;
  s.ao = ao; s.emissive = glow;`;

/** Lamps as physically scaled glints: intensity I spread over the larger of the lens and the eye's blur spot keeps the
 *  right brightness at any range, so a car is a pinprick at 4 km and dazzling at 100 m. */
export const GLINT_VERT = /* glsl */`
attribute vec4 iPos, iDir, iCol; varying vec2 vQ; varying vec3 vC;  /* xyz, lens radius · facing x, beam sharpness, facing z, halo flag · rgb·I */
void main(){
  vec3 toCam = uCamPos - iPos.xyz; float d = length(toCam); toCam /= d; vec3 c = iPos.xyz + toCam*min(0.35, d*0.3);
  float az = acos(clamp(dot(normalize(toCam.xz + 1e-6), iDir.xz), -1.0, 1.0)), I = az > 1.5 ? 0.0 : mix(cos(az), exp(-az*az*3.0), iDir.y);
  float px = 2.0/(projectionMatrix[1][1]*uRes.y), tau = precipTau(uCamPos, iPos.xyz) + d*uHaze.y, sg = max(iPos.w*0.55/d, (uMirror > 0.5 ? 0.6 : 0.95)*px), k = exp(-tau);
  if (iDir.w > 0.5) { if (uMirror > 0.5) I = 0.0;   /* the door mirrors move the rear picture by its distances, which a glow has none of: it must not reach far past the body */
     sg = 0.012 + 0.05*(1.0 - k); k *= (1.0 - exp(-tau*1.6))*0.55; }      /* light scattered on the way by rain and haze */
  vC = min(iCol.rgb*I*k/(d*d*2.0*PI*sg*sg), vec3(900.0)); vQ = position.xy*3.0;
  vec3 rt = normalize(cross(vec3(0., 1., 0.), toCam)), up = cross(toCam, rt);
  gl_Position = projectionMatrix*(viewMatrix*vec4(c + (rt*vQ.x + up*vQ.y)*sg*d, 1.0));
  if (max(vC.r, max(vC.g, vC.b)) < 1e-4) gl_Position = vec4(2., 2., 2., 1.);
}`;
export const GLINT_FRAG = /* glsl */`
varying vec2 vQ; varying vec3 vC;
void main(){ float r = dot(vQ, vQ); if (r > 9.0) discard; gl_FragColor = vec4(vC*(exp(-0.5*r) - 0.0111), 0.0); }`;
