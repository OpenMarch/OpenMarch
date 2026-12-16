import { expect } from "vitest";
import { eq } from "drizzle-orm";
import { createResolver } from "@openmarch/core";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import { readTimelineTables } from "@/timeline/timelineRows";
import { removeMarchersFromTimeline } from "@/db-functions/timelineMembership";
import { drawGroupRoute } from "@/db-functions/timelineGroupRoutes";
import { drawRoute } from "@/db-functions/timelineRoutes";
import {
    findGroupTarget,
    findPathTarget,
    groupMoveAt,
    PathReads,
} from "@/pathways/pathTarget";

keepFixturesInPageMode("its tests convert the show themselves");

/**
 * The path pen asks `groupMoveAt` for every selected marcher each time the selection or the
 * resolver changes, including after an undo that selects a whole ensemble (#1119). It reads all
 * of their moves in one query rather than one per marcher, with the same answers.
 */

/** `db` with a count of the SELECT statements it starts */
const countingSelects = (db: DbConnection) => {
    const counter = { selects: 0 };
    const counted = new Proxy(db, {
        get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver);
            if (property !== "select" || typeof value !== "function")
                return value;
            return (...args: unknown[]) => {
                counter.selects++;
                return value.apply(target, args);
            };
        },
    });
    return { db: counted, counter };
};

const timelineStartingAt = async (db: DbConnection, start: number) =>
    (await db
        .select()
        .from(schema.timelines)
        .where(eq(schema.timelines.start_beat, start))
        .get())!;

describeDbTests("groupMoveAt reads every marcher's move at once", (it) => {
    it("one query for the whole selection, whatever its size", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const ids = createResolver(
            (await readTimelineTables(db)).snapshot,
        ).marcherIds();
        expect(ids.length).toBeGreaterThan(2);
        const page2 = await timelineStartingAt(db, 9);

        const { db: counted, counter } = countingSelects(db);
        expect(await groupMoveAt(counted, ids, 12)).toEqual({
            kind: "move",
            timelineId: page2.id,
            start: page2.start_beat,
            end: page2.end_beat,
        });
        expect(counter.selects).toBe(1);
    });

    it("names the first marcher, in the order given, with no move there", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const ids = [
            ...createResolver(
                (await readTimelineTables(db)).snapshot,
            ).marcherIds(),
        ];
        const page2 = await timelineStartingAt(db, 9);
        // Two marchers out of page 2's move: they hold through it
        const out = [ids[3]!, ids[1]!];
        await removeMarchersFromTimeline({
            db,
            timelineId: page2.id,
            marcherIds: out,
        });
        const { db: counted, counter } = countingSelects(db);
        expect(
            await groupMoveAt(counted, [ids[0]!, ids[3]!, ids[1]!], 12),
        ).toEqual({ kind: "noMove", marcherId: ids[3] });
        expect(
            await groupMoveAt(counted, [ids[0]!, ids[1]!, ids[3]!], 12),
        ).toEqual({ kind: "noMove", marcherId: ids[1] });
        expect(counter.selects).toBe(2);
        expect(await groupMoveAt(db, [], 12)).toEqual({ kind: "twoMoves" });
    });

    it("targets asked for together share their reads, with the same answers", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const resolver = createResolver(
            (await readTimelineTables(db)).snapshot,
        );
        const ids = resolver.marcherIds();
        const page2 = await timelineStartingAt(db, 9);
        const at = (m: number) => resolver.positionAt(m, 9);
        // An own path for one marcher and a group path for two others
        await drawRoute({
            db,
            timelineId: page2.id,
            marcherId: ids[0]!,
            points: [{ at: [at(ids[0]!)[0] + 20, at(ids[0]!)[1] + 20] }],
        });
        await drawGroupRoute({
            db,
            timelineId: page2.id,
            marcherIds: [ids[1]!, ids[2]!],
            points: [{ at: [at(ids[1]!)[0] + 20, at(ids[1]!)[1] - 20] }],
        });
        const r = createResolver((await readTimelineTables(db)).snapshot);
        const drills = new Map<number, string>();
        // Each marcher on its own, as the pen asks for the selection's own lines
        const each = async (database: DbConnection, reads?: PathReads) => {
            const out = [];
            for (const id of ids)
                out.push([
                    await findGroupTarget(database, r, [id], drills, 12, reads),
                    await findPathTarget(database, r, id, 12, reads),
                ]);
            return out;
        };
        const alone = await each(db);
        expect(alone[0]![1]).toMatchObject({ marcherId: ids[0] });
        expect(alone[0]![1]!.routeId).not.toBeNull();
        expect(alone[1]![0]).toMatchObject({ group: expect.anything() });

        const { db: counted, counter } = countingSelects(db);
        const reads = new PathReads(counted, 12);
        await reads.preloadLanes(ids);
        expect(await each(counted, reads)).toEqual(alone);
        // Moves, lanes, the move's group paths and its routes: once each, not once per marcher
        expect(counter.selects).toBeLessThanOrEqual(4);
    });
});
