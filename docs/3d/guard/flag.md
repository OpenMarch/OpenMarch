# Flag: positions and moves

The 6 ft flag's positions and moves as built in
`apps/desktop/src/view3d/core/guard/flag.ts`, with the rules each follows.
How the move system works is in [README.md](README.md). Everything here is
dated 2026-12-12 and is a **first take** until the owner or a guard
instructor has checked it against video.

Names and technique are modern color guard (WGI and DCI). Directions are the
performer's own: "right" is the performer's right.

## What changed for existing shows

- **Carry is the default.** A flag performer with no Position cue used to
  stand presented: the pole leaning forward from the belly button, both hands
  on it. They now stand at carry: the pole upright at the right side, one
  hand on it. Every flag performer in every existing show changes.
- `flag.set` is now `flag.carry`, and `flag.port` is `flag.rightShoulder`. A
  show that stored the old ids opens as before
  (`CUE_VALUE_ALIASES`). Port was read as right shoulder because both are the
  two-handed ready position in front of the body that work starts from.
- `flag.toss1` is now `flag.toss`, thrown as a 1.
- Swing flags and pairs of swing flags play no flag move or position: they
  have positions and moves of their own ([swing.md](swing.md), 2026-12-19),
  and a flag cue stored for one of them is skipped, leaving down 45 unless
  another swing cue applies.

## Positions

The model's pole is 6 ft. Its tab (the tape where the silk starts) is 37 in
above the bottom cap, so the silk covers the top 35 in.

| Position       | Id                   | The pole                                                                                     | The hands                                                                 |
| -------------- | -------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Carry          | `flag.carry`         | Upright at the right side, the bottom cap 4 in off the ground                                | Right at the tab by the hip, arm hanging. Left arm down, off the pole     |
| Right shoulder | `flag.rightShoulder` | Upright on the center line, the bottom cap at the belly button                               | Left on the cap. Right up the pole at mouth height                        |
| Left shoulder  | `flag.leftShoulder`  | As right shoulder                                                                            | Traded: right on the cap, left at mouth height                            |
| Front angle    | `flag.frontAngle`    | Tipped 45 degrees forward from the belly button                                              | Left just above the cap, right a forearm up the pole                      |
| Back angle     | `flag.backAngle`     | Tipped 45 degrees back over the right shoulder, leaning further right than back              | In front of the chest, the right just under the tab                       |
| Right angle    | `flag.rightAngle`    | Tipped 45 degrees to the right, in the plane across the body                                 | In front of the chest, 10 in up from the cap, the left the lower          |
| Left angle     | `flag.leftAngle`     | Right angle's mirror image                                                                   | Right angle's, traded                                                     |
| Flat right     | `flag.flatRight`     | Across the front of the body at elbow height, the tip to the right and 4 degrees above level | Right at the tab in front of the right hip, left a shoulder's width along |
| Flat left      | `flag.flatLeft`      | Flat right's mirror image                                                                    | Flat right's, traded                                                      |
| Slam           | `flag.slam`          | Across the front of the body, the tip driven down to the right, 35 degrees below level       | Right at the tab by the hip, left higher, in front of the chest           |
| Overhead flat  | `flag.overheadFlat`  | Over the head, 5 ft 11 in up and 8 in forward of straight up, the tip to the right           | Both up and bent, a shoulder's width apart, either side of the head       |

Rules every position follows:

- Each hand wraps the pole from the same side in every position: from behind
  it, fingers forward, when the pole stands or lies across the body. No hand
  turns over in a change between two positions.
- The elbows go out to the side, down and a little back in every position.
  In the two flats they go further down, so that with the pole at elbow
  height the forearms are close to level: 7 degrees off it for the hand at
  the tab, 13 for the other (23 and 29 at the waist).
- The silk's face is toward the front, so the silk leaves an upright pole to
  the performer's right.

Where a position departs from the written technique, and why:

- **Right shoulder's right hand is not at the tab.** The written position has
  the right hand at the tab and the left on the cap at the belly button. On
  this model those two points are 37 in apart, more than the arms allow. The
  cap stays at the belly button and the right hand is at mouth height, 17 in
  up from the cap.
