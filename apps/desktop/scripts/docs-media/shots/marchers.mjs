// The Marchers chapter (guides/marchers/*).
import { addDemoFlags, giveFlag } from "../flags.mjs";
import { ensureSelected } from "../select.mjs";

/** Waits for the show's field, then goes to the end of Page 1 (two pages after home). */
async function toPage1(page, wait) {
    // The demo is a 0.1.7 show: confirm its conversion if the app asks
    for (let i = 0; i < 120; i++) {
        const ready = await page.evaluate(
            () => (window.fieldTest?.marchers().length ?? 0) > 0,
        );
        if (ready) break;
        const confirm = page.getByRole("button", { name: "Confirm" });
        if (await confirm.isVisible().catch(() => false))
            await confirm.click().catch(() => {});
        await wait(500);
    }
    await wait(1500);
    await page.keyboard.press("KeyE");
    await page.keyboard.press("KeyE");
    await wait(1500);
}

/** Each drawn marcher's screen point, by drill number. */
async function marchers(page) {
    const list = await page.evaluate(() =>
        window.fieldTest
            .marchers()
            .map((m) => ({ label: m.label, x: m.screen.x, y: m.screen.y })),
    );
    return new Map(list.map((m) => [m.label, m]));
}

/** The bounds of the named marchers' dots. */
function bounds(points) {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
    };
}

/** A box centered on `c`, `width` × `height`, kept inside the 1600 × 1000 window. */
function boxAround(c, width, height) {
    const x = Math.max(0, Math.min(1600 - width, c.x - width / 2));
    const y = Math.max(0, Math.min(1000 - height, c.y - height / 2));
    return { x, y, width, height };
}

const named = (all, labels) => labels.map((label) => all.get(label));
const range = (prefix, from, to) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** Selects the named marchers by Shift-clicking each (not filmed). */
async function shiftSelect(page, points, wait) {
    await page.keyboard.down("Shift");
    for (const p of points) await page.mouse.click(p.x, p.y);
    await page.keyboard.up("Shift");
    await ensureSelected(
        page,
        points.map((p) => p.label),
        wait,
    );
    await page.mouse.move(800, 950);
    await wait(500);
}

const openSidebarPanel = async (page, name, wait) => {
    await page.locator(`#sidebar button[title="${name}"]`).click();
    await wait(800);
};

/** The open sidebar panel, `height` tall from its top. */
async function sidebarPanel(page, height) {
    const b = await page.locator(".animate-scale-in").first().boundingBox();
    return {
        x: b.x - 16,
        y: b.y - 16,
        width: b.width + 32,
        height: Math.min(height, b.height + 32),
    };
}

/** The toolbar: its tabs and the open tab's tools. */
async function toolbar(page) {
    const list = await page
        .getByRole("tab", { name: "Alignment" })
        .locator("xpath=ancestor::*[@role='tablist'][1]");
    const tabs = await list.boundingBox();
    const panel = await page
        .locator("[role='tabpanel'][data-state='active']")
        .first()
        .boundingBox();
    const right = Math.max(tabs.x + tabs.width, panel.x + panel.width);
    return {
        x: tabs.x - 8,
        y: tabs.y - 8,
        width: Math.min(1270, right + 16) - (tabs.x - 8),
        height: panel.y + panel.height + 10 - (tabs.y - 8),
    };
}

/** Right-clicks a marcher and opens the field menu's Equipment submenu. */
async function openEquipmentMenu(page, point, wait) {
    await page.mouse.click(point.x, point.y, { button: "right" });
    await page.getByTestId("field-menu").waitFor();
    await page.getByTestId("field-menu-equipment").hover();
    await page.getByTestId("field-menu-equipment-content").waitFor();
    await wait(600);
}

/** Opens a family's submenu (`guard`, `brass`, `woodwinds`, `drums`) in the Equipment submenu. */
async function openFamily(page, family, wait) {
    await page.getByTestId(`field-menu-equipment-${family}`).hover();
    await page.getByTestId(`field-menu-equipment-${family}-content`).waitFor();
    await wait(500);
}

/** Selects the named marchers and gives them `entry` from a family's submenu (not filmed). */
async function setEquipment(page, labels, family, entry, wait) {
    const all = await marchers(page);
    const points = named(all, labels);
    await page.mouse.click(points[0].x, points[0].y);
    await shiftSelect(page, points.slice(1), wait);
    await openEquipmentMenu(page, points[0], wait);
    await openFamily(page, family, wait);
    await page.getByTestId(`field-menu-${entry}`).click();
    await wait(1200);
}

/** Waits for the Equipment lane, which appears with the show's first equipment change (not filmed). */
async function showEquipmentLane(page, wait) {
    await page.getByTestId("equipment-lane").waitFor();
    await wait(600);
}

/** Right-clicks a marcher and opens the field menu's Facing submenu. */
async function openFacingMenu(page, point, wait) {
    await page.mouse.click(point.x, point.y, { button: "right" });
    await page.getByTestId("field-menu").waitFor();
    await page.getByTestId("field-menu-facing").hover();
    await page.getByTestId("field-menu-facing-content").waitFor();
    await wait(600);
}

/** Selects the named marchers and turns them with a Facing submenu entry (not filmed). */
async function setFacing(page, labels, entry, wait) {
    const points = named(await marchers(page), labels);
    await page.mouse.click(points[0].x, points[0].y);
    await shiftSelect(page, points.slice(1), wait);
    await openFacingMenu(page, points[0], wait);
    await page.getByTestId(`field-menu-${entry}`).click();
    await wait(1200);
    await page.keyboard.press("Escape");
    await page.getByTestId("facing-lane").waitFor();
    // Escape let go of the selection too: select them again, so the lane shows their row
    await page.mouse.click(points[0].x, points[0].y);
    await shiftSelect(page, points.slice(1), wait);
    await wait(600);
}

/** Opens the first turn's popover in the Facing lane (double-click on its bar; not filmed). */
async function openTurnPopover(page, wait) {
    const bar = await page
        .locator(
            '[data-testid="facing-lane-turn"], [data-testid="facing-lane-hold"]',
        )
        .first()
        .boundingBox();
    await page.mouse.dblclick(
        bar.x + Math.min(20, bar.width / 2),
        bar.y + bar.height / 2,
    );
    await page.getByTestId("turn-popover").waitFor();
    await wait(600);
}

