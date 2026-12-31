# 0031: A show's parts are rows on one timeline

- Status: proposed
- Date: 2026-12-31
- Spec: [docs/show-parts](../show-parts/README.md)
- Related: [ADR 0007](0007-tempo-mode-storage.md) (the music offset),
  [ADR 0012](0012-timeline-motion-model.md) (beats and moves),
  [ADR 0015](0015-cue-model.md) (Visible cues)

Numbers 0029 and 0030 are used by open pull requests (#1142, #1409).

## Context

A show plays one recording: the `audio_files` row with `selected = 1`, at the offset in
`tempo_settings`. A show with several movements has one recording for each, so today it takes
several files (#500).

Three facts about the file shape the choice:

- Beats have stable ids. Moves store beat ordinals, which are rewritten whenever counts are added
  or removed. Pages, measures and cues store beat ids and need no rewriting.
- `audio_files` isn't in the undo history, since undo rows would hold whole recordings. Deleting a
  recording can't be undone, and SQLite can give a new recording the deleted one's id.
- A file that an older version would play wrong gets a new `user_version`, so the older version
  refuses it (`fileVersion.ts`).

## Decision

1. **A new table, `show_parts`**, with one row per part:

   | Column                 | Type                                       | Meaning                                                             |
   | ---------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
   | `id`                   | integer primary key                        |                                                                     |
   | `start_beat`           | integer, not null, unique, → `beats(id)`   | The part's first count                                              |
   | `name`                 | text, null                                 | Null shows as "Part N"                                              |
   | `audio_key`            | text, null                                 | The recording's `audio_files.key`. Null is silence                  |
   | `audio_offset_seconds` | real, not null, default 0                  | When the recording starts, from the part's first count              |

   Plus the shared timestamps. A part has no stored end: it ends where the next one starts.

2. **No rows means one part.** Every existing show has none, and opening one writes none. The
   recording and offset are then read as they are today. Adding the second part writes two rows; the
   first takes the selected recording and the offset in effect.

3. **With rows, the rows are the only truth** for music and offset. One reader,
   `readShowParts`, answers for both cases, so no caller checks which it has. Nothing else reads
   `selected` or `tempo_settings.audio_offset_seconds` directly. When a merge leaves one part, its
   row stays; it isn't turned back into the old form.

4. **`audio_files` gets a `key`**: random text made once per recording, unique. Parts name
   recordings by it. A part whose recording is gone plays silence and says the music is missing.
   There is no foreign key, because undoing a part edit must work after its recording was deleted,
   and must never pick up a different recording that took the old id.

5. **Every later part starts where a page starts.** Its `start_beat` is the `start_beat` of the first page in
   it. The write paths keep this true:
   - deleting a part's first page moves the part to the next page's start, or removes the part when
     it has no other page;
   - moving the flag at a join adds or removes counts instead of moving the flag over existing ones;
   - deleting beats carries a part's start to the next surviving beat before the delete, as pages do.

   A show where this isn't true (written by another tool) is still read: the part starts at its beat.

6. **The first part is the exception.** Its first page is the show's opening page, which holds only
   the zero-length beat 0. The part itself starts on the first timed count (beat 1, show time 0).

7. **History.** `show_parts` gets the usual history triggers. It is app data, so it has no
   timeline change-log triggers.

8. **File version.** Adding the second part raises `user_version` to the next free number above the
   newest when it merges (26 at the time of writing). A show without parts stays at the version it
   had. As with earlier steps, the number isn't lowered when the parts go.

9. **Not stored:** which part the switcher shows, page numbers, and a part's length.

### Alternatives

- **A part id on pages.** Pages can be deleted and merged, and a new page's part would have to be
  guessed. A start needs one row to be right.
- **A clip table with free positions.** More than the spec needs. If sound effects come, they are a
  new table beside this one.
- **Reference `audio_files(id)` with `ON DELETE SET NULL`.** Undo would restore ids that may be gone
  or belong to another recording.
- **Put `audio_files` in the history.** Every import would be stored again in the undo rows.

## Consequences

- One migration: `show_parts`, and `audio_files.key` filled in for existing rows. The rollback in
  `migrationRollback.ts` drops both.
- 0.2 opens a show from this version until a second part is added, then refuses it as newer. That is
  better than playing Part 1's music over the whole show.
- Every reader of the selected recording or the offset moves to `readShowParts`: the player, video
  export, Edit music, Show settings, the new-show wizard, the agent tools and the On The Move export.
- **On The Move** takes one recording per show and one start time. Until it knows parts, the desktop
  app has to mix the parts into one recording to upload. Whether to mix or to teach the phone app
  about parts is open, and it is a question for its owner.
- Decoding several recordings costs the same memory as one of the same total length.
- Measure numbers repeat across parts, so anything that names a measure has to be able to name its
  part.

## Verification

- Migration and rollback tests; open a 0.1.7 file, a 0.2 file and a file with music, and confirm
  that opening writes no parts.
- Undo and redo of: adding the first and a later part, renaming, replacing music, merging, deleting
  a part with its pages.
- Property test: after any sequence of count, page, tempo and part edits, parts are in order, each
  starts on a page start, and an edit inside one part leaves every other part's count lengths,
  measures and offsets as they were.
- Deleting a recording and importing another never gives a part the new recording, including after
  undo.
- A show with one part plays and exports the same samples as before.
