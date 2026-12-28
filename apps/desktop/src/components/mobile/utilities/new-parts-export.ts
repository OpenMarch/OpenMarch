/**
 * The parts of the `.om` export the phone app learned with schema 0.4.0: props (their
 * footprints, centers and exact paths), and performers' and props' Facing and Visible cues as
 * tracks. Older readers drop them and read the rest as before.
 *
 * Building them never stops an export: a part that can't be built is left out, logged, and
 * named in `simplified` so the user hears whose drill looks simpler on phones.
 */
import type {
    ExactPathEntry,
    OpenMarchShowData,
    PropCoordinate,
} from "@openmarch/schema";
import { getCues, type DatabaseCue } from "@/db-functions/cues";
import { getItemGeometry, getItems } from "@/db-functions/items";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { getShowAssets } from "@/db-functions/showAssets";
import { itemOutlineChanges } from "@/items/itemOutlineTimeline";
import { followsTravel, headingsFor } from "@/cues/travelPaths";
import { propTurns } from "@/items/propTurns";
import { compileShowCues } from "@/cues/showCues";
import { libraryModels } from "@/showAssets/libraryModels";
import { loadPitPlans } from "@/view3d/core/pit/pitPlan";
import { PIT_MODEL_PREFIX } from "@/view3d/core/pit/pitModels";
import {
    TICKS_PER_BEAT,
    type CompileInput,
    type RgbaColor,
} from "@openmarch/core";
import type { TimelinePagePosition } from "@/timeline/timelinePagePositions";
import {
    exportExactPaths,
    toSteps,
    type ExactPathSource,
    type StepAxes,
} from "./exact-paths-export";
import { buildPropItems, type PropExportItem } from "./prop-export";
import { buildPerformerTracks } from "./performer-tracks-export";
import type { SimplifiedPart } from "./upload-fallback";

type Db = DbConnection | DbTransaction;
type PropsData = NonNullable<OpenMarchShowData["props"]>;
type FacingEntry = NonNullable<OpenMarchShowData["facing"]>[number];
type VisibleEntry = NonNullable<OpenMarchShowData["visible"]>[number];

/** The show's end beat on the tick scale, or undefined when it isn't known */
export const showEndTickOf = (showEndBeat: number | undefined) =>
    showEndBeat === undefined
        ? undefined
        : Math.round(showEndBeat * TICKS_PER_BEAT);

/** Reads a table the file might not have yet as empty, so an older file still exports. */
async function orEmpty<T>(
    what: string,
    read: () => Promise<T[]>,
): Promise<T[]> {
    try {
        return await read();
    } catch (error) {
        console.error(
            `Couldn't read the show's ${what} for the mobile export; leaving them out`,
            error,
        );
        return [];
    }
}

/** The rows the new parts are built from, read with the rest of the show. */
export async function readNewPartRows(db: Db) {
    const [cues, items, geometry, assets] = await Promise.all([
        orEmpty("cues", () => getCues({ db })),
        orEmpty("props", () => getItems({ db })),
        orEmpty("prop outlines", () => getItemGeometry({ db })),
        orEmpty("imported models", () => getShowAssets({ db })),
    ]);
    return { cues, items, geometry, assets };
}

export type NewPartRows = Awaited<ReturnType<typeof readNewPartRows>>;

/** What the new parts are built from besides their own rows. */
export interface NewPartInput {
    rows: NewPartRows;
    /** The performers, in the file's order */
    performers: readonly { id: number; section: string; label: string }[];
    /** Every beat in position order, beat 0 included */
    beats: readonly { id: number; position: number; duration: number }[];
    /** Every marcher's position on every page (props included), in canvas pixels */
    positionRows: readonly TimelinePagePosition[];
    /** The file's page ids */
    pageIds: readonly string[];
    /** What the walks are read from, when there is one */
    walks: ExactPathSource | undefined;
    /**
     * The show's end beat (the last page's end), where exports end: props' walks are cut there
     * and every track holds from there on. Left out, nothing is cut.
     */
    showEndBeat?: number;
    axes: StepAxes;
    /** The field theme's line color, which fills a prop that has no color of its own */
    lineColor?: RgbaColor;
}

export interface NewParts {
    props?: PropsData;
    facing?: FacingEntry[];
    visible?: VisibleEntry[];
    /** Each prop's and performer's name by their id in the file, for telling the user */
    names: {
        props: ReadonlyMap<string, string>;
        performers: ReadonlyMap<string, string>;
    };
    /** Whose part couldn't be built and was left out */
    simplified: SimplifiedPart[];
}

/**
 * An item as the export reads it. Its label is the name the director gave it, else its drill
 * number, as the field and the Items list show it (`ThreeField`, `ItemRows`; owner call D5).
 * Only items' names are sent; performers' names never are (see `dots-to-om.ts`).
 */
const nameOfItem = (item: NewPartRows["items"][number]): PropExportItem => {
    const name = item.marcher.name?.trim() || null;
    return {
        marcherId: item.marcher_id,
        kind: item.kind,
        color: item.color,
        model: item.model,
        label:
            name ?? `${item.marcher.drill_prefix}${item.marcher.drill_order}`,
        name,
    };
};

/** Who a cue type names, by marcher id. */
const namedBy = (cues: readonly DatabaseCue[], type: string) =>
    new Set(cues.filter((c) => c.type === type).flatMap((c) => c.marcherIds));

