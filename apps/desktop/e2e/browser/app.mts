import { expect, test, type CDPSession, type Page } from "@playwright/test";
import type { Show } from "./fixtures.mjs";
import { savedPositions } from "./positions.mjs";
import type { FieldTestLook } from "../../src/field/fieldTestApi";

/** Steps a user takes in the app, shared between specs. */

export type DrawnMarcher = {
    id: number;
    drillNumber: string;
    /** Where the dot is drawn, in field units (as the timeline stores them). */
    x: number;
    y: number;
    /** The dot's position in the viewport, for mouse actions. */
    screen: { x: number; y: number };
    /** False when the dot is scrolled out of the visible field. */
    onScreen: boolean;
    /** How it's drawn: shape, colors, and whether it and its label show. */
    look: FieldTestLook;
    /** Drawn dimmed, outside the isolated move; it can't be selected. */
    dimmed: boolean;
    /**
     * Drawn Not defined (a dashed edge): nothing decides its position on the count shown, no move
     * it's walking or arriving in, no Held hold (#478).
     */
    notDefined: boolean;
    /** Its label is drawn bold: a coordinate of its own is set on the count shown (#478). */
    labelBold: boolean;
};

// Helpers read the field only through the field test API
// (`window.fieldTest`, `src/field/fieldTestApi.ts`), so the scenarios run
// against any field renderer.

/**
 * Shows a workspace mode with the switch at the toolbar's end. Write (the mode a show opens in)
 * places performers; Animate has the cue tabs in the toolbar and the cue lanes on the timeline.
 */
export async function showWorkspaceMode(
    page: Page,
    mode: "write" | "animate" | "preview",
) {
    const segment = page.getByTestId(`workspace-view-${mode}`);
    // Where the touch title bar's row is narrow the switch is one button and a menu
    const menu = page.getByTestId("workspace-view-menu");
    if (await menu.isVisible()) {
        await menu.click();
        await page.getByTestId(`workspace-view-menu-${mode}`).click();
    } else await segment.click();
    await expect(segment).toHaveAttribute("aria-checked", "true");
}

/** Shows Animate: the cue tabs and the cue lanes. It opens on Position, the first tab (UI-36) */
export const showAnimate = (page: Page) => showWorkspaceMode(page, "animate");

/** The names of Animate's cue tabs, in their order */
export type CueTabName =
    | "Position"
    | "Posture"
    | "Facing"
    | "Equipment"
    | "Visible";

/** Opens one of Animate's cue tabs, with the mouse toolbar */
export async function openCueTab(page: Page, name: CueTabName) {
    const tab = page.getByRole("tab", { name, exact: true });
    // The touch toolbar folds its panel away on a tap on the open tab: leave an open one be
    const open =
        (await tab.getAttribute("aria-selected")) === "true" &&
        (await tab.getAttribute("aria-expanded")) === "true";
    if (!open) await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
}

/**
 * Picks a group in the who panel, and with `size` waits until that many are selected. The touch
 * layout has no who button: its Select tab's panel lists the groups, one kind at a time, and has
 * Select all for everyone; the tab that was open is opened again after.
 */
export async function pickWho(
    page: Page,
    name: string,
    { size, add = false }: { size?: number; add?: boolean } = {},
) {
    const button = page.getByTestId("who-button");
    const modifiers = add ? (["Shift"] as const) : [];
    if (await button.isVisible()) {
        await button.click();
        await page
            .getByTestId("who-panel")
            .getByRole("button", { name, exact: true })
            // A group picked before is listed again under the recent ones
            .first()
            .click({ modifiers: [...modifiers] });
    } else {
        // By its id: a tab's text there is its long and its short name together
        const open = page.getByRole("tab", { selected: true }).first();
        const select = page.getByRole("tab", { name: "Select", exact: true });
        const back =
            (await open.count()) > 0 ? await open.getAttribute("id") : null;
        const selectId = await select.getAttribute("id");
        await select.click();
        const panel = page.getByTestId("toolbar-panel");
        const selectBy = panel.getByRole("button", { name: /^Select by/ });
        await expect(selectBy).toBeVisible();
        if (name === "Everyone") {
            await panel
                .getByRole("button", { name: "Select all", exact: true })
                .click();
        } else {
            // The panel lists one kind of group at a time: sections, families or tags
            const group = panel
                .getByRole("button", { name: new RegExp(`^${name}`) })
                .first();
            for (const by of ["Section", "Family", "Tag"]) {
                if ((await group.count()) > 0) break;
                await selectBy.click();
                await page
                    .getByRole("button", { name: by, exact: true })
                    .click();
            }
            await group.click({ modifiers: [...modifiers] });
        }
        if (back && back !== selectId)
            await page.locator(`[id="${back}"]`).click();
    }
    if (size !== undefined)
        await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(size);
}

