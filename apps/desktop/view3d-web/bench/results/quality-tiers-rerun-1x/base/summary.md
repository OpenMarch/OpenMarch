# 3D View bench: base 3d_lighting-pass-55796df3

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/lighting-pass` at `55796df3b9`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.34, 7.82, 7.86 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T23:09:47.661Z, took 1114 s

**Warnings**

- load average 3.3 on 10 CPUs at start: other work may skew the numbers
- OpenMarch-3d-quality-tiers has uncommitted changes
- college-day--high--dpr1--pressBox still: rounds spread 16.53% (> 10%)
- college-day--high--dpr1--pressBox playing: rounds spread 28.14% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 37.36% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 44.95% (> 10%)
- college-day--high--dpr1--field playing: rounds spread 25.98% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 32.02% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 34.68% (> 10%)
- college-day--high--dpr1--wide stillSynced: rounds spread 15.61% (> 10%)
- college-day--high--dpr1--wide playingSynced: rounds spread 17.15% (> 10%)
- college-day--low--dpr1--pressBox still: rounds spread 15.89% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 21.67% (> 10%)
- college-day--low--dpr1--field still: rounds spread 15.85% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 24.48% (> 10%)
- college-day--low--dpr1--wide still: rounds spread 15.83% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 19.91% (> 10%)
- hs-night--high--dpr1--pressBox still: rounds spread 17.52% (> 10%)
- hs-night--high--dpr1--pressBox playing: rounds spread 17.48% (> 10%)
- hs-night--high--dpr1--pressBox stillSynced: rounds spread 26.76% (> 10%)
- hs-night--high--dpr1--pressBox playingSynced: rounds spread 22.64% (> 10%)
- hs-night--high--dpr1--field still: rounds spread 27.62% (> 10%)
- hs-night--high--dpr1--field playing: rounds spread 26.81% (> 10%)
- hs-night--high--dpr1--field stillSynced: rounds spread 35.86% (> 10%)
- hs-night--high--dpr1--field playingSynced: rounds spread 36.03% (> 10%)
- hs-night--high--dpr1--wide still: rounds spread 43.29% (> 10%)
- hs-night--high--dpr1--wide playing: rounds spread 39.61% (> 10%)
- hs-night--high--dpr1--wide stillSynced: rounds spread 53.92% (> 10%)
- hs-night--high--dpr1--wide playingSynced: rounds spread 54.19% (> 10%)
- hs-night--low--dpr1--pressBox still: rounds spread 25.47% (> 10%)
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 52.29% (> 10%)
- hs-night--low--dpr1--field still: rounds spread 14.05% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 26.35% (> 10%)
- hs-night--low--dpr1--wide still: rounds spread 13.73% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 19.01% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (above low only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back   | Still, synced           | Playing, back to back | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | --------------------- | ----------------------- | --------------------- | ----------------------- | -----: | ----: | --------: |
| college-day | high    |   1 | pressBox | 5.57 (5.50–6.42), 17% | 6.83 (6.32–8.87), 37%   | 4.55 (4.51–5.79), 28% | 7.51 (6.96–10.34), 45%  |   0.20 |    63 | 1,301,438 |
| college-day | high    |   1 | field    | 7.67 (7.64–8.34), 9%  | 8.06 (7.41–9.99), 32%   | 5.59 (5.50–6.95), 26% | 8.85 (8.08–11.15), 35%  |   0.19 |    68 | 3,035,006 |
| college-day | high    |   1 | wide     | 5.44 (5.41–5.76), 6%  | 6.00 (5.96–6.89), 16%   | 4.31 (4.30–4.61), 7%  | 6.84 (6.67–7.84), 17%   |   0.18 |    63 | 1,301,438 |
| college-day | low     |   1 | pressBox | 2.35 (2.35–2.72), 16% | 3.38 (3.33–4.06), 22%   | –                     | –                       |   0.11 |    45 |   798,028 |
| college-day | low     |   1 | field    | 2.22 (2.21–2.56), 16% | 3.24 (3.17–3.97), 24%   | –                     | –                       |   0.11 |    43 |   798,014 |
| college-day | low     |   1 | wide     | 2.43 (2.39–2.77), 16% | 3.87 (3.38–4.15), 20%   | –                     | –                       |   0.12 |    45 |   798,028 |
| hs-night    | high    |   1 | pressBox | 6.12 (5.58–6.65), 18% | 8.68 (8.21–10.53), 27%  | 6.08 (5.58–6.64), 17% | 8.85 (8.21–10.22), 23%  |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   1 | field    | 7.83 (6.22–8.38), 28% | 11.15 (9.26–13.26), 36% | 7.81 (6.20–8.29), 27% | 11.06 (9.24–13.22), 36% |   0.27 |    86 | 2,856,686 |
| hs-night    | high    |   1 | wide     | 7.00 (5.27–8.30), 43% | 9.88 (7.74–13.07), 54%  | 6.95 (5.27–8.02), 40% | 9.97 (7.75–13.16), 54%  |   0.29 |    84 | 1,123,200 |
| hs-night    | low     |   1 | pressBox | 3.79 (3.33–4.29), 25% | 5.60 (4.34–7.27), 52%   | –                     | –                       |   0.15 |    46 |   725,338 |
| hs-night    | low     |   1 | field    | 3.17 (3.10–3.54), 14% | 4.77 (4.22–5.48), 26%   | –                     | –                       |   0.13 |    42 |   725,280 |
| hs-night    | low     |   1 | wide     | 3.72 (3.24–3.75), 14% | 5.58 (4.70–5.76), 19%   | –                     | –                       |   0.14 |    46 |   725,374 |

## Tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against low.

| Venue       | DPR | Camera   |      low |          high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ------------: | --------------------: | ---------------------: |
| college-day |   1 | pressBox | 3.38 / – |   6.83 / 7.51 |                     – |                      – |
| college-day |   1 | field    | 3.24 / – |   8.06 / 8.85 |                     – |                      – |
| college-day |   1 | wide     | 3.87 / – |   6.00 / 6.84 |                     – |                      – |
| hs-night    |   1 | pressBox | 5.60 / – |   8.68 / 8.85 |                     – |                      – |
| hs-night    |   1 | field    | 4.77 / – | 11.15 / 11.06 |                     – |                      – |
| hs-night    |   1 | wide     | 5.58 / – |   9.88 / 9.97 |                     – |                      – |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| college-day | high    |   1 |         92 |       29 |       79 |      326.9 |               3 |        27 |      71.1 |                     87 |
| college-day | low     |   1 |         51 |       26 |       42 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| hs-night    | high    |   1 |        101 |       45 |       98 |      312.8 |            97.8 |      21.8 |      71.1 |                     83 |
| hs-night    | low     |   1 |         52 |       28 |       43 |      206.7 |               3 |       5.4 |      71.1 |                     46 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| college-day--high--dpr1 | 1713.30 (1609.10–1794.10) | 150.00 (141.60–156.30) | 252.40 (242.40–266.90) |       79 | 0, 0, 0    |
| college-day--low--dpr1  | 1212.20 (1178.80–1253.80) | 139.20 (133.50–139.80) | 188.70 (183.50–194.70) |       42 | 0, 0, 0    |
| hs-night--high--dpr1    | 2119.70 (2018.00–2155.90) | 146.80 (140.60–147.00) | 158.00 (153.60–159.20) |       98 | 0, 0, 0    |
| hs-night--low--dpr1     | 1328.20 (1305.10–1351.80) | 139.20 (137.00–142.00) | 145.70 (143.80–149.70) |       43 | 0, 0, 0    |
