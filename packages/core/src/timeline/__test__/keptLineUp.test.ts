/**
 * The corners a line-up keeps (spec R-9″, ADR 0030; #1400): a line that stopped part way round a
 * corner follows its next trail round that corner, not across it.
 *
 * Expected positions are worked by hand on corners, never from `../geom`.
 */
import { describe, expect, it } from "vitest";
import { createOracle } from "../oracle";
import { createCachedResolver } from "../resolver";
import { lineUpToKeep, lineUpToRedraw } from "../keptLineUp";
import { trailCornerCounts } from "../trailCorners";
import { walkedPath, walkedPathPointAt } from "../walkedPath";
import type {
    PathParams,
    RoutePoint,
    TimelineSnapshot,
    TransitionRow,
    XY,
} from "../types";
import { validatePathParams } from "../validate";
import { mulberry32 } from "./showGenerators";
// @ts-expect-error: the spec's reference implementation is plain JavaScript
import { makeOracle } from "../../../../../docs/timeline/ref/oracle.mjs";

const refOracle = makeOracle as (db: TimelineSnapshot) => {
    positionAt(m: number, b: number): XY;
};
const near = (a: XY, b: XY, eps = 1e-9) =>
    Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;

/** A point at distance `d` along a polyline, by a linear scan (this file's own). */
function along(pts: XY[], d: number): XY {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (d <= acc + len && len > 0) {
            const f = (d - acc) / len;
            return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        }
        acc += len;
    }
    return pts[pts.length - 1]!;
}

const points = (pts: XY[]): RoutePoint[] =>
    pts.map((at, i) => ({ id: `p${i}`, at }));

/** One trail after another by the same line, each over 16 counts */
interface Leg {
    trail: XY[];
    spots: XY[];
    params?: PathParams;
}

function show(homes: XY[], legs: Leg[]): TimelineSnapshot {
    const transitions: Record<number, TransitionRow> = {};
    const routes: NonNullable<TimelineSnapshot["routes"]> = {};
    const assignments: TimelineSnapshot["assignments"] = [];
    let starts = homes;
    legs.forEach(({ trail, spots, params }, i) => {
        const id = i + 1;
        const start = i * 16;
        transitions[id] = {
            id,
            start,
            end: start + 16,
            dest: null,
            points: spots,
            slots: homes.length,
            style: "follow_the_leader",
            order: "slot",
            params: { waypoints: [], ends: "along", ...params },
            route: id,
        };
        routes[id] = {
            geometry: {
                v: 1,
                from: starts.at(-1)!,
                to: trail.at(-1)!,
                points: points(trail),
            },
        };
        homes.forEach((_, slot) =>
            assignments.push({
                id: assignments.length + 1,
                marcher: slot + 1,
                transition: id,
                slot,
                start,
                end: start + 16,
                layer: 0,
            }),
        );
        starts = spots;
    });
    // copied, so a test may change its show
    return structuredClone({
        marchers: homes.map((home, i) => ({ id: i + 1, home })),
        shapes: {},
        transitions,
        routes,
        assignments,
    });
}

/** Five marchers 2 apart; the first trail turns up at (19, 0), between the second and third */
const HOMES: XY[] = [0, 2, 4, 6, 8].map((x) => [x, 0]);
const WAY: XY[] = [
    [0, 0],
    [19, 0],
    [19, 40],
];
const LINE = [1, 2, 3, 4, 5];
/** Where everyone is after walking `d` of `WAY` from home */
const after = (d: number) => LINE.map((_, q) => along(WAY, 2 * q + d));
const FIRST: Leg = {
    trail: [
        [19, 0],
        [19, 5],
    ],
    spots: after(16),
};
const KEPT: XY[] = [
    [16, 0],
    [19, 0],
    [19, 5],
];

const keptIn = (db: TimelineSnapshot, line = LINE, beat = 16) =>
    lineUpToKeep(db, createCachedResolver(structuredClone(db)), line, beat);

