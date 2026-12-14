# 3D View bench: base 3d_perf-harness-67ab4571 vs feature 3d_night-lights-dadb7c7e

- Base: `3d/perf-harness` `67ab4571d6` (2026-11-29T08:17:18.133Z)
- Feature: `3d/night-lights` `dadb7c7e68` (2026-11-29T08:17:18.133Z)
- Machine: Apple M1 Pro, 14-core GPU; ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)

Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). "Within spread" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.

| Venue         | Quality | DPR | Camera   | Base still synced ms | Feature still synced ms | Δ still synced | Δ playing synced            | Δ still back to back        | Δ playing back to back      | Δ draws | Δ triangles | Δ texture MB |
| ------------- | ------- | --: | -------- | -------------------: | ----------------------: | -------------- | --------------------------- | --------------------------- | --------------------------- | ------: | ----------: | -----------: |
| hs-night      | high    |   1 | pressBox |                 6.64 |                    7.98 | +1.34 (+20%)   | +1.36 (+21%)                | -0.28 (-5%)                 | -0.27 (-5%)                 |      13 |          22 |         34.6 |
| hs-night      | high    |   1 | field    |                 7.56 |                    8.82 | +1.26 (+17%)   | +1.27 (+17%)                | -0.82 (-12%)                | -0.84 (-12%)                |      12 |          20 |         34.6 |
| hs-night      | high    |   1 | wide     |                 6.05 |                    7.44 | +1.39 (+23%)   | +1.35 (+22%)                | +0.06 (+1%) (within spread) | +0.07 (+1%) (within spread) |      13 |          22 |         34.6 |
| hs-night      | high    |   2 | pressBox |                13.99 |                   13.51 | -0.48 (-3%)    | -0.54 (-4%)                 | -3.54 (-26%)                | -3.61 (-26%)                |      13 |          22 |        105.8 |
| hs-night      | high    |   2 | field    |                15.46 |                   14.54 | -0.92 (-6%)    | -0.69 (-5%)                 | -4.25 (-28%)                | -4.22 (-28%)                |      12 |          20 |        105.8 |
| hs-night      | high    |   2 | wide     |                13.69 |                   13.26 | -0.43 (-3%)    | -0.34 (-2%) (within spread) | -3.28 (-25%)                | -3.31 (-25%)                |      13 |          22 |        105.8 |
| college-night | high    |   1 | pressBox |                 7.25 |                    8.53 | +1.28 (+18%)   | +1.30 (+18%)                | -0.62 (-10%)                | -0.62 (-10%)                |      11 |          58 |         34.2 |
| college-night | high    |   1 | field    |                 8.28 |                    9.49 | +1.21 (+15%)   | +1.25 (+15%)                | -1.41 (-18%)                | -1.40 (-18%)                |      11 |          58 |         34.2 |
| college-night | high    |   1 | wide     |                 6.74 |                    8.09 | +1.35 (+20%)   | +1.36 (+20%)                | -0.48 (-8%)                 | -0.49 (-8%)                 |      11 |          58 |         34.2 |
| college-night | high    |   2 | pressBox |                14.36 |                   13.71 | -0.65 (-5%)    | -0.65 (-5%)                 | -4.44 (-30%)                | -4.44 (-30%)                |      11 |          58 |        105.4 |
| college-night | high    |   2 | field    |                15.22 |                   14.57 | -0.65 (-4%)    | -0.62 (-4%)                 | -5.54 (-34%)                | -5.58 (-34%)                |      11 |          58 |        105.4 |
| college-night | high    |   2 | wide     |                13.82 |                   13.11 | -0.71 (-5%)    | -0.55 (-4%)                 | -4.38 (-31%)                | -4.39 (-31%)                |      11 |          58 |        105.4 |

| Venue, quality, DPR       | Δ first frame ms            | Δ compile frames ms            | Δ programs | Feature idle |
| ------------------------- | --------------------------- | ------------------------------ | ---------: | ------------ |
| hs-night--high--dpr1      | -2.40 (-2%) (within spread) | -105.90 (-41%)                 |         10 | ok           |
| hs-night--high--dpr2      | -1.70 (-1%) (within spread) | -111.90 (-42%) (within spread) |         10 | ok           |
| college-night--high--dpr1 | -0.30 (-0%) (within spread) | -74.90 (-33%)                  |          7 | ok           |
| college-night--high--dpr2 | -3.30 (-2%)                 | -83.10 (-36%)                  |          7 | ok           |
