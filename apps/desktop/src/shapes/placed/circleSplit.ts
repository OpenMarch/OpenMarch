import type { ShapeRecipeMember } from "@/db-functions/shapeRecipes";
import {
    circleDistribution,
    circleSpots,
    type CircleParams,
} from "../circle/circleGeometry";
import { circleTool } from "../circle/circleTool";
import { lineSpots, type LineParams } from "../line/lineGeometry";
import type { XY } from "../types";
import type { BoxPiece } from "./boxSplit";
import type { PlacedBox } from "./placedBox";

/**
 * **Split here** on a placed Circle (#1337, epic #1335): a straight cut across the circle between
 * two gaps makes two Arcs, nobody moving. A click on the scissors cuts to the gap opposite, in
 * halves (owner, 2026-12-01: "cut across in halves"; an odd count gives the piece after the cut
 * one marcher fewer); a drag from them round the circle takes the far end to any other gap
 * (owner, 2026-12-01: "drag from scissors"). A piece of one marcher goes loose. Only a circle in
 * Outline splits: a Spread circle's pieces would be no shape. Everything here is pure.
 */

/**
 * A straight cut across a circle between two of its gaps: gap `g` is the one after its `g`-th
 * marcher round it, from the one at the smallest angle on the field. The first piece is the
 * marchers after gap `from` up to gap `to`, round the way the angles grow.
 */
export interface CircleCut {
    readonly kind: "circle";
    readonly from: number;
    readonly to: number;
}

/** How far apart two spots may be and count as the same, in field units (`ON_SPOT`) */
const SAME = 0.01;

const same = (a: XY, b: XY) =>
    Math.abs(a.x - b.x) <= SAME && Math.abs(a.y - b.y) <= SAME;

const TAU = 2 * Math.PI;

/** Whether `box` is a Circle */
export const isCircleBox = (box: PlacedBox): box is PlacedBox<CircleParams> =>
    box.kind === circleTool;

/** Whether placed circle `box` can be cut: in Outline, with two marchers or more */
export const isCuttableCircle = (box: PlacedBox<CircleParams>): boolean =>
    circleDistribution(box.params).mode === "outline" && box.spots >= 2;

/** The circle's marchers round it: their spots, in order of angle, and the circle through them */
interface Ring {
    readonly center: XY;
    readonly r: number;
    /** Every spot of the circle, by spot index */
    readonly field: readonly XY[];
    /** Spot indexes in order round the circle, smallest angle first */
    readonly order: readonly number[];
    /** Each of `order`'s angle, growing */
    readonly angles: readonly number[];
}

function ringOf(box: PlacedBox<CircleParams>): Ring {
    const field = circleSpots(box.params, box.spots);
    const center = box.params.center;
    const angleOf = (p: XY) => Math.atan2(p.y - center.y, p.x - center.x);
    const order = field
        .map((p, i) => ({ i, a: angleOf(p) }))
        .sort((a, b) => a.a - b.a || a.i - b.i);
    const r =
        field.reduce(
            (sum, p) => sum + Math.hypot(p.x - center.x, p.y - center.y),
            0,
        ) / Math.max(1, field.length);
    return {
        center,
        r,
        field,
        order: order.map((o) => o.i),
        angles: order.map((o) => o.a),
    };
}

/** The angle of gap `g`: halfway between the marcher before it and the one after, round the ring */
function gapAngle(ring: Ring, g: number): number {
    const n = ring.angles.length;
    const a = ring.angles[g]!;
    const b = g + 1 < n ? ring.angles[g + 1]! : ring.angles[0]! + TAU;
    return (a + b) / 2;
}

const onRing = (ring: Ring, angle: number, r = ring.r): XY => ({
    x: ring.center.x + r * Math.cos(angle),
    y: ring.center.y + r * Math.sin(angle),
});

/** The gap opposite gap `g`: half the marchers round */
const oppositeGap = (n: number, g: number) => (g + Math.floor(n / 2)) % n;

/** The cut in halves from gap `g`, to the gap opposite */
const cutFrom = (n: number, g: number): CircleCut => ({
    kind: "circle",
    from: g,
    to: oppositeGap(n, g),
});

/** The same cut whichever end it's named from: an even circle's halves from either end are one */
export const circleCutKey = (cut: CircleCut): string =>
    `${Math.min(cut.from, cut.to)}:${Math.max(cut.from, cut.to)}`;

