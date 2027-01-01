import { test, expect } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    selectedDrillNumbers,
    showAnimateOn,
    waitForIdle,
    waitForSettledField,
} from "../app.mjs";
import { bigShowSeedSql } from "../bigShowSeed.mjs";
import {
    ROW,
    blockTexts,
    blocks,
    list,
    listLines,
    row,
    rowNames,
    showRows,
    openRowList,
    opensList,
} from "../cueRows.mjs";

// The cue lanes of a big show (docs/timeline/ui.md, UI-39): 250 performers in 13 sections over
// 100 pages, with several thousand cues (`bigShowSeed`). The rows are its families, each opening
// into its sections; a row says a ripple as a ripple and "all but a few" as that; the map above
// the rows is the whole show; and the exact-moves list has every cue behind a block, a row, or
// one person.
test.use({ seedSql: bigShowSeedSql() });
test.setTimeout(90_000);

const FAMILIES = [
    "Everyone250",
    "Woodwind74",
    "Brass112",
    "Battery26",
    "Color Guard38",
    "Groups4",
];
const readout = (page: Page) => page.getByTestId("timeline-readout");
const viewLeft = (page: Page) =>
    page.getByTestId("timeline-viewport").evaluate((v) => v.scrollLeft);
/** The last count any block in view starts on: the view's right end, or near it */
const lastCount = (page: Page) =>
    blocks(page, "position").evaluateAll((all) =>
        Math.max(...all.map((el) => Number(el.getAttribute("data-from")))),
    );
const title = (page: Page) => page.getByTestId("position-lane-list-title");

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
    await showAnimateOn(show.page, "Position");
    await waitForIdle(show.page);
});

test("a big show's rows are its families, which open into their sections; nothing is cut to a count of more", async ({
    show,
}) => {
    const { page } = show;
    // Thirteen sections are too many rows to start with: the families, folded
    await expect.poll(() => rowNames(page, "position")).toEqual(FAMILIES);
    const brass = row(page, "position", ROW.family("Brass"));
    await expect(brass).toHaveAttribute("data-open", "false");
    await brass.getByTestId("position-lane-row-toggle").click();
    await expect
        .poll(() => rowNames(page, "position"))
        .toEqual([
            "Everyone250",
            "Woodwind74",
            "Brass112",
            "Trumpet36",
            "Mellophone20",
            "Trombone24",
            "Baritone16",
            "Tuba16",
            "Battery26",
            "Color Guard38",
            "Groups4",
        ]);
    // Eleven rows, which fit: the open lane has the room of the lanes that aren't drawn
    // (UI-41). With the woodwinds open too there are more than fit, and the rest scroll
    // inside the lane
    const area = page.getByTestId("position-lane-rows");
    await expect(area).toHaveAttribute("data-rows", "11");
    await expect(page.getByTestId("position-lane-rows-scroll")).toHaveCount(0);
    const woodwind = row(page, "position", ROW.family("Woodwind"));
    await woodwind.getByTestId("position-lane-row-toggle").click();
    await expect(page.getByTestId("position-lane-rows-scroll")).toBeVisible();
    expect(Number(await area.getAttribute("data-rows"))).toBeGreaterThan(12);
    expect((await rowNames(page, "position")).length).toBeLessThanOrEqual(12);
    const lane = page.getByTestId("position-lane");
    await expect(
        lane.locator('[data-testid$="-more-rows"], [data-testid$="-more"]'),
    ).toHaveCount(0);
    await expect(lane.getByText(/^\+\d+/)).toHaveCount(0);
    // Several thousand cues, and the lane draws only the blocks in view
    expect(await lane.locator("*").count()).toBeLessThan(1500);
    await page.screenshot({ path: test.info().outputPath("rows.png") });
    await woodwind.getByTestId("position-lane-row-toggle").click();
    await brass.getByTestId("position-lane-row-toggle").click();
    await expect.poll(() => rowNames(page, "position")).toEqual(FAMILIES);
});

