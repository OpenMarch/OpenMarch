// The shapes chapter (guides/shapes/*). Every shot opens the demo, puts the playhead at the end
// of the second page, selects one compact section and draws on the nearest empty stretch of
// field beside it, so no other marcher stands in or next to the shape. The shape tool times its
// presses (a double-click, a hold), so clips that draw go back to real time first
// (`film.release()`); their drags are still filmed one even step per frame.
import { ensureSelected } from "../select.mjs";

/** The nth page box on the timeline ruler, in order. */
const pageBox = (page, n) => page.locator("[data-timeline-range-page]").nth(n);

/** A paused playhead `fraction` of the way into the nth page box (a click in the clip lane seeks). */
async function seekInPage(page, n, fraction) {
    const b = await pageBox(page, n).boundingBox();
    if (!b) throw new Error(`no page box ${n} on the timeline`);
    await page.mouse.click(b.x + b.width * fraction, b.y + b.height + 50);
    await page.waitForTimeout(600);
}

const unionOf = (...boxes) => {
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const right = Math.max(...boxes.map((b) => b.x + (b.width ?? 0)));
    const bottom = Math.max(...boxes.map((b) => b.y + (b.height ?? 0)));
    return { x, y, width: right - x, height: bottom - y };
};
const grow = (b, by) => ({
    x: b.x - by,
    y: b.y - by,
    width: b.width + 2 * by,
    height: b.height + 2 * by,
});

/** Closes notices that would sit over the picture (the low-quality field notice, toasts). */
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

const marchers = (page) =>
    page.evaluate(() =>
        window.fieldTest
            .marchers()
            .filter((m) => m.onScreen)
            .map((m) => ({ id: m.id, label: m.label, ...m.screen })),
    );

/** The marchers of one section (label prefix): the biggest one that stands close together. */
async function compactSection(page, maxWidth = 360) {
    const groups = new Map();
    for (const m of await marchers(page)) {
        const prefix = m.label.replace(/\d+$/, "");
        groups.set(prefix, [...(groups.get(prefix) ?? []), m]);
    }
    const ranked = [...groups.values()]
        .map((ms) => ({ ms, bounds: unionOf(...ms) }))
        .filter(
            (g) =>
                g.ms.length >= 6 &&
                g.bounds.width <= maxWidth &&
                g.bounds.height <= maxWidth,
        )
        .sort((a, b) => b.ms.length - a.ms.length);
    if (!ranked.length) throw new Error("no compact section on screen");
    return ranked[0];
}

/** Selects the marchers whose labels start with `prefix`: one click, then Shift-clicks. */
async function selectSection(page, prefix) {
    const ms = (await marchers(page)).filter(
        (m) => m.label.replace(/\d+$/, "") === prefix,
    );
    if (!ms.length) throw new Error(`no ${prefix} marchers on screen`);
    await page.mouse.click(ms[0].x, ms[0].y);
    for (const m of ms.slice(1)) {
        await page.keyboard.down("Shift");
        await page.mouse.click(m.x, m.y);
        await page.keyboard.up("Shift");
    }
    await ensureSelected(
        page,
        ms.map((m) => m.label),
    );
    await page.waitForTimeout(300);
    return ms;
}

/**
 * The common start: the end of the second page, one compact section selected, the Shapes tab
 * open. Returns the section's bounds on screen and its label prefix.
 */
async function start(page) {
    await tidy(page);
    await seekInPage(page, 2, 0.98);
    const { ms, bounds } = await compactSection(page);
    const prefix = ms[0].label.replace(/\d+$/, "");
    await page.getByRole("tab", { name: /shapes/i }).click();
    await page.waitForTimeout(400);
    await selectSection(page, prefix);
    await tidy(page);
    // The field's zoom control sits in the corner most crops reach; it isn't part of any shot
    await page.evaluate(() => {
        const slider = document.querySelector(
            '[data-testid="canvas-zoom-slider"]',
        );
        const wrapper = slider?.closest("div")?.parentElement;
        if (wrapper) wrapper.style.visibility = "hidden";
    });
    return { bounds, prefix };
}

/** A quick drag, off camera. */
async function quickDrag(page, a, b, steps = 15) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(
            a.x + ((b.x - a.x) * i) / steps,
            a.y + ((b.y - a.y) * i) / steps,
        );
        await page.waitForTimeout(20);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
}

const editorBar = (page) => page.getByTestId("shape-tool-readout");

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

/** The selected section's bounds on screen, now. */
async function sectionBounds(page, prefix) {
    const ms = (await marchers(page)).filter(
        (m) => m.label.replace(/\d+$/, "") === prefix,
    );
    return unionOf(...ms);
}

/** `start`, then the field zoomed in on the section. */
async function startZoomed(page, factor = 1.5) {
    const { bounds, prefix } = await start(page);
    await zoomAt(
        page,
        { x: bounds.x + bounds.width / 2, y: bounds.y - 60 },
        factor,
    );
    return { bounds: await sectionBounds(page, prefix), prefix };
}

const overlayNow = (page) =>
    page.evaluate(() => window.fieldTest.shapeOverlay?.() ?? null);

/** The open shape's handle nearest `to`, on screen. */
async function handleNear(page, to) {
    const o = await overlayNow(page);
    if (!o?.handles?.length) throw new Error("no shape handles on the field");
    return [...o.handles].sort(
        (a, b) =>
            Math.hypot(a.x - to.x, a.y - to.y) -
            Math.hypot(b.x - to.x, b.y - to.y),
    )[0];
}

/**
 * A filmed drag along `points` (two or more), `seconds` for each leg, the button held through
 * every leg. `during(i)` runs before leg i (to press or release a key mid-drag).
 */
async function filmPath(page, film, points, seconds, during) {
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (let leg = 1; leg < points.length; leg++) {
        await during?.(leg - 1);
        const a = points[leg - 1];
        const b = points[leg];
        const n = Math.max(1, Math.round(seconds * film.fps));
        for (let i = 1; i <= n; i++) {
            await page.mouse.move(
                a.x + ((b.x - a.x) * i) / n,
                a.y + ((b.y - a.y) * i) / n,
            );
            await film.frame();
        }
    }
}

/** A frame around the box drawn from `a` to `b` and the section under it, inside the field. */
function frameFor(bounds, a, b, pad = 70, minWidth = 640) {
    const area = grow(unionOf(bounds, { ...a }, { ...b }), pad);
    if (area.width < minWidth) {
        area.x -= (minWidth - area.width) / 2;
        area.width = minWidth;
    }
    const height = Math.max(area.height, area.width / 1.6);
    area.y -= (height - area.height) / 2;
    area.height = height;
    return area;
}

/** The field's canvas on screen: crops stay inside it, clear of the inspector and timeline. */
const fieldBox = (page) => page.locator("canvas").first().boundingBox();

/** `area` moved, and shrunk if it must be, to lie inside `field`. */
function inside(area, field) {
    const width = Math.min(area.width, field.width);
    const height = Math.min(area.height, field.height);
    const x = Math.min(
        Math.max(area.x, field.x),
        field.x + field.width - width,
    );
    const y = Math.min(
        Math.max(area.y, field.y),
        field.y + field.height - height,
    );
    return { x, y, width, height };
}

/** The two corners a box is drawn between: above the section, about as wide as it. */
const boxCorners = ({ x, y, width: w }) => [
    { x: x + w * 0.1, y: y - 210 },
    { x: x + w * 0.85, y: y - 95 },
];

/**
 * Corners for a box about as deep as it is wide, so twelve marchers come out 4 × 3 and the
 * spots read as a grid rather than an outline.
 */
const gridCorners = ({ x, y, width: w }) => [
    { x: x + w * 0.2, y: y - 250 },
    { x: x + w * 0.75, y: y - 95 },
];

