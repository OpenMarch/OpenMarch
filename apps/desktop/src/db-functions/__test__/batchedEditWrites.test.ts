import { describe, expect, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { DrizzleQueryError, eq, sql } from "drizzle-orm";
import { schema, describeDbTests, type DbConnection } from "@/test/base";
import {
    batchInTransaction,
    EXEC_BATCH_LIMIT,
    registerExecBatch,
} from "@/global/database/transactionBatch";
import type { DbTransaction } from "../types";
import { performRedo, performUndo, transactionWithHistory } from "../history";
import { updateMarcherHomesInTransaction } from "../marcherHome";
import { updateTimelineAssignmentsInTransaction } from "../timelineAssignments";
import { shiftTimelineInTransaction } from "../timelineCommands";
import { updateTimelineSlotDestinationsInTransaction } from "../timelineTransitionsInTransaction";
import { subscribeTimelineChanges } from "../timelineChanges";
import { incrementHistoryGroupInTransaction } from "@/global/classes/History";

/** The same database with no batch, so every statement goes on its own, as before ADR 0027. */
const oneAtATime = (db: DbConnection): DbConnection =>
    drizzle(
        async (text, params, method) =>
            await (db as any).session.client(text, params, method),
        { schema, casing: "snake_case" },
    ) as unknown as DbConnection;

const TABLES = [
    "marchers",
    "timelines",
    "timeline_transitions",
    "timeline_assignments",
    "timeline_slot_destinations",
    "timeline_held_marks",
    "timeline_change_log",
    "history_undo",
    "history_redo",
    "history_stats",
];

/** Every row with its values' storage types, in row order, without the clock's columns. */
const dump = async (db: DbConnection | DbTransaction) => {
    const out: Record<string, unknown> = {};
    for (const table of TABLES) {
        const columns = (
            (await db.all(
                sql.raw(`SELECT name FROM pragma_table_info('${table}')`),
            )) as string[][]
        )
            .map(([name]) => name)
            .filter((name) => !/_at$/.test(name!));
        const list = columns
            .map((c) => `typeof("${c}") || ':' || COALESCE("${c}", '')`)
            .join(", ");
        out[table] = JSON.parse(
            JSON.stringify(
                await db.all(
                    sql.raw(`SELECT ${list} FROM ${table} ORDER BY rowid`),
                ),
            ).replace(/\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?Z?/g, "<time>"),
        );
    }
    return out;
};

const abort = new Error("roll back");

/** What `edit` leaves inside its transaction, or how it failed; everything is rolled back. */
const outcome = async (
    db: DbConnection,
    edit: (tx: DbTransaction) => Promise<unknown>,
) => {
    let result: unknown;
    let tables: unknown;
    await db
        .transaction(async (tx) => {
            try {
                result = await edit(tx as unknown as DbTransaction);
            } catch (error) {
                result = {
                    name: (error as Error).name,
                    code: (error as { code?: string }).code,
                    message: (error as Error).message,
                };
            }
            tables = await dump(tx as unknown as DbTransaction);
            throw abort;
        })
        .catch((error) => {
            if (error !== abort) throw error;
        });
    return { result, tables };
};

/** The show's own rows to edit. */
const rowsToEdit = async (db: DbConnection) => {
    const slots = await db
        .select()
        .from(schema.timeline_slot_destinations)
        .all();
    const assignments = await db
        .select()
        .from(schema.timeline_assignments)
        .all();
    const marchers = await db.select().from(schema.marchers).all();
    expect(slots.length).toBeGreaterThan(5);
    expect(assignments.length).toBeGreaterThan(5);
    return { slots, assignments, marchers };
};

describeDbTests("batched edit writes", (it) => {
    describe("leave the same rows, undo rows and change log as one at a time", () => {
        it("for slot destinations, homes and assignments", async ({
            db,
            marchersAndPages: _,
        }) => {
            const { slots, assignments, marchers } = await rowsToEdit(db);
            const last = (await db.select().from(schema.timelines).all())
                .sort((a, b) => a.end_beat - b.end_beat)
                .at(-1)!;
            const moves = [...slots].reverse().map((s, i) => ({
                transitionId: s.transition_id,
                slotIndex: s.slot_index,
                point: [i, i + 0.25] as [number, number],
            }));
            const edits: Record<
                string,
                (tx: DbTransaction) => Promise<unknown>
            > = {
                slots: (tx) =>
                    updateTimelineSlotDestinationsInTransaction({ tx, moves }),
                "slots, one missing before one invalid": (tx) =>
                    updateTimelineSlotDestinationsInTransaction({
                        tx,
                        moves: [
                            moves[0]!,
                            { ...moves[1]!, slotIndex: 999 },
                            { ...moves[2]!, point: [NaN, 0] },
                        ],
                    }),
                "slots, one invalid before one missing": (tx) =>
                    updateTimelineSlotDestinationsInTransaction({
                        tx,
                        moves: [
                            moves[0]!,
                            { ...moves[2]!, point: [NaN, 0] },
                            { ...moves[1]!, slotIndex: 999 },
                        ],
                    }),
                homes: (tx) =>
                    updateMarcherHomesInTransaction({
                        tx,
                        modifiedHomes: [...marchers].reverse().map((m, i) => ({
                            marcherId: m.id,
                            home: [i * 2, i / 3],
                        })),
                    }),
                "homes, one missing": (tx) =>
                    updateMarcherHomesInTransaction({
                        tx,
                        modifiedHomes: [
                            { marcherId: marchers[0]!.id, home: [1, 2] },
                            { marcherId: 99999, home: [1, 2] },
                            { marcherId: marchers[1]!.id, home: [1, 2] },
                        ],
                    }),
                "assignments, some with nothing to change": (tx) =>
                    updateTimelineAssignmentsInTransaction({
                        tx,
                        modifiedAssignments: assignments.map((a, i) =>
                            i % 3 === 0
                                ? { id: a.id }
                                : { id: a.id, layer: a.layer + 5 },
                        ),
                    }),
                "assignments, a trigger refusing one": (tx) =>
                    updateTimelineAssignmentsInTransaction({
                        tx,
                        modifiedAssignments: [
                            { id: assignments[0]!.id, layer: 9 },
                            { id: assignments[1]!.id, endBeat: 100000 },
                            { id: assignments[2]!.id, layer: 9 },
                        ],
                    }),
                "a clip moved past the end of the show": (tx) =>
                    shiftTimelineInTransaction({
                        tx,
                        timelineId: last.id,
                        delta: 1,
                    }),
                "a new undo group past the limit": async (tx) => {
                    await tx
                        .update(schema.history_stats)
                        .set({ group_limit: 2 });
                    await incrementHistoryGroupInTransaction(tx, "undo");
                    return updateTimelineSlotDestinationsInTransaction({
                        tx,
                        moves,
                    });
                },
            };
            const codes: Record<string, string | undefined> = {};
            for (const [name, edit] of Object.entries(edits)) {
                const batched = await outcome(db, edit);
                const looped = await outcome(oneAtATime(db), edit);
                expect(batched, name).toEqual(looped);
                codes[name] = (batched.result as { code?: string }).code;
            }
            expect(codes).toEqual({
                slots: undefined,
                "slots, one missing before one invalid": "E-ARGS",
                "slots, one invalid before one missing": "E-D2",
                homes: undefined,
                "homes, one missing": "E-ARGS",
                "assignments, some with nothing to change": undefined,
                "assignments, a trigger refusing one": "E-A3",
                "a clip moved past the end of the show": undefined,
                "a new undo group past the limit": undefined,
            });

            // The first run did send batches: one statement prepared for all the slots
            const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
            const updates = () =>
                prepare.mock.calls.filter(([text]) =>
                    text.startsWith('update "timeline_slot_destinations"'),
                ).length;
            try {
                await outcome(db, edits.slots!);
                expect(updates()).toBe(1);
                await outcome(oneAtATime(db), edits.slots!);
                expect(updates()).toBe(1 + moves.length);
            } finally {
                prepare.mockRestore();
            }
        });

        it("for whole undoable edits, their undo and their redo", async ({
            db,
            marchersAndPages: _,
        }) => {
            const { slots } = await rowsToEdit(db);
            await db.update(schema.history_stats).set({ group_limit: 2 });
            const before = await dump(db);
            const run = async (on: DbConnection) => {
                const seen: unknown[] = [];
                const stop = subscribeTimelineChanges((e) => seen.push(e));
                try {
                    // More edits than the limit keeps, so the oldest groups go
                    for (let n = 0; n < 4; n++) {
                        await transactionWithHistory(on, `edit ${n}`, (tx) =>
                            updateTimelineSlotDestinationsInTransaction({
                                tx,
                                moves: slots.map((s, i) => ({
                                    transitionId: s.transition_id,
                                    slotIndex: s.slot_index,
                                    point: [n, i],
                                })),
                            }),
                        );
                        seen.push(await dump(on));
                    }
                    for (const step of [
                        performUndo,
                        performUndo,
                        performRedo,
                    ]) {
                        await step(on);
                        seen.push(await dump(on));
                    }
                } finally {
                    stop();
                }
                return seen;
            };
            const batched = await run(db);
            // Put the file back as it was, history included
            await db.run(sql`DELETE FROM history_redo`);
            const restore = slots.map((s) =>
                db
                    .update(schema.timeline_slot_destinations)
                    .set({ x: s.x, y: s.y })
                    .where(eq(schema.timeline_slot_destinations.id, s.id)),
            );
            for (const query of restore) await query;
            for (const table of [
                "history_undo",
                "history_redo",
                "timeline_change_log",
            ])
                await db.run(sql.raw(`DELETE FROM ${table}`));
            await db.run(
                sql.raw(
                    `UPDATE history_stats SET cur_undo_group = ${statsOf(before)[0]}, cur_redo_group = ${statsOf(before)[1]}`,
                ),
            );
            const looped = await run(oneAtATime(db));
            expect(withoutSequences(batched)).toEqual(withoutSequences(looped));
        });
    });

    it("roll the whole edit back when one in the middle fails", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { slots } = await rowsToEdit(db);
        const before = await dump(db);
        const [first, second] = slots;
        await db.run(
            sql.raw(
                `CREATE TRIGGER refuse BEFORE UPDATE ON timeline_slot_destinations WHEN OLD.id = ${slots[3]!.id} BEGIN SELECT RAISE(ABORT, 'E-A1: refused'); END`,
            ),
        );
        const heard = vi.fn();
        const stop = subscribeTimelineChanges(heard);
        await expect(
            transactionWithHistory(db, "refused", (tx) =>
                updateTimelineSlotDestinationsInTransaction({
                    tx,
                    moves: slots.map((s) => ({
                        transitionId: s.transition_id,
                        slotIndex: s.slot_index,
                        point: [1, 1],
                    })),
                }),
            ),
        ).rejects.toMatchObject({
            name: "TimelineWriteError",
            code: "E-A1",
            message: "E-A1: refused",
        });
        stop();
        expect(heard).not.toHaveBeenCalled();
        expect(await dump(db)).toEqual(before);

        // The next edit is unaffected
        await transactionWithHistory(db, "fine", (tx) =>
            updateTimelineSlotDestinationsInTransaction({
                tx,
                moves: [first!, second!].map((s) => ({
                    transitionId: s.transition_id,
                    slotIndex: s.slot_index,
                    point: [2, 2],
                })),
            }),
        );
    });

    it("refuse an edit the commit-time checks refuse, and roll it back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { slots } = await rowsToEdit(db);
        const before = await dump(db);
        const edit = (tx: DbTransaction) =>
            tx
                .delete(schema.timeline_slot_destinations)
                .where(eq(schema.timeline_slot_destinations.id, slots[0]!.id));
        const errors = [];
        for (const on of [db, oneAtATime(db)]) {
            errors.push(
                await transactionWithHistory(on, "one spot short", edit).then(
                    () => null,
                    (error) => ({ code: error.code, message: error.message }),
                ),
            );
            expect(await dump(db)).toEqual(before);
        }
        expect(errors[0]).toMatchObject({ code: "E-T6" });
        expect(errors[0]).toEqual(errors[1]);
    });
});

