/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, expect } from "vitest";
import { eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { callAgentTool } from "@/test/agentHarness";
import {
    getCurrentUndoGroup,
    incrementUndoGroup,
    performRedo,
    performUndo,
} from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { showClosed, showOpened } from "@/agents/openShow";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { writeAudioOffset } from "@/tempo/audioOffset";
import { planEditHold, planToggleHold } from "@/tempo/holdPlan";
import { readMeters } from "@/tempo/meters";
import { laneChangesOf, unitsOf } from "@/tempo/setTempoPlan";
import { newCountLength } from "@/tempo/tempoMath";
import {
    deleteCounts,
    endMovesEarly,
    readMoves,
    writeDurations,
    writeMarks,
} from "@/tempo/tempoWrites";
import {
    buildRichShow,
    dumpAll,
    expectNoProblems,
} from "@/tempo/__test__/countEditShow";
import {
    applyAndCheck,
    durations,
    holdsOf,
    measureSpan,
    respacedFor,
    type CountEdit,
} from "@/tempo/__test__/countEditCheck";
import { readTempo } from "../setTempo";
import { deleteCountsCommand, insertCountsCommand } from "../countEdits";
import {
    editMeasureCommand,
    setAudioOffsetCommand,
    setHeldCountsCommand,
} from "../musicEdits";
import { runCommand } from "../runCommand";
import type { AnyCommand } from "../types";

/**
 * Music agent tools (gap audit T1–T5, T7). Count edits run on the rich show through
 * `applyAndCheck`, against the edit Edit music made before these tools, from its own inline
 * formulas (`newCountLength`, and `keepInPlaceLengths` over the measure holding the spot): a wrong
 * extraction or a wrong answer shows as a problem. The other tools are compared with the person's
 * own writes. Each write is one undo step.
 */

const run = (db: DbConnection, cmd: AnyCommand, params: unknown, dry = false) =>
    runCommand(cmd, params, { surface: "agent", db, dryRun: dry });
const result = async (...args: Parameters<typeof run>) =>
    (await run(...args)).result as Record<string, unknown>;
/** The rich show numbers a second passage from m. -3 up, so its m. 1 to 9 come twice: the first */
const m = (measure: number) => ({
    measure,
    ...(measure >= 1 && measure <= 9 ? { occurrence: 1 } : {}),
});
const c = (measure: number, count: number) => ({ ...m(measure), count });
const agent = (tool: string, args: Record<string, unknown>) =>
    callAgentTool(tool, args) as Promise<Record<string, unknown>>;

/** Every table, with the times rows were written in left out */
const dump = async (db: DbConnection) =>
    JSON.parse(
        JSON.stringify(await dumpAll(db)).replace(
            /"\d{4}-\d\d-\d\d[ T][\d:.]+Z?"/g,
            '"time"',
        ),
    ) as Record<string, unknown[]>;

/** One undo step, and undo → redo → undo gives the dumps back exactly */
async function expectOneStep(
    db: DbConnection,
    before: Awaited<ReturnType<typeof dump>>,
    group: number,
) {
    const after = await dump(db);
    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    expect(after).not.toEqual(before);
    for (const [step, want] of [
        [performUndo, before],
        [performRedo, after],
        [performUndo, before],
    ] as const) {
        await step(db);
        expect(await dump(db)).toEqual(want);
    }
}

async function richShow(db: DbConnection) {
    await buildRichShow(db);
    await incrementUndoGroup(db);
    return showOpened("Rich show").id;
}

afterEach(() => {
    showClosed();
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

/** The edit Edit music made for an answer before these tools, as TempoBand worked it out */
async function personEdit(
    db: DbConnection,
    kind: "insert" | "delete",
    a: number,
    b: number,
    keep: boolean,
): Promise<CountEdit> {
    const d = await durations(db);
    const holds = await holdsOf(db);
    const drill = keep ? "keep" : "adjust";
    if (kind === "delete") {
        const span = await measureSpan(db, a);
        const respaced = keep
            ? respacedFor(d, span, { kind, from: a, to: b }, holds)
            : undefined;
        return { kind, from: a, to: b, drill, respaced };
    }
    const len = newCountLength(d, holds, a);
    const span = await measureSpan(db, a - 1);
    const respaced = keep
        ? respacedFor(d, span, { kind, at: a, count: b, len }, holds)
        : undefined;
    return { kind, at: a, count: b, duration: len, drill, respaced };
}

// On the rich show m. 3 starts on count 9, m. 4 on 13, m. 5 on 17, m. 6 (7/8) on 21, m. 7 on 24
// and m. -1 (mark C) on 43. Each case: the agent's call, then the person's edit (kind, at or from,
// count or to, keep).
type Case = [string, object, CountEdit["kind"], number, number, boolean?];
// prettier-ignore
const CASES: Case[] = [
    ["keep: a count before m. 4 c. 1", { at: c(4, 1), drill: "keep" }, "insert", 13, 1, true],
    ["shift: a count after m. 4 c. 4, at page 3's flag", { at: { ...c(4, 4), position: "after" }, drill: "shift" }, "insert", 17, 1],
    ["shift: 3 counts before m. 4 c. 1", { at: c(4, 1), counts: 3, drill: "shift" }, "insert", 13, 3],
    ["shift: a measure before the 7/8 m. 6", { at: m(6), drill: "shift" }, "insert", 21, 3],
    ["keep: m. 3 c. 4", { range: { start: c(3, 4) }, drill: "keep" }, "delete", 12, 13, true],
    ["shift: the whole m. 7", { ...m(7), drill: "shift" }, "delete", 24, 27],
    ["shift: m. 4 c. 3 to m. 5 c. 2, across page 3's flag", { range: { start: c(4, 3), end: c(5, 2) }, drill: "shift" }, "delete", 15, 19],
    ["shift: m. -1 with mark C, in the last page", { measure: -1, drill: "shift" }, "delete", 43, 47],
];

describeDbTests("insert_counts and delete_counts", (it) => {
    beforeEach(() => resetHistorySteps());

    for (const [name, params, kind, a, b, keep = false] of CASES)
        it(`${kind}: ${name}`, async ({ db, marchersAndPages: _ }) => {
            await richShow(db);
            const tool =
                kind === "insert" ? insertCountsCommand : deleteCountsCommand;
            const edit = await personEdit(db, kind, a, b, keep);
            const group = await getCurrentUndoGroup(db);
            expect(await result(db, tool, params, true)).toMatchObject({
                ok: true,
                dryRun: true,
            });
            expect(await getCurrentUndoGroup(db)).toBe(group);
            const outcome = await applyAndCheck(db, edit, {
                newMeasure:
                    kind === "insert" &&
                    !("count" in (params as { at: object }).at),
                run: async () => {
                    expect(await result(db, tool, params)).toMatchObject({
                        ok: true,
                    });
                    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
                    return { kept: 0, couldNotKeep: 0 };
                },
            });
            expect(outcome.error).toBeUndefined();
            // The agent hears only of moves that couldn't keep their counts, not how many did
            expectNoProblems(
                outcome.problems.filter(
                    (p) => !/moves kept their counts/.test(p),
                ),
            );
        });

    it("hold: the moves over the spot end a count early, as Hold the drill here instead does", async ({
        db,
        marchersAndPages: _,
    }) => {
        await richShow(db);
        const before = await dump(db);
        const group = await getCurrentUndoGroup(db);
        expect(
            await result(db, insertCountsCommand, {
                at: c(4, 1),
                drill: "hold",
            }),
        ).toMatchObject({
            ok: true,
            summary:
                "No count added: 2 moves end a count early, so the marchers hold there.",
        });
        const byAgent = await dump(db);
        await expectOneStep(db, before, group);
        // The person's path: page 2's move (9–17) and the keyframe (11–14) run over count 13
        const over = (await readMoves()).filter(
            (m) => m.start < 13 && m.end >= 13,
        );
        expect(over.map((m) => `${m.start}-${m.end}`).sort()).toEqual([
            "11-14",
            "9-17",
        ]);
        await endMovesEarly({ timelineIds: over.map((m) => m.id) });
        expect(await dump(db)).toEqual(byAgent);
    });

    it("refuses what Edit music doesn't offer or refuses, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await richShow(db);
        const before = await dump(db);
        const page3 = { start: c(5, 1), end: c(7, 1) };
        const keyframe = { start: c(3, 3), end: c(4, 1) };
        // prettier-ignore
        const refusals: [AnyCommand, object, string, RegExp?][] = [
            // no move runs over count 1
            [insertCountsCommand, { at: c(1, 1), drill: "hold" }, "edit_refused", /no drill to hold/],
            [insertCountsCommand, { at: c(4, 1), counts: 2, drill: "hold" }, "invalid_params"],
            [insertCountsCommand, { at: m(4), drill: "hold" }, "invalid_params"],
            [insertCountsCommand, { at: c(4, 1), counts: 2, drill: "keep" }, "invalid_params"],
            [insertCountsCommand, { at: m(4), counts: 2, drill: "shift" }, "invalid_params"],
            [insertCountsCommand, { at: c(4, 1), drill: "adjust" }, "invalid_params"],
            [deleteCountsCommand, { range: { start: c(4, 1), end: c(4, 2) }, drill: "keep" }, "invalid_params"],
            [deleteCountsCommand, { range: page3, drill: "shift" }, "edit_refused", /would remove a page/],
            // Edit music's write refuses this too (the ripple)
            [deleteCountsCommand, { range: keyframe, drill: "shift" }, "edit_refused", /no counts/],
        ];
        for (const [tool, params, code, reason] of refusals)
            for (const dry of [true, false]) {
                const got = await result(db, tool, params, dry);
                expect(got, JSON.stringify(params)).toMatchObject({
                    ok: false,
                    code,
                });
                if (reason) expect(got.reason).toMatch(reason);
            }
        expect(await dump(db)).toEqual(before);
    });

    it("dry runs refuse what the write would: a part of a move with no counts left", async ({
        db,
        marchersAndPages: _,
    }) => {
        await richShow(db);
        // Marcher 20's part of page 2's move covers only some of its counts
        const partOf = async (start: number, end: number) => {
            const a = schema.timeline_assignments;
            const rows = await db
                .select({ id: a.id, start: a.start_beat, end: a.end_beat })
                .from(a)
                .where(eq(a.marcher_id, 20));
            const row = rows.find((r) => r.start >= 9 && r.end <= 17)!;
            await db
                .update(a)
                .set({ start_beat: start, end_beat: end })
                .where(eq(a.id, row.id));
        };
        const both = async (cmd: AnyCommand, params: object) => {
            const before = await dump(db);
            const dry = await result(db, cmd, params, true);
            const wrote = await result(db, cmd, params);
            expect(wrote).toMatchObject({ ok: false, code: "edit_refused" });
            expect(dry).toMatchObject({
                ok: false,
                code: wrote.code,
                reason: wrote.reason,
            });
            expect(await dump(db)).toEqual(before);
        };
        await partOf(16, 17);
        await both(insertCountsCommand, { at: c(4, 1), drill: "hold" });
        await partOf(12, 14);
        await both(deleteCountsCommand, {
            range: { start: c(3, 4), end: c(4, 1) },
            drill: "shift",
        });
    });

    it("hidden sets: refused with the way out, then ends the keyframe early as Edit music's box does", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await richShow(db);
        const before = await dump(db);
        const group = await getCurrentUndoGroup(db);
        // m. 4 c. 2–4 (14–16): the keyframe (11–14) would end with page 2's move
        const range = { start: c(4, 2), end: c(4, 4) };
        expect(
            await agent("delete_counts", { show, range, drill: "shift" }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            ids: ["m_1", "m_2", "m_3"],
            current: {
                hidden_sets: 1,
                can_end_early: true,
                max_safe_counts: 2,
            },
        });
        expect(await dump(db)).toEqual(before);
        // Edit music's fix only shifts: keep is refused
        expect(
            await result(db, deleteCountsCommand, {
                range,
                drill: "keep",
                end_hidden_moves_early: true,
            }),
        ).toMatchObject({ ok: false, param: "drill" });
        expect(await dump(db)).toEqual(before);
        const params = {
            range,
            drill: "shift",
            end_hidden_moves_early: true,
        };
        expect(await result(db, deleteCountsCommand, params)).toMatchObject({
            ok: true,
            summary: expect.stringMatching(/^Removed 3 counts and ended/),
        });
        const byAgent = await dump(db);
        await expectOneStep(db, before, group);
        await deleteCounts({
            from: 14,
            to: 17,
            drill: "adjust",
            endEarly: true,
        });
        expect(await dump(db)).toEqual(byAgent);
    });

    it("names the rehearsal marks that go, before and after", async ({
        db,
        marchersAndPages: _,
    }) => {
        await richShow(db);
        // m. 7 gets mark X; m. 101 (mark B) is left on the count after, so X goes
        await run(db, editMeasureCommand, {
            ...m(7),
            rehearsal_mark: "X",
        });
        const message =
            "Rehearsal mark X goes: the measure left there keeps its own.";
        for (const dry of [true, false])
            expect(
                await result(
                    db,
                    deleteCountsCommand,
                    { ...m(7), drill: "shift" },
                    dry,
                ),
            ).toMatchObject({
                ok: true,
                warnings: [{ code: "rehearsal_marks_removed", message }],
            });
    });
});

describeDbTests("edit_measure", (it) => {
    beforeEach(() => resetHistorySteps());

    it("sets, moves and clears marks and renumbers; never moves a mark onto another", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await richShow(db);
        const edit = (params: object, dry = false) =>
            run(db, editMeasureCommand, params, dry);
        const marks = async () =>
            (await readTempo(db)).data.measures.flatMap((m) =>
                m.mark ? [`${m.number}:${m.mark}`] : [],
            );
        expect(await marks()).toEqual(["5:A", "101:B", "-1:C"]);

        // As Edit music's drag: m. 101 already has B, so A doesn't go there
        const before = await dump(db);
        for (const dry of [true, false])
            expect(
                (await edit({ ...m(5), move_mark_to: 101 }, dry)).result,
            ).toMatchObject({
                code: "edit_refused",
                param: "move_mark_to",
                reason: "m. 101 already has rehearsal mark B",
            });
        expect(await dump(db)).toEqual(before);

        // prettier-ignore
        const steps: [object, string, string[]][] = [
            [{ ...m(5), move_mark_to: 6, move_mark_to_occurrence: 1 }, "Moved the rehearsal mark from measure 5 to measure 6.", ["6:A", "101:B", "-1:C"]],
            [{ ...m(4), rehearsal_mark: "Q" }, "Set the rehearsal mark on measure 4.", ["4:Q", "5:A", "101:B", "-1:C"]],
            [{ ...m(101), rehearsal_mark: null }, "Cleared the rehearsal mark on measure 101.", ["5:A", "-1:C"]],
        ];
        for (const [params, summary, after] of steps) {
            const group = await getCurrentUndoGroup(db);
            const got = await agent("edit_measure", { show, ...params });
            expect(got).toMatchObject({ ok: true, summary });
            // Clearing or setting a mark nobody else has warns of nothing
            expect(got.warnings).toBeUndefined();
            expect(await marks()).toEqual(after);
            await expectOneStep(db, before, group);
        }

        // Numbering from m. 4 on and clearing it again; the same mark again adds no step
        const group = await getCurrentUndoGroup(db);
        const numbers = async () =>
            (await readTempo(db)).data.measures
                .slice(0, 6)
                .map((m) => m.number);
        await edit({ ...m(4), number: 40 });
        expect(await numbers()).toEqual([1, 2, 3, 40, 41, 42]);
        await edit({ ...m(40), number: null });
        expect(await numbers()).toEqual([1, 2, 3, 4, 5, 6]);
        expect((await edit({ ...m(5), rehearsal_mark: "A" })).committed).toBe(
            false,
        );
        expect(await getCurrentUndoGroup(db)).toBe(group + 2);
    });
});

