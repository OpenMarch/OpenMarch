<!-- cspell:ignore Peucker -->

# How `.3dz` motion is read, fitted and written

Scope: the interchange export (`.3dz`/`.3dj`). This is a bake of the source
tool's authoring state, not its native model. Byte layouts are in
[`../FORMAT.md`](../FORMAT.md); this page is about what the reader does with
the motion.

## 1. Motion is sampled per count, not authored

The file holds one `PG15` frame per count, each a full snapshot of every
marker's position (FORMAT.md §2.6, §3). There is **no curve in the file**: a
32-count arc is 33 positions, and a follow-the-leader is several marchers whose
positions trace one line at staggered times. Curves, holds, changes of pace and
early or late arrivals exist only as those positions. The marker record beside
each position names no leader or link (measured, FORMAT.md §2.6), so
everything below is derived from the positions alone.

## 2. Tracks

`parseDrillDocument` keeps every frame. `DrillShow.tracks[id][k]` is marker
`id`'s position at count `k`, in source units, or `null` when frame `k` has no
record for it. There is one track per kept marker: cast, supplemental
performers and props. The sets' own coordinates are read from the same frames,
and track entries are the same point objects, so neither may be changed in
place.

The move into set `i` spans counts `sets[i-1].startCount` to
`sets[i].startCount`, both included.

## 3. Fitting a move (`src/motion/fitMove.ts`)

`fillPaths` runs `fitMove` on every marker's samples for every move with counts
and stores the result in `set.paths[id]`. `fitMove` tries these rules in order
and keeps the first whose path plays back within `FIT_TOLERANCE_STEPS` (0.01
step) of the marker's position at **every** count:

| Rule       | What it means                                                                                                                                                                                                 | Path  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `absent`   | Some count has no position for the marker.                                                                                                                                                                    | none  |
| `still`    | Every count is within tolerance of the first.                                                                                                                                                                 | none  |
| `straight` | Every count is within tolerance of an even walk from first to last.                                                                                                                                           | none  |
| `paced`    | On the first–last line and never going back along it, but not even: one straight leg per run of even pace (holds are legs that go nowhere).                                                                   | lines |
| `arc`      | On the circle through the first, the last and the sample furthest from their chord, never turning back: one arc per pace run, each at most a half turn. Only on grids with equal steps per unit on both axes. | arcs  |
| `corners`  | Douglas–Peucker over the samples at half the tolerance gives at most 8 legs; pace runs along each leg.                                                                                                        | lines |
| `points`   | Pace runs over the raw samples. If even that misses the tolerance, one leg per count is returned without a tolerance check, and `worstGapSteps` reports its real gap.                                         | lines |

A rule is accepted only after its path is replayed through the exact-path
player of `@openmarch/schema` (`exactPlayer`), the same player OpenMarch uses,
so the 0.01-step promise is checked, not assumed. Straight, even moves and
still marchers get no path anywhere.

