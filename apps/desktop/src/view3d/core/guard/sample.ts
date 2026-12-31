// cspell:words regrip
/**
 * The move player: a move, a cue length and a point in counts to a `Hold`
 * (both arms' targets and the piece's frame). A bake row is this sampled
 * once per frame; the renderer puts the piece at `hold.instrument` wherever
 * the hands are, so one sample drives the arms and the piece, in the hand
 * or in the air. Pure: no three.js.
 */
import {
    FOREARM,
    UPPER_ARM,
    add,
    dot,
    mul,
    sub,
    unit,
} from "../instruments/arm";
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import {
    arcPoint,
    nudgeStep,
    peakOf,
    riseFor,
    tossCounts,
    tossNumber,
    tossSeconds,
    type Ends,
} from "./arc";
import {
    across,
    angleBetween,
    axisAngle,
    conj,
    compose,
    cross,
    lerp,
    rotate,
    slerp,
    toBody,
    toFrame,
    twist,
    type Frame,
    type Quat,
} from "./frame";
import { trackedHead } from "./eyes";
import type { GuardMove, MoveKey, Plane } from "./move";
import {
    READY_ARMS,
    PALM,
    SHOULDER,
    balancePoint,
    changePose,
    clamped,
    eased,
    holdOfPose,
    mixHead,
    mixReach,
    poseOfHold,
    poseOfKey,
    reachOfHand,
    reachLength,
    swingReach,
    trackPose,
    type Pose,
    type Reach,
    type Regrip,
    type Side,
} from "./pose";
import { sectionOf } from "./section";

export interface MoveContext {
    /** The cue's length in counts: for a toss, from its release to its catch. */
    length: number;
    /**
     * A toss's height nudge, in steps (`nudgeStep`): how far its time in
     * the air moves its rise from its number's, -2 (a tenth less) to 2 (a
     * tenth more). Absent: none. Ignored for a spin.
     */
    nudge?: number;
    /**
     * A toss's number, for a toss that takes it from its cue
     * (`air.turns: "setting"`): its whole turns in the air, 1 to 10.
     * Absent: 1.
     */
    turns?: number;
    /**
     * Counts of prep there is time for before the first click, when that
     * is less than the move's `lead` (a move right behind another). The
     * prep keeps its end and drops its start; at 0 the toss leaves from
     * the position itself. Absent: the whole lead.
     */
    prep?: number;
    /** The position the performer is in before the move. */
    from: Hold;
    /**
     * The position after: the one a toss is caught in (the move's `ends`,
     * or the one underneath for a move without), and the one a spin
     * blends into.
     */
    to: Hold;
}
export interface MoveSample {
    /** Arms, piece frame, head. Its state is the `to` position's. */
    hold: Hold;
    inAir: boolean;
    /**
     * Whether each hand is holding the piece at this instant. False in the
     * air, for a free hand at a key or on its way to or from one, for a
     * hand going round the piece to its other face, and for a hand that
     * has let go in a spin's blend.
     */
    on: { right: boolean; left: boolean };
    /** Turns per count in the plane at this instant, signed as a toss's `turns`. */
    turnRate: number;
    plane: Plane;
}

/**
 * Each plane's axis in body space: a positive turn is a right-handed turn
 * about it. The toaster's axis points back at the performer, so a positive
 * turn is counterclockwise as the performer sees it: a tip on the
 * performer's left goes down first. The parallel and 45 axes point up, so
 * a positive turn is counterclockwise seen from above: a tip that points
 * forward goes to the performer's left first.
 */
export const PLANE_AXIS: Record<Plane, Vec3> = {
    toaster: [0, 0, -1],
    parallel: [0, 1, 0],
    "45": unit([0, 1, 1]),
};
/** The turns rotation `q` makes in `plane`, signed as a toss's `turns`, from -0.5 to 0.5. */
export const turnsIn = (plane: Plane, q: Quat): number =>
    twist(q, PLANE_AXIS[plane]) / (2 * Math.PI);

/** An arm's full length, shoulder to wrist, meters. */
const ARM_LENGTH = UPPER_ARM + FOREARM;
const SIDES: readonly Side[] = ["right", "left"];

/** How a change of `family`'s piece takes a hand round it, `at` of the way through in even time. */
const regripOf = (family: string, at: number): Regrip | undefined => {
    const section = sectionOf(family);
    return section ? { section, at } : undefined;
};

/** The length a cue of `length` counts plays at: a toss is in the air for a count at least. */
export const playedLength = (move: GuardMove, length: number) =>
    move.kind === "toss" ? Math.max(1, length) : length;

/** The counts of prep a move plays when there is time for `prep`: its lead, or less. */
export const prepCounts = (move: GuardMove, prep?: number) =>
    Math.min(move.lead, Math.max(0, prep ?? move.lead));

/**
 * The number `move`, a toss thrown by its number, plays for a cue's
 * `turns` setting: a whole number from 1 (`tossNumber`), and no higher
 * than the piece's own table goes (`air.peaks`), so a flag toss stored as
 * a 9 is its 4. What a row's name and the scrub page's readout carry.
 */
export const tossNumberOf = (move: GuardMove, setting: unknown): number =>
    Math.min(tossNumber(setting), move.air?.peaks?.length ?? Infinity);

/**
 * The signed whole turns a toss makes in the air: its own, or its number
 * (`turns`, a cue's setting, as `tossNumberOf` caps it) the way its
 * `turnSign` says. 0 for a spin.
 */
export function tossTurns(move: GuardMove, turns?: number): number {
    if (!move.air) return 0;
    if (move.air.turns !== "setting") return move.air.turns;
    return (move.air.turnSign ?? 1) * tossNumberOf(move, turns);
}

/**
 * Counts of row before the first click (the prep it has time for), and the
 * row's whole length. A toss's row ends at its catch; a spin's has one
 * more count, standing in the position after.
 */
export function moveSpan(
    move: GuardMove,
    length: number,
    prep?: number,
): { lead: number; total: number } {
    const lead = prepCounts(move, prep);
    return {
        lead,
        total:
            lead + playedLength(move, length) + (move.kind === "spin" ? 1 : 0),
    };
}

/**
 * A spin's first and last counts, which play as they are: long enough for
 * any change, way or slide into it and out of it, and for a figure to gather
 * and to slow (`GuardMove.run`). Between them it is the same loop over and
 * over.
 */
export const SPIN_ENDS = 8;

/**
 * How many of the loops between a spin's first and last counts its row
 * leaves out at `length`: a spin that keeps on for a hundred counts plays
 * the row of a short one, whose middle loop repeats (`rowBehind`). 0 for a
 * toss, for a spin short enough to have a row of its own, and for one that
 * fills its cue (`GuardMove.fills`): its loops are not `loop` counts long.
 */
export function loopsLeftOut(move: GuardMove, length: number): number {
    const loop = move.loop ?? 0;
    if (move.kind !== "spin" || move.fills || !(loop > 0)) return 0;
    return Math.max(
        0,
        Math.floor((length - 2 * SPIN_ENDS - loop) / loop + 1e-9),
    );
}

/** The length of the row a move of `length` counts plays (`loopsLeftOut`). */
export const rowLength = (move: GuardMove, length: number): number =>
    length - loopsLeftOut(move, length) * (move.loop ?? 0);

/**
 * How many counts behind the move its row is, `t` counts from its first
 * click: none in its first counts, one more loop each time the middle loop
 * comes round again, and all it leaves out by its last counts.
 */
export function rowBehind(move: GuardMove, length: number, t: number): number {
    const out = loopsLeftOut(move, length);
    if (out === 0) return 0;
    const loop = move.loop!;
    const round = Math.floor((t - SPIN_ENDS) / loop + 1e-9);
    return Math.min(Math.max(round, 0), out) * loop;
}

/** Counts from the release to the catch of a toss played at `length`; zero when it has no air. */
export function airCounts(move: GuardMove, length: number): number {
    return move.air ? playedLength(move, length) : 0;
}

/**
 * A change between two positions of one family at `u` (0 to 1), and which
 * hands hold the piece: the piece's frame eased, both hands kept on their
 * grip points. A hand that is on top of the piece in one position and
 * under it in the other lets go and goes round it (`changePose`), one hand
 * at a time.
 */
export function changeSample(
    from: Hold,
    to: Hold,
    u: number,
): { hold: Hold; on: Pose["on"] } {
    if (u <= 0) return { hold: from, on: poseOfHold(from).on };
    if (u >= 1) return { hold: to, on: poseOfHold(to).on };
    const pose = changePose(
        poseOfHold(from),
        poseOfHold(to),
        eased(u),
        regripOf(to.family, u),
    );
    return { hold: holdOfPose(pose, to), on: pose.on };
}
/** The hold of a change between two positions at `u` (`changeSample`). */
export const sampleChange = (from: Hold, to: Hold, u: number): Hold =>
    changeSample(from, to, u).hold;

