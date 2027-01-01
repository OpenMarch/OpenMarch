# Drill text archive format (`.drl`)

Reverse-engineered notes for the `.drl` drill document a third-party drill
designer writes. Confirmed against a real 2.4 MB show (173 performers, 20 props,
23 sets, 7 subsets): the reader consumes every byte, and the positions match the
designer's own printed charts on every page (median error under 0.25 pt on a
1:24-yard chart). Files from an older release of the designer (§6) have a few
values fewer. As in `FORMAT.md`, the vendor and product are never named.

Reader: `src/drl/` — `textArchive.ts` (the cursor), `drlDocument.ts` (the
schema), `drlPaths.ts` (path geometry), `drlShow.ts` (to `DrillShow`).

## 1. Container: a C++ text archive

The file is one line of space-separated values, starting
`22 serialization::archive 14` (signature length, signature, library version).
There are no names or type tags:

- Integers and floats are written in declaration order. Floats are `%.9e`
  (single precision) or `%.17e` (double).
- A string is its byte length, one space, then that many bytes, so strings may
  contain spaces. Decode as Windows-1252 so byte lengths equal string indexes.
  Notes use byte `0x0F` where the author typed a line break.
- **Class headers.** The first time a class is written as a plain object, two
  integers come first: `tracking version`. Later objects of that class have no
  header. `tracking` is always 0 in these files (no object ids).
- **Pointers** start with a class id. Ids are given out in the order classes are
  first seen (objects and pointers alike), starting at 0. A pointer to a class
  not seen before is followed by the class's exported name when it has one
  (`23 16 CEAngleUpperBody 0 0` → id 23, name, tracking 0, version 0), then its
  header.
- **Collections**: most are `count item_version items…`; the performer list and
  each performer's keyframe list are `count items…`.

Because ids are positional, the reader must name every class at exactly the
point the writer first serialized it. The sample declares ids 0–61.

**A header that isn't `0 version` or `1 version` means the reader lost its place
earlier**, usually because an older or newer file has a value more or fewer in a
class before it. Compare the class versions with §6 first. Real object tracking
(flag 1) hasn't been seen.

## 2. Top level

