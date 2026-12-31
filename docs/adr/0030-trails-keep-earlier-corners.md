# 0030: A trail keeps the corner an earlier trail left in the line

- Status: proposed (the file version waits for the owner)
- Date: 2026-12-29

## Context

Followers walk the line-up, the way from the last marcher through each marcher's start to the
leader, and then the drawn trail (spec R-9′, R-13″). The line-up knew only where marchers stand. When a
trail ends with its corner between two marchers, the next trail joined those two straight across the
corner: everyone behind cut it, and because Keep spacing measures along that shortened way, they also
stopped with an uneven gap (#1400). At 2 steps apart that is 0.59 steps for each right-angle corner.

The end spots of the second trail are planned on this way and saved, so the way can't be worked out
again later from an earlier move without moving marchers in saved shows.

## Decision

- **The trail stores the line it starts along.** `path_params.lineUp` on a follow-the-leader move is a
  polyline of three points or more: the marchers' spots, with the earlier trail's corners between
  them. It is written only when a corner lies between two marchers, so most trails store nothing.
- **It is read once, when the trail is drawn** (`lineUpToKeep`): from the last trail that brought the
  whole line to where it stands, in the order it walked. From trail, Keep end spots and Ripple in all
  use it. Drawing a stored trail again, with Follow or the pen, reads it afresh. An edit to a stored
  trail's points (a point dragged, added or deleted) doesn't: the line it starts along stays as stored.
- **Drawing again doesn't lose a corner for want of an answer** (`lineUpToRedraw`). When the earlier
  trail was removed, the marchers have moved off it, or one beside a corner has, the stored line stays,
  unless the line read afresh takes them round more corners from where they stand now.
- **A click on a stored trail's end spot, with nothing placed, is a redraw when it takes the line round
  other corners** than it walks now. It saves the straight trail the drawing shows. Otherwise it closes
  the drawing and writes nothing, as Enter with nothing placed always does.
- **A way that turns straight back along itself keeps nothing**, also when a marcher stands on the
  turn: a spot on it is on both arms at once.
- **Marchers who left and are back on their spots keep the corner**, however they came back: it goes by
  where they stand.
- **Two corners side by side are both kept**, as in a jog or a box, also when marchers stood on them a
  page before. Bends side by side that turn the same way by less than 65° each are a line that stood
  in a curve, as six or more in a circle do, and aren't kept.
- **It is used by place, not by slot** (R-9″). A corner is kept between two members who both still
  stand along the stored line, within a quarter of a field unit (about 0.02 steps). A member nudged
  off it is joined straight, as before. Removing a marcher, reversing the trail or closing up slots
  needs no change to what is stored.
- **A later edit to the earlier corner doesn't reach it.** The later page plays as it was drawn until
  it is drawn again, as its end spots already do.
- **A file is written as version 28 with its first `lineUp`.** An older build
  doesn't know the key: it would walk the line across the corner, and refuse an edit of the trail. 26 and 27 belong to branches not merged here and are refused as unknown.

Two alternatives were turned down. Working the corner out from the earlier move whenever it plays needs
no new version, but would change how saved shows play and tie one page to edits on another. Storing the
corners against slot numbers breaks when a marcher leaves and the slots close up.

## Consequences

- Shows saved before this play as they did. Drawing the trail again takes the line round the corner
  and leaves its end spots alone; removing it and following again also evens out the gap.
- OpenMarch 0.2.2 and older can't open a show once it has a trail that keeps a corner. Undo takes the
  corner back out but leaves the file's version, as it does for every other version.
- Nudging a marcher beside the corner on the earlier page brings the cut back between those two. On
  the reported show, with the two marchers beside the corner each 0.25 steps off in both directions,
  followers get up to 0.75 steps from the path, the same as with no corner kept. In the six nudges
  measured it was never worse than without the kept corner. Drawing the later trail again doesn't
  help while they stand off the line; putting them back does.
- Where the way through the line crosses itself, a marcher standing right on the crossing can be read on
  the wrong pass, and that trail can then space its followers wrongly. It takes a loop shorter than the
  line itself, a few steps across.
- Curves are still walked marcher to marcher: only corners are kept.
- A bent line placed with the shape tools has no trail behind it, so a trail out of it still goes
  straight from marcher to marcher.

## Verification

- `packages/core/src/timeline/__test__/keptLineUp.test.ts`: positions worked by hand, and the resolver
  against both oracles on random lines.
- `apps/desktop/src/db-functions/__test__/timelineKeptCorner.test.ts`: what each ending writes, undo,
  redraw, Reverse, and an edit to the earlier trail.
- `apps/desktop/src/pathways/__test__/trailRedrawn.test.tsx`: a stored trail drawn again through the
  Follow command and the pen's save, a click on its end spot, undo and redo, Escape, a point edit that
  leaves it alone, and a redraw after the earlier trail is removed, a marcher beside the corner moves
  or the end spots move on.
- `apps/desktop/e2e/browser/tests/follow-corner.spec.mts`: the two trails drawn in the app.
