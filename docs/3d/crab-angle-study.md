# Interpolating crab steps

Keep the recorded crab angles. Rebuilding a step from two nearby clips
reduced sole travel from about 2 in to under 0.2 in at 37.5°. But at
37.49° it introduced shoe overlap where the selected clip had none.
At 97.5° it brought the knees less than an inch apart.

## What plays today

Percussion travels in a crab step unless the
[show's performer defaults](../../apps/desktop/src/view3d/core/performerDefaults.ts)
make it slide. [Marcher motion](../../apps/desktop/src/view3d/window/performers/marchers/marcherMotion.ts)
passes that choice, the facing and the drill positions to
[the planner](../../apps/desktop/src/view3d/core/marchers/planner.ts),
which uses [`crabDirection`](../../apps/desktop/src/view3d/core/marchers/crab.ts)
to pick the nearest recorded angle from the marcher's facing. It keeps the
hips square and [blends step sizes](../../apps/desktop/src/view3d/render/step-blend.js)
within that angle. During a steady loop the body follows the drill. If the
clip's angle differs from the direction of travel, a planted foot can slide.

## How the prototype worked

The test used steady left crab loops at 8-to-5 (5 yards in eight steps),
with 30 samples per count over two counts. The three height classes
(`h090`, `h100`, `h110`) scale the neutral average body to 90%, 100% and
110%. These offline measurements exclude transitions, renderer blending
and other body shapes.

For each sample, the prototype rotated each clip's horizontal ankle
offsets into the requested travel direction. It averaged the rotated
offsets, weighting each clip by how close its angle was to the target.
It shifted each blended heel and ball by the same displacement as its
ankle, then used the blended knee positions as hints for the
[live change rig's two-bone solver](../../apps/desktop/src/view3d/window/performers/marchers/liveChange.ts).

- **Sole travel** measures sliding. For each foot, the test picked the
  lowest sole vertex at frame 10 after touchdown and tracked that same
  point over frames 0–21, before release. It added straight body travel
  along the requested line and averaged the two horizontal path lengths.
- **Shoe overlap** counts samples out of 60 where triangles on opposite
  shoes intersected after skinning. The test included only triangles
  entirely below 4.13 in in the unscaled bind pose.

## Rebuilding a known angle

The prototype used only 30° and 60° to rebuild 45°. The recorded 45°
loop served as the reference. Ankle error gives the root mean square
and peak distances between corresponding ankles across both legs and
all samples. The other columns give the recording first and the
reconstruction second.

| Height | Ankle error, RMS / peak (in) | Sole travel (in) | Knee bend (degrees)   | Frames with shoe overlap |
| ------ | ---------------------------- | ---------------- | --------------------- | ------------------------ |
| h090   | 1.21 / 2.48                  | 0.18 / 0.18      | 11.5–52.3 / 11.0–51.8 | 3 / 2                    |
| h100   | 1.34 / 2.36                  | 0.17 / 0.17      | 11.5–51.1 / 10.8–50.4 | 3 / 3                    |
| h110   | 1.43 / 3.15                  | 0.16 / 0.17      | 11.5–49.8 / 10.8–48.9 | 3 / 2                    |

In both loops the left foot opened and the right crossed in front.
The ankles switched sides one or two samples later in the reconstruction
and switched back at the same sample as in the recording. Across the
three heights the largest change in knee bend between consecutive samples
fell from 7.0° to 6.3°. At each height the hips stayed square and varied
in height by less than 0.001 in. Sampling backward reproduced the same
local positions and rotations at every sample for both the 45° and
37.5° reconstructions at all three heights.

## Between 30° and 45°

The planner checks angles in ascending order and switches only for a
closer match, so an exact tie goes to 30°. Rounding can tip the result.
With a heading of zero and an 8-to-5 step computed with sine and cosine
at 37.5°, the planner calculated 37.50000000000001° and chose 45°.

The table compares that 45° clip with a reconstruction from 30° and 45°,
both traveling at 37.5°. Ankle drift is the larger of the two ankles'
peak-to-peak distances perpendicular to travel. It measures the side-to-side
motion of one ankle relative to its rail.

| Height | Sole travel, 45° / rebuilt (in) | Ankle drift, 45° / rebuilt (in) | Frames with shoe overlap, 45° / rebuilt |
| ------ | ------------------------------- | ------------------------------- | --------------------------------------- |
| h090   | 2.08 / 0.18                     | 2.43 / 0.44                     | 3 / 1                                   |
| h100   | 2.10 / 0.17                     | 2.81 / 0.49                     | 3 / 1                                   |
| h110   | 2.12 / 0.16                     | 3.17 / 0.54                     | 3 / 2                                   |

The recorded 45° loop already had three frames of shoe overlap at each
height. Just below the midpoint, at 37.49°, the planner chose 30° and
the shoes never overlapped. Rebuilding 37.49° introduced one frame of
overlap at h090 and h100 and two at h110.

## Between 90° and 105°

[The crab step](technique.md#the-crab-step) calls for the crossing foot to
land in front through 90° and behind on a back diagonal. In these left
crab loops, the right foot makes that crossing. At h100 the knees stayed
at least 3.47 in apart at 90° and 3.72 in apart at 105°.

At 97.5° the planner plays one of those two loops. The prototype averaged
their paths instead. The minimum distance between knee centers dropped
to 0.87 in at h090, 0.64 in at h100 and 0.65 in at h110.
Any future reconstruction needs to choose which foot passes in front
before solving the legs and check shoe clearance throughout the swing.

## Cost

Reconstructing 45° and 37.5° took 11–23 ms per 60-sample loop in the
original local run and 13–42 ms in a repeat run. These timings cover
sampling and retargeting alone and exclude loading, skinning and baking.

A [baked loop](../../apps/desktop/src/view3d/render/bakeLayout.ts) needs
60 samples plus a closing row. With 23 bones and one prop matrix, that
comes to 61 × 24 × 64 bytes, or 91.5 KiB before texture padding. A
one-count live change slot holds only 31 rows. The offline test added
no runtime rows or slots. The [bake texture budgets](../../apps/desktop/src/view3d/render/bakeFormat.ts)
are 160 MiB on web and 256 MiB on desktop. The
[live change pool](../../apps/desktop/src/view3d/render/livePool.ts)
within that texture has its own targets of 16 and 32 MiB respectively.