type Air = NonNullable<GuardMove["air"]>;

/** The piece `u` of the way through the air: its balance point on the arc, turning `turns` times about it. */
function airFrame(
    air: Air,
    turns: number,
    release: Frame,
    caught: Frame,
    rise: number,
    u: number,
): Frame {
    // Whole turns, so the piece lands as the catch position has it. What
    // the catch differs from the release by is split in two: the swing in
    // the plane joins the turns, and the rest (a roll about the piece's
    // own length, when it lies in the plane at both ends) is eased in
    // beside it, so the piece stays in its plane all the way round.
    const axis = PLANE_AXIS[air.plane];
    const between = compose(caught.q, conj(release.q));
    const [from, to] = [release.q, caught.q].map((q) =>
        across(rotate(q, [0, 0, 1]), axis),
    );
    const swing =
        Math.hypot(...from) > 1e-3 && Math.hypot(...to) > 1e-3
            ? Math.atan2(dot(cross(from, to), axis), dot(from, to))
            : twist(between, axis);
    const rest = compose(axisAngle(axis, -swing), between);
    const q = compose(
        axisAngle(axis, (2 * Math.PI * turns + swing) * u),
        compose(slerp([0, 0, 0, 1], rest, u), release.q),
    );
    const balance = arcPoint(
        balancePoint(release, air.balance),
        balancePoint(caught, air.balance),
        rise,
        u,
    );
    return { q, o: sub(balance, mul(rotate(q, [0, 0, 1]), air.balance)) };
}

/**
 * The arms while a piece is in the air. They are on the catch position's
 * grips, still, `HANDS_EARLY` counts before the piece lands: the arms are
 * already down when it arrives (owner, 2026-12-12). Before that each arm
 * leaves the release for where it waits and comes from there to the catch
 * grips with its wrist going `ARM_SPEED` meters a count on average (never
 * in under `ARM_COUNTS`, since a hand turns over on the way however near
 * it is), a pace that keeps the arm's bones inside the checks' limits, and
 * waits between.
 * A short air has no time for both trips: the arm then goes only as far
 * toward where it waits as the time allows, at the same pace, and is
 * still on the catch grips on time.
 */
export const HANDS_EARLY = 0.25;
const ARM_SPEED = 1.8;
const ARM_COUNTS = 0.35;

/** How an arm spends the air: counts to leave, counts to come back, when it starts back, and how far toward its wait it gets (0 to 1). */
function armTiming(
    [release, ready, caught]: [Reach, Reach, Reach],
    counts: number,
) {
    const far = (a: Reach, b: Reach) => Math.hypot(...sub(a.wrist, b.wrist));
    const free = Math.max(0, counts - HANDS_EARLY);
    // a short trip still turns the hand over: it takes `ARM_COUNTS` at least
    const [out, back] = [far(release, ready), far(ready, caught)].map((d) =>
        Math.max(ARM_COUNTS, d / ARM_SPEED),
    );
    const share = out + back > free ? free / (out + back) : 1;
    return {
        out: out * share,
        back: back * share,
        returns: free - back * share,
        share,
    };
}

/** Counts a toss's prep takes to leave the position before for its keys: from its start to its first key. */
function leaveCounts(move: GuardMove): number {
    // the position before gives way by the first key after the prep starts
    const first = move.keys.find((key) => key.at > -move.lead)?.at ?? 0;
    return first + move.lead;
}

/**
 * How far out of the position before a toss's prep is, `since` counts
 * after it started (0 to 1, in even time): all the way after
 * `leaveCounts`, whenever the prep starts.
 */
const goneBy = (move: GuardMove, since: number) =>
    clamped(since / leaveCounts(move));

/**
 * The pose a toss leaves the hands in: its release key, or with a prep too
 * short to leave the position before, as far toward it as the prep got.
 */
function releasePose(move: GuardMove, ctx: MoveContext): Pose {
    const release = poseOfKey(move.keys[move.keys.length - 1]);
    const gone = goneBy(move, prepCounts(move, ctx.prep));
    if (gone >= 1) return release;
    const from = poseOfHold(ctx.from);
    return gone > 0
        ? changePose(from, release, eased(gone), regripOf(move.family, gone))
        : from;
}

/** What a toss's natural time depends on: where it leaves from and lands, its number, and its prep. */
type TossOf = Pick<MoveContext, "from" | "to" | "turns" | "prep">;

/**
 * The heights a toss's balance point leaves from and lands at, for the
 * performer's body: its release (as far as its prep gets it) and its catch
 * position.
 */
function tossEnds(move: GuardMove, toss: TossOf): Ends {
    const balance = move.air?.balance ?? 0;
    const ctx = { ...toss, length: 1 };
    return [
        balancePoint(releasePose(move, ctx).frame, balance)[1],
        balancePoint(poseOfHold(toss.to).frame, balance)[1],
    ];
}

/**
 * The natural seconds in the air of `move`, a toss, thrown as `toss` says:
 * free fall for the rise its number's height asks of this release and
 * catch (`tossSeconds`).
 */
export const naturalSeconds = (move: GuardMove, toss: TossOf): number =>
    tossSeconds(
        tossTurns(move, toss.turns),
        tossEnds(move, toss),
        move.air?.peaks,
    );

/**
 * The counts `move`, a toss, takes at `secondsPerCount` thrown as `toss`
 * says: its natural length, whole, a count at least (`tossCounts`). The
 * length a toss is given when it is placed.
 */
export const naturalCounts = (
    move: GuardMove,
    toss: TossOf,
    secondsPerCount: number,
): number =>
    tossCounts(
        tossTurns(move, toss.turns),
        secondsPerCount,
        tossEnds(move, toss),
        move.air?.peaks,
    );

/**
 * The height nudge of `move`, a toss thrown as `toss` says, for `seconds`
 * in the air: its step (`nudgeStep`) against its natural time. What a
 * row's name and `MoveContext.nudge` carry in place of the seconds.
 */
export const nudgeOf = (
    move: GuardMove,
    toss: TossOf,
    seconds: number,
): number => nudgeStep(seconds, naturalSeconds(move, toss));

/**
 * The toss in the air at count `t` of `counts`: the piece on its arc into
 * the catch position `ctx.to`; the arms leave the release, wait
 * (`READY_ARMS`, or the move's own) and are on the catch position's grips
 * before it lands.
 */
function airPose(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    t: number,
    counts: number,
    drive: Drive | null,
): Pose {
    const release = releasePose(move, ctx);
    const caught = poseOfHold(ctx.to);
    const turns = tossTurns(move, ctx.turns);
    const ends: Ends = [
        balancePoint(release.frame, air.balance)[1],
        balancePoint(caught.frame, air.balance)[1],
    ];
    const frame = airFrame(
        air,
        turns,
        release.frame,
        caught.frame,
        riseFor(turns, ctx.nudge ?? 0, ends, air.peaks),
        t / counts,
    );
    const ready = air.ready ?? {};
    /** How far through a trip of `length` counts that started at `start` the arm is, eased. */
    const through = (start: number, length: number) =>
        length > 0 ? eased((t - start) / length) : t >= start ? 1 : 0;
    const hand = (side: Side) => {
        const waits = reachOfHand(ready[side] ?? READY_ARMS[side], frame, side);
        const time = armTiming([release[side], waits, caught[side]], counts);
        // each trip swings the arm about its shoulder
        const swung = swingReach(
            swingReach(
                release[side],
                waits,
                side,
                through(0, time.out) * time.share,
            ),
            caught[side],
            side,
            through(time.returns, time.back),
        );
        if (!drive) return swung;
        // carrying on from the drive, slowing to a stop
        const on = mul(drive.extra[side], follow(t));
        return { ...swung, wrist: inReach(add(swung.wrist, on), side) };
    };
    // An authored head pose (eyes off) eases in and out over at most a quarter count each way.
    const turn = Math.min(0.25, Math.max(0, counts - HANDS_EARLY) / 2);
    return {
        frame,
        right: hand("right"),
        left: hand("left"),
        // the eyes follow the piece by its height (`eyes.ts`), unless the move keeps its own head
        head:
            air.eyes === false
                ? mixHead(
                      mixHead(release.head, ready.head, through(0, turn)),
                      caught.head,
                      through(counts - HANDS_EARLY - turn, turn),
                  )
                : trackedHead(
                      release.head,
                      ready.head,
                      caught.head,
                      balancePoint(frame, air.balance)[1],
                      peakOf(turns, air.peaks),
                      t,
                      counts,
                  ),
        on: { right: false, left: false },
    };
}

