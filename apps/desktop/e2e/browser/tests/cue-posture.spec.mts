import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimate,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { cueBlock } from "../cueRows.mjs";

// The Posture tab, in Animate (docs/timeline/ui.md, UI-36): the body's posture, which every
// performer can take whatever they hold. Kneel changes over its own two counts unless told
// otherwise, and standing again is a snap.
//
// 48 performers in five sections and four pages of 16 counts (`bandSeed`). A cue on beat n
// starts on count n - 1, and measure m starts on beat 4m - 3.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    transition: number | null;
    who: string;
};
const postureCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length, transition,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'posture' ORDER BY id`,
    );
/** The Posture cues as [beat, value, length, transition, who] */
const cues = async (show: Show) =>
    (await postureCues(show)).map((cue) => [
        cue.beat_id,
        cue.value.replace("builtin:posture.", ""),
        cue.length,
        cue.transition,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const count = (page: Page, key: string) => page.getByTestId(`cue-count-${key}`);
const step = (page: Page) => page.getByTestId("cue-step-toggle");
const typed = (page: Page) => page.getByTestId("cue-typed-box");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
const poseCounts = (page: Page) => page.getByTestId("cue-settings-counts");
const does = (page: Page) => page.getByTestId("selection-does-posture");
/** A cue's block: on the first row that draws it as a block of its own */
const bar = (page: Page, cueId: number) => cueBlock(page, "posture", cueId);
const done = (page: Page) =>
    settings(page).getByRole("button", { name: "Done with this cue" }).click();

async function pickWho(page: Page, name: string, size: number) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
        // A group picked before is listed again under the recent ones
        .first()
        .click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(size);
}
/** The playhead on the first count of a measure, from the start (UI-26) */
async function toMeasure(page: Page, measure: number, countInPage: number) {
    await goTo(page, "m1");
    await goTo(page, `m${measure}`);
    await expect(readout(page)).toContainText(`ct ${countInPage}/16`);
}
const selectedIds = (page: Page) =>
    page.evaluate(() =>
        [...window.fieldTest!.selection()].sort((a, b) => a - b),
    );
const pipTally = (page: Page) =>
    page.evaluate(() => {
        const tally: Record<string, number> = {};
        for (const m of window.fieldTest!.marchers())
            if (m.equipmentPip)
                tally[m.equipmentPip] = (tally[m.equipmentPip] ?? 0) + 1;
        return tally;
    });

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimate(show.page);
    await waitForIdle(show.page);
    await tab(show.page, "Posture").click();
    await expect(tab(show.page, "Posture")).toHaveAttribute(
        "aria-selected",
        "true",
    );
});

test("Kneel is set for the selection, over its own two counts, and shows in the lane, the readout and on the field", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    await toMeasure(page, 10, 4);
    // Neutral is what they do with no cue
    await expect(chip(page, "postureNeutral")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await expect(chip(page, "postureKneel")).toHaveText("Kneel");
    await expect(page.getByTestId("cue-hint")).toHaveCount(0);

    await chip(page, "postureKneel").click();
    await waitForIdle(page);
    // Stored with no transition: the value's own
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "kneel", null, null, ids(BAND.trumpets)]]);
    const [kneel] = await postureCues(show);
    await expect(chip(page, "postureKneel")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    // A kneel shows only while they hold: the tab says so
    await expect(page.getByTestId("cue-hint")).toHaveText(
        "A kneel shows on the counts where they hold. While they travel, they stand.",
    );
    const line = page.getByTestId("cue-settings-pose");
    await expect(line).toHaveAttribute("data-sort", "lasting");
    await expect(line).toContainText("Over");
    await expect(poseCounts(page)).toHaveValue("2");
    await expect(bar(page, kneel!.id)).toHaveAttribute("data-picked", "true");
    await expect(
        page
            .locator(
                `[data-testid="posture-lane-cue-lead"][data-cue-id="${kneel!.id}"]`,
            )
            .first(),
    ).toHaveAttribute("data-counts", "2");
    await expect(does(page)).toHaveText("Kneel");
    // The pointer off the chips, which preview what they would set
    await page.mouse.move(700, 450);
    await expect.poll(() => pipTally(page)).toEqual({ pose1: 12 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: test.info().outputPath("kneel.png") });

    // A snap is stored as one count, since it isn't the kneel's own
    await poseCounts(page).fill("0");
    await poseCounts(page).press("Enter");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "kneel", null, 1, ids(BAND.trumpets)]]);
    await expect(line).toContainText("Snap");

    // Undo brings the lead-in back, then takes the cue away
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "kneel", null, null, ids(BAND.trumpets)]]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => cues(show)).toEqual([]);
    await expect(does(page)).toHaveCount(0);
    await expect.poll(() => pipTally(page)).toEqual({});
});

test("typed: kneel with counts, then stand, and with Step on each steps", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await step(page).click();
    await typed(page).click();
    await page.keyboard.type("kneel 4");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Kneel over 4 counts",
    );
    await expect(page.getByTestId("cue-typed-steps")).toHaveText(
        "Then steps 4 counts",
    );
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 8/16");
    await page.keyboard.type("stand");
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 9/16");
    await page.keyboard.type("kneel");
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 10/16");
    await page.keyboard.type("neutral 2");
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 12/16");
    const guard = ids(BAND.guard);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "kneel", null, 5, guard],
            [41, "neutral", null, null, guard],
            [42, "kneel", null, null, guard],
            [43, "neutral", null, 3, guard],
        ]);
    await expect(settings(page)).toHaveCount(0);
});

test("the chips count who kneels, the number selects them, and Neutral brings them back", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    await toMeasure(page, 10, 4);
    await chip(page, "postureKneel").click();
    await waitForIdle(page);
    await done(page);

    await pickWho(page, "Brass", BRASS.length);
    await expect(count(page, "postureKneel")).toHaveText("12");
    await expect(count(page, "postureNeutral")).toHaveText("14");
    await expect(does(page)).toHaveText("Neutral 14 · Kneel 12");
    await count(page, "postureKneel").click();
    await expect.poll(() => selectedIds(page)).toEqual([...BAND.trumpets]);

    // Later, Neutral for the brass: the trumpets stand, and the rest have it already
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 12, 12);
    await chip(page, "postureNeutral").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "kneel", null, null, ids(BAND.trumpets)],
            [45, "neutral", null, null, ids(BRASS)],
        ]);
    await expect(does(page)).toHaveCount(0);
    await expect(count(page, "postureKneel")).toHaveCount(0);
});
