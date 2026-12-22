# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.85, 1.85, 3.06 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T05:06:45.087Z, took 3738 s

**Warnings**

- hs-day--low--dpr1--pressBox stillSynced: rounds spread 17.79% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| college-day | high    |   1 | pressBox | 5.37 (5.37–5.39), 0%    | 6.13 (6.04–6.15), 2%    | 3.89 (3.86–3.90), 1%    | 6.29 (6.23–6.31), 1%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.42 (7.39–7.44), 1%    | 7.16 (7.15–7.17), 0%    | 4.91 (4.88–4.91), 1%    | 7.37 (7.33–7.39), 1%    |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.17 (5.16–5.17), 0%    | 5.75 (5.70–6.08), 7%    | 3.62 (3.59–3.63), 1%    | 5.99 (5.97–6.10), 2%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 11.91 (11.90–11.92), 0% | 11.17 (11.15–11.66), 5% | 7.45 (7.45–7.47), 0%    | 11.34 (11.33–11.88), 5% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.27 (14.20–14.37), 1% | 11.98 (11.96–12.51), 5% | 7.81 (7.80–7.82), 0%    | 12.21 (12.17–12.67), 4% |   0.18 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.87 (11.80–11.87), 1% | 10.72 (10.71–10.94), 2% | 7.26 (7.25–7.28), 0%    | 10.98 (10.91–11.18), 2% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.16 (2.16–2.17), 0%    | 3.15 (3.14–3.22), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.07 (2.06–2.07), 0%    | 3.00 (3.00–3.11), 4%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.14), 0%    | 3.16 (3.14–3.21), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.16 (2.16–2.17), 1%    | 3.15 (3.12–3.17), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.07 (2.06–2.07), 0%    | 2.98 (2.97–2.99), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.14 (2.13–2.14), 1%    | 3.12 (3.10–3.15), 2%    | –                       | –                       |   0.10 |    44 |   803,930 |
| hs-day      | high    |   1 | pressBox | 4.48 (4.46–4.48), 1%    | 5.56 (5.51–5.57), 1%    | 3.45 (3.41–3.48), 2%    | 5.63 (5.61–5.68), 1%    |   0.21 |    68 | 1,126,928 |
| hs-day      | high    |   1 | field    | 6.38 (6.38–6.39), 0%    | 6.75 (6.72–6.79), 1%    | 4.56 (4.53–4.59), 1%    | 6.82 (6.81–6.88), 1%    |   0.20 |    72 | 2,860,454 |
| hs-day      | high    |   1 | wide     | 4.09 (4.09–4.09), 0%    | 5.32 (5.30–5.38), 2%    | 3.35 (3.30–3.37), 2%    | 5.35 (5.34–5.38), 1%    |   0.21 |    69 | 1,126,966 |
| hs-day      | high    |   2 | pressBox | 10.19 (10.16–10.20), 0% | 10.93 (10.90–10.98), 1% | 7.68 (7.67–7.68), 0%    | 11.08 (11.02–11.17), 1% |   0.21 |    68 | 1,126,928 |
| hs-day      | high    |   2 | field    | 13.35 (13.33–13.36), 0% | 12.49 (12.48–12.53), 0% | 8.59 (8.59–8.59), 0%    | 12.57 (12.53–12.66), 1% |   0.21 |    72 | 2,860,454 |
| hs-day      | high    |   2 | wide     | 10.07 (10.06–10.07), 0% | 11.04 (10.97–11.05), 1% | 7.79 (7.79–7.80), 0%    | 11.10 (11.08–11.11), 0% |   0.22 |    69 | 1,126,966 |
| hs-day      | low     |   1 | pressBox | 1.91 (1.91–1.94), 2%    | 2.85 (2.83–3.34), 18%   | –                       | –                       |   0.10 |    42 |   729,330 |
| hs-day      | low     |   1 | field    | 1.85 (1.85–1.86), 0%    | 2.97 (2.87–3.06), 6%    | –                       | –                       |   0.10 |    39 |   729,274 |
| hs-day      | low     |   1 | wide     | 1.81 (1.81–1.82), 1%    | 2.81 (2.80–2.84), 1%    | –                       | –                       |   0.10 |    42 |   729,366 |
| hs-day      | low     |   2 | pressBox | 1.91 (1.90–1.91), 0%    | 2.88 (2.87–3.03), 6%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-day      | low     |   2 | field    | 1.85 (1.85–1.85), 0%    | 2.89 (2.85–2.91), 2%    | –                       | –                       |   0.10 |    39 |   729,274 |
| hs-day      | low     |   2 | wide     | 1.81 (1.81–1.81), 0%    | 2.80 (2.79–2.83), 1%    | –                       | –                       |   0.10 |    42 |   729,366 |
| hs-night    | high    |   1 | pressBox | 5.64 (5.64–5.64), 0%    | 6.68 (6.65–6.72), 1%    | 5.64 (5.63–5.66), 1%    | 6.63 (6.60–6.66), 1%    |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.79 (6.78–6.80), 0%    | 7.58 (7.55–7.61), 1%    | 6.81 (6.79–6.82), 0%    | 7.55 (7.53–7.63), 1%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 5.01 (5.00–5.02), 1%    | 6.11 (6.03–6.12), 2%    | 5.00 (4.99–5.02), 1%    | 6.04 (6.03–6.09), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.60 (13.56–13.68), 1% | 13.98 (13.94–13.98), 0% | 13.66 (13.63–13.67), 0% | 13.99 (13.96–14.04), 1% |   0.20 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.12 (15.12–15.15), 0% | 15.25 (15.22–15.29), 0% | 15.13 (15.11–15.14), 0% | 15.25 (15.23–15.26), 0% |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.35 (13.25–13.39), 1% | 13.63 (13.63–13.63), 0% | 13.36 (13.29–13.36), 1% | 13.66 (13.58–13.78), 1% |   0.21 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.06 (3.06–3.07), 0%    | 4.00 (3.99–4.00), 0%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.90 (2.90–2.91), 0%    | 3.92 (3.91–3.95), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.95 (2.94–3.07), 4%    | 3.93 (3.93–3.95), 0%    | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.06 (3.06–3.07), 0%    | 3.99 (3.96–4.00), 1%    | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.91 (2.90–2.92), 1%    | 3.91 (3.87–3.95), 2%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.95 (2.94–2.96), 1%    | 3.93 (3.93–3.97), 1%    | –                       | –                       |   0.11 |    42 |   729,366 |
| pro-dome    | high    |   1 | pressBox | 7.92 (7.90–7.93), 0%    | 8.55 (8.49–8.60), 1%    | 7.92 (7.90–7.94), 1%    | 8.46 (8.44–8.48), 0%    |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.24 (9.23–9.24), 0%    | 9.33 (9.32–9.37), 1%    | 9.23 (9.23–9.23), 0%    | 9.31 (9.29–9.36), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.35 (7.34–7.36), 0%    | 8.02 (8.02–8.12), 1%    | 7.36 (7.35–7.36), 0%    | 8.06 (8.03–8.09), 1%    |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.30 (17.28–17.31), 0% | 16.45 (16.43–16.55), 1% | 17.29 (17.27–17.30), 0% | 16.39 (16.39–16.48), 1% |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.46 (19.38–19.49), 1% | 17.45 (17.43–17.50), 0% | 19.45 (19.41–19.45), 0% | 17.43 (17.42–17.45), 0% |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.64 (16.49–16.66), 1% | 15.89 (15.80–16.06), 2% | 16.67 (16.49–16.67), 1% | 15.89 (15.86–16.29), 3% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.51 (4.50–4.53), 1%    | 5.34 (5.34–5.42), 1%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.11 (4.10–4.12), 1%    | 5.00 (4.97–5.03), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.50 (4.49–4.51), 1%    | 5.38 (5.35–5.39), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.51 (4.51–4.52), 0%    | 5.35 (5.34–5.36), 0%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.11 (4.11–4.12), 0%    | 5.00 (4.99–5.00), 0%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.50 (4.49–4.51), 0%    | 5.36 (5.36–5.41), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| college-day | high    |   1 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day | high    |   2 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| hs-day      | high    |   1 |         94 |       27 |       93 |      307.5 |               3 |      21.7 |      71.1 |                     79 |
| hs-day      | high    |   2 |         94 |       27 |       93 |      307.5 |               3 |      21.7 |     284.6 |                     79 |
| hs-day      | low     |   1 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| hs-day      | low     |   2 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| hs-night    | high    |   1 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |      71.1 |                     69 |
| hs-night    | high    |   2 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |     284.6 |                     69 |
| hs-night    | low     |   1 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| hs-night    | low     |   2 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| pro-dome    | high    |   1 |         89 |       25 |       85 |      252.2 |               3 |        28 |      71.1 |                     70 |
| pro-dome    | high    |   2 |         89 |       25 |       85 |      252.2 |               3 |        28 |     284.6 |                     70 |
| pro-dome    | low     |   1 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |
| pro-dome    | low     |   2 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| college-day--high--dpr1 | 1566.20 (1562.70–1577.70) | 143.90 (140.30–145.00) | 234.90 (230.90–237.00) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1580.50 (1561.10–1615.30) | 145.50 (144.20–145.70) | 240.10 (234.10–240.50) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1144.10 (1127.20–1154.60) | 132.90 (132.60–141.90) | 184.30 (179.20–184.50) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1132.70 (1124.20–1142.00) | 132.50 (128.70–132.80) | 183.00 (179.00–186.00) |       37 | 0, 0, 0    |
| hs-day--high--dpr1      | 1951.80 (1942.60–2020.30) | 144.60 (144.10–145.20) | 264.30 (208.70–268.10) |       93 | 0, 0, 0    |
| hs-day--high--dpr2      | 1976.20 (1973.70–1977.30) | 144.80 (144.10–146.50) | 263.40 (262.30–266.20) |       93 | 0, 0, 0    |
| hs-day--low--dpr1       | 1222.90 (1218.20–1237.60) | 132.20 (130.50–132.40) | 179.30 (175.30–179.70) |       35 | 0, 0, 0    |
| hs-day--low--dpr2       | 1218.10 (1212.00–1235.80) | 130.80 (130.70–131.10) | 180.20 (175.50–186.50) |       35 | 0, 0, 0    |
| hs-night--high--dpr1    | 1951.60 (1939.70–1954.50) | 143.10 (142.90–143.50) | 260.10 (255.40–261.10) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1931.00 (1916.20–1932.50) | 142.90 (141.50–143.90) | 263.80 (256.50–265.60) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1222.90 (1214.20–1244.70) | 134.90 (132.40–137.60) | 140.70 (138.00–143.50) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1228.30 (1218.60–1235.20) | 134.20 (133.50–135.00) | 140.00 (139.40–140.90) |       35 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1592.50 (1579.80–1648.00) | 151.30 (149.30–160.60) | 264.10 (197.60–265.90) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1607.20 (1606.30–1622.00) | 150.10 (149.90–150.80) | 312.30 (302.10–314.00) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1116.30 (1113.50–1147.70) | 135.10 (134.20–138.70) | 230.50 (202.30–241.20) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1119.70 (1112.70–1120.90) | 134.40 (134.30–134.90) | 233.70 (233.20–233.70) |       64 | 0, 0, 0    |