describeDbTests("measures sharing a number", (it) => {
    beforeEach(() => resetHistorySteps());

    it("are named by occurrence, and refused without it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await richShow(db);
        const edit = async (params: object) =>
            (await result(db, editMeasureCommand, params)) as object;
        const numbers = async () =>
            (await readTempo(db)).data.measures
                .slice(0, 6)
                .map((m) => m.number);
        // A new movement starts at m. 4
        await edit({ ...m(4), number: 1 });
        expect(await numbers()).toEqual([1, 2, 3, 1, 2, 3]);
        const music = (await agent("get_music", {})) as {
            measures?: { number: number; occurrence?: number }[];
        };
        expect(music.measures!.slice(0, 6).map((m) => m.occurrence)).toEqual([
            1, 1, 1, 2, 2, 2,
        ]);
        expect(
            music.measures!.find((m) => m.number === 101),
        ).not.toHaveProperty("occurrence");

        const before = await dump(db);
        for (const [cmd, params, param] of [
            [editMeasureCommand, { measure: 1, number: null }, "occurrence"],
            [
                editMeasureCommand,
                { measure: 1, occurrence: 99, number: null },
                "occurrence",
            ],
            [
                setHeldCountsCommand,
                { counts: [{ measure: 2, count: 1 }], held: true, seconds: 2 },
                "counts.0.occurrence",
            ],
            [
                insertCountsCommand,
                { at: { measure: 1, count: 2 }, drill: "shift" },
                "at.occurrence",
            ],
            [deleteCountsCommand, { measure: 2, drill: "shift" }, "occurrence"],
        ] as const)
            for (const dry of [true, false])
                expect(
                    await result(db, cmd, params, dry),
                    JSON.stringify(params),
                ).toMatchObject({ ok: false, code: "invalid_params", param });
        expect(await dump(db)).toEqual(before);

        // The second m. 1 is the one numbered by hand
        expect(
            await edit({ measure: 1, occurrence: 2, number: null }),
        ).toMatchObject({ ok: true });
        expect(await numbers()).toEqual([1, 2, 3, 4, 5, 6]);
    });
});

