import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { ensureCountsInTransaction } from "@/db-functions/endlessCounts";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { countContinuation } from "@/timeline/countsPastEnd";
import { addsOwnMeasure } from "../tempoMath";
import {
    DEFAULT_MEASURE_COUNTS,
    deleteCounts,
    insertCounts,
    writeDurations,
} from "../tempoWrites";

/**
 * "Add a count" right after the show's last stored count, and past it (#1360): the measures drawn
 * after it keep the show's meter. `marchersAndPages`: beat 0 plus 96 counts of 0.5 s.
 */

const readBeats = (db: DbConnection) =>
    db.select().from(schema.beats).orderBy(asc(schema.beats.position)).all();

/** The show's counts as the grid draws them, stored ones and then the ones past them */
const drawn = async (db: DbConnection) => {
    const beats = await readBeats(db);
    const ordinal = new Map(beats.map((b, i) => [b.id, i]));
    const starts = (await db.select().from(schema.measures).all()).map(
        (m) => ordinal.get(m.start_beat)!,
    );
    const past = countContinuation({ beats, measureStarts: starts });
    const n = beats.length;
    return {
        isDownbeat: (b: number) =>
            b < n ? starts.includes(b) : past.isDownbeat(b - n),
        durationAt: (b: number) =>
            b < n ? beats[b]!.duration : past.durationAt(b - n),
    };
};
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Where measures start, from count `from` to `to` */
const downbeats = async (db: DbConnection, from: number, to: number) =>
    range(from, to).filter((await drawn(db)).isDownbeat);

/** The lengths of counts `from` to `to` */
const lengths = async (db: DbConnection, from: number, to: number) =>
    range(from, to).map((await drawn(db)).durationAt);

/** Measures starting on these counts, and no others */
const measuresAt = async (
    db: DbConnection,
    starts: (count: number) => boolean,
    meter: { meter: string; grouping: string } | null = null,
) => {
    await db.delete(schema.measures).run();
    const beats = await readBeats(db);
    await db
        .insert(schema.measures)
        .values(
            beats
                .filter((_, i) => i > 0 && starts(i))
                .map((b, i) => ({
                    start_beat: b.id,
                    ...(i === 0 && meter ? meter : {}),
                })),
        )
        .run();
};
const fourFour = (db: DbConnection) =>
    measuresAt(db, (count) => (count - 1) % 4 === 0);

const addCount = (at: number, count = 1) =>
    insertCounts({ at, count, duration: 0.5, drill: "adjust" });

const store = (db: DbConnection, through: number) =>
    transactionWithHistory(db, "test", (tx) =>
        ensureCountsInTransaction({ tx, through }),
    );

