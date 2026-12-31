import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { drawnMarchers, readField, selectPage, waitForIdle } from "../app.mjs";
import { savedPositions } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// #1400 (spec R-9″, ADR 0030): a line follows a trail round a corner on Page 1 and stops with the
// corner between two marchers, then follows a second trail straight on over Page 2. It walks round
// the first trail's corner, not across it: everyone ends Page 2 at the 2-step spacing they had, and
// is on the way at every count. The second trail is one undo step.

const S = 11.25;
const START = { x: 945, y: 464.9625 };
const LINE = [1, 2, 3, 4, 5, 6];
/** Two steps apart, the left end at `START` */
const HOME: SeedPosition[] = LINE.map((id, i) => [
    id,
    START.x + 2 * i * S,
    START.y,
]);

test.use({
    seedSql: seedShowSql({
        beats: 48,
        pageStarts: [16, 32],
        measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
        marchers: LINE.map((id) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [HOME, HOME, HOME],
    }),
});

type Point = { x: number; y: number };

async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher.screen.x + (p.x - marcher.x) * zoom,
        y: marcher.screen.y + (p.y - marcher.y) * zoom,
    };
}

/** Drags a marquee round every marcher */
async function selectLine(page: Page) {
    const at = (await drawnMarchers(page)).map((m) => m.screen);
    const xs = at.map((p) => p.x);
    const ys = at.map((p) => p.y);
    await page.mouse.move(Math.min(...xs) - 12, Math.min(...ys) - 12);
    await page.mouse.down();
    await page.mouse.move(Math.max(...xs) + 12, Math.max(...ys) + 12, {
        steps: 6,
    });
    await page.mouse.up();
    await expect
        .poll(async () => (await readField(page)).selection.length)
        .toBe(LINE.length);
}

/** Follow (Shift+L): a trail dragged out of the leader at `from`, through `trail`, then Enter */
async function follow(show: Show, from: Point, trail: Point[]) {
    const { page } = show;
    await selectLine(page);
    const [start, first, ...rest] = await Promise.all(
        [from, ...trail].map((p) => toScreen(page, p)),
    );
    await page.keyboard.press("Shift+L");
    const editor = page.getByTestId("path-editor");
    await expect(editor).toHaveAttribute("data-phase", "drawing");
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(first.x, first.y, { steps: 8 });
    await page.mouse.up();
    for (const p of rest) {
        await page.mouse.move(p.x, p.y, { steps: 6 });
        await page.mouse.click(p.x, p.y);
    }
    await page.keyboard.press("Enter");
    await waitForIdle(page);
}

const spots = async (show: Show, page: number): Promise<Point[]> => {
    const saved = await savedPositions(show, page);
    return LINE.map((id) => saved.find((p) => p.id === id)!);
};
/** Steps from each marcher to the next */
const gaps = (line: Point[]) =>
    line
        .slice(1)
        .map((p, i) => Math.hypot(p.x - line[i].x, p.y - line[i].y) / S);

const trailParams = async (show: Show) =>
    (
        await show.query<{ path_params: string }>(
            "SELECT path_params FROM timeline_transitions WHERE path_style = 'follow_the_leader' ORDER BY start_beat",
        )
    ).map((t) => JSON.parse(t.path_params) as { lineUp?: number[][] });

test("change: a second Follow keeps the corner the first one left between two marchers", async ({
    show,
}) => {
    const { page } = show;
    // Page 1: 7 steps along, then 5 up, 12 in all
    await selectPage(show, "Page 1");
    const corner = { x: START.x - 7 * S, y: START.y };
    const stop = { x: corner.x, y: corner.y - 5 * S };
    await follow(show, START, [corner, stop]);
    await expect.poll(async () => (await trailParams(show)).length).toBe(1);
    const stood = gaps(await spots(show, 1));
    expect(stood.filter((g) => Math.abs(g - 2) > 0.02)).toHaveLength(1);
    expect(Math.min(...stood)).toBeCloseTo(Math.SQRT2, 1);

    // Page 2: 10 more, straight on
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await selectPage(show, "Page 2");
    const end = { x: stop.x, y: stop.y - 10 * S };
    await follow(show, stop, [end]);
    await expect.poll(async () => (await trailParams(show)).length).toBe(2);
    const [first, second] = await trailParams(show);
    expect(first.lineUp).toBeUndefined();
    expect(second.lineUp).toHaveLength(3);
    const ended = await spots(show, 2);
    for (const g of gaps(ended)) expect(g).toBeCloseTo(2, 1);
    for (const p of ended) expect(p.x).toBeCloseTo(corner.x, 0);

    // One undo step
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await trailParams(show)).length).toBe(1);
});
