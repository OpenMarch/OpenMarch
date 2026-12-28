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
    FLOOR_FEET_RANGE,
    STEP_INCHES_RANGE,
    indoorFloorOf,
    indoorFloorTemplate,
} from "@/global/classes/fieldTemplates/indoorFloors";
import {
    FIELD_TEMPLATE_IDS,
    type FieldTemplateId,
} from "@/field/edits/settingsEdits";
import { settingsToShowImage } from "@/field/editMode/useFieldImageActions";
import type { NewShowFieldData } from "@/components/launchpage/newShowTypes";
import {
    hasTooManyPixels,
    readImageHeader,
} from "@/showAssets/modelImport/imageSize";
import {
    browserCropImage,
    fieldPictureCrop,
    type CropImage,
} from "./drillFieldPicture";
import type { DrillImportNotice } from "./planDrillImport";
import { castGroups } from "./castMapping";
import {
    DEFAULT_ACTIVITY,
    isIndoorFloorActivity,
} from "@/global/classes/Activities";
import { FAMILIES, getSectionObjectByName } from "@/global/classes/Sections";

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
 * The most steps a custom field may be either way: 625 yards at 22.5 in a step, far past any
 * ground. A grid line is drawn every 4 steps, so a file's wild borders would make millions.
 */
const MAX_CUSTOM_FIELD_STEPS = 1000;

/** A plain grid field the drill's size, in the drill's own steps, or null when it is too big */
function customField(
    shape: FieldShape,
    stepInches: number,
): FieldProperties | null {
    const steps = (n: number) =>
        Math.max(
            4,
            Math.round(((n * SOURCE_STEP_INCHES) / stepInches) * 100) / 100,
        );
    const xSteps = steps(shape.width);
    const ySteps = steps(shape.depths[0]!);
    // Written so a size that isn't a number is refused too
    if (!(Math.max(xSteps, ySteps) <= MAX_CUSTOM_FIELD_STEPS)) return null;
    const xCheckpoints: Checkpoint[] = createGridXCheckpoints({ xSteps });
    const yCheckpoints: Checkpoint[] = createGridYCheckpoints({ ySteps });
    return new FieldProperties({
        name: IMPORTED_FIELD_NAME,
        xCheckpoints,
        yCheckpoints,
        stepSizeInches: stepInches,
        measurementSystem: shape.measurementSystem,
        isCustom: true,
    });
}

/** The drill's own step, to a hundredth of an inch: 22.5, 24, 30 */
const stepOf = (grid: DrillGrid) => Math.round(grid.stepInches * 100) / 100;

/** The biggest floor a drill is taken to be on: the stock indoor layouts go up to 100 × 100 ft */
const MAX_FLOOR_FEET = 120;

/**
 * The indoor floor the drill was designed on, at its own step: the stock floor when there is
 * one, else a custom floor the floor picker reads back. Null for anything but a floor: a metric
 * grid, one with hashes, or one bigger than {@link MAX_FLOOR_FEET} or smaller than the picker's
 * smallest floor.
 */
function indoorFloorFor(
    shape: FieldShape,
    stepInches: number,
): FieldProperties | null {
    if (shape.measurementSystem !== "imperial" || shape.hashes.length > 0)
        return null;
    // To the half foot: a 32.5 ft band hall stays itself
    const feet = (steps: number) =>
        Math.round(((steps * SOURCE_STEP_INCHES) / 12) * 2) / 2;
    const size = {
        depthFeet: feet(shape.depths[0]!),
        widthFeet: feet(shape.width),
    };
    const fits = (n: number) =>
        n >= FLOOR_FEET_RANGE.min && n <= MAX_FLOOR_FEET;
    if (
        !fits(size.depthFeet) ||
        !fits(size.widthFeet) ||
        stepInches < STEP_INCHES_RANGE.min ||
        stepInches > STEP_INCHES_RANGE.max
    )
        return null;
    return indoorFloorTemplate(size, stepInches);
}

/**
 * The field a drill was designed on. A floor-sized drill takes an indoor floor of its own size and
 * step ({@link indoorFloorFor}), unless it was drawn on a SoundSport layout. Any other takes a
 * template whose size and hashes match the drill's grid within half a step (the depth within 1.5
 * steps), in the drill's own step size when there is one; else a custom grid field at the drill's
 * own size and step. Null when the grid has no usable size, or one past
 * {@link MAX_CUSTOM_FIELD_STEPS}.
 */
