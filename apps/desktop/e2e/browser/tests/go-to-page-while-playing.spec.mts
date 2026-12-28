import type { Locator } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import { goTo, waitForField, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

/**
 * While the show plays, a page's box and Go to with a page jump playback to that page, as a click
 * on the ruler, the page buttons and Go to with a measure do (docs/timeline/ui.md).
 */

// Page 3 is measures 9 to 12
test.use({
    seedSql: seedShowSql({
        beats: 48,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29, 33, 37, 41, 45],
        pageStarts: [1, 17, 33],
    }),
});

/** Playback landed near the page's first count, and plays on from there */
async function expectPlayingFromPage3(readout: Locator) {
    await expect(readout).toContainText(/Pg 3\D+ct [1-4]\/8/, {
        timeout: 3000,
    });
    await expect(readout).toContainText(/Pg 3\D+ct [5-8]\/8/);
}

for (const [how, where] of [
    ["Go to with a measure (control)", "m9"],
    ["a click on the page's box", null],
    ["Go to with a page", "p3"],
] as const)
    test(`${how} jumps playback to page 3`, async ({ show }) => {
        const { page } = show;
        await waitForField(page);
        await waitForIdle(page);
        const readout = page.getByTestId("timeline-readout");
        await page.keyboard.press("Space");
        await expect(readout).toContainText(/ct [2-4]\/16/);
        if (where) await goTo(page, where);
        else
            await page
                .getByRole("button", { name: "Page 3", exact: true })
                .and(page.locator("[data-timeline-range-page]"))
                .click();
        await expectPlayingFromPage3(readout);
    });

test("a click on the page's box jumps playback in Preview too", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await page.getByRole("radio", { name: "Preview" }).click();
    await waitForIdle(page);
    const readout = page.getByTestId("timeline-readout");
    await page.keyboard.press("Space");
    await expect(readout).toContainText(/ct [2-4]\/16/);
    await page
        .getByRole("button", { name: "Page 3", exact: true })
        .and(page.locator("[data-timeline-range-page]"))
        .click();
    await expectPlayingFromPage3(readout);
});
