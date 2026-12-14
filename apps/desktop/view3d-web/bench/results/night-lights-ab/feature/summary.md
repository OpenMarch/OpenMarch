# 3D View bench: feature 3d_night-lights-5faae035

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/night-lights` at `5faae035e9`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.68, 1.56, 1.65 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T07:09:43.811Z, took 3914 s

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue         | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ------------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night      | high    |   1 | pressBox | 5.36 (5.34–5.36), 0%    | 8.03 (8.03–8.11), 1%    | 5.36 (5.33–5.37), 1%    | 7.99 (7.92–8.01), 1%    |   0.27 |    82 | 1,127,166 |
| hs-night      | high    |   1 | field    | 5.98 (5.96–5.98), 0%    | 8.84 (8.83–8.90), 1%    | 5.97 (5.95–5.97), 0%    | 8.84 (8.78–8.87), 1%    |   0.24 |    85 | 2,860,690 |
| hs-night      | high    |   1 | wide     | 5.07 (5.05–5.07), 0%    | 7.39 (7.38–7.44), 1%    | 5.07 (5.07–5.07), 0%    | 7.39 (7.38–7.43), 1%    |   0.25 |    83 | 1,127,204 |
| hs-night      | high    |   2 | pressBox | 15.13 (15.13–15.13), 0% | 18.92 (18.88–18.94), 0% | 15.14 (15.13–15.14), 0% | 18.89 (18.89–18.95), 0% |   0.26 |    82 | 1,127,166 |
| hs-night      | high    |   2 | field    | 15.91 (15.90–15.93), 0% | 20.00 (19.93–20.03), 0% | 15.90 (15.90–15.92), 0% | 19.99 (19.93–20.03), 1% |   0.26 |    85 | 2,860,690 |
| hs-night      | high    |   2 | wide     | 15.13 (15.11–15.14), 0% | 18.71 (18.67–18.73), 0% | 15.12 (15.11–15.13), 0% | 18.67 (18.67–18.91), 1% |   0.27 |    83 | 1,127,204 |
| hs-night      | low     |   1 | pressBox | 3.11 (3.11–3.13), 1%    | 4.06 (4.05–4.07), 1%    | –                       | –                       |   0.13 |    45 |   729,342 |
| hs-night      | low     |   1 | field    | 2.94 (2.94–2.95), 0%    | 3.97 (3.96–4.02), 1%    | –                       | –                       |   0.12 |    41 |   729,284 |
| hs-night      | low     |   1 | wide     | 3.02 (3.01–3.04), 1%    | 4.04 (4.01–4.05), 1%    | –                       | –                       |   0.12 |    45 |   729,378 |
| hs-night      | low     |   2 | pressBox | 3.13 (3.12–3.13), 0%    | 4.05 (4.04–4.08), 1%    | –                       | –                       |   0.13 |    45 |   729,342 |
| hs-night      | low     |   2 | field    | 2.93 (2.93–2.95), 0%    | 3.98 (3.93–4.03), 3%    | –                       | –                       |   0.12 |    41 |   729,284 |
| hs-night      | low     |   2 | wide     | 3.02 (3.01–3.02), 0%    | 4.03 (4.03–4.04), 0%    | –                       | –                       |   0.12 |    45 |   729,378 |
| college-night | high    |   1 | pressBox | 5.71 (5.71–5.76), 1%    | 8.76 (8.53–8.79), 3%    | 5.71 (5.71–5.73), 0%    | 8.68 (8.56–8.70), 2%    |   0.21 |    73 | 1,307,998 |
| college-night | high    |   1 | field    | 6.27 (6.26–6.27), 0%    | 9.52 (9.48–9.57), 1%    | 6.27 (6.27–6.27), 0%    | 9.52 (9.47–9.62), 2%    |   0.21 |    78 | 3,041,566 |
| college-night | high    |   1 | wide     | 5.51 (5.51–5.52), 0%    | 8.04 (8.01–8.08), 1%    | 5.51 (5.51–5.51), 0%    | 8.04 (7.97–8.05), 1%    |   0.21 |    73 | 1,307,998 |
| college-night | high    |   2 | pressBox | 15.19 (15.18–15.20), 0% | 19.26 (19.26–19.28), 0% | 15.19 (15.19–15.20), 0% | 19.34 (19.27–19.36), 1% |   0.22 |    73 | 1,307,998 |
| college-night | high    |   2 | field    | 15.48 (15.46–15.49), 0% | 19.95 (19.92–20.03), 1% | 15.46 (15.45–15.46), 0% | 19.94 (19.94–19.98), 0% |   0.21 |    78 | 3,041,566 |
| college-night | high    |   2 | wide     | 14.90 (14.86–14.91), 0% | 18.81 (18.76–18.92), 1% | 14.90 (14.86–14.91), 0% | 18.85 (18.75–18.89), 1% |   0.22 |    73 | 1,307,998 |
| college-night | low     |   1 | pressBox | 3.55 (3.53–3.57), 1%    | 4.47 (4.45–4.47), 1%    | –                       | –                       |   0.12 |    45 |   803,978 |
| college-night | low     |   1 | field    | 3.29 (3.29–3.31), 1%    | 4.18 (4.14–4.23), 2%    | –                       | –                       |   0.12 |    43 |   803,964 |
| college-night | low     |   1 | wide     | 3.46 (3.46–3.49), 1%    | 4.43 (4.37–4.43), 1%    | –                       | –                       |   0.12 |    45 |   803,978 |
| college-night | low     |   2 | pressBox | 3.55 (3.55–3.57), 1%    | 4.50 (4.46–4.52), 1%    | –                       | –                       |   0.12 |    45 |   803,978 |
| college-night | low     |   2 | field    | 3.30 (3.30–3.31), 0%    | 4.16 (4.16–4.23), 2%    | –                       | –                       |   0.12 |    43 |   803,964 |
| college-night | low     |   2 | wide     | 3.48 (3.46–3.48), 1%    | 4.41 (4.39–4.42), 1%    | –                       | –                       |   0.12 |    45 |   803,978 |
| college-day   | high    |   1 | pressBox | 5.37 (5.36–5.39), 1%    | 6.10 (6.09–6.15), 1%    | 3.88 (3.87–3.91), 1%    | 6.33 (6.24–6.34), 2%    |   0.18 |    62 | 1,307,940 |
| college-day   | high    |   1 | field    | 7.41 (7.40–7.43), 0%    | 7.14 (7.13–7.23), 1%    | 4.90 (4.87–4.93), 1%    | 7.34 (7.33–7.54), 3%    |   0.17 |    67 | 3,041,508 |
| college-day   | high    |   1 | wide     | 5.17 (5.17–5.19), 0%    | 5.78 (5.75–5.79), 1%    | 3.63 (3.60–3.64), 1%    | 5.93 (5.91–5.97), 1%    |   0.18 |    62 | 1,307,940 |
| college-day   | high    |   2 | pressBox | 11.93 (11.93–11.94), 0% | 11.20 (11.18–11.21), 0% | 7.48 (7.46–7.49), 0%    | 11.35 (11.33–11.36), 0% |   0.18 |    62 | 1,307,940 |
| college-day   | high    |   2 | field    | 14.30 (14.25–14.35), 1% | 11.96 (11.95–12.01), 1% | 7.81 (7.80–7.82), 0%    | 12.22 (12.15–12.41), 2% |   0.17 |    67 | 3,041,508 |
| college-day   | high    |   2 | wide     | 11.91 (11.91–11.93), 0% | 10.77 (10.73–11.12), 4% | 7.30 (7.29–7.30), 0%    | 10.99 (10.99–11.26), 2% |   0.18 |    62 | 1,307,940 |
| college-day   | low     |   1 | pressBox | 2.19 (2.19–2.19), 0%    | 3.16 (3.15–3.16), 0%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   1 | field    | 2.07 (2.07–2.07), 0%    | 3.00 (2.97–3.02), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day   | low     |   1 | wide     | 2.15 (2.15–2.15), 0%    | 3.18 (3.13–3.22), 3%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   2 | pressBox | 2.18 (2.18–2.18), 0%    | 3.16 (3.15–3.17), 0%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   2 | field    | 2.07 (2.07–2.07), 0%    | 3.03 (3.01–3.03), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day   | low     |   2 | wide     | 2.15 (2.15–2.16), 0%    | 3.14 (3.11–3.16), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| pro-dome      | high    |   1 | pressBox | 7.93 (7.92–7.95), 0%    | 8.53 (8.49–8.55), 1%    | 7.95 (7.93–7.98), 1%    | 8.55 (8.51–8.59), 1%    |   0.21 |    70 | 1,416,436 |
| pro-dome      | high    |   1 | field    | 9.23 (9.23–9.25), 0%    | 9.36 (9.32–9.40), 1%    | 9.25 (9.25–9.30), 1%    | 9.28 (9.27–9.31), 0%    |   0.20 |    77 | 3,149,976 |
| pro-dome      | high    |   1 | wide     | 7.39 (7.38–7.41), 0%    | 8.07 (8.06–8.12), 1%    | 7.38 (7.37–7.40), 0%    | 8.08 (8.02–8.12), 1%    |   0.22 |    72 | 1,416,450 |
| pro-dome      | high    |   2 | pressBox | 17.36 (17.33–17.36), 0% | 16.47 (16.44–16.49), 0% | 17.32 (17.31–17.34), 0% | 16.44 (16.42–16.46), 0% |   0.20 |    70 | 1,416,436 |
| pro-dome      | high    |   2 | field    | 19.54 (19.51–19.55), 0% | 17.53 (17.46–17.82), 2% | 19.51 (19.47–19.54), 0% | 17.45 (17.43–17.74), 2% |   0.19 |    77 | 3,149,976 |
| pro-dome      | high    |   2 | wide     | 16.70 (16.69–16.70), 0% | 15.98 (15.91–16.33), 3% | 16.66 (16.65–16.66), 0% | 16.00 (15.88–16.32), 3% |   0.22 |    72 | 1,416,450 |
| pro-dome      | low     |   1 | pressBox | 4.53 (4.52–4.55), 1%    | 5.37 (5.35–5.43), 2%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome      | low     |   1 | field    | 4.12 (4.10–4.12), 0%    | 5.01 (4.98–5.09), 2%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   1 | wide     | 4.51 (4.50–4.55), 1%    | 5.42 (5.38–5.45), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   2 | pressBox | 4.53 (4.53–4.55), 0%    | 5.38 (5.36–5.42), 1%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome      | low     |   2 | field    | 4.13 (4.12–4.13), 0%    | 5.00 (5.00–5.00), 0%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   2 | wide     | 4.53 (4.52–4.60), 2%    | 5.41 (5.39–5.52), 2%    | –                       | –                       |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue         | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ------------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night      | high    |   1 |        100 |       40 |       95 |      310.1 |            97.8 |      21.7 |      71.1 |                     82 |
| hs-night      | high    |   2 |        100 |       40 |       95 |      412.8 |           382.5 |      21.7 |     284.6 |                     82 |
| hs-night      | low     |   1 |         51 |       23 |       39 |      204.1 |               3 |       5.3 |      71.1 |                     45 |
| hs-night      | low     |   2 |         51 |       23 |       39 |      204.1 |               3 |       5.3 |      71.1 |                     45 |
| college-night | high    |   1 |         93 |       35 |       68 |      279.3 |            97.8 |      26.9 |      71.1 |                     73 |
| college-night | high    |   2 |         93 |       35 |       68 |        382 |           382.5 |      26.9 |     284.6 |                     73 |
| college-night | low     |   1 |         51 |       23 |       39 |      218.1 |               3 |       8.8 |      71.1 |                     45 |
| college-night | low     |   2 |         51 |       23 |       39 |      218.1 |               3 |       8.8 |      71.1 |                     45 |
| college-day   | high    |   1 |         91 |       26 |       72 |      277.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day   | high    |   2 |         91 |       26 |       72 |      277.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day   | low     |   1 |         50 |       23 |       38 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day   | low     |   2 |         50 |       23 |       38 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| pro-dome      | high    |   1 |         89 |       25 |       85 |      252.2 |               3 |        28 |      71.1 |                     70 |
| pro-dome      | high    |   2 |         89 |       25 |       85 |      252.2 |               3 |        28 |     284.6 |                     70 |
| pro-dome      | low     |   1 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |
| pro-dome      | low     |   2 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1      | 1987.60 (1984.70–2006.10) | 141.00 (140.60–156.40) | 151.60 (151.40–166.80) |       95 | 0, 0, 0    |
| hs-night--high--dpr2      | 2009.80 (1989.40–2022.90) | 140.00 (139.20–140.80) | 152.20 (150.50–154.10) |       95 | 0, 0, 0    |
| hs-night--low--dpr1       | 1253.00 (1246.40–1574.70) | 137.40 (133.90–137.90) | 143.10 (139.90–144.20) |       39 | 0, 0, 0    |
| hs-night--low--dpr2       | 1252.90 (1249.40–1259.40) | 132.90 (131.50–135.10) | 138.90 (137.20–141.30) |       39 | 0, 0, 0    |
| college-night--high--dpr1 | 1589.50 (1558.90–1592.50) | 139.80 (139.00–140.10) | 151.10 (151.00–151.90) |       68 | 0, 0, 0    |
| college-night--high--dpr2 | 1592.30 (1590.70–1592.90) | 139.90 (139.50–141.50) | 151.20 (150.30–154.10) |       68 | 0, 0, 0    |
| college-night--low--dpr1  | 1165.30 (1142.20–1184.20) | 136.80 (135.00–137.00) | 142.90 (141.00–144.00) |       39 | 0, 0, 0    |
| college-night--low--dpr2  | 1149.70 (1149.60–1164.80) | 134.50 (133.30–135.30) | 140.20 (139.30–141.70) |       39 | 0, 0, 0    |
| college-day--high--dpr1   | 1594.60 (1561.60–1638.90) | 143.50 (143.20–143.80) | 240.90 (233.50–241.70) |       72 | 0, 0, 0    |
| college-day--high--dpr2   | 1569.90 (1568.40–1591.70) | 144.10 (143.90–145.10) | 242.70 (236.80–243.90) |       72 | 0, 0, 0    |
| college-day--low--dpr1    | 1148.80 (1130.90–1179.80) | 132.60 (131.00–133.60) | 184.80 (176.50–187.90) |       38 | 0, 0, 0    |
| college-day--low--dpr2    | 1157.40 (1136.10–1160.50) | 132.10 (132.10–133.50) | 186.70 (184.40–189.90) |       38 | 0, 0, 0    |
| pro-dome--high--dpr1      | 1624.90 (1618.00–1849.40) | 150.00 (142.30–151.80) | 163.60 (161.80–166.80) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2      | 1618.50 (1601.40–1626.60) | 151.00 (149.90–153.40) | 162.60 (161.80–165.50) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1       | 1137.10 (1129.30–1138.60) | 135.20 (134.90–137.80) | 238.70 (236.40–242.10) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2       | 1126.10 (1125.80–1127.20) | 133.80 (133.00–134.60) | 239.40 (233.70–242.40) |       64 | 0, 0, 0    |
