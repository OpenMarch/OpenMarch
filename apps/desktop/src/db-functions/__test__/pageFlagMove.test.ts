import { afterEach, describe, expect } from "vitest";
import { eq, getTableName, sql } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
    withTimelineWriteLock,
} from "../history";
import { deletePagesWithMoves, deletePageYankWithMoves } from "../pageDelete";
import {
    deletePageFlags,
    movePageFlag,
    pageFlagCanLandOn,
    pageFlagMoveLimits,
    planPageFlagMoveLimits,
    stepPageFlag,
} from "../pageFlags";
import { readPageGrid, readRippleRows } from "../timelineRipple";
import { TimelineWriteError } from "../timelineErrors";
import { moveMarchersInRangeInTransaction } from "../timelineMoves";

// These tests convert the show themselves
keepFixturesInPageMode("its tests convert the show themselves");

/**
 * Moving a page flag (docs/timeline/research/move-page-flag), on a converted `marchersAndPages`
 * show: beat 0 plus 96 beats (97 ordinals), page 0 plus pages 1 to 6 starting at beats 1, 9, 17,
 * 25, 33 and 41 (8 counts each, so flags at 9, 17, …, 49). Beat ids equal their ordinals here.
 */

afterEach(() => stopTimelineResolver());

const TIMELINE_TABLES = [
    schema.timelines,
    schema.timeline_shapes,
    schema.timeline_transitions,
    schema.timeline_assignments,
    schema.timeline_slot_destinations,
];

const TABLES = [
    schema.beats,
    schema.pages,
    schema.utility,
    schema.marchers,
    ...TIMELINE_TABLES,
];

const snapshot = async (db: DbConnection, tables = TABLES) => {
    const out: Record<string, unknown[]> = {};
    for (const table of tables)
        out[getTableName(table)] = await db.select().from(table).all();
    return out;
};

const setUp = async (db: DbConnection) => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
};

/** `[id, start, end]` of every page, in show order. */
const grid = async (db: DbConnection) =>
    (await db.transaction((tx) => readPageGrid(tx))).pages.map((p) => [
        p.id,
        p.start,
        p.end,
    ]);

const lastPageCounts = async (db: DbConnection) =>
    (await db.query.utility.findFirst())!.last_page_counts;

/** Every marcher's position at `beat`, from the resolver. */
const positionsAt = async (beat: number) => {
    await timelineResolverSettled();
    const r = useTimelineResolverStore.getState().resolver!;
    return r.marcherIds().map((id) => [id, r.positionAt(id, beat)]);
};

const positionsAtBeats = async (beats: readonly number[]) => {
    const out: unknown[] = [];
    for (const beat of beats) out.push(await positionsAt(beat));
    return out;
};

/** `[start, end]` of every timeline, in start order. */
const timelineRanges = async (db: DbConnection) =>
    (await db.select().from(schema.timelines).all())
        .map((t) => [t.start_beat, t.end_beat])
        .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);

const violations = async (db: DbConnection) =>
    await db.all(
        sql`SELECT code, transition_id, detail FROM timeline_commit_violations`,
    );

const roundTrip = async (
    db: DbConnection,
    before: Record<string, unknown[]>,
    after: Record<string, unknown[]>,
) => {
    const undo = await performUndo(db);
    expect(undo.success, undo.error?.message).toBe(true);
    expect(await snapshot(db)).toEqual(before);
    expect(await violations(db)).toEqual([]);

    const redo = await performRedo(db);
    expect(redo.success, redo.error?.message).toBe(true);
    expect(await snapshot(db)).toEqual(after);
    expect(await violations(db)).toEqual([]);
};

const ORIGINAL = [
    [0, 0, 1],
    [1, 1, 9],
    [2, 9, 17],
    [3, 17, 25],
    [4, 25, 33],
    [5, 33, 41],
    [6, 41, 49],
];

