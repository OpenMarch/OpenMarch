# glTF/GLB import for the 3D View

Research for wayfinder ticket 01 (`.scratch/3d-customization/issues/01-gltf-import.md`
on `3d-architecture-props`). Question: what a robust import pipeline for user-made
Blender assets looks like in this stack (three.js r186 in Electron 40, om-pose's
instanced renderer), covering validation, compression, attach points, stretchable
axes, and skinned meshes. Terms follow `CONTEXT.md` (Prop, Equipment, Uniform,
Artwork, Library, Silk).

Checked 2026-10-11 against three 0.186.1 (installed), gltf-transform 4.5.1,
gltf-validator 2.0.0-dev.3.10, and the Blender 5.2 LTS manual.

## 1. What the app has today

- **three r186, GLTFLoader only.** `apps/desktop/package.json` pins
  `"three": "^0.186.1"` (installed 0.186.1). The only loader in use is
  `GLTFLoader` (`src/view3d/window/performers/marchers/marcherAssets.ts`),
  which loads om-pose's bundled bodies and clip packs. It sets no
  DRACOLoader, KTX2Loader or MeshoptDecoder, and the bundled GLBs use no
  extensions.
- **CSP blocks WebAssembly.** `apps/desktop/index.html`, shared by the editor
  and the 3D View window, sets
  `script-src 'self' 'unsafe-inline' …; worker-src 'self' data: blob:;`.
  This has neither `'unsafe-eval'` nor `'wasm-unsafe-eval'`. CSP3 §4.5.1
  (EnsureCSPDoesNotBlockWasmByteCompilation) says that such a `script-src`
  makes WebAssembly compilation throw `WebAssembly.CompileError`
  (https://www.w3.org/TR/CSP3/#can-compile-wasm-bytes). Since then: the 3D
  View window loads its own `apps/desktop/view3d.html`, whose policy still
  allows no WebAssembly. All three runtime
  decoders in three's addons use wasm:
  - `DRACOLoader` loads `draco_decoder.wasm` into blob workers
    (`examples/jsm/loaders/DRACOLoader.js`, `URL.createObjectURL(new Blob(...))`,
    `new Worker`). It has a slower pure-JS fallback (`decoderConfig.type = 'js'`),
    which I haven't tested under this CSP.
  - `KTX2Loader` runs the Basis transcoder (`libs/basis/basis_transcoder.wasm`)
    in blob workers and needs `detectSupport(renderer)` first.
  - `MeshoptDecoder` (`libs/meshopt_decoder.module.js`) calls
    `WebAssembly.instantiate` and has no JS fallback.

  ADR 0002 D-1 already rejected drei `<Text>` because it "runs blob workers,
  which conflicts with the offline rule and the CSP". **Any compressed format
  that needs decoding in the renderer therefore needs a CSP decision first.**

- **The om-pose v4u body, measured with gltf-validator on
  `bodies/neutral-average.glb`:** 1,796 triangles, 4,788 vertices, one
  material, one draw call, `maxInfluences` 4, **`maxUVs` 0 (no UVs at all)**.
  The skin has 23 joints (`root`, `DEF-spine` … the Rigify `DEF-` names), and
  its attributes are `_PART, POSITION, NORMAL, JOINTS_0, WEIGHTS_0`. Uniform
  patterns are drawn from rest-pose positions, not UVs
  (`vendor/om-pose/uniform-shader.js` header).
- **Instrument frame convention:** `core/instruments/model.ts` and `guard.ts`.
  The origin is at the right hand's grip, +Z runs along the pole, barrel or
  bell, and `leftGrip` is a point in that frame. Each piece rides one bone
  (`handR`, `handL` or `spine002`). Imported Equipment has to land in this
  same frame.
- **Budgets** (`docs/3d/design.md` §9): 60 fps at 1080p on Iris Xe / M1 with
  300 performers; under 300 draw calls in any kit; no network requests from
  the window.

## 2. Recommended pipeline

Normalize once at import time in Node, store the normalized GLB plus an
OpenMarch sidecar, and load that plain GLB in the renderer. The runtime path
stays as it is today: `GLTFLoader` with no decoders.

```
user .glb/.gltf
  -> [main or utilityProcess, Node: no CSP]
     1. parse + validate   gltf-validator (validateBytes)    -> errors block import
     2. feature gate       extensionsRequired vs our allow-list -> reject or strip
     3. decode             gltf-transform NodeIO + draco3dgltf + meshoptimizer
                           (Draco/meshopt inputs decoded here, never in the renderer)
     4. measure            bounds (getBounds), tris, texture sizes, joints/influences
     5. read OM metadata   OM_* nodes + extras.openmarch -> attach points, stretch zones, artwork slots
     6. convert-or-flag    units/axis, over-budget textures (resize), tris (flag / optional simplify)
     7. clean              dedup, prune, weld; sortPrimitiveWeights; drop unused UVs/attrs
     8. write              normalized .glb (no decoder-requiring extensions) + sidecar JSON
  -> Library stores normalized GLB + sidecar (+ the original, for re-import)
  -> [3D View window] GLTFLoader (no decoders) -> builders in core/
```

Why do this in Node:

- CSP doesn't apply in Node, so Draco and meshopt inputs can be decoded with
  `draco3dgltf` and `meshoptimizer`. These are the same dependencies
  `@gltf-transform/cli` 4.5.1 declares (`package.json` dependencies:
  `draco3dgltf`, `meshoptimizer`, `gltf-validator`, `sharp`, `ktx-parse`).
- Validation and measurement run once per import, not on every show load.
- The renderer keeps the ADR 0002 rule that `core/` builders are pure three.js
  and never touch Electron.

### 2.1 Validation

| Check                  | How                                                                                                                                                                                                                                                                                                                                                                                                                            | Rule (suggested; ticket 08 owns the numbers)                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Spec validity          | `gltf-validator` `validateBytes()`. Its report has `issues.numErrors/numWarnings/messages` and `info.extensionsUsed/extensionsRequired/resources[].image{width,height,format}`, plus `totalTriangleCount`, `totalVertexCount`, `drawCallCount`, `maxInfluences`, `maxUVs`, `hasSkins` (confirmed in the 2.0.0-dev.3.10 bundle; schema at https://github.com/KhronosGroup/glTF-Validator/blob/main/docs/validation.schema.json) | errors: reject. Warnings: show, don't block.                                                                                                                                         |
| Required extensions    | Spec §3.12: everything needed to load or render MUST be in `extensionsRequired`, and §3.2 says an asset "SHOULD NOT be loaded" if the client lacks one (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#specifying-extensions). r186 `GLTFLoader` only `console.warn`s "Unknown extension" for an unsupported required extension (GLTFLoader.js ~L535), so **the importer must enforce this itself**                 | outside the allow-list: reject, naming the extension                                                                                                                                 |
| Units / scale          | glTF: "The units for all linear distances are meters", +Y up, +Z forward, front faces +Z (spec §3.4). Measure world-space AABB with gltf-transform `getBounds(scene)`                                                                                                                                                                                                                                                          | compare against the declared kind's expected range (ticket 03/08). Off by ≈100× or ≈1000×: offer a cm/mm-to-m fix. Implausible either way: flag, never silently rescale (owner rule) |
| Orientation            | Blender's exporter option **Transform ‣ Y Up** ("Export using glTF convention, +Y up") is on by default                                                                                                                                                                                                                                                                                                                        | a Prop/Equipment whose AABB is tallest in Z instead of Y: flag "exported Z-up?"                                                                                                      |
| Triangles / draw calls | validator `totalTriangleCount`, `drawCallCount` (primitives)                                                                                                                                                                                                                                                                                                                                                                   | per-kind caps. Reference: one v4u body is 1,796 tris and 1 draw call. Each extra material is an extra draw call per instance group                                                   |
| Textures               | validator `resources[].image` width/height/format. WebGL2 guarantees only `MAX_TEXTURE_SIZE` ≥ 2048                                                                                                                                                                                                                                                                                                                            | cap at 2048 (convert: downscale). Non-power-of-two: keep the size; WebGL2 mipmaps and repeats it like any other. Uncompressed VRAM ≈ w·h·4·1.33 (2048² ≈ 22 MB, 1024² ≈ 5.6 MB)      |
| Skins                  | validator `hasSkins`, `maxInfluences`; skin `joints`                                                                                                                                                                                                                                                                                                                                                                           | only allowed for Uniform imports, see §4. `maxInfluences` > 4: renormalize to the top 4 (spec says clients "MAY support only a single set of up to four")                            |
| Unsupported content    | cameras, lights (`KHR_lights_punctual`), animations, morph targets on non-uniform kinds                                                                                                                                                                                                                                                                                                                                        | strip with a notice                                                                                                                                                                  |

Allow-list for the normalized output, all handled natively by r186 `GLTFLoader`
with no decoder: core glTF, `KHR_materials_unlit`, `KHR_texture_transform`,
`KHR_mesh_quantization` (but see the skin caveat in §4), `KHR_materials_emissive_strength`,
`EXT_texture_webp`. Draco and meshopt are accepted as input and decoded away.
`KHR_texture_basisu` input either gets transcoded at import (needs the KTX
tooling) or is rejected for v1. Other `KHR_materials_*` extensions load in
three, but they add shader cost, so the default is to strip them with a
notice. r186's full list is the `EXTENSIONS` table at GLTFLoader.js ~L629
(https://threejs.org/docs/pages/GLTFLoader.html).

### 2.2 Compression: what works here and what it costs

| Format                                   | three r186 support                                   | In this app                                                                                                                                  | Cost / benefit                                                                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KHR_draco_mesh_compression`             | `DRACOLoader` (wasm in blob workers, or JS fallback) | renderer: blocked by CSP (wasm). Node: `draco3dgltf`                                                                                         | smallest geometry on disk; decode CPU at every load; lossy quantization. Disk size barely matters for an offline local Library, so **decode at import, don't ship Draco**                                     |
| `EXT_/KHR_meshopt_compression`           | `MeshoptDecoder` (wasm, no fallback)                 | renderer: blocked by CSP. Node: `meshoptimizer`                                                                                              | fast decode, also compresses animation. **Decode at import**                                                                                                                                                  |
| `KHR_mesh_quantization`                  | native, no decoder                                   | works today                                                                                                                                  | smaller GPU vertex buffers (int16/int8 attributes). Caveat for skins (§4)                                                                                                                                     |
| `KHR_texture_basisu` (KTX2, ETC1S/UASTC) | `KTX2Loader` (Basis wasm in blob workers)            | renderer: blocked by CSP. Encoding needs the external KTX-Software `ktx` binary: gltf-transform's `etc1s`/`uastc` commands `spawn('ktx', …)` | **the only option here that cuts VRAM** (GPU-compressed BCn/ASTC/ETC, roughly 4–8× smaller than RGBA8). Costs: a CSP change (`'wasm-unsafe-eval'`), a native binary to ship for three OSes, and slow encoding |
| `EXT_texture_webp`                       | native (Chromium decodes WebP)                       | works today                                                                                                                                  | smaller on disk only. Same VRAM as PNG                                                                                                                                                                        |

**Recommendation:**

- **v1:** no runtime decoders and no CSP change. Store normalized GLBs with
  uncompressed geometry (optionally quantized for non-skinned meshes). Store
  textures as PNG/JPEG/WebP, capped by the per-kind resolution rules. VRAM is
  then controlled by the caps, not by compression.
- **v2, only if measured texture memory breaks the §9 budget:** allow
  `'wasm-unsafe-eval'` for the 3D View window only and adopt KTX2. The CSP is
  a shared `<meta>` in `index.html`, so a per-window policy probably means
  setting the header from main for `?view=3d` (unverified). Since then: the
  window has its own `view3d.html`, so its `<meta>` can change alone. The
  header that also applies comes from `DESKTOP_PAGE_CSP`
  (`src/security/appCsp.ts`) and needs the token for that page too; see
  [ktx2-wasm-sharp.md](ktx2-wasm-sharp.md) section 1. Encode with
  UASTC for Artwork, which needs fidelity, and ETC1S elsewhere. This is an
  ADR 0002 amendment item.

### 2.3 Textures and Artwork

Artwork is authored against a surface's real size (ticket 08). For models,
texture handling is resize and re-encode. `gltf-transform` `textureCompress`
uses `sharp` in Node, which is a native module needing Electron prebuilds. The
alternative is resizing in the renderer with `createImageBitmap` / OffscreenCanvas
and passing the bytes back.

The Blender exporter writes PNG/JPEG, or WebP with no fallback ("If WebP is
chosen, all textures will be saved as WebP, without any png/jpg fallback"),
per https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html.

## 3. Attach points, artwork slots and stretchable axes

### 3.1 No standard exists; use named nodes plus `extras`

- The Khronos registry (https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md)
  has no ratified or draft extension for sockets, attach points or stretch
  regions. The closest are `KHR_node_visibility`, `KHR_animation_pointer`,
  `KHR_physics_rigid_bodies` (draft), and `KHR_xmp_json_ld` (metadata/licensing,
  useful for the IP question).
- **`extras` is the sanctioned slot for application data.** Spec §5.16:
  "Application-specific data… extras SHOULD be a JSON object". The Blender
  manual says: "Custom properties … will be exported from most objects if the
  **Include ‣ Custom Properties** option is selected", that "These are stored
  in the extras field", and that extras "have no defined namespace". The
  option is **off by default**, so the starter kit must ship export presets.
  r186 `GLTFLoader.assignExtrasToUserData` copies object `extras` onto
  `Object3D.userData`; non-object extras are ignored with a warning.
- **Prior art for named empties:**
  - Unreal's FBX pipeline turns helper objects named `SOCKET_<MeshName>_##`
    into sockets
    (https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine).
  - Godot's importer uses name suffixes (`-col`, `-noimp`, …) as import hints
    (https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.html).
  - VRM (`VRMC_vrm`) maps humanoid bones by name in a vendor extension. This
    could be a future option if outside rigs must be retargeted.

### 3.2 Naming traps in three

`PropertyBinding.sanitizeNodeName` (r186 `src/animation/PropertyBinding.js`
L185) replaces whitespace with `_` and **deletes `[ ] . : /`**, and GLTFLoader
also makes names unique. `grip.R` becomes `gripR`, and Blender's duplicate
suffix `.001` merges into the name. om-pose already works around this for bones
(`armPose.ts`, `mirrorClip.ts`). **Rule:** OpenMarch node names use only
`[A-Za-z0-9_]`, and the importer reads names from the raw glTF JSON (via
gltf-transform in Node), not from three's sanitized `Object3D.name`.

### 3.3 Proposed OpenMarch convention (for ticket 08 / 11 to ratify)

- **Attach points:** empty nodes named `OM_<role>`, plus an optional
  `extras.openmarch` object on the node. The node's transform is the frame:
  origin and axes, with +Z along the pole or bell to match `model.ts`.
  - Equipment: `OM_grip_R` is required and becomes the instrument-frame
    origin, so the importer re-roots the model on it. `OM_grip_L` is
    optional and becomes `leftGrip`. `OM_mouthpiece` is optional.
  - Props: `OM_hold_R` / `OM_hold_L` if a performer can pick the prop up.
  - Silk mount: `OM_silk_top` / `OM_silk_bottom` on a pole.
- **Artwork slots:** a material, or a mesh with
  `extras.openmarch.artworkSlot = { id, widthM, heightM }`. Its UV0 must
  span 0–1 over the printable area at that physical size. The importer checks
  the slot's UV aspect against widthM:heightM and flags a mismatch.
- **Stretchable axes:** a 3D 9-slice. On the root node,
  `extras.openmarch.stretch = { x: [a, b], y: [c, d], z: null }` in metres, in
  model space. Vertices inside the `[a, b]` slab scale along that axis, and
  vertices outside it translate rigidly. Corners and caps keep their size,
  which is the 9-slice idea in 3D. This can be applied once per size on the
  CPU in a `core/` builder: a cheap, pure function that's easy to unit-test.
  Alternative for segment-built props (risers, platforms): split into
  `OM_cap_*` and `OM_mid_*` nodes and repeat or scale the middle. Axes with no
  zone never stretch: a size that needs them is flagged, never silently
  stretched (owner rule).
- **Validation:** the importer enforces required nodes per kind. For example,
  Equipment without `OM_grip_R` is flagged and the user picks a grip point in
  the importer. It also stores the parsed result in the sidecar, so the
  renderer never parses names.

## 4. Skinned meshes and om-pose's baked instanced skinning

How om-pose works (`vendor/om-pose/instanced-marchers.js`):

- `bakeClips` samples every clip into a float texture, four texels per bone
  per row, with matrices = `bindMatrixInverse · boneWorld · boneInverse[b] · bindMatrix`
  from **the bake mesh's** `boneInverses` and `bindMatrix`.
- The header comment: "All v4 bodies … share one skeleton (same joints, order
  and inverse bind matrices), so one bake serves them all; a body on another
  skeleton needs its own bake."
- The vertex shader reads `attribute vec4 skinIndex; attribute vec4 skinWeight`,
  so there is exactly one set of 4 influences.
- `instancedSkinning(THREE, material, bake)` patches any material through
  `onBeforeCompile`, so a textured `MeshStandardMaterial` could in principle
  ride it.
- `instancedGeometry` shares the source attributes. One `InstancedMesh` per
  (geometry, material) means one draw call per (uniform part variant ×
  body type × look).

So a user-made rigged Uniform GLB **can join the shared bake, with no extra
bake rows**, if all of the following hold. The importer can check each one:

1. **Joint names match the v4 skeleton** (the 23 `DEF-*`/`root` names). The
   importer remaps `JOINTS_0` from the GLB's `skin.joints` order to v4 order
   by name. The spec says joint order is defined by `skin.joints` and must
   match the IBM order, so a remap is legal. Unknown joints: reject, or bake
   their weight into their nearest v4 parent (flag).
2. **Rest pose matches**: the GLB's inverse bind matrices equal v4's within a
   tolerance (for example 1 mm, 0.1°). If they don't, the garment was bound
   to a different pose or scale and would distort. Flag it and point to the
   starter kit's v4 armature.
3. **≤ 4 influences per vertex**: the Blender manual's **Data ‣ Skinning ‣
   Bone influences** defaults to 4, and **Include All Bone Influences** must
   be off. Otherwise, renormalize to the top 4 at import.
4. **Mesh node transform is ignored for skins**. Spec §3.7.3: "the transform
   of the skinned mesh node MUST be ignored". Users who moved or scaled the
   mesh object without applying the transform get a surprise, so the
   starter kit says to apply transforms.
5. **Do not position-quantize skinned garments.** gltf-transform `quantize`
   rewrites the skin's IBMs to compensate (`transformSkin`, "Applies corrective
   scale and offset to skin IBMs", functions `src/quantize.ts`), which breaks
   check 2 and the shared bake. Skip quantization for skinned primitives, or
   dequantize them.
6. **Fit across body types**: there are 7 v4u body types with different
   shapes on one skeleton. A garment modelled on one body clips on the
   others. The options are per-body-type variants (×7 assets), shape keys or
   morph targets per body type (the shader doesn't read morphs today), or
   loose fits. This is the hardest product question, and it belongs to
   tickets 04 and 09.

What can't join the shared bake:

- A rig with a different skeleton, its own animations, or extra bones such as
  a cape with cloth bones or a plume with its own bones. These need their own
  bake (`bakeClips` on that rig), which costs a full set of rows for every
  clip played, roughly 5,700 rows per height class for all 161 clips (header
  comment), times the bone count in texels. They could also take a separate
  CPU `SkinnedMesh` path, which costs one draw call and one skeleton update
  per performer and doesn't scale to 300.
- **Recommendation for v1:** accept only v4-skeleton garments that pass
  checks 1–5. Reject other rigs with a clear message. Treat extra-bone
  accessories as out of scope, or as rigid parts attached to one v4 bone,
  like instruments today.

Other gaps for Uniforms:

- **UVs:** the shipped v4u bodies have `maxUVs` 0, so Artwork on the stock
  bodies needs UVs added in om-pose (ticket 04). A user garment can bring its
  own UV0, but the uniform shader paints by `_PART` and rest-pose position,
  not by texture, so a textured garment needs a material path the shader
  doesn't have yet.
- **Shadows:** the header says "Shadows need a depth material with the same
  patch (not done yet)". Imported garments share this gap.

## 5. Open risks and decisions for the owner

1. **CSP and wasm.** Keep v1 decoder-free (recommended), or amend ADR 0002 to
   allow `'wasm-unsafe-eval'` in the 3D window for KTX2. This decides whether
   VRAM is controlled by caps or by compression.
2. **Native dependencies in main:** `sharp` (texture resize), plus `ktx` only
   if KTX2 is adopted. Both need per-OS packaging with electron-builder.
   Draco, meshopt and gltf-validator are wasm or JS in Node and are fine.
3. **Garment fit across 7 body types** (§4 item 6). This is unresolved and
   may dominate the cost of rigged Uniforms.
4. **Stretch convention** (§3.3) is OpenMarch-specific, so Blender users
   need the starter kit's helpers or presets. Without them, adoption is
   doubtful.
5. **Blender's "Include Custom Properties" is off by default.** Without a
   preset, users silently lose every `extras` declaration. The importer
   should detect "no `extras.openmarch` and no `OM_*` nodes" and run the
   manual-pick flow.
6. **IP/licensing:** `asset.copyright` (core glTF) and `KHR_xmp_json_ld` can
   carry a license, which the importer can read and keep in the sidecar for
   the open IP question. Blender exports neither extension by default.

## Sources

- glTF 2.0 spec: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html (§3.4 units/axes, §3.7.3 skins, §3.12 extensions, §5.16 extras)
- Khronos extension registry: https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md
- glTF-Validator: https://github.com/KhronosGroup/glTF-Validator ; npm `gltf-validator` 2.0.0-dev.3.10 README and bundle
- three.js r186: `node_modules/three/examples/jsm/loaders/{GLTFLoader,DRACOLoader,KTX2Loader}.js`, `examples/jsm/libs/meshopt_decoder.module.js`, `src/animation/PropertyBinding.js`; docs https://threejs.org/docs/pages/GLTFLoader.html
- glTF Transform 4.5.1: https://gltf-transform.dev/cli , https://gltf-transform.dev/functions , https://gltf-transform.dev/modules/functions/functions/quantize ; npm `@gltf-transform/cli` / `functions` source
- Blender 5.2 manual, glTF 2.0: https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html
- CSP Level 3: https://www.w3.org/TR/CSP3/ (§4.5.1)
- Unreal FBX static mesh sockets: https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine
- Godot import name suffixes: https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.html
- Repo: `apps/desktop/index.html` (CSP), `src/view3d/vendor/om-pose/*`, `src/view3d/core/instruments/{model,guard,holds}.ts`, `docs/3d/design.md` §9, `docs/adr/0002-3d-view.md` D-1/D-7
