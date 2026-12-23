# Ahead of the storm: architecture

First-person drive in an old pickup down a two-lane highway across the near-empty grass plains of central Nebraska in mid June, while a squall line / supercell rolls in from the west. The bar is **photographic realism**: every choice is judged against a photo taken from the driver's seat, not against other browser games. Mostly empty land; restraint matters.

Plain ES modules, three.js r180 (`import * as THREE from 'three'`), WebGL2, no build step, no external assets (everything procedural), no other libraries.

## Coordinates
- −Z = west = the direction the drive starts. +X = north (right side). +Y up. Metres. The storm comes from −Z and moves toward +Z.
- `ctx.car.x/z`, storm and all persistent placement are **world** coordinates (JS doubles). GPU/scene objects live in **render space = world − ctx.origin**. `ctx.origin` is a multiple of 512 m and jumps as the truck travels; `ctx.bus.on('rebase', ({dx,dz}) => …)` fires (subtract dx,dz from your render-space positions), or simply recompute `mesh.position = world − origin` in every update().
- In GLSL, `P` / `wp` are render space. `P.xz + uOrigin.xy` is stable for tiling patterns whose period along z divides 16384 (z is modulo 16384) and along x divides 512. Never use raw render-space positions for patterns: they would jump on rebase.
- `src/core/world.js` defines the land (JS and identical GLSL): `terrainHeight, groundHeight, groundNormal, roadX, roadY, roadSlope, roadYaw, crossDist, surfaceAt, hash, ROAD, MILE, PERIOD`. Lateral road coordinate `u = x − roadX(z)`; right lane when driving west is u ∈ [0, 3.6]. Profile: asphalt |u|<4.3, gravel shoulder to 5.6, ditch bottom 9.5 (1.15 m deep), natural land from 18. Gravel section roads cross at every world z = n·1609.344 (half width 3.4). Fences at |u|=19.5, power poles at u=+15.

## Frame (src/core/pipeline.js)
atmosphere LUT → `sky.render()` (clouds, dome, cloud-shadow map) → irradiance → shadow maps (near ±48 m, far ±380 m, cabin ±1.8 m) → rear view → **exterior scene** (`ctx.scene`, HDR + MSAA, camera 0.6 m–45 km) → **cockpit scene** (`ctx.cockpit`, drawn over a copy of the exterior, camera 0.03–12 m) → post (`src/core/post.js`): bloom, eye adaptation, white balance, sun glare, scene contrast, AgX, FXAA, grain.
- Exposure: `post.exposureTexture` is 1×1, r = adapted ln(average luminance), g = spread of ln luminance through the windshield, b and a = ln(R/G) and ln(B/G) of the light on the scene. A view darker than a clear sky at the same hour is only partly compensated, so storms look dark. Flat scenes get more contrast. The sun's glare comes from how much of the disc is visible in the finished picture, so roof, pillars, wires and clouds block it.
- When a new storm replaces an old one (`newstorm`), the pipeline dissolves the old sky into the new one over ten seconds.
- `pipeline.warm` and `shadows.compile` do the first draws and compiles behind the loading bar.
- **Hidden area.** `pipeline.occlude(meshes, hood)` takes the opaque parts of the cab. Their front faces give `U.tHidden`, a half-resolution mask that is a few pixels smaller than the cab. At the start of the exterior scene it is stamped into depth, with a cheap fill colour (sky, weather, headlit ground) for drops and mips that look there. The sky is drawn last of the opaque things. New large opaque cab parts should be handed over; glass, thin or moving parts not.
- `scene.onBeforeRender` is one slot that several modules use: keep the previous function and call it.
- Every `renderer.render()` into a multisampled target ends in a resolve. Add to an existing scene instead of adding a pass.
- The rear view is drawn only while a mirror is on screen (`pipeline.mirrorInView()`), at a lower rate than the picture. Meshes whose name starts with `mirror0`, `mirror1`, … are the mirrors. Its alpha is 1/depth, widened by two pixels and faded to 0 beyond about 80 m (the `flip` pass), because the door mirrors stand elsewhere than its camera: `follow()` in cockpit-mirror.js walks each ray through it to the first face it meets.
- Shadow maps are not drawn where the cloud shadow leaves no sun. Whoever samples `shadowMaps()` must multiply by `cloudShadow()`.
- `Pass` (src/core/pass.js): `opts.vertex` does work that is the same for all pixels once; `Pass.later` takes jobs that draw a texture once and runs them when all programs are ready.
- **Clouds** (src/sky): `lead.js` finds for bundles of 8×8 rays how far the air is clear, and which tiles rest. In a settled picture a tile is renewed every second frame, and every fourth once it has been in view for a while and the head is still. `temporal.js` moves the rest along. The dither and the subpixel offset advance at the pace of the tiles, or the clouds show hatching.
- Layers: `LAYER.MAIN` 0; `NO_MIRROR` 1 (`mesh.layers.set(1)`: hidden in the rear view, use for dense near detail); `MIRROR_ONLY` 2.
- Shadow casters: `ctx.shadows.add(object3D, {near, far, cabin})`; materials must come from createWorldMaterial.
- Do not add three.js lights, fog, or MeshStandardMaterial. Light comes only from the shared model.

