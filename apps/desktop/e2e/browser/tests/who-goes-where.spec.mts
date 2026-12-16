import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    longPress,
    readField,
    selectPage,
    tap,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";
import type { FieldTestShapeOverlay } from "../../../src/field/fieldTestApi";

// Who goes where (docs/timeline/research/shapes/09-who-goes-where.md): the
// menu lists every option and greys out the ones that don't fit with the
// reason; W picks by hand, the 1st marcher picked taking the 1st spot picked,
// with Backspace taking back a pick; picking a marcher for another's spot
// trades them; Enter ends picking and Enter places.

// Six trumpets in a column, all in view.
const HOME: SeedPosition[] = [
    [1, 600, 200],
    [2, 600, 240],
    [3, 600, 280],
    [4, 600, 320],
    [5, 600, 360],
    [6, 600, 400],
];
const ALL = HOME.map(([id]) => id);

test.use({
    seedSql: seedShowSql({
        beats: 48,
        pageStarts: [16, 32],
        measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
        marchers: HOME.map(([id]) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [HOME, HOME, HOME],
    }),
    allowedPageErrors: [/Audio worklet error/],
});

test.beforeEach(async ({ show }) => {
    await expectCanvasMatchesShow(show);
});

type Point = { x: number; y: number };
const CLOSE = 1e-3;

async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher.screen.x + (p.x - marcher.x) * zoom,
        y: marcher.screen.y + (p.y - marcher.y) * zoom,
    };
}

async function shapeOverlay(page: Page): Promise<FieldTestShapeOverlay> {
    await page.waitForFunction(
        () => window.fieldTest!.shapeOverlay!()?.gliding !== true,
    );
    return (await page.evaluate(() => window.fieldTest!.shapeOverlay!()))!;
}

async function drag(page: Page, from: Point, to: Point, steps = 12) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
}

async function clickAt(page: Page, p: Point) {
    const s = await toScreen(page, p);
    await page.mouse.click(s.x, s.y);
}

const home = (id: number): Point => {
    const [, x, y] = HOME.find(([m]) => m === id)!;
    return { x, y };
};

