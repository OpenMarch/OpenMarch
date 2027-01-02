import type { Locator, Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { goTo, tap } from "../app.mjs";
import { isolate, pageBox } from "../timeline.mjs";
import { seedShowSql } from "../seed.mjs";

// The timeline's + after the last page (#1315): always on screen while the show can be edited,
// one click adds a page as long as the last one, and it never covers a page's box or flag.

/** Pages 1 to 6 of 8 counts, then page 7 of 12 counts, in 4/4; counts are stored to beat 100 */
const seedSql = seedShowSql({
    beats: 100,
    measureStarts: Array.from({ length: 25 }, (_, i) => i * 4 + 1),
    pageStarts: [1, 9, 17, 25, 33, 41, 49],
    lastPageCounts: 12,
});
test.use({ seedSql });

const plus = (page: Page) => page.getByTestId("timeline-add-page-after-last");
const viewport = (page: Page) => page.getByTestId("timeline-viewport");

/** Every page's start and the last page's counts, as stored */
const stored = async (show: Show) => {
    const starts = await show.query<{ start: number }>(
        `SELECT beats.position AS start
           FROM pages INNER JOIN beats ON beats.id = pages.start_beat
          ORDER BY beats.position`,
    );
    const [utility] = await show.query<{ counts: number }>(
        "SELECT last_page_counts AS counts FROM utility",
    );
    return { starts: starts.map((r) => r.start), counts: utility!.counts };
};
const BEFORE = [0, 1, 9, 17, 25, 33, 41, 49];

const rectOf = async (locator: Locator) => (await locator.boundingBox())!;

/** The whole button is inside the timeline's visible part, and takes the press at its center */
async function expectOnScreen(page: Page) {
    await expect(plus(page)).toBeVisible();
    const [button, view] = [
        await rectOf(plus(page)),
        await rectOf(viewport(page)),
    ];
    expect(button.x).toBeGreaterThanOrEqual(view.x - 0.5);
    expect(button.x + button.width).toBeLessThanOrEqual(
        view.x + view.width + 0.5,
    );
    expect(button.y + button.height).toBeLessThanOrEqual(view.y + view.height);
    expect(
        await plus(page).evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
                r.x + r.width / 2,
                r.y + r.height / 2,
            );
            return el.contains(hit);
        }),
    ).toBe(true);
}

/** No page's box, whose label and flag are in it, is under the button */
async function expectCoversNoPage(page: Page) {
    const overlaps = await plus(page).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return [
            ...document.querySelectorAll(
                "[data-timeline-range-page], [data-testid=timeline-page-flag-grip]",
            ),
        ].filter((box) => {
            const r = box.getBoundingClientRect();
            return (
                r.left < b.right - 0.5 &&
                b.left < r.right - 0.5 &&
                r.top < b.bottom - 0.5 &&
                b.top < r.bottom - 0.5
            );
        }).length;
    });
    expect(overlaps).toBe(0);
}

/** Zooms in about the timeline's left end, so the last page is far off screen, and scrolls */
async function zoomInAt(page: Page, scrollLeft: number) {
    const view = await rectOf(viewport(page));
    await page.mouse.move(view.x + 40, view.y + 30);
    await page.keyboard.down("Control");
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect
        .poll(() => viewport(page).evaluate((el) => el.scrollWidth))
        .toBeGreaterThan(view.width * 2);
    await viewport(page).evaluate((el, left) => {
        el.style.scrollBehavior = "auto";
        el.scrollLeft = left;
    }, scrollLeft);
}

