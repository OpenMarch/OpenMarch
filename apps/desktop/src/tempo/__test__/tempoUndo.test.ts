import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { performRedo, performUndo } from "@/db-functions/history";
import { writeDurations, writeMarks } from "../tempoWrites";
import { meterScope, writeMeter, planMeter } from "../meterWrites";
import { parseMeter } from "../meters";
import { readAudioOffsetSeconds, writeAudioOffset } from "../audioOffset";
import {
    getWorkspaceSettingsParsed,
    updateWorkspaceSettingsParsed,
} from "@/db-functions/workspaceSettings";
import { workspaceSettingsSchema } from "@/settings/workspaceSettings";

/**
 * ADR 0007 asks for these before it's accepted: holds, meters and the music offset are in
 * the show's history, so undo and redo put them back with the counts they belong to. On the
 * `marchersAndPages` show: beat 0, then 48 counts.
 */

const beats = async (db: DbConnection) =>
    await db
        .select()
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();

/** The spec beats whose flag `column` is set */
const flagged = async (db: DbConnection, column: "tempo_hold") =>
    (await beats(db)).flatMap((b, i) => (b[column] === 1 ? [i] : []));

const lengths = async (db: DbConnection) =>
    (await beats(db)).map((b) => b.duration);

/** 4/4 to the end of the stored counts, with `facts` on the measures starting at those counts */
async function fourFour(
    db: DbConnection,
    facts: Record<number, Partial<typeof schema.measures.$inferInsert>>,
) {
    const rows = await beats(db);
    await db.delete(schema.measures).run();
    for (let b = 1; b < rows.length; b += 4)
        await db
            .insert(schema.measures)
            .values({
                start_beat: rows[b]!.id,
                ...(b === 1 ? { meter: "4/4", grouping: "2+2+2+2" } : {}),
                ...facts[b],
            })
            .run();
}

/** The stored measures, each with its first count, in order */
async function measuresOf(db: DbConnection) {
    const ordinalOf = new Map((await beats(db)).map((r, i) => [r.id, i]));
    return (await db.select().from(schema.measures).all())
        .map((m) => ({ ...m, start: ordinalOf.get(m.start_beat)! }))
        .sort((a, b) => a.start - b.start);
}

/** The rehearsal marks and hand-set numbers, by the first count of their measure */
const written = async (db: DbConnection) =>
    Object.fromEntries(
        (await measuresOf(db))
            .filter((m) => m.rehearsal_mark || m.number_override !== null)
            .map((m) => [
                m.start,
                {
                    ...(m.rehearsal_mark ? { mark: m.rehearsal_mark } : {}),
                    number: m.number_override,
                },
            ]),
    );

/** Set `meter` from the measure starting at count `start` */
async function setMeter(
    db: DbConnection,
    start: number,
    meter: string,
    only = false,
) {
    const durations = await lengths(db);
    return writeMeter({
        plan: planMeter({
            durations,
            measures: await measuresOf(db),
            beatCount: durations.length,
            start,
            meter: parseMeter(meter)!,
            only,
        }),
        before: durations,
    });
}

