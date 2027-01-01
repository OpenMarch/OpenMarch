# Timeline UI

The spec (`spec.md`) deliberately leaves out the editor UI (§14). This file is
the UI's source of truth: it adopts the timeline built on the `0.2` branch as
the reference presentation, and maps it onto the spec's model. Phase 8 builds
from it. The spec still wins on the model; this file decides presentation.

- Reference: `origin/0.2` at `568056aa`, in
  `apps/desktop/src/components/timeline/` (`Timeline.tsx`, `TimelineVariants.tsx`,
  `TimelinePrimitives.tsx`, `TimelineViewModel.ts`, `TimelineGeometry.ts`,
  `TimelineCanvas.tsx`, `TimelineStoryFixtures.ts`, `Timeline.stories.tsx`).
- Run the stories to see it: they cover the expanded and collapsed densities,
  page and track selection, range selection with Create Track, inactive spans
  and a 512-beat show.
- Status: accepted by the project owner on 2026-09-30 (P8.0). Open questions U-Q1 to U-Q4 are deferred to the Phase 8 work that meets them, decided from the spec where it can, and recorded here when decided.
- **UI-9 overrides (2026-10-01).** In timeline mode, UI-9 replaces page selection, Create Track and per-marcher and per-shape tracks. Text elsewhere in this file that describes those (UI-3, UI-6's Create Track, the view-model table, the inspector's "selected page") describes what is built today; the package that builds each part of UI-9 rewrites it. Where they disagree, UI-9 wins. Its open items and TODOs are in U-Q5 and the backlog at the end of this file. **UI-10 (2026-10-03)** replaces parts of UI-9; where they disagree, UI-10 wins.

## What the reference UI is

- A page ruler (page buttons, measure labels, rehearsal marks), a beat grid, a
  waveform lane, a draggable playback cursor, a transport, and zoom.
- Tracks drawn as one clip each, packed into rows automatically. Two densities:
  expanded (22 px rows) and collapsed (5 px micro-pills).
- Selection: a page, a track or a free range, shown as one overlay with
  draggable start and end flags and an "N counts" badge. **Create Track**
  appears for a range when a target is selected.
- Moving a clip snaps to whole beats and commits once, on pointer-up.
- Units are beat indexes with half-open `[start, end)` ranges, the same as
  spec §7 and ADR 0012.

## Decisions

- **UI-1: dashed "inactive" spans mean "stolen".** Inside a clip, a span is
  inactive where the target has an assignment in that timeline but a
  higher-layer assignment wins (spec R-2), or where the target has no
  assignment in that timeline. This is derived from the resolver; nothing
  extra is stored. (0.2's draft `transition_assignment.is_active` column is not
  adopted.)
- **UI-2: timelines start and end on any beat.** The spec allows motion to begin
  mid-page, which breakaways need (golden vector G2 steals at beat 8 of a
  16-beat move). The UI snaps to page lines by default as an aid, and a
  modifier key turns snapping off. The reference validator's page-boundary
  rule is removed when the components are ported.
- **UI-3: the default tracks (answers U-Q1, P8.8).** _Superseded in timeline
  mode by UI-9 (one track per timeline)._ The timeline shows every
  shape track, plus a marcher's track in a timeline when the marcher moves
  individually there (it has an assignment to a one-slot transition without a
  shape, which is what Create Track makes for a marcher) or is selected.
  Group moves without a shape, such as a converted page show's page moves,
  show only for the selected marchers. Why: the number of default tracks
  follows what was authored (shapes and individual moves), not the band's
  size, so a 250-marcher show doesn't open with hundreds of tracks; a shape
  track already stands for its members; an individual move has nothing else
  to stand for it, and is how a breakaway steal (G2) shows; and the selection
  brings up any other marcher on demand.
