/**
 * The cue lanes' consolidated rows, as the scenarios read them (docs/timeline/ui.md, UI-39): a
 * lane's rows are about people (families, sections, saved groups, the selection), and a row
 * draws blocks. A block backed by cues carries their ids; one that stands for more opens the
 * exact-moves list.
 */
import { test, type Locator, type Page } from "@playwright/test";

/** A lane by its kind: "equipment", "visible", "position" or "posture" */
export type ValueLane = "equipment" | "visible" | "position" | "posture";

/** Row keys, as `data-row-key` and a block's `data-row` have them */
export const ROW = {
    /** Everyone: the first row of the open lane, and the one row of a lane kept in view */
    band: "band",
    selected: "selected",
    groups: "groups",
    family: (name: string) => `family:${name}`,
    section: (name: string) => `section:${name}`,
} as const;

export const laneOf = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane`);

/**
 * A row's part of a block selector. With no row named, every row but the one for everyone
 * (UI-41), which draws again what the rows under it draw: name `ROW.band` to read that one.
 */
const inRow = (row?: string) =>
    row ? `[data-row="${row}"]` : `:not([data-row="${ROW.band}"])`;

/** The blocks a lane draws in its rows under Everyone, or only one row's */
export const blocks = (page: Page, lane: ValueLane, row?: string) =>
    page.locator(`[data-testid="${lane}-lane-block"]${inRow(row)}`);

/**
 * The block that is cue `cueId` alone: a click picks it, and it drags. A cue made for people on
 * several rows has a block on each (name the row, or take the first), and a lasting cue has one
 * more wherever someone in the row changes around it: the first is where it starts.
 */
export const cueBlock = (
    page: Page,
    lane: ValueLane,
    cueId: number,
    row?: string,
): Locator =>
    page
        .locator(
            `[data-testid="${lane}-lane-block"][data-cue-ids="${cueId}"]${inRow(row)}`,
        )
        .first();

/**
 * Picks the cue a block is. A move is picked by a click on it. What a row holds is the row's
 * own space (UI-41: a click on it opens the add menu), so it is picked by its name, which stays
 * in view while any of it is, or by its start when it has no room for a name.
 */
export async function pickBlock(block: Locator) {
    const name = block.locator("[data-picks]");
    const start = block.locator('[data-testid$="-lane-block-start"]');
    if ((await name.count()) > 0) await name.first().click();
    else if ((await start.count()) > 0) await start.first().click();
    else await block.click();
}

export const rows = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-row`);

export const row = (page: Page, lane: ValueLane, key: string) =>
    page.locator(`[data-testid="${lane}-lane-row"][data-row-key="${key}"]`);

/** The rows' names with their head counts, top to bottom: "Trumpet12" */
export const rowNames = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-row-name`).allTextContents();

/**
 * What a block that stands for more than a click can pick says of itself: `text`, then how to
 * open its exact moves, a click with a mouse and a tap on a touch screen
 */
export const opensList = (text: string) =>
    `${text}. ${test.info().project.name === "browser-touch" ? "Tap" : "Click"} for the exact moves.`;

/** What every block of a lane (or of one row) says of itself, in the page's order */
export const blockTexts = (page: Page, lane: ValueLane, rowKey?: string) =>
    blocks(page, lane, rowKey).evaluateAll((all) =>
        all.map((block) => block.getAttribute("aria-label") ?? ""),
    );

/** The counts a block covers: `[from, to)` */
export const blockSpan = async (block: Locator) => [
    Number(await block.getAttribute("data-from")),
    Number(await block.getAttribute("data-to")),
];

/** The exact-moves list of a lane, which takes the rows' place while it is open */
export const list = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-list`);

/** The list's lines in view, or the one that starts on count `from` */
export const listLines = (page: Page, lane: ValueLane, from?: number) =>
    page.locator(
        `[data-testid="${lane}-lane-list-line"]${
            from === undefined ? "" : `[data-from="${from}"]`
        }`,
    );

/** Back from the list to the rows */
export const showRows = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-view-rows`).click();

/**
 * Picks the cue that starts on count `from` inside a block that stands for several cues: the
 * block opens the list at its counts, and a line there picks its cue and moves the playhead.
 */
export async function pickInList(
    page: Page,
    lane: ValueLane,
    block: Locator,
    from: number,
) {
    await block.click();
    await listLines(page, lane, from)
        .first()
        .getByTestId(`${lane}-lane-list-line-go`)
        .click();
    await showRows(page, lane);
}

/**
 * Opens the exact-moves list about a row. A row's name selects its performers (UI-41), and the
 * view switch's list is about the row the selection is exactly, so it takes the two.
 */
export async function openRowList(page: Page, lane: ValueLane, rowKey: string) {
    await row(page, lane, rowKey).getByTestId(`${lane}-lane-row-name`).click();
    await page.getByTestId(`${lane}-lane-view-list`).click();
    await list(page, lane).waitFor();
}

/**
 * Ticks (or clears) a lane's "Keep in view" in the Lanes menu. In Animate only the open tab's
 * lane is drawn (UI-41); a lane kept in view stays beside it as one row.
 */
export async function keepInView(page: Page, lane: ValueLane | "facing") {
    await page.getByTestId("timeline-lanes-button").click();
    await page.getByTestId(`lanes-menu-pin-${lane}`).click();
    await page.keyboard.press("Escape");
    await page
        .getByTestId("timeline-lanes-menu")
        .waitFor({ state: "detached" });
}
