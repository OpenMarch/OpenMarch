import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    longPress,
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";
import {
    BIG_COUNTS,
    BIG_PAGE_COUNTS,
    BIG_RIFLES,
    bigShowSeedSql,
} from "../bigShowSeed.mjs";
import {
    ROW,
    blockSpan,
    blocks,
    cueBlock,
    list,
    listLines,
    row as laneRow,
    showRows,
} from "../cueRows.mjs";
import {
    addFilter,
    addHeadings,
    addLine,
    addLines,
    addMenu,
    addOn,
    addRange,
    addWho,
    countPoint,
    countWidth,
    dragBy,
    mark,
    markCounts,
    markLabel,
    plus,
} from "../cueAdd.mjs";

// Adding a cue by marking counts (docs/timeline/ui.md, UI-40): a drag across the counts on a
// row of the open tab's lane, then a pick from the menu that opens there. A toss is one value
// per thing held, with 1 to 10 rotations that follow its counts until they are set by hand.
// After adding, the + past a toss or spin writes it again: "Same again", or a drag for several.
//
// The band: 48 performers in five sections and four pages of 16 counts (`bandSeed`). A cue on
// beat n starts on count n - 1. The guard hold flags from count 8, with sabres for G1 to G4 on
// counts 24 to 31 and rifles for all of them from count 32; the show has no Position cue.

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
         FROM cues c WHERE type = 'position' ORDER BY beat_id, value, id`,
    );
const rotationsOf = (cue: CueRow) =>
    (JSON.parse(cue.settings_json || "{}") as { rotations?: number })
        .rotations ?? null;
/** The Position cues as [count, value, length, rotations, transition, who] */
const cues = async (show: Show) =>
    (await positionCues(show)).map((cue) => [
        cue.beat_id - 1,
        cue.value.replace("builtin:", ""),
        cue.length,
        rotationsOf(cue),
        cue.transition,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");
const GUARD = ids(BAND.guard);
const GUARD_ROW = ROW.section("Color Guard");

const settings = (page: Page) => page.getByTestId("cue-settings");
const counts = (page: Page) => page.getByTestId("cue-settings-counts");
const longer = (page: Page) => page.getByTestId("cue-settings-counts-more");
const turns = (page: Page) => page.getByTestId("cue-settings-rotations-count");
const moreTurns = (page: Page) =>
    page.getByTestId("cue-settings-rotations-more");
const fewerTurns = (page: Page) =>
    page.getByTestId("cue-settings-rotations-fewer");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const bar = (page: Page, cueId: number, rowKey?: string) =>
    cueBlock(page, "position", cueId, rowKey);
/** Whether this run lays the app out for touch (the `browser-touch` project) */
const touchLayout = () => test.info().project.name === "browser-touch";
const undo = async (page: Page) => {
    await page.keyboard.press("ControlOrMeta+z");
    await waitForIdle(page);
};
/** Picks a group in the who panel, or the Select tab's panel on a touch layout */
async function pickWho(page: Page, name: string, size: number) {
    const button = page.getByTestId("who-button");
    if (await button.isVisible()) {
        await button.click();
        await page
            .getByTestId("who-panel")
            .getByRole("button", { name, exact: true })
            .first()
            .click();
    } else {
        await page.getByRole("tab", { name: "Select", exact: true }).click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: new RegExp(`^${name}`) })
            .first()
            .click();
        await page.getByRole("tab", { name: "Position", exact: true }).click();
    }
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(size);
}

test.describe("on the band", () => {
    test.use({ seedSql: bandSeedSql() });
    test.beforeEach(async ({ show }) => {
        await waitForSettledField(show.page);
        await showAnimateOn(show.page, "Position");
        await waitForIdle(show.page);
    });

    test("the open tab's lane shows its rows before the show has a cue, and a drag marks counts by name", async ({
        show,
    }) => {
        const { page } = show;
        // No Position cue yet: the rows are there to add on, and the lane says how
        await expect(laneRow(page, "position", GUARD_ROW)).toBeVisible();
        await expect(page.getByTestId("position-lane-add-hint")).toBeVisible();
        await expect(blocks(page, "position")).toHaveCount(0);

        // A drag snaps to whole counts and names them as it grows
        await markCounts(page, "position", GUARD_ROW, {
            from: 40,
            to: 43,
            hold: true,
        });
        await expect(markLabel(page, "position")).toHaveText(
            "Page 3, counts 8–11 · 4 counts",
        );
        const width = await countWidth(page, "position", GUARD_ROW);
        const outline = (await mark(page, "position").boundingBox())!;
        expect(Math.abs(outline.width - 4 * width)).toBeLessThan(2.5);
        await page.screenshot({ path: test.info().outputPath("marking.png") });
        // Dragged back past where it started, it is the same counts the other way round
        const from = await countPoint(page, "position", GUARD_ROW, 40);
        await page.mouse.move(from.x - 2 * width, from.y, { steps: 4 });
        await expect(mark(page, "position")).toHaveAttribute("data-from", "38");
        await expect(mark(page, "position")).toHaveAttribute("data-to", "41");
        // Escape gives the drag up: no menu, nothing marked
        await page.keyboard.press("Escape");
        await expect(mark(page, "position")).toHaveCount(0);
        await page.mouse.up();
        await expect(addMenu(page)).toHaveCount(0);
        expect(await cues(show)).toEqual([]);
    });

    test("the menu lists what the row's people can do there, and Escape lets go of the counts", async ({
        show,
    }) => {
        const { page } = show;
        await markCounts(page, "position", GUARD_ROW, { from: 40, to: 45 });
        await expect(addWho(page)).toHaveText("Color Guard 16");
        await expect(addRange(page)).toHaveText(
            "Page 3, counts 8–13 · 6 counts",
        );
        // The guard hold rifles there: the rifle's values, the toss named with its rotations
        expect(await addLines(page)).toEqual([
            ["riflePortArms", "Port arms · over 6 counts"],
            ["riflePresent", "Present · over 6 counts"],
            ["rifleDropSpin", "Rifle drop spin · 6 counts"],
            ["rifleToss1", "Toss 6× · 6 counts"],
        ]);
        expect(await addHeadings(page)).toEqual([]);
        // The counts stay outlined on the row while the menu is open, and the playhead is on
        // the first of them
        await expect(mark(page, "position")).toHaveAttribute("data-from", "40");
        await expect(readout(page)).toContainText("ct 8/16");
        // Its filter box has the keyboard (a finger taps it first), and narrows the lines
        if (!touchLayout()) await expect(addFilter(page)).toBeFocused();
        await addFilter(page).focus();
        await page.keyboard.type("spin");
        expect((await addLines(page)).map((line) => line[0])).toEqual([
            "rifleDropSpin",
        ]);
        await page.keyboard.press("Escape");
        await expect(addMenu(page)).toHaveCount(0);
        await expect(mark(page, "position")).toHaveCount(0);
        expect(await cues(show)).toEqual([]);

        // A click marks one count; the menu's + marks more
        const at = await countPoint(page, "position", GUARD_ROW, 50);
        await page.mouse.click(at.x, at.y);
        await expect(addRange(page)).toHaveText("Page 4, count 2 · 1 count");
        await expect(addLine(page, "rifleToss1")).toContainText("1 count");
        await page.getByTestId("cue-add-more").click();
        await page.getByTestId("cue-add-more").click();
        await expect(addRange(page)).toHaveAttribute("data-length", "3");
        await expect(mark(page, "position")).toHaveAttribute("data-to", "53");
        await expect(addLine(page, "rifleToss1")).toContainText("Toss 3×");
        // Arrow keys and Enter pick: up from the first line is the last, the toss
        await addFilter(page).focus();
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[50, "rifle.toss1", 3, 3, null, GUARD]]);
    });

    test("a toss's rotations follow its counts until they are set by hand, and stop at what a rifle takes", async ({
        show,
    }) => {
        const { page } = show;
        await addOn(
            page,
            "position",
            GUARD_ROW,
            { from: 40, to: 45 },
            "rifleToss1",
        );
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 6, 6, null, GUARD]]);
        const [toss] = await positionCues(show);
        // It is picked: its line has what it is, its counts and its rotations
        await expect(bar(page, toss!.id)).toHaveAttribute(
            "data-picked",
            "true",
        );
        await expect(bar(page, toss!.id)).toHaveAccessibleName(
            "Color Guard 16: Toss 6×. Page 3, counts 8–13",
        );
        await expect(page.getByTestId("cue-settings-what")).toHaveText("Toss");
        await expect(counts(page)).toHaveValue("6");
        await expect(turns(page)).toHaveValue("6");

        // Matched: a count longer is a rotation more
        await longer(page).click();
        await waitForIdle(page);
        await expect(counts(page)).toHaveValue("7");
        await expect(turns(page)).toHaveValue("7");
        await expect(bar(page, toss!.id)).toHaveAccessibleName(/Toss 7×/);
        // So does an edge dragged in the lane: two counts shorter
        const width = await countWidth(page, "position", GUARD_ROW);
        await bar(page, toss!.id).hover();
        await dragBy(
            page,
            bar(page, toss!.id).getByTestId("position-lane-cue-end"),
            -2 * width,
        );
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 5, 5, null, GUARD]]);

        // Set by hand, they stay as the counts change
        await fewerTurns(page).click();
        await waitForIdle(page);
        await expect(turns(page)).toHaveValue("4");
        await longer(page).click();
        await waitForIdle(page);
        await longer(page).click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 7, 4, null, GUARD]]);
        await expect(bar(page, toss!.id)).toHaveAccessibleName(/Toss 4×/);

        // A number typed past the most is the most a rifle takes, where + stops and says so
        await turns(page).fill("25");
        await turns(page).press("Enter");
        await waitForIdle(page);
        await expect(turns(page)).toHaveValue("10");
        await expect(moreTurns(page)).toHaveAttribute("aria-disabled", "true");
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 7, 10, null, GUARD]]);
        // Each of those was one undo step
        await undo(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 7, 4, null, GUARD]]);
    });

    test("the + after a toss opens the menu on the next counts with Same again first", async ({
        show,
    }) => {
        const { page } = show;
        await addOn(
            page,
            "position",
            GUARD_ROW,
            { from: 40, to: 43 },
            "rifleToss1",
        );
        const add = plus(page, "position");
        await expect(add).toBeVisible();
        await expect(add).toHaveAttribute("data-end", "44");
        // It sits just past the toss's end
        const [first] = await positionCues(show);
        const block = (await bar(page, first!.id).boundingBox())!;
        const handle = (await add.boundingBox())!;
        expect(handle.x).toBeGreaterThanOrEqual(block.x + block.width - 1);
        // (a finger's width further on a touch screen, clear of the end's own reach)
        expect(handle.x).toBeLessThan(
            block.x + block.width + (touchLayout() ? 48 : 12),
        );

        await add.click();
        await expect(addWho(page)).toHaveText("Color Guard 16");
        await expect(addRange(page)).toHaveAttribute("data-count", "44");
        await expect(addRange(page)).toHaveAttribute("data-length", "4");
        const lines = await addLines(page);
        expect(lines[0]![0]).toBe("again");
        expect(lines[0]![1]).toContain("Same again");
        expect(lines[0]![1]).toContain("Toss 4×");
        await page.screenshot({ path: test.info().outputPath("again.png") });
        // It is the line in hand: Enter writes the toss once more, back to back
        await addFilter(page).focus();
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [40, "rifle.toss1", 4, 4, null, GUARD],
                [44, "rifle.toss1", 4, 4, null, GUARD],
            ]);
        // The run stays picked, and the + is past its end
        await expect(plus(page, "position")).toHaveAttribute("data-end", "48");
        // Same again has a shortcut and an entry in the cue's menu, too
        await page.keyboard.press("ControlOrMeta+Shift+d");
        await waitForIdle(page);
        await expect.poll(async () => (await cues(show)).length).toBe(3);
        await expect(plus(page, "position")).toHaveAttribute("data-end", "52");
        // One undo step each
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(2);
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);

        // Anything else can follow it: the + is only where the menu opens
        await plus(page, "position").click();
        await addLine(page, "rifleDropSpin").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [40, "rifle.toss1", 4, 4, null, GUARD],
                [44, "rifle.dropSpin", 4, null, null, GUARD],
            ]);
    });

    test("a drag on the + writes the move again back to back, says how many, and is one undo step", async ({
        show,
    }) => {
        const { page } = show;
        await addOn(
            page,
            "position",
            GUARD_ROW,
            { from: 40, to: 41 },
            "rifleDropSpin",
        );
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.dropSpin", 2, null, null, GUARD]]);
        const width = await countWidth(page, "position", GUARD_ROW);
        // Three lengths to the right of the +: three more, four in all
        await dragBy(page, plus(page, "position"), 5 * width, true);
        const label = page.getByTestId("position-lane-more-label");
        await expect(label).toHaveText("×4");
        await expect(label).toHaveAttribute("data-times", "4");
        await expect(page.getByTestId("position-lane-more")).toHaveCount(3);
        await page.screenshot({ path: test.info().outputPath("times.png") });
        await page.mouse.up();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual(
                [40, 42, 44, 46].map((count) => [
                    count,
                    "rifle.dropSpin",
                    2,
                    null,
                    null,
                    GUARD,
                ]),
            );
        await expect(plus(page, "position")).toHaveAttribute("data-end", "48");
        // The three copies are one undo step
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);

        // Never more than fit before the end of the show: 22 counts are left, eleven fit
        await dragBy(page, plus(page, "position"), 60 * width, true);
        await expect(label).toHaveAttribute("data-times", "12");
        // Escape gives the drag up
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await waitForIdle(page);
        expect(await cues(show)).toHaveLength(1);
    });

    test("a run written with the + is one block that says how many, and a click on it lists its cues", async ({
        show,
    }) => {
        const { page } = show;
        await addOn(
            page,
            "position",
            GUARD_ROW,
            { from: 36, to: 37 },
            "rifleDropSpin",
        );
        const width = await countWidth(page, "position", GUARD_ROW);
        await dragBy(page, plus(page, "position"), 5 * width);
        await waitForIdle(page);
        await expect
            .poll(async () => (await cues(show)).map((cue) => cue[0]))
            .toEqual([36, 38, 40, 42]);
        // Four alike, back to back, read as one block: what, how many times, and where
        const run = blocks(page, "position", GUARD_ROW).and(
            page.locator('[data-kind="repeat"]'),
        );
        await expect(run).toHaveCount(1);
        await expect(run).toHaveAccessibleName(
            `Color Guard 16: Rifle drop spin, 4 times, every 2 counts. Page 3, counts 4–11. ${
                touchLayout() ? "Tap" : "Click"
            } for the exact moves.`,
        );
        // The run stays picked, so the + goes on from its end
        await expect(settings(page)).toBeVisible();
        await expect(plus(page, "position")).toHaveAttribute("data-end", "44");
        await page.screenshot({ path: test.info().outputPath("run.png") });

        // A click opens the list at the run: a line for each spin, and all four picked at once
        await run.click();
        await expect(list(page, "position")).toBeVisible();
        await expect(
            listLines(page, "position").and(page.locator("[data-in-block]")),
        ).toHaveCount(4);
        const all = page.getByTestId("position-lane-list-pick-all");
        await expect(all).toHaveText("Pick all 4 cues");
        await all.click();
        await expect(page.getByTestId("cue-settings-count")).toHaveText(
            "4 cues",
        );
        await showRows(page, "position");

        // The copies are one undo step, and one redo
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);
        await page.keyboard.press("ControlOrMeta+Shift+z");
        await expect.poll(async () => (await cues(show)).length).toBe(4);
    });

    test("a Color Guard row holding flags and sabres gets one Toss that writes each group its own", async ({
        show,
    }) => {
        const { page } = show;
        // Counts 24 to 27: G1 to G4 hold sabres and the other twelve flags
        await markCounts(page, "position", GUARD_ROW, { from: 24, to: 27 });
        expect(await addHeadings(page)).toEqual(["Flag", "Sabre"]);
        const lines = await addLines(page);
        expect(lines[0]).toEqual(["toss", "Toss 4× · 4 counts"]);
        expect(lines.map((line) => line[0])).toEqual([
            "toss",
            "flagSet",
            "flagPort",
            "flagDropSpin",
            "sabreSet",
        ]);
        await page.screenshot({ path: test.info().outputPath("mixed.png") });
        await addLine(page, "toss").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [24, "flag.toss1", 4, 4, null, ids(BAND.guard.slice(4))],
                [24, "sabre.toss1", 4, 4, null, ids(BAND.guard.slice(0, 4))],
            ]);
        // Both are picked as one, and one undo step takes both away
        await expect(
            page.locator(
                '[data-testid="position-lane-block"][data-picked="true"]',
            ),
        ).not.toHaveCount(0);
        await expect(plus(page, "position")).toHaveAttribute("data-end", "28");
        await undo(page);
        await expect.poll(() => cues(show)).toEqual([]);

        // Longer than a flag turns: the flags stop at four rotations, the sabres at six
        await markCounts(page, "position", GUARD_ROW, { from: 24, to: 31 });
        await expect(addLine(page, "toss")).toContainText("8 counts");
        await addLine(page, "toss").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [24, "flag.toss1", 8, 4, null, ids(BAND.guard.slice(4))],
                [24, "sabre.toss1", 8, 6, null, ids(BAND.guard.slice(0, 4))],
            ]);
    });

    test("a held value changes over the marked counts and lands after them; on one count it lands there", async ({
        show,
    }) => {
        const { page } = show;
        const BRASS_ROW = ROW.family("Brass");
        await markCounts(page, "position", BRASS_ROW, { from: 30, to: 33 });
        await expect(addWho(page)).toHaveText("Brass 26");
        await expect(addLine(page, "hornDown")).toContainText("over 4 counts");
        await addLine(page, "hornDown").click();
        await waitForIdle(page);
        // The change takes counts 30 to 33 and they are down on count 34: a transition of 5
        await expect
            .poll(() => cues(show))
            .toEqual([[34, "horn.down", null, null, 5, ids(BRASS)]]);
        const [down] = await positionCues(show);
        await expect(bar(page, down!.id, BRASS_ROW)).toHaveAttribute(
            "data-picked",
            "true",
        );
        // A held value has no + after it
        await expect(page.getByTestId("position-lane-plus")).toHaveCount(0);
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();

        // One count, before what they now hold (a click on that would pick it): it lands on
        // that count, with the value's own change
        const at = await countPoint(page, "position", BRASS_ROW, 12);
        await page.mouse.click(at.x, at.y);
        await addLine(page, "hornUp").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [12, "horn.up", null, null, null, ids(BRASS)],
                [34, "horn.down", null, null, 5, ids(BRASS)],
            ]);
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);
    });

    test("a drag over what a row holds marks counts, a click picks it, and picked it drags and a click on it adds", async ({
        show,
    }) => {
        const { page } = show;
        const BRASS_ROW = ROW.family("Brass");
        await addOn(
            page,
            "position",
            BRASS_ROW,
            { from: 8, to: 8 },
            "hornDown",
        );
        const [down] = await positionCues(show);
        const held = bar(page, down!.id, BRASS_ROW);
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();
        await expect(held).not.toHaveAttribute("data-picked", "true");
        // Horns down covers the row from count 8 on: a drag across it still marks counts
        await markCounts(page, "position", BRASS_ROW, { from: 12, to: 15 });
        await expect(addLine(page, "hornUp")).toBeVisible();
        await page.keyboard.press("Escape");
        expect(await cues(show)).toEqual([
            [8, "horn.down", null, null, null, ids(BRASS)],
        ]);
        // A click picks it
        const at = await countPoint(page, "position", BRASS_ROW, 12);
        await page.mouse.click(at.x, at.y);
        await expect(addMenu(page)).toHaveCount(0);
        await expect(held).toHaveAttribute("data-picked", "true");
        await expect(settings(page)).toBeVisible();
        // Picked, its body drags it: two counts later
        const width = await countWidth(page, "position", BRASS_ROW);
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.mouse.move(at.x + 2 * width, at.y, { steps: 8 });
        await page.mouse.up();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[10, "horn.down", null, null, null, ids(BRASS)]]);
        await expect(addMenu(page)).toHaveCount(0);

        // Picked, a click on it (not the second of a double-click) marks the count clicked:
        // it covers the row, and this is how one count under it gets a cue
        await page.waitForTimeout(600);
        const on = await countPoint(page, "position", BRASS_ROW, 16);
        await page.mouse.click(on.x, on.y);
        await expect(addMenu(page)).toBeVisible();
        await expect(addRange(page)).toHaveAttribute("data-count", "16");
        await expect(addRange(page)).toHaveAttribute("data-length", "1");
        await addLine(page, "hornUp").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [10, "horn.down", null, null, null, ids(BRASS)],
                [16, "horn.up", null, null, null, ids(BRASS)],
            ]);
    });

    test("typed in the menu's box: rotations, counts and a run, read with the name", async ({
        show,
    }) => {
        const { page } = show;
        const at = await countPoint(page, "position", GUARD_ROW, 36);
        await page.mouse.click(at.x, at.y);
        await addFilter(page).focus();
        await page.keyboard.type("toss 6x 8");
        expect(await addLines(page)).toEqual([
            ["rifleToss1", "Toss 6× · 8 counts"],
        ]);
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[36, "rifle.toss1", 8, 6, null, GUARD]]);

        // "spin 2 x3": three spins back to back, and the line says so
        const next = await countPoint(page, "position", GUARD_ROW, 48);
        await page.mouse.click(next.x, next.y);
        await addFilter(page).focus();
        await page.keyboard.type("spin 2 x3");
        expect(await addLines(page)).toEqual([
            ["rifleDropSpin", "Rifle drop spin · 2 counts ×3"],
        ]);
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        await expect
            .poll(async () => (await cues(show)).slice(1))
            .toEqual(
                [48, 50, 52].map((count) => [
                    count,
                    "rifle.dropSpin",
                    2,
                    null,
                    null,
                    GUARD,
                ]),
            );
        // The run is one undo step
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);
    });

    test("Add in the tab, and the key A, open the menu at the playhead for the selection", async ({
        show,
    }) => {
        const { page } = show;
        const add = page.getByTestId("cue-add-button");
        // Nobody selected: nobody to add for, and it says so
        await expect(add).toHaveAttribute("aria-disabled", "true");
        await pickWho(page, "Color Guard", 16);
        await goTo(page, "m1");
        await goTo(page, "m11");
        await expect(readout(page)).toContainText("ct 8/16");
        await expect(add).not.toHaveAttribute("aria-disabled", "true");
        await add.click();
        await expect(addMenu(page)).toBeVisible();
        await expect(addWho(page)).toHaveText("Color Guard 16");
        await expect(addRange(page)).toHaveText("Page 3, count 8 · 1 count");
        // From the toolbar no row's counts are outlined
        await expect(mark(page, "position")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(addMenu(page)).toHaveCount(0);

        await page.keyboard.press("a");
        await expect(addMenu(page)).toBeVisible();
        await addFilter(page).focus();
        await page.keyboard.type("toss 6");
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 6, 6, null, GUARD]]);
    });

    test("a chip always adds at the playhead for the selection, whatever is picked", async ({
        show,
    }) => {
        const { page } = show;
        await addOn(
            page,
            "position",
            GUARD_ROW,
            { from: 40, to: 45 },
            "rifleToss1",
        );
        await expect(settings(page)).toBeVisible();
        // The toss is picked and the playhead is on its count: a chip adds all the same
        await pickWho(page, "Color Guard", 16);
        await goTo(page, "m1");
        await goTo(page, "m13");
        await expect(readout(page)).toContainText("ct 16/16");
        await expect(page.getByTestId("cue-change-to")).toHaveCount(0);
        // One Toss chip for the rifle: no double
        await expect(page.getByTestId("cue-chip-rifleToss1")).toHaveText(
            "Toss",
        );
        await expect(page.getByTestId("cue-chip-rifleToss2")).toHaveCount(0);
        await page.getByTestId("cue-chip-rifleDropSpin").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [40, "rifle.toss1", 6, 6, null, GUARD],
                [48, "rifle.dropSpin", 2, null, null, GUARD],
            ]);
        // The settings line's own button changes the picked cue: the spin to a toss
        await page.getByTestId("cue-settings-what").click();
        await page.getByTestId("cue-what-rifleToss1").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [40, "rifle.toss1", 6, 6, null, GUARD],
                [48, "rifle.toss1", 2, 2, null, GUARD],
            ]);
    });

    test("a long press on a row opens the menu for that count, and its controls are a finger's size", async ({
        show,
    }, testInfo) => {
        test.skip(
            testInfo.project.name !== "browser-touch",
            "the touch layout's own scenario",
        );
        const { page } = show;
        const at = await countPoint(page, "position", GUARD_ROW, 40);
        await longPress(page, at);
        await expect(addMenu(page)).toBeVisible();
        await expect(addRange(page)).toHaveAttribute("data-count", "40");
        await expect(addRange(page)).toHaveAttribute("data-length", "1");
        // A finger has no keys until it asks: the box waits for a tap
        await expect(addFilter(page)).not.toBeFocused();
        for (const target of [
            addLine(page, "rifleToss1"),
            page.getByTestId("cue-add-more"),
            page.getByTestId("cue-add-fewer"),
        ]) {
            const box = (await target.boundingBox())!;
            expect(box.height).toBeGreaterThanOrEqual(44);
        }
        for (let i = 0; i < 5; i++)
            await page.getByTestId("cue-add-more").click();
        await expect(addLine(page, "rifleToss1")).toContainText("Toss 6×");
        await addLine(page, "rifleToss1").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([[40, "rifle.toss1", 6, 6, null, GUARD]]);
        // In the panel: the rotations' steppers and Add, a finger's size
        const panel = page.getByTestId("toolbar-panel");
        for (const id of [
            "cue-settings-rotations-more",
            "cue-settings-rotations-fewer",
            "cue-add-button",
        ]) {
            const box = (await panel.getByTestId(id).boundingBox())!;
            expect(box.height, id).toBeGreaterThanOrEqual(44);
            expect(box.width, id).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ path: test.info().outputPath("touch.png") });
    });
});

test.describe("on a show of 250", () => {
    test.use({ seedSql: bigShowSeedSql() });
    test.setTimeout(120_000);

    test("ten counts dragged on the Rifles row, then Toss, is a 10× rifle toss in the row and the list", async ({
        show,
    }) => {
        const { page } = show;
        await waitForSettledField(page);
        await showAnimateOn(page, "Position");
        await waitForIdle(page);
        // The saved group Rifles is under Groups
        await laneRow(page, "position", ROW.groups)
            .getByTestId("position-lane-row-toggle")
            .click();
        const RIFLES = "tag:2";
        await expect(laneRow(page, "position", RIFLES)).toBeVisible();

        // Ten counts where the rifles do nothing with a length, on a page where they hold
        // rifles (the last third of the show)
        const busy = (
            await show.query<{ beat_id: number; length: number }>(
                `SELECT c.beat_id, c.length FROM cues c
                 WHERE c.type = 'position' AND c.length IS NOT NULL AND EXISTS
                    (SELECT 1 FROM cue_marchers m WHERE m.cue_id = c.id
                        AND m.marcher_id IN (${BIG_RIFLES.join(",")}))`,
            )
        ).map((cue) => [cue.beat_id - 1, cue.beat_id - 1 + cue.length]);
        let from = 70 * BIG_PAGE_COUNTS;
        const free = (at: number) =>
            busy.every(([start, end]) => end! <= at - 2 || start! >= at + 12);
        while (!free(from) && from < BIG_COUNTS - 12) from++;
        expect(free(from)).toBe(true);
        const before = (await positionCues(show)).length;

        await markCounts(page, "position", RIFLES, { from, to: from + 9 });
        await expect(addWho(page)).toHaveText("Rifles 10");
        await expect(addRange(page)).toHaveAttribute("data-length", "10");
        await expect(addLine(page, "rifleToss1")).toContainText("Toss 10×");
        await page.screenshot({ path: test.info().outputPath("menu.png") });
        await addLine(page, "rifleToss1").click();
        await waitForIdle(page);

        const after = await positionCues(show);
        expect(after).toHaveLength(before + 1);
        const toss = after.find(
            (cue) =>
                cue.beat_id === from + 1 && cue.value === "builtin:rifle.toss1",
        )!;
        expect(toss.length).toBe(10);
        expect(rotationsOf(toss)).toBe(10);
        expect(toss.who).toBe(ids(BIG_RIFLES));
        // In the row: a block ten counts long that says what it is
        const block = bar(page, toss.id, RIFLES);
        await expect(block).toBeVisible();
        expect(await blockSpan(block)).toEqual([from, from + 10]);
        await expect(block).toHaveAccessibleName(/^Rifles 10: Toss 10×\./);
        await expect(block).toHaveAttribute("data-picked", "true");
        await expect(turns(page)).toHaveValue("10");
        await page.screenshot({ path: test.info().outputPath("row.png") });
        // In the list about the row
        await laneRow(page, "position", RIFLES)
            .getByTestId("position-lane-row-name")
            .click();
        // The list starts at the top of the show: wheel down to the toss, late in it
        const line = listLines(page, "position", from).first();
        await list(page, "position").hover();
        for (let i = 0; i < 400 && (await line.count()) === 0; i++) {
            await page.mouse.wheel(0, 400);
            await page.waitForTimeout(30);
        }
        await expect(line).toContainText("Toss 10×");
        await line.scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("list.png") });
        await showRows(page, "position");
        // One undo step
        await undo(page);
        await expect
            .poll(async () => (await positionCues(show)).length)
            .toBe(before);
    });
});
