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
const field = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;

it.each([
    ["on the field (control)", null],
    ...PIT_PRESET_SIZES.map((size) => [`in the ${size} pit preset`, size]),
] as const)("a drill chart shows the performers %s", async (_name, size) => {
    const homes: (readonly [number, number])[] = size
        ? pitPresetOnCanvas(pitPreset(size as "small"), field).performers.map(
              (p) => [p.home[0], p.home[1]] as const,
          )
        : [[900, 500]];
    const marchers = generateMarchers({
        numberOfMarchers: homes.length,
        seed: 1,
    });
    const { pages } = generateTimingObjects({ numberOfBeats: 16, seed: 1 });
    const { SVGs } = await generateDrillChartExportSVGs({
        marchers,
        marcherPagesMap: pagePositionMapFromRows(
            pages.flatMap((page) =>
                marchers.map((marcher, i) => ({
                    marcher_id: marcher.id,
                    page_id: page.id,
                    x: homes[i]![0],
                    y: homes[i]![1],
                })),
            ) as never,
        ),
        sortedPages: pages,
        fieldProperties: field,
        sectionAppearances: [],
        backgroundImage: undefined,
        individualCharts: false,
    });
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
        ([x, y]) => x < left || x > left + width || y < top || y > top + height,
    );
    expect(`${cutOff.length} of ${homes.length} cut off`).toBe(
        `0 of ${homes.length} cut off`,
    );
});
