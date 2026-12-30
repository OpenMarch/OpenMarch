import { test, expect } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    emulateTouchScreen,
    selectedDrillNumbers,
    showAnimateOn,
    tap,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { BAND_COUNTS, EVERYONE, denseSeedSql } from "../bandSeed.mjs";

// The cue lanes with more cues than fit (docs/timeline/ui.md, UI-33). Where a row's bars, marks
// or diamonds start too close together to draw, that stretch is one busy band, which says how
// many changes it holds and zooms the timeline in when clicked. A lane unfolds eight rows at
// most (the eighth sums up the rest), draws only what is in view, and shows a name only where
// the whole name fits.
//
// The busiest show there is (`denseSeedSql`): 48 performers over 64 counts, each with an
// Equipment cue and a Facing cue of their own on every count. 6,144 cues.
test.use({ seedSql: denseSeedSql() });

/** The most an unfolded lane is tall, in px: its one row, eight part rows and its padding */
const EQUIPMENT_MAX = 24 + 8 * 20 + 4;
/** The same for Facing: its name, its diamonds, eight rows and its padding */
const FACING_MAX = 20 + 20 + 8 * 20 + 4;
/**
 * The most elements a lane draws in this show at this window: seven part rows of 64 bars with
 * their handles and names, drawn at once only because the whole show fits the window. Before
 * UI-33 the Equipment lane alone drew over 18,000.
 */
const LANE_MAX_ELEMENTS = 4500;
/** The tallest the whole timeline is with a lane unfolded, in px */
const TIMELINE_MAX = 460;

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const lane = (page: Page, name: string) => page.getByTestId(`${name}-lane`);
const elementsIn = (page: Page, name: string) =>
    lane(page, name).locator("*").count();
const heightOf = async (page: Page, testId: string) =>
    (await page.getByTestId(testId).boundingBox())!.height;

/** Picks a group in the who panel */
async function pickWho(page: Page, name: string, count: number) {
    await page.getByTestId("who-button").click();
    await page
        .getByTestId("who-panel")
        .getByRole("button", { name, exact: true })
        .click();
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(count);
}

/**
 * How many of a lane's bars show a name: one whose words are on the bar's own line. A name that
 * does not fit whole is moved off that line and cut away, so it is in the page but not in sight.
 */
const namedBars = (page: Page, bar: string, name: string) =>
    page.evaluate(
        ([bar, name]) =>
            [
                ...document.querySelectorAll<HTMLElement>(
                    `[data-testid="${bar}"]`,
                ),
            ].filter((element) => {
                const words = element.querySelector<HTMLElement>(
                    `[data-testid="${name}"]`,
                );
                if (!words) return false;
                const box = element.getBoundingClientRect();
                const inner = words.getBoundingClientRect();
                return (
                    inner.width > 0 &&
                    inner.top >= box.top &&
                    inner.bottom <= box.bottom &&
                    inner.left >= box.left &&
                    inner.right <= box.right
                );
            }).length,
        [bar, name] as const,
    );

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("with nobody selected each lane's row is one busy band, and a lane unfolds eight rows at most", async ({
    show,
}) => {
    const { page } = show;
    // Animate opens on Equipment. Every count has 48 cues, each for one performer: no bar is
    // everyone's, so the row is its marks, and 64 marks of 48 cues each are one band
    const marks = page.getByTestId("equipment-lane-marks-band");
    await expect(marks).toHaveCount(1);
    await expect(marks).toHaveAttribute("data-changes", String(BAND_COUNTS));
    await expect(marks).toHaveAttribute(
        "data-cues",
        String(BAND_COUNTS * EVERYONE.length),
    );
    await expect(
        page.getByTestId("equipment-lane-marks-band-label"),
    ).toHaveText("64 changes · Each of 48 differs");
    await expect(marks).toHaveAttribute(
        "aria-label",
        /^64 changes, .+ to .+\. Each of 48 differs\. Click to zoom in\.$/,
    );
    // The Facing lane's diamonds, each a stack of 48, are one band too
    const keys = page.getByTestId("facing-lane-keys-band");
    await expect(keys).toHaveCount(1);
    await expect(keys).toHaveAttribute("data-changes", String(BAND_COUNTS));
    await expect(page.getByTestId("facing-lane-keys-band-label")).toHaveText(
        "64 changes · Each of 48 differs",
    );
    await expect(page.getByTestId("facing-lane-key")).toHaveCount(0);

    // 48 parts: seven rows, and one that sums up the other 41. Each row's cues are all one
    // performer's, so it is named for them
    await expect(page.getByTestId("equipment-lane-part")).toHaveCount(7);
    await expect(page.getByTestId("equipment-lane-part-name")).toHaveText([
        "T1",
        "T2",
        "T3",
        "T4",
        "T5",
        "T6",
        "T7",
    ]);
    const more = page.getByTestId("equipment-lane-more-rows");
    await expect(more).toHaveCount(1);
    await expect(more).toHaveAttribute("data-rows", "41");
    const moreName = page.getByTestId("equipment-lane-more-rows-name");
    await expect(moreName).toHaveText("+41 more");
    // The rest's cues, all 41 on every count, are a band of their own in it
    await expect(more.getByTestId("equipment-lane-band-label")).toHaveText(
        "64 changes",
    );
    await moreName.hover();
    await expect(
        page.getByRole("tooltip").filter({ hasText: "more parts" }),
    ).toHaveText("41 more parts. Select fewer performers to see each.");
    await page.mouse.move(0, 0);

    // The lanes stay small and the timeline leaves the field its room
    expect(await heightOf(page, "equipment-lane")).toBeLessThanOrEqual(
        EQUIPMENT_MAX,
    );
    expect(await heightOf(page, "timeline-mode-container")).toBeLessThan(
        TIMELINE_MAX,
    );
    expect(await elementsIn(page, "equipment")).toBeLessThan(LANE_MAX_ELEMENTS);
    expect(await elementsIn(page, "facing")).toBeLessThan(100);
    await page.screenshot({ path: test.info().outputPath("everyone.png") });
});

