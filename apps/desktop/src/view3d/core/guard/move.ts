/**
 * A guard move as plain data: keyed poses of the piece and both hands, in
 * counts. Types only; `sample.ts` plays them. Body space, meters, as in
 * `holds.ts`: +X the performer's left, +Y up, +Z the way they face. Pure:
 * no three.js.
 */
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";

/** A guard family. Defined here and re-exported from `index.ts` to avoid an import cycle. */
export type GuardFamilyId =
    | "flag"
    | "rifle"
    | "sabre"
    | "swingFlag"
    | "doubleSwingFlag";
/**
 * The plane a piece turns in: `toaster` across the body (about the
 * forward-and-back axis), `parallel` level with the ground (about the
 * vertical), `45` halfway between. `PLANE_AXIS` in `sample.ts` has the
 * axes.
 */
export type Plane = "toaster" | "parallel" | "45";
/**
 * One hand at a key: on the piece or free in body space.
 *
 * On the piece: `on` is meters along the piece's +Z from its origin to the
 * grip point. The wrist sits the palm's length back from that point
 * against `fingers`, a body-space direction; absent, the hand reaches
 * across the piece from its own shoulder. `palm` is the way the palm
 * faces, as `ArmTargets.palm`. `lift` moves the grip point off the
 * piece's line along its top (its frame's +Y), meters: above for a hand
 * that lies on top of the piece, negative for one that cradles it from
 * underneath, so the hand sits on the piece's surface and not through its
 * middle.
 *
 * Free: the wrist and the fingers' direction, in body space, and `palm`,
 * the way the palm faces, when it matters.
 *
 * `out` is the side the elbow bends to; absent, out to the hand's own side
 * and down.
 */
export type HandKey =
    | { on: number; lift?: number; fingers?: Vec3; out?: Vec3; palm?: Vec3 }
    | { wrist: Vec3; fingers: Vec3; out?: Vec3; palm?: Vec3 };
export interface MoveKey {
    /** Counts from the move's first click (negative: the prep). */
    at: number;
    /** The piece's frame, as Hold["instrument"]. */
    piece: Hold["instrument"];
    right: HandKey;
    left: HandKey;
    head?: Hold["head"];
}
/**
 * A spin's ways in and out (`GuardMove.ways`): turns of its own that take
 * the performer from another position's grips into the spin and back out
 * with the piece turning all the way, where a change of position
 * (`GuardMove.enters`, `GuardMove.entersFor`) would hold it still while
 * the hands trade, and the quarter-count blend is too short.
 *
 * They meet the loop at the handover: a pose of the move's own, the piece
 * as the loop's first key has it, in which the hand that brought the piece
 * in and the hand that spins it both have it. Every list of keys here runs
 * from 0, as a loop's do, and one always follows another whose last key is
 * its first.
 */
