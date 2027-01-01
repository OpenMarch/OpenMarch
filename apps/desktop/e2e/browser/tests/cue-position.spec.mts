import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    clickMarcher,
    goTo,
    showAnimate,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
    toolbarTabNames,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { ROW, blocks, cueBlock, row } from "../cueRows.mjs";
import { addLine } from "../cueAdd.mjs";

// The Position tab, in Animate (docs/timeline/ui.md, UI-36): how performers hold what they hold.
// Its choices come from the cue library, in groups by what is held, and a choice is written only
// for the performers it fits on that count. A lasting position changes over a lead-in of counts;
// a toss or spin takes its own counts.
//
// 48 performers in five sections and four pages of 16 counts (`bandSeed`). A cue on beat n
// starts on count n - 1, and measure m starts on beat 4m - 3. What they hold: the brass their
// horns (nothing on counts 20 to 27), the snares their drums, and the guard flags, with sabres
// for G1 to G4 on counts 24 to 31 and rifles for all of them from count 32.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    transition: number | null;
    settings_json: string;
    who: string;
};
const positionCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length, transition, settings_json,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'position' ORDER BY id`,
    );
/** The Position cues as [beat, value, length, transition, who] */
const cues = async (show: Show) =>
    (await positionCues(show)).map((cue) => [
        cue.beat_id,
        cue.value.replace("builtin:", ""),
        cue.length,
        cue.transition,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const family = (page: Page, key: string) =>
    page.getByTestId(`cue-family-${key}`);
const chipKeys = (page: Page) =>
    page
        .locator('[data-testid^="cue-chip-"], [data-testid^="cue-family-"]')
        .evaluateAll((all) =>
            all.map((el) =>
                el.getAttribute("data-testid")!.replace(/^cue-/, ""),
            ),
        );
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
const poseCounts = (page: Page) => page.getByTestId("cue-settings-counts");
const does = (page: Page) => page.getByTestId("selection-does-position");
/** Every block the Position lane draws */
const bars = (page: Page) => blocks(page, "position");
/** A cue's block: on the first row that draws it as a block of its own */
const bar = (page: Page, cueId: number) => cueBlock(page, "position", cueId);
const done = (page: Page) =>
    settings(page).getByRole("button", { name: "Done with this cue" }).click();

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, size: number) =>
    pickWhoIn(page, name, { size });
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
/** How many performers have each Position pip on the field */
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
});

test("Animate opens on Position, the first cue tab, and lists what fits who is selected", async ({
    show,
}) => {
    const { page } = show;
    expect(await toolbarTabNames(page)).toEqual([
        "Position",
        "Posture",
        "Facing",
        "Equipment",
        "Visible",
    ]);
    await expect(tab(page, "Position")).toHaveAttribute(
        "aria-selected",
        "true",
    );

    // Brass alone: the horn positions as plain chips, and the one they have with no cue pressed
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 10, 4);
    expect(await chipKeys(page)).toEqual([
        "chip-hornUp",
        "chip-hornDown",
        "chip-hornTrail",
    ]);
    await expect(chip(page, "hornUp")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "hornDown")).toHaveAttribute(
        "aria-pressed",
        "false",
    );
    await expect(chip(page, "hornDown")).toHaveText("Horns down");
    // Each value the lane draws has its color on its chip
    await expect(page.getByTestId("cue-dot-hornDown")).toBeVisible();

    // The guard alone, holding rifles: the rifle's positions, its spin and its toss
    await pickWho(page, "Color Guard", 16);
    expect(await chipKeys(page)).toEqual([
        "chip-riflePortArms",
        "chip-riflePresent",
        "chip-rifleDropSpin",
        "chip-rifleToss1",
    ]);
    // One Toss for the rifle: how many rotations is the toss's own setting
    await expect(chip(page, "rifleToss1")).toHaveText("Toss");
    await expect(chip(page, "riflePortArms")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    // Earlier they hold flags, and the chips follow the count
    await toMeasure(page, 4, 12);
    expect(await chipKeys(page)).toEqual([
        "chip-flagSet",
        "chip-flagPort",
        "chip-flagDropSpin",
        "chip-flagToss1",
    ]);

    // The brass hold nothing on count 20: no position to choose, and the tab says why
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 6, 4);
    await expect(page.getByTestId("cue-no-fit")).toHaveText(
        "They hold nothing on this count, so there is no position to choose",
    );
    expect(await chipKeys(page)).toEqual([]);
});

test("a mixed selection has a chip per thing held, and a choice is written only for who it fits", async ({
    show,
}) => {
    const { page } = show;
    // Count 24: G1 to G4 hold sabres and the other twelve flags
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 7, 8);
    expect(await chipKeys(page)).toEqual(["family-flag", "family-sabre"]);
    // A chip names what its group does now, as Equipment's name what is held
    await expect(family(page, "flag")).toContainText("Flag set");
    await expect(family(page, "sabre")).toContainText("Sabre set");
    // The chips say what, and never how many (UI-41)
    await expect(page.locator('[data-testid^="cue-count-"]')).toHaveCount(0);

    await family(page, "flag").click();
    await expect(chip(page, "flagSet")).toHaveAttribute("aria-pressed", "true");
    await chip(page, "flagToss1").click();
    await waitForIdle(page);
    // Only the twelve with flags, for the toss's own two counts and no lead-in
    await expect
        .poll(() => cues(show))
        .toEqual([[25, "flag.toss1", 2, null, ids(BAND.guard.slice(4))]]);
    await done(page);

    // The four who hold a sabre, selected on the field
    await clickMarcher(page, "G1");
    for (const guard of ["G2", "G3", "G4"]) {
        // (a selection of its own gets a row in the lane, which moves the field a little)
        await waitForIdle(page);
        await clickMarcher(page, guard, { add: true });
    }
    await expect
        .poll(() => selectedIds(page))
        .toEqual([...BAND.guard.slice(0, 4)]);
    // Now everyone selected holds a sabre: its chips are plain
    expect(await chipKeys(page)).toEqual(["chip-sabreSet", "chip-sabreToss1"]);

    // Everyone, four counts on, where the brass have their horns again: horns, drums and what
    // the guard hold, each with its own chip
    await toMeasure(page, 8, 12);
    await pickWho(page, "Everyone", 48);
    expect(await chipKeys(page)).toEqual([
        "family-winds",
        "family-battery",
        "family-flag",
        "family-sabre",
    ]);
    await expect(family(page, "winds")).toContainText("Horns up");
    await expect(family(page, "battery")).toContainText("Playing");
    await family(page, "winds").click();
    await chip(page, "hornDown").click();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([29, "horn.down", null, null, ids(BRASS)]);
    // The lane has both: the toss for its counts, and Horns down from here on
    await expect(bars(page)).not.toHaveCount(0);
    const [toss, down] = await positionCues(show);
    // (each block says who, what and where: the twelve with flags on the guard's row)
    await expect(
        cueBlock(page, "position", toss!.id, ROW.section("Color Guard")),
    ).toHaveAccessibleName(
        "Color Guard 16: G5–16: Toss 2×. Page 2, counts 9–10",
    );
    await expect(
        cueBlock(page, "position", down!.id, ROW.family("Brass")),
    ).toHaveAccessibleName(
        // (as far as count 40, where the soloists put their horns away)
        "Brass 26: Horns down. Page 2 count 13 to Page 3 count 8",
    );
    await page.screenshot({ path: test.info().outputPath("mixed.png") });

    // One choice is one undo step
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
    await expect(bars(page)).toHaveCount(0);
});

test("a lasting position changes over the counts set, and its lane bar shows the lead-in", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 10, 4);
    await chip(page, "hornDown").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "horn.down", null, null, ids(BRASS)]]);
    const [cue] = await positionCues(show);
    // The cue made is picked: the line is its own (UI-41), and the field's readout names it
    await expect(page.getByTestId("cue-settings-what")).toHaveText(
        "Horns down",
    );
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await expect(does(page)).toHaveText("Horns down");
    await expect(bar(page, cue!.id)).toHaveAttribute("data-picked", "true");
    // The field marks who a cue has in something other than the usual (the pointer off the
    // chips, which preview what they would set)
    await page.mouse.move(700, 450);
    await expect.poll(() => pipTally(page)).toEqual({ pose1: BRASS.length });

    // A snap to start with; two counts longer is a change over two counts, stored as three
    const line = page.getByTestId("cue-settings-pose");
    await expect(line).toHaveAttribute("data-sort", "lasting");
    await expect(line).toContainText("At once");
    await expect(poseCounts(page)).toHaveValue("0");
    await line.getByRole("button", { name: "One count longer" }).click();
    await line.getByRole("button", { name: "One count longer" }).click();
    await expect(poseCounts(page)).toHaveValue("2");
    // "Takes" is how long the body needs to get there, and its tip says which counts those
    // are: the two before the cue's own, which is Page 3's count 5 (UI-43)
    const takes = page.getByTestId("cue-settings-takes-label");
    await expect(takes).toHaveText("Takes");
    await expect(takes).toHaveAttribute(
        "data-tip-label",
        "Starts on Page 3, count 3, there on Page 3, count 5",
    );
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "horn.down", null, 3, ids(BRASS)]]);
    // (the brass's cue is on their family's row and on each section's: the first is enough)
    const lead = page
        .locator(
            `[data-testid="position-lane-cue-lead"][data-cue-id="${cue!.id}"]`,
        )
        .first();
    await expect(lead).toHaveAttribute("data-counts", "2");
    // It has no end to drag: it lasts until their next position
    await expect(
        bar(page, cue!.id).getByTestId("position-lane-cue-end"),
    ).toHaveCount(0);

    // What the picked cue is changes in place, from its name in the settings line, and its
    // counts stay; then four counts by the number
    await page.getByTestId("cue-settings-what").click();
    await page.getByTestId("cue-what-hornTrail").click();
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "horn.trail", null, 3, ids(BRASS)]]);
    await poseCounts(page).fill("4");
    await poseCounts(page).press("Enter");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "horn.trail", null, 5, ids(BRASS)]]);
    await expect(lead).toHaveAttribute("data-counts", "4");
    await page.screenshot({ path: test.info().outputPath("lead.png") });

    // Back to a snap by the number
    await poseCounts(page).fill("0");
    await poseCounts(page).press("Enter");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "horn.trail", null, null, ids(BRASS)]]);
    await expect(lead).toHaveCount(0);
});

test("a toss takes its own counts, by the number or stepped, and never a lead-in", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, ids(BAND.guard)]]);
    const line = page.getByTestId("cue-settings-pose");
    await expect(line).toHaveAttribute("data-sort", "toss");
    // "Lasts" is how long it is there; a toss also says the count it is caught on (UI-43)
    await expect(line).toContainText("Lasts");
    await expect(page.getByTestId("cue-settings-catch")).toHaveText(
        "Catch on 6",
    );
    await expect(poseCounts(page)).toHaveValue("2");
    await line.getByRole("button", { name: "One count longer" }).click();
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 3, null, ids(BAND.guard)]]);
    // Not below one count
    await poseCounts(page).fill("0");
    await poseCounts(page).press("Enter");
    await expect(poseCounts(page)).toHaveValue("3");

    // Four counts by the number: still a toss, and still the two rotations it was added with
    // (UI-41: its counts are its time, and only the rotations' own control changes them)
    await poseCounts(page).fill("4");
    await poseCounts(page).press("Enter");
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 4, null, ids(BAND.guard)]]);
    await expect(page.getByTestId("cue-settings-rotations-count")).toHaveValue(
        "2",
    );
    const [cue] = await positionCues(show);
    // In the lane it is a bar of its counts with an end to drag, and no lead-in handle
    await expect(
        bar(page, cue!.id).getByTestId("position-lane-cue-end"),
    ).toHaveCount(1);
    await expect(page.getByTestId("position-lane-cue-lead-start")).toHaveCount(
        0,
    );
    // While it is in the air the readout names it; port arms shows again after it
    await expect(does(page)).toHaveText("Rifle toss");
    await done(page);
    await toMeasure(page, 11, 8);
    await expect(does(page)).toHaveCount(0);
    await expect(chip(page, "riflePortArms")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
});

test("Horns up has an angle, set for who is selected from the playhead", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    await toMeasure(page, 10, 4);
    // A value's setting is in its cue's own line (UI-41): none until a Horns up cue is picked
    const angle = page.getByTestId("cue-value-settings");
    await expect(angle).toHaveCount(0);
    await page.getByTestId("cue-add-button").click();
    await addLine(page, "hornUp").click();
    await waitForIdle(page);
    await expect(angle).toBeVisible();
    await expect(angle).toContainText("Angle");
    await expect(page.getByTestId("cue-setting-angle-box")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await page.getByTestId("cue-setting-angle-plus10").click();
    await waitForIdle(page);
    await expect
        .poll(async () =>
            (await positionCues(show)).map((cue) => [
                cue.beat_id,
                cue.value,
                JSON.parse(cue.settings_json),
                cue.who,
            ]),
        )
        .toEqual([
            [37, "builtin:horn.up", { angle: "plus10" }, ids(BAND.trumpets)],
        ]);
    await expect(page.getByTestId("cue-setting-angle-plus10")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    // Another position has no setting: the cue changed to Horns down
    await page.getByTestId("cue-settings-what").click();
    await page.getByTestId("cue-what-hornDown").click();
    await waitForIdle(page);
    await expect(angle).toHaveCount(0);
    await expect
        .poll(async () =>
            (await positionCues(show)).map((cue) => [
                cue.value,
                JSON.parse(cue.settings_json),
            ]),
        )
        .toEqual([["builtin:horn.down", {}]]);
});

test("the readout words how the selected are split between positions", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    await toMeasure(page, 10, 4);
    await chip(page, "hornDown").click();
    await waitForIdle(page);
    await done(page);

    await pickWho(page, "Brass", BRASS.length);
    // The chips say what and never how many (UI-41): the readout has the split
    await expect(page.locator('[data-testid^="cue-count-"]')).toHaveCount(0);
    await expect(does(page)).toHaveText("Horns up 14 · Horns down 12");
    await page.waitForTimeout(600);
    await page.screenshot({ path: test.info().outputPath("split.png") });
    // The trumpets' row name selects them: one position
    await row(page, "position", ROW.section("Trumpet"))
        .getByTestId("position-lane-row-name")
        .click();
    await expect.poll(() => selectedIds(page)).toEqual([...BAND.trumpets]);
    await expect(does(page)).toHaveText("Horns down");

    // With everyone selected the horns are one chip: named for the group while they are split
    // between positions
    await pickWho(page, "Everyone", 48);
    await expect(family(page, "winds")).toContainText("Horns");
    await expect(family(page, "winds")).not.toContainText("Horns up");
});