## Materials
`createWorldMaterial(options)` in `src/core/material.js` (read it: ~100 lines). You write small GLSL hooks that fill a `Surface`; light, shadows, cloud shadow, wetness-friendly speculars, lightning, headlights, haze and rain fog are applied for you. `src/core/glsl.js` holds the shared functions (read it too): `stormS, stormRain, stormWet, stormWind, ambient, domeRadiance, dirToUV, flashIrradiance, headlightAt, applyFog, cloudShadow, hash12, …`. `src/core/uniforms.js` documents every shared uniform `U` and `tNoise` (256² tiling: r fbm, g gradient noise, b worley, a white). For own ShaderMaterials spread `{...U, mine}` and include `SKY_LIB` or `WORLD_LIB`.

**Lightning and the dark-adapted eye.** The exposure opens up a thousandfold from noon to a moonless night, so a flash of fixed strength would white out the night. `uFlashEye` (set in `src/core/atmosphere.js` from the sun and moon) holds gain and roll-off for what lightning lights (x, y) and for the glow in the clouds (z, w); it is (1, 0, 1, 0) by day. Always go through `flashSeen`/`flashIrradiance`/`flashInCab` in GLSL. It must follow the light, not the clock: with fast time the sun sets in seconds.
- Albedos are linear and physically plausible (dry asphalt 0.07–0.12, wet ×0.5, green grass ≈ (0.05,0.09,0.02), dry grass ≈ (0.22,0.17,0.08), white paint 0.65, nothing above 0.85).
- Radiometric scale: noon sun irradiance ≈ 17, day sky radiance ≈ 1, under a storm ≈ 0.05–0.2, moonlight 0.02.

## Storm (src/core/storm.js, `ctx.storm`)
`s` = metres behind the gust front (negative while it is still ahead). It moves at 19 m/s. s∈(−12000,−4000) the inflow strengthens and gusts, −1800…−350 a few fat drops, −320…−60 the gust front hits: wind swings from a light inflow toward the storm to 24 m/s in your face, dust. 500–1900 rain begins; 2000–5500 core (hail around 2200–4600); 7600 a lull; 9000–18000 showers with gaps between them; >20500 dry. From 29000 to 36000 `strength` falls to 0, then the front is moved 72 km ahead (`newstorm`, no `skyJump`) and a new storm builds for four minutes. Fields `rain, wet, hail, wind[x,z], gust, dust, flashes[], distance, frontZ, strength, tornado`. `place(metres, fresh=false)` moves the same storm; `fresh` makes another. `rainAt, wetAt, windAt` are mirrored in GLSL (`stormRain, stormWet, stormWind`): change both. `bus` event `'lightning'` {id,type 'CG'|'IC',x,z,y0,strokes[{t,amp}],energy,distance,seed}; `ctx.storm.flashLevel(ev)` = brightness now; with `settings.reduceFlashes` only one event at a time lights the scene, as one soft swell; `ctx.storm.strike({type,x,z,s,energy})` forces one (use it in tests; automatic lightning is off in test mode).

## Truck
A 1997 Chevrolet C1500 Work Truck: regular cab, 8-foot bed, Victory Red, gray vinyl bench. Measured from drawings and photos; do not round or restyle the figures.

