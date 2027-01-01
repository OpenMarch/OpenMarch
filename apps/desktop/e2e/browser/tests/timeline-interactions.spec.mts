import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { drawnMarchers, readField, waitForField } from "../app.mjs";
import { goToPage, isolate, pageBox, splitMoveIntoClip } from "../timeline.mjs";

// The timeline's interactions on the field (#202; #189 user stories 18, 20,
// 59): Escape leaving isolation (and when it doesn't, as with the shape tool
// open). The first press
// after a paused preview (story 60) is `paused-preview.spec.mts`. What #201
// already pinned (a click on a dimmed marcher selects nothing; Escape with
// nobody selected leaves isolation) is in `timeline-visuals.spec.mts`.
//
// Escape during a clip move or resize belongs to the gesture, not to
// isolation. That rule is the timeline's alone, and the demo's moves are page
// moves, which have no clip: it's pinned by `TimelineClipResize.test.tsx`
// ("while a resize or move runs, Esc belongs to it, not to isolation").
//
// The "change:" scenarios are the rules-table changes decided in #189.
//
// Selecting a move's clip parks the start flag on its start and the playhead
// on its end, where the lines are painted over the clip's resize handles: the
// selected clip's edges take a mouse's press there (#593), and the lines still
// take it everywhere else. Selecting a page parks the playhead on its flag, and
// there the page's own flag takes the press (#1468).

const desktop = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../..",
);

const isolationBar = (page: Page) => page.getByTestId("timeline-isolation-bar");

/**
 * Selects every marcher that can be selected, and waits for `count` of them
 * on the field and in the inspector: keys like B act on the app's
 * selection, which reaches the app's state a render after the field's.
 */
async function selectAll(page: Page, count: number) {
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection.length)
        .toBe(count);
    await expect(
        page.getByText(new RegExp(`^${count} Marchers$`)).first(),
    ).toBeVisible();
}

// A converted demo show: every page is a move. The move over the page box
// that starts at beat 53 has 4 of the 95 marchers; the others follow there.
test.use({
    showFile: path.join(desktop, "view3d-web/public/demos/part1-demo.dots"),
});

/** Isolates the 4-marcher move at beat 53 and selects its marchers. */
async function isolateAndSelect(page: Page) {
    await waitForField(page);
    await isolate(page, 53);
    await expect
        .poll(
            async () =>
                (await drawnMarchers(page)).filter((m) => !m.dimmed).length,
        )
        .toBe(4);
    await selectAll(page, 4);
}

test("Escape leaves isolation with marchers selected, in one press", async ({
    show,
}) => {
    const { page } = show;
    await isolateAndSelect(page);
    await page.keyboard.press("Escape");
    await expect(isolationBar(page)).toBeHidden();
    await expect
        .poll(async () => (await drawnMarchers(page)).some((m) => m.dimmed))
        .toBe(false);
});

test("Escape in isolation with the shape tool open only closes the tool", async ({
    show,
}) => {
    const { page } = show;
    await isolateAndSelect(page);
    await page.keyboard.press("b");
    await expect(page.getByTestId("shape-tool-hint")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-tool-hint")).toBeHidden();
    await page.waitForTimeout(300);
    await expect(isolationBar(page)).toBeVisible();
    // The tool keeps the selection; the next Escape leaves
    expect((await readField(page)).selection).toHaveLength(4);
    await page.keyboard.press("Escape");
    await expect(isolationBar(page)).toBeHidden();
});

test("Escape in isolation with a dialog open only closes the dialog", async ({
    show,
}) => {
    const { page } = show;
    await isolateAndSelect(page);
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(300);
    await expect(isolationBar(page)).toBeVisible();
});

const playheadLine = (page: Page) => page.getByTestId("timeline-playhead");
const playheadAt = (page: Page) =>
    playheadLine(page).getAttribute("aria-label");
const centerX = async (page: Page) => {
    const box = (await playheadLine(page).boundingBox())!;
    return box.x + box.width / 2;
};
/** The start flag's line, by its pennant (drawn from the line's left pixel) */
const startFlagX = async (page: Page) =>
    (await page.getByTestId("timeline-start-pennant").boundingBox())!.x + 1;
/** Just above the clip rows, where the lines run on and no clip is under them */
const aboveClips = async (page: Page) => {
    const header = (await page
        .getByTestId("timeline-pinned-header")
        .boundingBox())!;
    return header.y + header.height - 4;
};

/** Presses at (`x`, `y`) and drags `dx` across, still holding the button */
async function pressAndDrag(page: Page, x: number, y: number, dx: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 6 });
}

