/**
 * The sabre family: its holds, positions and moves. The sabre's frame
 * (guard.ts): the origin at the guard, +Z along the blade to the point
 * (0.82 m), the grip 0.12 m behind and the pommel at -0.14; +Y the blade's
 * flat, +X its edge, and the blade curves back toward -X, 0.085 m off
 * straight at the point. Frame and landmarks as in `holds.ts`. Pure: no
 * three.js.
 *
 * Every rule here is a first take (2026-12-12): no count-by-count written
 * source exists for most sabre work. docs/3d/guard/sabre.md lists them for
 * the owner or a guard instructor to check.
 */
import {
    FOREARM,
    SHOULDER_L,
    UPPER_ARM,
    add,
    dot,
    mul,
    sub,
    unit,
} from "../instruments/arm";
import type { Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily, HoldRef } from "./index";
import type { GuardMove, HandKey, MoveKey } from "./move";
import { TOSS_PEAK } from "./arc";
import { cross } from "./frame";
import { PALM, READY_ARMS, SIDE_ARMS, holdOfPose, poseOfKey } from "./pose";

/** Where a hand goes on the sabre, meters up its +Z from the guard. */
const ON = {
    /** The middle of the grip, inside the knuckle bow: where the left hand holds the hilt. */
    hilt: -0.065,
    /** The balance point, toward the hilt: what a toss turns about. A first take off the model. */
    balance: 0.18,
    /** On the blade for the vertical: the right hand at chest height. */
    chest: 0.2,
    /** Mid-arc of the blade (it runs from 0.015 to 0.815): where the right hand holds it. */
    blade: 0.41,
} as const;

const DEG = Math.PI / 180;
const FORWARD: Vec3 = [0, 0, 1];

/** The way the point is, turned `tipDeg` counterclockwise as the performer sees it from pointing to their right. */
const toTip = (tipDeg: number): Vec3 => [
    -Math.cos(tipDeg * DEG),
    Math.sin(tipDeg * DEG),
    0,
];
/**
 * The way the blade's back edge faces with the point turned `tipDeg`: up
 * when the sabre is level, so a level blade's curve lifts its point.
 */
const toBack = (tipDeg: number): Vec3 => [
    Math.sin(tipDeg * DEG),
    Math.cos(tipDeg * DEG),
    0,
];

/**
 * The sabre in the plane across the body, its flat to the front: the point
 * `on` meters up it at `at`, the tip turned `tipDeg` counterclockwise as
 * the performer sees it from pointing to their right (0: level, the hilt
 * to the performer's left and the edge down; 90: point up).
 */
function sabreAt(at: Vec3, tipDeg: number, on: number): Hold["instrument"] {
    const z = toTip(tipDeg);
    return { origin: sub(at, mul(z, on)), bellAxis: z, capsAxis: FORWARD };
}

/** A hand wrapped round the sabre from the body's side, fingers forward, its palm on the edge: under a level sabre, palm up. */
const under = (on: number, tipDeg: number, out?: Vec3): HandKey => ({
    on,
    fingers: FORWARD,
    palm: toBack(tipDeg),
    ...(out ? { out } : {}),
});
/** The same hand on the back edge: over a level sabre, palm down. */
const over = (on: number, tipDeg: number, out?: Vec3): HandKey => ({
    on,
    fingers: FORWARD,
    palm: mul(toBack(tipDeg), -1),
    ...(out ? { out } : {}),
});

/**
 * Where the elbows go in a flat: down by the sides and a little back, the
 * arms hanging from the shoulders (as the rifle's flats).
 */
const FLAT_ELBOW_RIGHT: Vec3 = [-0.6, -1, -0.25];
const FLAT_ELBOW_LEFT: Vec3 = [0.6, -1, -0.25];

/**
 * Right flat's grips at a tilt (first take): the right hand under the
 * blade at mid-arc, palm up, the blade lying in it; the left hand over the
 * hilt, palm down. The thumbs point the same way, toward the tip.
 */
