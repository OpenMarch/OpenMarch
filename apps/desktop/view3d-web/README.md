# 3D View web preview (temporary, fork only)

> **Remove this before the 3D View goes upstream.** This folder, the demo
> `.dots` files and the `view3d-web:*` scripts in `apps/desktop/package.json`
> exist only so other developers can try the 3D View in a browser while it is
> in development. They may live on the fork (`AlexDumo/OpenMarch-timeline`),
> including its `main` branch, but must never reach `OpenMarch/OpenMarch`.
> Before any PR to `OpenMarch/OpenMarch` that carries the 3D View, delete:
>
> - `apps/desktop/view3d-web/` (including `public/demos/`, which holds real shows,
>   `bench/`, the GPU benchmark, `scrub/`, the guard move scrub page, and `hair/`,
>   the hair page)
> - the `view3d-web:dev`, `view3d-web:build`, `view3d-web:deploy`,
>   `view3d-bench` and `view3d-scrub:sheet` scripts in `apps/desktop/package.json`

A static site that runs the 3D View window in a browser, with no Electron. It
shows a demo show, or any `.dots` file the viewer opens or drops on the page.
Viewing only: playback, cameras and the venue settings work. Settings changes
last until the page reloads, and nothing is ever saved to a file.

## Commands

From `apps/desktop`:

```bash
pnpm run view3d-web:dev      # local server with hot reload
pnpm run view3d-web:build    # static site in view3d-web/dist
pnpm run view3d-web:deploy   # build, then upload to Cloudflare Pages
pnpm run view3d-bench        # GPU benchmark and captures (bench/README.md)
pnpm run view3d-scrub:sheet  # a contact sheet of a guard move (below)
```

## How it works

The 3D View window reaches the rest of the app only through `window.view3d`
(`electron/preload/view3d.ts`). This folder supplies a stand-in for it, and
nothing in `src/` changes:

| `window.view3d`      | In the app                       | Here (`host.ts`)                                                         |
| -------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| `sqlRead`            | Main reads the open show         | sql.js reads the show in memory, after applying any pending migrations   |
| `on`, `hello`        | The editor sends clock/selection | The host sends its own clock and selected page                           |
| `requestPlayback`    | The editor's playback actions    | The same rules: play from the selected page, step pages, stop at the end |
| `requestVenueChange` | The editor saves it with undo    | Written to the in-memory copy only                                       |

The host also plays the show's music with Web Audio, applying the show's audio
offset as the editor does. A build alias in `vite.config.mts` replaces the
window's `TitleBar` with `WebTitleBar.tsx`: the demo picker, Open .dots, and
mute. A dropped or opened file is read in the browser and never uploaded.

## Demo shows

`public/demos/` holds the demo `.dots` files, listed in `demos.ts`. To add one,
copy the file there and add an entry. Cloudflare Pages rejects files over
25 MiB, which includes a show's embedded music.

## Guard move scrub page

`scrub/` is a second page of the same site, at `/scrub/`: one performer of the
average body plays a color guard move, a position, or a change between two
positions, at any length and tempo. It is for looking at the moves in
`src/view3d/core/guard/` while writing them.

```bash
pnpm run view3d-web:dev
# then open
# http://localhost:5173/scrub/?piece=rifle&move=rifle.toss&turns=4&length=2&bpm=120&t=0.5&view=both
```

The query string holds the whole state, so a link shows one frame:

| Key      | Values                                                                                   |
| -------- | ---------------------------------------------------------------------------------------- |
| `piece`  | `flag`, `rifle`, `sabre`, `swingFlag`, `doubleSwingFlag`                                 |
| `move`   | a move's id (`rifle.toss`), or a position (`rifle.vertical`, `up`)                       |
| `from`   | the position before a move; with a position in `move`, the position the change starts in |
| `to`     | the position a spin settles into, when another arrives as its cue ends; absent: `from`   |
| `length` | counts: the move's cue length (a toss: release to catch), or how long the change takes   |
| `turns`  | whole turns in the air, up to the move's limit (2 for a swing toss)                      |
| `again`  | the same move a second time, this many counts after the first ends (`0`: on its catch)   |
| `bpm`    | tempo, which sets how long a toss is in the air                                          |
| `t`      | counts from the first click (negative in a toss's prep)                                  |
| `view`   | `both`, `front`, `side` (from the performer's right)                                     |
| `feet`   | `stand`, `inPlace` (mark time), `forward` (an 8-to-5 step a count)                       |
| `zoom`   | `fit` (the whole move), `close` (the hands)                                              |
| `step`   | `0.5` or `0.25`: what the slider steps by                                                |

The pickers list the registry (`GUARD_FAMILIES`), so a new move or position shows
up without a change here. An id from before a rename (`rifle.present`,
`rifle.toss1`) opens what it is called now. For a toss, "Natural length" sets
the length its number takes at the tempo (`tossCounts`), and the readout under
the views gives its number, its length, the count it is caught on and how high
it peaks, in feet.

How it draws: the window's own path. `useMarcherAssets` and `useMarcherBodies`
load and bake the Feet clips and the Horn/Equipment rows `hornRowsOf` names for
the move's event; `hornPlay` says what the channel plays; `MarcherBodies`
composes and draws the body, the piece and the silk. For a move the page runs
the show's own planner (`planHornChannel`) over the Position segments a cue of
it would compile to, so two moves back to back join as they would in a show;
it sets the Feet clip directly, with no drill or cues. Its own parts are the stage in
`scrub/stage.ts`: two square-on orthographic cameras, a ruler wall with a line
every foot in place of a venue, no shadows, and the day lighting preset.

The orange line is the height the toss's number peaks at by the table
(`TOSS_PEAK`); the side panel and the readout give where this toss peaks as
baked. The readout also gives the natural length at the tempo, and warns
when the cued time in the air is under 0.6 or over 1.6 times a real toss's
("faster than a real toss", "hangs longer than a real toss"). The ticks on the ground are 8-to-5 steps.

### Contact sheets

```bash
pnpm run view3d-scrub:sheet --move rifle.toss --turns 4 --length natural --bpm 120 --out sheet.png
```

For `--move swing.toss` and other `swing.*` moves the sheet shows a single swing flag by default. Add `--piece doubleSwingFlag` for a pair.

One PNG: a row of front views over a row of side views, a frame every half
count from the move's lead to a count after its length, each labeled with its
count and what the sampler says of it (in the air, which hands are on).
`--turns` is a toss's number and `--length natural` the length it takes at
the tempo (the page works it out); `--again 0` plays the move a second time on the count the first
ends. `--step 0.25` shoots quarter counts, `--start` and `--end` cut the range,
`--zoom close` frames the hands, `--feet forward` marches, `--tile 600x640`
sets a frame's size, and `--url` uses a page that is already being served
instead of serving it for the run. `--move` also takes a position, and `--to`
is the position a spin settles into when it is not the one underneath.

## Hair page

`hair/` is a third page, at `/hair/`: any lineup of guards in any hair, drawn
and moved by the window's own `MarcherBodies`. It has no controls; two scripts
drive it, with `pnpm run view3d-web:dev` running:

```bash
node view3d-web/hair/sheet.mjs --out hair-sheet.png  # every style, four views, both frames
node view3d-web/hair/video.mjs --out hair.mp4        # marching, a turn, a rifle 6, a line of twelve
```

`--styles lowBun,braid` and `--quality low` narrow the sheet, `--clips
march,toss` the video, and `--strip 16` makes a sheet of stills of each clip
instead. `--url` names the page when it isn't on port 5173.
