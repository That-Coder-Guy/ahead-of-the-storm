// Frame graph: sky → irradiance → shadow maps → rear view → exterior (HDR, MSAA) → cockpit (HDR, MSAA) → post.
import * as THREE from 'three';
import { U, BLACK, rememberArrays } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { Pass, makeRT } from './pass.js';
import { createDefaultSky } from './sky-default.js';
import { createPost } from './post.js';
import { MIRROR, EYE } from './dims.js';

/** Object layers. Everything defaults to MAIN. */
export const LAYER = { MAIN: 0, NO_MIRROR: 1, MIRROR_ONLY: 2, AROUND: 3, SHADOW0: 10 }; // AROUND: only in the pictures of the surroundings that the paint mirrors, outside

export function createPipeline(ctx) {
  const { renderer, scene, cockpit, camera } = ctx;
  camera.layers.enable(LAYER.NO_MIRROR); const far = 12; // of the cockpit's scene
  const domeRT = makeRT(1024, 512, { mips: true, wrapS: THREE.RepeatWrapping });
  const irrRT = makeRT(48, 32, { wrapS: THREE.RepeatWrapping });
  renderer.setRenderTarget(domeRT); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.setRenderTarget(irrRT); renderer.clear();
  U.tDome.value = domeRT.texture; U.tIrr.value = irrRT.texture;
  const irr = new Pass(SKY_LIB + /* glsl */`
    void main(){ vec3 n = uvToDir(vUv); vec3 t = normalize(cross(abs(n.y) < 0.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.), n)), b = cross(n, t); vec3 c = vec3(0.0);
      for (int i = 0; i < 96; i++) { float k = (float(i) + 0.5)/96.0, r = sqrt(k), a = float(i)*2.399963; vec3 d = t*r*cos(a) + b*r*sin(a) + n*sqrt(1.0 - k); c += textureLod(tDome, dirToUV(d), 5.0).rgb; }
      gl_FragColor = vec4(c/96.0, 1.0); }`, { ...U, tIrr: { value: null } }, { name: 'irradiance' });

  // ---------------------------------------------------------------- background quad
  const bg = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  bg.frustumCulled = false; bg.renderOrder = 1000; scene.add(bg); // last of the opaque things: only where nothing stands in front

  // ---------------------------------------------------------------- sky dissolve
  // When one storm is replaced by the next (storm.js), the fair-weather clouds change with it. The old sky, kept as a
  // picture and turned with the camera, fades out over the new one.
  const fade = { left: 0, seconds: 10, rt: null, storm: new THREE.Vector4(), pending: false };
  const old = { tOld: { value: null }, uOldView: { value: new THREE.Matrix4() }, uOldTan: { value: new THREE.Vector2() }, uKeep: { value: 0 } };
  const veil = new THREE.Mesh(bg.geometry, new THREE.ShaderMaterial({
    name: 'sky-dissolve', uniforms: old, blending: THREE.CustomBlending, /* not `transparent`: it belongs between the sky and the see-through things */ depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vec4 v = inverse(projectionMatrix)*vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix))*(v.xyz/v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform sampler2D tOld; uniform mat4 uOldView; uniform vec2 uOldTan; uniform float uKeep; varying vec3 vDir;
      void main(){ vec3 v = mat3(uOldView)*normalize(vDir); vec2 q = v.xy/max(-v.z, 1e-3)/uOldTan, e = 1.0 - smoothstep(0.9, 1.0, abs(q));
        gl_FragColor = vec4(textureLod(tOld, q*0.5 + 0.5, 0.0).rgb, v.z < 0.0 ? uKeep*e.x*e.y : 0.0); }`,
  }));
  veil.frustumCulled = false; veil.renderOrder = 1001; veil.visible = false; veil.layers.set(LAYER.NO_MIRROR); scene.add(veil);
  const alone = new THREE.Scene(), aloneBg = new THREE.Mesh(bg.geometry); aloneBg.frustumCulled = false; alone.add(aloneBg);
  ctx.bus.on('newstorm', () => { fade.pending = true; });
  function dissolve() {
    if (fade.pending) { // the sky still shows the last frame of the old storm: take its picture before it is redrawn
      fade.pending = false; fade.rt?.dispose(); fade.rt = makeRT(W, H); fade.left = fade.seconds; const now = U.uStorm.value.clone(); U.uStorm.value.copy(fade.storm); aloneBg.material = bg.material;
      renderer.setRenderTarget(fade.rt); renderer.render(alone, camera); U.uStorm.value.copy(now);
      const t = Math.tan(camera.fov * Math.PI / 360); old.tOld.value = fade.rt.texture; old.uOldView.value.copy(camera.matrixWorldInverse); old.uOldTan.value.set(t * camera.aspect, t);
    }
    fade.storm.copy(U.uStorm.value); veil.visible = fade.left > 0; if (!veil.visible) return;
    const k = fade.left / fade.seconds; old.uKeep.value = k * k * (3 - 2 * k); fade.left -= ctx.dt;
    if (fade.left <= 0) { fade.rt.dispose(); fade.rt = null; old.tOld.value = null; veil.visible = false; }
  }

  // ---------------------------------------------------------------- shadows
  const OUTSIDE = new THREE.Matrix4().set(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 1); // puts everything beyond the edge of a map, where the shader does not sample it
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const makeCascade = (i, res, half, depth, ahead) => {
    const rt = new THREE.WebGLRenderTarget(res, res, { depthBuffer: true, format: THREE.RedFormat, type: THREE.UnsignedByteType });
    rt.depthTexture = new THREE.DepthTexture(res, res, THREE.FloatType); rt.depthTexture.compareFunction = THREE.LessEqualCompare;
    rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.05, depth * 2); cam.layers.set(LAYER.SHADOW0 + i);
    U['tShadow' + i].value = rt.depthTexture; renderer.setRenderTarget(rt); renderer.clear(); // allocate now: an unallocated shadow sampler is a GL error
    const stage = new THREE.Scene(); stage.name = 'shadow ' + ['near', 'far', 'cabin'][i]; stage.matrixWorldAutoUpdate = false;
    return { i, rt, cam, half, depth, ahead, stage, list: [], dark: false, stale: true, M: U['uShadowM' + i].value };
  };
  const sr = ctx.quality.shadowRes;
  const cascades = [makeCascade(0, sr, 48, 400, 26), makeCascade(1, sr, 380, 2400, 230), makeCascade(2, Math.min(sr, 2048), 1.8, 8, 0.98)];
  const saved = [], shadows = {
    /** Register an object (and its children) as a shadow caster. Materials must come from createWorldMaterial or carry userData.depth. */
    add(obj, { near = true, far = true, cabin = false } = {}) {
      obj.traverse(m => {
        if (!m.isMesh) return;
        [near, far, cabin].forEach((on, i) => { if (on) { m.layers.enable(LAYER.SHADOW0 + i); cascades[i].list.push(m); } });
      });
    },
    remove(obj) { obj.traverse(m => cascades.forEach(c => { const k = c.list.indexOf(m); if (k >= 0) c.list.splice(k, 1); })); },
  };
  /** Compile the shadow twins of all casters ahead of time; returns promises. */
  shadows.compile = () => {
    const all = [...new Set(cascades.flatMap(c => c.list))], was = all.map(m => m.material); for (const m of all) m.material = m.material.userData.depth || m.material;
    const jobs = [renderer.compileAsync(scene, cascades[0].cam), renderer.compileAsync(cockpit, cascades[2].cam)]; all.forEach((m, k) => { m.material = was[k]; }); return jobs;
  };

  // Every use of a shadow map is multiplied by cloudShadow(), and under a storm that is exactly zero for kilometres around. Each new cloud
  // map is searched, on the GPU, over all the ground a cascade can reach: a pixel is drawn if any sun gets there, and an occlusion query tells a
  // few frames later (reading the pixel back would stop the page until the graphics process has caught up). A cascade that lies
  // in the dark is not drawn, and with all three in the dark the shaders do not look at them either (uShadowOn).
  const reach = new Pass(SKY_LIB + /* glsl */`uniform vec4 uReach; /* centre x, z, half width, half depth */
    void main(){ vec4 r = uReach; vec2 k = uKeyDir.xz; float h = length(k), y = max(uKeyDir.y, 0.05); vec2 az = h > 1e-4 ? k/h : vec2(1.0, 0.0);
      /* nothing stands more than 160 m above or below the truck. Down to the limit cloudShadow() puts on y, all points of a sunbeam share one place on the map */
      float texel = uCloudShadowRect.z/float(textureSize(tCloudShadow, 0).x), across = r.z + texel + 60.0, along = r.z + r.w + 160.0*h/y; if (uKeyDir.y > 0.05) along = min(along, r.z/y); along += texel + 60.0; float m = along > 71.0*texel ? 1.0 : 0.0;
      for (int j = 0; j < 24; j++) for (int i = 0; i < 160; i++) { vec2 g = vec2(float(i) - 79.5, float(j) - 11.5)*texel*0.9; if (m > 0.0 || abs(g.x) > along + texel || abs(g.y) > across + texel) continue;
        vec2 q = r.xy - k*(uCarPos.y/y) + az*g.x + vec2(-az.y, az.x)*g.y; m = max(m, textureLod(tCloudShadow, (q - uCloudShadowRect.xy)/uCloudShadowRect.z + 0.5, 0.0).r); }
      if (m <= 0.0) discard; gl_FragColor = vec4(1.0); }`, { ...U, uReach: { value: new THREE.Vector4() } }, { name: 'shadow-reach' });
  const reachRT = makeRT(1, 1, { type: THREE.UnsignedByteType, min: THREE.NearestFilter, mag: THREE.NearestFilter }), gl = renderer.getContext(), asked = cascades.map(() => gl.createQuery());
  let searched = null, jump = -1, waiting = false, outdated = false; ctx.bus.on('reset', () => { jump = -1; }); ctx.bus.on('newstorm', () => { jump = -1; });
  function search() {
    if (jump !== ctx.state.skyJump) { jump = ctx.state.skyJump; outdated = true; searched = null; for (const c of cascades) c.dark = false; } // assume the sun is out until the map says otherwise
    if (waiting && gl.getQueryParameter(asked[2], gl.QUERY_RESULT_AVAILABLE)) { waiting = false; if (!outdated) cascades.forEach((c, i) => { c.dark = !gl.getQueryParameter(asked[i], gl.QUERY_RESULT); }); }
    if (searched === U.tCloudShadow.value || waiting) return; searched = U.tCloudShadow.value; outdated = false;
    cascades.forEach((c, i) => { aim(c); reach.uniforms.uReach.value.set(tmp.x, tmp.z, c.half, c.depth); gl.beginQuery(gl.ANY_SAMPLES_PASSED, asked[i]); reach.render(renderer, reachRT); gl.endQuery(gl.ANY_SAMPLES_PASSED); }); waiting = true;
  }

  const tmp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(), o = new THREE.Vector3();
  /* the last one holds the cab, the hood and the mirrors: z −2.4 .. 0.4 */ const aim = c => { const p = U.uCarPos.value; tmp.copy(p).addScaledVector(U.uCarFwd.value, c.ahead); if (c.i === 2) tmp.y += 1.12; return tmp; };
  const shown = m => { for (; m; m = m.parent) if (!m.visible) return false; return true; };
  function renderShadows() {
    dir.copy(U.uKeyDir.value); let lit = U.uKeyColor.value.y > 1e-5;
    if (lit) search(); else jump = -1; lit &&= cascades.some(c => !c.dark); U.uShadowOn.value = lit ? 1 : 0;
    for (const c of cascades) {
      if (!lit || c.dark) { c.stale = true; if (c.i === 2) c.M.copy(OUTSIDE); continue; }
      if (c.i === 1 && ctx.frame % 2 && !ctx.test && !c.stale) continue;      // far cascade updates every other frame
      c.stale = false; aim(c); c.cam.up.copy(Math.abs(dir.y) > 0.99 ? side : up);
      c.cam.position.copy(tmp).addScaledVector(dir, c.depth); c.cam.lookAt(tmp); c.cam.updateMatrixWorld();
      if (c.i < 2) { // snap to texels so edges do not crawl
        const t = c.half * 2 / c.rt.width; o.set(0, 0, 0).applyMatrix4(c.cam.matrixWorldInverse);
        const dx = (o.x / t - Math.round(o.x / t)) * t, dy = (o.y / t - Math.round(o.y / t)) * t;
        c.cam.translateX(dx); c.cam.translateY(dy); c.cam.updateMatrixWorld();
      }
      c.M.copy(bias).multiply(c.cam.projectionMatrix).multiply(c.cam.matrixWorldInverse);
      const cast = c.stage.children; cast.length = saved.length = 0; // the casters alone, so that nothing walks the whole scene
      for (const m of c.list) if (shown(m)) { cast.push(m); saved.push(m.material); m.material = m.material.userData.depth || m.material; }
      renderer.setRenderTarget(c.rt); renderer.clear(); renderer.render(c.stage, c.cam);
      for (let k = 0; k < cast.length; k++) cast[k].material = saved[k];
    }
  }

  // ---------------------------------------------------------------- what the cab hides
  // Four pixels in ten of the view ahead end up behind the dash, the hood, a pillar or the roof. The cab's outline is drawn
  // small, shrunk by a few pixels so no edge is touched, and stamped into the outside picture at zero depth: nothing gets
  // shaded there. Drops on the glass that look at such a place see the sky dome instead, through the rain
  // and dust that fx/volume.js hangs in front of it. Those drops blur what they see, so a small picture of that will do.
  const hideScene = new THREE.Scene(), hideMat = new THREE.ShaderMaterial({ name: 'occluder', depthTest: false, depthWrite: false, vertexShader: 'void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  hideScene.name = 'occluder'; hideScene.matrixWorldAutoUpdate = false; let outline = null, hidden = null;
  const shrink = new Pass(/* glsl */`uniform sampler2D tSrc; uniform vec2 uTexel;
    void main(){ float m = textureLod(tSrc, vUv, 0.0).r; if (m > 0.0) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) m = min(m, textureLod(tSrc, vUv + vec2(float(i), float(j))*uTexel*1.5, 0.0).r); gl_FragColor = vec4(step(0.999, m)); }`,
    { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { name: 'occluder-shrink' });
  const fill = new Pass(SKY_LIB + /* glsl */`uniform sampler2D tMain; uniform vec4 uRectM; uniform vec2 uTilesM; uniform int uSlices; uniform vec3 uRight, uUp, uFwd;
    void main(){ vec2 q = vUv*2.0 - 1.0, p = (q - uRectM.xy)/(uRectM.zw - uRectM.xy), px = 0.5/vec2(textureSize(tMain, 0)); vec3 L, d = normalize(uFwd + q.x*uRight + q.y*uUp), c = domeRadiance(d, 4.0);
      if (uHeadlight > 0.001 && d.y < -0.01) { vec3 P = uCamPos + d*min((uCamPos.y - uCarPos.y)/-d.y, 120.0); for (int i = 0; i < 2; i++) { vec3 E = headlightAt(P, i, L); c += E*vec3(0.12, 0.115, 0.095)*(0.25 + max(L.y, 0.0))/PI; } }   /* the ground in our beams */
      if (p == clamp(p, 0.0, 1.0)) for (int i = uSlices - 1; i >= 0; i--) { vec2 cell = vec2(mod(float(i), uTilesM.x), floor(float(i)/uTilesM.x + 0.001)); vec4 v = textureLod(tMain, clamp((cell + p)/uTilesM, cell/uTilesM + px, (cell + 1.0)/uTilesM - px), 0.0); c = v.rgb + c*(1.0 - v.a); }
      gl_FragColor = vec4(c, 1.0); }`,
    { ...U, tMain: { value: BLACK }, uRectM: { value: new THREE.Vector4(-1, -1, 1, 1) }, uTilesM: { value: new THREE.Vector2(1, 1) }, uSlices: { value: 0 }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() } }, { name: 'occluder-fill' });
  const fillRT = makeRT(96, 54);
  function paintFill() {
    const F = fill.uniforms, v = pipe.weather?.(); F.uSlices.value = v ? v.count : 0; if (v) { F.tMain.value = v.texture; F.uRectM.value = v.rect; F.uTilesM.value = v.tiles; } // rain and dust, from fx/volume.js
    fill.render(renderer, fillRT);
  }
  const stamp = new Pass(/* glsl */`uniform sampler2D tHidden, tFill; void main(){ if (textureLod(tHidden, vUv, 0.0).r < 0.5) discard; gl_FragColor = vec4(textureLod(tFill, vUv, 0.0).rgb, 1.0); }`, { tHidden: U.tHidden, tFill: { value: fillRT.texture } }, { name: 'occluder-stamp' });
  // drawn as part of the scene: a pass of its own would resolve the multisampled target twice
  stamp.mesh.layers.set(LAYER.NO_MIRROR); stamp.mesh.renderOrder = -2000; scene.add(stamp.mesh);
  Object.assign(stamp.material, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }); stamp.material.vertexShader = stamp.material.vertexShader.replace('vec4(position.xy, 0.0, 1.0)', 'vec4(position.xy, -1.0, 1.0)');
  function hide() { // the camera's near and far planes must be the cockpit's
    const beams = U.uHeadlight.value > 0.001; // the grease on the windshield smears what our beams light up behind the hood: with the lamps on it hides nothing
    for (const m of hideScene.children) { m.visible = m.userData.of.visible && !(m.userData.hood && beams); m.matrixWorld.copy(m.userData.of.matrixWorld); }
    renderer.setRenderTarget(outline); renderer.clear(); renderer.render(hideScene, camera);
    shrink.uniforms.tSrc.value = outline.texture; shrink.uniforms.uTexel.value.set(1 / outline.width, 1 / outline.height); shrink.render(renderer, hidden);
    const t = Math.tan(camera.fov * Math.PI / 360), e = camera.matrixWorld.elements, S = fill.uniforms; S.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(t * camera.aspect); S.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(t); S.uFwd.value.set(-e[8], -e[9], -e[10]);
  }

  // ---------------------------------------------------------------- targets
  let ext, main, W = 1, H = 1;
  const rw = ctx.quality.mirror ? 1024 : 512, rearRaw = makeRT(rw, rw / 4, { depth: true, stencil: true, samples: 2 }), rear = makeRT(rw, rw / 4, { mips: true });
  rearRaw.depthTexture = new THREE.DepthTexture(rw, rw / 4, THREE.UnsignedInt248Type); rearRaw.depthTexture.format = THREE.DepthStencilFormat; rearRaw.resolveDepthBuffer = true;
  U.tRear.value = rear.texture;
  // alpha carries 1/distance, so that the door mirrors, which look from elsewhere, can move the picture to where it belongs. Things are a little wider there, so that their
  // soft edges go with them. What is far off counts as endlessly far: it would hardly move, and a thin pole, which the depth buffer misses in places, would come apart
  const flip = new Pass(/* glsl */`uniform sampler2D tSrc, tDepth; void main(){ vec2 uv = vec2(1.0 - vUv.x, vUv.y), p = 1.0/vec2(textureSize(tDepth, 0)); float d = 1.0;
    for (float i = -2.0; i < 3.0; i++) d = min(d, min(textureLod(tDepth, uv + vec2(p.x*i, 0.0), 0.0).r, textureLod(tDepth, uv + vec2(0.0, p.y*i), 0.0).r));
    float w = 1.666667 - d*1.666633; gl_FragColor = vec4(textureLod(tSrc, uv, 0.0).rgb, w*smoothstep(0.004, 0.012, w)); }`, { tSrc: { value: rearRaw.texture }, tDepth: { value: rearRaw.depthTexture } }, { name: 'mirror-flip' });
  const rearCam = new THREE.PerspectiveCamera(26, 4, 0.6, 30000); rearCam.layers.enable(LAYER.MIRROR_ONLY);
  const post = createPost(ctx), mirrors = [], frustum = new THREE.Frustum(), view = new THREE.Matrix4(); let looked = false;
  // the outside picture behind the cab: after everything solid in the cockpit, before the glass, and only where nothing solid stands
  const copy = new THREE.Mesh(bg.geometry, new THREE.ShaderMaterial({ name: 'copy', uniforms: U, depthWrite: false, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 1.0, 1.0); }', fragmentShader: 'uniform sampler2D tExterior; void main(){ gl_FragColor = vec4(texelFetch(tExterior, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }' }));
  copy.frustumCulled = false; copy.renderOrder = 1000; cockpit.add(copy);

  // The rear view is taken from where the driver's eye would be behind the interior mirror, so that the bed and the road shift against each other as they do in glass
  const behind = new THREE.Vector3(...MIRROR.center).addScaledVector(new THREE.Vector3(...MIRROR.look), -Math.hypot(...MIRROR.center.map((x, i) => x - EYE[i])));

  let out = false, guests = [];
  const pipe = {
    domeRT, irrRT, bg, shadows, scale: 1, sky: null, post, rearCam,
    dark: () => cascades.map(c => c.dark), get width() { return W; }, get height() { return H; },
    /** Solid things in the cockpit that hide the outside. Each brings a lighter geometry for this in userData.outline (cockpit-view.js). */
    occlude(meshes, hood = false) { for (const of of meshes) { const m = new THREE.Mesh(of.userData.outline, hideMat); if (of.material.side !== THREE.FrontSide) throw new Error('occluders are one-sided'); m.frustumCulled = false; m.userData.of = of; m.userData.hood = hood; hideScene.add(m); } },
    /** Seen from outside, the truck is one thing among others: grass and other cars stand in front of it, rain and dust drift past it. Then all that is in the cockpit's
        scene moves to the outside one, where one depth buffer sorts it out, and there is no second picture to draw. */
    get outside() { return out; }, set outside(on) {
      if (on === out) return; out = on; if (on) { guests = cockpit.children.filter(o => o !== copy); scene.add(...guests); renderer.setRenderTarget(hidden); renderer.clear(); } else cockpit.add(...guests);
      stamp.mesh.visible = !on;
    },
    /** Draws the meshes under `root`, which nobody has seen yet, once each, a few milliseconds at a time: their programs, shadow twins and buffers are ready after that */
    async rehearse(root) {
      const all = [], jobs = [], stage = new THREE.Scene(), c = cascades[2]; let t = performance.now(); const pause = async () => { if (performance.now() - t > 3) { await new Promise(r => setTimeout(r, 6)); t = performance.now(); } };
      const both = (m, f) => { const own = m.material, twin = own.userData.depth; f(m, camera, main); if (twin) { m.material = twin; f(m, c.cam, c.rt); m.material = own; } }; // as it is seen, and as the sun's map sees it
      stage.matrixWorldAutoUpdate = false; root.updateMatrixWorld(true); root.traverse(o => { if (o.isMesh) all.push(o); });
      for (const m of all) { both(m, (m, cam) => jobs.push(renderer.compileAsync(m, cam))); await pause(); } await Promise.all(jobs);
      for (const m of all) { stage.children[0] = m; both(m, (m, cam, target) => { renderer.setRenderTarget(target); renderer.render(stage, cam); }); await pause(); } stage.children.length = 0;
    },
    /** Is any mirror glass on screen? With none, the rear view need not be drawn; it is redrawn at once when one comes back. */
    mirrorInView() {
      if (!mirrors.length) ctx.truck.traverse(o => { if (/^mirror\d/.test(o.name)) mirrors.push(o); }); if (!mirrors.length) return true;
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); frustum.planes[4].constant += 2; frustum.planes[5].constant += 2; // the camera's near plane is that of the outside view: mirrors are closer
      return mirrors.some(m => m.visible && frustum.intersectsObject(m));
    },
    /** Puts the rear camera where it belongs this frame: level across the road. The mirrors look its picture up by direction */
    poseRear() { rearCam.position.copy(behind).applyMatrix4(ctx.truck.matrixWorld); rearCam.rotation.set(-0.02 - ctx.car.pitch, ctx.car.yaw + Math.PI, 0, 'YXZ'); rearCam.updateMatrixWorld(); return rearCam; },
    setSky(s) { pipe.sky = s; bg.material = s.background; },
    resize() {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      const w = Math.max(2, Math.round(s.x * pipe.scale)), h = Math.max(2, Math.round(s.y * pipe.scale));
      if (w === W && h === H && ext) return;
      W = w; H = h; ext?.dispose(); main?.dispose();
      ext = makeRT(W, H, { depth: true, stencil: true, samples: ctx.quality.msaa, mips: true }); main = makeRT(W, H, { depth: true, samples: ctx.quality.msaa });
      U.tExterior.value = ext.texture; outline?.dispose(); hidden?.dispose(); const small = { type: THREE.UnsignedByteType, format: THREE.RedFormat }; outline = makeRT(W >> 1, H >> 1, small); hidden = makeRT(W >> 1, H >> 1, { ...small, min: THREE.NearestFilter, mag: THREE.NearestFilter }); U.tHidden.value = hidden.texture; if (out) { renderer.setRenderTarget(hidden); renderer.clear(); } post.resize(W, H, s.x, s.y);
      ctx.bus.emit('resize', { width: W, height: H });
    },
    render() {
      const cp = U.uCamPos.value; rememberArrays(renderer.info.programs);
      scene.matrixWorldAutoUpdate = cockpit.matrixWorldAutoUpdate = false; scene.updateMatrixWorld(); cockpit.updateMatrixWorld();
      cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      camera.near = 0.03; camera.far = far; camera.updateProjectionMatrix(); if (!out) hide(); camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix();
      ctx.atmosphere.update(); dissolve();
      pipe.sky.render();
      irr.render(renderer, irrRT);
      if (!out) paintFill();
      renderShadows();
      const looking = pipe.mirrorInView(); if (looking && (ctx.frame % (ctx.quality.mirror ? 2 : 3) === 0 || ctx.test || !looked)) {
        pipe.poseRear(); cp.copy(rearCam.position); U.uMirror.value = 1; U.uRes.value.set(rear.width, rear.height);
        renderer.setRenderTarget(rearRaw); renderer.clear(); ctx.truck.visible = false; renderer.render(scene, rearCam); ctx.truck.visible = true; flip.render(renderer, rear); // mirror image
        cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      } looked = looking;
      if (out) for (const f of cockpit.userData.before || []) f(renderer, camera); // what the cab's own picture would have waited for
      // the sky and the copy fill whatever is left open, so colours need no clearing. With samples it costs nothing and keeps the target compressed
      const wipe = ctx.quality.msaa > 0;
      renderer.setRenderTarget(ext); renderer.clear(wipe, true, true);
      renderer.render(scene, camera); if (out) { post.render(ext.texture, ctx.dt); return; }
      renderer.setRenderTarget(main); renderer.clear(wipe, true, false);
      camera.near = 0.03; camera.far = far; camera.updateProjectionMatrix();
      renderer.render(cockpit, camera);
      camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix();
      post.render(main.texture, ctx.dt);
    },
  };
  /** The first draw with each program is slow in the driver. Do those a few at a time, letting the page breathe (and the
      loading bar move) in between. `pause` is awaited between the steps. */
  pipe.warm = async (pause, onStep) => {
    const cp = U.uCamPos.value; cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H); scene.updateMatrixWorld(); cockpit.updateMatrixWorld();
    const textures = new Set(); for (const root of [scene, cockpit]) root.traverse(o => { for (const m of [o.material].flat()) for (const u of Object.values(m?.uniforms || {})) for (const t of [u.value].flat()) if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && t.version > 0) textures.add(t); });
    const steps = [...[...textures].map(t => () => renderer.initTexture(t)), () => ctx.atmosphere.update(), () => pipe.sky.render(), () => { irr.render(renderer, irrRT); renderShadows(); }];
    for (const [root, target] of [[scene, ext], [cockpit, main]]) { // one draw per material, in small groups
      const first = new Map(); root.traverse(o => { if (o.material && !Array.isArray(o.material) && !first.has(o.material)) first.set(o.material, o); });
      const all = []; root.traverse(o => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) all.push(o); }); const list = [...first.values()];
      for (let i = 0; i < list.length; i += 6) steps.push(() => {
        const group = new Set(list.slice(i, i + 6)), masks = all.map(o => o.layers.mask); all.forEach(o => { if (!group.has(o)) o.layers.mask = 0; });
        renderer.setRenderTarget(target); if (root === cockpit) { camera.near = 0.03; camera.far = far; } camera.updateProjectionMatrix(); try { renderer.render(root, camera); } finally { all.forEach((o, k) => { o.layers.mask = masks[k]; }); camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix(); }
      });
    }
    steps.push(() => post.render(main.texture, 1 / 60));
    for (let i = 0; i < steps.length; i++) { steps[i](); onStep?.((i + 1) / steps.length); await pause(); }
  };
  ctx.shadows = shadows;
  pipe.setSky(createDefaultSky(ctx, domeRT));
  return pipe;
}
