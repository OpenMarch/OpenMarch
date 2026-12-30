# 3D View bench: base 3d_lighting-pass-55796df3 vs feature 3d_quality-tiers-067e60d7

- Base: `3d/lighting-pass` `55796df3b9` (2026-11-29T21:59:19.954Z)
- Feature: `3d/quality-tiers` `067e60d75b` (2026-11-29T21:59:19.954Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced               | Δ playing synced            | Δ still back to back        | Δ playing back to back       | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | ---------------------------- | --------------------------- | --------------------------- | ---------------------------- | ------: | ----------: | -----------: |
| hs-night    | high    |   1 | pressBox |                 8.48 |                    8.40 | -0.08 (-1%) (within spread)  | -0.06 (-1%) (within spread) | -0.03 (-1%) (within spread) | -0.02 (-0%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   1 | field    |                 9.51 |                    9.69 | +0.18 (+2%) (within spread)  | +0.06 (+1%) (within spread) | +0.03 (+0%) (within spread) | +0.00 (+0%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   1 | wide     |                 8.05 |                    8.51 | +0.46 (+6%) (within spread)  | +0.02 (+0%) (within spread) | +0.06 (+1%) (within spread) | +0.04 (+1%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   2 | pressBox |                14.42 |                   14.82 | +0.40 (+3%) (within spread)  | +0.46 (+3%) (within spread) | +0.02 (+0%) (within spread) | +0.06 (+1%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   2 | field    |                16.06 |                   15.87 | -0.19 (-1%) (within spread)  | +0.27 (+2%) (within spread) | +0.01 (+0%) (within spread) | +0.04 (+0%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   2 | wide     |                14.48 |                   14.73 | +0.25 (+2%) (within spread)  | -0.08 (-1%) (within spread) | -0.02 (-0%) (within spread) | -0.03 (-0%) (within spread)  |       0 |           0 |            0 |
| hs-night    | low     |   1 | pressBox |                 4.87 |                    4.63 | -0.24 (-5%) (within spread)  | –                           | +0.03 (+1%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   1 | field    |                 4.50 |                    4.73 | +0.23 (+5%) (within spread)  | –                           | -0.02 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   1 | wide     |                 4.98 |                    4.75 | -0.23 (-5%) (within spread)  | –                           | -0.02 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   2 | pressBox |                 4.63 |                    4.64 | +0.01 (+0%) (within spread)  | –                           | +0.05 (+1%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   2 | field    |                 4.60 |                    4.38 | -0.22 (-5%) (within spread)  | –                           | -0.03 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   2 | wide     |                 4.80 |                    4.56 | -0.24 (-5%) (within spread)  | –                           | +0.01 (+0%) (within spread) | –                            |       0 |           0 |            0 |
| college-day | high    |   1 | pressBox |                 6.78 |                    7.76 | +0.98 (+14%) (within spread) | -0.06 (-1%) (within spread) | +0.33 (+6%) (within spread) | +0.60 (+13%) (within spread) |       0 |           0 |            0 |
| college-day | high    |   1 | field    |                 7.66 |                    8.03 | +0.37 (+5%) (within spread)  | +0.45 (+5%) (within spread) | +0.26 (+3%) (within spread) | +1.10 (+20%) (within spread) |       0 |           0 |            0 |
| college-day | high    |   1 | wide     |                 6.25 |                    6.84 | +0.59 (+9%)                  | +0.54 (+8%)                 | +0.18 (+3%)                 | +0.03 (+1%) (within spread)  |       0 |           0 |            0 |
| college-day | high    |   2 | pressBox |                12.25 |                   11.97 | -0.28 (-2%) (within spread)  | -0.08 (-1%) (within spread) | +0.02 (+0%) (within spread) | -0.03 (-0%) (within spread)  |       0 |           0 |            0 |
| college-day | high    |   2 | field    |                12.73 |                   12.92 | +0.19 (+1%) (within spread)  | -0.01 (-0%) (within spread) | -0.07 (-0%) (within spread) | -0.05 (-1%) (within spread)  |       0 |           0 |            0 |
| college-day | high    |   2 | wide     |                11.95 |                   11.94 | -0.01 (-0%) (within spread)  | +0.14 (+1%) (within spread) | +0.01 (+0%) (within spread) | +0.03 (+0%) (within spread)  |       0 |           0 |            0 |
| college-day | low     |   1 | pressBox |                 4.17 |                    4.14 | -0.03 (-1%) (within spread)  | –                           | -0.07 (-3%) (within spread) | –                            |       0 |           0 |            0 |
| college-day | low     |   1 | field    |                 3.94 |                    4.00 | +0.06 (+2%) (within spread)  | –                           | +0.01 (+0%) (within spread) | –                            |       0 |           0 |            0 |
| college-day | low     |   1 | wide     |                 4.13 |                    4.20 | +0.07 (+2%) (within spread)  | –                           | +0.09 (+4%)                 | –                            |       0 |           0 |            0 |
| college-day | low     |   2 | pressBox |                 4.18 |                    4.17 | -0.01 (-0%) (within spread)  | –                           | +0.02 (+1%) (within spread) | –                            |       0 |           0 |            0 |
| college-day | low     |   2 | field    |                 3.97 |                    3.97 | +0.00 (+0%) (within spread)  | –                           | +0.03 (+1%) (within spread) | –                            |       0 |           0 |            0 |
| college-day | low     |   2 | wide     |                 4.12 |                    4.12 | +0.00 (+0%) (within spread)  | –                           | -0.02 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | high    |   1 | pressBox |                10.06 |                   10.02 | -0.04 (-0%) (within spread)  | +0.03 (+0%) (within spread) | -0.02 (-0%) (within spread) | -0.03 (-0%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | high    |   1 | field    |                10.88 |                   10.98 | +0.10 (+1%) (within spread)  | -0.06 (-1%) (within spread) | -0.02 (-0%) (within spread) | -0.02 (-0%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | high    |   1 | wide     |                 9.51 |                    9.54 | +0.03 (+0%) (within spread)  | +0.08 (+1%) (within spread) | +0.04 (+0%) (within spread) | +0.13 (+2%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | high    |   2 | pressBox |                18.55 |                   18.56 | +0.01 (+0%) (within spread)  | +0.11 (+1%) (within spread) | -0.04 (-0%) (within spread) | +0.15 (+1%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | high    |   2 | field    |                19.44 |                   19.85 | +0.41 (+2%) (within spread)  | +0.34 (+2%) (within spread) | +0.10 (+0%) (within spread) | +0.09 (+0%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | high    |   2 | wide     |                18.26 |                   18.32 | +0.06 (+0%) (within spread)  | +0.03 (+0%) (within spread) | +0.10 (+1%) (within spread) | +0.14 (+1%) (within spread)  |       0 |           0 |            0 |
| pro-dome    | low     |   1 | pressBox |                 6.31 |                    6.28 | -0.03 (-0%) (within spread)  | –                           | -0.01 (-0%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | low     |   1 | field    |                 6.24 |                    6.30 | +0.06 (+1%) (within spread)  | –                           | -0.04 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | low     |   1 | wide     |                 6.43 |                    6.33 | -0.10 (-2%) (within spread)  | –                           | -0.05 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | low     |   2 | pressBox |                 6.42 |                    6.30 | -0.12 (-2%) (within spread)  | –                           | -0.06 (-1%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | low     |   2 | field    |                 6.10 |                    6.01 | -0.09 (-1%) (within spread)  | –                           | +0.02 (+0%) (within spread) | –                            |       0 |           0 |            0 |
| pro-dome    | low     |   2 | wide     |                 6.56 |                    6.70 | +0.14 (+2%) (within spread)  | –                           | +0.08 (+2%) (within spread) | –                            |       0 |           0 |            0 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms         | Δ programs | Feature idle |
| ----------------------- | --------------------------- | --------------------------- | ---------: | ------------ |
| hs-night--high--dpr1    | -1.10 (-1%) (within spread) | -2.20 (-1%) (within spread) |         31 | ok           |
| hs-night--high--dpr2    | +1.50 (+1%) (within spread) | +2.60 (+2%) (within spread) |         31 | ok           |
| hs-night--low--dpr1     | +0.00 (+0%) (within spread) | +0.10 (+0%) (within spread) |         21 | ok           |
| hs-night--low--dpr2     | -0.60 (-0%) (within spread) | +0.00 (+0%) (within spread) |         21 | ok           |
| college-day--high--dpr1 | +0.30 (+0%) (within spread) | -88.10 (-35%)               |         21 | ok           |
| college-day--high--dpr2 | +0.30 (+0%) (within spread) | -90.80 (-36%)               |         21 | ok           |
| college-day--low--dpr1  | -2.10 (-1%) (within spread) | -42.30 (-22%)               |          1 | ok           |
| college-day--low--dpr2  | -2.30 (-2%) (within spread) | -46.20 (-23%)               |          1 | ok           |
| pro-dome--high--dpr1    | +4.40 (+3%) (within spread) | +4.10 (+2%) (within spread) |          0 | ok           |
| pro-dome--high--dpr2    | -1.00 (-1%) (within spread) | +2.10 (+1%) (within spread) |          0 | ok           |
| pro-dome--low--dpr1     | +0.20 (+0%) (within spread) | -82.50 (-35%)               |          0 | ok           |
| pro-dome--low--dpr2     | -2.80 (-2%) (within spread) | -80.70 (-35%)               |          0 | ok           |

## Feature tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against medium.

| Venue       | DPR | Camera   |      low |        medium |          high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ------------: | ------------: | --------------------: | ---------------------: |
| hs-night    |   1 | pressBox | 4.63 / – |   7.26 / 7.10 |   8.40 / 8.39 |                 -2.63 |                  +1.14 |
| hs-night    |   1 | field    | 4.73 / – |   8.13 / 8.14 |   9.69 / 9.45 |                 -3.40 |                  +1.56 |
| hs-night    |   1 | wide     | 4.75 / – |   6.69 / 6.75 |   8.51 / 8.05 |                 -1.94 |                  +1.82 |
| hs-night    |   2 | pressBox | 4.64 / – | 10.61 / 10.60 | 14.82 / 14.90 |                 -5.97 |                  +4.21 |
| hs-night    |   2 | field    | 4.38 / – | 11.86 / 12.04 | 15.87 / 15.85 |                 -7.48 |                  +4.01 |
| hs-night    |   2 | wide     | 4.56 / – | 10.68 / 10.56 | 14.73 / 14.29 |                 -6.12 |                  +4.05 |
| college-day |   1 | pressBox | 4.14 / – |   6.85 / 7.49 |   7.76 / 7.56 |                 -2.71 |                  +0.91 |
| college-day |   1 | field    | 4.00 / – |   7.87 / 8.58 |   8.03 / 8.84 |                 -3.87 |                  +0.16 |
| college-day |   1 | wide     | 4.20 / – |   6.58 / 7.15 |   6.84 / 7.54 |                 -2.38 |                  +0.26 |
| college-day |   2 | pressBox | 4.17 / – |  9.43 / 10.17 | 11.97 / 12.93 |                 -5.26 |                  +2.54 |
| college-day |   2 | field    | 3.97 / – | 10.77 / 11.37 | 12.92 / 13.63 |                 -6.80 |                  +2.15 |
| college-day |   2 | wide     | 4.12 / – |  9.59 / 10.15 | 11.94 / 12.78 |                 -5.47 |                  +2.35 |
| pro-dome    |   1 | pressBox | 6.28 / – | 10.27 / 10.24 | 10.02 / 10.12 |                 -3.99 |                  -0.25 |
| pro-dome    |   1 | field    | 6.30 / – | 11.08 / 11.10 | 10.98 / 10.85 |                 -4.78 |                  -0.10 |
| pro-dome    |   1 | wide     | 6.33 / – |   9.36 / 9.27 |   9.54 / 9.58 |                 -3.03 |                  +0.18 |
| pro-dome    |   2 | pressBox | 6.30 / – | 13.79 / 13.73 | 18.56 / 18.53 |                 -7.49 |                  +4.77 |
| pro-dome    |   2 | field    | 6.01 / – | 14.69 / 14.70 | 19.85 / 19.78 |                 -8.68 |                  +5.16 |
| pro-dome    |   2 | wide     | 6.70 / – | 13.14 / 13.15 | 18.32 / 18.30 |                 -6.44 |                  +5.18 |
