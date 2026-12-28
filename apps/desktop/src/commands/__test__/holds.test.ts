/* eslint-disable max-lines-per-function */
import { afterEach, expect } from "vitest";
import { and, eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { agentResult } from "@/agents/agentResults";
import { allAgentTools } from "@/agents/agentTools";
import {
    currentContextSnapshot,
    issueContextToken,
} from "@/agents/contextToken";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { showRevision } from "@/agents/showRevision";
import { readBasicRows } from "@/db-functions/basicRows";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { createItems } from "@/db-functions/items";
import { setLocked } from "@/db-functions/lockedItems";
import { readHeldMarks } from "@/db-functions/timelineHeldMarks";
import { setHoldEdge, splitHoldAt } from "@/db-functions/timelineHoldExtent";
import { setHoldStyle } from "@/db-functions/timelineHoldStyle";
import { createTimelineShapesInTransaction } from "@/db-functions/timelineShapes";
import {
    setTimelineTransitionDestinationInTransaction,
    updateTimelineTransitionsInTransaction,
} from "@/db-functions/timelineTransitions";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useBasicLocksStore } from "@/timeline/basicLocks";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { holdOverWindowOn } from "@/timeline/timelineExpertHolds";
import { holdFromPreviousOn } from "@/timeline/timelineHoldFromPrevious";
import { setAsShownOn } from "@/timeline/timelineSetAsShown";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { unsetHere, unsetHereAndFollowing } from "@/timeline/timelineUnset";
import {
    defineAsShownCommand,
    setHoldCommand,
    setHoldEndCommand,
    setHoldStyleCommand,
    splitHoldCommand,
    unsetKeyframesCommand,
} from "../holds";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";
import type { CommandContext } from "../types";

/**
 * Holds as an agent calls them (fork #1600 phase 2), and the same edits as the person's actions
 * make them. The show is `marchersAndPages`: Home and pages 1 to 6 of 8 counts each; page 2's box
 * is beats 9 to 17, page 3's 17 to 25.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    useBasicLocksStore.getState().set(null, []);
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
});

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

const pageStarting = async (db: DbConnection, start: number) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === start,
    )!.page.id;

const homeOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages)[0]!.page.id;

const agent = (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
    dryRun = false,
) => runCommand(command, params, { surface: "agent", db, dryRun });

const PAGE2 = { start: 9, end: 17 };

/**
 * What the show's timeline holds, without row ids: each move's marcher and beats, every Held mark
 * and some marchers' positions at every page flag
 */
async function timelineState(db: DbConnection, marcherIds: number[]) {
    await timelineResolverSettled();
    const rows = await db.select().from(schema.timeline_assignments).all();
    const moves = rows
        .map((r) => `${r.marcher_id}:${r.start_beat}-${r.end_beat}`)
        .sort();
    const marks = (await readHeldMarks(db))
        .map((m) => `${m.marcherId}:${m.start}-${m.end}:${m.style ?? ""}`)
        .sort();
    const positions = marcherIds.map((id) =>
        [0, 9, 17, 25, 33].map((beat) => positionAt(id, beat)),
    );
    return { moves, marks, positions };
}

