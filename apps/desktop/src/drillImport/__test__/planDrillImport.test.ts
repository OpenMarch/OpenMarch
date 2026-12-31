import { describe, expect, it } from "vitest";
import {
    checkExactPath,
    exactPointAt,
    routePath,
    routePoint,
    routePolyline,
    TICKS_PER_BEAT,
} from "@openmarch/core";
import {
    backSidelineUnits,
    drillPathToExactPath,
    frontSidelineUnits,
    parseDrillPackage,
    type DrillPath,
    type DrillPoint,
    type DrillSet,
    type DrillShow,
} from "@openmarch/drill-interop";
// Generated test shows, reached by path: the package entry does not export its test helpers
import {
    arcFollowShow,
    cornersShow,
    dressedShow,
    fileSizedPropsShow,
    followShow,
    followTailHoldShow,
    freeCurveShow,
    holdBothEndsShow,
    lateStartShow,
    midHoldShow,
    platformLineShow,
    quarterArcShow,
    rigidPropShow,
    spinPropShow,
    straightShow,
    supplementalFollowShow,
    trailingHoldShow,
    trailingMoveShow,
    unevenArcShow,
    verticalPropShow,
} from "../../../../../packages/drill-interop/src/__test__/threeDzShows";
import { writeThreeDz } from "../../../../../packages/drill-interop/src/__test__/threeDzWriter";
import {
    CURVE_TOLERANCE_STEPS,
    nextSubsetName,
    PACE_TOLERANCE,
    paceDeviation,
    PANEL_DEPTH_STEPS,
    planDrillImport,
    propItemSize,
    routePointsOf,
    trailMembers,
    withPropModels,
} from "../planDrillImport";
import { MIN_PROP_DEPTH_M } from "../drillPropShapes";
import { propPictureGroups } from "../drillPropPictures";
import { pitVariant } from "@/view3d/core/pit/catalog";
import { podiumStandTop } from "@/view3d/core/pit/pitModels";
import { planDrillCues } from "../planDrillCues";
import {
    distanceToPolyline,
    SMOOTH_ROUTE_MAX_POINTS,
    type XY,
} from "../smoothRoute";
import { fitSmoothRoute, TEN_FOOT_GRID, UNIT_CANVAS } from "./fixtures";

/** One performer and one set; source units are 10 ft, +y toward the front sideline at 8. */
const oneSpot = (x: number, y: number): DrillShow => ({
    performers: [
        {
            id: "a",
            label: "A1",
            drill_prefix: "A",
            drill_order: 1,
            section: "Trumpet",
        },
    ],
    props: [],
    supplemental: [],
    sets: [
        {
            name: "1",
            startCount: 0,
            counts: 0,
            isSubset: false,
            coordinates: { a: { x, y } },
        },
    ],
    field: TEN_FOOT_GRID.border,
    grid: TEN_FOOT_GRID,
    totalCounts: 0,
});

describe("planDrillImport placement", () => {
    it("places spots by real distance on a field whose steps aren't eight-to-five", () => {
        // 30 in steps, 10 px per step: 30 ft right = 12 steps = 120 px; 20 ft behind the front
        // sideline (y = 6) = 8 steps = 80 px up
        const plan = planDrillImport(oneSpot(3, 6), {
            centerFront: [1000, 500],
            pixelsPerStep: 10,
            stepSizeInches: 30,
        });
        expect(plan.marchers[0]!.home[0]).toBeCloseTo(1120, 6);
        expect(plan.marchers[0]!.home[1]).toBeCloseTo(420, 6);
    });

    it("places spots on an eight-to-five field the same way", () => {
        // 22.5 in steps: 30 ft = 16 steps
        const plan = planDrillImport(oneSpot(3, 6), {
            centerFront: [1000, 500],
            pixelsPerStep: 10,
            stepSizeInches: 22.5,
        });
        expect(plan.marchers[0]!.home[0]).toBeCloseTo(1160, 6);
        expect(plan.marchers[0]!.home[1]).toBeCloseTo(500 - 160 * (20 / 30), 6);
    });
});

describe("planDrillImport sets", () => {
    const field = UNIT_CANVAS;
    const at = (x: number) => ({ a: { x, y: 0 } });

    it("lands the move before a zero-count set on that set's spots, with a notice", () => {
        const show: DrillShow = {
            ...oneSpot(0, 0),
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(0),
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: at(1),
                },
                {
                    name: "3",
                    startCount: 8,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(2),
                    notes: "snap",
                },
                {
                    name: "4",
                    startCount: 12,
                    counts: 4,
                    isSubset: false,
                    coordinates: at(3),
                },
            ],
            totalCounts: 12,
        };
        const plan = planDrillImport(show, { ...field, pageNumberOffset: 1 });
        expect(plan.pages.map((p) => [p.name, p.startBeat, p.endBeat])).toEqual(
            [
                ["2", 1, 9],
                ["4", 9, 13],
            ],
        );
        // set 3 is 20 ft right of center: 16/3 * 2 steps
        expect(plan.pages[0]!.spots.get("a")![0]).toBeCloseTo(
            (2 * 120) / 22.5,
            6,
        );
        // Named as OpenMarch numbers the pages (from 1 here): set 3 folded into page 2
        expect(plan.notices).toContainEqual(
            expect.objectContaining({ kind: "merged", page: "2" }),
        );
    });
});

describe("planDrillImport closing hold", () => {
    it("keeps counts after the last set as a final lettered page that holds", () => {
        const field = UNIT_CANVAS;
        const show: DrillShow = {
            ...oneSpot(0, 0),
            sets: [
                {
                    name: "7",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { a: { x: 0, y: 0 } },
                },
                {
                    name: "8",
                    startCount: 4,
                    counts: 4,
                    isSubset: false,
                    coordinates: { a: { x: 1, y: 0 } },
                },
            ],
            totalCounts: 15,
            trailingCounts: 11,
        };
        const plan = planDrillImport(show, field);
        expect(
            plan.pages.map((p) => [p.name, p.isSubset, p.startBeat, p.endBeat]),
        ).toEqual([
            ["8", false, 1, 5],
            ["8A", true, 5, 16],
        ]);
        expect(plan.pages[1]!.spots.get("a")).toEqual(
            plan.pages[0]!.spots.get("a"),
        );
        expect(plan.lastPageCounts).toBe(11);
    });
});

describe("planDrillImport follow the leader", () => {
    it("draws a trail's curve with smooth points and its turns as corners", () => {
        const field = UNIT_CANVAS;
        const line = (pts: [number, number][]) => ({
            from: { x: pts[0]![0], y: pts[0]![1] },
            segments: pts.slice(1).map(([x, y], i, all) => ({
                kind: "line" as const,
                to: { x, y },
                at: (i + 1) / all.length,
            })),
        });
        const show: DrillShow = {
            ...oneSpot(0, 0),
            performers: [
                { id: "t", label: "T1", drill_prefix: "T", drill_order: 1 },
                { id: "l", label: "T2", drill_prefix: "T", drill_order: 2 },
            ],
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { t: { x: 1, y: 0 }, l: { x: 2, y: 0 } },
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: { t: { x: 3, y: 0 }, l: { x: 4, y: 2 } },
                    paths: {
                        t: line([
                            [1, 0],
                            [2, 0],
                            [3, 0],
                        ]),
                        // An even pace: a trail walks its members steadily
                        l: {
                            from: { x: 2, y: 0 },
                            segments: [
                                {
                                    kind: "line",
                                    to: { x: 3, y: 0 },
                                    at: 1 / (1 + Math.sqrt(5)),
                                },
                                { kind: "line", to: { x: 4, y: 2 }, at: 1 },
                            ],
                        },
                    },
                    followTheLeader: [
                        {
                            performerIds: ["t", "l"],
                            trail: [
                                { x: 1, y: 0 },
                                { x: 2, y: 0 },
                                { x: 3, y: 0 },
                                // On the leader's own walk, so the trail walks it as drawn
                                { x: 3.5, y: 1, smooth: true },
                                { x: 4, y: 2 },
                            ],
                        },
                    ],
                },
            ],
            totalCounts: 8,
        };
        const [trail] = planDrillImport(show, field).trails;
        expect(trail!.keys).toEqual(["t", "l"]);
        expect(trail!.points.map((p) => p.tension ?? 0)).toEqual([0, 1, 0]);
    });
});

describe("trailMembers", () => {
    const kept = (bad: string[]) => (ids: readonly string[]) =>
        new Set(ids.filter((id) => !bad.includes(id)));
    it("keeps the whole line, or leaves out the members at its tail it can't walk", () => {
        expect(trailMembers(["a", "b", "c"], kept([]))).toEqual([
            "a",
            "b",
            "c",
        ]);
        expect(trailMembers(["a", "b", "c"], kept(["a"]))).toEqual(["b", "c"]);
        expect(trailMembers(["a", "b", "c", "d"], kept(["a", "b"]))).toEqual([
            "c",
            "d",
        ]);
    });

    it("gives up the trail for a member further up the line, or when fewer than two remain", () => {
        expect(trailMembers(["a", "b", "c"], kept(["b"]))).toBeNull();
        expect(trailMembers(["a", "b", "c"], kept(["c"]))).toBeNull();
        expect(trailMembers(["a", "b", "c"], kept(["a", "b"]))).toBeNull();
    });

    it("asks again without the tail, which can hold the members ahead of it off their spots", () => {
        const pushed = (ids: readonly string[]) =>
            new Set(ids.includes("a") ? ["c"] : ids);
        expect(trailMembers(["a", "b", "c"], pushed)).toEqual(["b", "c"]);
    });
});

describe("planDrillImport zero-count sets", () => {
    const field = UNIT_CANVAS;
    const at = (x: number) => ({ a: { x, y: 0 } });
    const curve = {
        from: { x: 0, y: 0 },
        segments: [
            {
                kind: "cubic" as const,
                c1: { x: 0, y: 1 },
                c2: { x: 1, y: 1 },
                to: { x: 1, y: 0 },
                at: 1,
            },
        ],
    };

    it("drops the drawn path of a move whose end a zero-count set changed, and names later pages as OpenMarch does", () => {
        const show: DrillShow = {
            ...oneSpot(0, 0),
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(0),
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: at(1),
                    paths: { a: curve },
                },
                {
                    name: "3",
                    startCount: 8,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(2),
                },
                {
                    name: "4",
                    startCount: 12,
                    counts: 4,
                    isSubset: false,
                    coordinates: at(3),
                    paths: {
                        a: {
                            ...curve,
                            from: { x: 2, y: 0 },
                            segments: [
                                { ...curve.segments[0]!, to: { x: 3, y: 0 } },
                            ],
                        },
                    },
                },
            ],
            totalCounts: 12,
        };
        const plan = planDrillImport(show, { ...field, pageNumberOffset: 1 });
        // Page 1's walk is kept, as a route or exactly; page 0's is dropped
        expect(
            [...plan.routes, ...plan.exactPaths].map((w) => w.pageIndex),
        ).toEqual([1]);
        const names = plan.notices.map((n) => `${n.kind}:${n.page}`);
        expect(names).toContain("merged:2");
        expect(names.filter((n) => n.endsWith(":4"))).toEqual([]);
    });

    it("folds a zero-count set right after the first into the homes", () => {
        const show: DrillShow = {
            ...oneSpot(0, 0),
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(0),
                },
                {
                    name: "2",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: at(1),
                },
                {
                    name: "3",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: at(2),
                },
            ],
            totalCounts: 8,
        };
        const plan = planDrillImport(show, field);
        expect(plan.pages.map((p) => [p.name, p.startBeat, p.endBeat])).toEqual(
            [["3", 1, 9]],
        );
        expect(plan.marchers[0]!.home[0]).toBeCloseTo(120 / 22.5, 6);
    });
});

describe("nextSubsetName", () => {
    it("letters the page after a set number, and starts letters for any other name", () => {
        expect(nextSubsetName("72")).toBe("72A");
        expect(nextSubsetName("56E")).toBe("56F");
        expect(nextSubsetName("9Z")).toBe("9AA");
        expect(nextSubsetName("Finale")).toBe("FinaleA");
        expect(nextSubsetName("72a")).toBe("72b");
    });
});