export interface SpinWays {
    /**
     * One entry for each position the spin has a way from and to. `in`
     * runs from that position's own pose (its first key: the player knows
     * the position by it) to the handover; `out` from the handover to that
     * position's pose (its last key). Each may be any length.
     */
    positions: readonly {
        in: readonly MoveKey[];
        out: readonly MoveKey[];
        /**
         * Only for a spin without `enters`: the way in the spin plays
         * when this position is the only end with a way. It joins the loop
         * partway: its last key is the loop's own pose `joins` counts into
         * the loop (more than 0, less than the loop), and the loop's own
         * keys play on from there to the loop's end. So a way in that is
         * the first half of a figure is followed by its second half, where
         * `in`, which ends at the handover, would be followed by nothing
         * until a whole loop fits. Absent: `in`, also then.
         */
        inAlone?: { keys: readonly MoveKey[]; joins: number };
        /**
         * The same for a way out when it is the only one: its first key is
         * the loop's own pose `leaves` counts into the loop, the loop's own
         * keys play from the loop's start to there before it, and it ends
         * on the cue's last click. Absent: `out`, which plays as soon as
         * the whole loops are done.
         */
        outAlone?: { keys: readonly MoveKey[]; leaves: number };
    }[];
    /** One loop that starts at the handover and ends as the loop's own keys do, 0 to `loop`. */
    fromHandover: readonly MoveKey[];
    /** One loop that starts as the loop's own keys do and ends at the handover. */
    toHandover: readonly MoveKey[];
    /** One loop from the handover to the handover. */
    betweenHandovers: readonly MoveKey[];
}
export interface GuardMove {
    /** The cue value it plays, without the "builtin:" prefix: "rifle.toss". */
    id: string;
    family: GuardFamilyId;
    kind: "toss" | "spin";
    /**
     * Counts of prep before the first click. A spin has none: 0. A prep
     * may be longer than a count (the rifle toss's is one and a half: half
     * a count into its dip, a count from the dip to the release).
     */
    lead: number;
    /**
     * toss only: the least prep, in counts, the move can be thrown with
     * (the rifle's parallel toss: half a count; 2026-12-14,
     * first take). The planner makes that room before the release out of
     * what is before it, or leaves the move out and says so
     * (`planHorn` in hornChannel.ts). Absent: none, the move also plays
     * with no prep at all.
     */
    minPrep?: number;
    /**
     * toss only: how far the piece dips on the count before the release,
     * degrees below level on its tip's side (owner, 2026-12-12: 45 for the
     * rifle toss). It says what the prep's keys were built from; absent
     * or 0, the move has no dip.
     */
    dip?: number;
    /**
     * toss: the prep's keys, the first after -lead (at -lead the piece is
     * still in the position before) and the last at 0, the release. spin:
     * one loop's keys from 0 to `loop`, the last the same pose as the
     * first. The player goes from key to key at a steady rate and turns
     * the piece the short way round, so two keys in a row must be less
     * than half a turn apart.
     */
    keys: readonly MoveKey[];
    /**
     * The position the move leaves the performer in, by its id
     * ("rifle.rightFlat"): a toss is caught directly in it, and the
     * performer stays in it until their next lasting Position cue. Absent:
     * the move ends in the position underneath it.
     */
    ends?: string;
    /** spin only: counts per loop. A cue spins whole loops and holds for what is left, unless the move `fills` its cue. */
    loop?: number;
    /**
     * spin only, and only without `enters` or `ways`: the keys of a whole
     * run of `loops` loops, 0 to `loops * loop`, played in place of `keys`
     * over and over. For a figure with momentum (the swing flags'): it
     * gathers from rest, speeds up as it falls, and slows to its stop, so
     * its first loop and its last aren't like the ones between. It starts
     * and ends in the first of `keys`. The same `loops` gives the same array.
     */
    run?: (loops: number) => readonly MoveKey[];
    /** spin only: the plane it turns in, for the silk. Absent: toaster. */
    plane?: Plane;
    /**
     * Its pole keeps to one plane and so its silk is flung out flat in that
     * plane: seen from the side, a drop spin's or a toss's is in line with
     * the pole. Where the pole turns back (a swing flag's sweep) the silk
     * comes loose and rolls over to its other side. The counts it takes to get
     * there from the move's first click (a toss's release), while the cloth
     * comes round to the side it trails on.
     */
    silkInPlane?: number;
    /**
     * Only with `silkInPlane`: it turns so fast that a fly hanging behind
     * its pole would lie folded back over the silk, so the cloth goes round
     * with the pole and opens out (a double time). In a toss, whose pole no
     * hand holds, it is spread wide open too, square to the pole. The counts
     * it takes to, from when the silk is in its plane.
     */
    silkOpens?: number;
    /**
     * spin only: for a spin whose first key is a position's own grips (the
     * rifle's drop spin: right flat's). Counts the performer takes to
     * change from another position into those grips before the spin starts
     * turning, and from them into another position after it, as a change of
     * position does (a hand that trades faces of the piece goes round it,
     * which a spin's quarter-count blend has no time for). Out of and into
     * the first key's own pose the spin starts and ends on its clicks with
     * no blend. Absent: the spin blends from and into any position over a
     * quarter count.
     */
    enters?: number;
    /**
     * spin only, and only with `enters`: a sustained move (the flourishes),
     * whose loops spread over all the time between its two ends instead of
     * stopping in the first key for what is left. It turns as many whole
     * loops as fit at the written pace (`loop`), the same number a cue
     * turns without this, and plays each a little slower so the last ends
     * as the change out starts: never faster than written, and at most
     * twice as slow (a lone loop with just under room for a second).
     * Absent: a counted spin, which turns its loops at their own pace and
     * stands for what is left.
     */
    fills?: boolean;
    /**
     * spin only, and only without `enters`: positions, by id, too far
     * from the spin's loop to leave or reach in its quarter-count blend
     * (the flag's drop spin and its overhead flat: the arms come down from
     * over the head), and the counts the change takes. Out of one of them
     * the performer changes into the first key's pose over those counts,
     * as a change of position goes, and the spin turns from there; into
     * one, it stops in the first key's pose and changes from it over the
     * cue's last counts. The spin's other end, and the spin over any other
     * two positions, blends as it always did.
     */
    entersFor?: Readonly<Record<string, number>>;
    /**
     * spin only, and only without `enters`: the spin slides in from the
     * position before it over up to `counts` counts, in place of its
     * quarter-count blend (the flag's drop spin: two). A cue gives it half
     * the turning that follows at most, so a 2-count drop spin slides in
     * over its first count. From the first click the position turns the
     * loop's way about where its `pivot` hand holds the piece, that hand
     * carrying it and sliding along it to the loop's grip, while it
     * changes into the loop: the piece is most of the way there by the
     * slide's middle and in the loop's place only at its end. The loop
     * gathers from three quarters of its rate and is at it there, and its
     * turns go on as they did. The other hand does what the loop's does
     * from half a count in. A slide under a count is the blend. An end with
     * a change or a way of its own (`entersFor`, `ways`) keeps what it has.
     * The pivot hand must hold the piece in every position the spin slides
     * in from.
     */
    slidesIn?: { counts: number; pivot: "right" | "left" };
    /**
     * spin only, and only without `enters`: positions, by id, so far from
     * the spin's loop that one loop out of them or into them does not show
     * what it is (the flag's flutter out of a flat: a lift, one wag and a
     * drop), and the whole loops it takes there before it does. The larger
     * of the two ends'; absent: 1. It changes nothing a cue plays, only
     * what counts as whole (`wholeLoopCounts`): a shorter cue plays as it
     * did and is listed as too short. An end with a way (`ways`) says it
     * with the way's own length instead.
     */
    wholeLoops?: Readonly<Record<string, number>>;
    /**
     * spin only: turns that take the performer in from another position
     * and out to it with the piece turning from the first click to the
     * last (`SpinWays`; the rifle's spins over its other flat). Cued over
     * a position one of them starts from, the spin plays that way's `in`
     * in place of what it does there without one; ending in one, its
     * `out`. Between them it loops as it does anywhere, the loop next to a
     * way being the one that starts or ends at the handover. A way is for
     * one position, known by its pose (`SpinWays.positions`); every other
     * position keeps what the spin does without ways.
     *
     * With `enters`: a way replaces the change `enters` gives, any other
     * position is still changed into over `enters` counts, and a cue with
     * no room for its ways (their lengths, and a loop where only one end
     * has a way and the other is the first key's own position) changes in
     * and out as a spin without them.
     *
     * Without `enters`: per position the spin has the quarter-count blend
     * (nothing said), a plain change (`entersFor`), or a way (here). A way
     * at one end and a blend at the other blends between the position
     * and whatever the turning plays over that quarter count; a way's own
     * turn stands for the loop (`wholeLoopCounts`), so a cue as long as
     * its ways turns with no loop between. A cue with no room for its ways
     * plays as the spin without them, a position listed in `entersFor` as
     * well changing over those counts.
     */
    ways?: SpinWays;
    /** toss only */
    air?: {
        /**
         * Whole turns in the air. `"setting"`: the toss's number, from its
         * cue's `turns` setting (1 to 10), turning the way `turnSign`
         * says. A number: always that many, signed.
         *
         * In the toaster plane + is counterclockwise as the performer sees
         * it; in the parallel and 45 planes + is counterclockwise seen
         * from above. On the 45 plane the performer, who faces it from
         * below, sees that as clockwise: the opposite way round from a
         * positive toaster turn.
         */
        turns: number | "setting";
        /** The direction when `turns` is `"setting"`; absent: 1. */
        turnSign?: 1 | -1;
        plane: Plane;
        /** Meters along +Z from the origin to the balance point. */
        balance: number;
        /**
         * How high each number's toss of this piece peaks, its balance
         * point above the floor in meters, a 1 first. The table's length
         * is the highest number the toss takes: a higher one is thrown as
         * that. A toss that always turns the same peaks at the first.
         * Absent: the rifle's table (`TOSS_PEAK` in `arc.ts`), 1 to 10.
         */
        peaks?: readonly number[];
        /**
         * The arms while the piece is up, and the head. An arm left out
         * waits as every toss's does (`READY_ARMS` in `pose.ts`): the left
         * straight up, the right straight down by the leg. Give a hand
         * only for a toss with free-hand work of its own.
         */
        ready?: { right?: HandKey; left?: HandKey; head?: Hold["head"] };
        /**
         * Whether the last of the prep drives the throw (`DRIVE` in
         * `sample.ts`): the hands speed the piece up into the release and
         * follow through after it. Absent: true. False for a toss whose
         * hands stay where they are. "right": the throwing hand alone, the
         * left one waiting still (a swing flag's free arm, or a pair's
         * other flag in it).
         */
        drive?: boolean | "right";
        /**
         * Whether the head follows the piece up and down by the toss's
         * height (`eyes.ts`). By default tracking sets pitch and neck,
         * keeping roll and yaw. False keeps all of `ready.head`
         * as it is, eased in and out.
         */
        eyes?: boolean;
    };
}