describeDbTests("Add a count at the end of the stored counts", (it) => {
    it("one count is a measure of its own, and the ones after it stay 4 counts long", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        expect((await readBeats(db)).length).toBe(97);
        await addCount(97);
        // the count, and the two measures after it
        expect((await readBeats(db)).length).toBe(97 + 1 + 8);
        const expected = [89, 93, 97, 98, 102, 106, 110, 114];
        expect(await downbeats(db, 89, 114)).toEqual(expected);
        // storing the counts drawn after it changes none of them
        for (const through of [107, 111, 120]) {
            await store(db, through);
            expect(await downbeats(db, 89, 114)).toEqual(expected);
        }
    });

    it("the same on a measure drawn further past the end", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        await addCount(101);
        expect(await downbeats(db, 93, 114)).toEqual([
            93, 97, 101, 102, 106, 110, 114,
        ]);
    });

    it("counts added one after another gather in one measure, longer than the meter too", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        for (let i = 0; i < 6; i++) {
            await addCount(97 + i);
            const after = 98 + i;
            expect(await downbeats(db, 93, after + 12)).toEqual([
                93,
                97,
                after,
                after + 4,
                after + 8,
                after + 12,
            ]);
        }
    });

    it("several counts added at once are one measure", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        await addCount(97, 6);
        expect(await downbeats(db, 93, 112)).toEqual([93, 97, 103, 107, 111]);
    });

    it("inside a drawn measure, that measure gets the count", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        await addCount(99);
        expect(await downbeats(db, 93, 114)).toEqual([
            93, 97, 102, 106, 110, 114,
        ]);
    });

    it("after a short last measure, the measure it is drawn as gets the count", async ({
        db,
        marchersAndPages: _,
    }) => {
        // a pickup of 3 counts, so the last stored measure (96) has one count and is drawn with 4
        await measuresAt(db, (c) => c === 1 || (c >= 4 && c % 4 === 0));
        expect(await downbeats(db, 1, 8)).toEqual([1, 4, 8]);
        await addCount(97);
        expect(await downbeats(db, 92, 113)).toEqual([
            92, 96, 101, 105, 109, 113,
        ]);
    });

    it("uneven counts after it keep their lengths, long and short", async ({
        db,
        marchersAndPages: _,
    }) => {
        // 7/8 as three counts, two short and one long
        await measuresAt(db, (c) => (c - 1) % 3 === 0, {
            meter: "7/8",
            grouping: "2+2+3",
        });
        const beats = await readBeats(db);
        await writeDurations({
            before: beats.map((b) => b.duration),
            after: beats.map((_b, i) =>
                i === 0 ? 0 : i % 3 === 0 ? 0.75 : 0.5,
            ),
        });
        await addCount(97);
        expect(await downbeats(db, 94, 107)).toEqual([
            94, 97, 98, 101, 104, 107,
        ]);
        expect(await lengths(db, 94, 106)).toEqual([
            ...[0.5, 0.5, 0.75],
            0.5,
            ...[0.5, 0.5, 0.75],
            ...[0.5, 0.5, 0.75],
            ...[0.5, 0.5, 0.75],
        ]);
        // the time signature stays written once, where it was
        const written = (await db.select().from(schema.measures).all()).filter(
            (m) => m.meter,
        );
        expect(written.map((m) => m.start_beat)).toEqual([beats[1]!.id]);
    });

    it("keeping everything else in place, the tempo after it stays", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        await insertCounts({
            at: 97,
            count: 1,
            duration: 0.5,
            drill: "keep",
            respaced: { from: 93, lengths: Array(5).fill(0.4) },
        });
        expect(await downbeats(db, 93, 106)).toEqual([93, 97, 98, 102, 106]);
        expect(await lengths(db, 92, 103)).toEqual([
            0.5,
            ...Array(5).fill(0.4),
            ...Array(6).fill(0.5),
        ]);
    });

    it("a show with no measures stored keeps the 4/4 it shows", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db.delete(schema.measures).run();
        await addCount(97);
        expect(await downbeats(db, 89, 110)).toEqual([
            89, 93, 97, 98, 102, 106, 110,
        ]);
    });

    // The band draws 4/4 on a show with no measures, however few counts it has, and the box says
    // what happens to the measure drawn there (`addsOwnMeasure`)
    for (const stored of [1, 2, 3])
        for (const at of [2, 3, 4, 5, 6, 9])
            it(`${stored} stored counts and no measures: a count added at ${at} keeps 4/4`, async ({
                db,
            }) => {
                await store(db, stored + 1);
                expect((await readBeats(db)).length).toBe(stored + 1);
                expect(await db.select().from(schema.measures).all()).toEqual(
                    [],
                );
                const own = addsOwnMeasure({
                    measures: [1, 5, 9].map((start) => ({ start })),
                    storedCount: stored + 1,
                    at,
                });
                expect(own).toBe(at === 5 || at === 9);
                await addCount(at);
                // the measures after `at` start a count later, and the count's own measure at `at`
                const expected = range(1, 30)
                    .filter((b) => (b - 1) % DEFAULT_MEASURE_COUNTS === 0)
                    .map((b) => (b >= at ? b + 1 : b));
                if (own) expected.push(at);
                expect(await downbeats(db, 1, 30)).toEqual(
                    expected.sort((a, b) => a - b),
                );
            });

    for (const at of [2, 3, 4])
        it(`3 stored counts and no measures: with count ${at} removed, the measures after it stay 4/4`, async ({
            db,
        }) => {
            await store(db, 4);
            await deleteCounts({ from: at, to: at + 1, drill: "adjust" });
            expect(await downbeats(db, 1, 12)).toEqual([1, 4, 8, 12]);
        });

    it("the last page gets the count, and only it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db);
        const lastPageCounts = async () =>
            (await db.select().from(schema.utility).get())!.last_page_counts;
        // the last page starts at count 41 and ends with the stored counts
        await db.update(schema.utility).set({ last_page_counts: 56 }).run();
        await addCount(97);
        expect(await lastPageCounts()).toBe(57);
        await addCount(98);
        expect(await lastPageCounts()).toBe(58);
    });

    it("is one step to undo and redo", async ({ db, marchersAndPages: _ }) => {
        await fourFour(db);
        const show = async () => ({
            beats: await readBeats(db),
            measures: await db
                .select()
                .from(schema.measures)
                .orderBy(asc(schema.measures.id))
                .all(),
            utility: await db.select().from(schema.utility).all(),
        });
        const before = await show();
        await addCount(97);
        const after = await show();
        await performUndo(db);
        expect(await show()).toEqual(before);
        await performRedo(db);
        expect(await show()).toEqual(after);
    });
});