const expectRefused = async (write: Promise<unknown>) => {
    const error = await write.then(
        () => null,
        (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TimelineWriteError);
    expect((error as TimelineWriteError).code).toBe("E-ARGS");
};

/** A UI-10 drag over `[start, end)` of the first marcher, to (x, y): a clip */
const makeClip = async (
    db: DbConnection,
    start: number,
    end: number,
    point: [number, number] = [10, 10],
) => {
    const [marcher] = await db.select().from(schema.marchers).all();
    await transactionWithHistory(db, "makeClip", async (tx) => {
        await moveMarchersInRangeInTransaction({
            tx,
            range: { start, end },
            moves: [{ marcherId: marcher!.id, x: point[0], y: point[1] }],
        });
    });
    await timelineResolverSettled();
};

describeDbTests("moving a page flag (roll edit)", (it) => {
    describe("movePageFlag", () => {
        it("later: page 2 gains what page 3 loses, the sets stay, nothing else moves", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const setsBefore = await positionsAtBeats([1, 9, 17, 25, 33, 49]);
            const outsideBefore = await positionsAtBeats([3, 9, 27, 40]);
            const countsBefore = await lastPageCounts(db);
            const before = await snapshot(db);

            const moved = await movePageFlag({ db, pageId: 2, beat: 20 });

            expect(moved).toEqual({ pageId: 2, from: 17, to: 20 });
            expect(await grid(db)).toEqual([
                ...ORIGINAL.slice(0, 2),
                [2, 9, 20],
                [3, 20, 25],
                ...ORIGINAL.slice(4),
            ]);
            // The page timelines follow their boxes
            expect(await timelineRanges(db)).toEqual([
                [1, 9],
                [9, 20],
                [20, 25],
                [25, 33],
                [33, 41],
                [41, 49],
            ]);
            // Page 2's set is now reached at 20; every set keeps its coordinates
            expect(await positionsAtBeats([1, 9, 20, 25, 33, 49])).toEqual(
                setsBefore,
            );
            // Outside the two pages, motion is untouched
            expect(await positionsAtBeats([3, 9, 27, 40])).toEqual(
                outsideBefore,
            );
            expect(await lastPageCounts(db)).toBe(countsBefore);
            expect(await violations(db)).toEqual([]);
            await roundTrip(db, before, await snapshot(db));
        });

        it("earlier, and page 1's flag down to one count", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const sets = await positionsAtBeats([9, 17]);
            const before = await snapshot(db);

            await movePageFlag({ db, pageId: 1, beat: 2 });

            expect(await grid(db)).toEqual([
                [0, 0, 1],
                [1, 1, 2],
                [2, 2, 17],
                ...ORIGINAL.slice(3),
            ]);
            expect(await positionsAtBeats([2, 17])).toEqual(sets);
            await roundTrip(db, before, await snapshot(db));
        });

        it("the last flag writes last_page_counts; the second-to-last keeps the last flag", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const lastSet = await positionsAt(49);
            await movePageFlag({ db, pageId: 6, beat: 53 });
            expect((await grid(db)).at(-1)).toEqual([6, 41, 53]);
            expect(await lastPageCounts(db)).toBe(12);
            expect(await positionsAt(53)).toEqual(lastSet);

            const before = await snapshot(db);
            await movePageFlag({ db, pageId: 5, beat: 38 });
            expect((await grid(db)).slice(-2)).toEqual([
                [5, 33, 38],
                [6, 38, 53],
            ]);
            expect(await lastPageCounts(db)).toBe(15);
            await roundTrip(db, before, await snapshot(db));
        });

        it("on its own beat is a no-op that writes nothing", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const before = await snapshot(db);
            expect(await movePageFlag({ db, pageId: 3, beat: 25 })).toEqual({
                pageId: 3,
                from: 25,
                to: 25,
            });
            expect(await snapshot(db)).toEqual(before);
        });

        it("refuses home, unknown pages and passing a neighbor, writing nothing", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const before = await snapshot(db);
            await expectRefused(movePageFlag({ db, pageId: 0, beat: 2 }));
            await expectRefused(movePageFlag({ db, pageId: 99, beat: 20 }));
            // Onto or past the next flag (25), onto or before the previous one (9)
            await expectRefused(movePageFlag({ db, pageId: 2, beat: 25 }));
            await expectRefused(movePageFlag({ db, pageId: 2, beat: 30 }));
            await expectRefused(movePageFlag({ db, pageId: 2, beat: 9 }));
            await expectRefused(movePageFlag({ db, pageId: 2, beat: 18.5 }));
            // Past the show's 96 counts is allowed now: the counts never end
            await expectRefused(movePageFlag({ db, pageId: 6, beat: 98.5 }));
            expect(await snapshot(db)).toEqual(before);
        });
    });

    describe("pageFlagMoveLimits", () => {
        it("stops one count short of each neighbor; the last flag doesn't stop", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            expect(await pageFlagMoveLimits({ db, pageId: 3 })).toEqual({
                pageId: 3,
                flag: 25,
                min: 18,
                max: 32,
                minBlock: { kind: "flag", pageId: 2 },
                maxBlock: { kind: "flag", pageId: 4 },
                holes: [],
            });
            expect(await pageFlagMoveLimits({ db, pageId: 1 })).toMatchObject({
                min: 2,
                minBlock: { kind: "flag", pageId: 0 },
            });
            expect(await pageFlagMoveLimits({ db, pageId: 6 })).toMatchObject({
                max: Infinity,
                maxBlock: { kind: "open" },
            });
            expect(await pageFlagMoveLimits({ db, pageId: 0 })).toBeNull();
            expect(await pageFlagMoveLimits({ db, pageId: 99 })).toBeNull();
        });

        it("a clip ending on the flag goes with it, but the flag can't pass the clip's start", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            // A breakaway from count 12 arriving on page 2's flag (17)
            await makeClip(db, 12, 17);
            const clipId = (
                await db.select().from(schema.timelines).all()
            ).find((t) => t.start_beat === 12)!.id;

            const limits = await pageFlagMoveLimits({ db, pageId: 2 });
            expect(limits).toMatchObject({
                min: 13,
                minBlock: { kind: "move", timelineId: clipId },
                max: 24,
            });
            await expectRefused(movePageFlag({ db, pageId: 2, beat: 12 }));

            const before = await snapshot(db);
            await movePageFlag({ db, pageId: 2, beat: 14 });
            expect(await timelineRanges(db)).toContainEqual([12, 14]);
            expect(await violations(db)).toEqual([]);
            await roundTrip(db, before, await snapshot(db));
        });

        it("passes over the one beat that would give the page timeline a clip's range (C-12)", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            // A move from page 3's start (17) arriving mid page 4, at 29
            await makeClip(db, 17, 29);
            const clipId = (
                await db.select().from(schema.timelines).all()
            ).find((t) => t.start_beat === 17 && t.end_beat === 29)!.id;
            // Page 3's flag (25) at 29 would make page 3's timeline [17, 29) too: a hole
            const limits = await pageFlagMoveLimits({ db, pageId: 3 });
            expect(limits).toMatchObject({
                max: 32,
                maxBlock: { kind: "flag", pageId: 4 },
                holes: [
                    { beat: 29, block: { kind: "move", timelineId: clipId } },
                ],
            });
            const before = await snapshot(db);
            await expectRefused(movePageFlag({ db, pageId: 3, beat: 29 }));
            expect(await snapshot(db)).toEqual(before);
            // Past it is fine
            await movePageFlag({ db, pageId: 3, beat: 30 });
            expect(await timelineRanges(db)).toContainEqual([17, 29]);
            expect(await timelineRanges(db)).toContainEqual([17, 30]);
            expect(await violations(db)).toEqual([]);
            await roundTrip(db, before, await snapshot(db));
        });

        it("a flag may land inside a clip that doesn't touch it: the clip keeps its beats", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            await makeClip(db, 19, 23);
            const [marcher] = await db.select().from(schema.marchers).all();
            const clipEnd = (await positionsAt(23)).find(
                ([id]) => id === marcher!.id,
            );
            const limits = await pageFlagMoveLimits({ db, pageId: 3 });
            expect(limits).toMatchObject({ min: 18, max: 32 });

            const before = await snapshot(db);
            await movePageFlag({ db, pageId: 2, beat: 21 });
            expect(await timelineRanges(db)).toContainEqual([19, 23]);
            // The clip still arrives where it was drawn to
            expect(
                (await positionsAt(23)).find(([id]) => id === marcher!.id),
            ).toEqual(clipEnd);
            expect(await violations(db)).toEqual([]);
            await roundTrip(db, before, await snapshot(db));
        });
    });

    // A quick drag: the drop comes while the limits asked for at its start are still being read
    describe("reads and writes that overlap", () => {
        it("a flag dropped before its limits are read still moves", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const [limits, moved] = await Promise.all([
                pageFlagMoveLimits({ db, pageId: 2 }),
                movePageFlag({ db, pageId: 2, beat: 20 }),
            ]);
            expect(limits).toMatchObject({ flag: 17, min: 10, max: 24 });
            expect(moved).toEqual({ pageId: 2, from: 17, to: 20 });
            expect((await grid(db))[2]).toEqual([2, 9, 20]);
        });

        it("two drops on one beat are one move, and the second is already done", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            // An earlier step, which an edit that writes nothing would be mistaken for
            await movePageFlag({ db, pageId: 5, beat: 36 });
            const history = async () =>
                await db.select().from(schema.history_undo).all();
            const groups = (steps: { history_group: number }[]) =>
                new Set(steps.map((s) => s.history_group)).size;
            const before = groups(await history());
            const [first, second] = await Promise.all([
                movePageFlag({ db, pageId: 2, beat: 20 }),
                movePageFlag({ db, pageId: 2, beat: 20 }),
            ]);
            expect(first).toEqual({ pageId: 2, from: 17, to: 20 });
            expect(second).toEqual({ pageId: 2, from: 20, to: 20 });
            const steps = await history();
            expect(groups(steps)).toBe(before + 1);
            await movePageFlag({ db, pageId: 2, beat: 20 });
            expect(await history()).toEqual(steps);
        });

        it("each drop starts from where the ones before it left the flag", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const moved = await Promise.all(
                [20, 17, 20, 17, 21].map((beat) =>
                    movePageFlag({ db, pageId: 2, beat }),
                ),
            );
            expect(moved.map((m) => [m.from, m.to])).toEqual([
                [17, 20],
                [20, 17],
                [17, 20],
                [20, 17],
                [17, 21],
            ]);
            expect((await grid(db))[2]).toEqual([2, 9, 21]);
        });

        it("steps start from where the moves before them left the flag", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const moved = await Promise.all([
                stepPageFlag({ db, pageId: 2, by: 1 }),
                movePageFlag({ db, pageId: 2, beat: 24 }),
                // Page 3's flag is next: at its limit
                stepPageFlag({ db, pageId: 2, by: 1 }),
                stepPageFlag({ db, pageId: 2, by: -1 }),
                // Home has no flag to move
                stepPageFlag({ db, pageId: 0, by: 1 }),
            ]);
            expect(moved.map((m) => m && [m.from, m.to])).toEqual([
                [17, 18],
                [18, 24],
                [24, 24],
                [24, 23],
                null,
            ]);
            expect((await grid(db))[2]).toEqual([2, 9, 23]);
        });

        it("moves, steps and undo sent at once end as they do one at a time, each undo first", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            // The same numbers every run, so a failure repeats
            let state = 20261223;
            const int = (n: number) =>
                (state = (state * 48271) % 2147483647) % n;
            const undoSteps = async () =>
                new Set(
                    (await db.select().from(schema.history_undo).all()).map(
                        (s) => s.history_group,
                    ),
                ).size;
            const start = await undoSteps();
            for (let round = 0; round < 6; round++) {
                const moves = Array.from({ length: 14 }, (_, i) => {
                    const pageId = 1 + int(6);
                    const kind = int(10);
                    // Refused when it reaches a neighbor
                    const beat = 1 + 8 * pageId + int(17) - 8;
                    const by = int(2) ? 1 : -1;
                    const isUndo = kind < 1 && i > 0;
                    const send = async () => {
                        try {
                            if (isUndo) return (await performUndo(db)).success;
                            return kind < 4
                                ? await stepPageFlag({ db, pageId, by })
                                : await movePageFlag({ db, pageId, beat });
                        } catch (error) {
                            return (error as Error).message;
                        }
                    };
                    return { isUndo, send };
                }).sort((a, b) => Number(b.isUndo) - Number(a.isUndo));
                const atOnce = await Promise.all(moves.map((m) => m.send()));
                const ended = [await grid(db), await undoSteps()];
                while ((await undoSteps()) > start) await performUndo(db);
                const inTurn = [];
                for (const m of moves) inTurn.push(await m.send());
                expect(atOnce).toEqual(inTurn);
                expect(ended).toEqual([await grid(db), await undoSteps()]);
                expect(await violations(db)).toEqual([]);
                while ((await undoSteps()) > start) await performUndo(db);
            }
        });

        it("a refused move, or one whose read fails, neither blocks nor reorders the next ones", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const readFails = {
                select: () => {
                    throw new Error("the read failed");
                },
            } as unknown as DbConnection;
            const sent = await Promise.allSettled([
                stepPageFlag({ db, pageId: 2, by: 1 }),
                // Past page 3's flag
                movePageFlag({ db, pageId: 2, beat: 30 }),
                movePageFlag({ db: readFails, pageId: 2, beat: 21 }),
                movePageFlag({ db, pageId: 2, beat: 22 }),
                stepPageFlag({ db, pageId: 2, by: -1 }),
            ]);
            expect(
                sent.map((m) =>
                    m.status === "fulfilled"
                        ? [m.value!.from, m.value!.to]
                        : m.status,
                ),
            ).toEqual([[17, 18], "rejected", "rejected", [18, 22], [22, 21]]);
            expect(await movePageFlag({ db, pageId: 2, beat: 20 })).toEqual({
                pageId: 2,
                from: 21,
                to: 20,
            });
        });

        it("limits asked for during another edit wait for it", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const [moved, limits] = await Promise.all([
                movePageFlag({ db, pageId: 2, beat: 20 }),
                pageFlagMoveLimits({ db, pageId: 2 }),
                movePageFlag({ db, pageId: 5, beat: 36 }),
            ]);
            expect(moved).toEqual({ pageId: 2, from: 17, to: 20 });
            expect([17, 20]).toContain(limits!.flag);
            expect((await grid(db))[5]).toEqual([5, 33, 36]);
        });
    });

    // An undo is asked for the moment a flag move has asked for its turn to write
    describe("an undo pressed right after a flag move takes back that move", () => {
        /** An edit before them all, for an undo that comes too early to take back by mistake */
        const setUpWithEarlierEdit = async (db: DbConnection) => {
            await setUp(db);
            await movePageFlag({ db, pageId: 5, beat: 36 });
        };
        const flags = async (db: DbConnection) =>
            (await grid(db)).slice(1).map(([, , flag]) => flag);
        const START_FLAGS = [9, 17, 25, 33, 36, 49];
        const never = new Promise<void>(() => {});

        it("a drop on another flag than the arrow key pressed before it, during a save", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUpWithEarlierEdit(db);
            expect(await flags(db)).toEqual(START_FLAGS);
            const save = withTimelineWriteLock(
                () => new Promise((resolve) => setTimeout(resolve, 20)),
            );
            const step = stepPageFlag({ db, pageId: 1, by: 1 });
            const drop = movePageFlag({ db, pageId: 3, beat: 27 });
            // Pressed as soon as the drop has had its turn to read
            const undo = withTimelineWriteLock(async () => {}).then(() =>
                performUndo(db),
            );
            await Promise.all([save, step, drop, undo]);
            expect(await flags(db)).toEqual([10, 17, 25, 33, 36, 49]);
            await performUndo(db);
            expect(await flags(db)).toEqual(START_FLAGS);
        });

        it("a drop after a run of arrow keys that are still waiting", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUpWithEarlierEdit(db);
            await stepPageFlag({ db, pageId: 1, by: 1 });
            // The first isn't shown yet, so the others have asked for nothing
            const run = [1, 2].map(() =>
                stepPageFlag({ db, pageId: 1, by: 1, after: never }),
            );
            const drop = movePageFlag({ db, pageId: 3, beat: 27 });
            const undo = withTimelineWriteLock(async () => {}).then(() =>
                performUndo(db),
            );
            const moved = await Promise.all([...run, drop]);
            expect(moved.map((m) => m && [m.from, m.to])).toEqual([
                [10, 11],
                [11, 12],
                [25, 27],
            ]);
            await undo;
            expect(await flags(db)).toEqual([12, 17, 25, 33, 36, 49]);
        });

        /** Each way a person deletes a page, and what it leaves of page 3 */
        const deletes = [
            [
                "Delete page",
                (db: DbConnection) =>
                    deletePageFlags({ db, pageIds: new Set([3]) }),
            ],
            [
                "Delete page and its moves",
                (db: DbConnection) =>
                    deletePagesWithMoves({ db, pageIds: new Set([3]) }),
            ],
            [
                "Yank",
                (db: DbConnection) =>
                    deletePageYankWithMoves({ db, pageId: 3 }),
            ],
        ] as const;

        for (const [name, deletePage] of deletes)
            it.for([
                ["pressed at once", true],
                ["pressed once all is saved", false],
            ] as const)(
                `${name} after a run of arrow keys that are still waiting: the undo, %s, brings the page back`,
                async ([, atOnce], { db, marchersAndPages: _ }) => {
                    await setUpWithEarlierEdit(db);
                    // As the timeline sends them: each waits for the one before it
                    const run: Promise<unknown>[] = [];
                    for (let i = 0; i < 4; i++)
                        run.push(
                            stepPageFlag({
                                db,
                                pageId: 1,
                                by: 1,
                                after: run[i - 1],
                            }),
                        );
                    const deleted = deletePage(db);
                    const edits = Promise.all([...run, deleted]);
                    if (!atOnce) {
                        await edits;
                        expect(await flags(db)).toHaveLength(5);
                    }
                    await Promise.all([edits, performUndo(db)]);
                    expect(await flags(db)).toEqual([13, 17, 25, 33, 36, 49]);
                    // The steps are still an undo each
                    await performUndo(db);
                    expect(await flags(db)).toEqual([12, 17, 25, 33, 36, 49]);
                },
            );

        it("deleting nothing (home) leaves a run of arrow keys to its own turns", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUpWithEarlierEdit(db);
            let shown = () => {};
            const after = new Promise<void>((resolve) => (shown = resolve));
            const step = stepPageFlag({ db, pageId: 1, by: 1, after });
            await deletePageFlags({ db, pageIds: new Set([0]) });
            await deletePagesWithMoves({ db, pageIds: new Set([0]) });
            await deletePageYankWithMoves({ db, pageId: 0 });
            await withTimelineWriteLock(async () => {});
            expect(await flags(db)).toEqual(START_FLAGS);
            shown();
            await step;
            expect(await flags(db)).toEqual([10, 17, 25, 33, 36, 49]);
        });

        it("another edit during a run of arrow keys: the undo takes back that edit, and the run goes on", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUpWithEarlierEdit(db);
            let shown = () => {};
            const after = new Promise<void>((resolve) => (shown = resolve));
            await stepPageFlag({ db, pageId: 1, by: 1 });
            const next = stepPageFlag({ db, pageId: 1, by: 1, after });
            const [marcher] = await db.select().from(schema.marchers).all();
            const notes = async () =>
                (await db.query.marchers.findFirst({
                    where: eq(schema.marchers.id, marcher!.id),
                }))!.notes;
            const before = await notes();
            await transactionWithHistory(db, "setNotes", async (tx) => {
                await tx
                    .update(schema.marchers)
                    .set({ notes: "edited" })
                    .where(eq(schema.marchers.id, marcher!.id));
            });
            for (let i = 0; i < 4; i++)
                await withTimelineWriteLock(async () => {});
            await performUndo(db);
            expect(await notes()).toBe(before);
            expect(await flags(db)).toEqual([10, 17, 25, 33, 36, 49]);
            shown();
            expect(await next).toEqual({ pageId: 1, from: 10, to: 11 });
        });

        it("a step whose write was asked for by a later drop isn't stopped by its own failing read, and a refused one stops nothing", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUpWithEarlierEdit(db);
            let fails = false;
            const readFails = new Proxy(db, {
                get: (target, key) => {
                    if (key === "select" && fails)
                        return () => {
                            throw new Error("the read failed");
                        };
                    const value = Reflect.get(target, key) as unknown;
                    return typeof value === "function"
                        ? value.bind(target)
                        : value;
                },
            });
            const step = stepPageFlag({ db: readFails, pageId: 1, by: 1 });
            // Its second read fails, by when the first drop has asked for both writes
            void withTimelineWriteLock(async () => {
                fails = true;
            });
            const sent = await Promise.allSettled([
                step,
                // Past page 2's flag
                movePageFlag({ db, pageId: 1, beat: 20 }),
                movePageFlag({ db, pageId: 3, beat: 27 }),
            ]);
            expect(sent.map((m) => m.status)).toEqual([
                "fulfilled",
                "rejected",
                "fulfilled",
            ]);
            expect(await flags(db)).toEqual([10, 17, 27, 33, 36, 49]);
            expect(await stepPageFlag({ db, pageId: 1, by: 1 })).toEqual({
                pageId: 1,
                from: 10,
                to: 11,
            });
        });
    });

    // Pressed while the move that changes nothing has its first turn: in front of a write it asked for
    describe("a flag move that changes nothing is over before an undo pressed after it", () => {
        const flags = async (db: DbConnection) =>
            (await grid(db)).slice(1).map(([, , flag]) => flag);
        const undoInFirstTurn = (db: DbConnection) =>
            withTimelineWriteLock(async () => {}).then(() => performUndo(db));

        it.for([
            [
                "arrow keys against the flag's limit",
                (db: DbConnection) =>
                    [1, 2, 3].map(() => stepPageFlag({ db, pageId: 2, by: 1 })),
            ],
            [
                "a drop where the flag is",
                (db: DbConnection) => [
                    movePageFlag({ db, pageId: 2, beat: 24 }),
                ],
            ],
        ] as const)("%s", async ([, move], { db, marchersAndPages: _ }) => {
            await setUp(db);
            const before = await flags(db);
            // One count short of page 3's flag, as far as it goes
            await movePageFlag({ db, pageId: 2, beat: 24 });
            const moves = move(db);
            const undo = undoInFirstTurn(db);
            for (const moved of await Promise.all(moves))
                expect(moved).toEqual({ pageId: 2, from: 24, to: 24 });
            await undo;
            expect(await flags(db)).toEqual(before);
        });

        it("still waits for the flag moves sent before it", async ({
            db,
            marchersAndPages: _,
        }) => {
            await setUp(db);
            const start = (await flags(db))[1]!;
            // Back to where the flag is before the step is saved
            const moved = await Promise.all([
                stepPageFlag({ db, pageId: 2, by: 1 }),
                movePageFlag({ db, pageId: 2, beat: start }),
            ]);
            expect(moved.map((m) => m && [m.from, m.to])).toEqual([
                [start, start + 1],
                [start + 1, start],
            ]);
        });
    });

    // The edits before it that join the queue late: they ask for their turn once something is over
    describe("a flag moved right after other edits is saved after them", () => {
        const START_FLAG = 17;
        const moves = [
            [
                "dropped",
                (db: DbConnection) => movePageFlag({ db, pageId: 2, beat: 20 }),
                20,
            ],
            [
                "stepped",
                (db: DbConnection) => stepPageFlag({ db, pageId: 2, by: 1 }),
                18,
            ],
        ] as const;
        const flags = async (db: DbConnection) => {
            const pages = await grid(db);
            return { page2: pages[2]![2], page5: pages[5]![2] };
        };

        for (const [how, move, landed] of moves) {
            it(`${how} after two undo presses: both take back older edits`, async ({
                db,
                marchersAndPages: _,
            }) => {
                await setUp(db);
                await movePageFlag({ db, pageId: 5, beat: 36 });
                await movePageFlag({ db, pageId: 5, beat: 37 });
                // As `queueHistoryAction`: a press waits for the one before it to finish
                const undone = performUndo(db).then(() => performUndo(db));
                await Promise.all([undone, move(db)]);
                expect(await flags(db)).toEqual({ page2: landed, page5: 41 });
                await performUndo(db);
                expect(await flags(db)).toEqual({
                    page2: START_FLAG,
                    page5: 41,
                });
            });

            it(`${how} after a command that reads first, behind a save: undo takes back the flag`, async ({
                db,
                marchersAndPages: _,
            }) => {
                await setUp(db);
                const [marcher] = await db.select().from(schema.marchers).all();
                const setNotes = (notes: string) =>
                    transactionWithHistory(db, "setNotes", async (tx) => {
                        await tx
                            .update(schema.marchers)
                            .set({ notes })
                            .where(eq(schema.marchers.id, marcher!.id));
                    });
                const nudge = setNotes("nudge");
                const command = withTimelineWriteLock(() =>
                    readPageGrid(db),
                ).then(() => setNotes("command"));
                await Promise.all([nudge, command, move(db)]);
                expect((await flags(db)).page2).toBe(landed);
                await performUndo(db);
                expect((await flags(db)).page2).toBe(START_FLAG);
                const after = await db.query.marchers.findFirst({
                    where: eq(schema.marchers.id, marcher!.id),
                });
                expect(after!.notes).toBe("command");
            });
        }
    });

    describe("history", () => {
        const testWithHistory = getTestWithHistory(it, TABLES);

        testWithHistory(
            "each move is one undoable edit",
            async ({ db, marchersAndPages: _, expectNumberOfChanges }) => {
                await setUp(db);
                const state = await expectNumberOfChanges.getDatabaseState(db);
                await movePageFlag({ db, pageId: 2, beat: 20 });
                await movePageFlag({ db, pageId: 6, beat: 45 });
                await movePageFlag({ db, pageId: 5, beat: 36 });
                await expectNumberOfChanges.test(db, 3, state);
            },
        );
    });
});

