# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.13, 2.34, 2.15 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T06:21:09.067Z, took 2894 s

**Warnings**

- load average 3.1 on 10 CPUs at start: other work may skew the numbers

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.62 (5.62–5.63), 0%    | 6.62 (6.59–6.64), 1%    | 5.62 (5.61–5.65), 1%    | 6.63 (6.60–6.64), 1%    |   0.20 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.79 (6.78–6.79), 0%    | 7.60 (7.56–7.60), 1%    | 6.78 (6.78–6.79), 0%    | 7.60 (7.57–7.60), 0%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 5.00 (4.98–5.00), 0%    | 6.02 (6.01–6.11), 2%    | 4.99 (4.98–5.00), 1%    | 6.00 (5.96–6.04), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.65 (13.64–13.67), 0% | 14.08 (14.06–14.44), 3% | 13.65 (13.64–13.67), 0% | 14.06 (14.02–14.42), 3% |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.09 (15.08–15.11), 0% | 15.55 (15.49–15.87), 2% | 15.14 (15.08–15.20), 1% | 15.58 (15.35–15.83), 3% |   0.21 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.40 (13.38–13.42), 0% | 13.72 (13.69–14.24), 4% | 13.33 (13.30–13.37), 1% | 13.70 (13.69–14.30), 4% |   0.21 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.07 (3.07–3.08), 1%    | 4.00 (3.97–4.03), 1%    | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.91 (2.90–2.94), 1%    | 3.92 (3.92–3.97), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.94 (2.94–2.96), 1%    | 3.97 (3.93–3.98), 1%    | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.07 (3.07–3.07), 0%    | 4.00 (3.98–4.00), 1%    | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.91 (2.91–2.91), 0%    | 3.92 (3.92–3.94), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.95 (2.95–2.98), 1%    | 3.95 (3.93–4.00), 2%    | –                       | –                       |   0.11 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.37 (5.36–5.37), 0%    | 6.12 (6.06–6.14), 1%    | 3.88 (3.87–3.89), 1%    | 6.30 (6.23–6.30), 1%    |   0.18 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.41 (7.40–7.43), 0%    | 7.16 (7.11–7.16), 1%    | 4.89 (4.89–4.90), 0%    | 7.31 (7.30–7.38), 1%    |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.16 (5.16–5.18), 0%    | 5.83 (5.70–5.93), 4%    | 3.62 (3.61–3.62), 0%    | 6.04 (5.99–6.13), 2%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 11.91 (11.90–11.92), 0% | 11.09 (11.09–11.17), 1% | 7.45 (7.43–7.46), 0%    | 11.36 (11.32–11.41), 1% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.31 (14.21–14.32), 1% | 11.97 (11.94–11.99), 0% | 7.81 (7.79–7.82), 0%    | 12.12 (12.09–12.20), 1% |   0.17 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.88 (11.87–11.89), 0% | 10.81 (10.72–10.90), 2% | 7.28 (7.28–7.33), 1%    | 10.98 (10.97–11.17), 2% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.18 (2.17–2.21), 1%    | 3.21 (3.14–3.24), 3%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.07 (2.06–2.07), 0%    | 3.00 (2.96–3.02), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.14), 0%    | 3.12 (3.10–3.13), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.17 (2.16–2.17), 1%    | 3.13 (3.12–3.16), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.06 (2.06–2.07), 1%    | 2.98 (2.97–3.00), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.13 (2.13–2.14), 0%    | 3.12 (3.09–3.16), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 7.94 (7.92–7.95), 0%    | 8.47 (8.46–8.50), 0%    | 7.91 (7.90–7.94), 0%    | 8.57 (8.51–8.57), 1%    |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.23 (9.22–9.24), 0%    | 9.30 (9.30–9.42), 1%    | 9.25 (9.22–9.25), 0%    | 9.32 (9.26–9.33), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.34 (7.33–7.37), 1%    | 8.06 (8.03–8.30), 3%    | 7.36 (7.35–7.37), 0%    | 8.04 (8.00–8.28), 3%    |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.27 (17.26–17.27), 0% | 16.42 (16.41–16.51), 1% | 17.28 (17.24–17.30), 0% | 16.36 (16.35–16.43), 0% |   0.21 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.43 (19.40–19.49), 0% | 17.48 (17.36–17.59), 1% | 19.47 (19.33–19.52), 1% | 17.48 (17.36–17.49), 1% |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.60 (16.56–16.70), 1% | 15.85 (15.80–15.98), 1% | 16.66 (16.61–16.68), 0% | 15.85 (15.83–15.91), 1% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.52 (4.49–4.53), 1%    | 5.35 (5.31–5.35), 1%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.10 (4.08–4.12), 1%    | 4.98 (4.95–4.98), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.50 (4.47–4.51), 1%    | 5.35 (5.33–5.41), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.51 (4.51–4.52), 0%    | 5.40 (5.37–5.43), 1%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.11 (4.11–4.12), 0%    | 4.96 (4.94–4.98), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.49 (4.49–4.55), 1%    | 5.38 (5.38–5.41), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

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
| hs-night--high--dpr1    | 1971.30 (1934.70–1989.10) | 144.90 (143.50–145.60) | 258.40 (256.80–266.20) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1985.30 (1966.40–2120.80) | 144.40 (144.10–151.90) | 259.70 (256.60–291.30) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1240.40 (1220.10–1262.40) | 134.00 (133.80–137.90) | 140.80 (140.50–143.90) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1231.70 (1221.60–1233.00) | 134.20 (134.00–134.30) | 140.30 (139.90–140.70) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1588.40 (1563.80–1604.20) | 142.90 (142.00–148.60) | 238.50 (228.90–241.10) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1578.40 (1565.10–1583.60) | 143.60 (143.50–144.70) | 237.70 (234.10–238.30) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1141.70 (1137.80–1143.40) | 131.80 (130.70–133.10) | 178.00 (172.80–188.70) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1132.10 (1125.80–1138.00) | 130.10 (130.00–131.80) | 179.60 (173.20–182.00) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1598.50 (1585.40–1611.90) | 150.60 (149.80–163.50) | 263.70 (199.80–264.50) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1613.00 (1600.90–1616.20) | 150.10 (149.00–152.00) | 302.80 (292.20–318.20) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1134.80 (1111.90–1151.60) | 138.20 (138.10–145.90) | 242.40 (228.00–247.10) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1128.30 (1123.50–1166.90) | 133.30 (133.00–134.00) | 237.90 (232.60–241.90) |       64 | 0, 0, 0    |
