import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    goTo,
    longPress,
    selectedDrillNumbers,
    showAnimateOn,
    showWorkspaceMode,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
} from "../app.mjs";
import { BAND, BAND_CUES, BRASS, bandSeedSql } from "../bandSeed.mjs";
import { cueBlock, pickBlock, type ValueLane } from "../cueRows.mjs";

// Making and changing many cues at once, in Animate (docs/timeline/ui.md, UI-32): Copy to
// playhead writes the picked cue again at the playhead, Pick all like this picks every cue that
// does the same thing for the same performers so one change reaches them all, and the picked
// cue's More button opens the menu its bar opens in the lane.
//
// 48 performers in five sections, the saved groups Brass and Soloists, and 15 cues (`bandSeed`).
// A cue on beat n starts on count n - 1, and measure m starts on beat 4m - 3.
test.use({ seedSql: bandSeedSql() });

type CueRow = {
    id: number;
    beat_id: number;
    value: string;
    length: number | null;
    who: string;
};
const cuesOf = (show: Show, type: "equipment" | "facing" | "visible") =>
    show.query<CueRow>(
        `SELECT id, beat_id, value, length,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE type = '${type}' ORDER BY id`,
    );
const FLAG = "builtin:equipment.flag";
const RIFLE = "builtin:equipment.rifle";
const NONE = "builtin:equipment.none";
const GUARD = BAND.guard.join(",");

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
/** A cue's block in a lane: on the first row that draws it as a block of its own */
const cueBar = (page: Page, lane: ValueLane, cueId: number) =>
    cueBlock(page, lane, cueId);
/** The ids of the cues a lane draws picked */
const pickedBars = (page: Page, lane: ValueLane) =>
    page
        .locator(`[data-testid="${lane}-lane-block"][data-picked="true"]`)
        .evaluateAll((picked) =>
            [
                ...new Set(
                    picked.flatMap((block) =>
                        (block.getAttribute("data-cue-ids") ?? "")
                            .split(",")
                            .filter(Boolean)
                            .map(Number),
                    ),
                ),
            ].sort(),
        );
/** A menu's entries, in order: what each says */
const entries = (page: Page, menu: string) =>
    page
        .getByTestId(menu)
        .locator('[role^="menuitem"]')
        .evaluateAll((items) =>
            items.map(
                (item) =>
                    `${item.getAttribute("data-testid")}: ${item.textContent}`,
            ),
        );
const settings = (page: Page) => page.getByTestId("cue-settings");
const more = (page: Page) => page.getByTestId("cue-settings-more");

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string) => pickWhoIn(page, name);
/** Runs a command from the picked cue's More menu in the toolbar */
async function fromMore(page: Page, action: string) {
    await more(page).click();
    await page.getByTestId(`cue-menu-${action}`).click();
    await expect(page.getByTestId("cue-menu")).toHaveCount(0);
}
const undo = async (page: Page) => {
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
};

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("Copy to playhead writes the cue again for everyone in it, picks the copy, and is one undo step", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // The trumpets' horns down, from count 48 (measure 13) to the end of the show. A click on
    // its bar selects its counts and leaves the playhead at its end
    await pickBlock(cueBar(page, "equipment", BAND_CUES.trumpetsDown));
    await expect(settings(page)).toBeVisible();

    // On the cue's own counts (its start here, reached from outside them) there is nowhere to
    // copy it to, and the menu says so
    await goTo(page, "m5");
    await goTo(page, "m13");
    await expect(page.getByTestId("timeline-readout")).toContainText(
        "m13 beat 1",
    );
    await expect(settings(page)).toHaveAttribute("data-editing", "true");
    await more(page).click();
    const copy = page.getByTestId("cue-menu-cueCopyToPlayhead");
    await expect(copy).toHaveText("Copy to playhead");
    await expect(copy).toHaveAttribute("aria-disabled", "true");
    await copy.hover();
    const reason = page.getByTestId("cue-menu-cueCopyToPlayhead-reason-tip");
    // (The tooltip keeps a second copy of its text for screen readers)
    await expect(reason).toContainText(
        "The cue already covers the playhead's count",
    );
    // The reason opens beside the menu, not over the entry it explains
    const entryBox = (await copy.boundingBox())!;
    const reasonBox = (await reason.boundingBox())!;
    expect(
        reasonBox.x + reasonBox.width <= entryBox.x ||
            reasonBox.x >= entryBox.x + entryBox.width,
    ).toBe(true);
    await page.screenshot({ path: test.info().outputPath("reason.png") });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cue-menu")).toHaveCount(0);

    // Further along its counts too: the trumpets already do this there, and a copy at its end
    // would replace whatever they do next
    await goTo(page, "m15");
    await more(page).click();
    await expect(copy).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cue-menu")).toHaveCount(0);

    // Measure 4 is count 12, before the cue: the same cue again there, for all twelve of them.
    // (A seek behind the start flag moves the flag, not the playhead, UI-26: from home the
    // playhead goes where it is sent)
    await goTo(page, "m1");
    await goTo(page, "m4");
    await expect(page.getByTestId("timeline-readout")).toContainText(
        "m4 beat 1",
    );
    await fromMore(page, "cueCopyToPlayhead");
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(before.length + 1);
    const after = await cuesOf(show, "equipment");
    const made = after.find((c) => !before.some((b) => b.id === c.id))!;
    expect(made).toMatchObject({
        beat_id: 13,
        value: NONE,
        length: null,
        who: BAND.trumpets.join(","),
    });
    // The cue copied is as it was
    expect(after.filter((c) => c.id !== made.id)).toEqual(before);
    // The copy is the picked cue now: the next change or copy starts from it
    await expect.poll(() => pickedBars(page, "equipment")).toEqual([made.id]);
    await expect(settings(page)).toHaveAttribute("data-editing", "true");

    await undo(page);
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
});

