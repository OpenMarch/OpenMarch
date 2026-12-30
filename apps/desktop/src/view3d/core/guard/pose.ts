// cspell:words regrip
/**
 * A pose mid-move: the piece's frame, where each hand reaches, and the
 * head. The sampler blends poses and turns the result into a `Hold`; the
 * elbows are solved last, from the blended wrists. Pure: no three.js.
 */
import {
    FOREARM,
    HEAD_UP,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    add,
    dot,
    elbowFor,
    mul,
    sub,
    unit,
} from "../instruments/arm";
import type { ArmTargets, Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import {
    across,
    conj,
    cross,
    frameBetween,
    frameOf,
    instrumentOf,
    lerp,
    directionBetween,
    rotate,
    toBody,
    toFrame,
    type Frame,
} from "./frame";
import type { HandKey, MoveKey } from "./move";
import type { SectionAt } from "./section";

/** From the wrist to the hand's middle, where it grips (as in `holds.ts`). */
export const PALM = 0.075;

export type Side = "right" | "left";
export const SHOULDER: Record<Side, Vec3> = {
    right: SHOULDER_R,
    left: SHOULDER_L,
};
/** The side a key's elbow bends to when the key does not say: straight out to the hand's own side, and down. */
export const KEY_ELBOW: Record<Side, Vec3> = {
    right: [-1, -0.5, 0],
    left: [1, -0.5, 0],
};

type Head = Hold["head"];
/** The arm's targets that only the roll of its bones reads. */
type Roll = Omit<ArmTargets, "elbow" | "wrist" | "fingers">;
/** Where a hand reaches: an arm's targets before the elbow is solved. */
export interface Reach {
    wrist: Vec3;
    fingers: Vec3;
    /** The side the elbow bends to. */
    out: Vec3;
    roll: Roll;
}
export interface Pose {
    frame: Frame;
    right: Reach;
    left: Reach;
    head: Head;
    /** Whether each hand is holding the piece. */
    on: Record<Side, boolean>;
    /**
     * A hand the piece never carries in a change of pose: a swing flag's
     * free left arm, and the left hand of a pair of swing flags, which
     * holds its own pole. It goes straight through the body's space.
     */
    free?: Partial<Record<Side, boolean>>;
}
/** The families whose left hand is never the piece's to carry (`Pose.free`). */
const FREE_LEFT: ReadonlySet<string> = new Set([
    "swingFlag",
    "doubleSwingFlag",
]);
/** How far a reach's wrist is from its shoulder. */
export const reachLength = (r: Reach, side: Side): number =>
    Math.hypot(...sub(r.wrist, SHOULDER[side]));

/** A hold has a hand on the piece when its wrist is within a palm's length, and this much, of the piece's line. */
const HOLD_SLACK = 0.02;
/** Whether a hold's hand is on its piece: holds don't say, so the wrist's place does. */
function holdsPiece(arm: ArmTargets, frame: Frame): boolean {
    const [x, y] = toFrame(frame, arm.wrist);
    return Math.hypot(x, y) <= PALM + HOLD_SLACK;
}

function reachOfArm(arm: ArmTargets, side: Side): Reach {
    const { elbow, wrist, fingers, ...roll } = arm;
    // the elbow it has says which side it bends to
    return { wrist, fingers, out: sub(elbow, SHOULDER[side]), roll };
}
const armOfReach = (r: Reach, side: Side): ArmTargets => ({
    ...r.roll,
    elbow: elbowFor(SHOULDER[side], r.wrist, r.out),
    wrist: r.wrist,
    fingers: r.fingers,
});

export function poseOfHold(h: Hold): Pose {
    const frame = frameOf(h.instrument);
    return {
        frame,
        right: reachOfArm(h.right, "right"),
        left: reachOfArm(h.left, "left"),
        head: h.head,
        on: {
            right: holdsPiece(h.right, frame),
            left: holdsPiece(h.left, frame),
        },
        ...(FREE_LEFT.has(h.family) ? { free: { left: true } } : {}),
    };
}
/** The pose as a hold of `like`'s family and state. */
export function holdOfPose(
    p: Pose,
    like: Pick<Hold, "family" | "state">,
): Hold {
    const h: Hold = {
        family: like.family,
        state: like.state,
        right: armOfReach(p.right, "right"),
        left: armOfReach(p.left, "left"),
        instrument: instrumentOf(p.frame),
    };
    if (p.head) h.head = p.head;
    return h;
}

/** The head `u` of the way from `a` to `b`; an absent head is `HEAD_UP`. */
export function mixHead(a: Head, b: Head, u: number): Head {
    if (!a && !b) return undefined;
    const [p, q]: NonNullable<Head>[] = [a ?? HEAD_UP, b ?? HEAD_UP];
    const mix = (x: number, y: number) => x + (y - x) * u;
    const head: NonNullable<Head> = {
        pitch: mix(p.pitch, q.pitch),
        roll: mix(p.roll, q.roll),
        yaw: mix(p.yaw ?? 0, q.yaw ?? 0),
    };
    // the neck's share only where either end gives one
    if (p.neck !== undefined || q.neck !== undefined)
        head.neck = mix(p.neck ?? 0, q.neck ?? 0);
    return head;
}
/** Where the arm's bend plane leaves the thumb side of a hand at `wrist` pointing along `fingers`, the elbow bending to `out`. */
function bendSide(side: Side, wrist: Vec3, fingers: Vec3, out: Vec3): Vec3 {
    const shoulder = SHOULDER[side];
    const elbow = elbowFor(shoulder, wrist, out);
    return across(cross(sub(elbow, shoulder), sub(wrist, elbow)), fingers);
}
/** Degrees from direction `a` round to `b` about unit `axis`; 0 when either has no length. */
function turnBetween(a: Vec3, b: Vec3, axis: Vec3): number {
    if (Math.hypot(...a) < 1e-9 || Math.hypot(...b) < 1e-9) return 0;
    return (Math.atan2(dot(cross(a, b), axis), dot(a, b)) * 180) / Math.PI;
}
/**
 * How far a hand with its palm facing `palm` is turned about its fingers
 * from where the arm's bend plane leaves it, degrees
 * (`ArmTargets.handTurn`), from -180 to 180.
 */
function handTurnOf(
    side: Side,
    wrist: Vec3,
    fingers: Vec3,
    out: Vec3,
    palm: Vec3,
): number {
    // the thumb lies along fingers × palm on the right hand, palm × fingers on the left
    const thumb =
        side === "right" ? cross(fingers, palm) : cross(palm, fingers);
    return turnBetween(bendSide(side, wrist, fingers, out), thumb, fingers);
}
/**
 * The way the palm of an arm with a `handTurn` faces: what `handTurnOf`
 * was given, as nearly as a palm square to the fingers can be.
 */
export function palmOf(side: Side, arm: ArmTargets): Vec3 {
    const shoulder = SHOULDER[side];
    const rest = unit(
        across(
            cross(sub(arm.elbow, shoulder), sub(arm.wrist, arm.elbow)),
            arm.fingers,
        ),
    );
    const a = ((arm.handTurn ?? 0) * Math.PI) / 180;
    const thumb = add(
        mul(rest, Math.cos(a)),
        mul(cross(arm.fingers, rest), Math.sin(a)),
    );
    return side === "right"
        ? cross(thumb, arm.fingers)
        : cross(arm.fingers, thumb);
}
/**
 * A reach's hand turn (`ArmTargets.handTurn`): the one it has, or the one
 * that puts the hand where its `palm` or `halfTurn` does. Undefined for a
 * reach that says nothing of its roll.
 */
function turnOf(r: Reach, side: Side): number | undefined {
    const { handTurn, palm, halfTurn } = r.roll;
    if (handTurn !== undefined) return handTurn;
    if (palm) return handTurnOf(side, r.wrist, r.fingers, r.out, palm);
    return halfTurn ? 180 : undefined;
}
/** An arm's hand turn, however the arm says its roll (`turnOf`); undefined when it doesn't. */
export const turnOfArm = (side: Side, arm: ArmTargets): number | undefined =>
    turnOf(reachOfArm(arm, side), side);
/**
 * The roll `u` of the way from reach `a` to `b`. When either says how its
 * hand is rolled, by a turn or by a palm, both are taken as turns and the
 * turn goes steadily from the one to the other, from the first instant to
 * the last and never past half a turn from the bend plane, so no bone of
 * the arm jumps on the way. A hand that says nothing is where the bend
 * plane leaves it, 0. The result is a turn alone: `upperArm` and `stick`
 * mean nothing to a hand on a guard piece, and the guard registry's tests
 * refuse a position that sets them.
 */
function mixRoll(a: Reach, b: Reach, side: Side, u: number): Roll {
    const [from, to] = [turnOf(a, side), turnOf(b, side)];
    if (from === undefined && to === undefined)
        return u < 0.5 ? a.roll : b.roll;
    return { handTurn: (from ?? 0) + ((to ?? 0) - (from ?? 0)) * u };
}
/** Which hands hold the piece `u` of the way from one pose to another: at an end, that end's; between, a hand that holds it at both. */
function onBetween(a: Pose["on"], b: Pose["on"], u: number): Pose["on"] {
    if (u <= 0) return a;
    if (u >= 1) return b;
    return { right: a.right && b.right, left: a.left && b.left };
}
/** The reach `u` of the way from `a` to `b`, in body space. */
export const mixReach = (a: Reach, b: Reach, side: Side, u: number): Reach => ({
    wrist: lerp(a.wrist, b.wrist, u),
    fingers: directionBetween(a.fingers, b.fingers, u),
    out: lerp(a.out, b.out, u),
    roll: mixRoll(a, b, side, u),
});

/**
 * The reach `u` of the way from `a` to `b` for an arm swinging free: the
 * wrist goes round the shoulder, its direction from it turning steadily
 * and its distance from it changing evenly, as an arm is raised or
 * lowered. A straight line from a low grip to overhead would pass the
 * shoulder closely and fold the arm on the way.
 */
export function swingReach(a: Reach, b: Reach, side: Side, u: number): Reach {
    const straight = mixReach(a, b, side, u);
    const shoulder = SHOULDER[side];
    const [da, db] = [sub(a.wrist, shoulder), sub(b.wrist, shoulder)];
    const [la, lb] = [Math.hypot(...da), Math.hypot(...db)];
    if (la < 1e-6 || lb < 1e-6) return straight;
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(da, db) / (la * lb))));
    const sin = Math.sin(angle);
    // the same way, or dead opposite (no one way round): the straight line
    if (sin < 1e-3) return straight;
    const direction = add(
        mul(da, Math.sin((1 - u) * angle) / (sin * la)),
        mul(db, Math.sin(u * angle) / (sin * lb)),
    );
    return {
        ...straight,
        wrist: add(shoulder, mul(direction, la + (lb - la) * u)),
    };
}

