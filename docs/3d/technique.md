# Marching technique for the 3D View

<!-- cspell:words sousaphone sousaphones contra contras mellophone ligature spocks -->

The rules the 3D View's marchers and instrument holds follow, as the owner
(Trevor) set them while reviewing renders. They are the source of truth for
how a marcher should look and move; the code points back here. When the owner
corrects a pose or a step, record the rule here in the same change, with the
date, so the next person doesn't rediscover it.

Code references name where each rule lives today. Numbers are the ones the
code uses.

## Perspective

- **Left and right are always the performer's own** (2026-10-09). "Left foot"
  means the performer's left foot whichever way they face; a performer facing
  the audience has their left foot on the audience's right. The settings say
  "Performer's left" and "Performer's right" for this reason.
- Body frame: +Z is where the performer faces, +Y up, so +X is the
  performer's left (`core/instruments/holds.ts`, `core/marchers/facing.ts`).
  Field frame (ADR 0010 D-2): +X toward side 2, +Z toward the audience.

## Steps and timing

- **Heel on the beat** (2026-10-09). The back edge of the heel touches down
  exactly on the count's click; the feet cross between counts. The clips
  already put the heel down on whole counts, so there is no extra lead (an
  earlier "feet lead the beat" setting ran them 0.1 count early and was
  removed, 2026-10-09).
- **Step-off** (2026-10-09). The initiation starts one count before the first
  step and takes a full count at the current tempo: the step-off clip plays
  during the last count before the move and the first foot lands on count 1's
  click.
- **Counts and clicks** (2026-10-09). The editor's "Count C" starts at that
  count's click, while the planner lands each step at the end of the drill
  count it covers. So the marchers run one count ahead of the show's count
  clock (`STEP_AHEAD` in `window/performers/marchers/marcherMotion.ts`): the
  left foot lands on counts 1, 3, 5, 7, the right on 2, 4, 6, 8, and the close
  finishes on the hold's count 1, just as the 2D dot arrives on the set.
  During a move the 3D body therefore runs half a step ahead of the 2D dot;
  they meet on every set. Before this fix everything landed a count late,
  which also made left and right look swapped.
  Checked again side by side against everything one count later (owner,
  2026-12-02): this timing is the right one. At a corner the right foot
  plants on the dot one click before the 2D dot gets there, the hips turn
  over that count, and the left foot lands as the 2D dot arrives.
- **Step-off foot.** The band steps off on the left foot by default; a setting
  steps off on the right, which plays every clip mirrored
  (`window/performers/marchers/mirrorClip.ts`). With the left foot, odd
  counts land on the left and even counts on the right.
- **Weight distribution** (2026-10-09). The body sits halfway between the
  feet, horizontally and vertically, at all times. It mostly stops on the last
  count of a move but still travels a little between count 8 and count 1 of
  the hold, while the trailing foot closes.

## Foot on the dot and body center

What a dot means (2026-10-09). The weight is always 50-50 between the feet,
so the two readings put the body in different places, and it matters that
the 3D View shows the difference.

- **Foot on the dot is the default and the most common.** The platform (the
  ankle bone) of the landing foot is on the dot on the last count of the move.
  With the weight between the feet, the body is then half a step behind the
  dot, so a form doesn't actually resolve until between count 8 and count 1:
  - **coming to a close:** the ankle is on the dot on the last count; as the
    feet come together the performer is centered on the dot;
  - **changing direction:** the ankle is on the dot on count 8, and from
    count 8 to count 1 the leg in motion goes to the new direction.
