// cspell:ignore rawvideo
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { Page } from "@playwright/test";
import { FieldProperties } from "@openmarch/core";
import { test, expect, type Show } from "../fixtures.mjs";
import { seedShowSql } from "../seed.mjs";
import {
    chooseVideoCamera,
    drawnMarchers,
    goTo,
    openToolbarTab,
    waitForField,
} from "../app.mjs";

/**
 * The video export (#207) draws its frames through the field off screen.
 * These check the video file it saves: its
 * size and length, and where the marchers are in its frames, against the
 * show file. Frames are read with ffmpeg.
 */

// T1 walks from (400, 300) to (600, 300) over page 1, beats 1 to 9 at half a
// second a beat; T2 stands at (400, 500), with no move of its own (Not
// defined). The show is 4 s long.
const seed = seedShowSql({
    beats: 16,
    measureStarts: [1, 5, 9, 13],
    pageStarts: [1],
    marchers: [1, 2].map((id) => ({
        id,
        section: "Trumpet",
        prefix: "T",
        order: id,
    })),
    positions: [
        [
            [1, 400, 300],
            [2, 400, 500],
        ],
        // T2 has no move on page 1: it's Not defined there, standing at home
        [[1, 600, 300]],
    ],
});
const SHOW_SECONDS = 4;
const FRAME = { width: 1920, height: 1080 };
/** `FIELD_MARGIN_PX` in `videoFrameRenderer.ts`: field units around the fitted field. */
const FIELD_MARGIN = 40;

/** Opens Export's Video tab, at 1080p: the mouse layout starts there, a touch screen at 720p */
const openVideoExport = async (page: Page) => {
    await openToolbarTab(page, "File");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("tab", { name: "Video" }).click();
    const resolution = page.getByRole("combobox", {
        name: /^(720p|1080p|4K)$/,
    });
    const { touchScreen } = test.info().project.use as {
        touchScreen?: boolean;
    };
    if (touchScreen) {
        await resolution.click();
        await page.getByRole("option", { name: "1080p" }).click();
    }
    await expect(resolution).toHaveText("1080p");
};

/** Where a field point lands in a frame of the default framing: the field fitted with its margin, centered. */
async function framePixel(show: Show) {
    const [row] = await show.query<{ json_data: string }>(
        "SELECT json_data FROM field_properties",
    );
    const field = new FieldProperties(JSON.parse(row.json_data));
    const zoom = Math.min(
        FRAME.width / (field.width + FIELD_MARGIN * 2),
        FRAME.height / (field.height + FIELD_MARGIN * 2),
    );
    const panX = (FRAME.width - field.width * zoom) / 2;
    const panY = (FRAME.height - field.height * zoom) / 2;
    return (x: number, y: number) => ({
        x: Math.round(panX + x * zoom),
        y: Math.round(panY + y * zoom),
    });
}

type Probe = { width: number; height: number; duration: number };

function probe(file: string): Probe {
    const out = JSON.parse(
        execFileSync("ffprobe", [
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
            file,
        ]).toString(),
    );
    return {
        width: out.streams[0].width,
        height: out.streams[0].height,
        duration: Number(out.format.duration),
    };
}

/** The frame shown at `seconds`, as RGB bytes. */
function frameAt(file: string, seconds: number) {
    const rgb = execFileSync(
        "ffmpeg",
        [
            "-v",
            "error",
            "-ss",
            String(seconds),
            "-i",
            file,
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ],
        { maxBuffer: FRAME.width * FRAME.height * 4 },
    );
    return (at: { x: number; y: number }) => {
        const i = (at.y * FRAME.width + at.x) * 3;
        return [rgb[i], rgb[i + 1], rgb[i + 2]];
    };
}

/** The darkest and brightest of a frame's pixels at `seconds`, 0 to 255, drawn small. */
function brightnessRange(file: string, seconds: number): [number, number] {
    const gray = execFileSync("ffmpeg", [
        ...["-v", "error", "-ss", String(seconds), "-i", file],
        ...["-frames:v", "1", "-vf", "scale=64:36", "-f", "rawvideo"],
        ...["-pix_fmt", "gray", "-"],
    ]);
    return [Math.min(...gray), Math.max(...gray)];
}

