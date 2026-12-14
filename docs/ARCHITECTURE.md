# THOR — Skies of Asgard: architecture contract

A browser game (three.js r187, WebGL2, Vite 8). Thor swings on a storm-tether thrown with Mjölnir,
flies, dives, slams and zips through a floating citadel of Asgard at golden dusk. Movement feel is
modelled on the open-source game "swing city" (MIT), and must be better.

Everything here is **original**. Norse myth is public domain: Eddas, place names, runes, knotwork
(Urnes/Ringerike/Borre/Mammen styles), stave churches, longhouses, Gokstad/Oseberg ship carving,
Viking metalwork. **Never** copy Marvel/MCU designs (no golden organ-pipe spires, no MCU helmet/costume,
no MCU Bifröst observatory dome) and nothing from the God of War games.

## Coordinates and units
- Metres, seconds. `x` = east, `y` = up, `z` = south (**north is -z**). The top of the cloud sea is `y = 0`.
- The citadel island is centred at the origin: radius ~720 m, plateau top ~300–360 m.
- `src/world/layout.js` is the master plan: island shape (`islandRadius`, `groundHeight`, `insideDistance`),
  `LANDMARKS`, `ROADS` (+ `roadDistance`), `KEEP_CLEAR`/`isClear`, `WALL`, `BIFROST`, `HIMINBJORG`,
  `YGGDRASIL`, `ISLES`, `CHAINS`, `STORM`, `THOR_STORM`, `BOUNDS`, `START`, `VIEWS`.
  **Read it fully.** Never edit it. Use its numbers; derive everything else locally.
- Scale is monumental so swinging works: towers 60–140 m, halls 25–80 m tall, streets 14–24 m wide.
  Thor is 2.1 m tall. The tether reaches ~95–130 m. Anchors (things to swing from) must be
  plentiful everywhere the player travels: roughly one per 40–60 m along routes, at heights
  25–120 m above the walkable surface.

## Rendering conventions
- Colours: `new THREE.Color('#rrggbb')` converts sRGB hex to linear. All lighting is linear; output is AgX
  tone mapped in post. Typical lit albedo 0.1–0.7 (linear). Emissive glow via the style `glow`.
- `src/render/materials.js`: `worldMaterial(opts)` — MeshStandardMaterial with per-vertex `color` and
  `surf = (kind, glow, ao, roughness)`. Procedural surface detail is chosen per vertex by `kind`:

  | KIND | look | KIND | look |
  |---|---|---|---|
  | 0 PLAIN | flat | 8 CLOTH | woven, sways in the foliage material |
  | 1 STONE | ashlar blocks / flagstones | 9 RUNE | carved glowing runes (pulse with storm power) |
  | 2 WOOD | boards/grain | 10 SNOW | snow |
  | 3 GOLD | hammered gold (metallic) | 11 SHIELD | round-shield roof discs with bosses |
  | 4 IRON | dark iron (metallic) | 12 LEAF | foliage (sways) |
  | 5 SHINGLE | scalloped wooden shingles | 13 THATCH | thatch |
  | 6 TURF | grass/turf | 14 PAINT | painted wood |
  | 7 ROCK | rock strata/cracks/lichen | 15 MARBLE | pale polished stone |

  Materials in `ctx.materials`: `world` (default), `foliage` (double-sided, wind sway on LEAF and
  CLOTH vertices), `plain` (no procedural detail; cheap, for distant things).
  Custom shaders are allowed in your own files (water, clouds, bridge energy, glow). Use the shared
  uniforms `U` from `src/render/uniforms.js` (time, sun direction/colour, sky colours, fog, flash)
  and the GLSL snippets in `src/render/glsl.js` (`UNIFORMS_GLSL`, `NOISE_GLSL`, `SKY_GLSL` with
  `atmosphere(col, worldPos, cameraPosition)` for consistent aerial perspective). Every custom
  material **must** apply `atmosphere()` so distant objects fade into the haze like the rest.
  With `ShaderMaterial` you get `cameraPosition`, `modelMatrix`, `viewMatrix`, `projectionMatrix`.
- The renderer uses a **reversed depth buffer**. Standard projection works automatically. Do not
  write `gl_Position.z` tricks; if you must place something at the far plane, see `src/render/sky.js`.
- Post: bloom (threshold ~0.82 after exposure), AgX, grade, vignette, SMAA. Glow > ~1.5 blooms.
- One shadow-casting sun follows the player (extent 110–900 m). Large static meshes: `castShadow`
  true; tiny props false.

