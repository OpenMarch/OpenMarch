# How props and items fit the timeline motion model

- Ticket: `.scratch/3d-customization/issues/23-props-in-timeline-model.md`
  (worktree `OpenMarch-3d-architecture-props`). Feeds ticket 24, "Rebase prop
  geometry and item positions on the timeline", which makes the decision.
- Date: 2026-10-11. Research only: it lays out options and does not pick one.
- Words follow `CONTEXT.md` (Prop, Equipment, Placement, Crew, Off field,
  Outline, Depth). "Item" means a row-backed prop or equipment
  (`marchers.type = "prop" | "equipment"`, ticket 07).

## Sources read

| Ref                                         | What                                                                                                                                                                                                           | Commit                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `fork/timeline-try-2`                       | ADR 0001, `docs/timeline/spec.md` (v0.7), `docs/timeline/implementation-plan.md`, phase 07 log, `schema.ts`, `packages/core/src/timeline/`, `services/appearance/appearanceSteps.ts`, `migrations/triggers.ts` | `115d1b48` (2026-10-07)                          |
| `timeline/timeline-try-2` (AlexDumo, newer) | ADR 0001 amendments of 2026-10-08 and 2026-10-09, migration 0018                                                                                                                                               | `f0c29a64` (2026-10-10)                          |
| `pr-1013`                                   | `schema.ts` (`props`, `prop_page_geometry`, `marchers.type`), `db-functions/prop.ts`, `utilities/Keyframes.ts`, `db-functions/page.ts`                                                                         | `f8cd0632`; `gh pr view` says OPEN, head matches |
| `3d/cue-planner` worktree                   | `docs/adr/0004-performer-cues.md`, `docs/3d/performer-behavior.md` §2, §3, §7.6, §8, §10                                                                                                                       | `33e6a090`                                       |
| Other timeline branches                     | every `fork/timeline/*` and `timeline/timeline/*` branch, plus `timeline/main`                                                                                                                                 | see below                                        |

**No timeline branch mentions props.** A `git grep` of `docs/` and
`apps/desktop/electron` on every `fork/timeline/*` and `timeline/timeline/*`
branch for prop tables, `type = "prop"`, `surface_type` or prop geometry finds
nothing, and no commit message on those branches mentions props. The timeline
has never been in OpenMarch `main` (`origin/main` at `75e7b8fb` has no
`timelines` table), and the timeline's `marchers` table has no `type` column.
Everything below is inference from the model, not something the timeline team
has written down.

## 1. What the timeline model gives and refuses

Facts that decide every option:

1. **The resolver answers one question: where is marcher m at beat b, as x/y.**
   Spec §1; `Resolver.positionAt(marcherId, beat): XY` and
   `positionsAt(beat, out: Float64Array)` in
   `packages/core/src/timeline/types.ts`. Its inputs are `marchers`, `shapes`,
   `transitions` and `assignments` only (spec R-1). The snapshot carries
   `marchers: Array<{ id; home: XY }>` (ADR 0001 §4), and the change log logs
   only `id` and `home` for marchers "because nothing else about a marcher
   affects resolution" (ADR 0001 §5). Nothing about size, rotation or
   visibility reaches it.
2. **Positions are generated, never stored** (spec D-2). Keyframes are an
   export format only and are never read back (spec §11).
3. **`marcher_pages` is frozen in timeline mode.** BEFORE triggers named
   `page_era_frozen_<table>_*` refuse inserts, updates and deletes on
   `marcher_pages`, `pathways`, `midsets`, `shapes`, `shape_pages` and
   `shape_page_marchers` while `timelineMode` is true (implementation plan
   C-10, `triggers.ts`). Deletes cascading from a deleted marcher or page are
   allowed.
4. **Per-marcher-per-page data other than x/y was dropped.**
   `marcher_pages.rotation_degrees`, `notes` and the appearance overrides have
   "no timeline home"; the owner dropped them on 2026-09-30 and the converter
   copies only x and y (implementation plan, phase 07, P7.14). So the timeline
   already chose not to carry a per-page rotation for anyone.