const rightFlatGrips = (tipDeg: number): Pick<MoveKey, "right" | "left"> => ({
    right: under(ON.blade, tipDeg, FLAT_ELBOW_RIGHT),
    left: over(ON.hilt, tipDeg, FLAT_ELBOW_LEFT),
});
/**
 * Left flat's grips at a tilt (first take): the hands turned over where
 * they are. The right hand over the blade, palm down; the left under the
 * hilt, palm up.
 */
const leftFlatGrips = (tipDeg: number): Pick<MoveKey, "right" | "left"> => ({
    right: over(ON.blade, tipDeg, FLAT_ELBOW_RIGHT),
    left: under(ON.hilt, tipDeg, FLAT_ELBOW_LEFT),
});

/** The grips of the sabre's two flats, as hand keys on the sabre. */
export const SABRE_GRIPS = {
    rightFlat: rightFlatGrips(0),
    leftFlat: leftFlatGrips(0),
} as const satisfies Record<string, Pick<MoveKey, "right" | "left">>;

/**
 * The line both flats hold the sabre on (first take): level across the
 * front of the body at the waist, the hilt to the performer's left and the
 * point to their right, the flat to the front and the edge down, so the
 * curve of the blade carries the tip up. The guard is in front of the left
 * hip; the hands sit either side of the center line.
 */
const FLAT_GUARD: Vec3 = [0.16, 1.08, 0.26];
const FLAT_LINE = sabreAt(FLAT_GUARD, 0, 0);

/** The sabre on the flat line in `grips`, as a hold of `state`. */
const flatHold = (
    state: HoldRef,
    grips: Pick<MoveKey, "right" | "left">,
): Hold => ({
    ...holdOfPose(poseOfKey({ at: 0, piece: FLAT_LINE, ...grips }), {
        family: "sabre",
        state,
    }),
    // the line as written, not as it comes back through the piece's frame
    instrument: FLAT_LINE,
});

/**
 * Right flat: the sabre's `up`, and so the hold of a sabre performer with
 * no Position cue, so it keeps that state (it was `sabre.set`). Carry and
 * trail are right flat too.
 */
const RIGHT_FLAT_HOLD = flatHold("up", SABRE_GRIPS.rightFlat);
/** Left flat: the line right flat has, both hands turned over. */
const LEFT_FLAT_HOLD = flatHold("sabre.leftFlat", SABRE_GRIPS.leftFlat);

export const SABRE_HOLDS: Record<HoldState, Hold> = {
    up: RIGHT_FLAT_HOLD,
    carry: flatHold("carry", SABRE_GRIPS.rightFlat),
    trail: flatHold("trail", SABRE_GRIPS.rightFlat),
};

/**
 * Vertical (first take): the blade up on the body's center line, a hand's
 * width in front of the chest, its flat to the front. The left hand keeps
 * the hilt, at the belly button; the right holds the blade at chest
 * height. Each hand wraps the sabre from its own side, the fingers across
 * the front.
 */
const VERTICAL_GUARD: Vec3 = [0, 1.15, 0.25];
const VERTICAL_LINE = sabreAt(VERTICAL_GUARD, 90, 0);
const SABRE_VERTICAL: Hold = {
    ...holdOfPose(
        poseOfKey({
            at: 0,
            piece: VERTICAL_LINE,
            // thumbs up: each palm on the sabre from its own side
            right: {
                on: ON.chest,
                fingers: unit([0.7, 0, 0.7]),
                palm: unit([0.7, 0, -0.7]),
                out: FLAT_ELBOW_RIGHT,
            },
            left: {
                on: ON.hilt,
                fingers: unit([-0.7, 0, 0.7]),
                palm: unit([-0.7, 0, -0.7]),
                out: FLAT_ELBOW_LEFT,
            },
        }),
        { family: "sabre", state: "sabre.vertical" },
    ),
    instrument: VERTICAL_LINE,
};