describe("arc segments", () => {
    /** A quarter circle of radius 8 steps (5 units at 1.6 steps per unit) about the origin. */
    const quarterArcPath: DrillPath = {
        from: { x: 5, y: 0 },
        segments: [
            {
                kind: "arc",
                to: { x: 0, y: 5 },
                bend: -Math.tan(Math.PI / 8) / 2,
                at: 1,
            },
        ],
    };

    it("an arc segment becomes a smooth route within the curve tolerance", () => {
        const { points, worstGap } = routePointsOf(quarterArcPath, 1.6);
        expect(points.length).toBeGreaterThanOrEqual(3);
        expect(points.every((p) => p.smooth)).toBe(true);
        expect(worstGap).toBeLessThanOrEqual(CURVE_TOLERANCE_STEPS);
        // every route point lies on the circle, on the arc's side of the chord
        for (const p of points) {
            expect(Math.hypot(p.at.x, p.at.y)).toBeCloseTo(5, 3);
            expect(p.at.x).toBeGreaterThan(0);
            expect(p.at.y).toBeGreaterThan(0);
        }
    });

    it("an even arc has no pace deviation", () => {
        expect(paceDeviation(quarterArcPath).worst).toBeLessThan(
            PACE_TOLERANCE,
        );
    });
});

describe("planDrillImport walks with no usable exact path", () => {
    const field = UNIT_CANVAS;

    /** One marcher walking `path` over `counts` counts, from its start to its end */
    const walkShow = (path: DrillPath, counts: number): DrillShow => {
        const base = oneSpot(path.from.x, path.from.y);
        return {
            ...base,
            sets: [
                base.sets[0]!,
                {
                    name: "2",
                    startCount: counts,
                    counts,
                    isSubset: false,
                    coordinates: { a: path.segments.at(-1)!.to },
                    paths: { a: path },
                },
            ],
            totalCounts: counts,
        };
    };
    /** Stands, walks 3 units east, stands again */
    const holdThenWalk: DrillPath = {
        from: { x: 0, y: 0 },
        segments: [
            { kind: "line", to: { x: 0, y: 0 }, at: 0.25 },
            { kind: "line", to: { x: 3, y: 0 }, at: 0.75 },
            { kind: "line", to: { x: 3, y: 0 }, at: 1 },
        ],
    };

    it("never plans an exact path for a move that isn't a whole number of counts", () => {
        const whole = planDrillImport(walkShow(holdThenWalk, 8), field);
        expect(whole.exactPaths.map((e) => e.key)).toEqual(["a"]);
        // An exact path's last key must be the move's length in ticks, which only whole counts have
        const part = planDrillImport(walkShow(holdThenWalk, 7.5), field);
        expect(part.exactPaths).toEqual([]);
        expect(part.notices.map((n) => [n.kind, n.label])).toEqual([
            ["pause", "A1"],
            ["curve", "A1"],
        ]);
        // A walk whose route is close enough still gets no notice
        const quarter: DrillPath = {
            from: { x: 5, y: 0 },
            segments: [
                {
                    kind: "arc",
                    to: { x: 0, y: 5 },
                    bend: -Math.tan(Math.PI / 8) / 2,
                    at: 1,
                },
            ],
        };
        const even = planDrillImport(walkShow(quarter, 7.5), field);
        expect(even.exactPaths).toEqual([]);
        expect(even.routes).toHaveLength(1);
        expect(even.notices).toEqual([]);
    });
});

describe("planDrillImport walks a prop stores exactly", () => {
    it("stores a prop's walk that holds mid-move as an exact path, as a marcher's", () => {
        const base = oneSpot(0, 0);
        const path: DrillPath = {
            from: { x: 0, y: 2 },
            segments: [
                { kind: "line", to: { x: 1, y: 2 }, at: 0.25 },
                { kind: "line", to: { x: 1, y: 2 }, at: 0.75 },
                { kind: "line", to: { x: 2, y: 2 }, at: 1 },
            ],
        };
        const show: DrillShow = {
            ...base,
            props: [
                {
                    id: "p",
                    label: "Riser",
                    drill_prefix: "",
                    drill_order: 1,
                    propSize: { width: 1, depth: 1, height: 0.2 },
                },
            ],
            sets: [
                {
                    ...base.sets[0]!,
                    coordinates: { a: { x: 0, y: 0 }, p: path.from },
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: { a: { x: 0, y: 0 }, p: { x: 2, y: 2 } },
                    paths: { p: path },
                },
            ],
            totalCounts: 8,
        };
        const plan = planDrillImport(show, UNIT_CANVAS);
        expect(plan.items.map((i) => i.key)).toEqual(["p"]);
        expect(plan.exactPaths.map((e) => [e.pageIndex, e.key])).toEqual([
            [0, "p"],
        ]);
        expect(plan.routes).toEqual([]);
        expect(plan.notices.filter((n) => n.page !== "")).toEqual([]);
    });
});

describe("planDrillImport trail members checked count by count", () => {
    type P = { x: number; y: number };
    /** Straight legs through `pts`, at an even pace by length */
    const evenLine = (pts: P[]): DrillPath => {
        const lengths = pts
            .slice(1)
            .map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
        const total = lengths.reduce((a, b) => a + b, 0);
        let acc = 0;
        return {
            from: pts[0]!,
            segments: pts.slice(1).map((to, i) => {
                acc += lengths[i]!;
                return { kind: "line" as const, to, at: acc / total };
            }),
        };
    };
    /**
     * Three in a line (tail t, m, leader l), one unit apart, following a trail east to a corner
     * at (2, 0), then north, over 12 counts; `tail` is the tail's own walk
     */
    const lineShow = (tail: P[]): DrillShow => {
        const base = oneSpot(0, 0);
        const performer = (id: string, order: number) => ({
            id,
            label: `T${order}`,
            drill_prefix: "T",
            drill_order: order,
            section: "Trumpet",
        });
        const paths = {
            t: evenLine(tail),
            m: evenLine([
                { x: -1, y: 0 },
                { x: 2, y: 0 },
                { x: 2, y: 3 },
            ]),
            l: evenLine([
                { x: 0, y: 0 },
                { x: 2, y: 0 },
                { x: 2, y: 4 },
            ]),
        };
        return {
            ...base,
            grid: { ...base.grid, stepsPerUnitX: 1.6, stepsPerUnitY: 1.6 },
            performers: [
                performer("t", 1),
                performer("m", 2),
                performer("l", 3),
            ],
            sets: [
                {
                    ...base.sets[0]!,
                    coordinates: {
                        t: { x: -2, y: 0 },
                        m: { x: -1, y: 0 },
                        l: { x: 0, y: 0 },
                    },
                },
                {
                    name: "2",
                    startCount: 12,
                    counts: 12,
                    isSubset: false,
                    coordinates: {
                        t: tail.at(-1)!,
                        m: { x: 2, y: 3 },
                        l: { x: 2, y: 4 },
                    },
                    paths,
                    followTheLeader: [
                        {
                            performerIds: ["t", "m", "l"],
                            trail: [
                                { x: -2, y: 0 },
                                { x: -1, y: 0 },
                                { x: 0, y: 0 },
                                { x: 2, y: 0 },
                                { x: 2, y: 4 },
                            ],
                        },
                    ],
                },
            ],
            totalCounts: 12,
        };
    };

    it("keeps every member whose walk the trail puts within a quarter step at every count", () => {
        const plan = planDrillImport(
            lineShow([
                { x: -2, y: 0 },
                { x: 2, y: 0 },
                { x: 2, y: 2 },
            ]),
            UNIT_CANVAS,
        );
        expect(plan.trails.map((t) => t.keys)).toEqual([["t", "m", "l"]]);
        expect(plan.routes).toEqual([]);
        expect(plan.notices).toEqual([]);
    });

    it("takes a tail that cuts the corner off the trail, even at an even pace, and the others still follow", () => {
        const tail = [
            { x: -2, y: 0 },
            { x: 1, y: 0 },
            { x: 2, y: 2 },
        ];
        // Its pace is even, so a pace check alone would keep it on the trail
        expect(paceDeviation(evenLine(tail)).worst).toBeLessThan(1e-9);
        const plan = planDrillImport(lineShow(tail), UNIT_CANVAS);
        expect(plan.trails.map((t) => t.keys)).toEqual([["m", "l"]]);
        // Its own walk is two straight legs: a route with a corner keeps it
        expect(plan.routes.map((r) => r.key)).toEqual(["t"]);
        expect(plan.exactPaths).toEqual([]);
        expect(plan.notices).toEqual([]);
    });

    it("takes a tail that stands still for a moment off the trail, and keeps its hold", () => {
        const on = [
            { x: -2, y: 0 },
            { x: 2, y: 0 },
            { x: 2, y: 2 },
        ];
        const show = lineShow(on);
        // A quarter count: the trail's steady walk is never a quarter step off it
        const held = 0.02;
        const walk = evenLine(on);
        show.sets[1]!.paths!.t = {
            from: walk.from,
            segments: [
                { kind: "line", to: walk.from, at: held },
                ...walk.segments.map((s) => ({
                    ...s,
                    at: held + s.at * (1 - held),
                })),
            ],
        };
        const plan = planDrillImport(show, UNIT_CANVAS);
        expect(plan.trails.map((t) => t.keys)).toEqual([["m", "l"]]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["t"]);
        expect(plan.notices).toEqual([]);
    });
});

describe("planDrillImport trails along a free curve", () => {
    /** Five in a line, a step and a quarter apart, following a wavy curve one point a count */
    const waveShow = (bend: number, wave: number): DrillShow => {
        const step = 1.25;
        const counts = 24;
        const line: { x: number; y: number }[] = [{ x: -10, y: 2 }];
        let heading = 0;
        for (let i = 1; i < counts + 5; i++) {
            heading += bend * Math.sin((i * 2 * Math.PI) / wave);
            const last = line.at(-1)!;
            line.push({
                x: last.x + step * Math.cos(heading),
                y: last.y + step * Math.sin(heading),
            });
        }
        const ids = ["e", "d", "c", "b", "a"];
        const base = oneSpot(0, 0);
        const at = (count: number) =>
            Object.fromEntries(ids.map((id, i) => [id, line[count + i]!]));
        return {
            ...base,
            grid: { ...base.grid, stepsPerUnitX: 1.6, stepsPerUnitY: 1.6 },
            performers: ids.map((id, i) => ({
                ...base.performers[0]!,
                id,
                label: `A${i + 1}`,
                drill_order: i + 1,
            })),
            sets: [
                { ...base.sets[0]!, coordinates: at(0) },
                {
                    name: "2",
                    startCount: counts,
                    counts,
                    isSubset: false,
                    coordinates: at(counts),
                    paths: Object.fromEntries(
                        ids.map((id, i) => [
                            id,
                            {
                                from: line[i]!,
                                segments: Array.from(
                                    { length: counts },
                                    (_, c) => ({
                                        kind: "line" as const,
                                        to: line[i + c + 1]!,
                                        at: (c + 1) / counts,
                                    }),
                                ),
                            },
                        ]),
                    ),
                    followTheLeader: [{ performerIds: ids, trail: line }],
                },
            ],
            totalCounts: counts,
        };
    };

    it("keeps everyone on the trail when each walks it evenly, however it bends", () => {
        let smoothed = 0;
        for (const bend of [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45])
            for (const wave of [7, 9, 11, 13, 16, 20, 26]) {
                const plan = planDrillImport(waveShow(bend, wave), UNIT_CANVAS);
                expect(
                    plan.trails.map((t) => t.keys),
                    `bend ${bend}, wave ${wave}`,
                ).toEqual([["e", "d", "c", "b", "a"]]);
                if (plan.trails[0]!.points.some((p) => p.tension)) smoothed++;
            }
        // Most still get the few smooth points a fit gives
        expect(smoothed).toBeGreaterThan(0);
    });
});

