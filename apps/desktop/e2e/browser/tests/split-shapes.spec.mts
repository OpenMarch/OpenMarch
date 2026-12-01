import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    longPress,
    readField,
    tap,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions, type Position } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Split here (#1336, #1337): a placed Line split in two between two marchers,
// or a Box between two files or ranks, nobody moving, as one undo step. With a
// mouse, coming near a mark just off the selected shape's edge shows it small,
// growing, then the scissors, and a click on them splits there. A finger has no hover: a tap on the gap shows
// them, and a tap on them splits. A long press on the gap opens the field menu
// with Shape: Split here, as a right-click does.

// Twelve trumpets scattered on the field
const HOME: SeedPosition[] = Array.from({ length: 12 }, (_, i) => [
    i + 1,
    480 + (i % 4) * 90,
    280 + Math.floor(i / 4) * 70,
]);
const ALL = HOME.map(([id]) => id);

const SEED = seedShowSql({
    beats: 16,
    pageStarts: [],
    measureStarts: [1, 5, 9, 13],
    marchers: HOME.map(([id]) => ({
        id,
        section: "Trumpet",
        prefix: "T",
        order: id,
    })),
    positions: [HOME],
});

type Point = { x: number; y: number };

/** Where field point `p` is drawn in the viewport, from where the marchers are drawn. */
async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher.screen.x + (p.x - marcher.x) * zoom,
        y: marcher.screen.y + (p.y - marcher.y) * zoom,
    };
}

const recipes = (show: Show) =>
    show.query<{ kind: string }>(
        "SELECT kind FROM timeline_shape_recipes ORDER BY id",
    );

const byId = (rows: readonly Position[]) =>
    [...rows].sort((a, b) => a.id - b.id);

/**
 * Everyone on a straight Line, placed with the mouse and left selected: twelve
 * marchers `apart` steps apart (6 by default). Returns the middle of the gap
 * between the fourth and fifth along it, clear of the line's handles at its ends
 * and middle, on screen; and a point on empty field behind the line.
 */
async function placeLine(
    show: Show,
    apart = 6,
): Promise<Point & { away: Point }> {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("l");
    const y = cf.y - 20 * S;
    const half = ((ALL.length - 1) / 2) * apart * S;
    const from = { x: cf.x - half, y };
    const to = { x: cf.x + half, y };
    const a = await toScreen(page, from);
    const b = await toScreen(page, to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await recipes(show)).length).toBe(1);
    await waitForIdle(page);
    const gap = await toScreen(page, { x: from.x + 3.5 * apart * S, y });
    const away = await toScreen(page, { x: cf.x, y: y - 30 * S });
    return { ...gap, away };
}

/** How far off a shape's edge its split marks stand, on screen: two mouse reaches */
const MARK_OFF = 20;

/**
 * Everyone in a Box, drawn with the mouse and placed, left selected: about 18
 * steps a side. Returns the middle of a gap between two marchers side by side
 * in a middle rank, clear of the box's handles on its edges, on screen; and
 * where the mark for the cut between the first two files stands off the back.
 */
async function placeBox(
    show: Show,
): Promise<Point & { back: Point; front: Point }> {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("b");
    const a = await toScreen(page, { x: cf.x - 9 * S, y: cf.y - 36 * S });
    const b = await toScreen(page, { x: cf.x + 9 * S, y: cf.y - 18 * S });
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await recipes(show)).map((r) => r.kind))
        .toEqual(["block"]);
    await waitForIdle(page);
    // The ranks as drawn, front to back: a middle one, its first two marchers
    const drawn = (await drawnMarchers(page)).map((m) => m.screen);
    const ranks = [...new Set(drawn.map((p) => Math.round(p.y)))].sort(
        (p, q) => p - q,
    );
    const pair = (y: number) => {
        const [left, right] = drawn
            .filter((p) => Math.abs(p.y - y) <= 1)
            .sort((p, q) => p.x - q.x);
        return { x: (left!.x + right!.x) / 2, y: (left!.y + right!.y) / 2 };
    };
    const back = pair(ranks[0]!);
    const front = pair(ranks[ranks.length - 1]!);
    return {
        ...pair(ranks[Math.floor(ranks.length / 2)]!),
        back: { x: back.x, y: back.y - MARK_OFF },
        front: { x: front.x, y: front.y + MARK_OFF },
    };
}

