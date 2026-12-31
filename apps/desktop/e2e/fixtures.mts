/* eslint-disable no-console */
/* eslint-disable no-empty-pattern */
import { test as base, _electron as electron } from "@playwright/test";
import type { ElectronApplication, Page } from "playwright";
import { createRequire } from "node:module";
import os from "node:os";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs-extra";
import initSqlJs from "sql.js";
import { DatabaseSync } from "node:sqlite";
import { expectedAudioFiles } from "./mock-databases/audio-files.mjs";

// Resolve __filename and __dirname for ES Modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Define paths similar to _codegen.mjs
const distAssetsDir = path.resolve(__dirname, "../dist-electron/main");
export const mainFile = path.resolve(distAssetsDir, "index.js");
const dbPath = "../electron/database/migrations/_blank.dots";
const blankDatabaseFile = path.resolve(__dirname, dbPath);
const requireFromDesktop = createRequire(
    path.join(__dirname, "../package.json"),
);
// Resolve from the desktop package so pnpm does not depend on Playwright's lookup path.
export const electronExecutable = requireFromDesktop("electron") as string;

// Ensure necessary directories and files exist (similar to _codegen.mjs checks)
if (!fs.existsSync(distAssetsDir)) {
    throw new Error(
        "dist-electron/main directory does not exist. Please run 'pnpm run build:electron' first.",
    );
}
if (!fs.existsSync(mainFile)) {
    throw new Error(
        "dist-electron/main/index.js file does not exist. Please run 'pnpm run build:electron' first.",
    );
}
if (!fs.existsSync(blankDatabaseFile)) {
    throw new Error(
        `${dbPath} file does not exist. Please provide a valid .dots file.`,
    );
}

const { ELECTRON_RUN_AS_NODE: _ignoreRunAsNode, ...baseProcessEnv } =
    process.env;

const PLAYWRIGHT_ENV = {
    ...baseProcessEnv,
    NODE_ENV: "development",
    ELECTRON_ENABLE_LOGGING: "1",
    ELECTRON_ENABLE_STACK_DUMPING: "1",
    PLAYWRIGHT_SESSION: "true",
    DEBUG: "pw:browser",
    // These tests read the show file while it's open, so they edit it in place. Working-copy
    // saves (the default, ADR 0018) are covered by their own unit and Windows checks.
    OPENMARCH_WORKING_COPY: "0",
};

/**
 * Each launch gets its own user-data folder, so its settings and
 * single-instance lock are private and tests can run in parallel.
 */
/**
 * Machines without a GPU draw WebGL in software, and the field explains its
 * low-quality mode once in a toast over the app. Marks it explained
 * (`QUALITY_NOTICE_STORAGE_KEY`) on every load, the first window's too.
 */
export async function markQualityNoticeSeen(app: ElectronApplication) {
    const markExplained = () =>
        localStorage.setItem(
            "openmarch:field:qualityNoticeSeen",
            '["software"]',
        );
    await app.context().addInitScript(markExplained);
    const first = await app.firstWindow();
    await first.waitForLoadState("domcontentloaded");
    await first.evaluate(markExplained);
}

const launchElectron = async (
    testInfo: { outputDir: string },
    options: {
        args: string[];
        env?: typeof PLAYWRIGHT_ENV;
        userDataDir?: string;
    },
) => {
    const { userDataDir, ...launchOptions } = options;
    const app = await electron.launch({
        executablePath: electronExecutable,
        ...launchOptions,
        args: [
            ...launchOptions.args,
            `--user-data-dir=${userDataDir ?? path.resolve(testInfo.outputDir, "user-data")}`,
        ],
    });
    await markQualityNoticeSeen(app);
    return app;
};

const getTempDotsPath = (testInfo: { outputDir: string }) => {
    return path.resolve(testInfo.outputDir, "temp.dots");
};

/**
 * Utility function to load and apply SQL to a database file
 * @param testInfo - Test info object containing outputDir
 * @param sqlFilename - Name of the SQL file (relative to mock-databases folder)
 */
