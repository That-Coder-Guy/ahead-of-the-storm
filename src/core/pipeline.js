// Frame graph: sky → irradiance → shadow maps → rear view → exterior (HDR, MSAA) → cockpit (HDR, MSAA) → post.
import * as THREE from 'three';
import { U } from './uniforms.js';
import { SKY_LIB } from './glsl.js';
import { Pass, makeRT } from './pass.js';
import { createDefaultSky } from './sky-default.js';
import { createPost } from './post.js';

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
  bg.frustumCulled = false; bg.renderOrder = -1000; scene.add(bg);

  // ---------------------------------------------------------------- sky dissolve
  // When one storm is replaced by the next (storm.js), the fair-weather clouds change with it. The old sky, kept as a
  // picture and turned with the camera, fades out over the new one.
  const fade = { left: 0, seconds: 10, rt: null, storm: new THREE.Vector4(), pending: false };
  const old = { tOld: { value: null }, uOldView: { value: new THREE.Matrix4() }, uOldTan: { value: new THREE.Vector2() }, uKeep: { value: 0 } };
  const veil = new THREE.Mesh(bg.geometry, new THREE.ShaderMaterial({
    name: 'sky-dissolve', uniforms: old, blending: THREE.CustomBlending, /* not `transparent`: it must be drawn before the ground */ depthTest: false, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vec4 v = inverse(projectionMatrix)*vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix))*(v.xyz/v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform sampler2D tOld; uniform mat4 uOldView; uniform vec2 uOldTan; uniform float uKeep; varying vec3 vDir;
      void main(){ vec3 v = mat3(uOldView)*normalize(vDir); vec2 q = v.xy/max(-v.z, 1e-3)/uOldTan, e = 1.0 - smoothstep(0.9, 1.0, abs(q));
        gl_FragColor = vec4(textureLod(tOld, q*0.5 + 0.5, 0.0).rgb, v.z < 0.0 ? uKeep*e.x*e.y : 0.0); }`,
  }));
  veil.frustumCulled = false; veil.renderOrder = -999; veil.visible = false; veil.layers.set(LAYER.NO_MIRROR); scene.add(veil);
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
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const makeCascade = (i, res, half, depth, ahead) => {
    const rt = new THREE.WebGLRenderTarget(res, res, { depthBuffer: true, format: THREE.RedFormat, type: THREE.UnsignedByteType });
    rt.depthTexture = new THREE.DepthTexture(res, res, THREE.FloatType); rt.depthTexture.compareFunction = THREE.LessEqualCompare;
    rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.05, depth * 2); cam.layers.set(LAYER.SHADOW0 + i);
    U['tShadow' + i].value = rt.depthTexture; renderer.setRenderTarget(rt); renderer.clear(); // allocate now: an unallocated shadow sampler is a GL error
    return { i, rt, cam, half, depth, ahead, list: [], M: U['uShadowM' + i].value };
  };
  const sr = ctx.quality.shadowRes;
  const cascades = [makeCascade(0, sr, 48, 400, 26), makeCascade(1, sr, 380, 2400, 230), makeCascade(2, Math.min(sr, 2048), 2.1, 8, 0)];
  const shadows = {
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
    const all = [...new Set(cascades.flatMap(c => c.list))], saved = all.map(m => m.material); for (const m of all) m.material = m.material.userData.depth || m.material;
    const jobs = [renderer.compileAsync(scene, cascades[0].cam), renderer.compileAsync(cockpit, cascades[2].cam)]; all.forEach((m, k) => { m.material = saved[k]; }); return jobs;
  };
  const tmp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  function renderShadows() {
    dir.copy(U.uKeyDir.value); const lit = U.uKeyColor.value.y > 1e-5;
    U.uShadowOn.value = lit ? 1 : 0; if (!lit) return;
    for (const c of cascades) {
      if (c.i === 1 && ctx.frame % 2 && !ctx.test) continue;      // far cascade updates every other frame
      tmp.copy(U.uCarPos.value).addScaledVector(U.uCarFwd.value, c.ahead); if (c.i === 2) tmp.set(U.uCarPos.value.x, U.uCarPos.value.y + 1.15, U.uCarPos.value.z).addScaledVector(U.uCarFwd.value, 0.55);
      c.cam.up.copy(Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : up);
      c.cam.position.copy(tmp).addScaledVector(dir, c.depth); c.cam.lookAt(tmp); c.cam.updateMatrixWorld();
      if (c.i < 2) { // snap to texels so edges do not crawl
        const t = c.half * 2 / c.rt.width, p = tmp.clone().applyMatrix4(c.cam.matrixWorldInverse.copy(c.cam.matrixWorld).invert());
        const o = new THREE.Vector3(0, 0, 0).applyMatrix4(c.cam.matrixWorldInverse);
        const dx = (o.x / t - Math.round(o.x / t)) * t, dy = (o.y / t - Math.round(o.y / t)) * t; void p;
        c.cam.translateX(dx); c.cam.translateY(dy); c.cam.updateMatrixWorld();
      }
      c.M.copy(bias).multiply(c.cam.projectionMatrix).multiply(c.cam.matrixWorldInverse);
      const saved = c.list.map(m => m.material);
      for (const m of c.list) m.material = m.material.userData.depth || m.material;
      renderer.setRenderTarget(c.rt); renderer.clear();
      renderer.render(c.i === 2 ? cockpit : scene, c.cam);
      c.list.forEach((m, k) => { m.material = saved[k]; });
    }
  }

  // ---------------------------------------------------------------- targets
  let ext, main, W = 1, H = 1;
  const rw = ctx.quality.mirror ? 1024 : 512, rearRaw = makeRT(rw, rw / 4, { depth: true, samples: 2 }), rear = makeRT(rw, rw / 4, { mips: true });
  U.tRear.value = rear.texture;
  const flip = new Pass('uniform sampler2D tSrc; void main(){ gl_FragColor = vec4(textureLod(tSrc, vec2(1.0 - vUv.x, vUv.y), 0.0).rgb, 1.0); }', { tSrc: { value: rearRaw.texture } }, { name: 'mirror-flip' });
  const rearCam = new THREE.PerspectiveCamera(26, 4, 0.6, 30000); rearCam.layers.enable(LAYER.MIRROR_ONLY);
  const post = createPost(ctx);
  const copy = new Pass('uniform sampler2D tSrc; void main(){ gl_FragColor = vec4(textureLod(tSrc, vUv, 0.0).rgb, 1.0); }', { tSrc: { value: null } }, { name: 'copy' });

  const pipe = {
    domeRT, irrRT, bg, shadows, scale: 1, sky: null, post, rearCam,
    get width() { return W; }, get height() { return H; },
    setSky(s) { pipe.sky = s; bg.material = s.background; },
    resize() {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      const w = Math.max(2, Math.round(s.x * pipe.scale)), h = Math.max(2, Math.round(s.y * pipe.scale));
      if (w === W && h === H && ext) return;
      W = w; H = h; ext?.dispose(); main?.dispose();
      ext = makeRT(W, H, { depth: true, samples: ctx.quality.msaa, mips: true }); main = makeRT(W, H, { depth: true, samples: ctx.quality.msaa });
      U.tExterior.value = ext.texture; post.resize(W, H, s.x, s.y);
      ctx.bus.emit('resize', { width: W, height: H });
    },
    render() {
      const cp = U.uCamPos.value;
      scene.matrixWorldAutoUpdate = cockpit.matrixWorldAutoUpdate = false; scene.updateMatrixWorld(); cockpit.updateMatrixWorld();
      cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      ctx.atmosphere.update(); dissolve();
      pipe.sky.render();
      irr.render(renderer, irrRT);
      renderShadows();
      if (ctx.frame % (ctx.quality.mirror ? 2 : 3) === 0 || ctx.test) {
        const c = ctx.car;
        rearCam.position.set(c.x - ctx.origin.x, c.y + 1.62, c.z - ctx.origin.z).addScaledVector(U.uCarFwd.value, -0.4);
        rearCam.rotation.set(-0.02 - c.pitch, c.yaw + Math.PI, 0, 'YXZ'); rearCam.updateMatrixWorld();
        cp.copy(rearCam.position); U.uMirror.value = 1; U.uRes.value.set(rear.width, rear.height);
        renderer.setRenderTarget(rearRaw); renderer.clear(); renderer.render(scene, rearCam); flip.render(renderer, rear); // mirror image
        cp.copy(camera.position); U.uMirror.value = 0; U.uRes.value.set(W, H);
      }
      renderer.setRenderTarget(ext); renderer.clear();
      camera.near = 0.6; camera.far = 45000; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      renderer.setRenderTarget(main); renderer.clear();
      copy.uniforms.tSrc.value = ext.texture; copy.render(renderer, main);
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
