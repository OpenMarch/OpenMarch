# Silk cut outlines (Q28)

Research for Q28 on the 3D customization track: what the non-rectangular color
guard silk cuts actually look like, so the Artwork template's shape mask and
the 3D silk outline come from the same data. Researched 2026-10-12.

Companion files in this folder:

- `silk-cuts.json`: one canonical outline for each silk entry in
  `core/sizes/catalog.ts`, plus 22 vendor outlines I traced. It holds the
  paths, normalized paths and flattened polygons.
- `silk-cuts.svg`: a contact sheet of the canonical outlines at 1 unit = 1 in.

## Short answer

- No vendor publishes a cut template (no DXF, SVG or PDF pattern). What they
  do publish is a silhouette image of each shape, sometimes with numbers.
  Field & Floor FX gives three numbers per shape: length, sleeve and drop. I
  traced those images, scaled each one by its sleeve length, and fitted the
  outline with lines and cubic Béziers. As a check: scaled by sleeve, the
  Field & Floor FX images reproduce every published "drop" to within about
  1 in (9 of 9 shapes).
- **The silk cuts fall into six shape families.** Each has a few path
  primitives (table below). The pole edge is always a straight header with a
  sleeve along its full length, on the left.
- **"Arc", "teardrop" and "swing" each mean different shapes at different
  vendors.** The names alone can't pick an outline. The JSON keys outlines by
  catalog id and lists the vendor names as aliases.
- **The catalog's "header × fly" reading is wrong for three entries.** For
  cuts that hang below the end of the pole, vendors' second number is the
  overall _height_ (depth), not the fly. DeMoulin's "56 × 84 with 42 in
  sleeve" is a 42 in header, 56 in fly and 84 in depth. Super swing and
  regular arc work the same way. The catalog needs a third dimension.

## Conventions used in the data

- Units are inches. The origin is the top end of the pole edge, x runs along
  the fly (right, away from the pole) and y runs down the header. The pole
  edge is the closing segment `(0, H) → (0, 0)` of every path.
- Path commands are absolute: `M x y`, `L x y`, `C c1x c1y c2x c2y x y`, `Z`.
  `path_normalized` divides x by `fly_in` and y by `header_in`, so a renderer
  can stretch one outline to any header × fly.
- `fly_in` is the outline's max x. This is the vendors' "width of the flag to
  its furthest point out". Band Shoppe says that width includes the 3 in
  header (snippet, Band Shoppe catalog p. 171).
- `depth_in` is the outline's max y. It is larger than `header_in` whenever
  the silk hangs below the end of the sleeve.
- x = 0 is the pole line. The sleeve (pole pocket) is fabric folded around the
  pole along the whole header, inside the stated width. Every vendor
  silhouette shows the pole on the left with a straight header. Field & Floor
  FX artwork shows a band about 6 in wide at the pole edge, which is the
  sleeve wrap unfolded (front plus back). I did not research how the sleeve is
  closed (ties, tape, top cap).

## The six families

| Family          | Looks like                                                                                            | Catalog entries                                                 | Primitives                                             |
| --------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| curve           | rectangle whose top and bottom edges droop toward the fly; fly edge vertical                          | 5, 5.5, 6, 7 ft pole silks; standard 36 × 56; oversized 42 × 67 | 2 cubics (the same parabola, top and bottom) + 2 lines |
| swing           | rectangle with the top fly corner rounded all the way down; flat bottom                               | swing 44 × 66                                                   | 1 cubic + 2 lines                                      |
| teardrop        | top edge bulges out, then sweeps down to a point well below the pole end; bottom edge sags to meet it | teardrop 44 × 74                                                | 2 cubics + pole line                                   |
| super swing (D) | D shape: big rounded fly, a flat foot below the pole end, a concave scoop from the pole bottom        | curved / super swing 44 × 84                                    | 2 cubics + foot line + pole line                       |
| hanging swing   | narrow teardrop that hangs far below a short sleeve, S-curved inner edge                              | oversized swing 56 × 84 (42 sleeve)                             | 3 cubics + pole line                                   |
| arc             | long crescent: both edges curve down toward a narrow fly tip                                          | regular arc 45 × 96, narrow arc 44 × 94, super arc 54 × 100     | 2 or 3 cubics + pole line                              |

## Name collisions