for (const editorMode of ["basic", "expert"])
    test.describe(editorMode, () => {
        test.use({ appSettings: { optOutAnalytics: true, editorMode } });

        test("one click adds a page as long as the last, selected, as one undo step", async ({
            show,
        }) => {
            const { page } = show;
            await expectOnScreen(page);
            await expectCoversNoPage(page);
            await expect(plus(page)).toHaveAttribute("data-place", "row");
            await plus(page).click();
            await expect
                .poll(() => stored(show))
                .toEqual({ starts: [...BEFORE, 61], counts: 12 });
            await expect(
                page.getByRole("heading", { name: "Page 8" }),
            ).toBeVisible();
            await expect(pageBox(page, 60)).toBeInViewport();
            await expectOnScreen(page);
            await page.keyboard.press("ControlOrMeta+z");
            await expect
                .poll(() => stored(show))
                .toEqual({ starts: BEFORE, counts: 12 });
        });

        test("it stays on screen, off the pages, when the last page isn't", async ({
            show,
        }) => {
            const { page } = show;
            await expectOnScreen(page);
            await zoomInAt(page, 0);
            await expect(plus(page)).toHaveAttribute("data-place", "edge");
            await expectOnScreen(page);
            await expectCoversNoPage(page);
            await plus(page).click();
            await expect
                .poll(async () => (await stored(show)).starts)
                .toEqual([...BEFORE, 61]);
            // The view goes to the new page
            await expect(pageBox(page, 60)).toBeInViewport();
            await expectOnScreen(page);
            await expectCoversNoPage(page);
        });
    });

// The Lanes button is in the timeline's bottom-left corner, over the +'s row in Basic's short pane
for (const editorMode of ["basic", "expert"])
    for (const touchScreen of [false, true])
        test.describe(`${editorMode}, ${touchScreen ? "touch" : "mouse"}`, () => {
            test.use({
                appSettings: { optOutAnalytics: true, editorMode },
                touchScreen,
                initScript: touchScreen
                    ? "localStorage.setItem('openmarch:inputMode', 'touch');"
                    : null,
            });
            test("past the end of the pages it's on screen, clear of Lanes", async ({
                show,
            }) => {
                const { page } = show;
                await expectOnScreen(page);
                await zoomInAt(page, 1e6);
                await expect(
                    page.getByTestId("timeline-lanes-button"),
                ).toBeVisible();
                await expect(plus(page)).toHaveAttribute("data-place", "edge");
                await expectOnScreen(page);
                await expectCoversNoPage(page);
                const box = await rectOf(plus(page));
                const at = {
                    x: box.x + box.width / 2,
                    y: box.y + box.height / 2,
                };
                if (touchScreen) await tap(page, at);
                else await page.mouse.click(at.x, at.y);
                await expect
                    .poll(async () => (await stored(show)).starts)
                    .toEqual([...BEFORE, 61]);
            });
        });

test("in a narrow window it is still there", async ({ show }) => {
    const { page } = show;
    await page.setViewportSize({ width: 900, height: 700 });
    await expectOnScreen(page);
    await expectCoversNoPage(page);
    await zoomInAt(page, 0);
    await expectOnScreen(page);
    await expectCoversNoPage(page);
});

test("the keyboard adds pages one after another, and a double-click adds one", async ({
    show,
}) => {
    const { page } = show;
    const button = page.getByRole("button", {
        name: "Add a page of 12 counts after the last page",
    });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Page 8" })).toBeVisible();
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Page 9" })).toBeVisible();
    await button.dblclick({ delay: 60 });
    await expect(page.getByRole("heading", { name: "Page 10" })).toBeVisible();
    await page.waitForTimeout(500);
    expect((await stored(show)).starts).toEqual([...BEFORE, 61, 73, 85]);
    // A click of its own adds another
    await button.click();
    await expect(page.getByRole("heading", { name: "Page 11" })).toBeVisible();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
});

test("clicks 400 ms apart add a page each, though they count as one multi-click", async ({
    show,
}) => {
    const { page } = show;
    await expect(plus(page)).toBeVisible();
    // The OS counts clicks this close together: the second has detail 2, the third 3
    for (const clickCount of [1, 2, 3]) {
        const { x, y, width, height } = await rectOf(plus(page));
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.down({ clickCount });
        await page.mouse.up({ clickCount });
        await page.waitForTimeout(400);
    }
    await expect
        .poll(async () => (await stored(show)).starts)
        .toEqual([...BEFORE, 61, 73, 85]);
});

test("a held Enter adds one page", async ({ show }) => {
    const { page } = show;
    await plus(page).focus();
    // The first is the press; the others come as the key repeats
    for (let i = 0; i < 20; i++) {
        await page.keyboard.down("Enter");
        await page.waitForTimeout(40);
    }
    await page.keyboard.up("Enter");
    await page.waitForTimeout(300);
    expect((await stored(show)).starts).toEqual([...BEFORE, 61]);
});

