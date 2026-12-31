# Color guard moves: how to add one

The 3D View draws guard equipment (flag, rifle, sabre, swing flags) from Position cues. A
cue names either a **position** (a lasting hold) or a **move** (a toss or spin
that plays over the position underneath it). This guide is for the people who
add positions and moves to one family. It describes the code as built.

Built so far: the rifle's `rifle.rightFlat`, `rifle.leftFlat`,
`rifle.vertical`, `rifle.rightShoulder` and `rifle.overheadFlat`, the rifle toss, thrown by its
number (`rifle.toss`), its parallel toss (`rifle.parallelToss`, 1 to 3), the rifle's drop spin and left spin and their
double times (`rifle.dropSpin`, `rifle.leftSpin`, `rifle.doubleTime`,
`rifle.leftDoubleTime`) and its flourish (`rifle.flourish`, an invented
form; [rifle.md](rifle.md) has the rifle's own notes); the flag's ten positions (carry, the default, to slam) and its overhead flat, its
drop spin, its toss by number (`flag.toss`, 1 to 4), its pop
(`flag.pop`), double time, cone, carve, flutter, 45 toss and parallel toss (`flag.parallelToss`, 1 to 3; [flag.md](flag.md)); and the sabre's right flat, left flat and
vertical, its drop spin, left spin and flourish, its hilt toss by number
(`sabre.toss`, 1 to 10) and its blade toss (`sabre.bladeToss`, 1 to 3;
[sabre.md](sabre.md)); and the swing flags' down 45, up 45, side and high,
their circle, reverse circle, low sweep and over the top, and their toss
(`swing.toss`, 1 or 2), for a swing flag and for double swing flags
([swing.md](swing.md)). Counts and technique rules are in
[technique.md](../technique.md); the channel and bake are in
[performer-behavior.md](../performer-behavior.md) sections 2.2 and 8.3.

## What lives where

| What                     | Where                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| A position's hold        | `apps/desktop/src/view3d/core/guard/<family>.ts`, in `positions`                                       |
| A move                   | the same file, in `moves`                                                                              |
| The cue value for either | `packages/core/src/cues/library/guard<Family>.ts` (`position(...)` or `toss(...)`)                     |
| The registry             | `core/guard/index.ts`: `GUARD_FAMILIES` joins the family files                                         |
| The sampler              | `core/guard/sample.ts` (`sampleMove`, `sampleChange`), with `pose.ts`, `frame.ts` and `arc.ts`         |
| A toss's number and arc  | `core/guard/arc.ts` (`TOSS_PEAK`, `tossCounts`, `riseFor`)                                             |
| The legs' part           | `core/guard/bodyWork.ts` (`bodyWorkOf`, `bodyWorkAt`)                                                  |
| Everything the legs do   | `core/marchers/lowerBody.ts` (`planLowerBody`, `legPoseAt`), apart from the drill's steps              |
| Lunges, kneels and pliés | `core/marchers/postures.ts` (the shapes), `posturePlan.ts` (when), `core/guard/lowered.ts` (the piece) |
| A piece's cross-section  | `core/guard/section.ts`: which face of the piece a hand is on                                          |
| The format's types       | `core/guard/move.ts` (`GuardMove`, `MoveKey`, `HandKey`)                                               |
| The checks               | `core/guard/__test__/checkMove.ts` (`checkMove`, `checkChange`)                                        |
| The piece's model        | `core/instruments/guard.ts`: where its origin, ends and landmarks are                                  |
| A family's pinned ids    | `packages/core/src/cues/__test__/guard<Family>.test.ts`                                                |

Everything is pure data and pure functions: no three.js in `core/guard/`.

**Families and values.** A family is a hold family (`HoldFamily`): the
piece in the hands. A value's prefix names the families that play it
(`GUARD_VALUE_FAMILIES` in `index.ts`): `flag.*` the flag, `rifle.*` the
rifle, `sabre.*` the sabre, and `swing.*` both swing flag families
(`swingFlag`, `doubleSwingFlag`, both in `swing.ts`), each with a move of
its own under the same id. `guardMoveIn(id, family)` is the move a family
plays, or null when it plays none; `guardMoveById(id)` is the first
family's, which the planner plans by, so the families that share a value
keep its counts the same.

**A position** is a `Hold` (both arms' targets and the piece's frame), the
same type the horn holds use. It is filed under its cue value's id without the
`builtin:` prefix: `"rifle.vertical"`. Its `family` is the family's id and its
`state` is its own id. The one exception is a family's `defaultPosition`: the
position that is the family's own `up` (the rifle's `rifle.rightFlat`) keeps
the state `"up"`, and the channel names it `up`.

A position may be built from a move's grips: the rifle's two flats are
`RIFLE_GRIPS` (hand keys on the rifle) on one line, turned into a hold with
`poseOfKey` and `holdOfPose`, and the toss releases from left flat's
grips and is caught in right flat itself. One definition, so they can't drift.

**A move** is keyed poses of the piece and both hands, in counts, in a
`GuardMove`. It is filed under its cue value's id: `"rifle.toss"`,
`"flag.dropSpin"`. `kind` is `"toss"` or `"spin"`.

## What each author edits

Box B (flag), C (rifle) and D (sabre) each work in their own family's files.

