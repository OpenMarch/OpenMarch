import { expect, type Page } from "@playwright/test";
import path from "path";
import fs from "fs-extra";
import { seedShowSql } from "../browser/seed.mjs";
import { test } from "../fixtures.mjs";

test.use({
    workingCopySaves: true,
    seedSql: seedShowSql({
        beats: 8,
        pageStarts: [1],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [[[1, 400, 300]], [[1, 600, 300]]],
    }),
});

/** The page has read the show's pages. */
const waitForShow = (page: Page) =>
    expect(
        page.getByRole("heading", { name: "Page 0", exact: true }),
    ).toBeVisible();

test("a show left for another one keeps a thumbnail in Recent Files", async ({
    electronApp,
}, testInfo) => {
    test.setTimeout(120_000);
    const { app, page, databasePath, userDataDir } = electronApp;
    const left = path.join(testInfo.outputDir, "Left.dots");
    const opened = path.join(testInfo.outputDir, "Opened.dots");
    await fs.copyFile(databasePath, left);
    await fs.copyFile(databasePath, opened);
    await waitForShow(page);

    /** Opens a show as a double-click on its file does, and waits for the window to have it. */
    const open = async (show: string) => {
        const loaded = page.waitForEvent("load");
        await app.evaluate(({ app: main }, file) => {
            main.emit("second-instance", {}, ["openmarch", file], "/");
        }, show);
        await loaded;
        await waitForShow(page);
    };
    const thumbnail = async (show: string): Promise<string | undefined> => {
        const { recentFiles } = await fs.readJson(
            path.join(userDataDir, "recent.json"),
        );
        return recentFiles.find((file: { path: string }) => file.path === show)
            ?.svgPreview;
    };

    // The page can draw the show once it has worked out where everyone stands, a moment after it
    // opens. Nothing on screen says when, and a busy machine takes longer
    let settle = 0;
    await expect(async () => {
        await open(left);
        await page.waitForTimeout((settle += 2000));
        await open(opened);
        expect(await thumbnail(left)).toContain("<svg");
    }).toPass();

    // Opened again, it still has it
    await open(left);
    expect(await thumbnail(left)).toContain("<svg");
});
