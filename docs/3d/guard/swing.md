# Swing flags: positions and moves

A swing flag's and double swing flags' positions and moves as built in
`apps/desktop/src/view3d/core/guard/swing.ts`, with the rules each follows.
How the move system works is in [README.md](README.md). Everything here is
dated 2026-12-21, and the momentum 2026-12-22. The owner set its direction:
circular work, parallel to the front sideline, with arms that bend, for one flag as much as
for two. The owner settled the move names, the circle's
counts, the low sweep and the free arm on 2026-12-22; the sizes, the toss and
the other counts are a **first take** until the owner or a guard instructor
has checked them. The names are modern color guard
(WGI and DCI). Directions are the performer's own: "right" is the
performer's right.

## What a swing flag is here

A swing flag is a 52 in pole held in one fist at its end, with a 44 by 66 in
silk sleeved along the top 44 in (`SWING_FLAG` in
`core/instruments/guard.ts`). A single swing flag is in the right hand; the
left arm hangs relaxed at down 45 and is out to the side in everything else. Double swing flags put one in each
hand; the left flag rides the left hand, the right one's mirror image.

Swing flags are a guard equipment of their own for cues: an Equipment cue
for a swing flag or for double swing flags gives the performer the `swing`
carry (`PerformerCarry` in `packages/core`), and the Position values that fit
them are the `swing.*` values below. The 6 ft flag's values don't fit them:
its positions and moves are two hands on a long pole, and on a swing flag
they put the second pole of a pair through the body. A cue a show stored
before this, such as a flag drop spin for a performer handed a swing flag,
still loads: compile leaves it out for that performer with an
`equipment_mismatch` note, the note any Position cue for other equipment
gets. If it fits nobody, compile also flags `fits_nobody`. The performer
keeps the position underneath, down 45 by default.

One set of values serves both. In the 3D View they are two guard families,
`swingFlag` and `doubleSwingFlag`, that share their values' prefix (`swing`,
`GUARD_VALUE_FAMILIES` in `core/guard/index.ts`). Each plays a value its
own way (`guardMoveIn`): a single flag with the right hand, a pair with
both. A move's counts are the same in both, so the planner, which doesn't
know the piece, plans by the single flag's.

## How every pose is built

One wheel (`WHEEL`), seen from the front. The pole's angle in the plane
across the body is the only number a pose has: 0 out to the right, 90
straight up, 180 across the front to the left, 270 straight down. For each
angle the wheel gives the right wrist's place, the elbow's side and how far
the pole leans to the front. A position is the wheel held at an angle, a
circle is the wheel turned, and a sweep is the wheel swung between two
angles, so they join without a change of arm.

- **The arm is long outside and folds inside.** The elbow is open about 140
  degrees out to the side, passes 100 as the pole crosses the front and
  closes to about 80 as the pole points straight down, the hand near its own
  shoulder so the tip clears the turf. Then it opens again.
- **The hand's path is not a circle about the shoulder.** It goes up the
  side, over in front of the forehead, down past the chest and back out.
- **The elbow** sits back and down with the arm out, and out to the side
  with the arm folded or up.
- **The pole leans to the front** 7 degrees or so over the top and 20 at the
  bottom, clear of the legs and of a free arm behind it.
- **The silk's face** points to the front all the way round. The right
  flag's pole rolls in the fist to keep it there. Near down 45 the silk is
  rolled a little behind the pole (`HANGS_BACK`): hanging straight in, it lay
  in front of the feet and a performer marching at rest walked into it. The
  left one of a pair is fixed to the hand. In a position the hand is turned to
  face its silk to the front (`leftHeld`); in a figure it rolls with the arm
  (`leftOn`), since held to the front the wrist would wind up a whole turn
  each circle, and the cloth finds its own side (below).
