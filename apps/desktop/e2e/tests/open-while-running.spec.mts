import { expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import path from "path";
import fs from "fs-extra";
import { electronExecutable, mainFile, test } from "../fixtures.mjs";

/**
 * Windows and Linux open a double-clicked show by launching the app again with it. That launch
 * hands the show to the app already running, and exits. macOS doesn't launch twice, but passes
 * the same arguments along when it's made to, as here.
 */
async function launchAgain(userDataDir: string, show: string) {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    await promisify(execFile)(
        electronExecutable,
        [
            mainFile,
            `--user-data-dir=${userDataDir}`,
            // As Playwright passes to the first launch
            ...(process.platform === "linux" ? ["--no-sandbox"] : []),
            show,
        ],
        {
            // It hands the show over and exits; if it ever doesn't, don't leave it running
            timeout: 30_000,
            env: {
                ...env,
                NODE_ENV: "development",
                PLAYWRIGHT_SESSION: "true",
            },
        },
    );
}

test("a show double-clicked while the app runs opens in it", async ({
    electronApp,
}, testInfo) => {
    const { app, page, databasePath, userDataDir } = electronApp;
    const title = () =>
        app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()
                .map((window) => window.getTitle())
                .join(),
        );
    await expect.poll(title).toContain(databasePath);

    const byPath = path.join(testInfo.outputDir, "Second Show.dots");
    const byAddress = path.join(testInfo.outputDir, "Third Show 100%.dots");
    await fs.copyFile(databasePath, byPath);
    await fs.copyFile(databasePath, byAddress);

    // A show opens by loading the window again
    await page.waitForLoadState();
    let loads = 0;
    page.on("load", () => loads++);

    await launchAgain(userDataDir, byPath);
    await expect.poll(() => loads).toBe(1);
    expect(await title()).toContain(byPath);

    // Linux file managers pass an address
    await launchAgain(userDataDir, pathToFileURL(byAddress).href);
    await expect.poll(() => loads).toBe(2);
    expect(await title()).toContain(byAddress);

    // The show already open stays as it is, with its undo history
    await launchAgain(userDataDir, byAddress);
    await page.waitForTimeout(500);
    expect(loads).toBe(2);

    // Asked for right after another, the show open at that moment is still the one to end on
    await app.evaluate(
        ({ app: main }, shows) => {
            for (const show of shows)
                main.emit("second-instance", {}, ["openmarch", show], "/");
        },
        [byPath, byAddress],
    );
    await expect.poll(() => loads).toBeGreaterThan(2);
    await expect.poll(title).toContain(byAddress);
    await page.waitForTimeout(1000);
    expect(await title()).toContain(byAddress);
});
