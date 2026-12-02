// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isArcParams, withEnds } from "../../arc/arcGeometry";
import { arcShape } from "../../arc/arcShape";
import { lineSpots, type LineParams } from "../../line/lineGeometry";
import { lineShape } from "../../line/lineShape";
import type { XY } from "../../types";
import {
    boxesAt,
    UNGROUPED_KIND,
    type PlacedBox,
    type PlacedRecipe,
} from "../placedBox";
import { ringCutEnds, ringPieces, type RingCut } from "../ringSplit";
import {
    scissorsAt,
    splitCheck,
    splitMarks,
    splitPlacement,
} from "../splitShape";

/**
 * Split here on a closed Line or Arc (#1337): a cut straight across between any two gaps makes two
 * open pieces along the loop, nobody moving on straight stretches, corners and arcs, and very
 * little on a curve; a piece of one marcher goes loose.
 */

const ENV = { stepPx: 10, hitRadius: 3, stemUnit: 10 };

function placed(
    kind: { id: string; version: number },
    params: LineParams,
    n: number,
): PlacedBox<LineParams> {
    const spots = lineSpots(params, n);
    const recipe: PlacedRecipe = {
        id: 1,
        timelineId: 3,
        kind: kind.id,
        kindVersion: kind.version,
        params: { ...params, spots: n },
        orderMode: "nearest",
        reverse: false,
        members: spots.map((s, slot) => ({
            marcherId: slot + 1,
            slot,
            x: s.x,
            y: s.y,
        })),
    };
    const at = new Map(recipe.members.map((m) => [m.marcherId, m]));
    const [box] = boxesAt({
        recipes: [recipe],
        endBeatOf: () => 0,
        beat: 0,
        positionOf: (id) => at.get(id),
    });
    return box as PlacedBox<LineParams>;
}

const corner = (x: number, y: number) => ({ x, y, tension: 0 });
const closed = (
    points: LineParams["points"],
    over: Partial<LineParams> = {},
): LineParams => ({
    points,
    spacing: { mode: "fit" },
    closed: true,
    ...over,
});

const TRIANGLE = closed([corner(0, 0), corner(120, 0), corner(60, 90)]);
const SQUARE = closed([
    corner(0, 0),
    corner(100, 0),
    corner(100, 100),
    corner(0, 100),
]);
const SQUARE_ROUND = { ...SQUARE, corners: false };
const PENTAGON = closed(
    Array.from({ length: 5 }, (_, i) =>
        corner(
            100 + 60 * Math.cos((2 * Math.PI * i) / 5),
            100 + 60 * Math.sin((2 * Math.PI * i) / 5),
        ),
    ),
);
const ARC: LineParams = {
    points: [
        { x: 0, y: 0, tension: 0, bend: 140 },
        { x: 100, y: 0, tension: 0 },
    ],
    spacing: { mode: "fit" },
};
/** An Arc on an ellipse, half as deep as wide and turned */
const ELLIPSE: LineParams = {
    points: [
        {
            x: 0,
            y: 0,
            tension: 0,
            bend: 200,
            ellipse: { ratio: 0.5, axis: 20 },
        },
        { x: 100, y: 0, tension: 0 },
    ],
    spacing: { mode: "fit" },
};
const BLOB = closed([
    { x: 0, y: 0, tension: 1 },
    { x: 100, y: -10, tension: 1 },
    { x: 120, y: 80, tension: 1 },
    { x: 10, y: 90, tension: 1 },
]);

/** The pieces `cut` saves, each marcher on its own spot of its piece within `within` of where it stood */
function expectSplit(box: PlacedBox<LineParams>, cut: RingCut, within: number) {
    const split = splitPlacement(box, cut);
    expect(split).not.toBeNull();
    const pieces = [split!.first, ...split!.alongside];
    const was = new Map(box.recipe.members.map((m) => [m.marcherId, m]));
    const seen = new Set<number>();
    let worst = 0;
    for (const piece of pieces) {
        if (piece.recipe.kind === UNGROUPED_KIND) {
            // Only a single marcher goes loose
            expect(piece.members.length).toBeLessThanOrEqual(1);
            piece.members.forEach((m) => seen.add(m.marcherId));
            continue;
        }
        const { spots, ...params } = piece.recipe.params as LineParams & {
            spots: number;
        };
        expect(piece.recipe.kind).toBe(
            isArcParams(params) ? arcShape.id : lineShape.id,
        );
        expect(params.closed).toBeUndefined();
        const laid = lineSpots(params, spots);
        expect(piece.members).toHaveLength(spots);
        for (const m of piece.members) {
            const w = was.get(m.marcherId)!;
            // On its spot of the piece, and near where it stood
            expect(
                Math.hypot(laid[m.slot]!.x - m.x, laid[m.slot]!.y - m.y),
            ).toBeLessThan(1e-6);
            worst = Math.max(worst, Math.hypot(m.x - w.x, m.y - w.y));
            seen.add(m.marcherId);
        }
    }
    expect(seen.size).toBe(box.spots);
    expect(worst).toBeLessThanOrEqual(within);
}

