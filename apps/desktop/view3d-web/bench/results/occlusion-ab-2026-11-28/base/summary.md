# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.02, 2.91, 3.26 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-28T10:57:23.764Z, took 2898 s

**Warnings**

- load average 3.0 on 10 CPUs at start: other work may skew the numbers
- hs-night--low--dpr1--field stillSynced: rounds spread 12.98% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 11.07% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.62 (5.61–5.62), 0%    | 6.77 (6.59–6.79), 3%    | 5.61 (5.60–5.62), 0%    | 6.63 (6.59–6.64), 1%    |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.79 (6.78–6.79), 0%    | 7.58 (7.54–7.59), 1%    | 6.78 (6.76–6.78), 0%    | 7.58 (7.54–7.58), 1%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 4.98 (4.97–4.99), 0%    | 6.03 (6.00–6.15), 2%    | 4.99 (4.97–5.00), 1%    | 6.00 (5.99–6.04), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.63 (13.62–13.64), 0% | 14.03 (13.98–14.06), 1% | 13.63 (13.57–13.64), 1% | 13.98 (13.95–14.01), 0% |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.14 (15.05–15.18), 1% | 15.26 (15.18–15.26), 1% | 15.17 (15.05–15.17), 1% | 15.23 (15.14–15.31), 1% |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.36 (13.35–13.37), 0% | 13.64 (13.63–13.66), 0% | 13.35 (13.34–13.36), 0% | 13.64 (13.55–13.66), 1% |   0.22 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.05 (3.05–3.06), 1%    | 4.05 (3.98–4.27), 7%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.90 (2.89–2.90), 0%    | 3.93 (3.91–4.42), 13%   | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.94 (2.93–2.95), 1%    | 4.00 (3.94–4.38), 11%   | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.06 (3.06–3.06), 0%    | 3.99 (3.98–4.00), 0%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.91 (2.89–2.91), 1%    | 3.91 (3.90–3.92), 0%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.93 (2.93–2.95), 1%    | 3.96 (3.93–3.99), 2%    | –                       | –                       |   0.11 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.38 (5.37–5.39), 0%    | 6.12 (6.07–6.54), 8%    | 3.89 (3.88–3.89), 0%    | 6.32 (6.25–6.71), 7%    |   0.18 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.40 (7.39–7.44), 1%    | 7.22 (7.14–7.60), 6%    | 4.90 (4.89–4.91), 0%    | 7.35 (7.31–7.82), 7%    |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.17 (5.16–5.18), 0%    | 5.81 (5.74–6.29), 9%    | 3.62 (3.61–3.62), 0%    | 5.98 (5.97–6.44), 8%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 11.91 (11.89–11.92), 0% | 11.16 (11.08–11.25), 2% | 7.43 (7.43–7.45), 0%    | 11.38 (11.35–11.39), 0% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.30 (14.28–14.35), 0% | 12.03 (12.02–12.09), 1% | 7.78 (7.78–7.80), 0%    | 12.16 (12.10–12.18), 1% |   0.17 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.90 (11.89–11.91), 0% | 10.72 (10.72–10.72), 0% | 7.26 (7.25–7.26), 0%    | 10.98 (10.96–10.99), 0% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.17 (2.16–2.17), 0%    | 3.14 (3.13–3.16), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.06 (2.06–2.07), 0%    | 3.02 (2.99–3.03), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.14), 1%    | 3.18 (3.13–3.18), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.17 (2.16–2.17), 0%    | 3.16 (3.15–3.17), 1%    | –                       | –                       |   0.10 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.06 (2.06–2.06), 0%    | 2.99 (2.96–3.01), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.13 (2.12–2.13), 1%    | 3.15 (3.15–3.17), 1%    | –                       | –                       |   0.10 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 7.90 (7.89–7.94), 1%    | 8.52 (8.50–8.55), 1%    | 7.90 (7.89–7.94), 1%    | 8.47 (8.47–8.49), 0%    |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.22 (9.22–9.24), 0%    | 9.33 (9.30–9.35), 0%    | 9.22 (9.21–9.23), 0%    | 9.30 (9.23–9.32), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.34 (7.33–7.40), 1%    | 8.03 (7.99–8.04), 1%    | 7.33 (7.33–7.37), 1%    | 8.06 (7.98–8.06), 1%    |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.35 (17.25–17.42), 1% | 16.63 (16.37–16.68), 2% | 17.34 (17.26–17.37), 1% | 16.37 (16.36–16.45), 1% |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.47 (19.47–19.50), 0% | 17.51 (17.43–17.62), 1% | 19.45 (19.41–19.57), 1% | 17.43 (17.42–17.62), 1% |   0.20 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.66 (16.60–16.71), 1% | 15.92 (15.85–16.19), 2% | 16.66 (16.61–16.71), 1% | 15.94 (15.81–16.04), 1% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.51 (4.50–4.52), 0%    | 5.37 (5.36–5.38), 0%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.11 (4.10–4.12), 0%    | 4.97 (4.96–4.99), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.50 (4.49–4.50), 0%    | 5.41 (5.40–5.44), 1%    | –                       | –                       |   0.11 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.51 (4.50–4.52), 0%    | 5.38 (5.38–5.38), 0%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.11 (4.10–4.12), 1%    | 4.99 (4.99–5.01), 0%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.50 (4.49–4.51), 0%    | 5.43 (5.40–5.45), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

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
| hs-night--high--dpr1    | 1956.50 (1928.70–1968.20) | 142.60 (142.00–143.00) | 255.90 (255.10–263.40) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1971.30 (1951.40–1984.90) | 142.70 (142.20–143.60) | 256.60 (253.00–260.20) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1248.50 (1244.20–1266.20) | 137.00 (136.00–139.70) | 142.90 (141.90–145.80) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1248.10 (1236.70–1257.30) | 135.50 (134.10–142.30) | 141.60 (140.20–148.70) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1585.50 (1574.30–1621.50) | 142.60 (141.30–143.60) | 222.20 (210.60–240.30) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1600.50 (1590.30–1623.00) | 144.10 (140.40–144.40) | 237.90 (233.10–239.00) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1156.40 (1135.90–1158.80) | 133.50 (130.30–133.50) | 186.30 (182.70–188.00) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1143.90 (1131.90–1145.50) | 130.30 (129.90–139.20) | 178.80 (177.90–185.60) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1626.90 (1577.60–1720.90) | 158.80 (148.90–159.50) | 258.80 (197.50–276.30) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1603.40 (1584.50–1624.20) | 151.10 (149.50–151.60) | 308.00 (306.40–312.50) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1134.40 (1130.60–1137.20) | 134.10 (132.70–137.90) | 232.70 (228.90–232.80) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1133.70 (1129.60–1137.90) | 133.70 (133.60–133.70) | 229.60 (229.30–236.00) |       64 | 0, 0, 0    |