- **Through a corner it is the foot that hits the dot, not the body**
  (owner, 2026-12-02). The body's center may take a different path from the
  feet:
  - the counts are moments, the landings: everything starts at count 8, goes
    from 8 to 1, and is done on 1. Nothing goes the new way before count 8;
  - on count 8 the foot lands on the dot, placed. Up to then the body is
    going the old way, on the old line;
  - from 8 to 1 the body goes in a straight line from where it is on count 8
    (half a step short of the corner dot) to where it is on count 1 (half a
    step past it). It cuts across the inside of the corner; it doesn't go out
    to the corner dot and round it;
  - the body is never outside the line it is traveling on: not on the far
    side of the old line before the corner, nor of the new line after it;
  - the leg in motion goes cleanly from where it is on count 7 to where it
    lands on count 1, by the shortest distance. It must not kick up in front
    first (owner, 2026-12-02). This is the default; "the back leg traces a
    and b" stays as the Round the corner option for square corners
    ("Direction changes" below). It bends out only
    as far as keeps the knees and feet from passing through each other
    (om-pose `body.change`'s `straight`, `KNEES_CLEAR`; `shortFoot` in the
    app's live changes);
  - squaring every corner is not the goal: only the feet are held to the
    dots;
  - why: the weight is 50-50 between the feet, so the body goes where the
    feet's midpoint goes. The placed foot never moves; the other foot is the
    one that crosses to the new path, and the body follows it by about half.
    The picture is seen on count 1 of the next move.
    Code: om-pose `turns.py` (`placed` keeps the old move's travel) and
    `body.change`'s `straight` (the cut).
- **Body center** is chosen on specific sets: the center of the body mass,
  between the two feet at the same step size the performer was coming from,
  is over the dot (weight 50-50 over it) rather than one foot.
- **Where it's set** (owner, 2026-11-11): the show default is "Dot marks"
  in Show settings, Performer defaults (foot on the dot unless changed). A
  set that differs will get it from a cue, once cues are stored again.
  Code: `core/performerDefaults.ts`.
- Code: `dotMode` in `core/marchers/planner.ts`, `"foot"` by default. The
  body is placed half the count's step behind the dot after every moving
  count, on the dot after a rest, and swings to the new direction during
  count 1 of a new move while the legs' fade stays centered on the
  boundary. `"body"` keeps the body's center on the dot at every count.
- The half step is along the line of travel only; the side-to-side offset of
  a foot from the body's center (about half the hip width) isn't modeled.

## On the platform of the foot

- **A close and backward marching happen on the platform of the foot**,
  with the heel about an inch off the ground (2026-10-09).
- Code: `window/performers/marchers/platformClip.ts`, applied when the clips
  are baked. Each foot tips down about its ankle, the toes counter-rotated to
  stay flat, and the body rises by what that drops the ball, so the ball stays
  put and the heel comes up 2.54 cm (`HEEL_LIFT`). Backward loops are on the
  platform throughout, a backward step-off rises onto it through its first
  half, and every close rises onto it as it starts (or stays up from a
  backward march) and comes down flat over the last fifth of the count, as
  the feet meet.

## Prep steps (transition steps)

- **The last count of every move is a platform step** (2026-10-09), closes
  included: the foot lands on the platform (the ball), heel off the ground.
  A "move" ends wherever the step changes: its direction (by 10 degrees or
  more), its size, or its gait, or a halt. A straight path that carries on
  across a page boundary has no end there.
- **The prep foot points halfway to the next direction** (2026-10-09), unless
  the paths differ by under 10 degrees. Examples: forward 8, then a backward
  slide right 8: the prep is 45 degrees to the left; forward 8, then a forward
  slide right 8: the prep is 45 degrees to the right.
- Code: for the winds from 16- to 4-to-5 a change of direction plays the
  handbook's clips (next section). Every other change of move (a size change,
  a drum's change of crab angle, a change into or out of mark time) is a live
  change (below, "Live changes"). Only when a live change can't be built is it
  a crossfade centered on the boundary (`core/marchers/planner.ts`), so at the
  prep landing the gaits are blended 50-50 and the residual leg turn is
  halfway. Turns of 10 degrees or more
  (`SHARP_TURN`) are changes of move; smaller drifts just ease. The
  crossfade's `prep` field names the loop time of the prep landing, and those
  rows bake with the platform lift peaked there (`prepName` rows,
  `platformClip.ts`): up over the 0.6 count before the landing, down flat
  over the half count after it.
- Not yet: a prep step when the move before the change was only a step-off
  (the fade then covers one count), and hand-made change clips (mark time
  into a move) keep their own feet.

## Wind direction changes (the Bluecoats handbook)

The owner found the winds' fades a glaring issue next to the crab's
stop-and-go (2026-11-10): the planted foot slid as the legs turned about the
body, and a reversal blended a forward step into a backward one, so the feet
shuffled for a count. Wind players now change direction as the 2017
Bluecoats visual handbook teaches ("Direction Changes", pp. 38-42; owner,
2026-11-10). The winds never stop-and-go; the percussion's reversals are
smooth where they can be (see "The crab step").

- **Turns of 90 degrees or less: placement, then cut the corner.** The last
  count of the old move is a placement: the foot lands on its platform,
  pointing halfway from the old direction to the new. Count 1 cuts the
  corner: the back leg goes up its own line to the planted foot, then out
  into the new path (the a, b, c triangle below), and lands with its toe on
  the new angle.
- **The handbook's angles.** Halfway is the quick rule; the Figure 8 blocks
  place on the right 45 instead of the left 45 out of a backward march into
  the left slide or the backward slide right, out of the left slide into
  forward, and out of the backward slide right into backward (with the right
  foot placed; a move ending on the left foot is the same, mirrored).
- **Bigger turns: a re-step.** The old move's last count places the platform
  (its prep landing), and count 1 re-articulates the step at the new move's
  stride in the new direction.
- **Nothing crosses in a reversal** (owner, 2026-11-10). Forward into
  backward or back, the feet are already a stride apart at the end of the
  old move, the count-1 foot on count 1's dot. That foot stays where it is
  and re-articulates at the ankle, not the knee: forward into backward it
  flexes on its ball back onto the platform; backward into forward it rocks
  onto the heel, toe up. On the way its heel peels 4 cm up off the ball and
  comes back down on the count (owner, 2026-12-03): the two poses are so
  alike that without it the marcher stood frozen for the count. A heel
  can't leave a planted ball on a straight leg, so the knee lets go about
  27 degrees with it. The placed foot stays planted and the body only
  shifts its weight. A reversal
  that also turns the hips (135 degrees) pivots each foot as a change
  instead.
- **The planted foot never slides.** Each count is an om-pose one-count clip
  built on its change-of-move foot model (`ompose.turns`, om-pose
  `docs/turns.md`): `place_`, `cut_` and `restep_`, between the forward and
  backward marches with the legs turned 0, 45 or 90 degrees either way, at
  every step size from 16- to 4-to-5 (`TURN_SIZES`; 2026-11-30). A size class
  plays the loops the app has there: 4-to-5 slides on the 5-to-5 slide, and
  4- and 5-to-5 march backward on the 6-to-5 backward march. The 8-to-5 clips
  ship with the main clips, the other sizes in their own pack (`turns/`),
  loaded only when a show needs a direction change at one of those sizes. The
  planner plays the nearest pair (`turnMove`) and turns what
  is left at runtime while the moving foot is in the air, about the standing
  foot (`turn_window`, `turn_pivot`). The placement rises onto the platform
  over its last 0.6 count; the cut and re-step come down over their first
  half (`platformClip.ts`).
- A change the grid doesn't cover (3-to-5, a size change on the same count,
  or one right after a step-off or another change, where the placement has no
  loop to come from) is a live change (below).

## Live changes

Every change of move that no shipped clip covers is built when a show needs
it (owner, 2026-11-30: no marcher, wind or drum, leg switches at a direction
change; the planted foot stays planted, the free foot steps the new way, a
step on every count). Code: `core/marchers/changeStep.ts` and
`window/performers/marchers/liveChange.ts`; the planner asks through
`PlanInput.liveChange`.

- **On the new move's first count**, from the old loop's pose at the boundary
  to the new loop's pose a count later. The foot planted on the count stays
  planted, turning from the old foot to the new about whichever of its heel
  and ball is lower; the other swings from the old loop's track onto the new
  one's, lifted clear of the floor and routed round the standing leg. The body
  blends from the old move carried on to the new leading in, so both ends keep
  their loop's speed as well as its pose. It's om-pose's `body.change`, the
  model behind its own change clips, ported: on the same loops it matches
  om-pose's clip within a centimeter at every joint.
- **Built from what plays.** The window samples the two loops on the skeleton
  as the shader draws them (leg turns, a blend of two sizes), runs the change
  on their joints and turns the joints back into bone rotations as om-pose's
  retarget does: legs by two-bone IK, feet by their heel, ankle and ball. Its
  ends are the loops' poses exactly, so it meets them without a jump. A
  backward march's end is on the platform, like the loop it meets.
- **Refused when it doesn't hold up** (`changeHoldsUp`): a planted foot
  sliding more than 3.5 cm past what its loops' own feet do (it was 2 cm:
  that refused changes for a centimeter, and the fade that played instead
  switches the legs, which reads far worse), a joint moving more
  than 1.6 times as far in a frame as in either loop (a pop), or the knees
  passing closer than 6 cm and closer than the loops' do. Then the old
  stop-and-go or crossfade plays.
