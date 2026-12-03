/**
 * Functions to automate editing of coordinates.
 * I.e. "Snap to grid", "Evenly distribute horizontally", "Align vertically", etc.
 */

import { FieldProperties } from "@openmarch/core";
import MarcherPage, {
    type ModifiedMarcherPageArgs,
} from "@/global/classes/MarcherPage";
import { UiSettings } from "@/stores/UiSettingsStore";
import {
    fieldRoundingLinesOf,
    nearestLine,
    type FieldLines,
} from "@/field/editor/linePull";

/**
 * Any type that contains an x and y coordinate, primarily used for MarcherPages
 */
export type CoordinateLike = {
    x: number;
    y: number;
    [key: string]: any;
};

/**
 * The fields of a MarcherPage these helpers read, built from the resolver's positions (P7.2).
 */
export type CoordinateRecord = Pick<
    MarcherPage,
    "marcher_id" | "page_id" | "x" | "y" | "notes"
>;

/**
 * A safety check to ensure that all the marcherPages are on the same page.
 *
 * Prints a console.error if the marcherPages are not all on the same page.
 *
 * @param marcherPages The marcherPages to check if they are all on the same page.
 * @returns True if all the marcherPages are on the same page, false otherwise.
 */
export function checkMarcherPagesAreSamePage(
    marcherPages: CoordinateRecord[],
    printError = true,
): boolean {
    if (marcherPages.length === 0) return false;
    const page_id = marcherPages[0].page_id;
    const areSamePage = marcherPages.every(
        (marcherPage) => marcherPage.page_id === page_id,
    );
    if (!areSamePage && printError) {
        console.error("MarcherPages are not all on the same page.");
    }
    return areSamePage;
}

const EPSILON = 10e2; // round to 3 decimal places to prevent floating point errors

/** `value` to 3 decimal places, as every rounded coordinate is saved: no 44.99999999999999 */
export const roundToThousandths = (value: number): number =>
    Math.round(value * EPSILON) / EPSILON;

/**
 * Creates an array of rounded coordinates of the marcherPages with the given marcher_id and page_id
 * to the nearest multiple of the denominator.
 *
 * After you call this, you will need to write the changes (`useUpdateCoordinates`) to apply them.
 *
 * Example: if the denominator is 10, the coordinates will be rounded to the nearest .1.
 * If the denominator is 4, the coordinates will be rounded to the nearest .25.
 *
 * @param marcherPages
 * @param denominatorX Nearest 1/n step on the X axis. 4 -> 1/4 = nearest quarter step. 10 -> 1/10 = nearest tenth step.
 * @param denominatorY Nearest 1/n step on the Y axis. 4 -> 1/4 = nearest quarter step. 10 -> 1/10 = nearest tenth step.
 * @returns
 */
export function getRoundCoordinates({
    marcherPages,
    denominatorX,
    denominatorY,
    fieldProperties,
    xAxis = true,
    yAxis = true,
}: {
    marcherPages: CoordinateRecord[];
    denominatorX: number;
    denominatorY: number;
    fieldProperties: FieldProperties;
    xAxis: boolean;
    yAxis: boolean;
}): ModifiedMarcherPageArgs[] {
    const changes: ModifiedMarcherPageArgs[] = [];
    const stepsPerPixel = 1 / fieldProperties.pixelsPerStep;
    for (const marcherPage of marcherPages) {
        let newX = marcherPage.x as number;
        let newY = marcherPage.y as number;

        if (xAxis && denominatorX > 0) {
            const xStepsFromOrigin =
                stepsPerPixel *
                (fieldProperties.centerFrontPoint.xPixels -
                    (marcherPage.x as number));
            const roundedXSteps =
                Math.round(xStepsFromOrigin * denominatorX) / denominatorX;
            newX =
                fieldProperties.centerFrontPoint.xPixels -
                roundedXSteps / stepsPerPixel;
            newX = Math.round(newX * EPSILON) / EPSILON;
        }
        if (yAxis && denominatorY > 0) {
            const yStepsFromOrigin =
                stepsPerPixel *
                (fieldProperties.centerFrontPoint.yPixels -
                    (marcherPage.y as number));
            const roundedYSteps =
                Math.round(yStepsFromOrigin * denominatorY) / denominatorY;
            newY =
                fieldProperties.centerFrontPoint.yPixels -
                roundedYSteps / stepsPerPixel;
            newY = Math.round(newY * EPSILON) / EPSILON;
        }
        changes.push({
            marcher_id: marcherPage.marcher_id,
            page_id: marcherPage.page_id,
            // 860 pixels, 86 steps, .1 steps per pixel
            x: newX,
            y: newY,
        });
    }
    return changes;
}

