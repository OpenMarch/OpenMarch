import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    clickMarcher,
    emulateTouchScreen,
    selectedDrillNumbers,
    showAnimateOn,
    tap,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
    waitForTouchLayout,
    clearSelection,
    touchLayout,
} from "../app.mjs";
import { BAND, BAND_CUES, BRASS, bandSeedSql } from "../bandSeed.mjs";
import {
    ROW,
    blockTexts,
    blocks,
    cueBlock,
    row,
    rowNames,
    rows,
    pickBlock,
    keepInView,
} from "../cueRows.mjs";

// The cue lanes with many performers and many cues (docs/timeline/ui.md, UI-39): the lane whose
// tab is open has a row for each family, section and saved group, always the same rows, and each
// row says what its people hold and do in the shortest words that are still true. The other
// lanes are one row. A change to a cue made for more than the selection says who it's for
// (UI-30).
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
/** Changes what the picked cue is, from its name in the settings line (UI-40) */
async function changeTo(page: Page, key: string) {
    await page.getByTestId("cue-settings-what").click();
    await page.getByTestId(`cue-what-${key}`).click();
}
/** The brass's cue as the trumpets' row draws it */
const brassOnTrumpets = (page: Page) =>
    cueBlock(page, "equipment", BAND_CUES.brassDown, ROW.section("Trumpet"));
/** The rows a lane shows, by their keys */
const rowKeys = (page: Page, lane: "equipment" | "visible") =>
    rows(page, lane).evaluateAll((all) =>
        all.map((el) => el.getAttribute("data-row-key")),
    );
/**
 * Nothing in the four value lanes stands for rows that aren't shown. (The Facing lane has rows
 * of its own, UI-31.)
 */
const expectNoMore = async (page: Page) => {
    for (const lane of ["equipment", "visible", "position", "posture"]) {
        const all = page.getByTestId(`${lane}-lane`);
        await expect(
            all.locator('[data-testid$="-more-rows"], [data-testid$="-more"]'),
        ).toHaveCount(0);
        await expect(all.getByText(/^\+\d+/)).toHaveCount(0);
    }
};

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string) => pickWhoIn(page, name);

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

const BAND_ROWS = [
    "Everyone48",
    "Brass26",
    "Trumpet12",
    "Mellophone8",
    "Tuba6",
    "Snare6",
    "Color Guard16",
    "Groups2",
];

