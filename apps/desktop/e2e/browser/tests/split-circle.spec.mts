import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions, type Position } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Split here on a circle (#1337, owner 2026-12-01: "cut across in halves"): a
// circle of 16 placed in the real app has a mark off every gap round it. Each
// shows scissors saying 8 and 8, and a click cuts straight across to the gap
// opposite, into two Arcs, with nobody moving.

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
});
