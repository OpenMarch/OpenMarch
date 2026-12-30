/**
 * Selected marchers in the 3D View: while the show is paused they get a
 * diamond and an outline, which leave when they're deselected and while the
 * show plays. Compares pictures of the window, so it covers what is drawn.
 */
import { test } from "../fixtures.mjs";
import { expect, type Page } from "playwright/test";
import { seedShowSql, type SeedPosition } from "../browser/seed.mjs";
import { selectTimelinePage } from "../utils/timeline.mjs";

/** One marcher, standing still through the whole show. */
const STILL: SeedPosition[] = [[1, 960, 600]];

test.use({
    seedSql: seedShowSql({
        beats: 40,
        measureStarts: Array.from({ length: 10 }, (_, i) => i * 4 + 1),
        pageStarts: [1, 17],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [STILL, STILL, STILL],
    }),
});

interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** How many pixels differ clearly between two pictures, and the box around them. */
async function difference(page: Page, a: Buffer, b: Buffer, within?: Rect) {
    return page.evaluate(
        async ({ pictures, within }) => {
            const [p, q] = await Promise.all(
                pictures.map(async (base64) => {
                    const bytes = Uint8Array.from(atob(base64), (c) =>
                        c.charCodeAt(0),
                    );
                    const bitmap = await createImageBitmap(new Blob([bytes]));
                    const canvas = new OffscreenCanvas(
                        bitmap.width,
                        bitmap.height,
                    );
                    const context = canvas.getContext("2d")!;
                    context.drawImage(bitmap, 0, 0);
                    return context.getImageData(
                        0,
                        0,
                        bitmap.width,
                        bitmap.height,
                    );
                }),
            );
            const area = within ?? {
                x: 0,
                y: 0,
                width: p.width,
                height: p.height,
            };
            let count = 0;
            let [left, top, right, bottom] = [p.width, p.height, 0, 0];
            for (let y = area.y; y < area.y + area.height; y++)
                for (let x = area.x; x < area.x + area.width; x++) {
                    const at = (y * p.width + x) * 4;
                    const off = [0, 1, 2].some(
                        (c) => Math.abs(p.data[at + c] - q.data[at + c]) > 40,
                    );
                    if (!off) continue;
                    count++;
                    left = Math.min(left, x);
                    top = Math.min(top, y);
                    right = Math.max(right, x + 1);
                    bottom = Math.max(bottom, y + 1);
                }
            const box = {
                x: left,
                y: top,
                width: right - left,
                height: bottom - top,
            };
            return { count, box };
        },
        { pictures: [a, b].map((x) => x.toString("base64")), within },
    );
}

test("3D View marks selected marchers while paused", async ({
    electronApp,
}) => {
    test.setTimeout(240_000);
    const { app, page: editor } = electronApp;
    await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setBounds({
            x: 0,
            y: 0,
            width: 1600,
            height: 1000,
        });
    });
    await expect(editor.getByTestId("timeline-page-ruler")).toBeVisible({
        timeout: 20_000,
    });
    await selectTimelinePage(editor, "1");

    const opened = app.waitForEvent("window");
    await editor.getByTestId("open-view3d").click();
    const view3d = await opened;
    const readout = view3d.getByTestId("view3d-sync-readout");
    await expect(readout).toBeVisible({ timeout: 20_000 });
    const webgl = await view3d.evaluate(
        () => !!document.createElement("canvas").getContext("webgl2"),
    );
    test.skip(!webgl, "No WebGL: the window shows a message, not the scene");
    await expect(view3d.getByTestId("view3d-scene")).toHaveAttribute(
        "data-scene-settled",
        "true",
        { timeout: 60_000 },
    );

    const picture = () => view3d.locator("canvas").first().screenshot();
    /** The picture once two in a row agree: a paused scene draws nothing new. */
    const settled = async () => {
        let last = await picture();
        await expect(async () => {
            await view3d.waitForTimeout(500);
            const next = await picture();
            const { count } = await difference(editor, last, next);
            last = next;
            expect(count).toBe(0);
        }).toPass({ timeout: 60_000 });
        return last;
    };
    const selected = () =>
        editor.evaluate(() => window.fieldTest!.selection().length);

    // Selected: a diamond, an outline and the ring
    await editor.keyboard.press("Escape");
    await expect.poll(selected).toBe(0);
    const plain = await settled();
    const { x, y } = await editor.evaluate(
        () => window.fieldTest!.marchers()[0].screen,
    );
    await editor.mouse.click(x, y);
    await expect.poll(selected).toBe(1);
    const marked = await settled();
    const mark = await difference(editor, plain, marked);
    expect(mark.count).toBeGreaterThan(100);
    // Taller than wide: a person with a diamond over them, not only a ring
    expect(mark.box.height).toBeGreaterThan(mark.box.width);

    // Between the diamond and the ring there is only the outline
    const body = {
        ...mark.box,
        y: Math.floor(mark.box.y + mark.box.height * 0.45),
        height: Math.floor(mark.box.height * 0.35),
    };
    const outline = await difference(editor, plain, marked, body);
    expect(outline.count).toBeGreaterThan(20);

    // Turned off in 3D View settings: only the ring, until it's back on
    const highlight = view3d.getByTestId("view3d-highlight-selected");
    const setHighlight = async (on: boolean) => {
        await view3d.getByTestId("view3d-settings-button").click();
        await view3d.getByTestId("view3d-settings-tab-preferences").click();
        await expect(highlight).toBeChecked({ checked: !on });
        await highlight.click();
        await expect(highlight).toBeChecked({ checked: on });
        await view3d.getByTestId("view3d-settings-button").click();
        await expect(highlight).toBeHidden();
        // off the button, so it looks as it did before
        await view3d.mouse.move(300, 300);
        return settled();
    };
    const aboveFeet = {
        ...mark.box,
        height: Math.floor(mark.box.height * 0.8),
    };
    const ringOnly = await setHighlight(false);
    expect((await difference(editor, plain, ringOnly, aboveFeet)).count).toBe(
        0,
    );
    expect(
        (await difference(editor, plain, ringOnly, mark.box)).count,
    ).toBeGreaterThan(0);
    const backOn = await setHighlight(true);
    expect((await difference(editor, marked, backOn, mark.box)).count).toBe(0);

    // Playing: the diamond's part of the picture is as it was with nobody selected
    const diamond = { ...mark.box, height: Math.floor(mark.box.height / 4) };
    const paused = await difference(editor, plain, marked, diamond);
    expect(paused.count).toBeGreaterThan(20);
    await editor.getByTestId("timeline-play").click();
    await expect(readout).toHaveAttribute("data-playing", "true");
    await expect(async () => {
        const { count } = await difference(
            editor,
            plain,
            await picture(),
            diamond,
        );
        expect(count).toBeLessThan(paused.count / 10);
    }).toPass({ timeout: 10_000 });
    await editor.getByTestId("timeline-play").click();
    await expect(readout).toHaveAttribute("data-playing", "false");

    // Deselected: nothing of it stays behind
    await selectTimelinePage(editor, "1");
    await editor.keyboard.press("Escape");
    await expect.poll(selected).toBe(0);
    expect((await difference(editor, plain, await settled())).count).toBe(0);
});
