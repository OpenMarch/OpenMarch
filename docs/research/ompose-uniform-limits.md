# om-pose limits: per-part colors, artwork and custom rigged uniforms

Research for wayfinder ticket `04-ompose-uniform-limits` (map: 3D props,
equipment, uniforms and artwork). Terms follow the root `CONTEXT.md`
(Uniform, Artwork, Library).

Question: what can the vendored om-pose renderer, its uniform shader, the v4u
bodies and the v4 skeleton do today, and what would change to support
(a) per-part colors for many uniforms per show, (b) UV-mapped **Artwork** on
a uniform part, and (c) a user-made rigged uniform GLB skinned to the v4
skeleton? What does each extra uniform variant cost in draw calls and bake
rows?

Sources are the repo at commit `729f53dc` (branch `3d/architecture-props`),
the vendored om-pose files at om-pose commit `87cc16e8`, the GLB assets
(read directly: glTF JSON chunk and binary accessors), and three r186.1
(`node_modules/three`).

## 1. What ships today

### 1.1 The vendored code

| File (under `apps/desktop/src/view3d/vendor/om-pose/`) | Upstream path                  | Role                                                                                                                                                               |
| ------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `uniform-shader.js`                                    | `uniforms/uniform-shader.js`   | `createUniformMaterial`: a `MeshStandardMaterial` whose `onBeforeCompile` replaces the base color with `uniformColor()`, painted by part id and rest-pose position |
| `instanced-marchers.js`                                | `render/instanced-marchers.js` | `bakeClips` (clip texture), `instancedSkinning` (vertex-shader patch), `instancedGeometry`, `writeMarcher`, `blockGeometry`                                        |
| `step-blend.js`                                        | `render/step-blend.js`         | step size / direction picking (not relevant here)                                                                                                                  |

All three are copied unchanged from `github.com/OpenMarch/om-pose` (private,
OpenMarch-owned) at commit `87cc16e816f0d4a074098b9cb27fdb9431c95dac`. The
vendor rule: "Don't edit the `.js` files here: change them in om-pose and copy
them again" (`vendor/om-pose/README.md`). The `.d.ts` files are app-written.
The assets come from om-pose's `assets/body-v4u/*.glb` and
`out/body/animations/*.glb` (`assets/om-pose/SOURCE.json`). The Blender side
(the v4 rig, `blender/retarget_v4.py`, the body export) lives upstream too
(`instanced-marchers.js` lines 168–176 cite it). om-pose's
`docs/openmarch-3d.md` is the specification (ADR 0002 D-7).

### 1.2 The bodies (inspected GLBs)

All seven `apps/desktop/src/view3d/assets/om-pose/bodies/*.glb`
(249,144 bytes each), exported by "Khronos glTF Blender I/O v5.2.40":

- **One mesh, one primitive, one material** (`"Uniform"`, a flat grey
  `baseColorFactor`, no textures, no images, `doubleSided: true`).
- **Vertex attributes: `_PART`, `POSITION`, `NORMAL`, `JOINTS_0`,
  `WEIGHTS_0`. No `TEXCOORD_0`: the bodies have no UVs.** No tangents, no
  vertex colors, no morph targets.
- 4,788 vertices, 5,388 indices (1,796 triangles). The vertex count is close
  to 3× the triangle count: the mesh is almost fully split per face, which
  matches the shader's `flatShading: true`.
- One skin, 23 joints: `root`, `DEF-spine` … `DEF-spine.006` (no `.005`),
  `DEF-shoulder/upper_arm/forearm/hand.L/R`, `DEF-thigh/shin/foot/toe.L/R`.
- **The inverse bind matrices are byte-identical across all seven bodies**
  (same MD5). Positions, joint indices, part ids and index order all differ:
  the bodies share a skeleton and a vertex count but not a vertex layout or a
  shape.
- `_PART` per-vertex histogram (neutral-average): 0 skin 492, 1 jacket 828,
  2 sleeves 492, 3 pants 1,044, 4 shoes 360, 5 gloves 192, 6 eyes 120,
  7 shako 48, 8 plume 60, 9 visor 48, 10 aussie crown 48, 11 aussie brim 60,
  12 cape 348, 13–15 placeholder trumpet/mellophone/baritone 216 each.
  Part ids 0–15 are documented in `uniform-shader.js` lines 5–9. GLTFLoader
  lowercases custom attributes, so the shader reads it as `_part`.