5. **A marcher has a position only where it was moved** (ADR 0001 amendment,
   2026-10-08, on `timeline/timeline-try-2`). New marchers get a home and no
   moves; a marcher with no move over a page holds (spec R-6); adding or
   splitting a page writes only page rows.
6. **Side tables keyed to timeline rows are an accepted pattern.**
   `timeline_kept_assignments` (ADR 0001 amendment, 2026-10-09; migration 0018) marks an assignment as kept. It is "app data, not resolver data":
   not in the change log, never read by the resolver, keyed by the assignment
   id (the rowid, so undo restores it, C-2), `ON DELETE CASCADE` from the
   assignment, and it was added "so that the resolver and the change log are
   untouched" and `@openmarch/core`'s API and `ref/` stay as they are.
7. **Page-keyed data is sampled by flag, as a step.** Appearance stays per
   page and becomes "a step function of the flag beat": a page's appearance
   takes effect at its flag and holds until the next differing flag
   (`appearanceSteps.ts`; ui.md UI-9; implementation plan C-12). Steps are
   keyed by flag beat, so a tempo edit doesn't move them.
8. **Time is beats.** Motion between page boundaries follows beats, not
   milliseconds (C-7). Authored bounds are integers; sub-beat authoring is
   open (Q-6). ADR 0004 adds a second convention: cues key by `beat_id`
   (stable across beat inserts) and act at the **start** of the beat row,
   while page flags stay at the end (ADR 0004 D-1; performer-behavior §2.2).
9. **C-8 is closed and doesn't touch props.** Pathways and midsets "were
   never implemented in the app" and are dropped; curved SVG page shapes
   convert to individual destinations, losing only the editable curve (ADR
   0001 §7). The remaining path styles are `direct`, `arc` (minor arcs only,
   `|bulge| ≤ ½`, D-15) and `follow_the_leader`. PR 1013 doesn't use
   pathways for props: its `usePathways.ts` change only wraps writes in a
   transaction lock. A prop rolled on a curve is an `arc`; nothing in the
   model turns a prop to face its direction of travel.

## 2. PR 1013 against those facts

- **Schema** (`pr-1013:apps/desktop/electron/database/migrations/schema.ts`):
  `marchers.type` (`"marcher" | "prop"`, added by ALTER); `props`
  (`marcher_id` unique, `surface_type`, `image`, `image_opacity`); and
  `prop_page_geometry` (`marcher_page_id` unique, references `marcher_pages`
  ON DELETE CASCADE; `outline_type`, `width`, `height`, `custom_outline`,
  `rotation`). Migrations 0017 to 0021.
- **Writes** (`db-functions/prop.ts`): `createPropsInTransaction` calls
  `createMarchersInTransaction` (one `marcher_pages` row per page), inserts
  one geometry row per `marcher_pages` row, then writes the initial x/y into
  every `marcher_pages` row. `updatePropGeometryWithPropagation` rewrites
  one row per page for "current", "forward" or "all". `page.ts` copies
  geometry from the previous page whenever a page is created.
- **Playback** (`utilities/Keyframes.ts`): a `geometry?: PropTransform` on
  each page keyframe; `lerpGeometry` interpolates width and height linearly
  and rotation the short way round, by the keyframe's progress in
  milliseconds. `outline_type` doesn't interpolate.

In timeline mode every one of those writes hits a frozen table:

| PR 1013 piece                 | In timeline mode                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `marchers.type`, `props` rows | Fine. Not page-era; the change log ignores non-home columns.                                                                                                                                                                                                                                                 |
| Creating a prop               | Refused: it inserts `marcher_pages` rows (C-10). Needs the timeline's create path (home, no moves).                                                                                                                                                                                                          |
| Initial x/y                   | Refused: written to `marcher_pages`. Becomes the home (`updateMarcherHomesInTransaction`).                                                                                                                                                                                                                   |
| `prop_page_geometry`          | Keyed by frozen rows. New props can't get rows; resizing would update rows that no longer drive anything. The converter copies only x/y, so geometry is lost on conversion unless added.                                                                                                                     |
| Geometry on page add          | Timeline-mode page adds write only page rows (amendment 2026-10-08).                                                                                                                                                                                                                                         |
| Geometry lerp                 | The timeline path doesn't build page keyframes; it samples the resolver. `lerpGeometry` has no caller.                                                                                                                                                                                                       |
| Migration numbers             | PR 1013's 0017 collides with the timeline's 0017 (hand-edited `ADD COLUMN` for homes) and 0018, and with the 3D branch's `view3d_venue` 0017 (performer-behavior §12). Both PR 1013 and the timeline ALTER `marchers`, so its history triggers must be recreated after both (implementation plan C-5, P3.5). |

