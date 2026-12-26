# 3D View bench: feature 3d_quality-tiers-067e60d7

<!-- cspell:ignore Renderbuffer readPixels -->

- Tree: `3d/quality-tiers` at `067e60d75b`
- Machine: Apple M1 Pro, 14-core GPU, macOS 26.6.2, on AC power
- Browser: Chromium 156.0.8078.4; WebGL: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
- Load average at start: 3.63, 3.58, 4.11 (10 CPUs)
- Show: 300 performers (demo repeated), paused 50% through page 8's move (39.23 s)
- Method: 3 rounds (a fresh page per venue, quality and pixel ratio each round); per camera 1500 ms of warm-up frames, then 5 batches of each timing (back to back: 60 frames and one 1-pixel `readPixels`; synced: 30 frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's `advance`, as the window draws them; a round's value is its batches' median.
- Started 2026-11-29T21:59:19.954Z, took 3879 s

**Warnings**

- load average 3.6 on 10 CPUs at start: other work may skew the numbers
- hs-night--low--dpr1--field still: rounds spread 12.17% (> 10%)
- hs-night--low--dpr1--field stillSynced: rounds spread 40% (> 10%)
- hs-night--low--dpr2--pressBox still: rounds spread 14.13% (> 10%)
- hs-night--low--dpr2--pressBox stillSynced: rounds spread 32.39% (> 10%)
- college-day--high--dpr1--pressBox playing: rounds spread 18.75% (> 10%)
- college-day--high--dpr1--pressBox stillSynced: rounds spread 24.48% (> 10%)
- college-day--high--dpr1--pressBox playingSynced: rounds spread 25.48% (> 10%)
- college-day--high--dpr1--field playing: rounds spread 18% (> 10%)
- college-day--high--dpr1--field stillSynced: rounds spread 29.28% (> 10%)
- college-day--high--dpr1--field playingSynced: rounds spread 30.65% (> 10%)
- college-day--medium--dpr2--wide playing: rounds spread 12.31% (> 10%)
- college-day--low--dpr1--pressBox stillSynced: rounds spread 16.58% (> 10%)
- college-day--low--dpr1--field stillSynced: rounds spread 17.69% (> 10%)
- college-day--low--dpr1--wide stillSynced: rounds spread 17.76% (> 10%)
- pro-dome--high--dpr2--wide playingSynced: rounds spread 32.97% (> 10%)
- pro-dome--medium--dpr1--pressBox stillSynced: rounds spread 19.64% (> 10%)
- pro-dome--medium--dpr1--pressBox playingSynced: rounds spread 21.19% (> 10%)
- pro-dome--medium--dpr1--field stillSynced: rounds spread 10.05% (> 10%)
- pro-dome--medium--dpr1--field playingSynced: rounds spread 22.22% (> 10%)
- pro-dome--low--dpr1--field stillSynced: rounds spread 33.21% (> 10%)
- pro-dome--low--dpr2--wide stillSynced: rounds spread 12.34% (> 10%)

## GPU ms per frame

Median of rounds (min–max), and the spread (max − min over the median).

- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (above low only: low has no shadows).
- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.
- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.

| Venue       | Quality | DPR | Camera   | Still, back to back     | Still, synced            | Playing, back to back   | Playing, synced          | Submit | Draws | Triangles |
| ----------- | ------- | --: | -------- | ----------------------- | ------------------------ | ----------------------- | ------------------------ | -----: | ----: | --------: |
| hs-night    | high    |   1 | pressBox | 5.66 (5.58–5.66), 1%    | 8.40 (8.33–8.63), 4%     | 5.67 (5.59–5.67), 1%    | 8.39 (8.35–8.61), 3%     |   0.28 |    83 | 1,123,162 |
| hs-night    | high    |   1 | field    | 6.31 (6.31–6.62), 5%    | 9.69 (9.57–9.73), 2%     | 6.29 (6.24–6.34), 2%    | 9.45 (9.39–9.68), 3%     |   0.26 |    86 | 2,856,686 |
| hs-night    | high    |   1 | wide     | 5.39 (5.36–5.47), 2%    | 8.51 (8.01–8.71), 8%     | 5.40 (5.36–5.43), 1%    | 8.05 (7.97–8.44), 6%     |   0.28 |    84 | 1,123,200 |
| hs-night    | high    |   2 | pressBox | 10.86 (10.69–11.04), 3% | 14.82 (14.28–15.25), 7%  | 10.85 (10.80–11.06), 2% | 14.90 (14.33–14.90), 4%  |   0.30 |    83 | 1,123,162 |
| hs-night    | high    |   2 | field    | 11.65 (11.62–11.76), 1% | 15.87 (15.54–16.02), 3%  | 11.65 (11.57–11.79), 2% | 15.85 (15.63–15.88), 2%  |   0.27 |    86 | 2,856,686 |
| hs-night    | high    |   2 | wide     | 10.80 (10.78–11.05), 2% | 14.73 (14.25–14.97), 5%  | 10.84 (10.78–11.04), 2% | 14.29 (14.23–14.95), 5%  |   0.31 |    84 | 1,123,200 |
| hs-night    | medium  |   1 | pressBox | 6.02 (6.00–6.03), 0%    | 7.26 (7.09–7.39), 4%     | 6.00 (5.99–6.03), 1%    | 7.10 (7.03–7.41), 5%     |   0.25 |    73 | 1,123,152 |
| hs-night    | medium  |   1 | field    | 7.13 (7.00–7.15), 2%    | 8.13 (7.98–8.20), 3%     | 7.15 (7.01–7.21), 3%    | 8.14 (7.90–8.16), 3%     |   0.22 |    76 | 2,856,676 |
| hs-night    | medium  |   1 | wide     | 5.38 (5.33–5.40), 1%    | 6.69 (6.67–6.82), 2%     | 5.40 (5.33–5.43), 2%    | 6.75 (6.64–6.77), 2%     |   0.24 |    74 | 1,123,190 |
| hs-night    | medium  |   2 | pressBox | 9.63 (9.57–9.68), 1%    | 10.61 (10.60–10.67), 1%  | 9.62 (9.55–9.63), 1%    | 10.60 (10.40–10.77), 3%  |   0.24 |    73 | 1,123,152 |
| hs-night    | medium  |   2 | field    | 10.94 (10.88–10.95), 1% | 11.86 (11.61–12.19), 5%  | 10.88 (10.82–10.92), 1% | 12.04 (11.48–12.34), 7%  |   0.24 |    76 | 2,856,676 |
| hs-night    | medium  |   2 | wide     | 9.42 (9.26–9.46), 2%    | 10.68 (10.33–10.85), 5%  | 9.33 (9.25–9.42), 2%    | 10.56 (10.22–10.82), 6%  |   0.25 |    74 | 1,123,190 |
| hs-night    | low     |   1 | pressBox | 3.42 (3.38–3.46), 2%    | 4.63 (4.55–5.00), 10%    | –                       | –                        |   0.14 |    46 |   725,338 |
| hs-night    | low     |   1 | field    | 3.15 (3.12–3.50), 12%   | 4.73 (4.34–6.23), 40%    | –                       | –                        |   0.13 |    42 |   725,280 |
| hs-night    | low     |   1 | wide     | 3.34 (3.24–3.35), 3%    | 4.75 (4.53–4.76), 5%     | –                       | –                        |   0.14 |    46 |   725,374 |
| hs-night    | low     |   2 | pressBox | 3.41 (3.34–3.82), 14%   | 4.64 (4.45–5.95), 32%    | –                       | –                        |   0.14 |    46 |   725,338 |
| hs-night    | low     |   2 | field    | 3.14 (3.10–3.20), 3%    | 4.38 (4.35–4.52), 4%     | –                       | –                        |   0.13 |    42 |   725,280 |
| hs-night    | low     |   2 | wide     | 3.31 (3.28–3.34), 2%    | 4.56 (4.48–4.69), 4%     | –                       | –                        |   0.14 |    46 |   725,374 |
| college-day | high    |   1 | pressBox | 5.91 (5.50–5.97), 8%    | 7.76 (6.46–8.36), 24%    | 5.17 (4.61–5.58), 19%   | 7.56 (7.27–9.20), 25%    |   0.20 |    63 | 1,301,438 |
| college-day | high    |   1 | field    | 7.83 (7.62–7.92), 4%    | 8.03 (7.60–9.95), 29%    | 6.70 (5.61–6.82), 18%   | 8.84 (8.35–11.06), 31%   |   0.19 |    68 | 3,035,006 |
| college-day | high    |   1 | wide     | 5.64 (5.51–5.64), 2%    | 6.84 (6.39–6.89), 7%     | 4.40 (4.36–4.44), 2%    | 7.54 (7.08–7.56), 6%     |   0.22 |    63 | 1,301,438 |
| college-day | high    |   2 | pressBox | 12.45 (12.45–12.47), 0% | 11.97 (11.97–12.45), 4%  | 8.52 (8.51–8.60), 1%    | 12.93 (12.69–13.21), 4%  |   0.20 |    63 | 1,301,438 |
| college-day | high    |   2 | field    | 14.68 (14.66–15.15), 3% | 12.92 (12.86–13.04), 1%  | 8.80 (8.76–8.89), 2%    | 13.63 (13.56–13.79), 2%  |   0.18 |    68 | 3,035,006 |
| college-day | high    |   2 | wide     | 12.49 (12.44–12.53), 1% | 11.94 (11.91–12.21), 2%  | 8.46 (8.43–8.52), 1%    | 12.78 (12.68–12.89), 2%  |   0.20 |    63 | 1,301,438 |
| college-day | medium  |   1 | pressBox | 5.62 (5.60–5.68), 1%    | 6.85 (6.60–6.99), 6%     | 4.51 (4.44–4.55), 2%    | 7.49 (7.35–7.56), 3%     |   0.21 |    63 | 1,301,438 |
| college-day | medium  |   1 | field    | 7.58 (7.55–7.67), 2%    | 7.87 (7.64–8.07), 5%     | 5.57 (5.47–5.58), 2%    | 8.58 (8.30–8.63), 4%     |   0.19 |    68 | 3,035,006 |
| college-day | medium  |   1 | wide     | 5.50 (5.43–5.60), 3%    | 6.58 (6.55–6.82), 4%     | 4.29 (4.21–4.31), 2%    | 7.15 (6.94–7.46), 7%     |   0.20 |    63 | 1,301,438 |
| college-day | medium  |   2 | pressBox | 8.67 (8.62–8.77), 2%    | 9.43 (9.18–9.53), 4%     | 6.05 (5.99–6.05), 1%    | 10.17 (9.79–10.28), 5%   |   0.21 |    63 | 1,301,438 |
| college-day | medium  |   2 | field    | 10.90 (10.68–10.97), 3% | 10.77 (10.08–10.81), 7%  | 7.61 (6.95–7.62), 9%    | 11.37 (10.72–11.39), 6%  |   0.23 |    68 | 3,035,006 |
| college-day | medium  |   2 | wide     | 8.84 (8.53–8.89), 4%    | 9.59 (9.10–9.64), 6%     | 6.76 (5.97–6.80), 12%   | 10.15 (9.73–10.16), 4%   |   0.24 |    63 | 1,301,438 |
| college-day | low     |   1 | pressBox | 2.38 (2.37–2.49), 5%    | 4.14 (3.52–4.21), 17%    | –                       | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   1 | field    | 2.26 (2.24–2.33), 4%    | 4.00 (3.35–4.06), 18%    | –                       | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   1 | wide     | 2.49 (2.43–2.49), 2%    | 4.20 (3.49–4.23), 18%    | –                       | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   2 | pressBox | 2.42 (2.40–2.42), 1%    | 4.17 (4.13–4.22), 2%     | –                       | –                        |   0.13 |    45 |   798,028 |
| college-day | low     |   2 | field    | 2.28 (2.25–2.29), 2%    | 3.97 (3.90–4.00), 3%     | –                       | –                        |   0.12 |    43 |   798,014 |
| college-day | low     |   2 | wide     | 2.39 (2.38–2.43), 2%    | 4.12 (3.88–4.17), 7%     | –                       | –                        |   0.13 |    45 |   798,028 |
| pro-dome    | high    |   1 | pressBox | 8.55 (8.44–8.60), 2%    | 10.02 (9.89–10.20), 3%   | 8.52 (8.44–8.60), 2%    | 10.12 (9.88–10.21), 3%   |   0.26 |    71 | 1,412,828 |
| pro-dome    | high    |   1 | field    | 9.84 (9.83–9.89), 1%    | 10.98 (10.85–11.06), 2%  | 9.86 (9.85–9.88), 0%    | 10.85 (10.73–10.97), 2%  |   0.24 |    78 | 3,146,368 |
| pro-dome    | high    |   1 | wide     | 8.05 (7.91–8.10), 2%    | 9.54 (9.24–9.60), 4%     | 8.07 (7.98–8.12), 2%    | 9.58 (9.21–9.60), 4%     |   0.26 |    73 | 1,412,842 |
| pro-dome    | high    |   2 | pressBox | 18.49 (18.46–18.72), 1% | 18.56 (18.06–18.81), 4%  | 18.60 (18.51–18.76), 1% | 18.53 (18.22–18.87), 3%  |   0.23 |    71 | 1,412,828 |
| pro-dome    | high    |   2 | field    | 21.00 (20.69–21.04), 2% | 19.85 (19.16–19.88), 4%  | 20.98 (20.86–21.18), 2% | 19.78 (19.13–19.84), 4%  |   0.27 |    78 | 3,146,368 |
| pro-dome    | high    |   2 | wide     | 18.20 (18.09–18.27), 1% | 18.32 (18.26–19.50), 7%  | 18.11 (17.90–18.16), 1% | 18.30 (18.26–24.30), 33% |   0.31 |    73 | 1,412,842 |
| pro-dome    | medium  |   1 | pressBox | 8.56 (8.49–8.70), 2%    | 10.27 (9.91–11.92), 20%  | 8.47 (8.46–8.62), 2%    | 10.24 (9.84–12.01), 21%  |   0.26 |    71 | 1,412,828 |
| pro-dome    | medium  |   1 | field    | 9.96 (9.77–9.98), 2%    | 11.08 (10.66–11.77), 10% | 9.91 (9.80–9.98), 2%    | 11.10 (10.67–13.14), 22% |   0.22 |    78 | 3,146,368 |
| pro-dome    | medium  |   1 | wide     | 8.06 (8.02–8.20), 2%    | 9.36 (9.24–9.66), 4%     | 8.01 (7.87–8.10), 3%    | 9.27 (9.14–9.68), 6%     |   0.24 |    73 | 1,412,842 |
| pro-dome    | medium  |   2 | pressBox | 12.87 (12.86–13.06), 2% | 13.79 (13.73–14.22), 4%  | 12.94 (12.82–13.08), 2% | 13.73 (13.60–14.23), 5%  |   0.23 |    71 | 1,412,828 |
| pro-dome    | medium  |   2 | field    | 14.67 (14.58–14.82), 2% | 14.69 (14.55–15.20), 4%  | 14.70 (14.52–14.94), 3% | 14.70 (14.44–15.16), 5%  |   0.21 |    78 | 3,146,368 |
| pro-dome    | medium  |   2 | wide     | 12.27 (12.26–12.51), 2% | 13.14 (12.89–13.66), 6%  | 12.33 (12.32–12.51), 2% | 13.15 (12.86–13.69), 6%  |   0.23 |    73 | 1,412,842 |
| pro-dome    | low     |   1 | pressBox | 5.02 (4.90–5.04), 3%    | 6.28 (6.03–6.58), 9%     | –                       | –                        |   0.13 |    41 |   899,128 |
| pro-dome    | low     |   1 | field    | 4.55 (4.54–4.82), 6%    | 6.30 (5.64–7.73), 33%    | –                       | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   1 | wide     | 5.04 (5.03–5.09), 1%    | 6.33 (6.14–6.72), 9%     | –                       | –                        |   0.13 |    43 |   899,142 |
| pro-dome    | low     |   2 | pressBox | 5.00 (4.96–5.09), 3%    | 6.30 (6.08–6.68), 10%    | –                       | –                        |   0.14 |    41 |   899,128 |
| pro-dome    | low     |   2 | field    | 4.59 (4.57–4.66), 2%    | 6.01 (5.92–6.25), 5%     | –                       | –                        |   0.14 |    43 |   899,142 |
| pro-dome    | low     |   2 | wide     | 5.14 (5.07–5.39), 6%    | 6.70 (6.38–7.21), 12%    | –                       | –                        |   0.14 |    43 |   899,142 |

## Tiers side by side

Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against medium.

| Venue       | DPR | Camera   |      low |        medium |          high | Δ low − medium, still | Δ high − medium, still |
| ----------- | --: | -------- | -------: | ------------: | ------------: | --------------------: | ---------------------: |
| hs-night    |   1 | pressBox | 4.63 / – |   7.26 / 7.10 |   8.40 / 8.39 |                 -2.63 |                  +1.14 |
| hs-night    |   1 | field    | 4.73 / – |   8.13 / 8.14 |   9.69 / 9.45 |                 -3.40 |                  +1.56 |
| hs-night    |   1 | wide     | 4.75 / – |   6.69 / 6.75 |   8.51 / 8.05 |                 -1.94 |                  +1.82 |
| hs-night    |   2 | pressBox | 4.64 / – | 10.61 / 10.60 | 14.82 / 14.90 |                 -5.97 |                  +4.21 |
| hs-night    |   2 | field    | 4.38 / – | 11.86 / 12.04 | 15.87 / 15.85 |                 -7.48 |                  +4.01 |
| hs-night    |   2 | wide     | 4.56 / – | 10.68 / 10.56 | 14.73 / 14.29 |                 -6.12 |                  +4.05 |
| college-day |   1 | pressBox | 4.14 / – |   6.85 / 7.49 |   7.76 / 7.56 |                 -2.71 |                  +0.91 |
| college-day |   1 | field    | 4.00 / – |   7.87 / 8.58 |   8.03 / 8.84 |                 -3.87 |                  +0.16 |
| college-day |   1 | wide     | 4.20 / – |   6.58 / 7.15 |   6.84 / 7.54 |                 -2.38 |                  +0.26 |
| college-day |   2 | pressBox | 4.17 / – |  9.43 / 10.17 | 11.97 / 12.93 |                 -5.26 |                  +2.54 |
| college-day |   2 | field    | 3.97 / – | 10.77 / 11.37 | 12.92 / 13.63 |                 -6.80 |                  +2.15 |
| college-day |   2 | wide     | 4.12 / – |  9.59 / 10.15 | 11.94 / 12.78 |                 -5.47 |                  +2.35 |
| pro-dome    |   1 | pressBox | 6.28 / – | 10.27 / 10.24 | 10.02 / 10.12 |                 -3.99 |                  -0.25 |
| pro-dome    |   1 | field    | 6.30 / – | 11.08 / 11.10 | 10.98 / 10.85 |                 -4.78 |                  -0.10 |
| pro-dome    |   1 | wide     | 6.33 / – |   9.36 / 9.27 |   9.54 / 9.58 |                 -3.03 |                  +0.18 |
| pro-dome    |   2 | pressBox | 6.30 / – | 13.79 / 13.73 | 18.56 / 18.53 |                 -7.49 |                  +4.77 |
| pro-dome    |   2 | field    | 6.01 / – | 14.69 / 14.70 | 19.85 / 19.78 |                 -8.68 |                  +5.16 |
| pro-dome    |   2 | wide     | 6.70 / – | 13.14 / 13.15 | 18.32 / 18.30 |                 -6.44 |                  +5.18 |

## Scene and memory

Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.

| Venue       | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |
| ----------- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |
| hs-night    | high    |   1 |        101 |       45 |      129 |      312.8 |            97.8 |      21.8 |      71.1 |                     83 |
| hs-night    | high    |   2 |        101 |       45 |      129 |      383.9 |               3 |      21.8 |     284.6 |                     83 |
| hs-night    | medium  |   1 |        100 |       34 |      125 |      278.6 |               3 |      21.8 |      71.1 |                     73 |
| hs-night    | medium  |   2 |        100 |       34 |      125 |      278.6 |               3 |      21.8 |     160.1 |                     73 |
| hs-night    | low     |   1 |         52 |       28 |       64 |      206.7 |               3 |       5.4 |      71.1 |                     46 |
| hs-night    | low     |   2 |         52 |       28 |       64 |      206.7 |               3 |       5.4 |      71.1 |                     46 |
| college-day | high    |   1 |         92 |       29 |      100 |      326.9 |               3 |        27 |      71.1 |                     87 |
| college-day | high    |   2 |         92 |       29 |      100 |      326.9 |               3 |        27 |     284.6 |                     87 |
| college-day | medium  |   1 |         92 |       29 |      100 |      279.8 |               3 |        27 |      71.1 |                     87 |
| college-day | medium  |   2 |         92 |       29 |      100 |      279.8 |               3 |        27 |     160.1 |                     87 |
| college-day | low     |   1 |         51 |       26 |       43 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| college-day | low     |   2 |         51 |       26 |       43 |      221.1 |               3 |       8.9 |      71.1 |                     45 |
| pro-dome    | high    |   1 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |      71.1 |                     71 |
| pro-dome    | high    |   2 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |     284.6 |                     71 |
| pro-dome    | medium  |   1 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |      71.1 |                     71 |
| pro-dome    | medium  |   2 |         90 |       28 |       88 |      255.2 |               3 |      29.6 |     160.1 |                     71 |
| pro-dome    | low     |   1 |         44 |       22 |       67 |      198.9 |               3 |      12.1 |      71.1 |                     41 |
| pro-dome    | low     |   2 |         44 |       22 |       67 |      198.9 |               3 |      12.1 |      71.1 |                     41 |

## Load and idle

Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).

