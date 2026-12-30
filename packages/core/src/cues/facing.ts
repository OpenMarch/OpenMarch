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
import { travelEnd, type TravelPath } from "./travel";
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
            if (count < seg.to) return travelDegreesAt(seg, count);
            at = seg.travelEnd ?? at;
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

/** A direction-of-travel segment's angle at `count`: where the path points then, unwrapped. */
function travelDegreesAt(seg: CueSegment, count: number): number {
    const c = Math.floor(count);
    const step = seg.travelDegrees![c - seg.from]!;
    const heading = seg.travelPath?.headingAt(count) ?? null;
    return heading === null ? step : nearestEquivalentDegrees(heading, step);
}

/**
 * Adds each performer's angle to their Facing segments (fork #993), which come from the same
 * lasting timeline as every type's (`lastingTimeline`): `start`, their default, until their first
 * cue (front, 0°, unless the section gives another: bass drums, side 2, 90°); a cue's turn leads
 * into its count (`transitionSegment`) at an even speed, from the angle they held before to where
 * the value takes them from there (`facingTargetDegrees`). `start` is passed in rather than read
 * from the default segment, which isn't there when their first turn starts on count 0.
 *
 * Direction of travel follows `travel`, their path: a turn into it lands on the path's direction
 * at its first step, a hold keeps the direction they arrived in, and the next cue turns from there,
 * the laps of their path left out (`withoutLaps`).
 */
export function withFacingDegrees(
    segments: readonly CueSegment[],
    start: number,
    travel?: TravelPath,
): CueSegment[] {
    let current = start;
    return segments.map((seg, i) => {
        const from = current;
        const travels = travel && seg.value === "builtin:facing.travel";
        if (seg.kind !== "transition") {
            if (!travels || seg.to <= seg.from)
                return { ...seg, fromDegrees: from, degrees: current };
            const followed = followTravel(seg, travel, current);
            current = followed.travelEnd!;
            return { ...followed, fromDegrees: from };
        }
        if (travels) {
            // During an opening hold look ahead only as far as this cue lasts.
            const lasting = segments[i + 1];
            const end = lasting?.cueId === seg.cueId ? lasting.to : seg.to + 1;
            for (let c = seg.to; c < Math.min(end, travel.steps.length); c++) {
                const step = travel.steps[c];
                if (step == null) continue;
                current = nearestEquivalentDegrees(
                    travel.headingAt(c) ?? step,
                    from,
                );
                break;
            }
        } else current = facingTargetDegrees(seg.value, seg.settings, from);
        return { ...seg, fromDegrees: from, degrees: current };
    });
}

/**
 * The angle within half a turn of the front. The laps a path takes aren't spins anyone asked for:
 * counted, an Angle after three circles would unwind them.
 */
function withoutLaps(degrees: number): number {
    // a hair past half a turn is still the back, whichever way it was rounded
    const wrapped = degrees - 360 * Math.ceil((degrees - 180 - 1e-6) / 360);
    return wrapped === 0 ? 0 : wrapped;
}

/** A direction-of-travel segment with its angles, for a performer facing `from` as it starts. */
function followTravel(
    seg: CueSegment,
    travel: TravelPath,
    from: number,
): CueSegment {
    const travelDegrees: number[] = [];
    let current = from;
    let moving = false;
    let moved = false;
    /** Where the last step left them facing: the path's direction as it ended */
    const arrive = (count: number) => {
        if (moving)
            current = nearestEquivalentDegrees(
                travelEnd(travel, count) ?? current,
                current,
            );
        moving = false;
    };
    for (let c = seg.from; c < seg.to; c++) {
        const step = travel.steps[c];
        if (step == null) arrive(c - 1);
        else {
            current = nearestEquivalentDegrees(step, current);
            moving = moved = true;
        }
        travelDegrees.push(current);
    }
    arrive(seg.to - 1);
    const out = { ...seg, travelDegrees, travelPath: travel };
    return {
        ...out,
        degrees: travelDegreesAt(out, seg.from),
        // not having moved, they keep the angle they had, spins and all
        travelEnd: moved ? withoutLaps(current) : current,
    };
}
