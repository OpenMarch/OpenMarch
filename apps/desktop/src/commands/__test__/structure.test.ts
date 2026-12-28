/* eslint-disable max-lines-per-function */
import { afterEach, describe, expect, it as plainIt } from "vitest";
import { eq, gt, or } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { agentResult } from "@/agents/agentResults";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import {
    getCurrentUndoGroup,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import { createItems } from "@/db-functions/items";
import { createTimelinesInTransaction } from "@/db-functions/timelines";
import { createTimelineAssignmentsInTransaction } from "@/db-functions/timelineAssignments";
import {
    createTimelineTransitionsInTransaction,
    updateTimelineTransitionsInTransaction,
} from "@/db-functions/timelineTransitionsInTransaction";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { resizeTimeline } from "@/db-functions/timelineResize";
import { getBeats } from "@/db-functions/beat";
import { getMeasures } from "@/db-functions/measures";
import { deletePagesWithMoves } from "@/db-functions/pageDelete";
import { deletePageFlags } from "@/db-functions/pageFlags";
import { splitTimelineAtBeat } from "@/db-functions/timelineSplitAtBeat";
import {
    mergeMoves,
    splitMarchersIntoNewMove,
} from "@/db-functions/timelineSplitMoves";
import { calculateTimestamps, fromDatabaseBeat } from "@/global/classes/Beat";
import { fromDatabaseMeasures } from "@/global/classes/Measure";
import { FieldProperties } from "@openmarch/core";
import { showRevision } from "@/agents/showRevision";
import { queryClient } from "@/global/queryClient";
import {
    fieldPropertiesKeys,
    fieldPropertiesQueryOptions,
} from "@/hooks/queries/useFieldProperties";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readMeters } from "@/tempo/meters";
import { rampLengths, retime } from "@/tempo/tempoMath";
import { changesFrom, laneTempos, typedChanges } from "@/tempo/tempoShape";
import { laneChangesOf, planSetTempo, unitsOf } from "@/tempo/setTempoPlan";
import { tempoDataOf } from "@/tempo/useTempoData";
import { writeDurations } from "@/tempo/tempoWrites";
import { createCountGrid } from "@/timeline/countGrid";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { pageTimelineIds } from "@/timeline/timelineViewModel";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { deletePagesCommand } from "../pageDeletes";
import { mergeMoveCommand, splitMoveCommand } from "../moveEdits";
import { setTempoCommand } from "../setTempo";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";
import type { AnyCommand } from "../types";

/**
 * Structure edits as an agent calls them (council plan 2026-12-11, Structure and checks), and the
 * same edits as the person's actions make them. The show is `marchersAndPages`: Home and pages 1
 * to 6 of 8 counts each; page 2's box is beats 9 to 17, page 3's 17 to 25.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
});

const agent = (
    db: DbConnection,
    command: AnyCommand,
    params: unknown,
    dryRun = false,
) => runCommand(command, params, { surface: "agent", db, dryRun });

const flagsOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages);

const pageStarting = async (db: DbConnection, start: number) =>
    (await flagsOf(db)).find((f) => f.range?.start === start)!.page.id;

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

/** The pages, the moves (without row ids) and some marchers' positions at every flag */
async function showState(db: DbConnection, marcherIds: number[]) {
    await timelineResolverSettled();
    const flags = await flagsOf(db);
    const pages = flags.map((f) => ({
        id: f.page.id,
        name: f.page.name,
        range: f.range,
    }));
    const moves = (await db.select().from(schema.timeline_assignments).all())
        .map((r) => `${r.marcher_id}:${r.start_beat}-${r.end_beat}`)
        .sort();
    const ends = flags.map((f) => f.range?.end ?? 0);
    const positions = marcherIds.map((id) =>
        ends.map((beat) => positionAt(id, beat)),
    );
    const beats = (
        await db
            .select({
                duration: schema.beats.duration,
                hold: schema.beats.tempo_hold,
                change: schema.beats.tempo_change,
            })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all()
    ).map((b) => `${b.duration.toFixed(6)}:${b.hold ?? 0}:${b.change ?? 0}`);
    return { pages, moves, positions, beats };
}

/**
 * Runs the person's edit, then undoes it and runs the agent's: both make one undo step with the
 * same change report and leave the show the same
 */
async function expectSameEdit(
    db: DbConnection,
    marcherIds: number[],
    person: () => Promise<unknown>,
    byAgent: () => Promise<{ result: { ok: boolean } }>,
) {
    const group = await getCurrentUndoGroup(db);
    await person();
    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    const personReport = await readStepReport(db, "undo", group + 1);
    const personState = await showState(db, marcherIds);
    await performUndo(db);
    await timelineResolverSettled();
    const before = await getCurrentUndoGroup(db);
    const outcome = await byAgent();
    expect(outcome.result.ok, JSON.stringify(outcome.result)).toBe(true);
    expect(isValidResult(outcome.result)).toBe(true);
    expect(await getCurrentUndoGroup(db)).toBe(before + 1);
    expect(await readStepReport(db, "undo", before + 1)).toEqual(personReport);
    expect(await showState(db, marcherIds)).toEqual(personState);
    return outcome;
}

const call = (tool: string, args: unknown) => ({
    callId: "c1",
    tool,
    args,
    client: "Test Agent",
});

