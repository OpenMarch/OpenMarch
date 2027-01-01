import { test, expect } from "../fixtures.mjs";
import type { Locator, Page } from "@playwright/test";
import {
    clickMarcher,
    goTo,
    selectedDrillNumbers,
    showAnimateOn,
    showWorkspaceMode,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
    changeStep,
    closeTransportMore,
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
// each value the lanes draw in a color has a dot of that color. The field's readout words how
// the selected are split, and with the Equipment tab open the field draws what a cue hands each
// performer as a pip beside their dot. (The chips' own numbers, which selected who had a value,
// are gone: UI-41. A row's name selects its performers instead.)

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const does = (page: Page, kind: string) =>
    page.getByTestId(`selection-does-${kind}`);

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, size: number) =>
    pickWhoIn(page, name, { size });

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
        // One of them alone has one value: the readout names it
        const [first] = await selectedDrillNumbers(page);
        await clickMarcher(page, first!);
        await expect.poll(() => selectedDrillNumbers(page)).toEqual([first]);
        await expect(does(page, "equipment")).toHaveText(
            /^(Flag|Rifle|Sabre|No equipment)$/,
        );
    });

    test("the field draws what each performer holds as a pip, only with the Equipment tab open in Animate", async ({
        show,
    }) => {
        const { page } = show;
        // Animate opens on Equipment: a pip each, in the tone of their cue's bar
        await expect
            .poll(() => pipTally(page))
            .toEqual({ none: 12, flag: 12, rifle: 12, sabre: 12 });

        // They follow the playhead: on the next count everyone holds something else
        const before = await pips(page);
        // The step's button; in the touch layout it is in the transport's "…" panel
        await (await changeStep(page, "next")).click();
        await closeTransportMore(page);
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
});

test.describe("in a show with a few cues", () => {
    test.use({ seedSql: bandSeedSql() });

    test.beforeEach(async ({ show }) => {
        await openAnimate(show.page);
    });

    test("the chips have the lanes' colors as dots", async ({ show }) => {
        const { page } = show;
        // The chips are for the selected (UI-41): the guard, who can hold any of it
        await pickWho(page, "Color Guard", 16);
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
        ] as const) {
            // (the touch layout's panel is narrower: the last chip doesn't fit it, and is in
            // More… instead)
            if (key === "drums" && test.info().project.name === "browser-touch")
                continue;
            await expect(dot(key), key).toHaveAttribute("data-tone", tone);
        }
        // Their own instrument has no one color: each performer's bar has their own
        await expect(dot("usual")).toHaveCount(0);
        // A chip has no number: who has what is in the rows and the readout
        await expect(page.locator('[data-testid^="cue-count-"]')).toHaveCount(
            0,
        );

        // The dot is the block's own color: on measure 7 four of the guard have sabres, a block
        // of its own on their row. (A move is drawn in the full color; what is held under it
        // is paler, and their own flags draw nothing)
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

        // The Visible tab's two chips have their lane's colors too
        await tab(page, "Visible").click();
        await expect(dot("on")).toHaveAttribute("data-tone", "on");
        await expect(dot("off")).toHaveAttribute("data-tone", "off");
        // Facing has no colors in its lane, so no dots
        await tab(page, "Facing").click();
        await expect(chip(page, "front")).toBeVisible();
        await expect(page.locator('[data-testid^="cue-dot-"]')).toHaveCount(0);
    });
});
