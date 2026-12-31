# Web editor

The desktop app in a browser tab, with no Electron, served at
[editor.openmarch.com](https://editor.openmarch.com) (latest release) and
[editor-nightly.openmarch.com](https://editor-nightly.openmarch.com) (latest
`main`). There are no accounts
and nothing is uploaded: a person opens a `.dots` file or creates a new
show, and the browser keeps it, saved as they work, alongside their other
shows. Backing up shares or downloads the `.dots` file to keep a copy
somewhere else.

```bash
pnpm run web:dev       # local server with hot reload (port 7780)
pnpm run web:build     # static site in dist-web/
pnpm run web:preview   # serve dist-web/
```

Build the workspace packages first
(`pnpm turbo run build --filter="@openmarch/desktop^..."` from the root).

## How it works

The renderer reaches Electron's main process only through `window.electron`,
which the preload builds on `ipcRenderer`. The web build keeps both ends and
runs the main process's database code in a Web Worker:

| Piece             | In Electron                | Here                                                                                          |
| ----------------- | -------------------------- | --------------------------------------------------------------------------------------------- |
| Renderer, preload | `src/`, `electron/preload` | The same code, started by `renderer/index.ts` once the worker is ready                        |
| IPC               | Electron                   | `postMessage` to the worker (`renderer/ipc.ts`, `protocol.ts`)                                |
| Database handlers | `database.services.ts`     | The same file, in the worker (`worker/index.ts`)                                              |
| SQLite            | `node:sqlite` on a file    | `worker/sqlite.ts`: the official SQLite WebAssembly build, in memory                          |
| Opening a show    | `setActiveDb`              | `worker/index.ts`: the same steps, without the backup                                         |
| Saving            | Every write is on disk     | A show library in browser storage (`worker/library.ts`); **Back up** to keep a copy elsewhere |
| Settings          | electron-store             | `localStorage` (`renderer/handlers.ts`)                                                       |
| File dialogs      | Native                     | File pickers and downloads (`renderer/handlers.ts`)                                           |
| Settings window   | A second `BrowserWindow`   | A full-screen sheet over the app (`src/components/WebSettingsSheet.tsx`)                      |
| 3D View window    | A second `BrowserWindow`   | A pop-up window at `?view=3d` that reads through the editor tab                               |
| Node modules      | `fs`, `path`, `crypto`     | Stand-ins in `worker/`                                                                        |

The 3D View window opens as a pop-up rather than a tab, so the editor stays
visible: browsers stop animation frames in a hidden tab, and the editor's
playback runs on them. The show is in the editor tab's worker, so the editor
tab answers the window's reads and relays its clock, selection and requests
over a `BroadcastChannel` (`renderer/view3d.ts`), as main does in Electron.
The window closes when the editor closes the show, or about ten seconds after
the editor tab closes. "Open the 3D View with the show" is hidden, since
browsers block a window opened without a click.

`vite.web.config.mts` points `electron` at `worker/electron.ts` for
main-process code and at `renderer/electron.ts` for the preload.

In the app's own code, `isWebBuild` (`src/utilities/webBuild.ts`) turns off
what has no meaning in a browser: the window buttons and native menu in the
title bar (replaced by `WebFileMenu`), the update check (on channels without offline use), and the new-show
wizard's file location, coordinate sheet export, and the
settings for privacy, developer tools and file repair. "Save a copy" backs up the file;
⌘/Ctrl+S and ⌘/Ctrl+O are bound, since there is no native menu to bind
them, so swapping marchers moves to ⌘/Ctrl+Shift+S.

There is no analytics or error reporting on the web: PostHog has no key,
Sentry is stubbed, and the opt-in prompt never shows.

### Offline use and updates

On the channels in `OFFLINE_CHANNELS` (`web/offline/channels.ts`; `nightly` for now), a service worker
keeps a whole version of the app on the device, so the editor opens without a connection. See
[ADR 0028](../../../docs/adr/0028-web-editor-offline-versions.md).

- `vite.webOffline.mts` gives each build an id and writes its service worker, `sw.js`, with the
  list of files it needs. The welcome videos aren't among them.
- The 3D View's models and animations are stored after the editor, by the page
  (`web/offline/threeD.ts`), and go first when a show needs their room. The build packs them with
  gzip on every channel (`vite.web3dAssets.mts`), so read them with `fetchAsset` or `loadGlb`
  (`src/view3d/window/assetFiles.ts`), not `fetch` or `GLTFLoader`.
- A new version downloads beside the running one and shows in the title bar's update pill, as on
  the desktop. It takes over with **Update now**, or once every window has closed. A deploy
  therefore doesn't change an open editor, nor its next reload.
- Previews of other branches don't do this, so reopening one shows the last push. To try offline
  use on a preview, put "offline" in the branch's name. That preview then updates as nightly does,
  with **Update now**.
- **To turn it off**, take the channel out of `OFFLINE_CHANNELS` and deploy. That build's `sw.js`
  unregisters itself and the page removes the stored files. Windows that are open then offer that
  build as an update. The offline checks (below) test `nightly`, so taking that one out means
  changing them too, or PR checks fail.
- **Never undo it by reverting ADR 0028's change or rolling nightly back to a deploy from before
  it.** Those builds have no `sw.js`, and a browser keeps the one it has when it's missing: people
  would stay on their stored version with no update offered. PR checks fail on a build without one.
- `web:dev` has no service worker. To try it, build with `WEB_CHANNEL=nightly` and run
  `web:preview`.
- [`e2e/web-offline`](../e2e/web-offline/README.md) checks this in Chromium against the real build,
  on every pull request that changes the app: opening with the site unreachable, a cut-off update,
  Update now and the off switch. Run it with `pnpm run build:web-offline`, then `pnpm run e2e:web-offline`. ADR 0028's
  Verification section lists what still needs a check by hand.

### Sign-in

Mobile upload needs an OpenMarch account. `web/renderer/auth.ts` answers the
`auth:*` channels the desktop app's main process handles, so `useAuth`, the
API clients and Mobile export are the same code as on the desktop.

- Signing in happens on Clerk's hosted pages (`accounts.openmarch.com`), as
  in the desktop app and on app.openmarch.com, never in the editor. They open
  in a new tab, so the editor (and a show kept only in memory) stays put.
  Clerk then sends that tab to `auth-done.html` (`web/public/`), which tells
  the editor's tab over a BroadcastChannel and closes. If pop-ups are
  blocked, the editor's own tab goes, after the usual question about
  unsaved changes.
- ClerkJS loads from the Clerk instance (`clerk.openmarch.com`), without its
  UI, the first time something asks about sign-in (pointing at or opening
  Mobile export), not when the editor starts.
  The session is Clerk's own, shared by every app on openmarch.com, and the
  API gets Clerk's short-lived session token. om-online's editor API allows
  the editor's origins (CORS).
- The sites (stable, nightly and lab) sign in with
  the production Clerk instance, which only runs on openmarch.com (so not on
  the `workers.dev` URL of a branch). Its publishable key is
  `VITE_CLERK_PUBLISHABLE_KEY` in `.env.production`, and their builds refuse
  a development key. The examples build has none. Where sign-in can't run,
  the Mobile tab says mobile upload isn't available there and links to
  editor.openmarch.com.
- A Home Screen app (iPad) signs in in its own window, since iOS keeps its
  cookies apart from Safari's.

#### Signing in during development

The production instance won't run on localhost, so `pnpm run web:dev` signs
in only with a Clerk **development** instance's key (`pk_test_…`). Its
accounts are test accounts, separate from real ones, and only an API that
trusts that instance accepts its tokens: om-online running locally, not
dev-app.openmarch.com or app.openmarch.com. In
`apps/desktop/.env.development.local` (git ignores it):

```bash
VITE_CLERK_PUBLISHABLE_KEY=pk_test_…   # om-online's local CLERK_PUBLISHABLE_KEY
VITE_EDITOR_API_URL=http://localhost:3000/api/editor/
```

Without a development key, a dev build can't sign in and the Mobile tab
says so.

### Page zoom

A trackpad pinch or Ctrl + scroll zooms the field or the timeline, never the
page: anywhere else it is cancelled (`renderer/touchGestures.ts`). Keyboard
zoom (Cmd/Ctrl with + and −) and the browser's zoom menu still work.

### Tablets

On iPads (Safari) and Android tablets (Chrome) the page doesn't zoom or
bounce (`renderer/touchGestures.ts` and the global CSS), and "Add to Home
Screen" opens it full screen with the app icon (`public/`, tags added by
`vite.web.config.mts`). iOS greys out `.dots` files in a picker that names
the extension, so there the picker accepts any file and the choice is
checked afterwards, and saving offers the share sheet ("Save to Files")
before falling back to a download (`renderer/filePicking.ts`).

