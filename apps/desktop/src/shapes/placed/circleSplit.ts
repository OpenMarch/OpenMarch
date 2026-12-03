import {
    circleDistribution,
    circleSpots,
    type CircleParams,
} from "../circle/circleGeometry";
import { circleTool } from "../circle/circleTool";
import { lineSpots, type LineParams } from "../line/lineGeometry";
import type { XY } from "../types";
import type { PlacedBox } from "./placedBox";
import { FAR_REACHES, type Ring, type RingPieceLine } from "./ringSplit";

/**
 * A placed Circle as a loop to cut (#1337, `ringSplit.ts`): its marchers round it by angle, its
 * gaps halfway between them on the circle, and each piece the Arc through its marchers. Only a
 * circle in Outline is cut: a Spread circle's pieces would be no shape. Everything here is pure.
 */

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

/** Placed circle `box` as a loop to cut, its marchers round it from the smallest angle; null where it can't be cut */
export function circleRing(box: PlacedBox<CircleParams>): Ring | null {
    if (!isCuttableCircle(box)) return null;
    const field = circleSpots(box.params, box.spots);
    const center = box.params.center;
    const angleOf = (p: XY) => Math.atan2(p.y - center.y, p.x - center.x);
    const sorted = field
        .map((p, i) => ({ i, a: angleOf(p) }))
        .sort((a, b) => a.a - b.a || a.i - b.i);
    const order = sorted.map((o) => o.i);
    const angles = sorted.map((o) => o.a);
    const n = order.length;
    const r =
        field.reduce(
            (sum, p) => sum + Math.hypot(p.x - center.x, p.y - center.y),
            0,
        ) / Math.max(1, n);
    /** Gap `g`'s angle: halfway between the marcher before it and the one after */
    const gapAngle = (g: number) => {
        const a = angles[g]!;
        const b = g + 1 < n ? angles[g + 1]! : angles[0]! + TAU;
        return (a + b) / 2;
    };
    const onCircle = (angle: number): XY => ({
        x: center.x + r * Math.cos(angle),
        y: center.y + r * Math.sin(angle),
    });
    const gapLength = 2 * r * Math.sin(Math.PI / n);
    return {
        field,
        order,
        gapPoint: (g) => onCircle(gapAngle(g)),
        gapOut: (g) => ({ x: Math.cos(gapAngle(g)), y: Math.sin(gapAngle(g)) }),
        offLoop: (at) =>
            Math.abs(Math.hypot(at.x - center.x, at.y - center.y) - r),
        gapAt(at, reach) {
            // In its outer half, no further out than a reach past the ring and half a gap
            const d = Math.hypot(at.x - center.x, at.y - center.y);
            if (d < r / 2 || d > r + reach + gapLength / 2) return null;
            let angle = angleOf(at);
            if (angle < angles[0]!) angle += TAU;
            // The gap after the last marcher at or before the angle
            let g = n - 1;
            for (let k = 0; k < n; k++) {
                if (angles[k]! <= angle) g = k;
                else break;
            }
            return g;
        },
        aimAt(at, from, reach) {
            const d = Math.hypot(at.x - center.x, at.y - center.y);
            if (d < r / 2 || d > r + FAR_REACHES * reach) return null;
            const angle = angleOf(at);
            const apart = (g: number) => {
                const a = (((gapAngle(g) - angle) % TAU) + TAU) % TAU;
                return Math.min(a, TAU - a);
            };
            let best = 0;
            for (let g = 1; g < n; g++) if (apart(g) < apart(best)) best = g;
            return best === from ? null : best;
        },
        piece: (at) => arcThrough(at, angleOf),
    };
}

/**
 * The Arc from the first of `at` round to the last, turning the way the circle's angles grow, its
 * marchers fitted along it, if it lands on every one of their spots (a circle's marchers are
 * evenly round it)
 */
function arcThrough(
    at: readonly XY[],
    angleOf: (p: XY) => number,
): RingPieceLine | null {
    const sweep =
        ((((angleOf(at.at(-1)!) - angleOf(at[0]!)) % TAU) + TAU) % TAU) *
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
        if (slots.length === at.length) return { line, slots, laid };
    }
    return null;
}