/**
 * Runs the person's edit, then undoes it and runs the agent's: both make one undo step with the
 * same change report and leave the timeline the same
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
    const personState = await timelineState(db, marcherIds);
    await performUndo(db);
    await timelineResolverSettled();
    const before = await getCurrentUndoGroup(db);
    const outcome = await byAgent();
    expect(outcome.result.ok, JSON.stringify(outcome.result)).toBe(true);
    expect(isValidResult(outcome.result)).toBe(true);
    expect(await getCurrentUndoGroup(db)).toBe(before + 1);
    expect(await readStepReport(db, "undo", before + 1)).toEqual(personReport);
    expect(await timelineState(db, marcherIds)).toEqual(personState);
}

describeDbTests("hold commands", (it) => {
    it("set_hold on a page holds each marcher through it, as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, setHoldCommand, {
            performers: [1, 2],
            when: { page: page2 },
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page: page2, start_beat: 9, end_beat: 17 },
            changed: { marchers: [1, 2] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        expect(positionAt(1, 17)).toEqual(positionAt(1, 9));
        expect(positionAt(2, 13)).toEqual(positionAt(2, 9));
        // What the agent sees: typed ids
        expect(
            agentResult(outcome.result, setHoldCommand.params),
        ).toMatchObject({
            target: { page: `pg_${page2}` },
            changed: { marchers: ["m_1", "m_2"] },
        });

        // Again: nothing to do, and the warning says they're already held
        const again = await agent(db, setHoldCommand, {
            performers: [1],
            when: { page: page2 },
        });
        expect(again.result).toMatchObject({
            ok: true,
            changed: { marchers: [] },
            warnings: [{ code: "already_held", ids: [1] }],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    });

    it("set_hold over pages 2 and 3 with a style is one hold and one step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, setHoldCommand, {
            performers: [3],
            when: { pages: [page3, page2] },
            style: "mark_time",
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { pages: [page2, page3] },
            changed: { marchers: [3] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const marks = (await readHeldMarks(db)).filter(
            (m) => m.marcherId === 3,
        );
        expect(marks).toHaveLength(1);
        expect(marks[0]).toMatchObject({ end: 25, style: "markTime" });
        await timelineResolverSettled();
        expect(positionAt(3, 25)).toEqual(positionAt(3, 9));

        // The style alone, on a hold they're in, without holding anyone new
        const styled = await agent(db, setHoldStyleCommand, {
            performers: [3, 4],
            when: { page: page3, count: 2 },
            style: "stand",
        });
        expect(styled.result).toMatchObject({
            ok: true,
            target: { page: page3, end_beat: 19 },
            changed: { marchers: [3] },
            warnings: [{ code: "not_held", ids: [4] }],
        });
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 3)!.style,
        ).toBe("stand");
    });

    it("set_hold on counts is Expert's hold over the window, refused in Basic", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const when = { page: page2, counts: { from: 5, to: 8 } };
        useEditorModeStore.setState({ mode: "basic" });
        const group = await getCurrentUndoGroup(db);
        expect(
            (await agent(db, setHoldCommand, { performers: [1], when })).result,
        ).toMatchObject({ ok: false, code: "expert_only" });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        useEditorModeStore.setState({ mode: "expert" });
        const outcome = await agent(db, setHoldCommand, {
            performers: [1],
            when,
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 13, end_beat: 17 },
            changed: { marchers: [1] },
        });
        await timelineResolverSettled();
        // Still from count 4 (beat 13) to the end of the page
        expect(positionAt(1, 17)).toEqual(positionAt(1, 13));
    });

    it("unset_keyframes takes a page's spot away; define_as_shown gives it back", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3End = positionAt(5, 25);
        const outcome = await agent(db, unsetKeyframesCommand, {
            performers: [5],
            when: { page: page2 },
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page: page2, end_beat: 17 },
            changed: { marchers: [5] },
        });
        await timelineResolverSettled();
        // Page 2 follows page 1's spot; page 3 kept where it was
        expect(positionAt(5, 17)).toEqual(positionAt(5, 9));
        expect(positionAt(5, 25)).toEqual(page3End);

        // Nothing left to unset there
        expect(
            (
                await agent(db, unsetKeyframesCommand, {
                    performers: [5],
                    when: { page: page2 },
                })
            ).result,
        ).toMatchObject({
            ok: true,
            changed: { marchers: [] },
            warnings: [{ code: "no_keyframe", ids: [5] }],
        });

        // A dry run names who would change and writes nothing
        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(
                    db,
                    defineAsShownCommand,
                    { performers: [5, 6], when: { page: page2 } },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, dryRun: true, changed: { marchers: [5] } });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        const defined = await agent(db, defineAsShownCommand, {
            performers: [5, 6],
            when: { page: page2 },
        });
        expect(defined.result).toMatchObject({
            ok: true,
            changed: { marchers: [5] },
            warnings: [{ code: "already_defined", ids: [6] }],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    });

    it("refuses Home, unknown pages and marchers, and counts outside the page, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const home = await homeOf(db);
        const group = await getCurrentUndoGroup(db);
        const cases: [Parameters<typeof runCommand>[0], unknown, object][] = [
            [
                setHoldCommand,
                { performers: [1], when: { page: home } },
                { code: "edit_refused", param: "when.page" },
            ],
            [
                setHoldCommand,
                { performers: [1], when: { pages: [page2, 9999] } },
                { code: "not_found", param: "when.pages.1", ids: [9999] },
            ],
            [
                setHoldCommand,
                { performers: [1, 9999], when: { page: page2 } },
                { code: "not_found", param: "performers", ids: [9999] },
            ],
            [
                setHoldCommand,
                {
                    performers: [1],
                    when: { page: page2, counts: { from: 3, to: 9 } },
                },
                { code: "invalid_params", param: "when.counts" },
            ],
            [
                unsetKeyframesCommand,
                { performers: [1], when: { page: page2, count: 9 } },
                { code: "invalid_params", param: "when.count" },
            ],
            [
                defineAsShownCommand,
                { performers: [1], when: { context: "nope" } },
                { code: "unknown_context", param: "when" },
            ],
        ];
        for (const [command, params, refusal] of cases) {
            const { result } = await agent(db, command, params);
            expect(result, JSON.stringify(params)).toMatchObject({
                ok: false,
                ...refusal,
            });
            expect(isValidResult(result)).toBe(true);
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refuses with stale_revision when the show changed since the call arrived", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        const ctx: CommandContext = {
            db,
            surface: "agent",
            dryRun: false,
            committed: () => false,
            revisionAtStart: showRevision() - 1,
        };
        expect(
            await setHoldCommand.run(
                { performers: [1], when: { page: page2 } },
                ctx,
            ),
        ).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});

describeDbTests("hold commands make the person's edits", (it) => {
    it("Hold from last keyframe", async ({ db, marchersAndPages: _ }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await expectSameEdit(
            db,
            [1, 2, 3],
            () => holdFromPreviousOn(PAGE2, [1, 2, 3], db),
            () =>
                agent(db, setHoldCommand, {
                    performers: [1, 2, 3],
                    when: { page: page2 },
                }),
        );
    });

    it("Hold from start flag to playhead", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        await expectSameEdit(
            db,
            [1, 2],
            () =>
                holdOverWindowOn({ start: 12, end: 20 }, [1, 2], undefined, db),
            () =>
                agent(db, setHoldCommand, {
                    performers: [1, 2],
                    when: { start_beat: 12, end_beat: 20 },
                }),
        );
    });

    it("Hold style", async ({ db, marchersAndPages: _ }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await agent(db, setHoldCommand, {
            performers: [1, 2],
            when: { page: page2 },
        });
        await expectSameEdit(
            db,
            [1, 2],
            // The person's Hold style at the paused playhead on page 2's flag
            () =>
                setHoldStyle({
                    db,
                    marcherIds: [1, 2],
                    beat: 17,
                    style: "markTime",
                }),
            () =>
                agent(db, setHoldStyleCommand, {
                    performers: [1, 2],
                    when: { page: page2 },
                    style: "mark_time",
                }),
        );
    });

    it("Define as shown", async ({ db, marchersAndPages: _ }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await agent(db, unsetKeyframesCommand, {
            performers: [4],
            when: { page: page2 },
            later_pages: "follow_back",
        });
        await expectSameEdit(
            db,
            [4],
            () => setAsShownOn(PAGE2, [4], db),
            () =>
                agent(db, defineAsShownCommand, {
                    performers: [4],
                    when: { page: page2 },
                }),
        );
    });

    it("Unset here, and later pages move back too", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        // Page 3 follows page 2's spot, so keeping later pages or not differs
        await agent(db, unsetKeyframesCommand, {
            performers: [1, 2],
            when: { page: page3 },
            later_pages: "follow_back",
        });
        await timelineResolverSettled();
        expect(positionAt(1, 25)).toEqual(positionAt(1, 17));
        await expectSameEdit(
            db,
            [1, 2],
            () => unsetHere([1, 2], { beat: 17, database: db }),
            () =>
                agent(db, unsetKeyframesCommand, {
                    performers: [1, 2],
                    when: { page: page2 },
                }),
        );
        await performUndo(db);
        await timelineResolverSettled();
        await expectSameEdit(
            db,
            [1, 2],
            () => unsetHereAndFollowing([1, 2], { beat: 17, database: db }),
            () =>
                agent(db, unsetKeyframesCommand, {
                    performers: [1, 2],
                    when: { page: page2 },
                    later_pages: "follow_back",
                }),
        );
    });
});

/** The move `marcherId` arrives at `endBeat` in */
const transitionOf = async (
    db: DbConnection,
    marcherId: number,
    endBeat: number,
) =>
    (await db
        .select({ id: schema.timeline_assignments.transition_id })
        .from(schema.timeline_assignments)
        .where(
            and(
                eq(schema.timeline_assignments.marcher_id, marcherId),
                eq(schema.timeline_assignments.end_beat, endBeat),
            ),
        )
        .get())!.id;