- **The flats sit at elbow height** (owner, 2026-12-15: "the flat should
  always sit at elbow height"). The pole's line crosses the body's center
  at 3 ft 11 in, the height of the elbow with the upper arm hanging:
  `ELBOW_HEIGHT` in `core/instruments/arm.ts`, the shoulder joint less the
  upper arm. With the tip 4 degrees up the hand at the tab is 0.6 in
  higher. It was at the waist until then, 2.3 in under the elbow. Every
  body has the same arm, and a performer of another height is drawn to
  scale with the flag, so it holds for the shortest (nine tenths) and the
  tallest (eleven tenths); `elbowHeight.test.ts` checks each body to half
  an inch. The tosses lock and are caught there, and a pop leaves from
  there.
- **The flats are 4 degrees off level.** Exactly level, flat right and flat
  left would be half a turn apart, and nothing would say which way the pole
  goes between them. Tipped up, it goes over the top.
- **A slam stops 35 degrees below level.** A spin comes in by the short way
  round. From further round than that, the short way into a spin's first
  quarter count flips over on the way.
- **Back angle leans more to the right than back**, and the hands hold it
  near the tab. Straight back, or held lower, a toss thrown out of it with no
  time for a prep takes the tip through the head.
- **Right and left angle are held in front of the chest**, not from the cap
  at the waist. Held at the cap, a hand goes out of reach on the way to the
  flat on the other side.
- **The overhead flat** (first take, 2026-12-14; the coordinator's call, not
  an owner ruling) is tipped the flats' 4 degrees and held 6 in further
  down the pole than flat right: the right hand 8 in below the tab, the
  left a shoulder's width below it. Held at the tab, as flat right is, a
  hand goes out of reach and the right arm flips on the way to and from
  front angle. The fingers are forward, as everywhere: with the hands
  under the pole, the parallel toss wrings them.
- **Out of the overhead flat and into it the pole goes round the front of
  the head** (first take, 2026-12-15). The right hand carries it 4 in
  further forward than a straight line at the middle of the way
  (`FlagWay.clear`). Straight, the pole crossed the face and neck in front
  of them, never through them, and came nearer than it is in the position
  itself. From the middle of the pole to the skin, at its nearest within a
  count of the position (the position: 6.5 in):

  | Spin        | Out, before | Out, now | In, before | In, now |
  | ----------- | ----------- | -------- | ---------- | ------- |
  | Double time | 5.1 in      | 6.3 in   | 5.6 in     | 6.5 in  |
  | Drop spin   | 4.8 in      | 6.1 in   | 5.1 in     | 6.5 in  |
  | Carve       | 4.9 in      | 6.3 in   | 4.9 in     | 6.3 in  |
  | Flutter     | 4.9 in      | 6.2 in   | 4.9 in     | 6.5 in  |
  | Cone        | 6.5 in      | 6.5 in   | 6.5 in     | 6.5 in  |

  Double time crosses the face 9 to 11 in off it now. What has no way
  still goes straight: a plain change of position (4.5 in at worst, to
  carry), a toss's prep (5.2 to 5.6 in) and a cue too short for a way
  (4.9 in). `guardClearance.test.ts` holds every flag move to 6 in on a
  way and 4 in otherwise, against the real body's skin.

- **A drop spin turns its way out of the overhead flat and back into it**
  (`ways`, [README.md](README.md); 2026-12-14). The quarter count every
  other position takes is too short: an arm bone turns 57 degrees in a
  sample from overhead to the choke. The position's line is the spin's own
  a count and a half in, so the pole turns at the spin's half turn a count
  all the way (2026-12-15, a first take): half a count and a quarter turn
  down to the choke, then a count and a half round by the performer's
  left and the bottom and up over the head. A 2-count drop spin over the
  overhead flat turns once, from the first click to the last, and the left
  arm goes down by the side in between as it does in the spin. (Until
  then it took a count to come down, at a tenth of a turn a count at
  first, and whipped the other three quarters round in one.) A longer cue
  plays the spin's own loops between.
- With the overhead flat at one end only, a 2-count drop spin is still
  one whole turn (2026-12-15). The one way then covers the other count of
  the loop (`inAlone`, `outAlone` in `SpinWays`): out of the overhead
  flat the pole comes down through the loop's first count, silk down at
  the end of it, and the loop's own second count plays on into the
  position after; into the overhead flat the loop's own first count
  plays, and its second is the way up, ending on the last click: round to
  level at the spin's rate by the "and", then pressed up over the head
  level. (At first it hung 25 to 40 degrees below level there and was
  dragged up.) On the lone way in the left hand goes as the loop has it,
  off the pole and down to the side; kept on the pole it was out of reach
  while the pole was still over the head. Out, the first count turns half
  again as fast as the spin: it has the quarter turn down to the choke to
  make up. A cue under 2 counts over the overhead flat changes to the
  choke over half a count and back (`entersFor`), without turning.

## Drop spin (`flag.dropSpin`)

Built in box A; checked here against the written technique.

- Half a turn a count, in the plane across the body, counterclockwise as the
  performer sees it: the tip goes to the left first. Silk-down on the odd
  counts, upright on the even ones. This matches.
- The choke: when both hands hold the pole they touch at the tab. The left
  is on the tape ("two fingers into the silk, two fingers out") and the right
  is under it on the bare pole. Changed here: the hands were the other way
  up.
- **The slide in to the choke** (`slidesIn`, [README.md](README.md); first
  take, 2026-12-19). Out of every position but the overhead flat, which has
  its own way in, the pole turns from the first click about where the right
  hand has it, and that hand slides along it to the choke while it turns.
  The slide takes the first two counts, or the first count of a 2-count cue
  (a count and a half of a 4-count cue into the overhead flat). The turn
  starts at three quarters of the spin's rate. The loop is on its counts:
  silk down on 1, upright on 2. Before, the pole rushed to the choke in the
  first quarter count.
  - **Only partly matched: the slide on count 2.** The written technique
    drops on count 1 with the hands still where the position had them, and
    slides to the choke on count 2. As built the hand is about 60% of the
    way there by the first "and" and 96% by count 1. The left hand takes
    the pole just before silk down, and with a later slide it can't reach
    it out of flat left or left angle.
  - Out of a position that has the pole behind the spin, it turns faster
    to catch up. The fastest it gets, in turns a count (the spin: a half):

    | Out of      | 2-count cue | 4 counts and up |
    | ----------- | ----------- | --------------- |
    | Back angle  | 0.8         | 0.6             |
    | Right angle | 0.8         | 0.6             |
    | Flat right  | 1.2         | 0.8             |
    | Slam        | 1.5         | 1.0             |

  - Flat left and left angle have the pole ahead of the spin, so it turns
    slower at first (out of flat left, down to 0.13 turns a count) and never
    backward. The exits still take a quarter count.

- **The free arm is by the performer's side** (owner, 2026-12-12: "the
  drop spin for flag and rifle, the free arm should be by their side").
  The hand that is off the pole (the left on the way down, the right on
  the way up) no longer waits open at the belly button. Its arm drops as
  it lets go, hangs straight down outside the leg, a relaxed blade hand
  with the palm to the thigh, and comes back only to take the pole again.
  It is down three eighths of a count after it lets go, not a quarter: all
  the way down in a quarter count, out of left shoulder (the left hand
  starts at mouth height), the wrist went 0.088 m in a sample (the checks
  allow 0.085) and the left arm turned 44 to 70 degrees in one (limit 40).
  So it is by the side for the eighth of a count up to the half count, and
  the quarter count after that brings it back to the pole. No limit was
  changed. The toss, the pop and the other flag moves do not use this arm
  and are as they were.
- An odd length spins one count fewer and stands upright on the last.

## Toss, thrown by its number (`flag.toss`)

- The cue's `turns` setting is the toss's number, 1 to 4: its whole turns in
  the air. A higher number is thrown as a 4.
- The number sets the height, the tab above the floor: 8, 12, 16 and 20 ft
  for a 1 to a 4. First takes for the owner to tune (`air.peaks` on the
  move).
- It turns in the plane across the body the way the drop spin does: the tip
  up on the right and over the top.
- The right hand is the release hand, under the pole at the tab. The left is
  the push hand, a shoulder's width toward the cap.
- The prep is a count and a half. On the count before the release the pole
  is in flat right. Over the last count the left hand pushes the cap end
  down and the right lifts the tab, and the pole leaves the hands on the
  click with the tip 35 degrees above level.
- **It does not dip below level**, as the rifle's toss does. A swing from
  below level to above passes the direction straight opposite flat left, and
  a toss out of flat left with less than its whole prep would flip to the
  other way round. The rifle's written technique also has no dip on a
  single.
- In the air the arms wait as every toss's do: the left straight up, the
  right straight down outside the right leg.
- It is caught on a beat, directly in flat right, with the hands already
  there a quarter count before, and the performer stays in flat right.
- The balance point it turns about is the tab. A first take.
- At 120 bpm a 1 is 2 counts in the air, a 3 is 3 and a 4 is 4.

## Pop (`flag.pop`)

- A half turn that barely leaves the hands: a value of its own, with no
  number.
- On the count before the release the pole is in flat left. The left hand
  lifts the tab, the tip goes over the top, and the pole lands in flat right
  a count later.
- The tab peaks 18 in over the hands in a flat, 5 ft 5 in above the floor
  (5 ft 3 in until the flats went up to the elbow, 2026-12-15).
- The hands do not go up and down. They are the same shoulder's width apart
  in both flats, so they stay where they are and the pole turns over between
  them.

## Double time (`flag.doubleTime`)

First take, 2026-12-14. All of it is the builder's call; the owner has not
ruled on any of it.

- The drop spin at twice the rate: a whole turn a count in the plane across
  the body, the same way round, upright on every count and silk-down on
  every "and".
- Its first key is the choke: upright, both hands at the tab, in front of
  the lower chest (6 in higher than the drop spin's).
- **It turns from its first click** (2026-12-14, after it was seen in the
  app standing for half a count at each end of a 2-count cue and turning
  once). Out of up, carry, the two shoulders, back angle and right angle
  the pole comes out of the position over the first quarter count as it
  turns, as the drop spin does, and goes back over the last quarter: a
  2-count cue is two whole turns.
- **Out of front angle, left angle, the two flats, a slam and the overhead
  flat it turns its way in over the first count, and into one its way out
  over the last** (`ways`). The quarter-count blend is too short for
  those: at 240 bpm the pole turned 17 degrees in a sample out of flat
  right, the left wrist went 0.087 to 0.101 m in one out of flat left and
  the overhead flat, and no hand could keep the pole out of front angle,
  left angle and a slam. On a way the right hand keeps the pole and
  carries it to the choke, sliding along it to its place under the tab,
  the pole turning about that hand from a slow start up to the spin's
  rate; the left lets go on the click and goes by the side, as it does in
  the spin. A way out is the same backward and ends still.
- A way in turns the short way round from the position's line to upright
  and once more: 1.24 turns out of flat right and the overhead flat, 1.35
  out of a slam, 1 out of front angle, 0.88 out of left angle, 0.76 out of
  flat left. A way out turns what is left of two: out of a position and
  back into it, a 2-count cue is two whole turns. Between two different
  positions it is 1.4 turns at least (flat left into a slam) and 2.6 at
  most. A cue under a count out of or into one of these changes to the
  choke over half a count (`entersFor`).
- **The left arm is by the performer's side between counts** (builder's
  decision, 2026-12-14, on the owner's drop spin rule; not an owner
  ruling). The right hand keeps the pole, which turns in it. The left
  pushes it round on each count, is down by the side three eighths of a
  count later, hangs there for a quarter, and takes three eighths to be
  back on the pole on the next count. This is how the rifle's double time has it.
- Why not a pass every half turn, as the drop spin has: a hand is then off
  the pole for half a count at most, and the trip to the side and back
  takes six eighths (three eighths down and three back; back in a quarter
  count, the left forearm turned 40 to 52 degrees in a sample as the pole
  went back to its position at the end of a cue). Why not trade hands every
  whole turn: the loop becomes two counts, a cue plays whole loops, and a
  2-count cue would not turn at all.
- Until 2026-12-14 the hands passed the pole every half turn and the free
  hand waited open just behind the tab.

## Cone (`flag.cone`)

First take, 2026-12-14; the builder's call throughout.

- The form built is the two-handed cone from the angles: the lower hand
  stays at the bottom of the pole in front of the belly button and is the
  point of the cone, and the tip goes round a circle. The reference pack
  breaks a cone down through the front, back and side angles at 4 counts
  and then 2, which is this form. It names one other cone variant and gives it no description.
- Once round in 4 counts, counterclockwise seen from above: front on the
  first count, the performer's left on the second, back on the third, right
  on the fourth.
- Its first key is front angle. Out of front angle it starts on its click.
  Out of any other position the pole comes out of the position over the
  first quarter count as it starts round, and goes back over the last
  quarter, so the default 4-count cue is one whole cone out of every
  position. (Until 2026-12-14 it changed to front angle over half a count
  first, and a 4-count cue out of anything but front angle only changed to
  front angle and back.)
- **The cone leans forward**: the pole is 45 degrees forward at the front and
  10 degrees back at the back, where it passes over the head. An even 45
  degrees all round takes the pole through the chest and head at the back.
- The 2-count cone is not built: one speed only.

## Carve (`flag.carve`)

First take, 2026-12-14; the builder's call throughout. The reference pack
has the feel of carving in words ("let gravity pull the weight of the flag
down and then out", "heavy and light") and no counts.

- A figure eight with both hands at the tab. From upright the tip falls to
  the performer's left, down to 40 degrees below level and out in front
  (the first count), comes back up over the top (the second), and does the
  same to the right (the third and fourth).
- The hands go 3 in to each side with the swoop and keep their grip.
- Its first key is the choke, as double time's is. The pole comes out of
  the position over the first quarter count as it starts to fall, and goes
  back over the last quarter, so the default 4-count cue is one whole
  carve. (Until 2026-12-14 it changed to the choke over half a count first
  and a 4-count cue did not carve at all.)
- **Out of a slam or the overhead flat it carves its way in, and into one
  its way out** (`ways`), two counts each: in a quarter count out of a
  slam the pole turned 17 degrees in a sample at 240 bpm, and out of the
  overhead flat the left wrist went 0.088 m in one. The way in is the
  swoop to the right, started from the position: out of a slam, which is
  already at the bottom of that swoop, the pole lifts to level and drops
  back in the first count and comes up to the choke in the second. The
  way out is the swoop to the left, and from its bottom the pole goes on
  over the top and down into the position. So a 4-count carve over a
  slam or over the overhead flat is one whole carve, right then left.
- With a slam or the overhead flat at one end only, a 4-count carve is
  still one whole carve (2026-12-15). The one way then covers the other
  swoop (`inAlone`, `outAlone`): out of the position, the swoop to the
  right started from it and the loop's own swoop to the left after; into
  it, the loop's own swoop to the right and then the swoop to the left
  going on into the position, ending on the last click. Looked at on
  2026-12-15 and changed (a first take): into a slam the tip dropped
  nearly straight down and came back up to it, and now lifts to level and
  is driven down into it; into the overhead flat the pole sagged and was
  dragged up, and now comes up to level and is pressed over the head; out
  of either it crossed to the other side in half a count, and now takes
  the whole one. Before the lone ways a
  4-count cue played one swoop and stood for two counts, and into a slam
  the performer was in the slam from count 2 (50% to 55% moving; 93% to
  100% now). A cue under 4 counts with a way at one end only changes to
  the choke over half a count (`entersFor`), and the planner lists it as
  too short to turn whole.
- The arms hardly move: the model has no wrists or fingers, and a real
  carve is worked from the shoulders with the elbows a little bent.

## Flutter (`flag.flutter`)

First take, 2026-12-14; the builder's decision throughout, not an owner
ruling. The reference pack says only that a flutter takes 4 counts.

- The pole stands near upright in front of the body, both hands at the
  choke, and the lower hand (the right, under the tab) rocks it. The tip
  draws a figure eight once a count: out to the performer's left and
  back, out to the right and back, 32 degrees each way, leaning up to 14
  degrees forward and coming back twice on the way.
- **It snaps**: the tip crosses the middle half again as fast as an even
  wag would and slows at each side. (Until 2026-12-14 it was an even 18
  degrees each way; in the app that read as the silk billowing on its
  own.)
- Seen from the front it is a sharp wag from side to side, the tip 3 ft
  across; the eight shows from above and from the side.
- How it differs from the carve: the carve swoops to 40 degrees below
  level over 4 counts; the flutter stays within 36 degrees of upright and
  takes one count.
- Its first key is the choke, as double time's is. It wags from its first
  click, the pole coming out of the position over the first quarter count
  and going back over the last: the default 2-count cue is two eights.
- **Out of a far position or into one, two counts are whole**
  (`wholeLoops`; first take, 2026-12-15). One count between upright
  positions (up, carry, the shoulders) is one eight and reads as one. Out
  of flat right and back, the pole's own way up and down is bigger than
  the wag, and one count reads as a lift, a wag and a drop. Far is any
  position with the pole tipped further from upright than the 32-degree
  wag: the angles, the flats, a slam. A one-count cue there plays as it
  did, and the planner lists it as too short. A longer loop was the other
  choice; it would have taken the one-count flutter away where it reads.
- Out of the overhead flat and into it the pole wags on its way
  (`ways`; first take, 2026-12-15): down to the choke in half a count,
  the first wag to the left already in it, and back up the same way. Two
  counts over it are two eights, with the overhead flat at either end or
  both. (It changed to the choke over half a count first, and two counts
  were one eight.) A shorter cue still does that (`entersFor`).
- The hands do not move: the model has no wrists, and a real flutter is
  all wrist.

## 45 toss (`flag.toss45`)

First take, 2026-12-14; the builder's call throughout.

- Thrown by its number, 1 to 4, to the toss's heights (the same table).
- From flat right on the count before the release, and caught directly in
  flat right on a beat, the hands already there. No settle.
- The pole turns in the plane halfway between upright and level, tilted
  back over the performer.
- **It turns clockwise seen from above**: the tip, on the right, goes up and
  back first and the bottom cap forward and down, away from the body. The
  other way round, the cap end comes back through the chest in the first
  quarter turn. Which way a 45 really turns is the owner's to say.
- It leaves the hands lower than the toss does, in front of the right ribs.
  Lifted to the chest, a short prep out of front angle straightens the right
  arm.

## Parallel toss (`flag.parallelToss`)

First take, 2026-12-14; the coordinator's call, not an owner ruling.

- The pole is thrown flat and stays flat, turning over the head all the
  way round. Thrown by its number, 1 to 3: 9, 13 and 17 ft at the tab, a
  foot over the toss's, since it leaves the hands at 6 ft and not at the
  chest. No 4: the toss's fourth height is a first take itself, and a level
  pole that high over the head has nothing here to check it against.
- On the count before the release the pole is level in front of the lower
  chest, in the overhead flat's grips, the tip wound 10 degrees forward.
  Both hands push it up over the head, gathering speed, and it leaves them
  on the click on the overhead flat's own line.
- It is caught in the overhead flat on a beat, the hands already there. No
  settle, and the performer stays in the overhead flat.
- **It turns clockwise seen from above**: the tip, on the right, goes back
  first. Which way it really turns is the owner's to say.
- **It needs three quarters of a count of prep** (`minPrep`). With none it
  would leave from the position underneath, at the elbows, and a level pole
  turning there goes through the body: a 2 out of left angle through the
  right side of the torso, a 3 out of flat left through the head. With half
  a count the right upper arm turns 47 to 52 degrees in a sample out of
  left shoulder and left angle (limit 40). With less than three quarters of
  a count since the performer came to rest, the planner makes the room or
  leaves the toss out and lists it (`unplayed`).
- The head follows the pole's height ([Body work](README.md#body-work)).
- It passes the move checks out of every position, for a 1 to a 3, with
  every prep down to its least. The closest row to a limit is not the toss:
  a pop out of the overhead flat turns an arm bone 38 degrees in a sample.

## Not built

- **A dip in the toss.** Not added. The reference pack shows no dip for a
  flag toss: its flag pages give a 4-count prep and no release heights, and
  the dip it describes is the rifle's. The toss still locks level in flat
  right, for the reason above.
- **The 2-count cone** and **a drop spin's slide that waits for count 2**,
  as above.

## With the silk on

Looked at in the app, 2026-12-15, every move standing and marching 8 to 5 at
120 bpm, the later ones at 160, with the silk that has momentum
([props-spec.md](../props-spec.md) section 7). The earlier silk and its notes
are gone. It carries on past each stop, swings back and settles over the next
count or so, and goes around the performer where a pole brings it to them.

- Carry: the silk falls down the pole to the performer's right, 55 degrees
  below level, clear of them. Marching it opens and lies back beside them.
- Drop spin: as the pole first comes level the silk crosses in front of the
  chest and the lower face, then it passes in front of the legs, its lower
  edge close to the turf. When the pole stops it is carried up out to the
  side and falls back.
- Double time: on each turn the silk flies out to the right at full width,
  then folds in front of the legs and opens again. It reads as a fast spin.
  Marching, it still flies ahead of its pole as it turns.
- Flutter: the pole stands in front of the face, and each time it snaps
  across the silk folds narrow beside it and opens on the other side. The
  snap reads as the pole's move.
- Flutter and the carve were set with the earlier silk: the flutter at 32
  degrees each way, and the carve's hands no further forward, since 2 in and
  3 in flip the left arm on the way into a slam (148 and 161 degrees in a
  sample) and 1 in changes nothing to the eye. Both still hold.
- Cone: the silk trails the pole all the way round, above the performer's
  head, and crosses the face only in the first count.
- Carve: the silk crosses the chest and face as the tip falls, then sweeps
  past in front of the legs. Where the pole is level it hangs from it.
- The flats: it swings in under the pole and hangs as a curtain, about 7 in
  of the 4 ft 6 in fly on the turf. The owner, the same day: some silk on the
  ground in a flat is fine.
- A slam: it hangs from the low pole with its corner along the turf.
- Toss: the silk trails the pole up and down, and comes into the catch above
  it and falls forward over the next count.
- 45 toss: the silk comes down over the raised hand and in front of the head
  before the catch. In that review the fingers showed through for a few
  frames. The springs now check the free hands again after drawing the strips
  together. See [the measured gaps](../props-spec.md) for the remaining
  contacts on the two mesh sizes.
- Parallel toss and pop: the silk goes over with the pole and hangs below it
  again at the catch, with no flip over the pole.

## For the owner to look at

- Carry, since it changes every show: is the hand at the right height, and
  should the left hand be on the hip?
- Which side a slam goes to, and how steep it should be.
- Back angle, which reads as back and right.
- Left angle: the silk hangs from the pole toward the ground.
- The toss starting from flat right with no dip.
- The four toss heights.
- Double time in one hand, the left arm by the side between counts.
- Whether the flutter is a flutter: its size, its one count, and the pole
  in front of the face.
- Whether the cone should lean forward, and its direction.
- Whether the carve is a carve: the swoop's depth and its counts.
- Which way the 45 toss turns.
- The overhead flat: its height, the hands 6 in down the pole from flat
  right's, the fingers forward.
- The parallel toss: which way it turns, its three heights, whether there
  is a 4, and the prep from the lower chest.
- A drop spin over the overhead flat: now even all the way, down to the
  choke in half a count and round and up in a count and a half.
- How far in front of the face the pole goes on its way out of the overhead
  flat and into it.
- Whether a one-count flutter out of a flat, an angle or a slam is too
  short, as the planner now says.
- A carve out of a slam: the first count is a small lift and drop at the
  bottom of the swoop.
- A 4-count carve or a 2-count drop spin with a slam or the overhead flat
  at one end only: the one way now covers the other half of the loop.
  The carve into a slam lifts to level before it drives down into it.
