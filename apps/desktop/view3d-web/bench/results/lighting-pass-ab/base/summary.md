# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 4.11, 4.54, 4.46 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T19:50:48.891Z, took 2962 s

**Warnings**

- load average 4.1 on 10 CPUs at start: other work may skew the numbers
- hs-night--high--dpr1--wide stillSynced: rounds spread 10.77% (> 10%)
- hs-night--high--dpr1--wide playingSynced: rounds spread 11.91% (> 10%)
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 18.32% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 16.86% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 18.67% (> 10%)
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 17.52% (> 10%)
- hs-night--low--dpr2--field stillSynced: rounds spread 16.4% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 17.13% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 13.15% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 14.45% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 10.68% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 11.11% (> 10%)
- college-day--high--dpr1--wide stillSynced: rounds spread 15.68% (> 10%)
- college-day--high--dpr1--wide playingSynced: rounds spread 15.98% (> 10%)
- college-day--high--dpr2--pressBox playing: rounds spread 10.67% (> 10%)
- college-day--high--dpr2--wide playing: rounds spread 11.62% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 20.05% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 18.01% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 19.25% (> 10%)
- college-day--low--dpr2--pressBox still: rounds spread 12.49% (> 10%)
- college-day--low--dpr2--pressBox stillSynced: rounds spread 23.18% (> 10%)
- college-day--low--dpr2--field stillSynced: rounds spread 22.5% (> 10%)
- college-day--low--dpr2--wide stillSynced: rounds spread 18.43% (> 10%)
- pro-dome--high--dpr1--pressBox playingSynced: rounds spread 10.01% (> 10%)
- pro-dome--high--dpr1--wide stillSynced: rounds spread 11.28% (> 10%)
- pro-dome--high--dpr1--wide playingSynced: rounds spread 12.37% (> 10%)
- pro-dome--low--dpr1--pressBox stillSynced: rounds spread 14.95% (> 10%)
- pro-dome--low--dpr1--field stillSynced: rounds spread 14.14% (> 10%)
- pro-dome--low--dpr1--wide stillSynced: rounds spread 12.7% (> 10%)
- pro-dome--low--dpr2--pressBox stillSynced: rounds spread 12.55% (> 10%)
- pro-dome--low--dpr2--field still: rounds spread 34.1% (> 10%)
- pro-dome--low--dpr2--field stillSynced: rounds spread 79.88% (> 10%)
- pro-dome--low--dpr2--wide stillSynced: rounds spread 12.97% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.64 (5.63–5.65), 0%    | 6.71 (6.60–7.24), 10%   | 5.62 (5.62–5.66), 1%    | 6.69 (6.60–7.24), 10%   |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.81 (6.81–6.81), 0%    | 7.64 (7.60–8.24), 8%    | 6.82 (6.79–6.83), 1%    | 7.74 (7.61–8.24), 8%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 5.01 (5.00–5.01), 0%    | 6.09 (6.07–6.72), 11%   | 5.00 (4.97–5.00), 1%    | 6.04 (5.97–6.69), 12%   |   0.21 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.66 (13.65–13.75), 1% | 14.62 (14.05–14.68), 4% | 13.67 (13.60–13.69), 1% | 14.60 (14.01–14.67), 5% |   0.22 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.15 (15.15–15.33), 1% | 15.71 (15.26–15.98), 5% | 15.13 (15.12–15.20), 1% | 15.86 (15.25–15.94), 4% |   0.22 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.35 (13.33–13.47), 1% | 14.18 (13.73–14.58), 6% | 13.40 (13.32–13.47), 1% | 14.17 (13.74–14.56), 6% |   0.23 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.07 (3.06–3.07), 0%    | 4.40 (3.99–4.79), 18%   | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.91 (2.90–2.92), 1%    | 4.67 (3.89–4.68), 17%   | –                       | –                       |   0.12 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.95 (2.94–3.11), 6%    | 4.71 (3.94–4.82), 19%   | –                       | –                       |   0.12 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.06 (3.05–3.07), 1%    | 4.57 (3.98–4.78), 18%   | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.91 (2.90–2.91), 0%    | 4.49 (3.90–4.63), 16%   | –                       | –                       |   0.12 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.94 (2.93–2.95), 1%    | 4.41 (3.94–4.69), 17%   | –                       | –                       |   0.12 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.46 (5.37–5.55), 3%    | 6.84 (6.10–7.00), 13%   | 3.93 (3.89–3.94), 1%    | 7.15 (6.32–7.35), 14%   |   0.20 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.53 (7.46–7.55), 1%    | 7.93 (7.13–7.98), 11%   | 4.95 (4.90–4.96), 1%    | 8.13 (7.35–8.25), 11%   |   0.19 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.27 (5.17–5.37), 4%    | 6.63 (5.73–6.77), 16%   | 3.73 (3.62–3.78), 4%    | 6.90 (5.94–7.04), 16%   |   0.20 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 12.23 (11.91–12.25), 3% | 12.12 (11.15–12.12), 8% | 8.18 (7.44–8.32), 11%   | 12.34 (11.32–12.35), 8% |   0.20 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.58 (14.32–14.60), 2% | 12.99 (11.98–13.07), 8% | 8.61 (7.81–8.66), 10%   | 13.16 (12.23–13.18), 7% |   0.21 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 12.24 (11.88–12.27), 3% | 11.80 (10.73–11.85), 9% | 8.17 (7.27–8.22), 12%   | 12.00 (10.94–12.03), 9% |   0.23 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.18 (2.17–2.21), 2%    | 3.89 (3.15–3.93), 20%   | –                       | –                       |   0.12 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.09 (2.08–2.09), 1%    | 3.74 (3.09–3.76), 18%   | –                       | –                       |   0.11 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.15 (2.14–2.28), 7%    | 3.88 (3.13–3.88), 19%   | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.20 (2.16–2.44), 12%   | 3.91 (3.14–4.05), 23%   | –                       | –                       |   0.12 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.08 (2.06–2.10), 2%    | 3.47 (2.99–3.77), 23%   | –                       | –                       |   0.11 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.15 (2.13–2.16), 1%    | 3.84 (3.19–3.90), 18%   | –                       | –                       |   0.12 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 7.99 (7.91–8.04), 2%    | 9.29 (8.68–9.33), 7%    | 7.98 (7.90–8.02), 1%    | 9.35 (8.47–9.40), 10%   |   0.23 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.29 (9.24–9.33), 1%    | 10.16 (9.34–10.20), 9%  | 9.29 (9.23–9.32), 1%    | 10.15 (9.35–10.21), 8%  |   0.21 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.39 (7.35–7.47), 2%    | 8.89 (8.04–9.04), 11%   | 7.41 (7.32–7.45), 2%    | 8.87 (8.01–9.11), 12%   |   0.23 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.44 (17.27–17.59), 2% | 17.33 (16.61–17.43), 5% | 17.42 (17.32–17.62), 2% | 17.28 (16.49–17.46), 6% |   0.25 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.64 (19.56–19.72), 1% | 18.13 (17.48–18.45), 5% | 19.63 (19.49–19.69), 1% | 18.07 (17.45–18.49), 6% |   0.21 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.65 (16.62–16.97), 2% | 16.39 (15.87–16.94), 7% | 16.64 (16.63–16.94), 2% | 16.41 (15.94–16.96), 6% |   0.25 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.53 (4.51–4.56), 1%    | 5.77 (5.33–6.19), 15%   | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.10 (4.09–4.13), 1%    | 5.56 (4.99–5.77), 14%   | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.49 (4.49–4.53), 1%    | 5.80 (5.41–6.15), 13%   | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.52 (4.51–4.62), 2%    | 5.84 (5.40–6.13), 13%   | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.11 (4.10–5.50), 34%   | 5.48 (5.01–9.39), 80%   | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.53 (4.49–4.63), 3%    | 5.97 (5.41–6.19), 13%   | –                       | –                       |   0.12 |    42 |   902,750 |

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
| hs-night--high--dpr1    | 1997.30 (1955.30–2033.10) | 143.10 (142.60–146.50) | 266.90 (259.80–267.80) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 2066.80 (1949.80–2068.90) | 147.30 (141.70–148.50) | 266.10 (260.50–267.30) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1240.20 (1232.00–1475.80) | 137.30 (134.20–158.80) | 143.10 (140.10–165.20) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1380.70 (1245.10–1450.70) | 143.20 (134.60–144.70) | 149.40 (140.80–151.10) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1808.80 (1609.10–1828.30) | 155.60 (143.80–156.10) | 254.60 (222.30–257.80) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1784.00 (1584.00–1921.10) | 152.10 (144.20–157.30) | 256.40 (248.10–257.20) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1327.70 (1156.10–1344.20) | 144.20 (134.90–144.30) | 186.00 (176.00–203.20) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1195.30 (1140.90–1298.80) | 140.30 (131.40–141.70) | 185.00 (176.00–185.50) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1840.10 (1639.20–1946.60) | 162.80 (151.60–163.40) | 289.30 (200.50–304.40) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1757.50 (1601.30–1811.60) | 150.80 (146.10–151.40) | 330.80 (308.60–347.00) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1147.70 (1121.40–1302.20) | 137.80 (135.20–173.20) | 230.50 (215.30–258.80) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1162.10 (1137.00–1369.10) | 140.20 (133.30–169.60) | 239.00 (229.60–274.10) |       64 | 0, 0, 0    |
