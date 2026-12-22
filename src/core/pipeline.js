// Frame graph: sky → irradiance → shadow maps → rear view → exterior (HDR, MSAA) → cockpit (HDR, MSAA) → post.
import * as THREE from 'three';
import { U, BLACK } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { Pass, makeRT } from './pass.js';
import { createDefaultSky } from './sky-default.js';
import { createPost } from './post.js';
import { EYE } from './dims.js';

/** Object layers. Everything defaults to MAIN. */
export const LAYER = { MAIN: 0, NO_MIRROR: 1, MIRROR_ONLY: 2, SHADOW0: 10 };

export function createPipeline(ctx) {
  const { renderer, scene, cockpit, camera } = ctx;
  camera.layers.enable(LAYER.NO_MIRROR);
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
  const cascades = [makeCascade(0, sr, 48, 400, 26), makeCascade(1, sr, 380, 2400, 230), makeCascade(2, Math.min(sr, 2048), 2.1, 8, 0)];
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
  // map is searched, on the GPU, over all the ground a cascade can reach; the answer comes back a few frames later. A cascade that lies
  // in the dark is not drawn, and with all three in the dark the shaders do not look at them either (uShadowOn).
  const reach = new Pass(SKY_LIB + /* glsl */`uniform vec4 uReach[3]; /* centre x, z, half width, half depth */
    void main(){ vec4 r = gl_FragCoord.x < 1.0 ? uReach[0] : gl_FragCoord.x < 2.0 ? uReach[1] : uReach[2]; vec2 k = uKeyDir.xz; float h = length(k), y = max(uKeyDir.y, 0.05); vec2 az = h > 1e-4 ? k/h : vec2(1.0, 0.0);
      /* nothing stands more than 160 m above or below the truck. Down to the limit cloudShadow() puts on y, all points of a sunbeam share one place on the map */
      float texel = uCloudShadowRect.z/float(textureSize(tCloudShadow, 0).x), across = r.z + texel + 60.0, along = r.z + r.w + 160.0*h/y; if (uKeyDir.y > 0.05) along = min(along, r.z/y); along += texel + 60.0; float m = along > 71.0*texel ? 1.0 : 0.0;
      for (int j = 0; j < 24; j++) for (int i = 0; i < 160; i++) { vec2 g = vec2(float(i) - 79.5, float(j) - 11.5)*texel*0.9; if (m > 0.0 || abs(g.x) > along + texel || abs(g.y) > across + texel) continue;
        vec2 q = r.xy - k*(uCarPos.y/y) + az*g.x + vec2(-az.y, az.x)*g.y; m = max(m, textureLod(tCloudShadow, (q - uCloudShadowRect.xy)/uCloudShadowRect.z + 0.5, 0.0).r); }
      gl_FragColor = vec4(m > 0.0 ? 1.0 : 0.0); }`, { ...U, uReach: { value: cascades.map(() => new THREE.Vector4()) } }, { name: 'shadow-reach' });
  const reachRT = makeRT(3, 1, { type: THREE.UnsignedByteType, min: THREE.NearestFilter, mag: THREE.NearestFilter }), answer = new Uint8Array(12), gl = renderer.getContext(), box = gl.createBuffer();
  let searched = null, jump = -1, fence = null, outdated = false; ctx.bus.on('reset', () => { jump = -1; }); ctx.bus.on('newstorm', () => { jump = -1; });
  function search() {
    if (jump !== ctx.state.skyJump) { jump = ctx.state.skyJump; outdated = true; searched = null; for (const c of cascades) c.dark = false; } // assume the sun is out until the map says otherwise
    if (fence && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(fence); fence = null; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, answer); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); if (!outdated) cascades.forEach((c, i) => { c.dark = answer[i * 4] === 0; }); }
    if (searched === U.tCloudShadow.value || fence) return; searched = U.tCloudShadow.value; outdated = false;
    cascades.forEach((c, i) => { aim(c); reach.uniforms.uReach.value[i].set(tmp.x, tmp.z, c.half, c.depth); }); reach.render(renderer, reachRT); // leaves its framebuffer bound
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, box); gl.bufferData(gl.PIXEL_PACK_BUFFER, 12, gl.STREAM_READ); gl.readPixels(0, 0, 3, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  const tmp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(), o = new THREE.Vector3();
  const aim = c => { const p = U.uCarPos.value; return c.i === 2 ? tmp.set(p.x, p.y + 1.15, p.z).addScaledVector(U.uCarFwd.value, 0.55) : tmp.copy(p).addScaledVector(U.uCarFwd.value, c.ahead); };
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
    void main(){ vec2 q = vUv*2.0 - 1.0, p = (q - uRectM.xy)/(uRectM.zw - uRectM.xy), px = 0.5/vec2(textureSize(tMain, 0)); vec3 c = domeRadiance(normalize(uFwd + q.x*uRight + q.y*uUp), 4.0);
      if (p == clamp(p, 0.0, 1.0)) for (int i = uSlices - 1; i >= 0; i--) { vec2 cell = vec2(mod(float(i), uTilesM.x), floor(float(i)/uTilesM.x + 0.001)); vec4 v = textureLod(tMain, clamp((cell + p)/uTilesM, cell/uTilesM + px, (cell + 1.0)/uTilesM - px), 0.0); c = v.rgb + c*(1.0 - v.a); }
      gl_FragColor = vec4(c, 1.0); }`,
    { ...U, tMain: { value: BLACK }, uRectM: { value: new THREE.Vector4(-1, -1, 1, 1) }, uTilesM: { value: new THREE.Vector2(1, 1) }, uSlices: { value: 0 }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() } }, { name: 'occluder-fill' });
  const fillRT = makeRT(96, 54); let weather = null;
  function paintFill() {
    if (!weather) { weather = { visible: false }; scene.traverse(o => { if (o.material?.name === 'fx:volume') weather = o; }); }
    const F = fill.uniforms, v = weather.visible && weather.material.uniforms; F.uSlices.value = v ? v.uCounts.value.x : 0; if (v) { F.tMain.value = v.tMain.value; F.uRectM.value = v.uRectM.value; F.uTilesM.value = v.uTilesM.value; }
    fill.render(renderer, fillRT);
  }
  const stamp = new Pass(/* glsl */`uniform sampler2D tHidden, tFill; void main(){ if (textureLod(tHidden, vUv, 0.0).r < 0.5) discard; gl_FragColor = vec4(textureLod(tFill, vUv, 0.0).rgb, 1.0); }`, { tHidden: U.tHidden, tFill: { value: fillRT.texture } }, { name: 'occluder-stamp' });
  // drawn as part of the scene: a pass of its own would resolve the multisampled target twice
  stamp.mesh.layers.set(LAYER.NO_MIRROR); stamp.mesh.renderOrder = -2000; scene.add(stamp.mesh);
  Object.assign(stamp.material, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }); stamp.material.vertexShader = stamp.material.vertexShader.replace('vec4(position.xy, 0.0, 1.0)', 'vec4(position.xy, -1.0, 1.0)');
  /** The same surface for drawing outlines: corners shared, without crumbs of less than 3 mm² and without the faces that no position of the driver's head can see. */
  function outlineOf(g) {
    const P = g.attributes.position, n = P.count, src = g.index.array, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = P.getX(i); p[i * 3 + 1] = P.getY(i); p[i * 3 + 2] = P.getZ(i); }
    const bits = new Uint32Array(p.buffer), size = 2 ** Math.ceil(Math.log2(n * 2)), slots = new Int32Array(size).fill(-1), at = new Uint32Array(n), pos = new Float32Array(p.length), idx = new Uint32Array(src.length); let v = 0, k = 0;
    for (let i = 0; i < n; i++) { const a = bits[i * 3], b = bits[i * 3 + 1], c = bits[i * 3 + 2]; let h = Math.imul(a ^ Math.imul(b ^ Math.imul(c, 0x9e3779b1), 0x85ebca6b), 0xc2b2ae35); h = (h ^ h >>> 15) & size - 1;
      while (slots[h] >= 0) { const s = slots[h] * 3; if (p[s] === p[i * 3] && p[s + 1] === p[i * 3 + 1] && p[s + 2] === p[i * 3 + 2]) break; h = h + 1 & size - 1; }
      if (slots[h] < 0) { slots[h] = i; at[i] = v; pos.set(p.subarray(i * 3, i * 3 + 3), v++ * 3); } else at[i] = at[slots[h]]; }
    for (let i = 0; i < src.length; i += 3) { const a = src[i] * 3, b = src[i + 1] * 3, c = src[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2], x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
      if (Math.hypot(x, y, z) > 6e-6 && (EYE[0] - p[a]) * x + (EYE[1] - p[a + 1]) * y + (EYE[2] - p[a + 2]) * z + 0.3 * (Math.abs(x) + Math.abs(y) + Math.abs(z)) > 0) { idx[k++] = at[src[i]]; idx[k++] = at[src[i + 1]]; idx[k++] = at[src[i + 2]]; } }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos.slice(0, v * 3), 3)).setIndex(new THREE.BufferAttribute(idx.slice(0, k), 1));
  }
  function hide() { // the camera's near and far planes must be the cockpit's
    for (const m of hideScene.children) m.matrixWorld.copy(m.userData.of.matrixWorld);
    renderer.setRenderTarget(outline); renderer.clear(); renderer.render(hideScene, camera);
    shrink.uniforms.tSrc.value = outline.texture; shrink.uniforms.uTexel.value.set(1 / outline.width, 1 / outline.height); shrink.render(renderer, hidden);
    const t = Math.tan(camera.fov * Math.PI / 360), e = camera.matrixWorld.elements, S = fill.uniforms; S.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(t * camera.aspect); S.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(t); S.uFwd.value.set(-e[8], -e[9], -e[10]);
  }

  // ---------------------------------------------------------------- targets
  let ext, main, W = 1, H = 1;
  const rw = ctx.quality.mirror ? 1024 : 512, rearRaw = makeRT(rw, rw / 4, { depth: true, samples: 2 }), rear = makeRT(rw, rw / 4, { mips: true });
  U.tRear.value = rear.texture;
  const flip = new Pass('uniform sampler2D tSrc; void main(){ gl_FragColor = vec4(textureLod(tSrc, vec2(1.0 - vUv.x, vUv.y), 0.0).rgb, 1.0); }', { tSrc: { value: rearRaw.texture } }, { name: 'mirror-flip' });
  const rearCam = new THREE.PerspectiveCamera(26, 4, 0.6, 30000); rearCam.layers.enable(LAYER.MIRROR_ONLY);
  const post = createPost(ctx), mirrors = [], frustum = new THREE.Frustum(), view = new THREE.Matrix4(); let looked = false;
  // the outside picture behind the cab: after everything solid in the cockpit, before the glass, and only where nothing solid stands
  const copy = new THREE.Mesh(bg.geometry, new THREE.ShaderMaterial({ name: 'copy', uniforms: U, depthWrite: false, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 1.0, 1.0); }', fragmentShader: 'uniform sampler2D tExterior; void main(){ gl_FragColor = vec4(texelFetch(tExterior, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }' }));
  copy.frustumCulled = false; copy.renderOrder = 1000; cockpit.add(copy);

  const pipe = {
    domeRT, irrRT, bg, shadows, scale: 1, sky: null, post, rearCam,
    dark: () => cascades.map(c => c.dark), get width() { return W; }, get height() { return H; },
    /** Solid things in the cockpit, in truck space, that hide the outside. */
    occlude(meshes) { for (const of of meshes) { const m = new THREE.Mesh(outlineOf(of.geometry), hideMat); if (of.material.side !== THREE.FrontSide) throw new Error('occluders are one-sided'); m.frustumCulled = false; m.userData.of = of; hideScene.add(m); } },
    /** Is any mirror glass on screen? With none, the rear view need not be drawn; it is redrawn at once when one comes back. */
    mirrorInView() {
      if (!mirrors.length) cockpit.traverse(o => { if (/^mirror\d/.test(o.name)) mirrors.push(o); }); if (!mirrors.length) return true;
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); frustum.planes[4].constant += 2; frustum.planes[5].constant += 2; // the camera's near plane is that of the outside view: mirrors are closer
      return mirrors.some(m => frustum.intersectsObject(m));
    },
    setSky(s) { pipe.sky = s; bg.material = s.background; },
    resize() {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      const w = Math.max(2, Math.round(s.x * pipe.scale)), h = Math.max(2, Math.round(s.y * pipe.scale));
      if (w === W && h === H && ext) return;
      W = w; H = h; ext?.dispose(); main?.dispose();
      ext = makeRT(W, H, { depth: true, samples: ctx.quality.msaa, mips: true }); main = makeRT(W, H, { depth: true, samples: ctx.quality.msaa });
      U.tExterior.value = ext.texture; outline?.dispose(); hidden?.dispose(); const small = { type: THREE.UnsignedByteType, format: THREE.RedFormat }; outline = makeRT(W >> 1, H >> 1, small); hidden = makeRT(W >> 1, H >> 1, { ...small, min: THREE.NearestFilter, mag: THREE.NearestFilter }); U.tHidden.value = hidden.texture; post.resize(W, H, s.x, s.y);
      ctx.bus.emit('resize', { width: W, height: H });
    },
    render() {
      const cp = U.uCamPos.value;
      scene.matrixWorldAutoUpdate = cockpit.matrixWorldAutoUpdate = false; scene.updateMatrixWorld(); cockpit.updateMatrixWorld();
      cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      camera.near = 0.03; camera.far = 12; camera.updateProjectionMatrix(); hide(); camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix();
      ctx.atmosphere.update(); dissolve();
      pipe.sky.render();
      irr.render(renderer, irrRT);
      paintFill();
      renderShadows();
      const looking = pipe.mirrorInView(); if (looking && (ctx.frame % (ctx.quality.mirror ? 2 : 3) === 0 || ctx.test || !looked)) {
        const c = ctx.car;
        rearCam.position.set(c.x - ctx.origin.x, c.y + 1.62, c.z - ctx.origin.z).addScaledVector(U.uCarFwd.value, -0.4);
        rearCam.rotation.set(-0.02 - c.pitch, c.yaw + Math.PI, 0, 'YXZ'); rearCam.updateMatrixWorld();
        cp.copy(rearCam.position); U.uMirror.value = 1; U.uRes.value.set(rear.width, rear.height);
        renderer.setRenderTarget(rearRaw); renderer.clear(); renderer.render(scene, rearCam); flip.render(renderer, rear); // mirror image
        cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      } looked = looking;
      // the sky and the copy fill whatever is left open, so colours need no clearing. With samples it costs nothing and keeps the target compressed
      const wipe = ctx.quality.msaa > 0;
      renderer.setRenderTarget(ext); renderer.clear(wipe, true, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(main); renderer.clear(wipe, true, false);
      camera.near = 0.03; camera.far = 12; camera.updateProjectionMatrix();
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
        renderer.setRenderTarget(target); if (root === cockpit) { camera.near = 0.03; camera.far = 12; } camera.updateProjectionMatrix(); try { renderer.render(root, camera); } finally { all.forEach((o, k) => { o.layers.mask = masks[k]; }); camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix(); }
      });
    }
    steps.push(() => post.render(main.texture, 1 / 60));
    for (let i = 0; i < steps.length; i++) { steps[i](); onStep?.((i + 1) / steps.length); await pause(); }
  };
  ctx.shadows = shadows;
  pipe.setSky(createDefaultSky(ctx, domeRT));
  return pipe;
}