/** The reach `u` of the way from `a` to `b`, each taken in its own piece frame and put back in `frame`. */
function carriedReach(
    [a, fa]: [Reach, Frame],
    [b, fb]: [Reach, Frame],
    frame: Frame,
    side: Side,
    u: number,
): Reach {
    const fingers = directionBetween(
        rotate(conj(fa.q), a.fingers),
        rotate(conj(fb.q), b.fingers),
        u,
    );
    return {
        wrist: toBody(
            frame,
            lerp(toFrame(fa, a.wrist), toFrame(fb, b.wrist), u),
        ),
        fingers: rotate(frame.q, fingers),
        out: lerp(a.out, b.out, u),
        roll: mixRoll(a, b, side, u),
    };
}

/**
 * How a change takes a hand round the piece (`changePose`): the piece's
 * cross-section, and how far through the change is in even time (0 to 1),
 * which paces each hand's trip. `u`, the change's own pace, is usually
 * that eased.
 */
export interface Regrip {
    section: SectionAt;
    at: number;
}
/** How near a section's top or bottom a hand's middle must be, inside it, to count as lying on that face, meters. */
const FACE_SLACK = 0.003;
/** How far off a face a hand's middle may be and still be a hand on it, meters. */
const FACE_REACH = 0.08;
/**
 * How far off the piece's faces a hand's middle is on its way round,
 * meters: a hand's thickness and a little, so the hand hugs the outside of
 * the piece and reads as sliding round it.
 */
