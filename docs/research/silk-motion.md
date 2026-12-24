# Silk motion at 60 fps for about 40 flags

Research for wayfinder ticket `02-silk-motion` (map: 3D props, equipment,
uniforms and artwork). Terms follow the root `CONTEXT.md`: **Equipment**,
**Silk**, **Artwork**.

## Question

Which technique should animate silks so about 40 of them (and double swing
flags) hold 60 fps at 1080p on an integrated GPU alongside 300 performers:
vertex-shader procedural wave, baked cloth caches, GPU/PBD cloth simulation,
or a hybrid? What do comparable tools do, what does each cost in draw calls
and memory, and how does each handle a silk's Artwork texture and a silk
swap?

## Recommendation (short)

A **stateless vertex-shader wave** on the silk, added to the existing
instanced-skinning patch, driven per instance by values the window already
has (show clock, heading, ground speed), with analytic normals. Silks become
their **own instanced mesh** with a cloth material, apart from the metal
pole, and read their Artwork from **one texture array** indexed by a
per-instance layer attribute. A silk swap is a change to one integer per
instance. Baked caches stay possible later, only for specific flag work
(tosses, spins), through the same mesh. Do not simulate cloth.

## 1. Where the app is today (repo facts)

- The silk is a static rippled grid built on the CPU:
  `apps/desktop/src/view3d/core/instruments/guard.ts` (`silk()`): a sine
  ripple still at the pole and growing toward the fly, normals from finite
  differences, no UVs. Grid 56 × 36 cells at high (about 4,000 triangles a
  silk) and 6 × 4 at low (`SegmentCounts`, lines 54–76).
- The silk is one piece of the flag model, weighted rigidly to the right
  hand bone, drawn in the same `InstancedMesh` as the pole, one mesh per
  (look, detail tier): `window/performers/marchers/hornSet.ts`. Its color is
  the section color written as a vertex color
  (`instrumentGeometry.ts`, `PART_SILK = 24` in `core/instruments/mesh.ts`).
- That mesh uses the instruments' material: `MeshStandardMaterial` with
  metalness 1, roughness 0.25, patched by `instancedSkinning` from the bake
  texture (`instrumentGeometry.ts`, `instrumentMaterial`). **So today's silk
  is shaded as polished metal.**
- The vendored skinning requires WebGL2 and `WebGLRenderer`, not
  `WebGPURenderer`, because "the patch hooks three's shader chunks
  (skinbase_vertex, skinnormal_vertex, skinning_vertex)"
  (`vendor/om-pose/instanced-marchers.js` lines 48–49). It works through
  `onBeforeCompile` and replaces `#include <skinning_vertex>` (same file,
  lines 316–365), and the shader already has the show clock (`uCount`).
- Budgets (`docs/3d/design.md` §9): 60 fps at 1920 × 1080 on Iris Xe / M1,
  under 300 draw calls. Findings (`docs/3d/findings.md`): at most 32 draw
  calls per kit before instruments; the Fall Show demo, hs venue, high,
  measured **130 draw calls, 1.12 M triangles, about 49 fps** after the
  instrument LOD work. Frame time, not draw calls, is the scarce budget.
- Triangles per flag model (`findings.md`): flag6 4,736 / 288,
  doubleSwingFlag 9,472 / 576 (high / low). Forty 6 ft flags at high are
  about 190 k triangles, about a sixth of the measured frame's triangles,
  almost all of it silk.

## 2. What comparable tools show

