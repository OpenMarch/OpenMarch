import type { ShapeRecipeMember } from "@/db-functions/shapeRecipes";
import type { LineParams } from "../line/lineGeometry";
import type { XY } from "../types";
import type { BoxPiece } from "./boxSplit";
import { circleRing, isCircleBox } from "./circleSplit";
import { isClosedLineBox, loopRing } from "./loopSplit";
import type { PlacedBox } from "./placedBox";

/**
 * **Split here** on a shape whose marchers go round a loop (#1337, epic #1335): a Circle, or a
 * closed Line or Arc. A straight cut between two of its gaps makes two open pieces, nobody moving.
 * A click on the scissors cuts to the gap opposite, in halves (owner, 2026-12-01: "cut across in
 * halves"; an odd count gives the piece after the cut one marcher fewer); a drag from them round
 * the loop, Split from here… or the keyboard take the far end to any other gap. A piece of one
 * marcher goes loose. Each kind of loop says where its gaps are and makes its own pieces
 * ({@link Ring}); everything else is here. Everything here is pure.
 */

/**
 * A straight cut across a loop between two of its gaps: gap `g` is the one after its `g`-th
 * marcher round it ({@link Ring.order}). The first piece is the marchers after gap `from` up to
 * gap `to`, round the loop's way.
 */
export interface RingCut {
    readonly kind: "ring";
    readonly from: number;
    readonly to: number;
}

/** A piece's own layout: an open line on the spots it was given, and which of its spots each is */
export interface RingPieceLine {
    readonly line: LineParams;
    /** For each spot given, in order, its spot in the line */
    readonly slots: readonly number[];
    /** Where the line lays each of its spots, for its members */
    readonly laid: readonly XY[];
}

/** A loop of marchers, as a cut sees it: its spots in order round it and where its gaps are */
export interface Ring {
    /** Every spot of the shape, by spot index */
    readonly field: readonly XY[];
    /** Spot indexes in order round the loop */
    readonly order: readonly number[];
    /** Where gap `g` is, on the loop between the two marchers either side of it */
    gapPoint(g: number): XY;
    /** A unit step out of the loop at gap `g` */
    gapOut(g: number): XY;
    /** How far field point `at` is from the loop */
    offLoop(at: XY): number;
    /**
     * The gap field point `at` is in, on or near the loop (a right-click, a tap): within `reach`
     * of a marcher, the gap after them. Null away from it.
     */
    gapAt(at: XY, reach: number): number | null;
    /**
     * The gap a pointer at `at` picks for a cut's far end, from gap `from` (a drag, an armed
     * click): null where it picks none, nearer `from` than any other or too far from the loop
     */
    aimAt(at: XY, from: number, reach: number): number | null;
    /** The open piece through spots `at` (in order round the loop), if one lays out on them */
    piece(at: readonly XY[]): RingPieceLine | null;
}

/** How far past the loop, in reaches, a dragged far end still follows the pointer */
export const FAR_REACHES = 8;

/** Whether `box` goes round a loop: a Circle, or a closed Line or Arc */
export const isRingBox = (box: PlacedBox): boolean =>
    isCircleBox(box) || isClosedLineBox(box);

/** `box`'s loop, where it can be cut (in outline, two marchers or more); null otherwise */
export function ringOf(box: PlacedBox): Ring | null {
    if (isCircleBox(box)) return circleRing(box);
    if (isClosedLineBox(box)) return loopRing(box);
    return null;
}

/** The gap opposite gap `g`: half the marchers round */
const oppositeGap = (n: number, g: number) => (g + Math.floor(n / 2)) % n;

/** The cut in halves from gap `g`, to the gap opposite */
const cutFrom = (n: number, g: number): RingCut => ({
    kind: "ring",
    from: g,
    to: oppositeGap(n, g),
});

/** The same cut whichever end it's named from: an even loop's halves from either end are one */
export const ringCutKey = (cut: RingCut): string =>
    `${Math.min(cut.from, cut.to)}:${Math.max(cut.from, cut.to)}`;

/** One end of a cut across a loop: its gap, the cut drawn across to it, and out from the loop */
export interface RingCutEnd {
    readonly cut: RingCut;
    /** The two spots either side of the gap */
    readonly gap: { readonly from: XY; readonly to: XY };
    /** The cut drawn across the loop, ending here */
    readonly mark: { readonly from: XY; readonly to: XY };
    /** A unit step out from the loop here */
    readonly out: XY;
}

/** The end of `cut` at its gap `from`, the cut drawn across from its other gap */
function endAt(ring: Ring, cut: RingCut): RingCutEnd {
    const n = ring.order.length;
    const g = cut.from;
    return {
        cut,
        gap: {
            from: ring.field[ring.order[g]!]!,
            to: ring.field[ring.order[(g + 1) % n]!]!,
        },
        mark: { from: ring.gapPoint(cut.to), to: ring.gapPoint(g) },
        out: ring.gapOut(g),
    };
}