/**
 * Waits for the touch layout after `emulateTouchScreen`: its toolbar's one row at the top. (Not
 * the docked Inspector, which only Write has.)
 */
export const waitForTouchLayout = (page: Page) =>
    expect(page.getByTestId("touch-toolbar-row")).toBeVisible();

/** Whether this run lays the app out for touch (the `browser-touch` project) */
export const touchLayout = () => test.info().project.name === "browser-touch";

/**
 * The toolbar's tabs as someone reads them. Their text as drawn, not `textContent`: in the touch
 * layout a long name has a short one beside it that shows only where the row is narrow, and the
 * tab's accessible name is the long one. The touch layout's Select tab is left out (it is the
 * who button's place there), so a scenario names the same tabs on both layouts.
 */
export async function toolbarTabNames(page: Page): Promise<string[]> {
    const names = await page.getByRole("tab").allInnerTexts();
    return touchLayout() ? names.filter((name) => name !== "Select") : names;
}

/**
 * Steps the playhead to the selection's previous or next cue change (Animate). With a mouse its
 * buttons are on the timeline's transport; the touch transport has them in its "…" panel, which
 * stays open for the next step. Returns the control, to ask whether it is disabled.
 */
export async function changeStep(page: Page, to: "previous" | "next") {
    if (!touchLayout()) return page.getByTestId(`timeline-${to}-change`);
    const entry = page.getByTestId(`timeline-touch-${to}-change`);
    if (!(await entry.isVisible()))
        await page.getByTestId("timeline-touch-more").click();
    await expect(entry).toBeVisible();
    return entry;
}

/** Closes the touch transport's "…" panel, if it is open */
export async function closeTransportMore(page: Page) {
    const panel = page.getByTestId("timeline-touch-more-panel");
    if (await panel.isVisible()) await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
}

/**
 * Selects nobody. With a mouse, the who button's ✕; the touch layout has no who button, and a
 * tap on empty field clears the selection there (as a click does with a mouse).
 */
export async function clearSelection(page: Page) {
    const clear = page.getByTestId("who-clear");
    if (await clear.isVisible()) await clear.click();
    else await tap(page, await emptyFieldPoint(page));
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(0);
}

/** A point on the field's canvas with nothing over it, as far from every marcher as it gets */
export async function emptyFieldPoint(page: Page): Promise<Point> {
    const marchers = (await steadyMarchers(page)).map((m) => m.screen);
    const point = await page.evaluate((dots) => {
        const canvas = document.querySelector('[data-testid="fieldCanvas"]')!;
        const box = canvas.getBoundingClientRect();
        let best: { x: number; y: number; clear: number } | null = null;
        for (let i = 1; i < 12; i++)
            for (let j = 1; j < 8; j++) {
                const x = Math.round(box.x + (box.width * i) / 12);
                const y = Math.round(box.y + (box.height * j) / 8);
                // Nothing floats over it: no panel, readout or menu takes the tap
                const top = document.elementFromPoint(x, y);
                if (!top || !(top === canvas || canvas.contains(top))) continue;
                const clear = Math.min(
                    ...dots.map((dot) => Math.hypot(dot.x - x, dot.y - y)),
                    Infinity,
                );
                if (!best || clear > best.clear) best = { x, y, clear };
            }
        return best;
    }, marchers);
    if (!point || point.clear < 30)
        throw new Error("No empty spot on the field to tap");
    return { x: point.x, y: point.y };
}

/**
 * Opens the field's menu on a marcher, by the number drawn beside it: a right-click with a
 * mouse, a long press on a touch screen (docs/conventions/tablet-parity.md).
 */
export async function openFieldMenuOn(page: Page, drillNumber: string) {
    const marcher = (await steadyMarchers(page)).find(
        (m) => m.drillNumber === drillNumber,
    );
    if (!marcher?.onScreen)
        throw new Error(`${drillNumber} is not visible on the field`);
    if (touchLayout()) await longPress(page, marcher.screen);
    else
        await page.mouse.click(marcher.screen.x, marcher.screen.y, {
            button: "right",
        });
    await expect(page.getByTestId("field-menu")).toBeVisible();
}