describe("planDrillImport generated .3dz moves", () => {
    const field = UNIT_CANVAS;

    it("a generated .3dz even arc keeps its route, which walks it within a quarter step, and no exact path", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(quarterArcShow(1))),
            field,
        );
        expect(plan.routes).toHaveLength(1);
        expect(plan.exactPaths).toEqual([]);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz hold mid-move is stored as an exact path, with no route and no notice", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(midHoldShow())),
            field,
        );
        expect(plan.notices).toEqual([]);
        expect(plan.routes).toEqual([]);
        expect(plan.exactPaths.map((e) => [e.pageIndex, e.key])).toEqual([
            [0, "1"],
        ]);
        const exact = plan.exactPaths[0]!.path;
        // 4 steps east of the start, at one pixel per step; held from count 3 to count 5
        const home = plan.marchers[0]!.home;
        for (const count of [3, 4, 5]) {
            const [x, y] = exactPointAt(exact, count * TICKS_PER_BEAT);
            expect(x).toBeCloseTo(home[0] + 4, 6);
            expect(y).toBeCloseTo(home[1], 6);
        }
    });

    for (const [name, make] of [
        ["a late start", lateStartShow],
        ["holds at both ends of an arc", holdBothEndsShow],
        ["an arc walked at two paces", unevenArcShow],
    ] as const) {
        it(`a generated .3dz walk with ${name} is stored as an exact path, with no route and no notice`, async () => {
            const plan = planDrillImport(
                await parseDrillPackage(await writeThreeDz(make())),
                field,
            );
            expect(plan.notices).toEqual([]);
            expect(plan.routes).toEqual([]);
            expect(plan.exactPaths).toHaveLength(1);
            expect(checkExactPath(plan.exactPaths[0]!.path)).toEqual([]);
        });
    }

    it("a generated .3dz follow-the-leader plans one trail and no trail notice", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(followShow())),
            field,
        );
        expect(plan.trails).toHaveLength(1);
        expect(plan.trails[0]!.keys).toHaveLength(5);
        expect(plan.routes).toHaveLength(0);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz follow-the-leader along an arc plans one trail with smooth points", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(arcFollowShow())),
            field,
        );
        expect(plan.trails).toHaveLength(1);
        expect(plan.trails[0]!.keys).toHaveLength(4);
        expect(plan.trails[0]!.points.some((p) => p.tension === 1)).toBe(true);
        expect(plan.routes).toHaveLength(0);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz of straight moves plans no routes and no exact paths", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(straightShow())),
            field,
        );
        expect(plan.routes).toEqual([]);
        expect(plan.exactPaths).toEqual([]);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz follow group with a performer the cast doesn't name is walked as each marcher's own route, with no notice", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(supplementalFollowShow()),
        );
        const supplementalId = show.supplemental[0]!.id;
        expect(show.sets[1]!.followTheLeader?.[0]?.performerIds).toContain(
            supplementalId,
        );
        const plan = planDrillImport(show, field);
        expect(
            plan.trails.filter((t) => t.keys.includes(supplementalId)),
        ).toEqual([]);
        // Every member's walk is kept: each one's route walks it within a quarter step
        expect(plan.notices).toEqual([]);
        expect(plan.exactPaths).toEqual([]);
        const marcherMembers =
            show.sets[1]!.followTheLeader![0]!.performerIds.filter(
                (id) => id !== supplementalId,
            );
        expect(plan.routes.map((r) => r.key).sort()).toEqual(
            [...marcherMembers].sort(),
        );
        // The writer can only draw for marchers and items it made
        const planned = new Set([
            ...plan.marchers.map((m) => m.key),
            ...plan.items.map((m) => m.key),
        ]);
        for (const key of [
            ...plan.trails.flatMap((t) => t.keys),
            ...plan.routes.map((r) => r.key),
        ]) {
            expect(planned.has(key), key).toBe(true);
        }
        // No notice is labeled with a raw source id
        for (const n of plan.notices) expect(n.label).not.toBe(supplementalId);
    });

    it("a generated .3dz follow group whose tail holds mid-move keeps the others' trail and stores the tail's walk exactly", async () => {
        const plan = planDrillImport(
            await parseDrillPackage(await writeThreeDz(followTailHoldShow())),
            field,
        );
        // Tail first: T5 leaves the line, the four ahead of it still follow the leader
        expect(plan.trails.map((t) => t.keys)).toEqual([["4", "3", "2", "1"]]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["5"]);
        expect(plan.routes).toEqual([]);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz follow group whose middle member holds walks every member on its own, the holder exactly", async () => {
        // followShow with T3 holding counts 6-8, then walking on one step a count
        const base = followShow();
        const trail = (s: number) =>
            s <= 0 ? { x: s / 1.6, y: 0 } : { x: 0, y: s / 1.6 };
        const walked = (c: number) => (c <= 6 ? c : c <= 8 ? 6 : c - 2);
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...base,
                markers: base.markers.map((m) =>
                    m.id === "3"
                        ? {
                              ...m,
                              track: Array.from({ length: 17 }, (_, c) =>
                                  trail(-6 + walked(c)),
                              ),
                          }
                        : m,
                ),
            }),
        );
        expect(show.sets[1]!.followTheLeader?.[0]?.performerIds).toHaveLength(
            5,
        );
        const plan = planDrillImport(show, field);
        // Dropping a member from the middle of the line would change the line the ones behind
        // it walk, so nobody follows the leader here
        expect(plan.trails).toEqual([]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["3"]);
        expect(plan.routes.map((r) => r.key).sort()).toEqual([
            "1",
            "2",
            "4",
            "5",
        ]);
        expect(plan.notices).toEqual([]);
    });

    it("a generated .3dz curve whose pace drifts by over a quarter step, under the pace share, is stored exactly", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(freeCurveShow()),
        );
        const path = Object.values(show.sets[1]!.paths!)[0]!;
        // Even one step east per count is not even along the sine: a small share of a long walk
        const pace = paceDeviation(path);
        expect(pace.worst).toBeLessThan(PACE_TOLERANCE);
        expect(pace.worst * pace.length * 1.6).toBeGreaterThan(
            CURVE_TOLERANCE_STEPS,
        );
        // A route walks at a steady pace, so it can't keep this one: the walk is kept exactly
        const plan = planDrillImport(show, field);
        expect(plan.notices).toEqual([]);
        expect(plan.routes).toEqual([]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["1"]);
    });
});

describe("free curves", () => {
    const field = UNIT_CANVAS;

    it("a generated .3dz free curve fits a few smooth route points", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(freeCurveShow()),
        );
        const path = Object.values(show.sets[1]!.paths!)[0]!;
        const { points, worstGap } = routePointsOf(
            path,
            show.grid.stepsPerUnitX,
        );
        expect(points.length).toBeGreaterThan(0);
        expect(points.length).toBeLessThanOrEqual(SMOOTH_ROUTE_MAX_POINTS);
        expect(points.every((p) => p.smooth)).toBe(true);
        expect(worstGap).toBeLessThanOrEqual(CURVE_TOLERANCE_STEPS);
    });

    it("a generated .3dz walk with real corners keeps its route", async () => {
        const show = await parseDrillPackage(await writeThreeDz(cornersShow()));
        const path = Object.values(show.sets[1]!.paths!)[0]!;
        // Taken before free curves were fitted
        expect(routePointsOf(path, show.grid.stepsPerUnitX)).toEqual({
            points: [{ at: { x: 3.75, y: 0 }, smooth: false }],
            worstGap: 0,
        });
        const plan = planDrillImport(show, field);
        expect(plan.routes).toEqual([
            { pageIndex: 0, key: "1", points: [{ at: [6, -42] }] },
        ]);
        expect(plan.notices).toEqual([]);
    });

    it("a wiggle no route of a few points can follow keeps its corners, and its change of pace keeps it exact", () => {
        // 20 legs of 4 steps, turning 28° left and right in turn: every joint is gentle, but
        // each one is a step off the next
        const spu = 1.6;
        const turn = (14 * Math.PI) / 180;
        const segments: DrillPath["segments"] = [];
        let x = 0;
        let y = 0;
        for (let i = 0; i < 20; i++) {
            const a = i % 2 === 0 ? turn : -turn;
            x += (4 / spu) * Math.cos(a);
            y += (4 / spu) * Math.sin(a);
            // The first half takes 40% of the time: a pace notice
            const at =
                i < 10 ? (0.4 * (i + 1)) / 10 : 0.4 + (0.6 * (i - 9)) / 10;
            segments.push({ kind: "line", to: { x, y }, at });
        }
        const path: DrillPath = { from: { x: 0, y: 0 }, segments };
        const { points, worstGap } = routePointsOf(path, spu);
        expect(points).toEqual(
            segments.slice(0, -1).map((s) => ({ at: s.to, smooth: false })),
        );
        expect(worstGap).toBe(0);

        const show: DrillShow = {
            ...oneSpot(0, 0),
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { a: { x: 0, y: 0 } },
                },
                {
                    name: "2",
                    startCount: 20,
                    counts: 20,
                    isSubset: false,
                    coordinates: { a: { x, y } },
                    paths: { a: path },
                },
            ],
            totalCounts: 20,
        };
        // Its pace changes halfway, which a route can't keep: it is kept exactly
        const plan = planDrillImport(show, field);
        expect(plan.routes).toEqual([]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["a"]);
        expect(plan.notices).toEqual([]);
    });
});

describe("free curves along a trail", () => {
    it("a sampled curve along a trail becomes a few smooth points; its corner and end stay", () => {
        const spu = 1.6;
        // The leader starts at the origin, walks a sampled S-curve east one step per point,
        // then turns sharply north for two steps
        const curve = Array.from({ length: 16 }, (_, k) => ({
            x: (k + 1) / spu,
            y: (2 * Math.sin(((k + 1) * Math.PI) / 8)) / spu,
        }));
        const corner = curve[curve.length - 1]!;
        const trail = [
            { x: -2 / spu, y: 0 },
            { x: 0, y: 0 },
            ...curve,
            { x: corner.x, y: corner.y + 1 / spu },
            { x: corner.x, y: corner.y + 2 / spu },
        ];
        const end = trail[trail.length - 1]!;
        const base = oneSpot(0, 0);
        const show: DrillShow = {
            ...base,
            grid: { ...base.grid, stepsPerUnitX: spu, stepsPerUnitY: spu },
            performers: [
                ...base.performers,
                {
                    ...base.performers[0]!,
                    id: "b",
                    label: "A2",
                    drill_order: 2,
                },
            ],
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { a: trail[0]!, b: trail[1]! },
                },
                {
                    name: "2",
                    startCount: 18,
                    counts: 18,
                    isSubset: false,
                    coordinates: { a: trail[trail.length - 2]!, b: end },
                    paths: {},
                    followTheLeader: [{ performerIds: ["a", "b"], trail }],
                },
            ],
            totalCounts: 18,
        };
        const field = UNIT_CANVAS;
        const plan = planDrillImport(show, field);
        expect(plan.trails).toHaveLength(1);
        const points = plan.trails[0]!.points;
        // Canvas: one pixel per step, y toward the front; the front sideline is 8 units ahead
        const toCanvas = (p: { x: number; y: number }) => [
            p.x * spu,
            (p.y - 8) * spu,
        ];
        const smooth = points.filter((p) => p.tension === 1);
        expect(smooth.length).toBeGreaterThan(0);
        expect(smooth.length).toBeLessThanOrEqual(SMOOTH_ROUTE_MAX_POINTS);
        expect(smooth.length).toBeLessThan(curve.length - 1);
        // The corner and the two steps north are kept exactly, as corners
        const tail = points.slice(-3);
        expect(tail.map((p) => p.tension)).toEqual([
            undefined,
            undefined,
            undefined,
        ]);
        trail.slice(-3).forEach((want, k) => {
            expect(tail[k]!.at[0]).toBeCloseTo(toCanvas(want)[0]!, 9);
            expect(tail[k]!.at[1]).toBeCloseTo(toCanvas(want)[1]!, 9);
        });
    });
});

