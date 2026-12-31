import { test, expect } from "../fixtures.mjs";
import type { Locator, Page } from "@playwright/test";
import {
    goTo,
    selectedDrillNumbers,
    showAnimate,
    showAnimateOn,
    showWorkspaceMode,
    tap,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import {
    BAND,
    BRASS,
    EVERYONE,
    BAND_CUES,
    bandSeedSql,
    denseSeedSql,
} from "../bandSeed.mjs";
import { ROW, cueBlock } from "../cueRows.mjs";

// Who has what on a count (docs/timeline/ui.md, UI-35). A cue tab's chips are the lanes' legend:
// each value the lanes draw in a color has a dot of that color. While the people the tab is
// about (the selected, or everyone) are split between values, each chip someone has says how
// many, and that number selects them. The field's readout words the split, and with the
// Equipment tab open the field draws what a cue hands each performer as a pip beside their dot.

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const count = (page: Page, key: string) => page.getByTestId(`cue-count-${key}`);
const counts = (page: Page) => page.locator('[data-testid^="cue-count-"]');
/** Each count in the open tab's row, as [key, how many] */
const countsShown = (page: Page) =>
    counts(page).evaluateAll((all) =>
        all.map((el) => [
            el.getAttribute("data-testid")!.replace("cue-count-", ""),
            Number(el.getAttribute("data-count")),
        ]),
    );
const does = (page: Page, kind: string) =>
    page.getByTestId(`selection-does-${kind}`);

/** Picks a group in the who panel */
async function pickWho(page: Page, name: string, size: number) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
        .click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(size);
}

/** The field's Equipment pips: each performer's id and their pip's tone ("" for none) */
const pips = (page: Page) =>
    page.evaluate(() =>
        window
            .fieldTest!.marchers()
            .map((m) => [m.id, m.equipmentPip] as [number, string]),
    );
/** How many performers have each pip */
const pipTally = async (page: Page) => {
    const tally: Record<string, number> = {};
    for (const [, tone] of await pips(page))
        tally[tone] = (tally[tone] ?? 0) + 1;
    return tally;
};
const selectedIds = (page: Page) =>
    page.evaluate(() =>
        [...window.fieldTest!.selection()].sort((a, b) => a - b),
    );

async function openAnimate(page: Page) {
    await waitForSettledField(page);
    await showAnimateOn(page, "Equipment");
    await waitForIdle(page);
}