- **A position:** add the `Hold` to `core/guard/<family>.ts` and list it in
  that file's `positions`. Add `position("<family>.<id>", name, label, FLAG)`
  (the cue file's own constant: `FLAG`, `RIFLE` or `SABRE`) to
  `packages/core/src/cues/library/guard<Family>.ts` if the cue value does
  not exist yet.
- **A move:** add the `GuardMove` to `core/guard/<family>.ts` and list it in
  `moves` under its id. Its cue value must exist. Today every toss and spin
  value has its move. A new one is
  `toss("<family>.<id>", name, label, RIFLE, 2)` in the family's cue file;
  one thrown by its number adds `{ settings: [TOSS_TURNS] }`, as the rifle's
  does, or a field of its own with a lower `max` (the flag's toss stops at 4,
  the sabre's blade toss at 3).
- **A new cue value's id:** add it to the family's pinned list in
  `packages/core/src/cues/__test__/guard<Family>.test.ts`, at the same place
  as in the cue file. Shows store these ids, so never rename, reorder or
  remove one. A move or hold for a value that already exists does not touch
  it. The exceptions were the owner's (2026-12-12): modern color guard
  names made `rifle.portArms` `rifle.rightFlat` and `rifle.present`
  `rifle.vertical`, and one toss thrown by its number replaced
  `rifle.toss1`, `rifle.toss2` (both now `rifle.toss`), `sabre.toss1`
  (`sabre.toss`) and `flag.toss1` (`flag.toss`); and `flag.set` became
  `flag.carry`, `flag.port` `flag.rightShoulder` and `sabre.set`
  `sabre.rightFlat`. A renamed id stays in `CUE_VALUE_ALIASES`
  (`packages/core/src/cues/library.ts`), which every value lookup goes
  through, so compile and the 3D View see the new id for a stored old one
  and no picker offers the old one. When the old id said something the new
  value says with a setting, `CUE_ALIAS_SETTINGS` gives that setting's
  default for cues stored under it: a stored `rifle.toss2` is a toss whose
  `turns` is 2.
- **Its test:** add or extend `core/guard/__test__/<family>.test.ts` (all
  three exist). It calls `checkMove`.

No shared file changes, code or test. The channel, the bake, the scrub
page's pickers and the registry tests read `GUARD_FAMILIES`, so a new entry
shows up everywhere, and the shared library test
(`packages/core/src/cues/__test__/library.test.ts`) pins only the ids around
the guard values and the order of the families' files.

### A move, in outline

```ts
const MY_TOSS: GuardMove = {
    id: "sabre.toss",
    family: "sabre",
    kind: "toss",
    lead: 0.5,
    keys: [
        { at: -0.25, piece: /* frame */, right: { on: 0 }, left: { on: 0.3 } },
        { at: 0, piece: /* frame */, right: { on: 0 }, left: { on: 0.3 } }, // the release
    ],
    ends: "sabre.rightFlat", // the position it is caught in
    air: { turns: "setting", turnSign: -1, plane: "toaster", balance: 0.125 },
};
export const SABRE: GuardFamily = {
    positions: { /* ... */ },
    moves: { "sabre.toss": MY_TOSS },
};
```

`rifle.ts` and `flag.ts` are the working examples. Read their comments: they
say which grips and frames each move follows.

## The piece's frame and landmarks

A piece is placed by a frame in body space (`Hold["instrument"]`, and a
key's `piece`): an `origin` and two axes. Body space is meters, as in
`holds.ts`: +X the performer's left, +Y up, +Z the way they face.

- The piece's **+Z** is `bellAxis`: along the pole, barrel or blade, toward
  the tip, muzzle or point.
- The piece's **+Y** is `capsAxis`, squared to +Z (`frameOf` in `frame.ts`
  takes out whatever part of it lies along the piece): the silk's face, the
  rifle's top, the blade's flat.
- +X is what is left, `+Y × +Z`: a flag's silk hangs from the pole toward it.

So "a rifle level across the body, muzzle to the performer's left, top up" is
`bellAxis: [1, 0, 0]`, `capsAxis: [0, 1, 0]`. A hand's `on` and
`air.balance` are meters along +Z from the origin; `lift` is along +Y.

Each piece's origin and landmarks are defined by its model in
`apps/desktop/src/view3d/core/instruments/guard.ts`, and each family file
names the ones its moves use in an `ON` table (`flag.ts`, `rifle.ts`):

| Piece | Origin                                                          | Along +Z, meters from the origin                                                                                                                  |
| ----- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flag  | The right hand's grip in the default hold, 0.6 m above the butt | bottom cap -0.6; the tape where the silk starts (`ON.tab`) 0.345; tip 1.23. The pole is 1.83 m (6 ft)                                             |
| Rifle | The wrist of the stock (the neck), where the right hand carries | butt plate -0.3; neck 0; bolt plate 0.045 to 0.205, its middle (`ON.bolt`) 0.125; muzzle 0.61. `RIFLE_STATIONS` has the wood's edge               |
| Sabre | The grip, at the guard                                          | grip to -0.12, pommel -0.14; blade to 0.8, point 0.82; the left hand's grip (`ON.hilt`) -0.065, the balance point 0.18, mid-arc of the blade 0.41 |

**Choosing `air.balance`.** A tossed piece turns about its balance point,
and that point follows the arc. The rifle's is the middle of its bolt plate,
0.125 (`ON.bolt`). The flag's is its tab, 0.345 (`ON.tab`): the pole's
middle is 0.03 m below it and the silk's weight is above. The sabre's is
0.18 m from the guard, toward the hilt. The flag's and the sabre's are
first takes off the models until the owner has seen the tosses turn.

## The move format

Body space and the piece's frame are as above.

**Keys.** A `MoveKey` is `{ at, piece, right, left, head? }`: counts from the
move's first click (negative in a prep), the piece's frame (`origin`,
`bellAxis`, `capsAxis`, as `Hold["instrument"]`) and what each hand does. The
sampler goes from key to key at a steady rate and turns the piece the short
way round, so two keys in a row must be less than half a turn apart. Every
key needs at least one hand on the piece. Keys are strictly in order.

**Hand keys** (`HandKey`):

- On the piece: `on` is meters along the piece's +Z from its origin to the
  grip point. The wrist sits a palm's length (0.075 m, `PALM`) back from that
  point against `fingers`, a body-space direction. With no `fingers` the hand
  reaches across the piece from its own shoulder.
- `lift` moves the grip point off the piece's line toward its top (the
  frame's +Y), meters: positive for a hand on top of the piece, negative for
  one cradling it. Without it the hand's middle is on the line, in the wood.
- `palm` is the way the palm faces. The sampler turns it into a hand turn in
  degrees about the fingers (`handTurn`) so blends do not jump.
- `out` is the side the elbow bends to. Without it, out to the hand's own
  side and down.
- Free: `{ wrist, fingers, out? }` in body space. A free hand is not on the
  piece.

**A toss** (`kind: "toss"`):

- `lead`: counts of prep before the first click. A toss needs one above 0.
  It may be longer than a count: the rifle toss's is one and a half. (It
  had to be under a count until 2026-12-12, because a change of piece
  inside a longer prep started the move partway into its row. Now a move
  whose piece comes into the hands inside its prep has the prep there is
  left, as a move right behind another has: `heldHornEvents`.)
- `minPrep`: the least prep, in counts, the toss can be thrown with (the
  rifle's parallel toss: 0.5; the flag's: 0.75; 2026-12-14, first takes).
  Absent: none. See "A least prep" below.
- `dip`: for a toss that dips on the count before its release, how far,
  in degrees below level on the tip's side (the rifle toss: 45). It records
  what the keys were built from (`dipAndThrow` in `rifle.ts`); a later move
  can dip less or not at all.
- `keys`: the prep. The first key is after `-lead` (at `-lead` the piece is
  still in the position before). The last is at 0: the release.
- `ends`: the position the toss is caught in, by its id
  (`"rifle.rightFlat"`). The catch is that position's hold exactly, and
  the performer stays in it (see Timing). Catching in another position is a
  matter of data: the sampler catches into whatever position it is given.
  Without `ends` a toss is caught in the position the performer was in.
- `air.turns`: `"setting"` for a toss thrown by its number: it turns the
  cue's `turns` setting times, the way `air.turnSign` says (1 or -1;
  absent: 1). The number is 1 to 10, or 1 to as many as the piece's own
  table has when the toss gives one (`air.peaks`, below): a number stored
  past that plays as the last (`tossNumberOf` in `sample.ts`), and its row
  is named by the number it plays. Or a whole number, signed, for a toss that always turns
  that many times. In the toaster plane (across the body) a positive turn
  is counterclockwise as the performer sees it. In the `parallel` (level)
  and `45` planes a positive turn is counterclockwise seen from above; on
  the 45 plane the performer sees that as clockwise. The rifle toss's
  `turnSign` is `-1`: clockwise from the performer's view.
