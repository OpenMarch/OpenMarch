/* eslint-disable max-lines-per-function */
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { eq, sql } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    approveCard as approve,
    callAgentTool,
    expectSameEdit,
    expectSameRefusal,
    flagsOf,
    moveOver,
    openCard,
    openShowForTools as openShow,
    pageStarting,
    readFirstBeatId,
    type ToolResult,
} from "@/test/agentHarness";
import * as history from "@/db-functions/history";
import {
    getCurrentUndoGroup,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { appendPageOfCounts } from "@/db-functions/appendPages";
import { createItems } from "@/db-functions/items";
import { updatePages } from "@/db-functions/page";
import { deletePagesWithMoves } from "@/db-functions/pageDelete";
import {
    addPageFlag,
    deletePageFlags,
    movePageFlag,
} from "@/db-functions/pageFlags";
import {
    deleteTimelineAndCompare,
    renameTimeline,
    shiftTimeline,
} from "@/db-functions/timelineCommands";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { resizeTimeline } from "@/db-functions/timelineResize";
import {
    mergeMoves,
    splitMarchersIntoNewMove,
} from "@/db-functions/timelineSplitMoves";
import {
    resetAgentRequests,
    useAgentRequestStore,
} from "@/agents/agentRequestStore";
import { showClosed } from "@/agents/openShow";
import { showRevision } from "@/agents/showRevision";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    stopTimelineResolver,
    timelineResolverSettled,
} from "@/timeline/timelineStore";
import * as moveEdits from "../moveEdits";
import { agentCommands } from "../registry";
import { setHoldCommand } from "../holds";
import { deletePagesCommand, pageDeleteSnapshots } from "../pageDeletes";
import { setPathCommand } from "../paths";
import { editPagesCommand, movePageFlagCommand } from "../pages";
import { runCommand } from "../runCommand";

/**
 * Agent tools for pages and moves (#357 wave 3): each matches the person's edit and its
 * undo step, a dry run refuses what the write refuses, and `delete_moves` and `delete_pages`
 * go only through the person's request card, checked again inside the write.
 */

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    resetHistorySteps();
    resetAgentRequests();
});

