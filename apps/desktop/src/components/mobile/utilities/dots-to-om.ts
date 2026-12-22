/**
 * Converts the current .dots database (via persistent ORM connection) to OpenMarch schema format.
 * Uses getOrmConnection() — throws "Db is not open" if no show is open.
 */

import { readShowAudioOffsetSeconds } from "@/tempo/audioOffset";
import { asc } from "drizzle-orm";
import {
    SCHEMA_VERSION,
    type OpenMarchShowData,
    toOpenMarchFile,
} from "@openmarch/schema";
import { FieldProperties, TICKS_PER_BEAT } from "@openmarch/core";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import { DB, schema } from "@/global/database/db";
import { parseStoredFieldProperties } from "@/components/field/fieldPropertiesSchema";
import { performersOnly } from "@/global/classes/Marcher";
import { generatePageNames } from "@/global/classes/Page";
import { getPagesInOrder } from "@/db-functions";
import { workspaceSettingsSchema } from "@/settings/workspaceSettings";
import { withTimelineWriteLock } from "@/db-functions/history";
import {
    readTimelinePageSnapshot,
    sampleTimelinePagePositions,
    type TimelinePagePosition,
} from "@/timeline/timelinePagePositions";
import type { ExactPathEntry } from "@openmarch/schema";
import {
    exportExactPaths,
    stepAxesOf,
    toSteps,
    type StepAxes,
} from "./exact-paths-export";
import {
    buildPerformerAppearanceShowData,
    fetchPerformerAppearanceExportData,
    marcherRowsToMarchers,
    parsePerformerAppearanceExportData,
} from "./performer-appearance-export";
import {
    buildNewParts,
    readNewPartRows,
    showEndTickOf,
    type NewParts,
} from "./new-parts-export";
import { fitShowForUpload, type SimplifiedPart } from "./upload-fallback";

type TimingRow = {
    position: number;
    duration: number;
    timestamp: number;
    beat_id: number;
    page_id: number | null;
    measure_id: number | null;
};
type PageRow = typeof schema.pages.$inferSelect;
type MeasureRow = typeof schema.measures.$inferSelect;
/** A marcher's position on a page: the resolver sampled at the page's end beat */
type PagePositionRow = TimelinePagePosition;

// -----------------------------------------------------------------------------
// Helpers: field properties → PerformanceArea, coordinates
// -----------------------------------------------------------------------------

function fieldPropsToPerformanceArea(fieldProperties: FieldProperties) {
    const xCheckpoints = fieldProperties.xCheckpoints.map((cp) => ({
        name: cp.name,
        terseName: cp.terseName,
        useAsReference: cp.useAsReference,
        fieldLabel: cp.fieldLabel,
        visible: cp.visible,
        stepsFromCenter: cp.stepsFromCenterFront,
    }));
    const yCheckpoints = fieldProperties.yCheckpoints.map((cp) => ({
        name: cp.name,
        terseName: cp.terseName,
        useAsReference: cp.useAsReference,
        fieldLabel: cp.fieldLabel,
        visible: cp.visible,
        stepsFromYOrigin: -cp.stepsFromCenterFront,
    }));
    const minX = Math.min(...xCheckpoints.map((c) => c.stepsFromCenter));
    const maxX = Math.max(...xCheckpoints.map((c) => c.stepsFromCenter));
    const minY = Math.min(...yCheckpoints.map((c) => c.stepsFromYOrigin));
    const maxY = Math.max(...yCheckpoints.map((c) => c.stepsFromYOrigin));
    const widthInches = (maxX - minX) * fieldProperties.stepSizeInches;
    const heightInches = (maxY - minY) * fieldProperties.stepSizeInches;
    return {
        yOrigin: "front" as const,
        inchesPerStep: fieldProperties.stepSizeInches,
        xCheckpoints,
        yCheckpoints,
        widthFeet: widthInches / 12,
        heightFeet: heightInches / 12,
        useHashes: fieldProperties.useHashes ?? true,
    };
}

const fieldPropertiesOf = (row: { json_data: string }) =>
    new FieldProperties(parseStoredFieldProperties(JSON.parse(row.json_data)));

