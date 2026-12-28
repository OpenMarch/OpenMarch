import {
    generateMarchers,
    generateTimingObjects,
} from "@/__mocks__/generators";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { describe, expect, it } from "vitest";
import {
    generateDrillChartExportSVGs,
    prepareDrillCharts,
    OPENMARCH_FIELD_IMAGE_PLACEHOLDER,
} from "../svg-generator";
import { pagePositionMapFromRows } from "../exportPagePositions";
import { generatePagePositions } from "../../__test__/pagePositions";
import { seedObj } from "@/test/base";
import type { MarcherAppearancesByPageId } from "../exportAppearances";
import { pageEndBeat } from "@/timeline/pageEndBeat";

describe("svgGenerator", () => {
    describe("generateDrillChartExportSVGs - should generate SVGs for each page", () => {
        it.for(seedObj)("seed: $seed", async ({ seed }) => {
            const marchers = generateMarchers({ numberOfMarchers: 100, seed });
            const timingObjects = generateTimingObjects({
                numberOfBeats: 64,
                seed,
            });
            const positions = generatePagePositions({
                marchers,
                pages: timingObjects.pages,
                fieldProperties:
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
                seed,
            });

            const marcherPagesMap = pagePositionMapFromRows(positions);

            const output = await generateDrillChartExportSVGs({
                marchers,
                marcherPagesMap,
                sortedPages: timingObjects.pages,
                fieldProperties:
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
                sectionAppearances: [],
                backgroundImage: undefined,
                gridLines: true,
                halfLines: true,
                individualCharts: false,
            });

            const pagesLength = timingObjects.pages.length;
            expect(output.SVGs, "Should only have one array").toHaveLength(1);
            expect(output.SVGs.flat()).toHaveLength(pagesLength);
            expect(output.coords[0]).toHaveLength(pagesLength);
            for (const coord of output.coords[0]) {
                expect(
                    coord,
                    "expect each coordinate to be an empty string",
                ).toEqual("");
            }
        });
    });
    describe("generateDrillChartExportSVGs - should generate individual SVGs for each page", () => {
        it.for(seedObj)("seed: $seed", async ({ seed }) => {
            const marchers = generateMarchers({ numberOfMarchers: 16, seed });
            const timingObjects = generateTimingObjects({
                numberOfBeats: 16,
                seed,
            });
            const positions = generatePagePositions({
                marchers,
                pages: timingObjects.pages,
                fieldProperties:
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
                seed,
            });

            const marcherPagesMap = pagePositionMapFromRows(positions);

            const output = await generateDrillChartExportSVGs({
                marchers,
                marcherPagesMap,
                sortedPages: timingObjects.pages,
                fieldProperties:
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
                sectionAppearances: [],
                backgroundImage: undefined,
                gridLines: true,
                halfLines: true,
                individualCharts: true,
            });

            const expectedLength = timingObjects.pages.length * marchers.length;
            expect(output.coords).toBeDefined();
            expect(
                output.coords,
                "Should have one array for each marcher",
            ).toHaveLength(marchers.length);
            expect(output.coords!.flat()).toHaveLength(expectedLength);
            expect(
                output.SVGs,
                "Should have one array for each marcher",
            ).toHaveLength(marchers.length);
            expect(output.SVGs.flat()).toHaveLength(expectedLength);
        });
    });

    describe("generateDrillChartExportSVGs - missing marcher page mapping", () => {
        it("renders field-only SVG when a page has no marcher pages", async () => {
            const marchers = generateMarchers({ numberOfMarchers: 2, seed: 1 });
            const timingObjects = generateTimingObjects({
                numberOfBeats: 8,
                seed: 1,
            });
            const [pageWithCoords, pageWithoutCoords] = timingObjects.pages;
            const fieldProperties =
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
            const positions = generatePagePositions({
                marchers,
                pages: [pageWithCoords],
                fieldProperties,
                seed: 1,
            });
            const marcherPagesMap = pagePositionMapFromRows(positions);

            const output = await generateDrillChartExportSVGs({
                marchers,
                marcherPagesMap,
                sortedPages: [pageWithCoords, pageWithoutCoords],
                fieldProperties,
                sectionAppearances: [],
                backgroundImage: undefined,
                gridLines: false,
                halfLines: false,
                individualCharts: false,
            });

            expect(output.SVGs).toHaveLength(1);
            expect(output.SVGs[0]).toHaveLength(2);
            for (const svg of output.SVGs[0]) {
                expect(svg).toContain("<svg");
            }
        });
    });

    describe("generateDrillChartExportSVGs - applies tag appearances", () => {
        it("renders tag fill color in exported SVG", async () => {
            const marchers = generateMarchers({ numberOfMarchers: 1, seed: 3 });
            const timingObjects = generateTimingObjects({
                numberOfBeats: 8,
                seed: 3,
            });
            const page = timingObjects.pages[0];
            const fieldProperties =
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
            const positions = generatePagePositions({
                marchers,
                pages: timingObjects.pages,
                fieldProperties,
                seed: 3,
            });
            const marcherPagesMap = pagePositionMapFromRows(positions);
            const tagFill = { r: 200, g: 50, b: 75, a: 1 };
            const marcherAppearancesByPageId: MarcherAppearancesByPageId =
                new Map([
                    [
                        page.id,
                        {
                            [marchers[0].id]: [
                                {
                                    fill_color: tagFill,
                                    outline_color: null,
                                    visible: true,
                                    label_visible: true,
                                    shape_type: "square",
                                },
                                {
                                    fill_color:
                                        fieldProperties.theme.defaultMarcher
                                            .fill,
                                    outline_color:
                                        fieldProperties.theme.defaultMarcher
                                            .outline,
                                    visible: true,
                                    label_visible: true,
                                    shape_type: fieldProperties.theme.shapeType,
                                },
                            ],
                        },
                    ],
                ]);

            const output = await generateDrillChartExportSVGs({
                marchers,
                marcherPagesMap,
                sortedPages: [page],
                fieldProperties,
                sectionAppearances: [],
                marcherAppearancesByPageId,
                backgroundImage: undefined,
                gridLines: false,
                halfLines: false,
                individualCharts: false,
            });

            const svg = output.SVGs[0][0];
            expect(svg).toContain("rgb(200,50,75)");
        });
    });

    describe("generateDrillChartExportSVGs - Visible cues (fork #1245)", () => {
        it("leaves out who's off the field at each page's end, on every chart", async () => {
            const marchers = generateMarchers({ numberOfMarchers: 2, seed: 4 });
            const timingObjects = generateTimingObjects({
                numberOfBeats: 16,
                seed: 4,
            });
            const pages = timingObjects.pages.slice(0, 2);
            const fieldProperties =
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
            const marcherPagesMap = pagePositionMapFromRows(
                generatePagePositions({
                    marchers,
                    pages,
                    fieldProperties,
                    seed: 4,
                }),
            );
            const [shown, off] = marchers;
            // Off from the second page's end on
            const secondEnd = pageEndBeat(pages[1]!);
            const seen: number[] = [];
            const offFieldAt = (id: number, beat: number) => {
                seen.push(beat);
                return id === off!.id && beat >= secondEnd;
            };
            const args = {
                marchers,
                marcherPagesMap,
                sortedPages: pages,
                fieldProperties,
                sectionAppearances: [],
                gridLines: false,
                halfLines: false,
                offFieldAt,
            };
            const dotOf = (id: number) => `data-marcher-id="${id}"`;

            const overview = await generateDrillChartExportSVGs({
                ...args,
                individualCharts: false,
            });
            expect(overview.SVGs[0]![0]).toContain(dotOf(off!.id));
            expect(overview.SVGs[0]![1]).toContain(dotOf(shown!.id));
            expect(overview.SVGs[0]![1]).not.toContain(dotOf(off!.id));
            expect(overview.SVGs[0]![1]).not.toContain(
                `>${off!.drill_number}<`,
            );
            expect(new Set(seen)).toEqual(
                new Set(pages.map((page) => pageEndBeat(page))),
            );

            // The off performer still gets every page of their own chart, with their coordinates
            const individual = await generateDrillChartExportSVGs({
                ...args,
                individualCharts: true,
            });
            const offIndex = marchers.indexOf(off!);
            expect(individual.SVGs[offIndex]).toHaveLength(2);
            expect(individual.coords[offIndex]).toHaveLength(2);
            expect(individual.SVGs[offIndex]![1]).not.toContain(dotOf(off!.id));
        });
    });
});