test("change: the menu greys out what doesn't fit, W picks by hand back and forth, a pick trades, and Enter places", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;

    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("l");
    const y = cf.y - 10 * S;
    await drag(
        page,
        await toScreen(page, { x: cf.x - 12 * S, y }),
        await toScreen(page, { x: cf.x - 2 * S, y }),
    );
    const drawn = await shapeOverlay(page);
    expect(drawn.spots).toHaveLength(ALL.length);
    const spots = [...drawn.spots].sort((a, b) => a.x - b.x);

    // Every option is listed; with no order set, Keep order and Inside out are
    // greyed out, and one section greys out Within sections: each says what it
    // does and why it doesn't fit in a tip behind its ?, and no option has
    // words under its name
    await page.getByTestId("shape-order").click();
    await expect(
        page
            .getByTestId("shape-order-content")
            .getByRole("menuitemradio")
            .locator("[data-label]"),
    ).toHaveText([
        "Best fit",
        "Least travel",
        "Keep order",
        "Reverse order",
        "Inside out",
        "Zipper",
        "Within sections",
        "By hand",
    ]);
    await expect(page.getByTestId("shape-order-keep")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await expect(page.getByTestId("shape-order-inside-note")).toHaveCount(0);
    await expect(page.getByTestId("shape-order-keep-tip-icon")).toBeVisible();
    await page.getByTestId("shape-order-keep").hover();
    await expect(page.getByTestId("shape-order-keep-tip")).toContainText(
        "These marchers have no order yet",
    );
    await page.getByTestId("shape-order-sections").hover();
    await expect(page.getByTestId("shape-order-keep-tip")).toBeHidden();
    await expect(page.getByTestId("shape-order-sections-tip")).toContainText(
        "Everyone here is in one section",
    );
    // By hand is an option of its own, its tip a pointer dragging through
    // marchers, then their spots
    await page.getByTestId("shape-order-hand").hover();
    await expect(page.getByTestId("shape-order-hand-tip")).toContainText(
        "Manually defined",
    );
    // (the tip's content is there twice: once for screen readers)
    await expect(
        page.getByTestId("shape-order-hand-animation-pointer").first(),
    ).toBeVisible();
    await expect(page.getByTestId("shape-order-readout")).toBeVisible();
    // Under the biggest step and crossing paths: who passes within a step
    await expect(
        page.getByTestId("shape-order-readout-collisions"),
    ).toContainText(/within a step/);
    // A new shape opens on Best fit, the first option
    await expect(page.getByTestId("shape-order")).toHaveAttribute(
        "data-value",
        "fit",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();

    // W (By hand's key): picking by hand
    await page.keyboard.press("w");
    await expect(page.getByTestId("shape-pick-bar")).toBeVisible();
    // It shows up where it goes, not swinging over from the editor's place
    const shownAt = await page.getByTestId("shape-pick-bar").boundingBox();
    await page.waitForTimeout(400);
    expect(await page.getByTestId("shape-pick-bar").boundingBox()).toEqual(
        shownAt,
    );
    // Its own bar in place of the editor's rows: the Who goes where menu
    // (reading By hand, to start over from another option), Preview, Undo
    // (nothing to undo yet) and Done
    await expect(page.getByTestId("shape-tool-readout-bar")).toBeHidden();
    await expect(page.getByTestId("shape-tool-readout-fill")).toBeHidden();
    await expect(
        page.getByTestId("shape-pick-bar").getByTestId("shape-order"),
    ).toHaveText("By hand");
    await expect(page.getByTestId("shape-pick-undo")).toBeDisabled();
    // No words saying what to click (owner): the field shows it. The bar
    // doesn't fade with the pointer away from the shape
    await expect(page.getByTestId("shape-pick-status")).toHaveCount(0);
    await expect(page.getByTestId("shape-tool-readout")).toHaveAttribute(
        "data-over",
        "true",
    );
    // No Source / Destination switch: a click picks what's under it
    await expect(page.getByTestId("shape-pick-side")).toHaveCount(0);
    // Names show where the marchers start; the spots are bare
    await expect(page.getByTestId("fieldShapePickName")).toHaveText([
        "T1",
        "T2",
        "T3",
        "T4",
        "T5",
        "T6",
    ]);
    await expect(page.getByTestId("fieldShapeSpotLabel")).toHaveCount(0);
    // Everyone's walk to their spot is drawn, none placed by hand yet
    await expect(page.getByTestId("fieldShapePickWalk")).toHaveCount(6);
    await expect(
        page.locator('[data-testid="fieldShapePickWalk"][data-hand="true"]'),
    ).toHaveCount(0);
    // T1, T2 and T3, then the three rightmost spots, right to left
    await clickAt(page, home(1));
    await clickAt(page, home(2));
    await clickAt(page, home(3));
    // Each waits with its number
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "2",
        "3",
    ]);
    await clickAt(page, spots[5]!);
    await clickAt(page, spots[4]!);
    await clickAt(page, spots[3]!);
    // Each pair keeps its number at both ends: the order picked stays readable
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "1",
        "2",
        "2",
        "3",
        "3",
    ]);
    // Each spot picked shows the marcher going there in their own look, and the
    // marchers paired fade where they start, so anyone missed stands out
    await expect(page.getByTestId("fieldShapePickedLook")).toHaveCount(3);
    await expect(
        page.locator('[data-testid="fieldShapeStartGhost"][data-paired]'),
    ).toHaveCount(3);
    expect(
        await page
            .getByTestId("fieldShapePickedLook")
            .evaluateAll((els) =>
                els.map((e) => e.getAttribute("data-marcher")),
            ),
    ).toEqual(["1", "2", "3"]);
    // Their walks are drawn heavier, the menu counts the pairs, and Undo is on
    await expect(
        page.locator('[data-testid="fieldShapePickWalk"][data-hand="true"]'),
    ).toHaveCount(3);
    await expect(
        page.getByTestId("shape-pick-bar").getByTestId("shape-order"),
    ).toHaveText("By hand · 3 set");
    await expect(page.getByTestId("shape-pick-undo")).toBeEnabled();
    // A spot already paired isn't picked again: its pair flashes at both ends
    await clickAt(page, spots[5]!);
    await expect(page.getByTestId("fieldShapePickFlash")).toHaveCount(2);
    await expect(page.getByTestId("fieldShapePickFlash")).toHaveCount(0);
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(6);
    // A right-click takes that pair back, the rest renumbered; Backspace puts it back
    const paired = await toScreen(page, spots[5]!);
    await page.mouse.click(paired.x, paired.y, { button: "right" });
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "1",
        "2",
        "2",
    ]);
    await expect(page.getByTestId("fieldShapePickedLook")).toHaveCount(2);
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "1",
        "2",
        "2",
        "3",
        "3",
    ]);
    // Backspace takes back a pick still waiting for a partner
    await clickAt(page, home(4));
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(7);
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(6);

    // T4 picked for the spot T4, T5 or T6 holds: whoever held it takes T4's
    // old one, so everyone still has their own spot (no Swap two: owner,
    // 2026-12-01; the unit tests check the trade itself)
    await clickAt(page, home(4));
    await clickAt(page, spots[2]!);
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(8);

    // Enter ends picking, and Enter again places
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-pick-bar")).toBeHidden();
    // Picked by hand, the shape is By hand: its own setting, not Least travel
    // (owner), so Recalculate keeps it and says why
    await expect(page.getByTestId("shape-order")).toHaveText("By hand");
    await expect(page.getByTestId("shape-order")).toHaveAttribute(
        "data-value",
        "hand",
    );
    await expect(page.getByTestId("shape-editor-recalculate")).toBeDisabled();
    // By hand is the option checked, the last one; no Swap two
    await page.getByTestId("shape-order").click();
    await expect(page.getByTestId("shape-order-hand")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await expect(page.getByTestId("shape-swap-two")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
    const saved = await savedPositions(show, 0);
    const at = (id: number) => saved.find((p) => p.id === id)!;
    const on = (id: number, spot: Point) =>
        Math.hypot(at(id).x - spot.x, at(id).y - spot.y) < CLOSE;
    expect(on(1, spots[5]!)).toBe(true);
    expect(on(2, spots[4]!)).toBe(true);
    expect(on(3, spots[3]!)).toBe(true);
    expect(on(4, spots[2]!)).toBe(true);
    expect([5, 6].every((id) => on(id, spots[0]!) || on(id, spots[1]!))).toBe(
        true,
    );
    expect(on(5, spots[0]!)).not.toBe(on(6, spots[0]!));
});