function buildPagesFromTiming({
    timingRows,
    pagesById,
    pageNumberOffset = 0,
    firstPageLetter,
}: {
    timingRows: TimingRow[];
    pagesById: Map<number, PageRow>;
    pageNumberOffset?: number;
    firstPageLetter?: string;
}): {
    id: string;
    duration: number;
    startBeatIndex: number;
    name: string;
    isSubset?: boolean;
}[] {
    const pageTimingRows = timingRows.filter(
        (r): r is TimingRow & { page_id: number } => r.page_id != null,
    );
    const pageNames = generatePageNames(
        pageTimingRows.map(
            (row) => (pagesById.get(row.page_id)?.is_subset ?? 0) === 1,
        ),
        pageNumberOffset,
        firstPageLetter,
    );
    return pageTimingRows.map((row, idx) => {
        const startPosition = row.position;
        const nextPageRow = pageTimingRows[idx + 1];
        const endPosition = nextPageRow
            ? nextPageRow.position
            : timingRows.length;
        let duration = 0;
        for (let i = 0; i < timingRows.length; i++) {
            const p = timingRows[i].position;
            if (p >= startPosition && p < endPosition)
                duration += timingRows[i].duration;
        }
        const pageRec = pagesById.get(row.page_id);
        return {
            id: String(row.page_id),
            duration,
            startBeatIndex: row.position,
            name: pageNames[idx],
            ...(pageRec?.is_subset === 1 && { isSubset: true }),
        };
    });
}

/**
 * Each page's `counts`, the counts in the walk into its set: 0 for the first page, the beats to
 * the next page for the others, and for the last page the counts OpenMarch walks it in (to
 * `lastWalkEndTick`), where its `duration` runs to the end of the music. Readers use the last
 * page's to play the last move and then hold; older phones drop the field. Left out when the
 * last walk's end isn't known, so a reader times it as before.
 */
export function withPageCounts<P extends { startBeatIndex: number }>(
    pages: P[],
    lastWalkEndTick: number | undefined,
): (P & { counts?: number })[] {
    if (lastWalkEndTick === undefined) return pages;
    const lastWalkEndBeat = lastWalkEndTick / TICKS_PER_BEAT;
    return pages.map((page, i) => {
        const end =
            i === 0
                ? page.startBeatIndex
                : (pages[i + 1]?.startBeatIndex ?? lastWalkEndBeat);
        return {
            ...page,
            counts: Math.max(0, Math.round(end - page.startBeatIndex)),
        };
    });
}

function buildTempoSections(
    timingRows: TimingRow[],
): { tempo: number; numberOfBeats: number }[] {
    // First beat is intended to have duration 0; skip zero/invalid durations so we never compute tempo = 60/0.
    const rows = timingRows.filter(
        (r) => r.duration > 0 && isFinite(r.duration),
    );
    const out: { tempo: number; numberOfBeats: number }[] = [];
    if (rows.length === 0) return out;
    let curDuration = rows[0].duration;
    let count = 1;
    for (let i = 1; i < rows.length; i++) {
        if (Math.abs(rows[i].duration - curDuration) < 1e-6) count++;
        else {
            out.push({ tempo: 60 / curDuration, numberOfBeats: count });
            curDuration = rows[i].duration;
            count = 1;
        }
    }
    out.push({ tempo: 60 / curDuration, numberOfBeats: count });
    return out;
}

function buildCoordinates({
    positionRows,
    axes,
}: {
    positionRows: readonly PagePositionRow[];
    axes: StepAxes;
}): {
    marcherId: string;
    pageId: string;
    xSteps: number;
    ySteps: number;
}[] {
    return positionRows.map((mp) => {
        const [xSteps, ySteps] = toSteps(axes, mp.x, mp.y);
        return {
            marcherId: String(mp.marcher_id),
            pageId: String(mp.page_id),
            xSteps,
            ySteps,
        };
    });
}

function buildMeasuresFromTiming({
    timingRows,
    measuresById,
}: {
    timingRows: TimingRow[];
    measuresById: Map<number, MeasureRow>;
}): { startBeatIndex: number; name: string; rehearsalMark?: string }[] {
    const measureTimingRows = timingRows.filter(
        (r): r is TimingRow & { measure_id: number } => r.measure_id != null,
    );
    return measureTimingRows.map((row, idx) => {
        const m = measuresById.get(row.measure_id);
        return {
            startBeatIndex: row.position,
            name: `Measure ${idx + 1}`,
            ...(m?.rehearsal_mark != null && {
                rehearsalMark: m.rehearsal_mark,
            }),
        };
    });
}