describe("generateDrillChartExportSVGs - field image", () => {
    const image = {
        href: "data:image/png;base64,AAAA",
        width: 400,
        height: 200,
    };
    const render = async (useImagePlaceholder?: boolean) => {
        const marchers = generateMarchers({ numberOfMarchers: 2, seed: 4 });
        const { pages } = generateTimingObjects({ numberOfBeats: 8, seed: 4 });
        const fieldProperties =
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
        const marcherPagesMap = pagePositionMapFromRows(
            generatePagePositions({
                marchers,
                pages,
                fieldProperties,
                seed: 4,
            }),
        );
        const output = await generateDrillChartExportSVGs({
            marchers,
            marcherPagesMap,
            sortedPages: pages,
            fieldProperties,
            backgroundImage: image,
            individualCharts: false,
            useImagePlaceholder,
        });
        return output.SVGs[0]![0]!;
    };

    it("writes the placeholder the PDF export fills in", async () => {
        const svg = await render();
        expect(svg).toContain(
            `xlink:href="${OPENMARCH_FIELD_IMAGE_PLACEHOLDER}"`,
        );
        expect(svg).not.toContain(image.href);
    });

    it("embeds the image itself for previews", async () => {
        const svg = await render(false);
        expect(svg).toContain(`xlink:href="${image.href}"`);
    });
});

