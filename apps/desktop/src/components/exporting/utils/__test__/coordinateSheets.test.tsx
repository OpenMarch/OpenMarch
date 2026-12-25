/* eslint-disable no-control-regex */
import ReactDOMServer from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import {
    generateMarchers,
    generateTimingObjects,
} from "@/__mocks__/generators";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type Marcher from "@/global/classes/Marcher";
import tolgee from "@/global/singletons/Tolgee";
import {
    StaticMarcherCoordinateSheet,
    StaticQuarterMarcherSheet,
} from "../../MarcherCoordinateSheet";
import {
    buildCoordinateSheets,
    coordinateSheetHeaders,
    coordinateSheetMarchers,
    type CoordinateSheetOptions,
} from "../coordinateSheets";
import type { CoordinateSheetRow } from "../coordinateSheetPdf";
import {
    pagePositionMapFromRows,
    type PagePosition,
} from "../exportPagePositions";
import { generatePagePositions } from "../../__test__/pagePositions";

/**
 * docs/timeline/phases/07-page-parity.md P7.7. The guard compares `buildCoordinateSheets` with
 * the sheet rendering that `ExportCoordinatesModal` did inline before P7.7 (copied below as
 * `legacySheets`), so the sheets render as they always did.
 */

const fieldProperties =
    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const t = tolgee.t;

const show = (seed: number) => {
    const marchers = generateMarchers({ numberOfMarchers: 6, seed }).map(
        (m) => ({ ...m, name: m.name || m.drill_number }),
    ) as (Marcher & { name: string })[];
    // Enough pages that one marcher needs two quarter sheets (28 rows each)
    const { pages } = generateTimingObjects({ numberOfBeats: 600, seed });
    const positions = generatePagePositions({
        marchers,
        pages,
        fieldProperties,
        seed,
    });
    return { marchers, pages, positions };
};

/** The pre-P7.7 inline rendering from `ExportCoordinatesModal`'s sheet export. */
function legacySheets({
    marchers,
    pages,
    positions,
    options,
}: ReturnType<typeof show> & { options: CoordinateSheetOptions }) {
    const map = pagePositionMapFromRows(positions);
    const { quarterPages, terse, includeMeasures, useXY, roundingDenominator } =
        options;
    const pageOrderById: Record<number, number> = {};
    pages.forEach((page) => {
        pageOrderById[page.id] = page.order;
    });
    if (quarterPages) {
        return marchers.flatMap((marcher) => {
            const rows = Object.entries(map.marcherPagesByMarcher[marcher.id])
                .sort(
                    ([pageIdA], [pageIdB]) =>
                        (pageOrderById[Number(pageIdA)] ?? 0) -
                        (pageOrderById[Number(pageIdB)] ?? 0),
                )
                .map(([, mp]) => mp);
            const chunks: PagePosition[][] = [];
            for (let i = 0; i < rows.length; i += 28)
                chunks.push(rows.slice(i, i + 28));
            return chunks.map((rowChunk, chunkIdx) => ({
                name: marcher.name,
                drillNumber: marcher.drill_number,
                section:
                    marcher.section || t("exportCoordinates.unsortedSection"),
                renderedPage: ReactDOMServer.renderToString(
                    <StaticQuarterMarcherSheet
                        marcher={marcher}
                        pages={pages}
                        marcherPages={rowChunk}
                        fieldProperties={fieldProperties}
                        roundingDenominator={roundingDenominator}
                        terse={terse}
                        quarterPageNumber={chunkIdx + 1}
                        useXY={useXY}
                        includeMeasures={includeMeasures}
                    />,
                )
                    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
                    .replace(/\s+/g, " ")
                    .trim(),
            }));
        });
    }
    return marchers.map((marcher) => {
        const rows = Object.values(
            map.marcherPagesByMarcher[marcher.id] ?? {},
        ).sort((a, b) => {
            const pageA = pages.find((p) => p.id === a.page_id);
            const pageB = pages.find((p) => p.id === b.page_id);
            return (pageA?.order ?? 0) - (pageB?.order ?? 0);
        });
        return {
            name: marcher.name,
            drillNumber: marcher.drill_number,
            section: marcher.section || t("exportCoordinates.unsortedSection"),
            renderedPage: ReactDOMServer.renderToString(
                <StaticMarcherCoordinateSheet
                    marcher={marcher}
                    pages={pages}
                    marcherPages={rows}
                    fieldProperties={fieldProperties}
                    includeMeasures={includeMeasures}
                    terse={terse}
                    useXY={useXY}
                    roundingDenominator={roundingDenominator}
                />,
            ),
        };
    });
}

const columnsOf = (options: CoordinateSheetOptions) =>
    [
        "page",
        "counts",
        ...(options.includeMeasures ? ["measures"] : []),
        "x",
        "y",
    ] as (keyof CoordinateSheetRow)[];

