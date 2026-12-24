/**
 * The checks every guard move and change of position must pass, for each
 * family's own tests:
 *
 *     checkMove(move, { from: holdOf("rifle", "rifle.rightFlat"), to: ... });
 *     checkChange(holdOf("rifle", "up"), holdOf("rifle", "rifle.vertical"));
 *
 * `checkMove` plays the move at several lengths and tempos (a toss also at
 * several numbers, and with the shorter preps a move right behind another
 * leaves it) and throws on the first sample that breaks a rule, naming the
 * move, the length, the tempo and the count. `checkChange` does the same for a change between
 * two positions; the registry's test (`positions.test.ts`) runs it over
 * every pair a family has. Not a test file itself.
 */
import { add, dot, mul, sub } from "../../instruments/arm";
import { guardModel } from "../../instruments/guard";
import {
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    type Hold,
} from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { G, arcPoint, riseFor } from "../arc";
import {
    angleBetween,
    conj,
    frameOf,
    compose,
    instrumentOf,
    toFrame,
    type Frame,
} from "../frame";
import type { GuardFamilyId, GuardMove, MoveKey } from "../move";
import { PALM, balancePoint, faceOf, poseOfHold, trackPose } from "../pose";
import {
    airCounts,
    changeSample,
    moveSpan,
    naturalCounts,
    naturalSeconds,
    nudgeOf,
    PLANE_AXIS,
    sampleMove,
    tossTurns,
    turnsIn,
    type MoveContext,
    type MoveSample,
} from "../sample";
import { sectionOf } from "../section";

export interface MoveCheck {
    /** The position before the move. */
    from: Hold;
    /** The position after: the one a toss is caught in (its `ends`), or a spin blends into. */
    to: Hold;
    /** Cue lengths to play; absent: 1, 2 and 6 for a toss and its natural length, 1, 2, 3 and 6 for a spin. */
    lengths?: readonly number[];
    /** The numbers a toss that takes one from its cue is thrown at; absent: 1 and 6. */
    turns?: readonly number[];
    /**
     * The counts of prep a toss is played with; absent: its whole lead,
     * two thirds, a third and a sixth of it, and none (a toss right behind
     * another move).
     */
    preps?: readonly number[];
    /** The player to check; absent: `sampleMove`. For the checks' own tests. */
    sample?: typeof sampleMove;
}

export const CHECK_SECONDS_PER_COUNT = [0.25, 0.5, 1.0] as const;
export const CHECK_SAMPLES_PER_COUNT = 60;
/**
 * The furthest a wrist or the piece's origin may go, meters, and the
 * piece may turn, degrees, from one sample to the next: about one and a
 * half times the fastest of the moves as they were on 2026-12-11, measured over every
 * pair of each family's holds and positions at the lengths and tempos
 * `checkMove` plays:
 *
 * | Per sample    | Worst then  | Where                                              |
 * | ------------- | ----------- | -------------------------------------------------- |
 * | a wrist       | 0.058 m     | the rifle single's left arm, overhead to the catch |
 * | the origin    | 0.087 m     | `flag.dropSpin`'s first quarter count out of up    |
 * | the turn      | 11.5        | the rifle single's prep out of `rifle.vertical`    |
 *
 * A sample is a sixtieth of a count, not of a second: a move is keyed in
 * counts, so these are the same at every tempo, and they are what sets how
 * far a baked row moves between two of its samples. The wrists are held to
 * theirs in the air too; the piece only in the hand.
 */
const MAX_WRIST_STEP = 0.085;
const MAX_PIECE_STEP = 0.13;
const MAX_TURN_DEG = 17;
/**
 * A jump, as against speed: the most one sample's step may exceed the
 * steps on both sides of it. Honest motion speeds up and slows down over
 * several samples, so a step is never far above both its neighbors; a pop
 * is one step that is. Worst today: 0.0015 m (the drop spin's blends) and
 * 0.21 degrees (the toss's prep), so these sit several times above it and
 * still catch a pop of a centimeter and a half.
 */
const MAX_JUMP = 0.01;
const MAX_TURN_JUMP_DEG = 1.5;
/** A hand's thickness, meters: how far clear of the piece's side a hand's middle goes round it. */
const HAND_THICKNESS = 0.025;
/** How far inside the piece's section a hand's middle must be to be in it, meters. */
const IN_SLACK = 0.003;
/** How far apart the points along the piece that must stay out of the body are, meters, at most. */
const BODY_STEP = 0.1;
const SLACK = 0.02;
const HEAD = { center: [0, 1.62, 0] as Vec3, radius: 0.14 };
const TORSO = { x: 0.17, yMin: 0.95, yMax: 1.5, z: 0.11 };
const DEG = 180 / Math.PI;

const dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
const numbersOf = (v: unknown): number[] =>
    typeof v === "number"
        ? [v]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(numbersOf)
          : [];
const hasHandOn = (k: Pick<MoveKey, "right" | "left">) =>
    "on" in k.right || "on" in k.left;

/** Each family's model, for where the piece ends. */
const MODEL = {
    flag: "flag6",
    rifle: "rifle",
    sabre: "sabre",
    // a pair's checked piece is the right hand's flag; the left's has checks of its own
    swingFlag: "swingFlag",
    doubleSwingFlag: "swingFlag",
} as const;
const spans = new Map<GuardFamilyId, [number, number]>();
/** Where the piece's two ends sit along its +Z, meters from its origin, measured off its model. */
function spanOf(family: GuardFamilyId): [number, number] {
    let span = spans.get(family);
    if (!span) {
        span = [Infinity, -Infinity];
        for (const { positions } of guardModel(MODEL[family], "low").pieces)
            for (let i = 2; i < positions.length; i += 3)
                span = [
                    Math.min(span[0], positions[i]),
                    Math.max(span[1], positions[i]),
                ];
        spans.set(family, span);
    }
    return span;
}

/**
 * The share of a cue of `length` counts in which the piece is moving: its
 * faster end going over half a meter a count, sample by sample at 60 a
 * count. A spin that turns all through its cue is near 1; one that plays
 * a way and stands for the rest is near a half.
 */
export function movingShare(
    move: GuardMove,
    ctx: Pick<MoveContext, "from" | "to" | "length">,
): number {
    const ends = spanOf(move.family);
    const at = (t: number) => {
        const f = frameOf(sampleMove(move, ctx, t).hold.instrument);
        return ends.map((on) => add(f.o, mul(instrumentOf(f).bellAxis, on)));
    };
    const samples = Math.round(ctx.length * CHECK_SAMPLES_PER_COUNT);
    const poses = Array.from({ length: samples + 1 }, (_, i) =>
        at(i / CHECK_SAMPLES_PER_COUNT),
    );
    const moving = poses.filter(
        (now, i) =>
            i > 0 &&
            Math.max(...now.map((p, k) => dist(p, poses[i - 1][k]))) *
                CHECK_SAMPLES_PER_COUNT >
                0.5,
    ).length;
    return samples > 0 ? moving / samples : 0;
}

/** The points along a family's piece that must stay out of the body, meters up its +Z: both ends and every `BODY_STEP` between. */
function stationsOf(family: GuardFamilyId): number[] {
    const [from, to] = spanOf(family);
    const n = Math.ceil((to - from) / BODY_STEP);
    return Array.from(
        { length: n + 1 },
        (_, i) => from + ((to - from) * i) / n,
    );
}

/** One played cue: its samples in order, and how to name a failure in it. */
interface Run {
    move: GuardMove;
    /** The player: `sampleMove` at the run's move and context. */
    at: (t: number) => MoveSample;
    ctx: MoveContext;
    /** Counts in the air; 0 for a spin. */
    air: number;
    /** A toss's signed turns in the air; 0 for a spin. */
    turns: number;
    secondsPerCount: number;
    samples: { t: number; s: MoveSample; frame: Frame }[];
    fail: (t: number, message: string) => never;
}

function checkTossKeys(move: GuardMove, fail: (m: string) => never): void {
    const { air, keys, lead } = move;
    if (!air) return fail("a toss needs its air");
    if (!(lead > 0)) fail("a toss needs a prep: its lead is not above 0");
    if (keys[keys.length - 1].at !== 0)
        fail("the last key is the release and must be at 0");
    // at -lead the piece is still in the position before, which would hide the key
    if (!(keys[0].at > -lead))
        fail(`the first key must come after the lead starts, at ${-lead}`);
    if (air.turns !== "setting" && !Number.isInteger(air.turns))
        fail("the turns are not whole");
}

/** A toss is caught in a position with a hand on the piece, not half a turn round from its release. */
function checkCatch(move: GuardMove, check: MoveCheck): void {
    if (move.kind !== "toss") return;
    const fail = (message: string): never => {
        throw new Error(`${move.id} into ${check.to.state}: ${message}`);
    };
    const caught = poseOfHold(check.to);
    if (!(caught.on.right || caught.on.left))
        fail("the catch position has no hand on the piece");
    // the piece swings the short way round in its plane from the release to the catch
    const axis = PLANE_AXIS[move.air!.plane];
    const [left, lands] = [
        frameOf(move.keys[move.keys.length - 1].piece),
        caught.frame,
    ].map((f) => {
        const z = instrumentOf(f).bellAxis;
        return sub(z, mul(axis, dot(z, axis)));
    });
    const lies = Math.hypot(...left) > 1e-3 && Math.hypot(...lands) > 1e-3;
    const round = lies
        ? Math.acos(
              Math.min(
                  1,
                  Math.max(
                      -1,
                      dot(left, lands) /
                          (Math.hypot(...left) * Math.hypot(...lands)),
                  ),
              ),
          ) * DEG
        : 0;
    if (round > 170)
        fail(
            "the catch is half a turn round from the release; it could land either way up",
        );
}

