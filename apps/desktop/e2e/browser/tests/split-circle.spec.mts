import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    longPress,
    tap,
    touchGesture,
    readField,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions, type Position } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Split here on a circle (#1337, owner 2026-12-01: "cut across in halves"): a
// circle of 16 placed in the real app has a mark off every gap round it. Each
// shows scissors saying 8 and 8, and a click cuts straight across to the gap
// opposite, into two Arcs, with nobody moving. Dragged round the circle
// instead, the scissors take the far end of the cut to another gap (owner,
// 2026-12-01: "drag from scissors"); Escape through the drag splits nothing.

const N = 16;
const HOME: SeedPosition[] = Array.from({ length: N }, (_, i) => [
    i + 1,
    460 + (i % 4) * 90,
    260 + Math.floor(i / 4) * 70,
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

/** How far off a shape's edge its split marks stand, on screen: two mouse reaches */
const MARK_OFF = 20;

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

/** Everyone in a circle drawn with the mouse, placed and left selected */
async function placeCircle(show: Show) {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("o");
    const a = await toScreen(page, { x: cf.x, y: cf.y - 32 * S });
    const b = await toScreen(page, { x: cf.x + 12 * S, y: cf.y - 32 * S });
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await recipes(show)).map((r) => r.kind))
        .toEqual(["circle"]);
    await waitForIdle(page);
}

/** Where the mark off every gap stands: out from the circle's middle, past the gap's middle */
async function markSpots(
    page: Page,
): Promise<(Point & { readonly out: Point })[]> {
    const drawn = (await drawnMarchers(page)).map((m) => m.screen);
    const center = {
        x: drawn.reduce((s, p) => s + p.x, 0) / drawn.length,
        y: drawn.reduce((s, p) => s + p.y, 0) / drawn.length,
    };
    const r = Math.hypot(drawn[0]!.x - center.x, drawn[0]!.y - center.y);
    const angles = drawn
        .map((p) => Math.atan2(p.y - center.y, p.x - center.x))
        .sort((p, q) => p - q);
    return angles.map((a, i) => {
        const b =
            i + 1 < angles.length ? angles[i + 1]! : angles[0]! + 2 * Math.PI;
        const mid = (a + b) / 2;
        return {
            x: center.x + (r + MARK_OFF) * Math.cos(mid),
            y: center.y + (r + MARK_OFF) * Math.sin(mid),
            out: { x: Math.cos(mid), y: Math.sin(mid) },
        };
    });
}

test.describe("a circle, cut across from every gap", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: every gap's mark splits the circle into two Arcs of 8, nobody moving", async ({
        show,
    }) => {
        test.setTimeout(120_000);
        const { page } = show;
        await placeCircle(show);
        const before = byId(await savedPositions(show, 0));
        const marks = await markSpots(page);
        expect(marks).toHaveLength(N);
        const scissors = page.getByTestId("fieldSplitScissors");
        const showsAt = async (p: Point) => {
            await page.mouse.move(5, 5, { steps: 2 });
            await page.mouse.move(p.x, p.y, { steps: 6 });
            try {
                await expect(scissors).toBeVisible({ timeout: 600 });
                return true;
            } catch {
                return false;
            }
        };
        for (const at of marks) {
            // A mark that would cover the rotate knob stands past it instead
            const further = {
                x: at.x + at.out.x * 24,
                y: at.y + at.out.y * 24,
            };
            expect(
                (await showsAt(at)) || (await showsAt(further)),
                `mark at ${Math.round(at.x)}, ${Math.round(at.y)}`,
            ).toBe(true);
            expect(
                await page.getByTestId("fieldSplitCount").allTextContents(),
            ).toEqual(["8", "8"]);
            const box = (await scissors.boundingBox())!;
            await page.mouse.click(
                box.x + box.width / 2,
                box.y + box.height / 2,
            );
            await expect
                .poll(async () => (await recipes(show)).map((r) => r.kind))
                .toEqual(["arc", "arc"]);
            const after = byId(await savedPositions(show, 0));
            expect(after).toHaveLength(before.length);
            after.forEach((p, i) => {
                expect(p.id).toBe(before[i]!.id);
                expect(Math.abs(p.x - before[i]!.x)).toBeLessThan(1e-3);
                expect(Math.abs(p.y - before[i]!.y)).toBeLessThan(1e-3);
            });
            await page.keyboard.press("ControlOrMeta+z");
            await expect.poll(async () => (await recipes(show)).length).toBe(1);
            await waitForIdle(page);
            await page.keyboard.press("ControlOrMeta+a");
            await waitForIdle(page);
        }
    });

    test("change: dragging the scissors round the circle cuts 4 and 12 where let go, and Escape puts the cut away", async ({
        show,
    }) => {
        test.setTimeout(60_000);
        const { page } = show;
        await placeCircle(show);
        const before = byId(await savedPositions(show, 0));
        const marks = await markSpots(page);
        const drawn = (await drawnMarchers(page)).map((m) => m.screen);
        const center = {
            x: drawn.reduce((sum, p) => sum + p.x, 0) / drawn.length,
            y: drawn.reduce((sum, p) => sum + p.y, 0) / drawn.length,
        };
        const scissors = page.getByTestId("fieldSplitScissors");
        // A mark on the left of the circle, clear of the knob above and the editor below
        const start = marks.reduce((best, m) =>
            m.out.x < best.out.x ? m : best,
        );
        await page.mouse.move(5, 5, { steps: 2 });
        await page.mouse.move(start.x, start.y, { steps: 6 });
        await expect(scissors).toBeVisible();
        const angle = Math.atan2(start.out.y, start.out.x);
        const r = Math.hypot(start.x - center.x, start.y - center.y) + 30;
        /** Out past the gap `k` gaps round from the start, the way the circle's angles grow */
        const round = (k: number) => ({
            x: center.x + r * Math.cos(angle + (k * 2 * Math.PI) / N),
            y: center.y + r * Math.sin(angle + (k * 2 * Math.PI) / N),
        });
        const dragTo = async (k: number) => {
            const button = (await scissors.boundingBox())!;
            await page.mouse.move(
                button.x + button.width / 2,
                button.y + button.height / 2,
            );
            await page.mouse.down();
            for (let i = 1; i <= k; i++) {
                const p = round(i);
                await page.mouse.move(p.x, p.y, { steps: 4 });
            }
        };
        const counts = async () =>
            (await page.getByTestId("fieldSplitCount").allTextContents())
                .map(Number)
                .sort((a, b) => a - b);
        // Escape through the drag: let go, nothing is split
        await dragTo(4);
        await expect.poll(counts).toEqual([4, 12]);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await waitForIdle(page);
        expect((await recipes(show)).map((r) => r.kind)).toEqual(["circle"]);
        // Again, let go: two Arcs, of 4 and 12, nobody moving
        await page.mouse.move(5, 5, { steps: 2 });
        await page.mouse.move(start.x, start.y, { steps: 6 });
        await expect(scissors).toBeVisible();
        await dragTo(4);
        await expect.poll(counts).toEqual([4, 12]);
        await page.mouse.up();
        await expect
            .poll(async () => (await recipes(show)).map((r) => r.kind))
            .toEqual(["arc", "arc"]);
        const after = byId(await savedPositions(show, 0));
        after.forEach((p, i) => {
            expect(Math.abs(p.x - before[i]!.x)).toBeLessThan(1e-3);
            expect(Math.abs(p.y - before[i]!.y)).toBeLessThan(1e-3);
        });
        const sizes = await show.query<{ n: number }>(
            "SELECT json_extract(params, '$.spots') AS n FROM timeline_shape_recipes ORDER BY n",
        );
        expect(sizes.map((row) => Number(row.n))).toEqual([4, 12]);
    });
});

