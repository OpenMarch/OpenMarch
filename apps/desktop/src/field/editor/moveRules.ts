import type { FieldProperties } from "@openmarch/core";
import type { UiSettings } from "@/stores/UiSettingsStore";
import {
    getRoundCoordinates2,
    roundingLinesOf,
} from "@/utilities/CoordinateActions";
import type { FieldPoint } from "./fieldEditor";
import { edgesAndCenter, pullShift, type LinePull } from "./linePull";
import {
    followPointer,
    type MarcherPosition,
    type MoveTransform,
} from "./moveGesture";

/**
 * The rules that modify a marcher drag (#197, #189 user stories 36 to 40;
 * rules table: Snapping, Lock X / Lock Y; held roles from the modifier roles
 * design, version A: fine and constrain). Pure: the move gesture calls them
 * on every pointer event, and when a role key changes mid-drag, with the
 * settings and roles as they are then, so what's drawn is what's dropped.
 */

/** What the drag rules read from the app's settings and the field. */
export type MoveRules = {
    /** The coordinate-rounding settings (`UiSettings.coordinateRounding`); 0 or none on an axis is off. */
    rounding: UiSettings["coordinateRounding"];
    /** The marchers can't move along X (the toolbar's Lock X). */
    lockX: boolean;
    /** The marchers can't move along Y (the toolbar's Lock Y). */
    lockY: boolean;
    /** The grid rounding is measured on; null (no field yet) turns snapping off. */
    grid: Pick<FieldProperties, "centerFrontPoint" | "pixelsPerStep"> | null;
    /** The Snap toggle; off turns snapping off. On when omitted. */
    snap?: boolean;
    /** The field's lines a dragged selection lands on (#585); none when omitted. */
    pull?: LinePull | null;
};

/** Fine moves the selection at this fraction of the pointer's speed. */
export const PRECISION_SPEED = 0.25;

/**
 * The drag rules as a {@link MoveTransform}, reading `rules` on every call:
 *
 * - Lock X / Lock Y keep that axis where the marchers started.
 * - Constrain keeps the marchers on one axis too, across or down, whichever
 *   the drag has gone further along, on top of the locks.
 * - With coordinate rounding on, one marcher snaps onto the rounding grid; a
 *   group moves in whole rounding steps, so each marcher keeps its offset
 *   from the grid.
 * - An axis rounded to the field's lines (`toLinesX` / `toLinesY`) puts one
 *   marcher on the nearest line (checkpoints and half lines); a group's
 *   nearest edge or center lands on one, so the formation keeps its shape.
 * - Fine (precision), or the Snap toggle off, turns snapping off.
 * - The selection's nearest edge or center within reach of one of the field's lines (yard lines,
 *   hashes, sidelines) lands on it, on each axis it moves along that `pull` reaches on (#585;
 *   `settingsMoveOptions` reaches only where rounding is off). Fine still lands on lines, as a box
 *   shape does (owner on #453); the Snap toggle off doesn't.
 *
 * Fine's quarter speed is in the delta already ({@link precisionDelta}).
 */
export function ruledMove(rules: () => MoveRules): MoveTransform {
    return (delta, roles, starts) => {
        const { rounding, grid, snap: snapOn = true, pull, ...locks } = rules();
        const across = Math.abs(locks.lockX ? 0 : delta.x);
        const down = Math.abs(locks.lockY ? 0 : delta.y);
        const lockX = locks.lockX || (roles.constrain && down > across);
        const lockY = locks.lockY || (roles.constrain && down <= across);
        const locked = { x: lockX ? 0 : delta.x, y: lockY ? 0 : delta.y };
        const snap = grid !== null && snapOn && !roles.fine;
        const free = followPointer(locked, roles, starts);
        const lines = snapOn ? pull : null;
        const onLines = (placed: MarcherPosition[]) =>
            lines ? pullOntoLines(placed, free, lockX, lockY, lines) : placed;
        if (!snap) return onLines(free);

        if (starts.length === 1) {
            const [start] = starts;
            const rounded = getRoundCoordinates2({
                coordinate: {
                    xPixels: start.x + locked.x,
                    yPixels: start.y + locked.y,
                },
                uiSettings: { coordinateRounding: rounding },
                fieldProperties: grid,
            });
            return onLines([
                {
                    id: start.id,
                    x: lockX ? start.x : rounded.xPixels,
                    y: lockY ? start.y : rounded.yPixels,
                },
            ]);
        }

        const toLines = { x: !!rounding?.toLinesX, y: !!rounding?.toLinesY };
        const stepped = {
            x: toLines.x
                ? locked.x
                : wholeSteps(locked.x, rounding?.nearestXSteps, grid),
            y: toLines.y
                ? locked.y
                : wholeSteps(locked.y, rounding?.nearestYSteps, grid),
        };
        const moved = followPointer(stepped, roles, starts);
        // An axis rounded to lines: the edge or center nearest a line lands on it, however far
        const roundLines =
            toLines.x || toLines.y ? roundingLinesOf(grid) : null;
        const onto = (axis: "x" | "y", lockedAxis: boolean) =>
            roundLines && toLines[axis] && !lockedAxis
                ? pullShift(
                      edgesAndCenter(moved, axis),
                      roundLines[axis],
                      Infinity,
                  )
                : null;
        const shift = { x: onto("x", lockX), y: onto("y", lockY) };
        // As getRoundCoordinates2 does, so float noise never reaches a save
        return onLines(
            moved.map(({ id, x, y }) => ({
                id,
                x: thousandths(x + (shift.x ?? 0)),
                y: thousandths(y + (shift.y ?? 0)),
            })),
        );
    };
}

