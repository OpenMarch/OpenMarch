import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    dragFrom,
    expectCanvasMatchesShow,
    readField,
    tap,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";
import type { FieldTestItem } from "../../../src/field/fieldTestApi";

// Props that overlap (#870): a click there opens a picker that lists them, the topmost first, so
// one underneath can be selected, and then dragged.

/** Field units per meter, as `PIXELS_PER_METER` (`src/items/itemOutlines.ts`). */
const PIXELS_PER_METER = 0.5 / 0.0254;

const PAGE_0: SeedPosition[] = [
    [1, 503, 304],
    [2, 803, 404],
];

/** A prop `width` x `depth` m, centered on (700, 300) and on field from beat 0 */
const prop = (id: number, name: string, width: number, depth: number) => [
    `INSERT INTO marchers (id, name, section, drill_prefix, drill_order, home_x, home_y, type) VALUES (${id}, '${name}', 'Prop', 'PROP', ${id}, 700, 300, 'item')`,
    `INSERT INTO items (id, marcher_id, kind, surface_type) VALUES (${id}, ${id}, 'prop', 'floor')`,
    `INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (${id}, 0, 'rectangle', ${width}, ${depth})`,
];

test.use({
    seedSql: [
        ...seedShowSql({
            beats: 16,
            pageStarts: [],
            measureStarts: [1, 5, 9, 13],
            marchers: PAGE_0.map(([id]) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [PAGE_0],
        }),
        // The riser is all under the tarp, which reaches a meter further on each side
        ...prop(10, "Riser", 4, 2),
        ...prop(11, "Tarp", 6, 4),
    ],
});

const drawnItems = (page: Page): Promise<FieldTestItem[]> =>
    page.evaluate(() => window.fieldTest!.items?.() ?? []);

const selection = (page: Page) =>
    page.evaluate(() => window.fieldTest!.selection());

/** A point `meters` right of the props' center, in the viewport, once they're drawn */
async function onProps(page: Page, meters: number) {
    await expect.poll(() => drawnItems(page)).toHaveLength(2);
    const [{ screen }] = await drawnItems(page);
    const { zoom } = (await readField(page)).viewport;
    return { x: screen.x + meters * PIXELS_PER_METER * zoom, y: screen.y };
}

const picker = (page: Page) =>
    page.getByRole("menu", { name: "Select one of these" });

test("picks a prop under another from a click, then drags it out", async ({
    show,
}) => {
    const { page } = show;
    const at = await onProps(page, 1.5);
    await page.mouse.click(at.x, at.y);
    await expect(picker(page).getByRole("menuitemcheckbox")).toHaveText([
        "Tarp",
        "Riser",
    ]);
    // Beside the pointer, not under it
    expect((await picker(page).boundingBox())!.x).toBeGreaterThan(at.x);
    expect(await selection(page)).toEqual([]);
    await picker(page).getByText("Riser").click();
    await expect(picker(page)).toHaveCount(0);
    await expect.poll(() => selection(page)).toEqual([10]);

    const { zoom } = (await readField(page)).viewport;
    await dragFrom(page, at, { x: 0, y: 40 * zoom });
    await waitForIdle(page);
    await expect(picker(page)).toHaveCount(0);
    const byId = new Map((await drawnItems(page)).map((i) => [i.id, i]));
    expect(byId.get(10)!.y).toBeGreaterThan(300);
    expect(byId.get(11)!.y).toBe(300);
    expect(await selection(page)).toEqual([10]);
    await expectCanvasMatchesShow(show);
});

test("leaves the selection as it was on Escape and on a click outside", async ({
    show,
}) => {
    const { page } = show;
    // The tarp alone reaches here: selected at once
    const edge = await onProps(page, 2.5);
    await page.mouse.click(edge.x, edge.y);
    await expect.poll(() => selection(page)).toEqual([11]);
    await expect(picker(page)).toHaveCount(0);

    const at = await onProps(page, 1);
    await page.mouse.click(at.x, at.y);
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker(page)).toHaveCount(0);
    expect(await selection(page)).toEqual([11]);

    await page.mouse.click(at.x, at.y);
    await expect(picker(page)).toBeVisible();
    // Empty field: only closes the picker
    await page.mouse.click(at.x, at.y + 150);
    await expect(picker(page)).toHaveCount(0);
    expect(await selection(page)).toEqual([11]);
});

test("is worked from the keyboard", async ({ show }) => {
    const { page } = show;
    const at = await onProps(page, 1);
    await page.mouse.click(at.x, at.y);
    await expect(picker(page)).toBeVisible();
    // Each key once the one before has moved the focus: Radix moves it a tick after the key
    for (const name of ["Tarp", "Riser"]) {
        await page.keyboard.press("ArrowDown");
        await expect(
            picker(page).getByRole("menuitemcheckbox", { name }),
        ).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await expect.poll(() => selection(page)).toEqual([10]);
    await expect(picker(page)).toHaveCount(0);
});

test("adds the prop chosen with Shift", async ({ show }) => {
    const { page } = show;
    const edge = await onProps(page, 2.5);
    await page.mouse.click(edge.x, edge.y);
    await expect.poll(() => selection(page)).toEqual([11]);
    const at = await onProps(page, 1);
    await page.keyboard.down("Shift");
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up("Shift");
    await page
        .getByRole("menu", { name: "Add or remove one of these" })
        .getByText("Riser")
        .click();
    await expect
        .poll(async () => (await selection(page)).sort())
        .toEqual([10, 11]);
});

test.describe("on a touch screen", () => {
    test.use({
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
    });

    test("picks a prop under another with taps, and a tap outside only closes", async ({
        show,
    }) => {
        const { page } = show;
        const at = await onProps(page, 1);
        await tap(page, at);
        const riser = picker(page).getByText("Riser");
        await expect(riser).toBeVisible();
        const box = (await riser.boundingBox())!;
        await tap(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
        await expect.poll(() => selection(page)).toEqual([10]);
        await expect(picker(page)).toHaveCount(0);

        await tap(page, at);
        await expect(picker(page)).toBeVisible();
        await tap(page, { x: at.x, y: at.y + 150 });
        await expect(picker(page)).toHaveCount(0);
        expect(await selection(page)).toEqual([10]);
    });
});