test("on Only, Copy to playhead is for the selected performers alone and says who", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    // The brass's cue lasts eight counts from count 20. Measure 8 is count 28, its end: the
    // switch shows there, on Only
    await pickBlock(cueBar(page, "equipment", BAND_CUES.brassDown));
    await goTo(page, "m8");
    await expect(page.getByTestId("cue-scope-only")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await more(page).click();
    await expect(page.getByTestId("cue-menu-cueCopyToPlayhead")).toHaveText(
        "Copy to playhead for Trumpet 12",
    );
    await page.getByTestId("cue-menu-cueCopyToPlayhead").click();
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(before.length + 1);
    const after = await cuesOf(show, "equipment");
    const made = after.find((c) => !before.some((b) => b.id === c.id))!;
    // Only the trumpets, with the cue's value and its eight counts
    expect(made).toMatchObject({
        beat_id: 29,
        value: NONE,
        length: 8,
        who: BAND.trumpets.join(","),
    });
    // The brass's cue keeps all of the brass
    expect(after.find((c) => c.id === BAND_CUES.brassDown)!.who).toBe(
        BRASS.join(","),
    );
    await expect.poll(() => pickedBars(page, "equipment")).toEqual([made.id]);

    await undo(page);
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
});

test("away from the cue the copy is still for the selected performers, and the command says who", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await pickBlock(cueBar(page, "equipment", BAND_CUES.brassDown));
    // Measure 10 is count 36, past the cue: its switch isn't showing there
    await goTo(page, "m10");
    await expect(page.getByTestId("cue-scope")).toHaveCount(0);
    await more(page).click();
    const copy = page.getByTestId("cue-menu-cueCopyToPlayhead");
    await expect(copy).toHaveText("Copy to playhead for Trumpet 12");
    await copy.click();
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(before.length + 1);
    const made = (await cuesOf(show, "equipment")).find(
        (c) => !before.some((b) => b.id === c.id),
    )!;
    expect(made).toMatchObject({
        beat_id: 37,
        value: NONE,
        length: 8,
        who: BAND.trumpets.join(","),
    });
});

test("on All, Copy to playhead is for everyone in the cue, whoever is selected", async ({
    show,
}) => {
    const { page } = show;
    const before = await cuesOf(show, "equipment");
    await pickWho(page, "Trumpet");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(12);
    await pickBlock(cueBar(page, "equipment", BAND_CUES.brassDown));
    await goTo(page, "m8");
    await page.getByTestId("cue-scope-all").click();
    await more(page).click();
    await expect(page.getByTestId("cue-menu-cueCopyToPlayhead")).toHaveText(
        "Copy to playhead",
    );
    await page.getByTestId("cue-menu-cueCopyToPlayhead").click();
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(before.length + 1);
    const made = (await cuesOf(show, "equipment")).find(
        (c) => !before.some((b) => b.id === c.id),
    )!;
    expect(made).toMatchObject({
        beat_id: 29,
        value: NONE,
        length: 8,
        who: BRASS.join(","),
    });
});

