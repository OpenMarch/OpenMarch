# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_detail-maps-cf0a1cb4

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T04:17:31.262Z)
- Feature: `3d/detail-maps` `cf0a1cb485` (2026-11-29T04:17:31.262Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced               | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | ---------------------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| hs-night    | high    |   1 | pressBox |                 7.02 |                    7.26 | +0.24 (+3%) (within spread)  | +0.23 (+3%) (within spread) | +0.16 (+3%)                 | +0.14 (+2%)                 |       0 |           0 |          2.7 |
| hs-night    | high    |   1 | field    |                 8.10 |                    8.23 | +0.13 (+2%) (within spread)  | +0.11 (+1%) (within spread) | +0.13 (+2%) (within spread) | +0.15 (+2%)                 |       0 |           0 |          2.7 |
| hs-night    | high    |   1 | wide     |                 6.56 |                    6.72 | +0.16 (+2%) (within spread)  | +0.14 (+2%) (within spread) | +0.17 (+3%)                 | +0.17 (+3%)                 |       0 |           0 |          2.7 |
| hs-night    | high    |   2 | pressBox |                14.57 |                   14.99 | +0.42 (+3%) (within spread)  | +0.39 (+3%) (within spread) | +0.42 (+3%)                 | +0.43 (+3%)                 |       0 |           0 |          2.7 |
| hs-night    | high    |   2 | field    |                15.83 |                   16.29 | +0.46 (+3%) (within spread)  | +0.57 (+4%) (within spread) | +0.32 (+2%) (within spread) | +0.39 (+3%) (within spread) |       0 |           0 |          2.7 |
| hs-night    | high    |   2 | wide     |                14.24 |                   14.59 | +0.35 (+2%) (within spread)  | +0.27 (+2%) (within spread) | +0.52 (+4%) (within spread) | +0.55 (+4%) (within spread) |       0 |           0 |          2.7 |
| hs-night    | low     |   1 | pressBox |                 4.02 |                    4.68 | +0.66 (+16%) (within spread) | –                           | +0.13 (+4%)                 | –                           |       0 |           0 |          2.6 |
| hs-night    | low     |   1 | field    |                 3.94 |                    4.05 | +0.11 (+3%) (within spread)  | –                           | +0.10 (+3%)                 | –                           |       0 |           0 |          2.6 |
| hs-night    | low     |   1 | wide     |                 4.04 |                    4.41 | +0.37 (+9%) (within spread)  | –                           | +0.15 (+5%)                 | –                           |       0 |           0 |          2.6 |
| hs-night    | low     |   2 | pressBox |                 4.27 |                    4.16 | -0.11 (-3%) (within spread)  | –                           | +0.15 (+5%)                 | –                           |       0 |           0 |          2.6 |
| hs-night    | low     |   2 | field    |                 4.00 |                    4.05 | +0.05 (+1%) (within spread)  | –                           | +0.10 (+3%)                 | –                           |       0 |           0 |          2.6 |
| hs-night    | low     |   2 | wide     |                 4.00 |                    4.14 | +0.14 (+3%) (within spread)  | –                           | +0.15 (+5%)                 | –                           |       0 |           0 |          2.6 |
| college-day | high    |   1 | pressBox |                 6.15 |                    6.37 | +0.22 (+4%) (within spread)  | +0.12 (+2%) (within spread) | +0.14 (+3%)                 | +0.09 (+2%)                 |       0 |           0 |            3 |
| college-day | high    |   1 | field    |                 7.22 |                    7.31 | +0.09 (+1%) (within spread)  | -0.01 (-0%) (within spread) | +0.16 (+2%)                 | +0.12 (+2%)                 |       0 |           0 |            3 |
| college-day | high    |   1 | wide     |                 5.81 |                    6.04 | +0.23 (+4%) (within spread)  | +0.11 (+2%) (within spread) | +0.16 (+3%)                 | +0.14 (+4%)                 |       0 |           0 |            3 |
| college-day | high    |   2 | pressBox |                11.21 |                   11.52 | +0.31 (+3%) (within spread)  | +0.26 (+2%) (within spread) | +0.36 (+3%)                 | +0.31 (+4%)                 |       0 |           0 |            3 |
| college-day | high    |   2 | field    |                12.05 |                   12.31 | +0.26 (+2%) (within spread)  | +0.21 (+2%) (within spread) | +0.43 (+3%)                 | +0.30 (+4%)                 |       0 |           0 |            3 |
| college-day | high    |   2 | wide     |                10.75 |                   11.26 | +0.51 (+5%) (within spread)  | +0.53 (+5%) (within spread) | +0.29 (+2%)                 | +0.33 (+5%)                 |       0 |           0 |            3 |
| college-day | low     |   1 | pressBox |                 3.13 |                    3.35 | +0.22 (+7%) (within spread)  | –                           | +0.15 (+7%)                 | –                           |       0 |           0 |            3 |
| college-day | low     |   1 | field    |                 2.97 |                    3.12 | +0.15 (+5%) (within spread)  | –                           | +0.11 (+5%)                 | –                           |       0 |           0 |            3 |
| college-day | low     |   1 | wide     |                 3.12 |                    3.28 | +0.16 (+5%) (within spread)  | –                           | +0.17 (+8%)                 | –                           |       0 |           0 |            3 |
| college-day | low     |   2 | pressBox |                 3.17 |                    3.31 | +0.14 (+4%) (within spread)  | –                           | +0.15 (+7%)                 | –                           |       0 |           0 |            3 |
| college-day | low     |   2 | field    |                 2.99 |                    3.12 | +0.13 (+4%) (within spread)  | –                           | +0.13 (+6%)                 | –                           |       0 |           0 |            3 |
| college-day | low     |   2 | wide     |                 3.39 |                    3.32 | -0.07 (-2%) (within spread)  | –                           | +0.19 (+9%) (within spread) | –                           |       0 |           0 |            3 |
| pro-dome    | high    |   1 | pressBox |                 8.53 |                    8.86 | +0.33 (+4%) (within spread)  | +0.36 (+4%) (within spread) | +0.32 (+4%)                 | +0.32 (+4%)                 |       0 |           0 |            3 |
| pro-dome    | high    |   1 | field    |                 9.36 |                    9.60 | +0.24 (+3%) (within spread)  | +0.21 (+2%) (within spread) | +0.28 (+3%)                 | +0.30 (+3%)                 |       0 |           0 |            3 |
| pro-dome    | high    |   1 | wide     |                 8.08 |                    8.36 | +0.28 (+3%) (within spread)  | +0.39 (+5%) (within spread) | +0.34 (+5%)                 | +0.34 (+5%)                 |       0 |           0 |            3 |
| pro-dome    | high    |   2 | pressBox |                16.52 |                   17.06 | +0.54 (+3%)                  | +0.55 (+3%)                 | +0.64 (+4%)                 | +0.79 (+5%)                 |       0 |           0 |            3 |
| pro-dome    | high    |   2 | field    |                17.52 |                   18.04 | +0.52 (+3%) (within spread)  | +0.57 (+3%) (within spread) | +0.76 (+4%)                 | +0.65 (+3%)                 |       0 |           0 |            3 |
| pro-dome    | high    |   2 | wide     |                15.97 |                   16.63 | +0.66 (+4%)                  | +0.77 (+5%)                 | +0.85 (+5%)                 | +0.81 (+5%)                 |       0 |           0 |            3 |
| pro-dome    | low     |   1 | pressBox |                 5.37 |                    5.66 | +0.29 (+5%) (within spread)  | –                           | +0.31 (+7%)                 | –                           |       0 |           0 |            3 |
| pro-dome    | low     |   1 | field    |                 5.01 |                    5.23 | +0.22 (+4%) (within spread)  | –                           | +0.28 (+7%)                 | –                           |       0 |           0 |            3 |
| pro-dome    | low     |   1 | wide     |                 5.43 |                    5.76 | +0.33 (+6%)                  | –                           | +0.33 (+7%)                 | –                           |       0 |           0 |            3 |
| pro-dome    | low     |   2 | pressBox |                 5.36 |                    5.64 | +0.28 (+5%) (within spread)  | –                           | +0.26 (+6%)                 | –                           |       0 |           0 |            3 |
| pro-dome    | low     |   2 | field    |                 5.03 |                    5.18 | +0.15 (+3%) (within spread)  | –                           | +0.25 (+6%)                 | –                           |       0 |           0 |            3 |
| pro-dome    | low     |   2 | wide     |                 5.42 |                    5.91 | +0.49 (+9%) (within spread)  | –                           | +0.32 (+7%)                 | –                           |       0 |           0 |            3 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms          | Δ programs | Feature idle |
| ----------------------- | --------------------------- | ---------------------------- | ---------: | ------------ |
| hs-night--high--dpr1    | -0.40 (-0%) (within spread) | +15.40 (+6%) (within spread) |          6 | ok           |
| hs-night--high--dpr2    | -6.00 (-4%) (within spread) | -3.50 (-1%) (within spread)  |          6 | ok           |
| hs-night--low--dpr1     | -3.90 (-3%) (within spread) | -3.90 (-3%) (within spread)  |          4 | ok           |
| hs-night--low--dpr2     | -2.30 (-2%) (within spread) | -2.00 (-1%) (within spread)  |          4 | ok           |
| college-day--high--dpr1 | -5.40 (-4%) (within spread) | +1.90 (+1%) (within spread)  |          3 | ok           |
| college-day--high--dpr2 | +0.50 (+0%) (within spread) | +3.20 (+1%) (within spread)  |          3 | ok           |
| college-day--low--dpr1  | +2.20 (+2%) (within spread) | +1.80 (+1%) (within spread)  |          2 | ok           |
| college-day--low--dpr2  | +1.50 (+1%) (within spread) | +1.50 (+1%) (within spread)  |          2 | ok           |
| pro-dome--high--dpr1    | -1.90 (-1%) (within spread) | -2.90 (-1%) (within spread)  |          3 | ok           |
| pro-dome--high--dpr2    | -4.50 (-3%) (within spread) | +1.40 (+0%) (within spread)  |          3 | ok           |
| pro-dome--low--dpr1     | -1.90 (-1%) (within spread) | +8.00 (+3%) (within spread)  |          3 | ok           |
| pro-dome--low--dpr2     | -1.10 (-1%) (within spread) | +8.50 (+4%)                  |          3 | ok           |
