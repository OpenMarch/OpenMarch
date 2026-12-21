import {
    parseDrillPackage,
    parseDrlDocument,
    type DrillShow,
} from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { transactionWithHistory } from "@/db-functions/history";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import {
    planDrillImport,
    withPropModels,
    type DrillImportPlan,
} from "./planDrillImport";
import { writeDrillImportInTransaction } from "./writeDrillImport";
import {
    makePropPictureModels,
    type PropPictureModelDeps,
} from "./drillPropPictures";

/** Whether a drill file is a `.3dz` package, by its extension */
export const isThreeDzPath = (path: string) =>
    path.toLowerCase().endsWith(".3dz");

/** Reads a drill file from another app by its extension: `.drl` or `.3dz`. */
export async function readDrillFile(
    path: string,
    bytes: Uint8Array,
): Promise<DrillShow> {
    if (isThreeDzPath(path)) return await parseDrillPackage(bytes);
    return parseDrlDocument(bytes);
}

/** The drill's first set number, for page numbering: page 0 is named by the offset itself. */
export function pageNumberOffsetOf(show: DrillShow): number {
    const first = parseInt(show.sets[0]?.name ?? "", 10);
    return Number.isFinite(first) && first > 0 ? first : 0;
}

/**
 * Imports `show` into the open, empty show as one undo step, placed on its field, its props
 * wearing their pictures where they can be made into models. The drill is planned first, so one
 * that can't be planned stores nothing; the models are then stored, outside undo history, and
 * stay should the import's own transaction fail. Returns the plan, whose notices say what
 * couldn't be kept exactly.
 */
export async function importDrillShow(
    show: DrillShow,
    { pictureDeps }: { pictureDeps?: PropPictureModelDeps } = {},
): Promise<DrillImportPlan> {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    const planned = planDrillImport(show, {
        centerFront: [
            field.centerFrontPoint.xPixels,
            field.centerFrontPoint.yPixels,
        ],
        pixelsPerStep: field.pixelsPerStep,
        stepSizeInches: field.stepSizeInches,
        pageNumberOffset: pageNumberOffsetOf(show),
    });
    // Every prop of a new show is created, so every one wears its picture
    const { models, withoutPicture } = await makePropPictureModels(show, {
        deps: pictureDeps,
    });
    const plan = withPropModels(planned, show, models, 1, withoutPicture);
    await transactionWithHistory(db, "importDrill", (tx) =>
        writeDrillImportInTransaction(tx, plan),
    );
    return plan;
}
