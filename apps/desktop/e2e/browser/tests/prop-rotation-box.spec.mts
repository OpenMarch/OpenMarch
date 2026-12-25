import { test, expect } from "../fixtures.mjs";
import { waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

const at = (y: number) => [[1, 500, y] as const];

test.describe("a turned prop", () => {
    test.use({
        seedSql: [
            ...seedShowSql({
                beats: 24,
                measureStarts: [1, 5, 9, 13, 17, 21],
                pageStarts: [1],
                marchers: [
                    { id: 1, section: "Trumpet", prefix: "T", order: 1 },
                ],
                positions: [at(300), at(340)],
            }),
            "INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y, type) VALUES (10, 'Prop', 'PROP', 1, 700, 300, 'item')",
            "INSERT INTO items (id, marcher_id, kind, surface_type) VALUES (1, 10, 'prop', 'obstacle')",
            "INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (1, 0, 'rectangle', 4, 2)",
            "INSERT INTO cues (id, type, beat_id, value, settings_json) VALUES (1, 'facing', 1, 'builtin:facing.angle', '{\"degrees\":-45}')",
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (1, 10)",
        ],
    });
    test("keeps its rotation when the box is cleared and left", async ({
        show,
    }) => {
        const { page } = show;
        const turn = () =>
            page.evaluate(() => window.fieldTest!.items!()[0]!.rotation);
        await page.getByRole("button", { name: "Next page" }).click();
        await waitForIdle(page);
        await expect.poll(turn).toBe(45);
        const { x, y } = await page.evaluate(
            () => window.fieldTest!.items!()[0]!.screen,
        );
        await page.mouse.click(x, y);
        await page.getByTestId("inspector-items-selected").click();
        const box = page.getByRole("spinbutton", { name: "Rotation" });
        await expect(box).toHaveValue("45");
        await box.fill("");
        await box.press("Tab");
        await waitForIdle(page);
        await expect(box).toHaveValue("45");
        expect(await turn()).toBe(45);
    });
});
