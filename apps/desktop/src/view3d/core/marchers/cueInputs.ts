/**
 * Turns one marcher's compiled cues and hold style into the planner's
 * per-count inputs (ADR 0015; docs/3d/performer-behavior.md section 8.2).
 *
 * Counting. A cue's instant is its count's click, where that count's heel
 * lands. The planner lands the step of drill count k at the end of that
 * count, and the window plays the plan `STEP_AHEAD` (one) count ahead of the
 * show (`marcherMotion.ts`), so:
 *
 * - the step of planner count k lands on show count k's click: its hold
 *   style is the one at show count k;
 * - the body at plan boundary b is what the show draws at count b - 1: its
 *   heading is the Facing at show count b - 1.
 *
 * The feet. Pace and step style belong to the move and aren't built, so every
 * count has the defaults; the step-off foot is a show setting (`stepOffFoot`);
 * what a hold does is the compile's hold style, which is not a cue. In a
 * posture of the lower body (`postures.ts`), and on the way into one and up
 * out of it, the feet stand: nobody marks time in a kneel.
 *
 * Facing (#993; ADR 0015's 2026-11-24 amendment), as headings in radians
 * about +Y (0 faces the audience, +pi/2 faces side 2; facing.ts): the
 * compile's angle in degrees, unwrapped, so 360 is a full spin and -270 ends
 * where 90 does after turning the other way. A cue is its result on its
 * count: its turn leads into that count at an even speed, over its
 * transition counted inclusively (`facingDegreesAt`), so the
 * headings at the count boundaries step evenly and the planner turns
 * linearly between them, never the short way. An instant turn lands on its
 * click in fixed time ({@link SNAP_SECONDS} before it, at the tempo of the
 * count before it): `turnSpan` says what part of that count, at its end, the
 * turn takes, and the planner takes it the short way, so an instant spin
 * doesn't whirl round.
 *
 * Two values depend on the drill: toward a point faces field point (`x`, `y`)
 * from where the marcher stands (the stored settings are field coordinates,
 * the dots' space, ADR 0004 amendment of 2026-10-15; the window passes
 * `pointToWorld`, else they're world meters, `x` toward side 2 and `y`
 * toward the audience), and direction of travel faces the way the path points
 * at that instant, as the 2D field does (core's `travelHeadings`): `travel` is
 * the facing within each count, and `stepHeading` the whole step's direction,
 * which the feet go by, so a marcher on a curve steps straight ahead. A turn
 * into either goes evenly, the short way, from the angle before it.
 *
 * Pure: no React, three.js or database.
 */
import {
    facingDegreesAt,
    withFacingDegrees,
    travelHeadings,
    holdStyleAt,
    type CompiledCues,
    type CueSegment,
} from "@openmarch/core";
import {
    DEFAULT_FEET,
    type FeetSettings,
    type Foot,
    type TravelFacing,
} from "./planner";
import { FRONT_HEADING } from "./facing";
import { SNAP_SECONDS } from "./hornChannel";
import { postureOf, rondOf, STAND } from "./postures";

/** How many counts the window plays the plan ahead of the show (`STEP_AHEAD`). */
export const CUE_LEAD = 1;

/** Less travel than this in a count is a hold (meters), as the planner's `REST_EPS`. */
const TRAVEL_EPS = 0.01;

export interface MarcherCueInputs {
    /** Feet settings per planner count (K). */
    feet: FeetSettings[];
    /** Heading per count boundary (K + 1), for `PlanInput.heading`. */
    heading: Float64Array;
    /**
     * Per count boundary (K + 1): the part of the count before it, at its
     * end, that the turn into it takes. 1 turns over the whole count; a snap
     * less. For `PlanInput.turnSpan`.
     */
    turnSpan: Float64Array;
    /** Set when a cue follows the direction of travel: for `PlanInput.travel`. */
    travel?: TravelFacing;
}

