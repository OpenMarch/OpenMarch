import { FieldProperties } from "@openmarch/core";
import type { DrillImportNotice } from "@/drillImport/planDrillImport";
import {
    rememberDrillImportReport,
    takeDrillImportReport,
} from "@/drillImport/importReport";
import { audioOffsetSecondsFromSync } from "@openmarch/drill-interop";
import { importDrillShow, pageNumberingOf } from "@/drillImport/importDrill";
import {
    applyDrillAudio,
    applyDrillFieldImage,
} from "@/drillImport/drillShowAssets";
import { db } from "@/global/database/db";
import { forgetNewShow, rememberNewShow } from "@/analytics/usageEvents";
import { schema } from "@/global/database/db";
import { asc } from "drizzle-orm";
import {
    createBeatsInTransaction,
    deleteBeatsInTransaction,
    FIRST_BEAT_ID,
    realDatabaseBeatToDatabaseBeat,
} from "@/db-functions/beat";
import {
    createPagesInTransaction,
    deletePagesInTransaction,
    ensureSecondBeatHasPage,
    FIRST_PAGE_ID,
} from "@/db-functions/page";
import {
    setUpUndoTriggers,
    transactionWithHistory,
} from "@/db-functions/history";
import {
    updateFieldProperties,
    updateFieldPropertiesImage,
} from "@/global/classes/FieldProperties";
import { templateIdOf } from "@/field/edits";
import { indoorFloorOf } from "@/global/classes/fieldTemplates/indoorFloors";
import {
    browserCropToFrame,
    type CropToFrame,
} from "@/drillImport/drillFieldPicture";
import {
    updateWorkspaceSettingsParsed,
    getWorkspaceSettingsParsed,
    getWorkspaceSettingsJSON,
} from "@/db-functions/workspaceSettings";
import { workspaceSettingsSchema } from "@/settings/workspaceSettings";
import {
    allDatabaseBeatsQueryOptions,
    allDatabasePagesQueryOptions,
    allMarchersQueryOptions,
} from "@/hooks/queries";
import type { NewShowFormState, NewShowTempoData } from "./newShowTypes";
import {
    isTempoOnlyTimeSignature,
    TEMPO_ONLY_LAST_PAGE_MEASURES,
    TEMPO_ONLY_MEASURE_COUNT,
    TEMPO_ONLY_PAGE_START_MEASURE_NUMBERS,
} from "./newShowTypes";
import type { QueryClient } from "@tanstack/react-query";
import { getBeats } from "@/db-functions/beat";
import { applyPitPreset } from "@/db-functions/pitPreset";
import { invalidateItemsAndMarchers } from "@/hooks/queries/useItems";
import { pitPresetApplyArgs } from "@/components/frontEnsemble/pitPresetArgs";
import { databaseReadyQueryOptions } from "@/hooks/useDatabaseReady";
import { fieldPropertiesKeys } from "@/hooks/queries/useFieldProperties";
import { workspaceSettingsKeys } from "@/hooks/queries/useWorkspaceSettings";
import { sectionAppearanceKeys } from "@/hooks/queries/useSectionAppearances";
import { tagKeys } from "@/hooks/queries/tags/queries";
import {
    createMarchers,
    deleteMarchers,
    getMarchers,
} from "@/db-functions/marcher";
import { updateMarcherHomesInTransaction } from "@/db-functions/marcherHome";
import { OPEN_STOPPED_STATUS } from "@om-electron/database/convertOnOpenGate";
import { NEW_SHOW_SAVE_STATUS } from "@om-electron/main/newShowSaveStatus";
import { createSectionAppearances } from "@/db-functions/sectionAppearance";
import {
    _createTagsInTransaction,
    createMarcherTags,
} from "@/db-functions/tag";
import AudioFile from "@/global/classes/AudioFile";
import {
    deleteMeasuresInTransaction,
    getMeasures,
    realDatabaseMeasureToDatabaseMeasure,
} from "@/db-functions/measures";
import tolgee from "@/global/singletons/Tolgee";
import TimeSignature from "@/global/classes/TimeSignature";
import { _createFromTempoGroupInTransaction } from "@/components/music/TempoGroup/TempoGroup";
import { updateUtilityInTransaction } from "@/db-functions/utility";
import { measureKeys } from "@/hooks/queries/useMeasures";
import type { DbTransaction } from "@/db-functions/types";
import type { DatabaseMeasure } from "@/db-functions/measures";

