/**
 * The cue lanes' consolidated rows, as the scenarios read them (docs/timeline/ui.md, UI-39): a
 * lane's rows are about people (families, sections, saved groups, the selection), and a row
 * draws blocks. A block backed by cues carries their ids; one that stands for more opens the
 * exact-moves list.
 */
import type { Locator, Page } from "@playwright/test";

/** A lane by its kind: "equipment", "visible", "position" or "posture" */
export type ValueLane = "equipment" | "visible" | "position" | "posture";

/** Row keys, as `data-row-key` and a block's `data-row` have them */
export const ROW = {
    /** The one row of a lane whose tab is not open */
    band: "band",
    selected: "selected",
    groups: "groups",
    family: (name: string) => `family:${name}`,
    section: (name: string) => `section:${name}`,
} as const;

export const laneOf = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane`);

/** Every block a lane draws, or only one row's */
export const blocks = (page: Page, lane: ValueLane, row?: string) =>
    page.locator(
        `[data-testid="${lane}-lane-block"]${row ? `[data-row="${row}"]` : ""}`,
    );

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
            `[data-testid="${lane}-lane-block"][data-cue-ids="${cueId}"]${
                row ? `[data-row="${row}"]` : ""
            }`,
        )
        .first();

export const rows = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-row`);

export const row = (page: Page, lane: ValueLane, key: string) =>
    page.locator(`[data-testid="${lane}-lane-row"][data-row-key="${key}"]`);

/** The rows' names with their head counts, top to bottom: "Trumpet12" */
export const rowNames = (page: Page, lane: ValueLane) =>
    page.getByTestId(`${lane}-lane-row-name`).allTextContents();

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
