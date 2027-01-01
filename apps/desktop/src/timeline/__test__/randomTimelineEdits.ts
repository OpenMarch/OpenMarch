import { vi } from "vitest";
import { sql } from "drizzle-orm";
import { createResolver, type ExactPath, type XY } from "@openmarch/core";
import { schema, type DbConnection } from "@/test/base";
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
    undoAgentStep,
} from "@/db-functions/history";
import { updateMarcherHomesInTransaction } from "@/db-functions/marcherHome";
import {
    createMarchersInTransaction,
    removeMarchersInTransaction,
} from "@/db-functions/marcher";
import { appendPageOfCounts } from "@/db-functions/appendPages";
import {
    deletePageYankWithMoves,
    deletePagesWithMoves,
} from "@/db-functions/pageDelete";
import {
    addPageFlag,
    deletePageFlags,
    movePageFlag,
    stepPageFlag,
} from "@/db-functions/pageFlags";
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
import { readTimelineTables } from "../timelineRows";

/**
 * Random edits of a timeline show, for tests that hold something in memory to the tables after
 * every one of them.
 */

export const mulberry32 = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Resolves whatever happened: a refused edit rolls back, which is a case of its own. */
export const settled = async (run: Promise<unknown>) =>
    await run.then(
        () => true,
        () => false,
    );

export type Rand = ReturnType<typeof mulberry32>;

/** Random edits and other writes. Each may be refused. */
export const makeSteps = (db: DbConnection, rand: Rand) => {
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
    /** A page other than home, while there are more than `keep` */
    const somePage = async (keep = 0) => {
        const { pages } = await db.transaction((tx) =>
            readPageGrid(tx as unknown as DbTransaction),
        );
        if (pages.length - 1 <= keep) throw new Error("too few pages");
        return pick(pages.slice(1));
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
        stepFlag: async () =>
            await stepPageFlag({
                db,
                pageId: (await somePage()).id,
                by: pick([-1, 1] as const),
            }),
        addPage: () => appendPageOfCounts({ db, counts: int(2, 12) }),
        splitPage: async () => {
            const { start, end } = await somePage();
            await addPageFlag({
                db,
                beat: int(start + 1, end - 1),
                splitMoves: rand() < 0.5,
            });
        },
        deleteFlag: async () =>
            await deletePageFlags({
                db,
                pageIds: new Set([(await somePage(2)).id]),
            }),
        deletePage: async () =>
            await deletePagesWithMoves({
                db,
                pageIds: new Set([(await somePage(2)).id]),
            }),
        yankPage: async () =>
            await deletePageYankWithMoves({
                db,
                pageId: (await somePage(2)).id,
            }),
        // Quick arrow presses: a save and an undo step each, asked for before the last has landed
        presses: async () => {
            const asked = Array.from({ length: int(2, 4) }, () =>
                settled(edit(drop)),
            );
            if (rand() < 0.5) asked.push(settled(performUndo(db)));
            await Promise.all(asked);
        },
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
        // The agent takes its step back; refused when the step isn't there or isn't the newest
        agentUndone: async () => {
            const { step } = await runAgentStep(db, "agent", drop, {
                agent: "A",
                label: "B",
            });
            if (rand() < 0.3) await settled(edit(homes));
            await undoAgentStep(db, step);
        },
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