/**
 * An error whose message is already translated for the person creating the show. Any other
 * error from creating a show is internal: the dialog shows a general failure and logs it.
 */
export class NewShowError extends Error {
    constructor(
        message: string,
        /** The show's folder is what's wrong, so Project details says it by itself */
        readonly aboutFolder = false,
    ) {
        super(message);
        this.name = "NewShowError";
    }
}

/** The folder of a file's path, with either kind of slash. Empty when the path has none. */
export function folderOfPath(filePath: string): string {
    const path = filePath.trim();
    const end = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    if (end < 0) return "";
    const folder = path.slice(0, end);
    // "/" and "C:/" keep their slash: without it they aren't folders
    return folder === "" || /^[a-z]:$/i.test(folder)
        ? path.slice(0, end + 1)
        : folder;
}

/** Why the new show couldn't be saved, and what the person can do about it. */
function saveFailedMessage(status: number, targetPath: string): string {
    const path = targetPath.trim();
    const folder = folderOfPath(path);
    switch (status) {
        case NEW_SHOW_SAVE_STATUS.blockedByWindows:
            return tolgee.t("launchpage.newShow.errors.blockedByWindows", {
                folder,
            });
        case NEW_SHOW_SAVE_STATUS.folderNotWritable:
            return tolgee.t("launchpage.newShow.errors.folderNotWritable", {
                folder,
            });
        case NEW_SHOW_SAVE_STATUS.targetInUse:
            return tolgee.t("launchpage.newShow.errors.targetInUse", { path });
        default:
            return tolgee.t(
                "launchpage.newShow.errors.saveFailed",
                "Failed to save show at {path}",
                { path: targetPath },
            );
    }
}

const DEFAULT_NEW_PAGE_COUNTS = 16;
const TEMPO_ONLY_DEFAULT_NEW_PAGE_MEASURES = 4;
const DEFAULT_LAST_PAGE_COUNTS = 8;
const TEMPO_ONLY_EXPECTED_PAGE_COUNT =
    1 + TEMPO_ONLY_PAGE_START_MEASURE_NUMBERS.length;

function getDefaultNewPageCounts(form: NewShowFormState): number {
    if (
        form.tempo?.method === "tempo_only" &&
        isTempoOnlyTimeSignature(form.tempo.timeSignature)
    ) {
        const beatsPerMeasure = TimeSignature.fromString(
            form.tempo.timeSignature,
        ).numerator;
        return TEMPO_ONLY_DEFAULT_NEW_PAGE_MEASURES * beatsPerMeasure;
    }
    return DEFAULT_NEW_PAGE_COUNTS;
}
const PAGES_COUNT = 8;
const COUNTS_PER_PAGE = DEFAULT_NEW_PAGE_COUNTS;
const TOTAL_COUNTS = PAGES_COUNT * COUNTS_PER_PAGE;
const DEFAULT_TEMPO = 120;