describe("smooth fits checked in the route they are drawn in", () => {
    // One pixel per step on an eight-to-five field; the front sideline is 8 units ahead
    const spu = 1.6;
    const field = UNIT_CANVAS;
    const toCanvas = (p: { x: number; y: number }): XY => [
        p.x * spu,
        (p.y - 8) * spu,
    ];
    type P = { x: number; y: number };

    /** A seeded random number in [0, 1) (mulberry32). */
    const random = (seed: number) => () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    /**
     * `legs` legs of `length` steps from `start`, each turning from the last by under 25°: a
     * curve sampled one point per count.
     */
    const gentle = (
        rand: () => number,
        start: P,
        heading: number,
        legs: number,
        length: () => number,
    ): { points: P[]; heading: number } => {
        const points: P[] = [];
        let at = start;
        let rate = 0;
        for (let i = 0; i < legs; i++) {
            rate = Math.max(-0.42, Math.min(0.42, rate + (rand() - 0.5) * 0.3));
            heading += rate;
            const d = length() / spu;
            at = {
                x: at.x + d * Math.cos(heading),
                y: at.y + d * Math.sin(heading),
            };
            points.push(at);
        }
        return { points, heading };
    };

    /** One marcher walking `ends` (after `from`), one count per leg. */
    const walkShow = (from: P, path: DrillPath): DrillShow => {
        const base = oneSpot(from.x, from.y);
        const counts = path.segments.length;
        return {
            ...base,
            grid: { ...base.grid, stepsPerUnitX: spu, stepsPerUnitY: spu },
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { a: from },
                },
                {
                    name: "2",
                    startCount: counts,
                    counts,
                    isSubset: false,
                    coordinates: { a: path.segments.at(-1)!.to },
                    paths: { a: path },
                },
            ],
            totalCounts: counts,
        };
    };
    const lines = (ends: P[]): DrillPath["segments"] =>
        ends.map((to, i) => ({ kind: "line", to, at: (i + 1) / ends.length }));

    /**
     * How far, in steps, a plan's route is from each source point, and at each count. A walk
     * stored exactly (`exact`) is 0 off on both.
     */
    const measure = (show: DrillShow, sourcePoints: P[]) => {
        const plan = planDrillImport(show, field);
        const counts = show.sets[1]!.counts;
        const home = plan.marchers[0]!.home;
        const dest = plan.pages[0]!.spots.get("a")!;
        const stored = plan.exactPaths.length > 0;
        // A walk the fit straightens has no route: a straight move
        const drawn = routePath(home, plan.routes[0]?.points ?? [], dest);
        const line = routePolyline(drawn);
        const shape = stored
            ? 0
            : Math.max(
                  ...sourcePoints.map((p) =>
                      distanceToPolyline(toCanvas(p), line),
                  ),
              );
        const exact = drillPathToExactPath(
            show.sets[1]!.paths!.a!,
            counts,
            toCanvas,
        )!;
        const perCount = (route: ReturnType<typeof routePath>) => {
            let worst = 0;
            for (let c = 1; c < counts; c++) {
                const [x, y] = routePoint(route, c / counts);
                const [wx, wy] = exactPointAt(exact, c * TICKS_PER_BEAT);
                worst = Math.max(worst, Math.hypot(x - wx, y - wy));
            }
            return worst;
        };
        return {
            plan,
            exact: stored,
            shape,
            count: stored ? 0 : perCount(drawn),
            plainCount: (corners: P[]) =>
                perCount(routePath(home, corners.map(toCanvas), dest)),
        };
    };

    it("a gentle run between sharp corners is kept only when the whole route stays within a quarter step", () => {
        const rand = random(11);
        let fitted = 0;
        for (let k = 0; k < 400; k++) {
            const from = { x: -10, y: 0 };
            const leg1 = { x: from.x + 2 / spu, y: from.y };
            const heading = Math.PI / 2 + (rand() - 0.5) * 0.6;
            const run = gentle(
                rand,
                leg1,
                heading,
                4 + Math.floor(rand() * 12),
                () => 2,
            );
            const last = run.points.at(-1)!;
            const turn = run.heading + Math.PI / 2;
            const tail = [1, 2].map((d) => ({
                x: last.x + ((d * 2) / spu) * Math.cos(turn),
                y: last.y + ((d * 2) / spu) * Math.sin(turn),
            }));
            const ends = [leg1, ...run.points, ...tail];
            const { plan, shape } = measure(
                walkShow(from, { from, segments: lines(ends) }),
                [from, ...ends],
            );
            if (plan.routes[0]?.points.some((p) => p.tension === 1)) fitted++;
            expect(
                plan.notices.filter((n) => n.kind === "curve"),
                `case ${k}`,
            ).toEqual([]);
            expect(shape, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
        }
        expect(fitted).toBeGreaterThan(200);
    });

    it("a gentle run straight after an arc is kept only when the whole route stays within a quarter step", () => {
        const rand = random(23);
        for (let k = 0; k < 200; k++) {
            const from = { x: 5, y: 0 };
            const arcEnd = { x: 0, y: 5 };
            // The arc ends heading west; the run carries on from there
            const run = gentle(
                rand,
                arcEnd,
                Math.PI + (rand() - 0.5) * 0.5,
                4 + Math.floor(rand() * 10),
                () => 1 + rand(),
            );
            const segments: DrillPath["segments"] = [
                {
                    kind: "arc",
                    to: arcEnd,
                    bend: -Math.tan(Math.PI / 8) / 2,
                    at: 0.3,
                },
                ...run.points.map((to, i) => ({
                    kind: "line" as const,
                    to,
                    at: 0.3 + (0.7 * (i + 1)) / run.points.length,
                })),
            ];
            const show = walkShow(from, { from, segments });
            const { plan, shape } = measure(show, [arcEnd, ...run.points]);
            expect(
                plan.notices.filter((n) => n.kind === "curve"),
                `case ${k}`,
            ).toEqual([]);
            expect(shape, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
        }
    });

    it("a fit that follows the curve's shape but puts the marcher off its spot at a count is not kept", () => {
        // Evenly paced curves, two steps a count: with a corner per count the steady walker is on
        // the source at every count
        const rand = random(37);
        // Cases where the loosest fit, which follows the shape within a quarter step, walks a
        // count over a quarter step off, so a tighter fit or the plain corners are stored
        let loosestRejected = 0;
        for (let k = 0; k < 400; k++) {
            const from = { x: -10, y: 0 };
            const run = gentle(
                rand,
                from,
                (rand() - 0.5) * 0.6,
                6 + Math.floor(rand() * 18),
                () => 2,
            );
            const { plan, shape, count, plainCount } = measure(
                walkShow(from, { from, segments: lines(run.points) }),
                [from, ...run.points],
            );
            const plain = plainCount(run.points.slice(0, -1));
            expect(plain, `case ${k}`).toBeLessThan(1e-6);
            expect(shape, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
            expect(count, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
            expect(plan.notices, `case ${k}`).toEqual([]);
            const loosest = fitSmoothRoute(
                [from, ...run.points].map(toCanvas),
                CURVE_TOLERANCE_STEPS,
            );
            const stored = plan.routes[0]?.points ?? [];
            if (
                plan.exactPaths.length === 0 &&
                loosest &&
                (stored.length !== loosest.length ||
                    stored.some((p) => p.tension !== 1))
            ) {
                loosestRejected++;
                const drawn = routePath(
                    toCanvas(from),
                    loosest,
                    toCanvas(run.points.at(-1)!),
                );
                expect(
                    Math.max(
                        ...run.points
                            .slice(0, -1)
                            .map((p, c) =>
                                Math.hypot(
                                    routePoint(
                                        drawn,
                                        (c + 1) / run.points.length,
                                    )[0] - toCanvas(p)[0],
                                    routePoint(
                                        drawn,
                                        (c + 1) / run.points.length,
                                    )[1] - toCanvas(p)[1],
                                ),
                            ),
                    ),
                    `case ${k}`,
                ).toBeGreaterThan(CURVE_TOLERANCE_STEPS);
            }
        }
        expect(loosestRejected).toBeGreaterThan(0);
    });

    it("a walk whose route would be over a quarter step off at a count is stored exactly", () => {
        const rand = random(41);
        let exactly = 0;
        for (let k = 0; k < 200; k++) {
            const from = { x: -10, y: 0 };
            const run = gentle(
                rand,
                from,
                (rand() - 0.5) * 0.6,
                6 + Math.floor(rand() * 12),
                () => 1 + 2 * rand(),
            );
            // Legs of 1 to 3 steps a count: an uneven pace no steady route keeps
            const { exact, count } = measure(
                walkShow(from, { from, segments: lines(run.points) }),
                [from, ...run.points],
            );
            if (exact) exactly++;
            expect(count, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
        }
        expect(exactly).toBeGreaterThan(0);
    });

    it("a trail's fitted runs stay within a quarter step of every trail point, as the trail is drawn", () => {
        const rand = random(53);
        let fitted = 0;
        let checked = 0;
        for (let k = 0; k < 300; k++) {
            const tailStart = { x: -12, y: 0 };
            const leaderStart = { x: -10, y: 0 };
            const r1 = gentle(
                rand,
                leaderStart,
                (rand() - 0.5) * 0.4,
                4 + Math.floor(rand() * 8),
                () => 1 + rand(),
            );
            const r2 = gentle(
                rand,
                r1.points.at(-1)!,
                r1.heading + 1.1,
                4 + Math.floor(rand() * 8),
                () => 1 + rand(),
            );
            const r3 = gentle(
                rand,
                r2.points.at(-1)!,
                r2.heading - 1.1,
                4 + Math.floor(rand() * 8),
                () => 1 + rand(),
            );
            const after = [...r1.points, ...r2.points, ...r3.points];
            const trail = [tailStart, leaderStart, ...after];
            const base = oneSpot(0, 0);
            const show: DrillShow = {
                ...base,
                grid: { ...base.grid, stepsPerUnitX: spu, stepsPerUnitY: spu },
                performers: [
                    ...base.performers,
                    {
                        ...base.performers[0]!,
                        id: "b",
                        label: "A2",
                        drill_order: 2,
                    },
                ],
                sets: [
                    {
                        name: "1",
                        startCount: 0,
                        counts: 0,
                        isSubset: false,
                        coordinates: { a: tailStart, b: leaderStart },
                    },
                    {
                        name: "2",
                        startCount: after.length,
                        counts: after.length,
                        isSubset: false,
                        coordinates: { a: after.at(-2)!, b: after.at(-1)! },
                        paths: {},
                        followTheLeader: [{ performerIds: ["a", "b"], trail }],
                    },
                ],
                totalCounts: after.length,
            };
            const plan = planDrillImport(show, field);
            // A trail that happens to cross itself is walked as routes instead
            if (plan.trails.length === 0) continue;
            checked++;
            const points = plan.trails[0]!.points;
            if (points.some((p) => p.tension === 1)) fitted++;
            // As the trail writer draws it: from the leader's start to its last point
            const line = routePolyline(
                routePath(
                    toCanvas(leaderStart),
                    points.slice(0, -1),
                    points.at(-1)!.at,
                ),
            );
            const worst = Math.max(
                ...[leaderStart, ...after].map((p) =>
                    distanceToPolyline(toCanvas(p), line),
                ),
            );
            expect(worst, `case ${k}`).toBeLessThanOrEqual(
                CURVE_TOLERANCE_STEPS + 1e-9,
            );
        }
        expect(checked).toBeGreaterThan(200);
        expect(fitted).toBeGreaterThan(checked / 2);
    });
});

describe("planDrillImport props that turn, colors, notes and notices", () => {
    const field = { ...UNIT_CANVAS, pageNumberOffset: 1 };
    const generated = async (show: Parameters<typeof writeThreeDz>[0]) =>
        planDrillImport(
            await parseDrillPackage(await writeThreeDz(show)),
            field,
        );

    it("a generated .3dz with a closing hold ends on one hold page, with no move after its last set", async () => {
        const plan = await generated(trailingHoldShow());
        expect(
            plan.pages.map((p) => [p.name, p.startBeat, p.endBeat, p.isSubset]),
        ).toEqual([
            ["2", 1, 9, false],
            ["2A", 9, 17, true],
        ]);
        // Everyone holds on the closing page: its spots are the last set's, and nothing walks it
        expect(plan.pages[1]!.spots).toEqual(plan.pages[0]!.spots);
        expect(plan.routes.filter((r) => r.pageIndex === 1)).toEqual([]);
        expect(plan.trails).toEqual([]);
        // The hold's 8 counts are beats; none past its end
        expect(plan.beatDurations).toHaveLength(16);
        expect(plan.lastPageCounts).toBe(8);
    });

    it("a generated .3dz that moves past its last set ends on two lettered pages, the move and the hold", async () => {
        const plan = await generated(trailingMoveShow());
        expect(
            plan.pages.map((p) => [p.startBeat, p.endBeat, p.isSubset]),
        ).toEqual([
            [1, 9, false],
            [9, 17, true],
            [17, 21, true],
        ]);
    });

    it("a generated .3dz's hold page ends where its count timing ends, not on its last frame", async () => {
        // Still from the last set (count 8) to frame 48, timed to count 12
        const plan = await generated({
            ...trailingHoldShow(),
            trailingFrames: 40,
            syncTimestamps: Array.from({ length: 13 }, (_, c) => c / 2),
        });
        expect(
            plan.pages.map((p) => [p.name, p.startBeat, p.endBeat, p.isSubset]),
        ).toEqual([
            ["2", 1, 9, false],
            ["2A", 9, 13, true],
        ]);
        expect(plan.lastPageCounts).toBe(4);
        expect(plan.beatDurations).toHaveLength(12);
    });

    it("a generated .3dz set the file itself names END is a named set, noted on its page", async () => {
        const named = straightShow();
        named.sets = [
            { name: "1", count: 0 },
            { name: "END", count: 8 },
        ];
        const plan = await generated(named);
        // In the show the page is numbered 2: its note names the set the file called END
        expect(plan.pages.map((p) => [p.name, p.notes])).toEqual([
            ["END", "END"],
        ]);
    });

    it("a generated .3dz prop that turns a quarter turn turns 90° clockwise over its page", async () => {
        const plan = await generated(rigidPropShow());
        expect(plan.items).toHaveLength(1);
        expect(plan.items[0]!.rotation).toBe(0);
        expect(plan.items[0]!.turns).toHaveLength(1);
        expect(plan.items[0]!.turns[0]![0]).toBe(0);
        expect(plan.items[0]!.turns[0]![1]).toBeCloseTo(90, 6);
        // The file holds no prop sizes: one notice for the show, not one per prop
        expect(plan.notices).toEqual([
            { kind: "sizeInferred", page: "", label: "props", amount: 1 },
        ]);
    });

    it("a generated .3dz prop standing along y starts at 90° and never turns", async () => {
        const plan = await generated(verticalPropShow());
        expect(plan.items).toHaveLength(1);
        expect(plan.items[0]!.rotation).toBeCloseTo(90, 6);
        expect(plan.items[0]!.turns).toEqual([]);
    });

    it("a generated .3dz prop that spins keeps every turn, up to 450°", async () => {
        const plan = await generated(spinPropShow());
        const turns = plan.items[0]!.turns;
        expect(turns).toHaveLength(1);
        expect(turns.at(-1)![1]).toBeCloseTo(450, 6);
    });

    it("props that don't turn get no turns, and one size notice for all of them", async () => {
        const plan = await generated(platformLineShow());
        expect(plan.items).toHaveLength(4);
        for (const item of plan.items) {
            expect(item.rotation).toBe(0);
            expect(item.turns).toEqual([]);
        }
        expect(plan.notices).toEqual([
            { kind: "sizeInferred", page: "", label: "props", amount: 4 },
        ]);
    });

    it("a generated .3dz dressed show plans section colors, unused pictures and continuity", async () => {
        const plan = await generated(dressedShow());
        expect([...plan.sectionColors]).toEqual([
            ["Trumpet", "rgba(0, 128, 255, 1)"],
            ["Snare", "rgba(20, 200, 40, 1)"],
        ]);
        expect(plan.items[0]!.color).toBe("rgba(255, 0, 0, 1)");
        expect(plan.notices).toEqual([
            { kind: "sizeInferred", page: "", label: "props", amount: 1 },
            {
                kind: "pictureUnused",
                page: "",
                label: "prop picture 1",
                amount: 0,
            },
            {
                kind: "pictureUnused",
                page: "",
                label: "ground picture 2",
                amount: 0,
            },
        ]);
        // Counts 1–8 are the move into set 2: that page's notes
        expect(plan.pages[0]!.notes).toBe("T1, T2: Forward march");
        // Counts 5–16 span two moves: the marcher's own notes (the prop has none)
        expect(plan.marchers.find((m) => m.key === "3")!.notes).toBe(
            "Slide right",
        );
        expect(plan.marchers.find((m) => m.key === "1")!.notes).toBeNull();
    });

    it("a generated .3dz of straight moves gets no new notices, colors or turns", async () => {
        const plan = await generated(straightShow());
        expect(plan.notices).toEqual([]);
        expect(plan.sectionColors.size).toBe(0);
        expect(plan.items).toEqual([]);
        expect(plan.marchers[0]!.notes).toBeNull();
    });

    const show = (over: Partial<DrillShow>): DrillShow => ({
        ...oneSpot(0, 0),
        sets: [
            {
                name: "1",
                startCount: 0,
                counts: 0,
                isSubset: false,
                coordinates: { a: { x: 0, y: 0 } },
            },
            {
                name: "Opener",
                startCount: 4,
                counts: 4,
                isSubset: false,
                notes: "Horns up",
                coordinates: { a: { x: 1, y: 0 } },
            },
            {
                name: "Opener b",
                startCount: 4,
                counts: 0,
                isSubset: false,
                coordinates: { a: { x: 1, y: 0 } },
            },
            {
                name: "3",
                startCount: 8,
                counts: 4,
                isSubset: false,
                coordinates: { a: { x: 2, y: 0 } },
            },
            {
                name: "END",
                startCount: 12,
                counts: 4,
                isSubset: true,
                coordinates: { a: { x: 3, y: 0 } },
                added: true,
            },
            {
                name: "",
                startCount: 16,
                counts: 4,
                isSubset: false,
                coordinates: { a: { x: 4, y: 0 } },
            },
        ],
        totalCounts: 20,
        ...over,
    });

    it("names a page's source set on its first line, unless it is the page's own name, the reader's added set or empty", () => {
        const plan = planDrillImport(show({}), field);
        expect(plan.pages.map((p) => [p.name, p.notes])).toEqual([
            ["Opener", "Opener\nHorns up"],
            ["3", null],
            ["END", null],
            ["", null],
        ]);
    });

    it("puts continuity on its set's page, or the page a zero-count set was merged into", () => {
        const plan = planDrillImport(
            show({
                continuity: [
                    { text: "Mark time", performerIds: ["a"], setIndex: 3 },
                    {
                        text: "Halt",
                        performerIds: ["nobody", "a"],
                        setIndex: 2,
                    },
                    {
                        text: "For nobody",
                        performerIds: ["nobody"],
                        setIndex: 1,
                    },
                ],
            }),
            field,
        );
        expect(plan.pages.map((p) => p.notes)).toEqual([
            "Opener\nHorns up\nA1: Halt",
            "A1: Mark time",
            null,
            null,
        ]);
    });

    it("says what the file holds that isn't carried, one notice per code", () => {
        const plan = planDrillImport(
            show({ notCarried: ["FAB1", "CVR1"] }),
            field,
        );
        expect(plan.notices.filter((n) => n.kind !== "merged")).toEqual([
            { kind: "notCarried", page: "", label: "FAB1", amount: 0 },
            { kind: "notCarried", page: "", label: "CVR1", amount: 0 },
        ]);
    });

    it("turns a prop by its turn at each page's set: 0 before its first record, holding over gaps", () => {
        const prop = {
            id: "p",
            label: "P1",
            drill_prefix: "P",
            drill_order: 1,
            propSize: { width: 1, depth: 1, height: 0 },
            propSizeSource: "file" as const,
        };
        const base = show({});
        const sets = base.sets.map((s) => ({
            ...s,
            coordinates: { ...s.coordinates, p: { x: 0, y: 0 } },
        }));
        const turns: (number | null)[] = Array<number | null>(21).fill(null);
        // The first record is on count 6: before it the prop is unturned
        turns[6] = 30;
        turns[8] = 30.2;
        // Set "END" (count 12) is under half a degree from set "3": nothing to write
        turns[12] = 30.4;
        // Count 16 has no record: the turn holds
        const plan = planDrillImport(
            { ...base, props: [prop], sets, propTurns: { p: turns } },
            field,
        );
        expect(plan.items[0]!.rotation).toBe(0);
        // Page "Opener" (set at count 4) is still 0: nothing; page "3" turns to 30.2
        expect(plan.items[0]!.turns).toEqual([[1, 30.2]]);
        // Its size is the file's own: no size notice
        expect(plan.notices.filter((n) => n.kind !== "merged")).toEqual([]);
    });

    /** One yard, in meters */
    const YARD = 0.9144;

    it("a generated .3dz whose props the file sizes raises no size notice, and a flat panel gets a quarter step of depth", async () => {
        const plan = await generated(fileSizedPropsShow());
        expect(plan.notices.map((n) => n.kind)).not.toContain("sizeInferred");
        const item = (key: string) => plan.items.find((i) => i.key === key)!;
        // The cast prop P1 is 2.667 × 4 yards and flat: width and height as the file has them
        expect(item("5").width).toBeCloseTo(2.667 * YARD, 6);
        expect(item("5").height).toBeCloseTo(4 * YARD, 6);
        expect(item("5").depth).toBeCloseTo(
            PANEL_DEPTH_STEPS * 22.5 * 0.0254,
            9,
        );
        // A prop with a depth keeps it
        expect(item("201").depth).toBeCloseTo(2 * YARD, 6);
    });

    it("plans a file-sized prop's depth on the Y scale when the grid's X and Y scales differ", async () => {
        const plan = await generated({
            ...fileSizedPropsShow(),
            stepsPerUnit: { x: 1.6, y: 2 },
        });
        const item = (key: string) => plan.items.find((i) => i.key === key)!;
        // 2 × 1.667 × 2 yards: width and height on X, depth on Y, each the file's yards
        expect(item("201").width).toBeCloseTo(2 * YARD, 6);
        expect(item("201").height).toBeCloseTo(1.667 * YARD, 6);
        expect(item("201").depth).toBeCloseTo(2 * YARD, 6);
        // A flat panel's depth is in steps, whatever the grid's scale
        expect(item("5").depth).toBeCloseTo(
            PANEL_DEPTH_STEPS * 22.5 * 0.0254,
            9,
        );
    });

    it("a cast prop with its own color in a section doesn't change that section's color", async () => {
        const source = fileSizedPropsShow();
        // P1 joins the marchers' section, in another palette color than theirs
        source.markers = source.markers.map((m) =>
            m.id === "5" ? { ...m, sectionName: "Trumpet", colorIndex: 1 } : m,
        );
        const plan = await generated(source);
        expect(plan.items.find((i) => i.key === "5")!.color).toBe(
            "rgba(0, 128, 255, 1)",
        );
        expect([...plan.sectionColors]).toEqual([
            ["Trumpet", "rgba(255, 0, 0, 1)"],
        ]);
    });

    it("leaves an inferred prop with no depth as it was", () => {
        const base = show({});
        const plan = planDrillImport(
            {
                ...base,
                props: [
                    {
                        id: "p",
                        label: "PR1",
                        drill_prefix: "PR",
                        drill_order: 1,
                        propSize: { width: 1, depth: 0, height: 0.1 },
                        propSizeSource: "inferred",
                    },
                ],
                sets: base.sets.map((s) => ({
                    ...s,
                    coordinates: { ...s.coordinates, p: { x: 0, y: 0 } },
                })),
            },
            field,
        );
        expect(plan.items[0]!.depth).toBe(0.01);
    });

    it("says a picture a prop wears isn't applied, once per picture, and keeps the rest unused", async () => {
        expect(
            (await generated(fileSizedPropsShow())).notices.filter((n) =>
                n.kind.startsWith("picture"),
            ),
        ).toEqual([
            { kind: "pictureNotApplied", page: "", label: "P1", amount: 1 },
        ]);
        const base = show({});
        const prop = (id: string, label: string, propImage?: string) => ({
            id,
            label,
            drill_prefix: label.replace(/\d+$/, ""),
            drill_order: 1,
            propSize: { width: 1, depth: 1, height: 1 },
            propSizeSource: "file" as const,
            ...(propImage ? { propImage } : {}),
        });
        const picture = (name: string) => ({
            name,
            data: new Uint8Array(1),
            role: "prop" as const,
        });
        const plan = planDrillImport(
            {
                ...base,
                props: [
                    prop("p", "Panel A", "tree.png"),
                    prop("q", "Panel B", "tree.png"),
                    prop("r", "Panel C"),
                ],
                images: [picture("cloud.png"), picture("tree.png")],
            },
            field,
        );
        expect(plan.notices.filter((n) => n.kind !== "merged")).toEqual([
            {
                kind: "pictureUnused",
                page: "",
                label: "prop picture 1",
                amount: 0,
            },
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 2,
            },
        ]);

        // Two pictures whose first wearers share a label stay two notices
        const twice = planDrillImport(
            {
                ...base,
                props: [
                    prop("p", "Panel A", "tree.png"),
                    prop("q", "Panel A", "cloud.png"),
                    prop("r", "Panel B", "cloud.png"),
                ],
                images: [picture("cloud.png"), picture("tree.png")],
            },
            field,
        );
        expect(
            twice.notices.filter((n) => n.kind === "pictureNotApplied"),
        ).toEqual([
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 2,
            },
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 1,
            },
        ]);
    });

    it("names a picture's first wearer by the drill number the import gives a prop with no label", () => {
        const base = show({});
        const prop = (id: string, propImage?: string) => ({
            id,
            label: "",
            drill_prefix: "",
            drill_order: 0,
            propSize: { width: 1, depth: 1, height: 1 },
            propSizeSource: "file" as const,
            ...(propImage ? { propImage } : {}),
        });
        const picture = (name: string) => ({
            name,
            data: new Uint8Array(1),
            role: "prop" as const,
        });
        const drill = {
            ...base,
            props: [prop("p"), prop("q", "tree.png"), prop("r", "cloud.png")],
            images: [picture("tree.png"), picture("cloud.png")],
        };
        const labels = (plan: ReturnType<typeof planDrillImport>) =>
            plan.notices
                .filter((n) => n.kind === "pictureNotApplied")
                .map((n) => n.label);

        // A new show numbers its props from PROP1, in the drill's order
        expect(labels(planDrillImport(drill, field))).toEqual([
            "PROP2",
            "PROP3",
        ]);
        // Added after a show that already has props, they continue its numbering
        expect(
            labels(planDrillImport(drill, { ...field, firstPropNumber: 5 })),
        ).toEqual(["PROP6", "PROP7"]);
    });

    it("gives a prop the model its picture was made into, and names only the rest in the notice", () => {
        const base = show({});
        const prop = (id: string, label: string, propImage?: string) => ({
            id,
            label,
            drill_prefix: label.replace(/\d+$/, ""),
            drill_order: 1,
            propSize: { width: 1, depth: 1, height: 1 },
            propSizeSource: "file" as const,
            ...(propImage ? { propImage } : {}),
        });
        const picture = (name: string) => ({
            name,
            data: new Uint8Array(1),
            role: "prop" as const,
        });
        const drill = {
            ...base,
            props: [
                prop("p", "Panel A", "tree.png"),
                prop("q", "Panel B", "tree.png"),
                prop("r", "Panel C", "cloud.png"),
            ],
            images: [picture("cloud.png"), picture("tree.png")],
        };
        const tree = "library:tree@" + "a".repeat(64);
        const cloud = "library:cloud@" + "b".repeat(64);

        const some = withPropModels(
            planDrillImport(drill, field),
            drill,
            new Map([["p", tree]]),
        );
        expect(some.items.map((i) => [i.key, i.model ?? null])).toEqual([
            ["p", tree],
            ["q", null],
            ["r", null],
        ]);
        expect(some.notices.filter((n) => n.kind === "propsModeled")).toEqual([
            { kind: "propsModeled", page: "", label: "props", amount: 1 },
        ]);
        expect(
            some.notices.filter((n) => n.kind.startsWith("picture")),
        ).toEqual([
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel C",
                amount: 1,
            },
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel B",
                amount: 1,
            },
        ]);

        // A picture every wearer got is neither unapplied nor unused
        const all = withPropModels(
            planDrillImport(drill, field),
            drill,
            new Map([
                ["p", tree],
                ["q", tree],
                ["r", cloud],
            ]),
        );
        expect(all.notices.filter((n) => n.kind.startsWith("picture"))).toEqual(
            [],
        );
        // Props, not models: two props sharing a model count twice
        expect(all.notices.filter((n) => n.kind === "propsModeled")).toEqual([
            { kind: "propsModeled", page: "", label: "props", amount: 3 },
        ]);
        // No model made: nothing to say
        expect(
            withPropModels(
                planDrillImport(drill, field),
                drill,
                new Map(),
            ).notices.filter((n) => n.kind === "propsModeled"),
        ).toEqual([]);
        // A plain generated shape (a sphere with no picture) gets its model, but isn't news
        const plain = {
            ...drill,
            props: [
                ...drill.props,
                { ...prop("s", "Ball 1"), propModel: 12008 },
            ],
        };
        const shaped = withPropModels(
            planDrillImport(plain, field),
            plain,
            new Map([
                ["p", tree],
                ["s", "library:sphere@" + "c".repeat(64)],
            ]),
        );
        expect(shaped.items.find((i) => i.key === "s")?.model).toBe(
            "library:sphere@" + "c".repeat(64),
        );
        expect(shaped.items.find((i) => i.key === "s")?.outline).toBe("circle");
        // A shape made without its unreadable picture is modeled, but its picture isn't on it
        const bare = withPropModels(
            planDrillImport(drill, field),
            drill,
            new Map([
                ["p", tree],
                ["q", tree],
                ["r", cloud],
            ]),
            1,
            new Set(["r"]),
        );
        expect(bare.items.find((i) => i.key === "r")?.model).toBe(cloud);
        expect(
            bare.notices
                .filter((n) => /^(picture|propsModeled)/.test(n.kind))
                .map((n) => [n.kind, n.label, n.amount]),
        ).toEqual([
            ["pictureNotApplied", "Panel C", 1],
            ["propsModeled", "props", 2],
        ]);
        expect(shaped.notices.filter((n) => n.kind === "propsModeled")).toEqual(
            [{ kind: "propsModeled", page: "", label: "props", amount: 1 }],
        );
    });

    it("sizes a prop the same before and after it is planned", () => {
        const base = show({});
        const props = [
            {
                id: "p",
                label: "Panel A",
                drill_prefix: "Panel A",
                drill_order: 1,
                propSize: { width: 1, depth: 0, height: 0.5 },
                propSizeSource: "file" as const,
            },
            {
                id: "q",
                label: "Floor",
                drill_prefix: "Floor",
                drill_order: 1,
                propSize: { width: 2, depth: 3, height: 0 },
                propSizeSource: "file" as const,
            },
        ];
        const plan = planDrillImport({ ...base, props }, field);
        expect(props.map((p) => propItemSize(p, base.grid))).toEqual(
            plan.items.map(({ width, depth, height }) => ({
                width,
                depth,
                height,
            })),
        );
    });

    it("says once for the whole show how many march style changes it didn't bring in", () => {
        const style = (performerId: string, count: number) => ({
            kind: "style" as const,
            performerId,
            count,
            source: "2",
        });
        const plan = planDrillImport(
            show({
                // A change for someone who isn't a performer isn't counted
                changes: [style("a", 0), style("a", 4), style("x", 4)],
            }),
            field,
        );
        expect(plan.notices.filter((n) => n.kind !== "merged")).toEqual([
            {
                kind: "styleNotApplied",
                page: "",
                label: "march style",
                amount: 2,
            },
        ]);
        expect(plan.cues).toEqual([]);
        expect(
            planDrillImport(show({}), field).notices.map((n) => n.kind),
        ).not.toContain("styleNotApplied");
    });

    it("draws a round prop (shape 12006) as a circle as wide as its diameter, every other shape as a rectangle", () => {
        const base = show({});
        const prop = (id: string, propModel?: number) => ({
            id,
            label: `Panel ${id}`,
            drill_prefix: "",
            drill_order: 0,
            // Its depth the file gives apart from its width, to show which is the diameter
            propSize: { width: 1, depth: 0.5, height: 2 },
            propSizeSource: "file" as const,
            ...(propModel === undefined ? {} : { propModel }),
        });
        const plan = planDrillImport(
            {
                ...base,
                props: [prop("A", 12006), prop("B", 12001), prop("C")],
            },
            field,
        );
        const [round, box, plain] = plan.items;
        expect(plan.items.map((i) => i.outline)).toEqual([
            "circle",
            "rectangle",
            "rectangle",
        ]);
        expect(round!.depth).toBe(round!.width);
        expect(box!.depth).toBeLessThan(box!.width);
        expect(plain!.depth).toBe(box!.depth);
        expect(propItemSize(prop("A", 12006), base.grid)).toEqual({
            width: round!.width,
            depth: round!.width,
            height: round!.height,
        });
    });

    it("dresses a guessed pit prop as its built-in front ensemble model, at the file's footprint", () => {
        const base = show({});
        const prop = (id: string, propModel?: number) => ({
            id,
            label: `Pit ${id}`,
            drill_prefix: "",
            drill_order: 0,
            propSize: { width: 0.7, depth: 0.27, height: 0.35 },
            propSizeSource: "file" as const,
            ...(propModel === undefined ? {} : { propModel }),
        });
        const plan = planDrillImport(
            {
                ...base,
                props: [
                    prop("A", 12204),
                    prop("B", 12214),
                    prop("C", 12201),
                    prop("D", 12299),
                    prop("E", 12001),
                    prop("F"),
                ],
            },
            field,
        );
        expect(plan.items.map((i) => i.model)).toEqual([
            "pit/marimba-4.3",
            "pit/drum-set-cage",
            undefined,
            undefined,
            undefined,
            undefined,
        ]);
        // Its outline is the file's, as a block's would be
        const [marimba, , block] = plan.items;
        expect(marimba!.outline).toBe("rectangle");
        expect([marimba!.width, marimba!.depth, marimba!.height]).toEqual([
            block!.width,
            block!.depth,
            block!.height,
        ]);
    });

    it("says how many props of each kind came in as a stand-in because OpenMarch can't draw them yet", () => {
        const base = show({});
        const prop = (id: string, propModel?: number) => ({
            id,
            label: `Prop ${id}`,
            drill_prefix: "",
            drill_order: 0,
            propSize: { width: 1, depth: 1, height: 1 },
            propSizeSource: "file" as const,
            ...(propModel === undefined ? {} : { propModel }),
        });
        const standIns = (ids: (number | undefined)[]) =>
            planDrillImport(
                { ...base, props: ids.map((m, i) => prop(`${i}`, m)) },
                field,
            ).notices.filter((n) => n.kind === "propsStandIn");
        // Two podiums and a timpani set still drawn as blocks, a pedal glockenspiel the xylophone
        // stands in for, an id with no row: a notice per kind, in the order each first appears
        expect(
            standIns([
                12410,
                12207,
                12008,
                12410,
                12211,
                12001,
                12299,
                undefined,
                12003,
            ]),
        ).toEqual([
            { kind: "propsStandIn", page: "", label: "podium2Tier", amount: 2 },
            { kind: "propsStandIn", page: "", label: "timpaniSet", amount: 1 },
            {
                kind: "propsStandIn",
                page: "",
                label: "pedalGlockenspiel",
                amount: 1,
            },
            {
                kind: "propsStandIn",
                page: "",
                label: "unknownPitPiece",
                amount: 1,
            },
        ]);
        // None for props drawn as themselves (generated, built-in or a box), nor for props with
        // no shape id
        expect(
            standIns([
                12001,
                12003,
                12004,
                12005,
                12006,
                12008,
                12009,
                12204,
                12205,
                12208,
                12214,
                12404,
                12409,
                undefined,
            ]),
        ).toEqual([]);
    });

    describe("four- and six-foot podiums", () => {
        const YARD_M = 0.9144;
        const base = show({});
        /** The source's unit that is `meters` long on this show's grid */
        const units = (meters: number) =>
            meters / (base.grid.stepsPerUnitX * (22.5 / 12) * 0.3048);
        const podium = (
            propModel: number,
            [w, h, d]: readonly [number, number, number],
        ) => ({
            id: "p",
            label: "DM",
            drill_prefix: "",
            drill_order: 0,
            propModel,
            propSize: {
                width: units(w * YARD_M),
                height: units(h * YARD_M),
                depth: units(d * YARD_M),
            },
            propSizeSource: "file" as const,
        });
        const four = podium(12406, [0.941, 2.053, 1.104]);
        const plan = (extra: Partial<DrillShow>) => {
            const planned = planDrillImport({ ...base, ...extra }, field);
            return {
                item: planned.items[0]!,
                standIns: planned.notices.filter(
                    (n) => n.kind === "propsStandIn",
                ),
            };
        };

        it("come in as the built-in podium with its deck at that height, at its own size", () => {
            for (const [prop, model, deck] of [
                [four, "pit/podium-tower-4ft", 1.2192],
                [
                    podium(12418, [2.695, 2.008, 1.66]),
                    "pit/podium-rolling-6ft",
                    1.8288,
                ],
            ] as const) {
                const { item, standIns } = plan({ props: [prop] });
                expect(item).toMatchObject({ kind: "equipment", model });
                expect(podiumStandTop(model)).toBeCloseTo(deck, 4);
                const { width, depth, height } = pitVariant(model)!.footprint;
                expect(item).toMatchObject({ width, depth, height });
                expect(standIns).toEqual([]);
            }
        });

        it("come in as the built-in when the file gives no size", () => {
            const { propSize: _, propSizeSource: __, ...unsized } = four;
            expect(plan({ props: [unsized] }).item.model).toBe(
                "pit/podium-tower-4ft",
            );
        });

        /** The podium at `center` all show, and performers at these spots at each of two sets */
        const walking = (
            spots: Record<string, [DrillPoint, DrillPoint]>,
            paths?: DrillSet["paths"],
        ): Partial<DrillShow> => ({
            props: [four],
            performers: Object.keys(spots).map((id, i) => ({
                ...base.performers[0]!,
                id,
                drill_order: i + 1,
            })),
            sets: [0, 1].map((i) => ({
                name: `${i + 1}`,
                startCount: i * 8,
                counts: i * 8,
                isSubset: false,
                coordinates: {
                    p: { x: 0, y: 0 },
                    ...Object.fromEntries(
                        Object.entries(spots).map(([id, at]) => [id, at[i]!]),
                    ),
                },
                ...(i === 1 && paths ? { paths } : {}),
            })),
        });
        const away = units(10);
        const far = { x: away, y: 0 };
        const on = { x: 0, y: 0 };
        const other = { x: -away, y: 0 };

        it.each([
            ["nobody comes near", { dm: [far, far] }, true],
            ["its one performer stands on it", { dm: [on, on] }, true],
            ["its one performer walks up to it", { dm: [far, on] }, true],
            [
                "a second performer comes near",
                { dm: [on, on], b: [far, { x: units(0.8), y: 0 }] },
                false,
            ],
            ["someone only walks past", { b: [far, other] }, false],
        ] as [string, Record<string, [DrillPoint, DrillPoint]>, boolean][])(
            "are podiums only for who stands on them: %s",
            (_name, spots, isPodium) => {
                const { item, standIns } = plan(walking(spots));
                expect(item.kind).toBe(isPodium ? "equipment" : "prop");
                expect(standIns).toHaveLength(isPodium ? 0 : 1);
            },
        );

        it("stay blocks when people pass one the file leaves out of a set, as it stands where it was", () => {
            const shown = walking({ b: [far, other] });
            const { p: _, ...rest } = shown.sets![1]!.coordinates;
            shown.sets![1]!.coordinates = rest;
            expect(plan(shown).item.kind).toBe("prop");
        });

        it("don't mind a walk past them into a zero-count set, which the import doesn't make", () => {
            const shown = walking({ b: [far, other] });
            shown.sets![1]!.counts = 0;
            shown.sets![1]!.startCount = 0;
            expect(plan(shown).item.kind).toBe("equipment");
        });

        it("follow a drawn path past them, not the straight line", () => {
            // Straight from one side to the other would cross the podium; the path goes around
            const around = { x: 0, y: away };
            const path: DrillPath = {
                from: far,
                segments: [
                    { kind: "line", to: around, at: 0.5 },
                    { kind: "line", to: other, at: 1 },
                ],
            };
            expect(
                plan(walking({ b: [far, other] }, { b: path })).item.kind,
            ).toBe("equipment");
        });

        it("are the black built-in when dark, the plain one otherwise", () => {
            for (const [color, model] of [
                ["rgb(20, 20, 20)", "pit/podium-tower-4ft-black"],
                ["rgb(200, 200, 200)", "pit/podium-tower-4ft"],
                ["rgb(255, 0, 0)", "pit/podium-tower-4ft"],
                [undefined, "pit/podium-tower-4ft"],
            ] as const)
                expect(plan({ props: [{ ...four, color }] }).item.model).toBe(
                    model,
                );
        });

        it("behind the field turn to face it, unless the file gives an angle", () => {
            const front = frontSidelineUnits(base.grid);
            const back = backSidelineUnits(base.grid);
            const at = (y: number, propAngle?: number) => {
                const shown = walking({ dm: [far, far] });
                const drill: DrillShow = {
                    ...base,
                    ...shown,
                    props: [{ ...four, propAngle }],
                    sets: shown.sets!.map((s) => ({
                        ...s,
                        coordinates: { ...s.coordinates, p: { x: 0, y } },
                    })),
                };
                // The canvas starts at the back sideline
                return planDrillImport(drill, {
                    centerFront: [
                        500,
                        (front - back) * base.grid.stepsPerUnitY * 10,
                    ],
                    pixelsPerStep: 10,
                    stepSizeInches: 22.5,
                }).items[0]!.rotation;
            };
            expect(at(front)).toBe(0);
            expect(at(back)).toBe(180);
            expect(at(back, 90)).toBe(90);
        });

        it("say when the file turns them later", () => {
            const planned = planDrillImport(
                { ...base, props: [{ ...four, propTurnsLater: true }] },
                field,
            );
            expect(planned.items[0]!.kind).toBe("equipment");
            expect(planned.notices).toContainEqual(
                expect.objectContaining({
                    kind: "propTurnNotApplied",
                    amount: 1,
                }),
            );
        });

        it("stay stand-in blocks when resized, as tiered ones do", () => {
            const blocks: Partial<DrillShow>[] = [
                { props: [podium(12406, [2, 2.053, 1.104])] },
                { props: [podium(12410, [1.535, 0.606, 0.894])] },
            ];
            for (const extra of blocks) {
                const { item, standIns } = plan(extra);
                expect(item.kind).toBe("prop");
                expect(item.model).toBeUndefined();
                expect(standIns).toHaveLength(1);
            }
        });

        it("never wear a picture, and say so", () => {
            const wearing = {
                ...base,
                props: [{ ...four, propImage: "a.png" }],
                images: [
                    {
                        name: "a.png",
                        role: "prop" as const,
                        data: new Uint8Array([1]),
                    },
                ],
            } as DrillShow;
            expect(propPictureGroups(wearing)).toEqual([]);
            expect(planDrillImport(wearing, field).notices).toContainEqual({
                kind: "pictureNotApplied",
                page: "",
                label: "DM",
                amount: 1,
            });
            // One with no name is told by what it is, in the app's language
            expect(
                planDrillImport(
                    {
                        ...wearing,
                        props: [{ ...wearing.props[0]!, label: "" }],
                    },
                    field,
                ).notices,
            ).toContainEqual(
                expect.objectContaining({
                    kind: "pictureNotApplied",
                    kindKey: "podium4ft",
                }),
            );
        });
    });

    it("outlines a round prop's footprint as a circle, the rest as rectangles", () => {
        const base = show({});
        const items = planDrillImport(
            {
                ...base,
                props: [12006, 12008, 12012, 12005, 12404, 12010].map(
                    (propModel, i) => ({
                        id: `${i}`,
                        label: `Prop ${i}`,
                        drill_prefix: "",
                        drill_order: 0,
                        propSize: { width: 1, depth: 1, height: 1 },
                        propSizeSource: "file" as const,
                        propModel,
                    }),
                ),
            },
            field,
        ).items;
        expect(items.map((i) => i.outline)).toEqual([
            "circle",
            "circle",
            "circle",
            "rectangle",
            "rectangle",
            "rectangle",
        ]);
    });

    it("never makes a round prop thinner than a box's thinnest depth, nor of a size that isn't a number", () => {
        const base = show({});
        const sized = (width: number) => ({
            propSize: { width, depth: width, height: 2 },
            propSizeSource: "file" as const,
            propModel: 12006,
        });
        for (const width of [0, -1, NaN, Infinity]) {
            const { width: w, depth: d } = propItemSize(
                sized(width),
                base.grid,
            );
            expect([w, d]).toEqual([MIN_PROP_DEPTH_M, MIN_PROP_DEPTH_M]);
        }
        // A box's width has the same floor (a sized flat panel gets more depth)
        expect(
            propItemSize(
                { ...sized(0), propModel: 12001, propSizeSource: "inferred" },
                base.grid,
            ),
        ).toMatchObject({
            width: MIN_PROP_DEPTH_M,
            depth: MIN_PROP_DEPTH_M,
        });
    });

    it("says once how many performers wear a picture, and no longer calls their pictures unused", () => {
        const base = show({});
        const performer = (id: string, wornImage?: string) => ({
            id,
            label: `T${id}`,
            drill_prefix: "T",
            drill_order: Number(id),
            ...(wornImage ? { wornImage } : {}),
        });
        const picture = (name: string) => ({
            name,
            data: new Uint8Array(1),
            role: "prop" as const,
        });
        const plan = planDrillImport(
            {
                ...base,
                performers: [
                    performer("1", "uniform.png"),
                    performer("2", "uniform.png"),
                    performer("3"),
                    performer("4"),
                ],
                changes: [
                    // A swap after the start; one for a performer who also wears one from the
                    // start, and one for someone who isn't a performer, aren't counted again
                    {
                        kind: "picture",
                        performerId: "3",
                        count: 4,
                        image: "cape.png",
                    },
                    {
                        kind: "picture",
                        performerId: "1",
                        count: 4,
                        image: "cape.png",
                    },
                    {
                        kind: "picture",
                        performerId: "x",
                        count: 4,
                        image: "cape.png",
                    },
                ],
                images: [
                    picture("uniform.png"),
                    picture("cloud.png"),
                    picture("cape.png"),
                ],
            },
            field,
        );
        expect(plan.notices.filter((n) => n.kind !== "merged")).toEqual([
            {
                kind: "pictureUnused",
                page: "",
                label: "prop picture 2",
                amount: 0,
            },
            {
                kind: "performerPictures",
                page: "",
                label: "performers",
                amount: 3,
            },
        ]);
        // A picture change has no cue
        expect(plan.cues).toEqual([]);
        // Nobody wearing one: no notice
        expect(
            planDrillImport(base, field).notices.map((n) => n.kind),
        ).not.toContain("performerPictures");
    });

    it("counts a picture only supplemental performers wear as worn, but only performers in the notice", () => {
        const base = show({});
        const person = (id: string, wornImage?: string) => ({
            id,
            label: `T${id}`,
            drill_prefix: "T",
            drill_order: Number(id),
            ...(wornImage ? { wornImage } : {}),
        });
        const picture = (name: string) => ({
            name,
            data: new Uint8Array(1),
            role: "prop" as const,
        });
        const swap = (performerId: string, image: string) => ({
            kind: "picture" as const,
            performerId,
            count: 4,
            image,
        });
        const images = [picture("flag.png"), picture("cape.png")];
        // Only supplemental performers wear them, one from the start and one from a swap
        const onlySupplemental = planDrillImport(
            {
                ...base,
                supplemental: [person("8", "flag.png"), person("9")],
                changes: [swap("9", "cape.png")],
                images,
            },
            field,
        );
        expect(
            onlySupplemental.notices.filter((n) => n.kind !== "merged"),
        ).toEqual([]);
        // With a performer wearing one too, the notice counts the performer alone
        const mixed = planDrillImport(
            {
                ...base,
                performers: [person("1", "flag.png")],
                supplemental: [person("8", "flag.png"), person("9")],
                changes: [swap("9", "cape.png")],
                images,
            },
            field,
        );
        expect(mixed.notices.filter((n) => n.kind !== "merged")).toEqual([
            {
                kind: "performerPictures",
                page: "",
                label: "performers",
                amount: 1,
            },
        ]);
    });
});

