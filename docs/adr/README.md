# Architecture Decision Records

Name each record `NNNN-short-decision-name.md`, using the next available number.
When a decision changes, update its status and link the superseding record rather
than rewriting its history.

Use this template:

```markdown
# NNNN: Decision title

- Status: proposed | accepted | superseded
- Date: YYYY-MM-DD

## Context

## Decision

## Consequences

## Verification
```

## Records

- [0001: A tablet layout in the same app](0001-tablet-layout.md)
- [0002: The web editor keeps a library of shows in browser storage](0002-web-show-library.md)
- [0003: App menu items run renderer actions over one IPC channel](0003-menu-actions-ipc.md)
- [0004: Performer cues in the show file](0004-performer-cues.md)
- [0005: A three.js field behind a renderer-independent editor](0005-three-field-renderer.md)
- [0006: Shapes are stored as recipes beside the positions they place](0006-shape-recipes.md) (revision accepted 2026-11-25: a shape at a count, membership by listing, one identity per shape)
- [0007: Tempo mode stores holds, tempo changes, time signatures, measure numbers and the music offset in the show](0007-tempo-mode-storage.md)
- [0009: Show issues: pure checks, a worker sweep, and dismissals in the show file](0009-show-issues.md)
- [0010: 3D View window, venues and sync contract](0010-3d-view.md)
- [0011: Collapse the fork's migrations into one, and repair fork files on open](0011-collapse-fork-migrations.md)
- [0012: Timelines replace pages as the motion model](0012-timeline-motion-model.md)
- [0013: Remove the plugin system](0013-remove-plugin-system.md)
- [0014: The desktop app updates itself through electron-updater, shown in the title bar](0014-desktop-updates.md)
- [0015: Cue model: one parameter per cue type](0015-cue-model.md) (amended 2026-12-08: cues follow a tag or section; Dot style cue)
- [0016: A move can follow a drawn path](0016-moves-follow-drawn-paths.md) (amended by 0017)
- [0017: A group path is one route; lanes bind slots to it](0017-lanes-on-slots.md)
- [0019: Performer figures are baked by the app and kept in the show file](0019-performer-figures-in-show-file.md)
- [0020: The report recorder follows the OpenMarch window in front](0020-report-recording-follows-window.md)
- [0021: Camera sequences and stage cameras are stored in the show file](0021-camera-sequences.md)
- [0022: An MCP server in the desktop app lets agents edit the open show](0022-mcp-server-in-desktop-app.md)
- [0023: Music the renderer already holds is stored over `audio:insertBytes`](0023-audio-insert-bytes-ipc.md)
- [0024: Shortcuts move between computers as a versioned JSON file](0024-shortcuts-file.md)
- [0025: A field remembers its template by id](0025-field-template-id.md)
- [0026: The main process owns the wait for a browser sign-in](0026-desktop-sign-in-wait.md)
- [0027: An edit sends its statements in batches](0027-batched-edit-statements.md)
- [0028: The web editor keeps a version of itself on the device](0028-web-editor-offline-versions.md)
- [0030: A trail keeps the corner an earlier trail left in the line](0030-trails-keep-earlier-corners.md)
