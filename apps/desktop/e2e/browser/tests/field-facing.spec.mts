import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    waitForField,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Show facing on the 2D field (fork #1316): a caret in front of every performer's dot, pointing
// the way they face at the playhead, turning through a facing change's counts as the Facing lane
// and the 3D View do. A label the caret points through moves to the dot's other side.
//
// Measures start every 4 beats, so measure 3 starts on beat 9, measure 2 on beat 5 and measure 1
// on beat 1. T1 and T2 turn to the back on measure 3, over the 8 counts before it: halfway round
// on measure 2. T3 faces the front throughout.
test.use({
    seedSql: seedShowSql({
        beats: 32,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
        pageStarts: [1, 9, 17],
        marchers: [1, 2, 3].map((id) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: Array.from({ length: 4 }, (_, i): SeedPosition[] => [
            [1, i > 0 ? 460 : 400, i > 1 ? 220 : 300],
            [2, i > 0 ? 550 : 610, 300],
            [3, 600, 300],
        ]),
    }),
});

/** Each drill number's facing and how far its label moved off its caret, as the field draws them. */
async function facings(page: Page) {
    return Object.fromEntries(
        (await drawnMarchers(page)).map((m) => [
            m.drillNumber,
            { facing: m.facing, labelMoved: m.labelMoved },
        ]),
    );
}

/**
 * The facing cues saved: their angle and their transition, counted inclusively (a turn over 8
 * counts is 9; null: instant).
 */
const savedFacing = async (show: Show) =>
    show.query<{ value: string; transition: number | null }>(
        "SELECT value, transition FROM cues WHERE type = 'facing'",
    );

const STILL = { x: 0, y: 0 };

/** Show on field's Facing switch, then the panel closed so it covers nothing */
async function setFacing(page: Page, on: boolean) {
    await page.getByTestId("field-display-overlays").click();
    const facing = page.getByTestId("field-display-facing");
    await facing.click();
    if (on) await expect(facing).toBeChecked();
    else await expect(facing).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("field-display-overlays-panel")).toHaveCount(
        0,
    );
}

test("Show facing turns each performer's caret through the turn, and a label the caret points through moves below the dot", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForSettledField(page);

    // Off by default: no carets
    expect((await facings(page)).T1).toEqual({
        facing: null,
        labelMoved: STILL,
    });
    await setFacing(page, true);
    // Everyone faces the front until turned; the caret points down, away from the label above
    await expect
        .poll(() => facings(page))
        .toEqual({
            T1: { facing: 0, labelMoved: STILL },
            T2: { facing: 0, labelMoved: STILL },
            T3: { facing: 0, labelMoved: STILL },
        });

    // T1 and T2 to the back on measure 3, from the field's right-click menu
    await goTo(page, "m3");
    await clickMarcher(page, "T1");
    await clickMarcher(page, "T2", { add: true });
    const t1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T1")!;
    await page.mouse.click(t1.screen.x, t1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-facing").hover();
    await page.getByTestId("field-menu-facingBack").click();
    await waitForIdle(page);
    await expect.poll(() => savedFacing(show)).toHaveLength(1);

    // Over the 8 counts before it, in the turn panel (double-click the change in the Facing lane)
    await page.getByTestId("facing-lane-hold").first().dblclick();
    const counts = page.getByTestId("turn-counts");
    await counts.fill("8");
    await counts.press("Enter");
    await page.keyboard.press("Escape");
    await expect
        .poll(async () => (await savedFacing(show))[0]?.transition)
        .toBe(9);
    await waitForIdle(page);

    // On measure 3 they face the back: the caret points up through the label, which goes below
    // the dot, as far below as it was above
    await expect
        .poll(() => facings(page))
        .toEqual({
            T1: { facing: 180, labelMoved: { x: 0, y: 22 } },
            T2: { facing: 180, labelMoved: { x: 0, y: 22 } },
            T3: { facing: 0, labelMoved: STILL },
        });

    // Before the turn, the front
    await goTo(page, "m1");
    await expect
        .poll(async () => (await facings(page)).T1)
        .toEqual({ facing: 0, labelMoved: STILL });

    // Halfway through the turn they face side 2, turning to their left; the caret points right,
    // clear of the label
    await goTo(page, "m2");
    await expect
        .poll(() => facings(page))
        .toEqual({
            T1: { facing: 90, labelMoved: STILL },
            T2: { facing: 90, labelMoved: STILL },
            T3: { facing: 0, labelMoved: STILL },
        });

    // Show facing off: no carets, and every label back above its dot
    await goTo(page, "m3");
    await setFacing(page, false);
    await expect
        .poll(async () => (await facings(page)).T1)
        .toEqual({ facing: null, labelMoved: STILL });
});

test("Direction of travel follows each selected marcher through a corner and a hold", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForSettledField(page);
    await setFacing(page, true);
    await goTo(page, "m1");
    await clickMarcher(page, "T1");
    await clickMarcher(page, "T2", { add: true });
    const dot = (await drawnMarchers(page)).find(
        (m) => m.drillNumber === "T1",
    )!;
    await page.mouse.click(dot.screen.x, dot.screen.y, { button: "right" });
    await page.getByTestId("field-menu-facing").hover();
    await page
        .getByRole("menuitem", { name: "Direction of travel", exact: true })
        .click();
    await expect
        .poll(() => savedFacing(show))
        .toEqual([{ value: "builtin:facing.travel", transition: null }]);
    const directions = async () =>
        Object.values(await facings(page)).map((m) => m.facing);
    await expect.poll(directions).toEqual([90, -90, 0]);
    await goTo(page, "m3");
    await expect.poll(directions).toEqual([180, -90, 0]);
    await goTo(page, "m6");
    await expect.poll(directions).toEqual([180, -90, 0]);
    const bar = page.getByTestId("facing-lane-hold").first();
    await expect(bar).toContainText("Direction of travel");
    await bar.dblclick();
    await expect(page.getByTestId("turn-chip-travel")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await page.getByTestId("turn-to").focus();
    await page.getByTestId("turn-counts").focus();
    await waitForIdle(page);
    expect(await savedFacing(show)).toEqual([
        { value: "builtin:facing.travel", transition: null },
    ]);
});

test("searching the palette for face front finds Front, and never turns marchers to the back", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForSettledField(page);
    await goTo(page, "m3");
    await clickMarcher(page, "T1");
    await clickMarcher(page, "T2", { add: true });

    // They face the front already: Front is first, says so, and Enter does nothing
    await page.keyboard.press("ControlOrMeta+k");
    const search = page.getByPlaceholder("Search commands…");
    await search.fill("face front");
    const first = page.getByRole("option").first();
    await expect(first).toContainText("Facing: Front");
    await expect(first).toContainText("Already facing that way");
    await expect(first).toHaveAttribute("aria-selected", "true");
    await expect(
        page.getByRole("option", { name: "Facing: Back" }),
    ).toHaveCount(0);
    await search.press("Enter");
    await expect(search).toBeVisible();
    expect(await savedFacing(show)).toHaveLength(0);

    // Turned to the back from the palette, so Back is the one just used
    await search.fill("face back");
    await expect(first).toContainText("Facing: Back");
    await search.press("Enter");
    await expect.poll(() => savedFacing(show)).toHaveLength(1);
    await waitForIdle(page);

    await setFacing(page, true);
    await expect.poll(async () => (await facings(page)).T1?.facing).toBe(180);

    // Front is still first, and can run now
    await page.keyboard.press("ControlOrMeta+k");
    await search.fill("face front");
    await expect(first).toContainText("Facing: Front");
    await expect(first).not.toHaveAttribute("aria-disabled", "true");
    await search.press("Enter");
    await expect
        .poll(async () => ((await facings(page)).T1?.facing ?? NaN) % 360)
        .toBe(0);
});
