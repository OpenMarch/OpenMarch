import { asc, inArray, notInArray } from "drizzle-orm";
import {
    FieldProperties,
    validateDestination,
    validateHome,
    type XY,
} from "@openmarch/core";
import { schema } from "@/global/database/db";
import { getSectionObjectByName } from "@/global/classes/Sections";
import { DbTransaction } from "./types";
import { updateMarcherHomesInTransaction } from "./marcherHome";
import { assertValid } from "./timelineErrors";
import {
    removeAssignmentRowsInTransaction,
    type RemoveAssignmentsResult,
} from "./timelineMembership";

/**
 * Marcher add and delete in timeline mode (P7.3, reworked for UI-9 by P8.14 in
 * docs/timeline/phases/08-authoring-ui.md). Both run inside the same `transactionWithHistory` edit
 * as the page-era create or delete (`createMarchers`, `deleteMarchers`, when the file's flag is
 * on), so each is one undo step.
 *
 * **Add** (UI-9 New marchers). A new marcher gets a home (C-5) and nothing else: with no move it
 * stands at home until the designer moves it, and a move it gets later carries forward until its
 * next move (C-12: no path writes timeline rows on behalf of a page). Nothing else moves.
 *
 * - The homes start at a free spot found the way page mode found one (a column four steps in
 *   from the top left of the field, moved down two steps at a time until no marcher's home is
 *   there). Each section gets its own row, in the app's section order (family, then score), with
 *   its marchers side by side two steps apart, and more rows when it doesn't fit across the
 *   field (#1380). When that would run off the front, as on a small floor, the rows have no gap
 *   between sections and go on to the far side. A row that already holds a marcher's home is skipped.
 *
 * **Delete.** The marcher's assignments are deleted explicitly before the marcher, children
 * first (C-1). Its own one-slot transitions are deleted with them and their timelines stay (UI-9
 * Removing marchers). A shared shapeless transition that lost a slot (a converted show's page
 * move) is compacted when that keeps every other marcher's resolved position, as P7.3 did
 * (`removeAssignmentRowsInTransaction`).
 */

const DEFAULT_START = { x: 100, y: 100, spacing: 25 };

/**
 * The first free starting point for new marchers, how many fit in a row from there (`perRow` keeps
 * the same distance from both sides, `toEdge` goes on to the far side), the field's front, and the
 * other marchers' homes.
 */
const findStartingPoint = async (
    tx: DbTransaction,
    excludeMarcherIds: readonly number[],
): Promise<{
    start: { x: number; y: number; spacing: number };
    stepY: number;
    perRow: number;
    toEdge: number;
    front: number;
    homes: { x: number; y: number }[];
}> => {
    const fieldPropertiesRow = await tx.query.field_properties.findFirst();
    let start = { ...DEFAULT_START };
    let stepY = DEFAULT_START.spacing;
    let perRow = Infinity;
    let toEdge = Infinity;
    let front = Infinity;
    if (fieldPropertiesRow) {
        const { pixelsPerStep, width, height } = new FieldProperties(
            JSON.parse(fieldPropertiesRow.json_data),
        );
        start = {
            x: 8 * pixelsPerStep,
            y: 8 * pixelsPerStep,
            spacing: 2 * pixelsPerStep,
        };
        stepY = 2 * pixelsPerStep;
        front = height;
        const fits = (length: number) =>
            Math.max(1, Math.floor(length / start.spacing + 1e-6) + 1);
        if (start.spacing > 0) {
            perRow = fits(width - 2 * start.x);
            toEdge = fits(width - start.x);
        }
    } else {
        console.warn(
            "Field properties not found, using default starting point",
        );
    }
    const m = schema.marchers;
    const homes = await tx
        .select({ x: m.home_x, y: m.home_y })
        .from(m)
        .where(notInArray(m.id, [...excludeMarcherIds]))
        .all();
    const taken = new Set(homes.map((h) => `${h.x},${h.y}`));
    // A zero step size would never find a free row; stop at the first spot then
    while (stepY > 0 && taken.has(`${start.x},${start.y}`)) start.y += stepY;
    return { start, stepY, perRow, toEdge, front, homes };
};

