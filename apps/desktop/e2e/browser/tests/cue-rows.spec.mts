import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    emulateTouchScreen,
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND, BAND_CUES, BRASS, bandSeedSql } from "../bandSeed.mjs";

// The cue lanes with many performers and many cues (docs/timeline/ui.md, UI-30): each kind is one
// row about the selection, the kind whose tab is open unfolds a row per part, and a change to a cue
// made for more than the selection says who it's for.
//
// 48 performers in five sections, the saved groups Brass and Soloists, and 15 cues (`bandSeed`).
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    who: string;
};
const equipmentCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'equipment' ORDER BY id`,
    );
const NONE = "builtin:equipment.none";
const RIFLE = "builtin:equipment.rifle";

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
/** A cue's bar in a lane's main row */
const mainBar = (page: Page, lane: string, cueId: number) =>
    page.locator(
        `[data-testid="${lane}-lane-main"] [data-testid="${lane}-lane-cue"][data-cue-id="${cueId}"]`,
    );
const parts = (page: Page, lane: string) =>
    page.getByTestId(`${lane}-lane-part`);
const partNames = (page: Page, lane: string) =>
    page.getByTestId(`${lane}-lane-part-name`).allTextContents();

/** Picks a group in the who panel */
async function pickWho(page: Page, name: string) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
        .click();
}

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("a cue made for more than the selection is quiet and says whose it is; the selection's own is not", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);

    // The row says who it is about
    await expect(page.getByTestId("equipment-lane-who")).toHaveText(
        "Trumpet12",
    );
    // The brass's cue reaches the trumpets: drawn quiet, with the group's name
    const brass = mainBar(page, "equipment", BAND_CUES.brassDown);
    await expect(brass).toHaveAttribute("data-quiet", "true");
    await expect(brass.getByTestId("equipment-lane-cue-owner")).toHaveText(
        "Brass",
    );
    // Their own cue is drawn as a cue always was, with no name: it's theirs
    const own = mainBar(page, "equipment", BAND_CUES.trumpetsDown);
    await expect(own).toBeVisible();
    await expect(own).not.toHaveAttribute("data-quiet", "true");
    await expect(own.getByTestId("equipment-lane-cue-owner")).toHaveCount(0);
    // The soloists' cue reaches one trumpet: a mark on its count, and no bar in the row
    await expect(page.getByTestId("equipment-lane-marks")).toHaveAttribute(
        "data-counts",
        "40",
    );
    await expect(
        mainBar(page, "equipment", BAND_CUES.soloistsDown),
    ).toHaveCount(0);
    // The guard's cues aren't about the trumpets at all
    await expect(mainBar(page, "equipment", BAND_CUES.guardFlags)).toHaveCount(
        0,
    );
    await page.screenshot({ path: test.info().outputPath("quiet.png") });

    // The toolbar says what a choice will do: add a cue for them here
    await expect(page.getByTestId("cue-adds-to")).toHaveText(
        "Adds to Trumpet 12",
    );
});

test("only the kind whose tab is open unfolds its part rows; the others stay one row", async ({
    show,
}) => {
    const { page } = show;
    // Animate opens on Equipment: a row per section and saved group with a cue of its own, then
    // the cues for performers picked by hand, packed into as few rows as they fit
    await expect(tab(page, "Equipment")).toHaveAttribute(
        "aria-selected",
        "true",
    );
    await expect
        .poll(() => partNames(page, "equipment"))
        .toEqual([
            "Trumpet12",
            "Color Guard16",
            "Brass26",
            "Soloists2",
            "Hand-picked",
            "Hand-picked",
        ]);
    // Visible is one row, and says how many more it has
    await expect(parts(page, "visible")).toHaveCount(0);
    await expect(page.getByTestId("visible-lane-more")).toHaveText("+3");
    const closed = (await page.getByTestId("visible-lane").boundingBox())!;

    // A click on a lane's name opens its tab, which unfolds it and folds the other
    await page.getByTestId("visible-lane-name").click();
    await expect(tab(page, "Visible")).toHaveAttribute("aria-selected", "true");
    await expect
        .poll(() => partNames(page, "visible"))
        .toEqual(["Snare6", "Color Guard16", "Soloists2"]);
    await expect(page.getByTestId("visible-lane-more")).toHaveCount(0);
    await expect(parts(page, "equipment")).toHaveCount(0);
    await expect(page.getByTestId("equipment-lane-more")).toHaveText("+6");
    const open = (await page.getByTestId("visible-lane").boundingBox())!;
    expect(open.height).toBeGreaterThan(closed.height);
    await page.screenshot({ path: test.info().outputPath("unfolded.png") });

    // A part's bar is the real cue: a click picks it, and its settings are in the tab
    await page
        .locator(
            `[data-testid="visible-lane-part"] [data-cue-id="${BAND_CUES.snaresOff}"]`,
        )
        .click();
    await expect(page.getByTestId("cue-settings")).toBeVisible();
});

test("on a tablet, a tap on a lane's name opens its tab in place of Select", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    try {
        await expect(page.locator("#inspector-dock")).toBeVisible();
        await waitForSettledField(page);
        await tab(page, "Select").click();
        await expect(parts(page, "equipment")).toHaveCount(0);
        await page.getByTestId("equipment-lane-name").click();
        await expect(tab(page, "Equipment")).toHaveAttribute(
            "aria-selected",
            "true",
        );
        await expect(parts(page, "equipment")).toHaveCount(6);
    } finally {
        await stop();
    }
});

test("Only makes the selection a cue of its own on the wider cue's count, in one undo step", async ({
    show,
}) => {
    const { page } = show;
    const before = await equipmentCues(show);
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await mainBar(page, "equipment", BAND_CUES.brassDown).click();

    // The picked cue was made for the brass: the switch says who a change is for, on Only
    const scope = page.getByTestId("cue-scope");
    await expect(scope).toBeVisible();
    await expect(page.getByTestId("cue-scope-only")).toHaveText(
        "Only Trumpet 12",
    );
    await expect(page.getByTestId("cue-scope-all")).toHaveText("All Brass 26");
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    // And the chips say they change it
    await expect(page.getByTestId("cue-change-to")).toHaveText("Change to");
    await expect(page.getByTestId("cue-adds-to")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("only-all.png") });

    await chip(page, "rifle").click();
    const rest = BRASS.filter((id) => !BAND.trumpets.includes(id)).join(",");
    await expect
        .poll(async () =>
            (await equipmentCues(show))
                .filter((c) => c.beat_id === 21)
                .map((c) => [c.value, c.length, c.who]),
        )
        .toEqual([
            // The others keep the cue as it was
            [NONE, 8, rest],
            // The trumpets have their own, on its count and for as long
            [RIFLE, 8, BAND.trumpets.join(",")],
        ]);
    // Their cue is the picked one now, and it's all theirs: nothing left to choose between
    await expect(page.getByTestId("cue-settings")).toHaveAttribute(
        "data-editing",
        "true",
    );
    await expect(scope).toHaveCount(0);
    await expect(chip(page, "rifle")).toHaveAttribute("aria-pressed", "true");
    const made = (await equipmentCues(show)).find(
        (c) => c.beat_id === 21 && c.value === RIFLE,
    )!;
    await expect(mainBar(page, "equipment", made.id)).not.toHaveAttribute(
        "data-quiet",
        "true",
    );

    // One undo puts the brass's cue back whole
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => equipmentCues(show)).toEqual(before);
});

test("All changes the cue for everyone it was made for", async ({ show }) => {
    const { page } = show;
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await mainBar(page, "equipment", BAND_CUES.brassDown).click();
    await page.getByTestId("cue-scope-all").click();
    await expect(page.getByTestId("cue-scope-all")).toHaveAttribute(
        "aria-checked",
        "true",
    );

    await chip(page, "rifle").click();
    await expect
        .poll(async () =>
            (await equipmentCues(show))
                .filter((c) => c.beat_id === 21)
                .map((c) => [c.id, c.value, c.length, c.who]),
        )
        .toEqual([[BAND_CUES.brassDown, RIFLE, 8, BRASS.join(",")]]);
    // Still the same cue, still wider than the selection, still on All
    await expect(page.getByTestId("cue-scope-all")).toHaveAttribute(
        "aria-checked",
        "true",
    );
});

const facingCues = (show: Show) =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = 'facing' AND beat_id = 17 ORDER BY id`,
    );
