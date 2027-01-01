import { test, expect, type Show } from "../fixtures.mjs";
import type { Locator, Page } from "@playwright/test";
import {
    emulateTouchScreen,
    showAnimateOn,
    showWorkspaceMode,
    tap,
    waitForField,
    waitForSettledField,
    waitForIdle,
    waitForTouchLayout,
} from "../app.mjs";
import { cueBlock, pickBlock } from "../cueRows.mjs";
import { seedShowSql } from "../seed.mjs";

// The Equipment lane (fork #992): a cue's bar has edges like a move's clip. Dragging the end edge
// sets where the cue ends, and one undo puts it back.
//
// Pages flag at beats 9, 17 and 25, four beats a measure. T1 and T2 take rifles on beat 3 for two
// counts, an even way from any page flag or measure line, so the drag isn't pulled onto one.
test.use({
    seedSql: [
        ...seedShowSql({
            beats: 32,
            measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
            pageStarts: [1, 9, 17],
            marchers: [1, 2, 3].map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [
                [
                    [1, 400, 300],
                    [2, 500, 300],
                    [3, 600, 300],
                ],
                [
                    [1, 400, 340],
                    [2, 500, 340],
                    [3, 600, 340],
                ],
                [
                    [1, 400, 380],
                    [2, 500, 380],
                    [3, 600, 380],
                ],
                [
                    [1, 400, 420],
                    [2, 500, 420],
                    [3, 600, 420],
                ],
            ],
        }),
        `INSERT INTO cues (id, type, beat_id, value, length, label)
         VALUES (1, 'equipment', 3, 'builtin:equipment.rifle', 2, 'T1, T2')`,
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (1, 1), (1, 2)",
    ],
});

/** The cue's length in counts (null: lasting), as saved. */
const savedLength = async (show: Show) => {
    const [row] = await show.query<{ length: number | null }>(
        "SELECT length FROM cues WHERE id = 1",
    );
    return row?.length;
};

// The cue lanes are Animate's; Write shows the Cues row in their place (below)
test.beforeEach(async ({ show }) => {
    await waitForField(show.page);
    await showAnimateOn(show.page, "Equipment");
});

test("dragging a cue's end edge sets where it ends, and one undo puts it back", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    const bar = cueBlock(page, "equipment", 1);
    await expect(bar).toBeVisible();
    await waitForIdle(page);
    expect(await savedLength(show)).toBe(2);

    // Two counts wide: one count is half the bar
    const box = (await bar.boundingBox())!;
    const perCount = box.width / 2;
    // Edges are a picked bar's: nothing on a bar that is not picked drags it (UI-43)
    await expect(bar.getByTestId("equipment-lane-cue-end")).toHaveCount(0);
    await bar.click();
    const end = bar.getByTestId("equipment-lane-cue-end");
    await expect(end).toBeAttached();
    const grip = (await end.boundingBox())!;
    const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + perCount * 3, from.y, { steps: 12 });
    await page.mouse.up();

    // Three counts later: five counts long, one undo step
    await expect.poll(() => savedLength(show)).toBe(5);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => savedLength(show)).toBe(2);
});

/** Where the playhead's line is drawn, in viewport pixels */
const playheadX = async (page: Page) => {
    const box = (await page.getByTestId("timeline-playhead").boundingBox())!;
    return box.x + box.width / 2;
};

/** The cue's bar, one count's width, and a spot in its row on empty lane space */
async function laneSpots(page: Page) {
    await waitForField(page);
    const bar = cueBlock(page, "equipment", 1);
    await expect(bar).toBeVisible();
    await waitForIdle(page);
    const box = (await bar.boundingBox())!;
    const perCount = box.width / 2;
    // Halfway through a count, 5 counts past the bar's end: clear of every page flag and measure
    const empty = {
        x: box.x + box.width + perCount * 5.5,
        y: box.y + box.height / 2,
    };
    return { bar, box, perCount, empty };
}

const expectPlayheadNear = async (page: Page, x: number, within: number) =>
    expect
        .poll(async () => Math.abs((await playheadX(page)) - x))
        .toBeLessThanOrEqual(within);

const tapOn = async (page: Page, locator: Locator) => {
    const box = (await locator.boundingBox())!;
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
};

// #1288 follow-up: a click on empty lane space moves the playhead, as on the audio lane; a click
// on a bar picks the cue and puts the playhead on the count clicked, not at the cue's end (UI-43)
test("a click on empty lane space moves the playhead there; a click on the bar picks it with the playhead on the count clicked", async ({
    show,
}) => {
    const { page } = show;
    const { bar, box, perCount, empty } = await laneSpots(page);
    await page.mouse.click(empty.x, empty.y);
    await expectPlayheadNear(page, empty.x, perCount / 2 + 1);

    // Inside its second count: the playhead goes to that count's start, the bar's middle
    await bar.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
    await expect(bar).toHaveClass(/ring-accent/);
    await expectPlayheadNear(page, box.x + box.width / 2, 3);
    expect(await savedLength(show)).toBe(2);
});