/** How far in front of the body a toss turns, clear of the face. */
const TOSS_PLANE = 0.3;
/** Shoulder height: where the balance point is when a hilt toss leaves the hands. */
const SHOULDER_HEIGHT = 1.4;
/**
 * Where the balance point is at the hilt toss's prep: between the left
 * hip, where the left hand has the hilt, and the right shoulder, where the
 * right hand has the blade.
 */
const PREP_HEIGHT = 1.2;
const PREP_PLANE = 0.28;
/** The hilt toss's prep, degrees: the shoulder-to-hip angle. */
const HILT_DIP = 45;
/** How far above level the hilt is when the sabre leaves the hands, degrees. */
const RELEASE_TILT = 30;

/** The right elbow through a hilt toss's prep: lifted out to the performer's right, the forearm coming in over the blade. */
const OVER_ELBOW_RIGHT: Vec3 = [-1, -0.1, 0];
/**
 * The grips a hilt toss leaves, at a tilt: the right hand turned over on
 * top of the blade at mid-arc, palm down, to push it; the left as right
 * flat has it, on the hilt, to lift it.
 */
const tossGrips = (tipDeg: number): Pick<MoveKey, "right" | "left"> => ({
    right: over(ON.blade, tipDeg, OVER_ELBOW_RIGHT),
    left: over(ON.hilt, tipDeg, FLAT_ELBOW_LEFT),
});

/**
 * The prep of a hilt toss, from the count before the release to the
 * release. On that count the sabre is on the shoulder-to-hip angle: tilted
 * `dip` degrees about its balance point, the hilt and the left hand down
 * at the left hip, the blade and the right hand up at the right shoulder,
 * the right hand turned over on top of the blade (`tossGrips`). From there the right hand pushes the blade down
 * and the left arm lifts the hilt: the sabre swings through level and
 * leaves the hands a count later, on the click, the hilt `RELEASE_TILT`
 * above level at shoulder height. The swing is the throw, so it gathers
 * speed: the keys follow the square of the time since the prep.
 */
