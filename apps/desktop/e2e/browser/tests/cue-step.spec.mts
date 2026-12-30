import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, bandSeedSql } from "../bandSeed.mjs";
import { cueBlock, type ValueLane } from "../cueRows.mjs";

// Step entry, in Animate (docs/timeline/ui.md, UI-34): with the Step switch on, every entry
// that adds a cue at the playhead moves the playhead on, by the counts typed or by 1, so a run
// of changes is written without touching the timeline.
//
// 48 performers in five sections and four pages of 16 counts (`bandSeed`). A cue on beat n
// starts on count n - 1, and measure m starts on beat 4m - 3: measure 10 is beat 37, count 36,
// the fourth count of Page 3.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    transition: number | null;
    who: string;
};
const cuesOf = (show: Show, type: "equipment" | "facing" | "visible") =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length, transition,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = '${type}' ORDER BY id`,
    );
const FLAG = "builtin:equipment.flag";
const RIFLE = "builtin:equipment.rifle";
const SABRE = "builtin:equipment.sabre";
const GUARD = BAND.guard.join(",");

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const step = (page: Page) => page.getByTestId("cue-step-toggle");
const typed = (page: Page) => page.getByTestId("cue-typed-box");
const strip = (page: Page) => page.getByTestId("cue-adds-to");
const readout = (page: Page) => page.getByTestId("timeline-readout");
const settings = (page: Page) => page.getByTestId("cue-settings");
/** A cue's block in a lane: on the first row that draws it as a block of its own */
const cueBar = (page: Page, lane: ValueLane, cueId: number) =>
    cueBlock(page, lane, cueId);
/** The ids of the cues a lane draws picked: the Facing lane's bars, or another lane's blocks */
const pickedBars = (page: Page, lane: ValueLane | "facing") =>
    page
        .locator(
            lane === "facing"
                ? '[data-testid="facing-lane"] [data-picked="true"][data-cue-id]'
                : `[data-testid="${lane}-lane-block"][data-picked="true"]`,
        )
        .evaluateAll((picked) => [
            ...new Set(
                picked.flatMap((block) =>
                    (
                        block.getAttribute("data-cue-ids") ??
                        block.getAttribute("data-cue-id") ??
                        ""
                    )
                        .split(",")
                        .filter(Boolean)
                        .map(Number),
                ),
            ),
        ]);
/** The cues made since `before`, as [beat, value, length or turn] */
const made = async (
    show: Show,
    type: "equipment" | "facing",
    before: readonly CueRow[],
) => {
    const old = new Set(before.map((cue) => cue.id));
    return (await cuesOf(show, type))
        .filter((cue) => !old.has(cue.id))
        .map((cue) => [
            cue.beat_id,
            cue.value,
            type === "facing" ? cue.transition : cue.length,
            cue.who,
        ]);
};

/** Picks a group in the who panel */
async function pickWho(page: Page, name: string) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
        .click();
}
/** The Color Guard selected, and the playhead on count 36: Page 3's count 4 */
async function guardAtCount36(page: Page) {
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    // From the start: in Expert a seek to before the start flag would move the flag (UI-26)
    await goTo(page, "m1");
    await goTo(page, "m10");
    await expect(readout(page)).toContainText("ct 4/16");
}
/** Types entries into the box, Enter after each */
async function typeRun(page: Page, entries: readonly string[]) {
    for (const entry of entries) {
        await page.keyboard.type(entry);
        await page.keyboard.press("Enter");
    }
}
/** Zooms the timeline in about the playhead (Ctrl + wheel) */
async function zoomIn(page: Page, factor: number) {
    const box = (await page.getByTestId("timeline-playhead").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 60);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -Math.log(factor) / 0.0025);
    await page.keyboard.up("Control");
}

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("a typed run of four entries lands on four counts in a row and leaves the playhead after the last", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await guardAtCount36(page);

    // Off: the strip says where a choice lands, and no more
    await expect(step(page)).toHaveAttribute("aria-pressed", "false");
    await expect(step(page)).toHaveText("Step");
    await expect(strip(page)).toHaveText(
        "Adds to Color Guard 16 at Page 3 count 4",
    );
    await step(page).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");
    await expect(strip(page)).toHaveText(
        "Adds to Color Guard 16 at Page 3 count 4, then steps 1 count",
    );

    // What's typed says how far, in the strip and under the box
    await typed(page).click();
    await page.keyboard.type("rifle 8");
    await expect(page.getByTestId("cue-typed-says")).toContainText(
        "Rifle for 8 counts",
    );
    await expect(page.getByTestId("cue-typed-steps")).toHaveText(
        "Then steps 8 counts",
    );
    await expect(strip(page)).toHaveText(
        "Adds to Color Guard 16 at Page 3 count 4, then steps 8 counts",
    );
    await typed(page).fill("");

    await typeRun(page, ["flag", "rifle", "sabre", "rifle 2"]);
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([
            [37, FLAG, null, GUARD],
            [38, RIFLE, null, GUARD],
            [39, SABRE, null, GUARD],
            [40, RIFLE, 2, GUARD],
        ]);
    // Counts 36, 37, 38 and 39, then two counts on for the rifle held for 2
    await expect(readout(page)).toContainText("ct 9/16");
    await expect(strip(page)).toHaveText(
        "Adds to Color Guard 16 at Page 3 count 9, then steps 1 count",
    );
    // The box is empty and still has the cursor; no cue is left picked
    await expect(typed(page)).toBeFocused();
    await expect(typed(page)).toHaveValue("");
    expect(await pickedBars(page, "equipment")).toEqual([]);
    await expect(settings(page)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("run.png") });

    // One entry is one undo step. The playhead stays where the run left it
    await page.keyboard.press("Escape");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(async () => (await made(show, "equipment", before)).length)
        .toBe(3);
    await expect(readout(page)).toContainText("ct 9/16");
});

test("a chip steps one count and adds every time; typed counts step that many", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await guardAtCount36(page);
    await step(page).click();

    await chip(page, "sabre").click();
    await expect(readout(page)).toContainText("ct 5/16");
    await chip(page, "flag").click();
    await expect(readout(page)).toContainText("ct 6/16");
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([
            [37, SABRE, null, GUARD],
            [38, FLAG, null, GUARD],
        ]);
    expect(await pickedBars(page, "equipment")).toEqual([]);
    await expect(settings(page)).toHaveCount(0);

    await typed(page).click();
    await typeRun(page, ["rifle 8"]);
    await expect(readout(page)).toContainText("ct 14/16");
    await expect
        .poll(async () => (await made(show, "equipment", before)).at(-1))
        .toEqual([39, RIFLE, 8, GUARD]);
});

test("a Facing entry steps by its turn, so turns run back to back", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "facing");
    await guardAtCount36(page);
    await tab(page, "Facing").click();
    await step(page).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");

    await typed(page).click();
    await page.keyboard.type("back 4");
    await expect(page.getByTestId("cue-typed-steps")).toHaveText(
        "Then steps 4 counts",
    );
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 8/16");
    await typeRun(page, ["front 4"]);
    await expect(readout(page)).toContainText("ct 12/16");
    // A turn over 4 counts is stored as a transition of 5: it ends on its cue's count
    await expect
        .poll(() => made(show, "facing", before))
        .toEqual([
            [37, "builtin:facing.back", 5, GUARD],
            [41, "builtin:facing.front", 5, GUARD],
        ]);

    // A chip turns at once, and steps 1
    await page.keyboard.press("Escape");
    await chip(page, "back").click();
    await expect(readout(page)).toContainText("ct 13/16");
    await expect
        .poll(async () => (await made(show, "facing", before)).at(-1))
        .toEqual([45, "builtin:facing.back", null, GUARD]);
    expect(await pickedBars(page, "facing")).toEqual([]);
});

test("with Step off nothing steps: the cue made is picked and the next choice changes it", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await guardAtCount36(page);
    await expect(step(page)).toHaveAttribute("aria-pressed", "false");

    await chip(page, "sabre").click();
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([[37, SABRE, null, GUARD]]);
    await expect(readout(page)).toContainText("ct 4/16");
    await expect(settings(page)).toHaveAttribute("data-editing", "true");
    await typed(page).click();
    await typeRun(page, ["flag"]);
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([[37, FLAG, null, GUARD]]);
    await expect(readout(page)).toContainText("ct 4/16");
});

test("a cue the user picked is changed, not stepped past", async ({ show }) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await guardAtCount36(page);
    await step(page).click();
    await typed(page).click();
    await typeRun(page, ["sabre 4"]);
    await expect(readout(page)).toContainText("ct 8/16");
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([[37, SABRE, 4, GUARD]]);
    await page.keyboard.press("Escape");
    await waitForIdle(page);

    // Picked on its bar: the playhead rests on its end, the choices change it, and the strip
    // no longer says anything is added
    const id = (await cuesOf(show, "equipment")).at(-1)!.id;
    await cueBar(page, "equipment", id).click();
    await expect(settings(page)).toHaveAttribute("data-editing", "true");
    await expect(strip(page)).toHaveCount(0);
    const at = await readout(page).textContent();
    await chip(page, "flag").click();
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([[37, FLAG, 4, GUARD]]);
    await expect(readout(page)).toHaveText(at!);
    expect(await pickedBars(page, "equipment")).toEqual([id]);
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");
});

test("at the end of the show the entry lands and the playhead stays", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    await goTo(page, "m1");
    // Measure 16 is count 60 of 64
    await goTo(page, "m16");
    await expect(readout(page)).toContainText("ct 12/16");
    await step(page).click();
    await typed(page).click();
    await page.keyboard.type("sabre 8");
    // Four counts are left, and it says so
    await expect(page.getByTestId("cue-typed-steps")).toHaveText(
        "Then steps 4 counts",
    );
    await page.keyboard.press("Enter");
    await expect(readout(page)).toContainText("ct 16/16");
    // On the last count nothing is left to step: the strip drops it (the show's end has no
    // page count to name), and entries still land
    await expect(strip(page)).toHaveText("Adds to Color Guard 16");
    await typeRun(page, ["flag"]);
    await expect
        .poll(() => made(show, "equipment", before))
        .toEqual([
            [61, SABRE, 8, GUARD],
            [65, FLAG, null, GUARD],
        ]);
    await expect(readout(page)).toContainText("ct 16/16");
});

test("the playhead stays in view as it steps, zoomed in", async ({ show }) => {
    const { page } = show;
    await guardAtCount36(page);
    await zoomIn(page, 4);
    await step(page).click();
    await typed(page).click();
    await typeRun(page, ["flag 8", "rifle 8", "sabre 8"]);
    await expect(readout(page)).toContainText("Pg 4");
    await waitForIdle(page);
    // No "Playhead" chip at an edge, and the playhead's line is on the timeline
    await expect(page.getByTestId("timeline-playhead-chip")).toHaveCount(0);
    await expect(page.getByTestId("timeline-playhead")).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath("zoomed.png") });
});

test("the palette's Step entry is the switch, and a 1100 px window keeps it beside the box", async ({
    show,
}) => {
    const { page } = show;
    await page.setViewportSize({ width: 1100, height: 720 });
    await guardAtCount36(page);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("step entry");
    await page.getByRole("option", { name: /Step entry/ }).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "true");

    // The switch stays; the chips fold into More first
    await expect(step(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("cue-more")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("narrow.png") });

    // The same command turns it off
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("step entry");
    await page.getByRole("option", { name: /Step entry/ }).click();
    await expect(step(page)).toHaveAttribute("aria-pressed", "false");
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the switch is a finger's size beside the chips, and a chip steps", async ({
        show,
    }) => {
        const { page } = show;
        const before = await cuesOf(show, "equipment");
        await tab(page, "Select").click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: /^Color Guard/ })
            .first()
            .click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
        await tab(page, "Equipment").click();
        const box = (await step(page).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await step(page).click();
        await expect(step(page)).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({ path: test.info().outputPath("touch.png") });

        // From the start of the show: the cue lands on the first count, and the playhead
        // moves to the next
        await chip(page, "sabre").click();
        await expect
            .poll(() => made(show, "equipment", before))
            .toEqual([[1, SABRE, null, GUARD]]);
        await expect(readout(page)).toContainText("ct 1/16");
        expect(await pickedBars(page, "equipment")).toEqual([]);
    });
});
