import { afterEach, beforeEach, expect, onTestFinished, vi } from "vitest";
import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { sql } from "drizzle-orm";
import { createResolver, type SpanInfo } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import { readBasicRows } from "@/db-functions/basicRows";
import {
    afterHistoryCommit,
    performRedo,
    performUndo,
    resetTimelineChangeLog,
    transactionWithHistory,
} from "@/db-functions/history";
import { timelineBatchesDelivered } from "@/db-functions/timelineChanges";
import { readHeldMarks } from "@/db-functions/timelineHeldMarks";
import { readPageGrid } from "@/db-functions/timelineRipple";
import type { DbTransaction } from "@/db-functions/types";
import { stepPageFlag } from "@/db-functions/pageFlags";
import { useBasicRows } from "@/hooks/queries/useBasicRows";
import {
    queueHistoryAction,
    setHistoryPerformer,
} from "@/shortcuts/handlers/historyQueue";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readMarcherStates } from "../marcherState";
import { transformMarchersInSelection } from "../timelineCoordinateWrites";
import { readTimelineTables } from "../timelineRows";
import { createTimelineViewsCheck } from "../timelineViewsCheck";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "../timelineStore";
import {
    useHeldMarksHost,
    useHeldMarksStore,
    useSelectionStateReads,
} from "../useHeldMarks";
import {
    readStoredTimelineMemberships,
    useTimelineSelectionHost,
} from "../useTimelineSelectionHost";
import {
    currentTimelineViewTables,
    readTimelineViewTables,
    useTimelineTracksState,
} from "../useTimelineTracks";
import {
    makeSteps,
    mulberry32,
    settled,
    type Rand,
} from "./randomTimelineEdits";
import { referenceClipTracks } from "./referenceClipTracks";

// These tests convert the show themselves
keepFixturesInPageMode("its tests convert the show themselves");

/** While on, the timeline views can't read the show: a dropped connection, a file gone for a moment */
const reads = vi.hoisted(() => ({ fail: false }));
vi.mock("@/db-functions/history", async (importOriginal) => {
    const history =
        await importOriginal<typeof import("@/db-functions/history")>();
    return {
        ...history,
        withTimelineWriteLock: <T,>(read: () => Promise<T>) =>
            history.withTimelineWriteLock(async () => {
                if (reads.fail) throw new Error("couldn't read");
                return await read();
            }),
    };
});

/**
 * The views keep what an edit can't have changed: rows of tables its change-log batch doesn't
 * name, and what was worked out from the spans while nobody's changed (`spansVersion`). After every
 * random edit, undo, redo, refusal and write outside the wrapper, these tests hold what the views
 * show to the tables, read again and worked out from nothing.
 */

const SEEDS = Number(process.env.TIMELINE_VIEWS_SEEDS ?? 3);
const STEPS = Number(process.env.TIMELINE_VIEWS_STEPS ?? 40);

beforeEach(() => {
    for (const level of ["log", "info", "debug", "warn", "error"] as const)
        vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
    reads.fail = false;
    useTimelineSelectionStore.getState().reset();
    stopTimelineResolver();
    vi.restoreAllMocks();
});

const start = async (db: DbConnection) => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
};

/** Every id a random edit can give a marcher: the views are asked for all of them, there or not. */
const useViews = (db: DbConnection, ids: readonly number[]) => {
    const tracks = useTimelineTracksState({ database: db, enabled: true });
    useTimelineSelectionHost(db, true);
    useHeldMarksHost(db, true);
    const reads = useSelectionStateReads(ids);
    const basicRows = useBasicRows(true);
    const stored = useTimelineSelectionStore((s) => s.storedTimelines);
    return { tracks, reads, basicRows, stored, queryClient: useQueryClient() };
};
type Views = ReturnType<typeof useViews>;

