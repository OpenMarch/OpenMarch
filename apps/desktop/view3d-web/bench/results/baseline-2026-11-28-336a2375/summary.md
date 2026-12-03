# 3D View bench: baseline-2026-11-28-336a2375

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/perf-harness` at `336a2375ea`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 2.80, 2.70, 2.73 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-28T09:13:05.102Z, took 1446 s

**Warnings**

- load average 2.8 on 10 CPUs at start: other work may skew the numbers

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.63 (5.60–5.65), 1%    | 6.58 (6.57–6.63), 1%    | 5.62 (5.61–5.62), 0%    | 6.58 (6.55–6.60), 1%    |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.79 (6.79–6.81), 0%    | 7.57 (7.57–7.58), 0%    | 6.78 (6.78–6.80), 0%    | 7.55 (7.55–7.58), 0%    |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 4.99 (4.98–4.99), 0%    | 6.00 (5.98–6.10), 2%    | 4.99 (4.98–4.99), 0%    | 6.02 (5.97–6.03), 1%    |   0.20 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 13.62 (13.61–13.64), 0% | 13.99 (13.93–14.00), 1% | 13.65 (13.59–13.65), 0% | 14.01 (13.96–14.01), 0% |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.14 (15.12–15.16), 0% | 15.17 (15.14–15.26), 1% | 15.14 (15.09–15.17), 1% | 15.18 (15.11–15.25), 1% |   0.20 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.34 (13.32–13.36), 0% | 13.64 (13.58–13.75), 1% | 13.34 (13.34–13.38), 0% | 13.60 (13.58–13.76), 1% |   0.21 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.06 (3.05–3.17), 4%    | 4.02 (4.01–4.16), 4%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 2.90 (2.89–2.92), 1%    | 3.94 (3.90–3.99), 2%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 2.94 (2.94–2.95), 0%    | 3.95 (3.94–3.95), 0%    | –                       | –                       |   0.11 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.06 (3.05–3.07), 1%    | 3.99 (3.99–4.04), 1%    | –                       | –                       |   0.11 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 2.89 (2.89–2.90), 0%    | 3.92 (3.89–3.92), 1%    | –                       | –                       |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 2.94 (2.94–2.95), 0%    | 3.93 (3.92–3.98), 2%    | –                       | –                       |   0.11 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.36 (5.36–5.38), 0%    | 6.07 (6.07–6.09), 0%    | 3.87 (3.87–3.89), 0%    | 6.27 (6.27–6.28), 0%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.41 (7.40–7.42), 0%    | 7.13 (7.09–7.16), 1%    | 4.90 (4.89–4.90), 0%    | 7.29 (7.25–7.33), 1%    |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.16 (5.15–5.19), 1%    | 5.73 (5.72–5.76), 1%    | 3.61 (3.61–3.61), 0%    | 5.89 (5.88–5.94), 1%    |   0.17 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 11.91 (11.91–11.91), 0% | 11.10 (11.09–11.14), 0% | 7.42 (7.42–7.45), 0%    | 11.28 (11.28–11.32), 0% |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.31 (14.26–14.37), 1% | 11.93 (11.92–11.96), 0% | 7.78 (7.78–7.79), 0%    | 12.09 (12.06–12.14), 1% |   0.17 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 11.88 (11.88–11.91), 0% | 10.69 (10.66–10.71), 1% | 7.24 (7.24–7.26), 0%    | 10.94 (10.93–10.95), 0% |   0.18 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.16 (2.16–2.16), 0%    | 3.15 (3.14–3.16), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.06 (2.06–2.06), 0%    | 2.98 (2.97–3.02), 2%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.13 (2.13–2.13), 0%    | 3.13 (3.09–3.14), 1%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.17 (2.16–2.22), 3%    | 3.16 (3.13–3.22), 3%    | –                       | –                       |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.06 (2.06–2.06), 0%    | 2.98 (2.97–3.00), 1%    | –                       | –                       |   0.10 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.13 (2.13–2.13), 0%    | 3.12 (3.12–3.13), 0%    | –                       | –                       |   0.10 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 7.90 (7.89–7.92), 0%    | 8.46 (8.45–8.50), 1%    | 7.90 (7.89–7.92), 0%    | 8.49 (8.39–8.51), 1%    |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.22 (9.21–9.24), 0%    | 9.29 (9.26–9.35), 1%    | 9.24 (9.20–9.24), 0%    | 9.30 (9.24–9.32), 1%    |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.34 (7.32–7.36), 1%    | 8.02 (8.00–8.08), 1%    | 7.34 (7.33–7.35), 0%    | 8.02 (8.00–8.03), 0%    |   0.22 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.29 (17.28–17.30), 0% | 16.36 (16.36–16.43), 0% | 17.29 (17.29–17.30), 0% | 16.34 (16.32–16.38), 0% |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 19.44 (19.44–19.49), 0% | 17.42 (17.40–17.42), 0% | 19.49 (19.43–19.53), 1% | 17.43 (17.39–17.43), 0% |   0.19 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 16.66 (16.62–16.67), 0% | 15.85 (15.84–15.85), 0% | 16.64 (16.62–16.66), 0% | 15.77 (15.77–15.81), 0% |   0.21 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.53 (4.52–4.54), 0%    | 5.34 (5.33–5.38), 1%    | –                       | –                       |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.12 (4.11–4.13), 0%    | 5.02 (4.98–5.04), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.51 (4.51–4.52), 0%    | 5.39 (5.37–5.41), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.51 (4.51–4.52), 0%    | 5.34 (5.33–5.40), 1%    | –                       | –                       |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.10 (4.10–4.12), 0%    | 4.97 (4.93–4.99), 1%    | –                       | –                       |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.50 (4.49–4.51), 1%    | 5.38 (5.36–5.38), 0%    | –                       | –                       |   0.12 |    42 |   902,750 |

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
| hs-night--high--dpr1    | 1959.60 (1957.70–1963.40) | 143.90 (142.20–144.10) | 259.10 (254.60–261.20) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1959.60 (1959.00–1969.10) | 142.40 (142.20–142.90) | 265.10 (252.30–268.00) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1245.30 (1239.90–1264.10) | 136.40 (134.90–138.40) | 142.50 (141.70–144.20) |       35 | 0, 0, 0    |
| hs-night--low--dpr2     | 1239.30 (1233.00–1244.70) | 133.70 (133.40–134.80) | 139.70 (139.60–141.30) |       35 | 0, 0, 0    |
| college-day--high--dpr1 | 1594.00 (1581.30–1604.00) | 144.90 (143.50–151.90) | 237.70 (209.00–247.60) |       70 | 0, 0, 0    |
| college-day--high--dpr2 | 1583.50 (1572.90–1586.00) | 143.80 (143.10–143.90) | 242.90 (236.30–245.60) |       70 | 0, 0, 0    |
| college-day--low--dpr1  | 1147.80 (1142.40–1156.00) | 132.50 (131.30–132.50) | 188.80 (180.60–189.80) |       37 | 0, 0, 0    |
| college-day--low--dpr2  | 1135.50 (1135.10–1136.40) | 132.80 (130.90–136.60) | 180.20 (179.00–185.40) |       37 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1612.30 (1607.90–1640.60) | 152.40 (149.10–163.70) | 260.40 (200.80–267.30) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1632.60 (1624.50–1634.10) | 150.70 (150.70–151.30) | 300.70 (299.30–315.00) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1139.20 (1118.10–1139.90) | 134.60 (134.20–136.90) | 230.50 (216.60–235.30) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1122.90 (1118.70–1133.40) | 134.50 (133.60–134.60) | 233.50 (230.60–237.40) |       64 | 0, 0, 0    |