/** The circle as drawn: its middle, its radius, and a point `gaps` round from a mark, `out` past the ring */
async function ringOf(page: Page) {
    const drawn = (await drawnMarchers(page)).map((m) => m.screen);
    const center = {
        x: drawn.reduce((sum, p) => sum + p.x, 0) / drawn.length,
        y: drawn.reduce((sum, p) => sum + p.y, 0) / drawn.length,
    };
    const r = Math.hypot(drawn[0]!.x - center.x, drawn[0]!.y - center.y);
    const marks = await markSpots(page);
    // A mark on the left of the circle, clear of the knob above and the editor below
    const start = marks.reduce((best, m) => (m.out.x < best.out.x ? m : best));
    const angle = Math.atan2(start.out.y, start.out.x);
    const round = (gaps: number, out = 30): Point => ({
        x: center.x + (r + out) * Math.cos(angle + (gaps * 2 * Math.PI) / N),
        y: center.y + (r + out) * Math.sin(angle + (gaps * 2 * Math.PI) / N),
    });
    return { start, round };
}

/** The scissors' counts, low to high */
const countsOf = (page: Page) => async () =>
    (await page.getByTestId("fieldSplitCount").allTextContents())
        .map(Number)
        .sort((a, b) => a - b);

/** The circle split into Arcs of `sizes`, nobody moving */
async function expectArcs(
    show: Show,
    before: readonly Position[],
    sizes: number[],
) {
    await expect
        .poll(async () => (await recipes(show)).map((r) => r.kind))
        .toEqual(["arc", "arc"]);
    const after = byId(await savedPositions(show, 0));
    after.forEach((p, i) => {
        expect(Math.abs(p.x - before[i]!.x)).toBeLessThan(1e-3);
        expect(Math.abs(p.y - before[i]!.y)).toBeLessThan(1e-3);
    });
    const saved = await show.query<{ n: number }>(
        "SELECT json_extract(params, '$.spots') AS n FROM timeline_shape_recipes ORDER BY n",
    );
    expect(saved.map((row) => Number(row.n))).toEqual(sizes);
}

