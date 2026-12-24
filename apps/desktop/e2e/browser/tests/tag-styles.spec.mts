import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

const at = (y: number) => [[1, 500, y] as const];
test.use({
    seedSql: [
        ...seedShowSql({
            beats: 24,
            measureStarts: [1, 5, 9, 13, 17, 21],
            pageStarts: [1, 9],
            marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
            positions: [at(300), at(340), at(380)],
        }),
        `INSERT INTO tags (id, name) VALUES (1, 'Solo'), (2, 'Feature')`,
        `INSERT INTO marcher_tags (marcher_id, tag_id) VALUES (1, 1), (1, 2)`,
    ],
});

const shape = async (page: Page) => (await drawnMarchers(page))[0]!.look.shape;

const pageList = (page: Page) =>
    page.locator('[aria-label*="Page 0"], [aria-label*="page 0"]').filter({
        has: page.getByRole("heading", { name: "Page 0", level: 3 }),
    });

/** The styled tags on page 0, top (highest priority) first. */
const styledTags = (page: Page) =>
    pageList(page).getByRole("heading", { level: 4 }).allInnerTexts();

const addStyle = async (page: Page, tag: string) => {
    await pageList(page).getByText("Add Tag Appearance").click();
    await page.getByRole("menuitem", { name: tag }).click();
    await expect.poll(() => styledTags(page)).toContain(tag);
    await waitForIdle(page);
};

const setShape = async (page: Page, tag: string, index: number) => {
    const card = pageList(page).locator('[data-testid*="tag_appearance"]', {
        hasText: tag,
    });
    await card.getByRole("combobox").click();
    // none, circle, square, triangle, x
    await page.getByRole("option").nth(index).click();
    await waitForIdle(page);
};

/** Drags the bottom style above the top one, by its handle. */
const dragBottomToTop = async (page: Page) => {
    const handles = pageList(page).getByRole("button", { name: /reorder/i });
    const from = (await handles.last().boundingBox())!;
    const to = (await handles.first().boundingBox())!;
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(from.x + 5, from.y - 20, { steps: 5 });
    await page.mouse.move(to.x + 5, to.y - 10, { steps: 10 });
    await page.mouse.up();
    await waitForIdle(page);
};

for (const dragged of [false, true])
    test(`the field shows the tag style at the top of the list${dragged ? " after a drag (control)" : ""}`, async ({
        show,
    }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        await page.locator("#sidebar-launcher-marcher-appearance").click();
        await page.getByRole("tab", { name: "Tag", exact: true }).click();
        await addStyle(page, "Solo");
        await setShape(page, "Solo", 2);
        await addStyle(page, "Feature");
        await setShape(page, "Feature", 3);
        expect(await styledTags(page)).toEqual(["Feature", "Solo"]);
        if (dragged) {
            await dragBottomToTop(page);
            await expect
                .poll(() => styledTags(page))
                .toEqual(["Solo", "Feature"]);
        }
        const top = (await styledTags(page))[0];
        await expect
            .poll(() => shape(page))
            .toBe(top === "Solo" ? "square" : "triangle");
    });

test("Edit appearance on a later page keeps the look the tag has there", async ({
    show,
}) => {
    const { page } = show;
    await page.locator("#sidebar-launcher-marcher-appearance").click();
    await page.getByRole("tab", { name: "Tag", exact: true }).click();
    await addStyle(page, "Solo");
    await setShape(page, "Solo", 2);
    await expect.poll(() => shape(page)).toBe("square");
    await page.locator("#sidebar-launcher-marcher-appearance").click();
    await page.getByRole("button", { name: "Next page" }).click();
    await waitForIdle(page);
    // The page 0 style carries on
    expect(await shape(page)).toBe("square");
    await page.keyboard.press("ControlOrMeta+a");
    await page.getByText("Solo", { exact: true }).click({ button: "right" });
    await page.getByText(/edit.*appearance/i).click();
    await waitForIdle(page);
    // The new style is there to edit, and nothing looks different yet
    await expect
        .poll(
            async () =>
                (
                    await show.query<{ n: number }>(
                        "SELECT count(*) AS n FROM tag_appearances WHERE tag_id = 1",
                    )
                )[0]!.n,
        )
        .toBe(2);
    await waitForIdle(page);
    expect(await shape(page)).toBe("square");
});
