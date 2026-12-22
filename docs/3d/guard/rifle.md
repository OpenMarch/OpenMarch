# Rifle: positions and moves

What box C built on top of the rifle toss, and the technique it follows. The
author guide is [README.md](README.md); the owner's rules are in
[technique.md](../technique.md), "Color guard and props". Everything dated
2026-12-12 here is a **first take**: nobody has checked it against video or
with a guard instructor yet. Box I folds what survives into technique.md.

The code is `apps/desktop/src/view3d/core/guard/rifle.ts`, its tests
`core/guard/__test__/rifle.test.ts`, and the cue values
`packages/core/src/cues/library/guardRifle.ts`.

## What there is

| Cue value              | Kind     | Built      | Notes                                              |
| ---------------------- | -------- | ---------- | -------------------------------------------------- |
| `rifle.rightFlat`      | position | before     | the default                                        |
| `rifle.leftFlat`       | position | before     |                                                    |
| `rifle.vertical`       | position | before     |                                                    |
| `rifle.rightShoulder`  | position | box C      | first take                                         |
| `rifle.toss`           | toss     | before     | by number, 1 to 10; the dip's right elbow is fixed |
| `rifle.dropSpin`       | spin     | box C      | first take                                         |
| `rifle.leftSpin`       | spin     | box C      | first take                                         |
| `rifle.doubleTime`     | spin     | 2026-12-14 | first take; two turns a count                      |
| `rifle.leftDoubleTime` | spin     | 2026-12-14 | first take; the left spin at twice its speed       |
| `rifle.overheadFlat`   | position | 2026-12-14 | first take; both hands under, over the head        |
| `rifle.flourish`       | spin     | 2026-12-14 | first take; an invented form, see below            |
| `rifle.parallelToss`   | toss     | 2026-12-14 | first take; by number, 1 to 3; least prep 0.5      |

New cue values go last in the rifle's list (`rifle.rightShoulder`, label
"Shoulder", `rifle.leftSpin`, label "L spin", then `rifle.doubleTime`,
"Double", `rifle.leftDoubleTime`, "L double", `rifle.overheadFlat`,
"Overhead", `rifle.flourish`, "Flourish", and `rifle.parallelToss`,
"Parallel"): shows store the ids, so
the list is in the order values were added, not grouped by kind.

## Right shoulder (first take, 2026-12-12)

The carried rest. The rifle stands upright at the right shoulder, muzzle
up, its top toward the performer, leaning back 6 degrees. The butt is in the
right hand: the arm hangs nearly straight, the hand cupped under the butt
plate, palm up along the rifle, fingers forward under the toe. The left arm
hangs at the side, the fingers a little forward of straight down.

- The rifle stands about 5 inches in front of the shoulder joint, not
  against it. The checks keep the whole rifle out of a box for the chest
  that is 0.11 m deep, and a toss with no time for its prep leaves from the
  position itself and crosses the front of the body: any closer and it cuts
  the corner of that box. On the model it reads as a rifle held at the
  shoulder with a hand's gap. The owner should look at the side view.
- It is a one-handed position. A toss or a change of position out of it
  brings the left hand straight to the rifle in front of the body
  (`changePose` in `pose.ts`; see "Shared files").
- The right hand goes between the neck (the flats) and the butt plate by
  sliding along the underside of the butt. It is on neither face at the
  butt plate, so it does not go round the wood, and for a few samples it
  shows inside the butt's lower edge.

## The toss's dip: the right elbow (first take, 2026-12-12)

This is the builder's change, not an owner ruling: the owner asked for the
elbow out to the side with the forearm near level under the chin, and has
not yet looked at what was built.

At the dip the right elbow now sits out to the performer's right, level
with the shoulder (0.04 m above it), and the forearm runs near level (17
degrees) from it forward to the hand on the raised butt. It was hanging
under the hand, because swinging it out on the hand's way up to the butt
turned the hand 44 degrees in one sample (the limit is 40).

