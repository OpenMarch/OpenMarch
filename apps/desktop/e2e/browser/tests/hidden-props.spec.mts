import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import { dragFrom, readField, waitForField, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

/**
 * Hiding a prop hides that prop (#1257). The choice is kept in this computer's settings, where a
 * prop's row id alone would also match other shows' props and the next one drawn after a delete.
 */

const prop = (
    id: number,
    name: string,
    x: number,
    madeAt = "2026-01-02 03:04:05",
) => [
    `INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y, type, name) VALUES (${id + 9}, 'Prop', 'PROP', ${id}, ${x}, 300, 'item', '${name}')`,
    `INSERT INTO items (id, marcher_id, kind, surface_type, created_at) VALUES (${id}, ${id + 9}, 'prop', 'floor', '${madeAt}')`,
    `INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (${id}, 0, 'rectangle', 4, 2)`,
];
const showWith = (...props: string[][]) => [
    ...seedShowSql({
        beats: 16,
        measureStarts: [1, 5, 9, 13],
        pageStarts: [1],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [[[1, 400, 200]], [[1, 400, 200]]],
    }),
    ...props.flat(),
];

/** Marcher ids of the props the field draws */
const drawn = (page: Page) =>
    page.evaluate(() =>
        (window.fieldTest!.items?.() ?? [])
            .map((item) => item.id)
            .sort((a, b) => a - b),
    );

test.describe("in one show", () => {
    test.use({ seedSql: showWith(prop(1, "Riser", 700)) });
    for (const hide of [false, true])
        test(`a prop drawn after deleting ${hide ? "a hidden prop" : "a prop (control)"} shows on the field`, async ({
            show,
        }) => {
            const { page } = show;
            await expect.poll(() => drawn(page)).toEqual([10]);
            await page.getByTestId("sidebar-props").click();
            if (hide) {
                await page
                    .getByRole("button", { name: "Hide on the field" })
                    .click();
                await expect.poll(() => drawn(page)).toEqual([]);
            }
            await page.getByRole("button", { name: "Delete prop" }).click();
            await expect
                .poll(() => show.query("SELECT id FROM items"))
                .toEqual([]);
            await page
                .getByRole("button", { name: "Rectangle", exact: true })
                .click();
            await waitForIdle(page);
            const { x, y } = await page.evaluate(() => {
                const box = document
                    .querySelector("canvas")!
                    .getBoundingClientRect();
                return {
                    x: box.x + box.width / 2,
                    y: box.y + box.height / 2,
                };
            });
            await dragFrom(page, { x, y }, { x: 120, y: 60 });
            await expect
                .poll(() => show.query("SELECT id FROM items"))
                .toHaveLength(1);
            await waitForIdle(page);
            await expect.poll(async () => (await drawn(page)).length).toBe(1);
        });
});

test.describe.serial("in two shows on one computer", () => {
    /** This computer's settings, as the first show left them */
    let settings: string;
    test.describe("the first", () => {
        test.use({ seedSql: showWith(prop(1, "Riser", 700)) });
        test("hides its prop", async ({ show }) => {
            const { page } = show;
            await page.getByTestId("sidebar-props").click();
            await page
                .getByRole("button", { name: "Hide on the field" })
                .click();
            await expect.poll(() => drawn(page)).toEqual([]);
            settings = await page.evaluate(
                () => localStorage.getItem("openmarch:uiSettings")!,
            );
        });
    });
    test.describe("the second", () => {
        test.use({
            seedSql: showWith(
                prop(1, "Castle", 700, "2026-02-03 04:05:06"),
                prop(2, "Tower", 1000, "2026-02-03 04:05:06"),
            ),
        });
        test("still draws all of its props", async ({ show }) => {
            const { page } = show;
            await expect.poll(() => drawn(page)).toEqual([10, 11]);
            await page.evaluate(
                (value) => localStorage.setItem("openmarch:uiSettings", value),
                settings,
            );
            await page.reload();
            await waitForField(page);
            await readField(page);
            await waitForIdle(page);
            await expect.poll(() => drawn(page)).toEqual([10, 11]);
        });
    });
});
