import { test, expect } from "../fixtures.mjs";
import { waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

test.describe("Show settings, Reset to defaults", () => {
    const settings = {
        otmProductionId: 4021,
        projectName: "Nocturne",
        activity: "drum-corps",
        timelineConvertedAt: "2026-12-01T00:00:00.000Z",
    };
    test.use({
        seedSql: [
            ...seedShowSql({ beats: 16, pageStarts: [1], positions: [[], []] }),
            `DELETE FROM workspace_settings`,
            `INSERT INTO workspace_settings (id, json_data) VALUES (1, '${JSON.stringify(settings)}')`,
        ],
    });
    test("keeps what describes the show, with its OpenMarch Mobile production", async ({
        show,
    }) => {
        const { page } = show;
        const saved = async () =>
            JSON.parse(
                (
                    await show.query<{ j: string }>(
                        "SELECT json_data AS j FROM workspace_settings",
                    )
                )[0]!.j,
            );
        await page.getByRole("button", { name: "Show settings" }).click();
        await page.getByRole("button", { name: /reset to defaults/i }).click();
        // The reset is saved: the default page length is written out
        await expect
            .poll(async () => (await saved()).defaultNewPageCounts)
            .toBe(16);
        await waitForIdle(page);
        expect(await saved()).toMatchObject(settings);
    });
});