test("the open lane's rows are everyone, the families, sections and saved groups, whoever is selected; a lane kept in view is one row", async ({
    show,
}) => {
    const { page } = show;
    // Animate opens on Equipment: the brass (a family) open to its sections, the sections that
    // are a family alone, and the saved groups folded into one row. Each says how many it holds
    await expect(tab(page, "Equipment")).toHaveAttribute(
        "aria-selected",
        "true",
    );
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    await expectNoMore(page);
    // Only the open tab's lane is drawn (UI-41). Visible, kept in view, is one row about everyone
    await expect(page.getByTestId("visible-lane")).toHaveCount(0);
    await keepInView(page, "visible");
    await expect(rows(page, "visible")).toHaveCount(0);
    await expect(page.getByTestId("visible-lane-main")).toHaveAttribute(
        "data-row-key",
        ROW.band,
    );
    const closed = (await page.getByTestId("visible-lane").boundingBox())!;

    // A family's rows fold away and come back
    const brass = row(page, "equipment", ROW.family("Brass"));
    await expect(brass).toHaveAttribute("data-open", "true");
    await brass.getByTestId("equipment-lane-row-toggle").click();
    await expect(brass).toHaveAttribute("data-open", "false");
    await expect
        .poll(() => rowNames(page, "equipment"))
        .toEqual([
            "Everyone48",
            "Brass26",
            "Snare6",
            "Color Guard16",
            "Groups2",
        ]);
    // And the saved groups' row opens into a row for each
    const groups = row(page, "equipment", ROW.groups);
    await expect(groups).toHaveAttribute("data-open", "false");
    await groups.getByTestId("equipment-lane-row-toggle").click();
    await expect
        .poll(() => rowNames(page, "equipment"))
        .toEqual([
            "Everyone48",
            "Brass26",
            "Snare6",
            "Color Guard16",
            "Groups2",
            "Brass26",
            "Soloists2",
        ]);
    // With the brass open again there are ten rows, more than the lane shows at once: the
    // rows scroll inside the lane, which stays the height it was, and the timeline doesn't move
    await brass.getByTestId("equipment-lane-row-toggle").click();
    const area = page.getByTestId("equipment-lane-rows");
    await expect(area).toHaveAttribute("data-rows", "10");
    await expect(page.getByTestId("equipment-lane-rows-scroll")).toBeVisible();
    const soloists = page
        .getByTestId("equipment-lane-row-name")
        .filter({ hasText: "Soloists" });
    await expect(soloists).toHaveCount(0);
    const tall = (await area.boundingBox())!;
    const timelineAt = () =>
        page.getByTestId("timeline-viewport").evaluate((v) => v.scrollTop);
    const before = await timelineAt();
    await page.mouse.move(tall.x + tall.width / 2, tall.y + tall.height / 2);
    await page.mouse.wheel(0, 200);
    await expect(soloists).toBeVisible();
    expect((await area.boundingBox())!.height).toBe(tall.height);
    expect(await timelineAt()).toBe(before);
    await page.screenshot({ path: test.info().outputPath("rows.png") });
    await groups.getByTestId("equipment-lane-row-toggle").click();
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);

    // The selection changes no row: the trumpets' own row is marked, and the family holding
    // them says so quietly
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    await expect(
        row(page, "equipment", ROW.section("Trumpet")),
    ).toHaveAttribute("data-selection", "exact");
    await expect(brass).toHaveAttribute("data-selection", "some");
    await expect(
        row(page, "equipment", ROW.section("Tuba")),
    ).not.toHaveAttribute("data-selection");
    await expect(row(page, "equipment", ROW.selected)).toHaveCount(0);
    // A lane that is one row is about the selection, and says how many
    await expect(page.getByTestId("visible-lane-main")).toHaveAttribute(
        "data-row-key",
        ROW.selected,
    );
    await expect(page.getByTestId("visible-lane-who")).toHaveText("12");

    // A click on a lane's name opens its tab: its rows are the same ones, open as they were
    // left, and Equipment, which isn't kept in view, is no longer drawn
    await brass.getByTestId("equipment-lane-row-toggle").click();
    await page.getByTestId("visible-lane-name").click();
    await expect(tab(page, "Visible")).toHaveAttribute("aria-selected", "true");
    // (with the brass folded, the trumpets' own row isn't shown: the selection has a row of
    // its own, pinned first)
    await expect
        .poll(() => rowNames(page, "visible"))
        .toEqual([
            "Selected12",
            "Everyone48",
            "Brass26",
            "Snare6",
            "Color Guard16",
            "Groups2",
        ]);
    await expect(page.getByTestId("equipment-lane")).toHaveCount(0);
    await expectNoMore(page);
    const open = (await page.getByTestId("visible-lane").boundingBox())!;
    expect(open.height).toBeGreaterThan(closed.height);
    await page.screenshot({ path: test.info().outputPath("visible.png") });
});

