---
# The lab reads this file when this branch's test build is published.
# Keep `id` stable: feedback is filed under it.
id: held-shapes
title: Hold a shape across pages
summary: Marchers in a shape can now be held like any others. Place a box, move it on one page, hold it through the next, and changing it on the Held page changes it where it was set. Holds are per marcher, so only the marchers you select are held. A shape shown on a later page without a hold now reads Not defined, so the bars and the field look match what an edit there does.
status: open
questions:
  - After holding the box through a later page, did changing it there change it on the earlier page, as you expected?
  - Holding one marcher of the box held only that marcher, and the rest kept their drill. Was that what you wanted?
  - Before you held it, the later page showed the box as Not defined (dashed). Did that make sense?
  - Did anything about holds or shapes surprise you, or refuse something you expected to work?
---

Open a demo show. Basic or Expert both work.

**What to try**

- Select a few marchers and place a box on Page 2 (from the Shapes tab in the
  inspector).
- Go to Page 3. In a demo show, the box's marchers already have their own
  spots there from the show's drill. (On a page with no drill of its own, the
  box shows there with dashed bars, Not defined.)
- On Page 2, click the box to select all of it. Then right-click Page 3's box
  on the timeline and choose **Hold from last keyframe**. The box's Page 3
  drill goes, and it stands as on Page 2.
- Now change the box on Page 3: drag it, resize it, turn it. Go back to Page 2:
  it changed there too. Page 3 follows Page 2, like any Held marchers.
- Undo puts both pages back in one step.

**Also try**

- Hold Page 4 as well, then change the box on Page 4: Pages 2–4 all follow.
- Undo, then hold just **one** marcher of the box on Page 3 (double-click one of
  its marchers to select only it). Only that marcher is held; the rest keep their Page 3
  drill.
- With only part of the box held on Page 3, try changing the box there: it's
  refused, with a message saying to hold all of it or none. (This goes away in
  a later build, when a shape can mix held and moving marchers.)
- With the box held through Page 4, double-click one marcher to select only it,
  then drag the end of its Held bar back to the end of Page 3: only that
  marcher's hold gets shorter.

**Good to know**

- In Expert, a window that starts inside a hold (for example Page 3's window
  when the hold covers Pages 2 and 3) adds a move on that page instead of
  moving the whole hold. That's the existing rule from 2026-11-09.
- A shape on a later page without a hold still shows its outline and can be
  selected; changing it there still gives that page its own copy.
