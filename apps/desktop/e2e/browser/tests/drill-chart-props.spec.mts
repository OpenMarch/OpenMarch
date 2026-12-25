import fs from "node:fs";
import { FieldProperties } from "@openmarch/core";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { seedShowSql } from "../seed.mjs";
import { waitForField } from "../app.mjs";

/**
 * Props on the drill charts (#1589): each page's chart draws a prop's Outline at its size, shape
 * and turn, as the field and the video do. The harness writes each chart's SVG pages (the PDF's
 * input) to the test's output folder; these read the props' polygons there.
 */

/** Field units per meter, as `PIXELS_PER_METER` (`src/items/itemOutlines.ts`). */
const PIXELS_PER_METER = 0.5 / 0.0254;

/** When every seeded prop was made: their settings are saved under it (`propViewKey`). */
const MADE_AT = "2026-01-02 03:04:05";

// Red 4 × 2 m risers on the field from the start of the show:
// - 10 at (700, 500) faces front, wide across the field, named "Riser" with its name shown
// - 11 at (1000, 300) turns to side 2 on beat 3, long down the field
// - 12 at (1300, 500) is hidden in the Props panel
const prop = (id: number, x: number, y: number) => [
    `INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y, type, name) VALUES (${id}, 'Prop', 'PROP', ${id}, ${x}, ${y}, 'item', ${id === 10 ? "'Riser'" : "''"})`,
    `INSERT INTO items (id, marcher_id, kind, surface_type, color, created_at) VALUES (${id}, ${id}, 'prop', 'floor', 'rgba(255, 0, 0, 1)', '${MADE_AT}')`,
    `INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (${id}, 0, 'rectangle', 4, 2)`,
];

test.use({
    seedSql: [
        ...seedShowSql({
            beats: 16,
            measureStarts: [1, 5, 9, 13],
            pageStarts: [1],
            marchers: [1, 2].map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [
                [
                    [1, 400, 300],
                    [2, 400, 500],
                ],
                [[1, 600, 300]],
            ],
        }),
        ...prop(10, 700, 500),
        ...prop(11, 1000, 300),
        ...prop(12, 1300, 500),
        `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition)
         VALUES (900, 'facing', 3, 'builtin:facing.angle', '{"degrees":90}', NULL, NULL)`,
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 11)",
    ],
    uiSettings: {
        propNameOverrides: { [`10@${MADE_AT}`]: true },
        hiddenPropIds: { [`12@${MADE_AT}`]: true },
    },
});

async function exportDrillCharts(page: Page, { performers = false } = {}) {
    await page.getByRole("tab", { name: "File" }).click();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("tab", { name: "Drill Charts" }).click();
    if (performers)
        await page
            .getByRole("dialog")
            .getByRole("radio", { name: "Performers" })
            .click();
    const exportButton = page
        .getByRole("dialog")
        .getByRole("button", { name: "Export", exact: true });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();
    await expect(page.getByText("Drill charts exported as PDF")).toBeVisible({
        timeout: 60_000,
    });
}

/** The exported overview chart's SVG for page `index`. */
function overviewChart(show: Show, index: number) {
    const folder = path.join(
        path.dirname(show.videoExportPath),
        "exported-drill-charts",
    );
    const file = fs
        .readdirSync(folder)
        .find((name) => name === `MAIN-${String(index).padStart(2, "0")}.svg`);
    expect(file, `overview chart ${index} written`).toBeDefined();
    return fs.readFileSync(path.join(folder, file!), "utf8");
}

/** Prop `id`'s polygon on `svg`: its size across and down the field, and its fill. */
function propShape(svg: string, id: number) {
    const group = svg.match(
        new RegExp(`<g data-prop-id="${id}">(.*?)</g>`, "s"),
    )?.[1];
    if (!group) return null;
    const polygon = group.match(/<polygon points="([^"]+)"([^>]*)>/)!;
    const points = polygon[1]!
        .trim()
        .split(/\s+/)
        .map((pair) => pair.split(",").map(Number) as [number, number]);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return {
        width: Math.max(...xs) - Math.min(...xs),
        depth: Math.max(...ys) - Math.min(...ys),
        center: {
            x: (Math.max(...xs) + Math.min(...xs)) / 2,
            y: (Math.max(...ys) + Math.min(...ys)) / 2,
        },
        attributes: polygon[2]!,
        group,
    };
}

test("draws each prop at its size and turn on the drill charts", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await exportDrillCharts(page);

    // The last page's chart: after 11's turn on beat 3
    const svg = overviewChart(show, 1);
    const front = propShape(svg, 10);
    expect(front, "10 is drawn").not.toBeNull();
    expect(front!.width, "10 is 4 m across").toBeCloseTo(
        4 * PIXELS_PER_METER,
        0,
    );
    expect(front!.depth, "10 is 2 m deep").toBeCloseTo(2 * PIXELS_PER_METER, 0);
    expect(front!.center).toEqual({ x: 700, y: 500 });
    expect(front!.attributes, "10 is filled in its red").toContain(
        'fill="rgb(255,0,0)"',
    );
    expect(front!.group, "10's name is drawn").toContain(">Riser<");

    const turned = propShape(svg, 11);
    expect(turned!.width, "11 has turned: 2 m across").toBeCloseTo(
        2 * PIXELS_PER_METER,
        0,
    );
    expect(turned!.depth, "11 has turned: 4 m down the field").toBeCloseTo(
        4 * PIXELS_PER_METER,
        0,
    );
    expect(turned!.group, "11's name isn't shown").not.toContain("<text");

    expect(propShape(svg, 12), "12 is hidden in the Props panel").toBeNull();
});

test("turns the props with the field on charts seen from the performers' side", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await exportDrillCharts(page, { performers: true });

    const [row] = await show.query<{ json_data: string }>(
        "SELECT json_data FROM field_properties",
    );
    const field = new FieldProperties(JSON.parse(row.json_data));
    const svg = overviewChart(show, 1);
    // Turned half a turn about the field's center: each prop stands opposite, keeping its shape
    const front = propShape(svg, 10);
    expect(front!.center.x).toBeCloseTo(field.width - 700, 3);
    expect(front!.center.y).toBeCloseTo(field.height - 500, 3);
    expect(front!.width, "10 is still 4 m across").toBeCloseTo(
        4 * PIXELS_PER_METER,
        0,
    );
    const turned = propShape(svg, 11);
    expect(turned!.center.x).toBeCloseTo(field.width - 1000, 3);
    expect(turned!.depth, "11 is still long down the field").toBeCloseTo(
        4 * PIXELS_PER_METER,
        0,
    );
});