/** Makes a move a follow-the-leader move along a line, as the person's tools can */
const followTheLeader = async (db: DbConnection, transitionId: number) => {
    await transactionWithHistory(db, "ftl", async (tx) => {
        const [shape] = await createTimelineShapesInTransaction({
            tx,
            newShapes: [
                {
                    kind: "line",
                    geometry: {
                        points: [
                            [0, 0],
                            [500, 0],
                        ],
                    },
                },
            ],
        });
        await setTimelineTransitionDestinationInTransaction({
            tx,
            transitionId,
            destination: { kind: "shape", shapeId: shape!.id },
        });
        await updateTimelineTransitionsInTransaction({
            tx,
            modifiedTransitions: [
                {
                    id: transitionId,
                    pathStyle: "follow_the_leader",
                    pathParams: { waypoints: [] },
                },
            ],
        });
    });
    await timelineResolverSettled();
};

/** A locked equipment item (equipment starts locked), by its marcher id */
const lockedItem = async (db: DbConnection) => {
    const firstBeat = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(schema.beats.position)
        .get();
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind: "equipment",
                home: [100, 100],
                beatId: firstBeat!.id,
                geometry: { outlineType: "rectangle", width: 2, depth: 1 },
            },
        ],
    });
    await timelineResolverSettled();
    return item!.marcher_id;
};

