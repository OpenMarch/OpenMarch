# 3D View bench: feature 3d_venue-occlusion-21bc6529

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/venue-occlusion` at `21bc652946`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.02, 2.91, 3.26 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-28T10:57:23.764Z, took 2903 s

**Warnings**

- load average 3.0 on 10 CPUs at start: other work may skew the numbers
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 13.74% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 12.01% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced           | Playing, back to back   | Playing, synced         | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.63 (5.59–5.64), 1%    | 6.45 (6.43–6.46), 0%    | 5.61 (5.60–5.62), 0%    | 6.41 (6.39–6.47), 1%    |   0.21 |    70 | 1,127,340 |
| hs-night    | high    |   1 | field    | 6.80 (6.78–6.80), 0%    | 7.60 (7.52–7.61), 1%    | 6.80 (6.78–6.80), 0%    | 7.53 (7.51–7.56), 1%    |   0.20 |    74 | 2,860,866 |
| hs-night    | high    |   1 | wide     | 5.00 (4.99–5.01), 0%    | 6.03 (6.03–6.04), 0%    | 5.00 (5.00–5.00), 0%    | 6.02 (6.01–6.12), 2%    |   0.20 |    71 | 1,127,378 |
| hs-night    | high    |   2 | pressBox | 13.51 (13.47–13.54), 1% | 13.78 (13.70–13.85), 1% | 13.49 (13.46–13.54), 1% | 13.74 (13.69–13.79), 1% |   0.21 |    70 | 1,127,340 |
| hs-night    | high    |   2 | field    | 15.15 (15.13–15.19), 0% | 15.22 (15.21–15.25), 0% | 15.12 (15.11–15.16), 0% | 15.20 (15.18–15.24), 0% |   0.21 |    74 | 2,860,866 |
| hs-night    | high    |   2 | wide     | 13.28 (13.19–13.33), 1% | 13.61 (13.61–13.65), 0% | 13.34 (13.26–13.36), 1% | 13.61 (13.58–13.63), 0% |   0.21 |    71 | 1,127,378 |
| hs-night    | low     |   1 | pressBox | 3.06 (3.06–3.07), 0%    | 4.02 (4.00–4.03), 1%    | –                       | –                       |   0.12 |    43 |   729,526 |
| hs-night    | low     |   1 | field    | 2.90 (2.90–2.90), 0%    | 3.93 (3.92–3.96), 1%    | –                       | –                       |   0.11 |    40 |   729,470 |
| hs-night    | low     |   1 | wide     | 2.94 (2.94–2.95), 0%    | 3.97 (3.92–3.99), 2%    | –                       | –                       |   0.11 |    43 |   729,562 |
| hs-night    | low     |   2 | pressBox | 3.07 (3.06–3.07), 0%    | 4.05 (4.01–4.57), 14%   | –                       | –                       |   0.12 |    43 |   729,526 |
| hs-night    | low     |   2 | field    | 2.89 (2.89–2.90), 0%    | 4.04 (4.01–4.36), 9%    | –                       | –                       |   0.11 |    40 |   729,470 |
| hs-night    | low     |   2 | wide     | 2.95 (2.93–2.96), 1%    | 4.03 (3.93–4.42), 12%   | –                       | –                       |   0.11 |    43 |   729,562 |
| college-day | high    |   1 | pressBox | 5.39 (5.39–5.39), 0%    | 6.10 (6.07–6.13), 1%    | 3.88 (3.86–3.89), 1%    | 6.32 (6.23–6.41), 3%    |   0.18 |    63 | 1,308,038 |
| college-day | high    |   1 | field    | 7.46 (7.45–7.49), 1%    | 7.16 (7.15–7.17), 0%    | 4.89 (4.88–4.91), 1%    | 7.33 (7.32–7.34), 0%    |   0.18 |    68 | 3,041,606 |
| college-day | high    |   1 | wide     | 5.21 (5.19–5.21), 0%    | 5.80 (5.78–6.06), 5%    | 3.61 (3.60–3.64), 1%    | 5.98 (5.92–6.15), 4%    |   0.17 |    63 | 1,308,038 |
| college-day | high    |   2 | pressBox | 11.99 (11.97–12.00), 0% | 11.16 (11.10–11.19), 1% | 7.43 (7.43–7.45), 0%    | 11.36 (11.36–11.39), 0% |   0.19 |    63 | 1,308,038 |
| college-day | high    |   2 | field    | 14.38 (14.36–14.38), 0% | 12.05 (11.99–12.06), 1% | 7.80 (7.79–7.82), 0%    | 12.15 (12.13–12.19), 0% |   0.17 |    68 | 3,041,606 |
| college-day | high    |   2 | wide     | 11.90 (11.86–11.91), 0% | 10.76 (10.75–11.01), 2% | 7.27 (7.25–7.27), 0%    | 11.00 (10.97–11.05), 1% |   0.18 |    63 | 1,308,038 |
| college-day | low     |   1 | pressBox | 2.17 (2.16–2.17), 1%    | 3.17 (3.14–3.21), 2%    | –                       | –                       |   0.11 |    45 |   804,028 |
| college-day | low     |   1 | field    | 2.06 (2.06–2.07), 0%    | 3.02 (2.99–3.04), 2%    | –                       | –                       |   0.10 |    43 |   804,014 |
| college-day | low     |   1 | wide     | 2.14 (2.14–2.15), 0%    | 3.17 (3.14–3.19), 2%    | –                       | –                       |   0.11 |    45 |   804,028 |
| college-day | low     |   2 | pressBox | 2.17 (2.17–2.25), 4%    | 3.16 (3.14–3.39), 8%    | –                       | –                       |   0.11 |    45 |   804,028 |
| college-day | low     |   2 | field    | 2.06 (2.06–2.07), 0%    | 3.01 (3.01–3.02), 0%    | –                       | –                       |   0.10 |    43 |   804,014 |
| college-day | low     |   2 | wide     | 2.14 (2.14–2.15), 0%    | 3.14 (3.12–3.14), 1%    | –                       | –                       |   0.11 |    45 |   804,028 |
| pro-dome    | high    |   1 | pressBox | 7.97 (7.96–7.98), 0%    | 8.80 (8.79–8.90), 1%    | 7.97 (7.96–7.99), 0%    | 8.78 (8.73–8.78), 1%    |   0.21 |    71 | 1,417,028 |
| pro-dome    | high    |   1 | field    | 9.31 (9.29–9.33), 0%    | 9.58 (9.56–9.59), 0%    | 9.32 (9.31–9.36), 0%    | 9.52 (9.48–9.55), 1%    |   0.19 |    78 | 3,150,568 |
| pro-dome    | high    |   1 | wide     | 7.38 (7.37–7.43), 1%    | 8.06 (8.05–8.79), 9%    | 7.40 (7.39–7.41), 0%    | 8.05 (8.05–8.80), 9%    |   0.22 |    73 | 1,417,042 |
| pro-dome    | high    |   2 | pressBox | 17.50 (17.49–17.50), 0% | 16.87 (16.80–16.88), 0% | 17.50 (17.49–17.53), 0% | 16.78 (16.74–16.78), 0% |   0.20 |    71 | 1,417,028 |
| pro-dome    | high    |   2 | field    | 19.79 (19.76–19.83), 0% | 17.68 (17.67–17.75), 0% | 19.78 (19.77–19.85), 0% | 17.70 (17.65–17.71), 0% |   0.20 |    78 | 3,150,568 |
| pro-dome    | high    |   2 | wide     | 16.85 (16.79–16.86), 0% | 16.10 (16.09–16.10), 0% | 16.82 (16.82–16.83), 0% | 16.07 (16.04–16.08), 0% |   0.21 |    73 | 1,417,042 |
| pro-dome    | low     |   1 | pressBox | 4.51 (4.51–4.53), 0%    | 5.37 (5.34–5.54), 4%    | –                       | –                       |   0.12 |    41 |   903,328 |
| pro-dome    | low     |   1 | field    | 4.12 (4.10–4.12), 0%    | 4.98 (4.97–5.01), 1%    | –                       | –                       |   0.12 |    43 |   903,342 |
| pro-dome    | low     |   1 | wide     | 4.51 (4.50–4.51), 0%    | 5.43 (5.42–5.44), 0%    | –                       | –                       |   0.12 |    43 |   903,342 |
| pro-dome    | low     |   2 | pressBox | 4.53 (4.52–4.53), 0%    | 5.40 (5.39–5.45), 1%    | –                       | –                       |   0.11 |    41 |   903,328 |
| pro-dome    | low     |   2 | field    | 4.13 (4.12–4.16), 1%    | 5.13 (5.03–5.28), 5%    | –                       | –                       |   0.12 |    43 |   903,342 |
| pro-dome    | low     |   2 | wide     | 4.52 (4.50–4.53), 1%    | 5.43 (5.41–5.44), 1%    | –                       | –                       |   0.12 |    43 |   903,342 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |         95 |       25 |       85 |      275.5 |               3 |      21.7 |      71.1 |                     70 |
| hs-night    | high    |   2 |         95 |       25 |       85 |      275.5 |               3 |      21.7 |     284.6 |                     70 |
| hs-night    | low     |   1 |         47 |       19 |       37 |      203.7 |               3 |       5.3 |      71.1 |                     43 |
| hs-night    | low     |   2 |         47 |       19 |       37 |      203.7 |               3 |       5.3 |      71.1 |                     43 |
| college-day | high    |   1 |         92 |       26 |       73 |      277.1 |               3 |      26.9 |      71.1 |                     71 |
| college-day | high    |   2 |         92 |       26 |       73 |      277.1 |               3 |      26.9 |     284.6 |                     71 |
| college-day | low     |   1 |         51 |       23 |       39 |      218.1 |               3 |       8.8 |      71.1 |                     45 |
| college-day | low     |   2 |         51 |       23 |       39 |      218.1 |               3 |       8.8 |      71.1 |                     45 |
| pro-dome    | high    |   1 |         90 |       25 |       85 |      252.2 |               3 |      29.5 |      71.1 |                     71 |
| pro-dome    | high    |   2 |         90 |       25 |       85 |      252.2 |               3 |      29.5 |     284.6 |                     71 |
| pro-dome    | low     |   1 |         44 |       19 |       64 |      195.8 |               3 |        12 |      71.1 |                     41 |
| pro-dome    | low     |   2 |         44 |       19 |       64 |      195.8 |               3 |        12 |      71.1 |                     41 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1    | 1953.40 (1951.20–1963.20) | 144.20 (143.20–145.50) | 261.70 (257.30–265.40) |       85 | 0, 0, 0    |
| hs-night--high--dpr2    | 1986.30 (1975.90–1997.90) | 143.60 (142.30–145.80) | 257.40 (255.10–259.10) |       85 | 0, 0, 0    |
| hs-night--low--dpr1     | 1238.50 (1237.00–1247.80) | 133.00 (132.80–135.20) | 139.60 (138.50–141.50) |       37 | 0, 0, 0    |
| hs-night--low--dpr2     | 1245.50 (1236.60–1331.90) | 133.40 (132.40–141.20) | 139.60 (138.90–147.30) |       37 | 0, 0, 0    |
| college-day--high--dpr1 | 1589.70 (1582.30–1611.20) | 143.20 (143.20–144.80) | 246.80 (246.30–248.40) |       73 | 0, 0, 0    |
| college-day--high--dpr2 | 1594.90 (1586.20–1613.40) | 145.70 (143.20–147.00) | 244.80 (242.90–246.00) |       73 | 0, 0, 0    |
| college-day--low--dpr1  | 1155.60 (1139.50–1167.40) | 131.90 (128.70–133.80) | 184.10 (183.40–190.20) |       39 | 0, 0, 0    |
| college-day--low--dpr2  | 1145.70 (1127.80–1147.70) | 130.90 (130.90–132.20) | 176.40 (173.20–178.80) |       39 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1622.20 (1606.70–1622.50) | 150.50 (150.30–151.20) | 266.60 (262.50–266.90) |       85 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1616.80 (1604.60–1622.50) | 153.00 (151.20–153.30) | 304.10 (297.60–307.90) |       85 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1152.40 (1146.60–1170.80) | 133.40 (133.00–143.00) | 223.50 (222.60–231.20) |       64 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1144.40 (1139.30–1148.70) | 133.80 (133.00–139.70) | 228.10 (223.40–236.20) |       64 | 0, 0, 0    |