/** The middle of the scissors drawn, on screen */
async function scissorsAt(page: Page): Promise<Point> {
    const scissors = page.getByTestId("fieldSplitScissors");
    await expect(scissors).toBeVisible();
    const box = (await scissors.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Two shapes of `kind` where there was one, everyone where they stood */
async function expectSplit(
    show: Show,
    before: readonly Position[],
    kind = "line",
) {
    await expect
        .poll(async () => (await recipes(show)).map((r) => r.kind))
        .toEqual([kind, kind]);
    const after = byId(await savedPositions(show, 0));
    expect(after).toHaveLength(before.length);
    after.forEach((p, i) => {
        expect(p.id).toBe(before[i]!.id);
        expect(Math.abs(p.x - before[i]!.x)).toBeLessThan(1e-3);
        expect(Math.abs(p.y - before[i]!.y)).toBeLessThan(1e-3);
    });
}

test.describe("with a mouse", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: coming near a mark off the selected line's edge shows it small, then the scissors; a click on them splits it there as one undo step, nobody moving", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show);
        const before = byId(await savedPositions(show, 0));
        // Over the line itself, nothing: it's the line's
        await page.mouse.move(gap.x, gap.y, { steps: 4 });
        await expect(page.getByTestId("fieldSplitMarkComing")).toHaveCount(0);
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);
        // Coming near its mark, two and a half reaches past it: small
        await page.mouse.move(gap.x, gap.y - MARK_OFF - 25, { steps: 6 });
        await expect(page.getByTestId("fieldSplitMarkComing")).toBeVisible();
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);
        // On it: the scissors, the cut and how many each piece gets
        await page.mouse.move(gap.x, gap.y - MARK_OFF, { steps: 4 });
        const at = await scissorsAt(page);
        await expect(page.getByTestId("fieldSplitMark")).toBeVisible();
        await expect(page.getByTestId("fieldSplitCount")).toHaveText([
            "4",
            "8",
        ]);

        // Pressed and dragged off them, nothing splits
        await page.mouse.down();
        await page.mouse.move(at.x + 80, at.y + 80, { steps: 6 });
        await page.mouse.up();
        await waitForIdle(page);
        expect(await recipes(show)).toHaveLength(1);

        await page.mouse.move(gap.x, gap.y - MARK_OFF, { steps: 6 });
        const again = await scissorsAt(page);
        await page.mouse.click(again.x, again.y);
        await expectSplit(show, before);

        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await recipes(show)).length).toBe(1);
    });

    test("change: on a line with marchers two steps apart, the mark off a gap shows the scissors; Escape takes them away", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show, 2);
        const before = byId(await savedPositions(show, 0));
        await page.mouse.move(gap.x, gap.y - MARK_OFF, { steps: 4 });
        const at = await scissorsAt(page);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);

        await page.keyboard.press("ControlOrMeta+a");
        await page.mouse.move(gap.x + 1, gap.y - MARK_OFF, { steps: 2 });
        await page.mouse.move(gap.x, gap.y - MARK_OFF, { steps: 2 });
        const again = await scissorsAt(page);
        expect(Math.hypot(again.x - at.x, again.y - at.y)).toBeLessThan(2);
        await page.mouse.click(again.x, again.y);
        await expectSplit(show, before);
    });

    test("change: the mark off the selected box's back edge shows scissors, not hovering between its marchers; a click on them splits it into two boxes, nobody moving", async ({
        show,
    }) => {
        const { page } = show;
        const box = await placeBox(show);
        const before = byId(await savedPositions(show, 0));
        await page.mouse.move(box.x, box.y, { steps: 4 });
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);
        await page.mouse.move(box.back.x, box.back.y - 40, { steps: 6 });
        await page.mouse.move(box.back.x, box.back.y, { steps: 6 });
        const at = await scissorsAt(page);
        await expect(page.getByTestId("fieldSplitMark")).toBeVisible();
        await page.mouse.click(at.x, at.y);
        await expectSplit(show, before, "block");

        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await recipes(show)).length).toBe(1);
    });

    test("change: the floating editor steps aside from a mark off the box's front edge, under it, and comes back", async ({
        show,
    }) => {
        const { page } = show;
        const box = await placeBox(show);
        const before = byId(await savedPositions(show, 0));
        const editor = page.locator("[data-shape-editor]").first();
        const covers = async (p: Point) => {
            const r = (await editor.boundingBox())!;
            return (
                p.x >= r.x &&
                p.x <= r.x + r.width &&
                p.y >= r.y &&
                p.y <= r.y + r.height
            );
        };
        await expect(editor).toBeVisible();
        const top = async () => Math.round((await editor.boundingBox())!.y);
        await page.mouse.move(5, 5);
        await waitForIdle(page);
        const home = await top();
        // Just past the front rank, clear of the editor: the mark's scissors
        await page.mouse.move(box.front.x, box.front.y - MARK_OFF + 6, {
            steps: 6,
        });
        const at = await scissorsAt(page);
        await expect.poll(() => covers(at)).toBe(false);
        // Away, it comes back; and steps aside again
        await page.mouse.move(5, 5, { steps: 6 });
        await expect.poll(top).toBe(home);
        await page.mouse.move(box.front.x, box.front.y - MARK_OFF + 6, {
            steps: 6,
        });
        await expect.poll(() => covers(at)).toBe(false);
        await page.mouse.move(at.x, at.y, { steps: 4 });
        await page.mouse.click(at.x, at.y);
        await expectSplit(show, before, "block");
    });
});