`ctx.car` (src/core/vehicle.js top comments list all fields; the autopilot keeps its distance and overtakes, reading `ctx.traffic`), `ctx.truck` = Group in the cockpit scene (truck space), `ctx.truckExterior` = Group in the outside scene at the same pose.

### Truck space
- Origin on the centre line at road level, −Z forward, +X right (passenger), +Y up, metres. The frame is that of the level body: front axle z −1.550, rear axle +1.790, nose −2.448, closed tailgate +2.970, eye (−0.431, 1.470, 0.036).
- **Stance.** The empty truck stands `RAKE` (0.026 rad) nose-down. That, and `SHIFT` (the centre of gravity, about which the physics turns, is not the origin; vehicle.js derives it from `AXLES.front` and `TRUCK.a`), go into the matrix of `ctx.truck` in src/core/view.js and nowhere else: matrix = pose of the physics × move by `SHIFT` along z × lean by `RAKE`. So model everything level, as the drawings have it, and put it into the group.
- Things that go by the road use the pose without the lean: the driver's resting view, the aim of the headlamps, the pitch of the rear camera. Tyres touch the road at the `AXLES`, but their hubs (`WHEELS.hubY`) are heights above the road, not in truck space.
- In shaders `uTruckInv` takes a render-space point to truck space, lean included. `uCarPos`/`uCarFwd` are the unleaned pose: position of the origin on the road and heading.
- `src/core/dims.js` holds every measurement that two files must agree on (eye, glass, `windshieldPoint(u,v)`, side window outline, wipers, wheel, dash, cluster, bed). `src/core/body-lines.js` holds the curves of the outer skin (hood, roof, wheel arches, back of the cab) with a GLSL twin of the hood. Import, never copy; a GLSL twin is generated from the same numbers.
- `windshieldPoint(u, v)`: u 0 driver's side … 1 passenger's, v 0 foot … 1 head. Positions in the water simulation are uv × `GLASS_SIZE` ("glass metres"); `trueMetres()` in glass-geometry.js corrects them where the pane is wider or narrower than that, which keeps drops round.
- Wiper blades are straight and run beside the pivot at a distance (`WIPERS[].offset`), not along a radius. The drawn blade, the wiped area and the shine around it all use `bladePoint`/`bladeAt` of glass-wipers.js. They park toward the passenger and sweep up anticlockwise as the driver sees it. Their ends come from `bladeEnds(b, t)`, which keeps the true length on the curved pane; `r0`/`r1` hold only when parked. Border, tint, blue band and the mirrored pad are in glass-pane.js, shared by the panes and the wipers seen through them.
- `src/car/cockpit-windows.js` knows where the cab is open to light, for shaders (`windowMask`) and the page (`through`). A window that changes shape in dims.js needs a look there.

### How the cab is put together
`cockpit.js` only assembles. A builder is a function `build…(B)` that adds geometry with a `PAL` entry to a `Builder` (cockpit-geo.js); the lists at the top of cockpit-form.js say which are used: `CABIN` (seen from inside), `COLUMN` (in the space of the wheel), `BODY` (painted, seen through the glass), `BEHIND` (in the outside scene: seen in the mirrors and through the rear window). Add a part by adding it inside a builder that exists, or a new builder to a list. All colours live in cockpit-palette.js. What the driver can never see is dropped at load, so backs need no care, but gaps do. He has two places to look from: `EYE`, and `EYE` + `LEAN` when he leans to the middle of the cab to look back over his shoulder (view.js).
- The builders run on two workers (cockpit-ask.js starts them from index.html, `cab()` and `rest()` in cockpit-form.js do the work) while the page loads the other modules. So a builder, and every file it imports, must not touch `document`, WebGL or `import.meta.url` outside functions that only the page calls, and no two of these files may import each other.
- Seen from almost edge-on (the pad, the door sill) loose sheets a millimetre apart flicker: close them to a solid.
- A limit in a shader (`inBed` in cockpit-mat.js) must lie clear of every face; on a face exactly at the limit, rounding decides triangle by triangle.
- Light worked out per vertex is `centroid varying`, or triangles thinner than a pixel leave white specks.
- The fraction of a detail layer (`l` in PAL) picks a way to shade it (`LAYER_SKIN`, `HOLES`). Keep it well away from the limits the shader compares it with: a value on the limit differs from pixel to pixel.
- The sun is kept out of closed joints by whatever lies behind them: `casts` in cockpit-form.js says which parts throw a shadow in the cab. Rubber and dark backing count only when they are long. Two parts that should leave no light between them must overlap.

