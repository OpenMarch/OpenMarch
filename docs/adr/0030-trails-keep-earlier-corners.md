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
  polyline of three points or more: the earlier trail's corners between two marchers, and from each
  the straight line on to the last marcher standing along it. It is written only when a corner lies
  between two marchers, so most trails store nothing.
- **The rest of a bent line isn't stored.** Spots on a curve or in a stagger would be bends with
  nobody on them once their marcher leaves the move, and the others would still go by them. With two
  kept corners in one line, the end of each one's straight line is stored even where the way bends
  between them (see Consequences).
- **It is read once, when the trail is drawn** (`lineUpToKeep`): from the last trail that brought the
  whole line to where it stands, in the order it walked. From trail, Keep end spots and Ripple in all
  use it. Drawing a stored trail again, with Follow or the pen, reads it afresh. An edit to a stored
  trail's points (a point dragged, added or deleted) doesn't: the line it starts along stays as stored.
- **Drawing again doesn't lose a corner for want of an answer** (`lineUpToRedraw`). When the earlier
  trail was removed, or a marcher has moved off it when it has a corner, the stored line stays,
  unless the line read afresh takes them round more corners from where they stand now.
- **A click on a stored trail's end spot, with nothing placed, is a redraw when it takes the line round
  other corners** than it walks now. It saves the straight trail the drawing shows. Otherwise it closes
  the drawing and writes nothing, as Enter with nothing placed always does.
- **Only a corner that would be cut is kept**: one the corner counts would call a corner (20° or more,
  spec TC-1), more than half a field unit, about an inch, from the straight leg between its two
  marchers. An almost straight trail stores nothing and leaves the file's version alone.
- **Only what reads back is kept.** The line is stored when, read by place, it takes everyone from
  marcher to marcher along the earlier trail, whichever end leads. Where someone could stand on two
  parts of the way at once, nothing is kept: just past a very sharp turn, where it turns straight back
  along itself, or where it crosses itself.
- **A marcher off the earlier trail isn't on the stored line**, so nobody is sent by their spot once
  they leave the move.
- **A corner where someone left out of the line stands isn't kept**: a row of a staggered form goes
  straight past the other row, not through its spots, also when one of those was nudged by up to a step.
- **Marchers who left and are back on their spots keep the corner**, however they came back: it goes by
  where they stand.
- **It is used by place, not by slot** (R-9″). A corner is kept between two members who both still
  stand along the stored line, within a quarter of a field unit (about 0.02 steps). A member nudged
  off it is joined straight, as before. Removing a marcher, reversing the trail or closing up slots
  needs no change to what is stored.
- **A later edit to the earlier corner doesn't reach it.** The later page plays as it was drawn until
  it is drawn again, as its end spots already do.
- **A file is written as version 28 with its first `lineUp`.** An older build
  doesn't know the key: it would walk the line across the corner, and refuse an edit of the trail. 26
  and 27 belong to branches not merged here and are refused as unknown.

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
- Curves are still walked marcher to marcher: only corners are kept, and a corner is what the corner
  counts call one. So where marchers stood on two corners side by side, as in
  a jog or a box, neither is kept, and the page after next still cuts them. Bends alone don't tell a jog
  from a staggered form, a wavering line or a tight circle: a rule by angle was tried and kept those too.
- An edit to the earlier page can put someone where two parts of the stored line pass each other, or
  the marcher on a turn straight back can leave the move. The others can then be read on the wrong part.
- A line with two kept corners and a bend between them is stored as one polyline. When every marcher
  from the bend's spot to the next one still in the line leaves the later move, the others still go by
  the empty spot, which is on the way they came. And a marcher who ends within a quarter of a unit of
  the straight line between the two corners' ends can keep both from being kept. Storing a list of
  lines would avoid both, at more cost than they are worth.
- A zigzag trail that stopped with its marchers up to about a step short of its corners looks like a
  line with corners between its marchers, also to every other one of them: following only one of its
  rows takes that row round the zigzag. One ended with Keep end spots, right on its spots, doesn't.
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
