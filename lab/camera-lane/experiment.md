---
# The lab reads this file when this branch's test build is published.
# Keep `id` stable: feedback is filed under it.
id: camera-lane
title: A camera lane that cuts between 3D View cameras
summary: Director Mode in Preview puts camera work behind one switch, with a camera list, cameras on the field and the Director cameras lane, and the 3D View follows the cuts as the show plays.
status: open
questions:
  - Was it clear how to add a cut, move it and change its camera?
  - When you played the show in Director Mode, did the 3D View switch cameras on the counts you expected?
  - After you changed a tempo or deleted counts, were the cuts still where you wanted them?
  - Was it clear what happened when you removed a camera a cut uses?
  - Did you know what a click on a camera would do, paused and playing?
  - Starting from the 3D View's clapperboard, was it clear where to make the cuts?
  - After dragging the 3D View, was it clear how to get back to the cameras?
---

Open a show with a few pages, then open the **3D View**. Keep the editor and
the 3D View side by side.

**What to try**

- Switch the editor to **Preview** (the Editor / Preview switch, or Alt+P), then
  turn on **Director Mode** at the top right. Or click the clapperboard beside
  the 3D View's camera picker: it turns Director Mode on in the editor, and
  turning it off again takes the editor back to where it was. Preview now shows a **Cameras**
  list at the top left, every camera as a small icon on the field, and the
  **Director cameras** lane under the pages. Point at a camera, in the list or on the
  field, to see on the field what it sees. The 3D View follows the
  lane's cuts, and a banner at its top says which camera it is showing.
- While paused, click a camera in the list or on the field: the 3D View looks
  through it, and nothing is added yet. Click it again, or move the playhead, to
  go back. **Cut to [camera] here**, under the list, or **Cut here** on the 3D
  View's banner, adds the cut at the playhead. With no cuts yet, the 3D View's
  banner offers a cut to the camera it shows.
- Press Play and click cameras on the field or in the list as the show runs:
  each click cuts to that camera on the count playing, like a live TV switcher.
  The camera on air is lit red. Play it again to watch your cuts.
- Drag the 3D View: its banner says **Free view**. **Back to cameras** (or D)
  follows the cuts again; **Update [camera]** saves the view as the camera on
  air, so its cuts show it.
- The eyes in the Cameras list hide or show the cameras on the field and the
  Director cameras lane. Turning Director Mode off hides all of it and gives the 3D View
  back to you.
- Drag a cut sideways to another count. It snaps to page lines and measures.
  Hold Alt to drag it freely.
- Right-click a cut (or press and hold it on a tablet). Try **Change camera**
  and **Delete cut**. Undo (Ctrl+Z, ⌘Z on a Mac) takes back each change. In
  Preview, Undo only takes back camera cuts: once they're all undone it greys
  out and says why, and your drill edits stay.
- Change a tempo, or delete a few counts before a cut. Check the cuts stay on
  their counts.
- In the 3D View, choose **Edit cameras…**. Cameras the lane uses have a small
  badge with how many cuts. Remove one: it asks first. The cut then reads
  **Missing camera** on the lane, and the 3D View shows a wide shot there.

Fades between cameras come in a later step. Each cut is instant for now.