/** Sets the first turn in the Facing lane to take `counts` counts, in its popover (not filmed). */
async function setTurnCounts(page, counts, wait, close = true) {
    await openTurnPopover(page, wait);
    await page.getByTestId("turn-counts").fill(String(counts));
    await page.getByTestId("turn-counts").press("Enter");
    await wait(1200);
    if (close) {
        await page.keyboard.press("Escape");
        await wait(400);
    }
}

/** The pixels one count takes on the timeline now, from a page box's width and counts. */
const countWidth = (page) =>
    page.evaluate(() => {
        for (const box of document.querySelectorAll(
            "[data-timeline-range-page]",
        )) {
            const start = Number(box.getAttribute("data-timeline-range-start"));
            const end = Number(box.getAttribute("data-timeline-range-end"));
            const width = box.getBoundingClientRect().width;
            if (end > start && width > 0) return width / (end - start);
        }
        return 24.5;
    });

/** The field around `labels`, down to the bottom of the timeline. */
/** Clicks empty field, away from every marcher, so nobody is selected */
async function clearFieldSelection(page, wait) {
    const all = [...(await marchers(page)).values()];
    for (let y = 200; y <= 560; y += 40)
        for (let x = 300; x <= 1300; x += 40)
            if (all.every((m) => Math.hypot(m.x - x, m.y - y) > 40)) {
                await page.mouse.click(x, y);
                await wait(600);
                const left = await page.evaluate(
                    () => window.fieldTest?.selection().length ?? 0,
                );
                if (left === 0) return;
            }
    throw new Error("couldn't clear the selection");
}
async function fieldToTimeline(page, labels) {
    const pane = await page.getByTestId("timeline-pane").boundingBox();
    const b = bounds(named(await marchers(page), labels));
    const top = Math.max(0, b.top - 60);
    return {
        x: pane.x,
        y: top,
        width: pane.width,
        height: pane.y + pane.height - top,
    };
}

/** Hides the toasts an edit leaves, which would cover the timeline. */
const hideToasts = (page) =>
    page
        .locator("[data-sonner-toast]")
        .evaluateAll((els) =>
            els.forEach((e) => (e.style.visibility = "hidden")),
        )
        .catch(() => {});

/** Selects G6–G10 at the end of Page 1 and hides them from there with the field menu (not filmed). */
async function hideSabres(page, wait) {
    const points = named(await marchers(page), SABRES);
    await page.mouse.click(points[0].x, points[0].y);
    await shiftSelect(page, points.slice(1), wait);
    await page.mouse.click(points[0].x, points[0].y, { button: "right" });
    await page.getByTestId("field-menu").waitFor();
    await page.getByTestId("field-menu-hideFromPlayhead").click();
    await page.getByTestId("visible-lane").waitFor();
    await wait(1200);
    // Let go of them: a selected marcher off the field is drawn faint
    await page.keyboard.press("Escape");
    await page.mouse.move(800, 990);
    await wait(1000);
    await hideToasts(page);
}

/** Opens the field display bar's Show on field panel. */
async function openOverlays(page, wait) {
    await page.getByTestId("field-display-overlays").click();
    await wait(500);
}

/** Sets who Show on field's Equipment icons shows for (`changed`, `everyone`), leaving the panel open. */
async function setEquipmentIcons(page, value, wait) {
    await openOverlays(page, wait);
    await page.getByTestId("field-display-equipment-who").click();
    await wait(300);
    await page.getByTestId(`field-display-equipment-${value}`).click();
    await wait(800);
}

/**
 * The guard given sabres and tubas at the end of Page 1, at the field's normal zoom, with the
 * Equipment icons choice `value`: the field around them, nothing selected.
 */
async function equipmentIconsField(page, wait, value) {
    await toPage1(page, wait);
    await setEquipment(page, SABRES, "guard", "equipmentSabre", wait);
    await setEquipment(page, TUBAS, "brass", "equipmentTuba", wait);
    await page.keyboard.press("Escape");
    await setEquipmentIcons(page, value, wait);
    await page.keyboard.press("Escape");
    await page.mouse.move(800, 990);
    await wait(1000);
    await hideToasts(page);
    const all = await marchers(page);
    const b = bounds(named(all, [...SABRES, ...TUBAS]));
    const box = {
        x: b.left - 70,
        y: b.top - 50,
        width: b.right - b.left + 160,
        height: b.bottom - b.top + 90,
    };
    return { box };
}

const SABRES = range("G", 6, 10);
/** Guard who stand apart at the end of Page 1, for the Tuba */
const TUBAS = ["G14", "G19", "G22"];

/** The toolbar cut off just past `last`, so its tools show near full size. */
async function toolbarUpTo(page, last) {
    const bar = await toolbar(page);
    const end = await last.boundingBox();
    if (!end) return bar;
    return { ...bar, width: end.x + end.width + 16 - bar.x };
}

/** Switches the window to the tablet layout, as Settings › Touch & Input › Layout › Tablet does. */
async function toTablet(page, wait) {
    await page.evaluate(() => {
        localStorage.setItem("openmarch:inputMode", "touch");
        window.dispatchEvent(
            new StorageEvent("storage", {
                key: "openmarch:inputMode",
                newValue: "touch",
            }),
        );
    });
    await page
        .getByTestId("touch-modifier-buttons")
        .waitFor({ timeout: 10000 });
    await wait(1500);
}

