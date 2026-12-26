import type { UiSettings } from "@/stores/UiSettingsStore";
import type { XY } from "../types";
import type { ToolEnv } from "./toolKind";

/**
 * The grid shapes snap to: the person's Coordinate Rounding, each axis on its own, or half steps
 * on an axis with no step size set. Everything here is pure; `toolEnvFor` reads the settings.
 */

type Axis = "x" | "y";

/** The Coordinate Rounding step size on each axis that has one, in field units */
export interface StepRounding {
    readonly x?: number;
    readonly y?: number;
}

type GridEnv = Pick<ToolEnv, "stepPx" | "rounding">;

/** The step sizes set in Coordinate Rounding, in field units; undefined with none on either axis */
export function stepRoundingOf(
    rounding: UiSettings["coordinateRounding"],
    stepPx: number,
): StepRounding | undefined {
    const size = (steps: number | undefined, toLines: boolean | undefined) =>
        steps && steps > 0 && !toLines ? steps * stepPx : undefined;
    const x = size(rounding?.nearestXSteps, rounding?.toLinesX);
    const y = size(rounding?.nearestYSteps, rounding?.toLinesY);
    if (x === undefined && y === undefined) return undefined;
    return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
}

/**
 * How far apart the grid's spots are along `axis`, in field units. With no axis (a length that
 * runs neither way, such as a circle's radius) it's the coarser of the two, so the length suits both.
 */
export function gridUnit(env: GridEnv, axis: Axis | null = null): number {
    const half = env.stepPx / 2;
    if (axis) return env.rounding?.[axis] ?? half;
    return env.rounding
        ? Math.max(env.rounding.x ?? half, env.rounding.y ?? half)
        : half;
}

/** Whether a shape's spacings follow Coordinate Rounding: a step size is set, and snapping is on */
export const followsRounding = (
    env: Partial<Pick<ToolEnv, "snap" | "rounding">>,
): boolean => env.snap === true && env.rounding !== undefined;

const EPS = 1e-6;

/** Whether `v` is a whole number of `unit`s, within float noise */
export const isOnUnit = (v: number, unit: number): boolean =>
    Math.abs(v / unit - Math.round(v / unit)) < EPS;

/** `v` on the nearest multiple of `unit`, the smallest that is at least `least` when under it */
export function toUnit(v: number, unit: number, least = 0): number {
    const fewest = Math.ceil(least / unit - EPS);
    return Math.max(fewest, Math.round(v / unit)) * unit;
}

/** The next multiple of `unit` from `v`, up (`by` 1) or down (-1) */
export const nextUnit = (v: number, unit: number, by: -1 | 1): number =>
    (by > 0 ? Math.floor(v / unit + EPS) + 1 : Math.ceil(v / unit - EPS) - 1) *
    unit;

/**
 * Which axis of the field a line at `rotation` (radians) runs along; null when it's slanted
 */
export function fieldAxisOf(rotation: number): Axis | null {
    if (Math.abs(Math.sin(rotation)) < 1e-6) return "x";
    return Math.abs(Math.cos(rotation)) < 1e-6 ? "y" : null;
}

/**
 * `env` with its rounding in the axes of a shape turned by `rotation`: swapped by a quarter turn.
 * Turned off the field's axes, its marchers can't all stand on the grid, so both ways take the
 * coarser size.
 */
export function inShapeAxes(env: ToolEnv, rotation: number): ToolEnv {
    if (!env.rounding) return env;
    const axis = fieldAxisOf(rotation);
    if (axis === "x") return env;
    const other = axis === "y" ? null : gridUnit(env);
    return {
        ...env,
        rounding: {
            x: other ?? gridUnit(env, "y"),
            y: other ?? gridUnit(env, "x"),
        },
    };
}

/**
 * Whether a number shows as set rather than worked out ("≈"): on half steps, or on the grid the
 * person rounds to
 */
export const isCleanSteps = (steps: number, unitSteps = 0.5): boolean =>
    isOnUnit(steps, 0.5) || isOnUnit(steps, unitSteps);

/**
 * How near midway between two grid spots, in field units, counts as midway. Snapped coordinates are
 * rounded to thousandths, which moves a quarter-step grid's spots by up to half of one.
 */
const TIE_PX = 0.01;

const isMidway = (d: number, unit: number): boolean =>
    Math.abs(Math.abs(d) - unit / 2) < TIE_PX;

/**
 * `snapped`, the grid point the field rounded `at` to, with each axis where `at` was exactly
 * between two grid points taken the way `tie` points instead (left alone where `tie` is 0)
 */
export function breakTies(at: XY, snapped: XY, tie: XY, env: GridEnv): XY {
    const on = (axis: Axis) => {
        const s = snapped[axis];
        const d = at[axis] - s;
        const t = tie[axis];
        const unit = gridUnit(env, axis);
        if (t === 0 || !isMidway(d, unit)) return s;
        // The candidate on `t`'s side of `at`
        return Math.sign(d) === Math.sign(t) ? s + Math.sign(d) * unit : s;
    };
    return { x: on("x"), y: on("y") };
}

/**
 * Which way a resize about `center` moves a shape whose marchers land exactly between two grid
 * spots: with its center midway between grid spots already, back to the spot the field's
 * rounding doesn't take it to, so each such center pairs with one spot and resizing again and
 * again doesn't walk the shape away; with its center on the grid, the field's rounding (0). On
 * Coordinate Rounding's grid the field's rounding of a midway point can go either way
 * ({@link TIE_PX}), so there a center on the grid always goes up and one midway always back down.
 */
export function backToGrid(
    center: XY,
    env: GridEnv & Pick<ToolEnv, "gridSnap">,
): XY {
    const snapped = env.gridSnap(center);
    const on = (axis: Axis) => {
        const d = center[axis] - snapped[axis];
        const midway = isMidway(d, gridUnit(env, axis));
        if (env.rounding) return midway ? -1 : 1;
        return midway ? Math.sign(d) : 0;
    };
    return { x: on("x"), y: on("y") };
}