test("change: a drag through the marchers, then one through the spots, pairs them in order, numbered at both ends", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;

    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("l");
    const y = cf.y - 10 * S;
    await drag(
        page,
        await toScreen(page, { x: cf.x - 12 * S, y }),
        await toScreen(page, { x: cf.x - 2 * S, y }),
    );
    const spots = [...(await shapeOverlay(page)).spots].sort(
        (a, b) => a.x - b.x,
    );

    // Preview plays the move once: the marchers walk, solid, then the shape shows as before
    const ghost = page.getByTestId("fieldShapeStartGhost").first();
    await expect(ghost).not.toHaveAttribute("opacity", "1");
    await page.getByTestId("shape-move-preview-play").click();
    await expect(ghost).toHaveAttribute("opacity", "1");
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "data-playing",
        "false",
        { timeout: 5000 },
    );
    await expect(ghost).not.toHaveAttribute("opacity", "1", { timeout: 5000 });
    // A click on the slider holds it part way, and hands the keys back to the shape
    const slider = page.getByTestId("shape-move-preview-scrub");
    const box = (await slider.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(ghost).toHaveAttribute("opacity", "1");
    expect(
        await slider.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(false);

    // T1, T2 and T3 in one drag, then the three leftmost spots in another
    await page.keyboard.press("w");
    await drag(
        page,
        await toScreen(page, home(1)),
        await toScreen(page, home(3)),
    );
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "2",
        "3",
    ]);
    // In one jump, so the 2nd and 3rd spots pair in the same pointer move
    await drag(
        page,
        await toScreen(page, spots[0]!),
        await toScreen(page, spots[2]!),
        1,
    );
    // Each spot paired once, with the next marcher: nothing left waiting
    const marks = page.getByTestId("fieldShapePickMark");
    await expect(marks).toHaveText(["1", "1", "2", "2", "3", "3"]);
    // Backspace takes back one pair, not every pair the same move made
    await page.keyboard.press("Backspace");
    await expect(marks).toHaveText(["1", "1", "2", "2"]);
    await clickAt(page, home(3));
    await clickAt(page, spots[2]!);
    await expect(marks).toHaveText(["1", "1", "2", "2", "3", "3"]);

    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
    const saved = await savedPositions(show, 0);
    const on = (id: number, spot: Point) => {
        const p = saved.find((s) => s.id === id)!;
        return Math.hypot(p.x - spot.x, p.y - spot.y) < CLOSE;
    };
    expect(on(1, spots[0]!)).toBe(true);
    expect(on(2, spots[1]!)).toBe(true);
    expect(on(3, spots[2]!)).toBe(true);
});