/** Within video compression's error of each other. */
const close = (a: number[], b: number[]) =>
    a.every((value, i) => Math.abs(value - b[i]) <= 40);

/** A prop's red fill, over the field. */
const isRed = ([r, g, b]: number[]) => r - g > 50 && r - b > 50;
/** Dark label text: neither field nor red fill. */
const isInk = ([r, g, b]: number[]) => r + g + b < 200;

/** How many field units in the box `x` × `y` (inclusive) have a pixel that passes `test`. */
function countPixels(
    test: (rgb: number[]) => boolean,
    at: (x: number, y: number) => number[],
    box: { x: [number, number]; y: [number, number] },
) {
    let count = 0;
    for (let y = box.y[0]; y <= box.y[1]; y++)
        for (let x = box.x[0]; x <= box.x[1]; x++) if (test(at(x, y))) count++;
    return count;
}

/** The bounding box (frame pixels, center and size) of each patch of red in the frame at `seconds`. */
function redBoxes(file: string, seconds: number) {
    const at = frameAt(file, seconds);
    // Every other pixel is enough to find a riser
    const step = 2;
    const cols = Math.floor(FRAME.width / step);
    const rows = Math.floor(FRAME.height / step);
    const seen = new Uint8Array(cols * rows);
    const red = (c: number, r: number) =>
        isRed(at({ x: c * step, y: r * step }));
    const boxes: {
        x: number;
        y: number;
        width: number;
        height: number;
        /** The mean height of its red pixels: where most of it is */
        meanY: number;
    }[] = [];
    for (let r0 = 0; r0 < rows; r0++)
        for (let c0 = 0; c0 < cols; c0++) {
            if (seen[r0 * cols + c0] || !red(c0, r0)) continue;
            let [minC, maxC, minR, maxR] = [c0, c0, r0, r0];
            let [count, sumR] = [0, 0];
            const queue = [[c0, r0]];
            seen[r0 * cols + c0] = 1;
            while (queue.length) {
                const [c, r] = queue.pop()!;
                count++;
                sumR += r;
                minC = Math.min(minC, c);
                maxC = Math.max(maxC, c);
                minR = Math.min(minR, r);
                maxR = Math.max(maxR, r);
                for (const [dc, dr] of [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ]) {
                    const [nc, nr] = [c + dc, r + dr];
                    if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
                    if (seen[nr * cols + nc] || !red(nc, nr)) continue;
                    seen[nr * cols + nc] = 1;
                    queue.push([nc, nr]);
                }
            }
            boxes.push({
                x: ((minC + maxC) / 2) * step,
                y: ((minR + maxR) / 2) * step,
                width: (maxC - minC + 1) * step,
                height: (maxR - minR + 1) * step,
                meanY: (sumR / count) * step,
            });
        }
    return boxes;
}

test.use({ seedSql: seed });
// Every frame is drawn and encoded on this machine's CPU
test.setTimeout(240_000);