function checkSpinKeys(move: GuardMove, fail: (m: string) => never): void {
    const { keys, loop } = move;
    if (!loop || loop <= 0) return fail("a spin needs its loop's length");
    // the player starts a spin on the first click and would ignore it
    if (move.lead !== 0) fail("a spin has no prep: its lead must be 0");
    const [first, last] = [keys[0], keys[keys.length - 1]];
    if (first.at !== 0 || last.at !== loop)
        fail("the loop's keys must run from 0 to its length");
    const [a, b] = [frameOf(first.piece), frameOf(last.piece)];
    if (dist(a.o, b.o) > 1e-6 || angleBetween(a.q, b.q) > 1e-6)
        fail("the loop's last key is not its first");
}

/**
 * A spin's ways in and out (`GuardMove.ways`): each list of keys runs from
 * 0, the loops beside a way are the loop's length, and one list starts
 * with the piece where the list before it left it.
 */
function checkWays(
    move: GuardMove,
    ways: NonNullable<GuardMove["ways"]>,
    checkTrack: (track: readonly MoveKey[], name: string) => void,
    fail: (m: string) => never,
): void {
    if (move.kind !== "spin") fail("only a spin has ways in and out");
    const loop = move.loop ?? 0;
    const ends = (track: readonly MoveKey[]) => [
        frameOf(track[0].piece),
        frameOf(track[track.length - 1].piece),
    ];
    const meets = (a: Frame, b: Frame) =>
        dist(a.o, b.o) <= 1e-6 && angleBetween(a.q, b.q) <= 1e-6;
    const whole = (track: readonly MoveKey[], name: string) => {
        if (track.length < 2) fail(`${name} needs two keys at least`);
        if (track[0].at !== 0) fail(`${name}'s keys must run from 0`);
        checkTrack(track, `${name} `);
    };
    const loops = [
        ["the loop from the handover", ways.fromHandover],
        ["the loop to the handover", ways.toHandover],
        ["the loop between handovers", ways.betweenHandovers],
    ] as const;
    for (const [name, track] of loops) {
        whole(track, name);
        if (Math.abs(track[track.length - 1].at - loop) > 1e-9)
            fail(`${name} must be the loop's length, ${loop}`);
    }
    const [own, handover] = [
        frameOf(move.keys[0].piece),
        ends(ways.fromHandover)[0],
    ];
    const [fromStart, fromEnd] = ends(ways.fromHandover);
    const [toStart, toEnd] = ends(ways.toHandover);
    const [betweenStart, betweenEnd] = ends(ways.betweenHandovers);
    if (!meets(fromStart, handover) || !meets(fromEnd, own))
        fail("the loop from the handover must end as the loop's own keys do");
    if (!meets(toStart, own) || !meets(toEnd, handover))
        fail("the loop to the handover must start as the loop's own keys do");
    if (!meets(betweenStart, handover) || !meets(betweenEnd, handover))
        fail("the loop between handovers must start and end at the handover");
    if (ways.positions.length === 0) fail("ways with no position");
    ways.positions.forEach((way, i) => {
        whole(way.in, `way in ${i}`);
        whole(way.out, `way out ${i}`);
        if (!meets(ends(way.in)[1], handover))
            fail(`way in ${i} does not end at the handover`);
        if (!meets(ends(way.out)[0], handover))
            fail(`way out ${i} does not start at the handover`);
        // a way for when it is the only one meets the loop's own keys partway
        const [inAlone, outAlone] = [way.inAlone, way.outAlone];
        if ((inAlone || outAlone) && move.enters !== undefined)
            fail("only a spin without `enters` has a way for when it is alone");
        const inside = (at: number) => at > 1e-9 && at < loop - 1e-9;
        const ownAt = (at: number) => trackPose(move.keys, at).frame;
        if (inAlone) {
            whole(inAlone.keys, `way in ${i} alone`);
            if (!inside(inAlone.joins))
                fail(`way in ${i} alone must join inside the loop`);
            if (!meets(ends(inAlone.keys)[1], ownAt(inAlone.joins)))
                fail(`way in ${i} alone does not end where it joins the loop`);
        }
        if (outAlone) {
            whole(outAlone.keys, `way out ${i} alone`);
            if (!inside(outAlone.leaves))
                fail(`way out ${i} alone must leave inside the loop`);
            if (!meets(ends(outAlone.keys)[0], ownAt(outAlone.leaves)))
                fail(
                    `way out ${i} alone does not start where it leaves the loop`,
                );
        }
    });
}