What got it inside the limit is the side the elbow bends to at the dip:
out and as far back (`DIP_ELBOW_RIGHT`), not out alone. On its way up the
right wrist passes close in front of its shoulder, the arm folded, and an
elbow told only "out" whips round behind the wrist's line in two samples.
Leaning back, it goes out and back steadily as the arm folds and comes
level as it opens. Measured over the prep out of every rifle position, the
arms now turn 28 degrees a sample at most with the whole prep and 30 with
half a count of it (the prep's own limit is 32, the arms' 40); the heights,
grips, dip timing and waiting arms are as they were.

The forearm is level and at chin height, but it points forward from the
elbow, not across under the chin: the dip's grips put the right hand beside
the right shoulder, 0.37 m from the center line. A forearm across under the
chin needs the deeper dip the written technique describes for quads (the
rifle near vertical on the center line), which is not the owner's 45
degrees.

## Drop spin (first take, 2026-12-12)

One turn a count in the plane across the body, the tip counterclockwise as
the performer sees it (owner, 2026-10-10): out of right flat the nose goes
down first. Following the written technique (modern-guard reference pack,
rifle spins):

- the left hand, on top of the tip on the count, pushes the nose down and
  lets go;
- the rifle turns about the right hand's grip at the neck, which stays
  where right flat has it: at the waist, not the chest. The right hand
  stays under the grip and the rifle rolls over it;
- the right palm goes horizontal, vertical, horizontal: flat on the count,
  on its edge a quarter turn on, flat again as the nose comes round;
- the right elbow stays still (within 5 cm);
- the free arm is by the performer's side (owner, 2026-12-12: "the drop
  spin for flag and rifle, the free arm should be by their side"). As the
  left hand lets go its arm drops straight down outside the leg, a relaxed
  blade hand, palm to the thigh. It is down by five sixteenths of the turn
  and stays until nine sixteenths; then it comes back up beside the circle
  the tip goes round, lifts over the tip an eighth of a turn before the
  count, comes in on top of it and rides it down onto the count. The trips
  are inside the limits at every tempo: the limits are per sample of a
  count, and the arm and move checks pass with none changed.

What it does not show, and why:

- **The right hand never leaves the neck.** One hand has to hold the rifle
  at every sample, and the left can only reach the nose near the count. So
  the letting go and taking again read only as the palm turning back.
- **The rifle rolls through the edge of the hand.** A hand may not go from
  one face of the piece to the other except round the outside, and a key
  can only place a hand along the rifle's top and bottom, not beside it. So
  as the rifle turns over, the hand sinks from under the neck into the wood
  and stops just short of the top face.
- **It turns about the neck in front of the right hip**, where right flat
  holds it, 0.15 m to the performer's right of the belly button. Centered,
  the left hand could not reach the tip.

## Left spin (first take, 2026-12-12)

The drop spin's mirror, out of left flat: the rifle turns in the left hand,
a third of its length back from the tip, clockwise as the performer sees
it; the right hand pushes the butt down. That reading of "left spin" (the
spin in the left hand, the other way round) is mine; the written technique
only names it.

The right arm, the free one here, is by the side as the drop spin's left
is. The owner's ruling names the drop spin; applying it mirrored to the
left spin is my reading.

The left palm stays flat under the rifle all the way round. In left flat
the model's left hand is already turned as far as its arm allows, and
turning it on with the rifle wrings the forearm (106 degrees against a
limit of 100).

## Double time and left double time (first take, 2026-12-14)

The drop spin and the left spin at twice their speed: two turns a count,
out of the same flats, about the same grips, the same way round.

- **Two turns a count is my reading.** The drop spin already turns once a
  count (owner, 2026-10-10), so "double" is taken as twice that. One
  turn a count, the other reading of "double time", is what the drop spin
  does now. If the owner means the
  drop spin should be half a turn a count and double time one, both
  change by one number (`spinKeys`' turns, and the loop).
- The pushing hand is on its end only on the count, once every two turns.
  At this speed the end comes round at 0.12 m a sample and a wrist may go
  0.085, so the hand can't ride it down the last sixteenth as the drop
  spin's does: it comes in from just above and behind its grip.
- The free arm is by the side between counts. That is the owner's drop
  spin rule (2026-12-12) applied to double time: my reading.
- **The grips do not alternate bottom, top.** The written technique says
  they do. A hand under the rifle one turn and on top of it the next
  trades faces with no second hand holding, which the format can't say.
  Only the right palm shows it: flat under the rifle on the count and on
  the "and", on its edge a quarter turn after each. The left double time's
  palm stays flat, as the left spin's does.
- Out of another position it changes into its flat's grips over half a
  count first, as the single-time spins do.

## A spin out of another position

Every spin starts in its own flat's grips (`GuardMove.enters`, half a
count). Cued over that flat, a spin turns from its first click to its last.
Cued over vertical or right shoulder, the performer first changes into the
flat's grips over half a count, as a change of position goes, the spin
turns for the whole turns that fit, and the last half count changes into
the position after.