const redrawnFrom = (
    db: TimelineSnapshot,
    stored: XY[] | null,
    line: number[],
) =>
    lineUpToRedraw(
        db,
        createCachedResolver(structuredClone(db)),
        line,
        16,
        stored,
    );

describe("the line a trail starts along (lineUpToKeep)", () => {
    it("is the earlier trail's way through the line, with the corner between two marchers", () => {
        expect(FIRST.spots[1]).toEqual([18, 0]);
        expect(FIRST.spots[2]).toEqual([19, 1]);
        expect(keptIn(show(HOMES, [FIRST]))).toEqual(KEPT);
        // still there after they have stood a while
        expect(keptIn(show(HOMES, [FIRST]), LINE, 40)).toEqual(KEPT);
    });

    it("is the same line for either end leading", () => {
        const line = keptIn(show(HOMES, [FIRST]), [5, 4, 3, 2, 1]);
        expect(line).toEqual(KEPT);
    });

    it("is null for a corner too slight to be off straight, and otherwise always valid", () => {
        // two marchers half a unit before and after a corner of `degrees`
        const corner = (degrees: number) => {
            const a = (degrees * Math.PI) / 180;
            const out = (d: number): XY => [
                10 + d * Math.cos(a),
                d * Math.sin(a),
            ];
            return keptIn(
                show(
                    [
                        [0, 0],
                        [1, 0],
                    ],
                    [
                        {
                            trail: [[10, 0], out(0.5)],
                            spots: [[9.5, 0], out(0.5)],
                        },
                    ],
                ),
                [1, 2],
            );
        };
        expect(corner(2)).toBeNull();
        const line = corner(4);
        expect(line).toHaveLength(3);
        expect(
            validatePathParams("follow_the_leader", {
                waypoints: [],
                lineUp: line!,
            }),
        ).toEqual({ ok: true });
    });

    it("is null when a marcher stands on the corner, when none is between them, or nobody followed", () => {
        // one step on, the second marcher is at the corner
        const onCorner: Leg = {
            trail: [
                [19, 0],
                [19, 6],
            ],
            spots: after(17),
        };
        expect(onCorner.spots[1]).toEqual([19, 0]);
        expect(keptIn(show(HOMES, [onCorner]))).toBeNull();
        const straight: Leg = { trail: [[18, 0]], spots: after(10) };
        expect(keptIn(show(HOMES, [straight]))).toBeNull();
        expect(keptIn(show(HOMES, []))).toBeNull();
        // before the trail has ended
        expect(keptIn(show(HOMES, [FIRST]), LINE, 8)).toBeNull();
    });

    /** `show(HOMES, [FIRST])`, then everyone walks straight to each of `moves`, 16 counts apiece */
    const movedOn = (...moves: XY[][]) => {
        const legs = moves.map((spots): Leg => ({ trail: [[0, 0]], spots }));
        const db = show(HOMES, [FIRST, ...legs]);
        moves.forEach((_, i) =>
            Object.assign(db.transitions[i + 2]!, {
                style: "direct",
                params: null,
                route: null,
            }),
        );
        return db;
    };

    it("is null once someone has moved in a later move, and when they stand in another order", () => {
        const stayed = movedOn(FIRST.spots);
        expect(keptIn(stayed, LINE, 32)).toEqual(KEPT);
        const tailMoved = movedOn([[16, 2], ...FIRST.spots.slice(1)]);
        expect(keptIn(tailMoved, LINE, 32)).toBeNull();
        expect(keptIn(show(HOMES, [FIRST]), [1, 3, 2, 4, 5])).toBeNull();
    });

    it("keeps the corner when someone stepped out and is back on their spot", () => {
        const out: XY[] = [[16, 2], ...FIRST.spots.slice(1)];
        expect(keptIn(movedOn(out, FIRST.spots), LINE, 48)).toEqual(KEPT);
    });

    it("keeps the corner when the trail itself ends someone off its way, not beside the corner", () => {
        const db = show(HOMES, [FIRST]);
        db.transitions[1]!.points![0] = [16, 2];
        expect(keptIn(db)).toEqual([[16, 2], [18, 0], ...KEPT.slice(1)]);
    });

    it("keeps two corners next to each other that marchers stood on a page before", () => {
        // over 2 and on: the third and fourth marchers stop on the two corners
        const way: XY[] = [
            [0, 0],
            [12, 0],
            [12, 2],
            [40, 2],
        ];
        const homes = [0, 2, 4, 6, 8, 10].map((x): XY => [x, 0]);
        const line = [1, 2, 3, 4, 5, 6];
        const at = (d: number) => homes.map((_, q) => along(way, 2 * q + d));
        const jog: Leg = {
            trail: [way[1]!, way[2]!, at(8)[5]!],
            spots: at(8),
        };
        expect(jog.spots.slice(2, 4)).toEqual([way[1], way[2]]);
        const on: Leg = { trail: [at(9)[5]!], spots: at(9) };
        expect(keptIn(show(homes, [jog]), line)).toBeNull();
        expect(keptIn(show(homes, [jog, on]), line, 32)).toEqual([
            at(9)[0],
            way[1],
            way[2],
            at(9)[5],
        ]);
    });

    /** A line of `n` standing along bends of `degrees` each, 2 apart, half a gap on along it */
    const alongBends = (degrees: readonly number[]) => {
        let a = 0;
        const homes: XY[] = [
            [0, 0],
            [2, 0],
        ];
        for (const turn of degrees) {
            a += (turn * Math.PI) / 180;
            const [x, y] = homes.at(-1)!;
            homes.push([x + 2 * Math.cos(a), y + 2 * Math.sin(a)]);
        }
        const last = homes.at(-1)!;
        const on: XY = [last[0] + Math.cos(a), last[1] + Math.sin(a)];
        const spots = homes.map((_, q) => along([...homes, on], 2 * q + 1));
        const db = show(homes, [{ trail: [on], spots }]);
        const kept = keptIn(
            db,
            homes.map((_, q) => q + 1),
        );
        return { bends: homes.slice(1, -1), kept: kept?.slice(1, -1) ?? [] };
    };

    it.each([5, 6, 7, 8, 9, 10, 12, 16])(
        "keeps nothing for %i in a circle, but for five: they stood in a curve",
        (n) => {
            const { bends, kept } = alongBends(
                Array.from({ length: n - 2 }, () => 360 / n),
            );
            expect(kept).toHaveLength(n === 5 ? bends.length : 0);
        },
    );

    it("keeps the corners of a jog of any size, not a line that wavers", () => {
        for (const turn of [25, 35, 45, 90]) {
            const { bends, kept } = alongBends([0, turn, -turn, 0]);
            expect(kept, `${turn} degrees`).toHaveLength(2);
            expect(near(kept[0]!, bends[1]!)).toBe(true);
            expect(near(kept[1]!, bends[2]!)).toBe(true);
        }
        expect(alongBends([90, 90]).kept).toHaveLength(2);
        expect(alongBends([5, -5, 5, -5]).kept).toHaveLength(0);
        // out of one curve into the other
        expect(alongBends([25, 25, 25, -25, -25, -25]).kept).toHaveLength(0);
    });

    it("is null on a way that turns back along itself, where a spot may be read on either pass", () => {
        const homes = [0, 10, 20, 30].map((x): XY => [x, 0]);
        const db = show(homes, [
            {
                trail: [
                    [42, 0],
                    [12, 0],
                ],
                spots: [
                    [0, 0],
                    [24, 0],
                    [36, 0],
                    [12, 0],
                ],
            },
        ]);
        expect(keptIn(db, [1, 2, 3, 4])).toBeNull();
    });

    it("keeps the corner with two marchers on one spot, but for rounding", () => {
        const db = show(HOMES, [FIRST]);
        db.transitions[1]!.points![4] = [19, 3 - 1e-7];
        expect(keptIn(db)?.slice(0, 2)).toEqual(KEPT.slice(0, 2));
    });

    it("is null when the line would walk none of its corners, with a marcher where it crosses", () => {
        const homes: XY[] = [
            [-1, 0],
            [0, 0],
            [1, 0],
        ];
        const loop: XY[] = [
            [4, 0],
            [4, 4],
            [0, 4],
            [0, 0],
            [1, 0],
        ];
        const db = show(homes, [{ trail: loop, spots: homes }]);
        expect(keptIn(db, [1, 2, 3])).toBeNull();
        // it can't say, so what's stored stays
        expect(redrawnFrom(db, KEPT, [1, 2, 3])).toEqual(KEPT);
    });

    it("is null when the way turns back at a marcher, too", () => {
        // out to (20, 0), straight back to (12, 0), then up: the third stops on the half turn
        const way: XY[] = [
            [0, 0],
            [20, 0],
            [12, 0],
            [12, 10],
        ];
        const homes = [0, 3, 6, 9, 12, 15].map((x): XY => [x, 0]);
        const spots = homes.map((_, q) => along(way, 3 * q + 14));
        expect(spots[2]).toEqual([20, 0]);
        const db = show(homes, [
            { trail: [way[1]!, way[2]!, spots[5]!], spots },
        ]);
        expect(keptIn(db, [1, 2, 3, 4, 5, 6])).toBeNull();
        // also with the next one right beside them, a little off the way
        db.transitions[1]!.points![3] = [19.8, 0.05];
        expect(keptIn(db, [1, 2, 3, 4, 5, 6])).toBeNull();
    });

    it("keeps the corner with a marcher left out, not a walk back along a snake's arm", () => {
        expect(keptIn(show(HOMES, [FIRST]), [1, 2, 4, 5])).toEqual(KEPT);
        // out 6, over 2, back: the ends of the arms are 2 apart, and 14 along the way
        const snake: XY[] = [
            [0, 0],
            [20, 0],
            [20, 2],
            [0, 2],
        ];
        const homes = Array.from({ length: 8 }, (_, i): XY => [2 * i, 0]);
        const leg: Leg = {
            trail: [
                [20, 0],
                [20, 2],
                [14, 2],
            ],
            spots: homes.map((_, q) => along(snake, 2 * q + 14)),
        };
        const db = show(homes, [leg]);
        expect(leg.spots[0]).toEqual([14, 0]);
        expect(leg.spots[7]).toEqual([14, 2]);
        expect(keptIn(db, [1, 8])).toBeNull();
    });
});

