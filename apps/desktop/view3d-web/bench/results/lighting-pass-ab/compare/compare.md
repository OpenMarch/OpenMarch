# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_lighting-pass-0ca1f4e6

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T19:50:48.891Z)
- Feature: `3d/lighting-pass` `0ca1f4e677` (2026-11-29T19:50:48.891Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue       | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced               | Δ playing synced             | Δ still back to back        | Δ playing back to back       | Δ draws | Δ triangles | Δ texture MB |
| ----------- | ------- | --: | -------- | -------------------: | ----------------------: | ---------------------------- | ---------------------------- | --------------------------- | ---------------------------- | ------: | ----------: | -----------: |
| hs-night    | high    |   1 | pressBox |                 6.71 |                    8.20 | +1.49 (+22%)                 | +1.43 (+21%)                 | -0.10 (-2%) (within spread) | -0.07 (-1%) (within spread)  |      14 |      -3,982 |         37.3 |
| hs-night    | high    |   1 | field    |                 7.64 |                    9.24 | +1.60 (+21%)                 | +1.34 (+17%)                 | -0.62 (-9%)                 | -0.64 (-9%)                  |      13 |      -3,984 |         37.3 |
| hs-night    | high    |   1 | wide     |                 6.09 |                    7.96 | +1.87 (+31%)                 | +1.81 (+30%)                 | +0.25 (+5%)                 | +0.27 (+5%)                  |      14 |      -3,982 |         37.3 |
| hs-night    | high    |   2 | pressBox |                14.62 |                   14.12 | -0.50 (-3%) (within spread)  | -0.55 (-4%) (within spread)  | -2.99 (-22%)                | -3.02 (-22%)                 |      14 |      -3,982 |        108.4 |
| hs-night    | high    |   2 | field    |                15.71 |                   15.88 | +0.17 (+1%) (within spread)  | -0.01 (-0%) (within spread)  | -3.63 (-24%)                | -3.61 (-24%)                 |      13 |      -3,984 |        108.4 |
| hs-night    | high    |   2 | wide     |                14.18 |                   14.67 | +0.49 (+3%) (within spread)  | +0.30 (+2%) (within spread)  | -2.63 (-20%)                | -2.67 (-20%)                 |      14 |      -3,982 |        108.4 |
| hs-night    | low     |   1 | pressBox |                 4.40 |                    4.36 | -0.04 (-1%) (within spread)  | –                            | +0.26 (+8%)                 | –                            |       4 |      -3,992 |            3 |
| hs-night    | low     |   1 | field    |                 4.67 |                    4.16 | -0.51 (-11%) (within spread) | –                            | +0.18 (+6%)                 | –                            |       3 |      -3,994 |            3 |
| hs-night    | low     |   1 | wide     |                 4.71 |                    4.32 | -0.39 (-8%) (within spread)  | –                            | +0.30 (+10%)                | –                            |       4 |      -3,992 |            3 |
| hs-night    | low     |   2 | pressBox |                 4.57 |                    4.93 | +0.36 (+8%) (within spread)  | –                            | +0.27 (+9%)                 | –                            |       4 |      -3,992 |            3 |
| hs-night    | low     |   2 | field    |                 4.49 |                    4.74 | +0.25 (+6%) (within spread)  | –                            | +0.18 (+6%)                 | –                            |       3 |      -3,994 |            3 |
| hs-night    | low     |   2 | wide     |                 4.41 |                    5.00 | +0.59 (+13%) (within spread) | –                            | +0.32 (+11%)                | –                            |       4 |      -3,992 |            3 |
| college-day | high    |   1 | pressBox |                 6.84 |                    6.96 | +0.12 (+2%) (within spread)  | +0.62 (+9%) (within spread)  | +0.14 (+3%) (within spread) | +0.63 (+16%)                 |       1 |      -6,502 |         49.8 |
| college-day | high    |   1 | field    |                 7.93 |                    8.08 | +0.15 (+2%) (within spread)  | +0.78 (+10%) (within spread) | +0.20 (+3%)                 | +0.61 (+12%)                 |       1 |      -6,502 |         49.8 |
| college-day | high    |   1 | wide     |                 6.63 |                    6.70 | +0.07 (+1%) (within spread)  | +0.61 (+9%) (within spread)  | +0.26 (+5%)                 | +0.63 (+17%)                 |       1 |      -6,502 |         49.8 |
| college-day | high    |   2 | pressBox |                12.12 |                   12.60 | +0.48 (+4%) (within spread)  | +0.96 (+8%) (within spread)  | +0.49 (+4%)                 | +1.18 (+14%)                 |       1 |      -6,502 |         49.8 |
| college-day | high    |   2 | field    |                12.99 |                   13.39 | +0.40 (+3%) (within spread)  | +0.96 (+7%) (within spread)  | +0.58 (+4%)                 | +1.03 (+12%) (within spread) |       1 |      -6,502 |         49.8 |
| college-day | high    |   2 | wide     |                11.80 |                   12.47 | +0.67 (+6%) (within spread)  | +1.20 (+10%) (within spread) | +0.65 (+5%) (within spread) | +1.34 (+16%)                 |       1 |      -6,502 |         49.8 |
| college-day | low     |   1 | pressBox |                 3.89 |                    4.15 | +0.26 (+7%) (within spread)  | –                            | +0.21 (+10%)                | –                            |       1 |      -5,902 |            3 |
| college-day | low     |   1 | field    |                 3.74 |                    3.93 | +0.19 (+5%) (within spread)  | –                            | +0.16 (+8%)                 | –                            |       1 |      -5,902 |            3 |
| college-day | low     |   1 | wide     |                 3.88 |                    3.76 | -0.12 (-3%) (within spread)  | –                            | +0.22 (+10%)                | –                            |       1 |      -5,902 |            3 |
| college-day | low     |   2 | pressBox |                 3.91 |                    4.05 | +0.14 (+4%) (within spread)  | –                            | +0.17 (+8%) (within spread) | –                            |       1 |      -5,902 |            3 |
| college-day | low     |   2 | field    |                 3.47 |                    3.89 | +0.42 (+12%) (within spread) | –                            | +0.16 (+8%)                 | –                            |       1 |      -5,902 |            3 |
| college-day | low     |   2 | wide     |                 3.84 |                    3.99 | +0.15 (+4%) (within spread)  | –                            | +0.23 (+11%)                | –                            |       1 |      -5,902 |            3 |
| pro-dome    | high    |   1 | pressBox |                 9.29 |                   10.01 | +0.72 (+8%)                  | +0.64 (+7%) (within spread)  | +0.46 (+6%)                 | +0.44 (+6%)                  |       1 |      -3,608 |            3 |
| pro-dome    | high    |   1 | field    |                10.16 |                   10.84 | +0.68 (+7%) (within spread)  | +0.71 (+7%) (within spread)  | +0.57 (+6%)                 | +0.57 (+6%)                  |       1 |      -3,608 |            3 |
| pro-dome    | high    |   1 | wide     |                 8.89 |                    9.41 | +0.52 (+6%) (within spread)  | +0.56 (+6%) (within spread)  | +0.51 (+7%)                 | +0.51 (+7%)                  |       1 |      -3,608 |            3 |
| pro-dome    | high    |   2 | pressBox |                17.33 |                   18.17 | +0.84 (+5%) (within spread)  | +0.83 (+5%) (within spread)  | +0.84 (+5%)                 | +0.84 (+5%)                  |       1 |      -3,608 |            3 |
| pro-dome    | high    |   2 | field    |                18.13 |                   18.78 | +0.65 (+4%) (within spread)  | +0.61 (+3%) (within spread)  | +1.19 (+6%)                 | +1.10 (+6%)                  |       1 |      -3,608 |            3 |
| pro-dome    | high    |   2 | wide     |                16.39 |                   17.69 | +1.30 (+8%)                  | +1.35 (+8%)                  | +1.05 (+6%)                 | +1.06 (+6%)                  |       1 |      -3,608 |            3 |
| pro-dome    | low     |   1 | pressBox |                 5.77 |                    5.82 | +0.05 (+1%) (within spread)  | –                            | +0.38 (+8%)                 | –                            |       1 |      -3,608 |          3.1 |
| pro-dome    | low     |   1 | field    |                 5.56 |                    5.49 | -0.07 (-1%) (within spread)  | –                            | +0.38 (+9%)                 | –                            |       1 |      -3,608 |          3.1 |
| pro-dome    | low     |   1 | wide     |                 5.80 |                    5.96 | +0.16 (+3%) (within spread)  | –                            | +0.56 (+12%)                | –                            |       1 |      -3,608 |          3.1 |
| pro-dome    | low     |   2 | pressBox |                 5.84 |                    6.49 | +0.65 (+11%) (within spread) | –                            | +0.40 (+9%) (within spread) | –                            |       1 |      -3,608 |          3.1 |
| pro-dome    | low     |   2 | field    |                 5.48 |                    6.08 | +0.60 (+11%) (within spread) | –                            | +0.39 (+9%) (within spread) | –                            |       1 |      -3,608 |          3.1 |
| pro-dome    | low     |   2 | wide     |                 5.97 |                    6.57 | +0.60 (+10%) (within spread) | –                            | +0.44 (+10%)                | –                            |       1 |      -3,608 |          3.1 |

| Venue, quality, DPR     | Δ first frame ms              | Δ compile frames ms           | Δ programs | Feature idle |
| ----------------------- | ----------------------------- | ----------------------------- | ---------: | ------------ |
| hs-night--high--dpr1    | +1.00 (+1%) (within spread)   | -110.90 (-42%)                |         13 | ok           |
| hs-night--high--dpr2    | +8.70 (+6%) (within spread)   | -95.60 (-36%) (within spread) |         13 | ok           |
| hs-night--low--dpr1     | +13.60 (+10%) (within spread) | +15.40 (+11%) (within spread) |          8 | ok           |
| hs-night--low--dpr2     | +8.00 (+6%) (within spread)   | +9.30 (+6%) (within spread)   |          8 | ok           |
| college-day--high--dpr1 | +3.90 (+3%) (within spread)   | -5.20 (-2%) (within spread)   |          9 | ok           |
| college-day--high--dpr2 | +4.10 (+3%) (within spread)   | +8.70 (+3%) (within spread)   |          9 | ok           |
| college-day--low--dpr1  | +0.00 (+0%) (within spread)   | +12.80 (+7%) (within spread)  |          5 | ok           |
| college-day--low--dpr2  | -0.80 (-1%) (within spread)   | +4.30 (+2%) (within spread)   |          5 | ok           |
| pro-dome--high--dpr1    | -7.70 (-5%) (within spread)   | -115.90 (-40%)                |          3 | ok           |
| pro-dome--high--dpr2    | +2.40 (+2%) (within spread)   | -152.70 (-46%)                |          3 | ok           |
| pro-dome--low--dpr1     | +0.20 (+0%) (within spread)   | +6.50 (+3%) (within spread)   |          3 | ok           |
| pro-dome--low--dpr2     | +4.40 (+3%) (within spread)   | +5.30 (+2%) (within spread)   |          3 | ok           |