Why a change and not a spin's usual quarter-count blend: out of the other
flat both hands trade faces, and that takes two trips round the wood with
the other hand holding. In a quarter count the hand turns 47 to 54 degrees
a sample (the limit is 40), and the pushing hand is off the rifle then, so
nobody would be holding it.

### Over the other flat: in and out through a turn in the other hand (first take, 2026-12-14)

The coordinator's call of 2026-12-14, a first take and not an owner
ruling. Before it, a left spin or left double time cued over right flat
(the default), or a drop spin or double time over left flat, held the
rifle still for half of a two-count cue while the hands traded.

Now the spin has a way in and a way out (`GuardMove.ways`), each a count
long, and the rifle turns from the first click to the last:

- **In.** The hand that already has the rifle under it keeps it and
  turns it about its own grip, the way the spin turns, a turn a count.
  The spin's own hand, which was on top of its end, steps back off it,
  goes low across the front of the body and comes up under its grip, and
  takes the rifle on its under face 5/16 of a count in. It brings its
  grip to its own place by the half turn and turns the rifle from there
  as the spin does. The first hand lets go as the other takes it, goes
  down to the side, and is back under its grip as the rifle comes level
  on the count. That pose, the rifle level and both hands under it, is
  the handover.
- **Out.** From the handover, one turn about the other hand's grip, the
  spin's own hand letting go and coming down on top of its end for the
  last click: the other flat.
- **Between**, the spin's own loops. The loop after the way in starts
  from the handover (the pushing hand under its end, not on top) and the
  loop before the way out ends there.

At two counts over the other flat that is the way in and the way out, two
turns in all. A cue from the other flat into the spin's own flat is the
way in and one loop. A cue too short for the ways (under two counts over
the other flat) changes in and out over half a count as before.

Share of a two-count cue the rifle is moving, and its turns, out of each
position and back to it:

| Spin, 2 counts   | right flat | left flat | vertical  | right shoulder |
| ---------------- | ---------- | --------- | --------- | -------------- |
| drop spin        | 100%, 2    | 100%, 2   | 100%, 1.7 | 100%, 1.7      |
| double time      | 100%, 4    | 100%, 3   | 100%, 2.7 | 100%, 2.7      |
| left spin        | 100%, 2    | 100%, 2   | 100%, 1.7 | 100%, 1.7      |
| left double time | 100%, 3    | 100%, 4   | 100%, 2.7 | 100%, 2.7      |

What to know about it:

- **Double time's way in is at single speed**: one turn in its count,
  then two turns a count from the handover. At two turns a count the hand
  that takes the rifle has to chase its grip at 0.064 m a sample and the
  take jumps; it was not forced. So a two-count double time over the
  other flat is double for its second count only, and reads as a spin
  that speeds up (app run 3, 2026-12-14). Speeding up only the part after
  the take was looked at and left: the take is done at the half turn,
  half a count in, and the handover has to be level, a whole number of
  turns. In the half count left that is the half turn it has now or a
  turn and a half, three turns a count. Ending the way in a quarter count
  sooner would fit the speed but end the cue's turning a quarter count
  before its last click.
