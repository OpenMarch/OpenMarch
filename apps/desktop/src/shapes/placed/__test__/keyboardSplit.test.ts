// @vitest-environment node
import { describe, expect, it } from "vitest";
import { boxShape } from "../../box/boxShape";
import type { BoxParams } from "../../box/boxGeometry";
import { circleShape } from "../../circle/circleShape";
import type { CircleParams } from "../../circle/circleGeometry";
import {
    DEFAULT_ODD_GAP,
    filesDistribution,
    spreadDistribution,
} from "../../distribute/distribution";
import { lineShape } from "../../line/lineShape";
import type { LineParams } from "../../line/lineGeometry";
import type { ShapeKind, XY } from "../../types";
import { firstStop, movedFarEnd, nextStop, splitStops } from "../keyboardSplit";
import { boxesAt, type PlacedBox } from "../placedBox";
import { shapeSplitRefusal } from "../splitShape";

/**
 * Shape: Split… from the keyboard (#1358): one stop per cut, in order, starting in the middle;
 * the arrows go round; on a circle, Shift and the arrows move the far end.
 */

const CTX = { stepPx: 10, snapPoint: (p: XY) => p };
const ENV = { stepPx: 10, hitRadius: 3, stemUnit: 10 };

function placed<P>(kind: ShapeKind<P>, params: P, n: number): PlacedBox<P> {
    const spots = kind.generate(params, n, CTX);
    const members = spots.map((s, slot) => ({
        marcherId: slot + 1,
        slot,
        x: s.x,
        y: s.y,
    }));
    const at = new Map(members.map((m) => [m.marcherId, m]));
    const [box] = boxesAt({
        recipes: [
            {
                id: 1,
                timelineId: 3,
                kind: kind.id,
                kindVersion: kind.version,
                params: { ...params, spots: n },
                orderMode: "nearest",
                reverse: false,
                members,
            },
        ],
        endBeatOf: () => 0,
        beat: 0,
        positionOf: (id) => at.get(id),
    });
    return box as PlacedBox<P>;
}

const LINE: LineParams = {
    points: [
        { x: 0, y: 0, tension: 0 },
        { x: 100, y: 0, tension: 0 },
    ],
    spacing: { mode: "fit" },
};
const BOX: BoxParams = {
    center: { x: 100, y: 100 },
    rotation: 0,
    files: 4,
    across: 20,
    deep: 20,
    distribution: filesDistribution(4),
};
const CIRCLE: CircleParams = {
    center: { x: 100, y: 100 },
    interval: 20,
    rotation: 0,
    distribution: { mode: "outline", oddGap: DEFAULT_ODD_GAP },
};

describe("Split… from the keyboard", () => {
    it("stops once at each gap of a line, in order, starting in the middle", () => {
        const stops = splitStops(placed(lineShape, LINE, 5), ENV);
        expect(stops.map((s) => s.check.cut)).toEqual(
            [1, 2, 3, 4].map((k) => ({ kind: "line", k })),
        );
        expect(firstStop(stops)).toBe(1);
        expect(nextStop(stops, 3, 1)).toBe(0);
        expect(nextStop(stops, 0, -1)).toBe(3);
    });

    it("stops once at each cut of a box: between files across, then between ranks", () => {
        const stops = splitStops(placed(boxShape, BOX, 12), ENV);
        const cuts = stops.map((s) => s.check.cut);
        expect(cuts).toHaveLength(3 + 2);
        expect(
            cuts.slice(0, 3).every((c) => c.kind === "box" && c.way === "x"),
        ).toBe(true);
        expect(
            cuts.slice(3).every((c) => c.kind === "box" && c.way === "y"),
        ).toBe(true);
        // Each cut once, whichever edge its marks are off
        expect(new Set(cuts.map((c) => JSON.stringify(c))).size).toBe(5);
        // It starts on the middle cut across: halves
        const first = stops[firstStop(stops)]!;
        expect(first.check.cut).toMatchObject({ kind: "box", way: "x" });
        expect(first.sides?.map((side) => side.count)).toEqual([6, 6]);
    });

    it("stops at each gap of a circle, and Shift moves the far end round past its start", () => {
        const box = placed(circleShape, CIRCLE, 12);
        const stops = splitStops(box, ENV);
        expect(stops).toHaveLength(12);
        const start = stops[0]!;
        expect(start.sides?.map((s) => s.count)).toEqual([6, 6]);
        let shown = start;
        for (let i = 0; i < 2; i++) shown = movedFarEnd(shown, -1)!;
        expect(shown.check.cut).toMatchObject({ from: 0 });
        expect(shown.sides?.map((s) => s.count).sort((a, b) => a - b)).toEqual([
            4, 8,
        ]);
        expect(shown.at).toEqual(start.at);
        // Round to the gap it starts from, it skips it
        let round = start;
        const seen = new Set<number>();
        for (let i = 0; i < 12; i++) {
            round = movedFarEnd(round, 1)!;
            const cut = round.check.cut;
            if (cut.kind === "ring") {
                expect(cut.to).not.toBe(cut.from);
                seen.add(cut.to);
            }
        }
        expect(seen.size).toBe(11);
        expect(
            movedFarEnd(splitStops(placed(lineShape, LINE, 5), ENV)[0]!, 1),
        ).toBeNull();
    });

    it("has no stops on a single marcher, and says why a shape can't be split at all", () => {
        expect(splitStops(placed(lineShape, LINE, 1), ENV)).toEqual([]);
        expect(shapeSplitRefusal(placed(lineShape, LINE, 5))).toBeNull();
        // A closed line splits round, a filled one can't
        const loop: LineParams = {
            ...LINE,
            closed: true,
            points: [...LINE.points, { x: 50, y: 50, tension: 0 }],
        };
        expect(shapeSplitRefusal(placed(lineShape, loop, 6))).toBeNull();
        expect(splitStops(placed(lineShape, loop, 6), ENV)).toHaveLength(6);
        expect(
            shapeSplitRefusal(
                placed(
                    lineShape,
                    {
                        ...loop,
                        distribution: spreadDistribution(1, 6),
                    },
                    6,
                ),
            ),
        ).toMatch(/filled/);
    });
});
