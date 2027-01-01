import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    clickMarcher,
    goTo,
    openCueTab,
    selectedDrillNumbers,
    showAnimate,
    tap,
    touchDrag,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { ROW, blockTexts, blocks, cueBlock } from "../cueRows.mjs";
import { addFilter, addLines, addMenu, countPoint } from "../cueAdd.mjs";

// Tosses in Animate's Position tab (docs/timeline/ui.md, UI-40): one Toss per thing held,
// written by its chip, or from the add menu for everyone who holds a flag, a rifle or a sabre,
// each group its own toss, in one undo step. A toss is a block like any other move: the lanes
// draw no arcs, and the tab has no Toss tool, Step switch or Type box (the menu's filter box
// reads what was typed there). Also: Add selected reaches only who a Position cue fits, and a
// lead-in stops where the cue before it ends. Marking counts on a row is `cue-add.spec.mts`.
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
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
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

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, size: number) =>
    pickWhoIn(page, name, { size });
/** The playhead on the first count of a measure, from the start (UI-26) */
async function toMeasure(page: Page, measure: number, countInPage: number) {
    await goTo(page, "m1");
    await goTo(page, `m${measure}`);
    await expect(readout(page)).toContainText(`ct ${countInPage}/16`);
}
/** The add menu at the playhead for the selection, ready to type in */
async function openAdd(page: Page) {
    await page.getByTestId("cue-add-button").click();
    await expect(addMenu(page)).toBeVisible();
    await addFilter(page).focus();
}
/** Selects G1 to G4 on the field, on count 24 where only they hold a sabre */
async function selectFour(page: Page) {
    await toMeasure(page, 7, 8);
    await clickMarcher(page, "G1");
    for (const guard of ["G2", "G3", "G4"]) {
        // (a selection of its own gets a row in the lane, which moves the field a little)
        await waitForIdle(page);
        await clickMarcher(page, guard, { add: true });
    }
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
}
test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimate(show.page);
    await waitForIdle(show.page);
});

test("each thing held has one Toss chip that writes its toss, and the tab has no Toss tool, Step or Type box", async ({
    show,
}) => {
    const { page } = show;
    // The brass hold horns: nothing to toss
    await pickWho(page, "Brass", BRASS.length);
    await toMeasure(page, 10, 4);
    await expect(chip(page, "hornUp")).toBeVisible();
    await expect(chip(page, "rifleToss1")).toHaveCount(0);
    for (const gone of ["cue-toss-toggle", "cue-step-toggle", "cue-typed-box"])
        await expect(page.getByTestId(gone)).toHaveCount(0);

    // The guard hold rifles here: one Toss, no double beside it
    await pickWho(page, "Color Guard", 16);
    await expect(chip(page, "rifleToss1")).toHaveText("Toss");
    await expect(chip(page, "rifleToss2")).toHaveCount(0);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    // The library's two counts on the playhead's count (count 4 of the page)
    await expect
        .poll(() => cues(show))
        .toEqual([[37, "rifle.toss1", 2, null, GUARD]]);
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    // The toss is the picked cue: a block on the guard's row that says what it is by its
    // rotations, with an end to drag. No arc
    const [first] = await positionCues(show);
    await expect(bar(page, first!.id)).toHaveAttribute("data-picked", "true");
    await expect(bar(page, first!.id)).toHaveAccessibleName(
        "Color Guard 16: Toss 2×. Page 3, counts 5–6",
    );
    await expect(
        bar(page, first!.id).getByTestId("position-lane-cue-end"),
    ).toHaveCount(1);
    await expect(bar(page, first!.id).locator("svg")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("toss.png") });

    // Let go of, the chips are back, and a chip adds every time: a second toss right after,
    // each its own undo step
    await done(page);
    await toMeasure(page, 11, 8);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await expect.poll(async () => (await cues(show)).length).toBe(2);
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);

    // T is no tool's key now, and the palette has no Toss tool
    await page.mouse.click(700, 450);
    await pickWho(page, "Color Guard", 16);
    await page.keyboard.press("t");
    await waitForIdle(page);
    expect(await cues(show)).toEqual([]);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("toss tool");
    await expect(page.getByRole("option", { name: /Toss tool/ })).toHaveCount(
        0,
    );
    await page.keyboard.press("Escape");
});