test("a selection's rows fold the same way; selecting fewer performers shows each part", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    // Twelve trumpets, each with cues of their own: seven rows and "+5 more"
    await expect(page.getByTestId("equipment-lane-part")).toHaveCount(7);
    await expect(page.getByTestId("equipment-lane-more-rows-name")).toHaveText(
        "+5 more",
    );
    await expect(
        page.getByTestId("equipment-lane-marks-band-label"),
    ).toHaveText("64 changes · Each of 12 differs");
    // Facing unfolds the same way: each trumpet's row is one band, with no diamond or handle
    await tab(page, "Facing").click();
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(7);
    await expect(page.getByTestId("facing-lane-more-rows-name")).toHaveText(
        "+5 more",
    );
    const rowBands = page
        .getByTestId("facing-lane-row")
        .getByTestId("facing-lane-band");
    await expect(rowBands).toHaveCount(7);
    await expect(rowBands.first()).toHaveAttribute("data-changes", "64");
    await expect(
        page.getByTestId("facing-lane-row-name").first(),
    ).toBeVisible();
    await expect(page.getByTestId("facing-lane-diamond")).toHaveCount(0);
    await expect(page.getByTestId("facing-lane-turn-tab")).toHaveCount(0);
    expect(await heightOf(page, "facing-lane")).toBeLessThanOrEqual(FACING_MAX);
    expect(await heightOf(page, "timeline-mode-container")).toBeLessThan(
        TIMELINE_MAX,
    );
    expect(await elementsIn(page, "facing")).toBeLessThan(300);
    await page.screenshot({ path: test.info().outputPath("trumpets.png") });

    // A click on a row's band zooms in far enough for the angle each turn holds
    await rowBands.first().click();
    await expect(rowBands).toHaveCount(0);
    await expect
        .poll(() => namedBars(page, "facing-lane-hold", "facing-lane-label"))
        .toBeGreaterThan(20);

    // Six tubas fit: a row each, and no row for the rest
    await pickWho(page, "Tuba", 6);
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(6);
    await expect(page.getByTestId("facing-lane-more-rows")).toHaveCount(0);
    await tab(page, "Equipment").click();
    await expect(page.getByTestId("equipment-lane-part")).toHaveCount(6);
    await expect(page.getByTestId("equipment-lane-more-rows")).toHaveCount(0);
});

