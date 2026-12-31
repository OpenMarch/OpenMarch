import { expect } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createResolver, type PathParams, type XY } from "@openmarch/core";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import { readTimelineTables } from "@/timeline/timelineRows";
import {
    findTrailDrawTarget,
    findTrailRouteTarget,
} from "@/pathways/pathTarget";
import { trailDistances } from "@/pathways/pathBigSteps";
import { performRedo, performUndo } from "../history";
import { moveMarchersInTarget } from "../timelineMoves";
import {
    dragTrail,
    planTrailDrag,
    trailDragPreview,
} from "../timelineTrailDrag";
import { rippleTrail } from "../timelineTrailRipple";
import {
    editTrailPoints,
    followTrail,
    keptLineUpAt,
    redrawnLineUpAt,
    reverseTrail,
} from "../timelineTrails";

keepFixturesInPageMode("its tests convert the show themselves");

/**
 * A corner that one trail leaves between two marchers, followed by the next trail (#1400, spec
 * R-9″, ADR 0030): marchers 1 to 6 of the converted `marchersAndPages` show stand 2 steps apart in
 * a level line, follow a trail that turns at an odd step, then follow another one page later.
 */

const LINE = [1, 2, 3, 4, 5, 6];
const FIRST = { start: 9, end: 17 };
const SECOND = { start: 17, end: 33 };

const resolverOf = async (db: DbConnection) =>
    createResolver((await readTimelineTables(db)).snapshot);
const versionOf = async (db: DbConnection) =>
    (await db
        .select({ version: sql<number>`user_version` })
        .from(sql`pragma_user_version`)
        .get())!.version;
const paramsOf = async (db: DbConnection, id: number) => {
    const T = schema.timeline_transitions;
    const row = await db.select().from(T).where(eq(T.id, id)).get();
    return JSON.parse(row!.path_params!) as PathParams;
};
const gap = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** How far `p` is from the polyline `pts` */
const offWay = (p: readonly number[], pts: readonly XY[]) =>
    Math.min(
        ...pts.slice(1).map((b, i) => {
            const a = pts[i]!;
            const dx = b[0] - a[0];
            const dy = b[1] - a[1];
            const f = Math.max(
                0,
                Math.min(
                    1,
                    ((p[0]! - a[0]) * dx + (p[1]! - a[1]) * dy) /
                        (dx * dx + dy * dy),
                ),
            );
            return gap([a[0] + dx * f, a[1] + dy * f], [p[0]!, p[1]!]);
        }),
    );

/** Page 2's trail: 7 steps on, then 5 across, so the corner is between two marchers after it */
async function roundTheCorner(db: DbConnection) {
    await convertPagesToTimeline(db);
    const r = await resolverOf(db);
    const starts = LINE.map((m) => r.positionAt(m, 9) as XY);
    const step = (starts[1]![0] - starts[0]![0]) / 2;
    const leader = starts[5]!;
    const corner: XY = [leader[0] + 7 * step, leader[1]];
    const turned: XY = [corner[0], corner[1] - 5 * step];
    const drag = (window: typeof FIRST, trail: XY[]) =>
        dragTrail({
            db,
            window,
            marcherIds: LINE,
            leaderId: 6,
            points: trail.map((at) => ({ at })),
            spacing: { kind: "keep" },
            step,
            ends: "trail",
        });
    const first = await drag(FIRST, [corner, turned]);
    /** The whole way, from the tail's start to past both trails */
    const on: XY = [turned[0], turned[1] - 9 * step];
    const way: XY[] = [starts[0]!, corner, on];
    return { step, corner, turned, on, way, first, drag };
}

const spotsAt = async (db: DbConnection, beat: number) => {
    const r = await resolverOf(db);
    return LINE.map((m) => r.positionAt(m, beat) as XY);
};