| Name                           | Vendor                            | What it actually is                                                           |
| ------------------------------ | --------------------------------- | ----------------------------------------------------------------------------- |
| Arc                            | Band Shoppe catalog               | rectangle with "a slightly curved top outside corner"                         |
| Arc                            | Pro-Graphx                        | curve family: 36 in sleeve, 46 in H × 54 in W, so a 10 in drop                |
| Arc / Arched, Curved Rectangle | DeMoulin                          | curve family (option name only, no image checked)                             |
| Regular / Narrow / Super Arc   | Fred J. Miller                    | arc family: big crescents 94 to 100 in long                                   |
| Arc Swing                      | Drill Company, DPG                | arc family (Drill Company 46 × 90 traces the same profile as FJM Regular Arc) |
| Arch (6' Standard Arch)        | Field & Floor FX                  | curve with a rounded, deep fly: 60 L, 36 sleeve, 14 drop                      |
| Arch Swing                     | Field & Floor FX                  | super swing (D) family                                                        |
| Teardrop                       | FJM, Drill Company                | teardrop family, tip about 36 in below the pole end                           |
| Tear Drop Swing                | Field & Floor FX                  | a much milder shape: 70 L, 42 sleeve, only 16 drop                            |
| Extended Tear Drop Swing       | Field & Floor FX                  | the FJM/Drill Company teardrop (45 sleeve, 41 drop)                           |
| Swing                          | Band Shoppe                       | 44 × 66 "arc shape" (that is, rounded top outside corner)                     |
| Swing                          | DeMoulin "In-Stock Swing Flag"    | hanging swing family, 56 × 84 with 42 sleeve                                  |
| Super Swing / Curved Swing     | DeMoulin, StylePlus, FJM          | super swing (D) family                                                        |
| Swing (generic)                | Concert Attire, Color Guard Gifts | "around 28 × 38 in", a smaller practice-size swing                            |

A "double swing" is two swing flags, not a cut. That was already noted in
[size-standards.md](../size-standards.md), and nothing here contradicts it.

## How the second number is measured

Vendors write two numbers. The first is always the sleeve or header. The
second is the longest extent of the silk, which is not always the fly:

| Vendor, cut                              | Stated                   | Traced at stated sleeve       | Second number is                     |
| ---------------------------------------- | ------------------------ | ----------------------------- | ------------------------------------ |
| F&F 6' Standard Curve                    | 54 L, 36 sleeve, 6 drop  | 55.9 W, 5.7 drop              | fly (image has ~2 in of sleeve wrap) |
| F&F Standard Swing                       | 70 L, 42 sleeve          | 72.6 W                        | fly                                  |
| F&F Tear Drop Swing                      | 70 L, 42 sleeve, 16 drop | 73.2 W, 15.6 drop             | fly                                  |
| F&F Extended Tear Drop                   | 61 L, 45 sleeve, 41 drop | 63.5 W, 40.4 drop             | fly                                  |
| F&F Wedge Swing                          | 60 L, 40 sleeve, 51 drop | 58.9 W, 51.2 drop             | fly                                  |
| F&F Oversized Wing                       | 94 L, 48 sleeve, 40 drop | 94.8 W, 38.6 drop             | fly                                  |
| F&F Arch Swing                           | 78 L, 38 sleeve, 40 drop | 63.1 W, 76.9 depth, 38.9 drop | **depth**                            |
| FJM Standard                             | 36 × 56                  | 56.5 W                        | fly                                  |
| FJM Oversized                            | 42 × 67                  | 65.3 W                        | fly                                  |
| FJM Teardrop                             | 44 × 74                  | 72.9 W, 79.6 depth            | fly                                  |
| Drill Company Teardrop                   | 44 × 68                  | 68.9 W, 79.4 depth            | fly                                  |
| McCormick's swing shapes SA to SF        | 44 × 70                  | 71 to 74 W                    | fly                                  |
| DeMoulin In-Stock Swing                  | 56 × 84, 42 sleeve       | 56.3 W, 84.8 depth            | first = fly, second = **depth**      |
| DeMoulin Super Swing (sleeve 44 assumed) | (44 × 84 elsewhere)      | 67.7 W, 82.3 depth            | **depth**                            |
| Drill Company Arc Swing                  | 46 × 90                  | 76.6 W, 90.0 depth            | **depth**                            |
| FJM Regular Arc                          | 45 × 96                  | 78.7 W, 88.2 depth            | probably **depth** (image 8 % short) |
| FJM Narrow Arc                           | 44 × 94                  | 100.2 W, 56.1 depth           | fly (image 6 % long)                 |
| FJM Super Arc                            | 54 × 100                 | 97.9 W, 87.1 depth            | fly                                  |

The rule that fits all of these: the second number is the silk's longest
straight extent. For cuts that hang lower than they reach out, that extent is
the depth. Field & Floor FX's "drop" is always how far the lowest point hangs
below the bottom of the sleeve.

Method and error: the Field & Floor FX images are print artwork at about
72 to 76 px/in. The FJM, Drill Company, DeMoulin and McCormick's images are
product renders. I masked each silhouette, measured the pole edge in pixels,
scaled the whole outline by stated sleeve ÷ pole-edge pixels, and fitted
cubics to about 0.7 in. The renders agree with their stated sizes to within
about 2 to 8 %, so treat the outlines as faithful in shape and as ±5 % in
proportion. The traced outlines for every source are kept in
`silk-cuts.json` → `vendor_variants`.

## Recommended canonical outlines

All outlines are at the catalog size. `H` is the header and `W` the fly.

### Curve: pole silks, standard, oversized

- **Aliases:** Standard Curve (FJM, F&F), Arc / Arc shape (Pro-Graphx, Band
  Shoppe product pages), Arced, Curved Rectangle (DeMoulin), curved rectangle
  (Concert Attire).
- **Sizes:** 30 × 46, 33 × 50, 36 × 54, 42 × 60 (Band Shoppe pole pairings);
  36 × 56 (FJM, DeMoulin printed); 42 × 67 (FJM).
- **Pole edge:** the full header, with a sleeve along it.
- **Shape:** the top edge is the parabola y = d(x/W)². The bottom edge is the
  same curve shifted down by H. The fly edge is a vertical line from (W, d) to
  (W, H + d). The fitted Field & Floor FX curve matches this to within 0.6 in.

  ```
  M 0 0  C W/3 0, 2W/3 d/3, W d  L W H+d  C 2W/3 H+d/3, W/3 H, 0 H  Z
  ```

- **Drop d (vendors disagree):** F&F 6 in on a 36 in header (0.17 H).
  Pro-Graphx 10 in on 36 (0.28 H). FJM Oversized about 10 to 11 in on 42
  (0.25 H). FJM Standard about 17 in on 36 (0.47 H, which looks exaggerated
  next to FJM's own Oversized). **Recommended d = H/4** (9 in on a 6 ft silk).
  `d = 0` gives the true rectangle that F&F and DeMoulin also sell.
- **Example, 6 ft 36 × 54:** `M 0 0 C 18 0 36 3 54 9 L 54 45 C 36 39 18 36 0 36 Z`
- **Confidence:** medium for the family, low for the exact drop.

### Swing 44 × 66

- **Aliases:** Swing (Band Shoppe, "arc shape, 3 in header"), Standard Swing
  (F&F, 70 L, 42 sleeve).
- **Pole edge:** a 44 in sleeve on a ½ in ultralite swing pole. Band Shoppe
  says it is sized for 48 in poles.
- **Shape:** flat bottom, square pole corners, and one cubic that runs from
  the top-left corner to the bottom of the fly edge:
  `M 0 0 C 36.6 0 62.6 0 66 44 L 0 44 Z`. This is the F&F Standard Swing
  scaled from 42 × 70 to 44 × 66.
- **Why this one:** Band Shoppe defines its "arc" as a curved top outside
  corner, and calls the 44 × 66 swing "arc shape". F&F's Standard Swing is
  that shape. The alternative is McCormick's Shape SA (44 × 70), which adds a
  bottom edge sagging 13 in below the pole end. It is kept as variant `mc-SA`.
- **Confidence:** low. Band Shoppe blocks automated access, so I never saw
  its swing photo.

### Teardrop 44 × 74

- **Aliases:** Teardrop (FJM 44 × 74; Drill Company 44 × 68), Extended Tear
  Drop Swing (F&F). Not the same as F&F "Tear Drop Swing" (a milder shape)
  or the Synced Up and DPG "Teardrop Swing 42 × 66" (shape unseen).
- **Pole edge:** a 44 in sleeve.
- **Shape:**
  `M 0 0 C 52.7 0 88.8 23.4 68.1 79.6 C 58.5 51.5 29.5 43.2 0 44 Z`.
  The fly reaches 74 at about y = 40, and the tip sits at (68, 79.6), about
  36 in below the pole end.
- **Agreement:** FJM and Drill Company trace to almost the same curve (both
  tips at 79.4 to 79.6 in on a 44 in header). F&F Extended Tear Drop has a
  41 in drop. McCormick's SC has the same depth but hooks the tip back toward
  the pole.
- **Confidence:** high for the family, medium for the exact curve.

### Curved or super swing 44 × 84

- **Aliases:** Curved Swing (FJM), Super Swing (DeMoulin, StylePlus via
  Drill Company), Arch Swing (F&F, 38 sleeve), McCormick's SD and SE.
- **Dimensions:** header 44, **depth 84**, fly about 68. The catalog
  currently reads 84 as the fly.
- **Shape:** a D with a flat foot.
  `M 0 0 C 50.9 0 87.9 30.1 56.4 84 L 6.5 84 C 32 70.7 31.7 43.4 0 44 Z`.
  Traced from DeMoulin's Super Swing render (with a 44 in sleeve assumed, the
  render comes out 82.3 deep, stretched to 84). F&F Arch Swing and
  McCormick's SD have the same D form. FJM's own image is drawn rotated, so I
  did not trace it.
- **Confidence:** medium.

### Oversized swing 56 × 84, 42 sleeve

- **Aliases:** DeMoulin In-Stock Swing Flag. DeMoulin's Lava Lamé Swing is the
  same idea at 58 × 84 with a 40 in sleeve.
- **Dimensions:** header (sleeve) **42**, fly **56**, depth **84**. The
  catalog stores header 56, fly 84, sleeve 42. Recommend re-reading it as
  header = sleeve.
- **Shape:**
  `M 0 0 C 40.5 0 70.8 32.4 48.4 71.9 C 43.8 77 39.5 81 33.3 84 C 43.9 57.9 27.6 40.9 0 42 Z`.
  The tip at (33, 84) hangs 42 in below the pole end. The inner edge is an S.
- **Confidence:** medium. One vendor, one render, and the traced size matches
  the stated size to within 1 %.

### Arcs: regular 45 × 96, narrow 44 × 94, super 54 × 100

- **Source:** FJM shape images. Drill Company's Arc Swing 46 × 90 traces the
  same profile as FJM Regular Arc.
- **Regular arc:** header 45, **depth 96**, fly about 79.
  `M 0 0 C 17.5 0 33.1 5 47.8 12.3 C 77.4 27 80.9 59.3 77.5 96 C 67.5 64.2 28.4 44.5 0 45 Z`.
  Confidence: medium for the family, low for what "96" measures (could be the
  depth or the length of the outer curve).
- **Narrow arc:** header 44, fly 94, depth 56.
  `M 0 0 C 39.3 0 86 10.7 94 56 C 65.5 45 33.5 42.8 0 44 Z`. Confidence: low.
- **Super arc:** header 54, fly 100, depth 87.
  `M 0 0 C 63.5 0 101.5 23 100 87 C 72.4 51.1 42.3 49.7 0 54 Z`. In FJM's
  image the top edge rises about 2 in above the sleeve top. The canonical
  outline flattens that to a horizontal start. F&F Oversized Wing (94 L,
  48 sleeve, 40 drop) is the closest match from another vendor. Confidence:
  low.

## Recommended data-model change (for the owner)

To render these cuts, a silk Cut needs a shape and, for hanging cuts, a depth:

```
silk: { header, fly, depth?, sleeve?, outline: <family id or path> }
```

with these entries re-read:

| Catalog id                   | Now                          | Should be                    |
| ---------------------------- | ---------------------------- | ---------------------------- |
| `silk-super-swing-44x84`     | header 44, fly 84            | header 44, fly ~68, depth 84 |
| `silk-oversized-swing-56x84` | header 56, fly 84, sleeve 42 | header 42, fly 56, depth 84  |
| `silk-arc-45x96`             | header 45, fly 96            | header 45, fly ~79, depth 96 |

The other ten entries keep header × fly. Their depth comes from the outline.

## Open questions for the owner

1. Do we add a `depth` field and re-read the three entries above? This is a
   change to `core/sizes/catalog.ts`, which this research does not touch.
2. Should the default pole-silk shape be the curve (recommended, d = H/4), a
   true rectangle, or Band Shoppe's "arc" (rectangle with a slightly rounded
   top outside corner)? Should d be a per-silk setting?