/**
 * `placed` with each axis that isn't locked moved onto the nearest of the field's lines within
 * reach of where the pointer has the marchers (`free`, before any rounding): their edges and
 * center along it, so the formation keeps its shape. An axis with no line near keeps `placed`.
 */
function pullOntoLines(
    placed: MarcherPosition[],
    free: readonly MarcherPosition[],
    lockX: boolean,
    lockY: boolean,
    { lines, radius }: LinePull,
): MarcherPosition[] {
    const shift = (axis: "x" | "y", locked: boolean) =>
        locked
            ? null
            : pullShift(edgesAndCenter(free, axis), lines[axis], radius[axis]);
    const x = shift("x", lockX);
    const y = shift("y", lockY);
    if (x === null && y === null) return placed;
    return placed.map((p, i) => ({
        id: p.id,
        x: x === null ? p.x : thousandths(free[i].x + x),
        y: y === null ? p.y : thousandths(free[i].y + y),
    }));
}

/** `value` to three decimal places, the precision rounding saves. */
const thousandths = (value: number) => Math.round(value * 1000) / 1000;

/** `distance` rounded to whole multiples of `steps` steps; unchanged when `steps` is off. */
function wholeSteps(
    distance: number,
    steps: number | undefined,
    grid: Pick<FieldProperties, "pixelsPerStep">,
): number {
    if (!steps) return distance;
    const size = Math.abs(steps) * grid.pixelsPerStep;
    return Math.round(distance / size) * size;
}

/**
 * How far a drag has moved the marchers, with fine at {@link PRECISION_SPEED}.
 * `lag` is how far they've fallen behind the pointer, in field units.
 */
export type PrecisionTrack = {
    /** The pointer's delta from the press at the last event. */
    pointer: FieldPoint;
    /** How far the marchers trail the pointer's delta. */
    lag: FieldPoint;
};

export const PRECISION_START: PrecisionTrack = {
    pointer: { x: 0, y: 0 },
    lag: { x: 0, y: 0 },
};

/**
 * The marchers' delta for a pointer at `pointer` (its delta from the press),
 * after `track`. The distance the pointer moved since the last event counts
 * at a quarter while fine is on, in full otherwise. So fine turning on or off
 * mid-drag doesn't jump: the marchers carry on from where they are, at the
 * new speed (the drag re-anchors on every event). Without fine the marchers
 * keep their lag; with none they follow the pointer exactly.
 */
export function precisionDelta(
    track: PrecisionTrack,
    pointer: FieldPoint,
    fine: boolean,
): { delta: FieldPoint; track: PrecisionTrack } {
    const slowed = fine ? 1 - PRECISION_SPEED : 0;
    const lag = {
        x: track.lag.x + (pointer.x - track.pointer.x) * slowed,
        y: track.lag.y + (pointer.y - track.pointer.y) * slowed,
    };
    return {
        delta: { x: pointer.x - lag.x, y: pointer.y - lag.y },
        track: { pointer, lag },
    };
}

/**
 * `track` re-anchored so the marchers' delta is `drawn`, where they're drawn
 * now. The move gesture calls it when fine turns on: a drag snapped to the
 * grid goes on slowly from the grid point, not from the unsnapped pointer.
 */
export function anchorAt(
    track: PrecisionTrack,
    drawn: FieldPoint,
): PrecisionTrack {
    return {
        pointer: track.pointer,
        lag: { x: track.pointer.x - drawn.x, y: track.pointer.y - drawn.y },
    };
}