describeDbTests("A trail keeps an earlier trail's corner (#1400)", (it) => {
    it("the line walks round it and stops at the spacing it had; the drawing is what's written; one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { step, corner, turned, on, way, first, drag } =
            await roundTheCorner(db);
        // The first trail has nothing to keep, and the file says nothing new
        expect((await paramsOf(db, first.transitionId)).lineUp).toBeUndefined();
        const before = await versionOf(db);
        expect(before).toBeLessThan(28);
        // One gap has the corner in it: 1 step before it and 1 after
        const stood = await spotsAt(db, 17);
        const cut = stood.slice(1).map((p, q) => gap(p, stood[q]!) / step);
        expect(cut.filter((g) => Math.abs(g - 2) > 1e-6)).toEqual([
            expect.closeTo(Math.SQRT2, 6),
        ]);

        const lineUp = await keptLineUpAt(db, LINE, 17);
        expect(lineUp).toEqual([stood[0], corner, turned]);
        const plan = planTrailDrag(
            stood,
            [{ at: on }],
            { kind: "keep" },
            step,
            lineUp,
        );
        const second = await drag(SECOND, [on]);
        expect((await paramsOf(db, second.transitionId)).lineUp).toEqual(
            lineUp,
        );
        expect(await versionOf(db)).toBe(28);

        const r = await resolverOf(db);
        for (let b = 17; b <= 33; b += 0.25) {
            const preview = trailDragPreview(plan, (b - 17) / 16);
            LINE.forEach((m, q) => {
                const p = r.positionAt(m, b);
                expect(offWay(p, way), `M${m}@${b} off the way`).toBeLessThan(
                    1e-6,
                );
                expect(gap(p as XY, preview[q]!)).toBeLessThan(1e-9);
            });
        }
        // Past the corner, everyone is 2 steps from the next again
        const ends = await spotsAt(db, 33);
        ends.slice(1).forEach((p, q) =>
            expect(gap(p, ends[q]!) / step).toBeCloseTo(2, 6),
        );

        expect((await performUndo(db)).success).toBe(true);
        expect(await spotsAt(db, 17)).toEqual(stood);
        expect(await keptLineUpAt(db, LINE, 17)).toEqual(lineUp);
        expect((await performRedo(db)).success).toBe(true);
        expect(await spotsAt(db, 33)).toEqual(ends);
    });

    it("an edit to the earlier trail's corner afterwards leaves the later page as it was drawn", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { step, corner, turned, on, first, drag } =
            await roundTheCorner(db);
        await drag(SECOND, [on]);
        const walk = async () => {
            const r = await resolverOf(db);
            return LINE.map((m) =>
                Array.from({ length: 33 }, (_, i) =>
                    r.positionAt(m, 17 + i / 2),
                ),
            );
        };
        const before = await walk();
        await editTrailPoints({
            db,
            routeId: first.routeId,
            points: [{ at: [corner[0], corner[1] + 2 * step] }, { at: turned }],
        });
        expect(await walk()).toEqual(before);
    });

    it("Keep end spots and Ripple in follow it too, into the same spots", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { step, on, way, drag } = await roundTheCorner(db);
        const spots = LINE.map(
            (_, q): XY => [on[0] + 2 * (5 - q) * step, on[1]],
        );
        await drag(SECOND, [on]);
        expect((await performUndo(db)).success).toBe(true);
        await moveMarchersInTarget({
            db,
            target: { kind: "range", ...SECOND },
            moves: LINE.map((marcherId, q) => ({
                marcherId,
                x: spots[q]![0],
                y: spots[q]![1],
            })),
        });
        const full: XY[] = [...way, spots[0]!, spots[5]!];
        const onTheWay = async (id: number) => {
            expect((await paramsOf(db, id)).lineUp).toHaveLength(3);
            const r = await resolverOf(db);
            for (let b = 17; b <= 33; b += 0.5)
                for (const m of LINE)
                    expect(offWay(r.positionAt(m, b), full)).toBeLessThan(1e-6);
        };
        const rippled = await rippleTrail({ db, window: SECOND, marcherIds: LINE, leaderId: 6, points: [{ at: on }] }); // prettier-ignore
        await onTheWay(rippled.transitionId);
        expect((await performUndo(db)).success).toBe(true);
        const kept = await dragTrail({ db, window: SECOND, marcherIds: LINE, leaderId: 6, points: [{ at: on }], spacing: { kind: "keep" }, step, ends: "keep" }); // prettier-ignore
        await onTheWay(kept.transitionId);

        // As 0.2.2 saved it, the other end leading: drawn again it takes the corner and stays so
        const T = schema.timeline_transitions;
        await reverseTrail({ db, routeId: kept.routeId });
        await db
            .update(T)
            .set({ path_params: '{"waypoints":[],"reverse":true}' })
            .where(eq(T.id, kept.transitionId));
        const { timeline_id: timelineId } = (await db
            .select()
            .from(T)
            .where(eq(T.id, kept.transitionId))
            .get())!;
        const cutting = await spotsAt(db, 33);
        const again = await followTrail({
            db,
            timelineId,
            marcherIds: LINE,
            points: [],
        });
        expect(again.redrawn).toBe(true);
        const params = await paramsOf(db, kept.transitionId);
        expect(params.reverse).toBe(true);
        expect(params.lineUp).toHaveLength(3);
        expect(await spotsAt(db, 33)).toEqual(cutting);
    });

    it("one row of a staggered form walks straight on, not through the other row's spots", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const starts = await spotsAt(db, 9);
        const step = (starts[1]![0] - starts[0]![0]) / 2;
        for (const line of [LINE, [1, 2, 3]]) {
            const spots = line.map(
                (_, q): XY => [
                    starts[q]![0] + 14 * step,
                    starts[q]![1] + (q % 2) * step,
                ],
            );
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...FIRST },
                moves: line.map((marcherId, q) => ({
                    marcherId,
                    x: spots[q]![0],
                    y: spots[q]![1],
                })),
            });
            await dragTrail({ db, window: FIRST, marcherIds: line, leaderId: line.at(-1)!, points: [], spacing: { kind: "keep" }, step, ends: "keep" }); // prettier-ignore
            const version = await versionOf(db);
            const row = line.filter((m) => m % 2);
            const leader = row.at(-1)!;
            const front = spots[leader - 1]!;
            const on: XY = [front[0] + 8 * step, front[1]];
            const second = await dragTrail({ db, window: SECOND, marcherIds: row, leaderId: leader, points: [{ at: on }], spacing: { kind: "keep" }, step, ends: "trail" }); // prettier-ignore
            expect(
                (await paramsOf(db, second.transitionId)).lineUp,
            ).toBeUndefined();
            expect(await versionOf(db)).toBe(version);
            const r = await resolverOf(db);
            for (let b = 17; b <= 33; b += 0.25)
                for (const m of row)
                    expect(r.positionAt(m, b)[1]).toBeCloseTo(front[1], 6);
            row.forEach((m) =>
                expect(
                    (r.positionAt(m, 33)[0] - spots[m - 1]![0]) / step,
                ).toBeCloseTo(8, 6),
            );
            // the second trail, the first and the move into the form
            for (let i = 0; i < 3; i++)
                expect((await performUndo(db)).success).toBe(true);
        }
    });

    it("two trails almost straight on leave the file at its version", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const [first, second] = await spotsAt(db, 9);
        const leader = (await spotsAt(db, 9))[5]!;
        const step = (second![0] - first![0]) / 2;
        const drag = (window: typeof FIRST, at: XY) =>
            dragTrail({ db, window, marcherIds: LINE, leaderId: 6, points: [{ at }], spacing: { kind: "keep" }, step, ends: "trail" }); // prettier-ignore
        const on: XY = [leader[0] + 7 * step, leader[1] - 0.2 * step];
        await drag(FIRST, on);
        const version = await versionOf(db);
        const then = await drag(SECOND, [on[0] + 8 * step, on[1]]);
        expect((await paramsOf(db, then.transitionId)).lineUp).toBeUndefined();
        expect(await versionOf(db)).toBe(version);
    });

    it("a trail saved without it plays as it did until it's drawn again; Reverse keeps it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { on, way, turned, drag } = await roundTheCorner(db);
        const second = await drag(SECOND, [on]);
        const T = schema.timeline_transitions;
        // As 0.2.2 saved it
        await db
            .update(T)
            .set({ path_params: '{"waypoints":[],"ends":"along"}' })
            .where(eq(T.id, second.transitionId));
        const worst = async () => {
            const r = await resolverOf(db);
            let off = 0;
            for (let b = 17; b <= 33; b += 0.25)
                for (const m of LINE)
                    off = Math.max(off, offWay(r.positionAt(m, b), way));
            return off;
        };
        const spots = await spotsAt(db, 33);
        expect(await worst()).toBeGreaterThan(1);
        const middle: XY = [on[0], (on[1] + turned[1]) / 2];
        await editTrailPoints({
            db,
            routeId: second.routeId,
            points: [{ at: middle }, { at: on }],
        });
        expect(await worst()).toBeGreaterThan(1);

        // Drawn again: read as it's stored, and the pen asks what it would keep
        const target = await findTrailDrawTarget(
            db,
            await resolverOf(db),
            LINE,
            new Map(),
            30,
        );
        const timelineId = (target as { timelineId: number }).timelineId;
        expect(target).toMatchObject({
            routeId: second.routeId,
            trail: { lineUp: null },
        });
        const kept = await keptLineUpAt(db, LINE, 17);
        expect(await redrawnLineUpAt(db, second.routeId)).toEqual(kept);
        const again = await followTrail({
            db,
            timelineId,
            marcherIds: LINE,
            points: [{ at: on }],
        });
        expect(again.redrawn).toBe(true);
        expect((await paramsOf(db, second.transitionId)).lineUp).toEqual(kept);
        expect(await worst()).toBeLessThan(1e-6);
        expect(await spotsAt(db, 33)).toEqual(spots);
        // the stored trail shown: each walks its own whole distance, the corner included
        const shown = await findTrailRouteTarget(
            db,
            await resolverOf(db),
            second.routeId,
            new Map(),
        );
        const { members, lineUp } = shown!.trail!;
        const entry = (await resolverOf(db)).ftlEntry(second.transitionId);
        const walked = trailDistances(members, 0, lineUp);
        const without = trailDistances(members, 0);
        expect(walked[0]! - without[0]!).toBeCloseTo(
            entry.startDist[5]! -
                members
                    .slice(1)
                    .reduce(
                        (d, m, q) =>
                            d +
                            Math.hypot(
                                m.from.x - members[q]!.from.x,
                                m.from.y - members[q]!.from.y,
                            ),
                        0,
                    ),
            6,
        );

        // Reverse is only for trails into end spots
        const before = await paramsOf(db, second.transitionId);
        await db
            .update(T)
            .set({
                path_params: JSON.stringify({ ...before, ends: undefined }),
            })
            .where(eq(T.id, second.transitionId));
        await reverseTrail({ db, routeId: second.routeId });
        expect(await paramsOf(db, second.transitionId)).toEqual({
            waypoints: [],
            reverse: true,
            lineUp: before.lineUp,
        });
    });
});