Coordinates in a path are source units; distances are measured in steps (source
units times the grid's steps per unit on each axis).

## 4. Follow-the-leader (`src/motion/followTheLeader.ts`)

`fillFollowGroups` looks at every move that has a drawn path and fills
`set.followTheLeader` with groups of performers (never props) who walk one
shared trail. For each move:

- **Walkers.** Every performer present at every count of the move and moving.
  A walker _turns_ when some count lies more than 0.01 step off the straight
  line from its first to its last position.
- **Linking to the marcher ahead.** A walker links to marcher B when its track
  passes B's start spot within `FOLLOW_SPOT_TOLERANCE_STEPS` (0.1 step), the
  two walks join into one trail, and the walker walks on past B's spot by more
  than 0.1 step along that trail. Of the spots it passes, the first it reaches
  that meets these conditions wins (at most 4 are tried). A marcher that only
  steps into the spot another vacated is not following.
- **Chains.** Links chain tail to leader. The leader is the member nearest the
  front that turns; members ahead of it walk straight and are left out.
- **The check.** The trail is each member's walk up to the start spot of the
  member ahead, then the leader's whole walk. Every member's position at every
  count must lie on that trail within 0.01 step and never go back along it.
  When a member fails, the chain is split at that member and each side is
  checked again. A group needs at least two members.
- **Overlap.** Each performer is in at most one group; longer groups win.

A group is stored tail first (`performerIds`) with its `trail`, tail end first.
Points sampled along an arc are marked `smooth`; the rest are corners. Paths
with a cubic segment (from `.drl` files) never join a group.

## 5. Where each result goes

- **The desktop app** (`apps/desktop/src/drillImport/planDrillImport.ts`). A
  follow-the-leader group becomes one follow-the-leader move along its trail.
  Every other drawn path becomes the marcher's own route: corners where it
  turns, smooth points along its arcs and cubics. A free curve (a run of at
  least four short straight legs that each turn by less than 30°, as a
  `points` or `corners` fit draws a curve sampled once per count) becomes a few
  fitted smooth points instead (`smoothRoute.ts`, tried at 1/4, 1/8, 1/16 and
  1/32 step). A route's fit is kept only when the whole route stays within
  `CURVE_TOLERANCE_STEPS` (1/4 step) of the drawn path, and a walker at a
  steady pace along it is within 1/4 step of the source at every count (or no
  further off than the plain points leave it); otherwise the run keeps its
  plain corners. A trail's free curves are fitted the same way, checked
  against the drawn shape and, at every count, against the walk of each member
  the plain corners keep on the trail. Routes walk at a steady pace and draw
  curves as Catmull–Rom splines. A walk is kept as its route only when the
  route reproduces it: the pace stays within `PACE_TOLERANCE` (0.05 of the
  move) of even and puts the walker no more than `CURVE_TOLERANCE_STEPS`
  (0.25 step) off along the path, the route stays within 0.25 step of the
  drawn curve, and a steady walker along the route is within 0.25 step of the
  source at every count. Any other walk (a hold inside the move, however short, a change of
  pace, a curve the fit can't follow) is stored as the marcher's exact path
  (ADR 0018) instead, which plays it as drawn; it has no route points to edit,
  so the routes stay the stored form wherever they are close enough. A walk
  that has no exact path the app can store (it goes nowhere, it breaks an
  exact-path rule, or its move isn't a whole number of counts) keeps its route,
  and raises a `pause`, `pace` or `curve` notice for what the route can't keep,
  so the import is never refused over it.
  A follow-the-leader trail puts each member somewhere along the trail at each
  count; a member stays on it only when that is within 0.25 step of its own
  walk at every count (so a member who pauses, changes pace or cuts a corner
  can't stay on it). When such members are
  all at the tail of the line they leave it for a route or an exact path of
  their own, and the rest
  still follow the leader. Otherwise, as for a group with a member who has no
  marcher (a supplemental performer), the group is not planned as a trail and
  each marcher walks its own route or exact path. A move whose end a merged
  zero-count set changed keeps no path at all (it walks straight to the merged
  spot), and a prop's walk is stored as its item's, like a marcher's. The
  desktop canvas keeps the source's y direction: no flip, `bend` unchanged.
- **An `.om` 0.5 show** (`src/om/writeOm.ts`, `drillShowToOm`). Each drawn path
  is written to `exactPaths`, timed so source count `k` is tick
  `(k + 1) × 480` (beat 0 is the zero-length first beat). A hold at the start
  or end of a move is trimmed and left to the page's stand-still rule; a hold
  in the middle stays inside the path. One straight leg over the whole move is
  the page's own walk and is not written. The `.om` y axis points up-field, so
  y is flipped and every arc's `bend` negated. A path that breaks an exact-path
  rule is counted in `extras.droppedPaths`; one whose ends miss the page's own
  coordinates by more than 0.01 step is counted in `extras.mismatchedPaths`,
  and both moves play straight. Follow-the-leader groups are not written as
  such: each member's own exact path already plays the trail.

The pages of the `.om` show follow the desktop planner's rules (page 0 on the
zero-length beat 0, one page per set, a zero-count set merged into the page
before, a lettered closing-hold page). Performers are renumbered 1..N; one with
no spot in any set is left out and listed in `extras.unplaced`, and a page
whose set has no spot for a performer holds them at their nearest spot, counted
in `extras.heldSpots`.

What the `.om` has no field for rides in `extras`, each key present only when the
source has something for it. Each prop in `extras.props` may add `size`
(`{ width, depth, height }` in steps: width and height at the grid's x scale,
depth at its y scale; a flat panel keeps depth 0, since the quarter step of
depth is the desktop import's, not the file's), `sizeSource` (`"file"` when the file gave the size), `model` (the source's
built-in shape id, when the file gives one), `image` (the name of the picture
drawn on it), `parts` (the source marker ids it is built from), `angle` (a prop's starting angle, §8) and `turns` (degrees turned
since count 0 per count, `null` where the prop has no position); the angle's and
the turns' sign is flipped with y, as an arc's `bend` is. `extras`
itself may add `palette`, `images` (`{ name, role }`, no bytes), `continuity`
(`{ text, performerIds, page? }`: `.om` performer ids, written performers only,
a phrase left with nobody dropped; `page` is the name of the page the phrase's
set became, absent when it has no set or the set has no page), `changes`
(`DrillShow.changes` entry for entry, in the model's order, `performerId` the
`.om` id and `count` unchanged; a change for a performer not written is left
out) and `notCarried`.
The `.om` show itself is unchanged.

## 6. Checking it

- `pnpm --filter @openmarch/drill-interop test` runs the fitter, the
  follow-the-leader detection and the `.om` writer against generated `.3dz`
  and `.drl` files; every exact path is played back with `createExactPathReader`
  and compared with the track at every count.
- The corpus figures in this file were measured over a private local corpus
  of real files, by index only.

## 7. Known limits

- A group stops at the last member that turns: marchers ahead of it who walk
  straight walk alone, so some groups are shorter than the author drew them.
- A follower that only steps into the spot ahead (one spacing) is not grouped;
  its own path is still exact.
- A free curve becomes a few smooth route points only when the whole route
  and every count stay within 1/4 step of the source (§5); otherwise it keeps
  one corner per count, which is exact at the counts but has many points to
  edit. On the local corpus, 47 of the 72 importable shows get at least one
  smooth route or trail point, and no move raises a `curve` notice.
- A trail that crosses itself is not planned as one trail: its members walk
  their own routes or exact paths.
- A closed loop of followers is not grouped.
- A member of a follow-the-leader group who holds or changes pace still joins
  the group in the reader. The app's trail can't put that member where it is at
  every count, so it walks on its own when it is at the tail of the line, and
  otherwise every member walks on its own (§5).
- The desktop app leaves out supplemental performers (no marchers, no routes,
  no trails), while the `.om` writer writes them as performers.
- Routes and trails walk at a steady pace, so a walk with a pause or a change
  of pace inside a move is stored as an exact path. An exact path has no
  points to edit: it can be redrawn (which makes it a route), split, retimed or
  removed, and its ends follow its spots.
- Where one arc runs into another in a trail, the join is marked smooth even
  when the two arcs meet at a cusp.
- Shows move to their last frame. When someone is still moving after the last
  named set, the reader adds a lettered set `END` where the closing hold starts; the
  hold is `trailingCounts`, a lettered page where everyone stands still on
  their spot at the hold's first frame. The hold ends where the file's `SYNC`
  count timing ends (at most 8 counts when the file has no `SYNC`), not on the
  last frame: exports pad the frames to a round length well past the music. Every hold frame is within 0.1 step of
  the final spot, so a marker that creeps during the hold can sit up to 0.2
  step from the page (0.035 step at most in the local corpus).
- A prop's turn is stored once per page and eased over the move, so its
  per-count turn inside a page is lost, with no notice. On the last page of a
  show with no closing hold it finishes one count early (§8). No prop in the
  local corpus turns.
- A file with no sets cannot be written as a show (16 of 88 corpus files read
  with no sets, 13 of them with no frames).
- The `.om` writer omits performer names, writes the leading zero-length beat
  (OpenMarch's own `.om` export omits it), and stamps `omSchemaVersion` with
  `SCHEMA_VERSION` as `@openmarch/schema` exports it.

## 8. Props (`src/propGroups.ts`)

**Sizes from the file.** A `.3dz` file's `VIS2` settings (FORMAT.md §2.10)
give each shape prop its width, height and depth in yards, its shape id and
the picture it wears; `propFacts` (`src/settingsModel.ts`) converts the size to
source units, width and height on the grid's x scale and depth on its y scale,
and sets `propSizeSource: "file"`. A cast member with a shape model is a prop
too. On the local corpus every prop is sized this way (1 172 props in 74
files, none inferred); a depth of 0, a flat panel, is common (560 of the 1 205
sized records). A file-sized prop is never merged and never given an inferred
size: what follows applies only to props the file does not size (every prop
of a file with no `VIS2`).

A prop placed as several markers arrives as one marker per point. Before any
move is fitted, `mergeRigidProps` turns such a group into one prop:

- **Candidates.** Prop markers that share a `createGroupId` (the marker
  record's tuple 1 id, FORMAT.md §2.6) on the first frame that carries them,
  two or more, and the file does not size. An all-zero id records no creating
  action and groups nothing.
- **Rigid.** The members are present on exactly the same frames, and every
  distance between two of them stays within `RIGID_TOLERANCE_STEPS` (0.1 step)
  of its value on the group's first frame, at every count. A group that fails
  is left whole: it is never split into smaller groups.
- **Moves or turns.** A rigid group merges only when its centroid's positions
  spread more than `MOVEMENT_THRESHOLD_STEPS` (0.8 step, the marker
  classifier's own threshold) over the show, or its turn ranges over more than
  1°. A still row of markers gives no evidence of being one object, and in the
  local corpus the still groups are rows of separate props placed in one
  action; they stay separate props, untouched.
- **The merged prop** keeps the lowest member id. `propParts` lists every
  member id, its own first. Its position at every count is the members'
  centroid, in `tracks` and in every set's coordinates; the other members are
  removed from both. Props are renumbered `PR1..PRn` in id order. The centroid
  track is fitted by `fillPaths` like any marker's, so a prop whose middle walks
  straight at an even pace has no path.
- **Size.** The members' bounding box on the group's first frame, in the
  prop's own frame (x along the two members farthest apart), widened by half a
  unit each way, height 0, `propSizeSource: "inferred"`. A single-marker prop
  the file does not size has no `propSize`.
- **Angle.** `propAngle` is the direction the box's width runs on the group's
  first frame: the angle of the line between the two members farthest apart,
  `atan2(dy, dx)` in `DrillPoint` axes, in degrees. It is measured in steps
  (x and y scaled by the grid's steps per unit first), so a grid whose axes
  have different scales does not skew it. A line of markers along y reads 90.
  A prop the file sizes takes its `propAngle` from its settings record's
  facing at count 0 instead (`propFacts`): its front faces that way and its
  width runs a quarter turn clockwise from it, seen from above with the
  audience below, so a prop facing the audience's right (90) reads -90 and
  one facing the back reads 180. None is set for a prop facing the audience
  or a facing that follows travel. A later facing change turns nothing.
- **Turn.** `DrillShow.propTurns[id][k]` is that same angle at count `k`, in
  steps, minus its value on the first frame, in degrees, unwrapped so each
  count is within 180° of the one before (a prop spinning 450° reads 450): the
  prop's heading at count `k` is `propAngle + propTurns[id][k]`. `null` where
  the prop has no record. Only merged props have an entry; `propTurns` is
  absent when none merged.

On the local corpus (88 files) the rule merges no prop: `propsMerged=0`,
`propsTurning=0`. Without the moves-or-turns condition it merged 67 props in
49 files, every one still and none turning, with boxes up to 71 by 18.5 units.

**Where a prop goes.**

- **The desktop app** makes each prop an item. Its box is `propSize` in meters
  (width and height on the grid's x scale, depth on its y scale), else half a
  unit square; with no height it is a floor item. A file-sized flat panel
  (depth 0) gets a quarter step of depth (`PANEL_DEPTH_STEPS`) so it draws,
  with its width and height kept. Its color is the
  prop's own (FORMAT.md §2.7). Its rotation at any page is `propAngle` plus
  its turn there (`propAngle` 0 when absent), so a merged prop standing along y
  starts at 90°. A merged prop that turns gets one rotation per page whose
  rotation differs from the last written one by 0.5° or more, read at the
  page's set count (its last record at or before it). The rotation is
  written on the page's end beat with a transition one count longer than the
  page, so the prop starts turning as the move starts and finishes as it
  arrives, eased in between rather than following each count. On the show's
  last page, when the show has no closing hold, that beat does not exist and
  no beat may be stored past the show's end (adding a drill after the show
  would push it), so the rotation goes on the page's last beat with a
  transition as long as the page, and the prop finishes its turn one count
  early. The closing-hold page writes no turn. The plan raises one
  `sizeInferred` notice counting the props whose size was not in the file
  (none on the local corpus). A prop wearing a picture the package holds gets
  a generated box model wearing it; a `pictureNotApplied` notice is raised for
  each picture whose wearers did not get one (see FORMAT.md §7 item 2).
- **An `.om` show** carries a prop's `size`, `sizeSource`, `model`, `image`,
  and a merged prop's `parts`, `angle` and per-count `turns`, in
  `extras.props`, and the performers' `changes` in `extras` (§5).
