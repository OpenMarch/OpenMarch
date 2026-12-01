/**
 * A Curve drawn freehand (`shapes/pencil`), once the drag curves: the stroke becomes the line's
 * points by the same rule a path's stroke does (`pencilPoints`), so the two feel the same. The
 * line starts where the press landed and ends where the stroke ended, landed as a clicked point is
 * (on the grid unless fine); a stroke that comes back round to its start closes the line, an
 * outline to fill or march round.
 */
import { pencilPoints, STROKE_CLOSE_STEPS } from "../pencil/pencilStroke";
import type { ToolEnv } from "../tool/toolKind";
import type { XY } from "../types";
import {
    closeLine,
    landPoint,
    linePath,
    SMOOTH,
    type LineParams,
} from "./lineGeometry";

/** How near its start, in steps, a stroke ends to close the line round */
export const SKETCH_CLOSE_STEPS = STROKE_CLOSE_STEPS;

/**
 * The line a stroke pressed at `from` through `samples` draws, or undefined while it's too short
 * (under half a step, or never a step from `from`). Every point between the ends is smooth; a
 * closed line's are all smooth.
 */
export function sketchLine(
    from: XY,
    samples: readonly XY[],
    n: number,
    env: ToolEnv,
): LineParams | undefined {
    const start = landPoint(from, env);
    const drawn = pencilPoints(start, samples, env.stepPx);
    if (drawn.length === 0) return undefined;
    const last = drawn.at(-1)!.at;
    const closes =
        drawn.length >= 3 &&
        Math.hypot(last.x - start.x, last.y - start.y) <=
            SKETCH_CLOSE_STEPS * env.stepPx;
    if (closes) {
        const ring = drawn.slice(0, -1).map(({ at }) => ({
            x: at.x,
            y: at.y,
            tension: SMOOTH,
        }));
        return closeLine(
            {
                points: [{ ...start, tension: SMOOTH }, ...ring],
                spacing: { mode: "fit" },
            },
            n,
            env,
        );
    }
    const end = landPoint(last, env);
    const line: LineParams = {
        points: [
            { ...start, tension: 0 },
            ...drawn
                .slice(0, -1)
                .map(({ at }) => ({ x: at.x, y: at.y, tension: SMOOTH })),
            { ...end, tension: 0 },
        ],
        spacing: { mode: "fit" },
    };
    return linePath(line).length < env.stepPx / 2 ? undefined : line;
}
