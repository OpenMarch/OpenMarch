import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimate,
    tap,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, bandSeedSql } from "../bandSeed.mjs";
import {
    ROW,
    blocks,
    cueBlock,
    list,
    listLines,
    pickInList,
} from "../cueRows.mjs";

// Repeat, in Animate's Position tab (docs/timeline/ui.md, UI-37): a toss or a spin written again
// and again, back to back, in one step and one undo step. The copies stop before the next cue
// any of their performers has in the lane and at the show's end. It is run from the settings
// line, the cue's menu, the palette or the typed box: the lane has no handle for it (UI-39),
// and draws the run it made as one block that says how many.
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
         FROM cues c WHERE type = 'position' ORDER BY beat_id, id`,
    );
/** The Position cues in the show's order, as [beat, value, length, who] */
const cues = async (show: Show) =>
    (await positionCues(show)).map((cue) => [
        cue.beat_id,
        cue.value.replace("builtin:", ""),
        cue.length,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");
const GUARD = ids(BAND.guard);

const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const step = (page: Page) => page.getByTestId("cue-step-toggle");
const typed = (page: Page) => page.getByTestId("cue-typed-box");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
const repeat = (page: Page) => page.getByTestId("cue-settings-repeat");
const times = (page: Page) => page.getByTestId("cue-settings-times");
const run = (page: Page) => page.getByTestId("cue-settings-repeat-run");
/** The handle the lane had for Repeat before UI-39 */
const handle = (page: Page) => page.getByTestId("position-lane-cue-repeat");
/** A cue's block: on the first row that draws it as a block of its own */
const bar = (page: Page, cueId: number) => cueBlock(page, "position", cueId);
/** The guard's row's blocks that stand for a run of the same thing: "×4" */
const runs = (page: Page) =>
    blocks(page, "position", ROW.section("Color Guard")).and(
        page.locator('[data-kind="repeat"]'),
    );
const done = (page: Page) =>
    settings(page).getByRole("button", { name: "Done with this cue" }).click();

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
/** The guard's rifle drop spin for two counts on count 36 (beat 37), picked: its row */
async function spinOnCount36(show: Show) {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await chip(page, "rifleDropSpin").click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.dropSpin", 2, GUARD]]);
    return (await positionCues(show))[0]!;
}
test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimate(show.page);
    await waitForIdle(show.page);
});

test("a run written by Repeat is one block that says how many, and a click on it lists its cues", async ({
    show,
}) => {
    const { page } = show;
    const spin = await spinOnCount36(show);
    // The cue just made is picked and is a block of its own. The lane has no handle to repeat
    // it with: the settings line does
    await expect(bar(page, spin.id)).toHaveAttribute("data-picked", "true");
    await expect(handle(page)).toHaveCount(0);
    await expect(runs(page)).toHaveCount(0);
    await expect(times(page)).toHaveValue("4");
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.dropSpin", 2, GUARD],
            [39, "rifle.dropSpin", 2, GUARD],
            [41, "rifle.dropSpin", 2, GUARD],
            [43, "rifle.dropSpin", 2, GUARD],
        ]);

    // Four alike, back to back, read as one block: what, how many times, and where
    await expect(runs(page)).toHaveCount(1);
    await expect(runs(page)).toHaveAccessibleName(
        "Color Guard 16: Rifle drop spin, 4 times, every 2 counts. Page 3, counts 4–11. Click for the exact moves.",
    );
    await expect(bar(page, spin.id)).toHaveCount(0);
    // The first stays the picked one, so it can be repeated further: the block says the picked
    // cue is inside it
    await expect(settings(page)).toBeVisible();
    await expect(runs(page)).toHaveAttribute("data-picked", "within");
    await page.screenshot({ path: test.info().outputPath("repeated.png") });

    // A click opens the list at the run: a line for each spin, and all four picked at once
    await runs(page).click();
    await expect(list(page, "position")).toBeVisible();
    await expect(
        listLines(page, "position").and(page.locator("[data-in-block]")),
    ).toHaveCount(4);
    const all = page.getByTestId("position-lane-list-pick-all");
    await expect(all).toHaveText("Pick all 4 cues");
    await page.screenshot({ path: test.info().outputPath("list.png") });
    await all.click();
    await expect(page.getByTestId("cue-settings-count")).toHaveText("4 cues");

    // All the copies are one undo step, and one redo
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(async () => (await cues(show)).length).toBe(4);
});

test("copies stop before their next cue and at the show's end, and the settings line says how many fit", async ({
    show,
}) => {
    const { page } = show;
    const spin = await spinOnCount36(show);
    await done(page);
    // Present arms on count 40: one more spin fits before it, a second would run into it
    await toMeasure(page, 11, 8);
    await chip(page, "riflePresent").click();
    await waitForIdle(page);
    await done(page);
    await expect.poll(async () => (await cues(show)).length).toBe(2);

    await bar(page, spin.id).click();
    await expect(repeat(page)).toHaveAttribute("data-most", "2");
    // The number starts on 4 and never says more than fit; the box says why
    await expect(times(page)).toHaveValue("2");
    await expect(times(page)).toHaveAttribute(
        "title",
        "Up to 2 fit before their next cue",
    );
    await times(page).fill("9");
    await times(page).blur();
    await expect(times(page)).toHaveValue("2");
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.dropSpin", 2, GUARD],
            [39, "rifle.dropSpin", 2, GUARD],
            [41, "rifle.present", null, GUARD],
        ]);

    // Now the first has a spin right after it: the control says why there is no room
    await expect(times(page)).toBeDisabled();
    await expect(run(page)).toHaveAttribute("aria-disabled", "true");
    await expect(run(page)).toHaveAccessibleDescription(
        "No room to repeat it: their next cue starts too soon after it",
    );
    // A lasting position has no Repeat at all
    const present = (await positionCues(show)).at(-1)!;
    await bar(page, present.id).click();
    await expect(settings(page)).toBeVisible();
    await expect(repeat(page)).toHaveCount(0);
    await done(page);

    // On the show's last four counts one more fits, and the end is what stops it
    await toMeasure(page, 16, 12);
    await chip(page, "rifleDropSpin").click();
    await waitForIdle(page);
    await expect(repeat(page)).toHaveAttribute("data-most", "2");
    await expect(times(page)).toHaveAttribute(
        "title",
        "Up to 2 fit before the end of the show",
    );
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).slice(-2))
        .toEqual([
            [61, "rifle.dropSpin", 2, GUARD],
            [63, "rifle.dropSpin", 2, GUARD],
        ]);
    // The copy ends on the show's last count: nothing fits after it, and the reason is the end
    // (the two are one block now, so the second is picked from the list the block opens: its
    // line, on count 62)
    await done(page);
    await pickInList(page, "position", runs(page).last(), 62);
    await expect(settings(page)).toHaveAttribute("data-editing", "true");
    await expect(runs(page).last()).toHaveAttribute("data-picked", "within");
    await expect(run(page)).toHaveAccessibleDescription(
        "No room to repeat it: the show ends too soon after it",
    );
});

test("Repeat without a drag: the settings line, the cue's menu and the palette", async ({
    show,
}) => {
    const { page } = show;
    const spin = await spinOnCount36(show);
    // The settings line: Times is the total, this one counted
    await expect(times(page)).toHaveValue("4");
    await times(page).fill("3");
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).map((cue) => cue[0]))
        .toEqual([37, 39, 41]);
    await page.screenshot({ path: test.info().outputPath("settings.png") });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);

    // The bar's menu asks how many in the command bar
    await bar(page, spin.id).click({ button: "right" });
    const entry = page.getByTestId("cue-menu-cueRepeat");
    await expect(entry).toHaveText(/Repeat cue…/);
    await entry.click();
    const ask = page.getByTestId("docked-command-input");
    await expect(ask).toBeVisible();
    await ask.fill("2");
    await ask.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).map((cue) => cue[0]))
        .toEqual([37, 39]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);

    // The palette has it under its name, and Enter in the number box runs it too
    await bar(page, spin.id).click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("repeat cue");
    // (A second entry runs it with what was typed after its name, as for any command that asks)
    const option = page.getByRole("option", { name: /^Repeat cue…/ });
    await expect(option.first()).toBeVisible();
    await page.keyboard.press("Escape");
    await times(page).fill("5");
    await times(page).press("Enter");
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).map((cue) => cue[0]))
        .toEqual([37, 39, 41, 43, 45]);
});

test("only a toss or a spin repeats: equipment for some counts has no control", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await page.getByRole("tab", { name: "Equipment", exact: true }).click();
    await typed(page).click();
    await page.keyboard.type("sabre 4");
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    // The cue made is picked, with its length in the settings line, and nothing to repeat it
    await expect(settings(page)).toBeVisible();
    await expect(repeat(page)).toHaveCount(0);
    const before = await show.query("SELECT id FROM cues");
    await page.mouse.click(700, 450);
    await page.keyboard.press("ControlOrMeta+Shift+d");
    await waitForIdle(page);
    await expect(page.getByTestId("docked-command-input")).toHaveCount(0);
    expect(await show.query("SELECT id FROM cues")).toHaveLength(before.length);
});

test("typed, ×4 after a toss or spin writes four back to back, and Step ends after the last", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await typed(page).click();
    await page.keyboard.type("drop 2 x4");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Rifle drop spin for 2 counts ×4",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.dropSpin", 2, GUARD],
            [39, "rifle.dropSpin", 2, GUARD],
            [41, "rifle.dropSpin", 2, GUARD],
            [43, "rifle.dropSpin", 2, GUARD],
        ]);
    // Typed as one entry, it is one undo step
    await page.keyboard.press("Escape");
    await waitForIdle(page);
    if (await settings(page).count()) await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);

    // A lasting position doesn't repeat, and the box says so instead of writing
    await typed(page).click();
    await page.keyboard.type("present x4");
    await expect(page.getByTestId("cue-typed-says")).toHaveText(
        "Only a toss or a spin repeats",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    expect(await cues(show)).toEqual([]);
    await typed(page).fill("");

    // With Step on the playhead ends after the last one, ready for the next entry
    await step(page).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");
    await typed(page).click();
    await page.keyboard.type("toss ×3");
    await expect(page.getByTestId("cue-typed-steps")).toHaveText(
        "Then steps 6 counts",
    );
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 10/16");
    // More than fit before the end of the show: as many as do, and the box says how many
    await page.keyboard.type("toss 8 x9");
    await expect(page.getByTestId("cue-typed-fits")).toHaveText(
        "Only 2 fit before the end of the show",
    );
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.toss1", 2, GUARD],
            [39, "rifle.toss1", 2, GUARD],
            [41, "rifle.toss1", 2, GUARD],
            [43, "rifle.toss1", 8, GUARD],
            [51, "rifle.toss1", 8, GUARD],
        ]);
    await page.screenshot({ path: test.info().outputPath("typed.png") });
});

test("on Only, Repeat is for the selected performers alone; on All, for everyone in the cue", async ({
    show,
}) => {
    const { page } = show;
    // A flag drop spin for all sixteen on count 12
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 4, 12);
    await chip(page, "flagDropSpin").click();
    await waitForIdle(page);
    await done(page);
    const [spin] = await positionCues(show);
    // The four who hold sabres on count 24, selected by their number there
    await toMeasure(page, 7, 8);
    await page.getByTestId("cue-count-sabre").click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
    const four = ids(BAND.guard.slice(0, 4));

    await toMeasure(page, 4, 12);
    await bar(page, spin!.id).click();
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await times(page).fill("2");
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.dropSpin", 2, GUARD],
            [15, "flag.dropSpin", 2, four],
        ]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);

    await bar(page, spin!.id).click();
    await page.getByTestId("cue-scope-all").click();
    await times(page).fill("2");
    await run(page).click();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.dropSpin", 2, GUARD],
            [15, "flag.dropSpin", 2, GUARD],
        ]);
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the panel's Repeat control is a finger's size, and a tap on the run it made lists its cues", async ({
        show,
    }) => {
        const { page } = show;
        await page.getByRole("tab", { name: "Select", exact: true }).click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: /^Color Guard/ })
            .first()
            .click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
        await page.getByRole("tab", { name: "Position", exact: true }).click();
        await toMeasure(page, 10, 4);
        await chip(page, "rifleDropSpin").click();
        await waitForIdle(page);

        // The number box and the button are a finger's size
        const box = (await times(page).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect((await run(page).boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
        );

        await times(page).fill("3");
        await run(page).click();
        await waitForIdle(page);
        await expect
            .poll(async () => (await cues(show)).map((cue) => cue[0]))
            .toEqual([37, 39, 41]);
        // The run is one block, and a tap on it opens the list of its three spins
        await expect(runs(page)).toHaveCount(1);
        await expect(runs(page)).toHaveAccessibleName(
            "Color Guard 16: Rifle drop spin, 3 times, every 2 counts. Page 3, counts 4–9. Tap for the exact moves.",
        );
        const at = (await runs(page).boundingBox())!;
        await tap(page, { x: at.x + at.width / 2, y: at.y + at.height / 2 });
        await expect(list(page, "position")).toBeVisible();
        await expect(
            page.getByTestId("position-lane-list-pick-all"),
        ).toHaveText("Pick all 3 cues");
        await page.screenshot({ path: test.info().outputPath("touch.png") });
    });
});