/**
 * The lines Coordinate Rounding's Lines option rounds onto, when `fieldProperties` is a whole
 * field (it has checkpoints); null for a bare grid (just a center and a step size), which has no
 * lines to round onto.
 */
export function roundingLinesOf(
    fieldProperties: Pick<
        FieldProperties,
        "centerFrontPoint" | "pixelsPerStep"
    >,
): FieldLines | null {
    return "xCheckpoints" in fieldProperties
        ? fieldRoundingLinesOf(fieldProperties as FieldProperties)
        : null;
}

/** More general implementation of getRoundCoordinates.
 * This is a really bad name for this function, feel free to change it if you think of something better :)
 *
 * An axis set to the field's lines (`toLinesX` / `toLinesY`) lands on the nearest of them:
 * checkpoints and half lines ({@link roundingLinesOf}), with no offset. That needs a whole field;
 * with a bare grid the axis isn't rounded.
 */
export function getRoundCoordinates2({
    coordinate,
    uiSettings,
    fieldProperties,
    customOrigin,
}: {
    coordinate: { xPixels: number; yPixels: number };
    uiSettings: Pick<UiSettings, "coordinateRounding">;
    fieldProperties: Pick<
        FieldProperties,
        "centerFrontPoint" | "pixelsPerStep"
    >;
    customOrigin?: { xPixels: number; yPixels: number };
}) {
    const output = { ...coordinate };
    const origin = customOrigin ?? fieldProperties.centerFrontPoint;

    if (uiSettings.coordinateRounding) {
        const stepsPerPixel = 1 / fieldProperties.pixelsPerStep;
        const { nearestXSteps, nearestYSteps, toLinesX, toLinesY } =
            uiSettings.coordinateRounding;
        const lines =
            toLinesX || toLinesY ? roundingLinesOf(fieldProperties) : null;

        if (toLinesX) {
            if (lines)
                output.xPixels =
                    Math.round(nearestLine(output.xPixels, lines.x) * EPSILON) /
                    EPSILON;
        } else if (nearestXSteps) {
            const referenceX =
                uiSettings.coordinateRounding.referencePointX ?? 0;

            const xStepsFromOrigin =
                stepsPerPixel * (output.xPixels - origin.xPixels) - referenceX;
            if (xStepsFromOrigin !== 0) {
                const denominator = 1 / nearestXSteps;
                const roundedXSteps =
                    Math.round(xStepsFromOrigin * denominator) / denominator;
                output.xPixels =
                    (roundedXSteps + referenceX) *
                        fieldProperties.pixelsPerStep +
                    origin.xPixels;
                output.xPixels = Math.round(output.xPixels * EPSILON) / EPSILON;
            }
        }
        if (toLinesY) {
            if (lines)
                output.yPixels =
                    Math.round(nearestLine(output.yPixels, lines.y) * EPSILON) /
                    EPSILON;
        } else if (nearestYSteps) {
            const referenceY =
                uiSettings.coordinateRounding.referencePointY ?? 0;

            const yStepsFromOrigin =
                stepsPerPixel * (output.yPixels - origin.yPixels) - referenceY;
            if (yStepsFromOrigin !== 0) {
                const denominator = 1 / nearestYSteps;
                const roundedYSteps =
                    Math.round(yStepsFromOrigin * denominator) / denominator;
                output.yPixels =
                    (roundedYSteps + referenceY) *
                        fieldProperties.pixelsPerStep +
                    origin.yPixels;
                output.yPixels = Math.round(output.yPixels * EPSILON) / EPSILON;
            }
        }
    }

    return output;
}

/**
 * Aligns the given marcherPages vertically. The new Y coordinate is the average of all the Y coordinates.
 *
 * @param marcherPages The marcherPages to align vertically.
 * @returns The changes to be made to the marcherPages to align them vertically.
 */
