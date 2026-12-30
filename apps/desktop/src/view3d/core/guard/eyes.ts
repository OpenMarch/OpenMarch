/**
 * The eyes follow a toss by its height (docs/3d/guard/README.md, "Body
 * work"). While a piece is in the air the head tips back after it: a 1,
 * which barely clears the head, lifts the chin a few degrees; a 6 or
 * higher tracks the piece up toward the top of the neck's range and back
 * down to the catch. The neck takes part of the turn so a big one bends
 * the neck rather than snapping the head back on it. Pure: no three.js.
 */
import { HEAD_UP } from "../instruments/arm";
import type { Hold } from "../instruments/holds";
import { eased, mixHead } from "./pose";

/** The height the head starts to lift from, meters above the floor: the chest's middle. */
const TRACK_FROM = 1.3;
/** The neck's base, meters above the floor (DEF-spine.004 at bind). */
const NECK_BASE = 1.475;
/** First take: up to 35 degrees above the playing pitch, 50 degrees in all. */
export const TRACK_MAX = 35;
/**
 * How high above the neck a toss's peak must be, meters, for the head to
 * track it all the way (a rifle 6 peaks at 15 ft, 3.1 m above the neck).
 * A lower toss tracks a share: a 1 (5 ft) about a sixth, a 4 (9.5 ft) a
 * little over half.
 */
const FULL_TRACK_ABOVE = 3.0;
/** The share of the head's turn the neck takes (DEF-spine.004); the head takes the rest. */
export const NECK_TRACK_SHARE = 0.4;
/** Counts the head takes to pick the piece up after it leaves the hands. */
const PICK_UP = 0.3;
/** Counts before the catch the head starts to settle into the catch position's; it gets there on the catch. */
const SETTLE = 0.25;
/**
 * How the lift goes with the piece's height, as a power: 1 is even all the
 * way up, less looks up sooner and slows near the top. The angle to the
 * piece itself is no use here: from right under it, a piece a few feet up
 * is already overhead and the head would stop there.
 */
const HEIGHT_POWER = 0.8;

/** How much of the full track a toss that peaks at `peak` meters above the floor gets, 0 to 1. */
export function trackShare(peak: number): number {
    const above = (peak - NECK_BASE) / FULL_TRACK_ABOVE;
    return Math.min(1, Math.max(0, 0.15 + 0.85 * above));
}

/**
 * Degrees the head tips back past its playing pitch to look at a piece
 * whose balance point is `height` meters up in a toss peaking at `peak`:
 * the nearer its peak, the more, scaled by how high the toss goes. So the
 * head keeps moving as long as the piece does.
 */
export function trackPitch(height: number, peak: number): number {
    if (height <= TRACK_FROM || peak <= TRACK_FROM) return 0;
    const way = Math.min(1, (height - TRACK_FROM) / (peak - TRACK_FROM));
    return TRACK_MAX * trackShare(peak) * way ** HEIGHT_POWER;
}

/**
 * The head `t` counts after a toss's release of `counts` in the air, the
 * piece's balance point `height` meters up. It leaves `release` (the head
 * as the hands let go), watches the piece up and down into the hands, and
 * is at `caught` (the catch position's head) on the catch. The hands are
 * there first (`HANDS_EARLY`). `ready` keeps its roll and yaw.
 */
export function trackedHead(
    release: Hold["head"],
    ready: Hold["head"],
    caught: Hold["head"],
    height: number,
    peak: number,
    t: number,
    counts: number,
): NonNullable<Hold["head"]> {
    // With no time to look up, go straight to the catch.
    if (counts <= 0) return caught ?? HEAD_UP;

    const lift = trackPitch(height, peak);
    const tracking = {
        pitch: HEAD_UP.pitch + lift,
        neck: NECK_TRACK_SHARE * lift,
        roll: ready?.roll ?? 0,
        yaw: ready?.yaw ?? 0,
    };
    const pickup = Math.min(PICK_UP, counts / 2);
    const settle = Math.min(SETTLE, counts / 2);
    return mixHead(
        mixHead(release, tracking, eased(t / pickup)),
        caught,
        eased((t - (counts - settle)) / settle),
    )!;
}
