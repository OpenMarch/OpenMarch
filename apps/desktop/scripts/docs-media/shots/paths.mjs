// The Paths chapter (guides/paths/*). Every shot uses the demo's flags F1–F8: at Page 2's set
// they stand in a straight line (F1 at the left end, F8 at the right), and on Page 3 they move.
// The field is zoomed in on that line before anything else, so the dots are big enough to read.
//
// The demo show's page boxes, by page id (data-timeline-range-page): 10 = Page 2, 11 = Page 3.
// The pen and the order sweep time their presses (a double-click), so clips that draw go back to
// real time first (`film.release()`); their drags are still filmed one even step per frame.
import { ensureSelected } from "../select.mjs";

const FLAGS = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"];

/** Hides toasts and closes the low-quality field notice, so nothing sits over the picture. */
async function tidy(page) {
    await page
        .getByRole("button", { name: "Got it" })
        .click({ timeout: 1500 })
        .catch(() => {});
    await page
        .locator("[data-sonner-toast]")
        .evaluateAll((els) =>
            els.forEach((e) => (e.style.visibility = "hidden")),
        )
        .catch(() => {});
}

/** Selects a page by clicking near the start of its box (the playhead sits on its end). */
async function selectPage(page, id) {
    await page
        .locator(`[data-timeline-range-page="${id}"]`)
        .first()
        .click({ position: { x: 8, y: 13 } });
    await page.waitForTimeout(1200);
}

/** The flags' screen points now, F1 first. */
async function flags(page) {
    const all = await page.evaluate(() =>
        window.fieldTest
            .marchers()
            .map((m) => ({ label: m.label, x: m.screen.x, y: m.screen.y })),
    );
    return FLAGS.map((l) => all.find((m) => m.label === l));
}

/** Zooms the field by `factor` about `at` (Ctrl + wheel), off camera. */
async function zoomAt(page, at, factor) {
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down("Control");
    // 0.99 per half unit of deltaY (view.ts)
    const total = (2 * Math.log(factor)) / Math.log(0.99);
    for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, total / 10);
        await page.waitForTimeout(30);
    }
    await page.keyboard.up("Control");
    await page.waitForTimeout(500);
}

/** Selects the flags where they stand now: a click on the first, Shift-clicks on the rest. */
async function selectFlags(page) {
    const ms = await flags(page);
    await page.mouse.click(ms[0].x, ms[0].y);
    await page.keyboard.down("Shift");
    for (const m of ms.slice(1)) await page.mouse.click(m.x, m.y);
    await page.keyboard.up("Shift");
    await ensureSelected(page, FLAGS);
    await page.waitForTimeout(400);
}

/**
 * The common start: the field zoomed in on the flags' line at Page 2's set, then `pageId`
 * selected, the flags selected and the Paths tab open. The zoom is about a point `below` the
 * line, so the line rises and leaves room above it for a trail. Returns the line at Page 2's set (F1
 * first) and one step between flags, in screen points.
 */
async function start(page, pageId = 11, zoom = 1.7, below = 150) {
    await tidy(page);
    await selectPage(page, 10);
    const before = await flags(page);
    await zoomAt(
        page,
        {
            x: (before[0].x + before[7].x) / 2 + 80,
            y: before[0].y + below,
        },
        zoom,
    );
    const line = await flags(page);
    if (pageId !== 10) await selectPage(page, pageId);
    await page.getByRole("tab", { name: "Paths" }).click();
    await page.waitForTimeout(400);
    await selectFlags(page);
    await tidy(page);
    // The field's zoom control isn't part of any shot
    await page.evaluate(() => {
        const slider = document.querySelector(
            '[data-testid="canvas-zoom-slider"]',
        );
        const wrapper = slider?.closest("div")?.parentElement;
        if (wrapper) wrapper.style.visibility = "hidden";
    });
    await page.mouse.move(800, 990);
    await page.waitForTimeout(600);
    const gap = (line[7].x - line[0].x) / 7;
    return { line, gap };
}

/** A box from its corners, kept inside the 1600 × 1000 window. */
function boxOf(x0, y0, x1, y1) {
    const x = Math.max(0, Math.floor(x0));
    const y = Math.max(0, Math.floor(y0));
    return {
        x,
        y,
        width: Math.min(1600, Math.ceil(x1)) - x,
        height: Math.min(1000, Math.ceil(y1)) - y,
    };
}