const EVERYONE_IDS = Array.from({ length: 48 }, (_, i) => i + 1);

/** Selects the trumpets and picks the whole band's turn to the back in the Facing lane */
async function pickBandTurn(page: Page) {
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await tab(page, "Facing").click();
    await page
        .getByTestId("facing-lane-row")
        .getByTestId("facing-lane-hold")
        .first()
        .click();
    await expect(page.getByTestId("cue-scope")).toBeVisible();
}

// The Facing lane shows the selection's rows while its tab is open (UI-31), and its picked cue
// has the same switch in the toolbar
test("a Facing cue made for more than the selection has the switch too: All turns everyone", async ({
    show,
}) => {
    const { page } = show;
    await pickBandTurn(page);
    await expect(page.getByTestId("cue-scope-only")).toHaveText(
        "Only Trumpet 12",
    );
    await expect(page.getByTestId("cue-scope-all")).toHaveText(
        "All 48 performers",
    );
    await page.getByTestId("cue-scope-all").click();
    await chip(page, "side2").click();
    await expect
        .poll(async () =>
            (await facingCues(show)).map((c) => [c.id, c.value, c.who]),
        )
        .toEqual([
            [
                BAND_CUES.everyoneBack,
                "builtin:facing.side2",
                EVERYONE_IDS.join(","),
            ],
        ]);
});

test("Only turns the selected alone, as an edit to a partly selected Facing cue always did", async ({
    show,
}) => {
    const { page } = show;
    await pickBandTurn(page);
    await chip(page, "side2").click();
    await expect
        .poll(async () => (await facingCues(show)).map((c) => [c.value, c.who]))
        .toEqual([
            [
                "builtin:facing.back",
                EVERYONE_IDS.filter((id) => !BAND.trumpets.includes(id)).join(
                    ",",
                ),
            ],
            ["builtin:facing.side2", BAND.trumpets.join(",")],
        ]);
});
