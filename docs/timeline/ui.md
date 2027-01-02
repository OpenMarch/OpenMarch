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
    right-click menu (endless-counts.md EC-10, EC-16).
    **+ after the last page (2026-12-29, lead default, OpenMarch#1315).** People coming from 0.1 took
    the missing plus button to mean that adding a set was gone, so a round **+** is always on an
    editable timeline, in Basic and Expert. One click adds a page as long as the last one (the file's
    "Default new page counts" while there is only home), wherever the playhead is. It is
    `timelineAddPageAfterLast`, unbound, also in ⌘K, and saves through the same edit as **Create page
    at playhead**: one undo step, and the new page is selected. It sits in the page row right after
    the last flag. Where that spot is off screen, or under the **Playhead** chip, it sits at the
    timeline's right edge, just under the page row, so it never covers a page's label, flag or
    grip. It is the right edge scrolled past the last page too: Lanes has the bottom-left corner,
    which in Basic's short pane reaches up to that row. A double-click (a second click within
    300 ms) or a held key adds one page. While **+ Add N-Count Page** is on screen it steps aside,
    so there is one button to add a page at the end at a time. Playing or isolated, it stays,
    greyed out, and its tooltip says why. Read-only timelines (Preview) and Edit music have none,
    nor its ⌘K entry. In the touch layout it is 44px, and the room after the last count is 56px
    instead of 32px.
    The page that was split keeps its flag, id and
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
    frame is painted. A vertical scroll or swipe scrolls the timeline sideways, and dragging with
    the middle button pans it, as on the field (#633). **Fit** (Shift+Z)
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
    and a finger. The selected page's own flag is the other (owner, 2027-01-01, #1468): selecting a
    page parks the playhead on it, so dragging there, in the page row, moves the flag, and a
    click there changes nothing. Below the row the playhead keeps its press. The start flag, on the flag before the selected page, still takes its press. Off the handles, the lines still take the press, at those counts too. A Ctrl or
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
    the playhead on its flag. A press that doesn't move selects the box on that side, except on a playhead parked on the
    selected page's own flag, where it changes nothing (#1468); a plain drag elsewhere on a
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
    flag's grip, a press takes the line. The selected move's start and end handles win
    over the lines instead (#593), since selecting a move puts the start flag on its start and the
    playhead on its end. So does the selected page's own flag (owner, 2027-01-01, #1468), since
    selecting a page puts the playhead on it. Any other flag a line sits on is dragged after moving
    the line off it. A press on a clip under a line takes the line too. A click on the timeline,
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
  - **Pausing.** Scrolling by hand (a wheel, a swipe, the scrollbar, a middle-button drag) or dragging (a scrub, a clip, a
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
