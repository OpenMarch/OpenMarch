import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    clickMarcher,
    dragMarcher,
    expectCanvasMatchesShow,
    selectedDrillNumbers,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql } from "../seed.mjs";
import { goToPage, pageBox, settled } from "../timeline.mjs";

// Fork #1547: undo and redo go to the page they changed and select its marchers, but only
// once the show has been read again. Something the user does in that moment (a click on a
// page or a marcher, Escape) wins: the undo's page and selection don't replace it.

test.use({
    seedSql: seedShowSql({
        beats: 32,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
        pageStarts: [1, 9, 17, 25],
        marchers: [1, 2, 3, 4].map((id) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [300, 340, 380, 420, 460].map((y) =>
            [1, 2, 3, 4].map(
                (id) => [id, 300 + id * 100, y] as [number, number, number],
            ),
        ),
    }),
});

const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");
const redo = (page: Page) => page.keyboard.press("ControlOrMeta+Shift+z");

/** The start of the page box that is pressed, once the app has stopped working. */
async function landed(page: Page) {
    await waitForIdle(page, 400);
    await settled(page);
    return page
        .locator('[data-timeline-range-page][aria-pressed="true"]')
        .first()
        .getAttribute("data-timeline-range-start");
}

test("a click or Escape right after undo or redo wins over where it goes", async ({
    show,
}) => {
    // Ten steps, each waiting for the app to settle
    test.setTimeout(90_000);
    const { page } = show;
    await expectCanvasMatchesShow(show);
    // One edit on the page at count 8
    await goToPage(page, 8);
    await dragMarcher(page, "T1", { x: 30, y: 20 });
    await waitForIdle(page);
    await goToPage(page, 16);
    await page.keyboard.press("Escape");

    // Undo, then click another page's box at once: that page stays
    await undo(page);
    await pageBox(page, 0).click();
    expect(await landed(page)).toBe("0");

    // Redo, then click another page's box at once
    await redo(page);
    await pageBox(page, 24).click();
    expect(await landed(page)).toBe("24");

    // Undo, then click a marcher at once: the page and that marcher stay
    await goToPage(page, 16);
    await page.keyboard.press("Escape");
    await undo(page);
    await clickMarcher(page, "T4");
    expect(await landed(page)).toBe("16");
    expect(await selectedDrillNumbers(page)).toEqual(["T4"]);

    // Redo, then Escape at once: nothing selected, the page stays
    await redo(page);
    await page.keyboard.press("Escape");
    expect(await landed(page)).toBe("16");
    expect(await selectedDrillNumbers(page)).toEqual([]);

    // Undo, then Escape at once with nothing selected: still nothing selected, the page stays
    await undo(page);
    await page.keyboard.press("Escape");
    expect(await landed(page)).toBe("16");
    expect(await selectedDrillNumbers(page)).toEqual([]);

    // Left alone, redo still goes to the page it changed and selects the marcher
    await redo(page);
    expect(await landed(page)).toBe("8");
    expect(await selectedDrillNumbers(page)).toEqual(["T1"]);
});