/** One end of a cut across a circle: its gap, the cut drawn across to it, and out from the circle */
export interface CircleCutEnd {
    readonly cut: CircleCut;
    /** The two spots either side of the gap */
    readonly gap: { readonly from: XY; readonly to: XY };
    /** The cut drawn across the circle, ending here */
    readonly mark: { readonly from: XY; readonly to: XY };
    /** A unit step out from the circle here */
    readonly out: XY;
}

/** The end of the cut at gap `g`, the cut drawn across from the gap opposite */
function endAt(ring: Ring, cut: CircleCut): CircleCutEnd {
    const n = ring.order.length;
    const g = cut.from;
    const angle = gapAngle(ring, g);
    const opposite = gapAngle(ring, cut.to);
    return {
        cut,
        gap: {
            from: ring.field[ring.order[g]!]!,
            to: ring.field[ring.order[(g + 1) % n]!]!,
        },
        mark: { from: onRing(ring, opposite), to: onRing(ring, angle) },
        out: { x: Math.cos(angle), y: Math.sin(angle) },
    };
}

/** Every gap of a cuttable circle as the end of its cut, round the circle; none otherwise */
export function circleCutEnds(box: PlacedBox<CircleParams>): CircleCutEnd[] {
    if (!isCuttableCircle(box)) return [];
    const ring = ringOf(box);
    const n = ring.order.length;
    return ring.order.map((_, g) => endAt(ring, cutFrom(n, g)));
}

/**
 * The cut whose end is at the gap field point `at` is in (#1337): round the circle, in its outer
 * half and no further out than a marcher's `reach` past the ring and half a gap. On a marcher,
 * within `reach`, the gap after it round the circle. Null off the ring or on a circle that can't
 * be cut.
 */
export function circleCutAt(
    box: PlacedBox<CircleParams>,
    at: XY,
    reach: number,
): CircleCutEnd | null {
    if (!isCuttableCircle(box)) return null;
    const ring = ringOf(box);
    const n = ring.order.length;
    const d = Math.hypot(at.x - ring.center.x, at.y - ring.center.y);
    const gapLength = 2 * ring.r * Math.sin(Math.PI / n);
    if (d < ring.r / 2 || d > ring.r + reach + gapLength / 2) return null;
    let angle = Math.atan2(at.y - ring.center.y, at.x - ring.center.x);
    if (angle < ring.angles[0]!) angle += TAU;
    // The gap after the last marcher at or before the angle
    let g = n - 1;
    for (let k = 0; k < n; k++) {
        if (ring.angles[k]! <= angle) g = k;
        else break;
    }
    return endAt(ring, cutFrom(n, g));
}

/**
 * `cut` with its far end at the gap nearest field point `at` round the circle (#1337, a drag from
 * the scissors). Null where the pointer picks no other gap: nearer the gap the cut starts from than
 * any other (a slip off the scissors cuts nothing), inside the circle's inner half, or further out
 * than `reach` × {@link FAR_REACHES} past the ring (dragged away, as off a line's scissors). Null
 * too on a circle that can't be cut.
 */
export function circleCutToward(
    box: PlacedBox<CircleParams>,
    cut: CircleCut,
    at: XY,
    reach: number,
): CircleCutEnd | null {
    if (!isCuttableCircle(box)) return null;
    const ring = ringOf(box);
    const n = ring.order.length;
    if (n < 3) return null;
    const d = Math.hypot(at.x - ring.center.x, at.y - ring.center.y);
    if (d < ring.r / 2 || d > ring.r + FAR_REACHES * reach) return null;
    const angle = Math.atan2(at.y - ring.center.y, at.x - ring.center.x);
    const apart = (g: number) => {
        const a = (((gapAngle(ring, g) - angle) % TAU) + TAU) % TAU;
        return Math.min(a, TAU - a);
    };
    let best = 0;
    for (let g = 1; g < n; g++) if (apart(g) < apart(best)) best = g;
    if (best === cut.from) return null;
    return endAt(ring, { kind: "circle", from: cut.from, to: best });
}

/** How far past the ring, in reaches, a dragged far end still follows the pointer */
export const FAR_REACHES = 8;

/**
 * `cut` drawn across placed circle `box`, its end at its gap `from` (the keyboard's far end, #1358).
 * Null where the circle can't be cut or the gaps don't fit it.
 */
