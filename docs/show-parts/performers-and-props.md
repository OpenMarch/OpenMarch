# Performers, props and tarps in a part

Part of [Show parts](README.md).

The app can already take marchers and props off the field from any count and bring them back
([Visible cues](../adr/0015-cue-model.md), "Hide from playhead"). Hidden ones aren't drawn, aren't in
the 3D View, and are left out of drill charts and video. So parts need no cast lists and no new
storage. What is missing is making the common cases one step.

## New performers in a later part

**Add marchers** gets **On the field from**: the start of the show (as now), or the start of any
part. It appears once a show has two parts, and starts on the part being worked in.

Choosing a later part adds the marchers and hides them from the start of the show until that part,
in one undo step. Their first spots are where they enter.

The same choice is offered when a drill is added as a new part and brings performers the show
doesn't have. Today they stand on their first spot from the start of the show.

## Performers who sit a part out

They wait off the field or behind a prop, so they still have a real spot. Nothing new is needed:

- **Behind a prop:** move them there. They stay in the show, on charts and in the 3D View.
- **Off the field:** move them off, or hide them.

A "waiting" look that dims people who are parked was considered and left out. Hiding covers it, and
**Show on field › Hidden** already draws hidden ones faint.

## Tarps and other props

A tarp is a floor prop. To change tarps between parts, hide the old one and show the new one at the
join, or a few counts either side while one is pulled away. A prop's inspector gets the same **On
the field from** choice, plus **until the end of** a part.

There is still one field per show.

## Coordinate sheets

Today a coordinate sheet lists every page whether the marcher is hidden or not. Someone who enters
in Part 3 would get two parts of meaningless coordinates.

_Open._ The proposal: **leave out the pages before a marcher first comes onto the field and after
they last leave it.** Keep pages where they are hidden in between, since they are usually waiting
somewhere on purpose and still need a spot. If a marcher is never on the field in an export, they
get no sheet, and the export says who was left out.

This changes sheets for shows that already hide people, so it needs an owner's yes.