test.describe("a circle, cut unevenly with a mouse", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: a slip off the pressed scissors, or a drag back onto them, shows no cut, and letting go cuts nothing", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        const { start, round } = await ringOf(page);
        const scissors = page.getByTestId("fieldSplitScissors");
        const pressScissors = async () => {
            await page.mouse.move(5, 5, { steps: 2 });
            await page.mouse.move(start.x, start.y, { steps: 6 });
            await expect(scissors).toBeVisible();
            const button = (await scissors.boundingBox())!;
            const at = {
                x: button.x + button.width / 2,
                y: button.y + button.height / 2,
            };
            await page.mouse.move(at.x, at.y);
            await page.mouse.down();
            return at;
        };
        // Straight out, past the scissors: still nearest the gap it started from
        let at = await pressScissors();
        await page.mouse.move(
            at.x + start.out.x * 30,
            at.y + start.out.y * 30,
            { steps: 4 },
        );
        await expect(page.getByTestId("fieldSplitCount")).toHaveCount(0);
        await page.mouse.up();
        await waitForIdle(page);
        expect((await recipes(show)).map((r) => r.kind)).toEqual(["circle"]);
        // Four gaps round, then back onto the scissors: no cut shown, and none made
        at = await pressScissors();
        for (let i = 1; i <= 4; i++) {
            const p = round(i);
            await page.mouse.move(p.x, p.y, { steps: 4 });
        }
        await expect.poll(countsOf(page)).toEqual([4, 12]);
        await page.mouse.move(at.x, at.y, { steps: 10 });
        await expect(page.getByTestId("fieldSplitCount")).toHaveCount(0);
        await page.mouse.up();
        await waitForIdle(page);
        expect((await recipes(show)).map((r) => r.kind)).toEqual(["circle"]);
    });

    test("change: Split from here… arms the scissors at the gap right-clicked, and a click four gaps round cuts 4 and 12", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        const before = byId(await savedPositions(show, 0));
        const { round } = await ringOf(page);
        // On the ring, in the gap the left mark stands off
        const gap = round(0, 0);
        await page.mouse.click(gap.x, gap.y, { button: "right" });
        const entry = page.getByTestId("field-menu-shapeSplitFromHere");
        await expect(entry).toBeVisible();
        await expect(entry).toBeEnabled();
        await entry.click();
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        // The cut follows the pointer round, and a click there cuts
        const far = round(4);
        await page.mouse.move(far.x, far.y, { steps: 8 });
        await expect.poll(countsOf(page)).toEqual([4, 12]);
        await page.mouse.click(far.x, far.y);
        await expectArcs(show, before, [4, 12]);
    });
});

test.describe("a circle, cut with a finger", () => {
    test.use({
        seedSql: SEED,
        // A touch screen, in the touch layout; the circle is placed with the mouse
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
        allowedPageErrors: [/Audio worklet error/],
    });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    test("change: a tap on a gap shows the scissors, and a finger dragging them four gaps round cuts 4 and 12", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        const { round } = await ringOf(page);
        await tap(page, round(0, 0));
        const scissors = page.getByTestId("fieldSplitScissors");
        await expect(scissors).toBeVisible();
        const button = (await scissors.boundingBox())!;
        const from = {
            x: button.x + button.width / 2,
            y: button.y + button.height / 2,
        };
        // Round the outside of the ring, a quarter gap at a time
        const path = Array.from({ length: 16 }, (_, i) => [round((i + 1) / 4)]);
        await touchGesture(page, [[from], ...path]);
        await expectArcs(show, before, [4, 12]);
    });

    test("change: a long press offers Split from here…, and a tap four gaps round cuts 4 and 12", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        const { round } = await ringOf(page);
        await longPress(page, round(0, 0));
        const entry = page.getByTestId("field-menu-shapeSplitFromHere");
        await expect(entry).toBeVisible();
        await expect(entry).toBeEnabled();
        const box = (await entry.boundingBox())!;
        await tap(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        await tap(page, round(4));
        await expectArcs(show, before, [4, 12]);
    });
});

