import { test, expect, type Show } from "../fixtures.mjs";
import type { Locator, Page } from "@playwright/test";
import {
    clickMarcher,
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { bigShowSeedSql } from "../bigShowSeed.mjs";
import { ROW, cueBlock, pickBlock } from "../cueRows.mjs";
import {
    addLine,
    addMenu,
    addOn,
    addRange,
    countPoint,
    countWidth,
    mark,
    rowTrack,
} from "../cueAdd.mjs";

// Editing a show that already has cues is safe (docs/timeline/ui.md, UI-43): nothing on a block
// that is not picked drags it, a click seeks to the count clicked and nowhere else, and no edit
// made for a part of a cue's performers reaches the rest of them.
//
// The band: 48 performers in five sections and four pages of 16 counts (`bandSeed`), with no
// Position cue. A cue on beat n starts on count n - 1.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    who: string;
};
const positionCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'position' ORDER BY beat_id, value, id`,
    );
/** The Position cues as [count, value, length, who] */
const cues = async (show: Show) =>
    (await positionCues(show)).map((cue) => [
        cue.beat_id - 1,
        cue.value.replace("builtin:", ""),
        cue.length,
        cue.who,
    ]);
const ids = (list: readonly number[]) => list.join(",");
const GUARD = ids(BAND.guard);
const GUARD_ROW = ROW.section("Color Guard");
const BRASS_ROW = ROW.family("Brass");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
const done = async (page: Page) => {
    await page.getByTestId("cue-settings-done").click();
    await expect(settings(page)).toHaveCount(0);
};
const middle = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** The count drawn under a point of a row */
const countAt = async (page: Page, rowKey: string, x: number) => {
    const track = (await rowTrack(page, "position", rowKey).boundingBox())!;
    const width = await countWidth(page, "position", rowKey);
    return Math.floor((x - track.x) / width);
};

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Position");
    await waitForIdle(show.page);
});

test("a drag across a block that is not picked marks counts and never moves its cue; a picked block drags", async ({
    show,
}) => {
    const { page } = show;
    // The brass: horns down from count 8 on. Not picked
    await addOn(page, "position", BRASS_ROW, { from: 8, to: 8 }, "hornDown");
    await done(page);
    const [down] = await positionCues(show);
    const held = cueBlock(page, "position", down!.id, BRASS_ROW);
    await expect(held).not.toHaveAttribute("data-picked", "true");
    const saved = [[8, "horn.down", null, ids(BRASS)]];

    // From its name, and from its start, across to count 39: counts are marked, as anywhere on
    // the row, and the menu opens for them
    const end = await countPoint(page, "position", BRASS_ROW, 39);
    for (const part of [
        "position-lane-block-label",
        "position-lane-block-start",
    ]) {
        const from = await middle(held.getByTestId(part).first());
        const first = await countAt(page, BRASS_ROW, from.x);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 10 });
        await expect(mark(page, "position")).toHaveAttribute(
            "data-from",
            String(first),
        );
        await expect(mark(page, "position")).toHaveAttribute("data-to", "40");
        await page.mouse.up();
        await expect(addMenu(page)).toBeVisible();
        await expect(addRange(page)).toHaveAttribute(
            "data-count",
            String(first),
        );
        await expect(addLine(page, "hornUp")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(addMenu(page)).toHaveCount(0);
        await waitForIdle(page);
        expect(await cues(show)).toEqual(saved);
    }

    // A toss on the guard's row, not picked: a drag that starts on it marks counts too
    await addOn(
        page,
        "position",
        GUARD_ROW,
        { from: 36, to: 41 },
        "rifleToss1",
    );
    await done(page);
    const both = [...saved, [36, "rifle.toss1", 6, GUARD]];
    expect(await cues(show)).toEqual(both);
    const toss = cueBlock(
        page,
        "position",
        (await positionCues(show))[1]!.id,
        GUARD_ROW,
    );
    await expect(toss).not.toHaveAttribute("data-picked", "true");
    // It has no edges to drag until it is picked
    await toss.hover();
    await expect(toss.getByTestId("position-lane-cue-end")).toHaveCount(0);
    const on = await countPoint(page, "position", GUARD_ROW, 38);
    const to = await countPoint(page, "position", GUARD_ROW, 45);
    await page.mouse.move(on.x, on.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await expect(mark(page, "position")).toHaveAttribute("data-from", "38");
    await expect(mark(page, "position")).toHaveAttribute("data-to", "46");
    await page.mouse.up();
    await expect(addMenu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await waitForIdle(page);
    expect(await cues(show)).toEqual(both);

    // Picked, the same drag moves it: two counts later
    await pickBlock(toss);
    await expect(toss).toHaveAttribute("data-picked", "true");
    await expect(toss.getByTestId("position-lane-cue-end")).toHaveCount(1);
    const width = await countWidth(page, "position", GUARD_ROW);
    const grab = await countPoint(page, "position", GUARD_ROW, 38);
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 2 * width, grab.y, { steps: 10 });
    await page.mouse.up();
    await expect
        .poll(() => cues(show))
        .toEqual([...saved, [38, "rifle.toss1", 6, GUARD]]);
});

test("a click on a block puts the playhead on the count clicked, and nowhere else", async ({
    show,
}) => {
    const { page } = show;
    await addOn(page, "position", BRASS_ROW, { from: 8, to: 8 }, "hornDown");
    await done(page);
    const [down] = await positionCues(show);
    const held = cueBlock(page, "position", down!.id, BRASS_ROW);
    // Its name picks it: the playhead is on the count under the click, not at the end of the
    // show, where what they hold from here on ends
    const name = await middle(
        held.getByTestId("position-lane-block-label").first(),
    );
    const count = await countAt(page, BRASS_ROW, name.x);
    expect(count).toBeGreaterThan(7);
    expect(count).toBeLessThan(16);
    await page.mouse.click(name.x, name.y);
    await expect(held).toHaveAttribute("data-picked", "true");
    await expect(readout(page)).toContainText(`Pg 1 · ct ${count}/16`);
    await done(page);

    // A toss over counts 36 to 41: a click on count 38 picks it with the playhead there, not on
    // the count it ends
    await addOn(
        page,
        "position",
        GUARD_ROW,
        { from: 36, to: 41 },
        "rifleToss1",
    );
    await done(page);
    const toss = cueBlock(
        page,
        "position",
        (await positionCues(show))[1]!.id,
        GUARD_ROW,
    );
    const at = await countPoint(page, "position", GUARD_ROW, 38);
    await page.mouse.click(at.x, at.y);
    await expect(toss).toHaveAttribute("data-picked", "true");
    await expect(readout(page)).toContainText("Pg 3 · ct 6/16");
    // Picked, another click on it goes to that count too
    const later = await countPoint(page, "position", GUARD_ROW, 40);
    await page.mouse.click(later.x, later.y);
    await expect(toss).toHaveAttribute("data-picked", "true");
    await expect(readout(page)).toContainText("Pg 3 · ct 8/16");
    expect((await cues(show))[1]).toEqual([36, "rifle.toss1", 6, GUARD]);
});

test("with Only G1 on, the trash and the Delete keys take G1 out and leave the cue to the rest", async ({
    show,
}) => {
    const { page } = show;
    await addOn(
        page,
        "position",
        GUARD_ROW,
        { from: 36, to: 41 },
        "rifleToss1",
    );
    await done(page);
    const [first] = await positionCues(show);
    const toss = cueBlock(page, "position", first!.id, GUARD_ROW);
    const rest = ids(BAND.guard.slice(1));
    const trash = page.getByTestId("cue-settings-delete");

    // G1 alone selected, and the cue picked: the change is for Only G1
    await clickMarcher(page, "G1");
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G1"]);
    await pickBlock(toss);
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    // One control takes G1 out: the trash, which says so
    await expect(trash).toHaveAccessibleName("Remove G1");
    await expect(page.getByTestId("cue-settings-take-out")).toHaveCount(0);
    await trash.click();
    await expect.poll(() => cues(show)).toEqual([[36, "rifle.toss1", 6, rest]]);
    // One undo puts G1 back
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(() => cues(show))
        .toEqual([[36, "rifle.toss1", 6, GUARD]]);

    // The keys follow the same rule: Delete, then Backspace after an undo
    for (const key of ["Delete", "Backspace"]) {
        await pickBlock(toss);
        await expect(trash).toHaveAccessibleName("Remove G1");
        await page.keyboard.press(key);
        await expect
            .poll(() => cues(show))
            .toEqual([[36, "rifle.toss1", 6, rest]]);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => cues(show))
            .toEqual([[36, "rifle.toss1", 6, GUARD]]);
    }

    // All 16: the trash says it deletes for all of them, and does
    await pickBlock(toss);
    await page.getByTestId("cue-scope-all").click();
    await expect(trash).toHaveAccessibleName("Delete for all 16");
    await trash.click();
    await expect.poll(() => cues(show)).toEqual([]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(() => cues(show))
        .toEqual([[36, "rifle.toss1", 6, GUARD]]);

    // With nobody selected it is plain "Delete cue", and the Delete key deletes it
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(0);
    await pickBlock(toss);
    await expect(page.getByTestId("cue-scope")).toHaveCount(0);
    await expect(trash).toHaveAccessibleName("Delete cue");
    await page.keyboard.press("Delete");
    await expect.poll(() => cues(show)).toEqual([]);
});

test("selecting performers who share nobody with the picked cue lets go of it", async ({
    show,
}) => {
    const { page } = show;
    await addOn(
        page,
        "position",
        GUARD_ROW,
        { from: 36, to: 41 },
        "rifleToss1",
    );
    await done(page);
    const [first] = await positionCues(show);
    const toss = cueBlock(page, "position", first!.id, GUARD_ROW);

    // One of its own selected: it stays picked, and the switch says who a change is for
    await clickMarcher(page, "G1");
    await pickBlock(toss);
    await expect(page.getByTestId("cue-scope-only")).toBeVisible();
    await clickMarcher(page, "G2");
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G2"]);
    await expect(toss).toHaveAttribute("data-picked", "true");
    await expect(page.getByTestId("cue-scope-only")).toBeVisible();

    // A trumpet, who is not in it: the line lets go of the cue, and is the trumpet's to add on
    await clickMarcher(page, "T1");
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T1"]);
    await expect(settings(page)).toHaveCount(0);
    await expect(toss).not.toHaveAttribute("data-picked", "true");
    expect(await cues(show)).toEqual([[36, "rifle.toss1", 6, GUARD]]);
});

test.describe("a long edit window", () => {
    // 100 pages of 16 counts (`bigShowSeed`): a window can pass through many sets
    test.use({ seedSql: bigShowSeedSql() });
    test.setTimeout(90_000);

    test("the window line says how many sets a long window passes, all of them on a click, and stays inside its background", async ({
        show,
    }) => {
        const { page } = show;
        const ruler = (await page
            .getByTestId("timeline-page-ruler")
            .first()
            .boundingBox())!;
        const y = ruler.y + ruler.height - 6;
        // Zoomed out, so many pages are in view. A page's box far along, then its start flag
        // dragged back: the window runs through every set between
        await page.mouse.move(ruler.x + 400, y);
        await page.keyboard.down("Control");
        await page.mouse.wheel(0, 900);
        await page.keyboard.up("Control");
        await waitForIdle(page);
        await page.mouse.click(ruler.x + 1200, y);
        await waitForIdle(page);
        // The start flag, dragged back to an early page (a finger's layout has no Shift)
        const flag = (await page
            .getByTestId("timeline-start-pennant")
            .boundingBox())!;
        await page.mouse.move(flag.x + 3, flag.y + flag.height / 2);
        await page.mouse.down();
        await page.mouse.move(ruler.x + 220, flag.y + flag.height / 2, {
            steps: 16,
        });
        await page.mouse.up();
        await waitForIdle(page);

        const line = page.getByTestId("timeline-window-line");
        const through = line.getByTestId("timeline-window-through");
        await expect(through).toHaveAttribute("data-count", /^\d+$/);
        const sets = Number(await through.getAttribute("data-count"));
        expect(sets).toBeGreaterThan(3);
        // Not every set by name: how many
        await expect(through).toHaveText(`· ${sets} sets`);
        await expect(line).not.toContainText("through sets");
        /** Nothing of the line runs past its own box, and the box is inside the window */
        const inside = () =>
            line.evaluate((el) => {
                const box = el.getBoundingClientRect();
                return (
                    el.scrollWidth <= el.clientWidth + 1 &&
                    box.right <= window.innerWidth &&
                    [...el.querySelectorAll("*")].every(
                        (part) =>
                            part.getBoundingClientRect().right <= box.right + 1,
                    )
                );
            });
        expect(await inside()).toBe(true);
        // In a narrower window too
        await page.setViewportSize({ width: 1100, height: 700 });
        await waitForIdle(page);
        await expect(through).toBeVisible();
        expect(await inside()).toBe(true);
        // All of them, on a click or a tap
        await through.click();
        await expect(
            page.getByTestId("timeline-window-through-all"),
        ).toContainText(/through sets \d+, \d+, /);
    });
});