/**
 * The prep as its keys have it at count `t` (after -`prep`, up to 0): out of the position
 * before and through the keys to the release. A prep shorter than the lead
 * keeps its end and drops its start: the keys play in their own time, and
 * the performer leaves the position for them over the same counts a whole
 * prep takes to (`leaveCounts`), starting when the short prep does. So a
 * toss a count behind a catch goes from the catch position straight into a
 * quick dip and throw; with less time than it takes to leave the position,
 * the toss is released that far out of it.
 */
function keyedPrepPose(
    move: GuardMove,
    ctx: MoveContext,
    t: number,
    prep: number,
): Pose {
    const track = trackPose(move.keys, t);
    const gone = goneBy(move, t + prep);
    if (gone >= 1) return track;
    return changePose(
        poseOfHold(ctx.from),
        track,
        eased(gone),
        regripOf(move.family, gone),
    );
}

/**
 * The drive: the last `DRIVE` counts of a toss's prep (or all of a shorter
 * one), where the hands put into the piece the speed it flies off with.
 * The keys alone leave the hands at the even pace they are written at, and
 * the air starts at its own (a rifle 4 turns five times faster and rises
 * twenty times faster a sample after the release than a sample before it),
 * so the piece looked pushed in midair. Over the drive the keys' time
 * first gathers, then runs ahead (`warp`), so the piece turns faster up to
 * the release; and the hands and piece sink a little and lift through it
 * (`lift`), so the piece leaves rising. A bigger number flies faster, so
 * its drive is harder: the throw says how big it is before it leaves the
 * hands. Neither changes the release pose, the air or the catch.
 */
const DRIVE = 0.5;
/**
 * The share of the air's turn and rise the piece leaves the hands with.
 * Under 1: a whole match would need a wrist to snap round faster than a
 * performer's does; the rest reads as the release itself.
 */
const DRIVE_SHARE = 0.6;
/**
 * The most the drive speeds the keys' time up at the release: so much and
 * the slowest part of the gather still runs at a third of their pace (the
 * warp below stays in order up to 3).
 */
const MAX_WARP = 2;
/** The deepest the hands sink before they lift, meters (about 5 inches). */
const MAX_SINK = 0.12;
/** How far below 0 the drive's shape goes, at two thirds of the way through: `shape(2 / 3)`. */
const SHAPE_LOW = 4 / 27;
/** 0 and level at the start, 0 at the end with a slope of 1: under 0 between. */
const shape = (u: number) => u * u * (u - 1);
/**
 * Counts the wrists carry on for after the release with the speed they
 * left it with (`Drive.extra`), slowing to a stop: the follow-through.
 * Without it a driven hand would stop dead on the release.
 */
const FOLLOW = 0.25;
/** How far along the follow-through has taken a wrist at count `t` of the air, in counts of its release speed: rising with a slope of 1, back to 0 at `FOLLOW`. */
const follow = (t: number) => (t >= FOLLOW ? 0 : t * (1 - t / FOLLOW) ** 2);
/** `wrist`, or as far toward it as `side`'s arm reaches. */
function inReach(wrist: Vec3, side: Side): Vec3 {
    const shoulder = SHOULDER[side];
    const d = sub(wrist, shoulder);
    const far = Math.hypot(...d);
    return far > ARM_LENGTH ? add(shoulder, mul(d, ARM_LENGTH / far)) : wrist;
}
/** A sample's length for the speeds below, counts. */
const STEP = 1 / 120;

/** Whether a toss's drive moves `side`'s hand (`GuardMove.air.drive`). */
const drives = (air: Air | undefined, side: Side): boolean =>
    side === "right" || air?.drive !== "right";

interface Drive {
    /** Counts of drive, ending at the release. */
    counts: number;
    /** How much the keys' time runs ahead at the release, beyond their own pace. */
    warp: number;
    /** The hands' and piece's upward speed through the release, meters a count, beyond the keys'. */
    lift: number;
    /**
     * Each wrist's speed at the release, meters a count: what it carries
     * on with into the air (`FOLLOW`).
     */
    extra: Record<Side, Vec3>;
}

/**
 * The most the drive may move a wrist or the piece, or turn the piece, in
 * a sixtieth of a count, and speed any of those up from one sixtieth to the
 * next: a margin under the move checks' limits (0.085 m, 0.13 m, 17
 * degrees; 0.01 m and 1.5 degrees), whatever the number.
 */
const WRIST_STEP = 0.075;
const PIECE_STEP = 0.11;
const TURN_STEP = 15;
const STEP_JUMP = 0.008;
const TURN_JUMP = 1.2;
const DEGREES = 180 / Math.PI;
/**
 * The most the drive may swing a wrist round its shoulder in a sixtieth of
 * a count, degrees. A wrist going past close to its shoulder swings fast,
 * and the upper arm turns faster still: the baked arms are held to 40
 * degrees a thirtieth of a count (`guardArms.test.ts`), and a drive at 16
 * here turned one 44.
 */
const SWING_STEP = 12;
/** How near straight the follow-through may take an arm, meters from its shoulder: a centimeter short. */
const STRAIGHT = ARM_LENGTH - 0.01;
/** The angle between `a` and `b`, radians. */
function angleApart(a: Vec3, b: Vec3): number {
    const [la, lb] = [Math.hypot(...a), Math.hypot(...b)];
    if (la < 1e-9 || lb < 1e-9) return 0;
    return Math.acos(Math.min(1, Math.max(-1, dot(a, b) / (la * lb))));
}
/** Where through the drive the sink is checked against the arms' reach. */
const SINK_CHECKS = [0.3, 0.45, 0.6, 0.67, 0.75, 0.85, 0.95];

/** How far a wrist at `wrist` can go straight down and stay in reach of `shoulder`, meters. */
function roomBelow(wrist: Vec3, shoulder: Vec3): number {
    const [x, y, z] = sub(wrist, shoulder);
    const across = ARM_LENGTH * ARM_LENGTH - x * x - z * z;
    return across <= 0 ? 0 : Math.max(0, y + Math.sqrt(across));
}

/** The steps the drive is checked at, counts: the move checks' sample. */
const CHECK_STEP = 1 / 60;

const driveCache = new WeakMap<MoveContext, Map<string, Drive | null>>();

/** The drive of a toss thrown as `ctx` says, with `prep` counts of prep (`DRIVE`). */
function driveOf(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    prep: number,
): Drive | null {
    const key = `${move.id} ${prep}`;
    let known = driveCache.get(ctx);
    if (!known) driveCache.set(ctx, (known = new Map()));
    if (!known.has(key)) known.set(key, workOutDrive(move, air, ctx, prep));
    return known.get(key)!;
}

/** A drive at full strength, before the arms' limits cut it (`workOutDrive`). */
interface FullDrive {
    counts: number;
    warp: number;
    lift: number;
    /** 1 for each hand the lift moves, 0 for one it doesn't. */
    lifts: Record<Side, number>;
    /** Each wrist's speed coming into the release on the keys alone, meters a count. */
    keyed: Record<Side, Vec3>;
}

/**
 * The drive the throw asks for: the keys' time warped toward `DRIVE_SHARE`
 * of the air's turn, never rising faster than the piece flies off, and the
 * rest of that share of its rise lifted, no deeper than the arms reach
 * down to and `MAX_SINK`.
 */
function fullDrive(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    prep: number,
    counts: number,
): FullDrive {
    const keyed = (t: number) => keyedPrepPose(move, ctx, t, prep);
    const [before, release] = [keyed(-STEP), keyed(0)];
    const length = playedLength(move, ctx.length);
    const turns = tossTurns(move, ctx.turns);
    // the keys' turn and rise per count, coming into the release
    const keyedTurn = angleBetween(before.frame.q, release.frame.q) / STEP;
    const height = (p: Pose) => balancePoint(p.frame, air.balance)[1];
    const keyedRise = (height(release) - height(before)) / STEP;
    // the air's, leaving it
    const ends: Ends = [height(release), height(poseOfHold(ctx.to))];
    const rise = riseFor(turns, ctx.nudge ?? 0, ends, air.peaks);
    const airTurn = (2 * Math.PI * Math.abs(turns)) / length;
    const airRise = (ends[1] - ends[0] + 4 * rise) / length;
    let warp =
        keyedTurn > 1e-6
            ? Math.min(
                  MAX_WARP,
                  Math.max(0, (DRIVE_SHARE * airTurn) / keyedTurn - 1),
              )
            : 0;
    if (keyedRise > 1e-6)
        warp = Math.min(warp, Math.max(0, airRise / keyedRise - 1));
    let lift = Math.max(0, DRIVE_SHARE * airRise - (1 + warp) * keyedRise);
    for (const u of SINK_CHECKS) {
        const pose = keyed(-counts * (1 - u) + warp * counts * shape(u));
        const depth = -shape(u) * counts;
        for (const side of SIDES.filter((s) => drives(air, s)))
            lift = Math.min(
                lift,
                roomBelow(pose[side].wrist, SHOULDER[side]) / depth,
            );
    }
    lift = Math.min(lift, MAX_SINK / (SHAPE_LOW * counts));
    const wristSpeed = (side: Side) =>
        mul(sub(release[side].wrist, before[side].wrist), 1 / STEP);
    return {
        counts,
        warp,
        lift,
        keyed: { right: wristSpeed("right"), left: wristSpeed("left") },
        lifts: { right: 1, left: drives(air, "left") ? 1 : 0 },
    };
}

