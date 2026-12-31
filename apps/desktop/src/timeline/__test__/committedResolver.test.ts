import { afterEach, beforeEach, expect, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createResolver } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import type { DbTransaction } from "@/db-functions/types";
import {
    afterHistoryCommit,
    resetTimelineChangeLog,
    transactionWithHistory,
} from "@/db-functions/history";
import { committedResolverIn, readEditPositions } from "../committedResolver";
import { readTimelineTables } from "../timelineRows";
import {
    getTimelineHost,
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
} from "../timelineStore";
import { makeSteps, mulberry32, settled } from "./randomTimelineEdits";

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
