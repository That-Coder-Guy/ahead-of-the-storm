// Terrain mesh. Two pieces that share one fragment shader:
//  - a road-aligned corridor (|u| <= 30 m, ±4 km) whose columns sit exactly on the profile's break lines and whose rows
//    sit at fixed world positions, dense at crossroads: the ditches are exact and never swim;
//  - a quadtree of instanced patches out to ~28 km. The natural land is very smooth, so 8 m cells are already within
//    a few millimetres of groundHeight(). Vertices slide onto the coarser lattice before a patch changes level (no pops, no cracks).
import * as THREE from 'three';
import { createWorldMaterial } from '../core/material.js';
import { MILE, roadX } from '../core/world.js';
import { LAYER } from '../core/pipeline.js';
import { N as TURF } from './turf.js';
import { aside } from '../props/aside.js';
import { G, landGLSL, CANOPY_GLSL, PALE_GLSL, STAND_GLSL, MOTTLE, CLUMP, uv } from './land.js';

const CORRIDOR = 30, CORRIDOR_LEN = 4096, LEAF = 64, CELLS = 8, LEVELS = 8, RANGE = 7, REACH = 28000;

const SURFACE = /* glsl */`
  vec2 q = P.xz + uOrigin.xy; qx = dFdx(q); qy = dFdy(q); float dist = length(P - uCamPos);
  Land l = landAt(P.xz); vec2 qw = q + l.warp; float au = abs(l.u);
  #ifdef CORRIDOR_MESH
    if (au < 5.0 && dist < 1500.0) discard;
  #else
    if (au < 24.0 && abs(P.z - uCorridorZ) < ${(CORRIDOR_LEN - 64).toFixed(1)}) discard;
  #endif
  float wet = stormWet(P.xz);
  vec3 N = normalize(vNor);
  /* detail textures; mip-mapping turns them into their mean far away */
  vec4 t1 = texture2D(tNoise, ${uv(7.3, -28, 1, 'qw')}), t2 = texture2D(tNoise, ${uv(1.9, 33)}), t3 = texture2D(tNoise, ${uv(0.47, 12)});

  /* ---- a closed stand of grass seen from outside */
  vec4 w = grassWind(P.xz);
  vec3 alb = landAlbedo(l);
  float tuft = t1.r - 0.5;
  /* strokes of matted grass, two rotated copies so the tile never shows; r and g are divided by their means */
  vec3 m1 = texture2D(tTurf, ${uv(0.83, 21)}).rgb, m2 = texture2D(tTurf, ${uv(1.37, -49)}).rgb;
  vec3 mat = mix(m1, m2, smoothstep(0.42, 0.58, t2.g)); float strokes = mat.r/uTurfMean.x, strawy = mat.g - uTurfMean.y;
  alb = mix(l.green, l.straw, sat(l.dry*1.3 + strawy*0.75))*1.1*mix(1.0, strokes, 0.9);
  float clump = ${CLUMP};
  if (l.kind == 1.0) { /* corn rows over bare soil, fading to the mean before they alias */
    float c = l.rowAxis > 0.5 ? q.x : P.z + uOrigin.z; float fw = fwidth(c/0.762); float row = 0.5 + 0.5*cos(6.28318*c/0.762);
    float k = 1.0 - smoothstep(0.25, 0.7, fw); l.cover = mix(0.62, smoothstep(0.25, 0.75, row), k);
  }
  Stand st = standAt(l, w, N, V, dist, alb, (${MOTTLE} + (t2.r - 0.5)*0.40)*(1.0 + clump*CLUMP_TONE), tuft + clump*0.6);
  alb = st.alb; vec3 T = st.T; float low = st.low, seen = st.seen, ao = st.ao;
  float geo = cloudShadow(P); if (geo > 0.0) geo *= shadowMaps(P, N);
  /* near the truck modelled blades stand on this surface: show the thatch between them instead */
  float under = uMirror > 0.5 ? 0.0 : (1.0 - smoothstep(uGrassFar*0.07, uGrassFar*0.30, dist))*smoothstep(0.08, 0.34, l.h);
  vec3 col0 = vec3(0.0);
  /* at a shallow angle the grass in front hides bare ground: sight line crosses h/tan(angle) metres of stand first */
  { float hid = max(l.h, 0.22)/max(dot(N, V), 1e-3); vec2 vh = normalize(V.xz + 1e-5);
    float open = l.gravel > l.dirt ? (crossDist(P.z) < 8.0 ? 2.0*ROAD_CROSS/max(abs(vh.y), 0.06) : au < 9.0 ? 60.0 : 2.0*ROAD_CROSS/max(abs(vh.x), 0.06)) : 3.5;
    l.cover = 1.0 - (1.0 - l.cover)*(1.0 - sat((hid - open*0.15)/open)); }
  float grass = l.cover;
  if (grass > 0.004) {
    vec3 g = alb*mix(1.0, 0.62, wet);
    vec3 lit = grassShade(g, T, N, 1.0, 0.75*(1.0 - 0.6*l.dry)*(1.0 - 0.5*low), geo*seen, ao, 0.7 + 1.0*wet, flashIrradiance(P, vec3(0.0, 1.0, 0.0)), P, V);
    if (under > 0.004) {
      vec3 thatch = mix(vec3(0.150, 0.115, 0.062), alb/max(strokes, 0.2)*0.75, 0.55 - strawy*0.5)*strokes*mix(1.0, 0.55, wet);
      float shade = mix(0.75, 0.20, smoothstep(0.08, 0.5, l.h));
      vec3 b = thatch*(uKeyColor*geo*max(dot(N, uKeyDir), 0.0)/PI*shade*0.7 + ambient(N)*shade + flashIrradiance(P, N)/PI*shade);
      if (uHeadlight > 0.001) for (int i = 0; i < 2; i++) { vec3 L; vec3 E = headlightAt(P, i, L); b += thatch*E*(0.25 + max(dot(N, L), 0.0))/PI*0.6; }
      lit = mix(lit, b, under);
    }
    col0 += lit*grass;
  }
  if (grass < 0.996) {
    /* ---- soil, ruts, gravel and the far highway */
    vec3 soil = mix(vec3(0.150, 0.112, 0.072), vec3(0.215, 0.170, 0.115), sat(t1.r*1.4 - 0.2))*(0.25 + 0.75*t2.r + 0.75*t3.r);
    vec3 grav = vec3(0.300, 0.248, 0.176)*(0.70 + 0.45*t2.r + 0.30*(t3.r - 0.5) + 0.25*(t1.r - 0.5));
    float gk = l.gravel/max(l.gravel + l.dirt, 1e-3); if (l.kind == 1.0) gk = 0.0;
    s.albedo = mix(soil, grav, gk)*mix(1.0, 0.48, wet);
    float bump = 0.35*(1.0 - smoothstep(8.0, 60.0, dist));
    s.normal = normalize(N + bump*vec3(t2.g - 0.5 + t3.g - 0.5, 0.0, t2.r - 0.5 + t3.r - 0.5));
    s.roughness = mix(0.95, 0.58, wet*(0.5 + 0.5*smoothstep(0.45, 0.6, t1.g))); s.ao = 0.9; s.specular = mix(0.35, 0.8, wet);
    if (au < ROAD_PAVED) { s.albedo = vec3(0.095)*mix(1.0, 0.5, wet); s.normal = N; s.roughness = mix(0.85, 0.22, wet); }
    col0 += shadeSurface(s, P, V)*(1.0 - grass);
  }
  s.emissive = col0;
`;

