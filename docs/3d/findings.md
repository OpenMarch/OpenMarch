# 3D View Findings

Measurements and human verdicts. Append-only, grouped by heading.

Entry template:

```markdown
### YYYY-MM-DD · <owner> · P5.1

- Result: (against the budget)
- Machine and commit:
- Fixture and command:
```

## Performance

Budgets are in [design.md](design.md) §9.

### 2026-10-04 · 3d-worker (3d/p5-perf) · P5.1

- Result (against the budget):
  - **Draw calls: met.** At most 32 in any kit (budget 300), counted with `renderer.info.render.calls`, shadow pass included, with crowd and 300 performers. High / low: hs 32 / 21, bighs 28 / 28, college 23 / 23, pro 22 / 22, gym 22 / 19, blank 5 / 4. Bighs, college and pro open at night or roof closed, where the sun casts no shadows, so `low` saves no calls there.
  - **Triangles** (high / low): hs 77k / 39k, bighs 97k / 61k, college 215k / 123k, pro 485k / 277k, gym 65k / 33k, blank 49k / 25k. The crowd is most of it (12 triangles a person; pro seats 34,664 people, 17,315 in `low`). The 300 performers are 24k triangles, doubled while they cast shadows.
  - **Kit build: met.** Median of 5 in the real window, CPU only (first run in brackets): kit hs 1.6 (2.1) ms, bighs 3.0, college 3.0 (4.4), pro 21 (48), gym 24 (30), blank 0.2. Crowd: hs 1.9, bighs 3.2, college 9.7, pro 19, gym 1.1 ms. Field surface: 68–116 ms per kit, the biggest build cost. Environment: under 1 ms. Pro with crowd and field is about 150 ms on the first build (budget 400 ms).
  - **CPU per frame: well under budget.** While playing with 300 performers, all `useFrame` callbacks together took 0.13–0.42 ms a frame, and `renderer.render` took 0.4–1.4 ms of main-thread time. Allocation-free `positionAtInto` for 300 performers: 37 µs a frame, against 54 µs for `positionAt` (a Node benchmark over 20,000 frames). `scene.updateMatrixWorld` costs 1–13 µs a frame per kit (3–58 objects), so freezing matrices isn't worth doing.
  - **60 fps on an integrated GPU: not measured.** This machine has no GPU. Under SwiftShader at 1280 × 683 the window draws 1–11 fps: pro 1.4 fps high and 1.2 low, hs 4.8 and 7.7, blank 7.3 and 11.3, all while playing. These numbers are GPU-bound software rasterization, not representative. The fallback check stays open for V6 on real hardware.
  - **Fallback: works.** On SwiftShader the window logged `3D View: below 30 fps for 3 s; switched to low quality (no shadows, half crowd).` once, 6.1 s after opening (3 s of slow frames after load), and stayed `low`.
  - **Kit swap hitch:** the longest frame after a venue change was 0.9–3.7 s under SwiftShader, mostly first-use shader compilation and the field surface. Not representative either; re-check on real hardware.
- Machine and commit: AMD Ryzen 5 3600 <!-- cspell:ignore Ryzen --> (6 cores, 12 threads), 7 GB RAM, Debian 13, no GPU. Electron on SwiftShader (ANGLE) in Docker plus Xvfb (`~/om-capture` toolkit). Branch `3d/p5-perf` on `3d-async` `da4782c2`, with a temporary measurement hook (`window.__view3dDebug`) that was not committed.
- Fixture and command: a 300-marcher, 7-page show built from `src/test/mock-data/marchers-and-pages.sql` (pages and beats kept; marchers replaced by a 25 × 12 block that turns and shifts every page). The 3D window was 1280 × 720 and the editor 640 × 1080. For each kit at its default lighting with crowd on: `setQuality("high")`, then 3 s paused and 4 s playing, and the same at `low`. Build times came from calling the kit, crowd, field and environment builders five times inside the window. The scenario and run folders are listed in the P5.1 pull request.

### 2026-10-08 · trevor (3d/p7-instruments) · instruments PR 1

- Bake with holds (`bakeForBodies`, node, Apple Silicon laptop, CPU only): 40 clips
  × 1 hold 2.1 MB in 29 ms (texture 92 × 1420); × 2 holds 6.0 MB in 37 ms
  (184 × 2048); × 4 holds (none, brass, trombone, contra) 9.0 MB in 63 ms
  (276 × 2048). Rows wrap into 2048-row columns, so a fourth hold widens the
  texture rather than failing. The ceiling at the spec's scale (every clip of
  3 height classes, 915 rows): 48 MB alone, 94 MB × 2 holds, 187 MB × 4 holds
  (a 5704 × 2048 float texture). Rows scale as clips × holds; a show pays only
  for the clips it plans, so a long show with many step sizes and directions,
  three classes and three brass families can climb well past 9 MB. The 64 MB
  concern in `instruments.md` §8 is not settled by the typical figure.
- Horn geometry: trumpet, mellophone, baritone and euphonium 576 triangles
  each, trombone 456, bass trombone 488, contra 596 (the `brass.test.ts`
  budget check), so 150 brass add about 85 k triangles.
- Frame time on real hardware and the visual check of each hold against the
  reference photos: not done in this pass; no GPU or browser was reachable
  from the session. The owner checks the web preview's Horn state picker.

### 2026-10-08 · trevor (3d/p7-instruments) · instruments PR 1, detail pass

- Horns retraced from the reference photos at two detail levels
  (`brass.test.ts` pins 8,000–12,000 high and 1,500–3,500 low): trumpet
  9,484 / 1,934; mellophone, baritone and euphonium 10,436 / 2,126 each;
  trombone 8,256 / 1,632; bass trombone 8,544 / 1,704; contra 8,084 / 1,830.
  150 brass at high add about 1.5 M triangles in instanced draws.
- Draw calls: one body mesh per (body type, look) group plus one horn mesh per
  brass group, so a band with four brass sections over seven body types adds
  up to 28 draw calls at high and up to 4 at low (one group per look there).
- The horn material is a smooth metallic `MeshStandardMaterial` (metalness 1,
  roughness 0.25, vertex colors) under the same bake; the scene now has a
  PMREM environment map from the preset's sky at intensity 0.6, which every
  glossy surface sees.
- Bake cost unchanged from the first pass (holds only; the horn adds no rows).
- Frame time on real hardware and the look of each horn and hold in the
  renderer: left to the owner; no GPU or browser in the session. Wireframe
  side views were checked against the photos for silhouette only.

### 2026-10-09 · trevor (3d/p7-instruments) · woodwinds, battery and guard

- Triangles per model (`triangleCount`, high / low):

| Model           | High  | Low   |
| --------------- | ----- | ----- |
| piccolo         | 4,128 | 1,688 |
| flute           | 4,752 | 1,936 |
| clarinet        | 9,168 | 2,352 |
| bassClarinet    | 6,624 | 2,016 |
| sopranoSax      | 4,704 | 1,652 |
| altoSax         | 6,720 | 2,280 |
| tenorSax        | 7,344 | 2,404 |
| bariSax         | 8,976 | 2,672 |
| snare           | 6,152 | 1,660 |
| tenors          | 9,904 | 2,616 |
| cymbals         | 7,424 | 1,200 |
| bass 18 in      | 6,728 | 1,900 |
| bass 32 in      | 6,728 | 1,900 |
| flag6           | 4,736 | 288   |
| swingFlag       | 4,736 | 288   |
| doubleSwingFlag | 9,472 | 576   |
| rifle           | 4,480 | 1,308 |
| sabre           | 7,264 | 684   |

Every woodwind and battery model sits inside the 4,000–12,000 / 1,000–3,500
budgets. The flags are lighter at low (288 for one silk, 576 for the pair):
a flat silk needs few cells, and `guard.test.ts` pins their own budgets.

- Render check in the built Electron app, the demo show (piccolos, alto and
  tenor saxes, snares, tenors, cymbals, color guard, rifles; no bass drums,
  so the bass was checked by its tests only), horns up and carry, from the
  front row, the podium, the end zone and zoomed free views.