test("saves a video of the show with the marchers where the show puts them", async ({
    show,
}) => {
    const { page } = show;
    // Paused at 2 s (measure 2) in the editor, T1 is partway through its move:
    // decided, drawn solid with its label off a keyframe. T2 has no move: Not
    // defined, drawn dashed (#478)
    await waitForField(page);
    await goTo(page, "m2");
    const drawn = async () => {
        const marchers = await drawnMarchers(page);
        const ids = (keep: (m: (typeof marchers)[number]) => boolean) =>
            marchers
                .filter(keep)
                .map((m) => m.drillNumber)
                .sort();
        return {
            notDefined: ids((m) => m.notDefined),
            walking: ids((m) => !m.notDefined && !m.labelBold),
        };
    };
    await expect.poll(drawn).toEqual({ notDefined: ["T2"], walking: ["T1"] });
    await openVideoExport(page);
    await page.getByRole("combobox", { name: /^\d+ fps$/ }).click();
    await page.getByRole("option", { name: "30 fps" }).click();
    const exportButton = page.getByRole("button", {
        name: "Export",
        exact: true,
    });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();
    await expect(page.getByText("Export completed!")).toBeVisible({
        timeout: 200_000,
    });

    const file = show.videoExportPath;
    const video = probe(file);
    expect(video.width).toBe(FRAME.width);
    expect(video.height).toBe(FRAME.height);
    expect(video.duration).toBeGreaterThan(SHOW_SECONDS - 0.1);
    expect(video.duration).toBeLessThan(SHOW_SECONDS + 0.2);

    const pixel = await framePixel(show);
    const first = frameAt(file, 0.05);
    const middle = frameAt(file, 2);
    const last = frameAt(file, 3.9);
    // T2 never moves: its dot's color, in every frame. On the first frame
    // everyone is on a keyframe; later frames draw T2 just as solid, though the
    // editor draws it dashed there (exports draw nobody dashed, #302, #478): a
    // dashed dot's middle is at most a 60% fill, far outside `close`
    const marcher = first(pixel(400, 500));
    expect(close(middle(pixel(400, 500)), marcher)).toBe(true);
    expect(close(last(pixel(400, 500)), marcher)).toBe(true);
    // T1 starts at x 400, is halfway at 2 s, and has nearly arrived by the end
    expect(close(first(pixel(400, 300)), marcher)).toBe(true);
    expect(close(middle(pixel(500, 300)), marcher)).toBe(true);
    expect(close(last(pixel(595, 300)), marcher)).toBe(true);
    // ...and where it was is field again
    expect(close(last(pixel(400, 300)), marcher)).toBe(false);
    expect(close(first(pixel(595, 300)), marcher)).toBe(false);
});

test.describe("with T2 off the field from measure 2 (a Visible cue, fork #1245)", () => {
    test.use({
        seedSql: [
            ...seed,
            // Beat 5 is 2 s in
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition)
             VALUES (900, 'visible', 5, 'builtin:visible.off', '{}', NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 2)",
        ],
    });

    test("leaves T2 out of the frames from its cue on", async ({ show }) => {
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        await page.getByRole("combobox", { name: /^\d+ fps$/ }).click();
        await page.getByRole("option", { name: "30 fps" }).click();
        const exportButton = page.getByRole("button", {
            name: "Export",
            exact: true,
        });
        await expect(exportButton).toBeEnabled();
        await exportButton.click();
        await expect(page.getByText("Export completed!")).toBeVisible({
            timeout: 200_000,
        });

        const file = show.videoExportPath;
        const pixel = await framePixel(show);
        // T1's dot on the first frame, the color every dot is drawn in
        const marcher = frameAt(file, 0.05)(pixel(400, 300));
        // T2 is drawn until its cue; after it the field shows where it stood
        const shown = frameAt(file, 1);
        const gone = frameAt(file, 3);
        expect(close(shown(pixel(400, 500)), marcher)).toBe(true);
        expect(close(gone(pixel(400, 500)), marcher)).toBe(false);
        // ...its drill number too: the band above its dot, where "T2" is drawn, changes. T2
        // doesn't move, so with its number still drawn the band would stay as it was
        let changed = 0;
        for (let y = 500 - 16; y <= 500 - 7; y++)
            for (let x = 394; x <= 406; x++)
                if (!close(shown(pixel(x, y)), gone(pixel(x, y)))) changed++;
        expect(changed).toBeGreaterThan(3);
    });
});

/** When every seeded prop was made: their settings are saved under it (`propViewKey`). */
const MADE_AT = "2026-01-02 03:04:05";