test("a click on a band zooms in around the count clicked until its cues are bars with names, and changes nothing else", async ({
    show,
}) => {
    const { page } = show;
    // A window the zoomed show is wider than, to see that only what is in view is drawn
    await page.setViewportSize({ width: 1100, height: 900 });
    await waitForIdle(page);
    await pickWho(page, "Trumpet", 12);
    const readout = page.getByTestId("timeline-readout");
    const bars = page.getByTestId("equipment-lane-cue");
    const band = page.getByTestId("equipment-lane-marks-band");
    await expect(band).toHaveCount(1);
    // The trumpets' own bars have room to be bars, but none for a name: none shows a piece of one
    await expect(bars).toHaveCount(7 * BAND_COUNTS);
    await expect(page.getByTestId("equipment-lane-cue-name")).toHaveCount(0);

    // Pick T1's cue on count 30: it is one of the cues in the band of marks, which marks it
    const cueId = 31;
    const bar = page.locator(
        `[data-testid="equipment-lane-cue"][data-cue-id="${cueId}"]`,
    );
    await bar.click();
    await expect(bar).toHaveAttribute("data-picked", "true");
    await expect(
        page.getByTestId("equipment-lane-marks-band-picked"),
    ).toHaveCount(1);
    const before = await readout.textContent();

    // Right-click does nothing: a band has no menu
    await band.click({ button: "right", position: { x: 300, y: 8 } });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(band).toHaveCount(1);

    // Click the band over the picked bar
    const at = (await bar.boundingBox())!;
    const x = at.x + at.width / 2;
    const bandBox = (await band.boundingBox())!;
    await page.mouse.click(x, bandBox.y + bandBox.height / 2);
    // Zoomed in, each mark has room: the band is gone, and the bars carry their names
    await expect(band).toHaveCount(0);
    await expect
        .poll(() =>
            namedBars(page, "equipment-lane-cue", "equipment-lane-cue-value"),
        )
        .toBeGreaterThan(20);
    // The count that was clicked is still under the pointer
    const after = (await bar.boundingBox())!;
    expect(after.width).toBeGreaterThan(40);
    expect(after.x).toBeLessThanOrEqual(x);
    expect(after.x + after.width).toBeGreaterThanOrEqual(x);
    // The playhead, the selection and the picked cue are as they were
    expect(await readout.textContent()).toBe(before);
    expect(await selectedDrillNumbers(page)).toHaveLength(12);
    await expect(bar).toHaveAttribute("data-picked", "true");
    // Only what is in view is drawn: fewer bars than before, though each is wider
    expect(await bars.count()).toBeLessThan(7 * BAND_COUNTS);
    expect(await elementsIn(page, "equipment")).toBeLessThan(LANE_MAX_ELEMENTS);
    await page.screenshot({ path: test.info().outputPath("zoomed.png") });
});

test("Enter on a band zooms in, and the diamonds it held can be stepped along", async ({
    show,
}) => {
    const { page } = show;
    const band = page.getByTestId("facing-lane-keys-band");
    await expect(band).toHaveCount(1);
    await band.focus();
    await page.keyboard.press("Enter");
    await expect(band).toHaveCount(0);
    // Each count's diamond is drawn now, a stack for its 48 cues
    const keys = page.getByTestId("facing-lane-key");
    await expect.poll(() => keys.count()).toBeGreaterThan(10);
    await expect(
        page.getByTestId("facing-lane-key-shared").first(),
    ).toHaveAttribute("data-layers", "3");
});

test("Previous change and Next change step through every change inside a band", async ({
    show,
}) => {
    const { page } = show;
    const readout = page.getByTestId("timeline-readout");
    await expect(page.getByTestId("equipment-lane-marks-band")).toHaveCount(1);
    // Every count is a change: each press is one count on
    const seen: string[] = [(await readout.textContent()) ?? ""];
    for (let step = 0; step < 4; step++) {
        await page.keyboard.press(".");
        await expect
            .poll(() => readout.textContent())
            .not.toBe(seen[seen.length - 1]);
        seen.push((await readout.textContent()) ?? "");
    }
    expect(new Set(seen).size).toBe(5);
    await page.keyboard.press(",");
    await expect.poll(() => readout.textContent()).toBe(seen[3]);
    // The band is still one band: stepping moved the playhead, not the zoom
    await expect(page.getByTestId("equipment-lane-marks-band")).toHaveCount(1);
});

test("on a touch screen things need a finger's room: rows of bars are bands, and a tap zooms in", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    await page.reload();
    await waitForSettledField(page);
    // The reloaded app opens Animate on Position; the rows are the Equipment tab's
    await showAnimateOn(page, "Equipment");
    await waitForIdle(page);
    // A bar a count wide is too little for a finger here: each performer's row is one band, and
    // says whose it is, as each of its bars would
    const rowBands = page
        .getByTestId("equipment-lane-part")
        .getByTestId("equipment-lane-band");
    await expect(rowBands).toHaveCount(7);
    await expect(
        page
            .getByTestId("equipment-lane-part")
            .first()
            .getByTestId("equipment-lane-band-label"),
    ).toHaveText("64 changes");
    await expect(rowBands.first()).toHaveAttribute(
        "aria-label",
        /^64 changes, .+\. Tap to zoom in\.$/,
    );
    await expect(page.getByTestId("equipment-lane-cue")).toHaveCount(0);
    const box = (await rowBands.first().boundingBox())!;
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(rowBands).toHaveCount(0);
    await expect
        .poll(() =>
            namedBars(page, "equipment-lane-cue", "equipment-lane-cue-value"),
        )
        .toBeGreaterThan(10);
    await page.screenshot({ path: test.info().outputPath("touch.png") });
    await stop();
});