Ticket 05 already squashes PR 1013's migrations, renames `height` to `depth`,
adds a vertical `height`, moves to meters and replaces the off-field flag with
a Placement state. None of that changes the table's key, which is the
problem here.

## 3. The questions, one at a time

### 3.1 Positions

Items are `marchers` rows, so **positions come free from the resolver**: an
item gets a home and moves like any marcher, through its own one-slot
shapeless transitions (C-12) or a shape slot. The 3D View samples
`positionsAt(beat)` at count boundaries in timeline mode (ADR 0004 D-7,
performer-behavior §8.1); items ride that path.

What the timeline doesn't give, and every option below has to add:

- **Filtering.** The resolver can't tell an item from a performer. Anything
  that walks all marchers (FTL order and joins, ripple orders, coordinate
  sheets, mobile export, drill numbers, Visuals mode's Who list, cue targets
  "band" and "section") must filter by `type`. PR 1013 already gives props
  the `PROP` prefix and section; the timeline code it would merge with has
  never seen the column.
- **Shapes.** A prop can be assigned to a formation slot. Nothing forbids it;
  whether the UI allows it is a product call.

### 3.2 Per-count Outline geometry

Width, depth, height and rotation interpolate; outline type and the custom
outline switch. Four places it could live (section 4).

### 3.3 "Where it was put down"

Ticket 07's revision says a held item renders as ADR 0004's prop bone (hand
times grip offset) and that the "last put down" x/y must be redone. The
resolver gives the item its **own** track, which keeps running while the item
is held (nobody sees it then). At the release beat B the item must appear at
its holder's hand, and its next move must start from there. Under R-4 the
next span's origin is the item's own resolver position at B, not the
holder's. Three ways to close the gap:

- **(a) Write a move at release.** When the designer releases at B, the app
  writes the item a one-slot move over the held counts, ending at the
  holder's position at B (the holders' midpoint for several, as ticket 07
  says). The motion is invisible because the item is held. Cost: the point is
  a snapshot. Edit the holder's drill and the item jumps at release, unless
  every edit that moves a holder also rewrites dependent items. That is an
  app procedure (allowed by D-17, but write amplification and undo ordering
  to get right), and it cuts against D-5's spirit: upstream edits are meant
  to make drill look worse, never jump.
- **(b) Derive it outside the resolver.** The item's effective position is
  `held ? hand(holder, b) : resolver(item, b)`, and Placement stores "placed
  at release". The renderer adds an offset `holder(B) − resolver(item, B)`
  over the placed run that follows. No stale snapshot, but the 2D canvas,
  exports and collision checks each need the same rule. The item's stored
  moves then mean "relative to where it was put down", which is a different
  meaning from every other marcher's moves.
- **(c) Teach the resolver a follow span.** Add a span kind "attached to
  marcher h" whose position is h's, so joins and resumes after it rebase from
  the real put-down point (D-12) and continuity (P-1) holds. This is the
  cleanest model and the most expensive: it changes R-1's inputs, the change
  log, the core API, `ref/`, the golden vectors and the acyclicity argument
  of §9.3, since an item's origins now depend on another marcher's spans.
  The spec is "normative on the model" (ADR 0001 Context), so this is a spec
  amendment, not app code.

A held item's 3D pose needs none of these: the prop bone covers it. These
options only decide the 2D dot and the position after release.

### 3.4 Off field

Ticket 07 makes off field a Placement state in the beat-keyed Placement
table. That needs nothing from the timeline: the resolver keeps a position
(a hold at the last spot or at the home), and renderers skip the item while
off field. A staging spot off the field is just a home or a move. The
timeline doesn't block this; PR 1013's per-page flag goes away under ticket
05 anyway.

