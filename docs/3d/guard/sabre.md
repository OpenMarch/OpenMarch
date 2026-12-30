# Sabre: positions and moves

Every rule on this page is a **first take, 2026-12-12**. No count-by-count
written source exists for most sabre work, so each one waits for the owner or
a guard instructor to check it. The owner's rules for every toss (thrown by
its number, caught on a beat, the prep on the count before the release, the
waiting arms, caught straight into its catch position) are in
[technique.md](../technique.md) and are not first takes.

How a position or a move is written and checked is in the
[author guide](README.md). The code is
`apps/desktop/src/view3d/core/guard/sabre.ts`; the cue values are in
`packages/core/src/cues/library/guardSabre.ts`.

## The piece

The sabre's origin is at its guard. The grip is 0.12 m behind it, the point
0.82 m ahead. The blade is flat, its edge on one side and its back on the
other, and it curves toward the back, 0.085 m off straight at the point.

- **Where the hands go** (first take, 2026-12-12): the left on the middle of
  the grip, inside the knuckle bow; the right at mid-arc of the blade,
  0.41 m from the guard.
- **Balance point** (first take, 2026-12-12): 0.18 m from the guard, toward
  the hilt. Both tosses turn about it. It is a guess off the model, not a
  measured sabre.
- **The hands sit on the sabre's straight line, not on the curved blade**
  (first take, 2026-12-12). At mid-arc the blade is 0.02 m off that line, so
  a hand under the blade has the blade lying in it, and a hand over the blade
  has the blade a little into its upper face. A hand key can't yet be moved
  off the line toward the edge or the back.

## Positions

| Cue value         | Name       | Label  |
| ----------------- | ---------- | ------ |
| `sabre.rightFlat` | Right flat | R flat |
| `sabre.leftFlat`  | Left flat  | L flat |
| `sabre.vertical`  | Vertical   | Vert   |

- **Right flat is the default** (first take, 2026-12-12). It replaces
  `sabre.set`: a show that stored "set" opens as right flat, and a sabre
  performer with no Position cue stands in it. Carry and trail are right flat
  too. Before this the sabre's default was the blade upright in front of the
  right shoulder, held in the right hand alone.
- **Right flat** (first take, 2026-12-12): the sabre level across the front
  of the body at the waist, the hilt to the performer's left and the point to
  their right, the flat of the blade to the front. The edge is down and the
  back is up, so the curve of the blade carries the tip up. The right hand is
  under the blade at mid-arc, palm up; the left is over the hilt, palm down;
  both thumbs point toward the tip; the wrists are below the elbows.
- **Left flat** (first take, 2026-12-12): the same line, both hands turned
  over where they are. The right is over the blade, palm down; the left is
  under the hilt, palm up. It follows the rifle's left flat. No source names
  a sabre left flat, and it could as well be the mirror image (hilt to the
  right); that one was not built because the change between the two flats
  would swing the blade through the body.
- **Vertical** (first take, 2026-12-12): the blade up on the body's center
  line, a hand's width in front of the chest, its flat to the front. The left
  hand keeps the hilt, at the waist; the right holds the blade at chest
  height; thumbs up. The tip curves to the performer's left.

## Spins and the flourish

| Cue value        | Name            | Label    |
| ---------------- | --------------- | -------- |
| `sabre.dropSpin` | Sabre drop spin | Drop     |
| `sabre.leftSpin` | Sabre left spin | Left     |
| `sabre.flourish` | Sabre flourish  | Flourish |

- **Drop spin** (first take, 2026-12-12; rebuilt 2026-12-14 on the rifle's
  scheme): one turn a count in the plane across the body, counterclockwise
  as the performer sees it, the rifle's direction: the hilt, on the
  performer's left, goes down first. It starts from right flat's own grips.
  The sabre turns about the right hand's grip at the blade's mid-arc, which
  stays where right flat has it, in front of the right hip. The left hand,
  on the hilt on the count, pushes it down and lets go. The right hand stays
  under the blade and the blade rolls over it: the palm goes horizontal,
  vertical, horizontal.