- **Pyware 3D (Real View).** The 3D features page lists "fluid marching and
  visual animations", a "Double Sided Flag" in the equipment list, fabric
  files, and in version 11 "Changes to help with changing fabrics and
  equipment at the same time", with a paid Real View Store for custom assets
  and fabric (https://www.pyware.com/3d/). Silks are fabric image files
  applied in Document Options → Real View Perspective
  (https://www.testing.pyware.com/project-color/multicolor/, a Pyware
  testing subdomain gallery; the main gallery is
  https://www.pyware.com/fabric-gallery/). Nothing first-party says whether
  silks move; no claim of cloth simulation was found.
- **Drill Studio** (App Store listing, https://apps.apple.com/app/id1485526505):
  flags "can have textures set per sheet", "attached objects can now be
  changed sheet by sheet" (6.4.12), and 6.5.12 "adjusted how flags move
  physically"; earlier fixes for "textures and colors not carrying over when
  flags or hand tools were changed". So: per-page silk swap is table stakes,
  and some flag motion exists; the technique is not published.
- **Games.** Ghost of Tsushima handles "thousands of pieces of cloth" with
  simulations that "are not always perfectly accurate, but they are quite
  fast", tuned to the PlayStation GPU (GDC 2021, Rockenbeck,
  https://gdcvault.com/play/1027124/Blowing-from-the-West-Simulating). That
  is console compute, not WebGL2 on an integrated laptop GPU. The standard
  cheap path for vegetation and banners is procedural vertex animation:
  GPU Gems 3 ch. 6 argues simulation's "computational costs are too high for
  real-time applications" and that one can "approximate complicated
  underlying dynamics using noise or a series of periodic functions", which
  is "highly parallelizable and doesn't force us to retain information from
  the previous frame" and "works well with instancing"
  (https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-6-gpu-generated-procedural-wind-animations-trees).

## 3. The options compared

Numbers assume 40 silks, the current high grid (2,109 vertices) unless
stated, and one detail tier. "Draw calls" are extra over today.

### A. Vertex-shader procedural wave (recommended)

- **How.** In the instanced material's vertex stage, before skinning,
  displace each silk vertex along the silk's normal by a sum of two or three
  traveling sines in (u along the fly, v along the pole) with amplitude
  zero at the pole edge and growing toward the fly, exactly the shape
  `guard.ts` bakes today but with time in the phase. Per-instance inputs:
  the show clock (already `uCount`), a per-instance phase seed, and ground
  speed and heading change (the window computes `xz` and `heading` every
  frame in `hornSet.writeFrame`) to raise amplitude and frequency when the
  marcher moves and to trail the silk away from travel. Normals come from the
  analytic derivative, as `guard.ts` already does on the CPU.
- **Cost.** About 20–40 extra ALU per silk vertex; 84 k vertices for 40
  silks at today's high grid, trivial next to 300 skinned bodies. No extra
  memory beyond one float attribute (u,v already needed for Artwork). Zero
  CPU per frame beyond the instance data the window already writes.
- **Determinism.** Stateless: frame t depends only on t and the instance's
  state, so scrubbing, seeking and backward playback are exact, as GPU Gems
  3 ch. 6 notes. This fits OpenMarch's scrub-driven editor.
- **Weakness.** It reads as wind on a held flag, not as cloth reacting to a
  spin or toss. Fine while holds are constant (`instruments.md` §5); see D.

### B. Baked cloth caches (vertex animation textures)

- **How.** Simulate offline (Blender/Houdini), store per-frame vertex
  positions (and normals) in a float texture, play back in the vertex
  shader. SideFX documents the format: soft-body mode for "consistent
  topologies; they simply deform", position and rotation (normal)
  textures, HDR (EXR) recommended "if your performance budget can afford
  it", and limits including "texture memory budgets on lower-end hardware"
  and "limited real-time interactivity"
  (https://www.sidefx.com/docs/houdini/nodes/out/labs--vertex_animation_textures-3.0.html).
  three.js's own per-instance morph path (`setMorphAt`, `morphTexture`) is
  the in-engine cousin: 1,024 instances, one draw call, each at its own clip
  time (https://github.com/mrdoob/three.js/blob/dev/examples/webgl_instancing_morph.html).
- **Cost.** Position + normal as RGBA16F = 16 bytes per vertex per frame. A
  2 s loop at 30 fps on the current high grid: 2,109 × 60 × 16 ≈ 2.0 MB per
  clip; on a 24 × 16 grid (425 vertices) ≈ 0.4 MB. Shared by every silk
  playing that clip; draw calls unchanged. It joins the same float-texture
  memory fight the bake already has (`findings.md`: 9 MB typical, 48–187 MB
  ceiling).
- **Weakness.** A loop cannot respond to the marcher's speed or turns, so
  it reads canned; each flag move is a separate authored asset. Good for
  scripted flag work later, poor as the default.

### C. Real cloth simulation (PBD / Verlet, CPU or GPU)

- **The method.** Position Based Dynamics works directly on positions, is
  controllable, and was built for "a real time cloth simulator which is part
  of a physics software library for games" (Müller et al., VRIPHYS 2006,
  https://matthias-research.github.io/pages/publications/posBasedDyn.pdf).
- **GPU in three.js.** The current example, `webgpu_compute_cloth`, runs 961
  Verlet vertices and 3,660 springs at 360 steps a second (six steps, two
  compute dispatches each, per frame), and requires WebGPU: it throws "No
  WebGPU support" and carries "TODO: Fix example with WebGL backend"
  (https://github.com/mrdoob/three.js/blob/dev/examples/webgpu_compute_cloth.html).
  The app's renderer is WebGL2 `WebGLRenderer` and its skinning patch cannot
  move to `WebGPURenderer` without a rewrite (§1). On WebGL2 the only GPU
  route is render-to-texture ping-pong (`GPUComputationRenderer`, as in
  `webgl_gpgpu_birds`), WebGL2 having no compute shaders (it is GLSL ES 3.00,
  https://registry.khronos.org/webgl/specs/latest/2.0/). For 40 silks that
  is on the order of 6 substeps × several constraint passes = tens of extra
  full-screen-quad passes per frame on an integrated GPU already at 49 fps.
- **CPU.** three's Ammo soft-body cloth example is 336 nodes with 10
  velocity and 10 position iterations, copies every node across the WASM
  boundary and calls `computeVertexNormals()` each frame
  (https://github.com/mrdoob/three.js/blob/dev/examples/physics_ammo_cloth.html).
  At 40 silks × about 1,000 nodes that is 40 k nodes × substeps ×
  iterations on the main thread plus re-uploading about 2 MB of positions
  and normals per frame, and it breaks instancing (each silk its own
  geometry, so about 40 draw calls).
- **Determinism.** Stateful: seeking to a page needs a warm-up run from a
  rest state, and scrubbing backwards is not physical. This is the deciding
  problem for an editor, more than cost.
- **Verdict.** Rejected for this version.

### D. Hybrid

Procedural wave as the default; a VAT clip (B) blended in only for named
flag work once equipment moves exist (the map's open timing question). Same
silk mesh, same texture array, one more texture. This is the growth path,
not the first build.

## 4. Artwork and silk swaps under A

- **UVs.** The silk grid gets UVs (u from pole to fly, v bottom to top). The
  wave needs (u, v) anyway, so one attribute serves both.
- **Separate silk mesh.** Split the silk piece out of the pole's
  `InstancedMesh` into a silk `InstancedMesh` per detail tier, with a cloth
  material (`MeshStandardMaterial` metalness 0, roughness about 0.6–0.8,
  `side: DoubleSide`; `MeshPhysicalMaterial` sheen is the fancier option,
  ticket 10's call). Cost: at most +2 draw calls total (near and far tier),
  not per look, if all silks share one material and one texture array.
- **One texture array.** Every Artwork in use loads as a layer of one
  `DataArrayTexture` (or a compressed KTX2 array), sampled as
  `texture(map, vec3(uv, layer))`
  (https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray.html,
  https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray_compressed.html).
  Layers share one size, so imports are resampled to the catalog's silk
  aspect (36 × 54 in is 2:3), consistent with the map's "flagged or
  converted, never silently stretched" rule: a mismatched image is fitted
  and the user told. A new Artwork arriving mid-session uploads one layer
  with `addLayerUpdate(layer)` instead of the whole array
  (https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray_layerupdate.html).
  WebGL2 guarantees at least 256 layers and 2048² textures (OpenGL ES 3.0
  minimums, which WebGL 2 inherits).
- **Swap.** A per-instance integer attribute `silkLayer` (an
  `InstancedBufferAttribute`) names the layer. A silk swap at a page is
  writing one number for that instance at the swap moment; no geometry or
  material rebuild, no draw-call change. Double swing flags carry two
  layers (left and right silk) or one shared; the piece id picks which.
- **Front and back.** Real silks are dye-through printed, so the back is the
  mirror image: sample the same (u, v) on both sides, as a double-sided surface
  does by itself. A truly double-sided silk (Pyware's "Double Sided Flag") is a
  second layer index for the back, chosen with `gl_FrontFacing`, with u flipped
  so the back design reads the right way.
- **Section color only.** A silk with no Artwork uses a 1 × 1-equivalent
  white layer times the section color, so the current look stays the
  default.

## 5. Cost estimate for the recommendation

| Item           | Estimate                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw calls     | +2 (silk near and far tiers), regardless of how many silks or Artworks                                                                                                                                                          |
| Vertex work    | about 30 ALU × silk vertices; negligible                                                                                                                                                                                        |
| Triangles      | cut the high silk grid from 56 × 36 to about 24 × 16 (768 tris); a smooth analytic wave does not need 4,000 triangles. 40 silks drop from about 160 k to about 31 k triangles, a net _saving_ against the measured 1.12 M frame |
| Low tier       | raise from 6 × 4 to about 12 × 8 (192 tris) so the wave still reads; fade amplitude to zero past `HORN_FAR_M`                                                                                                                   |
| Texture memory | per layer RGBA8 with mips: 512 × 768 ≈ 2.1 MB, 1024 × 1536 ≈ 8.4 MB. A show with 12 distinct Artworks: 25 MB at 512 × 768, 100 MB at 1024 × 1536. KTX2/Basis (UASTC → BC7/ASTC) cuts this by about 4×                           |
| CPU per frame  | one float per instance for speed/turn, written where `writeFrame` already writes matrices                                                                                                                                       |

## 6. Risks

- **Not measured.** No GPU in the research session; frame cost is reasoned,
  not timed. The 49 fps hs/high figure means any addition must be measured
  on M1 / Iris Xe.
- **Silk resolution vs memory.** 1024 × 1536 per Artwork across many custom
  silks quickly passes 100 MB uncompressed. Needs a cap in the texture budget
  (map: "Not yet specified").
- **Vendored shader.** The wave goes in the `onBeforeCompile` chain beside
  `instancedSkinning`; it must be inserted before `skinning_vertex` so the
  hand bone carries the waved silk. Same om-pose divergence caveat as part
  ids (`instruments.md` §8).
- **Shadows.** A moving silk in the shadow pass costs the same vertex work
  again; today flag meshes have `castShadow = false`, keep it.
- **Look.** A pure sine wave can read mechanical; mix two or three
  frequencies with a per-instance phase. Whether that reads as silk is
  ticket 10's question.
- **Flag work.** Tosses and spins need option D and a hold change; out of
  scope until equipment moves and their timing are specified.

## Sources

- https://www.pyware.com/3d/
- https://www.pyware.com/fabric-gallery/
- https://www.testing.pyware.com/project-color/multicolor/
- https://apps.apple.com/app/id1485526505
- https://gdcvault.com/play/1027124/Blowing-from-the-West-Simulating
- https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-6-gpu-generated-procedural-wind-animations-trees
- https://www.sidefx.com/docs/houdini/nodes/out/labs--vertex_animation_textures-3.0.html
- https://matthias-research.github.io/pages/publications/posBasedDyn.pdf
- https://github.com/mrdoob/three.js/blob/dev/examples/webgpu_compute_cloth.html
- https://github.com/mrdoob/three.js/blob/dev/examples/physics_ammo_cloth.html
- https://github.com/mrdoob/three.js/blob/dev/examples/webgl_instancing_morph.html
- https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray.html
- https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray_compressed.html
- https://github.com/mrdoob/three.js/blob/dev/examples/webgl_texture2darray_layerupdate.html
- https://github.com/mrdoob/three.js/blob/dev/examples/webgl_gpgpu_birds.html
- https://registry.khronos.org/webgl/specs/latest/2.0/
- Repo: `docs/3d/design.md` §9, `docs/3d/findings.md`, `docs/3d/instruments.md`,
  `apps/desktop/src/view3d/core/instruments/guard.ts`,
  `apps/desktop/src/view3d/window/performers/marchers/{hornSet,instrumentGeometry}.ts`,
  `apps/desktop/src/view3d/vendor/om-pose/instanced-marchers.js`