## World modules (`src/world/<name>.js`)
Each exports `export async function build(ctx)`. It may create helpers inside its own file and
import shared read-only modules (`layout.js`, `builder.js`, `materials.js`, `glsl.js`,
`uniforms.js`, `core/*`). The loader is `src/world/index.js`.

`ctx` API:
- `ctx.builder(name, { collide = true })` → `GeoBuilder`. `ctx.addBuilder(b, { material = 'world' | 'foliage' | 'plain' | THREE.Material, chunk = 220, castShadow = true, receiveShadow = true })`
  merges everything into a few chunked meshes (frustum culled by ~220 m cells). Use as few builders as
  possible: one per material per module is ideal.
- `ctx.collision` (`CollisionWorld`): builders created with `collide: true` emit collision triangles
  automatically. Use `collide: false` for leaves, grass, small trim, glow, water, cloth. Extra invisible
  colliders: `ctx.collision.addBox(cx, cy, cz, w, h, d, yaw)`. Everything Thor should stand on or hit
  must collide; avoid collision on things smaller than ~0.5 m.
- `ctx.anchors` (`src/world/anchors.js`): register swing anchors. `box(cx, cy, cz, w, h, d, yaw)`
  for buildings, walls, tower shafts (cy = centre); `cylinder(x, y0, z, r, h)`; `segment(a, b, r)`
  and `path(points, r)` for beams, branches, bridge undersides, chains (the tether hooks underneath);
  `point(x, y, z)` for spire tips and rings. Register every structure taller than ~15 m.
- `ctx.pois.push({ type, x, y, z, ...data })`: gameplay points. Types: `'apple-spot'` (a good place
  for a golden apple: rooftop, ledge, branch), `'rune-spot'` (a runestone site on the ground),
  `'beacon-spot'` (a brazier on a high tower top), `'storm-cloud'` (a recharge cloud, `r` radius), `'perch'`.
  The objectives system decides what to place.
- `ctx.info[key] = value` to publish data other modules may use (e.g. `ctx.info.river`).
- `ctx.onUpdate((dt, time, camera) => {})` for animation (water flow, banners, storm rotation).
  Keep per-frame work tiny; prefer animating in shaders through `U.uTime`.
- `ctx.layout.VIEWS.myView = [[eyeX, eyeY, eyeZ], [targetX, targetY, targetZ]]` registers a named
  camera view for screenshots (see below). Register 2–4 views of your work.
- `ctx.tier` gives `{ name: 'high'|'medium'|'low', detail, particles, foliage }`: scale instance counts
  by `tier.foliage` and detail by `tier.detail`.
- `ctx.rng(label)` gives a seeded `Rng` (`next()`, `range(a, b)`, `int(a, b)`, `pick(arr)`, `chance(p)`,
  `sign()`, `gauss()`). **Everything must be deterministic**: no `Math.random()` in world building.
- `ctx.yield()`: await it every few thousand primitives so the loading bar animates.

`GeoBuilder` (`src/world/builder.js`): local transform stack `push(x, y, z, yaw, pitch, roll, sx, sy, sz)` /
`pop()` (or `push(matrix4)`). Primitives take a `style` = `{ color: '#hex', kind, glow, ao, rough, collide,
aoLow, jitter }` (or just a colour):
`box(cx, cy, cz, w, h, d, style, {top, bottom})`, `boxYaw(..., yaw, style)`, `beam(a, b, w, d, style)`,
`cylinder(x, y0, z, r0, r1, h, segs, style, {capTop, capBottom, phase})`, `rod(a, b, r0, r1, segs, style)`,
`sphere(x, y, z, rx, ry, rz, segs, rings, style, {top})`, `lathe(x, z, [[r, y], ...], segs, style, {capTop})`,
`prism(points2d, y0, y1, style, {capTop, capBottom})`, `gableRoof(cx, y, cz, w, d, h, style, {overhang, endOverhang, gables, gableStyle, thickness, underStyle})`
(ridge along z), `hipRoof(cx, y, cz, w, d, h, style, {overhang, ridge})`, `quad(a, b, c, d, style)`,
`tri(a, b, c, style)`, `tube(points, radius | radii[] | fn(t), segs, style, {capEnd})`,
`geometry(bufferGeometry, style, matrix)`, `grid(nx, nz, fn(i, j) → {x, y, z, nx, ny, nz, r, g, b, kind, ao, glow, rough})`.
`aoLow` (0–1) darkens the bottom of a primitive (contact shadow). `jitter` varies albedo per primitive.

