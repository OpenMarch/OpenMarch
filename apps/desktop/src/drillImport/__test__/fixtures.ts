import type { DrillGrid } from "@openmarch/drill-interop";
import type { DrillImportField } from "../planDrillImport";
import { fitSmoothRouteIndices, type XY } from "../smoothRoute";

/** A canvas of one pixel per step, its front center at the origin, with eight-to-five steps */
export const UNIT_CANVAS: DrillImportField = {
    centerFront: [0, 0],
    pixelsPerStep: 1,
    stepSizeInches: 22.5,
};

/**
 * A small field in source units of 10 ft, +y toward the front sideline at 8, with
 * eight-to-five steps (120 / 22.5 steps a unit) and no hashes or yard lines
 */
export const TEN_FOOT_GRID: DrillGrid = {
    border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
    stepsPerUnitX: 120 / 22.5,
    stepsPerUnitY: 120 / 22.5,
    stepInches: 22.5,
    sidelinesY: [-8, 8],
    hashesY: [],
    yardLinesX: [],
    measurementSystem: "imperial",
};

/** The inner points the planner stores for a fitted smooth route through `samples`, or null */
export function fitSmoothRoute(samples: readonly XY[], tolerancePx: number) {
    return (
        fitSmoothRouteIndices(samples, tolerancePx)?.map((i) => ({
            at: samples[i]!,
            tension: 1,
        })) ?? null
    );
}