/** What the views should show: everything read from the tables now, and built from that alone. */
const fresh = async (db: DbConnection, ids: readonly number[]) => {
    const { snapshot } = await readTimelineTables(db);
    const resolver = createResolver(snapshot);
    const known = new Set(resolver.marcherIds());
    const spansOf = (id: number): SpanInfo[] =>
        known.has(id) ? resolver.spanInfos(id) : [];
    return {
        spans: ids.map(spansOf),
        tracks: referenceClipTracks({
            tables: await readTimelineViewTables(db),
            spansOf,
        }),
        reads: readMarcherStates(ids, spansOf, await readHeldMarks(db)),
        basicRows: await readBasicRows(db),
        stored: await readStoredTimelineMemberships(db),
    };
};
type Fresh = Awaited<ReturnType<typeof fresh>>;

const expectFresh = (views: Views, expected: Fresh) => {
    expect(views.tracks.current).toBe(true);
    expect(views.tracks.tracks).toEqual(expected.tracks);
    expect(views.reads).toEqual(expected.reads);
    expect(views.basicRows.isPlaceholderData).toBe(false);
    expect(views.basicRows.data).toEqual(expected.basicRows);
    expect(views.stored).toEqual(expected.stored);
    expect(useHeldMarksStore.getState().version).toBe(
        useTimelineResolverStore.getState().version,
    );
};

/**
 * Steps that commit and then fail before anyone is told. When only names changed the change log
 * has nothing of it, so `allHeard` can't tell.
 */
const UNTOLD: ReadonlySet<string> = new Set([
    "failingCallback",
    "undoFailsAfterCommit",
]);

/** Nothing the views can't have heard of: every batch came, and no write waits in the log. */
const allHeard = async (db: DbConnection) => {
    const [row] = (await db.all(
        sql`SELECT count(*) FROM timeline_change_log`,
    )) as unknown[];
    return timelineBatchesDelivered() && Object.values(row as object)[0] === 0;
};

type Steps = ReturnType<typeof makeSteps>["wrapped"];

/** One arrow press as the shortcut saves it, from where the marchers are drawn now. */
const pressArrow = async (
    db: DbConnection,
    marcherIds: readonly number[],
    by: number,
) =>
    await transformMarchersInSelection({
        db,
        marcherIds,
        transform: (at) => at.map((p) => ({ ...p, x: p.x + by })),
        quiet: true,
    });

/** The edits as the shortcuts send them: arrow and undo presses, some before the last has landed. */
const makeQueuedSteps = (db: DbConnection, rand: Rand, wrapped: Steps) => {
    const int = (lo: number, hi: number) =>
        lo + Math.floor(rand() * (hi - lo + 1));
    const pages = async () => {
        const { pages } = await db.transaction((tx) =>
            readPageGrid(tx as unknown as DbTransaction),
        );
        return pages.slice(1);
    };
    /** Picks who the arrows move, and on which page; each press is a save and an undo step */
    const arrow = async () => {
        const all = await pages();
        const page = all[int(0, all.length - 1)]!;
        useTimelineSelectionStore.getState().selectRange(page.start, page.end);
        const marcherIds = (await db.select().from(schema.marchers).all())
            .map((m) => m.id)
            .filter(() => rand() < 0.3);
        const by = rand() * 20 - 10;
        return () => pressArrow(db, marcherIds, by);
    };
    const flag = async () => {
        const all = await pages();
        const pageId = all[int(0, all.length - 1)]!.id;
        const by = rand() < 0.5 ? -1 : 1;
        return () => stepPageFlag({ db, pageId, by });
    };
    /** Everything asked for has been written or refused */
    const finished = async (asked: readonly Promise<unknown>[]) => {
        const all = await Promise.all(asked.map(settled));
        if (all.includes(false)) throw new Error("one was refused");
    };
    return {
        /** A held arrow: a press while the one before is being saved is dropped */
        arrowsInTurn: async () => {
            const press = await arrow();
            for (let i = int(1, 5); i > 0; i--) await press();
        },
        /** The on-screen arrows and other quick edits: every press is saved, in turn */
        arrowsAtOnce: async () => {
            const press = await arrow();
            const asked: Promise<unknown>[] = [];
            for (let i = int(2, 5); i > 0; i--) {
                const sent = press();
                // A refusal before the last is sent waits for `finished` to report it
                sent.catch(() => undefined);
                asked.push(sent);
                if (rand() < 0.3)
                    await new Promise((resolve) =>
                        setTimeout(resolve, rand() * 5),
                    );
            }
            await finished(asked);
        },
        undoTwiceThenFlags: async () => {
            const moves = [await flag(), await flag()];
            await finished([
                queueHistoryAction("undo"),
                queueHistoryAction("undo"),
                ...moves.map((move) => move()),
                ...(rand() < 0.5 ? [queueHistoryAction("undo")] : []),
            ]);
        },
        arrowsBetween: async () => {
            const move = await flag();
            const press = await arrow();
            await finished([
                queueHistoryAction("undo"),
                press(),
                press(),
                queueHistoryAction("undo"),
                move(),
                queueHistoryAction("redo"),
            ]);
        },
        /** Edits asked for without waiting for the ones before them */
        atOnce: async () => {
            const steps = Object.values(wrapped);
            await finished(
                Array.from({ length: int(2, 4) }, () =>
                    steps[int(0, steps.length - 1)]!(),
                ),
            );
        },
    };
};