export function alignVertically({
    marcherPages,
}: {
    marcherPages: CoordinateRecord[];
}): ModifiedMarcherPageArgs[] {
    const changes: ModifiedMarcherPageArgs[] = [];
    checkMarcherPagesAreSamePage(marcherPages);

    const sumY = marcherPages.reduce(
        (sum, marcherPage) => sum + (marcherPage.y as number),
        0,
    );
    const averageY = sumY / marcherPages.length;

    changes.push(
        ...marcherPages.map((marcherPage) => ({
            marcher_id: marcherPage.marcher_id,
            page_id: marcherPage.page_id,
            x: marcherPage.x as number,
            y: averageY,
            notes: marcherPage.notes || undefined,
        })),
    );

    return changes;
}

/**
 * Aligns the given marcherPages horizontally. The new X coordinate is the average of all the X coordinates.
 *
 * @param marcherPages The marcherPages to align horizontally.
 * @returns The changes to be made to the marcherPages to align them horizontally.
 */
export function alignHorizontally({
    marcherPages,
}: {
    marcherPages: CoordinateRecord[];
}): ModifiedMarcherPageArgs[] {
    const changes: ModifiedMarcherPageArgs[] = [];
    checkMarcherPagesAreSamePage(marcherPages);

    const sumX = marcherPages.reduce(
        (sum, marcherPage) => sum + (marcherPage.x as number),
        0,
    );
    const averageX = sumX / marcherPages.length;

    changes.push(
        ...marcherPages.map((marcherPage) => ({
            marcher_id: marcherPage.marcher_id,
            page_id: marcherPage.page_id,
            x: averageX,
            y: marcherPage.y as number,
            notes: marcherPage.notes || undefined,
        })),
    );

    return changes;
}

/**
 * Evenly distributes the given marcherPages horizontally.
 *
 * @param marcherPages - The marcherPages to evenly distribute horizontally.
 * @param sortingThreshold - In steps. If the X difference between two marcher's is less than this threshold, they will be sorted by Y coordinate. By default, this is .1 steps.
 * @returns - The changes to be made to the marcherPages to evenly distribute them horizontally.
 *           Write these changes (`useUpdateCoordinates`) to apply them.
 */
export function evenlyDistributeHorizontally({
    marcherPages,
    sortingThreshold = 0.1,
    fieldProperties,
}: {
    marcherPages: CoordinateRecord[];
    sortingThreshold?: number;
    fieldProperties: FieldProperties;
}): ModifiedMarcherPageArgs[] {
    // If there are less than 2 marcherPages, there is nothing to distribute.
    if (marcherPages.length <= 2) return [];

    const changes: ModifiedMarcherPageArgs[] = [];
    checkMarcherPagesAreSamePage(marcherPages);

    // Find the direction of the slope of the marchers
    const marcherWithSmallestX = marcherPages.reduce((min, marcherPage) =>
        (marcherPage.x as number) < (min.x as number) ? marcherPage : min,
    );
    const marcherWithLargestX = marcherPages.reduce((max, marcherPage) =>
        (marcherPage.x as number) > (max.x as number) ? marcherPage : max,
    );
    const slopeDirection =
        (marcherWithSmallestX.y as number) < (marcherWithLargestX.y as number)
            ? 1
            : -1;

    const sortedMarcherPages = marcherPages.sort((a, b) => {
        // If the X difference is less than the threshold, sort by Y coordinate. Otherwise, sort by X coordinate.
        if (
            Math.abs((a.x as number) - (b.x as number)) <
            fieldProperties.pixelsPerStep * sortingThreshold
        )
            // If the slope is positive, sort by Y coordinate in ascending order. Otherwise, sort by Y coordinate in descending order.
            return slopeDirection > 0
                ? (a.y as number) - (b.y as number)
                : (b.y as number) - (a.y as number);
        else return (a.x as number) - (b.x as number);
    });
    // Find the even distribution of the marchers
    const firstX = sortedMarcherPages[0].x as number;
    const lastX = sortedMarcherPages[sortedMarcherPages.length - 1].x as number;
    const totalWidth = lastX - firstX;
    const numMarchers = sortedMarcherPages.length;
    const spaceBetween = totalWidth / (numMarchers - 1);

    changes.push(
        ...sortedMarcherPages.map((marcherPage, index) => ({
            marcher_id: marcherPage.marcher_id,
            page_id: marcherPage.page_id,
            x: firstX + index * spaceBetween,
            y: marcherPage.y as number,
            notes: marcherPage.notes || undefined,
        })),
    );

    return changes;
}

