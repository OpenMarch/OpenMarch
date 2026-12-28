# KTX2 under the 3D window's CSP, and texture resizing at import

Research for wayfinder ticket `12-ktx2-wasm-sharp` (3D customization map).
It builds on [gltf-import.md](gltf-import.md),
which kept v1 decoder-free: no runtime decoders in the renderer, texture size
caps, and imports normalized in Node.

Versions checked: Electron 40.8.5 (Chromium 144.0.7559.236, Node 24.14.0),
three 0.186.1, sharp 0.35.5, @gltf-transform/functions 4.5.1, ndarray-pixels
5.2.0. Checked 2026-10-11.

## TL;DR

1. **Renderer KTX2 without wasm already works for one kind of file.** In
   three r186, `KTX2Loader._createTexture` only starts the Basis transcoder
   (wasm in blob workers) when the KTX2 file's `vkFormat` is
   `VK_FORMAT_UNDEFINED`, which means Basis ETC1S/UASTC. If the file already
   holds a GPU format (BC1/3/4/5/7, ASTC, ETC2, RGBA8) and has supercompression
   `NONE`, the loader calls `createRawTexture` on the main thread. That path
   needs no wasm and no CSP change. Zstd supercompression does need wasm
   (`ZSTDDecoder` in `libs/zstddec.module.js` calls `WebAssembly.instantiate`).
   So an import step that transcodes to BC7 KTX2 in Node gets the VRAM saving
   with no CSP change. The costs are bigger files on disk (BC7 is 1 byte per
   pixel and has no supercompression) and textures that only work on desktop
   GPUs, which is fine for an Electron app.
2. **Allowing Basis in the renderer takes `'wasm-unsafe-eval'` in
   `script-src`, in both places the policy is set today.** One is the `<meta>`
   in `apps/desktop/index.html`. The other is the
   `session.webRequest.onHeadersReceived` header in
   `electron/main/index.ts:193`. `worker-src blob:` is already allowed.
   KTX2Loader's blob workers inherit the page's CSP, so the keyword has to be
   on the page itself. The 3D window loads the same `index.html` (with
   `?view=3d`) on the default session. Scoping the change to the 3D window
   alone therefore needs a separate HTML entry for it, plus a header rule
   filtered by `webContentsId` or URL. (Since then: the separate entry exists
   and the header moved; see section 1.) The security cost is small: the policy
   already allows `'unsafe-inline'` scripts, and `'wasm-unsafe-eval'` doesn't
   allow `eval()` of JS strings. Chrome's own MV3 extension CSP has
   `'wasm-unsafe-eval'` in its required minimum, and VS Code ships the broader
   `'unsafe-eval'`.
3. **sharp is in practice already part of the plan.**
   `@gltf-transform/functions` (the import pipeline proposed in ticket 01)
   imports `ndarray-pixels` at the top of the module. `ndarray-pixels` 5.x has a
   hard dependency on `sharp ^0.35`, and its Node build imports sharp at
   module load. `prune` and the texture helpers call `getPixels`. The "fallback
   encoder" in `textureCompress` is also sharp, by way of `ndarray-pixels`. So
   the real choice is to ship sharp properly or to avoid
   `@gltf-transform/functions` in main. (Since then: the model import aliases
   `ndarray-pixels` away instead; see section 4.) sharp uses Node-API, so it
   needs no electron-rebuild, and it has prebuilds for every release target OpenMarch
   builds. Costs: about 19–20 MB unpacked per platform for libvips,
   `asarUnpack`, a Vite external, a `files` filter so builds don't ship other
   platforms' binaries, and signing libvips dylibs on macOS. It would be the
   desktop app's **first native runtime dependency**.
4. **Zero-dependency alternative: Electron's `nativeImage`.** It decodes PNG
   and JPEG, resizes (`quality: good | better | best`) and encodes PNG or JPEG
   in main. It adds nothing to the install. It has no WebP or AVIF output and
   no 16-bit support. It only works without sharp if the pipeline also avoids
   `@gltf-transform/functions`, using `@gltf-transform/core` with its own
   resize step instead.

**Recommendation:** keep the renderer wasm-free in v1 (no ADR 0002 CSP
amendment). If VRAM becomes the constraint, prefer **BC7 KTX2 transcoded in
Node** (no CSP change) over Basis in the renderer. For resizing, **adopt
sharp** in main or a utilityProcess, because the gltf-transform pipeline pulls
it in anyway and it handles WebP output and quality settings. Use
`nativeImage` only if the team rejects every native dependency and drops
`@gltf-transform/functions`.

---

## 1. The CSP today (repo facts)