describeDbTests("asking whether a page flag can land on one beat", (it) => {
    it("answers as planning every beat does", async ({
        db,
        marchersAndPages: _,
    }) => {
        await setUp(db);
        const seen = { free: 0, refused: 0, holes: 0, pastTheEnd: 0 };
        const compare = async () => {
            const { grid, rows } = await db.transaction(async (tx) => ({
                grid: await readPageGrid(tx),
                rows: await readRippleRows(tx),
            }));
            for (const [index, page] of grid.pages.entries()) {
                const limits = planPageFlagMoveLimits(grid, rows, page.id);
                for (let beat = -2; beat <= 130; beat++) {
                    const expected =
                        limits !== null &&
                        beat >= limits.min &&
                        beat <= limits.max &&
                        !limits.holes.some((h) => h.beat === beat);
                    expect(
                        pageFlagCanLandOn(grid, rows, index, beat),
                        `page ${page.id} at ${beat}`,
                    ).toBe(expected);
                    seen[expected ? "free" : "refused"]++;
                    if (expected && beat > 97) seen.pastTheEnd++;
                }
                seen.holes += limits?.holes.length ?? 0;
            }
        };
        await compare();
        // Clips on, across and inside page boxes, and one past the last flag
        for (const [start, end] of [
            [3, 6],
            [9, 13],
            [11, 21],
            [20, 25],
            [25, 29],
            [41, 45],
            [52, 60],
        ] as const) {
            await makeClip(db, start, end);
            await compare();
        }
        for (const [pageId, beat] of [
            [2, 15],
            [5, 43],
            [6, 70],
        ] as const) {
            await movePageFlag({ db, pageId, beat }).catch(() => {});
            await compare();
        }
        for (const [kind, count] of Object.entries(seen))
            expect(count, kind).toBeGreaterThan(0);
    });
});