- **Left spin** (first take, rebuilt 2026-12-14 after an app run): the
  other way round, clockwise as the performer sees it, in the left hand,
  and also out of right flat's grips. The sabre turns about the hilt in the
  left hand, which stays on top of it, palm down. The right hand, under the
  blade on the count, lets the blade drop away, goes to the side, and is
  back under where right flat has the blade for it to come down into on the
  next count. Turning about the hilt, the point sweeps a circle nearly 6 ft
  across; whether a sabre left spin turns there or nearer the guard on the
  blade is the owner's to say.
  - It first started from left flat's grips, as the rifle's left spin does.
    Placed as a 2-count cue out of right flat, the default, it spent half a
    count turning the hands over with the blade still, turned once, and
    spent half a count turning them back: the blade moved for half the cue
    and it did not read as a spin. It now moves for the whole cue and turns
    twice. The left palm is also where the arm leaves it, not half a turn
    round as under the hilt.
- **The free arm is by the performer's side** (owner, 2026-12-12, of the
  flag's and the rifle's drop spins: "the free arm should be by their
  side"; applying it to the sabre is a reading, 2026-12-14). As the other
  hand lets go its arm drops straight down outside the leg. It is down by
  five sixteenths of the turn and stays until nine sixteenths, then comes
  back: the left up beside the hilt's circle and onto the hilt for the last
  sixteenth, the right to under the blade.
- **A spin turns from its first click out of any position** (2026-12-14).
  It comes out of the position underneath over its first quarter count as
  it turns, and settles into the position after over its last. The sabre's
  two flats share one line, so out of either the blade is on its way at
  once; out of vertical it swings down as it starts. For a short while on
  2026-12-14 the spins changed into their grips over half a count first, as
  the rifle's do; that is what left the blade still for half a short cue.
  Sampled at the library's 2 counts: out of right flat both spins turn
  twice and the point is moving for the whole cue; out of left flat and
  vertical they turn at least once and it is moving for over four fifths
  of the cue (a test holds this).
- **The Position lane's natural length agrees.** It asks the sampler for
  the counts one whole loop needs out of the position underneath; for
  these spins that is the loop's one count from anywhere, so the lane
  offers the library's 2 counts, which is two turns.
- **A spin pulses** (2026-12-14): it is a fifth slower as it passes each
  count and a fifth faster half a count on. Whole turns still land on the
  counts. The reason is a limit, not a source: a steady spin coming out of
  vertical as it turns moves the blade 18 degrees in a sample, and the move
  checks allow 17.
- **Flourish** (first take, 2026-12-14; rebuilt the same day after a
  review): a figure eight in one hand, two counts a loop pair at the
  written pace. The reference pack names a sabre flourish without
  describing it. The only flourish it describes is a flag figure eight
  (a continuous loop, a loose wrist, one hand). What is built, as sampled:
  - The left hand, which has the hilt in every position, holds it 4 ft off
    the ground and 1 ft in front of the body. It is in front of the left
    hip (10 in. left of center) for the left loop and across the center
    line (5 in. right of center, as far as the left arm reaches) for the
    right loop, and crosses between them at the top of each loop.
  - The left loop comes first. In each the blade turns once about the
    hand, forward, down, back and up. Each loop starts with the blade
    pointing forward and across the body. A quarter of the way around it points
    down and out, the tip outside the hip: 2.6 ft left of the center line on
    the left loop and 2.1 ft right of it on the right, 19 in. off the
    ground, level with the hand front to back (1 ft in front of the body).
    Halfway around it points back and further out, at the hand's height:
    the tip 3.2 ft left or 2.8 ft right of the center line and 8 in. behind
    the body. At three quarters it is upright near the center line, the tip
    6 ft 10 in. up, and the hand crosses to the other side.
  - Below hip height the tip is never within 1 ft of the center line unless
    it is well out in front: the low point is beside the body, not in front
    of the knees.
  - The hilt turns in a loose grip; the hand does not turn with it. The
    right arm is by the side (a reading of the owner's rule, above).
- **The flourish's clearances** (2026-12-14, in the sabre's own test): the
  sabre's line stays 0.15 m (6 in.) or more from the center lines of both
  shoulders, the head, the hanging right arm, and both legs standing or
  with a knee lifted in front. The tightest places measured: 0.185 m from
  the right shoulder as the blade comes up on the right, and 0.168 m from
  a lifted left thigh as the sabre leaves vertical for the first key. The
  move checks' own body test is a torso box and a head only.