Since then (checked 2026-12-24): the 3D window loads its own
`apps/desktop/view3d.html`, whose `<meta>` policy is
`script-src 'self' 'unsafe-inline'; worker-src 'self' data: blob:;`. The header
is `DESKTOP_PAGE_CSP` in `apps/desktop/src/security/appCsp.ts`. The packaged
app serves `app://openmarch`, where `electron/main/appProtocol.ts` sets it and
`onHeadersReceived` changes nothing; `onHeadersReceived` sets it in desktop
dev. The rest of this section is as of October.

- `apps/desktop/index.html:8-9` (meta):
  `script-src 'self' 'unsafe-inline' https://us-assets.i.posthog.com; worker-src 'self' data: blob:;`
- `apps/desktop/electron/main/index.ts:193-203` sets this header on every
  response in the editor window's session (the default session, with no URL
  filter):
  `script-src 'self' 'unsafe-inline' https://app.glitchtip.com https://us-assets.i.posthog.com; worker-src 'self' data: blob:;`
- `electron/main/view3dWindow.ts:202-234`: the 3D window uses
  `contextIsolation: true, nodeIntegration: false, sandbox: true` and no
  `partition`, so it shares the default session and the header above. It loads
  the same `index.html` (`loadFile(config.indexHtml, { query })` in production,
  the Vite dev URL in development). Navigation and popups are denied.
- Neither policy has `'unsafe-eval'` or `'wasm-unsafe-eval'`. No `default-src`
  is set, so `connect-src` is unrestricted. That matters because KTX2Loader
  fetches the transcoder with `FileLoader` (fetch).
- Side note: the `open-win` handler (`index.ts:710-724`) creates windows with
  `nodeIntegration: true, contextIsolation: false`. That is a much bigger hole
  than wasm compilation, and it's worth knowing about when weighing the CSP
  change.

### Both policies apply

CSP3 §3.3 (note): a `<meta>` policy "will be enforced along with any other
policies active for the protected resource". A request has to pass every
enforced policy, so `'wasm-unsafe-eval'` has to go into **both** the meta tag
and the header. Electron's security guide says the header is the preferred
mechanism, and that a meta tag is the option for `file://` loads, where you
can't set headers. The Electron `webRequest` docs don't say whether
`onHeadersReceived` fires for `file://` responses, so I haven't verified that.
Either way, the meta tag applies in production.

## 2. What `'wasm-unsafe-eval'` allows

- CSP3 §4.5.1 (EnsureCSPDoesNotBlockWasmByteCompilation): wasm byte
  compilation is blocked unless `script-src` (or the `default-src` fallback)
  contains `'unsafe-eval'` or `'wasm-unsafe-eval'`. Otherwise it throws
  `WebAssembly.CompileError`, and the violation's resource is `wasm-eval`.
- CSP3 §4.4.1 (the `eval()` path) checks only `'unsafe-eval'` and
  `'trusted-types-eval'`. So `'wasm-unsafe-eval'` allows wasm compilation and
  **not** JS string evaluation.
- Chromium has supported it since Chrome 97, according to MDN's `script-src`
  compatibility data. Electron 40 ships Chromium 144.

### Workers inherit the page's policy

KTX2Loader builds its worker from a blob URL:
`URL.createObjectURL(new Blob([body]))`, then `new Worker(workerSourceURL)`
(`examples/jsm/loaders/KTX2Loader.js:329-334`). The worker calls
`BASIS(BasisModule)` with the wasm binary that the main thread posted to it
(`KTX2Loader.BasisWorker`, `init(wasmBinary)`).

HTML spec, "initialize a worker global scope's policy container": unless the
URL is local and non-blob, the worker gets "the result of creating a policy
container from a fetch response". For a `blob:` URL, that returns "a clone of
response's URL's blob URL entry's environment's policy container". That is the
creating document's CSP. So:

- `worker-src ... blob:` (already present) lets the worker start.
- `'wasm-unsafe-eval'` has to be in the **document's** `script-src`. Nothing
  can be set separately for the worker.

### The exact change

```diff
- script-src 'self' 'unsafe-inline' https://us-assets.i.posthog.com; worker-src 'self' data: blob:;
+ script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://us-assets.i.posthog.com; worker-src 'self' data: blob:;
```

The same token goes in the `onHeadersReceived` string. To keep it **out of the
editor**:

1. Give the 3D window its own HTML entry (for example `view3d.html`) with its
   own meta tag. Today it reuses `index.html?view=3d`, so editing that meta
   changes both windows.
