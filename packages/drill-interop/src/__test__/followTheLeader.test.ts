import { describe, expect, it } from "vitest";
import { parseDrillDocument } from "../document";
import { FIT_TOLERANCE_STEPS } from "../motion/fitMove";
import {
    fillFollowGroups,
    FOLLOW_SPOT_TOLERANCE_STEPS,
} from "../motion/followTheLeader";
import type { DrillPoint, DrillSet, DrillShow } from "../types";
import {
    STEP,
    arcFollowShow,
    columnShow,
    followShow,
    quarterArcShow,
    trailFollowShow,
} from "./threeDzShows";
import {
    writeThreeDj,
    type Synth3dMarker,
    type Synth3dShow,
} from "./threeDzWriter";

const read = async (source: Synth3dShow) =>
    parseDrillDocument(await writeThreeDj(source));

const labels = (show: DrillShow, ids: string[]) =>
    ids.map((id) => show.performers.find((p) => p.id === id)!.label);

const near = (a: DrillPoint, b: DrillPoint, eps = 1e-4) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= eps;

/** The L-shaped trail of {@link followShow}: east along y = 0 to the origin, then north. */
const lTrail = (s: number) =>
    s <= 0 ? { x: s * STEP, y: 0 } : { x: 0, y: s * STEP };

/** A point `x`, `y` steps from field center. */
const at = (x: number, y: number) => ({ x: x * STEP, y: y * STEP });

/** Marcher T`index`, at `place(count)` each count. */
const cast = (
    index: number,
    place: (count: number) => DrillPoint,
): Omit<Synth3dMarker, "track"> & { place: typeof place } => ({
    id: String(index),
    kind: "cast",
    label: `T${index}`,
    place,
});

/** A show of `counts` counts with sets on its first and last count. */
const showOf = (
    counts: number,
    marchers: ReturnType<typeof cast>[],
): Synth3dShow => ({
    markers: marchers.map(({ place, ...m }) => ({
        ...m,
        track: Array.from({ length: counts + 1 }, (_, c) => place(c)),
    })),
    sets: [
        { name: "1", count: 0 },
        { name: "2", count: counts },
    ],
});

