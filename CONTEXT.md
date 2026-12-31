# OpenMarch glossary

Terms the code, docs and issues use. Add a term when a design decision settles it.

## Shapes

- **Shape**: a way to place the selected marchers at one moment. Box, Circle and Line are shapes.
  _Avoid_: form, formation tool.
- **Kind**: one type of shape (Box, Circle, Line). A kind owns its parameters and geometry; the
  **shape host** owns drawing, gestures, history, who goes where and placing.
- **Recipe**: a placed shape's stored kind and parameters, kept beside the positions it wrote
  (ADR 0006).
- **Line** (outline): the line a Line shape's marchers stand along, open or closed. Only a closed
  one can be filled. Older code and docs call this the shape's "path".
  _Avoid_: path, which now means a drawn route a move walks (see Motion).
- **Point**: a point a Line passes through. It has a **tension**: 0 is a **corner**, more makes
  the line pass smoothly through it. The two ends always hold a marcher, smooth or not; a smooth
  point between them doesn't, unless it says so. A **closed** Line joins its last point to its
  first and has no ends: only its corners hold marchers, and it has a gap for every marcher. A
  click selects a point; a selected smooth point shows its **tangent bar**, a short line through it
  along the curve whose ends set its tension. A double-click switches a point between corner and
  smooth. A right-click opens the point's menu.
- **Marcher on this point**: a point's own answer to whether it holds a marcher, from its menu:
  **As the line** (the corners switch decides), **Always a marcher**, or **Keep spacing even** (no
  marcher forced there; the intervals run straight through). Either way round the switch.