// Red props, on the field from the start of the show. Three 4 × 2 m risers:
// - 10 at (700, 500) faces front, wide across the field, and goes off the field on beat 7 (3 s)
// - 11 at (1000, 300) turns to side 2 on beat 3 (1 s), long down the field
// - 12 at (1300, 500), named "Riser", is made turned to side 2 on beat 7: it faces that turn
//   from the start of the show (#1242)
// and 13, a 4 × 4 m triangle at (300, 150) pointing to the back sideline, which a half turn shows
const prop = (
    id: number,
    x: number,
    y: number,
    { madeOn = 0, triangle = false } = {},
) => [
    `INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y, type, name) VALUES (${id}, 'Prop', 'PROP', ${id}, ${x}, ${y}, 'item', ${id === 12 ? "'Riser'" : "''"})`,
    `INSERT INTO items (id, marcher_id, kind, surface_type, color, created_at) VALUES (${id}, ${id}, 'prop', 'floor', 'rgba(255, 0, 0, 1)', '${MADE_AT}')`,
    triangle
        ? `INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth, custom_outline) VALUES (${id}, ${madeOn}, 'polygon', 4, 4, '{"points":[{"x":-0.5,"y":0.5},{"x":0.5,"y":0.5},{"x":0,"y":-0.5}]}')`
        : `INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (${id}, ${madeOn}, 'rectangle', 4, 2)`,
];
const cue = (
    id: number,
    type: string,
    beat: number,
    value: string,
    settings: string,
    prop: number,
) => [
    `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition)
     VALUES (${id}, '${type}', ${beat}, '${value}', '${settings}', NULL, NULL)`,
    `INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (${id}, ${prop})`,
];

const exportVideo = async (page: Page) => {
    await page.getByRole("combobox", { name: /^\d+ fps$/ }).click();
    await page.getByRole("option", { name: "30 fps" }).click();
    const exportButton = page.getByRole("button", {
        name: "Export",
        exact: true,
    });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();
    await expect(page.getByText("Export completed!")).toBeVisible({
        timeout: 200_000,
    });
};

const PROPS_SEED = [
    ...seed,
    ...prop(10, 700, 500),
    ...prop(11, 1000, 300),
    ...prop(12, 1300, 500, { madeOn: 7 }),
    ...prop(13, 300, 150, { triangle: true }),
    ...cue(900, "visible", 7, "builtin:visible.off", "{}", 10),
    ...cue(901, "facing", 3, "builtin:facing.angle", '{"degrees":90}', 11),
    ...cue(902, "facing", 7, "builtin:facing.angle", '{"degrees":90}', 12),
];

test.describe("with props at their size (#1265)", () => {
    test.use({
        seedSql: PROPS_SEED,
        // 12's name shown, and 13 hidden in the Props panel
        uiSettings: {
            propNameOverrides: { [`12@${MADE_AT}`]: true },
            hiddenPropIds: { [`13@${MADE_AT}`]: true },
        },
    });

    test("draws each prop's outline at its size and turn, not a dot", async ({
        show,
    }) => {
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        await exportVideo(page);

        const file = show.videoExportPath;
        const pixel = await framePixel(show);
        const redIn =
            (frame: ReturnType<typeof frameAt>) => (x: number, y: number) =>
                isRed(frame(pixel(x, y)));
        const red = redIn(frameAt(file, 2));
        // 4 m is 79 field units and 2 m is 39, so 30 units from the center is inside along a
        // riser's length and outside across it
        expect(red(700, 500), "10 is drawn").toBe(true);
        expect(red(730, 500), "10 reaches along its length").toBe(true);
        expect(red(670, 500), "10 reaches along its length").toBe(true);
        expect(
            red(700, 530),
            "10 is front-facing: not long down the field",
        ).toBe(false);
        expect(red(1000, 330), "11 has turned: long down the field").toBe(true);
        expect(red(1030, 300), "11 has turned: not wide across it").toBe(false);
        expect(red(1300, 530), "12 faces its turn before its made count").toBe(
            true,
        );
        expect(red(1330, 500), "12 faces its turn before its made count").toBe(
            false,
        );
        // 12's name is drawn over it in the theme's label color: dark pixels inside the riser,
        // which is 20 units each side of its center, clear of the yard lines
        const labelled = frameAt(file, 2);
        const ink = countPixels(isInk, (x, y) => labelled(pixel(x, y)), {
            x: [1300 - 15, 1300 + 15],
            y: [500 - 20, 500 + 20],
        });
        expect(ink, "12's name is drawn").toBeGreaterThan(10);
        // 10 leaves the field on its Visible cue; 11 stays
        const late = redIn(frameAt(file, 3.5));
        expect(late(700, 500), "10 is off the field after its cue").toBe(false);
        expect(late(1000, 300), "11 is still on the field").toBe(true);
        // A prop hidden in the Props panel is left out, as on the field
        expect(red(300, 170), "13 is hidden: not drawn").toBe(false);
    });
});

