/**
 * The knee of a leg: where it goes for the ankle to reach a point, the thigh
 * and shin keeping their lengths (om-pose `two_bone`). For the one-count
 * changes (`changeStep.ts`) and the guard's body work (`bodyWorkClip.ts`).
 *
 * Pure: no three.js.
 */

type V3 = readonly [number, number, number];

/** Added to what is divided by, so a zero length divides to nothing. */
const TINY = 1e-9;

/**
 * For a leg from `hip` to `target`: the knee, bending toward the point
 * `hint`, and the ankle, which is `target` or the nearest to it on the line
 * from the hip that the leg can reach.
 */
export function twoBone(
    hip: V3,
    target: V3,
    hint: V3,
    thigh: number,
    shin: number,
): {
    knee: [number, number, number];
    ankle: [number, number, number];
} {
    const [x, y, z] = [
        target[0] - hip[0],
        target[1] - hip[1],
        target[2] - hip[2],
    ];
    const far = Math.hypot(x, y, z);
    const k = 1 / (far + TINY);
    const [ux, uy, uz] = [x * k, y * k, z * k];
    const reach = Math.min(
        Math.max(far, Math.abs(thigh - shin) + 1e-4),
        thigh + shin - 1e-6,
    );
    // the knee's place along the line from hip to ankle, and how far off it
    const along = (thigh * thigh + reach * reach - shin * shin) / (2 * reach);
    const off = Math.sqrt(Math.max(thigh * thigh - along * along, 0));
    // the way it bends: toward the hint, across that line
    let [px, py, pz] = [hint[0] - hip[0], hint[1] - hip[1], hint[2] - hip[2]];
    const on = px * ux + py * uy + pz * uz;
    [px, py, pz] = [px - ux * on, py - uy * on, pz - uz * on];
    const one = 1 / (Math.hypot(px, py, pz) + TINY);
    [px, py, pz] = [px * one, py * one, pz * one];
    return {
        knee: [
            hip[0] + ux * along + px * off,
            hip[1] + uy * along + py * off,
            hip[2] + uz * along + pz * off,
        ],
        ankle: [hip[0] + ux * reach, hip[1] + uy * reach, hip[2] + uz * reach],
    };
}