const REGRIP_CLEAR = 0.03;
/** How square the path round the piece is: 2 an ellipse, higher nearer the section's own box. */
const REGRIP_SQUARE = 4;
export const clamped = (u: number) => Math.min(1, Math.max(0, u));
/** `u` clamped to 0 to 1 and eased in and out (smoothstep). */
export const eased = (u: number) => {
    const c = clamped(u);
    return c * c * (3 - 2 * c);
};
/**
 * The pace a hand rolls over at on its way round: even, so half a turn of
 * the forearm is spread over the whole trip and no bone of the arm has to
 * do most of it in the middle. The hand is off the piece while it rolls.
 */
const rolled = clamped;
/**
 * The pace a hand travels at on its way round: mostly even, eased a little
 * at its two ends. A hand that eased fully would cover the middle of the
 * trip half again as fast, and the trip is short: it is the arm's fastest
 * motion, and this keeps its bones well inside their limits.
 */
const traveled = (u: number) => (eased(u) + 2 * clamped(u)) / 3;
/** A reach's hand's middle, where it grips, in the piece's frame. */
const middleIn = (r: Reach, frame: Frame): Vec3 =>
    toFrame(frame, add(r.wrist, mul(r.fingers, PALM)));
/**
 * Which face of the piece a hand's middle, `c` in the piece's frame, lies
 * on: over its top, under its bottom, or neither (a hand wrapped round it,
 * beside it or away from it).
 */
