import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    showWorkspaceMode,
    waitForField,
    waitForIdle,
    waitForSettledField,
    openFieldMenuOn,
    touchLayout,
    showAnimateOn,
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
        positions: Array.from({ length: 4 }, (): SeedPosition[] => [
            [1, 400, 300],
            [2, 500, 300],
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
    // A right-click; on a touch screen, a long press
    await openFieldMenuOn(page, "T1");
    if (touchLayout()) {
        // The touch menu has the directions themselves, under Facing: a tap sets one. Then
        // Animate's Facing tab, which the mouse menu's entry opens on the way
        await page.getByTestId("field-menu-facing").click();
        await page.getByTestId("field-menu-facingBack").click();
        await showAnimateOn(page, "Facing");
    } else {
        await page.getByTestId("field-menu-tab-facing").click();
        await page.getByTestId("cue-chip-back").click();
    }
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

    // Show facing off, with the Facing tab still open (the menu's entry showed Animate and
    // opened it): the tab shows the carets while it's open
    await goTo(page, "m3");
    await setFacing(page, false);
    await expect(
        page.getByRole("tab", { name: "Facing", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => (await facings(page)).T1?.facing).toBe(180);
    // Back in Write no cue tab is open: no carets, and every label back above its dot
    await showWorkspaceMode(page, "write");
    await expect
        .poll(async () => (await facings(page)).T1)
        .toEqual({ facing: null, labelMoved: STILL });
});