test.describe("where every performer differs on every count", () => {
    // 48 performers, each with an Equipment cue and a Facing cue of their own on every count:
    // on any count a quarter hold a rifle, a flag, a sabre and nothing, and a quarter face each way
    test.use({ seedSql: denseSeedSql() });

    test.beforeEach(async ({ show }) => {
        await openAnimate(show.page);
    });

    test("with nobody selected the chips count everyone, and the counts add up to the band", async ({
        show,
    }) => {
        const { page } = show;
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["none", 12],
                ["flag", 12],
                ["rifle", 12],
                ["sabre", 12],
            ]);
        const shown = await countsShown(page);
        expect(shown.reduce((sum, [, n]) => sum + (n as number), 0)).toBe(
            EVERYONE.length,
        );
        // A number is its own button, named for what it does, and reads as text on the chip
        await expect(count(page, "flag")).toHaveText("12");
        await expect(count(page, "flag")).toHaveAccessibleName(
            "Select the 12 with Flag",
        );
        await expect(count(page, "none")).toHaveAccessibleName(
            "Select the 12 holding nothing",
        );
        // With nobody selected a chip can't set anything; its number still selects
        await expect(chip(page, "flag")).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        await expect(count(page, "flag")).toBeEnabled();

        // Facing: one count per direction; a turn from where they are counts nobody
        await tab(page, "Facing").click();
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["front", 12],
                ["back", 12],
                ["side1", 12],
                ["side2", 12],
            ]);
        await expect(count(page, "back")).toHaveAccessibleName(
            "Select the 12 facing Back",
        );

        // Visible: nobody is hidden, so there is nothing to tell apart
        await tab(page, "Visible").click();
        await expect(chip(page, "on")).toBeVisible();
        await expect(counts(page)).toHaveCount(0);
    });

    test("a count selects exactly the performers who have that value, and the numbers go", async ({
        show,
    }) => {
        const { page } = show;
        await pickWho(page, "Trumpet", 12);
        // About the selected now: the twelve trumpets, three with each
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["none", 3],
                ["flag", 3],
                ["rifle", 3],
                ["sabre", 3],
            ]);
        // Who holds a flag, as the field draws it
        const trumpets = new Set<number>(BAND.trumpets);
        const withFlag = (await pips(page))
            .filter(([id, tone]) => trumpets.has(id) && tone === "flag")
            .map(([id]) => id)
            .sort((a, b) => a - b);
        expect(withFlag).toHaveLength(3);

        await count(page, "flag").click();
        await expect.poll(() => selectedIds(page)).toEqual(withFlag);
        // They all hold a flag: nothing to count, and Flag is what they do
        await expect(counts(page)).toHaveCount(0);
        await expect(chip(page, "flag")).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        await expect(does(page, "equipment")).toHaveText("Flag");

        // With nobody selected a number picks from everyone
        await page.getByTestId("who-clear").click();
        await expect.poll(() => selectedIds(page)).toHaveLength(0);
        await count(page, "none").click();
        await expect.poll(() => selectedIds(page)).toHaveLength(12);
        await expect(counts(page)).toHaveCount(0);
    });

    test("a count is reached by Tab after its chip, and Enter selects", async ({
        show,
    }) => {
        const { page } = show;
        await pickWho(page, "Trumpet", 12);
        await chip(page, "flag").focus();
        await page.keyboard.press("Tab");
        await expect(count(page, "flag")).toBeFocused();
        await page.keyboard.press("Enter");
        await expect.poll(() => selectedIds(page)).toHaveLength(3);
        // The number is gone; the focus is on its chip, not lost
        await expect(counts(page)).toHaveCount(0);
        await expect(chip(page, "flag")).toBeFocused();
    });

    test("the readout says how the selected are split, in place of mixed", async ({
        show,
    }) => {
        const { page } = show;
        await pickWho(page, "Trumpet", 12);
        // Four values: how many there are, and each of them in the tooltip
        await expect(does(page, "equipment")).toHaveText(
            "Equipment: 4 different",
        );
        await expect(does(page, "facing")).toHaveText("Facing: 4 different");
        await does(page, "equipment").hover();
        await expect(page.getByRole("tooltip")).toContainText("Flag 3");
        await expect(page.getByRole("tooltip")).toContainText("No equipment 3");
        // One value once a count has picked them out
        await count(page, "sabre").click();
        await expect(does(page, "equipment")).toHaveText("Sabre");
    });

    test("the field draws what each performer holds as a pip, only with the Equipment tab open in Animate", async ({
        show,
    }) => {
        const { page } = show;
        // Animate opens on Equipment: a pip each, in the tone of their cue's bar
        await expect
            .poll(() => pipTally(page))
            .toEqual({ none: 12, flag: 12, rifle: 12, sabre: 12 });
        // The pips are who the chips count
        const withRifle = (await pips(page))
            .filter(([, tone]) => tone === "rifle")
            .map(([id]) => id)
            .sort((a, b) => a - b);
        await count(page, "rifle").click();
        await expect.poll(() => selectedIds(page)).toEqual(withRifle);

        // They follow the playhead: on the next count everyone holds something else
        const before = await pips(page);
        await page.getByTestId("timeline-next-change").click();
        await expect
            .poll(async () => {
                const now = new Map(await pips(page));
                return before.filter(([id, tone]) => now.get(id) === tone)
                    .length;
            })
            .toBe(0);

        // Another tab, and Write: no pips
        await tab(page, "Facing").click();
        await expect
            .poll(() => pipTally(page))
            .toEqual({ "": EVERYONE.length });
        await tab(page, "Equipment").click();
        await expect
            .poll(async () => (await pipTally(page))[""])
            .toBeUndefined();
        await showWorkspaceMode(page, "write");
        await expect
            .poll(() => pipTally(page))
            .toEqual({ "": EVERYONE.length });
        await showWorkspaceMode(page, "preview");
        await expect
            .poll(() => pipTally(page))
            .toEqual({ "": EVERYONE.length });
    });

    test("a chip that stands for a menu counts everyone with anything in it", async ({
        show,
    }) => {
        const { page } = show;
        // The trumpets are handed their trumpets on this count
        await pickWho(page, "Trumpet", 12);
        await page.getByTestId("cue-family-brass").click();
        await chip(page, "trumpet").click();
        await waitForIdle(page);
        // Done with the new cue: its settings give the row its room back
        await page
            .getByTestId("cue-settings")
            .getByRole("button", { name: "Done with this cue" })
            .click();
        await pickWho(page, "Everyone", EVERYONE.length);
        // The other 36 are still split four ways, and Brass has the twelve
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["none", 9],
                ["flag", 9],
                ["rifle", 9],
                ["sabre", 9],
                ["brass", 12],
            ]);
        await expect(count(page, "brass")).toHaveAccessibleName(
            "Select the 12 with Brass",
        );
        // In the menu each entry has its own number
        await page.getByTestId("cue-family-brass").click();
        await expect(count(page, "trumpet")).toHaveText("12");
        await expect(count(page, "mellophone")).toHaveCount(0);
        await page.keyboard.press("Escape");

        // Where the row is short, More sums up what is folded into it: every performer is
        // still counted once, in the row or in More
        await page.setViewportSize({ width: 1100, height: 900 });
        const more = page.getByTestId("cue-more-count");
        await expect(more).toBeVisible();
        await expect
            .poll(async () => {
                const inRow = (await countsShown(page)).reduce(
                    (sum, [, n]) => sum + (n as number),
                    0,
                );
                return inRow + Number(await more.textContent());
            })
            .toBe(EVERYONE.length);
        // More's own entries have their numbers
        await page.getByTestId("cue-more").click();
        const panel = page.getByTestId("cue-more-panel");
        await expect(panel.getByTestId("cue-count-trumpet")).toHaveText("12");
        await panel.getByTestId("cue-count-trumpet").click();
        await expect.poll(() => selectedIds(page)).toEqual([...BAND.trumpets]);
        await expect(panel).toHaveCount(0);
    });
});