describeDbTests("tempo mode undo and redo", (it) => {
    it("a hold undoes with the length it was given", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await lengths(db);
        await writeMarks({ holds: new Set([8]) });
        const after = [...before];
        after[8] = 3.5;
        await writeDurations({ before, after, holds: new Set([8]) });
        expect((await lengths(db))[8]).toBe(3.5);
        expect(await flagged(db, "tempo_hold")).toEqual([8]);
        // the length first, then the flag
        await performUndo(db);
        expect(await lengths(db)).toEqual(before);
        expect(await flagged(db, "tempo_hold")).toEqual([8]);
        await performUndo(db);
        expect(await flagged(db, "tempo_hold")).toEqual([]);
        await performRedo(db);
        await performRedo(db);
        expect((await lengths(db))[8]).toBe(3.5);
        expect(await flagged(db, "tempo_hold")).toEqual([8]);
    });

    it("a meter undoes with its measures and count lengths", async ({
        db,
        marchersAndPages: _,
    }) => {
        // measures of 4 counts from count 1 to 24
        const rows = await beats(db);
        await db.delete(schema.measures).run();
        await db
            .insert(schema.measures)
            .values(
                [1, 5, 9, 13, 17, 21].map((b) => ({
                    start_beat: rows[b]!.id,
                })),
            )
            .run();
        const measuresNow = async () =>
            (
                await db
                    .select()
                    .from(schema.measures)
                    .orderBy(asc(schema.measures.id))
                    .all()
            ).map((m) => [m.start_beat, m.meter, m.grouping]);
        const measuresBefore = await measuresNow();
        const before = await lengths(db);
        const meter = parseMeter("7/8")!;
        const plan = planMeter({
            durations: before,
            measures: [1, 5, 9, 13, 17, 21].map((start) => ({ start })),
            beatCount: rows.length,
            start: 5,
            meter,
        });
        await writeMeter({ plan, before });
        const measuresAfter = await measuresNow();
        const lengthsAfter = await lengths(db);
        expect(measuresAfter.some(([, m]) => m === "7/8")).toBe(true);
        expect(lengthsAfter).not.toEqual(before);

        await performUndo(db);
        expect(await measuresNow()).toEqual(measuresBefore);
        expect(await lengths(db)).toEqual(before);
        await performRedo(db);
        expect(await measuresNow()).toEqual(measuresAfter);
        expect(await lengths(db)).toEqual(lengthsAfter);
    });

    /**
     * A show with no measures stored, drawn as the band draws it: 4/4 from count 1 out to the end
     * of a timeline longer than the stored counts. `start` is set to `text` as the band does.
     */
    const setOnDrawn = async (
        db: DbConnection,
        start: number,
        text: string,
    ) => {
        const rows = await beats(db);
        const timelineCount = rows.length + 13;
        const before = [
            ...(await lengths(db)),
            ...Array.from({ length: 13 }, () => 0.5),
        ];
        const drawn = Array.from(
            { length: Math.ceil((timelineCount - 1) / 4) },
            (_, i) => ({ start: 1 + 4 * i, id: null }),
        );
        const scope = meterScope({
            measures: drawn,
            storedCount: rows.length,
            timelineCount,
            start,
        });
        await writeMeter({
            plan: planMeter({
                durations: before,
                measures: scope.measures,
                beatCount: scope.beatCount,
                start,
                meter: parseMeter(text)!,
            }),
            before,
            storeThrough: scope.storeThrough,
        });
        const after = await beats(db);
        const ordinalOf = new Map(after.map((r, i) => [r.id, i]));
        return {
            rows,
            after,
            starts: (await db.select().from(schema.measures).all())
                .map((m) => [ordinalOf.get(m.start_beat)!, m.meter] as const)
                .sort((x, y) => x[0] - y[0]),
        };
    };

    it("a meter on a show with no measures stored writes the drawn ones over the stored counts", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db.delete(schema.measures).run();
        const before = await lengths(db);
        const { rows, after, starts } = await setOnDrawn(db, 5, "3/4");
        // no counts stored past the show's
        expect(after.length).toBe(rows.length);
        // the 4/4 it showed is written in where it starts, then 3/4 to the end
        expect(starts.slice(0, 3)).toEqual([
            [1, "4/4"],
            [5, "3/4"],
            [8, null],
        ]);
        expect(starts.every(([s]) => s < rows.length)).toBe(true);
        // no measure longer than a 3/4 one after it
        const gaps = starts
            .slice(1)
            .map(([s], i) => (starts[i + 2]?.[0] ?? rows.length) - s);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(3);
        // one undo step back to no measures
        await performUndo(db);
        expect(await db.select().from(schema.measures).all()).toEqual([]);
        expect(await lengths(db)).toEqual(before);
    });

    it("a meter past the stored counts on a show with no measures stored stores the counts to it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db.delete(schema.measures).run();
        const rows = await beats(db);
        // the first drawn measure starting past the stored counts
        const start = 1 + 4 * Math.ceil((rows.length - 1) / 4);
        const { after, starts } = await setOnDrawn(db, start, "3/4");
        expect(after.length).toBeGreaterThan(start);
        expect(starts.find(([s]) => s === start)).toEqual([start, "3/4"]);
        expect(starts[0]).toEqual([1, "4/4"]);
        await performUndo(db);
        expect(await db.select().from(schema.measures).all()).toEqual([]);
        expect((await beats(db)).length).toBe(rows.length);
    });

    it("one 2/4 bar moves the measures after it, and 4/4 for that bar puts them back", async ({
        db,
        marchersAndPages: _,
    }) => {
        // 4/4 from count 1, a 3/4 bar marked B at 13, 4/4 again from 16 to the end
        const rows = await beats(db);
        await db.delete(schema.measures).run();
        await db
            .insert(schema.measures)
            .values([
                { start_beat: rows[1]!.id, meter: "4/4", grouping: "2+2+2+2" },
                ...[5, 9].map((b) => ({ start_beat: rows[b]!.id })),
                {
                    start_beat: rows[13]!.id,
                    meter: "3/4",
                    grouping: "2+2+2",
                    rehearsal_mark: "B",
                },
                { start_beat: rows[16]!.id, meter: "4/4", grouping: "2+2+2+2" },
                // to the end of the stored counts, as in a show
                ...Array.from(
                    { length: Math.ceil((rows.length - 20) / 4) },
                    (_, i) => ({ start_beat: rows[20 + 4 * i]!.id }),
                ),
            ])
            .run();
        const ordinalOf = new Map(rows.map((r, i) => [r.id, i]));
        const all = async () => await db.select().from(schema.measures).all();
        const measuresNow = async () =>
            (await all())
                .map((m) => [
                    ordinalOf.get(m.start_beat)!,
                    m.meter,
                    m.rehearsal_mark,
                ])
                .sort((a, b) => (a[0] as number) - (b[0] as number));
        const stored = async () =>
            (await all()).map((m) => ({
                ...m,
                start: ordinalOf.get(m.start_beat)!,
            }));
        const before = await measuresNow();
        const durations = await lengths(db);
        const set = async (text: string) =>
            await writeMeter({
                plan: planMeter({
                    durations: await lengths(db),
                    measures: await stored(),
                    beatCount: rows.length,
                    start: 5,
                    meter: parseMeter(text)!,
                    only: true,
                }),
                before: await lengths(db),
            });
        await set("2/4");
        expect((await measuresNow()).slice(0, 7)).toEqual([
            [1, "4/4", null],
            [5, "2/4", null],
            [7, "4/4", null],
            [11, "3/4", "B"],
            [14, "4/4", null],
            [18, null, null],
            [22, null, null],
        ]);
        expect(await lengths(db)).toEqual(durations);
        // one undo step
        await performUndo(db);
        expect(await measuresNow()).toEqual(before);
        await performRedo(db);
        // and 4/4 for that bar again puts everything back
        await set("4/4");
        expect(await measuresNow()).toEqual(before);
        expect(await lengths(db)).toEqual(durations);
    });

    it("a measure numbered by hand keeps its number when an earlier time signature regroups it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            17: { rehearsal_mark: "C", number_override: 101 },
        });
        await setMeter(db, 1, "3/4");
        // Count 17 is in the 3/4 bar starting at 16 now: it takes the mark, and so the number
        expect(await written(db)).toEqual({ 16: { mark: "C", number: 101 } });
    });

    it("a time signature set on a later measure leaves the numbers before it alone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            5: { number_override: 50 },
            17: { number_override: 101 },
        });
        await setMeter(db, 9, "3/4");
        expect(await written(db)).toEqual({
            5: { number: 50 },
            15: { number: 101 },
        });
    });

    it("a time signature on one measure only moves the numbers after with their measures", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            5: { number_override: 50 },
            17: { number_override: 101 },
        });
        await setMeter(db, 9, "3/4", true);
        expect(await written(db)).toEqual({
            5: { number: 50 },
            16: { number: 101 },
        });
    });

    it("measures regrouped into one keep its own number, else the latest", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            17: { number_override: 101 },
            21: { number_override: 200 },
            37: { number_override: 300 },
            41: { number_override: 400 },
        });
        // bars of 16 counts: 1, 17 and 33
        await setMeter(db, 1, "16/4");
        expect(await written(db)).toEqual({
            17: { number: 101 },
            33: { number: 400 },
        });
    });

    it("back to the old time signature, the number stays with its rehearsal mark", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            13: { rehearsal_mark: "B", number_override: 101 },
            29: { rehearsal_mark: "D", number_override: 201 },
        });
        await setMeter(db, 1, "3/4");
        expect(await written(db)).toEqual({
            13: { mark: "B", number: 101 },
            28: { mark: "D", number: 201 },
        });
        await setMeter(db, 1, "4/4");
        // 13 starts a bar both ways; the bar from 28 goes into the one holding count 28
        expect(await written(db)).toEqual({
            13: { mark: "B", number: 101 },
            25: { mark: "D", number: 201 },
        });
    });

    it("a regrouped number undoes and redoes exactly", async ({
        db,
        marchersAndPages: _,
    }) => {
        await fourFour(db, {
            17: { rehearsal_mark: "C", number_override: 101, notes: "hit" },
            21: { number_override: 200 },
        });
        const stored = async () =>
            (await db.select().from(schema.measures).all())
                .map(({ updated_at, ...m }) => m)
                .sort((a, b) => a.id - b.id);
        const before = await stored();
        await setMeter(db, 1, "3/4");
        expect((await written(db))[16]).toEqual({ mark: "C", number: 101 });
        const after = await stored();
        await performUndo(db);
        expect(await stored()).toEqual(before);
        await performRedo(db);
        expect(await stored()).toEqual(after);
    });

    it("the music offset undoes, alone and with the counts it lined up", async ({
        db,
        marchersAndPages: _,
    }) => {
        const offset = () => readAudioOffsetSeconds(db, 0);
        expect(await offset()).toBe(0);
        await writeAudioOffset(1.25);
        expect(await offset()).toBe(1.25);

        // Fit that moved the music: the offset and the lengths in one step
        const before = await lengths(db);
        const after = before.map((d, b) => (b >= 1 && b < 9 ? 0.45 : d));
        await writeDurations({ before, after, audioOffset: 0.75 });
        expect(await offset()).toBe(0.75);

        await performUndo(db);
        expect(await offset()).toBe(1.25);
        expect(await lengths(db)).toEqual(before);
        await performUndo(db);
        expect(await offset()).toBe(0);
        await performRedo(db);
        await performRedo(db);
        expect(await offset()).toBe(0.75);
        expect((await lengths(db))[1]).toBe(0.45);
    });

    it("undoing a show's first offset goes back to the workspace setting", async ({
        db,
        marchersAndPages: _,
    }) => {
        // Settings saves the offset to the show only; the workspace setting stays the fallback
        const workspace = workspaceSettingsSchema.parse({
            audioOffsetSeconds: 0.5,
        });
        await updateWorkspaceSettingsParsed({ db, settings: workspace });
        const offset = async () =>
            readAudioOffsetSeconds(
                db,
                (await getWorkspaceSettingsParsed({ db })).audioOffsetSeconds,
            );
        expect(await offset()).toBe(0.5);
        await writeAudioOffset(2);
        expect(await offset()).toBe(2);
        await performUndo(db);
        expect(await offset()).toBe(0.5);
        await performRedo(db);
        expect(await offset()).toBe(2);
    });
});
