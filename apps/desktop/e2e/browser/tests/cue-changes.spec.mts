import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimateOn,
    showWorkspaceMode,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
    changeStep,
    clearSelection,
    closeTransportMore,
    touchLayout,
    longPress,
} from "../app.mjs";
import { BAND, BAND_CUES, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { ROW, cueBlock, pickBlock, keepInView } from "../cueRows.mjs";

// What the selection's cues are and do, in Animate (docs/timeline/ui.md, UI-31): the Facing lane
// is one row about the selection like the other cue lanes, taking the selection out of a cue is
// a button of its own beside the trash (UI-41),
// the field's readout says what the selected do and picks the cue behind it, and Previous change
// and Next change step the playhead between their cues.
//
// 48 performers in five sections, the saved groups Brass and Soloists, and 15 cues (`bandSeed`).
// A cue on beat n starts on count n - 1.
test.use({ seedSql: bandSeedSql() });

type CueRow = { id: number; beat_id: number; value: string; who: string };
const cuesOf = (show: Show, type: "equipment" | "facing" | "visible") =>
    show.query<CueRow>(
        `SELECT id, beat_id, value,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = '${type}' ORDER BY id`,
    );

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
/** The Facing lane's diamonds: the count each is on, and whether it is quiet */
const diamonds = (page: Page) =>
    page
        .getByTestId("facing-lane-key")
        .evaluateAll((keys) =>
            keys.map((key) => [
                Number(key.getAttribute("data-count")),
                key.getAttribute("data-quiet") === "true" ? "quiet" : "solid",
            ]),
        );
const diamondAt = (page: Page, count: number) =>
    page.locator(`[data-testid="facing-lane-key"][data-count="${count}"]`);

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string) => pickWhoIn(page, name);

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("the Facing lane, kept in view, is one row of diamonds with its tab closed, and shows the selection's rows with it open", async ({
    show,
}) => {
    const { page } = show;
    // Animate opens on Equipment, and draws only that lane (UI-41): Facing is kept in view
    await expect(page.getByTestId("facing-lane")).toHaveCount(0);
    await keepInView(page, "facing");
    // Nobody selected: every change has its diamond, none quiet, and the name says no who
    await expect
        .poll(() => diamonds(page))
        .toEqual([
            [16, "solid"],
            [24, "solid"],
            [32, "solid"],
        ]);
    await expect(page.getByTestId("facing-lane-who")).toHaveCount(0);

    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // Animate opens on Equipment, so Facing is closed: its one row, saying who it is about and
    // how many rows it would unfold
    await expect(tab(page, "Equipment")).toHaveAttribute(
        "aria-selected",
        "true",
    );
    await expect(page.getByTestId("facing-lane-who")).toHaveText("Trumpet12");
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(0);
    await expect(page.getByTestId("facing-lane-more")).toHaveText("+1");
    const closed = (await page.getByTestId("facing-lane").boundingBox())!;

    // A click on its name opens the Facing tab, which unfolds the trumpets' row of turns
    await page.getByTestId("facing-lane-name").click();
    await expect(tab(page, "Facing")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(1);
    await expect(page.getByTestId("facing-lane-more")).toHaveCount(0);
    await expect(
        page.getByTestId("facing-lane-row").getByTestId("facing-lane-hold"),
    ).toHaveCount(2);
    const open = (await page.getByTestId("facing-lane").boundingBox())!;
    expect(open.height).toBeGreaterThan(closed.height);

    // Another tab folds it again
    await tab(page, "Visible").click();
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(0);
    await expect(page.getByTestId("facing-lane-more")).toHaveText("+1");
});

test("a facing change made for more than the selection is a quiet diamond that says whose it is", async ({
    show,
}) => {
    const { page } = show;
    await keepInView(page, "facing");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // The whole band's two turns reach the trumpets: quiet. The guard's turn on count 24 isn't
    // about them, so it isn't drawn
    await expect
        .poll(() => diamonds(page))
        .toEqual([
            [16, "quiet"],
            [32, "quiet"],
        ]);
    await diamondAt(page, 16).hover();
    // (The tooltip keeps a second copy of its text for screen readers)
    await expect(page.getByTestId("facing-lane-key-owner").first()).toHaveText(
        "Made for 48 performers",
    );
    await page.screenshot({
        path: test.info().outputPath("quiet-diamond.png"),
    });
    await page.mouse.move(0, 0);

    // A click picks the band's cue and keeps the trumpets, as a quiet Equipment bar does: the
    // switch then says who a change is for
    await diamondAt(page, 16).click();
    await expect(page.getByTestId("cue-scope")).toBeVisible();
    expect(await selectedDrillNumbers(page)).toHaveLength(12);

    // The guard's own turn is solid beside the band's
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    await expect
        .poll(() => diamonds(page))
        .toEqual([
            [16, "quiet"],
            [24, "solid"],
            [32, "quiet"],
        ]);
    await expect(page.getByTestId("facing-lane-who")).toHaveText(
        "Color Guard16",
    );
});

test("with Only on, the trash takes the selection out of the cue in one undo step, and the cue stays for the rest", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // The brass's cue has a block on the trumpets' own row
    await pickBlock(
        cueBlock(
            page,
            "equipment",
            BAND_CUES.brassDown,
            ROW.section("Trumpet"),
        ),
    );
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );

    // One control takes them out: the trash, which says who (UI-43). There is no second
    // button for it
    const trash = page.getByTestId("cue-settings-delete");
    await expect(trash).toHaveAccessibleName("Remove Trumpet 12");
    await expect(page.getByTestId("cue-settings-take-out")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("take-out.png") });

    await trash.click();
    const rest = BRASS.filter((id) => !BAND.trumpets.includes(id)).join(",");
    await expect
        .poll(async () =>
            (await cuesOf(show, "equipment")).map((c) => [c.id, c.who]),
        )
        .toEqual(
            before.map((c) => [
                c.id,
                c.id === BAND_CUES.brassDown ? rest : c.who,
            ]),
        );

    // One undo puts the trumpets back in the brass's cue
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
});