- **A flourish needs 3 counts** (2026-12-14): half a count to change into
  its first key, two counts of figure eight, half a count to change back.
  A shorter cue changes in, stands in the first key and changes back,
  without turning. The cue value says so with a new `minLength` of 3
  (beside `defaultLength`), and the Position lane keeps a flourish at
  least that long (`minLengthOf` in `src/cues/position.ts`): placing it,
  dragging its edges, its menu's lengths and Add selected.
  This was the smaller change: one loop pair squeezed into a count would
  turn the blade faster than the move checks allow. A longer cue fills
  (`fills`, 2026-12-19; [README.md](README.md)): the figure eights spread
  over everything between the changes, slower, and a new one is added once
  another fits at two counts, so the blade never parks pointing forward.
- **Open for the flourish:** which hand has the hilt (a right-handed
  flourish needs the hilt to change hands first, and would let the right
  loop sit as far out as the left one), how big the loops are, and whether
  it should be this at all.

## Hilt toss

`sabre.toss`, name "Hilt toss", label "Hilt". Its number is 1 to 10. A show
that stored `sabre.toss1` opens as a 1.

- **Heights** (owner's table, 2026-12-12): the rifle's, for a 1 to a 10.
- **Direction** (first take, 2026-12-12): clockwise as the performer sees it.
  The left arm lifts the hilt on the performer's left and the hilt goes over
  the top.
- **The prep** (first take, 2026-12-12) is a count and a half. Over the first
  half count the right hand turns over where it is, onto the top of the
  blade, and its elbow lifts out to the side. On the count before the release
  the sabre is on the shoulder-to-hip angle, 45 degrees: the hilt and the
  left hand down at the left hip, the blade and the right hand up at the
  right shoulder. Over the last count the right hand pushes the blade down
  and the left arm lifts the hilt; the sabre swings through level, gathering
  speed, and leaves the hands on the click with the hilt 30 degrees above
  level and the balance point at shoulder height.
- **The references were read again for the prep on 2026-12-14 and neither
  confirm nor contradict it.** The one written sequence says only "prep to a
  shoulder-hip angle" and "release with the left arm". What supports the
  hilt low: the same pack gives the rifle's dip with the release hand low
  and the push hand high, and says the push hand (right) and the release
  hand (left) are the same on rifle and sabre. Nothing in writing shows the
  hilt high. So the question for the owner is only this: at the prep, is the
  hilt at the left hip or at the left shoulder?
- **Which end is up at the angle is a reading** (first take, 2026-12-12). The
  written sequence says "prep to a shoulder-hip angle" and no more. The hilt
  low was chosen because the rifle's dip has its release hand low. The other
  reading, the hilt at the left shoulder and the tip at the right hip, would
  turn the same way with a shorter swing.
- **The written sequence has three counts of prep** (invert the right hand,
  right hand over the blade, prep to the angle); here they are a count and a
  half, as the rifle's prep is (first take, 2026-12-12).
- **The left hand keeps its grip on the hilt** through the prep and the
  release, palm on the hilt's back; only the right hand turns over (first
  take, 2026-12-12).
- **After the release** (owner, 2026-12-11): the left arm waits straight up
  and the right straight down outside the right leg, as every toss's do. The
  written sequence brings the left arm to the side; the owner's rule wins.