describeDbTests("set_held_counts and set_audio_offset", (it) => {
    beforeEach(() => resetHistorySteps());

    it("makes and times a fermata as Make a hold and the hold length do", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = showOpened("Show").id;
        const before = await dump(db);
        const group = await getCurrentUndoGroup(db);
        const hold = (params: object, dry = false) =>
            run(db, setHeldCountsCommand, params, dry);
        const fermatas = async () => (await agent("get_music", {})).fermatas;
        const counts = [c(4, 2)];
        const params = { counts, held: true, seconds: 2.5 };
        const summary = "Would make 1 count held for 2.5 s.";
        expect((await hold(params, true)).result).toMatchObject({ summary });
        const got = await agent("set_held_counts", { show, ...params });
        expect(got).toMatchObject({ summary: "Made 1 count held for 2.5 s." });
        expect(await fermatas()).toEqual([
            { measure: 4, count: 2, seconds: 2.5 },
        ]);
        expect((await hold(params)).committed).toBe(false);
        const byAgent = await dump(db);
        await expectOneStep(db, before, group);

        // The person's path: toggleHold → writeMarks, then the hold length editor → writeDurations
        const t1 = await readTempo(db);
        const beat = t1.data.measures[3]!.start + 1;
        await writeMarks({ holds: planToggleHold(t1.data.holds, beat).holds });
        const { data } = await readTempo(db);
        const units = unitsOf(data.measures, readMeters(data.measures));
        await writeDurations({
            before: data.durations,
            after: planEditHold(data.durations, beat, 2.5).durations,
            changes: laneChangesOf(data, units),
        });
        expect((await dump(db)).beats).toEqual(byAgent.beats);

        expect((await hold({ counts, held: false })).result).toMatchObject({
            summary: "Made 1 count ordinary again.",
        });
        expect(await fermatas()).toEqual([]);
        const tooFar = await hold({ counts: [c(4, 9)], held: true });
        expect(tooFar.result).toMatchObject({ param: "counts.0.count" });
    });

    it("sets the music offset as Music offset does; refused while playing or in Preview", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = showOpened("Show").id;
        const before = await dump(db);
        const group = await getCurrentUndoGroup(db);
        const offset = (more: object = {}) =>
            agent("set_audio_offset", { show, seconds: -1.25, ...more });
        const dry = await run(
            db,
            setAudioOffsetCommand,
            { seconds: 1.5 },
            true,
        );
        expect(dry.result).toMatchObject({
            summary: "Would set the music offset to 1.5 s.",
        });
        expect(await offset()).toMatchObject({
            summary: "Set the music offset to -1.25 s.",
        });
        expect(await agent("get_music", {})).toMatchObject({
            audio_offset_seconds: -1.25,
        });
        expect(await offset()).toMatchObject({
            summary: expect.stringMatching(/^Nothing changed/),
        });
        const byAgent = await dump(db);
        await expectOneStep(db, before, group);
        await writeAudioOffset(-1.25);
        expect((await dump(db)).tempo_settings).toEqual(byAgent.tempo_settings);

        expect(await offset({ expect_revision: -1 })).toMatchObject({
            code: "stale_revision",
        });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(await offset()).toMatchObject({ code: "playing" });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(await offset()).toMatchObject({ code: "read_only_view" });
        usePreviewModeStore.setState({ isPreview: false });
        // Edit music is in Basic too
        useEditorModeStore.setState({ mode: "basic" });
        expect(await offset({ seconds: 0.75 })).toMatchObject({ ok: true });
    });
});
