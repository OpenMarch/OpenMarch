# 3D View bench: feature 3d_lighting-pass-0ca1f4e6

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/lighting-pass` at `0ca1f4e677`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 4.11, 4.54, 4.46 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T19:50:48.891Z, took 2968 s

**Warnings**

- load average 4.1 on 10 CPUs at start: other work may skew the numbers
- hs-night--high--dpr1--pressBox stillSynced: rounds spread 11.17% (> 10%)
- hs-night--high--dpr1--pressBox playingSynced: rounds spread 14.74% (> 10%)
- hs-night--high--dpr2--field playing: rounds spread 10.24% (> 10%)
- hs-night--high--dpr2--wide playing: rounds spread 10.11% (> 10%)
- hs-night--low--dpr1--pressBox stillSynced: rounds spread 17.83% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 21.38% (> 10%)
- hs-night--low--dpr1--wide stillSynced: rounds spread 18.44% (> 10%)
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 17.11% (> 10%)
- hs-night--low--dpr2--field stillSynced: rounds spread 15.98% (> 10%)
- hs-night--low--dpr2--wide stillSynced: rounds spread 16.21% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 11.1% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 11.77% (> 10%)
- college-day--high--dpr1--wide stillSynced: rounds spread 12.99% (> 10%)
- college-day--high--dpr1--wide playingSynced: rounds spread 14.21% (> 10%)
- college-day--high--dpr2--pressBox playing: rounds spread 12.08% (> 10%)
- college-day--high--dpr2--field playing: rounds spread 12.13% (> 10%)
- college-day--high--dpr2--wide playing: rounds spread 13.54% (> 10%)
- college-day--high--dpr2--wide stillSynced: rounds spread 11.23% (> 10%)
- college-day--high--dpr2--wide playingSynced: rounds spread 15.6% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 20.33% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 21.65% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 18.01% (> 10%)
- college-day--low--dpr2--pressBox stillSynced: rounds spread 19.03% (> 10%)
- college-day--low--dpr2--field stillSynced: rounds spread 19.52% (> 10%)
- college-day--low--dpr2--wide stillSynced: rounds spread 20.32% (> 10%)
- pro-dome--high--dpr2--field stillSynced: rounds spread 15.37% (> 10%)
- pro-dome--low--dpr1--pressBox stillSynced: rounds spread 16.71% (> 10%)
- pro-dome--low--dpr1--field stillSynced: rounds spread 15.36% (> 10%)
- pro-dome--low--dpr1--wide stillSynced: rounds spread 13.26% (> 10%)
- pro-dome--low--dpr2--pressBox stillSynced: rounds spread 18.99% (> 10%)
- pro-dome--low--dpr2--field stillSynced: rounds spread 44.03% (> 10%)
- pro-dome--low--dpr2--wide stillSynced: rounds spread 12.64% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (high only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back      | Still, synced            | Playing, back to back    | Playing, synced          | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ------------------------ | ------------------------ | ------------------------ | ------------------------ | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.54 (5.53–5.88), 6%     | 8.20 (8.09–9.00), 11%    | 5.55 (5.54–5.69), 3%     | 8.12 (8.02–9.22), 15%    |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   1 | field    | 6.19 (6.15–6.25), 2%     | 9.24 (9.00–9.79), 9%     | 6.18 (6.15–6.25), 2%     | 9.08 (8.97–9.77), 9%     |   0.25 |    86 | 2,856,686 |
| hs-night    | high    |   1 | wide     | 5.26 (5.26–5.36), 2%     | 7.96 (7.70–8.39), 9%     | 5.27 (5.27–5.36), 2%     | 7.85 (7.65–8.41), 10%    |   0.27 |    84 | 1,123,200 |
| hs-night    | high    |   2 | pressBox | 10.67 (10.64–10.82), 2%  | 14.12 (13.95–14.97), 7%  | 10.65 (10.63–10.83), 2%  | 14.05 (13.97–15.01), 7%  |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   2 | field    | 11.52 (11.35–12.44), 9%  | 15.88 (14.98–16.36), 9%  | 11.52 (11.35–12.53), 10% | 15.85 (14.97–16.41), 9%  |   0.28 |    86 | 2,856,686 |
| hs-night    | high    |   2 | wide     | 10.72 (10.58–11.60), 10% | 14.67 (13.79–15.16), 9%  | 10.73 (10.57–11.65), 10% | 14.47 (13.86–15.22), 9%  |   0.30 |    84 | 1,123,200 |
| hs-night    | low     |   1 | pressBox | 3.33 (3.32–3.35), 1%     | 4.36 (4.34–5.12), 18%    | –                        | –                        |   0.14 |    46 |   725,338 |
| hs-night    | low     |   1 | field    | 3.09 (3.08–3.15), 2%     | 4.16 (4.10–4.99), 21%    | –                        | –                        |   0.13 |    42 |   725,280 |
| hs-night    | low     |   1 | wide     | 3.25 (3.25–3.28), 1%     | 4.32 (4.30–5.10), 18%    | –                        | –                        |   0.13 |    46 |   725,374 |
| hs-night    | low     |   2 | pressBox | 3.33 (3.33–3.34), 0%     | 4.93 (4.27–5.11), 17%    | –                        | –                        |   0.15 |    46 |   725,338 |
| hs-night    | low     |   2 | field    | 3.09 (3.09–3.10), 0%     | 4.74 (4.14–4.90), 16%    | –                        | –                        |   0.13 |    42 |   725,280 |
| hs-night    | low     |   2 | wide     | 3.26 (3.25–3.28), 1%     | 5.00 (4.27–5.08), 16%    | –                        | –                        |   0.14 |    46 |   725,374 |
| college-day | high    |   1 | pressBox | 5.60 (5.53–5.61), 2%     | 6.96 (6.30–7.07), 11%    | 4.56 (4.51–4.58), 1%     | 7.77 (7.00–7.92), 12%    |   0.20 |    63 | 1,301,438 |
| college-day | high    |   1 | field    | 7.73 (7.65–7.75), 1%     | 8.08 (7.39–8.11), 9%     | 5.56 (5.53–5.61), 1%     | 8.91 (8.06–8.95), 10%    |   0.20 |    68 | 3,035,006 |
| college-day | high    |   1 | wide     | 5.53 (5.43–5.58), 3%     | 6.70 (6.01–6.88), 13%    | 4.36 (4.29–4.44), 3%     | 7.51 (6.71–7.78), 14%    |   0.20 |    63 | 1,301,438 |
| college-day | high    |   2 | pressBox | 12.72 (12.41–12.81), 3%  | 12.60 (11.66–12.67), 8%  | 9.36 (8.37–9.50), 12%    | 13.30 (12.21–13.37), 9%  |   0.23 |    63 | 1,301,438 |
| college-day | high    |   2 | field    | 15.16 (14.79–15.17), 3%  | 13.39 (12.37–13.48), 8%  | 9.64 (8.68–9.85), 12%    | 14.12 (13.07–14.25), 8%  |   0.22 |    68 | 3,035,006 |
| college-day | high    |   2 | wide     | 12.89 (12.48–13.29), 6%  | 12.47 (11.23–12.63), 11% | 9.51 (8.24–9.53), 14%    | 13.20 (11.95–14.01), 16% |   0.25 |    63 | 1,301,438 |
| college-day | low     |   1 | pressBox | 2.39 (2.36–2.48), 5%     | 4.15 (3.34–4.18), 20%    | –                        | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   1 | field    | 2.25 (2.22–2.34), 5%     | 3.93 (3.18–4.03), 22%    | –                        | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   1 | wide     | 2.37 (2.36–2.39), 1%     | 3.76 (3.43–4.11), 18%    | –                        | –                        |   0.12 |    45 |   798,028 |
| college-day | low     |   2 | pressBox | 2.37 (2.36–2.39), 1%     | 4.05 (3.37–4.14), 19%    | –                        | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   2 | field    | 2.24 (2.22–2.26), 2%     | 3.89 (3.17–3.93), 20%    | –                        | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   2 | wide     | 2.38 (2.37–2.39), 1%     | 3.99 (3.31–4.12), 20%    | –                        | –                        |   0.12 |    45 |   798,028 |
| pro-dome    | high    |   1 | pressBox | 8.45 (8.39–8.46), 1%     | 10.01 (9.31–10.03), 7%   | 8.42 (8.38–8.47), 1%     | 9.99 (9.18–10.01), 8%    |   0.24 |    71 | 1,412,828 |
| pro-dome    | high    |   1 | field    | 9.86 (9.76–9.87), 1%     | 10.84 (9.97–10.97), 9%   | 9.86 (9.78–9.89), 1%     | 10.86 (9.95–10.90), 9%   |   0.24 |    78 | 3,146,368 |
| pro-dome    | high    |   1 | wide     | 7.90 (7.82–7.91), 1%     | 9.41 (8.51–9.43), 10%    | 7.92 (7.84–7.93), 1%     | 9.43 (8.59–9.45), 9%     |   0.27 |    73 | 1,412,842 |
| pro-dome    | high    |   2 | pressBox | 18.28 (18.25–18.83), 3%  | 18.17 (17.64–18.74), 6%  | 18.26 (18.24–18.94), 4%  | 18.11 (17.60–18.81), 7%  |   0.23 |    71 | 1,412,828 |
| pro-dome    | high    |   2 | field    | 20.83 (20.57–21.48), 4%  | 18.78 (18.60–21.48), 15% | 20.73 (20.69–21.37), 3%  | 18.68 (18.65–19.62), 5%  |   0.20 |    78 | 3,146,368 |
| pro-dome    | high    |   2 | wide     | 17.70 (17.65–17.82), 1%  | 17.69 (17.04–18.01), 5%  | 17.70 (17.63–17.82), 1%  | 17.76 (16.96–18.00), 6%  |   0.24 |    73 | 1,412,842 |
| pro-dome    | low     |   1 | pressBox | 4.91 (4.86–5.12), 5%     | 5.82 (5.75–6.72), 17%    | –                        | –                        |   0.12 |    41 |   899,128 |
| pro-dome    | low     |   1 | field    | 4.48 (4.44–4.62), 4%     | 5.49 (5.35–6.19), 15%    | –                        | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   1 | wide     | 5.05 (4.91–5.18), 5%     | 5.96 (5.90–6.69), 13%    | –                        | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   2 | pressBox | 4.92 (4.88–5.30), 8%     | 6.49 (5.77–7.00), 19%    | –                        | –                        |   0.13 |    41 |   899,128 |
| pro-dome    | low     |   2 | field    | 4.50 (4.46–4.79), 7%     | 6.08 (5.34–8.02), 44%    | –                        | –                        |   0.14 |    43 |   899,142 |
| pro-dome    | low     |   2 | wide     | 4.97 (4.94–5.00), 1%     | 6.57 (5.85–6.68), 13%    | –                        | –                        |   0.14 |    43 |   899,142 |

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
| hs-night--high--dpr1    | 2074.90 (2051.30–2075.70) | 144.10 (142.90–151.40) | 156.00 (155.30–162.10) |       98 | 0, 0, 0    |
| hs-night--high--dpr2    | 2396.30 (2064.20–2651.70) | 156.00 (143.10–383.50) | 170.50 (155.60–394.80) |       98 | 0, 0, 0    |
| hs-night--low--dpr1     | 1340.00 (1334.60–1478.10) | 150.90 (137.20–154.10) | 158.50 (144.50–160.90) |       43 | 0, 0, 0    |
| hs-night--low--dpr2     | 1388.80 (1273.70–1502.40) | 151.20 (134.10–160.90) | 158.70 (141.20–168.10) |       43 | 0, 0, 0    |
| college-day--high--dpr1 | 1794.10 (1721.20–1872.60) | 159.50 (149.30–170.30) | 249.40 (197.40–281.30) |       79 | 0, 0, 0    |
| college-day--high--dpr2 | 1833.10 (1652.50–1927.10) | 156.20 (147.70–158.30) | 265.10 (247.40–276.40) |       79 | 0, 0, 0    |
| college-day--low--dpr1  | 1376.40 (1277.20–1411.30) | 144.20 (133.60–145.40) | 198.80 (178.20–209.50) |       42 | 0, 0, 0    |
| college-day--low--dpr2  | 1375.90 (1200.70–2025.30) | 139.50 (132.00–141.80) | 189.30 (187.80–195.10) |       42 | 0, 0, 0    |
| pro-dome--high--dpr1    | 1947.60 (1876.20–2364.80) | 155.10 (148.60–163.90) | 173.40 (167.60–193.20) |       88 | 0, 0, 0    |
| pro-dome--high--dpr2    | 1945.10 (1673.30–2012.60) | 153.20 (151.60–161.80) | 178.10 (163.90–187.80) |       88 | 0, 0, 0    |
| pro-dome--low--dpr1     | 1201.80 (1191.30–1417.70) | 138.00 (134.20–171.00) | 237.00 (196.90–276.50) |       67 | 0, 0, 0    |
| pro-dome--low--dpr2     | 1208.00 (1183.00–1403.40) | 144.60 (140.80–155.90) | 244.30 (237.50–258.00) |       67 | 0, 0, 0    |