test("with All on, the trash deletes the cue for everyone in it, and says for how many", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // The brass's cue has a block on the trumpets' own row
    await pickBlock(
        cueBlock(
            page,
            "equipment",
            BAND_CUES.brassDown,
            ROW.section("Trumpet"),
        ),
    );
    // The switch starts on Only, where the trash takes the trumpets out; on All it is the
    // whole cue's (UI-43)
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    const trash = page.getByTestId("cue-settings-delete");
    await expect(trash).toHaveAccessibleName("Remove Trumpet 12");
    await page.getByTestId("cue-scope-all").click();
    await expect(trash).toHaveAccessibleName("Delete for all 26");
    await trash.click();
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).map((c) => c.id))
        .toEqual(
            before.map((c) => c.id).filter((id) => id !== BAND_CUES.brassDown),
        );
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
});

test("the readout says what the selected do at the playhead, and an entry picks the cue behind it", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
    const does = (kind: string) => page.getByTestId(`selection-does-${kind}`);
    // At the start the guard hold nothing and are hidden; they face the front, their default
    await expect(page.getByTestId("selection-readout")).toContainText(
        "16 selected",
    );
    await expect(does("equipment")).toHaveText("No equipment");
    await expect(does("visible")).toHaveText("Hidden");
    await expect(does("facing")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("readout.png") });

    // The entry picks the cue that hides them and opens its tab
    await does("visible").click();
    await expect(tab(page, "Visible")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    await expect(
        cueBlock(
            page,
            "visible",
            BAND_CUES.guardOff,
            ROW.section("Color Guard"),
        ),
    ).toHaveAttribute("data-picked", "true");

    // Measure 7 is count 24: four of them hold sabres and the rest flags, and they all face
    // side 1
    await goTo(page, "m7");
    // (UI-35: the readout words the split where it said "mixed")
    await expect(does("equipment")).toHaveText("Flag 12 · Sabre 4");
    await expect(does("visible")).toHaveCount(0);
    await expect(does("facing")).toHaveAttribute(
        "data-cue-id",
        String(BAND_CUES.guardLeft),
    );
    // A mixed entry opens its kind's tab and picks nothing
    await does("equipment").click();
    await expect(tab(page, "Equipment")).toHaveAttribute(
        "aria-selected",
        "true",
    );
    await expect(page.getByTestId("cue-settings")).toHaveCount(0);

    // The name still opens their details
    await page.getByTestId("selection-readout").click();
    await expect(page.getByTestId("selection-details")).toContainText(
        "16 Marchers",
    );
    await page.keyboard.press("Escape");

    // Write keeps the line it had: where they are and their step, with no entries. On a
    // tablet Write has its Inspector for that, and no line
    await showWorkspaceMode(page, "write");
    if (touchLayout()) {
        await expect(page.locator("#inspector-dock")).toBeVisible();
        await expect(page.getByTestId("selection-readout")).toHaveCount(0);
    } else await expect(page.getByTestId("selection-readout")).toBeVisible();
    await expect(page.getByTestId("selection-does")).toHaveCount(0);
});