test("a row says a ripple as a ripple, all but a few as that, and parts by how many", async ({
    show,
}) => {
    const { page } = show;
    // The brass go horns down together, all but two of them
    await expect
        .poll(() => blockTexts(page, "position", ROW.family("Brass")))
        .toContain(
            "Brass 112: Horns down, all but O4, U15 (Horns up). Page 1, counts 5–12",
        );
    // The battery's sticks go down the line, a person every two counts: one block, which says so
    const said = await blockTexts(page, "position", ROW.family("Battery"));
    expect(said).toContain(
        opensList(
            "Battery 26: Sticks down, passed down the line every 2 counts. Page 12, counts 5–10",
        ),
    );
    // A ripple in one section of the family says whose it is first
    expect(said).toContain(
        opensList(
            "Battery 26: Snare: Sticks in, passed down the line every count. Page 9 count 9 to Page 10 count 2",
        ),
    );
    const ripple = blocks(page, "position", ROW.family("Battery")).and(
        page.locator('[data-kind="ripple"][data-from="180"]'),
    );
    await expect(ripple).toHaveText("Sticks down ripple");
    // The guard: a page where each does their own thing is one block that says how many parts
    await expect
        .poll(() => blockTexts(page, "position", ROW.section("Color Guard")))
        .toContain(
            opensList(
                "Color Guard 38: 38 different parts. Page 11, counts 5–12",
            ),
        );
    // Every block is one of the kinds a row can say, and each has words
    const kinds = await blocks(page, "position").evaluateAll((all) => [
        ...new Set(all.map((el) => el.getAttribute("data-kind"))),
    ]);
    for (const kind of kinds)
        expect([
            "all",
            "allBut",
            "groups",
            "ripple",
            "canon",
            "repeat",
            "parts",
            "many",
            "crowd",
        ]).toContain(kind);
    expect(
        (await blockTexts(page, "position")).every((text) => text !== ""),
    ).toBe(true);
});

test("the map above the rows is the whole show: a click on it moves the view there, and not the playhead", async ({
    show,
}) => {
    const { page } = show;
    const map = page.getByTestId("position-lane-map");
    const view = page.getByTestId("position-lane-map-view");
    await expect(map).toBeVisible();
    const all = (await map.boundingBox())!;
    const box = (await view.boundingBox())!;
    // The view is a small part of 100 pages, and starts at the show's start
    expect(box.width).toBeLessThan(all.width / 4);
    expect(await viewLeft(page)).toBe(0);
    expect(await lastCount(page)).toBeLessThan(400);
    const at = await readout(page).textContent();

    // Two thirds of the way along the map is about page 67
    await page.mouse.click(all.x + (all.width * 2) / 3, all.y + all.height / 2);
    await expect.poll(() => viewLeft(page)).toBeGreaterThan(1000);
    await expect.poll(() => lastCount(page)).toBeGreaterThan(1000);
    expect(await lastCount(page)).toBeLessThan(1400);
    const moved = (await view.boundingBox())!;
    expect(moved.x).toBeGreaterThan(box.x + all.width / 2);
    // The rows are the same rows, drawn for those pages, and the playhead is where it was
    await expect.poll(() => rowNames(page, "position")).toEqual(FAMILIES);
    expect(await readout(page).textContent()).toBe(at);
    await page.screenshot({ path: test.info().outputPath("map.png") });

    // A drag of the view's box moves the timeline with it
    const from = {
        x: moved.x + moved.width / 2,
        y: moved.y + moved.height / 2,
    };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - all.width / 3, from.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => lastCount(page)).toBeLessThan(900);
    expect(await readout(page).textContent()).toBe(at);
});