test.describe("with props at their size, seen from the performers' side (#1265)", () => {
    test.use({ seedSql: PROPS_SEED });

    test("turns the props with the field seen from the performers' side", async ({
        show,
    }) => {
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        await page.getByRole("radio", { name: "Performers" }).click();
        await exportVideo(page);

        // The props as drawn at 2 s, left to right. From the front they're 13 (the triangle), 10
        // (wide), 11 and 12 (long); turned half a turn, the order reverses, and 11, nearer the
        // back sideline, is drawn lower than 10 and 12
        const boxes = redBoxes(show.videoExportPath, 2)
            .filter((box) => box.width * box.height > 600)
            .sort((a, b) => a.x - b.x);
        expect(boxes, "four props drawn").toHaveLength(4);
        const [left, middle, right, triangle] = boxes;
        // The triangle turns with the field: its point is toward the bottom, so most of it is in
        // its top half. Not turned, it would point up, with most of it below its middle
        expect(
            triangle.meanY,
            "13 points to the bottom, turned with the field",
        ).toBeLessThan(triangle.y);
        expect(left.height > left.width, "12 is long down the field").toBe(
            true,
        );
        expect(middle.height > middle.width, "11 is long down the field").toBe(
            true,
        );
        expect(right.width > right.height, "10 is wide across the field").toBe(
            true,
        );
        expect(middle.y, "11 is below 12").toBeGreaterThan(left.y);
        expect(middle.y, "11 is below 10").toBeGreaterThan(right.y);
    });
});

test.describe("filming the 3D View with one camera", () => {
    test("offers the venue's cameras, and Director cameras once there is a cut", async ({
        show,
    }) => {
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        const picture = page.getByTestId("video-picture");
        await expect(picture).toHaveText("2D field");
        // Quality is a 3D picture's, and the background a 2D one's
        const background = page.getByText("Video background");
        await expect(page.getByTestId("video-quality")).toHaveCount(0);
        await expect(background).toBeVisible();
        await picture.click();
        // The cameras are listed once their venue is built
        await expect(
            page.getByRole("option", { name: "Press box", exact: true }),
        ).toBeVisible({ timeout: 60_000 });
        await expect(
            page.getByRole("option", {
                name: "Director cameras (no cuts yet)",
            }),
        ).toBeDisabled();
        await page
            .getByRole("option", { name: "Press box", exact: true })
            .click();
        await expect(page.getByTestId("video-quality")).toBeVisible();
        await expect(background).toHaveCount(0);

        // Closed to change something, Export comes back to the same camera
        await page.keyboard.press("Escape");
        await expect(picture).toHaveCount(0);
        await openVideoExport(page);
        await expect(picture).toHaveText("Press box");
        await expect(page.getByTestId("video-3d-preview")).toHaveAttribute(
            "data-drawn",
            "true",
            { timeout: 60_000 },
        );
    });

    test("previews what the chosen camera films", async ({ show }) => {
        test.setTimeout(240_000);
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        const preview = page.getByTestId("video-3d-preview");
        await expect(preview).toHaveCount(0);
        const pixels = () =>
            preview.locator("canvas").evaluate((canvas) => {
                const small = document.createElement("canvas");
                [small.width, small.height] = [32, 18];
                const ctx = small.getContext("2d")!;
                ctx.drawImage(canvas as HTMLCanvasElement, 0, 0, 32, 18);
                return [...ctx.getImageData(0, 0, 32, 18).data];
            });

        await chooseVideoCamera(page, "Press box");
        await expect(preview).toHaveText("Loading preview…");
        await expect(preview).toHaveAttribute("data-drawn", "true", {
            timeout: 90_000,
        });
        await expect(preview).toHaveText("");
        const pressBox = await pixels();
        // A picture, not a blank frame
        expect(
            Math.max(...pressBox.filter((_, i) => i % 4 === 0)),
        ).toBeGreaterThan(
            Math.min(...pressBox.filter((_, i) => i % 4 === 0)) + 60,
        );

        // Another camera films something else
        await chooseVideoCamera(page, "End zone");
        await expect(preview).toHaveAttribute("data-drawn", "false");
        await expect(preview).toHaveAttribute("data-drawn", "true", {
            timeout: 90_000,
        });
        const endZone = await pixels();
        const apart =
            endZone.reduce((sum, v, i) => sum + Math.abs(v - pressBox[i]), 0) /
            endZone.length;
        expect(apart).toBeGreaterThan(8);
    });
});

