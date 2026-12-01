import type { ToolEnv } from "../tool/toolKind";
import {
    circleCutEnd,
    circleCutSides,
    circlePieces,
    isCircleBox,
} from "./circleSplit";
import { sideOf, splitMarks, type Scissors, type SplitCut } from "./splitShape";
import type { PlacedBox } from "./placedBox";

/**
 * **Shape: Split…** from the keyboard (#1358, owner 2026-12-01: "Split… then arrow keys"): the
 * selected shape's split marks, one stop per cut, stepped through with the arrow keys; on a circle,
 * Shift and the arrows move the cut's far end round. Everything here is pure.
 */

/** One stop per cut, whichever edge its mark is off */
function stopKey(cut: SplitCut): string {
    switch (cut.kind) {
        case "line":
            return `line:${cut.k}`;
        case "box":
            return `box:${cut.way}:${cut.at}`;
        case "circle":
            return `circle:${cut.from}`;
    }
}

/** Where a stop comes in the order the arrows step: along a line, across a box then down it, round a circle */
function stopOrder(cut: SplitCut): readonly number[] {
    switch (cut.kind) {
        case "line":
            return [cut.k];
        case "box":
            return [cut.way === "x" ? 0 : 1, cut.at];
        case "circle":
            return [cut.from];
    }
}

/**
 * The places `box` can be split, as the scissors there: one for each cut, in the order the arrow
 * keys step through them. Empty where the shape can't be split.
 */
export function splitStops(
    box: PlacedBox,
    env: Pick<ToolEnv, "stepPx" | "hitRadius" | "stemUnit">,
): Scissors[] {
    const seen = new Set<string>();
    const stops: Scissors[] = [];
    for (const mark of splitMarks(box, env)) {
        const key = stopKey(mark.check.cut);
        if (seen.has(key)) continue;
        seen.add(key);
        stops.push(mark);
    }
    const order = (s: Scissors) => stopOrder(s.check.cut);
    return stops.sort((a, b) => {
        const p = order(a);
        const q = order(b);
        return p[0]! - q[0]! || (p[1] ?? 0) - (q[1] ?? 0);
    });
}

/**
 * The stop the keyboard starts on: the middle one, the halves of a line; on a box, the middle cut
 * across it (its cuts across come first), or down it when it has none across
 */
export function firstStop(stops: readonly Scissors[]): number {
    const across = stops.filter(
        (s) => s.check.cut.kind === "box" && s.check.cut.way === "x",
    ).length;
    return Math.floor(((across > 0 ? across : stops.length) - 1) / 2);
}

/** The stop `by` from `index`, round to the other end past either */
export const nextStop = (
    stops: readonly Scissors[],
    index: number,
    by: -1 | 1,
): number => (index + by + stops.length) % stops.length;

/**
 * The circle cut of `scissors` with its far end `by` gaps further round, skipping the gap it
 * starts from: the same scissors, the cut drawn to the new gap and what each piece gets. Null for
 * scissors that aren't a circle's, or a circle too small to have another gap.
 */
export function movedFarEnd(scissors: Scissors, by: -1 | 1): Scissors | null {
    const { box, cut } = scissors.check;
    if (cut.kind !== "circle" || !isCircleBox(box)) return null;
    const n = box.spots;
    if (n < 3) return null;
    let to = (cut.to + by + n) % n;
    if (to === cut.from) to = (to + by + n) % n;
    const next = { kind: "circle", from: cut.from, to } as const;
    const end = circleCutEnd(box, next);
    const pieces = end && circlePieces(box, next);
    if (!end || !pieces) return null;
    const [a, b] = circleCutSides(box, next);
    return {
        check: { ok: true, box, cut: next, gap: end.gap, mark: end.mark },
        at: scissors.at,
        sides: [sideOf(pieces[0], a), sideOf(pieces[1], b)],
    };
}
