# Quality change hitch

Longest gap between two animation frames in the 3 s after the change (a rebuild or a shader compile blocks the main thread), gaps over 50 ms, and render calls. Press box camera, paused show, 300 performers.

| Tree                              | Venue       | DPR | Change      | Longest frame ms | Gaps > 50 ms | Renders | After                          |
| --------------------------------- | ----------- | --: | ----------- | ---------------: | -----------: | ------: | ------------------------------ |
| base 3d_lighting-pass-55796df3    | hs-night    |   1 | mode low    |            266.7 |            2 |     152 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | hs-night    |   1 | mode high   |            616.6 |            3 |    1200 | high, high build, scale 1      |
| base 3d_lighting-pass-55796df3    | hs-night    |   1 | mode low    |            233.4 |            3 |     153 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | hs-night    |   2 | mode low    |              250 |            2 |     153 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | hs-night    |   2 | mode high   |            566.6 |            3 |    1222 | high, high build, scale 1      |
| base 3d_lighting-pass-55796df3    | hs-night    |   2 | mode low    |            283.3 |            2 |     151 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | college-day |   1 | mode low    |              250 |            2 |     155 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | college-day |   1 | mode high   |            633.3 |            2 |     141 | high, high build, scale 1      |
| base 3d_lighting-pass-55796df3    | college-day |   1 | mode low    |            233.3 |            3 |     157 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | college-day |   2 | mode low    |              250 |            2 |     155 | low, low build, scale 1        |
| base 3d_lighting-pass-55796df3    | college-day |   2 | mode high   |              500 |            3 |     138 | high, high build, scale 1      |
| base 3d_lighting-pass-55796df3    | college-day |   2 | mode low    |            233.4 |            2 |     158 | low, low build, scale 1        |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode high   |             16.8 |            0 |    1980 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode low    |            283.3 |            2 |     149 | low, low build, scale 1        |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode medium |            533.3 |            3 |     112 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | mode auto   |             16.8 |            0 |      91 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | rung 0      |             32.2 |            0 |    1980 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | rung 3      |             16.8 |            0 |     180 | medium, high build, scale 0.75 |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | rung 4      |             16.8 |            0 |     180 | low, high build, scale 1       |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   1 | rung 2      |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode medium |             33.3 |            0 |     179 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode high   |             49.7 |            0 |    1969 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode low    |            266.6 |            2 |     149 | low, low build, scale 1        |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode medium |            616.6 |            4 |     108 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | mode auto   |             16.8 |            0 |      91 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | rung 0      |             33.3 |            0 |    1969 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | rung 3      |             16.8 |            0 |     180 | medium, high build, scale 0.75 |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | rung 4      |             16.8 |            0 |     180 | low, high build, scale 1       |
| feature 3d_quality-tiers-067e60d7 | hs-night    |   2 | rung 2      |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode high   |             16.8 |            0 |     180 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode medium |             16.8 |            0 |     181 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode low    |            266.7 |            2 |     156 | low, low build, scale 1        |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode medium |            466.6 |            4 |     139 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | mode auto   |             16.8 |            0 |      91 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | rung 0      |             16.8 |            0 |     181 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | rung 3      |             16.8 |            0 |     180 | medium, high build, scale 0.75 |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | rung 4      |             83.4 |            1 |     176 | low, high build, scale 1       |
| feature 3d_quality-tiers-067e60d7 | college-day |   1 | rung 2      |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode high   |             16.8 |            0 |     180 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode medium |             16.8 |            0 |     180 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode low    |            249.9 |            2 |     155 | low, low build, scale 1        |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode medium |            483.4 |            4 |     136 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | mode auto   |             16.8 |            0 |      91 | medium, high build, scale 1    |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | rung 0      |             16.8 |            0 |     180 | high, high build, scale 1      |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | rung 3      |             33.4 |            0 |     179 | medium, high build, scale 0.75 |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | rung 4      |             16.8 |            0 |     180 | low, high build, scale 1       |
| feature 3d_quality-tiers-067e60d7 | college-day |   2 | rung 2      |             16.8 |            0 |     181 | medium, high build, scale 1    |
