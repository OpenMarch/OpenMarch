# 0023: Music the renderer already holds is stored over `audio:insertBytes`

- Status: accepted
- Date: 2026-12-09

## Context

Until now the only way to add music to a show was `audio:insert`, which opens a
file picker in main (desktop) or the page (web) and stores the chosen file. A
`.3dz` drill package can carry its own music, and the drill importer reads it
in the renderer along with the rest of the drill. Storing it through
`audio:insert` would mean asking the person to find a file the importer already
has, which may not exist on disk at all.

## Decision

- A new IPC channel, `audio:insertBytes`, takes a name and bytes
  (`{ name: string; data: Uint8Array }`) and stores them as the show's
  selected audio file, with no picker. The preload exposes it as
  `window.electron.insertAudioBytes`.
- Both handlers check the payload through one function,
  `checkAudioBytes` (`apps/desktop/electron/main/audioBytes.ts`), and refuse
  the same things the same way:
    - anything but a string `name` and a `Uint8Array` `data` is refused as
      unreadable (`audio.insert.invalidAudio`): the renderer is not trusted to
      send the shape the preload declares;
    - `data` over `MAX_AUDIO_BYTES` (200 MB) is refused as too large
      (`audio.insert.tooLarge`). The whole file crosses IPC in one message and
      is kept in the show file.
- Desktop: the handler in `electron/main/index.ts` (`insertAudioBytes`) keeps
  only the base name of `name` (either separator), refuses when no show is
  open, and stores through `DatabaseServices.insertAudioFile`, the same insert
  `audio:insert` uses. Refusals and failures come back as an
  `AudioInsertResponse` with `success: false` and a translated message; the
  handler never throws to the renderer.
- Web: the page handler in `web/renderer/handlers.ts` runs the same check, then
  sends the bytes to the worker over the existing `insertAudio` web channel,
  the same path the web picker uses. The renderer sends a base name only.
- The only caller is the drill importer (`applyDrillAudio` in
  `src/drillImport/drillShowAssets.ts`). It never fails the import over music:
  a refusal or failure becomes a "music not stored" notice in the import
  report, and the music can still be added from the Music panel.

## Consequences

- A drill's music arrives with the drill, with no extra step.
- Any renderer code can now store bytes as audio without the person choosing a
  file; the size and shape check is the boundary, so new callers go through the
  same channel rather than adding their own.
- Music over 200 MB can't be stored this way (or kept in the show file
  comfortably); the import goes on without it.
- The audio file table and the show file format are unchanged: rows look the
  same as ones added through `audio:insert`, with a base name as path and
  nickname.

## Verification

- `apps/desktop/electron/main/__test__/audioBytes.test.ts`: the shape and size
  checks and the refusal keys.
- `apps/desktop/src/drillImport/__test__/drillShowAssets.test.ts`: the importer
  sends a base name, and a refusal or a thrown call becomes a notice.
- `apps/desktop/src/components/launchpage/__test__/newShowCompletion.test.ts`:
  a new show from a drill stores its music once.
