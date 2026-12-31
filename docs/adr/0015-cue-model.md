# 0015: Cue model: one parameter per cue type

<!-- cspell:words shako -->

- Status: accepted by the owner on 2026-11-15, decision by decision, in a
  design pass (the record is under "Decisions with the owner"). Amended on
  2026-11-25 for Facing: a cue is its result, and its transition leads into
  it (see the amendment at the end). Amended on 2026-12-05: props get cues,
  starting with Facing for their turn. Amended on 2026-12-08: a cue can
  follow a tag or a section, and Dot style is a 2D-only cue type that
  replaces tag appearances (changes D-1, D-3, D-4, D-9 and D-10; revised
  2026-12-11 for the v0.1.7 conversion and 3D colors).
- Date: 2026-11-15
- Supersedes in part: [ADR 0004](0004-performer-cues.md) D-1 to D-3 and its
  channels, including those of its 2026-10-11 amendment, and the Feet default
  of its 2026-11-11 amendment. ADR 0004's compile module (D-6), 3D View
  amendments (D-7) and beat deletion rule (2026-10-15) stand.

## Context

Three issues wait on the cue model:

- **#966 equipment changes:** the guard switches between rifle, flag and
  sabre. Show it now, select "Rifles" by who holds one at a moment, and handle
  logistics such as put-downs later.
- **#976 look changes:** reveals, capes off, lights on the uniform or shako,
  unzipping that changes the color scheme.
- **#775 mark time:** marchers mark time too often, and nothing can say
  "stand here" for some of them.

The owner (Alex) gave the model on 2026-11-14:

> A cue just means a definition at a moment in time, and it's either relevant
> for just that moment or perpetuates until the next cue of that type
>
> To me, a cue modifies an entity of a component (the performer) and each cue
> type controls a specific param.

The owner also wants the timeline to have separate lanes for equipment,
looks, facings and so on.

ADR 0004 is the earlier design, from the 3D work. Its compiler shipped
(`packages/core/src/cues`) and drives the 3D View with show defaults only. Its
storage, Visuals mode and item placement are parked on
`archive/pre-convergence` (002b6da97), and ADR 0011 dropped their tables. No
file on fork main holds cues.

### The parked design against the owner's model

**Where it agrees**

- A state cue is the owner's lasting cue: the latest one at or before a count
  wins.
- A cue sits on a beat id, and its instant is the count's click.
- Defaults are never stored. Each has a show setting, and a cue changes it
  from a count.
- Carry, Silk and Uniform each hold one value and cut on their count.
- Compile is pure, and it can say why a performer does something on a count.

**Where it is more complex than the model needs**

- **Channels are body regions.** `feet` holds pace, moving technique, hold
  technique and step-off foot; `horn_equipment` holds horn position, stick
  position, guard position and equipment work; `body` holds posture and
  choreography. Because the latest cue wins the whole channel, a cue that
  sets one of them resets the others to their defaults.
- **Phrases** are a second kind of cue with their own library values, a
  minimum of 2 counts, stretchable sections, overlap flags, a `phrase_assets`
  table and "copy into show". The model needs only "for just that moment".
- **Take-overs:** a cue on one channel owns another (kneel over Feet,
  choreography over Horn/Equipment).
- **Targets with precedence:** band, section, tag or hand-picked, resolved
  live, with the narrower group winning on a tie.
- **Item placement beside cues:** holders, hands, crew, ripple groups and a
  beat rank. That is logistics, which #966 puts later.

**What is missing**

- **"For just that moment" on every type.** Phrases exist only on
  Horn/Equipment and Body, and they are never one count long.
- **Selecting by what a performer holds at a moment** ("Rifles").
- **Equipment on the 2D field.** Only the 3D View would show it.
- **"Stand here".** It takes a Feet cue that restates pace, technique and
  step-off foot.

## Decision

### D-1 What is a cue, and what isn't

- **Entity:** a performer (a `marchers` row of type `marcher`). Amended
  2026-12-05: props get the cue types that fit them, starting with Facing
  (see the amendment).