- **Stretch**: the part of a Line from an end or a point holding a marcher to the next, the points
  that hold none inside it. With corners holding marchers, each stretch holds a whole run of the
  line's gaps. A closed Line's stretches wrap round: the last runs from its last held point past
  the first point to its first held point; with none, one stretch goes all the way round.
  _Avoid_: segment (one point to the next), run (the marchers' gaps).
- **Curve**: a preset of the Line whose points start smooth. It saves a Line recipe and reads
  back as a Line.
- **Group**: a run of marchers at one interval in an interval list. `2*3` is a group of 2
  marchers at 3 steps.
- **The rest**: the one group in a list without a count. It takes every marcher the counted
  groups don't.
- **Seam**: the gap between two groups. It is the larger of their intervals.
- **Measured**: what an interval measures: the length of line between neighbors (**Along the
  path**, the default), the distance from marcher to marcher (**Straight across**, going on
  from a corner holding no marcher rather than cutting past it), side to side (↔),
  front to back (↕) or both at once (**Offset**, rise over run: `2 ↔ 1 ↕` is each marcher 2 steps
  to the right of the one before and 1 up the screen, toward the back, only on a one-segment line;
  either goes below 0 the other way. It reads from the marcher at the line's pivot end).
- **A Line's pivot**: a new Line's starts at its leftmost end or point, on an upright line the
  front end (lowest on the screen); a closed line's at its center. It's stored, so it stays where
  it was put, and only one moved by hand carries into another kind.
- **Fit / Keep interval / Interval on the path**: a path's spacing modes. Fit keeps the size
  drawn and works out the interval; Keep interval fixes the interval and the size follows; Interval
  on the path fixes both and anchors the run.
- **Interval lock**: the button beside a Line's interval. Unlocked is Fit: a typed interval only
  sizes the line, and dragging an end changes the interval, snapping to whole steps. Locked is Keep
  interval: a drag changes only what the interval doesn't pin. Interval on the path counts as
  locked.

## Cues

From ADR 0015.

- **Cue**: a value set for some performers at a moment (a count), for one cue type. Only things
  that change independently of the drill are cues. _Avoid_: event, channel.
- **Cue type**: what a cue controls, exactly one parameter of a performer: Equipment, Position,
  Silk, Look, Facing, Posture (Lights later). Each is a lane on the timeline.
- **Lasting / momentary**: a lasting cue holds until that performer's next lasting cue of the
  type; a momentary one applies for a length in counts, then the lasting value shows again.
- **Transition length**: how many counts a cue's change takes; each value has a default.

## Modifier keys

From the modifier roles design, `docs/timeline/research/shapes/modifier-roles.md` (version A).
The code is `apps/desktop/src/input/modifierRoles.ts`.

- **$mod**: Cmd on a Mac, Ctrl elsewhere, resolved like the shortcuts registry
  (`shortcuts/bindings.ts`). Mac Ctrl (a right-click) and the Windows/Linux Meta key (the OS key)
  never carry a role.
- **Held role**: what a held key means during a drag, read live for the whole gesture: `fine`
  (Shift), `constrain` ($mod) and `fromCenter` (Alt). One role per key; holding two keys gives
  both roles, and no chord means anything of its own.
- **Press choice**: what a key means at the moment the pointer goes down, read once: `add`
  (Shift), `subtract` (Alt) and `reachInside` ($mod). A press uses its key only when the choice
  applies to what's under the pointer, and a key the press used isn't read as a held role until
  it's released.
  On empty field inside a multi-selection's box a plain press moves the selection, and an add or
  subtract press starts the marquee or lasso (owner, 2026-10-30).
- **Role toggles**: the touch pill's Fine, Equal (constrain) and From center, held or latched,
  OR'd into the held roles of every drag; the press rule never blocks them. Its Add is the `add`
  press choice. Named by role, never by key (`stores/TouchModifierStore.ts`).
- **Snap toggle**: an on-screen setting, not a held key; it has a shortcut. It turns off the
  half-step ladder and the pull of guides and marchers for shape and marcher drags on the field,
  and grid snapping for arrow nudges on marchers. Its label is "Snap"; its off state, "Snap off".
  It resets on restart and when a file opens. The timeline keeps its own held Alt = no snap.

## Holds

The page-state words (Defined, Held, Not defined) are in
`docs/timeline/research/holds/README.md`.

- **Held hold**: a stretch where one marcher stands still on purpose, stored as a Held mark
  (`timeline_held_marks`, ADR 0012). A marcher with no move and no mark also stands still, but
  nothing was decided there.
- **Hold style**: what a marcher's feet do over a Held hold, in the 3D View: **Stand**, **Mark
  time** or **High mark time**. It belongs to the hold, not to a cue (ADR 0015 D-5), and is the
  whole hold's. A hold with no style of its own uses the **show setting**.
  _Avoid_: mark time cue, hold technique (the compile's name for the three values).
- **Show setting** (for holds): Show settings' "Holding while others move". Stand by default. Set
  to mark time, a holding marcher marks time on counts where anyone in the band travels and stands
  while the whole band holds. A hold's own style wins over it.

## Motion

Settled by the owner on 2026-12-06 (ADR 0012 §8).

- **Page**: a bookmark at a count. It saves no spots.
- **Move**: takes marchers to saved end spots over a range of counts. Shown as "Move N", or as a
  page's box when the page made it.
  _Avoid_: timeline, track (old names for a move; the tables keep the name).
- **Page's move**: a move a page made. It always sits underneath a move drawn by hand.
- **Row**: one marcher's part in a move. A code and docs word.
- **End spot**: where a move leaves a marcher. The only place a spot is saved.
- **Keyframe**: the diamond, where one of a marcher's own moves lands. Nothing else is a keyframe.
  _Avoid_: keyframe for the points an export writes; those are **samples**.
- **Defined**: the marcher has a keyframe on this page.
- **Moving**: the marcher is travelling through this page to a later landing. Not a keyframe, and
  nothing extra is saved.
- **Held**: the marcher stands on purpose, from where it last landed. A saved mark with no spot of
  its own, so the hold is the same spot on every page it covers.
- **Not defined**: nothing has been said for this marcher here. It shows its last spot. A page is
  finished when no marcher on it is Not defined.
- **Shape's mark**: the record that a shape was set or edited at a count, drawn as the shape's own
  diamond. Pages after it **carry** the shape until its next mark.
- **Path**: a drawn route that a move walks (ADR 0016). A group shares one path, each marcher in
  its own **lane**.
  _Avoid_: path for a Line shape's outline.
- **Trail**: the path a Follow walks.
- Internal words, never shown in the app: layer, lane, span, transition.

## Show parts

Proposed in ADR 0031 and [docs/show-parts](docs/show-parts/README.md).

- **Part**: a run of whole pages with a name and its own music. A show is one timeline divided into
  parts, and a show with none added has one.
  _Avoid_: movement in the app (a part may be half of one), section (a group of performers).
- **Join**: the count where one part ends and the next starts.
- **Recording**: an audio file kept in the show. A part plays one at most.
- **Clip**: a recording placed in show time for playback or export. A code word, never shown.
