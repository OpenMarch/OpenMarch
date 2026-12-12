---
# The lab reads this file when this branch's test build is published.
# Keep `id` stable: feedback is filed under it.
id: export-3d
title: Export the 3D View to video
summary: The Export video dialog can film the show in the 3D View, following the Director cameras cuts or one camera throughout, as the live 3D View looks (Draft) or with everything at full detail (Full).
status: open
questions:
  - Did the video follow your Director cameras cuts and transitions the way the 3D View plays them?
  - How long did the export take, for how long a show, at which size and frame rate?
  - Was anything in the video wrong or missing compared with the 3D View (performers, props, crowd, venue)?
  - Was it clear what Picture does in the Export video dialog?
  - Could you see a difference between Draft and Full? Was Full worth the extra time?
  - With an Original-detail imported model close to a camera, did Full show its textures sharp?
  - Is exporting faster than before (3D and plain 2D field videos)? Did switching to another window while it ran slow it down?
  - On Linux, did the MP4 play with its sound in time, on your phone or in other players?
---

Open a show with music and a few pages.

**What to try**

- In Preview, turn on **Director Mode** and make a few cuts between cameras. Give one a
  **Crossfade** or a **Smooth move** (right-click the cut, **Transition**).
- Open **Export** and the **Video** tab. Set **Picture** to **Director cameras**, pick a
  size and frame rate, and export. The progress line says **Loading the 3D View…** while
  the venue, crowd and performers load, then draws each frame.
- Export again with **Picture** set to one camera, such as **Front row**: the whole show from
  that camera.
- Try **Quality**: **Full** (the default) draws every model at full detail, however far away,
  more of the crowd as people and smooth edges at every size; **Draft** looks like the live 3D
  View and is faster. A detailed imported prop far from the camera, or a 4K export, shows the
  difference best.
- Watch the video next to the 3D View playing the same cuts.

- Import a 3D prop model with large textures (**Import a 3D model…**) and choose **Original**
  detail: the review says its textures are also kept full size. Place it near a camera and
  export at **Full**: up close it should be as sharp as the file; at **Draft** it looks as in the
  3D View.

- Export a long show and compare how long it takes with the last build: 3D and 2D field videos
  should both be several times faster. Switch to another app while it runs: it should keep its
  speed, and the computer shouldn't go to sleep before it's done.

On Linux the video is now an MP4 too (it used to be WebM): check it plays with sound, in time
with the picture, on a phone or in another player.