/** What can be told from the keys alone. */
function checkKeys(move: GuardMove): void {
    const fail = (message: string): never => {
        throw new Error(`${move.id}: ${message}`);
    };
    const { keys } = move;
    if (keys.length === 0) fail("no keys");
    // A lead may be longer than a count: a change of piece inside a prep
    // gives the move the prep there is left (`heldHornEvents`), as a move
    // behind another gets. It only has to be a length of time.
    if (!(Number.isFinite(move.lead) && move.lead >= 0))
        fail(
            `its lead is ${move.lead}: a lead is a number of counts, 0 or more`,
        );
    const checkTrack = (track: readonly MoveKey[], name: string) =>
        track.forEach((k, i) => {
            if (!hasHandOn(k)) fail(`${name}key ${i} has no hand on the piece`);
            if (i === 0) return;
            if (!(k.at > track[i - 1].at))
                fail(`${name}key ${i} is not after key ${i - 1}`);
            const turn =
                angleBetween(
                    frameOf(track[i - 1].piece).q,
                    frameOf(k.piece).q,
                ) * DEG;
            if (turn > 170)
                fail(
                    `${name}keys ${i - 1} and ${i} are half a turn apart; add a key between them to say which way it turns`,
                );
        });
    checkTrack(keys, "");
    if (move.ways) checkWays(move, move.ways, checkTrack, fail);
    if (move.kind === "toss") checkTossKeys(move, fail);
    else checkSpinKeys(move, fail);
}

function play(
    move: GuardMove,
    check: MoveCheck,
    length: number,
    secondsPerCount: number,
    number: number | undefined,
    prep: number | undefined,
): Run {
    const air = airCounts(move, length);
    const turns = tossTurns(move, number);
    const ctx: MoveContext = {
        length,
        nudge: 0,
        from: check.from,
        to: check.to,
    };
    if (number !== undefined) ctx.turns = number;
    if (prep !== undefined) ctx.prep = prep;
    if (move.air) ctx.nudge = nudgeOf(move, ctx, air * secondsPerCount);
    const { lead, total } = moveSpan(move, length, prep);
    const player = check.sample ?? sampleMove;
    const at = (t: number) => player(move, ctx, t);
    const n = CHECK_SAMPLES_PER_COUNT;
    const samples = [];
    for (let i = 0; i <= Math.round(total * n); i++) {
        const t = (i - lead * n) / n;
        const s = at(t);
        samples.push({ t, s, frame: frameOf(s.hold.instrument) });
    }
    const fail = (t: number, message: string): never => {
        const toss =
            (number === undefined ? "" : ` number ${number}`) +
            (prep === undefined ? "" : ` prep ${prep}`);
        throw new Error(
            `${move.id} L=${length}${toss} ${secondsPerCount}s/count t=${t.toFixed(3)}: ${message}`,
        );
    };
    return { move, at, ctx, air, turns, secondsPerCount, samples, fail };
}

/** The move starts in `from`, and is in `to` from the cue's last click (a toss's catch) on. */
function checkEnds({ move, at, ctx, air, samples, fail }: Run): void {
    const { lead, total } = moveSpan(move, ctx.length, ctx.prep);
    if (!same(at(-lead).hold, ctx.from))
        fail(-lead, "the hold is not the position before");
    // the count the row ends on, from its cue's length: a toss's catch, a spin's settle count's end
    const last = move.kind === "toss" ? air : ctx.length;
    const end = last + (total - lead > last + 0.5 ? 1 : 0);
    for (const t of [last, end, end + 1])
        if (!same(at(t).hold, ctx.to))
            fail(t, "the hold is not the position after");
    for (const { t, s } of samples)
        if (!numbersOf(s).every(Number.isFinite))
            fail(t, "a number is not finite");
}

/** A toss releases on the first click and is caught on a click, never on an "and". */
function checkClicks({ move, at, ctx, air, fail }: Run): void {
    if (move.kind !== "toss") return;
    const inAir = (t: number) => at(t).inAir;
    // a whole cue is caught on a click: the catch is the cue's length after the release
    if (Number.isInteger(ctx.length) && !Number.isInteger(air))
        fail(air, "the catch is off the click");
    if (air !== Math.max(1, ctx.length))
        fail(air, "the catch is not the cue's length after the release");
    if (inAir(-move.lead / 2) || inAir(0))
        fail(0, "in the air before the release");
    if (!inAir(1e-3)) fail(1e-3, "not in the air just after the first click");
    if (!inAir(air - 1e-3)) fail(air - 1e-3, "caught before its click");
    if (inAir(air)) fail(air, "still in the air on the catch's click");
}

