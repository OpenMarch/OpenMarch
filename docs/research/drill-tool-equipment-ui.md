# How drill tools time and show equipment and prop changes

Research for wayfinder ticket `19-drill-tool-equipment-ui` (3D customization
map). Question: how do comparable drill and show-design tools let designers
(a) set exactly when within a page an equipment swap, pick-up, set-down, prop
entrance or floor roll-out happens, and (b) see and edit **Equipment**,
**Silk** choices and **Props** on the 2D chart? This feeds the map's "Not yet
specified" items on in-page timing and 2D editing, building on ticket 07
(**Placement** is sparse and page-onward, and a change takes effect at the
start of its page for now).

Date: 2026-10-11. Sources are vendor help pages, release notes and App Store
listings unless marked **anecdotal** (forum posts). Vocabulary note: a drill
tool's "set" or "sheet" is an OpenMarch page; "fabric" in Pyware is a
**Silk** or uniform **Artwork**.

## TL;DR

- **The two leading tools key every change to a count, not a page, and the
  change lasts until the next one.** Pyware 3D: "All changes in the Visuals
  Editor are based on the location of the Yellow and Red Anchors on the Count
  Track", and they apply "for the entirety of the drill, or until another
  change occurs." Transitions "can begin and end on ANY count." EnVision:
  "Events are something that happen once at any count but their effects carry
  on until another event of the same type" changes them. That is OpenMarch's
  sparse page-onward Placement, with a count where we have a page.
- **Drill Studio keys by page (sheet).** Its 6.3.02 notes say textures for
  costumes, flags and hats, and attached objects, "can now be set per sheet."
  I found nothing in it for a change partway through a sheet.
- **No tool documents prop entrances or floor roll-outs as a timed event.**
  Pyware enters props and movable floor covers "at count 0 of the drill" and
  moves them by giving them a carrier performer or by treating them as
  performers. EnVision: "Props are treated as Performers." Coming and going
  is done with motion, not with an appear-at-count setting. Pyware's notes
  mention "Fabric Change cinematics" (11.1.0), but no help page says what
  that animation looks like.
- **Editing is selection-first everywhere.** You select performers on the
  field, open a side panel (Pyware's Visuals Editor, EnVision's Performance
  Detail Tool) and apply the change at the current count. Section-wide versus
  per-performer is just a matter of what you selected. EnVision events "are
  applied to all selected Performers on the current Count", filtered to
  performers of the same type (guard versus musicians).
- **The 2D chart shows identity, not the equipment change.** Pyware's 2D
  symbol (a letter, such as F) stands for the instrument. A Symbol Map turns
  symbols into uniform and equipment "at Count 0", and symbol and color can
  change "at a count". Props show as outlines with size and bounding area.
  I found **no documented 2D marker, icon or per-page legend for an
  equipment or silk change** in any tool. Those changes are seen in the 3D
  view or the side panel.
- **Lighting consoles give the vocabulary for a later in-page offset.**
  ETC Eos separates a _follow_ (counted from when the cue starts) from a
  _hang_ (counted "from the completion of the cue"). The same choice will
  come up for OpenMarch: is a mid-page change at "count N after the page
  starts" or "N counts after the dots arrive"?

## 1. Pyware 3D (v11 help, 3DX)

Primary source: the Pyware 3D 11.0 User Guide and the 3D update notes.

**Timing (a)**

