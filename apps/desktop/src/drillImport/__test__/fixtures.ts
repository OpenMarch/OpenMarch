import type { DrillImportField } from "../planDrillImport";

/** A canvas of one pixel per step, its front center at the origin, with eight-to-five steps */
export const UNIT_CANVAS: DrillImportField = {
    centerFront: [0, 0],
    pixelsPerStep: 1,
    stepSizeInches: 22.5,
};
