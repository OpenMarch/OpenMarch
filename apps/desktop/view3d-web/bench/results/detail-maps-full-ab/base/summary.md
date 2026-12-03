# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 12.88, 9.38, 8.42 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T04:17:31.262Z, took 2934 s

**Warnings**

- load average 12.9 on 10 CPUs at start: other work may skew the numbers
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 20.09% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 17.92% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 18.26% (> 10%)
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 17.04% (> 10%)
- hs-night--low--dpr2--field stillSynced: rounds spread 17.49% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 18.9% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 12.13% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 14.17% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 10.3% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 10.67% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 15.35% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 11.78% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 14.2% (> 10%)
- college-day--low--dpr2--wide stillSynced: rounds spread 11.43% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.62 (5.57–5.65), 1%    | 7.02 (6.58–7.18), 9%    | 5.63 (5.57–5.64), 1%    | 7.03 (6.56–7.17), 9%    |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.78 (6.75–6.82), 1%    | 8.10 (7.52–8.18), 8%    | 6.76 (6.75–6.80), 1%    | 8.07 (7.53–8.18), 8%    |   0.21 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 4.99 (4.99–5.01), 0%    | 6.56 (6.04–6.57), 8%    | 4.98 (4.98–5.00), 0%    | 6.56 (6.06–6.60), 8%    |   0.21 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.67 (13.58–13.94), 3% | 14.57 (14.01–14.97), 7% | 13.66 (13.62–13.95), 2% | 14.56 (14.01–14.96), 7% |   0.22 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.15 (15.03–15.43), 3% | 15.83 (15.26–16.27), 6% | 15.14 (15.00–15.44), 3% | 15.75 (15.28–16.29), 6% |   0.22 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.35 (13.31–13.73), 3% | 14.24 (13.67–14.66), 7% | 13.32 (13.30–13.71), 3% | 14.23 (13.66–14.62), 7% |   0.23 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.07 (3.05–3.07), 1%    | 4.02 (3.97–4.78), 20%   | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.90 (2.89–2.91), 1%    | 3.94 (3.92–4.62), 18%   | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.95 (2.94–2.96), 1%    | 4.04 (3.95–4.69), 18%   | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.07 (3.02–3.07), 2%    | 4.27 (4.04–4.77), 17%   | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.90 (2.88–2.91), 1%    | 4.00 (3.93–4.63), 17%   | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.95 (2.93–2.95), 1%    | 4.00 (3.95–4.70), 19%   | –                       | –                       |   0.11 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.39 (5.38–5.49), 2%    | 6.15 (6.15–6.89), 12%   | 3.90 (3.88–3.93), 1%    | 6.35 (6.30–7.20), 14%   |   0.18 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.43 (7.40–7.53), 2%    | 7.22 (7.20–7.95), 10%   | 4.91 (4.90–4.95), 1%    | 7.46 (7.37–8.16), 11%   |   0.18 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.17 (5.16–5.19), 1%    | 5.81 (5.74–6.10), 6%    | 3.63 (3.62–3.64), 0%    | 5.99 (5.96–6.16), 3%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 11.91 (11.87–11.95), 1% | 11.21 (11.15–11.27), 1% | 7.44 (7.43–7.46), 0%    | 11.39 (11.34–11.43), 1% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.29 (14.21–14.30), 1% | 12.05 (11.99–12.13), 1% | 7.80 (7.78–7.81), 0%    | 12.27 (12.23–12.35), 1% |   0.18 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.90 (11.89–11.91), 0% | 10.75 (10.72–11.24), 5% | 7.27 (7.26–7.28), 0%    | 10.98 (10.94–11.52), 5% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.16 (2.16–2.17), 1%    | 3.13 (3.12–3.60), 15%   | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.07 (2.05–2.07), 1%    | 2.97 (2.95–3.30), 12%   | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.14), 0%    | 3.12 (3.12–3.56), 14%   | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.17 (2.16–2.19), 1%    | 3.17 (3.14–3.34), 6%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.06 (2.06–2.06), 0%    | 2.99 (2.98–3.05), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.13 (2.12–2.32), 9%    | 3.39 (3.10–3.49), 11%   | –                       | –                       |   0.11 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 7.91 (7.88–7.95), 1%    | 8.53 (8.44–8.56), 1%    | 7.90 (7.89–7.92), 0%    | 8.50 (8.48–8.64), 2%    |   0.21 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.24 (9.23–9.28), 0%    | 9.36 (9.34–9.84), 5%    | 9.23 (9.23–9.24), 0%    | 9.37 (9.28–9.99), 8%    |   0.20 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.35 (7.34–7.36), 0%    | 8.08 (8.07–8.11), 0%    | 7.36 (7.34–7.37), 0%    | 8.04 (8.03–8.19), 2%    |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.31 (17.27–17.33), 0% | 16.52 (16.41–16.88), 3% | 17.27 (17.25–17.31), 0% | 16.45 (16.42–16.78), 2% |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.50 (19.48–19.59), 1% | 17.52 (17.51–17.94), 2% | 19.53 (19.45–19.61), 1% | 17.46 (17.44–17.99), 3% |   0.20 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.65 (16.50–16.68), 1% | 15.97 (15.91–16.34), 3% | 16.70 (16.54–16.71), 1% | 15.90 (15.88–16.36), 3% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.51 (4.50–4.53), 1%    | 5.37 (5.35–5.40), 1%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.10 (4.10–4.11), 0%    | 5.01 (4.98–5.05), 2%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.50 (4.49–4.51), 1%    | 5.43 (5.39–5.43), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.52 (4.51–4.56), 1%    | 5.36 (5.35–5.38), 0%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.10 (4.10–4.11), 0%    | 5.03 (4.99–5.13), 3%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.50 (4.49–4.51), 1%    | 5.42 (5.40–5.43), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |      71.1 |                     69 |
| hs-night    | high    |   2 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |     284.6 |                     69 |
| hs-night    | low     |   1 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| hs-night    | low     |   2 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| college-day | high    |   1 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day | high    |   2 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| pro-dome    | high    |   1 |         89 |       25 |       85 |      252.2 |               3 |        28 |      71.1 |                     70 |
| pro-dome    | high    |   2 |         89 |       25 |       85 |      252.2 |               3 |        28 |     284.6 |                     70 |
| pro-dome    | low     |   1 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |
| pro-dome    | low     |   2 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1    | 1947.40 (1944.20–2095.80) | 145.40 (142.80–160.10) | 260.50 (258.50–286.20) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 2064.70 (1927.20–2291.90) | 149.60 (143.50–169.20) | 273.10 (263.80–311.10) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1257.20 (1233.40–1379.60) | 137.80 (134.50–146.60) | 144.40 (140.50–153.10) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1261.10 (1218.80–1403.00) | 139.20 (137.70–153.50) | 145.20 (143.80–160.00) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1616.50 (1549.50–1765.30) | 148.30 (143.90–155.60) | 239.80 (217.90–259.60) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1594.90 (1565.50–1611.40) | 145.00 (144.60–147.10) | 242.80 (235.10–243.50) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1124.90 (1120.50–1165.20) | 131.90 (130.90–135.20) | 178.00 (175.50–183.20) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1146.80 (1136.60–1163.60) | 132.20 (130.50–134.90) | 177.40 (173.00–179.30) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1600.60 (1590.80–1646.30) | 152.70 (152.10–163.60) | 265.60 (225.50–266.30) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1664.20 (1606.20–1678.00) | 155.70 (151.70–157.80) | 313.30 (299.50–316.70) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1129.80 (1126.10–1139.00) | 135.50 (134.90–138.60) | 232.60 (224.30–236.10) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1132.70 (1126.90–1136.60) | 134.20 (134.00–135.50) | 233.40 (232.30–234.20) |       64 | 0, 0, 0    |