test("Previous change and Next change step the playhead between the selection's cues", async ({
    show,
}) => {
    const { page } = show;
    const readout = page.getByTestId("timeline-readout");
    await pickWho(page, "Snare");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(6);
    // With a mouse the steps are buttons on the transport; the touch transport has them in its
    // "…" panel, which stays open from one step to the next
    const previous = await changeStep(page, "previous");
    const next = await changeStep(page, "next");
    // The snares' cues start on counts 0, 16, 32 and 48: at the start there is none before
    await expect(previous).toHaveAttribute("aria-disabled", "true");
    await next.click();
    await expect(readout).toContainText("m5");
    // The keys do the same
    await page.keyboard.press(".");
    await expect(readout).toContainText("m9");
    await page.keyboard.press(".");
    await expect(readout).toContainText("m13");
    // The last of their changes: nothing further on, and the button says why: pointed at with
    // a mouse, pressed on a touch screen
    await expect(next).toHaveAttribute("aria-disabled", "true");
    if (touchLayout()) {
        // A finger held on it
        const box = (await next.boundingBox())!;
        await longPress(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
        await expect(page.getByTestId("long-press-bubble")).toContainText(
            "No change after the playhead",
        );
    } else {
        await page.mouse.move(0, 0);
        await next.hover();
        await expect(
            page.getByRole("tooltip").filter({ hasText: "Next change" }),
        ).toContainText("No change after the playhead");
    }
    await page.screenshot({ path: test.info().outputPath("changes.png") });
    await page.keyboard.press(",");
    await expect(readout).toContainText("m9");
    await previous.click();
    await expect(readout).toContainText("m5");

    // With nobody selected, every cue counts: the brass's on count 20 is next, then the
    // sabres' on count 24
    await closeTransportMore(page);
    await clearSelection(page);
    await (await changeStep(page, "next")).click();
    await expect(readout).toContainText("m6");
    await (await changeStep(page, "next")).click();
    await expect(readout).toContainText("m7");
    await closeTransportMore(page);

    // Write has no such buttons; the action stays in the palette and on its keys
    await showWorkspaceMode(page, "write");
    await expect(page.getByTestId("timeline-next-change")).toHaveCount(0);
    await expect(page.getByTestId("timeline-previous-change")).toHaveCount(0);
    if (touchLayout()) {
        await page.getByTestId("timeline-touch-more").click();
        await expect(
            page.getByTestId("timeline-touch-more-panel"),
        ).toBeVisible();
        await expect(
            page.getByTestId("timeline-touch-next-change"),
        ).toHaveCount(0);
    }
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the changes are in the transport's … panel, and the readout says what the selected do", async ({
        show,
    }) => {
        const { page } = show;
        const readout = page.getByTestId("timeline-readout");
        const more = page.getByTestId("timeline-touch-more");
        const next = page.getByTestId("timeline-touch-next-change");
        const previous = page.getByTestId("timeline-touch-previous-change");
        // Who, in Select: the color guard
        await tab(page, "Select").click();
        await page
            .getByTestId("toolbar-panel")
            .getByRole("button", { name: /^Color Guard/ })
            .first()
            .click();
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(16);
        await tab(page, "Equipment").click();

        // At the start they hold nothing and are hidden: the line at the bottom of the field
        // says so, clear of the zoom control beside it
        const line = page.getByTestId("selection-readout-bar");
        await expect(page.getByTestId("selection-does-equipment")).toHaveText(
            "No equipment",
        );
        await expect(page.getByTestId("selection-does-visible")).toHaveText(
            "Hidden",
        );
        const lineBox = (await line.boundingBox())!;
        const zoomBox = (await page
            .locator("[data-zoom-controls]")
            .boundingBox())!;
        expect(lineBox.x + lineBox.width).toBeLessThanOrEqual(zoomBox.x);
        // An entry is a finger's size, and opens its tab with the cue picked
        const entry = page.getByTestId("selection-does-visible");
        await entry.click();
        await expect(tab(page, "Visible")).toHaveAttribute(
            "aria-selected",
            "true",
        );

        // Change on and Change back, with their names under them, in the … panel
        await more.click();
        await expect(next).toContainText("Change on");
        await expect(previous).toContainText("Change back");
        await expect(previous).toHaveAttribute("aria-disabled", "true");
        await next.click();
        // The guard's next cue is their flags, on count 8
        await expect(readout).toContainText("m3");

        // Write's panel has neither
        await page.keyboard.press("Escape");
        await showWorkspaceMode(page, "write");
        await more.click();
        await expect(page.getByTestId("timeline-touch-first")).toBeVisible();
        await expect(next).toHaveCount(0);
        await expect(previous).toHaveCount(0);
    });
});