afterEach(() => {
    vi.restoreAllMocks();
    stopTimelineResolver();
    showClosed();
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

describeDbTests("edit_pages, and subset on split_page and add_pages", (it) => {
    it("match the person's page edits", async ({ db, marchersAndPages: _ }) => {
        const { call, pg } = await openShow(db);
        const home = (await flagsOf(db))[0]!.page.id;
        const page2 = await pageStarting(db, 9);

        await expectSameEdit(
            db,
            () =>
                updatePages({
                    db,
                    modifiedPages: [
                        { id: page2, is_subset: true, notes: "<p>Horns</p>" },
                    ],
                }),
            () =>
                call("edit_pages", {
                    pages: [`pg_${page2}`],
                    subset: true,
                    notes: "<p>Horns</p>",
                }),
        );
        // Home can't be a subset page, in the dry run too
        await expectSameRefusal(
            db,
            editPagesCommand,
            { pages: [home], subset: true },
            () => call("edit_pages", { pages: [`pg_${home}`], subset: true }),
            { code: "edit_refused", param: "pages", ids: [`pg_${home}`] },
        );

        await expectSameEdit(
            db,
            () =>
                addPageFlag({ db, beat: 21, splitMoves: false, subset: true }),
            async () =>
                call("split_page", {
                    page: await pg(17),
                    at_count: 4,
                    subset: true,
                }),
        );
        await expectSameEdit(
            db,
            () => appendPageOfCounts({ db, counts: 8, subset: true }),
            () => call("add_pages", { counts: [8], subset: true }),
        );
    });
});

describeDbTests("move_page_flag", (it) => {
    it("drags a page's flag like the person, within the timeline's limits", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, pg } = await openShow(db);
        const page2 = await pageStarting(db, 9); // [9, 17), then [17, 25)

        await expectSameEdit(
            db,
            () => movePageFlag({ db, pageId: page2, beat: 20 }),
            () => call("move_page_flag", { page: `pg_${page2}`, by_counts: 3 }),
        );
        await expectSameEdit(
            db,
            () => movePageFlag({ db, pageId: page2, beat: 17 }),
            () => call("move_page_flag", { page: `pg_${page2}`, counts: 8 }),
        );
        // The next flag and a page of no counts stop it, in the dry run too
        for (const by_counts of [8, -8])
            await expectSameRefusal(
                db,
                movePageFlagCommand,
                { page: page2, by_counts },
                () =>
                    call("move_page_flag", { page: `pg_${page2}`, by_counts }),
                { code: "edit_refused", param: "by_counts" },
            );
        expect(
            await call("move_page_flag", {
                page: `pg_${(await flagsOf(db))[0]!.page.id}`,
                by_counts: 2,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "page" });
        // Not while a move is isolated
        useTimelineSelectionStore.setState({
            isolation: {
                timelineId: await moveOver(db, 17, 25),
                start: 17,
                end: 25,
                restore: { startBeat: 17, playheadBeat: 25 },
            },
        });
        expect(
            await call("move_page_flag", { page: await pg(17), by_counts: 2 }),
        ).toMatchObject({ ok: false, code: "edit_refused" });
    });
});

describeDbTests("list_moves and the move tools", (it) => {
    it("list, split out, rename, retime, merge and split moves like the person", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, pg } = await openShow(db);
        const page2Move = await moveOver(db, 9, 17);
        const page3Move = await moveOver(db, 17, 25);

        const listed = (await callAgentTool("list_moves", {
            page: await pg(9),
        })) as {
            moves: unknown[];
        };
        expect(listed.moves).toEqual([
            {
                id: `mv_${page2Move}`,
                name: "Page 2",
                page: await pg(9),
                start_beat: 9,
                end_beat: 17,
                members: expect.arrayContaining(["m_1", "m_4"]),
            },
        ]);

        const split = (await expectSameEdit(
            db,
            () =>
                splitMarchersIntoNewMove({
                    db,
                    timelineId: page2Move,
                    marcherIds: [1, 2],
                }),
            () =>
                call("split_marchers_out", {
                    move: `mv_${page2Move}`,
                    performers: ["m_1", "m_2"],
                }),
        )) as { changed: { moves: string[] } };
        const own = split.changed.moves[0]!;
        const ownId = Number(own.slice(3));

        for (const name of ["Trumpet feature", null])
            await expectSameEdit(
                db,
                () => renameTimeline({ db, timelineId: ownId, name }),
                () => call("rename_move", { move: own, name }),
            );
        // Page 2 count 2 is beat 11
        await expectSameEdit(
            db,
            () => resizeTimeline({ db, timelineId: ownId, start: 11, end: 17 }),
            async () =>
                call("retime_move", {
                    move: own,
                    start: { page: await pg(9), count: 2 },
                }),
        );
        await expectSameEdit(
            db,
            () => shiftTimeline({ db, timelineId: ownId, delta: -1 }),
            () => call("retime_move", { move: own, by_counts: -1 }),
        );
        // The timeline's own reason, naming the argument; a dry run refuses the same way
        for (const [args, param, reason] of [
            [{ by_counts: -20 }, "by_counts", undefined],
            [
                { start: { beat: 12 }, end: { beat: 12 } },
                "start",
                "A move is at least 1 count long.",
            ],
        ] as const)
            await expectSameRefusal(
                db,
                moveEdits.retimeMoveCommand,
                { move: ownId, ...args },
                () => call("retime_move", { move: own, ...args }),
                { code: "edit_refused", param, ...(reason && { reason }) },
            );
        // Tools that act only on a move of its own, never a page's move
        for (const [tool, args] of [
            ["retime_move", { by_counts: 2 }],
            ["rename_move", { name: "No" }],
        ] as const)
            expect(
                await call(tool, { move: `mv_${page3Move}`, ...args }),
                tool,
            ).toMatchObject({ ok: false, code: "edit_refused", param: "move" });

        const second = (
            (await call("split_marchers_out", {
                move: `mv_${page2Move}`,
                performers: ["m_3", "m_4"],
            })) as { changed: { moves: string[] } }
        ).changed.moves[0]!;
        await expectSameEdit(
            db,
            () =>
                mergeMoves({
                    db,
                    sourceId: Number(second.slice(3)),
                    targetId: ownId,
                }),
            () => call("merge_move_into_page", { move: second, into: own }),
        );
        // Its performers are already in page 3's move: the dry run refuses the same way
        await expectSameRefusal(
            db,
            moveEdits.mergeMoveCommand,
            { move: ownId, into: page3Move },
            () =>
                call("merge_move_into_page", {
                    move: own,
                    into: `mv_${page3Move}`,
                }),
            { code: "edit_refused" },
        );

        // Page 2 count 4 is beat 13, inside [10, 16)
        expect(
            await call("split_move", {
                move: own,
                at: { page: await pg(9), count: 4 },
            }),
        ).toMatchObject({
            ok: true,
            changed: { moves: [expect.any(String), own] },
        });

        // A locked prop stays as it is
        const [prop] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    home: [100, 100],
                    beatId: await readFirstBeatId(db),
                    locked: true,
                    geometry: { outlineType: "rectangle", width: 2, depth: 1 },
                },
            ],
        });
        const locked = `m_${prop!.marcher_id}`;
        expect(
            await call("split_marchers_out", {
                move: `mv_${page3Move}`,
                performers: [locked],
            }),
        ).toMatchObject({ ok: false, code: "locked", ids: [locked] });
    });
});