/** Throws through `fail` when a wrist of `hold` is further from its shoulder than the arm is long. */
function checkReach(hold: Hold, fail: (message: string) => never): void {
    const reach = UPPER_ARM + FOREARM + SLACK;
    for (const [name, arm, shoulder] of [
        ["right", hold.right, SHOULDER_R],
        ["left", hold.left, SHOULDER_L],
    ] as const) {
        const d = dist(arm.wrist, shoulder);
        if (d > reach)
            fail(
                `the ${name} wrist is ${d.toFixed(3)} m from its shoulder, out of reach`,
            );
    }
}

/**
 * How far a wrist is from `hold`'s piece, end to end. A hand holds the
 * piece when its wrist is within a palm's length (and `SLACK`) of it.
 */
function offPiece(family: GuardFamilyId, hold: Hold, wrist: Vec3): number {
    const [from, to] = spanOf(family);
    const d = sub(wrist, hold.instrument.origin);
    const z = hold.instrument.bellAxis;
    const along = dot(d, z);
    const past = Math.max(from - along, 0, along - to);
    return Math.hypot(...sub(d, mul(z, along)), past);
}

function checkArms({ move, samples, fail }: Run): void {
    for (const { t, s } of samples) {
        checkReach(s.hold, (m) => fail(t, m));
        const holding = (["right", "left"] as const).filter((h) => s.on[h]);
        if (s.inAir) {
            if (holding.length > 0)
                fail(t, `the ${holding[0]} hand is on the piece in the air`);
            continue;
        }
        if (holding.length === 0) fail(t, "no hand is on the piece");
        for (const hand of holding) {
            const d = offPiece(move.family, s.hold, s.hold[hand].wrist);
            if (d > PALM + SLACK)
                fail(
                    t,
                    `the ${hand} hand is on the piece by the sample, but its wrist is ${d.toFixed(3)} m from it`,
                );
        }
    }
}

/**
 * Throws through `fail` when any point along `hold`'s piece, end to end
 * (`stationsOf`), is inside the head or the torso.
 */
function checkClear(
    family: GuardFamilyId,
    hold: Hold,
    fail: (message: string) => never,
): void {
    const { origin, bellAxis } = hold.instrument;
    for (const z of stationsOf(family)) {
        const p: Vec3 = [
            origin[0] + bellAxis[0] * z,
            origin[1] + bellAxis[1] * z,
            origin[2] + bellAxis[2] * z,
        ];
        const where = `${z.toFixed(2)} m up it from its origin, at [${p.map((v) => v.toFixed(3)).join(", ")}]`;
        if (dist(p, HEAD.center) < HEAD.radius)
            fail(`the piece is inside the head, ${where}`);
        if (
            Math.abs(p[0]) < TORSO.x &&
            p[1] > TORSO.yMin &&
            p[1] < TORSO.yMax &&
            Math.abs(p[2]) < TORSO.z
        )
            fail(`the piece is inside the torso, ${where}`);
    }
}

/** The whole piece stays out of the head and the torso, in the hand and in the air. */
function checkBody({ move, samples, fail }: Run): void {
    for (const { t, s } of samples)
        checkClear(move.family, s.hold, (m) => fail(t, m));
}

/**
 * Throws through `fail` when a series of steps (what something moved from
 * each sample to the next; null where it isn't checked) has one over
 * `max`, or one that is a jump: more than `jump` above the steps on both
 * sides of it. `say` words a step for the failure.
 */
function checkSteps(
    steps: readonly (number | null)[],
    max: number,
    jump: number,
    fail: (i: number, message: string) => never,
    say: (verb: string, step: number) => string,
): void {
    steps.forEach((step, i) => {
        if (step === null) return;
        if (step > max) fail(i, say("moves", step));
        const beside = [steps[i - 1], steps[i + 1]].filter(
            (v): v is number => v !== null && v !== undefined,
        );
        // nothing beside it to tell a jump from speed
        if (beside.length === 0) return;
        const over = step - Math.max(...beside);
        if (over > jump) fail(i, say("jumps", over));
    });
}

/**
 * In the hand the piece neither jumps nor goes faster than an honest move
 * does, and the hands never do, in the hand or in the air.
 */