The block bodies (`low` quality) are built in code by `blockGeometry`
(`instanced-marchers.js` lines 624–700): `position`, `normal`, `skinIndex`,
`skinWeight`, `_part`. No UVs either.

The clip packs (`clips/clips-hNNN.glb`) carry 305 animations each and no
mesh or skin.

### 1.3 How the uniform shader paints

`uniform-shader.js`:

- 10 palette slots (`PALETTE_SLOTS`: primary, secondary, accent, trim,
  pants, shoes, gloves, hat, plume, visor), each a `vec3` material uniform,
  plus `uSkin`, `uMetal` and option floats (stripe, collar, cuffs, mirror,
  hat, hat type, cape, instrument).
- 6 styles (`classic`, `sash`, `plastron`, `military`, `split`, `fade`), each
  a branch in `uniformColor()`.
- Part → color is fixed in GLSL: skin → `uSkin`, shoes → `uShoes`, gloves →
  `uGloves`, eyes → black, pants → `uPants` with an `uAccent` seam stripe,
  jacket and sleeves → `uPrimary` patterned by the style, hats → `uHat` /
  `uTrim` / `uPlume` / `uVisor`, cape → `uSecondary` / `uTrim`. Parts a look
  doesn't wear are `discard`ed.
- **Patterns need no UVs.** They are functions of `vRest = position` (the
  vertex's rest-pose position in metres, glTF axes, captured before
  skinning) against hard-coded v4 landmarks (`L`: collar 1.42 m, belt
  0.97 m, wrist, hip, ankle). The file header: "Patterns are drawn in the
  body's rest pose … so they ride the animation with no UVs and stay sharp at
  any distance."
- `customProgramCacheKey` is the constant `"om-uniform-v1"` (plus
  `|baked-instances|23|1` after `instancedSkinning`), so every uniform
  material shares **one compiled program**. A new uniform costs uniform
  uploads, not a shader compile.

### 1.4 How marchers are grouped and baked

`apps/desktop/src/view3d/window/performers/marchers/marcherBodies.ts`:

- Slots are grouped by `${bodyType}|${uniformKey(look)}` at `high` and by
  `uniformKey(look)` at `low` (lines 302–317). **One `InstancedMesh` per
  group**, so one draw call per (body type in use × look).
- One material per distinct look (`materialByLook`, lines 318–334):
  `instancedSkinning(THREE, createUniformMaterial(...), bake)`.
- `uniformKey(look)` is `JSON.stringify(look)` (`core/marchers/looks.ts`
  line 265), and `UniformLook.options` includes `carry` and `hold`. A "look"
  today is uniform + instrument + hold, not just the uniform.
- Each mesh's index is filtered to the parts the look shows
  (`visibleIndex`, lines 88–108, using `partVisible` in `looks.ts`).
- Instruments: `HornSet` (`hornSet.ts`) adds one group per look, two meshes
  (near/far detail) at `high`.
- Skin tone is per instance (`aSkin`); `instancedSkinning` rewrites the
  shader's `if (part == 0) return uSkin;` to `vSkinTone`
  (`instanced-marchers.js` lines 358–372). Nothing else in the look is per
  instance.

The bake (`bakeClips`, `instanced-marchers.js` lines 58–166;
`bakeForBodies`, `marcherBodies.ts` lines 235–264):

- One `RGBAFormat`/`FloatType` `DataTexture`. A texture row is one clip
  sample: 23 bones × 4 texels × 16 bytes = 1,472 bytes. A bake entry is one
  (clip × hold) pair, `frames + 1` texture rows. Rows wrap into 2048-row
  columns.
- The skinning matrix baked per bone is
  `bindMatrixInverse · boneWorld · boneInverse · bindMatrix` of **the first
  body's** skin (lines 87–104); the vertex shader indexes it with each
  vertex's `skinIndex` (lines 267–271, 289–299). This is only correct for a
  mesh whose joint order, inverse bind matrices and bind matrix match the
  baking body: "a body on another skeleton needs its own bake" (lines 49–51).
- **Bake entries are keyed by clip and hold, never by uniform.** Uniforms add
  no rows. Holds do (`instruments.md` §5, §8).