describe("prepareDrillCharts - one marcher at a time", () => {
    const setup = () => {
        const marchers = generateMarchers({ numberOfMarchers: 6, seed: 7 });
        const { pages } = generateTimingObjects({ numberOfBeats: 32, seed: 7 });
        const fieldProperties =
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
        const rows = generatePagePositions({
            marchers,
            pages,
            fieldProperties,
            seed: 7,
        });
        return { marchers, pages, fieldProperties, rows };
    };

    it("draws each marcher's charts in any order, the same as all at once", async () => {
        const { marchers, pages, fieldProperties, rows } = setup();
        const args = {
            marchers,
            sortedPages: pages,
            fieldProperties,
            marcherPagesMap: pagePositionMapFromRows(rows),
            individualCharts: true,
        };
        const all = await generateDrillChartExportSVGs(args);
        const charts = await prepareDrillCharts(args);
        expect(charts.count).toBe(6);
        for (const index of [5, 0, 3, 0])
            expect(charts.draw(index)).toEqual({
                svgPages: all.SVGs[index],
                coords: all.coords[index],
            });
    });

    it("says which marchers have no position on some page, and draws nothing for them", async () => {
        const { marchers, pages, fieldProperties, rows } = setup();
        const gone = marchers[2]!.id;
        const charts = await prepareDrillCharts({
            marchers,
            sortedPages: pages,
            fieldProperties,
            marcherPagesMap: pagePositionMapFromRows(
                rows.filter(
                    (row) =>
                        row.marcher_id !== gone || row.page_id !== pages[1]!.id,
                ),
            ),
            individualCharts: true,
        });
        expect(marchers.map((_, i) => charts.isComplete(i))).toEqual([
            true,
            true,
            false,
            true,
            true,
            true,
        ]);
        expect(charts.draw(2)).toEqual({ svgPages: [], coords: [] });
    });
});