## 4. Options for `prop_page_geometry`

Each is costed against the spec, ADR 0001 and the map's rule that time is
keyed by count.

### Option A: geometry on the item's moves (a side table keyed by assignment)

`timeline_item_geometry(assignment_id PK → timeline_assignments ON DELETE
CASCADE, width, depth, height, rotation, outline_type, custom_outline)`: the
geometry the item reaches at the end of that move. Copies the
`timeline_kept_assignments` pattern (fact 6).

- Interpolation: same spans and same progress as position (R-2 to R-5), so a
  resize and a move finish together, and steals and layers behave alike.
  Needs a small geometry evaluator using `spanInfos()` plus the R-5 formula,
  with origins carried span to span, since the resolver computes progress
  only for x/y.
- Spec cost: none to the resolver, change log, core API or `ref/`.
  `tablesWithHistory` and repair copy order gain a table.
- Product cost: **resizing without moving needs a move.** Under the
  2026-10-08 amendment a page has a position only where something moved, so
  a resize on a page where the prop holds creates a zero-motion move (a kept
  spot by another name). Geometry is tied to timeline structure: deleting a
  page's moves deletes its geometry; a geometry change can't start mid-move
  or span two moves.
- Conversion from PR 1013: one row per page-move the converter writes; pages
  where only geometry changed need a zero-motion move written for them.
- Count-keyed? Only at move ends (page flags, or wherever a dragged timeline
  ends). Fits the timeline, not ADR 0004's count keys.

### Option B: a separate sparse, beat-keyed geometry table

`item_geometry_changes(item_id, beat_id, width, depth, height, rotation,
outline_type, custom_outline, transition_length)`, stored only where it
changes, like ticket 07's Placement table and ADR 0004's state cues.

- Interpolation: ADR 0004 state semantics. The value lands on the click of
  its count; with a transition length L it eases in over L counts (§2.2),
  following the tempo map. Outline type switches at the landing count. This
  reproduces PR 1013's page lerp exactly: a change at a page's flag with L =
  the page's counts + 1. Counting is inclusive, so L counts change over the
  L − 1 counts before the change (L = 1 snaps).
- Spec cost: none. It isn't timeline data; the resolver and core API are
  untouched. Like ADR 0004's tables it "behaves the same in page mode and
  timeline mode" and isn't on the freeze list, so **it works before and
  after the flip** with no conversion step beyond PR 1013's own data.
- Product cost: geometry is independent of motion. Dragging a timeline's
  range doesn't drag its resizes, and a move and a resize finish together
  only if authored on the same count. Needs its own evaluator, editor lane
  (Visuals mode's Items tab, ticket 07) and page-delete-free rules (beat
  delete cascades, like cues).
- Conversion from PR 1013: dedupe per-page rows into changes at flag beats.
- Count-keyed? Yes; matches the map's standing preference and Placement.
- Variant **B′: geometry as a cue channel.** Put it in ADR 0004's `cues`
  table as a channel targeting a hand-picked set of one item (items are
  `marchers` rows, so `cue_marchers` works). Reuses storage, compile,
  "why" readout and lanes. Costs: stretches "cue" (an instruction to
  performers) and ADR 0004's channel list, which needs an amendment; ripple
  and specificity mean little for one prop.

### Option C: keep it page-keyed, sampled by flag

Rekey to `(marcher_id, start_page_id)` sparse rows, like `tag_appearances`,
and sample as a step or a lerp across each page box, like appearance by flag
(fact 7).

- Spec cost: none. Smallest change to PR 1013.
- Product cost: pages are flags that own no motion (C-12), and geometry can
  change only at flags. Page delete needs the move-to-next-page rule that
  `tag_appearances` just got. When Placement and cues move to beats, this
  table is the odd one out and needs its own migration later. Contradicts the
  map's "time is keyed by count".

### Option D: geometry in the resolver

Extend the timeline so a transition or slot carries a transform and the
resolver returns position plus transform.