/** `share` (0 to 1) of a full drive. */
function shareOf(full: FullDrive, share: number): Drive {
    const [warp, lift] = [full.warp * share, full.lift * share];
    // each wrist's speed at the release: the keys', run faster by the warp, and the lift
    const extra = (side: Side): Vec3 =>
        add(mul(full.keyed[side], 1 + warp), [0, lift * full.lifts[side], 0]);
    return {
        counts: full.counts,
        warp,
        lift,
        extra: { right: extra("right"), left: extra("left") },
    };
}

/** The most each sample's step may be, and grow by from the one before: both wrists, the piece, its turn, both arms' swing. */
const FASTEST = [
    WRIST_STEP,
    WRIST_STEP,
    PIECE_STEP,
    TURN_STEP,
    SWING_STEP,
    SWING_STEP,
];
const STEEPEST = [
    STEP_JUMP,
    STEP_JUMP,
    STEP_JUMP,
    TURN_JUMP,
    Infinity,
    Infinity,
];

/** A sample's steps from `a` to `b`, as `FASTEST` lists them; the piece's count only in the hand. */
function stepsBetween(a: Pose, b: Pose, inHand: boolean): number[] {
    const fromShoulder = (p: Pose, side: Side) =>
        sub(p[side].wrist, SHOULDER[side]);
    return [
        ...SIDES.map((side) =>
            Math.hypot(...sub(b[side].wrist, a[side].wrist)),
        ),
        inHand ? Math.hypot(...sub(b.frame.o, a.frame.o)) : 0,
        inHand ? angleBetween(a.frame.q, b.frame.q) * DEGREES : 0,
        // how far each wrist swings round its shoulder: the upper arm turns with it
        ...SIDES.map(
            (side) =>
                angleApart(fromShoulder(a, side), fromShoulder(b, side)) *
                DEGREES,
        ),
    ];
}

/**
 * Whether the arms can give `drive`: through the drive and the
 * follow-through no step over `FASTEST` or growing by more than
 * `STEEPEST`, and no arm straighter than `STRAIGHT` that `ownReach` (the
 * follow-through's arms without a drive) doesn't have.
 */
function armsCanGive(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    prep: number,
    drive: Drive,
    ownReach: readonly Record<Side, number>[],
): boolean {
    const length = playedLength(move, ctx.length);
    const steps = Math.ceil(drive.counts / CHECK_STEP);
    const inHand = Array.from({ length: steps + 2 }, (_, i) =>
        prepPose(move, ctx, (i - steps - 1) * CHECK_STEP, prep, drive),
    );
    const inAir = ownReach.map((_, i) =>
        airPose(move, air, ctx, (i + 1) * CHECK_STEP, length, drive),
    );
    const poses = [...inHand, ...inAir];
    const all = poses
        .slice(1)
        .map((pose, i) => stepsBetween(poses[i], pose, i + 1 < inHand.length));
    const smooth = all.every((step, i) =>
        step.every(
            (v, k) =>
                v <= FASTEST[k] &&
                (i === 0 || v - all[i - 1][k] <= STEEPEST[k]),
        ),
    );
    // a straight arm has no elbow to bend
    const bent = inAir.every((pose, i) =>
        SIDES.every(
            (side) =>
                Math.hypot(...sub(pose[side].wrist, SHOULDER[side])) <=
                Math.max(ownReach[i][side], STRAIGHT),
        ),
    );
    return smooth && bent;
}

/**
 * The drive of a toss thrown as `ctx` says, with `prep` counts of prep:
 * the full drive the throw asks for (`fullDrive`), or as much of it as the
 * arms can give (`armsCanGive`). Null with no prep, for a toss without
 * one (`air.drive`), or when the arms can give none of it.
 */
function workOutDrive(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    prep: number,
): Drive | null {
    const counts = Math.min(DRIVE, prep);
    if (counts <= 0 || air.drive === false) return null;
    const full = fullDrive(move, air, ctx, prep, counts);
    const length = playedLength(move, ctx.length);
    const ownReach = Array.from(
        { length: Math.ceil(FOLLOW / CHECK_STEP) + 1 },
        (_, i): Record<Side, number> => {
            const own = airPose(
                move,
                air,
                ctx,
                (i + 1) * CHECK_STEP,
                length,
                null,
            );
            return {
                right: Math.hypot(...sub(own.right.wrist, SHOULDER.right)),
                left: Math.hypot(...sub(own.left.wrist, SHOULDER.left)),
            };
        },
    );
    const gives = (share: number) =>
        armsCanGive(move, air, ctx, prep, shareOf(full, share), ownReach);
    if (gives(1)) return shareOf(full, 1);
    let [low, high] = [0, 1];
    for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        if (gives(mid)) low = mid;
        else high = mid;
    }
    return low > 0 ? shareOf(full, low) : null;
}

/**
 * The prep at count `t` (after -`prep`, up to 0), driven: its keys'
 * (`keyedPrepPose`), and over the drive their time warped and the whole
 * pose lifted (`driveOf`).
 */
function prepPose(
    move: GuardMove,
    ctx: MoveContext,
    t: number,
    prep: number,
    drive: Drive | null,
): Pose {
    if (!drive || t <= -drive.counts) return keyedPrepPose(move, ctx, t, prep);
    const u = 1 + t / drive.counts;
    const pose = keyedPrepPose(
        move,
        ctx,
        t + drive.warp * drive.counts * shape(u),
        prep,
    );
    const up: Vec3 = [0, drive.lift * drive.counts * shape(u), 0];
    const lifted = (r: Reach): Reach => ({ ...r, wrist: add(r.wrist, up) });
    return {
        ...pose,
        frame: { ...pose.frame, o: add(pose.frame.o, up) },
        right: lifted(pose.right),
        left: drives(move.air, "left") ? lifted(pose.left) : pose.left,
    };
}

function sampleToss(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    t: number,
): MoveSample {
    const length = playedLength(move, ctx.length);
    const prep = prepCounts(move, ctx.prep);
    const inAir = t > 0 && t < length;
    const sample = (hold: Hold, on: Pose["on"]): MoveSample => ({
        hold,
        inAir,
        on,
        turnRate: inAir ? tossTurns(move, ctx.turns) / length : 0,
        plane: air.plane,
    });
    const posed = (pose: Pose) => sample(holdOfPose(pose, ctx.to), pose.on);
    if (t <= -prep) return sample(ctx.from, poseOfHold(ctx.from).on);
    // caught: exactly the catch position, and nothing after
    if (t >= length) return sample(ctx.to, poseOfHold(ctx.to).on);
    if (t <= 0)
        return posed(
            prepPose(move, ctx, t, prep, driveOf(move, air, ctx, prep)),
        );
    return posed(
        airPose(move, air, ctx, t, length, driveOf(move, air, ctx, prep)),
    );
}

/** A blend between two poses that may both be moving: at count `x`, the two poses, how far between them, and how a hand goes round the piece on the way. */
type Blend = (
    x: number,
) => [from: Pose, to: Pose, u: number, regrip: Regrip | undefined];
/** How many points of a blend are tried to see whether a hand can stay on the piece through it. */
const BLEND_STEPS = 16;

/** Whether `side`'s hand, carried by the piece through the blend from count `start` to `end`, stays within reach. */
function staysInReach(
    blend: Blend,
    [start, end]: [number, number],
    side: Side,
): boolean {
    const lengthAt = (x: number) =>
        reachLength(changePose(...blend(x))[side], side);
    // within the arm's length, or no further than it already is at one end
    const limit = Math.max(ARM_LENGTH, lengthAt(start), lengthAt(end));
    for (let i = 1; i < BLEND_STEPS; i++)
        if (lengthAt(start + ((end - start) * i) / BLEND_STEPS) > limit + 1e-9)
            return false;
    return true;
}

