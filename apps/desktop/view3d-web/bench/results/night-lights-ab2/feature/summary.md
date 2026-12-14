# 3D View bench: feature 3d_night-lights-dadb7c7e

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/night-lights` at `dadb7c7e68`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.94, 1.65, 1.53 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T08:17:18.133Z, took 1225 s

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue         | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ------------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night      | high    |   1 | pressBox | 5.35 (5.32–5.35), 1%    | 7.98 (7.97–8.05), 1%    | 5.35 (5.33–5.35), 1%    | 7.95 (7.95–7.98), 0%    |   0.26 |    82 | 1,127,166 |
| hs-night      | high    |   1 | field    | 5.97 (5.95–5.97), 0%    | 8.82 (8.78–8.84), 1%    | 5.96 (5.95–5.97), 0%    | 8.83 (8.82–8.85), 0%    |   0.24 |    85 | 2,860,690 |
| hs-night      | high    |   1 | wide     | 5.05 (5.05–5.06), 0%    | 7.44 (7.39–7.45), 1%    | 5.05 (5.04–5.06), 0%    | 7.37 (7.35–7.38), 0%    |   0.25 |    83 | 1,127,204 |
| hs-night      | high    |   2 | pressBox | 10.06 (10.06–10.07), 0% | 13.51 (13.45–13.58), 1% | 10.05 (10.05–10.09), 0% | 13.46 (13.46–13.50), 0% |   0.26 |    82 | 1,127,166 |
| hs-night      | high    |   2 | field    | 10.92 (10.91–10.92), 0% | 14.54 (14.52–14.56), 0% | 10.92 (10.91–10.92), 0% | 14.55 (14.53–14.56), 0% |   0.25 |    85 | 2,860,690 |
| hs-night      | high    |   2 | wide     | 10.05 (10.04–10.17), 1% | 13.26 (13.25–13.28), 0% | 10.04 (10.03–10.17), 1% | 13.28 (13.20–13.55), 3% |   0.26 |    83 | 1,127,204 |
| college-night | high    |   1 | pressBox | 5.71 (5.71–5.71), 0%    | 8.53 (8.52–8.62), 1%    | 5.71 (5.71–5.71), 0%    | 8.53 (8.49–8.55), 1%    |   0.21 |    73 | 1,307,998 |
| college-night | high    |   1 | field    | 6.27 (6.26–6.28), 0%    | 9.49 (9.48–9.55), 1%    | 6.27 (6.26–6.28), 0%    | 9.49 (9.47–9.49), 0%    |   0.20 |    78 | 3,041,566 |
| college-night | high    |   1 | wide     | 5.52 (5.51–5.55), 1%    | 8.09 (8.07–8.28), 3%    | 5.51 (5.51–5.55), 1%    | 8.09 (8.04–8.28), 3%    |   0.21 |    73 | 1,307,998 |
| college-night | high    |   2 | pressBox | 10.12 (10.11–10.13), 0% | 13.71 (13.68–13.71), 0% | 10.12 (10.10–10.13), 0% | 13.70 (13.68–13.79), 1% |   0.22 |    73 | 1,307,998 |
| college-night | high    |   2 | field    | 10.60 (10.60–10.65), 0% | 14.57 (14.52–14.65), 1% | 10.60 (10.59–10.70), 1% | 14.54 (14.49–14.81), 2% |   0.21 |    78 | 3,041,566 |
| college-night | high    |   2 | wide     | 9.83 (9.82–9.91), 1%    | 13.11 (13.10–13.25), 1% | 9.83 (9.82–9.90), 1%    | 13.21 (13.07–13.25), 1% |   0.22 |    73 | 1,307,998 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue         | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ------------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night      | high    |   1 |        100 |       40 |       95 |      310.1 |            97.8 |      21.7 |      71.1 |                     82 |
| hs-night      | high    |   2 |        100 |       40 |       95 |      381.3 |               3 |      21.7 |     284.6 |                     82 |
| college-night | high    |   1 |         93 |       35 |       68 |      279.3 |            97.8 |      26.9 |      71.1 |                     73 |
| college-night | high    |   2 |         93 |       35 |       68 |      350.5 |               3 |      26.9 |     284.6 |                     73 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1      | 1991.30 (1984.60–2014.90) | 141.20 (140.40–150.10) | 152.20 (151.70–162.70) |       95 | 0, 0, 0    |
| hs-night--high--dpr2      | 1993.50 (1976.30–2613.50) | 142.30 (140.00–393.50) | 153.50 (151.00–407.20) |       95 | 0, 0, 0    |
| college-night--high--dpr1 | 1586.10 (1575.40–1624.80) | 143.00 (142.20–145.60) | 155.20 (153.10–156.30) |       68 | 0, 0, 0    |
| college-night--high--dpr2 | 1573.80 (1561.90–1728.80) | 139.10 (138.90–142.00) | 149.80 (149.60–153.30) |       68 | 0, 0, 0    |