- Count Track: a ruler "with a tick for each count". The Yellow Anchor "is the
  beginning count of a transition"; the Red Anchor "is the ending count of a
  transition. It is the count where a shape can be edited." Transitions "can
  begin and end on ANY count." ALT-click puts both anchors on one count.
  ([Count Track](https://www.pyware.com/guide/3d/11.0/en/topic/count-track))
- Uniform & Equipment: "All changes in the Visuals Editor are based on the
  location of the Yellow and Red Anchors on the Count Track." Once made, "they
  will apply for the entirety of the drill, or until another change occurs."
  Uniform and equipment fabrics can be set "on a per count basis."
  ([Uniform & Equipment](https://www.pyware.com/guide/3d/11.0/en/topic/uniform-equipment))
- Visuals (poses and moves): "You can enter a count value to have the
  performer take X amount of counts to hit the Pose or do the Move."
  The options available depend on equipment: "Upper Body visuals are dependent
  on the selected performer's assigned equipment (if any)."
  ([Visuals](https://www.pyware.com/guide/3d/11.0/en/topic/visuals))
- Props (Prop Tool): "All props are entered at count 0 of the drill." A prop
  can be given a performer to carry it, which makes "the prop to move with the
  movement of a selected performer."
  ([Prop Tool](https://www.pyware.com/guide/3d/11.0/en/topic/prop-tool))
- Performer Props (v9.1+): props entered and edited as performers. Once
  assigned, a prop "can be selected and edited, just like you would a standard
  performer", with collision options (walk on, pass through).
  ([Performer Prop](https://www.pyware.com/guide/3d/11.0/en/topic/performer-prop))
  9.1.2 added the march style "Move with Prop", which shows a pose
  "instead of marching when the performer is being moved with the prop".
  That is Pyware's version of a **Crew**.
  ([3D updates](https://www.pyware.com/?p=9614))
- Floor covers: "All Moveable Floor Covers are entered at count 0 of the
  drill." They move with an assigned carrier. Nothing is documented for one
  rolling out or appearing partway through.
  ([Floor Covers](https://www.pyware.com/guide/3d/11.0/en/topic/floor-covers))
- Release notes on the same topic
  ([3D updates](https://www.pyware.com/?p=9614)): 11.2.0 "Changes to help
  with changing fabrics and equipment at the same time"; 11.1.0 "Adjusted
  Fabric Change cinematics when changes are made between sets"; 11.0.2 "Fixed
  issue where fabrics were not changing when animating". So silk changes
  happen in time and can fall between pages, but **what the cinematic looks
  like couldn't be confirmed.**
- Count Editor: you can insert or remove counts, and "3D will automatically
  recalculate the transition and steps needed". The help doesn't say whether
  visual or equipment changes shift with them.
  ([Count Editor](https://www.pyware.com/guide/3d/11.0/en/topic/count-editor))

**2D display and editing (b)**

- Every change starts from a selection: "you must first select the
  performers on the field with a Selection tool", then pick an equipment
  family and item. There is no separate "section" target; you select the
  section.
  ([Uniform & Equipment](https://www.pyware.com/guide/3d/11.0/en/topic/uniform-equipment))
- Symbol to equipment: the Symbol Map Editor sets "uniform and equipment
  values to be saved, depending on which symbol is used on the design grid".
  "By default, the F symbol carries a flute." "Apply Map to Count 0 (zero)
  will assign equipment and uniforms from the Symbol Map to the performers."
  11.0.2 can apply the map to new performers in the new-drill wizard.
  ([Symbol Map Editor](https://www.pyware.com/guide/3d/10.0/en/topic/symbol-map-editor),
  [Utilities](https://www.pyware.com/guide/3d/11.0/en/topic/utilities-visuals-editor))
  This is the same idea as OpenMarch's section's usual equipment: the 2D
  identity supplies the default.
- Performer Labeling changes "the performer label (usually a number), label
  placement at a count, symbol and color used at a count", so the 2D symbol
  itself is count-keyed. Whether changing a symbol mid-drill also changes
  equipment **couldn't be confirmed**: the Symbol Map is only described at
  count 0.
  ([Performer Labeling, search excerpt](https://www.pyware.com/guide/3d/11.0/en/topic/performer-labeling))
- Props on the chart (release notes): "Performer Pit Props show boundary in
  the design view" (9.1.2); "display size and bounding area on the drill
  chart" (9.1.3); thicker prop outlines (9.2.0); "order of prop outlines to
  show below performer symbols" (9.2.2); "Option to not Print Floor Cover"
  (9.1.0).
- Cleanup: "Delete Selected Performers Visuals" clears visual data "for the
  selected performers over the selected range".
  ([Utilities](https://www.pyware.com/guide/3d/11.0/en/topic/utilities-visuals-editor))
- Count-track decoration: page tabs and ranges can be colored (9.1.0,
  [Colored Page Tabs](https://www.pyware.com/guide/3d/11.0/en/topic/colored-page-tabs)),
  and 11.3.0 added "Visual Representation where camera moves are on the count
  track". I found **no documented count-track marker for equipment or
  fabric changes.**
- 3DX ([page](https://www.pyware.com/3dx/)) only promises a visual "3D Prop &
  Uniform Catalogue". Its timing and 2D behavior aren't documented publicly.

## 2. EnVision (Box5 Software)

Primary source: the [EnVision Help Center](https://box5software.com/envision-help-center)
and [features page](https://box5software.com/features).

**Timing (a)**

- "Events are something that happen once at any count but their effects carry
  on until another event of the same type change it's status again." Example
  from the help: a group faces backfield "on count 4 of set 2".
- "Currently there are 5 types of events": Upper body facing, Equipment
  Change, Instrument Events, Marching Technique, Uniform Change. Each type is
  its own stream, the same shape as OpenMarch's one sparse table per kind.
- Equipment Change / Uniform Change "Edit the current Equipment or Uniform of
  the selected Performers. This does not affect their Primary Equipment or
  Base Uniform." Primary Equipment "is the equipment used to group
  performers" and is "the first piece of equipment they hold in the
  production, unless an Event changes it." Base Uniform "is the first uniform
  used in the show." That is a default plus overrides, close to ticket 07's
  implicit equipment.
- Ripples: an event can travel "evenly from the beginning of your selection to
  the end of your selection" over a set time, so each performer gets the change
  at a staggered count. The features page: "Add ripples to any of the
  performance detailing events, including equipment movements."
- Toss is the one exception that doesn't persist: it "will only occur once
  and then return to the previously set action."
- Props: "Props are treated as Performers: they can move around the canvas and
  they can be turned to face any angle." The help doesn't say whether props
  take events or can appear partway through.
- Flags: the Flag Editor sets shape, texture, color overlay, opacity and pole
  color. **Whether a flag's silk can change by event couldn't be confirmed.**
  Flags aren't one of the five event types, but Equipment Change might cover a
  swap to a different flag. A "Drum and Flag Events" tutorial video exists
  ([YouTube](http://www.youtube.com/watch?v=F9BVXaDRMak)), but its
  description couldn't be retrieved.

**2D display and editing (b)**

- "Events are applied to all selected Performers on the current Count."
  When guard and musicians are selected together, EnVision makes events "for
  all selected performers of the same type as the Performer at the front of
  the selection." While the tool is open, "a Blue-Green Marble pair appears
  around the first Performer in the selection."
- "Events can be selected, grouped, and moved by all the same mechanisms as
  performers", in an Event Editor that opens "below the normally visible
  timeline". So events are objects on a timeline that you can drag.
- How events look on the 2D field or as timeline markers **is not described**
  in the help. The Timeline and Equipment Events tutorial videos may show it;
  only their titles could be retrieved.

## 3. Drill Studio (iPad/Mac)

Primary source: the [App Store listing](https://apps.apple.com/app/id1485526505)
and its version notes. Version numbers and dates on the listing are
inconsistent, so treat the order as approximate.

- 6.3.02 (about Sep 2024): "Textures for costumes, flags, and hats can now be
  set per sheet. Attached objects can also be changed sheet by sheet." Also
  "Added an instrument change list". This is page-keyed, like OpenMarch today.
- 6.5.11: "If no texture is specified when changing instruments, the default
  texture will now be applied"; "Adjusted the physical behavior of flags."
- Description: "Place props and 3D objects, and recreate three-dimensional
  movements." **Mid-sheet timing and how changes show in 2D couldn't be
  confirmed.**

## 4. Tools that couldn't be confirmed

- **Ultimate Drill Book (UDBapp):** every primary source describes a
  viewing and rehearsal app (animated drill, coordinates, attendance). It
  reads Pyware files through a Pyware partnership
  ([Pyware/UDB](https://dev.pyware.com/?p=45522)). I found no design-side
  equipment or prop editing, and nothing about how it displays equipment.
- **FieldArtist:** I found no product page or manual. "Field Artist 3"
  shows up only as a coordinate-sheet format that Drillbook Next can import
  ([App Store](https://apps.apple.com/us/app/drillbook-next-director-version/id547116306)).
- **Virtual Drill:** I found no product by this name.
- **Fieldware, DrillFlo, Drill Pirate:** their public pages don't mention
  equipment or props.
- **Color-guard choreography tools:** I found no dedicated tool with
  primary documentation. Searches turned up only SEO filler. In the drill
  tools above, guard equipment is handled as performer equipment.

## 5. Stage and lighting cue tools (vocabulary only)

- ETC Eos: "A follow automatically activates the next cue in the sequence when
  the follow time of the associated cue has elapsed", counted from when the
  cue starts. "The hang time is also an auto-follow", but it is "calculated
  from the completion of the cue."
  ([Eos help, Follow/Hang](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/12_Cues_and_Cue_Lists/04_Cue_Attributes/Follow_Hang.htm))
  A negative hang lets the next cue overlap
  ([ETC support](https://support.etcconnect.com/ETC/Consoles/Eos_Family/Software_and_Programming/Follow_and_Hang_on_Eos)).
  Discrete (per-parameter) timing overrides a cue's own time (anecdotal, ETC
  community forum).
- QLab pre-wait, post-wait, auto-continue and auto-follow: the official
  manual pages couldn't be retrieved, so I've left them out except as
  **anecdotal** (QLab Google Group: auto-continue fires when the current cue
  _starts_, auto-follow when it _ends_). That is the same start-versus-end
  distinction as Eos.

## 6. What this means for OpenMarch

- **Timing.** Pyware and EnVision both store "change at a count, lasting until
  the next change of the same type." Ticket 07's sparse `start_page_id` rows
  are the same structure at coarser keys. So "room for a later at count N" is
  the industry shape: add a count offset within the page, or move to a beat
  key, and nothing else changes. Lighting tools show there is a choice to make
  then: count from the page start (follow) or from when the dots arrive
  (hang). Pyware and EnVision both count from absolute show counts, which is
  the follow side.
- **Staggered changes** (EnVision ripples) are a real designer need: a
  section picking up flags one after another. With page keys they can't be
  expressed. With counts they are per-performer offsets.
- **Entrances and roll-outs** aren't a timed visual in any tool found. Props
  and covers sit in the show from count 0 and arrive by moving, or with a
  carrier. That matches OpenMarch modeling entrances as **Placement**
  (off field, then placed or moved by a **Crew**). An animated "fade in" or
  "unroll" would be new to the category, not table stakes.
- **2D editing.** The category's pattern is to select dots (a section is a
  selection), use a side panel, and apply at the current time, with a 2D
  symbol that gives the default equipment. No tool documents a 2D icon or
  per-page legend for equipment or silk changes. OpenMarch's planned mark on
  the holder's dot (ticket 07) would go further than competitors do, so it's
  our own design call. The nearest precedents for showing changes over time
  are Pyware's count-track decorations (colored ranges, camera moves on the
  track) and EnVision's draggable events under the timeline. That suggests
  change markers on the timeline as a cheap first step.

## Sources

- Pyware 3D 11.0 User Guide: [Count Track](https://www.pyware.com/guide/3d/11.0/en/topic/count-track),
  [Uniform & Equipment](https://www.pyware.com/guide/3d/11.0/en/topic/uniform-equipment),
  [Visuals](https://www.pyware.com/guide/3d/11.0/en/topic/visuals),
  [Performer Prop](https://www.pyware.com/guide/3d/11.0/en/topic/performer-prop),
  [Prop Tool](https://www.pyware.com/guide/3d/11.0/en/topic/prop-tool),
  [Floor Covers](https://www.pyware.com/guide/3d/11.0/en/topic/floor-covers),
  [Utilities (Visuals Editor)](https://www.pyware.com/guide/3d/11.0/en/topic/utilities-visuals-editor),
  [Count Editor](https://www.pyware.com/guide/3d/11.0/en/topic/count-editor),
  [Colored Page Tabs](https://www.pyware.com/guide/3d/11.0/en/topic/colored-page-tabs),
  [Performer Labeling](https://www.pyware.com/guide/3d/11.0/en/topic/performer-labeling);
  10.0 [Symbol Map Editor](https://www.pyware.com/guide/3d/10.0/en/topic/symbol-map-editor)
- [Pyware 3D update notes](https://www.pyware.com/?p=9614); [Pyware 3DX](https://www.pyware.com/3dx/)
- [EnVision Help Center](https://box5software.com/envision-help-center); [EnVision features](https://box5software.com/features)
- [Drill Studio, App Store](https://apps.apple.com/app/id1485526505)
- [Drillbook Next, App Store](https://apps.apple.com/us/app/drillbook-next-director-version/id547116306); [Pyware/UDB](https://dev.pyware.com/?p=45522)
- [ETC Eos Follow/Hang](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/12_Cues_and_Cue_Lists/04_Cue_Attributes/Follow_Hang.htm); [ETC support: Follow and Hang](https://support.etcconnect.com/ETC/Consoles/Eos_Family/Software_and_Programming/Follow_and_Hang_on_Eos)