/** Draws an open box between `gridCorners`, off camera; returns the corners. */
async function openGridBox(page, bounds) {
    const [a, b] = gridCorners(bounds);
    await page.keyboard.press("KeyB");
    await page.waitForTimeout(300);
    await quickDrag(page, a, b);
    // The pointer over the box, so its controls are at full strength
    await page.mouse.move((a.x + b.x) / 2 + 30, a.y + 12);
    await page.waitForTimeout(900);
    return [a, b];
}

/** Clicks each point in turn, double-clicking the last, off camera. */
async function clickPoints(page, points) {
    for (const p of points.slice(0, -1)) {
        await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(250);
    }
    const last = points[points.length - 1];
    await page.mouse.dblclick(last.x, last.y);
    await page.waitForTimeout(600);
}

const placeButton = (page) => page.getByTestId("shape-editor-place");

/** Clicks Place, filmed: the pointer glides to it first. */
async function filmPlace(page, film, from) {
    const p = await placeButton(page).boundingBox();
    const to = { x: p.x + p.width / 2, y: p.y + p.height / 2 };
    await film.moveTo(page, from, to, 0.6);
    await page.mouse.click(to.x, to.y);
    await page.waitForTimeout(500);
    return to;
}

const sectionOf = (m) => m.label.replace(/\d+$/, "");

/**
 * The empty stretch of field nearest the selected section, `width` × `height` on screen: no
 * marcher in it or within `margin` of it, and `room` below it on the field for the floating
 * editor (and a menu that opens under it).
 */
async function emptyArea(page, prefix, width, height, room = 150) {
    const field = await fieldBox(page);
    const all = await marchers(page);
    const mine = all.filter((m) => sectionOf(m) === prefix);
    const sec = unionOf(...mine);
    const c = { x: sec.x + sec.width / 2, y: sec.y + sec.height / 2 };
    // Strictest first: a wide berth from other marchers and full room for the editor
    for (const [margin, below] of [
        [36, room],
        [24, room],
        [16, Math.min(room, 110)],
    ]) {
        let best = null;
        // Clear of the editing line and the select bar along the field's top edge
        for (
            let y = field.y + 50;
            y + height + below <= field.y + field.height;
            y += 8
        ) {
            for (
                let x = field.x + 40;
                x + width <= field.x + field.width - 60;
                x += 8
            ) {
                // The editing line at the top left
                if (x < field.x + 440 && y < field.y + 110) continue;
                const r = {
                    x: x - margin,
                    y: y - margin,
                    right: x + width + margin,
                    bottom: y + height + margin,
                };
                if (
                    all.some(
                        (p) =>
                            p.x >= r.x &&
                            p.x <= r.right &&
                            p.y >= r.y &&
                            p.y <= r.bottom,
                    )
                )
                    continue;
                const d = Math.hypot(x + width / 2 - c.x, y + height / 2 - c.y);
                if (!best || d < best.d)
                    best = { d, area: { x, y, width, height } };
            }
        }
        if (best) return best.area;
    }
    throw new Error(`no empty ${width} × ${height} stretch of field`);
}

/** `startZoomed`, then the empty area to draw in. */
async function startInArea(page, width, height, room) {
    const { bounds, prefix } = await startZoomed(page);
    const area = await emptyArea(page, prefix, width, height, room);
    return { bounds, prefix, area };
}

/** A crop of `area` and the editor's room under it (`below` px), inside the field. */
async function cropArea(
    page,
    area,
    below = 130,
    pad = 40,
    minWidth = 640,
    ...more
) {
    const cx = area.x + area.width / 2;
    const editor = {
        x: cx - 320,
        y: area.y + area.height,
        width: 640,
        height: below,
    };
    // Room above for the shape's knob
    const knob = { x: area.x, y: area.y - 50, width: 1, height: 1 };
    const all = unionOf(area, editor, knob, ...more);
    return inside(
        frameFor(
            all,
            { x: all.x, y: all.y },
            { x: all.x, y: all.y },
            pad,
            minWidth,
        ),
        await fieldBox(page),
    );
}

/**
 * Where the floating editor stands for a shape drawn by `draw`, measured and then thrown away
 * (Escape), so a clip's crop can hold the whole editor. A line's editor is one long row, wider
 * than any guess from the shape's size.
 */
async function editorRoom(page, draw) {
    await draw();
    await page.waitForTimeout(600);
    const bar = await editorBar(page).boundingBox();
    if (!bar) throw new Error("no floating editor to measure");
    await page.keyboard.press("Escape");
    await editorBar(page).waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    return grow(bar, 16);
}

/** A key held long enough to read in the clip's key cap. */
async function filmKey(page, film, key, seconds = 0.6) {
    await page.keyboard.down(key);
    await film.hold(seconds);
    await page.keyboard.up(key);
}

/** Draws an open box filling `area`, off camera; returns its corners. */
async function openBoxIn(page, area) {
    const a = { x: area.x, y: area.y };
    const b = { x: area.x + area.width, y: area.y + area.height };
    await page.keyboard.press("KeyB");
    await page.waitForTimeout(300);
    await quickDrag(page, a, b);
    // The pointer over the box, so its controls are at full strength
    await page.mouse.move(area.x + area.width / 2 + 30, area.y + 12);
    await page.waitForTimeout(900);
    return [a, b];
}

/** Clicks the element, off camera, and waits. */
async function clickOn(page, locator, wait = 600) {
    const b = await locator.boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(wait);
}

