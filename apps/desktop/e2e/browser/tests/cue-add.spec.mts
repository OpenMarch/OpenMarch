import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    longPress,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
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
    openRowList,
    pickBlock,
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
    addWhere,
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
/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, size: number) =>
    pickWhoIn(page, name, { size });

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
            "Page 3, counts 9–12 · 4 counts",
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
        await expect(addRange(page)).toHaveText("Page 3, counts 9–14");
        // The heading says the timing once (UI-43): a drag is for its counts, after which
        // they go back to what they had
        await expect(addWhere(page)).toHaveAttribute("data-how", "for");
        await expect(page.getByTestId("cue-add-how-for")).toHaveText(
            "For 6 counts, then back",
        );
        await expect(page.getByTestId("cue-add-then")).toContainText(
            "then back",
        );
        // The guard hold rifles there: the rifle's values, by name
        expect(await addLines(page)).toEqual([
            ["riflePortArms", "Port arms"],
            ["riflePresent", "Present"],
            ["rifleDropSpin", "Rifle drop spin"],
            ["rifleToss1", "Toss 6×"],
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

        // A click marks one count, where what is held lasts and a toss takes its own counts;
        // the menu's + marks more
        const at = await countPoint(page, "position", GUARD_ROW, 50);
        await page.mouse.click(at.x, at.y);
        await expect(addRange(page)).toHaveText("Page 4, count 3");
        await expect(addWhere(page)).toHaveAttribute("data-how", "from");
        await expect(page.getByTestId("cue-add-then")).toHaveText(
            "until changed",
        );
        await expect(addLine(page, "riflePresent")).toHaveText("Present");
        await expect(addLine(page, "rifleToss1")).toContainText("Toss 2×");
        await expect(addLine(page, "rifleToss1")).toContainText("2 counts");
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

    test("a toss's rotations are chosen when it is added and stay as its counts change, and stop at what a rifle takes", async ({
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
            "Color Guard 16: Toss 6×. Page 3, counts 9–14",
        );
        await expect(page.getByTestId("cue-settings-what")).toHaveText("Toss");
        await expect(counts(page)).toHaveValue("6");
        await expect(turns(page)).toHaveValue("6");

        // A count longer is more time for the same six rotations (UI-41)
        await longer(page).click();
        await waitForIdle(page);
        await expect(counts(page)).toHaveValue("7");
        await expect(turns(page)).toHaveValue("6");
        await expect(bar(page, toss!.id)).toHaveAccessibleName(/Toss 6×/);
        // So is an edge dragged in the lane: two counts shorter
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
            .toEqual([[40, "rifle.toss1", 5, 6, null, GUARD]]);

        // Only the rotations' own control changes them
        await fewerTurns(page).click();
        await waitForIdle(page);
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
            `Color Guard 16: Rifle drop spin, 4 times, every 2 counts. Page 3, counts 5–12. ${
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
        expect(lines[0]).toEqual(["toss", "Toss 4×"]);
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
        await expect(page.getByTestId("cue-add-how-for")).toHaveText(
            "For 8 counts, then back",
        );
        await expect(addLine(page, "toss")).toHaveText("Toss");
        await addLine(page, "toss").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [24, "flag.toss1", 8, 4, null, ids(BAND.guard.slice(4))],
                [24, "sabre.toss1", 8, 6, null, ids(BAND.guard.slice(0, 4))],
            ]);
    });

    test("a drag writes what is held for the marked counts, after which the row is as it was; a click writes what lasts", async ({
        show,
    }) => {
        const { page } = show;
        const BRASS_ROW = ROW.family("Brass");
        await markCounts(page, "position", BRASS_ROW, { from: 30, to: 33 });
        await expect(addWho(page)).toHaveText("Brass 26");
        await expect(page.getByTestId("cue-add-how-for")).toHaveText(
            "For 4 counts, then back",
        );
        await expect(addWhere(page)).toHaveAttribute("data-how", "for");
        await expect(addLine(page, "hornDown")).toHaveText("Horns down");
        await addLine(page, "hornDown").click();
        await waitForIdle(page);
        // Horns down for counts 30 to 33, on the first of them, with no lead-in (UI-41)
        await expect
            .poll(() => cues(show))
            .toEqual([[30, "horn.down", 4, null, null, ids(BRASS)]]);
        const [down] = await positionCues(show);
        const block = bar(page, down!.id, BRASS_ROW);
        await expect(block).toHaveAttribute("data-picked", "true");
        // It is a solid block over its counts that says the horns go back, and so does the
        // exact-moves list
        await expect(block).toHaveAttribute("data-layer", "moves");
        expect(await blockSpan(block)).toEqual([30, 34]);
        await expect(block).toHaveAccessibleName(
            "Brass 26: Horns down, then back. Page 2 count 15 to Page 3 count 2",
        );
        // "Same again" is a toss's: no + after it
        await expect(page.getByTestId("position-lane-plus")).toHaveCount(0);
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();
        // The field says what the brass hold as the playhead crosses it: down inside its
        // counts (measure 9 is count 32), and nothing but their usual after (measure 10)
        await pickWho(page, "Brass", 26);
        const does = page.getByTestId("selection-does-position");
        await goTo(page, "m9");
        await expect(does).toHaveText("Horns down");
        await goTo(page, "m10");
        await expect(does).toHaveCount(0);

        // One count: it lasts from there on, with the value's own change
        const at = await countPoint(page, "position", BRASS_ROW, 12);
        await page.mouse.click(at.x, at.y);
        await expect(addWhere(page)).toHaveAttribute("data-how", "from");
        await expect(page.getByTestId("cue-add-then")).toHaveText(
            "until changed",
        );
        await addLine(page, "hornDown").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [12, "horn.down", null, null, null, ids(BRASS)],
                [30, "horn.down", 4, null, null, ids(BRASS)],
            ]);
        await undo(page);
        await expect.poll(async () => (await cues(show)).length).toBe(1);
    });

    test("what a row holds is the row's own space: a click on it opens the menu with that cue first, a drag marks counts, and its name and its start pick it", async ({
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
        // Horns down covers the row from count 8 on: a drag across it marks counts
        await markCounts(page, "position", BRASS_ROW, { from: 12, to: 15 });
        await expect(addLine(page, "hornUp")).toBeVisible();
        await expect(page.getByTestId("cue-add-held")).toHaveCount(0);
        await page.keyboard.press("Escape");
        expect(await cues(show)).toEqual([
            [8, "horn.down", null, null, null, ids(BRASS)],
        ]);
        // A click on it, the first time and every time, opens the menu for that count, and
        // the menu's first line is the cue it is under
        const at = await countPoint(page, "position", BRASS_ROW, 12);
        await page.mouse.click(at.x, at.y);
        await expect(addMenu(page)).toBeVisible();
        await expect(addRange(page)).toHaveAttribute("data-count", "12");
        await expect(addRange(page)).toHaveAttribute("data-length", "1");
        const under = page.getByTestId("cue-add-held");
        await expect(under).toContainText("Horns down");
        await expect(under).toContainText("since Page 1, count 9");
        expect((await addLines(page))[0]![0]).toBe("held");
        await expect(held).not.toHaveAttribute("data-picked", "true");
        // Picking that line picks the cue and closes the menu, writing nothing
        await under.click();
        await expect(addMenu(page)).toHaveCount(0);
        await expect(held).toHaveAttribute("data-picked", "true");
        await expect(settings(page)).toBeVisible();
        expect(await cues(show)).toEqual([
            [8, "horn.down", null, null, null, ids(BRASS)],
        ]);
        // Picked or not, a click on it adds: one count under it gets a cue
        const on = await countPoint(page, "position", BRASS_ROW, 16);
        await page.mouse.click(on.x, on.y);
        await expect(addMenu(page)).toBeVisible();
        await expect(addRange(page)).toHaveAttribute("data-count", "16");
        await addLine(page, "hornUp").click();
        await waitForIdle(page);
        await expect
            .poll(() => cues(show))
            .toEqual([
                [8, "horn.down", null, null, null, ids(BRASS)],
                [16, "horn.up", null, null, null, ids(BRASS)],
            ]);
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();

        // Its name picks it directly, and so does its start
        await pickBlock(held);
        await expect(addMenu(page)).toHaveCount(0);
        await expect(held).toHaveAttribute("data-picked", "true");
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();
        await expect(held).not.toHaveAttribute("data-picked", "true");
        await held.getByTestId("position-lane-block-start").click();
        await expect(addMenu(page)).toHaveCount(0);
        await expect(held).toHaveAttribute("data-picked", "true");
    });

    test("the + after the picked toss stands clear of the next toss's name", async ({
        show,
    }) => {
        const { page } = show;
        await pickWhoIn(page, "Color Guard", { size: 16 });
        // Two tosses back to back: four counts, then eight
        for (const [from, to] of [
            [36, 39],
            [40, 47],
        ] as const) {
            await addOn(
                page,
                "position",
                GUARD_ROW,
                { from, to },
                "rifleToss1",
            );
            await page.keyboard.press("Escape");
        }
        const at = (from: number) =>
            blocks(page, "position", GUARD_ROW).and(
                page.locator(`[data-from="${from}"]`),
            );
        const names = at(40).getByTestId("position-lane-block-label");
        await expect(names).toHaveText(["Toss 8×"]);
        // The first one picked: its + stands on the second's first counts (UI-43)
        await pickBlock(at(36));
        const add = (await plus(page, "position").boundingBox())!;
        const next = (await at(40).boundingBox())!;
        expect(add.x).toBeLessThan(next.x + next.width);
        expect(add.x + add.width).toBeGreaterThan(next.x);
        // Its name is whole beside the +, or not drawn where neither side has room: never
        // under it. The block still says what it is to a pointer and a screen reader
        for (const name of await names.all()) {
            const box = (await name.boundingBox())!;
            expect(
                box.x >= add.x + add.width || box.x + box.width <= add.x,
            ).toBe(true);
            await expect(name).toHaveText("Toss 8×");
        }
        await expect(at(40)).toHaveAccessibleName(/Toss 8×/);
        // Done with the first: the + goes, and the name has its block again
        await page.keyboard.press("Escape");
        await expect(plus(page, "position")).toHaveCount(0);
        await expect(names).toHaveText(["Toss 8×"]);
        const back = (await names.first().boundingBox())!;
        expect(back.x - next.x).toBeLessThan(12);
    });

    test("marking counts moves the playhead to the first of them and leaves the edit window on their page", async ({
        show,
    }) => {
        const { page } = show;
        const BRASS_ROW = ROW.family("Brass");
        const window = page.getByTestId("timeline-window-line");
        // The start flag on Page 2: a click on its box in the ruler
        const at = await countPoint(page, "position", BRASS_ROW, 20);
        const ruler = (await page
            .getByTestId("timeline-page-ruler")
            .first()
            .boundingBox())!;
        await page.mouse.click(at.x, ruler.y + ruler.height - 6);
        await waitForIdle(page);
        await expect(window).toContainText("Editing Page 2's move");
        // Counts marked on Page 3: the window is Page 3 up to the count marked, as a click
        // on that count in the ruler leaves it, and not Page 2 through Page 3 (UI-41)
        await markCounts(page, "position", BRASS_ROW, { from: 44, to: 45 });
        await expect(readout(page)).toContainText("Pg 3 · ct 12/16");
        await expect(window).toContainText("Editing Page 3, counts 1–12");
        await expect(addRange(page)).toHaveText("Page 3, counts 13–14");
        await page.keyboard.press("Escape");
        // Counts marked before the start flag: the playhead goes to the first of them, where
        // the menu says it is, and the flag doesn't swap with it
        await markCounts(page, "position", BRASS_ROW, { from: 4, to: 5 });
        await expect(readout(page)).toContainText("Pg 1 · ct 4/16");
        await expect(window).toContainText("Editing Page 1, counts 1–4");
        await expect(addRange(page)).toHaveText("Page 1, counts 5–6");
        // The heading follows counts typed with a name as they are typed
        await addFilter(page).focus();
        await page.keyboard.type("down 6");
        await expect(addRange(page)).toHaveText("Page 1, counts 5–10");
        await expect(mark(page, "position")).toHaveAttribute("data-to", "10");
        await page.keyboard.press("Escape");
        expect(await cues(show)).toEqual([]);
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

    test("Add in the tab, and the key A, open the menu at the playhead: for everyone with nobody selected, and for the selection", async ({
        show,
    }) => {
        const { page } = show;
        const add = page.getByTestId("cue-add-button");
        // Nobody selected: Add is for everyone (UI-41)
        await expect(add).toHaveText("Add");
        await add.click();
        await expect(addMenu(page)).toBeVisible();
        await expect(addWho(page)).toHaveText("Everyone 48");
        await page.keyboard.press("Escape");
        await expect(addMenu(page)).toHaveCount(0);
        // Performers selected: the button after their chips lists everything else for them
        await pickWho(page, "Color Guard", 16);
        await goTo(page, "m1");
        await goTo(page, "m11");
        await expect(readout(page)).toContainText("ct 8/16");
        await expect(add).toHaveText("More…");
        await add.click();
        await expect(addMenu(page)).toBeVisible();
        await expect(addWho(page)).toHaveText("Color Guard 16");
        await expect(addRange(page)).toHaveText("Page 3, count 9");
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

    test("a chip adds at the playhead for the selection, and a picked cue is changed in its own line", async ({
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
        // The toss is picked: the line is its own, with no chips (UI-41)
        await expect(settings(page)).toBeVisible();
        await expect(page.getByTestId("cue-chips")).toHaveCount(0);
        await page.getByTestId("cue-settings-done").click();
        await expect(settings(page)).toHaveCount(0);
        // Let go of, the chips are back for the selection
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
        // In the panel: the picked toss's rotation steppers, a finger's size, and Add once the
        // toss is let go of (UI-41: a picked cue's line has its settings alone)
        const panel = page.getByTestId("toolbar-panel");
        const fingerSized = async (id: string) => {
            const box = (await panel.getByTestId(id).boundingBox())!;
            expect(box.height, id).toBeGreaterThanOrEqual(44);
            expect(box.width, id).toBeGreaterThanOrEqual(44);
        };
        await fingerSized("cue-settings-rotations-more");
        await fingerSized("cue-settings-rotations-fewer");
        await expect(panel.getByTestId("cue-add-button")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await fingerSized("cue-add-button");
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
        await openRowList(page, "position", RIFLES);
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