test("a row says what its people hold and do: everyone, all but a few, and a group", async ({
    show,
}) => {
    const { page } = show;
    // The trumpets: nothing in their hands with everyone, then with the brass, then T1 alone
    // (a soloist), then all twelve
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.section("Trumpet")))
        .toEqual([
            "Trumpet 12: T1: No equipment. Page 3, counts 9–16",
            "Trumpet 12: No equipment. From Page 4, count 1 on",
            "Trumpet 12: No equipment, then back. Page 1, counts 1–4",
            "Trumpet 12: No equipment, then back. Page 2, counts 5–12",
        ]);
    // The family's row says the same of more people: the soloists by their group's name
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.family("Brass")))
        .toEqual([
            "Brass 26: Soloists: No equipment. Page 3, counts 9–16",
            "Brass 26: M1, T1–12: No equipment. From Page 4, count 1 on",
            "Brass 26: No equipment, then back. Page 1, counts 1–4",
            "Brass 26: No equipment, then back. Page 2, counts 5–12",
        ]);
    // The guard: flags again is going back to what they hold anyway, said quietly (no name on
    // the block); the sabres are two groups, each by its drill numbers
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.section("Color Guard")))
        .toEqual([
            "Color Guard 16: Flag. Page 1 count 9 to Page 2 count 16",
            "Color Guard 16: Rifle. From Page 3, count 1 on",
            "Color Guard 16: No equipment, then back. Page 1, counts 1–4",
            "Color Guard 16: G1–4: Sabre, then back. Page 2, counts 9–16",
            "Color Guard 16: G5–6, G9: Sabre, then back. Page 2 count 13 to Page 3 count 4",
        ]);
    const home = cueBlock(
        page,
        "equipment",
        BAND_CUES.guardFlags,
        ROW.section("Color Guard"),
    );
    await expect(home).toHaveText("");
    await expect(
        cueBlock(
            page,
            "equipment",
            BAND_CUES.sabresA,
            ROW.section("Color Guard"),
        ),
    ).toHaveText("G1–4 · Sabre");
    // What lasts is drawn under what ends
    await expect(home).toHaveAttribute("data-layer", "held");
    await expect(brassOnTrumpets(page)).toHaveAttribute("data-layer", "moves");
    // The snares only ever put theirs down with everyone
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.section("Snare")))
        .toEqual(["Snare 6: No equipment, then back. Page 1, counts 1–4"]);

    // Visible, kept in view as one row about everyone: who is off the field, and from where
    await keepInView(page, "visible");
    await expect
        .poll(() => blockTexts(page, "visible", ROW.band))
        .toEqual([
            "Everyone 48: Color Guard: Hidden. Page 1, counts 1–8",
            "Everyone 48: Visible. Page 1 count 9 to Page 3 count 16",
            "Everyone 48: Snare: Hidden. Page 4, counts 1–8",
            "Everyone 48: M1, S1–6, T1: Hidden. From Page 4, count 9 on",
        ]);
    // Every block says it in a tooltip too
    await expect(brassOnTrumpets(page)).toHaveAttribute(
        "title",
        "Trumpet 12: No equipment, then back. Page 2, counts 5–12",
    );
});

test("a selection that is no row of its own gets a Selected row, pinned first", async ({
    show,
}) => {
    const { page } = show;
    // T1 and T2, picked on the field: no row is those two
    await clickMarcher(page, "T1");
    await clickMarcher(page, "T2", { add: true });
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(2);
    await expect
        .poll(() => rowNames(page, "equipment"))
        .toEqual(["Selected2", ...BAND_ROWS]);
    await expect.poll(() => rowKeys(page, "equipment")).toContain(ROW.selected);
    // It says what the two of them do, as any row does
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.selected))
        .toEqual([
            "Selected 2: T1: No equipment. Page 3, counts 9–16",
            "Selected 2: No equipment. From Page 4, count 1 on",
            "Selected 2: No equipment, then back. Page 1, counts 1–4",
            "Selected 2: No equipment, then back. Page 2, counts 5–12",
        ]);
    // The rows holding them say so, and none is marked as the selection
    await expect(
        row(page, "equipment", ROW.section("Trumpet")),
    ).toHaveAttribute("data-selection", "some");
    await expect(
        page.locator(
            '[data-testid="equipment-lane-row"][data-selection="exact"]',
        ),
    ).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("selected.png") });

    // The soloists are a saved group, whose row is folded away: a Selected row still. Open
    // the groups and the soloists' own row is the selection
    await pickWho(page, "Soloists");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(2);
    await expect(row(page, "equipment", ROW.selected)).toHaveCount(1);
    await row(page, "equipment", ROW.groups)
        .getByTestId("equipment-lane-row-toggle")
        .click();
    await expect(row(page, "equipment", ROW.selected)).toHaveCount(0);
    // It is the tenth row, below what the lane shows: the rows scroll to it
    const own = page.locator(
        '[data-testid="equipment-lane-row"][data-selection="exact"]',
    );
    await expect(own.getByTestId("equipment-lane-row-name")).toHaveText(
        "Soloists2",
    );
    await expect(own).toBeInViewport();

    // The toolbar's line starts with who a choice is for
    await expect(page.getByTestId("cue-who")).toContainText("Soloists 2");
});