describeDbTests("the timeline views after an edit", (it) => {
    const seen = { sameSpans: 0, otherSpans: 0, unheard: 0 };
    /** How often each kind of step went through */
    const landed: Record<string, number> = {};

    it.for(Array.from({ length: SEEDS }, (_, i) => i + 1))(
        "seed %i: show what the tables say",
        { timeout: 180_000 },
        async (seed, { db, wrapper, marchersAndPages: _ }) => {
            await start(db);
            onTestFinished(
                setHistoryPerformer(async (direction) => {
                    const { success } = await (direction === "undo"
                        ? performUndo(db)
                        : performRedo(db));
                    return success;
                }),
            );
            const ids = Array.from({ length: 40 }, (_, i) => i + 1);
            const { result } = renderHook(() => useViews(db, ids), {
                wrapper,
            });
            result.current.queryClient.setDefaultOptions({
                queries: { retry: false },
            });
            const check = createTimelineViewsCheck(
                db,
                result.current.queryClient,
            );
            const rand = mulberry32(seed * 104729);
            const { wrapped, bypassing } = makeSteps(db, rand);
            const rename = () =>
                transactionWithHistory(db, "rename", (tx) =>
                    tx.run(
                        sql`UPDATE timelines SET name = ${`N${rand()}`} WHERE id = (SELECT min(id) FROM timelines)`,
                    ),
                );
            // The views can't read what an edit left; then one that may change none of their rows
            const unread = async () => {
                reads.fail = true;
                try {
                    await transactionWithHistory(db, "layers", (tx) =>
                        tx.run(
                            sql`UPDATE timeline_assignments SET layer = layer + 1 WHERE id = (SELECT max(id) FROM timeline_assignments)`,
                        ),
                    );
                    // Past the reads the edit set off
                    await new Promise((resolve) => setTimeout(resolve, 20));
                } finally {
                    reads.fail = false;
                }
                await transactionWithHistory(db, "places", (tx) =>
                    tx.run(
                        rand() < 0.5
                            ? sql`UPDATE timeline_slot_destinations SET x = x + 1`
                            : sql`UPDATE marchers SET home_x = coalesce(home_x, 0) + 1`,
                    ),
                );
            };
            const usual = {
                ...wrapped,
                ...makeQueuedSteps(db, rand, wrapped),
                rename,
                unread,
            };
            const pool = [
                ...Object.entries(usual),
                ...Object.entries(usual),
                ...Object.entries(usual),
                ...Object.entries(bypassing),
            ];
            let last = await fresh(db, ids);
            await waitFor(() => expectFresh(result.current, last));
            let before = useTimelineResolverStore.getState();
            const done: string[] = [];
            for (let i = 0; i < STEPS; i++) {
                const [name, run] = pool[Math.floor(rand() * pool.length)]!;
                done.push(name);
                await act(async () => {
                    if (await settled(run()))
                        landed[name] = (landed[name] ?? 0) + 1;
                    await timelineResolverSettled();
                });
                const expected = await fresh(db, ids);
                if (UNTOLD.has(name) || !(await allHeard(db))) {
                    // A write nobody was told of: opening the show again is what mends it
                    seen.unheard++;
                    await act(async () => {
                        await resetTimelineChangeLog(db);
                        await timelineResolverSettled();
                    });
                }
                await waitFor(() => expectFresh(result.current, expected), {
                    timeout: 3000,
                }).catch((error: unknown) => {
                    throw new Error(
                        `seed ${seed}, after ${done.slice(-4).join(", ")}`,
                        { cause: error },
                    );
                });
                // The check development builds run agrees
                expect(await check()).toEqual([]);
                const now = useTimelineResolverStore.getState();
                if (
                    now.resolver === before.resolver &&
                    now.spansVersion === before.spansVersion
                ) {
                    seen.sameSpans++;
                    expect(expected.spans).toEqual(last.spans);
                } else seen.otherSpans++;
                before = now;
                last = expected;
            }
        },
    );

    it("the seeds kept the spans, changed them, and lost writes", ({
        skip,
    }) => {
        if (SEEDS * STEPS < 120 || seen.sameSpans === 0) skip();
        expect(seen.sameSpans).toBeGreaterThan(20);
        expect(seen.otherSpans).toBeGreaterThan(20);
        expect(seen.unheard).toBeGreaterThan(5);
        if (process.env.TIMELINE_VIEWS_SEEDS)
            process.stdout.write(`${JSON.stringify({ seen, landed })}\n`);
    });

    it.for([
        {
            // Touches none of the rows the views read
            next: "slots",
            edit: sql`UPDATE timeline_slot_destinations SET x = x + 1`,
        },
        {
            // Isn't in the change log at all
            next: "a move's name",
            edit: sql`UPDATE timelines SET name = 'Renamed'`,
        },
    ])(
        "read their rows again after an edit whose batch was lost, then $next",
        async ({ next, edit }, { db, wrapper, marchersAndPages: _ }) => {
            await start(db);
            const { result } = renderHook(() => useViews(db, []), { wrapper });
            await waitFor(async () =>
                expectFresh(result.current, await fresh(db, [])),
            );
            // Commits, and its batch never comes
            await act(async () => {
                await settled(
                    transactionWithHistory(db, "lost", async (tx) => {
                        await tx.run(
                            sql`UPDATE timeline_assignments SET layer = layer + 1`,
                        );
                        afterHistoryCommit(() => {
                            throw new Error("callback");
                        });
                    }),
                );
            });
            await act(async () => {
                await transactionWithHistory(db, next, (tx) => tx.run(edit));
            });
            const basicRows = await readBasicRows(db);
            expect(basicRows.some((row) => row.layer > 0)).toBe(true);
            await waitFor(() =>
                expect(result.current.basicRows.data).toEqual(basicRows),
            );
        },
    );

    it("Basic's rows that couldn't be read are read again by any edit", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        await start(db);
        const { result } = renderHook(() => useViews(db, []), { wrapper });
        await waitFor(async () =>
            expectFresh(result.current, await fresh(db, [])),
        );
        result.current.queryClient.setDefaultOptions({
            queries: { retry: false },
        });
        // One the change log tells of, and one only the display version does
        for (const next of [
            sql`UPDATE timeline_slot_destinations SET x = x + 1`,
            sql`UPDATE timelines SET name = 'renamed' WHERE id = (SELECT min(id) FROM timelines)`,
        ]) {
            reads.fail = true;
            await act(() =>
                transactionWithHistory(db, "layers", (tx) =>
                    tx.run(
                        sql`UPDATE timeline_assignments SET layer = layer + 1`,
                    ),
                ),
            );
            await waitFor(() =>
                expect(result.current.basicRows.isError).toBe(true),
            );
            expect(result.current.basicRows.data).toBeUndefined();
            reads.fail = false;
            // Neither changes a row Basic reads
            await act(() =>
                transactionWithHistory(db, "next", (tx) => tx.run(next)),
            );
            await waitFor(async () =>
                expectFresh(result.current, await fresh(db, [])),
            );
        }
        // Once they are read, such an edit reads nothing again
        const { data } = result.current.basicRows;
        await act(() =>
            transactionWithHistory(db, "slots", (tx) =>
                tx.run(sql`UPDATE timeline_slot_destinations SET x = x + 1`),
            ),
        );
        expect(result.current.basicRows.data).toBe(data);
        expect(result.current.basicRows.isFetching).toBe(false);
    });

    it("an edit of where people go, its undo and redo keep the rows and the reads they had", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        await start(db);
        const ids = (await db.select().from(schema.marchers).all()).map(
            (m) => m.id,
        );
        const { result } = renderHook(() => useViews(db, ids), { wrapper });
        await waitFor(async () =>
            expectFresh(result.current, await fresh(db, ids)),
        );
        const before = result.current;
        const { version } = useTimelineResolverStore.getState();
        for (const run of [
            () =>
                transactionWithHistory(db, "slots", (tx) =>
                    tx.run(
                        sql`UPDATE timeline_slot_destinations SET x = x + 1`,
                    ),
                ),
            () => performUndo(db),
            () => performRedo(db),
        ])
            await act(async () => void (await run()));
        expect(useTimelineResolverStore.getState().version).toBe(version + 3);
        await waitFor(async () =>
            expectFresh(result.current, await fresh(db, ids)),
        );
        expect(result.current.tracks.tracks).toBe(before.tracks.tracks);
        expect(result.current.reads).toBe(before.reads);
        expect(result.current.stored).toBe(before.stored);
        expect(result.current.basicRows.data).toBe(before.basicRows.data);
    });

    it("show every arrow press while the ones before it are being saved, and each one undone", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        await start(db);
        const ids = (await db.select().from(schema.marchers).all()).map(
            (m) => m.id,
        );
        const { result } = renderHook(() => useViews(db, ids), { wrapper });
        const agrees = () =>
            waitFor(async () =>
                expectFresh(result.current, await fresh(db, ids)),
            );
        await agrees();
        const steps = async () =>
            new Set(
                (await db.select().from(schema.history_undo).all()).map(
                    (row) => row.history_group,
                ),
            ).size;
        const { pages } = await db.transaction((tx) =>
            readPageGrid(tx as unknown as DbTransaction),
        );
        const { start: from, end } = pages[1]!;
        useTimelineSelectionStore.getState().selectRange(from, end);
        const before = await steps();
        await act(() =>
            Promise.all(
                [3, 5, 7, 9].map((by) => pressArrow(db, ids.slice(0, 2), by)),
            ),
        );
        // A save and an undo step per press, as without waiting for each other
        expect(await steps()).toBe(before + 4);
        await agrees();
        for (let left = 3; left >= 0; left--) {
            await act(async () => void (await performUndo(db)));
            expect(await steps()).toBe(before + left);
            await agrees();
        }
        for (let i = 0; i < 4; i++)
            await act(async () => void (await performRedo(db)));
        await agrees();
    });

    it("the development check names what the views hold that the tables don't", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        await start(db);
        const { result } = renderHook(() => useViews(db, []), { wrapper });
        await waitFor(async () =>
            expectFresh(result.current, await fresh(db, [])),
        );
        const check = createTimelineViewsCheck(db, result.current.queryClient);
        expect(await check()).toEqual([]);
        const [row] = currentTimelineViewTables(db)!.assignments as {
            layer: number;
        }[];
        row!.layer += 1;
        result.current.basicRows.data![0]!.layer += 1;
        expect(await check()).toEqual([
            "the rows the tracks are built from",
            "Basic's rows",
        ]);
        // A write nobody was told of yet isn't the views' fault
        await db.run(sql`UPDATE marchers SET home_x = home_x + 1`);
        expect(await check()).toEqual([]);
    });
});