export function faceOf(c: Vec3, section: SectionAt): "over" | "under" | null {
    const s = section(c[2]);
    if (Math.abs(c[0]) > s.half + FACE_SLACK) return null;
    if (c[1] >= s.top - FACE_SLACK && c[1] <= s.top + FACE_REACH) return "over";
    if (c[1] <= s.bottom + FACE_SLACK && c[1] >= s.bottom - FACE_REACH)
        return "under";
    return null;
}
/**
 * The share of a change the first of two hands takes to go round the
 * piece; the second has the rest. A little over half: the first leaves a
 * piece that is still where the position had it, from on top of it, and
 * turns its hand over the furthest (the rifle's left hand out of right
 * flat: 171 degrees), so it needs the longer trip to stay inside the arms'
 * limits (`guardArms.test.ts`).
 */
const FIRST_TRIP = 0.54;
/**
 * How much of the piece's own way it goes while the first of two hands is
 * going round it: little, since one hand alone holds it and the other has
 * not taken its new grip. The rest it goes while the second hand travels,
 * moved by the first, which then has it where it will hold it.
 */
const HELD_SHARE = 0.15;
/** How far the piece has gone, `at` (0 to 1, in even time) of the way through a change in which both hands go round it. */
function heldShare(at: number): number {
    return at < FIRST_TRIP
        ? HELD_SHARE * eased(at / FIRST_TRIP)
        : HELD_SHARE +
              (1 - HELD_SHARE) * eased((at - FIRST_TRIP) / (1 - FIRST_TRIP));
}
/** Whether a hand on the piece in both poses is over it in one and under it in the other: it must go round. */
function tradesFaces(a: Pose, b: Pose, side: Side, section: SectionAt) {
    if (!(a.on[side] && b.on[side])) return false;
    const [from, to] = [
        faceOf(middleIn(a[side], a.frame), section),
        faceOf(middleIn(b[side], b.frame), section),
    ];
    return from !== null && to !== null && from !== to;
}
/**
 * The part of a change each hand that goes round the piece does it in
 * (`Regrip.at`, 0 to 1), or null for a hand that keeps its face. Two hands
 * never let go together: the one on top goes first, while the piece rests
 * on the other, and the second goes when the first has it again.
 */