describe("follow the leader", () => {
    it("five marchers round a corner are one group, tail to leader", async () => {
        const show = await read(followShow());
        const groups = show.sets[1]!.followTheLeader!;
        expect(groups).toHaveLength(1);
        expect(labels(show, groups[0]!.performerIds)).toEqual([
            "T5",
            "T4",
            "T3",
            "T2",
            "T1",
        ]);
        // five member starts (the tail's is the trail's first point), the corner, the leader's end
        const corners = groups[0]!.trail.filter((p) => !p.smooth);
        expect(corners).toHaveLength(7);
        const expected = [-10, -8, -6, -4, -2, 0, 14].map(lTrail);
        corners.forEach((p, i) => {
            expect(p.x).toBeCloseTo(expected[i]!.x, 3);
            expect(p.y).toBeCloseTo(expected[i]!.y, 3);
        });
        // every member's start is a point of the trail, as the importer looks it up
        const starts = show.sets[0]!.coordinates;
        for (const id of groups[0]!.performerIds) {
            expect(groups[0]!.trail.some((p) => near(p, starts[id]!))).toBe(
                true,
            );
        }
        // members keep their own drawn paths
        for (const id of groups[0]!.performerIds) {
            expect(show.sets[1]!.paths![id]).toBeDefined();
        }
    });

    it("a straight column is not a group", async () => {
        const show = await read(columnShow());
        expect(show.sets[1]!.paths).toBeUndefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("one member 1/2 step off the trail leaves the rest as a group of four or none, never five", async () => {
        const source = followShow();
        const t3 = source.markers.find((m) => m.label === "T3")!;
        t3.track = t3.track.map((p) => ({ x: p!.x, y: p!.y + 0.5 * STEP }));
        const show = await read(source);
        const groups = show.sets[1]!.followTheLeader ?? [];
        const members = groups.flatMap((g) => labels(show, g.performerIds));
        expect(members).not.toContain("T3");
        expect(members).toEqual(["T5", "T4", "T2", "T1"]);
    });

    it("two separate groups in one move are both found", async () => {
        const first = followShow();
        // the same L, 30 steps further up-field (-y), numbered T6 (leader) to T10 (tail)
        const second = trailFollowShow({
            trail: (s) => ({ x: lTrail(s).x, y: lTrail(s).y - 30 * STEP }),
            marchers: 5,
            counts: 16,
            leadStart: -2,
            firstIndex: 6,
        });
        const show = await read({
            ...first,
            markers: [...first.markers, ...second.markers],
        });
        const groups = show.sets[1]!.followTheLeader!;
        expect(groups).toHaveLength(2);
        expect(groups.map((g) => labels(show, g.performerIds)).sort()).toEqual([
            ["T10", "T9", "T8", "T7", "T6"],
            ["T5", "T4", "T3", "T2", "T1"],
        ]);
    });

    it("a lone curved marcher is not a group", async () => {
        const show = await read(quarterArcShow(1));
        expect(show.sets[1]!.paths).toBeDefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("marchers along one arc share a trail whose curve is smooth", async () => {
        const show = await read(arcFollowShow());
        const groups = show.sets[1]!.followTheLeader!;
        expect(groups).toHaveLength(1);
        const [group] = groups;
        expect(labels(show, group!.performerIds)).toEqual([
            "T4",
            "T3",
            "T2",
            "T1",
        ]);
        // only the trail's two ends are corners; everything between lies along the curve
        const trail = group!.trail;
        expect(trail.filter((p) => !p.smooth)).toHaveLength(2);
        expect(trail[0]!.smooth).toBeUndefined();
        expect(trail.at(-1)!.smooth).toBeUndefined();
        const r = 8 * STEP;
        for (const p of trail) {
            expect(
                Math.abs(Math.hypot(p.x, p.y - r) - r) / STEP,
            ).toBeLessThanOrEqual(FIT_TOLERANCE_STEPS);
        }
        const starts = show.sets[0]!.coordinates;
        for (const id of group!.performerIds) {
            expect(trail.some((p) => near(p, starts[id]!))).toBe(true);
        }
    });

    it("a follower's track must pass within the spot tolerance of the start ahead", async () => {
        // Two marchers on one circle of radius 8 steps, the leader half a count ahead. Between
        // two counts the follower's track is a chord, which passes the leader's start (on the
        // circle) by the chord's sag: 8(1 - cos(L/16)) steps for L steps of arc per count.
        const pair = (stepsPerCount: number) =>
            trailFollowShow({
                trail: (s) => {
                    const a = (s * stepsPerCount) / 8;
                    return at(8 * Math.sin(a), 8 - 8 * Math.cos(a));
                },
                marchers: 2,
                counts: 4,
                leadStart: 0.5,
                spacing: 0.5,
            });
        const sag = (stepsPerCount: number) =>
            8 * (1 - Math.cos(stepsPerCount / 16));
        expect(sag(1.8)).toBeLessThan(FOLLOW_SPOT_TOLERANCE_STEPS);
        expect(sag(3.6)).toBeGreaterThan(FOLLOW_SPOT_TOLERANCE_STEPS);
        const close = await read(pair(1.8));
        expect(
            close.sets[1]!.followTheLeader!.map((g) =>
                labels(close, g.performerIds),
            ),
        ).toEqual([["T2", "T1"]]);
        const wide = await read(pair(3.6));
        expect(wide.sets[1]!.paths).toBeDefined();
        expect(wide.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("a marcher that walks to another's start and stops there is not following", async () => {
        // A walks 8 steps east and ends on B's start; B leaves on a curve
        const show = await read(
            showOf(8, [
                cast(1, (c) => at(-8 + c, 0)),
                cast(2, (c) =>
                    at(8 * Math.sin(c / 8), 8 - 8 * Math.cos(c / 8)),
                ),
            ]),
        );
        expect(show.sets[1]!.paths).toBeDefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("a marcher that ends on a start whose owner walks back toward it and turns is not following", async () => {
        const show = await read(
            showOf(8, [
                cast(1, (c) => at(-8 + c, 0)),
                cast(2, (c) => (c <= 4 ? at(-c, 0) : at(-4, c - 4))),
            ]),
        );
        expect(show.sets[1]!.paths).toBeDefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("two marchers whose paths cross at one point are not a group", async () => {
        // A walks east through B's start; B walks north from it, then east
        const show = await read(
            showOf(16, [
                cast(1, (c) => at(-8 + c, 0)),
                cast(2, (c) => (c <= 8 ? at(0, c) : at(c - 8, 8))),
            ]),
        );
        expect(show.sets[1]!.paths).toBeDefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("when the front marchers are already past the corner, the group ends at the last one that turns", async () => {
        // T1 starts 2 steps past the corner and T2 on it: both walk straight north
        const show = await read(
            trailFollowShow({
                trail: lTrail,
                marchers: 5,
                counts: 16,
                leadStart: 2,
            }),
        );
        const groups = show.sets[1]!.followTheLeader!;
        expect(groups.map((g) => labels(show, g.performerIds))).toEqual([
            ["T5", "T4", "T3"],
        ]);
        // the trail ends where T3 ends, 14 steps past the corner
        const end = groups[0]!.trail.at(-1)!;
        expect(end.x).toBeCloseTo(lTrail(14).x, 3);
        expect(end.y).toBeCloseTo(lTrail(14).y, 3);
    });

    it("a leader whose only path is a change of pace on one straight line leads no group", async () => {
        // T1 holds 2 counts, then walks 8 steps east in 6; T2 walks 8 steps east through T1's start
        const show = await read(
            showOf(8, [
                cast(1, (c) => at(c <= 2 ? 0 : ((c - 2) * 8) / 6, 0)),
                cast(2, (c) => at(-2 + c, 0)),
            ]),
        );
        expect(show.sets[1]!.paths?.[show.performers[0]!.id]).toBeDefined();
        expect(show.sets[1]!.followTheLeader).toBeUndefined();
    });

    it("a prop walking the trail is never a member", async () => {
        // followShow with T3 replaced by a prop walking the same spots
        const source = followShow();
        source.markers = source.markers.map((m) =>
            m.label === "T3"
                ? { id: "103", kind: "prop" as const, track: m.track }
                : m,
        );
        const show = await read(source);
        expect(show.props.map((p) => p.id)).toEqual(["103"]);
        expect(show.tracks!["103"]).toBeDefined();
        const groups = show.sets[1]!.followTheLeader!;
        expect(groups.map((g) => labels(show, g.performerIds))).toEqual([
            ["T5", "T4", "T2", "T1"],
        ]);
    });

    it("points are never changed", async () => {
        const show = await read(followShow());
        const before = JSON.stringify(show.tracks);
        const sets: DrillSet[] = show.sets.map(
            ({ followTheLeader: _, ...set }) => set,
        );
        expect(fillFollowGroups(sets, show.tracks!, show.grid)).toBe(1);
        expect(JSON.stringify(show.tracks)).toBe(before);
        expect(JSON.stringify(show.sets[0]!.coordinates)).toBe(
            JSON.stringify(sets[0]!.coordinates),
        );
    });
});
