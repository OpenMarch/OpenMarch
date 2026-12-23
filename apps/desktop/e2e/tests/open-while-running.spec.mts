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
        [mainFile, `--user-data-dir=${userDataDir}`, show],
        {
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
    const { app, databasePath, userDataDir } = electronApp;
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

    await launchAgain(userDataDir, byPath);
    await expect.poll(title).toContain(byPath);

    // Linux file managers pass an address
    await launchAgain(userDataDir, pathToFileURL(byAddress).href);
    await expect.poll(title).toContain(byAddress);
});
