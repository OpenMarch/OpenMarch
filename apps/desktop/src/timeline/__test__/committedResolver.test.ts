import { afterEach, beforeEach, expect, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createResolver, type ExactPath, type XY } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import type { DbTransaction } from "@/db-functions/types";
import {
    afterHistoryCommit,
    amendLatestUndoEntry,
    getLatestUndoEntryToken,
    performRedo,
    performUndo,
    resetTimelineChangeLog,
    runAgentStep,
    transactionWithHistory,
} from "@/db-functions/history";
import { updateMarcherHomesInTransaction } from "@/db-functions/marcherHome";
import {
    createMarchersInTransaction,
    removeMarchersInTransaction,
} from "@/db-functions/marcher";
import { movePageFlag } from "@/db-functions/pageFlags";
import { setPositionsAtBeatInTransaction } from "@/db-functions/timelinePointMoves";
import { moveMarchersInRangeInTransaction } from "@/db-functions/timelineMoves";
import { setExactPath } from "@/db-functions/timelineExactPaths";
import { readPageGrid } from "@/db-functions/timelineRipple";
import {
    createTimelineShapesInTransaction,
    updateTimelineShapesInTransaction,
} from "@/db-functions/timelineShapesInTransaction";
import {
    setTimelineTransitionDestinationInTransaction,
    updateTimelineTransitionsInTransaction,
} from "@/db-functions/timelineTransitionsInTransaction";
import { committedResolverIn, readEditPositions } from "../committedResolver";
import { readTimelineTables } from "../timelineRows";
import {
    getTimelineHost,
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
} from "../timelineStore";

// These tests convert the show themselves
keepFixturesInPageMode("its tests convert the show themselves");

/**
 * An edit may take where the marchers are from the resolver in memory only when that answers
 * exactly as one built from the tables would (`committedResolverIn`). These tests compare the two
 * after random edits, and after every way found to change the tables, or drain their change log,
 * without the resolver hearing of it.
 */

const SEEDS = Number(process.env.COMMITTED_RESOLVER_SEEDS ?? 4);
const STEPS = Number(process.env.COMMITTED_RESOLVER_STEPS ?? 60);

beforeEach(() => {
    for (const level of ["log", "info", "debug", "warn", "error"] as const)
        vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
    stopTimelineResolver();
    vi.restoreAllMocks();
});

const mulberry32 = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const start = async (db: DbConnection) => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
};

/**
 * What an edit starting now would use: whether the resolver in memory is offered, having checked
 * every marcher at every half beat against one built from the rows the edit sees. Exactly equal,
 * not nearly: an edit writes these numbers back.
 */
const offered = async (db: DbConnection, tx?: DbTransaction) => {
    const compare = async (tx: DbTransaction) => {
        const reused = await committedResolverIn(tx);
        if (!reused) return false;
        const { snapshot } = await readTimelineTables(tx);
        const fresh = createResolver(snapshot);
        expect(getTimelineHost()!.resolver.marcherIds()).toEqual(
            fresh.marcherIds(),
        );
        const wrong: unknown[] = [];
        for (const id of fresh.marcherIds())
            for (let beat = 0; beat <= 100; beat += 0.5) {
                const [x, y] = fresh.positionAt(id, beat);
                const [rx, ry] = reused.positionAt(id, beat);
                if (!Object.is(x, rx) || !Object.is(y, ry))
                    wrong.push({ id, beat, fresh: [x, y], reused: [rx, ry] });
            }
        expect(wrong).toEqual([]);
        return true;
    };
    return tx
        ? await compare(tx)
        : await db.transaction((tx) => compare(tx as unknown as DbTransaction));
};

/** Resolves whatever happened: a refused edit rolls back, which is a case of its own. */
const settled = async (run: Promise<unknown>) =>
    await run.then(
        () => true,
        () => false,
    );

type Rand = ReturnType<typeof mulberry32>;