/** Calls a tool as an agent over MCP would: typed ids in and out */
const agentOverMcp = () => {
    const show = showOpened("Show");
    const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
    return async (tool: string, args: Record<string, unknown>) =>
        (
            await runAgentCall(
                // Write tools name the show they mean; read tools read the open one
                call(
                    tool,
                    tool === "run_checks" ? args : { show: show.id, ...args },
                ),
                tools,
                new AbortController().signal,
            )
        ).result;
};

/** The stored moves: which are pages' own, and who is in each */
async function movesOf(db: DbConnection) {
    const timelines = await db
        .select({
            id: schema.timelines.id,
            start: schema.timelines.start_beat,
            end: schema.timelines.end_beat,
        })
        .from(schema.timelines)
        .all();
    const boxes = (await flagsOf(db)).flatMap((f) =>
        f.range ? [f.range] : [],
    );
    return { timelines, pageMoves: pageTimelineIds(timelines, boxes) };
}

const pageMoveOver = async (
    db: DbConnection,
    range: { start: number; end: number },
) => {
    const { timelines, pageMoves } = await movesOf(db);
    return timelines.find(
        (t) =>
            pageMoves.has(t.id) &&
            t.start === range.start &&
            t.end === range.end,
    )!.id;
};

/** Every transition of the move over `range` curves (an arc), as the person's path style does */
async function curveMove(
    db: DbConnection,
    range: { start: number; end: number },
) {
    const timelineId = await pageMoveOver(db, range);
    const transitions = await db
        .select({ id: schema.timeline_transitions.id })
        .from(schema.timeline_transitions)
        .where(eq(schema.timeline_transitions.timeline_id, timelineId))
        .all();
    await transactionWithHistory(db, "arc", (tx) =>
        updateTimelineTransitionsInTransaction({
            tx,
            modifiedTransitions: transitions.map((t) => ({
                id: t.id,
                pathStyle: "arc",
                pathParams: { bulge: 0.45 },
            })),
        }),
    );
    await timelineResolverSettled();
}

/** A prop standing at `home`, unlocked; returns its marcher id */
async function propAt(db: DbConnection, home: [number, number]) {
    const firstBeat = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(schema.beats.position)
        .get();
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind: "prop",
                home,
                beatId: firstBeat!.id,
                geometry: { outlineType: "rectangle", width: 2, depth: 1 },
            },
        ],
    });
    await timelineResolverSettled();
    return item!.marcher_id;
}

const lock = async (db: DbConnection, marcherId: number) => {
    await transactionWithHistory(db, "lock", (tx) =>
        tx
            .update(schema.items)
            .set({ locked: true })
            .where(eq(schema.items.marcher_id, marcherId)),
    );
    await timelineResolverSettled();
};

/** Where `marcherId` is at the end of page 2 (count 17) */
const placeOnPage2 = async (
    db: DbConnection,
    marcherId: number,
    [x, y]: [number, number],
) => {
    await moveMarchersInTarget({
        db,
        target: { kind: "point", beat: 17, box: { start: 9, end: 17 } },
        moves: [{ marcherId, x, y }],
    });
    await timelineResolverSettled();
};

/** A move of `marcherId`'s own over `[start, end)`, a layer up, raw (no checks) */
const overlay = (
    db: DbConnection,
    marcherId: number,
    start: number,
    end: number,
    layer: number,
) =>
    transactionWithHistory(db, "overlay", async (tx) => {
        const [t] = await createTimelinesInTransaction({
            tx,
            newTimelines: [{ startBeat: start, endBeat: end }],
        });
        const [made] = await createTimelineTransitionsInTransaction({
            tx,
            newTransitions: [
                {
                    timelineId: t!.id,
                    slotCount: 1,
                    destination: { kind: "individual", points: [[400, 400]] },
                },
            ],
        });
        await createTimelineAssignmentsInTransaction({
            tx,
            newAssignments: [
                {
                    marcherId,
                    transitionId: made!.id,
                    slotIndex: 0,
                    startBeat: start,
                    endBeat: end,
                    layer,
                },
            ],
        });
    });

/** Marchers 1 and 2 split off page 2's move into one of their own; returns both moves */
async function splitOffOnPage2(db: DbConnection, marcherIds = [1, 2]) {
    const pageMove = await pageMoveOver(db, { start: 9, end: 17 });
    const split = await splitMarchersIntoNewMove({
        db,
        timelineId: pageMove,
        marcherIds,
    });
    await timelineResolverSettled();
    return { pageMove, own: split.timeline.id };
}

const MARCHERS = [1, 2, 3];