/**
 * Evenly distributes the given marcherPages vertically.
 *
 * @param marcherPages - The marcherPages to evenly distribute vertically.
 * @param sortingThreshold - In steps. If the Y difference between two marcher's is less than this threshold, they will be sorted by X coordinate. By default, this is .1 steps.
 * @returns - The changes to be made to the marcherPages to evenly distribute them vertically.
 *           Write these changes (`useUpdateCoordinates`) to apply them.
 */
export function evenlyDistributeVertically({
    marcherPages,
    sortingThreshold = 0.1,
    fieldProperties,
}: {
    marcherPages: CoordinateRecord[];
    sortingThreshold?: number;
    fieldProperties: FieldProperties;
}): ModifiedMarcherPageArgs[] {
    // If there are less than 2 marcherPages, there is nothing to distribute.
    if (marcherPages.length <= 2) return [];

    const changes: ModifiedMarcherPageArgs[] = [];
    checkMarcherPagesAreSamePage(marcherPages);

    // Find the direction of the slope of the marchers
    const marcherWithSmallestY = marcherPages.reduce((min, marcherPage) =>
        (marcherPage.y as number) < (min.y as number) ? marcherPage : min,
    );
    const marcherWithLargestY = marcherPages.reduce((max, marcherPage) =>
        (marcherPage.y as number) > (max.y as number) ? marcherPage : max,
    );
    const slopeDirection =
        (marcherWithSmallestY.x as number) < (marcherWithLargestY.x as number)
            ? 1
            : -1;

    const sortedMarcherPages = marcherPages.sort((a, b) => {
        // If the Y difference is less than the threshold, sort by X coordinate. Otherwise, sort by Y coordinate.
        if (
            Math.abs((a.y as number) - (b.y as number)) <
            fieldProperties.pixelsPerStep * sortingThreshold
        )
            // If the slope is positive, sort by X coordinate in ascending order. Otherwise, sort by X coordinate in descending order.
            return slopeDirection > 0
                ? (a.x as number) - (b.x as number)
                : (b.x as number) - (a.x as number);
        else return (a.y as number) - (b.y as number);
    });

    // Find the even distribution of the marchers
    const firstY = sortedMarcherPages[0].y as number;
    const lastY = sortedMarcherPages[sortedMarcherPages.length - 1].y as number;
    const totalHeight = lastY - firstY;
    const numMarchers = sortedMarcherPages.length;
    const spaceBetween = totalHeight / (numMarchers - 1);

    changes.push(
        ...sortedMarcherPages.map((marcherPage, index) => ({
            marcher_id: marcherPage.marcher_id,
            page_id: marcherPage.page_id,
            x: marcherPage.x as number,
            y: firstY + index * spaceBetween,
            notes: marcherPage.notes || undefined,
        })),
    );

    return changes;
}
/**
 * Moves the given marcherPages in the specified direction by the specified distance.
 * If snap is true, the coordinates will be snapped to the grid.
 *
 * @param marcherPages - The marcherPages to move.
 * @param direction - The direction to move the marcherPages in. Can be "up", "down", "left", or "right".
 * @param distance - The distance to move the marcherPages in steps. Default is 1 step.
 * @param snap - Whether to snap the coordinates to the grid. Default is false.
 * @param fieldProperties - The field properties to use for snapping.
 * @param snapDenominatorX - The denominator for snapping on the X axis. Default is 1 (grid).
 * @param snapDenominatorY - The denominator for snapping on the Y axis. Default is 1 (grid).
 * @returns The modified marcherPages with updated coordinates.
 */
