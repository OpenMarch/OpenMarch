import { afterEach, describe, expect, it as plainIt } from "vitest";
import { and, eq } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import type Page from "@/global/classes/Page";
import { convertPagesToTimeline } from "@/test/convertPages";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { createTimelineHost } from "@/timeline/timelineHost";
import { readTimelineTables } from "@/timeline/timelineRows";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    forEditAskedNow,
    getUndoStackLength,
    performHistoryAction,
    performUndo,
    runAgentStep,
    transactionWithHistory,
} from "../history";
import { resetHistorySteps } from "../historySteps";
import { deletePages } from "../page";
import { deletePagesWithMoves } from "../pageDelete";
import { addPageFlag, deletePageFlags } from "../pageFlags";
import { createMarchers, deleteMarchers } from "../marcher";
import { moveMarchersInTarget, moveMarchersOnPage } from "../timelineMoves";
import { pageForEndBeat, timelineHistoryFocus } from "../timelineHistoryFocus";
import { splitMarchersIntoNewMove } from "../timelineSplitMoves";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import type Marcher from "@/global/classes/Marcher";

// P7.17: these tests set up timeline mode themselves
keepFixturesInPageMode(
    "its tests convert the show or write timeline rows themselves",
);

/**
 * Undo and redo in timeline mode (docs/timeline/phases/07-page-parity.md P7.13): the page to jump
 * to and the marchers to select come from the action's timeline change batch, and the resolver
 * store follows the action. On a converted `marchersAndPages` show: page 0 plus six pages, one
 * page move per page N ≥ 1.
 */

afterEach(() => {
    stopTimelineResolver();
    setSelectedMarchers([]);
    // Kept by undo group, which starts from 1 again in the next test's show
    resetHistorySteps();
});

const select = (ids: readonly number[]) =>
    setSelectedMarchers(ids.map((id) => ({ id }) as Marcher));

/** Converts the show, starts the store, and returns the pages. */
const setUp = async (db: DbConnection): Promise<Page[]> => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
    const { pages } = await readShowTiming(db);
    return [...pages].sort((a, b) => a.order - b.order);
};

const marcherIds = async (db: DbConnection) =>
    (await db.select({ id: schema.marchers.id }).from(schema.marchers).all())
        .map((m) => m.id)
        .sort((a, b) => a - b);

/** The store's positions equal a fresh cold build's at every page end and mid-page. */
const expectStoreMatchesColdBuild = async (
    db: DbConnection,
    pages: readonly Page[],
) => {
    await timelineResolverSettled();
    const store = useTimelineResolverStore.getState().resolver;
    expect(store, "the resolver store is ready").not.toBeNull();
    const cold = createTimelineHost(await readTimelineTables(db)).resolver;
    expect([...store!.marcherIds()]).toEqual([...cold.marcherIds()]);
    const beats = pages.flatMap((p) => [pageEndBeat(p), pageEndBeat(p) - 0.5]);
    for (const id of cold.marcherIds())
        for (const beat of beats)
            expect(
                store!.positionAt(id, beat),
                `marcher ${id} at ${beat}`,
            ).toEqual(cold.positionAt(id, beat));
};

