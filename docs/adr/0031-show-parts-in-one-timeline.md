# 0031: A show's parts are rows on one timeline

- Status: proposed
- Date: 2026-12-31
- Spec: [docs/show-parts](../show-parts/README.md)
- Related: [ADR 0007](0007-tempo-mode-storage.md) (the music offset),
  [ADR 0012](0012-timeline-motion-model.md) (beats and moves),
  [ADR 0015](0015-cue-model.md) (Visible cues)

Numbers 0029 and 0030 are used by open pull requests (#1142, #1409).

## Context

A show plays one recording: the `audio_files` row with `selected = 1`. Its offset is in
`tempo_settings`, or, when that was never set, in the workspace setting `audioOffsetSeconds`. A show
with several movements has one recording for each, so today it takes several files (#500).

Facts about the file that shape the choice:

- Beats have stable ids. Moves store beat ordinals, which are rewritten whenever counts are added
  or removed. Pages, measures and cues store beat ids and need no rewriting.
- `audio_files` isn't in the undo history, since undo rows would hold whole recordings. Deleting a
  recording can't be undone, and SQLite can give a new recording the deleted one's id. Importing a
  recording also selects it, and that isn't undone either.
- A file that an older version would play wrong gets a new `user_version`, so the older version
  refuses it (`fileVersion.ts`). A new table or column alone doesn't: older versions open the file and
  can write to it.
- Tempo points and time signatures are read from the counts until the first one is stored, and then
  only stored ones count, for the whole show (ADR 0007).

## Decision

1. **A new table, `show_parts`**, with one row per part:

   | Column | Type | Meaning |
   | --- | --- | --- |
   | `id` | integer primary key | |
   | `start_beat` | integer, not null, unique, → `beats(id)` | Where the part starts. The first part's is beat 0 |
   | `name` | text, null | Null shows as "Part N" |
   | `audio_key` | text, null | The recording's `audio_files.key`. Null is silence |
   | `audio_offset_seconds` | real, not null, default 0 | When the recording starts, from the part's start |

   Plus the shared timestamps. A part has no stored end: it ends where the next one starts.

   The first part starts on beat 0, the fixed zero-length beat that can't be changed or deleted, at
   show time 0. Counts added before count 1 are then still in Part 1, and its music stays at 0.

2. **No rows means one part.** Every existing show has none, and opening one writes none. The
   recording and offset are then read as they are today, workspace fallback included. Adding the
   second part writes two rows; the first takes the selected recording and the offset in effect.

3. **With rows, the rows are the only truth** for music and offset. One reader, `readShowParts`,
   answers for both cases, so no caller checks which it has. Nothing else reads `selected` or either
   old offset. When a merge leaves one part, its row stays.

   Importing or choosing music **for a part never changes `selected`**. Otherwise, undoing the first
   **Add part** would leave Part 2's recording selected and play it over the whole show.

4. **`audio_files` gets a `key`**: random text made once per recording, with a unique index. Parts
   name recordings by it. It is nullable, because 0.2 can still open a show without parts and import
   music, and knows nothing of keys. Missing keys are filled in when a show opens and before a part
   uses a recording.

   A part whose recording is gone, or has no data (as in a report copy), plays silence and says the
   music is missing. There is no foreign key: undoing a part edit must work after its recording was
   deleted, and must never pick up another recording that took the old id.

5. **A part starts where a page starts, and page edits never move a join.**

   - Deleting a page gives its counts to a neighbor **in the same part**: the usual neighbor when it
     is in the part, else the other one. So deleting a part's last page never gives counts to the
     next part, and deleting its first page never gives them to the part before. This holds for both
     page deletes, with moves and without.
   - Deleting a part's only page isn't a page delete. The person chooses to merge the part or to
     delete it with its counts.
   - Changing the length of a part's last page adds or removes counts instead of moving the flag over
     existing ones.
   - Every path that deletes beats goes through one helper. It first drops the rows of parts left
     with no counts, then carries a remaining part's start to its next surviving beat.
     `deleteCounts` does this for pages today, but `deleteBeats` does not.
   - Page-era paths with no caller left (`deletePageYank`, `replaceAllBeatObjects`,
     `_cascadeDeleteMeasures`) are removed or made to use the same helper.

   A show where a part starts mid-page (written by another tool) is still read: the part starts at
   its beat.

6. **Facts don't cross a join.**

   - Removing a part's last counts carries their notes, tempo points, rehearsal marks and time
     signatures back within the part, or drops them. Today they go to the next count left, which
     would be the next part's first. Lasting cues still carry forward, since they describe the
     performers and not the music.
   - A move that keeps its counts by growing stops at the join.
   - A part's first measure always stores its time signature and a tempo point, even when they repeat
     the part before. Time signature edits plan within the part's measures only.
   - The endless counts continue the last part's measures only.
   - **Add part** first stores the time signatures and tempo points the show so far only implied.
     Without that, the new part's stored ones would change how the earlier counts read.

7. **History.** `show_parts` gets the usual history triggers. It is app data, so it has no
   timeline change-log triggers.

8. **File version.** Adding the second part raises `user_version` to the next free number above the
   newest when it merges (26 at the time of writing). A show without parts stays at the version it
   had. As with earlier steps, the number isn't lowered when the parts go.

9. **Not stored:** which part the switcher shows, page numbers, and a part's length.

### Moves across a join

A move may cross a join, and nothing stops a designer from writing one. Its length then depends on
counts in both parts, so changing counts in Part 1 stretches it and shifts its middle spots in Part 2.
That is the one exception to "a part's edits never change another part's drill", and it is what moves
do everywhere else.

Moves may also run past the last page. Adding a part there would put its first pages under them, so
**Add part** says so and offers to start the part after them.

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
  measures, time signatures, tempo points and offsets as they were, and the spots of every move that
  doesn't cross a join.
- A show whose tempo points and time signatures were never stored reads the same before and after
  **Add part**.
- Import music for a new part, then undo: the show plays its first recording.
- Import music in 0.2 into a show this version opened, then add a part here.
- Deleting a recording and importing another never gives a part the new recording, including after
  undo.
- A show with one part plays and exports the same samples as before.
