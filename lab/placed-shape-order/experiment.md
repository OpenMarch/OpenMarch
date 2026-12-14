---
# The lab reads this file when this branch's test build is published.
# Keep `id` stable: feedback is filed under it.
id: placed-shape-order
title: Change who goes where on a placed line, and see its pathways
summary: A placed line's Who goes where menu now offers the same options as while drawing (Inside out, Zipper, Within sections too), and a placed shape's editor has the pathways button.
status: open
questions:
  - After placing a line, did changing Who goes where do what you expected? Did any option move marchers somewhere surprising?
  - Did you look for the pathways button on a placed shape? Was it where you expected, and did it show what you wanted?
---

Open a demo show and go to a page where marchers move into a line.

**What to try**

- Draw a line on marchers that come from another line, and place it.
  With the placed line selected, open **Who goes where** and try
  **Inside out**, **Zipper** (marchers from two lines) and **Within
  sections**. They used to be greyed out once the line was placed.
- Try **Keep order** and **Reverse order** on the placed line: they follow
  the line the marchers came from.
- Press the pathways button beside **Preview** on the placed shape. Each
  marcher's walk from the start flag shows. Press it again to hide them.

**Good to know**

- On a page nobody walks into, the options that need an order and the
  pathways button are greyed out, and their tips say why.
