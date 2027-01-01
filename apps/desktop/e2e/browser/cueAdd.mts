/**
 * Adding a cue on a lane's row, as the scenarios do it (docs/timeline/ui.md, UI-40): counts are
 * marked on a row by a drag, the add menu opens there, and a line of it is picked.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { waitForIdle } from "./app.mjs";
import type { ValueLane } from "./cueRows.mjs";

/** A row's track: where its blocks are drawn, as wide as the whole show */
export const rowTrack = (page: Page, lane: ValueLane, rowKey: string) =>
    page.locator(`[data-testid="${lane}-lane"] [data-row-track="${rowKey}"]`);

/** The counts being marked on a row, or the ones the open add menu is for */
export const mark = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-mark`);
export const markLabel = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-mark-label`);

export const addMenu = (page: Page) => page.getByTestId("cue-add-menu");
/** The add menu's heading: who, and which counts */
export const addWho = (page: Page) => page.getByTestId("cue-add-who");
export const addRange = (page: Page) => page.getByTestId("cue-add-range");
/** The heading's timing: `data-how` is "from" (here on) or "for" (its counts, then back) */
export const addWhere = (page: Page) => page.getByTestId("cue-add-where");
export const addFilter = (page: Page) => page.getByTestId("cue-add-filter");
/** A line of the add menu: "toss", "again", or a value's key such as "rifleToss1" */
export const addLine = (page: Page, key: string) =>
    page.getByTestId(`cue-add-${key}`);
/** The add menu's lines as [key, what the line says], top to bottom */
export const addLines = (page: Page) =>
    addMenu(page)
        .getByRole("option")
        .evaluateAll((all) =>
            all.map((el) => [
                el.getAttribute("data-testid")!.replace(/^cue-add-/, ""),
                (el as HTMLElement).innerText.replace(/\s*\n\s*/g, " · "),
            ]),
        );
export const addHeadings = (page: Page) =>
    addMenu(page).getByTestId("cue-add-heading").allTextContents();

/** The + after the picked toss or spin */
export const plus = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-plus`).first();

/** How wide a count is drawn on a row's track, in px (every beat of the seeds is a count) */
export const countWidth = async (page: Page, lane: ValueLane, rowKey: string) =>
    Number(await rowTrack(page, lane, rowKey).getAttribute("data-beat-px"));

/**
 * Where a count is on screen, on a row's track: its middle, so a press there is that count.
 * The timeline is scrolled to bring the count in view.
 */
export async function countPoint(
    page: Page,
    lane: ValueLane,
    rowKey: string,
    count: number,
) {
    const track = rowTrack(page, lane, rowKey);
    const view = page.getByTestId("timeline-viewport");
    const width = await countWidth(page, lane, rowKey);
    const at = async () => {
        const box = (await track.boundingBox())!;
        return {
            x: box.x + (count + 0.5) * width,
            y: box.y + box.height / 2,
        };
    };
    let point = await at();
    const port = (await view.boundingBox())!;
    // Clear of the names' column on the left and the scroll bar on the right
    const least = port.x + 140;
    const most = port.x + port.width - 80;
    if (point.x < least || point.x > most) {
        const by = point.x - (least + most) / 2;
        await view.evaluate((v, by) => (v.scrollLeft += by), by);
        await waitForIdle(page);
        point = await at();
    }
    return point;
}

/**
 * Drags across counts `from` to `to` (both marked) on a row and lets go, so the add menu opens
 * for them. With `hold`, the pointer stays down so the outline can be read: finish with
 * `page.mouse.up()`.
 */
export async function markCounts(
    page: Page,
    lane: ValueLane,
    rowKey: string,
    range: { from: number; to: number; hold?: boolean },
) {
    const { from, to } = range;
    const start = await countPoint(page, lane, rowKey, from);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    if (to !== from) {
        const width = await countWidth(page, lane, rowKey);
        await page.mouse.move(start.x + (to - from) * width, start.y, {
            steps: 8,
        });
        await expect(mark(page, lane)).toHaveAttribute(
            "data-from",
            String(Math.min(from, to)),
        );
        await expect(mark(page, lane)).toHaveAttribute(
            "data-to",
            String(Math.max(from, to) + 1),
        );
    }
    if (range.hold) return;
    await page.mouse.up();
    await expect(addMenu(page)).toBeVisible();
}

/** Marks the counts and picks a line of the menu, then waits for the write to land */
export async function addOn(
    page: Page,
    lane: ValueLane,
    rowKey: string,
    range: { from: number; to: number },
    line: string,
) {
    await markCounts(page, lane, rowKey, range);
    await addLine(page, line).click();
    await expect(addMenu(page)).toHaveCount(0);
    await waitForIdle(page);
}

/** A press on something, held, then moved along the row by some counts */
export async function dragBy(
    page: Page,
    target: Locator,
    px: number,
    hold = false,
) {
    const box = (await target.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + px, from.y, { steps: 10 });
    if (!hold) await page.mouse.up();
}