test("a finger's tap on empty lane space moves the playhead there; a tap on the bar picks it with the playhead on the count tapped", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    try {
        // Measured in the touch layout, once it is up
        await waitForTouchLayout(page);
        await waitForSettledField(page);
        const { bar, box, perCount, empty } = await laneSpots(page);
        await tap(page, empty);
        await expectPlayheadNear(page, empty.x, perCount / 2 + 1);

        await tap(page, {
            x: box.x + box.width * 0.75,
            y: box.y + box.height / 2,
        });
        await expect(bar).toHaveClass(/ring-accent/);
        await expectPlayheadNear(page, box.x + box.width / 2, 3);
        expect(await savedLength(show)).toBe(2);
    } finally {
        await stop();
    }
});

/** The Cues row's one mark (the rifle cue), and the row, in viewport pixels */
async function cuesRowSpots(page: Page) {
    const row = page.getByTestId("cues-row");
    await expect(row).toBeVisible();
    await waitForIdle(page);
    const mark = (await page.getByTestId("cues-row-equipment").boundingBox())!;
    const box = (await row.boundingBox())!;
    return { row, mark, y: box.y + box.height / 2 };
}
/**
 * How near the playhead's box is to a count's line, in px: its grab area isn't centered on the
 * line in every state. A tenth of a count here, so the count is never in doubt
 */
const NEAR = 6;
const expectMode = (page: Page, mode: "write" | "animate") =>
    expect(page.getByTestId(`workspace-view-${mode}`)).toHaveAttribute(
        "aria-checked",
        "true",
    );

// Write (UI-28): the cue lanes and the Lanes button go, and one read-only Cues row marks where the
// cues are. A click on it shows Animate with the playhead on the clicked count
test("Write shows the cues as one Cues row; a click on it shows Animate with the playhead on the clicked count", async ({
    show,
}) => {
    const { page } = show;
    // In Animate: where the cue's bar starts, a count's width, and the show's first count
    const { box, perCount } = await laneSpots(page);
    const start = await playheadX(page);
    await expect(page.getByTestId("cues-row")).toHaveCount(0);

    await showWorkspaceMode(page, "write");
    await expect(page.getByTestId("equipment-lane")).toHaveCount(0);
    await expect(page.getByTestId("timeline-lanes-button")).toHaveCount(0);
    const { mark, y } = await cuesRowSpots(page);
    // The mark is on the cue's count (two past the show's first, where the playhead is),
    // small, with nothing to read or drag. Write's timeline has no names column, so it fits
    // its counts to a wider view: a count there has its own width
    expect((box.x - start) / perCount).toBeCloseTo(2, 1);
    const writeCount = (mark.x - (await playheadX(page))) / 2;
    expect(Math.abs(writeCount / perCount - 1)).toBeLessThan(0.2);
    expect(mark.width).toBeLessThanOrEqual(4);
    await page.screenshot({
        path: test.info().outputPath("cues-row.png"),
    });

    // A click beside the mark lands on the cue's count
    await page.mouse.click(mark.x + mark.width + 3, y);
    await expectMode(page, "animate");
    await expect(cueBlock(page, "equipment", 1)).toBeVisible();
    await expect(page.getByTestId("cues-row")).toHaveCount(0);
    await expectPlayheadNear(page, box.x, NEAR);
    // Nothing is picked or changed by it
    expect(await savedLength(show)).toBe(2);

    // Away from every mark: the nearest whole count
    await showWorkspaceMode(page, "write");
    const again = await cuesRowSpots(page);
    const x = again.mark.x + writeCount * 9.3;
    await page.mouse.click(x, again.y);
    await expectMode(page, "animate");
    await expectPlayheadNear(page, box.x + perCount * 9, NEAR);
});

test("a show with no cues has no Cues row", async ({ show }) => {
    const { page } = show;
    await showWorkspaceMode(page, "write");
    await expect(page.getByTestId("cues-row")).toBeVisible();
    // The show's only cue, deleted from its tab in Animate
    await showAnimateOn(page, "Equipment");
    await pickBlock(cueBlock(page, "equipment", 1));
    await page.getByTestId("cue-settings-delete").click();
    await expect.poll(() => show.query("SELECT id FROM cues")).toHaveLength(0);
    await showWorkspaceMode(page, "write");
    await waitForIdle(page);
    await expect(page.getByTestId("cues-row")).toHaveCount(0);
});

test("on a tablet, a tap on the Cues row shows Animate at the tapped count", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    try {
        await waitForTouchLayout(page);
        await waitForSettledField(page);
        const { box } = await laneSpots(page);
        await tapOn(page, page.getByTestId("workspace-view-write"));
        await expectMode(page, "write");
        await expect(page.getByTestId("equipment-lane")).toHaveCount(0);
        const { mark, y } = await cuesRowSpots(page);
        await tap(page, { x: mark.x + 1, y });
        await expectMode(page, "animate");
        await expectPlayheadNear(page, box.x, NEAR);
    } finally {
        await stop();
    }
});