test.describe("in a show with a few cues", () => {
    test.use({ seedSql: bandSeedSql() });

    test.beforeEach(async ({ show }) => {
        await openAnimate(show.page);
    });

    test("the chips have the lanes' colors as dots, and no numbers while everyone has the same", async ({
        show,
    }) => {
        const { page } = show;
        // Each chip whose value the lanes draw in a color starts with that color
        const dot = (key: string) => page.getByTestId(`cue-dot-${key}`);
        for (const [key, tone] of [
            ["none", "none"],
            ["flag", "flag"],
            ["swingFlag", "flag"],
            ["rifle", "rifle"],
            ["sabre", "sabre"],
            ["brass", "winds"],
            ["woodwinds", "winds"],
            ["drums", "battery"],
        ] as const)
            await expect(dot(key), key).toHaveAttribute("data-tone", tone);
        // Their own instrument has no one color: each performer's bar has their own
        await expect(dot("usual")).toHaveCount(0);
        // On the first count a cue has everyone hold nothing: nothing to tell apart
        await expect(counts(page)).toHaveCount(0);

        // The dot is the block's own color: on measure 7 four of the guard have sabres, a block
        // of its own on their row. (A move is drawn in the full color; what is held under it
        // is paler, and their own flags draw nothing)
        await pickWho(page, "Color Guard", 16);
        await goTo(page, "m7");
        const background = (locator: Locator) =>
            locator.evaluate((el) => getComputedStyle(el).backgroundColor);
        const sabres = cueBlock(
            page,
            "equipment",
            BAND_CUES.sabresA,
            ROW.section("Color Guard"),
        );
        await expect(sabres).toBeVisible();
        expect(await background(dot("sabre"))).toBe(await background(sabres));

        // Twelve of the guard hold flags there and four hold sabres
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["flag", 12],
                ["sabre", 4],
            ]);
        await expect(does(page, "equipment")).toHaveText("Flag 12 · Sabre 4");
        // The field: a pip for each of them and for the brass, whose cue there has them hold
        // nothing; none for the snares, who are on their own
        await expect
            .poll(() => pipTally(page))
            .toEqual({
                flag: 12,
                sabre: 4,
                none: BRASS.length,
                "": BAND.snares.length,
            });
        await count(page, "sabre").click();
        await expect
            .poll(() => selectedDrillNumbers(page))
            .toEqual(["G1", "G2", "G3", "G4"]);
        await expect(does(page, "equipment")).toHaveText("Sabre");

        // The Visible tab's two chips have their lane's colors too
        await tab(page, "Visible").click();
        await expect(dot("on")).toHaveAttribute("data-tone", "on");
        await expect(dot("off")).toHaveAttribute("data-tone", "off");
        // Facing has no colors in its lane, so no dots
        await tab(page, "Facing").click();
        await expect(chip(page, "front")).toBeVisible();
        await expect(page.locator('[data-testid^="cue-dot-"]')).toHaveCount(0);
    });

    test("those on their own instrument are counted under Their own instrument", async ({
        show,
    }) => {
        const { page } = show;
        // Measure 7 with nobody selected: the guard's flags and sabres, the brass holding nothing
        // by their cue, and the snares, with no cue, on their own
        await goTo(page, "m7");
        await expect
            .poll(() => countsShown(page))
            .toEqual([
                ["usual", BAND.snares.length],
                ["none", BRASS.length],
                ["flag", 12],
                ["sabre", 4],
            ]);
        await expect(count(page, "usual")).toHaveAccessibleName(
            "Select the 6 with their own instrument",
        );
        await count(page, "usual").click();
        await expect.poll(() => selectedIds(page)).toEqual([...BAND.snares]);
        await expect(counts(page)).toHaveCount(0);
    });

    test("the numbers go while the show plays", async ({ show }) => {
        const { page } = show;
        await goTo(page, "m7");
        await expect(count(page, "flag")).toBeVisible();
        await page.keyboard.press("Space");
        await expect(counts(page)).toHaveCount(0);
        await page.keyboard.press("Space");
        await expect(count(page, "flag")).toBeVisible();
    });

    test("at 960 px the guard's own chips stay in the row while nobody differs", async ({
        show,
    }) => {
        const { page } = show;
        // (At 1100 px the numbers fit too, now that the row has no Type box: UI-40)
        await page.setViewportSize({ width: 960, height: 900 });
        const inRow = () =>
            page
                .getByTestId("cue-tab-equipment")
                .locator('[data-testid^="cue-chip-"]')
                .evaluateAll((chips) =>
                    chips.map((el) =>
                        el
                            .getAttribute("data-testid")!
                            .replace("cue-chip-", ""),
                    ),
                );
        const guards = [
            "usual",
            "none",
            "flag",
            "swingFlag",
            "doubleSwingFlag",
            "rifle",
            "sabre",
        ];
        // Everyone the same (the first count): no numbers, the seven chips, the rest in More
        await pickWho(page, "Color Guard", 16);
        await expect(counts(page)).toHaveCount(0);
        await expect.poll(inRow).toEqual(guards);
        await expect(page.getByTestId("cue-more")).toBeVisible();
        await expect(page.getByTestId("cue-more-count")).toHaveCount(0);
        // Split (measure 7): the numbers take room, so the last chip folds into More, which
        // says how many it holds
        await goTo(page, "m7");
        await expect(count(page, "flag")).toHaveText("12");
        await expect.poll(inRow).toEqual(guards.slice(0, -1));
        await expect(page.getByTestId("cue-more-count")).toHaveText("4");
    });
});

test.describe("on a touch screen", () => {
    test.use({ seedSql: denseSeedSql(), touchScreen: true });

    test("a count is a 44 px target that a tap selects with", async ({
        show,
    }) => {
        const { page } = show;
        await page.setViewportSize({ width: 1024, height: 768 });
        // The touch layout's tabs open a panel: the tap below opens Equipment's
        await waitForSettledField(page);
        await showAnimate(page);
        await waitForIdle(page);
        const tapOn = async (locator: Locator) => {
            const box = (await locator.boundingBox())!;
            await tap(page, {
                x: box.x + box.width / 2,
                y: box.y + box.height / 2,
            });
        };
        const tabs = page.getByTestId("titlebar-toolbar-tabs");
        await tapOn(tabs.getByRole("tab", { name: "Equipment" }));
        const number = page
            .getByTestId("toolbar-panel")
            .locator('[data-testid^="cue-count-"]')
            .first();
        await expect(number).toBeVisible();
        const box = (await number.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        // What is folded away is summed on More
        await expect(page.getByTestId("cue-more-count")).toBeVisible();
        const size = Number(await number.getAttribute("data-count"));
        await tapOn(number);
        await expect.poll(() => selectedIds(page)).toHaveLength(size);
    });
});
