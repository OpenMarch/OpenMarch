/**
 * A Curve drawn freehand (`shapes/pencil`), once the drag curves: the stroke becomes the line's
 * points by the same rule a path's stroke does (`pencilPoints`), so the two feel the same. The
 * line starts where the press landed and ends where the stroke ended, landed as a clicked point is
 * (on the grid unless fine); a stroke that comes back round to its start closes the line, an
 * outline to fill or march round.
 */
import {
    clearOfEnd,
    pencilPoints,
    STROKE_CLOSE_STEPS,
} from "../pencil/pencilStroke";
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
 * (under half a step, or never a step from `from`). Every point is smooth, the ends too when there
 * are points between them; a closed line's are all smooth.
 */
export function sketchLine(
    from: XY,
    samples: readonly XY[],
    n: number,
    env: ToolEnv,
): LineParams | undefined {
    const start = landPoint(from, env);
    const drawn = pencilPoints(start, samples, env);
    if (drawn.length === 0) return undefined;
    const last = drawn.at(-1)!.at;
    // Closed, the stroke's end is the start: the points before it keep clear of that
    const around = clearOfEnd(drawn.slice(0, -1), start, env);
    const closes =
        around.length >= 2 &&
        Math.hypot(last.x - start.x, last.y - start.y) <=
            SKETCH_CLOSE_STEPS * env.stepPx;
    if (closes) {
        const ring = around.map(({ at }) => ({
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
    const between = clearOfEnd(drawn.slice(0, -1), end, env);
    // Its ends are Smooth beside a smooth point, as a path's ends bend (R-14), so the stroke draws
    // the same curve here as with the path pen
    const ends = between.length > 0 ? SMOOTH : 0;
    const line: LineParams = {
        points: [
            { ...start, tension: ends },
            ...between.map(({ at }) => ({ x: at.x, y: at.y, tension: SMOOTH })),
            { ...end, tension: ends },
        ],
        spacing: { mode: "fit" },
    };
    return linePath(line).length < env.stepPx / 2 ? undefined : line;
}
