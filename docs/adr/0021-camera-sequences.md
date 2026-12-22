# 0021: Camera sequences are stored in the show file

- Status: proposed
- Date: 2026-12-06
- Amended: 2026-12-07 (fork #1519). Shots use the 3D View's own cameras. The first plan's second
  list of saved cameras, kept in the undo history (#1518, PR #1539), is dropped: each was a copy
  of a 3D View camera with fewer controls, and the owner found two kinds of saved camera
  confusing.

A new record, not amendments to ADR 0010 and ADR 0015: it adds its own tables, a file version
and a public package API, and it leaves both of those records' decisions standing.

## Context

Designers want to export a show in 3D with real camera direction (fork epic #1516): switch
between the 3D View's cameras on the timeline, keep several camera sequences per show, and export
one to video. Fork issue #1517 asks for this record before
anything is stored.

### What exists

- **The Director** (fork PR #839, `packages/core/src/cinema`). A shot is a rig (where the camera
  lives), a subject (what it looks at), a tightness, a move and a transition
  (`cinema/types.ts`, `CinemaShot`). `cameraAt(ms, shots, ctx)` is a pure function of show time
  (`cinema/evaluate.ts`).
- **It already authors in counts.** `CinemaShotInCounts` holds `startCount` and
  `transitionCounts`, and `shotsFromCounts` turns them into milliseconds.
- **Nothing was stored.** The 3D View played a generated demo track (`demoTrack.ts`, removed
  with #1519).
- **The `cinema` API is public** (`packages/core/src/index.ts` exports it) and has no decision
  record. The repository rule asks for one.
- **The 3D View's own cameras** are one JSON row, `view3d_cameras`, a list per venue
  (`apps/desktop/src/view3d/core/cameraList.ts`). They are outside the undo history on purpose
  (ADR 0010 D-5): "an editor Ctrl+Z should never undo a camera rename". The 3D window asks the
  editor to save them (`requestCamerasChange`), and the web 3D host writes them with its own SQL
  (`apps/desktop/view3d-web/host.ts`, `writeCameras`). Neither write is in history.
- **Cues** are anchored to a beat id (`cues.beat_id`). When beats are deleted, the write path
  carries each cue to the next surviving beat in the same transaction
  (`carryCuesPastDeletedBeatsInTransaction` in `db-functions/cues.ts`, called from
  `db-functions/beat.ts`).

### The owner's decisions (2026-12-06, epic #1516)

1. Camera work happens in **Preview** (owner, 2026-12-07), not a third workspace. Preview's
   timeline shows the Cameras lane, and its cuts are the one thing Preview changes; the drill stays
   locked. The Editor has no Cameras lane. Preview will show the 3D picture inside the editor
   window later (#1520). This replaces the earlier "Director is a third workspace" decision.
   Amended 2026-12-09: camera work sits behind **Director Mode**, a switch in Preview, not a third
   workspace. It shows a camera list, the cameras on the field and the Cameras lane, each of which
   can be hidden, and the 3D View follows the cuts. While paused, clicking a camera looks through
   it without writing anything, and **Cut here** adds the cut. While playing, a click cuts live.
   Moving the 3D View by hand is a Free view with Back to cameras, not a lock.
2. The name is **camera sequence**, not program.
3. Shots use the 3D View's own cameras, which belong to a venue (owner, 2026-12-07). Copying
   between venues is covered by camera export and import.
4. A fade lands on its count: the new camera is fully in on the count, like a cue. A camera move
   (Smooth, Whip, Crane) starts on its count.
5. Aiming at a section or a tag is live. Later changes to the section or tag reach the camera.
6. Transition lengths are in counts.
7. Web export over plain HTTP isn't required.

### Evidence gathered for this record

- **Foreign keys are on for normal connections.** Electron turns them on for the connection the
  SQL proxies share (`electron/database/database.services.ts`, `getPersistentConnection`). The
  web worker turns them on when it opens its database (`web/worker/sqlite.ts`). Undo and redo
  turn them off while they replay (`db-functions/history.ts`).
- **A cascade delete fires the child table's history trigger.** Checked in SQLite directly: with
  foreign keys on, deleting a parent row runs the child's `BEFORE DELETE` trigger.
- **History triggers stay in the file.** They are ordinary triggers
  (`db-functions/historyTriggers.ts`), and a build only creates, drops and switches the triggers
  of tables in its own `tablesWithHistory` list.
- **A build ignores tables it doesn't know.** ADR 0019 relies on this for `performer_figures`.
- **The newest file version on fork main is 22** (`PROP_FACING_USER_VERSION` in
  `electron/database/fileVersion.ts`). 15 to 18 and 20 are refused as unknown.

## Decision

### D-1 Store the Director's model

The show file stores the core `cinema` types. It does not get a second camera model.

- A stored shot reads back as a `CinemaShotInCounts`. The read path turns rows into shots, then
  `shotsFromCounts` and `cameraAt` play them as they play the demo track today.
- The JSON a shot row holds is checked by a zod schema that `cinema/` exports, so storage and the
  evaluator share one definition.
- `@openmarch/core`'s `cinema` module is a public API from this record on. A change to its stored
  types needs an amendment here.

### D-2 Tables

Two tables. Both are in the undo history (D-5).

**`cinema_sequences`**: a camera sequence.

| Column  | Meaning                           |
| ------- | --------------------------------- |
| `id`    | Integer key.                      |
| `name`  | "Winds", "Guard".                 |
| `sort`  | Order in the list of sequences.   |
| `notes` | Free text.                        |

**`cinema_shots`**: a shot on a sequence.

| Column              | Meaning                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| `id`                | Integer key.                                                                                         |
| `sequence_id`       | Its sequence. Deleting a sequence deletes its shots.                                                 |
| `beat_id`           | The count the shot starts on (D-3). Cascades on delete, as a backstop.                               |
| `camera_id`         | Text: a camera's id in the venue's 3D View camera list, or null when the shot carries its own rig.   |
| `transition`        | Text, checked in code: `cut`, `crossfade`, `dip`, `smooth`, `whip`, `craneThrough`.                  |
| `transition_counts` | Whole counts, at least 1. Null means the transition's default.                                       |
| `shot_json`         | `{ subject?, tightness?, move?, moveSettings?, rig?, rigSettings? }`, the core types. `{}` for a cut. |

- One shot per sequence and beat: unique on (`sequence_id`, `beat_id`).
- Both tables carry the shared timestamps.
- `transition` has no CHECK constraint. A build that doesn't know a value plays a cut, as a build
  that doesn't know a cue type ignores it (ADR 0015 D-9).

**A shot names a camera in the venue's 3D View list.** That list is one JSON row,
`view3d_cameras` (ADR 0010 D-5), outside the undo history, so `camera_id` is not a foreign key and
the database refuses nothing. The app guards instead: the 3D View's Cameras panel asks before
Remove, Reset to defaults or Import takes away a camera that shots use, naming how many. A shot
whose camera is gone plays the fallback wide shot and says so (D-8).

**`RigRef` gains `{ kind: "camera", id }`**, `id` being the camera's id in the list. The reader
replaces it with the camera's own rig before `cameraAt` runs (`resolveCameraRigs`), so the
evaluator still sees only built-in and pose rigs.

**A cut is a shot on a camera with `shot_json` `{}`.** The camera aims for it: its position, aim,
follow, lens and focus play as when the camera is chosen in the 3D View (D-9). The camera lane
(#1519) stores one sequence per show, made with its first cut and not named in the UI yet.

### D-3 Time: a shot is anchored to a beat

The Director already authors in counts. This record only decides how a count is stored.

- **A shot stores a beat id**, as a cue does. The reader turns it into `startCount`.
- **Seconds are never stored.** Export gets milliseconds from `shotsFromCounts` when it renders.
- **Adding counts, adding pages or changing tempo** needs no work. The shot stays on its beat.
- **Deleting beats** carries each shot on them to the first surviving beat after them, in the
  deletion's transaction, so one undo restores both. The carry joins the cue carry in
  `db-functions/beat.ts`.
  - When two shots of one sequence land on the same beat, the later one wins and the earlier one
    is deleted.
  - A shot with no surviving beat after it is deleted.
- **Why not beat ordinals**, which moves use: ADR 0012 §8.1 requires every record that holds a
  count to be covered by the rewrite that runs on each count edit, with a test per edit. A beat
  id needs only the deletion carry.
- **Transition lengths are whole counts** (owner decision 6). This adds no new way to store a
  part of a count.

### D-4 Transitions: fades land on the count, moves start on it

A shot's transition leads into the shot, as a cue's transition leads into its result (ADR 0015,
2026-11-25 amendment).

- **Fades** (`crossfade`, `dip`) run over the counts **before** the shot's beat. On the beat
  the new camera is fully in. A fade is never longer than the shot before it.
- **Moves** (`smooth`, `whip`, `craneThrough`) run over the counts **from** the shot's beat, as
  today. A move is never longer than its own shot.
- Amended 2026-12-10 (#1524): the stored names are `cut`, `smooth`, `crossfade` and `dip` (Dip to
  black). A value this build doesn't know (a later `whip` or `craneThrough`) plays as a cut. A
  null length takes the transition's default: 4 counts for `smooth`, 2 for `crossfade` and `dip`.
- **This changes #839 for fades only.** Its four transitions are all moves and keep their timing.
- **Defaults are in counts**, one per transition, replacing `DEFAULT_TRANSITION_MS` for stored
  shots.

**`cameraAt` returns a second picture during a fade.** A fade is two pictures mixed, not one
camera pose moved, so `CameraFrame` gains two optional fields:

```ts
interface CameraFrame {
    pose: CameraPose;
    shotId: string | null;
    inTransition: boolean;
    /** During a crossfade: the incoming shot's picture, drawn over `pose`. */
    mix?: { pose: CameraPose; shotId: string; amount: number }; // 0 to 1
    /** During a dip to black: how black the picture is, 0 to 1. */
    black?: number;
}
```

- **Crossfade:** `pose` stays the outgoing shot until the beat. `mix` is the incoming shot,
  with `amount` rising from 0 to 1.
- **Dip to black:** `black` rises to 1 at the middle of the fade and falls to 0 on the beat.
  `pose` is the outgoing shot in the first half and the incoming shot in the second. There is no
  `mix`, so a dip draws one picture per frame.
- A caller that ignores both fields shows a cut on the beat.
- `cameraAt` stays pure: the same show time gives the same frame.

### D-5 Undo: sequences and shots are in the history

ADR 0010 D-5 stands for the 3D View's own cameras, which shots now use. It does not cover these
tables:

- **Where they are edited.** D-5's cameras are changed from the 3D window, where the editor's
  Ctrl+Z would undo something done in another window. Shots are changed on Preview's timeline
  (the Cameras lane), inside the editor window (owner decision 1). Ctrl+Z there is expected to
  undo the last thing done there. In Preview, Undo and Redo work only while the next step on their
  stack changes nothing but the camera lane's tables; a drill edit from before Preview stays put,
  and the greyed Undo says why.
- **Shots point at cameras that undo doesn't bring back.** Undoing a shot can bring back a shot
  whose camera was removed since. It then plays the wide fallback and says so (D-8), and changing
  its camera is one more undoable step. Nothing breaks.
- **They are the show's content**, exported to video, not a way of looking at it.

Both tables join `tablesWithHistory`.

### D-6 One write path: the editor's history transactions

- Every change to these tables goes through `db-functions` and `transactionWithHistory`, in the
  editor. Electron and the web editor share that code.
- The 3D window and the web 3D host **read** these tables and never write them. They get no
  request like `requestCamerasChange`, and `writeCameras`' pattern is not copied. The camera lane
  lives in the editor window, so the 3D window has nothing to ask for; its Cameras panel only
  reads the shots to badge and guard the cameras they use.
- The query keys match the table names, so the existing relay refreshes the 3D window after a
  write, as it does for `view3d_cameras`.
- This adds no IPC channel.

### D-7 Aiming

- A shot's `subject` is the core `CinemaSubject`. A `section` or `tag` subject is looked up at
  play time, so it is live (owner decision 5). A `set` subject is a fixed list.
- A subject that matches nobody (a deleted tag, a removed marcher) frames the whole band, and
  the shot says so in the Director. The reference is kept, not cleaned up.

### D-8 Venues

- A shot names a camera by its id in the show's current venue's list (owner decision 3). Ids are
  per list: a venue's own cameras keep their kit ids (such as `pressBox`, which several venues
  share), and saved views get ids of their own.
- A shot whose id isn't in the current venue's list (the camera was removed, or the show moved to
  another venue) plays the fallback wide shot: the whole band from the press box. The camera lane
  marks it "Missing camera". Nothing is deleted when the venue or the list changes, so switching
  back, or adding a camera with that id, brings it back.
- Copying cameras to another venue is camera export and import. There is no "Copy cameras here"
  (dropped with the second camera list, 2026-12-07).

### D-9 What a shot on a camera plays

A shot on a camera plays the camera itself, as the 3D View shows it when the camera is chosen:

| Camera field              | What the shot does                                                     |
| ------------------------- | ---------------------------------------------------------------------- |
| `position`, `target`      | Where the view goes, at once on a cut.                                 |
| `fovDeg`, `rollDeg`       | Kept.                                                                  |
| `lens`, `eyeWidthDeg`     | Kept: Human eye draws as it does for the camera.                       |
| `focus` (depth of field)  | Kept.                                                                  |
| `follow` (one performer)  | Followed, as when the camera is chosen.                                |

`CameraPose` gains roll, lens, eye width and focus as optional fields, and the zod schemas
`cinema/` exports check them, so a later step that blends two cameras (fades, D-4) or exports
them draws each with its own (owner, 2026-12-06). `lerpPose` turns the roll the short way and
takes the nearer pose's lens and focus.

### D-10 File version

- **Migration.** The three tables come in one additive migration. A file from v0.1.7 converts as
  today and has no sequences.
- **A file is written with a new version when it first stores a shot.** The rule is ADR 0017 §9:
  a new number for a stored fact an older build would play or edit wrong.
  - An older build that deletes beats does not carry the shots on them. With foreign keys on, the
    cascade deletes them. The designer loses cuts without being told.
  - An older build's undo and redo do not manage these tables' triggers.
- **Empty sequences don't raise the version.** They hold no beat, so an older build can't edit
  them wrong. It ignores them.
- **The number is the next free one at merge time**, above the newest that main or any branch's
  lab builds wrote (ADR 0017 §9, amended 2026-12-02). #1519 takes **25**: main's newest was 22,
  and branches not merged yet took 23 (shapes at a count) and 24 (the Visible cue), which this
  build refuses as unknown. Migration 0031 adds the tables; `shape-count/host` also has a 0031,
  and whichever merges second renumbers.
- The version is not lowered when the last shot goes, as with the other first-use versions.
- v0.1.7 opens only version 7, so it already refuses every timeline file. Nothing changes there.

## Consequences

- 0.2 betas that are out now refuse a file once it holds a shot. They open a file that holds only
  empty sequences.
- `cameraAt`'s result grows, and the Director's playback and the export must draw `mix` and
  `black`. A crossfade draws two pictures per frame.
- The count-edit write paths gain a second carry. A count edit that deletes beats and misses it
  loses shots through the cascade.
- Shots use cameras that undo doesn't cover. Removing a camera can leave shots on the wide
  fallback; the Cameras panel asks first, and the lane says "Missing camera".
- The demo track is gone: in Director Mode the 3D View plays the stored shots (#1519).
- Nothing here needs a secure context. Export does (owner decision 7), and it is not part of this
  record.

## Questions settled by the owner

1. ~~**Roll, lens and focus on camera poses** (D-9).~~ Settled by the owner on 2026-12-06: keep
   them all.
2. ~~**Half-count fades.**~~ Settled by the owner on 2026-12-06: whole counts only. Cut covers
   anything snappier.
3. ~~**A camera on the wrong venue** (D-8).~~ Settled by the owner on 2026-12-06: the wide
   fallback plus a one-click Copy cameras here. Amended 2026-12-07: the wide fallback only; copying
   is camera export and import.
4. ~~**The version bump** (D-10).~~ Settled by the owner on 2026-12-06: a new file version when a
   file first stores a shot. A clear refusal in older betas is better than shots lost quietly.

## Verification

- **Round trip:** rows read back as `CinemaShotInCounts`, and `cameraAt` gives the same frames
  as the same shots built in memory.
- **Count edits:** one test per edit that moves counts (insert, delete, tempo change, page
  delete). Shots stay on their beat, and a deletion carries them, with the later shot winning.
- **Undo:** one undo restores a beat deletion together with its carried shots.
- **Fades:** the incoming shot is fully in on its beat for both fades, across a tempo change.
  Scrubbing in any order gives the same frames.
- **File version:** a file is written with the new number on its first shot and not before. The
  current build refuses a file above its newest version. A v0.1.7 fixture still converts.
- **Migration:** the rollback test (`electron/database/__test__/migrationRollback.ts`) covers
  the new migration.
- **Older build:** open a file with shots in the last build without these tables, delete counts,
  and record what happens. This confirms the reason for the bump.
- **Write path:** no write to these tables from the 3D window or the web 3D host.