- `air.balance`: meters along +Z from the origin to the balance point. The
  piece turns about it and it follows the arc.
- `air.ready`: optional. The arms while the piece is up, and the head.
  Leave the arms out and they wait as every toss's do (`READY_ARMS` in
  `pose.ts`; owner, 2026-12-11): the left arm straight up from the
  shoulder, the right straight down by the outside of the right leg, the
  hands flat and in line with the forearms (blade hands), palms in toward
  the body. Do not retype it. A toss with free-hand work of its own gives
  that arm a `HandKey`: `ready: { left: { wrist, fingers, out?, palm? } }`
  overrides the left and keeps the right.
- `air.eyes`: the head follows the toss by default. Set `eyes: false` to
  use the whole `ready.head` pose instead (see [Body work](#body-work)).

**In the air** the piece's balance point follows the arc into the catch
position and the piece turns its number of times at a steady rate, however
long the air is. It stays in its plane: what the catch position differs
from the release by is split into a swing in the plane, which joins the
turns the short way round, and a roll about the piece's own length, which
is eased in beside it. So a catch position must not be half a turn round
from the release in the plane (`checkMove` says so).

**The arms in the air** (`sample.ts`; owner, 2026-12-12): they are on the
catch position's grips, at its height and still, a quarter count before
the piece lands (`HANDS_EARLY`). Before that each arm swings about its
shoulder from the release to where it waits and from there to the catch
grips, its wrist going 1.8 meters a count on average (never in under 0.3
of a count), and waits between. A short air has no time for both trips:
the arm then goes only as far toward where it waits as the time allows,
and is still on the catch grips on time.

**A spin** (`kind: "spin"`):

- `lead` is 0. `loop` is counts per loop and `plane` the plane it turns in
  (absent: toaster). `keys` run from 0 to `loop` and the last key is the same
  frame as the first. By default a cue spins whole loops and holds the first
  key's pose for what is left. A cue shorter than a loop does not spin at all.
- `run(loops)`, when a spin has it, gives the keys of the whole run, played in
  place of `keys` over and over: for a figure with momentum, whose first loop
  gathers and whose last slows (the swing flags', [swing.md](swing.md#momentum)).
  It starts and ends in the first of `keys`, and can't go with `enters` or
  `ways`.
- `fills`: optional, only with `enters`, for a sustained move rather than a
  counted spin (the rifle's and the sabre's flourish, 2026-12-19). Its loops
  spread over all the time between its two changes, so the piece never
  parks in the first key partway through the cue. The rule: it turns the
  number of whole loops that fit at the written pace (as many as a cue
  without `fills` turns), and plays each one slower by the same amount so
  the last ends as the change out starts. It is never faster than written,
  and at most twice as slow: a flourish of 3 counts is one figure eight at
  its own two counts, 4 counts is one figure over three, 5 is two figures
  over two counts each, 6 two over two and a half, 8 three over two and a
  third. Once a cue has room for another whole loop at the written pace it
  gets one. Under one loop's room it still changes in, stands and changes
  out. The counted spins (drop spins, left spins, double times) don't fill:
  they keep their pace and stand for what is left.
- A spin's `plane` only labels the turn, for the silk and for
  `MoveSample.turnRate`. It does not turn anything: the keys alone turn the
  piece, so they must be in the plane they name.
- Key often enough that the origin does not cut a corner: between keys it
  goes in a straight line. The drop spin keys every quarter count for that
  reason.

- `enters`: optional, for a spin whose first key is a position's own grips
  (the rifle's spins: a flat's). Out of another position the performer
  changes into those grips over `enters` counts from the first click, as a
  change of position goes, and the spin turns from there; into another
  position after, the same over the cue's last `enters` counts. Over its
  own position the spin turns from its first click to its last, with no
  blend. Use it when a quarter-count blend can't get the hands there: when
  they trade faces of the piece ([rifle.md](rifle.md)).
- `entersFor`: optional, only without `enters`, for a spin that blends in
  and out of every position but a few too far from its loop (the flag's
  drop spin: the overhead flat, half a count). It maps a position's id to
  counts. Out of such a position the performer changes to the spin's first
  key over those counts, as a change of position goes, and the spin turns
  from there; into one, the same over the cue's last counts. Each end is
  on its own: the other end, and the spin over any other two positions,
  blends over its quarter count as it always did. `wholeLoopCounts` adds
  those counts for each such end.
- `slidesIn`: optional, only without `enters`, for a spin that slides in
  from the position before it in place of the quarter-count blend (the
  flag's drop spin: two counts, on the right hand). From the first click
  the piece turns the loop's way about where the `pivot` hand holds it, and
  that hand slides along it to the loop's grip. It takes `counts`, or half
  the turning a shorter cue has; under a count it is the blend. The loop
  stays on its counts, so `wholeLoopCounts` is unchanged. The pivot hand
  must hold the piece in every position the spin slides in from. An end
  with a change (`entersFor`) or a way (`ways`) keeps that, and the way out
  is still the blend.
- `wholeLoops`: optional, only without `enters`, for a spin that takes more
  than one loop to show what it is out of some positions or into them (the
  flag's flutter: two out of a flat). It maps a position's id to whole
  loops, and the larger of the two ends' counts. It changes nothing a cue
  plays, only `wholeLoopCounts`: a shorter cue plays as it did and is
  listed as too short. An end with a way says it with the way's length.
- `ways`: optional, for a spin that can turn its way in from another
  position and out to it (`SpinWays` in `move.ts`; the rifle's spins over
  its other flat). `positions` has an `in` and an `out` list of keys for
  each such position: `in` starts at that position's own pose (the player
  knows the position by it, so its first key must pose exactly as the
  position's hold does) and ends at the handover, a pose of the move's own
  with the piece as the loop's first key has it; `out` runs the other way
  and its last key is the position's pose. `fromHandover`, `toHandover`
  and `betweenHandovers` are the loop written to start or end at the
  handover, for the loop next to a way; a spin whose handover is its own
  first key gives its own `keys` for all three. Every list runs from 0,
  and a way may be any length.
  - With `enters`: cued over a position with a way, the spin plays `in`
    instead of the change, loops, and plays `out`; a cue with no room for
    its ways changes in and out over `enters` as a spin without them.
  - Without `enters` (2026-12-14): each position has one of three things.
    Nothing said: the quarter-count blend. Listed in `entersFor`: a plain
    change of those counts. A way in `ways.positions`: the way. The two
    ends are on their own, so a way in may meet a blend or a change out.
    A way's own turn stands for the loop: a cue as long as its ways turns
    with no loop between them. A cue with no room for its ways plays as
    the spin does without them, so a position may be in `entersFor` too,
    for that case. After the way out the performer is in the position
    for whatever is left of the cue.
  - A way that is the only one (2026-12-15): a position's entry may also
    give `inAlone: { keys, joins }` and `outAlone: { keys, leaves }`,
    spins without `enters` only. With a way at one end and none at the
    other, the handover at the loop's first key leaves nothing to play
    beside the way until a whole loop fits, so the spin played its way and
    stood. `inAlone.keys` run from the position's pose to the loop's own
    pose `joins` counts into the loop, and the loop's own keys play on
    from there to its end, then whole loops, then the other end's blend
    or change. `outAlone.keys` run from the loop's own pose `leaves`
    counts into the loop to the position's pose; the loop plays from its
    start to `leaves` before them and they end on the cue's last click.
    What a cue has over that, short of a whole loop, it stands in the
    first key before it turns, never after the way out. Without them a
    lone way is `in` or `out` as before (the rifle's, whose spins enter).
  - `wholeLoopCounts` (`sample.ts`) gives the counts one whole turn takes
    out of a position and into another: with a way at either end, the
    ways' counts and the other end's `entersFor` change, and beside a way
    that meets the loop partway the rest of that loop (`loop - joins`, or
    `leaves`). The planner's floor for a spin that gives room to a toss's
    prep is this number, and so is what it lists as too short
    (`HornPlan.short`). A registry test plays every spin of every family
    between every two of its holds and positions at this length and
    asserts the piece is moving through 80% of the cue at least
    (`movingShare`; 1,800 pairs with the swing flags' circles, 0.93 at
    worst, none exempt).

**At the ends.** A toss leaves the position before through its prep keys
(from `-lead`) and ends at its catch, in its catch position: there is no
settle. By default a spin blends from the position before over its first
quarter count and into the position after over its last. A flourish uses a
half-count change at each end instead (`enters`).

For a spin the position after is usually the position before. It is another
one when a Position cue brings one in as the spin ends (see Timing), so a
spin must work between any two of its family's positions. A toss must work
out of every position of its family.

A spin's blend carries each hand with the piece. A hand that cannot stay on
the piece without leaving the arm's reach lets go, its wrist goes straight
to where the other pose has it, and it takes the piece again when the blend
is over (`MoveSample.on` says which hands hold it at each instant). That
rule is for a spin's two blends only. A toss's prep carries a hand that is
on or near the piece with the piece, so a position too far from the toss's
release grips takes a wrist out of reach and fails `checkMove`: move the
position or the grips.

**A hand that is away from the piece is not carried** (`changePose` in
`pose.ts`). In any change of pose, a hand that is on the piece at one end
and away from it at the other (an arm hanging at the side, as in the
rifle's right shoulder or a drop spin's free arm) goes straight through
the body's space instead of with the piece's frame, which would swing it
round with the piece and through the chest. "Away" comes in steadily: a
wrist within 0.2 m of the piece's line is carried, one 0.4 m or more from
it goes straight, and between the two the hand does a share of each. A
swing flag's free left arm and a pair's left hand, which holds a pole of its
own, always go straight (`Pose.free`, set from the hold's family): the
right pole never carries them.

**A hand that trades faces goes round the piece** (owner, 2026-12-12;
`changePose` in `pose.ts`). In every change from one pose to another (a
change of position, a toss's prep out of a position, a spin's blends), a
hand that lies on top of the piece in the one and under it in the other
does not pass through it. It lets go, its middle swings round the outside
of the piece's cross-section (`section.ts`) on the side its wrist is on,
a hand's thickness (0.03 m) off the wood with its fingers still across the
piece, and it takes the piece again on the other face; `MoveSample.on` is false for it on the way. When both hands trade
faces they go one after the other, the one on top first, so one hand always
has the piece: the first in a little over the first half of the change,
the second in the rest. While the first hand is off, the piece goes only a
small share of its own way (the one hand holding it has not the grip to
move it); it goes the rest while the second hand travels. A hand "lies on a face" when its middle (a palm's length from the
wrist along the fingers) is at or past the section's top or bottom, within
its width: what a key's `lift` says. A hand wrapped round the piece, its
middle on the piece's line, is on neither face and is carried as before.
The rifle's two flats trade both hands, so a change between them, and the
toss's prep out of right flat, are two trips.

## Body work

On a toss the performer watches the piece rise and fall. The head starts
in the release pose, watches the piece into the hands and is in the catch
pose on the catch. The hands are there a quarter count sooner. The
performer is ready to throw again on the catch beat, even when the next
toss has no prep.

`core/guard/eyes.ts` goes by how far the balance point is between the chest
and the toss's peak, so the head keeps moving as long as the piece does.
The angle to the piece would not do: from right under it, a piece a few
feet up is already overhead, and the head would stop there. The peak for the toss's number (`air.peaks` or the
rifle table) sets how much to follow it. A rifle 1 barely lifts the chin.
A 6 or higher can add up to 35 degrees to the usual 15. The lift eases in
over 0.3 count, and the head settles into the catch pose over the last
0.25 count. The neck takes 40% of that lift.

A key or hold can give a `head` pose in degrees. `pitch` is the total
chin lift and `neck` is how much of it turns at the base of the neck
(default zero). The rest turns at the head joint. With tracking on,
`air.ready.head` supplies only roll and yaw. For a fixed pitch, set
`eyes: false` and, for example, `ready: { head: { pitch: 25, roll: 0 } }`
inside `air`. With tracking off and no head pose the performer looks
ahead at the usual 15 degrees.

A performer who stands still also works with their legs
(`core/guard/bodyWork.ts`), so no move needs keys for it:

- **A toss** softens the knees as the piece dips, pushes up through the
  release and a little onto the balls of the feet, and gives again just
  after the catch. How much goes by the seconds in the air: nothing under
  0.45 s, all of it (hips 10 cm down) from 1.7 s, the catch four fifths of
  the prep. In the air the legs stand still, since the piece moves with
  the chest and its arc is its own. With another toss close behind the
  catch there is less give, and none on the catch itself.
- **A swing flag's figure** takes the weight from foot to foot with the
  flag: the hips go up to 7.5 cm toward its side, the knees soft.
- **In a lunge, a plié or a dance position** the give works from there. In a
  kneel and a grand plié the legs have nowhere to go, and nobody shifts their
  weight in any of them.
- **Marching, on a podium or stepping off** there is none of it: the feet
  are the drill's. It fades over the half count at either end of a hold.

Both are Feet rows made at the bake from the standing clip
(`marchers/bodyWorkClip.ts`), feet planted and the legs bent to reach them.
`core/marchers/lowerBody.ts` says when the legs play them; anything else that
asks something of the legs goes through it too.
What plays is a place in the row, a function of the count like the rest, and
the silk reads the same past.

### In a lunge or a kneel

A Lower body cue (`core/marchers/postures.ts`) takes the chest down with it,
and the hands and the piece go with the chest. A pole or a blade that would
then go into the ground is raised, both hands with it, just as far as it
needs (`core/guard/lowered.ts`), so no move needs keys for a posture:

- a held position goes up by what clears the turf, easing in as the body
  goes down;
- a move goes up over the part of it that would hit, and stays its own
  elsewhere. One cut short by the next ends where that one starts;
- a toss keeps its arc over the ground. Thrown standing and caught in a
  kneel, it falls farther, into the lower hands;
- nobody throws leaning over: a bar lunge straightens to a lunge for the
  release and tips again after the catch.

Look at any move in one with `view3d-scrub:sheet --legs kneel`.

## Timing

The owner's rulings of 2026-12-12 ([technique.md](../technique.md), "Color
guard and props") replaced the first version of this section.

**A toss is thrown by its number.** `rifle.toss` takes one cue setting,
`turns`: a whole number from 1 to 10, 1 when the cue gives none. It is the
toss's rotations, and it sets how high the toss goes.

A toss of length `L` on count `c`:

- the prep starts `lead` counts before the click of `c`. The rifle toss's
  is a count and a half: over the half count from `c - 1.5` the hands trade
  to the release grips, going round the rifle, as it goes into **the dip**,
  which is hit on the click of `c - 1` (owner, 2026-12-12): the rifle 45
  degrees to the ground in the plane across the body, the tip and the left
  hand down, the butt and the right hand up. Over the count from the dip
  the right hand drives the butt down and the left lifts the tip, the
  rifle swinging up through level and gathering speed (the keys follow the
  square of the time since the dip), and it leaves the hands on the click
  of `c`, turning on in the air the way the swing goes;
- it is released on the click of `c` and caught on the click of `c + L`:
  `L` whole counts in the air, and the catch always on a beat. The
  shortest toss is one count;
- it is caught directly in its `ends` position and the row ends there.

**The height follows the number** (owner, 2026-12-12). One table says how
high each number's toss peaks: its balance point above the floor
(`TOSS_PEAK` in `arc.ts`, in meters; in feet 5, 6, 7.5, 9.5, 12, 15, 18,
21, 24 and 27 for a 1 to a 10). A 10's 25 to 30 ft is the owner's cap; the
lower numbers are a first take he will tune. A piece with heights of its
own gives its toss a table in `air.peaks` (meters, a 1 first): the flag
toss's is 8, 12, 16 and 20 ft, the pop's one entry, and the sabre's blade
toss takes the first three of the rifle's. The table's length is also the
highest number that toss takes. Those two places, `TOSS_PEAK` and a toss's
`air.peaks`, are the only ones that may write a height. The arc's rise is what takes it from this performer's release and
catch heights up to that peak (`riseFor`). The time in the air only nudges
it, in five steps (`nudgeStep`): none within a quarter of the natural time
either way, a twentieth of the rise more from there and a tenth at one and
three quarters times the natural time or beyond, and as much less on the short side. So a 6
peaks at about 15 ft whether it is caught on 3 counts or 4, and a 3 and a 4
cued for the same counts differ in height as well as spin. The step is in
the row's name (`:h0`), and it is all the tempo changes about a row beyond
its length in counts: two rows that would bake the same have one name.

**The natural length** comes from the height: a toss's natural time in the
air is free fall for its rise (`tossSeconds`), and `tossCounts` is that
time in whole counts at a tempo, a count at least, an exact tie going to
the fewer. The heights it leaves from and lands at are the move's, so ask
through `naturalCounts(move, { from, to, turns }, secondsPerCount)` in
`sample.ts`. A rifle toss out of right flat: at 120 bpm a 1 is 1 count, a 4
is 2, a 6 is 3 and a 10 is 5; at 180 bpm 1, 3, 5 and 7. The scrub page's
"Natural length" button uses it, and the Position lane gives a toss that
length when it is placed (`naturalTossLength` in `src/cues/position.ts`):
the same time in the air, counted in real time over the counts after the
release, so a toss over a tempo change still lands on a beat. It is cut to
the room there is before the performer's next cue or change of piece. The cue library's default
length for a toss is 1.

Between release, peak and catch the balance point is a parabola in time for
the time the cue gives. At the natural length that is free fall; at other
lengths it reads slower or faster than gravity, which is accepted. The
scrub page's readout says "faster than a real toss" under 0.6 of the
natural time and "hangs longer than a real toss" over 1.6. Whole counts
alone can put a natural length well under the natural time: a 2 at 120 bpm
is one count, 0.5 s for a 0.69 s toss.

**The performer stays in the catch position.** After a move with `ends` the
performer holds that position until their next lasting Position cue starts,
then changes to it by that cue's own transition. The cue compile reports
the value underneath a momentary move again when the move ends; the planner
(`hornChannel.ts`, whose header has the rule in full) does not take that
for a change back. It keeps the cue of the last position segment it saw and
skips every later segment of that same cue while the performer is in a
catch position. The first position segment of another cue is the next
position. The 2D figures show the catch position from the catch. Right flat
is the rifle's `up`, so a rifle toss out of the default makes no new look.
An Equipment cue still resets to the new piece's default.

A position that takes effect on the very count of a catch has no time
before it. The toss wins until it is caught, and the change plays from the
catch as a snap (0.2 s, never more than a count).

**A spin that keeps on** (owner, 2026-12-22: "keep spinning low circle" until
it is changed). A spin written with `spin` in the cue library may be a lasting
cue: it spins until the performer's next lasting Position cue, a change of
equipment or the end of the show, in whole loops, and settles into what comes
next on its count. A toss or a position laid over it plays for its own counts
and the spin goes on after. Tosses and flourishes (`toss`) can't last. Counts
left over that don't make a whole loop are held in the first key, as in any
spin, so a next cue an even number of counts away looks best.

However long it goes on, it bakes no more than a short one. A spin's first 8
counts and last 8 play as they are (`SPIN_ENDS`), and between them one loop of
the same row plays over and over (`rowLength`, `rowBehind` in `sample.ts`). So
every loop between must be the same: a move with a `run` has to be steady
there, as the swing flags' circles are from 5 loops (`steadyTurn`).
`longSpins.test.ts` holds every spin to it.

**A momentary position** (a Position cue with a length that is not a move)
replaces nothing underneath. When it ends and no other cue takes over, the
performer goes back to the position they were in before it, which is the
catch position when they were staying in one, by a change from its last
click as long as its own change in took (a snap's length when it came in at
once). A guard position never cuts in or out: one the compile gives no
lead-in changes over a snap from its click. Horn states still cut.

**Back to back.** A move starts from wherever the performer is: the catch
position of the move before it, or the position underneath. When there is
less time than `lead` since the performer came to rest (the catch of the
move before, the click of the change before), the prep is that much
shorter. It keeps its end and drops its start: the keys play in their own
time, and the performer leaves the position for them over the same half
count a whole prep takes, starting when the short prep does. So with one
count between a catch and the next release the performer goes from the
catch position straight into a quick dip and throw, without reaching the
full dip. With less than that half count the toss is released part of the
way out of the position, and with no time at all (a release on the count of
a catch) it leaves from the position itself. `checkMove` plays every toss
with its whole prep, two thirds, a third and a sixth of it, and none. A
piece that comes into the hands inside a move's prep does the same: the
move has the prep there is left, out of the new piece's default hold.

**A least prep.** A toss that declares one (`minPrep`) is never planned
with less. With less time than that since the performer came to rest, the
planner takes the room from what is before: a change of position ends that
much sooner (one that would be left shorter than a snap moves sooner
whole, as far back as the performer was at rest), and a spin settles that
much sooner, its length shorter by it, as long as it still turns one whole
loop (`wholeLoopCounts`, which counts a spin's changes and ways in and
out: a three-count rifle flourish has nothing to give, and a two-count
flag double time gives its second loop). A spin that can't give the room plays whole. Behind a catch
the catch stays on its beat, and with less than the least prep between it
and the release the toss is left out. So is one on the first count of the
show, and one behind anything else with nothing to give. A toss left out
plays nothing, the hold underneath stays, and `planHorn` lists it in
`unplayed` (the cue's id, the move, the release's count, and the counts it
needs and has) for the lane to show. `planHorn` also lists, in `short`,
every spin that plays for less than `wholeLoopCounts` (its cue is shorter
than that, or an event cuts it): it stands in its first key without
turning, or, from a position in `wholeLoops`, turns too little to show. `checkMove` and the arms test play
such a toss with its preps no shorter than its least (`shortPreps`). A
swap that leaves a toss less than its least prep plays nothing of it.

**The drive.** A toss's keys end at an even pace, and the air starts at
its own: a rifle 4 turned five times faster and rose twenty times faster a
sixtieth of a count after its release than one before, so it looked pushed
in midair. Over the last half count of the prep (`DRIVE` in `sample.ts`,
or all of a shorter prep) the sampler adds the push the keys leave out:
the keys' time gathers, then runs ahead into the release, so the piece
turns faster up to it, and the hands and piece sink a little and lift
through it, so it leaves rising. It aims for `DRIVE_SHARE` (60 percent)
of the air's turn and rise, never rising faster than the piece flies off,
so a bigger number drives harder and shows its size before it leaves the
hands. After the release the wrists carry on with the speed they left
with, slowing to a stop over a quarter count (`FOLLOW`): the
follow-through. The drive never changes the keys, the release pose, the
air or the catch, and it is worked out once per row. The arms set its
limits: the most of it they can give (`armsCanGive`) keeps each wrist,
the piece and the arms' swing round the shoulders inside the move
checks' and the arms test's limits, with a margin, and no arm straighter
in the follow-through than the toss itself makes it. Where they can give
none, as in today's blade toss, the toss plays as its keys have it. A toss
whose hands stay where they are sets `air.drive: false` (the flag pop), and
one whose left hand waits while the right throws sets `"right"` (the swing
toss).
Authors don't key the drive: keying the push into a prep as well would
drive it twice.

**A spin settles into the position that arrives as it ends.** A move
without `ends` blends back into the position underneath, or into a position
that takes effect no later than the spin has settled (`length` counts after
its first click): that position's own snap or transition is not played, and
the 2D figures show the old position until the click the new one takes
effect. A position that lands later is an ordinary change, and starts no
sooner than the spin has settled.

**Row names.** A move's row is baked for everything it depends on:
`work:rifle:rifle.toss:rifle.vertical>up:L4:h0:n6` is the toss out of
vertical, caught in right flat (the rifle's `up`), 4 counts in the air,
its height not nudged, a 6. `:p0.25` follows when the prep is shorter than
the lead (in quarter counts, rounded down, and no shorter than the move's
`minPrep`; a prep the planner made room for is named the same way). So a
toss has to pass its checks out of every position of its family, and a
spin between every two.

## What a position may not set

`core/guard/__test__/positions.test.ts` checks every registered position, on
both arms (the roll rules below also cover each family's `up`, `carry` and
`trail` holds):

- no `upperArm`, `halfTurn` or `stick`. They turn the upper arm off its bend
  plane or mean nothing on a guard piece. Say the hand's roll with
  `handTurn`, in degrees;
- a `palm` no more than 85 degrees from where the bend plane leaves the hand.
  Further, and the arm's own rule turns the upper arm over;
- each wrist within an arm's length of its shoulder (`UPPER_ARM + FOREARM`,
  0.205 + 0.264 m);
- the hold's `family` is the family's id, its `state` is its id (the default
  position: `"up"`).

A move's hand keys must also keep no two keys in a row, on the piece at both,
half a turn or more apart in their hand turn.

The sampler decides whether a position's hand is on the piece by where its
wrist is: within 0.095 m (`PALM` plus 0.02 m) of the piece's line. A position
that grips further off reads as not held, and the checks fail loudly.

The same file runs `checkChange` on every change between two of a family's
holds and positions (`up`, `carry`, `trail` and each position, each way), so
a new position is checked against all the others without a line of test:
every wrist stays within reach, a hand the sampler says is on the piece is
on it, a hand that holds the piece at both ends stays on it unless it
trades faces (only then may it let go, to go round), one hand always has
the piece, no
hand trades faces of the piece through it, and the whole piece stays out of
the head and the torso on the way. It also runs `checkMove` on every
registered move out of each of those holds (a toss into its `ends`; a spin
over each, and to and from `up`), as a floor under the family's own test.

## What the arms must stay inside

`apps/desktop/src/view3d/window/performers/marchers/__test__/guardArms.test.ts`
poses every registered move (a toss out of every position of its family,
for a 1 and a 6, at three lengths and with the shorter preps; a spin over
every position and from each into each other) and every change of position,
on the real skeleton, sample by sample as the bake poses them. Its header states the
limits:

- **No jump:** no arm bone turns more than 40 degrees between two samples in
  a row. The worst case today is 34, a hand coming back to the flag's pole
  at the end of a drop spin. A rifle toss's prep has a test of its own that
  keeps it under 32 (it is 30), so a later change to a key has room.
- **Thickness:** neither the forearm nor the hand is turned more than 100
  degrees about its length from the bone before it (worst today: 82),
  and the upper arm's thumb side stays on its bend plane's side at every
  sample. The skin between bones wrings flat as they turn half a turn apart.

An arm rolls with `handTurn`, never with `upperArm`, `halfTurn` or a far
`palm`.

## How to check a move

1. **`checkMove`** (`core/guard/__test__/checkMove.ts`), from the family's own
   test file:

   ```ts
   checkMove(move, {
     from: holdOf("rifle", "rifle.vertical"),
     to: holdOf("rifle", "rifle.rightFlat"), // a toss: its `ends`
   });
   ```

   It plays the move at several lengths and at 0.25, 0.5 and 1.0 s a count,
   60 samples a count (a toss thrown by its number as a 1 and a 6, and with
   its whole prep, half of it and none), and throws on the first sample that
   breaks a rule, naming the move, length, number, prep, tempo and count
   (`t`, counts after the first click). It checks:
   - the keys: order, a lead that is a length of time, release at 0, whole turns, a
     spin's closed loop; and that a toss's catch position has a hand on the
     piece and is not half a turn round from the release;
   - that it starts in `from` and ends in `to`: for a toss, from the catch;
   - that a toss is released on a click and caught the cue's length later,
     on a click;
   - that the wrists reach their shoulders, that at least one hand is on
     the piece whenever it is not in the air and none while it is, and that
     each hand the sampler calls on has its wrist within `PALM + SLACK`
     (0.095 m) of the piece, end to end: past the butt or the tip counts as
     off;
   - that no hand goes from on top of the piece to under it, or back,
     through it: between holding it on one face and on the other the hand's
     middle is never inside the piece's cross-section and goes beside it, a
     hand's thickness (0.025 m) clear;
   - that the whole piece, a point every 0.1 m from end to end, stays out
     of the head (a 0.14 m sphere at 1.62 m) and the torso (a box 0.34 m
     wide and 0.22 m deep from 0.95 m to 1.5 m up), in the hand and in the
     air;
   - that nothing goes faster between two samples than about one and a half
     times today's fastest move: 0.085 m for a wrist, and in the hand
     0.13 m for the piece's origin and 17 degrees of turn;
   - that nothing jumps: no step is more than 0.01 m, or 1.5 degrees, above
     the steps on both sides of it;
   - that the air follows the arc for its number and turns that many times,
     and that at its natural length the piece comes into the hands no
     faster than 1.25 times its own fall (scaled where whole counts make the
     natural length shorter than the natural time).

   The speed limits and what was measured are beside the constants in
   `checkMove.ts`. If a move trips one for a reason that is not a defect,
   say so in the pull request and raise it there, with the new measurement
   in the comment; do not work around it in the move.

   `lengths` defaults to 1, 2 and 6 and its natural length for a toss and 1,
   2, 3 and 6 for a spin;
   `turns` to 1 and 6; `preps` to the lead, two thirds, a third and a sixth
   of it, and 0. Pass what a cue
   will use: the rifle's test plays every number from 1 to 10 at its natural
   length at 90, 120 and 180 bpm and a count either side. Check a toss out of
   every position the family has, and a spin over each and from each into
   each other: a spin settles into whatever position arrives as it ends.

   A new position needs no call of its own: the registry test runs
   `checkChange(from, to)` on every pair (above).

2. **The registry tests** run on a new entry without any change: that every
   move is filed under its own id and family, that every move and position
   has a bake row, the change and move checks above, and the arm limits. Run them with
   `pnpm --dir apps/desktop exec vitest run src/view3d`.

3. **The scrub page** shows it. From `apps/desktop`:

   ```bash
   pnpm run view3d-web:dev
   # http://localhost:5173/scrub/?piece=rifle&move=rifle.toss&turns=4&length=2&bpm=120&t=0.5&view=both
   ```

   The query string holds the whole state (`piece`, `move`, `from`, `to`,
   `length`, `turns`, `again`, `bpm`, `t`, `view`, `feet`, `zoom`, `step`),
   so a link is one frame. `move` takes a move or a position. `turns` is a
   toss's number, and "Natural length" sets the length it takes at the
   tempo. `again` plays the move a second time, that many counts after the
   first ends (0: on its catch), to see two moves join. `to` is the
   position a spin settles into when it is not the one underneath (`from`).
   The readout under the views gives a toss's number, its length, the count
   it is caught on and its peak in feet. The pickers list `GUARD_FAMILIES`.
   The page draws through the window's own bake and playback. Details are in
   `apps/desktop/view3d-web/README.md`.

4. **A contact sheet:** one PNG, front views over side views, a frame every
   half count, labeled with the count and what the sampler says.

   ```bash
   pnpm run view3d-scrub:sheet --move rifle.toss --turns 4 --length natural --bpm 120 --out /abs/path/.scratch/guard-moves/sheets/rifle-toss-n4-120.png
   ```

   Give `--out` an absolute path: it resolves from the directory you run in.
   Useful flags: `--turns` (a toss's number), `--length natural` (the length
   that number takes at the tempo), `--again 0` (the move a second time, on
   the count the first ends), `--from rifle.vertical`, `--to` (the position
   a spin settles into), `--step 0.25` (or finer: `0.0625` shows a hand going
   round the rifle), `--zoom close` (the hands), `--feet forward` (marching),
   `--start`, `--end`, `--tile 600x640`. The command drives Playwright's
   Chromium. If it says the browser is missing, install it once:
   `pnpm --dir apps/desktop exec playwright install chromium`. Open the sheet and look
   at it: at the release, the catch, and quarter counts through the air and
   the blends. Sheets go in `.scratch/guard-moves/sheets/` at the worktree's
   root. They are not committed: check `git status` before you commit. Attach the ones that show the move to its pull request.

A move is a first take until the owner or a guard instructor checks it. Mark
it so in a comment on the move and with a dated line in
[technique.md](../technique.md), "Color guard and props".

## Known gaps

- **The drop spin's slide in is early.** The written technique drops on
  count 1 and slides to the choke on count 2. `flag.dropSpin` slides while
  it drops and is nearly at the choke by count 1 ([flag.md](flag.md)).
- **`ON.tab` (0.345 m, `flag.ts`) assumes the default silk header.** Another
  silk shape moves the tape the drop spin turns about.
- **The silk reads the pole from the baked rows alone**
  ([props-spec.md](../props-spec.md) section 7): it swings, settles and goes
  around the performer by itself, so `MoveSample.turnRate` and a spin's
  `plane` still have no consumer.
- **A hold's `on` is a guess** from the wrist's place (see above).
- **First takes the owner has not confirmed:** the rifle toss turns
  clockwise from the performer's view; the heights of a 1 to a 9
  (`TOSS_PEAK`); where the dip sits (its pivot 0.12 m above the flats'
  line, 0.28 m in front of the body and 0.12 m to the performer's right of
  center, so both arms reach it);
  `rifle.vertical` (center line, hands at belly and chest, muzzle at about
  nose height); the elbows' hang in the two flats.
- **Numbers share a length at some tempos.** The natural length is whole
  counts, so at 120 bpm a 3 and a 4 are both 2 counts and a 1 and a 2 both
  one. They still differ in height and spin, and a number's fall is then
  faster or slower than gravity (above).
- **A toss with no time for its prep leaves from the position itself**, not
  from the release grips at shoulder height: right behind a catch it goes up
  from the waist, in right flat's grips. It still reaches its number's
  height. With a one-count air its arms get only part of the way to where
  they wait.
- **A hand going round the rifle turns over, it does not wrap.** Both of a
  flat's grips have the fingers across the rifle pointing forward, one palm
  down and one palm up, so the trip between them is the forearm's roll: the
  hand slides round the body's side of the wood a hand's thickness off it,
  fingers still across, and can't keep its palm on the wood all the way.
  Its fingers open for the trip and close again on the other face.
- **A position cued on the count of a catch changes after it**, over a snap,
  whatever transition its cue asked for: the compile leaves the planner no
  length for a transition the toss covered.
- **A spin's arriving position is not played by its own transition.** The
  spin's final blend, change or way out takes its place.
- **A toss or spin value with no move** would keep the hold underneath.
  There is none now.
