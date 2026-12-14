# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_venue-occlusion-21bc6529

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-28T10:57:23.764Z)
- Feature: `3d/venue-occlusion` `21bc652946` (2026-11-28T10:57:23.764Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced              | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | --------------------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| hs-night    | high    |   1 | pressBox |                 6.77 |                    6.45 | -0.32 (-5%)                 | -0.22 (-3%)                 | +0.01 (+0%) (within spread) | +0.00 (+0%) (within spread) |       1 |         196 |            0 |
| hs-night    | high    |   1 | field    |                 7.58 |                    7.60 | +0.02 (+0%) (within spread) | -0.05 (-1%) (within spread) | +0.01 (+0%) (within spread) | +0.02 (+0%) (within spread) |       1 |         196 |            0 |
| hs-night    | high    |   1 | wide     |                 6.03 |                    6.03 | +0.00 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) |       1 |         196 |            0 |
| hs-night    | high    |   2 | pressBox |                14.03 |                   13.78 | -0.25 (-2%) (within spread) | -0.24 (-2%) (within spread) | -0.12 (-1%) (within spread) | -0.14 (-1%) (within spread) |       1 |         196 |            0 |
| hs-night    | high    |   2 | field    |                15.26 |                   15.22 | -0.04 (-0%) (within spread) | -0.03 (-0%) (within spread) | +0.01 (+0%) (within spread) | -0.05 (-0%) (within spread) |       1 |         196 |            0 |
| hs-night    | high    |   2 | wide     |                13.64 |                   13.61 | -0.03 (-0%) (within spread) | -0.03 (-0%) (within spread) | -0.08 (-1%) (within spread) | -0.01 (-0%) (within spread) |       1 |         196 |            0 |
| hs-night    | low     |   1 | pressBox |                 4.05 |                    4.02 | -0.03 (-1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |         196 |            0 |
| hs-night    | low     |   1 | field    |                 3.93 |                    3.93 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |         196 |            0 |
| hs-night    | low     |   1 | wide     |                 4.00 |                    3.97 | -0.03 (-1%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |         196 |            0 |
| hs-night    | low     |   2 | pressBox |                 3.99 |                    4.05 | +0.06 (+2%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |         196 |            0 |
| hs-night    | low     |   2 | field    |                 3.91 |                    4.04 | +0.13 (+3%) (within spread) | –                           | -0.02 (-1%) (within spread) | –                           |       1 |         196 |            0 |
| hs-night    | low     |   2 | wide     |                 3.96 |                    4.03 | +0.07 (+2%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       1 |         196 |            0 |
| college-day | high    |   1 | pressBox |                 6.12 |                    6.10 | -0.02 (-0%) (within spread) | +0.00 (+0%) (within spread) | +0.01 (+0%) (within spread) | -0.01 (-0%) (within spread) |       1 |          98 |            0 |
| college-day | high    |   1 | field    |                 7.22 |                    7.16 | -0.06 (-1%) (within spread) | -0.02 (-0%) (within spread) | +0.06 (+1%) (within spread) | -0.01 (-0%) (within spread) |       1 |          98 |            0 |
| college-day | high    |   1 | wide     |                 5.81 |                    5.80 | -0.01 (-0%) (within spread) | +0.00 (+0%) (within spread) | +0.04 (+1%) (within spread) | -0.01 (-0%) (within spread) |       1 |          98 |            0 |
| college-day | high    |   2 | pressBox |                11.16 |                   11.16 | +0.00 (+0%) (within spread) | -0.02 (-0%) (within spread) | +0.08 (+1%) (within spread) | +0.00 (+0%) (within spread) |       1 |          98 |            0 |
| college-day | high    |   2 | field    |                12.03 |                   12.05 | +0.02 (+0%) (within spread) | -0.01 (-0%) (within spread) | +0.08 (+1%) (within spread) | +0.02 (+0%) (within spread) |       1 |          98 |            0 |
| college-day | high    |   2 | wide     |                10.72 |                   10.76 | +0.04 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.00 (+0%) (within spread) | +0.01 (+0%) (within spread) |       1 |          98 |            0 |
| college-day | low     |   1 | pressBox |                 3.14 |                    3.17 | +0.03 (+1%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| college-day | low     |   1 | field    |                 3.02 |                    3.02 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| college-day | low     |   1 | wide     |                 3.18 |                    3.17 | -0.01 (-0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| college-day | low     |   2 | pressBox |                 3.16 |                    3.16 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| college-day | low     |   2 | field    |                 2.99 |                    3.01 | +0.02 (+1%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| college-day | low     |   2 | wide     |                 3.15 |                    3.14 | -0.01 (-0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |          98 |            0 |
| pro-dome    | high    |   1 | pressBox |                 8.52 |                    8.80 | +0.28 (+3%)                 | +0.31 (+4%)                 | +0.07 (+1%) (within spread) | +0.07 (+1%) (within spread) |       1 |         592 |            0 |
| pro-dome    | high    |   1 | field    |                 9.33 |                    9.58 | +0.25 (+3%)                 | +0.22 (+2%)                 | +0.09 (+1%) (within spread) | +0.10 (+1%) (within spread) |       1 |         592 |            0 |
| pro-dome    | high    |   1 | wide     |                 8.03 |                    8.06 | +0.03 (+0%) (within spread) | -0.01 (-0%) (within spread) | +0.04 (+1%) (within spread) | +0.07 (+1%) (within spread) |       1 |         592 |            0 |
| pro-dome    | high    |   2 | pressBox |                16.63 |                   16.87 | +0.24 (+1%) (within spread) | +0.41 (+3%)                 | +0.15 (+1%) (within spread) | +0.16 (+1%) (within spread) |       1 |         592 |            0 |
| pro-dome    | high    |   2 | field    |                17.51 |                   17.68 | +0.17 (+1%) (within spread) | +0.27 (+2%) (within spread) | +0.32 (+2%) (within spread) | +0.33 (+2%) (within spread) |       1 |         592 |            0 |
| pro-dome    | high    |   2 | wide     |                15.92 |                   16.10 | +0.18 (+1%) (within spread) | +0.13 (+1%) (within spread) | +0.19 (+1%) (within spread) | +0.16 (+1%) (within spread) |       1 |         592 |            0 |
| pro-dome    | low     |   1 | pressBox |                 5.37 |                    5.37 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       1 |         592 |            0 |
| pro-dome    | low     |   1 | field    |                 4.97 |                    4.98 | +0.01 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |         592 |            0 |
| pro-dome    | low     |   1 | wide     |                 5.41 |                    5.43 | +0.02 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       1 |         592 |            0 |
| pro-dome    | low     |   2 | pressBox |                 5.38 |                    5.40 | +0.02 (+0%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       1 |         592 |            0 |
| pro-dome    | low     |   2 | field    |                 4.99 |                    5.13 | +0.14 (+3%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       1 |         592 |            0 |
| pro-dome    | low     |   2 | wide     |                 5.43 |                    5.43 | +0.00 (+0%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       1 |         592 |            0 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms           | Δ programs | Feature idle |
| ----------------------- | --------------------------- | ----------------------------- | ---------: | ------------ |
| hs-night--high--dpr1    | +1.60 (+1%) (within spread) | +5.80 (+2%) (within spread)   |          0 | ok           |
| hs-night--high--dpr2    | +0.90 (+1%) (within spread) | +0.80 (+0%) (within spread)   |          0 | ok           |
| hs-night--low--dpr1     | -4.00 (-3%)                 | -3.30 (-2%) (within spread)   |          2 | ok           |
| hs-night--low--dpr2     | -2.10 (-2%) (within spread) | -2.00 (-1%) (within spread)   |          2 | ok           |
| college-day--high--dpr1 | +0.60 (+0%) (within spread) | +24.60 (+11%) (within spread) |          3 | ok           |
| college-day--high--dpr2 | +1.60 (+1%) (within spread) | +6.90 (+3%)                   |          3 | ok           |
| college-day--low--dpr1  | -1.60 (-1%) (within spread) | -2.20 (-1%) (within spread)   |          2 | ok           |
| college-day--low--dpr2  | +0.60 (+0%) (within spread) | -2.40 (-1%) (within spread)   |          2 | ok           |
| pro-dome--high--dpr1    | -8.30 (-5%) (within spread) | +7.80 (+3%) (within spread)   |          0 | ok           |
| pro-dome--high--dpr2    | +1.90 (+1%) (within spread) | -3.90 (-1%) (within spread)   |          0 | ok           |
| pro-dome--low--dpr1     | -0.70 (-1%) (within spread) | -9.20 (-4%)                   |          0 | ok           |
| pro-dome--low--dpr2     | +0.10 (+0%) (within spread) | -1.50 (-1%) (within spread)   |          0 | ok           |
