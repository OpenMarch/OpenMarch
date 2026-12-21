/**
 * Facing (ADR 0015 D-3, its 2026-11-24 amendment; fork #993): the direction a performer's chest
 * and equipment point, in plain degrees. 0 is front (the audience), 90 side 2, 180 back, 270 (or
 * −90) side 1, and angles aren't wrapped: 360 is a full spin, and −270 ends where 90 does after
 * turning the other way. Positive angles turn toward the performer's left as they face front (side
 * 2 is the audience's right).
 *
 * A Facing cue is its result: "facing 180° by count 3". Its turn leads into its count at an even
 * speed, over its transition counted inclusively as every type's is (a transition of L counts
 * starts on count − L + 1; 1, or none, is instant), and never starts before the cue before it.
 * Each performer turns from the angle they held: Front, Back, Side 1 and Side 2 go to the nearest equivalent angle from it, Turn left 45° and
 * Turn right 45° from it, and Angle to exactly the angle the cue says.
 */
import type { CueSegment } from "./types";

/** The angle of Front, Back, Side 1 and Side 2, before the nearest equivalent is taken. */
const DIRECTIONS: Readonly<Record<string, number>> = {
    "builtin:facing.front": 0,
    "builtin:facing.back": 180,
    "builtin:facing.side1": 270,
    "builtin:facing.side2": 90,
};

/** The turns relative to where the performer faces. */
const TURNS: Readonly<Record<string, number>> = {
    "builtin:facing.turnLeft": 45,
    "builtin:facing.turnRight": -45,
};

/**
 * The angle equivalent to `target` (a whole number of turns away) nearest to `from`. Half a turn
 * either way is a tie, and the larger wins: a turn to the left.
 */
export function nearestEquivalentDegrees(target: number, from: number): number {
    const turns = Math.round((from - target) / 360);
    let best = target + turns * 360;
    for (const candidate of [best - 360, best + 360]) {
        const d = Math.abs(candidate - from);
        const b = Math.abs(best - from);
        if (d < b - 1e-9 || (Math.abs(d - b) <= 1e-9 && candidate > best))
            best = candidate;
    }
    return best;
}

/**
 * Where a Facing value turns a performer facing `from`: Front, Back and the sides to the nearest
 * equivalent angle, the 45° turns from it, Angle to its `degrees`. Values that depend on the drill
 * (direction of travel, toward a point) are resolved separately, so here they keep `from`.
 */
export function facingTargetDegrees(
    value: string | null,
    settings: Readonly<Record<string, unknown>>,
    from: number,
): number {
    if (value === null) return from;
    const direction = DIRECTIONS[value];
    if (direction !== undefined)
        return nearestEquivalentDegrees(direction, from);
    const turn = TURNS[value];
    if (turn !== undefined) return from + turn;
    if (value === "builtin:facing.angle") {
        const degrees = Number(settings.degrees);
        return Number.isFinite(degrees) ? degrees : from;
    }
    return from;
}

/**
 * A performer's angle at count clock `count` from their Facing segments: a turn goes at an even
 * speed from its `fromDegrees` to its `degrees`; an instant one has landed on its count. 0 before
 * any segment, and where a segment has no angle.
 */
export function facingDegreesAt(
    segments: readonly CueSegment[],
    count: number,
): number {
    let at = segments[0]?.fromDegrees ?? segments[0]?.degrees ?? 0;
    for (const seg of segments) {
        if (seg.from > count) break;
        if (seg.travelDegrees?.length) {
            const offset = Math.min(
                count - seg.from,
                seg.travelDegrees.length - 1,
            );
            at = seg.travelDegrees[Math.floor(offset)]!;
            if (count < seg.to) return at;
            continue;
        }
        const to = seg.degrees ?? at;
        if (seg.kind === "transition" && count < seg.to) {
            const from = seg.fromDegrees ?? at;
            const u = (count - seg.from) / (seg.to - seg.from);
            return from + (to - from) * u;
        }
        at = to;
    }
    return at;
}

/** Each count's step direction in degrees, or null when the performer holds. */
export function travelHeadings(
    counts: number,
    point: (boundary: number) => readonly [number, number],
    epsilon: number,
): (number | null)[] {
    const headings: (number | null)[] = [];
    let previous = point(0);
    for (let c = 0; c < counts; c++) {
        const next = point(c + 1);
        const dx = next[0] - previous[0];
        const dy = next[1] - previous[1];
        headings.push(
            Math.hypot(dx, dy) > epsilon
                ? (Math.atan2(dx, dy) * 180) / Math.PI
                : null,
        );
        previous = next;
    }
    return headings;
}

/** Resolve each turn from the heading the preceding cue actually reached. */
export function withFacingDegrees(
    segments: readonly CueSegment[],
    start: number,
    travel?: readonly (number | null)[],
): CueSegment[] {
    let current = start;
    return segments.map((seg, i) => {
        const from = current;
        if (seg.kind === "transition") {
            if (travel && seg.value === "builtin:facing.travel") {
                // During an opening hold look ahead only as far as this cue lasts.
                const lasting = segments[i + 1];
                const end =
                    lasting?.cueId === seg.cueId ? lasting.to : seg.to + 1;
                for (let c = seg.to; c < Math.min(end, travel.length); c++) {
                    const step = travel[c];
                    if (step != null) {
                        current = nearestEquivalentDegrees(step, from);
                        break;
                    }
                }
            } else current = facingTargetDegrees(seg.value, seg.settings, from);
        } else if (travel && seg.value === "builtin:facing.travel") {
            const travelDegrees = [];
            for (let c = seg.from; c < seg.to; c++) {
                const step = travel[c];
                if (step != null)
                    current = nearestEquivalentDegrees(step, current);
                travelDegrees.push(current);
            }
            return {
                ...seg,
                fromDegrees: from,
                degrees: travelDegrees[0] ?? current,
                travelDegrees,
            };
        }
        return { ...seg, fromDegrees: from, degrees: current };
    });
}
