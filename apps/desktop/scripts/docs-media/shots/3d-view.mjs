// cspell:words filechooser Khronos
// The 3D View and props chapter (guides/3d-view/*).
//
// The 3D View is a window of its own: `open3d` opens it, sizes it to the capture window and
// waits for the scene to draw; a shot returns `{ box, target: view }` to film it. Props are
// drawn in the editor window with the Props panel's tools.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { addDemoFlags, giveFlag } from "../flags.mjs";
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

/** Closes notices that would sit over a picture (the low-quality notices, toasts). */
async function tidy(page) {
    for (let i = 0; i < 2; i++)
        await page
            .getByRole("button", { name: "Got it" })
            .first()
            .click({ timeout: 1500 })
            .catch(() => {});
    await page
        .locator("[data-sonner-toast]")
        .evaluateAll((els) =>
            els.forEach((e) => (e.style.visibility = "hidden")),
        )
        .catch(() => {});
}

/** A quick drag for setting things up off camera. */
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
}

/** Opens the 3D View, sizes it like the editor window, waits for it to draw; returns its page. */
async function open3d({ app, page, window: size, wait, log }) {
    await tidy(page);
    const opened = app.waitForEvent("window");
    await page.getByRole("button", { name: "Open 3D View" }).click();
    const view = await opened;
    const logs = [];
    view.on("console", (m) => logs.push(m.text()));
    await view.waitForLoadState("domcontentloaded");
    await app.evaluate(({ BrowserWindow }, s) => {
        const w = BrowserWindow.getAllWindows().find((x) =>
            x.getURL().includes("view=3d"),
        );
        w.setContentBounds({ x: 0, y: 0, ...s });
        w.show();
        w.focus();
    }, size);
    await app.evaluate(({ BrowserWindow }) => {
        for (const w of BrowserWindow.getAllWindows())
            w.webContents.setBackgroundThrottling(false);
    });
    await view.getByTestId("view3d-scene").waitFor({ timeout: 60000 });
    // What draws the scene: the GPU's name, or SwiftShader (the Human eye lens needs the GPU)
    const renderer = await view.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl2");
        const info = gl?.getExtension("WEBGL_debug_renderer_info");
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    log?.(`3D View renderer: ${renderer}`);
    const baked = async (count) => {
        for (
            let i = 0;
            i < 120 && logs.filter((l) => l.includes("baked")).length < count;
            i++
        )
            await wait(500);
    };
    await baked(1);
    // The stadium, crowd and field detail load after the marchers: wait for the loading notice to go
    await view
        .getByTestId("view3d-loading-indicator")
        .waitFor({ state: "detached", timeout: 60000 })
        .catch(() => log?.("3D View still loading after 60 s"));
    await wait(2500);
    await tidy(view);
    // The pointer off the scene, so no hover shows
    await view.mouse.move(size.width - 4, size.height / 2);
    await wait(800);
    return { view, baked };
}

/** Opens the Cameras panel and the nth camera's settings; returns the settings. */
async function openCameraSettings(view, wait, n) {
    await view.getByTestId("view3d-camera-menu").click();
    await wait(400);
    await view.getByTestId("view3d-camera-edit").click();
    await view.getByTestId("view3d-cameras-panel").waitFor();
    await view.getByTestId("view3d-camera-settings-toggle").nth(n).click();
    const settings = view.getByTestId("view3d-camera-settings");
    await settings.waitFor();
    return settings;
}

/**
 * Gives the press box (the camera the 3D View opens on) the Camera lens and closes the panel:
 * with Human eye a drag turns the head and the wheel narrows the eye, and these shots show the
 * view moving. Camera is already its default; this keeps the shots right if that changes.
 */
async function pressBoxAsCamera(view, wait) {
    await openCameraSettings(view, wait, 0);
    await view.getByTestId("view3d-camera-lens-type-camera").click();
    await wait(600);
    await view.getByRole("button", { name: "Close cameras" }).click();
    // The lens blends out as the view settles at the camera again
    await wait(2500);
}

/** Turns the input overlay on in another window, framed on `box`. */
const overlayIn = (target, box) =>
    target.evaluate((f) => {
        window.__docsOverlay.setFrame(f);
        window.__docsOverlay.enable();
    }, box);

/** Field units to screen points, from the marchers on screen (the field is drawn without rotation). */
async function fieldToScreen(page) {
    const ms = await page.evaluate(() =>
        window.fieldTest
            .marchers()
            .filter((m) => m.onScreen)
            .map((m) => ({ fx: m.x, fy: m.y, ...m.screen })),
    );
    const a = ms.reduce((p, m) => (m.fx < p.fx ? m : p));
    const b = ms.reduce((p, m) => (m.fx > p.fx ? m : p));
    const c = ms.reduce((p, m) => (m.fy < p.fy ? m : p));
    const d = ms.reduce((p, m) => (m.fy > p.fy ? m : p));
    const sx = (b.x - a.x) / (b.fx - a.fx);
    const sy = (d.y - c.y) / (d.fy - c.fy);
    return ({ x, y }) => ({
        x: a.x + (x - a.fx) * sx,
        y: c.y + (y - c.fy) * sy,
    });
}

/** The field's properties (steps, center front point). */
async function fieldProperties(page) {
    const { rows } = await page.evaluate(() =>
        window.electron.sqlProxy(
            "select json_data from field_properties",
            [],
            "all",
        ),
    );
    return JSON.parse(rows[0].json_data ?? rows[0][0]);
}

/**
 * Where a riser goes in open field behind the band: a rectangle `widthSteps` × `depthSteps`
 * centred `back` steps behind the front sideline and `side` steps from the 50 (field units).
 */
async function riserSpot(page, { back = 73, side = -20 } = {}) {
    const fp = await fieldProperties(page);
    const pps = fp.width / 160;
    return {
        pps,
        center: {
            x: fp.centerFrontPoint.xPixels + side * pps,
            y: fp.centerFrontPoint.yPixels - back * pps,
        },
    };
}

/** Opens the Props panel if it isn't open. */
async function propsPanel(page) {
    if (
        !(await page
            .getByRole("button", { name: "Rectangle" })
            .isVisible()
            .catch(() => false))
    ) {
        await page.locator("#sidebar-launcher-props").click();
        await page.waitForTimeout(500);
    }
}

/** The guard's drill numbers (G…) on screen, left to right. */
async function guardByX(page) {
    const guard = await page.evaluate(() =>
        window.fieldTest
            .marchers()
            .filter((m) => m.onScreen && /^G\d+$/.test(m.label))
            .map((m) => ({ label: m.label, x: m.screen.x })),
    );
    if (guard.length < 4) throw new Error("the guard isn't on the field");
    return guard.sort((a, b) => a.x - b.x).map((m) => m.label);
}

const items = (page) => page.evaluate(() => window.fieldTest.items?.() ?? []);

/** A chair model from the import tests (Khronos glTF sample, CC0) */
const CHAIR_GLB = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../src/showAssets/modelImport/__test__/fixtures/SheenChair.glb",
);
/** A flat test-pattern model from the import tests (Khronos glTF sample, CC0) */
const PATTERN_GLB = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../src/showAssets/modelImport/__test__/fixtures/TextureCoordinateTest.glb",
);

/**
 * Imports the chair through the Props panel's Import… and waits for its review; with `add`, adds
 * it to the show as "Chair" and waits for its tile under Imported.
 */
async function importChair(
    page,
    { add = false, file = CHAIR_GLB, name = "Chair" } = {},
) {
    await propsPanel(page);
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("import-model-tile").click();
    await (await chooser).setFiles(file);
    const review = page.getByTestId("model-import-review");
    await review
        .getByTestId("model-import-picture")
        .waitFor({ timeout: 60_000 });
    await page.waitForFunction(
        () => !document.querySelector('[aria-label="Preparing the model…"]'),
        null,
        { timeout: 60_000 },
    );
    if (!add) return;
    await review.getByTestId("model-import-name").fill(name);
    await review.getByTestId("model-import-add").click();
    await page
        .getByRole("button", { name: `Place ${name}` })
        .waitFor({ timeout: 30_000 });
}

/** Sets a number field in the Edit Prop panel. */
/**
 * Types into a prop's Width, Depth or Height box. A number is meters; text is typed as it is
 * (`20'`). The boxes show the show's units, and a bare number would be feet or inches there.
 */
async function setPropField(page, label, value) {
    const input = page.getByLabel(label, { exact: true }).first();
    await input.fill(typeof value === "number" ? `${value} m` : value);
    await input.press("Enter");
    await page.waitForTimeout(600);
}

/**
 * Draws a rectangle prop (8 × 3 steps) behind the band at the start of page 2, off camera,
 * and returns its item. With `height` and `color`, sets them too.
 */