test("a click on a block that is one cue picks it: its settings are in the tab, and the block is marked on every row", async ({
    show,
}) => {
    const { page } = show;
    await expect(page.getByTestId("cue-settings")).toHaveCount(0);
    await brassOnTrumpets(page).click();
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    // The brass's cue is on each brass row, and picked on each
    await expect(
        blocks(page, "equipment").and(
            page.locator(
                `[data-cue-ids="${BAND_CUES.brassDown}"][data-picked="true"]`,
            ),
        ),
    ).toHaveCount(4);
    // And in the row for everyone, above them
    await expect(
        blocks(page, "equipment", ROW.band).and(page.locator("[data-picked]")),
    ).toHaveCount(1);
    await expect(
        blocks(page, "equipment").and(page.locator("[data-picked]")),
    ).toHaveCount(4);
    // Another block picks another cue
    await pickBlock(
        cueBlock(
            page,
            "equipment",
            BAND_CUES.sabresA,
            ROW.section("Color Guard"),
        ),
    );
    await expect(
        blocks(page, "equipment").and(page.locator('[data-picked="true"]')),
    ).toHaveAttribute("data-cue-ids", String(BAND_CUES.sabresA));
    // In another lane too
    await tab(page, "Visible").click();
    await pickBlock(
        cueBlock(page, "visible", BAND_CUES.snaresOff, ROW.section("Snare")),
    );
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    await expect(
        cueBlock(page, "visible", BAND_CUES.snaresOff, ROW.section("Snare")),
    ).toHaveAttribute("data-picked", "true");
});

