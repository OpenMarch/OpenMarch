# 3D View bench: feature 3d_quality-tiers-067e60d7

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/quality-tiers` at `067e60d75b` (uncommitted changes)
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.34, 7.82, 7.86 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T23:09:47.661Z, took 1117 s

**Warnings**

- load average 3.3 on 10 CPUs at start: other work may skew the numbers
- OpenMarch-3d-quality-tiers has uncommitted changes
- college-day--high--dpr1--pressBox still: rounds spread 16.21% (> 10%)
- college-day--high--dpr1--pressBox playing: rounds spread 21.22% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 22.15% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 14.12% (> 10%)
- college-day--high--dpr1--field still: rounds spread 14.76% (> 10%)
- college-day--high--dpr1--field playing: rounds spread 25.3% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 19.09% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 20.31% (> 10%)
- college-day--high--dpr1--wide still: rounds spread 16.02% (> 10%)
- college-day--high--dpr1--wide playing: rounds spread 17.67% (> 10%)
- college-day--high--dpr1--wide stillSynced: rounds spread 24.18% (> 10%)
- college-day--high--dpr1--wide playingSynced: rounds spread 16.38% (> 10%)
- college-day--medium--dpr1--pressBox still: rounds spread 14.71% (> 10%)
- college-day--medium--dpr1--pressBox playing: rounds spread 16.81% (> 10%)
- college-day--medium--dpr1--pressBox stillSynced: rounds spread 40.5% (> 10%)
- college-day--medium--dpr1--pressBox playingSynced: rounds spread 40.33% (> 10%)
- college-day--medium--dpr1--field still: rounds spread 12.26% (> 10%)
- college-day--medium--dpr1--field playing: rounds spread 22.8% (> 10%)
- college-day--medium--dpr1--field stillSynced: rounds spread 34.95% (> 10%)
- college-day--medium--dpr1--field playingSynced: rounds spread 35.29% (> 10%)
- college-day--medium--dpr1--wide still: rounds spread 17.38% (> 10%)
- college-day--medium--dpr1--wide playing: rounds spread 20.36% (> 10%)
- college-day--medium--dpr1--wide stillSynced: rounds spread 31.46% (> 10%)
- college-day--medium--dpr1--wide playingSynced: rounds spread 26.19% (> 10%)
- college-day--low--dpr1--pressBox still: rounds spread 19.31% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 26.7% (> 10%)
- college-day--low--dpr1--field still: rounds spread 15.71% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 29.56% (> 10%)
- college-day--low--dpr1--wide still: rounds spread 19.53% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 23.67% (> 10%)
- hs-night--high--dpr1--pressBox still: rounds spread 31.64% (> 10%)
- hs-night--high--dpr1--pressBox playing: rounds spread 32.1% (> 10%)
- hs-night--high--dpr1--pressBox stillSynced: rounds spread 27.41% (> 10%)
- hs-night--high--dpr1--pressBox playingSynced: rounds spread 27% (> 10%)
- hs-night--high--dpr1--field still: rounds spread 30.46% (> 10%)
- hs-night--high--dpr1--field playing: rounds spread 30.47% (> 10%)
- hs-night--high--dpr1--field stillSynced: rounds spread 29.37% (> 10%)
- hs-night--high--dpr1--field playingSynced: rounds spread 31.4% (> 10%)
- hs-night--high--dpr1--wide still: rounds spread 31.73% (> 10%)
- hs-night--high--dpr1--wide playing: rounds spread 30.57% (> 10%)
- hs-night--high--dpr1--wide stillSynced: rounds spread 28.36% (> 10%)
- hs-night--high--dpr1--wide playingSynced: rounds spread 28.27% (> 10%)
- hs-night--medium--dpr1--pressBox still: rounds spread 13.56% (> 10%)
- hs-night--medium--dpr1--pressBox playing: rounds spread 16.59% (> 10%)
- hs-night--medium--dpr1--pressBox stillSynced: rounds spread 20.92% (> 10%)
- hs-night--medium--dpr1--pressBox playingSynced: rounds spread 22.89% (> 10%)
- hs-night--medium--dpr1--field still: rounds spread 18.2% (> 10%)
- hs-night--medium--dpr1--field playing: rounds spread 17.34% (> 10%)
- hs-night--medium--dpr1--field stillSynced: rounds spread 24.43% (> 10%)
- hs-night--medium--dpr1--field playingSynced: rounds spread 26.43% (> 10%)
- hs-night--medium--dpr1--wide still: rounds spread 15.77% (> 10%)
- hs-night--medium--dpr1--wide playing: rounds spread 16.08% (> 10%)
- hs-night--medium--dpr1--wide stillSynced: rounds spread 20.39% (> 10%)
- hs-night--medium--dpr1--wide playingSynced: rounds spread 20.68% (> 10%)
- hs-night--low--dpr1--pressBox still: rounds spread 14.54% (> 10%)
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 28.4% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 23.78% (> 10%)
- hs-night--low--dpr1--wide still: rounds spread 14.87% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 24.53% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (above low only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back   | Still, synced          | Playing, back to back | Playing, synced        | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | --------------------- | ---------------------- | --------------------- | ---------------------- | -----: | ----: | --------: |
| college-day | high    |   1 | pressBox | 5.85 (5.57–6.52), 16% | 6.93 (6.79–8.32), 22%  | 4.68 (4.56–5.56), 21% | 7.54 (7.48–8.55), 14%  |   0.19 |    63 | 1,301,438 |
| college-day | high    |   1 | field    | 7.66 (7.62–8.75), 15% | 7.77 (7.42–8.90), 19%  | 5.76 (5.51–6.97), 25% | 8.48 (8.10–9.82), 20%  |   0.18 |    68 | 3,035,006 |
| college-day | high    |   1 | wide     | 5.70 (5.40–6.31), 16% | 7.03 (6.31–8.01), 24%  | 4.97 (4.30–5.18), 18% | 7.92 (7.00–8.30), 16%  |   0.20 |    63 | 1,301,438 |
| college-day | medium  |   1 | pressBox | 6.02 (5.51–6.39), 15% | 7.52 (6.34–9.39), 41%  | 5.25 (4.43–5.32), 17% | 8.32 (6.88–10.24), 40% |   0.20 |    63 | 1,301,438 |
| college-day | medium  |   1 | field    | 8.65 (7.62–8.68), 12% | 8.97 (7.44–10.57), 35% | 6.46 (5.45–6.92), 23% | 9.73 (7.98–11.42), 35% |   0.21 |    68 | 3,035,006 |
| college-day | medium  |   1 | wide     | 5.41 (5.40–6.34), 17% | 6.04 (6.02–7.92), 31%  | 4.22 (4.19–5.05), 20% | 6.58 (6.54–8.27), 26%  |   0.19 |    63 | 1,301,438 |
| college-day | low     |   1 | pressBox | 2.37 (2.35–2.80), 19% | 3.42 (3.38–4.29), 27%  | –                     | –                      |   0.12 |    45 |   798,028 |
| college-day | low     |   1 | field    | 2.26 (2.23–2.58), 16% | 3.23 (3.21–4.17), 30%  | –                     | –                      |   0.12 |    43 |   798,014 |
| college-day | low     |   1 | wide     | 2.37 (2.37–2.83), 20% | 3.62 (3.37–4.23), 24%  | –                     | –                      |   0.12 |    45 |   798,028 |
| hs-night    | high    |   1 | pressBox | 5.58 (5.50–7.27), 32% | 8.21 (8.18–10.43), 27% | 5.58 (5.50–7.29), 32% | 8.30 (8.02–10.26), 27% |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   1 | field    | 6.22 (6.12–8.02), 30% | 9.20 (9.16–11.86), 29% | 6.19 (6.12–8.01), 30% | 9.20 (9.11–12.00), 31% |   0.27 |    86 | 2,856,686 |
| hs-night    | high    |   1 | wide     | 5.31 (5.24–6.93), 32% | 7.73 (7.68–9.87), 28%  | 5.28 (5.27–6.88), 31% | 7.73 (7.69–9.87), 28%  |   0.27 |    84 | 1,123,200 |
| hs-night    | medium  |   1 | pressBox | 5.95 (5.88–6.69), 14% | 7.28 (6.97–8.49), 21%  | 5.93 (5.84–6.82), 17% | 7.10 (6.93–8.55), 23%  |   0.25 |    73 | 1,123,152 |
| hs-night    | medium  |   1 | field    | 7.13 (7.12–8.42), 18% | 8.17 (8.04–10.04), 24% | 7.08 (6.98–8.21), 17% | 8.06 (7.87–10.00), 26% |   0.22 |    76 | 2,856,676 |
| hs-night    | medium  |   1 | wide     | 5.35 (5.33–6.17), 16% | 7.09 (6.79–8.23), 20%  | 5.34 (5.29–6.15), 16% | 7.01 (6.81–8.26), 21%  |   0.25 |    74 | 1,123,190 |
| hs-night    | low     |   1 | pressBox | 3.34 (3.32–3.81), 15% | 4.75 (4.32–5.67), 28%  | –                     | –                      |   0.14 |    46 |   725,338 |
| hs-night    | low     |   1 | field    | 3.10 (3.08–3.22), 5%  | 4.58 (4.31–5.40), 24%  | –                     | –                      |   0.13 |    42 |   725,280 |
| hs-night    | low     |   1 | wide     | 3.36 (3.26–3.76), 15% | 4.81 (4.34–5.52), 25%  | –                     | –                      |   0.14 |    46 |   725,374 |

## Tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against medium.

| Venue       | DPR | Camera   |      low |      medium |        high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ----------: | ----------: | --------------------: | ---------------------: |
| college-day |   1 | pressBox | 3.42 / – | 7.52 / 8.32 | 6.93 / 7.54 |                 -4.10 |                  -0.59 |
| college-day |   1 | field    | 3.23 / – | 8.97 / 9.73 | 7.77 / 8.48 |                 -5.74 |                  -1.20 |
| college-day |   1 | wide     | 3.62 / – | 6.04 / 6.58 | 7.03 / 7.92 |                 -2.42 |                  +0.99 |
| hs-night    |   1 | pressBox | 4.75 / – | 7.28 / 7.10 | 8.21 / 8.30 |                 -2.53 |                  +0.93 |
| hs-night    |   1 | field    | 4.58 / – | 8.17 / 8.06 | 9.20 / 9.20 |                 -3.59 |                  +1.03 |
| hs-night    |   1 | wide     | 4.81 / – | 7.09 / 7.01 | 7.73 / 7.73 |                 -2.28 |                  +0.64 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| college-day | high    |   1 |         92 |       29 |      100 |      326.9 |               3 |        27 |      71.1 |                     87 |
| college-day | medium  |   1 |         92 |       29 |      100 |      279.8 |               3 |        27 |      71.1 |                     87 |
| college-day | low     |   1 |         51 |       26 |       43 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| hs-night    | high    |   1 |        101 |       45 |      129 |      312.8 |            97.8 |      21.8 |      71.1 |                     83 |
| hs-night    | medium  |   1 |        100 |       34 |      125 |      278.6 |               3 |      21.8 |      71.1 |                     73 |
| hs-night    | low     |   1 |         52 |       28 |       64 |      206.7 |               3 |       5.4 |      71.1 |                     46 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| college-day--high--dpr1   | 1757.50 (1646.50–1923.80) | 148.70 (145.60–162.50) | 163.10 (157.70–180.60) |      100 | 0, 0, 0    |
| college-day--medium--dpr1 | 1707.10 (1604.30–1802.40) | 150.70 (146.30–155.60) | 163.60 (158.00–169.70) |      100 | 0, 0, 0    |
| college-day--low--dpr1    | 1239.50 (1186.00–1266.70) | 133.80 (130.60–137.10) | 140.60 (137.60–144.00) |       43 | 0, 0, 0    |
| hs-night--high--dpr1      | 2124.30 (2002.20–2399.60) | 148.60 (142.60–149.60) | 160.90 (153.70–163.20) |      129 | 0, 0, 0    |
| hs-night--medium--dpr1    | 2052.80 (2049.60–2138.80) | 150.10 (145.00–152.50) | 162.50 (157.30–166.30) |      125 | 0, 0, 0    |
| hs-night--low--dpr1       | 1322.10 (1310.80–1356.80) | 139.10 (138.20–141.90) | 146.20 (145.90–149.50) |       64 | 0, 0, 0    |