- **The catch** (owner's rule; grips a first take, 2026-12-12): straight into
  right flat, the right hand under the blade at mid-arc and the left on the
  hilt, the hands there a quarter count early. The hands close on the
  hilt and round the blade, the thumb over the fingertips.

## Blade toss

`sabre.bladeToss`, name "Blade toss", label "Blade". Its number is 1 to 3;
the cue's setting holds the range.

- **Heights** (first take, 2026-12-12): the rifle's table, as the hilt
  toss's.
- **Direction** (first take, 2026-12-12): counterclockwise as the performer
  sees it, the opposite of the hilt toss. A lift from the blade sends a sabre
  whose weight is at the hilt that way.
- **The prep** (first take, 2026-12-12) is a count and a half. The left hand
  lets go of the hilt and the right alone has the sabre, under the blade at
  mid-arc, the flat of the blade to the front. On the count before the
  release the right hand is low on the right side of the body and the tip is
  20 degrees below level. Over the last count the forearm lifts straight up
  on the right side, outside the shoulder, like a track; at the release the
  hand is above the shoulder with the elbow under it and the tip is 30
  degrees above level.
- **The sabre turns on the right side** of the body and comes across into
  right flat as it falls (first take, 2026-12-12).
- **The free arm** (first take, 2026-12-12): the left arm leaves the hilt
  for the side and rises out to the performer's left, a little above level
  at the release and straight up a moment later, for the rest of the air. It
  stays clear of the sabre all the way.
- **The thumb on the back edge** isn't shown: the hand closes round the
  blade with the thumb over the fingertips, as on a pole.
- **The catch** is right flat, in both hands, as the hilt toss's. A catch on
  the blade is later work.

## How the sabre is drawn

- **The blade is satin steel, not mirror chrome** (2026-12-14). A mirror
  blade shows only what it reflects, which from most cameras is the turf, so
  it drew dark green and was hard to find from a wide camera. Satin steel
  takes the light and reads pale. The hilt, guard and pommel are still
  chrome.
- **The blade never draws narrower than a pixel and a half** (first take,
  2026-12-14). It is 1 in. wide and 4 mm through its flat: about a pixel
  from the press box and far less edge on or end on, so it flickered, broke
  into dashes and vanished when it pointed at the camera (app run,
  2026-12-14, most in the flourish). Now each vertex of the blade and its
  tip cap moves out from the blade's center line until it stands at least
  0.75 device pixels from it on screen, so from far away the blade draws as
  a rod 1.5 pixels wide from any side. A vertex already farther out stays
  where it was modeled: a camera close enough that the flat covers a pixel
  and a half (about 3 m at 1080 pixels tall) sees the modeled blade, and the
  widening comes in smoothly behind that. The math is in
  `view3d/core/instruments/thinFloor.ts`; the shader's copy is in the
  instruments' material.
  - **Any piece can ask for it** by giving its center line (`Piece.spine`).
    Only the sabre's blade does. A flag's pole is 1 in. round and a swing
    flag's ½ in., so they are as thin from the press box; they were left as
    modeled because a pole wider than its silk's sleeve has not been looked
    at.
  - **It does not make the blade brighter.** A pale blade over pale
    concrete or a white uniform is still hard to find; that is contrast,
    not width.
  - **Seen only with the scrub page's flat cameras.** The perspective
    camera's half of the math is tested as numbers and was checked once in
    a top-down render, not from the 3D View's press box.
- **In the 2D field's figure the blade draws 1.75 in. wide** (first take,
  2026-12-14), about a rifle's barrel. At right flat its flat faces up, so
  to scale it was a gray hairline next to a rifle's white bar. The figure
  bake sets the same floor to 0.045 m at its own scale.

## Not built

- The vertical blade catch and the catch-tape catch. Both are later work;
  a toss is caught in whatever position its `ends` names, so neither needs a
  change to these moves.
