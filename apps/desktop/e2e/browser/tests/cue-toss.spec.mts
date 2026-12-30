import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimate,
    tap,
    touchDrag,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";

// The Toss tool, in Animate's Position tab (docs/timeline/ui.md, UI-38): a drag along the
// selection's row in the Position lane, from the release count to the catch count, writes a toss
// for everyone selected who holds a flag, a rifle or a sabre, each group its own toss, in one
// undo step. Also the two fixes that came with it: Add selected reaches only who a Position cue
// fits, and a typed lead-in stops where the cue before it ends.
//
// 48 performers in five sections and four pages of 16 counts (`bandSeed`). A cue on beat n
// starts on count n - 1, and measure m starts on beat 4m - 3. The guard hold flags, with sabres
// for G1 to G4 on counts 24 to 31 and rifles for all of them from count 32.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    transition: number | null;
    who: string;
};
const positionCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length, transition,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'position' ORDER BY beat_id, value, id`,
    );
/** The Position cues in the show's order, as [beat, value, length, transition, who] */
const cues = async (show: Show) =>
    (await positionCues(show)).map((cue) => [
        cue.beat_id,
        cue.value.replace("builtin:", ""),
        cue.length,
        cue.transition,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");
const GUARD = ids(BAND.guard);
/** G1 to G4, who hold sabres on count 24, and the other twelve */
const FOUR = ids(BAND.guard.slice(0, 4));
const TWELVE = ids(BAND.guard.slice(4));

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const chipKeys = (page: Page) =>
    page
        .locator('[data-testid^="cue-chip-"], [data-testid^="cue-family-"]')
        .evaluateAll((all) =>
            all.map((el) =>
                el.getAttribute("data-testid")!.replace(/^cue-/, ""),
            ),
        );
const step = (page: Page) => page.getByTestId("cue-step-toggle");
const toss = (page: Page) => page.getByTestId("cue-toss-toggle");
const tossLine = (page: Page) => page.getByTestId("cue-toss-settings");
const rotations = (page: Page) => page.getByTestId("cue-toss-rotations");
const typed = (page: Page) => page.getByTestId("cue-typed-box");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
const row = (page: Page) => page.getByTestId("position-lane-toss-row");
const preview = (page: Page) => page.getByTestId("position-lane-toss-preview");
const label = (page: Page) => page.getByTestId("position-lane-toss-label");
const bar = (page: Page, cueId: number) =>
    page
        .locator(
            `[data-testid="position-lane"] [data-testid="position-lane-cue"][data-cue-id="${cueId}"]`,
        )
        .first();
const pickedBars = (page: Page) =>
    page
        .locator(
            '[data-testid="position-lane"] [data-testid="position-lane-cue"][data-picked="true"]',
        )
        .evaluateAll((all) => [
            ...new Set(all.map((el) => Number(el.getAttribute("data-cue-id")))),
        ]);
const done = (page: Page) =>
    settings(page).getByRole("button", { name: "Done with this cue" }).click();
/** The names of the rows unfolded under the Position lane's one row */
const rowNames = (page: Page) => page.getByTestId("position-lane-part-name");
const poseCounts = (page: Page) => page.getByTestId("cue-settings-counts");
const longer = (page: Page) => page.getByTestId("cue-settings-counts-more");

/** Picks a group in the who panel */
async function pickWho(page: Page, name: string, size: number) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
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
const playheadX = async (page: Page) => {
    const box = (await page.getByTestId("timeline-playhead").boundingBox())!;
    return box.x + box.width / 2;
};
/** How wide a count is in the lane: a measure is four of them */
async function countWidth(page: Page) {
    await toMeasure(page, 10, 4);
    const from = await playheadX(page);
    await goTo(page, "m11");
    await expect(readout(page)).toContainText("ct 8/16");
    return ((await playheadX(page)) - from) / 4;
}
/** Selects G1 to G4 by the number on the Sabre chip, on count 24 where only they hold one */
async function selectFour(page: Page) {
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 7, 8);
    await page.getByTestId("cue-count-sabre").click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
}
/**
 * A press on the toss row `from` counts after the playhead, dragged to `to` counts after it and
 * not let go. The pointer is a little past each count, as a hand is.
 */
async function pressRow(
    page: Page,
    perCount: number,
    from: number,
    to: number = from,
) {
    const at = await playheadX(page);
    const box = (await row(page).boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(at + from * perCount + 2, y);
    await page.mouse.down();
    if (to !== from)
        await page.mouse.move(at + to * perCount + 2, y, { steps: 10 });
}

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimate(show.page);
    await waitForIdle(show.page);
});

test("the Toss chip shows for who holds a flag, rifle or sabre, and is a mode like Step", async ({
    show,
}) => {
    const { page } = show;
    // The brass hold horns: no tool
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 10, 4);
    await expect(step(page)).toBeVisible();
    await expect(toss(page)).toHaveCount(0);

    // The guard hold rifles here: the chip is beside Step, off
    await pickWho(page, "Color Guard", 16);
    await expect(toss(page)).toHaveText("Toss");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "false");
    await expect(row(page)).toHaveCount(0);
    const stepBox = (await step(page).boundingBox())!;
    const tossBox = (await toss(page).boundingBox())!;
    expect(tossBox.x).toBeGreaterThanOrEqual(stepBox.x + stepBox.width);
    expect(Math.abs(tossBox.y - stepBox.y)).toBeLessThan(2);

    // On: pressed, the lane's row takes a drag, and the settings line has the tool's own
    await toss(page).click();
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    await expect(row(page)).toBeVisible();
    await expect(tossLine(page)).toBeVisible();
    // Rifles have a double, so Rotations shows, on 1×
    await expect(rotations(page)).toBeVisible();
    await expect(page.getByTestId("cue-toss-rotations-1")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await page.screenshot({ path: test.info().outputPath("on.png") });
    // Pressed again it is off
    await toss(page).click();
    await expect(toss(page)).toHaveAttribute("aria-pressed", "false");
    await expect(row(page)).toHaveCount(0);
    await expect(tossLine(page)).toHaveCount(0);

    // Its key turns it on, and Escape leaves it
    await page.mouse.click(700, 450);
    await pickWho(page, "Color Guard", 16);
    await page.keyboard.press("t");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "false");

    // Where they hold flags there is one toss, so no Rotations
    await toMeasure(page, 4, 12);
    await toss(page).click();
    await expect(tossLine(page)).toBeVisible();
    await expect(rotations(page)).toHaveCount(0);
    // The palette has the tool under its name
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("toss tool");
    await expect(
        page.getByRole("option", { name: /Turn the Toss tool off/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
});

test("a drag from the release count to the catch count writes one toss, and a click one of its own counts", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    const perCount = await countWidth(page);
    await toMeasure(page, 10, 4);
    await toss(page).click();
    await expect(row(page)).toBeVisible();

    // Pressed on count 36 (count 4 of the page) and dragged three counts on
    await pressRow(page, perCount, 0, 3);
    await expect(preview(page)).toHaveAttribute("data-from", "36");
    await expect(preview(page)).toHaveAttribute("data-to", "39");
    await expect(label(page)).toHaveText("Release 4 · catch 7 · 3 counts");
    await page.screenshot({ path: test.info().outputPath("drag.png") });
    // The drag is the tool's: the playhead stays, and nothing is selected by a marquee
    await expect(readout(page)).toContainText("ct 4/16");
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 3, null, GUARD]]);
    await expect(preview(page)).toHaveCount(0);
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    // The toss is the picked cue, drawn as an arc with its short name, and the tool stays on
    const [first] = await positionCues(show);
    await expect(bar(page, first!.id)).toHaveAttribute("data-picked", "true");
    await expect(bar(page, first!.id)).toHaveAttribute("data-toss", "1×");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    await expect(readout(page)).toContainText("ct 4/16");

    // Dragged from the catch back to the release reads the same
    await pressRow(page, perCount, 9, 6);
    await expect(label(page)).toHaveText("Release 10 · catch 13 · 3 counts");
    // Escape gives up the drag and keeps the tool
    await page.keyboard.press("Escape");
    await expect(preview(page)).toHaveCount(0);
    await page.mouse.up();
    await waitForIdle(page);
    expect(await cues(show)).toHaveLength(1);
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");

    // A click with no drag is a toss of the library's two counts
    await pressRow(page, perCount, 6);
    await expect(preview(page)).toHaveAttribute("data-to", "44");
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.toss1", 3, null, GUARD],
            [43, "rifle.toss1", 2, null, GUARD],
        ]);

    // Each toss is one undo step
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
});

test("without a drag: Enter or Toss here tosses at the playhead, and with Step on it moves to the catch", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    const perCount = await countWidth(page);
    await toMeasure(page, 10, 4);
    await toss(page).click();
    // Rotations on 2×: the rifles' double toss, never read from how long it is
    await page.getByTestId("cue-toss-rotations-2").click();
    await expect(page.getByTestId("cue-toss-rotations-2")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss2", 2, null, GUARD]]);
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    const [double] = await positionCues(show);
    await expect(bar(page, double!.id)).toHaveAttribute("data-toss", "2×");
    await done(page);

    // The button says the same, for a tablet with no Enter
    await toMeasure(page, 12, 12);
    await page.getByTestId("cue-toss-here").click();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([45, "rifle.toss2", 2, null, GUARD]);
    await done(page);

    // With Step on, a toss leaves the playhead on its catch and nothing picked
    await page.getByTestId("cue-toss-rotations-1").click();
    await step(page).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");
    await toMeasure(page, 13, 16);
    await pressRow(page, perCount, 0, 4);
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([49, "rifle.toss1", 4, null, GUARD]);
    await expect(readout(page)).toContainText("ct 4/16");
    await expect(settings(page)).toHaveCount(0);
    // So the next toss starts where this one was caught
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([53, "rifle.toss1", 2, null, GUARD]);
    await expect(readout(page)).toContainText("ct 6/16");
});

test("a selection holding flags and rifles gets a toss each, in one undo step, typed too", async ({
    show,
}) => {
    const { page } = show;
    // G1 to G4 take rifles on count 12, while the other twelve keep their flags
    await selectFour(page);
    await toMeasure(page, 4, 12);
    await tab(page, "Equipment").click();
    await chip(page, "rifle").click();
    await waitForIdle(page);
    await tab(page, "Position").click();
    await pickWho(page, "Color Guard", 16);
    const perCount = await countWidth(page);
    await toMeasure(page, 4, 12);
    expect(await chipKeys(page)).toEqual(["family-flag", "family-rifle"]);

    await toss(page).click();
    await expect(rotations(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("mixed.png") });
    await pressRow(page, perCount, 0, 2);
    await expect(label(page)).toHaveText("Release 12 · catch 14 · 2 counts");
    await page.mouse.up();
    await waitForIdle(page);
    // The flags their one toss, the rifles their single
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 2, null, TWELVE],
            [13, "rifle.toss1", 2, null, FOUR],
        ]);
    // Unfolded, each group's toss is on a row named by what they hold and how many they are,
    // as the group's chip is: not two rows both called Hand-picked
    await expect(rowNames(page)).toHaveText([/^Flag\s*12$/, /^Rifle\s*4$/]);
    // Both are picked, so what comes next (a length, Repeat, the trash) is for the whole toss
    const both = (await positionCues(show)).map((cue) => cue.id);
    await expect
        .poll(async () => (await pickedBars(page)).sort((a, b) => a - b))
        .toEqual([...both].sort((a, b) => a - b));
    await page.getByTestId("cue-settings-times").fill("2");
    await page.getByTestId("cue-settings-repeat-run").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 2, null, TWELVE],
            [13, "rifle.toss1", 2, null, FOUR],
            [15, "flag.toss1", 2, null, TWELVE],
            [15, "rifle.toss1", 2, null, FOUR],
        ]);
    // Each group's tosses stay on its own row, however many there are
    await expect(rowNames(page)).toHaveText([/^Flag\s*12$/, /^Rifle\s*4$/]);
    await expect(
        page
            .getByTestId("position-lane-part")
            .nth(1)
            .getByTestId("position-lane-cue"),
    ).toHaveCount(2);
    // The repeat is one undo step, and so is the toss for both groups
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(2);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);

    // On 2× the rifles toss a double and the flags, who have none, their single
    await page.getByTestId("cue-toss-rotations-2").click();
    await pressRow(page, perCount, 0);
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 2, null, TWELVE],
            [13, "rifle.toss2", 2, null, FOUR],
        ]);
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
    await page.keyboard.press("Escape");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "false");

    // Typed, "toss" is every group's toss, and the box says both
    await typed(page).click();
    await page.keyboard.type("toss 3");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Flag single toss and Rifle single toss for 3 counts",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 3, null, TWELVE],
            [13, "rifle.toss1", 3, null, FOUR],
        ]);
    // A full name is still one group's
    await page.keyboard.press("Escape");
    if (await settings(page).count()) await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
    await typed(page).click();
    await page.keyboard.type("rifle double toss");
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[13, "rifle.toss2", 2, null, FOUR]]);
    // The row's name selects its performers, as a section's row does
    await expect(rowNames(page)).toHaveText([/^Rifle\s*4$/]);
    await rowNames(page).first().click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
});

test("Add selected on a Position cue reaches only who its value fits, and says so when nobody does", async ({
    show,
}) => {
    const { page } = show;
    // A rifle toss for G1 to G4 alone, on count 36
    await selectFour(page);
    await toMeasure(page, 10, 4);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, FOUR]]);
    await done(page);
    const [cue] = await positionCues(show);

    // Picked, then everyone selected: the toss is added for the other twelve with rifles, not
    // for the band, who hold horns and drums
    const more = page.getByTestId("cue-settings-more");
    const add = page.getByTestId("cue-menu-cueAddSelected");
    await bar(page, cue!.id).click();
    await pickWho(page, "Everyone", 48);
    await expect(settings(page)).toBeVisible();
    await more.click();
    await expect(add).not.toHaveAttribute("aria-disabled", "true");
    await add.click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, GUARD]]);
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, FOUR]]);

    // The brass hold no rifle: nothing to add, and the entry says why
    await pickWho(page, "Color Guard", 16);
    await bar(page, cue!.id).click();
    await pickWho(page, "Brass", BRASS.length);
    await expect(settings(page)).toBeVisible();
    await more.click();
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await add.hover();
    await expect(
        page.getByTestId("cue-menu-cueAddSelected-reason-tip"),
    ).toContainText("Nobody selected holds what this is for");
    await page.screenshot({ path: test.info().outputPath("add.png") });
    await page.keyboard.press("Escape");
});

test("a typed lead-in stops where the cue before it ends, and says it was shortened", async ({
    show,
}) => {
    const { page } = show;
    // A toss on counts 36 and 37, caught on 38
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await done(page);

    // Present arms on count 40, asked to change over four counts: only two are free
    await toMeasure(page, 11, 8);
    await typed(page).click();
    await page.keyboard.type("present 4");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Present over 2 counts",
    );
    await expect(page.getByTestId("cue-typed-cut")).toHaveText(
        "Shortened from 4 counts: it can't start before the cue before it ends",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.toss1", 2, null, GUARD],
            [41, "rifle.present", null, 3, GUARD],
        ]);
    // The lane draws the two counts it has, and neither cue is flagged
    const present = (await positionCues(show)).at(-1)!;
    await expect(
        page.locator(
            `[data-testid="position-lane-cue-lead"][data-cue-id="${present.id}"]`,
        ),
    ).toHaveAttribute("data-counts", "2");
    await expect(
        page.locator(
            '[data-testid="position-lane"] [data-testid="position-lane-cue"][data-flagged="true"]',
        ),
    ).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("lead.png") });

    // The settings line's counts have the same limit: at two, + is greyed out and says why,
    // and however fast it is clicked nothing longer is written
    await expect(poseCounts(page)).toHaveValue("2");
    await expect(longer(page)).toHaveAttribute("aria-disabled", "true");
    // (Forced: Playwright won't click what says it is disabled)
    await longer(page).click({ force: true });
    await longer(page).click({ force: true });
    // Pointed at afresh: a tooltip stays away from a control that was just pressed
    await page.mouse.move(700, 450);
    await longer(page).hover({ force: true });
    await expect(page.getByRole("tooltip")).toContainText(
        "It can't start before the cue before it ends",
    );
    await page.screenshot({ path: test.info().outputPath("limit.png") });
    await waitForIdle(page);
    expect((await cues(show)).at(-1)).toEqual([
        41,
        "rifle.present",
        null,
        3,
        GUARD,
    ]);
    // One count shorter, + works again, as far as the limit: two quick clicks are one count
    await settings(page)
        .getByRole("button", { name: "One count shorter" })
        .click();
    await expect(poseCounts(page)).toHaveValue("1");
    await expect(longer(page)).not.toHaveAttribute("aria-disabled", "true");
    await longer(page).click();
    await longer(page).click({ force: true });
    await expect(poseCounts(page)).toHaveValue("2");
    // A number typed past the limit is shortened to it
    await poseCounts(page).fill("0");
    await poseCounts(page).press("Enter");
    // (Saved before the next number is typed: a snap is the value's own, stored as none)
    await expect.poll(async () => (await cues(show)).at(-1)?.[3]).toBeNull();
    await expect(poseCounts(page)).toHaveValue("0");
    await expect(longer(page)).not.toHaveAttribute("aria-disabled", "true");
    await poseCounts(page).fill("6");
    await poseCounts(page).press("Enter");
    await expect(poseCounts(page)).toHaveValue("2");
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([41, "rifle.present", null, 3, GUARD]);

    // Right on a catch count nothing is free: it is written as a snap, and the box says so.
    // Step leaves the playhead on the catch of the toss typed
    await done(page);
    await toMeasure(page, 12, 12);
    await step(page).click();
    await typed(page).click();
    await page.keyboard.type("toss");
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 14/16");
    await page.keyboard.type("port 4");
    // (No "over": no count is free before it)
    await expect(page.getByTestId("cue-typed-says")).toContainText("Port arms");
    await expect(page.getByTestId("cue-typed-says")).not.toContainText("over");
    await expect(page.getByTestId("cue-typed-cut")).toHaveText(
        "Shortened from 4 counts: it can't start before the cue before it ends",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).slice(-2))
        .toEqual([
            [45, "rifle.toss1", 2, null, GUARD],
            [47, "rifle.portArms", null, null, GUARD],
        ]);
});

test("a chip's own change is cut to the room it has, and a word typed alone says so", async ({
    show,
}) => {
    const { page } = show;
    const postureCues = async () =>
        (
            await show.query<CueRow>(
                `SELECT id, beat_id, value, length, transition, '' AS who
                 FROM cues c WHERE type = 'posture' ORDER BY beat_id, id`,
            )
        ).map((cue) => [
            cue.beat_id,
            cue.value.replace("builtin:", ""),
            cue.transition,
        ]);
    await pickWho(page, "Color Guard", 16);
    await tab(page, "Posture").click();
    await toMeasure(page, 10, 4);
    // With Step on each entry lands a count after the last: a kneel on count 36, which has
    // its own two counts to change over, up again on 37, and a kneel on 38 with one count free
    await step(page).click();
    await chip(page, "postureKneel").click();
    await expect(readout(page)).toContainText("ct 5/16");
    await chip(page, "postureNeutral").click();
    await expect(readout(page)).toContainText("ct 6/16");
    await typed(page).click();
    await page.keyboard.type("kneel");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Kneel over 1 count",
    );
    await expect(page.getByTestId("cue-typed-cut")).toHaveText(
        "Shortened from 2 counts: it can't start before the cue before it ends",
    );
    await page.keyboard.press("Escape");
    await chip(page, "postureKneel").click();
    // A chip still steps one count
    await expect(readout(page)).toContainText("ct 7/16");
    await waitForIdle(page);
    // The first kneel keeps the value's own change (nothing stored); the second is over one count
    await expect.poll(postureCues).toEqual([
        [37, "posture.kneel", null],
        [38, "posture.neutral", null],
        [39, "posture.kneel", 2],
    ]);
    await expect(
        page.locator(
            '[data-testid="posture-lane"] [data-testid="posture-lane-cue"][data-flagged="true"]',
        ),
    ).toHaveCount(0);
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the chip is a finger's size in the Position panel, and a finger's drag along the row writes a toss", async ({
        show,
    }) => {
        const { page } = show;
        await tab(page, "Select").click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: /^Color Guard/ })
            .first()
            .click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
        await tab(page, "Position").click();
        const perCount = await countWidth(page);
        await toMeasure(page, 10, 4);

        // Beside Step in the panel, both a finger's size
        const panel = page.getByTestId("toolbar-panel");
        await expect(panel.getByTestId("cue-toss-toggle")).toBeVisible();
        const box = (await toss(page).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await toss(page).click();
        await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
        const here = (await page.getByTestId("cue-toss-here").boundingBox())!;
        expect(here.height).toBeGreaterThanOrEqual(44);

        // A finger down six counts after the playhead and dragged three counts on. (On the
        // playhead itself a finger takes the playhead, as everywhere on the timeline)
        const at = await playheadX(page);
        const lane = (await row(page).boundingBox())!;
        const y = lane.y + lane.height / 2;
        await touchDrag(
            page,
            { x: at + 6 * perCount + 1, y },
            { x: at + 9 * perCount + 1, y },
        );
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[43, "rifle.toss1", 3, null, GUARD]]);
        // The finger's drag was the tool's: the playhead is where it was
        await expect(readout(page)).toContainText("ct 4/16");
        await page.screenshot({ path: test.info().outputPath("touch.png") });

        // The row is thinner than a finger, so a finger just under it is still the row's: on
        // bare lane there, eight px below the strip. The row is drawn no taller for it
        expect(lane.height).toBe(24);
        await done(page);
        const under = lane.y + lane.height + 8;
        await touchDrag(
            page,
            { x: at + 11 * perCount + 1, y: under },
            { x: at + 13 * perCount + 1, y: under },
        );
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [43, "rifle.toss1", 3, null, GUARD],
                [48, "rifle.toss1", 2, null, GUARD],
            ]);
        await expect(readout(page)).toContainText("ct 4/16");
        await done(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await cues(show)).length).toBe(1);

        // What is around the row keeps its own presses. A toss for four of the sixteen is on
        // a row of its own under the strip, inside the strip's finger height: a finger on
        // that bar picks it, and draws no toss over it
        await toMeasure(page, 7, 8);
        await page.getByTestId("cue-count-sabre").click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
        await toMeasure(page, 13, 16);
        await page.getByTestId("cue-toss-here").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [43, "rifle.toss1", 3, null, GUARD],
                [49, "rifle.toss1", 2, null, FOUR],
            ]);
        await done(page);
        await tab(page, "Select").click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: /^Color Guard/ })
            .first()
            .click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
        await tab(page, "Position").click();
        await expect(rowNames(page)).toHaveText([/^Rifle\s*4$/]);
        const four = page
            .getByTestId("position-lane-part")
            .getByTestId("position-lane-cue");
        const strip = (await row(page).boundingBox())!;
        const under4 = (await four.boundingBox())!;
        expect(under4.y - (strip.y + strip.height)).toBeLessThan(6);
        await tap(page, { x: under4.x + under4.width / 2, y: under4.y + 3 });
        await expect(four).toHaveAttribute("data-picked", "true");
        await waitForIdle(page);
        expect((await cues(show)).length).toBe(2);
        await done(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await cues(show)).length).toBe(1);
        await toMeasure(page, 10, 4);

        // Toss here does what Enter does, on the playhead's count
        await page.getByTestId("cue-toss-here").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [37, "rifle.toss1", 2, null, GUARD],
                [43, "rifle.toss1", 3, null, GUARD],
            ]);
    });
});