test("on a tablet, a tap on a lane's name opens its tab in place of Select", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    try {
        await waitForTouchLayout(page);
        await waitForSettledField(page);
        await tab(page, "Select").click();
        await expect(rows(page, "equipment")).toHaveCount(0);
        await page.getByTestId("equipment-lane-name").click();
        await expect(tab(page, "Equipment")).toHaveAttribute(
            "aria-selected",
            "true",
        );
        await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
        // A row's name and its fold are a finger's reach
        const brass = row(page, "equipment", ROW.family("Brass"));
        const fold = (await brass
            .getByTestId("equipment-lane-row-toggle")
            .boundingBox())!;
        // Just off the arrow, as a finger lands
        await tap(page, {
            x: fold.x + fold.width / 2,
            y: fold.y + fold.height + 3,
        });
        await expect(brass).toHaveAttribute("data-open", "false");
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
    await brassOnTrumpets(page).click();

    // The picked cue was made for the brass: the switch says who a change is for, on Only
    const scope = page.getByTestId("cue-scope");
    await expect(scope).toBeVisible();
    await expect(page.getByTestId("cue-scope-only")).toHaveText(
        "Only Trumpet 12",
    );
    await expect(page.getByTestId("cue-scope-all")).toHaveText("All 26");
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    // The chips never change the picked cue (UI-40): its name in the settings line does
    await expect(page.getByTestId("cue-change-to")).toHaveCount(0);
    await expect(page.getByTestId("cue-settings-what")).toHaveText(
        "No equipment",
    );
    await page.screenshot({ path: test.info().outputPath("only-all.png") });

    await changeTo(page, "rifle");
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
    await expect(page.getByTestId("cue-settings-what")).toHaveText("Rifle");
    const made = (await equipmentCues(show)).find(
        (c) => c.beat_id === 21 && c.value === RIFLE,
    )!;
    // Their row says it of all of them, and the brass's row of them alone
    const own = cueBlock(page, "equipment", made.id, ROW.section("Trumpet"));
    await expect(own).toHaveAttribute("data-picked", "true");
    await expect(own).toHaveAccessibleName(
        "Trumpet 12: Rifle, then back. Page 2, counts 5–12",
    );
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.family("Brass")))
        .toEqual(
            expect.arrayContaining([
                "Brass 26: Trumpet: Rifle, then back. Page 2, counts 5–12",
                "Brass 26: Mellophone and Tuba: No equipment, then back. Page 2, counts 5–12",
            ]),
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
    await brassOnTrumpets(page).click();
    await page.getByTestId("cue-scope-all").click();
    await expect(page.getByTestId("cue-scope-all")).toHaveAttribute(
        "aria-checked",
        "true",
    );

    await changeTo(page, "rifle");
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
    await expect(page.getByTestId("cue-scope-all")).toHaveText("All 48");
    await page.getByTestId("cue-scope-all").click();
    await changeTo(page, "side2");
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
    await changeTo(page, "side2");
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

/** Where the field is drawn in the window, its pane, and the readout over it */
const fieldBoxes = (page: Page) =>
    page.evaluate(() => {
        const pane = document
            .querySelector('[data-testid="fieldCanvas"]')!
            .getBoundingClientRect();
        const view = window.fieldTest!.viewport();
        const readout = document
            .querySelector('[data-testid="selection-readout"]')
            ?.getBoundingClientRect();
        const top = pane.y + view.pan.y;
        return {
            pane: { top: pane.y, bottom: pane.bottom },
            field: { top, bottom: top + view.field!.height * view.zoom },
            zoom: view.zoom,
            settling: view.settling === true,
            readoutTop: readout?.y ?? null,
        };
    });

for (const [width, height] of [
    [1440, 900],
    [1100, 700],
] as const)
    test(`at ${width}×${height}, selecting performers refits the field into its shorter pane, and leaves a view moved by hand alone`, async ({
        show,
    }) => {
        const { page } = show;
        // The touch project's window is its own size
        test.skip(touchLayout(), "the mouse layout's window sizes");
        await page.setViewportSize({ width, height });
        await waitForSettledField(page);
        // A window resized under a view keeps that view's zoom: fitted again here, as the
        // window opens at its size
        await page
            .getByRole("button", { name: /reset zoom and center$/ })
            .click();
        await waitForIdle(page);
        const fitted = async () => {
            await expect
                .poll(async () => (await fieldBoxes(page)).settling)
                .toBe(false);
            await waitForSettledField(page);
            return fieldBoxes(page);
        };
        const before = await fitted();
        expect(before.field.bottom).toBeLessThanOrEqual(before.pane.bottom);

        // The Selected row makes the timeline taller and the field's pane shorter (UI-43)
        await pickWho(page, "Soloists");
        await expect
            .poll(async () => (await fieldBoxes(page)).pane.bottom)
            .toBeLessThan(before.pane.bottom);
        await expect
            .poll(async () => (await fieldBoxes(page)).zoom)
            .toBeLessThan(before.zoom);
        const after = await fitted();
        // The whole field is in its pane again
        expect(after.field.top).toBeGreaterThanOrEqual(after.pane.top);
        expect(after.field.bottom).toBeLessThanOrEqual(after.pane.bottom);
        // The readout is below the front yard numbers, whose outside edge is 11.2 of the
        // field's 85.33 steps from the front: 0.87 of the way down it
        const depth = after.field.bottom - after.field.top;
        expect(after.readoutTop).not.toBeNull();
        expect(after.readoutTop!).toBeGreaterThan(
            after.field.top + 0.87 * depth,
        );

        // Nobody selected: the pane is as tall as it was, and the field fits it as it did
        await clearSelection(page);
        await expect
            .poll(async () => (await fieldBoxes(page)).zoom)
            .toBeCloseTo(before.zoom, 4);

        // A view moved by hand (a notch of the wheel and back) keeps its zoom
        const pane = (await page.getByTestId("fieldCanvas").boundingBox())!;
        await page.mouse.move(
            pane.x + pane.width / 2,
            pane.y + pane.height / 2,
        );
        await page.mouse.wheel(0, 2);
        await page.mouse.wheel(0, -2);
        await waitForIdle(page);
        const moved = await fieldBoxes(page);
        await pickWho(page, "Soloists");
        await expect
            .poll(async () => (await fieldBoxes(page)).pane.bottom)
            .toBeLessThan(before.pane.bottom);
        // Past the wait a refit would take
        await page.waitForTimeout(800);
        expect((await fieldBoxes(page)).zoom).toBeCloseTo(moved.zoom, 6);
    });

test("the list's Select them selects performers hidden on this count too, and says how many are", async ({
    show,
}) => {
    const { page } = show;
    // The show's first count: the guard is hidden for its first eight
    await page.getByTestId("equipment-lane-view-list").click();
    await page.getByTestId("equipment-lane-list-find").fill("color guard");
    await expect(page.getByTestId("equipment-lane-list-title")).toHaveText(
        "Exact moves · Color Guard 16",
    );
    await page.getByTestId("equipment-lane-list-select").click();
    await expect
        .poll(() => selectedDrillNumbers(page))
        .toEqual(BAND.guard.map((_, i) => `G${i + 1}`).sort());
    await expect(
        page.locator("[data-sonner-toast]", {
            hasText:
                "16 selected performers are hidden on this count. The field draws them faint while selected.",
        }),
    ).toBeVisible();
});