test("a selection holding flags and rifles gets one Toss that writes each group its own, in one undo step", async ({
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

    // The add menu has one Toss for both, first; the rest is each group's own under its name
    await openAdd(page);
    // (On one count a toss takes its own counts, as its chip writes it)
    expect((await addLines(page))[0]).toEqual(["toss", "Toss 2× · 2 counts"]);
    await page.keyboard.type("toss 3");
    expect(await addLines(page)).toEqual([["toss", "Toss 3× · 3 counts"]]);
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    // The flags their toss, the rifles theirs
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 3, null, TWELVE],
            [13, "rifle.toss1", 3, null, FOUR],
        ]);
    // The guard's row draws the two as two bands of one block, each saying whose it is
    await expect
        .poll(() => blockTexts(page, "position", GUARD_ROW))
        .toEqual([
            "Color Guard 16: G1–4: Toss 3×. Page 1, counts 13–15",
            "Color Guard 16: G5–16: Toss 3×. Page 1, counts 13–15",
        ]);
    await page.screenshot({ path: test.info().outputPath("mixed.png") });
    // Both are picked, so what comes next (a length, Same again, the trash) is for the whole
    // toss
    const both = (await positionCues(show)).map((cue) => cue.id);
    await expect
        .poll(async () => (await pickedBars(page)).sort((a, b) => a - b))
        .toEqual([...both].sort((a, b) => a - b));
    await page.keyboard.press("ControlOrMeta+Shift+d");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [13, "flag.toss1", 3, null, TWELVE],
            [13, "rifle.toss1", 3, null, FOUR],
            [16, "flag.toss1", 3, null, TWELVE],
            [16, "rifle.toss1", 3, null, FOUR],
        ]);
    // Twice back to back, the two groups together are one block that says how many times
    const again = blocks(page, "position", GUARD_ROW);
    await expect(again).toHaveCount(1);
    await expect(again).toHaveAttribute("data-kind", "repeat");
    await page.screenshot({ path: test.info().outputPath("mixed-twice.png") });
    // Same again is one undo step, and so is the toss for both groups
    await done(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(2);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await cues(show)).length).toBe(0);
});

