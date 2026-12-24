import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { test } from "../fixtures.mjs";

/** Runs SQL as the renderer does; the error's text, or null */
const sql = (page: Page, statement: string) =>
    page.evaluate(
        (text) =>
            (
                window as unknown as {
                    electron: {
                        sqlProxy: (
                            sql: string,
                            params: unknown[],
                            method: string,
                        ) => Promise<unknown>;
                    };
                }
            ).electron
                .sqlProxy(text, [], "run")
                .then(
                    () => null,
                    (error) => String(error),
                ),
        statement,
    );

/** Opens an edit once the app's own edits on loading are over */
const begin = (page: Page) =>
    expect
        .poll(() => sql(page, "BEGIN").catch(String), { timeout: 15_000 })
        .toBeNull();

// Longer than the default: a page can take a while to load, and each test loads several
test.describe.configure({ timeout: 120_000 });

const inEditorPage = (app: ElectronApplication, what: "crash" | "reload") =>
    app.evaluate(({ BrowserWindow }, action) => {
        const { webContents } = BrowserWindow.getAllWindows()[0]!;
        if (action === "crash") webContents.forcefullyCrashRenderer();
        else webContents.reload();
    }, what);

test("a reload in the middle of an edit leaves the show editable", async ({
    electronApp,
}) => {
    const { app, page } = electronApp;
    const reloads = {
        page: () => page.evaluate(() => window.location.reload()),
        main: () => inEditorPage(app, "reload"),
    };
    for (const reload of Object.values(reloads)) {
        await begin(page);
        expect(await sql(page, "CREATE TABLE half_edit (x)")).toBeNull();
        const loaded = page.waitForEvent("load");
        await reload();
        await loaded;

        await begin(page);
        expect(await sql(page, "SELECT x FROM half_edit")).toContain(
            "no such table",
        );
        expect(await sql(page, "ROLLBACK")).toBeNull();
    }
});

test("a crashed page in the middle of an edit leaves the show unlocked, and editable once reloaded", async ({
    electronApp,
}) => {
    const { app, page, databasePath } = electronApp;
    await begin(page);
    expect(await sql(page, "CREATE TABLE half_edit (x)")).toBeNull();
    await inEditorPage(app, "crash");
    const { DatabaseSync } = await import("node:sqlite");
    await expect
        .poll(() => {
            const db = new DatabaseSync(databasePath);
            try {
                db.exec("BEGIN IMMEDIATE; ROLLBACK");
                return db
                    .prepare(
                        "SELECT name FROM sqlite_schema WHERE name = 'half_edit'",
                    )
                    .all();
            } catch (error) {
                return String(error);
            } finally {
                db.close();
            }
        })
        .toEqual([]);

    // Playwright can't use a page that crashed, so the page main reloads runs the SQL itself
    const reloaded = () =>
        app.evaluate(async ({ BrowserWindow }) => {
            const { webContents } = BrowserWindow.getAllWindows()[0]!;
            const run = (sql: string) =>
                `window.electron.sqlProxy(${JSON.stringify(sql)}, [], "run")`;
            return webContents
                .executeJavaScript(
                    `${run("BEGIN")}.then(() => ${run("ROLLBACK")}).then(() => null, String)`,
                )
                .catch(String);
        });
    for (let i = 0; i < 2; i++) {
        await app.evaluate(async ({ BrowserWindow }) => {
            const { webContents } = BrowserWindow.getAllWindows()[0]!;
            const loaded = new Promise((resolve) =>
                webContents.once("did-finish-load", () => resolve(null)),
            );
            webContents.reload();
            await loaded;
        });
        await expect.poll(reloaded, { timeout: 15_000 }).toBeNull();
    }
});