test("Pick all like this picks every cue that does the same for the same performers, and one change reaches them all", async ({
    show,
}) => {
    const { page } = show;
    const seeded = await cuesOf(show, "equipment");
    await pickBlock(cueBar(page, "equipment", BAND_CUES.guardFlags));
    // Nothing else gives the guard flags yet: the command says so
    await more(page).click();
    const alike = page.getByTestId("cue-menu-cuePickAlike");
    await expect(alike).toHaveText("Pick all like this");
    await expect(alike).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    // While the playhead is on the flags' own counts the key does nothing: they hold flags there
    await goTo(page, "m5");
    await page.keyboard.press("ControlOrMeta+d");
    await waitForIdle(page);
    expect(await cuesOf(show, "equipment")).toEqual(seeded);

    // The flags again on count 40, after the rifles, and on count 4, before the first flags, by
    // the copy's key: each copy is picked, so the next one starts from it. (From home the
    // playhead goes where it is sent: a seek behind the start flag moves the flag, UI-26)
    await goTo(page, "m11");
    await page.keyboard.press("ControlOrMeta+d");
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(seeded.length + 1);
    await waitForIdle(page);
    await goTo(page, "m1");
    await goTo(page, "m2");
    await expect(page.getByTestId("timeline-readout")).toContainText(
        "m2 beat 1",
    );
    await page.keyboard.press("ControlOrMeta+d");
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(seeded.length + 2);
    await waitForIdle(page);
    const before = await cuesOf(show, "equipment");
    const flags = before.filter((c) => c.value === FLAG && c.who === GUARD);
    expect(flags.map((c) => c.beat_id)).toEqual([9, 41, 5]);
    const flagIds = flags.map((c) => c.id).sort();
    await expect
        .poll(() => pickedBars(page, "equipment"))
        .toEqual([flags[2]!.id]);

    // The command's name says how many it picks, the picked one included
    await more(page).click();
    await expect(alike).toHaveText("Pick all 3 like this");
    await alike.click();
    await expect.poll(() => pickedBars(page, "equipment")).toEqual(flagIds);
    const line = settings(page);
    await expect(page.getByTestId("cue-settings-count")).toHaveText("3 cues");
    await expect(line).toHaveAttribute("data-picked", "3");
    // What reaches them all stays, and the menu greys out what acts on one cue
    await expect(page.getByTestId("cue-settings-what")).toBeVisible();
    await more(page).click();
    await expect(
        page.getByTestId("cue-menu-cueCopyToPlayhead"),
    ).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cue-menu")).toHaveCount(0);
    await expect(page.getByTestId("cue-settings-delete")).toHaveAccessibleName(
        "Delete 3 cues",
    );
    await page.screenshot({ path: test.info().outputPath("several.png") });

    // One change of what they are reaches all three, as one undo step (the chips only add:
    // UI-40)
    await expect(page.getByTestId("cue-change-to")).toHaveCount(0);
    await page.getByTestId("cue-settings-what").click();
    await page.getByTestId("cue-what-rifle").click();
    await expect
        .poll(async () =>
            (await cuesOf(show, "equipment"))
                .filter((c) => flagIds.includes(c.id))
                .map((c) => c.value),
        )
        .toEqual([RIFLE, RIFLE, RIFLE]);
    // They stay picked, for the next change
    await expect.poll(() => pickedBars(page, "equipment")).toEqual(flagIds);
    await undo(page);
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
    await expect.poll(() => pickedBars(page, "equipment")).toEqual(flagIds);

    // One length for all three, from the menu, as one undo step
    await more(page).click();
    await page.getByTestId("cue-menu-momentary-4").click();
    await expect
        .poll(async () =>
            (await cuesOf(show, "equipment"))
                .filter((c) => flagIds.includes(c.id))
                .map((c) => c.length),
        )
        .toEqual([4, 4, 4]);
    await undo(page);
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);

    // The trash deletes all three, as one undo step
    await page.getByTestId("cue-settings-delete").click();
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).map((c) => c.id))
        .toEqual(before.map((c) => c.id).filter((id) => !flagIds.includes(id)));
    await expect(settings(page)).toHaveCount(0);
    await undo(page);
    await expect.poll(() => cuesOf(show, "equipment")).toEqual(before);
});