// -----------------------------------------------------------------------------
// Data fetch + schema build (keeps toOpenMarchSchema under max-lines)
// -----------------------------------------------------------------------------

const parseWorkspaceSettings = (row: { json_data: string } | undefined) =>
    row ? workspaceSettingsSchema.parse(JSON.parse(row.json_data)) : undefined;

const readWorkspaceSettings = async (db: DB) =>
    parseWorkspaceSettings(
        await db.query.workspace_settings.findFirst({
            columns: { json_data: true },
        }),
    );

/** Every row the payload needs except the marcher positions. */
async function readShowRows(db: DB) {
    const workspaceSettings = await readWorkspaceSettings(db);

    const timingRows = (await db
        .select()
        .from(schema.timing_objects)
        .orderBy(asc(schema.timing_objects.position))) as TimingRow[];

    const pagesInOrder = await getPagesInOrder({ tx: db });

    const [
        fieldPropsRow,
        marchersRows,
        pagesRows,
        measuresRows,
        performerAppearanceExportData,
        newPartRows,
    ] = await Promise.all([
        db.query.field_properties.findFirst({ columns: { json_data: true } }),
        db.query.marchers.findMany({
            orderBy: [
                asc(schema.marchers.drill_prefix),
                asc(schema.marchers.drill_order),
            ],
            columns: {
                id: true,
                drill_prefix: true,
                drill_order: true,
                section: true,
                type: true,
                // STUDENT PRIVACY - these columns are omitted here, so performers' names, years and
                // notes are never pushed to the server. Props and equipment are the exception: their
                // name is the prop's label (e.g. "Tarp"), read separately in new-parts-export.ts.
                name: false,
                year: false,
                notes: false,
            },
        }),
        db.query.pages.findMany(),
        db.query.measures.findMany(),
        fetchPerformerAppearanceExportData(
            db,
            pagesInOrder.map((p) => ({ id: p.id })),
        ),
        // Props and cues (schema 0.4.0), which older phones drop
        readNewPartRows(db),
    ]);

    return {
        timingRows,
        fieldPropsRow,
        // The mobile app gets performers only: items (props and equipment) are not performers
        marchersRows: performersOnly(marchersRows),
        pagesRows,
        measuresRows,
        workspaceSettings,
        pagesInOrder,
        performerAppearanceExportData,
        newPartRows,
    };
}

type DotsData = Awaited<ReturnType<typeof readShowRows>> & {
    positionRows: readonly PagePositionRow[];
    /** Every performer's moves as the file's exact paths (spec M.7) */
    exactPaths: ExactPathEntry[];
    /** The music offset in effect (tempo/audioOffset.ts), undefined when nothing sets one */
    audioOffsetSeconds: number | undefined;
    /** Props, Facing and Visible (schema 0.4.0) */
    newParts: NewParts;
    /**
     * Where OpenMarch's walk into the last set ends, in ticks (the last page's counts): the
     * show's end, where the export's walks and tracks end
     */
    lastWalkEndTick: number | undefined;
};

/**
 * The positions come from the resolver at each page's end beat
 * (docs/timeline/phases/07-page-parity.md P7.12). There is no per-page rotation or appearance
 * override (P7.14).
 *
 * Every read and the resolver build happen inside one `withTimelineWriteLock`, so the pages,
 * marchers and positions all come from the same committed state: a write started before the
 * export has committed, and none can start until the reads finish. Sampling and converting the
 * moves to exact paths run after the lock is released, on the private resolver.
 */
