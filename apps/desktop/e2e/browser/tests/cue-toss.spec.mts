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
import {
    ROW,
    blockTexts,
    blocks,
    cueBlock,
    row as laneRow,
} from "../cueRows.mjs";

// The Toss tool, in Animate's Position tab (docs/timeline/ui.md, UI-38): while it is on, Enter
// or Toss here writes a toss on the playhead's count for everyone selected who holds a flag, a
// rifle or a sabre, each group its own toss, in one undo step. The lanes take no toss drag and
// draw no arcs (UI-39): a toss is a block like any other move. Also the two fixes that came
// with the tool: Add selected reaches only who a Position cue fits, and a typed lead-in stops
// where the cue before it ends.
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
/** What the lane had for the tool's drag before UI-39: its row, and the arc being dragged */
const row = (page: Page) => page.getByTestId("position-lane-toss-row");
const preview = (page: Page) => page.getByTestId("position-lane-toss-preview");
/** A cue's block: on the first row that draws it as a block of its own */
const bar = (page: Page, cueId: number) => cueBlock(page, "position", cueId);
/** The guard's own row in the Position lane */
const GUARD_ROW = ROW.section("Color Guard");
const pickedBars = (page: Page) =>
    page
        .locator('[data-testid="position-lane-block"][data-picked="true"]')
        .evaluateAll((all) => [
            ...new Set(
                all.flatMap((el) =>
                    (el.getAttribute("data-cue-ids") ?? "")
                        .split(",")
                        .filter(Boolean)
                        .map(Number),
                ),
            ),
        ]);
const done = (page: Page) =>
    settings(page).getByRole("button", { name: "Done with this cue" }).click();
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
    const stepBox = (await step(page).boundingBox())!;
    const tossBox = (await toss(page).boundingBox())!;
    expect(tossBox.x).toBeGreaterThanOrEqual(stepBox.x + stepBox.width);
    expect(Math.abs(tossBox.y - stepBox.y)).toBeLessThan(2);

    // On: pressed, and the settings line has the tool's own, Toss here among them. The lane
    // gets no row to drag on (UI-39)
    await toss(page).hover();
    await expect(
        page.getByRole("tooltip").filter({ hasText: "Toss here" }),
    ).toContainText(
        "While it's on, Enter or Toss here writes a toss at the playhead for everyone selected who can toss.",
    );
    await toss(page).click();
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    await expect(row(page)).toHaveCount(0);
    await expect(tossLine(page)).toBeVisible();
    await expect(page.getByTestId("cue-toss-here")).toHaveText("Toss here");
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

test("the lane takes no toss drag: a drag along it scrubs as anywhere, and a toss is a block like any other move", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    const perCount = await countWidth(page);
    await toMeasure(page, 10, 4);
    await toss(page).click();
    // Enter writes a toss of the library's two counts on the playhead's count (count 4 of the
    // page), and the tool stays on
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, GUARD]]);
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    // The toss is the picked cue: a block on the guard's row that says what it is, with an
    // end to drag. No arc
    const [first] = await positionCues(show);
    await expect(bar(page, first!.id)).toHaveAttribute("data-picked", "true");
    await expect(bar(page, first!.id)).toHaveAccessibleName(
        "Color Guard 16: Rifle single toss. Page 3, counts 4–5",
    );
    await expect(
        bar(page, first!.id).getByTestId("position-lane-cue-end"),
    ).toHaveCount(1);
    await expect(bar(page, first!.id).locator("svg")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("toss.png") });

    // With the tool on, a drag along the guard's row writes nothing and shows no arc: it is
    // the timeline's, and moves the playhead as a drag on any lane does
    await expect(row(page)).toHaveCount(0);
    const at = await playheadX(page);
    const lane = (await laneRow(page, "position", GUARD_ROW).boundingBox())!;
    const y = lane.y + lane.height / 2;
    await page.mouse.move(at + 6 * perCount + 2, y);
    await page.mouse.down();
    await page.mouse.move(at + 9 * perCount + 2, y, { steps: 10 });
    await expect(preview(page)).toHaveCount(0);
    await page.mouse.up();
    await waitForIdle(page);
    expect(await cues(show)).toHaveLength(1);
    await expect(readout(page)).not.toContainText("ct 4/16");
    await expect(toss(page)).toHaveAttribute("aria-pressed", "true");

    // Each toss is one undo step
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect.poll(async () => (await cues(show)).length).toBe(2);
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
});