export const sanitizeFilename = (name: string): string =>
    name.trim().replace(/[<>:"/\\|?*]/g, "_");

export async function buildDefaultFilePath(
    projectName: string,
): Promise<string> {
    const defaultDir = await window.electron.getDefaultDocumentsPath();
    const sanitized = sanitizeFilename(projectName) || "Untitled";
    return `${defaultDir}/${sanitized}.dots`;
}

export function resolveNewShowFilePath(
    projectName: string,
    filePath: string,
): string {
    const trimmed = filePath.trim();
    if (!trimmed) {
        throw new NewShowError(
            tolgee.t(
                "launchpage.newShow.errors.filePathRequired",
                "File path is required",
            ),
        );
    }

    const normalizedPath = trimmed.replace(/\\/g, "/");
    const pathParts = normalizedPath.split("/");
    const lastPart = pathParts[pathParts.length - 1];
    const sanitizedProjectName = sanitizeFilename(projectName) || "Untitled";

    if (!lastPart.endsWith(".dots")) {
        pathParts[pathParts.length - 1] = `${sanitizedProjectName}.dots`;
        return pathParts.join("/");
    }

    if (!lastPart.startsWith(sanitizedProjectName)) {
        pathParts[pathParts.length - 1] = `${sanitizedProjectName}.dots`;
        return pathParts.join("/");
    }

    return trimmed;
}

const isTriggerAlreadyExistsError = (error: unknown) => {
    const message = (error as { message?: string } | null | undefined)?.message;
    return (
        typeof message === "string" &&
        message.toLowerCase().includes("already exists")
    );
};

/**
 * The show's field remembers the template it came from by id, so a rename never loses it. A field
 * with no id yet (a previous file's, or a template from the picker) is matched by name this once.
 */
function withTemplateId(field: FieldProperties): FieldProperties {
    const templateId = templateIdOf(field);
    return templateId && templateId !== field.templateId
        ? new FieldProperties({ ...field, templateId })
        : field;
}

/**
 * Gives the open show its undo history triggers. A new show's draft has none until something adds
 * them (the editor does when it opens a show), and edits that keep history, such as a MusicXML
 * import in the wizard's Tempo step, fail without them. Safe to run again.
 */
export async function ensureHistoryTriggers(): Promise<void> {
    try {
        await setUpUndoTriggers(db);
    } catch (error) {
        if (!isTriggerAlreadyExistsError(error)) {
            throw error;
        }
    }
}

async function applyProjectSettings(form: NewShowFormState): Promise<void> {
    const currentSettings = await getWorkspaceSettingsParsed({ db });
    const tempo =
        form.tempo?.method === "tempo_only" && form.tempo.tempo
            ? form.tempo.tempo
            : form.defaultTempo;
    const defaultBeatsPerMeasure =
        form.tempo?.method === "tempo_only" &&
        isTempoOnlyTimeSignature(form.tempo.timeSignature)
            ? TimeSignature.fromString(form.tempo.timeSignature).numerator
            : currentSettings.defaultBeatsPerMeasure;

    const updatedSettings = workspaceSettingsSchema.parse({
        ...currentSettings,
        projectName: form.projectName,
        designer: form.designer,
        client: form.client,
        defaultTempo: tempo,
        defaultBeatsPerMeasure,
        defaultNewPageCounts: getDefaultNewPageCounts(form),
        activity: form.ensemble?.activity,
        ...(form.previousDotsImport != null
            ? { pageNumberOffset: form.previousDotsImport.pageNumberOffset }
            : {}),
        ...(form.drillImport != null
            ? {
                  ...pageNumberingOf(form.drillImport.show),
                  // Trims the music's lead-in so count 0 plays with the drill's first count
                  audioOffsetSeconds: audioOffsetSecondsFromSync(
                      form.drillImport.show.audioSync?.timestamps,
                  ),
              }
            : {}),
    });
    await updateWorkspaceSettingsParsed({ db, settings: updatedSettings });
}

async function applyMusicSettings(
    audio: NewShowFormState["audio"],
    tempo: NewShowFormState["tempo"],
): Promise<void> {
    const currentSettings = await getWorkspaceSettingsParsed({ db });
    const rawSettingsJson = await getWorkspaceSettingsJSON({ db });
    const rawSettings = JSON.parse(rawSettingsJson) ?? {};
    const hasDefaultTempoKey = Object.prototype.hasOwnProperty.call(
        rawSettings,
        "defaultTempo",
    );
    const needsTempoUpdate =
        !hasDefaultTempoKey || rawSettings.defaultTempo == null;

    if (tempo?.method === "tempo_only") {
        const { tempo: tempoBpm, beatsPerMeasure } =
            requireTempoOnlyData(tempo);
        await updateWorkspaceSettingsParsed({
            db,
            settings: workspaceSettingsSchema.parse({
                ...currentSettings,
                defaultTempo: tempoBpm,
                defaultBeatsPerMeasure: beatsPerMeasure,
                defaultNewPageCounts:
                    TEMPO_ONLY_DEFAULT_NEW_PAGE_MEASURES * beatsPerMeasure,
            }),
        });
    } else if (needsTempoUpdate) {
        await updateWorkspaceSettingsParsed({
            db,
            settings: workspaceSettingsSchema.parse({
                ...currentSettings,
                defaultTempo: DEFAULT_TEMPO,
            }),
        });
    }

    if (audio?.method === "audio") {
        const audioFiles = await AudioFile.getAudioFilesDetails();
        if (audioFiles.length === 0) {
            throw new NewShowError(
                tolgee.t("launchpage.newShow.errors.audioNotSaved"),
            );
        }
    }

    if (tempo?.method === "xml") {
        const measures = await getMeasures({ db });
        if (measures.length === 0) {
            throw new NewShowError(
                tolgee.t("launchpage.newShow.errors.xmlNotImported"),
            );
        }
    }
}

async function applyPerformersSettings(
    performers: NewShowFormState["performers"],
    queryClient: QueryClient,
): Promise<void> {
    if (
        !performers ||
        performers.method === "skip" ||
        !performers.marchers?.length
    ) {
        return;
    }

    const existingMarchers = await getMarchers({ db });
    if (existingMarchers.length > 0) {
        await deleteMarchers({
            db,
            marcherIds: new Set(existingMarchers.map((m) => m.id)),
        });
    }

    await createMarchers({
        db,
        newMarchers: performers.marchers,
    });

    await queryClient.invalidateQueries({
        queryKey: allMarchersQueryOptions().queryKey,
    });
}

function drillNumberKey(marcher: {
    drill_prefix: string;
    drill_order: number;
}): string {
    return `${marcher.drill_prefix}\u0000${marcher.drill_order}`;
}

async function applyPreviousDotsCoordinates(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const coordinates = form.previousDotsImport?.coordinates;
    if (!coordinates?.length) return;

    const coordinateByDrillNumber = new Map(
        coordinates.map((coordinate) => [
            drillNumberKey(coordinate),
            coordinate,
        ]),
    );
    const marchers = await getMarchers({ db });
    const modifiedHomes = marchers.flatMap((marcher) => {
        const coordinate = coordinateByDrillNumber.get(drillNumberKey(marcher));
        if (!coordinate) return [];
        return [
            {
                marcherId: marcher.id,
                home: [coordinate.x, coordinate.y] as [number, number],
            },
        ];
    });

    if (modifiedHomes.length === 0) return;

    // The first-page positions are the marchers' homes (P9.3)
    await transactionWithHistory(
        db,
        "applyPreviousDotsCoordinates",
        async (tx) => {
            await updateMarcherHomesInTransaction({ tx, modifiedHomes });
        },
    );

    await queryClient.invalidateQueries({
        queryKey: allMarchersQueryOptions().queryKey,
    });
}

/**
 * An indoor floor's art set to fill the floor, cut to the floor's shape and then fitted: "Fill
 * and crop" in the floor picker. The field itself draws a filled picture with its edges running
 * past the floor, so the crop is made here, once. A picture already of the floor's shape, or one
 * that can't be cropped, is left as it is (a failure is logged; the field then fills with it).
 */
export async function withFloorArtCropped(
    form: NewShowFormState,
    cropToFrame: CropToFrame = browserCropToFrame,
): Promise<NewShowFormState> {
    const template = form.fieldTemplate;
    const image = form.fieldImage;
    if (!image || image.length === 0) return form;
    if (template.imageFillOrFit !== "fill" || indoorFloorOf(template) === null)
        return form;
    try {
        const cropped = await cropToFrame(image, template);
        if (!cropped) return form;
        return {
            ...form,
            fieldImage: cropped,
            fieldTemplate: new FieldProperties({
                ...template,
                imageFillOrFit: "fit",
            }),
        };
    } catch (error) {
        console.error("The floor's art was not cropped to the floor", error);
        return form;
    }
}

/** The field image picked in the Field step, or the one a previous show's file brought */
async function applyFieldImage(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const fieldImage = form.fieldImage ?? form.previousDotsImport?.fieldImage;
    if (fieldImage == null || fieldImage.length === 0) return;

    await updateFieldPropertiesImage(fieldImage);
    await queryClient.invalidateQueries({
        queryKey: fieldPropertiesKeys.detail(),
    });
}

async function applyPreviousDotsSectionAppearances(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const sectionAppearances = form.previousDotsImport?.sectionAppearances;
    if (!sectionAppearances?.length) return;

    await createSectionAppearances({
        db,
        newItems: sectionAppearances,
    });
    await queryClient.invalidateQueries({
        queryKey: sectionAppearanceKeys.all(),
    });
}

async function applyPreviousDotsMarcherTags(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const importData = form.previousDotsImport;
    if (!importData?.tags.length) return;

    const tagIdByKey = new Map<number, number>();
    await transactionWithHistory(db, "createTags", async (tx) => {
        for (const tag of importData.tags) {
            const [createdTag] = await _createTagsInTransaction({
                tx,
                newTags: [
                    {
                        name: tag.name,
                        description: tag.description,
                        icon: tag.icon,
                        color_hex: tag.color_hex,
                    },
                ],
            });
            tagIdByKey.set(tag.key, createdTag.id);
        }
    });

    if (!importData.marcherTags.length) {
        await queryClient.invalidateQueries({
            queryKey: tagKeys.allTags(),
        });
        return;
    }

    const marchers = await getMarchers({ db });
    const marcherIdByDrillNumber = new Map(
        marchers.map((marcher) => [drillNumberKey(marcher), marcher.id]),
    );

    const newMarcherTags = importData.marcherTags.flatMap((marcherTag) => {
        const marcherId = marcherIdByDrillNumber.get(
            drillNumberKey(marcherTag),
        );
        const tagId = tagIdByKey.get(marcherTag.tagKey);
        if (marcherId == null || tagId == null) return [];
        return [{ marcher_id: marcherId, tag_id: tagId }];
    });

    if (newMarcherTags.length > 0) {
        await createMarcherTags({ db, newMarcherTags });
    }

    await queryClient.invalidateQueries({
        queryKey: tagKeys.allTags(),
    });
    await queryClient.invalidateQueries({
        queryKey: tagKeys.allMarcherTags(),
    });
    await queryClient.invalidateQueries({
        queryKey: tagKeys.marcherIdsByTagIdMap(),
    });
}

/**
 * The front ensemble preset picked in the Front ensemble step: its equipment, on
 * field from the first beat so it is there all show, and a player for each instrument and a drum
 * major on the podium, as the Front ensemble panel's presets place them.
 */
async function applyFrontEnsemble(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const size = form.frontEnsemble?.size;
    if (!size) return;
    const [firstBeat] = (await getBeats({ db })).sort(
        (a, b) => a.position - b.position,
    );
    if (!firstBeat) return;
    await applyPitPreset({
        db,
        ...pitPresetApplyArgs({
            size,
            field: form.fieldTemplate,
            beatId: firstBeat.id,
            addPerformers: true,
            familyName: (family) => tolgee.t(`pit.family.${family}`),
        }),
    });
    await invalidateItemsAndMarchers(queryClient);
}

async function createBeatsAndPages(queryClient: QueryClient): Promise<void> {
    const currentBeats = await queryClient.fetchQuery(
        allDatabaseBeatsQueryOptions(),
    );
    const workspaceSettings = await getWorkspaceSettingsParsed({ db });
    const tempo = workspaceSettings.defaultTempo;
    const beatDuration = 60 / tempo;
    const beatsNeeded = Math.max(0, TOTAL_COUNTS + 1 - currentBeats.length);

    const newBeats =
        beatsNeeded > 0
            ? Array.from({ length: beatsNeeded }, () => ({
                  duration: beatDuration,
                  include_in_measure: true,
              }))
            : [];

    const existingPages = await queryClient.fetchQuery(
        allDatabasePagesQueryOptions(),
    );
    const pageByStartBeat = new Map(
        existingPages.map((p) => [p.start_beat, p.id]),
    );

    await transactionWithHistory(db, "createBeatsAndPages", async (tx) => {
        if (newBeats.length > 0) {
            await createBeatsInTransaction({ tx, newBeats });
        }

        const updatedBeatsRaw = await tx.query.beats.findMany({
            orderBy: asc(schema.beats.position),
        });
        const updatedBeats = updatedBeatsRaw.map(
            realDatabaseBeatToDatabaseBeat,
        );
        const sortedBeats = updatedBeats.map((beat) => ({
            id: beat.id,
            position: beat.position,
        }));

        const newPagesArgs: { start_beat: number; is_subset: boolean }[] = [];

        // The first page sits alone on beat 0, so page 1 starts on beat 1
        for (let i = 1; i < PAGES_COUNT; i++) {
            const beatPosition = (i - 1) * COUNTS_PER_PAGE + 1;
            const beatObj = sortedBeats.find(
                (b) => b.position === beatPosition,
            );

            if (!beatObj) {
                throw new Error(
                    `Missing beat at position ${beatPosition} for page ${i}`,
                );
            }

            if (pageByStartBeat.has(beatObj.id)) {
                continue;
            }

            newPagesArgs.push({
                start_beat: beatObj.id,
                is_subset: false,
            });
        }

        if (newPagesArgs.length > 0) {
            await createPagesInTransaction({ tx, newPages: newPagesArgs });
        }
    });

    await queryClient.invalidateQueries({
        queryKey: allDatabaseBeatsQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: allDatabasePagesQueryOptions().queryKey,
    });
}

function requireTempoOnlyData(tempoData: NewShowTempoData | null | undefined): {
    tempo: number;
    beatsPerMeasure: number;
} {
    if (
        tempoData?.method !== "tempo_only" ||
        !tempoData.tempo ||
        !isTempoOnlyTimeSignature(tempoData.timeSignature)
    ) {
        throw new Error("Tempo-only show requires tempo and time signature");
    }

    return {
        tempo: tempoData.tempo,
        beatsPerMeasure: TimeSignature.fromString(tempoData.timeSignature)
            .numerator,
    };
}

async function sortMeasuresByBeatPosition(
    tx: DbTransaction,
): Promise<DatabaseMeasure[]> {
    const measuresRaw = await tx.query.measures.findMany();
    const beatsRaw = await tx.query.beats.findMany({
        orderBy: asc(schema.beats.position),
    });
    const beatPositionById = new Map(
        beatsRaw.map((beat) => [beat.id, beat.position]),
    );
    return measuresRaw
        .map(realDatabaseMeasureToDatabaseMeasure)
        .sort(
            (a, b) =>
                (beatPositionById.get(a.start_beat) ?? 0) -
                (beatPositionById.get(b.start_beat) ?? 0),
        );
}

function buildTempoOnlyPageArgs(
    sortedMeasures: DatabaseMeasure[],
    pageByStartBeat: Map<number, number>,
): { start_beat: number; is_subset: boolean }[] {
    if (sortedMeasures.length < TEMPO_ONLY_MEASURE_COUNT) {
        throw new Error(
            `Expected ${TEMPO_ONLY_MEASURE_COUNT} measures, got ${sortedMeasures.length}`,
        );
    }

    const newPagesArgs: { start_beat: number; is_subset: boolean }[] = [];
    for (const measureNumber of TEMPO_ONLY_PAGE_START_MEASURE_NUMBERS) {
        const measure = sortedMeasures[measureNumber - 1];
        if (!measure) {
            throw new Error(
                `Missing measure ${measureNumber} for page creation`,
            );
        }
        if (pageByStartBeat.has(measure.start_beat)) {
            continue;
        }
        newPagesArgs.push({
            start_beat: measure.start_beat,
            is_subset: false,
        });
    }
    return newPagesArgs;
}

async function isTempoOnlyTimingComplete(
    tx: DbTransaction,
    beatsPerMeasure: number,
): Promise<boolean> {
    const measures = await tx.query.measures.findMany();
    const beats = await tx.query.beats.findMany();
    const pages = await tx.query.pages.findMany();
    const utility = await tx.query.utility.findFirst();

    const nonFirstBeats = beats.filter((beat) => beat.id !== FIRST_BEAT_ID);
    const expectedBeatCount = TEMPO_ONLY_MEASURE_COUNT * beatsPerMeasure;
    const expectedLastPageCounts =
        TEMPO_ONLY_LAST_PAGE_MEASURES * beatsPerMeasure;

    return (
        measures.length === TEMPO_ONLY_MEASURE_COUNT &&
        nonFirstBeats.length === expectedBeatCount &&
        pages.length === TEMPO_ONLY_EXPECTED_PAGE_COUNT &&
        utility?.last_page_counts === expectedLastPageCounts
    );
}

async function resetTempoOnlyTimingStateInTransaction(
    tx: DbTransaction,
): Promise<void> {
    const measures = await tx.query.measures.findMany();
    const beats = await tx.query.beats.findMany();
    const pages = await tx.query.pages.findMany();

    const nonFirstBeats = beats.filter((beat) => beat.id !== FIRST_BEAT_ID);
    const nonFirstPages = pages.filter((page) => page.id !== FIRST_PAGE_ID);

    if (
        measures.length === 0 &&
        nonFirstBeats.length === 0 &&
        nonFirstPages.length === 0
    ) {
        return;
    }

    if (nonFirstPages.length > 0) {
        await deletePagesInTransaction({
            tx,
            pageIds: new Set(nonFirstPages.map((page) => page.id)),
        });
    }

    if (measures.length > 0) {
        await deleteMeasuresInTransaction({
            tx,
            itemIds: new Set(measures.map((measure) => measure.id)),
        });
    }

    if (nonFirstBeats.length > 0) {
        await deleteBeatsInTransaction({
            tx,
            beatIds: new Set(nonFirstBeats.map((beat) => beat.id)),
        });
    }

    await ensureSecondBeatHasPage({ tx });
    await updateUtilityInTransaction({
        tx,
        args: { last_page_counts: DEFAULT_LAST_PAGE_COUNTS },
    });
}

async function createTempoOnlyPagesInTransaction(
    tx: DbTransaction,
    params: {
        tempo: number;
        beatsPerMeasure: number;
        pageByStartBeat: Map<number, number>;
    },
): Promise<void> {
    const { tempo, beatsPerMeasure, pageByStartBeat } = params;

    if (!(await isTempoOnlyTimingComplete(tx, beatsPerMeasure))) {
        await resetTempoOnlyTimingStateInTransaction(tx);
        await _createFromTempoGroupInTransaction({
            tx,
            tempoGroup: {
                name: "",
                tempo,
                bigBeatsPerMeasure: beatsPerMeasure,
                numOfRepeats: TEMPO_ONLY_MEASURE_COUNT,
            },
            startingPosition: 0,
        });
    }

    const sortedMeasures = await sortMeasuresByBeatPosition(tx);
    const newPagesArgs = buildTempoOnlyPageArgs(
        sortedMeasures,
        pageByStartBeat,
    );

    if (newPagesArgs.length > 0) {
        await createPagesInTransaction({ tx, newPages: newPagesArgs });
    }

    await updateUtilityInTransaction({
        tx,
        args: {
            last_page_counts: TEMPO_ONLY_LAST_PAGE_MEASURES * beatsPerMeasure,
        },
    });
}

async function invalidateTempoOnlyQueries(
    queryClient: QueryClient,
): Promise<void> {
    await queryClient.invalidateQueries({
        queryKey: allDatabaseBeatsQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: measureKeys.all(),
    });
    await queryClient.invalidateQueries({
        queryKey: allDatabasePagesQueryOptions().queryKey,
    });
}

async function createTempoOnlyBeatsMeasuresAndPages(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const { tempo, beatsPerMeasure } = requireTempoOnlyData(form.tempo);

    const existingPages = await queryClient.fetchQuery(
        allDatabasePagesQueryOptions(),
    );
    const pageByStartBeat = new Map(
        existingPages.map((p) => [p.start_beat, p.id]),
    );

    await transactionWithHistory(
        db,
        "createTempoOnlyBeatsMeasuresAndPages",
        async (tx) => {
            await createTempoOnlyPagesInTransaction(tx, {
                tempo,
                beatsPerMeasure,
                pageByStartBeat,
            });
        },
    );

    await invalidateTempoOnlyQueries(queryClient);
}

/**
 * The drill's field picture, then its counts, pages and cast, then its music unless the wizard's
 * own music step added some. Returns what the import couldn't keep exactly.
 */
async function applyDrillShow(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<DrillImportNotice[]> {
    if (!form.drillImport) return [];
    const { show, fromPackage, floorArt, castPicks } = form.drillImport;
    // A floor picture picked on the Field step wins over the one the drill brings. When the
    // floor's picker offered the drill's art, a floor without any had it removed there; art it
    // never offered, or that left with the floor for another field, still comes in.
    // Only a package's picture shows more than the field, so only it is cropped to the field
    const pickerSettledArt =
        (form.fieldImage != null && form.fieldImage.length > 0) ||
        (floorArt != null && indoorFloorOf(form.fieldTemplate) !== null);
    const pictureNotices = pickerSettledArt
        ? []
        : await applyDrillFieldImage(show, { cropToField: fromPackage });
    const { notices } = await importDrillShow(show, { castPicks });
    const musicNotices =
        form.audio?.method !== "audio" ? await applyDrillAudio(show) : [];
    await queryClient.invalidateQueries();
    return [...notices, ...pictureNotices, ...musicNotices];
}

/**
 * Writes the show's beats, pages and performers: from the imported drill when there is one,
 * otherwise from the tempo and performers steps. Returns the drill's notices, if it had one.
 */
async function applyTimingAndPerformers(
    form: NewShowFormState,
    queryClient: QueryClient,
): Promise<DrillImportNotice[] | undefined> {
    if (form.drillImport) return applyDrillShow(form, queryClient);
    if (form.tempo?.method === "tempo_only") {
        await createTempoOnlyBeatsMeasuresAndPages(form, queryClient);
    } else {
        await createBeatsAndPages(queryClient);
    }
    await applyPerformersSettings(form.performers, queryClient);
    return undefined;
}

/**
 * Applies wizard data to the open draft DB, then moves the file to the user's path.
 */
export async function completeNewShow(
    wizardForm: NewShowFormState,
    queryClient: QueryClient,
): Promise<void> {
    const form = await withFloorArtCropped(wizardForm);
    const targetPath = resolveNewShowFilePath(form.projectName, form.filePath);

    const dbReady = await window.electron.databaseIsReady();
    if (!dbReady) {
        throw new NewShowError(
            tolgee.t(
                "launchpage.newShow.errors.databaseNotReady",
                "Database is not ready. Complete the project step first.",
            ),
        );
    }

    if (form.tempo?.method === "tempo_only") {
        requireTempoOnlyData(form.tempo);
    }

    await ensureHistoryTriggers();
    await applyProjectSettings(form);
    await applyMusicSettings(form.audio, form.tempo);
    await updateFieldProperties(withTemplateId(form.fieldTemplate));
    await applyFieldImage(form, queryClient);
    const drillNotices = await applyTimingAndPerformers(form, queryClient);
    await applyPreviousDotsCoordinates(form, queryClient);
    await applyPreviousDotsSectionAppearances(form, queryClient);
    await applyPreviousDotsMarcherTags(form, queryClient);
    await applyFrontEnsemble(form, queryClient);

    // For the reloaded window, only once nothing else can fail before saving
    if (drillNotices) rememberDrillImportReport(drillNotices);
    // Sent by the reloaded window once the show has opened (saving it reloads this one)
    rememberNewShow({
        tempo: form.tempo?.method ?? "skip",
        audio: form.audio?.method ?? "skip",
        marchers: form.performers?.marchers.length ?? 0,
        fromPreviousShow:
            form.previousDotsImport !== undefined ||
            form.drillImport !== undefined,
    });
    let finalizeResult: number;
    try {
        finalizeResult = await window.electron.finalizeNewShowDraft(
            targetPath,
            form.projectName,
        );
    } catch (error) {
        forgetNewShow();
        takeDrillImportReport();
        throw error;
    }
    // OPEN_STOPPED_STATUS: the show was saved, but a main-process dialog already explained why
    // it didn't open (convert on open), and the window is reloading.
    // No show opens, so no window says the report: drop it rather than have a later one say it.
    if (finalizeResult === OPEN_STOPPED_STATUS) {
        takeDrillImportReport();
        return;
    }
    if (finalizeResult !== 200) {
        forgetNewShow();
        takeDrillImportReport();
        throw new NewShowError(
            saveFailedMessage(finalizeResult, targetPath),
            finalizeResult === NEW_SHOW_SAVE_STATUS.blockedByWindows ||
                finalizeResult === NEW_SHOW_SAVE_STATUS.folderNotWritable,
        );
    }

    await queryClient.invalidateQueries({
        queryKey: databaseReadyQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: fieldPropertiesKeys.detail(),
    });
    await queryClient.invalidateQueries({
        queryKey: workspaceSettingsKeys.detail(),
    });
}