function checkContinuity({ samples, fail }: Run): void {
    const pairs = samples.slice(1).map((b, i) => [samples[i], b] as const);
    const failAt = (i: number, message: string) => fail(pairs[i][1].t, message);
    for (const side of ["right", "left"] as const)
        checkSteps(
            pairs.map(([a, b]) =>
                dist(a.s.hold[side].wrist, b.s.hold[side].wrist),
            ),
            MAX_WRIST_STEP,
            MAX_JUMP,
            failAt,
            (verb, m) =>
                verb === "moves"
                    ? `the ${side} wrist moves ${m.toFixed(3)} m in one sample`
                    : `the ${side} wrist jumps ${m.toFixed(3)} m`,
        );
    const inHand = <T>(of: (a: Run["samples"][0], b: Run["samples"][0]) => T) =>
        pairs.map(([a, b]) => (a.s.inAir || b.s.inAir ? null : of(a, b)));
    checkSteps(
        inHand((a, b) => dist(a.frame.o, b.frame.o)),
        MAX_PIECE_STEP,
        MAX_JUMP,
        failAt,
        (verb, m) =>
            verb === "moves"
                ? `the piece moves ${m.toFixed(3)} m in one sample`
                : `the piece jumps ${m.toFixed(3)} m`,
    );
    checkSteps(
        inHand((a, b) => angleBetween(a.frame.q, b.frame.q) * DEG),
        MAX_TURN_DEG,
        MAX_TURN_JUMP_DEG,
        failAt,
        (verb, deg) =>
            verb === "moves"
                ? `the piece turns ${deg.toFixed(0)} degrees in one sample`
                : `the piece's turn jumps ${deg.toFixed(1)} degrees`,
    );
}

/** How much faster than a fall from its peak a piece may come into the hands at its natural length. */
const MAX_CATCH = 1.25;

/**
 * At its natural length a toss comes down into the hands as it fell: the
 * balance point's last step before the catch is no more than `MAX_CATCH`
 * times what a fall from the toss's peak gives in one sample. A natural
 * length is whole counts, so its time can be shorter than the number's
 * natural time (a 2 at 120 bpm is one count, 0.5 s for a 0.69 s toss), and
 * the piece then comes down that much faster than gravity however it is
 * sampled: the fall is scaled by that share, so this fails a piece that
 * comes in faster than its own arc, not a tempo. (How far a cue's time is
 * from a real toss's is the scrub page's to say; nothing fails for it.)
 */
function checkCatchStep({
    move,
    at,
    ctx,
    air,
    secondsPerCount,
    samples,
    fail,
}: Run): void {
    if (!move.air || ctx.length !== naturalCounts(move, ctx, secondsPerCount))
        return;
    const { balance } = move.air;
    const height = (t: number) =>
        balancePoint(frameOf(at(t).hold.instrument), balance);
    const sample = 1 / CHECK_SAMPLES_PER_COUNT;
    const last = dist(height(air - sample), height(air));
    const peak = Math.max(
        ...samples
            .filter(({ t }) => t >= 0 && t <= air)
            .map(({ frame }) => balancePoint(frame, balance)[1]),
    );
    const hurry = Math.max(
        1,
        naturalSeconds(move, ctx) / (air * secondsPerCount),
    );
    const fall =
        Math.sqrt(2 * G * Math.max(0, peak - height(air)[1])) *
        secondsPerCount *
        sample *
        hurry;
    if (last > MAX_CATCH * fall + 1e-9)
        fail(
            air,
            `the piece comes into the hands ${last.toFixed(3)} m in its last sample, more than ${MAX_CATCH} times the ${fall.toFixed(3)} m of a fall from its peak`,
        );
}

