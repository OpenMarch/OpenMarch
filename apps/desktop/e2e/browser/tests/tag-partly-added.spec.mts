import { test, expect } from "../fixtures.mjs";
import { clickMarcher, expectCanvasMatchesShow, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

// The insert failed for everyone (#1224)
test.describe("a tag only some of the selected marchers have", () => {
    const pair = (y: number) => [[1, 500, y] as const, [2, 600, y] as const];
    test.use({
        seedSql: [
            ...seedShowSql({
                beats: 24,
                pageStarts: [1],
                marchers: [1, 2].map((id) => ({
                    id,
                    section: "Trumpet",
                    prefix: "T",
                    order: id,
                })),
                positions: [pair(300), pair(340)],
            }),
            `INSERT INTO tags (id, name) VALUES (1, 'Solo')`,
            `INSERT INTO marcher_tags (marcher_id, tag_id) VALUES (1, 1)`,
        ],
    });

    test("adding the selection to it tags the rest", async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        await clickMarcher(page, "T1");
        await clickMarcher(page, "T2", { add: true });
        const addToSolo = async () => {
            await page
                .getByRole("button", {
                    name: "Add selected marchers to existing tag",
                })
                .click();
            await page
                .locator("[data-radix-popper-content-wrapper]")
                .getByText("Solo", { exact: true })
                .click();
            await waitForIdle(page, 500);
        };
        await addToSolo();
        expect(
            await show.query(
                "SELECT marcher_id AS id FROM marcher_tags ORDER BY 1",
            ),
        ).toEqual([{ id: 1 }, { id: 2 }]);

        // Everyone has it now: adding them again changes nothing, and isn't an undo step
        const steps = () =>
            show.query("SELECT DISTINCT history_group FROM history_undo");
        const before = await steps();
        expect(before).toHaveLength(1);
        await addToSolo();
        expect(await steps()).toEqual(before);
    });
});
