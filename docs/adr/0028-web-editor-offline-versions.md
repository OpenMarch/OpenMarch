# 0028: The web editor keeps a version of itself on the device

- Status: accepted
- Date: 2026-12-22

## Context

The web editor keeps shows on the person's device ([ADR 0002](0002-web-show-library.md)), but the
app itself loaded from the site on every visit. Without a connection it didn't open, and after a
deploy an open tab could ask for files the site no longer had. People who use the web editor as
their only copy of OpenMarch, often as an installed or Home Screen app, need it to open anywhere.

## Decision

- **A service worker stores one whole version of the app** and answers from it, online or offline.
  The person runs that version until they update, as with the desktop app.
- **The build names each version.** `vite.webOffline.mts` hashes the page and its file names into an
  id, writes the id and the readable version into `index.html`, and puts the file list in `sw.js`.
  A commit that changes no file has the same id, so it isn't an update.
- **Files are shared between versions.** Their names hold their content's hash, so an update
  downloads only what changed. A version's page is stored last: a version is whole once its page is
  there. A failed download keeps the files it got, and the next check goes on from them. On a full
  device they are removed. A file that answers "not found" is asked for again past the browser's own
  cache, which would otherwise keep a "not found" from the middle of a deploy for a year. If the first
  download fails, the browser drops the service worker, so the next check registers it again.
- **The same updater UI as the desktop app** ([ADR 0014](0014-desktop-updates.md)).
  `web/renderer/appUpdates.ts` answers the `updates:*` channels in the page. It checks at launch,
  every hour, and when the page comes back into view or online after an hour.
- **The first download is about offline use, not an update.** The title bar shows its progress, says
  once that it finished, and keeps saying it failed until a retry works. Settings › General says the
  same.
- **An update takes over** when the person chooses Update now, or once every window has closed.
  Update now stores the show first, letting an edit that's being saved finish (or hands a memory-only
  one to the next page), then reloads. The
  3D View window reloads when its editor comes back as another version. Other editor tabs aren't
  reloaded: their files stay until they close, and they are offered the update.
- **Written by hand, not with Workbox.** Versions share files, a cut-off download resumes, and the
  update pill needs its progress in bytes.
- **The 3D View's files come after the editor** (`web/offline/threeD.ts`, added 2026-12-27): its
  models, animations and tables, 35 MB. A version is whole without them. The page stores them, not
  the service worker, which a browser stops when it's busy for minutes. One percentage covers both
  downloads, and "Ready offline" waits for both. If the 3D files can't be stored it says "Ready
  offline, except 3D models"; the 3D View then draws its stand-in performers offline.
- **They are packed with gzip by the build** (`vite.web3dAssets.mts`) and unpacked when read
  (`src/view3d/window/assetFiles.ts`): 107 MB becomes 35 MB. The site doesn't compress `.glb` files,
  and a browser stores a file at its unpacked size however it was sent, so neither would have
  helped with room. Every file unpacks to the same bytes.
- **Shows come first.** The 3D files are kept apart from the editor's. They are stored only if the browser reports room for
  them and 200 MB more. When a show can't be saved for lack of space, they are removed before any of
  its versions, a download of them that is under way stops, and the device is left alone for a
  week. The second part matters most: Chrome
  reports 10 GB free whatever is there.
- **So does a version that isn't whole yet** (added 2026-12-29), an update or the first download. It
  starts, or goes on, only with room for what's left of it and the same 200 MB. A save that runs out
  of space removes its files first, before the 3D files, and stops its download. After that, or after
  its own write found the device full, checks leave it alone for a day: less than the 3D files' week,
  as updates carry fixes. A check the person asks for doesn't wait. A list beside the pages names
  those files, so a whole version, running or waiting, never loses any. The rare exception: a build
  from before this, after a rollback, doesn't know the list, and could finish a version whose files
  are still on it.
- **What's left out:** the welcome videos. They load from the site.
- **Large PDF fonts are kept per show.** The Japanese, Chinese and Korean fonts exports use are 17 MB,
  so they aren't in the version. While online, the page stores the pieces the open show's text and the
  app's language need, some 40 KB each, in a cache of their own (`web/renderer/pdfFontStore.ts`). An
  export that needs a piece that isn't there, offline, stops and says so rather than print junk.
- **By channel.** `OFFLINE_CHANNELS` in `web/offline/channels.ts` lists the channels that do this:
  `nightly` for now. Previews of other branches are nightly builds too, but don't, or reopening one
  would show an earlier push. A branch with "offline" in its name does, to try it out.
- **The off switch.** Every other channel's build (but the lab's) serves a `sw.js` that unregisters
  itself, and its page removes the stored files. Taking a channel out of the list and deploying
  turns offline use off for everyone who has it, the next time they are online.
- **Turning it off is offered as an update** (added 2026-12-29). A window that is open then still runs
  its stored version, whose files the site may no longer have. The retired `sw.js` says which version
  the site has, so the window shows that as ready, and **Update now** stores the show, unregisters the
  service worker and reloads from the site. It doesn't wait for the retired one to take over: Chrome
  can hold that back while the old one is busy, and the reload with it. Nothing on the device opens
  the editor by then, so it first checks that the site answers, and stays if it doesn't.
  The offer follows the newest service worker. Checks go on, and register again if it's gone (another
  window can drop it first), so once a build with offline use on again is stored, that one is the
  update. A window opened on such a build beside an older one gets the retired service worker back
  when it registers. That one was there before the page, so its version isn't offered, and the page
  looks at the site for its own.

## Consequences

- A deploy no longer reaches people on their next load. They get it on their next launch, or with
  Update now.
- Every deploy must include a `sw.js`. A browser keeps the service worker it has when the file is
  missing, so a release from before this decision can't switch it off, and neither can reverting it: that
  strands people on their stored version. `stable` ships the retired one for
  at least one release before it joins `OFFLINE_CHANNELS`, so there is a version to roll back to.
- The app takes about 60 MB of the storage the shows share, 35 MB of it for 3D. Chrome counts
  about 75 MB, as it keeps the scripts it has compiled too.
- After an update that changed 3D files, those download once the new version has started. Until
  then the 3D View needs a connection for them.
- Service workers need HTTPS or localhost. Elsewhere the editor loads from the site as before.

## Verification

- `web/offline/__test__/updateSpace.test.ts`: a save and an update on one nearly full device.
- `web/offline/__test__/appCache.test.ts`: storing, resuming, a full device, a deploy in between,
  removing old versions, the 3D files. `web/renderer/__test__/appUpdates.test.ts`: the updater's states.
- `web/renderer/__test__/offlineTurnedOff.test.ts`: open windows when a channel turns offline use off.
- `e2e/web-offline` ([README](../../apps/desktop/e2e/web-offline/README.md)), in CI: the real build
  and service worker in headless Chromium, against a site that can be stopped. It opens the editor
  with the site unreachable and saves an edit there, cuts an update off and resumes it, opens the
  version before after a cut-off, uses Update now, turns offline use off, and compares the service
  worker's file list with the build.
  One test is marked as failing: files a cut-off update stored are removed when the editor is
  reopened, so it starts over (#1363).
- By hand, with two builds and a server that can be stopped: a device that is itself offline (the
  suite only stops the site), Update now with the 3D View open, a second tab, closing every window,
  and a full device. For 3D: open it offline, cut its download off and resume it, two tabs, an edit
  on a device that is full. And everything above in Safari (an iPad, in the browser and from the
  Home Screen), Firefox and an installed app: the suite is only Chromium.