/** Shows Animate with `tab` open, for a scenario about that kind of cue */
export async function showAnimateOn(page: Page, tab: CueTabName) {
    await showAnimate(page);
    await openCueTab(page, tab);
}

/** Waits until the field shows a page and its test API is installed. */
export const waitForField = (page: Page) =>
    page.waitForFunction(() => window.fieldTest?.pageId() != null);

/**
 * Waits until the field holds still on screen: its view, and where its
 * element sits. As a show opens, the field centers its view again once the
 * panels around it have settled (250 ms after it's ready, later on a slow
 * start), so a scenario that reads the zoom or where a marcher is drawn
 * before then works from the wrong view.
 */
export async function waitForSettledField(page: Page) {
    const read = () =>
        page.evaluate(() => {
            const box = document
                .querySelector('[data-testid="fieldCanvas"]')
                ?.getBoundingClientRect();
            let view: unknown = null;
            try {
                view = window.fieldTest?.viewport() ?? null;
            } catch {
                // No field drawn (no WebGL): only the element can move
            }
            return JSON.stringify([
                view,
                box ? [box.x, box.y, box.width, box.height] : null,
            ]);
        });
    let last = await read();
    let still = 0;
    // The same three reads in a row, 150 ms apart: past the 250 ms settle. A
    // big show opens slowly (as the fixture's other waits allow for)
    await expect
        .poll(
            async () => {
                await page.waitForTimeout(150);
                const now = await read();
                still = now === last ? still + 1 : 0;
                last = now;
                return still >= 3;
            },
            { intervals: [0], timeout: 20_000 },
        )
        .toBe(true);
}

/**
 * Reads the marchers drawn on the field, once the view isn't about to change: a field still at
 * its fit is fitted again a moment after a click that changed the timeline's height (selecting
 * someone in Animate adds the Selected row), and a press aimed at where a marcher was before
 * that would miss.
 */
export async function drawnMarchers(page: Page): Promise<DrawnMarcher[]> {
    await page.waitForFunction(() => {
        try {
            return window.fieldTest?.viewport().settling !== true;
        } catch {
            // No field drawn (no WebGL): nothing to wait for
            return true;
        }
    });
    return page.evaluate(() =>
        window.fieldTest!.marchers().map(({ label, ...marcher }) => ({
            ...marcher,
            drillNumber: label,
        })),
    );
}

/**
 * The marchers drawn, once they hold still on screen: two reads a few frames apart that agree.
 * For a press aimed at one of them. The field is fitted again when the timeline changes height
 * (a tab that shows other rows, a selection's own row), a frame or two after the change that
 * caused it, and a press aimed at where a marcher was before that lands beside it.
 */
export async function steadyMarchers(page: Page): Promise<DrawnMarcher[]> {
    const where = (all: DrawnMarcher[]) =>
        JSON.stringify(all.map((m) => [m.id, m.screen.x, m.screen.y]));
    let last = await drawnMarchers(page);
    for (let i = 0; i < 50; i++) {
        await page.waitForTimeout(80);
        const now = await drawnMarchers(page);
        if (where(now) === where(last)) return now;
        last = now;
    }
    throw new Error("The field never held still");
}

/** Screen pixels per field unit at the field's current zoom. */
export const canvasScale = (page: Page): Promise<number> =>
    page.evaluate(() => window.fieldTest!.viewport().zoom);

/** The field's selection, view, handles and gesture in progress, as the field test API reads them. */
export const readField = (page: Page) =>
    page.evaluate(() => {
        const field = window.fieldTest!;
        return {
            selection: field.selection(),
            viewport: field.viewport(),
            handles: field.handles(),
            activeGesture: field.activeGesture(),
        };
    });

/** Adds marchers through the sidebar form, then closes the sidebar. */
export async function createMarchers(
    page: Page,
    { quantity, section }: { quantity: number; section: string },
) {
    const before = (await drawnMarchers(page)).length;

    await page.locator("#sidebar-launcher-marchers").click();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const form = page.locator("#marcherForm");
    await form.getByRole("combobox").click();
    await page.getByRole("option", { name: section, exact: true }).click();
    await form
        .getByRole("spinbutton", { name: "Quantity" })
        .fill(`${quantity}`);
    await page.getByTestId("create-marcher-button").click();
    await page.locator("#sidebar-launcher-marchers").click();

    await expect
        .poll(async () => (await drawnMarchers(page)).length)
        .toBe(before + quantity);
}

