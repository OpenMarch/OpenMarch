import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    expectCanvasMatchesShow,
    selectedDrillNumbers,
    waitForIdle,
} from "../app.mjs";
import { savedPositions } from "../positions.mjs";
import { seedShowSql } from "../seed.mjs";

// #727: performers selected on the field are deleted from the whole show with Delete or the
// field's menu, after a question, and one undo brings them back. Four trumpets on two pages; T1
// and T2 are tagged, and a cue hands T1 and T3 a rifle.
test.use({
    seedSql: [
        ...seedShowSql({
            beats: 16,
            pageStarts: [8],
            marchers: [1, 2, 3, 4].map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [300, 400].map((y) =>
                [1, 2, 3, 4].map((id): [number, number, number] => [
                    id,
                    400 + id * 100,
                    y,
                ]),
            ),
        }),
        "INSERT INTO tags (id, name) VALUES (1, 'Soloists')",
        "INSERT INTO marcher_tags (marcher_id, tag_id) VALUES (1, 1), (2, 1)",
        `INSERT INTO cues (id, type, beat_id, value, length, label)
         VALUES (1, 'equipment', 1, 'builtin:equipment.rifle', NULL, 'Rifles')`,
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (1, 1), (1, 3)",
    ],
});

/** Everything saved about who is in the show */
const saved = async (show: Show) => ({
    marchers: await show.query(
        "SELECT id, drill_prefix || drill_order AS drill FROM marchers ORDER BY id",
    ),
    tags: await show.query(
        "SELECT marcher_id, tag_id FROM marcher_tags ORDER BY marcher_id",
    ),
    cues: await show.query(
        "SELECT cue_id, marcher_id FROM cue_marchers ORDER BY marcher_id",
    ),
    positions: [await savedPositions(show, 0), await savedPositions(show, 1)],
});
const ids = async (show: Show) =>
    (await saved(show)).marchers.map((row) => row.id);
const question = (page: Page) => page.getByRole("alertdialog");

test("Delete asks, then removes the selected performers from every page; undo brings them back whole", async ({
    show,
}) => {
    const { page } = show;
    await expectCanvasMatchesShow(show);
    const before = await saved(show);
    await clickMarcher(page, "T1");
    await clickMarcher(page, "T2", { add: true });
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T1", "T2"]);

    await page.keyboard.press("Delete");
    await expect(question(page)).toContainText(
        "Delete 2 marchers from the show?",
    );
    await expect(question(page)).toContainText("every page, not just this one");
    await page.keyboard.press("Escape");
    await expect(question(page)).toBeHidden();
    expect(await saved(show)).toEqual(before);
    expect(await selectedDrillNumbers(page)).toEqual(["T1", "T2"]);

    await page.keyboard.press("Backspace");
    await question(page).getByRole("button", { name: "Delete" }).click();
    await expect.poll(() => ids(show)).toEqual([3, 4]);
    expect(await selectedDrillNumbers(page)).toEqual([]);
    await expect
        .poll(async () => (await drawnMarchers(page)).map((m) => m.drillNumber))
        .toEqual(["T3", "T4"]);
    await expectCanvasMatchesShow(show);

    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(show)).toEqual([1, 2, 3, 4]);
    expect(await saved(show)).toEqual(before);
    await expectCanvasMatchesShow(show);
});

test("the field's menu deletes who was right-clicked, and Delete on the timeline leaves performers alone", async ({
    show,
}) => {
    const { page } = show;
    await expectCanvasMatchesShow(show);
    await waitForIdle(page);
    const t3 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T3")!;
    await page.mouse.click(t3.screen.x, t3.screen.y, { button: "right" });
    await page
        .getByTestId("field-menu")
        .getByRole("menuitem", { name: /^Delete T3…/ })
        .click();
    await question(page).getByRole("button", { name: "Delete" }).click();
    await expect.poll(() => ids(show)).toEqual([1, 2, 4]);

    // The app takes presses again after the menu and the question
    await clickMarcher(page, "T4");
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T4"]);
    await page.getByTestId("timeline-clip").first().click();
    expect(await selectedDrillNumbers(page)).toEqual(["T4"]);
    await page.keyboard.press("Delete");
    // The key deleted the move, or nothing; a second one mustn't reach T4 either
    await waitForIdle(page);
    await page.keyboard.press("Delete");
    await waitForIdle(page);
    expect(await selectedDrillNumbers(page)).toEqual(["T4"]);
    await expect(question(page)).toBeHidden();
    expect(await ids(show)).toEqual([1, 2, 4]);
});

test.describe("with a placed shape", () => {
    // T1 and T2 stand on a line placed at the start of the show
    const spots = [
        [1, 500, 300],
        [2, 600, 300],
    ];
    test.use({
        seedSql: [
            ...seedShowSql({
                beats: 16,
                pageStarts: [8],
                marchers: [1, 2, 3].map((id) => ({
                    id,
                    section: "Trumpet",
                    prefix: "T",
                    order: id,
                })),
                positions: [300, 400].map((y) =>
                    [1, 2, 3].map((id): [number, number, number] => [
                        id,
                        400 + id * 100,
                        y,
                    ]),
                ),
            }),
            `INSERT INTO timeline_shape_recipes (id, timeline_id, kind, kind_version, params, order_mode)
             VALUES (1, NULL, 'line', 1, '{"a":[500,300],"b":[600,300],"spacing":{"mode":"fit"}}', 'keep')`,
            ...spots.map(
                ([id, x, y], slot) =>
                    `INSERT INTO timeline_shape_recipe_marchers (id, recipe_id, marcher_id, slot, x, y)
                     VALUES (${id}, 1, ${id}, ${slot}, ${x}, ${y})`,
            ),
        ],
    });

    test("a shape whose marchers are all deleted goes too, and undo brings it back", async ({
        show,
    }) => {
        const { page } = show;
        const shapes = async () => [
            await show.query("SELECT * FROM timeline_shape_recipes"),
            await show.query(
                "SELECT * FROM timeline_shape_recipe_marchers ORDER BY id",
            ),
        ];
        await expectCanvasMatchesShow(show);
        const before = await shapes();
        expect(before[0]).toHaveLength(1);
        await clickMarcher(page, "T1");
        await clickMarcher(page, "T2", { add: true });
        await expect
            .poll(() => selectedDrillNumbers(page))
            .toEqual(["T1", "T2"]);
        await page.keyboard.press("Delete");
        await question(page).getByRole("button", { name: "Delete" }).click();
        await expect.poll(() => ids(show)).toEqual([3]);
        expect(await shapes()).toEqual([[], []]);

        await page.keyboard.press("Control+z");
        await expect.poll(() => ids(show)).toEqual([1, 2, 3]);
        expect(await shapes()).toEqual(before);
    });
});
