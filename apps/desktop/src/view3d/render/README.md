# Marcher renderer

The 3D View's instanced marcher renderer: baked clips, instanced skinning,
step-size blending and the uniform shader. It came from
[om-pose](https://github.com/OpenMarch/om-pose) and is owned here now
(performer-behavior.md section 8.4): the channel layering is OpenMarch's own
and changes too often to round-trip through om-pose. om-pose stays the
reference for single-clip behavior, and its `docs/openmarch-3d.md` is the
specification these files started from.

| File                    | om-pose path                   | Source commit                              |
| ----------------------- | ------------------------------ | ------------------------------------------ |
| `instanced-marchers.js` | `render/instanced-marchers.js` | `87cc16e816f0d4a074098b9cb27fdb9431c95dac` |
| `step-blend.js`         | `render/step-blend.js`         | `87cc16e816f0d4a074098b9cb27fdb9431c95dac` |
| `uniform-shader.js`     | `uniforms/uniform-shader.js`   | `87cc16e816f0d4a074098b9cb27fdb9431c95dac` |

The `.d.ts` files are hand-written for the `.js` files; keep them in step.

## Changes since the source commit

- Moved from `src/view3d/vendor/om-pose/` (2026-10-11), with header comments
  and spelling ignores only. No behavior change.
- `legTurnSetup` and `cloneRig` are exported for the per-channel bake.
- `uniform-shader.js` has a seventh style, `cadet` (2026-10-16, for the West
  Point preset): academy full dress, with chest braid in trim, a cross belt in
  the accent color with a plate, and a pleated cummerbund in the secondary
  color.
- `instanced-marchers.js` lost `instancedSkinning` and its shader (2026-12-11),
  which nothing used. `bakeClips` writes its rows through `bakeFormat.ts`.

## Channel layering

The window no longer skins from `instancedSkinning`'s per-vertex clip lerp.
These modules, written here, replace it (performer-behavior.md section 8.3):

| File              | What it does                                                                   |
| ----------------- | ------------------------------------------------------------------------------ |
| `bakeFormat.ts`   | How a row is stored, and the only module that knows it (see below)             |
| `bakeLayout.ts`   | Where each channel's rows go: Feet, then Horn/Equipment, then Body             |
| `channelBake.ts`  | Samples those rows, 24 bones a row (the skeleton's 23 and the prop bone)       |
| `channelState.ts` | Each performer's channel state, a float texture written when a segment changes |
| `composeMath.ts`  | Composes one performer's bones on the CPU: the reference and the fallback      |
| `composer.ts`     | The once-a-frame GPU compose pass, and the skinning that reads its texture     |

`bakeClips` stays in `instanced-marchers.js` as the single-clip reference:
tests compare the bake and the composed bones with it. Its rows are written
through `bakeFormat.ts` too. `instancedSkinning`, the old per-vertex reader
of the bake, was removed on 2026-12-11 because nothing used it.

## Bake row format

`bakeFormat.ts` owns the bake's format, tagged `rgba32f-4x4` on every
`ChannelBake`:

- One row per pose sample. A row holds every bone as a 4×4 matrix in four
  RGBA32F texels, a column each: 24 bones (23 and the prop bone), 96 texels.
- The root bone's fourth matrix row carries the leg turn's per-row data: the
  upper body's column (x, z) and the hip line's yaw.
- A hand bone's fourth row in a guard hold's or move's Horn row is the hand's
  shape (`writeHandShape`, `core/marchers/hand.ts`): close, roll, tilt and 1
  plus the lift. Any other row's is (0, 0, 0, 1), a flat hand. Composing
  keeps the row, and only the guard's hands mesh (`marchers/handSet.ts`)
  reads it. `Composer.boneInto` and `bonesInto` give plain matrices without
  it. After `composeSlot` itself, clear it before multiplying a point by a composed hand bone with
  a perspective divide (`Vector3.applyMatrix4`).
- Rows wrap into columns as tall as the device allows, and the texture is
  as wide: `bakeLimits` takes `renderer.capabilities.maxTextureSize` and
  clamps it from 2,048 to 4,096 (`MAX_TEXTURE`). At 4,096 a bake holds 42
  columns, 172,032 rows (252 MiB). Without a renderer (tests, the 2D
  figures' bake, scripts) columns are 2,048 rows (`MAX_ROWS_PER_COLUMN`).
- Built direction changes may only fill the bake up to the platform's
  memory budget (`BAKE_MEMORY_BUDGET`: 256 MiB on desktop, 160 MiB in the
  web build that iPads use) and the texture's size, less a column to spare:
  `roomForBuiltChanges`, from `bakeCapacity`. The rows a show plays anyway
  (its clips and holds) are baked whatever the budget says.

Nothing else may hard-code texel offsets or the Float32 layout. Writers use
`writeBone` and `writeTurnData`. CPU readers (`composeMath.ts`, and through
it the performer's-eye camera and the upper body's sway) use `lerpBone`,
`boneElement` and `readTurnData` on the bake's CPU copy (`ChannelBake.cpu`,
`Composer.animSource()`). The GPU pass splices in `BAKE_GLSL`, which is
generated from the same constants. The room budget for built direction
changes (`Performers.tsx`) uses `roomForBuiltChanges`.

### What the CPU keeps

The texture's texels go to the GPU and the CPU lets them go
(`releaseAfterUpload`), unless the CPU composes (`composeModeFor`: no
float render targets). Then the bake keeps them all (`cpuCopy: "full"`).
Otherwise it keeps an excerpt (`bakeExcerpt`) of the bones the CPU readers
need, `excerptBones`: the neck and head (the performer's-eye camera composes
only the head, `eyeInto`), the chest (also the upper body's sway), the waist
when there are Body rows, and the bone carrying the leg turn's data. That is
4 of 24 bones. Of their matrices it leaves out the fourth row and
gives 0, 0, 0, 1 for it, and keeps the turn data that sits there once a row, so
it is about an eighth of the texture. So an excerpt doesn't know a hand's shape:
the hands are drawn from the texture, and the silks want plain matrices. A show with a flag also keeps the
bones its silks replay (`ChannelBakeOptions.keep`, `SILK_BONES`: the prop,
and each upper arm and hand), 9 of 24, under a third of the texture. Composing from the excerpt is float
for float what composing from every texel gives (`bakeParity.test.ts`).

A restored WebGL context gets a blank texture, since its texels are gone, so
`Performers.tsx` bakes again from the clips (`useContextRestores`). Bakes
made without a renderer keep every texel, as before.

The bake is a per-session cache: it is never saved, and it is rebuilt from
the GLB clips each time the 3D View opens. So a format change needs no
migration, only `bakeFormat.ts` and an updated `bakeParity.test.ts`
snapshot. That test pins the bake's bytes, the composed bones and the GPU
pass's shader text for shipped clips.

Planned steps: taller columns (done, 2026-12-11), then half-float 3×4 rows (the turn data
needs a new home, and float32 stays switchable), then a separate region for
live direction changes.

## Parity

When vendored, the shader patches were checked against three r186 with
om-pose's own pixel parity suite: the instanced renderer differed from plain
`SkinnedMesh` skinning on at most 0.003% of pixels for clips played without
a blend, the same as on r160. That suite lives in om-pose; the vendored copy
held only the three modules, so there was no suite here to move. Checks of these files here are the 3D View's own tests and the web
preview's pixel comparisons (`docs/3d/findings.md`).

om-pose is OpenMarch's own (private) repository, so these files ship under the
app's license. Its assets don't: see `../assets/om-pose/LICENSE` (ADR 0010
D-7, correction of 2026-10-11).
