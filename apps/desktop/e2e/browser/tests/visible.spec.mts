import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    openCueTab,
    showAnimate,
    showAnimateOn,
    waitForIdle,
} from "../app.mjs";
import {
    ROW,
    blockSpan,
    blocks,
    cueBlock,
    keepInView,
    rowNames,
} from "../cueRows.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Visible cues (fork #1245): a marcher or prop goes off the field from a count, or comes back on.
// Off the field it isn't drawn or hit on the 2D field, unless Show on field › Hidden is on or it's
// selected: then it's drawn faint.
//
// Measures start every 4 beats: measure 3 starts on beat 9, measure 2 on beat 5.
const SHOW = seedShowSql({
    beats: 16,
    measureStarts: [1, 5, 9, 13],
    pageStarts: [1, 9],
    marchers: [1, 2].map((id) => ({
        id,
        section: "Trumpet",
        prefix: "T",
        order: id,
    })),
    positions: Array.from({ length: 3 }, (): SeedPosition[] => [
        [1, 400, 300],
        [2, 500, 300],
    ]),
});
test.use({ seedSql: SHOW });

/** Each drill number's dot opacity, as the field draws it now. */
async function opacities(page: Page) {
    const marchers = await drawnMarchers(page);
    return Object.fromEntries(marchers.map((m) => [m.drillNumber, m.opacity]));
}

const visibleCues = (show: Show) =>
    show.query(
        `SELECT c.beat_id, c.value, m.marcher_id FROM cues c
         JOIN cue_marchers m ON m.cue_id = c.id WHERE c.type = 'visible' ORDER BY c.id`,
    );

test("hides a marcher from the playhead, faint while selected, gone once not", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "T1");
    const t1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T1")!;
    await page.mouse.click(t1.screen.x, t1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-hideFromPlayhead").click();
    await waitForIdle(page);
    await expect
        .poll(() => visibleCues(show))
        .toEqual([{ beat_id: 9, value: "builtin:visible.off", marcher_id: 1 }]);
    // The menu's entry adds the cue without leaving Write, where the Cues row marks it
    await expect(page.getByTestId("workspace-view-write")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await expect(page.getByTestId("cues-row-visible")).toBeVisible();
    // The first Visible cue makes its lane appear, in Animate with its tab open
    await showAnimateOn(page, "Visible");
    await expect(blocks(page, "visible", ROW.selected)).toHaveAccessibleName(
        "Selected 1: Hidden. From Page 2, count 1 on",
    );
    // (The Visible tab draws everyone hidden faint: the rest is with another tab open)
    await openCueTab(page, "Position");
    // Still selected: drawn faint
    await expect.poll(async () => (await opacities(page)).T1).toBeLessThan(1);
    await expect
        .poll(async () => (await opacities(page)).T1)
        .toBeGreaterThan(0);
    // Select T2 alone: T1 isn't drawn, and a click where it stands selects nothing
    await clickMarcher(page, "T2");
    await expect.poll(async () => (await opacities(page)).T1).toBe(0);
    await page.mouse.click(t1.screen.x, t1.screen.y);
    await expect
        .poll(() => page.evaluate(() => window.fieldTest!.selection()))
        .toEqual([]);
    // Before the cue's count it's on the field
    await goTo(page, "m2");
    await waitForIdle(page);
    await expect.poll(async () => (await opacities(page)).T1).toBe(1);
});

test.describe("with T2 off the field from measure 3", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition)
             VALUES (900, 'visible', 9, 'builtin:visible.off', '{}', NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 2)",
        ],
    });

    test("Show on field › Hidden draws a marcher off the field faint", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m3");
        await waitForIdle(page);
        await expect.poll(async () => (await opacities(page)).T2).toBe(0);
        await page.getByTestId("field-display-overlays").click();
        await page.getByTestId("field-display-hidden").click();
        await expect
            .poll(async () => (await opacities(page)).T2)
            .toBeGreaterThan(0);
        await expect
            .poll(async () => (await opacities(page)).T2)
            .toBeLessThan(1);
    });

    test("draws no drill number for a marcher off the field", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m4");
        await waitForIdle(page);
        await expect.poll(async () => (await opacities(page)).T2).toBe(0);
        const marchers = await drawnMarchers(page);
        // The pixels around each dot, its drill number included
        const around = (drillNumber: string) => {
            const { screen } = marchers.find(
                (m) => m.drillNumber === drillNumber,
            )!;
            return page.screenshot({
                clip: {
                    x: screen.x - 40,
                    y: screen.y - 40,
                    width: 80,
                    height: 60,
                },
            });
        };
        const before = { t1: await around("T1"), t2: await around("T2") };
        // Turning the drill numbers off changes T1's pixels, and not T2's: it had none drawn
        await page.getByTestId("field-display-overlays").click();
        await page.getByTestId("field-display-labels-on").click();
        await page.keyboard.press("Escape");
        await waitForIdle(page);
        await expect
            .poll(async () => (await around("T1")).equals(before.t1))
            .toBe(false);
        expect((await around("T2")).equals(before.t2)).toBe(true);
    });

    test("the Visible lane shows T2 off the field, and its bar, picked, drags to another count", async ({
        show,
    }) => {
        const { page } = show;
        await waitForIdle(page);
        await showAnimate(page);
        // Animate opens on Position and draws only that lane (UI-41): Visible is kept in view
        const lane = page.getByTestId("visible-lane");
        await expect(lane).toHaveCount(0);
        await keepInView(page, "visible");
        await expect(lane).toBeVisible();
        // One row while its tab is closed: it says who is off the field and from where
        await expect(lane.getByTestId("visible-lane-row")).toHaveCount(0);
        await expect(blocks(page, "visible", ROW.band)).toHaveAccessibleName(
            "Everyone 2: T2: Hidden. From Page 2, count 1 on",
        );
        // A click on the lane's name opens its tab, and the section has a row of its own
        await lane.getByTestId("visible-lane-name").click();
        await expect
            .poll(() => rowNames(page, "visible"))
            .toEqual(["Trumpet2"]);
        const bar = cueBlock(page, "visible", 900, ROW.section("Trumpet"));
        await expect(bar).toBeVisible();
        // Lasting only: no end to drag
        await bar.hover();
        await expect(bar.getByTestId("visible-lane-cue-end")).toHaveCount(0);
        // The cue starts 8 counts into the show and lasts its other 8: drag it 2 counts later
        expect(await blockSpan(bar)).toEqual([8, 16]);
        const box = (await bar.boundingBox())!;
        const perCount = box.width / 8;
        expect(perCount).toBeGreaterThan(4);
        const from = { x: box.x + perCount / 2, y: box.y + box.height / 2 };
        // What a row holds is picked by a click, and picked it drags: a drag across it not
        // picked marks counts to add on (UI-40)
        await page.mouse.click(from.x, from.y);
        await expect(bar).toHaveAttribute("data-picked", "true");
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + perCount * 2, from.y, { steps: 12 });
        await page.mouse.up();
        await expect
            .poll(() => visibleCues(show))
            .toEqual([
                { beat_id: 11, value: "builtin:visible.off", marcher_id: 2 },
            ]);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => visibleCues(show))
            .toEqual([
                { beat_id: 9, value: "builtin:visible.off", marcher_id: 2 },
            ]);
    });
});
