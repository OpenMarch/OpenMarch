import { afterEach, expect } from "vitest";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { sql } from "drizzle-orm";
import { describeDbTests, schema } from "@/test/base";
import type { DbConnection } from "@/db-functions/types";
import { createSqlReadBatch } from "@/global/database/sqlReadBatch";
import { createBeats, FIRST_BEAT_ID } from "@/db-functions/beat";
import { loadTimelineFixture } from "../fixtures/loadTimelineFixture";
import { buildTimelineFixture } from "../fixtures/timelineFixtures";
import {
    acquireExportResolver,
    exportTimelineSamplesJson,
    readExportSnapshot,
} from "../timelineExport";
import { beatAtTime, showEndTime } from "../timeMap";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "../timelineStore";

/**
 * The export helpers on a real database (P7.8, P7.9): a resolver cold-built for the export when
 * the store has none, the store's own when it is ready, the beats with timestamps, and the
 * sample JSON built from them.
 */

afterEach(() => stopTimelineResolver());

type Method = "all" | "run" | "get" | "values";

/**
 * Another window's database, wired like `db.ts`, whose reads reach the connection one at a time:
 * each read (a statement, or a whole batch) starts after the one before it has returned, and
 * `betweenReads` runs before every read but the first, so a test can commit an edit there.
 */
function oneReadAtATimeDb(betweenReads: () => Promise<void>) {
    let reads = 0;
    let previous: Promise<unknown> = Promise.resolve();
    const read = <T>(run: () => Promise<T>): Promise<T> => {
        const next = previous.then(async () => {
            if (reads++ > 0) await betweenReads();
            return run();
        });
        previous = next.catch(() => {});
        return next;
    };
    return drizzle(
        (sql: string, params: any[], method: Method) =>
            read(() => window.electron.sqlProxy(sql, params, method)),
        createSqlReadBatch((queries) =>
            read(() => window.electron.sqlReadBatch(queries)),
        ),
        { schema, casing: "snake_case" },
    ) as unknown as DbConnection;
}

describeDbTests("timeline export helpers", (it) => {
    it("always builds a separate resolver, and an edit committed mid-export doesn't change it", async ({
        db,
    }) => {
        const loaded = await loadTimelineFixture(
            db,
            buildTimelineFixture("G8"),
            {
                beatOffset: 1,
            },
        );
        const id = loaded.marchers.get(1)!;

        await startTimelineResolver(db);
        const stored = useTimelineResolverStore.getState().resolver!;
        const exportResolver = await acquireExportResolver(db);
        expect(exportResolver).not.toBe(stored);
        const beatsToSample = [1, 3.5, 6, 9];
        const before = beatsToSample.map((b) =>
            exportResolver.positionAt(id, b),
        );
        for (let i = 0; i < before.length; i++)
            expect(before[i]).toEqual(stored.positionAt(id, beatsToSample[i]!));

        // An edit commits while the export is running; the store follows it in place
        await loadTimelineFixture(db, buildTimelineFixture("G1"), {
            beatOffset: 1,
        });
        await timelineResolverSettled();
        expect(
            useTimelineResolverStore.getState().resolver!.marcherIds(),
        ).toHaveLength(2);

        expect(exportResolver.marcherIds()).toEqual([id]);
        expect(
            beatsToSample.map((b) => exportResolver.positionAt(id, b)),
        ).toEqual(before);
    });

    it("reads the beats with cumulative timestamps and exports samples from them", async ({
        db,
    }) => {
        await createBeats({
            db,
            newBeats: Array.from({ length: 12 }, () => ({
                duration: 0.5,
                include_in_measure: true,
            })),
        });
        const loaded = await loadTimelineFixture(
            db,
            buildTimelineFixture("G8"),
            { beatOffset: 1 },
        );
        const { beats } = await readExportSnapshot(db);
        expect(beats.length).toBeGreaterThan(8);
        expect(beats[1]!.timestamp).toBe(0);
        expect(beatAtTime(beats, 0)).toBe(1);

        const json = JSON.parse(await exportTimelineSamplesJson(db)) as {
            tolerance: number;
            marchers: { marcherId: number; samples: number[][] }[];
        };
        expect(json.tolerance).toBe(0.01);
        expect(json.marchers.map((m) => m.marcherId)).toEqual([
            loaded.marchers.get(1),
        ]);
        const samples = json.marchers[0]!.samples;
        expect(samples[0]![0]).toBe(0);
        expect(samples.at(-1)![0]).toBeCloseTo(showEndTime(beats), 9);
        // An arc needs more than its two ends
        expect(samples.length).toBeGreaterThan(4);
    });

    it("reads the beats in the same snapshot as the resolver, so a tempo edit can't land between them (#244)", async ({
        db,
    }) => {
        await createBeats({
            db,
            newBeats: Array.from({ length: 12 }, () => ({
                duration: 0.5,
                include_in_measure: true,
            })),
        });
        await loadTimelineFixture(db, buildTimelineFixture("G8"), {
            beatOffset: 1,
        });
        const before = await exportTimelineSamplesJson(db);

        // One edit: the tempo halves, and the marcher's move goes away
        const edit = () =>
            db.transaction(async (tx) => {
                await tx.run(
                    sql`UPDATE beats SET duration = duration * 2 WHERE id <> ${FIRST_BEAT_ID}`,
                );
                await tx.run(sql`DELETE FROM timeline_assignments`);
            });

        let edited = false;
        const view = oneReadAtATimeDb(async () => {
            if (edited) return;
            edited = true;
            await edit();
        });
        const exported = await exportTimelineSamplesJson(view);
        if (!edited) await edit();
        const after = await exportTimelineSamplesJson(db);
        expect(after).not.toBe(before);

        // One committed state, before or after the edit, never the resolver of one and the beats of the other
        expect([before, after]).toContain(exported);
    });
});
