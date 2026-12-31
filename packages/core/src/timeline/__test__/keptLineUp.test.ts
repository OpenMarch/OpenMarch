/**
 * The corners a line-up keeps (spec R-9″, ADR 0030; #1400): a line that stopped part way round a
 * corner follows its next trail round that corner, not across it.
 *
 * Expected positions are worked by hand on corners, never from `../geom`.
 */
import { describe, expect, it } from "vitest";
import { createOracle } from "../oracle";
import { createCachedResolver } from "../resolver";
import { lineUpThrough } from "../geom";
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

const everyone = (db: TimelineSnapshot) => db.marchers.map((m) => m.id);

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

    /** Two marchers `arm` before and `past` after a corner of `degrees` */
    const roundCorner = (degrees: number, arm: number, past = arm) => {
        const a = (degrees * Math.PI) / 180;
        const out = (d: number): XY => [100 + d * Math.cos(a), d * Math.sin(a)];
        return keptIn(
            show(
                [
                    [0, 0],
                    [arm + past, 0],
                ],
                [
                    {
                        trail: [[100, 0], out(past)],
                        spots: [[100 - arm, 0], out(past)],
                    },
                ],
            ),
            [1, 2],
        );
    };

    it("keeps a corner of 20 degrees or more that would be cut by more than half a unit", () => {
        expect(roundCorner(19, 12)).toBeNull();
        expect(roundCorner(21, 12)).toHaveLength(3);
        // right angles, the chord 0.49 and 0.57 from the corner
        expect(roundCorner(90, 0.7)).toBeNull();
        expect(roundCorner(90, 0.8)).toHaveLength(3);
        expect(
            validatePathParams("follow_the_leader", {
                waypoints: [],
                lineUp: roundCorner(90, 12)!,
            }),
        ).toEqual({ ok: true });
    });

    it("leaves a turn so sharp that a marcher just past it could stand on either arm", () => {
        for (const degrees of [135, 150, 165, 169]) {
            // on the second arm, within a quarter unit of the first
            const close = 0.24 / Math.sin((degrees * Math.PI) / 180);
            expect(roundCorner(degrees, 12, close), `${degrees}`).toBeNull();
            expect(roundCorner(degrees, close, 12), `${degrees}`).toBeNull();
            // and clear of it
            expect(roundCorner(degrees, 12), `${degrees}`).toHaveLength(3);
        }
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
        // without their spot: nobody goes there if they leave the later move
        const kept = keptIn(db)!;
        expect(kept).toEqual([[18, 0], ...KEPT.slice(1)]);
        // past the corner, too
        const aside = show(HOMES, [FIRST]);
        aside.transitions[1]!.points![3] = [29, 3];
        expect(keptIn(aside)).toEqual(KEPT);
    });

    it("stores the corner and the straight line either side of it, not the spots of a curve", () => {
        // a corner between 2 and 3, then 4 to 6 stand in a bend or a stagger
        const walked: XY[] = [
            [0, 0],
            [2, 0],
            [3, 1],
            [3, 3],
            [3, 5],
        ];
        for (const tail of [
            [
                [4, 6.7],
                [5.7, 7.7],
                [7.7, 7.7],
            ],
            [
                [5, 7],
                [3, 9],
                [5, 11],
            ],
        ] as XY[][]) {
            const spots = [...walked, ...tail];
            const homes = spots.map((_, q): XY => [2 * q - 40, 0]);
            const db = show(homes, [{ trail: [[3, 0], ...tail], spots }]);
            db.routes![1]!.geometry.points = points([[3, 0], [3, 5], ...tail]);
            const kept = keptIn(db, everyone(db))!;
            expect(kept).toEqual([
                [0, 0],
                [3, 0],
                [3, 5],
            ]);
            // so whoever leaves the next move, nobody goes by their empty spot
            for (const gone of [5, 6, 7])
                expect(
                    lineUpThrough(
                        spots.filter((_, q) => q !== gone - 1 || q < 5),
                        kept,
                    ).points.filter((v) => !spots.includes(v)),
                ).toEqual([[3, 0]]);
        }
    });

    it("keeps the other corner when someone beside one of two is off the way", () => {
        const way: XY[] = [
            [0, 0],
            [19, 0],
            [19, 6],
            [40, 6],
        ];
        const spots = LINE.map((_, q) => along(way, 2 * q + 18));
        const db = show(HOMES, [
            { trail: [way[1]!, way[2]!, spots[4]!], spots },
        ]);
        expect(keptIn(db)).toEqual([[18, 0], way[1], way[2], spots[4]]);
        db.transitions[1]!.points![0] = [17.5, 1];
        expect(keptIn(db)).toEqual([[19, 1], way[2], spots[4]]);
    });

    it("keeps the corner where a trail turns into an arc, and none of the spots on the arc", () => {
        // up from (19, 0) to (19, 20) on an arc 5 out to the right, of radius 12.5 round (11.5, 10)
        const half = 2 * Math.atan(0.5);
        const at = (d: number): XY => {
            if (d <= 19) return [d, 0];
            const a = (d - 19) / 12.5 - half;
            return [11.5 + 12.5 * Math.cos(a), 10 + 12.5 * Math.sin(a)];
        };
        const spots = LINE.map((_, q) => at(4 * q + 14));
        const homes = LINE.map((_, q): XY => [4 * q - 16, 0]);
        const kept = [0.25, -0.25].map((bulge) => {
            const db = show(homes, [
                {
                    trail: [
                        [19, 0],
                        [19, 20],
                    ],
                    spots,
                },
            ]);
            db.routes![1]!.geometry.points[1]!.bulge = bulge;
            return keptIn(db);
        });
        // only one of the two arcs is the one they stand on
        expect(kept).toContainEqual([[14, 0], [19, 0], spots[2]]);
    });

    it("keeps nothing after an almost straight trail, or one off a curve's own direction", () => {
        const S = 12;
        const row = Array.from({ length: 6 }, (_, q): XY => [2 * S * q, 0]);
        const drag: XY = [
            10 * S + 8 * S * Math.cos(0.026),
            8 * S * Math.sin(0.026),
        ];
        const way: XY[] = [row[0]!, row[5]!, drag];
        const nearly = show(row, [
            {
                trail: [drag],
                spots: row.map((_, q) => along(way, 2 * S * q + 8 * S)),
            },
        ]);
        expect(keptIn(nearly, everyone(nearly))).toBeNull();
        for (const n of [10, 16, 24]) {
            const r = (n * 2 * S) / (2 * Math.PI);
            const circle = Array.from({ length: n }, (_, q): XY => {
                const a = (2 * Math.PI * q) / n;
                return [r * Math.cos(a), r * Math.sin(a)];
            });
            const a = (2 * Math.PI * (n - 1)) / n;
            const last = circle.at(-1)!;
            const on: XY = [
                last[0] - S * Math.sin(a),
                last[1] + S * Math.cos(a),
            ];
            const gap = Math.hypot(circle[1]![0] - r, circle[1]![1]);
            const db = show(circle, [
                {
                    trail: [on],
                    spots: circle.map((_, q) =>
                        along([...circle, on], gap * q + S),
                    ),
                },
            ]);
            expect(keptIn(db, everyone(db)), `${n}`).toBeNull();
        }
    });

    it("never sends anyone further than the earlier trail had them apart, also where it crosses itself", () => {
        const S = 12;
        const rnd = mulberry32(1409);
        let kept = 0;
        for (let k = 0; k < 600; k++) {
            const n = 5 + (k % 8);
            const homes = Array.from(
                { length: n },
                (_, q): XY => [2 * S * q, 0],
            );
            // legs of 1 to 8 steps, turning by eighths, often back over itself
            const trail: XY[] = [];
            let at = homes.at(-1)!;
            let a = 0;
            let length = 0;
            for (let leg = 0; leg < 2 + (k % 5); leg++) {
                const l = (1 + Math.floor(rnd() * 8)) * S;
                at = [at[0] + l * Math.cos(a), at[1] + l * Math.sin(a)];
                trail.push(at);
                length += l;
                a += ((rnd() < 0.5 ? -1 : 1) * Math.PI * (1 + (k % 3))) / 4;
            }
            const way = [homes[0]!, homes.at(-1)!, ...trail];
            const db = show(homes, [
                {
                    trail,
                    spots: homes.map((_, q) => along(way, 2 * S * q + length)),
                },
            ]);
            const line = everyone(db);
            for (const who of [line, line.filter(() => rnd() < 0.7)]) {
                const lineUp = keptIn(db, who);
                if (!lineUp) continue;
                kept++;
                for (const order of [who, [...who].reverse()]) {
                    const spots = order.map(
                        (m) => db.transitions[1]!.points![m - 1]!,
                    );
                    const d = lineUpThrough(spots, lineUp);
                    const cum = [0];
                    d.points.slice(1).forEach((p, i) => {
                        const b = d.points[i]!;
                        cum.push(
                            cum[i]! + Math.hypot(p[0] - b[0], p[1] - b[1]),
                        );
                    });
                    order.slice(1).forEach((m, i) => {
                        const apart = Math.abs(m - order[i]!) * 2 * S;
                        const walked = cum[d.at[i + 1]!]! - cum[d.at[i]!]!;
                        expect(
                            walked,
                            `show ${k}, M${order[i]} to M${m}`,
                        ).toBeLessThan(apart + 0.1);
                    });
                }
            }
        }
        expect(kept).toBeGreaterThan(200);
    });

    /** A line standing at `homes`, `by` on along itself and then the way its front pair points */
    const movedAlong = (homes: XY[], by: number) => {
        const [a, b] = [homes.at(-2)!, homes.at(-1)!];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const on: XY = [
            b[0] + ((b[0] - a[0]) * by) / len,
            b[1] + ((b[1] - a[1]) * by) / len,
        ];
        let d = 0;
        const spots = homes.map((p, q) => {
            const o = homes[q - 1];
            if (o) d += Math.hypot(p[0] - o[0], p[1] - o[1]);
            return along([...homes, on], d + by);
        });
        return show(homes, [{ trail: [on], spots }]);
    };

    it("keeps nothing for a line that stood in a curve or wavered: only corners", () => {
        for (const n of [5, 6, 7, 8, 9, 10, 12, 16]) {
            const circle = Array.from({ length: n - 1 }, (_, q): XY => {
                const a = (2 * Math.PI * q) / n;
                return [6 * Math.cos(a), 6 * Math.sin(a)];
            });
            const db = movedAlong(circle, 1);
            expect(keptIn(db, everyone(db)), `${n} in a circle`).toBeNull();
        }
        // placed by hand, a quarter step to either side: 28 degree bends
        const waver = Array.from(
            { length: 8 },
            (_, q): XY => [24 * q, q % 2 ? 3 : -3],
        );
        const db = movedAlong(waver, 12);
        expect(keptIn(db, everyone(db))).toBeNull();
        // two almost side by side
        for (const off of [0.02, 0.1, 0.24]) {
            const pair: XY[] = [
                [0, 0],
                [24, 0],
                [24, off],
                [48, off],
                [72, off],
            ];
            const beside = movedAlong(pair, 6);
            expect(keptIn(beside, everyone(beside)), `${off} apart`).toBeNull();
        }
    });

    it("leaves two corners side by side cut when marchers stood on both a page before", () => {
        const jog: XY[] = [
            [4, 0],
            [6, 0],
            [8, 0],
            [8, 2],
            [10, 2],
            [12, 2],
        ];
        const db = movedAlong(jog, 1);
        expect(keptIn(db, everyone(db))).toBeNull();
    });

    describe("one row of a staggered form", () => {
        /** `n` follow into spots 2 apart, the even ones `depths` deep in turn (Keep end spots) */
        const staggered = (n: number, depths: number[]) => {
            const spots = Array.from(
                { length: n },
                (_, q): XY => [
                    2 * q,
                    q % 2 ? depths[((q - 1) / 2) % depths.length]! : 0,
                ],
            );
            const homes = spots.map((_, q): XY => [2 * q - 4 * n, 0]);
            const db = show(homes, [{ trail: [[0, 0]], spots }]);
            delete db.transitions[1]!.params!.ends;
            db.routes![1]!.geometry.points = [];
            return db;
        };

        it("goes straight past the spots of the other row", () => {
            for (const depths of [[0.33], [0.5], [1], [2], [1, 2], [0.5, 2]])
                for (const n of [3, 5, 6, 8, 9]) {
                    const db = staggered(n, depths);
                    const odd = everyone(db).filter((m) => m % 2);
                    const even = everyone(db).filter((m) => m % 2 === 0);
                    const which = `${n} at ${depths.join("/")}`;
                    expect(keptIn(db, odd), which).toBeNull();
                    expect(keptIn(db, odd.reverse()), which).toBeNull();
                    // the back row, when it stands level
                    if (depths.length === 1)
                        expect(keptIn(db, even), which).toBeNull();
                }
        });

        it("goes straight past a spot of the other row that was nudged", () => {
            const S = 12;
            // a trail that zigzags 2 steps, everyone stopping on its corners
            const spots = Array.from(
                { length: 8 },
                (_, q): XY => [2 * S * q, q % 2 ? 2 * S : 0],
            );
            for (const by of [0.36, 3, 8, -0.36, -3, -8]) {
                const db = show(
                    spots.map((_, q): XY => [2 * S * (q - 8), 0]),
                    [{ trail: spots, spots }],
                );
                db.transitions[1]!.points![1] = [2 * S, 2 * S + by];
                expect(keptIn(db, [1, 3, 5, 7]), `${by}`).toBeNull();
            }
        });

        it("keeps a corner beside someone left out who stands well off it", () => {
            const db = show(HOMES, [FIRST]);
            // out to the side of the corner, two steps away
            db.transitions[1]!.points![2] = [36, -17];
            expect(keptIn(db, [1, 2, 4, 5])).toEqual(KEPT);
        });

        it("goes straight past someone left standing on a lone corner too", () => {
            const db = show(HOMES, [
                {
                    trail: [
                        [19, 0],
                        [19, 4],
                    ],
                    spots: after(15),
                },
            ]);
            // 1 and 2 before the corner, 4 and 5 past it
            db.transitions[1]!.points = [
                [15, 0],
                [17, 0],
                [19, 0],
                [19, 2],
                [19, 4],
            ];
            expect(keptIn(db, [1, 2, 4, 5])).toBeNull();
        });
    });

    it("keeps the corner when the leader's end spot is moved back past the next marcher", () => {
        const db = show(HOMES, [FIRST]);
        db.transitions[1]!.points![4] = [19, 2.5];
        expect(keptIn(db)?.slice(0, 2)).toEqual(KEPT.slice(0, 2));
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

    it("keeps a corner past someone left out up to half as long again as the straight way", () => {
        // a sharp corner alone: arms of 12 at an angle, with 2 left out on the first
        const sharp = (ratio: number) => {
            const half = Math.asin(1 / ratio);
            const turn = Math.PI - 2 * half;
            const out = (d: number): XY => [
                112 + d * Math.cos(turn),
                d * Math.sin(turn),
            ];
            const db = show(
                [
                    [0, 0],
                    [8, 0],
                    [24, 0],
                ],
                [
                    {
                        trail: [[112, 0], out(12)],
                        spots: [[100, 0], [108, 0], out(12)],
                    },
                ],
            );
            return keptIn(db, [1, 3]);
        };
        expect(sharp(1.45)).toHaveLength(3);
        expect(sharp(1.55)).toBeNull();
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
                [15, 2],
            ],
            spots: homes.map((_, q) => along(snake, 2 * q + 13)),
        };
        const db = show(homes, [leg]);
        expect(leg.spots[0]).toEqual([13, 0]);
        expect(leg.spots[7]).toEqual([15, 2]);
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
        // also with someone sent off to the side: it had no corner to stand beside
        straight.spots[1] = [12, 6];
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

    it("stays as stored when the leader or the tail is moved across the inside of the corner", () => {
        // the corner between the last two, or the first two
        for (const [d, who, to] of [
            [12, 4, [17.9, 1]],
            [18, 0, [18, 1.1]],
        ] as [number, number, XY][]) {
            const spots = LINE.map((_, q) => along(WAY, 2 * q + d));
            const db = () =>
                show(HOMES, [{ trail: [[19, 0], spots[4]!], spots }]);
            const stored = redrawn(db(), null)!;
            expect(stored).toContainEqual([19, 0]);
            const moved = db();
            moved.transitions[1]!.points![who] = to;
            expect(redrawn(moved, stored), `${who + 1}`).toEqual(stored);
        }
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
            trail: [[19, 5.25]],
            spots: after(16.25),
            params: { waypoints: [], ends: "along", lineUp: KEPT },
        };
        expect(keptIn(show(HOMES, [FIRST, short]), LINE, 32)).toEqual([
            [16.25, 0],
            [19, 0],
            [19, 5.25],
        ]);
    });

    it("a marcher a quarter of a unit off the line still takes the corner, further off not", () => {
        for (const [off, gap] of [
            [0.24, 2],
            [0.26, Math.hypot(1, 0.74)],
        ] as const) {
            const db = structuredClone(kept);
            db.transitions[1]!.points![1] = [18, off];
            const { startDist } = createCachedResolver(db).ftlEntry(2);
            const walked = startDist[2]! - startDist[1]!;
            expect(Math.abs(walked - gap), `${off}`).toBeLessThan(0.05);
        }
        for (const [off, corner] of [
            [0.24, true],
            [0.26, false],
        ] as const) {
            // the same when the line is read from the trail that ended them there
            const db = show(HOMES, [FIRST]);
            db.transitions[1]!.points![1] = [18, off];
            expect(keptIn(db) !== null, `${off}`).toBe(corner);
        }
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

    it("a curve beside a kept corner still has no counts of its own (TC-1)", () => {
        let a = (65 * Math.PI) / 180;
        const spots: XY[] = [
            [18, 0],
            [19, 1],
        ];
        for (let i = 0; i < 4; i++) {
            const [x, y] = spots.at(-1)!;
            spots.push([x + 2 * Math.cos(a), y + 2 * Math.sin(a)]);
            a -= (25 * Math.PI) / 180;
        }
        const corners = trailCornerCounts({
            origins: spots,
            route: null,
            lineUp: [spots[0]!, [19, 0], ...spots.slice(1)],
            ends: { kind: "along", spots: spots.map(() => spots.at(-1)!) },
            counts: 16,
        });
        expect(corners.map((c) => c.at)).toEqual([[19, 0]]);
        // a kept corner no sharper than the marcher's bend beside it has its counts all the same
        const mild = trailCornerCounts({
            origins: [
                [0, 0],
                [8, 3],
                [10, 3],
                [12, 3],
            ],
            route: null,
            lineUp: [
                [0, 0],
                [5, 0],
                [8, 3],
                [12, 3],
            ],
            ends: {
                kind: "along",
                spots: Array.from({ length: 4 }, (): XY => [12, 3]),
            },
            counts: 16,
        });
        expect(mild.map((c) => c.at)).toContainEqual([5, 0]);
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