test.describe("a short show filmed by one camera", () => {
    // Without a graphics card a 3D frame takes seconds to draw: half a second of show
    test.use({
        seedSql: seedShowSql({
            beats: 8,
            beatSeconds: 0.0625,
            pageStarts: [1],
            marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
            positions: [[[1, 700, 300]], [[1, 720, 300]]],
        }),
    });

    test("saves a video filmed by the camera", async ({ show }) => {
        const { page } = show;
        await waitForField(page);
        await openVideoExport(page);
        await chooseVideoCamera(page, "Press box");
        await page.getByTestId("video-quality").click();
        await page.getByRole("option", { name: "Draft" }).click();
        // It starts on 1080p, or 720p on a touch screen
        await page.getByRole("combobox", { name: /^(1080p|720p)$/ }).click();
        await page.getByRole("option", { name: "720p" }).click();
        await exportVideo(page);

        const video = probe(show.videoExportPath);
        expect(video.width).toBe(1280);
        expect(video.height).toBe(720);
        expect(video.duration).toBeGreaterThan(0.4);
        expect(video.duration).toBeLessThan(0.7);
        // A picture, not a blank frame: grass, stands and sky differ in brightness
        const [low, high] = brightnessRange(show.videoExportPath, 0.2);
        expect(high - low).toBeGreaterThan(60);
    });
});

test.describe("losing WebGL mid-export", () => {
    test.use({
        // A 32 s show, so the export is still drawing when its context goes
        seedSql: seedShowSql({
            beats: 16,
            beatSeconds: 4,
            pageStarts: [1],
            marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
            positions: [[[1, 400, 300]], [[1, 600, 300]]],
        }),
        // Keeps every WebGL context the page makes, to lose the export's
        initScript: `{
            const getContext = HTMLCanvasElement.prototype.getContext;
            window.__omGlContexts = [];
            HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
                const context = getContext.call(this, type, ...rest);
                if (context && String(type).startsWith("webgl")) window.__omGlContexts.push(context);
                return context;
            };
        }`,
        // One pattern: a two-item array reads as a fixture tuple
        allowedPageErrors: [/Video export failed|context/i],
    });
    test.skip(
        ({ target }) => target !== "browser",
        "Reaches the export's context through an init script",
    );

    test("stops with an explanation and saves no video", async ({ show }) => {
        const { page } = show;
        await openVideoExport(page);
        const exportButton = page.getByRole("button", {
            name: "Export",
            exact: true,
        });
        await expect(exportButton).toBeEnabled();
        await exportButton.click();
        // The export's own field draws 1080p frames; the preview's is smaller
        const exportContext = `window.__omGlContexts.find(
            (c) => c.canvas.width === 1920 && c.canvas.height === 1080,
        )`;
        await expect.poll(() => page.evaluate(`!!${exportContext}`)).toBe(true);
        await page.evaluate(
            `${exportContext}.getExtension("WEBGL_lose_context").loseContext()`,
        );
        await expect(
            page.getByText("context was lost", { exact: false }),
        ).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText("Export completed!")).toHaveCount(0);
        expect(fs.existsSync(show.videoExportPath)).toBe(false);
    });
});