describeDbTests("delete_pages", (it) => {
    it('"keep" is the person\'s Delete page: same step, same show', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () => deletePageFlags({ db, pageIds: new Set([page2]) }),
            () =>
                agent(db, deletePagesCommand, {
                    pages: [page2],
                    moves: "keep",
                }),
        );
        const flags = await flagsOf(db);
        expect(flags.find((f) => f.page.id === page2)).toBeUndefined();
        // The page after it took its counts
        const grown = flags.find((f) => f.range?.start === 9)!;
        expect(grown.range).toEqual({ start: 9, end: 25 });
        expect(
            agentResult(outcome.result, deletePagesCommand.params),
        ).toMatchObject({
            ok: true,
            summary:
                "Deleted a page; its counts joined the page after it, and motion didn't change.",
            target: { pages: [`pg_${page2}`] },
            changed: {
                removed_pages: [`pg_${page2}`],
                pages: [`pg_${grown.page.id}`],
            },
            step: expect.stringMatching(/^st_/),
        });
    });

    it('"keep" on the last page is the person\'s Delete page; the result says no page took its counts', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page4 = await pageStarting(db, 25);
        const page5 = await pageStarting(db, 33);
        const page6 = await pageStarting(db, 41);
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () => deletePageFlags({ db, pageIds: new Set([page6]) }),
            () =>
                agent(db, deletePagesCommand, {
                    pages: [page6],
                    moves: "keep",
                }),
        );
        expect(
            agentResult(outcome.result, deletePagesCommand.params),
        ).toMatchObject({
            summary:
                "Deleted the last page; no page took its counts, and motion didn't change.",
            changed: { removed_pages: [`pg_${page6}`], pages: [] },
        });
        // Page 5 keeps its own counts
        expect((await flagsOf(db)).at(-1)).toMatchObject({
            page: { id: page5 },
            range: { start: 33, end: 41 },
        });
        await performUndo(db);
        await timelineResolverSettled();
        const summaryOf = async (pages: number[]) => {
            const { result } = await agent(db, deletePagesCommand, {
                pages,
                moves: "keep",
            });
            await performUndo(db);
            await timelineResolverSettled();
            return result.ok ? result.summary : JSON.stringify(result);
        };
        expect(await summaryOf([page5, page6])).toBe(
            "Deleted 2 pages; no page took the counts of the last 2, and motion didn't change.",
        );
        expect(await summaryOf([page4, page6])).toBe(
            "Deleted 2 pages; no page took the counts of the last one, the others' counts joined the pages after them, and motion didn't change.",
        );
        expect(await summaryOf([page4])).toBe(
            "Deleted a page; its counts joined the page after it, and motion didn't change.",
        );
    });

    it('"delete" is the person\'s Delete page and its moves: same step, same show', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page4 = await pageStarting(db, 25);
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () =>
                deletePagesWithMoves({ db, pageIds: new Set([page2, page4]) }),
            () =>
                agent(db, deletePagesCommand, {
                    pages: [page4, page2],
                    moves: "delete",
                }),
        );
        const result = agentResult(outcome.result, deletePagesCommand.params);
        expect(result).toMatchObject({
            ok: true,
            summary: expect.stringMatching(
                /^Deleted 2 pages and their moves\./,
            ),
            changed: { removed_pages: [`pg_${page4}`, `pg_${page2}`] },
        });
        const flags = await flagsOf(db);
        expect(flags.map((f) => f.page.id)).not.toContain(page2);
        expect(flags.map((f) => f.page.id)).not.toContain(page4);
        // The page before each took its counts
        expect(flags.map((f) => f.range)).toEqual([
            null,
            { start: 1, end: 17 },
            { start: 17, end: 33 },
            { start: 33, end: 41 },
            { start: 41, end: 49 },
        ]);
    });

    it('"delete" on every page before the last leaves the show ending where it did', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const lastId = await pageStarting(db, 41);
        const others = (await flagsOf(db))
            .map((f) => f.page.id)
            .filter((id) => id !== 0 && id !== lastId);
        await expectSameEdit(
            db,
            MARCHERS,
            () => deletePagesWithMoves({ db, pageIds: new Set(others) }),
            () =>
                agent(db, deletePagesCommand, {
                    pages: others,
                    moves: "delete",
                }),
        );
        expect((await flagsOf(db)).map((f) => f.range)).toEqual([
            null,
            { start: 1, end: 49 },
        ]);
    });

    it("refuses Home, unknown pages and bare numbers, writing nothing; a dry run writes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const home = (await flagsOf(db))[0]!.page.id;
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        expect(
            await call("delete_pages", {
                pages: [`pg_${page2}`, `pg_${home}`],
                moves: "keep",
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "pages",
            ids: [`pg_${home}`],
        });
        expect(
            await call("delete_pages", {
                pages: [`pg_${page2}`, "pg_9999"],
                moves: "delete",
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "pages",
            ids: ["pg_9999"],
        });
        expect(
            await call("delete_pages", { pages: [page2], moves: "keep" }),
        ).toMatchObject({ ok: false, code: "invalid_params" });
        const before = await showState(db, MARCHERS);
        expect(
            (
                await agent(
                    db,
                    deletePagesCommand,
                    { pages: [page2], moves: "keep" },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, summary: "Would delete a page." });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await showState(db, MARCHERS)).toEqual(before);
    });
});

