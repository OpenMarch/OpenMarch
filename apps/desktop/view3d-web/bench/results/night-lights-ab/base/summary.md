# 3D View bench: base 3d_perf-harness-67ab4571

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `67ab4571d6`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 1.68, 1.56, 1.65 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T07:09:43.811Z, took 3908 s

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue         | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ------------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night      | high    |   1 | pressBox | 5.63 (5.61–5.64), 1%    | 6.65 (6.60–6.68), 1%    | 5.63 (5.59–5.63), 1%    | 6.62 (6.57–6.65), 1%    |   0.20 |    69 | 1,127,144 |
| hs-night      | high    |   1 | field    | 6.79 (6.77–6.79), 0%    | 7.59 (7.56–7.64), 1%    | 6.79 (6.75–6.82), 1%    | 7.55 (7.54–7.65), 1%    |   0.20 |    73 | 2,860,670 |
| hs-night      | high    |   1 | wide     | 5.01 (4.99–5.01), 0%    | 6.05 (6.02–6.16), 2%    | 4.98 (4.97–4.99), 0%    | 6.03 (6.02–6.11), 2%    |   0.20 |    70 | 1,127,182 |
| hs-night      | high    |   2 | pressBox | 13.67 (13.60–13.68), 1% | 14.00 (13.98–14.03), 0% | 13.64 (13.63–13.64), 0% | 14.00 (13.99–14.03), 0% |   0.21 |    69 | 1,127,144 |
| hs-night      | high    |   2 | field    | 15.16 (15.16–15.18), 0% | 15.26 (15.23–15.33), 1% | 15.15 (15.12–15.17), 0% | 15.25 (15.22–15.29), 1% |   0.20 |    73 | 2,860,670 |
| hs-night      | high    |   2 | wide     | 13.37 (13.28–13.44), 1% | 13.68 (13.67–13.71), 0% | 13.39 (13.34–13.41), 1% | 13.66 (13.64–13.74), 1% |   0.21 |    70 | 1,127,182 |
| hs-night      | low     |   1 | pressBox | 3.07 (3.06–3.07), 0%    | 3.99 (3.96–4.06), 2%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night      | low     |   1 | field    | 2.90 (2.90–2.90), 0%    | 3.92 (3.89–3.95), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night      | low     |   1 | wide     | 2.94 (2.94–2.95), 0%    | 3.93 (3.92–3.93), 0%    | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night      | low     |   2 | pressBox | 3.06 (3.06–3.07), 0%    | 3.99 (3.97–3.99), 1%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night      | low     |   2 | field    | 2.90 (2.89–2.91), 1%    | 3.91 (3.90–3.91), 0%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night      | low     |   2 | wide     | 2.95 (2.94–2.96), 1%    | 3.97 (3.94–3.98), 1%    | –                       | –                       |   0.11 |    42 |   729,366 |
| college-night | high    |   1 | pressBox | 6.35 (6.32–6.35), 0%    | 7.24 (7.22–7.27), 1%    | 6.33 (6.32–6.35), 0%    | 7.22 (7.21–7.25), 1%    |   0.17 |    62 | 1,307,940 |
| college-night | high    |   1 | field    | 7.68 (7.67–7.69), 0%    | 8.29 (8.25–8.31), 1%    | 7.69 (7.69–7.71), 0%    | 8.27 (8.23–8.27), 0%    |   0.16 |    67 | 3,041,508 |
| college-night | high    |   1 | wide     | 6.01 (6.00–6.01), 0%    | 6.71 (6.71–6.73), 0%    | 6.02 (6.00–6.02), 0%    | 6.69 (6.69–6.70), 0%    |   0.17 |    62 | 1,307,940 |
| college-night | high    |   2 | pressBox | 14.55 (14.54–14.56), 0% | 14.33 (14.33–14.36), 0% | 14.56 (14.55–14.57), 0% | 14.37 (14.35–14.52), 1% |   0.17 |    62 | 1,307,940 |
| college-night | high    |   2 | field    | 16.14 (16.14–16.22), 1% | 15.18 (15.15–15.21), 0% | 16.15 (16.12–16.18), 0% | 15.14 (15.13–15.19), 0% |   0.17 |    67 | 3,041,508 |
| college-night | high    |   2 | wide     | 14.21 (14.21–14.22), 0% | 13.80 (13.78–13.85), 1% | 14.22 (14.20–14.23), 0% | 13.75 (13.71–13.82), 1% |   0.17 |    62 | 1,307,940 |
| college-night | low     |   1 | pressBox | 3.51 (3.51–3.52), 0%    | 4.42 (4.38–4.43), 1%    | –                       | –                       |   0.12 |    44 |   803,930 |
| college-night | low     |   1 | field    | 3.26 (3.26–3.26), 0%    | 4.15 (4.14–4.16), 0%    | –                       | –                       |   0.11 |    42 |   803,916 |
| college-night | low     |   1 | wide     | 3.42 (3.41–3.43), 0%    | 4.35 (4.34–4.41), 2%    | –                       | –                       |   0.12 |    44 |   803,930 |
| college-night | low     |   2 | pressBox | 3.51 (3.49–3.51), 1%    | 4.46 (4.41–4.47), 1%    | –                       | –                       |   0.12 |    44 |   803,930 |
| college-night | low     |   2 | field    | 3.26 (3.26–3.26), 0%    | 4.16 (4.11–4.16), 1%    | –                       | –                       |   0.11 |    42 |   803,916 |
| college-night | low     |   2 | wide     | 3.42 (3.41–3.43), 1%    | 4.35 (4.32–4.35), 1%    | –                       | –                       |   0.12 |    44 |   803,930 |
| college-day   | high    |   1 | pressBox | 5.37 (5.34–5.39), 1%    | 6.18 (6.06–6.55), 8%    | 3.88 (3.88–3.88), 0%    | 6.33 (6.30–6.74), 7%    |   0.18 |    62 | 1,307,940 |
| college-day   | high    |   1 | field    | 7.40 (7.39–7.43), 0%    | 7.15 (7.15–7.18), 1%    | 4.89 (4.89–4.91), 0%    | 7.33 (7.32–7.34), 0%    |   0.17 |    67 | 3,041,508 |
| college-day   | high    |   1 | wide     | 5.15 (5.15–5.16), 0%    | 5.74 (5.72–5.79), 1%    | 3.61 (3.61–3.61), 0%    | 5.91 (5.90–6.02), 2%    |   0.17 |    62 | 1,307,940 |
| college-day   | high    |   2 | pressBox | 11.88 (11.84–11.90), 1% | 11.15 (11.12–11.15), 0% | 7.45 (7.43–7.46), 0%    | 11.34 (11.30–11.35), 0% |   0.18 |    62 | 1,307,940 |
| college-day   | high    |   2 | field    | 14.30 (14.27–14.34), 1% | 11.99 (11.98–12.11), 1% | 7.79 (7.79–7.80), 0%    | 12.15 (12.08–12.28), 2% |   0.17 |    67 | 3,041,508 |
| college-day   | high    |   2 | wide     | 11.88 (11.85–11.88), 0% | 10.76 (10.74–10.77), 0% | 7.26 (7.25–7.27), 0%    | 10.93 (10.92–10.99), 1% |   0.18 |    62 | 1,307,940 |
| college-day   | low     |   1 | pressBox | 2.16 (2.15–2.17), 1%    | 3.14 (3.14–3.15), 0%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   1 | field    | 2.06 (2.06–2.06), 0%    | 3.01 (2.96–3.02), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day   | low     |   1 | wide     | 2.13 (2.13–2.14), 0%    | 3.13 (3.12–3.15), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   2 | pressBox | 2.17 (2.16–2.17), 0%    | 3.17 (3.12–3.17), 2%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day   | low     |   2 | field    | 2.06 (2.06–2.07), 0%    | 3.00 (2.97–3.00), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day   | low     |   2 | wide     | 2.13 (2.13–2.14), 0%    | 3.12 (3.11–3.14), 1%    | –                       | –                       |   0.10 |    44 |   803,930 |
| pro-dome      | high    |   1 | pressBox | 7.93 (7.92–7.97), 1%    | 8.51 (8.51–8.54), 0%    | 7.93 (7.93–7.94), 0%    | 8.53 (8.46–8.57), 1%    |   0.21 |    70 | 1,416,436 |
| pro-dome      | high    |   1 | field    | 9.24 (9.23–9.27), 0%    | 9.35 (9.34–9.36), 0%    | 9.25 (9.24–9.28), 0%    | 9.32 (9.31–9.39), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome      | high    |   1 | wide     | 7.38 (7.35–7.38), 0%    | 8.07 (8.07–8.09), 0%    | 7.35 (7.34–7.36), 0%    | 8.06 (8.05–8.08), 0%    |   0.21 |    72 | 1,416,450 |
| pro-dome      | high    |   2 | pressBox | 17.27 (17.26–17.31), 0% | 16.39 (16.36–16.43), 0% | 17.31 (17.23–17.33), 1% | 16.41 (16.37–16.42), 0% |   0.20 |    70 | 1,416,436 |
| pro-dome      | high    |   2 | field    | 19.41 (19.40–19.51), 1% | 17.44 (17.42–17.47), 0% | 19.41 (19.40–19.42), 0% | 17.42 (17.38–17.45), 0% |   0.19 |    77 | 3,149,976 |
| pro-dome      | high    |   2 | wide     | 16.73 (16.63–16.73), 1% | 15.91 (15.83–15.92), 1% | 16.69 (16.64–16.71), 0% | 15.86 (15.83–15.88), 0% |   0.21 |    72 | 1,416,450 |
| pro-dome      | low     |   1 | pressBox | 4.52 (4.52–4.52), 0%    | 5.37 (5.35–5.40), 1%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome      | low     |   1 | field    | 4.11 (4.11–4.11), 0%    | 4.98 (4.94–5.00), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   1 | wide     | 4.50 (4.49–4.50), 0%    | 5.38 (5.33–5.60), 5%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   2 | pressBox | 4.51 (4.50–4.51), 0%    | 5.34 (5.32–5.37), 1%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome      | low     |   2 | field    | 4.10 (4.10–4.11), 0%    | 4.98 (4.95–4.99), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome      | low     |   2 | wide     | 4.49 (4.48–4.51), 1%    | 5.40 (5.38–5.42), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue         | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ------------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night      | high    |   1 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |      71.1 |                     69 |
| hs-night      | high    |   2 |         94 |       25 |       85 |      275.5 |               3 |      21.7 |     284.6 |                     69 |
| hs-night      | low     |   1 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| hs-night      | low     |   2 |         46 |       19 |       35 |      203.7 |               3 |       5.3 |      71.1 |                     42 |
| college-night | high    |   1 |         91 |       24 |       61 |      245.1 |               3 |      26.9 |      71.1 |                     62 |
| college-night | high    |   2 |         91 |       24 |       61 |      245.1 |               3 |      26.9 |     284.6 |                     62 |
| college-night | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-night | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day   | high    |   1 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day   | high    |   2 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day   | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day   | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.8 |      71.1 |                     44 |
| pro-dome      | high    |   1 |         89 |       25 |       85 |      252.2 |               3 |        28 |      71.1 |                     70 |
| pro-dome      | high    |   2 |         89 |       25 |       85 |      252.2 |               3 |        28 |     284.6 |                     70 |
| pro-dome      | low     |   1 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |
| pro-dome      | low     |   2 |         43 |       19 |       64 |      195.8 |               3 |      10.5 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1      | 1958.00 (1955.10–1973.30) | 144.20 (143.60–153.30) | 258.90 (256.30–266.40) |       85 | 0, 0, 0    |
| hs-night--high--dpr2      | 1962.60 (1955.80–1969.30) | 144.90 (144.00–150.10) | 264.70 (258.70–272.60) |       85 | 0, 0, 0    |
| hs-night--low--dpr1       | 1246.40 (1227.20–1256.20) | 136.10 (134.10–136.70) | 142.60 (140.10–142.80) |       35 | 0, 0, 0    |
| hs-night--low--dpr2       | 1237.70 (1232.00–1241.90) | 134.20 (132.90–135.70) | 140.90 (138.50–141.80) |       35 | 0, 0, 0    |
| college-night--high--dpr1 | 1583.50 (1566.90–1583.90) | 140.40 (139.50–142.70) | 226.60 (220.70–237.60) |       61 | 0, 0, 0    |
| college-night--high--dpr2 | 1559.10 (1548.90–1561.90) | 143.00 (142.40–145.30) | 229.40 (228.20–230.70) |       61 | 0, 0, 0    |
| college-night--low--dpr1  | 1146.60 (1142.80–1166.00) | 134.50 (133.40–134.90) | 140.90 (139.60–141.10) |       37 | 0, 0, 0    |
| college-night--low--dpr2  | 1149.70 (1136.70–1155.20) | 135.10 (132.30–136.60) | 141.30 (138.20–142.70) |       37 | 0, 0, 0    |
| college-day--high--dpr1   | 1584.30 (1579.20–1588.70) | 142.70 (140.90–143.00) | 237.60 (229.90–239.30) |       70 | 0, 0, 0    |
| college-day--high--dpr2   | 1569.40 (1563.40–1589.20) | 146.20 (143.60–152.10) | 241.30 (240.10–248.10) |       70 | 0, 0, 0    |
| college-day--low--dpr1    | 1135.00 (1134.60–1199.00) | 130.80 (130.00–131.80) | 181.60 (180.80–182.40) |       37 | 0, 0, 0    |
| college-day--low--dpr2    | 1141.90 (1134.40–1153.10) | 132.30 (130.70–132.50) | 183.30 (170.60–184.10) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1      | 1629.40 (1609.80–1633.70) | 153.50 (150.30–162.00) | 262.30 (200.50–265.40) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2      | 1622.90 (1611.90–1633.60) | 151.40 (149.80–154.90) | 318.30 (305.80–318.80) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1       | 1132.70 (1130.50–1139.10) | 136.00 (133.70–136.50) | 231.60 (223.80–235.70) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2       | 1136.60 (1124.30–1143.40) | 135.40 (133.50–135.40) | 232.80 (230.70–242.00) |       64 | 0, 0, 0    |
