import { describe, expect, it } from "vitest";
import { checkExactPath, exactPointAt, TICKS_PER_BEAT } from "@openmarch/core";
import type { DrillPath } from "@openmarch/drill-interop";
import { drillPathToExact } from "../drillExactPath";

/** 1 source unit = 10 canvas px, y flipped (the canvas grows toward the front) */
const toCanvas = (p: { x: number; y: number }): [number, number] => [
    p.x * 10,
    -p.y * 10,
];

describe("drillPathToExact (ADR 0018)", () => {
    it("keeps a pause partway through a move, which a route can't", () => {
        // over 8 counts: walk 1 unit by count 2, stand until count 4, walk 2 more by count 8
        const path: DrillPath = {
            from: { x: 0, y: 0 },
            segments: [
                { kind: "line", to: { x: 1, y: 0 }, at: 0.25 },
                { kind: "line", to: { x: 1, y: 0 }, at: 0.5 },
                { kind: "line", to: { x: 3, y: 0 }, at: 1 },
            ],
        };
        const exact = drillPathToExact(path, 8, toCanvas)!;
        expect(checkExactPath(exact)).toEqual([]);
        const at = (count: number) =>
            exactPointAt(exact, count * TICKS_PER_BEAT);
        expect(at(1)[0]).toBeCloseTo(5, 9);
        expect(at(2)[0]).toBeCloseTo(10, 9);
        expect(at(3)[0]).toBeCloseTo(10, 9);
        expect(at(4)[0]).toBeCloseTo(10, 9);
        expect(at(6)[0]).toBeCloseTo(20, 9);
        expect(at(8)[0]).toBeCloseTo(30, 9);
    });

    it("keeps a curve as a cubic, reaching each segment's end at its count", () => {
        const path: DrillPath = {
            from: { x: 0, y: 0 },
            segments: [
                { kind: "line", to: { x: 1, y: 0 }, at: 0.5 },
                {
                    kind: "cubic",
                    c1: { x: 2, y: 0 },
                    c2: { x: 2, y: 1 },
                    to: { x: 2, y: 2 },
                    at: 1,
                },
            ],
        };
        const exact = drillPathToExact(path, 6, toCanvas)!;
        expect(checkExactPath(exact)).toEqual([]);
        expect(exact.shapes.map((s) => s.kind)).toEqual(["points", "cubic"]);
        const at = (count: number) =>
            exactPointAt(exact, count * TICKS_PER_BEAT);
        expect(at(3)[0]).toBeCloseTo(10, 9);
        expect(at(6)[0]).toBeCloseTo(20, 9);
        expect(at(6)[1]).toBeCloseTo(-20, 9);
    });

    it("has no exact path for a walk that goes nowhere (EP-6)", () => {
        const still: DrillPath = {
            from: { x: 1, y: 1 },
            segments: [
                { kind: "line", to: { x: 1, y: 1 }, at: 0.5 },
                {
                    kind: "cubic",
                    c1: { x: 1, y: 1 },
                    c2: { x: 1, y: 1 },
                    to: { x: 1, y: 1 },
                    at: 1,
                },
            ],
        };
        expect(drillPathToExact(still, 8, toCanvas)).toBeNull();
    });
});