/**
 * The blend at count `t`, hand by hand. A hand the piece can carry all the
 * way within reach stays on the piece. One it would take out of reach
 * (a flag's pole dropping through the hands) lets go instead: its wrist
 * goes straight through body space from where the one pose has it to
 * where the other does, which never leaves reach when both ends are in
 * it, and it holds the piece again when the blend is over.
 */
function blendPose(blend: Blend, span: [number, number], t: number): Pose {
    const [from, to, u, regrip] = blend(t);
    const pose = changePose(from, to, u, regrip);
    for (const side of SIDES) {
        if (staysInReach(blend, span, side)) continue;
        pose[side] = mixReach(from[side], to[side], side, u);
        pose.on = { ...pose.on, [side]: false };
    }
    return pose;
}

/** Counts a spin takes to leave the position before it, and to reach the one after. */
const SPIN_BLEND = 0.25;
/** Half the span the spin's turn rate is measured over, counts. */
const RATE_STEP = 1 / 128;

/** How fast the loop's keys turn the piece at count `t` of the loop, turns per count. */
function loopRate(
    move: GuardMove,
    loop: number,
    plane: Plane,
    t: number,
): number {
    const at = (x: number) =>
        trackPose(move.keys, ((x % loop) + loop) % loop).frame.q;
    const step = compose(at(t + RATE_STEP), conj(at(t - RATE_STEP)));
    return turnsIn(plane, step) / (2 * RATE_STEP);
}

/** How far apart two turns are, degrees from -180 to 180: a turn of 180 and one of -180 are the same turn. */
const turnApart = (a: number, b: number): number =>
    ((((a - b) % 360) + 540) % 360) - 180;

/** Whether two holds pose the arms and the piece the same, to a hundredth of a millimeter and a thousandth of a degree of the hands' turn. */
function sameHold(a: Hold, b: Hold): boolean {
    const near = (x: Vec3, y: Vec3) => Math.hypot(...sub(x, y)) < 1e-5;
    return (
        near(a.instrument.origin, b.instrument.origin) &&
        near(a.instrument.bellAxis, b.instrument.bellAxis) &&
        near(a.instrument.capsAxis, b.instrument.capsAxis) &&
        SIDES.every(
            (side) =>
                near(a[side].wrist, b[side].wrist) &&
                near(a[side].elbow, b[side].elbow) &&
                near(a[side].fingers, b[side].fingers) &&
                // the sabre's two flats differ only in how the hands are turned
                Math.abs(
                    turnApart(a[side].handTurn ?? 0, b[side].handTurn ?? 0),
                ) < 1e-3,
        )
    );
}

/** The counts a list of keys that runs from 0 takes. */
const spanOf = (keys: readonly MoveKey[]) => keys[keys.length - 1].at;

/** How fast `keys` turn the piece at count `x` of them, turns per count: measured inside them, so it is whole at their two ends too. */
function trackRate(keys: readonly MoveKey[], plane: Plane, x: number): number {
    const [from, to] = [
        Math.max(0, x - RATE_STEP),
        Math.min(spanOf(keys), x + RATE_STEP),
    ];
    if (!(to > from)) return 0;
    const step = compose(
        trackPose(keys, to).frame.q,
        conj(trackPose(keys, from).frame.q),
    );
    return turnsIn(plane, step) / (to - from);
}

/** Whether `hold` poses the arms and the piece as `key` does (`sameHold`), `key` taken as a hold like `like`. */
const isKeyPose = (hold: Hold, key: MoveKey, like: Hold) =>
    sameHold(hold, holdOfPose(poseOfKey(key), like));

/** What is left of a cue of `length` after the changes and ways at its ends, counts. */
const roomBetween = (
    length: number,
    changeIn: number,
    changeOut: number,
    wayIn?: readonly MoveKey[],
    wayOut?: readonly MoveKey[],
) =>
    length -
    changeIn -
    changeOut -
    (wayIn ? spanOf(wayIn) : 0) -
    (wayOut ? spanOf(wayOut) : 0);

/** Whole loops of `loop` counts that fit in `room`; none for a spin without a loop. */
const loopsIn = (room: number, loop: number) =>
    loop > 0 ? Math.floor(room / loop + 1e-9) : 0;

/**
 * How a spin that enters (`GuardMove.enters`) spends a cue: a change of
 * position at an end that needs one, a way in and a way out at an end that
 * has one (`GuardMove.ways`), and whole loops between.
 */
interface SpinPlan {
    /** Counts of each end's change of position; 0 at an end without one. */
    changeIn: number;
    changeOut: number;
    /** The way in's keys and the way out's, at an end that has one. */
    wayIn?: readonly MoveKey[];
    wayOut?: readonly MoveKey[];
    /** Whole loops between. */
    loops: number;
    /** For a sustained spin, the exact span shared by all its whole loops. */
    loopSpan?: number;
    /**
     * A way that is the only one and meets the loop partway
     * (`SpinWays.positions[].inAlone`, `outAlone`): the count of the loop
     * a way in joins it at, the rest of that loop playing after it; the
     * count a way out leaves it at, the loop playing from its start to
     * there before it; and the counts the spin stands in its first key
     * before it turns, so a way out ends on the cue's last click.
     */
    joins?: number;
    leaves?: number;
    waits?: number;
}

function spinPlan(
    move: GuardMove,
    enters: number,
    { length, from, to }: Pick<MoveContext, "length" | "from" | "to">,
): SpinPlan {
    const loop = move.loop ?? 0;
    const is = (hold: Hold, key: MoveKey) => isKeyPose(hold, key, to);
    const [fromHome, toHome] = [is(from, move.keys[0]), is(to, move.keys[0])];
    // a change at each end that needs one, each half the cue at most
    const change = Math.min(enters, length / 2);
    const plan = (ways: GuardMove["ways"]): SpinPlan | null => {
        const wayIn = fromHome
            ? undefined
            : ways?.positions.find((way) => is(from, way.in[0]))?.in;
        const wayOut = toHome
            ? undefined
            : ways?.positions.find((way) => is(to, way.out[way.out.length - 1]))
                  ?.out;
        const changeIn = fromHome || wayIn ? 0 : change;
        const changeOut = toHome || wayOut ? 0 : change;
        const room = roomBetween(length, changeIn, changeOut, wayIn, wayOut);
        if (room < -1e-9) return null;
        const loops = loopsIn(room, loop);
        // One way and no loop beside it: nothing takes the piece between
        // the handover and the first key's own position at the other end.
        if (loops === 0 && ((wayIn && toHome) || (wayOut && fromHome)))
            return null;
        // a sustained move spreads its whole loops over all of the room
        const loopSpan = move.fills && loops > 0 ? room : undefined;
        return { changeIn, changeOut, wayIn, wayOut, loops, loopSpan };
    };
    // with no room for its ways it changes in and out, which always fits
    return (move.ways && plan(move.ways)) || plan(undefined)!;
}

/**
 * Counts a spin without `enters` takes to change between `hold` and its
 * first key's pose, for a position too far from its loop for the
 * quarter-count blend (`GuardMove.entersFor`); 0 for any other.
 */
const farChange = (move: GuardMove, hold: Hold): number =>
    move.entersFor?.[hold.state] ?? 0;

/**
 * How a spin without `enters` that has ways (`GuardMove.ways`) spends a
 * cue out of or into a position one of them is for: that way at that end,
 * and at the other end what a spin without ways has there, a plain change
 * (`GuardMove.entersFor`, each half the cue at most) or the quarter-count
 * blend (`changeIn`/`changeOut` 0). Null when neither end has a way, or
 * the cue has no room for them: then it plays as a spin without ways.
 */