test("fast key presses are never refused", async ({ show }) => {
    const { page } = show;
    await plus(page).focus();
    for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(i % 12);
    }
    await page.waitForTimeout(500);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    // Not stuck: the next press still adds one
    const before = (await stored(show)).starts.length;
    expect(before).toBeGreaterThan(BEFORE.length);
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await stored(show)).starts.length)
        .toBe(before + 1);
});

test("the playhead's + Add N-Count Page takes its place while on screen", async ({
    show,
}) => {
    const { page } = show;
    const pill = page.getByTestId("timeline-append-at-playhead");
    await expect(plus(page)).toBeVisible();
    // Off the fitted view's right edge: the Playhead chip there doesn't cover the +
    await goTo(page, "m18");
    const chip = page.getByTestId("timeline-playhead-chip");
    await expect(chip).toBeVisible();
    await expectOnScreen(page);
    await expectCoversNoPage(page);
    await chip.click();
    await expect(pill).toBeInViewport();
    await expect(plus(page)).toHaveCount(0);
    // The playhead scrolled off: the pill went with it, so the + is back
    await zoomInAt(page, 0);
    await expect(pill).not.toBeInViewport();
    await expectOnScreen(page);
});

test("while playing it's greyed out and says why", async ({ show }) => {
    const { page } = show;
    await expect(plus(page)).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(plus(page)).toHaveAttribute("aria-disabled", "true");
    await expect(plus(page)).toHaveAccessibleDescription(
        "Pause to add a page.",
    );
    await plus(page).click({ force: true });
    await page.keyboard.press("Space");
    await expect(plus(page)).not.toHaveAttribute("aria-disabled", "true");
    expect((await stored(show)).starts).toEqual(BEFORE);
});

test("Edit music has no +", async ({ show }) => {
    const { page } = show;
    await expect(plus(page)).toBeVisible();
    // The touch layout has no Edit music button in the bar; its key works in both
    await page.keyboard.press("Shift+T");
    await expect(plus(page)).toHaveCount(0);
    await page.keyboard.press("Shift+T");
    await expect(plus(page)).toBeVisible();
});

test.describe("a show with only home", () => {
    test.use({
        seedSql: seedShowSql({ beats: 48, pageStarts: [] }),
    });
    test("adds a page of the default length", async ({ show }) => {
        const { page } = show;
        await plus(page).click();
        await expect
            .poll(() => stored(show))
            .toEqual({ starts: [0, 1], counts: 16 });
    });
});

test.describe("with a move isolated", () => {
    test.use({
        appSettings: { optOutAnalytics: true, editorMode: "expert" },
        seedSql: seedShowSql({
            beats: 32,
            pageStarts: [1, 9],
            marchers: [{ id: 1, section: "Baritone", prefix: "B", order: 1 }],
            positions: [[[1, 400, 400]], [[1, 500, 400]], [[1, 600, 400]]],
        }),
    });
    test("it's greyed out and says why", async ({ show }) => {
        const { page } = show;
        await isolate(page, 0);
        await expect(plus(page)).toHaveAccessibleDescription(
            "Exit isolation to add a page.",
        );
    });
});

test.describe("touch", () => {
    test.use({
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
    });
    for (const width of [744, 1024])
        test(`a finger's tap adds a page, in the row and at the edge, ${width} px wide`, async ({
            show,
        }) => {
            const { page } = show;
            await page.setViewportSize({ width, height: 900 });
            const tapPlus = async () => {
                await expectOnScreen(page);
                const box = await rectOf(plus(page));
                expect(box.width).toBeGreaterThanOrEqual(44);
                expect(box.height).toBeGreaterThanOrEqual(44);
                await tap(page, {
                    x: box.x + box.width / 2,
                    y: box.y + box.height / 2,
                });
            };
            await expect(plus(page)).toHaveAttribute("data-place", "row");
            await tapPlus();
            await expect
                .poll(async () => (await stored(show)).starts)
                .toEqual([...BEFORE, 61]);
            await zoomInAt(page, 0);
            await expect(plus(page)).toHaveAttribute("data-place", "edge");
            await tapPlus();
            await expect
                .poll(async () => (await stored(show)).starts)
                .toEqual([...BEFORE, 61, 73]);
        });
});
