import { expect, it } from "vitest";
import {
    generateMarchers,
    generateTimingObjects,
} from "@/__mocks__/generators";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    PIT_PRESET_SIZES,
    pitPreset,
    pitPresetOnCanvas,
} from "@/view3d/core/pit/presets";
import { generateDrillChartExportSVGs } from "../svg-generator";
import { pagePositionMapFromRows } from "../exportPagePositions";

// The app's own front ensemble presets stand farther from the field than a chart's least edge.
const FIELDS = Object.values(FieldPropertiesTemplates);

/** The overview's charts, with the preset's performers at their spots `from` a page on */
const draw = async (
    field: (typeof FIELDS)[number],
    size: (typeof PIT_PRESET_SIZES)[number] | null,
    { from = 0, only }: { from?: number; only?: number } = {},
) => {
    const homes: (readonly [number, number])[] = size
        ? pitPresetOnCanvas(pitPreset(size), field).performers.map(
              (p) => [p.home[0], p.home[1]] as const,
          )
        : [[100, 100]];
    const marchers = generateMarchers({
        numberOfMarchers: homes.length,
        seed: 1,
    });
    const { pages } = generateTimingObjects({ numberOfBeats: 16, seed: 1 });
    const { SVGs } = await generateDrillChartExportSVGs({
        marchers,
        marcherPagesMap: pagePositionMapFromRows(
            pages.flatMap((page, pageIndex) =>
                marchers.map((marcher, i) => ({
                    marcher_id: marcher.id,
                    page_id: page.id,
                    x: pageIndex < from ? 100 : homes[i]![0],
                    y: pageIndex < from ? 100 : homes[i]![1],
                })),
            ) as never,
        ),
        sortedPages: pages,
        fieldProperties: field,
        sectionAppearances: [],
        backgroundImage: undefined,
        individualCharts: false,
        onlyPageId: only === undefined ? undefined : pages[only]!.id,
    });
    return { SVGs, homes, marchers };
};

it.each(
    FIELDS.flatMap((field) =>
        [null, ...PIT_PRESET_SIZES].map(
            (size) => [field.name, size ?? "no", field, size] as const,
        ),
    ),
)(
    "a %s chart shows everyone with %s pit preset",
    async (_n, _s, field, size) => {
        const { SVGs, homes, marchers } = await draw(field, size);
        const svg = SVGs[0]![0]!;
        // Everyone is written to the chart...
        for (const { drill_number } of marchers)
            expect(svg).toContain(`>${drill_number}<`);
        // ...and inside the part of it that shows
        const [left, top, width, height] = svg
            .match(/viewBox="([^"]+)"/)![1]!
            .split(" ")
            .map(Number) as [number, number, number, number];
        const cutOff = homes.filter(
            ([x, y]) =>
                x < left || x > left + width || y < top || y > top + height,
        );
        expect(`${cutOff.length} of ${homes.length} cut off`).toBe(
            `0 of ${homes.length} cut off`,
        );
    },
);

it("draws one page alone just as the whole export does", async () => {
    const field =
        FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
    // On the field on the first page, in front of it from the second
    const all = (await draw(field, "medium", { from: 1 })).SVGs[0]!;
    expect(all.length).toBeGreaterThan(1);
    const alone = (await draw(field, "medium", { from: 1, only: 0 })).SVGs[0]!;
    expect(alone).toEqual([all[0]]);
});