const loadSqlIntoDatabase = async (
    testInfo: { outputDir: string },
    sqlFilename: string,
): Promise<void> => {
    // Get the path to the temporary database file
    const dbPath = getTempDotsPath(testInfo);

    // Resolve SQL file path relative to mock-databases folder
    const sqlPath = path.resolve(__dirname, "mock-databases", sqlFilename);

    // ✅ Assert database file exists
    if (!fs.existsSync(dbPath)) {
        throw new Error(`Expected DB file at ${dbPath} to exist`);
    }

    // ✅ Assert SQL file exists
    if (!fs.existsSync(sqlPath)) {
        throw new Error(`SQL file not found at ${sqlPath}`);
    }

    // ✅ Load and apply SQL using sql.js
    const sql = fs.readFileSync(sqlPath, "utf-8");
    const dbBuffer = fs.readFileSync(dbPath);

    // Initialize sql.js
    const SQL = await initSqlJs({
        locateFile: (file: string) => `./node_modules/sql.js/dist/${file}`,
    });

    const db = new SQL.Database(dbBuffer);
    db.exec(sql);
    const updatedDbBuffer = db.export();
    fs.writeFileSync(dbPath, updatedDbBuffer);
    db.close();
};

/**ENV ELECTRON_NO_SANDBOX=1
ENV ELECTRON_DISABLE_SECURITY_WARNINGS=1
ENV ELECTRON_ENABLE_LOGGING=1
ENV ELECTRON_ENABLE_STACK_DUMPING=1
ENV ELECTRON_DISABLE_AUDIO=1
ENV ELECTRON_IPC_BUFFER_SIZE=65536 */

