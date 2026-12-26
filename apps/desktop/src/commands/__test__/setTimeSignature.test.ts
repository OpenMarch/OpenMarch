/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, expect } from "vitest";
import { eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { ensureCountsInTransaction } from "@/db-functions/endlessCounts";
import { resetHistorySteps } from "@/db-functions/historySteps";
import {
    getWorkspaceSettingsParsed,
    updateWorkspaceSettingsParsed,
} from "@/db-functions/workspaceSettings";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { meterScope, planMeter, writeMeter } from "@/tempo/meterWrites";
import { parseMeter } from "@/tempo/meters";
import { readTempo } from "../setTempo";
import { setTimeSignatureCommand } from "../setTimeSignature";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";

/**
 * Set the time signature as agents call it (council plan 2026-12-11): the show is
 * `marchersAndPages`, Home and pages 1 to 6 of 8 counts each.
 */

const agent = (db: DbConnection, params: unknown, dryRun = false) =>
    runCommand(setTimeSignatureCommand, params, {
        surface: "agent",
        db,
        dryRun,
    });

afterEach(() => {
    showClosed();
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

/** The stored measures and count lengths, as the write leaves them */
const stored = async (db: DbConnection) =>
    JSON.stringify({
        measures: await db
            .select({
                start: schema.measures.start_beat,
                meter: schema.measures.meter,
                grouping: schema.measures.grouping,
                mark: schema.measures.rehearsal_mark,
                notes: schema.measures.notes,
                number: schema.measures.number_override,
            })
            .from(schema.measures)
            .orderBy(schema.measures.start_beat),
        beats: await db
            .select({ duration: schema.beats.duration })
            .from(schema.beats)
            .orderBy(schema.beats.position),
    });

/** Each measure's number, first count and time signature, as Edit music reads them */
const measuresNow = async (db: DbConnection) =>
    (await readTempo(db)).data.measures
        .filter((m) => m.id !== null)
        .map((m) => ({
            number: m.number,
            start: m.start,
            counts: m.counts,
            meter: m.meter ?? null,
        }));

/** Edit music's time signature menu on measure `number` (`TempoBand`'s `setMeter`) */
async function personSets(
    db: DbConnection,
    number: number,
    signature: string,
    only = false,
) {
    const { data } = await readTempo(db);
    const start = data.measures.find((m) => m.number === number)!.start;
    const scope = meterScope({
        measures: data.measures,
        storedCount: data.storedCount,
        timelineCount: data.durations.length,
        start,
    });
    await writeMeter({
        plan: planMeter({
            durations: data.durations,
            holds: data.holds,
            measures: scope.measures,
            beatCount: scope.beatCount,
            start,
            meter: parseMeter(signature)!,
            only,
        }),
        before: data.durations,
        storeThrough: scope.storeThrough,
    });
}

/**
 * The agent's call and the person's menu make the same show: the call, undone, then the menu.
 * Returns the call's result; the show is left as the person's menu made it.
 */
async function bothWays(
    db: DbConnection,
    params: {
        measure: number;
        time_signature: string;
        grouping?: string;
        only_this_measure?: boolean;
    },
) {
    const before = await stored(db);
    const { result } = await agent(db, params);
    expect(result, JSON.stringify(params)).toMatchObject({ ok: true });
    expect(isValidResult(result)).toBe(true);
    const byCommand = await stored(db);
    expect(byCommand).not.toBe(before);
    await performUndo(db);
    expect(await stored(db)).toBe(before);
    await personSets(
        db,
        params.measure,
        params.grouping
            ? `${params.time_signature} ${params.grouping}`
            : params.time_signature,
        params.only_this_measure,
    );
    expect(await stored(db)).toBe(byCommand);
    return result;
}

/**
 * `bars` of `per` counts from count 1 through `counts`, with `facts` on those starting at those
 * counts
 */
async function barsOf(
    db: DbConnection,
    {
        per,
        counts,
        facts,
    }: {
        per: number;
        counts: number;
        facts: Record<number, Partial<typeof schema.measures.$inferInsert>>;
    },
) {
    // stores nothing when the show already has counts 1 to `counts`
    await db.transaction((tx) =>
        ensureCountsInTransaction({ tx, through: counts + 1 }),
    );
    const ids = (
        await db.select().from(schema.beats).orderBy(schema.beats.position)
    ).map((b) => b.id);
    await db.delete(schema.measures).run();
    for (let b = 1; b <= counts; b += per)
        await db
            .insert(schema.measures)
            .values({
                start_beat: ids[b]!,
                ...(b === 1
                    ? {
                          meter: `${per}/4`,
                          grouping: Array(per).fill(2).join("+"),
                      }
                    : {}),
                ...facts[b],
            })
            .run();
}

/** Each measure by its first count: its number and rehearsal mark, as Edit music reads them */
const numberedNow = async (db: DbConnection) =>
    Object.fromEntries(
        (await readTempo(db)).data.measures
            .filter((m) => m.id !== null)
            .map((m) => [m.start, { number: m.number, mark: m.mark }]),
    );

describeDbTests("set_time_signature", (it) => {
    beforeEach(() => resetHistorySteps());

    it("sets a time signature from a measure on as one undo step, and again changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await stored(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, {
            measure: 2,
            time_signature: "3/4",
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: "Set 3/4 from measure 2.",
        });
        expect(outcome.committed).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const measures = await measuresNow(db);
        const second = measures.find((m) => m.number === 2)!;
        expect(second).toMatchObject({ counts: 3, meter: "3/4" });
        // The measures after it are 3/4 too, until the end
        expect(
            measures
                .filter((m) => m.number > 2)
                .slice(0, -1)
                .every((m) => m.counts === 3),
        ).toBe(true);

        const again = await agent(db, { measure: 2, time_signature: "3/4" });
        expect(again.result).toMatchObject({
            ok: true,
            summary: "Nothing changed: it was already that way.",
        });
        expect(again.committed).toBe(false);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        await performUndo(db);
        expect(await stored(db)).toBe(before);
    });

    it("gives a regrouped bar the hand-set number of the count it now holds", async ({
        db,
        marchersAndPages: _,
    }) => {
        await barsOf(db, {
            per: 4,
            counts: 48,
            facts: { 17: { rehearsal_mark: "C", number_override: 101 } },
        });
        await bothWays(db, { measure: 1, time_signature: "3/4" });
        expect((await numberedNow(db))[16]).toEqual({
            number: 101,
            mark: "C",
        });
    });

    it("keeps the first rehearsal mark and the latest number of measures that become one", async ({
        db,
        marchersAndPages: _,
    }) => {
        await barsOf(db, {
            per: 4,
            counts: 48,
            facts: {
                9: { rehearsal_mark: "C", number_override: 101 },
                13: { rehearsal_mark: "D", number_override: 200 },
            },
        });
        await bothWays(db, { measure: 1, time_signature: "7/4" });
        expect((await numberedNow(db))[8]).toEqual({ number: 200, mark: "C" });
    });

    it("a number on a bar pushed past the stored counts is dropped, not given to the bar before", async ({
        db,
        marchersAndPages: _,
    }) => {
        await barsOf(db, {
            per: 2,
            counts: 96,
            facts: { 95: { rehearsal_mark: "Z", number_override: 101 } },
        });
        await bothWays(db, {
            measure: 1,
            time_signature: "4/4",
            only_this_measure: true,
        });
        const after = await numberedNow(db);
        // the mark still goes to the measure at its old count
        expect(after[95]).toEqual({ number: 47, mark: "Z" });
        expect(Object.values(after).map((m) => m.number)).not.toContain(101);
    });

    it("carries the number in a show with no time signature written", async ({
        db,
        marchersAndPages: _,
    }) => {
        await barsOf(db, {
            per: 4,
            counts: 48,
            facts: {
                1: { meter: null, grouping: null },
                17: { rehearsal_mark: "C", number_override: 101 },
            },
        });
        await bothWays(db, { measure: 1, time_signature: "3/4" });
        expect((await numberedNow(db))[16]).toEqual({
            number: 101,
            mark: "C",
        });
    });

    it("writes what Edit music's time signature menu writes", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await stored(db);
        expect(
            (
                await agent(db, {
                    measure: 3,
                    time_signature: "7/8",
                    grouping: "3+2+2",
                    only_this_measure: true,
                })
            ).result,
        ).toMatchObject({
            ok: true,
            summary:
                "Set measure 3 to 7/8 (3+2+2). The measures after it moved 1 count earlier.",
        });
        const byCommand = await stored(db);
        await performUndo(db);
        expect(await stored(db)).toBe(before);

        // The person's path: TempoBand's setMeter
        const { data } = await readTempo(db);
        const start = data.measures.find((m) => m.number === 3)!.start;
        const scope = meterScope({
            measures: data.measures,
            storedCount: data.storedCount,
            timelineCount: data.durations.length,
            start,
        });
        const plan = planMeter({
            durations: data.durations,
            holds: data.holds,
            measures: scope.measures,
            beatCount: scope.beatCount,
            start,
            meter: parseMeter("7/8 3+2+2")!,
            only: true,
        });
        await writeMeter({
            plan,
            before: data.durations,
            storeThrough: scope.storeThrough,
        });
        expect(await stored(db)).toBe(byCommand);
    });

    it("a dry run says what it would do and writes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await stored(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(
            db,
            { measure: 1, time_signature: "6/8" },
            true,
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            dryRun: true,
            summary: "Would set 6/8 from measure 1.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await stored(db)).toBe(before);
    });

    it("refuses a measure the show doesn't have and a grouping that doesn't add up, naming them", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await stored(db);
        expect(
            (await agent(db, { measure: 999, time_signature: "3/4" })).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "measure",
            expected: expect.stringMatching(/^a measure number, 1 to \d+$/),
        });
        expect(
            (
                await agent(db, {
                    measure: 1,
                    time_signature: "7/8",
                    grouping: "3+3",
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "grouping",
        });
        expect(
            (await agent(db, { measure: 1, time_signature: "5/16" })).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "time_signature",
        });
        expect(await stored(db)).toBe(before);
    });
    it("matches Edit music on the first and last measures, a last measure growing past the stored counts, and fermatas", async ({
        db,
        marchersAndPages: _,
    }) => {
        // A fermata in measure 2 keeps its length (the counts are 4 per measure, from count 1)
        const { data } = await readTempo(db);
        const held = data.measures.find((m) => m.number === 2)!.start + 1;
        const beatIds = (
            await db
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(schema.beats.position)
        ).map((b) => b.id);
        await db
            .update(schema.beats)
            .set({ tempo_hold: 1, duration: 2 })
            .where(eq(schema.beats.id, beatIds[held]!));

        await bothWays(db, { measure: 1, time_signature: "6/8" });
        const durations = (await readTempo(db)).data.durations;
        expect(durations[held]).toBe(2);
        await performUndo(db);

        const last = Math.max(...(await measuresNow(db)).map((m) => m.number));
        // The last measure growing past the stored counts, then just that measure
        await bothWays(db, { measure: last, time_signature: "6/4" });
        await performUndo(db);
        await bothWays(db, {
            measure: last,
            time_signature: "3/4",
            only_this_measure: true,
        });
        await performUndo(db);
    });

    it("numbers measures from the show's measure offset, keeps rehearsal marks and notes, and stops at the next written time signature", async ({
        db,
        marchersAndPages: _,
    }) => {
        // A pickup: the first measure is measure 0
        await updateWorkspaceSettingsParsed({
            db,
            settings: {
                ...(await getWorkspaceSettingsParsed({ db })),
                measurementOffset: 0,
            },
        });
        expect((await measuresNow(db))[0]!.number).toBe(0);
        await bothWays(db, { measure: 0, time_signature: "2/4" });
        expect((await measuresNow(db))[0]).toMatchObject({
            number: 0,
            counts: 2,
            meter: "2/4",
        });
        await performUndo(db);

        // Measure 1's mark and notes stay on it
        const second = (await measuresNow(db)).find((m) => m.number === 1)!;
        await db
            .update(schema.measures)
            .set({ rehearsal_mark: "B", notes: "Horns in" })
            .where(eq(schema.measures.start_beat, second.start));
        await bothWays(db, { measure: 1, time_signature: "3/4" });
        expect(
            await db
                .select({
                    mark: schema.measures.rehearsal_mark,
                    notes: schema.measures.notes,
                })
                .from(schema.measures)
                .where(eq(schema.measures.start_beat, second.start))
                .get(),
        ).toEqual({ mark: "B", notes: "Horns in" });
        await performUndo(db);

        // A time signature written on measure 5: one set on measure 1 runs up to it, not on
        expect(
            (await agent(db, { measure: 5, time_signature: "3/4" })).result,
        ).toMatchObject({ ok: true });
        const fifth = (await measuresNow(db)).find((m) => m.number === 5)!;
        const outcome = await agent(db, { measure: 1, time_signature: "2/4" });
        const { flags } = await readTempo(db);
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { start_beat: second.start, end_beat: fifth.start },
            changed: {
                pages: flags
                    .filter(
                        (f) =>
                            f.range &&
                            f.range.start < fifth.start &&
                            second.start < f.range.end,
                    )
                    .map((f) => f.page.id),
            },
        });
        // The written one didn't move
        expect(
            (await measuresNow(db)).find((m) => m.start === fifth.start),
        ).toMatchObject({ meter: "3/4" });
    });

    it("refuses counting given twice, and runs through the agent boundary in Basic as in Expert, but not while playing or in Preview", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await stored(db);
        expect(
            (
                await agent(db, {
                    measure: 1,
                    time_signature: "7/8 2+2+3",
                    grouping: "3+2+2",
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "time_signature",
        });

        const show = showOpened("Show");
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const signal = new AbortController().signal;
        const run = (args: Record<string, unknown>) =>
            runAgentCall(
                {
                    callId: "ts",
                    tool: "set_time_signature",
                    args: { show: show.id, ...args },
                    client: "Test Agent",
                },
                tools,
                signal,
            ).then((r) => r.result);
        useIsPlayingStore.setState({ isPlaying: true });
        expect(await run({ measure: 2, time_signature: "3/4" })).toMatchObject({
            ok: false,
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(await run({ measure: 2, time_signature: "3/4" })).toMatchObject({
            ok: false,
            code: "read_only_view",
        });
        usePreviewModeStore.setState({ isPreview: false });
        expect(
            await run({ measure: "2", time_signature: "3/4" }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "measure",
        });
        expect(await stored(db)).toBe(before);

        // Edit music's time signatures are in Basic too
        useEditorModeStore.setState({ mode: "basic" });
        expect(await run({ measure: 2, time_signature: "3/4" })).toMatchObject({
            ok: true,
            summary: "Set 3/4 from measure 2.",
        });
    });
});