- **The turns in the other hand go about that hand's grip**, not the
  spin's: about the neck for the left spins, about the fore-end for the
  drop spins. So for that count the rifle turns a hand's reach to the
  side of where the spin turns it, and the long end sweeps wider (the
  left spin's muzzle comes down to about 2 ft on the way out).
- **Tried and dropped**: a quarter-turn handover on the way out (the
  hand that holds is sunk in the wood's edge there, and the check for a
  hand passing through the piece refuses the other hand's trade); taking
  the rifle under a rising fore-end at the end of the turn (out of the
  left arm's reach); the taking hand going straight after its grip (it
  passes a hand's width in front of its own shoulder and the forearm
  turns 40 degrees in a sample, the limit; the low road is 35 at most).
- Vertical and right shoulder have no way; they still change over half
  a count.

## Overhead flat (first take, 2026-12-14)

The coordinator's call of 2026-12-14, a first take and not an owner
ruling: a position of its own, placeable like any other, and where the
parallel toss is released and caught.

- The rifle is flat and level over the head, top up, the tip to the
  performer's left. Its line is at 5 ft 11 in, 1.5 inches over the top of
  the head, and 8 inches in front of the body's center.
- **Both hands are under it, palms up**: the right under the neck as in
  right flat, the left under the fore-end as in left flat, each as far
  from the center line. The call asked for the owner's catch grips (right
  flat's, the left on top of the tip). Over the head the arms come up
  under the rifle, and a hand laid on top of it is bent a quarter turn
  forward off its forearm; hooked over from behind instead, the trade to
  the toss's release grips turned the hand 53 degrees in a sample (limit
  40). With both under, one hand trades faces on the way to either flat.
- It is forward of straight up on purpose. Straight over the head (0.14 m
  forward) the upper arms turn 40 degrees in a sample in a spin's
  half-count change down to a flat; at 0.2 m forward the most any move out
  of the position turns an arm is 35.
- Every rifle move plays out of it and passes the move and arm checks: the
  toss with every prep, and the four spins (they change into their flat
  over half a count; there is no way in from here).

## Flourish (first take, 2026-12-14; an invented form)

**This move is invented.** The reference pack names a rifle flourish and
describes none ("flourishes" is a chapter title, and one line has a catch
"slurred into a flourish with a turn"). The form below is the
coordinator's call of 2026-12-14: not taken from a source, and not an
owner ruling. It should be the first thing replaced when someone who
teaches rifle says what a flourish is.

- A figure eight in the right hand, which has the rifle at its balance
  point (the bolt plate). At the written pace a figure takes two counts.
  The performer makes a loop on their right, then one on their left. In
  each the rifle turns once about the hand. The muzzle goes forward,
  down, back and up.
- Each loop is in an upright plane turned 50 degrees out from
  front-to-back, so the two planes cross in front of the performer: the
  end that points forward points across the body, and the end that points
  back goes out past that side's shoulder. A rifle held at its balance
  point is as long behind the hand as in front of it; in a plane straight
  front-to-back the back end would go through the body. The plane turns
  out sooner than the hand gets across, so the butt, coming back and down
  at the start of the left loop, already points out past the hanging left
  arm.
- The hand is at 4 ft 10 in, 1 ft in front of the body, in front of the
  right shoulder for the right loop and 5 inches across the center line
  for the left one. It is that high because of the low end: with the hand
  at the chest the muzzle would come down onto a lifted knee. So the
  rifle crosses in front of the face.
- The right hand is on the rifle's under face, palm up, the fingers across
  the rifle; the rifle turns in a loose grip.
- **The left hand is not by the side the whole time.** The figure starts
  and ends with the left hand under the fore-end, as left flat has it. It
  lets go as the muzzle drops, reaches the side 5/32 of the way through
  the figure and stays there until the last 5/32, when it comes back up
  under the fore-end. The call asked for the left arm by the side; with the rifle in one
  hand on the figure's first click, a performer coming from left flat had
  no hand on the rifle for half a count (the right hand trades faces, and
  the left had already gone). With both hands under it there, one hand
  holds while the other changes, out of every position.
- Half a count to change into its first key and half a count back
  (`enters`), so a three-count cue is one figure eight and a shorter one
  never turns: the cue value's `minLength` is 3, as the sabre's is. A
  longer cue fills (`fills`, 2026-12-19; [README.md](README.md)): its
  figure eights spread over everything between the changes, slower, and a
  new one is added once another fits at two counts.
- Checked as the sabre's is (`rifle.test.ts`): while it turns the rifle,
  as its line from butt plate to muzzle, stays 0.15 m or more from the
  shoulders, the head, the hanging left arm and the legs, standing or with
  a knee lifted. The changes in and out are not held to that: the rifle's
  own positions are nearer a lifted knee (vertical's butt is 0.1 m from
  one).

## Parallel toss (first take, 2026-12-14)

`rifle.parallelToss`, "Parallel": the rifle thrown flat and turning level
over the head, a helicopter, by its number. Every call in it is the
coordinator's, 2026-12-14, a first take and not an owner ruling.

- **Released and caught over the head.** It leaves the hands on overhead
  flat's line, both hands under the rifle, and is caught in overhead flat,
  where the performer stays. The rifle never comes under 5 ft 11 in while
  it turns, so no end of it passes through the head or chest.
- **It turns counterclockwise seen from above**: the right hand pushes the
  butt away, the left draws the muzzle in. Not from a source.
- **Its own heights**, since it leaves from 5.9 ft where the rifle table's
  1 and 2 peak at 5 ft and 6 ft: 7.25 ft for a 1, 8.75 ft for a 2, 10.5 ft
  for a 3. No higher number: the cue's setting stops at 3, and a stored
  number past it plays as a 3.
- **The prep** is a count and a half, as the numbered toss's: half a count
  for the hands to come under the rifle, then the wind-back on the count
  before the release (the rifle level at the chest, 3 ft 11 in, turned 25
  degrees against the spin, the muzzle away from the performer), then a
  count pushing it up over the head and round to square, gathering speed.
  The wind-back's form has no written source.
- **It always has half a count of prep** (`GuardMove.minPrep`; the
  coordinator's decision, 2026-12-14, a first take). Why: a toss is
  released on its click from wherever its prep got it (owner,
  2026-12-12), and a level rifle that starts turning at the waist is
  inside the torso after about 27 degrees. Half a count is the least in
  which the hands get it over the head from any rifle position. With a
  quarter count it would leave from chest height, half way up; with none,
  out of a flat, it turns through the body (the checks say so, and a test
  keeps that on record).
- **The planner makes that room** (`planHorn` in `hornChannel.ts`), out of
  what is before the release:
  - a change of position that lands inside the last half count ends that
    much sooner. One that would be left shorter than a snap moves sooner
    whole, if the performer was at rest that long before it;
  - a spin that settles inside the last half count settles that much
    sooner, its length shorter by it and its first click the same, but
    only while it still turns one whole loop (`wholeLoopCounts`). A cue
    exactly one loop long has nothing to give: a three-count flourish is
    half a count in, the two-count figure and half a count out. Then the
    spin plays whole and the toss is the one left out and listed. (The
    first take shortened any spin down to a count, and a flourish cut to
    two and a half counts changed in, stood and changed out with no
    figure: found in app run 3, 2026-12-14.) Taking the room from the
    spin's change out instead, so the prep starts from the spin's last
    key, is not built: a move starts from a position, and a spin's last
    key is not one;
  - behind a catch, the catch stays on its beat and the catch position is
    held for what is left. With less than half a count between the catch
    and the release the toss is **left out**: the catch position stays,
    and the plan lists the cue (`HornPlan.unplayed`, with the counts it
    needs and has) so the lane can show it as not fitting;
  - on the first count of the show there is nothing before it: left out
    and listed the same way. (Starting the show already in the prepped
    pose was the other choice; it would put a pose in the opening set
    nobody cued.) From the "and" of the first count it plays;
  - the same goes for the cases with nothing to take from: a snap from a
    catch, a momentary position's way back, a spin that a position
    arrives in;
  - a rifle that comes into the hands inside the last half count
    (`heldHornEvents`): the toss plays nothing and the new piece's hold
    stays. This one is not in the planner's list, which doesn't know the
    pieces.
- **Rows.** A prep the planner made room for is in the row's name like any
  short prep (`:p0.5`), so it is never the whole-prep row (no `:p`), and
  it is the same row as an unforced half count out of the same position.
  No row of this toss is planned with less.
- The registry's test now plays every toss with its whole prep and the
  shorter ones down to its declared least (`shortPreps`), and a separate
  test asserts that only this toss declares one and every other toss
  still passes with none. No limit was changed.

What it grew out of: an earlier version with a catch
at the chest put both ends through the chest and
chin at the table's heights; over the head fixed the way down but not the
way up with no prep, which is what the least prep is for.

## Not built

- **The hand that trades faces for the toss still turns over beside the wood**
  (item 1b). A hand trading faces hugs the wood 0.03 m off it with its
  fingers across the rifle, so mid-trip the fingers point into the wood.
  For the whole hand to clear it has to come about 0.08 m off. Measured on
  the toss's prep out of right flat: at 0.05 m the arms turn 31 degrees a
  sample, at 0.065 m 33.5, at 0.08 m 36 and at 0.095 m 43, against the
  prep's limit of 32. 0.05 m fits but still cuts the wood, so nothing was
  changed. It needs more than the half count the two trips have now, or a
  hand mesh with fingers. In the air the catch is already as the technique
  says: the right hand comes up from underneath to the neck, the left down
  from on top to the tip, both on the grips a quarter count before the
  rifle lands.
- **The drop spin's hand trade** (third look, 2026-12-14). Nothing
  changed in the plain drop spin. What reads wrong is the same: the
  spinning hand sinks into the wood's edge as the rifle rolls over it,
  because a key can place a hand over or under the rifle but not beside
  it. The ways in and out (above) did not need a hand beside the piece,
  so no such key was added and the trade is as it was.

## For the owner to look at

1. Right shoulder from the side: the gap between the rifle and the shoulder.
2. The dip: the right elbow out, the forearm level but pointing forward.
3. The drop spin: where it turns (right hip, not the center line), the
   right hand staying on the neck, the left arm down by the side.
4. The left spin: whether "left spin" is this, and its flat left palm.
5. A spin over the other flat: in and out through a turn in the other hand
   (double time's way in at single speed). Over vertical and right shoulder
   it still spends half a count changing first.
6. Double time: whether it is two turns a count (and the drop spin one),
   and the right palm standing in for the alternating grips.
7. Parallel toss: released and caught over the head; its heights (7.25,
   8.75, 10.5 ft); the wind-back; which way it turns; and that it takes
   half a count from the change or spin before it, or is left out behind
   a catch.
8. Flourish: what the move really is; this one is invented. And the left
   hand coming back to the fore-end after each figure.
9. Overhead flat: both hands under the rifle, and 8 inches forward of
   straight up.

## Shared files this box touched

- `core/guard/move.ts`: `GuardMove.enters` (optional, spins only), and
  `GuardMove.ways` with `SpinWays` (optional, only with `enters`).
- `core/guard/sample.ts`: `sampleEnteredSpin`, used only when a spin sets
  `enters`. It plays a way in or out where the spin has one for that end's
  position (`spinPlan`), and `wholeLoopCounts` counts a way's length in
  place of `enters` there. A spin without `ways` samples as before.
- `core/guard/pose.ts`: in `changePose`, a hand that is on the piece at one
  end and away from it at the other goes straight through body space
  instead of being carried in the piece's frame. Carried, an arm hanging at
  the side swung with the rifle through the chest. "Away" comes in
  steadily between 0.2 m and 0.4 m from the piece's line, so a hand on its
  way out to the side changes how it travels without a step. Also
  `SIDE_ARMS`, the arm by the side that the drop spins' free arm uses.
- `core/marchers/equipmentSpans.ts` and `window/performers/performerChannel.ts`:
  `heldHornEvents` takes the tempo and reckons a toss's height nudge again
  when a swap cuts its prep.
- `core/guard/move.ts`: `GuardMove.minPrep` (optional, tosses only; set
  by the parallel toss alone).
- `core/marchers/hornChannel.ts`: `planHorn`, which returns the events and
  `unplayed`; `planHornChannel` is its events, as before. A move with
  `minPrep` gets its room from the change or spin before it (`restBy`) or
  is left out. Moves without `minPrep` plan exactly as they did. Also
  `short`, the spins that play for less than one whole loop.
- `core/marchers/equipmentSpans.ts`: a move a swap leaves less than its
  `minPrep` plays nothing.
- `core/guard/__test__/checkMove.ts`: `shortPreps`, the preps a toss is
  checked with, no shorter than its `minPrep`. `guardArms.test.ts` uses
  it too.
- Tests: `positions.test.ts` (the drop spin is no longer "a value with no
  move"), `hornChannel.test.ts` (the same value in "stays through a spin and
  a second toss"), `equipmentSpans.test.ts` (the nudge).