test("Enter or Toss here tosses at the playhead, and with Step on it moves to the catch", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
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
    await expect(bar(page, double!.id)).toHaveAccessibleName(
        "Color Guard 16: Rifle double toss. Page 3, counts 4–5",
    );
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
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([49, "rifle.toss1", 2, null, GUARD]);
    await expect(readout(page)).toContainText("ct 2/16");
    await expect(settings(page)).toHaveCount(0);
    // So the next toss starts where this one was caught
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([51, "rifle.toss1", 2, null, GUARD]);
    await expect(readout(page)).toContainText("ct 4/16");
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
    await toMeasure(page, 4, 12);
    expect(await chipKeys(page)).toEqual(["family-flag", "family-rifle"]);

    await toss(page).click();
    await expect(rotations(page)).toBeVisible();
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    // The flags their one toss, the rifles their single
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 2, null, TWELVE],
            [13, "rifle.toss1", 2, null, FOUR],
        ]);
    // The guard's row draws the two as two bands of one block, each saying whose it is
    await expect
        .poll(() => blockTexts(page, "position", GUARD_ROW))
        .toEqual([
            "Color Guard 16: G1–4: Rifle single toss. Page 1, counts 12–13",
            "Color Guard 16: G5–16: Flag single toss. Page 1, counts 12–13",
        ]);
    await page.screenshot({ path: test.info().outputPath("mixed.png") });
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
    // Twice back to back, the two groups together are one block that says how many times,
    // and it holds the picked cues
    const again = blocks(page, "position", GUARD_ROW);
    await expect(again).toHaveCount(1);
    await expect(again).toHaveAttribute("data-kind", "repeat");
    await expect(again).toHaveAttribute("data-picked", "within");
    await page.screenshot({ path: test.info().outputPath("mixed-twice.png") });
    // The repeat is one undo step, and so is the toss for both groups
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(2);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);

    // On 2× the rifles toss a double and the flags, who have none, their single
    await page.getByTestId("cue-toss-rotations-2").click();
    await page.keyboard.press("Enter");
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
    // On the guard's row it is a block of its own that says whose it is
    await expect
        .poll(() => blockTexts(page, "position", GUARD_ROW))
        .toEqual([
            "Color Guard 16: G1–4: Rifle double toss. Page 1, counts 12–13",
        ]);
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
        page
            .locator(
                `[data-testid="position-lane-cue-lead"][data-cue-id="${present.id}"]`,
            )
            .first(),
    ).toHaveAttribute("data-counts", "2");
    await expect(blocks(page, "position")).not.toHaveCount(0);
    await expect(
        page.locator('[data-testid="position-lane-block"][data-flagged]'),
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
    await expect(blocks(page, "posture")).not.toHaveCount(0);
    await expect(
        page.locator('[data-testid="posture-lane-block"][data-flagged]'),
    ).toHaveCount(0);
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the chip is a finger's size in the Position panel, Toss here tosses, and a tap on the toss picks it", async ({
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

        // Toss here does what Enter does, on the playhead's count
        await page.getByTestId("cue-toss-here").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[37, "rifle.toss1", 2, null, GUARD]]);
        const [made] = await positionCues(show);
        await expect(bar(page, made!.id)).toHaveAttribute(
            "data-picked",
            "true",
        );
        await page.screenshot({ path: test.info().outputPath("touch.png") });

        // A finger's drag along the guard's row writes no toss (UI-39): the lane has no row
        // for the tool
        await expect(row(page)).toHaveCount(0);
        const at = await playheadX(page);
        const lane = (await laneRow(
            page,
            "position",
            GUARD_ROW,
        ).boundingBox())!;
        const y = lane.y + lane.height / 2;
        await touchDrag(
            page,
            { x: at + 6 * perCount + 1, y },
            { x: at + 9 * perCount + 1, y },
        );
        await waitForIdle(page);
        expect(await cues(show)).toHaveLength(1);

        // Done, then a tap on the toss picks it again: its settings are back in the panel
        await done(page);
        await expect(settings(page)).toHaveCount(0);
        const block = (await bar(page, made!.id).boundingBox())!;
        await tap(page, {
            x: block.x + block.width / 2,
            y: block.y + block.height / 2,
        });
        await expect(bar(page, made!.id)).toHaveAttribute(
            "data-picked",
            "true",
        );
        await expect(settings(page)).toBeVisible();
        expect(await cues(show)).toHaveLength(1);
    });
});