/** Whether `cut` joins two different gaps of `ring` */
function fits(ring: Ring, cut: RingCut): boolean {
    const n = ring.order.length;
    const ok = (g: number) => Number.isInteger(g) && g >= 0 && g < n;
    return ok(cut.from) && ok(cut.to) && cut.from !== cut.to;
}

/** Every gap of a loop that can be cut, as the end of its cut in halves, round it; none otherwise */
export function ringCutEnds(box: PlacedBox): RingCutEnd[] {
    const ring = ringOf(box);
    if (!ring) return [];
    const n = ring.order.length;
    return ring.order.map((_, g) => endAt(ring, cutFrom(n, g)));
}

/** How far field point `at` is from `box`'s loop; Infinity where it has none to cut */
export function ringDistance(box: PlacedBox, at: XY): number {
    return ringOf(box)?.offLoop(at) ?? Infinity;
}

/** The cut in halves whose end is at the gap field point `at` is in, on or near the loop */
export function ringCutAt(
    box: PlacedBox,
    at: XY,
    reach: number,
): RingCutEnd | null {
    const ring = ringOf(box);
    const g = ring?.gapAt(at, reach);
    if (!ring || g === null || g === undefined) return null;
    return endAt(ring, cutFrom(ring.order.length, g));
}

/**
 * `cut` with its far end at the gap the pointer at `at` picks (a drag from the scissors, #1337).
 * Null where it picks none ({@link Ring.aimAt}): a slip off the scissors, or a drag away, cuts
 * nothing.
 */
export function ringCutToward(
    box: PlacedBox,
    cut: RingCut,
    at: XY,
    reach: number,
): RingCutEnd | null {
    const ring = ringOf(box);
    if (!ring || ring.order.length < 3) return null;
    const to = ring.aimAt(at, cut.from, reach);
    if (to === null || to === cut.from) return null;
    return endAt(ring, { kind: "ring", from: cut.from, to });
}

/** `cut` drawn across `box`, its end at gap `from` (the keyboard's far end, #1358) */
export function ringCutEnd(box: PlacedBox, cut: RingCut): RingCutEnd | null {
    const ring = ringOf(box);
    if (!ring || !fits(ring, cut)) return null;
    return endAt(ring, cut);
}

/** The spot indexes either side of `cut`, each in order round the loop */
function sideIndexes(
    ring: Ring,
    cut: RingCut,
): readonly [readonly number[], readonly number[]] {
    const n = ring.order.length;
    const first = (((cut.to - cut.from) % n) + n) % n;
    const round = (from: number, count: number) =>
        Array.from({ length: count }, (_, k) => ring.order[(from + k) % n]!);
    return [round(cut.from + 1, first), round(cut.to + 1, n - first)];
}

/** The two sides of `cut`: a point in each piece, the first piece's first, for its count's label */
export function ringCutSides(box: PlacedBox, cut: RingCut): readonly [XY, XY] {
    const ring = ringOf(box);
    if (!ring || !fits(ring, cut))
        return [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
        ];
    const middle = (indexes: readonly number[]): XY => {
        const sum = indexes.reduce(
            (acc, i) => ({
                x: acc.x + ring.field[i]!.x,
                y: acc.y + ring.field[i]!.y,
            }),
            { x: 0, y: 0 },
        );
        return { x: sum.x / indexes.length, y: sum.y / indexes.length };
    };
    const [first, second] = sideIndexes(ring, cut);
    return [middle(first), middle(second)];
}

/**
 * The two pieces `cut` makes of `box`: each the open piece its loop lays out through its marchers
 * (an Arc on a circle), its members renumbered along it; a single spot, or a piece no line lays
 * out on, loose. Null where the loop can't be cut or the cut doesn't fit it.
 */
export function ringPieces(
    box: PlacedBox,
    cut: RingCut,
): readonly [BoxPiece, BoxPiece] | null {
    const ring = ringOf(box);
    if (!ring || !fits(ring, cut)) return null;
    const [first, second] = sideIndexes(ring, cut);
    return [piece(box, ring, first), piece(box, ring, second)];
}

/** The piece through spots `indexes` of `box`, or its marchers loose */
function piece(
    box: PlacedBox,
    ring: Ring,
    indexes: readonly number[],
): BoxPiece {
    const membersOn = (slotOf: (spot: number) => number) =>
        box.recipe.members.flatMap((m): ShapeRecipeMember[] => {
            const spot = indexes.indexOf(m.slot);
            return spot < 0 ? [] : [{ ...m, slot: slotOf(spot) }];
        });
    const laid =
        indexes.length >= 2
            ? ring.piece(indexes.map((i) => ring.field[i]!))
            : null;
    if (!laid)
        return {
            params: null,
            loose: true,
            spots: indexes.length,
            members: membersOn((spot) => spot),
        };
    return {
        params: null,
        line: laid.line,
        spots: indexes.length,
        members: membersOn((spot) => laid.slots[spot]!).map((m) => ({
            ...m,
            x: laid.laid[m.slot]!.x,
            y: laid.laid[m.slot]!.y,
        })),
    };
}
