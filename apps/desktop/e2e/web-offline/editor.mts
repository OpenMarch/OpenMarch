// cspell:words filechooser
import { expect, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_META_NAME, cacheNames } from "../../web/offline/protocol";
import type { Version } from "./versions.mjs";

/** Steps a person takes in the web editor, and what it says and stores */

const blankShow = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../electron/database/migrations/_blank.dots",
);

/** A first visit: opens the editor from `origin` with a new show, which the browser then keeps */
export async function visitWithNewShow(page: Page, origin: string) {
    await page.goto(origin);
    await page.getByRole("button", { name: "Skip setup" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open File" }).click();
    await (await chooser).setFiles(blankShow);
    // Opening a show reloads the page into it
    await expectSaved(page);
}

/** The title bar says the open show's latest changes are stored in the browser */
const expectSaved = (page: Page) =>
    expect(page.getByTestId("web-save-status")).toContainText(
        "Saved in this browser",
    );

/** Opens the list of marchers, unless it's open */
async function openMarchers(page: Page) {
    const panel = page.getByRole("heading", { name: "Marchers", exact: true });
    if (!(await panel.isVisible()))
        await page.locator("#sidebar-launcher-marchers").click();
    await expect(panel).toBeVisible();
}

/** The show has exactly the marchers `drillNumbers` */
export async function expectMarchers(page: Page, drillNumbers: string[]) {
    await openMarchers(page);
    await expect(
        page.getByRole("button", { name: /^More options for / }),
    ).toHaveCount(drillNumbers.length);
    for (const drillNumber of drillNumbers)
        await expect(
            page.getByRole("button", {
                name: `More options for ${drillNumber}`,
            }),
        ).toBeVisible();
}

/** Adds one baritone, `drillNumber`, and waits until the browser has stored it */
export async function addBaritone(page: Page, drillNumber: string) {
    await openMarchers(page);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const form = page.locator("#marcherForm");
    await form.getByRole("combobox").click();
    await page.getByRole("option", { name: "Baritone", exact: true }).click();
    await form.getByRole("spinbutton", { name: "Quantity" }).fill("1");
    await page.getByTestId("create-marcher-button").click();
    await expect(
        page.getByRole("button", { name: `More options for ${drillNumber}` }),
    ).toBeVisible();
    // The worker says "Saving…" before it answers the edit, so by the time the marcher is listed
    // this can't be the "Saved" from before it
    await expectSaved(page);
}

/** Opens Settings › General for `use`, then closes it */
export async function inSettings(page: Page, use: () => Promise<void>) {
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await use();
    await page.getByRole("button", { name: "Close settings" }).click();
}

/** Settings says `text` */
export const expectInSettings = (page: Page, text: string) =>
    expect(page.getByText(text)).toBeVisible();

/** The whole version is on this device, the 3D View's files too */
export const expectReadyOffline = (page: Page) =>
    inSettings(page, () =>
        expect(page.getByText("Ready.", { exact: true })).toBeVisible(),
    );

/** Chooses Check for updates, once nothing is downloading */
export const checkForUpdates = (page: Page) =>
    page.getByTestId("settings-check-for-updates").click();

/** Chooses Update now in the title bar */
export async function updateNow(page: Page) {
    await page.getByTestId("update-pill").click();
    await page.getByTestId("update-now").click();
}

/** The page is `version`'s */
export const expectRunning = (page: Page, version: Version) =>
    expect(page.locator(`meta[name="${BUILD_META_NAME}"]`)).toHaveAttribute(
        "content",
        version.id,
    );

/** The files the service worker and the page stored, by their path on the site */
export async function storedFiles(page: Page): Promise<string[]> {
    const scope = `${new URL(page.url()).origin}/`;
    const names = Object.values(cacheNames(scope));
    const urls = await page.evaluate(async (names) => {
        const urls: string[] = [];
        for (const name of names) {
            // Opening one that isn't there would make it
            if (!(await caches.has(name))) continue;
            const cache = await caches.open(name);
            urls.push(...(await cache.keys()).map(({ url }) => url));
        }
        return urls;
    }, names);
    return urls.map((url) => url.slice(scope.length));
}