async function fetchDotsData(db: DB): Promise<DotsData> {
    const { rows, snapshot, showAudioOffset } = await withTimelineWriteLock(
        async () => ({
            rows: await readShowRows(db),
            snapshot: await readTimelinePageSnapshot(db),
            // Tempo mode: the offset in the show's history, read with the rows it lines up
            showAudioOffset: await readShowAudioOffsetSeconds(db as never),
        }),
    );
    const positionRows = await sampleTimelinePagePositions(snapshot);
    const fieldProps = rows.fieldPropsRow
        ? fieldPropertiesOf(rows.fieldPropsRow)
        : undefined;
    const axes = fieldProps ? stepAxesOf(fieldProps) : undefined;
    // Exports end at the show's end, the last page's (docs/timeline/endless-counts.md rule 9):
    // moves and cues past it are left out, and those that run across it stop there
    const lastPage = snapshot.pages[snapshot.pages.length - 1];
    const showEndBeat = lastPage ? pageEndBeat(lastPage) : undefined;
    const lastWalkEndTick = showEndTickOf(showEndBeat);
    // Performers only, as the coordinates; a stand-in snapshot without walks has none
    const exactPaths =
        snapshot.walks && axes
            ? await exportExactPaths(
                  snapshot.walks,
                  rows.marchersRows.map((m) => m.id),
                  axes,
                  { showEndTick: lastWalkEndTick },
              )
            : [];
    const newParts = await buildNewParts({
        rows: rows.newPartRows,
        performers: rows.marchersRows.map((m) => ({
            id: m.id,
            section: m.section,
            label: `${m.drill_prefix}${m.drill_order}`,
        })),
        beats: rows.timingRows.map((r) => ({
            id: r.beat_id,
            position: r.position,
            duration: r.duration,
        })),
        positionRows,
        pageIds: rows.timingRows.flatMap((r) =>
            r.page_id == null ? [] : [String(r.page_id)],
        ),
        walks: snapshot.walks,
        showEndBeat,
        lineColor: fieldProps?.theme.primaryStroke,
        axes: axes ?? {
            centerXPixels: 0,
            fieldHeightSteps: 0,
            pixelsPerStep: 1,
        },
    });
    return {
        ...rows,
        positionRows,
        exactPaths,
        newParts,
        lastWalkEndTick,
        // The show's own offset, else the workspace setting; none of either leaves it out
        audioOffsetSeconds:
            showAudioOffset ?? rows.workspaceSettings?.audioOffsetSeconds,
    };
}

function buildOpenMarchFromRows(data: DotsData): OpenMarchShowData {
    const {
        timingRows,
        fieldPropsRow,
        marchersRows,
        pagesRows,
        measuresRows,
        workspaceSettings,
    } = data;
    // Positions of performers only, as `marchersRows` (items are sampled and stored too)
    const performerIds = new Set(marchersRows.map((m) => m.id));
    const positionRows = data.positionRows.filter((p) =>
        performerIds.has(p.marcher_id),
    );

    if (!fieldPropsRow) {
        throw new Error("Field properties not found");
    }

    const fieldProps = fieldPropertiesOf(fieldPropsRow);
    const performanceArea = fieldPropsToPerformanceArea(fieldProps);
    const axes = stepAxesOf(fieldProps);

    const metadata = {
        performanceArea,
        createdAtUtc:
            timingRows.length > 0
                ? new Date(timingRows[0].timestamp * 1000).toISOString()
                : new Date().toISOString(),
        ...(data.audioOffsetSeconds !== undefined && {
            audioOffsetSeconds: data.audioOffsetSeconds,
        }),
    };

    const performers = marchersRows.map((m) => ({
        id: m.id,
        label: `${m.drill_prefix}${m.drill_order}`,
        section: m.section,
    }));

    const measuresById = new Map<number, MeasureRow>(
        measuresRows.map((m: MeasureRow) => [m.id, m]),
    );

    const pages = withPageCounts(
        buildPagesFromTiming({
            timingRows,
            pagesById: new Map(pagesRows.map((p: PageRow) => [p.id, p])),
            pageNumberOffset: workspaceSettings?.pageNumberOffset ?? 0,
            firstPageLetter: workspaceSettings?.firstPageLetter,
        }),
        data.lastWalkEndTick,
    );
    const tempoSections = buildTempoSections(timingRows);
    const coordinates = buildCoordinates({ positionRows, axes });
    const { exactPaths } = data;
    const measures = buildMeasuresFromTiming({ timingRows, measuresById });

    const {
        sectionAppearances,
        tagAppearances,
        tagAppearanceIdsByPageId,
        marcherIdsByTagId,
    } = parsePerformerAppearanceExportData(data.performerAppearanceExportData);

    const performerAppearance = buildPerformerAppearanceShowData({
        fieldProperties: fieldProps,
        sectionAppearances,
        tagAppearances,
        tagAppearanceIdsByPageId,
        marcherIdsByTagId,
        marchers: marcherRowsToMarchers(marchersRows),
        pagesInOrder: data.pagesInOrder.map((p) => ({ id: p.id })),
    });

    return {
        omSchemaVersion: SCHEMA_VERSION,
        metadata,
        performers,
        performerAppearance,
        pages,
        tempoSections,
        coordinates,
        measures: measures.length > 0 ? measures : undefined,
        // Left out when nothing moves, so such a file is the same as before exact paths
        ...(exactPaths.length > 0 && { exactPaths }),
        // Each left out when the show has none, so such a file is the same as before them
        ...(data.newParts.props && { props: data.newParts.props }),
        ...(data.newParts.facing && { facing: data.newParts.facing }),
        ...(data.newParts.visible && { visible: data.newParts.visible }),
    };
}