/** Splits a move into a clip, zoomed in so it's wide and its handles are 6 px, and selects it */
async function selectedClip(show: Show) {
    const { page } = show;
    await waitForField(page);
    await goToPage(page, 53);
    const clip = await splitMoveIntoClip(show, 53);
    const view = (await page.getByTestId("timeline-viewport").boundingBox())!;
    await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
    await page.keyboard.down("Control");
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect
        .poll(async () => (await pageBox(page, 53).boundingBox())!.width)
        .toBeGreaterThan(160);
    await clip.evaluate((el) =>
        el.scrollIntoView({ block: "nearest", inline: "center" }),
    );
    await page.waitForTimeout(200);
    await clip.click();
    await expect(clip).toHaveAttribute("data-selected", "true");
    const box = (await clip.boundingBox())!;
    return { clip, box, y: box.y + box.height / 2 };
}

test.describe("the selected clip's edges under the start flag and the playhead (#593)", () => {
    test.use({
        appSettings: { optOutAnalytics: true, editorMode: "expert" },
        initScript: "localStorage.setItem('openmarch:inputMode', 'mouse');",
    });

    test("a drag on the end resizes the move; the line is still dragged off the clip's row", async ({
        show,
    }) => {
        const { page } = show;
        const { clip, box, y } = await selectedClip(show);
        const end = box.x + box.width;
        // Selecting it parked the playhead on its end, over the end handle
        expect(Math.abs((await centerX(page)) - end)).toBeLessThan(2);
        const playhead = await playheadAt(page);
        await pressAndDrag(page, end - 2, y, 40);
        await expect(
            page.getByTestId("timeline-clip-resize-tag"),
        ).toBeVisible();
        expect(await playheadAt(page), "the playhead stayed").toBe(playhead);
        await page.mouse.up();
        await expect(page.getByTestId("timeline-clip-resize-tag")).toBeHidden();
        await expect
            .poll(async () => (await clip.boundingBox())!.width)
            .toBeGreaterThan(box.width + 20);
        await expect(clip).toHaveAttribute("data-selected", "true");
        // The playhead followed the new end. Above the clip rows, at that count, its line drags it
        await expect
            .poll(async () => {
                const now = (await clip.boundingBox())!;
                return Math.abs((await centerX(page)) - (now.x + now.width));
            })
            .toBeLessThan(2);
        const moved = await playheadAt(page);
        const above = await aboveClips(page);
        const line = await centerX(page);
        await pressAndDrag(page, line, above, 60);
        await page.mouse.up();
        await expect.poll(() => playheadAt(page)).not.toBe(moved);
        await expect(page.getByTestId("timeline-clip-resize-tag")).toBeHidden();
    });

    test("a drag on the start resizes the move; the start flag is still dragged off the clip's row", async ({
        show,
    }) => {
        const { page } = show;
        const { clip, box, y } = await selectedClip(show);
        // Selecting it parked the start flag on its start, over the start handle
        const flag = await startFlagX(page);
        expect(Math.abs(flag - box.x)).toBeLessThan(2);
        const playhead = await playheadAt(page);
        await pressAndDrag(page, box.x + 2, y, 40);
        await expect(
            page.getByTestId("timeline-clip-resize-tag"),
        ).toBeVisible();
        expect(await startFlagX(page), "the start flag stayed").toBeCloseTo(
            flag,
            0,
        );
        expect(await playheadAt(page), "the playhead stayed").toBe(playhead);
        await page.mouse.up();
        await expect(page.getByTestId("timeline-clip-resize-tag")).toBeHidden();
        await expect
            .poll(async () => (await clip.boundingBox())!.x)
            .toBeGreaterThan(box.x + 20);
        await expect(clip).toHaveAttribute("data-selected", "true");
        // The start flag followed the new start. Above the clip rows, at that count, its line drags it
        await expect
            .poll(async () =>
                Math.abs(
                    (await startFlagX(page)) - (await clip.boundingBox())!.x,
                ),
            )
            .toBeLessThan(2);
        const moved = await startFlagX(page);
        const above = await aboveClips(page);
        await pressAndDrag(page, moved, above, -60);
        await page.mouse.up();
        await expect
            .poll(async () => Math.abs((await startFlagX(page)) - moved))
            .toBeGreaterThan(30);
        await expect(page.getByTestId("timeline-clip-resize-tag")).toBeHidden();
    });
});