| Venue, quality, DPR       | Ready ms                  | First frame ms         | Compile frames ms      | Programs | Idle draws |
| ------------------------- | ------------------------- | ---------------------- | ---------------------- | -------: | ---------- |
| hs-night--high--dpr1      | 2050.60 (2025.30–2193.50) | 143.40 (142.90–148.20) | 154.40 (154.40–160.30) |      129 | 0, 0, 0    |
| hs-night--high--dpr2      | 2107.50 (2038.60–2128.10) | 144.00 (142.20–147.10) | 156.50 (153.20–158.90) |      129 | 0, 0, 0    |
| hs-night--medium--dpr1    | 2045.90 (2020.60–2051.80) | 145.00 (144.00–148.60) | 157.40 (157.40–160.80) |      125 | 0, 0, 0    |
| hs-night--medium--dpr2    | 2055.80 (2048.60–2097.30) | 145.40 (143.10–145.90) | 157.70 (155.50–159.40) |      125 | 0, 0, 0    |
| hs-night--low--dpr1       | 1365.80 (1329.40–1369.90) | 140.50 (139.20–140.80) | 147.40 (147.00–147.70) |       64 | 0, 0, 0    |
| hs-night--low--dpr2       | 1308.60 (1307.20–1352.00) | 135.70 (135.30–137.40) | 143.00 (142.90–145.00) |       64 | 0, 0, 0    |
| college-day--high--dpr1   | 1659.90 (1624.10–1687.60) | 149.90 (147.80–152.10) | 162.60 (159.70–164.40) |      100 | 0, 0, 0    |
| college-day--high--dpr2   | 1658.00 (1655.00–1679.80) | 148.00 (146.00–148.10) | 159.90 (159.00–160.90) |      100 | 0, 0, 0    |
| college-day--medium--dpr1 | 1774.70 (1676.00–1936.10) | 150.60 (146.40–179.20) | 162.50 (158.30–192.90) |      100 | 0, 0, 0    |
| college-day--medium--dpr2 | 1706.90 (1690.10–1869.10) | 149.00 (147.10–157.20) | 160.80 (159.40–171.00) |      100 | 0, 0, 0    |
| college-day--low--dpr1    | 1373.90 (1220.50–1410.00) | 145.50 (131.80–146.70) | 152.60 (138.20–153.70) |       43 | 0, 0, 0    |
| college-day--low--dpr2    | 1354.20 (1210.20–1358.30) | 143.20 (137.20–147.30) | 150.50 (143.80–154.70) |       43 | 0, 0, 0    |
| pro-dome--high--dpr1      | 1877.70 (1707.40–1919.40) | 155.20 (155.20–155.70) | 179.10 (168.90–180.60) |       88 | 0, 0, 0    |
| pro-dome--high--dpr2      | 1927.20 (1718.30–2073.40) | 152.90 (152.30–168.50) | 178.60 (166.00–198.70) |       88 | 0, 0, 0    |
| pro-dome--medium--dpr1    | 1869.10 (1756.80–1916.80) | 156.50 (145.70–157.70) | 176.40 (170.20–181.70) |       88 | 0, 0, 0    |
| pro-dome--medium--dpr2    | 1847.00 (1730.00–1860.30) | 156.40 (151.80–157.60) | 177.10 (168.80–182.80) |       88 | 0, 0, 0    |
| pro-dome--low--dpr1       | 1238.60 (1213.20–1347.50) | 149.00 (145.30–158.50) | 155.30 (151.40–167.50) |       67 | 0, 0, 0    |
| pro-dome--low--dpr2       | 1216.10 (1187.70–1333.20) | 144.50 (134.40–155.70) | 150.90 (149.70–162.90) |       67 | 0, 0, 0    |
