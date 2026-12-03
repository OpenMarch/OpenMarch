# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_blob-shadows-1a28c664

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T06:21:09.067Z)
- Feature: `3d/blob-shadows` `1a28c66478` (2026-11-29T06:21:09.067Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced              | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | --------------------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| hs-night    | high    |   1 | pressBox |                 6.62 |                    6.64 | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.03 (+1%) (within spread) | +0.03 (+1%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | high    |   1 | field    |                 7.60 |                    7.62 | +0.02 (+0%) (within spread) | +0.00 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.03 (+0%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | high    |   1 | wide     |                 6.02 |                    6.14 | +0.12 (+2%) (within spread) | +0.02 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | high    |   2 | pressBox |                14.08 |                   14.14 | +0.06 (+0%) (within spread) | +0.03 (+0%) (within spread) | +0.03 (+0%) (within spread) | +0.04 (+0%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | high    |   2 | field    |                15.55 |                   15.54 | -0.01 (-0%) (within spread) | -0.07 (-0%) (within spread) | +0.07 (+0%) (within spread) | +0.00 (+0%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | high    |   2 | wide     |                13.72 |                   13.79 | +0.07 (+1%) (within spread) | +0.06 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.07 (+1%) (within spread) |       0 |      -4,200 |            0 |
| hs-night    | low     |   1 | pressBox |                 4.00 |                    4.02 | +0.02 (+0%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| hs-night    | low     |   1 | field    |                 3.92 |                    3.93 | +0.01 (+0%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| hs-night    | low     |   1 | wide     |                 3.97 |                    3.96 | -0.01 (-0%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| hs-night    | low     |   2 | pressBox |                 4.00 |                    4.03 | +0.03 (+1%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| hs-night    | low     |   2 | field    |                 3.92 |                    3.95 | +0.03 (+1%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| hs-night    | low     |   2 | wide     |                 3.95 |                    3.96 | +0.01 (+0%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |      -4,200 |            0 |
| college-day | high    |   1 | pressBox |                 6.12 |                    6.11 | -0.01 (-0%) (within spread) | +0.01 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.02 (+1%) (within spread) |       0 |      -6,000 |            0 |
| college-day | high    |   1 | field    |                 7.16 |                    7.17 | +0.01 (+0%) (within spread) | +0.00 (+0%) (within spread) | -0.01 (-0%) (within spread) | +0.01 (+0%) (within spread) |       0 |      -6,000 |            0 |
| college-day | high    |   1 | wide     |                 5.83 |                    5.79 | -0.04 (-1%) (within spread) | -0.04 (-1%) (within spread) | +0.04 (+1%) (within spread) | +0.00 (+0%) (within spread) |       0 |      -6,000 |            0 |
| college-day | high    |   2 | pressBox |                11.09 |                   11.16 | +0.07 (+1%) (within spread) | -0.04 (-0%) (within spread) | -0.01 (-0%) (within spread) | +0.01 (+0%) (within spread) |       0 |      -6,000 |            0 |
| college-day | high    |   2 | field    |                11.97 |                   12.01 | +0.04 (+0%) (within spread) | +0.07 (+1%) (within spread) | -0.01 (-0%) (within spread) | +0.02 (+0%) (within spread) |       0 |      -6,000 |            0 |
| college-day | high    |   2 | wide     |                10.81 |                   10.75 | -0.06 (-1%) (within spread) | -0.02 (-0%) (within spread) | +0.00 (+0%) (within spread) | +0.00 (+0%) (within spread) |       0 |      -6,000 |            0 |
| college-day | low     |   1 | pressBox |                 3.21 |                    3.16 | -0.05 (-2%) (within spread) | –                           | -0.01 (-0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| college-day | low     |   1 | field    |                 3.00 |                    3.00 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| college-day | low     |   1 | wide     |                 3.12 |                    3.11 | -0.01 (-0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| college-day | low     |   2 | pressBox |                 3.13 |                    3.12 | -0.01 (-0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| college-day | low     |   2 | field    |                 2.98 |                    2.96 | -0.02 (-1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| college-day | low     |   2 | wide     |                 3.12 |                    3.09 | -0.03 (-1%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |      -6,000 |            0 |
| pro-dome    | high    |   1 | pressBox |                 8.47 |                    8.59 | +0.12 (+1%) (within spread) | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.04 (+1%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | high    |   1 | field    |                 9.30 |                    9.45 | +0.15 (+2%) (within spread) | +0.06 (+1%) (within spread) | +0.06 (+1%) (within spread) | +0.05 (+1%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | high    |   1 | wide     |                 8.06 |                    8.15 | +0.09 (+1%) (within spread) | +0.04 (+0%) (within spread) | +0.03 (+0%) (within spread) | +0.02 (+0%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | high    |   2 | pressBox |                16.42 |                   16.58 | +0.16 (+1%) (within spread) | +0.12 (+1%) (within spread) | +0.11 (+1%) (within spread) | +0.10 (+1%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | high    |   2 | field    |                17.48 |                   17.57 | +0.09 (+1%) (within spread) | +0.11 (+1%) (within spread) | +0.05 (+0%) (within spread) | +0.08 (+0%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | high    |   2 | wide     |                15.85 |                   15.97 | +0.12 (+1%) (within spread) | +0.16 (+1%) (within spread) | +0.12 (+1%) (within spread) | +0.02 (+0%) (within spread) |       0 |      -4,200 |            0 |
| pro-dome    | low     |   1 | pressBox |                 5.35 |                    5.38 | +0.03 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |
| pro-dome    | low     |   1 | field    |                 4.98 |                    5.01 | +0.03 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |
| pro-dome    | low     |   1 | wide     |                 5.35 |                    5.40 | +0.05 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |
| pro-dome    | low     |   2 | pressBox |                 5.40 |                    5.36 | -0.04 (-1%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |
| pro-dome    | low     |   2 | field    |                 4.96 |                    5.02 | +0.06 (+1%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |
| pro-dome    | low     |   2 | wide     |                 5.38 |                    5.40 | +0.02 (+0%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |      -4,200 |          0.1 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms         | Δ programs | Feature idle |
| ----------------------- | --------------------------- | --------------------------- | ---------: | ------------ |
| hs-night--high--dpr1    | +0.10 (+0%) (within spread) | +8.00 (+3%) (within spread) |          0 | ok           |
| hs-night--high--dpr2    | +0.40 (+0%) (within spread) | +4.70 (+2%) (within spread) |          0 | ok           |
| hs-night--low--dpr1     | +1.70 (+1%) (within spread) | +1.70 (+1%) (within spread) |          0 | ok           |
| hs-night--low--dpr2     | +1.20 (+1%) (within spread) | +2.20 (+2%) (within spread) |          0 | ok           |
| college-day--high--dpr1 | +3.50 (+2%) (within spread) | -0.40 (-0%) (within spread) |          0 | ok           |
| college-day--high--dpr2 | +1.20 (+1%) (within spread) | +4.70 (+2%) (within spread) |          0 | ok           |
| college-day--low--dpr1  | +0.50 (+0%) (within spread) | +3.40 (+2%) (within spread) |          0 | ok           |
| college-day--low--dpr2  | +0.60 (+0%) (within spread) | +2.80 (+2%) (within spread) |          0 | ok           |
| pro-dome--high--dpr1    | +1.00 (+1%) (within spread) | -5.80 (-2%) (within spread) |          0 | ok           |
| pro-dome--high--dpr2    | +1.40 (+1%) (within spread) | +5.00 (+2%) (within spread) |          0 | ok           |
| pro-dome--low--dpr1     | -3.50 (-3%) (within spread) | -4.30 (-2%) (within spread) |          0 | ok           |
| pro-dome--low--dpr2     | +1.00 (+1%) (within spread) | +0.10 (+0%) (within spread) |          0 | ok           |
