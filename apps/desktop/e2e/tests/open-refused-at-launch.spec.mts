import { expect, _electron as electron } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import path from "path";
import fs from "fs-extra";
import { electronExecutable, mainFile, test } from "../fixtures.mjs";

/**
 * Double-clicking a show while the app is closed starts the app with that show. When the show
 * can't be opened, the launch page says why, as it does when the app is already running (#1454).
 */
const blankShow = path.resolve(
    path.dirname(mainFile),
    "../../electron/database/migrations/_blank.dots",
);

async function launch(userDataDir: string, show?: string) {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const app = await electron.launch({
        executablePath: electronExecutable,
        args: [
            mainFile,
            ...(show ? [show] : []),
            "--no-audio",
            `--user-data-dir=${userDataDir}`,
        ],
        env: { ...env, NODE_ENV: "development", PLAYWRIGHT_SESSION: "true" },
    });
    return { app, page: await app.firstWindow() };
}

test("a show from a newer version, double-clicked while the app is closed, says to update", async ({
    browserName: _browserName,
}, testInfo) => {
    await fs.ensureDir(testInfo.outputDir);
    const show = path.join(testInfo.outputDir, "newer.dots");
    const userDataDir = path.join(testInfo.outputDir, "user-data");
    await fs.copyFile(blankShow, show);
    const db = new DatabaseSync(show);
    db.exec("PRAGMA user_version = 9999");
    db.close();
    const original = await fs.readFile(show);

    const first = await launch(userDataDir, show);
    try {
        const message = first.page.getByRole("alertdialog");
        await expect(message).toContainText(
            "Update OpenMarch to open this file",
            { timeout: 20_000 },
        );
        await message.getByRole("button", { name: "Close" }).last().click();
        await expect(message).toBeHidden();

        // Said once: loading the page again doesn't bring it back
        await first.page.reload();
        await expect(
            first.page.getByRole("button", { name: "Open File" }),
        ).toBeVisible();
        await first.page.waitForTimeout(1000);
        await expect(message).toBeHidden();
    } finally {
        await first.app.close();
    }
    expect((await fs.readFile(show)).equals(original)).toBe(true);

    // The refused show isn't the one to reopen, so the next plain launch says nothing
    const second = await launch(userDataDir);
    try {
        await expect(
            second.page.getByRole("button", { name: "Open File" }),
        ).toBeVisible({ timeout: 20_000 });
        await second.page.waitForTimeout(1000);
        await expect(second.page.getByRole("alertdialog")).toBeHidden();
    } finally {
        await second.app.close();
    }
});