async function drawRiser(page, { height, color, name } = {}) {
    await seekInPage(page, 2, 0.02);
    const toScreen = await fieldToScreen(page);
    const { pps, center } = await riserSpot(page);
    await propsPanel(page);
    const had = new Set((await items(page)).map((i) => i.id));
    await page.getByRole("button", { name: "Rectangle" }).click();
    await page.waitForTimeout(300);
    await quickDrag(
        page,
        toScreen({ x: center.x - 4 * pps, y: center.y - 1.5 * pps }),
        toScreen({ x: center.x + 4 * pps, y: center.y + 1.5 * pps }),
    );
    let item;
    for (let i = 0; i < 20 && !item; i++) {
        item = (await items(page)).find((it) => !had.has(it.id));
        if (!item) await page.waitForTimeout(250);
    }
    if (!item) throw new Error("the prop wasn't drawn");
    const index = (await items(page)).findIndex((it) => it.id === item.id);
    if (height !== undefined || name) {
        await propsPanel(page);
        await page
            .getByRole("button", { name: "Edit prop" })
            .nth(index)
            .click();
        await page.waitForTimeout(500);
        if (name) {
            const input = page.getByLabel("Name", { exact: true }).first();
            await input.fill(name);
            await input.press("Enter");
            await page.waitForTimeout(400);
        }
        if (height !== undefined) await setPropField(page, "Height", height);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
    }
    if (color)
        await page.evaluate(
            ([c, id]) =>
                window.electron.sqlProxy(
                    "update items set color = ? where marcher_id = ?",
                    [c, id],
                    "run",
                ),
            [color, item.id],
        );
    return { item, index };
}

/** A bright amber, so the prop stands out from the field in both themes. */
const AMBER = "rgba(255, 184, 0, 1)";

/**
 * The open sidebar panel, cropped to its content: the panel runs the window's full height, so
 * the box ends a little below its lowest control.
 */
async function sidebarPanelBox(page) {
    const box = await page
        .locator("div.backdrop-blur-32.absolute.z-40")
        .first()
        .evaluate((panel) => {
            const r = panel.getBoundingClientRect();
            let bottom = r.top;
            for (const el of panel.querySelectorAll("*")) {
                const b = el.getBoundingClientRect();
                if (b.height > 0 && b.height < r.height - 40)
                    bottom = Math.max(bottom, b.bottom);
            }
            // A scrolled list's rows run on past the panel: stop at its edge
            return {
                x: r.left,
                y: r.top,
                width: r.width,
                bottom: Math.min(bottom, r.bottom - 24),
            };
        });
    return {
        x: Math.max(0, box.x - 12),
        y: Math.max(0, box.y - 12),
        width: box.width + 24,
        height: box.bottom - box.y + 36,
    };
}

/** The front ensemble view, opened from its row at the top of the Marchers panel. */
async function frontEnsembleView(page) {
    for (let i = 0; i < 4; i++) {
        if (await frontEnsembleViewOpen(page)) return;
        const row = page.getByTestId("front-ensemble-summary");
        if (await row.isVisible().catch(() => false))
            await row.getByRole("button").click();
        else await page.locator("#sidebar-launcher-marchers").click();
        await page.waitForTimeout(700);
    }
}

/** Whether the front ensemble view is showing: its presets in the body (no pit) or header */
async function frontEnsembleViewOpen(page) {
    for (const id of ["pit-preset-start", "pit-presets-button"])
        if (
            await page
                .getByTestId(id)
                .isVisible()
                .catch(() => false)
        )
            return true;
    return false;
}

/**
 * Applies a front ensemble preset, with its players: from the view's body while the show has no
 * pit, otherwise from the header's popover.
 */
async function applyPitPreset(page, size) {
    await frontEnsembleView(page);
    const start = page.getByTestId("pit-preset-start");
    if (await start.isVisible().catch(() => false)) {
        await start.getByTestId(`pit-preset-card-${size}`).click();
        await start.getByRole("button", { name: "Use this preset" }).click();
    } else {
        await page.getByTestId("pit-presets-button").click();
        const popover = page.getByRole("dialog", { name: "Presets" });
        await popover.getByTestId(`pit-preset-${size}`).click();
        await popover.getByRole("button", { name: "Apply" }).click();
    }
    await page.waitForTimeout(2500);
}

/** Closes the sidebar panel the front ensemble view lives in. */
async function closeMarchersPanel(page) {
    for (let i = 0; i < 3; i++) {
        const open =
            (await frontEnsembleViewOpen(page)) ||
            (await page
                .getByTestId("front-ensemble-summary")
                .isVisible()
                .catch(() => false));
        if (!open) return;
        await page.locator("#sidebar-launcher-marchers").click();
        await page.waitForTimeout(600);
    }
}

/** Zooms the field `steps` wheel notches about a screen point (ctrl-wheel, as a trackpad pinch). */
async function zoomFieldAt(page, at, steps) {
    await page.evaluate(
        ([x, y, n]) => {
            const target = document.elementFromPoint(x, y);
            for (let i = 0; i < n; i++)
                target.dispatchEvent(
                    new WheelEvent("wheel", {
                        deltaY: -100,
                        ctrlKey: true,
                        clientX: x,
                        clientY: y,
                        bubbles: true,
                        cancelable: true,
                    }),
                );
        },
        [at.x, at.y, steps],
    );
    await page.waitForTimeout(1200);
}

/**
 * A clip of one camera gesture in the 3D View, from the press box a few pages in, cropped to
 * the middle of the window (without the overlay's corners). `gesture(view, film, center)`
 * performs it.
 */