2. In `onHeadersReceived`, pick the policy by `details.webContentsId` (the 3D
   window's `webContents.id`) or by URL. `details.webContentsId` and
   `details.webContents` are documented, though optional. A dedicated
   `partition` session for the 3D window would also work.
   Since then: step 1 is done, and changing only `onHeadersReceived` would
   leave packaged builds blocked. Add the token to the `view3d.html` meta, and
   give that page a header with it in both `appProtocol.ts` and the dev
   handler. Adding it to `DESKTOP_PAGE_CSP` itself would also give it to every
   worker with no row in `WORKER_POLICIES`.
3. Ship the transcoder locally (three's `libs/basis/basis_transcoder.{js,wasm}`,
   about 57 KB + 527 KB, resolved by `new URL(..., import.meta.url)` or
   `setTranscoderPath`). That keeps the offline rule.

### What other Electron apps do

- **VS Code** workbench (`src/vs/code/electron-browser/workbench/workbench.html`,
  main): `script-src 'self' 'unsafe-eval' blob:`, a meta-tag CSP that is
  broader than `'wasm-unsafe-eval'`. It is paired with `default-src 'none'`
  and Trusted Types.
- **Chrome MV3 extensions** (not Electron, but the same engine and the
  strictest first-party policy): the minimum allowed `extension_pages` policy
  is `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`, and adding
  `'unsafe-eval'` is rejected at install. Chrome treats `'wasm-unsafe-eval'` as
  safe enough for its most locked-down pages.

### How much risk it adds here

Low. The policy already allows `'unsafe-inline'`, so injected markup can
already run script. Wasm adds no capability that JS doesn't have. The 3D
window stays sandboxed and context-isolated with no Node, and wasm runs inside
that same sandbox. What you give up is the defense-in-depth case, for a future
policy that drops `'unsafe-inline'`.

## 3. KTX2 with no wasm: the raw-format path (three r186)

`KTX2Loader.js` r186, `_createTexture` (around line 471):

```js
const needsTranscoder =
  container.vkFormat === VK_FORMAT_UNDEFINED ||
  (isBasisHDR && !this.workerConfig.astcHDRSupported);
if (!needsTranscoder) {
  return createRawTexture(container);
}
// ...only now: this.init() -> fetch basis_transcoder.{js,wasm} -> blob workers
```

- `detectSupport(renderer)` only reads WebGL extensions (`EXT_texture_compression_bptc`,
  `WEBGL_compressed_texture_s3tc`, and so on). It touches no wasm, but it must
  still be called, because `load` and `parse` throw if `workerConfig` is null.
- `createRawTexture` supports the formats in `FORMAT_MAP`: BC1/3/4/5/7, ASTC
  4x4/6x6, ETC2, and RGBA8/16F/32F. With `KHR_SUPERCOMPRESSION_ZSTD` it
  initializes `ZSTDDecoder`, which is wasm, so **write supercompression NONE**.
- What this means: in Node at import (no CSP there), transcode or encode
  textures to **BC7** (or BC1/BC3) KTX2 with no supercompression. The renderer
  then uploads GPU-compressed textures, about 4× less VRAM than RGBA8 for BC7
  and about 8× for BC1, with no CSP change. Encoding options in Node: Basis
  `basis_encoder.wasm` to UASTC, then the Basis transcoder (wasm, fine in Node)
  to BC7. Or the KTX-Software `ktx` CLI, which is native and per-OS.
- Caveats (not tested):
  - BC formats need `EXT_texture_compression_bptc` / `WEBGL_compressed_texture_s3tc`
    on the user's GPU. Desktop GPUs generally have them, but check Apple-silicon
    Macs under ANGLE/Metal, and keep an RGBA fallback.
  - Files on disk are larger than Basis ETC1S/UASTC with zstd. That matters
    little for a local Library.
  - Putting non-Basis KTX2 inside `KHR_texture_basisu` stretches that
    extension's spec. Keeping these textures in OpenMarch's own sidecar or
    store, outside the glTF, avoids that.

## 4. Texture resizing in Node: sharp vs alternatives

### sharp is a transitive dependency of the planned pipeline

- npm `@gltf-transform/functions@4.5.1` dependencies: `ndarray-pixels ^5.2.0`,
  `ndarray-lanczos`, `ktx-parse`, and others.
- `ndarray-pixels@5.2.0` dependencies: **`sharp ^0.35.0`** (a regular
  dependency, not optional or peer).
- `ndarray-pixels/src/get-pixels.node.ts` and `save-pixels.node.ts` start with
  `import sharp from 'sharp'`, and its `exports.node` points at the Node build.
- `@gltf-transform/functions` `dist/index.cjs` has `require("ndarray-pixels")`
  at the top level. `src/prune.ts:548` and `src/utils.ts:69` call `getPixels`.
  `src/texture-compress.ts:366-380` (the fallback when no `encoder` is passed)
  is `getPixels` → `ndarray-lanczos` → `savePixels`, so it is still sharp.
- The textureCompress docs: "For best results use a Node.js environment,
  install the `sharp` module, and provide an encoder… the implementation will
  use a platform-specific fallback encoder, and most quality- and
  compression-related options are ignored."

So loading `@gltf-transform/functions` in main resolves sharp, unless
`ndarray-pixels` is aliased to a stub. `prune` still runs that way: with
`keepSolidTextures: true` it reads no pixels, and without it a failed read only
skips solid-color pruning. The helpers that need pixels (`textureCompress`
without an `encoder`, `palette`, `metalRough`) fail. Since then: the model
import takes this route in a renderer worker (`vite.modelImport.mjs` aliases
`ndarray` and `ndarray-pixels` to stubs, and `imageCodec.ts` resizes with
`createImageBitmap` and `OffscreenCanvas`), so it needs no sharp.

### sharp costs, checked against OpenMarch's build

| Concern          | Finding                                                                                                                                                                                                                                                                                                      | Source                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| Electron ABI     | Node-API (`node-addon-api`, prerequisite "Node-API v9 compatible runtime e.g. Node.js >= 20.9.0"). Node-API is ABI-stable, so no `@electron/rebuild`. That fits `npmRebuild: false` in `electron-builder.json5`.                                                                                             | sharp `install.md`, `package.json`      |
| Platforms        | Prebuilds: macOS x64 (≥10.15) and arm64, Linux x64/arm64 (glibc ≥ 2.28), Windows x64/arm64. OpenMarch builds macOS arm64 and Intel, Linux x64 and arm64, and Windows x64 on separate runners (`.github/workflows/desktop-release.yaml`), and all are covered.                                                | sharp `install.md`                      |
| Size             | `@img/sharp-libvips-darwin-arm64` 18.2 MB, `-darwin-x64` 20.4 MB, `-linux-x64` 18.7 MB, `@img/sharp-win32-x64` 19.8 MB, `sharp` 1.0 MB (npm unpacked sizes). About 20 MB added per installer before compression.                                                                                             | npm registry                            |
| ASAR             | Must be unpacked: `asarUnpack: ["**/node_modules/sharp/**/*", "**/node_modules/@img/**/*"]`. The current `asarUnpack: ["**/*.node"]` doesn't cover the libvips shared libraries.                                                                                                                             | sharp `install.md` (electron-builder)   |
| Bundling         | Mark `sharp` as a Rollup external in the main-process Vite build (`vite.config.mts` already has `external` lists).                                                                                                                                                                                           | sharp `install.md` (vite)               |
| Cross-arch bloat | `.npmrc` sets `supportedArchitectures.os=[darwin,win32,linux]`, `cpu=[x64,arm64]`, and electron-builder packs `node_modules`. Every build could install and ship all six `@img/*` prebuilds (more than 100 MB) unless `files` excludes the ones for other platforms. Check what is actually installed on CI. | repo `.npmrc`, `electron-builder.json5` |
| pnpm             | `sharp` is already in `onlyBuiltDependencies` in `pnpm-workspace.yaml`, because the website and CMS use it.                                                                                                                                                                                                  | repo                                    |
| macOS            | `hardenedRuntime: true` plus notarization: the unpacked libvips `.dylib` and `.node` files have to be signed. electron-builder normally signs unpacked binaries. Verify with a notarized build.                                                                                                              | repo config, not tested                 |
| Linux            | The live sharp docs page warns that Electron's Linux binaries link a system `glib`, which can clash with libvips (GLib assertion errors). Test the AppImage and snap.                                                                                                                                        | sharp install page (electron section)   |
| Precedent        | No native runtime modules in desktop today. The DB is `sql.js` (wasm, `electron/database/services/sqljs-driver.ts`), and `canvas` is a devDependency excluded from `files`.                                                                                                                                  | repo                                    |

### Alternatives

| Option                                            | Size             | Formats                                                                                                                        | Notes                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Electron `nativeImage`** (built in)             | 0                | Decode PNG and JPEG (`createFromBuffer` "tries to decode as PNG or JPEG first"). Encode `toPNG`, `toJPEG(quality)`, `toBitmap` | `resize({width,height,quality:'good'\|'better'\|'best'})`. Main process (and renderer). Buffer-returning methods throw without a Node environment. The docs don't say whether it works in `utilityProcess`. No WebP, AVIF or 16-bit. Only an option without `@gltf-transform/functions`, or with `ndarray-pixels` aliased away. |
| `@img/sharp-wasm32`                               | 9.3 MB           | Same as sharp                                                                                                                  | Same API, with no native per-OS binaries. Needs Workers (multithreaded) and is unsupported single-threaded or in browsers. Fine in main or a utilityProcess (no CSP). Slower than native.                                                                                                                                       |
| `wasm-vips`                                       | 13.0 MB          | libvips                                                                                                                        | Node ≥ 17. A different API from sharp, so it doesn't satisfy `ndarray-pixels`.                                                                                                                                                                                                                                                  |
| `@jsquash/{png,jpeg,webp,resize}`                 | about 2 MB total | PNG, JPEG, WebP plus resize                                                                                                    | Squoosh codecs built for browsers. Node use means loading the wasm by hand.                                                                                                                                                                                                                                                     |
| pure JS (`pngjs` + `jpeg-js` + `ndarray-lanczos`) | about 1 MB       | PNG and JPEG                                                                                                                   | No native code or wasm. Slow on 4K textures, no WebP.                                                                                                                                                                                                                                                                           |
| `jimp`                                            | 3.3 MB           | PNG, JPEG, BMP, GIF, TIFF                                                                                                      | Pure JS, slow, no WebP encode.                                                                                                                                                                                                                                                                                                  |

Only sharp keeps `@gltf-transform/functions` usable as published. The wasm
build of sharp could stand in for native through pnpm `overrides` or
`supportedArchitectures` tricks, but I haven't tested that path.

## 5. Inputs for ADR 0002 and the texture budget

- **CSP:** no change in v1. If Basis is ever adopted: add `'wasm-unsafe-eval'`
  to `script-src` for the 3D window only, using a separate HTML entry and a
  per-`webContentsId` header, with the transcoder shipped locally.
- **VRAM:** the cheapest real reduction with no CSP change is BC7 KTX2
  (supercompression NONE) produced in Node and loaded through KTX2Loader's raw
  path. Until then, texture size caps (resize at import) are the budget.
- **Native dependency:** sharp, unpacked from ASAR, external in Vite, filtered
  per platform in `files`, signed on macOS, and tested on Linux AppImage and
  snap.

## Sources

- Repo (worktree `OpenMarch-research-ktx2-wasm-sharp`): `apps/desktop/index.html`,
  `apps/desktop/electron/main/index.ts` (193–203, 710–724),
  `apps/desktop/electron/main/view3dWindow.ts`, `apps/desktop/package.json`,
  `apps/desktop/electron-builder.json5`, `.npmrc`, `pnpm-workspace.yaml`,
  `.github/workflows/desktop-release.yaml`,
  `src/view3d/window/performers/marchers/marcherAssets.ts`.
- three.js r186 source: `examples/jsm/loaders/KTX2Loader.js` (`detectSupport`,
  `init`, `_createTexture`, `createRawTexture`, `FORMAT_MAP`),
  `examples/jsm/libs/zstddec.module.js`, `examples/jsm/libs/basis/`.
- Electron 40.8.5 release: https://releases.electronjs.org/release/v40.8.5
- Electron security guide (CSP, `file://`, custom protocols): https://www.electronjs.org/docs/latest/tutorial/security
- Electron `webRequest`: https://www.electronjs.org/docs/latest/api/web-request
- Electron `nativeImage`: https://www.electronjs.org/docs/latest/api/native-image
- Electron native modules: https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules
- CSP Level 3 (§3.3, §4.4.1, §4.5.1): https://www.w3.org/TR/CSP3/
- HTML spec, policy containers and workers: https://html.spec.whatwg.org/multipage/browsers.html#policy-containers ,
  https://html.spec.whatwg.org/multipage/workers.html
- MDN `script-src` (compatibility: `wasm-unsafe-eval` in Chrome 97): https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/script-src
- Chrome extension manifest CSP: https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy
- VS Code workbench CSP: https://github.com/microsoft/vscode/blob/main/src/vs/code/electron-browser/workbench/workbench.html
- sharp install docs: https://sharp.pixelplumbing.com/install (source `docs/src/content/docs/install.md`)
- glTF Transform `textureCompress`: https://gltf-transform.dev/modules/functions/functions/textureCompress ;
  source `packages/functions/src/texture-compress.ts`; npm tarball `@gltf-transform/functions@4.5.1`
- ndarray-pixels: https://github.com/donmccurdy/ndarray-pixels (`package.json`, `src/get-pixels.node.ts`, `src/save-pixels.node.ts`)
- npm registry metadata (versions and unpacked sizes) for sharp, `@img/*`, wasm-vips, jimp, `@jsquash/*`, pngjs, jpeg-js.