const statsOf = (tables: Record<string, unknown>): string[] =>
    ((tables.history_stats as string[][])[0] ?? [])
        .slice(1, 3)
        .map((v) => v.replace(/^\w+:/, ""));

/** History rows' own numbers go on counting after the first run, so compare them from the first. */
const withoutSequences = (seen: unknown[]): unknown => {
    const firsts = new Map<string, number>();
    return seen.map((entry) => {
        if (!entry || typeof entry !== "object" || !("history_undo" in entry))
            return entry;
        const tables = entry as Record<string, string[][]>;
        for (const name of ["history_undo", "history_redo"])
            tables[name] = tables[name]!.map(([seq, ...rest]) => {
                const n = Number(seq!.replace(/^\w+:/, ""));
                if (!firsts.has(name)) firsts.set(name, n);
                return [String(n - firsts.get(name)!), ...rest];
            });
        return tables;
    });
};

describe("batchInTransaction", () => {
    const setUp = () => {
        const singles: string[] = [];
        const db = drizzle(
            async (text) => {
                singles.push(text);
                return { rows: text.startsWith("select") ? [[1]] : [] };
            },
            { schema, casing: "snake_case" },
        );
        const beat = (tx: Pick<DbTransaction, "select">, id: number) =>
            tx
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .where(eq(schema.beats.id, id));
        return { db, singles, beat };
    };

    it("sends runs of one statement together, split at the limit", async () => {
        const { db, beat } = setUp();
        const sent: { statements: number; runs: number }[] = [];
        registerExecBatch(db, async (statements) => {
            const params = statements.flatMap((s) => s.paramSets);
            sent.push({ statements: statements.length, runs: params.length });
            return params.map(([id]) => ({ rows: [[id]] }));
        });
        const ids = Array.from({ length: EXEC_BATCH_LIMIT + 5 }, (_, i) => i);
        const rows = await db.transaction((tx) =>
            batchInTransaction(
                tx as unknown as DbTransaction,
                ids.map((id) => beat(tx as unknown as DbTransaction, id)),
            ),
        );
        expect(rows.map(([row]) => row!.id)).toEqual(ids);
        expect(sent).toEqual([
            { statements: 1, runs: EXEC_BATCH_LIMIT },
            { statements: 1, runs: 5 },
        ]);
    });

    it("sends one at a time outside a transaction, and without a batch", async () => {
        const { db, singles, beat } = setUp();
        const two = (tx: unknown) =>
            batchInTransaction(tx as DbTransaction, [
                beat(tx as DbTransaction, 1),
                beat(tx as DbTransaction, 2),
            ]);
        await db.transaction(two);
        expect(singles).toHaveLength(4);
        const send = vi.fn();
        registerExecBatch(db, send);
        await two(db);
        expect(singles).toHaveLength(6);
        expect(send).not.toHaveBeenCalled();
    });

    it("fails as a single query does, with the database's error as the cause", async () => {
        const { db, beat } = setUp();
        const cause = new Error("E-A1: no");
        registerExecBatch(db, async () => {
            throw cause;
        });
        const error = await db
            .transaction((tx) =>
                batchInTransaction(tx as unknown as DbTransaction, [
                    beat(tx as unknown as DbTransaction, 1),
                ]),
            )
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DrizzleQueryError);
        expect((error as Error).cause).toBe(cause);
    });

    it("sends nothing for no queries", async () => {
        const { db, singles } = setUp();
        const send = vi.fn();
        registerExecBatch(db, send);
        await db.transaction((tx) =>
            batchInTransaction(tx as unknown as DbTransaction, []),
        );
        expect(send).not.toHaveBeenCalled();
        expect(singles).toEqual(["begin", "commit"]);
    });
});