- Measured: Fall Show 2026 demo (385 marchers) bakes 1,963 entries,
  126.6 MB, 1.05 s (`docs/3d/findings.md`, 2026-10-09). Its body meshes are
  86 draws "(7 body types times looks)" and the frame was 130 draws total
  (`findings.md`, draw-call table).
- No shadow pass for the instanced skinning (`marcherBodies.ts` lines
  377–380; `instanced-marchers.js` line 51).

### 1.5 Budgets

`docs/3d/design.md` §9: 60 fps at 1080p on an integrated GPU with 300
performers; under 300 draw calls in any kit.

## 2. (a) Many per-part-colored uniforms

**Supported today.** Yes, within om-pose's fixed vocabulary: 10 palette
slots, 6 styles, the options, and 16 fixed part ids. Any number of looks can
exist; `setUniform` restyles one live. What can't be expressed: a color per
part beyond the slot mapping (jacket and sleeves both take `primary`; the
cape is always `secondary`), a new garment shape (only the geometry in the
GLB exists: shako, aussie, cape), and different colors per part per
performer (only skin tone is per instance). The app only ever produces
`classic` with fixed white/gold/navy (`sectionUniform`, `looks.ts` lines
206–237); the show stores no uniform yet (ADR 0002 D-7 "Defaults with no
schema change").

**Cost per extra uniform variant, as built.**

|                                              | `high`                                                 | `low` |
| -------------------------------------------- | ------------------------------------------------------ | ----- |
| Body draw calls                              | +1 per body type its wearers use (up to +7)            | +1    |
| Instrument draw calls (if the wearers carry) | +2 (near and far)                                      | +1    |
| Bake rows                                    | 0                                                      | 0     |
| Shader programs                              | 0 (shared cache key)                                   | 0     |
| Index buffers                                | +1 small filtered index per mesh when parts are hidden | same  |

So a show with G guard uniforms and S band uniforms costs about
7·(G + S) body draws at `high`. Per-performer overrides and per-page uniform
changes (both in `CONTEXT.md` **Uniform**) make it worse, since every
distinct (uniform, hold, carry) is a look. 300 performers in 20 distinct
looks is ~140 body draws plus horns, half the 300-call budget, before the
venue.

**What would change to flatten it.** Make the look a per-instance value
instead of a per-material one:

1. Put every look's palette in a small `DataTexture` (one row per look,
   ~12 texels: 10 slots + metal + option bits) and add a per-instance
   `aLook` index, read in `uniformColor()` with `texelFetch`. Style becomes
   per instance too (it's already a uniform `int` switch).
2. Stop part-filtering the index per look (`visibleIndex`); hide parts by
   `discard` per instance, as the shader already does, or keep a few
   filtered variants (hat / no hat) only.

Result: one draw per body type at `high` (7 total) and 1 at `low`, whatever
the number of uniforms; 0 bake rows; palette texture is negligible
(N × 12 × 16 bytes). Cost: every instance skins the hidden parts' triangles
(the 648 placeholder-instrument vertices and the unused hats/cape, ~35% of
the 4,788) before discarding them, which `visibleIndex` was added to avoid;
measure on the integrated-GPU target before choosing. A middle path: group
by (body type × visible-part set) and color per instance, which keeps the
filtering and still collapses all same-shape looks into one draw.

**Where it lands.** The texture-palette path changes `uniform-shader.js` and
`instanced-marchers.js` (`instancedGeometry` adds the attribute,
`writeMarcher` writes it, the skin-line rewrite generalizes): **upstream
om-pose**, then re-vendor. The interim can be an app-side `onBeforeCompile`
chain over the vendored material, as `instruments.md` §4 already allows for
new part ids. The look/uniform data model, grouping and storage are **app**
(`core/marchers/looks.ts`, `marcherBodies.ts`, a schema migration).

## 3. (b) UV-mapped Artwork on a uniform part

**Supported today.** No. The bodies have no `TEXCOORD_0` (§1.2), the block
bodies have none, and the uniform material has no `map`. Setting
`material.map` alone would not work anyway: in three r186's
`meshphysical.glsl.js` the uniform shader's replacement line
`vec4 diffuseColor = vec4( uniformColor(), opacity );` (line 168) is
followed by `#include <map_fragment>` (line 175), which multiplies the map
over every part, skin and hats included; and without a `uv` attribute the
map samples a constant.

**What would change.** Two routes; both keep 0 bake rows.

1. **Projected artwork in rest space (no UVs).** Same technique the styles
   already use: in `uniformColor()`, for a chosen part, project `vRest`
   onto a plane (e.g. the chest, along +Z, a rectangle given in metres) and
   sample the **Artwork** texture there, masked by part and front/back. It
   fits `CONTEXT.md` **Artwork** ("authored against that surface's
   real-world size") exactly, since rest space is metres. It works on the
   block bodies too, and on all seven body types with one texture (rest-pose
   landmarks are shared). Limits: a planar projection stretches where the
   torso curves away from the plane (sides of the chest, sleeves); a
   cylindrical projection about the body's vertical axis covers a full
   wrap. Slot rectangles must be authored per body type if the shapes
   differ enough to matter (they share bounds within a few mm, §1.2, but not
   shape).
2. **Real UVs.** Unwrap the v4u bodies in Blender upstream and re-export
   with `TEXCOORD_0`. `instancedGeometry` copies every source attribute
   (`instanced-marchers.js` lines 383–384), so the UVs reach the shader with
   no renderer change. The uniform shader then needs a part-masked texture
   sample in `uniformColor()` instead of `map`. Each body type gets its own
   unwrap (the vertex layouts differ), and artwork authored against "real
   size" needs a known texel density per UV island. The block bodies would
   need UVs generated in `blockGeometry`.

**Cost per variant.** A per-material texture keeps today's grouping: +1 to
+7 draws per uniform variant with artwork (as in §2), plus the texture's
GPU memory (a 1024² RGBA8 with mips is ~5.6 MB; integrated GPUs share system
RAM, and the map's open question on texture budgets applies). Per-instance
artwork without more draws needs a `DataArrayTexture` (all artwork at one
size, one layer per artwork) indexed by an instance attribute alongside
`aLook` from §2. 0 bake rows in every case.

**Where it lands.** Rest-space projection: `uniform-shader.js`, **upstream
om-pose** (or an app-side `onBeforeCompile` patch meanwhile). Real UVs:
the body export, **upstream om-pose** (`assets/body-v4u`), plus the shader.
Artwork import, slot declaration, real-size validation and storage: **app**.

## 4. (c) A user-made rigged uniform GLB on the v4 skeleton

**Supported today.** No import path exists, and the renderer's preconditions
are strict. For a user mesh to play the shared bake it must have:

1. `JOINTS_0` indices in the **bake skeleton's joint order** (the shader
   indexes the texture by `skinIndex` directly).
2. The **same inverse bind matrices** (byte-identical across the shipped
   bodies, §1.2) and the same `bindMatrix` (mesh node transform at bind).
3. At most 4 influences per vertex: GLTFLoader maps only `JOINTS_0` /
   `WEIGHTS_0` (`GLTFLoader.js` lines 2286–2287).
4. One primitive per mesh, or it costs a draw per primitive.
5. Something for the material to paint with. Without `_PART`, WebGL feeds
   the missing attribute as 0, so the uniform shader paints the whole mesh
   as skin.

`instancedSkinning` already accepts a plain `MeshStandardMaterial`
("Patch a MeshStandardMaterial (plain, or from uniform-shader.js)",
`instanced-marchers.js` line 316), so a textured user material can be
instanced and skinned from the bake today; GLTFLoader brings its `uv` and
`map`. What breaks is everything about fit and paint.

**The hard problem: seven body shapes.** The bodies share the skeleton but
not the shape. A garment modelled over one body intersects or floats on the
others. Options:

- **Full-body replacement** (the GLB is the whole performer, skin
  included): simplest to render, but the performer's body type is lost, and
  per-instance skin tone only survives if the GLB carries `_PART` 0 on skin.
- **Garment layered over a v4u body**: one GLB per body type (seven
  authored fits), or one fit plus a per-body correction (shape keys or a
  rest-space displacement toward each body) produced in the starter kit.
  Layering also needs the body's covered triangles hidden (part filtering
  does this for whole parts only) to avoid z-fighting.
- **Constrain to the starter kit**: the official Blender starter kit ships
  the seven v4u bodies, the rig, and a `_PART` paint step, so creators fit
  each body type and export per type. This is the only path that keeps the
  per-section palette, skin tone and the existing grouping.

**What the app must do at import.** Validate the skeleton by joint names
(dots dropped, as GLTFLoader names them); remap `JOINTS_0` to the bake order
if only the order differs; if the bind pose differs, re-bind (move each
vertex into the v4 bind pose through its own skin, then adopt the v4
inverse bind matrices) or reject; bake the mesh's node transform into
positions; merge primitives; cap influences at 4; require or synthesize
`_PART`. A mesh that can't be re-bound must not be given its own bake: that
re-bakes every played row for its own skeleton (the demo's 126.6 MB again),
and `bakeClips` takes only the first skinned mesh's skeleton.

**Cost per variant.** Bake rows: 0 when it lands on the v4 skeleton;
a full second bake (every row again) if it doesn't. Draw calls: as a body
replacement, +1 per body type it is fitted to (or +1 if one fit is used for
everyone), times primitives; as a layered garment, the body meshes stay and
the garment adds +1 per (fit × look) group, like the horns. Shadows: none,
as for all instanced marchers. Triangles: unbounded unless the import caps
them; the shipped body is 1,796, and 300 performers in a 20k-triangle user
uniform is 6 M triangles.

**Where it lands.** Import, validation, re-binding, per-body-type fits and
the uniform data model: **app** (`core/` builders, ticket 01's glTF import).
The rig, the body shapes, the `_PART` convention and an export that
guarantees the joint order and bind pose: **upstream om-pose**, which owns
`assets/body-v4u` and the Blender scripts; the starter kit should be derived
from there so it can't drift. Per-instance look selection for user
uniforms reuses the §2 change upstream.

## 5. Summary table

|                                    | Today                                                                               | What changes                                                                                        | Draw calls per extra variant                                    | Bake rows                          | Where                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------- |
| (a) Per-part colors, many uniforms | Yes: 10 slots, 6 styles, 16 fixed parts; one material per look                      | Store looks; to scale, per-instance palette texture + `aLook`                                       | Today +1…+7 (`high`), +1 (`low`), +2/+1 horns. After: 0         | 0                                  | om-pose for shader/renderer; app for model/grouping  |
| (b) Artwork on a part              | No: no UVs on any body; `map` would tint every part                                 | Rest-space projection in `uniformColor()` (no UVs), or upstream UV unwrap + part-masked sample      | Same as (a) per textured look; 0 with a texture array + `aLook` | 0                                  | om-pose for shader/bodies; app for import and slots  |
| (c) User rigged uniform GLB        | No import; renderer works only for meshes matching v4 joint order and inverse binds | Import validates, remaps, re-binds, merges, caps influences, adds `_PART`; seven fits per body type | +1 per fit (× primitives); layered garment +1 per group         | 0 on v4; a full second bake if not | App for import; om-pose for rig, bodies, starter kit |

## Sources

- `apps/desktop/src/view3d/vendor/om-pose/README.md`, `uniform-shader.js`,
  `instanced-marchers.js` (and `.d.ts`), at om-pose
  `87cc16e816f0d4a074098b9cb27fdb9431c95dac`
- `apps/desktop/src/view3d/assets/om-pose/SOURCE.json`, `bodies/*.glb`,
  `clips/clips-h100.glb` (inspected with a glTF JSON/accessor reader)
- `apps/desktop/src/view3d/core/marchers/looks.ts`
- `apps/desktop/src/view3d/window/performers/marchers/marcherBodies.ts`,
  `hornSet.ts`, `marcherAssets.ts`, `useMarcherBodies.ts`
- `docs/adr/0002-3d-view.md` D-7; `docs/3d/design.md` §8, §9;
  `docs/3d/instruments.md` §4, §5, §8; `docs/3d/findings.md`
- three r186.1: `src/renderers/shaders/ShaderLib/meshphysical.glsl.js`
  lines 168–175; `examples/jsm/loaders/GLTFLoader.js` lines 2280–2288
- om-pose upstream: https://github.com/OpenMarch/om-pose (private;
  `docs/openmarch-3d.md`, `assets/body-v4u`, `blender/retarget_v4.py`, not
  read here)