describe("planDrillCues on the show's last count", () => {
    const facing = (performerId: string, count: number, degrees: number) => ({
        kind: "facing" as const,
        performerId,
        count,
        degrees,
    });
    const plan = (changes: DrillShow["changes"]) =>
        planDrillCues(
            { ...oneSpot(0, 0), changes },
            { sectionOf: new Map(), beats: 8, appending: false },
        ).cues.map((c) => [c.beat, c.value, c.keys]);

    it("puts a change one past the last beat on the last beat, and drops one further past", () => {
        expect(plan([facing("a", 8, 180), facing("a", 9, 90)])).toEqual([
            [8, "builtin:facing.back", ["a"]],
        ]);
    });

    it("keeps only the later of two changes that end up on the last beat", () => {
        expect(plan([facing("a", 7, 90), facing("a", 8, 180)])).toEqual([
            [8, "builtin:facing.back", ["a"]],
        ]);
    });
});

describe("planDrillImport instruments", () => {
    const field = {
        centerFront: [0, 0] as [number, number],
        pixelsPerStep: 10,
        stepSizeInches: 22.5,
    };
    /** Performers a to e at the start, each named in the source as `sections` says */
    const cast = (
        sections: (string | undefined)[],
        changes: DrillShow["changes"],
    ): DrillShow => {
        const base = oneSpot(0, 0);
        const ids = sections.map((_, i) => String.fromCharCode(97 + i));
        return {
            ...base,
            performers: ids.map((id, i) => ({
                id,
                label: `X${i + 1}`,
                drill_prefix: "X",
                drill_order: i + 1,
                ...(sections[i] === undefined ? {} : { section: sections[i] }),
            })),
            sets: [
                {
                    ...base.sets[0]!,
                    coordinates: Object.fromEntries(
                        ids.map((id, i) => [id, { x: i, y: 0 }]),
                    ),
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: Object.fromEntries(
                        ids.map((id, i) => [id, { x: i, y: 1 }]),
                    ),
                },
            ],
            totalCounts: 8,
            changes,
        };
    };
    const holds = (
        performerId: string,
        count: number,
        carry: NonNullable<
            Extract<
                NonNullable<DrillShow["changes"]>[number],
                { kind: "equipment" }
            >["carry"]
        >,
        instrument?: Extract<
            NonNullable<DrillShow["changes"]>[number],
            { kind: "equipment" }
        >["instrument"],
    ) => ({
        kind: "equipment" as const,
        performerId,
        count,
        carry,
        ...(instrument ? { instrument } : {}),
        source: "test",
    });

    it("gives each performer the section of the instrument it holds, so it is drawn", () => {
        const plan = planDrillImport(
            cast(
                [undefined, "Some label", "Euphonium", "Flag", "Snare"],
                [
                    holds("a", 0, "winds", "trumpet"),
                    holds("b", 0, "flag", "flag"),
                    // a section OpenMarch knows that holds the same kind of thing is kept
                    holds("c", 0, "winds", "baritone"),
                    // one that holds another kind is not
                    holds("d", 0, "rifle", "rifle"),
                    // no instrument: the named section stays
                    holds("e", 0, "battery"),
                ],
            ),
            field,
        );
        expect(plan.marchers.map((m) => m.section)).toEqual([
            "Trumpet",
            "Flag",
            "Euphonium",
            "Rifle",
            "Snare",
        ]);
        // what each holds at the start is now its section's own: no Equipment cue
        expect(plan.cues.filter((c) => c.type === "equipment")).toEqual([]);
    });

    it("takes the first instrument a performer holds, cueing nothing held until then", () => {
        const plan = planDrillImport(
            cast(
                [undefined],
                [holds("a", 0, "none"), holds("a", 4, "flag", "flag")],
            ),
            field,
        );
        expect(plan.marchers[0]!.section).toBe("Flag");
        expect(
            plan.cues
                .filter((c) => c.type === "equipment")
                .map((c) => [c.beat, c.value, c.keys]),
        ).toEqual([
            [1, "builtin:equipment.none", ["a"]],
            [5, "builtin:equipment.flag", ["a"]],
        ]);
    });

    it("cues a switch to another kind of thing, but not to another horn", () => {
        const plan = planDrillImport(
            cast(
                [undefined, undefined],
                [
                    holds("a", 0, "winds", "baritone"),
                    holds("b", 0, "flag", "flag"),
                    holds("a", 4, "winds", "trombone"),
                    holds("b", 4, "rifle", "rifle"),
                ],
            ),
            field,
        );
        expect(plan.marchers.map((m) => m.section)).toEqual([
            "Baritone",
            "Flag",
        ]);
        expect(
            plan.cues
                .filter((c) => c.type === "equipment")
                .map((c) => [c.beat, c.value, c.keys]),
        ).toEqual([[5, "builtin:equipment.rifle", ["b"]]]);
    });

    it("puts a sabre in the hands from count 0: the Rifle section and a sabre cue on beat 1, no notice", () => {
        const plan = planDrillImport(
            cast(
                [undefined, undefined, undefined],
                [
                    holds("a", 0, "sabre", "sabre"),
                    holds("b", 0, "sabre", "sabre"),
                    holds("c", 0, "flag", "flag"),
                ],
            ),
            field,
        );
        // no section carries a sabre: the Rifle section is the nearest guard section
        expect(plan.marchers.map((m) => m.section)).toEqual([
            "Rifle",
            "Rifle",
            "Flag",
        ]);
        expect(
            plan.cues
                .filter((c) => c.type === "equipment")
                .map((c) => [c.beat, c.value, c.keys]),
        ).toEqual([[1, "builtin:equipment.sabre", ["a", "b"]]]);
        // every one is drawn as the drill has it: nothing to say
        expect(plan.notices).toEqual([]);
    });

    it("cues a switch to a sabre and away again on their counts", () => {
        const plan = planDrillImport(
            cast(
                [undefined, undefined],
                [
                    holds("a", 0, "flag", "flag"),
                    holds("b", 0, "rifle", "rifle"),
                    holds("a", 4, "sabre", "sabre"),
                    holds("b", 4, "sabre", "sabre"),
                    holds("a", 6, "flag", "flag"),
                    holds("b", 6, "rifle", "rifle"),
                ],
            ),
            field,
        );
        expect(plan.marchers.map((m) => m.section)).toEqual(["Flag", "Rifle"]);
        expect(
            plan.cues
                .filter((c) => c.type === "equipment")
                .map((c) => [c.beat, c.value, c.keys]),
        ).toEqual([
            [5, "builtin:equipment.sabre", ["a", "b"]],
            [7, "builtin:equipment.flag", ["a"]],
            [7, "builtin:equipment.rifle", ["b"]],
        ]);
        // every one is drawn as the drill has it: nothing to say
        expect(plan.notices).toEqual([]);
    });

    it("gives batons and piccolos their sections, and names equipment no cue carries in the notice", () => {
        const piece = (
            performerId: string,
            count: number,
            source: string,
            instrument?: "baton" | "drum major baton" | "piccolo",
        ) => ({
            kind: "equipment" as const,
            performerId,
            count,
            ...(instrument === "piccolo" ? { carry: "winds" as const } : {}),
            ...(instrument ? { instrument } : {}),
            source,
        });
        const plan = planDrillImport(
            cast(
                [undefined, "Color Guard", undefined, "Color Guard", undefined],
                [
                    piece("a", 0, "5:5014", "baton"),
                    piece("b", 0, "5:7002", "drum major baton"),
                    piece("c", 0, "2:2001", "piccolo"),
                    // an air blade has no section: the named one stays
                    piece("d", 0, "5:6002"),
                    piece("e", 4, "5:9999"),
                ],
            ),
            field,
        );
        expect(plan.marchers.map((m) => m.section)).toEqual([
            "Twirler",
            "Drum Major",
            "Piccolo",
            "Color Guard",
            "Other",
        ]);
        // nothing cues a baton or an air blade: each is named once, an unknown id by its number
        expect(
            plan.notices
                .filter((n) => n.kind === "equipment")
                .map((n) => [n.label, n.amount]),
        ).toEqual([
            ["baton", 1],
            ["drum major baton", 1],
            ["air blade", 1],
            ["5:9999", 1],
        ]);
    });

    it("colors the instrument's section", () => {
        const show = cast(
            [undefined, undefined],
            [
                holds("a", 0, "winds", "trumpet"),
                holds("b", 0, "winds", "trumpet"),
            ],
        );
        show.performers = show.performers.map((p) => ({
            ...p,
            color: "rgb(255, 0, 0)",
        }));
        expect([...planDrillImport(show, field).sectionColors]).toEqual([
            ["Trumpet", "rgba(255, 0, 0, 1)"],
        ]);
    });
});