## Surface detail, AO, grass (render conventions added by the detail pass)
- **Baked surface textures** (`public/assets/textures/<layer>_a.webp` + `_b.webp`, loaded by
  `src/render/textures.js` into two `DataArrayTexture`s, `TEX.uTexA` / `TEX.uTexB`). Layers: stone, rock, wood,
  shingle, thatch, turf, marble, metal, cloth. `A` = luminance modulation (mean 0.5), roughness, cavity AO, and
  height in alpha; `B.rg` = tangent normal slopes. They are neutral: vertex colour supplies the tint, the texture
  supplies relief and value variation. KIND to layer: STONE 0, ROCK 1, WOOD+PAINT 2, SHINGLE 3, THATCH 4, TURF 5,
  MARBLE 6, GOLD+IRON 7, CLOTH 8 (see `texLayer`/`texTile` in `glsl.js`; metres per tile are in `texTile`).
  Rebuild: `node tools/blender/textures/build.mjs [layer ...] [--size 1024] [--keep]` (needs Blender 5.x; set
  `BLENDER=...` if it is not at the default path). `bake.py` bakes tileable 4D-torus noise/voronoi fields with
  Cycles and composes the layer patterns in numpy. Total download ~1.8 MB. Low tier decodes them at 512.
- **Local frames.** `GeoBuilder.push` records the yaw of the current transform; `_vert` packs it into
  `surf.x = kind + 0.4 * yawQuarterTurns` (|offset| <= 0.2, so `int(x + 0.5)` still gives the kind and
  `x - kind` the yaw). The shader does triplanar mapping in that frame (boxes, towers and halls keep their ashlar
  courses aligned whatever their yaw); SHINGLE and THATCH are unfolded along the roof slope instead. Anything
  that writes `surf` itself (instanced vegetation, `grid()`) just leaves the fraction at 0 (world-aligned).
  If you read `surf.x` in a shader, use `int(x + 0.5)`.
- **Leaves.** On the `foliage` material (`name: 'foliage'`) KIND.LEAF gets world-fixed leaf clusters, per-leaf
  normals and ragged alpha dissolve toward the silhouette (a `discard`, so it is not free: keep canopies on that
  material only).
- **AO.** N8AO (`n8ao`, `N8AOPostPass`) sits between the scene render and the effect pass, reading the composer's
  reversed-Z float depth (N8AO supports `DepthType.Reverse`). Tier settings live in `TIERS[*].ao`; `?ao=0` turns it
  off, `?aodebug=1` shows the AO term alone. Radius 4 m, falloff 1.0 (no sky halos), half resolution on medium/low.
  `package.json` needs `"n8ao": "^2.1.1"`.
- **Grass.** `src/world/grass.js`: one InstancedMesh of tufts positioned in the vertex shader from
  `gl_InstanceID` around the camera (jittered world cells, height and a turf mask from a baked 3 m texture,
  shrink-and-thin with distance). Avoids roads, river banks, squares (`ctx.info.citySquares`), steep slopes
  and the KEEP_CLEAR zones except Glasir and Iðavöllr. Far grass remains the static tufts of `nature.js`.
- **Cliffs.** `terrain.js` adds render-only boulders and fluted ribs (`scatterChunks`, `collide: false`) over
  the strata slabs; they use their own rng streams so the layout never shifts.

## Performance budget (target: 60 fps on an Intel Arc 140V iGPU at 2 MP)
- Whole world: ≤ ~3.5 M triangles total, ≤ ~350 draw calls in a typical view.
- Per module, guideline: terrain 350k, city 900k, valhalla 200k, landmarks 300k, bilskirnir 180k,
  wall 200k, nature 500k (instanced), water 60k, bifrost 80k, yggdrasil 300k, isles 350k,
  clouds/storm: a few big shader meshes.
- Use `THREE.InstancedMesh` for repeated vegetation and props (with a `surf` attribute on the
  geometry: `geo.setAttribute('surf', new THREE.Float32BufferAttribute(...))`; `worldMaterial`
  supports instancing). Merge everything else through builders.
- Build time: ≤ ~1.5 s per module on this machine. No per-frame allocations.

## Verifying your work (mandatory)
The Vite dev server runs at http://127.0.0.1:5173/ (do **not** start or stop it; if it is down, start it
with `npm run dev` in the background). The screenshot tool renders named views headlessly and prints
stats plus console errors:

```
node scripts/shot.mjs --views myView,otherView --out shots/<you> --extra "&only=terrain,clouds,<yourmodule>"
```