3. Should the swing 44 × 66 have a flat bottom (F&F Standard Swing, picked
   here) or a sagging bottom (McCormick's SA)? A Band Shoppe product photo
   would settle it, and someone with a browser can check in a minute.
4. Does FJM's Regular Arc "96" mean the depth (assumed here) or the length of
   the outer curve? Only FJM can answer that.
5. Should the Artwork template mark the sleeve zone (the first ~3 in from the
   pole, which wraps around the pole) as a guide? Band Shoppe counts that
   zone inside the stated width.
6. In the UI, should cuts carry vendor aliases ("Teardrop (FJM) / Extended
   Tear Drop (F&F)") so users who think in their vendor's names find the
   right outline?

## What I couldn't reach

- Band Shoppe pages, its PDF flag guide and catalog page images, plus DPG,
  all return HTTP 403 to automated clients. Band Shoppe facts here come from
  search-engine copies of its catalog p. 171 and product pages.
- I found no shape data for Stanbury, Algy, Southern Star or Guard Shop. I
  did not check the WGI rules for shape limits. As far as I can tell they
  regulate equipment use, not silk cut, but that is unverified.
- No vendor offers a downloadable cut template. Pro-Graphx and Drill Company
  have online design tools, but their templates are not public files.

## Sources

- Fred J. Miller, Custom Flag Designs (sizes, shape images):
  <https://fjminc.com/pages/custom-flag-designs>
- Field & Floor FX, Standard Flag Shapes (length, sleeve, drop, images):
  <https://www.fieldandfloorfx.com/products/flags/shapes/>
- Field & Floor FX, Swing Flag Shapes:
  <https://www.fieldandfloorfx.com/products/flags/shapes/swing-flag-shapes.html>
- Drill Company, Teardrop 44 × 68:
  <https://www.drillcomp.com/product/create-your-own-custom-digital-teardrop-44-x-68-guard-flag-create-your-own-digital-teardrop-flag-44x68/>
- Drill Company, Arc Swing 46 × 90:
  <https://www.drillcomp.com/product/create-your-own-custom-digital-arc-swing-46-x-90-guard-flag-create-your-own-digital-arc-swing-flag-46x90/>
- Drill Company, StylePlus Glamour Super Swing 44 × 84:
  <https://www.drillcomp.com/product/styleplus-glamour-super-swing-color-guard-flags-6-colors-available/>
- DeMoulin, In-Stock Swing Flag (56 × 84, 42 in sleeve):
  <https://demoulin.com/products/in-stock-swing-flag>
- DeMoulin, Digital Print Super Swing Flag:
  <https://demoulin.com/products/digital-print-super-swing-flag-ssdig105>
- McCormick's, Printed Swing Flag (shapes SA to SF, 44 × 70):
  <https://mccormicksnet.com/products/printed-swing-flag-3d06611>
- Pro-Graphx, Custom Color Guard Flag (arc 36 sleeve, 46 H × 54 W; swings
  44 sleeve): <https://pro-graphx.com/upload-your-own-artwork-custom-color-guard-flag/>
- Band Shoppe 2023-2024 catalog p. 171 (ten shape names, measuring rule):
  <https://online.flippingbook.com/view/635431166/171/>
- Band Shoppe, Printed Swing Flag (snippet: 44 × 66, arc shape, 3 in header):
  <https://www.bandshoppe.com/product/printed-color-guard-swing-flag-56317/>
- Synced Up Designs, Teardrop Swing Flag 42 × 66:
  <https://syncedupdesigns.com/products/teardrop-swing-flag>
- DPG custom flags (snippet: Teardrop Swing 42 × 66, Arc Swing 46 × 75):
  <https://dpgperforms.com/custom_color_guard_flags/>
- Concert Attire, flag guide (curved rectangle 36 × 54, swing ~28 × 38):
  <https://www.concertattire.com/blogs/blog/everything-you-need-to-know-about-marching-band-flags>