describe("what a trail drawn again keeps (lineUpToRedraw)", () => {
    const OLD: XY[] = [
        [16, 0],
        [19, 0],
        [19, 5],
    ];
    const redrawn = (
        db: TimelineSnapshot,
        stored: XY[] | null = OLD,
        line = LINE,
    ) => redrawnFrom(db, stored, line);

    it("is read afresh when the earlier trail says it all, also that no corner is left", () => {
        expect(redrawn(show(HOMES, [FIRST]), null)).toEqual(KEPT);
        const straight: Leg = { trail: [[18, 0]], spots: after(10) };
        expect(redrawn(show(HOMES, [straight]))).toBeNull();
    });

    it("stays as stored when the trail is gone, a marcher beside the corner has moved, or the order has", () => {
        // removed: they walk straight to the same spots
        const removed = show(HOMES, [FIRST]);
        Object.assign(removed.transitions[1]!, {
            style: "direct",
            params: null,
            route: null,
        });
        expect(redrawn(removed)).toEqual(OLD);
        expect(redrawn(removed, null)).toBeNull();
        const beside = show(HOMES, [FIRST]);
        beside.transitions[1]!.points![1] = [18, 1];
        expect(redrawn(beside)).toEqual(OLD);
        expect(redrawn(show(HOMES, [FIRST]), OLD, [1, 3, 2, 4, 5])).toEqual(
            OLD,
        );
    });

    it("with a marcher off one of two corners, is the line that still keeps the other", () => {
        // two corners, at x and at (x, 5), each between two marchers
        const turns = (x: number): { leg: Leg; way: XY[] } => {
            const way: XY[] = [
                [0, 0],
                [x, 0],
                [x, 5],
                [x + 40, 5],
            ];
            return {
                way,
                leg: {
                    trail: [way[1]!, way[2]!, along(way, 8 + x)],
                    spots: LINE.map((_, q) => along(way, 2 * q + x)),
                },
            };
        };
        // stand 1 before the first corner, so the line is at 1, 1, 3, 5 round it
        const at = (x: number) => {
            const { leg, way } = turns(x);
            leg.spots = LINE.map((_, q) => along(way, 2 * q + x - 1));
            leg.trail[2] = leg.spots[4]!;
            return leg;
        };
        const before = redrawn(show(HOMES, [at(19)]), null)!;
        expect(before).toContainEqual([19, 0]);
        expect(before).toContainEqual([19, 5]);
        const nudged = at(20);
        nudged.spots[3] = [nudged.spots[3]![0] - 1, nudged.spots[3]![1]];
        // the earlier trail was drawn again a step longer: nobody stands on the stored line
        const now = redrawn(show(HOMES, [nudged]), before)!;
        expect(now).toContainEqual([20, 0]);
        // it's the same trail: the stored line keeps as much, and the second corner for later
        const same = at(19);
        same.spots[3] = [same.spots[3]![0] - 1, same.spots[3]![1]];
        expect(redrawn(show(HOMES, [same]), before)).toEqual(before);
    });
});