test("Add selected on a Position cue reaches only who its value fits, and says so when nobody does", async ({
    show,
}) => {
    const { page } = show;
    // A rifle toss for G1 to G4 alone, on count 36
    await selectFour(page);
    await toMeasure(page, 10, 4);
    // (the touch toolbar's panel is folded away until a tab is tapped)
    await openCueTab(page, "Position");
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

    // Selecting people who share nobody with the picked cue lets go of it (UI-43)
    await pickWho(page, "Color Guard", 16);
    await bar(page, cue!.id).click();
    await expect(settings(page)).toBeVisible();
    await pickWho(page, "Brass", BRASS.length);
    await expect(settings(page)).toHaveCount(0);
    // Picked with the brass selected, it stays picked. They hold no rifle: nothing to add,
    // and the entry says why
    await bar(page, cue!.id).click();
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

test("a picked cue's lead-in stops where the cue before it ends, and says why", async ({
    show,
}) => {
    const { page } = show;
    // A toss on counts 36 and 37, caught on 38
    await pickWho(page, "Color Guard", 16);
    await toMeasure(page, 10, 4);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await done(page);

    // Present arms from count 40 on. Added, it has no lead-in (UI-41: that is set on the
    // picked cue); asked for there, only two counts are free
    await toMeasure(page, 11, 8);
    await openAdd(page);
    await page.keyboard.type("present");
    expect(await addLines(page)).toEqual([["riflePresent", "Present"]]);
    await page.screenshot({ path: test.info().outputPath("typed.png") });
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect
        .poll(() => cues(show))
        .toEqual([
            [37, "rifle.toss1", 2, null, GUARD],
            [41, "rifle.present", null, null, GUARD],
        ]);
    await expect(poseCounts(page)).toHaveValue("0");
    await longer(page).click();
    await longer(page).click();
    await waitForIdle(page);
    await expect
        .poll(async () => (await cues(show)).at(-1))
        .toEqual([41, "rifle.present", null, 3, GUARD]);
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

    // Right on a catch count nothing is free: its lead-in can't be lengthened at all.
    // A toss on counts 44 and 45, then the menu on the row's count 46
    await done(page);
    await toMeasure(page, 12, 12);
    await chip(page, "rifleToss1").click();
    await waitForIdle(page);
    await done(page);
    // (Present arms covers the row there: a click on it opens the menu for the count, with
    // Present arms first)
    const at = await countPoint(page, "position", GUARD_ROW, 46);
    await page.mouse.click(at.x, at.y);
    await expect(addMenu(page)).toBeVisible();
    await expect(page.getByTestId("cue-add-held")).toContainText("Present");
    await addFilter(page).focus();
    await page.keyboard.type("port");
    expect(await addLines(page)).toEqual([["riflePortArms", "Port arms"]]);
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await expect(poseCounts(page)).toHaveValue("0");
    await expect(longer(page)).toHaveAttribute("aria-disabled", "true");
    await expect
        .poll(async () => (await cues(show)).slice(-2))
        .toEqual([
            [45, "rifle.toss1", 2, null, GUARD],
            [47, "rifle.portArms", null, null, GUARD],
        ]);
});

test("a chip's own change is cut to the room it has, and the add menu's line says so", async ({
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
    /** The next count, with nothing picked: where the next chip adds */
    const nextCount = async (countInPage: number) => {
        await done(page);
        await page.keyboard.press("Shift+E");
        await expect(readout(page)).toContainText(`ct ${countInPage}/16`);
    };
    await pickWho(page, "Color Guard", 16);
    await tab(page, "Posture").click();
    await toMeasure(page, 10, 4);
    // A kneel on count 36, which has its own two counts to change over, up again on 37, and a
    // kneel on 38 with one count free
    await chip(page, "postureKneel").click();
    await waitForIdle(page);
    await nextCount(5);
    await chip(page, "postureNeutral").click();
    await waitForIdle(page);
    await nextCount(6);
    await openAdd(page);
    await page.keyboard.type("kneel");
    expect(await addLines(page)).toEqual([
        ["postureKneel", "Kneel · takes 1 count · shortened from 2"],
    ]);
    await page.keyboard.press("Escape");
    await expect(addMenu(page)).toHaveCount(0);
    await chip(page, "postureKneel").click();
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

    test("the Toss chip is a finger's size in the Position panel, a finger's drag on a row marks nothing, and a tap on the toss picks it", async ({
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
        await toMeasure(page, 10, 4);

        // In the panel, a finger's size; a tap adds the toss on the playhead's count
        const panel = page.getByTestId("toolbar-panel");
        const toss = panel.getByTestId("cue-chip-rifleToss1");
        await expect(toss).toBeVisible();
        const box = (await toss.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await toss.click();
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

        // A finger's drag along the guard's row is the timeline's (it pans): it marks no
        // counts, opens no menu and writes nothing. A long press is what adds (`cue-add`)
        const from = await countPoint(page, "position", GUARD_ROW, 46);
        await touchDrag(page, from, { x: from.x + 60, y: from.y });
        await waitForIdle(page);
        await expect(addMenu(page)).toHaveCount(0);
        await expect(page.getByTestId("position-lane-mark")).toHaveCount(0);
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