test.describe("from the keyboard", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: the keyboard's field menu offers Shape: Split…, the arrows move the scissors, and Enter splits the line there (#1358)", async ({
        show,
    }) => {
        const { page } = show;
        await placeLine(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await page.keyboard.press("Shift+F10");
        const entry = page.getByTestId("field-menu-shapeSplit");
        await expect(entry).toBeVisible();
        await expect(entry).toBeEnabled();
        await entry.click();
        // The middle gap of twelve: 6 and 6; one on, 7 and 5
        const counts = async () =>
            (await page.getByTestId("fieldSplitCount").allTextContents()).map(
                Number,
            );
        await expect.poll(counts).toEqual([6, 6]);
        await page.keyboard.press("ArrowRight");
        await expect.poll(counts).toEqual([7, 5]);
        await page.keyboard.press("Enter");
        await expectSplit(show, before);
        const sizes = await show.query<{ n: number }>(
            "SELECT json_extract(params, '$.spots') AS n FROM timeline_shape_recipes ORDER BY id",
        );
        expect(sizes.map((row) => Number(row.n))).toEqual([7, 5]);
    });
});

test.describe("with a finger", () => {
    test.use({
        seedSql: SEED,
        // A touch screen, in the touch layout; the line is placed with the mouse
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
        allowedPageErrors: [/Audio worklet error/],
    });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: a tap on a gap of the selected line shows the scissors, and a tap on them splits it there", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show);
        // The mouse away, so nothing hovers
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);
        await tap(page, gap);
        const at = await scissorsAt(page);
        // They stay after the finger lifts, through the next frames
        await page.evaluate(
            () =>
                new Promise((done) =>
                    requestAnimationFrame(() => requestAnimationFrame(done)),
                ),
        );
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        await tap(page, at);
        await expectSplit(show, before);
    });

    test("change: on a line with marchers two steps apart, a tap in the middle of a gap shows the scissors, and they split it", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show, 2);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await tap(page, gap);
        await tap(page, await scissorsAt(page));
        await expectSplit(show, before);
    });

    test("change: scissors a tap showed go away when the line is put down, by a tap on empty field or Escape", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show);
        await page.mouse.move(5, 5);
        const scissors = page.getByTestId("fieldSplitScissors");
        await tap(page, gap);
        await expect(scissors).toBeVisible();
        await tap(page, gap.away);
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual([]);
        await expect(scissors).toHaveCount(0);

        // Selected again, then Escape
        await page.keyboard.press("ControlOrMeta+a");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(ALL);
        await tap(page, gap);
        await expect(scissors).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(scissors).toHaveCount(0);
        expect(await recipes(show)).toHaveLength(1);
    });

    test("change: a tap on the selected line that changes nothing leaves the view where it is, though the line runs off the field", async ({
        show,
    }) => {
        const { page } = show;
        await placeLine(show);
        // An iPad held upright: the line runs past the field's edge
        await page.setViewportSize({ width: 820, height: 1180 });
        const view = () => page.evaluate(() => window.fieldTest!.viewport());
        await expect.poll(async () => (await view()).zoom).toBeGreaterThan(0);
        await waitForIdle(page);
        const before = await view();
        const along = (await drawnMarchers(page)).sort(
            (a, b) => a.screen.x - b.screen.x,
        );
        const [m4, m5] = [along[3]!.screen, along[4]!.screen];
        await tap(page, { x: (m4.x + m5.x) / 2, y: (m4.y + m5.y) / 2 });
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        await waitForIdle(page);
        expect(await view()).toEqual(before);
    });

    test("change: a tap between two marchers of the selected box shows the scissors, and a tap on them splits it", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeBox(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await tap(page, gap);
        await tap(page, await scissorsAt(page));
        await expectSplit(show, before, "block");
    });

    test("change: a long press on a gap of the selected line offers Shape: Split here in the field menu", async ({
        show,
    }) => {
        const { page } = show;
        const gap = await placeLine(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await longPress(page, gap);
        const entry = page.getByTestId("field-menu-shapeSplitHere");
        await expect(entry).toBeVisible();
        await expect(entry).toBeEnabled();
        const box = (await entry.boundingBox())!;
        await tap(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
        await expectSplit(show, before);
    });
});