const viewClip = (gesture) => ({
    async setup(ctx) {
        await seekInPage(ctx.page, 3, 0.5);
        const { view } = await open3d(ctx);
        await pressBoxAsCamera(view, ctx.wait);
        await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
        await ctx.wait(800);
        this.view = view;
        const b = ctx.whole;
        return {
            box: {
                x: 160,
                y: 110,
                width: b.width - 320,
                height: b.height - 220,
            },
            target: view,
        };
    },
    async perform({ film, box }) {
        await overlayIn(this.view, box);
        await gesture(this.view, film, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
    },
});

/** In the demo at its start: tubas U1–U3, baritones B1–B4 and trumpets T1–T4 in rows (ids) */
const LOW_BRASS_AND_BASS = [37, 38, 39, 11, 12, 13, 14, 25, 26, 27, 28];

/** The figures shots: the show's start, Figures on (with dots or not), zoomed on the brass */
async function figuresShot(ctx, withDots) {
    const { page } = ctx;
    await tidy(page);
    await showFigures(page, ctx.wait, withDots);
    await page.keyboard.press("Escape");
    await zoomOnMarchers(page, LOW_BRASS_AND_BASS, 3);
    await page.mouse.move(4, ctx.window.height / 2);
    await ctx.wait(800);
    return { box: await boxAroundMarchers(page, LOW_BRASS_AND_BASS, 60) };
}

/** In the demo at its start: trumpets T1–T4 (ids), in the front row of LOW_BRASS_AND_BASS */
const TRUMPETS = [25, 26, 27, 28];

/**
 * The figures shot for Equipment cues (fork #1368): Figures on, then the trumpets handed rifles
 * from the field menu, zoomed on the brass with nobody selected
 */
async function figuresHoldingShot(ctx) {
    const { page, wait } = ctx;
    await tidy(page);
    const logs = [];
    page.on("console", (m) => logs.push(m.text()));
    await showFigures(page, wait, false);
    await page.keyboard.press("Escape");
    const baked = () =>
        logs.filter((l) => l.includes("Performer figures: baked")).length;
    const before = baked();
    const points = await page.evaluate(
        (ids) =>
            window.fieldTest
                .marchers()
                .filter((m) => ids.includes(m.id))
                .map((m) => m.screen),
        TRUMPETS,
    );
    await page.mouse.click(points[0].x, points[0].y);
    await page.keyboard.down("Shift");
    for (const p of points.slice(1)) await page.mouse.click(p.x, p.y);
    await page.keyboard.up("Shift");
    await page.mouse.click(points[0].x, points[0].y, { button: "right" });
    await page.getByTestId("field-menu").waitFor();
    await page.getByTestId("field-menu-equipment").hover();
    await page.getByTestId("field-menu-equipment-content").waitFor();
    await wait(500);
    await page.getByTestId("field-menu-equipment-guard").hover();
    await page.getByTestId("field-menu-equipment-guard-content").waitFor();
    await wait(400);
    await page.getByTestId("field-menu-equipmentRifle").click();
    for (let i = 0; i < 120 && baked() <= before; i++) await wait(250);
    if (baked() <= before) throw new Error("the rifle figure wasn't baked");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await tidy(page);
    await zoomOnMarchers(page, LOW_BRASS_AND_BASS, 3);
    await page.mouse.move(4, ctx.window.height / 2);
    await wait(1000);
    // the Equipment lane the cue adds makes the field shorter: keep the crop on the field
    const box = await boxAroundMarchers(page, LOW_BRASS_AND_BASS, 60);
    const field = await page.getByTestId("fieldCanvas").boundingBox();
    const bottom = Math.floor(field.y + field.height) - 2;
    return {
        box: { ...box, height: Math.min(box.height, bottom - box.y) },
    };
}

/** In the demo at its start: tubas U1–U3 (ids), the back row of LOW_BRASS_AND_BASS */
const TUBAS = [37, 38, 39];

/**
 * The figures shot for facing (fork #1371): Figures and Show facing on, the tubas turned to side 2
 * and the trumpets to the back from the field menu, so each figure turns with its caret
 */
async function figuresFacingShot(ctx) {
    const { page, wait } = ctx;
    await tidy(page);
    await showFigures(page, wait, false);
    await page.getByTestId("field-display-facing").click();
    await page.keyboard.press("Escape");
    for (const [ids, entry] of [
        [TUBAS, "facingSide2"],
        [TRUMPETS, "facingBack"],
    ]) {
        const points = await page.evaluate(
            (ids) =>
                window.fieldTest
                    .marchers()
                    .filter((m) => ids.includes(m.id))
                    .map((m) => m.screen),
            ids,
        );
        await page.mouse.click(points[0].x, points[0].y);
        await page.keyboard.down("Shift");
        for (const p of points.slice(1)) await page.mouse.click(p.x, p.y);
        await page.keyboard.up("Shift");
        await page.mouse.click(points[0].x, points[0].y, { button: "right" });
        await page.getByTestId("field-menu").waitFor();
        await page.getByTestId("field-menu-facing").hover();
        await page.getByTestId("field-menu-facing-content").waitFor();
        await wait(500);
        await page.getByTestId(`field-menu-${entry}`).click();
        await wait(1000);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
    }
    await tidy(page);
    // a little less than the other figures shots: the trumpets' numbers sit below them now
    await zoomOnMarchers(page, LOW_BRASS_AND_BASS, 2.6);
    await page.mouse.move(4, ctx.window.height / 2);
    await wait(1000);
    // the Facing lane the cues add makes the field shorter: keep the crop on the field
    const box = await boxAroundMarchers(page, LOW_BRASS_AND_BASS, 60);
    const field = await page.getByTestId("fieldCanvas").boundingBox();
    const bottom = Math.floor(field.y + field.height) - 2;
    return {
        box: { ...box, height: Math.min(box.height, bottom - box.y) },
    };
}

/**
 * The figures shot for the guard (fork #1367, #1385): at the show's start, the guard's front line
 * handed the two demo flags from Props › Flags, then a swing flag, a sabre and double swing flags
 * from the field menu; Figures on, zoomed on the line with nobody selected
 */
async function figuresGuardShot(ctx) {
    const { page, wait } = ctx;
    await tidy(page);
    // at the show's start, the guard's front line from left to right
    const line = GUARD_LINE;
    await addDemoFlags(page);
    await giveFlag(page, [line[0]], "Opener silk");
    await giveFlag(page, [line[1]], "Closer silk");
    await page.locator("#sidebar-launcher-props").click();
    await page.keyboard.press("Escape");
    await wait(400);
    await giveGuardItem(page, [line[2]], "SwingFlag");
    await giveGuardItem(page, [line[3]], "Sabre");
    await giveGuardItem(page, [line[4]], "DoubleSwingFlag");
    await page.keyboard.press("Escape");
    const logs = [];
    page.on("console", (m) => logs.push(m.text()));
    await showFigures(page, wait, false);
    await page.keyboard.press("Escape");
    // the new figures bake once the looks hold still
    for (
        let i = 0;
        i < 160 && !logs.some((l) => l.includes("Performer figures: baked 5"));
        i++
    )
        await wait(250);
    await wait(1500);
    await tidy(page);
    const ids = await page.evaluate(
        (labels) =>
            window.fieldTest
                .marchers()
                .filter((m) => labels.includes(m.label))
                .map((m) => m.id),
        line,
    );
    // the Equipment lane the cues add makes the field shorter: bring the line up to its middle
    const field = await page.getByTestId("fieldCanvas").boundingBox();
    for (let i = 0; i < 30; i++) {
        const y = await page.evaluate(
            (ids) =>
                Math.max(
                    ...window.fieldTest
                        .marchers()
                        .filter((m) => ids.includes(m.id))
                        .map((m) => m.screen.y),
                ),
            ids,
        );
        if (y < field.y + field.height * 0.55) break;
        await page.mouse.move(
            field.x + field.width / 2,
            field.y + field.height / 2,
        );
        await page.mouse.wheel(0, 60);
        await wait(150);
    }
    await zoomOnMarchers(page, ids, 2.2);
    await page.mouse.move(4, ctx.window.height / 2);
    await wait(1000);
    // room for the flags to the left of their poles, inside the field
    const around = await boxAroundMarchers(page, ids, 130);
    const left = Math.max(around.x, Math.ceil(field.x) + 2);
    const bottom = Math.floor(field.y + field.height) - 2;
    return {
        box: {
            x: left,
            y: around.y,
            width: around.x + around.width - left,
            height: Math.min(around.height, bottom - around.y),
        },
    };
}

/** In the demo at its start: the guard's front line, left to right (labels) */
const GUARD_LINE = ["G9", "G6", "G7", "G8", "G10"];

/** Selects the performers `labels` and hands them the Guard item `item` from the field menu. */
async function giveGuardItem(page, labels, item) {
    const points = await page.evaluate(
        (want) =>
            window.fieldTest
                .marchers()
                .filter((m) => want.includes(m.label))
                .map((m) => m.screen),
        labels,
    );
    await page.mouse.click(points[0].x, points[0].y);
    await page.keyboard.down("Shift");
    for (const p of points.slice(1)) await page.mouse.click(p.x, p.y);
    await page.keyboard.up("Shift");
    await ensureSelected(page, labels);
    await page.mouse.click(points[0].x, points[0].y, { button: "right" });
    await page.getByTestId("field-menu").waitFor();
    await page.getByTestId("field-menu-equipment").hover();
    await page.getByTestId("field-menu-equipment-content").waitFor();
    await page.waitForTimeout(500);
    await page.getByTestId("field-menu-equipment-guard").hover();
    await page.getByTestId("field-menu-equipment-guard-content").waitFor();
    await page.waitForTimeout(400);
    await page.getByTestId(`field-menu-equipment${item}`).click();
    await page.waitForTimeout(600);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
}

/**
 * Turns on Show on field's Figures (fork #1319), with dots when `withDots`, and waits for the
 * editor to bake the show's figures; the panel stays open.
 */
async function showFigures(page, wait, withDots = false) {
    const logs = [];
    page.on("console", (m) => logs.push(m.text()));
    await page.getByTestId("field-display-overlays").click();
    await page.getByTestId("field-display-figures-on").click();
    if (withDots)
        await page.getByTestId("field-display-figures-withDots").click();
    for (
        let i = 0;
        i < 120 && !logs.some((l) => l.includes("Performer figures: baked"));
        i++
    )
        await wait(250);
    if (!logs.some((l) => l.includes("Performer figures: baked")))
        throw new Error("the show's figures weren't baked");
    await wait(800);
}

/** Zooms the field by `factor` about the middle of the marchers `ids` (Ctrl + wheel), off camera. */
async function zoomOnMarchers(page, ids, factor) {
    const at = await page.evaluate((ids) => {
        const ms = window.fieldTest
            .marchers()
            .filter((m) => ids.includes(m.id));
        const sum = ms.reduce(
            (a, m) => ({ x: a.x + m.screen.x, y: a.y + m.screen.y }),
            { x: 0, y: 0 },
        );
        return { x: sum.x / ms.length, y: sum.y / ms.length };
    }, ids);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down("Control");
    const total = (2 * Math.log(factor)) / Math.log(0.99);
    for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, total / 10);
        await page.waitForTimeout(30);
    }
    await page.keyboard.up("Control");
    await page.waitForTimeout(600);
}

/** The screen box around the marchers `ids`, `pad` px out, inside the window */
async function boxAroundMarchers(page, ids, pad) {
    const pts = await page.evaluate(
        (ids) =>
            window.fieldTest
                .marchers()
                .filter((m) => ids.includes(m.id))
                .map((m) => m.screen),
        ids,
    );
    const x = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x)) - pad));
    const y = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y)) - pad));
    return {
        x,
        y,
        width:
            Math.min(1600, Math.ceil(Math.max(...pts.map((p) => p.x)) + pad)) -
            x,
        height:
            Math.min(1000, Math.ceil(Math.max(...pts.map((p) => p.y)) + pad)) -
            y,
    };
}

/**
 * Preview with Director Mode on, its cameras listed, and a cut to each `[page box, camera]` at
 * the middle of that page. The 3D View stays closed: the editor alone is in these pictures.
 */
async function direct(ctx, cuts) {
    const { page, wait } = ctx;
    await tidy(page);
    await page.getByTestId("workspace-view-preview").click();
    await page.getByTestId("director-mode").click();
    // The cameras are listed once their venue is built
    await page
        .getByTestId("director-camera-pressBox")
        .waitFor({ timeout: 60_000 });
    for (const [n, camera] of cuts) {
        await seekInPreview(page, n, 0.5);
        await directorCamera(page, camera).click();
        await page.getByTestId("director-cut-here").click();
        await wait(600);
    }
    await tidy(page);
}

/** A camera's button in Director Mode's Cameras list. */
const directorCamera = (page, camera) =>
    page.getByTestId(`director-camera-${camera}`).getByRole("button");