/**
 * Waits until every marcher is drawn where the show file says it is at the
 * end of the selected page (`savedPositions`). Call it after any step that
 * changes positions or the page.
 */
export async function expectCanvasMatchesShow(show: Show) {
    const round = (value: number) => Math.round(value * 100) / 100;
    await expect
        .poll(async () => {
            const pageId = await show.page.evaluate(() =>
                window.fieldTest!.pageId(),
            );
            const saved = (await savedPositions(show, pageId)).map(
                ({ id, x, y }) => ({ id, x: round(x), y: round(y) }),
            );
            const drawn = (await drawnMarchers(show.page))
                .map(({ id, x, y }) => ({ id, x: round(x), y: round(y) }))
                .sort((a, b) => a.id - b.id);
            // On a mismatch the failure shows both sides.
            return JSON.stringify(drawn) === JSON.stringify(saved)
                ? "canvas matches the show file"
                : { pageId, drawn, saved };
        })
        .toBe("canvas matches the show file");
}

/** Clicks a marcher's dot; with `add`, adds it to the selection (Shift+click). */
export async function clickMarcher(
    page: Page,
    drillNumber: string,
    { add = false }: { add?: boolean } = {},
) {
    const marcher = (await steadyMarchers(page)).find(
        (drawn) => drawn.drillNumber === drillNumber,
    );
    if (!marcher?.onScreen)
        throw new Error(`${drillNumber} is not visible on the field`);
    if (add) await page.keyboard.down("Shift");
    await page.mouse.click(marcher.screen.x, marcher.screen.y);
    if (add) await page.keyboard.up("Shift");
}

/** The drill numbers of the marchers selected on the field. */
export const selectedDrillNumbers = (page: Page): Promise<string[]> =>
    page.evaluate(() => {
        const field = window.fieldTest!;
        const selected = new Set(field.selection());
        return field
            .marchers()
            .filter((marcher) => selected.has(marcher.id))
            .map((marcher) => marcher.label)
            .sort();
    });

/** Opens a marcher's row menu in the Marchers sidebar and picks an item. */
export async function marcherRowAction(
    page: Page,
    drillNumber: string,
    item: "Edit" | "Delete",
) {
    const sidebar = page.locator("#marcherListForm");
    if (!(await sidebar.isVisible()))
        await page.locator("#sidebar-launcher-marchers").click();
    // The row's menu button has no accessible name; it's the row's only button.
    await sidebar
        .getByText(drillNumber, { exact: true })
        .locator("xpath=../..")
        .getByRole("button")
        .click();
    await page.getByRole("button", { name: item, exact: true }).click();
}

/**
 * Waits until the app has made no database calls for `quietMs`, i.e. every
 * write a step started has finished. Lets a test act at a person's pace
 * instead of pressing the next key mid-write.
 */
export async function waitForIdle(page: Page, quietMs = 250) {
    await page.evaluate(() => {
        const w = window as any;
        if (w.__omIdle) return;
        const state = { inFlight: 0, last: performance.now() };
        w.__omIdle = state;
        for (const name of ["sqlProxy", "unsafeSqlProxy", "sqlReadBatch"]) {
            const original = w.electron[name];
            w.electron[name] = async (...args: unknown[]) => {
                state.inFlight++;
                try {
                    return await original(...args);
                } finally {
                    state.inFlight--;
                    state.last = performance.now();
                }
            };
        }
    });
    await page.waitForFunction(
        (quiet) => {
            const state = (window as any).__omIdle;
            return (
                state.inFlight === 0 && performance.now() - state.last > quiet
            );
        },
        quietMs,
        { polling: 50 },
    );
}

/**
 * Adds a page flag at the start of a measure: moves the playhead there with
 * the timeline's Go to field, then picks **Create page at playhead** from the playhead's
 * right-click menu. The new page runs from that beat to the next flag (or the
 * show's last page counts).
 */
export async function addPageAt(page: Page, measure: number) {
    await goTo(page, `m${measure}`);
    await page.getByTestId("timeline-playhead").click({ button: "right" });
    await page.getByTestId("timeline-add-page").click();
}

