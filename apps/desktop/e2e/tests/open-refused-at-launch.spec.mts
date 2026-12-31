import { expect, _electron as electron } from "@playwright/test";
import type { ElectronApplication, Page } from "playwright";
import { DatabaseSync } from "node:sqlite";
import path from "path";
import fs from "fs-extra";
import { electronExecutable, mainFile, test } from "../fixtures.mjs";

// cspell:ignore zeroblob

/**
 * Double-clicking a show while the app is closed starts the app with that show. When the show
 * can't be opened, the launch page says why, as it does when the app is already running (#1454).
 */
const blankShow = path.resolve(
    path.dirname(mainFile),
    "../../electron/database/migrations/_blank.dots",
);

async function launch(outputDir: string, show?: string) {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    return electron.launch({
        executablePath: electronExecutable,
        args: [
            mainFile,
            ...(show ? [show] : []),
            "--no-audio",
            `--user-data-dir=${path.join(outputDir, "user-data")}`,
        ],
        env: { ...env, NODE_ENV: "development", PLAYWRIGHT_SESSION: "true" },
    });
}

/** A show saved by a version of OpenMarch newer than any there is */
async function newerShow(outputDir: string) {
    await fs.ensureDir(outputDir);
    const show = path.join(outputDir, "newer.dots");
    await fs.copyFile(blankShow, show);
    const db = new DatabaseSync(show);
    db.exec("PRAGMA user_version = 9999");
    db.close();
    return show;
}

/**
 * Leaves a real journal next to the show, as a save cut short does, that the app may read but not
 * write, so SQLite can't play it back where it is.
 */
async function leaveUnusableJournal(show: string) {
    const journal = `${show}-journal`;
    const db = new DatabaseSync(show);
    try {
        // Spills changed pages into the file mid-transaction, which gives the journal its header
        db.exec("PRAGMA cache_size = 1");
        db.exec("BEGIN");
        db.exec("CREATE TABLE unfinished AS SELECT zeroblob(100000) AS x");
        db.exec("UPDATE utility SET last_page_counts = last_page_counts + 1");
        await fs.copyFile(journal, `${journal}.saved`);
        db.exec("ROLLBACK");
    } finally {
        db.close();
    }
    await fs.rename(`${journal}.saved`, journal);
    await fs.chmod(journal, 0o444);
}

/** Hands over shows as soon as there's a window, long before its page can hear about a refusal */
async function doubleClickWhileStarting(
    app: ElectronApplication,
    shows: string[],
) {
    await app.evaluate(
        ({ app: main, BrowserWindow }, paths) =>
            new Promise<void>((resolve) => {
                const open = () => {
                    for (const show of paths)
                        main.emit("second-instance", {}, ["", show], "/");
                    resolve();
                };
                if (BrowserWindow.getAllWindows().length) open();
                else main.once("browser-window-created", open);
            }),
        shows,
    );
}

const message = (page: Page) => page.getByRole("alertdialog");

async function expectUpdateMessage(app: ElectronApplication) {
    const page = await app.firstWindow();
    await expect(message(page)).toContainText(
        "Update OpenMarch to open this file",
        { timeout: 20_000 },
    );
    return page;
}

/** The launch page has asked whether a show was refused: nothing more can come on its own */
async function expectNoMessage(page: Page) {
    await expect(page.getByRole("button", { name: "Open File" })).toBeVisible({
        timeout: 20_000,
    });
    await page.waitForTimeout(500);
    await expect(message(page)).toBeHidden();
}

test("a show from a newer version, double-clicked while the app is closed, says to update", async ({
    browserName: _browserName,
}, testInfo) => {
    const show = await newerShow(testInfo.outputDir);
    const original = await fs.readFile(show);

    const first = await launch(testInfo.outputDir, show);
    try {
        const page = await expectUpdateMessage(first);
        await message(page)
            .getByRole("button", { name: "Close" })
            .last()
            .click();
        await expect(message(page)).toBeHidden();

        // Said once: loading the page again doesn't bring it back
        await page.reload();
        await expectNoMessage(page);
    } finally {
        await first.close();
    }
    expect((await fs.readFile(show)).equals(original)).toBe(true);

    // The refused show isn't the one to reopen, so the next plain launch says nothing
    const second = await launch(testInfo.outputDir);
    try {
        await expectNoMessage(await second.firstWindow());
    } finally {
        await second.close();
    }
});

test("a show double-clicked while the app is still starting says to update", async ({
    browserName: _browserName,
}, testInfo) => {
    const show = await newerShow(testInfo.outputDir);
    const app = await launch(testInfo.outputDir);
    try {
        await doubleClickWhileStarting(app, [show]);
        await expectUpdateMessage(app);
    } finally {
        await app.close();
    }
});

test("a refused show doesn't leave its message over the show opened right after it", async ({
    browserName: _browserName,
}, testInfo) => {
    const refused = await newerShow(testInfo.outputDir);
    const good = path.join(testInfo.outputDir, "good.dots");
    await fs.copyFile(blankShow, good);
    const app = await launch(testInfo.outputDir);
    try {
        await doubleClickWhileStarting(app, [refused, good]);
        const page = await app.firstWindow();
        await expect(page.locator("canvas").first()).toBeVisible({
            timeout: 30_000,
        });
        await page.waitForTimeout(500);
        await expect(message(page)).toBeHidden();
    } finally {
        await app.close();
    }
});

test("of two refused shows opened together over an open show, the last says why", async ({
    browserName: _browserName,
}, testInfo) => {
    const newer = await newerShow(testInfo.outputDir);
    const missing = path.join(testInfo.outputDir, "missing.dots");
    const good = path.join(testInfo.outputDir, "good.dots");
    await fs.copyFile(blankShow, good);
    const app = await launch(testInfo.outputDir, good);
    try {
        const page = await app.firstWindow();
        await expect(page.locator("canvas").first()).toBeVisible({
            timeout: 30_000,
        });
        await app.evaluate(
            ({ app: main }, shows) => {
                for (const show of shows)
                    main.emit("second-instance", {}, ["", show], "/");
            },
            [missing, newer],
        );
        await expectUpdateMessage(app);
        // On the launch page, which replaced the editor
        await expect(page.locator("canvas")).toHaveCount(0);
    } finally {
        await app.close();
    }
});

test("a show with a leftover journal, double-clicked while the app is closed, can be recovered", async ({
    browserName: _browserName,
}, testInfo) => {
    test.skip(process.getuid?.() === 0, "root can write a read-only journal");
    await fs.ensureDir(testInfo.outputDir);
    const show = path.join(testInfo.outputDir, "unfinished.dots");
    await fs.copyFile(blankShow, show);
    await leaveUnusableJournal(show);

    const app = await launch(testInfo.outputDir, show);
    try {
        const page = await app.firstWindow();
        await message(page)
            .getByRole("button", { name: "Recover and open" })
            .click({ timeout: 20_000 });
        await expect(page.locator("canvas").first()).toBeVisible({
            timeout: 30_000,
        });
        await expect(message(page)).toBeHidden();
    } finally {
        await app.close();
    }
    expect(await fs.pathExists(`${show}-journal`)).toBe(false);
});