/** The counts a page's flag says its page has */
const countsOf = async (page: Page, index: number) =>
    Number(
        /after (\d+) counts/.exec(
            (await page
                .getByTestId("timeline-page-flag-grip")
                .nth(index)
                .getAttribute("aria-label"))!,
        )![1],
    );

for (const editorMode of ["basic", "expert"] as const)
    test.describe(`the selected page's flag under the playhead, in ${editorMode} (#1468)`, () => {
        test.use({
            appSettings: { optOutAnalytics: true, editorMode },
            initScript: "localStorage.setItem('openmarch:inputMode', 'mouse');",
        });

        test("a drag there gives the page counts; off the page row the line still drags the playhead", async ({
            show,
        }) => {
            const { page } = show;
            await waitForField(page);
            await goToPage(page, 53);
            const grips = page.getByTestId("timeline-page-flag-grip");
            // Selecting the page parked the playhead on its flag
            const line = await centerX(page);
            const index = await grips.evaluateAll(
                (all, x) =>
                    all.findIndex((g) => {
                        const at = g.getBoundingClientRect();
                        return Math.abs(at.x + at.width / 2 - x) < 2;
                    }),
                line,
            );
            expect(index).toBeGreaterThanOrEqual(0);
            const before = [
                await countsOf(page, index),
                await countsOf(page, index + 1),
            ];
            const row = (await grips.nth(index).boundingBox())!;
            const y = row.y + row.height / 2;
            const playhead = await playheadAt(page);
            const perCount =
                (await pageBox(page, 53).boundingBox())!.width / before[0]!;

            // A click there changes nothing
            await page.mouse.click(line + 1, y);
            await page.waitForTimeout(300);
            expect(await playheadAt(page)).toBe(playhead);
            // Nor does it leave the arrow keys on the flag
            await page.keyboard.press("ArrowLeft");
            await page.waitForTimeout(300);
            expect(await countsOf(page, index)).toBe(before[0]);

            // Esc during a drag puts the flag back, and letting go writes nothing
            const readout = page.getByTestId("timeline-page-flag-readout");
            await pressAndDrag(page, line, y, -2 * perCount);
            await expect(readout).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(readout).toBeHidden();
            await page.mouse.up();
            await page.waitForTimeout(500);
            expect(await countsOf(page, index)).toBe(before[0]);
            expect(await playheadAt(page)).toBe(playhead);

            // Two counts earlier (Alt: on any count), so it fits whatever the next page's length
            await page.keyboard.down("Alt");
            await pressAndDrag(page, line, y, -2 * perCount);
            await expect(
                page.getByTestId("timeline-page-flag-readout"),
            ).toBeVisible();
            expect(await playheadAt(page), "the playhead stayed").toBe(
                playhead,
            );
            await page.mouse.up();
            await page.keyboard.up("Alt");
            await expect
                .poll(async () => [
                    await countsOf(page, index),
                    await countsOf(page, index + 1),
                ])
                .toEqual([before[0]! - 2, before[1]! + 2]);

            // The playhead went with the flag, so it can be dragged on from there
            await expect
                .poll(async () =>
                    Math.abs((await centerX(page)) - (line - 2 * perCount)),
                )
                .toBeLessThan(2);
            const moved = await playheadAt(page);
            await pressAndDrag(
                page,
                await centerX(page),
                await aboveClips(page),
                -3 * perCount,
            );
            await page.mouse.up();
            await expect.poll(() => playheadAt(page)).not.toBe(moved);
            expect(await countsOf(page, index)).toBe(before[0]! - 2);
        });
    });