export interface CueInputOptions {
    /**
     * Where the marcher's dot is at a count clock, fractions included, for the
     * direction of travel. Defaults to straight lines between `positions`.
     */
    pointAt?: (count: number) => readonly [x: number, z: number];
    /** A Facing point's settings to world x, z. Defaults to meters, y toward the audience. */
    pointToWorld?: (x: number, y: number) => [x: number, z: number];
    /** Seconds per show count k (the tempo). Defaults to 120 bpm. */
    secondsPerCount?: (k: number) => number;
    /** The show's step-off foot (Show settings). Defaults to the left. */
    stepOffFoot?: Foot;
}

/**
 * The segment that owns count clock `c`: the last non-empty segment starting
 * at or before it. Snaps (zero length) never own a count.
 */
function segmentAt(
    segments: readonly CueSegment[],
    c: number,
): CueSegment | undefined {
    let found: CueSegment | undefined;
    for (const seg of segments) {
        if (seg.from > c) break;
        if (seg.to > seg.from && c < seg.to) found = seg;
    }
    return found;
}

/** Where a dot is between its count boundaries when only those are known. */
const straightBetween =
    (positions: Float64Array) =>
    (count: number): [number, number] => {
        const k = Math.min(Math.floor(count), positions.length / 2 - 1);
        const next = Math.min(k + 1, positions.length / 2 - 1);
        const u = count - k;
        const [x, z] = [positions[k * 2], positions[k * 2 + 1]];
        return [
            x + (positions[next * 2] - x) * u,
            z + (positions[next * 2 + 1] - z) * u,
        ];
    };

/**
 * The Feet settings of each planner count: the defaults, the show's step-off
 * foot, and the hold style at that count (standing in a posture).
 */
function feetPerCount(
    compiled: CompiledCues,
    marcherId: number,
    K: number,
    stepOffFoot: Foot = DEFAULT_FEET.stepOffFoot,
): FeetSettings[] {
    const holds = compiled.holdStyle(marcherId);
    const segments = compiled.segments(marcherId, "posture");
    const low = (seg: CueSegment | undefined) =>
        !!seg &&
        (postureOf(seg.value, seg.settings) !== STAND ||
            rondOf(seg.value, seg.settings) !== null);
    // in a posture, going into it, or on the way up out of it
    const still = segments.filter(
        (seg, i) =>
            low(seg) || (seg.kind === "transition" && low(segments[i - 1])),
    );
    const out: FeetSettings[] = [];
    for (let k = 0; k < K; k++) {
        out.push({
            ...DEFAULT_FEET,
            stepOffFoot,
            onHolds: segmentAt(still, k) ? "stand" : holdStyleAt(holds, k),
        });
    }
    return out;
}

/** Whether two plain values (numbers, strings, arrays, objects of them) hold the same. */
function sameData(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b)
        return false;
    const keys = Object.keys(a);
    return (
        keys.length === Object.keys(b).length &&
        keys.every(
            (k) =>
                Object.hasOwn(b, k) &&
                sameData(
                    (a as Record<string, unknown>)[k],
                    (b as Record<string, unknown>)[k],
                ),
        )
    );
}

/**
 * Whether two compiles give a marcher the same planner inputs over the same
 * drill, so a plan made from one still holds under the other. It compares all
 * that `marcherCueInputs` reads of a compile, and must grow with it: a cue
 * type read there and left out here would leave a stale plan playing.
 */
export function samePlannerCues(
    a: CompiledCues,
    b: CompiledCues,
    marcherId: number,
): boolean {
    return (
        a === b ||
        (sameData(
            a.segments(marcherId, "facing"),
            b.segments(marcherId, "facing"),
        ) &&
            sameData(
                a.segments(marcherId, "posture"),
                b.segments(marcherId, "posture"),
            ) &&
            sameData(a.holdStyle(marcherId), b.holdStyle(marcherId)))
    );
}

const DEG = Math.PI / 180;

/** The short-way angle from `a` to `b`. */
function angleDelta(a: number, b: number): number {
    let d = (b - a) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    return d;
}

