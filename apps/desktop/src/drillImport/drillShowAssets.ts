import { FieldProperties, type Checkpoint } from "@openmarch/core";
import {
    backSidelineUnits,
    frontSidelineUnits,
    type DrillGrid,
    type DrillShow,
} from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { setFieldImage } from "@/db-functions/fieldImage";
import { withTimelineWriteLock } from "@/db-functions/history";
import { getFieldProperties } from "@/global/classes/FieldProperties";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    createGridXCheckpoints,
    createGridYCheckpoints,
} from "@/global/classes/fieldTemplates/GridFields";
import {
    FIELD_TEMPLATE_IDS,
    type FieldTemplateId,
} from "@/field/edits/settingsEdits";
import { settingsToShowImage } from "@/field/editMode/useFieldImageActions";
import type { NewShowFieldData } from "@/components/launchpage/newShowTypes";
import { readImageHeader } from "@/showAssets/modelImport/imageSize";
import {
    browserCropImage,
    fieldPictureCrop,
    type CropImage,
} from "./drillFieldPicture";
import type { DrillImportNotice } from "./planDrillImport";

/** `DrillGrid` steps are eight-to-five: 22.5 in */
const SOURCE_STEP_INCHES = 22.5;
/** How far a drill's lines may sit from a template's and still be that template, in eight-to-five steps */
const MATCH_TOLERANCE_STEPS = 0.5;
/**
 * How far the back sideline may be: drill tools draw a football field 84 steps deep (52.5 yd)
 * where the app's templates have 85 or 85.33, and that is still the same field
 */
const DEPTH_TOLERANCE_STEPS = 1.5;
const IMPORTED_FIELD_NAME = "Imported field";

/** A field's outline and hash lines, in eight-to-five steps back from the front sideline */
interface FieldShape {
    width: number;
    /** Where the back sideline may be: a template can give a grid and a real place for it */
    depths: number[];
    /** Each hash line's possible places, front to back */
    hashes: number[][];
    measurementSystem: FieldProperties["measurementSystem"];
}

const near = (a: number, b: number, tolerance = MATCH_TOLERANCE_STEPS) =>
    Math.abs(a - b) <= tolerance;

function drillShape(grid: DrillGrid): FieldShape {
    const front = frontSidelineUnits(grid);
    const back = backSidelineUnits(grid);
    return {
        width: (grid.border.maxX - grid.border.minX) * grid.stepsPerUnitX,
        depths: [(front - back) * grid.stepsPerUnitY],
        hashes: grid.hashesY
            .map((y) => [(front - y) * grid.stepsPerUnitY])
            .sort((a, b) => a[0]! - b[0]!),
        measurementSystem: grid.measurementSystem,
    };
}

/**
 * A template's shape. Its y lines are grouped by name, so a line it places twice ("grid:BH" and
 * "real:BH") matches at either place; the deepest line is the back sideline, and the lines
 * between the sidelines are hashes only on a field that draws hashes.
 */
function templateShape(field: FieldProperties): FieldShape {
    const toSourceSteps = field.stepSizeInches / SOURCE_STEP_INCHES;
    const xs = field.xCheckpoints.map((c) => c.stepsFromCenterFront);
    const lines = new Map<string, number[]>();
    for (const c of field.yCheckpoints) {
        const key = (c.terseName ?? c.name).replace(/^(grid|real):/, "");
        const back = -c.stepsFromCenterFront * toSourceSteps;
        lines.set(key, [...(lines.get(key) ?? []), back]);
    }
    const groups = [...lines.values()];
    const deepest = Math.max(...groups.flat());
    const backSideline = groups.find((g) => g.includes(deepest))!;
    const between = groups.filter(
        (g) => g !== backSideline && !g.some((back) => near(back, 0)),
    );
    return {
        width: (Math.max(...xs) - Math.min(...xs)) * toSourceSteps,
        depths: backSideline,
        hashes: field.useHashes
            ? between.sort((a, b) => Math.min(...a) - Math.min(...b))
            : [],
        measurementSystem: field.measurementSystem,
    };
}

