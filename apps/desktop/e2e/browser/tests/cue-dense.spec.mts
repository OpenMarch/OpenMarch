import { test, expect } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    clickMarcher,
    emulateTouchScreen,
    selectedDrillNumbers,
    showAnimateOn,
    tap,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
} from "../app.mjs";
import { BAND_COUNTS, denseSeedSql } from "../bandSeed.mjs";
import {
    ROW,
    blockTexts,
    blocks,
    cueBlock,
    list,
    listLines,
    row,
    rowNames,
    showRows,
    pickBlock,
    keepInView,
} from "../cueRows.mjs";

// The cue lanes with more cues than fit (docs/timeline/ui.md, UI-39; the Facing lane, UI-33). A
// value lane's rows are always the band's families, sections and saved groups: where a row's
// people each do their own thing it is one block that says how many parts there are, and a
// click on it lists every one of their cues. Nothing is cut to "+N more", and only what is in
// view is drawn. The Facing lane keeps its busy bands, which zoom in when clicked.
//
// The busiest show there is (`denseSeedSql`): 48 performers over 64 counts, each with an
// Equipment cue and a Facing cue of their own on every count. 6,144 cues.
test.use({ seedSql: denseSeedSql() });

/**
 * The most an open value lane is tall, in px: its name, its map of the show and eight rows.
 * More rows than that scroll inside it
 */
const EQUIPMENT_MAX = 20 + 28 + 8 * 26 + 6;
/** The same for Facing: its name, its diamonds, eight rows and its padding */
const FACING_MAX = 20 + 20 + 8 * 20 + 4;
/**
 * The most elements the Equipment lane draws in this show: seven rows of one block each, their
 * names, and the map. Before UI-33 the lane drew over 18,000, and before UI-39 up to 4,500.
 */
const LANE_MAX_ELEMENTS = 300;
/** The tallest the whole timeline is with a lane open, in px */
const TIMELINE_MAX = 520;

const tab = (page: Page, name: string) =>
    page.getByRole("tab", { name, exact: true });
const lane = (page: Page, name: string) => page.getByTestId(`${name}-lane`);
const elementsIn = (page: Page, name: string) =>
    lane(page, name).locator("*").count();
const heightOf = async (page: Page, testId: string) =>
    (await page.getByTestId(testId).boundingBox())!.height;

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, size: number) =>
    pickWhoIn(page, name, { size });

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

const BAND_ROWS = [
    "Everyone48",
    "Brass26",
    "Trumpet12",
    "Mellophone8",
    "Tuba6",
    "Snare6",
    "Color Guard16",
    "Groups2",
];
/** T1's Equipment cue on count 30: cue `n` is T1's on count `n - 1` */
const T1_COUNT_30 = 31;

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Equipment");
    await waitForIdle(show.page);
});