test("the list has the exact moves: of a row, of a ripple by its block, and of one person", async ({
    show,
}) => {
    const { page } = show;
    // A row's name selects its people, and the list is then about them, by page
    await openRowList(page, "position", ROW.family("Battery"));
    await expect(list(page, "position")).toBeVisible();
    await expect(page.getByTestId("position-lane-rows")).toHaveCount(0);
    await expect(title(page)).toHaveText("Exact moves · Battery 26");
    await expect(
        page.getByTestId("position-lane-list-page").first(),
    ).toHaveText(/^Page \d+$/);
    // Hundreds of lines, of which only those in view are in the page
    expect(await listLines(page, "position").count()).toBeLessThan(60);
    await showRows(page, "position");
    await expect(list(page, "position")).toHaveCount(0);

    // A ripple's block opens it at the ripple: the header says which, the ripple's line is
    // there with each person's move under it, and one button picks all its cues
    const ripple = blocks(page, "position", ROW.family("Battery")).and(
        page.locator('[data-kind="ripple"][data-from="180"]'),
    );
    await ripple.click();
    await expect(page.getByTestId("position-lane-list-block")).toHaveText(
        "Sticks down, passed down the line every 2 counts · Page 12, counts 5–10",
    );
    const inBlock = page.locator(
        '[data-testid="position-lane-list-line"][data-in-block]',
    );
    await expect(inBlock.first()).toBeInViewport();
    await expect(inBlock.first()).toHaveAttribute("data-from", "180");
    await expect(inBlock.first()).not.toHaveAttribute("data-inside");
    const steps = page.locator(
        '[data-testid="position-lane-list-line"][data-in-block][data-inside]',
    );
    expect(await steps.count()).toBeGreaterThanOrEqual(3);
    await expect(steps.first()).toHaveAttribute("data-from", "180");
    await expect(steps.nth(1)).toHaveAttribute("data-from", "182");
    await page.screenshot({ path: test.info().outputPath("ripple.png") });
    const pickAll = page.getByTestId("position-lane-list-pick-all");
    await expect(pickAll).toHaveText(/^Pick all \d+ cues$/);
    await pickAll.click();
    await expect(page.getByTestId("cue-settings")).toBeVisible();

    // A step's line moves the playhead to its count and picks its cue alone
    await steps.nth(1).getByTestId("position-lane-list-line-go").click();
    await expect(readout(page)).toContainText("Pg 12 · ct 6/16");
    // Its "who" narrows the list to those people
    const who = steps.nth(1).getByTestId("position-lane-list-line-who");
    const name = (await who.textContent())!;
    await who.click();
    await expect(title(page)).toContainText(name.split(",")[0]!);
    await expect(title(page)).not.toHaveText("Exact moves · Battery 26");
    // The block's words and "Pick all" spoke for the whole block, so they go with it
    await expect(pickAll).toHaveCount(0);

    // The find box names anyone in the show. One person: their list covers every kind of cue
    // they have
    const find = page.getByTestId("position-lane-list-find");
    await find.fill("G30");
    await expect(title(page)).toHaveText("Exact moves · G30");
    // The block's header is gone: this list is not about the battery
    await expect(page.getByTestId("position-lane-list-block")).toHaveCount(0);
    await expect(pickAll).toHaveCount(0);
    // It stays on the moment the list was showing: the pages around the ripple, far from
    // the show's start. One of their headings is in view (the one before it may be drawn
    // above the view, ready for a scroll)
    await expect
        .poll(async () => {
            const view = (await page
                .getByTestId("position-lane-list-lines")
                .boundingBox())!;
            const headings = await page
                .getByTestId("position-lane-list-page")
                .filter({ hasText: /^Page 1[2-4]$/ })
                .all();
            for (const heading of headings) {
                const box = await heading.boundingBox();
                if (
                    box &&
                    box.y >= view.y - 1 &&
                    box.y + box.height <= view.y + view.height + 1
                )
                    return true;
            }
            return false;
        })
        .toBe(true);
    await expect(
        page
            .getByTestId("position-lane-list-page")
            .filter({ hasText: /^Page [1-3]$/ }),
    ).toHaveCount(0);
    await expect(
        listLines(page, "position").filter({ hasText: "Position · " }).first(),
    ).toBeVisible();
    // From its top: the rifle they hold from the show's first count is a line too
    await page
        .getByTestId("position-lane-list-lines")
        .evaluate((el) => (el.scrollTop = 0));
    await expect(listLines(page, "position").first()).toHaveAttribute(
        "data-kind",
        "equipment",
    );
    await expect(listLines(page, "position").first()).toContainText(
        "Equipment · Rifle",
    );
    // Select them selects who the list is about
    await page.getByTestId("position-lane-list-select").click();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G30"]);
    // A name nobody has says so; clearing it is the row again
    await find.fill("ZZ9");
    await expect(page.getByTestId("position-lane-list-empty")).toHaveText(
        "Nobody in the show matches",
    );
    await expect(title(page)).toHaveText("Exact moves · Battery 26");
    await expect(page.getByTestId("position-lane-list-select")).toHaveCount(0);
    await page.getByTestId("position-lane-list-clear").click();
    await expect(find).toHaveValue("");

    // Back to the rows: with G30 selected the lane has a Selected row for them
    await showRows(page, "position");
    await expect
        .poll(() => rowNames(page, "position"))
        .toEqual(["Selected1", ...FAMILIES]);
});