export function circleCutEnd(
    box: PlacedBox<CircleParams>,
    cut: CircleCut,
): CircleCutEnd | null {
    if (!isCuttableCircle(box)) return null;
    const ring = ringOf(box);
    const n = ring.order.length;
    const ok = (g: number) => Number.isInteger(g) && g >= 0 && g < n;
    if (!ok(cut.from) || !ok(cut.to) || cut.from === cut.to) return null;
    return endAt(ring, cut);
}

/** The two sides of `cut`: a point in each piece, the first piece's first, for its count's label */
export function circleCutSides(
    box: PlacedBox<CircleParams>,
    cut: CircleCut,
): readonly [XY, XY] {
    const ring = ringOf(box);
    const [first, second] = sideIndexes(ring, cut);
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
    return [middle(first), middle(second)];
}

/** The spot indexes either side of `cut`, each in order round the circle */
function sideIndexes(
    ring: Ring,
    cut: CircleCut,
): readonly [readonly number[], readonly number[]] {
    const n = ring.order.length;
    const first = (((cut.to - cut.from) % n) + n) % n;
    const round = (from: number, count: number) =>
        Array.from({ length: count }, (_, k) => ring.order[(from + k) % n]!);
    return [round(cut.from + 1, first), round(cut.to + 1, n - first)];
}

/**
 * The two pieces `cut` makes of placed circle `box`: each the Arc through its marchers, laid out
 * on the spots they stand on, its members renumbered along it; a single spot loose. Null where
 * the circle can't be cut or the cut doesn't fit it.
 */
export function circlePieces(
    box: PlacedBox<CircleParams>,
    cut: CircleCut,
): readonly [BoxPiece, BoxPiece] | null {
    if (!isCuttableCircle(box)) return null;
    const ring = ringOf(box);
    const n = ring.order.length;
    const gapOk = (g: number) => Number.isInteger(g) && g >= 0 && g < n;
    if (!gapOk(cut.from) || !gapOk(cut.to) || cut.from === cut.to) return null;
    const [first, second] = sideIndexes(ring, cut);
    return [arcPiece(box, ring, first), arcPiece(box, ring, second)];
}

/**
 * The Arc from the first of `indexes` round to the last, turning the way the circle's angles grow,
 * its marchers fitted along it, if it lands on every one of their spots; loose otherwise (a circle
 * whose marchers aren't evenly round it), and always for a single spot
 */
function arcPiece(
    box: PlacedBox<CircleParams>,
    ring: Ring,
    indexes: readonly number[],
): BoxPiece {
    const at = indexes.map((i) => ring.field[i]!);
    const membersOn = (slotOf: (spot: number) => number) =>
        box.recipe.members.flatMap((m): ShapeRecipeMember[] => {
            const spot = indexes.indexOf(m.slot);
            return spot < 0 ? [] : [{ ...m, slot: slotOf(spot) }];
        });
    const loose = (): BoxPiece => ({
        params: null,
        loose: true,
        spots: at.length,
        members: membersOn((spot) => spot),
    });
    if (at.length < 2) return loose();
    const angle = (p: XY) =>
        Math.atan2(p.y - ring.center.y, p.x - ring.center.x);
    const sweep =
        ((((angle(at.at(-1)!) - angle(at[0]!)) % TAU) + TAU) % TAU) *
        (180 / Math.PI);
    const a = at[0]!;
    const b = at.at(-1)!;
    // The sign of a bend is the path's (positive turns toward +y): try both, keep what lands
    for (const bend of [sweep, -sweep]) {
        const line: LineParams = {
            points: [
                { x: a.x, y: a.y, tension: 0, bend },
                { x: b.x, y: b.y, tension: 0 },
            ],
            spacing: { mode: "fit" },
        };
        const laid = lineSpots(line, at.length);
        if (laid.length !== at.length) continue;
        const taken = new Set<number>();
        const slots: number[] = [];
        for (const p of at) {
            const slot = laid.findIndex((l, i) => !taken.has(i) && same(l, p));
            if (slot < 0) break;
            taken.add(slot);
            slots.push(slot);
        }
        if (slots.length !== at.length) continue;
        return {
            params: null,
            line,
            spots: at.length,
            members: membersOn((spot) => slots[spot]!).map((m) => ({
                ...m,
                x: laid[m.slot]!.x,
                y: laid[m.slot]!.y,
            })),
        };
    }
    return loose();
}
