// import { defineConfig, devices } from "@playwright/test";

// export default defineConfig({
//     testDir: "./e2e",
//     maxFailures: 2,
// });

import { defineConfig } from "@playwright/test";
import type { Target } from "./e2e/browser/fixtures.mjs";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig<{ touchScreen: boolean }, { target: Target }>({
    testDir: "./e2e",
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    reporter: [process.env.CI ? ["dot"] : ["list", "html"]],
    use: {
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },
    outputDir: "./playwright-report",
    projects: [
        {
            // The packaged app. Needs `build:electron` and a display.
            name: "electron",
            testDir: "./e2e/tests",
            fullyParallel: true,
        },
        {
            // The renderer in headless Chromium against the real database
            // handlers (see e2e/browser/README.md). Needs `build:browser`.
            name: "browser",
            testDir: "./e2e/browser/tests",
            fullyParallel: true,
            use: { target: "browser" },
        },
        {
            // The browser scenarios on a touch screen (touch points, a coarse
            // pointer, no hover), still driven by the mouse: the app lays
            // itself out for touch. For no-regression runs of mouse
            // scenarios with touch emulation on (docs/conventions/tablet-parity.md).
            // Needs `build:browser`.
            name: "browser-touch",
            testDir: "./e2e/browser/tests",
            fullyParallel: true,
            use: { target: "browser", touchScreen: true },
        },
        {
            // The same scenarios in the packaged app, to catch the browser
            // harness drifting from Electron. Needs `build` and a display.
            name: "electron-scenarios",
            testDir: "./e2e/browser/tests",
            fullyParallel: true,
            use: { target: "electron" },
        },
        {
            // Render captures of the field, compared run to run
            // (e2e/browser/render/README.md). Writes images; needs `build:browser`.
            name: "render",
            testDir: "./e2e/browser/render",
            use: { target: "browser" },
            timeout: 120_000,
        },
        {
            // The real web editor and its service worker, offline and through
            // updates (e2e/web-offline/README.md). Needs `build:web-offline`.
            name: "web-offline",
            testDir: "./e2e/web-offline/tests",
            fullyParallel: true,
            timeout: 120_000,
            expect: { timeout: 30_000 },
            use: {
                viewport: { width: 1600, height: 1000 },
                // A version that takes over by itself can hang a reload
                navigationTimeout: 30_000,
                // Nothing but the test's own site. Not with a Playwright route,
                // which would come between the service worker and the site
                launchOptions: {
                    args: [
                        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                    ],
                },
            },
        },
    ],
});
