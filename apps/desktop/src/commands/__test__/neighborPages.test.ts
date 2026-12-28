/* eslint-disable max-lines-per-function */
import { afterEach, expect } from "vitest";
import { and, eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { createTimelineShapesInTransaction } from "@/db-functions/timelineShapes";
import {
    setTimelineTransitionDestinationInTransaction,
    updateTimelineTransitionsInTransaction,
} from "@/db-functions/timelineTransitions";
import { holdFromPreviousPage } from "@/db-functions/timelineHoldFromPrevious";
import { agentResult } from "@/agents/agentResults";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { createItems } from "@/db-functions/items";
import { setLocked } from "@/db-functions/lockedItems";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { useBasicLocksStore } from "@/timeline/basicLocks";
import type { PageBox } from "@/stores/TimelineSelectionStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { placePerformersCommand } from "../arrange";
import { clearPositionsCommand, copyPositionsCommand } from "../neighborPages";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";

/**
 * Clear this page and Next page spots as agents call them (fork #1600 phase 2). The show is
 * `marchersAndPages`: Home and pages 1 to 6 of 8 counts; page 2 is beats 9 to 17, page 3 17 to 25.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    useBasicLocksStore.setState({ boxes: [], locked: new Map() });
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
});

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

const pageStarting = async (db: DbConnection, start: number) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === start,
    )!.page.id;

const agent = (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
) => runCommand(command, params, { surface: "agent", db });

/** What the agent sees for `params` (integers, as decoded) */
const asAgentSees = async (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
) => agentResult((await agent(db, command, params)).result, command.params);

/** Gives marchers spots of their own on a page */
const place = async (
    db: DbConnection,
    page: number,
    positions: { performer: number; x_steps: number; y_steps: number }[],
) => {
    expect(
        (await agent(db, placePerformersCommand, { positions, when: { page } }))
            .result.ok,
    ).toBe(true);
    await timelineResolverSettled();
};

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
const followTheLeader = (db: DbConnection, transitionId: number) =>
    transactionWithHistory(db, "ftl", async (tx) => {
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

const call = (tool: string, args: unknown) => ({
    callId: "c1",
    tool,
    args,
    client: "Test Agent",
});

describeDbTests("neighbor page commands", (it) => {
    it("clear_positions takes a marcher's own spot off the page: it follows the page before", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        // Give marcher 8 a spot of its own on page 2
        expect(
            (
                await agent(db, placePerformersCommand, {
                    positions: [{ performer: 8, x_steps: 0, y_steps: 30 }],
                    when: { page: page2 },
                })
            ).result.ok,
        ).toBe(true);
        await timelineResolverSettled();
        const page1Spot = positionAt(8, 9);
        expect(positionAt(8, 17)).not.toEqual(page1Spot);

        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, clearPositionsCommand, {
            performers: [8],
            page: page2,
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page: page2 },
            changed: { marchers: [8] },
            summary: "Cleared 1 marcher on the page.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(page1Spot);
    });

    it("copy_positions from the next page gives marchers their spots there", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        await agent(db, placePerformersCommand, {
            positions: [{ performer: 8, x_steps: 4, y_steps: 20 }],
            when: { page: page3 },
        });
        await timelineResolverSettled();
        const page3Spot = positionAt(8, 25);
        const outcome = await agent(db, copyPositionsCommand, {
            performers: [8],
            page: page2,
            from: "next_page",
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [8] },
        });
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(page3Spot);
        // Everyone already there: nothing is written
        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(db, copyPositionsCommand, {
                    performers: [8],
                    page: page2,
                    from: "next_page",
                })
            ).result,
        ).toMatchObject({
            ok: true,
            summary: "Everyone already stood there.",
            changed: { marchers: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("copy_positions from any page puts them where they were there, as one step that undoes and redoes", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        const page5 = await pageStarting(db, 33);
        await place(db, page5, [
            { performer: 8, x_steps: -6, y_steps: 30 },
            { performer: 9, x_steps: 6, y_steps: 30 },
        ]);
        const onPage5 = [positionAt(8, 41), positionAt(9, 41)];
        const before = [positionAt(8, 17), positionAt(9, 17)];
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, copyPositionsCommand, {
            performers: [8, 9],
            page: page2,
            from: { page: page5 },
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [8, 9] },
            summary: "Moved 2 marchers to their spots on that page.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        const now = () => [positionAt(8, 17), positionAt(9, 17)];
        expect(now()).toEqual(onPage5);
        await performUndo(db);
        await timelineResolverSettled();
        expect(now()).toEqual(before);
        await performRedo(db);
        await timelineResolverSettled();
        expect(now()).toEqual(onPage5);
        await performUndo(db);
        await timelineResolverSettled();
        expect(now()).toEqual(before);

        // The next page by id is Next page spots
        const dryRun = (from: unknown) =>
            runCommand(
                copyPositionsCommand,
                { performers: [8, 9], page: page2, from },
                { surface: "agent", db, dryRun: true },
            );
        const byId = await dryRun({ page: page3 });
        const next = await dryRun("next_page");
        expect(byId.result).toMatchObject({
            changed: (next.result as { changed: unknown }).changed,
        });

        // Its own page, and a page that isn't there, are refused by the parameter
        expect(
            await asAgentSees(db, copyPositionsCommand, {
                performers: [8],
                page: page2,
                from: { page: page2 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "from.page",
        });
        expect(
            await asAgentSees(db, copyPositionsCommand, {
                performers: [8],
                page: page2,
                from: { page: 9999 },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "from.page",
            ids: ["pg_9999"],
        });
        expect(now()).toEqual(before);
    });

    it("copy_positions from Home, a held page or the page before copies their spots; all leaves props", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const flags = pageFlags((await readShowTiming(db)).pages);
        const home = flags[0]!.page.id;
        const [page1, page2, page4] = await Promise.all(
            [1, 9, 25].map((start) => pageStarting(db, start)),
        );
        // Page 4 holds them: its spots are page 3's
        expect(
            (
                await agent(db, clearPositionsCommand, {
                    performers: [8, 9],
                    page: page4,
                })
            ).result.ok,
        ).toBe(true);
        await place(db, page1, [
            { performer: 8, x_steps: -10, y_steps: 10 },
            { performer: 9, x_steps: 10, y_steps: 10 },
        ]);
        const onPage2 = () => [positionAt(8, 17), positionAt(9, 17)];
        for (const [from, beat] of [
            [home, 0],
            [page4, 33],
            [page1, 9],
        ] as const) {
            const spots = [positionAt(8, beat), positionAt(9, beat)];
            const { result } = await agent(db, copyPositionsCommand, {
                performers: [8, 9],
                page: page2,
                from: { page: from },
            });
            expect(result).toMatchObject({ ok: true });
            await timelineResolverSettled();
            expect(onPage2()).toEqual(spots);
        }
        // "all" is the performers: a prop stays where it is
        const firstBeat = await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .get();
        const [prop] = await createItems({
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
        const propSpot = positionAt(prop!.marcher_id, 17);
        const { result } = await agent(db, copyPositionsCommand, {
            performers: "all",
            page: page2,
            from: { page: home },
        });
        expect(result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        expect(positionAt(prop!.marcher_id, 17)).toEqual(propSpot);
        expect(onPage2()).toEqual([positionAt(8, 0), positionAt(9, 0)]);
    });

    it("refuses the first page, unknown pages and an empty list, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const home = pageFlags((await readShowTiming(db)).pages)[0]!.page.id;
        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(db, clearPositionsCommand, {
                    performers: "all",
                    page: home,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "edit_refused" });
        // The page is its own parameter, so its id reaches the agent as a page's
        expect(
            agentResult(
                (
                    await agent(db, clearPositionsCommand, {
                        performers: [8],
                        page: 9999,
                    })
                ).result,
                clearPositionsCommand.params,
            ),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "page",
            ids: ["pg_9999"],
        });
        expect(
            (
                await agent(db, copyPositionsCommand, {
                    performers: [],
                    page: home,
                    from: "next_page",
                })
            ).result,
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
    it('takes typed ids through the agent boundary: m_8 and "all", and refuses a bare number', async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const show = showOpened("Show");
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const signal = new AbortController().signal;
        await place(db, page2, [{ performer: 8, x_steps: 0, y_steps: 30 }]);

        const cleared = await runAgentCall(
            call("clear_positions", {
                show: show.id,
                performers: ["m_8"],
                page: `pg_${page2}`,
            }),
            tools,
            signal,
        );
        expect(cleared.result).toMatchObject({
            ok: true,
            summary: "Cleared 1 marcher on the page.",
            changed: { marchers: ["m_8"] },
            target: { page: `pg_${page2}`, start_beat: 9, end_beat: 17 },
        });

        const group = await getCurrentUndoGroup(db);
        const bare = await runAgentCall(
            call("clear_positions", {
                show: show.id,
                performers: [8],
                page: `pg_${page2}`,
            }),
            tools,
            signal,
        );
        expect(bare.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers.0",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // "all": exactly the unlocked performers whose spot on page 3 differs from page 2's
        await place(db, page3, [
            { performer: 8, x_steps: 4, y_steps: 20 },
            { performer: 9, x_steps: 8, y_steps: 20 },
        ]);
        await setLocked({ db, marcherIds: [9], locked: true });
        const lockedAt = positionAt(9, 17);
        const performers = (await getMarcherRowsIncludingItems({ db }))
            .filter((row) => row.type !== "item" && !row.locked)
            .map((row) => row.id);
        const moving = performers
            .filter(
                (id) =>
                    JSON.stringify(positionAt(id, 17)) !==
                    JSON.stringify(positionAt(id, 25)),
            )
            .sort((a, b) => a - b);
        expect(moving).toContain(8);
        expect(moving).not.toContain(9);
        const copied = await runAgentCall(
            call("copy_positions", {
                show: show.id,
                performers: "all",
                page: `pg_${page2}`,
                from: "next_page",
            }),
            tools,
            signal,
        );
        expect(copied.result).toMatchObject({
            ok: true,
            changed: { marchers: moving.map((id) => `m_${id}`) },
        });
        expect((copied.result as { summary: string }).summary).toBe(
            `Moved ${moving.length} marchers to their spots on the next page.`,
        );
        await timelineResolverSettled();
        for (const id of performers)
            expect(positionAt(id, 17)).toEqual(positionAt(id, 25));
        expect(positionAt(9, 17)).toEqual(lockedAt);
        expect(positionAt(9, 17)).not.toEqual(positionAt(9, 25));
    });

    it("refuses unknown and locked performers before writing, naming them", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const group = await getCurrentUndoGroup(db);
        expect(
            await asAgentSees(db, clearPositionsCommand, {
                performers: [8, 9999],
                page: page2,
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_9999"],
        });
        expect(
            await asAgentSees(db, copyPositionsCommand, {
                performers: [9999],
                page: page2,
                from: "next_page",
            }),
        ).toMatchObject({ ok: false, code: "not_found", ids: ["m_9999"] });
        // And on a dry run, too
        expect(
            (
                await runCommand(
                    clearPositionsCommand,
                    { performers: [9999], page: page2 },
                    { surface: "agent", db, dryRun: true },
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_found" });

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
        const afterItem = await getCurrentUndoGroup(db);
        expect(
            await asAgentSees(db, copyPositionsCommand, {
                performers: [8, item!.marcher_id],
                page: page2,
                from: "next_page",
            }),
        ).toMatchObject({
            ok: false,
            code: "locked",
            param: "performers",
            ids: [`m_${item!.marcher_id}`],
        });
        expect(afterItem).toBeGreaterThan(group);
        expect(await getCurrentUndoGroup(db)).toBe(afterItem);
    });

    it("in Basic, names the marchers it left where they are, and refuses when that's everyone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        await place(db, page3, [
            { performer: 8, x_steps: 4, y_steps: 20 },
            { performer: 9, x_steps: 8, y_steps: 20 },
        ]);
        const before8 = positionAt(8, 17);
        useEditorModeStore.setState({ mode: "basic" });
        useBasicLocksStore.setState({
            boxes: [{ start: 9, end: 17 } as PageBox],
            locked: new Map([[0, new Map([[8, "shape" as never]])]]),
        });

        const group = await getCurrentUndoGroup(db);
        expect(
            await asAgentSees(db, copyPositionsCommand, {
                performers: [8],
                page: page2,
                from: "next_page",
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: ["m_8"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        const partial = await asAgentSees(db, copyPositionsCommand, {
            performers: [8, 9],
            page: page2,
            from: "next_page",
        });
        expect(partial).toMatchObject({
            ok: true,
            summary: "Moved 1 marcher to its spot on the next page.",
            changed: { marchers: ["m_9"] },
            warnings: [{ code: "expert_moves_here", ids: ["m_8"] }],
        });
        await timelineResolverSettled();
        expect(positionAt(9, 17)).toEqual(positionAt(9, 25));
        expect(positionAt(8, 17)).toEqual(before8);

        // Clear this page on the page's flag, as Basic writes it: the same split
        const page1Spot = positionAt(9, 9);
        expect(
            await asAgentSees(db, clearPositionsCommand, {
                performers: [8, 9],
                page: page2,
            }),
        ).toMatchObject({
            ok: true,
            summary: "Cleared 1 marcher on the page.",
            changed: { marchers: ["m_9"] },
            warnings: [{ code: "expert_moves_here", ids: ["m_8"] }],
        });
        await timelineResolverSettled();
        expect(positionAt(9, 17)).toEqual(page1Spot);
        expect(positionAt(8, 17)).toEqual(before8);
    });

    it("Clear this page leaves follow-the-leader members in their move and names them by id only", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page3 = await pageStarting(db, 17);
        // Marcher 8 gets a move of its own on page 3 (out of the shared one, then placed); the
        // others walk follow-the-leader there
        expect(
            (
                await agent(db, clearPositionsCommand, {
                    performers: [8],
                    page: page3,
                })
            ).result.ok,
        ).toBe(true);
        await place(db, page3, [{ performer: 8, x_steps: 4, y_steps: 20 }]);
        expect(await transitionOf(db, 8, 25)).not.toBe(
            await transitionOf(db, 2, 25),
        );
        await followTheLeader(db, await transitionOf(db, 2, 25));
        await timelineResolverSettled();
        const page2Spot = positionAt(8, 17);
        const ftlSpot = positionAt(2, 25);

        const outcome = await asAgentSees(db, clearPositionsCommand, {
            performers: [2, 8],
            page: page3,
        });
        expect(outcome).toMatchObject({
            ok: true,
            summary: "Cleared 1 marcher on the page.",
            changed: { marchers: ["m_8"] },
            warnings: [{ code: "kept_in_move", ids: ["m_2"] }],
        });
        // No show text (drill numbers, page names) in what the agent reads
        expect(
            (outcome as { warnings: { message: string }[] }).warnings[0]!
                .message,
        ).toBe(
            "Some of these marchers are in a shape or follow the leader, so they kept their move.",
        );
        await timelineResolverSettled();
        expect(positionAt(8, 25)).toEqual(page2Spot);
        expect(positionAt(2, 25)).toEqual(ftlSpot);

        // Only follow-the-leader members: nothing changes, and it says so with their ids
        const none = await asAgentSees(db, clearPositionsCommand, {
            performers: [2],
            page: page3,
        });
        expect(none).toMatchObject({
            ok: true,
            changed: { marchers: [] },
            summary:
                "Nothing changed; the warnings say who was left alone and why.",
            warnings: [{ code: "kept_in_move", ids: ["m_2"] }],
        });
    });

    it("Next page spots leaves a marcher held from a follow-the-leader move and names it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        // Marcher 2 holds through page 2 where page 1 put it; page 1 is then follow-the-leader
        const held = await holdFromPreviousPage({
            db,
            pageBox: { start: 9, end: 17 },
            marcherIds: [2],
        });
        expect(held.held).toEqual([2]);
        await followTheLeader(db, await transitionOf(db, 2, 9));
        await place(db, page3, [
            { performer: 2, x_steps: 4, y_steps: 20 },
            { performer: 8, x_steps: 8, y_steps: 20 },
        ]);
        const before2 = positionAt(2, 17);

        const outcome = await asAgentSees(db, copyPositionsCommand, {
            performers: [2, 8],
            page: page2,
            from: "next_page",
        });
        expect(outcome).toMatchObject({
            ok: true,
            summary: "Moved 1 marcher to its spot on the next page.",
            changed: { marchers: ["m_8"] },
            warnings: [{ code: "kept_in_move", ids: ["m_2"] }],
        });
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(positionAt(8, 25));
        expect(positionAt(2, 17)).toEqual(before2);
    });
});
