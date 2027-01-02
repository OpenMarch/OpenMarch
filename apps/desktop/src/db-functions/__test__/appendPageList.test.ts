import { expect } from "vitest";
import { asc, getTableName } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup, performRedo, performUndo } from "../history";
import { readPageGrid } from "../timelineRipple";
import { appendPageList } from "../appendPages";

/**
 * Pages imported from a list (CSV, #251). The `marchersAndPages` show has 96 counts, and home plus
 * pages 1 to 6 of 8 counts each, so the last flag is at beat 49 with 48 counts after it.
 */

const TABLES = [
    schema.beats,
    schema.measures,
    schema.pages,
    schema.utility,
    schema.timelines,
    schema.timeline_transitions,
    schema.timeline_assignments,
];

const snapshot = async (db: DbConnection) => {
    const out: Record<string, unknown[]> = {};
    for (const table of TABLES)
        out[getTableName(table)] = await db.select().from(table).all();
    return out;
};

/** `[start, end]` of every page, in show order */
const ranges = async (db: DbConnection) =>
    (await db.transaction((tx) => readPageGrid(tx))).pages.map((p) => [
        p.start,
        p.end,
    ]);

/** Subset and notes of every page, in the order they were added */
const details = async (db: DbConnection) =>
    (
        await db
            .select({
                subset: schema.pages.is_subset,
                notes: schema.pages.notes,
            })
            .from(schema.pages)
            .orderBy(asc(schema.pages.id))
            .all()
    ).map((p) => [p.subset, p.notes]);

describeDbTests("appending a list of pages", (it) => {
    it("adds them after the last page, storing missing counts, as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await snapshot(db);
        const rangesBefore = await ranges(db);
        const group = await getCurrentUndoGroup(db);

        // 60 counts: 12 past the stored ones
        expect(
            await appendPageList({
                db,
                pages: [
                    { counts: 16, subset: false, notes: "Opener" },
                    { counts: 4, subset: true, notes: null },
                    { counts: 40, subset: false, notes: null },
                ],
            }),
        ).toBe(3);

        expect(await ranges(db)).toEqual([
            ...rangesBefore,
            [49, 65],
            [65, 69],
            [69, 109],
        ]);
        expect((await details(db)).slice(-3)).toEqual([
            [0, "Opener"],
            [1, null],
            [0, null],
        ]);
        expect(await db.select().from(schema.beats).all()).toHaveLength(109);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        const after = await snapshot(db);
        expect((await performUndo(db)).success).toBe(true);
        expect(await snapshot(db)).toEqual(before);
        expect((await performRedo(db)).success).toBe(true);
        expect(await snapshot(db)).toEqual(after);
    });

    it("adds them to a show with no counts yet, and undo empties it again", async ({
        db,
    }) => {
        const before = await snapshot(db);
        await appendPageList({
            db,
            pages: [
                { counts: 8, subset: false, notes: null },
                { counts: 12, subset: true, notes: "A" },
            ],
        });
        expect((await details(db)).slice(-2)).toEqual([
            [0, null],
            [1, "A"],
        ]);
        expect(await ranges(db)).toEqual([
            [0, 1],
            [1, 9],
            [9, 21],
        ]);
        expect((await performUndo(db)).success).toBe(true);
        expect(await snapshot(db)).toEqual(before);
    });

    it("writes nothing when one of the pages can't be added, or for an empty list", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await snapshot(db);
        const group = await getCurrentUndoGroup(db);
        await expect(
            appendPageList({
                db,
                pages: [
                    { counts: 8, subset: false, notes: null },
                    { counts: 0, subset: false, notes: null },
                ],
            }),
        ).rejects.toThrow();
        expect(await appendPageList({ db, pages: [] })).toBe(0);
        expect(await snapshot(db)).toEqual(before);
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});
