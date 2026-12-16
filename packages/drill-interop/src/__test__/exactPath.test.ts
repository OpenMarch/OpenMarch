import { describe, expect, it } from "vitest";
import {
    checkExactPath,
    exactPointAt,
    TICKS_PER_BEAT,
} from "@openmarch/schema";
import { drillPathToExactPath, type XY } from "../motion/exactPath";
import type { DrillPath, DrillPoint } from "../types";

const id = (p: DrillPoint): XY => [p.x, p.y];

/** From (0,0) to (4,0) along a half circle, over the whole move. */
const path: DrillPath = {
    from: { x: 0, y: 0 },
    segments: [{ kind: "arc", to: { x: 4, y: 0 }, bend: 0.5, at: 1 }],
};

describe("drillPathToExactPath", () => {
    it("an arc segment becomes an arc shape with the same bend", () => {
        const exact = drillPathToExactPath(path, 8, id)!;
        expect(exact.shapes).toEqual([{ kind: "arc", to: [4, 0], bend: 0.5 }]);
        expect(checkExactPath(exact)).toEqual([]);
    });

    it("flipping y negates the bend", () => {
        const exact = drillPathToExactPath(path, 8, (p) => [p.x, -p.y], true)!;
        expect(exact.shapes[0]).toMatchObject({ bend: -0.5 });
    });

    it("an arc plays through the same apex with y flipped as without", () => {
        const plain = drillPathToExactPath(path, 8, id)!;
        const flipped = drillPathToExactPath(
            path,
            8,
            (p) => [p.x, -p.y],
            true,
        )!;
        const mid = 4 * TICKS_PER_BEAT;
        const a = exactPointAt(plain, mid);
        const b = exactPointAt(flipped, mid);
        expect(b[0]).toBeCloseTo(a[0], 9);
        expect(b[1]).toBeCloseTo(-a[1], 9);
        // bend 1/2 on a chord along +x: the apex is 2 units off the chord, at (2, 2)
        expect(a[0]).toBeCloseTo(2, 9);
        expect(Math.abs(a[1])).toBeCloseTo(2, 9);
    });

    it("a segment that goes nowhere is a hold: a key with no shape", () => {
        const hold: DrillPath = {
            from: { x: 0, y: 0 },
            segments: [
                { kind: "line", to: { x: 0, y: 0 }, at: 0.5 },
                { kind: "line", to: { x: 4, y: 0 }, at: 1 },
            ],
        };
        const exact = drillPathToExactPath(hold, 8, id)!;
        expect(exact.shapes).toHaveLength(1);
        expect(exact.keys).toEqual([
            { tick: 0, u: 0 },
            { tick: 1920, u: 0 },
            { tick: 3840, u: 1 },
        ]);
        expect(checkExactPath(exact)).toEqual([]);
    });

    it("keeps a pause partway through a move, which a route can't", () => {
        // Over 8 counts: walk 1 unit by count 2, stand until count 4, walk 2 more by count 8
        const paused: DrillPath = {
            from: { x: 0, y: 0 },
            segments: [
                { kind: "line", to: { x: 1, y: 0 }, at: 0.25 },
                { kind: "line", to: { x: 1, y: 0 }, at: 0.5 },
                { kind: "line", to: { x: 3, y: 0 }, at: 1 },
            ],
        };
        const exact = drillPathToExactPath(paused, 8, id)!;
        expect(checkExactPath(exact)).toEqual([]);
        const at = (count: number) =>
            exactPointAt(exact, count * TICKS_PER_BEAT);
        expect(at(1)[0]).toBeCloseTo(0.5, 9);
        expect(at(2)[0]).toBeCloseTo(1, 9);
        expect(at(3)[0]).toBeCloseTo(1, 9);
        expect(at(4)[0]).toBeCloseTo(1, 9);
        expect(at(6)[0]).toBeCloseTo(2, 9);
        expect(at(8)[0]).toBeCloseTo(3, 9);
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
        expect(drillPathToExactPath(still, 8, id)).toBeNull();
    });
});