test("change: on a placed shape, Pick by hand trades spots as one undo step, and Preview walks the move; at Home they're greyed", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    const placeLine = async (pageId: number) => {
        await page.keyboard.press("ControlOrMeta+a");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(ALL);
        await page.keyboard.press("l");
        const y = cf.y - 10 * S;
        await drag(
            page,
            await toScreen(page, { x: cf.x - 12 * S, y }),
            await toScreen(page, { x: cf.x - 2 * S, y }),
        );
        const spots = (await shapeOverlay(page)).spots;
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
        await expect
            .poll(async () =>
                (await savedPositions(show, pageId)).every((p) =>
                    spots.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < CLOSE),
                ),
            )
            .toBe(true);
        await waitForIdle(page);
        await page.keyboard.press("Escape");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual([]);
    };
    const selectShape = async () => {
        const [t1] = (await drawnMarchers(page)).filter((m) => m.id === 1);
        await page.mouse.click(t1!.screen.x, t1!.screen.y);
        await expect(page.getByTestId("placed-box-readout")).toBeVisible();
    };

    // At Home nobody walks into the shape: greyed, saying why
    await placeLine(0);
    await selectShape();
    // By hand is in the Who goes where menu, greyed here
    const pickButton = page.getByTestId("shape-order-hand");
    await page.getByTestId("shape-order").click();
    await expect(pickButton).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await page.keyboard.press("Escape");

    // On Page 2 the marchers walk in from where Page 1 left them
    await selectPage(show, "Page 2");
    await placeLine(2);
    await selectShape();
    await page.getByTestId("shape-order").click();
    await expect(pickButton).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    const before = await savedPositions(show, 2);
    const at = (ps: typeof before, id: number) => ps.find((p) => p.id === id)!;

    // Preview walks them, solid
    await page.getByTestId("shape-move-preview-play").click();
    await expect(
        page.getByTestId("fieldShapeStartGhost").first(),
    ).toHaveAttribute("opacity", "1");
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "data-playing",
        "false",
        { timeout: 5000 },
    );

    // T1 then T2 where they start, then T2's spot then T1's: they trade
    await page.keyboard.press("w");
    await expect(page.getByTestId("shape-pick-bar")).toBeVisible();
    // While picking, Space plays the preview instead of the show; again stops it: the shape
    // shows as it was, not a frame part way
    const play = page
        .getByTestId("shape-pick-bar")
        .getByTestId("shape-move-preview-play");
    const walking = page.getByTestId("fieldShapeStartGhost").first();
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "true");
    await expect(walking).toHaveAttribute("opacity", "1");
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "false");
    await expect(walking).not.toHaveAttribute("opacity", "1");
    await clickAt(page, home(1));
    await clickAt(page, home(2));
    await clickAt(page, at(before, 2));
    await clickAt(page, at(before, 1));
    await expect(page.getByTestId("fieldShapePickMark")).toHaveText([
        "1",
        "1",
        "2",
        "2",
    ]);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-pick-bar")).toBeHidden();
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
        Math.hypot(a.x - b.x, a.y - b.y) < CLOSE;
    await expect
        .poll(async () => {
            const now = await savedPositions(show, 2);
            return (
                near(at(now, 1), at(before, 2)) &&
                near(at(now, 2), at(before, 1)) &&
                [3, 4, 5, 6].every((id) => near(at(now, id), at(before, id)))
            );
        })
        .toBe(true);
    await waitForIdle(page);
    // Saved By hand: Recalculate keeps the trade, and says why
    await expect(page.getByTestId("shape-order")).toHaveText("By hand");
    await expect(page.getByTestId("shape-editor-recalculate")).toBeDisabled();

    // One undo step puts them back
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => savedPositions(show, 2)).toEqual(before);
    await waitForIdle(page);

    // Picking again, a right-click on a pair takes it back: the two trade back
    await page.keyboard.press("Escape");
    await selectShape();
    await page.keyboard.press("w");
    await expect(page.getByTestId("shape-pick-bar")).toBeVisible();
    await clickAt(page, home(1));
    await clickAt(page, at(before, 2));
    await expect
        .poll(async () =>
            near(at(await savedPositions(show, 2), 1), at(before, 2)),
        )
        .toBe(true);
    await waitForIdle(page);
    const paired = await toScreen(page, at(before, 2));
    await page.mouse.click(paired.x, paired.y, { button: "right" });
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(0);
    await expect.poll(() => savedPositions(show, 2)).toEqual(before);
});