/** Random edits and other writes. Each may be refused. */
const makeSteps = (db: DbConnection, rand: Rand) => {
    const int = (lo: number, hi: number) =>
        lo + Math.floor(rand() * (hi - lo + 1));
    const pick = <T>(list: readonly T[]) => list[int(0, list.length - 1)]!;
    const point = (): XY => [rand() * 900 - 450, rand() * 500 + 1 / 3];
    const edit = (func: (tx: DbTransaction) => Promise<unknown>) =>
        transactionWithHistory(db, "random edit", func);
    const some = async (tx: DbTransaction | DbConnection) => {
        const ids = (await tx.select().from(schema.marchers).all()).map(
            (m) => m.id,
        );
        return ids.filter(() => rand() < 0.4);
    };
    const pageBox = async (tx: DbTransaction) => {
        const page = pick((await readPageGrid(tx)).pages.slice(1));
        return { start: page.start, end: page.end };
    };
    const transition = async (tx: DbTransaction) =>
        pick(await tx.select().from(schema.timeline_transitions).all());
    const drop = async (tx: DbTransaction) => {
        const moves = (await some(tx)).map((marcherId) => {
            const [x, y] = point();
            return { marcherId, x, y };
        });
        const box = await pageBox(tx);
        await moveMarchersInRangeInTransaction({ tx, range: box, moves });
    };
    const homes = async (tx: DbTransaction) =>
        await updateMarcherHomesInTransaction({
            tx,
            modifiedHomes: (await some(tx)).map((marcherId) => ({
                marcherId,
                home: point(),
            })),
        });

    const wrapped = {
        drop: () => edit(drop),
        point: () =>
            edit(async (tx) => {
                const box = await pageBox(tx);
                await setPositionsAtBeatInTransaction({
                    tx,
                    box,
                    beat: int(box.start + 1, box.end),
                    moves: (await some(tx)).map((marcherId) => {
                        const [x, y] = point();
                        return { marcherId, x, y };
                    }),
                });
            }),
        homes: () => edit(homes),
        shape: () =>
            edit(async (tx) => {
                const t = await transition(tx);
                const [shape] = await createTimelineShapesInTransaction({
                    tx,
                    newShapes: [
                        {
                            kind: "line",
                            geometry: { points: [point(), point()] },
                        },
                    ],
                });
                await setTimelineTransitionDestinationInTransaction({
                    tx,
                    transitionId: t.id,
                    destination: { kind: "shape", shapeId: shape!.id },
                });
                await updateTimelineShapesInTransaction({
                    tx,
                    modifiedShapes: [
                        {
                            id: shape!.id,
                            kind: "line",
                            geometry: { points: [point(), point()] },
                        },
                    ],
                });
            }),
        style: () =>
            edit(async (tx) => {
                await updateTimelineTransitionsInTransaction({
                    tx,
                    modifiedTransitions: [
                        {
                            id: (await transition(tx)).id,
                            pathStyle: "arc",
                            pathParams: { bulge: rand() / 2 },
                            orderMode: pick(["inherit", "slot"] as const),
                        },
                    ],
                });
            }),
        flag: () => movePageFlag({ db, pageId: int(1, 6), beat: int(2, 60) }),
        // A route and its lane
        path: async () => {
            const { snapshot } = await db.transaction((tx) =>
                readTimelineTables(tx as unknown as DbTransaction),
            );
            const r = createResolver(snapshot);
            const marcherId = pick(r.marcherIds());
            const timeline = pick(
                await db.select().from(schema.timelines).all(),
            );
            const path: ExactPath = {
                v: 1,
                from: r.positionAt(marcherId, timeline.start_beat),
                shapes: [
                    {
                        kind: "points",
                        points: [
                            point(),
                            r.positionAt(marcherId, timeline.end_beat),
                        ],
                    },
                ],
                keys: [
                    { tick: 0, u: 0 },
                    {
                        tick: (timeline.end_beat - timeline.start_beat) * 480,
                        u: 1,
                    },
                ],
            };
            await setExactPath({
                db,
                timelineId: timeline.id,
                marcherId,
                path,
            });
        },
        // Tables the resolver doesn't read, so the log says nothing about them
        held: () =>
            edit(async (tx) => {
                const [marcherId] = await some(tx);
                if (marcherId === undefined) return;
                await tx
                    .insert(schema.timeline_held_marks)
                    .values({
                        marcher_id: marcherId,
                        start_beat: 60,
                        end_beat: 70,
                    })
                    .onConflictDoNothing();
            }),
        addMarcher: () =>
            edit(async (tx) => {
                const [marcher] = await createMarchersInTransaction({
                    tx,
                    newMarchers: [
                        {
                            section: "Brass",
                            drill_prefix: "Z",
                            drill_order: int(1, 1e6),
                        },
                    ],
                });
                await updateMarcherHomesInTransaction({
                    tx,
                    modifiedHomes: [{ marcherId: marcher!.id, home: point() }],
                });
            }),
        removeMarcher: () =>
            edit(async (tx) => {
                const ids = await some(tx);
                if (ids.length > 0)
                    await removeMarchersInTransaction({
                        tx,
                        marcherIds: new Set(ids.slice(0, 1)),
                    });
            }),
        rejected: () =>
            edit(async (tx) => {
                await drop(tx);
                throw new Error("rejected");
            }),
        agent: () =>
            runAgentStep(db, "agent", drop, { agent: "A", label: "B" }),
        undo: () => performUndo(db),
        redo: () => performRedo(db),
        undoTwice: async () => {
            await performUndo(db);
            await performUndo(db);
        },
    };

    const bypassing = {
        // Writes outside the wrapper: logged, but no batch until the next edit drains them
        rawHome: async () =>
            await db.run(
                sql`UPDATE marchers SET home_x = ${rand() * 100} WHERE id = (SELECT min(id) FROM marchers)`,
            ),
        rawSlot: async () =>
            await db.run(
                sql`UPDATE timeline_slot_destinations SET y = ${rand() * 100} WHERE id = (SELECT max(id) FROM timeline_slot_destinations)`,
            ),
        rawUnwrappedEdit: () =>
            db.transaction((tx) => homes(tx as unknown as DbTransaction)),
        rawCascade: async () =>
            await db.run(
                sql`DELETE FROM marchers WHERE id = (SELECT max(id) FROM marchers) AND (SELECT count(*) FROM marchers) > 4`,
            ),
        // Joins the last undo step, and leaves its log rows
        amend: async () => {
            const token = await getLatestUndoEntryToken(db);
            if (token)
                await amendLatestUndoEntry(db, token, ["marchers"], homes);
        },
        // Commits, then fails before its batch is delivered
        failingCallback: () =>
            edit(async (tx) => {
                await drop(tx);
                afterHistoryCommit(() => {
                    throw new Error("callback");
                });
            }),
        undoFailsAfterCommit: async () => {
            const run = db.run.bind(db);
            const spy = vi.spyOn(db, "run").mockImplementation(((
                query: Parameters<typeof run>[0],
            ) => {
                if (JSON.stringify(query).includes("foreign_keys = ON")) {
                    spy.mockRestore();
                    return run(query).then(() => {
                        throw new Error("pragma");
                    }) as ReturnType<typeof run>;
                }
                return run(query);
            }) as typeof run);
            await performUndo(db);
            spy.mockRestore();
        },
        // Rolls back after its drain
        cancelledAgent: () => {
            const stop = new AbortController();
            return runAgentStep(
                db,
                "agent",
                async (tx) => {
                    await drop(tx);
                    stop.abort();
                },
                { agent: "A", label: "B", signal: stop.signal },
            );
        },
        reset: () => resetTimelineChangeLog(db),
    };
    return { wrapped, bypassing };
};

