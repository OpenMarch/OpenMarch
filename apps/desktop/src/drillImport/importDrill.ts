import {
    parseDrillPackage,
    parseDrlDocument,
    type DrillShow,
} from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { transactionWithHistory } from "@/db-functions/history";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import { planDrillImport, type DrillImportPlan } from "./planDrillImport";
import { writeDrillImportInTransaction } from "./writeDrillImport";

/** Reads a drill file from another app by its extension: `.drl` or `.3dz`. */
export async function readDrillFile(
    path: string,
    bytes: Uint8Array,
): Promise<DrillShow> {
    const lower = path.toLowerCase();
    if (lower.endsWith(".3dz")) return await parseDrillPackage(bytes);
    return parseDrlDocument(bytes);
}

/** The drill's first set number, for page numbering: page 0 is named by the offset itself. */
export function pageNumberOffsetOf(show: DrillShow): number {
    const first = parseInt(show.sets[0]?.name ?? "", 10);
    return Number.isFinite(first) && first > 0 ? first : 0;
}

/**
 * Imports `show` into the open, empty show as one undo step, placed on its field. Returns the
 * plan, whose notices say what couldn't be kept exactly.
 */
export async function importDrillShow(
    show: DrillShow,
): Promise<DrillImportPlan> {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    const plan = planDrillImport(show, {
        centerFront: [
            field.centerFrontPoint.xPixels,
            field.centerFrontPoint.yPixels,
        ],
        pixelsPerStep: field.pixelsPerStep,
        stepSizeInches: field.stepSizeInches,
        pageNumberOffset: pageNumberOffsetOf(show),
    });
    await transactionWithHistory(db, "importDrill", (tx) =>
        writeDrillImportInTransaction(tx, plan),
    );
    return plan;
}