export function fieldForDrill(
    grid: DrillGrid,
): { templateId: FieldTemplateId } | { custom: FieldProperties } | null {
    const shape = drillShape(grid);
    // Some files carry no grid size at all: they say nothing about the field
    const usable = (n: number) => Number.isFinite(n) && n > 0;
    if (!usable(shape.width) || !usable(shape.depths[0]!)) return null;
    const step = stepOf(grid);
    const soundSport = /sound\s*sport/i.test(grid.templateName ?? "");
    const isFloor = (id: FieldTemplateId) =>
        indoorFloorOf(FieldPropertiesTemplates[id]) !== null;
    // A floor is its own size to the half foot, never a stock floor a foot or two off
    const floor = soundSport ? null : indoorFloorFor(shape, step);
    if (floor) {
        const stock = FIELD_TEMPLATE_IDS.find(
            (id) => FieldPropertiesTemplates[id] === floor,
        );
        return stock ? { templateId: stock } : { custom: floor };
    }
    const matches = FIELD_TEMPLATE_IDS.filter((id) =>
        sameShape(shape, templateShape(FieldPropertiesTemplates[id])),
    ).sort(
        (a, b) =>
            Number(isFloor(b) !== soundSport) -
            Number(isFloor(a) !== soundSport),
    );
    // Two templates can be the same size in different steps: the drill's own step size wins
    const sameStep = matches.find(
        (id) => FieldPropertiesTemplates[id].stepSizeInches === step,
    );
    if (sameStep) return { templateId: sameStep };
    if (matches[0]) return { templateId: matches[0] };
    const custom = customField(shape, step);
    return custom && { custom };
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

/** The indoor activities, by what the cast plays: winds, then drums, then a guard alone */
const INDOOR_ACTIVITY = {
    winds: "Indoor Winds",
    percussion: "Indoor Percussion",
    guard: "Winter Guard",
} as const;

/**
 * The wizard's activity once a drill is chosen. A drill on an indoor floor is for an indoor
 * activity: the one already picked, else the cast's (any wind player makes it Indoor Winds, any
 * drummer Indoor Percussion, and anyone else Winter Guard). A drill on any other field leaves an
 * indoor activity for the default, since the field step keeps an indoor activity's floor only.
 */
export function activityWithDrill(
    current: string | undefined,
    field: NewShowFieldData | null,
    show: DrillShow,
): string {
    const onFloor = field !== null && indoorFloorOf(field.template) !== null;
    if (onFloor === isIndoorFloorActivity(current))
        return current ?? DEFAULT_ACTIVITY;
    if (!onFloor) return DEFAULT_ACTIVITY;
    const families = new Set(
        castGroups(show)
            .flatMap((g) => (g.suggested ? [g.suggested] : g.varied))
            .map((name) => getSectionObjectByName(name).family),
    );
    if (families.has(FAMILIES.Woodwind) || families.has(FAMILIES.Brass))
        return INDOOR_ACTIVITY.winds;
    if (families.has(FAMILIES.Battery) || families.has(FAMILIES.Pit))
        return INDOOR_ACTIVITY.percussion;
    return INDOOR_ACTIVITY.guard;
}

/** The show-level notice that the field picture was kept whole and may not line up */
const FIELD_PICTURE_NOT_FITTED: DrillImportNotice = {
    kind: "fieldPictureNotFitted",
    page: "",
    label: "field picture",
    amount: 0,
};

/** The show-level notice that the field picture has too many pixels to draw and was left out */
const FIELD_PICTURE_TOO_LARGE: DrillImportNotice = {
    kind: "fieldPictureTooLarge",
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
 * The drill's surface picture as the art for the indoor floor New Show picked for it, so the
 * Field step's floor picker shows it and it can be kept, changed or removed there. It is kept
 * whole, never cropped: indoor art is made for the floor, and the field draws it fitted to the
 * floor's frame. Art of another shape than the floor's is left for the picker, which says so.
 * Null when the field isn't an indoor floor or the drill has no picture: an outdoor field keeps
 * its picture at import, after the show is made. Null too for a picture of too many pixels to
 * draw, which {@link applyDrillFieldImage} then leaves out with a notice.
 */
export function drillFloorImage(
    show: DrillShow,
    field: NewShowFieldData | null,
): Uint8Array | null {
    const surface = show.surface;
    if (!surface || surface.data.length === 0) return null;
    if (!field || indoorFloorOf(field.template) === null) return null;
    if (hasTooManyPixels(surface.data)) return null;
    return surface.data;
}

/**
 * Puts the drill's surface picture on the field and turns it on. No-op without one. With
 * `cropToField` (a `.3dz` picture, which shows more than the field), the picture is first cropped
 * to the field it is drawn over; one that can't be is kept whole, and the returned notice says
 * it may not line up. A picture of too many pixels to draw is left out, by its header, before
 * anything decodes it, and the returned notice says so. Never throws: the show is whole without its picture, so a failure is logged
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
    if (hasTooManyPixels(surface.data)) return [FIELD_PICTURE_TOO_LARGE];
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