- Spec cost: highest. R-1 inputs, slot destinations, change log row images,
  `TimelineSnapshot`, `positionsAt`'s buffer layout, `ref/`, golden vectors
  and the QA-P properties all change; ADR 0001 §4 says changing the API
  needs an amendment. Shapes give no per-slot rotation, so shape-based moves
  need a rule anyway.
- Benefit: one evaluator, exact steal and join behavior for free.
- It also hands the resolver a concern the timeline already declined for
  performers (P7.14 dropped `rotation_degrees`; facing is ADR 0004's Facing
  channel, not resolver data).

### Summary

|                              | Resolver/spec change   | Works in page mode too | Count-keyed   | Resize without a move  | Follows move edits |
| ---------------------------- | ---------------------- | ---------------------- | ------------- | ---------------------- | ------------------ |
| A: side table on assignments | none (app evaluator)   | no                     | at move ends  | no (needs a zero move) | yes                |
| B: beat-keyed table          | none                   | yes                    | yes           | yes                    | no                 |
| B′: cue channel              | ADR 0004 amendment     | yes                    | yes           | yes                    | no                 |
| C: page-keyed, by flag       | none                   | yes                    | at flags only | yes                    | no                 |
| D: in the resolver           | spec, core API, `ref/` | no                     | at move ends  | no                     | yes                |

The put-down choices (3.3 a/b/c) are independent of these, except that (c)
pairs naturally with D: both are resolver changes.

## 5. Landing order

Facts: PR 1013 targets OpenMarch `main` and is open, last updated
2026-09-13. The timeline isn't in `main`; `timeline-try-2` merges `main`
into itself from time to time (`f0c29a64`, 2026-10-10). The 3D cue work waits
for the timeline: ADR 0004 numbers its migration after the timeline's and
says storage, window positions, Visuals mode and toggles retirement (build
steps 2, 4, 8, 9) wait for `main` with the timeline in it, merged into
`3d-async` in one commit that renumbers the 3D migration (performer-behavior
§10). Ticket 07 puts Carry, Silk and Uniform on cue channels and keys
Placement by `beat_id`, so it sits after cue storage.

Orders, with what each costs:

1. **PR 1013 first, as-is plus ticket 05's changes.** Props work in page
   mode now. The timeline then inherits a page-era table it has never seen:
   it must add `prop_page_geometry` to the freeze list, a prop create path,
   the converter, and Phase 7 parity items, or props break in timeline mode.
   Geometry gets migrated twice (into PR 1013's shape, then into whichever
   option wins). Migration 0017 is taken first, so the timeline renumbers
   its hand-edited 0017.
2. **Timeline first, then PR 1013 rebuilt on it.** No double migration, but
   PR 1013 waits on Phase 9, and still needs a page-mode path until Phase 10
   unless props ship timeline-mode only.
3. **Split PR 1013.** Land what doesn't touch motion now (`items` table per
   ticket 07, `marchers.type`, `surface_type`, Outline drawing in 2D, units),
   with geometry in a mode-independent store (option B or C). Positions come
   from `marcher_pages` in page mode and the resolver in timeline mode, as
   for every marcher. The timeline then needs only the create path and the
   type filter. Cue storage (ADR 0004) and Placement land after the timeline
   merge, keyed by `beat_id`. Option A or D can't be used in this order,
   because they need timeline tables that `main` lacks.

Whatever the order, three checks recur: whoever lands second renumbers
migrations; `marchers` history triggers are recreated after both ALTERs; and
every all-marchers loop in the other branch learns the `type` filter.

## 6. Open points for the decision (ticket 24)

- Should a resize be able to happen without a move? That decides A and D
  against B and C.
- Should geometry follow move edits (drag a timeline range, its resizes come
  along)? That decides the other way.
- Put-down: accept a stale snapshot (a), a render-side offset rule (b), or a
  spec amendment (c)?
- Ship props in page mode at all, or only in timeline mode?
- Can props sit in formation slots, and should band-wide or section cues
  ever reach an item?
- Unverified: the timeline's converter and P7.3's create path haven't been
  run against a show containing props; PR 1013 hasn't been merged onto
  either timeline branch to see the real conflicts.
