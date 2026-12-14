# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_night-lights-5faae035

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T07:09:43.811Z)
- Feature: `3d/night-lights` `5faae035e9` (2026-11-29T07:09:43.811Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue         | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced              | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ------------- | ------- | --: | -------- | -------------------: | ----------------------: | --------------------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| hs-night      | high    |   1 | pressBox |                 6.65 |                    8.03 | +1.38 (+21%)                | +1.37 (+21%)                | -0.27 (-5%)                 | -0.27 (-5%)                 |      13 |          22 |         34.6 |
| hs-night      | high    |   1 | field    |                 7.59 |                    8.84 | +1.25 (+16%)                | +1.29 (+17%)                | -0.81 (-12%)                | -0.82 (-12%)                |      12 |          20 |         34.6 |
| hs-night      | high    |   1 | wide     |                 6.05 |                    7.39 | +1.34 (+22%)                | +1.36 (+23%)                | +0.06 (+1%) (within spread) | +0.09 (+2%) (within spread) |      13 |          22 |         34.6 |
| hs-night      | high    |   2 | pressBox |                14.00 |                   18.92 | +4.92 (+35%)                | +4.89 (+35%)                | +1.46 (+11%)                | +1.50 (+11%)                |      13 |          22 |        137.3 |
| hs-night      | high    |   2 | field    |                15.26 |                   20.00 | +4.74 (+31%)                | +4.74 (+31%)                | +0.75 (+5%)                 | +0.75 (+5%)                 |      12 |          20 |        137.3 |
| hs-night      | high    |   2 | wide     |                13.68 |                   18.71 | +5.03 (+37%)                | +5.01 (+37%)                | +1.76 (+13%)                | +1.73 (+13%)                |      13 |          22 |        137.3 |
| hs-night      | low     |   1 | pressBox |                 3.99 |                    4.06 | +0.07 (+2%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       3 |          12 |          0.4 |
| hs-night      | low     |   1 | field    |                 3.92 |                    3.97 | +0.05 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       2 |          10 |          0.4 |
| hs-night      | low     |   1 | wide     |                 3.93 |                    4.04 | +0.11 (+3%)                 | –                           | +0.08 (+3%)                 | –                           |       3 |          12 |          0.4 |
| hs-night      | low     |   2 | pressBox |                 3.99 |                    4.05 | +0.06 (+2%) (within spread) | –                           | +0.07 (+2%)                 | –                           |       3 |          12 |          0.4 |
| hs-night      | low     |   2 | field    |                 3.91 |                    3.98 | +0.07 (+2%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       2 |          10 |          0.4 |
| hs-night      | low     |   2 | wide     |                 3.97 |                    4.03 | +0.06 (+2%) (within spread) | –                           | +0.07 (+2%)                 | –                           |       3 |          12 |          0.4 |
| college-night | high    |   1 | pressBox |                 7.24 |                    8.76 | +1.52 (+21%)                | +1.46 (+20%)                | -0.64 (-10%)                | -0.62 (-10%)                |      11 |          58 |         34.2 |
| college-night | high    |   1 | field    |                 8.29 |                    9.52 | +1.23 (+15%)                | +1.25 (+15%)                | -1.41 (-18%)                | -1.42 (-18%)                |      11 |          58 |         34.2 |
| college-night | high    |   1 | wide     |                 6.71 |                    8.04 | +1.33 (+20%)                | +1.35 (+20%)                | -0.50 (-8%)                 | -0.51 (-8%)                 |      11 |          58 |         34.2 |
| college-night | high    |   2 | pressBox |                14.33 |                   19.26 | +4.93 (+34%)                | +4.97 (+35%)                | +0.64 (+4%)                 | +0.63 (+4%)                 |      11 |          58 |        136.9 |
| college-night | high    |   2 | field    |                15.18 |                   19.95 | +4.77 (+31%)                | +4.80 (+32%)                | -0.66 (-4%)                 | -0.69 (-4%)                 |      11 |          58 |        136.9 |
| college-night | high    |   2 | wide     |                13.80 |                   18.81 | +5.01 (+36%)                | +5.10 (+37%)                | +0.69 (+5%)                 | +0.68 (+5%)                 |      11 |          58 |        136.9 |
| college-night | low     |   1 | pressBox |                 4.42 |                    4.47 | +0.05 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       1 |          48 |            0 |
| college-night | low     |   1 | field    |                 4.15 |                    4.18 | +0.03 (+1%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       1 |          48 |            0 |
| college-night | low     |   1 | wide     |                 4.35 |                    4.43 | +0.08 (+2%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       1 |          48 |            0 |
| college-night | low     |   2 | pressBox |                 4.46 |                    4.50 | +0.04 (+1%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       1 |          48 |            0 |
| college-night | low     |   2 | field    |                 4.16 |                    4.16 | +0.00 (+0%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       1 |          48 |            0 |
| college-night | low     |   2 | wide     |                 4.35 |                    4.41 | +0.06 (+1%) (within spread) | –                           | +0.06 (+2%) (within spread) | –                           |       1 |          48 |            0 |
| college-day   | high    |   1 | pressBox |                 6.18 |                    6.10 | -0.08 (-1%) (within spread) | +0.00 (+0%) (within spread) | +0.00 (+0%) (within spread) | +0.00 (+0%) (within spread) |       0 |           0 |            0 |
| college-day   | high    |   1 | field    |                 7.15 |                    7.14 | -0.01 (-0%) (within spread) | +0.01 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| college-day   | high    |   1 | wide     |                 5.74 |                    5.78 | +0.04 (+1%) (within spread) | +0.02 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.02 (+1%) (within spread) |       0 |           0 |            0 |
| college-day   | high    |   2 | pressBox |                11.15 |                   11.20 | +0.05 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.05 (+0%) (within spread) | +0.03 (+0%) (within spread) |       0 |           0 |            0 |
| college-day   | high    |   2 | field    |                11.99 |                   11.96 | -0.03 (-0%) (within spread) | +0.07 (+1%) (within spread) | +0.00 (+0%) (within spread) | +0.02 (+0%) (within spread) |       0 |           0 |            0 |
| college-day   | high    |   2 | wide     |                10.76 |                   10.77 | +0.01 (+0%) (within spread) | +0.06 (+1%) (within spread) | +0.03 (+0%) (within spread) | +0.04 (+1%) (within spread) |       0 |           0 |            0 |
| college-day   | low     |   1 | pressBox |                 3.14 |                    3.16 | +0.02 (+1%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| college-day   | low     |   1 | field    |                 3.01 |                    3.00 | -0.01 (-0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| college-day   | low     |   1 | wide     |                 3.13 |                    3.18 | +0.05 (+2%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| college-day   | low     |   2 | pressBox |                 3.17 |                    3.16 | -0.01 (-0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| college-day   | low     |   2 | field    |                 3.00 |                    3.03 | +0.03 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| college-day   | low     |   2 | wide     |                 3.12 |                    3.14 | +0.02 (+1%) (within spread) | –                           | +0.02 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | high    |   1 | pressBox |                 8.51 |                    8.53 | +0.02 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.00 (+0%) (within spread) | +0.02 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome      | high    |   1 | field    |                 9.35 |                    9.36 | +0.01 (+0%) (within spread) | -0.04 (-0%) (within spread) | -0.01 (-0%) (within spread) | +0.00 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome      | high    |   1 | wide     |                 8.07 |                    8.07 | +0.00 (+0%) (within spread) | +0.02 (+0%) (within spread) | +0.01 (+0%) (within spread) | +0.03 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome      | high    |   2 | pressBox |                16.39 |                   16.47 | +0.08 (+0%) (within spread) | +0.03 (+0%) (within spread) | +0.09 (+1%) (within spread) | +0.01 (+0%) (within spread) |       0 |           0 |            0 |
| pro-dome      | high    |   2 | field    |                17.44 |                   17.53 | +0.09 (+1%) (within spread) | +0.03 (+0%) (within spread) | +0.13 (+1%) (within spread) | +0.10 (+1%) (within spread) |       0 |           0 |            0 |
| pro-dome      | high    |   2 | wide     |                15.91 |                   15.98 | +0.07 (+0%) (within spread) | +0.14 (+1%) (within spread) | -0.03 (-0%) (within spread) | -0.03 (-0%) (within spread) |       0 |           0 |            0 |
| pro-dome      | low     |   1 | pressBox |                 5.37 |                    5.37 | +0.00 (+0%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | low     |   1 | field    |                 4.98 |                    5.01 | +0.03 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | low     |   1 | wide     |                 5.38 |                    5.42 | +0.04 (+1%) (within spread) | –                           | +0.01 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | low     |   2 | pressBox |                 5.34 |                    5.38 | +0.04 (+1%) (within spread) | –                           | +0.02 (+0%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | low     |   2 | field    |                 4.98 |                    5.00 | +0.02 (+0%) (within spread) | –                           | +0.03 (+1%) (within spread) | –                           |       0 |           0 |            0 |
| pro-dome      | low     |   2 | wide     |                 5.40 |                    5.41 | +0.01 (+0%) (within spread) | –                           | +0.04 (+1%) (within spread) | –                           |       0 |           0 |            0 |

| Venue, quality, DPR       | Δ first frame ms            | Δ compile frames ms         | Δ programs | Feature idle |
| ------------------------- | --------------------------- | --------------------------- | ---------: | ------------ |
| hs-night--high--dpr1      | -3.20 (-2%) (within spread) | -107.30 (-41%)              |         10 | ok           |
| hs-night--high--dpr2      | -4.90 (-3%) (within spread) | -112.50 (-43%)              |         10 | ok           |
| hs-night--low--dpr1       | +1.30 (+1%) (within spread) | +0.50 (+0%) (within spread) |          4 | ok           |
| hs-night--low--dpr2       | -1.30 (-1%) (within spread) | -2.00 (-1%) (within spread) |          4 | ok           |
| college-night--high--dpr1 | -0.60 (-0%) (within spread) | -75.50 (-33%)               |          7 | ok           |
| college-night--high--dpr2 | -3.10 (-2%)                 | -78.20 (-34%)               |          7 | ok           |
| college-night--low--dpr1  | +2.30 (+2%) (within spread) | +2.00 (+1%) (within spread) |          2 | ok           |
| college-night--low--dpr2  | -0.60 (-0%) (within spread) | -1.10 (-1%) (within spread) |          2 | ok           |
| college-day--high--dpr1   | +0.80 (+1%) (within spread) | +3.30 (+1%) (within spread) |          2 | ok           |
| college-day--high--dpr2   | -2.10 (-1%) (within spread) | +1.40 (+1%) (within spread) |          2 | ok           |
| college-day--low--dpr1    | +1.80 (+1%) (within spread) | +3.20 (+2%) (within spread) |          1 | ok           |
| college-day--low--dpr2    | -0.20 (-0%) (within spread) | +3.40 (+2%) (within spread) |          1 | ok           |
| pro-dome--high--dpr1      | -3.50 (-2%) (within spread) | -98.70 (-38%)               |          0 | ok           |
| pro-dome--high--dpr2      | -0.40 (-0%) (within spread) | -155.70 (-49%)              |          0 | ok           |
| pro-dome--low--dpr1       | -0.80 (-1%) (within spread) | +7.10 (+3%) (within spread) |          0 | ok           |
| pro-dome--low--dpr2       | -1.60 (-1%) (within spread) | +6.60 (+3%) (within spread) |          0 | ok           |
