import {
    isDrillDocumentBytes,
    isDrillPackageBytes,
    parseDrillDocumentFile,
    parseDrillPackage,
    parseDrlDocument,
    type DrillShow,
} from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { transactionWithHistory } from "@/db-functions/history";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import type { PageNumbering } from "@/db-functions/timelinePageGrid";
import {
    planDrillImport,
    plannedPodiums,
    withPropModels,
    type DrillImportPlan,
} from "./planDrillImport";
import type { CastPicks } from "./castMapping";
import { writeDrillImportInTransaction } from "./writeDrillImport";
import {
    makePropPictureModels,
    type PropPictureModelDeps,
} from "./drillPropPictures";

/** Whether a drill file is a `.3dz` package, by its extension */
const isThreeDzPath = (path: string) => path.toLowerCase().endsWith(".3dz");

/**
 * Reads a drill file from another app: a `.3dz` package, the bare `.3dj` document one wraps, or a
 * `.drl`. Told apart by their first bytes, so a renamed file still reads; the extension decides
 * only when those say nothing. A file with no sets is refused here, before anything is made for it.
 */
export async function readDrillFile(
    path: string,
    bytes: Uint8Array,
): Promise<DrillShow> {
    const show = await parseDrillFile(path, bytes);
    if (show.sets.length === 0) throw new Error("The drill has no sets");
    return show;
}

async function parseDrillFile(
    path: string,
    bytes: Uint8Array,
): Promise<DrillShow> {
    if (isDrillPackageBytes(bytes)) return await parseDrillPackage(bytes);
    if (isDrillDocumentBytes(bytes)) return await parseDrillDocumentFile(bytes);
    if (isThreeDzPath(path)) return await parseDrillPackage(bytes);
    if (path.toLowerCase().endsWith(".3dj"))
        return await parseDrillDocumentFile(bytes);
    return parseDrlDocument(bytes);
}

/**
 * What the drill's first set is called, for page numbering: page 0 is named by these alone. The
 * file's own number and letter when it has them, else the number the first set's name starts with.
 */
export function pageNumberingOf(show: DrillShow): PageNumbering {
    if (show.firstSetNumber !== undefined)
        return {
            pageNumberOffset: show.firstSetNumber,
            firstPageLetter: show.firstSetLetter,
        };
    const first = parseInt(show.sets[0]?.name ?? "", 10);
    return {
        pageNumberOffset: Number.isFinite(first) && first > 0 ? first : 0,
    };
}

/**
 * Imports `show` into the open, empty show as one undo step, placed on its field, its props
 * wearing their pictures where they can be made into models. The drill is planned first, so one
 * that can't be planned stores nothing; the models are then stored, outside undo history, and
 * stay should the import's own transaction fail. Returns the plan, whose notices say what
 * couldn't be kept exactly and whether the show now needs a newer version of OpenMarch.
 */
export async function importDrillShow(
    show: DrillShow,
    {
        pictureDeps,
        castPicks,
    }: { pictureDeps?: PropPictureModelDeps; castPicks?: CastPicks } = {},
): Promise<DrillImportPlan> {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    const planned = planDrillImport(show, {
        centerFront: [
            field.centerFrontPoint.xPixels,
            field.centerFrontPoint.yPixels,
        ],
        pixelsPerStep: field.pixelsPerStep,
        stepSizeInches: field.stepSizeInches,
        ...pageNumberingOf(show),
        castPicks,
    });
    // Every prop of a new show is created, so every one wears its picture
    const { models, withoutPicture } = await makePropPictureModels(show, {
        podiums: plannedPodiums(planned),
        deps: pictureDeps,
    });
    const plan = withPropModels(planned, show, models, 1, withoutPicture);
    const { notices } = await transactionWithHistory(db, "importDrill", (tx) =>
        writeDrillImportInTransaction(tx, plan),
    );
    return { ...plan, notices: [...plan.notices, ...notices] };
}