/** In the air the balance point follows the arc and the piece turns `turns` times. */
function checkAir({ move, at, ctx, air, turns, samples, fail }: Run): void {
    if (!move.air) return;
    const { balance, plane, peaks } = move.air;
    const flight = samples.filter(({ t }) => t >= 0 && t <= air);
    const [release, caught] = [0, air].map((t) =>
        balancePoint(frameOf(at(t).hold.instrument), balance),
    );
    const rise = riseFor(turns, ctx.nudge ?? 0, [release[1], caught[1]], peaks);
    const axis = PLANE_AXIS[plane];
    /** The piece's length as it lies in the plane. */
    const lying = (hold: Hold): Vec3 => {
        const z = hold.instrument.bellAxis;
        return sub(z, mul(axis, dot(z, axis)));
    };
    /** Turns in the plane from one lie to another, the short way round. */
    const swung = (a: Vec3, b: Vec3) =>
        Math.atan2(
            dot(
                [
                    a[1] * b[2] - a[2] * b[1],
                    a[2] * b[0] - a[0] * b[2],
                    a[0] * b[1] - a[1] * b[0],
                ],
                axis,
            ),
            dot(a, b),
        ) /
        (2 * Math.PI);
    // a piece that lies in its plane all the way is measured by where its length points
    const flat = flight.every(({ s }) => Math.hypot(...lying(s.hold)) > 0.1);
    let turned = 0;
    flight.forEach(({ t, s, frame }, i) => {
        const off = dist(
            balancePoint(frame, balance),
            arcPoint(release, caught, rise, t / air),
        );
        if (off > 1e-6)
            fail(t, `the balance point is ${off.toFixed(4)} m off the arc`);
        if (s.inAir && Math.abs(s.turnRate * air - turns) > 1e-9)
            fail(
                t,
                `the turn rate is ${s.turnRate}, not ${turns} turns over the air`,
            );
        if (i === 0) return;
        const before = flight[i - 1];
        turned += flat
            ? swung(lying(before.s.hold), lying(s.hold))
            : turnsIn(plane, compose(frame.q, conj(before.frame.q)));
    });
    // whole turns, and the short way round in the plane from how it left to how it lands
    const swing = flat
        ? swung(
              lying(flight[0].s.hold),
              lying(flight[flight.length - 1].s.hold),
          )
        : 0;
    if (Math.abs(turned - turns - swing) > (flat ? 0.02 : 0.25))
        fail(
            air,
            `the piece turned ${turned.toFixed(2)} times in the air, not ${turns}`,
        );
}

/**
 * Throws through `fail` when a hand goes from one face of the piece to the
 * other (from on top of it to under it, or back) through it. Fed each
 * sample in order with which hands hold the piece (`null` while it is in
 * the air), it follows each hand's middle in the piece's frame: between
 * holding the piece on one face and holding it on the other the middle
 * must never be inside the piece's section, and must go beside it, a
 * hand's thickness clear. A hand wrapped round the piece, its middle on
 * the piece's line, is on neither face.
 */
function facesChecker(
    family: GuardFamilyId,
    fail: (message: string) => never,
): (
    held: { hold: Hold; on: { right: boolean; left: boolean } } | null,
) => void {
    const section = sectionOf(family)!;
    const fresh = () => ({
        face: null as ReturnType<typeof faceOf>,
        inside: false,
        beside: false,
    });
    const state = { right: fresh(), left: fresh() };
    return (held) => {
        for (const hand of ["right", "left"] as const) {
            if (!held) {
                state[hand] = fresh();
                continue;
            }
            const { hold, on } = held;
            const arm = hold[hand];
            const c = toFrame(
                frameOf(hold.instrument),
                add(arm.wrist, mul(arm.fingers, PALM)),
            );
            const s = section(c[2]);
            const face = on[hand] ? faceOf(c, section) : null;
            const st = state[hand];
            if (!face) {
                st.inside ||=
                    Math.abs(c[0]) < s.half - IN_SLACK &&
                    c[1] < s.top - IN_SLACK &&
                    c[1] > s.bottom + IN_SLACK;
                st.beside ||= Math.abs(c[0]) >= s.half + HAND_THICKNESS;
                continue;
            }
            if (st.face && st.face !== face) {
                if (st.inside)
                    fail(
                        `the ${hand} hand goes from ${st.face} the piece to ${face} it through the piece`,
                    );
                if (!st.beside)
                    fail(
                        `the ${hand} hand goes from ${st.face} the piece to ${face} it without going round, a hand's thickness clear`,
                    );
            }
            state[hand] = { ...fresh(), face };
        }
    };
}

/** No hand trades faces of the piece through it (`facesChecker`). */
function checkFaces({ move, samples, fail }: Run): void {
    let at = 0;
    const feed = facesChecker(move.family, (m) => fail(at, m));
    for (const { t, s } of samples) {
        at = t;
        feed(s.inAir ? null : s);
    }
}

const SPIN_LENGTHS = [1, 2, 3, 6];
const TOSS_LENGTHS = [1, 2, 6];
const TOSS_NUMBERS = [1, 6];

/**
 * The cue lengths a move is played at: the ones asked for, or 1, 2 and 6
 * for a toss (and its natural length for this number, prep and tempo) and
 * 1, 2, 3 and 6 for a spin.
 */
function lengthsFor(
    move: GuardMove,
    check: MoveCheck,
    secondsPerCount: number,
    turns: number | undefined,
    prep: number | undefined,
): readonly number[] {
    if (check.lengths) return check.lengths;
    if (move.kind !== "toss") return SPIN_LENGTHS;
    const natural = naturalCounts(
        move,
        { from: check.from, to: check.to, turns, prep },
        secondsPerCount,
    );
    return [...new Set([...TOSS_LENGTHS, natural])];
}

