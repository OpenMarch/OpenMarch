import { afterEach, beforeEach, expect, vi } from "vitest";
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
    transactionWithHistory,
} from "@/db-functions/history";
import { timelineBatchesDelivered } from "@/db-functions/timelineChanges";
import { readHeldMarks } from "@/db-functions/timelineHeldMarks";
import { useBasicRows } from "@/hooks/queries/useBasicRows";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readMarcherStates } from "../marcherState";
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
import { makeSteps, mulberry32, settled } from "./randomTimelineEdits";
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

/** Nothing the views can't have heard of: every batch came, and no write waits in the log. */
const allHeard = async (db: DbConnection) => {
    const [row] = (await db.all(
        sql`SELECT count(*) FROM timeline_change_log`,
    )) as unknown[];
    return timelineBatchesDelivered() && Object.values(row as object)[0] === 0;
};

describeDbTests("the timeline views after an edit", (it) => {
    const seen = { sameSpans: 0, otherSpans: 0, unheard: 0 };

    it.for(Array.from({ length: SEEDS }, (_, i) => i + 1))(
        "seed %i: show what the tables say",
        { timeout: 180_000 },
        async (seed, { db, wrapper, marchersAndPages: _ }) => {
            await start(db);
            const ids = Array.from({ length: 40 }, (_, i) => i + 1);
            const { result } = renderHook(() => useViews(db, ids), {
                wrapper,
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
            const pool = [
                ...Object.entries({ ...wrapped, rename }),
                ...Object.entries({ ...wrapped, rename }),
                ...Object.entries({ ...wrapped, rename }),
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
                    await settled(run());
                    await timelineResolverSettled();
                });
                const expected = await fresh(db, ids);
                if (!(await allHeard(db))) {
                    // A write nobody was told of: opening the show again is what mends it
                    seen.unheard++;
                    await act(() => startTimelineResolver(db));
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
    });

    it("read their rows again after an edit whose batch was lost, whatever the next one touches", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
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
        // One that touches none of the rows the views read
        await act(async () => {
            await transactionWithHistory(db, "slots", (tx) =>
                tx.run(sql`UPDATE timeline_slot_destinations SET x = x + 1`),
            );
        });
        const basicRows = await readBasicRows(db);
        expect(basicRows.some((row) => row.layer > 0)).toBe(true);
        await waitFor(() =>
            expect(result.current.basicRows.data).toEqual(basicRows),
        );
    });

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
