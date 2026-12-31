import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { ensureCountsInTransaction } from "@/db-functions/endlessCounts";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { insertCounts, writeDurations } from "../tempoWrites";

/**
 * "Add a measure before" on a measure past the stored counts. The counts never end, so the band
 * draws measures there and offers the same menu on them. `marchersAndPages`: beat 0 plus 96 counts.
 */

/** Where every stored measure starts, as count numbers, and how many counts are stored */
const stored = async (db: DbConnection) => {
    const beats = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    const ordinal = new Map(beats.map((b, i) => [b.id, i]));
    const starts = (await db.select().from(schema.measures).all())
        .map((m) => ordinal.get(m.start_beat)!)
        .sort((a, b) => a - b);
    return { starts, beatCount: beats.length };
};

/** 4/4 measures from count 1 over all 96 stored counts */
const fourFour = async (db: DbConnection) => {
    await db.delete(schema.measures).run();
    const beats = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    await db
        .insert(schema.measures)
        .values(
            beats
                .filter((_, i) => i > 0 && (i - 1) % 4 === 0)
                .map((b) => ({ start_beat: b.id })),
        )
        .run();
};

describeDbTests("Add a measure before, past the stored counts", (it) => {
    it("adds a measure before the last stored one", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        expect((await stored(db)).starts.slice(-2)).toEqual([89, 93]);
        await insertCounts({
            at: 93,
            count: 4,
            duration: 0.5,
            drill: "adjust",
            measure: true,
        });
        expect((await stored(db)).starts.slice(-3)).toEqual([89, 93, 97]);
    });

    it("adds a measure before the first one past the stored counts", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        expect((await stored(db)).beatCount).toBe(97);
        await insertCounts({
            at: 97,
            count: 4,
            duration: 0.5,
            drill: "adjust",
            measure: true,
        });
        // the new counts are a measure of their own, not four more counts of the measure before
        // (whether the measure after them, at 101, is stored too doesn't matter)
        const { starts } = await stored(db);
        expect(starts.filter((s) => s >= 93 && s <= 97)).toEqual([93, 97]);
    });

    it("the measures drawn after it stay four counts long", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        await insertCounts({
            at: 97,
            count: 4,
            duration: 0.5,
            drill: "adjust",
            measure: true,
        });
        // storing more counts shows where the measures past them are drawn
        await transactionWithHistory(db, "test", (tx) =>
            ensureCountsInTransaction({ tx, through: 113 }),
        );
        expect((await stored(db)).starts.slice(-4)).toEqual([
            97, 101, 105, 109,
        ]);
    });

    /** 7/8 as three counts, two short and one long, over all 96 stored counts */
    const sevenEight = async (db: DbConnection) => {
        await db.delete(schema.measures).run();
        const beats = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        await writeDurations({
            before: beats.map((b) => b.duration),
            after: beats.map((_, i) =>
                i === 0 ? 0 : i % 3 === 0 ? 0.75 : 0.5,
            ),
        });
        await db
            .insert(schema.measures)
            .values(
                beats
                    .filter((_, i) => i > 0 && (i - 1) % 3 === 0)
                    .map((b) => ({ start_beat: b.id })),
            )
            .run();
    };
    /** The lengths of counts `from` to `to` (not included), stored if they weren't */
    const lengths = async (db: DbConnection, from: number, to: number) => {
        await transactionWithHistory(db, "test", (tx) =>
            ensureCountsInTransaction({ tx, through: to }),
        );
        const beats = await db
            .select({ duration: schema.beats.duration })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        return beats.slice(from, to).map((b) => b.duration);
    };

    // 97 and 100 start the first and second measures past the stored counts
    for (const at of [97, 100])
        it(`the counts after it keep their lengths, long and short, at ${at}`, async ({
            db,
            marchersAndPages: _,
        }) => {
            await sevenEight(db);
            await insertCounts({
                at,
                count: 3,
                duration: 0.5,
                drill: "adjust",
                measure: true,
            });
            expect(await lengths(db, at - 3, at + 9)).toEqual([
                ...[0.5, 0.5, 0.75],
                ...[0.5, 0.5, 0.5],
                ...[0.5, 0.5, 0.75],
                ...[0.5, 0.5, 0.75],
            ]);
        });

    it("is one step to undo and redo", async ({ db, marchersAndPages: _ }) => {
        await fourFour(db);
        const before = await stored(db);
        await insertCounts({
            at: 97,
            count: 4,
            duration: 0.5,
            drill: "adjust",
            measure: true,
        });
        const after = await stored(db);
        await performUndo(db);
        expect(await stored(db)).toEqual(before);
        await performRedo(db);
        expect(await stored(db)).toEqual(after);
    });
});