test("several picked cues are one pick: another pick, Done or leaving Animate ends it", async ({
    show,
}) => {
    const { page } = show;
    await pickBlock(cueBar(page, "equipment", BAND_CUES.guardFlags));
    // Count 40, after the rifles: outside the flags' own counts
    await goTo(page, "m11");
    await page.keyboard.press("ControlOrMeta+d");
    await expect
        .poll(async () => (await cuesOf(show, "equipment")).length)
        .toBe(9);
    await waitForIdle(page);
    const copyId = (await cuesOf(show, "equipment")).at(-1)!.id;
    const both = [BAND_CUES.guardFlags, copyId].sort();
    const pickBoth = async () => {
        await pickBlock(cueBar(page, "equipment", copyId));
        await fromMore(page, "cuePickAlike");
        await expect.poll(() => pickedBars(page, "equipment")).toEqual(both);
    };

    // Another cue picked: that one alone
    await pickBoth();
    await pickBlock(cueBar(page, "equipment", BAND_CUES.guardRifles));
    await expect
        .poll(() => pickedBars(page, "equipment"))
        .toEqual([BAND_CUES.guardRifles]);
    await expect(page.getByTestId("cue-settings-count")).toHaveCount(0);

    // Done
    await pickBoth();
    await settings(page)
        .getByRole("button", { name: "Done with this cue" })
        .click();
    await expect.poll(() => pickedBars(page, "equipment")).toEqual([]);
    await expect(settings(page)).toHaveCount(0);

    // The command is in the palette under the name that says how many. Write has no cue
    // picked, so going there ends it, as it does for one cue
    await pickBlock(cueBar(page, "equipment", copyId));
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("like this");
    const option = page.getByRole("option", { name: /Pick all 2 like this/ });
    await expect(option).toBeVisible();
    await option.click();
    await expect.poll(() => pickedBars(page, "equipment")).toEqual(both);
    await showWorkspaceMode(page, "write");
    await showAnimateOn(page, "Equipment");
    await expect(cueBar(page, "equipment", copyId)).toBeVisible();
    await expect.poll(() => pickedBars(page, "equipment")).toEqual([]);
    await expect(settings(page)).toHaveCount(0);
});

test("the More button opens the menu the cue's bar opens in the lane", async ({
    show,
}) => {
    const { page } = show;
    const bar = cueBar(page, "equipment", BAND_CUES.brassDown);
    await pickBlock(bar);
    await expect(more(page)).toHaveAccessibleName("More cue commands");
    await more(page).hover();
    await expect(
        page.getByRole("tooltip", { name: "More cue commands" }),
    ).toBeVisible();
    await more(page).click();
    await expect(page.getByTestId("cue-menu")).toBeVisible();
    const fromToolbar = await entries(page, "cue-menu");
    expect(fromToolbar).toContain(
        "cue-menu-cueCopyToPlayhead: Copy to playhead",
    );
    expect(fromToolbar).toContain("cue-menu-cuePickAlike: Pick all like this");
    expect(fromToolbar.at(-1)).toBe("cue-menu-cueDelete: Delete cue");
    await page.screenshot({ path: test.info().outputPath("more.png") });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cue-menu")).toHaveCount(0);

    // The same entries from a right-click on the bar, under the cue's name
    await bar.click({ button: "right" });
    await expect(page.getByTestId("cue-menu-heading")).toBeVisible();
    expect(await entries(page, "cue-menu")).toEqual(fromToolbar);
    await page.keyboard.press("Escape");

    // A Facing cue's menu has its own commands, and the two new ones
    await tab(page, "Facing").click();
    await page
        .locator('[data-testid="facing-lane-key"][data-count="24"]')
        .click();
    await expect(settings(page)).toBeVisible();
    await more(page).click();
    const facing = await entries(page, "facing-menu");
    expect(facing[0]).toBe("facing-menu-cueEditTurn: Edit turn…");
    expect(facing).toContain("facing-menu-cueCopyToPlayhead: Copy to playhead");
    expect(facing).toContain("facing-menu-cuePickAlike: Pick all like this");
    await page.keyboard.press("Escape");

    // A Visible cue can last a few counts too, and then what was there shows again (UI-41)
    await tab(page, "Visible").click();
    await pickBlock(cueBar(page, "visible", BAND_CUES.guardOff));
    await more(page).click();
    const visible = await entries(page, "cue-menu");
    expect(visible).toContain("cue-menu-cueCopyToPlayhead: Copy to playhead");
    expect(visible.some((entry) => entry.includes("momentary-2"))).toBe(true);
});

