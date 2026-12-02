import { describe, expect, it } from "vitest";
import type { DrillShow } from "@openmarch/drill-interop";
import { nextSubsetName, planDrillImport } from "../planDrillImport";
import { UNIT_CANVAS } from "./fixtures";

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
    field: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
    grid: {
        border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
        stepsPerUnitX: 120 / 22.5,
        stepsPerUnitY: 120 / 22.5,
        sidelinesY: [-8, 8],
        hashesY: [],
        yardLinesX: [],
        measurementSystem: "imperial",
    },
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
                        l: line([
                            [2, 0],
                            [3, 0],
                            [4, 2],
                        ]),
                    },
                    followTheLeader: [
                        {
                            performerIds: ["t", "l"],
                            trail: [
                                { x: 1, y: 0 },
                                { x: 2, y: 0 },
                                { x: 3, y: 0 },
                                { x: 3.8, y: 0.6, smooth: true },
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
        expect(plan.routes.map((r) => r.pageIndex)).toEqual([1]);
        expect(plan.exactPaths.map((e) => e.pageIndex)).toEqual([1]);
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