/** Moves the playhead with the timeline's Go to field ("m6" is measure 6). */
export async function goTo(page: Page, where: string) {
    await page.getByTestId("timeline-readout").click();
    const field = page.getByRole("textbox", {
        name: "Go to a page, measure or rehearsal mark",
    });
    await field.fill(where);
    await field.press("Enter");
}

/**
 * Says page `name` ("Page 1") is the one being worked on: its details button by the timeline's
 * readout, or the tablet layout's inspector heading.
 */
export const pageShown = (page: Page, name: string) =>
    page
        .getByRole("button", { name: `${name} details`, exact: true })
        .or(page.getByRole("heading", { name, exact: true }));

/**
 * Selects a page's box on the timeline ("Page 1"): the edit window is that
 * page's move, so drops and actions edit it.
 */
export async function selectPage(show: Show, pageName: string) {
    // The timeline's box, not an inspector section of the same name
    await show.page
        .getByRole("button", { name: pageName, exact: true })
        .and(show.page.locator("[data-timeline-range-page]"))
        .click();
    await expect(pageShown(show.page, pageName)).toBeVisible();
    await expectCanvasMatchesShow(show);
}

/**
 * Presses at a point in the viewport, drags by `by` screen pixels in `steps`
 * moves, and releases; `beforeRelease` runs with the button still down.
 */
export async function dragFrom(
    page: Page,
    from: { x: number; y: number },
    by: { x: number; y: number },
    {
        steps = 10,
        beforeRelease,
    }: { steps?: number; beforeRelease?: () => Promise<unknown> } = {},
) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps });
    await beforeRelease?.();
    await page.mouse.up();
}

/** Drags a marcher's dot by `by` screen pixels (see `dragFrom`). */
export async function dragMarcher(
    page: Page,
    drillNumber: string,
    by: { x: number; y: number },
    options?: Parameters<typeof dragFrom>[3],
) {
    const marcher = (await drawnMarchers(page)).find(
        (drawn) => drawn.drillNumber === drillNumber,
    );
    if (!marcher?.onScreen)
        throw new Error(`${drillNumber} is not visible on the field`);
    await dragFrom(page, marcher.screen, by, options);
}

/**
 * The cursor the field shows at a point in the viewport, as the browser reads
 * it. The one field reading outside the field test API: it's what the user
 * sees in the page, the same on any renderer, not a renderer internal.
 */
export const fieldCursorAt = (page: Page, at: { x: number; y: number }) =>
    page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return element ? getComputedStyle(element).cursor : null;
    }, at);

/** The tablet layout's inspector: "Marcher T2" for one, "2 Marchers" and their list for several */
async function inspectorMarchers(page: Page): Promise<string[]> {
    const single = page.getByText(/^Marcher \S+$/);
    if (await single.isVisible())
        return [(await single.innerText()).replace(/^Marcher /, "")];
    const several = page.getByText(/^\d+ Marchers$/);
    if (!(await several.isVisible())) return [];
    const list = await page
        .locator("p.font-mono")
        .filter({ hasText: /^[^,]+(, [^,]+)+$/ })
        .first()
        .innerText();
    return list.split(", ").sort();
}

/**
 * The drill numbers of the marchers the field's readout says are selected, sorted.
 */
export async function readoutMarchers(page: Page): Promise<string[]> {
    const readout = page.getByTestId("selection-readout");
    if (!(await readout.isVisible())) return inspectorMarchers(page);
    const numbers = await readout.getAttribute("data-drill-numbers");
    return (numbers ?? "").split(",").filter(Boolean).sort();
}

/**
 * Changes UI settings (localStorage), then reloads so the app reads them. The
 * app can save its settings while it starts, over the change: until the
 * reloaded app has them, it writes them again.
 */
export async function setUiSettings(
    page: Page,
    settings: Record<string, unknown>,
) {
    const write = () =>
        page.evaluate((settings) => {
            const key = "openmarch:uiSettings";
            const stored = JSON.parse(localStorage.getItem(key) ?? "{}");
            localStorage.setItem(
                key,
                JSON.stringify({ ...stored, ...settings }),
            );
        }, settings);
    const applied = () =>
        page.evaluate((settings) => {
            const stored = JSON.parse(
                localStorage.getItem("openmarch:uiSettings") ?? "{}",
            );
            return Object.entries(settings).every(
                ([key, value]) =>
                    JSON.stringify(stored[key]) === JSON.stringify(value),
            );
        }, settings);
    await expect
        .poll(
            async () => {
                await write();
                await page.reload();
                await waitForField(page);
                // Long enough for the app's start-up saves
                await page.waitForTimeout(500);
                return applied();
            },
            { intervals: [0], timeout: 30_000 },
        )
        .toBe(true);
    // As after the fixture's own load: the field centers its view again once it has settled
    await waitForSettledField(page);
}