- `--extra` takes URL params: `&only=a,b` builds only those modules (fast), `&time=night|dawn`,
  `&quality=high|medium|low`, `&fly` (debug free camera), `&test=name` (dev harness).
- Then **look at the JPGs with the Read tool** and iterate on proportions, silhouettes, colours and
  lighting until it looks genuinely impressive from far, mid and near distances. Check for console
  errors, z-fighting, holes, inverted faces (black or missing faces) and floating objects.
- Stats show fps, draw calls and triangles for that view.
- `src/dev/<name>-test.js` exporting `async setup({ THREE, scene, camera, renderer, ctx, post, input, U, lights, events, store, R }) → { update(dt, time) }`
  becomes available as `&test=<name>`. Use it for character, FX and UI harnesses.

## Ownership rules (parallel agents)
- Only create or edit files you own (listed in your task). **Never** edit shared files: `layout.js`,
  `builder.js`, `collision.js`, `anchors.js`, `index.js`, `materials.js`, `glsl.js`, `uniforms.js`,
  `sky.js`, `post.js`, `renderer.js`, `lighting.js`, `main.js`, `core/*`, `player/state.js`,
  `game/state.js`, other agents' modules, `package.json`.
- If you need something from a shared file, implement it locally in your own file, or describe the
  request in your final report.
- Do not install packages. Do not commit to git. Do not touch the dev server process.

## Game state contracts (character, FX, audio, UI, objectives)
- `src/player/state.js` → `player`: the simulation state, written by the physics every 1/60 s tick and
  read by everyone else. Key fields: `pos`, `renderPos` (interpolated; use this for visuals), `vel`,
  `speed`, `flatSpeed`, `facing`, `lookYaw`, `lookPitch`, `mode` (`'ground'|'air'|'swing'|'fly'|'glide'|'dive'|'zip'|'slam'|'wall'`),
  `modeTime`, `grounded`, `altitude`, `move`, `anchor` (Vector3 or null), `hand` ('L'|'R'),
  `swingPhase`, `release`, `casting`, `castTarget`, `flying`, `boosting`, `diving`, `gliding`, `flyBlend`,
  `bank`, `zipTarget`, `storm`/`stormMax`/`stormLocked`, `flow`, `slamCharge`, `hammerOut`, `hammerPos`,
  `airTime`, `landImpact`, `frozen`, `warps` (bumped by every teleport, so views snap rather than tween).
- `src/game/state.js` → `game`: `screen` (`'title'|'play'|'pause'|'map'|'results'`; the player is frozen
  and the pointer released on every screen but `play`), `trial`, `trials`, `collect`, `saga`, `markers`,
  `objective`, `hudVisible`, `actions` (start, resume, pause, respawn, openMap, setTime, setSetting,
  startTrial, quitTrial, quitToTitle, resetProgress).
- `src/core/input.js` → `input.menuMode` is set by game.js whenever the screen is not `play`: the D-pad then
  navigates menus instead of acting as time of day / respawn.