function waySpinPlan(
    move: GuardMove,
    { length, from, to }: Pick<MoveContext, "length" | "from" | "to">,
): SpinPlan | null {
    const ways = move.ways;
    if (!ways || move.enters !== undefined) return null;
    const loop = move.loop ?? 0;
    const is = (hold: Hold, key: MoveKey) => isKeyPose(hold, key, to);
    const [goesIn, goesOut] = [
        ways.positions.find((way) => is(from, way.in[0])),
        ways.positions.find((way) => is(to, way.out[way.out.length - 1])),
    ];
    if (!goesIn && !goesOut) return null;
    const changeIn = goesIn ? 0 : Math.min(farChange(move, from), length / 2);
    const changeOut = goesOut ? 0 : Math.min(farChange(move, to), length / 2);
    // the only way, meeting the loop partway: the rest of that loop beside it
    const alone = goesIn && goesOut ? undefined : (goesIn ?? goesOut);
    if (alone === goesIn && goesIn?.inAlone) {
        const { keys, joins } = goesIn.inAlone;
        const room = length - changeOut - spanOf(keys) - (loop - joins);
        if (room < -1e-9) return null;
        const loops = loopsIn(room, loop);
        return { changeIn, changeOut, wayIn: keys, loops, joins };
    }
    if (alone === goesOut && goesOut?.outAlone) {
        const { keys, leaves } = goesOut.outAlone;
        const room = length - changeIn - spanOf(keys) - leaves;
        if (room < -1e-9) return null;
        const loops = loopsIn(room, loop);
        const waits = Math.max(0, room - loops * loop);
        return { changeIn, changeOut, wayOut: keys, loops, leaves, waits };
    }
    const [wayIn, wayOut] = [goesIn?.in, goesOut?.out];
    const room = roomBetween(length, changeIn, changeOut, wayIn, wayOut);
    if (room < -1e-9) return null;
    return { changeIn, changeOut, wayIn, wayOut, loops: loopsIn(room, loop) };
}

/**
 * The counts a spin needs to turn one whole loop out of `from` and back
 * into `to`. Without `enters` that is its loop, or as many of them as it
 * takes to show from a far position (`GuardMove.wholeLoops`), and a
 * change's counts at an end that has one (`GuardMove.entersFor`); with a
 * way at either end (`GuardMove.ways`) the ways' own turns stand for the
 * loop, so it is the ways' counts and the other end's change. A spin that enters adds a
 * change of `enters` counts at each end that is not its first key's own
 * position (`sampleEnteredSpin`): a cone out of front angle is its 4
 * counts, out of carry 5. An end with a way (`GuardMove.ways`) takes the
 * way's counts instead, and the way's own turn then stands for the loop,
 * unless the other end is the first key's own position: the rifle's left
 * spin is 2 counts over right flat (in and out), and 2 from right flat
 * into left flat (in and one loop). Not whole: the editor rounds it up to
 * the counts a cue takes. 0 for a toss.
 */
export function wholeLoopCounts(
    move: GuardMove,
    { from, to }: Pick<MoveContext, "from" | "to">,
): number {
    if (move.kind !== "spin") return 0;
    const loop = move.loop ?? 0;
    if (move.enters === undefined) {
        // long enough for any way, so the plan says which ends have one
        const ways = waySpinPlan(move, { length: 1e6, from, to });
        if (!ways) {
            const loops = Math.max(
                1,
                ...[from, to].map((h) => move.wholeLoops?.[h.state] ?? 1),
            );
            return loops * loop + farChange(move, from) + farChange(move, to);
        }
        return (
            (ways.wayIn ? spanOf(ways.wayIn) : farChange(move, from)) +
            (ways.wayOut ? spanOf(ways.wayOut) : farChange(move, to)) +
            // the part of a loop beside a way that meets it partway
            (ways.joins === undefined ? 0 : loop - ways.joins) +
            (ways.leaves ?? 0)
        );
    }
    const enters = move.enters;
    // long enough for any way, so the plan says which ends have one
    const { changeIn, changeOut, wayIn, wayOut } = spinPlan(move, enters, {
        length: 1e6,
        from,
        to,
    });
    const ends =
        (wayIn ? spanOf(wayIn) : changeIn > 0 ? enters : 0) +
        (wayOut ? spanOf(wayOut) : changeOut > 0 ? enters : 0);
    const turnsInWays =
        (wayIn || wayOut) && (wayIn ? changeOut > 0 || wayOut : changeIn > 0);
    return ends + (turnsInWays ? 0 : loop);
}

/** What a planned spin plays: each loop's keys, and the poses its turning starts from and ends in. */
function spinTracks(
    move: GuardMove,
    {
        wayIn,
        wayOut,
        loops,
        joins,
        leaves,
    }: Pick<SpinPlan, "wayIn" | "wayOut" | "loops" | "joins" | "leaves">,
) {
    const first = poseOfKey(move.keys[0]);
    // a way that meets the loop partway: the loops beside it are the loop's own, from its first key and to it
    if (joins !== undefined || leaves !== undefined)
        return {
            loopKeys: () => move.keys,
            begins: wayIn ? poseOfKey(wayIn[0]) : first,
            settles: wayOut ? poseOfKey(wayOut[wayOut.length - 1]) : first,
        };
    const ways = move.ways;
    /** The keys of loop `i` of the cue's: its own, or beside a way the ones that start or end at the handover. */
    const loopKeys = (i: number) => {
        const [starts, ends] = [wayIn && i === 0, wayOut && i === loops - 1];
        if (!ways || !(starts || ends)) return move.keys;
        return starts && ends
            ? ways.betweenHandovers
            : starts
              ? ways.fromHandover
              : ways.toHandover;
    };
    // the poses the turning starts from and ends in
    const begins = wayIn
        ? poseOfKey(wayIn[0])
        : loops > 0
          ? poseOfKey(loopKeys(0)[0])
          : wayOut
            ? poseOfKey(wayOut[0])
            : first;
    const lastKey = (keys: readonly MoveKey[]) => keys[keys.length - 1];
    const settles = wayOut
        ? poseOfKey(lastKey(wayOut))
        : loops > 0 && loopKeys(loops - 1) !== move.keys
          ? poseOfKey(lastKey(loopKeys(loops - 1)))
          : loops === 0 && wayIn
            ? poseOfKey(lastKey(wayIn))
            : first;
    return { loopKeys, begins, settles };
}

/** A spin's sample: never in the air. */
const spinSample = (
    hold: Hold,
    on: Pose["on"],
    turnRate: number,
    plane: Plane,
): MoveSample => ({ hold, inAir: false, on, turnRate, plane });

/**
 * A spin's change of position at an end that has one: out of `ctx.from`
 * into `begins` over its first `changeIn` counts, or out of `settles` into
 * `ctx.to` over its last `changeOut`. Null between the two.
 */
function endChange(
    ctx: MoveContext,
    [changeIn, changeOut]: [number, number],
    begins: Pose,
    settles: Pose,
    t: number,
): { hold: Hold; on: Pose["on"] } | null {
    const ends = ctx.length - changeOut;
    if (t < changeIn)
        return changeSample(ctx.from, holdOfPose(begins, ctx.to), t / changeIn);
    if (t > ends)
        return changeSample(
            holdOfPose(settles, ctx.to),
            ctx.to,
            (t - ends) / changeOut,
        );
    return null;
}

/**
 * A spin's pose at count `t` of a cue of `length`: what `turning` plays,
 * blended out of `from` over the first `blend` counts when `blendIn`, and
 * into `to` over the last when `blendOut` (`blendPose`).
 */
function blendedEnds(
    family: string,
    [from, to]: [Pose, Pose],
    turning: (x: number) => Pose,
    {
        blend,
        length,
        blendIn,
        blendOut,
    }: {
        blend: number;
        length: number;
        blendIn: boolean;
        blendOut: boolean;
    },
    t: number,
): Pose {
    if (blendIn && t < blend)
        return blendPose(
            (x) => [
                from,
                turning(x),
                eased(x / blend),
                regripOf(family, clamped(x / blend)),
            ],
            [0, blend],
            t,
        );
    if (blendOut && t > length - blend)
        return blendPose(
            (x) => [
                turning(x),
                to,
                eased((x - (length - blend)) / blend),
                regripOf(family, clamped((x - (length - blend)) / blend)),
            ],
            [length - blend, length],
            t,
        );
    return turning(t);
}

/**
 * The counts a spin slides in over (`GuardMove.slidesIn`) when `turns`
 * counts of its loop's own turning follow the first click: its own, or
 * half of those. 0 for a spin that does not slide in.
 */
const slideCounts = (move: GuardMove, turns: number): number => {
    const counts = move.slidesIn
        ? Math.min(move.slidesIn.counts, turns / 2)
        : 0;
    return counts >= 1 ? counts : 0;
};

/**
 * How far into its loop a spin that slides in is, as a share of the slide
 * (`slide`, 0 to 1 of it): from three quarters of the loop's rate at the
 * first click, gathering to the loop's own at the slide's end, where it is
 * as far in as the loop would have been. At most a twelfth over the loop's
 * rate, two thirds of the way.
 */
const slid = (slide: number) =>
    0.75 * slide + 0.5 * slide * slide - 0.25 * slide ** 3;

/**
 * Counts the hand that is not a slide's pivot takes to go from what the
 * position has it doing to what the loop does: half a count. Over three
 * eighths, out of left shoulder, the left upper arm turned 43 degrees in a
 * baked sample (limit 40); over a quarter the wrist went 0.085 m in one.
 */
