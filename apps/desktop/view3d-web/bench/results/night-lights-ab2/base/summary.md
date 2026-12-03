# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.94, 1.65, 1.53 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T08:17:18.133Z, took 1223 s

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue         | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ------------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night      | high    |   1 | pressBox | 5.63 (5.62–5.65), 0%    | 6.64 (6.60–6.65), 1%    | 5.62 (5.61–5.63), 0%    | 6.59 (6.58–6.61), 0%    |   0.21 |    69 | 1,127,144 |
| hs-night      | high    |   1 | field    | 6.79 (6.77–6.79), 0%    | 7.56 (7.55–7.56), 0%    | 6.80 (6.78–6.81), 0%    | 7.56 (7.54–7.61), 1%    |   0.20 |    73 | 2,860,670 |
| hs-night      | high    |   1 | wide     | 4.99 (4.98–5.00), 0%    | 6.05 (6.01–6.08), 1%    | 4.98 (4.98–4.99), 0%    | 6.02 (5.98–6.03), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night      | high    |   2 | pressBox | 13.60 (13.57–13.64), 1% | 13.99 (13.96–14.03), 1% | 13.66 (13.57–13.70), 1% | 14.00 (13.97–14.02), 0% |   0.21 |    69 | 1,127,144 |
| hs-night      | high    |   2 | field    | 15.17 (15.16–15.18), 0% | 15.46 (15.27–15.51), 2% | 15.14 (15.13–15.14), 0% | 15.24 (15.23–15.44), 1% |   0.21 |    73 | 2,860,670 |
| hs-night      | high    |   2 | wide     | 13.33 (13.30–13.37), 1% | 13.69 (13.63–13.80), 1% | 13.35 (13.33–13.40), 1% | 13.62 (13.61–13.73), 1% |   0.21 |    70 | 1,127,182 |
| college-night | high    |   1 | pressBox | 6.33 (6.32–6.35), 0%    | 7.25 (7.23–7.42), 3%    | 6.33 (6.32–6.34), 0%    | 7.23 (7.22–7.44), 3%    |   0.18 |    62 | 1,307,940 |
| college-night | high    |   1 | field    | 7.68 (7.66–7.71), 1%    | 8.28 (8.28–8.31), 0%    | 7.67 (7.67–7.68), 0%    | 8.24 (8.24–8.25), 0%    |   0.16 |    67 | 3,041,508 |
| college-night | high    |   1 | wide     | 6.00 (5.99–6.03), 1%    | 6.74 (6.70–7.09), 6%    | 6.00 (5.99–6.03), 1%    | 6.73 (6.68–6.99), 5%    |   0.17 |    62 | 1,307,940 |
| college-night | high    |   2 | pressBox | 14.56 (14.56–14.57), 0% | 14.36 (14.32–14.36), 0% | 14.56 (14.54–14.58), 0% | 14.35 (14.33–14.43), 1% |   0.17 |    62 | 1,307,940 |
| college-night | high    |   2 | field    | 16.14 (16.12–16.18), 0% | 15.22 (15.22–15.23), 0% | 16.18 (16.15–16.24), 1% | 15.16 (15.15–15.18), 0% |   0.17 |    67 | 3,041,508 |
| college-night | high    |   2 | wide     | 14.21 (14.21–14.24), 0% | 13.82 (13.74–14.04), 2% | 14.22 (14.20–14.25), 0% | 13.76 (13.76–14.08), 2% |   0.17 |    62 | 1,307,940 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue         | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ------------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night      | high    |   1 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |      71.1 |                     69 |
| hs-night      | high    |   2 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |     284.6 |                     69 |
| college-night | high    |   1 |         91 |       24 |       61 |      245.1 |               3 |      26.9 |      71.1 |                     62 |
| college-night | high    |   2 |         91 |       24 |       61 |      245.1 |               3 |      26.9 |     284.6 |                     62 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1      | 1962.20 (1954.60–1973.30) | 143.60 (142.60–145.30) | 258.10 (253.50–261.80) |       85 | 0, 0, 0    |
| hs-night--high--dpr2      | 1964.40 (1960.50–1971.00) | 144.00 (143.90–146.40) | 265.40 (259.00–267.10) |       85 | 0, 0, 0    |
| college-night--high--dpr1 | 1581.30 (1552.10–1584.90) | 143.30 (142.10–144.10) | 230.10 (223.40–238.40) |       61 | 0, 0, 0    |
| college-night--high--dpr2 | 1567.90 (1549.00–1568.70) | 142.40 (140.20–142.90) | 232.90 (228.80–235.00) |       61 | 0, 0, 0    |