/** Text inside an HTML fragment, as it reads. */
const plain = (html: string) =>
    html
        .replace(/<[^>]*>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")
        .trim();

const htmlText = (html: string, testId: string) =>
    plain(
        html.match(
            new RegExp(`data-testid="${testId}"[^>]*>([\\s\\S]*?)</h4>`),
        )![1]!,
    );

const htmlHeadings = (html: string) =>
    [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(([, cell]) =>
        plain(cell!),
    );

const htmlRows = (html: string) =>
    [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
        .map(([, row]) =>
            [...row!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) =>
                plain(cell!),
            ),
        )
        .filter((cells) => cells.length > 0);

const optionSets: CoordinateSheetOptions[] = [
    {
        quarterPages: false,
        terse: false,
        includeMeasures: true,
        useXY: false,
        roundingDenominator: 4,
    },
    {
        quarterPages: true,
        terse: true,
        includeMeasures: false,
        useXY: true,
        roundingDenominator: 10,
    },
];

describe("buildCoordinateSheets", () => {
    beforeAll(async () => {
        await tolgee.run();
    });

    describe("prints what the HTML sheets showed", () => {
        it.each(optionSets)(
            "matches the pre-P7.7 rendering (quarterPages: $quarterPages)",
            (options) => {
                const data = show(7);
                const expected = legacySheets({ ...data, options });

                const actual = buildCoordinateSheets({
                    marchers: data.marchers,
                    pages: data.pages,
                    positions: pagePositionMapFromRows(data.positions),
                    fieldProperties,
                    options,
                    t,
                });

                expect(expected.length).toBeGreaterThan(
                    data.marchers.length - 1,
                );
                expect(actual).toHaveLength(expected.length);
                actual.forEach((sheet, i) => {
                    const legacy = expected[i]!;
                    expect(sheet.drillNumber).toBe(legacy.drillNumber);
                    expect(sheet.name).toBe(legacy.name);
                    expect(sheet.section).toBe(legacy.section);
                    expect(sheet.label).toBe(
                        htmlText(
                            legacy.renderedPage,
                            options.quarterPages
                                ? "quarter-page-number"
                                : "marcher-section",
                        ),
                    );
                    expect(sheet.rows.length).toBeGreaterThan(0);
                    expect(
                        sheet.rows.map((row) =>
                            columnsOf(options).map((column) => row[column]),
                        ),
                    ).toEqual(htmlRows(legacy.renderedPage));
                });
                expect(coordinateSheetHeaders(options, t)).toMatchObject(
                    Object.fromEntries(
                        columnsOf(options).map((column, i) => [
                            column,
                            htmlHeadings(expected[0]!.renderedPage)[i],
                        ]),
                    ),
                );
            },
        );

        it("splits a long show into quarter sheets of 28 rows", () => {
            const data = show(3);
            const sheets = buildCoordinateSheets({
                marchers: data.marchers,
                pages: data.pages,
                positions: pagePositionMapFromRows(data.positions),
                fieldProperties,
                options: { ...optionSets[1]!, quarterPages: true },
                t,
            });
            const perMarcher = Math.ceil(data.pages.length / 28);
            expect(perMarcher).toBeGreaterThan(1);
            expect(sheets).toHaveLength(data.marchers.length * perMarcher);
            expect(sheets[1]!.label).toBe("Page 2");
        });

        it("says why a sheet has no rows", () => {
            const data = show(4);
            const [sheet] = buildCoordinateSheets({
                marchers: data.marchers.slice(0, 1),
                pages: data.pages,
                positions: { marcherPagesByMarcher: {} },
                fieldProperties,
                options: optionSets[0]!,
                t,
            });
            expect(sheet!.rows).toEqual([]);
            expect(sheet!.message).toContain("No marcher pages");
        });
    });

    describe("positions", () => {
        it("shows the sampled position", () => {
            const data = show(5);
            const marcher = data.marchers[0]!;
            const page = [...data.pages].sort((a, b) => a.order - b.order)[1]!;
            const samples = data.positions.map((mp) => ({
                marcher_id: mp.marcher_id,
                page_id: mp.page_id,
                x: mp.x,
                y: mp.y,
            }));
            const moved = samples.find(
                (s) => s.marcher_id === marcher.id && s.page_id === page.id,
            )!;
            const render = () =>
                buildCoordinateSheets({
                    marchers: [marcher],
                    pages: data.pages,
                    positions: pagePositionMapFromRows(samples),
                    fieldProperties,
                    options: { ...optionSets[0]!, useXY: true },
                    t,
                })[0]!.rows;

            const before = render();
            moved.x += 8 * fieldProperties.pixelsPerStep;
            const after = render();

            expect(after).not.toEqual(before);
        });
    });
});

describe("coordinateSheetMarchers", () => {
    it("puts the sheets in score order, then by drill number", () => {
        const marcher = (section: string, drill_number: string) =>
            ({
                section,
                drill_number,
                drill_order: Number(drill_number.match(/\d+/)![0]),
                name: `${section} ${drill_number}`,
            }) as Marcher;
        const order = coordinateSheetMarchers([
            marcher("Color Guard", "G1"),
            marcher("Snare", "S1"),
            marcher("Tuba", "U1"),
            marcher("Trumpet", "T10"),
            marcher("Trumpet", "T2"),
            marcher("Alto Sax", "A1"),
            marcher("Flute", "F1"),
            marcher("Kazoo", "K1"),
            marcher("Banjo", "J1"),
        ]).map((m) => m.drill_number);
        expect(order.indexOf("F1")).toBeLessThan(order.indexOf("A1"));
        expect(order.indexOf("A1")).toBeLessThan(order.indexOf("T2"));
        expect(order.indexOf("T2")).toBeLessThan(order.indexOf("T10"));
        expect(order.indexOf("T10")).toBeLessThan(order.indexOf("U1"));
        expect(order.indexOf("U1")).toBeLessThan(order.indexOf("S1"));
        expect(order.indexOf("S1")).toBeLessThan(order.indexOf("G1"));
        // Sections the app doesn't know stay together, by name
        expect(order.slice(-2)).toEqual(["J1", "K1"]);
    });
});