/** The new marchers grouped by section, in the app's section order; each group keeps its order. */
const rowsBySection = async (
    tx: DbTransaction,
    marcherIds: readonly number[],
): Promise<number[][]> => {
    const m = schema.marchers;
    const rows = await tx
        .select({ id: m.id, section: m.section })
        .from(m)
        .where(inArray(m.id, [...marcherIds]))
        .all();
    const sectionOf = new Map(rows.map((r) => [r.id, r.section]));
    const bySection = new Map<string, number[]>();
    for (const id of marcherIds) {
        const section = sectionOf.get(id) ?? "";
        bySection.set(section, [...(bySection.get(section) ?? []), id]);
    }
    return [...bySection.entries()]
        .sort(([a], [b]) =>
            getSectionObjectByName(a).compareTo(getSectionObjectByName(b)),
        )
        .map(([, ids]) => ids);
};

/** Where `giveNewMarchersHomesInTransaction` put each new marcher. */
export interface TimelineMarcherAddResult {
    homes: { marcherId: number; home: XY }[];
}

/**
 * Gives newly created marchers a home (see the module comment). Call it in the same edit as
 * `createMarchersInTransaction`, after it.
 */
export const giveNewMarchersHomesInTransaction = async ({
    tx,
    marcherIds,
}: {
    tx: DbTransaction;
    marcherIds: readonly number[];
}): Promise<TimelineMarcherAddResult> => {
    const result: TimelineMarcherAddResult = { homes: [] };
    if (marcherIds.length === 0) return result;

    // A row per section, or as many as it fills, from the first free starting spot, skipping rows
    // that hold a home
    const { start, stepY, perRow, toEdge, front, homes } =
        await findStartingPoint(tx, marcherIds);
    const rowIsFree = (y: number) =>
        !homes.some((other) => Math.abs(other.y - y) < 1);
    const place = (groups: readonly number[][], inRow: number) => {
        const placed: TimelineMarcherAddResult["homes"] = [];
        let y = start.y;
        for (const group of groups)
            for (let first = 0; first < group.length; first += inRow) {
                while (stepY > 0 && !rowIsFree(y)) y += stepY;
                const row = group.slice(first, first + inRow);
                for (const [i, marcherId] of row.entries())
                    placed.push({
                        marcherId,
                        home: [start.x + i * start.spacing, y],
                    });
                y += stepY > 0 ? stepY : start.spacing;
            }
        return placed;
    };
    const sections = await rowsBySection(tx, marcherIds);
    result.homes = place(sections, perRow);
    if (result.homes.some(({ home }) => home[1] > front))
        result.homes = place([sections.flat()], toEdge);
    for (const { home } of result.homes) {
        assertValid(validateHome(home), "marcher home");
        assertValid(validateDestination(home), "destination");
    }
    await updateMarcherHomesInTransaction({
        tx,
        modifiedHomes: result.homes.map(({ marcherId, home }) => ({
            marcherId,
            home,
        })),
    });
    return result;
};

/**
 * Deletes the marchers' assignments, their own one-slot transitions, and compacts the shared
 * shapeless transitions they leave; timelines stay (see the module comment). Call it in the same
 * edit as the marcher delete, before it.
 */
export const removeDeletedMarchersFromTimelinesInTransaction = async ({
    tx,
    marcherIds,
}: {
    tx: DbTransaction;
    marcherIds: readonly number[];
}): Promise<RemoveAssignmentsResult> => {
    const a = schema.timeline_assignments;
    const removed =
        marcherIds.length === 0
            ? []
            : await tx
                  .select()
                  .from(a)
                  .where(inArray(a.marcher_id, [...marcherIds]))
                  .orderBy(asc(a.id))
                  .all();
    return await removeAssignmentRowsInTransaction({
        tx,
        removed,
        compact: true,
    });
};