export function moveMarchersXY({
    marcherPages,
    direction,
    distance = 1,
    snap = false,
    fieldProperties,
    snapDenominatorX = 1, // default for grid
    snapDenominatorY = 1,
}: {
    marcherPages: CoordinateRecord[];
    direction: "up" | "down" | "left" | "right";
    distance?: number;
    snap?: boolean;
    fieldProperties: FieldProperties;
    snapDenominatorX?: number;
    snapDenominatorY?: number;
}): ModifiedMarcherPageArgs[] {
    checkMarcherPagesAreSamePage(marcherPages);

    // calculate actual distance to move
    const stepSize = fieldProperties.pixelsPerStep * distance;

    // Move all marchers
    const movedPages = marcherPages.map((page) => {
        let { x, y } = page;
        switch (direction) {
            case "up":
                y -= stepSize;
                break;
            case "down":
                y += stepSize;
                break;
            case "left":
                x -= stepSize;
                break;
            case "right":
                x += stepSize;
                break;
        }
        return { ...page, x, y };
    });

    if (snap) {
        return getRoundCoordinates({
            marcherPages: movedPages,
            denominatorX: snapDenominatorX,
            denominatorY: snapDenominatorY,
            fieldProperties,
            xAxis: direction === "left" || direction === "right",
            yAxis: direction === "up" || direction === "down",
        });
    }

    return movedPages.map((page) => ({
        marcher_id: page.marcher_id,
        page_id: page.page_id,
        x: page.x as number,
        y: page.y as number,
        notes: page.notes || undefined,
    }));
}
// type Point = {
//     x: number;
//     y: number;
// };

// type IdPoint = Point & {
//     id: number;
// };

// /**
//  * Rotates the given objects around the given center point by the given angle.
//  *
//  * @param objects - The objects to rotate.
//  * @param center - The center point to rotate around.
//  * @param angle - The angle to rotate by in radians.
//  * @returns The rotated objects.
//  */
// export const rotate = ({
//     objects,
//     center,
//     angle,
// }: {
//     objects: IdPoint[];
//     center: Point;
//     angle: number;
// }) => {
//     const rotated = objects.map(({ id, x, y }) => {
//         const dx = x - center.x;
//         const dy = y - center.y;
//         const newX = center.x + dx * Math.cos(angle) - dy * Math.sin(angle);
//         const newY = center.y + dx * Math.sin(angle) + dy * Math.cos(angle);
//         return { id, x: newX, y: newY };
//     });
//     return rotated;
// };

export const getBoundingBoxFromCoordinates = (
    coordinates: { x: number; y: number }[],
): { minX: number; maxX: number; minY: number; maxY: number } => {
    const minX = Math.min(
        ...coordinates.map((marcherPage) => marcherPage.x as number),
    );
    const maxX = Math.max(
        ...coordinates.map((marcherPage) => marcherPage.x as number),
    );
    const minY = Math.min(
        ...coordinates.map((marcherPage) => marcherPage.y as number),
    );
    const maxY = Math.max(
        ...coordinates.map((marcherPage) => marcherPage.y as number),
    );
    return { minX, maxX, minY, maxY };
};

export const getCenterFromCoordinates = (
    coordinates: { x: number; y: number }[],
): { x: number; y: number } => {
    const minX = Math.min(
        ...coordinates.map((marcherPage) => marcherPage.x as number),
    );
    const maxX = Math.max(
        ...coordinates.map((marcherPage) => marcherPage.x as number),
    );
    const minY = Math.min(
        ...coordinates.map((marcherPage) => marcherPage.y as number),
    );
    const maxY = Math.max(
        ...coordinates.map((marcherPage) => marcherPage.y as number),
    );
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
};

/**
 * The marchers mirrored side to side about a line through `around` (the selection's pivot when it
 * was moved: the Arrange section's pivot, dragged or picked), or through their own center
 */
export const flipHorizontal = (
    marcherPages: CoordinateRecord[],
    around?: { x: number; y: number },
): ModifiedMarcherPageArgs[] => {
    const center = around ?? getCenterFromCoordinates(marcherPages);

    return marcherPages.map((marcherPage) => ({
        marcher_id: marcherPage.marcher_id,
        page_id: marcherPage.page_id,
        x: center.x - (marcherPage.x - center.x),
        y: marcherPage.y,
        notes: marcherPage.notes || undefined,
    }));
};

/** The marchers mirrored front to back about a line through `around`, or their own center */
export const flipVertical = (
    marcherPages: CoordinateRecord[],
    around?: { x: number; y: number },
): ModifiedMarcherPageArgs[] => {
    const center = around ?? getCenterFromCoordinates(marcherPages);

    return marcherPages.map((marcherPage) => ({
        marcher_id: marcherPage.marcher_id,
        page_id: marcherPage.page_id,
        x: marcherPage.x,
        y: center.y - (marcherPage.y - center.y),
        notes: marcherPage.notes || undefined,
    }));
};