describeDbTests("split_move and merge_move_into_page", (it) => {
    it("split_move is the person's Split at playhead: same step, same show", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const move = await pageMoveOver(db, { start: 9, end: 17 });
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () => splitTimelineAtBeat({ db, timelineId: move, beat: 13 }),
            () =>
                agent(db, splitMoveCommand, {
                    performer: 1,
                    at: { page: page2, count: 4 },
                }),
        );
        expect(
            agentResult(outcome.result, splitMoveCommand.params),
        ).toMatchObject({
            ok: true,
            summary: "Split the move in two.",
            target: { page: `pg_${page2}`, count: 4, beat: 13 },
            changed: { marchers: expect.arrayContaining(["m_1", "m_2"]) },
        });
        const ranges = (await movesOf(db)).timelines
            .filter((t) => t.start >= 9 && t.end <= 17)
            .map((t) => [t.start, t.end]);
        expect(ranges).toEqual(
            expect.arrayContaining([
                [9, 13],
                [13, 17],
            ]),
        );
    });

    it("merge_move_into_page is the person's Merge into page: same step, same show", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const pageMove = await pageMoveOver(db, { start: 9, end: 17 });
        // Marchers 1 and 2 get a move of their own over page 2
        const split = await splitMarchersIntoNewMove({
            db,
            timelineId: pageMove,
            marcherIds: [1, 2],
        });
        await timelineResolverSettled();
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () =>
                mergeMoves({
                    db,
                    sourceId: split.timeline.id,
                    targetId: pageMove,
                }),
            () =>
                agent(db, mergeMoveCommand, {
                    performer: 2,
                    at: { page: page2, count: 5 },
                }),
        );
        expect(
            agentResult(outcome.result, mergeMoveCommand.params),
        ).toMatchObject({
            ok: true,
            summary: "Merged the move into the page.",
            target: { page: `pg_${page2}`, start_beat: 9, end_beat: 17 },
            changed: { marchers: ["m_1", "m_2"] },
            step: expect.stringMatching(/^st_/),
        });
    });

    it("refuses Basic, unknown performers and pages, counts outside the page, and no or a page's own move", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const page2 = await pageStarting(db, 9);
        const home = (await flagsOf(db))[0]!.page.id;
        const group = await getCurrentUndoGroup(db);
        const at = { page: `pg_${page2}`, count: 4 };
        expect(
            await call("split_move", { performer: "m_9999", at }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performer",
            ids: ["m_9999"],
        });
        expect(
            await call("split_move", {
                performer: "m_1",
                at: { page: "pg_9999", count: 4 },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "at.page",
            ids: ["pg_9999"],
        });
        expect(
            await call("split_move", {
                performer: "m_1",
                at: { page: `pg_${home}`, count: 1 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.page",
        });
        expect(
            await call("split_move", {
                performer: "m_1",
                at: { page: `pg_${page2}`, count: 9 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.count",
        });
        // Its last count is the move's end: nothing to split there
        expect(
            await call("split_move", {
                performer: "m_1",
                at: { page: `pg_${page2}`, count: 8 },
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performer",
        });
        // A page's own move isn't merged into a page
        expect(
            await call("merge_move_into_page", { performer: "m_1", at }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performer",
            reason: "That performer has no move covering that count.",
        });
        expect(await call("split_move", { performer: 1, at })).toMatchObject({
            ok: false,
            code: "invalid_params",
        });
        expect(
            await call("merge_move_into_page", {
                performer: "m_1",
                at: { page: page2, count: 4 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.page",
        });
        useEditorModeStore.setState({ mode: "basic" });
        expect(
            await call("split_move", { performer: "m_1", at }),
        ).toMatchObject({ ok: false, code: "expert_only" });
        expect(
            await call("merge_move_into_page", { performer: "m_1", at }),
        ).toMatchObject({ ok: false, code: "expert_only" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("merge_move_into_page fits a move with other counts, as the person's Merge into page does", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const { pageMove, own } = await splitOffOnPage2(db);
        await resizeTimeline({ db, timelineId: own, start: 10, end: 17 });
        await timelineResolverSettled();
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () => mergeMoves({ db, sourceId: own, targetId: pageMove }),
            () =>
                agent(db, mergeMoveCommand, {
                    performer: 1,
                    at: { page: page2, count: 3 },
                }),
        );
        expect(
            agentResult(outcome.result, mergeMoveCommand.params),
        ).toMatchObject({
            summary:
                "Merged the move into the page, fitted to the page's counts.",
            target: { page: `pg_${page2}`, start_beat: 9, end_beat: 17 },
            changed: { marchers: ["m_1", "m_2"] },
        });
    });

    it("split_move warns about the performers whose motion changed around the split, by id", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        await curveMove(db, { start: 9, end: 17 });
        const dry = await runCommand(
            splitMoveCommand,
            {
                performer: 1,
                at: { page: await pageStarting(db, 9), count: 4 },
            },
            { surface: "agent", db, dryRun: true },
        );
        const call = agentOverMcp();
        const result = (await call("split_move", {
            performer: "m_1",
            at: { page: `pg_${await pageStarting(db, 9)}`, count: 4 },
        })) as {
            ok: boolean;
            changed: { marchers: string[] };
            warnings: { code: string; message: string; ids: string[] }[];
        };
        expect(result.ok, JSON.stringify(result)).toBe(true);
        expect(result.warnings).toHaveLength(1);
        const [warning] = result.warnings;
        expect(warning).toMatchObject({ code: "motion_changed" });
        expect(warning!.ids.length).toBeGreaterThan(0);
        for (const id of warning!.ids) {
            expect(id).toMatch(/^m_\d+$/);
            expect(result.changed.marchers).toContain(id);
        }
        // The dry run says so too
        expect(dry.result).toMatchObject({
            ok: true,
            dryRun: true,
            warnings: [{ code: "motion_changed", message: warning!.message }],
        });
        expect(warning!.message).toBe(
            warning!.ids.length === 1
                ? "1 performer's motion changed around the split count."
                : `${warning!.ids.length} performers' motion changed around the split count.`,
        );
    });

    it("split_move refuses when a locked prop's curve would change, rolling the split back", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const prop = await propAt(db, [300, 300]);
        await placeOnPage2(db, prop, [600, 500]);
        await curveMove(db, { start: 9, end: 17 });
        await lock(db, prop);
        const call = agentOverMcp();
        const group = await getCurrentUndoGroup(db);
        const before = await showState(db, [...MARCHERS, prop]);
        // Only the split finds it, so the dry run has to try one
        const dry = await runCommand(
            splitMoveCommand,
            {
                performer: 1,
                at: { page: await pageStarting(db, 9), count: 4 },
            },
            { surface: "agent", db, dryRun: true },
        );
        expect(dry.result).toMatchObject({
            ok: false,
            code: "locked",
            param: "performer",
            ids: [prop],
        });
        expect(await showState(db, [...MARCHERS, prop])).toEqual(before);
        expect(
            await call("split_move", {
                performer: "m_1",
                at: { page: `pg_${await pageStarting(db, 9)}`, count: 4 },
            }),
        ).toMatchObject({
            ok: false,
            code: "locked",
            param: "performer",
            ids: [`m_${prop}`],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await showState(db, [...MARCHERS, prop])).toEqual(before);
    });

    it("merge_move_into_page refuses a fit that would retime a locked prop", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const prop = await propAt(db, [300, 300]);
        await placeOnPage2(db, prop, [600, 500]);
        const { own } = await splitOffOnPage2(db, [1, prop]);
        await resizeTimeline({ db, timelineId: own, start: 10, end: 17 });
        await lock(db, prop);
        const call = agentOverMcp();
        const group = await getCurrentUndoGroup(db);
        expect(
            await call("merge_move_into_page", {
                performer: "m_1",
                at: { page: `pg_${await pageStarting(db, 9)}`, count: 3 },
            }),
        ).toMatchObject({
            ok: false,
            code: "locked",
            param: "performer",
            ids: [`m_${prop}`],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("both wait while the person has a move isolated", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        await splitOffOnPage2(db);
        const call = agentOverMcp();
        const at = { page: `pg_${await pageStarting(db, 9)}`, count: 4 };
        useTimelineSelectionStore.setState({
            isolation: {
                timelineId: 1,
                start: 9,
                end: 17,
                restore: { startBeat: 0, playheadBeat: 0 },
            },
        });
        const group = await getCurrentUndoGroup(db);
        for (const tool of ["split_move", "merge_move_into_page"])
            expect(await call(tool, { performer: "m_1", at })).toMatchObject({
                ok: false,
                code: "edit_refused",
                param: "at",
            });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refuse a performer with two moves at that count, and a merge with a performer in both moves, by id", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const page2 = `pg_${await pageStarting(db, 9)}`;
        // Marcher 3 has two moves of its own over count 4 of page 2 (beat 13)
        await overlay(db, 3, 11, 15, 2);
        await overlay(db, 3, 12, 16, 3);
        // Marchers 1 and 2 split off; marcher 1 is in the page's move too, a layer up
        const { pageMove } = await splitOffOnPage2(db);
        await transactionWithHistory(db, "stack", async (tx) => {
            const [t] = await tx
                .insert(schema.timeline_transitions)
                .values({
                    timeline_id: pageMove,
                    slot_count: 1,
                    start_beat: 9,
                    end_beat: 17,
                })
                .returning();
            await tx.insert(schema.timeline_slot_destinations).values({
                transition_id: t!.id,
                slot_index: 0,
                x: 0,
                y: 0,
            });
            await tx.insert(schema.timeline_assignments).values({
                marcher_id: 1,
                transition_id: t!.id,
                slot_index: 0,
                start_beat: 9,
                end_beat: 17,
                layer: 5,
            });
        });
        await timelineResolverSettled();
        const group = await getCurrentUndoGroup(db);
        const several = {
            ok: false,
            code: "edit_refused",
            param: "performer",
            reason: "That performer has more than one move at that count. Name a count where only one of its moves runs.",
        };
        const at = { page: page2, count: 4 };
        expect(
            await call("split_move", { performer: "m_3", at }),
        ).toMatchObject(several);
        expect(
            await call("merge_move_into_page", { performer: "m_3", at }),
        ).toMatchObject(several);
        expect(
            await call("merge_move_into_page", {
                performer: "m_2",
                at: { page: page2, count: 5 },
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performer",
            ids: ["m_1"],
            reason: "A performer is in both the move and the page's move; take them out of one first.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refuses with stale_revision when the show changed before the write took the lock", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        // The call arrived, then the person renamed a marcher before the split could write
        const revisionAtStart = showRevision();
        await transactionWithHistory(db, "rename", (tx) =>
            tx
                .update(schema.marchers)
                .set({ name: "Moved on" })
                .where(eq(schema.marchers.id, 3)),
        );
        expect(showRevision()).not.toBe(revisionAtStart);
        await timelineResolverSettled();
        const group = await getCurrentUndoGroup(db);
        const before = await movesOf(db);
        const result = await splitMoveCommand.run(
            { performer: 1, at: { page: page2, count: 4 } },
            {
                db,
                surface: "agent",
                dryRun: false,
                committed: () => false,
                revisionAtStart,
            },
        );
        expect(result).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await movesOf(db)).toEqual(before);
    });
});

/**
 * The tempo band's Set tempo over `[from, to)`, over the show as the band reads it: the timing
 * objects (`useTimingObjects`), the beat flags (`tempoMarksQuery`) and the lanes (`useTempoData`,
 * with the band's axis end, the last stored count), committed as the band's commit runs it
 */
async function personSetTempo(
    db: DbConnection,
    {
        from,
        to,
        bpmFrom,
        bpmTo,
    }: { from: number; to: number; bpmFrom: number; bpmTo: number },
) {
    const beats = calculateTimestamps(
        (await getBeats({ db })).map((beat, i) => fromDatabaseBeat(beat, i)),
    );
    const measures = fromDatabaseMeasures({
        databaseMeasures: await getMeasures({ db }),
        allBeats: beats,
        measurementNumberOffset: 1,
    });
    const marks = await db
        .select({
            id: schema.beats.id,
            hold: schema.beats.tempo_hold,
            change: schema.beats.tempo_change,
        })
        .from(schema.beats)
        .where(
            or(
                eq(schema.beats.tempo_hold, 1),
                eq(schema.beats.tempo_change, 1),
            ),
        );
    const data = tempoDataOf({
        beats,
        measures,
        countGrid: createCountGrid({
            beats,
            measureStarts: measures.map((m) => m.startBeat.index),
        }),
        marks,
        beatCount: beats.length - 1,
        audioOffset: 0,
    });
    const units = unitsOf(data.measures, readMeters(data.measures));
    const plan = planSetTempo({
        durations: data.durations,
        holds: data.holds,
        units,
        changes: laneChangesOf(data, units),
        from,
        to,
        bpmFrom,
        bpmTo,
    });
    // `commitEdit`
    await writeDurations({
        before: data.durations,
        after: plan.durations,
        changes: plan.changes,
    });
}

/**
 * Stored counts end where the last page does (count 48, its box 41 to 49), as in a show whose
 * counts were never stretched past it
 */
async function countsEndAtLastPage(db: DbConnection) {
    await transactionWithHistory(db, "trim counts", async (tx) => {
        await tx
            .delete(schema.measures)
            .where(gt(schema.measures.start_beat, 48));
        await tx.delete(schema.beats).where(gt(schema.beats.position, 48));
    });
    expect(await countOfBeats(db)).toBe(49);
    expect((await flagsOf(db)).at(-1)!.range).toEqual({ start: 41, end: 49 });
}

const countOfBeats = async (db: DbConnection) =>
    (await db.select({ id: schema.beats.id }).from(schema.beats).all()).length;

/** Every stored count's length, in order */
const durationsOf = async (db: DbConnection) =>
    (
        await db
            .select({ duration: schema.beats.duration })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all()
    ).map((b) => b.duration);

describeDbTests("set_tempo", (it) => {
    it("is the tempo band's Set tempo: same step, same counts and points", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        const person = () =>
            personSetTempo(db, { from: 9, to: 25, bpmFrom: 90, bpmTo: 140 });
        const outcome = await expectSameEdit(db, MARCHERS, person, () =>
            agent(db, setTempoCommand, {
                range: { first_page: page2, last_page: page3 },
                bpm: 90,
                to_bpm: 140,
            }),
        );
        expect(
            agentResult(outcome.result, setTempoCommand.params),
        ).toMatchObject({
            ok: true,
            summary: "Set 16 counts to change from 90 to 140 BPM.",
            target: { start_beat: 9, end_beat: 25 },
            changed: { pages: [`pg_${page2}`, `pg_${page3}`] },
        });
        // Counts outside the range keep their lengths
        const durations = (
            await db
                .select({ duration: schema.beats.duration })
                .from(schema.beats)
                .orderBy(schema.beats.position)
                .all()
        ).map((b) => b.duration);
        expect(durations[9]).toBeCloseTo(60 / 90, 6);
        expect(durations[24]).toBeGreaterThan(60 / 140 - 1e-6);
    });

    it("a steady tempo already set changes nothing and adds no step; refusals name the part at fault", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const page2 = `pg_${await pageStarting(db, 9)}`;
        const home = `pg_${(await flagsOf(db))[0]!.page.id}`;
        const set = {
            range: { first_page: page2, last_page: page2 },
            bpm: 100,
        };
        expect(await call("set_tempo", set)).toMatchObject({ ok: true });
        const group = await getCurrentUndoGroup(db);
        expect(await call("set_tempo", set)).toMatchObject({
            ok: true,
            summary: "The range already plays at that tempo; nothing changed.",
            changed: { pages: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(
            await call("set_tempo", {
                range: { first_page: page2, last_page: "pg_9999" },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "range.last_page",
            ids: ["pg_9999"],
        });
        expect(
            await call("set_tempo", {
                range: { first_page: home, last_page: page2 },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.first_page",
        });
        const page4 = `pg_${await pageStarting(db, 25)}`;
        expect(
            await call("set_tempo", {
                range: { first_page: page4, last_page: page2 },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.last_page",
        });
        expect(
            await call("set_tempo", {
                range: { first_measure: 999, last_measure: 999 },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.first_measure",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("on the last page, when the stored counts end with it, is the band's edit and adds no count", async ({
        db,
        marchersAndPages: _,
    }) => {
        await countsEndAtLastPage(db);
        await startTimelineResolver(db);
        const page6 = await pageStarting(db, 41);
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () =>
                personSetTempo(db, {
                    from: 41,
                    to: 49,
                    bpmFrom: 90,
                    bpmTo: 90,
                }),
            () =>
                agent(db, setTempoCommand, {
                    range: { first_page: page6, last_page: page6 },
                    bpm: 90,
                }),
        );
        expect(
            agentResult(outcome.result, setTempoCommand.params),
        ).toMatchObject({
            summary: "Set 8 counts to 90 BPM.",
            target: { start_beat: 41, end_beat: 49 },
            changed: { pages: [`pg_${page6}`] },
        });
        expect(await countOfBeats(db)).toBe(49);
        const durations = await durationsOf(db);
        expect(durations.slice(41)).toEqual(Array(8).fill(60 / 90));
    });

    it("the whole show at the tempo it already plays changes nothing, adds no count and no step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await countsEndAtLastPage(db);
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const group = await getCurrentUndoGroup(db);
        const before = await showState(db, MARCHERS);
        expect(
            await call("set_tempo", {
                range: {
                    first_page: `pg_${await pageStarting(db, 1)}`,
                    last_page: `pg_${await pageStarting(db, 41)}`,
                },
                bpm: 120,
            }),
        ).toMatchObject({
            ok: true,
            summary: "The range already plays at that tempo; nothing changed.",
            changed: { pages: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await countOfBeats(db)).toBe(49);
        expect(await showState(db, MARCHERS)).toEqual(before);
    });

    it("by measures is the band's edit over those measures' counts, and the measures are the show's own", async ({
        db,
        marchersAndPages: _,
    }) => {
        await countsEndAtLastPage(db);
        await startTimelineResolver(db);
        const call = agentOverMcp();
        // 4/4 from count 1: measure 3 is counts 9 to 12, measure 4 is 13 to 16
        const outcome = await expectSameEdit(
            db,
            MARCHERS,
            () =>
                personSetTempo(db, {
                    from: 9,
                    to: 17,
                    bpmFrom: 100,
                    bpmTo: 150,
                }),
            () =>
                agent(db, setTempoCommand, {
                    range: { first_measure: 3, last_measure: 4 },
                    bpm: 100,
                    to_bpm: 150,
                }),
        );
        expect(
            agentResult(outcome.result, setTempoCommand.params),
        ).toMatchObject({
            summary: "Set 8 counts to change from 100 to 150 BPM.",
            target: { start_beat: 9, end_beat: 17 },
        });
        // The 48 counts are 12 measures: no measure after them
        const group = await getCurrentUndoGroup(db);
        expect(
            await call("set_tempo", {
                range: { first_measure: 12, last_measure: 12 },
                bpm: 100,
            }),
        ).toMatchObject({ ok: true });
        await performUndo(db);
        await timelineResolverSettled();
        for (const range of [
            { first_measure: 13, last_measure: 13 },
            { first_measure: 0, last_measure: 1 },
        ])
            expect(await call("set_tempo", { range, bpm: 100 })).toMatchObject({
                ok: false,
                code: "invalid_params",
                param: "range.first_measure",
                expected: "a measure number, 1 to 12",
            });
        expect(
            await call("set_tempo", {
                range: { first_measure: 4, last_measure: 3 },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.last_measure",
            expected: "first_measure or a later measure number, 1 to 12",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await countOfBeats(db)).toBe(49);
    });

    it("refuses pages given as bare numbers, naming the parameter", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        expect(
            await call("set_tempo", {
                range: { first_page: page2, last_page: `pg_${page2}` },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.first_page",
        });
        expect(
            await call("set_tempo", {
                range: { first_page: `pg_${page2}`, last_page: page2 },
                bpm: 100,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "range.last_page",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("held counts (fermatas) keep their length, as in the band's edit", async ({
        db,
        marchersAndPages: _,
    }) => {
        // Count 12, in page 2, is held twice as long
        await transactionWithHistory(db, "hold", (tx) =>
            tx
                .update(schema.beats)
                .set({ tempo_hold: 1, duration: 1 })
                .where(eq(schema.beats.position, 12)),
        );
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await expectSameEdit(
            db,
            MARCHERS,
            () =>
                personSetTempo(db, {
                    from: 9,
                    to: 17,
                    bpmFrom: 60,
                    bpmTo: 60,
                }),
            () =>
                agent(db, setTempoCommand, {
                    range: { first_page: page2, last_page: page2 },
                    bpm: 60,
                }),
        );
        const durations = await durationsOf(db);
        expect(durations[12]).toBe(1);
        for (const count of [9, 10, 11, 13, 14, 15, 16])
            expect(durations[count]).toBeCloseTo(1, 6);
        expect(durations[8]).toBe(0.5);
        expect(durations[17]).toBe(0.5);
    });
});

describe("planSetTempo", () => {
    plainIt("is the band's arithmetic as it was before it moved out", () => {
        const durations = [0, 0.5, 0.5, 0.5, 0.5, 0.6, 0.6, 0.6, 0.6, 0.5];
        const units = [2, 2, 2, 2, 2, 3, 3, 2, 2, 2];
        const holds = new Set([6]);
        const data = { durations, holds, changes: new Set<number>() };
        // What TempoBand computed inline before (setTempo, the lane's points)
        const changes = changesFrom(
            laneTempos(durations, units, holds, durations.length),
        );
        expect(laneChangesOf(data, units)).toEqual(changes);
        const stored = new Set([3, 7]);
        expect(laneChangesOf({ ...data, changes: stored }, units)).toBe(stored);
        for (const [from, to, a, b] of [
            [2, 8, 120, 120],
            [1, 9, 80, 160],
            [5, 7, 200, 60],
        ] as const) {
            const before = retime(
                durations,
                from,
                to,
                rampLengths(to - from, a, b).map(
                    (l, i) => (l * (units[from + i] ?? 2)) / 2,
                ),
                { fixed: holds },
            );
            expect(
                planSetTempo({
                    durations,
                    holds,
                    units,
                    changes: stored,
                    from,
                    to,
                    bpmFrom: a,
                    bpmTo: b,
                }),
            ).toEqual({
                ...before,
                changes: typedChanges(stored, from, to, durations.length),
            });
        }
    });

    plainIt("unitsOf reads each measure's grouping by spec beat", () => {
        expect(
            unitsOf(
                [{ start: 1 }, { start: 3 }],
                [{ units: [2, 2] }, { units: [2, 2, 3] }],
            ),
        ).toEqual([undefined, 2, 2, 2, 2, 3]);
    });
});

describeDbTests("run_checks", (it) => {
    it("reports collisions per page with performer ids, and refuses unknown pages", async ({
        db,
        marchersAndPages: _,
    }) => {
        // Marcher 2 starts on marcher 1's spot
        const one = await db
            .select()
            .from(schema.marchers)
            .where(eq(schema.marchers.id, 1))
            .get();
        await db
            .update(schema.marchers)
            .set({ home_x: one!.home_x, home_y: one!.home_y })
            .where(eq(schema.marchers.id, 2));
        await startTimelineResolver(db);
        const call = agentOverMcp();
        const all = (await call("run_checks", {})) as {
            ok: boolean;
            summary: string;
            pages: {
                page_id: string;
                collisions: { performers: string[] }[];
            }[];
        };
        expect(all.ok, JSON.stringify(all)).toBe(true);
        const flags = await flagsOf(db);
        // Every page, Home (the starting positions) included
        expect(all.pages.map((p) => p.page_id)).toEqual(
            flags.map((f) => `pg_${f.page.id}`),
        );
        expect(all.pages[0]!.collisions).toEqual([
            expect.objectContaining({ performers: ["m_1", "m_2"] }),
        ]);
        expect(all.summary).toMatch(/^Checked 7 pages: [1-9]\d* collisions?, /);
        const page2 = `pg_${await pageStarting(db, 9)}`;
        const onPage2 = (await call("run_checks", {
            pages: [page2],
            checks: ["collisions"],
        })) as { pages: { page_id: string; big_steps: unknown[] }[] };
        expect(onPage2.pages).toHaveLength(1);
        expect(onPage2.pages[0]).toMatchObject({
            page_id: page2,
            big_steps: [],
        });
        expect(
            await call("run_checks", { pages: [page2, "pg_9999"] }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "pages",
            ids: ["pg_9999"],
        });
        expect(await call("run_checks", { pages: [2] })).toMatchObject({
            ok: false,
            code: "invalid_params",
        });
    });

    it("reports big steps per page with performer ids and the limit, and leaves props out of both checks", async ({
        db,
        marchersAndPages: _,
    }) => {
        const one = (await db
            .select()
            .from(schema.marchers)
            .where(eq(schema.marchers.id, 1))
            .get())!;
        // A prop on marcher 1's starting spot, and both run far on page 2
        const prop = await propAt(db, [one.home_x, one.home_y]);
        await startTimelineResolver(db);
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const far: [number, number] = [
            one.home_x + 64 * field.pixelsPerStep,
            one.home_y,
        ];
        await placeOnPage2(db, 1, far);
        await placeOnPage2(db, prop, far);
        // The show's own moves take 120-inch steps; marcher 1's run takes more
        const limit = 150;
        queryClient.setQueryData(
            fieldPropertiesKeys.detail(),
            new FieldProperties({
                ...JSON.parse(JSON.stringify(field)),
                stepSizeWarningThresholdInches: limit,
            }),
        );
        try {
            const call = agentOverMcp();
            const result = (await call("run_checks", {})) as {
                ok: boolean;
                summary: string;
                step_size_limit_inches: number | null;
                pages: {
                    page_id: string;
                    collisions: { performers: string[] }[];
                    big_steps: {
                        performer: string;
                        steps_per_five_yards: number;
                        inches_per_step: number;
                    }[];
                }[];
            };
            expect(result.ok, JSON.stringify(result)).toBe(true);
            expect(result.step_size_limit_inches).toBe(limit);
            // Home, page 1, then page 2
            const onPage2 = result.pages[2]!;
            expect(onPage2.page_id).toBe(`pg_${await pageStarting(db, 9)}`);
            expect(onPage2.big_steps).toEqual([
                expect.objectContaining({ performer: "m_1" }),
            ]);
            expect(onPage2.big_steps[0]!.inches_per_step).toBeGreaterThan(
                limit,
            );
            const all = result.pages.flatMap((p) => [
                ...p.big_steps.map((b) => b.performer),
                ...p.collisions.flatMap((c) => c.performers),
            ]);
            expect(all).not.toContain(`m_${prop}`);
            const steps = result.pages.reduce(
                (n, p) => n + p.big_steps.length,
                0,
            );
            const collisions = result.pages.reduce(
                (n, p) => n + p.collisions.length,
                0,
            );
            expect(steps).toBeGreaterThan(0);
            expect(result.summary).toContain(
                steps === 1 ? "1 big step" : `${steps} big steps`,
            );
            expect(result.summary).toMatch(
                new RegExp(`^Checked 7 pages: ${collisions} collisions?, `),
            );
        } finally {
            queryClient.removeQueries({ queryKey: fieldPropertiesKeys.all });
        }
    });
});
