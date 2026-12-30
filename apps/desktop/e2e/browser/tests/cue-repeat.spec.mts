import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimate,
    touchDrag,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, bandSeedSql } from "../bandSeed.mjs";

// Repeat, in Animate's Position tab (docs/timeline/ui.md, UI-37): a toss or a spin written again
// and again, back to back, in one gesture and one undo step. The copies stop before the next cue
// any of their performers has in the lane and at the show's end.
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
const handle = (page: Page) => page.getByTestId("position-lane-cue-repeat");
const ghosts = (page: Page) => page.getByTestId("position-lane-repeat-ghost");
const label = (page: Page) => page.getByTestId("position-lane-repeat-label");
const bar = (page: Page, cueId: number) =>
    page
        .locator(
            `[data-testid="position-lane"] [data-testid="position-lane-cue"][data-cue-id="${cueId}"]`,
        )
        .first();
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
/**
 * Presses the picked cue's Repeat handle and drags it right by `counts` counts, without letting
 * go. A bar two counts long says how wide a count is.
 */
async function dragHandle(page: Page, cueId: number, counts: number) {
    const box = (await bar(page, cueId).boundingBox())!;
    const perCount = box.width / 2;
    const grip = (await handle(page).boundingBox())!;
    const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + perCount * counts, from.y, { steps: 12 });
}

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimate(show.page);
    await waitForIdle(show.page);
});

test("the handle past a picked spin writes a copy per outline, back to back, as one undo step", async ({
    show,
}) => {
    const { page } = show;
    const spin = await spinOnCount36(show);
    // The cue just made is picked, so its handle shows; a lasting position has none
    await expect(handle(page)).toHaveCount(1);
    await expect(handle(page)).toHaveAccessibleName(
        "Drag to repeat it back to back",
    );

    // Past the middle of the third copy: three outlines, and the total and where it ends
    await dragHandle(page, spin.id, 5.2);
    await expect(ghosts(page)).toHaveCount(3);
    await expect(label(page)).toHaveText("×4 · to Page 3 count 12");
    // Nothing is written until it is let go, and Escape lets go of it unwritten
    expect(await cues(show)).toHaveLength(1);
    await page.keyboard.press("Escape");
    await expect(ghosts(page)).toHaveCount(0);
    await page.mouse.up();
    await waitForIdle(page);
    expect(await cues(show)).toHaveLength(1);
    // Escape ended the drag, not the pick
    await expect(bar(page, spin.id)).toHaveAttribute("data-picked", "true");

    await dragHandle(page, spin.id, 5.2);
    await expect(ghosts(page)).toHaveCount(3);
    await page.screenshot({ path: test.info().outputPath("drag.png") });
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.dropSpin", 2, GUARD],
            [39, "rifle.dropSpin", 2, GUARD],
            [41, "rifle.dropSpin", 2, GUARD],
            [43, "rifle.dropSpin", 2, GUARD],
        ]);
    await expect(ghosts(page)).toHaveCount(0);
    // The first stays the picked one, so it can be repeated further
    await expect(bar(page, spin.id)).toHaveAttribute("data-picked", "true");
    await page.screenshot({ path: test.info().outputPath("repeated.png") });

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
    // Dragged as far as the lane goes, the outlines stop there too
    await dragHandle(page, spin.id, 30);
    await expect(ghosts(page)).toHaveCount(1);
    await expect(label(page)).toHaveText("×2 · to Page 3 count 8");
    await page.mouse.up();
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.dropSpin", 2, GUARD],
            [39, "rifle.dropSpin", 2, GUARD],
            [41, "rifle.present", null, GUARD],
        ]);

    // Now the first has a spin right after it: no handle, and the control says why
    await expect(handle(page)).toHaveCount(0);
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
    await expect(handle(page)).toHaveCount(0);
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
    const last = (await positionCues(show)).at(-1)!;
    await bar(page, last.id).click();
    await expect(bar(page, last.id)).toHaveAttribute("data-picked", "true");
    await expect(handle(page)).toHaveCount(0);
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

test("only a toss or a spin repeats: equipment for some counts has no handle and no control", async ({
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
    await expect(page.getByTestId("equipment-lane-cue-repeat")).toHaveCount(0);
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

    test("the handle takes a finger, and the panel's Repeat control is a finger's size", async ({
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
        const [spin] = await positionCues(show);

        // The number box and the button are a finger's size
        const box = (await times(page).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect((await run(page).boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
        );

        // A finger on the handle, dragged past the middle of the second copy
        const bar2 = (await bar(page, spin!.id).boundingBox())!;
        const perCount = bar2.width / 2;
        const grip = (await handle(page).boundingBox())!;
        const from = {
            x: grip.x + grip.width / 2,
            y: grip.y + grip.height / 2,
        };
        await touchDrag(page, from, { x: from.x + perCount * 3.4, y: from.y });
        await waitForIdle(page);
        await expect
            .poll(async () => (await cues(show)).map((cue) => cue[0]))
            .toEqual([37, 39, 41]);
        await page.screenshot({ path: test.info().outputPath("touch.png") });
    });
});
