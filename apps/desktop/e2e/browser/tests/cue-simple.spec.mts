import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    openCueTab,
    pickWho,
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BAND_CUES, BRASS, EVERYONE, bandSeedSql } from "../bandSeed.mjs";
import { ROW, cueBlock, pickBlock, row, rowNames } from "../cueRows.mjs";
import { addLine, addMenu, addWho, countPoint } from "../cueAdd.mjs";

// Animate, simpler (docs/timeline/ui.md, UI-41): the tab's line shows one of three things (how
// to start, the selected with what they can do, or the picked cue), only the open tab's lane is
// drawn unless one is kept in view, the rows start with one for everyone, and a row's name
// selects its performers.
//
// The band: 48 performers in five sections and four pages of 16 counts (`bandSeed`).

test.use({ seedSql: bandSeedSql() });

const GUARD_ROW = ROW.section("Color Guard");
const line = (page: Page, kind: string) => page.getByTestId(`cue-tab-${kind}`);
const addButton = (page: Page) => page.getByTestId("cue-add-button");
const settings = (page: Page) => page.getByTestId("cue-settings");
const lane = (page: Page, kind: string) => page.getByTestId(`${kind}-lane`);
const selectedIds = (page: Page) =>
    page.evaluate(() =>
        [...window.fieldTest!.selection()].sort((a, b) => a - b),
    );
const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);

async function openAnimate(page: Page, tab: "Equipment" | "Position") {
    await waitForSettledField(page);
    await showAnimateOn(page, tab);
    await waitForIdle(page);
}

/** Checks or clears a lane's "Keep in view" in the Lanes menu */
async function keepInView(page: Page, kind: string) {
    await page.getByTestId("timeline-lanes-button").click();
    await page.getByTestId(`lanes-menu-pin-${kind}`).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("timeline-lanes-menu")).toHaveCount(0);
}

test("the tab's line shows how to start, then the selected with what they can do, then the picked cue alone", async ({
    show,
}) => {
    const { page } = show;
    await openAnimate(page, "Equipment");
    const tab = line(page, "equipment");

    // Nobody selected: Add, which is for everyone, and how to start. No chips
    await expect(tab).toHaveAttribute("data-state", "start");
    await expect(addButton(page)).toHaveText("Add");
    await expect(addButton(page)).not.toHaveAttribute("data-more", "true");
    await expect(page.getByTestId("cue-start-hint")).toBeVisible();
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await expect(settings(page)).toHaveCount(0);

    // Performers selected: who and where, what they can do, and More… for the rest
    await pickWho(page, "Color Guard", { size: 16 });
    await expect(tab).toHaveAttribute("data-state", "selection");
    await expect(page.getByTestId("cue-who")).toContainText("Color Guard");
    await expect(page.getByTestId("cue-chip-flag")).toBeVisible();
    await expect(addButton(page)).toHaveText("More…");
    await expect(addButton(page)).toHaveAttribute("data-more", "true");
    await expect(page.getByTestId("cue-start-hint")).toHaveCount(0);
    // A chip says a value and nothing else: no numbers
    await expect(page.locator('[data-testid^="cue-count-"]')).toHaveCount(0);

    // A cue picked: its own line and nothing else
    await pickBlock(cueBlock(page, "equipment", BAND_CUES.sabresA, GUARD_ROW));
    await expect(tab).toHaveAttribute("data-state", "cue");
    await expect(settings(page)).toBeVisible();
    await expect(page.getByTestId("cue-settings-who")).toBeVisible();
    await expect(page.getByTestId("cue-settings-delete")).toBeVisible();
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await expect(addButton(page)).toHaveCount(0);

    // Escape lets go of the cue first, and the selection stays
    const before = await selectedIds(page);
    expect(before.length).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(settings(page)).toHaveCount(0);
    await expect(tab).toHaveAttribute("data-state", "selection");
    expect(await selectedIds(page)).toEqual(before);
});

test("only the open tab's lane is drawn, and a lane kept in view stays beside it", async ({
    show,
}) => {
    const { page } = show;
    await openAnimate(page, "Equipment");
    const others = (open: string) =>
        ["equipment", "visible", "position", "posture", "facing"].filter(
            (kind) => kind !== open,
        );
    await expect(lane(page, "equipment")).toBeVisible();
    for (const kind of others("equipment"))
        await expect(lane(page, kind), kind).toHaveCount(0);

    // Another tab: its lane takes the place
    await openCueTab(page, "Position");
    await expect(lane(page, "position")).toBeVisible();
    for (const kind of others("position"))
        await expect(lane(page, kind), kind).toHaveCount(0);

    // Equipment kept in view: it stays, as one row, whichever tab is open
    await keepInView(page, "equipment");
    await expect(lane(page, "equipment")).toBeVisible();
    await expect(lane(page, "position")).toBeVisible();
    await openCueTab(page, "Visible");
    await expect(lane(page, "visible")).toBeVisible();
    await expect(lane(page, "equipment")).toBeVisible();
    await expect(lane(page, "position")).toHaveCount(0);
    // And let go of
    await keepInView(page, "equipment");
    await expect(lane(page, "equipment")).toHaveCount(0);
});

type CueRow = { beat_id: number; value: string; who: string };
const positionCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT beat_id, value,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'position' ORDER BY beat_id, value, id`,
    );

test("the first row is everyone, and a cue added on it is for all of the band it fits", async ({
    show,
}) => {
    const { page } = show;
    await openAnimate(page, "Position");
    const names = await rowNames(page, "position");
    expect(names[0]).toBe(`Everyone${EVERYONE.length}`);
    await expect(row(page, "position", ROW.band)).toBeVisible();

    // A click on a count of the Everyone row: the menu is for the whole band
    const at = await countPoint(page, "position", ROW.band, 12);
    await page.mouse.click(at.x, at.y);
    await expect(addMenu(page)).toBeVisible();
    await expect(addWho(page)).toHaveText(`Everyone ${EVERYONE.length}`);
    // Horns down is for those holding a horn there: all of the brass, in one cue
    await addLine(page, "hornDown").click();
    await expect(addMenu(page)).toHaveCount(0);
    await waitForIdle(page);
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            {
                beat_id: 13,
                value: "builtin:horn.down",
                who: sorted(BRASS).join(","),
            },
        ]);
});

test("a row's name selects its performers, and with Shift adds them to the selection", async ({
    show,
}) => {
    const { page } = show;
    await openAnimate(page, "Position");
    const name = (key: string) =>
        row(page, "position", key).getByTestId("position-lane-row-name");

    await name(ROW.section("Snare")).click();
    await expect.poll(() => selectedIds(page)).toEqual(sorted(BAND.snares));
    // The line is about them now
    await expect(line(page, "position")).toHaveAttribute(
        "data-state",
        "selection",
    );
    await expect(page.getByTestId("cue-who")).toContainText("Snare");

    // Another row's name takes the selection's place
    await name(GUARD_ROW).click();
    await expect.poll(() => selectedIds(page)).toEqual(sorted(BAND.guard));
    // With Shift it adds
    await name(ROW.section("Snare")).click({ modifiers: ["Shift"] });
    await expect
        .poll(() => selectedIds(page))
        .toEqual(sorted([...BAND.snares, ...BAND.guard]));

    // Everyone's name selects the whole band
    await name(ROW.band).click();
    await expect
        .poll(() => selectedDrillNumbers(page))
        .toHaveLength(EVERYONE.length);
});