/** A paused playhead `fraction` of the way into the nth page, in Preview (a click on the ruler). */
async function seekInPreview(page, n, fraction) {
    const b = await pageBox(page, n).boundingBox();
    if (!b) throw new Error(`no page box ${n} on the timeline`);
    await page.mouse.click(b.x + b.width * fraction, b.y + b.height + 12);
    await page.waitForTimeout(600);
}

const middleOf = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

const DIRECTOR_COVERS = [
    "apps/desktop/src/cameraLane",
    "apps/desktop/src/components/timeline/cues/CamerasLane.tsx",
];

const shots = [
    {
        id: "3d-window",
        kind: "still",
        // The whole 3D View window on its default camera, a few pages in
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            return { box: ctx.whole, target: view };
        },
    },
    {
        id: "3d-controls",
        kind: "still",
        // The playback controls and readout at the 3D View's bottom left, a few pages in
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            // The controls and the readout beside them (the readout ends about 432 points in)
            return {
                box: { x: 0, y: 935, width: 450, height: 65 },
                target: view,
            };
        },
    },
    {
        id: "3d-move-view",
        kind: "clip",
        // The default (Orbit) controls, one gesture: a plain drag orbits the camera
        ...viewClip(async (view, film, c) => {
            const a = { x: c.x + 130, y: c.y + 150 };
            const b = { x: c.x - 130, y: c.y + 150 };
            await view.mouse.move(a.x, a.y);
            await film.hold(0.5);
            await film.drag(view, a, b, 1.4);
            await film.hold(1.4);
        }),
    },
    {
        id: "3d-orbit-view",
        kind: "clip",
        // The default (Orbit) controls, one gesture: a right-drag pans across the field
        ...viewClip(async (view, film, c) => {
            const a = { x: c.x + 120, y: c.y + 120 };
            const b = { x: c.x - 120, y: c.y + 110 };
            await view.mouse.move(a.x, a.y);
            await film.hold(0.5);
            await film.drag(view, a, b, 1.6, { button: "right" });
            await film.hold(1.4);
        }),
    },
    {
        id: "3d-zoom-view",
        kind: "clip",
        // The default (Map) controls, one gesture: the wheel zooms toward the pointer, on the band
        ...viewClip(async (view, film, c) => {
            // The middle of the band, from the press box
            const z = { x: 800, y: 735 };
            await view.mouse.move(z.x, z.y);
            await film.hold(0.5);
            await view.evaluate(() => window.__docsOverlay.show("Scroll"));
            for (let i = 0; i < 3; i++) {
                await view.mouse.wheel(0, -120);
                await film.hold(0.25);
            }
            await film.hold(0.6);
            await view.evaluate(() => window.__docsOverlay.show(null));
            await film.hold(1.2);
        }),
    },
    {
        id: "3d-pick-seat",
        kind: "clip",
        // Pick a seat: select the armchair, click a seat in the visitors' stands, the view flies
        // there with the Camera lens, then the glasses turn on Human eye there
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            this.view = view;
            return {
                // The top left of the window, the armchair and the visitors' stands: bigger on
                // the page than the whole window
                box: { x: 0, y: 36, width: 1200, height: 720 },
                target: view,
            };
        },
        async perform({ film, box }) {
            const view = this.view;
            await overlayIn(view, box);
            const b = await view.getByTestId("view3d-pick-seat").boundingBox();
            const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
            // A seat near the top of the visitors' stands, across the field from the press box
            // (seen with the Camera lens, its default), so the view from it looks over the
            // field, not the track
            const seat = { x: 700, y: 445 };
            await view.mouse.move(at.x + 160, at.y + 140);
            await film.hold(0.3);
            await film.moveTo(view, { x: at.x + 160, y: at.y + 140 }, at, 0.6);
            await view.mouse.click(at.x, at.y);
            await film.hold(0.6);
            await film.moveTo(view, at, seat, 0.9);
            // On the seat a beat, so its highlight shows before the click
            await film.hold(0.8);
            await view.mouse.click(seat.x, seat.y);
            await film.hold(0.3);
            // The pointer out of the view while it flies
            const away = { x: 1196, y: 400 };
            await view.mouse.move(away.x, away.y);
            await film.hold(2.2);
            // The click has to have found a seat: the view left the press box
            const where = await view
                .getByTestId("view3d-camera-menu")
                .textContent();
            if (where?.includes("Press box"))
                throw new Error(
                    "the seat click missed: still at the press box",
                );
            const g = await view.getByTestId("view3d-human-eye").boundingBox();
            const glasses = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
            await film.moveTo(view, away, glasses, 0.7);
            await view.mouse.click(glasses.x, glasses.y);
            await film.hold(0.4);
            // Off the button, so its tooltip doesn't cover the view
            await film.moveTo(view, glasses, away, 0.5);
            await film.hold(1.6);
        },
    },
    {
        id: "3d-lens-type",
        kind: "clip",
        // The press box with Camera, its own lens, then Human eye, picked with the Lens Type
        // switch in its settings; a drag across the view then looks around from the press box
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            this.view = view;
            await openCameraSettings(view, ctx.wait, 0);
            await view
                .getByTestId("view3d-camera-lens-type")
                .scrollIntoViewIfNeeded();
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(800);
            return { box: ctx.whole, target: view };
        },
        async perform({ film, box }) {
            const view = this.view;
            await overlayIn(view, box);
            const center = async (id) => {
                const b = await view.getByTestId(id).boundingBox();
                return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
            };
            const eye = await center("view3d-camera-lens-type-eye");
            const start = { x: eye.x + 120, y: eye.y + 90 };
            await view.mouse.move(start.x, start.y);
            await film.hold(1.2);
            await film.moveTo(view, start, eye, 0.6);
            await view.mouse.click(eye.x, eye.y);
            await film.hold(2.2);
            // Into the view: a drag turns the head to the right, then back
            const a = {
                x: box.x + box.width * 0.75,
                y: box.y + box.height * 0.55,
            };
            const b = { x: a.x - 240, y: a.y };
            await film.moveTo(view, eye, a, 0.8);
            await film.drag(view, a, b, 1.2);
            await film.hold(0.6);
            await film.drag(view, b, a, 1.0);
            await film.hold(0.8);
        },
    },
    {
        id: "3d-cameras-panel",
        kind: "still",
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-camera-menu").click();
            await ctx.wait(400);
            await view.getByTestId("view3d-camera-edit").click();
            const panel = view.getByTestId("view3d-cameras-panel");
            await panel.waitFor();
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(800);
            return {
                box: ctx.union(
                    await ctx.around(view.getByTestId("view3d-camera-bar"), 16),
                    await ctx.around(panel, 16),
                ),
                target: view,
            };
        },
    },
    {
        id: "director-mode",
        kind: "still",
        // Preview with Director Mode on: the camera list, the cameras on the field, three cuts
        covers: DIRECTOR_COVERS,
        async setup(ctx) {
            await direct(ctx, [
                [0, "pressBox"],
                [2, "podium"],
                [1, "frontRow"],
            ]);
            await ctx.page.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(1000);
            return { box: ctx.whole };
        },
    },
    {
        id: "director-cut-here",
        kind: "clip",
        // Podium selected in the list, then Cut to Podium here: its cut appears on the lane
        covers: DIRECTOR_COVERS,
        async setup(ctx) {
            const { page } = ctx;
            await direct(ctx, [
                [0, "pressBox"],
                [1, "frontRow"],
            ]);
            await seekInPreview(page, 2, 0.5);
            const panel = await page
                .getByTestId("director-panel")
                .boundingBox();
            const lane = await page.getByTestId("cameras-lane").boundingBox();
            // The list down to the lane, wide enough for the three cuts
            const x = Math.max(0, Math.min(panel.x, lane.x) - 12);
            const y = panel.y - 12;
            return {
                box: {
                    x,
                    y,
                    width: 900,
                    height: lane.y + lane.height + 12 - y,
                },
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const press = async (at) => {
                await page.mouse.down();
                await film.hold(0.1);
                await page.mouse.up();
                await film.hold(1);
                return at;
            };
            const from = { x: 480, y: 420 };
            await page.mouse.move(from.x, from.y);
            await film.hold(0.4);
            const camera = middleOf(
                await directorCamera(page, "podium").boundingBox(),
            );
            await film.moveTo(page, from, camera, 0.8);
            await press(camera);
            const cut = middleOf(
                await page.getByTestId("director-cut-here").boundingBox(),
            );
            await film.moveTo(page, camera, cut, 0.6);
            await press(cut);
            await film.moveTo(page, cut, from, 0.5);
            await film.hold(1.2);
        },
    },
    {
        id: "director-transition",
        kind: "still",
        // A cut's menu with Transition open
        covers: DIRECTOR_COVERS,
        async setup(ctx) {
            const { page } = ctx;
            await direct(ctx, [
                [0, "pressBox"],
                [2, "podium"],
                [1, "frontRow"],
            ]);
            await page
                .getByTestId("cameras-lane-cut-bar")
                .nth(1)
                .click({ button: "right" });
            const menu = page.getByTestId("cut-menu");
            await menu.waitFor();
            await page.getByTestId("cut-menu-transition").click();
            const choice = page.getByRole("menuitem", {
                name: "Crossfade",
            });
            await choice.waitFor();
            await choice.hover();
            await ctx.wait(800);
            return {
                box: ctx.union(
                    ctx.union(
                        await ctx.around(menu, 16),
                        await ctx.around(choice, 60),
                    ),
                    await ctx.around(
                        page.getByTestId("cameras-lane-cut-bar").nth(0),
                        8,
                    ),
                ),
            };
        },
    },
    {
        id: "3d-camera-row-menu",
        kind: "still",
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-camera-menu").click();
            await ctx.wait(400);
            await view.getByTestId("view3d-camera-edit").click();
            const panel = view.getByTestId("view3d-cameras-panel");
            await panel.waitFor();
            await view.getByTestId("view3d-camera-more").nth(1).click();
            const menu = view.getByTestId("view3d-camera-menu-items");
            await menu.waitFor();
            await ctx.wait(600);
            return {
                box: ctx.union(
                    await ctx.around(panel, 16),
                    await ctx.around(menu, 16),
                ),
                target: view,
            };
        },
    },
    {
        id: "3d-camera-settings",
        kind: "still",
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-camera-menu").click();
            await ctx.wait(400);
            await view.getByTestId("view3d-camera-edit").click();
            await view.getByTestId("view3d-cameras-panel").waitFor();
            // Front row, with a long lens focused where it looks, wide open
            await view
                .getByTestId("view3d-camera-settings-toggle")
                .nth(1)
                .click();
            await view.getByTestId("view3d-camera-settings").waitFor();
            const set = async (key, value) => {
                const field = view.getByTestId(`view3d-camera-setting-${key}`);
                await field.click();
                await field.fill(String(value));
                await field.press("Enter");
                await ctx.wait(600);
            };
            // Camera, the front row's own lens, has the focal length
            await set("focal", 85);
            await view
                .getByTestId("view3d-camera-focus-mode")
                .getByText("Look-at", { exact: true })
                .click();
            await ctx.wait(600);
            await set("fstop", 1.4);
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(1500);
            return { box: ctx.whole, target: view };
        },
    },
    {
        id: "3d-settings",
        kind: "still",
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            const panel = view.getByTestId("view3d-settings");
            await panel.waitFor();
            await view.getByTestId("view3d-settings-tab-venue").click();
            await view.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(800);
            // The panel from its title down to the Lighting row: the rows this still is about
            const top = await ctx.around(panel, 16);
            const lighting = await ctx.around(
                view.getByTestId("view3d-lighting-picker"),
                8,
            );
            return {
                box: {
                    x: top.x,
                    y: top.y,
                    width: top.width,
                    height: lighting.y + lighting.height - top.y,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-venue-arena",
        kind: "still",
        // Narrower than the usual 1600 pixels: the crowd is busy, and a full-size still runs past 150 KB
        width: 1280,
        // Another venue for comparison: the Indoor arena under Show lights, from its first camera
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            // A show name and credits, so the scoreboard shows them (not the file's name)
            await ctx.page.evaluate(() =>
                window.electron.sqlProxy(
                    "update workspace_settings set json_data = json_set(coalesce(json_data, '{}'), '$.projectName', 'Northern Lights', '$.designer', 'Sam Rivera', '$.client', 'Lakeside High School')",
                    [],
                    "run",
                ),
            );
            const { view, baked } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings").waitFor();
            await view
                .getByTestId("view3d-venue-picker")
                .locator('[data-value="arena"]')
                .click();
            await baked(2);
            await ctx.wait(1500);
            await view
                .getByTestId("view3d-lighting-picker")
                .locator('[data-value="show"]')
                .click()
                .catch(() => {});
            await ctx.wait(1500);
            await view.getByTestId("view3d-settings-button").click();
            await tidy(view);
            await view.keyboard.press("Digit1");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            return {
                // The band, the stands and the whole scoreboard, without the judges' table in
                // front or the dark guard members at the front left
                box: { x: 360, y: 40, width: 1120, height: 560 },
                target: view,
            };
        },
    },
    {
        id: "3d-venue-mark-diesel",
        kind: "still",
        // Narrower than the usual 1600 pixels, like the arena: the crowd is busy
        width: 1280,
        covers: [
            "apps/desktop/src/view3d/core/kits/markDiesel.ts",
            "apps/desktop/src/view3d/core/kits/markDiesel",
        ],
        // Mark Diesel Stadium with its roof closed, from its first camera
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view, baked } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings").waitFor();
            await view
                .getByTestId("view3d-venue-picker")
                .locator('[data-value="markDiesel"]')
                .click();
            await baked(2);
            await ctx.wait(1500);
            // The sample show's Day carries over, and Day opens the roof
            await view
                .getByTestId("view3d-lighting-picker")
                .locator('[data-value="roofClosed"]')
                .click();
            await ctx.wait(1500);
            await view.getByTestId("view3d-settings-button").click();
            await tidy(view);
            await view.keyboard.press("Digit1");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            return { box: ctx.whole, target: view };
        },
    },
    {
        id: "3d-venue-nightpound",
        kind: "still",
        // Narrower than the usual 1600 pixels, like the arena: the crowd is busy
        width: 1280,
        covers: [
            "apps/desktop/src/view3d/core/kits/nightpound.ts",
            "apps/desktop/src/view3d/core/kits/nightpound",
        ],
        // Taydon, OH under Show lights from its Floor camera. Its floor is fixed, so the
        // sample show's football field is switched to an indoor floor first; the band's spots
        // stay where they were, off that floor, so the floor is empty
        async setup(ctx) {
            const { page } = ctx;
            await ctx.wait(3000);
            await tidy(page);
            await page.locator("#sidebar-launcher-field").click();
            await page.getByTestId("field-edit-panel").waitFor();
            await ctx.wait(800);
            await page.getByTestId("field-template-select").click();
            await page
                .getByRole("option", { name: "Indoor 50x90 - 6 to 5 Steps" })
                .click();
            await page.getByTestId("field-template-apply").click();
            await ctx.wait(1500);
            await page.keyboard.press("Escape");
            await seekInPage(page, 3, 0.5);
            const { view, baked } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings").waitFor();
            await view
                .getByTestId("view3d-venue-picker")
                .locator('[data-value="nightpound"]')
                .click();
            await baked(2);
            await ctx.wait(1500);
            await view
                .getByTestId("view3d-lighting-picker")
                .locator('[data-value="show"]')
                .click()
                .catch(() => {});
            await ctx.wait(1500);
            await view.getByTestId("view3d-settings-button").click();
            await tidy(view);
            // The Floor camera (fifth): no crowd in front of it, unlike the seats
            await view.keyboard.press("Digit5");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            // The flags, the stands and the drape, with a strip of the floor, under the camera bar
            const { width, height } = ctx.window;
            return {
                box: { x: 0, y: 96, width, height: Math.round(height * 0.58) },
                target: view,
            };
        },
    },
    {
        id: "3d-flag-silks",
        kind: "still",
        // The guard carrying the show's two flags from Props › Flags, from the front row: the
        // left of the guard the Opener silk, the right the Closer silk, each with its own design
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 3, 0.5);
            await addDemoFlags(page);
            const guard = await guardByX(page);
            const half = Math.ceil(guard.length / 2);
            await giveFlag(page, guard.slice(0, half), "Opener silk");
            await giveFlag(page, guard.slice(half), "Closer silk");
            // The panel closed and nobody selected, so the 3D View shows no selection
            if (await page.getByTestId("show-flags").isVisible())
                await page.locator("#sidebar-launcher-props").click();
            await page.keyboard.press("Escape");
            await ctx.wait(400);
            const { view } = await open3d(ctx);
            // The Front row camera: close to the sideline, at the band's height
            await view.keyboard.press("Digit2");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            // A small screen makes the window smaller than asked, so the box follows its real size
            const { width, height } = await view.evaluate(() => ({
                width: window.innerWidth,
                height: window.innerHeight,
            }));
            return {
                // The band from the stands' edge down to the front sideline
                box: { x: 0, y: height * 0.36, width, height: height * 0.35 },
                target: view,
            };
        },
    },
    {
        id: "3d-uniforms",
        kind: "still",
        // The band in Night Watch and the guard in Ultraviolet Fade, from the front row
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings").waitFor();
            await view.getByTestId("view3d-settings-tab-performers").click();
            await view
                .getByTestId("view3d-uniform-picker")
                .locator('[data-value="military"]')
                .click();
            await ctx.wait(1500);
            await view
                .getByTestId("view3d-guard-uniform-picker")
                .locator('[data-value="fade"]')
                .click();
            await ctx.wait(1500);
            await view.getByTestId("view3d-settings-button").click();
            // The Front row camera: close to the sideline, at the band's height
            await view.keyboard.press("Digit2");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            return {
                box: { x: 300, y: 340, width: 1000, height: 400 },
                target: view,
            };
        },
    },
    {
        id: "3d-hair-settings",
        kind: "still",
        width: 720,
        // The end of the Performers tab: the guard's hair down, the front ensemble in one
        // style, and the button that starts new shows with these looks
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings").waitFor();
            await view.getByTestId("view3d-settings-tab-performers").click();
            const guard = view.getByTestId("view3d-hair-guard");
            await guard.locator('[data-value="down"]').click();
            await ctx.wait(800);
            const front = view.getByTestId("view3d-hair-frontEnsemble");
            await front.locator('[data-value="one"]').click();
            await ctx.wait(800);
            const end = view.getByTestId("view3d-look-defaults");
            // all the way down, past the button to the panel's own padding
            await end.evaluate((el) => {
                el.parentElement.scrollTop = el.parentElement.scrollHeight;
            });
            await view.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(800);
            const panel = await ctx.around(
                view.getByTestId("view3d-settings"),
                0,
            );
            // from the guard's label, over its choices
            const top = await ctx.around(guard, 34);
            const bottom = await ctx.around(end, 12);
            return {
                box: {
                    x: panel.x,
                    y: top.y,
                    width: panel.width,
                    height: bottom.y + bottom.height - top.y,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-single-performers",
        kind: "still",
        width: 720,
        // The looks panel with two of the guard picked: one part set, the rest automatic
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            await view.getByTestId("view3d-settings-button").click();
            await view.getByTestId("view3d-settings-tab-performers").click();
            await view.getByTestId("view3d-looks-open").click();
            const people = view.getByTestId("view3d-looks-people");
            const guard = people
                .locator("div")
                .filter({ has: view.getByText("Color Guard", { exact: true }) })
                .last();
            await guard.scrollIntoViewIfNeeded();
            const tiles = guard.locator("button[aria-pressed]");
            await tiles.nth(0).click();
            await tiles.nth(1).click({ modifiers: ["Shift"] });
            await view
                .getByTestId("view3d-looks-build")
                .locator('[data-value="athletic"]')
                .click();
            await view.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(1200);
            return {
                box: await ctx.around(view.getByTestId("view3d-settings"), 0),
                target: view,
            };
        },
    },
    {
        id: "3d-marchers",
        kind: "still",
        // Close in on the band: brass with horns up, the drumline, a flag
        async setup(ctx) {
            await seekInPage(ctx.page, 3, 0.5);
            const { view } = await open3d(ctx);
            // The Front row camera: close to the sideline, at the band's height
            await view.keyboard.press("Digit2");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            // A tight crop on the drumline and the brass beside it (the capture is 2×)
            return {
                box: {
                    x: 700,
                    y: 440,
                    width: 680,
                    height: 250,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-props-panel",
        kind: "still",
        // The Props panel with a riser drawn and a chair imported
        async setup(ctx) {
            const { page } = ctx;
            await drawRiser(page, { height: 1.2, color: AMBER, name: "Riser" });
            await importChair(page, { add: true });
            await propsPanel(page);
            // The pointer off the panel, so no row shows its hover color
            await page.mouse.move(1596, 996);
            await ctx.wait(800);
            // Down to the prop's row: the list has one prop, and the panel runs on empty below it
            const panel = await sidebarPanelBox(page);
            const row = await ctx.around(
                page.getByRole("button", { name: "Edit prop" }).first(),
                44,
            );
            return {
                box: { ...panel, height: row.y + row.height - panel.y },
            };
        },
    },
    {
        id: "3d-props-flags",
        kind: "still",
        // Props › Flags with two flags added, "Opener silk" and "Closer silk", and a few of the
        // guard selected, so the tiles can be selected to hand a flag out
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 3, 0.5);
            await addDemoFlags(page);
            const guard = await guardByX(page);
            await giveFlag(page, guard.slice(0, 4), "Opener silk");
            await page.mouse.move(1596, 996);
            await ctx.wait(800);
            return {
                box: await ctx.around(page.getByTestId("show-flags"), 12),
            };
        },
    },
    {
        id: "3d-props-import-review",
        kind: "still",
        // The import review for a chair: its picture with the axis drawing, Rotate X, Y and Z
        // (the pointer on Rotate Z, so its axis lights up with the arrow), its size, Simplify
        async setup(ctx) {
            const { page } = ctx;
            await importChair(page);
            await page.getByTestId("model-import-rotate-z").hover();
            await ctx.wait(600);
            return { box: await sidebarPanelBox(page) };
        },
    },
    {
        id: "3d-props-import-compare",
        kind: "still",
        // The import review's Compare in 3D for the chair: the Original (39,936 triangles), with
        // Light and the far-away copy beside it in the switch, turned a little so the cushions'
        // detail shows
        async setup(ctx) {
            const { page } = ctx;
            await importChair(page);
            await page.getByTestId("model-import-compare").click();
            const dialog = page.getByTestId("model-compare");
            await dialog.waitFor({ timeout: 30_000 });
            await page.getByTestId("model-compare-other").click();
            // The Original is imported again, then drawn
            await ctx.wait(6000);
            const canvas = await page
                .getByTestId("model-compare")
                .locator("canvas")
                .boundingBox();
            if (canvas) {
                const x = canvas.x + canvas.width / 2;
                const y = canvas.y + canvas.height / 2;
                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x - 60, y + 10, { steps: 8 });
                await page.mouse.up();
            }
            await page.mouse.move(4, 4);
            await ctx.wait(1500);
            return {
                box: await ctx.around(page.getByRole("dialog"), 8),
            };
        },
    },
    {
        id: "3d-props-assets",
        kind: "still",
        // The Assets view: a chair on the field and a test pattern nothing uses, with the note
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 2, 0.02);
            const toScreen = await fieldToScreen(page);
            const { center } = await riserSpot(page);
            await importChair(page, { add: true });
            await page.getByRole("button", { name: "Place Chair" }).click();
            await page.waitForTimeout(300);
            const at = toScreen(center);
            await page.mouse.click(at.x, at.y);
            await page.waitForTimeout(800);
            await importChair(page, {
                add: true,
                file: PATTERN_GLB,
                name: "Test pattern",
            });
            await page.getByTestId("imported-models-manage").click();
            await page.getByTestId("assets-view").waitFor();
            await page.mouse.move(1596, 996);
            // Let the pictures load
            await ctx.wait(1500);
            return { box: await sidebarPanelBox(page) };
        },
    },
    {
        id: "3d-props-draw",
        kind: "clip",
        // Choose Rectangle in the Props panel, then drag on the field
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 2, 0.02);
            await propsPanel(page);
            await tidy(page);
            const toScreen = await fieldToScreen(page);
            const { pps, center } = await riserSpot(page);
            // A riser about 10 yards wide and 6 steps deep, big enough to see at page width
            this.from = toScreen({
                x: center.x - 8 * pps,
                y: center.y - 3 * pps,
            });
            this.to = toScreen({
                x: center.x + 8 * pps,
                y: center.y + 3 * pps,
            });
            const panel = await sidebarPanelBox(page);
            // Where the note that says how to draw shows: choose Rectangle off camera, measure
            // the note, cancel, and open the panel again
            await page.getByRole("button", { name: "Rectangle" }).click();
            const note = page.getByText("Drag on the field to draw the prop", {
                exact: false,
            });
            await note.waitFor();
            await page.waitForTimeout(400);
            const n = await ctx.around(
                page.getByRole("button", { name: "Cancel" }).last(),
                0,
            );
            const t = await note.boundingBox();
            await page.getByRole("button", { name: "Cancel" }).last().click();
            await page.waitForTimeout(400);
            await propsPanel(page);
            await page.mouse.move(800, 990);
            await page.waitForTimeout(600);
            // The panel, the rectangle and the note, and no more, so the panel's buttons and the
            // note read at page width
            const right = Math.max(t.x + t.width + 40, this.to.x + 80);
            const bottom = n.y + n.height + 32;
            return {
                box: {
                    x: panel.x,
                    y: panel.y,
                    width: right - panel.x,
                    height: bottom - panel.y,
                },
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const rect = await page
                .getByRole("button", { name: "Rectangle" })
                .boundingBox();
            const at = {
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
            };
            await page.mouse.move(at.x + 120, at.y + 120);
            await film.hold(0.3);
            await film.moveTo(page, { x: at.x + 120, y: at.y + 120 }, at, 0.6);
            await page.mouse.click(at.x, at.y);
            await film.hold(0.6);
            await film.moveTo(page, at, this.from, 0.7);
            await film.hold(0.3);
            await film.drag(page, this.from, this.to, 1.2);
            await page.waitForTimeout(600);
            await film.hold(1.4);
        },
    },
    {
        id: "3d-props-polygon",
        kind: "clip",
        // Choose Polygon, click three corners, then double-click the fourth to finish
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 2, 0.02);
            await propsPanel(page);
            await tidy(page);
            const toScreen = await fieldToScreen(page);
            const { pps, center } = await riserSpot(page);
            const at = (dx, dy) =>
                toScreen({ x: center.x + dx * pps, y: center.y + dy * pps });
            this.corners = [at(-6, -2), at(6, -2), at(4, 2.5), at(-4, 2.5)];
            // The whole panel's top (title, outline buttons and the line under them) and the
            // corners, starting below the toolbar
            const panel = await sidebarPanelBox(page);
            const hint = await ctx.around(
                page.getByText("No props yet", { exact: false }).first(),
                24,
            );
            const xs = this.corners.map((c) => c.x);
            const ys = this.corners.map((c) => c.y);
            const right = Math.max(...xs) + 160;
            const bottom = Math.max(
                Math.max(...ys) + 140,
                hint.y + hint.height,
            );
            return {
                box: {
                    x: panel.x,
                    y: panel.y,
                    width: right - panel.x,
                    height: bottom - panel.y,
                },
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const b = await page
                .getByRole("button", { name: "Polygon" })
                .boundingBox();
            const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
            await page.mouse.move(at.x + 120, at.y + 120);
            await film.hold(0.3);
            await film.moveTo(page, { x: at.x + 120, y: at.y + 120 }, at, 0.6);
            await film.hold(0.3);
            await page.mouse.click(at.x, at.y);
            await film.hold(0.9);
            let from = at;
            const [c1, c2, c3, c4] = this.corners;
            for (const c of [c1, c2, c3]) {
                await film.moveTo(page, from, c, 0.5);
                await page.mouse.click(c.x, c.y);
                await film.hold(0.3);
                from = c;
            }
            await film.moveTo(page, from, c4, 0.5);
            await page.mouse.dblclick(c4.x, c4.y);
            await page.waitForTimeout(600);
            await film.hold(1.6);
        },
    },
    {
        id: "3d-props-edit",
        kind: "still",
        // The Edit Prop panel for a riser 20 × 6 ft, 4 ft tall
        async setup(ctx) {
            const { page } = ctx;
            const { index } = await drawRiser(page, {
                height: 1.2,
                color: AMBER,
                name: "Riser",
            });
            await seekInPage(page, 2, 0.02);
            await propsPanel(page);
            await page
                .getByRole("button", { name: "Edit prop" })
                .nth(index)
                .click();
            await ctx.wait(800);
            // Round sizes, so the picture matches its alt text
            await setPropField(page, "Width", "20'");
            await setPropField(page, "Depth", "6'");
            await setPropField(page, "Height", "4'");
            // No focus ring left on the last field
            await page.evaluate(() => document.activeElement?.blur());
            await page.mouse.move(1596, 996);
            await ctx.wait(600);
            // From the panel's top to its last control, the Roll-out menu
            const panel = await sidebarPanelBox(page);
            const last = await ctx.around(
                page.getByText("Roll-out", { exact: true }).locator("xpath=.."),
                16,
            );
            return {
                box: {
                    ...panel,
                    height: last.y + last.height - panel.y,
                },
            };
        },
    },
    {
        id: "3d-props-handles",
        kind: "clip",
        // A prop with its handles shown: turn it with the round handle, then resize it from a corner
        async setup(ctx) {
            const { page } = ctx;
            const { item } = await drawRiser(page, { color: AMBER });
            await seekInPage(page, 2, 0.02);
            await tidy(page);
            // Zoom the field in on the prop, so its handles are easy to tell apart
            const before = (await items(page)).find((i) => i.id === item.id);
            await zoomFieldAt(page, before.screen, 3);
            const now = (await items(page)).find((i) => i.id === item.id);
            // Its handles show once asked for: right-click, Resize and turn (props epic step 2)
            await page.mouse.click(now.screen.x, now.screen.y, {
                button: "right",
            });
            await page.getByTestId("field-menu-resizeSelectedItem").click();
            await ctx.wait(600);
            const handles = await page.evaluate(() =>
                window.fieldTest.handles(),
            );
            if (!handles) throw new Error("the prop shows no handles");
            this.handles = handles;
            this.center = now.screen;
            const xs = Object.values(handles).map((h) => h.x);
            const ys = Object.values(handles).map((h) => h.y);
            const left = Math.min(...xs) - 120;
            const top = Math.min(...ys) - 110;
            const right = Math.max(...xs) + 140;
            const bottom = Math.max(...ys) + 130;
            return {
                box: {
                    x: left,
                    y: top,
                    width: right - left,
                    height: bottom - top,
                },
            };
        },
        async perform({ page, film, overlay }) {
            await overlay.enable();
            const rot = this.handles.rot;
            const c = this.center;
            await page.mouse.move(rot.x + 60, rot.y - 40);
            await film.hold(0.3);
            await film.moveTo(page, { x: rot.x + 60, y: rot.y - 40 }, rot, 0.5);
            // A quarter turn about the center, along an arc
            const r = Math.hypot(rot.x - c.x, rot.y - c.y);
            const a0 = Math.atan2(rot.y - c.y, rot.x - c.x);
            const end = {
                x: c.x + r * Math.cos(a0 + Math.PI / 6),
                y: c.y + r * Math.sin(a0 + Math.PI / 6),
            };
            await film.drag(page, rot, end, 1.0);
            await page.waitForTimeout(600);
            await film.hold(0.6);
            const handles = await page.evaluate(() =>
                window.fieldTest.handles(),
            );
            const se = handles.se;
            await film.moveTo(page, end, se, 0.5);
            await film.drag(page, se, { x: se.x + 40, y: se.y + 30 }, 0.9);
            await page.waitForTimeout(600);
            await film.hold(1.2);
        },
    },
    {
        id: "3d-props-block",
        kind: "still",
        // An amber riser, 1.2 m tall, drawn in the 3D View as a block behind the band
        async setup(ctx) {
            const { page } = ctx;
            await drawRiser(page, { height: 1.2, color: AMBER });
            await page.locator("#sidebar-launcher-props").click();
            await page.keyboard.press("Escape");
            await seekInPage(page, 2, 0.5);
            const { view } = await open3d(ctx);
            // From the press box the block is behind the band, left of the 50: zoom toward it
            const block = { x: 633, y: 649 };
            await view.mouse.move(block.x, block.y);
            for (let i = 0; i < 5; i++) {
                await view.mouse.wheel(0, -120);
                await ctx.wait(150);
            }
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            return {
                box: {
                    x: block.x - 450,
                    y: block.y - 290,
                    width: 900,
                    height: 540,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-props-imported",
        kind: "still",
        // Three imported chairs behind the band, where the riser stands in 3d-props-block, drawn
        // in the 3D View as the model
        async setup(ctx) {
            const { page } = ctx;
            await seekInPage(page, 2, 0.02);
            const toScreen = await fieldToScreen(page);
            const { pps, center } = await riserSpot(page);
            await importChair(page, { add: true });
            for (const feet of [-5, 0, 5]) {
                await propsPanel(page);
                await page.getByRole("button", { name: "Place Chair" }).click();
                await page.waitForTimeout(300);
                const at = toScreen({ x: center.x + feet * pps, y: center.y });
                await page.mouse.click(at.x, at.y);
                await page.waitForTimeout(800);
            }
            await page.keyboard.press("Escape");
            await seekInPage(page, 2, 0.5);
            const { view } = await open3d(ctx);
            const chairs = { x: 633, y: 649 };
            await view.mouse.move(chairs.x, chairs.y);
            for (let i = 0; i < 7; i++) {
                await view.mouse.wheel(0, -120);
                await ctx.wait(150);
            }
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            // The model loads from the show, then draws in place of the blocks
            await ctx.wait(4000);
            return {
                box: {
                    x: chairs.x - 450,
                    y: chairs.y - 290,
                    width: 900,
                    height: 540,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-front-ensemble-add",
        kind: "still",
        // The front ensemble's Add view: every model as a picture, by group, with search
        async setup(ctx) {
            const { page } = ctx;
            await frontEnsembleView(page);
            // The header's Add once there's a pit; an empty view's Add equipment otherwise
            await page
                .getByRole("button", { name: "Add", exact: true })
                .or(
                    page.getByRole("button", {
                        name: "Add equipment",
                        exact: true,
                    }),
                )
                .first()
                .click();
            // Off the pictures, so none is hovered
            await page.mouse.move(1596, 996);
            // Let the pictures load
            await ctx.wait(1500);
            return { box: await sidebarPanelBox(page) };
        },
    },
    {
        id: "3d-front-ensemble-field",
        kind: "still",
        // A Medium pit on the field, close enough to show the bars, drums and podium steps
        async setup(ctx) {
            const { page } = ctx;
            await applyPitPreset(page, "medium");
            await closeMarchersPanel(page);
            await tidy(page);
            // Pan the field up so the pit is mid-canvas, then zoom on the drum set
            await page.evaluate(() => {
                const c = document.elementFromPoint(800, 450);
                for (let i = 0; i < 6; i++)
                    c.dispatchEvent(
                        new WheelEvent("wheel", {
                            deltaY: 100,
                            clientX: 800,
                            clientY: 450,
                            bubbles: true,
                            cancelable: true,
                        }),
                    );
            });
            await ctx.wait(1000);
            const drumSet = (await items(page)).reduce((a, b) =>
                Math.abs(b.x - 900) + Math.abs(b.y - 990) <
                Math.abs(a.x - 900) + Math.abs(a.y - 990)
                    ? b
                    : a,
            );
            // Two notches: close enough for the bars and drums, with the whole pit and the
            // mixer behind it in frame
            await zoomFieldAt(page, drumSet.screen, 2);
            return {
                box: await ctx.around(
                    page.getByTestId("fieldCanvas").first(),
                    0,
                ),
            };
        },
    },
    {
        id: "3d-front-ensemble-3d",
        kind: "still",
        // A little under the usual 1600 pixels, to stay under 150 KB
        width: 1400,
        // The Medium pit in the 3D View: players at their instruments, the drum major on the podium
        async setup(ctx) {
            const { page } = ctx;
            await applyPitPreset(page, "medium");
            await closeMarchersPanel(page);
            const { view } = await open3d(ctx);
            // The Front row camera: down at the pit, from the audience side
            await view.keyboard.press("Digit2");
            await view.mouse.move(ctx.window.width - 4, ctx.window.height / 2);
            await ctx.wait(3000);
            // The pit and its players, with the band beyond
            return {
                box: {
                    x: 560,
                    y: 380,
                    width: 1040,
                    height: 400,
                },
                target: view,
            };
        },
    },
    {
        id: "3d-front-ensemble-presets",
        kind: "still",
        // The front ensemble view of a show with no pit: the presets (Medium chosen) and Build it
        // yourself in its body
        async setup(ctx) {
            const { page } = ctx;
            await tidy(page);
            await frontEnsembleView(page);
            const presets = page.getByTestId("pit-preset-start");
            await presets.waitFor();
            await presets.getByTestId("pit-preset-card-medium").click();
            await page.mouse.move(1596, 996);
            await ctx.wait(800);
            // The panel's header and both ways to start under it; the empty panel below stays out
            const panel = await sidebarPanelBox(page);
            const body = await ctx.around(
                page.getByRole("region", { name: "Or build it yourself" }),
                16,
            );
            return {
                box: {
                    x: panel.x,
                    y: panel.y,
                    width: panel.width - 12,
                    height: body.y + body.height - panel.y,
                },
            };
        },
    },
    {
        id: "3d-front-ensemble-summary",
        kind: "still",
        // The Front ensemble and podiums row at the top of the Marchers panel, for a Medium pit
        async setup(ctx) {
            const { page } = ctx;
            await applyPitPreset(page, "medium");
            await closeMarchersPanel(page);
            await tidy(page);
            await page.locator("#sidebar-launcher-marchers").click();
            const row = page.getByTestId("front-ensemble-summary");
            await row.waitFor();
            await page.mouse.move(1596, 996);
            await ctx.wait(800);
            const panel = await sidebarPanelBox(page);
            const r = await ctx.around(row, 16);
            return {
                box: {
                    x: panel.x,
                    y: panel.y,
                    width: panel.width,
                    height: r.y + r.height - panel.y,
                },
            };
        },
    },
    {
        id: "venue-on-field",
        kind: "still",
        // The editor's field with the venue on it (Faint, Settings › Field's look), and the Show
        // on field panel open beside the display bar (fork #1207)
        uiSettings: { fieldVenueLast: "faint", fieldVenueAround: "edge" },
        covers: [
            "apps/desktop/src/components/canvas/display/OverlaysButton.tsx",
            "apps/desktop/src/field/three/venueUnderlay",
        ],
        async setup(ctx) {
            const { page } = ctx;
            await tidy(page);
            // Show on field, then Venue on
            await page.getByTestId("field-display-overlays").click();
            await page.getByTestId("field-display-venue").click();
            await page.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(1500);
            const menu = page
                .locator("[data-radix-popper-content-wrapper]")
                .first();
            return {
                box: ctx.union(
                    await ctx.around(
                        page.getByTestId("fieldCanvas").first(),
                        0,
                    ),
                    await ctx.around(menu, 12),
                ),
            };
        },
    },
    {
        id: "venue-on-field-stands",
        kind: "still",
        // Zoomed out with Soft and Stands (Settings › Field): the stadium around the field, from
        // above
        uiSettings: { fieldVenueLast: "soft", fieldVenueAround: "stands" },
        async setup(ctx) {
            const { page } = ctx;
            await tidy(page);
            await page.getByTestId("field-display-overlays").click();
            await page.getByTestId("field-display-venue").click();
            await page.keyboard.press("Escape");
            // No tooltip on the button the menu closed back to
            await ctx.wait(400);
            await page.evaluate(() =>
                /** @type {HTMLElement | null} */ (
                    document.activeElement
                )?.blur(),
            );
            const canvas = page.getByTestId("fieldCanvas").first();
            const c = await canvas.boundingBox();
            // Out about three times (ctrl-wheel, as a trackpad pinch)
            await page.evaluate(
                ([x, y]) => {
                    const target = document.elementFromPoint(x, y);
                    for (let i = 0; i < 6; i++)
                        target.dispatchEvent(
                            new WheelEvent("wheel", {
                                deltaY: 100,
                                ctrlKey: true,
                                clientX: x,
                                clientY: y,
                                bubbles: true,
                                cancelable: true,
                            }),
                        );
                },
                [c.x + c.width / 2, c.y + c.height / 2],
            );
            await page.mouse.move(4, ctx.window.height / 2);
            await page.keyboard.press("Escape");
            await ctx.wait(2000);
            return { box: await ctx.around(canvas, 0) };
        },
    },
    {
        id: "venue-camera-on-field",
        kind: "still",
        // The 3D View's camera on the 2D field (#1227): the camera chip, its wedge and the ring it
        // looks at, zoomed out, with the 3D View open on its default camera
        covers: [
            "apps/desktop/src/field/three/venueUnderlay/CameraHandle.tsx",
            "apps/desktop/src/field/three/venueUnderlay/CameraMarkerLayer.tsx",
        ],
        // The camera shows on the field (its switch is only in Show on field while the 3D View
        // is open)
        uiSettings: {
            fieldVenueLast: "faint",
            fieldVenueAround: "edge",
            view3dCameraOnField: true,
        },
        async setup(ctx) {
            const { page } = ctx;
            await tidy(page);
            await page.getByTestId("field-display-overlays").click();
            await page.getByTestId("field-display-venue").click();
            await page.keyboard.press("Escape");
            await open3d(ctx);
            await page.bringToFront();
            await page.evaluate(() =>
                /** @type {HTMLElement | null} */ (
                    document.activeElement
                )?.blur(),
            );
            const canvas = page.getByTestId("fieldCanvas").first();
            const c = await canvas.boundingBox();
            // Out (ctrl-wheel, as a trackpad pinch), so the camera in front of the field shows
            await page.evaluate(
                ([x, y]) => {
                    const target = document.elementFromPoint(x, y);
                    for (let i = 0; i < 5; i++)
                        target.dispatchEvent(
                            new WheelEvent("wheel", {
                                deltaY: 100,
                                ctrlKey: true,
                                clientX: x,
                                clientY: y,
                                bubbles: true,
                                cancelable: true,
                            }),
                        );
                },
                [c.x + c.width / 2, c.y + c.height / 2],
            );
            await page.getByTestId("fieldView3dCameraMove").waitFor();
            await page.mouse.move(4, ctx.window.height / 2);
            await ctx.wait(1500);
            return { box: await ctx.around(canvas, 0) };
        },
    },
    {
        id: "figures-on-field",
        kind: "still",
        // Show on field's Figures (fork #1319): at the show's start, tubas, baritones and trumpets
        // in rows, as their instruments seen from above, to scale
        covers: [
            "apps/desktop/src/components/canvas/display/OverlaysButton.tsx",
            "apps/desktop/src/field/three/figures",
            "apps/desktop/src/field/three/layers/FiguresLayer.tsx",
            "apps/desktop/src/field/three/labelsClearOfFigures.ts",
        ],
        async setup(ctx) {
            return figuresShot(ctx, false);
        },
    },
    {
        id: "figures-holding-equipment",
        kind: "still",
        // Figures follow Equipment cues (fork #1368): the trumpets in front handed rifles, the
        // baritones and tubas behind them still holding their horns
        covers: [
            "apps/desktop/src/field/three/figures",
            "apps/desktop/src/view3d/window/performers/performerChannel.ts",
        ],
        async setup(ctx) {
            return figuresHoldingShot(ctx);
        },
    },
    {
        id: "figures-guard",
        kind: "still",
        // The guard's figures (fork #1367, #1385): two show flags, each with its own design, then
        // swing flags and sabres, as the 3D View draws them
        covers: [
            "apps/desktop/src/field/three/figures",
            "apps/desktop/src/view3d/window/performers/marchers/flagDesigns.ts",
        ],
        async setup(ctx) {
            return figuresGuardShot(ctx);
        },
    },
    {
        id: "figures-facing",
        kind: "still",
        // Figures turn with facing (fork #1371): with Show facing on, the tubas face side 2 and the
        // trumpets the back, each figure turned the way its caret points
        covers: [
            "apps/desktop/src/field/three/figures/figureTurn.ts",
            "apps/desktop/src/field/three/layers/FiguresLayer.tsx",
        ],
        async setup(ctx) {
            return figuresFacingShot(ctx);
        },
    },
    {
        id: "figures-with-dots",
        kind: "still",
        // The same, With dots: each performer's dot on their figure (fork #1319)
        covers: ["apps/desktop/src/field/three/layers/FiguresLayer.tsx"],
        async setup(ctx) {
            return figuresShot(ctx, true);
        },
    },
];

export default shots;