- **Cue type:** controls exactly one parameter of a performer.
- **Cue:** a type, a value, a moment (a beat id, at the count's click) and the
  performers it applies to.
- **Only things that change independently of the drill are cues.** Something
  that belongs to a hold or a move is stored on that hold or move:
  - hold style (stand or mark time) is a property of the hold (D-5);
  - pace and step style are properties of the move, when they are built;
  - step-off foot and dot mode stay show settings.
- Amended 2026-12-08: Dot style is a cue type although it is a 2D view aid,
  not a show event (see the amendment).

### D-2 Lasting and momentary

- Each cue is **lasting** or **momentary**, chosen per cue, for any type.
  - **Lasting:** sets the parameter from its moment until that performer's
    next lasting cue of the type.
  - **Momentary:** applies for a length in counts (1 by default), then the
    lasting value shows again. It never changes the lasting value.
- Each value has a natural default: Equipment, Look and Facing are lasting; a
  toss is momentary. The choice stays open wherever it makes sense ("sabre for
  8 counts, then back"). A value that works only one way is locked: a toss is
  momentary only. Amended 2026-12-22: a spin can last (see the amendment).
- **Transition length:** a cue may say how many counts its change takes
  ("horns down over 2", "turn to the back over 4"). Each value has a default,
  such as a snap for horns and 2 counts for a facing change. Amended
  2026-11-25: a Facing change is a snap unless given a transition (see the
  amendment).
- Before a performer's first cue of a type, the parameter has its
  **default**: a show setting or the section's, never stored as a cue.

### D-3 Cue types

Each type is a lane on the timeline (D-6).

| Group     | Cue type  | Parameter                | Values                                                                     | Default                |
| --------- | --------- | ------------------------ | -------------------------------------------------------------------------- | ---------------------- |
| Equipment | Equipment | What the performer holds | The section's instrument, flag, rifle, sabre, nothing                      | The section's usual    |
| Equipment | Position  | How it is held           | Horn up, down, trail; sticks playing, in, down; set, port, present; tosses | Up, playing or set     |
| Equipment | Silk      | A held flag's design     | Plain color; artwork later                                                 | The section's color    |
| Looks     | Look      | Which uniform look       | A look from #972                                                           | The band or guard look |
| Facing    | Facing    | Where the performer faces | Front, back, side 1, side 2, direction of travel, an angle, toward a point | Front (bass drums: side 2) |
| Body      | Posture   | The body's posture       | Neutral, kneel; body visuals later                                         | Neutral                |

- **Lights** is its own on/off type under Looks, added later. Lights are not
  folded into looks, so a show with 3 looks and lights doesn't need 6.
- Hats and capes can become their own types once garments exist (#971).
- A value can say where it applies. A Position value fits only the equipment
  it names (horns up skips a rifle). A kneel shows only while the dot holds.
  When Equipment changes, Position returns to the new equipment's default
  until its next cue.
- No take-overs. Which body parts a value moves is the renderer's business.
- Amended 2026-12-08: Dot style joins Looks, for the 2D field and printed
  charts only. Silk's default becomes the uniform's color instead of the
  section's color above (see the amendment).

### D-4 Who a cue applies to

- **A cue stores the performers that were selected when it was made.** The
  list is fixed; it doesn't follow later changes to sections or tags.
  Amended 2026-12-08: a cue can instead follow one tag or one section, and
  same-count ties are ranked (see the amendment).
- Groups (a section, a tag, "holding a rifle at the playhead", a hand-picked
  set) are **selection tools only**. "Select Rifles" picks whoever holds a
  rifle at the playhead, whatever their section (#377's `#rifles`). Core
  answers "who holds what on count N" from the compiled cues.
- For each performer and type, the latest cue at or before a count wins. There
  are no precedence rules between groups. Amended 2026-12-08: same-count
  ties are ranked hand-picked, tag, section (see the amendment).
- A cue keeps a display-only **label** of how its performers were picked, such
  as "Trumpets".
- Accepted costs: a marcher added to a section later doesn't inherit that
  section's earlier cues, and fixing them is by hand. A group that follows the
  show can be added later without changing stored cues. Amended 2026-12-08:
  a cue that follows a tag or section is that group (see the amendment).

### D-5 Mark time

- **Holds stand still by default.** Mark time is opt-in.
- **Each Held hold can carry a style:** stand, mark time or high mark time,
  set on the hold for the performers in it. No style means the show setting.
- **The show setting's default becomes Stand.** Set to Mark time, it keeps
  today's rule: a holding performer marks time while anyone in the band
  travels, and stands when the whole band holds.
- This answers both halves of #775 ("too often" and "stand here") without
  cues, and gives #655's stops their mark time or halt.

### D-6 Equipment and logistics

- Equipment belongs to the performer: "G3 holds a rifle from count 40". The
  default comes from the section: a Rifle section holds rifles, Flag and Color
  Guard hold flags, winds and battery hold their instrument.
- The 2D field and the 3D View both show what each performer holds at the
  playhead.
- **Logistics comes later**, through one optional item link on the Equipment
  cue to an `items` row of kind `equipment`. The item's whereabouts are
  derived from the cue: in the performer's hands while the cue lasts, and at
  its placed spot otherwise. There is one source of truth, and cues without a
  link keep meaning "a rifle from somewhere". Nothing is reserved in storage
  now; the nullable column comes with logistics.
- Appearances' dormant `equipment_name` and `equipment_state` columns stay
  unread.

### D-7 Timeline lanes

- One lane per cue type in the main timeline, under the drill rows, grouped as
  in D-3. Each lane can be shown or hidden, and all are hidden by default.
- A lane draws a lasting cue as a bar to the next one and a momentary cue as a
  block of its length.
- There is no separate Visuals workspace: cues are timed against the drill, so
  the drill stays in view.
- A prototype settles the rows inside a lane, when performers have different
  values at once, before the lanes are built.

### D-8 Ripples

Ripples are later, as one design for both moves and cues: an order through
the performers and a delay per step. A cue already stores its performers, so a
ripple adds an order and a delay to that list without changing existing cues.
Until then, a ripple is several cues on successive counts.

### D-9 Storage

- `cues`: `id`, `type`, `beat_id`, `value`, `settings_json`, `length` (null
  for a lasting cue), `transition` (null for the value's default), `label`,
  `notes` and the shared timestamps.
- `cue_marchers`: `cue_id`, `marcher_id`. Every cue has its performers here.
  Amended 2026-12-08: a cue that follows a tag or section has no rows here
  (see the amendment).
- `timeline_held_marks` gains a nullable `style` (`stand`, `markTime`,
  `highMarkTime`).
- `type` and `value` are checked in code, not by a CHECK constraint. A build
  that doesn't know a type keeps its cues and ignores them, so a new type
  needs no migration.
- ADR 0004's write rules stay: history, repair, and carrying cues forward when
  beats are deleted, per type and performer.

### D-10 Compile

`@openmarch/core`'s cue module keeps its shape (compile, trace, flags). Its
public types change:

- `CueChannel` becomes the cue types of D-3, and a cue is lasting or
  momentary, with a length and a transition.
- A cue names its performers; targets and precedence leave the input.
- The Feet channel leaves. Hold style comes from the holds and the show
  setting.
- Phrases, phrase assets and take-overs leave the input and output.
- A new query answers who has a value on a count.
- Amended 2026-12-08: following cues are expanded to performers before
  compile, and the tie-break reads a rank before the newest id (see the
  amendment).

### What comes back from the archive, and what doesn't

**Comes back, simplified**

- the `cues` and `cue_marchers` tables, their write paths, undo and query
  hooks (`db-functions/cues.ts`, `useCues`);
- the beat deletion rule;
- the 3D window reading stored cues (`useStoredCues`);
- the lane drawing, the who list and the why readout, as starting points for
  the lanes (`VisualsCueBand`, `visualsLanes.ts`, `visualsWho.ts`,
  `visualsWhy.ts`).

**Stays parked**

- item placement, holders, crew and artwork slots, until logistics;
- the embedded Library and `library:` values;
- per-set dot mode (`page_performer_settings`).

**Dropped**

- `phrase_assets` and the phrase asset format, which can return with tosses
  and choreography as an authoring format;
- take-overs;
- the `feet`, `horn_equipment` and `body` channels;
- live targets and group precedence (amended 2026-12-08: a cue can follow a
  tag or section; see the amendment);
- Visuals mode as a separate workspace.

### Build order

1. **Mark time:** holds stand by default, with a style on each Held hold. It
   needs no cues and closes #775.
2. **Cue foundations:** core types, storage and undo.
3. **Equipment, end to end:** set it for a selection, see it on the 2D field
   and in 3D, select by equipment at the playhead, and its lane. That is the
   "show it now" part of #966.
4. **Facing and Position,** with transition lengths.
5. **Look,** after the looks model (#972).
6. **Later, in no fixed order:** tosses and other momentary values, Lights,
   ripples, logistics.

## Decisions with the owner

Worked through one at a time on 2026-11-15.

1. **What a cue is:** only something that changes independently of the
   drill, one parameter per type. Hold style, pace and step style are not
   cues. Agreed after the owner asked whether hold style should be a cue at
   all.
2. **Lasting or momentary:** chosen per cue for any type, with a natural
   default per value and locks where only one makes sense. Agreed; the owner
   noted that equipment is almost always lasting but the option doesn't hurt.
3. **Who:** a cue stores the selected performers; groups only select. The
   owner rejected the proposed live groups: adding a cue by section means the
   section was selected at that moment. Revisited 2026-12-08: the owner
   chose to let a cue follow a tag or section (see the amendment).
4. **Equipment:** performer-first, logistics later through an optional item
   link. Agreed.
5. **Look and Lights:** separate types. Agreed; Lights can come later.
6. **Mark time:** a style on the hold, with Stand as the show default and mark
   time opt-in. The owner chose Stand over today's mark time while the band
   moves.
7. **Lanes:** show/hide lanes in the main timeline, no separate workspace.
   Agreed.
8. **Dropped:** take-overs and phrase assets. The owner kept transition
   lengths ("a horns down that takes 2 counts, a facing change that takes 4")
   and wants ripples for both moves and cues, so they come later as one
   design.
9. **Build order:** as above. Agreed.

## Consequences

- A cue can never reset a parameter it doesn't name.
- Six cue types now, against seven channels. Lanes are hidden until shown, so
  the timeline stays calm.
- `@openmarch/core`'s cue types change, which is a public package API change.
  The 3D View's compile call changes with it.
- Two tables return to the file format and one column is added. Older builds
  ignore them and play the defaults.
- Shows need no conversion: no file on fork main holds cues. Shows that never
  changed the hold setting switch from mark time to stand.
- A marcher added to a section later doesn't pick up that section's earlier
  cues. Amended 2026-12-08: unless the cue follows the section (see the
  amendment).
- Tosses and choreography have no authoring format until momentary values are
  built.

## Verification

- Compile unit tests: one parameter per type (a Position cue leaves Facing
  alone); lasting and momentary cues, including one count; transition
  lengths; the latest cue per performer wins; the Position fit rule; defaults.
- Mark time tests: holds stand by default; a Held hold's style wins over the
  show setting; the show setting at Mark time keeps today's band rule.
- Schema and history tests for the two tables and the new column, and the
  beat deletion rule.
- An unknown cue type survives a save in a build that doesn't know it.
- End to end: set a rifle for the selection at a count; the 2D field and the
  3D View show it from that count; "Select Rifles" picks those performers
  there and not before.

## Amendment 2026-11-25: a cue is its result, and its transition leads into it

Settled with the owner on 2026-11-25 while building Facing cues (fork #993),
after trying a turn that started on its cue's count. It confirms D-2's
transition rule, makes it the rule the cue lanes edit by, and fills in D-3's
Facing row.

### Decision

- **A cue is its result:** "facing 180° by count 3". Its count is where the
  value is in place.
- **The transition is a separate piece in front of the result.** It leads
  into the cue's count over the cue's transition, counted inclusively as D-2
  says: a transition of L counts starts on the click of count − L + 1, so it
  changes over the L − 1 counts before the cue, and 1 (or none, for a value
  whose default is a snap) is instant. It never starts before the
  performer's previous cue of the type: it starts there instead, and the
  compile flags the cut (`transition_cut`). This is the rule Equipment,
  Position and every other type already compile by (`transitionSegment`), so
  Facing, Position (#1297) and later types share it.
- **For Facing, the transition turns at an even speed** per count (linear), in
  unwrapped degrees. A renderer doesn't ease it.
- **Editing follows the model.** In a cue lane, the result's bar starts on
  the cue's count. Dragging its start, or the transition's, to the left
  grows the transition backwards into the hold before it and leaves the
  result on its count; dragging it back to the count makes it instant.
  Moving the bar moves the cue and its transition together. To face back on
  count 3, turning over the 2 counts before, the cue sits on count 3 with
  its transition starting on count 1.
- **Facing** (D-3's row, as built):
  - A facing is an angle in plain degrees: 0 front, 90 side 2, 180 back, 270
    (or −90) side 1. Angles aren't wrapped: 360 is a full spin, and −270
    ends where 90 does after turning the other way. A positive angle turns
    toward the performer's own left as they face front (side 2 is the
    audience's right).
  - Each performer turns from their own angle. Front, Back, Side 1 and Side 2
    go to the nearest equivalent angle from it (half a turn either way goes
    left), Turn left 45° and Turn right 45° from it, and an angle exactly.
  - Facing cues are lasting only, and a snap unless given a transition (the
    2-count default above no longer holds for Facing).
  - Before a performer's first Facing cue they face their section's default:
    front (0°) unless the section gives another. Bass drum and flub drum
    sections give side 2 (90°, the right side toward the front), set on the
    section (`Section.defaultFacing`), not stored as a cue (2026-11-26). Parade
    sections can give their own the same way.
  - Direction of travel is offered (2026-12-22): performers face the way
    their path points at each instant, so they turn evenly through a curve
    and snap at a corner, and a hold keeps the last direction. The laps of a
    path aren't spins: the next cue turns from the angle within half a turn of
    the front (2026-12-25). Toward a point
    stays in the library, not yet offered.
- **The feet follow the path for any facing.** A facing that differs from
  the travel is a slide, backmarch or crab step whichever way the body
  faces, and the 3D View works out which.

### Consequences

- The compiled Facing segments carry each performer's angle (`degrees`, and
  a turn's `fromDegrees`), and `facingAt` answers the angle at any time.
- A transition's length as people see it (the counts before the cue) is one
  less than the stored `transition`, which counts the cue's own count too.
- Equipment stays an instant swap on its count.

## Amendment 2026-11-25: the show's flags are Equipment

Owner, 2026-11-25: designers import as many flags as the show uses and hand
them out as equipment ("select those flags as equipment"), with the 2D field
showing who holds which.

- **A show's flag is an Equipment value.** Each flag is a show asset of kind
  `flag` (fork #985: a name, a built-in silk shape, its painted Artwork and a
  small picture). An Equipment cue hands it out by its asset reference,
  `library:<id>@<version hash>` (ADR 0004), and compile knows it as a value
  the show adds (`CompileInput.values`): Guard family, holding it counts as
  holding a flag. Changing silks is therefore an equipment change, as it is
  on the floor, where a performer picks up another pole.
- **The Silk type stays for colors.** D-3's Silk row (a plain silk in the
  section's color) is unchanged; a show's flag carries its own design, so it
  needs no Silk cue. Amended 2026-12-08: the plain silk's default becomes the
  uniform's color (see the next-but-one amendment).
- **Where it shows.** The field menu's Equipment › Guard equipment lists the
  show's flags after the catalog's, with their pictures; the 2D field's
  equipment icon for a show's flag is its picture in its own colors; the
  Equipment lane names it by its name; the 3D View hands its holders the
  6 ft flag in the flag's shape.

### Consequences

- An Equipment value may now be a show asset reference, so its name comes
  from the show's assets, not the translations. A build that doesn't know
  the asset (or a show missing it) treats the cue as an unknown value and
  ignores it (D-9).
- A flag nothing hands out is unused and may be removed (Remove unused…),
  unless an undo or redo step names it.
- Still to come: each flag's own Artwork on its silks in the 3D View (today
  they show the guard's one Artwork, or a plain silk), and editing a flag
  after it's added.

## Amendment 2026-12-05: props get cues, and a prop's turn is its Facing

Owner, 2026-12-05, after in-app report 14 (0.2.0-beta.7): a prop turned between
two pages slid to its new spot at its old angle, then snapped to the new angle
on the page's count. Its turn was an `item_geometry` row with a 1-count
transition, apart from the move. Fork #1094 had planned a prop-only Turn cue
type; the owner chose to reuse Facing instead.

### Decision

- **Props are cue entities** for the types that fit them. A cue may name a
  prop (a `marchers` row of type `item` whose item is a prop) in
  `cue_marchers` exactly as it names a performer. Equipment items still get
  no cues.
- **A prop's turn is its Facing.** It is the same parameter (where its front
  points) with the same values, speed and rules as a performer's (the
  2026-11-25 amendment): Front, Back and the sides turn the nearest way,
  Angle goes to exactly its degrees, and angles aren't wrapped. Compile
  resolves Facing for props; every other type still skips them.
- **A prop's default Facing** is front (0°). A prop placed at another angle
  gets a lasting Facing Angle cue on the count it appears on.
- **Where it shows.** On the 2D field a prop's Facing turns its whole outline,
  and no facing caret is drawn for it. In the 3D View it turns the model or
  block, as `item_geometry.rotation` did.
- **Turning a prop on the field** (its turn handle, or the Props panel's
  Rotation) writes a Facing Angle cue at the playhead, with its transition
  taken from the start flag → playhead window, so the prop turns while it
  moves.
- **Storage.** `item_geometry.rotation` is no longer read. A data migration
  turns each prop's rotations into Facing cues: its first row's angle becomes
  a lasting Angle cue on that row's count (none when it is 0°), and each later
  row whose angle changed becomes an Angle cue on its count with that row's
  transition length (none when it is 1).

Props are in the Facing lane, and the field menu's Facing submenu turns a
selected prop: the editor's compile counts props (marchers rows of items whose
kind is `prop`) as `CueMarcherType` `"prop"`, and the Facing commands reach
selected props while the Equipment commands still reach performers alone.

### Visible (fork #1245, owner 2026-12-06)

**Visible** is a lasting cue type for performers and props: `builtin:visible.on`
or `builtin:visible.off` from a count, instant, with no fade or roll-out style.
Everyone is on before their first Visible cue. Items are on the field from the
start of the show (#1242), standing as their first Outline change has them, so
"on field from its creation count" is gone. Equipment takes no Visible cue.

- Off the field, a performer or prop isn't drawn in the 3D View, and the 2D
  field neither draws nor hits it. Show on field › Hidden (off by default)
  draws hidden ones faint and clickable; a selected one is drawn faint anyway.
- Visible replaces the appearance eye: section styles and tag appearances keep
  colors, shape and drill numbers only. Opening an older file turns its hidden
  appearances into Visible cues (backed up first, file version raised); a
  section style's eye becomes Visible off from the start for that section.

Built in steps: (1) the cue, field and 3D drawing, the Hidden switch and Hide /
Show from playhead; (2) a Visible lane; (3) converting and removing the
appearance eye; (4) exports.

The Visible lane is the Equipment lane's view drawn from Visible cues
(`visibleLane` in `cues/equipmentLane.ts`): a row per group with one on-and-off
history, a striped "Hidden" bar while hidden, and drags and menus as on
Equipment bars, without an end edge or momentary lengths (lasting only).

The eye is gone (step 3). Opening a file whose section style or tag appearance
hides its marchers (`visible` = 0) moves them into Visible cues
(`moveHiddenAppearancesToVisible`, planned by `planVisibleFromAppearances`):
who was hidden at each page's flag is read as the field read it, and the changes
become Visible cues on the beat at the flag (the first count for home; the last
page ends its last page counts after its start, or on the last beat). Every appearance is then shown, keeping its colors,
shape and drill-number switch. The file is written as version 24 (23 is shapes
at a count's lab number), as is a file's first Visible cue; the open backs it up
first. Props and equipment had no eye and get no cue. Per-marcher-page
appearance from page-era files is still dropped by the page conversion, as
before.

Exports follow Visible (step 4): `offFieldAt` (`cues/offField.ts`) answers who's
off at a resolver beat, for the 2D field and the exports alike. Drill charts
check each page's end beat, where their positions are sampled, and draw no dot
or drill number for who's off (an individual chart keeps all its pages and
coordinates); the video's off-screen field takes the same presence, never drawn
faint. Coordinate sheets list every page.

### Still to build (fork #1094)

- **Size**, then **Tilt** and **Lift**, as prop cue types. Tarps (props whose
  surface is `floor`) can crop or stretch on a Size change and don't tilt or
  lift. Dragging an edge writes Size and the move over the same window, so the
  opposite edge stays put. `rolls_out` and `leading_edge` go away.

### Consequences

- Shows written by a build without this step keep their turns: the migration
  moves them into cues when the file opens.
- A build from before this step ignores Facing cues on props and reads
  `item_geometry.rotation`, so it would show stale turns. The file version
  rises with this step, so those builds don't edit such a file.

## Amendment 2026-12-08: a cue can follow a tag or a section, and Dot style is a cue

Settled with the owner on 2026-12-07 and 2026-12-08, one rule at a time,
after a three-agent critique of moving tag styles into cues, and revised on
2026-12-11 (the v0.1.7 conversion method and 3D colors). It changes D-1, D-3,
D-4, D-9 and D-10, and replaces `tag_appearances`. Status: proposed in fork
PR #1573; accepted when it merges.

### Context

Tags style marchers today outside the cue model. A `tag_appearances` row sets
a tag's dot color, outline, shape and label from a page onward, with a
`priority` the designer reorders per page by drag. On each page every tag's
latest look is stacked by priority, and a field a look leaves empty falls
through to the next one, then to the section style. Its hide already became a
Visible cue in file version 24 (PR #1534, the Visible amendment above).
Section styles (`section_appearances`) set the starting look. Membership
(`marcher_tags`) is live. Designers do change dot colors partway through a
show, for readability, so a style at a count is a real need.

v0.1.7 files also have per-marcher, per-page look columns on `marcher_pages`,
but no v0.1.7 screen or import writes them; the look editor is used only by
section styles and tag looks. The owner decided on 2026-09-30 (P7.14,
`docs/timeline/phases/06-converter.md`) to drop them, and the page conversion
lists any it finds (`droppedFields.appearance` in
`timeline/convert/planPageConversion.ts`). This amendment keeps that decision.

D-4 stores a cue's performers, so a marcher who joins or leaves a tag keeps
the old cues. The owner wants tag styling to follow the tag ("if a marcher
gets taken out of a tag, that's an intentional case"), while selecting by tag
and then adding a cue stays a fixed list.

### Decision

- **A cue can follow one tag or one section.** It applies to whoever is in
  that tag or section at the moment; a marcher who leaves stops getting it,
  and one who joins gets it. A cue follows one tag, follows one section, or
  lists hand-picked performers. It is never a mix.
- **Hand-picked cues stay as D-4 says.** Selecting by tag (or section, or
  "holding a rifle") and then adding a cue stores the selected performers.
- **Where you make one.** The field menu lists "Rifles tag ▸" and "Trumpets
  section ▸" next to Equipment, Facing and the other cue items, with the same
  submenus ("Rifles tag ▸ Equipment ▸ Rifle"). It lists only tags and sections
  whose members are all selected; any tag is also reached by right-clicking it
  in the Tags list. The menu holds actions, not toggles.
- **Who wins on the same count.** Across counts the latest cue wins, as in
  D-4. When cues of one type set the same parameter for a performer on the
  same count:
  1. a hand-picked cue beats a following cue;
  2. a tag cue beats a section cue;
  3. between two tag cues, the tag higher in the Tags list wins. The Tags
     list is one drag-ordered list for the whole show; per-page priorities
     go away;
  4. otherwise the newest cue wins and the tie is flagged, as today.

  Two section cues tie only when they are for the same section on the same
  count, and rule 4 settles that.
- **Dot style is a cue type,** added under Looks in D-3. It is one type for a
  performer's dot on the 2D field and printed charts: fill color, outline
  color, shape, and whether the drill-number label shows. It is an exception
  to D-1. It is a view aid, not a show event, and it never reaches the 3D View.
  - A Dot style cue sets only the fields it names; the rest **keep** their
    earlier value. In each field's menu: Keep, a value, or Section style
    (back to the starting look).
  - Dot style cues are lasting by default.
  - The Dot style lane draws each bar in the look it results in.
- **The section style is the starting look, in 2D only.** Dot style and
  section style are 2D editing aids; the 3D View is the uniform. The 3D View's
  drum shells and flag silks no longer take the section's fill (today's
  `looksKey` in `view3d/window/performers/Performers.tsx`). Drum shells are
  OpenMarch purple (`0x6442ff`) for now, whatever the preset; custom drum
  wraps come later as their own thing. Silks already have their own path: a
  show's flag is an Equipment value carrying its own design (the 2026-11-25
  amendment). A plain silk is the Silk type's `silk.plain`, which no screen
  places yet; its default color becomes the uniform's color instead of the
  section's.
- **Hiding is a Visible cue** (fork #1245, PR #1534, merged). A new hide
  can follow a tag or a section like any other cue. Hides in older files were
  already turned into hand-picked Visible cues when the file was raised to
  version 24; this amendment leaves them as they are.
- **Deleting a tag that has cues asks first:** Cancel, "Delete tag and its
  cues" (the default button), or "Delete tag, keep cues on marchers". Keeping
  hands each cue to the tag's current members as a hand-picked cue, without
  changing how anything looks. A member or field where any other same-count
  cue (hand-picked or a higher tag's) was already winning is left out of the
  handed-off cue, so the hand-off never creates a new tie, and a
  Dot style cue is split only when it won some fields and lost others. A tag
  without cues deletes as it does today. Undo restores either choice.

### Storage

- `cues` gains a nullable `tag_id` (references `tags`, `ON DELETE CASCADE`)
  and a nullable `section` (text). At most one is set. A following cue has no
  `cue_marchers` rows; a hand-picked cue has both columns null and its
  performers in `cue_marchers`.
- `tags` gains `sort_order`, the Tags list order.
- `tag_appearances` is dropped once its rows are converted; the backup made
  at open keeps the original. Its `visible` column was already emptied by
  version 24. Its `equipment_name` and `equipment_state` columns have no
  editor in v0.1.7, so they carry no Dot style field; a non-empty one is
  listed in the conversion's loss report.
- `section_appearances` stays as the section style.
- `type` stays checked in code (D-9), so Dot style needs no CHECK change. A
  build that doesn't know it ignores its cues.

### Compile

- Following cues are expanded to their members before compile, from
  `marcher_tags` and `marchers.section`, so core still takes a fixed list of
  performers (D-10).
- Each cue gets a rank for same-count ties (the rule above). Core's tie-break
  reads that rank before the newest id. This is a public API change in
  `@openmarch/core`'s cue module.
- Core's Silk default changes source from the section's color
  (`source: "section_color"` in `cues/compile.ts`) to the uniform's color,
  a second change to that module.
- The 2D field (`field/three/marcherLooks.ts`) and printed charts resolve a
  marcher's dot from section style plus Dot style cues and Visible cues at the
  beat shown, replacing `resolveMarcherLook`'s per-page tag layers.
- Everything else that reads tag looks moves to the same resolution: the
  performer `.om` export (`mobile/utilities/performer-appearance-export.ts`,
  `dots-to-om.ts`), coordinate export (`exporting/utils/exportAppearances.ts`,
  `ExportCoordinatesModal.tsx`), video export
  (`services/appearance/appearanceSteps.ts`), the SVG preview
  (`utilities/SvgPreviewHandler.tsx`), and page delete, which today moves tag
  looks off the deleted page (`db-functions/tagAppearancePageDelete.ts`) and
  is no longer needed once looks sit on counts.

### Opening v0.1.7 files

Every page must look exactly as it did. Hides were already converted (version
24, above) and per-marcher, per-page looks stay dropped (P7.14), so this step
converts tag looks only. It works like the Visible conversion
(`planVisibleFromAppearances`): it reads what the field drew and writes cues
to match.

1. Each tag look from page N becomes a tag Dot style cue on page N's first
   count. A field the look left empty becomes Keep.
2. The per-page priorities become one Tags list order, by each tag's priority
   on its latest look. Any order stays exact, because step 3 catches the
   rest; a closer order only means fewer fix-ups.
3. Page by page, in order, the converter compiles the new cues and compares
   each marcher's dot (fill, outline, shape, label) with what v0.1.7 drew on
   that page. Wherever they differ, it adds a hand-picked Dot style fix-up cue
   on that page's first count, for the marchers that differ, setting only the
   fields that differ. A fix-up lasts until the next cue, so one covers the
   pages after it until the look changes again.

Looks differ without a fix-up in three cases: a higher tag's look that
started on an earlier page (here the latest cue wins; v0.1.7 stacks by
priority), an empty field that fell through in v0.1.7 but keeps its earlier
value here, and per-page orders that disagree. Shows that layer tag looks get
more fix-ups; how many depends on the show.

The conversion runs in one transaction with the history triggers dropped, so
it is no undo step, and it empties the undo and redo stacks, as the Visible
conversion does (`hiddenAppearancesToVisible.ts`): a step there could write a
tag look back. `tag_appearances` leaves the history tables
(`db-functions/historyTriggers.ts`), and page and page-flag delete
(`db-functions/page.ts`, `pageFlags.ts`) stop calling
`moveTagAppearancesOffPagesInTransaction`.

The open backs the file up first, as every version raise does, and the file
version rises, taking the next free number when it merges. An older build
refuses the raised file, so the backup is the way back.

### Decisions with the owner

1. **Follow the tag:** a cue made for a tag follows its membership; a cue
   made from a selection stays fixed. Owner: leaving a tag is intentional.
2. **One tag or hand-picked, never both:** the owner rejected toggles and
   chips in the menu ("treats the context menu as a state controller rather
   than an action") and tag rows in the lane, which looked like editing
   individuals.
3. **Menu path:** "Rifles tag ▸ …", only for tags whose members are all
   selected.
4. **Dot style:** one type covering color, shape and label, not a cue type
   per field.
5. **Keep:** fields a Dot style cue leaves unset keep their earlier value.
6. **Ties:** the Tags list order decides, one global list.
7. **Tag delete:** a choice, defaulting to deleting the cues. The owner
   chose that default over keeping them.
8. **Sections:** same menu path as tags, ranked below every tag.
9. **3D:** Dot style and section style are 2D only. Owner: "it's more like
   an editing tool in 2D mode". Drums and flags don't take the dot color
   either (owner 2026-12-11): "the dot color is mostly an editing tool so the
   drums and flags shouldn't have the color … those are different things."
   Drum shells are OpenMarch purple for now, with custom wraps later; silks
   "kind of have their own thing" (flags as Equipment, and the Silk type).
10. **v0.1.7:** every page looks the same: tag cues, plus a hand-picked fix-up
    wherever the field would otherwise differ (owner 2026-12-11, after seeing
    that layered tag looks change without them). Restating every tag's look
    on each page where any look changes was set aside: it keeps cues
    following tags but fills the lanes with copies.
11. **Per-marcher, per-page looks** stay dropped, as P7.14 decided. An
    earlier draft of this amendment converted them, calling the drop a bug.

Not asked one by one; proposed in this record for review: the storage
columns, the rank in core's tie-break, Dot style cues lasting by default,
printed charts drawing Dot style, a plain silk defaulting to the uniform's
color, and non-empty tag-look equipment columns going to the loss report.

### Consequences

- A marcher added to a tag or section later picks up its following cues;
  D-4's accepted cost no longer applies to them.
- Per-page tag priority lists and their reorder UI
  (`tagAppearanceOrder.ts`) go away.
- Changing a section's color no longer recolors its drums and silks in 3D.
  Drums turn OpenMarch purple; silks follow their flag or Silk value, else
  the uniform's color.
- Taking a marcher out of a tag changes their look for the whole show,
  earlier pages included, not only from that count. Owner: leaving a tag is
  intentional; a change partway through the show is a hand-picked cue.
- Fix-up cues from a converted file are fixed copies. Recoloring Soloists
  later leaves a fix-up's old color in place for the marchers it covers.
- The 3D View's look stops depending on any appearance table.

### Verification

- Compile: a tag cue reaches members added after it and drops members who
  left; same-count ranking (hand-picked, tag order, section, newest); Dot
  style Keep fields fall through.
- Tag delete: for each choice, the show compiled before and after matches
  except for the deleted cues. "Keep" must match exactly, including clashes
  with a higher tag and with a same-count hand-picked cue.
- v0.1.7 conversion: for fixture files, each marcher's resolved dot (fill,
  outline, shape, label) on every page matches v0.1.7's resolution before and
  after conversion. Fixtures include a higher tag's look from an earlier page
  under a lower tag's later look, an empty field that falls through, and
  disagreeing per-page priorities. The reference is v0.1.7's own stacking
  (`db-functions/tag.ts`), kept frozen for the test, not the new resolution.
  Undo right after the conversion can't bring a tag look back.
- The 3D View's drum and silk colors don't change when a section's fill
  changes.

## Amendment 2026-12-20 — Swing flags and Position

A 6 ft flag uses two hands on one pole. Applying its moves to double swing
flags can carry the second pole through the performer. Both swing items now
share a separate `swing` member of the public `PerformerCarry` union in
`@openmarch/core`. A carry without an explicit item defaults to a single
swing flag. Either item takes `swing.*` positions, starting at down 45.
Silk still applies to both kinds of flag.

Consumers with exhaustive carry lists must handle `swing`. To count all flags
with `whoHolds`, include both `flag` and `swing`. The equipment IDs and
stored cues stay intact. A pole flag position skips a swing performer with
`equipment_mismatch` and also raises `fits_nobody` if no target can play it.
The drill interchange format still groups both under `flag`.

The core cue tests cover defaults, mixed sections and equipment changes.
Desktop tests cover the Equipment lane and each model's playback.

## Amendment 2026-12-22: a spin can last

The owner, 2026-12-22: some moves should keep going until they are changed.
D-2 locked every spin to momentary with the tosses. Now a spin that repeats
(drop spins, left spins, double times, cone, carve, flutter, and the swing
flags' circles, low sweep and over the top) can also be a lasting cue: it
spins until the performer's next lasting Position cue. It still starts
momentary, with its default length. Tosses, pops and flourishes stay locked.

Nothing new is stored: a lasting spin is a cue with no length, as any lasting
cue is. A build from before this keeps such a cue, flags it
`kind_not_allowed` and shows the position underneath. A momentary cue over a
lasting spin plays, and then the spin goes on.

## Amendment 2026-12-31 — Lower body

The Posture type is shown as **Lower body**. The stored type and the ids it
already had (`posture.neutral`, `posture.kneel`) stay. The library adds
`posture.position`, `posture.plie`, `posture.lunge`, `posture.barLunge` and
`posture.rondDeJambe`, and the kneel gets settings.

A lunge, a bar lunge and a kneel store a `direction` in degrees from the way
the performer faces, 0 ahead and 90 to their left. It is not a field
direction: a cue on a block whose performers face different ways sends each
their own way, and a later Facing cue turns the shape with the performer.

`posture.neutral` changes over 2 counts by default instead of 1, so a stored
Standing cue with no transition of its own now starts a count sooner and is
no longer a snap.

No schema or file format changes. An older app keeps these cues and draws the
performer standing, as with any built-in value it doesn't know. A kneel cue
stored without settings kneels as before.