// -----------------------------------------------------------------------------
// toOpenMarchSchema
// -----------------------------------------------------------------------------

/** The exported show, and whose drill looks simpler on phones because parts were left out. */
export interface OpenMarchExport {
    show: OpenMarchShowData;
    /**
     * Props that won't show on phones (`removed`), and props and performers that will look
     * simpler, because their new parts (props, Facing, Visible, exact paths) were left out
     */
    simplified: SimplifiedPart[];
    /** Something was left out that can't be said to be any one prop's or performer's */
    partLeftOut: boolean;
    /** Why each part was left out (empty when nothing was) */
    reasons: string[];
}

/**
 * Builds an OpenMarch schema object from the currently open .dots database, checked strictly.
 * When only the parts the phone app learned last (props, Facing and Visible tracks, exact
 * paths) break a rule, those parts are left out and named in `simplified`
 * (`fitShowForUpload`): they never stop an upload.
 *
 * It reads under the timeline write lock (`withTimelineWriteLock`), so it must
 * never be called from inside a wrapped write (`transactionWithHistory`): that would wait for
 * the lock its own caller holds.
 *
 * @throws "Db is not open" if no show is open
 * @throws Error if the parts every phone reads fail schema validation
 */
export async function exportOpenMarchShow(db: DB): Promise<OpenMarchExport> {
    const data = await fetchDotsData(db);
    const obj = buildOpenMarchFromRows(data);
    const fit = fitShowForUpload(
        obj,
        data.newParts.names,
        data.lastWalkEndTick,
    );
    if (fit.reasons.length > 0)
        console.warn(
            "Some parts of the show were left out of the phone's copy:\n" +
                fit.reasons.join("\n"),
        );
    const simplified = [...data.newParts.simplified, ...fit.simplified];
    return {
        show: fit.show,
        simplified,
        partLeftOut: fit.partLeftOut,
        reasons: fit.reasons,
    };
}

/**
 * Builds an OpenMarch schema object from the currently open .dots database
 * (`exportOpenMarchShow`), without saying what was left out.
 *
 * @returns Valid OpenMarchSchema object
 * @throws "Db is not open" if no show is open
 * @throws Error if the parts every phone reads fail schema validation
 */
export async function toOpenMarchSchema(db: DB): Promise<OpenMarchShowData> {
    return (await exportOpenMarchShow(db)).show;
}

/**
 * Converts the current .dots database to a compressed OpenMarch file.
 * Uses the persistent ORM connection from getOrmConnection().
 *
 * It reads under the timeline write lock (`withTimelineWriteLock`), so it must
 * never be called from inside a wrapped write (`transactionWithHistory`): that would wait for
 * the lock its own caller holds.
 *
 * @returns Compressed OpenMarch file bytes
 * @throws "Db is not open" if no show is open
 * @throws ZodError (or formatted error) if built data fails schema validation
 */
export async function toCompressedOpenMarchBytes(db: DB): Promise<Uint8Array> {
    return (await toCompressedOpenMarchExport(db)).bytes;
}

/** `toCompressedOpenMarchBytes`, with what was left out (`exportOpenMarchShow`). */
export async function toCompressedOpenMarchExport(db: DB): Promise<{
    bytes: Uint8Array;
    simplified: SimplifiedPart[];
    partLeftOut: boolean;
}> {
    const { show, simplified, partLeftOut } = await exportOpenMarchShow(db);
    return {
        bytes: await toOpenMarchFile(show, { compressed: true }),
        simplified,
        partLeftOut,
    };
}
