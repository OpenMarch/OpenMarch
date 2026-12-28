import Marcher from "@/global/classes/Marcher";
import Page from "@/global/classes/Page";
import { FieldProperties } from "@openmarch/core";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { db } from "@/global/database/db";
import { SectionAppearance } from "@/db-functions";
import type { AppearanceComponentOptional } from "@/entity-components/appearance";
import type { PagePosition, PagePositionMap } from "./exportPagePositions";
import type { MarcherAppearancesByPageId } from "./exportAppearances";
import type { ExportWalkedPaths } from "./exportWalkedPaths";
import {
    drillChartSvg,
    fieldSvg,
    type DrillChartDot,
    type DrillChartFieldImage,
    type DrillChartWalk,
} from "./drillChartSvg";
import { drillChartEdges } from "./drillChartEdges";
import type { OffFieldAt } from "@/cues/offField";
import { drillChartProps, type DrillChartItems } from "./drillChartProps";
import { loadPitPlans } from "@/view3d/core/pit/pitPlan";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import {
    pointSeenFrom,
    turnPathData,
    type FieldViewFrom,
} from "@/field/fieldViewFrom";

/**
 * Each marcher's appearance stack on a page: the page's stack when there is one, otherwise the
 * marcher's section appearance (or the theme's default).
 */
const appearancesForPage = ({
    marchers,
    sectionAppearances,
    marcherAppearancesByPageId,
}: {
    marchers: Marcher[];
    sectionAppearances?: SectionAppearance[];
    marcherAppearancesByPageId?: MarcherAppearancesByPageId;
}) => {
    const bySection = new Map(
        (sectionAppearances ?? []).map((appearance) => [
            appearance.section,
            appearance,
        ]),
    );
    const fallback = new Map<number, AppearanceComponentOptional[]>(
        marchers.map((marcher) => {
            const section = bySection.get(marcher.section);
            return [marcher.id, section ? [section] : []];
        }),
    );
    // A page without stacks keeps the previous page's, as the canvas did
    let previous = fallback;
    return (pageId: number) => {
        const stacks = marcherAppearancesByPageId?.get(pageId);
        if (!stacks) return previous;
        const current = new Map(previous);
        for (const [marcherId, stack] of Object.entries(stacks))
            current.set(Number(marcherId), stack);
        previous = current;
        return current;
    };
};

export interface DrillChartArgs {
    fieldProperties: FieldProperties;
    sortedPages: Page[];
    marchers: Marcher[];
    /** Positions by page, sampled from the resolver at each page's end beat (P7.7) */
    marcherPagesMap: Pick<PagePositionMap, "marcherPagesByPage">;
    /**
     * The walked paths between pages (spec R-20 item 10), from the same snapshot as the
     * positions. Individual charts draw them in place of the straight line; without them, or
     * for a straight walk, the line is drawn as before.
     */
    walkedPaths?: ExportWalkedPaths;
    sectionAppearances?: SectionAppearance[];
    marcherAppearancesByPageId?: MarcherAppearancesByPageId;
    backgroundImage?: DrillChartFieldImage;
    gridLines?: boolean;
    halfLines?: boolean;
    individualCharts: boolean;
    /**
     * The side the charts show the field from: the audience's (the default) or the
     * performers', turned half a turn (#1268)
     */
    viewFrom?: FieldViewFrom;
    /**
     * Individual charts: draw only these marchers' charts (the dialog's preview); the others'
     * arrays stay empty. Every marcher's dot is still drawn on them.
     */
    onlyMarcherIds?: ReadonlySet<number>;
    /**
     * Draw only this page's charts (the dialog's preview), at the scale the whole show's have. The
     * page is still one of `sortedPages`.
     */
    onlyPageId?: number;
    /**
     * Who's off the field (Visible cues, fork #1245), checked at each page's end, where its
     * positions are sampled: their dots and drill numbers aren't drawn. Null or left out when the
     * show has no Visible cue.
     */
    offFieldAt?: OffFieldAt | null;
    /**
     * The show's props (`useShowFieldItems`): each page's charts draw them as the field does, at
     * their size, shape and turn (#1589). Left out, the charts have no props.
     */
    items?: DrillChartItems;
    /** Write the field image as a placeholder the PDF export fills in (main process) */
    useImagePlaceholder?: boolean;
}

/** One PDF's charts: an SVG per page, and the coordinates printed on each. */
export interface DrillChartPages {
    svgPages: string[];
    coords: string[];
}