/** Every row of every table, the undo and redo stacks and the change log with them */
async function everyRow(db: DbConnection) {
    const tables = (await db.all(
        sql`SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name`,
    )) as unknown[];
    const rows: Record<string, unknown> = {};
    for (const table of tables) {
        const name = String(
            Array.isArray(table) ? table[0] : (table as { name: string }).name,
        );
        rows[name] = await db.all(sql.raw(`SELECT * FROM "${name}"`));
    }
    return rows;
}

/**
 * Performer 1 is held on page 3, `[17, 25)`, arriving by a move of its own that ends at 17. A
 * short move layered over that one ends at 15, so if the arrival is retimed to end there too the
 * hold has nothing arriving at its start, which only the commit finds (`E-H1`).
 */
async function heldOnPage3(db: DbConnection) {
    const show = await openShow(db);
    const { call } = show;
    const split = (await call("split_marchers_out", {
        move: `mv_${await moveOver(db, 9, 17)}`,
        performers: ["m_1"],
    })) as { changed: { moves: string[] } };
    const own = Number(split.changed.moves[0]!.slice(3));
    expect(
        await call("set_hold", {
            performers: ["m_1"],
            when: { page: await show.pg(17) },
        }),
    ).toMatchObject({ ok: true });
    /** Moves performer `marcherId` over `[start, end)` */
    const moveOf = async (marcherId: number, start: number, end: number) => {
        await moveMarchersInTarget({
            db,
            target: { kind: "range", start, end },
            moves: [{ marcherId, x: 300, y: 300 }],
        });
        await timelineResolverSettled();
    };
    return { call, own, moveOf };
}

/** Runs `command` dry, checking it left every table, the revision and the selection alone */
async function dryRunOf(
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
) {
    const rows = await everyRow(db);
    const revision = showRevision();
    const selection = useTimelineSelectionStore.getState();
    const outcome = await runCommand(command, params, {
        surface: "agent",
        db,
        dryRun: true,
    });
    expect(await everyRow(db)).toEqual(rows);
    expect(showRevision()).toBe(revision);
    expect(useTimelineSelectionStore.getState()).toBe(selection);
    expect(outcome.committed).toBe(false);
    expect(outcome.step).toBeUndefined();
    return outcome.result;
}