function prepAndThrow(dip: number): MoveKey[] {
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const tipDeg = dip - (RELEASE_TILT + dip) * through;
        return {
            at,
            piece: sabreAt(
                [
                    0,
                    PREP_HEIGHT + (SHOULDER_HEIGHT - PREP_HEIGHT) * through,
                    PREP_PLANE + (TOSS_PLANE - PREP_PLANE) * through,
                ],
                tipDeg,
                ON.balance,
            ),
            ...tossGrips(tipDeg),
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(swing);
}

/**
 * The hilt toss, thrown by its number (1 to 10): the cue's `turns` setting
 * is how many times the sabre turns in the air, and sets how high it goes,
 * from the rifle's table. It turns in the plane across the body about its
 * balance point, and is caught directly in right flat, the right hand
 * wrapping the blade, where the performer stays.
 *
 * The prep is a count and a half. Over the first half count the right hand
 * turns over where it is, onto the top of the blade, as the sabre goes to the shoulder-to-hip angle, which is hit on the
 * count before the release (`prepAndThrow`). Over the last count the right
 * hand pushes the blade down and the left arm lifts the hilt, so the hilt
 * comes up on the performer's left and, in the air, goes over the top:
 * clockwise as the performer sees it, so `turnSign` is -1. The left arm
 * then waits straight up and the right straight down (`READY_ARMS`).
 *
 * A first take: the written sequence gives the prep three counts (invert
 * the right hand, right hand over the blade, prep to the angle) and says
 * neither which end is up at the angle nor how far the sabre has turned at
 * the release. The hilt low follows the rifle's dip, whose release hand is
 * low too.
 */
const HILT_TOSS: GuardMove = {
    id: "sabre.toss",
    family: "sabre",
    kind: "toss",
    lead: 1.5,
    dip: HILT_DIP,
    keys: prepAndThrow(HILT_DIP),
    ends: "sabre.rightFlat",
    air: {
        turns: "setting",
        turnSign: -1,
        plane: "toaster",
        balance: ON.balance,
        // the arms wait as every toss's do (`READY_ARMS`), the eyes on the sabre
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/** The right side of the body, where a blade toss turns: the right hand's track, a little outside the shoulder. */
const TRACK_SIDE = -0.26;
/** The right hand on its track at the blade toss's dip, and at its release. */
const TRACK_LOW = 1.02;
const TRACK_HIGH = 1.5;
/** How far below level the tip is at the blade toss's dip, and above it at the release, degrees. */
const BLADE_DIP = 20;
const BLADE_RELEASE_TILT = 30;
/** The right elbow under the hand on the track: lower than the hand all the way up. */
const TRACK_ELBOW: Vec3 = [-0.4, -1, -0.3];
/** How far short of straight the left arm is when it gets overhead, meters (as `READY_ARMS`). */
const ARM_SHORT = 0.0002;

/**
 * How far up its way the left arm is when a blade toss leaves the right
 * hand: most of the way, and straight up a moment later, in the air. All
 * the way by the release turns the hand faster than the arms' checks allow
 * when a toss right behind another move has only part of its prep.
 */
const LEFT_ARM_AT_RELEASE = 0.6;
/**
 * The left arm `u` (0 to 1) of its way from hanging at the side to
 * straight up from the shoulder, where every toss's left arm waits
 * (`READY_ARMS`): it rises out to the performer's left, a little behind
 * the shoulders' line, the hand flat and in line with the arm, its palm
 * turning in toward the body by the top. It stays clear of the sabre all
 * the way (0.36 m from its line at the nearest), so a change of pose takes
 * the hand nearly straight from the hilt to the arm and hardly carries it
 * with the sabre: `changePose` carries a hand within 0.2 m of the piece,
 * takes one 0.4 m or more away straight, and blends between the two.
 */
function leftArmUp(u: number): HandKey {
    if (u >= 1) return READY_ARMS.left;
    const lift = (-90 + 180 * u) * DEG;
    const direction = unit([
        Math.cos(lift),
        Math.sin(lift),
        -0.15 * Math.cos(lift),
    ]);
    const reach = 0.42 + (UPPER_ARM + FOREARM - ARM_SHORT - 0.42) * u;
    // the elbow's bend is back and out at the bottom, as a flat's, and out to the side at the top, as the waiting arm's
    const out: Vec3 = [0.5 + 0.5 * u, -0.3 * (1 - u), -0.8 * (1 - u)];
    // The hand is turned from where the bend plane leaves it, half a turn
    // by the top (palm in), by one steady turn that never changes side.
    const forward = cross(out, direction);
    const rest = unit(sub(forward, mul(direction, dot(forward, direction))));
    const turn = 180 * u * DEG;
    const thumb = add(
        mul(rest, Math.cos(turn)),
        mul(cross(direction, rest), Math.sin(turn)),
    );
    return {
        wrist: add(SHOULDER_L, mul(direction, reach)),
        fingers: direction,
        out,
        palm: cross(direction, thumb),
    };
}

/**
 * The prep of a blade toss, from the count before the release to the
 * release: the right hand alone has the sabre, under the blade at mid-arc,
 * and lifts straight up its track on the right side of the body, the elbow
 * under the hand. At the dip the tip is `dip` degrees below level; the
 * lift turns it up through level, counterclockwise as the performer sees
 * it, the way a lift from the blade sends a sabre whose weight is at the
 * hilt. The left hand has let go of the hilt and rises out to the side.
 */
function trackAndThrow(dip: number): MoveKey[] {
    const lift = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const tipDeg = -dip + (BLADE_RELEASE_TILT + dip) * through;
        return {
            at,
            piece: sabreAt(
                [
                    TRACK_SIDE,
                    TRACK_LOW + (TRACK_HIGH - TRACK_LOW) * through,
                    TOSS_PLANE,
                ],
                tipDeg,
                ON.blade,
            ),
            right: under(ON.blade, tipDeg, TRACK_ELBOW),
            left: leftArmUp(LEFT_ARM_AT_RELEASE * (1 + at)),
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(lift);
}

/**
 * The blade toss, thrown by its number (1 to 3; its cue's field holds the
 * range). The right hand has the blade at mid-arc, flat to the front, and
 * its forearm lifts on the right side of the body like a track; the sabre
 * turns on the right side, counterclockwise as the performer sees it, and
 * comes down into right flat. The free arm is straight up from the
 * release. Heights are the first three of the rifle's table.
 *
 * A first take: the direction, the dip and the release height have no
 * written source. The thumb on the back edge can't be shown: the hand has
 * no fingers.
 */
/** The highest number a blade toss takes (the cue library's `sabre.bladeToss` field says the same). */
const BLADE_TOSS_MOST = 3;
const BLADE_TOSS: GuardMove = {
    id: "sabre.bladeToss",
    family: "sabre",
    kind: "toss",
    lead: 1.5,
    dip: BLADE_DIP,
    keys: trackAndThrow(BLADE_DIP),
    ends: "sabre.rightFlat",
    air: {
        turns: "setting",
        turnSign: 1,
        plane: "toaster",
        balance: ON.balance,
        // a 1 to a 3, at the rifle's heights for them: a stored number past 3 plays as the 3
        peaks: TOSS_PEAK.slice(0, BLADE_TOSS_MOST),
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/**
 * How much a spin pulses, as a share of its speed: it is that much slower
 * as it passes each count, where the other hand has its end, and that
 * much faster half a count on. Whole turns still land on the counts.
 * Without it a spin that comes out of vertical or settles into it, turning
 * as it does, turns the blade 18 degrees in a sample, over the 17 the move
 * checks allow.
 */
const SPIN_PULSE = 0.2;
/** How far round a spin is `t` of the way through its count, in turns. */
const spun = (t: number) =>
    t - (SPIN_PULSE * Math.sin(2 * Math.PI * t)) / (2 * Math.PI);
/** A spin's keys in each turn: a sixteenth of a turn apart, so the guard keeps to its circle. */
const SPIN_KEYS = 16;
const eased = (u: number) => {
    const c = Math.min(1, Math.max(0, u));
    return c * c * (3 - 2 * c);
};
/**
 * How far the spinning hand's palm has turned with the sabre `t` of the
 * way through a turn, in quarter turns (as the rifle's): flat on the
 * count, on its edge by a quarter of the way round, there until halfway,
 * and flat again by the end.
 */
const palmTurned = (t: number) =>
    t <= 0.25 ? eased(t / 0.25) : t <= 0.5 ? 1 : 1 - eased((t - 0.5) / 0.4);

type Free = Extract<HandKey, { wrist: Vec3 }>;
/** A free hand `u` of the way from `a` to `b`, eased. */
function freeBetween(a: Free, b: Free, u: number): Free {
    const e = eased(u);
    const mix = (x: Vec3 | undefined, y: Vec3 | undefined): Vec3 =>
        add(mul(x ?? [0, 0, 0], 1 - e), mul(y ?? [0, 0, 0], e));
    return {
        wrist: mix(a.wrist, b.wrist),
        fingers: mix(a.fingers, b.fingers),
        palm: mix(a.palm, b.palm),
        out: mix(a.out, b.out),
    };
}

/**
 * One turn of a spin in one hand, a count long, out of right flat's own
 * grips: `way` 1 counterclockwise as the performer sees it, -1 clockwise.
 *
 * The sabre turns about the spinning hand's grip, which stays where right
 * flat has it, and that hand never leaves it. The other hand has its end
 * on the count and lets it go: its arm drops to the performer's side
 * (owner, 2026-12-12, of the flag's and the rifle's drop spins: "the free
 * arm should be by their side"; for the sabre, the same rule is this
 * file's reading) and comes back only to take its end again.
 *
 * Counterclockwise the sabre turns in the right hand, under the blade's
 * mid-arc, whose palm turns with the blade from flat to on its edge over
 * the first quarter turn and comes back flat for the next; the left hand,
 * on top of the hilt, pushes it down, and comes back up beside the hilt's
 * circle and onto it for the last sixteenth of the turn. Clockwise it
 * turns in the left hand, on top of the hilt, palm down all the way; the
 * right hand, under the blade, lets the blade drop away, and is back
 * under where right flat has it for the blade to come down into.
 */
function spinKeys(way: 1 | -1): MoveKey[] {
    const spins = way === 1 ? "right" : "left";
    const other = spins === "right" ? "left" : "right";
    const onOf = { right: ON.blade, left: ON.hilt };
    const elbowOf = { right: FLAT_ELBOW_RIGHT, left: FLAT_ELBOW_LEFT };
    const pivot = add(FLAT_GUARD, mul(toTip(0), onOf[spins]));
    const pushedAt = add(FLAT_GUARD, mul(toTip(0), onOf[other]));
    // toward the performer's own side of the other hand
    const outward = other === "left" ? 1 : -1;
    const pushWrist = sub(pushedAt, mul(FORWARD, PALM));
    /** The other hand off the sabre, its wrist `[out, up, forward]` from where right flat has it, its palm as there. */
    const free = (by: Vec3): Free => ({
        wrist: add(pushWrist, [by[0] * outward, by[1], by[2]]),
        fingers: FORWARD,
        palm: [0, other === "left" ? -1 : 1, 0],
        out: elbowOf[other],
    });
    const side = SIDE_ARMS[other] as Free;
    // Where the hand is an eighth of a turn before the count. The left,
    // which comes onto the hilt from on top: lifted beside the hilt's
    // circle as the hilt comes over. The right, which the blade comes
    // down into: under where right flat has the blade, open.
    const ready =
        other === "left" ? free([0.005, 0.26, 0]) : free([0, -0.02, 0]);
    // just off its grip as its end leaves
    const lets = free([0, other === "left" ? -0.008 : -0.02, 0]);
    /** Keys (sixteenths of the turn) by which the arm is down at the side, and from which it comes back up. */
    const [DOWN_BY, UP_FROM] = [5, 9];
    const tipAt = (t: number) => 360 * way * spun(t);
    const spinningAt = (t: number): HandKey =>
        spins === "right"
            ? under(ON.blade, 90 * way * palmTurned(t), elbowOf.right)
            : over(ON.hilt, 0, elbowOf.left);
    /** The other hand on its end, as right flat has it, the sabre turned as at `t`. */
    const holdingAt = (t: number): HandKey =>
        other === "left"
            ? over(ON.hilt, tipAt(t), elbowOf.left)
            : under(ON.blade, tipAt(t), elbowOf.right);
    const key = (at: number, spinning: HandKey, holder: HandKey): MoveKey =>
        ({
            at,
            piece: sabreAt(pivot, tipAt(at), onOf[spins]),
            [spins]: spinning,
            [other]: holder,
        }) as unknown as MoveKey;
    const keys: MoveKey[] = [];
    for (let k = 0; k <= SPIN_KEYS; k++) {
        const t = k / SPIN_KEYS;
        const holder =
            k === 0 || k === SPIN_KEYS
                ? holdingAt(0)
                : // the left rides the hilt down the last sixteenth; the right waits under the blade
                  k === SPIN_KEYS - 1 && other === "left"
                  ? holdingAt(t)
                  : k < DOWN_BY
                    ? freeBetween(lets, side, k / DOWN_BY)
                    : k <= UP_FROM
                      ? side
                      : freeBetween(
                            side,
                            ready,
                            Math.min(
                                1,
                                (k - UP_FROM) / (SPIN_KEYS - 2 - UP_FROM),
                            ),
                        );
        // off the sabre from the first instant after the count: the end goes faster than the arm can follow
        if (k === 1) {
            const first = 1 / (4 * SPIN_KEYS);
            keys.push(key(first, spinningAt(first), lets));
        }
        keys.push(key(k === SPIN_KEYS ? 1 : t, spinningAt(t % 1), holder));
    }
    // the last key is the first, exactly
    keys[keys.length - 1] = { ...keys[0], at: 1 };
    return keys;
}

/**
 * The drop spin (first take): one turn a count in the plane across the
 * body, counterclockwise as the performer sees it, the way the rifle's
 * goes, out of right flat's grips. The left hand pushes the hilt down and
 * drops to the side; the sabre rolls over the right hand at the blade's
 * mid-arc, which stays where right flat has it; the right palm goes
 * horizontal, vertical, horizontal.
 *
 * It starts turning on its first click out of any position, coming out of
 * the position underneath over its first quarter count as it turns: the
 * sabre's flats share one line, so out of either the blade is on its way
 * at once.
 */
const DROP_SPIN: GuardMove = {
    id: "sabre.dropSpin",
    family: "sabre",
    kind: "spin",
    lead: 0,
    loop: 1,
    plane: "toaster",
    keys: spinKeys(1),
};

/**
 * The left spin (first take): the other way round, clockwise as the
 * performer sees it, in the left hand, and also out of right flat's
 * grips. The sabre turns about the hilt in the left hand, which stays on
 * top of it, palm down; the right hand lets the blade drop, goes to the
 * side, and is back under it for the blade to come down into on the
 * count.
 *
 * Until 2026-12-14 it started from left flat's grips, as the rifle's does.
 * A cue out of right flat, the default, then spent half a count changing
 * the hands over with the blade still, turned once, and spent half a
 * count changing back: it did not read as a spin.
 */
const LEFT_SPIN: GuardMove = {
    id: "sabre.leftSpin",
    family: "sabre",
    kind: "spin",
    lead: 0,
    loop: 1,
    plane: "toaster",
    keys: spinKeys(-1),
};

/** Counts a flourish takes to change from a position into its first key before it turns, and back after. */
const FLOURISH_ENTERS = 0.5;
/** How high the left hand has the hilt through a flourish, and how far in front of the body. */
const FLOURISH_HEIGHT = 1.2;
const FLOURISH_FRONT = 0.3;
/**
 * How far to each side of the center line the hand is for that side's
 * loop: out in front of its own hip for the left loop, and as far across
 * the body as the left arm reaches for the right one.
 */
const FLOURISH_LEFT = 0.25;
const FLOURISH_RIGHT = -0.12;
/**
 * The most the blade leans out to its loop's side, as the tangent of the
 * angle from straight front-to-back. It leans most three quarters of the
 * way round its loop, pointing back past the shoulder and the arm, and
 * about half as much at the bottom, where it points down past the hip.
 */
const FLOURISH_LEAN = 1.4;
/**
 * How far the blade points across the body, toward the other side, as it
 * goes forward at the start of each loop (a tangent, as `FLOURISH_LEAN`):
 * the two loops cross in front of the performer.
 */
const FLOURISH_CROSS = 0.7;
/** Keys per loop of a flourish. */
const FLOURISH_KEYS = 16;

/**
 * A flourish's two counts: a figure eight in the left hand, which has the
 * hilt. One loop a count, the first on the performer's left and the second
 * on their right. In each the blade starts point up, goes forward, down,
 * back and up again, turning once about the hand, and leans out to its
 * side as it goes: straight up at the top, out past the hip at the bottom
 * and further out as it comes back past the shoulder. The hand is in front
 * of the body on the loop's own side and crosses the center line at the
 * top, between the loops, with the blade upright. The hilt turns in a
 * loose grip; the right arm is by the side.
 */
function flourishKeys(): MoveKey[] {
    const n = 2 * FLOURISH_KEYS;
    const [middle, half] = [
        (FLOURISH_LEFT + FLOURISH_RIGHT) / 2,
        (FLOURISH_LEFT - FLOURISH_RIGHT) / 2,
    ];
    return Array.from({ length: n + 1 }, (_, i) => {
        // Round the eight: the first half is the left loop, the second
        // the right. The cue starts a quarter of the way round the left
        // loop, the blade pointing forward and across, so the blade is in
        // front of the body when the performer changes into the move and
        // when they change back.
        const around = (2 * Math.PI * ((i + n / 8) % n)) / n;
        const swing = Math.sin(around);
        const side = swing >= 0 ? 1 : -1;
        // out to the loop's side for most of it, crossing over quickly at the top
        const across = side * (1 - (1 - Math.abs(swing)) ** 3);
        // how far round its loop the blade is: up at 0, forward a quarter on, down at half
        const phase = 2 * around;
        // Across the body going forward, out past the hip at the bottom,
        // the furthest out as the blade comes back and up past the
        // shoulder, and upright at the top.
        const round = (phase % (2 * Math.PI)) / (2 * Math.PI);
        const lean =
            FLOURISH_LEAN * Math.sin(Math.PI * round ** 2.5) -
            (round < 0.4
                ? FLOURISH_CROSS * Math.sin((Math.PI * round) / 0.4) ** 2
                : 0);
        const point = unit([side * lean, Math.cos(phase), Math.sin(phase)]);
        const at: Vec3 = [
            middle + half * across,
            FLOURISH_HEIGHT,
            FLOURISH_FRONT,
        ];
        return {
            at: (2 * i) / n,
            piece: {
                origin: sub(at, mul(point, ON.hilt)),
                bellAxis: point,
                // the flat of the blade to the side: it cuts edge first
                capsAxis: [1, 0, 0],
            },
            left: {
                on: ON.hilt,
                fingers: unit([-0.5, 0.1, 0.85]),
                out: FLAT_ELBOW_LEFT,
            },
            right: SIDE_ARMS.right,
        };
    });
}

/**
 * The flourish (first take): a figure eight in one hand, two counts a
 * loop pair (`flourishKeys`). The reference pack names a sabre flourish
 * and describes none; the figure eight is the one form it describes, for
 * the flag ("continuous loop", "loose wrist, one hand"). The performer
 * takes half a count to change into its first key and half a count to
 * change back (`enters`), so a three-count cue is one whole figure eight
 * and a shorter one never turns: the cue value's `minLength` says so.
 */
const FLOURISH: GuardMove = {
    id: "sabre.flourish",
    family: "sabre",
    kind: "spin",
    lead: 0,
    loop: 2,
    // A label only (nothing reads it for a sabre): each loop is nearest
    // the front-to-back plane, which the format has no name for.
    plane: "toaster",
    enters: FLOURISH_ENTERS,
    keys: flourishKeys(),
};

export const SABRE: GuardFamily = {
    positions: {
        "sabre.rightFlat": RIGHT_FLAT_HOLD,
        "sabre.leftFlat": LEFT_FLAT_HOLD,
        "sabre.vertical": SABRE_VERTICAL,
    },
    moves: {
        "sabre.dropSpin": DROP_SPIN,
        "sabre.leftSpin": LEFT_SPIN,
        "sabre.flourish": FLOURISH,
        "sabre.toss": HILT_TOSS,
        "sabre.bladeToss": BLADE_TOSS,
    },
    defaultPosition: "sabre.rightFlat",
};
