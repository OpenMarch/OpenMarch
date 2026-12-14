---
# The lab reads this file when this branch's test build is published.
# Keep `id` stable: feedback is filed under it.
id: camera-transitions
title: Camera transitions on the Director cameras lane
summary: A cut on the Director cameras lane can now change camera with a Smooth move, a Crossfade or a Dip to black instead of switching at once, and the 3D View plays it.
status: open
questions:
  - Did each transition look the way you expected (Smooth move, Crossfade, Dip to black)?
  - Did the 3D View stay smooth during a crossfade?
  - Was it clear on the lane where each transition starts and ends?
  - Was dragging a transition's end on the lane a clear way to set its length?
  - Did pointing at a transition in the menu show you what it would look like?
---

Open a show with a few pages, then open the **3D View** beside the editor.
Switch to **Preview** (Alt+P) and turn on **Director Mode**.

**What to try**

- Add three or four cuts to different cameras: move the playhead, then use **Cut
  here** in the Cameras list.
- Right-click a cut on the Director cameras lane and open **Transition**. Pick **Smooth
  move**, **Crossfade** or **Dip to black**. The
  lane shows the transition as a hatched stretch: a crossfade or dip runs up to
  the cut's count, and a smooth move starts on it.
- Before choosing, point at each choice in **Transition**: the
  3D View plays it on a loop, on your cameras, into that cut, and its banner
  says which. For a **Smooth move**, Preview's field also draws the camera's
  path from above, with a dot moving along it in step. A checkmark shows the
  current choice.
- Drag the small handle at the far end of a transition's hatched stretch to
  change how many counts it takes: a crossfade or dip grows to the left, a
  smooth move to the right. The count shows while you drag, and the 3D View
  previews the new length.
- Press Play and watch the 3D View. A crossfade blends the two cameras, a dip
  fades through black, and a smooth move glides from one camera to the next.
- Scrub the playhead through a transition while paused: the 3D View shows it
  part way.
- Undo takes back a transition change, as any cut change.

The first cut on the lane has no camera before it, so it always plays as a cut.
Video export (a later step) will draw crossfades at full quality.