describeDbTests("the resolver in memory, offered to an edit", (it) => {
    const seen = { reused: 0, read: 0 };
    const ran = new Map<string, { committed: number; reusedAfter: number }>();

    it.for(Array.from({ length: SEEDS }, (_, i) => i + 1))(
        "seed %i: answers exactly as the tables do whenever it is offered",
        { timeout: 120_000 },
        async (seed, { db, marchersAndPages: _ }) => {
            await start(db);
            const rand = mulberry32(seed * 7919);
            const { wrapped, bypassing } = makeSteps(db, rand);
            const pool = [
                ...Object.entries(wrapped),
                ...Object.entries(wrapped),
                ...Object.entries(bypassing),
            ];
            for (let i = 0; i < STEPS; i++) {
                const [name, run] = pool[Math.floor(rand() * pool.length)]!;
                const committed = await settled(run());
                // Straight after it, whatever is still pending, and inside the next edit
                const now = await offered(db);
                // Rolled back. Only that error: a failed comparison in `offered` fails the test
                await expect(
                    transactionWithHistory(db, "look", async (tx) => {
                        await offered(db, tx);
                        throw new Error("only looking");
                    }),
                ).rejects.toThrow("only looking");
                seen[now ? "reused" : "read"]++;
                const count = ran.get(name) ?? { committed: 0, reusedAfter: 0 };
                if (committed) count.committed++;
                if (now) count.reusedAfter++;
                ran.set(name, count);
                // A missed batch stops reuse for good; a rebuild, as on opening, allows it again
                if (!now && rand() < 0.5) {
                    await resetTimelineChangeLog(db);
                    await timelineResolverSettled();
                    expect(await offered(db)).toBe(true);
                }
            }
        },
    );

    it("the seeds reused it, and exercised every kind of step", ({ skip }) => {
        if (SEEDS * STEPS < 4 * 60 || ran.size === 0) skip();
        expect(seen.reused).toBeGreaterThan(50);
        expect(seen.read).toBeGreaterThan(10);
        const names = [...ran.entries()];
        expect(
            names.filter(([, n]) => n.committed === 0).map(([name]) => name),
        ).toEqual(expect.arrayContaining(["rejected"]));
        for (const name of ["drop", "homes", "shape", "path", "flag", "undo"])
            expect(ran.get(name)?.reusedAfter, name).toBeGreaterThan(0);
    });

    it("isn't offered to an edit that has already written", async ({
        db,
        marchersAndPages: _,
    }) => {
        await start(db);
        await transactionWithHistory(db, "edit", async (tx) => {
            expect(await offered(db, tx)).toBe(true);
            await tx.run(sql`UPDATE marchers SET home_x = home_x + 1`);
            expect(await offered(db, tx)).toBe(false);
        });
        expect(await offered(db)).toBe(true);
    });

    it("isn't offered while a write outside the wrapper is in the log", async ({
        db,
        marchersAndPages: _,
    }) => {
        await start(db);
        const { bypassing } = makeSteps(db, mulberry32(1));
        for (const write of [
            bypassing.rawHome,
            bypassing.rawSlot,
            bypassing.rawUnwrappedEdit,
            bypassing.rawCascade,
        ]) {
            await write();
            expect(await offered(db)).toBe(false);
            // The next edit's batch carries it
            await transactionWithHistory(db, "edit", async (tx) => {
                await tx.run(sql`UPDATE marchers SET home_y = home_y + 1`);
            });
            expect(await offered(db)).toBe(true);
        }
    });

    it("isn't offered once a committed batch was lost, until the tables are read again", async ({
        db,
        marchersAndPages: _,
    }) => {
        await start(db);
        const move = (tx: DbTransaction) =>
            tx.run(sql`UPDATE marchers SET home_x = home_x + 1`);
        const lose = {
            callback: () =>
                transactionWithHistory(db, "edit", async (tx) => {
                    await move(tx);
                    afterHistoryCommit(() => {
                        throw new Error("callback");
                    });
                }),
            undo: makeSteps(db, mulberry32(1)).bypassing.undoFailsAfterCommit,
        };
        for (const run of Object.values(lose)) {
            await transactionWithHistory(db, "edit", move);
            expect(await offered(db)).toBe(true);
            const before = await db.select().from(schema.marchers).all();
            await settled(run());
            // It did commit
            expect(await db.select().from(schema.marchers).all()).not.toEqual(
                before,
            );
            expect(await offered(db)).toBe(false);
            // A later batch that arrives doesn't make up for it
            await transactionWithHistory(db, "edit", move);
            expect(await offered(db)).toBe(false);
            await resetTimelineChangeLog(db);
            await timelineResolverSettled();
            expect(await offered(db)).toBe(true);
        }
    });

    it("isn't offered without every change-log trigger, a session, or the session's own database", async ({
        db,
        marchersAndPages: _,
    }) => {
        await start(db);
        await db.run(sql.raw("DROP TRIGGER timeline_log_lanes_upd"));
        expect(await offered(db)).toBe(false);
        stopTimelineResolver();
        expect(await offered(db)).toBe(false);
        void startTimelineResolver(db);
        // Still being built
        expect(
            await committedResolverIn({
                session: (db as unknown as { session: object }).session,
            } as unknown as DbTransaction),
        ).toBeNull();
        await timelineResolverSettled();
        expect(
            await committedResolverIn({
                session: {},
            } as unknown as DbTransaction),
        ).toBeNull();
    });

    it("an edit's positions come from the tables whenever it isn't offered", async ({
        db,
        marchersAndPages: _,
    }) => {
        await start(db);
        const positions = () =>
            db.transaction((tx) =>
                readEditPositions(tx as unknown as DbTransaction),
            );
        expect(await positions()).toBe(getTimelineHost()!.resolver);
        await db.run(sql`UPDATE marchers SET home_x = 12, home_y = 34`);
        const read = await positions();
        expect(read).not.toBe(getTimelineHost()!.resolver);
        const { id } = (await db.select().from(schema.marchers).all())[0]!;
        expect(read.positionAt(id, 0)).toEqual([12, 34]);
        expect(getTimelineHost()!.resolver.positionAt(id, 0)).not.toEqual([
            12, 34,
        ]);
    });
});