function regripWindows(
    a: Pose,
    b: Pose,
    section: SectionAt,
): Record<Side, [number, number] | null> {
    const trades = {
        right: tradesFaces(a, b, "right", section),
        left: tradesFaces(a, b, "left", section),
    };
    if (!(trades.right && trades.left))
        return {
            right: trades.right ? [0, 1] : null,
            left: trades.left ? [0, 1] : null,
        };
    const leftFirst =
        faceOf(middleIn(a.left, a.frame), section) === "over" &&
        faceOf(middleIn(a.right, a.frame), section) !== "over";
    return leftFirst
        ? { left: [0, FIRST_TRIP], right: [FIRST_TRIP, 1] }
        : { right: [0, FIRST_TRIP], left: [FIRST_TRIP, 1] };
}
/**
 * A hand `at` (0 to 1, in even time) of its way round the piece from its
 * grip in `a` to its grip in `b`: it lets go, its middle slides round the
 * outside of the piece's section on the side its wrist is on, a hand's
 * thickness off the wood, its fingers still across the piece, and takes
 * the piece again on the other face. The hand turns over on the way (palm
 * down to palm up, or back): that is the forearm's roll, spread over the
 * trip.
 */
function regripReach(
    [a, fa]: [Reach, Frame],
    [b, fb]: [Reach, Frame],
    frame: Frame,
    side: Side,
    section: SectionAt,
    at: number,
    through: number,
): Reach {
    const v = traveled(at);
    const [ca, cb] = [middleIn(a, fa), middleIn(b, fb)];
    const [sa, sb] = [section(ca[2]), section(cb[2])];
    // each end from the middle of the section there
    const [ma, mb] = [(sa.top + sa.bottom) / 2, (sb.top + sb.bottom) / 2];
    const [ra, rb] = [
        Math.hypot(ca[0], ca[1] - ma),
        Math.hypot(cb[0], cb[1] - mb),
    ];
    // round the side the wrists are on: through angle 0 for +X, half a turn for -X
    const wristSide = toFrame(fa, a.wrist)[0] + toFrame(fb, b.wrist)[0];
    const angle = (c: Vec3, m: number) => {
        const t = Math.atan2(c[1] - m, c[0]);
        return wristSide < 0 && t < 0 ? t + 2 * Math.PI : t;
    };
    const mix = (x: number, y: number) => x + (y - x) * v;
    const theta = mix(angle(ca, ma), angle(cb, mb));
    // Hugging the piece: `REGRIP_CLEAR` off the section where the hand is
    // now, along a rounded box about it. At the trip's two ends the hand
    // is where its grip has it; between, it comes out to that path.
    const here = section(mix(ca[2], cb[2]));
    const [wide, tall] = [
        here.half + REGRIP_CLEAR,
        (here.top - here.bottom) / 2 + REGRIP_CLEAR,
    ];
    const hug =
        (Math.abs(Math.cos(theta) / wide) ** REGRIP_SQUARE +
            Math.abs(Math.sin(theta) / tall) ** REGRIP_SQUARE) **
        (-1 / REGRIP_SQUARE);
    const off = Math.sin(Math.PI * v);
    const r = mix(ra, rb) * (1 - off) + Math.max(hug, mix(ra, rb)) * off;
    const fingers = directionBetween(
        rotate(conj(fa.q), a.fingers),
        rotate(conj(fb.q), b.fingers),
        v,
    );
    const middle: Vec3 = [
        r * Math.cos(theta),
        mix(ma, mb) + r * Math.sin(theta),
        mix(ca[2], cb[2]),
    ];
    const wrist = toBody(frame, sub(middle, mul(fingers, PALM)));
    const points = rotate(frame.q, fingers);
    // The elbow swings to its new side over the whole change, not only
    // while this hand travels: it has further to go than the hand, and a
    // quarter count is too short for it. The hand's turn is counted from
    // the arm's bend plane, so it is corrected for where the elbow is now
    // against where the turn's own pace would have it: the palm faces as
    // it would have.
    const out = lerp(a.out, b.out, through);
    const paced = rolled(at);
    const turn = mixRoll(a, b, side, paced);
    const lean =
        turn.handTurn === undefined
            ? 0
            : turnBetween(
                  bendSide(side, wrist, points, out),
                  bendSide(side, wrist, points, lerp(a.out, b.out, paced)),
                  points,
              );
    return {
        wrist,
        fingers: points,
        out,
        roll:
            turn.handTurn === undefined
                ? turn
                : { handTurn: turn.handTurn + lean },
    };
}
/**
 * How far from the piece's line a wrist is, meters, when its hand begins
 * to count as away from the piece, not just open beside it, and when it is
 * wholly away: an arm at the side.
 */
