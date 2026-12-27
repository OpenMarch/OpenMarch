import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import { waitForField, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

/**
 * Director Mode (ADR 0021): cuts between the 3D View's cameras, made in Preview. These run a
 * release build, where nothing has to be turned on first.
 */

test.use({
    seedSql: seedShowSql({
        beats: 32,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
        pageStarts: [1, 17],
    }),
});

const cuts = (page: Page) => page.getByTestId("cameras-lane-cut-bar");

/** Preview with Director Mode on and the venue's cameras listed. */
async function direct(page: Page) {
    await waitForField(page);
    await page.getByRole("radio", { name: "Preview" }).click();
    await waitForIdle(page);
    await page.getByTestId("director-mode").click();
    // The cameras are listed once their venue is built
    await expect(page.getByTestId("director-camera-pressBox")).toBeVisible({
        timeout: 60_000,
    });
}

/** Looks through a camera in the list, then cuts to it at the playhead. */
async function cutTo(page: Page, camera: string) {
    await page
        .getByTestId(`director-camera-${camera}`)
        .getByRole("button")
        .click();
    await page.getByTestId("director-cut-here").click();
}

test("a cut made in Preview is saved, undone, and offered to Export video", async ({
    show,
}) => {
    test.setTimeout(120_000);
    const { page } = show;
    await direct(page);
    await expect(page.getByTestId("cameras-lane")).toBeVisible();
    await expect(cuts(page)).toHaveCount(0);

    await cutTo(page, "frontRow");
    await expect(cuts(page)).toHaveCount(1);
    await expect(cuts(page)).toHaveAttribute("data-camera-id", "frontRow");
    expect(await show.query("SELECT camera_id FROM cinema_shots")).toHaveLength(
        1,
    );

    await page.keyboard.press("ControlOrMeta+z");
    await expect(cuts(page)).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(cuts(page)).toHaveCount(1);

    // Turned off, the camera work goes away and the cut stays
    await page.getByTestId("director-mode").click();
    await expect(page.getByTestId("cameras-lane")).toHaveCount(0);
    await expect(page.getByTestId("director-panel")).toHaveCount(0);

    await page.getByRole("radio", { name: "Editor" }).click();
    await page.getByRole("tab", { name: "File" }).click();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("tab", { name: "Video" }).click();
    const picture = page.getByTestId("video-picture");
    await picture.click();
    await page
        .getByRole("option", { name: "Director cameras", exact: true })
        .click();
    await expect(picture).toHaveText("Director cameras");
});
