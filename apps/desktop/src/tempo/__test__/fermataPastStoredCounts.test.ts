import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { realDatabaseBeatToDatabaseBeat } from "@/db-functions/beat";
import { addPageFlag } from "@/db-functions/pageFlags";
import { calculateTimestamps, fromDatabaseBeat } from "@/global/classes/Beat";
import { createCountGrid } from "@/timeline/countGrid";
import { writeDurations, writeMarks } from "../tempoWrites";

/**
 * A fermata in the last stored measure, then a page added after it. A fermata is one count that
 * lasts as long as you say, without changing the tempo around it (guides/music/tempo), so the
 * counts stored for the new page carry on the tempo, not the fermata. `marchersAndPages`: beat 0
 * plus 96 counts, here in 4/4 at 120 BPM.
 */

const readBeats = (db: DbConnection) =>
    db
        .select({
            id: schema.beats.id,
            duration: schema.beats.duration,
            hold: schema.beats.tempo_hold,
        })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();

const fourFourAt120 = async (db: DbConnection) => {
    await db.delete(schema.measures).run();
    const beats = await readBeats(db);
    await writeDurations({
        before: beats.map((b) => b.duration),
        after: beats.map((_, i) => (i === 0 ? 0 : 0.5)),
    });
    await db
        .insert(schema.measures)
        .values(
            beats
                .filter((_, i) => i > 0 && (i - 1) % 4 === 0)
                .map((b) => ({ start_beat: b.id })),
        )
        .run();
};

/** Hold length… on count `at`, as the band writes it: its length, then its flag */
const fermata = async (db: DbConnection, at: number, seconds: number) => {
    const before = (await readBeats(db)).map((b) => b.duration);
    await writeDurations({
        before,
        after: before.map((d, i) => (i === at ? seconds : d)),
    });
    await writeMarks({ holds: new Set([at]) });
};

/** The lengths of the counts a page ending 8 counts past the stored ones gets */
const newPageLengths = async (db: DbConnection) => {
    const stored = (await readBeats(db)).length;
    expect(stored).toBe(97);
    await addPageFlag({ db, beat: 105 });
    return (await readBeats(db)).slice(stored).map((b) => b.duration);
};

describeDbTests("a page added after a fermata at the end of the show", (it) => {
    it("keeps the tempo when the fermata is a measure earlier", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFourAt120(db);
        await fermata(db, 92, 4);
        expect(await newPageLengths(db)).toEqual(Array(8).fill(0.5));
    });

    it("keeps the tempo when the fermata is the last count", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFourAt120(db);
        await fermata(db, 96, 4);
        expect(await newPageLengths(db)).toEqual(Array(8).fill(0.5));
    });

    it("draws the counts there as long as they're stored", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFourAt120(db);
        await fermata(db, 96, 4);
        const rows = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        const grid = createCountGrid({
            beats: calculateTimestamps(
                rows.map((row, i) =>
                    fromDatabaseBeat(realDatabaseBeatToDatabaseBeat(row), i),
                ),
            ),
            measureStarts: rows.flatMap((_, i) =>
                i > 0 && (i - 1) % 4 === 0 ? [i] : [],
            ),
        });
        const drawn = Array.from({ length: 8 }, (_, k) =>
            grid.durationAt(97 + k),
        );
        expect(drawn).toEqual(await newPageLengths(db));
    });
});