const AWAY: readonly [number, number] = [0.2, 0.4];
/**
 * How far away from the piece at `frame` a reach's hand is, 0 (beside the
 * piece) to 1 (an arm at the side). It goes steadily from the one to the
 * other, so a hand on its way out to the side, or back, changes how it
 * travels without a step.
 */
function awayFrom(r: Reach, frame: Frame): number {
    const [x, y] = toFrame(frame, r.wrist);
    return eased((Math.hypot(x, y) - AWAY[0]) / (AWAY[1] - AWAY[0]));
}
/**
 * The pose `u` of the way from `a` to `b` with the hands carried by the
 * piece: the frame goes the short way and each wrist keeps its place on
 * the piece, so a hand that holds it at both ends holds it all the way.
 * A hand that holds it at only one end is on its way to or from the piece.
 *
 * With `regrip`, a hand that lies on top of the piece at one end and under
 * it at the other does not go through it: it lets go, goes round the
 * outside and takes it again (`regripReach`), and is off the piece on the
 * way. When both hands trade faces they go one after the other, so one
 * always has the piece.
 */
export function changePose(a: Pose, b: Pose, u: number, regrip?: Regrip): Pose {
    const windows =
        regrip && u > 0 && u < 1
            ? regripWindows(a, b, regrip.section)
            : { right: null, left: null };
    // while the first of two hands is off it, the piece moves only as the one holding it would
    const frame = frameBetween(
        a.frame,
        b.frame,
        regrip && windows.right && windows.left ? heldShare(regrip.at) : u,
    );
    const on = { ...onBetween(a.on, b.on, u) };
    const hand = (side: Side) => {
        const ends = [
            [a[side], a.frame],
            [b[side], b.frame],
        ] as [[Reach, Frame], [Reach, Frame]];
        // A hand that is away from the piece at one end (an arm hanging at
        // the side) is not the piece's to carry: it goes straight through
        // the body's space. Carried in the piece's frame, it would swing
        // with the piece, and through the chest when the piece turns over.
        const away =
            a.free?.[side] || b.free?.[side]
                ? 1
                : !a.on[side] && b.on[side]
                  ? awayFrom(a[side], a.frame)
                  : a.on[side] && !b.on[side]
                    ? awayFrom(b[side], b.frame)
                    : 0;
        if (away > 0) {
            const straight = mixReach(a[side], b[side], side, u);
            if (away >= 1) return straight;
            const carried = carriedReach(...ends, frame, side, u);
            return {
                ...straight,
                wrist: lerp(carried.wrist, straight.wrist, away),
                fingers: directionBetween(
                    carried.fingers,
                    straight.fingers,
                    away,
                ),
            };
        }
        const window = windows[side];
        if (!window || !regrip) return carriedReach(...ends, frame, side, u);
        const v = (regrip.at - window[0]) / (window[1] - window[0]);
        if (v > 0 && v < 1) on[side] = false;
        return regripReach(
            ...ends,
            frame,
            side,
            regrip.section,
            v,
            clamped(regrip.at),
        );
    };
    return {
        frame,
        right: hand("right"),
        left: hand("left"),
        head: mixHead(a.head, b.head, u),
        on,
    };
}