- **The silk flies open and flat** in the plane the pole turns in, trailing
  it (owner, 2026-12-21, of a pair's: the flags' animation was messed up). Each
  figure says so (`GuardMove.silkInPlane`), as the 6 ft flag's drop spin does.
  Without it the cloth folded up edge on and wound round the pole. When the
  pole turns back the other way, the sleeve rolls over on it and the silk
  trails on its other side ([Momentum](#momentum)).

A single flag's free arm (`FREE_LEFT`) is out to the side, below the
shoulder, with a soft elbow. The flag passes in front of it.

The left hand is never carried by the right pole in a change (`Pose.free` in
`pose.ts`): it goes its own way through the body's space.

## Momentum

The owner, 2026-12-22, of the low sweep and the reverse circle: "Momentum looks
all wrong". Every figure had turned at one speed from a dead start to a dead
stop, and the silk jumped to its other side as the pole turned back, folded in
half.

- **A figure is played as one run**, not one loop over and over
  (`GuardMove.run`): its first loop gathers and its last slows.
- **A turn** (`swungTurn`) winds up 12 degrees the other way, gathers over 0.9
  of a count and slows over the last 0.8. Between, its speed goes as a
  pendulum's (`GRAVITY`): a single flag's circle goes at least half as fast again
  through the bottom as over the top. A pair is a quarter turn apart, so
  together the two weigh less one way or the other and vary less.
- **A sweep** (`swungBetween`) is a pendulum: still at each end, quickest
  through the bottom.
- **The silk goes on past a pole that brakes.** A swing flag's sleeve has a side
  of its own (`roll` in `silkSprings.ts`), carried back from where the pole goes
  and on ahead as it brakes, that goes round the pole at up to 12 rad/s by the
  performer's front; the cloth goes round after it as one sheet. Where the pole
  is slow the silk falls to its low side.

- **From 5 loops a circle is steady in the middle** (`steadyTurn`): it gathers
  over the first two and slows over the last two, and every one between is the
  same, so it can keep on until the next cue.

## Positions

| Position | Id             | The pole's angle      |
| -------- | -------------- | --------------------- |
| Down 45  | `swing.down45` | −45: the default      |
| Up 45    | `swing.up45`   | 45                    |
| Side     | `swing.side`   | 0, level              |
| High     | `swing.high`   | 90, over the shoulder |

A pair holds both, mirrored: up 45 is a high V, side a T. There is no
position straight ahead: a pole pointed at the audience hides its silk.

## Moves

| Move           | Id                    | A loop   | One flag                                                                         | Two flags                                                                             |
| -------------- | --------------------- | -------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Circle         | `swing.circle`        | 2 counts | From down 45 out, up, over the head, in across the front, down and out           | The same way round, the left a quarter turn behind the right                          |
| Reverse circle | `swing.reverseCircle` | 2        | The same wheel the other way, down and in across the front first                 | The other way, the right a quarter turn behind the left                               |
| Low sweep      | `swing.lowSweep`      | 2        | A pendulum from down 45 up to 35 degrees below level on the other side, and back | Both swing the same way, side by side: the right goes over first, and comes back last |
| Over the top   | `swing.overTop`       | 4        | From down 45 up and over to down 45 on the other side, and back over             | Their V goes over: the right to down 45 on the left side, the left to up 45, and back |
| Swing toss     | `swing.toss`          | —        | Thrown by its number, 1 or 2, from up 45; caught in down 45                      | The right flag is thrown; the left holds down 45                                      |

Each figure is a spin: it loops from its first click and settles over its
last quarter count. A cue's default length is 4 counts for each: two circles
or low sweeps, one trip over the top and back.

- **A pair's flags follow each other**, a quarter turn apart in every turn
  and going the same way. That is the V they wait in at down 45, so a figure
  starts and ends in it. The first take had them half a turn apart: both
  forearms crossed the chest at once and both silks hung in front of the
  performer.
- **A pair's low sweep** starts and ends in the V. On the first count the right
  flag swings over to the left one, which lifts a little and waits; then both
  swing together, a count each way; on the last count the right goes back alone.
  A cue of 2 counts is only the right's swing over and back. Rocking the V from
  side to side, as it first did, stopped one pole straight down while the other
  was level: a wiper, not a swing.
- **The flag that leads passes in front.** The two poles cross once a circle,
  overhead. There the leading hand is up to 7 cm further to the front and the
  following one up to 12 cm nearer the body (`PARTED`), and their poles lean
  apart a little (`LEANS_APART`). The other way about, the leading silk trailed
  through the head and the other arm. Going over the top and back they trade
  as they turn round.
- **Into or out of up 45, side and high** a figure changes over half a
  count, and a low sweep three quarters out of high (`entersFor`): every figure
  starts at down 45 from rest, and a quarter count snapped the pole there. That time comes out of the cue: 4 counts from up 45 back to up 45
  has room for one circle, and 5 has room for two. Over the top is one loop
  of 4 counts, so from any of those it needs 5: a 4 count cue there goes to
  down 45 and back without it (`HornPlan.short` says so).
- **The swing toss** has a count and a half of prep: it dips in, folds a
  little, swings out and up at an even pace and lets the pole go at up 45, no
  faster than the air carries it on (2026-12-22: it used to snap the last
  55 degrees in a fifth of a count and brake as it left the hand). A bigger
  toss is driven harder by the right hand alone. It turns in the
  plane across the body about the middle of the pole (0.6 m from the fist,
  `TOSS_BALANCE`), to 8 ft for a 1 and 11 ft for a 2 (`TOSS_PEAKS`). The
  throwing hand waits out to the side, open.

## Not built

- **A pair's mirrored circles**, both flags over the head and down the middle
  at once: the two poles meet on the center line on every turn unless one
  hand works well in front of the other.
- **One flag of a pair circling while the other holds**, and changing hands
  with a single flag.
- **A toss of both flags at once**, and a toss caught in another position.
- **Flips, wraps and wrist rolls** (a figure the fist turns in): the hand
  mesh has no wrist joint to show them.

## How they are checked

- `core/guard/__test__/swing.test.ts`: every figure passes `checkMove` at 3,
  4 and 8 counts between any two positions, in both families, and the toss
  out of every position as a 1 and a 2 with every prep; the pole stays within
  about 20 degrees of the audience's plane; a circle folds and opens the arm;
  every figure starts and ends slow and never jumps in speed, and a circle is
  half as fast again at the bottom as over the top; a pair's poles stay a
  quarter turn apart round every turn, the leading one in front, and both
  stay out of the body, off the ground and apart through every move between
  any two positions (the poles 6.5 cm apart at the nearest).
- The registry tests (`positions.test.ts`, `guardArms.test.ts`,
  `hornRows.test.ts`) take both families in with the others. On the real
  body the fastest bone turns 36 degrees in a sample (the limit is 40).
- `window/performers/__test__/swingSilks.test.ts`: through the real bake,
  standing and marching, each silk of a swing flag and of a pair stays out
  of the body and the ground, and each pole out of the body, in every
  figure and the toss; round the circles each silk flies at least 65% open and
  behind its pole; in every figure each silk is never less than 45% open, goes
  round its pole without a jump and hangs a count and a half after; a pair's two silks draw the same at a count jumped to
  as played.
- The two silks of a pair don't know of each other: where the leading one
  trails over the other it can pass through it.

## Settled with the owner (2026-12-22)

- The names: circle, reverse circle, low sweep, over the top and toss.
- A circle takes 2 counts.
- A pair swings side by side in the low sweep.
- A single flag's free arm is out to the side while the flag works.

## For the owner to look at

- The toss's heights (8 and 11 ft), and whether a swing flag is thrown higher
  than a 2.