/** Basic's locks as the app's host keeps them, from the show (`useBasicLocksHost`) */
const loadBasicLocks = async (db: DbConnection) => {
    const boxes = pageFlags((await readShowTiming(db)).pages).flatMap((f) =>
        f.range ? [f.range] : [],
    );
    useBasicLocksStore
        .getState()
        .set(await readBasicRows(db), boxes, await readHeldMarks(db));
};

const call = (tool: string, args: unknown) => ({
    callId: "c1",
    tool,
    args,
    client: "Test Agent",
});

/**
 * Opens the show for agents and returns a caller that calls a tool as an agent over MCP would:
 * typed ids in and out. Opening a show forgets context tokens, so issue them after this.
 */
const agentOverMcp = () => {
    const show = showOpened("Show");
    const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
    return async (tool: string, args: Record<string, unknown>) =>
        (
            await runAgentCall(
                call(tool, { show: show.id, ...args }),
                tools,
                new AbortController().signal,
            )
        ).result;
};

describeDbTests("hold commands, review fixes", (it) => {
    it('refuses locked items as `locked` in every hold tool; "all" leaves items out', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const item = await lockedItem(db);
        const group = await getCurrentUndoGroup(db);
        const cases: [Parameters<typeof runCommand>[0], object][] = [
            [setHoldCommand, { when: { page: page2 } }],
            [setHoldStyleCommand, { when: { page: page2 }, style: "stand" }],
            [defineAsShownCommand, { when: { page: page2 } }],
            [unsetKeyframesCommand, { when: { page: page2 } }],
        ];
        for (const [command, params] of cases)
            for (const dryRun of [false, true]) {
                const { result } = await agent(
                    db,
                    command,
                    { performers: [1, item], ...params },
                    dryRun,
                );
                expect(
                    agentResult(result, command.params),
                    command.id,
                ).toMatchObject({
                    ok: false,
                    code: "locked",
                    param: "performers",
                    ids: [`m_${item}`],
                });
            }
        expect(await getCurrentUndoGroup(db)).toBe(group);

        const all = await agent(db, setHoldCommand, {
            performers: "all",
            when: { page: page2 },
        });
        expect(all.result.ok).toBe(true);
        const changed = (all.result as { changed: { marchers: number[] } })
            .changed.marchers;
        expect(changed.length).toBeGreaterThan(0);
        expect(changed).not.toContain(item);
        expect(
            (await readHeldMarks(db)).filter((m) => m.marcherId === item),
        ).toEqual([]);
    });

    it('"all" leaves locked marchers as they are in every hold tool', async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await setLocked({ db, marcherIds: [1], locked: true });
        const before = await timelineState(db, [1]);
        const ofMarcher1 = (rows: string[]) =>
            rows.filter((row) => row.startsWith("1:"));
        const cases: [Parameters<typeof runCommand>[0], object][] = [
            [unsetKeyframesCommand, {}],
            [setHoldCommand, {}],
            [setHoldStyleCommand, { style: "stand" }],
            [defineAsShownCommand, {}],
        ];
        for (const [command, params] of cases) {
            const { result } = await agent(db, command, {
                performers: "all",
                when: { page: page2 },
                ...params,
            });
            expect(result.ok, command.id).toBe(true);
            expect(
                (result as { changed: { marchers: number[] } }).changed
                    .marchers,
                command.id,
            ).not.toContain(1);
            const after = await timelineState(db, [1]);
            expect(ofMarcher1(after.moves), command.id).toEqual(
                ofMarcher1(before.moves),
            );
            expect(ofMarcher1(after.marks), command.id).toEqual([]);
            expect(after.positions, command.id).toEqual(before.positions);
        }
    });

    it("set_hold's style goes only on holds it made or that already cover the span", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        // Marcher 2 is already held through page 2: the style goes on that hold, and it
        // is a style change, not a new hold
        await agent(db, setHoldCommand, {
            performers: [2],
            when: { page: page2 },
        });
        const styled = await agent(db, setHoldCommand, {
            performers: [2],
            when: { page: page2 },
            style: "mark_time",
        });
        expect(styled.result).toMatchObject({
            ok: true,
            summary: "Changed the hold style of 1 marcher.",
            changed: { marchers: [2] },
        });
        expect(styled.result).not.toHaveProperty("warnings");
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 2)!.style,
        ).toBe("markTime");

        // Marcher 1: held over counts 5 to 8 of page 2 (beats 13 to 17), and its move into
        // that hold follows the leader, so a hold over the whole page can't take it
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [1],
                    when: { page: page2, counts: { from: 5, to: 8 } },
                })
            ).result.ok,
        ).toBe(true);
        await timelineResolverSettled();
        await followTheLeader(db, await transitionOf(db, 1, 13));
        const group = await getCurrentUndoGroup(db);
        const skipped = await agent(db, setHoldCommand, {
            performers: [1],
            when: { start_beat: 9, end_beat: 17 },
            style: "mark_time",
        });
        expect(skipped.result).toMatchObject({
            ok: true,
            changed: { marchers: [] },
            warnings: [{ code: "follows_leader", ids: [1] }],
        });
        expect((skipped.result as { summary: string }).summary).not.toMatch(
            /Held/,
        );
        // The hold over counts 5 to 8 kept its style, and nothing was written
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 1)?.style ??
                null,
        ).toBeNull();
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("across pages, a marcher held on one page keeps the warning for a page it couldn't be", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        await followTheLeader(db, await transitionOf(db, 1, 25));
        const outcome = await agent(db, setHoldCommand, {
            performers: [1],
            when: { pages: [page2, page3] },
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: "Held 1 marcher.",
            changed: { marchers: [1] },
            warnings: [{ code: "follows_leader", ids: [1] }],
        });
        const [warning] = (outcome.result as { warnings: { code: string }[] })
            .warnings;
        expect(warning!.code).not.toBe("already_held");
    });

    it("joins already-held pages without an already_held warning", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        await agent(db, setHoldCommand, {
            performers: [2],
            when: { page: page2 },
        });
        const outcome = await agent(db, setHoldCommand, {
            performers: [2],
            when: { pages: [page2, page3] },
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [2] },
        });
        expect(outcome.result).not.toHaveProperty("warnings");
    });

    it("define_as_shown keeps the already_held warning for a page it left Held", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page4 = await pageStarting(db, 25);
        // Marcher 5: no position of its own on page 2, and Held on page 4
        await agent(db, unsetKeyframesCommand, {
            performers: [5],
            when: { page: page2 },
        });
        await agent(db, setHoldCommand, {
            performers: [5],
            when: { page: page4 },
        });
        const outcome = await agent(db, defineAsShownCommand, {
            performers: [5],
            when: { pages: [page2, page4] },
        });
        // Defined on page 2, but page 4 stayed Held: that isn't "already done"
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [5] },
            warnings: [{ code: "already_held", ids: [5] }],
        });
    });

    it("set_hold on a page leaves a hold over part of it alone, unstyled, and says so", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        // Marcher 1 is held over counts 5 to 8 of page 2 only (beats 13 to 17)
        await agent(db, setHoldCommand, {
            performers: [1],
            when: { page: page2, counts: { from: 5, to: 8 } },
        });
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, setHoldCommand, {
            performers: [1],
            when: { page: page2 },
            style: "mark_time",
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [] },
            warnings: [{ code: "partly_held", ids: [1] }],
        });
        // Counts 1 to 4 aren't held, so the back half's hold isn't styled either
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 1),
        ).toMatchObject({ start: 13, end: 17, style: null });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("a whole-page dry run with a style counts the holds it would restyle", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await agent(db, setHoldCommand, {
            performers: [2],
            when: { page: page2 },
        });
        const params = {
            performers: [2, 3],
            when: { page: page2 },
            style: "mark_time",
        };
        const dry = await agent(db, setHoldCommand, params, true);
        expect(dry.result).toMatchObject({
            ok: true,
            dryRun: true,
            summary:
                "Would hold 1 marcher. Would change the hold style of 1 marcher.",
            changed: { marchers: [2, 3] },
        });
        const real = await agent(db, setHoldCommand, params);
        expect(real.result).toMatchObject({
            ok: true,
            summary: "Held 1 marcher. Changed the hold style of 1 marcher.",
            changed: { marchers: [2, 3] },
        });
    });

    it("unset_keyframes is refused as not_ready before the timeline has loaded", async ({
        db,
        marchersAndPages: _,
    }) => {
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        for (const dryRun of [false, true])
            expect(
                (
                    await agent(
                        db,
                        unsetKeyframesCommand,
                        { performers: [1], when: { page: page2 } },
                        dryRun,
                    )
                ).result,
            ).toMatchObject({ ok: false, code: "not_ready" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("beats start at the show's start: beat 0 is Home", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const group = await getCurrentUndoGroup(db);
        const nothing = await agent(db, setHoldCommand, {
            performers: [1],
            when: { start_beat: 0, end_beat: 1 },
        });
        expect(nothing.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "when.end_beat",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // From beat 0 holds from the show's first count, and says so
        const fromZero = await agent(db, setHoldCommand, {
            performers: [1],
            when: { start_beat: 0, end_beat: 5 },
        });
        expect(fromZero.result).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 1, end_beat: 5 },
            changed: { marchers: [1] },
        });
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 1),
        ).toMatchObject({ start: 1, end: 5 });
    });

    it("a dry run over counts doesn't claim it would hold nobody", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const { result } = await agent(
            db,
            setHoldCommand,
            {
                performers: [1, 2],
                when: { page: page2, counts: { from: 5, to: 8 } },
            },
            true,
        );
        expect(result).toMatchObject({ ok: true, dryRun: true });
        expect((result as { summary: string }).summary).not.toMatch(/\b0\b/);
    });

    it("takes every form of `when` through the agent boundary, typed ids in and out", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        const pg2 = `pg_${page2}`;
        const pg3 = `pg_${page3}`;
        const overMcp = agentOverMcp();

        expect(
            await overMcp("set_hold", {
                performers: ["m_1"],
                when: { page: pg2 },
            }),
        ).toMatchObject({
            ok: true,
            target: { page: pg2, start_beat: 9, end_beat: 17 },
            changed: { marchers: ["m_1"] },
        });
        expect(
            await overMcp("set_hold", {
                performers: ["m_2"],
                when: { pages: [pg3, pg2] },
            }),
        ).toMatchObject({
            ok: true,
            target: { pages: [pg2, pg3] },
            changed: { marchers: ["m_2"] },
        });
        expect(
            await overMcp("set_hold", {
                performers: ["m_3"],
                when: { page: pg2, counts: { from: 5, to: 8 } },
            }),
        ).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 13, end_beat: 17 },
            changed: { marchers: ["m_3"] },
        });
        expect(
            await overMcp("set_hold", {
                performers: ["m_4"],
                when: { start_beat: 20, end_beat: 24 },
            }),
        ).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 20, end_beat: 24 },
            changed: { marchers: ["m_4"] },
        });
        expect(
            await overMcp("set_hold_style", {
                performers: ["m_1", "m_5"],
                when: { page: pg2, count: 8 },
                style: "mark_time",
            }),
        ).toMatchObject({
            ok: true,
            target: { page: pg2, end_beat: 17 },
            changed: { marchers: ["m_1"] },
            warnings: [{ code: "not_held", ids: ["m_5"] }],
        });
        useTimelineSelectionStore.getState().selectRange(17, 25);
        const token = issueContextToken(currentContextSnapshot());
        expect(
            await overMcp("unset_keyframes", {
                performers: ["m_6"],
                when: { context: token },
            }),
        ).toMatchObject({
            ok: true,
            target: { page: pg3, end_beat: 25 },
            changed: { marchers: ["m_6"] },
        });

        // A bare number where an id belongs is refused, in every form that takes ids
        const group = await getCurrentUndoGroup(db);
        for (const [args, param] of [
            [{ performers: [1], when: { page: pg2 } }, "performers.0"],
            [{ performers: ["m_1"], when: { page: page2 } }, "when.page"],
            [{ performers: ["m_1"], when: { pages: [page2] } }, "when.pages.0"],
            [
                {
                    performers: ["m_1"],
                    when: { page: page2, counts: { from: 1, to: 2 } },
                },
                "when.page",
            ],
        ] as const)
            expect(await overMcp("set_hold", args), param).toMatchObject({
                ok: false,
                code: "invalid_params",
                param,
            });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});