/** Every pair of gaps of `box` */
function everyCut(box: PlacedBox<LineParams>): RingCut[] {
    const n = box.spots;
    const cuts: RingCut[] = [];
    for (let from = 0; from < n; from++)
        for (let to = 0; to < n; to++)
            if (to !== from) cuts.push({ kind: "ring", from, to });
    return cuts;
}

describe("splitting a closed line straight across", () => {
    it("marks every gap round it, a little way out of it", () => {
        const box = placed(lineShape, SQUARE, 8);
        const marks = splitMarks(box, ENV);
        expect(marks).toHaveLength(8);
        for (const mark of marks) {
            // Out of the square: further from its middle than the gap is
            const d = (p: XY) => Math.hypot(p.x - 50, p.y - 50);
            expect(d(mark.at)).toBeGreaterThan(d(mark.base));
        }
        expect(ringCutEnds(box)[0]!.cut).toMatchObject({ from: 0, to: 4 });
    });

    it("shows the scissors for a tap on the loop in a gap, not one inside it", () => {
        // Three marchers round a square: long gaps, bowing round its corners
        const box = placed(lineShape, SQUARE, 3);
        const onLoop = { x: 100, y: 40 };
        expect(scissorsAt(box, onLoop, ENV)).not.toBeNull();
        for (const off of [
            { x: 60, y: 40 },
            { x: 50, y: 50 },
            { x: 100 - 2 * ENV.hitRadius, y: 40 },
        ])
            expect(scissorsAt(box, off, ENV)).toBeNull();
        // A right-click deep inside is in no gap; a little way outside, it is
        expect(splitCheck(box, { x: 50, y: 50 }, ENV.hitRadius)?.ok).not.toBe(
            true,
        );
        expect(splitCheck(box, { x: 110, y: 40 }, ENV.hitRadius)?.ok).toBe(
            true,
        );
    });

    for (const [name, shape] of [
        ["triangle", TRIANGLE],
        ["square", SQUARE],
        ["square, intervals round its corners", SQUARE_ROUND],
        ["pentagon", PENTAGON],
    ] as const)
        it(`splits a ${name} between any two gaps, nobody moving`, () => {
            for (const n of [5, 6, 8, 9, 12, 13]) {
                const box = placed(lineShape, shape, n);
                for (const cut of everyCut(box)) expectSplit(box, cut, 0.01);
            }
        });

    it("splits an Arc closed by its chord, or round to a whole circle, nobody moving", () => {
        for (const ends of ["chord", "circle"] as const)
            for (const n of [4, 7, 10]) {
                const box = placed(arcShape, withEnds(ARC, ends), n);
                for (const cut of everyCut(box)) expectSplit(box, cut, 0.01);
            }
        // Round a whole circle, each piece is an Arc
        const box = placed(arcShape, withEnds(ARC, "circle"), 10);
        const pieces = ringPieces(box, { kind: "ring", from: 0, to: 5 })!;
        for (const piece of pieces) expect(isArcParams(piece.line!)).toBe(true);
    });

    it("splits an Arc on an ellipse, closed by its chord or round to the whole ellipse, nobody moving", () => {
        for (const ends of ["chord", "circle"] as const)
            for (const n of [3, 4, 5, 7, 10]) {
                const box = placed(arcShape, withEnds(ELLIPSE, ends), n);
                for (const cut of everyCut(box)) expectSplit(box, cut, 0.01);
            }
        // Round the whole ellipse, each piece of more than one is an Arc on it
        const box = placed(arcShape, withEnds(ELLIPSE, "circle"), 7);
        for (const cut of everyCut(box))
            for (const piece of ringPieces(box, cut)!)
                if (piece.spots > 1) {
                    expect(piece.loose).toBeFalsy();
                    expect(isArcParams(piece.line!)).toBe(true);
                }
    });

    it("splits a closed curve, nobody moving: each piece's curve through its marchers", () => {
        for (const n of [6, 9])
            for (const cut of everyCut(placed(lineShape, BLOB, n)))
                expectSplit(placed(lineShape, BLOB, n), cut, 0.01);
    });
});
