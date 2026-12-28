import type { FieldProperties } from "@openmarch/core";
import type Marcher from "@/global/classes/Marcher";
import type Page from "@/global/classes/Page";
import { measureRangeString } from "@/global/classes/Page";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import tolgee from "@/global/singletons/Tolgee";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import { getSectionObjectByName } from "@/global/classes/Sections";
import {
    type PagePosition,
    type PagePositionMap,
    positionsForMarcherInPageOrder,
} from "./exportPagePositions";
import type {
    CoordinateSheet,
    CoordinateSheetHeaders,
    CoordinateSheetRow,
} from "./coordinateSheetPdf";
import { withoutDrawnArrows } from "./pdfTextLayout";

/** Whether the app has no such section, so no place for it in score order. */
const isUnknownSection = (name: string) =>
    getSectionObjectByName(name).name !== name;

/** How many page rows fit on one quarter sheet. */
export const QUARTER_ROWS = 28;

export interface CoordinateSheetOptions {
    quarterPages: boolean;
    terse: boolean;
    includeMeasures: boolean;
    useXY: boolean;
    roundingDenominator: number;
}

type TFunction = (typeof tolgee)["t"];

function chunkArray<T>(arr: T[], size: number): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
        result.push(arr.slice(i, i + size));
    }
    return result;
}

/**
 * Format measure as X-X (e.g. 12-14), max 11 chars.
 * Discards the counts: "1(3) - 3(2)" is "1-3", "1 - 5(2)" is "1-5".
 */
export function compactMeasureFormat(measureStr: string): string {
    const [first, last] = measureStr.replace(/\(\d+\)/g, "").split(" - ");
    if (last === undefined || last === first) return first!;
    return `${first}-${last}`.slice(0, 11);
}

/**
 * The marchers that get coordinate sheets, named and sorted for the export: performers, from the
 * marchers query, as items (props and equipment) have no sheet. An unnamed marcher is called by its section and the
 * number in its drill number; sorted in score order by section, then by drill number.
 */
export function coordinateSheetMarchers(
    marchers: readonly Marcher[],
): (Marcher & { name: string })[] {
    return marchers
        .map((marcher) => ({
            ...marcher,
            // An unnamed marcher: its section (in the app's language when built in) and the
            // numeric part of its drill number
            name:
                marcher.name ||
                tolgee.t("coordinateSheet.unnamedMarcherName", {
                    section: sectionDisplayName(marcher.section, tolgee.t),
                    number:
                        marcher.drill_number.match(/\d+/)?.[0] ||
                        String(marcher.drill_order),
                }),
        }))
        .sort(
            (a, b) =>
                // Score order: woodwinds, brass, battery, guard, front ensemble.
                // Sections the app doesn't know come last, by name
                Number(isUnknownSection(a.section)) -
                    Number(isUnknownSection(b.section)) ||
                getSectionObjectByName(a.section).compareTo(
                    getSectionObjectByName(b.section),
                ) ||
                (a.section || "").localeCompare(b.section || "") ||
                a.drill_number.localeCompare(b.drill_number, undefined, {
                    numeric: true,
                }),
        );
}

/** The table's column headings, in the app's language. */
export function coordinateSheetHeaders(
    {
        quarterPages,
        useXY,
    }: Pick<CoordinateSheetOptions, "quarterPages" | "useXY">,
    t: TFunction,
): CoordinateSheetHeaders {
    return {
        page: quarterPages
            ? t("coordinateSheet.quarterPageAbbreviation")
            : t("coordinateSheet.pageAbbreviation"),
        counts: t("coordinateSheet.countAbbreviation"),
        measures: t("exportCoordinates.measuresHeader"),
        x: useXY
            ? t("coordinateSheet.xHeader")
            : t("exportCoordinates.sideToSideHeader"),
        y: useXY
            ? t("coordinateSheet.yHeader")
            : t("exportCoordinates.frontToBackHeader"),
    };
}

/**
 * A sheet's rows, one per page the marcher has a position on, in the order given. Quarter sheets
 * write measures short ("12-14").
 */