/** The center of an element on screen. */
async function centerOf(locator) {
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

const BOX = [300, 165];

/** `area` kept inside the 1600 × 1000 window. */
const inWindow = (area) =>
    inside(area, { x: 0, y: 0, width: 1600, height: 1000 });

/** Opens the open shape's Rows menu and adds one row on `side` ("far" is behind), off camera. */
async function addRow(page, side = "far") {
    await clickOn(page, page.getByTestId("shape-rows"));
    await clickOn(page, page.getByTestId(`shape-rows-add-${side}`));
}

/** Picks `value` from the Rows menu's Rows go, off camera; the Rows menu stays open. */
async function pickRowsGo(page, value) {
    await clickOn(page, page.getByTestId("shape-choice-rowsGo"));
    await clickOn(page, page.getByTestId(`shape-choice-rowsGo-${value}`));
}

const shots = [
    {
        id: "shapes-tab",
        kind: "still",
        // The toolbar's Shapes tab with a section selected: the kinds, and the ring hint
        async setup({ page, around, union }) {
            await start(page);
            const tab = await around(
                page.getByRole("tab", { name: /shapes/i }),
                6,
            );
            const ribbon = await around(
                page.getByTestId("shapes-tab-ring-hint"),
                10,
            );
            const kinds = await around(
                page.getByTestId("shapes-tab-block"),
                10,
            );
            // Wide enough on the left for the ribbon's own edge
            kinds.x -= 12;
            kinds.width += 12;
            return { box: union(tab, ribbon, kinds) };
        },
    },
    {
        id: "shapes-snap-button",
        kind: "still",
        // The toolbar's Alignment tab with Snap turned off (pressed), up to Snap to grid
        async setup({ page, wait }) {
            await wait(4000);
            await tidy(page);
            await page.getByRole("tab", { name: "Alignment" }).click();
            await wait(400);
            await page.getByTestId("toolbar-snap-toggle").click();
            await page.mouse.move(800, 600);
            await wait(800);
            const list = await page
                .getByRole("tab", { name: "Alignment" })
                .locator("xpath=ancestor::*[@role='tablist'][1]")
                .boundingBox();
            const panel = await page
                .locator("[role='tabpanel'][data-state='active']")
                .first()
                .boundingBox();
            const place = await page
                .locator("[role='tabpanel'][data-state='active']")
                .getByText("All marchers", { exact: true })
                .first()
                .boundingBox();
            const x = list.x - 8;
            return {
                box: {
                    x,
                    y: list.y - 8,
                    width: place.x - 14 - x,
                    height: panel.y + panel.height + 2 - (list.y - 8),
                },
            };
        },
    },
    {
        id: "shapes-open-box",
        kind: "still",
        // A box drawn on empty field beside the trumpets and not placed yet: spots, handles,
        // knob and the floating editor
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX);
            await openBoxIn(page, area);
            const bar = await editorBar(page).boundingBox();
            return { box: await cropArea(page, area, 20, 30, 600, bar) };
        },
    },
    {
        id: "shapes-pathways",
        kind: "still",
        // An open box with the pathways button on: a line from each start ring to its spot
        async setup({ page }) {
            const { area, bounds } = await startInArea(page, ...BOX);
            await openBoxIn(page, area);
            await clickOn(
                page,
                page.getByRole("button", {
                    name: "Show the pathways from the start flag",
                }),
                900,
            );
            await page.mouse.move(area.x + area.width / 2 + 30, area.y + 12);
            await page.waitForTimeout(600);
            const bar = await editorBar(page).boundingBox();
            return {
                box: await cropArea(page, area, 20, 30, 600, bar, bounds),
            };
        },
    },
    {
        id: "shapes-pick-by-hand",
        kind: "clip",
        // An open box: W picks by hand, two marchers where they start are paired with two
        // spots at the far end of the box, then Done
        async setup({ page }) {
            const { area, bounds } = await startInArea(page, ...BOX);
            await openBoxIn(page, area);
            const bar = await editorBar(page).boundingBox();
            this.area = area;
            return {
                box: await cropArea(page, area, 20, 30, 600, bar, bounds),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const rest = {
                x: this.area.x + this.area.width + 40,
                y: this.area.y + this.area.height / 2,
            };
            // Where the marchers start (the rings) and the spots, in field units, on screen through
            // any marcher's dot; read before picking, which draws them differently
            const { starts, spots: all } = await page.evaluate(() => {
                const t = window.fieldTest;
                const m = t.marchers().find((d) => d.onScreen);
                const { zoom } = t.viewport();
                const at = (p) => ({
                    x: m.screen.x + (p.x - m.x) * zoom,
                    y: m.screen.y + (p.y - m.y) * zoom,
                });
                const o = t.shapeOverlay();
                return { starts: o.rings.map(at), spots: o.spots.map(at) };
            });
            if (starts.length < 2 || all.length < 2)
                throw new Error("no starts or spots to pick from");
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKey(page, film, "KeyW");
            await page.waitForTimeout(400);
            await film.hold(0.6);
            // The two marchers starting furthest left, sent to the two spots furthest right
            const byStart = [...starts].sort((a, b) => a.x - b.x);
            const spots = [...all].sort((a, b) => b.x - a.x || b.y - a.y);
            let at = rest;
            for (const [i, m] of byStart.slice(0, 2).entries()) {
                for (const p of [m, spots[i]]) {
                    await film.moveTo(page, at, p, 0.6);
                    await page.mouse.click(p.x, p.y);
                    await page.waitForTimeout(200);
                    await film.hold(0.4);
                    at = p;
                }
            }
            await film.hold(0.6);
            const done = await centerOf(page.getByTestId("shape-pick-done"));
            await film.moveTo(page, at, done, 0.6);
            await page.mouse.click(done.x, done.y);
            await page.waitForTimeout(500);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-pick-drag",
        kind: "clip",
        // An open box: W, one drag through four marchers where they start, one drag through the
        // box's back row right to left, then Done
        async setup({ page }) {
            const { area, bounds } = await startInArea(page, ...BOX);
            await openBoxIn(page, area);
            const bar = await editorBar(page).boundingBox();
            this.area = area;
            return {
                box: await cropArea(page, area, 20, 30, 600, bar, bounds),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const rest = {
                x: this.area.x + this.area.width + 40,
                y: this.area.y + this.area.height / 2,
            };
            // Where the marchers start (the rings) and the spots, on screen; read before picking
            const { starts, spots } = await page.evaluate(() => {
                const t = window.fieldTest;
                const m = t.marchers().find((d) => d.onScreen);
                const { zoom } = t.viewport();
                const at = (p) => ({
                    x: m.screen.x + (p.x - m.x) * zoom,
                    y: m.screen.y + (p.y - m.y) * zoom,
                });
                const o = t.shapeOverlay();
                return { starts: o.rings.map(at), spots: o.spots.map(at) };
            });
            if (starts.length < 4 || spots.length < 4)
                throw new Error("no starts or spots to pick from");
            const four = [...starts].sort((a, b) => a.x - b.x).slice(0, 4);
            // The back row (top on screen), right to left
            const top = Math.min(...spots.map((s) => s.y));
            const row = spots
                .filter((s) => s.y - top < 4)
                .sort((a, b) => b.x - a.x)
                .slice(0, 4);
            if (row.length < 4) throw new Error("no back row of four spots");
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKey(page, film, "KeyW");
            await page.waitForTimeout(400);
            await film.hold(0.4);
            await film.moveTo(page, rest, four[0], 0.6);
            await filmPath(page, film, four, 0.35);
            await page.mouse.up();
            await film.hold(0.5);
            await film.moveTo(page, four.at(-1), row[0], 0.7);
            await filmPath(page, film, row, 0.35);
            await page.mouse.up();
            await page.waitForTimeout(300);
            await film.hold(1);
            const done = await centerOf(page.getByTestId("shape-pick-done"));
            await film.moveTo(page, row.at(-1), done, 0.6);
            await page.mouse.click(done.x, done.y);
            await page.waitForTimeout(500);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-draw-box",
        kind: "clip",
        // B, a drag corner to corner on empty field, then Place
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX);
            this.area = area;
            return { box: await cropArea(page, area) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const a = { x: this.area.x, y: this.area.y };
            const b = {
                x: this.area.x + this.area.width,
                y: this.area.y + this.area.height,
            };
            const rest = { x: a.x - 60, y: a.y + 40 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await filmKey(page, film, "KeyB");
            await film.moveTo(page, rest, a, 0.5);
            await film.drag(page, a, b, 1.4);
            await film.hold(0.8);
            await filmPlace(page, film, b);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-fills",
        kind: "clip",
        // An open box: Fill › Outline, then Fill › Spread
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX, 200);
            await openBoxIn(page, area);
            this.area = area;
            return { box: await cropArea(page, area, 190, 30) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            let at = {
                x: this.area.x + this.area.width / 2 + 30,
                y: this.area.y + 12,
            };
            await film.hold(0.5);
            for (const mode of ["outline", "spread"]) {
                const menu = await centerOf(
                    page.getByTestId("shape-mode-menu"),
                );
                await film.moveTo(page, at, menu, 0.5);
                await page.mouse.click(menu.x, menu.y);
                await page.waitForTimeout(500);
                await film.hold(0.3);
                const item = await centerOf(
                    page.getByTestId(`shape-mode-${mode}`),
                );
                await film.moveTo(page, menu, item, 0.4);
                await page.mouse.click(item.x, item.y);
                await page.waitForTimeout(500);
                // The pointer back over the box, so it shows at full strength
                at = {
                    x: this.area.x + this.area.width / 2,
                    y: this.area.y + 20,
                };
                await film.moveTo(page, item, at, 0.4);
                await film.hold(1.4);
            }
        },
    },
    {
        id: "shapes-modifier-keys",
        kind: "clip",
        // Alt held: the box grows from where the press was; Ctrl (⌘ on a Mac) added: equal
        // spacings across and deep
        async setup({ page }) {
            const { area } = await startInArea(page, 280, 170);
            this.center = {
                x: area.x + area.width / 2,
                y: area.y + area.height / 2,
            };
            return { box: await cropArea(page, area) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const c = this.center;
            const rest = { x: c.x - 80, y: c.y + 30 };
            await page.mouse.move(rest.x, rest.y);
            await filmKey(page, film, "KeyB", 0.5);
            await film.moveTo(page, rest, c, 0.5);
            await page.keyboard.down("Alt");
            await film.hold(0.5);
            // Up and to the left, so the label to the right of the pointer, which names both
            // keys, stays in the frame
            const far = { x: c.x - 125, y: c.y - 55 };
            const farther = { x: c.x - 135, y: c.y - 80 };
            await filmPath(
                page,
                film,
                [c, far, far, farther],
                0.9,
                async (leg) => {
                    if (leg === 1) await page.keyboard.down("Control");
                },
            );
            await film.hold(0.6);
            await page.mouse.up();
            await page.keyboard.up("Control");
            await page.keyboard.up("Alt");
            // The pointer onto the box, so its editor shows at full strength
            await film.moveTo(page, farther, { x: c.x + 20, y: c.y - 10 }, 0.4);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-snap-guide",
        kind: "clip",
        // A box's side dragged onto a yard line: it lands there, with the orange guide named
        async setup({ page }) {
            const { area } = await startInArea(page, 220, 140);
            const [a, b] = await openBoxIn(page, area);
            const side = await handleNear(page, {
                x: b.x + 10,
                y: (a.y + b.y) / 2,
            });
            // Find, off camera, where the side lands on the next line to the right
            await page.mouse.move(side.x, side.y);
            await page.mouse.down();
            const held = [];
            for (let dx = 20; dx <= 220; dx += 1) {
                await page.mouse.move(side.x + dx, side.y);
                await page.waitForTimeout(30);
                const o = await overlayNow(page);
                const vertical = (o?.guides ?? []).some(
                    (g) => Math.abs(g.from.x - g.to.x) < 1e-6 && g.label,
                );
                if (vertical) held.push(dx);
                else if (held.length) break;
            }
            const landed = held.length
                ? { x: side.x + held[Math.floor(held.length / 2)], y: side.y }
                : null;
            await page.mouse.move(side.x, side.y, { steps: 5 });
            await page.mouse.up();
            await page.waitForTimeout(400);
            if (!landed) throw new Error("the side found no line to land on");
            this.side = side;
            this.landed = landed;
            await page.mouse.move(side.x - 40, side.y + 30);
            return {
                box: await cropArea(page, area, 120, 40, 640, {
                    x: landed.x + 60,
                    y: area.y - 60,
                    width: 1,
                    height: 1,
                }),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const rest = { x: this.side.x - 40, y: this.side.y + 30 };
            await film.hold(0.3);
            await film.moveTo(page, rest, this.side, 0.5);
            await filmPath(page, film, [this.side, this.landed], 1.6);
            await film.hold(1.0);
            await page.mouse.up();
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-draw-straight-line",
        kind: "clip",
        // L, one drag end to end on empty field, then Place
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 60);
            this.ends = [
                { x: area.x, y: area.y + area.height },
                { x: area.x + area.width, y: area.y },
            ];
            return { box: await cropArea(page, area) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const [a, b] = this.ends;
            const rest = { x: a.x - 40, y: a.y - 40 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await filmKey(page, film, "KeyL");
            await film.moveTo(page, rest, a, 0.5);
            await film.drag(page, a, b, 1.3);
            await page.waitForTimeout(300);
            await film.hold(0.8);
            await filmPlace(page, film, b);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-draw-line",
        kind: "clip",
        // L, then clicks point after point; a double-click on the last finishes it; Place
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 140);
            const { x, y, width: w, height: h } = area;
            this.points = [
                { x, y: y + h },
                { x: x + w * 0.4, y },
                { x: x + w, y },
            ];
            const editor = await editorRoom(page, async () => {
                await page.keyboard.press("KeyL");
                await page.waitForTimeout(300);
                await clickPoints(page, this.points);
            });
            return { box: await cropArea(page, area, 130, 40, 640, editor) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const [p1, p2, p3] = this.points;
            const rest = { x: p1.x - 40, y: p1.y - 40 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await filmKey(page, film, "KeyL");
            await film.moveTo(page, rest, p1, 0.5);
            await page.mouse.click(p1.x, p1.y);
            await film.hold(0.2);
            await film.moveTo(page, p1, p2, 0.8);
            await page.mouse.click(p2.x, p2.y);
            await film.hold(0.2);
            await film.moveTo(page, p2, p3, 0.8);
            await page.mouse.dblclick(p3.x, p3.y);
            await page.waitForTimeout(300);
            await film.hold(0.8);
            await filmPlace(page, film, p3);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-draw-curve",
        kind: "clip",
        // Curve / Draw picked in the Shapes tab; two clicks, a wavy stroke drawn on from the
        // last, a click after it (a straight leg), Enter, then Place
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 140);
            await page.getByTestId("shapes-tab-curve").click();
            await page.waitForTimeout(300);
            const { x, y, width: w, height: h } = area;
            this.p1 = { x, y: y + h };
            this.p2 = { x: x + w * 0.2, y: y + h * 0.35 };
            // The stroke: a wave from p2 to two thirds of the way across
            this.stroke = Array.from({ length: 31 }, (_, i) => {
                const t = i / 30;
                return {
                    x: this.p2.x + w * 0.5 * t,
                    y: this.p2.y - h * 0.3 * Math.sin(2 * Math.PI * t),
                };
            });
            this.p4 = { x: x + w, y: y + h };
            const editor = await editorRoom(page, () =>
                clickPoints(page, [
                    this.p1,
                    this.p2,
                    this.stroke.at(-1),
                    this.p4,
                ]),
            );
            await page.getByTestId("shapes-tab-curve").click();
            await page.waitForTimeout(300);
            // The drawn wave and its straight leg end with a longer editor than the clicked
            // curve measured (a range of intervals, a corners menu), and it grows to the left
            const grown = {
                ...editor,
                x: editor.x - 220,
                width: editor.width + 220,
            };
            return { box: await cropArea(page, area, 130, 40, 640, grown) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const { p1, p2, stroke, p4 } = this;
            const rest = { x: p1.x - 40, y: p1.y + 30 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, p1, 0.5);
            await page.mouse.click(p1.x, p1.y);
            await film.hold(0.2);
            await film.moveTo(page, p1, p2, 0.6);
            await page.mouse.click(p2.x, p2.y);
            await film.hold(0.5);
            // Pressed on the last point, the wave is drawn on freehand from it
            await page.mouse.down();
            for (const at of stroke.slice(1)) {
                await page.mouse.move(at.x, at.y);
                await film.frame();
            }
            await page.mouse.up();
            await film.hold(0.4);
            const end = stroke.at(-1);
            await film.moveTo(page, end, p4, 0.7);
            await page.mouse.click(p4.x, p4.y);
            await film.hold(0.3);
            await filmKey(page, film, "Enter", 0.4);
            await page.waitForTimeout(300);
            await film.hold(0.6);
            await filmPlace(page, film, p4);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-draw-arc",
        kind: "clip",
        // Arc picked in the Shapes tab; a drag from end to end, then the middle handle pulled out
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 190);
            await page.getByTestId("shapes-tab-arc").click();
            await page.waitForTimeout(300);
            this.ends = [
                { x: area.x, y: area.y + area.height },
                { x: area.x + area.width, y: area.y + area.height },
            ];
            // Wide enough for the whole floating editor, measured on the same arc
            const editor = await editorRoom(page, () =>
                quickDrag(page, ...this.ends),
            );
            await page.getByTestId("shapes-tab-arc").click();
            await page.waitForTimeout(300);
            return { box: await cropArea(page, area, 130, 40, 640, editor) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const [a, b] = this.ends;
            const rest = { x: a.x - 40, y: a.y + 30 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.2);
            await film.moveTo(page, rest, a, 0.4);
            await film.drag(page, a, b, 1.2);
            await page.waitForTimeout(300);
            await film.hold(0.5);
            const mid = { x: (a.x + b.x) / 2, y: a.y - 150 };
            const middle = await handleNear(page, mid);
            await film.moveTo(page, b, middle, 0.5);
            await film.drag(
                page,
                middle,
                { x: middle.x, y: middle.y - 40 },
                0.9,
            );
            await page.waitForTimeout(300);
            await film.hold(0.6);
            await filmPlace(page, film, { x: middle.x, y: middle.y - 40 });
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-arc-closed",
        kind: "still",
        // An arc closed with a straight line, its Open or closed menu open showing the choice
        async setup({ page }) {
            const { area } = await startInArea(page, 360, 150, 240);
            await page.getByTestId("shapes-tab-arc").click();
            await page.waitForTimeout(300);
            await quickDrag(
                page,
                { x: area.x, y: area.y + area.height },
                { x: area.x + area.width, y: area.y + area.height },
            );
            await clickOn(page, page.getByTestId("shape-choice-ends"));
            await clickOn(page, page.getByTestId("shape-choice-ends-chord"));
            await clickOn(page, page.getByTestId("shape-choice-ends"));
            await page.mouse.move(
                area.x + area.width / 2,
                area.y + area.height - 4,
            );
            await page.waitForTimeout(600);
            const menu = await page
                .getByTestId("shape-choice-ends-content")
                .boundingBox();
            const ends = await page
                .getByTestId("shape-choice-ends")
                .boundingBox();
            // The arc and its menu only, so the menu's words stay readable on the page
            return {
                box: grow(
                    unionOf(
                        { ...area, y: area.y - 20, height: area.height + 20 },
                        menu,
                        ends,
                    ),
                    24,
                ),
            };
        },
    },
    {
        id: "shapes-draw-circle",
        kind: "clip",
        // O, a drag from the center out to the rim on empty field, then Place
        async setup({ page }) {
            const { area } = await startInArea(page, 210, 210, 120);
            this.center = {
                x: area.x + area.width / 2,
                y: area.y + area.height / 2,
            };
            return { box: await cropArea(page, area, 110) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const c = this.center;
            const rest = { x: c.x - 70, y: c.y + 50 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await filmKey(page, film, "KeyO");
            await film.moveTo(page, rest, c, 0.5);
            const rim = { x: c.x + 95, y: c.y - 40 };
            await film.drag(page, c, rim, 1.2);
            await page.waitForTimeout(300);
            await film.hold(0.8);
            await filmPlace(page, film, rim);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-edit-placed",
        kind: "clip",
        // A placed box: a click on one of its marchers selects it whole, and its side handle
        // widens it, saved on release
        async setup({ page }) {
            const { area, prefix } = await startInArea(page, 260, 150);
            const [a, b] = await openBoxIn(page, area);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1200);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(600);
            await tidy(page);
            const members = (await marchers(page)).filter(
                (m) =>
                    sectionOf(m) === prefix &&
                    m.x >= a.x - 10 &&
                    m.x <= b.x + 10 &&
                    m.y >= a.y - 10 &&
                    m.y <= b.y + 10,
            );
            if (!members.length) throw new Error("the box has no marchers");
            this.member = members.sort((m, n) => m.y - n.y || m.x - n.x)[0];
            this.corners = [a, b];
            return {
                box: await cropArea(page, area, 120, 40, 640, {
                    x: b.x + 100,
                    y: a.y,
                    width: 1,
                    height: 1,
                }),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const [a, b] = this.corners;
            const m = this.member;
            const rest = { x: m.x - 50, y: m.y - 40 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await film.moveTo(page, rest, m, 0.5);
            await page.mouse.click(m.x, m.y);
            await page.waitForTimeout(500);
            await film.hold(0.8);
            const side = await handleNear(page, {
                x: b.x + 5,
                y: (a.y + b.y) / 2,
            });
            await film.moveTo(page, m, side, 0.7);
            await film.drag(page, side, { x: side.x + 70, y: side.y }, 1.2);
            await page.waitForTimeout(600);
            await film.hold(1.6);
        },
    },
    {
        id: "shapes-split-line",
        kind: "clip",
        covers: ["apps/desktop/src/shapes/placed/splitShape.ts"],
        // A placed straight line, selected: the pointer coming toward the line beside a gap
        // between two marchers shows small scissors that grow, then the button, and a click on
        // them splits the line in two, nobody moving; a click on the first marcher then selects
        // the first piece alone (#1336, edge marks #1337)
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 60);
            const y = area.y + area.height / 2;
            const a = { x: area.x, y };
            const b = { x: area.x + area.width, y };
            await page.keyboard.press("KeyL");
            await page.waitForTimeout(300);
            await quickDrag(page, a, b);
            await page.waitForTimeout(600);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1500);
            await page.mouse.move(a.x - 40, a.y - 60);
            await page.waitForTimeout(600);
            await tidy(page);
            const along = (await marchers(page))
                .filter(
                    (m) =>
                        Math.abs(m.y - y) < 10 &&
                        m.x >= a.x - 10 &&
                        m.x <= b.x + 10,
                )
                .sort((m, n) => m.x - n.x);
            if (along.length < 4)
                throw new Error(`the line has ${along.length} marchers`);
            // Between the second and third along the line
            this.gap = {
                x: (along[1].x + along[2].x) / 2,
                y: (along[1].y + along[2].y) / 2,
            };
            this.rest = { x: a.x - 40, y: a.y - 60 };
            this.first = along[0];
            // Coming from above the gap, to its mark two reaches (20 px) off the line
            this.toward = { x: this.gap.x, y: this.gap.y - 80 };
            this.mark = { x: this.gap.x, y: this.gap.y - 20 };
            // The placed line's editor whole, and the first piece's after the cut: as wide,
            // under the piece's middle
            const placed = await page
                .getByTestId("placed-box-readout")
                .boundingBox();
            if (!placed) throw new Error("no editor on the placed line");
            const pieceMiddle = (a.x + this.gap.x) / 2;
            const piece = {
                ...placed,
                x: pieceMiddle - placed.width / 2,
            };
            return {
                box: await cropArea(
                    page,
                    area,
                    40,
                    40,
                    640,
                    grow(placed, 16),
                    grow(piece, 16),
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const { toward, mark, rest } = this;
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await film.moveTo(page, rest, toward, 0.6);
            await film.moveTo(page, toward, mark, 1.2);
            await page.waitForTimeout(300);
            await film.hold(0.6);
            const scissors = await page
                .getByTestId("fieldSplitScissors")
                .boundingBox();
            if (!scissors) throw new Error("no scissors at the mark");
            const at = {
                x: scissors.x + scissors.width / 2,
                y: scissors.y + scissors.height / 2,
            };
            await film.moveTo(page, mark, at, 0.3);
            await film.hold(0.4);
            await page.mouse.click(at.x, at.y);
            await page.waitForTimeout(800);
            await film.hold(0.6);
            // Away and back: a click on the first marcher selects the first piece alone
            await film.moveTo(page, at, rest, 0.5);
            await page.mouse.click(rest.x, rest.y);
            await page.waitForTimeout(400);
            await film.hold(0.4);
            const first = this.first;
            await film.moveTo(page, rest, first, 0.6);
            await page.mouse.click(first.x, first.y);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            await film.moveTo(page, first, rest, 0.4);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-split-box",
        kind: "clip",
        covers: ["apps/desktop/src/shapes/placed/boxSplit.ts"],
        // A placed box, selected: the pointer coming toward the box's back edge over the gap
        // between its first two files shows small scissors that grow, then the button past the
        // edge, the cut marked across the whole box, and a click on them splits it into two
        // boxes, nobody moving; a click on a marcher of the first then selects that box alone
        // (#1337)
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX, 200);
            await openBoxIn(page, area);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1500);
            const rest = { x: area.x - 60, y: area.y + area.height / 2 };
            await page.mouse.move(rest.x, rest.y);
            await page.waitForTimeout(600);
            await tidy(page);
            const inBox = (await marchers(page)).filter(
                (m) =>
                    m.x >= area.x - 10 &&
                    m.x <= area.x + area.width + 10 &&
                    m.y >= area.y - 10 &&
                    m.y <= area.y + area.height + 10,
            );
            const ranks = [...new Set(inBox.map((m) => Math.round(m.y)))].sort(
                (p, q) => p - q,
            );
            if (ranks.length < 3)
                throw new Error(`the box has ${ranks.length} ranks`);
            const rank = inBox
                .filter((m) => Math.abs(m.y - ranks[0]) <= 1)
                .sort((m, n) => m.x - n.x);
            if (rank.length < 3)
                throw new Error(`the back rank has ${rank.length} marchers`);
            // Over the first two of the back rank: a cut between two files, its mark two
            // reaches (20 px) above them
            const x = (rank[0].x + rank[1].x) / 2;
            const y = (rank[0].y + rank[1].y) / 2;
            this.toward = { x, y: y - 80 };
            this.mark = { x, y: y - 20 };
            this.rest = rest;
            this.first = rank[0];
            return { box: await cropArea(page, area, 40) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const { toward, mark, rest } = this;
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await film.moveTo(page, rest, toward, 0.6);
            await film.moveTo(page, toward, mark, 1.2);
            await page.waitForTimeout(300);
            await film.hold(0.6);
            const scissors = await page
                .getByTestId("fieldSplitScissors")
                .boundingBox();
            if (!scissors) throw new Error("no scissors at the mark");
            const at = {
                x: scissors.x + scissors.width / 2,
                y: scissors.y + scissors.height / 2,
            };
            await film.moveTo(page, mark, at, 0.3);
            await film.hold(0.4);
            await page.mouse.click(at.x, at.y);
            await page.waitForTimeout(800);
            await film.hold(0.6);
            // Away and back: a click on a marcher of the first box selects it alone
            await film.moveTo(page, at, rest, 0.5);
            await page.mouse.click(rest.x, rest.y);
            await page.waitForTimeout(400);
            await film.hold(0.4);
            const first = this.first;
            await film.moveTo(page, rest, first, 0.6);
            await page.mouse.click(first.x, first.y);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            await film.moveTo(page, first, rest, 0.4);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-split-circle",
        kind: "clip",
        covers: ["apps/desktop/src/shapes/placed/circleSplit.ts"],
        // A placed circle, selected: the pointer coming toward it from the left, over a gap, shows
        // small scissors that grow, then the button past the ring, the cut marked straight across
        // to the gap opposite. Pressed and dragged round the circle, the cut's far end follows,
        // gap to gap, and letting go splits it into two Arcs there, nobody moving; a click on a
        // marcher of one then selects that Arc alone (#1337)
        async setup({ page }) {
            const { area } = await startInArea(page, 210, 210, 120);
            const c = {
                x: area.x + area.width / 2,
                y: area.y + area.height / 2,
            };
            await page.keyboard.press("KeyO");
            await page.waitForTimeout(300);
            await quickDrag(page, c, { x: c.x + 95, y: c.y });
            await page.waitForTimeout(600);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1500);
            const rest = { x: area.x - 90, y: c.y + 70 };
            await page.mouse.move(rest.x, rest.y);
            await page.waitForTimeout(600);
            await tidy(page);
            const ring = (await marchers(page)).filter(
                (m) => Math.hypot(m.x - c.x, m.y - c.y) <= 120,
            );
            if (ring.length < 6)
                throw new Error(`the circle has ${ring.length} marchers`);
            const center = {
                x: ring.reduce((sum, m) => sum + m.x, 0) / ring.length,
                y: ring.reduce((sum, m) => sum + m.y, 0) / ring.length,
            };
            const r = Math.hypot(ring[0].x - center.x, ring[0].y - center.y);
            const round = ring
                .map((m) => ({
                    m,
                    a: Math.atan2(m.y - center.y, m.x - center.x),
                }))
                .sort((p, q) => p.a - q.a);
            // The gap nearest the left of the ring, clear of the knob above and the editor below
            const gaps = round.map((p, i) => {
                const next = round[(i + 1) % round.length];
                const b = i + 1 < round.length ? next.a : next.a + 2 * Math.PI;
                return { mid: (p.a + b) / 2, m: p.m };
            });
            const left = gaps.reduce((best, g) =>
                Math.abs(Math.cos(g.mid) + 1) < Math.abs(Math.cos(best.mid) + 1)
                    ? g
                    : best,
            );
            const out = { x: Math.cos(left.mid), y: Math.sin(left.mid) };
            // The mark stands two reaches (20 px) off the ring
            this.toward = {
                x: center.x + (r + 80) * out.x,
                y: center.y + (r + 80) * out.y,
            };
            this.mark = {
                x: center.x + (r + 20) * out.x,
                y: center.y + (r + 20) * out.y,
            };
            this.rest = rest;
            this.first = left.m;
            // Round the circle from the mark, out past the ring, a third of the way up over the top
            this.round = [1, 2, 3, 4].map((k) => {
                const a = left.mid + (k * Math.PI) / 6;
                return {
                    x: center.x + (r + 40) * Math.cos(a),
                    y: center.y + (r + 40) * Math.sin(a),
                };
            });
            return {
                box: await cropArea(page, area, 110, 40, 640, {
                    x: area.x - 110,
                    y: c.y,
                    width: 1,
                    height: 1,
                }),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const { toward, mark, rest } = this;
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await film.moveTo(page, rest, toward, 0.6);
            await film.moveTo(page, toward, mark, 1.2);
            await page.waitForTimeout(300);
            await film.hold(0.6);
            const scissors = await page
                .getByTestId("fieldSplitScissors")
                .boundingBox();
            if (!scissors) throw new Error("no scissors at the mark");
            const at = {
                x: scissors.x + scissors.width / 2,
                y: scissors.y + scissors.height / 2,
            };
            await film.moveTo(page, mark, at, 0.3);
            await film.hold(0.6);
            // Pressed and dragged round: the far end of the cut follows
            await page.mouse.down();
            let from = at;
            for (const p of this.round) {
                await film.moveTo(page, from, p, 0.45);
                await film.hold(0.25);
                from = p;
            }
            await film.hold(0.6);
            await page.mouse.up();
            await page.waitForTimeout(800);
            await film.hold(0.6);
            // Away and back: a click on a marcher of one Arc selects it alone
            await film.moveTo(page, from, rest, 0.5);
            await page.mouse.click(rest.x, rest.y);
            await page.waitForTimeout(400);
            await film.hold(0.4);
            const first = this.first;
            await film.moveTo(page, rest, first, 0.6);
            await page.mouse.click(first.x, first.y);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            await film.moveTo(page, first, rest, 0.4);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-take-out",
        kind: "clip",
        // A placed box with one marcher dragged out of it: the box is selected and Close up
        // spaces again the marchers left
        async setup({ page }) {
            const found = await startInArea(page, 260, 150);
            const { prefix } = found;
            // The field panned left with a right-drag, so the crop isn't held at the field's
            // right edge and Close up's tooltip, which runs right of the editor's end, fits
            const ref = (await marchers(page))[0];
            const from = {
                x: found.area.x + found.area.width / 2,
                y: found.area.y + found.area.height / 2,
            };
            await page.mouse.move(from.x, from.y);
            await page.mouse.down({ button: "right" });
            for (let i = 1; i <= 15; i++) {
                await page.mouse.move(from.x - (160 * i) / 15, from.y);
                await page.waitForTimeout(20);
            }
            await page.mouse.up({ button: "right" });
            await page.waitForTimeout(600);
            const moved = (await marchers(page)).find((m) => m.id === ref.id);
            const area = {
                ...found.area,
                x: found.area.x + (moved ? moved.x - ref.x : 0),
                y: found.area.y + (moved ? moved.y - ref.y : 0),
            };
            const [a, b] = await openBoxIn(page, area);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1200);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(600);
            const inBox = () =>
                marchers(page).then((all) =>
                    all.filter(
                        (m) =>
                            sectionOf(m) === prefix &&
                            m.x >= a.x - 10 &&
                            m.x <= b.x + 10 &&
                            m.y >= a.y - 10 &&
                            m.y <= b.y + 10,
                    ),
                );
            const members = await inBox();
            if (members.length < 4) throw new Error("the box has no marchers");
            // The marcher in the middle of the front row, out on its own and dragged off
            const front = members
                .filter((m) => m.y > b.y - 20)
                .sort((m, n) => m.x - n.x);
            const out = front[Math.floor(front.length / 2)] ?? members[0];
            await page.keyboard.down("Control");
            await page.mouse.click(out.x, out.y);
            await page.keyboard.up("Control");
            await page.waitForTimeout(500);
            // Beside the box, not below it, where the floating editor won't cover them
            await quickDrag(page, out, { x: b.x + 70, y: (a.y + b.y) / 2 });
            await page.keyboard.press("Escape");
            await page.waitForTimeout(400);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(600);
            await tidy(page);
            this.member = (await inBox()).sort(
                (m, n) => m.y - n.y || m.x - n.x,
            )[0];
            this.a = a;
            this.b = b;
            // Wide enough for Close up's tooltip, which runs right of the editor's end
            return { box: await cropArea(page, area, 130, 40, 900) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const m = this.member;
            const rest = { x: m.x - 50, y: m.y - 40 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.6);
            await film.moveTo(page, rest, m, 0.5);
            await page.mouse.click(m.x, m.y);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            const close = await centerOf(
                page.getByTestId("shape-editor-close-up"),
            );
            // Rests on Close up until its tooltip names it, then clicks it
            await film.moveTo(page, m, close, 0.6);
            await page.waitForTimeout(900);
            await film.hold(1.2);
            await page.mouse.click(close.x, close.y);
            await film.hold(0.6);
            // Off the editor, so the pointer doesn't end on the button that slides under it
            const away = { x: this.b.x + 90, y: this.a.y + 10 };
            await film.moveTo(page, close, away, 0.6);
            await film.hold(1.2);
        },
    },
    {
        id: "shapes-box-editor",
        kind: "still",
        // An open 4 × 3 box's floating editor, both rows, menus closed
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX);
            await openBoxIn(page, area);
            return { box: grow(await editorBar(page).boundingBox(), 12) };
        },
    },
    {
        id: "shapes-layout-menu",
        kind: "still",
        // An open box in Grid with its Layout menu open: Full, Stagger, Rounded, Short back, Notched
        async setup({ page }) {
            const { area } = await startInArea(page, ...BOX, 420);
            await openBoxIn(page, area);
            await page.getByTestId("shape-layout-menu").click();
            await page.waitForTimeout(600);
            const bar = await editorBar(page).boundingBox();
            const menu = await page
                .getByTestId("shape-layout-menu-content")
                .boundingBox();
            return { box: grow(unionOf(bar, menu), 16) };
        },
    },
    {
        id: "shapes-ring",
        kind: "still",
        // R tapped over empty field with a section selected: the shape ring open around the pointer
        async setup({ page }) {
            const { prefix } = await start(page);
            const area = await emptyArea(page, prefix, 260, 260, 0);
            this.at = {
                x: area.x + area.width / 2,
                y: area.y + area.height / 2,
            };
            await page.mouse.move(this.at.x, this.at.y);
            await page.waitForTimeout(300);
            await page.keyboard.press("KeyR");
            await page.waitForTimeout(800);
            const ring = await page.getByTestId("shape-ring").boundingBox();
            return { box: grow(ring, 40) };
        },
        async perform({ overlay }) {
            await overlay.enable();
            await overlay.place(this.at.x, this.at.y);
        },
    },
    {
        id: "shapes-line-editor",
        kind: "still",
        // An open line with a corner: its floating editor's two rows, up to the Rows menu, so
        // the words stay readable on the page
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 140);
            const { x, y, width: w, height: h } = area;
            await page.keyboard.press("KeyL");
            await page.waitForTimeout(300);
            await clickPoints(page, [
                { x, y: y + h },
                { x: x + w * 0.4, y },
                { x: x + w, y },
            ]);
            await page.mouse.move(x + w * 0.4, y + 10);
            await page.waitForTimeout(900);
            const bar = grow(await editorBar(page).boundingBox(), 12);
            const rows = await page.getByTestId("shape-rows").boundingBox();
            return {
                box: { ...bar, width: rows.x + rows.width + 14 - bar.x },
            };
        },
    },
    {
        id: "shapes-arc-editor",
        kind: "still",
        // An open arc: the first half of its floating editor's first row, degrees to interval lock
        async setup({ page }) {
            const { area } = await startInArea(page, 300, 150);
            await page.getByTestId("shapes-tab-arc").click();
            await page.waitForTimeout(300);
            await quickDrag(
                page,
                { x: area.x, y: area.y + area.height },
                { x: area.x + area.width, y: area.y + area.height },
            );
            // The pointer on the arc's middle handle, so the editor shows at full strength
            const mid = await handleNear(page, {
                x: area.x + area.width / 2,
                y: area.y,
            });
            await page.mouse.move(mid.x, mid.y);
            await page.waitForTimeout(900);
            const bar = await editorBar(page).boundingBox();
            const lock = await page
                .getByTestId("shape-editor-interval-lock")
                .boundingBox();
            // Down to the first row's foot, so none of the second row shows
            const row = await page
                .getByTestId("shape-tool-readout-shape")
                .boundingBox();
            return {
                box: {
                    x: bar.x - 4,
                    y: bar.y - 4,
                    width: lock.x + lock.width + 14 - (bar.x - 4),
                    height: row.y + row.height + 2 - (bar.y - 4),
                },
            };
        },
    },
    {
        id: "shapes-curve-bend",
        kind: "clip",
        // An open curve through three points: its middle point is clicked, and one end of the
        // bar through it is dragged out, so the bend gets rounder
        async setup({ page }) {
            const { area } = await startInArea(page, 380, 170);
            const { x, y, width: w, height: h } = area;
            await page.getByTestId("shapes-tab-curve").click();
            await page.waitForTimeout(300);
            this.points = [
                { x, y: y + h },
                { x: x + w * 0.5, y },
                { x: x + w, y: y + h },
            ];
            await clickPoints(page, this.points);
            await page.mouse.move(x + w * 0.5, y + h + 40);
            await page.waitForTimeout(600);
            const editor = grow(await editorBar(page).boundingBox(), 16);
            return { box: await cropArea(page, area, 130, 40, 640, editor) };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const mid = await handleNear(page, this.points[1]);
            const rest = { x: mid.x + 60, y: mid.y + 90 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.4);
            await film.moveTo(page, rest, mid, 0.6);
            await page.mouse.click(mid.x, mid.y);
            await page.waitForTimeout(400);
            await film.hold(0.8);
            const o = await overlayNow(page);
            const bar = o?.barHandles ?? [];
            if (!bar.length) throw new Error("the point shows no bar");
            // The bar end on the right, dragged further out along the bar
            const end = [...bar].sort((p, q) => q.at.x - p.at.x)[0].at;
            const out = {
                x: mid.x + (end.x - mid.x) * 3.2,
                y: mid.y + (end.y - mid.y) * 3.2,
            };
            await film.moveTo(page, mid, end, 0.5);
            await film.drag(page, end, out, 1.2);
            await page.waitForTimeout(300);
            await film.hold(1.4);
        },
    },
    {
        id: "shapes-paste",
        kind: "clip",
        covers: ["apps/desktop/src/shapes/clipboard"],
        // A placed box copied, another section selected: Paste shows the box on them as an open
        // shape, and Place moves them onto its spots (#961)
        async setup({ page }) {
            const { bounds, prefix } = await start(page);
            const [a, b] = boxCorners(bounds);
            await page.keyboard.press("KeyB");
            await page.waitForTimeout(300);
            await quickDrag(page, a, b);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1200);
            // Placed, the box is selected whole: copy it
            await page.keyboard.press("Control+KeyC");
            await page.waitForTimeout(400);
            // The nearest other section that stands close together receives it
            const groups = new Map();
            for (const m of await marchers(page)) {
                const p = m.label.replace(/\d+$/, "");
                if (p !== prefix) groups.set(p, [...(groups.get(p) ?? []), m]);
            }
            const from = {
                x: bounds.x + bounds.width / 2,
                y: bounds.y + bounds.height / 2,
            };
            // A row of eight or more, clear of the box to its side: pasted, the row becomes a box
            const others = [...groups.entries()]
                .map(([p, ms]) => ({ prefix: p, ms, bounds: unionOf(...ms) }))
                .filter(
                    (g) =>
                        g.ms.length >= 8 &&
                        g.bounds.width <= 360 &&
                        g.bounds.height <= 20 &&
                        (g.bounds.x + g.bounds.width < bounds.x - 40 ||
                            g.bounds.x > bounds.x + bounds.width + 40),
                )
                .sort(
                    (g, h) =>
                        Math.hypot(
                            g.bounds.x + g.bounds.width / 2 - from.x,
                            g.bounds.y + g.bounds.height / 2 - from.y,
                        ) -
                        Math.hypot(
                            h.bounds.x + h.bounds.width / 2 - from.x,
                            h.bounds.y + h.bounds.height / 2 - from.y,
                        ),
                );
            if (!others.length)
                throw new Error("no second section to paste onto");
            const other = others[0];
            await selectSection(page, other.prefix);
            await tidy(page);
            const middle = {
                x: other.bounds.x + other.bounds.width / 2,
                y: other.bounds.y + other.bounds.height / 2,
            };
            this.rest = { x: middle.x + 40, y: middle.y - 150 };
            // Room for the pasted box around the row it lands on, and its floating editor under it
            const landing = {
                x: middle.x - 340,
                y: middle.y - 90,
                width: 680,
                height: 250,
            };
            return {
                box: inside(
                    grow(unionOf(bounds, a, b, other.bounds, landing), 50),
                    await fieldBox(page),
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await film.release();
            await overlay.enable();
            const rest = this.rest;
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.8);
            await page.keyboard.down("Control");
            await page.keyboard.press("KeyV");
            await film.hold(0.5);
            await page.keyboard.up("Control");
            await page.waitForTimeout(600);
            await tidy(page);
            await film.hold(1.6);
            await filmPlace(page, film, rest);
            await page.waitForTimeout(700);
            await film.hold(1.8);
        },
    },
    {
        id: "shapes-clipboard-card",
        kind: "still",
        covers: ["apps/desktop/src/shapes/clipboard"],
        // A section's positions copied, two of its marchers selected: the Clipboard card, opened
        // from the chip in the field's corner, says that with two selected the other spots stay
        // empty (#961)
        async setup({ page, around }) {
            const { prefix } = await start(page);
            await page.keyboard.press("Control+KeyC");
            await page.waitForTimeout(400);
            const ms = (await marchers(page)).filter(
                (m) => m.label.replace(/\d+$/, "") === prefix,
            );
            await page.mouse.click(ms[0].x, ms[0].y);
            await page.keyboard.down("Shift");
            await page.mouse.click(ms[1].x, ms[1].y);
            await page.keyboard.up("Shift");
            await page.waitForTimeout(500);
            await tidy(page);
            // Choosing the two showed the whole chip; a rested one opens the card itself
            const rested = page.getByTestId("clipboard-chip-rested");
            if (await rested.isVisible()) await rested.click();
            else await page.getByTestId("clipboard-chip-toggle").click();
            const card = page.getByTestId("clipboard-chip");
            await card.getByTestId("clipboard-section").waitFor();
            await page.mouse.move(5, 500);
            await page.waitForTimeout(300);
            return { box: await around(card, 10) };
        },
    },
    {
        id: "shapes-paste-mirrored",
        kind: "still",
        covers: [
            "apps/desktop/src/shapes/clipboard",
            "apps/desktop/src/shapes/tool/mirror.ts",
        ],
        // A section copied and pasted mirrored onto itself: its mirror image across the 50, the
        // pink mirror point with its line and name, and the floating editor's Mirror choice
        async setup({ page }) {
            const { bounds } = await start(page);
            await page.keyboard.press("Control+KeyC");
            await page.waitForTimeout(400);
            await page.keyboard.press("Control+Alt+KeyV");
            await page.getByTestId("shape-tool-readout").waitFor();
            await page.waitForTimeout(700);
            await tidy(page);
            const mirror = await page.evaluate(
                () =>
                    window.fieldTest?.shapeOverlay?.()?.mirror?.screen ?? null,
            );
            if (!mirror) throw new Error("no mirror point drawn");
            // The section's mirror image, across the upright line through the point
            const image = {
                x: 2 * mirror.x - (bounds.x + bounds.width),
                y: bounds.y,
                width: bounds.width,
                height: bounds.height,
            };
            const editor = await page
                .getByTestId("shape-tool-readout")
                .boundingBox();
            const field = await fieldBox(page);
            // The pointer on the mirror point keeps the floating editor solid, as when using it
            await page.mouse.move(mirror.x, mirror.y);
            await page.waitForTimeout(500);
            return {
                box: inside(
                    grow(
                        unionOf(bounds, image, editor, {
                            // The mirror line's name, at the top of the field
                            x: mirror.x - 60,
                            y: field.y,
                            width: 120,
                            height: 30,
                        }),
                        30,
                    ),
                    field,
                ),
            };
        },
    },
    {
        id: "shapes-rows-menu",
        kind: "still",
        // A line across the field split into two rows, one behind the drawn one, its Rows menu open
        async setup({ page }) {
            const { area } = await startInArea(page, 360, 90, 120);
            const a = { x: area.x, y: area.y + area.height };
            const b = { x: area.x + area.width, y: area.y + area.height };
            await page.keyboard.press("KeyL");
            await page.waitForTimeout(300);
            await quickDrag(page, a, b);
            await addRow(page, "far");
            // The pointer off the menu and the shape, so no tooltip shows
            await page.mouse.move(area.x - 30, area.y - 30);
            await page.waitForTimeout(700);
            const menu = await page
                .getByTestId("shape-rows-content")
                .boundingBox();
            const bar = await editorBar(page).boundingBox();
            return { box: inWindow(grow(unionOf(area, menu, bar), 24)) };
        },
    },
    {
        id: "shapes-rows-go-arc",
        kind: "still",
        // An arc with a row behind it in rings, the Rows menu's Rows go list open beside it
        async setup({ page }) {
            const { area } = await startInArea(page, 340, 150, 120);
            await page.getByTestId("shapes-tab-arc").click();
            await page.waitForTimeout(300);
            await quickDrag(
                page,
                { x: area.x, y: area.y + area.height },
                { x: area.x + area.width, y: area.y + area.height },
            );
            await addRow(page, "far");
            await clickOn(page, page.getByTestId("shape-choice-rowsGo"));
            const go = await page
                .getByTestId("shape-choice-rowsGo-content")
                .boundingBox();
            // The pointer resting on the picked way, as when choosing
            const rings = await centerOf(
                page.getByTestId("shape-choice-rowsGo-follow"),
            );
            await page.mouse.move(rings.x + 60, rings.y);
            await page.waitForTimeout(700);
            const menu = await page
                .getByTestId("shape-rows-content")
                .boundingBox();
            return { box: inWindow(grow(unionOf(area, menu, go), 24)) };
        },
    },
    {
        id: "shapes-rows-front-to-back",
        kind: "still",
        // A diagonal line with two rows behind it going Front to back: each marcher straight
        // back from the one on the drawn line, every row the same slant as the line
        async setup({ page }) {
            const { area } = await startInArea(page, 300, 200, 120);
            const a = { x: area.x, y: area.y + area.height };
            const b = { x: area.x + area.width, y: area.y + 70 };
            await page.keyboard.press("KeyL");
            await page.waitForTimeout(300);
            await quickDrag(page, a, b);
            await addRow(page, "far");
            await clickOn(page, page.getByTestId("shape-rows-add-far"));
            await pickRowsGo(page, "back");
            // Closes the Rows menu so the field shows the rows alone
            await clickOn(page, page.getByTestId("shape-rows"));
            await page.mouse.move(b.x + 40, b.y + 90);
            await page.waitForTimeout(700);
            // The line and its rows only: the editor bar isn't the point here
            const field = await fieldBox(page);
            return {
                box: inside(
                    grow(
                        { ...area, y: area.y - 20, height: area.height + 20 },
                        40,
                    ),
                    field,
                ),
            };
        },
    },
];

export default shots;
