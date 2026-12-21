# 3D View bench: base 3d_lighting-pass-55796df3

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/lighting-pass` at `55796df3b9`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.63, 3.58, 4.11 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T21:59:19.954Z, took 3872 s

**Warnings**

- load average 3.6 on 10 CPUs at start: other work may skew the numbers
- hs-night--high--dpr2--field still: rounds spread 19.78% (> 10%)
- hs-night--high--dpr2--field playingSynced: rounds spread 28.86% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 30.44% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 18.47% (> 10%)
- college-day--high--dpr2--pressBox playing: rounds spread 21.9% (> 10%)
- college-day--high--dpr2--pressBox stillSynced: rounds spread 18.02% (> 10%)
- college-day--high--dpr2--pressBox playingSynced: rounds spread 31.41% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 11.11% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 13.37% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 11.05% (> 10%)
- pro-dome--low--dpr1--field stillSynced: rounds spread 28.21% (> 10%)
- pro-dome--low--dpr2--field stillSynced: rounds spread 10.5% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (above low only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back      | Still, synced            | Playing, back to back    | Playing, synced          | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ------------------------ | ------------------------ | ------------------------ | ------------------------ | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.69 (5.67–5.70), 0%     | 8.48 (8.47–8.90), 5%     | 5.69 (5.67–5.74), 1%     | 8.45 (8.42–8.85), 5%     |   0.29 |    83 | 1,123,162 |
| hs-night    | high    |   1 | field    | 6.28 (6.18–6.30), 2%     | 9.51 (9.48–9.61), 1%     | 6.29 (6.18–6.30), 2%     | 9.39 (9.38–9.51), 1%     |   0.26 |    86 | 2,856,686 |
| hs-night    | high    |   1 | wide     | 5.33 (5.33–5.41), 2%     | 8.05 (7.98–8.30), 4%     | 5.36 (5.31–5.39), 1%     | 8.03 (7.93–8.31), 5%     |   0.29 |    84 | 1,123,200 |
| hs-night    | high    |   2 | pressBox | 10.84 (10.61–10.93), 3%  | 14.42 (14.30–14.54), 2%  | 10.79 (10.67–10.87), 2%  | 14.44 (14.16–14.51), 2%  |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   2 | field    | 11.64 (11.58–13.88), 20% | 16.06 (15.84–17.41), 10% | 11.61 (11.59–12.71), 10% | 15.58 (15.50–20.00), 29% |   0.26 |    86 | 2,856,686 |
| hs-night    | high    |   2 | wide     | 10.82 (10.78–10.84), 1%  | 14.48 (14.36–14.85), 3%  | 10.87 (10.84–10.89), 0%  | 14.37 (14.29–14.70), 3%  |   0.28 |    84 | 1,123,200 |
| hs-night    | low     |   1 | pressBox | 3.39 (3.38–3.40), 0%     | 4.87 (4.53–4.93), 8%     | –                        | –                        |   0.14 |    46 |   725,338 |
| hs-night    | low     |   1 | field    | 3.17 (3.14–3.18), 1%     | 4.50 (4.43–4.72), 7%     | –                        | –                        |   0.13 |    42 |   725,280 |
| hs-night    | low     |   1 | wide     | 3.36 (3.33–3.66), 10%    | 4.98 (4.82–6.34), 30%    | –                        | –                        |   0.14 |    46 |   725,374 |
| hs-night    | low     |   2 | pressBox | 3.36 (3.31–3.44), 4%     | 4.63 (4.51–4.90), 9%     | –                        | –                        |   0.14 |    46 |   725,338 |
| hs-night    | low     |   2 | field    | 3.17 (3.17–3.18), 0%     | 4.60 (4.28–4.71), 9%     | –                        | –                        |   0.12 |    42 |   725,280 |
| hs-night    | low     |   2 | wide     | 3.30 (3.30–3.45), 5%     | 4.80 (4.50–5.39), 18%    | –                        | –                        |   0.14 |    46 |   725,374 |
| college-day | high    |   1 | pressBox | 5.58 (5.55–5.60), 1%     | 6.78 (6.46–6.94), 7%     | 4.57 (4.57–4.62), 1%     | 7.62 (7.26–7.68), 5%     |   0.19 |    63 | 1,301,438 |
| college-day | high    |   1 | field    | 7.57 (7.36–7.62), 3%     | 7.66 (7.66–7.83), 2%     | 5.60 (5.55–5.61), 1%     | 8.39 (8.35–8.55), 2%     |   0.18 |    68 | 3,035,006 |
| college-day | high    |   1 | wide     | 5.46 (5.45–5.52), 1%     | 6.25 (6.18–6.42), 4%     | 4.37 (4.34–4.38), 1%     | 7.00 (6.98–7.18), 3%     |   0.18 |    63 | 1,301,438 |
| college-day | high    |   2 | pressBox | 12.43 (12.37–12.88), 4%  | 12.25 (12.02–14.23), 18% | 8.55 (8.52–10.39), 22%   | 13.01 (12.82–16.91), 31% |   0.20 |    63 | 1,301,438 |
| college-day | high    |   2 | field    | 14.75 (14.72–14.77), 0%  | 12.73 (12.66–13.19), 4%  | 8.85 (8.82–8.95), 1%     | 13.64 (13.51–13.97), 3%  |   0.18 |    68 | 3,035,006 |
| college-day | high    |   2 | wide     | 12.48 (12.42–12.51), 1%  | 11.95 (11.58–12.11), 4%  | 8.43 (8.41–8.43), 0%     | 12.64 (12.42–12.85), 3%  |   0.20 |    63 | 1,301,438 |
| college-day | low     |   1 | pressBox | 2.45 (2.38–2.46), 3%     | 4.17 (3.74–4.20), 11%    | –                        | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   1 | field    | 2.25 (2.25–2.29), 2%     | 3.94 (3.49–4.02), 13%    | –                        | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   1 | wide     | 2.40 (2.38–2.40), 1%     | 4.13 (3.73–4.18), 11%    | –                        | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   2 | pressBox | 2.40 (2.38–2.41), 1%     | 4.18 (3.78–4.19), 10%    | –                        | –                        |   0.12 |    45 |   798,028 |
| college-day | low     |   2 | field    | 2.25 (2.25–2.27), 1%     | 3.97 (3.64–4.01), 9%     | –                        | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   2 | wide     | 2.41 (2.39–2.47), 3%     | 4.12 (3.82–4.14), 8%     | –                        | –                        |   0.13 |    45 |   798,028 |
| pro-dome    | high    |   1 | pressBox | 8.57 (8.45–8.60), 2%     | 10.06 (9.88–10.25), 4%   | 8.55 (8.50–8.61), 1%     | 10.09 (9.87–10.28), 4%   |   0.25 |    71 | 1,412,828 |
| pro-dome    | high    |   1 | field    | 9.86 (9.80–9.88), 1%     | 10.88 (10.75–10.89), 1%  | 9.88 (9.86–9.88), 0%     | 10.91 (10.69–10.97), 3%  |   0.24 |    78 | 3,146,368 |
| pro-dome    | high    |   1 | wide     | 8.01 (7.97–8.04), 1%     | 9.51 (9.26–9.60), 4%     | 7.94 (7.94–8.04), 1%     | 9.50 (9.20–9.52), 3%     |   0.25 |    73 | 1,412,842 |
| pro-dome    | high    |   2 | pressBox | 18.53 (18.48–18.61), 1%  | 18.55 (18.11–18.74), 3%  | 18.45 (18.43–18.51), 0%  | 18.42 (18.17–18.69), 3%  |   0.23 |    71 | 1,412,828 |
| pro-dome    | high    |   2 | field    | 20.90 (20.65–20.90), 1%  | 19.44 (19.43–19.69), 1%  | 20.89 (20.63–20.90), 1%  | 19.44 (19.12–19.69), 3%  |   0.23 |    78 | 3,146,368 |
| pro-dome    | high    |   2 | wide     | 18.10 (17.97–18.14), 1%  | 18.26 (18.25–18.27), 0%  | 17.97 (17.94–18.04), 1%  | 18.27 (18.26–18.38), 1%  |   0.31 |    73 | 1,412,842 |
| pro-dome    | low     |   1 | pressBox | 5.03 (4.98–5.04), 1%     | 6.31 (6.30–6.65), 6%     | –                        | –                        |   0.14 |    41 |   899,128 |
| pro-dome    | low     |   1 | field    | 4.59 (4.58–4.59), 0%     | 6.24 (5.91–7.67), 28%    | –                        | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   1 | wide     | 5.09 (4.95–5.09), 3%     | 6.43 (6.38–6.69), 5%     | –                        | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   2 | pressBox | 5.06 (5.01–5.11), 2%     | 6.42 (6.34–6.56), 3%     | –                        | –                        |   0.14 |    41 |   899,128 |
| pro-dome    | low     |   2 | field    | 4.57 (4.53–4.64), 2%     | 6.10 (5.57–6.21), 11%    | –                        | –                        |   0.14 |    43 |   899,142 |
| pro-dome    | low     |   2 | wide     | 5.06 (5.03–5.10), 1%     | 6.56 (6.04–6.67), 10%    | –                        | –                        |   0.14 |    43 |   899,142 |

## Tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against low.

| Venue       | DPR | Camera   |      low |          high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ------------: | --------------------: | ---------------------: |
| hs-night    |   1 | pressBox | 4.87 / – |   8.48 / 8.45 |                     – |                      – |
| hs-night    |   1 | field    | 4.50 / – |   9.51 / 9.39 |                     – |                      – |
| hs-night    |   1 | wide     | 4.98 / – |   8.05 / 8.03 |                     – |                      – |
| hs-night    |   2 | pressBox | 4.63 / – | 14.42 / 14.44 |                     – |                      – |
| hs-night    |   2 | field    | 4.60 / – | 16.06 / 15.58 |                     – |                      – |
| hs-night    |   2 | wide     | 4.80 / – | 14.48 / 14.37 |                     – |                      – |
| college-day |   1 | pressBox | 4.17 / – |   6.78 / 7.62 |                     – |                      – |
| college-day |   1 | field    | 3.94 / – |   7.66 / 8.39 |                     – |                      – |
| college-day |   1 | wide     | 4.13 / – |   6.25 / 7.00 |                     – |                      – |
| college-day |   2 | pressBox | 4.18 / – | 12.25 / 13.01 |                     – |                      – |
| college-day |   2 | field    | 3.97 / – | 12.73 / 13.64 |                     – |                      – |
| college-day |   2 | wide     | 4.12 / – | 11.95 / 12.64 |                     – |                      – |
| pro-dome    |   1 | pressBox | 6.31 / – | 10.06 / 10.09 |                     – |                      – |
| pro-dome    |   1 | field    | 6.24 / – | 10.88 / 10.91 |                     – |                      – |
| pro-dome    |   1 | wide     | 6.43 / – |   9.51 / 9.50 |                     – |                      – |
| pro-dome    |   2 | pressBox | 6.42 / – | 18.55 / 18.42 |                     – |                      – |
| pro-dome    |   2 | field    | 6.10 / – | 19.44 / 19.44 |                     – |                      – |
| pro-dome    |   2 | wide     | 6.56 / – | 18.26 / 18.27 |                     – |                      – |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |        101 |       45 |       98 |      312.8 |            97.8 |      21.8 |      71.1 |                     83 |
| hs-night    | high    |   2 |        101 |       45 |       98 |      383.9 |               3 |      21.8 |     284.6 |                     83 |
| hs-night    | low     |   1 |         52 |       28 |       43 |      206.7 |               3 |       5.4 |      71.1 |                     46 |
| hs-night    | low     |   2 |         52 |       28 |       43 |      206.7 |               3 |       5.4 |      71.1 |                     46 |
| college-day | high    |   1 |         92 |       29 |       79 |      326.9 |               3 |        27 |      71.1 |                     87 |
| college-day | high    |   2 |         92 |       29 |       79 |      326.9 |               3 |        27 |     284.6 |                     87 |
| college-day | low     |   1 |         51 |       26 |       42 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| college-day | low     |   2 |         51 |       26 |       42 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| pro-dome    | high    |   1 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |      71.1 |                     71 |
| pro-dome    | high    |   2 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |     284.6 |                     71 |
| pro-dome    | low     |   1 |         44 |       22 |       67 |      198.9 |               3 |      12.1 |      71.1 |                     41 |
| pro-dome    | low     |   2 |         44 |       22 |       67 |      198.9 |               3 |      12.1 |      71.1 |                     41 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1    | 2064.60 (2026.60–2127.90) | 144.50 (144.40–146.50) | 156.60 (155.50–158.00) |       98 | 0, 0, 0    |
| hs-night--high--dpr2    | 2057.10 (2052.00–2060.40) | 142.50 (142.30–144.60) | 153.90 (153.40–156.60) |       98 | 0, 0, 0    |
| hs-night--low--dpr1     | 1335.80 (1320.40–1346.30) | 140.50 (140.40–145.50) | 147.30 (147.00–152.30) |       43 | 0, 0, 0    |
| hs-night--low--dpr2     | 1302.90 (1300.50–1306.40) | 136.30 (135.10–141.50) | 143.00 (141.70–148.00) |       43 | 0, 0, 0    |
| college-day--high--dpr1 | 1673.40 (1643.20–1827.90) | 149.60 (148.90–160.40) | 250.70 (194.00–266.70) |       79 | 0, 0, 0    |
| college-day--high--dpr2 | 1687.70 (1681.70–1754.30) | 147.70 (145.00–154.00) | 250.70 (243.00–292.50) |       79 | 0, 0, 0    |
| college-day--low--dpr1  | 1351.90 (1233.60–1399.10) | 147.60 (136.60–152.30) | 194.90 (185.50–206.00) |       42 | 0, 0, 0    |
| college-day--low--dpr2  | 1344.40 (1189.40–1347.40) | 145.50 (135.40–148.00) | 196.70 (193.00–203.50) |       42 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1883.70 (1686.50–1907.30) | 150.80 (149.60–169.80) | 175.00 (163.60–195.90) |       88 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1894.70 (1685.60–1934.40) | 153.90 (151.90–154.30) | 176.50 (167.10–179.40) |       88 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1229.20 (1222.70–1356.10) | 148.80 (144.50–163.90) | 237.80 (234.80–248.80) |       67 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1223.30 (1220.50–1383.50) | 147.30 (147.00–156.20) | 231.60 (228.50–256.60) |       67 | 0, 0, 0    |