- **UI-4: shape track activity (answers U-Q4, P8.8).** The provisional rule
  stands: a shape track is active where at least one member's winning span
  is in its transitions, and inactive where every member is stolen or none is
  assigned. A partial steal (G12's leader) shows on the stolen marcher's own
  track, not on the shape's.
- **UI-5: the zero-length beat 0 isn't drawn (P8.8).** Every show starts with a
  fixed beat 0 that has no time (`timeMap.ts`). The timeline's x axis starts
  at beat 1: view beat `v` is spec beat `v + 1`, and spec positions in
  `[0, 1)` draw at view 0, so the first timed page starts right after the
  initial page's inset. `Timeline` converts at its boundary: its props
  (tracks, playback position) and its commands (seek, clip move, Create
  Track) stay in spec beats, and a clip move sends the clip's spec range
  shifted by the dragged beats. A Create Track range from view 0 sends spec
  beat 1, which is the same show time as beat 0.
- **UI-6: the timeline's commands (P8.9).** _Create Track is superseded by
  UI-9's **Add selected marchers**; clip moves stand._ A clip move shifts its whole spec
  timeline, every transition and assignment in it, by the dragged beats
  (`shiftTimeline`); shapes and destinations stay put, so every position moves
  in time only. A shift that would leave beat 0 is refused (E-ARGS), and a
  clip dropped where it started writes nothing. Overlapping the same marchers'
  other moves is fine: spec §6.2 decides who plays (2026-10-16; such a shift
  was refused with E-A3 before). Create Track's target is a
  shape picked by selecting its track, which takes the selected marchers, or
  else the one selected marcher. Its layers follow spec §6.2: it is above
  the page moves it overlaps, so it steals that range (R-2) the way a
  breakaway does (G2). A block with fewer cells than marchers is refused
  (E-T4). A marcher's new track starts at its position at the range start, so
  it doesn't jump there, but it holds still over the range. If the track steals
  a move in progress, the marcher stops for the range and the stolen move then
  resumes with a catch-up, a visible change of speed, because progress is
  measured against that transition's own end (D-7).
- **UI-7: casting and layers (P8.4).** For direct and arc, casting gives each
  marcher a slot by nearest slot: the cast that makes the total distance from
  where the marchers stand to their slots' destinations as small as it can be.
  A new marcher stands where it is at the transition's start; for a recast, a
  member stands where it is when its row first wins (R-2), which is later than
  the row's start when a breakaway steals that, and a row that never wins can
  take any slot. Create Track into a shape casts this way too, instead of
  filling slots in id order (by id past 500 marchers, where the solve gets
  slow). Follow the leader isn't cast by nearest slot: its founders go to
  `p_{n-m+q}` by trail order (R-9, R-12), so under `inherit` their slots don't
  matter and one more founder shifts every target. New marchers take its
  lowest vacant slots, and recasting it is refused. A marcher cast into an
  existing transition gets an assignment over the whole transition, ranked
  against that marcher's other moves by spec §6.2; the inspector then names
  the moves that take over from it and the moves it takes over. A recast that wouldn't shorten the
  total distance is refused, so ties never reshuffle anybody. Recasting a
  direct or arc move changes the slot order that a later follow-the-leader
  move under `inherit` takes its trail order from (R-12), so it can reorder
  that trail (the FTL → box → FTL case that QA-SC-07 judges); the recast help
  says so. Why: nearest-slot casting keeps paths short and avoids crossings
  without the designer placing everyone by hand; casting reads the positions
  from the rows inside the edit's own transaction, so it can't plan from a
  resolver that hasn't caught up with an earlier edit.
- **UI-8: a clip is a timeline (C-11, P8.10).** Every transition starts and
  ends with its timeline, so the timeline is the unit the user sees split up:
  a marcher track's clip spans its whole timeline, and the marcher's own
  assignments show as active spans inside it (dashed where it isn't in the
  move, UI-1). Several transitions can share a timeline (several groups moving
  over the same counts); they share its clip range. Changing a range always
  moves the timeline with all of its transitions. Why: with transitions
  starting and stopping anywhere inside a timeline, it was unclear what a
  timeline meant; now it is the container for one start and one stop.
- **UI-9: pages are flags; the selected timeline is the editing context (C-12,
  project owner, 2026-10-01).** Supersedes page selection, Create Track
  (UI-6) and the page-scoped drag of P7.2 in timeline mode. Built by P8.11,
  P8.13, P8.14 and P8.15, then P8.12 (phases/08-authoring-ui.md). Items
  marked _lead default_ were filled in by the lead so the work can start; the
  owner may change them.
  - **Pages.** A page is a cosmetic flag; it owns no motion. A page is named
    by its **end** flag, where marchers arrive, as page counts already are
    ("counts to get to this page", `Page.ts`): page N's box is the range from
    the previous flag to N's flag. Anything that goes somewhere ends on a
    page's flag. Clicking page N's box selects the stored timeline with
    exactly that range (its page timeline), or, if there is none, an empty
    one that isn't stored yet. It is stored the first time marchers are added
    to it. Timelines track the page: a timeline edge on a flag follows the
    flag when it moves (P7.5's edge rule stands), but the motion belongs to
    the timeline.
  - **Home (page 0).** Clicking the initial page box seeks to beat 0 and
    selects no timeline. Nothing is dimmed, every marcher can be moved, and
    moves edit homes.
  - **One timeline per range.** At most one timeline has a given range, so a
    page box always means one timeline. Several groups moving over the same
    counts are several transitions in that timeline (UI-8). Relaxed by UI-25
    (2026-10-16): a move split off another keeps its range, and the page box
    stands for the oldest.
  - **One transition per marcher per timeline.** Adding marchers always spans
    the whole timeline, and adding a marcher already in it does nothing. So
    "the marcher's transition in the selected timeline" is always one row.
  - **Playhead.** The paused playhead rests on any whole beat and the canvas
    shows positions there. Selecting a timeline seeks it to the timeline's end
    beat.
  - **Play.** Play resumes from the playhead. With a timeline selected, it
    loops that timeline: at its end it jumps back to its start, and play from
    at or past its end starts at its start. With none selected, it plays on.
    Pausing keeps the selection.
  - **No selected page.** Nothing in timeline mode reads a selected page:
    editing uses the selected timeline, and rendering, playback and the
    inspector use the playhead. Data that still belongs to a page reads the
    page containing the playhead (or ending at it). Marcher appearance stays
    by page, but is resolved into a step function keyed by each flag's beat
    and sampled at the playhead, or at the live beat while playing, as on the
    `coordinates-v2` branch (`dbToMarcherAppearanceTimeline`,
    `getAppearanceAtTime`), without the dropped per-marcher-page overrides
    (P7.14). Between two flags the field shows the appearance of the last
    flag crossed, playing and paused, as page-mode playback and the video
    export do (project owner, 2026-10-06; VALIDATION.md V-37). This differs
    from page data such as notes, which reads the page containing the
    playhead. Built in `services/appearance/appearanceSteps.ts`; hidden
    marchers can't be selected by the same rule.
  - **Page-relative tools (project owner, 2026-10-02).** Features built on
    "the selected page" keep working, relative to flags and the selection:
    - Next, previous, first and last page (shortcuts and transport) move the
      playhead to that flag and select that page's timeline (home for the
      first flag).
    - Set all or selected marchers to the previous page sets each marcher's
      ending in the selected timeline to its position at the timeline's
      start (a hold); to the next page, to its position at the next flag.
      Refused with no timeline selected.
    - Previous and next page paths show positions at the selected timeline's
      start and at the next flag; with no timeline selected, nothing.
    - Opening a show selects home.
    - Undo and redo move the playhead but leave the selection alone, until
      the backlog item on undo's selection is decided.
  - **Deprecating page selection.** Page selection stays in page mode until
    the flip; `SelectedPageContext` goes with page mode in Phase 10. In
    timeline mode nothing reads it, and a dev-mode warning when
    `useSelectedPage` is read in timeline mode keeps new code from bringing
    it back. Coordinate sheets and drill-chart exports loop over every page
    and don't read the selection, so they stay.
  - **Create page at playhead (was +, then Add page).** When the paused playhead isn't on a flag
    (and there is a beat there), right-clicking the playhead opens a menu with **Create page at
    playhead**, or press **F** (for flag). It adds a page whose flag is at the playhead in one
    edit. The menu's entries are the actions' labels and show their shortcuts, which can be
    rebound in Settings and are in ⌘K (_owner, 2026-10-19_: F rather than P, because Shift+P and
    Alt+P are taken). Until
    2026-10-19 this was a **+** just after the playhead; the owner moved it to
    the playhead's menu because a button on the end of the start flag–playhead
    pair read as acting on that range, while adding a page only puts a flag at
    one beat (_owner, 2026-10-19_). Older notes below that say **+** or **Add page** mean this
    entry.
    **+ Add N-Count Page (2026-10-20, owner).** With the paused playhead past the last page (the
    shaded "no page" zone), a pill beside its head reads **+ Add N-Count Page**, N being the counts
    from the last flag to the playhead (not from the start flag). Clicking it adds that page, as
    **Create page at playhead** does there. Hovering or focusing it shades the new page's range,
    unless the window already shows it (the start flag on the last flag). Where it wouldn't fit before the timeline's visible right edge, it sits on the playhead's left. Holding Shift turns it into **+ Add N-Count Subset**, which adds the page as a subset, as **Create subset at playhead** does (_owner, 2026-10-20_). It replaced **+ N counts** after the last flag and its
    right-click menu (endless-counts.md EC-10, EC-16). The page that was split keeps its flag, id and
    per-page data (notes, appearance); the new page comes before it, and
    later pages renumber, unless it is a subset page (below). Only page rows change, plus
    `last_page_counts` when the last page is split; no timeline is written,
    so motion is unchanged. The new page is selected. Pages store their
    start beat, so this inserts a row at the split page's old start and moves
    that page's `start_beat` to the playhead. Past the last flag, nothing is
    split: **+** appends a page ending at the playhead, in Basic (UI-19) too
    (_owner, 2026-10-12_); it never adds beats, so where the music ends on
    the last flag there is no **+** past it. The timeline keeps 32px after
    the last beat so **+** stays on screen at the show's end.
  - **The page's move drops out of the split box (owner, 2026-10-19).** A page's own move is
    not drawn as a clip: its box stands for it (UI-10). Splitting the box leaves that move
    fitting no box, so it shows as a clip for the first time. Instead of appearing in its row,
    the clip slides down from the page row, drawn over the page bar, in about a third of a
    second, so it reads as coming out of the page. **Deleting a flag** but not its moves is the
    same (owner, 2026-10-19): the merged box fits neither page's move, so both drop out of it.
    Found by identity (a move a page box stood for that now has a clip, `useClipDrops`), so the
    inspector's **Split page** and redo drop the same way, and a move made on purpose (a window,
    **Add selected marchers**) just appears, whatever its range. Only the dropping clip draws
    over the page bar; it takes no clicks until it lands. The page boxes themselves don't
    animate (owner). With reduced motion nothing moves. V-289.
  - **Subset pages (2026-10-13).** The playhead's menu (right-clicking **+**
    until 2026-10-19) has **Create page at playhead** (F) and **Create subset at playhead**
    (Shift+F: Shift for the smaller step, as Shift+Q/E steps a beat), each with the name the new
    page would get, muted, and its shortcut. The subset one adds the same page as a
    subset: it takes a letter ("3A") and no later page renumbers. Right-clicking
    a page box offers **Subset** with a switch in front of it (2026-10-20; it was
    **Change to subset** / **Change to normal page** before), matching the Subset
    switch in page mode's menu and the inspector. It flips the page
    and its name, and a later page's number may change as a subset page joins
    or leaves the numbering. Home can't be a subset (it has no box). Each action
    is one undo step.
  - **Selection.** With a stored timeline selected, marchers without a
    transition in it are dimmed, and a dimmed marcher can't be selected or
    interacted with at all: clicks and box selection pass over it, and
    selecting a timeline deselects any selected marcher that isn't in it. So
    a selection never mixes dimmed and undimmed marchers. With none selected,
    or with a range that has no stored timeline yet (a new page's box, or a
    dragged range), nobody is dimmed: that range is where a timeline is
    created, not edited, so marchers stay selectable for **Add selected
    marchers**, and canvas moves there are refused (project owner,
    2026-10-02).
  - **Editing.** With a timeline selected, a canvas drag, nudge or alignment
    sets the **ending** coordinate of each moved marcher's transition in that
    timeline. Its start is already defined: wherever the marcher is at the
    timeline's start (R-4). With no timeline selected and the playhead off
    beat 0, canvas moves are refused with a hint to select one.
  - **Editing off the end (temporary).** While the playhead isn't on the
    selected timeline's end beat, canvas moves are refused with a hint to go
    to its end, because the canvas would show a mid-move position while the
    edit sets the ending. TEMPORARY: editing anywhere in the timeline will be
    supported later.
  - **Adding marchers.** Right-click a timeline or page box and choose **Add
    selected marchers**. The right-click doesn't change the timeline
    selection, so the marchers to add are picked first where they can be
    selected: at home, with no timeline or a range not stored yet selected,
    or in a timeline they're already in. To create a timeline that isn't a
    page, drag a range, select marchers, then right-click the range. Each marcher
    gets its own transition, because each moves individually: a one-slot
    shapeless `direct` transition spanning the timeline (C-11), whose
    destination is the marcher's position at the timeline's end, so adding
    changes no motion on a linear path. (A context menu for now; the gesture
    gets a UX pass later.)
  - **New marchers.** A marcher created in timeline mode joins every stored
    timeline automatically, with its own one-slot transition whose
    destination is its home, so it stands at home and nothing else moves.
    Layers follow the rule below. This keeps P7.3's join, one transition per
    marcher instead of a slot in a shared group transition.
  - **Removing marchers.** Removing a marcher from a timeline deletes its
    assignment and its own one-slot transition. It never deletes the
    timeline, which stays stored, and selectable, even with nobody in it.
  - **Layers.** A marcher can be in timelines that overlap. Who plays follows
    spec §6.2 (project owner, 2026-10-16): a page's own move is underneath;
    otherwise the move that starts later takes over, and of two that start
    together the shorter one wins. When the winning move ends, the other one
    resumes from where the marcher is and still ends where it ended (R-5,
    D-12, D-7). Adding to a timeline that partly overlaps, or strictly
    contains, one of the marcher's timelines is allowed; it was refused before
    (P8.14). Adding one that has exactly the same counts as another of the
    marcher's moves is refused (L-4). Ctrl+click on the timeline is ignored
    (it opens the context menu on macOS).
  - **Creating a timeline.** Click and drag on empty timeline space selects a
    range (snapping as in UI-2), which acts as an empty timeline that isn't
    stored yet; **Add selected marchers** on it creates the timeline. It
    replaces Create Track.
  - **Tracks.** The timeline draws one track per stored timeline, however
    many transitions it holds, so a group of one-slot transitions is one clip.
    This supersedes UI-3's marcher and shape tracks in timeline mode.
  - **What the selection holds** (_lead default_). The selection is home, a
    range, or nothing. A selected range resolves to the stored timeline with
    that range when there is one (one per range), so it survives the first
    **Add selected marchers** storing it, and undo deleting it. A clip move
    of the selected timeline moves the selection with it.
  - **The end of the show** (_lead default_). The paused playhead may rest on
    the last flag (the show's end beat), so the last page's timeline can be
    selected and edited there.
  - **More than one row** (_lead default_). If a marcher has more than one
    assignment in the selected timeline (a converted or shape-cast show), a
    canvas edit of it is refused with a hint to use the inspector. UI-9's own
    flows never make a second row.
  - **New marchers and overlaps** (_lead default_). Superseded: since the
    2026-10-08 amendment a new marcher stands at home with no moves, and
    since 2026-10-16 partial overlaps are allowed (spec §6.2).
  - **Deleting a flag.** Deleting page N's flag deletes N's row and moves
    page N+1's start back to N's start, the exact inverse of **+**: N+1 keeps
    its flag, id and data (per-page data follows the page that keeps its
    flag). Deleting the last page's flag makes the previous page last. If the deleted flag was the selected page's, the merged page is selected (the previous page's box, or home, when it was the last page).
    Timelines are unchanged, so motion is unchanged (P8.13, lead,
    2026-10-02).

  Why: pages mark checkpoints without owning motion, and the timeline is the
  container for its transitions (C-11). Editing the selected timeline's ending
  coordinates, with starts taken from where marchers already are, keeps every
  edit local to one container. The steal-and-resume rules already let a short
  timeline sit inside a longer move without breaking it. Empty timelines
  aren't created, but a timeline that loses its marchers is kept: P8.10's rule
  that a timeline goes with its last transition doesn't apply to removing
  marchers.

- **UI-10: the start flag and the playhead; dragging adds (project owner,
  2026-10-03).** Supersedes, in timeline mode, UI-9's **Adding marchers**
  through the menu, **Selection** dimming, **Editing off the end**, **Play**'s
  loop, and the line "anything that goes somewhere ends on a page's flag".
  UI-9's other rules stand, including **One timeline per range** and **One
  transition per marcher**. Built by P8.17 (phases/08-authoring-ui.md). Items
  marked _lead default_ were filled in by the lead; the owner may change them.
  Research and evidence: the "Origin and Arrival" report (P8.17 log).
  - **The edit window.** The editing context is the range from the **start
    flag** S to the paused **playhead** P. S is where movers leave from (their
    origin is wherever they are at S, R-4); P is when they arrive. With P after
    S the window is `[S, P)`. With P on or before S (just after **Stop**), the
    window is the page box ending at or holding P, as if S followed P. At beat
    0 it is home, which edits homes (UI-9 Home).
  - **Dragging adds.** A canvas drag, nudge or alignment at P sets where each
    moved marcher arrives at P, leaving S. In one undoable edit it creates the
    window's timeline if none has that range (one per range still holds), adds
    any moved marcher that isn't in it (UI-9's own transition and layer rules),
    and sets their endings. There is no **Add selected marchers** step; the
    menu item is removed. A window that crosses page flags passes through
    (project owner, 2026-10-04; research/ownership/10-cross-page-windows.md).
    Who plays inside the window follows spec §6.2 like everywhere else
    (project owner, 2026-10-16): the drag wins over page moves and over moves
    that started before the window, which stay stored underneath and come back
    when it is deleted; a move that starts inside the window wins from its
    start. One that also ends inside the window hands the marchers back, so
    they still arrive where they were dropped. One that runs past P means they
    aren't at the dropped spot at P, and the toast names the move that takes
    over. A move the window runs into partway catches up after it (R-5). An info toast names what was
    passed through, including page flags with no stored move under sparse rows,
    and offers **Start from Page N** (was "Only change Page N", renamed by
    defined-coordinates 07c §2), which moves them from the last flag before P
    instead, as its own undoable edit.
  - **Arrivals off a flag.** P may rest between flags. A drag there creates a
    timeline ending at P, not a page (project owner, 2026-10-03). Pages stay
    cosmetic flags; **+** still adds one.
  - **The start flag follows navigation** (_lead default_; in Expert UI-26 keeps it put, and only
    Basic follows). Unless pinned, S is
    the start of the page box holding P (the previous flag), recomputed when P
    is moved by navigation: clicking the ruler, page boxes, page navigation,
    **+**. Since the UI-12 review it follows when the gesture ends, not during
    it: a scrub or a drag along the page boxes leaves S where it was (without
    pinning it) and S moves once, on release; arrow keys on the playhead move
    it once they settle (300ms after the last tap, or when a held key comes
    up). Play and Stop never move S; pausing a play-on run moves P, and an
    unpinned S follows it (UI-12 review), so the window doesn't silently span
    pages.
  - **Pinning** (_lead default_; removed by UI-26). Dragging the start handle, or dragging a
    range on empty timeline space, pins S where it is dropped (before P;
    past P it swaps with P, UI-21). A
    pinned S stays through navigation until P moves to or before it, which
    unpins it. Clicking a page box unpins it.
  - **Play, Pause, Stop.** Play plays on from P to the end of the show, with no
    loop. Pause leaves P where playback was. **Stop** stops and returns P to S.
    Superseded by UI-11.
  - **Dimming** (_lead default_). Nothing is dimmed and every marcher can be
    selected, since dragging is what adds. Showing who moves comes with the
    ghosts-and-paths work (report H1), not membership.
  - **Clips only off the page boxes** (project owner, 2026-10-03). A page box
    stands for the stored timeline with exactly its range, so that timeline
    gets no clip. Only timelines that start or end off a flag (a mid-page
    arrival, a pinned start flag) are drawn as clips. To change when a page timeline happens, move its flags
    (P7.5). Diagnostics of a hidden page timeline still
    show in the inspector (spec §8.9); a badge on the page box is a follow-up.

  Why: the community's most common complaint about drill tools is the number
  of steps and hidden rules between "I want these marchers there" and the
  edit. In UI-9 that path took 8 actions and two traps (a refused drag, and a
  right-click landing on the wrong timeline after a split). UI-10 keeps the
  model (the spec and C-11/C-12) and removes the membership step: who, where,
  leave when and arrive when are the selection, the drag, S and P.

- **UI-11: Play from the start flag (project owner, 2026-10-05).** Supersedes
  UI-10's **Play, Pause, Stop**. Its **From start** mode, **Pause** and **Stop** are superseded by
  UI-17 (two play buttons). Built on branch `timeline/ui11-preview-playback`.
  The owner asked for Logic-style "play from the start flag" so the move just
  edited plays back, and for Play to behave normally otherwise. A first
  proposal tied this to a pinned S and swapped keys by state; the critiques (a
  drill designer, a DAW user, a state-machine review) rejected that because the
  mode changed without the user asking and wasn't visible where they look. Here
  the mode is an explicit toggle, modeled on Logic's cycle mode, and turning it
  off loses nothing. Items marked _lead default_ were filled in by the lead.
  - **From start** is a mode only the user switches. On: **C**, the flag button
    on the transport, or dragging a range on empty timeline space (as Logic's
    cycle drag does; dragging the start handle or clicking a page box doesn't).
    Off: **C**, the button, the ✕ on the field badge, clicking the range bar,
    or **Esc** (after deselecting marchers and leaving isolation, one step per
    press). Turning it off keeps S, its pin and the window. Opening a show
    turns it off.
  - **No words on the timeline** (project owner, 2026-10-05, after three
    critiques). The start flag is a line with a pennant, a right triangle
    whose top is flat and whose long side faces down, hollow while From start
    is off and filled while it is on, so the state doesn't rely on color. While on, the window is tinted yellow, a 3px bar
    runs along the ruler's top edge (clear of the page numbers) inside a 10px
    click target at least 24px wide that turns the mode off, and the
    transport's flag button is lit in the same color. The words live on the
    field badge, "Space replays Page 3's move ✕", which flashes once when it
    appears. Light mode draws the flag's color as a darker ochre (about 3.6:1
    on the ruler; the theme yellow is about 1.9:1); dark mode keeps the
    yellow. The bar runs straight out of the pennant's top and the pennant's
    left edge is the line, so flag and bar read as one shape. The pennant is
    its own handle above the playhead's, so after **Stop**, when the flag is
    drawn on the playhead, it can still be dragged.
    Follow-ups from the critiques: end caps on the bar while looping, a faint
    bar on hover while off so a click turns it on, and a one-time hint on the
    first drag.
  - **Play (Space), From start on**, previews exactly the window the bar
    marks, S to P, with no roll on either side (project owner, 2026-10-05:
    playing past the bar read as a bug; V-24). At the end the canvas is back at
    P, which shows the arrival. With the loop on, it repeats until stopped.
    With no window (home) it plays on.
  - **Play (Space), From start off**, plays on from where you are (P, or a
    frame a paused preview holds) to the end of the show, as in UI-10. Pausing
    it moves P to the paused beat; an unpinned S follows P, a pinned one stays
    (UI-12 review; it kept S until then).
  - **Loop** (transport button, no shortcut) repeats the preview. It only
    applies while From start is on. An isolated timeline previews its whole
    range with no roll and always loops, as before.
  - **Playing never writes P.** Playback moves a separate cursor
    (`cursorBeat`), which the audio plays from and the paused canvas draws.
    Any write of the window (seeking, ranges, pages, home) clears it.
  - **Pausing a preview holds the frame** (_lead default_, V-25): the canvas
    and ruler show the paused beat and P is unchanged. Play resumes from the
    held frame. Clicking the ruler there makes it the new P. The first press on
    the field only returns to P, so nothing is dragged from held positions,
    and any shortcut other than the transport's does the same before acting.
  - **Stop (Shift+Space)** stops and returns to P. Paused with no held frame,
    it returns P to S as in UI-10.
  - **The playhead line moves smoothly** while playing (it follows the live
    position every frame); everything else, and every edit, stays on whole
    beats.

- **UI-12: a calmer timeline (lead, 2026-10-05).** The owner found the timeline "intimidating
  and clunky" and asked whether a compact and an expanded mode would help, then asked the lead to
  decide from the existing decisions. Four flow walkthroughs (everyday page writing, breakaways
  and clips, music and review, and a critique of the mode itself) found the weight came from
  clutter more than height: a reserved empty clip row, a waveform lane that is always empty in the
  app, a two-row transport of 14 buttons, and page/measure readouts in three places. So the
  default gets calmer first, and compact is a small, explicit extra. Six UX reviews of the first
  build (lanes, transport, zoom, compact, gestures, edit state) then shaped the rules below; the
  owner decided the items marked so. Defaults chosen on reasoning alone are V-27 to V-33 in
  research/ownership/VALIDATION.md. Built on branch `timeline/calmer-timeline`.
  - **Lanes.** Under the ruler are the measure row; the waveform, when audio is loaded; then the
    clip rows, one always kept with no chrome, so the first off-page clip doesn't move the ruler
    right after the drag that made it, and clips coming and going never move the waveform. Beat
    ticks are drawn once, in the measure row.
  - **The waveform** comes from the audio player's decoded, offset audio (`timelineWaveform.ts`):
    the loudest moment in each eighth of a beat, as filled bars, in decibels below the loudest
    moment the show's beats cover (−42 dB is silence), so a quiet ballad stays visible next to a
    loud closer. Its baseline stops where the audio does. The played part is the accent color, as
    page mode's waveform is (project owner, 2026-10-05), and follows the playhead smoothly while
    playing.
  - **Measures stay.** Musicians count by measure and rehearsal letter, as drill writers count by
    page. Measure numbers drop the "M" and start just right of their bar line, so the line doesn't
    cross them. Rehearsal marks are tabs in the measure row, in place of their measure's number;
    they are never thinned away when zoomed out, and numbers near them give way. Page labels hide
    when their box is too narrow to read them.
  - **One readout** (superseded by UI-13), in the transport: "Pg 3 · ct 8 m7.1". The count is counted to the page's flag,
    as page counts are, so the playhead on page 3's flag is count 8 of page 3. Past the last flag it
    reads "Pg 6 · +4". The paused clock shows the time at the playhead.
  - **The transport is the timeline's header row** (project owner, 2026-10-05, after reviewing
    four layouts in mockups and a survey of DAWs, editors, animation and drill tools). A side card
    took 324px of a 935px row at 1280 wide, and 566px with fullscreen's Perspective card. Animation
    tools, whose canvas is what you edit, put the transport in the timeline's one header row (Figma's
    Motion timeline, Rive, Blender, Unity), and no tool spends two rows; so the timeline is now
    edge to edge under a 32px row: Previous, Play, Stop, Next; From start with Loop; **Sound**; the
    clock and the readout; then Fit and Compact at the right. On a panel under 640px wide Sound,
    the clock, Fit and Compact fold into "⋯" (Bitwig's rule); Play, the page buttons, From start
    and the readout never leave. Sound is one popover for the music's mute, the volume and the
    metronome (Ctrl+M stays): in timeline mode mute silences the music only, so the metronome can
    count through it (page mode's mute still silences both).
    Shift+click on Previous or Next goes to the first or last page (Shift+Q/E stay). Tooltips name
    the shortcuts.
  - **The readout is a go-to box.** Click it, or press G, and type a page ("7", "2A", "pg 7"), a
    measure ("m23", or "m23.3" for its count 3) or a rehearsal mark ("C"); Enter goes there (a page
    selects its box), Esc cancels, and a miss is marked rather than guessed.
  - **Fullscreen and Perspective are on the field's zoom widget,** since they change the field's
    view, not the timeline's (video editors keep view controls with the viewer). Perspective is a
    popover with the slider and a reset; its button shows the angle whenever it isn't 0°, and it is
    disabled, not hidden, outside fullscreen, where the field isn't tilted. Page mode keeps its old
    layout until Phase 10.
  - **The zoom widget has a slider** above the buttons (issue #168), over the same range as − and +
    (20%–2500% of the canvas zoom). It is logarithmic, so equal travel is an equal zoom factor, and
    it zooms about the canvas centre like the buttons. It follows every other zoom input and the
    reset, and works in page and timeline mode.
  - **While playing,** a click on the timeline, and the page buttons, jump playback there and play
    on, as in a DAW; the playhead stays put. A preview jumped outside its window plays on;
    isolation keeps the jump inside the isolated range. A drag (a scrub) suspends playback instead
    (lead, UI-12 review): the audio stops, the field follows the pointer beat by beat, and
    playback resumes once from the release, as the same preview when the window holds that beat
    (V-35). Restarting the audio on every beat of a scrub stuttered. A scrub held past the
    timeline's edge scrolls it, and a scrub reaches the end of the show from anywhere on the
    timeline, as it already did on the ruler.
  - **Zoom is native to trackpads and wheels** (project owner, 2026-10-05: like Logic and Final
    Cut). A pinch, or Ctrl+scroll (Cmd on macOS), zooms smoothly about the pointer: events are
    applied once a frame, and the scroll that keeps the beat under the fingers is set before the
    frame is painted. A vertical scroll or swipe scrolls the timeline sideways. **Fit** (Shift+Z)
    fits the show; again goes back, about the playhead. Zooming out stops at the fitted zoom, so a
    show never shows as a sliver; the zoom is saved once a gesture settles, and a fitted timeline
    opens the next show fitted. The scrollbar's track is always there, so zooming never changes
    the strip's height. The zoom in and out buttons are gone.
  - **Compact** is an explicit button in the transport, lit while on and remembered for every show
    (`timelineCompact`). Nothing turns it on or off by itself, as UI-11 asks of modes, and it never
    moves or hides the transport (every surveyed tool keeps its transport visible however short the
    timeline is): only the rows under the header shrink, to the ruler, a measure row with the
    rehearsal tabs, the window's count and the start flag's pin, a 12px waveform, and clips as 6px
    bars in 12px rows whose hit areas never overlap. It leaves out the measure numbers.
  - **A plain drag scrubs; Ctrl+drag draws a range** (project owner, 2026-10-05: the ruler scrub
    "feels right", and ranges go behind a modifier). A drag anywhere on the timeline moves the
    playhead with the pointer; a press on a page box that doesn't move still selects the box.
    Ctrl+drag (Cmd+drag on macOS, where Ctrl+click is a right-click) draws a range, on page boxes
    and clips too, which still turns From start on (UI-11's cycle drag). A click or scrub lands on
    a downbeat or page line within 6px; Alt turns that off, as it does for dragged flags (Shift is
    the canvas's fine nudge and the transport's first/last page). While the pointer is down the
    playhead line (with **+**, the played waveform and the window's tint) steps beat by beat with
    the playhead, on the beat a release would land on: the nearest beat, or the downbeat or page
    line within 6px (project owner, 2026-10-07: "I like the beat-level drag in the playhead", after
    trying a line that glided under the pointer between beats). Each step is drawn in the pointer
    move that makes it, not after React renders the new beat, so the line never lags the pointer.
    Where the playhead can't follow (isolation holds it inside the isolated range), the line stays
    on it.
  - **A pinned start flag stays pinned until unpinned** (pins removed by UI-26) (supersedes UI-10's "until P moves to or
    before it"): scrubbing is now the commonest gesture, so moving the playhead never unpins it.
    With P on or before a pinned S the window falls back to the page box holding P, as after Stop.
    Only the pin, **Unpin** on the field line, a page box or home unpin it. A pinned flag has a pin
    beside its stem in the measure row, clear of its handle and of a rehearsal tab on its beat (the
    stem keeps UI-11's widths, so pennant and stem stay one shape). Hidden in isolation.
  - **The field line says what a drag edits,** replacing UI-11's badge: "Editing home positions",
    "Editing Page 3's move", "Editing Page 3, counts 3–6", or "Editing After page 6, counts 1–4".
    It is quiet (no border, subtitle text) for an ordinary page: a whole page box, not pinned, From
    start off. It turns prominent, and flashes once, when anything is unusual: a partial window; a
    pinned start flag, with an **Unpin** button; a window passing page flags, "· passes through
    page 4's set", which never truncates; or From start on, "Space replays it ✕". It notes a held
    preview frame, dims while playing, hides in isolation, takes the pointer only on its buttons,
    and is read to screen readers once the window settles.
  - **Clicking a clip selects its timeline** (answers U-Q5's TODO): the start flag goes to its start
    (pinned when that isn't a flag) and the playhead to its end, as a page box does. A press that
    doesn't move is a click, so it never snaps the clip to a page line, and a drag doesn't also
    select it.
  - Not changed: From start is still off when a show opens. Follow-ups: jumping between rehearsal
    marks, a visible way into the beat
    editor in timeline mode, a hint for double-click isolation, a one-time hint for Ctrl+drag
    (backlog), timeline zoom keys besides Shift+Z (Ctrl+= and Ctrl+- are the app's page zoom),
    viewport-sized canvases for long shows at high zoom, and computing the waveform's envelope in
    the audio worker.

- **UI-13: page, count and measure, told apart (project owner, 2026-10-05).** The owner found the
  page, measure and count display unclear. A review of the running app found page and measure
  numbers both bare digits one row apart (home's "0" over measures "1 2 3 4"), a readout running
  three numbers together ("Pg 2 · ct 7 m6.4"), broken text with no measure ("m–.1" at home,
  "m—.32" in a show without measures), no count numbers on the timeline, a window badge ("7
  counts") repeating the readout's count with another meaning, and a playhead tooltip that covered
  the readout and, while playing, named the next page on a flag. A UX review of the first proposal
  cut it back: no new row, no "16 ct" page lengths, no "m" back on the ruler, and one vocabulary.
  Supersedes UI-12's **One readout** text, and its playhead tooltip.
  - **Page boxes** keep their bare label at the flag (no "Pg": the box and a heavier weight tell it
    from the numbers under it; project owner), sticking to the viewport's edge while the flag is
    scrolled away, so a long page always shows its name. Home is a house, not "0".
  - **The readout** is "Pg 2 · ct 7/16", then a dim "m4 beat 4". The "/16" says whose count it is;
    a measure's beat counts from its downbeat, so on a flag it reads "ct 16/16 m7 beat 1". Home
    reads "Home"; past the last flag, "After pg 4 · +4". The measure part is left out when the show
    has none there, and below 500px (project owner: musicians count by measure, so it stays as long
    as it fits). Screen readers hear "Page 2, count 7 of 16, measure 4 beat 4". It keeps a minimum
    width, so the transport doesn't shift as the count changes.
  - **No playhead tooltip.** The readout is the one place the position is written; the playhead's
    accessible name spells it out. Both read `getPageCountAt`, so they always name the same page.
  - **Counts without measures.** A show with no measures numbers the counts of the playhead's page
    in the measure row, each just left of the beat tick it lands on, so the last count sits on the
    flag. Beat ticks stay on every beat (project owner). Numbers thin by doubling steps from the
    page's start (2, 4, 8…) as zoom drops, always keeping the flag's count. Compact keeps the
    ticks, not the numbers.
  - **The window badge** shows only while a handle is dragged or when the window starts off a page
    line; from a page line its length is the playhead's count, which the readout shows. It uses the
    field line's words: "counts 3–6" inside one page box, or "12 counts" when it passes a flag.
    Past the last page flag it always shows (#163). It counts the window, start flag to playhead
    (_owner, 2026-10-20_; until then it counted from the last flag, which **+ Add N-Count Page**
    now says); with a flag after the window's end the rule above holds.
  - Deferred (UX review): counts along the selected page box in shows with measures, a count
    under the pointer while hovering, and thinning to downbeats in odd meters.

- **UI-14: editing, renaming and deleting a move (lead, 2026-10-07).** The owner asked whether a
  custom track can be edited or removed once it's made: "If we can, it's not obvious as a user."
  It couldn't: in timeline mode a clip (a timeline off the page boxes, UI-10) had no menu, no
  name, and no Delete, and the inspector explained at the selected page's end, so a clip ending
  between flags showed another move's transitions. A clip is now called a **move** in all UI text.
  Items marked _lead default_ were filled in by the lead; feel-based ones are V-38 to V-55 in
  research/ownership/VALIDATION.md. Built on branch `timeline/edit-moves`. A review by four persona
  testers (2026-10-08) found Edit move couldn't edit the move, the delete toast's Undo could undo
  a later edit, Enter leaking to the app's shape shortcut, and hit-target problems; the items
  below include that fix round. A second review by four more (round 2, the same day) found keys
  and focus going astray, move numbers shifting, a leftover selection, and dashed clips that
  didn't say why; the items marked _round 2_ are its fixes.
  - **The clip menu.** Right-clicking a clip opens **Edit move**, **Rename move…** and **Delete
    move** (red, last, after a separator). Page boxes keep **Delete page** and **Delete page and its moves** (UI-18); a dragged range
    still has no menu in timeline mode. While playing, Edit and Delete are disabled with the reason
    ("Pause to edit or delete a move."); Rename stays, since it changes only a label (_lead
    default_, V-42).
  - **Why an entry is unavailable** (owner 2026-10-20, every timeline menu). A disabled entry
    keeps its words, dimmed, and shows a **?** at its end; the reason opens beside it while the
    entry is hovered or arrowed to, or when it's pressed, and the menu stays open. One Escape
    closes the tip and the menu. The entry stays in arrow-key order and screen readers hear the
    reason as its description. Until then the reason was a muted line under the entry.
  - **The ⋯ button.** The selected clip (a click selects it, UI-12) shows a ⋯ button ("Move
    options", an 18×16px target) at its right end that opens the same menu, so it is found without
    right-clicking. While the clip's end is scrolled past the timeline's right edge the button
    sticks to that edge, inside the visible part of the clip. A clip too narrow for its label and
    the button keeps the button just past its right edge, so the only visible way in never hides.
    With the clip focused, the ContextMenu key or Shift+F10 opens the menu there. Enter on a clip
    that isn't selected selects it, as a click does; Enter on the selected clip, or F2 on any,
    renames (as in a file list; V-48, code review). In compact the button sits on the thin bar.
  - **Clips show their label** (_lead default_, V-39). A clip at least 40px wide shows its name in
    expanded mode, cut with an ellipsis, beside the ⋯ button; narrower clips and compact bars keep
    it in the tooltip. Clips had no visible text before, so a name would have nowhere to show.
  - **"Move 2" for life** (_lead default_, round 2, V-49; reverses numbering by start). A new move
    stores "Move N" as its name when it is made, one more than the highest stored
    (`createRangeTimelineInTransaction`), so nothing renumbers it: deletes, undo, redo and reload
    keep it, and SQLite reusing a deleted id doesn't matter. A page's own timeline stays unnamed.
    A move from before this (unnamed) shows the number after the highest by start, then id, and
    stores it the first time a new move is made, so the new one never takes a number on screen.
    Clearing a typed name gives the next free number; clearing "Move N" keeps it. "Timeline 7"
    read as part of the UI, and as "Timeline" once cut. A move's color goes by its stored id
    (`timelineColor`), on the clip and its isolated paths, so it doesn't change either.
  - **Short clips under the start flag and the playhead** (_lead default_, V-47). Below the ruler
    and measure rows (over the waveform row and the clip rows) the start flag and the playhead are
    drawn but don't take the pointer: they are grabbed in the ruler and measure rows. A clip only
    a few counts long sat almost wholly under their 12px hit areas, so clicks on it missed; and
    (round 2) a Ctrl+drag started on the waveform row just right of the start flag dragged the
    flag, so a range drawn over counts 1–4 selected counts 5–8.
  - **Delete move** deletes the timeline, its transitions and their assignments as one undoable
    edit (`deleteTimeline`). Moves it passed through are stored underneath (UI-10) and come back.
    The window (S, P) stays put and now resolves to no stored timeline; an isolated move that is
    deleted ends isolation through the existing "timeline goes away" path, which puts S and P back
    where they were before isolating (09-isolation.md). A toast says "Deleted Go company front"
    with **Undo**, which runs the app's undo. It closes on the next edit, undo or redo, so its
    Undo can only ever undo that delete (V-44); otherwise it stays 8 seconds. There is no
    confirmation dialog: the edit is undoable (V-38). **Delete** or **Backspace** on a focused clip
    deletes its move; the clip handles the key and stops it, so it never reaches the app's
    shortcuts (Delete deletes a shape there). A Delete repeated while the move is being deleted,
    or on a move already gone, does nothing and says nothing. Focus goes to the next clip, else
    the previous one, else the timeline, never the page (round 2, V-55).
  - **Rename move…** turns the clip into an inline name field with its text selected. Enter or
    leaving the field saves, Esc cancels. Names are trimmed and at most 80 characters, and the
    field says so once a name reaches 80 ("80 characters at most") rather than cutting silently;
    an empty name gives the move its number back (above); an unchanged name writes nothing.
    One undoable edit (`renameTimeline`). Keys typed in the field stay there (G, Space, Shift+Z,
    Delete, Enter). After Enter or Esc, saved or cancelled, focus is back on the clip (round 2).
    Closed any other way (a click, a blur), it leaves focus where it went, the page included: a
    click on a marcher keeps Delete and the arrows for the marchers, and a click on another clip
    keeps them for that clip, so Delete never deletes the renamed move (code review). A name
    being typed is saved when the field goes away before it blurs (a click on the lane selects
    another window first), in the clip's field and the card's (round 2). The inspector's Move card
    has the same field. A name field left open while its move is deleted writes nothing and says
    nothing.
  - **Edit move isolates the move** (09-isolation.md; review, supersedes "doesn't isolate"): the
    window is its range with P on its end, its paths show, other marchers are dimmed, and a canvas
    drag sets where its marchers end up. On a move already isolated it stays isolated. It leaves
    fullscreen if the inspector is hidden and scrolls the Move card into view with a brief
    highlight, with focus on the card's heading, off the ⋯ button (_lead default_, V-40). It
    selects nobody (round 2): isolation already shows who is in the move, **Select them** selects
    them, and one Esc leaves. One Esc now leaves isolation however it was entered, also with
    marchers selected, which the same press deselects; the bar says "Done (Esc)" (round 2, V-51).
  - **The Move card.** While the window is a move with a clip (or that move is isolated, with P
    anywhere inside it), the inspector starts with a **Move** card, above the page and marcher
    editors (round 2, V-53), headed with the move's label: why its clip is dashed, when it is
    (below); the name field, where Enter saves and stays and Esc puts the name back and goes to
    the heading; when it happens, in the field line's words ("Page 3, counts 1–4", or "Page 2 count 5
    to page 3 count 4"; UI-13's one vocabulary); **Path**, for the whole move; "To change where
    they end up, drag marchers on the field at the move's end", with **Go to end** while P isn't
    there; "16 marchers" with **Select them**; and **Delete move**. A page timeline gets no card:
    pages are moved with their flags.
  - **Path, for the whole move** (_lead default_, V-45). A move is one one-slot transition per
    marcher (UI-9), so the transition editor bent one marcher at a time. The card's Path is Direct
    or Arc with one bulge, written to every transition of the move as one undoable edit
    (`setMovePath`); "Mixed" shows when they differ, and choosing a style makes them all the same.
    Follow the leader isn't offered: it needs a shape, which a move's transitions don't usually
    have. A move whose transitions all follow the leader (the shape editor can leave one so) shows
    "Follow the leader", not "Mixed", with neither radio chosen; Direct or Arc still changes them
    all as one edit (code review). The edit reads the paths under the write lock, so a choice sent
    twice is one edit.
    It is a radio group (round 2): the arrows move the choice and apply it.
    **Removed 2026-10-19** (owner: no setting a move's path for now): the card has no Path
    control; stored paths still play and draw, and `setMovePath` stays for when it returns.
  - **Per-marcher details** (_lead default_, V-46). With a move, the selected marchers'
    explanations and transition editors are about that move: they explain inside it, at P, or at
    its last beat when P is on its end (where the next move starts). They sit under a closed
    "Per-marcher details (16)" disclosure under the card, and when more marchers are selected than
    are shown it says "Showing the first 10 of 16 marchers".
    **Removed 2026-10-19** with the whole inspector Timeline section (owner: no debug details in
    the sidebar for users): no per-marcher explanations, show diagnostics or transition, slot
    and shape editors.
  - **The inspector explains at the playhead** in timeline mode, not the selected page's end
    (_lead default_, V-41), except inside a move, above. On a flag that is the same beat; between
    flags it is where edits land (UI-10). "Select a page to see why…" is gone, since there is
    always a playhead. While the playhead is scrubbed it holds the last settled beat, and the move
    the window was on with it (the Move card too, so the two never differ), and explains once the
    scrub ends, rather than rebuilding on every beat passed (code review).
  - **Keys on the move controls** (_lead default_, round 2, V-50). On a clip, its ⋯ button, the
    Move card and the isolation bar (`data-timeline-own-keys`), Space always plays and presses
    nothing; Enter activates the focused control; the arrows work the Path radios and do nothing
    on a focused clip. The app's registered shortcuts skip Enter and the arrows there
    (`isTimelineOwnKey`), so Enter on the card's Delete move deletes the move instead of creating
    a shape. The app's nudge is off on these controls whatever keys it's bound to
    (`skipsAppNudge`), so a user's own W/A/S/D nudge can't move marchers unseen either, while
    Ctrl+S still saves and Ctrl+A still selects all. (W/A/S/D nudged by default until #1417.)
    Elsewhere every shortcut works as before. Focused clips show an offset
    outline, apart from the selected clip's ring, and the card's controls a focus ring.
  - **A leftover selection** (_lead default_, round 2, V-52). Going to another move (a clip click,
    a double-click, Edit move) clears the marchers the previous move's **Select them** selected,
    while they are still exactly the selection; a selection changed since is the designer's own
    and stays.
  - **Dashed clips say why** (_lead default_, round 2, V-54). Where every member of a move is
    taken by another (the dashed spans, UI-4), the clip's tooltip, its screen reader description
    and its Move card say "Overridden by Move 4 on Page 3, counts 1–4" (`overriddenBy`,
    `describeMoveClips`).
  - **Words for screen readers** (round 2). A move's clip is named "Company front, move, Page 3,
    counts 1–4", in counts rather than beats, and ends in ", selected" when it is (it was a
    toggle, read as "pressed"); its description says why it is dashed and its keys: "Enter to
    select, F2 to rename, Shift+F10 for options, Delete to delete", or once selected "Enter or F2
    to rename, …". The isolation bar's key reads "Key: dotted gray
    paths show where this move would take marchers who left it". The field line's sentence is
    announced at once when it comes back after isolation, not the one from before isolating, and
    a one-count window is "count 3", not "counts 3–3".
  - **Tabbing through the rotation field** (round 2). The marcher inspector's rotation field saved
    every selected marcher on blur, even unchanged, which in timeline mode made a new move at the
    window (a tester saw a second move appear after pressing Enter in the card's Name field; it
    came from tabbing past the rotation field). It saves only after the group was turned.
  - **The timeline is its own stacking context**, so nothing on it (**+**, the playhead) paints
    over a menu, and a press inside a menu opened from the timeline never reaches the timeline
    (React events bubble out of portals).
  - Not in scope, follow-ups: deleting or renaming a page's moves (a page timeline has no clip),
    moving marchers between moves, a name on page boxes, and a move-wide editor for anything but
    the path (order, destinations as a shape). Seen in the review and left as they were on
    `timeline-try-2`: undo of a delete taking 1.5–2 seconds, the clip lane lagging the field after
    undo and redo, and developer wording in the per-marcher details (D-REBASE, founding span).
- **UI-15: dragging timeline edges (project owner, 2026-10-08).** The owner asked for two edge
  drags: "I should be able to move the start and end of a timeline/track, i.e. changing its
  length" (resizing a move), and "I should be able to MOVE where a page flag is" (UI-16), then asked
  for both as one feature. Design notes:
  [research/timeline-edges/README.md](research/timeline-edges/README.md) (the shared rules),
  [research/resize-move/README.md](research/resize-move/README.md) (edge cases E1–E22) and
  [research/move-page-flag/README.md](research/move-page-flag/README.md). Feel-based defaults are
  V-120 to V-128 (move edges) and V-60 to V-68 (flags).
  - **What stretches.** What you drag, and anything with an edge on it, takes the new counts; what
    you don't touch keeps its counts. The sets keep their coordinates (D-5): a move's set stays at
    its end and its path is re-timed, so the step size changes. Nothing is trimmed: a marcher never
    stops partway along its path.
  - **Snapping, for every edge.** Page lines and the paused playhead pull an edge from 12px,
    downbeats from 6px, else it lands on a whole beat. Alt keeps only the whole beat
    (`timelineEdgeSnap.ts`). A dragged flag skips the page lines: it stops a count short of every
    other flag, so they would only pull it toward beats it can't take (zoomed out, counts next to
    a neighbor became unreachable). Dragging a whole move keeps its own 24px page-line snap.
  - **Beats an edge can't take.** An edge never lands where two timelines would share a range
    (C-12), or where the rows can't follow. With the pointer over such a beat, the edge waits on the
    nearest allowed beat back toward where it started; the readout says why, and a move's clip gets
    a dashed red outline. Release commits where it waits. It never merges into the other timeline
    (owner, 2026-10-08, V-127).
  - **Walls.** An edge stops at what it would collide with or be cut short by, and the readout names
    it: a neighboring flag, a move attached to the flag, a marcher joining or leaving partway, or
    1 count. Other moves on the same marchers don't stop it (project owner, 2026-10-16, replacing
    V-121): where it now overlaps them, spec §6.2 decides who plays, and the counts that don't play
    are drawn faded. A page's moves it grows over catch up where it ends (V-20, V-21).
  - **Readouts.** One wording: "Page 3: 8 → 11 counts", "Move 3: 4 → 6 counts", then the reason.
  - **One edit, Esc cancels.** A drag commits once, on release, as one undoable edit. Esc, a lost
    pointer, or a drag brought back writes nothing. Esc during a clip drag never also leaves
    isolation.
  - **Where they're grabbed.** A flag by its page line through the page-box row (owner,
    2026-10-08; UI-16). A move by the handles inside its clip's two ends: up to 6px, at most a quarter of the clip, none on a clip
    under 8px (V-120). The ⋯ button keeps clear of the end handle. The start flag and the playhead
    run down over the clip rows and the page-box row (UI-21), and where they cross a move's end
    handle or a page flag's grip the line wins: move the line off to drag the edge. The selected
    move's start and end handles are the exception (#593). Selecting a move parks the start flag on
    its start and the playhead on its end, so there the handles win over both lines, for a mouse
    and a finger. Off the handles, the lines still take the press, at those counts too. A Ctrl or
    Cmd press stays with the line.
  - **Afterwards.** A selected move's start flag and playhead follow its new start and end; an
    isolated move keeps the playhead unless it was on the end. A playhead or start flag on a moved
    flag goes with it.
  - Not built (both gestures): keyboard resizing of a move's edges, live preview of moves attached
    to a dragged flag, edge scrolling while dragging, and a ripple mode that pushes later material.
- **UI-16: moving a page flag (project owner, 2026-10-08).** The owner: "I should be able to MOVE
  where a page flag is. Currently, once it's made, it's stuck there." Built on branch
  `timeline/move-page-flag`. Design note, edge-case table and prior art:
  [research/move-page-flag/README.md](research/move-page-flag/README.md). Items marked _lead
  default_ are V-60 to V-68. The rules it shares with resizing a move are in UI-15.
  - **A roll edit.** Dragging page N's flag gives page N what page N+1 loses. Every other flag,
    the beats, measures, tempo and music stay put. Timelines track the moving flag (U-Q5): a
    row edge on the flag follows it, and every other edge keeps its beat. So the sets keep their
    coordinates and the two pages' moves take the new counts. One undoable edit.
  - **The grip** is the page line through the whole page-box row (owner, 2026-10-08: the
    lower-half grip was hard to find, and "just the line at the top in the page boxes"; below the
    row the line isn't a grip), 12px wide (narrower on a narrow box), with a bar on hover and a
    horizontal-drag (`ew-resize`) cursor. The playhead's head and the start pennant are dragged from
    the headroom strip above the row (UI-20; the measure row before), and clicking a page box puts
    the playhead on its flag. A press that doesn't move selects the box on that side; a plain drag elsewhere on a
    box still scrubs (UI-12). Home's flag has no grip. While playing or isolated, there are no
    grips.
  - **Limits.** Every page keeps one count, so flags never pass or push each other, and the last
    flag stops at the show's end. A move with an edge on the flag can't be left behind: the flag
    stops before its far end. A beat the timeline rows can't take (two moves would share a range,
    C-12, or the ripple would refuse) is a hole the flag passes over but can't land on. A readout
    by the flag shows both pages' counts ("Page 3: 8 → 11 counts") and what stopped it.
  - **Snapping.** UI-15's edge rule without page lines: the playhead within 12px, downbeats within
    6px, else whole beats. Alt turns it off.
  - **Afterwards.** A paused playhead or start flag on the moved flag goes with it, so the selected
    page stays selected and the field shows the same set. Appearance by beat follows by itself.
  - **Keys and cancel.** ← and → move a focused grip one count (one edit each). Esc, a lost
    pointer, or a drag brought back writes nothing.
  - Not built: clips on the flag only move on release, not during the drag; edge scrolling while
    dragging a flag; a ripple variant (Shift-drag, shifting every later flag).

- **UI-17: one Play, and a pinned start flag loops (project owner, 2026-10-09).** Supersedes UI-11's
  **From start** mode, **Pause** and **Stop**, and UI-12's Stop button. The owner disliked the
  stop-versus-pause distinction and asked for keys for the flag and the loop that are easy to
  communicate. A survey of DAWs and video editors (Logic, Ableton, Pro Tools, Reaper, Cubase, Studio
  One, FL Studio, GarageBand, Premiere, Resolve, Final Cut) found that what confuses people is a
  global mode that silently changes what Space does.
  - **First build, changed after the owner tried it (2026-10-08 to 09).** It had two play buttons
    (Space played from here and stopped in place; Shift+Space played the flag window and returned),
    a Loop toggle (Shift+L) and a "stop here" key (K). Trying it, the owner found two play buttons
    with stops that land in different places disorienting, the switch between them not useful, and
    K pointless next to Stop. They noted the two kinds of user: one edits a transition and wants to
    see the end and then watch it play back; the other expects Play to play from where it is. They
    proposed: with a pin down, Play plays from the pin and loops. UI-11 had rejected "the mode
    follows whether S is pinned" because the pin was invisible; UI-12 has since drawn it (the pin,
    the window's bar, the field line), which removes that objection. It is also Logic's model:
    Cycle on (C) makes Play loop the yellow region.
  - **Play (Space), looping off**, plays on from the playhead to the end of the show. Stopping stays
    there: the playhead moves to the last whole beat played, and an unpinned start flag follows.
    (UI-24: that is now Pause, Shift+Space; Stop goes back to where Play was pressed.)
  - **Play (Space), looping on**, loops exactly the loop's region (no roll, V-24) until stopped,
    wherever the playhead is. Stopping puts the canvas back on the playhead, which looping never
    moved (project owner). An isolated move loops its range the same way.
  - **One Play button**, which reads Stop while playing. Its icon is a plain Play; while Shift is
    held it becomes a short bar in the text color, then Play, and its name says Shift+click plays
    from the playhead (or the loop once), as Previous and Next swap theirs (owner, 2026-10-14). Its
    tooltip is a guide like theirs: Play with Space, then the barred Play with Shift + Space, the
    held one lit. While looping its name is "Play the loop". There is no Pause and no separate Stop
    or second play button; Loop is its own button. (UI-24: while playing it is Stop with a guide to
    Stop and Pause, and holding Shift makes it Pause.)
  - **A click, scrub or page jump while looping**: inside the loop it jumps and keeps looping;
    outside it, playback plays on from there and the stop stays (UI-11, UI-12).
  - **The loop is its own region** (superseded in Expert by UI-26: the loop is the edit window) (project owner, 2026-10-09, after trying the follow model by
    hand: moving the playhead to look at another count shouldn't change what loops), drawn as a
    yellow bar along the ruler's top edge (in the headroom strip since UI-20), as Logic draws its cycle region. It is apart from the
    start flag and the edit window, which go back to UI-12's editing roles (owner, 2026-10-09, after trying
    both by hand: with the flag tied to the loop's start, a scrub to another page stretched the edit
    window from the loop's start, V-180). While looping is on,
    Space loops the region wherever the playhead is, and stopping returns to the playhead (Logic's
    cycle; owner). A scrub, a click on a count or the arrow keys never change it. Going to a page (E,
    Q, a page box) moves it to that page, as the round 2 test chose ("the loop follows your page").
    Shift+click on page boxes, with looping on, sets it to those pages. The field line names the loop
    only while it is elsewhere than the window being edited ("Space loops Page 3's move"); on its
    own page the lit Loop button and the bar say it (owner, 2026-10-09).
  - **Turning looping on and off**: C, or the **Loop** button on the transport (lit while on), loops
    the window being edited (the page, or the pages Shift+click selected); again turns it off.
    **Ctrl+drag** (Cmd on macOS) on the timeline draws the loop and turns looping on, as dragging
    Logic's cycle bar does; it also sets the edit window, as UI-12 had it. An isolated move always
    loops its own range, and shows it: the bar over its range (read-only) and the Loop button lit,
    saying "Loop is always on for an isolated move" (owner, 2026-10-09).
  - **The loop's ends drag**: each end of the bar is a handle in the headroom strip above the
    page boxes (UI-20), so it never moves a page. Dragging snaps to page lines and downbeats (Alt turns snapping off); a
    focused end steps with the arrow keys. At rest the bar's rounded ends are the handles; a knob
    shows on hover. (It replaced a tab on the window's end that the owner found awkward.)
  - **C used to pin the start flag**, first at the playhead (a blind A/B test with four simulated
    users found all four expected the page's start) and then at the page's start; round 2 of the
    tests then chose a pin that follows your page over a stay-put locator (4/4, because the
    locator's loop end was the playhead, so navigating stretched it). The separate loop region keeps
    both lessons: it covers whole pages and follows page navigation, and the playhead never resizes
    it.
  - **Space plays on from the start flag; Shift+Space plays on from the playhead** (in Expert UI-26
    plays the window once on Space and on with Alt+Space) (project owner,
    2026-10-13, after the lab test playback-start at lab.openmarch.com: version B, with one Play
    button: Shift+click on it is Shift+Space; the lab's second button was dropped). With looping
    on, Space loops and Shift+Space plays the loop once and goes back. A stop within the first beat from the start flag changes nothing: the flag is the page
    before's end flag, and stopping on it would move the window back a page (V-192).
  - **Before that, Space played on from the playhead and Shift+Space played the page's move once**
    (project owner, 2026-10-09, after trying round 3's choice by hand, V-176). Round 3 of the
    simulated-user tests had picked a hybrid (Space on a selected page plays its move once, Space
    straight after plays on); the owner found it asked two presses to play on from the playhead.
  - **Playing on stops where it is** (UI-24: pausing does; Stop goes back, so it reads "Paused on
    page 4" now), and when that is another page the field line says so with a
    ring ("Stopped on page 4 · Editing Page 4…") for a few seconds (owner; the quiet line was missed
    by every tester who then edited the wrong set). Pages are compared, not the line's words, so
    stopping inside the page it started on stays quiet, and leaving that page drops the note. Past
    the last flag it reads "Stopped after the last page · Editing After page 5…". Basic can't edit
    there, so its line says "Add a page with + to edit here" instead of "Editing …" whenever the
    playhead is past the last flag, stopped there or not. It first said "Stopped on a new page", which
    all four users of the Basic past-the-last-flag study read as "the app made a page" and went to
    check.
  - **⏮ is the previous page and ⏭ the next page** (owner, 2026-10-09: briefly swapped after
    testers read ⏮ as "start"; the owner wants the common step on the plain click; confirmed for
    Basic 2026-10-12, V-210). Since #178 Shift+click steps a beat and Alt+click goes to the start
    or end of the show, as Shift and Alt with Q/E, and the tooltip lists all three.
  - **A click on a beat seeks to that count** (UI-12); the page box row selects the page (owner,
    2026-10-09, after briefly making any click select the page).
  - **Home while playing jumps playback to the start**; transport buttons don't take keyboard focus
    on a click, so Space after clicking one is still Play; the transport's tooltips open above it.
  - **While playing, the readout counts the count being marched**: the beat the playhead is in
    lands on the next count, so a loop's first count reads "Pg 2 · ct 1/8", not the previous page's
    "ct 8/8". The paused playhead still reads the count it rests on.
  - **Plainer words on the field line**: whole pages read "Pages 2–3", and a window crossing a flag
    says "through set 2" (was "passes through page 2's set").
  - **Communicating the shortcuts**: every transport button has a tooltip with its name, the
    shortcut as keycaps (500 ms, 300 ms between neighbors, at once on keyboard focus, as Figma and
    Linear do), and a hint line that says what Play will do and how to change it ("Unpin it (C) to
    play on from here"). Keycaps are not drawn inside buttons (the survey found that noisy). The
    transport's keys are checked against the action registry by a test.
  - **`?` lists every shortcut**, as GitHub's and Figma's `?` do: a dialog grouped Playback, Pages,
    Timeline and the rest, read from the action registry so it can't go stale, plus the timeline's
    own keys and gestures (G, Shift+Z, Esc, Ctrl+drag, Ctrl+scroll, Alt+drag) and the arrow-key nudge. It
    is also Help → Keyboard Shortcuts (_lead default_).
  - **App menu items**: a **Playback** menu (Play / Stop, Play from Playhead, Loop On / Off) and Help →
    Keyboard Shortcuts. They show their keys without registering them, so text fields keep Space
    and letters; macOS puts the key in the label (docs/adr/0003-menu-actions-ipc.md).
  - Deferred: a one-time hint the first time someone pins (dropped with the second play button,
    whose first click carried it).
- **UI-18: a page has a position only where a marcher was moved (project owner, 2026-10-08).**
  The owner made pages 2–4 after page 1, edited page 2, and found page 3 still showing page 1's
  set. Research and validation are in `research/defined-coordinates/`. Numbered after UI-17 (transport keys, #115).
  - **The rule.** A marcher has a coordinate on a page only where the designer moved them there.
    Everywhere else they hold where they last were (spec R-6). An edit carries forward, per marcher,
    to that marcher's next page with its own move, and stops there.
  - **Nothing is written on a page's behalf.** Adding, splitting or appending a page writes only
    page rows (ADR 0012 C-12, now true on every path). New marchers get a home and no moves. The
    converter writes a slot only where a marcher's position changes. A range write (a page box or a
    window) that leaves a marcher where it already is writes nothing for that marcher, so aligning or distributing on a held page
    doesn't freeze the others. Dragging a marcher back onto the start of its own page move clears
    that move.
  - **Set to previous page** clears the marcher's own move on that page, so the page follows
    earlier pages again. **Set to next page** writes a move, and works on a held page.
  - **Delete page** (timeline mode) deletes the flag only. Motion is unchanged, the deleted page's
    move ends between flags, and later pages keep their look. **Delete page and its moves** is the
    old ripple delete, an explicit command. Its toast says where the counts went and which old pages
    changed ("Deleted Page 2 · Page 1 is now 32 counts · old Pages 3–4 changed") and has **Undo**.
    The view stays on the merged page. Tag appearances on a deleted page move to the next page.
  - **Where the selection holds is shown on the page boxes, not in toasts** (owner, 2026-10-08,
    after a persona study, `research/defined-coordinates/08-ux-study-feedback-text.md`). With
    marchers selected, in both modes, the timeline shows a **keyframe diamond** at every count where
    a selected marcher is Set (#300, #303): filled where all of them are Set, hollow where only some
    are, at the exact count, on the page row's bottom edge. A click moves the playhead there. A
    right-click (or the context-menu key, or Shift+F10 on a focused diamond) offers **Remove
    keyframe** and, where pages follow, **Remove keyframe, Pages N–M follow back** for the selected
    marchers Set at that count, leaving the playhead where it is (#306, V-297 to V-299). Each
    one's tooltip names it and its count ("Keyframe · Page 2, count 8"), and with more than one
    marcher selected adds who has it ("2 of 3 selected: B1 and B4", counted only when a name isn't
    known); the accessible name says both (V-514). The UI says "keyframe", not "Set": in drill a
    set is a page. The first page
    gets none: everyone is Set there. Nothing shows without a selection. They replaced the page
    boxes' hold marks (a hold bar where all hold, a dashed bar for some, a diamond by the flag where
    they move) and their tooltip. Ordinary edits and nudges show no toast (but see **Only Page 2**
    under keep later pages).
  - **Toasts are kept for surprises only, and short.** A window passing a flag: "Page 3 is no
    longer a keyframe", with **Keep Page 3 as a keyframe** (it was "Only change Page N", then "…as a
    stop" until 2026-10-20; the action starts the move from the last flag inside, so every passed
    flag is a keyframe again). Page mode's
    carry-forward: "Pages 3–4 followed (they were copies)" with **Only Page 2**. Delete with its
    moves, above. Toast buttons never wrap.
  - **Move them too** (owner asked to see it, 2026-10-09; `research/defined-coordinates/09`). When an
    edit splits a group at a later page (some of the marchers it moved follow into that page because
    they hold, others keep their spot because they have their own move there), a toast names the
    ones who kept their spot: "OT1 and OT8 have their own move on Page 3, so they kept their spot",
    with **Move them too**, which shifts their move on that page by the same amount, as its own undo
    step. Edits that split nobody stay silent. A window passing a flag shows its own toast instead;
    in page mode it shares one toast with the "followed" message and **Only Page 2**.
    Consecutive edits of the same page or window that move the same marchers add up behind one
    toast, so **Move them too** and **Only Page 2** act on the whole run (V-184). A toast with two
    buttons puts them on their own row under the text.
  - **Delete move** (UI-14) names the pages that change, because later held pages fall back:
    "Deleted Move 2 · Pages 2–3 changed".
  - **The inspector line** sits under Step Size in normal text: "Hold from Page 2 →" (or "Hold from
    the start"), a link to that page, or "Moves on this page".
  - **Keep later pages** (owner, 2026-10-09, after a study of three prototypes,
    `research/defined-coordinates/10-keep-later-pages-study.md`; timeline mode only). After page 2
    is written and pages 3–4 follow it, the designer can set some marchers where they are on page 3,
    so that editing page 2 no longer moves them there. **Since holds ticket #467 (ADR 0012
    amendment 2026-10-29) this is Set as shown, not a stored kept spot:** it writes an ordinary move
    of the marcher's own over the page, ending where it shows there, so the page is Set. Keep,
    Follow again, **K**, the kept chip, the mixed badge, the dot for a narrow box and the kept mark
    on the field are gone, and a file's kept table is dropped (its undo and redo history too, where
    that history named the table). Pages after a set page follow it. Marchers that have never moved
    follow the start, so they can be set too, ahead of any move (wp19): a later first move then
    doesn't reach that page. The inspector and the page box menu offer Set as shown.
    - **The inspector line** on a page they follow into: "Hold from Page 2 → · **Set as shown**" (or
      "Hold from the start → · **Set as shown**"). The link's tooltip says "Go to Page 2, where these
      marchers last moved". Mixed selections say "Some of these marchers hold here", with the button
      on its own row. The button's tooltip names the marchers: "Set OT1 and OT8 on Page 3 where they
      are shown, so editing Page 2 won't move them here", with the count of the selection when not
      all apply ("Set OT1 (1 of the 2 selected)…"). A quiet line under it names the later pages that
      follow from this page: "Pages 3–4 follow these marchers" ("…some of these marchers" when not
      all follow into all of them). Marchers that haven't moved yet don't count there: every later
      page follows them.
    - **No chains on the page boxes** (owner, holds decision 12; removed 2026-11-09, ADR 0012
      amendment). The dashed Not-set bars of #477 show where the selected marchers have no position
      of their own, and right-clicking a bar or a page box offers **Define as shown**.
    - **The page box menu** has **Set as shown** (holds, #466) above the deletes. It doesn't show
      without a selection.
    - **After an edit: "Pages 3–4 followed" · Only Page 2.** When an edit changes an existing move on
      page 2 and carries into later pages for some of the marchers it moved, one surprise toast says
      so. **Only Page 2**, as its own undo step, keeps those marchers on page 3 at their spots from
      before the edit, so pages 3–4 look as they did. It writes the same ordinary move as Set as
      shown, which walks back from the edited spot (holds decision 1). A page's first move stays
      silent, because its later pages following is what the designer meant. Consecutive nudges share
      one toast, and Only Page 2 goes back to before the first (V-184). The pass-through and **Move
      them too** toasts win.
  - **Page mode** (until the flip) gets the same rule on its dense rows. An edit on page N also
    moves the run of later pages that still equal the old position, per marcher, compared within
    1e-6. The run stops at a different value, a page shape or the marcher's own pathway. Shape edits
    carry forward too (owner). A new page no longer shares the previous page's curved pathway.
  - Deferred: a stored "lock here" for every later page (an Eos-style block), look-preserving
    ripple delete, live return links, hold marks without a selection, and
    "Hold" on coordinate sheets. Marchers are never "pinned": the start flag owns that word.
- **UI-19: Basic and Expert modes (project owner, 2026-10-11).** The page-box timeline becomes a
  first-class **Basic** mode beside the full timeline (**Expert**). Basic is a UI over timeline data,
  not page mode: same file, same resolver, a different bottom panel and a narrower set of edits. Basic
  holds across pages (UI-18), never writes a move across a page flag or overlapping another move, and
  splits a marcher's move at a mid-page count so the page's end position is kept. Expert data that
  Basic can't express stays, plays, and is locked per marcher in Basic. The mode is an app setting
  asked in a first-launch welcome flow. Design and work packages: `research/basic-mode/README.md`;
  feel defaults are V-200 to V-206.

- **UI-19: a resizable split between the canvas and the timeline (hands-on feedback, 2026-10-13).**
  A divider sits between the canvas and the timeline. Drag it, or focus it and press Arrow Up
  or Down (Shift for bigger steps), to resize both panes. The field keeps its zoom and its place
  on screen, during the drag and after it: the pane shows more or less of it, and the zoom
  readout doesn't change (100% is the zoom the field was last centered at).
  - **Default: fitted.** With no chosen height the timeline is as small as it can be and still
    show every track, so it grows and shrinks as tracks come and go. Double-click the divider,
    or press Home, to go back to fitted.
  - **Taller than the tracks:** the track area expands (grid, page lines, playhead and
    selection fill the extra room). Track heights stay the same.
  - **Shorter than the tracks:** the track area scrolls vertically; the transport, the page ruler
    and the measure row stay put (only the waveform and the clip rows scroll, under the ruler), and
    the horizontal scrollbar stays at the bottom of the pane. A resize tag with no room between its
    clip and the ruler shows beside the dragged edge. The mouse wheel scrolls the tracks
    here; when the tracks fit, a vertical wheel still scrolls the timeline sideways (Shift+wheel
    or a horizontal swipe does that when they overflow).
  - **Remembered** per user in the UI settings (`timelineHeight`, `null` is fitted). Minimums:
    timeline 120 px, canvas 200 px; in a window too short for both, the timeline's minimum
    wins. The saved height is clamped to the window when drawn, not rewritten.
  - The focused beat editor (the audio timeline) keeps its own sizing.
- **UI-20: a headroom strip for the flags' tops (hands-on feedback, 2026-10-13).** The owner found
  the yellow start flag hard to click: it was only grabbed above the audio row, and on a page flag
  the flag's grip took the whole page row, so a thin band was left. As Logic gives its playhead and
  cycle region a strip of their own, a 14px strip now sits above the page boxes.
  - **What sits in it.** The start flag's pennant, the playhead's head and the loop's bar and ends.
    The page boxes and their flags' grips keep the page row under it, so a grip and a flag's top
    never share pixels.
  - **The pennant wins the strip.** It is grabbed above the loop's ends and the playhead's head, so
    the start flag can always be dragged by its top, on a page flag, on the loop's start or on the
    playhead (after **Stop**). It is 12px, a 14px target as before. Each loop end's 12px handle
    reaches outward, away from the loop, so a pennant on the loop's start leaves it room on the left
    (_lead default_). The playhead is still grabbed anywhere down to the waveform, outside the grips.
  - **Thicker lines.** The start flag's stem and the playhead's line are 2px (1px before), and run
    from the strip's top; the playhead's head is larger. Their 12px hit areas are unchanged.
  - **One top edge** (owner, 2026-10-13, after the first pass). The pennant (now filled), the loop
    bar and the playhead's head all start on the strip's top edge, flush with the lines' tops. The
    bar has square ends as wide as the 2px lines at each end, so bar, stem and playhead meet. Page lines stay 1px (_lead default_): they are the grid,
    not something to grab.
  - **The window's tint** starts at the page boxes' top, so the strip stays clear.
  - **Layout.** The page row's top and height are named in `TimelineGeometry.ts`
    (`TIMELINE_HEADROOM_HEIGHT`, `TIMELINE_PAGE_ROW_*`), and `getTimelineRows` lays out the rows
    under it, so the strip's height is one number.
- **UI-21: the start flag and the playhead swap when one is dragged past the other (project owner,
  2026-10-14; issue #162).** Supersedes UI-10's rule that the start flag stops a beat before the
  playhead. As Logic's locators, the left line is the start flag and the right one the playhead.
  - **Which drags.** Paused and not isolated, a drag that starts on the start flag (its stem or
    pennant), or on the playhead's line or head.
  - **Grabbed anywhere down the line** (owner, 2026-10-14). Each line takes the pointer its whole
    height, over the waveform and the clip rows too, as at its top; this replaces UI-14's rule that
    they were only drawn there. The lines are drawn on top, so they act on top (owner, 2026-10-14,
    reversing a first "handles win" build): where a line crosses a move's end handle or a page
    flag's grip, a press takes the line. A page whose edge a line sits on (a page whose box was
    clicked) is resized after moving the line off it. The selected move's start and end handles win
    over the lines instead (#593), since selecting a move puts the start flag on its start and the
    playhead on its end. A press on a clip under a line takes the line too. A click on the timeline,
    a click on the playhead, and a scrub started anywhere else move only the playhead, and pass the
    start flag as before (owner). In Expert UI-26 changes this: behind the start flag they swap.
  - **The swap.** Drag the start flag past the playhead and the line being dragged becomes the
    playhead, while the old playhead becomes the start flag. Drag the playhead behind the start
    flag and the line being dragged becomes the start flag, while the old start flag becomes the
    playhead. Afterwards the window `[S, P)` is valid again.
  - **On the same beat** (owner, 2026-10-14). Either line can be dragged onto the other. While they
    are held on one beat, nothing shows selected, whether that beat is a page flag (not the page
    before it) or the middle of a page (not the part back to the page's start). On release, the
    dragged line stays and pushes the other a beat on: a start flag pushes the playhead a beat
    later, and a playhead pushes the start flag a beat earlier. At the show's end the start flag
    goes back a beat instead. An arrow key that steps the start flag onto the playhead pushes it
    the same way. Both at home stay home.
  - **Live** (owner). The two trade the moment the dragged line crosses the other, and trade back
    if it crosses back. The canvas follows the playhead. Escape on a start flag drag puts both back
    where they were.
  - **Pinning.** A start flag that a drag sets (the dragged flag, or the old playhead after a swap)
    is pinned, unless it lands where it would follow to, as with UI-10's start handle. A playhead
    drag that never crosses ends as a scrub does: an unpinned start flag follows it once (UI-12
    review).
  - **Arrow keys on the start flag** follow the same rule (owner). A step onto or past the playhead
    swaps them, so stepping right walks a one-beat window right.
  - **Undo.** Moving the start flag and the playhead isn't an undoable edit today, and a swap
    isn't either.
  - **How.** The store's line drag (`beginLineDrag`, `dragLine`, `endLineDrag`, `cancelLineDrag`,
    `lineDragPositions` in `TimelineSelectionStore.ts`) owns the rule. The timeline sends each beat
    a dragged line reaches as a seek with `line: "start"` or `line: "playhead"`
    (`TimelineSeekOptions`), and `seekTimeline` passes a paused one to the store.

- **UI-23: the view follows the playhead (project owner, 2026-10-14, after a design review of how
  DAWs and video editors follow playback).** Before, the timeline never scrolled to the playhead.
  It now follows always, with no setting (owner). DAWs offer Page (jump a view), a fixed playhead
  (Premiere's Smooth Scroll, Resolve's Fixed, Logic's Catch) or nothing; the owner wanted context
  on both sides without pinning the playhead, so the view moves by pages instead.
  - **Page-aware glides.** While playing, the view moves only when the playhead crosses into a page
    that isn't fully in view; it glides so that page's flag lands 8% in from the left, keeping the
    end of the page before. A page already in view never moves the view.
  - **A page wider than the view** has a backstop: when the playhead reaches 85% of the view, it
    glides back to 25%.
  - **The glide** is a critically damped spring of about a quarter second, so a new target mid-glide
    keeps its speed and it never overshoots. A move further than the view's width cuts, and so does
    every move with reduced motion.
  - **Pausing.** Scrolling by hand (a wheel, a swipe, the scrollbar) or dragging (a scrub, a clip, a
    flag) pauses following when it leaves the playhead out of view; a scroll that leaves the
    playhead in view keeps following. It resumes when the playhead comes back into view, on Play,
    on navigation while playing (Q, E, Home, End, a page selected: the jump lands the playhead), or
    from the chip. A click doesn't pause it. Zooming while following keeps the playhead in place on
    screen and doesn't pause it (Cubase's suspend-on-edit, Logic's Catch and REAPER's "don't
    autoscroll while viewing other parts" are the models).
  - **Under the pointer.** While the pointer is down nothing moves: a glide that is due waits for
    the release, so a click lands on what was under it. Hovering never holds the view.
  - **The playhead chip.** Whenever the playhead is out of view, playing or stopped, a "Playhead"
    chip with a caret sits at that edge of the timeline; clicking it brings the view back and
    resumes following.
  - **Stopped.** Navigating (Q, E, the go-to box, ⏮ ⏭) to a playhead out of view moves the view the
    least to show its page with an 8% margin, or puts the playhead at 25% when its page is wider
    than the view; so does Play Page Once going back to its set. A page selected from outside the
    timeline (the page list, the field) moves the view the least to show it, its start when it is
    wider. A selection made with the pointer on the timeline never moves the view. Stopping leaves
    the view where it is; a glide already under way finishes.
  - **Loops.** A loop that fits the view is framed once when Play starts, and while it is in view
    the view holds still, through its wraps too; a wider loop cuts back to its start on each wrap.
  - **How.** The rules are pure functions in `timelineFollow.ts`; `useTimelineFollow` reads the
    scroll from scroll events and the sizes from props, so a frame reads no layout, and writes the
    scroll only while a glide runs. All the numbers are lead defaults to tune by feel (V-230 to
    V-238).
- **UI-24: Stop goes back, Pause stays (project owner, 2026-10-14).** It replaces the intent of
  UI-22 (fork PR #185) without its start and end flags: the start flag and the playhead stay as they
  are, and Play still plays from the start flag (Shift+Space from the playhead). What changes is how
  playback ends.
  - **Stop (Space, or the Stop button)** goes back to where Play was pressed: the start flag, the
    playhead and so the edit window are as they were, so watching a move costs nothing. Playing
    never moves either (it moves the cursor), so going back is clearing the cursor.
  - **Pause (Shift+Space, or Shift+click on the Stop button)** stays where it is, as stopping did
    before: the playhead moves to the last whole beat played and an unpinned start flag follows, so
    the edit window moves there. The next Play and Stop start from here. A loop pauses the same way
    (the loop stays); a pause within Play's first beat from the start flag still changes nothing
    (V-192).
  - **A click, scrub or page jump while playing** moves playback, not where Stop goes back to
    (owner).
  - **Reaching the end of the show** stops, back where Play was pressed, as the loop played once
    always did (lead default, V-273).
  - **Stop when nothing plays** does nothing (owner).
  - **Where Stop goes back to is marked while playing** (owner, 2026-10-16: "hard to see in Expert,
    not at all in Basic"). The resting playhead stays drawn as a flag, a pennant like the start flag's in the playhead's color, mirrored to hang back from a
    dashed stem, while the live playhead moves (owner, 2026-10-16: a hollow playhead head on a dashed
    line looked like something to grab); it goes when playback ends. It is the same in Basic
    and Expert, and never takes the pointer. REAPER's edit cursor, which stays while the play
    cursor moves, is the model (V-275). In Basic it shows only when the return is mid-page: on a page's
    start or end, that page's box already marks it (owner, 2026-10-16).
  - **The button.** While playing, Play is Stop ("Stop and go back"), and its tooltip is a guide to
    Stop (Space) and Pause (Shift + Space); holding Shift swaps it to Pause ("Pause here"), as Shift
    swaps Play to Play from the playhead. The field line's note for a stop on another page now reads
    "Paused on page 4". The 3D window's Space stops.

- **UI-25: splitting a move and merging moves (project owner, 2026-10-16).** A move holds one
  one-slot transition per marcher (UI-9), so when many marchers share one (a page's timeline, say)
  there was no way to pull some of them out and edit them apart. Supersedes UI-9's **One timeline
  per range** (owner): a range may hold several moves. Items marked _lead default_ were filled in by
  the lead; the feel-based ones are V-330 to V-340 in research/ownership/VALIDATION.md. Built on
  branch `timeline/split-move`. Expert only: Basic (UI-19) offers none of it, not even in the
  command palette.
  - **Several moves over one range** (owner). The page box still stands for the page's original
    timeline: the oldest stored timeline (lowest id) with exactly its range, the one
    `findTimelineByRange` returned before (`pageTimelineIds`, `isPageTimeline`). A stored page-move
    mark replaces this inference in the layer-priority change (ADR 0012, 2026-10-16). A move split off
    it always draws as its own clip, even on the page's flags, with its own label ("Move 6"). A
    clicked clip's move is the window's (`windowTimelineId` in the selection store) until the window
    leaves its range, so the clip, not the page box, shows selected, the Move card and the inspector
    are about it, the field line names it ("Editing Move 6 (Page 3, counts 1–8)"), and a canvas drag
    there adds marchers to it. Flag drags move timelines that share a range together. Undo and redo
    keep the window, as UI-9 says, and an isolated move that undo takes away ends isolation
    (09-isolation.md).
  - **Split N selected into new move** (owner, option A). With marchers selected that are in a
    move, right-clicking the move's clip, or the page box of a page's timeline, offers it; so do
    the clip's ⋯ menu, the Move card (under "N marchers · Select them") and ⌘K ("Split selected
    marchers into a new move", for the window's move). The new move has the same counts, is named
    by the "Move N" rule (UI-14), and gets its own clip row; it is selected and isolated
    (_lead default_, V-334), so Esc goes back to where you were. Disabled, with the reason behind
    a **?** (UI-14): while playing ("Pause to split or merge moves."), when none of the selected marchers is in
    the move, and when all of a move's marchers are (that would only rename it). A page's own
    move is the exception (owner, 2026-11-01, #581): with all of its marchers selected the split
    gives them a move of their own that can be resized or dragged across page flags, and the
    page's timeline stays, empty, so the page box still stands for it (ADR 0012, UI-25 amendment).
    That page box's entry then says the page has no move of its own, and to use the move's clip
    while one is over the box's counts. A page edit that leaves the empty timeline off its page's
    box (deleting the page or a flag next to it, adding a flag inside it) deletes it, so it never
    shows as an empty clip; one that keeps it on its box keeps it while a move shares its counts.
    Basic's **Split page** across such a move splits the move into two moves, and each new page box
    keeps an empty timeline of its own under its half. The entry shows, disabled,
    with no marchers selected too, so it can be found (_lead default_, V-337).
  - **No motion changes** (owner). Each chosen marcher's transition moves to the new timeline as it
    is: destination and path, as one undoable edit
    (`splitMarchersIntoNewMove`). Who plays follows spec §6.2: a split move is not a page's own move,
    so it ranks above page moves, and against other moves by its start and end like any move. So a
    split can change who plays where a split-off marcher also has an earlier-starting move running
    into this range; the owner accepted that (2026-10-18), and the split toast will name those
    marchers and the count their motion changes from. Until the layer-priority change lands, the split
    keeps each row's stored layer. A converted page's shared transition (one slot per marcher, P9.10)
    is split slot by slot: each leaving marcher gets its own one-slot transition with its slot's
    destination and the same path, and the old one is compacted, so no slot is left vacant. A
    transition into a shape, a follow-the-leader one, or one whose marchers are in an inheriting
    follow-the-leader order can't be split apart; the split is refused naming the marchers who move
    together ("…move into one shape together with … Select them all, or none of them"), and selecting
    them all moves that whole transition.
  - **Drag out** (owner, option C, _experimental_: the owner wants to feel it). With marchers
    selected that are in a move, drag its clip down: a ghost clip under the pointer says "Split 8
    marchers", and releasing does the same split. The drag locks to an axis when it starts
    (_lead default_, V-330): 10px up or down, at least twice as far as sideways, is this gesture;
    4px sideways with more sideways than half the vertical travel is the clip move (re-time) as
    before; in between it waits. A drop splits once the pointer is 24px below where it was pressed, below
    the clip's bottom edge and over no other clip or page box (_lead default_, V-331); the timeline
    is often fitted to its rows at the bottom of the window (UI-19), so there is no empty row to
    aim at and the drop doesn't need one. The ghost stays on screen if the pointer leaves the
    window. Without
    selected members a vertical drag shows nothing and does nothing. Esc or a lost pointer
    cancels. Edge drags (UI-15) and page-flag grips are untouched: they take the press first.
    Page boxes don't drag out (_lead default_, V-332): a drag along them scrubs (UI-12), so they
    keep the menu entry only.
  - **Merge** (owner). Dragging a move's clip onto another move's clip, or onto the page box of a
    page's timeline, outlines the target with "Merge into Page 3" while the pointer is over it, and
    releasing merges; a refused drop is outlined red with the reason, and releasing there only says it
    again. Shift+click on a second clip selects it beside the window's move (Cmd/Ctrl+click already
    draws a range), and right-clicking either offers **Merge Move 7 into Move 6** (_lead default_,
    V-336). A move's own menu also offers **Merge into Page N** for each page it overlaps that has its
    own timeline. The merge moves every transition into the target and deletes the emptied move, as
    one undoable edit (`mergeMoves`). The target is the page's timeline whenever one of the two is it,
    so the page box keeps standing for it; otherwise the clip dropped on, or the one right-clicked
    (_lead default_, V-333). Afterwards the target is selected: its page box, or its clip (_lead
    default_, V-335). It refuses a merge that would give a marcher two transitions in one move.
  - **Merging moves with different counts** (owner, 2026-10-18). The target's counts win: the merged
    move is fitted to them first, as a resize would (R-E1), so its marchers keep their destinations
    and paths and get there by the target's end. Never the other way round: stretching a page's move
    would re-time everyone in it. The drop label and the menu entries say so ("Merge into Page 3 · fit
    to its counts"), and ⌘K's **Merge this move into its page** fits a move to the page it starts on.
    It is refused, naming the marchers, when one joins or leaves the move partway at a count outside
    the target's, when a fitted row would run into another of the marcher's moves on its layer, or
    when a marcher already has another move over exactly the target's counts (a move split off it,
    spec §6.2 L-4); resizing the move to the target's counts first gets there in the first two. With the same counts nothing moves on
    the field.
  - **Toasts.** "Split 8 marchers into Move 6" and "Merged Move 6 into Page 3", each with **Undo**,
    which runs the app's undo and closes on the next edit, undo or redo (UI-14's delete toast).
  - **Growing past the page** (owner, 2026-10-16, V-340). A split move is not a page's own move,
    so it ranks above page moves (spec §6.2, L-1). Growing it (or any move) over a page's move
    makes it win there, and the page's move catches up from its set by the page's end (R-5, as a
    move made over the pages already did, E4). Until the layer-priority change derives layers
    (L-6), the code gets there with an interim raise: the resize puts the grown rows one layer
    above the page's moves they now overlap (`growOverLayers` in `timelineResize.ts`). For now
    it still stops at other moves (V-121), and at a page's moves when the marcher has another
    move above it inside this one, which the raise would override; §6.2 drops the stop at other
    moves when it lands (ADR 0012, 2026-10-16 amendment). A row with a move above it there (often
    the page's own move, edited after this move crossed its flag) is never raised: it grows
    underneath, as over any higher move, so a resize never changes who plays on counts it didn't
    touch (`canRiseOverPageMoves`).
  - **What still goes by range** (V-338, V-339). Resizing a move onto exactly another move's counts is
    refused only when the two share a marcher (spec §6.2 L-4, owner 2026-10-18; it was refused for
    every move, so a split move stretched away from its page could never get back to merge). One
    exception: a move older than a page's own move can't land on exactly that page's counts, by
    resize or clip move, since the box would then stand for it and the page's real move would turn
    into a clip ("…merge into it instead", `pageMoveTakenOver`, until the page-move mark). Deleting
    a page's own timeline (Delete page and its moves) leaves a split move as the oldest over the box,
    so the box stands for it from then on and its clip goes. Once the stored page-move mark lands this
    changes (owner, 2026-10-18): the split move stays a clip, and the page box has no move until
    marchers are added to it. An edit that only empties the page's timeline keeps it, empty, while a
    move split off it shares its range (`oldestOnSharedRange`), so the split move stays a clip. A drag
    back or Clear this page takes the marchers it moves out of a split-off move too, and the split
    move is deleted when that leaves it empty (holds decision 16, owner 2026-10-30). Some refusal
    messages still name a split move by its range ("Page 2's move", `moveName`).
  - Open, for the owner: a drag-out from a page box; whether a split should leave the new move
    isolated or only selected; and Basic's writes over a page whose marchers were split (Basic writes
    the page's own timeline, so a Basic edit of a split-off marcher moves its row back into the page's
    timeline, with the same motion).

- **UI-26: in Expert the start flag stays put, and Play plays to the playhead (project owner,
  2026-10-18, after a grilling session).** It changes UI-10's following start flag and pin, UI-17's
  loop region and Play, and UI-21's rule that only a drag on a line swaps. Basic is unchanged
  (UI-19). Items marked _lead default_ were filled in by the lead.
  - **The start flag stays.** A click, a scrub, a beat step (Shift+Q/E), the go-to box with a count
    and Pause (Shift+Space) move only the playhead, past page flags too. Only going to a page (a page
    box, Q/E, ⏮ ⏭, **+**, a clip, the go-to box with a page), home and the flag's own drag move it.
  - **Behind the start flag, they swap.** A click or a scrub behind the start flag makes that beat
    the start flag and the old start flag the playhead, even pages back (the field line says
    "through set N"). A scrub swaps live and swaps back if it comes forward again, as a drag on the
    playhead's line does (UI-21). A pause that lands behind it swaps the same way; a pause within
    Play's first beat still changes nothing (V-192). A click on the start flag's own beat makes the
    beat after it the window (V-285). _Lead default:_ a beat step back onto the start flag pushes it
    a beat back, so stepping back walks a one-beat window back; beat 0 is home (V-288).
  - **No pin.** The pin mark and the field line's **Unpin** are gone: there is nothing to pin when
    the flag never follows. The field line still turns prominent for a partial or multi-page window.
  - **The loop is the window.** While Loop is on, it loops the edit window, start flag to playhead,
    and follows every change to it; the bar draws it, and dragging the bar's ends, Ctrl+drag and
    Shift+click on pages all set the window. Playing never moves the playhead (UI-24), so a click
    while looping moves only playback and the loop stays the window it was when Play was pressed; a
    click outside it plays on (UI-17). An isolated move still loops its own range.
  - **Play (Space) plays the window once**, from the start flag to the playhead, and stops back where
    it was pressed, with the canvas on the playhead (the arrival). With no window (home, or both lines
    on one beat) it plays on. **Alt+Space**, or Alt+click on Play, plays on from the start flag past
    the playhead to the end of the show (owner: a key, not a setting). Shift+Space still plays on from
    the playhead. Holding Alt shows the start flag's bar then ▶ on Play. The tooltip guide lists
    the three, each with the marks of the lines it names (owner, 2026-10-19): "Play from start flag
    ⚑ and stop at playhead ⛉" (Space), "Play from start flag ⚑ and continue" (Alt + Space) and "Play
    from playhead ⛉ and continue" (Shift + Space); in Basic Space's row is "Play from start flag and
    continue". While playing, Alt+Space stops as Space does. A click past the playhead while playing
    to it plays on to the end of the show; a click inside the window, or before it, keeps stopping at
    the playhead (V-287). The same goes for a loop: a click before it plays into it and wraps at its
    end, where it used to play on past it (owner, 2026-10-19).
  - **The canvas shows the dragged flag.** While the start flag is dragged, the field shows its beat,
    where movers leave from, and the playhead again on release; once a dragged line swaps it shows the
    line under the pointer. An arrow key on the start flag shows it until the steps settle (300 ms
    after the last, V-283). _Lead default:_ an Expert scrub that swaps behind the start flag shows the
    beat under the pointer the same way (V-286).
  - **Windows and Linux** may take Alt+Space for the window's system menu; Alt+click on Play works
    everywhere. Over Play, a held Alt is kept from the menu bar, as over Previous and Next.
  - **How.** The store's `startStays` (set from the editor mode by `useBasicModeGuards`) picks the
    rule: `seek` swaps behind the start flag, `beginScrub` makes an Expert scrub a playhead line drag,
    the store keeps `loop` equal to the window, and `fieldBeat` is the beat the field draws.
    `playTimelineOn` is Alt+Space.
- **UI-27: splitting a move at the playhead (project owner, 2026-10-19).** The owner wants a
  transition (not a page) cut into two moves at the paused playhead, "saving the positions of the
  marchers at the point along the split", and, since paths won't always be straight lines, cut by
  time at the playhead rather than by geometry. Arcs are deprecated and pathways will be redone;
  for now a path is a straight line. Built on branch `timeline/split-at-playhead`; feel items are
  V-341 to V-344.
  - **Where it is.** A move's menu (right-click, the ⋯ button, Shift+F10) gets **Split at
    playhead** after **Rename move…**. While the move is isolated (**Edit move**), the Move card
    also has a **Split at playhead** button above Delete (project owner, 2026-10-19): only then
    can the playhead be inside the card's move, since a selected move's window ends at the
    playhead. ⌘K has **Split the move at the playhead** (`timelineSplitMoveAtPlayhead`, unbound):
    while a move is isolated it acts on that move only, and with the playhead outside it says
    "Put the playhead inside the move you're editing to split it."; otherwise it acts on the
    window's move when the playhead is inside it, else on the one move the playhead is strictly
    inside; with none or several it says so ("Several moves cross Page 3 count 4. Right-click the
    one to split."). A page's own move (the oldest over its box, UI-25) has no clip or card, so it
    isn't offered, while a move split off it by marchers is a move like any other; **Add page**
    (the playhead's menu) and **Split page** are the page's tools (_lead default_, V-344). Greyed out in ⌘K in Basic, where
    there are no moves to split, and while playing.
  - **When.** Only while paused (the menu entry says "Pause to split a move."), and only with the
    playhead strictly inside the move: on an end there is nothing to split off, and the entry is
    disabled with "Put the playhead inside the move to split it there." (the isolated Move card
    shows the same help). A second split of the same move before the first lands is ignored.
  - **What it writes** (`splitTimelineAtBeat`, one undoable edit). The move keeps its id, name,
    transitions and destinations and now runs from the playhead to its end: it is the half that
    still arrives where the move did (_lead default_, V-343). A new move ("Move N") runs from the
    move's start to the playhead; each of the move's transitions gets a shapeless counterpart
    there (direct, or an arc of the original's circle) whose destinations are where its marchers were at the playhead, with the
    rows that began before it, cut at the playhead, on their own layers. Rows ending at or before
    the playhead leave the original, and a transition nobody takes any more goes with them. Refused
    before any write:
    a move already over either half (one timeline per range; on a page's box that would also take
    over the page's move), and a move with nobody moving before or after the playhead.
  - **Motion.** A direct path is a straight line at a constant speed per count, so the halves play
    exactly as the whole did, including rows another move hides at the playhead (their point is
    extrapolated along their own line). A row another move on a higher layer cuts into pieces
    before the playhead keeps each piece's own line: every earlier piece starts from where that
    move left the marcher, so it gets a row of its own in one more shapeless transition of the
    new move (direct, or an arc of the original's circle). An arc keeps every count before the playhead: its first half is an arc of the
    same circle at the same speed, with a smaller bulge, one transition per span start within each of
    the original's transitions (#591). From the playhead the transition keeps its style and bulge but restarts
    there, so a curved path after the playhead changes; the toast says so: "Split Move 2 at Page 3
    count 4 · 3 marchers' curved paths restart after it". Follow the leader is sampled at the
    playhead: before it the marchers go straight to where they were, and from it the transition
    restarts, and the toast says "3 marchers' paths are redrawn: straight before it, restarted
    after". Follow-the-leader's second half keeps its waypoints even where the leader has
    passed them, and inherits order from the new straight first half (so it falls back to slot
    order): both are known gaps until pathways are redone.
  - **After.** The new move before the playhead becomes the window (its clip selected, the Move
    card on it), ending any isolation (_lead default_, V-342), with **Undo** on the toast as for
    Delete move.
- **UI-28: Animate mode, and where the cue lanes show (project owner, 2026-12-23).** Writing
  drill and writing cues are two jobs, and the cue lanes took timeline height from the first.
  The workspace now has three modes, **Write**, **Animate** and **Preview**, and the cue lanes
  belong to Animate. This is the mode shell only: no new cue kinds, no change to how lane rows
  are computed, nothing saved.
  - **The modes.** The switch at the end of the toolbar (the title bar in the tablet layout)
    has three segments. Write is drill: the File, Alignment, Shapes and Paths tabs. Animate is
    cues: the Equipment, Facing and Visible tabs (since UI-36: Position, Posture, Facing,
    Equipment and Visible, in that order). Preview is as before. The mode isn't saved
    with the show or the app, and OpenMarch opens in Write. Drill stays editable in Animate:
    marchers drag and pages edit as in Write, only the toolbar and the timeline change. The who
    button stays in both.
  - **Getting there.** `showWriteMode` (Alt+W) and `showAnimateMode` (Alt+A) sit next to
    `togglePreview` (Alt+P), in ⌘K too (_lead default_ for the keys: both were free on desktop
    and web). Both work from Preview. Preview goes back to the mode it was entered from, with
    Alt+P or Esc. Each mode remembers its own open tab: Write opens on Alignment, Animate on
    Equipment (since UI-36: on Position, its first tab).
  - **In Write the timeline has one Cues row.** Where Animate has the cue lanes, Write has one
    thin row labeled "Cues" with a small mark for each cue at its count, in three levels, one
    per kind: equipment (yellow), facing (accent), visible (green) (_lead default_ for the
    colors, which follow each lane's own color where it has one). (UI-36: a level for each of
    the five kinds, in the tabs' order.) No labels, nothing drags, and
    the row isn't there in a show without cues or in tempo mode. Cues of one kind on one count
    share a mark. The Lanes button is with the lanes, so it is in Animate only.
  - **Clicking the Cues row** shows Animate and moves the playhead to the cue under the pointer
    (within 6 px of its mark), or else to the count clicked (_lead default_). Clicking the
    label, or pressing the row from the keyboard, shows Animate and leaves the playhead.
  - **Cues pull the mode along.** Picking a cue shows Animate with its tab open. A field menu
    entry that opens a tab shows that tab's mode first, so "Equipment…" from Write lands in
    Animate with Equipment open. Menu entries that add a cue directly (hide from here, for one)
    work in Write and stay in Write; the new cue shows on the Cues row. Going to Write lets go
    of a picked cue (_lead default_), so nothing is picked that the toolbar can't show.
  - **Tablet.** The touch toolbar goes by the mode too: in Animate its title bar row has the
    Equipment, Facing and Visible tabs (UI-36: the five cue tabs in their order), then Select,
    which stays a tab in both modes because the touch layout has no who button. A cue tab's panel has the same controls as the mouse
    toolbar's row, wrapped onto lines, with finger-sized steppers. Picking a cue on the timeline
    shows Animate and opens the panel on its tab, since its settings are in there
    (_lead default_). The field follows the open cue tab as with a mouse, but not while Select
    is the open tab. Three segments don't fit beside the tabs on an iPad, so the row's end gives
    way first: under 680 px of row the 3D View button is its icon, under 600 px the switch is
    one button naming the mode with a menu of the three (_lead default_), and under 500 px the
    tabs get shorter and the chevron goes. Measured in the browser target, the tabs fit without
    scrolling at every width from 744 px to 1600 px in both modes. (UI-36: Animate's six tabs
    take each step 106 px sooner, and fit from 787 px.)
  - **What Write hides.** With no cue tab on screen in Write, whatever follows the open cue tab
    (the facing carets on the field, who a cue tab is about) behaves as if none is open.
  - **How.** `PreviewModeStore.isPreview` still says whether Preview is on, so everything that
    read it is unchanged; `WorkspaceModeStore.workMode` holds Write or Animate under it, and
    the mode is Preview when `isPreview`, else `workMode`. `ToolbarTabStore` keeps one tab per
    mode, and `useCueTabOpen` is false outside Animate. The touch toolbar shares
    `ToolbarTabStore.cueTab`; `ToolbarPanelStore.animateSelect` says Select is open over it. The row is `useCuesRowBand` (a
    `TimelineBand`); `cuesRowMarks` and `cuesRowPath` draw each kind as one SVG path, so a show
    with thousands of cues is three elements. `TimelineBandGeometry.onSeek` is how a band moves
    the playhead.
- **UI-30: A cue lane is one row about the selection (project owner, 2026-12-23).** The
  Equipment and Visible lanes drew a row for every group of performers with the same cues over
  the show, so a band with many cues had many rows, most of them about people the user wasn't
  working on. Each of those lanes is now one row, about who is selected, and only the kind being
  worked on shows more. No schema, migration or file format change. The Facing lane joined the
  rule in UI-31. **Replaced in part by UI-39** for the Position, Posture, Equipment and
  Visible lanes: "The one row", "How long a bar runs", "Only the kind being worked on
  unfolds" and what "A bar is the cue" says of a part's name now describe only the Facing
  lane. Names, the toolbar's line, Only | All and how Only is stored stand.
  - **Who a row is about.** The selected performers; with nobody selected, everyone who can
    take that kind of cue. The lane's name says so after a dot: "Equipment · Trumpet 12". With
    nobody selected it is the lane's name alone.
  - **The one row.** A cue made for everyone the row is about is a bar. If it was made for
    exactly them it is drawn as a cue always was. If it was made for more (the whole brass,
    seen with only the trumpets selected) it is drawn **quiet**: a flat, lower-contrast fill
    with no stripes, and whose it is after its value ("Nothing · Brass"). A cue made for only
    some of them is not a bar: it is a thin mark under the row at its count, drawn as the Cues
    row draws its marks (UI-28). Stretches with no cue draw nothing; a lane with no cue at all
    says how to make one beside its name.
  - **How long a bar runs** (_lead default_). A bar runs while anyone the row is about is still
    doing what that cue set, so it ends where the last of them moves on. Read strictly ("only
    while all of them do"), a cue for some of them would cut every wider bar short, and the
    rest of the row would then say nothing about what most of them are doing. Every cue that
    reaches anyone in the row is therefore a bar or a mark, never neither.
  - **Only the kind being worked on unfolds.** While a kind's tab is open in the toolbar, its
    lane has more rows under the first, one per part: a **section** or a **saved group** whose
    members are exactly the performers of a cue, when they are some but not all of who the row
    is about. Its name is the group's and how many: "Soloists 2", or "Soloists 1 of 12" with
    12 selected. Cues made for performers picked by hand share rows named **Hand-picked**,
    packed into as few rows as their bars fit without overlapping, each bar saying whose it is.
    Sections come first, then saved groups, then the hand-picked rows. A section wins over a
    saved group with the same members. A part's bar runs for as long as any of its own
    performers keep it, whoever is selected. Every other kind stays one row, with "+3" after
    its name for the rows it would show (_lead default_).
  - **A bar is the cue.** In any row a bar is the real cue: a click picks it, it drags and
    resizes, and its menu is the same. A click on a lane's name opens its tab (and shows
    Animate from Write), which is also what unfolds it. A click on a part's name selects its
    performers. Hide (the eye), the Lanes button and its menu, clicking empty lane space to
    move the playhead, and every cue action and shortcut are as before.
  - **What went.** Rows by shared history, the collapsed summary with its counts and diamonds,
    the collapse arrow, and Collapse rows / Expand rows in the lane's name menu. The saved
    setting that remembered collapsed lanes is still read from old settings and ignored.
  - **Names** (_lead default_). Wherever the app says who something is for (the who button, a
    lane's name, a quiet bar, a part row, the toolbar's line and switch below), the same
    performers get the same name: one whole section by its name; exactly a saved group's
    members by the group's name; a cue's own label where it says something else; otherwise as
    cues are labeled (a few whole sections, a run of drill numbers, up to three drill numbers,
    or "12 performers"). A section or group name takes how many beside it ("Brass 26"); drill
    numbers and a count already say.
  - **The toolbar says what a choice will do.** With no cue being changed and a choice
    possible, a quiet line follows the chips: "Adds to Trumpet 12 at Page 4 count 3" (where,
    in the timeline's own words; left off at the start of the show). While a choice can't be
    made the chips keep their reason tooltip and the line isn't there. While a choice changes
    the picked cue, the chips are outlined in the accent color and start with "Change to".
    The toolbar stays one row: the line has only the room the chips leave, is cut short before
    a chip folds into More, and isn't drawn at all under 120 px (_lead default_).
  - **Who a change is for.** When the cue being changed was made for more than the selected
    performers, its settings have a two-way switch: "Only Trumpet 12 | All Brass 26". It
    starts on **Only** each time a cue is picked. **All** changes the picked cue for everyone
    in it. **Only** makes the selected a cue of their own on that cue's count with the change,
    leaves the wider cue to the others, and picks the new cue, in one undo step; the switch
    then goes, since the picked cue is all theirs. It governs the chips, the typed box, how
    long an Equipment cue lasts and a Facing cue's turn. Drags in the lanes are as they were
    (_lead default_): a bar in the Equipment or Visible lane moves the whole cue, and a drag in
    the Facing lane follows the selection. The two choices are the actions
    `cueChangeOnlySelected` and `cueChangeWholeCue`, unbound, in ⌘K.
  - **How Only is stored.** The selected leave the wider cue and a new cue is written for
    them, in one write. Not a newer cue laid over the wider one: the compile's rule for two
    cues of one type on one count for one performer is "the newest wins, flagged as a clash"
    (`winnersByCount` in `packages/core/src/cues/compile.ts`), and every write in the app
    keeps a performer in at most one cue of a kind on a count.
  - **Tablet.** The same rows and the same switch. A kind unfolds while its tab is the open
    one in the title bar, with its panel open or closed, and not while Select is. A tap on a
    lane's name makes its tab the open one in place of Select and leaves the panel as it was
    (_lead default_). In a cue tab's panel the "Adds to" line takes a line of its own.
  - **Facing.** The Facing lane follows the same rule since UI-31, with diamonds for its one
    row. Its picked cue gets the Only / All switch in the toolbar.
  - **How.** `cues/kindRows.ts` was the rule, pure: `cueHistory` turns a compile into each
    performer's pieces once, and `kindRows` made the main row, its marks and the part rows
    for a selection (since UI-39 the file keeps `cueHistory` and what the Facing lane uses,
    and `timeline/cues/CueLanes.tsx` draws the value lanes in place of `EquipmentLane.tsx`). `cues/whoName.ts` is the naming rule (`useWhoNamer` gives it the show's
    marchers and saved groups). `EquipmentLane.tsx` draws both lanes; `useCueTabOpen` says
    which one unfolds. The switch's choice is `scope` in `cueSelectionStore`, read by
    `useCueCommands` (`part`, `scope`); a split is `planCueRevalue` for a value and
    `planFacingEdit` for a length or a turn.

- **UI-31: Facing's one row, what the trash removes, what they do, and stepping by change
  (project owner, 2026-12-23).** Four things that make Animate read and work like Write, and
  the fix for UI-30's known gap. No schema, migration or file format change.
  - **Facing is one row too.** The Facing lane's first row is always there: a diamond on each
    count where a Facing cue changes who the row is about (the selected performers; with
    nobody selected, everyone who turns). The lane's name is on its own line above the
    diamonds and says who, as the other lanes' do ("Facing · Trumpet 12"); a click on it opens
    the Facing tab. A diamond is **solid** where the cues on its count change exactly them,
    **quiet** (an outline around a faint flat fill, never stripes) where those cues were made
    for more, with whose they are in its tooltip ("Made for Brass 26"), and a **thin mark
    under the row** where the cues there change only some of them. Cues on one count still
    share one diamond, and its tooltip still lists each.
  - **The rule is asked of a count, not of a cue** (_lead default_). Two cues on one count that
    together change everyone in the row are one solid diamond, not two marks: read cue by cue,
    a click on a stacked diamond (which selects everyone it changes) would turn that diamond
    into marks under the user's pointer. Quiet is "the cues here reach beyond the row"; a mark
    is "they don't reach all of it".
  - **Nobody selected** (_lead default_). Every change is a solid diamond, as before, and there
    are no marks: a mark can't be pressed, and with nobody selected each diamond is how a
    change is found and its performers selected.
  - **The selection's rows show only while the Facing tab is open.** Under the diamonds, one
    row per group of the selection that turns alike, with its turn bars, its name and the rest
    of a split, exactly as before. With the tab closed the lane is the one diamond row, with
    "+3" after its name for the rows it would show. The diamond row is the old keyframe row,
    so an open lane is as tall as the lane was (_lead default_).
  - **Editing a turn is as it was.** A click on a diamond selects who changes there and picks
    its cue (Shift adds them); a drag moves its cues as before; the menu, the turn popover on
    a double-click, a turn's start handle, the rest row and its "Add selected to this cue" are
    unchanged. One difference: with a
    selection, a change that reaches none of the selected performers is no longer drawn (it
    used to be a dimmed diamond). Clear the selection to see every change.
  - **A click on a quiet diamond** (_lead default_) picks its cue, keeps the selection and
    moves the playhead to the cue's count, as a click on a quiet bar in the Equipment lane
    does, so quiet means the same thing in every lane: the Only / All switch then says who a
    change is for. (The playhead has to rest on a picked cue for a choice to change it.)
    Shift adds the rest of who the cue was made for, and Enter on the diamond picks, then opens
    Move to count. A quiet diamond with several cues on its count has no one cue to pick, so
    its click still selects everyone they change. A solid diamond selects who changes there
    and leaves the playhead, as it always has.
  - **Names.** The Facing lane's name and its rows' names come from the one naming rule
    (UI-30, "Names"); they used to be worked out on their own.
  - **The switch decides what the trash removes.** While the Only / All switch shows (UI-30),
    the cue settings' trash follows it. On **Only** it takes the selected performers out of
    the cue and leaves the cue to the rest; its tooltip and name say so ("Remove Trumpet 12
    from this cue"), and the cue is then no longer picked, so a second press can't delete it
    for the others (_lead default_). On **All** it deletes the cue ("Delete this cue"). The
    separate "Remove selected" button isn't drawn while the switch shows; with no switch the
    trash and that button are as they were. Each is one undo step.
  - **One rule for every way to delete.** The rule is in the `cueDelete` action's handler, so
    the trash, ⌘K (where the action's name follows the switch too) and any key a user binds
    to it agree. `cueDelete` has no default key (_lead default_): Delete and Backspace belong
    to other actions (`shapeRemoveLastPoint`, `fieldEditDeleteLines`), and a cue is picked
    while performers are selected, so a bare Delete would be read two ways. "Delete cue" in a
    lane's menu always deletes the whole cue, since "Remove selected from this cue" is the
    item above it.
  - **The readout says what they do.** In Animate the field's selection readout drops its
    step-size part for one short entry per kind of cue that isn't at its default for the
    selected performers at the playhead: what they hold ("Rifle", or "No equipment"), where
    they face ("Back", or the angle between directions), and "Hidden". Where they don't all do
    the same, the kind says how they are split ("Flag 8 · Rifle 4"; "Equipment: mixed" until UI-35). With everything at its default there are
    no entries. Each entry is a button: it opens that kind's tab, and picks the cue behind it
    when one cue sets it for all of them; a mixed entry opens the tab and picks nothing. Write's
    readout is unchanged, and the details popover is the same in both modes.
  - **Readout on a tablet** (_lead default_). The touch layout has no readout in Write (the
    Inspector says the same there). In Animate it shows the same entries beside "12 selected"
    at the bottom of the field, only while there is an entry, without the popover. Entries are
    cut short with an ellipsis rather than cover the zoom control.
  - **Previous change, Next change.** Two actions (`cuePreviousChange`, `cueNextChange`) move
    the playhead to the previous or next count where a cue of any kind that reaches the
    selected performers starts; with nobody selected, any cue. Each is off, with its reason,
    when there is no earlier or later change and while the show plays. They are in ⌘K, and in
    Animate only they are two buttons in the transport row, outside Previous page and Next
    page; on a tablet they are in the transport's "…" panel under Go to, as "Change back" and
    "Change on". Not in Write or Preview.
  - **Their keys** (_lead default_). `,` and `.`: free on desktop and on the web, on a Mac and
    not, next to each other, and under "<" and ">" on a US keyboard. Page Up and Page Down
    were free too and passed over, since a page here is a drill page.
  - **A name never hides a bar** (UI-30's known gap). A row's pinned name gives way to the
    short bars at the start of its row: with the timeline at its start it is cut short to end
    before the first one in its way, or starts after it where that leaves too little to read.
    Where the start is too full for the whole name, it is cut to its shortest and may sit over
    the start of a bar wide enough to show past it. A bar that could hide whole under the name
    is also drawn above it, on a solid ground, so one that scrolls to where the name is pinned
    shows over the name instead of going under it. The same holds for the names of the Facing
    lane's rows; the Facing lane's own name is on a line with no bars.
  - **How.** `cues/kindRows.ts` gained `keyRow` (the diamond row: its keys and marks),
    `cueReach` and `changeCounts` / `changeFrom` (the counts the two actions step through).
    `cues/selectionDoes.ts` is the readout's rule and `canvas/display/SelectionDoes.tsx` draws
    it; each entry runs `cueShowInEffect`, an unbound action kept out of ⌘K because it needs
    its kind. `deleteRemoves` in `cues/useCueCommands.ts` is what the trash takes.
    `timeline/cues/laneNameRoom.ts` is where a name goes (`nameRoom`, `drawsOverName`).

- **UI-32: Copy to playhead, Pick all like this, and one More menu (project owner,
  2026-12-24).** Three ways to make and change many cues without picking them one at a time.
  No schema, migration or file format change.
  - **Copy to playhead.** One action (`cueCopyToPlayhead`) writes the picked cue again on the
    playhead's count: the same kind, value, settings, length and turn. It is one undo step,
    and the copy is then the picked cue, so the next copy or change starts from it. The cue's
    name goes with it when the copy is for the same performers; its stored notes, which
    nothing in the app shows yet, stay behind (_lead default_).
  - **Who gets the copy** (_lead default_). As with every change to a cue made for more than
    the selection (UI-30), the selected performers alone, and the command's name then says who
    ("Copy to playhead for Trumpet 12"), as the trash does (UI-31). Everyone in the cue when
    they are all selected, when none of them is, or when the cue's switch was set to **All**
    before the playhead moved on (the switch shows only while the playhead rests on the cue,
    and its setting stays with the pick). "Select its performers", in the same menu, is the
    other way to copy for all of them.
  - **Where it lands.** By the rule every cue write follows (`landOn`, the rule a chip set at
    the playhead follows): a performer is in at most one cue of a kind on a count, so they
    leave their other cues of that kind there (a cue left with nobody is deleted), and where a
    cue there already sets the same thing the same way they join it rather than a second one
    being made. No second rule.
  - **Off, with its reason.** While the playhead is still on the cue's own counts ("The cue
    already covers the playhead's count. Move the playhead to where the copy goes."): a
    lasting cue from its start up to and on its end, a momentary one from its start to before
    its end (_lead default_). Inside those counts the performers already do what the cue
    sets, and a lasting cue's end is where their next cue starts and where a click on its bar
    leaves the playhead, so a copy there would replace that next cue without the user having
    chosen the count. Also off where there is no count at the playhead, while the show plays,
    while several cues are picked, and where the copy would change nothing because they are
    all in that same cue there already.
  - **Its key** (_lead default_). `$mod+D`: free in the field's scope on a Mac and not, and
    not one of the native menu's keys. In a browser it is the bookmark key: the app takes it
    when the command runs, and otherwise leaves it to the browser.
  - **"Again right after" is not built** (_lead default_). None of the three kinds repeats in
    a way a single extra command would serve: a lasting Equipment or Visible cue copied to its
    own end changes nothing a viewer sees, a Facing cue repeated turns nobody, and a momentary
    cue's end is where a click on its bar already leaves the playhead, so Copy to playhead is
    that command.
  - **Pick all like this.** One action (`cuePickAlike`) adds to the picked cue every other cue
    that does the same thing for exactly the same performers: the same kind, value and
    settings (a Facing cue's angle is in its settings). Where a cue is, how long it lasts and
    how many counts its turn takes don't matter (_lead default_). The command's name says how
    many it picks, the picked one counted ("Pick all 3 like this"); with no other such cue it
    is off and says so. It writes nothing, so it runs while the show plays, and once they are
    all picked it shows as chosen rather than off (_lead default_). No default key
    (_lead default_).
  - **The pick.** `cueSelectionStore` keeps the cue picked first as the lead (`cueId`, as
    before) and the others beside it (`alike`). Any new pick of one cue ends it, the same
    cue's included: a click on a bar or a diamond, a right-click, Done, a press on empty lane
    space, going to Write. Escape doesn't unpick a cue today, so it doesn't end this either.
    A picked cue that leaves the show (deleted, undone) leaves the pick, and the rest stay;
    when the lead leaves, the whole pick ends (_lead default_).
  - **In the lanes** every picked cue is drawn picked, with the outline one picked cue has, in
    Equipment, Visible and Facing.
  - **The settings line with several.** It says how many ("3 cues") in place of the one
    cue's count, beside who as before, and keeps what reaches them all: the Only / All switch,
    how long they last (Equipment) or how many counts they turn over (Facing), the trash and
    Done. What acts on one cue isn't drawn: the More button, Add selected and Remove selected.
    Where their lengths differ the length says "Mixed lengths", and where their turns differ
    the field is empty with its steppers off, until a length is chosen or a number typed,
    which they all then take (_lead default_). The trash says how many it deletes ("Delete 3
    cues"), or on Only who it takes out of how many ("Remove Trumpet 12 from 3 cues").
  - **One change, one undo step.** A chip, a typed change, a length, a turn or the trash
    applies to every picked cue in one write (`planEach`). Each cue's change is planned on the
    show as the changes before it left it, so the result is what making them one at a time
    would give, and the cues can't trip over each other.
  - **The switch stays with several** (_lead default_). It could have been hidden, with every
    change for the whole of each cue. It is kept because Only is safe to apply to each cue in
    the one write: the picked cues were all made for the same performers, so the selected are
    the same part of each, and `planEach` splits them off one cue after another exactly as
    doing it by hand would. After a change on Only, the cues split off for the selected are
    the picked ones, as after the same change to one cue.
  - **When a choice adds instead** (_lead default_). The rule for one cue holds (UI-30): a
    choice changes the picked cues only while the playhead rests on the lead and nobody
    outside it is selected. Otherwise the pick stays, plainly not being edited (no accent
    outline, and the chips say they add): the alternative, dropping the pick the moment the
    playhead moves, would lose it to a stray click on the timeline. A choice then adds a new
    cue at the playhead and picks it, which ends the pick of several. The length and the trash
    reach every picked cue either way, as they reach one picked cue that isn't being edited.
  - **Commands for one cue are off while several are picked**, and say so ("Several cues are
    picked. Pick one first."): Move cue to playhead, End cue at playhead, Copy to playhead,
    Add selected, Remove selected and Edit turn. Make lasting, Make momentary and Delete
    reach them all.
  - **One More menu, two ways in.** A cue's commands are one menu
    (`timeline/cues/CueMenu.tsx`), which replaces the Equipment and Facing lanes' two. A lane
    opens it where a cue is right-clicked or long-pressed, and the picked cue's settings line
    opens the same menu from a More button (three dots, "More cue commands"), so the commands
    are in reach without finding the bar. It gained Copy to playhead and Pick all like this.
    From the toolbar it has no heading, since the line it opens from names the cue
    (_lead default_). A right-click on one of several picked cues picks that one, so the menu
    is always about one cue (_lead default_). On a tablet the button and each entry are 44 px.
  - **Room at 1100 px.** Nothing had to fold: the chips give way first (their own More chip),
    and the More button, the trash and Done stay.
  - **A reason never covers its entry.** A greyed-out entry's reason opens beside the menu: on
    its right, or on its left when the menu sits at the window's right edge, where the
    toolbar's menu usually is. (It used to flip onto the entry there.) One Escape closes the
    reason and the cue's menu together.
  - **Alt+Left and Alt+Right are not built** (_lead default_). They would have moved the
    picked cue a count earlier or later (`cueMoveEarlier`, `cueMoveLater`). In the field's
    scope those keys already nudge the selected performers, and a picked cue's performers are
    usually selected, so the keys would be read two ways. The two actions also belong to a
    focused Facing diamond (`cueLane` scope) and move Facing cues only, so it would have
    needed a new scope rule and an Equipment and Visible version, not a small change.
  - **How.** `cues/cueCopy.ts` plans a copy (`planCueCopy`) and finds where it landed
    (`copiedCueIn`). `cues/cueAlike.ts` says which cues are alike (`isAlike`, `alikeCues`) and
    turns one change to each into one write (`planEach`). `cueSelectionStore` gained `alike`,
    `pickAlike`, `keepAlike`, `pickedCuesIn` and `usePickedCueIds`; `useCueCommands` gained
    `picked`, `alike`, `pickAlike`, `copyFor`, `canCopy` and `copyToPlayhead`.

- **UI-33: A cue lane never draws more than fits (project owner, 2026-12-24).** The worst case
  that set this off: 48 performers, 64 counts, and on every count a cue of their own for each
  performer in Equipment and in Facing, 6,144 cues. An open kind unfolded 48 rows and pushed
  the field off the screen, bars a few px wide carried cut-off pieces of names, the one row
  was a dotted line of marks, Facing was a wall of diamonds and grips, and every bar was its
  own element (19,222 elements in the window). Owner: "We want a very clear way to show
  this." Three rules, the same in Equipment, Visible and Facing. A show with few cues draws
  and works exactly as before: nothing here applies until cues are too close, a name doesn't
  fit, or a kind has more than eight rows. No schema, migration or file format change.
  **Replaced by UI-39 in the Position, Posture, Equipment and Visible lanes**, which have no
  bands, no zoom-in click and no "+N more" row: a row there says what its people do however
  many cues that is. What follows still describes the Facing lane, and "Only what is in view
  is drawn" holds everywhere.
  - **The busy band.** Where a row's bars, marks or diamonds start too close together to tell
    apart or press, that stretch of the row is one band instead: a rounded strip in the row's
    place, drawn darker where more changes. Things with room are drawn as they always were,
    beside the bands.
  - **Too close, in numbers** (_lead default_; `cues/busyBands.ts`). Two neighbors run
    together when the second starts less than **14 px** after the first with a mouse and
    **28 px** on a touch screen (`BUSY_MIN_PX`). A turn in a Facing row has a diamond and a
    tab to press as well as its bar, so there it is **28 px** and **44 px** (`BUSY_TURN_PX`).
    A mark or diamond that stands for three or more cues on its count (`BUSY_STACK`) is
    already several things in no room, so it needs **42 px** and **56 px** (`BUSY_STACK_PX`);
    without this the worst case would stay a row of marks at the zoom that fits the show
    (21 px a count in a 1440 px window). A run is a band when it holds at least **3**
    changes, a change being a count where something starts (`BUSY_RUN`); a shorter run stays
    as it is. In a row of bars, a run's last bar that is itself wide enough stays a bar, and
    the band ends where it starts.
  - **Which rows.** The one row's bars, the one row's marks, each part row, the Facing
    lane's diamonds and each of its turn rows. A band of marks takes the row's height, and
    its words, where no bar is over it; under a bar it stays in the marks' 4 px strip with no
    words (_lead default_). Write's Cues row is left as it is: it was already one drawn path
    per kind, never an element per cue, and it is read-only (_lead default_).
  - **How dark** (_lead default_). Four levels, by how many times closer than the spacing the
    changes there are (under 2, under 4, under 12, more), as the text color mixed in at 13,
    21, 31 and 43 %. So it follows the theme in light and dark and uses no color of a
    kind. The whole band is one element with one gradient, whatever it holds.
  - **Its words.** "64 changes", drawn only where they fit whole. On the one row they also
    say why it is busy: "64 changes · Each of 48 differs" when every performer the row is
    about has cues of their own there, or "64 changes · 3 parts differ" when the cues are for
    that many different sets of them. A cue for everyone the row is about splits nobody off
    and isn't counted. In a hand-picked row that holds different performers' cues the band
    says whose its cues are when they are all one performer's or group's ("6 changes · T1").
    The tooltip and the accessible name always say it all, with where, in the words the cues'
    own tooltips use: "64 changes, Count 0 to Page 4 count 15. Each of 48 differs. Click to
    zoom in." ("Tap" on a touch screen). The tooltip is the browser's own
    (`title`), as on the lanes' other controls (_lead default_).
  - **A click zooms in, and does nothing else.** A click, a tap or Enter on a band zooms the
    timeline in about the count pressed, which stays under the pointer, until the changes
    there (the nearest and two either side) each have **48 px** (`BUSY_OPEN_PX`: room for a
    bar with its name), or as far as the zoom goes. A band in a Facing turn row zooms to
    **64 px** (`BUSY_TURN_OPEN_PX`), since a turn's diamond and tab take some of its bar and
    this leaves room for the angle (_lead default_). The playhead, the selection and the
    picked cue stay as they were. A band has no menu, no drag and no edges; a right-click or a
    long press does nothing. **Space stays Play** on a focused band, as on the timeline's other
    controls (UI-14, "Keys on the move controls"), so Enter is its one key (_lead default_). The pointer over it is
    the zoom-in one. Where a timeline can't zoom, a band is a picture with the same name.
  - **A picked cue inside a band** stays picked, and the band shows a 3 px line in the accent
    color where it starts (_lead default_). `,` and `.` (UI-31) still step through every
    change inside a band, since they read the cues and not what is drawn.
  - **Diamonds and the keyboard.** A band of diamonds stands beside the Facing lane's list of
    diamonds, not in it: the arrow keys step along the diamonds that are drawn and past a
    band, and Tab reaches the band (_lead default_).
  - **A name only when it fits.** A bar draws its name whole or not at all, never a cut-off
    piece of it. An Equipment or Visible bar draws what it sets, then whose it is only if that
    fits as well. A Facing turn keeps its three forms (with its counts, without, the arrow
    alone). A Facing hold says where they face and the angle ("Side 2 · 90°"), or the angle
    alone where that is all there is room for, and keeps clear of the next cue's diamond and
    tab (_lead default_). The tooltip always has the whole name. The deliberate shortening of
    row names (`laneNameRoom.ts`, UI-31) is unchanged.
  - **Eight rows at most.** An open kind unfolds at most **8** part rows (`MAX_PART_ROWS`):
    the first seven as before, and where there are more an eighth, "+41 more", that draws
    the rest's changes together as ticks and, where they are too close, bands. Its tooltip:
    "41 more parts. Select fewer performers to see each." The row is not a control beyond its
    bands' zoom: no pick, no menu, no drag. The Facing lane's turn rows follow the same cap,
    and the closed lane's "+N" says at most 8. With this an open kind is never taller than its
    one row and eight more, 20 px each, so the timeline in the worst case is 394 px of a
    1440 by 900 window, where it was the whole window.
  - **A row's name when its row is full** (_lead default_; this changes one case of UI-31).
    Where a row's start has short bars wall to wall, so that even the shortest name finds no
    room between them, the name used to stay put with the short bars drawn over it, and in a
    row that is short bars from end to end it was never seen. Such a row now keeps its name on
    top. Rows with room for the name are placed as UI-31 says.
  - **A hand-picked row that is one performer's** (_lead default_). A hand-picked row whose
    several cues are all for the same performers is named for them ("T1") instead of
    "Hand-picked"; its name selects them, as a section row's does, and its bars don't repeat
    whose they are. Without this the worst case's rows were seven rows called "Hand-picked".
    A hand-picked row with one cue, or with cues for different performers, is as before.
  - **Only what is in view is drawn.** A lane draws the bars, marks, diamonds and bands that
    reach into the window the timeline's canvases already use (the view and half a view
    either side), so the element count follows the window and not the show. A diamond that
    has the keyboard focus, is the list's tab stop or is being dragged is drawn wherever it
    is. In the worst case at 1440 by 900 the window holds about 2,700 elements with Equipment
    open (19,222 before) and about 4,400 zoomed in to 48 px a count.
  - **The row model is linear.** `kindRows` looked every bar up in every cue and packed rows
    by scanning all of them; with 150 performers and 1,500 counts (225,000 cues) it took 4.1
    s with nobody selected and 0.3 s with 12. It now indexes bars by cue and packs with a
    heap: about 0.28 s and 0.04 s on the same machine (`kindRowsDense.test.ts` prints the
    times and asserts none).
  - **What stays as it was at a mouse's usual zoom** (_lead default_). Bars that start 14 px
    or more apart are still bars, so the worst case with a mouse at 1440 px (21 px a count)
    shows each of seven performers' rows as a row of small colored bars without names, under
    a one row that is one band. On a touch screen, or in a narrower window, the same rows are
    bands.
  - **How.** `cues/busyBands.ts` is the rule (`busyBands`, `busyRow`, `busyStretches`,
    `busyZoom`, `itemsInView`). `cues/kindRows.ts` gained `MAX_PART_ROWS`, `foldRows` (the
    eighth row) and `partsOf` (a band's "Each of 48 differs"). `timeline/cues/cueLaneParts.tsx`
    draws a band (`BusyBandView`), the eighth row (`MoreRow`) and holds the whole-or-nothing
    name (`WHOLE_ONLY_CLASS`) and the window (`useLaneWindow`). `TimelineBandGeometry` gained
    `viewportRef` and `onZoom`, which `useTimelineZoom`'s `zoomTo` serves.
    `laneNameRoom.ts` gained `nameHasNoRoom` and `nameOnTop`. `bandSeed.mts` gained
    `denseSeedSql()`, the worst case as a seed, and `cue-dense.spec.mts` holds it to these
    rules.
- **UI-34: Step entry (project owner, 2026-12-25).** Writing a run of changes used to be one
  trip to the timeline per change: choose, move the playhead, choose again. With the **Step**
  switch on, an entry that adds a cue moves the playhead on by itself, so a sequence is typed
  or pressed without leaving the toolbar: "flag", Enter, "rifle", Enter, "sabre", Enter. No
  schema, migration or file format change. **Replaced by UI-40**: the Step switch, the Type
  box and everything below are gone. Counts are marked on a row and what happens there is
  picked from a menu; the menu's filter box reads what the Type box read.
  - **The switch.** A chip beside the Type box in every cue tab, with an arrow-to-a-line icon
    and the word **Step**; pressed, it has the accent tint the chosen chips have. It is off
    when the app opens and is not saved (it lives for the session), and the cue tabs share
    it. Its command is **Step entry** in the palette ("Turn Step entry on" / "off"), with no
    key of its own (_lead default_: nothing obviously fitting was free). The button says
    "Step" and not "Step on", which while off would read as the state it isn't in
    (_lead default_). Outside Animate the command is unavailable and says why.
  - **How far.** After an entry the playhead moves on by the entry's own counts, or by **1
    count** when it has none:
    - Equipment typed with counts ("rifle 8") steps those counts, past what was just written.
    - A Facing turn typed with counts ("back 4") steps those counts. A turn leads into its
      cue's count, so two turns of 4 typed one after the other run back to back.
    - A Position or Posture change typed with counts ("down 4") steps those counts, as a turn
      does (UI-36).
    - **A toss or spin steps its own counts** (UI-36), from a chip too: two counts unless
      counts were typed ("toss 4"). It is the one entry with a length of its own, so the next
      entry lands as it ends.
    - Everything else steps 1: a chip, a typed word alone, Angle…, show and hide. Apart from
      a toss or spin, a chip never carries counts today (the length and turn controls only act
      on a picked cue), so there is no setting for a chip to take a length from
      (_lead default_).
  - **What counts as an entry.** Any way of setting something at the playhead in Animate: a
    chip, the Type box, Angle…, and the same commands run from the palette or by a
    shortcut. The playhead moves as soon as the entry is made, not when it has been saved,
    so a fast run lands on the right counts. An entry that finds the same cue already on that
    count writes nothing and still steps (_lead default_).
  - **Chips always add.** While Step is on the cue just made is not left picked, so the next
    choice adds at the new count instead of changing the last one; an entry that adds also
    drops whatever was picked before, or the playhead could land on that cue's start and the
    next choice would change it (_lead default_). A cue **the user picks** is as before
    (UI-30): the choices change it and nothing steps, with Step on or off.
  - **The strip says it.** "Adds to Trumpet 12 at Page 2 count 12, then steps 1 count". The
    number is the real one and follows what is typed or pointed at ("…, then steps 8
    counts"), where the brief's example said "then steps on" (_lead default_). The strip is
    cut from its end, so the step is the part that gives way first. Because the Equipment
    tab's chips leave the strip little room, the Type box's own line says it too while Step is
    on: "Rifle for 8 counts" and under it "Then steps 8 counts".
  - **Typing a run.** Enter already made the entry, emptied the box and left the cursor in
    it, so nothing changed there. **A number alone is not a rest.** In the Facing tab a bare
    number already means an angle ("90"), so the same keys can't also mean "move on that many
    counts"; to leave a gap, move the playhead (_lead default_; a rest needs its own words and
    the owner's call).
  - **The end of the show.** The playhead never steps past where playing stops (the last
    page's end, or the music's or the last move's where that is later). Near the end it stops
    there, and the strip says the counts that are left; on the last count the entry still
    lands, the playhead stays, and the strip drops the step.
  - **In view.** The timeline keeps the playhead in sight as it steps, by the rule navigation
    already uses for a playhead out of view (UI-23). One thing had to change for it: stopped,
    a seek shows its edit window, and a window wider than the view shows its _start_, so with
    the start flag at the top of the show and the timeline zoomed in every step took the view
    back there. A step now asks for the playhead instead. Other seeks are as they were.
  - **Not while playing, and only in Animate.** While playing nothing steps and the switch
    keeps its state. In Write and Preview the cue tabs aren't there and the commands that set
    cues behave as before.
  - **Undo.** One entry is one undo step, as before. Undo does not move the playhead back:
    undo's focus is a page, and a cue write carries none, so it was not a small change
    (_lead default_). In the Type box Ctrl/Cmd+Z is the box's own undo, as before; Escape
    leaves the box.
  - **Tablet and narrow windows.** The switch is in the touch toolbar's panel beside the Type
    box, 44 px tall. At 1100 px wide it stays where it is and the chips fold into More first.
  - **With Step off** everything is as it was.
  - **How.** `cues/cueStep.ts` is the rule (`stepCounts`, `entryStep`) and
    `cues/cueStepStore.ts` the switch. `useCueCommands` gained `stepAfter` (what an entry
    would do, which the strip and the Type box read) and routes every entry at the playhead
    through one function that writes, drops the pick and seeks. `timeline/playheadReveal.ts`
    is the request `useTimelineFollow` takes to bring the playhead in. The switch is
    `StepToggle` in `toolbar/cues/CueTab.tsx`, on the `cueStepEntry` action.
    `cue-step.spec.mts` holds it to these rules.
- **UI-35: Who has what on a count (project owner, 2026-12-25).** _UI-41 takes the head
  counts and the select buttons off the chips (the dots, the readout and the field's pips
  stay)._ In a show where the
  performers differ, the lanes said that they differ ("Each of 48 differs") and the readout
  said "mixed", but nothing said _who has what_ without unfolding rows. Now the cue tab's own
  chips answer it: each one is the legend for its color in the lanes, says how many have it on
  the playhead's count, and selects them. No schema, migration or file format change, and no
  new command.
  - **The chips are the legend.** A chip whose value the lanes draw in a color starts with a
    small dot in exactly that color: Flag, Swing flag and Double swing flags the flags' violet,
    Rifle yellow, Sabre green, Nothing the pale gray of an empty hand; in the Visible tab,
    Visible green and Hidden the striped gray. The dot is always there, whether or not anyone
    has that value, and it keeps its color while the chip is grayed out with nobody selected,
    since it explains the lanes either way (_lead default_). One table holds the colors
    (`cues/laneTones.ts`); the lanes' bars, the dots and the field's pips all read it, so none
    can drift from the others.
    - The entries of the Brass, Woodwinds and Drums menus have the dot too, and so has each
      menu's own chip, since everything in it shares one color (_lead default_).
    - **No dot** on Their own instrument (each performer's bar there has their own section's
      color, so there is no one color to show), on a show's own flag (it has its picture, and
      its bar takes the performer's color), or anywhere in the Facing tab, whose lane has no
      colors (_lead default_ for the first two).
  - **The chips count.** The count is about the lanes' _subject_: the selected who take that
    kind of cue, or everyone who does with none of them selected. While they are split between
    two or more values, each chip that someone has ends with how many ("Flag 12"); a chip
    nobody has shows no number. While they all have the same, no chip shows a number, so a
    show with few cues looks as it did apart from the dots.
    - **Equipment.** A performer counts under what a cue hands them. With no Equipment cue in
      effect, or one that says "Their own instrument", they count under **Their own
      instrument**, whatever their section holds. So a guard handed a flag by a cue counts
      under Flag (as their bar says), a guard with no cue counts under Their own instrument,
      and a show with no Equipment cue has nothing to count (_lead default_: the other reading,
      by what is in their hands, would split every untouched show into trumpets, tubas and
      flags).
    - **A menu's chip** shows the sum of its entries, and each entry its own. Where the row
      is short and chips fold into **More**, More shows the sum of what is folded into it
      as a plain number; the chips inside it have their own numbers (_lead default_).
    - **Facing.** Front, Back, Side 1 and Side 2 each count who faces that way, an angle cue
      that lands on one of the four included. During a turn a performer counts under where the
      turn takes them, as the readout says it. Turn left, Turn right and Angle… show no
      number, and performers at any other angle are in no chip's count (the readout still
      names them).
    - **Visible.** Hidden and Visible count who is off and on the field.
    - **Not while playing.** The numbers go while the show plays, as the field's readout does,
      and come back when it stops.
    - **Cost.** Each performer's value on a count is found by a binary search in the compile
      the lanes already have, so moving the playhead costs the number of performers (times the
      logarithm of their cues), never the number of cues.
  - **A number selects those performers.** The number is its own button on the chip's end,
    with a line between, its own fill and its own hover (it turns the accent color), so it
    reads as a second control: the chip still sets the value, the number never does. Its
    tooltip and name say what it does ("Select the 12 with Flag", "Select the 6 with their own
    instrument", "Select the 12 facing Back", "Select the 4 hidden"). It selects exactly those
    of the subject, replacing the selection. The numbers then go, since the selected now all
    have the same.
    - **No Shift to add** (_lead default_, against the brief's suggestion). A count is always
      of people who are already selected, or of everyone when nobody is, so adding them to the
      selection could never change it.
    - **Keyboard.** Tab reaches the number right after its chip; Enter or Space selects, and
      the focus moves to the chip, since the number is gone.
    - **With nobody selected** a chip can't set anything and is grayed out, but its number
      works: it is how its performers get selected.
    - **In a menu** each entry is the same two-part chip, so it has its own number; no new
      menu pattern was needed. Using one closes the menu.
    - **Tablet.** The number is 44 px wide and tall in the touch toolbar's panel.
  - **The readout stops saying "mixed".** Where the selected differ, the entry says how: two
    values as "Flag 8 · Rifle 4", the larger first; three or more as "Equipment: 4 different",
    whose tooltip names each ("Sabre 3, No equipment 3, Rifle 3, Flag 3"; the six largest,
    then "2 more"). Those with no cue read "Own instrument". The entry still opens its
    tab. Which kinds have an entry is unchanged (UI-31): a kind at its default for all of them
    has none, even where the chips count them (bass drums facing side 2 beside trumpets
    facing the front). The readout's open list is the performers' details and never listed
    cues, so the worst case has nothing to overflow there.
  - **The field shows it.** While the Equipment tab is open in Animate, each performer a cue
    hands something on the playhead's count has a small **pip** beside their dot in that
    value's color. Performers on their own instrument have none, so a show with few cues stays
    clean. It follows the playhead as the facing arrows do, previews a chip that is pointed
    at as they do, and is not drawn in Write, in Preview, or with another tab open.
    - **Where and how** (_lead default_). A round disc, down and to the left of the dot on
      screen whichever way the field is turned: clear of the drill number (above or to the
      right) and outside a selection ring, which it moves out past. Half the dot's size
      zoomed in; never under 5.5 px across, the dot's own size at 100%, where anything smaller
      has no color left. Its fill is the lane's color over the field, with a darker rim and a
      thin edge of the field's color, so the pale ones (Nothing, a horn) still read and none
      melts into a yard line. It fades with a dimmed performer and is not drawn for a hidden
      one or a prop.
    - **Colors.** The same table as the bars and the dots. The field keeps its own light
      colors when the app goes dark, so in the dark theme a pip has the dark theme's lighter
      colors on the light field: the same hue as the chip's dot, paler than in the light
      theme. The gray ones take the field's own ink.
    - **Cost.** One instanced draw for every pip, as the arrows are. What each performer
      holds is worked out again only when the count changes.
    - **Visible tab.** Nothing was added: with that tab open the field already draws hidden
      performers faint (UI-31), which is the same answer for on and off.
  - **What gave way.** The dots take 14 px a chip. At 1100 px wide with a few-cue show the
    row now holds the seven chips up to Sabre and folds Brass into More with Woodwinds and
    Drums, one chip earlier than before; the numbers are not the cause, since an unsplit row
    has none. With numbers showing, one more chip folds, and More says how many it holds.
  - **Also fixed.** Choosing an entry in the Brass, Woodwinds or Drums menu left the field
    previewing that entry for whoever was selected next, until the pointer crossed another
    chip. The pips made it plain; the menu now ends its preview when it closes on a choice.
  - **How.** `cues/whoHasWhat.ts` is the rule (`whoHasWhat`, `idsWith`, `choiceKey`,
    `equipmentPipsAt`, `segmentOn`) and `cues/doesNow.ts` reads it for the tab and the readout
    (`hasNow`). `cues/laneTones.ts` is the one table of colors. `toolbar/cues/ChipParts.tsx`
    has the dot (`LegendDot`) and the number (`ChipCount`); `CueChip` and `CueTab` place
    them, and `ChipRow` measures them and sums More. `canvas/display/SelectionDoes.tsx` words
    the split. The pips are `cues/useEquipmentPips.ts`, `field/three/fieldPips.ts` (sizes and
    colors) and `field/three/layers/EquipmentPipsLayer.tsx`; the field test API reports each
    performer's pip (`equipmentPip`). `cue-counts.spec.mts` holds it to these rules.
- **UI-36: Position and Posture tabs (project owner, 2026-12-26).** The cue model has had
  position cues (how the equipment is held: horns up, sticks in, a rifle toss) and posture cues
  (the body: a kneel) since ADR 0015, and the 3D View reads them, but nothing in the app could
  write them. Animate now has a tab and a lane for each, built on the parts the other three
  use. No schema, migration, file format or core type change: the values, who each one
  fits, its default change and its settings all come from core's cue library
  (`CUE_LIBRARY`), so a value added there shows up here.
  - **The order, and where Animate opens** (project owner). The tabs are **Position, Posture,
    Facing, Equipment, Visible**: what performers do while they move comes first, and the two
    that are closer to set-up go last. Animate opens on Position. The lanes, the Cues row's
    levels in Write, the field readout's entries and the touch toolbar's tabs are in the same
    order. ADR 0015 D-7 says lanes are "grouped as in D-3"; that grouping is kept where it
    was already used, as the families under **Add a lane** in the Lanes menu (Position is
    filed under Equipment's family, listed before Equipment; Posture under a new family,
    **Body**), and no rule fixed the order the lanes draw in (_lead default_).
  - **Position shows what fits who is selected.** A position belongs to what is in the hands:
    horns, drums, a flag, a rifle or a sabre. The tab goes by what the lanes' subject (the
    selected, or everyone with nobody selected) holds **on the playhead's count**, Equipment
    cues included, so a guard handed a rifle on count 32 gets the rifle's positions from there
    on.
    - **One group** shows its values as plain chips: Horns up, Horns down, Trail.
    - **Several groups** show one chip per group with a menu of its values (Horns, Drums,
      Flag, Rifle, Sabre), as Equipment's Brass, Woodwinds and Drums menus do. While everyone
      in the group has the same value the chip says that value ("Horns up"), and the group's
      name only while they are split (_lead default_, the existing menu chips' rule). The
      chips fold into **More** where the row is short, as everywhere.
    - **Nobody holds anything** (guards handed "Nothing", for one): the tab has one line in
      place of chips, "They hold nothing on this count, so there is no position to
      choose" ("Nobody holds anything…" with nobody selected).
  - **A choice is written for the performers it fits, and nobody else.** Horns down with the
    whole band selected makes a cue for the winds only; the strip says who it reaches. A
    choice that fits none of them can't be chosen and says why ("Nobody selected holds what
    this is for"). A picked cue is edited among its own group's values.
  - **The pressed chip is what they have now, defaults included.** Core gives everyone a
    position without a cue (horns up, playing, flag set, port arms, sabre set) and a neutral
    posture, so with no cue at all Horns up is the pressed chip. The home value of each group
    has the pale gray dot Equipment's "Nothing" has, and the others take the next colors in
    the lanes' table by their place in the group (_lead default_: slots, not a color per
    value, so a new library value has a color without a code change). The dots, the counts
    and the numbers that select (UI-35) work here as in the other tabs: "Horns up 12 · Horns
    down 4", "Select the 4 on Horns down".
  - **A lasting position takes counts to get there.** Each lasting value has its own default
    (a snap for most; a kneel takes two counts to get down). With a cue picked, the settings line has
    **Snap** or **Over N counts**; N is the counts before the cue's count, as a Facing turn's
    are, so "Over 4" stores a transition of 5 and "Snap" a transition of 1 (_lead default_:
    one convention for both kinds). Setting it back to the value's own default stores nothing.
    - **In the lane** the change draws as a pale dashed lead-in before the bar, in the bar's
      color, with a handle at its start: dragging it sets the counts, and it can't start
      before that performer's previous cue of the kind (_lead default_). _Since UI-38:_ where
      that cue is a toss or a spin, not before its end either (its catch).
    - **Typed:** "down 4" is Horns down over 4 counts; "kneel 4" in the Posture tab. _Since
      UI-38:_ a typed change has the limit the lane's drag has, so "port 4" two counts after
      a catch is written over 2 counts, and the box says it was shortened.
    - **One limit everywhere** (_since UI-38_, _lead default_). The settings line and the
      chips have that limit too (`leadRoom`). In the settings line **+** is greyed out once
      the change reaches back to the cue before it, and says "It can't start before the cue
      before it ends"; quick clicks can't pass it, and a number typed past it is shortened
      to it. A chip, a word typed alone and a Position or Posture command write the value's
      own counts cut to the room there is (a kneel one count after another cue changes over
      one count, not its own two), and the typed box says so ("Kneel over 1 count",
      "Shortened from 2 counts: …"). With Step on a chip still steps one count. With several
      cues picked a chip doesn't cut: each cue keeps the change it has.
    - Lasting position and posture cues have no end to drag and can't be made momentary; they
      last until the next one, and the commands say so (_lead default_).
  - **Tosses and spins are momentary.** A toss or a drop spin takes its counts and then the
    position before it is back. A chip writes it for the library's length (two counts); the
    settings line has **For N counts**, the bar's end drags, and "toss 4", "double toss" and
    "drop spin 2" type it. It can't be made lasting, and the command says why (_lead default_).
    _Since UI-37 and UI-38:_ a toss draws as an arc, the Toss tool writes one with a drag, and
    Repeat writes a run of either.
  - **Settings a value has.** Horns up has an **Angle** (Box or +10°). The settings line
    builds one control per setting from the library's own description of the value, so the
    next value with a setting needs no code here (_lead default_ for the shape: a small
    two-way switch per setting).
  - **Typing.** Each value's words are in the translations (`cues.poseWords.*`): "up", "down",
    "trail", "in", "port", "present", "toss", "double toss", "spin", "kneel", "stand" and the
    full names. A short word is said back as the value it chose ("Rifle double toss"). In a
    selection with several groups a word that more than one group has ("toss", "set", "port")
    goes to the first group in the tab's order that fits someone (_lead default_, and a known
    gap: type the full name, or select one group). _Amended by UI-38:_ a toss or spin word
    ("toss", "single toss", "spin", "drop spin") is written for **every** group selected that
    has it, each its own value, in one undo step, and the box names them all ("Flag single
    toss and Rifle single toss for 3 counts"). The lasting words ("set", "port") keep the
    first-group rule: a position that lasts is one group's stance, and two groups' "port"
    are different things to leave them in (_lead default_).
  - **Step entry** (UI-34). A lasting value steps one count, or the counts typed for its
    change; a toss or spin steps its own counts, so a run of tosses lands back to back.
  - **Everything the other lanes do.** The lanes are the Equipment lane's own component with
    another kind, so one row about the selection and the Only / All switch (UI-30), bands
    where bars don't fit and the eight-row cap (UI-33), Copy to playhead and Pick all like
    this (UI-32), the bar's menu, the trash and stepping by change (UI-31) hold without a
    separate rule.
  - **A cue that can't play as written is dimmed and says why.** The compiler reports three
    cases for these kinds, and the lane names each in the bar's tooltip instead of hiding it:
    a toss or spin cut short by the next one, a change that would start before the previous
    cue (so it gets fewer counts than it asks for), and two cues on one count for the same
    performers. Only the cue the words are about is dimmed (_lead default_). A cue that fits
    nobody it names has no bar, since no performer's row carries it.
  - **The field and the readout.** With the Position or the Posture tab open, each performer
    a cue has in something other than their home value has the pip UI-35 added, in that
    value's color; it follows the playhead and previews a chip that is pointed at. The
    readout gains "Position" and "Posture" entries where the selected are off their defaults,
    split the way UI-35 words it ("Horns down 8 · Trail 4").
  - **Posture.** Two chips, Neutral and Kneel, for everyone who isn't a prop. A kneel only
    shows on counts where the performer holds; while they travel they stand. The tab says so
    in one line beside the chips whenever Kneel is the pressed or picked value, since nothing
    in the lane can show it (_lead default_ for when the line shows).
  - **Commands.** Each lane has its show/hide command, and every value has a command in ⌘K
    ("Position: Horns down", "Posture: Kneel"), unbound (_lead default_: nineteen keys had no
    obvious homes). They follow the chips' rules: paused, on a count, someone it fits, not
    already so; otherwise greyed out with the reason. The chips and the settings line call
    the same cue commands directly, as the other tabs' do.
  - **Tablet.** The panels have the same chips, the settings line's steppers at 44 px, and a
    picked cue's lead-in handle has the bar edges' touch target. Six tabs (the five and
    Select) are about 106 px wider than Write's five, so in Animate each step of UI-28's
    narrowing comes that much sooner (_lead default_): the 3D View button is its icon under
    786 px of row, the switch is one button under 706 px, and under 606 px the tabs get
    shorter and the chevron goes. Shorter here is smaller text, 4 px of padding, and
    **Equipment** shown as **Equip** (it keeps its full name for screen readers), as
    Alignment is Align in Write. Measured in the browser target every 7 px, the six tabs fit
    without scrolling from 787 px to 1353 px of window (a row of 391 px and up), at 1366 px and at
    1600 px. That target draws the desktop title bar, so its row at 744 px is 348 px, where
    the tabs are 43 px too wide and scroll (the open tab is kept in view); an iPad's own row
    at 744 px is about 400 px, which fits by this measure but was not measured on a device.
    This narrows UI-28's "744 px to 1600 px in both modes": Write still fits from 744 px.
  - **In 3D.** Horn positions play in the 3D View (up, down and trail, over the cue's counts).
    Under a kneel the 3D View stands the performer still on their holds; the kneel pose itself
    isn't animated yet (docs/3d/performer-behavior.md, Posture). Guard and drum positions,
    tosses and spins, and the Horns up angle are written and saved but don't animate there
    yet.
  - **How.** `cues/libraryCues.ts` is the rule for both kinds (which groups fit, what a
    choice writes and for whom, a value's lead and toss counts, its tone) and
    `cues/libraryValueName.ts` its words. `CueChoice` gained a library variant
    (`cueChoice.ts`); `whoHasWhat.ts` counts it and gives the pips (`posePipsAt`);
    `kindRows.ts` turns the compile's transition segments into a bar's lead-in.
    `ToolbarTabStore.CUE_TABS` is the order everything follows. `EquipmentLane.tsx` drew the
    lanes (`CueLanes.tsx` since UI-39), `CueTab.tsx` the tabs, `CueSettings.tsx` (`PoseCounts`) and `CueValueSettings.tsx`
    the settings line. `cue-position.spec.mts` and `cue-posture.spec.mts` hold it to these
    rules.

- **UI-37: Repeat (project owner, 2026-12-26).** The owner asked for tools that make guard
  work in Animate easier to write. A run of drop spins or tosses used to be one entry per
  spin; Repeat writes the run in one gesture: "Drop spin for 2" on count 1, repeated four
  times, is drop spins back to back up to count 9. The design details below are _lead
  defaults_ from a sketch the owner has seen. No schema, migration, file format or core type
  change: the copies are plain cues. **Replaced by UI-40**: the Times field, the Repeat
  button and "Repeat cue…" are gone. The **+** after a picked toss or spin, "Same again" and
  "x4" typed in the add menu write the same run; "What repeats", "How many fit" and "Who it
  is for" below are still the rule (`cueRepeat.ts`).
  - **What repeats.** A picked cue with a length in the Position lane: a toss or a spin. A
    lasting cue has no Repeat (there is nothing to put back to back), nor has a cue of
    another kind, and the command says so ("Only a toss or a spin repeats").
  - **Each copy** is the cue again (its value, settings and length), starting where the one
    before it ends, and lands by the rule every cue write follows (`planCueCopy`). Afterwards
    they are separate cues: moving or deleting one leaves the others.
  - **Where copies stop.** Before the next cue any of their performers has in that lane (a
    lasting one, a toss or a spin alike), and at the end of the show. A copy is written whole
    or not at all (_lead default_).
  - **Who.** The rule Copy to playhead has (UI-32): on Only, the selected part of a cue made
    for more; on All, everyone in it.
  - **In the lane** (_removed by UI-39_: a repeat is now drawn as one block, "×4", and
    written from the settings line, the menu, the command or "x4"). A small round handle
    with the repeat icon sat just past the picked bar's right end, where one more fits; it isn't the bar's end, which still drags the
    length. Dragged right, each copy shows as a dashed outline once the pointer passes its
    middle, never more than fit, with a label over them: "×4 · to Page 3 count 12" (the total,
    this one counted, and where the last one ends). Letting go writes them all as one undo
    step; Escape gives the drag up and keeps the cue picked. On a tablet the handle has the
    bar edges' touch target.
  - **Without dragging.** The settings line has **Times** (a number: the total, this one
    counted, starting on 4 and never more than fit; its tooltip says how many fit and what
    stops them) and a **Repeat** button. With no room the number is greyed out and the button
    says why ("No room to repeat it: their next cue starts too soon after it", or "the show
    ends too soon after it"). **Repeat cue…** is in the bar's menu and in ⌘K, and asks the
    number in the command bar. Its key is ⇧⌘D, beside Copy to playhead's ⌘D (_lead default_).
  - **Several picked.** With several cues picked (Pick all like this, or the cues one toss
    made for several groups, UI-38), Repeat reaches every picked toss or spin, each as far as
    it has room, in one undo step. Repeating a run of different cues at different counts is
    out of scope: nothing picks such a run yet.
  - **Typed.** "x4" or "×4" after a toss or spin writes it four times back to back: "drop 2
    x4" is four 2-count drop spins. The box says it back ("Rifle drop spin for 2 counts ×4")
    and, where fewer fit, how many ("Only 2 fit before the end of the show"). With Step on
    (UI-34) the playhead ends after the last one. A lasting word with "x4" isn't written, and
    the box says why ("Only a toss or a spin repeats"). An entry with "x" always adds at the
    playhead; it never changes the picked cue (_lead default_).
  - **Step.** Repeat by the handle, the button or the command leaves the playhead where it is,
    Step on or off: the cue stays picked, so it can be repeated further (_lead default_).
  - **How.** `cues/cueRepeat.ts` is the rule (`repeatRoom`, `planCueRepeat`,
    `planCuesRepeat`), pure and unit-tested; `useCueCommands` (`repeatRoom`, `repeat`,
    `planEntry`, `enterTyped`) and the `cueRepeat` action call it; `EquipmentLane.tsx` drew
    the handle and the outlines (gone with UI-39), `CueSettings.tsx` (`Repeat`) the control, `cueText.ts` reads
    "x4". `cue-repeat.spec.mts` holds it to these rules.

- **UI-38: The Toss tool, and tosses as arcs (project owner, 2026-12-26).** From the same
  request as UI-37. A toss is two moments, the release and the catch, and the lane is where
  both can be pointed at: with the **Toss** tool on, a drag along the Position lane from the
  release count to the catch count writes the toss. The design details are _lead defaults_.
  No schema, migration, file format or core type change. **Replaced in part by UI-39**: "The
  drag", "The lane shows while the tool is on", "A toss draws as an arc", "Rows by what is
  held" and the drag half of "Tablet" are gone. The chip, Rotations, "After a toss",
  "Without dragging" (Enter and Toss here), "Typed" and "Add selected reaches who the cue
  fits" stand: the tool is now what arms Enter and shows Rotations and Toss here.
  **Replaced by UI-40**: the Toss tool, its chip, the 1× | 2× switch, Toss here, Enter and
  the key T are gone. A toss is added as anything else is (mark the counts, pick Toss) and
  its rotations are a number on its settings line. "Add selected reaches who the cue fits"
  and the lead-in's limit stand.
  - **The chip.** **Toss** sits beside Step in the Position tab, with an arc icon, while
    someone the tab is about holds a flag, a rifle or a sabre on the playhead's count (and
    for as long as the tool is on). It is a mode as Step is: pressed while on, pressed again
    or Escape to leave, not saved. Its command is **Toss tool** in ⌘K, and its key is T
    (_lead default_: free on the field; Tap tempo's T is the tempo tools' own).
  - **The drag.** While the tool is on, in Animate, paused, with someone selected, the
    selection's row in the Position lane takes a press: down on the release count, dragged
    to the catch count, let go. One undo step writes a toss for everyone selected who holds
    something to toss **on the release count**, each group its own single toss (flag, rifle,
    sabre), for the counts dragged, never fewer than one. A click with no drag writes the
    library's length (two counts). Dragged from the catch back to the release reads the
    same. The catch can't pass the end of the show. While dragging, a dashed arc and a label
    show what will be written: "Release 5 · catch 7 · 2 counts" (the page's counts; each
    with its page where the drag crosses a page line). Where nobody selected can toss on
    that count the label says so and nothing is written. Escape gives up the drag and keeps
    the tool. The drag never moves the playhead and never starts a selection box.
  - **The lane shows while the tool is on**, with no Position cue in the show yet or hidden
    in the Lanes menu, since the drag needs its row; an empty lane says what the row takes
    ("Drag from the release count to the catch count").
  - **Rotations.** While the tool is on the settings line has **Rotations** (1× or 2×) when a
    selected group has a double (rifles). On 2× those groups toss their double and the
    others their single. Rotations are chosen, never read from how long the toss is. Beside a
    picked cue's settings the mouse toolbar keeps only the switch, so the row still fits at
    1100 px.
  - **After a toss.** The cues it made are picked (all of them, where it made one per group,
    so a length, Repeat or the trash is for the whole toss), and the tool stays on. With Step
    on (UI-34) nothing stays picked and the playhead moves to the catch, so the next toss
    starts there.
  - **Without dragging.** Enter, with the focus not in a text box, writes a toss of the
    library's length on the playhead's count; **Toss here** in the settings line does the
    same, which is how a tablet does it. The command is **Toss at playhead**.
  - **Typed.** "toss" is every selected group's toss (UI-36, amended). The Toss tool need not
    be on.
  - **A toss draws as an arc.** Every toss cue in the Position lane (not a drop spin, which
    keeps its bar): a filled dot on the release count, a curve up to the top of the row, an
    open ring on the catch count, in the color the bar had, with the library's short name
    ("1×", "2×") under the curve where there is room. It is still the cue's bar: the whole
    box picks it, it has the picked outline, it drags to move, its catch end drags the
    length, a cue that can't play as written is dimmed with its reason, and the tooltip,
    the menu and the Repeat handle are the bar's. Bands where bars don't fit (UI-33) are
    unchanged.
  - **Add selected reaches who the cue fits.** On a Position cue, Add selected adds only the
    selected performers its value fits on its count (the ones holding a rifle, for a rifle
    toss). When none of them do it is greyed out and says "Nobody selected holds what this
    is for". Before, it added everyone selected and the compile dropped the ones it didn't
    fit.
  - **Rows by what is held** (_lead default_). A toss for flags and rifles together is two
    cues for hand-picked performers, which unfolded as two rows both named "Hand-picked". In
    the Position and Posture lanes the cues for hand-picked performers who all hold the same
    thing on their cue's count now share rows of their own, one thing to a row, named by it
    and how many they are, as that group's chip is: **Flag 12**, **Rifle 4**. The rows come
    in the Position tab's order (horns, drums, flag, rifle, sabre), after the sections and
    saved groups. The number is everyone the row's cues are for; where its cues are for
    different performers each bar still says whose it is. The name selects them. A cue whose
    performers hold different things, or nothing, stays on a row named "Hand-picked", after
    the others. This goes before UI-33's rule for a hand-picked row that is one set of
    performers' own, which still names the rows it leaves. Each thing held packs its own
    cues, so a lane has at most as many more rows as there are things held (four more).
    The Equipment, Facing and Visible lanes are unchanged.
  - **Tablet.** The chip is in the Position panel at a finger's size, a finger's drag along
    the row writes the toss, and Toss here is how it is done without a keyboard. A finger on
    the playhead's line takes the playhead, as everywhere on the timeline: press beside it.
    The row is 24 px tall and drawn no taller, with a finger's height (44 px) to press: ten
    px above and below it a press on bare lane is the row's. A bar, a row's name or a button
    there keeps its own press, and where another target's hit area reaches the same spot
    (the playhead's, a picked cue's edges) the nearer one has it, as everywhere on the
    timeline (`pickTouchTarget`).
  - **How.** `cues/cueToss.ts` is the rule (`tossGroupsAt`, `planToss`), pure and
    unit-tested, with `isTossValue` and `leadRoom` in `cues/libraryCues.ts`;
    `cues/cueTossStore.ts` holds the mode and `cues/TossToolKeys.ts` its Enter and Escape;
    `useCueCommands` (`tossGroups`, `tossAt`, `addable`) and the `cueTossTool`,
    `cueTossAtPlayhead` and `cueTossDouble` actions call them; `EquipmentLane.tsx` took the
    drag and drew the arcs (`TossArc`), `CueTab.tsx` the chip and its settings. The rows by
    what is held were `kindRows`' `byHeld` with `sharedCarry` (`cues/libraryCues.ts`); the
    settings line's limit is `CueCommands.leadRoom`. `cue-toss.spec.mts` holds it to these
    rules.

- **UI-39: A cue lane is fixed rows about people, each the shortest true description (project
  owner, 2026-12-30).** Owner: "right now we just put +41 when we have people selected and that
  isn't good enough ... we need to be able to see what is happening", and, for a show of 250
  with thousands of cues, rows that are "readable and understandable but not overwhelming",
  with "a way to see a specific section or specific people's exact moves and cues throughout".
  The Position, Posture, Equipment and Visible lanes are drawn again from the start; the
  Facing lane is as it was (UI-31, UI-33). The rows no longer follow the cues (a row per set
  of performers a cue was made for): they are about people, the same rows in every lane, and
  each row draws the shortest description that is still true of its people, "the way you'd
  say it out loud". This replaces the rows of UI-30, the bands and the eight-row cap of UI-33
  in these four lanes, the rows by what is held of UI-38, and the lane halves of UI-37 and
  UI-38; each says so where it applies. The details are _lead defaults_ from a mockup the
  owner approved. No schema, migration, file format, IPC or core type change: everything here
  is worked out from the compiled cues for display.
  - **The rows.** The lane whose tab is open shows a row per **family** (Woodwind, Brass,
    Battery, Color Guard, in the app's order), each with an arrow that opens it into a row per
    **section**; a family with one section in the show is that section's row. Under them a
    **Groups** row opens into a row per saved group. There is never a row per person, never a
    row made for a cue, no "+N more" and no cap: a show of 250 in 13 sections is 4 family rows
    and Groups, and at most 13 section rows and the saved groups more. A row's name has its
    head count ("Brass 112"). Whoever takes no cue of the lane's kind is left out, and with
    them any row left empty.
  - **Open and closed.** The families start open while the family and section rows together
    are ten or fewer (`OPEN_ROWS_MAX`), so a small band starts as its sections and a big one
    as its families. Groups starts closed. What the user opens or closes is remembered for the
    session (`CueRowsStore`), the same in every lane, and not saved.
  - **The selection.** While performers are selected a **Selected** row is pinned above the
    others ("Selected 3"), about exactly them. When the selection is exactly one of the rows
    shown, that row is marked instead (its name in the accent color) and there is no pinned
    row; if it is out of sight in a scrolled lane the rows scroll to it. A row that holds some
    of the selection says how many, quietly, after its name: a small dot and "3". A click on a
    row's name opens the exact-moves list about it (below; _UI-41: the name now selects the
    row's performers_); the arrow opens and closes it,
    and so does the name of a row that is open, which draws nothing of its own.
  - **A lane whose tab isn't open is one row**: the selected performers if any are, else
    everyone. With performers selected the lane's name is followed by a dot and how many of
    them the row is about, with their name as its tooltip.
  - **The names have a column of their own.** In Animate, while a value lane shows, the
    timeline keeps 104 px left of the first count (`TimelineBand.gutter`, `NAMES_WIDTH`) for
    the rows' names, so a name never covers a block and the shortening rules of UI-31 aren't
    needed here. Write has no such column, so the same count is 104 px further left there.
  - **More rows than fit scroll inside the lane.** The rows area shows three rows (26 px
    each) in a short window, one more for every 60 px of window height past 700, and eight at
    most (`rowsRoom`), so the field keeps its room; past that the rows scroll by the wheel, a
    drag on the names, or the bar at the right. Only the rows in sight are drawn.
  - **What a row draws: two layers.** What its people **hold** (a lasting value: an
    instrument's position, a posture, what they carry, hidden) is underneath and pale; what
    they **do** (a toss, a spin: a cue with a length) is on top, solid and set in 3 px. The
    kind's own default draws nothing, so a row of people at rest is empty.
  - **The shortest true description**, in this order, for each stretch of the row:
    - **Everyone together**: one block with the value's name ("Sticks in").
    - **All but a few**: the block, with the few as a thin strip along its bottom ("Sticks
      in, all but S3 (Sticks down)"; where that doesn't fit, "Sticks in · all but 1", so the
      exception is never dropped before the name is).
    - **Two or three groups**: stacked bands, each saying who ("T1–6 · Horns up").
    - **A ripple** (the same move, each person or group a fixed number of counts after the
      last): one slanted block with a mark at each step ("Toss ripple"; said in full "Toss,
      passed down the line every 2 counts"). A ripple of moves is a thin slanted streak, so it
      sits on a faint tint its whole length.
    - **A phrase ripple** (a canon: the same run of moves passed along): slanted, showing the
      phrase's moves in their colors.
    - **A repeat** (the same move back to back): the move once, on a tint as long as the
      repeats, with a mark at each start and "×4".
    - **Parts**: up to three (`MAX_PART_BANDS`) stacked, each its own description in
      miniature ("3 parts").
    - **Many**: more than that is one striped block that says how many ("12 different
      parts"). Opening the row's family, or the list, is how to see them.
  - **Marks.** A cue that sends a row's people back to the default is a small outlined mark
    on its count ("Back to Horns up"), and a cue that changes nothing for the row (it sets
    what they already hold) is a thin mark on its count, so both can still be seen and
    picked. There is no mark under a move: the move is drawn over that count and takes its
    clicks, and the list has the cue.
  - **One wording.** A block's label, its tooltip, its accessible name, the list's lines and
    the list's header all come from one pure function (`describe` in `cues/rows/words.ts`),
    through the app's translations. The label is drawn whole or not at all, with shorter
    forms where the full one doesn't fit ("Toss ripple", "Ripple", nothing). A held block
    with moves drawn over it has its label in the clear stretches between them, never under
    one, and at most one for each 240 px of the lane (`LABEL_EVERY`), so a long block still
    says what it is wherever the view is. On a bright solid block (yellow, green) the label is
    dark in the dark theme too (`LANE_SOLID`). The tooltip and
    accessible name always say it all, with whose row and where: "Snare 6: Sticks in, passed
    down the line every count. Page 2, counts 1–6." A block that lasts to the end of the show
    reads "From Page 1 count 8 on", or "The whole show". Counts read as the timeline's own
    readout says them.
  - **Home.** The kind's default is named only where it has to be (a cue's mark, the few in
    "all but", a group among groups): "Back to" and the default's name, or "Back to their
    usual" where their defaults differ (each section's own carry).
  - **Only what is in view is drawn**, as in UI-33. Blocks too narrow to tell apart at the
    zoom (three or more under 5 px) are one striped block with how many.
  - **Nothing is worked out for the playhead.** A lane consolidates when the cues, the
    roster, the selection or its open rows change, and after an edit only the rows holding
    someone whose cues changed; playing and moving the playhead consolidate nothing and draw
    no row again.
  - **The whole-show map.** Above the open lane's rows: one line per row shown (3 px, and
    thinner where the rows would make the map taller than 4 px for each row of room), one cell
    per page, in the accent color, stronger where more happens (together, in groups, a
    ripple or many parts). It always spans the whole show, whatever the zoom. A box marks the
    counts the timeline has in view and a tick the playhead. A click or a drag on the map
    moves the view there; it never moves the playhead.
  - **The exact-moves list.** The open lane's header has a **Rows | List** switch. The list
    takes the place of the map and the rows, across the timeline's width and over its
    playhead line, until Rows is chosen again: one line per move, under a heading per page
    ("Page 12"), each with its counts, what it is and who does it. It is two rows taller than
    the rows it replaces. It opens about the whole row from the row's name, and from a ripple, a
    phrase ripple, a repeat, parts or many, scrolled to that block, with a header saying what
    the block is and where, and **Pick all N cues**, which picks the cues behind it.
    - A repeat is one line per time. A ripple, a phrase ripple or many parts is one line for
      the whole, then each move it is made of, set in under it. The step that ends a held
      ripple (the last people joining, which the block after it owns) is listed under the
      ripple too, and "Pick all" counts its cue.
    - A **find box** takes a drill number, a run ("F1-6"), a section or a saved group, from
      anywhere in the show; people outside the row are listed as their own. A click on a
      line's who narrows the list to them. The list stays on the same count while who it is
      about changes. Narrowed to some of a block's people, the header drops the block's words
      and "Pick all", which spoke for all of them; when the find box names no one the list
      says so and keeps the title it had.
    - **One person's list** covers all five kinds, each line saying which.
    - A click on a line moves the playhead to its count and picks its cue. **Select them**
      selects who the list is about.
    - The lines are virtualized: a list of thousands draws the few in sight.
  - **Clicking a block.** A block that is one cue, or cues made together for everyone in it,
    picks as a cue's bar always did: the toolbar's settings line, the cue's menu, Only | All
    (UI-30), stepping with `,` and `.`, drag to move and the edges to change a length or a
    lead-in are all as before. Any other block opens the list at itself, and its tooltip says
    so ("Click for the exact moves"). A double-click on any block opens the list. A block
    that holds the picked cue without being it shows a ring.
  - **What went with the old rows.** Rows per cue's performers, "Hand-picked" rows, quiet
    bars and marks under the one row (UI-30); busy bands, their zoom-in click and the "+N
    more" row in these four lanes (UI-33; Facing keeps its own); Repeat's handle beside the
    picked bar (UI-37: Times, the Repeat button, Repeat cue… and "x4" stay); the Toss tool's
    drag along the lane, its dashed arc, tosses drawn as arcs and the rows by what is held
    (UI-38: the chip, Rotations, Toss here, Enter and "toss" stay, and the lane no longer
    shows just because the tool is on).
  - **Tablet.** The same rows, map and list. The arrows, the names, the eye, the switch and
    the scroll bar have 44 px to press; the list's lines are 44 px tall; a tap on a block
    does what a click does; a mark for a cue that changes nothing takes a press 18 px either
    side. The list is reached by the switch and by a tap on a row's name, never only by a
    double tap. _UI-41: a row's name now selects its performers; the list is reached by the
    switch._
  - **How.** `cues/consolidate/` is the rule for what a row says (`kindHistory`,
    `createConsolidator`, `consolidateRow`, `exactMoves`, `mapLevels`), pure and unit-tested;
    `cues/rows/` is the rows themselves (`rowTree.ts`), the wording (`words.ts`), the map's
    pages (`map.ts`), the list's lines (`list.ts`) and the hook that keeps a kind's history
    (`useKindHistory.ts`). `stores/CueRowsStore.ts` holds what is open and each lane's view.
    `timeline/cues/CueLanes.tsx` draws the four lanes, with `rows/RowBlocks.tsx` (a row's
    blocks), `rows/RowsMap.tsx`, `rows/MovesList.tsx`, `rows/useCueDrag.ts` (move, length and
    lead-in drags) and `rows/labelFit.ts`. `cues/kindRows.ts` keeps only what the Facing lane
    uses. `cue-rows.spec.mts`, `cue-dense.spec.mts` and `cue-big.spec.mts` hold it to these
    rules on a band of 48, on 6,144 cues and on a show of 250.

- **UI-40: Mark the counts, then pick what happens there (project owner, 2026-12-30).** Owner:
  "step is confusing... that UI doesn't make sense to me and is really hard to learn. I think
  the toss stuff is pretty complicated too", and "rifles should go up to a 10x toss that takes
  10 counts right? like how do we do that in the app now". Three ways of adding a move (the
  Step switch, the Toss tool, Repeat) become one rule: **drag across the counts on a row, then
  pick what happens there.** This replaces UI-34, the controls of UI-37 and UI-38; each says so
  where it applies. The details are _lead defaults_. No schema, migration, file format or IPC
  change. One additive change to the core cue library: a number setting can have a least and
  a most, and every toss has a number setting `rotations`.
  - **One toss, 1× to 10×.** Each thing that can be tossed has one **Toss**. How often it
    turns in the air is the cue's `rotations`: up to 10 for a rifle, 6 for a sabre, 4 for a
    flag. A toss is written as its thing's `toss1` value with `settings.rotations`. The old
    double (`rifle.toss2`) is no longer offered when adding; a cue that has it reads as a 2×
    toss, and turning its rotations rewrites it as the one toss.
  - **Rotations follow the counts until they are set by hand.** A new toss turns once a
    count: ten counts is a 10× for a rifle, and a 4× for a flag, which takes no more. While a
    toss's rotations are what its counts give, they follow when it is made longer or shorter
    (an edge drag, the counts' − and +). Once they are set to something else they stay. The
    rule is stateless: "if they matched before the change, they match after"
    (`followRotations`). _Replaced by UI-41: a toss's rotations are chosen when it is added
    and never change by themselves._
  - **Its name says it.** "Toss" for one rotation, "Toss 6×" for more, on the row's block, in
    the list, in the readout and in the menu. The tones are unchanged.
  - **Marking counts.** In the lane whose tab is open, a press on a row's bare space and a
    drag marks whole counts, outlined in the accent color and named as they grow ("Counts
    9–18 · 10 counts"); a click marks one count. On release the **add menu** opens at the
    marked counts, and the playhead moves to the first of them. The name over the outline is
    there only while dragging: once the menu is open its heading says the counts.
  - **Where a row is covered.** What a row's people hold (a pale block) covers most of a
    row, so a drag that starts on one that isn't picked marks counts too. A click on it
    picks it; once picked its body drags it, and a second click on it opens the add menu on
    the clicked count, which is how one count is marked where there is no bare space. A
    double-click still opens the list, so that second click only counts when it comes more
    than half a second after the pick. _Replaced by UI-41: a click on a held bar opens the
    add menu with the held cue as its first line; its start, mark and name pick it._ A toss or a spin (a solid block) always drags, as do
    every block's edges and lead-in handle. The map, the names, the list and scrolling are
    untouched. A lane with no cue yet shows its rows, so the first cue is added the same way.
  - **The add menu** has the palette's look. Its heading says who and which counts, with −
    and + that mark fewer or more. Under a filter box it lists what the row's people can do
    in this tab's kind on the first marked count: what fits what they hold. A row whose
    people hold different things (Color Guard: flags, rifles, sabres) gets one **Toss** line
    first, which writes each group its own toss in one step, then each group's values under
    its own heading. Each line says quietly what it would write ("10 counts", "over 4
    counts"), and a toss is named with the rotations it would get ("Toss 10×"). The arrow keys
    move through the lines, Enter picks, Escape closes the menu and lets go of the counts.
    The line in hand previews on the field.
  - **What a pick writes**, as one undo step, for the row's people (the Selected row is the
    selection). A toss or a spin lasts the marked counts. A held value (a position, a
    posture, a turn) changes over the marked counts and lands on the count after the last, so
    the marked counts are its lead-in; on one marked count it lands there with the value's own
    change, as a chip's does. Equipment is held for the marked counts, or until their next
    change when one count is marked. Hidden and shown start on the first marked count. A
    value is written only for the people it fits. The menu always adds: it never changes the
    picked cue. _Replaced in part by UI-41: marked counts are how long the value is held, for
    any value, never a lead-in; one count is lasting._
  - **The filter box reads what the Type box read.** "toss 6" is a toss for 6 counts (a 6×),
    "toss 6x" a toss of 6 rotations, "toss 6x 8" or "6x toss 8" 6 rotations over 8 counts,
    "down 4" Horns down over 4 counts, "rifle 8" a rifle for 8, "spin 2 x4" four spins back to
    back, "90 4" a turn to 90° over 4. Counts typed win over the counts marked.
  - **After adding**, the new cue is picked, and a toss or a spin shows a **+** just past its
    end. A click on the + opens the menu for the same people on the next stretch of the same
    length, with **Same again** as its first line. A drag on the + to the right writes the
    move again back to back, one for each length the pointer passes, as many as fit, with
    "×4" shown while it is dragged; releasing writes them in one undo step. The run stays
    picked and the + moves to its end.
  - **Changing is the picked cue's own line.** Picking a block shows, in the toolbar line:
    what it is, as a button whose menu changes it to another value that fits its people; its
    counts with − and +; for a toss, **Rotations** with − and + up to what its thing takes;
    the lead-in of a held value; Only | All; the menu button; delete. Dragging a block moves
    it and an edge changes its length, as before.
  - **The chips always add.** A chip sets the selection at the playhead, whatever is picked
    (the outlined "Change to" row of UI-30 is gone), and there is one Toss chip per thing
    held. **Add** in every cue tab (the key **A**, "Add cue…" in the palette) opens the add
    menu at the playhead's count for the selection, one count long; it takes the Type box's
    place. **Same again** is Mod+Shift+D. Mod+D (copy to the playhead), Alt+arrows, `,` and
    `.` are unchanged. The field's right-click entry for a cue tab opens the tab with its
    add menu open, where it used to put the cursor in the Type box.
  - **What is gone.** The Step switch and stepping; the Toss tool, its chip, Rotations 1× |
    2×, Toss here, Enter-to-toss and the key T; the Times field, the Repeat button and "Repeat
    cue…"; the Type box; chips that change the picked cue.
  - **Tablet.** A finger's drag along a row still scrolls the timeline, so counts are not
    marked by dragging there: a long press on a row's bare space opens the add menu for that
    count (its − and + mark more), and Add in the tab's panel opens it for the selection at
    the playhead. The menu's lines, its steppers, the + after a toss and the settings line's
    steppers are a finger's size (44 px). The filter box takes the keyboard only when tapped.
    The + stands clear of the block's end there, so the end handle's 44 px and the +'s don't
    overlap. The menu stays open when focus moves elsewhere (a long press ends with the
    browser focusing the timeline); a press outside it or Escape closes it.
  - **How.** `cues/tossRotations.ts` is the rotations rule and `cues/cueAdd.ts` what the menu
    lists and where a pick lands (`addEntries`, `typedEntries`, `addLanding`, `planAdd`);
    `cues/cueMark.ts` the counts a drag marks, which press marks, and the +'s rows and copies;
    all pure and unit-tested. `cues/cueAddStore.ts` holds the marked counts while the menu is
    open. `toolbar/cues/CueAddMenu.tsx` is the menu, `CueSettings.tsx` the picked cue's line
    (`ValueChanger`, `Rotations`), `timeline/cues/CueLanes.tsx` the marking, the outline and
    the +. `useCueCommands` (`add`, `revalue`, `setRotations`, `repeat`) writes them, and the
    `cueAdd` and `cueSameAgain` actions reach them. `cue-add.spec.mts` holds it to these
    rules.
  - **Fixed on the way: the list's pinned heading.** A page's heading pinned over the top
    of the exact-moves list stayed there until the last pixel of that page's last line had
    gone, lying over the next page's own heading, so for a stretch of scrolling a line read
    as being on the page before. The next heading now pushes the pinned one up and out as
    it arrives (`pinnedHeadings` in `cues/rows/list.ts`).

- **UI-41: Animate, simpler: one meaning for a drag, one toolbar line, one lane (project
  owner, 2026-12-31).** Owner, on the build through UI-40: "closer but still complex", and
  "go through individual user journeys with how someone will actually use this". Fourteen
  journeys were walked in the running app (all winds horns down and up again, trumpets down
  for two counts, a six from the rifles, one guard out of a toss, and so on); this rule is
  what they asked for. It replaces parts of UI-30, UI-31, UI-35, UI-36, UI-39 and UI-40, each
  marked where it is. The details are _lead defaults_; the calls the owner has not seen are
  listed at the end. No schema, migration, file format or IPC change, and nothing in the core
  package: a cue is still lasting or momentary (ADR 0015 D-2), and only what the app writes
  for a gesture changed. Write mode is unchanged.
  - **A drag is "for these counts". A click is "from here on".** In every value lane, dragging
    across counts on a row writes a cue that is held for exactly those counts, whatever the
    value: Horns down across counts 9 and 10 is down for those two counts, and what the
    people held before shows again after. It has no lead-in (it starts on the first count),
    so a value whose own change takes counts (a kneel) is stored with a snap. One clicked
    count writes a value that can last as lasting, with the value's own change; a toss or a
    spin takes its own counts there (a rifle's toss: two counts, 2×). Each line of the add
    menu says what it would write: "for 2 counts, then back", "from here on", "from here on,
    over 2 counts", "10 counts". Counts typed in the filter box follow the same rule ("down
    2" is down for two counts), and the heading, the stepper and the row's outline show the
    counts the pick would write, typed or marked. (UI-40 made the marked counts the lead-in
    of a lasting cue; that is gone.)
  - **What is held for counts says so.** Its block, its tooltip and its list line read
    "Horns down, then back"; a toss or a spin, which is over when it ends, keeps its plain
    name. The + after a picked cue ("Same again") stays for tosses and spins only.
  - **A toss's rotations never change by themselves.** They are chosen when the toss is
    added (one per count, up to what its thing takes) and stay when its counts change, by an
    edge drag or by − and +. Changing what a picked cue is never changes its counts either.
    `followRotations` is removed.
  - **A click on a row opens the add menu.** Anywhere on a row's track that is not a solid
    block (a toss, a spin, something held for counts) or a mark: bare space, or the pale bar
    of what the row holds. Where a held cue covers the click the menu's first line is that
    cue ("Horns down · since Page 1, count 8"), which picks it. A held bar's start, its
    mark and its first name pick it, and once picked its body drags it. The half-second rule
    of UI-40 is removed. (UI-43 adds: nothing on a block that is not picked drags it.)
  - **The menu and the clock agree.** Marking counts moves the playhead to the first of them
    and the start flag to the start of that count's page (`seekOnPage`), so the edit window
    never stretches back over earlier pages. The Add button, the + and a click on a list line
    go the same way.
  - **The toolbar line shows one thing at a time.** In a cue tab, exactly one of:
    - _Nothing selected, no cue picked:_ the **Add** button and one sentence ("Drag across
      counts on a row to add a move. Click a row's name to select its performers."). Add then
      opens the add menu for everyone at the playhead.
    - _Performers selected, no cue picked:_ who and where ("Color Guard 16 · Page 3, count
      15"; a row's own name when the selection is exactly a row), a chip for each thing they
      can do (its color dot kept; it adds at the playhead) and **More…** (the add menu, the
      key **A**). The head counts and the split select buttons of UI-35 are gone; chips that
      do not fit are left out and are in More…'s menu.
    - _A cue picked:_ only its line, the whole row. The value button; who and where ("Color
      Guard 16 · Page 3, counts 9–14"); then only what applies: **Counts** − N + for a cue
      held for counts, **Rotations** − N + for a toss, the lead-in of a lasting held value
      (**Over** N counts, "At once" at 0: "Snap" is gone), a turn's counts; how the value is
      set (Horns up's **Angle**, while the row is 1100 px or wider; always in the menu);
      Only | All ("Only G1" | "All 16"); **Take G1 out**; the menu button, the trash and the
      close button at the row's end. No chips and no Add button. Escape leaves the cue first,
      and clears the selection on the next press.
  - **Deleting a cue and taking people out of it are apart.** The trash always deletes the
    whole cue, whatever Only | All says. Taking the selected out is its own button in the
    line and its own entry in the menu, worded by who and what ("Take G1 out of this toss"),
    and the cue stays picked. (UI-31's trash that followed the switch is gone.)
    **Superseded by UI-43:** a subset edit could erase the whole cue this way, so the trash
    follows the switch again and the separate button is gone.
  - **The cue's menu converts.** "Hold from here on" makes a cue held for counts lasting;
    "Last 2 (4, 8) counts, then back" makes a lasting one momentary, and the line's Counts
    then adjusts it. A momentary held value has its lead-in here too ("Changes over": At
    once, 1, 2, 4 counts). A toss or a spin has neither, and a turn always lasts.
  - **Words.** A cue that sends people back to their default is named by the value that was
    picked ("Horns up") on its mark, its tooltip and its list line, never "Back to their
    usual"; where a row's people have different defaults and no cue named one, it reads
    "Their own" ("Their own instrument" for equipment). Empty hands are "No equipment"
    everywhere. The exact-moves list gives an explicit cue a line on its own count even
    when it changes nothing (it used to be listed under the start of the show).
  - **One lane on screen.** In Animate only the open tab's lane is drawn. The Lanes menu has
    a section **Keep in view** there, with a tick per other lane in the show; a kept lane
    draws as its one row beside the open one, until the app is closed (`CueRowsStore`, as the
    open rows are). Beside a lane with a names column the Facing lane has one too, with its
    name in it, so none of its diamonds is drawn left of the first count, at rest or
    scrolled. While no cue tab is open (the tablet's Select tab, in place of a cue tab)
    there is no lane to prefer: every shown lane draws as its one row, as before, and a tap
    on a lane's name opens its tab.
  - **The room goes back.** The open lane's rows take a row for each lane left out, in a
    window with height to spare (one per 60 px over 700; `rowsRoomWith`), so the timeline is
    no taller than it was at 1440×900; a short window gives the height to the field. The
    whole-show map is not drawn while the whole show is in view at the current zoom; when it
    is drawn it is in the text color at low strength, with its view box and playhead tick, so
    it does not read as a row of cues.
  - **Small windows.** Switching between Write and Animate fits the field to its new pane
    when the view was still at its fit; a view the user moved or zoomed is kept. The tool
    rail left of the field ends at the field's edge and scrolls inside itself.
  - **An Everyone row** at the top of the open lane ("Everyone 48"): everyone who takes the
    lane's kind of cue. It draws, marks and adds as any row, and is how one mark writes for
    the whole band. A show of one row has none. Working it out costs one more row in the
    consolidator, redone only when someone's cues change.
  - **A row's name selects its performers**, as a selection on the field would: a click
    replaces the selection, Shift (or the tablet's Add toggle) adds to it. It no longer opens
    the list. The arrow opens and closes a family. Rows | List opens the list about the
    selection, or about everyone with nobody selected, each time it is switched; a block that
    stands for many cues still opens it at itself. A selection that is exactly a row marks
    that row; any other pins the Selected row, whose own name opens the list about them.
  - **Fixed on the way.** The list's heading for the block it was opened from ("Pick its
    cue", "Pick all 4 cues") goes when the last cue behind it is deleted. The Groups row's
    accessible name says how many groups it opens into ("Groups 2", not "Groups 0"). The Add
    button's tooltip opens below it, clear of the toolbar's tabs.
  - **What is gone.** Marked counts as a lead-in; rotations that follow a toss's counts; the
    half-second second click; the head counts and select buttons on the chips; "Adds to…"
    beside Add; the chips' own "More" fold; the Lasts menu (Counts and the menu's two
    entries take its place); the trash that took the selection out on Only; the Angle
    control with no cue picked; a row's name opening the list; the other tabs' lanes under
    the open one.
  - **Tablet.** The three toolbar states are the same in the tab's panel (the sentence says
    to hold a row, or tap Add). A finger's drag along a row still scrolls the timeline, so
    counts are marked by a long press and the menu's − and +; a tap on a held bar opens the
    add menu with the held cue first, as a click does. Every control of the picked line, the
    Keep in view ticks and the rows' names are a finger's size (44 px).
  - **Lead's calls the owner has not seen.** (1) A one-count held value written "for 1
    count" is reached only by typing ("down 1"): one count clicked or stepped to is "from
    here on". (2) On a tablet a tap on a row's bare space still seeks, as everywhere on the
    timeline, while a tap on a held bar opens the add menu. (3) "Last N counts, then back"
    offers 2, 4 and 8; the lead-in choices in the menu are At once, 1, 2 and 4. (4) Chips
    that do not fit are left out instead of folded into a second menu. (5) Angle is hidden
    under 1100 px instead of wrapping. (6) Where defaults differ the row says "Their own"
    without listing the values. (7) The pin is a section of the Lanes menu, and a kept
    lane's saved show/hide choice is not touched. (8) The freed height goes to the rows only
    in a tall window. (9) The Everyone row is left out of a show of one row, and shows no
    "N selected" mark. (10) The Selected row's name still opens the list. (11) The map's
    quieter drawing uses the text color at 14%, 28% and 45%. (12) With the tablet's Select
    tab open, every shown lane draws as one row. (13) While a cue is picked the tab's line
    has no chips, so the kneel's "shows on holds" sentence is read once the cue is let go
    of. (14) A Visible cue can last counts and then give way, as any value can; its menu
    has the "Last N counts" entries. (15) A row's name selects the way the who panel does
    (`useSelectBy`), so it reaches performers who are hidden on the playhead's count; the
    add menu names the whole band "Everyone 48", as its row is named. (16) With several cues
    picked the picked line keeps its three-dot menu (UI-32 took it away): with the length
    select gone from the line, the menu is where several lasting cues are given counts, and
    its one-cue commands are greyed out and say why. (17) Beside lanes with a names column
    the Facing lane's name marks the selection as they do, a dot and how many ("Facing •16"),
    with the name in its tip and for a screen reader: "Facing · Color Guard 16" did not fit
    the column and was cut to "Facing · C… 16".
  - **How.** `cues/cueAdd.ts` (`AddHow`, `addLanding`, `planAdd`) and `cues/cueMark.ts`
    (`pressMarks`) are the drag and click rule; `stores/TimelineSelectionStore.ts`
    (`seekOnPage`) the edit window. `toolbar/cues/CueTab.tsx` is the three states,
    `CueSettings.tsx` the picked line (`Counts`, `Lead`, `Rotations`, `ChangeScope`),
    `CueValueSettings.tsx` with `cues/valueSettings.ts` the value's own settings,
    `timeline/cues/CueMenu.tsx` the conversions; `shortcuts/handlers/useCueActionHandlers.ts`
    words `cueRemoveSelected` and opens Add for everyone. `cues/rows/words.ts` (`heldName`,
    `moveName`) and `cues/consolidate/held.ts` (`HeldGroup.joined`) are the wording,
    `cues/rows/list.ts` (`onOwnCounts`) the list's own-count lines. `timeline/cueLaneDrawn.ts`
    decides which lanes draw, `timeline/cues/LanesMenu.tsx` has Keep in view,
    `cues/rows/rowTree.ts` the Everyone row and `rowsRoomWith`, `timeline/cues/CueLanes.tsx`
    the names that select and the map's hiding, `field/three/fieldNavigation.ts` the refit,
    `sidebar/Sidebar.tsx` the rail. `cue-add.spec.mts` and `cue-simple.spec.mts` hold it to
    these rules.
- **UI-43: Animate, polished: one way of naming counts, short blocks that say what they are,
  a field that stays whole (lead, 2027-01-01; not confirmed by the owner).** The owner said
  "Continue" after seeing UI-41 without answering its open questions, so **every line of this
  rule is a lead's or builder's call the owner has not confirmed**. No schema, migration,
  file format or IPC change, and no shortcut or action added or renamed (Delete's name
  follows the switch, and the Delete and Backspace keys reach it while a cue is picked).
  - **Counts are named the way the ruler numbers them.** The ruler numbers a count as the
    stretch that ends on its tick, and the edit window's line already worded its counts that
    way ("Editing Page 3, counts 5–10"). The cue side was one count behind ("Page 3, counts
    4–9" for the same span). Every value cue (position, posture, equipment, visible) is now
    worded by the ruler's counts it covers, from one function (`cues/countsWhere.ts`,
    `cueCountsWhere`, over the window line's own `rangeWhere`): the outline while dragging, the
    add menu's heading, the picked line, the block's tooltip and accessible name, "from … on",
    the list's page headings and the selected line's "who · where". With the start flag on a
    cue's first count and the playhead on its last, the window line and the cue's line say the
    same numbers, and one clicked count and a drag that starts on it name the same first
    count. A page's counts in the list are the counts written inside its box, so the show's
    first count is Page 1's count 1 and "Start of the show" no longer heads it.
    - _The playhead's readout still names a moment_ ("ct 4/16": four counts of the page are
      over). A cue written at the playhead starts on the next count, so the selected line
      reads "Page 3, count 5" there, and marking a cue's counts leaves the window on "counts
      1–4" in front of a cue on "counts 5–10".
    - _A facing change keeps the count its turn lands on_ (`useCountsWhere`'s `lands`): a
      turn is over at a moment, and its own lane, its drag tags and Move to count… were
      already worded that way. The Cameras lane and the notes for cues carried to another
      count when counts are deleted are moments too, and unchanged.
  - **A block too short for its name still says what it is.** Names draw whole or not at
    all, as before. A block with no name drawn shows its value's own icon, centered, where
    the library has one and there is room (12 px and air): Equipment's items (flag, rifle,
    sabre, each instrument; a show flag draws its picture). No abbreviation is made up, so a
    value with no icon (No equipment, and every Position, Posture and Visible value) is a
    plain bar. With a mouse such a block has the app's own tip at once ("Color Guard 16:
    Double swing flags, then back. Page 3, counts 1–2") in place of the slower native one;
    its accessible name is the same sentence. Picked, on both layouts, the toolbar's line
    names it first ("Double swing flags · Color Guard 16 · Page 3, counts 1–2"): that was
    already so. The field's icons and the blocks' read one table (`cues/equipmentIconOf.ts`).
  - **Selecting never leaves the field under the timeline.** A selection adds the Selected
    row, the timeline grows and the field's pane gets shorter. While the view is still at its
    fit, the field is fitted again to the new height, in both directions, so the whole field
    stays in its pane and the readout sits on the front sideline's strip, below the yard
    numbers (1440×900 and 1100×700). A view the person has panned or zoomed is left alone, as
    is any change of the panes they make themselves (dragging the divider, its keys, its
    double-click: UI-19) and any resize of the window. The fit waits until a press on the
    field is over and 550 ms have passed since it, so the second click of a double-click, or
    a shift-click on the next performer, is not aimed at a dot that has moved.
  - **Tablet: no Inspector in Animate.** The touch layout docks no Inspector in Animate, and
    there is nothing to open one with; Write and Preview on touch are as they were. What it
    held there: the selection's details (the Move pad, swap, the shape tools) are in the
    readout at the bottom of the field, which a tap opens, as on a computer; the page's
    counts, subset switch and notes are behind the page button in the playback row, as on a
    computer. **Arrange (align, distribute, rotate) has no home in Animate on touch**, as it
    has none in Animate on a computer: it is Write's Alignment tab.
  - **The + stands clear of names.** The + after a picked toss or spin stands on its rows'
    next counts. A block it stands on draws its name on the side of the + where it fits
    whole, and no name where neither side has room; the name has its block again when the
    cue is let go of. On a touch screen the + is a finger's reach past the cue's end, so at
    a far-out zoom the next block can be without its name while the cue is picked.
  - **The list's Select them selects everyone it is about**, those hidden on the playhead's
    count too (the field draws a selected hidden performer faint), and a notice says how
    many are hidden: "16 selected performers are hidden on this count. The field draws them
    faint while selected." A row's name selects the same way and says nothing.
  - **The add menu's filter is not focused on a touch screen**, as before: the on-screen
    keyboard would cover the menu and the rows. A tap in the box brings it up.
  - **Second list: a reviewer's walk on a real show** (`.scratch/animate-mode/journeys-astra/
report-2.md`; lead's calls, 2027-01-01, not confirmed by the owner). - **Nothing on a block that is not picked drags it.** A press on a block that is not
    picked (a toss, a spin, something held for counts), or on a held bar's name, start or
    mark, marks counts as bare row does: a drag across counts opens the add menu for them,
    and a press that does not move picks the cue. (A held bar's pale body was the row's own
    space already: UI-41.) Edges, lead-in grips and the move itself exist only on a picked
    block, with a mouse and with a finger. The walk's case: Everyone → Horns down at Home,
    then a drag over counts 8–39 on the filled row moved the Home cue 31 counts; it now
    opens the add menu for 8–39. On a closed lane's one row, which has no counts to mark, a
    press on a block that is not picked only picks it (_builder's call_). - **A click seeks to the count clicked, and nowhere else.** A click on a block picks it
    and puts the playhead on the count under the pointer, picked or not; it no longer goes
    to the cue's end (for a value held from a count on, that was the end of the show) and
    no click selects a cue's counts. So that the line still knows which cue is being
    changed, **a picked cue is the one being changed while the playhead is anywhere on its
    counts**, first to last (`editableCue`; it was its first and last count only), and the
    Only | All switch shows there (_builder's call_). - **The add menu's heading says what will happen, once.** Who, which counts, and what
    they go back to: "Brass 26 · Page 1 count 10 to Page 3 count 4 · then back to Horns
    up", "Color Guard 16 · Page 2, counts 9–12 · then back to what each had" where they
    differ, "… · until changed" for something set from a count on. What they go back to is
    what the show has for them on the count after, so a later cue shows there (brass whose
    horns were taken away and given back in between go back to "Horns up", not to the
    "Horns down" the counts were marked on). Where a value fits only some of the people the
    counts were marked for, its line says how many before anything is written ("Flag set ·
    12 of 16"). - **One choice of timing, in the heading: "From here on | For N counts, then back".** Set
    by how the counts were marked (a click is from here on, a drag is for its counts) and
    changeable there; N has − and +, a box to type in and 2, 4, 8, 16 to tap. Lines are
    then names, with the "N of M" above and "takes N counts" only where a value has its
    own. Typed entry is unchanged ("kneel 8"), and a typed line says in full what it
    writes. Facing keeps its own heading and stepper: a turn has no "then back".
    _Builder's calls:_ "For" after a single click starts on 8 counts, or what is left of
    the show; the numbers to tap always show and choose "For"; the menu is 344 px wide on a
    touch screen. - **The window line never runs past its background.** A window that passes through more
    than three sets says how many ("Editing Pages 4–27 · 23 sets") in place of naming
    each, and the whole sentence ("Editing Pages 4–27, through sets 4, 5, … 25 and 26") is
    on hover and on a click or tap of the count. Up to three sets are still named (_builder's call_). - **The empty line's sentence** is "Click a count to set a move from there on. Drag
    across counts for a move that ends. Click a row's name to select its performers." It
    fits whole at 1440×900 and 1100×700. A touch screen keeps its own sentence ("Press and
    hold a row to add a move, or tap Add. Tap a row's name to select its performers."),
    since a finger has no click to tell from a drag (_builder's call_). - **Delete follows Only | All, by one rule** (`cues/deleteReach.ts`). With **Only G1** on
    the trash is "Remove G1": G1 is taken out and the cue stays for the rest. With **All
    16** it is "Delete for all 16". It is plain "Delete cue" when the cue is for one
    performer, for exactly the selection, or nobody of it is selected, and "Delete 3 cues"
    with several picked. The separate "Take G1 out" button is gone from the line (the cue's
    menu keeps its entry). **Delete and Backspace are the trash** while a cue is picked:
    neither was bound before; they run the same command, and not while typing, with a menu
    open, or while a line's points are being clicked. _Builder's calls:_ with some of a
    cue's performers selected and the playhead off the cue there is no switch, and the
    trash then says "Delete for all 16" too; the keys are a listener of the picked cue,
    not a shortcut, because Backspace and Delete are already the shape tools' "remove last
    point". - **A selection that shares nobody with the picked cue lets go of it**, so the line
    shows what the new people can do. Only a change of selection does it: a cue picked
    while other people are selected stays picked, so its menu can still add them
    (_builder's call_). - **Subtract on a tablet takes a tapped performer out.** The touch pill's Subtract was a
    box and lasso choice only; a tap ran the plain click, which selected the tapped
    performer alone. It was Write's own tablet code from main (#1060), in the editor both
    modes share, and small, so it is fixed there: with Subtract on, a tap on a selected
    performer takes it (and its group or box, as a tap selects them) out, and a tap on one
    that is not selected changes nothing. The walk's "a finger box selected only the first
    dot" could not be reproduced: a finger drag that starts on a dot moves that dot, as a
    mouse drag does, and a box drawn from bare field selects all it covers. - **"Lasts" and "Takes" are two words for two numbers.** How long a move is there is
    **Lasts** ("Lasts − 8 + counts, then back"; a toss or spin "Lasts − 6 + counts"). How
    long the body needs to get there is **Takes** ("Takes − 2 + counts", "At once" at 0),
    for a lead-in and for a turn. The Takes label's tip says which counts those are, in
    the ruler's numbers ("Starts on Page 1, count 10, there on Page 1, count 12"): a
    lead-in ends on the cue's count, so it starts that many counts before it. The add menu,
    the picked line, the lane's menus and tips and the guide use the two words this way.
    _Left as they were:_ the menu entries "Last 2 (4, 8) counts, then back", which are
    commands. - **A toss says when it is caught; the + says where the next starts.** A picked toss's
    line ends "Catch on 10" (the count it lands on, in the ruler's numbers). The + after a
    picked toss or spin is named "Next on 11: add after this", and the menu it opens lists
    the moves that can follow at once first. _Builder's call:_ the two numbers are the
    ruler's, so a toss caught on 10 is followed on 11. - **Several identical moves in one block are said in words.** "2 tosses · 4 rotations
    each", then "2 tosses", in place of "Toss 4× ×2"; anything else "Spin · 4 times", then
    "4 times". The bare "×4" stays only for a block too short for any words, and for the
    live count while the + is dragged. The app's word stays **rotations** (the lead's
    example said "turns", which Facing owns here; one word to swap if the owner prefers). - **A block for some of a row says what before who.** Fullest first: "G9–16 · Spin",
    then "Spin · 8" (the move and how many do it), then "Spin", and the bare drill numbers
    only where nothing else fits; the tip says both. A block that stands for the whole row
    with only a few off the home value never shows the value alone. - **The map.** Hidden while the whole show is in view (UI-41). The lane is now exactly as
    tall as its map and rows (the "Groups" row, which the map has no line for, was counted
    into the map's height), and the timeline grows upward, so the rows stay where they are
    on screen when the map appears; they moved 3 px before. - **Not built, waiting for the owner:** a ripple or stagger command; selecting a passage
    of several moves to copy or delete; jumping to a show count with a "now" breakdown.
  - **Cleared out.** `idsWith` and `choiceKey` (`cues/whoHasWhat.ts`) were used only by
    their tests since UI-41 took the chips' head counts away, and are removed with them.
  - **Calls to confirm.** (1) Facing keeps the moment its turn lands on, so a facing change
    and a held value on the same tick are worded one count apart ("Page 2 count 8" and
    "From Page 2, count 9 on"). (2) The playhead's readout keeps naming the count reached.
    (3) Only Equipment has icons for short blocks. (4) The readout may sit on the front
    sideline's strip of a fitted field; only the yard numbers are kept clear. (5) A moved
    view is left alone, so there the timeline can still cover the field's front. (6) A
    window resized under a fitted view keeps its zoom, as before. (7) Arrange stays out of
    Animate on touch. (8) Select them tells about hidden performers with a notice; a row's
    name does not. (9) The filter stays unfocused on touch. From the second list: (10) a
    picked cue is being changed anywhere on its counts; (11) "rotations", not "turns";
    (12) "Catch on 10" and "Next on 11" in the ruler's numbers; (13) "For" after a click
    starts on 8 counts; (14) a selection change, and not a pick, lets go of a cue;
    (15) Delete and Backspace as a listener of the picked cue; (16) "×4" kept for the
    shortest blocks.
  - **How.** `cues/countsWhere.ts` and `cues/useCountsWhere.ts` are the wording, with
    `cues/rows/map.ts` (`pageSpans`) for the list; `cues/__test__/countsWhere.test.ts` pins
    one span through each. `timeline/cues/rows/RowBlocks.tsx` draws the icon and the tip and
    keeps names clear of the + (`clearOf`, `roomsBeside`). `field/three/fieldNavigation.ts`
    (`paneHeightChangedByItself`, `fitToNewHeight`) with `global/layoutResize.ts`
    (`layoutResizedByHand`) is the refit. `App.tsx`, `canvas/display/SelectionReadout.tsx`
    and `timeline/TimelineTouchTransport.tsx` are the tablet's homes. The scenarios in
    `cue-rows.spec.mts`, `cue-add.spec.mts`, `cue-tabs.spec.mts` and `cue-changes.spec.mts`
    hold it to these rules on both layouts. The second list: `timeline/cues/CueLanes.tsx`
    and `useCueDrag.ts` (the press rule), `cues/cueChoice.ts` (`editableCue`),
    `cues/deleteReach.ts`, `cues/cueAdd.ts` and `cues/cueAddStore.ts` (`markedSpot`,
    `addHow`), `toolbar/cues/CueAddMenu.tsx` and `CueSettings.tsx`, `cues/rows/words.ts`
    (`namedFirst`, the repeat's words), `timeline/TimelineIsolationBar.tsx` and
    `field/editor/fieldEditor.ts` (Subtract). `cue-safe.spec.mts` holds the safety rules:
    its first three scenarios failed before the fix on both layouts, and its long-window
    scenario failed against the banner as it was.

## Mapping the spec onto the view model

The reference `TimelineViewModel` becomes a derived view: an adapter builds it
from the stored tables and the resolver, and nothing in it is stored.

| View model                                   | Built from                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `beatCount`, `pages`, `measures`             | beats, pages and measures, as today                                                                                                                                                                                                                                                                        |
| Marcher track                                | one per spec timeline in which the marcher has an assignment. Clip range: the timeline's range (C-11); beats where the marcher has no assignment there are inactive (UI-1)                                                                                                                                 |
| Marcher track `legs`                         | the marcher's resolver spans (R-2) inside the clip: a hold span is `hold`; any other span is `move`                                                                                                                                                                                                        |
| Marcher track `activitySpans`                | active where the marcher's winning span belongs to an assignment in this timeline; inactive otherwise (UI-1)                                                                                                                                                                                               |
| Shape track                                  | one per spec timeline and shape used as a destination in it: the transitions whose `dest_shape_id` is that shape (a group move). Spec shapes have no time; the track shows the moves into them. Its clip is the timeline's range (C-11); converted legacy timelines can still split it at gaps until P9.10 |
| Shape track `activitySpans`                  | active where at least one member's winning span is in those transitions; inactive where all are stolen (UI-4)                                                                                                                                                                                              |
| `TimelineRangeChange {timelineId, range}`    | moves the whole spec timeline. Clips from the same timeline move together, so the UI highlights linked clips                                                                                                                                                                                               |
| `TimelineCreateTrackRequest {target, range}` | one edit: a new timeline over the range with one transition. For a marcher, a shapeless one-slot `direct` transition whose destination starts at the marcher's position at the range start; for a shape, a transition into it with the selected marchers assigned to slots                                 |

## What the timeline doesn't show

_Under UI-9, the inspector reads the playhead instead of the selected page's
end beat, and edits the selected timeline (P8.12, P8.15). It reads the playhead
since UI-14, and starts with a move's Move card. The text below describes what
was built before._

These belong in the inspector (P8.5), not the timeline:

- path style, bulge, waypoints, destination shape, `slot_count`, `order_mode`
  and slot casting;
- which moves take over from each assignment, and why ("starts later", "same start, shorter").
  There is no layer field: layers are derived (spec §6.2, D-18);
- diagnostics (§8.9 requires them). The timeline adds a warning badge on any
  clip whose range has a diagnostic; the inspector lists them. A shape track's
  badge counts all of its transitions' diagnostics; a marcher track's counts
  the ones about that marcher. A transition-wide one (such as `D-VACANT`) of a
  transition without a shape shows once, on the first shown marcher track
  assigned to it. The badge's tooltip lists them.
  **Removed 2026-10-19** (owner, #319): no diagnostics badge on clips and no
  diagnostics in the inspector or Show checks; they are engine internals a
  designer can't act on. The resolver still reports them for tests.

**Removed 2026-10-19** (owner, #319): the inspector's Timeline section, its transition, slot and shape editors included, is gone; the paragraphs below are history.

**Where they are (P8.5).** The inspector's Timeline section
(`TimelineInspectorSection`, timeline mode only) explains each selected marcher
(up to 10) at the selected page's end beat from `explain`: span kind with a
plain-language note, its beats, the transition and the spec timeline it belongs
to, which move it is following there and why (spec §6.2), slot, progress, origin (home, or the end of the
previous span), path style, bulge, waypoints, destination, and for
follow-the-leader spans the member order place, order source and target. It
then lists that marcher's diagnostics, and below it every diagnostic of the
show by transition. Errors are worded by `timelineErrorMessages.ts` (P8.6).

**Editing a transition (P8.3).** Below the explanations, the section has an
editor (`TimelineTransitionEditor`) for the move that brought each selected
marcher to the page: the transition of the span that ends at the beat, or the
one the beat falls inside. Spans are half-open, so a move that starts at the
beat (the next page's) isn't offered, and a marcher that held through the page
offers nothing. It edits:

- the path style. Follow the leader is disabled, with the reason, without a
  destination shape (I-T5) or with a block (I-T3). A new arc starts at bulge
  0.25, and a new follow-the-leader with no waypoints;
- the bulge, by slider or number, clamped to ±½ with a note that larger arcs
  aren't supported (D-15);
- the follow-the-leader waypoints: add (at the last one), remove, reorder, and
  numeric x and y. Picking them on the canvas is a follow-up;
- the order mode, with a one-line note on what each does (R-12);
- the destination: a shape from the list, or individual points. Switching to
  points copies the shape's slot samples (R-13), so nobody moves until a point
  is changed (D-16, Q-14). Individual points are disabled for follow the leader.
  The picker disables, with the reason, a block for follow the leader (E-T3)
  and a block with fewer cells than slots (E-T4);
- the slot count, from the highest assigned slot + 1 (the note names the slot)
  to 10000 (I-N2). A shapeless transition's new slots start at its last point.

Each change is one undoable edit through the transition db-functions, a change
that writes nothing is skipped (a number field commits only changed text), and
a refusal is a toast with its P8.6 message. After an edit, the controls stay
disabled until the inspector shows the edited transition, so a quick second
edit is never planned from the old one.
Clip and track selections in the timeline don't drive the editor yet.

**Casting and layers (P8.4).** Below each transition's editor,
`TimelineAssignmentsEditor` lists its slots: every member by drill number, and
the first 16 vacant slots (the rest are counted), with a warning line that
sums up the vacant slots as ranges, such as "0–9, 12, … (+N)" (D-13,
`D-VACANT`). For each member it edits:

- the slot, typed as a number: a vacant slot is taken, and an occupied one is
  traded with its marcher (both rows are deleted and inserted again, so no
  moment has two marchers in one slot);
- the first and end beats, inside the transition (E-A1);
- removal, which leaves the slot vacant.

Each member says where it's stolen: the beats where another move takes over,
by which transition, and why ("starts later", "same start, shorter"; spec
§6.2), the inspector's counterpart of UI-1's dashed spans. P8.4's layer field
is removed (project owner, 2026-10-16): no layer is typed anywhere.
Two actions cast (UI-7): **Cast selected marchers** puts the selected marchers
who aren't in the transition into its vacant slots (nearest, or lowest for
follow the leader), and a note names the moves the cast steals beats from;
**Recast by nearest slot** re-picks every member's slot. Each is disabled, with
the reason, when nothing is selected, everyone selected is in already, there
are too few vacant slots (raise the slot count first), the transition is
empty, it is follow the leader (recast only), or nearest-slot casting would
solve more than 500 slots (the solve is cubic; 500 take about 30 ms). Edits
follow the transition editor's rules: one undoable edit each, and refusals as
toasts. After an edit, the controls stay disabled until the inspector shows a
target built from a newer store version than the edit was planned from; a
target rebuilt from the same rows (scrubbing, playback) doesn't count.

**Shapes (P8.2), removed 2026-10-19 (#319).** Below the transitions, `TimelineShapesEditor` draws and
edits the show's spec shapes (`line`, `freehand`, `circle`, `box`, `block`,
spec 5.2) in absolute field coordinates (D-5). It shows whether a page is
selected or not.

- **New shape:** pick a kind, then **New shape**. It is drawn through the
  selected marchers where they stand at the selected page's end beat (homes
  with no page): a line between the two farthest apart, a freehand path
  through all of them in selection order, a circle about their middle through
  the first (its radius is the first marcher's distance from the middle), a
  box around them, or a block with a cell for each of them over the box
  around them. With nobody selected it is 16 steps across at the field's
  middle; marchers on one spot get a shape that size around them. If marchers
  are selected but none of them is in the timeline, it is refused with a
  message rather than drawn somewhere else. The new
  shape is picked for editing.
- **Editing:** pick a shape (by name, or "Shape N", and kind). It edits the
  name (empty clears it); the kind; and the geometry for that kind: a line's
  two ends, a freehand path's points (add, remove, reorder, at least two), a
  circle's center, radius, start angle in degrees and direction (field
  coordinates, from +x toward +y), a box's origin, width and height, and a
  block's origin, rows, columns and spacing. It names the transitions that use
  the shape, since a change moves every marcher heading to it.
- **Changing the kind** redraws the shape in the area the old one covered: a
  line becomes a freehand path through its two ends, a freehand path becomes
  a line between its two points farthest apart, a box or circle becomes an
  open freehand path along its outline, and anything else fills the old
  shape's bounds. The path is open because freehand slots run from the first
  point to the last (R-13): a path that ended where it started would put the
  first and last slots on one spot. A new block gets a cell for every slot of
  every transition using the shape (I-T4), and at least 4 × 4. The slots of
  the transitions using the shape are spread over the new one, so their
  marchers end in new places, and the editor says so when the shape is in
  use.
- **Keeping transitions valid:** what the editor picks keeps them valid (the
  new block's cells). What the database would refuse is disabled with the
  reason: becoming a block while a follow-the-leader move ends in the shape
  (I-T3), and deleting a shape a transition uses (I-D1; the delete itself refuses
  it with a message that names the transitions, with the foreign key as the
  backstop). The block's rows and
  columns show the places it must hold and for which transition, but a smaller
  grid is sent as typed, and the database refuses it (E-T3/E-T4) with the
  P8.6 message. Bad geometry (E-S1) is refused before anything is written.

Each change is one undoable edit through `createTimelineShape`,
`updateTimelineShape` or `deleteTimelineShape`, a change that writes nothing
is skipped, and the controls wait for shapes read at a newer store version
after an edit (P8.4's guard).

**Shapes on the canvas (P7.11).** The shape picked in the editor is drawn on
the field: its outline, a block's cells, and handles. Round handles reshape
it: a line's or freehand path's points, a circle's rim (its radius and start
angle), a box's origin and far corner (the other corner stays put), and a
block's last cell (its spacing). The square handle moves the whole shape (a
circle's center, a block's origin). A drag redraws the shape on every mouse
move and writes nothing; letting go commits one geometry edit through the
editor, with the same guard, refusals and undo as a typed change. Until that
edit settles the shape stays as dragged and takes no drags; then it is drawn
from the editor's rows, so a refused drag snaps back. A release that saves
nothing snaps back at once: a press too short and small to be a drag (the
canvas's own click threshold), a drag cancelled with Escape, a drag that
leaves the shape as stored, and a drag released while another shape change
is still being saved (which says so). While a shape is picked its handles
sit above the marchers, so a marcher under a handle can't be pressed there;
pick no shape to reach it. Move handles sit above the other handles, so a
shape whose handles meet can still be moved. Pressing a handle doesn't
change which marchers are selected, and a selection box never picks up a
handle. The picker waits while an edit is being saved. Nothing is drawn in
page mode, before the resolver is ready, or while playing.

Page mode's own shape tools stay page mode's. In timeline mode page shapes
(`shape_pages`) aren't drawn or read, and their writers (create, edit, delete,
copy to another page) refuse with a message, because they write page
positions the timeline doesn't use. The line tool's **Create Shape** is
disabled with the reason; **Apply coordinates** still moves the marchers
onto the line (P7.2). There are no shape locks: moving a marcher whose slot
is in a shape-backed transition switches that transition to individual
points (P7.2).

## Porting notes

- The components depend on 0.2's frame-clock store
  (`apps/desktop/src/services/clock/frame-clock.ts`), React, a 2D canvas for
  the grid and waveform, `clsx`, `@phosphor-icons/react` and Tailwind tokens.
  The frame clock comes over in Phase 5 (P5.9).
- The waveform comes from a context that only Storybook sets today; wire it to
  the audio player.
- `legs` keep their `move`/`hold` texture but aren't drawn.
- Not in the reference and not needed for the first port: clip edge resizing
  (a timeline range edit, U-Q2), wheel zoom and multi-select.

## Open UI questions

- **U-Q1:** which tracks show by default. Decided: UI-3.
- **U-Q2:** what resizing a clip edge means. Decided (C-11, P8.10): a range
  edit of the clip's whole timeline. The timeline and every transition in it
  move together, and assignments anchored at the moved edge follow (R-E1).
- **U-Q3:** how layers show on the timeline, if at all (spec Q-8). Decided
  (project owner, 2026-10-16): never as numbers. Clips stack by who plays, and
  the counts a move loses are drawn faded (spec §6.2, D-18).
- **U-Q4:** the shape track's activity rule. Decided: UI-4.
- **U-Q5:** the rest of UI-9. Decided (2026-10-01): per-page data follows the
  page that keeps its flag (UI-9 **+**); timelines track flags that move;
  removing marchers never deletes a timeline; new marchers join every stored
  timeline; editing off the timeline's end is refused for now. Open:
  - where removing a marcher from a timeline lives (inspector, right-click,
    or both).

  TODO (project owner, 2026-10-01; not now):
  - how a selected marcher's spans (UI-1) show inside a timeline's one track;
  - ~~appending pages past the last flag~~ (decided, owner 2026-10-12: a
    page ending at the playhead, Basic and Expert, and adding a page never
    adds beats, measures or tempo for now; UI-9 **+**);
  - ~~whether clicking a clip selects its timeline~~ (yes: UI-12);
  - editing anywhere in the selected timeline, not only at its end (the
    temporary refusal in UI-9).

- **Backlog (project owner, 2026-10-01).** Not in the current phase:
  - Beat editing under UI-9: beat insert and delete (P7.5), clip shifts and
    range edits can make two timelines share a range or partly overlap,
    which UI-9 refuses only when adding marchers.
  - Adding marchers over a range that already holds a non-linear move (arc,
    follow the leader) or one of the marcher's steals: the new `direct` row
    is a chord, so it changes the path there.
  - Moving marchers between timelines ("Move to timeline", or add then
    remove, where order matters).
  - Undo's selection (replacing P7.13's page jump; until then undo moves only
    the playhead, UI-9 Page-relative tools). Undoing a clip move leaves the
    selection on the moved range, which then resolves to nothing, so everyone
    is dimmed until the user selects again.
  - The ripple's holds (`timelineRipple.ts` `addHoldingMoves`) group by layer
    into one timeline, so a marcher with moves on two layers ending at a new
    page can get two transitions in one timeline.
  - Clearing a marcher's dimming while the line or lasso tool has every marcher
    switched off makes it selectable mid-tool (`CanvasMarcher.setTimelineDimmed`).
  - Ctrl+click is ignored on the timeline on every platform, not only macOS.
  - Deleting or renaming a page's moves (a page timeline has no clip or Move card). UI-14.
  - A one-time hint for Ctrl+drag (Cmd+drag on macOS) after the first plain scrub on empty
    timeline: "Ctrl+drag to mark a range" (project owner, 2026-10-05: not yet). UI-12.
  - Start flag behavior (project owner, 2026-10-04: "a longer conversation",
    out of scope for now). The flag is the base of every edit; open is when,
    if ever, it moves on its own. Today a pinned flag survives navigation
    (UI-10 _lead default_; since UI-12, until unpinned), so a forgotten pin can turn a drag into a move
    straight through several pages
    (research/ownership/10-cross-page-windows.md §4.3, VALIDATION V-22). An unpinned flag no
    longer chases the playhead page by page: since the UI-12 review it moves once, when a scrub,
    page-box drag or run of arrow keys ends, and when a play-on run is paused (V-36).