function sameShape(drill: FieldShape, template: FieldShape): boolean {
    const [depth] = drill.depths;
    return (
        drill.measurementSystem === template.measurementSystem &&
        near(drill.width, template.width) &&
        template.depths.some((d) => near(d, depth!, DEPTH_TOLERANCE_STEPS)) &&
        drill.hashes.length === template.hashes.length &&
        drill.hashes.every(([back], i) =>
            template.hashes[i]!.some((t) => near(t, back!)),
        )
    );
}

/**
 * A plain grid's depth lines, moved to start on the front edge. The app centers them between the
 * edges, but a drill counts its steps from the front, so on a depth that isn't a whole number of
 * lines its spots would all miss the grid.
 */
function linesFromFrontEdge(lines: Checkpoint[]): Checkpoint[] {
    const first = Math.max(
        ...lines.filter((c) => c.visible).map((c) => c.stepsFromCenterFront),
    );
    if (first === 0) return lines;
    return lines
        .filter((c) => c.visible || c.stepsFromCenterFront !== 0) // the A line is the front edge now
        .map((c) =>
            c.visible
                ? { ...c, stepsFromCenterFront: c.stepsFromCenterFront - first }
                : c,
        );
}

/** A plain grid field the drill's size, in eight-to-five steps */
function customField(shape: FieldShape, fromFront: boolean): FieldProperties {
    const steps = (n: number) => Math.max(4, Math.round(n * 100) / 100);
    const xCheckpoints: Checkpoint[] = createGridXCheckpoints({
        xSteps: steps(shape.width),
    });
    const centered = createGridYCheckpoints({
        ySteps: steps(shape.depths[0]!),
    });
    const yCheckpoints = fromFront ? linesFromFrontEdge(centered) : centered;
    return new FieldProperties({
        name: IMPORTED_FIELD_NAME,
        xCheckpoints,
        yCheckpoints,
        stepSizeInches: SOURCE_STEP_INCHES,
        measurementSystem: shape.measurementSystem,
        isCustom: true,
    });
}

/**
 * The template whose size, hashes and step size match the drill's grid within half a step (the
 * depth within 1.5 steps), or a custom grid field built from it at the drill's own size. Null
 * when the grid has no usable size.
 */
export function fieldForDrill(
    grid: DrillGrid,
): { templateId: FieldTemplateId } | { custom: FieldProperties } | null {
    const shape = drillShape(grid);
    // Some files carry no grid size at all: they say nothing about the field
    const usable = (n: number) => Number.isFinite(n) && n > 0;
    if (!usable(shape.width) || !usable(shape.depths[0]!)) return null;
    // A drill that says its step size takes no template in another: its spots would miss the grid
    const inDrillStep = (id: FieldTemplateId) =>
        grid.stepInches === undefined ||
        FieldPropertiesTemplates[id].stepSizeInches === grid.stepInches;
    const matches = FIELD_TEMPLATE_IDS.filter(
        (id) =>
            inDrillStep(id) &&
            sameShape(shape, templateShape(FieldPropertiesTemplates[id])),
    );
    // Two templates can be the same size in different steps: the drill's own step size wins
    const templateId =
        matches.find(
            (id) =>
                FieldPropertiesTemplates[id].stepSizeInches ===
                SOURCE_STEP_INCHES,
        ) ?? matches[0];
    return templateId
        ? { templateId }
        : { custom: customField(shape, grid.stepInches !== undefined) };
}

/**
 * The New Show wizard's field once a drill is chosen: preset from the drill's grid, or `current`
 * unchanged when the grid has no usable size.
 */
export function fieldWithDrill(
    current: NewShowFieldData | null,
    grid: DrillGrid,
): NewShowFieldData | null {
    const fit = fieldForDrill(grid);
    if (!fit) return current;
    const template =
        "templateId" in fit
            ? FieldPropertiesTemplates[fit.templateId]
            : fit.custom;
    return { template, isCustom: template.isCustom ?? false };
}