/**
 * Opens the Settings window from the File tab, as a user does, and shows
 * `section`. In the browser target the window is a second page of the same
 * context (`fixtures.mts`); in Electron it's the app's own window.
 */
export async function openSettings(page: Page, section: string) {
    await page.getByRole("tab", { name: "File" }).click();
    const [settings] = await Promise.all([
        page.context().waitForEvent("page"),
        page.getByRole("button", { name: "App Settings" }).click(),
    ]);
    await settings.waitForLoadState("domcontentloaded");
    await settings
        .getByRole("navigation")
        .getByRole("button", { name: section, exact: true })
        .click();
    await expect(
        settings.getByRole("heading", { name: section, level: 1 }),
    ).toBeVisible();
    return settings;
}

// Touch and pen, sent through Chromium's own input (CDP), so the app gets the
// same pointer and touch events a tablet sends: `pointerType` "touch" or
// "pen", one pointer per finger, real contact sizes. Points are in viewport
// pixels. See docs/conventions/tablet-parity.md, section 5.

type Point = { x: number; y: number };

/**
 * How wide a fingertip touches, in CSS pixels. Real iPads report fingertips
 * 40–50 px wide in Safari, so the app can't tell a finger from a palm by its
 * size (docs/tablet-layout.md); the helpers press like a real finger.
 */
export const FINGERTIP_WIDTH = 48;

/** Runs `send` with a CDP session on the page, and detaches it after. */
async function withCdp<T>(
    page: Page,
    send: (cdp: CDPSession) => Promise<T>,
): Promise<T> {
    const cdp = await page.context().newCDPSession(page);
    try {
        return await send(cdp);
    } finally {
        await cdp.detach();
    }
}

/** The points `steps` moves along the way from `from` to `to`, `to` last. */
const along = (from: Point, to: Point, steps: number): Point[] =>
    Array.from({ length: steps }, (_, i) => ({
        x: from.x + ((to.x - from.x) * (i + 1)) / steps,
        y: from.y + ((to.y - from.y) * (i + 1)) / steps,
    }));

/**
 * Touches the screen with fingers: each step is where the fingers are, in
 * viewport pixels, finger `i` the same finger in every step. The first step
 * puts them down, each later one moves them, and then they all lift.
 * `holdMs` waits with the fingers down before they lift (a long press).
 */
export async function touchGesture(
    page: Page,
    steps: Point[][],
    { holdMs = 0 }: { holdMs?: number } = {},
) {
    if (steps.length === 0) throw new Error("A touch needs at least one step");
    await withCdp(page, async (cdp) => {
        const send = (
            type: "touchStart" | "touchMove" | "touchEnd",
            points: Point[],
        ) =>
            cdp.send("Input.dispatchTouchEvent", {
                type,
                touchPoints: points.map((p, id) => ({
                    x: p.x,
                    y: p.y,
                    radiusX: FINGERTIP_WIDTH / 2,
                    radiusY: FINGERTIP_WIDTH / 2,
                    force: 1,
                    id,
                })),
            });
        await send("touchStart", steps[0]);
        for (const points of steps.slice(1)) await send("touchMove", points);
        if (holdMs > 0) await page.waitForTimeout(holdMs);
        await send("touchEnd", []);
    });
}

/** Taps one finger at a point. */
export const tap = (page: Page, at: Point) => touchGesture(page, [[at]]);

/**
 * Taps two or more fingers at once (a two-finger tap undoes on iPad; three
 * fingers redo), at `at` and spread `spacing` px apart across.
 */
export function multiFingerTap(
    page: Page,
    at: Point,
    fingers: 2 | 3,
    { spacing = 60 }: { spacing?: number } = {},
) {
    const first = at.x - (spacing * (fingers - 1)) / 2;
    return touchGesture(page, [
        Array.from({ length: fingers }, (_, i) => ({
            x: first + i * spacing,
            y: at.y,
        })),
    ]);
}