describeDbTests("hold commands with the person's context token", (it) => {
    it("a whole page holds from last keyframe; part of a page holds over counts, in Expert only", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const whole = issueContextToken(currentContextSnapshot());
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [1],
                    when: { context: whole },
                })
            ).result,
        ).toMatchObject({
            ok: true,
            target: { page: page2, start_beat: 9, end_beat: 17 },
            changed: { marchers: [1] },
        });
        expect(listHistorySteps().undo[0]!.label).toBe(
            "Hold from last keyframe",
        );

        useTimelineSelectionStore.getState().selectRange(13, 17);
        const part = issueContextToken(currentContextSnapshot());
        useEditorModeStore.setState({ mode: "basic" });
        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [2],
                    when: { context: part },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "expert_only", param: "when" });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        useEditorModeStore.setState({ mode: "expert" });
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [2],
                    when: { context: part },
                })
            ).result,
        ).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 13, end_beat: 17 },
            changed: { marchers: [2] },
        });
        expect(listHistorySteps().undo[0]!.label).toBe(
            "Hold from start flag to playhead",
        );
    });

    it("a time selection running outside the show acts on the part inside it, and says which", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        // The show ends at beat 49: the hold and its style go on beats 45 to 49
        useTimelineSelectionStore.getState().selectRange(45, 55);
        const pastEnd = issueContextToken(currentContextSnapshot());
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [1],
                    when: { context: pastEnd },
                    style: "mark_time",
                })
            ).result,
        ).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 45, end_beat: 49 },
            changed: { marchers: [1] },
        });
        expect(
            (await readHeldMarks(db)).find((m) => m.marcherId === 1),
        ).toMatchObject({ start: 45, end: 49, style: "markTime" });

        // From beat 0 (Home) starts at the show's first count
        useTimelineSelectionStore.getState().selectRange(0, 5);
        const fromHome = issueContextToken(currentContextSnapshot());
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [2],
                    when: { context: fromHome },
                })
            ).result,
        ).toMatchObject({
            ok: true,
            target: { page: null, start_beat: 1, end_beat: 5 },
            changed: { marchers: [2] },
        });

        // Nothing of the selection inside the show: refused, nothing written
        const group = await getCurrentUndoGroup(db);
        for (const [start, end] of [
            [49, 60],
            [0, 1],
        ] as const) {
            useTimelineSelectionStore.getState().selectRange(start, end);
            const outside = issueContextToken(currentContextSnapshot());
            expect(
                (
                    await agent(db, setHoldCommand, {
                        performers: [3],
                        when: { context: outside },
                    })
                ).result,
                `${start}-${end}`,
            ).toMatchObject({
                ok: false,
                code: "edit_refused",
                param: "when",
            });
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refuses Home, no time selection, and a context the person changed", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const group = await getCurrentUndoGroup(db);
        useTimelineSelectionStore.getState().selectHome();
        const home = issueContextToken(currentContextSnapshot());
        expect(
            (
                await agent(db, setHoldCommand, {
                    performers: [1],
                    when: { context: home },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "edit_refused", param: "when" });
        useTimelineSelectionStore.getState().selectNothing();
        const none = issueContextToken(currentContextSnapshot());
        expect(
            (
                await agent(db, unsetKeyframesCommand, {
                    performers: [1],
                    when: { context: none },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "edit_refused", param: "when" });
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const changed = issueContextToken(currentContextSnapshot());
        useTimelineSelectionStore.getState().selectRange(17, 25);
        expect(
            (
                await agent(db, defineAsShownCommand, {
                    performers: [1],
                    when: { context: changed },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "context_changed", param: "when" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});

describeDbTests("hold commands in Basic", (it) => {
    /**
     * Page 3's shared move follows the leader, so Basic can't edit it: marchers in it are locked
     * on page 3. Marcher 8 gets a move of its own there first.
     */
    async function lockPage3(db: DbConnection) {
        const page3 = await pageStarting(db, 17);
        await agent(db, unsetKeyframesCommand, {
            performers: [8],
            when: { page: page3 },
        });
        await agent(db, defineAsShownCommand, {
            performers: [8],
            when: { page: page3 },
        });
        await timelineResolverSettled();
        expect(await transitionOf(db, 8, 25)).not.toBe(
            await transitionOf(db, 2, 25),
        );
        await followTheLeader(db, await transitionOf(db, 2, 25));
        useEditorModeStore.setState({ mode: "basic" });
        await loadBasicLocks(db);
        return page3;
    }

    it("unset_keyframes leaves Basic's locked marchers alone and names them; refuses when that's everyone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page3 = await lockPage3(db);
        const group = await getCurrentUndoGroup(db);
        expect(
            agentResult(
                (
                    await agent(db, unsetKeyframesCommand, {
                        performers: [2],
                        when: { page: page3 },
                    })
                ).result,
                unsetKeyframesCommand.params,
            ),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: ["m_2"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // A dry run names who would change
        expect(
            (
                await agent(
                    db,
                    unsetKeyframesCommand,
                    { performers: [2, 8], when: { page: page3 } },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, dryRun: true, changed: { marchers: [8] } });

        const partial = await agent(db, unsetKeyframesCommand, {
            performers: [2, 8],
            when: { page: page3 },
        });
        expect(partial.result).toMatchObject({
            ok: true,
            changed: { marchers: [8] },
            warnings: [{ code: "expert_moves_here", ids: [2] }],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    });

    it("unset_keyframes makes the person's Unset here in Basic", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page3 = await lockPage3(db);
        await expectSameEdit(
            db,
            [2, 8],
            () => unsetHere([2, 8], { beat: 25, database: db }),
            () =>
                agent(db, unsetKeyframesCommand, {
                    performers: [2, 8],
                    when: { page: page3 },
                }),
        );
    });

    it("set_hold on whole pages works in Basic, as the person's Hold from last keyframe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useEditorModeStore.setState({ mode: "basic" });
        const page2 = await pageStarting(db, 9);
        await expectSameEdit(
            db,
            [1, 2],
            () => holdFromPreviousOn(PAGE2, [1, 2], db),
            () =>
                agent(db, setHoldCommand, {
                    performers: [1, 2],
                    when: { page: page2 },
                }),
        );
    });
});

describeDbTests("set_hold_end and split_hold", (it) => {
    it("change holds like the person, in Basic too", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page3 = await pageStarting(db, 17);
        await agent(db, setHoldCommand, {
            performers: [1, 2],
            when: { pages: [await pageStarting(db, 9), page3] },
        });
        const initial = await timelineState(db, [1, 2]);

        // Held over beats 9 to 25; page 3 count 4 is beat 21
        useEditorModeStore.setState({ mode: "basic" });
        await expectSameEdit(
            db,
            [1, 2],
            () => setHoldEdge({ db, marcherIds: [1, 2], from: 25, to: 21 }),
            () =>
                agent(db, setHoldEndCommand, {
                    performers: [1, 2],
                    from: { page: page3, count: 8 },
                    to: { page: page3, count: 4 },
                }),
        );
        const shortened = await timelineState(db, [1, 2]);
        for (const [step, state] of [
            [performUndo, initial],
            [performRedo, shortened],
            [performUndo, initial],
            [performRedo, shortened],
        ] as const) {
            await step(db);
            expect(await timelineState(db, [1, 2])).toEqual(state);
        }

        // Its texts are whole: no placeholder is left unfilled
        expect(setHoldEndCommand.stepLabel!({} as never)).toBe(
            "Change hold end",
        );
        const extend = {
            performers: [1, 2],
            from: { page: page3, count: 4 },
            to: { page: page3, count: 6 },
        };
        expect(
            (await agent(db, setHoldEndCommand, extend, true)).result,
        ).toEqual(
            expect.objectContaining({
                summary: "Would change the end of 2 marchers' holds.",
            }),
        );

        const group = await getCurrentUndoGroup(db);
        // A hold keeps at least one count, in the dry run too
        const tooShort = {
            performers: [1],
            from: { beat: 21 },
            to: { beat: 9 },
        };
        const dry = await agent(db, setHoldEndCommand, tooShort, true);
        const wrote = await agent(db, setHoldEndCommand, tooShort);
        expect(wrote.result).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "to",
        });
        expect(dry.result).toEqual(wrote.result);
        // Its end where it is: nothing changes, and nobody is "not held"
        const same = await agent(db, setHoldEndCommand, {
            performers: [1, 2],
            from: { beat: 21 },
            to: { beat: 21 },
        });
        expect(same.result).toMatchObject({
            ok: true,
            changed: { marchers: [] },
        });
        expect(same.result).not.toHaveProperty("warnings");

        // Page 2 count 6 is beat 15
        expect(
            (
                await agent(
                    db,
                    splitHoldCommand,
                    { performers: [1, 3], at: { beat: 15 } },
                    true,
                )
            ).result,
        ).toMatchObject({
            ok: true,
            dryRun: true,
            changed: { marchers: [1] },
            warnings: [{ code: "not_held", ids: [3] }],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        await expectSameEdit(
            db,
            [1],
            () => splitHoldAt({ db, marcherIds: [1], beat: 15 }),
            () =>
                agent(db, splitHoldCommand, {
                    performers: [1],
                    at: { beat: 15 },
                }),
        );
        const split = await timelineState(db, [1, 2]);
        expect(split).not.toEqual(shortened);
        for (const [step, state] of [
            [performUndo, shortened],
            [performRedo, split],
            [performUndo, shortened],
        ] as const) {
            await step(db);
            expect(await timelineState(db, [1, 2])).toEqual(state);
        }
    });
});