test.describe("without WebGL", () => {
    test.use({
        initScript: `{
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
                if (String(type).startsWith("webgl") || type === "experimental-webgl") return null;
                return getContext.call(this, type, ...rest);
            };
        }`,
        // Three's own report of the context it couldn't create
        allowedPageErrors: [/WebGL/],
    });
    test.skip(
        ({ target }) => target !== "browser",
        "Takes WebGL away with an init script",
    );

    test("says the export needs WebGL and can't start", async ({ show }) => {
        const { page } = show;
        await openVideoExport(page);
        await expect(
            page.getByText("Video export needs WebGL", { exact: false }),
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: "Export", exact: true }),
        ).toBeDisabled();
    });
});

test.describe("with music the app can't decode", () => {
    test.use({
        seedSql: [
            ...seed,
            // Stands in for a file the picker allows but Chromium can't decode, such as an Apple
            // Lossless .m4a
            `INSERT INTO audio_files (path, nickname, data, selected) VALUES ('/music/show.m4a', 'show.m4a', x'00000000', 1)`,
        ],
        allowedPageErrors: [/Audio decode error/],
    });

    test("makes a silent video and says why", async ({ show }) => {
        const { page } = show;
        await openVideoExport(page);
        await exportVideo(page);
        await expect(
            page.getByText("OpenMarch couldn't load the show's music"),
        ).toBeVisible();
        const file = show.videoExportPath;
        expect(probe(file).duration).toBeGreaterThan(SHOW_SECONDS - 0.1);
        const streams = execFileSync("ffprobe", [
            ...["-v", "error", "-show_entries", "stream=codec_type"],
            ...["-of", "csv=p=0", file],
        ]);
        expect(streams.toString().trim()).toBe("video");
    });
});

// cspell:ignore Efmt aresample
/** Seconds into the show's music where it clicks. */
const CLICKS = [1, 2.5];

/** A WAV of the show's length, silent but for a short click at each of `CLICKS`, as hex. */
function clickTrackHex() {
    const rate = 8000;
    const samples = new Int16Array(SHOW_SECONDS * rate);
    for (const at of CLICKS)
        samples.fill(20_000, at * rate, at * rate + rate / 100);
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + samples.byteLength, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(1, 22); // mono
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(samples.byteLength, 40);
    return Buffer.concat([header, Buffer.from(samples.buffer)]).toString("hex");
}

/** Seconds into a video where each click starts, as a player hears it. */
function clicksIn(file: string) {
    const rate = 48_000;
    const pcm = execFileSync(
        "ffmpeg",
        [
            ...["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate)],
            ...["-af", "aresample=async=1:first_pts=0", "-f", "s16le", "-"],
        ],
        { maxBuffer: rate * 2 * (SHOW_SECONDS + 2) },
    );
    const clicks: number[] = [];
    for (let i = 0; i < pcm.length / 2; i++) {
        const at = i / rate;
        if (Math.abs(pcm.readInt16LE(i * 2)) < 6000) continue;
        if (at - (clicks.at(-1) ?? -1) > 0.3) clicks.push(at);
    }
    return clicks;
}

test.describe("with music that clicks", () => {
    test.use({
        seedSql: [
            ...seed,
            `INSERT INTO audio_files (path, nickname, data, selected) VALUES ('/music/clicks.wav', 'clicks.wav', x'${clickTrackHex()}', 1)`,
        ],
    });

    test("the sound starts with the picture, without the encoder's lead-in", async ({
        show,
    }) => {
        const { page } = show;
        await openVideoExport(page);
        await exportVideo(page);
        const heard = clicksIn(show.videoExportPath);
        expect(heard).toHaveLength(CLICKS.length);
        // An encoder's lead-in is 21 ms or more
        heard.forEach((at, i) =>
            expect(Math.abs(at - CLICKS[i])).toBeLessThan(0.008),
        );
    });
});