describeDbTests("a dry run that would break a hold", (it) => {
    /** The dry run and the call refuse with the same words; `param` names what to change */
    async function expectHoldRefused(
        db: DbConnection,
        command: Parameters<typeof runCommand>[0],
        params: unknown,
        write: () => Promise<ToolResult>,
        param: string,
    ) {
        const dry = await dryRunOf(db, command, params);
        const rows = await everyRow(db);
        const wrote = await write();
        expect(wrote).toMatchObject({ ok: false, code: "edit_refused", param });
        expect(wrote.reason).toBe(
            tolgee.t("commands.refusals.timelineRefused"),
        );
        expect(dry).toEqual({
            ok: false,
            code: wrote.code,
            reason: wrote.reason,
            param,
        });
        expect(await everyRow(db)).toEqual(rows);
    }

    it("retime_move refuses a shift as the write does", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, own, moveOf } = await heldOnPage3(db);
        const move = `mv_${own}`;
        expect(
            await call("retime_move", { move, start: { beat: 11 } }),
        ).toMatchObject({ ok: true });
        await moveOf(1, 13, 15);
        await expectHoldRefused(
            db,
            moveEdits.retimeMoveCommand,
            { move: own, by_counts: -2 },
            () => call("retime_move", { move, by_counts: -2 }),
            "by_counts",
        );
    });

    it("retime_move refuses a resize as the write does", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, own, moveOf } = await heldOnPage3(db);
        await moveOf(1, 13, 15);
        await expectHoldRefused(
            db,
            moveEdits.retimeMoveCommand,
            { move: own, end: { beat: 15 } },
            () => call("retime_move", { move: `mv_${own}`, end: { beat: 15 } }),
            "end",
        );
    });

    it("merge_move_into_page refuses a fit as the write does", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, own, moveOf } = await heldOnPage3(db);
        await moveOf(1, 13, 15);
        await moveOf(5, 9, 15);
        const into = await moveOver(db, 9, 15);
        await expectHoldRefused(
            db,
            moveEdits.mergeMoveCommand,
            { move: own, into },
            () =>
                call("merge_move_into_page", {
                    move: `mv_${own}`,
                    into: `mv_${into}`,
                }),
            "into",
        );
    });

    it("allows what the write allows, a hold that follows its arrival, and changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, own, moveOf } = await heldOnPage3(db);
        await moveOf(1, 13, 15);
        // Something to redo: a write would clear it, a dry run must not
        await call("rename_move", { move: `mv_${own}`, name: "Feature" });
        await performUndo(db);
        await timelineResolverSettled();
        const page3Move = await moveOver(db, 17, 25);
        for (const [tool, command, params, args] of [
            [
                "retime_move",
                moveEdits.retimeMoveCommand,
                { move: own, end: { beat: 16 } },
                { move: `mv_${own}`, end: { beat: 16 } },
            ],
            [
                "retime_move",
                moveEdits.retimeMoveCommand,
                { move: own, by_counts: 4 },
                { move: `mv_${own}`, by_counts: 4 },
            ],
            [
                "merge_move_into_page",
                moveEdits.mergeMoveCommand,
                { move: own, into: page3Move },
                { move: `mv_${own}`, into: `mv_${page3Move}` },
            ],
        ] as const) {
            expect(await dryRunOf(db, command, params)).toMatchObject({
                ok: true,
                dryRun: true,
            });
            expect(await call(tool, args), tool).toMatchObject({ ok: true });
            await performUndo(db);
            await timelineResolverSettled();
        }
    });
});

describeDbTests("split_marchers_out", (it) => {
    it("refuses a performer on a drawn path, in the dry run too", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const page2 = await pageStarting(db, 9);
        expect(
            (
                await runCommand(
                    setPathCommand,
                    {
                        performers: [2],
                        when: { page: page2 },
                        points: [{ x_steps: 0, y_steps: 30 }],
                    },
                    { surface: "agent", db },
                )
            ).result,
        ).toMatchObject({ ok: true });
        await timelineResolverSettled();
        const move = await moveOver(db, 9, 17);
        await expectSameRefusal(
            db,
            moveEdits.splitMarchersOutCommand,
            { move, performers: [2] },
            () =>
                call("split_marchers_out", {
                    move: `mv_${move}`,
                    performers: ["m_2"],
                }),
            { code: "edit_refused" },
        );
        // Someone off the path may still leave
        expect(
            await call("split_marchers_out", {
                move: `mv_${move}`,
                performers: ["m_5"],
            }),
        ).toMatchObject({ ok: true });
    });
});

