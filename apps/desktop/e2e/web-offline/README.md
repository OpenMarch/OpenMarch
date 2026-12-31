# Offline checks of the web editor

These run the real web build with its real service worker in headless Chromium: opening it
with the site unreachable, updating it, and turning offline use off
([ADR 0028](../../../../docs/adr/0028-web-editor-offline-versions.md)).

```bash
pnpm run build:web-offline   # both builds, about a minute; rerun after changing app code
pnpm run e2e:web-offline     # about 20 seconds, three at a time
```

They need the workspace packages built, but no display and no network: Chromium can reach nothing
but the test's own site.

## How it works

- **The site** (`site.mts`) is a small server for each test, on a port of its own. The test can
  stop it, deploy another version to it, and hold one file halfway and cut it off. It lists what
  the browser asked for.
- **Two builds**, both of the nightly channel (`build.mjs`): the one that keeps itself on the
  device, in `dist-web/`, and one with offline use off, in `dist/offline-off/`. The second is what a
  deploy with the off switch serves.
- **The next version** isn't built. `versions.mts` derives it from the first by renaming the files
  that a change to the stylesheet would rename, and says there why that is as good as a build.
- **What the tests wait for** (`editor.mts`) is what the editor says: the title bar's "Saved", and
  the Updates and Offline use rows in Settings. Don't wait for a time.

## Writing one

- After a deploy, a visit finds the update: the browser looks for one a second or two later.
  **Check for updates** right after a visit can find that download already going.
- Try a new test on a slow page too (`Emulation.setCPUThrottlingRate` 8): an editor that starts
  while an update downloads waits for it before it says anything about updates.
- A new test starts with `visitWithNewShow` and `expectReadyOffline`. Each has its own browser
  storage, so they run side by side.
- The off switch needs a new window, not a reload. The test says why.