const Z: Vec3 = [0, 0, 1];
/** Where a hand's middle is for a grip `on` meters up the piece and `lift` off its line toward its top. */
const gripPoint = (frame: Frame, on: number, lift = 0): Vec3 =>
    toBody(frame, [0, lift, on]);
/** A hand reaching across the piece from its own shoulder: the fingers square to the piece. */
function fingersAcross(side: Side, grip: Vec3, frame: Frame): Vec3 {
    const axis = rotate(frame.q, Z);
    const reach = across(sub(grip, SHOULDER[side]), axis);
    // the arm along the piece: reach across it going forward instead
    return Math.hypot(...reach) > 1e-6 ? unit(reach) : unit(across(Z, axis));
}
/** Where a key's hand reaches with the piece at `frame`. */
export function reachOfHand(hand: HandKey, frame: Frame, side: Side): Reach {
    const out = hand.out ?? KEY_ELBOW[side];
    if (!("on" in hand)) {
        const fingers = unit(hand.fingers);
        return {
            wrist: hand.wrist,
            fingers,
            out,
            roll: hand.palm
                ? {
                      handTurn: handTurnOf(
                          side,
                          hand.wrist,
                          fingers,
                          out,
                          hand.palm,
                      ),
                  }
                : {},
        };
    }
    const grip = gripPoint(frame, hand.on, hand.lift);
    const fingers = hand.fingers
        ? unit(hand.fingers)
        : fingersAcross(side, grip, frame);
    const wrist = sub(grip, mul(fingers, PALM));
    return {
        wrist,
        fingers,
        out,
        // as a turn of the hand, which blends without a jump where a palm can't
        roll: hand.palm
            ? { handTurn: handTurnOf(side, wrist, fingers, out, hand.palm) }
            : {},
    };
}
/**
 * How far short of the arm's full length a waiting arm reaches, meters. A
 * dead straight arm has no bend plane, so nothing says how its bones are
 * rolled; this much short, the elbow is about 3 degrees from straight and
 * bends where `out` says.
 */
const READY_SHORT = 0.0002;
export const READY_REACH = UPPER_ARM + FOREARM - READY_SHORT;
/**
 * Where the arms wait while a piece is in the air (owner, 2026-12-11;
 * docs/3d/technique.md): the left arm straight up from the shoulder, the
 * right straight down by the outside of the right leg, each hand flat and
 * in line with its forearm (blade hands), the palms in toward the body.
 * Every toss waits like this unless its `air.ready` gives a hand of its
 * own. The elbows' little bend is out to the side, so the arm doesn't flip
 * on its way from or to a grip.
 */
export const READY_ARMS: Record<Side, HandKey> = {
    left: {
        wrist: add(SHOULDER_L, [0, READY_REACH, 0]),
        fingers: [0, 1, 0],
        out: [1, 0, 0],
        // toward the performer's right
        palm: [-1, 0, 0],
    },
    right: {
        wrist: add(SHOULDER_R, [0, -READY_REACH, 0]),
        fingers: [0, -1, 0],
        out: [-1, 0, 0],
        // toward the thigh
        palm: [1, 0, 0],
    },
};

/**
 * An arm by the performer's side: straight down from the shoulder outside
 * the leg, the hand flat and in line with the forearm (a relaxed blade
 * hand), the palm in toward the thigh. Where the free arm is in a drop
 * spin (owner, 2026-12-12; docs/3d/technique.md). The elbow's little bend
 * is back, as a hanging arm's is: the palm then faces the thigh a quarter
 * turn from where the arm's bend leaves the hand, and not half a turn, as
 * it would with the elbow out to the side.
 */
export const SIDE_ARMS: Record<Side, HandKey> = {
    right: {
        wrist: add(SHOULDER_R, [0, -READY_REACH, 0]),
        fingers: [0, -1, 0],
        out: [-0.3, 0, -1],
        // toward the thigh
        palm: [1, 0, 0],
    },
    left: {
        wrist: add(SHOULDER_L, [0, -READY_REACH, 0]),
        fingers: [0, -1, 0],
        out: [0.3, 0, -1],
        // toward the thigh
        palm: [-1, 0, 0],
    },
};