/** A show's drill charts, ready to draw one PDF at a time. */
export interface DrillCharts {
    /** One per marcher (individual charts), or 1 (the main chart) */
    count: number;
    /**
     * Whether chart `index` can be drawn: a marcher missing on any page gets no pages at all,
     * never a partial chart
     */
    isComplete: (index: number) => boolean;
    /**
     * Draws chart `index`, in the order of `marchers`; empty when it isn't complete. Nothing is
     * kept: every marcher's charts of a large show together are gigabytes.
     */
    draw: (index: number) => DrillChartPages;
    /**
     * What the charts print, to find the fonts they need: every coordinate, and one PDF's SVGs,
     * which have the field's, the performers' and the props' labels
     */
    texts: () => string[];
}

/**
 * Reads everything the charts draw, so a later edit can't change them halfway, and works out the
 * edges they share. The charts themselves are drawn by `draw`.
 */
// eslint-disable-next-line max-lines-per-function
export const prepareDrillCharts = async (
    args: DrillChartArgs,
): Promise<DrillCharts> => {
    const {
        fieldProperties,
        marchers,
        sortedPages,
        marcherPagesMap,
        backgroundImage,
        gridLines = true,
        halfLines = true,
        individualCharts,
        useImagePlaceholder = true,
        walkedPaths,
        viewFrom = "audience",
        onlyMarcherIds,
        onlyPageId,
        offFieldAt,
        items,
    } = args;
    ReadableCoords.setFieldProperties(fieldProperties);
    // A built-in model is drawn from its plan once the plans have loaded (a failed load draws
    // its footprint)
    if (items?.data.models?.size) await loadPitPlans();

    const field = fieldSvg(fieldProperties, {
        gridLines,
        halfLines,
        viewFrom,
        image: backgroundImage && {
            ...backgroundImage,
            href: useImagePlaceholder
                ? OPENMARCH_FIELD_IMAGE_PLACEHOLDER
                : backgroundImage.href,
        },
    });
    const appearancesOn = appearancesForPage(args);
    // Everything drawn is seen from `viewFrom`; the coordinates printed stay the field's own
    const seen = <T extends { x: number; y: number }>(point: T) =>
        pointSeenFrom(viewFrom, fieldProperties, point);
    const seenWalk = (walk: DrillChartWalk | undefined) =>
        walk && viewFrom === "performer"
            ? {
                  d: turnPathData(walk.d, fieldProperties),
                  mid: seen(walk.mid),
              }
            : walk;
    const positionOn = (pageIndex: number, marcherId: number) => {
        const page = sortedPages[pageIndex];
        const position = page
            ? marcherPagesMap.marcherPagesByPage[page.id]?.[marcherId]
            : undefined;
        return position && seen(position);
    };

    // Every page first: the charts share edges that fit all of them
    const drawnPages = sortedPages.map((page) => {
        const positions: Record<number, PagePosition> =
            marcherPagesMap.marcherPagesByPage[page.id] ?? {};
        const appearances = appearancesOn(page.id);
        const endBeat = pageEndBeat(page);
        const props = items
            ? drillChartProps({
                  items,
                  positions,
                  beat: endBeat,
                  seen,
                  offField: (id) => offFieldAt?.(id, endBeat) === true,
              })
            : [];
        const dots: DrillChartDot[] = [];
        const dotsById = new Map<number, DrillChartDot>();
        for (const marcher of marchers) {
            const position = positions[marcher.id];
            if (!position) continue;
            const at = seen(position);
            const dot: DrillChartDot = {
                marcherId: marcher.id,
                label: marcher.drill_number,
                x: at.x,
                y: at.y,
                appearances: appearances.get(marcher.id) ?? [],
                offField: offFieldAt?.(marcher.id, endBeat) === true,
            };
            dots.push(dot);
            dotsById.set(marcher.id, dot);
        }
        return { page, positions, props, dots, dotsById };
    });
    const edges = drillChartEdges({
        fieldProperties,
        viewFrom,
        pages: drawnPages,
    });

    const isDrawn = (page: Page) =>
        onlyPageId === undefined || page.id === onlyPageId;
    const chart = (
        { dots, props }: (typeof drawnPages)[number],
        focus?: Parameters<typeof drillChartSvg>[0]["focus"],
    ) => drillChartSvg({ fieldProperties, field, dots, props, focus, edges });

    const drawOverview = (): DrillChartPages => ({
        svgPages: drawnPages
            .filter(({ page }) => isDrawn(page))
            .map((drawn) => chart(drawn)),
        // The main chart prints no coordinates
        coords: sortedPages.map(() => ""),
    });

    const coordsOn = (
        { positions }: (typeof drawnPages)[number],
        marcher: Marcher,
    ) => ReadableCoords.fromMarcherPage(positions[marcher.id]!).toString();

    const drawMarcher = (marcher: Marcher): DrillChartPages => {
        const svgPages: string[] = [];
        const coords: string[] = [];
        for (const [pageIndex, drawn] of drawnPages.entries()) {
            const { page, dotsById } = drawn;
            if (!isDrawn(page)) continue;
            const dot = dotsById.get(marcher.id)!;
            const previous = positionOn(pageIndex - 1, marcher.id);
            const next = positionOn(pageIndex + 1, marcher.id);
            svgPages.push(
                chart(drawn, {
                    dot,
                    path: {
                        previous,
                        current: dot,
                        next,
                        previousWalk:
                            previous &&
                            seenWalk(
                                walkedPaths?.(
                                    marcher.id,
                                    sortedPages[pageIndex - 1]!.id,
                                    page.id,
                                ),
                            ),
                        nextWalk:
                            next &&
                            seenWalk(
                                walkedPaths?.(
                                    marcher.id,
                                    page.id,
                                    sortedPages[pageIndex + 1]!.id,
                                ),
                            ),
                    },
                }),
            );
            coords.push(coordsOn(drawn, marcher));
        }
        return { svgPages, coords };
    };

    const pagesWithout = (marcher: Marcher) =>
        drawnPages.filter(({ dotsById }) => !dotsById.has(marcher.id));

    return {
        count: individualCharts ? marchers.length : 1,
        isComplete: (index) =>
            !individualCharts || pagesWithout(marchers[index]!).length === 0,
        draw: (index) => {
            if (!individualCharts) return drawOverview();
            const marcher = marchers[index]!;
            const nothing = { svgPages: [], coords: [] };
            if (onlyMarcherIds && !onlyMarcherIds.has(marcher.id))
                return nothing;
            const missing = pagesWithout(marcher);
            for (const { page } of missing)
                console.error(
                    `No marcherPage found for marcher id: ${marcher.id} on page: ${page.id}`,
                );
            return missing.length > 0 ? nothing : drawMarcher(marcher);
        },
        texts: () => {
            if (!individualCharts) return drawOverview().svgPages;
            const complete = marchers.filter(
                (marcher) => pagesWithout(marcher).length === 0,
            );
            return [
                ...complete.flatMap((marcher) =>
                    drawnPages.map((drawn) => coordsOn(drawn, marcher)),
                ),
                ...(complete[0] ? drawMarcher(complete[0]).svgPages : []),
            ];
        },
    };
};

