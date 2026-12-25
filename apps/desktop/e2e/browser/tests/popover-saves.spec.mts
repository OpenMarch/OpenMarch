/** Leaving a popover's field: a press outside saves what was entered, once; Escape doesn't. */
import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    expectCanvasMatchesShow,
    goTo,
    touchDrag,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

const at = (y: number) => [[1, 500, y] as const, [2, 600, y] as const];
test.use({
    seedSql: [
        ...seedShowSql({
            beats: 24,
            measureStarts: [1, 5, 9, 13, 17, 21],
            pageStarts: [1, 9],
            marchers: [1, 2].map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [at(300), at(340), at(380)],
        }),
        `INSERT INTO section_appearances (id, section, fill_color, outline_color, shape_type, visible, label_visible)
         VALUES (1, 'Trumpet', 'rgba(0,0,255,1)', 'rgba(0,0,0,1)', 'square', 1, 1)`,
        `INSERT INTO tags (id, name) VALUES (1, 'Solo')`,
        `INSERT INTO marcher_tags (marcher_id, tag_id) VALUES (1, 1)`,
        // A prop to color, clear of T1
        "INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y, type) VALUES (10, 'Prop', 'PROP', 1, 700, 300, 'item')",
        "INSERT INTO items (id, marcher_id, kind, surface_type) VALUES (1, 10, 'prop', 'floor')",
        "INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (1, 0, 'rectangle', 4, 2)",
    ],
});

const undoSteps = async (show: Show) =>
    (
        await show.query<{ n: number }>(
            "SELECT COUNT(DISTINCT history_group) AS n FROM history_undo",
        )
    )[0].n;

type Leave = "a press outside" | "Escape" | "Enter" | "Save";

const leaveBy = async (page: Page, leave: Leave) => {
    if (leave === "a press outside")
        // Below the timeline's lanes
        await page.mouse.click(800, 990);
    else if (leave === "Save")
        await page.getByRole("button", { name: "Save", exact: true }).click();
    else await page.keyboard.press(leave);
};

for (const leave of ["a press outside", "Escape", "Enter"] as const)
    test(`a tag's new name, left with ${leave}`, async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        const steps = await undoSteps(show);
        await clickMarcher(page, "T1");
        const chip = page.getByText("Solo", { exact: true });
        await chip.click();
        await page.getByText("Rename").first().click();
        const input = page.getByRole("textbox", { name: "Rename" });
        await input.fill("Feature");
        await leaveBy(page, leave);
        await expect(input).toBeHidden();
        // Closing the popover after Enter doesn't save again
        if (leave === "Enter") await leaveBy(page, "a press outside");
        await waitForIdle(page, 500);
        const saved = leave !== "Escape";
        expect(await show.query("SELECT name FROM tags")).toEqual([
            { name: saved ? "Feature" : "Solo" },
        ]);
        expect(await undoSteps(show)).toBe(steps + (saved ? 1 : 0));
        if (leave !== "Escape") return;
        // The name typed before Escape is gone the next time too
        await chip.click();
        await page.getByText("Rename").first().click();
        await expect(input).toHaveValue("Solo");
    });

const turnCue = (show: Show) => show.query("SELECT * FROM cues");