/** Keys held together for `seconds`, filmed (the overlay draws them). */
async function filmKeys(page, film, keys, seconds = 0.6) {
    for (const k of keys) await page.keyboard.down(k);
    await film.hold(seconds);
    for (const k of [...keys].reverse()) await page.keyboard.up(k);
}

/** A press and release on `at`, filmed, with a short hold after. */
async function filmClick(page, film, at, dbl = false) {
    if (dbl) await page.mouse.dblclick(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(250);
    await film.hold(0.3);
}

/** Places the flags in a straight line from `a` to `b` on the page selected, off camera. */
async function placeLine(page, a, b) {
    await page.getByRole("tab", { name: "Shapes" }).click();
    await page.waitForTimeout(400);
    await page.keyboard.press("KeyL");
    await page.waitForTimeout(400);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
        await page.mouse.move(
            a.x + ((b.x - a.x) * i) / 20,
            a.y + ((b.y - a.y) * i) / 20,
        );
        await page.waitForTimeout(20);
    }
    await page.mouse.up();
    await page.waitForTimeout(800);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    await page.getByRole("tab", { name: "Paths" }).click();
    await page.waitForTimeout(400);
    await ensureSelected(page, FLAGS);
}

/** Where the Follow clip's trail goes: up out of F8's end, then a corner and on to the right */
const trailOf = (line, gap) => {
    const s = line[7];
    return [
        s,
        { x: s.x + 3 * gap, y: s.y - 6 * gap },
        { x: s.x + 9 * gap, y: s.y - 6 * gap },
    ];
};