test.describe("with a finger", () => {
    test.use({
        // A touch screen, in the touch layout; the line is drawn with the mouse
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
    });

    test("change: taps pick by hand, and a press and hold on a pair takes it back", async ({
        show,
    }) => {
        const { page } = show;
        const grid = await fieldGrid(show);
        const S = grid.pixelsPerStep;
        const cf = grid.centerFront;

        await page.keyboard.press("ControlOrMeta+a");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(ALL);
        await page.keyboard.press("l");
        const y = cf.y - 10 * S;
        await drag(
            page,
            await toScreen(page, { x: cf.x - 12 * S, y }),
            await toScreen(page, { x: cf.x - 2 * S, y }),
        );
        const spots = [...(await shapeOverlay(page)).spots].sort(
            (a, b) => a.x - b.x,
        );

        await page.keyboard.press("w");
        const marks = page.getByTestId("fieldShapePickMark");
        await tap(page, await toScreen(page, home(1)));
        await tap(page, await toScreen(page, spots[0]!));
        await tap(page, await toScreen(page, home(2)));
        await tap(page, await toScreen(page, spots[1]!));
        await expect(marks).toHaveText(["1", "1", "2", "2"]);

        // A press and hold on the first pair's spot takes that pair back, the rest renumbered
        await longPress(page, await toScreen(page, spots[0]!));
        await expect(marks).toHaveText(["1", "1"]);
        await expect(page.getByTestId("fieldShapePickedLook")).toHaveCount(1);
        // and the spot is free to pick again
        await tap(page, await toScreen(page, home(1)));
        await tap(page, await toScreen(page, spots[0]!));
        await expect(marks).toHaveText(["1", "1", "2", "2"]);
    });
});

test("change: Recalculate's word appearing leaves Place where it is (#1350)", async ({
    show,
}) => {
    const { page } = show;
    // Narrow enough that the shape's row folds, so the move's row, Place at its end, is the
    // editor's widest
    await page.setViewportSize({ width: 880, height: 900 });
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("l");
    // Beside the column, in view in the narrow window
    await drag(
        page,
        await toScreen(page, { x: 400, y: 300 }),
        await toScreen(page, { x: 560, y: 300 }),
    );
    const recalculate = page.getByTestId("shape-editor-recalculate");
    const place = page.getByTestId("shape-editor-place");
    // A flip keeps who goes where, so Recalculate can act; Recalculate then can't, and undo
    // brings it back with the shape itself unchanged
    await page.keyboard.press("Alt+F");
    await expect(recalculate).toBeEnabled();
    await recalculate.click();
    await expect(recalculate).toBeDisabled();
    await expect(recalculate).toHaveText("");
    const before = await settled(place);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(recalculate).toBeEnabled();
    await expect(recalculate).toHaveText("Recalculate");
    // The word has sprung all the way open
    await expect(recalculate.locator("[data-flashing]")).toHaveCount(0, {
        timeout: 3000,
    });
    const after = await settled(place);
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
});

/** Where `el` is once the floating editor has stopped springing to its place */
async function settled(el: Locator) {
    let last = "";
    await expect
        .poll(async () => {
            const now = JSON.stringify(await el.boundingBox());
            const still = now === last;
            last = now;
            return still;
        })
        .toBe(true);
    return JSON.parse(last) as { x: number; y: number };
}
