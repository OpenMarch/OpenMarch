import { expect } from "vitest";
import { asc, eq, getTableName, sql } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { timelineHistoryTables } from "@/test/timelineMode";
import { performRedo, performUndo } from "@/db-functions/history";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { addPageFlag } from "@/db-functions/pageFlags";
import { createTagAppearances, createTags } from "@/db-functions/tag";
import { readPageGrid } from "@/db-functions/timelineRipple";
import { generatePageNames } from "@openmarch/core";
import type Page from "@/global/classes/Page";
import { _splitPage } from "../PageEditorUtils";

/**
 * A tag's look starts at its page's flag, where the marchers reach the set. Splitting that page
 * leaves the set, and so the look, at the same count: the timeline's **+** does this
 * (`addPageFlagInTransaction`), and the inspector's Split page should too.
 */

const rowsOfPages = async (db: DbConnection) =>
    await db
        .select()
        .from(schema.pages)
        .orderBy(asc(schema.pages.start_beat))
        .all();

/** Split page, as the inspector calls it, on the page of beats `start` to `start + counts` */
const splitPageAt = async (db: DbConnection, start: number, counts = 8) => {
    const rows = await rowsOfPages(db);
    const i = rows.findIndex((p) => p.start_beat === start);
    await _splitPage({
        page: {
            id: rows[i]!.id,
            beats: Array.from({ length: counts }, (_, n) => ({
                id: start + n,
            })),
        } as unknown as Page,
        database: db,
    });
};

/** Every page as `[name, flag, notes]`, in show order */
const namedPages = async (db: DbConnection) => {
    const rows = await rowsOfPages(db);
    const flags = await flagsOf(db);
    const names = generatePageNames(rows.map((p) => p.is_subset === 1));
    return rows.map((p, i) => [names[i], flags[i], p.notes]);
};

const setNotes = async (db: DbConnection, start: number, notes: string) => {
    await db
        .update(schema.pages)
        .set({ notes })
        .where(eq(schema.pages.start_beat, start));
};

const TABLES = [
    schema.pages,
    schema.utility,
    schema.tag_appearances,
    ...timelineHistoryTables(),
];

/** The tables a page edit could write, without the pages' own timestamps */
const snapshot = async (db: DbConnection) => {
    const out: Record<string, unknown[]> = {};
    for (const table of TABLES)
        out[getTableName(table)] = (await db.select().from(table).all()).map(
            (row) => ({ ...row, updated_at: undefined }),
        );
    return out;
};

/** A tag whose look starts on the page of beats 9 to 16, whose flag is at beat 17 */
const tagWithLook = async (db: DbConnection) => {
    const page = (await readPageGrid(db)).pages.find((p) => p.start === 9)!;
    expect(page.end).toBe(17);
    const [tag] = await createTags({ db, newTags: [{ name: "Silks" }] });
    await createTagAppearances({
        db,
        newItems: [
            {
                tag_id: tag!.id,
                start_page_id: page.id,
                fill_color: { r: 200, g: 0, b: 0, a: 1 },
            },
        ],
    });
    return page.id;
};

/** The count the tag's look starts at: the flag of the page it's on */
const lookStartsAt = async (db: DbConnection) => {
    const [look] = await db.select().from(schema.tag_appearances).all();
    const grid = await readPageGrid(db);
    return grid.pages.find((p) => p.id === look!.start_page_id)!.end;
};

const flagsOf = async (db: DbConnection) =>
    (await readPageGrid(db)).pages.map((p) => p.end);

describeDbTests("splitting the page a tag's look starts on", (it) => {
    it("keeps the look's count with the timeline's +", async ({
        db,
        marchersAndPages: _,
    }) => {
        await tagWithLook(db);
        await addPageFlag({ db, beat: 13 });
        expect((await flagsOf(db)).slice(0, 4)).toEqual([1, 9, 13, 17]);
        expect(await lookStartsAt(db)).toBe(17);
    });

    it("keeps the look's count with the inspector's Split page", async ({
        db,
        marchersAndPages: _,
    }) => {
        await tagWithLook(db);
        await splitPageAt(db, 9);
        expect((await flagsOf(db)).slice(0, 4)).toEqual([1, 9, 13, 17]);
        expect(await lookStartsAt(db)).toBe(17);
    });
});

describeDbTests("Split page, what stays where", (it) => {
    it("keeps the page's number on the first half and its notes at its count", async ({
        db,
        marchersAndPages: _,
    }) => {
        await setNotes(db, 9, "Big chord");
        await splitPageAt(db, 9);
        expect((await namedPages(db)).slice(1, 5)).toEqual([
            ["1", 9, null],
            ["2", 13, null],
            ["2A", 17, "Big chord"],
            ["3", 25, null],
        ]);
    });

    it("cuts a subset page into two subsets, numbered in order", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db
            .update(schema.pages)
            .set({ is_subset: 1 })
            .where(eq(schema.pages.start_beat, 9));
        await splitPageAt(db, 9);
        expect((await namedPages(db)).slice(1, 5)).toEqual([
            ["1", 9, null],
            ["1A", 13, null],
            ["1B", 17, null],
            ["2", 25, null],
        ]);
    });

    it("splits the last page, leaving the last flag and its look where they were", async ({
        db,
        marchersAndPages: _,
    }) => {
        const last = (await rowsOfPages(db)).at(-1)!;
        const before = await flagsOf(db);
        const [tag] = await createTags({ db, newTags: [{ name: "Silks" }] });
        await createTagAppearances({
            db,
            newItems: [{ tag_id: tag!.id, start_page_id: last.id }],
        });
        await splitPageAt(db, last.start_beat);
        expect(await flagsOf(db)).toEqual([
            ...before.slice(0, -1),
            last.start_beat + 4,
            before.at(-1),
        ]);
        expect(await lookStartsAt(db)).toBe(before.at(-1));
    });

    it("writes no move, as the timeline's + doesn't", async ({
        db,
        marchersAndPages: _,
    }) => {
        const marcher = (await db.select().from(schema.marchers).get())!;
        await moveMarchersInTarget({
            db,
            target: { kind: "range", start: 9, end: 17 },
            moves: [{ marcherId: marcher.id, x: 300, y: 200 }],
        });
        const before = await snapshot(db);
        await splitPageAt(db, 9);
        const after = await snapshot(db);
        for (const table of Object.keys(before))
            if (table !== "pages")
                expect(after[table], table).toEqual(before[table]);
    });

    it("is one undo step", async ({ db, marchersAndPages: _ }) => {
        await tagWithLook(db);
        await setNotes(db, 9, "Big chord");
        await db.run(sql`DELETE FROM history_undo`);
        await db.run(sql`DELETE FROM history_redo`);
        const before = await snapshot(db);
        await splitPageAt(db, 9);
        const after = await snapshot(db);

        await performUndo(db);
        expect(await snapshot(db)).toEqual(before);
        await performRedo(db);
        expect(await snapshot(db)).toEqual(after);
    });
});

describeDbTests("Split page from the inspector", (it) => {
    it("refuses, writing nothing, when the page no longer holds the count", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await snapshot(db);
        const other = (await rowsOfPages(db)).find((p) => p.start_beat === 17)!;
        await expect(
            _splitPage({
                page: {
                    id: other.id,
                    beats: [9, 10, 11, 12, 13, 14, 15, 16].map((id) => ({
                        id,
                    })),
                } as unknown as Page,
                database: db,
            }),
        ).rejects.toThrow();
        expect(await snapshot(db)).toEqual(before);
    });
});