test.describe("a circle, split from the keyboard", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    /** Shape: Split… from the command palette */
    async function splitFromPalette(page: Page) {
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByRole("combobox").fill("split");
        const option = page
            .getByRole("option")
            .filter({ hasText: /Split…/ })
            .first();
        await expect(option).toBeVisible();
        await option.click();
    }

    test("change: Shape: Split… shows the scissors, the arrows move them, Shift and an arrow the far end, and Enter splits 4 and 12", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await splitFromPalette(page);
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        await expect.poll(countsOf(page)).toEqual([8, 8]);
        // The next gap round: the scissors move, halves again
        const scissors = page.getByTestId("fieldSplitScissors");
        const was = (await scissors.boundingBox())!;
        await page.keyboard.press("ArrowRight");
        await expect
            .poll(async () => {
                const now = (await scissors.boundingBox())!;
                return Math.hypot(now.x - was.x, now.y - was.y) > 5;
            })
            .toBe(true);
        await expect.poll(countsOf(page)).toEqual([8, 8]);
        // The far end four gaps back round
        for (let i = 0; i < 4; i++)
            await page.keyboard.press("Shift+ArrowLeft");
        await expect.poll(countsOf(page)).toEqual([4, 12]);
        await page.keyboard.press("Enter");
        await expectArcs(show, before, [4, 12]);
    });

    test("change: a click on the keyboard's scissors cuts what they show", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await splitFromPalette(page);
        await expect.poll(countsOf(page)).toEqual([8, 8]);
        for (let i = 0; i < 4; i++)
            await page.keyboard.press("Shift+ArrowLeft");
        await expect.poll(countsOf(page)).toEqual([4, 12]);
        const box = (await page
            .getByTestId("fieldSplitScissors")
            .boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expectArcs(show, before, [4, 12]);
    });

    test("change: Escape puts the keyboard's scissors away, nothing split, nobody nudged", async ({
        show,
    }) => {
        const { page } = show;
        await placeCircle(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        await splitFromPalette(page);
        await expect(page.getByTestId("fieldSplitScissors")).toBeVisible();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("fieldSplitScissors")).toHaveCount(0);
        await waitForIdle(page);
        expect((await recipes(show)).map((r) => r.kind)).toEqual(["circle"]);
        expect(byId(await savedPositions(show, 0))).toEqual(before);
    });
});

test.describe("a closed Arc, split like a circle", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    /** Everyone on an Arc drawn with the mouse, closed round to a whole circle, placed and selected */
    async function placeClosedArc(show: Show) {
        const { page } = show;
        const grid = await fieldGrid(show);
        const S = grid.pixelsPerStep;
        const cf = grid.centerFront;
        await page.keyboard.press("ControlOrMeta+a");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(ALL);
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByRole("combobox").fill("arc");
        await page
            .getByRole("option")
            .filter({ hasText: /Arc/ })
            .first()
            .click();
        const a = await toScreen(page, { x: cf.x - 12 * S, y: cf.y - 32 * S });
        const b = await toScreen(page, { x: cf.x + 12 * S, y: cf.y - 32 * S });
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, { steps: 12 });
        await page.mouse.up();
        await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
        await page.getByTestId("shape-choice-ends").click();
        await page.getByTestId("shape-choice-ends-circle").click();
        await page.keyboard.press("Enter");
        await expect
            .poll(async () => (await recipes(show)).map((r) => r.kind))
            .toEqual(["arc"]);
        await waitForIdle(page);
    }

    test("change: a closed Arc splits from its marks and from the keyboard into two Arcs, nobody moving", async ({
        show,
    }) => {
        const { page } = show;
        await placeClosedArc(show);
        await page.mouse.move(5, 5);
        const before = byId(await savedPositions(show, 0));
        // A mark off a gap: halves
        const marks = await markSpots(page);
        expect(marks).toHaveLength(N);
        const scissors = page.getByTestId("fieldSplitScissors");
        const start = marks.reduce((best, m) =>
            m.out.x < best.out.x ? m : best,
        );
        await page.mouse.move(start.x, start.y, { steps: 6 });
        await expect(scissors).toBeVisible();
        await expect.poll(countsOf(page)).toEqual([8, 8]);
        const box = (await scissors.boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expectArcs(show, before, [8, 8]);
        // Undone, then from the keyboard: 4 and 12
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await recipes(show)).length).toBe(1);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+a");
        await waitForIdle(page);
        await page.mouse.move(5, 5);
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByRole("combobox").fill("split");
        await page
            .getByRole("option")
            .filter({ hasText: /Split…/ })
            .first()
            .click();
        await expect.poll(countsOf(page)).toEqual([8, 8]);
        for (let i = 0; i < 4; i++)
            await page.keyboard.press("Shift+ArrowLeft");
        await expect.poll(countsOf(page)).toEqual([4, 12]);
        await page.keyboard.press("Enter");
        await expectArcs(show, before, [4, 12]);
    });
});