- Before tuning: the snare sticks crossed right in front of the body and ran
  past the drum's front rim; the tenor sticks crossed in an X over the middle
  drums; the piccolo's right hand floated in the air past the end of the
  short tube (it shared the flute's hold); the rifle's back swivel and the
  sling's end sat inside the stock. Cymbals, flags, rifles and saxes read
  right: plates vertical at the chest, poles vertical with the silk overhead,
  the rifle across the chest at port arms and vertical at the shoulder in
  carry, the sax on the right side with the bell by the hip.
- Changes: sticks now run through the fist a third of the way up and angle
  in and down, so the snare tips meet short of the front rim without crossing
  and each tenor stick reaches the head of one front drum; the piccolo has its
  own hold with the right hand 0.24 m along the tube; the flute's lip plate
  faces straight back at the lips (keys forward); the bass drum moves forward
  with its size (the back stays 0.2 m ahead of the hold's origin) and the
  bass hold raises the hands so one mallet length reaches the center of every
  head from 18 to 32 in; the sax and clarinet key rods follow the body's
  surface; the bari's neck runs out further so its body hangs as far in front
  of the chest as the alto's; the rifle's back swivel hangs from the stock's
  underside.
- After: the snare V and the tenor sticks sit over the heads, the piccolo's
  hands are on the tube, and nothing else changed for the worse. Not seen in
  the frames: the bass drum (not in the show) and the bari, clarinet and
  bass clarinet (not in the show).

### 2026-10-09 · trevor (3d/p7-instruments) · sax placement

- The shared sax hold mapped the bell side (instrument +X) to world
  (0.32, −0.25, −0.90), straight back into the body, with the keys facing
  the performer's left: the saxes sat center-left inside the torso.
  Lacquered vertices in the torso box (|x| < 0.17, y 0.85–1.35) behind
  z 0.11, before → after: alto up 341 → 0, carry 202 → 0; tenor up 148 → 0,
  carry 57 → 0; bari up 400 → 0, carry 347 → 0. Deepest z after: alto 0.140,
  tenor 0.227, bari 0.137 (chest front 0.12).
- The new hold runs the body 15 degrees out to the right hip with the keys
  forward and right, bell rim center at x −0.06 (alto), −0.12 (tenor),
  −0.07 (bari), opening tipped forward; mouthpiece at (0, 1.52, 0.13), and
  at eye level in carry. `saxPlacement.test.ts` pins all of it. One hold
  still covers alto, tenor and bari.
- Render check in the built Electron app with the second demo show (bass
  drums, bari saxes, clarinets, flutes), up and carry, front row and podium.
  Saxes: every one on the performer's right at the hip, bell in front of
  the tube, neck to the mouth, nothing through the body; the right hand
  sits beside the lower stack rather than on it. Bass drums: four visible
  at clearly different sizes, sideways on the chest and clear of it,
  mallets at the heads. Clarinets: down the center line from the mouth.
  Flutes: level at the lips, tube to the performer's right. Nothing passed
  through a body.

### 2026-10-09 · trevor (3d/p7-instruments) · P7.2 idle drawing, first slice

- Change: the canvas runs `frameloop="demand"`; `DrawWhenNeeded` draws while
  the show plays or the camera moves, and for a few seconds after input, a
  store change, a show edit, a resize or a visibility change. On battery
  (when "Save power on battery" is on) the frame rate caps at 30 and the
  pixel ratio drops to 1. Both behaviors have switches in View settings.
- Measured in the built Electron app on the owner's Mac (Apple Silicon),
  the Fall Show 2026 demo (lhb-daft-punk-pt2), high school venue, 5 s
  windows; WebGL draw calls counted by wrapping the draw functions, CPU from
  `app.getAppMetrics()` summed over every process:

  | Build  | Idle (paused, still camera) | Playing                  |
  | ------ | --------------------------- | ------------------------ |
  | Before | 15,088 draws/s, 5.6% CPU    | 9,464 draws/s, 18.6% CPU |
  | After  | 0 draws/s, 4.9% CPU         | 8,831 draws/s, 19.2% CPU |

- Reading: idle GPU work goes to zero, which is where a laptop spends most of
  a viewing session. The CPU sum barely moves because it is dominated by the
  editor window and main process, and it doesn't include GPU time; a battery
  drain figure needs a real-hardware energy reading (Activity Monitor's
  Energy Impact or `powermetrics`), still open. Playing is unchanged, as
  expected: the next slices are the frame-time work (instanced draw-call
  count, shadow cost) the brief lists.
- Checked for staleness: camera flies and a horn-state change after idle
  periods all drew (screenshots in the session scratchpad).

### 2026-10-09 · trevor (3d/p7-battery-impl) · P7.2 instrument draw cost and shadows

- Change: instruments draw from one shared set of instanced meshes per model
  (`hornSet.ts`) instead of one mesh per body row, with a high-detail mesh
  within 28 m of the camera and a low-detail mesh past 34 m (the gap keeps a
  marcher from flickering between the two). A still show rewrites the
  choice when the camera moves more than 0.5 m.
- Shadows: the sun's shadow camera is fixed on the field, so the shadow map
  now redraws only while the show plays and for 4 s after a kit, lighting,
  quality, show or clock change. A camera move alone skips it.
- Measured in the built Electron app, Fall Show 2026 demo, high school
  venue, High quality, playing:

  | Measure              | Before | After  |
  | -------------------- | ------ | ------ |
  | Draw calls per frame | 198    | 130    |
  | Triangles per frame  | 3.18 M | 1.12 M |
  | Instrument triangles | 2.66 M | 0.60 M |
  | Frame rate (rough)   | 38     | 49     |

- Shadow pass during an orbit: about 4 draw calls a frame saved (10 visible
  casters on this kit). Small here; larger on the pro kit, whose roof and
  bowl cast. Frame times drift with GPU clocking, so the counts are the
  reliable figures.
- Still open: body meshes are 86 draws (7 body types times looks), the next
  target, and a real energy reading on battery.

### 2026-10-09 · trevor (3d/p7-instruments) · bake only the rows marchers play

- Change: the clip bake took every planned clip times every hold in the show
  (11 holds on the Fall Show 2026 demo). It now bakes only the clip and hold
  pairs some marcher plays, plus attention per height class and hold.
- Measured in the built Electron app, console bake log, High quality, Fall
  Show 2026 (385 marchers):

  | Build             | Bake                                   |
  | ----------------- | -------------------------------------- |
  | Before prep steps | 350 clips × 11 holds, 208.0 MB, 1.75 s |
  | Prep steps added  | 438 clips × 11 holds, 295.4 MB, 2.41 s |
  | Rows played only  | 1,963 rows, 126.6 MB, 1.05 s           |

- Reading: the GPU bake texture is 39 percent smaller than before prep steps
  and bakes in 60 percent of the time, prep rows included. A copy of
  JackBrittAct1 bakes 1,639 rows, 123.6 MB, in 0.99 s.

### 2026-10-10 · trevor (3d/cue-layering-measure) · channel layering spike (performer-behavior §8.5)

<!-- cspell:ignore GLSL prebaked webgl texels rebakes rebake -->

- Change measured: a spike of performer-behavior.md §8.3, URL-gated, not
  for merge (`src/view3d/spike/layeringSpike.ts`). Each vertex composes
  Feet (today's attributes), Body (spine.003 and up) and Horn (shoulders
  to hands, and every instrument vertex) by a per-bone channel id. Body and
  Horn state (row, samples, counts, phase) comes from a float
  `DataTexture` read by `gl_InstanceID`. Body is re-anchored to the Feet
  waist, Horn to the Body chest. Variants: `layered` (anchors inverted in
  GLSL), `prebaked` (rows assumed baked anchor-relative, no inverse),
  `layered2` and `prebaked2` (§8.5's fallback: Feet plus Horn only). Body
  and Horn play the Feet row 0.25 and 0.5 counts ahead, so they read other
  texture rows. Check: with both offsets at 0, `layered` draws what `off`
  draws (20 of 1.99 M pixels differ by more than 8/255, all on blended
  step sizes, which the spike's Body and Horn rows don't blend).
- Method: the web preview (`?spikeLayer=…&spikeN=…`) in headless Chromium
  148, ANGLE Metal, 1920 × 1036 canvas at 1x, Fall Show 2026 demo,
  high school venue with its default crowd. `spikeN` takes the show's first
  300 performers, or repeats the 385 to reach 600. At 6 paused pages, 100
  frames rendered back to back and synced with `readPixels`, marchers
  shown and then hidden, 3 times; medians. CPU submit was 0.14–0.53 ms
  against 2.3–22.7 ms of wall time, so the wall time is GPU time.
  `EXT_disjoint_timer_query_webgl2` is exposed but unusable: back-to-back
  queries overlap on ANGLE Metal (a frame of 1.0 ms wall time read 28 ms).
  Two full rounds. Scripts: `view3d-web/spike/measure-layering.mjs` and
  `measure-bake.mjs`.
- Machine and commit: Apple M1 Pro (14-core GPU), macOS 26.6.2, on branch
  `3d/cue-layering-measure` (from `3d/cues-compile` `43f7dc3e`). **Intel
  Iris Xe was not measured: no such machine here.** A base M1 (8-core GPU)
  was not measured either.
- GPU ms per frame, whole frame (round 1 / round 2), and the change from `off`:

  | Tier, n   | off       | layered     | prebaked    | layered2    | prebaked2   |
  | --------- | --------- | ----------- | ----------- | ----------- | ----------- |
  | low, 300  | 2.59/2.29 | +2.57/+1.51 | +0.86/+0.96 | +0.10/+0.30 | −0.03/+0.27 |
  | low, 600  | 3.00/3.05 | +3.04/+2.80 | +3.84/+2.11 | +1.47/+1.21 | +1.40/+0.85 |
  | high, 300 | 4.69/4.43 | +7.41/+5.84 | +6.33/+5.56 | +2.64/+2.76 | +2.38/+1.91 |
  | high, 600 | 9.27/9.09 | +13.4/+13.5 | +13.5/+12.4 | +5.96/+6.61 | +4.18/+4.54 |

  The scene without marchers is 0.86–1.16 ms in every run. Vertices
  skinned per frame (`off`): low 300, 0.16 M body and 0.44 M instrument;
  high 300, 1.44 M and 0.44 M; high 600, 2.87 M and 0.76 M. Instrument
  vertices are all on Horn, so they pay the full composition; they are
  most of the cost at low.

- Bake, Fall Show 2026 (385 performers, high, 3 runs, CPU in the window):

  | Bake                                | Texture rows |  Width (of 4096) |    MB |        Time |
  | ----------------------------------- | -----------: | ---------------: | ----: | ----------: |
  | Today: 1,963 clip × hold rows       |       85,423 |            3,864 | 126.6 | 1.03–1.04 s |
  | Feet channel: 438 clips once        |       18,108 |              828 |  27.1 |  231–233 ms |
  | Horn channel: 10 holds, static rows |           20 | (fits the above) |  0.03 |  0.7–0.8 ms |

  Feet plus Horn is 18,128 rows, 9 columns of 92 texels, 828 wide. A
  4096 × 2048 texture holds 44 columns, 90,112 rows, so 71,984 rows (about
  2,400 counts of phrases at 30 samples a count) remain for Horn and Body
  rows. Body has no rows until cues exist. A Horn-only texture (8 arm bones
  plus 1 prop bone, 36 texels a row) would hold 231,424 rows; it isn't
  needed for this show.

- Result against §8.5:
  - **Layering adds at most 1 ms at 300, M1, full quality: fail.** +5.8
    to +7.4 ms (`layered`), +5.6 to +6.3 (`prebaked`). The fallback, Feet
    plus one upper-body channel, fails too: +2.6 to +2.8 (`layered2`), +1.9
    to +2.4 (`prebaked2`). On the low tier only the two-channel variants
    stay under 1 ms at 300.
  - **60 fps at 1080p with 300 in `pro` on an integrated GPU:
    inconclusive.** Measured on the high school kit, not `pro`, and on an
    M1 Pro, not an M1 or an Iris Xe. The layered frame at 300 is 10–12 ms
    of GPU here.
  - **Bake inside 4096 × 2048: pass.** 828 texels wide, against 3,864
    today. Horn needs no texture of its own.
  - **Full show bake under 1.5 s: pass** (0.23 s, against 1.04 s today).
  - **Cue edit rebakes the touched channel in under 100 ms: pass for Horn**
    (0.7 ms, static rows only; phrase rows don't exist yet).
    **Inconclusive for Feet:** its whole channel takes 0.23 s, and a
    rebake of only the touched rows wasn't built.
- Reading: composing per vertex costs too much because every skinned
  vertex fetches and multiplies the anchors, and instruments put 0.4–0.8 M
  vertices on Horn. Per-channel baking is a clear win and keeps its place.
  Step 6 shouldn't build per-vertex composition as specified. An
  unmeasured option: compose once per instance and bone per frame (a pass
  writing 23 matrices per performer into a float target), so skinning
  reads one matrix per influence. That needs its own spike before the
  owner picks it over the fallback.

### 2026-10-16 · trevor (3d/p7-unlit-lights) · where the GPU frame goes (P7.2)

- Result: **unlit lights were a third of the GPU frame.** Hiding a light while
  its intensity is 0 cuts the frame from 13.87 to 9.72 ms at high (−30%) and
  2.42 to 1.81 ms at low (−25%), by day, with identical pixels.
- Breakdown, high, by switching one part off at a time (GPU ms a frame, two
  fresh pages each): whole frame 14.3; no marchers 6.8 (marchers ≈ 7.5); no
  light-pole spots 9.3 (≈ 5); no shadows 13.3 (the shadow map isn't redrawn
  while the camera orbits); crowd and stands under 1; 1x pixel ratio 7–10;
  empty scene 1.4. The marchers are 1.19M of 1.22M triangles.
- Cause: by day the four pole spots have intensity 0 but stay visible, and
  three.js shades every visible light for every pixel whatever its
  intensity. The pro roof spots, gym show spots and the night sun did the
  same. `setLightIntensity` (environment/lighting.ts) now sets the intensity
  and hides the light at 0.
- Cost: each preset now lights the scene with its own set of lights, so its
  shaders differ. Compiled on the switch, the first change to night froze
  the window for 1.46 s (before: 0.14 s). `warmLighting.ts` compiles the
  kit's other presets in the background with `compileAsync` once the scene
  stops adding shaders (38 ms, 13 ms of it on the main thread); the first
  switch to night is now 50 ms. It runs only with
  `KHR_parallel_shader_compile`; without it the compile would block, so the
  switch pays instead.
- Software WebGL: under SwiftShader the 3D View draws the whole scene on the
  CPU. The window probes WebGL with the field's `probeWebGL()` before the
  scene mounts (`failIfMajorPerformanceCaveat` doesn't catch SwiftShader in
  Chromium 148, so the probe reads the renderer name) and, on a software
  renderer, draws at Low whatever the quality choice and shows a notice that
  it will be slow, like the 2D field (ui.md UI-9). A first version refused
  to draw there, with a Settings switch to draw anyway; the owner chose
  degrading instead (2026-10-18), so the switch is gone.
- Settings: the per-computer choices moved out of the 3D View's panel into
  the app's Settings window (3D View section): quality, a new Resolution
  (Sharp 2x, Balanced 1.5x, Fast 1x) and the two power switches. The
  windows share local storage, and the 3D window applies a change as it is
  saved. The web preview, which has no Settings window, keeps Quality and
  Resolution in its panel. Resolution at high, same fixture, GPU ms a frame:
  Sharp 10.0, Balanced 7.15 (−29%), Fast 5.35 (−47%).
- Machine and fixture: Apple M1 Pro, web preview in headless Chromium 148
  (ANGLE Metal, no frame cap), 1400 × 900 at DPR 2 (2800 × 1713 canvas), LHB
  demo (385 marchers), hs kit by day, Podium camera, 3 s orbit drag, GPU time
  from `EXT_disjoint_timer_query_webgl2` medians, three alternating rounds
  of a fresh page each. The before numbers hold the unlit lights visible in
  the same build, which is what the old code did. A temporary hook exposed
  the renderer; it was not committed.
- Parity: day before against after, 0 of 1.2M pixels differ by more than 1.
  Night and dusk turn the right lights on (checked through the settings
  panel). Idle: 0 frames drawn in 5 s once settled.
- Not run: the GPU benchmark harness, an energy reading on battery, an
  integrated GPU, Electron end to end.
- Next: the marchers are now most of the frame (≈ 7.5 of 9.7 ms at high),
  mostly fill at DPR 2.

### 2026-10-11 · trevor (3d/cue-compose-pass) · compose once per frame (performer-behavior §8.5)

<!-- cspell:ignore GLSL texel texels readPixels lerping -->

- Change measured: the option the layering spike above left open. Each
  performer's 23 bones plus one prop bone get their final skinning
  matrices once per frame, in an RGBA32F texture of 96 texels per
  performer (42 performers a row, 4032 wide). Bodies and instruments skin
  from it with one matrix (4 fetches) per influence, and an `aSlot`
  attribute maps each instance to its performer. The composition is the
  `layered` one: Feet with today's step-size blend and leg turn, Body
  (spine.003 and up) re-anchored to the Feet waist, Horn (shoulders to
  hands) re-anchored to the Body chest, inverses included, the leg turn
  applied per bone after composing. Two ways to fill the texture
  (`src/view3d/spike/composeSpike.ts`, URL-gated, not for merge):
  `compose-gpu`, a render-to-texture pass with one fragment per
  (performer, bone, matrix column) into a float target
  (`EXT_color_buffer_float` is exposed here); and `compose-cpu`, the same
  composition in JavaScript from the bake's array, then three's
  `texSubImage2D` upload every frame. Channel state (Feet, turn, Body,
  Horn) is in a per-performer float texture written only when a clip
  changes. Body and Horn play the Feet row 0.25 and 0.5 counts ahead, as
  before.
- Method: the same as the layering spike above (web preview, headless
  Chromium, ANGLE Metal, 1920 × 1036 canvas at 1x, Fall Show 2026 demo,
  6 paused pages, 100 frames back to back synced with `readPixels`,
  marchers shown and then hidden, 3 times, medians, two full rounds; timer
  queries not used). With the marchers hidden the composition is skipped
  too, so its cost is inside the marchers' share. `off` was measured again
  in the same runs. Scripts: `view3d-web/spike/measure-layering.mjs` with
  `SPIKE_LAYERS=off,compose-gpu,compose-cpu SPIKE_LOOP=100`, and
  `check-compose.mjs`.
- Machine and commit: Apple M1 Pro (14-core GPU), on branch
  `3d/cue-compose-pass` (from `3d/cue-layering-measure` `d01c7863`).
  **A base M1, Intel Iris Xe and the `pro` kit were not measured.**
- GPU ms per frame, whole frame (round 1 / round 2), and the change from
  `off`:

  | Tier, n   | off       | compose-gpu | compose-cpu |
  | --------- | --------- | ----------- | ----------- |
  | low, 300  | 2.08/2.16 | −0.21/−0.19 | −0.37/−0.38 |
  | low, 600  | 3.06/2.88 | −0.11/−0.34 | −0.64/−0.43 |
  | high, 300 | 4.52/4.71 | −0.94/−1.21 | −1.65/−0.84 |
  | high, 600 | 9.50/9.24 | −3.89/−3.36 | −4.85/−4.19 |

  The scene without marchers is 0.86–1.31 ms in every run. Both variants
  are cheaper than today's skinning, not dearer: today each influence
  reads two sample rows (8 fetches, 16 when blended) and sums by turn
  class per vertex; composed, it reads 4. At high, 600, that drops 3.6 M
  skinned vertices from 8.1–8.4 ms of marchers to 3.6–4.7.

- CPU, per frame, in the window's main thread: `compose-cpu` composes in
  0.76–0.81 ms at 300 and 1.48–1.53 ms at 600 (medians of the 6 pages,
  both rounds and both tiers), and the upload call returns in 0.02–0.03
  ms. It uploads 516 KB a frame at 300 and 968 KB at 600 (whole texture
  rows); the copy itself runs in the GPU process and isn't timed apart.
  `compose-gpu` costs 0.005–0.01 ms to submit its pass. CPU submit per
  frame: 0.97–1.11 ms (`compose-cpu`, 300), 1.76–1.92 (600), against 0.14–0.35
  for `off` and `compose-gpu`; the wall time stayed above it, so the
  frames were still GPU-bound.
- Correctness: with both offsets at 0, against `off` (`compare-shots.mjs`):
  6–7 of 1.99 M pixels differ by more than 8/255 at high 300, 11–24 at low
  300, 10–25 at high 600, the same order as the `layered` check (20),
  which was traced to blended step sizes whose Body and Horn rows aren't
  blended (not traced again here). With the default offsets, the GPU pass read back against the
  CPU composition, at 4 pages and 12 clock values each, differs by at most
  1.5e-5 in any matrix entry (entries up to 2.5).
- Result against §8.5:
  - **Layering adds at most 1 ms at 300, M1, full quality: pass on an M1
    Pro**, both variants: the frame is 0.8–1.7 ms cheaper than today, with
    three channels and the full re-anchoring. A base M1 wasn't measured.
  - **600 and the low tier: pass**, cheaper than today in every
    configuration.
  - **60 fps at 1080p with 300 in `pro` on an integrated GPU:
    inconclusive.** The high school kit, not `pro`, and an M1 Pro. The
    composed frame at high 300 is 2.9–3.9 ms of GPU here, against 4.5–4.7
    today.
  - **Per-frame CPU (no budget in §8.5):** `compose-cpu` puts 0.8 ms at 300
    and 1.5 ms at 600 on the main thread on the fastest target, plus a
    0.5–1 MB upload each frame while playing. `compose-gpu` puts nothing.
  - Bake budgets: unchanged from the entry above (this spike doesn't
    change the bake).
- Reading: composing once per frame removes the GPU objection to §8.3.
  The cost moves from every vertex to 96 texels per performer, and the
  skinning gets cheaper because it reads one matrix instead of lerping
  two rows. Prefer `compose-gpu` for step 6: same or close GPU numbers,
  no main-thread work, no per-frame upload (the battery concern in
  `10-runtime-layering.md`), and it scales with fragments, not
  JavaScript. `compose-cpu`'s whole frame was 0.1–1 ms shorter in 7 of
  8 runs (0.37 ms longer in one), but its CPU time doubles with performers and isn't measured on a slow CPU.
  Not covered: the pass's own GPU time apart from the frame, a base M1,
  Iris Xe, `pro`, the shadow pass (still unpatched), and a parity test of
  the composed pose against a mixer-layered one.

### 2026-10-16 · trevor (3d/body-look-key) · body draw calls (P7.2)

- Result: 129 draw calls a frame become 57 at high and 42 become 30 at
  low; frame time is within noise at high and 1% to 2% better at low.
- Change: body meshes group by what the uniform draws on the body
  (`bodyKey`), not by the whole look. Looks that differed only in what they
  carry, how they hold it, its fill color or finish each had their own
  body mesh and material; they now share one.
- Machine and fixture: M1 Pro, the 3D web preview (`view3d-web`, Chromium
  on Metal, 1400 × 900 at device pixel ratio 2), LHB '26 Daft Punk demo
  (385 marchers), high school venue, Podium camera, a 5 s orbit drag.
  `timeline/main` and the branch ran on two dev servers and the runs
  alternated, 3 to 4 each. Draws counted by wrapping the WebGL draw calls;
  GPU time from `EXT_disjoint_timer_query_webgl2` around each frame; CPU
  from DevTools `TaskDuration`. The preview needed #277's `sqlReadBatch`
  host fix to place any marchers.

  | Build                         | Draws a frame | GPU p50 (ms) | Frames in 5 s  |
  | ----------------------------- | ------------- | ------------ | -------------- |
  | `timeline/main`, high         | 129           | 14.1 to 14.6 | 645 to 659     |
  | `bodyKey` grouping, high      | 57            | 14.4 to 14.8 | 645 to 654     |
  | Per-look texture (C4.3), high | 50            | 14.8 to 15.3 | 602 to 633     |
  | `timeline/main`, low          | 42            | 2.43 to 2.46 | 2,427 to 2,460 |
  | `bodyKey` grouping, low       | 30            | 2.39 to 2.40 | 2,474 to 2,477 |
  | Per-look texture (C4.3), low  | 29            | 2.50 to 2.55 | 2,288 to 2,314 |

  The texture's low rows come from an earlier session, where
  `timeline/main` read 2.47 to 2.48 ms and 2,360 to 2,374 frames. High is
  capped near the display's 120 Hz; low isn't, so its frame counts are the
  throughput.

- Reading: cutting body draws doesn't buy frame time on this machine. The
  frame is GPU-bound: a CPU profile of the orbit spends 35% in
  `uniformMatrix4fv` and 18% in `drawElementsInstanced`, which is the main
  thread waiting on a full command buffer, and under 1% in three.js's own
  JavaScript. `bodyKey` grouping is kept: it takes 72 draws a frame off
  the bodies at high, is
  within noise at high and about 1% to 2% faster at low, and may help more
  on drivers with heavier per-draw overhead (untested).
- C4.3's per-look texture (one material, one body mesh per body type,
  every look a row of a float texture read with `texelFetch`) met its draw
  goal, 16 looks in the calls of one, with pixel parity, but cost 4% to 6%
  more GPU time than per-look materials. Replacing the fetches with
  constants made it 6% faster than `timeline/main`, so the cost is the
  per-fragment fetch and the branches on a per-instance style, not the
  hidden shako triangles (an inference: their cost wasn't measured on its
  own, so C4.3's done-when stays open). Fetching lazily and reading the option texels once
  per fragment only narrowed it. Parked on the local branch
  `3d/look-texture-spike`; it is worth another look only if custom uniforms
  (C5) make shows with many looks common.
- Parity: the four camera views at high and low against `timeline/main`
  differ on at most 69 of 1.2 M pixels (0.006%), all on edges where a horn
  meets a face, from the new draw order.
- Not run: the GPU benchmark harness (`task/gpu-benchmark`, not on
  `main`); the timings are the web preview's. A real energy reading on
  battery is still open.
- Next for battery: find what the GPU spends 14 ms on at high (turf,
  shadows, crowd, body fill), by toggling each; draw calls aren't it.

### 2026-10-11 · trevor (3d/cue-layering) · step 6, the layered renderer

<!-- cspell:ignore readPixels -->

- Change measured: performer-behavior.md section 8.3 built for the window
  (`src/view3d/render/`): the per-channel bake (Feet clips once, each hold
  once as a Horn row, transitions as baked rows, a prop bone on every row),
  the channel state texture, and the GPU compose pass that bodies and
  instruments skin from, one matrix per influence. Instruments ride the
  prop bone. Against `3d/cue-planner` (`b41f94a6`): the same code built
  before step 6.
- Method: the compose spike's (above), both builds as static sites
  (`view3d-web:build`), each with the spike's harness cut down and never
  committed (a performer-count override and the back-to-back frame loop;
  in the new build each frame runs the compose pass first). Fall Show 2026
  demo, headless Chromium, ANGLE Metal, 1920 × 1036 canvas at 1x, 6 paused
  pages, 100 frames synced with `readPixels`, marchers shown then hidden, 3
  times, medians, two rounds. Apple M1 Pro. **A base M1, Intel Iris Xe and
  the `pro` kit were not measured.**
- GPU ms per frame, whole frame (round 1 / round 2):

  | Tier, n   | before    | step 6    | change      | spike `compose-gpu` |
  | --------- | --------- | --------- | ----------- | ------------------- |
  | low, 300  | 2.24/2.15 | 1.89/1.86 | −0.36/−0.29 | −0.21/−0.19         |
  | low, 600  | 3.07/3.03 | 2.93/2.63 | −0.14/−0.40 | −0.11/−0.34         |
  | high, 300 | 4.57/4.61 | 3.61/3.63 | −0.97/−0.99 | −0.94/−1.21         |
  | high, 600 | 9.39/9.40 | 5.64/6.42 | −3.75/−2.98 | −3.89/−3.36         |

  The scene without marchers is 0.93–1.18 ms in every run; CPU submit
  0.13–0.32 ms, unchanged.

- Bake, whole show (385 performers, high): before, 1,951 rows of 427 clips
  × 11 holds, 126.6 MB, 1.01 s; step 6, 437 rows (17,587 Feet texture rows,
  20 Horn), 864 texels wide, 28.3 MB, 0.19 s. Low: 173 rows, 384 wide,
  12.6 MB, 0.08 s. A horns-down cue on the band adds 5 hold and 5
  transition rows (165 texture rows).
- Correctness: the default show drawn by both builds at the same paused
  page (page 2, Press box), compared with the spike's `compare-shots.mjs`
  method: 47 of 2,073,600 pixels differ by more than 8/255 at high and 47
  at low, single pixels on silhouette edges, no cluster over 5 pixels. The
  GPU pass read back against `composeMath.ts` at the same clock differs by
  at most 4.8e-7 in any matrix entry (entries up to 2.5). Forcing the CPU
  fallback draws 16 pixels apart from the GPU pass. Unit tests compare the
  composed hold row against om-pose's own bake of the clip in that hold
  (at most 2e-5, turned and not).
- Horns-down cue, checked in the web preview from a close front-row view:
  horns up on the cue's first count, bells about halfway down at its
  middle (the baked transition row's prop bone is 48 of 90 degrees round
  there), and the brass carry hold on its count, bell to the ground with
  the mouthpiece at the face. Battery and guard, which the cue doesn't fit,
  are unchanged.
- Result against §8.5: layering costs nothing at 300 on an M1 Pro (the
  frame is about 1 ms cheaper at high); the bake fits 4096 wide with room
  to spare and takes 0.19 s. The integrated-GPU budget is still
  unmeasured.

### 2026-10-13 · trevor (3d/c4-silk) · C4.4, silk mesh and wave

- Change measured: silks drawn in their own instanced cloth mesh per tier
  with the stateless wave before skinning, against the flags' silks inside
  the instrument mesh (56 × 36 at high, 6 × 4 at low).
- Method: the web preview (`view3d-web:dev`) with a debug hook never
  committed, LHB '26 Daft Punk demo (40 Color Guard 6 ft flags), Press box,
  show clock pinned at 8.0 s (39 silks moving), headless Chromium, ANGLE
  Metal, Apple M1 Pro. `renderer.info` with the silk meshes shown and
  hidden; 100 frames synced with `readPixels` at 1920 × 1080, 3 rounds,
  medians. The `task/gpu-benchmark` harness is not on this branch and was
  not run.
- Draw calls: +1 with 40 silks (high 121 against 120, low 49 against 48),
  +1 with 72 swing silks and +1 with 144 double-swing silks: one call per
  tier in use, at most 2.
- Triangles: +7,680 for 40 silks on the 12 × 8 tier; the instrument mesh
  sheds the old silk grids.
- Frame time: high 5.75 against 5.68 ms (+0.07), low 3.29 against 3.03 ms
  (+0.26), within run-to-run noise of a few tenths.
- Scrubbing: the same count drawn after scrubbing away and back gives a
  byte-identical screenshot (high and low); unit tests check the same
  per-instance inputs and vertices after a scrub.
- Not measured: a base M1, Intel Iris Xe (C4.7). The swing silks were
  measured at the old 1.5 × 0.7 m size, before C4.11's 44 × 66 in cut; the
  grid's cell count, and so its triangles, doesn't depend on the size.

### 2026-11-27 · fix/3d-playback-sync-1377 · playback sync with the 2D field (fork #1377)

- Report: on a MacBook Air (M5) the 3D View "doesn't match" the 2D field
  during playback and performers don't move smoothly.
- Measured with `window.view3dPlaybackTest` (3D View) and
  `window.view3dEditorPlaybackTest` (editor), lined up by wall time, on the
  reporter's 171-performer field show, 12 s of Preview playback, built
  Electron app in Docker + Xvfb on an RTX 3060 Ti (ANGLE/Vulkan).
  - Clock: the 3D View's show time is 4 ms ahead of the editor's live audio
    time (median; -4 to +10 ms). The clock sync is fine.
    Correction (2026-12-28, #1338): both windows were freshly opened, and both
    sides were timed by the clock being checked, so this couldn't show the
    windows' clocks disagreeing.
  - Bodies: every frame, each body's root moves at its dot's speed (1.14 m/s
    at 8 to 5, 120 bpm), half a step ahead of the dot (0.29 m at 8 to 5,
    0.57 m at 16 to 5), as `STEP_AHEAD` intends. Roots don't move once per
    step; at a turn the body cuts the corner on the transition clip's root.
  - Frame rate: the performers take 0.8 ms CPU a frame (p90 1.1). This box
    drew both windows at about 16 fps (the editor alone at 24 fps), so it
    can't stand in for the Mac's frame rate.
- The reporter's own recordings, by frame differencing: a small indoor show
  drew the 3D View at 28 fps beside a 49 fps 2D field (the 30 fps battery
  cap); the 171-performer show drew both at about 20 fps.
- Change: the battery frame cap no longer applies while the show plays
  (`frameCapped(onBattery, playing)`); the quality fallback can then measure
  playback on battery too.

### 2026-11-28 · trevor (3d/perf-harness) · GPU bench harness and baseline (fork #1267)

<!-- cspell:ignore readPixels renderbuffers multisampled -->

- Change measured: none; this is the baseline for #1267's shadow, texture and
  lighting work, taken with the new harness `view3d-web/bench`
  (`pnpm run view3d-bench`; `--compare <ref or worktree>` runs base and
  branch alternately in one lock hold). Results:
  `view3d-web/bench/results/baseline-2026-11-28-336a2375/` (`summary.md`,
  `results.json`, `sheet.jpg`).
- Method: the web preview's bench page, production build, headless Chromium
  156 on ANGLE Metal (the run fails on a software renderer). The demo's band
  repeated to 300 performers, paused halfway through page 6's move with the
  actual step pose. Canvas 1920 × 1080 CSS px at 1x and 2x. Three fresh-page
  rounds; per camera 1.5 s of warm-up frames, then 5 batches of each timing,
  alternating; frames drawn with React Three Fiber's `advance`. Two timings,
  as in the 2026-10-10 spike but extended:
  - _back to back_: 60 frames, one 1-pixel `readPixels` at the end
    (throughput, the spike's method). CPU submit was 0.10–0.22 ms against
    2–19 ms of wall time, so the wall time is GPU time.
  - _synced_: a `readPixels` after every frame (30 frames), so frames never
    overlap. It adds a round trip per frame: at low quality, 1x, synced reads 0.8–1.0 ms above back to back.
  - _still_ leaves the shadow map alone (a paused show with a moving camera);
    _playing_ redraws it every frame, as playback does.
- Machine and commit: Apple M1 Pro (14-core GPU), macOS 26.6.2, on AC power,
  load average 2.8 at start (10 CPUs). Branch `3d/perf-harness` `336a2375`
  on `timeline/main` `dd500d2c`. **Intel Iris Xe and a base M1 (8-core GPU)
  were not measured: no such machines here.**
- GPU ms per frame, high, still, synced (back to back in brackets; median of
  3 rounds):

  | Venue, camera          | 1x          | 2x            | Draws | Triangles |
  | ---------------------- | ----------- | ------------- | ----: | --------: |
  | hs night, press box    | 6.58 (5.63) | 13.99 (13.62) |    69 |     1.13M |
  | hs night, field level  | 7.57 (6.79) | 15.17 (15.14) |    73 |     2.86M |
  | hs night, wide         | 6.00 (4.99) | 13.64 (13.34) |    70 |     1.13M |
  | college day, press box | 6.07 (5.36) | 11.10 (11.91) |    62 |     1.31M |
  | college day, field     | 7.13 (7.41) | 11.93 (14.31) |    67 |     3.04M |
  | college day, wide      | 5.73 (5.16) | 10.69 (11.88) |    62 |     1.31M |
  | pro dome, press box    | 8.46 (7.90) | 16.36 (17.29) |    70 |     1.42M |
  | pro dome, field        | 9.29 (9.22) | 17.42 (19.44) |    77 |     3.15M |
  | pro dome, wide         | 8.02 (7.34) | 15.85 (16.66) |    72 |     1.42M |

  Low, still, synced, 1x: hs 3.94–4.02, college 2.98–3.15, pro 5.02–5.39 ms
  (39–44 draws, 0.73–0.90M triangles). Low draws at 1x whatever the pixel
  ratio, so its 2x rows equal its 1x rows.

- Playing against still: synced, college by day pays 0.16–0.25 ms for the
  shadow pass; hs and pro are within 0.1 ms. Only college by day casts sun
  shadows (+8 draws in the shadow pass); hs at night and the closed dome cast
  none. **Back to back, college's playing frame reads 28–46% below its still
  frame** (press box 3.87 against 5.36 ms at 1x), where synced it is above, as
  it should be. The GPU overlaps one frame's shadow pass with the previous
  frame's main pass when nothing waits between them. So back-to-back numbers
  can reward adding a pass, and a shadow cache (#1267 item 2) must be judged
  on the synced timing.
- Stability: every scenario's rounds within 4% (most within 1%), and the
  first full run (before the wide camera moved inside the bowl) matched this
  one within 1% on every unchanged scenario. No warm-up or frame-count
  increase was needed.
- Memory (WebGL allocations counted from the calls, an estimate): textures
  252–277 MB at high and 196–218 MB at low; buffers 22–28 MB high, 5–11 MB
  low; the canvas's 4× multisampled framebuffer about 71 MB at 1x and 285 MB
  at 2x. Not broken down by texture yet.
- Load: first frame with the venue and performers 1.6–2.0 s after navigation
  at high (1.1–1.2 s low); that frame's CPU time 142–152 ms; every frame that
  compiled shaders together 238–301 ms at high; 70–85 programs at high.
- Idle: 0 render calls in 3 s with the show paused and the camera still, in
  every venue, quality, pixel ratio and round: frame on demand holds.
- Unverified: Iris Xe and base M1 machines; package power (not read, needs
  `powermetrics` with sudo); a 60 Hz presented frame (headless draws
  offscreen, so the synced timing is the closest stand-in); the
  memory estimate against the driver's own numbers.
- Found on the way: `view3d-web:build` failed on `timeline/main` (the model
  import worker's Draco decoder, fork #998, wasn't in the preview's config;
  fixed here), and the bundled demo can't open in the preview: its
  `__drizzle_migrations` stops before `0017_timeline_model` though it has the
  timeline tables, so the preview reruns 0017 and fails. The bench migrates
  its own copy statement by statement, skipping what already exists; the
  demo file itself is unchanged.

### 2026-11-28 · trevor (3d/venue-occlusion) · baked venue occlusion (fork #1267 item 3)

- Change: venues darken where light can't reach, worked out once while the
  kit builds (`core/environment/occlusion.ts`, fidelity.md §6 item 8).
  - Treads shade into the crevice under the next riser and risers rise out
    of it (0.78 at the crevice); a first riser and a back wall darken at
    their foot. In every kit's seating: `bowlTiers` (pro, arena), the high
    school stands, the college tiers and the Mark Diesel bowl (which keeps
    its own baked spill and gains only the crevices).
  - Rows, soffits and the people in them darken with the sky they see past
    an upper deck or the college canopy: a cosine-weighted half circle past
    the deck's lip, at most 50% darker, easing out over one clearance past
    a deck's ends (`KitCrowdOptions.occlusion`, pro and college).
  - Soft black ground skirts, one transparent mesh per kit on a new ground
    layer between the paint and the field: under and round the high school
    stands and at the poles' feet; at the foot of the pro, college and arena
    field walls and round the pro's outer wall; round the gym's walls,
    bleachers and folded bleachers, with a band in each bleacher crevice.
    The frame under an open bleacher is tinted into its shade.
- Cost by design: vertex and instance colors, plus one transparent draw in
  the kits with skirts (hs, bighs, college, pro, arena, gym) of 38–592
  triangles. No material is shared differently and instancing is unchanged.
- GPU A/B (`pnpm run view3d-bench -- --compare 3d/perf-harness`, the full
  default run: 3 rounds alternating the trees, 300 performers). Synced ms,
  still, feature minus base; "~" is within the rounds' spread or 2%:

  | High, synced still Δ | 1x press box | 1x field | 1x wide | 2x press box | 2x field | 2x wide |
  | -------------------- | -----------: | -------: | ------: | -----------: | -------: | ------: |
  | hs night             |        −0.32 |   ~+0.02 |   ~0.00 |       ~−0.25 |   ~−0.04 |  ~−0.03 |
  | college day          |       ~−0.02 |   ~−0.06 |  ~−0.01 |        ~0.00 |   ~+0.02 |  ~+0.04 |
  | pro dome             |        +0.28 |    +0.25 |  ~+0.03 |       ~+0.24 |   ~+0.17 |  ~+0.18 |

  Low, every venue, camera and pixel ratio: −0.03 to +0.14 ms, all within
  spread. Playing (shadow map redrawn) tracks still within 0.17 ms. Draws
  +1 everywhere (the skirt mesh); triangles +98 (college), +196 (hs), +592
  (pro). Pro at high is the one venue above spread, 3% at 1x (back to back
  +0.07 to +0.10, within spread). Not the skirt: the same commit with the
  pro's skirt left out (`c0bd1fd4`, a probe, 3 rounds, high 1x) measured
  +0.00 press box and +0.03 field against it. It is the bowl's vertex colors: the
  same commit with the pro's treads and concrete drawn without them
  (`a5178630`, a probe, 3 rounds) measured +0.34 press box and +0.26 field
  against it, synced (+0.06 and +0.09 back to back). Why a vertex color on
  those two meshes costs 0.3 ms synced is not understood; dropping the pro
  bowl's shading is the fallback if it matters on an integrated GPU.

- Quick passes (1 round, high, 1x, base always first, so ±0.5 ms of order
  noise): bighs night, hs by day, college at night, Mark Diesel, gym and
  arena all +1 draw (Mark Diesel 0) with no change beyond that noise. Mark
  Diesel's press box and wide frames also drew about 100 fewer calls and
  1.3–1.6M fewer triangles in the feature run: unexplained, and not this
  change's meshes (it adds none there); worth a recheck.
- Kit build (CPU, Vitest in Node with canvas painting off, base and feature
  alternating, median of 22 builds each; kit, then crowd, ms):

  | Kit         | High base → feature        | Low base → feature         |
  | ----------- | -------------------------- | -------------------------- |
  | hs          | 7.6 → 7.4, 1.8 → 1.9       | 1.3 → 1.5, 1.0 → 1.1       |
  | bighs       | 11.1 → 11.2, 3.8 → 4.1     | 2.2 → 2.4, 2.4 → 2.5       |
  | college     | 47.7 → 50.9, 11.2 → 13.3   | 34.2 → 36.3, 5.3 → 6.6     |
  | pro         | 37.0 → 38.6, 21.3 → 24.3   | 34.4 → 36.9, 13.6 → 14.3   |
  | gym         | 0.2 → 0.3, 0.7 → 0.8       | 0.2 → 0.3, 0.4 → 0.5       |
  | arena       | 56.0 → 56.5, 12.6 → 12.8   | 54.1 → 55.4, 10.1 → 10.6   |
  | Mark Diesel | 165.4 → 167.0, 53.9 → 55.6 | 137.4 → 133.9, 34.3 → 35.9 |

  At most about 5 ms more for a kit and its crowd (college, pro); the
  budget is 400 ms in all. The first version cost pro 16 ms: `bandGeometry`
  pushed each new color into a plain array; it now fills a typed array, and
  the college strips work each point's shade out once.

- Idle: 0 render calls in 3 s in every venue, quality, pixel ratio and
  round: frame on demand holds.
- Look, from the bench's side-by-side shots of all nine venues the bench can open
  and an orbit of college by day: subtle by intent. The crowd hides most
  treads, so the crevices read on the high school bleachers and empty
  sections; the skirts read at the foot of the high school stands and the
  field walls; the rows under the college and pro decks sit darker than
  the open rows. At night, in the dome and in the arenas the change is hard
  to see.
- Not done: three's `ProgressiveLightMap` spike (needs a second UV set) and
  a `LightProbeGrid` for performers under a roof; skirts round the college
  exterior, trees and buildings. Unverified: Iris Xe and a base M1; the
  owner's eye on strength (crevice 0.78, skirt opacity 0.34, deepest cover
  50%).
- Machine and commit: Apple M1 Pro (14-core GPU), macOS 26.6.2, on AC
  power, load average 3.0 at start (10 CPUs; other agents were working).
  `3d/venue-occlusion` `21bc6529` on `3d/perf-harness` `67ab4571`. Results:
  `view3d-web/bench/results/occlusion-ab-2026-11-28/` (`compare/compare.md`,
  each tree's `summary.md`); shots, crops and the orbit GIF are in its
  ignored `large/`.

### 2026-11-29 · trevor (3d/blob-shadows) · blob shadows under performers (fork #1267 item 1)

- Change measured: the round contact disc under each marcher (0.38 m,
  opacity 0.35) replaced by blob shadows on every tier, one instanced quad
  mesh, still one draw call (`window/performers/marchers/blobShadows.ts`). A
  round blob at the feet, plus, by day, one streak the way the sun's shadow
  falls, and at night a faint streak away from each of up to four lamps (the
  kit's lit spot lights, clustered by farthest-point picking,
  `core/environment/blobLight.ts`). Streak length follows the light's height
  (1.75 m shadow, clamped 0.5–2.4 m by day and 0.5–2.0 m at night); everything
  together darkens at most 0.45 near the feet. The quads follow the bodies in
  `MarcherBodies.writeFrame`, stand on platforms (`lift`) and collapse for a
  hidden performer. Nothing runs while the show is paused and the camera is
  still.
- Method: `pnpm run view3d-bench -- --compare 3d/perf-harness` (3 rounds,
  hs night, college day, pro dome; high and low; 1x and 2x; press box, field
  and wide). Results: `view3d-web/bench/results/blob-ab-2026-11-29/`
  (`compare/compare.md`; side-by-side shots and the A/B GIF under
  `compare/large/`, ignored by git).
- Machine and commit: Apple M1 Pro (14-core GPU), on AC power, load average
  3.1 at start (10 CPUs; other agents were building). Feature `1a28c664`
  against `3d/perf-harness` `67ab4571`.
- GPU ms per frame, still, synced (feature minus base, medians of 3 rounds):

  | Venue       | Quality | 1x press box / field / wide | 2x press box / field / wide |
  | ----------- | ------- | --------------------------- | --------------------------- |
  | hs night    | high    | +0.02 / +0.02 / +0.12       | +0.06 / -0.01 / +0.07       |
  | hs night    | low     | +0.02 / +0.01 / -0.01       | +0.03 / +0.03 / +0.01       |
  | college day | high    | -0.01 / +0.01 / -0.04       | +0.07 / +0.04 / -0.06       |
  | college day | low     | -0.05 / +0.00 / -0.01       | -0.01 / -0.02 / -0.03       |
  | pro dome    | high    | +0.12 / +0.15 / +0.09       | +0.16 / +0.09 / +0.12       |
  | pro dome    | low     | +0.03 / +0.03 / +0.05       | -0.04 / +0.06 / +0.02       |

  Every delta is within the runs' spread (at most 2%), synced and back to
  back, playing and still. Draw calls unchanged everywhere; triangles 4,200
  fewer (6,000 by day: one streak instead of four), as two-triangle quads
  replace the 24-segment discs; texture memory +0.1 MB at most (a 128 × 64
  atlas). Programs unchanged; idle draws 0 in every venue, quality, pixel
  ratio and round.

- A one-round quick run earlier, at load average 10, read hs night press box
  +0.52 ms synced at 1x; the full run puts it at +0.02. Judge on the 3-round
  run.
- Look: by day a soft streak away from the sun; at night an X of faint
  streaks from the four poles, readable on the field paint, the darkest point
  0.45 under the feet. From the press box the change is subtle, which is the
  intent (fidelity.md §3). The round blob reads a little softer than the old
  disc in a close, low view; owner to judge.
- Unverified: Iris Xe and base M1; package power; tight blocks, where
  neighbors' streaks overlap past the 0.45 cap (the cap holds per
  performer); venues not in the default set (Mark Diesel, Nightpound, arena,
  gym) were only covered by unit tests of the lamp pick, not looked at.
- Found on the way: in this run the base and feature shots show the band at
  slightly different positions though both are paused at the same moment; a
  separate capture with the same seek gives identical positions for both
  builds, so it looks like a harness timing effect, not this change.

### 2026-11-29 · trevor (3d/sun-shadow-fog) · fitted sun shadow and haze (fork #1267 items 2 and 8)

<!-- cspell:ignore smoothstep -->

- Change, sun shadow (`core/environment/sunShadow.ts`, `rig.ts`, `Scene.tsx`):
  the shadow camera is fitted to the field plus 14 m, grown over the kit's
  seat rows so the stands keep their own shadows (a field-only fit, ±65 m as
  the brief had it, left the college bowl's corners fully lit: seat backs no
  longer shaded the treads). The camera turns about the sun's direction for
  the shortest long side, uses square texels of 6 cm (the map's long side
  2048 to 4096 texels), and snaps to whole texels. Bias in meters: 4 cm
  along the sun, 3 cm normal. The frustum depends only on the field, the
  stands and the sun, never on the viewer's camera.
- Shadow texel and map (day; dusk in brackets): before 12.5 cm in 2048² for
  every kit. After: hs 6.0 cm in 2160 × 2164 (5.0 cm, 2048 × 2020), big hs
  6.0 cm in 2444², college 6.0 cm in 3198 × 3230 (2934²), pro 6.0 cm in
  3794 × 3804, Mark Diesel 6.0 cm in 3762 × 4018.
- Marchers never cast sun shadows before: their skinning had no depth pass
  (`marcherBodies.ts`), so the 2026-10-09 shadow entries were stands, props
  and goal posts only. The shadow pass now skins the bodies from the same
  bake (`composedSkinning` on a `MeshDepthMaterial`), so a shadow shows the
  pose. Instruments, plumes and silks still don't cast. Bodies don't receive
  shadows: a body is about seven texels wide, so it would only shade itself
  with noise. Not measured.
- Redraw policy, checked: `DrawWhenNeeded` already sets
  `shadowMap.autoUpdate = false` and redraws only while playing and for a
  while after a lit change; a camera move alone never did. Tightened: an
  editor sync change counts as lit only for the clock, hidden props or the
  selected page, so selecting marchers or a 2D camera move no longer
  redraws the map for 600 ms. three is 0.186.1; the forum's "r164+ shadow
  caching" report is about setting `shadowMap.enabled = false` after the
  first frame, not the `autoUpdate`/`needsUpdate` path used here, which
  r186's `WebGLShadowMap.render` still honors.
- Change, haze (`core/environment/fog.ts`): stock `FogExp2` can't meet the
  brief (under 3% on the field at 120 m makes it so steep it washes out the
  land and the horizon hills past 700 m), and the old smoothstep `Fog` gave
  the far stands about 1%. The scene keeps a `FogExp2` for its uniforms and
  `installHaze()` swaps its curve in three's fog chunk: nothing within 80 m,
  then 1 - e^-k(d - 80), and fog-colored by the sky dome's edge, where the
  ground meets the sky. The land shader uses the same curve. k per meter:
  day and roof closed 0.00075, dusk 0.00065, night 0.0005, gym and
  Nightpound 0. Haze at 120 m: 3.0% day, 2.6% dusk, 2.0% night; at 250 m:
  12%, 10%, 8%. The horizon rings keep their tuned haze (raising them to
  the land's haze lost the dusk treeline).
- Seams checked from a camera over the home stands looking out
  (`--cameras horizon`), college and hs by day, hs at dusk and at night: no
  seam where the land meets the sky, hills kept. The closed dome was seen
  only from its own cameras (no sky in view); the gym hides the sky and its
  haze is 0.
- Bench: `pnpm run view3d-bench -- --compare 3d/perf-harness --venues
college-day,hs-day,hs-night,pro-dome`, 3 rounds, M1 Pro (14-core GPU), AC
  power, load average 1.8 at start and 1.7 at the end. Results:
  `view3d-web/bench/results/sun-shadow-fog-11101122/`. GPU ms per frame,
  high, synced (median of 3 rounds); _playing_ redraws the shadow map every
  frame, _still_ doesn't:

  | Venue, camera, DPR     | Still, base → feature | Playing, base → feature | Shadow-pass draws | Shadow-pass triangles |
  | ---------------------- | --------------------- | ----------------------- | ----------------: | --------------------: |
  | college day, press, 1x | 6.13 → 6.19           | 6.29 → 6.80             |            8 → 24 |          90 k → 456 k |
  | college day, field, 1x | 7.16 → 7.21           | 7.37 → 7.92             |            8 → 24 |          90 k → 456 k |
  | college day, wide, 1x  | 5.75 → 5.89           | 5.99 → 6.44             |            8 → 24 |          90 k → 456 k |
  | college day, press, 2x | 11.17 → 11.26         | 11.34 → 11.94           |            8 → 24 |          90 k → 456 k |
  | college day, field, 2x | 11.98 → 12.05         | 12.21 → 12.96           |            8 → 24 |          90 k → 456 k |
  | college day, wide, 2x  | 10.72 → 10.84         | 10.98 → 11.59           |            8 → 24 |          90 k → 456 k |
  | hs day, press, 1x      | 5.56 → 5.52           | 5.63 → 5.97             |           11 → 27 |          11 k → 377 k |
  | hs day, field, 1x      | 6.75 → 6.80           | 6.82 → 7.23             |           11 → 27 |          11 k → 377 k |
  | hs day, wide, 1x       | 5.32 → 5.32           | 5.35 → 5.73             |           11 → 27 |          11 k → 377 k |
  | hs day, press, 2x      | 10.93 → 10.97         | 11.08 → 11.41           |           11 → 27 |          11 k → 377 k |
  - Still: every high and low row within spread (−0.07 to +0.22 ms), main
    pass draw calls unchanged in every scenario. The haze is free.
  - Playing: the shadow pass costs 0.4–0.75 ms more by day, from the 16
    body meshes (365 k triangles) the marchers add and the larger maps. hs at
    night and the closed dome cast no sun shadow and are unchanged.
  - Texture memory: college +46.8 MB, hs +3.6 MB (the larger maps); night
    and the dome unchanged (the map is never allocated without a sun).
  - Idle draws 0 in every context: frame on demand intact.
  - Load: first-frame and compile times within spread; one more program by
    day (the bodies' depth material).

- Haze, measured on the press-box shots (sRGB luminance standard deviation,
  base → feature): field rows unchanged (−0.0% to +0.1%; +1.8% on the near
  field, from the marchers' new shadows), far stands −3.1% (college) and
  −4.5% (dome's upper bowl). The stands opposite the press box are 120–200
  m out, where the curve gives 3–9%; the brief's 10–15% lift is reached only
  past about 230 m. Raising it closer would break the 3% field limit.
- Not checked: Intel Iris Xe and a base M1 (no machines here), dusk and pro
  by day in the full run (quick runs only: pro by day's shadow pass +0.4–0.5
  ms, as college), battery draw, and the Electron app itself (web preview
  only). Marcher shadows are faint by day (hemisphere and environment fill
  are strong); lighting balance is outside this change.

### 2026-11-29 · trevor (3d/detail-maps) · procedural detail maps (fork #1267 item 4)

<!-- cspell:ignore Sobel fwidth -->

- Change: tiling normal and roughness maps, no bitmap assets
  (`core/environment/detailMaps.ts`). Heights are painted on a canvas (the
  turf's 16,000 fiber strokes are splatted into an array instead: 22 ms on a
  canvas, 2 ms this way), turned into normals with a wrapping 3 × 3 Sobel
  pass, and built once per session; every kit build after the first reuses
  them, and per-material repeats are clones sharing three's texture
  `Source`, so the GPU holds one copy. `paintCanvasTexture` gained
  `encoding: "data"` (`NoColorSpace`). Applied to:
  - Turf (every `turf` field and Mark Diesel's apron), inside the existing
    `turfSheen.ts` patch: a packed 512 px map (normal tilt in RG, roughness in
    B) sampled in world space at 0.5 m and a rotated 1.3 m, each faded out
    as its texels drop below a pixel (`fwidth`), strength varied by a 4 m
    noise so the repeats don't line up. Paint (anything not green-dominant
    in the canvas) keeps 35% of the tilt and is 6% rougher. Grass turf now
    gets the patch too (detail only); `theme` and `tarp` fields are
    untouched (fidelity.md §1a).
  - hs aluminum stand planks: ribs along the length and streaked roughness
    (0.3–0.55 with the material's 0.55), 0.6 m tiles, normal scale 0.3.
  - College seating and pro concrete: joints on the albedo's quarter-tile
    form joints, pitting, and stain roughness on a rotated, non-integer
    repeat.
  - hs (and bighs) track: rubber granules, 1.1 m tiles.
- Build cost, once per session (headless Chromium, M1 Pro, median of 5):
  turf 11 ms, aluminum 2 ms, concrete 9 ms, rubber 7 ms; a second build
  costs 0. So the first hs field build grows by about 20 ms (turf, aluminum,
  track), against 70–116 ms for the field before. The bench's first-frame
  CPU time moved −6 to +2 ms, within spread.
- GPU, full A/B (`pnpm run view3d-bench -- --compare 3d/perf-harness`,
  results `view3d-web/bench/results/detail-maps-full-ab/`), still, synced,
  feature minus base, ms (base ms in brackets):

  | Venue, quality, camera   | 1x           | 2x            |
  | ------------------------ | ------------ | ------------- |
  | hs night, high, press    | +0.24 (7.02) | +0.42 (14.57) |
  | hs night, high, field    | +0.13 (8.10) | +0.46 (15.83) |
  | hs night, high, wide     | +0.16 (6.56) | +0.35 (14.24) |
  | hs night, low, press     | +0.66 (4.02) | −0.11 (4.27)  |
  | hs night, low, field     | +0.11 (3.94) | +0.05 (4.00)  |
  | college day, high, press | +0.22 (6.15) | +0.31 (11.21) |
  | college day, high, field | +0.09 (7.22) | +0.26 (12.05) |
  | college day, high, wide  | +0.23 (5.81) | +0.51 (10.75) |
  | college day, low, press  | +0.22 (3.13) | +0.14 (3.17)  |
  | pro dome, high, press    | +0.33 (8.53) | +0.54 (16.52) |
  | pro dome, high, field    | +0.24 (9.36) | +0.52 (17.52) |
  | pro dome, high, wide     | +0.28 (8.08) | +0.66 (15.97) |
  | pro dome, low, press     | +0.29 (5.37) | +0.28 (5.36)  |

  Every row 2–5% at high, nearly all flagged within spread; back to back
  agrees (+0.1 to +0.85 ms, 2–5%). The hs low press box's +0.66 (16%) is
  one noisy row (its 2x row is −0.11). Draws and triangles unchanged.
  **The run started at load average 12.9 on 10 CPUs** (other agents'
  builds; 2.0 at the end), so treat the deltas as an upper bound of about
  3–4%, not a precise cost. A quick run at load 3 earlier read +0.16, −0.18
  and +0.19 ms at the three press boxes.

- Texture memory: +2.6 to +3.0 MB per venue (hs high 275.5 → 278.2 MB).
  Programs: hs +6 high / +4 low, college +3 / +2, pro +3 / +3 (the turf
  patch's program, and standard-material variants with normal and
  roughness maps).
- Idle: 0 render calls in every venue, quality, pixel ratio and round.
  Frame on demand holds.
- Looks (side-by-side crops and the orbit GIF in the git-ignored
  `view3d-web/bench/results/detail-maps-visuals/large/`): fine fiber grain
  on the turf at field level, flatter paint, nothing visible from the press
  box (press box shots match base); no shimmer or moire on yard lines or
  turf in a slow low orbit at 1x. A first turf map with longer strokes and a
  2.3 m second scale read as a wrinkled plastic sheet at grazing angles;
  shortening the strokes to 1.5–6.5 mm fixed it. Aluminum ribs at normal
  scale 0.6 read corrugated under the night lamps; 0.3 keeps them visible
  up close and calm from the track. Hex tiling wasn't needed: no repetition
  visible from the press box.
- Machine and commit: Apple M1 Pro (14-core GPU), macOS 26.6.2, AC power.
  `3d/detail-maps` `cf0a1cb4` on `3d/perf-harness` `67ab4571`.
- Unverified: concrete close up (the college and pro concrete is mostly
  behind the crowd from every camera the harness has); Iris Xe and base M1;
  2x DPR shimmer (only 1x was checked by eye); the owner's verdict on the
  aluminum ribs and turf grain strength.

### 2026-11-29 · trevor (3d/night-lights) · Friday night lights (fork #1267, item 5)

<!-- cspell:ignore multisampled multisampling supersampled renderbuffer -->

- Change: the shared `night` preset gets bloom at high quality
  (`NIGHT_BLOOM`: strength 0.9, threshold 2.2 after exposure, no lens
  ghosts), so hs, bighs, college and pro at night bloom like Mark Diesel
  does. Lamps glare: one additive, camera-facing quad per pole head (one per
  5 m of a college lamp bank), all in one instanced draw
  (`core/environment/lampGlare.ts`), bright down the beam and gone from
  behind; low quality draws its own halo instead of bloom. Pole heads are a
  dark housing with a 6 × 3 face of hot lenses, tilted at their target.
  The floodlights' pools of light are painted into the field's shader
  (`core/field/lightPools.ts`, chained after `turfSheen`, no real lights):
  1.09 mid-field, about 0.85 at the sidelines and 0.5 in the end zones'
  corners (hs), 1 by day. Roof-closed pro and the gym's show preset keep no
  post pass: their lamps are dim emissive rows, not worth the pass.
- Result, M1 Pro, synced still GPU ms, base `3d/perf-harness` → feature,
  3 rounds, load 1.7–1.9 at start (`results/night-lights-ab2`, and
  `night-lights-ab` for low, college by day and the pro dome):

  | Venue, camera            | high 1x             | high 2x               | low 1x      |
  | ------------------------ | ------------------- | --------------------- | ----------- |
  | hs night, press box      | 6.64 → 7.98 (+1.34) | 13.99 → 13.51 (−0.48) | 3.99 → 4.06 |
  | hs night, field          | 7.56 → 8.82 (+1.26) | 15.46 → 14.54 (−0.92) | 3.92 → 3.97 |
  | hs night, wide           | 6.05 → 7.44 (+1.39) | 13.69 → 13.26 (−0.43) | 3.93 → 4.04 |
  | college night, press box | 7.25 → 8.53 (+1.28) | 14.36 → 13.71 (−0.65) | 4.42 → 4.47 |
  | college night, field     | 8.28 → 9.49 (+1.21) | 15.22 → 14.57 (−0.65) | 4.15 → 4.18 |
  | college night, wide      | 6.74 → 8.09 (+1.35) | 13.82 → 13.11 (−0.71) | 4.35 → 4.43 |

  College by day and the pro dome: every delta within spread (no post pass
  there). Low: +0.0–0.1 ms, within spread or 3%.

- **The first cut cost +4.7–5.1 ms at 2x** (hs 14.0 → 18.9, past a 60 Hz
  frame): the post pass's 4× multisampled half-float scene target and a
  half-size blur chain at 3840 × 2160. A buffer over 2× 1080p pixels is
  already supersampled, so there the scene target now skips multisampling
  and the blur starts at a quarter size (`sceneSamples`,
  `bloomLevelSizes` in `core/post/pipeline.ts`, Mark Diesel included). 2x
  at night is now 0.4–0.9 ms _cheaper_ than the base, which draws into the
  canvas's 4× buffer. 1x keeps 4× MSAA and pays +1.2–1.4 ms (+15–23%).
- Memory at high (render targets, counted from the WebGL calls): 1x +34.6
  MB of textures and +94.8 MB of multisampled renderbuffer, about +130 MB;
  2x +105.8 MB of textures and no renderbuffer (the first cut was +517 MB).
  The canvas's own multisampled buffer (71 / 285 MB) is still allocated
  while the post pass draws past it. Low: +0.4 MB (the lamp face
  textures).
- Draw calls: +11–13 at high (the blur chain, composite and glare), +1–3 at
  low (glare, the faces). Triangles +10–58. Programs +7–10 at high.
- Idle: 0 draws in 3 s in every scenario: the post pass keeps no frames
  alive.
- Load: the frames that compile shaders got 33–49% cheaper at high
  (−75 to −156 ms), for an unexplained reason; first frame within spread.
  Switching to night with the post pass not yet mounted would compile every
  material for a render target, so the background warm-up
  (`warmLighting.ts`) now compiles each preset bound as it will draw.
- Look: lamps read as lamps (hot lenses, glare down the beam, bloom) at
  both tiers; white uniforms and yard lines never cross the threshold; the
  end zones fall off. Still a call for the owner: the land, trees and track
  stay about as bright as before (the shared hemisphere), so the field is
  not yet the bright island of a real Friday night; and 2x without MSAA
  shows faint stair steps on flag edges in a device-pixel crop.
- Unverified: Iris Xe and base M1; the preset switch hitch in the real
  window; bighs and pro at night (not in the bench's venues).

### 2026-11-29 · trevor (3d/lighting-pass) · the five #1267 branches together

<!-- cspell:ignore renderbuffer roughnessmap luma -->

- Change: `3d/venue-occlusion`, `3d/blob-shadows`, `3d/sun-shadow-fog`,
  `3d/detail-maps` and `3d/night-lights` merged onto `3d/perf-harness`, in
  that order. What had to be reconciled:
  - One ground contact system. The old contact disc is gone (blob-shadows
    replaced it). Where the marchers cast real sun shadows (high quality,
    a sun with `castShadow`), the blobs keep only the round contact blob,
    no sun streak (`BlobLight` kind `contact`, from the rig's
    `sun.castShadow`); low quality, no sun and the moon keep the streaks,
    and night keeps the lamp streaks.
  - Turf shader stacking: the field is turf detail and lay
    (`applyTurfShader`), then light pools (`applyLightPools`). The pools
    hooked `map_fragment`, which put them before the turf's own albedo
    terms, so the paint test read the pooled color; they now scale the
    albedo just before `roughnessmap_fragment`. A test compiles every
    combination (grass or synthetic, with or without detail, with pools):
    each chunk once, each patch once and in order, four distinct program
    keys. The haze (`installHaze`) patches three's fog chunk globally and
    nothing else touches it.
  - Night is sun-shadow-fog's haze density with night-lights' bloom.
  - Darker night surroundings: the shared night hemisphere 1.25 → 0.35,
    moon 0.75 → 0.4, land light 0.16 → 0.06. Mean luma in the bench shots,
    before → after: hs night wide, field 114 → 109, land 55 → 40, trees 56
    → 50; bighs night, field 167 → 164, land 47 → 35; college night press
    box, field 146 → 141, stands 124 → 120. The field is lit by the pole
    spots and its pools, so it hardly moves. Day presets unchanged.
  - Bench: the union of every branch's venues and cameras. `--hero` and
    `--orbit` are canonical; `VIEW3D_BENCH_HERO` and `VIEW3D_BENCH_ORBIT`
    set their defaults.
- GPU A/B, `pnpm run view3d-bench -- --compare 3d/perf-harness`, full
  default run (3 rounds alternating, 300 performers), M1 Pro,
  `results/lighting-pass-ab`. Load average 4.1 at start but 24.5 at the
  end: other apps (a browser) loaded the machine during the run, so many
  low-quality synced rows have 13–44% round spread and most deltas below
  ~0.7 ms are noise. Synced ms, base → integrated (Δ; "~" within spread):

  | Venue, quality, DPR, camera  |           Still synced |         Playing synced |   Draws | Δ texture MB |
  | ---------------------------- | ---------------------: | ---------------------: | ------: | -----------: |
  | hs-night high 1x pressBox    |    6.71 → 8.20 (+1.49) |    6.69 → 8.12 (+1.43) | 69 → 83 |        +37.3 |
  | hs-night high 1x field       |    7.64 → 9.24 (+1.60) |    7.74 → 9.08 (+1.34) | 73 → 86 |        +37.3 |
  | hs-night high 1x wide        |    6.09 → 7.96 (+1.87) |    6.04 → 7.85 (+1.81) | 70 → 84 |        +37.3 |
  | hs-night high 2x pressBox    | 14.62 → 14.12 (~−0.50) | 14.60 → 14.05 (~−0.55) | 69 → 83 |       +108.4 |
  | hs-night high 2x field       | 15.71 → 15.88 (~+0.17) | 15.86 → 15.85 (~−0.01) | 73 → 86 |       +108.4 |
  | hs-night high 2x wide        | 14.18 → 14.67 (~+0.49) | 14.17 → 14.47 (~+0.30) | 70 → 84 |       +108.4 |
  | hs-night low 1x pressBox     |   4.40 → 4.36 (~−0.04) |                      – | 42 → 46 |           +3 |
  | hs-night low 1x field        |   4.67 → 4.16 (~−0.51) |                      – | 39 → 42 |           +3 |
  | hs-night low 1x wide         |   4.71 → 4.32 (~−0.39) |                      – | 42 → 46 |           +3 |
  | hs-night low 2x pressBox     |   4.57 → 4.93 (~+0.36) |                      – | 42 → 46 |           +3 |
  | hs-night low 2x field        |   4.49 → 4.74 (~+0.25) |                      – | 39 → 42 |           +3 |
  | hs-night low 2x wide         |   4.41 → 5.00 (~+0.59) |                      – | 42 → 46 |           +3 |
  | college-day high 1x pressBox |   6.84 → 6.96 (~+0.12) |   7.15 → 7.77 (~+0.62) | 62 → 63 |        +49.8 |
  | college-day high 1x field    |   7.93 → 8.08 (~+0.15) |   8.13 → 8.91 (~+0.78) | 67 → 68 |        +49.8 |
  | college-day high 1x wide     |   6.63 → 6.70 (~+0.07) |   6.90 → 7.51 (~+0.61) | 62 → 63 |        +49.8 |
  | college-day high 2x pressBox | 12.12 → 12.60 (~+0.48) | 12.34 → 13.30 (~+0.96) | 62 → 63 |        +49.8 |
  | college-day high 2x field    | 12.99 → 13.39 (~+0.40) | 13.16 → 14.12 (~+0.96) | 67 → 68 |        +49.8 |
  | college-day high 2x wide     | 11.80 → 12.47 (~+0.67) | 12.00 → 13.20 (~+1.20) | 62 → 63 |        +49.8 |
  | college-day low 1x pressBox  |   3.89 → 4.15 (~+0.26) |                      – | 44 → 45 |           +3 |
  | college-day low 1x field     |   3.74 → 3.93 (~+0.19) |                      – | 42 → 43 |           +3 |
  | college-day low 1x wide      |   3.88 → 3.76 (~−0.12) |                      – | 44 → 45 |           +3 |
  | college-day low 2x pressBox  |   3.91 → 4.05 (~+0.14) |                      – | 44 → 45 |           +3 |
  | college-day low 2x field     |   3.47 → 3.89 (~+0.42) |                      – | 42 → 43 |           +3 |
  | college-day low 2x wide      |   3.84 → 3.99 (~+0.15) |                      – | 44 → 45 |           +3 |
  | pro-dome high 1x pressBox    |   9.29 → 10.01 (+0.72) |   9.35 → 9.99 (~+0.64) | 70 → 71 |           +3 |
  | pro-dome high 1x field       | 10.16 → 10.84 (~+0.68) | 10.15 → 10.86 (~+0.71) | 77 → 78 |           +3 |
  | pro-dome high 1x wide        |   8.89 → 9.41 (~+0.52) |   8.87 → 9.43 (~+0.56) | 72 → 73 |           +3 |
  | pro-dome high 2x pressBox    | 17.33 → 18.17 (~+0.84) | 17.28 → 18.11 (~+0.83) | 70 → 71 |           +3 |
  | pro-dome high 2x field       | 18.13 → 18.78 (~+0.65) | 18.07 → 18.68 (~+0.61) | 77 → 78 |           +3 |
  | pro-dome high 2x wide        |  16.39 → 17.69 (+1.30) |  16.41 → 17.76 (+1.35) | 72 → 73 |           +3 |
  | pro-dome low 1x pressBox     |   5.77 → 5.82 (~+0.05) |                      – | 40 → 41 |         +3.1 |
  | pro-dome low 1x field        |   5.56 → 5.49 (~−0.07) |                      – | 42 → 43 |         +3.1 |
  | pro-dome low 1x wide         |   5.80 → 5.96 (~+0.16) |                      – | 42 → 43 |         +3.1 |
  | pro-dome low 2x pressBox     |   5.84 → 6.49 (~+0.65) |                      – | 40 → 41 |         +3.1 |
  | pro-dome low 2x field        |   5.48 → 6.08 (~+0.60) |                      – | 42 → 43 |         +3.1 |
  | pro-dome low 2x wide         |   5.97 → 6.57 (~+0.60) |                      – | 42 → 43 |         +3.1 |

- Reading it: hs at night, high 1x, is the one clear cost, +1.3–1.9 ms
  synced, which is night-lights' bloom (it measured +1.3–1.4 alone); at 2x
  the bloom's cheaper path keeps it within spread. College by day and the
  pro dome are +0.1–0.7 synced at 1x (within spread except pro press box
  +0.72) and up to +1.3 at 2x (pro wide), as the branches measured
  separately (occlusion's pro bowl colors, detail maps, the fitted shadow).
  College by day playing is +0.6–1.2 (marchers now cast into the shadow
  pass). Low: within spread everywhere.
- Memory at high: hs night 1x +37.3 MB textures and +94.8 MB multisampled
  renderbuffer (the bloom target), 2x +108.4 MB textures; college day +49.8
  MB (detail maps, fitted shadow map); pro dome +3 MB. Low +3 MB.
- Draws: hs night high +13–14 (bloom chain, glare, skirt, blob), others
  +1; triangles −3.6k to −6.5k. Programs +3 to +13. Idle: 0 draws in 3 s
  in every scenario and round: frame on demand holds.
- Look (quick capture of all 11 venues, every camera, high 1x, base beside
  integrated): forms read from the press box in every venue; no bloom or
  haze over the band; day marchers show one posed sun shadow plus a round
  blob, no doubled streak; night reads as a lit field in darker land.
- Unverified: Iris Xe and base M1; low-quality and battery playback in the
  Electron window; a clean, unloaded rerun of the A/B; pro at night; the
  pole spots still reach trees and land past the far side (no cutoff
  distance), which this pass left alone.

### 2026-11-29 · trevor (3d/quality-tiers) · Medium, live tiers and Automatic's ladder (fork #1267 item 7)

<!-- cspell:ignore renderbuffer Khronos -->

- Change: a Medium tier between Low and High (`window/qualityTiers.ts`).
  Every tier keeps blob shadows, baked occlusion, detail maps, light pools,
  lamp glare and haze. What differs:

  | Setting                        | Low               | Medium                | High                  |
  | ------------------------------ | ----------------- | --------------------- | --------------------- |
  | Pixel ratio cap                | 1                 | 1.5                   | 2                     |
  | Sun shadow                     | off (blob streak) | fitted, ≤ 2048 texels | fitted, ≤ 4096 texels |
  | Kit spot shadows               | off               | on                    | on                    |
  | Bloom                          | off               | off                   | on                    |
  | Lamp glare halo                | its own           | its own               | the bloom's           |
  | Build (kit, crowd, performers) | low               | high                  | high                  |

  Medium's sun shadow texels: college 6 → 9.4 cm, pro 6 → 11 cm, hs about
  6.3 cm (it was 2160 texels); the bias scales with the texel.

- Live: shadows (`Environment.setShadows`, `setKitShadows`), the shadow
  map's size, bloom (PostFx mounts or not), the glare halo (uniforms marked
  with `markGlareHalo`) and the pixel ratio apply without rebuilding. The
  background compile (`warmVariants`) also compiles the other tiers'
  shaders for the current preset (shadows on or off, drawn to the canvas or
  the bloom target), +21 to +31 programs at high. Still rebuilds: the build,
  which kits (`KitBuildInput.quality`), the crowd (density, near figures),
  the environment (horizon, land, clouds) and the performers (body types,
  instrument detail) take. Medium and High share it; it follows a tier
  picked by hand or the one Automatic opens on, never a ladder step. The
  field texture has no tier yet.
- Automatic (`window/qualityLadder.ts`): software WebGL starts on Low (step
  up off); otherwise the learned rung, else Medium. Ladder `[High 100%, High
75%, Medium 100%, Medium 75%, Low 100%, Low 75%, Low 50%]`; down after 3 s
  below 30 fps or 1.5 s below 15; up after 20 s above 55; a rung stepped
  down from is blocked 120 s, for the session after a second drop; at most
  one change per 10 s except down after down. Learned rung saved after 60 s
  stable as `{"v":1,"rung":n,"tier":…}` under `view3d.quality.learned`.
  Only frames that `DrawWhenNeeded` asked for at once count
  (`noteChained`/`followsChained`), so a frame after a pause, a wake-up or
  the battery cap's wait is never a sample; a paused, still view draws and
  samples nothing (idle draws 0 in every bench context). Since 2026-12-28 no
  step is made while the show plays: it waits for the stop (fidelity.md §4).
- UI: Quality is Automatic / Low / Medium / High; in Automatic the hint ends
  "Now: Medium" (`settings.view3d.quality.auto.now`). The notice still
  appears when Automatic reaches Low.
- GPU A/B, `pnpm run view3d-bench -- --compare 3d/lighting-pass`, 3 rounds,
  M1 Pro, AC, load 3.6 at start (`results/quality-tiers-ab`; the base has
  no Medium, so its rows are feature only). High and Low against the base:
  every row within spread (−0.3 to +0.5 ms), except college day high 1x
  (+0.98 press box, +0.59 wide, 24–30% round spread); a rerun of the 1x rows
  at load 3.3 (`results/quality-tiers-rerun-1x`) read +0.10 and +1.03 on
  the same rows and −1.95 on hs night field, all within spread: noise.
  Texture memory and draws unchanged at high and low.
- Per tier, synced still / playing ms (feature run):

  | Venue, camera, DPR     |  Low | Medium        | High          |
  | ---------------------- | ---: | ------------- | ------------- |
  | hs night, press, 1x    | 4.63 | 7.26 / 7.10   | 8.40 / 8.39   |
  | hs night, field, 1x    | 4.73 | 8.13 / 8.14   | 9.69 / 9.45   |
  | hs night, press, 2x    | 4.64 | 10.61 / 10.60 | 14.82 / 14.90 |
  | hs night, field, 2x    | 4.38 | 11.86 / 12.04 | 15.87 / 15.85 |
  | college day, press, 1x | 4.14 | 6.85 / 7.49   | 7.76 / 7.56   |
  | college day, field, 1x | 4.00 | 7.87 / 8.58   | 8.03 / 8.84   |
  | college day, press, 2x | 4.17 | 9.43 / 10.17  | 11.97 / 12.93 |
  | college day, field, 2x | 3.97 | 10.77 / 11.37 | 12.92 / 13.63 |
  | pro dome, press, 1x    | 6.28 | 10.27 / 10.24 | 10.02 / 10.12 |
  | pro dome, field, 1x    | 6.30 | 11.08 / 11.10 | 10.98 / 10.85 |
  | pro dome, press, 2x    | 6.30 | 13.79 / 13.73 | 18.56 / 18.53 |
  | pro dome, field, 2x    | 6.01 | 14.69 / 14.70 | 19.85 / 19.78 |
  - Medium against High: at 2x, −2.2 to −5.2 ms (the 1.5x ratio, and at
    night the bloom); at 1x, −0.6 to −1.8 ms at night (bloom), within noise
    by day and in the dome. Medium's smaller shadow map saves under 0.3 ms
    playing at college; its texture memory is −34 MB (hs night, no bloom
    targets) to −47 MB (college, the map), plus no 95 MB multisampled bloom
    target at 1x night; the canvas at 2x is 160 MB instead of 285.
  - Medium against Low: +2 to +4 ms at 1x, +5 to +9 at 2x. Most of it is the
    high build, not a live setting: at hs night 1x Medium and Low differ only
    in build and the halo, and cost 7.26 against 4.63 (73 against 46 draws,
    1.12 M against 0.73 M triangles: performer detail, full crowd, land and
    horizon). So Medium sits nearer High than Low at 1x. A lighter Medium
    build would need its own rebuild on High ↔ Medium; I kept the shared
    build so that switch is free.

- Tier change hitch (`--switch`, `results/quality-tiers-switch`): longest
  gap between animation frames in the 3 s after the change, press box, 300
  performers, hs night and college day at 1x and 2x:
  - Base (one-shot fallback and Low ↔ High, all rebuild): 233–633 ms, 2–3
    gaps over 50 ms each.
  - Feature High ↔ Medium by hand: 17–50 ms, no gap over 50 ms. Ladder
    steps (High 100%, Medium 75%, Low 100% with the high build, Medium
    100%): 17–33 ms, one 83 ms frame (college 1x, to Low). Picking Low by
    hand, or leaving it, still rebuilds: 250–617 ms, as before.
- Ladder under load (`--ladder --phases 60:3000,170:0`, hs night, 2x,
  `?view3dGpuLoad=3000`, camera orbiting, `results/quality-tiers-ladder`):
  Medium 100% → Medium 75% at 1.6 s, → Low 100% at 3.3 s, → Low 75% at 5.0 s
  (each "below 15 fps for 1.5 s"), → Low 50% at 8.1 s ("below 30 fps for 3
  s"); learned Low 50% at 68 s. Load off at 60 s: up one rung every 20 s
  from 128 s (the ceiling on Low 75% ran to 128 s) to High 100% at 230 s.
- Tone mapping: shared presets stay on ACES, my call. Captures of hs night,
  hs day and college day under ACES, AgX, Khronos Neutral and Neutral at
  1.5× exposure: AgX loses the team colors (the purple
  uniforms read #4b3fb1 under ACES and #706b92 under AgX; mean saturation
  −25 to −30%), so it is out. Neutral keeps hues and is the better default
  of the two, but at the same exposure it is 10–15% darker; matching ACES
  needs about 1.5× exposure on every shared preset, which also raises the
  surroundings' saturation 10–15% (against §3 principle 2) and moves the
  night bloom threshold (2.2 after exposure). That is a look pass of its
  own across every venue, not part of the tier work. Mark Diesel and
  Nightpound keep Neutral as tuned.
- Pictures: in the description of OpenMarch/OpenMarch#1169, a sheet (rows hs
  night press box, hs night field, college day press box, college day field;
  columns Low, Medium, High) and the picker switching tiers live in the web
  preview at hs night. The `results/quality-tiers-*` folders keep only the
  summaries, not the raw data or shots. Medium and High compose alike;
  Medium's lamps carry their own halo as Low's do.
- Unverified: Iris Xe, base M1, Electron (web preview and bench page only);
  battery (Medium ceiling and 30 fps cap from the brief not built; battery
  keeps 1x and the 30 fps cap); a real display's refresh (the target was a
  fixed 60, so a 50 Hz display never stepped up; since 2026-12-28 it follows
  the display in the desktop app); the background compile only
  runs with `KHR_parallel_shader_compile`; a ladder step to Low draws the
  high build without shadows, which is not the same picture as a Low picked
  by hand (no land and horizon there).

## Packaging

### 2026-10-11 · 3d-worker (3d/c1-sharp) · C1.5 sharp, macOS arm64

<!-- cspell:ignore DLOPEN dyld codesign -->

- Result: `sharp` 0.35.5 (libvips 8.18.7) runs in main in a packaged arm64
  `--dir` build and resizes a 2048² image to a 512² PNG. Three runs of the
  self-test: exit 0, output 512 × 512 PNG; `import("sharp")` 31–38 ms,
  2048² PNG encode 31–34 ms, resize 19.5–20 ms. `sharp` resolves inside
  `app.asar`; the native addon and libvips load from `app.asar.unpacked`.
  With `@img/sharp-libvips-darwin-arm64` moved out of the package, the
  self-test exits 1 with `ERR_DLOPEN_FAILED`, so the check does fail when
  the binaries are missing. A normal launch (no variable) still opens the
  editor.
- App size, arm64 `--dir` build, apparent bytes:

  | Item                           | Baseline (`0cddaefc`) | With sharp 0.35.5 | Delta      |
  | ------------------------------ | --------------------- | ----------------- | ---------- |
  | `OpenMarch.app` total          | 969,247,809           | 971,945,790       | +2,697,981 |
  | `app.asar`                     | 595,503,243           | 595,217,740       | −285,503   |
  | `app.asar.unpacked`            | 103,286,359           | 106,238,307       | +2,951,948 |
  | `…unpacked/node_modules/@img`  | 16,299,147            | 18,509,969        | +2,210,822 |
  | `…unpacked/node_modules/sharp` | in asar (0.34.5)      | 741,126           | +741,126   |
  | zip of `.app` (`ditto -c -k`)  | 294,595,573           | 295,475,580       | +880,007   |

  The baseline already ships sharp 0.34.5 and its darwin-arm64 libvips
  through `@openmarch/ui` → `astro`; the build now carries one copy,
  0.35.5. The 10.3 MB of `@esbuild/darwin-arm64` the spike saw did not
  appear in either build here.

- `files` filter: electron-builder 26.8.1's pnpm collector already leaves
  out `@img` packages for other platforms. With every platform's `@img`
  package installed (`supportedArchitectures` in `pnpm-workspace.yaml`,
  13 extra packages), a build without the filter still shipped only
  `sharp-darwin-arm64` and `sharp-libvips-darwin-arm64`. The filter is a
  second guard. The `.npmrc` `supportedArchitectures` lines have no effect
  under pnpm 10.11; only the `pnpm-workspace.yaml` form installed the
  other platforms. A `files` list under `mac`, `win` or `linux` replaces
  the top-level list instead of adding to it (it packed `src/`, `e2e/` and
  `.env.*` into the asar), so the filter sits in the top-level list and
  uses `${platform}`, the build host's platform.
- Signing: with no identity, electron-builder ad-hoc signs the unpacked
  `libvips-cpp.8.18.7.dylib` and `sharp-darwin-arm64-0.35.5.node` with the
  hardened runtime (`flags=0x10002(adhoc,runtime)`), so it does sign them.
  That ad-hoc hardened build won't launch (dyld: Electron Framework
  "different Team IDs"), so the runs above used a local
  `codesign --force --deep --sign -` re-sign without the hardened runtime.
  Developer ID signing, library validation and notarization are
  **not tested**.
- Not run: macOS x64, Windows and Linux packaged builds, and the Linux glib
  check (AppImage and snap). Nothing here can run them.
- Machine and commit: Apple M1 Pro, macOS 26.6.2, Electron 40.8.5,
  electron-builder 26.8.1, pnpm 10.11.0. Branch `3d/c1-sharp` on
  `0cddaefc`.
- Fixture and command: from `apps/desktop`, after
  `pnpm --filter "@openmarch/desktop^..." build`:

  ```sh
  pnpm run apply-styles && pnpm exec vite build
  CSC_IDENTITY_AUTO_DISCOVERY=false pnpm exec electron-builder --mac --dir \
    -c.mac.notarize=false --publish never
  codesign --force --deep --sign - release/0.1.7/mac-arm64/OpenMarch.app  # local only
  OPENMARCH_SHARP_SELF_TEST=/tmp/sharp.json \
    release/0.1.7/mac-arm64/OpenMarch.app/Contents/MacOS/OpenMarch; echo $?
  ```

  On Windows and Linux, run the packaged executable the same way with the
  variable set; a signed macOS build needs no re-sign.

## Verdicts

### 2026-10-09 · trevor (3d/architecture-props) · rifle, sabre and swing flag models

- Rebuilt against product photos: an Ultra Spin rifle, a Zaber <!-- cspell:ignore Zaber --> sabre, and
  swing flags held at the tab.
- Rifle: the stock was a round lathe with a barrel, a barrel band and a
  trigger guard standing proud of it. It is now a loft of rounded-rectangle
  sections (`RIFLE_STATIONS`): 0.12 m deep at the butt, 0.033 m at the wrist
  under the hand, a chrome bolt plate let into the top, no barrel or trigger
  guard, and the sling drawn nearly straight from under the butt (z −0.255)
  to under the fore-end (z 0.40). The hold's grip point and `leftGrip` are
  unchanged.
- Sabre: the blade went from 30 to 8 mm wide (a rapier point) to 25 to 19 mm
  with a white rubber tip cap, and curves 85 mm off straight instead of 50.
  The hilt is chrome, no longer the brass finish: a cup guard, a 24 mm flat
  D-bow, two side bars, and four finger grooves on the edge side of the grip.
- Swing flag: the silk covered the hand (it ran the pole's full 0.9 m). Now
  the pole is 1.02 m with a 0.32 m bare tab below the hand side, the silk is
  1.5 × 0.7 m with a sleeve around the pole, and its fly end droops 0.5 m and
  rolls in a deeper wave. The 6 ft flag's silk is unchanged.
- Triangles (high / low): swingFlag 4,864 / 328, doubleSwingFlag
  9,728 / 656, rifle 6,464 / 1,104, sabre 9,088 / 924, flag6 4,736 / 288
  (unchanged). All are inside the budgets in `guard.test.ts`.
- Checked in a three.js preview of each model (side, top, three-quarter and
  close views, high and low), not in the Electron app. Holds were not
  changed; the Guard equipment setting puts the swing flags and sabre in
  the guard's hands to check them there.

### 2026-10-09 · trevor (3d/p7-instruments) · rifle finish and hold

- Owner: the rifle read wrong in the app. It should be solid white and always
  held parallel to the ground.
- Cause of the color: one instrument material for every part, metalness 1 and
  roughness 0.25, so the white stock drew as a mirror of the sky and field.
  Wood, silk, black and drum-head parts now draw non-metallic at roughness
  0.65, chosen per vertex from `_part` in the shader; brass, chrome and
  shells are unchanged.
- The hold: port arms (diagonal) and right shoulder arms (vertical) are
  replaced by one level hold for every state, wrists at y 1.08 and z 0.22,
  the muzzle along +X.
- Checked in the web preview (Guard equipment set to Rifle, front-row camera,
  zoomed in on one guard member): the rifle is matte white, level at the
  waist, butt past the right hip, both hands on it.

### 2026-10-09 · trevor (3d/p7-instruments) · swing flag holds

- Owner: a swing flag is held in one hand; two are one in each hand at down
  45, kept ready for swing animations later.
- Before: both used the 6 ft flag's two-handed hold, the pole vertical in
  front of the body. Now `swingFlag` and `doubleSwingFlag` are hold
  families of their own, the same in every state. Wrists at
  (∓0.50, 1.08, 0.09), 45 degrees out and down from the shoulders. The pole
  runs on along the arm from a fist at its butt end (pole now −0.06 to 0.96
  in the instrument frame), and the silk trails back, its lowest corner
  0.09 m above the ground before the ripple. The silk no longer droops
  along the pole.
- The second flag is the first one's exact mirror image through the body's
  center plane, worked out from the hold; `guard.test.ts` checks every
  vertex, and that no silk vertex reaches the ground.
- Checked in the web preview with Guard equipment set to Swing flag and to
  Double swing, from the front row and the press box: one flag in the right
  hand with the left arm down, or a low V with a flag in each hand.

### 2026-10-09 · trevor (3d/p7-instruments) · modeled trumpet

- Owner supplied "Trumpet" by Kagelok (Sketchfab, CC BY 4.0) as the
  trumpet to use and the look for the other horns.
- Source: 58 objects, 28,332 triangles, materials Gold, Silver, Black and
  White, bell along +X and valve caps up +Z, 8.93 units long. The pinky hook
  sits on the leadpipe side (−Y), the player's right with the bell forward,
  so the file isn't mirrored.
- Baked (Blender 4.2.3, `export-horn.py`, `trumpet.config.json`): scale
  0.05375 to 0.48 m, origin chosen so the mouthpiece rim is at
  (0, 0.018, −0.168) like the procedural trumpet's. High: 10,836 triangles
  and 7,376 vertices; low: 3,423 and 2,483. The JSON is 406 KB. Re-running
  the exporter reproduces it byte for byte.
- Checked in the web preview from the front row: the trumpets draw the new
  mesh, bells forward at the lips, valves and silver slides visible from
  the side.

### 2026-10-09 · trevor (3d/p7-instruments) · modeled mellophone, baritone, euphonium, contra

- Owner: no more models to be found; build the rest to the reference photos.
- `build-horns.py` (Blender 4.2.3) reuses the trumpet's valve block (scaled
  1.25 mellophone, 1.45 baritone and euphonium, 1.7 contra) and mouthpiece
  (1.1, 1.35, 1.4, 1.8), and sweeps new tubing and lathes new bells. Lengths
  and heights are fractions of the horn's length measured off side-view
  photos, with the procedural horns' lengths and bell diameters.
- Sizes (length × width × height, m): mellophone 0.552 × 0.266 × 0.301,
  baritone 0.622 × 0.256 × 0.347, euphonium 0.662 × 0.287 × 0.377, contra
  0.974 × 0.512 × 0.562.
- Triangles (high / low): mellophone 10,103 / 2,633; baritone 10,104 /
  2,634; euphonium 10,105 / 2,631; contra 10,186 / 2,657. The five baked
  meshes are 1.95 MB of JSON, about 650 KB gzipped.
- Mouthpiece rims match the procedural horns' (−0.35 L mellophone, −0.36 L
  baritone and euphonium, the contra's point unchanged), so no hold moved;
  `brass.test.ts` pins them.
- First pass faults fixed before baking, from Blender side renders: the
  leadpipe sat inside the bell tube, the inner loop crossed the valves on a
  diagonal, the contra's wrap kinked where it met the bell, and the wrap's
  front bow climbed diagonally into the valves.
- Checked in the web preview: the trumpet and mellophone sections at the lips from the
  front row; a contra on the shoulder from the podium. A clean side-on view
  of the baritones in their holds wasn't captured.
