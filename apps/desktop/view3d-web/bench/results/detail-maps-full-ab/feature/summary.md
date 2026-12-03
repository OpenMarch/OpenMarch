# 3D View bench: feature 3d_detail-maps-cf0a1cb4

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/detail-maps` at `cf0a1cb485`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 12.88, 9.38, 8.42 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T04:17:31.262Z, took 2939 s

**Warnings**

- load average 12.9 on 10 CPUs at start: other work may skew the numbers
- hs-night--high--dpr1--wide stillSynced: rounds spread 10.03% (> 10%)
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 16.3% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 17.76% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 16.68% (> 10%)
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 18.76% (> 10%)
- hs-night--low--dpr2--field stillSynced: rounds spread 19.13% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 19.71% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 10.74% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 12.3% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 10.94% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 11.67% (> 10%)
- college-day--high--dpr1--wide stillSynced: rounds spread 15.49% (> 10%)
- college-day--high--dpr1--wide playingSynced: rounds spread 16.34% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 15.72% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 13.93% (> 10%)
- college-day--low--dpr2--pressBox stillSynced: rounds spread 20.12% (> 10%)
- college-day--low--dpr2--field stillSynced: rounds spread 21.7% (> 10%)
- pro-dome--high--dpr2--field stillSynced: rounds spread 19.47% (> 10%)
- pro-dome--high--dpr2--field playingSynced: rounds spread 11.91% (> 10%)
- pro-dome--low--dpr2--pressBox stillSynced: rounds spread 10.05% (> 10%)
- pro-dome--low--dpr2--field stillSynced: rounds spread 10.11% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced            | Playing, back to back   | Playing, synced          | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ------------------------ | ----------------------- | ------------------------ | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.78 (5.77–5.81), 1%    | 7.26 (6.81–7.41), 8%     | 5.77 (5.76–5.82), 1%    | 7.26 (6.75–7.40), 9%     |   0.21 |    69 | 1,127,144 |
| hs-night    | high    |   1 | field    | 6.91 (6.89–6.93), 1%    | 8.23 (7.75–8.28), 6%     | 6.91 (6.90–6.97), 1%    | 8.18 (7.73–8.23), 6%     |   0.21 |    73 | 2,860,670 |
| hs-night    | high    |   1 | wide     | 5.16 (5.15–5.17), 0%    | 6.72 (6.17–6.85), 10%    | 5.15 (5.15–5.17), 0%    | 6.70 (6.20–6.86), 10%    |   0.22 |    70 | 1,127,182 |
| hs-night    | high    |   2 | pressBox | 14.09 (14.07–14.23), 1% | 14.99 (14.52–15.40), 6%  | 14.09 (14.07–14.26), 1% | 14.95 (14.47–15.44), 6%  |   0.22 |    69 | 1,127,144 |
| hs-night    | high    |   2 | field    | 15.47 (15.41–15.73), 2% | 16.29 (15.59–16.50), 6%  | 15.53 (15.46–15.76), 2% | 16.32 (15.56–16.54), 6%  |   0.23 |    73 | 2,860,670 |
| hs-night    | high    |   2 | wide     | 13.87 (13.87–14.53), 5% | 14.59 (14.17–15.31), 8%  | 13.87 (13.85–14.55), 5% | 14.50 (14.16–15.24), 7%  |   0.23 |    70 | 1,127,182 |
| hs-night    | low     |   1 | pressBox | 3.20 (3.19–3.22), 1%    | 4.68 (4.18–4.94), 16%    | –                       | –                        |   0.13 |    42 |   729,330 |
| hs-night    | low     |   1 | field    | 3.00 (2.98–3.00), 1%    | 4.05 (4.04–4.76), 18%    | –                       | –                        |   0.11 |    39 |   729,274 |
| hs-night    | low     |   1 | wide     | 3.10 (3.10–3.12), 1%    | 4.41 (4.16–4.89), 17%    | –                       | –                        |   0.12 |    42 |   729,366 |
| hs-night    | low     |   2 | pressBox | 3.22 (3.21–3.22), 0%    | 4.16 (4.15–4.93), 19%    | –                       | –                        |   0.12 |    42 |   729,330 |
| hs-night    | low     |   2 | field    | 3.00 (2.98–3.00), 1%    | 4.05 (4.01–4.79), 19%    | –                       | –                        |   0.11 |    39 |   729,274 |
| hs-night    | low     |   2 | wide     | 3.10 (3.10–3.10), 0%    | 4.14 (4.08–4.89), 20%    | –                       | –                        |   0.11 |    42 |   729,366 |
| college-day | high    |   1 | pressBox | 5.53 (5.49–5.60), 2%    | 6.37 (6.28–6.97), 11%    | 3.99 (3.98–4.04), 1%    | 6.47 (6.44–7.23), 12%    |   0.18 |    62 | 1,307,940 |
| college-day | high    |   1 | field    | 7.59 (7.55–7.68), 2%    | 7.31 (7.31–8.11), 11%    | 5.03 (5.03–5.09), 1%    | 7.45 (7.45–8.32), 12%    |   0.17 |    67 | 3,041,508 |
| college-day | high    |   1 | wide     | 5.33 (5.31–5.43), 2%    | 6.04 (5.87–6.80), 15%    | 3.77 (3.76–3.85), 2%    | 6.10 (6.09–7.09), 16%    |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | pressBox | 12.27 (12.24–12.28), 0% | 11.52 (11.51–11.98), 4%  | 7.75 (7.75–7.79), 1%    | 11.65 (11.59–12.20), 5%  |   0.18 |    62 | 1,307,940 |
| college-day | high    |   2 | field    | 14.72 (14.68–14.78), 1% | 12.31 (12.29–12.68), 3%  | 8.10 (8.09–8.12), 0%    | 12.48 (12.41–12.89), 4%  |   0.17 |    67 | 3,041,508 |
| college-day | high    |   2 | wide     | 12.19 (12.14–12.22), 1% | 11.26 (11.11–11.61), 4%  | 7.60 (7.60–7.62), 0%    | 11.51 (11.38–11.85), 4%  |   0.19 |    62 | 1,307,940 |
| college-day | low     |   1 | pressBox | 2.31 (2.30–2.34), 2%    | 3.35 (3.31–3.39), 2%     | –                       | –                        |   0.11 |    44 |   803,930 |
| college-day | low     |   1 | field    | 2.18 (2.18–2.19), 0%    | 3.12 (3.10–3.59), 16%    | –                       | –                        |   0.10 |    42 |   803,916 |
| college-day | low     |   1 | wide     | 2.30 (2.30–2.31), 1%    | 3.28 (3.26–3.72), 14%    | –                       | –                        |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | pressBox | 2.32 (2.32–2.33), 1%    | 3.31 (3.29–3.95), 20%    | –                       | –                        |   0.11 |    44 |   803,930 |
| college-day | low     |   2 | field    | 2.19 (2.18–2.23), 2%    | 3.12 (3.12–3.80), 22%    | –                       | –                        |   0.11 |    42 |   803,916 |
| college-day | low     |   2 | wide     | 2.32 (2.31–2.47), 7%    | 3.32 (3.31–3.52), 6%     | –                       | –                        |   0.11 |    44 |   803,930 |
| pro-dome    | high    |   1 | pressBox | 8.23 (8.23–8.24), 0%    | 8.86 (8.76–9.32), 6%     | 8.22 (8.22–8.24), 0%    | 8.86 (8.77–9.33), 6%     |   0.20 |    70 | 1,416,436 |
| pro-dome    | high    |   1 | field    | 9.52 (9.49–9.53), 0%    | 9.60 (9.55–10.04), 5%    | 9.53 (9.50–9.55), 0%    | 9.58 (9.57–10.12), 6%    |   0.20 |    77 | 3,149,976 |
| pro-dome    | high    |   1 | wide     | 7.69 (7.68–7.74), 1%    | 8.36 (8.35–8.75), 5%     | 7.70 (7.68–7.72), 0%    | 8.43 (8.32–8.71), 5%     |   0.21 |    72 | 1,416,450 |
| pro-dome    | high    |   2 | pressBox | 17.95 (17.91–18.00), 1% | 17.06 (17.04–17.51), 3%  | 18.06 (17.96–18.08), 1% | 17.00 (16.97–17.12), 1%  |   0.21 |    70 | 1,416,436 |
| pro-dome    | high    |   2 | field    | 20.26 (20.13–20.68), 3% | 18.04 (17.94–21.45), 19% | 20.18 (20.14–20.55), 2% | 18.03 (18.00–20.15), 12% |   0.21 |    77 | 3,149,976 |
| pro-dome    | high    |   2 | wide     | 17.50 (17.40–17.54), 1% | 16.63 (16.62–16.93), 2%  | 17.51 (17.46–17.51), 0% | 16.67 (16.64–16.77), 1%  |   0.22 |    72 | 1,416,450 |
| pro-dome    | low     |   1 | pressBox | 4.82 (4.80–4.87), 1%    | 5.66 (5.58–5.93), 6%     | –                       | –                        |   0.12 |    40 |   902,736 |
| pro-dome    | low     |   1 | field    | 4.38 (4.37–4.43), 1%    | 5.23 (5.23–5.60), 7%     | –                       | –                        |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   1 | wide     | 4.83 (4.82–4.84), 0%    | 5.76 (5.73–5.79), 1%     | –                       | –                        |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | pressBox | 4.78 (4.78–4.78), 0%    | 5.64 (5.56–6.13), 10%    | –                       | –                        |   0.11 |    40 |   902,736 |
| pro-dome    | low     |   2 | field    | 4.35 (4.34–4.35), 0%    | 5.18 (5.17–5.70), 10%    | –                       | –                        |   0.12 |    42 |   902,750 |
| pro-dome    | low     |   2 | wide     | 4.82 (4.82–4.83), 0%    | 5.91 (5.70–6.19), 8%     | –                       | –                        |   0.12 |    42 |   902,750 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |         94 |       30 |       91 |      278.2 |               3 |      21.7 |      71.1 |                     69 |
| hs-night    | high    |   2 |         94 |       30 |       91 |      278.2 |               3 |      21.7 |     284.6 |                     69 |
| hs-night    | low     |   1 |         46 |       24 |       39 |      206.3 |               3 |       5.3 |      71.1 |                     42 |
| hs-night    | low     |   2 |         46 |       24 |       39 |      206.3 |               3 |       5.3 |      71.1 |                     42 |
| college-day | high    |   1 |         91 |       29 |       73 |      280.1 |               3 |      26.9 |      71.1 |                     70 |
| college-day | high    |   2 |         91 |       29 |       73 |      280.1 |               3 |      26.9 |     284.6 |                     70 |
| college-day | low     |   1 |         50 |       26 |       39 |      221.1 |               3 |       8.8 |      71.1 |                     44 |
| college-day | low     |   2 |         50 |       26 |       39 |      221.1 |               3 |       8.8 |      71.1 |                     44 |
| pro-dome    | high    |   1 |         89 |       28 |       88 |      255.2 |               3 |        28 |      71.1 |                     70 |
| pro-dome    | high    |   2 |         89 |       28 |       88 |      255.2 |               3 |        28 |     284.6 |                     70 |
| pro-dome    | low     |   1 |         43 |       22 |       67 |      198.8 |               3 |      10.5 |      71.1 |                     40 |
| pro-dome    | low     |   2 |         43 |       22 |       67 |      198.8 |               3 |      10.5 |      71.1 |                     40 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR     | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ----------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1    | 2049.10 (1969.50–2049.20) | 145.00 (144.10–147.30) | 275.90 (267.20–283.30) |       91 | 0, 0, 0    |
| hs-night--high--dpr2    | 1999.40 (1967.00–2090.60) | 143.60 (143.50–144.60) | 269.60 (267.90–274.30) |       91 | 0, 0, 0    |
| hs-night--low--dpr1     | 1274.40 (1258.30–1410.70) | 133.90 (133.70–145.80) | 140.50 (139.70–152.30) |       39 | 0, 0, 0    |
| hs-night--low--dpr2     | 1269.40 (1233.10–1417.90) | 136.90 (133.10–145.40) | 143.20 (138.90–152.30) |       39 | 0, 0, 0    |
| college-day--high--dpr1 | 1611.50 (1584.50–1775.10) | 142.90 (141.90–152.40) | 241.70 (234.70–271.80) |       73 | 0, 0, 0    |
| college-day--high--dpr2 | 1613.60 (1597.50–1695.90) | 145.50 (143.60–147.90) | 246.00 (238.90–252.90) |       73 | 0, 0, 0    |
| college-day--low--dpr1  | 1200.90 (1167.10–1209.10) | 134.10 (131.70–134.40) | 179.80 (175.90–187.50) |       39 | 0, 0, 0    |
| college-day--low--dpr2  | 1174.70 (1162.40–1195.30) | 133.70 (133.20–134.70) | 178.90 (176.90–179.30) |       39 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1657.00 (1636.30–1664.20) | 150.80 (148.40–153.00) | 262.70 (261.80–271.50) |       88 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1660.00 (1638.40–1728.00) | 151.20 (150.10–154.80) | 314.70 (309.20–330.20) |       88 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1180.70 (1155.40–1181.50) | 133.60 (133.60–134.10) | 240.60 (230.00–244.00) |       67 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1158.30 (1155.10–1175.40) | 133.10 (133.00–135.20) | 241.90 (238.70–242.50) |       67 | 0, 0, 0    |
