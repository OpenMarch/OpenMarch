# 3D View bench: feature 3d_sun-shadow-fog-11101122

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/sun-shadow-fog` at `111011228a`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.85, 1.85, 3.06 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T05:06:45.087Z, took 3745 s

**Warnings**

- college-day--high--dpr1--field playingSynced: rounds spread 10.01% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| college-day | high    |   1 | pressBox | 5.41 (5.40–5.41), 0%    | 6.19 (6.10–6.64), 9%    | 4.38 (4.38–4.41), 1%    | 6.80 (6.76–7.34), 9%    |   0.18 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.47 (7.45–7.47), 0%    | 7.21 (7.17–7.76), 8%    | 5.38 (5.37–5.42), 1%    | 7.92 (7.86–8.65), 10%   |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.20 (5.19–5.21), 0%    | 5.89 (5.79–6.10), 5%    | 4.13 (4.12–4.15), 1%    | 6.44 (6.42–6.89), 7%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 12.02 (11.97–12.02), 0% | 11.26 (11.19–11.70), 5% | 7.95 (7.92–7.96), 0%    | 11.94 (11.84–12.41), 5% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.53 (14.48–14.61), 1% | 12.05 (12.03–12.54), 4% | 8.30 (8.28–8.34), 1%    | 12.96 (12.76–13.28), 4% |   0.18 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.96 (11.91–11.96), 0% | 10.84 (10.76–10.85), 1% | 7.78 (7.75–7.78), 0%    | 11.59 (11.50–11.70), 2% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.18 (2.18–2.19), 0%    | 3.18 (3.16–3.18), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.08 (2.08–2.13), 3%    | 3.02 (3.02–3.05), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.15 (2.15–2.15), 0%    | 3.16 (3.12–3.17), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.18 (2.18–2.18), 0%    | 3.15 (3.15–3.17), 0%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.08 (2.07–2.08), 0%    | 3.00 (2.98–3.01), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.15 (2.15–2.15), 0%    | 3.15 (3.14–3.18), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| hs-day      | high    |   1 | pressBox | 4.48 (4.47–4.49), 0%    | 5.52 (5.50–5.56), 1%    | 3.90 (3.90–3.91), 0%    | 5.97 (5.97–5.98), 0%    |   0.21 |    68 | 1,126,928 |
| hs-day      | high    |   1 | field    | 6.42 (6.41–6.42), 0%    | 6.80 (6.79–6.88), 1%    | 4.97 (4.96–4.97), 0%    | 7.23 (7.21–7.25), 1%    |   0.20 |    72 | 2,860,454 |
| hs-day      | high    |   1 | wide     | 4.10 (4.10–4.10), 0%    | 5.32 (5.31–5.32), 0%    | 3.74 (3.74–3.75), 0%    | 5.73 (5.71–5.74), 1%    |   0.21 |    69 | 1,126,966 |
| hs-day      | high    |   2 | pressBox | 10.30 (10.26–10.31), 1% | 10.97 (10.93–10.98), 0% | 7.99 (7.98–7.99), 0%    | 11.41 (11.38–11.45), 1% |   0.21 |    68 | 1,126,928 |
| hs-day      | high    |   2 | field    | 13.38 (13.36–13.39), 0% | 12.56 (12.55–12.57), 0% | 8.90 (8.90–8.91), 0%    | 13.00 (12.97–13.05), 1% |   0.20 |    72 | 2,860,454 |
| hs-day      | high    |   2 | wide     | 10.13 (10.10–10.14), 0% | 11.07 (11.05–11.14), 1% | 8.09 (8.09–8.09), 0%    | 11.47 (11.45–11.60), 1% |   0.22 |    69 | 1,126,966 |
| hs-day      | low     |   1 | pressBox | 1.92 (1.91–1.92), 0%    | 2.90 (2.85–2.92), 2%    | –                       | –                       |   0.10 |    42 |   729,330 |
| hs-day      | low     |   1 | field    | 1.86 (1.86–1.97), 6%    | 2.90 (2.89–3.07), 6%    | –                       | –                       |   0.10 |    39 |   729,274 |
| hs-day      | low     |   1 | wide     | 1.82 (1.82–1.83), 1%    | 2.82 (2.81–2.98), 6%    | –                       | –                       |   0.10 |    42 |   729,366 |
| hs-day      | low     |   2 | pressBox | 1.92 (1.91–1.92), 1%    | 2.88 (2.87–2.89), 1%    | –                       | –                       |   0.10 |    42 |   729,330 |
| hs-day      | low     |   2 | field    | 1.86 (1.86–1.87), 0%    | 2.87 (2.87–2.88), 0%    | –                       | –                       |   0.10 |    39 |   729,274 |
| hs-day      | low     |   2 | wide     | 1.82 (1.82–1.82), 0%    | 2.83 (2.81–2.88), 2%    | –                       | –                       |   0.10 |    42 |   729,366 |
| hs-night    | high    |   1 | pressBox | 5.64 (5.63–5.68), 1%    | 6.71 (6.64–6.73), 1%    | 5.64 (5.63–5.67), 1%    | 6.64 (6.61–6.72), 2%    |   0.20 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.81 (6.80–6.87), 1%    | 7.66 (7.64–7.67), 0%    | 6.80 (6.79–6.85), 1%    | 7.61 (7.58–7.66), 1%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 5.04 (5.01–5.07), 1%    | 6.11 (6.07–6.13), 1%    | 5.01 (5.00–5.04), 1%    | 6.01 (5.98–6.07), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.69 (13.53–13.69), 1% | 14.10 (14.04–14.14), 1% | 13.67 (13.67–13.69), 0% | 14.05 (14.02–14.25), 2% |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.21 (15.18–15.23), 0% | 15.34 (15.27–15.37), 1% | 15.20 (15.18–15.26), 1% | 15.28 (15.26–15.38), 1% |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.42 (13.37–13.46), 1% | 13.69 (13.58–13.74), 1% | 13.39 (13.31–13.43), 1% | 13.70 (13.62–13.77), 1% |   0.21 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.06 (3.05–3.08), 1%    | 4.00 (3.99–4.02), 1%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.91 (2.90–2.91), 1%    | 3.92 (3.89–3.98), 2%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.95 (2.94–2.96), 1%    | 3.93 (3.93–3.97), 1%    | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.07 (3.05–3.08), 1%    | 4.02 (3.99–4.03), 1%    | –                       | –                       |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.91 (2.90–2.92), 1%    | 3.89 (3.89–3.95), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.96 (2.95–2.97), 1%    | 3.97 (3.94–3.98), 1%    | –                       | –                       |   0.11 |    42 |   729,366 |
| pro-dome    | high    |   1 | pressBox | 7.94 (7.92–7.96), 0%    | 8.52 (8.48–8.57), 1%    | 7.93 (7.93–7.97), 1%    | 8.51 (8.46–8.58), 1%    |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.31 (9.29–9.31), 0%    | 9.39 (9.38–9.43), 1%    | 9.31 (9.28–9.34), 1%    | 9.38 (9.35–9.42), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.36 (7.35–7.37), 0%    | 8.06 (8.05–8.08), 0%    | 7.36 (7.35–7.39), 1%    | 8.05 (8.03–8.06), 0%    |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.36 (17.27–17.37), 1% | 16.56 (16.46–16.56), 1% | 17.30 (17.29–17.34), 0% | 16.41 (16.40–16.43), 0% |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.65 (19.59–19.70), 1% | 17.67 (17.59–17.67), 0% | 19.60 (19.52–19.63), 1% | 17.59 (17.56–17.66), 1% |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.67 (16.64–16.67), 0% | 16.03 (15.88–16.03), 1% | 16.65 (16.64–16.66), 0% | 15.93 (15.89–15.95), 0% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.52 (4.50–4.53), 1%    | 5.36 (5.36–5.38), 0%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.13 (4.13–4.15), 1%    | 5.02 (5.02–5.12), 2%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.51 (4.50–4.53), 1%    | 5.39 (5.36–5.39), 1%    | –                       | –                       |   0.11 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.53 (4.53–4.54), 0%    | 5.36 (5.36–5.37), 0%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.14 (4.14–4.14), 0%    | 5.02 (5.00–5.03), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.51 (4.51–4.51), 0%    | 5.41 (5.39–5.43), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| college-day | high    |   1 |         91 |       26 |       71 |      323.9 |               3 |      26.9 |      71.1 |                     86 |
| college-day | high    |   2 |         91 |       26 |       71 |      323.9 |               3 |      26.9 |     284.6 |                     86 |
| college-day | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| hs-day      | high    |   1 |         94 |       27 |       94 |      311.1 |               3 |      21.7 |      71.1 |                     95 |
| hs-day      | high    |   2 |         94 |       27 |       94 |      311.1 |               3 |      21.7 |     284.6 |                     95 |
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
| college-day--high--dpr1 | 1586.00 (1565.70–1636.80) | 145.00 (144.20–158.80) | 240.10 (238.70–242.10) |       71 | 0, 0, 0    |
| college-day--high--dpr2 | 1585.40 (1567.60–1587.50) | 147.40 (146.60–149.20) | 241.50 (236.50–242.90) |       71 | 0, 0, 0    |
| college-day--low--dpr1  | 1151.10 (1134.90–1151.20) | 132.20 (130.80–142.10) | 179.50 (171.80–193.90) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1144.50 (1137.80–1150.30) | 132.10 (129.90–132.50) | 180.10 (170.30–180.50) |       37 | 0, 0, 0    |
| hs-day--high--dpr1      | 1964.50 (1960.90–1986.40) | 146.90 (146.20–148.20) | 259.20 (206.70–261.20) |       94 | 0, 0, 0    |
| hs-day--high--dpr2      | 1976.10 (1960.60–1986.50) | 147.90 (144.80–150.60) | 271.90 (267.50–273.40) |       94 | 0, 0, 0    |
| hs-day--low--dpr1       | 1230.10 (1220.80–1667.90) | 134.70 (131.70–135.70) | 183.70 (179.10–186.60) |       35 | 0, 0, 0    |
| hs-day--low--dpr2       | 1218.40 (1217.50–1218.50) | 132.20 (132.20–133.00) | 179.80 (171.50–181.10) |       35 | 0, 0, 0    |
| hs-night--high--dpr1    | 1958.20 (1922.10–2004.00) | 144.40 (140.30–147.30) | 257.20 (254.80–261.00) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1962.80 (1939.90–1964.90) | 142.60 (140.90–144.20) | 263.10 (262.70–263.40) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1227.40 (1221.60–1234.10) | 135.00 (133.90–185.70) | 140.90 (139.80–191.60) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1225.20 (1220.40–1228.50) | 134.70 (133.50–134.90) | 140.50 (139.30–141.00) |       35 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1610.20 (1600.50–2304.80) | 150.70 (149.20–401.40) | 262.30 (261.40–463.00) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1626.40 (1621.00–1633.60) | 153.00 (151.90–153.50) | 309.30 (294.10–310.20) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1128.30 (1123.30–1134.90) | 135.50 (135.20–347.00) | 233.30 (232.20–392.40) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1132.40 (1129.90–1136.60) | 133.90 (133.60–135.70) | 232.00 (231.10–236.80) |       64 | 0, 0, 0    |
