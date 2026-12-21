# 3D View bench: base 3d_lighting-pass-55796df3 vs feature 3d_quality-tiers-067e60d7

- Base: `3d/lighting-pass` `55796df3b9` (2026-11-29T23:09:47.661Z)
- Feature: `3d/quality-tiers` `067e60d75b` (2026-11-29T23:09:47.661Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced               | Δ playing synced             | Δ still back to back         | Δ playing back to back       | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | ---------------------------- | ---------------------------- | ---------------------------- | ---------------------------- | ------: | ----------: | -----------: |
| college-day | high    |   1 | pressBox |                 6.83 |                    6.93 | +0.10 (+1%) (within spread)  | +0.03 (+0%) (within spread)  | +0.28 (+5%) (within spread)  | +0.13 (+3%) (within spread)  |       0 |           0 |            0 |
| college-day | high    |   1 | field    |                 8.06 |                    7.77 | -0.29 (-4%) (within spread)  | -0.37 (-4%) (within spread)  | -0.01 (-0%) (within spread)  | +0.17 (+3%) (within spread)  |       0 |           0 |            0 |
| college-day | high    |   1 | wide     |                 6.00 |                    7.03 | +1.03 (+17%) (within spread) | +1.08 (+16%) (within spread) | +0.26 (+5%) (within spread)  | +0.66 (+15%) (within spread) |       0 |           0 |            0 |
| college-day | low     |   1 | pressBox |                 3.38 |                    3.42 | +0.04 (+1%) (within spread)  | –                            | +0.02 (+1%) (within spread)  | –                            |       0 |           0 |            0 |
| college-day | low     |   1 | field    |                 3.24 |                    3.23 | -0.01 (-0%) (within spread)  | –                            | +0.04 (+2%) (within spread)  | –                            |       0 |           0 |            0 |
| college-day | low     |   1 | wide     |                 3.87 |                    3.62 | -0.25 (-6%) (within spread)  | –                            | -0.06 (-2%) (within spread)  | –                            |       0 |           0 |            0 |
| hs-night    | high    |   1 | pressBox |                 8.68 |                    8.21 | -0.47 (-5%) (within spread)  | -0.55 (-6%) (within spread)  | -0.54 (-9%) (within spread)  | -0.50 (-8%) (within spread)  |       0 |           0 |            0 |
| hs-night    | high    |   1 | field    |                11.15 |                    9.20 | -1.95 (-17%) (within spread) | -1.86 (-17%) (within spread) | -1.61 (-21%) (within spread) | -1.62 (-21%) (within spread) |       0 |           0 |            0 |
| hs-night    | high    |   1 | wide     |                 9.88 |                    7.73 | -2.15 (-22%) (within spread) | -2.24 (-22%) (within spread) | -1.69 (-24%) (within spread) | -1.67 (-24%) (within spread) |       0 |           0 |            0 |
| hs-night    | low     |   1 | pressBox |                 5.60 |                    4.75 | -0.85 (-15%) (within spread) | –                            | -0.45 (-12%) (within spread) | –                            |       0 |           0 |            0 |
| hs-night    | low     |   1 | field    |                 4.77 |                    4.58 | -0.19 (-4%) (within spread)  | –                            | -0.07 (-2%) (within spread)  | –                            |       0 |           0 |            0 |
| hs-night    | low     |   1 | wide     |                 5.58 |                    4.81 | -0.77 (-14%) (within spread) | –                            | -0.36 (-10%) (within spread) | –                            |       0 |           0 |            0 |

| Venue, quality, DPR     | Δ first frame ms            | Δ compile frames ms         | Δ programs | Feature idle |
| ----------------------- | --------------------------- | --------------------------- | ---------: | ------------ |
| college-day--high--dpr1 | -1.30 (-1%) (within spread) | -89.30 (-35%)               |         21 | ok           |
| college-day--low--dpr1  | -5.40 (-4%) (within spread) | -48.10 (-25%)               |          1 | ok           |
| hs-night--high--dpr1    | +1.80 (+1%) (within spread) | +2.90 (+2%) (within spread) |         31 | ok           |
| hs-night--low--dpr1     | -0.10 (-0%) (within spread) | +0.50 (+0%) (within spread) |         21 | ok           |

## Feature tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against medium.

| Venue       | DPR | Camera   |      low |      medium |        high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ----------: | ----------: | --------------------: | ---------------------: |
| college-day |   1 | pressBox | 3.42 / – | 7.52 / 8.32 | 6.93 / 7.54 |                 -4.10 |                  -0.59 |
| college-day |   1 | field    | 3.23 / – | 8.97 / 9.73 | 7.77 / 8.48 |                 -5.74 |                  -1.20 |
| college-day |   1 | wide     | 3.62 / – | 6.04 / 6.58 | 7.03 / 7.92 |                 -2.42 |                  +0.99 |
| hs-night    |   1 | pressBox | 4.75 / – | 7.28 / 7.10 | 8.21 / 8.30 |                 -2.53 |                  +0.93 |
| hs-night    |   1 | field    | 4.58 / – | 8.17 / 8.06 | 9.20 / 9.20 |                 -3.59 |                  +1.03 |
| hs-night    |   1 | wide     | 4.81 / – | 7.09 / 7.01 | 7.73 / 7.73 |                 -2.28 |                  +0.64 |