`Document(v5)`: int (goes up with the designer's release), float (zoom),
`ShowInfo(v2)` (title, subtitle, document path, directory, file name, audio path,
int, int), `Band(v7)`:

- performer count, then that many `Performer(v6)` (§3)
- the trailer (§5)

## 3. Performer

instrument (e.g. `altoSax`; empty for a prop), first name, int, int,
`Label` {label, e.g. `G1`}, `PerformerId` {id string, e.g. `19`; forms refer to
performers by it}, group name, last name, year, int, figure image,
keyframe count + `Keyframe(v3)`… (one per set), `hasProp` + `Prop` pointer when
1 (§3.3), int, CSS color (`rgb(r, g, b)`), `Rgba` {4 floats}.

Names are the tool's stock names unless the author typed real ones; the reader
drops a name shared by the whole cast.

### 3.1 Keyframe: a performer at one set, and the move out of it

| Field                                     | Content                                                                          |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| int, float, float                         | unknown                                                                          |
| equipment                                 | equipment id from the tool's catalog                                             |
| `MoveStyle(v2)`                           | type id, name (`Set`, `Spin`, …), `Value`                                        |
| `StepState`                               | type id, `Value`                                                                 |
| `ColorName`                               | name, `Value`                                                                    |
| `Position`                                | x, y, z                                                                          |
| `FormRefs`                                | collection of `FormRef` {index, form name, int, int, `Vec2` facing, float}       |
| `Uniform` → `UniformLook`                 | name, int, `Value`                                                               |
| `Timeline` → `TimelineBody` → `ChangeMap` | map of count → `ChangeGroup` pointer {count, `ChangeList` {pointers to changes}} |
| leg count, legs                           | §3.2                                                                             |

`Value` is {property type id (1700–1720), float, int}. Change classes are
`CEAngleUpperBody`, `CEAngleLowerBody`, `CEAnimation` (e.g. `Kneel 3`),
`CEEquipmentChange` (equipment id), and pointers to the state classes above
(`MoveStyle`, `StepState`, `ColorName`, `Uniform`).

### 3.2 Legs and paths

A set's move can be split by **subsets** (§5.2). Each performer's move is one or
more legs; a leg may span several subsets when the performer has no waypoint at
the subsets in between.

Leg: int, `Path` → `PathBody` → `PathItems` {generated flag, item count, items},
int, `LegTiming` {int, start subset index, counts}, end fraction (share of the
whole set's counts), float.

Path items alternate node, link, node, …:

- node: `1`, then (headers on first use) `1`, `Point3` {x, y, z}, time `t` (0–1
  of the leg)
- straight link: `1 2`, `PathLink` {2, `Handles` {0 0}}
- cubic link: `1 3`, `PathLink` {3, `Handles` {2 0, two `Point3` pointers}}

Between nodes the performer keeps an even pace along the link (true of every
path in the sample). A node pair with equal positions and increasing times is a
pause. Generated paths (flag 1) are a plain straight line.

### 3.3 Prop

`Prop(v4)` pointer: width, depth, height (units), three floats, int, model name,
six `PropFace` {image, float, float, int, int}, int, four floats, then a
`PropBase` header with no data. Props are performers with an empty instrument
and a numeric label.

## 4. Coordinates and units

One unit is **10 feet** (3⅓ yd, 16/3 eight-to-five steps). x = ±15 is the goal
lines; y = ±8 the sidelines, **+y toward the back**. The reader flips y to the
`DrillPoint` convention (+y toward the front). Confirmed by fitting printed
chart labels: 24.10 pt per unit across, against 7.23 pt per yard.

## 5. Trailer

1. int, look count + (figure model, uniform file)…
2. A fixed run of field and display settings: 6 integers, label font (a Windows font
   string), a string, 3 integers, **half the floor's width, half its depth** (floats, §5.4), a float, 5 integers, 2 floats, 2 integers, 40 floats (ten
   RGBA field colors), 4 integers, 2 floats, int, string, 4 grid-line colors, 7 integers,
   float, int, float, 18 integers. **Eight class headers sit inside this run**; the
   reader reads it value by value and registers eight placeholder classes so
   later ids stay in step.
3. first set number (int)
4. `SetList` {collection of `Set` pointers} (§5.1)
5. 3 integers; frames per set (collection); **milliseconds into the audio at which
   each set starts** (collection, sometimes empty); int;
   audio path; audio length (ms); int. With no start times, each set's tempo times
   its counts. The unit of the frames isn't known, so they aren't used.

### 5.1 Set

`Set(v1)`: `SubsetList` {collection of `Subset` pointers}, tempo (bpm).

`Subset(v6)`: counts to the next (sub)set, int, 4 floats (chart view), note,
`FormList` {int, int, count, forms…}, int, int, `SubsetExtra` {int, int},
`SubsetAudio(v1)` {string, string}, int.

**Counts live on the set a move leaves**: set N's counts are the move N → N+1.
The note is the one printed on set N's chart and describes the move _into_ N.
The last set's counts are a closing hold.

### 5.2 Subsets

Subset 0 is the set itself; subsets 1… are printed `NA`, `NB`, …. Each subset's
counts run to the next subset (or the next set).

### 5.3 Forms

A form is a type id then an object:

- `504`, `CurveForm`: `Outline` {collection of `Vec2` pointers, 45 samples}, int,
  10 floats (curve parameters), 6 integers, `MemberList` → `MemberListBody`
  {collection of `FormMember` pointers}, form base.
- `501`, `LineForm`: number of ends (2 in the one line seen, others are refused), x and y of each end, float
  (spacing between members in 8-to-5 steps), 5 integers (the first is the member
  count), `MemberList` as above, form base.
- `500`, `PathForm`: length, int, collection of paths (§3.2 layout), members,
  form base.

`FormMember`: performer id (empty for an open slot), `Position` pointer. Form
base: type id, 3 integers, `FormLabel` {double, 4 floats}, name (`Form 3 Set 26
Subset 0`).

### 5.4 Floor size

A football field is stored as 18 by 7.875 units: 180 ft to the outside of an end zone, and
the sideline rounded to the 3.75 ft grid. Another floor stores its own size: in the one seen,
4 by 2.5 is 80 × 50 ft. Measured from that front edge in 22.5 in steps, nearly every spot is a
whole step; from a football sideline, none is. Everyone who moves stays inside it, and the
file's floor picture has its shape. Performers who never move may stand outside it. The
picture is only a file name; the image isn't in the file.

## 6. Older releases

The first integer in `Document` goes with the release: 25 in the sample above,
24 in an older one. In a 24 file two classes are a version lower and lack their last
value:

| Class      | 25  | 24  | What 24 leaves out                      |
| ---------- | --- | --- | --------------------------------------- |
| `ShowInfo` | v2  | v1  | the second integer after the audio path |
| `Subset`   | v6  | v5  | the integer after `SubsetAudio`         |

Read by class version, not by release number. Every other class checked has the
same version in both. The 24 file has no curve or path forms, so theirs aren't
confirmed.

## 7. Mapping to `DrillShow`

- Each set and subset is a `DrillSet`, named `53`, `54`, `54A`, …; subsets are
  `isSubset`. Counts move to the set they arrive at.
- Positions at subsets are read off each performer's leg at the subset's moment.
- A page's drawn path is the piece of the leg walked in that page, kept only when
  it isn't a straight line at an even pace.
- Follow the leader: performers whose path passes through the start of another
  performer are chained tail → leader; a chain is kept when every member's path
  lies on the joined trail (within 0.02 units).
- Audio sync: per-count times from the per-set start times.