describeDbTests("undo and redo in timeline mode", (it) => {
    it("tells whether there was anything to undo or redo, counting an edit that hasn't settled yet (#223)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a] = await marcherIds(db);
        const empty = await performHistoryAction("redo", db);
        expect(empty.nothingToDo).toBe(true);

        // Undo pressed while the move is still being written: it waits its turn and undoes it
        const move = moveMarchersOnPage({
            db,
            page: pages[2]!,
            moves: [{ marcherId: a!, x: 10, y: 20 }],
        });
        const undo = await performHistoryAction("undo", db);
        await move;
        expect(undo.nothingToDo).toBe(false);
        expect(undo.pageIdToGoTo).toBe(pages[2]!.id);

        const redo = await performHistoryAction("redo", db);
        expect(redo.nothingToDo).toBe(false);
        expect((await performHistoryAction("redo", db)).nothingToDo).toBe(true);
    });

    it("a move on page N: undo and redo go to page N and select the moved marchers", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b] = await marcherIds(db);
        const page = pages[3]!;
        await moveMarchersOnPage({
            db,
            page,
            moves: [
                { marcherId: a!, x: 123.5, y: 45 },
                { marcherId: b!, x: -20, y: 70.25 },
            ],
        });
        await timelineResolverSettled();
        const moved = useTimelineResolverStore
            .getState()
            .resolver!.positionAt(a!, pageEndBeat(page));
        expect(moved).toEqual([123.5, 45]);

        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[0]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(page.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([a, b]));
        // No timeline React Query keys to invalidate
        expect(
            undo.queriesToInvalidate!.some((key) =>
                String(key[0]).startsWith("timeline"),
            ),
        ).toBe(false);
        await expectStoreMatchesColdBuild(db, pages);
        expect(
            useTimelineResolverStore
                .getState()
                .resolver!.positionAt(a!, pageEndBeat(page)),
        ).not.toEqual(moved);

        const redo = await performHistoryAction("redo", db, {
            currentPageId: pages[1]!.id,
        });
        expect(redo.pageIdToGoTo).toBe(page.id);
        expect(redo.marcherIdsToSelect).toEqual(new Set([a, b]));
        await expectStoreMatchesColdBuild(db, pages);
        expect(
            useTimelineResolverStore
                .getState()
                .resolver!.positionAt(a!, pageEndBeat(page)),
        ).toEqual(moved);
    });

    it("stays on the current page when the action changed it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a] = await marcherIds(db);
        const page = pages[2]!;
        await moveMarchersOnPage({
            db,
            page,
            moves: [{ marcherId: a!, x: 1, y: 2 }],
        });
        const undo = await performHistoryAction("undo", db, {
            currentPageId: page.id,
        });
        expect(undo.pageIdToGoTo).toBe(page.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([a]));
    });

    it("selects who was selected as the edit was made, those it didn't move too, on undo and redo", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b, c] = await marcherIds(db);
        const move = (id: number, x: number) =>
            moveMarchersOnPage({
                db,
                page: pages[2]!,
                moves: [{ marcherId: id, x, y: 2 }],
            });
        // One marcher, then three of whom only the middle one moves (Distribute)
        select([a!]);
        await move(a!, 1);
        select([a!, b!, c!]);
        await move(b!, 5);
        // What's selected since doesn't matter, nor does the page
        select([]);
        const from = { currentPageId: pages[0]!.id };
        const act = async (type: "undo" | "redo") => {
            const { pageIdToGoTo, marcherIdsToSelect } =
                await performHistoryAction(type, db, from);
            expect(pageIdToGoTo).toBe(pages[2]!.id);
            return marcherIdsToSelect;
        };
        expect(await act("undo")).toEqual(new Set([a, b, c]));
        expect(await act("undo")).toEqual(new Set([a]));
        expect(await act("redo")).toEqual(new Set([a]));
        expect(await act("redo")).toEqual(new Set([a, b, c]));
    });

    it("selects the marchers an edit changed when they weren't all selected", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b, c] = await marcherIds(db);
        select([a!, c!]);
        await moveMarchersOnPage({
            db,
            page: pages[2]!,
            moves: [
                { marcherId: a!, x: 1, y: 2 },
                { marcherId: b!, x: 5, y: 2 },
            ],
        });
        const undo = await performHistoryAction("undo", db);
        expect(undo.marcherIdsToSelect).toEqual(new Set([a, b]));
    });

    it("selects the marchers changed on the page when one who wasn't selected changed on another", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b, c] = await marcherIds(db);
        select([a!, c!]);
        await transactionWithHistory(db, "onTwoPages", async (tx) => {
            for (const [id, page] of [
                [a!, 2],
                [b!, 3],
            ] as const) {
                const beat = pageEndBeat(pages[page]!);
                const [row] = await tx
                    .select({
                        transition: schema.timeline_assignments.transition_id,
                        slot: schema.timeline_assignments.slot_index,
                    })
                    .from(schema.timeline_assignments)
                    .where(
                        and(
                            eq(schema.timeline_assignments.marcher_id, id),
                            eq(schema.timeline_assignments.end_beat, beat),
                        ),
                    )
                    .all();
                await tx
                    .update(schema.timeline_slot_destinations)
                    .set({ x: 3 })
                    .where(
                        and(
                            eq(
                                schema.timeline_slot_destinations.transition_id,
                                row!.transition,
                            ),
                            eq(
                                schema.timeline_slot_destinations.slot_index,
                                row!.slot!,
                            ),
                        ),
                    );
            }
        });
        const undo = await performHistoryAction("undo", db);
        expect(undo.pageIdToGoTo).toBe(pages[2]!.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([a]));
    });

    it("selects who was selected as the edit was asked for, not as it was written", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b, c] = await marcherIds(db);
        select([a!, b!]);
        const asked = forEditAskedNow(db);
        // Someone else added while it waited
        select([a!, b!, c!]);
        await moveMarchersOnPage({
            db: asked,
            page: pages[2]!,
            moves: [{ marcherId: a!, x: 1, y: 2 }],
        });
        const undo = await performHistoryAction("undo", db);
        expect(undo.marcherIdsToSelect).toEqual(new Set([a, b]));
    });

    it("selects the marchers changed by an agent's edit, or by one from before the show was opened", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a, b] = await marcherIds(db);
        select([a!, b!]);
        const page = pages[2]!;
        await moveMarchersOnPage({
            db,
            page,
            moves: [{ marcherId: a!, x: 1, y: 2 }],
        });
        resetHistorySteps();
        const [row] = await db
            .select({ id: schema.timeline_slot_destinations.id })
            .from(schema.timeline_slot_destinations)
            .innerJoin(
                schema.timeline_assignments,
                and(
                    eq(
                        schema.timeline_assignments.transition_id,
                        schema.timeline_slot_destinations.transition_id,
                    ),
                    eq(
                        schema.timeline_assignments.slot_index,
                        schema.timeline_slot_destinations.slot_index,
                    ),
                ),
            )
            .where(
                and(
                    eq(schema.timeline_assignments.marcher_id, b!),
                    eq(schema.timeline_assignments.end_beat, pageEndBeat(page)),
                ),
            )
            .all();
        await runAgentStep(
            db,
            "agentMove",
            (tx) =>
                tx
                    .update(schema.timeline_slot_destinations)
                    .set({ x: 3 })
                    .where(eq(schema.timeline_slot_destinations.id, row!.id)),
            { agent: "Agent", label: "Move" },
        );
        const undoAgents = await performHistoryAction("undo", db);
        expect(undoAgents.marcherIdsToSelect).toEqual(new Set([b]));
        const undoOlder = await performHistoryAction("undo", db);
        expect(undoOlder.marcherIdsToSelect).toEqual(new Set([a]));
    });

    it("a home move goes to the first page", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [, b] = await marcherIds(db);
        await moveMarchersOnPage({
            db,
            page: pages[0]!,
            moves: [{ marcherId: b!, x: 3, y: 4 }],
        });
        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[4]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(pages[0]!.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([b]));
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("a marcher add: undo and redo stay on the current page and select the new marcher", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [created] = await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "N", drill_order: 1 },
            ],
        });
        const id = created!.id;

        // The add only gave it a home (C-12); a new marcher stands there on every page, so the
        // page you are on is kept rather than jumping to the first
        const middle = pages[3]!;
        const undo = await performHistoryAction("undo", db, {
            currentPageId: middle.id,
        });
        expect(undo.pageIdToGoTo).toBe(middle.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([id]));
        await expectStoreMatchesColdBuild(db, pages);
        expect(
            useTimelineResolverStore.getState().resolver!.marcherIds(),
        ).not.toContain(id);

        // With no current page, the earliest changed page
        const redo = await performHistoryAction("redo", db);
        expect(redo.pageIdToGoTo).toBe(pages[0]!.id);
        expect(redo.marcherIdsToSelect).toEqual(new Set([id]));
        await expectStoreMatchesColdBuild(db, pages);
        expect(
            useTimelineResolverStore.getState().resolver!.marcherIds(),
        ).toContain(id);
    });

    it("a marcher delete: undo stays on the current page and selects the restored marcher", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const [a] = await marcherIds(db);
        await deleteMarchers({ db, marcherIds: new Set([a!]) });
        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[4]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(pages[4]!.id);
        // Not the marcher whose slot the delete compacted into its place: only its slot changed (#935)
        expect(undo.marcherIdsToSelect).toEqual(new Set([a]));
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("a split: undo and redo select only the split-off marcher, not the one whose slot compaction renumbered (#935)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const page = pages[3]!;
        const all = await marcherIds(db);
        expect(all.length).toBeGreaterThanOrEqual(3);
        const l = schema.timelines;
        const pageMove = (await db.select().from(l).all()).find(
            (row) =>
                row.start_beat === pageEndBeat(pages[2]!) &&
                row.end_beat === pageEndBeat(page),
        )!;
        // The first marcher's slot is filled by the one in the last slot, whose slot index changes
        const [first] = all;
        await splitMarchersIntoNewMove({
            db,
            timelineId: pageMove.id,
            marcherIds: [first!],
        });

        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[0]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(page.id);
        expect(undo.marcherIdsToSelect).toEqual(new Set([first]));
        await expectStoreMatchesColdBuild(db, pages);

        const redo = await performHistoryAction("redo", db, {
            currentPageId: pages[0]!.id,
        });
        expect(redo.pageIdToGoTo).toBe(page.id);
        expect(redo.marcherIdsToSelect).toEqual(new Set([first]));
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("two splits off the same move, both undone: each undo selects only its marcher (#935)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const page = pages[2]!;
        const [a, b] = await marcherIds(db);
        const pageMoveId = async () =>
            (
                await db
                    .select()
                    .from(schema.timelines)
                    .where(
                        and(
                            eq(
                                schema.timelines.start_beat,
                                pageEndBeat(pages[1]!),
                            ),
                            eq(schema.timelines.end_beat, pageEndBeat(page)),
                        ),
                    )
                    .all()
            ).sort((x, y) => x.id - y.id)[0]!.id;
        await splitMarchersIntoNewMove({
            db,
            timelineId: await pageMoveId(),
            marcherIds: [a!],
        });
        await splitMarchersIntoNewMove({
            db,
            timelineId: await pageMoveId(),
            marcherIds: [b!],
        });

        const second = await performHistoryAction("undo", db, {
            currentPageId: page.id,
        });
        expect(second.pageIdToGoTo).toBe(page.id);
        expect(second.marcherIdsToSelect).toEqual(new Set([b]));
        const first = await performHistoryAction("undo", db, {
            currentPageId: page.id,
        });
        expect(first.pageIdToGoTo).toBe(page.id);
        expect(first.marcherIdsToSelect).toEqual(new Set([a]));
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("a change to a move's path selects everyone in it, on its page", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const page = pages[3]!;
        const t = schema.timeline_transitions;
        const transition = (await db.select().from(t).all()).find(
            (row) => row.end_beat === pageEndBeat(page),
        )!;
        await transactionWithHistory(db, "arcPageMove", async (tx) => {
            await tx
                .update(t)
                .set({ path_style: "arc", path_params: '{"bulge":0.2}' })
                .where(eq(t.id, transition.id))
                .run();
        });
        const assigned = new Set(
            (
                await db
                    .select({ marcher: schema.timeline_assignments.marcher_id })
                    .from(schema.timeline_assignments)
                    .where(
                        eq(
                            schema.timeline_assignments.transition_id,
                            transition.id,
                        ),
                    )
                    .all()
            ).map((r) => r.marcher),
        );
        expect(assigned.size).toBeGreaterThan(1);

        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[0]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(page.id);
        expect(undo.marcherIdsToSelect).toEqual(assigned);
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("two queued undo actions: each one's focus is read right after it, before the next runs", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const page = pages[pages.length - 1]!;
        const t = schema.timeline_transitions;
        // Edit 1 adds a marcher (a home only, C-12) and moves it on the last page
        const [created] = await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "N", drill_order: 1 },
            ],
        });
        const id = created!.id;
        await moveMarchersInTarget({
            db,
            target: {
                kind: "range",
                start: page.beats[0]!.index,
                end: pageEndBeat(page),
            },
            moves: [{ marcherId: id, x: 123, y: 456 }],
        });
        // Edit 2 changes the path of its move on the last page, which selects everyone in it
        const own = new Set(
            (
                await db
                    .select({
                        transition: schema.timeline_assignments.transition_id,
                    })
                    .from(schema.timeline_assignments)
                    .where(eq(schema.timeline_assignments.marcher_id, id))
                    .all()
            ).map((r) => r.transition),
        );
        const transition = (await db.select().from(t).all()).find(
            (row) => own.has(row.id) && row.end_beat === pageEndBeat(page),
        )!;
        expect(transition).toBeDefined();
        await transactionWithHistory(db, "arcPageMove", async (tx) => {
            await tx
                .update(t)
                .set({ path_style: "arc", path_params: '{"bulge":0.2}' })
                .where(eq(t.id, transition.id))
                .run();
        });

        // Queued back to back, as a quick double undo is
        const [first, second] = await Promise.all([
            performHistoryAction("undo", db, { currentPageId: pages[0]!.id }),
            performHistoryAction("undo", db, { currentPageId: pages[0]!.id }),
        ]);
        // Read after the first undo only: the new marcher is still in the move. Read after both,
        // it would be gone. The second undoes its move, which names only it.
        expect(first.pageIdToGoTo).toBe(page.id);
        expect(first.marcherIdsToSelect?.has(id)).toBe(true);
        expect(second.marcherIdsToSelect).toEqual(new Set([id]));
        await expectStoreMatchesColdBuild(db, pages);
    });

    it("when beats changed too, deleted rows place nothing; rows that still exist decide", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const page = pages[3]!;
        const [a] = await marcherIds(db);
        const t = (
            await db.select().from(schema.timeline_transitions).all()
        ).find((row) => row.end_beat === pageEndBeat(page))!;
        const gone = {
            id: 999,
            marcher: a!,
            transition: 998,
            slot: 0,
            start: 1,
            end: pageEndBeat(pages[5]!),
            layer: 1,
        };
        const batch = {
            changes: [
                // A deleted assignment: its beats are on the old grid
                {
                    table: "assignments" as const,
                    rowId: gone.id,
                    before: gone,
                    after: null,
                },
                // A destination that still exists, in page 3's move
                {
                    table: "slot_destinations" as const,
                    rowId: t.id,
                    before: { transition: t.id, slot: 0, x: 0, y: 0 },
                    after: { transition: t.id, slot: 0, x: 1, y: 1 },
                },
            ],
        };
        const slot0 = (
            await db.select().from(schema.timeline_assignments).all()
        ).find((r) => r.transition_id === t.id && r.slot_index === 0)!;

        const withoutBeats = await timelineHistoryFocus(db, batch);
        expect([...withoutBeats.marcherIdsByPageId.keys()]).toEqual([
            page.id,
            pages[5]!.id,
        ]);

        const withBeats = await timelineHistoryFocus(db, batch, {
            beatsChanged: true,
        });
        expect([...withBeats.marcherIdsByPageId.keys()]).toEqual([page.id]);
        expect(withBeats.pageIdToGoTo).toBe(page.id);
        expect(withBeats.marcherIdsToSelect).toEqual(
            new Set([slot0.marcher_id]),
        );
    });

    // #1551 (owner decision 2026-12-12): an undo that brings back exactly one deleted page goes to
    // that page; one that brings back several keeps the rule, the earliest changed page
    for (const from of ["page 1", "the page before it", "no page"] as const)
        it(`a single page delete with its moves: undo from ${from} goes to the restored page; redo to the page before it (#1551)`, async ({
            db,
            marchersAndPages: _,
        }) => {
            const pages = await setUp(db);
            const deleted = pages[3]!;
            const before = pages[2]!;
            await deletePagesWithMoves({ db, pageIds: new Set([deleted.id]) });
            await timelineResolverSettled();
            const currentPageId = {
                "page 1": pages[1]!.id,
                "the page before it": before.id,
                "no page": undefined,
            }[from];

            // The page before shrinks back and the deleted page and its move return; the
            // restored page wins over the earliest changed page and over the current page
            const undo = await performHistoryAction("undo", db, {
                currentPageId,
            });
            expect(undo.pageIdToGoTo).toBe(deleted.id);
            const restoredMove = (
                await db.select().from(schema.timeline_assignments).all()
            )
                .filter((r) => r.end_beat === pageEndBeat(deleted))
                .map((r) => r.marcher_id);
            expect(restoredMove.length).toBeGreaterThan(0);
            expect(undo.marcherIdsToSelect).toEqual(new Set(restoredMove));
            await expectStoreMatchesColdBuild(db, pages);

            // Redo deletes it again: the page before, which took its beats
            const redo = await performHistoryAction("redo", db, {
                currentPageId: deleted.id,
            });
            expect(redo.pageIdToGoTo).toBe(before.id);
            const { pages: after } = await readShowTiming(db);
            await expectStoreMatchesColdBuild(
                db,
                [...after].sort((a, b) => a.order - b.order),
            );
        });

    for (const everyone of [true, false])
        it(`a single page delete with ${everyone ? "everyone" : "one marcher"} selected: undo goes to the restored page and selects ${everyone ? "everyone" : "its move's marchers"}`, async ({
            db,
            marchersAndPages: _,
        }) => {
            const pages = await setUp(db);
            const deleted = pages[3]!;
            const ids = (await db.select().from(schema.marchers).all()).map(
                (m) => m.id,
            );
            const moved = new Set(
                (await db.select().from(schema.timeline_assignments).all())
                    .filter((r) => r.end_beat === pageEndBeat(deleted))
                    .map((r) => r.marcher_id),
            );
            expect(moved.size).toBeGreaterThan(1);
            select(everyone ? ids : ids.slice(0, 1));
            await deletePagesWithMoves({ db, pageIds: new Set([deleted.id]) });
            await timelineResolverSettled();
            select([]);
            const undo = await performHistoryAction("undo", db, {
                currentPageId: pages[1]!.id,
            });
            expect(undo.pageIdToGoTo).toBe(deleted.id);
            expect(undo.marcherIdsToSelect).toEqual(
                everyone ? new Set(ids) : moved,
            );
        });

    it("a single page delete through deletePages: undo goes to the restored page (#1551)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const deleted = pages[3]!;
        await deletePages({ db, pageIds: new Set([deleted.id]) });
        await timelineResolverSettled();
        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[1]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(deleted.id);
        expect(undo.marcherIdsToSelect?.size).toBeGreaterThan(0);
    });

    it("a single flag delete (page rows only): undo goes to the restored page and leaves the selection alone (#1551)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        const deleted = pages[3]!;
        await deletePageFlags({ db, pageIds: new Set([deleted.id]) });
        await timelineResolverSettled();
        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[1]!.id,
        });
        expect(undo.pageIdToGoTo).toBe(deleted.id);
        expect(undo.marcherIdsToSelect).toBeUndefined();
    });

    it("a page add redone goes to the page it brings back (#1551)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        await addPageFlag({ db, beat: pageEndBeat(pages[3]!) - 1 });
        await timelineResolverSettled();
        const known = new Set(pages.map((p) => p.id));
        const added = (await readShowTiming(db)).pages.find(
            (p) => !known.has(p.id),
        )!;
        await performHistoryAction("undo", db, {
            currentPageId: pages[1]!.id,
        });
        const redo = await performHistoryAction("redo", db, {
            currentPageId: pages[1]!.id,
        });
        expect(redo.pageIdToGoTo).toBe(added.id);
    });

    for (const [label, picks] of [
        ["next to each other", [3, 4]],
        ["apart", [3, 5]],
    ] as const)
        it(`a bulk page delete (${label}): undo goes to the earliest changed page, not a restored one (#1551)`, async ({
            db,
            marchersAndPages: _,
        }) => {
            const pages = await setUp(db);
            const ids = picks.map((i) => pages[i]!.id);
            await deletePagesWithMoves({ db, pageIds: new Set(ids) });
            await timelineResolverSettled();

            const undo = await performHistoryAction("undo", db, {
                currentPageId: pages[1]!.id,
            });
            // The page before the first deleted page shrinks back: the ripple begins there
            expect(undo.pageIdToGoTo).toBe(pages[2]!.id);
            expect(undo.marcherIdsToSelect?.size).toBeGreaterThan(0);
            await expectStoreMatchesColdBuild(db, pages);
        });

    it("an empty undo stack changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await setUp(db);
        while ((await getUndoStackLength(db)) > 0) await performUndo(db);
        const undo = await performHistoryAction("undo", db, {
            currentPageId: pages[2]!.id,
        });
        expect(undo.pageIdToGoTo).toBeUndefined();
        expect(undo.marcherIdsToSelect).toBeUndefined();
    });
});

describe("pageForEndBeat", () => {
    const pages = [
        { id: 0, start: 0, end: 1 },
        { id: 7, start: 1, end: 5 },
        { id: 3, start: 5, end: 9 },
    ];
    plainIt("finds the page whose beats (start, end] hold the end beat", () => {
        expect(pageForEndBeat(pages, 1)?.id).toBe(0);
        expect(pageForEndBeat(pages, 2)?.id).toBe(7);
        expect(pageForEndBeat(pages, 5)?.id).toBe(7);
        expect(pageForEndBeat(pages, 6)?.id).toBe(3);
        expect(pageForEndBeat(pages, 9)?.id).toBe(3);
    });
    plainIt(
        "past the show's end is the last page; at or before beat 0 the first",
        () => {
            expect(pageForEndBeat(pages, 40)?.id).toBe(3);
            expect(pageForEndBeat(pages, 0)?.id).toBe(0);
            expect(pageForEndBeat([], 3)).toBeUndefined();
        },
    );
});