export function createTerrain(ctx) {
  const uCorridorZ = { value: 0 };
  const turf = new THREE.DataTexture(null, TURF, TURF, THREE.RGBAFormat, THREE.UnsignedByteType), mean = new THREE.Vector2(0.5, 0.5); turf.wrapS = turf.wrapT = THREE.RepeatWrapping; turf.minFilter = THREE.LinearMipmapLinearFilter; turf.magFilter = THREE.LinearFilter; turf.generateMipmaps = true; turf.anisotropy = 8;
  const ready = aside(new URL('./turf.js', import.meta.url).href, 'turf').then(t => { turf.image.data = t.data; turf.needsUpdate = true; mean.set(...t.mean); }); // painted on another thread
  const uniforms = { ...G, uCorridorZ, tTurf: { value: turf }, uTurfMean: { value: mean } };
  const frag = {
    unlit: true, uniforms, fragmentPars: 'uniform float uCorridorZ; uniform sampler2D tTurf; uniform vec2 uTurfMean;\n' + landGLSL(false) + PALE_GLSL + STAND_GLSL + CANOPY_GLSL, surface: SURFACE,
  };

  // ---------------------------------------------------------------- corridor
  const cols = [0, 4.3, 5.0, 5.6, 6.1, 6.6, 7.1, 7.6, 8.1, 8.6, 9.0, 9.5, 10.2, 11, 11.8, 12.6, 13.4, 14.2, 15, 15.8, 16.6, 17.3, 18, 21, 25, CORRIDOR];
  const us = [...cols.slice(1).reverse().map(c => -c), ...cols];
  const cg = new THREE.InstancedBufferGeometry();
  { const pos = [], idx = [];
    us.forEach(c => pos.push(c, 0, 0, c, 0, 1));
    for (let i = 0; i < us.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); fill(cg, pos.length / 3); }
  const maxRows = 1400, rowAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxRows * 2), 2).setUsage(THREE.DynamicDrawUsage);
  cg.setAttribute('aRow', rowAttr);
  const cm = createWorldMaterial({
    ...frag, name: 'ground-corridor', defines: { CORRIDOR_MESH: '' },
    vertexPars: 'attribute vec2 aRow;',
    vertexWorld: 'float zz = position.z > 0.5 ? aRow.y : aRow.x; wp = vec4(roadX(zz) + position.x, 0.0, zz, 1.0); wp.y = groundHeight(wp.xz); wn = groundNormal(wp.xz, 0.35);',
  });
  const corridor = views(cg, cm, 'aRow', rowAttr, 4), rows = new Float32Array(maxRows * 2), rowX = new Float32Array(maxRows); let nRows = 0;
  let builtAt = NaN;
  function buildCorridor(z) { // rows every 16 m of world z, every 0.5–1 m through a crossroad's ditch crossings
    const o = ctx.origin.z, c = Math.round(z / 64) * 64; if (c - o === builtAt) return; builtAt = c - o;
    const zs = []; for (let k = c - CORRIDOR_LEN; k <= c + CORRIDOR_LEN; k += 16) zs.push(k);
    for (let n = Math.ceil((c - CORRIDOR_LEN) / MILE); n * MILE < c + CORRIDOR_LEN; n++) for (let e = -10; e <= 10; e += 0.8) zs.push(n * MILE + e);
    zs.sort((a, b) => a - b);
    let n = 0; const a = rows;
    for (let i = 0; i < zs.length - 1; i++) if (zs[i + 1] - zs[i] > 1e-3) { a[n * 2] = zs[i] - o; a[n * 2 + 1] = zs[i + 1] - o; rowX[n++] = roadX(zs[i]) - ctx.origin.x; }
    nRows = n; uCorridorZ.value = c - o;
  }

  // ---------------------------------------------------------------- open land
  const qg = new THREE.InstancedBufferGeometry();
  { const pos = [], idx = [], n = CELLS + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push(i, 0, j);
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = j * n + i; if ((i + j) & 1) idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); else idx.push(a, a + n, a + n + 1, a, a + n + 1, a + 1); }
    qg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); qg.setIndex(idx); fill(qg, pos.length / 3); }
  const maxNodes = 2048, nodeAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxNodes * 3), 3).setUsage(THREE.DynamicDrawUsage);
  qg.setAttribute('aNode', nodeAttr);
  const uLodCentre = { value: new THREE.Vector2() };
  const qm = createWorldMaterial({
    ...frag, uniforms: { ...uniforms, uLodCentre }, name: 'ground-land',
    vertexPars: 'attribute vec3 aNode; uniform vec2 uLodCentre;',
    vertexWorld: /* glsl */`
      float cell = aNode.z/${CELLS.toFixed(1)}; vec2 g = position.xz;
      float R = aNode.z*${RANGE.toFixed(1)}; float k = smoothstep(0.74, 0.96, distance(aNode.xy + g*cell, uLodCentre)/R);
      g -= mod(g, 2.0)*k; wp = vec4(aNode.x + g.x*cell, 0.0, aNode.y + g.y*cell, 1.0);
      wp.y = terrainHeight(wp.xz);
      /* beneath the corridor every fragment is thrown away: sink it, so that the corridor's depth hides it before it is shaded. Whatever touches such a corner lies within 24 m of the centreline */
      if (cell < 9.0 && abs(wp.x - roadX(wp.z)) < 12.6) wp.y -= 3.0;
      float e = 4.0; wn = normalize(vec3(terrainHeight(wp.xz - vec2(e, 0.)) - terrainHeight(wp.xz + vec2(e, 0.)), 2.0*e, terrainHeight(wp.xz - vec2(0., e)) - terrainHeight(wp.xz + vec2(0., e))));`,
  });
  const land = views(qg, qm, 'aNode', nodeAttr, 5), nodes = new Float32Array(maxNodes * 3);
  let lx = NaN, lz = NaN, count = 0;
  const emit = (x, z, size, cx, cz) => {
    const dx = Math.max(x - cx, 0, cx - x - size), dz = Math.max(z - cz, 0, cz - z - size), d = Math.hypot(dx, dz);
    if (size > LEAF && d < size * 0.5 * RANGE) { const h = size / 2; emit(x, z, h, cx, cz); emit(x + h, z, h, cx, cz); emit(x, z + h, h, cx, cz); emit(x + h, z + h, h, cx, cz); return; }
    if (d > REACH || count >= maxNodes) return;
    const a = nodes, i = count++ * 3; a[i] = x; a[i + 1] = z; a[i + 2] = size;
  };
  function buildLand(x, z) { // x, z render space; origin is a multiple of 512 so patches keep their world lattice
    if (Math.abs(x - lx) < 4 && Math.abs(z - lz) < 4) return; lx = x; lz = z; count = 0;
    const root = LEAF * 2 ** (LEVELS - 1), o = ctx.origin;
    const wx = x + o.x, wz = z + o.z, x0 = Math.floor((wx - REACH) / root), z0 = Math.floor((wz - REACH) / root), n = Math.ceil(REACH * 2 / root) + 1;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) emit((x0 + i) * root - o.x, (z0 + j) * root - o.z, root, x, z);
    uLodCentre.value.set(x, z);
  }

  // ---------------------------------------------------------------- only what each camera can see
  /** One mesh for the driver's camera and one for the rear view, sharing everything but their instance lists. */
  function views(g, m, name, attr, order) {
    return [LAYER.NO_MIRROR, LAYER.MIRROR_ONLY].map((layer, i) => {
      const geo = i ? new THREE.InstancedBufferGeometry().copy(g) : g, at = i ? new THREE.InstancedBufferAttribute(new Float32Array(attr.array.length), attr.itemSize).setUsage(THREE.DynamicDrawUsage) : attr;
      geo.setAttribute(name, at); const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.layers.set(layer); if (i) mesh.layers.enable(LAYER.AROUND); ctx.scene.add(mesh); return { mesh, geo, at };
    });
  }
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), side = new Float64Array(16);
  /** a circle at the camera's height reaches between the four side planes */
  const seen = (x, z, r) => side[0] * x + side[1] * z + side[2] > -r && side[4] * x + side[5] * z + side[6] > -r && side[8] * x + side[9] * z + side[10] > -r && side[12] * x + side[13] * z + side[14] > -r;
  function cull(view, camera) {
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()));
    const y = camera.position.y; for (let i = 0; i < 4; i++) { const p = frustum.planes[i], n = p.normal; side[i * 4] = n.x; side[i * 4 + 1] = n.z; side[i * 4 + 2] = n.y * y + p.constant; }
    let v = land[view], a = v.at.array, n = 0;      // heights over the plains stay within a few tens of metres of the camera's
    for (let i = 0; i < count; i++) { const x = nodes[i * 3], z = nodes[i * 3 + 1], s = nodes[i * 3 + 2]; if (!seen(x + s / 2, z + s / 2, s * 0.7072 + 40)) continue; a[n] = x; a[n + 1] = z; a[n + 2] = s; n += 3; }
    flush(v, n / 3, n);
    v = corridor[view]; a = v.at.array; n = 0;
    for (let i = 0; i < nRows; i++) { const z0 = rows[i * 2], z1 = rows[i * 2 + 1]; if (!seen(rowX[i], (z0 + z1) / 2, CORRIDOR + 26)) continue; a[n] = z0; a[n + 1] = z1; n += 2; }
    flush(v, n / 2, n);
  }
  function flush(v, count, floats) { v.geo.instanceCount = count; v.mesh.visible = count > 0; if (count) { v.at.clearUpdateRanges(); v.at.addUpdateRange(0, floats); v.at.needsUpdate = true; } }
  ctx.pipeline.rearCam.layers.enable(LAYER.MIRROR_ONLY);

  return {
    corridor, land, ready,
    update(camera) {
      buildCorridor(camera.position.z + ctx.origin.z); buildLand(camera.position.x, camera.position.z);
      camera.updateMatrixWorld(); cull(0, camera);
    },
    /** just before a picture for the mirrors or the paint is drawn, which does not happen in every frame */
    lookBack(camera) { cull(1, camera); },
    invalidate() { builtAt = NaN; lx = NaN; },
    get patches() { return count; },
  };
}

/** normal and uv attributes the shared vertex shader expects */
function fill(g, n) {
  const nor = new Float32Array(n * 3); for (let i = 0; i < n; i++) nor[i * 3 + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
}