describe("the line-up keeps its corners (spec R-9″)", () => {
    const second = (params?: PathParams): Leg => ({
        trail: [[19, 14]],
        spots: after(25),
        params,
    });
    const kept = show(HOMES, [
        FIRST,
        second({ waypoints: [], ends: "along", lineUp: KEPT }),
    ]);

    it("everyone walks round it, matching both oracles and the walked path", () => {
        const res = createCachedResolver(structuredClone(kept));
        const oracle = createOracle(structuredClone(kept));
        const ref = refOracle(structuredClone(kept));
        expect(res.ftlEntry(2).startDist).toEqual([0, 2, 4, 6, 8]);
        for (let q = 0; q < 5; q++) {
            const path = walkedPath(kept, res, q + 1, 16, 32);
            for (let b = 16; b <= 32; b += 0.25) {
                const x = res.positionAt(q + 1, b);
                const p = (b - 16) / 16;
                const want = along(WAY, 2 * q + 16 + 9 * p);
                expect(near(x, want), `M${q + 1}@${b}: ${x} vs ${want}`).toBe(
                    true,
                );
                expect(near(x, oracle.positionAt(q + 1, b))).toBe(true);
                expect(near(x, ref.positionAt(q + 1, b))).toBe(true);
                expect(near(x, walkedPathPointAt(path, b)!, 1e-6)).toBe(true);
            }
        }
    });

    it("without it they cut the corner, as saved trails still do", () => {
        const res = createCachedResolver(show(HOMES, [FIRST, second()]));
        expect(res.ftlEntry(2).startDist[2]).toBeCloseTo(2 + Math.SQRT2, 12);
    });

    it("a third trail keeps the corner again when the second was short", () => {
        const short: Leg = {
            trail: [[19, 5.5]],
            spots: after(16.5),
            params: { waypoints: [], ends: "along", lineUp: KEPT },
        };
        expect(keptIn(show(HOMES, [FIRST, short]), LINE, 32)).toEqual([
            [16.5, 0],
            [19, 0],
            [19, 5.5],
        ]);
    });

    it("a marcher moved off the line is joined straight; the corner stays between the others", () => {
        const at = (moved: number, to: XY) => {
            const db = structuredClone(kept);
            db.transitions[1]!.points![moved] = to;
            return createCachedResolver(db).ftlEntry(2).startDist;
        };
        // the tail, away from the corner
        expect(at(0, [16, 3])[2]! - at(0, [16, 3])[1]!).toBeCloseTo(2, 12);
        // the second marcher, beside it: straight to the third
        const beside = at(1, [18, 1]);
        expect(beside[2]! - beside[1]!).toBeCloseTo(1, 12);
        // slid along the line, still round the corner
        const slid = at(1, [17, 0]);
        expect(slid[2]! - slid[1]!).toBeCloseTo(3, 12);
    });

    it("reversed, the other end leads round the same corner", () => {
        const db = show(HOMES, [
            FIRST,
            {
                trail: [[4, 0]],
                spots: LINE.map((_, q): XY => [4 + 2 * q, 0]),
                params: { waypoints: [], reverse: true, lineUp: KEPT },
            },
        ]);
        delete db.transitions[2]!.params!.ends;
        const res = createCachedResolver(structuredClone(db));
        const ref = refOracle(structuredClone(db));
        expect(res.ftlEntry(2).members).toEqual([5, 4, 3, 2, 1]);
        expect(res.ftlEntry(2).startDist).toEqual([0, 2, 4, 6, 8]);
        for (let b = 16; b < 32; b += 0.5)
            for (const m of LINE) {
                const [x, y] = res.positionAt(m, b);
                // on the way back, never across the corner
                expect(Math.min(Math.abs(y), Math.abs(x - 19))).toBeLessThan(
                    1e-9,
                );
                expect(near([x, y], ref.positionAt(m, b))).toBe(true);
            }
    });

    it("the kept corner has its turning counts (TC-2)", () => {
        const corners = trailCornerCounts({
            origins: FIRST.spots,
            route: { from: [19, 5], to: [19, 14], points: points([[19, 14]]) },
            lineUp: KEPT,
            ends: { kind: "along", spots: after(25) },
            counts: 18,
        });
        expect(corners).toHaveLength(1);
        expect(corners[0]!.at).toEqual([19, 0]);
        // 1 and 3 steps short of it, at half a step a count, the nearer first
        expect(corners[0]!.turns.map((t) => [t.q, t.count])).toEqual([
            [1, 2],
            [0, 6],
        ]);
    });

    it("agrees with the reference on random lines and random kept polylines", () => {
        const rnd = mulberry32(1400);
        for (let n = 0; n < 300; n++) {
            const line = Array.from(
                { length: 3 + (n % 4) },
                (): XY => [Math.round(rnd() * 12), Math.round(rnd() * 12)],
            );
            const total = line
                .slice(1)
                .reduce(
                    (d, p, i) =>
                        d + Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]),
                    0,
                );
            const homes = Array.from({ length: 5 }, (_, q): XY => {
                const p = along(line, (total * (q + rnd())) / 5);
                return rnd() < 0.15 ? [p[0] + 1, p[1] - 1] : p;
            });
            const to: XY = [homes[4]![0] + 5, homes[4]![1] + 1];
            const params: PathParams = {
                waypoints: [],
                ends: "along",
                lineUp: rnd() < 0.5 ? line : [...line].reverse(),
            };
            const db = show(homes, [{ trail: [to], spots: homes, params }]);
            if (n % 2) delete db.transitions[1]!.params!.ends;
            const res = createCachedResolver(structuredClone(db));
            const ref = refOracle(structuredClone(db));
            for (let b = 0; b <= 16; b += 1)
                for (const m of LINE)
                    expect(
                        near(res.positionAt(m, b), ref.positionAt(m, b), 1e-7),
                        `show ${n}, M${m}@${b}`,
                    ).toBe(true);
        }
    });
});

describe("path_params.lineUp (I-T2)", () => {
    const check = (lineUp: unknown) =>
        validatePathParams("follow_the_leader", { waypoints: [], lineUp }).ok;
    it("is a polyline of three points or more", () => {
        expect(check(KEPT)).toBe(true);
        expect(check(KEPT.slice(0, 2))).toBe(false);
        expect(check([...KEPT, [Infinity, 0]])).toBe(false);
        expect(check("corner")).toBe(false);
        expect(check(null)).toBe(false);
    });
});