- **Straight across where the legs can do it** (owner, 2026-12-02; "Foot on
  the dot" above). A live change is tried these ways in turn and the first
  that holds up plays (`LiveChanges.path` says which):
  1. `straight`: the body straight from its place on one count to its place
     on the next, the swinging foot the shortest way;
  2. `body`: the body straight, the foot on its own track (the shortest way
     would put one knee through the other);
  3. `tight`: as 1 with the knees let as close as 4 cm (`KNEES_TIGHT`).
     Knees that brush for a few frames read better than a body taken out
     to the dot and back: a crab reversal at 4-to-5 went 57 cm along its
     line round the corner;
  4. `part`: the body three quarters, half, then a quarter of the way to
     the line (`PART_WAY`);
  5. `round`: both as the two moves' lines go, round the corner.

  Asked to round the corner (Show settings), 2 comes before 1. Straight
  across, the standing leg straightens before the hips sink (`HIPS_LOW`).
  On the test show (fork #1406) none of the 188 goes round the corner.

- **The planted foot doesn't take the step** (owner, 2026-12-02: "the leg
  switch should be the left leg with the right leg planted"). At 4-to-5 a
  crab has the planted foot off the floor again before the count ends. It
  stays on its spot until the new move lifts it, then goes the shortest way
  to where the new move has it, from rest (`RELEASE_PACE`). Following the two
  moves' tracks took it 20 cm back out behind the body first on a crab
  reversal, which read as the right leg making the change. It arrives slower
  than the new move carries it on: at the move's full speed it bowed 16 cm
  out sideways on a 4-to-5 crab turn. Ways 1 to 3 are tried like this first.
  Where the legs can't pass, the knees come closer (`KNEES_TIGHT`) before
  the foot drifts (owner, 2026-12-03: "tight knees are fine"), and only then
  is it tried half way, then all the way, out on the moves' tracks
  (`RELEASE_TRACKS`, `ChangeOptions.tracks`).

- Each takes 10 to 100 ms to build, once per show (keyed by its loops, leg
  turns rounded to 2.5 degrees, the rest turned at runtime, and its starting
  count). A planning pass spends at most 150 ms on them (`LIVE_PASS_MS` in
  `Performers.tsx`); the rest are built between frames, and the marchers
  waiting on one fade there until it is built, then are planned again. A
  150-marcher show of random drill has about a thousand distinct changes:
  built inside the pass, they froze the window for most of a minute.
- **The body makes up a change's difference from the drill inside the
  change's own count** (`planner.ts`, the anchors). Spread back over the
  counts before it, the body left its line ahead of the change. And it makes
  it up as the clip travels, by how far along its own path the clip's
  travel is (`rootProgress`), not evenly over the count: a clip that
  stands and then goes (a reversal between two step sizes, backward at
  4-to-5 into forward) was taken 31 cm toward the dot and brought back.

## The halt (the close)

- In an 8-count move the right foot lands on count 8 and the left foot comes
  to meet it on count 1 of the hold (with a left step-off) (2026-10-09).
- The closing (back) leg stays on the straight line of travel all the way to
  the close and only turns out at the end; no "out and around" swing. The
  residual leg turn waits for the last fifth of the count
  (`HALT_TURN_START` 0.8 in `planner.ts`).
- The owner flagged a close that covered half the distance in a full count
  and so looked slow (2026-10-09): the closing foot should move at marching
  pace.

## Direction changes: round the corner or straight across

Two ways (owner, 2026-11-11). The show default is "Direction changes" in
Show settings, Performer defaults, straight across unless changed (owner,
2026-12-02: "we can keep [round the corner] as an option, but the way it
is now is the best"); a cue will change it from a count once cues are
stored again. Code: `core/performerDefaults.ts`, `directionChange` and
`turnStyle` in `planner.ts`.

The owner's picture: going forward into a left slide, the back leg starts
behind the performer and ends, on count 1, to the left of them. Take the
right triangle whose sides are the old line (side **a**, up to the planted
foot) and the way out to the side (side **b**); **c** is the hypotenuse
between them.

Either way the count before is the handbook's placement (`place_`): the
foot lands turned on the old line and the body keeps the old move's
travel. The two differ only in the leg in motion on count 1, and the body
goes straight across in both ("Foot on the dot").

- **Straight across** (the default): the leg takes the short side, **c**,
  the shortest way from where it is on count 8 to where it lands on count 1
  (`cut_`).
- **Round the corner** (the option): **the back leg traces a and b, not
  c** (owner, 2026-11-10). The foot comes to the other foot and then goes
  out: up its own line until it is level with the planted foot, then out
  to the new step, the corner rounded rather than a perfect triangle
  (`round_`). It is for the 90 degree changes (owner, 2026-12-02): om-pose
  builds `round_` only for a travel turn of 90 degrees (`ROUND_TURN`), and
  any other turn plays its cut.
- A change must not snap on the downbeat. Where no handbook clip fits (a
  change the grid doesn't cover) it is a live change (below): round the
  corner, its swinging foot goes up its own line first where the legs can
  do it; straight across, it takes the short side. Only where no live change can be
  built is it a crossfade centered on the count boundary (`crossfade` in
  `planner.ts`).
- A turn larger than `SHARP_TURN` (10 degrees) between counts is a change of
  move; smaller drifts ease the legs over half a loop.

## Slides

- **Slides face the 50** (2026-10-09). A slide toward the 50 yard line is a
  forward slide; a slide away from it is a backward slide, so the legs point at
  the 50 either way (`core/marchers/facing.ts`).
- The rule holds within about 10 degrees of sideways (`SLIDE_BAND`). Past
  that the feet flip as usual: the owner put the line between a 95 degree
  slide (still forward or backward toward the 50) and a 100 degree slide
  (flip the feet). Outside the 25 yard lines this matters most.
- The upper body always faces the audience; only the legs turn.

## The crab step

Percussion crabs instead of sliding (owner, 2026-11-09): the battery and the pit
(`isPercussionSection`). A slide turns the hips, which skews a carried drum; a
crab keeps the hips and shoulders square to the facing at every travel angle.

- **Hips never turn**, at any angle. The legs carry the direction, so each angle
  has its own clips: every 15 degrees from 30 to 150, and 10, 20, 160 and 170.
  The planner plays the nearest (`crabDirection`). Straight forward and back are
  the plain march, whose hips sway a centimeter or two each step; percussion's
  upper body glides over it instead (owner, 2026-12-10: a bass drum facing side
  2 traveling side to side wiggled with the shoulders). The composer moves the
  chest, arms, head and drum by the chest's average over one march cycle (two
  steps) minus where it is (`upperBodySway.ts`), so a steady march holds them
  still and a step off, halt or fade follows the chest's path, smoothed. The
  drum rides the chest, not the waist: the march also twists the waist about
  5 degrees each step, which swung a waist-carried drum 3.5 cm side to side.
- **The crossing.** The feet cross, the thighs don't: sideways the crossing
  foot lands at most 16 cm past the other, so the legs cross below the knee and
  the open step makes up the distance (up to 70 cm between the feet). The
  crossing foot lands in front up to sideways and behind on a back diagonal.
  Toward straight forward or back the two steps even out into a walk, hips
  still square.
- **Level body.** One hip height for every size and angle, 88.5 cm against
  90.2 cm at attention, so the step-off barely sinks and the head never bobs.
- **The feet** run on two straight rails along the travel, one each side of it
  and 14 cm apart sideways, with no swinging around, so the feet never share a
  line at any angle. Sideways, the lead leg steps out 30 degrees back from
  straight sideways, which leaves the other leg room to cross. The rear foot's toes pass
  close behind the front foot's heel. Heels are off the ground but close to it.
- **Big steps go airborne.** Past what the legs reach at that hip height the
  marcher leaves the ground for part of each count, like a jazz run, with the
  same relative leg motion. No step is too big: the step-size warning covers it.
- **Crab right off the left foot** crosses on count 1, with a prep step: on the
  count before, the right foot goes back and out of the way, then the left
  crosses in front to land on count 1.
- **Reversals are smooth** (owner, 2026-11-30, fork #1390): the owner
  preferred the old one-count fade's flow to the stop-and-go, but not its
  sliding feet. Crab left into crab right or back, straight back along the
  same line at 8- to 16-to-5, plays four counts with a step on every count
  and no foot moving on the floor (om-pose `crab_reverse`):
  - the old move's last count is its usual step, landing crossed on a
    sideways move, while the body starts slowing;
  - on the new move's first, the body eases out over the crossed foot and
    turns back, and the other foot takes a short step in toward it;
  - on the second the crossed foot uncrosses, the first full step the new
    way, and on the third the other foot crosses in front.

  The body follows one smooth curve through the four counts, so it slows into
  the turn and speeds out with no stop, and it's back on the dots when the new
  crab carries on. The new move needs at least three counts.

- **Other direction changes step on every count** (owner, 2026-11-30: no leg
  switch, no stop-and-go). A turning reversal (crab left into crab right on
  another line), a reversal at 7-to-5 or bigger, one into a new move of a
  count or two, a change of crab angle, and crab into forward or backward
  marching are live changes (below). The stop-and-go stays only for a change
  whose live change doesn't hold up (`changeHoldsUp`), as it was
  (the 2017 Bluecoats handbook, "Crabbing with direction changes"):
  - the old move's last count stops the weight on the left foot, which
    goes flat, and the right foot carries on a full step in the old step and
    path, to touch down without weight on the move's last dot (out of crab
    left it crosses in front of the left foot). The handbook has crab left's
    touch in line in front of the left foot; the owner chose the full step
    for both (2026-11-10), so every move reaches its last dot. Where the
    right leg can't reach that far with the body over the left foot, the
    body stops partway toward it;
  - on the new move's first count nothing moves;
  - on its second the right foot lifts on the "and" and lands on the count in
    the new step and path, swinging round in front of the left foot when it
    has to pass it.

  When the old move ends on the other foot (an odd number of counts) it's the
  same, mirrored: the weight stops over the right foot. The touching foot
  ends the old move on its last dot; the body, over or near the standing
  foot, is behind it through the still count and makes that up during the
  go, from the lift of the free foot, so it's back with the drill on the next
  count: up to 29 cm at 6-to-5, where spreading it over the rest of the move
  left the drums visibly behind the winds (owner, 2026-11-30).

- **Hands and drums** are the holds below, which replace the arms on every
  marching clip, crab included. Crab clips skip the platform lift: they're on
  the platforms already.

The clips come from om-pose (`docs/crab.md` there) and ship in their own files
per height class, loaded only for a show with percussion.

## Brass holds

- **Horns up means the bell faces front** (2026-10-09). Shows always play horns
  up for now; carry and trail exist so the poses can be checked (the Horn
  state setting). One day the show will set the position per count.
- **The brass triangle.** Arms in a slightly wider-than-equilateral triangle:
  right hand on the valve caps, left hand behind the valves, elbows out.
- **Carry, set and down are the same hold** (2026-10-09): the bell to the
  ground, the mouthpiece at eye level.
- **Trail** (2026-10-09): the instrument in the right hand only, bell
  backward, valves perpendicular to the ground; the left arm straight down the
  side of the leg, a closed fist with the thumb on top.
- Contras and sousaphones hold differently, and so does the French horn. The
  contra rests on the left shoulder with the loop outside the head; the right
  hand reaches across to the valves. Contra or sousaphone will become a choice
  on the Tuba section.
- Finish: gold lacquer by default, silver lacquer selectable.

## Woodwind holds

- **Carry** (2026-10-09), in the owner's words: "flutes are perpendicular to
  the ground so straight up and down in front of the performer body. the
  first key is eye level. hands make a triangle. clarinets are the same.
  Saxophones are just in front of them but rotated 90 degrees. bass clarinet
  same as saxes."
  - Flute, piccolo, clarinet and soprano sax: the tube vertical in front of
    the face, head joint or mouthpiece up, keys forward, the first key at eye
    level. The hands make a triangle: elbows out, forearms in and up to the
    tube, the left hand above the right (`holds.ts`).
  - Alto, tenor and bari sax and the bass clarinet: vertical just in front of
    the body, turned a quarter so the keys face the performer's right. The
    sax's bell then stands out in front of the body tube; the other quarter
    turn would push it into the chest. The mouthpiece sits at eye level. The
    hands stay where they play: the left on the upper stack from the left
    side, the right on the lower stack from the right.
- **Trail** (2026-10-09), in the owner's words: "trail is head joint towards
  the ground for clarinets and flutes, horn in the right hand. saxophones
  will be horn down by side parallel to the ground (long part of the
  instrument parallel like the brass)."
  - Every woodwind trail uses the brass trail's arms: the right arm straight
    down the side holding the instrument, the left arm straight down the leg,
    a closed fist with the thumb on top.
  - Flute, piccolo, clarinet and soprano sax: vertical through the right fist,
    the head joint or mouthpiece toward the ground.
  - Saxes and the bass clarinet: the body level along front to back through
    the right fist, mouthpiece forward. The bow and bell hang below the body
    tube, the sax's flare leaning outward, so the bell stays clear of the leg.
- **Flute and piccolo** (photos, 2026-10-09): horizontal to the player's right
  at the lips, angled a little forward and down. Both hands sit under the
  tube, fingers wrapping up and over onto the keys: the left hand by the face
  with its forearm across the chest, the right hand further out with the
  elbow down and out.
- **Clarinet:** down the center line, angled about 30 degrees out. The hands
  wrap the joints from the sides, fingers across the front, thumbs behind.
- **Saxophones** (photos, 2026-10-09): centered in front of the body, not to
  the side. The neck brings the body out in front of the mouth, the body runs
  straight down to the bow at the stomach, the keys face forward, and the bell
  sits on the player's left of the body tube, opening forward and up. The
  hands wrap from the sides: left hand on the upper stack, right on the lower,
  elbows out.

## Battery holds

- **Carriers:** snare, tenors and bass hang from shoulder hoops over the
  shoulders with a plate on the belly.
- **Snare and tenors** (2026-10-09): matched grip. Palms down, forearms level,
  hands just behind the back rim, sticks angled in from each side to meet near
  the center a little above the head.
- **Tenors** (photo of a Dynasty six-drum set, 2026-10-09): sixes. The 6 and 8
  inch shots sit in the middle nearest the player by the carrier bracket;
  drums 1 (10 in) and 2 (12 in) in front of them; drums 3 (13 in) and 4 (14 in)
  wrap round at the player's right and left. The smaller drum of each pair is on
  the player's right (#1090, 2026-12-23; the first version was mirrored). Heads
  level, shells nearly touching. The right hand covers drum 1, the left drum 2.
- **Bass drums** (photo, 2026-10-09): carried high, the top near eye level.
  Upper arms down, forearms forward at the hips, the hands beside the heads
  below the center, the mallets angled up and forward to the center of each
  head. A line spreads its sizes from 18 to 32 inches.
- **Cymbals:** a pair at chest height, plates vertical.

## Color guard and props

- Equipment basics: 6 ft flag, swing flag, double swing flag, weapon (rifle),
  sabre.
- **Color guard names and poses come from modern color guard** (WGI and
  DCI choreography), never from military drill (owner, 2026-12-11 and
  2026-12-12). Port arms and present were military terms; the 3D View
  dropped them on 2026-12-12 (shows that stored them play right flat and
  vertical).
- A drill rifle is painted solid white, so it must never read as chrome
  (owner, 2026-10-09).
- **Right flat** is the rifle's resting position and every rifle
  performer's with no Position cue (owner, 2026-12-12; replaces the
  2026-10-09 carry's grips): level across the front of the body at the
  waist, butt out past the right hip, tip to the performer's left. The
  right hand is under the rifle at the neck (where the butt meets the
  middle), palm up; the left hand on top of the edge of the tip, palm
  down; the wrists below the elbows. Label "R flat".
- **Left flat** (owner, 2026-12-12): the same line, the hands traded. The
  left hand is under the rifle a third of its length back from the tip,
  palm up; the right hand on top of the butt, palm down. Label "L flat".
- **Vertical** (first take, 2026-12-11, named 2026-12-12; it was
  "present"): the rifle stands on the body's center line, muzzle up, its
  top toward the performer, a hand's width in front of the chest. The
  right hand holds the wrist of the stock near the belly button and the
  left the fore-end at chest height, each wrapping the rifle from its own
  side. Not yet checked by the owner. Label "Vert".
- **The flag's flats are at elbow height** (owner, 2026-12-15): "the flat
  should always sit at elbow height." The pole of flat right and flat left
  crosses the body's center at the height of the elbow with the upper arm
  hanging (`ELBOW_HEIGHT` in `core/instruments/arm.ts`), for every body and
  height of performer, and every toss that starts or is caught in a flat
  does so there. The same day the owner confirmed that the pole is 6 ft in
  total and that some silk lying on the ground in a flat is fine. This is
  the flag's rule only: "leave rifle and sabre flats where they are" (owner,
  2026-12-15), at the waist.
- **A spin flings the silk out** (owner, 2026-12-21): with the flag on the
  performer's right, "the top of the flag is falling down and the momentum
  should apply centripetal force". In a spin the cloth stands out from the
  pole and trails it all the way round; its weight hardly shows
  ([props-spec.md](props-spec.md) section 7).
- **In profile, a drop spin's silk is parallel to the sideline** (owner,
  2026-12-21: "from the profile view it should be pretty much entirely
  parallel with the sideline"). The silk stays in the plane the pole turns
  in, a line from the side and open from the front. Double time does the
  same (the builder's reading).
- **In a toss the silk is parallel with the sideline** (owner, 2026-12-22):
  "in a toss the fabric is almost entirely parallel with the sideline", not
  moving "forward and backwards towards the front and back". It stays in the
  plane the pole turns in; in a 45 toss that plane is the tilted one (the
  builder's reading).
- **In a toss the silk is wide open** (owner, 2026-12-30): "they should
  fully expand in the air so we can actually see what is on the flag". It
  stands square to its pole from just after the release until the hands
  come to catch it, however fast it turns.
- **A flag's silk has momentum** (owner, 2026-12-15): it "needs some
  movement and should have some physics". It carries on past a stop, swings
  back and settles, and it isn't to look "a bit stiff". "If it ever hits the
  body it adjusts appropriately to it (it shouldn't but if it does)." It
  must not flip over the pole when a toss is let go: it goes around. "The
  flag can't go into the ground", though some silk lying on it in a flat is
  fine, as above. Standing still in carry it falls most of the way down its
  pole, 55 degrees below level. How it is done:
  [props-spec.md](props-spec.md) section 7.
- A rifle toss trades the hands over and under (owner, 2026-12-11). It
  leaves the hands in left flat's grips and is caught in right flat's
  (`RIFLE_GRIPS` in `core/guard/rifle.ts`, one definition for both the
  positions and the toss). The prep takes the hands from the position the
  performer is in to the release grips.
- **A toss is thrown by its number** (owner, 2026-12-12). On rifle and
  sabre a toss is chosen by its number, and the number is its rotations: a
  1 turns once in the air, a 6 six times. Up to a 10 for now.
- **The number sets the height** (owner, 2026-12-12): "the height needs to
  be dynamic; it changes based on the height of the toss." And on how high:
  "think about if a human could actually throw it 40 ft high. no, i'd guess
  max is more like 25-30 ft." So each number has a height, whatever the
  count it is caught on: the peak of the rifle's balance point above the
  floor, in feet, 1: 5, 2: 6, 3: 7.5, 4: 9.5, 5: 12, 6: 15, 7: 18, 8: 21,
  9: 24, 10: 27 (`TOSS_PEAK` in `core/guard/arc.ts`, the one place a toss's
  height is written). The 10's cap of 25 to 30 ft is the owner's; the lower
  numbers are a first take he will tune. The time in the air does not set
  the height: a toss cued a little long goes a little higher, a tenth of
  its rise at the very most, and one cued short a little lower. A 6 peaks
  at about 15 ft whether it is caught on 3 counts or 4.
  _Superseded the same day:_ a first table of times in the air per number,
  from which the height followed; it put a 10 at 40 ft.
- **Every catch is on a beat, never on an "and"** (owner, 2026-12-12). The
  time in the air follows from the height, so the count a toss is caught on
  depends on the tempo: the performer "could just rotate the rifle faster",
  and a 6 at 120 bpm "would not take the full 6 counts". At fast tempos the
  counts usually match the number. A cue's length is the counts from the
  release to the catch. A number's natural time in the air is free fall for
  its height, and the length it takes at a tempo is that time in whole
  counts, a count at least, an exact tie going to the fewer (`tossCounts`:
  at 120 bpm a 1 is 1 count, a 4 is 2, a 6 is 3 and a 10 is 5). A cue
  dragged shorter or longer keeps its number's height and falls faster or
  slower than a real toss; the scrub page says when that is far off.
- **The dip** (owner, 2026-12-12): "one thing we are missing is the count
  before the toss there is a 'dip'. the left tip of the rifle and hand go
  down, to a 45 degree angle to the ground. then the butt of the rifle and
  the right hand go up 45 degrees to 'prep the toss'." So on the count
  before a rifle toss is released the rifle is tilted 45 degrees to the
  ground in the plane facing the audience, the tip (on the performer's
  left) and the left hand down, the butt and the right hand up, the hands
  on the release grips. It gets there from the position the performer is
  in over the half count before, and from the dip the right hand drives the
  butt down and the left lifts the tip: the rifle swings up through level,
  gathering speed, and leaves the hands a count later, turning on the same
  way in the air. Every numbered rifle toss has the dip, a 1 included. Its
  prep is a count and a half.
- **A toss is caught into a position, and the performer stays there**
  (owner, 2026-12-12). When a piece is caught the arms are already down in
  the catch position: the hands are on its grips, at its height, a quarter
  count before the piece arrives. There is no catch and then a settle, and
  the hands do not go back to an earlier grip: "it should stay in the catch
  grip after a catch." A rifle toss is caught in right flat. The performer
  holds the catch position until their next lasting Position cue.
- **A hand that trades faces goes round the rifle** (owner, 2026-12-12). A
  hand that is on top of the rifle in one grip and under it in the next
  lets go, goes round the outside of the wood and takes it again; it never
  passes through. Two hands do not let go together while the rifle is held:
  the hand on top goes first, and one hand always has it.
- **Two moves back to back never pop** (owner, 2026-12-12). A move starts
  from wherever the performer is: the catch position of the move before
  it, with as much of its prep as there is time for.
- First takes (2026-12-11 and 2026-12-12), to check against video before
  they are rules: the rifle toss turns clockwise as the performer sees it
  (the right hand pushes the butt down, the muzzle comes up on the
  performer's left and goes over the top); vertical as above; the elbows'
  hang in right flat and left flat (down by the sides and a little back);
  each number's time in the air and height; where the dip sits in front of
  the body; the flag drop spin's hands work at the tape where
  the silk starts and the pole turns about it. Each move's comment in
  `core/guard/` says what it follows.
- **Watching a toss** (owner liked the look, 2026-12-21).
  The head and neck follow the piece up and back down. A higher toss
  lifts the chin farther. The head keeps moving as long as the piece does,
  and the performer watches it into the hands. See [Body work](guard/README.md#body-work).
- While a rifle or any other piece is in the air (owner, 2026-12-11): the
  left arm is straight up and the right arm straight down by the right leg,
  on the outside of the leg, with blade hands (all fingers touching and
  together). This is the rule for every toss of every piece unless a toss
  has free-hand work of its own (`READY_ARMS` in `core/guard/pose.ts`). The
  palms face in toward the body. The hands open to blade hands within a
  sixth of a count of the release and close on the piece as it comes into
  them ("The guard's hands").
- **In a drop spin the free arm is by the performer's side** (owner,
  2026-12-12): "the drop spin for flag and rifle, the free arm should be by
  their side". Whenever a hand is off the piece in `flag.dropSpin` or
  `rifle.dropSpin`, its arm hangs straight down from the shoulder outside
  the leg, a relaxed blade hand with the palm to the thigh (`SIDE_ARMS` in
  `core/guard/pose.ts`). It goes there as the hand lets go and comes back
  only to take the piece again. `rifle.leftSpin` does the same with the
  other arm; that is the builder's reading, not the owner's words.
- **A flag drop spin slides in to the choke** (first take, 2026-12-19; not
  owner-ruled, pending the owner). The pole turns from the first click and
  the right hand slides along it to the choke over the first two counts,
  nearly there by count 1, or over the first count of a 2-count spin
  ([guard/flag.md](guard/flag.md)).
- **The same is applied beyond the two spins the owner named** (first
  take, 2026-12-14; not owner-ruled, pending the owner): the pushing hand
  of `sabre.dropSpin` and `sabre.leftSpin`, the free arm of the rifle's
  double times between counts, and the right arm all through
  `sabre.flourish` are by the side in the same way. The flag's double time
  does the same since 2026-12-14: the right hand keeps the pole and the
  left arm is by the side between counts ([guard/flag.md](guard/flag.md)).
- While a piece is in the air the arms keep their full thickness: no part
  of an arm may wring about its length or flip half a turn on the way from
  one grip to the next (owner, 2026-12-11; checked for every move in
  `marchers/__test__/guardArms.test.ts`).
- A swing flag is held in one hand. Two swing flags are one in each hand. At
  rest both wait at down 45, arms out and down at 45 degrees with the pole
  running on from the hand, ready to start swinging (owner, 2026-10-09).
- **Swing flag work is circular and flat to the audience, and the arms bend**
  (owner, 2026-12-21, on the first take: "the arms are straight the whole
  time"; it is "typically more circular parallel to the front sideline so
  the audience sees the flag"). The pole turns in the plane parallel to the
  front sideline. The arm is long as the flag goes out and folds as it comes
  over and across the body.
- **A swing flag has momentum** (owner, 2026-12-22, of the low sweep and the
  reverse circle: "Momentum looks all wrong"). No figure turns at one speed:
  it winds up, gathers from rest, whips through the bottom, floats over the
  top and slows to its stop. The silk has a way of its own too: as the pole
  brakes and turns back the silk carries on past it, goes round the pole as
  one sheet and trails on the other side, and after the stop it falls to hang.
- **A swing flag is as often one as two** (owner, 2026-12-21). One flag has
  work of its own, not half of a pair's: it crosses to the other side of the
  body, and the free arm finishes the line out to the side.
- Swing flags have positions and moves of their own (the builder's names
  and counts, 2026-12-21): down 45, up 45, side and high; a circle, a
  reverse circle, a low sweep and over the top; and a toss, 1 or 2. A pair
  goes the same way round, one flag a quarter turn behind the other.
  (The owner, 2026-12-21, turned down the pair in opposition and the way its
  flags moved.) Both silks fly open and flat to the audience, behind their
  poles, and never fold up edge on or wind round them. In the low sweep a
  pair's two swing the same way side by side. The 6 ft
  flag's positions and moves don't fit a swing flag. Details and what is for
  the owner to look at: [guard/swing.md](guard/swing.md).
- **The legs work too** (first take, 2026-12-30, for the owner to look at):
  a guard who stands bends their knees into a toss, deeper the higher it
  goes, and again at the catch; under a swing flag the weight goes from foot to
  foot. The upper body stays upright. Not while marching, and the lowest
  tosses are all arms. [guard/README.md](guard/README.md), "Body work".
- Flag and Color Guard sections carry the 6 ft flag and Rifle sections the
  rifle. The 3D window's Guard equipment preview puts any one piece in
  every guard section's hands, to see the others; it is never saved, starts
  on Follow cues and doesn't change which cues fit (`guardEquipment` in
  `window/sceneStore.ts`, performer-behavior.md section 7.5).
- The front ensemble and speakers are equipment items, not performers: they
  need geometry but don't march. Whoever stands on an instrument's playing
  spot plays it, on the field side facing the audience (owner, 2026-11-11;
  instruments.md §6).

## The guard's hands

Performers who handle guard equipment have hands with fingers and a thumb
(`core/marchers/hand.ts`; first take, 2026-12-30, not yet reviewed by the
owner). A hand is closed on the piece while the move says it has it and a
flat blade hand while it doesn't:

- closed all the way on a pole, a sabre or a swing flag, square round a
  rifle's stock, and nearly flat under a rifle's butt;
- it closes over the last seventh of a count before a catch and opens over
  the sixth after a release;
- it keeps its way round as the piece turns in it as far as a forearm goes,
  then loosens and takes the piece the other way round.

Nothing about the holds or the arms changed for it: only the hand is rolled
to lie on the piece (`marchers/handGrip.ts`).

## What the models can't do yet

- The band's hands are mitts and can't curl their fingers, so holds place
  the wrist about a hand's length from the tube and let the fingertips reach
  over it. The block bodies (low quality) have box hands, the guard's too.
- The bass drum arms are one pose for every drum size.

## Counting and facing

Rules the owner set while designing show-authored cues (2026-10-10). The
planner plays the Feet and Facing ones (next section); the rest wait for
their channels.

- **Counts are inclusive, the way staff count.** "A 3-count horn move ending
  on 7" is 5, 6, 7: the motion starts on the moment of 5 and is in position
  on 7. A change can be given as its start count or as its length.
- **A state lands on its count.** "Horns up on 7" means in position on 7; the
  motion comes before it.
- **Spin timing.** By default a spin turns whole loops from its first
  click, holds its first pose for what is left of the cue, and blends from
  and to the position underneath in a quarter count at each end. Some
  spins have their own changes or ways in and out ([guard/README.md](guard/README.md)).
- **Rifle and sabre flourishes** (first take, 2026-12-19). A flourish
  takes half a count to enter and half a count to leave. It fits as many
  whole figure eights as it can at two counts each, then divides the time
  between the changes evenly among them. A four-count cue plays one figure
  over three counts. A five-count cue plays two at the written pace. Under
  three counts the performer changes in and back without turning.
- **A toss counts from its release to its catch** (owner, 2026-12-12). A
  toss of length L on count c is released on the click of c and caught on
  the click of c + L: L whole counts in the air, the catch always on a
  beat. The prep comes before the release. See "A toss is thrown by its
  number" under "Color guard and props".
  _Superseded 2026-12-12:_ the 2026-10-10 rule that "a 3-count toss on 1
  releases on 1 and catches on 3, and the hold resumes on 4", with a catch
  half a count early if the move said so.
- **Facing is the whole performer.** At rest the feet point where the facing
  says. Moving, the upper body holds the facing and the legs do the most
  logical thing: facing the backfield and moving back is a forward march;
  facing the back right corner and moving to it is a forward march; a slide
  is the upper body holding its facing while the legs travel elsewhere.
- **Pace and technique** (2026-10-10). The dots say where a marcher goes,
  not how: in half time, dots 8-to-5 apart per count are 4-to-5 strides. On a
  hold the default is to stand; mark time is a technique chosen for the hold.
  The heel lands exactly on the count, built into the clips, not a setting.
- **Battery rest positions** (2026-10-10). Sticks in: both sticks together
  just above the drum, parallel to the head, about 2 inches above it. Sticks
  down: by the sides, pointing mostly down.
- **Rifle drop spin** (2026-10-10): right in front of the body; the tip moves
  counterclockwise from the performer's own view, one turn per count.
- **Kneel** is on the right knee with the left foot flat, unless its cue
  turns it or changes the foot; no sit or lie down for now.
- **Lower body** (2026-12-31). A lunge goes toward any point on a circle
  around the performer, and so does a kneel's front foot. A bar lunge is a
  lunge with the upper body tipped over like a bar: one straight line from
  the top of the head to the ground, at the angle of the straight leg. The
  dance positions of the feet are 1 to 6, each with its pliés, and there are
  ronds de jambe. See
  [performer-behavior.md](performer-behavior.md#lower-body).
- **Drum majors** hold their hands in front for now; conducting comes later.

## Pace, holds and facing in the planner

How the planner plays the Feet and Facing cues (2026-10-10). These are the
engineering reading of the rules above, for the owner to confirm or
correct; `core/marchers/planner.ts` and `core/marchers/cueInputs.ts` hold
them.

- **A Feet setting starts with the step that lands on its click**
  (2026-10-10). A pace or technique cue on count 17 governs the step whose
  heel lands on 17.
- **Half time** (2026-10-10): one stride every two counts, covering two
  counts of dots, played at half the clip rate. Strides pair from the
  start of each run of moving (or holding) counts, so an 8-count move is
  four strides landing on 2, 4, 6 and 8, the last on the set, and the close
  takes a stride's two counts. An odd count left over is a one-count stride
  of its own. The step-off still starts before the first count.
- **Double time** (2026-10-10): two strides a count, landing on the click
  and the "and", each covering half the count's dots; the close takes half
  a count.
- **A pace change inside a move** fades from one gait to the other over the
  first stride of the new pace, keeping the loop's step (2026-10-10).
- **Mark time on holds** (2026-10-10) plays on every hold count while the
  Feet say so, whether or not the rest of the band moves; stand is the
  default. High mark time plays mark time until it has its own clips.
- **One foot per move** (2026-10-10): a move steps off on the foot the Feet
  say on its step-off count. Changing the setting mid-move takes effect at
  the next step-off from a halt.
- **Facing angles** (2026-10-10): 0 degrees faces the audience, 90 side 2,
  180 the backfield, 270 side 1. A point is faced from where the marcher
  stands. Direction of travel faces the way the path points at that instant
  (2026-12-22): even through a curve, at once at a corner, as the 2D field
  does. The feet go by the whole step's direction, so they march straight
  ahead. A hold keeps the last direction.
- **Turning** (2026-10-10): the whole performer turns over the Facing
  transition, the short way round. A snap turns in fixed time, about 0.2 s
  ending on its click, at any tempo (2026-10-11, the glossary's snap).
- **Slides face the 50 with the front facing only** (2026-10-10). With any
  other facing the legs march forward when the travel is within 90 degrees
  of the facing, backward past it, and slide within the slide band of
  sideways. The upper body facing the audience ("Slides") is the Facing
  default.
- **A lower body cue stands the feet** (2026-12-31): in a kneel, a lunge, a
  plié or a dance position, and on the way in and out, nobody marks time. It
  shows only while the dot holds. A performer who halts under one goes down
  once they have stopped, and everybody is up by the count they step off.