/**
 * The preps a toss is played with: its whole lead (undefined), and the
 * shorter ones a move right behind another has, two thirds, a third and a
 * sixth of its lead and none, each no shorter than the move's declared
 * least (`GuardMove.minPrep`), which the planner never goes under.
 */
export function shortPreps(move: GuardMove): (number | undefined)[] {
    const least = move.minPrep ?? 0;
    const short = [(move.lead * 2) / 3, move.lead / 3, move.lead / 6, 0].map(
        (prep) => Math.max(prep, least),
    );
    return [undefined, ...new Set(short)];
}

/**
 * Throws on the first rule `move` breaks between the positions
 * `check.from` and `check.to`. A toss is played with `check.preps`, or
 * with `shortPreps`.
 */
export function checkMove(move: GuardMove, check: MoveCheck): void {
    checkKeys(move);
    checkCatch(move, check);
    const toss = move.kind === "toss";
    const numbers: readonly (number | undefined)[] =
        move.air?.turns === "setting"
            ? (check.turns ?? TOSS_NUMBERS)
            : [undefined];
    const preps: readonly (number | undefined)[] = toss
        ? (check.preps ?? shortPreps(move))
        : [undefined];
    for (const secondsPerCount of CHECK_SECONDS_PER_COUNT)
        for (const number of numbers)
            for (const prep of preps)
                for (const length of lengthsFor(
                    move,
                    check,
                    secondsPerCount,
                    number,
                    prep,
                )) {
                    const run = play(
                        move,
                        check,
                        length,
                        secondsPerCount,
                        number,
                        prep,
                    );
                    checkEnds(run);
                    checkClicks(run);
                    checkArms(run);
                    checkBody(run);
                    checkFaces(run);
                    checkContinuity(run);
                    checkCatchStep(run);
                    checkAir(run);
                }
}

/**
 * Throws on the first rule a change from position `from` to `to` (two
 * holds of one guard family) breaks, `u` of the way through it: every
 * wrist stays within reach; a hand the sampler says is on the piece is on
 * it; a hand that holds the piece at both ends stays on it all the way,
 * unless it trades faces of the piece (over it at one end, under it at
 * the other), when it may let go to go round; one hand always has it;
 * no hand trades faces of the piece through it (`facesChecker`); and the
 * whole piece stays out of the head and the torso. `sample` is the player
 * to check; absent: `changeSample`.
 */
export function checkChange(
    from: Hold,
    to: Hold,
    sample: typeof changeSample = changeSample,
): void {
    const family = from.family as GuardFamilyId;
    if (!Object.hasOwn(MODEL, family) || to.family !== family)
        throw new Error(
            `a change is between two holds of one guard family, not ${from.family} and ${to.family}`,
        );
    const [a, b] = [poseOfHold(from).on, poseOfHold(to).on];
    const both = (["right", "left"] as const).filter((h) => a[h] && b[h]);
    const held = both.length > 0;
    const section = sectionOf(family)!;
    /** The face of the piece `hold`'s `hand` lies on. */
    const faceAt = (hold: Hold, hand: "right" | "left") =>
        faceOf(
            toFrame(
                frameOf(hold.instrument),
                add(hold[hand].wrist, mul(hold[hand].fingers, PALM)),
            ),
            section,
        );
    /** The hands that hold the piece at both ends without trading faces: they stay on it all the way. */
    const keeps = both.filter((h) => {
        const [x, y] = [faceAt(from, h), faceAt(to, h)];
        return x === null || y === null || x === y;
    });
    const n = CHECK_SAMPLES_PER_COUNT;
    let u = 0;
    const fail = (message: string): never => {
        throw new Error(
            `${family} ${from.state} to ${to.state} u=${u.toFixed(3)}: ${message}`,
        );
    };
    const faces = facesChecker(family, fail);
    for (let i = 0; i <= n; i++) {
        u = i / n;
        const { hold, on } = sample(from, to, u);
        if (!numbersOf(hold).every(Number.isFinite))
            fail("a number is not finite");
        checkReach(hold, fail);
        const holding = (["right", "left"] as const).filter((h) => on[h]);
        // only a hand that trades faces of the piece may let go of it on the way
        for (const hand of keeps)
            if (!on[hand])
                fail(
                    `the ${hand} hand holds the piece at both ends on the same face, but the sample has it off`,
                );
        if (held && holding.length === 0)
            fail("a hand holds the piece at both ends, but none has it here");
        for (const hand of holding) {
            const d = offPiece(family, hold, hold[hand].wrist);
            if (d > PALM + SLACK)
                fail(
                    `the ${hand} hand is on the piece by the sample, but its wrist is ${d.toFixed(3)} m from it`,
                );
        }
        faces({ hold, on });
        checkClear(family, hold, fail);
    }
}
