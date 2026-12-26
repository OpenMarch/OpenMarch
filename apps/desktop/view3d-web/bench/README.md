# 3D View bench (fork only)

<!-- cspell:ignore multisampled rasterizer renderbuffers -->

> Part of the web preview: delete it with `view3d-web/` (and the `view3d-bench`
> script in `apps/desktop/package.json`) before the 3D View goes to
> `OpenMarch/OpenMarch`.

Measures what the 3D View costs the GPU, and captures how it looks, so a change
(shadows, textures, lighting; fork #1267) can be A/B measured against its base
on this machine's real GPU. It builds the web preview's bench page as a
production build, serves it, and drives it in headless Chromium on ANGLE Metal
(Vulkan on Linux). It refuses to run on a software rasterizer (SwiftShader and
the like).

## Run it

From `apps/desktop` (packages built once per checkout:
`pnpm exec turbo run build --filter="./packages/*"` from the root):

```bash
pnpm run view3d-bench                          # this tree: ~25 min
pnpm run view3d-bench -- --quick               # 1 round, high, 1x, press box: ~2 min a venue
pnpm run view3d-bench -- --compare timeline/main
pnpm run view3d-bench -- --compare ../../OpenMarch-other-worktree
pnpm run view3d-bench -- compare <base results dir> <feature results dir>
```

### A/B a feature branch

Run it from the feature's worktree, naming the base:

```bash
pnpm run view3d-bench -- --compare timeline/main
```

`--compare` takes a worktree path, or a git ref, which it checks out detached
into `$TMPDIR/openmarch-view3d-bench-trees/<sha>` (installed and built once,
then reused; remove one with `git worktree remove <path>`). It builds both
trees, then runs both inside one hold of the lock, alternating them in every
round (base first in even rounds, feature first in odd ones), so drift and
other load hit both alike. A tree without this harness gets a temporary copy of
`page/` for its build. Builds and the generated show are cached in
`$TMPDIR/openmarch-view3d-bench/`.

Commit before you measure: the results record the commit, and warn when the
tree has uncommitted changes.

### Options

`--venues hs-night,college-day,pro-dome` (also `hs-day`, `hs-dusk`, `pro-day`,
`college-night`, `markDiesel-dome`, `bighs-night`; `gym-house` and
`arena-show` have no press box seat, so give them `--cameras field,wide`),
`--quality high,medium,low` (a tree without Medium skips its rows), `--dpr 1,2`,
`--cameras pressBox,field,wide` (also `close`, low over a few marchers, for
shadow detail, and `horizon`, out over the home stands to the horizon), `--rounds 3`, `--frames 60`,
`--synced-frames 30`, `--batches 5`, `--warm-ms 1500`, `--performers 300`,
`--page 8 --fraction 0.5` (the paused moment), `--label`, `--out`,
`--no-shots`, `--no-gif`, `--gif` (a GIF even with `--quick`), `--hero
college-day` (the GIF's venue), `--orbit 110,40` (its radius and height, m). Defaults are in `scenarios.mjs`.

### Extras (fork #1267 item 7)

- `--switch`: instead of the rounds, opens each venue and pixel ratio at
  High and changes the quality as another window saving it does (a
  `storage` event), then Automatic's rungs (`__bench.setRung`, Medium trees
  only), and records the longest gap between animation frames in the 3 s
  after each change: the hitch a rebuild or a shader compile causes.
  Writes `switch.md`.
- `--ladder --phases 60:3000,170:0`: opens the first venue at the last pixel
  ratio with `?view3dGpuLoad=`, switches to Automatic, orbits the camera, and
  sets the artificial load (iterations per pixel) per phase (seconds:load).
  Writes the ladder's log lines and the tier and scale each second to
  `ladder.md`.

## What it measures

Each round opens a fresh page per venue, quality and pixel ratio, with the
bundled demo's band repeated to 300 performers (`show.mjs`, the field
benchmark's stress-show copier), paused halfway through a move where the whole
band moves, with paused poses set to the actual step. The canvas is exactly
1920 × 1080 CSS pixels.

- **GPU ms per frame**, per camera, by four timings, frames drawn with React
  Three Fiber's `advance` (every `useFrame`, the post pass) and synced with a
  1-pixel `readPixels`. `EXT_disjoint_timer_query_webgl2` is not used: on ANGLE
  Metal back-to-back queries overlap (docs/3d/findings.md, 2026-10-10).
  - _still_: as the window draws a paused show while the camera moves (no
    shadow map redraw); _playing_: the shadow map redrawn every frame, as in
    playback (high only).
  - _back to back_: 60 frames, one read at the end: throughput, the spike's
    method. The GPU overlaps one frame's passes with the next's, so a change
    that adds or removes a pass can move this number the wrong way (with sun
    shadows, _playing_ reads 30% below _still_ back to back).
  - _synced_: a read after every frame, so frames never overlap, as at 60 Hz.
    It includes the read's round trip, a fixed cost per frame. **Use synced to
    judge a change**, back to back as a second reading.
  - Each timing: 1.5 s of warm-up frames (Apple GPUs clock up from idle), then
    5 batches, the timings alternating; a round's value is the median batch;
    results are the median of 3 rounds with min–max and spread.
- **CPU submit** ms per frame, beside the wall time: far below it means the
  wall time is GPU time.
- **`renderer.info`** summed over one whole frame: draw calls (also with the
  shadow pass), triangles, geometries, textures, programs.
- **GPU memory**, counted from the WebGL calls that allocate it (textures with
  their mip levels, renderbuffers, buffers), plus an estimate of the canvas's
  multisampled framebuffer. An estimate: drivers pad and compress.
- **Load**: ms from navigation to the first frame with the venue and the
  performers, that frame's CPU time (shader compiles block inside it), and the
  CPU time of every frame that added programs until the scene settled.
- **Idle**: render calls in 3 s with the show paused and the camera still.
  Must be 0: frame on demand must stay intact.

## Output

`results/<label>/` (an A/B writes `base/`, `feature/` and `compare/`):

- `summary.md` and `results.json` (every round, batch and setting; the commit,
  branch, machine, Chromium, WebGL renderer, load average at start and end,
  power source).
- `sheet.jpg`: the 1x shots on one small sheet.
- `large/` (ignored by git): full-size PNGs per scenario and camera, and
  `orbit.gif`, an orbit of the hero scene (hs at night unless `--hero`, high,
  1x; `--orbit radius,height` in meters, 110,40 by default). It is made only
  in a run that includes the hero venue at high and 1x, and not with
  `--quick` unless `--gif`. `VIEW3D_BENCH_HERO` and
  `VIEW3D_BENCH_ORBIT=radius,height` still work, as the defaults of
  `--hero` and `--orbit`; the flags win.
- `compare/compare.md`: deltas, flagged "within spread" when no bigger than
  either run's spread over rounds or 2%; `compare/side-by-side/`: base and
  feature shots next to each other.

## Fair numbers

- One bench at a time on this machine: it waits for
  `/tmp/openmarch-view3d-bench.lock` (a stale lock from a dead process is
  removed).
- It records the load average at start and warns above a quarter of the CPU
  count; builds by other agents skew results. On battery it warns too (the
  page is told it is on mains power, so the app's battery saving stays off).
- An M1 Pro is not a school laptop: check Iris Xe and base M1 machines on the
  machines themselves.

## Files

`bench.mjs` (command line, lock, builds, server, rounds), `driver.mjs` (one
page per venue, quality and pixel ratio), `report.mjs` (summary, compare,
sheets), `show.mjs`, `scenarios.mjs`, `build-page.mjs` (builds a tree's page
with that tree's Vite), and `page/` (the bench page: `benchMain.tsx` opens the
show and mounts the 3D View window; `hook.ts` is `window.__bench`). Nothing in
`src/` knows about it: the hook reaches the renderer through React Three
Fiber's `_roots` and the scene through the window's stores.