const shots = [
    {
        id: "paths-toolbar",
        kind: "still",
        // The toolbar's Paths tab with a line selected: Path, Follow, Set order, Reverse and Clear
        async setup({ page, around, union }) {
            await start(page);
            const tab = await around(
                page.getByRole("tab", { name: "Paths" }),
                6,
            );
            const tools = await around(
                page.getByTestId("toolbar-path-pen"),
                10,
            );
            const clear = await around(
                page.getByTestId("toolbar-clear-order"),
                12,
            );
            return { box: union(tab, tools, clear) };
        },
    },
    {
        id: "paths-follow-trail",
        kind: "clip",
        // Page 3, F1–F8 selected: Shift+L, the ends pulse, a trail dragged up out of F8's end, a
        // corner clicked, a double-click past it to finish; the line follows F8 along it
        async setup({ page }) {
            const { line, gap } = await start(page);
            this.trail = trailOf(line, gap);
            const [s, , c] = this.trail;
            return {
                box: boxOf(
                    line[0].x - 3 * gap,
                    c.y - 3 * gap,
                    c.x + 4 * gap,
                    s.y + 4.5 * gap,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const [s, a, c] = this.trail;
            const rest = { x: s.x + 60, y: s.y + 50 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKeys(page, film, ["Shift", "KeyL"]);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            await film.moveTo(page, rest, s, 0.5);
            await film.drag(page, s, a, 1.0);
            await page.waitForTimeout(300);
            await film.hold(0.3);
            await film.moveTo(page, a, c, 0.9);
            await page.mouse.dblclick(c.x, c.y);
            await page.waitForTimeout(1200);
            await page.mouse.move(c.x + 60, c.y - 40);
            await film.hold(1.6);
        },
    },
    {
        id: "paths-follow-bar",
        kind: "still",
        // The path bar while a trail is dragged out: Spacing, Preview and Ends
        async setup({ page, around }) {
            const { line, gap } = await start(page);
            const [s, a, c] = trailOf(line, gap);
            await page.keyboard.press("Shift+KeyL");
            await page.waitForTimeout(800);
            await page.mouse.move(s.x, s.y);
            await page.mouse.down();
            for (let i = 1; i <= 20; i++) {
                await page.mouse.move(
                    s.x + ((a.x - s.x) * i) / 20,
                    s.y + ((a.y - s.y) * i) / 20,
                );
                await page.waitForTimeout(20);
            }
            await page.mouse.up();
            await page.waitForTimeout(400);
            await page.mouse.click(c.x, c.y);
            await page.waitForTimeout(600);
            // The pointer off the field, so the bar shows what's placed
            await page.mouse.move(800, 990);
            await page.waitForTimeout(800);
            return {
                box: await around(page.getByTestId("path-editor"), 10),
            };
        },
    },
    {
        id: "paths-ripple-in",
        kind: "clip",
        // Page 3 with the flags already placed in a line (their end spots): Shift+L, Ripple in on
        // the path bar, F8's end pressed, then a click on the near end of the form
        async setup({ page, wait }) {
            const { line, gap } = await start(page);
            const s = line[7];
            const near = { x: s.x + 4 * gap, y: s.y - 5.7 * gap };
            const far = { x: s.x + 10.4 * gap, y: s.y - 5.7 * gap };
            await placeLine(page, near, far);
            await page.mouse.move(800, 990);
            await wait(800);
            // The form's near end, where the shape tool put its first spot
            const placed = await flags(page);
            this.points = { s, near: placed[0] };
            return {
                box: boxOf(
                    line[0].x - 3 * gap,
                    near.y - 3 * gap,
                    far.x + 3 * gap,
                    s.y + 4.5 * gap,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const { s, near } = this.points;
            const rest = { x: s.x + 60, y: s.y + 50 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKeys(page, film, ["Shift", "KeyL"]);
            await page.waitForTimeout(600);
            await film.hold(0.3);
            const ripple = await page
                .getByTestId("follow-ends")
                .getByText("Ripple in")
                .boundingBox();
            const at = {
                x: ripple.x + ripple.width / 2,
                y: ripple.y + ripple.height / 2,
            };
            await film.moveTo(page, rest, at, 0.7);
            await filmClick(page, film, at);
            await film.moveTo(page, at, s, 0.7);
            await filmClick(page, film, s);
            await film.moveTo(page, s, near, 0.9);
            await film.hold(0.6);
            await page.mouse.click(near.x, near.y);
            await page.waitForTimeout(1200);
            await page.mouse.move(near.x + 40, near.y - 60);
            await film.hold(1.6);
        },
    },
    {
        id: "paths-set-order",
        kind: "clip",
        // Page 2, F1–F8 selected in their line: Shift+O, then a drag through them from F8 to F1;
        // the numbers follow the drag, and the kept order shows on the line
        async setup({ page }) {
            const { line, gap } = await start(page, 10, 2, 100);
            this.line = line;
            return {
                box: boxOf(
                    line[0].x - 3 * gap,
                    line[0].y - 3.5 * gap,
                    line[7].x + 3 * gap,
                    line[0].y + 3 * gap,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const line = this.line;
            const rest = { x: line[7].x + 40, y: line[7].y + 50 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKeys(page, film, ["Shift", "KeyO"]);
            await page.waitForTimeout(500);
            await film.hold(0.5);
            await film.moveTo(page, rest, line[7], 0.5);
            await film.drag(page, line[7], line[0], 1.6);
            await page.waitForTimeout(600);
            await page.mouse.move(rest.x, rest.y);
            await film.hold(1.8);
        },
    },
    {
        id: "paths-line-order",
        kind: "still",
        // Line order on for the selection: F8 set to lead, the lane dark at F8 and pale at F1
        uiSettings: { lineOrder: "selected" },
        async setup({ page }) {
            const { line, gap } = await start(page, 10, 2, 100);
            await page.keyboard.press("Shift+KeyO");
            await page.waitForTimeout(500);
            const a = line[7];
            const b = line[0];
            await page.mouse.move(a.x, a.y);
            await page.mouse.down();
            for (let i = 1; i <= 30; i++) {
                await page.mouse.move(
                    a.x + ((b.x - a.x) * i) / 30,
                    a.y + ((b.y - a.y) * i) / 30,
                );
                await page.waitForTimeout(25);
            }
            await page.mouse.up();
            await page.waitForTimeout(800);
            await page.mouse.move(800, 990);
            // The comet that lights each dot in turn has passed
            await page.waitForTimeout(4000);
            return {
                box: boxOf(
                    line[0].x - 3 * gap,
                    line[0].y - 2.5 * gap,
                    line[7].x + 3 * gap,
                    line[0].y + 2.5 * gap,
                ),
            };
        },
    },
];

export default shots;