// The Lanes button (#992): an icon in the timeline's bottom-left corner. It is found by its name,
// the count beside its icon follows the hidden lanes, and it stays in the corner while the timeline scrolls.
test("the Lanes button sits in the bottom-left corner, counts hidden lanes, stays put while the timeline scrolls, and never covers a lane label", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);
    const lanes = page.getByRole("button", { name: "Lanes", exact: true });
    await expect(lanes).toBeVisible();

    const pane = (await page.getByTestId("timeline-pane").boundingBox())!;
    const corner = async () => {
        const box = (await lanes.boundingBox())!;
        return {
            x: box.x,
            y: box.y,
            left: box.x - pane.x,
            bottom: pane.y + pane.height - (box.y + box.height),
        };
    };
    const before = await corner();
    expect(before.left).toBeLessThanOrEqual(80);
    expect(before.bottom).toBeLessThanOrEqual(80);

    // The viewport must really move, or "the button didn't move" proves nothing
    const viewport = page.getByTestId("timeline-viewport");
    const scroll = await viewport.evaluate((v) => {
        const start = v.scrollLeft;
        v.scrollLeft += 500;
        return { start, end: v.scrollLeft };
    });
    expect(scroll.end - scroll.start).toBeGreaterThanOrEqual(400);
    await waitForIdle(page);
    // Retries until the layout settles, so a frame of motion doesn't fail the check
    await expect
        .poll(async () => {
            const now = await corner();
            return Math.max(
                Math.abs(now.x - before.x),
                Math.abs(now.y - before.y),
            );
        })
        .toBeLessThanOrEqual(1);
    // Scrolled, the lane's labels stick clear of the button rather than under it, measured from
    // where a label's content starts (past its padding)
    // By test id: its name changes once a lane is hidden
    const buttonRight = async () => {
        const box = (await page
            .getByTestId("timeline-lanes-button")
            .boundingBox())!;
        return box.x + box.width;
    };
    // The lane's own name, and a part row's (the tab is open: the cue for T1 and T2 has a row)
    for (const id of ["equipment-lane-header", "equipment-lane-row-name"]) {
        await expect
            .poll(async () => {
                const contentLeft = await page
                    .getByTestId(id)
                    .first()
                    .evaluate(
                        (el) =>
                            el.getBoundingClientRect().left +
                            parseFloat(getComputedStyle(el).paddingLeft),
                    );
                return contentLeft - (await buttonRight());
            })
            .toBeGreaterThanOrEqual(0);
    }
    await viewport.evaluate((v) => {
        v.scrollLeft = 0;
    });

    const rightWithoutCount = await buttonRight();
    await page.getByTestId("equipment-lane-hide").click();
    await expect(
        page.getByRole("button", { name: "Lanes · 1 hidden", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("timeline-lanes-hidden-count")).toHaveText(
        "1",
    );
    // The count widens the button, but no further right than where lane labels stick
    const edge = await viewport.evaluate(
        (v) =>
            v.getBoundingClientRect().left +
            parseFloat(
                getComputedStyle(v).getPropertyValue("--lane-label-inset"),
            ),
    );
    expect(await buttonRight()).toBeLessThanOrEqual(
        Math.max(edge, rightWithoutCount) + 0.5,
    );
});

// On a tablet the Lanes button is drawn small, and a finger's press just off its tile still opens
// the list
test("a finger's tap just off the Lanes button's tile opens the lanes list", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);
    const stop = await emulateTouchScreen(page);
    try {
        const button = page.getByTestId("timeline-lanes-button");
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(box.height).toBeLessThan(44);
        await tap(page, { x: box.x + box.width / 2, y: box.y - 5 });
        await expect(page.getByTestId("timeline-lanes-menu")).toBeVisible();
    } finally {
        await stop();
    }
});

// On a tablet the lane's labels are drawn at their desktop size, so the lane's name stays in its own
// row above the rows' names, and a finger's press just off the eye button still hides the lane
test("on a tablet the lane's name keeps its row, and a tap just off its eye button hides the lane", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);
    const stop = await emulateTouchScreen(page);
    try {
        // The touch layout follows the screen a moment after it changes: a tap before then
        // would be aimed at the mouse layout, where the eye has no room around it to press
        await expect(page.locator("html")).toHaveAttribute(
            "data-input",
            "touch",
        );
        const header = (await page
            .getByTestId("equipment-lane-header")
            .boundingBox())!;
        const rowName = (await page
            .getByTestId("equipment-lane-row-name")
            .first()
            .boundingBox())!;
        expect(header.height).toBeLessThan(44);
        expect(rowName.height).toBeLessThan(44);
        expect(header.y + header.height).toBeLessThanOrEqual(rowName.y + 0.5);

        const hide = (await page
            .getByTestId("equipment-lane-hide")
            .boundingBox())!;
        expect(hide.width).toBeLessThan(44);
        await tap(page, {
            x: hide.x + hide.width + 6,
            y: hide.y + hide.height / 2,
        });
        await expect(page.getByTestId("equipment-lane")).toHaveCount(0);
    } finally {
        await stop();
    }
});
