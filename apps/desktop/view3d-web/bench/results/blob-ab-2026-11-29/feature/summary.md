# 3D View bench: feature 3d_blob-shadows-1a28c664

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/blob-shadows` at `1a28c66478`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.13, 2.34, 2.15 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T06:21:09.067Z, took 2899 s

**Warnings**

- load average 3.1 on 10 CPUs at start: other work may skew the numbers

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.65 (5.63–5.65), 0%    | 6.64 (6.61–6.73), 2%    | 5.65 (5.64–5.66), 0%    | 6.64 (6.63–6.65), 0%    |   0.21 |    69 | 1,122,944 |
| hs-night    | high    |   1 | field    | 6.80 (6.80–6.82), 0%    | 7.62 (7.60–8.00), 5%    | 6.81 (6.79–6.81), 0%    | 7.60 (7.59–8.00), 5%    |   0.21 |    73 | 2,856,470 |
| hs-night    | high    |   1 | wide     | 5.02 (5.01–5.02), 0%    | 6.14 (6.12–6.61), 8%    | 5.00 (5.00–5.03), 1%    | 6.02 (6.01–6.61), 10%   |   0.21 |    70 | 1,122,982 |
| hs-night    | high    |   2 | pressBox | 13.68 (13.66–13.72), 0% | 14.14 (14.13–14.60), 3% | 13.69 (13.67–13.71), 0% | 14.09 (14.05–14.62), 4% |   0.21 |    69 | 1,122,944 |
| hs-night    | high    |   2 | field    | 15.16 (15.10–15.22), 1% | 15.54 (15.33–15.60), 2% | 15.14 (15.14–15.28), 1% | 15.51 (15.37–15.58), 1% |   0.21 |    73 | 2,856,470 |
| hs-night    | high    |   2 | wide     | 13.41 (13.31–13.44), 1% | 13.79 (13.78–14.21), 3% | 13.40 (13.37–13.49), 1% | 13.76 (13.69–14.19), 4% |   0.22 |    70 | 1,122,982 |
| hs-night    | low     |   1 | pressBox | 3.09 (3.08–3.10), 0%    | 4.02 (4.02–4.06), 1%    | –                       | –                       |   0.12 |    42 |   725,130 |
| hs-night    | low     |   1 | field    | 2.93 (2.93–2.94), 0%    | 3.93 (3.92–3.96), 1%    | –                       | –                       |   0.11 |    39 |   725,074 |
| hs-night    | low     |   1 | wide     | 2.97 (2.97–2.97), 0%    | 3.96 (3.94–3.99), 1%    | –                       | –                       |   0.11 |    42 |   725,166 |
| hs-night    | low     |   2 | pressBox | 3.09 (3.09–3.10), 0%    | 4.03 (4.02–4.05), 1%    | –                       | –                       |   0.12 |    42 |   725,130 |
| hs-night    | low     |   2 | field    | 2.93 (2.93–2.94), 0%    | 3.95 (3.94–3.95), 0%    | –                       | –                       |   0.11 |    39 |   725,074 |
| hs-night    | low     |   2 | wide     | 2.97 (2.97–2.97), 0%    | 3.96 (3.96–3.99), 1%    | –                       | –                       |   0.11 |    42 |   725,166 |
| college-day | high    |   1 | pressBox | 5.38 (5.33–5.39), 1%    | 6.11 (6.06–6.17), 2%    | 3.90 (3.87–3.91), 1%    | 6.31 (6.30–6.37), 1%    |   0.18 |    62 | 1,301,940 |
| college-day | high    |   1 | field    | 7.40 (7.39–7.40), 0%    | 7.17 (7.16–7.17), 0%    | 4.90 (4.89–4.93), 1%    | 7.31 (7.30–7.33), 0%    |   0.17 |    67 | 3,035,508 |
| college-day | high    |   1 | wide     | 5.20 (5.17–5.22), 1%    | 5.79 (5.73–5.81), 1%    | 3.62 (3.62–3.64), 1%    | 6.00 (5.92–6.01), 2%    |   0.17 |    62 | 1,301,940 |
| college-day | high    |   2 | pressBox | 11.90 (11.89–11.91), 0% | 11.16 (11.13–11.19), 0% | 7.46 (7.45–7.47), 0%    | 11.32 (11.31–11.36), 0% |   0.18 |    62 | 1,301,940 |
| college-day | high    |   2 | field    | 14.30 (14.29–14.38), 1% | 12.01 (11.99–12.03), 0% | 7.83 (7.80–7.83), 0%    | 12.19 (12.14–12.35), 2% |   0.17 |    67 | 3,035,508 |
| college-day | high    |   2 | wide     | 11.88 (11.85–11.92), 1% | 10.75 (10.74–10.77), 0% | 7.28 (7.27–7.29), 0%    | 10.96 (10.96–10.97), 0% |   0.18 |    62 | 1,301,940 |
| college-day | low     |   1 | pressBox | 2.17 (2.17–2.18), 0%    | 3.16 (3.13–3.16), 1%    | –                       | –                       |   0.11 |    44 |   797,930 |
| college-day | low     |   1 | field    | 2.07 (2.07–2.07), 0%    | 3.00 (2.97–3.02), 2%    | –                       | –                       |   0.10 |    42 |   797,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.14), 0%    | 3.11 (3.10–3.14), 1%    | –                       | –                       |   0.11 |    44 |   797,930 |
| college-day | low     |   2 | pressBox | 2.17 (2.17–2.17), 0%    | 3.12 (3.11–3.13), 1%    | –                       | –                       |   0.11 |    44 |   797,930 |
| college-day | low     |   2 | field    | 2.07 (2.07–2.19), 6%    | 2.96 (2.96–3.22), 9%    | –                       | –                       |   0.10 |    42 |   797,916 |
| college-day | low     |   2 | wide     | 2.13 (2.13–2.14), 0%    | 3.09 (3.09–3.13), 1%    | –                       | –                       |   0.11 |    44 |   797,930 |
| pro-dome    | high    |   1 | pressBox | 7.95 (7.94–7.98), 0%    | 8.59 (8.58–8.61), 0%    | 7.95 (7.94–7.95), 0%    | 8.59 (8.55–8.68), 2%    |   0.21 |    70 | 1,412,236 |
| pro-dome    | high    |   1 | field    | 9.29 (9.29–9.33), 1%    | 9.45 (9.36–9.48), 1%    | 9.30 (9.27–9.37), 1%    | 9.38 (9.33–9.44), 1%    |   0.19 |    77 | 3,145,776 |
| pro-dome    | high    |   1 | wide     | 7.37 (7.36–7.37), 0%    | 8.15 (8.09–8.16), 1%    | 7.38 (7.36–7.40), 1%    | 8.08 (8.07–8.14), 1%    |   0.21 |    72 | 1,412,250 |
| pro-dome    | high    |   2 | pressBox | 17.38 (17.35–17.43), 0% | 16.58 (16.56–16.60), 0% | 17.38 (17.32–17.39), 0% | 16.48 (16.46–16.51), 0% |   0.21 |    70 | 1,412,236 |
| pro-dome    | high    |   2 | field    | 19.48 (19.42–19.59), 1% | 17.57 (17.56–17.61), 0% | 19.55 (19.53–19.58), 0% | 17.59 (17.58–17.59), 0% |   0.19 |    77 | 3,145,776 |
| pro-dome    | high    |   2 | wide     | 16.72 (16.65–16.74), 1% | 15.97 (15.94–16.09), 1% | 16.68 (16.61–16.70), 1% | 16.01 (15.99–16.02), 0% |   0.21 |    72 | 1,412,250 |
| pro-dome    | low     |   1 | pressBox | 4.56 (4.53–4.56), 1%    | 5.38 (5.37–5.53), 3%    | –                       | –                       |   0.12 |    40 |   898,536 |
| pro-dome    | low     |   1 | field    | 4.14 (4.13–4.15), 0%    | 5.01 (5.01–5.03), 0%    | –                       | –                       |   0.12 |    42 |   898,550 |
| pro-dome    | low     |   1 | wide     | 4.54 (4.52–4.54), 0%    | 5.40 (5.38–5.84), 8%    | –                       | –                       |   0.12 |    42 |   898,550 |
| pro-dome    | low     |   2 | pressBox | 4.54 (4.54–4.56), 0%    | 5.36 (5.33–5.41), 1%    | –                       | –                       |   0.11 |    40 |   898,536 |
| pro-dome    | low     |   2 | field    | 4.14 (4.13–4.14), 0%    | 5.02 (5.01–5.06), 1%    | –                       | –                       |   0.12 |    42 |   898,550 |
| pro-dome    | low     |   2 | wide     | 4.52 (4.51–4.55), 1%    | 5.40 (5.38–5.40), 0%    | –                       | –                       |   0.12 |    42 |   898,550 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |         94 |       25 |       85 |      275.5 |               3 |      21.8 |      71.1 |                     69 |
| hs-night    | high    |   2 |         94 |       25 |       85 |      275.5 |               3 |      21.8 |     284.6 |                     69 |
| hs-night    | low     |   1 |         46 |       19 |       35 |      203.7 |               3 |       5.4 |      71.1 |                     42 |
| hs-night    | low     |   2 |         46 |       19 |       35 |      203.7 |               3 |       5.4 |      71.1 |                     42 |
| college-day | high    |   1 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day | high    |   2 |         91 |       26 |       70 |      277.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day | low     |   1 |         50 |       23 |       37 |      218.1 |               3 |       8.9 |      71.1 |                     44 |
| college-day | low     |   2 |         50 |       23 |       37 |      218.1 |               3 |       8.9 |      71.1 |                     44 |
| pro-dome    | high    |   1 |         89 |       25 |       85 |      252.2 |               3 |      28.1 |      71.1 |                     70 |
| pro-dome    | high    |   2 |         89 |       25 |       85 |      252.2 |               3 |      28.1 |     284.6 |                     70 |
| pro-dome    | low     |   1 |         43 |       19 |       64 |      195.9 |               3 |      10.6 |      71.1 |                     40 |
| pro-dome    | low     |   2 |         43 |       19 |       64 |      195.9 |               3 |      10.6 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1    | 1961.00 (1946.50–2028.10) | 145.00 (143.10–146.80) | 266.40 (261.40–270.50) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1981.60 (1946.60–2047.80) | 144.80 (143.90–146.10) | 264.40 (254.30–265.40) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1257.30 (1242.30–1257.50) | 135.70 (135.20–136.10) | 142.50 (142.20–143.50) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1238.30 (1233.90–1241.70) | 135.40 (135.10–135.80) | 142.50 (142.30–142.60) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1581.40 (1575.80–1589.60) | 146.40 (143.40–146.80) | 238.10 (237.40–239.70) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1599.20 (1585.60–1607.80) | 144.80 (144.40–145.00) | 242.40 (235.40–244.60) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1137.70 (1129.40–1145.90) | 132.30 (130.90–132.40) | 181.40 (179.50–183.60) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1130.10 (1128.00–1141.90) | 130.70 (130.60–132.60) | 182.40 (182.00–184.20) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1590.10 (1580.20–1650.00) | 151.60 (149.60–155.20) | 257.90 (256.10–260.80) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1638.20 (1608.80–1717.80) | 151.50 (151.10–153.90) | 307.80 (302.20–314.90) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1131.10 (1124.50–1131.70) | 134.70 (134.40–136.20) | 238.10 (232.40–239.50) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1129.30 (1113.80–1144.20) | 134.30 (134.10–134.30) | 238.00 (230.40–240.40) |       64 | 0, 0, 0    |
