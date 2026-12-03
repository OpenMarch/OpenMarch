# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_sun-shadow-fog-11101122

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T05:06:45.087Z)
- Feature: `3d/sun-shadow-fog` `111011228a` (2026-11-29T05:06:45.087Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced              | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | --------------------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| college-day | high    |   1 | pressBox |                 6.13 |                    6.19 | +0.06 (+1%) (within spread) | +0.51 (+8%) (within spread) | +0.04 (+1%) (within spread) | +0.49 (+13%)                |       0 |           0 |         46.8 |
| college-day | high    |   1 | field    |                 7.16 |                    7.21 | +0.05 (+1%) (within spread) | +0.55 (+7%) (within spread) | +0.05 (+1%) (within spread) | +0.47 (+10%)                |       0 |           0 |         46.8 |
| college-day | high    |   1 | wide     |                 5.75 |                    5.89 | +0.14 (+2%) (within spread) | +0.45 (+8%) (within spread) | +0.03 (+1%) (within spread) | +0.51 (+14%)                |       0 |           0 |         46.8 |
| college-day | high    |   2 | pressBox |                11.17 |                   11.26 | +0.09 (+1%) (within spread) | +0.60 (+5%)                 | +0.11 (+1%) (within spread) | +0.50 (+7%)                 |       0 |           0 |         46.8 |
| college-day | high    |   2 | field    |                11.98 |                   12.05 | +0.07 (+1%) (within spread) | +0.75 (+6%)                 | +0.26 (+2%) (within spread) | +0.49 (+6%)                 |       0 |           0 |         46.8 |
| college-day | high    |   2 | wide     |                10.72 |                   10.84 | +0.12 (+1%) (within spread) | +0.61 (+6%)                 | +0.09 (+1%) (within spread) | +0.52 (+7%)                 |       0 |           0 |         46.8 |
| college-day | low     |   1 | pressBox |                 3.15 |                    3.18 | +0.03 (+1%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| college-day | low     |   1 | field    |                 3.00 |                    3.02 | +0.02 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| college-day | low     |   1 | wide     |                 3.16 |                    3.16 | +0.00 (+0%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| college-day | low     |   2 | pressBox |                 3.15 |                    3.15 | +0.00 (+0%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| college-day | low     |   2 | field    |                 2.98 |                    3.00 | +0.02 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| college-day | low     |   2 | wide     |                 3.12 |                    3.15 | +0.03 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | high    |   1 | pressBox |                 5.56 |                    5.52 | -0.04 (-1%) (within spread) | +0.34 (+6%)                 | +0.00 (+0%) (within spread) | +0.45 (+13%)                |       0 |           0 |          3.6 |
| hs-day      | high    |   1 | field    |                 6.75 |                    6.80 | +0.05 (+1%) (within spread) | +0.41 (+6%)                 | +0.04 (+1%) (within spread) | +0.41 (+9%)                 |       0 |           0 |          3.6 |
| hs-day      | high    |   1 | wide     |                 5.32 |                    5.32 | +0.00 (+0%) (within spread) | +0.38 (+7%)                 | +0.01 (+0%) (within spread) | +0.39 (+12%)                |       0 |           0 |          3.6 |
| hs-day      | high    |   2 | pressBox |                10.93 |                   10.97 | +0.04 (+0%) (within spread) | +0.33 (+3%)                 | +0.11 (+1%) (within spread) | +0.31 (+4%)                 |       0 |           0 |          3.6 |
| hs-day      | high    |   2 | field    |                12.49 |                   12.56 | +0.07 (+1%) (within spread) | +0.43 (+3%)                 | +0.03 (+0%) (within spread) | +0.31 (+4%)                 |       0 |           0 |          3.6 |
| hs-day      | high    |   2 | wide     |                11.04 |                   11.07 | +0.03 (+0%) (within spread) | +0.37 (+3%)                 | +0.06 (+1%) (within spread) | +0.30 (+4%)                 |       0 |           0 |          3.6 |
| hs-day      | low     |   1 | pressBox |                 2.85 |                    2.90 | +0.05 (+2%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | low     |   1 | field    |                 2.97 |                    2.90 | -0.07 (-2%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | low     |   1 | wide     |                 2.81 |                    2.82 | +0.01 (+0%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | low     |   2 | pressBox |                 2.88 |                    2.88 | +0.00 (+0%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | low     |   2 | field    |                 2.89 |                    2.87 | -0.02 (-1%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-day      | low     |   2 | wide     |                 2.80 |                    2.83 | +0.03 (+1%) (within spread) | –                           | +0.01 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | high    |   1 | pressBox |                 6.68 |                    6.71 | +0.03 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.00 (+0%) (within spread) | +0.00 (+0%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   1 | field    |                 7.58 |                    7.66 | +0.08 (+1%) (within spread) | +0.06 (+1%) (within spread) | +0.02 (+0%) (within spread) | -0.01 (-0%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   1 | wide     |                 6.11 |                    6.11 | +0.00 (+0%) (within spread) | -0.03 (-0%) (within spread) | +0.03 (+1%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   2 | pressBox |                13.98 |                   14.10 | +0.12 (+1%) (within spread) | +0.06 (+0%) (within spread) | +0.09 (+1%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   2 | field    |                15.25 |                   15.34 | +0.09 (+1%) (within spread) | +0.03 (+0%) (within spread) | +0.09 (+1%) (within spread) | +0.07 (+0%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   2 | wide     |                13.63 |                   13.69 | +0.06 (+0%) (within spread) | +0.04 (+0%) (within spread) | +0.07 (+1%) (within spread) | +0.03 (+0%) (within spread) |       0 |           0 |            0 |
| hs-night    | low     |   1 | pressBox |                 4.00 |                    4.00 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | low     |   1 | field    |                 3.92 |                    3.92 | +0.00 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | low     |   1 | wide     |                 3.93 |                    3.93 | +0.00 (+0%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | low     |   2 | pressBox |                 3.99 |                    4.02 | +0.03 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | low     |   2 | field    |                 3.91 |                    3.89 | -0.02 (-1%) (within spread) | –                           | +0.00 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| hs-night    | low     |   2 | wide     |                 3.93 |                    3.97 | +0.04 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | high    |   1 | pressBox |                 8.55 |                    8.52 | -0.03 (-0%) (within spread) | +0.05 (+1%) (within spread) | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome    | high    |   1 | field    |                 9.33 |                    9.39 | +0.06 (+1%) (within spread) | +0.07 (+1%) (within spread) | +0.07 (+1%) (within spread) | +0.08 (+1%) (within spread) |       0 |           0 |            0 |
| pro-dome    | high    |   1 | wide     |                 8.02 |                    8.06 | +0.04 (+0%) (within spread) | -0.01 (-0%) (within spread) | +0.01 (+0%) (within spread) | +0.00 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome    | high    |   2 | pressBox |                16.45 |                   16.56 | +0.11 (+1%) (within spread) | +0.02 (+0%) (within spread) | +0.06 (+0%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome    | high    |   2 | field    |                17.45 |                   17.67 | +0.22 (+1%) (within spread) | +0.16 (+1%) (within spread) | +0.19 (+1%) (within spread) | +0.15 (+1%) (within spread) |       0 |           0 |            0 |
| pro-dome    | high    |   2 | wide     |                15.89 |                   16.03 | +0.14 (+1%) (within spread) | +0.04 (+0%) (within spread) | +0.03 (+0%) (within spread) | -0.02 (-0%) (within spread) |       0 |           0 |            0 |
| pro-dome    | low     |   1 | pressBox |                 5.34 |                    5.36 | +0.02 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | low     |   1 | field    |                 5.00 |                    5.02 | +0.02 (+0%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | low     |   1 | wide     |                 5.38 |                    5.39 | +0.01 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | low     |   2 | pressBox |                 5.35 |                    5.36 | +0.01 (+0%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | low     |   2 | field    |                 5.00 |                    5.02 | +0.02 (+0%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome    | low     |   2 | wide     |                 5.36 |                    5.41 | +0.05 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms         | Δ programs | Feature idle |
| ----------------------- | --------------------------- | --------------------------- | ---------: | ------------ |
| college-day--high--dpr1 | +1.10 (+1%) (within spread) | +5.20 (+2%) (within spread) |          1 | ok           |
| college-day--high--dpr2 | +1.90 (+1%) (within spread) | +1.40 (+1%) (within spread) |          1 | ok           |
| college-day--low--dpr1  | -0.70 (-1%) (within spread) | -4.80 (-3%) (within spread) |          0 | ok           |
| college-day--low--dpr2  | -0.40 (-0%) (within spread) | -2.90 (-2%) (within spread) |          0 | ok           |
| hs-day--high--dpr1      | +2.30 (+2%) (within spread) | -5.10 (-2%) (within spread) |          1 | ok           |
| hs-day--high--dpr2      | +3.10 (+2%) (within spread) | +8.50 (+3%)                 |          1 | ok           |
| hs-day--low--dpr1       | +2.50 (+2%) (within spread) | +4.40 (+2%) (within spread) |          0 | ok           |
| hs-day--low--dpr2       | +1.40 (+1%) (within spread) | -0.40 (-0%) (within spread) |          0 | ok           |
| hs-night--high--dpr1    | +1.30 (+1%) (within spread) | -2.90 (-1%) (within spread) |          0 | ok           |
| hs-night--high--dpr2    | -0.30 (-0%) (within spread) | -0.70 (-0%) (within spread) |          0 | ok           |
| hs-night--low--dpr1     | +0.10 (+0%) (within spread) | +0.20 (+0%) (within spread) |          0 | ok           |
| hs-night--low--dpr2     | +0.50 (+0%) (within spread) | +0.50 (+0%) (within spread) |          0 | ok           |
| pro-dome--high--dpr1    | -0.60 (-0%) (within spread) | -1.80 (-1%) (within spread) |          0 | ok           |
| pro-dome--high--dpr2    | +2.90 (+2%) (within spread) | -3.00 (-1%) (within spread) |          0 | ok           |
| pro-dome--low--dpr1     | +0.40 (+0%) (within spread) | +2.80 (+1%) (within spread) |          0 | ok           |
| pro-dome--low--dpr2     | -0.50 (-0%) (within spread) | -1.70 (-1%) (within spread) |          0 | ok           |