describe("planDrillImport props standing on props", () => {
    // Source units are 10 ft (see oneSpot)
    const field = {
        centerFront: [1000, 500] as [number, number],
        pixelsPerStep: 10,
        stepSizeInches: 22.5,
    };
    /** A prop `w` × `d` × `h` units, at (x, y) on the only set */
    const prop = (
        id: string,
        [w, d, h]: [number, number, number],
        extra: Partial<DrillShow["props"][number]> = {},
    ) => ({
        id,
        label: id.toUpperCase(),
        drill_prefix: "P",
        drill_order: 1,
        propSize: { width: w, depth: d, height: h },
        propSizeSource: "file" as const,
        ...extra,
    });
    const showOf = (
        props: DrillShow["props"],
        at: Record<string, { x: number; y: number }>,
    ): DrillShow => {
        const base = oneSpot(0, 0);
        return {
            ...base,
            props,
            sets: [
                {
                    ...base.sets[0]!,
                    coordinates: { ...base.sets[0]!.coordinates, ...at },
                },
            ],
        };
    };
    const surfaces = (show: DrillShow) =>
        Object.fromEntries(
            planDrillImport(show, field).items.map((i) => [
                i.key,
                i.surfaceType,
            ]),
        );

    // A 3 ft high deck 20 ft by 10 ft, and a 5 ft drum set, 4 ft square
    const deck = prop("deck", [2, 1, 0.3]);
    const drums = prop("drums", [0.4, 0.4, 0.5], { propModel: 12214 });

    it("makes a larger, lower prop a Platform when another's center is on it", () => {
        expect(
            surfaces(
                showOf([deck, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0.9, y: 4.4 },
                }),
            ),
        ).toEqual({ deck: "platform", drums: "obstacle" });
    });

    it("leaves both Obstacles when the center is off the footprint", () => {
        expect(
            surfaces(
                showOf([deck, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 1.1, y: 4 },
                }),
            ),
        ).toEqual({ deck: "obstacle", drums: "obstacle" });
    });

    it("reads the footprint as the prop is turned", () => {
        // Turned a quarter, the deck runs front to back: 10 ft across, 20 ft deep
        const turned = { ...deck, propAngle: 90 };
        expect(
            surfaces(
                showOf([turned, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0, y: 4.9 },
                }),
            ),
        ).toEqual({ deck: "platform", drums: "obstacle" });
        expect(
            surfaces(
                showOf([turned, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0.9, y: 4 },
                }),
            ),
        ).toEqual({ deck: "obstacle", drums: "obstacle" });
    });

    it("reads a round prop's footprint as a circle", () => {
        // A 20 ft round riser (shape 12006 is a cylinder): its square's corner is off it
        const riser = prop("deck", [2, 2, 0.3], { propModel: 12006 });
        expect(
            surfaces(
                showOf([riser, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0.9, y: 4.9 },
                }),
            ),
        ).toEqual({ deck: "obstacle", drums: "obstacle" });
        expect(
            surfaces(
                showOf([riser, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0.6, y: 4.6 },
                }),
            ),
        ).toEqual({ deck: "platform", drums: "obstacle" });
    });

    it("needs the prop beneath to be both larger and lower", () => {
        // 9 ft, taller than any stage and than what stands in it: a wall around it, not a deck
        const tall = prop("deck", [2, 1, 0.9]);
        expect(
            surfaces(
                showOf([tall, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0, y: 4 },
                }),
            ),
        ).toEqual({ deck: "obstacle", drums: "obstacle" });
        // Smaller than what stands on it
        const small = prop("deck", [0.3, 0.3, 0.3]);
        expect(
            surfaces(
                showOf([small, drums], {
                    deck: { x: 0, y: 4 },
                    drums: { x: 0, y: 4 },
                }),
            ),
        ).toEqual({ deck: "obstacle", drums: "obstacle" });
    });

    it("stands a crate on a stage taller than the crate", () => {
        // 2 ft on a 4 ft stage: left on the ground it would be drawn inside it
        const stage = prop("deck", [0.8, 0.8, 0.4]);
        const crate = prop("crate", [0.2, 0.2, 0.2]);
        const at = { deck: { x: 0, y: 4 }, crate: { x: 0, y: 4 } };
        expect(surfaces(showOf([stage, crate], at))).toEqual({
            deck: "platform",
            crate: "obstacle",
        });
    });

    it.each([
        ["a whole front ensemble", 12221],
        ["a marimba", 12204],
        ["a tunnel", 12407],
        ["an arch", 12403],
        ["a room", 12405],
        ["a ramp", 12404],
    ])("never puts a prop on top of %s", (_, propModel) => {
        const around = prop("deck", [2, 1, 0.3], { propModel });
        const at = { deck: { x: 0, y: 4 }, drums: { x: 0, y: 4 } };
        expect(surfaces(showOf([around, drums], at)).deck).toBe("obstacle");
    });

    it("makes a low box a Platform, but not a low ramp or stairs, which slope", () => {
        const low = (propModel: number) =>
            surfaces(
                showOf([prop("low", [0.4, 0.6, 0.15], { propModel })], {
                    low: { x: 0, y: 4 },
                }),
            ).low;
        expect(low(12001)).toBe("platform");
        expect(low(12404)).toBe("obstacle");
        expect(low(12409)).toBe("obstacle");
    });

    it("says how many props turn later, and which shapes got no model", () => {
        const at = { a: { x: 0, y: 4 }, b: { x: 3, y: 4 }, c: { x: 6, y: 4 } };
        const show = showOf(
            [
                prop("a", [0.3, 0.3, 0.3], {
                    propModel: 12001,
                    propTurnsLater: true,
                }),
                prop("b", [0.3, 0.3, 0.3], { propModel: 12404 }),
                prop("c", [0.3, 0.3, 0.3], { propModel: 12008 }),
            ],
            at,
        );
        const planned = planDrillImport(show, field);
        const turn = {
            kind: "propTurnNotApplied",
            page: "",
            label: "props",
            amount: 1,
        };
        expect(planned.notices).toContainEqual(turn);
        const kinds = (models: Map<string, string>) =>
            withPropModels(planned, show, models).notices.filter(
                (n) => n.kind === "shapeNotMade",
            );
        const missing = (amount: number) => [
            { kind: "shapeNotMade", page: "", label: "props", amount },
        ];
        expect(kinds(new Map())).toEqual(missing(2));
        expect(kinds(new Map([["b", "library:x"]]))).toEqual(missing(1));
        expect(
            kinds(
                new Map([
                    ["b", "library:x"],
                    ["c", "library:y"],
                ]),
            ),
        ).toEqual([]);
    });

    it("neither stands a Floor prop on anything nor stands anything on one", () => {
        const tarp = prop("tarp", [3, 3, 0]);
        expect(
            surfaces(
                showOf([tarp, drums, deck], {
                    tarp: { x: 0, y: 4 },
                    drums: { x: 0, y: 4 },
                    deck: { x: 5, y: 4 },
                }),
            ),
        ).toEqual({ tarp: "floor", drums: "obstacle", deck: "obstacle" });
        const mat = prop("mat", [0.2, 0.2, 0]);
        expect(
            surfaces(
                showOf([deck, mat], {
                    deck: { x: 0, y: 4 },
                    mat: { x: 0, y: 4 },
                }),
            ),
        ).toEqual({ deck: "obstacle", mat: "floor" });
    });
});