/**
 * Turns one marcher's compiled cues into per-count planner inputs.
 * `positions` are the planner's drill positions (x, z at each count
 * boundary, world meters); their length sets the count.
 */
export function marcherCueInputs(
    compiled: CompiledCues,
    marcherId: number,
    positions: Float64Array,
    options: CueInputOptions = {},
): MarcherCueInputs {
    const K = positions.length / 2 - 1;
    const feet = feetPerCount(compiled, marcherId, K, options.stepOffFoot);
    const segments = compiled.segments(marcherId, "facing");
    const pointToWorld =
        options.pointToWorld ??
        ((x: number, y: number) => [x, y] as [number, number]);

    /** The dot at a count clock; on a boundary, as already sampled */
    const between = options.pointAt ?? straightBetween(positions);
    const pointAt = (count: number): readonly [number, number] =>
        Number.isInteger(count)
            ? [positions[count * 2], positions[count * 2 + 1]]
            : between(count);
    const follows = segments.some((s) => s.value === "builtin:facing.travel");
    const facing = follows
        ? withFacingDegrees(
              segments,
              segments[0]?.fromDegrees ?? 0,
              travelHeadings(K, pointAt, TRAVEL_EPS),
          )
        : segments;
    const drillHeading = (seg: CueSegment, b: number): number => {
        const s = seg.settings ?? {};
        const [px, pz] = pointToWorld(Number(s.x ?? 0), Number(s.y ?? 0));
        const dx = px - positions[b * 2];
        const dz = pz - positions[b * 2 + 1];
        return Math.hypot(dx, dz) > 1e-9 ? Math.atan2(dx, dz) : FRONT_HEADING;
    };

    // an instant turn lands on its click in fixed time, at the end of the count before
    const turnSpan = new Float64Array(K + 1).fill(1);
    const stepHeading = new Float64Array(K + 1).fill(Number.NaN);
    const secondsPerCount = options.secondsPerCount ?? (() => 0.5);
    for (const seg of facing) {
        if (seg.kind !== "transition" || !(seg.snap || seg.to <= seg.from))
            continue;
        const b = Math.round(seg.to) + CUE_LEAD;
        if (b < 1 || b > K) continue;
        const k = Math.max(Math.round(seg.to) - 1, 0);
        turnSpan[b] = Math.min(SNAP_SECONDS / secondsPerCount(k), 1);
    }

    const heading = new Float64Array(K + 1);
    for (let b = 0; b <= K; b++) {
        const c = Math.max(b - CUE_LEAD, 0);
        const seg = segmentAt(facing, c);
        if (seg?.travelDegrees) {
            stepHeading[b] = seg.travelDegrees[c - seg.from]! * DEG;
            // `travel` has each count's facing, read as it plays: asking for it
            // here would sample the whole path. Nothing turns into the next.
            if (c > seg.from) {
                turnSpan[b] = 0;
                heading[b] = stepHeading[b];
                continue;
            }
        }
        if (seg?.value !== "builtin:facing.point") {
            // the compile's angle, unwrapped: a turn steps evenly from count to count
            heading[b] = facingDegreesAt(facing, c) * DEG;
            continue;
        }
        const to = drillHeading(seg, b);
        if (seg.kind !== "transition") {
            heading[b] = to;
            continue;
        }
        // turning into it: evenly, the short way, from the angle the turn starts at
        const from = (seg.fromDegrees ?? 0) * DEG;
        const u = (c - seg.from) / (seg.to - seg.from);
        heading[b] = from + angleDelta(from, to) * u;
    }
    if (!follows) return { feet, heading, turnSpan };
    const travel: TravelFacing = {
        stepHeading,
        at(planCount) {
            const c = planCount - CUE_LEAD;
            // from the show's end on, as its last segment left them
            const seg = segmentAt(facing, c) ?? facing[facing.length - 1];
            return c >= 0 && seg?.travelDegrees
                ? facingDegreesAt(facing, c) * DEG
                : null;
        },
    };
    return { feet, heading, turnSpan, travel };
}