/** Gives T1 a turn to the back and opens its popover */
const openTurn = async (show: Show) => {
    const { page } = show;
    await goTo(page, "m3");
    await clickMarcher(page, "T1");
    const t1 = (await drawnMarchers(page)).find((m) => m.id === 1)!;
    await page.mouse.click(t1.screen.x, t1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-facing").hover();
    await page.getByTestId("field-menu-facingBack").click();
    await waitForIdle(page);
    await page.getByTestId("facing-lane-hold").first().dblclick();
    await expect(page.getByTestId("turn-popover")).toBeVisible();
    return { before: await turnCue(show), steps: await undoSteps(show) };
};

for (const [field, value] of [
    ["turn-counts", "6"],
    ["turn-to", "90"],
] as const) {
    for (const leave of ["a press outside", "Escape", "Enter"] as const)
        test(`${field} typed, left with ${leave}`, async ({ show }) => {
            const { page } = show;
            const { before, steps } = await openTurn(show);
            await page.getByTestId(field).fill(value);
            await leaveBy(page, leave);
            if (leave === "Enter") {
                await waitForIdle(page);
                await leaveBy(page, "a press outside");
            }
            await waitForIdle(page, 500);
            // A save made as it closes doesn't open it again
            await expect(page.getByTestId("turn-popover")).toBeHidden();
            const saved = leave !== "Escape";
            expect(await undoSteps(show)).toBe(steps + (saved ? 1 : 0));
            if (saved) expect(await turnCue(show)).not.toEqual(before);
            else expect(await turnCue(show)).toEqual(before);
        });

    for (const typed of ["abc", "-", "the stored value"])
        test(`${field} left with ${typed} writes nothing`, async ({ show }) => {
            const { page } = show;
            const { before, steps } = await openTurn(show);
            const input = page.getByTestId(field);
            const stored = await input.inputValue();
            await input.fill(typed === "the stored value" ? "" : typed);
            if (typed === "the stored value") await input.fill(stored);
            await leaveBy(page, "a press outside");
            await expect(input).toBeHidden();
            await waitForIdle(page, 500);
            expect(await turnCue(show)).toEqual(before);
            expect(await undoSteps(show)).toBe(steps);
        });
}

test("an angle left by picking another marcher is saved for the first", async ({
    show,
}) => {
    const { page } = show;
    const { before, steps } = await openTurn(show);
    await page.getByTestId("turn-to").fill("90");
    await clickMarcher(page, "T2");
    await waitForIdle(page, 500);
    await expect(page.getByTestId("turn-popover")).toBeHidden();
    const after = await turnCue(show);
    expect(after).toHaveLength(1);
    expect(after).not.toEqual(before);
    expect(
        await show.query("SELECT DISTINCT marcher_id FROM cue_marchers"),
    ).toEqual([{ marcher_id: 1 }]);
    expect(await undoSteps(show)).toBe(steps + 1);
});

/** One turn for T1 and T2 together, its popover open with only T1 selected */
const openSharedTurn = async (show: Show) => {
    const { page } = show;
    await goTo(page, "m3");
    await clickMarcher(page, "T1");
    await page.keyboard.down("Shift");
    await clickMarcher(page, "T2");
    await page.keyboard.up("Shift");
    const t1 = (await drawnMarchers(page)).find((m) => m.id === 1)!;
    await page.mouse.click(t1.screen.x, t1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-facing").hover();
    await page.getByTestId("field-menu-facingBack").click();
    await waitForIdle(page);
    await clickMarcher(page, "T1");
    await page.getByTestId("facing-lane-hold").first().dblclick();
    await expect(page.getByTestId("turn-popover")).toBeVisible();
    return { steps: await undoSteps(show) };
};

const savedTurn = async (show: Show, marcherId: number) =>
    show.query(
        `SELECT value, settings_json, transition IS NOT NULL AS lasting FROM cues
         JOIN cue_marchers ON cue_id = cues.id WHERE marcher_id = ${marcherId}`,
    );

// Saved field by field, the second edit would be planned from before the first split T1 off, and
// give T1 two cues on one count
for (const [then, finish] of [
    ["left", (page: Page) => leaveBy(page, "a press outside")],
    [
        "followed by a direction",
        (page: Page) => page.getByTestId("turn-chip-side1").click(),
    ],
    [
        "followed by a key on the dial",
        async (page: Page) => {
            await page.getByTestId("turn-dial").focus();
            await page.keyboard.press("ArrowRight");
        },
    ],
] as const)
    test(`an angle and counts typed for one of a cue's two performers, ${then}, are one edit`, async ({
        show,
    }) => {
        const { page } = show;
        const { steps } = await openSharedTurn(show);
        const others = await savedTurn(show, 2);
        await page.getByTestId("turn-to").fill("90");
        await page.getByTestId("turn-counts").fill("6");
        await finish(page);
        await waitForIdle(page, 500);
        const saved = await savedTurn(show, 1);
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({ lasting: 1 });
        // The key steps on from the angle typed
        if (then === "followed by a key on the dial")
            await expect(page.getByTestId("turn-to")).toHaveValue("95");
        expect(await savedTurn(show, 2)).toEqual(others);
        expect(await undoSteps(show)).toBe(steps + 1);
        if (then === "left") return;
        // Nothing typed is left to save as it closes
        await leaveBy(page, "a press outside");
        await waitForIdle(page, 500);
        expect(await savedTurn(show, 1)).toEqual(saved);
        expect(await undoSteps(show)).toBe(steps + 1);
    });

test("a dial turned after typing an angle isn't put back as the popover closes", async ({
    show,
}) => {
    const { page } = show;
    const { steps } = await openTurn(show);
    await page.getByTestId("turn-to").fill("90");
    const dial = (await page.getByTestId("turn-dial").boundingBox())!;
    const x = dial.x + dial.width / 2;
    const y = dial.y + dial.height / 2;
    // A finger doesn't take the focus from the field, as a mouse does
    await touchDrag(page, { x: x + 40, y }, { x: x + 30, y: y + 30 });
    await waitForIdle(page, 500);
    const turned = await turnCue(show);
    const angle = await page.getByTestId("turn-to").inputValue();
    expect(Number(angle)).toBeGreaterThan(20);
    expect(Number(angle)).toBeLessThan(70);
    await leaveBy(page, "a press outside");
    await waitForIdle(page, 500);
    expect(await turnCue(show)).toEqual(turned);
    expect(await undoSteps(show)).toBe(steps + 1);
});

test("two quick keys on the dial after typing an angle step on from it", async ({
    show,
}) => {
    const { page } = show;
    await openTurn(show);
    await page.getByTestId("turn-to").fill("90");
    await page.getByTestId("turn-dial").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await waitForIdle(page, 500);
    await expect(page.getByTestId("turn-to")).toHaveValue("100");
});

test("undo with an angle typed takes back the typing, then the edit before it", async ({
    show,
}) => {
    const { page } = show;
    const { before, steps } = await openTurn(show);
    const to = page.getByTestId("turn-to");
    const dial = page.getByTestId("turn-dial");
    const stored = await to.inputValue();
    await dial.focus();
    await page.keyboard.press("ArrowRight");
    await waitForIdle(page, 500);
    const stepped = await to.inputValue();
    await to.fill("90");
    await dial.focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(to).toHaveValue(stepped);
    expect(await undoSteps(show)).toBe(steps + 1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(to).toHaveValue(stored);
    await leaveBy(page, "a press outside");
    await waitForIdle(page, 500);
    expect(await turnCue(show)).toEqual(before);
});

test("an angle typed while the last one is being saved stays", async ({
    show,
}) => {
    const { page } = show;
    await openTurn(show);
    const to = page.getByTestId("turn-to");
    await to.fill("90");
    await page.keyboard.press("Enter");
    await to.fill("120");
    await waitForIdle(page, 500);
    await expect(to).toHaveValue("120");
    await leaveBy(page, "a press outside");
    await waitForIdle(page, 500);
    expect(JSON.stringify(await savedTurn(show, 1))).toContain("120");
});

test("an emptied turn angle writes nothing", async ({ show }) => {
    const { page } = show;
    const { before } = await openTurn(show);
    await page.getByTestId("turn-to").fill("");
    await leaveBy(page, "a press outside");
    await waitForIdle(page, 500);
    expect(await turnCue(show)).toEqual(before);
});

/** Drags in the open picker's saturation square, twice, so a save per drag would show */
const pickColor = async (page: Page) => {
    const square = page.locator(".w-color-saturation").last();
    const box = (await square.boundingBox())!;
    for (const [x, y] of [
        [60, 70],
        [90, 40],
    ]) {
        await page.mouse.move(box.x + 20, box.y + 20);
        await page.mouse.down();
        await page.mouse.move(box.x + x, box.y + y, { steps: 5 });
        await page.mouse.up();
    }
    // Moving the focus within the picker doesn't save yet
    await page.locator(".w-color-sketch input").first().focus();
    return square;
};

for (const [name, open, saved] of [
    [
        "section style",
        async (page: Page) => {
            await page.locator("#sidebar-launcher-marcher-appearance").click();
            return page.getByRole("button", { name: "Fill Color" });
        },
        "SELECT fill_color AS saved FROM section_appearances",
    ],
    [
        "field",
        async (page: Page) => {
            await page.locator("#sidebar-launcher-field").click();
            await page.getByTestId("field-tab-appearance").click();
            return page
                .getByTestId("field-edit-panel")
                .getByRole("button", { name: /^#[0-9A-F]{6}/ })
                .first();
        },
        "SELECT json_data AS saved FROM field_properties",
    ],
    [
        "prop",
        async (page: Page) => {
            await page.locator("#sidebar-launcher-props").click();
            await page
                .getByRole("button", { name: "Edit prop" })
                .first()
                .click();
            return page.getByRole("button", { name: /^(None|#[0-9A-F]{6})$/ });
        },
        "SELECT color AS saved FROM items",
    ],
] as const) {
    test(`a ${name} color picked, then reset`, async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        const chip = await open(page);
        await chip.scrollIntoViewIfNeeded();
        // The first reset stores the default, so the second has nothing left to change
        const reset = chip.locator("xpath=..").getByRole("button").last();
        await reset.click();
        await waitForIdle(page, 500);
        const before = {
            saved: await show.query(saved),
            steps: await undoSteps(show),
        };
        for (const delay of [0, 300]) {
            await chip.click();
            const square = await pickColor(page);
            await reset.click({ delay });
            await expect(square).toBeHidden();
            await waitForIdle(page, 500);
            expect(await show.query(saved)).toEqual(before.saved);
            expect(await undoSteps(show)).toBe(before.steps);
        }
    });

    for (const leave of ["a press outside", "Escape", "Save"] as const)
        test(`a ${name} color picked, left with ${leave}`, async ({ show }) => {
            const { page } = show;
            await expectCanvasMatchesShow(show);
            const chip = await open(page);
            await chip.scrollIntoViewIfNeeded();
            const shown = () =>
                chip.evaluate((e) => getComputedStyle(e).backgroundColor);
            const before = {
                saved: await show.query(saved),
                shown: await shown(),
                steps: await undoSteps(show),
            };
            await chip.click();
            const square = await pickColor(page);
            expect(await undoSteps(show)).toBe(before.steps);
            await leaveBy(page, leave);
            await expect(square).toBeHidden();
            await waitForIdle(page, 500);
            if (leave === "Escape") {
                // Escape closes some of the panels as well
                if (!(await chip.isVisible())) await open(page);
                expect(await show.query(saved)).toEqual(before.saved);
                expect(await shown()).toBe(before.shown);
                expect(await undoSteps(show)).toBe(before.steps);
                return;
            }
            expect(await undoSteps(show)).toBe(before.steps + 1);
            expect(await show.query(saved)).not.toEqual(before.saved);
            const [r, g, b] = (await shown()).match(/\d+/g)!;
            // Field colors are saved as JSON, styles as rgba() text
            expect(JSON.stringify(await show.query(saved))).toMatch(
                new RegExp(
                    `rgba\\(${r}, ?${g}, ?${b}|r\\W+${r}\\W+g\\W+${g}\\W+b\\W+${b}\\b`,
                ),
            );
        });
}