const shots = [
    {
        id: "marchers-add-form",
        kind: "still",
        // The Add Marchers form, filled in for four trumpets
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await openSidebarPanel(page, "Marchers", wait);
            await page
                .getByRole("button", { name: "Add", exact: true })
                .click();
            await wait(800);
            await page
                .locator("#marcherForm input[type='number']")
                .first()
                .fill("4");
            await page
                .locator("#marcherForm button[role='combobox']")
                .first()
                .click();
            await wait(400);
            await page
                .getByRole("option", { name: "Trumpet", exact: true })
                .click();
            await wait(600);
            return { box: await sidebarPanel(page, 470) };
        },
    },
    {
        id: "marchers-select-box",
        kind: "clip",
        // A box drag selects a row; Shift-click adds one more marcher
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            const row = bounds(named(all, range("B", 1, 8)));
            return {
                box: boxAround(
                    {
                        x: (row.left + row.right) / 2,
                        y: (row.top + row.bottom) / 2,
                    },
                    760,
                    360,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const all = await marchers(page);
            const row = bounds(named(all, range("B", 1, 8)));
            const a = { x: row.left - 22, y: row.top - 18 };
            const b = { x: row.right + 22, y: row.bottom + 16 };
            const rest = { x: a.x - 60, y: a.y + 60 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, a, 0.5);
            await film.drag(page, a, b, 1.0);
            await film.hold(0.7);
            const u2 = all.get("U2");
            await film.moveTo(page, b, u2, 0.6);
            await page.keyboard.down("Shift");
            await film.hold(0.3);
            await page.mouse.down();
            await film.hold(0.1);
            await page.mouse.up();
            await film.hold(0.3);
            await page.keyboard.up("Shift");
            await film.hold(1.0);
        },
    },
    {
        id: "marchers-select-tool",
        kind: "still",
        // The Select bar at the field's top right with Lasso picked, and its tooltip naming the key
        covers: [
            "apps/desktop/src/components/canvas/display/SelectToolBar.tsx",
        ],
        async setup({ page, wait, around, union }) {
            await toPage1(page, wait);
            const bar = page.getByTestId("field-select-tool");
            const lasso = page.getByTestId("field-select-tool-lasso");
            await lasso.click();
            // Off and back on, so the tooltip opens from a hover rather than the click
            await page.mouse.move(800, 500);
            await wait(300);
            await lasso.hover();
            await wait(1500);
            const tip = page
                .locator("[data-radix-popper-content-wrapper]")
                .first();
            return {
                box: union(
                    await around(tip, 12),
                    await around(page.getByTestId("field-display-bar"), 12),
                    await around(bar, 12),
                ),
            };
        },
    },
    {
        id: "marchers-select-lasso",
        kind: "clip",
        // With Lasso picked on the Select bar, a drag on empty field draws a lasso around a curved group
        covers: ["apps/desktop/src/field/fieldSelectTool.ts"],
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await page.getByTestId("field-select-tool-lasso").click();
            const center = (await marchers(page)).get("G4");
            return { box: boxAround(center, 560, 360) };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const center = (await marchers(page)).get("G4");
            const points = Array.from({ length: 25 }, (_, i) => {
                const t = -Math.PI / 2 + (i / 24) * Math.PI * 2;
                return {
                    x: center.x + 90 * Math.cos(t),
                    y: center.y - 12 + 104 * Math.sin(t),
                };
            });
            const rest = { x: points[0].x + 120, y: points[0].y - 20 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, points[0], 0.5);
            await page.mouse.down();
            for (let i = 1; i < points.length; i++)
                await film.moveTo(page, points[i - 1], points[i], 0.06);
            await film.hold(0.2);
            await page.mouse.up();
            await film.hold(1.2);
        },
    },
    {
        id: "marchers-select-tab",
        kind: "still",
        // The Select tab: Select by Section, the section chips and Select all
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await page.getByRole("tab", { name: "Select" }).click();
            await wait(600);
            const all = page
                .locator("[role='tabpanel'][data-state='active']")
                .getByText("Select all", { exact: true })
                .last();
            return { box: await toolbarUpTo(page, all) };
        },
    },
    {
        id: "marchers-select-menu",
        kind: "still",
        // The field menu open on a trumpet at the end of Page 1, with its Select submenu (Select
        // same section, Section, Family, Tag, Holding) and Select same section highlighted
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            const trumpet = [...(await marchers(page)).values()].find((m) =>
                /^T\d+$/.test(m.label),
            );
            await page.mouse.click(trumpet.x, trumpet.y, { button: "right" });
            await page.getByTestId("field-menu").waitFor();
            await page.getByTestId("field-menu-select").hover();
            await page.getByTestId("field-menu-select-content").waitFor();
            await page.getByTestId("field-menu-selectSameSection").hover();
            await wait(500);
            await hideToasts(page);
            return {
                box: union(
                    await around(page.getByTestId("field-menu"), 12),
                    await around(
                        page.getByTestId("field-menu-select-content"),
                        12,
                    ),
                ),
            };
        },
    },
    {
        id: "marchers-coordinate-rounding",
        kind: "still",
        // The Coordinate Rounding menu open, X rounding to the field's lines, Y to whole steps,
        // the offset off
        uiSettings: {
            coordinateRounding: { toLinesX: true, nearestYSteps: 1 },
        },
        async setup({ page, wait, around, union }) {
            await toPage1(page, wait);
            const bar = await toolbar(page);
            await page
                .getByText("Coordinate Rounding", { exact: true })
                .click();
            await wait(600);
            const disable = page.getByRole("button", {
                name: "Disable Offset",
            });
            if (await disable.count()) {
                await disable.click();
                await wait(400);
            }
            const menu = await around(
                page.locator("[data-radix-popper-content-wrapper]").last(),
                12,
            );
            const both = union(bar, menu);
            return { box: { ...both, width: Math.min(both.width, 384) } };
        },
    },
    {
        id: "marchers-move-drag",
        kind: "clip",
        // Dragging a selected row back, then holding Shift for a fine adjustment
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            const row = named(all, range("B", 1, 8));
            await shiftSelect(page, row, wait);
            const b = bounds(row);
            return {
                box: boxAround(
                    { x: (b.left + b.right) / 2, y: b.top - 40 },
                    760,
                    400,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const all = await marchers(page);
            const grab = all.get("B4");
            const rest = { x: grab.x + 80, y: grab.y + 70 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, grab, 0.5);
            const back = { x: grab.x, y: grab.y - 90 };
            await film.drag(page, grab, back, 1.1);
            await film.hold(0.6);
            await page.keyboard.down("Shift");
            await film.hold(0.3);
            const across = { x: back.x + 120, y: back.y };
            await film.drag(page, back, across, 1.2);
            await film.hold(0.2);
            await page.keyboard.up("Shift");
            await film.hold(1.0);
        },
    },
    {
        id: "marchers-inspector",
        kind: "still",
        // The inspector's Arrange section, with eight marchers selected
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            await shiftSelect(page, named(all, range("B", 1, 8)), wait);
            await wait(600);
            const title = page.getByText("Arrange", { exact: true }).first();
            await title.evaluate((el) => el.scrollIntoView({ block: "start" }));
            await wait(400);
            const a = await title.boundingBox();
            const section = await page
                .getByTestId("arrange-section")
                .boundingBox();
            const top = a.y - 14;
            return {
                box: {
                    x: 1272,
                    y: top,
                    width: 322,
                    height: section.y + section.height + 16 - top,
                },
            };
        },
    },
    {
        id: "marchers-align",
        kind: "clip",
        // An arc of marchers aligned into a line (Alt+V)
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            const arc = named(all, range("T", 1, 12));
            await shiftSelect(page, arc, wait);
            const b = bounds(arc);
            return {
                box: boxAround(
                    {
                        x: (b.left + b.right) / 2 - 30,
                        y: (b.top + b.bottom) / 2,
                    },
                    500,
                    240,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            await page.mouse.move(1500, 960);
            await film.hold(0.6);
            await page.keyboard.down("Alt");
            await film.hold(0.2);
            await page.keyboard.press("KeyV");
            await film.hold(0.3);
            await page.keyboard.up("Alt");
            await film.hold(1.6);
        },
    },
    {
        id: "marchers-space",
        kind: "clip",
        // A line of marchers with uneven gaps spaced evenly between its ends (Shift+H)
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const labels = range("T", 1, 12);
            await shiftSelect(page, named(await marchers(page), labels), wait);
            await page.keyboard.press("Alt+KeyV");
            await wait(800);
            // Uneven gaps: two marchers in the middle of the line pulled sideways
            await page.keyboard.press("Escape");
            await wait(400);
            const line = named(await marchers(page), labels).sort(
                (m, n) => m.x - n.x,
            );
            for (const [m, dx] of [
                [line[3], 22],
                [line[7], -20],
            ]) {
                await page.mouse.move(m.x, m.y);
                await page.mouse.down();
                for (let i = 1; i <= 8; i++) {
                    await page.mouse.move(m.x + (dx * i) / 8, m.y);
                    await wait(30);
                }
                await page.mouse.up();
                await wait(500);
            }
            await page.keyboard.press("Escape");
            await wait(300);
            const now = named(await marchers(page), labels);
            await shiftSelect(page, now, wait);
            // A Shift-click on a marcher still selected from its drag takes it out again: add back
            // any of the twelve left out, so the whole line is selected
            for (let i = 0; i < 3; i++) {
                const missing = await page.evaluate((want) => {
                    const sel = new Set(window.fieldTest.selection());
                    return window.fieldTest
                        .marchers()
                        .filter((m) => want.includes(m.label) && !sel.has(m.id))
                        .map((m) => ({ x: m.screen.x, y: m.screen.y }));
                }, labels);
                if (missing.length === 0) break;
                await shiftSelect(page, missing, wait);
            }
            const b = bounds(now);
            return {
                box: boxAround(
                    { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 },
                    560,
                    200,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            await page.mouse.move(1500, 960);
            await film.hold(0.6);
            await page.keyboard.down("Shift");
            await film.hold(0.2);
            await page.keyboard.press("KeyH");
            await film.hold(0.4);
            await page.keyboard.up("Shift");
            await film.hold(1.8);
        },
    },
    {
        id: "marchers-move-pad",
        kind: "still",
        // The tablet layout's inspector with three marchers selected: the Move pad
        async setup({ page, wait, around }) {
            await toPage1(page, wait);
            await toTablet(page, wait);
            const all = await marchers(page);
            await page.keyboard.down("Shift");
            for (const label of ["B3", "B4", "B5"]) {
                const m = all.get(label);
                await page.mouse.click(m.x, m.y);
            }
            await page.keyboard.up("Shift");
            await page.mouse.move(5, 500);
            await wait(800);
            const pad = page.getByTestId("move-pad");
            await pad.evaluate((el) => el.scrollIntoView({ block: "center" }));
            await wait(500);
            return { box: await around(pad, 14) };
        },
    },
    {
        id: "marchers-tags",
        kind: "still",
        // The inspector's tag row for selected marchers: a tag, and the create, add and remove buttons
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            await shiftSelect(page, named(all, range("B", 1, 4)), wait);
            const create = page.getByRole("button", {
                name: "Create new tag with selected marchers",
            });
            await create.evaluate((el) =>
                el.scrollIntoView({ block: "center" }),
            );
            await wait(400);
            await create.click();
            await wait(500);
            await page.locator("#tag-name-input").fill("Soloists");
            await page.getByRole("button", { name: "Create Tag" }).click();
            await wait(1200);
            await page.mouse.move(800, 950);
            await create.evaluate((el) =>
                el.scrollIntoView({ block: "center" }),
            );
            await wait(500);
            const chip = await page
                .getByText("Soloists", { exact: true })
                .first()
                .boundingBox();
            const c = await create.boundingBox();
            const remove = await page
                .getByRole("button", {
                    name: "Remove selected marchers from tag",
                })
                .boundingBox();
            const parts = [chip, c, remove].filter(Boolean);
            const top = Math.min(...parts.map((p) => p.y)) - 12;
            const bottom = Math.max(...parts.map((p) => p.y + p.height)) + 14;
            return {
                box: { x: 1272, y: top, width: 322, height: bottom - top },
            };
        },
    },
    {
        id: "marchers-rotate",
        kind: "clip",
        // Turning a selected block with the rotate handle
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            const block = named(all, [
                ...range("U", 1, 4),
                ...range("B", 1, 8),
            ]);
            await shiftSelect(page, block, wait);
            const b = bounds(block);
            return {
                box: boxAround(
                    {
                        x: (b.left + b.right) / 2 - 30,
                        y: (b.top + b.bottom) / 2 - 20,
                    },
                    560,
                    420,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const handles = await page.evaluate(() =>
                window.fieldTest.handles(),
            );
            const rot = handles.rot;
            const center = {
                x: (handles.w.x + handles.e.x) / 2,
                y: (handles.n.y + handles.s.y) / 2,
            };
            const r = Math.hypot(rot.x - center.x, rot.y - center.y);
            const start = Math.atan2(rot.y - center.y, rot.x - center.x);
            const rest = { x: rot.x + 90, y: rot.y + 30 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, rot, 0.5);
            await page.mouse.down();
            let last = rot;
            const steps = 30;
            for (let i = 1; i <= steps; i++) {
                const a = start + (i / steps) * (Math.PI / 4);
                const p = {
                    x: center.x + r * Math.cos(a),
                    y: center.y + r * Math.sin(a),
                };
                await page.mouse.move(p.x, p.y);
                await film.frame();
                last = p;
            }
            await film.hold(0.3);
            await page.mouse.up();
            await page.mouse.move(last.x + 40, last.y + 40);
            await film.hold(1.2);
        },
    },
    {
        id: "marchers-pivot",
        kind: "clip",
        // Ctrl-dragging a selected block's pivot out of its center onto its corner marcher, then
        // turning around it
        async setup({ page, wait }) {
            await toPage1(page, wait);
            const all = await marchers(page);
            const block = named(all, [
                ...range("U", 1, 4),
                ...range("B", 1, 8),
            ]);
            await shiftSelect(page, block, wait);
            const b = bounds(block);
            return {
                box: boxAround(
                    {
                        x: (b.left + b.right) / 2 - 30,
                        y: (b.top + b.bottom) / 2 - 20,
                    },
                    620,
                    480,
                ),
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const pivot = await page.evaluate(() =>
                window.fieldTest.selectionPivot(),
            );
            const handles = await page.evaluate(() =>
                window.fieldTest.handles(),
            );
            // The marcher nearest the frame's back-left corner
            const block = named(await marchers(page), [
                ...range("U", 1, 4),
                ...range("B", 1, 8),
            ]);
            const near = (m) =>
                Math.hypot(m.x - handles.nw.x, m.y - handles.nw.y);
            const nearest = block.reduce((a, m) => (near(m) < near(a) ? m : a));
            const corner = { x: nearest.x, y: nearest.y };
            const rest = { x: pivot.screen.x + 60, y: pivot.screen.y + 50 };
            await page.mouse.move(rest.x, rest.y);
            await film.hold(0.3);
            await film.moveTo(page, rest, pivot.screen, 0.5);
            await page.keyboard.down("Control");
            await film.hold(0.3);
            await page.mouse.down();
            await film.moveTo(page, pivot.screen, corner, 0.9);
            await page.mouse.up();
            await page.keyboard.up("Control");
            await film.hold(0.6);
            // Turn a quarter around it with the round handle
            const rot = handles.rot;
            const r = Math.hypot(rot.x - corner.x, rot.y - corner.y);
            const start = Math.atan2(rot.y - corner.y, rot.x - corner.x);
            await film.moveTo(page, corner, rot, 0.5);
            await page.mouse.down();
            let last = rot;
            const steps = 36;
            for (let i = 1; i <= steps; i++) {
                const a = start + (i / steps) * (Math.PI / 2);
                const p = {
                    x: corner.x + r * Math.cos(a),
                    y: corner.y + r * Math.sin(a),
                };
                await page.mouse.move(p.x, p.y);
                await film.frame();
                last = p;
            }
            await film.hold(0.3);
            await page.mouse.up();
            await page.mouse.move(last.x + 40, last.y + 40);
            await film.hold(1.2);
        },
    },
    {
        id: "marchers-appearance",
        kind: "still",
        // The Appearance panel's Section tab with a style for one section, given a red fill and a
        // square shape
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await openSidebarPanel(page, "Appearance", wait);
            // The demo may come with section styles; add one only when it has none
            if (await page.getByText("No section styles defined yet").count()) {
                await page.getByText("Add Section Style").click();
                await wait(500);
                await page
                    .locator("[role='menuitem']:not([data-disabled])")
                    .first()
                    .click();
                await wait(800);
            }
            const panel = page.locator(".animate-scale-in").first();
            // A red fill, from the color picker's swatches
            await panel
                .getByText("Fill Color", { exact: true })
                .first()
                .click();
            await wait(500);
            await page.locator("[title='#D0021B']").first().click();
            await wait(300);
            await page.getByText("Save", { exact: true }).last().click();
            await wait(600);
            // A square dot
            await panel.getByRole("combobox").first().click();
            await wait(400);
            await page.getByRole("option").nth(2).click();
            await wait(1000);
            return { box: await sidebarPanel(page, 262) };
        },
    },
    {
        id: "marchers-hide-menu",
        kind: "still",
        // G6–G10 selected at the end of Page 1, the field menu open on G6 with Hide from playhead
        // under the pointer
        async setup({ page, wait, around }) {
            await toPage1(page, wait);
            const points = named(await marchers(page), SABRES);
            await page.mouse.click(points[0].x, points[0].y);
            await shiftSelect(page, points.slice(1), wait);
            await page.mouse.click(points[0].x, points[0].y, {
                button: "right",
            });
            await page.getByTestId("field-menu").waitFor();
            await page.getByTestId("field-menu-hideFromPlayhead").hover();
            await wait(600);
            // The menu's middle: Equipment and Facing above, Show from playhead below
            const menu = await around(page.getByTestId("field-menu"), 12);
            const from = await page
                .getByTestId("field-menu-equipment")
                .boundingBox();
            const to = await page
                .getByTestId("field-menu-showFromPlayhead")
                .boundingBox();
            const top = from.y - 12;
            return {
                box: {
                    x: menu.x,
                    y: top,
                    width: menu.width,
                    height: to.y + to.height + 12 - top,
                },
            };
        },
    },
    {
        id: "marchers-visible-lane",
        kind: "still",
        // G6–G10 hidden from the end of Page 1: gone from the field there, and the Visible lane
        // under the timeline with their row, Visible before and a striped Hidden bar from the
        // playhead on
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await hideSabres(page, wait);
            // The left of the timeline alone, so the lane's row reads at the guide's width (its
            // name, the Visible bar and the start of the Hidden one) and no drill number above is
            // cut in half
            const pane = await page.getByTestId("timeline-pane").boundingBox();
            return {
                box: {
                    x: pane.x,
                    y: pane.y,
                    width: Math.min(pane.width, 820),
                    height: pane.height,
                },
            };
        },
    },
    {
        id: "marchers-hidden-faint",
        kind: "still",
        // The same guard hidden, with Show on field › Hidden on: drawn faint where they stand, the
        // panel open beside them
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            await hideSabres(page, wait);
            await openOverlays(page, wait);
            await page.getByTestId("field-display-hidden").click();
            await page.mouse.move(800, 990);
            await wait(1000);
            const b = bounds(named(await marchers(page), SABRES));
            return {
                box: union(
                    {
                        x: b.left - 60,
                        y: b.top - 60,
                        width: b.right - b.left + 120,
                        height: b.bottom - b.top + 120,
                    },
                    await around(
                        page
                            .locator("[data-radix-popper-content-wrapper]")
                            .first(),
                        12,
                    ),
                ),
            };
        },
    },
    {
        id: "marchers-equipment-menu",
        kind: "still",
        // G6–G10 given sabres first, so Sabre is a recent item; then G14, G19 and G22 selected
        // and the field menu open on G14, with its Equipment submenu (their own instrument, the
        // recent Sabre, the families, Nothing) and the Brass family open
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            await setEquipment(page, SABRES, "guard", "equipmentSabre", wait);
            const all = await marchers(page);
            const picked = named(all, TUBAS);
            await page.mouse.click(picked[0].x, picked[0].y);
            await shiftSelect(page, picked.slice(1), wait);
            await openEquipmentMenu(page, picked[0], wait);
            await openFamily(page, "brass", wait);
            await page.getByTestId("field-menu-equipmentTuba").hover();
            await wait(400);
            await hideToasts(page);
            return {
                box: union(
                    await around(page.getByTestId("field-menu"), 12),
                    await around(
                        page.getByTestId("field-menu-equipment-content"),
                        12,
                    ),
                    await around(
                        page.getByTestId("field-menu-equipment-brass-content"),
                        12,
                    ),
                ),
            };
        },
    },
    {
        id: "marchers-equipment-lane",
        kind: "still",
        // G6–G10 given sabres and G14, G19 and G22 tubas at the end of Page 1: the S and Tu tags
        // by their drill numbers, and the Equipment lane shown from the Lanes menu, a row each
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setEquipment(page, SABRES, "guard", "equipmentSabre", wait);
            await setEquipment(page, TUBAS, "brass", "equipmentTuba", wait);
            await page.keyboard.press("Escape");
            await showEquipmentLane(page, wait);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            const all = await marchers(page);
            const b = bounds(named(all, [...SABRES, ...TUBAS]));
            // The field around those guard, down to the lane, without the inspector
            const pane = await page.getByTestId("timeline-pane").boundingBox();
            const lane = await page.getByTestId("equipment-lane").boundingBox();
            const top = Math.max(0, b.top - 40);
            return {
                box: {
                    x: pane.x,
                    y: top,
                    width: pane.width,
                    height: Math.min(1000, lane.y + lane.height + 8) - top,
                },
            };
        },
    },
    {
        id: "marchers-equipment-icons",
        kind: "still",
        // Changed only (the default): an icon after the drill numbers of the guard holding sabres
        // (Other, no icon of its own) and tubas, none on everyone else
        async setup({ page, wait }) {
            return await equipmentIconsField(page, wait, "changed");
        },
    },
    {
        id: "marchers-equipment-icons-everyone",
        kind: "still",
        // Everyone: the same guard, and every other performer's own instrument too
        async setup({ page, wait }) {
            return await equipmentIconsField(page, wait, "everyone");
        },
    },
    {
        id: "marchers-equipment-icons-on-dot",
        kind: "still",
        // Settings › Field › Icon place: Instead of the dot: the sabre and tuba icons where those
        // guard's dots were
        uiSettings: { equipmentIconPlace: "dot" },
        async setup({ page, wait }) {
            return await equipmentIconsField(page, wait, "changed");
        },
    },
    {
        id: "marchers-equipment-icons-on-number",
        kind: "still",
        // Settings › Field › Icon place: Instead of the drill number: the icons where those
        // guard's drill numbers were
        uiSettings: { equipmentIconPlace: "label" },
        async setup({ page, wait }) {
            return await equipmentIconsField(page, wait, "changed");
        },
    },
    {
        id: "marchers-equipment-icons-setting",
        kind: "still",
        // The Show on field panel open beside the field display bar, its Equipment icons menu
        // open: Holding something else (with its line saying what it means), Everyone, and the show's sections
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            await openOverlays(page, wait);
            await page.getByTestId("field-display-equipment-who").click();
            await wait(300);
            const bar = page.getByTestId("field-display-bar");
            const pop = page.getByTestId("field-display-overlays-panel");
            const menu = page.getByTestId("field-display-equipment-menu");
            return {
                box: union(
                    union(await around(bar, 12), await around(pop, 12)),
                    await around(menu, 12),
                ),
            };
        },
    },
    {
        id: "marchers-equipment-show-flags",
        kind: "still",
        // Two of the show's own flags handed out at the end of Page 1: G6–G10 carry the Opener
        // silk and G14, G19 and G22 the Closer silk, each icon the flag's picture
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await addDemoFlags(page);
            await giveFlag(page, SABRES, "Opener silk");
            await giveFlag(page, TUBAS, "Closer silk");
            await page.locator("#sidebar-launcher-props").click();
            await page.keyboard.press("Escape");
            await page.mouse.move(800, 990);
            await wait(1000);
            await hideToasts(page);
            const b = bounds(
                named(await marchers(page), [...SABRES, ...TUBAS]),
            );
            return {
                box: {
                    x: b.left - 70,
                    y: b.top - 50,
                    width: b.right - b.left + 160,
                    height: b.bottom - b.top + 90,
                },
            };
        },
    },
    {
        id: "marchers-equipment-drag",
        kind: "clip",
        // The Sabre cue for G6–G10 dragged four counts later in the Equipment lane: it moves in
        // whole counts, and the S tags leave the field because the playhead is now before it
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setEquipment(page, SABRES, "guard", "equipmentSabre", wait);
            await page.keyboard.press("Escape");
            await showEquipmentLane(page, wait);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            const pane = await page.getByTestId("timeline-pane").boundingBox();
            const all = await marchers(page);
            const b = bounds(named(all, SABRES));
            const top = Math.max(0, b.top - 60);
            return {
                box: {
                    x: pane.x,
                    y: top,
                    width: pane.width,
                    height: pane.y + pane.height - top,
                },
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const bar = await page
                .getByTestId("equipment-lane-cue")
                .first()
                .boundingBox();
            const grab = { x: bar.x + 40, y: bar.y + bar.height / 2 };
            await film.moveTo(page, { x: grab.x, y: grab.y - 120 }, grab, 0.6);
            await film.drag(
                page,
                grab,
                { x: grab.x + 4 * 24.5, y: grab.y },
                1.2,
            );
            await film.hold(1.5);
        },
    },
    {
        id: "marchers-equipment-edge",
        kind: "clip",
        // G6–G10 take sabres at the end of Page 1 and their flags back eight counts later. The Sabre
        // bar's right edge dragged four counts left: a change for four counts, after which they hold
        // their flags again. Then an undo puts it back
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setEquipment(page, SABRES, "guard", "equipmentSabre", wait);
            for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+KeyE");
            await wait(800);
            const all = await marchers(page);
            const points = named(all, SABRES);
            await page.mouse.click(points[0].x, points[0].y);
            await shiftSelect(page, points.slice(1), wait);
            await openEquipmentMenu(page, points[0], wait);
            await page.getByTestId("field-menu-equipmentUsual").click();
            await wait(1200);
            await page.keyboard.press("Escape");
            for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+KeyQ");
            await showEquipmentLane(page, wait);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            const pane = await page.getByTestId("timeline-pane").boundingBox();
            const b = bounds(named(await marchers(page), SABRES));
            const top = Math.max(0, b.top - 60);
            return {
                box: {
                    x: pane.x,
                    y: top,
                    width: pane.width,
                    height: pane.y + pane.height - top,
                },
            };
        },
        async perform({ page, film, overlay, wait }) {
            await overlay.enable();
            const bar = await page
                .getByTestId("equipment-lane-cue")
                .first()
                .boundingBox();
            const grab = {
                x: bar.x + bar.width - 2,
                y: bar.y + bar.height / 2,
            };
            await film.moveTo(page, { x: grab.x, y: grab.y - 120 }, grab, 0.6);
            await film.hold(0.6);
            await film.drag(
                page,
                grab,
                { x: grab.x - bar.width / 2, y: grab.y },
                1.2,
            );
            await film.hold(1.5);
            await page.keyboard.press("ControlOrMeta+z");
            await wait(300);
            await film.hold(1.5);
        },
    },
    {
        id: "marchers-facing-menu",
        kind: "still",
        // G6–G10 selected at the end of Page 1, the field menu open on G6 with its Facing submenu:
        // the four directions, the 45° turns and Angle…
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            const points = named(await marchers(page), SABRES);
            await page.mouse.click(points[0].x, points[0].y);
            await shiftSelect(page, points.slice(1), wait);
            await openFacingMenu(page, points[0], wait);
            await page.getByTestId("field-menu-facingSide2").hover();
            await wait(400);
            return {
                box: union(
                    await around(page.getByTestId("field-menu"), 12),
                    await around(
                        page.getByTestId("field-menu-facing-content"),
                        12,
                    ),
                ),
            };
        },
    },
    {
        id: "marchers-facing-lane",
        kind: "still",
        // G6–G10 facing side 2 by the end of Page 1, turning over the 4 counts before it: the Facing
        // lane's row with the striped turn (0° → 90°) leading into the
        // solid Side 2 bar
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setTurnCounts(page, 4, wait);
            // The playhead halfway through the turn: a click on the lane's empty top row there
            const turn = await page
                .getByTestId("facing-lane-turn")
                .first()
                .boundingBox();
            const lane = await page.getByTestId("facing-lane").boundingBox();
            await page.mouse.click(turn.x + turn.width / 2, lane.y + 6);
            await wait(1000);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            return { box: await fieldToTimeline(page, SABRES) };
        },
    },
    {
        id: "marchers-facing-stretch",
        kind: "clip",
        // G6–G10 turned to side 2, instantly, at the end of Page 1; the tab on the left of the cue's
        // diamond is pulled two counts left, and a 2-count turn grows in front of it, ending on the
        // same count
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            return { box: await fieldToTimeline(page, SABRES) };
        },
        async perform({ page, film, overlay, wait }) {
            const two = 2 * (await countWidth(page));
            await overlay.enable();
            const grip = await page
                .getByTestId("facing-lane-turn-tab")
                .first()
                .boundingBox();
            const grab = {
                x: grip.x + grip.width / 2,
                y: grip.y + grip.height / 2,
            };
            await film.moveTo(
                page,
                { x: grab.x - 60, y: grab.y - 120 },
                grab,
                0.6,
            );
            await film.hold(0.5);
            await film.drag(page, grab, { x: grab.x - two, y: grab.y }, 1.2);
            await film.hold(1.5);
        },
    },
    {
        id: "marchers-facing-keys",
        kind: "clip",
        // Three groups turn on their own: G6–G10 to side 2 over 2 counts and G14, G19 and G22 to
        // the back at once, both at the end of Page 1, then G1–G3 to side 1 four counts later.
        // Nothing selected, the Facing lane is one row of diamonds; a click on the shared one
        // selects both groups and shows their turns, and a Shift-click on the next adds G1–G3
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setTurnCounts(page, 2, wait);
            await setFacing(page, TUBAS, "facingBack", wait);
            for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+KeyE");
            await wait(600);
            await setFacing(page, range("G", 1, 3), "facingSide1", wait);
            await clearFieldSelection(page, wait);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            return {
                box: await fieldToTimeline(page, [
                    ...SABRES,
                    ...TUBAS,
                    ...range("G", 1, 3),
                ]),
            };
        },
        async perform({ page, film, overlay, wait }) {
            await overlay.enable();
            const keys = page.getByTestId("facing-lane-key");
            const shared = await keys.first().boundingBox();
            const at = {
                x: shared.x + shared.width / 2,
                y: shared.y + shared.height / 2,
            };
            await film.moveTo(page, { x: at.x - 80, y: at.y - 140 }, at, 0.7);
            await film.hold(0.6);
            await page.mouse.click(at.x, at.y);
            await wait(400);
            await film.hold(1.6);
            const next = await keys.nth(1).boundingBox();
            const to = {
                x: next.x + next.width / 2,
                y: next.y + next.height / 2,
            };
            await film.moveTo(page, at, to, 0.6);
            await page.keyboard.down("Shift");
            await film.hold(0.4);
            await page.mouse.click(to.x, to.y);
            await wait(400);
            await page.keyboard.up("Shift");
            await film.hold(2);
        },
    },
    {
        id: "marchers-facing-part",
        kind: "clip",
        // Editing part of a group (#1318, #1384): G6–G10 turn to side 2 over 2 counts at the end of
        // Page 1, and only G6–G8 are selected, so their row reads "3 of 5". The start of the turn
        // is dragged two counts left, its tag saying where it starts and how long it is: G6–G8
        // split off with a 4-count turn, and G9–G10 keep theirs in a dimmed row under it
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setTurnCounts(page, 2, wait);
            const points = named(await marchers(page), SABRES.slice(0, 3));
            await page.mouse.click(points[0].x, points[0].y);
            await shiftSelect(page, points.slice(1), wait);
            await page.getByTestId("facing-lane-row-part").waitFor();
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            return { box: await fieldToTimeline(page, SABRES) };
        },
        async perform({ page, film, overlay, wait }) {
            const two = 2 * (await countWidth(page));
            await overlay.enable();
            const name = await page
                .getByTestId("facing-lane-row-name")
                .boundingBox();
            const atName = {
                x: name.x + name.width / 2,
                y: name.y + name.height / 2,
            };
            await film.moveTo(
                page,
                { x: atName.x + 40, y: atName.y - 120 },
                atName,
                0.6,
            );
            await film.hold(1.2);
            const grip = await page
                .getByTestId("facing-lane-turn-start")
                .first()
                .boundingBox();
            const grab = {
                x: grip.x + grip.width / 2,
                y: grip.y + grip.height / 2,
            };
            await film.moveTo(page, atName, grab, 0.7);
            await film.hold(0.4);
            // Held at the end of the drag, so its tag can be read
            await page.mouse.down();
            await film.moveTo(page, grab, { x: grab.x - two, y: grab.y }, 1.2);
            await film.hold(1);
            await page.mouse.up();
            await wait(800);
            await hideToasts(page);
            await film.hold(2);
        },
    },
    {
        id: "marchers-facing-popover",
        kind: "still",
        // The turn popover for G6–G10's 2-count turn to side 2, opened by double-clicking the turn:
        // the dial, From 0°, To 90°, Counts 2 and the direction chips
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setTurnCounts(page, 2, wait, false);
            await page.mouse.move(800, 990);
            await wait(800);
            await hideToasts(page);
            return {
                box: union(
                    await around(page.getByTestId("turn-popover"), 12),
                    await around(page.getByTestId("facing-lane"), 4),
                ),
            };
        },
    },
    {
        id: "marchers-facing-move-count",
        kind: "still",
        // Move to count… on a Facing diamond (fork #1381): G6–G10's 2-count turn to side 2 at the
        // end of Page 1; the top row's diamond focused, F2 opens the Move field, and "2.2" typed
        // in it says where that lands
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setTurnCounts(page, 2, wait);
            await page.mouse.move(800, 990);
            await wait(600);
            await hideToasts(page);
            await page.getByTestId("facing-lane-key").first().focus();
            await page.keyboard.press("F2");
            await page.getByTestId("facing-move-popover").waitFor();
            await wait(400);
            await page.getByTestId("facing-move-input").fill("2.2");
            await wait(600);
            // From the lane's names to just past the field, so the text in it reads at page width
            const pop = await page
                .getByTestId("facing-move-popover")
                .boundingBox();
            const lane = await page.getByTestId("facing-lane").boundingBox();
            const top = pop.y - 12;
            return {
                box: {
                    x: lane.x,
                    y: top,
                    width: pop.x + pop.width + 60 - lane.x,
                    height: lane.y + lane.height + 4 - top,
                },
            };
        },
    },
    {
        id: "marchers-facing-field",
        kind: "still",
        // On the field at the end of Page 1 with Show facing on (fork #1316): G6–G10's carets
        // point to side 2 and G14, G19 and G22's to the back; everyone else's to the front
        async setup({ page, wait }) {
            await toPage1(page, wait);
            await setFacing(page, SABRES, "facingSide2", wait);
            await setFacing(page, TUBAS, "facingBack", wait);
            await page.keyboard.press("Escape");
            await openOverlays(page, wait);
            await page.getByTestId("field-display-facing").click();
            await page.keyboard.press("Escape");
            await page.mouse.move(800, 990);
            await wait(1000);
            await hideToasts(page);
            const b = bounds(
                named(await marchers(page), [...SABRES, ...TUBAS]),
            );
            return {
                box: {
                    x: b.left - 70,
                    y: b.top - 50,
                    width: b.right - b.left + 160,
                    height: b.bottom - b.top + 90,
                },
            };
        },
    },
    {
        id: "marchers-facing-setting",
        kind: "still",
        // The Show on field panel beside the field display bar, Facing on (fork #1316)
        async setup({ page, wait, union, around }) {
            await toPage1(page, wait);
            await openOverlays(page, wait);
            await page.getByTestId("field-display-facing").click();
            await wait(800);
            const bar = page.getByTestId("field-display-bar");
            const pop = page.getByTestId("field-display-overlays-panel");
            return { box: union(await around(bar, 12), await around(pop, 12)) };
        },
    },
];

export default shots;