/**
 * Every chart at once, for previews and small shows: one array of SVGs per marcher (individual
 * charts) or a single one (the main chart), aligned with `marchers`. An export draws them one
 * marcher at a time (`prepareDrillCharts`).
 */
export const generateDrillChartExportSVGs = async (
    args: DrillChartArgs,
): Promise<{ SVGs: string[][]; coords: string[][] }> => {
    const charts = await prepareDrillCharts(args);
    const drawn = Array.from({ length: charts.count }, (_, index) =>
        charts.draw(index),
    );
    return {
        SVGs: drawn.map(({ svgPages }) => svgPages),
        // The main chart's (empty) coordinates are listed per marcher too
        coords: args.individualCharts
            ? drawn.map(({ coords }) => coords)
            : args.marchers.map(() => drawn[0]!.coords),
    };
};

export async function getFieldPropertiesImage(): Promise<Uint8Array | null> {
    const result = await db.query.field_properties.findFirst({
        columns: { image: true },
    });
    return result?.image ?? null;
}
export const OPENMARCH_FIELD_IMAGE_PLACEHOLDER =
    "OPENMARCH_FIELD_IMAGE_PLACEHOLDER";

/** The image type from its first bytes; PNG unless it's a JPEG, GIF or WebP */
const imageMimeType = (bytes: Uint8Array): string => {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
        return "image/gif";
    if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42)
        return "image/webp";
    return "image/png";
};

/**
 * The show's field image for a drill chart: a data URL and its natural size, once it has
 * loaded. Undefined when the show has no image; size 0 when the browser can't decode it.
 */
export const getFieldImageForExport = async (): Promise<
    DrillChartFieldImage | undefined
> => {
    const bytes = await getFieldPropertiesImage();
    if (bytes === null) return;
    const base64 = btoa(
        Array.from(bytes)
            .map((byte) => String.fromCharCode(byte))
            .join(""),
    );
    const href = `data:${imageMimeType(bytes)};base64,${base64}`;
    const img = new Image();
    img.src = href;
    try {
        await img.decode();
    } catch (error) {
        // Still embed it, as before: the PDF export may be able to draw what the browser can't
        console.error("Couldn't decode the field image for export", error);
        return { href, width: 0, height: 0 };
    }
    return { href, width: img.naturalWidth, height: img.naturalHeight };
};