| area | files |
|---|---|
| A dash | cockpit-dash.js (its panels), cockpit-dash-form.js (its shape as one solid, and `sheet`, which cuts panels out of a surface), cockpit-panel-print.js (print of radio, heater, display, map), cockpit-radio.js (radio display, clock) |
| B cluster | cockpit-gauges.js, cockpit-print.js (faces, tell-tales, digits) |
| C controls and seat | cockpit-wheel.js (wheel, column, stalk, shifter), cockpit-seat.js (bench, belts, floor, pedals, firewall), cockpit-touch.js (what lies in their surface: pressed and printed letters, seams, floor scales; a palette entry asks for it with a fraction added to its detail layer `l`, and vUv then means what is said there) |
| D greenhouse and doors | cockpit-cab.js (pillars, seals, headliner, visors, rear panel, shell of the interior mirror), cockpit-door.js |
| E front, mirrors, bed | cockpit-hood.js (hood, fenders, cowl, door mirrors, antenna), cockpit-mirror.js (the mirror glass), cockpit-bed.js (bed and its light) |
| F back half and wheels | cockpit-tail.js (bed sides, gate, lamps, bumper, underside, wheels), cockpit-tail-shape.js (the skin of the bed as functions, also for the shadow body), cockpit-tail-print.js, cockpit-tail-mat.js (materials); only for the view from outside |
| F outside | cockpit-exterior.js (roof and door skins, the body that casts the truck's shadow) |
| F2 only for the view from outside | cockpit-shell.js (cab, doors, fenders, sills), cockpit-face.js (grille, lamps, front bumper), cockpit-shell-mat.js (a cube of the surroundings that paint, chrome and lamps mirror; lamp glass; the sky's shadow on the road), cockpit-skin.js (panels cut from a smooth surface, with rolled edges), cockpit-outside-form.js (runs the builders on workers), cockpit-outside.js (puts the parts together) |
| G glass | glass*.js |
| H drive | src/core/vehicle.js, src/audio, headlamps in src/core/glsl.js |
| shared | dims.js, body-lines.js, view.js, cockpit.js, -geo, -palette, -mat (light), -windows, -bake, -form, -ask, -view, -detail, -relief, -sheet (canvas prints), -instrument (materials and knobs of A and B): agree before changing |

### The view from outside
The O key (`ctx.view.goOutside()`; `view.outside` says where the camera is) puts a camera behind the truck, src/core/chase.js. Nothing of this is loaded before it is wanted: five seconds into a drive, or at the key, `exterior.prepare()` in cockpit.js fetches cockpit-outside.js. The shapes are built on workers, `pipeline.rehearse(group)` compiles and draws each part once, off screen and a few milliseconds at a time, and only then `view.update()` makes the cut.
- The parts the driver sees are cut to what he can see and his panes are made to be looked through from within, so `exterior.show()` hides them and shows a second set with whole geometry. The driver's parts are never altered.
- `pipeline.outside = true` moves everything in the cockpit's scene into the outside one. There it shares one depth buffer with grass, cars, rain and dust, no cockpit pass is drawn, and the hidden-area mask is empty. A material of the truck must therefore not read `tExterior` in that view: it is the picture being drawn.
- Rear view and surroundings cube are drawn without `ctx.truck`. Work for `beforeCockpit()` runs before the outside picture then; what only the driver needs returns early when `ctx.view.outside`.
- **Camera.** chase.js circles on one tilt and looks along another, so the truck sits low in the picture; its distance follows fov and aspect. It keeps above ground and grass, steps in front of solids (`car.collide`), quick in and slow out, and ignores vehicles. A vehicle within a metre of the lens is left out for that frame (`atLens` in src/road/traffic.js), with its glints and road slot. Looking back is a cut.
- **Light on the road.** Outside, the own truck takes road slot 0, marked `uTPos.w = -1`: tail and brake light and its wet image, no headlamps and no second shade. The shade under it is a grid that follows `groundHeight`. Transparent parts cast no shadow in the cab. `SKIN_OUTSIDE` lets lightning reach the skin of the cab.
- **Reflections.** `LAYER.AROUND` (3) holds what only the cube sees, the land. The cube is drawn one side per frame, 512² (256² where `quality.mirror` is 0). The mirror glasses are swapped for a material that reads the cube, so the rear picture is not drawn outside. Panes are wound for the seat; the outside material uses BackSide and carries drops, tracks and the wet film. The own spray has numbers of its own for this view in puffs.js.
- **The driver.** cockpit-driver.js describes him as distance fields, triangulated on a worker (`man()` in cockpit-outside-form.js): head, shirt with arms, legs with belt, two bones per corner and a share of sky light each. cockpit-driver-move.js bends him in the vertex shader with nine matrices, only while the camera is outside: hands follow the rim and slide back beyond 64°, the head looks into the curve, the trunk yields to `car.accel`, he breathes. Cabin material; `uv.x` 0 skin and hair, 1 plain, 2 shirt, 3 sleeve; `uv.y` the seam of the sleeve. `unbelted()` takes the belt hanging at the pillar out of the outside copy, found by place and colour (`belts()` in cockpit-seat.js). If wheel, seat, pedals or `EYE` move, he must move too; `field(x, y, z)` gives the distance to him.
- **Sound.** The listener is the camera. `listen()` in src/audio/rig.js makes the step in 0.2 s: the kernels get `out` = 1, and the list `ways` holds the inside and outside value of every gain and filter. One-shots heard outdoors are played with `air: true`; `locate()` works from `ear()`. At `out` = 0 every factor must be exactly 1 or 0, so that the cab sounds as before; check it bus by bus (`solo` and `record()` in src/audio/debug.js, `view=outside` for the other side).

`node tools/truck-check.mjs` casts rays from the driver's eye at the real parts, compares the angles of 30 edges with the drawings, searches the cab for holes, ahead from `EYE` and backward from the leaning eye (only faces turned to the eye count, as in the game), compares the GLSL twins and looks for parts of the cab that stand out through its skin. Run it after moving anything; it exits 1 when something is off.

`node tools/drive-check.mjs` puts the physics on a flat road without a browser and prints acceleration, braking, shifts, steering and roll beside what the real truck does (exits 1 when out of range); `--soak 10 --seeds 4` lets the autopilot drive in every weather, `--hands 3` a person with keys or pad. Run it after touching vehicle.js. Keys and pad mean a curve, not a wheel angle: `steerFor` works out the angle for it and holds the wheel against side wind and road crown, as a hand does. A standing truck rests on tyres that act as springs, up to their grip. The headlamps are four lobes a beam, tables in view.js, sent as `uBeam`/`uLamp`; `uHeadlight` only says how far they are up. Their strength in the picture follows how dark it is (`darkness` in view.js: sun and storm), not the clock. `uTailLight` is what the lamps at the back (`TAIL_LAMP`) give in red, amber and white; only the rain behind the gate shows it, the road there is out of sight.

## Modules
Each exports `async function create(ctx)` returning `{ update(simDt, realDt)?, prewarm?() }`. simDt is 0 when paused. `ctx.quality` (see QUALITY in main.js) has per-feature multipliers; honour yours. `ctx.settings`, `ctx.state.time` (hours), `ctx.state.mode` 'menu'|'drive'|'paused', `ctx.state.skyJump` (increments when time/storm jump: reset temporal history), `ctx.bus`.

| module | files |
|---|---|
| sky | src/sky/* |
| ground | src/ground/* |
| road | src/road/* |
| props | src/props/* |
| cockpit | src/car/cockpit*.js (see Truck for who does what) |
| glass | src/car/glass*.js |
| fx | src/fx/* |
| audio | src/audio/* |
| ui | src/ui/* |

An optional export `begin(ctx)` runs before any `create`: start workers there and name materials that can compile early. Heavy one-time work goes to `aside(url, name, ...args)` (src/props/aside.js), which runs one function of a module on a worker and falls back to the page, with a warning. Those files (`fx/noise.js`, `ground/turf.js`, `road/strips.js`, `props/cow-mesh.js`, `props/tree-mesh.js`, `car/cockpit-relief.js`) import nothing. `apart(url, name, ...args)` does the same for a function whose module imports others: src/props/apart.js fetches them as text and puts addresses in place of the imports, `three` included. The sky and the cockpit are not waited for until every other module is made.

Grass blades are placed once per tile into textures (`Beds` in src/ground/tiles.js); the vertex shader reads them. A change to placement or clearing rules belongs in that pass.

Modules can be loaded alone with `only=<name>`; a fallback sky and ground are supplied automatically. A module that fails to load is logged and skipped, so the rest of the game still runs.

## Seeing your work
`node tools/shot.mjs --out shots/<module>-x.png --q "only=ground&tod=18.5&storm=12" --settle 60 --perf` renders headlessly on the real GPU and prints console errors. Params: `tod` hour, `storm` km to the front (negative = inside it, e.g. −3), `speed` m/s start speed, `auto=1` autopilot, `yaw`,`pitch` radians look offset (yaw + = left), `view=outside` start in the view from outside (`__game.input.lookX`, `lookY` circle the truck), `cam=x,y,z` the same with a fixed camera, offset from the truck in world axes, `z` start world z, `q` low|medium|high|ultra, `fov`, `mode=menu`, `ui=0`, `tornado=1`, `flow`. `--eval "<js>"` runs in the page (`window.__game` = ctx) then `--after N` frames; `--seq "q1;;q2"` several shots in one browser; `python tools/sheet.py out.png a.png b.png …` makes a contact sheet. Test mode is deterministic at 60 steps/s. `shots/` is ignored by git.

Bus events from the core: `start {rolling}`, `mode {mode, from}`, `settings {patch, settings}`, `needsReload`, `reset`, `cruise`, `autopilot`, `control`, `impact`, `crash {speed, x, z, stalled}` (a hit above 6 m/s; above 12 m/s the engine stalls for a few seconds, `car.engineOn` false), `newstorm`, `rebase`, `resize`, `struggling {fps, quality}` (slow even at half resolution), `gamepad:menu {kind, handled}` (Start or A in a menu; set `handled` to take over).

Settings live in localStorage under one key with a `version`; `?settings=<JSON>` in the address overrides them where storage is blocked. `autoQuality` stays true until the player picks a level (src/core/quality.js guesses one). Adaptive resolution is src/core/adaptive.js: it reads a GPU timer where there is one, aims at the refresh rate of the screen, and remembers in `settings.learned` for a week what a graphics card can carry. A paused picture is no longer drawn after 8 s; call `ctx.wake()` when something visible changes in the pause.

After adding or removing a source file run `node tools/preload.mjs`, which refreshes the modulepreload list in index.html.

## Measuring speed and looks
All tools use a real GPU, one at a time (a lock file keeps them apart). `--gpu intel` picks another card by name.
- `node tools/profile.mjs --quality high` GPU and CPU time of every pass; `--draws exterior` of every draw.
- `node tools/compare.mjs --base <worktree of an older commit>` 22 scenes, old and new and their difference side by side, with figures for tone, detail and flicker; `mirror12` … `mirrorNight` put a vehicle so far behind the truck into a door mirror. A flagged scene needs a look, it is not always a fault. `python tools/crop.py` enlarges parts.
- `node tools/load.mjs` first and repeat visit; `node tools/live.mjs` and `node tools/smoke.mjs` the real game.
- `node tools/flash-check.mjs` the standing truck at night on an Intel card: no frame may have green patches.
- Compare two versions of a shader in separate browsers: on Intel the one compiled later in the same process is slower.

## Shader rules (ANGLE/D3D)
Use `textureLod`/`texelFetch` inside loops and branches, never implicit-derivative `texture2D` there. Keep loops bounded by constants. No `inverse()`-heavy per-pixel work. Zero console errors or warnings that you cause. No Math.random at runtime for placement: use `hash()`. Pack varyings: with two more than the cabin material has now, Intel's driver sometimes hands on wrong values, seen as green flashes on the dash.

## Budget
At 1600×900, GPU time per frame on 2026-12-22: RTX 4070 Ti 'high' 2.3–2.9 ms; Intel UHD 770 'low' 14–19, 'medium' 24–33, 'high' 35–50 ms. Do not make these worse. Many players have a quarter of that GPU, so scale well with `ctx.quality`. CPU per module update ≤ 0.5 ms average, no per-frame allocation storms, no hitches when new tiles stream in (spread work over frames).