/** A hand `u` of the way from key hand `a` to `b`, the piece at `frame`. */
function handBetween(
    a: HandKey,
    b: HandKey,
    frame: Frame,
    side: Side,
    u: number,
): Reach {
    const reach = mixReach(
        reachOfHand(a, frame, side),
        reachOfHand(b, frame, side),
        side,
        u,
    );
    if (!("on" in a && "on" in b)) return reach;
    // on the piece at both keys: the grip point slides along it and the hand stays on
    const grip = gripPoint(
        frame,
        a.on + (b.on - a.on) * u,
        (a.lift ?? 0) + ((b.lift ?? 0) - (a.lift ?? 0)) * u,
    );
    return { ...reach, wrist: sub(grip, mul(reach.fingers, PALM)) };
}

export const poseOfKey = (k: MoveKey): Pose => {
    const frame = frameOf(k.piece);
    return {
        frame,
        right: reachOfHand(k.right, frame, "right"),
        left: reachOfHand(k.left, frame, "left"),
        head: k.head,
        on: { right: "on" in k.right, left: "on" in k.left },
    };
};
/** The pose `u` of the way from key `a` to key `b`. */
function poseBetween(a: MoveKey, b: MoveKey, u: number): Pose {
    const frame = frameBetween(frameOf(a.piece), frameOf(b.piece), u);
    return {
        frame,
        right: handBetween(a.right, b.right, frame, "right", u),
        left: handBetween(a.left, b.left, frame, "left", u),
        head: mixHead(a.head, b.head, u),
        on: onBetween(
            { right: "on" in a.right, left: "on" in a.left },
            { right: "on" in b.right, left: "on" in b.left },
            u,
        ),
    };
}
/** The keys' pose at count `t`, at a steady rate from key to key; the first or last key outside them. */
export function trackPose(keys: readonly MoveKey[], t: number): Pose {
    const next = keys.findIndex((k) => k.at > t);
    if (next === 0) return poseOfKey(keys[0]);
    if (next < 0) return poseOfKey(keys[keys.length - 1]);
    const [a, b] = [keys[next - 1], keys[next]];
    return poseBetween(a, b, (t - a.at) / (b.at - a.at));
}

/** The balance point of a piece at `frame`, `balance` meters up its +Z. */
export const balancePoint = (frame: Frame, balance: number): Vec3 =>
    add(frame.o, mul(rotate(frame.q, Z), balance));

/** A hand key's hand off the piece. */
export type FreeHand = Extract<HandKey, { wrist: Vec3 }>;
/** A free hand `u` of the way from `a` to `b`, at an even pace. */
export function freeEvenly(a: FreeHand, b: FreeHand, u: number): FreeHand {
    const mix = (x: Vec3 | undefined, y: Vec3 | undefined): Vec3 =>
        add(mul(x ?? [0, 0, 0], 1 - u), mul(y ?? [0, 0, 0], u));
    return {
        wrist: mix(a.wrist, b.wrist),
        fingers: mix(a.fingers, b.fingers),
        palm: mix(a.palm, b.palm),
        out: mix(a.out, b.out),
    };
}
/** A free hand `u` of the way from `a` to `b`, eased. */
export const freeBetween = (a: FreeHand, b: FreeHand, u: number): FreeHand =>
    freeEvenly(a, b, eased(u));
/**
 * How far a spinning hand's palm has turned with the piece `t` of the way
 * through a turn, in quarter turns: flat at the start (horizontal), on its
 * edge by a quarter of the way round (vertical), there until halfway, and
 * flat again by the end, where it has the piece as it began.
 */
export const palmTurned = (t: number) =>
    t <= 0.25 ? eased(t / 0.25) : t <= 0.5 ? 1 : 1 - eased((t - 0.5) / 0.4);