const FREE_SLIDE = 0.5;

/**
 * How far a slide in has brought the point the pivot hand works at from
 * where the position's piece would have it to the loop's, at `share` of
 * the slide: a quarter of the way an eighth in, most of it by the middle,
 * so the other hand can reach the piece when the loop has it take it, and
 * coming to rest on the loop's at the end, so the piece meets the loop's
 * rate there. Even (`eased`), the left hand was 0.49 m from its shoulder
 * taking the pole out of flat left and left angle in a 4-count spin (out
 * of reach).
 */
const settled = (share: number) => eased(1 - (1 - clamped(share)) ** 3);

/**
 * `settled` for the angle of a piece that starts ahead of the loop, whose
 * lead must go more slowly than the loop turns or it turns backward:
 * evenly over a 1-count slide, and sooner in a longer one, where the other
 * hand takes the piece earlier in it. At `settled`'s own pace the pole went
 * backward out of flat left in a 2-count spin; evenly over two counts, the
 * left hand was out of reach there and the left arm flipped over coming up
 * from silk down.
 */
const yielded = (share: number, counts: number) =>
    eased(1 - (1 - clamped(share)) ** ((3 * counts - 1) / 2));

/** Turns a position's piece must be past the loop's first key, the loop's way, for a slide in to take it as ahead: a hundredth. */
const AHEAD = 0.01;

/**
 * A spin's pose and turn rate at count `t` of its slide in
 * (`GuardMove.slidesIn`) of `counts`, out of `from`, `turning` giving the
 * loop's pose at a count of the turning. The position's piece is carried
 * round with the loop's turn so far, about where the pivot hand holds it,
 * and changes into the loop's at the same point of the loop, so it is in
 * the loop's place only at the slide's end. The point of the piece the
 * loop's pivot hand holds goes at `settled`'s pace, for the hands to reach
 * it, and so does the piece's angle, unless the position has the piece
 * ahead of the loop (flat left and left angle): `yielded`. Each hand goes
 * from what the position has it doing to what the loop has it doing
 * (`slidHand`): the pivot hand with the piece, the other over half a
 * count (`FREE_SLIDE`).
 */
function slidePose(
    move: GuardMove,
    from: Pose,
    turning: (x: number) => Pose,
    counts: number,
    t: number,
): { pose: Pose; rate: number } {
    const pivotSide = move.slidesIn?.pivot ?? "right";
    const first = turning(0);
    const loopAt = (x: number) => turning(counts * slid(clamped(x / counts)));
    /** Where the pivot hand's middle holds `pose`'s piece, on its axis. */
    const gripOf = ({ frame, [pivotSide]: hand }: Pose): Vec3 => {
        const axis = rotate(frame.q, [0, 0, 1]);
        const middle = add(hand.wrist, mul(hand.fingers, PALM));
        return add(frame.o, mul(axis, dot(sub(middle, frame.o), axis)));
    };
    const plane = move.plane ?? "toaster";
    const pivot = gripOf(from);
    // the point of the piece the loop's pivot hand holds, in the piece's own frame
    const held = toFrame(first.frame, gripOf(first));
    const turnedBy = (loop: Pose) => compose(loop.frame.q, conj(first.frame.q));
    const lead = turnsIn(plane, compose(from.frame.q, conj(first.frame.q)));
    const pace = (share: number) =>
        lead > AHEAD ? yielded(share, counts) : settled(share);
    /** The piece's turn at count `x`, the loop at `loop` there. */
    const turnAt = (x: number, loop: Pose) =>
        slerp(
            compose(turnedBy(loop), from.frame.q),
            loop.frame.q,
            pace(x / counts),
        );
    const loop = loopAt(t);
    const u = eased(t / counts);
    const along = settled(t / counts);
    const q = turnAt(t, loop);
    const point = lerp(
        add(
            pivot,
            rotate(turnedBy(loop), sub(toBody(from.frame, held), pivot)),
        ),
        toBody(loop.frame, held),
        along,
    );
    const frame: Frame = { o: sub(point, rotate(q, held)), q };
    const hand = (side: Side) =>
        slidHand(side, [from, loop], frame, {
            u: side === pivotSide ? along : eased(t / FREE_SLIDE),
            carries: side === pivotSide && from.on[side],
            held: heldShare(from.on[side], (x) => loopAt(x).on[side], t),
        });
    const [right, left] = [hand("right"), hand("left")];
    const [a, b] = [
        Math.max(0, t - RATE_STEP),
        Math.min(counts, t + RATE_STEP),
    ];
    const step = compose(turnAt(b, loopAt(b)), conj(turnAt(a, loopAt(a))));
    return {
        pose: {
            frame,
            right: right.reach,
            left: left.reach,
            head: mixHead(from.head, loop.head, u),
            on: { right: right.on, left: left.on },
        },
        rate: turnsIn(plane, step) / (b - a),
    };
}

/**
 * How much a hand goes with the piece at count `t` of a slide in, 0 to 1,
 * where `holds` says when the loop's hand holds its piece: wholly while
 * it does, and less over the quarter count after it lets go (when the
 * position's hand `held` the piece; one that did not stays away from it)
 * and the quarter count before it takes the piece again.
 */
function heldShare(
    held: boolean,
    holds: (x: number) => boolean,
    t: number,
): number {
    if (holds(t)) return 1;
    /** The count within a quarter count of `t`, toward `to`, at which the hand first holds, to a 4096th of a count; null when it doesn't. */
    const edge = (to: number): number | null => {
        const steps = 16;
        let before = t;
        for (let i = 1; i <= steps; i++) {
            const x = t + ((to - t) * i) / steps;
            if (holds(x)) {
                let [off, on] = [before, x];
                for (let k = 0; k < 8; k++) {
                    const mid = (off + on) / 2;
                    if (holds(mid)) on = mid;
                    else off = mid;
                }
                return on;
            }
            before = x;
        }
        return null;
    };
    const [after, next] = [
        held ? edge(Math.max(0, t - SPIN_BLEND)) : null,
        edge(t + SPIN_BLEND),
    ];
    const near = (x: number | null) =>
        x === null ? 0 : 1 - eased(Math.abs(x - t) / SPIN_BLEND);
    return Math.max(near(after), near(next));
}

/**
 * A hand `u` of the way from what position `from` has it doing to what
 * `loop` has it doing, the piece at `frame`. A hand holding its piece is
 * put on the piece at `frame` where it is on its own, so a hand on both
 * slides along the piece; the loop's, `held` of the way (`heldShare`), so
 * it lets go of the piece and takes it again as the loop's does. It holds
 * the piece where the loop's does, once it is there or when the
 * position's held it too.
 */
function slidHand(
    side: Side,
    [from, loop]: [Pose, Pose],
    frame: Frame,
    { u, carries, held }: { u: number; carries: boolean; held: number },
): { reach: Reach; on: boolean } {
    const put = (r: Reach, own: Frame): Reach => ({
        ...r,
        wrist: toBody(frame, toFrame(own, r.wrist)),
        fingers: rotate(frame.q, rotate(conj(own.q), r.fingers)),
    });
    const theirs = loop[side];
    return {
        reach: mixReach(
            carries ? put(from[side], from.frame) : from[side],
            mixReach(theirs, put(theirs, loop.frame), side, held),
            side,
            u,
        ),
        on: loop.on[side] && (from.on[side] || u >= 1),
    };
}

/**
 * A spin that enters (`GuardMove.enters`): its first key is a position's
 * own grips. Out of another position the performer changes into them over
 * `enters` counts from the first click, as a change of position goes, and
 * the spin turns from there; into another position after, the same over
 * the cue's last `enters` counts. Between, whole loops from the first key
 * and the first key's pose for what is left; a sustained move
 * (`GuardMove.fills`) plays the same loops slower over all of it instead.
 *
 * Out of or into a position the spin has a way for (`GuardMove.ways`), the
 * way's keys play in place of that end's change, so the piece turns from
 * the first click or to the last, and the loop beside a way is the one
 * that starts or ends at the handover. What is left of the cue after its
 * whole loops it stands in the pose the turning ended in.
 */
function sampleEnteredSpin(
    move: GuardMove,
    enters: number,
    ctx: MoveContext,
    t: number,
): MoveSample {
    const plane = move.plane ?? "toaster";
    if (t <= 0) return spinSample(ctx.from, poseOfHold(ctx.from).on, 0, plane);
    if (t >= ctx.length)
        return spinSample(ctx.to, poseOfHold(ctx.to).on, 0, plane);
    const plan = spinPlan(move, enters, ctx);
    const { changeIn, changeOut } = plan;
    const { begins, settles } = spinTracks(move, plan);
    const change = endChange(ctx, [changeIn, changeOut], begins, settles, t);
    if (change) return spinSample(change.hold, change.on, 0, plane);
    const turn = turningAt(move, plan, t - changeIn);
    return spinSample(
        holdOfPose(turn.pose, ctx.to),
        turn.pose.on,
        turn.rate,
        plane,
    );
}