/** Presses one finger at a point and holds it still for `ms` before lifting it. */
export const longPress = (
    page: Page,
    at: Point,
    { ms = 700 }: { ms?: number } = {},
) => touchGesture(page, [[at]], { holdMs: ms });

/** Drags one finger from `from` to `to` in `steps` moves. */
export const touchDrag = (
    page: Page,
    from: Point,
    to: Point,
    { steps = 10 }: { steps?: number } = {},
) => touchGesture(page, [[from], ...along(from, to, steps).map((p) => [p])]);

/**
 * Two fingers, `spread` px either side of a point across, move together by
 * `by` in `steps` moves.
 */
export function twoFingerPan(
    page: Page,
    at: Point,
    by: Point,
    { steps = 10, spread = 50 }: { steps?: number; spread?: number } = {},
) {
    const fingers = (p: Point) => [
        { x: p.x - spread, y: p.y },
        { x: p.x + spread, y: p.y },
    ];
    const to = { x: at.x + by.x, y: at.y + by.y };
    return touchGesture(page, [
        fingers(at),
        ...along(at, to, steps).map(fingers),
    ]);
}

/**
 * Two fingers either side of a point across, `from` px from it, spread or
 * close to `to` px from it in `steps` moves: apart zooms in, together out.
 */
export function pinch(
    page: Page,
    at: Point,
    { from, to, steps = 10 }: { from: number; to: number; steps?: number },
) {
    const fingers = (spread: number) => [
        { x: at.x - spread, y: at.y },
        { x: at.x + spread, y: at.y },
    ];
    return touchGesture(
        page,
        Array.from({ length: steps + 1 }, (_, i) =>
            fingers(from + ((to - from) * i) / steps),
        ),
    );
}

/** Drags a pen (an Apple Pencil) from `from` to `to` in `steps` moves. */
export async function penDrag(
    page: Page,
    from: Point,
    to: Point,
    { steps = 12 }: { steps?: number } = {},
) {
    await withCdp(page, async (cdp) => {
        const send = (
            type: "mousePressed" | "mouseMoved" | "mouseReleased",
            p: Point,
        ) =>
            cdp.send("Input.dispatchMouseEvent", {
                type,
                x: p.x,
                y: p.y,
                button: "left",
                buttons: type === "mouseReleased" ? 0 : 1,
                clickCount: type === "mouseMoved" ? 0 : 1,
                pointerType: "pen",
            });
        await send("mouseMoved", from);
        await send("mousePressed", from);
        for (const p of along(from, to, steps)) await send("mouseMoved", p);
        await send("mouseReleased", to);
    });
}

/**
 * Presses a pen (an Apple Pencil) at `at`, holds it for `ms`, moving to each
 * of `wander` in turn first, and lifts it where it ended.
 */
export async function penHold(
    page: Page,
    at: Point,
    { ms = 700, wander = [] }: { ms?: number; wander?: Point[] } = {},
) {
    await withCdp(page, async (cdp) => {
        const send = (
            type: "mousePressed" | "mouseMoved" | "mouseReleased",
            p: Point,
        ) =>
            cdp.send("Input.dispatchMouseEvent", {
                type,
                x: p.x,
                y: p.y,
                button: "left",
                buttons: type === "mouseReleased" ? 0 : 1,
                clickCount: type === "mouseMoved" ? 0 : 1,
                pointerType: "pen",
            });
        await send("mouseMoved", at);
        await send("mousePressed", at);
        for (const p of wander) await send("mouseMoved", p);
        await page.waitForTimeout(ms);
        await send("mouseReleased", wander.at(-1) ?? at);
    });
}

/**
 * Makes the page a touch screen until the returned stop is called: it reports
 * touch points and matches `(hover: none)` and `(pointer: coarse)`, so the
 * app's "auto" input mode lays itself out for touch. For a whole run, use the
 * `touchScreen` fixture option (the `browser-touch` project) instead. After stop,
 * `(hover: none)` stays for the rest of the page (Chromium); the coarse pointer goes.
 */
export async function emulateTouchScreen(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 5,
    });
    // Turn it off before letting go: detaching alone leaves the touch screen on.
    // Chromium still reports `(hover: none)` until the page closes; only the coarse
    // pointer and touch events go away.
    return async () => {
        await cdp.send("Emulation.setTouchEmulationEnabled", {
            enabled: false,
        });
        await cdp.detach();
    };
}