### Shows in the browser

The storage layout, format rules and crash-safety scheme are recorded in
[ADR 0002](../../../docs/adr/0002-web-show-library.md).

**The model, honestly:** work lives on this device, in this browser. It is
saved as the person works, so closing the tab, a crash or a reload loses
nothing, but it is only here. Backing up is the only copy anywhere else.
If the browser's site data is cleared (by the person, by the browser when
space runs low, or by Safari after a week without a visit to a website that
isn't on the Home Screen), shows that weren't backed up are gone.

- **Library.** The browser keeps any number of shows in its origin private
  file system (OPFS), under `openmarch-<channel>/library/`
  (`worker/library.ts`; the index format and rules are pure functions in
  `src/utilities/webLibrary.ts`). The start page lists them with when each
  was edited and backed up, and opens, renames, duplicates, backs up, shows
  the versions of, or deletes (after asking) each one
  (`src/components/web/WebShowLibrary.tsx`). Opening a `.dots` file or
  creating a show adds it; nothing replaces another show.
- **Autosave.** The open show lives in memory in the worker; a copy goes to
  the library on the first change after a quiet spell and at most twice a
  second after that, and when the page is hidden. Every write is crash-safe:
  the show (and the index) is written to a new file, and the previous one is
  removed only once the new one is whole; reading takes the newest whole
  file (for a show, its length must match the page size and count in its
  SQLite header, so a file cut short isn't taken for whole). A full disk drops a half-downloaded update, then the
  3D View's stored files, then the show's oldest versions, and tries again.
  Nothing the index doesn't describe is deleted: a show folder it doesn't
  list is added back, an unreadable index is rebuilt from the folders, and
  an index from a newer version leaves the library untouched (read only).
- **Closing and replacing.** Before the open show is closed or replaced, its
  latest changes are stored first; if that or the library change fails, it
  stays open and the error shows. The page asks before going on without
  them.
- **Versions.** Each show keeps its last 20 versions: at most one per two
  minutes of editing, one when it's opened (if it changed since the last),
  and one before a restore. Restoring a version keeps the state it replaces
  as a new version, so nothing is lost (`src/components/web/WebVersionsDialog.tsx`).
- **Status.** The title bar says "Saved on this iPad" or "iPhone" (or "in this
  browser"), "Saving…", or what went wrong, and when the show was last
  backed up; tap it for Back up and Versions (`src/components/web/WebSaveStatus.tsx`).
- **Back up.** Shares the `.dots` file through the share sheet on iPads and
  Android tablets (Files, Google Drive, email…) and downloads it elsewhere or
  if sharing isn't possible, then records the time. A show opened from a
  file counts as backed up by that file. A show with changes from three or
  more days of editing since its last backup gets a gentle reminder with a
  Back up button, at most once a day.
- **Keeping storage.** The page asks the browser to keep its storage
  (`navigator.storage.persist()`; Safari agrees for a Home Screen app). The
  first time in Safari on an iPad or iPhone it explains how to add OpenMarch to the
  Home Screen instead of the usual welcome (`src/components/web/WebHomeScreenPrompt.tsx`).
  A Home Screen app has its own storage, apart from Safari's: a show made in
  Safari moves over by backing it up and opening the file in the app.
- **Earlier builds** kept one show as `openmarch-<channel>/<n>-<name>`; it
  becomes the library's first show, still open, and the old file is removed
  once the library has it.

Why in memory and not one of SQLite's OPFS VFSes: in benchmarks, updates
that fire the undo triggers were about 75 times slower on `opfs-sahpool`,
and the `opfs` VFS needs cross-origin isolation headers, which would block
cross-origin scripts, images and embeds.

Only one tab per channel holds the library (a Web Lock). A second tab keeps
its show in memory and says so, as does a browser without usable OPFS (such
as some private windows): such a tab warns that its work is lost when it
closes unless downloaded, and asks before closing with changes. Opening or
creating a show reloads the page, so such a tab hands the show to its next
page through IndexedDB (`renderer/handoff.ts`). A tab whose storage fails
while adding a show (e.g. it's full) becomes memory-only the same way; the
library keeps its other shows. A stored show this build can't open stays in
the library and says so. Storage is namespaced by channel, for builds that
share an origin (such as local `web:dev` and `web:preview`); a lab build
namespaces it by its test id instead (`renderer/channel.ts`).

**Limits.** No sync between devices or browsers, no cloud copy, and no
recovery of shows lost with cleared site data. Versions are whole copies of
the show, so they take space (20 per show). Private Browsing detection is a
best effort: a browser that hands out storage and drops it at the end of the
session looks like a normal one.

### Drill chart export

The export dialog offers drill charts and video on the web (File menu ›
Export drill charts… or Export video…, or the toolbar's Export). The
renderer makes each page's SVG as in Electron, and the page answers
`export:createExportDirectory` and `export:generateDocForMarcher` instead
of the main process (`renderer/drillChartExport.ts`):

- The PDFs are drawn by the code Electron uses
  (`src/components/exporting/utils/drillChartPdf.ts`, PDFKit and
  svg-to-pdfkit). `vite.web.config.mts` points `pdfkit` at its browser
  build, which bundles the standard fonts, and PostCSS (which
  sanitize-html imports but the notes never need) at a stub. That code is
  a separate chunk (`renderer/drillChartRender.ts`, about 540 KB gzipped),
  loaded on the first export.
- The field image is read from the show in the page. One that isn't a PNG or
  JPEG is converted there as the export starts, as in Electron
  (`src/components/exporting/utils/fieldImageForPdf.ts`): PDFKit draws no
  others. The PDFs are kept in memory until saved (tens of MB for a large show with a chart per
  marcher).
- As with video, saving needs a fresh tap: the dialog shows **Save drill
  charts** when they're done. On iPads it opens the share sheet (Save to
  Files, AirDrop, Mail); elsewhere it downloads. One PDF is saved as it
  is; a chart per marcher comes as one zip (stored, not compressed again).

### Video export

On the web the renderer draws and encodes the
frames as in Electron (`src/components/exporting/video/`, mediabunny over
WebCodecs); the page answers `export:videoStart`, `export:videoChunk` and
`export:videoEnd` instead of the main process (`renderer/videoExport.ts`):

- The chunks go to a file in the origin private file system, written by a
  worker through a sync access handle (`renderer/videoFile.worker.ts`), so
  the video is never held in memory. Without OPFS (some private windows)
  they're kept in memory and the dialog warns that a long show may not fit.
- Saving needs a fresh tap, since the share sheet won't open minutes after
  the Export tap, so the dialog shows **Save video** when the video is done.
  On iPads it opens the share sheet (Save Video to Photos, Save to Files,
  AirDrop); elsewhere it downloads. The temporary file is removed once
  saved, and leftovers (unsaved, older than an hour) on the next export.
- Codecs (`encodingTarget.ts`): MP4 with H.264 and AAC, since that's what
  an iPad saves to Photos. Safari encodes H.264 from 16.4 but has no
  `AudioEncoder` before Safari 26, and Chrome on Linux has no AAC encoder,
  so where AAC is missing the bundled WebAssembly build of FFmpeg's AAC
  encoder (`@mediabunny/aac-encoder`, about 1 MB, loaded only then) makes
  the sound. If WebAssembly is off (as in the iPhone and iPad high-security mode), Opus in WebM is
  used where available, else the video is silent and the dialog says so
  before starting.
- Tablets: 720p and 30 fps by default, 1080p optional, no 4K; the audio is
  sliced as it's encoded rather than copied whole; the screen is kept on
  with the Screen Wake Lock API where available, and the dialog says that
  switching apps or locking the screen may stop the export. Closing the
  dialog cancels it.

## What doesn't work on the web

These are hidden, or answer the way the app expects when they're
unavailable:

- Coordinate sheet export (it uses Electron's `printToPDF`)
- Mobile upload where sign-in can't run: off openmarch.com (the examples
  build, a branch's `workers.dev` URL) and in dev without a development key
  (see "Sign-in")
- Analytics, and automatic updates on channels without offline use
- Recent files, repairing a file, and backups before migrating

## Deploying

Cloudflare Workers Builds builds and deploys each site from a branch, as
its own Worker on a Custom Domain (`web/wrangler.jsonc`):

- `main` → `editor-nightly.openmarch.com` (Worker
  `openmarch-editor-nightly`)
- `stable` → `editor.openmarch.com` (Worker `openmarch-editor`)

`.github/workflows/web-editor.yaml` force-pushes each published,
non-pre-release GitHub release's tag to `stable`, and to `website`, which
openmarch.com is built from (`apps/website/README.md`). To roll back,
run it from the Actions tab with an older tag and choose which site to move. A tag that predates the web editor fails
to build.

Only that workflow moves `stable`: a ruleset blocks every push except
from deploy keys, and the workflow pushes with the `STABLE_DEPLOY_KEY`
deploy key (`GITHUB_TOKEN` can't bypass a ruleset or push workflow-file
changes). Keep it the repo's only deploy key, since any deploy key can push
to `stable`. `publish-website.yaml` uses the same key to push to `website`.

The build settings live in each Worker's **Settings → Builds** in the
Cloudflare dashboard. Both use the repo root as the root directory and:

```bash
# build
pnpm turbo run build --filter="@openmarch/desktop^..." && pnpm --filter @openmarch/desktop run web:build
# deploy (nightly adds --env nightly)
pnpm --filter @openmarch/desktop exec wrangler deploy -c web/wrangler.jsonc
```

with the build variables `WEB_CHANNEL` (`nightly` or `stable`) and
`NODE_VERSION=24`.

The nightly Worker also builds every other branch and pull request, as a
preview version with its own URL. Its **non-production branch deploy
command** must name the config too; Cloudflare's default (`npx wrangler
versions upload`, from the repo root) finds no config and fails with
"Missing entry-point":

```bash
pnpm --filter @openmarch/desktop exec wrangler versions upload -c web/wrangler.jsonc --env nightly
```

`WEB_CHANNEL` (`stable`, `nightly`, or `dev` by default) names a build's
channel. The fork `AlexDumo/OpenMarch-timeline` deploys `examples` and `lab`
(below) until OpenMarch/OpenMarch#1101 moves them here.

### The fork's examples build

This fork also deploys a build of the editor with example shows, with a few changes:

- `WEB_CHANNEL=examples` adds an "Or open an example show" list to the start
  page, with the shows in `web/public/demos/` (listed in `web/demos.ts`),
  so a tester doesn't need a `.dots` file of their own. The `lab` channel
  offers them too; other channels leave the shows out of the build.
- It is one Worker, `openmarch-editor-preview`, on `workers.dev`
  (`web/wrangler.preview.jsonc`), with preview URLs on.

Set it up in the Cloudflare dashboard under **Workers & Pages → Create →
Import a repository**, pointing at this fork, with the repo root as the root
directory, `main` as the production branch, builds for non-production
branches turned on, and:

```bash
# build
pnpm turbo run build --filter="@openmarch/desktop^..." && pnpm --filter @openmarch/desktop run web:build
# deploy (main)
pnpm --filter @openmarch/desktop exec wrangler deploy -c web/wrangler.preview.jsonc
# non-production branch deploy (every other branch and pull request)
pnpm --filter @openmarch/desktop exec wrangler versions upload -c web/wrangler.preview.jsonc
```

with the build variables `WEB_CHANNEL=examples` and `NODE_VERSION=24`.
The Worker's name in the dashboard must match `openmarch-editor-preview`.

### The fork's lab builds

The OpenMarch lab (lab.openmarch.com) publishes this build for each test,
with `WEB_CHANNEL=lab` and `LAB_TEST_ID=<test id>`: it opens straight into
an example show (the one the test's manifest names), skipping the welcome
flow and the "Web" notice, and has relative URLs so it runs from the lab's
`/x/<test id>/` folder, and storage of its own on the lab's shared origin. See `LAB.md`. Like the examples build,
it is fork-only.