/**
 * A planned spin's pose and turn rate `x` counts after its turning starts:
 * its way in, its whole loops, its way out, then the pose the turning
 * ended in.
 */
function turningAt(
    move: GuardMove,
    plan: SpinPlan,
    x: number,
): { pose: Pose; rate: number } {
    const { wayIn, wayOut, loops, joins, leaves, waits = 0 } = plan;
    const loop = move.loop ?? 0;
    const plane = move.plane ?? "toaster";
    const { loopKeys, begins, settles } = spinTracks(move, plan);
    /** The loop's own keys at count `at` of the loop. */
    const own = (at: number) => ({
        pose: trackPose(move.keys, at),
        rate: loopRate(move, loop, plane, at),
    });
    // standing in the first key until the turning has just the time it needs
    x -= waits;
    if (!(x > 0)) return { pose: begins, rate: 0 };
    if (wayIn) {
        if (x < spanOf(wayIn))
            return {
                pose: trackPose(wayIn, x),
                rate: trackRate(wayIn, plane, x),
            };
        x -= spanOf(wayIn);
    }
    if (joins !== undefined) {
        // the rest of the loop the way in joined
        if (x < loop - joins) return own(joins + x);
        x -= loop - joins;
    }
    // Compare against the original span. Multiplying a rounded loop
    // duration back up can put the change out inside the last figure.
    const span = plan.loopSpan ?? loops * loop;
    if (x < span) {
        const speed = (loops * loop) / span;
        let elapsed = x * speed;
        if (plan.loopSpan !== undefined) {
            // The rifle takes the fore-end only on the exact seam.
            const seam = Math.round(elapsed / loop) * loop;
            if (Math.abs(elapsed - seam) < 1e-9) elapsed = seam;
        }
        const keys = loopKeys(Math.floor(elapsed / loop));
        const at = elapsed % loop;
        return {
            pose: trackPose(keys, at),
            rate:
                (keys === move.keys
                    ? loopRate(move, loop, plane, elapsed)
                    : trackRate(keys, plane, at)) * speed,
        };
    }
    x -= span;
    if (leaves !== undefined) {
        // the loop up to where the way out leaves it
        if (x < leaves) return own(x);
        x -= leaves;
    }
    if (wayOut && x < spanOf(wayOut))
        return {
            pose: trackPose(wayOut, x),
            rate: trackRate(wayOut, plane, x),
        };
    return { pose: settles, rate: 0 };
}

/**
 * A spin without `enters`, out of or into a position it has a way for
 * (`waySpinPlan`). The way's keys play at that end, so the piece turns
 * from the first click or to the last; whole loops follow or come before
 * it, the one beside a way starting or ending at the handover; and the
 * other end is what the spin has there without ways: a plain change over
 * its `entersFor` counts, or the quarter-count blend, which here goes
 * between the position and whatever the turning is playing.
 */
function sampleWaySpin(
    move: GuardMove,
    plan: SpinPlan,
    ctx: MoveContext,
    t: number,
): MoveSample {
    const { length } = ctx;
    const plane = move.plane ?? "toaster";
    const [from, to] = [poseOfHold(ctx.from), poseOfHold(ctx.to)];
    if (t <= 0) return spinSample(ctx.from, from.on, 0, plane);
    if (t >= length) return spinSample(ctx.to, to.on, 0, plane);
    const { changeIn, changeOut, wayIn, wayOut } = plan;
    const { begins, settles } = spinTracks(move, plan);
    const change = endChange(ctx, [changeIn, changeOut], begins, settles, t);
    if (change) return spinSample(change.hold, change.on, 0, plane);
    const turning = (x: number) => turningAt(move, plan, x - changeIn);
    // the loop's own turning from the first click, for a slide in: none after a wait
    const slide =
        !wayIn && changeIn === 0 && !plan.waits
            ? slideCounts(
                  move,
                  plan.loops * (move.loop ?? 0) + (plan.leaves ?? 0),
              )
            : 0;
    if (t < slide) {
        const slidIn = slidePose(move, from, (x) => turning(x).pose, slide, t);
        return spinSample(
            holdOfPose(slidIn.pose, ctx.to),
            slidIn.pose.on,
            slidIn.rate,
            plane,
        );
    }
    const pose = blendedEnds(
        move.family,
        [from, to],
        (x) => turning(x).pose,
        {
            blend: Math.min(SPIN_BLEND, (length - changeOut - changeIn) / 2),
            length,
            blendIn: !wayIn && changeIn === 0 && slide === 0,
            blendOut: !wayOut && changeOut === 0,
        },
        t,
    );
    return spinSample(
        holdOfPose(pose, ctx.to),
        pose.on,
        turning(t).rate,
        plane,
    );
}

function sampleSpin(move: GuardMove, ctx: MoveContext, t: number): MoveSample {
    if (move.enters !== undefined)
        return sampleEnteredSpin(move, move.enters, ctx, t);
    const ways = waySpinPlan(move, ctx);
    if (ways) return sampleWaySpin(move, ways, ctx, t);
    const { length } = ctx;
    const loop = move.loop ?? 0;
    const plane = move.plane ?? "toaster";
    // a change at an end that is too far for the blend (`GuardMove.entersFor`); none anywhere else
    const [changeIn, changeOut] = [ctx.from, ctx.to].map((hold) =>
        Math.min(farChange(move, hold), length / 2),
    );
    const [starts, ends] = [changeIn, length - changeOut];
    const room = ends - starts;
    // whole loops only, so it stops as it started; what is left of the cue it holds
    const loops = loopsIn(room, loop);
    const spun = loops * loop;
    const run = loops > 0 ? move.run?.(loops) : undefined;
    const spinning = t > starts && t < starts + spun;
    const slide = changeIn === 0 ? slideCounts(move, spun) : 0;
    const sample = (hold: Hold, on: Pose["on"]): MoveSample =>
        spinSample(
            hold,
            on,
            !spinning
                ? 0
                : run
                  ? trackRate(run, plane, t - starts)
                  : loopRate(move, loop, plane, t - starts),
            plane,
        );
    const [from, to] = [poseOfHold(ctx.from), poseOfHold(ctx.to)];
    if (t <= 0) return sample(ctx.from, from.on);
    if (t >= length) return sample(ctx.to, to.on);
    // the loop's pose at count `x` of the cue: standing in its first key once the whole loops are done
    const track = (x: number) =>
        x > starts && x < starts + spun
            ? run
                ? trackPose(run, x - starts)
                : trackPose(move.keys, (x - starts) % loop)
            : trackPose(move.keys, 0);
    const first = track(0);
    const change = endChange(ctx, [changeIn, changeOut], first, first, t);
    if (change) return sample(change.hold, change.on);
    if (t < slide) {
        const { pose, rate } = slidePose(move, from, track, slide, t);
        return spinSample(holdOfPose(pose, ctx.to), pose.on, rate, plane);
    }
    const pose = blendedEnds(
        move.family,
        [from, to],
        track,
        {
            blend: Math.min(SPIN_BLEND, room / 2),
            length,
            blendIn: changeIn === 0 && slide === 0,
            blendOut: changeOut === 0,
        },
        t,
    );
    return sample(holdOfPose(pose, ctx.to), pose.on);
}

/**
 * `t` in counts from the first click, from -lead on.
 *
 * A toss of length L: from -lead (or the shorter prep `ctx.prep` leaves
 * time for) to 0 it leaves `ctx.from` through the prep keys to the release
 * key; it is in the air for L counts, turning its number of times; at L it
 * is caught, exactly in `ctx.to`, and stays there. A cue shorter than a
 * count plays at a count.
 *
 * A spin turns as many whole loops as fit, spreading them over the
 * available time when it fills its cue. By default it blends from `ctx.from`
 * over the first quarter count (or a slide in, `GuardMove.slidesIn`) and into
 * `ctx.to` over the last. In those blends a hand the piece would carry out of
 * reach lets go and takes the piece again at the blend's end.
 */
export function sampleMove(
    move: GuardMove,
    ctx: MoveContext,
    t: number,
): MoveSample {
    return move.kind === "toss" && move.air
        ? sampleToss(move, move.air, ctx, t)
        : sampleSpin(move, ctx, t);
}