export function coordinateSheetRows({
    marcherPages,
    pages,
    fieldProperties,
    options,
}: {
    marcherPages: PagePosition[];
    pages: Page[];
    fieldProperties: FieldProperties;
    options: CoordinateSheetOptions;
}): CoordinateSheetRow[] {
    if (!ReadableCoords.getFieldProperties())
        ReadableCoords.setFieldProperties(fieldProperties);
    const pagesById = new Map(pages.map((page) => [page.id, page]));
    return marcherPages.flatMap((marcherPage) => {
        const page = pagesById.get(marcherPage.page_id);
        if (!page) return [];
        const coords = new ReadableCoords({
            x: marcherPage.x,
            y: marcherPage.y,
            roundingDenominator: options.roundingDenominator,
        });
        const measures = measureRangeString(page);
        return [
            {
                page: page.name,
                counts: String(page.counts),
                measures: options.quarterPages
                    ? compactMeasureFormat(measures)
                    : measures,
                x: options.terse
                    ? coords.toTerseStringX()
                    : coords.toVerboseStringX(),
                y: options.terse
                    ? coords.toTerseStringY()
                    : coords.toVerboseStringY(),
            },
        ];
    });
}

/**
 * The coordinate sheets to print: one per marcher, or one per quarter-sheet chunk of 28 pages.
 *
 * `positions` is where the marchers stand on each page: the resolver sampled at each page's end
 * beat (docs/timeline/phases/07-page-parity.md P7.7). Rows are sorted by page order.
 *
 * @param marchers - already named and sorted for the export (`coordinateSheetMarchers`)
 * @param t - translates the fallback section name and render errors
 */
export function buildCoordinateSheets({
    marchers,
    pages,
    positions,
    fieldProperties,
    options,
    t,
}: {
    marchers: readonly (Marcher & { name: string })[];
    pages: Page[];
    positions: Pick<PagePositionMap, "marcherPagesByMarcher">;
    fieldProperties: FieldProperties;
    options: CoordinateSheetOptions;
    t: TFunction;
}): CoordinateSheet[] {
    const section = (marcher: Marcher) =>
        marcher.section || t("exportCoordinates.unsortedSection");
    const positionsFor = (marcher: Marcher): PagePosition[] =>
        positionsForMarcherInPageOrder(positions, marcher.id, pages);
    const sheetFor = (
        marcher: Marcher & { name: string },
        label: string,
        marcherPages: PagePosition[],
    ): CoordinateSheet => {
        const base = {
            drillNumber: marcher.drill_number,
            name: marcher.name,
            section: section(marcher),
            label,
        };
        try {
            const rows = coordinateSheetRows({
                marcherPages,
                pages,
                fieldProperties,
                options,
            });
            return rows.length > 0
                ? { ...base, rows }
                : {
                      ...base,
                      rows,
                      message: `${t("exportCoordinates.errorTitle")}: ${t("exportCoordinates.noMarcherPages")}`,
                  };
        } catch (error) {
            console.error(
                `Error making the coordinate sheet for ${marcher.drill_number}:`,
                error,
            );
            return {
                ...base,
                rows: [],
                message: `${t("exportCoordinates.errorRendering", { drillNumber: marcher.drill_number })}: ${error instanceof Error ? error.message : t("exportCoordinates.unknownError")}`,
            };
        }
    };

    if (!options.quarterPages)
        return marchers.map((marcher) =>
            sheetFor(
                marcher,
                sectionDisplayName(marcher.section, t),
                positionsFor(marcher),
            ),
        );

    // Quarter sheets for each marcher, 28 pages to a sheet
    return marchers.flatMap((marcher) =>
        chunkArray(positionsFor(marcher), QUARTER_ROWS).map((chunk, i) =>
            sheetFor(
                marcher,
                t("coordinateSheet.page", { page: i + 1 }),
                chunk,
            ),
        ),
    );
}

/** Every piece of text the sheets print that needs a font, to find which. */
export function coordinateSheetTexts(
    sheets: CoordinateSheet[],
    headers: CoordinateSheetHeaders,
    showName: string,
): string[] {
    return [
        showName,
        ...Object.values(headers),
        ...sheets.flatMap((sheet) => [
            sheet.drillNumber,
            sheet.name,
            sheet.label,
            sheet.message ?? "",
            ...sheet.rows.flatMap((row) => Object.values(row)),
        ]),
    ].map(withoutDrawnArrows);
}