test("with nobody selected each row is one block that says how many parts it has, and no row is summed up", async ({
    show,
}) => {
    const { page } = show;
    // Animate opens on Equipment: the same rows a quiet show has. Every count has 48 cues,
    // each for one performer, so no row has anything to say of everyone in it: each is one
    // block for the whole show, which says how many parts there are and opens their cues
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    await expect(blocks(page, "equipment")).toHaveCount(6);
    await expect
        .poll(() => blockTexts(page, "equipment", ROW.section("Trumpet")))
        .toEqual([
            "Trumpet 12: 4 different parts. The whole show. Click for the exact moves.",
        ]);
    const many = blocks(page, "equipment", ROW.section("Trumpet"));
    await expect(many).toHaveAttribute("data-kind", "many");
    await expect(many).toHaveText("4 different parts");
    // Nothing stands for rows that aren't shown
    await expect(
        lane(page, "equipment").locator(
            '[data-testid$="-more-rows"], [data-testid$="-more"]',
        ),
    ).toHaveCount(0);
    await expect(lane(page, "equipment").getByText(/^\+\d+/)).toHaveCount(0);

    // The Facing lane, kept in view beside Equipment (UI-41): its diamonds, each a stack of
    // 48, are one band (UI-33)
    await keepInView(page, "facing");
    const keys = page.getByTestId("facing-lane-keys-band");
    await expect(keys).toHaveCount(1);
    await expect(keys).toHaveAttribute("data-changes", String(BAND_COUNTS));
    await expect(page.getByTestId("facing-lane-keys-band-label")).toHaveText(
        "64 changes · Each of 48 differs",
    );
    await expect(page.getByTestId("facing-lane-key")).toHaveCount(0);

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

test("a selection changes no row; one performer's Selected row has each of their cues to pick", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet", 12);
    // Twelve trumpets, each with cues of their own: still their one row, marked as the selection
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    await expect(
        row(page, "equipment", ROW.section("Trumpet")),
    ).toHaveAttribute("data-selection", "exact");
    await expect(blocks(page, "equipment")).toHaveCount(6);
    // Facing unfolds its own way (UI-33): each trumpet's row is one band, with no diamond or handle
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

    // Six tubas: a Facing row each, and their one Equipment row
    await pickWho(page, "Tuba", 6);
    await expect(page.getByTestId("facing-lane-row")).toHaveCount(6);
    await expect(page.getByTestId("facing-lane-more-rows")).toHaveCount(0);
    await tab(page, "Equipment").click();
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    await expect(row(page, "equipment", ROW.section("Tuba"))).toHaveAttribute(
        "data-selection",
        "exact",
    );

    // One performer alone is no row: a Selected row, where each of their cues in view is a
    // block of its own to pick
    await clickMarcher(page, "T1");
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T1"]);
    await expect
        .poll(() => rowNames(page, "equipment"))
        .toEqual(["Selected1", ...BAND_ROWS]);
    const own = cueBlock(page, "equipment", T1_COUNT_30, ROW.selected);
    await pickBlock(own);
    await expect(own).toHaveAttribute("data-picked", "true");
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    // Their section's row holds the picked cue, and says so with a ring
    await expect(
        blocks(page, "equipment", ROW.section("Trumpet")),
    ).toHaveAttribute("data-picked", "within");
    expect(await elementsIn(page, "equipment")).toBeLessThan(900);
});

test("a click on a row's block lists its people's cues, a few at a time; the find box narrows it and a line picks its cue", async ({
    show,
}) => {
    const { page } = show;
    await page.setViewportSize({ width: 1100, height: 900 });
    await waitForIdle(page);
    const readout = page.getByTestId("timeline-readout");
    const before = await readout.textContent();

    // Right-click does nothing: a block of many cues has no menu
    const many = blocks(page, "equipment", ROW.section("Trumpet"));
    await many.click({ button: "right" });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(list(page, "equipment")).toHaveCount(0);

    // A click opens the exact moves in the rows' place: every trumpet's cue, by page
    await many.click();
    await expect(list(page, "equipment")).toBeVisible();
    await expect(page.getByTestId("equipment-lane-rows")).toHaveCount(0);
    await expect(page.getByTestId("equipment-lane-list-title")).toHaveText(
        "Exact moves · Trumpet 12",
    );
    await expect(page.getByTestId("equipment-lane-list-pick-all")).toHaveText(
        "Pick all 768 cues",
    );
    await expect(
        page.getByTestId("equipment-lane-list-page").first(),
    ).toHaveText("Start of the show");
    // 768 cues, and only the lines in view are in the page
    expect(await listLines(page, "equipment").count()).toBeLessThan(60);
    expect(await elementsIn(page, "equipment")).toBeLessThan(900);
    // Opening it moved nothing
    expect(await readout.textContent()).toBe(before);
    await page.screenshot({ path: test.info().outputPath("list.png") });

    // The find box narrows it to one performer
    await page.getByTestId("equipment-lane-list-find").fill("T1");
    await expect(page.getByTestId("equipment-lane-list-title")).toHaveText(
        "Exact moves · T1",
    );
    // T1's cue on count 30: its line moves the playhead there and picks the cue
    const mine = page.locator(
        '[data-testid="equipment-lane-list-line"][data-kind="equipment"][data-from="30"]',
    );
    const lines = page.getByTestId("equipment-lane-list-lines");
    // A view's height at a time: the line is some 60 lines down, and a smaller step only reached
    // it on the last poll the time allows
    await expect
        .poll(
            async () => {
                if ((await mine.count()) === 0)
                    await lines.evaluate(
                        (el) => (el.scrollTop += el.clientHeight),
                    );
                return mine.count();
            },
            { timeout: 15_000 },
        )
        .toBe(1);
    await mine.getByTestId("equipment-lane-list-line-go").click();
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    await expect.poll(() => readout.textContent()).not.toBe(before);
    await expect(readout).toContainText("ct 14/16");

    // Back at the rows, the block that holds the picked cue says so
    await showRows(page, "equipment");
    await expect(list(page, "equipment")).toHaveCount(0);
    await expect(
        blocks(page, "equipment", ROW.section("Trumpet")),
    ).toHaveAttribute("data-picked", "within");
    await expect(
        blocks(page, "equipment", ROW.section("Tuba")),
    ).not.toHaveAttribute("data-picked");
});

test("Enter on a band zooms in, and the diamonds it held can be stepped along", async ({
    show,
}) => {
    const { page } = show;
    // Equipment is the open tab: the Facing lane is kept in view beside it (UI-41)
    await keepInView(page, "facing");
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

test("Previous change and Next change step through every change inside a block", async ({
    show,
}) => {
    const { page } = show;
    const readout = page.getByTestId("timeline-readout");
    await expect(blocks(page, "equipment")).toHaveCount(6);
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
    // The rows are as they were: stepping moved the playhead, and nothing else
    await expect(blocks(page, "equipment")).toHaveCount(6);
});

test("on a touch screen a tap on a row's block lists its cues, on lines a finger's height", async ({
    show,
}) => {
    const { page } = show;
    const stop = await emulateTouchScreen(page);
    await page.reload();
    await waitForSettledField(page);
    // The reloaded app opens Animate on Position; the rows are the Equipment tab's
    await showAnimateOn(page, "Equipment");
    await waitForIdle(page);
    await expect.poll(() => rowNames(page, "equipment")).toEqual(BAND_ROWS);
    const many = blocks(page, "equipment", ROW.section("Trumpet"));
    await expect(many).toHaveAccessibleName(
        "Trumpet 12: 4 different parts. The whole show. Tap for the exact moves.",
    );
    const box = (await many.boundingBox())!;
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(list(page, "equipment")).toBeVisible();
    const line = (await listLines(page, "equipment").first().boundingBox())!;
    expect(line.height).toBeGreaterThanOrEqual(44);
    // A tap on a line picks its cue
    await tap(page, { x: line.x + 80, y: line.y + line.height / 2 });
    await expect(page.getByTestId("cue-settings")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("touch.png") });
    await stop();
});