test("a Facing cue copies with its turn, and a Visible cue copies too", async ({
    show,
}) => {
    const { page } = show;
    const turns = () =>
        show.query<{ id: number; beat_id: number; value: string; who: string }>(
            `SELECT id, beat_id, value,
                (SELECT group_concat(marcher_id) FROM
                    (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
             FROM cues c WHERE type = 'facing' ORDER BY id`,
        );
    const before = await turns();
    await tab(page, "Facing").click();
    // The guard's turn to side 1, on count 24
    await page
        .locator('[data-testid="facing-lane-key"][data-count="24"]')
        .click();
    await expect(settings(page)).toBeVisible();
    await goTo(page, "m11");
    await more(page).click();
    await page.getByTestId("facing-menu-cueCopyToPlayhead").click();
    await expect.poll(async () => (await turns()).length).toBe(4);
    const made = (await turns()).find(
        (c) => !before.some((b) => b.id === c.id),
    )!;
    expect(made).toMatchObject({
        beat_id: 41,
        value: "builtin:facing.side1",
        who: GUARD,
    });
    await undo(page);
    await expect.poll(() => turns()).toEqual(before);

    const hidden = await cuesOf(show, "visible");
    await tab(page, "Visible").click();
    await pickBlock(cueBar(page, "visible", BAND_CUES.guardOff));
    await goTo(page, "m6");
    await fromMore(page, "cueCopyToPlayhead");
    await expect
        .poll(async () => (await cuesOf(show, "visible")).length)
        .toBe(hidden.length + 1);
    expect((await cuesOf(show, "visible")).at(-1)).toMatchObject({
        beat_id: 21,
        value: "builtin:visible.off",
        who: GUARD,
    });
});

test.describe("on a tablet", () => {
    // A touch screen, with the interface on Automatic: it lays out for touch
    test.use({ touchScreen: true });

    test("the More button is a finger's size and opens the menu a long press on the bar opens", async ({
        show,
    }) => {
        const { page } = show;
        const before = await cuesOf(show, "equipment");
        await tab(page, "Equipment").click();
        const bar = cueBar(page, "equipment", BAND_CUES.guardFlags);
        await pickBlock(bar);
        await expect(settings(page)).toBeVisible();
        const button = (await more(page).boundingBox())!;
        expect(button.width).toBeGreaterThanOrEqual(44);
        expect(button.height).toBeGreaterThanOrEqual(44);

        await more(page).click();
        await expect(page.getByTestId("cue-menu")).toBeVisible();
        const fromToolbar = await entries(page, "cue-menu");
        // Every entry is a finger's height
        const heights = await page
            .getByTestId("cue-menu")
            .locator('[role^="menuitem"]')
            .evaluateAll((items) =>
                items.map((item) => item.getBoundingClientRect().height),
            );
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: test.info().outputPath("touch.png") });
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("cue-menu")).toHaveCount(0);

        // A long press on the bar opens the same menu
        const box = (await bar.boundingBox())!;
        await longPress(page, {
            x: box.x + Math.min(20, box.width / 2),
            y: box.y + box.height / 2,
        });
        await expect(page.getByTestId("cue-menu")).toBeVisible();
        expect(await entries(page, "cue-menu")).toEqual(fromToolbar);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("cue-menu")).toHaveCount(0);

        // Change on, until the playhead is past the flags' own counts (the tap that picked
        // the bar left it on the count tapped, inside them: UI-43), and the menu copies the
        // picked cue there
        await page.getByTestId("timeline-touch-more").click();
        const readout = page.getByTestId("timeline-readout");
        for (
            let step = 0;
            step < 10 && !/Pg [34]/.test((await readout.textContent()) ?? "");
            step++
        )
            await page.getByTestId("timeline-touch-next-change").click();
        await expect(readout).toContainText(/Pg [34]/);
        await page.keyboard.press("Escape");
        await more(page).click();
        await page.getByTestId("cue-menu-cueCopyToPlayhead").click();
        await expect
            .poll(async () => (await cuesOf(show, "equipment")).length)
            .toBe(before.length + 1);
        const made = (await cuesOf(show, "equipment")).at(-1)!;
        expect(made).toMatchObject({ value: FLAG, length: null, who: GUARD });
        expect(made.beat_id).toBeGreaterThan(9);

        // Both flag cues picked, from the menu: the line says how many
        await more(page).click();
        await page.getByTestId("cue-menu-cuePickAlike").click();
        await expect(page.getByTestId("cue-settings-count")).toHaveText(
            "2 cues",
        );
        await expect
            .poll(() => pickedBars(page, "equipment"))
            .toEqual([BAND_CUES.guardFlags, made.id].sort());
    });
});