- `src/core/events.js` → `events.on(name, fn)` / `events.emit(name, data)`. Gameplay events:

  | event | data | emitted by |
  |---|---|---|
  | `cast` | `{ from, to }` hammer thrown toward an anchor | physics |
  | `castFail` | `{ pos }` swing held for 0.3 s with nothing hookable (audio clicks) | physics |
  | `attach` | `{ anchor, normal, hand, speed }` | physics |
  | `release` | `{ quality 0..1, grade, speed, vel, manual }` | physics |
  | `perfect` | `{ speed }` (a perfect release) | physics |
  | `jump` | `{ pos, blast?, slam?, grip? }`; no flag = ground jump (dust); `blast` bolt leap, `slam` slam jump, `grip` wall hop | physics |
  | `land` | `{ pos, speed, hard }` | physics |
  | `slam` | `{ pos, power 0..1 }` ground pound after a dive | physics |
  | `bonk` | `{ pos, speed }` wall impact above 30 m/s (airborne hits also scramble Thor up the wall) | physics |
  | `flyStart` / `flyStop` / `boostStop` / `diveStart` / `diveStop` / `glideStart` | `{ pos }` | physics |
  | `boostStart` | `{ pos, speed }` | physics |
  | `zip` | `{ from, to, point }` hammer yank | physics |
  | `zipArrive` | `{ pos }` yank finished | physics |
  | `hammerCatch` | `{ pos, side 'L'\|'R', power 0.6..1 }` the thrown hammer arcs back into a fist (fx sparks, audio 'catch' smack) | thor (view) |
  | `bolt` | `{ from, to, hit, normal }` lightning strike (F) | physics |
  | `boltFail` | `{}` F pressed with too little storm | physics |
  | `nearMiss` | `{ pos, dist, speed }` skimming a surface fast | physics |
  | `stormEmpty` | `{}` | physics |
  | `stormRestored` / `stormFull` | `{ reason }` | player api |
  | `shake` | `{ amount 0..1, duration }` camera shake request; one emitter per event (slam: fx, power-scaled) | anyone |
  | `respawn` | `{ pos }` | physics |
  | `ring` | `{ index, total, split, delta, pos }` | trials |
  | `trialCountdown` | `{ n, id }` 3, 2, 1, 0 (0 coincides with `trialStart`) | trials |
  | `trialStart` / `trialFinish` | `{ id, name, time, medal, best, newBest }` | trials |
  | `apple` | `{ id, count, total, pos }` | collectibles |
  | `rune` | `{ id, count, total, title, verse, lines, pos }` | collectibles |
  | `beacon` | `{ id, count, total, by, pos }` | collectibles |
  | `saga` | `{ name, points, combo, multiplier }` trick scored | saga |
  | `toast` | `{ title, text, kind }` UI message | anyone |
  | `time` | `{ name }` time of day changed | game |
  | `screen` | `{ screen }` menu screen changed (game and ui both emit) | game, ui |
  | `uiClick` / `uiHover` | none | ui |
  | `device` | `'kbm'|'pad'|'touch'` | input |
  | `input` / `key` | action name / key code | input |
  | `lock` / `unlock` / `lockerror` | none, pointer lock state | input |
  | `stick` | `{ active, ox, oy, x, y }` touch stick | input |

- Input: `src/core/input.js` (`Input`): `down(action)`, `take(action)` (latched press),
  `move {x, y}`, `consumeLook(dt)`, `bindTouchButton(el, action)`, `device`. Actions: `swing jump dive
  boost zip bolt reset pause mute hud time map confirm back`.
  Default keys: WASD move; mouse look; **LMB/E** swing (hold); **Space** jump, and hold in the air to fly;
  **Shift** boost; **C/Ctrl** dive (slam on impact); **RMB/Q** hammer zip; **F/MMB** lightning bolt;
  **R** respawn; **Esc/P** pause; **M** mute; **N** time of day; **H** hide HUD; **Tab** map.
  Gamepad: RT/RB swing, A jump/fly, LT/L3 boost, B dive, X zip, Y bolt, Start pause, Back map, D-pad down respawn.
- Storage: `src/core/storage.js` `store.get(key, fallback)` / `store.set(key, value)` (keys are auto-prefixed `thor-`).

## Game design summary (for everyone)
- **Swing** (hold LMB): Mjölnir is thrown, hooks the best anchor ahead (scored like swing city: ideal
  distance grows with speed, prefers high anchors, steep lines, alternating hands, never the same one
  twice). Releasing at the right point in the arc gives a graded release (perfect/great/good) with a
  speed bonus and storm charge.
- **Fly** (hold Space in the air): powered flight drains the **storm meter**; Shift boosts (faster
  drain). Stop steering and Thor settles into a cheap hover. Lightning (F) costs 25. Empty meter →
  glide only, until it recovers to 15%. A level glide sinks gently at ~30 m/s; it never climbs for free.
- **Walls**: a hard airborne hit (swing, air, glide, fly) turns part of the lost speed into a scramble
  up the face, so a crash costs momentum but never leaves Thor dead against the stone.
- **Recharge** by playing well: perfect releases (+14, great +8, good +3), swinging (+2..6/s with speed),
  resting on the ground (+7/s after a beat), skimming close to surfaces at speed (+6..12/s), fast dives
  (+5/s), the charged cloud sea (+22/s), storm clouds, rune rings, golden apples, slams (+10).
- **Dive** (C): fold and plummet, ~2× gravity, terminal ~110 m/s; hitting the ground = **slam**
  (shockwave, lightning burst).
- **Zip** (RMB/Q): yank yourself toward a surface ahead (2 charges, 0.3 s).
- **Altitude**: soft ceiling ~900 m (storm drains twice as fast), hard ceiling 2300 m.
- **Objectives**: 5 Trials (rune-ring races with medals), 30 Golden Apples of Iðunn, 9 Beacons to
  light with lightning, 12 Runestones with original verses, Saga style score for chained moves.