type MyFixtures = {
    /**
     * SQL run on the show file before the app opens it, for tests that start
     * from an existing show (see `e2e/browser/seed.mts` for `seedShowSql`).
     */
    seedSql: string[];
    /** Saves through a working copy, as the app does by default. */
    workingCopySaves: boolean;
    setupDb: { databasePath: string };
    electronApp: {
        app: ElectronApplication;
        databasePath: string;
        page: Page;
        userDataDir: string;
    };
    electronAppEmpty: { app: ElectronApplication; page: Page };
    electronAppNewFile: {
        app: ElectronApplication;
        page: Page;
        newFilePath: string;
    };
    audioFiles: { expectedAudioFiles: string[] };
};
export const test = base.extend<MyFixtures>({
    seedSql: [[], { option: true }],
    workingCopySaves: [false, { option: true }],
    setupDb: [
        async ({ seedSql }, use, testInfo) => {
            // Ensure the temporary directory exists
            await fs.ensureDir(testInfo.outputDir);

            // Create a unique temporary database file
            const tempDatabaseFile = getTempDotsPath(testInfo);
            try {
                await fs.copyFile(blankDatabaseFile, tempDatabaseFile);
                if (seedSql.length > 0) {
                    const writer = new DatabaseSync(tempDatabaseFile);
                    try {
                        writer.exec("PRAGMA foreign_keys = ON");
                        for (const statement of seedSql) writer.exec(statement);
                    } finally {
                        writer.close();
                    }
                }
                await use({ databasePath: tempDatabaseFile });
            } catch (error) {
                console.error("Error setting up database:", error);
                throw error;
            } finally {
                await fs.remove(tempDatabaseFile);
                console.log(
                    "Cleaned up temporary database file:",
                    tempDatabaseFile,
                );
            }
        },
        { auto: true },
    ],
    electronApp: async ({ workingCopySaves }, use, testInfo) => {
        const tempDatabaseFile = getTempDotsPath(testInfo);
        // assert that the file exists
        if (!fs.existsSync(tempDatabaseFile)) {
            throw new Error(`Expected DB file at ${tempDatabaseFile} to exist`);
        }
        console.log("Launching app with args:", [mainFile, tempDatabaseFile]);

        // Keep userDataDir short (under os.tmpdir()) so Unix domain sockets like
        // `<userDataDir>/agents/mcp.sock` fit within sun_path's 103/107-byte limit
        // even when the checkout or Playwright outputDir path is deep.
        const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "om-e2e-"));
        let browser: ElectronApplication | undefined;
        try {
            browser = await launchElectron(testInfo, {
                args: [
                    mainFile,
                    tempDatabaseFile,
                    "--no-audio",
                    "--disable-audio-output",
                    "--disable-audio-input",
                ],
                env: {
                    ...PLAYWRIGHT_ENV,
                    OPENMARCH_WORKING_COPY: workingCopySaves ? "1" : "0",
                },
                userDataDir,
            });

            // Capture main process logs (optional, but good for debugging)
            browser.process().stdout?.on("data", (data) => {
                console.log("[MAIN STDOUT]", data.toString().trim());
            });
            browser.process().stderr?.on("data", (data) => {
                console.log("[MAIN STDERR]", data.toString().trim());
            });
            const page = await browser.firstWindow();

            // Provide the ElectronApp instance to the test
            await use({
                app: browser,
                databasePath: tempDatabaseFile,
                page,
                userDataDir,
            });
        } finally {
            // Cleanup: Close the browser and delete the temporary user-data dir
            if (browser) {
                await browser.close();
            }
            await fs.remove(userDataDir);
        }
    },
    electronAppEmpty: async ({}, use, testInfo) => {
        let browser: ElectronApplication | undefined;
        try {
            browser = await launchElectron(testInfo, {
                args: [
                    mainFile,
                    ".",
                    "--no-audio",
                    "--disable-audio-output",
                    "--disable-audio-input",
                ],
                env: PLAYWRIGHT_ENV,
            });

            // Capture main process logs (optional, but good for debugging)
            browser.process().stdout?.on("data", (data) => {
                console.log("[MAIN STDOUT]", data.toString().trim());
            });
            browser.process().stderr?.on("data", (data) => {
                console.log("[MAIN STDERR]", data.toString().trim());
            });

            const page = await browser.firstWindow();

            // Provide the ElectronApp instance to the test
            await use({ app: browser, page });
        } finally {
            // Cleanup: Close the browser and delete the temporary database file
            if (browser) {
                await browser.close();
            }
        }
    },
    /**
     * Fixture for testing new file creation via the new-show wizard.
     * Launches the app with PLAYWRIGHT_NEW_FILE_PATH set so the main process
     * uses that path's directory as the default save location (and as the
     * save-dialog result if Browse is clicked). Pair with a matching project
     * name derived from the filename (e.g. basename without .dots).
     */
    electronAppNewFile: async ({}, use, testInfo) => {
        // Create a path for the new test file in the test output directory
        const newFilePath = path.resolve(
            testInfo.outputDir,
            "new-test-file.dots",
        );

        // Clean up any existing file before test
        if (fs.existsSync(newFilePath)) {
            fs.unlinkSync(newFilePath);
        }

        let browser: ElectronApplication | undefined;
        try {
            browser = await launchElectron(testInfo, {
                args: [
                    mainFile,
                    ".",
                    "--no-audio",
                    "--disable-audio-output",
                    "--disable-audio-input",
                ],
                env: {
                    ...PLAYWRIGHT_ENV,
                    PLAYWRIGHT_NEW_FILE_PATH: newFilePath,
                },
            });

            // Capture main process logs
            browser.process().stdout?.on("data", (data) => {
                console.log("[MAIN STDOUT]", data.toString().trim());
            });
            browser.process().stderr?.on("data", (data) => {
                console.log("[MAIN STDERR]", data.toString().trim());
            });

            const page = await browser.firstWindow();

            await use({ app: browser, page, newFilePath });
        } finally {
            if (browser) {
                await browser.close();
            }
            // Clean up the test file after test
            if (fs.existsSync(newFilePath)) {
                fs.unlinkSync(newFilePath);
            }
        }
    },
    audioFiles: async ({}, use, testInfo) => {
        // Load and apply SQL using the utility function
        await loadSqlIntoDatabase(testInfo, "audio-files.sql");
        await use({ expectedAudioFiles });
    },
});