describeDbTests("delete_moves", (it) => {
    /** Splits marchers 1 and 2 out of page 2's move into a move of their own */
    async function ownMove(db: DbConnection) {
        const split = await splitMarchersIntoNewMove({
            db,
            timelineId: await moveOver(db, 9, 17),
            marcherIds: [1, 2],
        });
        await timelineResolverSettled();
        return split.timeline.id;
    }

    it("deletes only after the person approves a card naming the move and everyone in it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const own = await ownMove(db);
        expect(agentCommands().some((c) => c.id === "deleteMoves")).toBe(false);

        await expectSameEdit(
            db,
            () => deleteTimelineAndCompare({ db, timelineId: own }),
            async () => {
                const card = await openCard(call, "delete_moves", {
                    moves: [`mv_${own}`],
                });
                expect(card.lines).toEqual([
                    "Move 1 (Page 2, counts 1–8) · 2 performers",
                    "T1 · Trumpet",
                    "T2 · Trumpet",
                ]);
                const out = await approve(card.id);
                expect(out).toMatchObject({ ok: true, status: "done" });
                return out.result;
            },
        );
        await performUndo(db);

        // A page's move, Basic mode: refused before any card
        expect(
            await call("delete_moves", {
                moves: [`mv_${await moveOver(db, 17, 25)}`],
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "moves" });
        useEditorModeStore.setState({ mode: "basic" });
        expect(
            await call("delete_moves", { moves: [`mv_${own}`] }),
        ).toMatchObject({ ok: false, code: "expert_only" });
        expect(useAgentRequestStore.getState().active).toBeNull();
    });

    it("refuses when the move is renamed while the card is open", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const own = await ownMove(db);
        const card = await openCard(call, "delete_moves", {
            moves: [`mv_${own}`],
        });
        await renameTimeline({ db, timelineId: own, name: "Solo" });
        const group = await getCurrentUndoGroup(db);
        expect(await approve(card.id)).toMatchObject({
            status: "failed",
            result: { ok: false, code: "stale_revision", ids: [`mv_${own}`] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("the write checks the list again: a change after the card's check deletes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const own = await ownMove(db);
        const card = await openCard(call, "delete_moves", {
            moves: [`mv_${own}`],
        });
        // The card's check, its dry run and the command's own plan pass, then the move changes
        // before the write starts
        const step = vi
            .spyOn(history, "transactionWithHistory")
            .mockImplementationOnce(async (...args) => {
                // Straight to the table: an edit of the person's would be caught earlier, by the
                // show's revision
                await db
                    .update(schema.timelines)
                    .set({ name: "Solo" })
                    .where(eq(schema.timelines.id, own));
                return await transactionWithHistory(...args);
            });
        const group = await getCurrentUndoGroup(db);
        expect(await approve(card.id)).toMatchObject({
            status: "failed",
            result: { ok: false, code: "stale_revision", ids: [`mv_${own}`] },
        });
        expect(step.mock.calls[0]![1]).toBe("deleteMoves");
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(
            (await moveEdits.readMoves(db)).moves.some((m) => m.id === own),
        ).toBe(true);
    });

    it("tells the person why when they approve after switching to Basic or isolating a move", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const own = await ownMove(db);
        const isolate = async () =>
            useTimelineSelectionStore.setState({
                isolation: {
                    timelineId: await moveOver(db, 17, 25),
                    start: 17,
                    end: 25,
                    restore: { startBeat: 17, playheadBeat: 25 },
                },
            });
        for (const [change, code, message] of [
            [
                () => useEditorModeStore.setState({ mode: "basic" }),
                "expert_only",
                "Switch to Expert mode first.",
            ],
            [isolate, "edit_refused", "Leave isolation first."],
        ] as const) {
            const card = await openCard(call, "delete_moves", {
                moves: [`mv_${own}`],
            });
            await change();
            const group = await getCurrentUndoGroup(db);
            expect(await approve(card.id)).toMatchObject({
                status: "failed",
                result: { ok: false, code },
            });
            expect(useAgentRequestStore.getState().lastNotice?.message).toBe(
                message,
            );
            expect(await getCurrentUndoGroup(db)).toBe(group);
            useEditorModeStore.setState({ mode: "expert" });
            useTimelineSelectionStore.getState().reset();
        }
    });
});

describeDbTests("delete_pages", (it) => {
    it("deletes pages only after the person approves a card listing them", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const page2 = await pageStarting(db, 9);
        const page4 = await pageStarting(db, 25);

        await expectSameEdit(
            db,
            () => deletePageFlags({ db, pageIds: new Set([page2]) }),
            async () => {
                const card = await openCard(call, "delete_pages", {
                    pages: [`pg_${page2}`],
                    moves: "keep",
                });
                expect(card.lines).toEqual(["Page 2 · 8 counts"]);
                return (await approve(card.id)).result;
            },
        );
        await performUndo(db);

        await expectSameEdit(
            db,
            () =>
                deletePagesWithMoves({ db, pageIds: new Set([page2, page4]) }),
            async () => {
                const card = await openCard(call, "delete_pages", {
                    pages: [`pg_${page4}`, `pg_${page2}`],
                    moves: "delete",
                });
                // Each page, in show order, then everyone whose motion on it goes
                const pageLines = card.lines.filter((l) =>
                    l.startsWith("Page"),
                );
                expect(pageLines).toEqual([
                    expect.stringMatching(
                        /^Page 2 · 8 counts · its moves and holds for \d+ performers$/,
                    ),
                    expect.stringMatching(
                        /^Page 4 · 8 counts · its moves and holds for \d+ performers$/,
                    ),
                ]);
                expect(card.lines[1]).toBe("B1 · Baritone");
                return (await approve(card.id)).result;
            },
        );
    });

    it("refuses when a listed page changes while the card is open", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const page2 = await pageStarting(db, 9);
        const card = await openCard(call, "delete_pages", {
            pages: [`pg_${page2}`],
            moves: "keep",
        });
        await movePageFlag({ db, pageId: page2, beat: 19 });
        const group = await getCurrentUndoGroup(db);
        expect(await approve(card.id)).toMatchObject({
            status: "failed",
            result: { ok: false, code: "stale_revision" },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("a dry run refuses a list that has changed, as the write does", async ({
        db,
        marchersAndPages: _,
    }) => {
        await openShow(db);
        const page2 = await pageStarting(db, 9);
        const expected = await pageDeleteSnapshots(db, [page2], "keep");
        const dry = async () =>
            (
                await runCommand(
                    deletePagesCommand,
                    { pages: [page2], moves: "keep", expected },
                    { surface: "agent", db, dryRun: true },
                )
            ).result;
        expect(await dry()).toMatchObject({ ok: true, dryRun: true });
        await movePageFlag({ db, pageId: page2, beat: 19 });
        expect(await dry()).toMatchObject({
            ok: false,
            code: "stale_revision",
            param: "pages",
        });
    });

    it("lists the holds that go with a page's moves, and refuses when one is added while the card is open", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShow(db);
        const page3 = await pageStarting(db, 17);
        const hold = (performers: number[]) =>
            runCommand(
                setHoldCommand,
                { performers, when: { pages: [page3] } },
                { surface: "agent", db },
            );
        await hold([1]);
        await timelineResolverSettled();
        const card = await openCard(call, "delete_pages", {
            pages: [`pg_${page3}`],
            moves: "delete",
        });
        expect(card.lines).toContain("T1 · Trumpet · their hold");
        expect(card.lines).not.toContain("T2 · Trumpet · their hold");

        await hold([2]);
        const group = await getCurrentUndoGroup(db);
        expect(await approve(card.id)).toMatchObject({
            status: "failed",
            result: { ok: false, code: "stale_revision" },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await pageStarting(db, 17)).toBe(page3);
    });
});

describeDbTests("every new tool", (it) => {
    it("refuses while playing, in Preview, and on an old revision", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call, pg } = await openShow(db);
        const move = `mv_${await moveOver(db, 9, 17)}`;
        const calls: [string, Record<string, unknown>][] = [
            ["edit_pages", { pages: [await pg(9)], subset: true }],
            ["move_page_flag", { page: await pg(9), by_counts: 1 }],
            ["split_marchers_out", { move, performers: ["m_1"] }],
            ["retime_move", { move, by_counts: 1 }],
            ["rename_move", { move, name: "A" }],
            ["delete_moves", { moves: [move] }],
            ["delete_pages", { pages: [await pg(9)], moves: "keep" }],
        ];
        const group = await getCurrentUndoGroup(db);
        for (const [tool, args] of calls) {
            useIsPlayingStore.setState({ isPlaying: true });
            expect(await call(tool, args), tool).toMatchObject({
                ok: false,
                code: "playing",
            });
            useIsPlayingStore.setState({ isPlaying: false });
            usePreviewModeStore.setState({ isPreview: true });
            expect(await call(tool, args), tool).toMatchObject({
                ok: false,
                code: "read_only_view",
            });
            usePreviewModeStore.setState({ isPreview: false });
            if (tool.startsWith("delete_")) continue; // the card checks its own list
            expect(
                await call(tool, {
                    ...args,
                    expect_revision: showRevision() - 1,
                }),
                tool,
            ).toMatchObject({ ok: false, code: "stale_revision" });
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});