/**
 * The props, and the performers' Facing and Visible tracks. Each is built on its own, so one
 * that fails leaves out only itself.
 */
export async function buildNewParts(input: NewPartInput): Promise<NewParts> {
    const { rows, beats } = input;
    const items = rows.items.map(nameOfItem);
    const names = {
        props: new Map(items.map((i) => [String(i.marcherId), i.label])),
        performers: new Map(
            input.performers.map((p) => [String(p.id), p.label]),
        ),
    };
    const simplified: SimplifiedPart[] = [];
    const propIds = new Set(
        rows.items.filter((i) => i.kind === "prop").map((i) => i.marcher_id),
    );
    // Direction of travel needs the paths
    const travel =
        input.walks && followsTravel(rows.cues)
            ? headingsFor(input.walks.resolver, beats)
            : undefined;
    // The editor's compile, props included (`useShowCues`)
    const compile = () =>
        compileShowCues(
            input.performers,
            beats,
            rows.cues,
            [],
            propIds,
            travel,
        );
    /** Who follows their path: their facing is written within `TRAVEL_TOLERANCE` */
    const travelers = new Set(
        rows.cues
            .filter((c) => followsTravel([c]))
            .flatMap((c) => c.marcherIds),
    );
    // A value can change up to the last beat; one past it to be sure the last change lands
    const lastBeat = beats.length;
    const out: NewParts = { names, simplified };

    try {
        const compiledShow = compile();
        const tracks = await buildPerformerTracks({
            travelers,
            marcherIds: input.performers.map((p) => p.id),
            compiled: compiledShow.compiled,
            beats,
            countOfBeat: compiledShow.countOfBeat,
            namedBy: {
                facing: namedBy(rows.cues, "facing"),
                visible: namedBy(rows.cues, "visible"),
            },
            lastBeat,
            showEndBeat: input.showEndBeat,
        });
        if (tracks.facing.length > 0) out.facing = tracks.facing;
        if (tracks.visible.length > 0) out.visible = tracks.visible;
    } catch (error) {
        console.error(
            "Couldn't write the performers' Facing and Visible cues for the phone; leaving them out",
            error,
        );
        const named = new Set([
            ...namedBy(rows.cues, "facing"),
            ...namedBy(rows.cues, "visible"),
        ]);
        for (const p of input.performers)
            if (named.has(p.id))
                simplified.push({
                    kind: "performer",
                    id: String(p.id),
                    name: p.label,
                });
    }

    if (items.length === 0) return out;
    try {
        out.props = await buildProps(
            input,
            items,
            compile(),
            propIds,
            travelers,
            travel,
        );
    } catch (error) {
        console.error(
            "Couldn't write the props for the phone; leaving them out",
            error,
        );
        for (const item of items)
            simplified.push({
                kind: "prop",
                id: String(item.marcherId),
                name: item.label,
                removed: true,
            });
    }
    return out;
}

async function buildProps(
    input: NewPartInput,
    items: readonly PropExportItem[],
    compiledShow: ReturnType<typeof compileShowCues>,
    propIds: ReadonlySet<number>,
    travelers: ReadonlySet<number>,
    travelHeadings?: CompileInput["travelHeadings"],
): Promise<PropsData | undefined> {
    const { rows, beats, axes } = input;
    // A built-in model's silhouette comes from the plans, which load on their own
    if (items.some((i) => i.model?.startsWith(PIT_MODEL_PREFIX)))
        await loadPitPlans();
    const changes = itemOutlineChanges({
        items: rows.items,
        geometry: rows.geometry,
        beatIndexes: new Map(beats.map((b, i) => [b.id, i])),
    });
    const { items: propItems, outlineChanges } = buildPropItems(
        {
            items,
            changes,
            turns: propTurns(beats, rows.cues, [...propIds], travelHeadings),
            travelers,
            compiled: compiledShow.compiled,
            propIds,
            beats,
            countOfBeat: compiledShow.countOfBeat,
            library: libraryModels(rows.assets),
            lastBeat: beats.length,
            showEndBeat: input.showEndBeat,
            lineColor: input.lineColor,
        },
        axes,
    );
    if (outlineChanges.length > 0)
        console.warn(
            `Props ${outlineChanges.join(", ")} change their Outline during the show; the phone draws their first one`,
        );
    if (propItems.length === 0) return undefined;

    const exported = new Set(propItems.map((p) => Number(p.id)));
    const pageIds = new Set(input.pageIds);
    const coordinates: PropCoordinate[] = [];
    for (const row of input.positionRows) {
        if (!exported.has(row.marcher_id) || !pageIds.has(String(row.page_id)))
            continue;
        const [xSteps, ySteps] = toSteps(axes, row.x, row.y);
        coordinates.push({
            propId: String(row.marcher_id),
            pageId: String(row.page_id),
            xSteps,
            ySteps,
        });
    }
    const exactPaths: ExactPathEntry[] = input.walks
        ? await exportExactPaths(input.walks, [...exported], axes, {
              showEndTick: showEndTickOf(input.showEndBeat),
          })
        : [];
    return {
        items: propItems,
        coordinates,
        ...(exactPaths.length > 0 && { exactPaths }),
    };
}