/** The show-level notice that the field picture was kept whole and may not line up */
const FIELD_PICTURE_NOT_FITTED: DrillImportNotice = {
    kind: "fieldPictureNotFitted",
    page: "",
    label: "field picture",
    amount: 0,
};

/** Yards in `pixels` of the field's own drawing */
const fieldYards = (pixels: number) =>
    pixels / FieldProperties.PIXELS_PER_INCH / 36;

/**
 * The picture cropped to the part `field` covers ({@link fieldPictureCrop}), or null when it
 * doesn't follow that rule, its size can't be read, or cropping fails.
 */
async function fittedPicture(
    data: Uint8Array,
    field: FieldProperties,
    cropImage: CropImage,
): Promise<Uint8Array | null> {
    const header = readImageHeader(data);
    if (!header || header.mimeType === "image/ktx2") return null;
    const rect = fieldPictureCrop(header, {
        widthYards: fieldYards(field.width),
        depthYards: fieldYards(field.height),
    });
    if (!rect) return null;
    try {
        return await cropImage(data, header.mimeType, rect);
    } catch (error) {
        console.error("The drill's field picture was not cropped", error);
        return null;
    }
}

/**
 * Puts the drill's surface picture on the field and turns it on. No-op without one. With
 * `cropToField` (a `.3dz` picture, which shows more than the field), the picture is first cropped
 * to the field it is drawn over; one that can't be is kept whole, and the returned notice says
 * it may not line up. Never throws: the show is whole without its picture, so a failure is logged
 * and the import goes on.
 */
export async function applyDrillFieldImage(
    show: DrillShow,
    {
        cropToField = false,
        cropImage = browserCropImage,
    }: { cropToField?: boolean; cropImage?: CropImage } = {},
): Promise<DrillImportNotice[]> {
    const surface = show.surface;
    if (!surface || surface.data.length === 0) return [];
    try {
        const field = await getFieldProperties();
        const fitted = cropToField
            ? await fittedPicture(surface.data, field, cropImage)
            : null;
        await setFieldImage({
            db,
            image: fitted ?? surface.data,
            edits: [
                {
                    edit: "setFieldSettings",
                    args: {
                        patch: {
                            showFieldImage: true,
                            ...settingsToShowImage(field),
                        },
                    },
                },
            ],
        });
        return cropToField && !fitted ? [FIELD_PICTURE_NOT_FITTED] : [];
    } catch (error) {
        console.error("The drill's field picture was not set", error);
        return [];
    }
}

/** A package file's name without any folder, from either kind of separator */
const baseName = (name: string) =>
    name.split(/[\\/]/).filter(Boolean).pop() ?? "audio";

/** The show-level notice that the drill's music couldn't be stored */
const MUSIC_NOT_STORED: DrillImportNotice = {
    kind: "musicNotStored",
    page: "",
    label: "music",
    amount: 0,
};

/**
 * Stores the drill's audio as the show's selected audio. No-op without one. Never throws: the show
 * is still whole without its music, and it can be added from the Music panel, so a refusal (too
 * large, unreadable, no show open) or a failure is logged and returned as a notice for the import
 * report, and the import goes on.
 */
export async function applyDrillAudio(
    show: DrillShow,
): Promise<DrillImportNotice[]> {
    const audio = show.audio;
    if (audio?.tooLarge) return [MUSIC_NOT_STORED];
    if (!audio || audio.data.length === 0) return [];
    let response: Awaited<ReturnType<typeof window.electron.insertAudioBytes>>;
    try {
        // Main refuses to write audio while an edit is open
        response = await withTimelineWriteLock(() =>
            window.electron.insertAudioBytes({
                name: baseName(audio.name),
                data: audio.data,
            }),
        );
    } catch (error) {
        console.error("The drill's music was not stored", error);
        return [MUSIC_NOT_STORED];
    }
    if (!response.success) {
        console.error("The drill's music was not stored", response.error);
        return [MUSIC_NOT_STORED];
    }
    window.dispatchEvent(new CustomEvent("audioFilesUpdated"));
    return [];
}
