/**
 * The rifle family: its holds, positions and moves. The rifle's frame
 * (guard.ts): the origin at the wrist of the stock where the right hand
 * holds it, +Z toward the muzzle (0.61 m), the butt 0.3 m behind, +Y the
 * rifle's top. Frame and landmarks as in `holds.ts`. Pure: no three.js.
 */
import { add, armTo, elbowFor, mul, sub, unit } from "../instruments/arm";
import type { Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily, HoldRef } from "./index";
import type { GuardMove, MoveKey } from "./move";
import { FOOT } from "./arc";
import {
    PALM,
    SHOULDER,
    SIDE_ARMS,
    eased,
    freeBetween,
    freeEvenly,
    holdOfPose,
    palmOf,
    palmTurned,
    poseOfKey,
    type FreeHand as Free,
    type Side,
} from "./pose";

/**
 * Where a hand goes on the rifle, meters up its +Z from the wrist of the
 * stock (`RIFLE_STATIONS` and the bolt plate in guard.ts).
 */
const ON = {
    /** Over the edge of the butt (the butt plate is at -0.3). */
    butt: -0.26,
    /** The wrist of the stock, where the right hand carries it. */
    neck: 0,
    /** The middle of the bolt plate (0.045 to 0.205): the balance point, which a toss turns about. */
    bolt: 0.125,
    /** A third of the rifle's length (0.91 m) back from the muzzle: where the left hand lifts a toss. */
    thirdFromTip: 0.307,
    /** Over the edge of the tip (the muzzle is at 0.61). */
    muzzle: 0.56,
} as const;

const PALM_UP: Vec3 = [0, 1, 0];
const PALM_DOWN: Vec3 = [0, -1, 0];
/**
 * A hand under the rifle, cradling it: the whole hand below the rifle's
 * line, the fingers reaching forward under it and a little up.
 */
const FINGERS_UNDER: Vec3 = [0, 0.2, 1];
/** A hand on top of the rifle: the whole hand above its line, the fingers forward over it and a little down. */
const FINGERS_OVER: Vec3 = [0, -0.2, 1];
/**
 * How far off the rifle's line a hand's middle is when it lies on the
 * wood, meters: the wood's edge there (`RIFLE_STATIONS`) and half a
 * hand's thickness. The line runs along the top of the butt and through
 * the middle of the fore-end.
 */
const LIFT = {
    overButt: 0.035,
    underNeck: -0.04,
    underForeEnd: -0.034,
    overTip: 0.026,
} as const;
/** How far in front of the body a toss turns, clear of the face. */
const TOSS_PLANE = 0.3;
/** Shoulder height: where the bolt is when a toss leaves the hands. */
const SHOULDER_HEIGHT = 1.4;

/**
 * The rifle in the plane across the body, muzzle to the performer's left:
 * its bolt at `height`, `plane` in front of the body (absent: where a
 * toss turns) and `side` to the performer's left of the center line
 * (absent: on it), the muzzle raised `tiltDeg` above level (the butt as far
 * below).
 */
function rifleAcross(
    height: number,
    tiltDeg: number,
    plane = TOSS_PLANE,
    side = 0,
): Hold["instrument"] {
    const a = (tiltDeg * Math.PI) / 180;
    const toMuzzle: Vec3 = [Math.cos(a), Math.sin(a), 0];
    return {
        origin: sub([side, height, plane], mul(toMuzzle, ON.bolt)),
        bellAxis: toMuzzle,
        capsAxis: [-Math.sin(a), Math.cos(a), 0],
    };
}

/**
 * Left flat's grips, which a toss leaves (owner, 2026-12-11,
 * docs/3d/technique.md): the left hand under the rifle, palm up, a third
 * of its length back from the tip; the right on top of the butt, palm
 * down. It lands in `RIGHT_FLAT`, the hands traded over and under.
 */
const LEFT_FLAT = {
    right: {
        on: ON.butt,
        lift: LIFT.overButt,
        fingers: FINGERS_OVER,
        palm: PALM_DOWN,
    },
    left: {
        on: ON.thirdFromTip,
        lift: LIFT.underForeEnd,
        fingers: FINGERS_UNDER,
        palm: PALM_UP,
    },
} as const;
/**
 * Right flat's grips, which a toss lands in (owner, 2026-12-11): the right
 * hand under the curve where the butt meets the middle (the neck), palm
 * up; the left on top of the edge of the tip, palm down; wrists below
 * elbows.
 */
const RIGHT_FLAT = {
    right: {
        on: ON.neck,
        lift: LIFT.underNeck,
        fingers: FINGERS_UNDER,
        palm: PALM_UP,
    },
    left: {
        on: ON.muzzle,
        lift: LIFT.overTip,
        fingers: FINGERS_OVER,
        palm: PALM_DOWN,
    },
} as const;

/**
 * The grips of the rifle's two flats, as hand keys on the rifle: the one
 * definition the positions and the toss's release and catch share.
 */
export const RIFLE_GRIPS = {
    leftFlat: LEFT_FLAT,
    rightFlat: RIGHT_FLAT,
} as const satisfies Record<string, Pick<MoveKey, "right" | "left">>;

/**
 * The line both flats hold the rifle on (owner, 2026-10-09, the line port
 * arms had): level across the front of the body at the waist, top up, the
 * neck in front of the right hip, the butt out past it and the tip to the
 * performer's left.
 */
const FLAT_LINE: Hold["instrument"] = {
    origin: [-0.15, 1.08, 0.22],
    bellAxis: [1, 0, 0],
    capsAxis: [0, 1, 0],
};

/**
 * Where the elbows go in a flat: down by the sides and a little back, the
 * arms hanging from the shoulders, not winged out.
 */
const FLAT_ELBOW_RIGHT: Vec3 = [-0.6, -1, -0.25];
const FLAT_ELBOW_LEFT: Vec3 = [0.6, -1, -0.25];

/** The rifle on `line` (absent: the flat line) in `grips`, the elbows bent to `elbows` (absent: a flat's), as a hold of `state`. */
const flatHold = (
    state: HoldRef,
    { right, left }: Pick<MoveKey, "right" | "left">,
    line: Hold["instrument"] = FLAT_LINE,
    elbows: { right: Vec3; left: Vec3 } = {
        right: FLAT_ELBOW_RIGHT,
        left: FLAT_ELBOW_LEFT,
    },
): Hold => ({
    ...holdOfPose(
        poseOfKey({
            at: 0,
            piece: line,
            right: { ...right, out: elbows.right },
            left: { ...left, out: elbows.left },
        }),
        { family: "rifle", state },
    ),
    // the line as written, not as it comes back through the piece's frame
    instrument: line,
});

/**
 * Right flat (owner, 2026-12-12): the rifle's `up`, and so the hold of a
 * rifle performer with no Position cue, so it keeps that state. Carry and
 * trail are right flat too.
 */
const RIGHT_FLAT_HOLD = flatHold("up", RIGHT_FLAT);
/** Left flat (owner, 2026-12-12): the line right flat has, the hands traded over and under. */
const LEFT_FLAT_HOLD = flatHold("rifle.leftFlat", LEFT_FLAT);

export const RIFLE_HOLDS: Record<HoldState, Hold> = {
    up: RIGHT_FLAT_HOLD,
    carry: flatHold("carry", RIGHT_FLAT),
    trail: flatHold("trail", RIGHT_FLAT),
};

/**
 * Vertical, a first take (it was "present" until the owner's 2026-12-12
 * ruling retired the military names): the rifle vertical on the body's
 * center line, muzzle up, its top toward the performer and the sling out
 * front. The right hand holds the wrist of the stock near the belly
 * button, the left the fore-end at chest height, the rifle a hand's width
 * in front of the chest. Each hand wraps the rifle from its own side, the
 * fingers across the front.
 */
const VERTICAL_GRIP: Vec3 = [0, 1.06, 0.25];
const VERTICAL_UP: Vec3 = [0, 1, 0];
/** How far up the rifle the left hand holds the fore-end. */
const VERTICAL_FORE_END = 0.28;
/** From the wrist to where the hand closes on the rifle. */
const VERTICAL_PALM = 0.07;
const VERTICAL_RIGHT_FINGERS: Vec3 = unit([0.7, 0, 0.7]);
const VERTICAL_LEFT_FINGERS: Vec3 = unit([-0.7, 0, 0.7]);
const RIFLE_VERTICAL: Hold = {
    family: "rifle",
    state: "rifle.vertical",
    right: armTo(
        "right",
        sub(VERTICAL_GRIP, mul(VERTICAL_RIGHT_FINGERS, VERTICAL_PALM)),
        VERTICAL_RIGHT_FINGERS,
        [-1, -0.4, 0.2],
    ),
    left: armTo(
        "left",
        sub(
            add(VERTICAL_GRIP, mul(VERTICAL_UP, VERTICAL_FORE_END)),
            mul(VERTICAL_LEFT_FINGERS, VERTICAL_PALM),
        ),
        VERTICAL_LEFT_FINGERS,
        [1, -0.3, 0],
    ),
    instrument: {
        origin: VERTICAL_GRIP,
        bellAxis: VERTICAL_UP,
        capsAxis: [0, 0, -1],
    },
};

/**
 * Right shoulder, a first take (2026-12-12): the carried rest. The rifle
 * stands upright on the right shoulder, muzzle up, leaning back a little
 * so it lies against the front of the shoulder, its top toward the
 * performer. The butt is in the right hand: the arm hangs nearly straight,
 * the hand cupped under the butt plate, palm up along the rifle, fingers
 * forward under the toe. The left arm hangs at the side.
 */
const SHOULDER_LEAN = (6 * Math.PI) / 180;
const SHOULDER_UP: Vec3 = [
    0,
    Math.cos(SHOULDER_LEAN),
    -Math.sin(SHOULDER_LEAN),
];
/** Where the butt plate's middle is: in front of the right hip, at the end of the hanging arm. */
const SHOULDER_BUTT: Vec3 = [-0.23, 1.0, 0.165];
const SHOULDER_PIECE: Hold["instrument"] = {
    origin: add(SHOULDER_BUTT, mul(SHOULDER_UP, 0.3)),
    bellAxis: SHOULDER_UP,
    capsAxis: [0, 0, -1],
};
const RIGHT_SHOULDER: Hold = {
    ...holdOfPose(
        poseOfKey({
            at: 0,
            piece: SHOULDER_PIECE,
            right: {
                // just under the butt plate, in the middle of it
                on: -0.31,
                lift: -0.035,
                fingers: [0, 0.25, 1],
                palm: SHOULDER_UP,
                out: [-0.3, 0, -1],
            },
            // The fingers a little forward of straight down, and the hand
            // a little in front of the leg: an arm that goes from here to
            // straight up for a toss then swings up in front of the body.
            left: {
                wrist: [0.25, 0.955, 0.07],
                fingers: [0, -0.92, 0.4],
                // bent a little out to the side, as the waiting arms of a toss are
                out: [1, 0, 0],
            },
        }),
        { family: "rifle", state: "rifle.rightShoulder" },
    ),
    instrument: SHOULDER_PIECE,
};

/**
 * Overhead flat's grips: both hands under the rifle, palms up, the right
 * under the neck as right flat has it and the left under the fore-end as
 * left flat has it. The arms come up under a rifle held over the head, so
 * a hand on top of it would be bent a quarter turn forward off its
 * forearm; and from here only one hand trades faces on the way to either
 * flat.
 */
const OVERHEAD_GRIPS = {
    right: RIGHT_FLAT.right,
    left: LEFT_FLAT.left,
} as const;
/**
 * The line overhead flat holds the rifle on: level across over the head,
 * top up, the tip to the performer's left, the two grips as far to each
 * side of the center line. Its line is 1.5 inches over the top of the head
 * and 8 inches in front of the body's center: forward of straight up, so
 * the arms stay bent and the wrists pass in front of the shoulders, not
 * through them, on the way down to a flat. Straight over the head (0.14 m
 * forward at the same height) the upper arms turn 40 degrees in a sample
 * in a spin's half-count change, the limit.
 */
const OVERHEAD_LINE: Hold["instrument"] = {
    origin: [-ON.thirdFromTip / 2, 1.8, 0.2],
    bellAxis: [1, 0, 0],
    capsAxis: [0, 1, 0],
};
/**
 * Where the elbows go overhead: out to the sides and down, the right a
 * little back. This sets the plane each arm bends in, and with it how the
 * hands are turned on their forearms; these keep the arms under the limits
 * through every move out of the position (measured: 35 degrees a sample at
 * most).
 */
const OVERHEAD_ELBOWS = {
    right: [-1, -0.5, -0.2] as Vec3,
    left: [1, -0.5, 0] as Vec3,
};
/**
 * Overhead flat, a first take (2026-12-14; the coordinator's call, not an
 * owner ruling): the rifle flat and level over the head, both hands under
 * it, the arms up and bent.
 */
const OVERHEAD_FLAT_HOLD = flatHold(
    "rifle.overheadFlat",
    OVERHEAD_GRIPS,
    OVERHEAD_LINE,
    OVERHEAD_ELBOWS,
);

/**
 * Where the bolt is at the dip. Higher than the flats' line: the approved
 * grips are 0.57 m apart along the rifle, 0.4 m apart in height at 45
 * degrees, and the left hand, down under the dipped fore-end, is at the
 * end of its arm.
 */
const DIP_HEIGHT = FLAT_LINE.origin[1] + 0.12;
/** In front of the body, a little further out than the flats hold the rifle, so the right arm has room behind the raised butt. */
const DIP_PLANE = 0.28;
/**
 * And a little to the performer's right of the center line, so the right
 * hand, up on the butt, is out beside the shoulder and not against it.
 */
const DIP_SIDE = -0.12;
/** How far above level the muzzle is when the rifle leaves the hands, degrees. */
const RELEASE_TILT = 30;
/**
 * The prep of a toss that dips `dip` degrees: its keys from the dip, on the
 * count before the release, to the release. On that count the rifle is
 * tilted `dip` degrees to the ground about its bolt, the tip and the left
 * hand down and the butt and the right hand up (owner, 2026-12-12), in
 * left flat's grips. From there the right hand drives the butt down and
 * the left lifts the tip: the rifle swings up through level and leaves the
 * hands a count later, on the click, the muzzle `RELEASE_TILT` above
 * level at shoulder height. The swing is the throw, so it gathers speed:
 * the keys follow the square of the time since the dip, closer together
 * toward the release, where the rifle moves fastest.
 */
function dipAndThrow(dip: number): MoveKey[] {
    /**
     * The right elbow `at` counts before the release: out to the
     * performer's right at the dip, level with the shoulder, the forearm
     * near level from it forward to the hand on the raised butt, and out
     * beside the shoulder still at the release.
     */
    const elbowAt = (at: number): Vec3 => {
        const through = Math.min(1, Math.max(0, 1 + at));
        return add(
            mul(DIP_ELBOW_RIGHT, 1 - through),
            mul(SWING_ELBOW_RIGHT, through),
        );
    };
    /** The rifle `at` counts before the release, that far through the swing. */
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        return {
            at,
            piece: rifleAcross(
                DIP_HEIGHT + (SHOULDER_HEIGHT - DIP_HEIGHT) * through,
                -dip + (RELEASE_TILT + dip) * through,
                DIP_PLANE + (TOSS_PLANE - DIP_PLANE) * through,
                DIP_SIDE * (1 - through),
            ),
            ...LEFT_FLAT,
            right: { ...LEFT_FLAT.right, out: elbowAt(at) },
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(swing);
}

/** Where the right elbow is at the release: out to the performer's right, a little under shoulder height. */
const SWING_ELBOW_RIGHT: Vec3 = [-1, -0.3, 0];
/**
 * Where the right elbow is at the dip: out to the performer's right and
 * as far back. The lean back is what gets it there inside the arms' limits
 * (`guardArms.test.ts`). On its way up from under the neck to the raised
 * butt the right wrist passes close in front of its shoulder, the arm
 * folded, and the elbow has to stick out somewhere: with a side that
 * points only out, it whips round behind the wrist's line in two samples
 * (the hand turned 44 degrees in one, over the limit of 40). Leaning back,
 * it goes out and back steadily as the arm folds and comes level as it
 * opens. Measured over the prep out of every rifle position: the arms turn
 * 28 degrees a sample at most with the whole prep and 30 with half a count
 * of it, under the prep's own 32.
 */
const DIP_ELBOW_RIGHT: Vec3 = [-1, 0, -0.8];

/** The rifle toss's dip, degrees (owner, 2026-12-12). */
const TOSS_DIP = 45;

/**
 * The toss, thrown by its number (owner, 2026-12-12; docs/3d/technique.md):
 * the cue's `turns` setting is how many times the rifle turns in the air,
 * and sets how high it goes. It turns in the plane across the body, leaves
 * from left flat's grips and is caught directly in right flat, where the
 * performer stays.
 *
 * The prep is a count and a half. Over the first half count the hands
 * trade to left flat's grips, going round the rifle one at a time, as the
 * rifle goes into the dip. The dip is hit on the count before the release
 * (`dipAndThrow`): the tip and the left hand down 45 degrees, the butt and
 * the right hand up. Over the last count the right hand presses the butt
 * down while the left lifts under the fore-end, a third of the rifle back
 * from its tip, so the muzzle comes up on the performer's left and, in the
 * air, goes over the top: the air's turn carries on the way the swing
 * goes. Seen by the performer that is clockwise, so `turnSign` is -1.
 *
 * A first take: the direction follows the right hand pushing the butt down
 * from a flat (muzzle to the performer's left). The owner has not yet
 * checked it against video.
 */
const TOSS: GuardMove = {
    id: "rifle.toss",
    family: "rifle",
    kind: "toss",
    lead: 1.5,
    dip: TOSS_DIP,
    keys: dipAndThrow(TOSS_DIP),
    // caught in right flat's grips at the waist, the arms already down and waiting
    ends: "rifle.rightFlat",
    air: {
        turns: "setting",
        turnSign: -1,
        plane: "toaster",
        balance: ON.bolt,
        // the arms wait as every toss's do (`READY_ARMS`), the eyes on the rifle
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/** The least prep a parallel toss is thrown with, counts (coordinator, 2026-12-14, a first take). */
const PARALLEL_MIN_PREP = 0.5;
/** How far a parallel toss is wound back on the count before its release, degrees: the muzzle away from the performer, the butt in. */
const PARALLEL_WIND = 25;
/** Where the bolt is on that count, its height and how far in front of the body: at the chest, under the release and further out. */
const PARALLEL_LOW: readonly [height: number, plane: number] = [1.2, 0.32];
/** Where the bolt is in overhead flat, and when a parallel toss leaves the hands and lands in them. */
const OVERHEAD_BOLT: Vec3 = add(OVERHEAD_LINE.origin, [ON.bolt, 0, 0]);
/**
 * The rifle level, top up, its bolt at `bolt`, `yawDeg` round from muzzle
 * to the performer's left, counterclockwise seen from above (the muzzle
 * comes in toward the performer; negative: it goes away).
 */
function rifleLevel(bolt: Vec3, yawDeg: number): Hold["instrument"] {
    const a = (yawDeg * Math.PI) / 180;
    const toMuzzle: Vec3 = [Math.cos(a), 0, -Math.sin(a)];
    return {
        origin: sub(bolt, mul(toMuzzle, ON.bolt)),
        bellAxis: toMuzzle,
        capsAxis: [0, 1, 0],
    };
}
/**
 * A parallel toss's prep from the count before its release: level at the
 * chest and wound back on that count, both hands under the rifle
 * (overhead flat's grips), then pushed up over the head and turned round
 * to square across the body, gathering speed as the numbered toss's swing
 * does (the square of the time since that count). It leaves the hands on
 * overhead flat's own line.
 */
function windAndPush(): MoveKey[] {
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map((at) => {
        const through = (1 + at) ** 2;
        const mix = (from: number, to: number) => from + (to - from) * through;
        const elbow = (from: Vec3, to: Vec3): Vec3 =>
            add(mul(from, 1 - through), mul(to, through));
        return {
            at,
            piece:
                at === 0
                    ? OVERHEAD_LINE
                    : rifleLevel(
                          [
                              OVERHEAD_BOLT[0],
                              mix(PARALLEL_LOW[0], OVERHEAD_BOLT[1]),
                              mix(PARALLEL_LOW[1], OVERHEAD_BOLT[2]),
                          ],
                          -PARALLEL_WIND * (1 - through),
                      ),
            right: {
                ...OVERHEAD_GRIPS.right,
                out: elbow(FLAT_ELBOW_RIGHT, OVERHEAD_ELBOWS.right),
            },
            left: {
                ...OVERHEAD_GRIPS.left,
                out: elbow(FLAT_ELBOW_LEFT, OVERHEAD_ELBOWS.left),
            },
        };
    });
}

/**
 * The parallel toss, a first take (2026-12-14): the rifle thrown flat and
 * turning level over the head, a helicopter, by its number. It leaves the
 * hands on overhead flat's line, both hands under it, turns
 * counterclockwise seen from above (the right hand pushes the butt away
 * and the left draws the muzzle in), and is caught in overhead flat, where
 * the performer stays.
 *
 * It is never thrown with less than half a count of prep (`minPrep`; the
 * coordinator's decision, 2026-12-14, a first take, not an owner ruling).
 * A level rifle that starts turning at the waist is inside the body after
 * a twelfth of a turn, so the hands have to get it over the head before
 * the click, and half a count is the least they do that in. The planner
 * makes that room or leaves the toss out (`planHorn`).
 *
 * Its heights are its own (the coordinator's call, not an owner ruling):
 * it leaves from 5.9 ft, over the head, where the rifle table's 1 and 2
 * peak at 5 ft and 6 ft. 7.25 ft for a 1, 8.75 ft for a 2, 10.5 ft for a
 * 3, and no higher number: a triple is as far as the technique takes it.
 *
 * The prep keeps the numbered toss's timing: half a count for the hands to
 * come under the rifle, and the wind-back hit on the count before the
 * release. What the wind-back is (the rifle level at the chest, turned 25
 * degrees against the spin) has no written source.
 */
const PARALLEL_TOSS: GuardMove = {
    id: "rifle.parallelToss",
    family: "rifle",
    kind: "toss",
    lead: 1.5,
    minPrep: PARALLEL_MIN_PREP,
    keys: windAndPush(),
    ends: "rifle.overheadFlat",
    air: {
        turns: "setting",
        turnSign: 1,
        plane: "parallel",
        balance: ON.bolt,
        peaks: [7.25, 8.75, 10.5].map((feet) => feet * FOOT),
        // the arms wait up where they catch, the eyes on the rifle
        ready: {
            right: {
                wrist: OVERHEAD_FLAT_HOLD.right.wrist,
                fingers: OVERHEAD_FLAT_HOLD.right.fingers,
                out: OVERHEAD_ELBOWS.right,
            },
            left: {
                wrist: OVERHEAD_FLAT_HOLD.left.wrist,
                fingers: OVERHEAD_FLAT_HOLD.left.fingers,
                out: OVERHEAD_ELBOWS.left,
            },
            head: { pitch: 25, roll: 0 },
        },
    },
};

/**
 * Counts a spin takes to change into its own flat's grips out of another
 * position, and out of them into another after: the half count a toss's
 * prep takes the hands to trade over and under.
 */
const SPIN_ENTERS = 0.5;
/** A spin's keys in each turn: a sixteenth of a turn apart, so the rifle's origin keeps to its circle. */
const SPIN_KEYS = 16;
/**
 * The rifle in the plane across the body, `turns` round from level with
 * its muzzle to the performer's left, counterclockwise as the performer
 * sees it (the muzzle goes down first; clockwise: negative), about the
 * point `pivotOn` meters up it, which stays at `pivot`.
 */
function rifleSpun(
    pivot: Vec3,
    pivotOn: number,
    turns: number,
): Hold["instrument"] {
    const a = 2 * Math.PI * turns;
    const toMuzzle: Vec3 = [Math.cos(a), -Math.sin(a), 0];
    return {
        origin: sub(pivot, mul(toMuzzle, pivotOn)),
        bellAxis: toMuzzle,
        capsAxis: [Math.sin(a), Math.cos(a), 0],
    };
}
/**
 * Where the spinning hand's middle is, off the rifle's line toward its
 * top, half a turn on, when the rifle is the other way up: just inside
 * the wood's top face there (`RIFLE_STATIONS`: the top is 0.004 m off the
 * line at the neck and 0.021 m a third back from the tip). On the count
 * the hand lies under the rifle; as the rifle rolls over it the hand sinks
 * through the wood to here. So in the body's space it stays under the grip
 * while the rifle turns over it, and it never reaches the top face: it has
 * no face to trade mid-turn.
 */
const SPIN_SUNK = { neck: 0, thirdFromTip: 0.015 } as const;

type Face = "over" | "under";
type OnHand = Extract<MoveKey["right"], { on: number }>;
/** Each hand's grip on each face of the rifle: under it in its own flat, over it in the other. */
const GRIP: Record<Side, Record<Face, OnHand>> = {
    right: { under: RIGHT_FLAT.right, over: LEFT_FLAT.right },
    left: { under: LEFT_FLAT.left, over: RIGHT_FLAT.left },
};
/** Where each hand's middle is half a turn on when it spins the rifle (`SPIN_SUNK`). */
const SUNK: Record<Side, number> = {
    right: SPIN_SUNK.neck,
    left: SPIN_SUNK.thirdFromTip,
};
const FLAT_ELBOW: Record<Side, Vec3> = {
    right: FLAT_ELBOW_RIGHT,
    left: FLAT_ELBOW_LEFT,
};
const otherOf = (side: Side): Side => (side === "right" ? "left" : "right");
/** A point `on` meters up the rifle as the flats hold it. */
const onFlat = (on: number): Vec3 =>
    add(FLAT_LINE.origin, mul(FLAT_LINE.bellAxis, on));
/** A hand's wrist in `grip` on the flat line: a palm's length back from its middle on the rifle's face. */
const gripWrist = (grip: OnHand): Vec3 =>
    sub(
        add(onFlat(grip.on), [0, grip.lift ?? 0, 0]),
        mul(unit(grip.fingers ?? [0, 0, 1]), PALM),
    );
/** A spin: the way it turns as the performer sees it (1 counterclockwise, -1 clockwise), the hand it turns in, and its turns a count. */
interface Spin {
    sign: 1 | -1;
    spins: Side;
    turns: 1 | 2;
}

/**
 * The hand a spin turns in, `t` of the way through a turn that began with
 * it under the rifle: it stays under the grip and the rifle rolls over it.
 * On its face on the count, it sinks through the wood to `SUNK` as the
 * rifle turns over. The right hand's palm turns with a counterclockwise
 * rifle, flat to on its edge and back (`palmTurned`); any other stays flat
 * (the left arm has no turn left in left flat, and a clockwise rifle would
 * turn the right palm outward past flat).
 */
function turningHand(side: Side, sign: 1 | -1, t: number): OnHand {
    const held = GRIP[side].under;
    const turned =
        side === "right" && sign === 1 ? (palmTurned(t) * Math.PI) / 2 : 0;
    const sink = (1 - Math.cos(2 * Math.PI * t)) / 2;
    return {
        ...held,
        lift: (held.lift ?? 0) * (1 - sink) + SUNK[side] * sink,
        // from where the flat has it toward the way the rifle's top goes
        palm: [sign * Math.sin(turned), Math.cos(turned), 0],
        out: FLAT_ELBOW[side],
    };
}

/** How far a hand key's hand is turned from its arm's bend plane, degrees (`ArmTargets.handTurn`), with the rifle at `piece`. */
const turnOf = (
    side: Side,
    hand: MoveKey["right"],
    piece: Hold["instrument"] = FLAT_LINE,
): number =>
    poseOfKey({ at: 0, piece, right: hand, left: hand })[side].roll.handTurn ??
    0;
/**
 * A free hand with its palm where a hand turned `handTurn` degrees from
 * its arm's bend plane has it. A hand's turn is counted from -180 to 180
 * and the player takes it steadily from key to key, so a trip whose keys
 * are written as turns, each a step on from the last, never has the hand
 * spin the long way round between two of them, which palms mixed from one
 * end to the other can: the left hand under the rifle is 172 degrees
 * round, 8 from where the count starts again.
 */
function turned(side: Side, free: Free, handTurn: number): Free {
    const fingers = unit(free.fingers);
    const elbow = elbowFor(
        SHOULDER[side],
        free.wrist,
        free.out ?? FLAT_ELBOW[side],
    );
    return {
        ...free,
        fingers,
        palm: palmOf(side, { elbow, wrist: free.wrist, fingers, handTurn }),
    };
}

/**
 * How the hand that does not hold the rifle in a turn (`turnKeys`) lets go
 * of it and takes it again: where it is just after the count (`lets`),
 * where its trip to the side sets out from (`away`), and its last free keys
 * before it has the rifle again (`closing`, by key). Also whether its keys
 * are written as turns of the hand (`steady`), and whether it rides an end
 * down from above (`rides`).
 */
function letGoAndTake(
    { sign, turns }: Spin,
    holds: Side,
    from: Face,
    to: Face,
) {
    const other = otherOf(holds);
    const held = GRIP[holds].under;
    const [starts, ends] = [GRIP[other][from], GRIP[other][to]];
    // toward the performer's own side of the other hand
    const outward = other === "left" ? 1 : -1;
    /** The other hand off the rifle, its wrist `[out, up, forward]` from where `grip` has it. */
    const free = (grip: OnHand, by: Vec3): Free => ({
        wrist: add(gripWrist(grip), [by[0] * outward, by[1], by[2]]),
        fingers: grip.fingers ?? [0, 0, 1],
        palm: grip.palm ?? PALM_DOWN,
        out: FLAT_ELBOW[other],
    });
    /** Up for a hand over the rifle, down for one under it: the way off its face. */
    const off = (face: Face) => (face === "over" ? 1 : -1);
    /** Whether the part of the rifle `grip` is on rises as a turn starts and as it ends. */
    const rises = (grip: OnHand) => -sign * Math.sign(grip.on - held.on) > 0;
    // the rifle comes at the hand as the turn starts
    const pressed = rises(starts) === (from === "over");
    // and comes to meet it as the turn ends
    const met = rises(ends) === (to === "over");
    // the hand's keys are written as turns of the hand (`turned`)
    const steady = from === "under" || to === "under";
    // just off its grip: stepping back from a part that comes at it, after a part that leaves it
    const lets = pressed
        ? free(starts, [0, 0.008 * off(from), -0.016])
        : free(starts, [0, -0.008 * off(from), 0]);
    // Where its trip to the side sets out from: a hand that steps back
    // keeps going back, so its first step is not its fastest.
    const away = pressed ? free(starts, [0, 0.03 * off(from), -0.06]) : lets;
    const KEYS = SPIN_KEYS * turns;
    // Riding an end down from above: the spin's own pushing hand, on
    // top of the rifle at both ends, at one turn a count.
    const rides = !met && !steady && turns === 1;
    /**
     * Riding an end down, it is lifted beside the end's circle an eighth
     * of a turn before the count, as the end comes over, and comes in on
     * top of it from there.
     *
     * Not riding, it waits just off its grip for a part that comes to
     * meet it, or above and behind it for an end too fast to ride, and has
     * the rifle only on the count. A hand that was under the rifle may
     * not cut in round the muzzle or wait where the end comes down through
     * it: it comes down onto the end from further up and back, one steady
     * reach that is still beside the end until the end is there.
     */
    const closing: readonly (readonly [number, Free])[] = rides
        ? [[KEYS - 2, free(ends, [0.005, 0.26, 0])]]
        : steady && !met
          ? [
                [KEYS - 2, free(ends, [0, 0.1 * off(to), -0.1])],
                [KEYS - 0.25, free(ends, [0, 0.004 * off(to), -0.025])],
            ]
          : [
                [
                    KEYS - 1,
                    met
                        ? free(ends, [0, 0.03 * off(to), 0])
                        : free(ends, [0, 0.03 * off(to), -0.03]),
                ],
                [KEYS - 0.25, free(ends, [0, 0.004 * off(to), 0])],
            ];
    return { steady, rides, lets, away, closing };
}

/**
 * One count of a spin about a hand that stays where its flat has it, as
 * keys: `spin.turns` turns about `holds`' grip under the rifle, in front of
 * the body at the waist, elbows still (`turningHand`).
 *
 * The other hand starts on the face of the rifle `from` says and ends on
 * the one `to` says. Between, its arm is by the performer's side, straight
 * down outside the leg (owner, 2026-12-12: "the drop spin for flag and
 * rifle, the free arm should be by their side"; for every spin but the
 * drop spin that is this file's reading). How it leaves and comes back
 * goes by which way its part of the rifle is moving:
 *
 * - Leaving a part that drops away from under it, or lifts away from over
 *   it, it is off from the first instant: the rifle goes faster than an
 *   arm can follow.
 * - Leaving a part that comes at it, it steps back toward the body as it
 *   lets go, and the rifle passes in front of it.
 * - Coming back to a part that comes to meet it (down onto a hand under
 *   it, up into a hand over it), it waits just off its grip and has the
 *   rifle only on the count.
 * - Coming back on top of an end that comes down from above, at one turn a
 *   count it rides the end down the last sixteenth of the turn. At two the
 *   end is too fast to ride (0.12 m a sample, where a wrist may go 0.085):
 *   the hand waits just above and behind its grip, and is on the end only
 *   on the count.
 *
 * A hand that starts or ends under the rifle (every turn but the spin's
 * own, where it is on top at both ends) turns over on the way, or is as
 * far round as a hand goes: its free keys are written as turns of the
 * hand (`turned`), a steady step from the grip it left to the one it
 * takes, so at the side its palm is wherever that leaves it, not in to the
 * thigh. And where it comes back on top of an end it follows the end down
 * from behind, off its top face, and does not cut in round the muzzle from
 * outside the end's circle as the spin's own pushing hand does: a hand
 * that was under the rifle may not come through it.
 */
function turnKeys(spin: Spin, holds: Side, from: Face, to: Face): MoveKey[] {
    const { sign, turns } = spin;
    const other = otherOf(holds);
    const held = GRIP[holds].under;
    const [starts, ends] = [GRIP[other][from], GRIP[other][to]];
    // the grip point of the holding hand in the flat: the rifle turns about it
    const pivot = onFlat(held.on);
    const holding = (grip: OnHand): OnHand => ({
        ...grip,
        out: FLAT_ELBOW[other],
    });
    const { steady, rides, lets, away, closing } = letGoAndTake(
        spin,
        holds,
        from,
        to,
    );
    // By the performer's side while it is off the rifle (owner,
    // 2026-12-12): straight down outside the leg, a relaxed blade hand.
    const side = SIDE_ARMS[other] as Free;
    // a key every sixteenth of a turn, through the count's `turns`
    const KEYS = SPIN_KEYS * turns;
    const pieceAt = (k: number) =>
        rifleSpun(pivot, held.on, (sign * turns * k) / KEYS);
    /** Keys by which the arm is down at the side (five sixteenths of the count), and from which it comes back up (nine). */
    const [DOWN_BY, UP_FROM] = [(5 * KEYS) / 16, (9 * KEYS) / 16];
    const [turnsFrom, turnsTo] = [
        turnOf(other, holding(starts)),
        turnOf(other, holding(ends)),
    ];
    /** A free key of the other hand at key `k`: as written, or for a hand that is under the rifle at an end, that far through its turn from the one grip to the other. */
    const paced = (k: number, hand: Free): Free =>
        steady
            ? turned(
                  other,
                  hand,
                  turnsFrom + ((turnsTo - turnsFrom) * k) / KEYS,
              )
            : hand;
    const [closesAt, closes] = closing[0];
    /** The other hand at whole key `k` of the count. */
    const otherAt = (k: number): MoveKey["right"] => {
        if (k === 0) return holding(starts);
        if (k === KEYS) return holding(ends);
        if (k < DOWN_BY) return paced(k, freeBetween(away, side, k / DOWN_BY));
        if (k <= UP_FROM) return paced(k, side);
        if (k < closesAt)
            return paced(
                k,
                freeBetween(side, closes, (k - UP_FROM) / (closesAt - UP_FROM)),
            );
        if (rides && k === KEYS - 1) return holding(ends);
        const at = closing.findLastIndex(([key]) => key <= k);
        const [before, after] = [closing[at], closing[at + 1]];
        // on one of its last keys, or between two of them
        return paced(
            k,
            before[0] === k || !after
                ? before[1]
                : freeEvenly(
                      before[1],
                      after[1],
                      (k - before[0]) / (after[0] - before[0]),
                  ),
        );
    };
    /** The key at key `k` (not always whole): the rifle that far round, the holding hand that far through its turn. */
    const keyAt = (k: number, hand: MoveKey["right"]) => {
        const round = (turns * k) / KEYS;
        const turning = turningHand(holds, sign, round - Math.floor(round));
        return {
            at: k / KEYS,
            // the last key is the first, exactly
            piece: pieceAt(k === KEYS ? 0 : k),
            ...(holds === "right"
                ? { right: turning, left: hand }
                : { left: turning, right: hand }),
        };
    };
    const keys: MoveKey[] = [];
    for (let k = 0; k <= KEYS; k++) {
        // Off the rifle from the first instant after the count: a hand
        // still counted on it would be dragged after it.
        if (k === 1) keys.push(keyAt(0.25, paced(0.25, lets)));
        // its last keys that fall between two sixteenths
        for (const [at, hand] of closing)
            if (at > k - 1 && at < k) keys.push(keyAt(at, paced(at, hand)));
        keys.push(keyAt(k, otherAt(k)));
    }
    return keys;
}

/** Sixteenths of the count into a way in at which the spinning hand takes the rifle, and at which the rifle is turning about that hand's own place. */
const [TAKES, HOME_BY] = [5, 8];
/**
 * The spinning hand's way to the rifle on a way in, as where its middle is
 * at a sixteenth of the count: meters from the other hand's grip toward
 * its own side, meters above that grip, and meters back toward the body
 * from the rifle's plane. It goes in low across the front of the body,
 * under the rifle's rising end, and up to its grip from below, always on
 * the side of the rifle its under face is turning to, and beside the
 * rifle's plane until it is there. The low road keeps the arm long:
 * straight after its grip, the hand would pass a hand's width in front of
 * its own shoulder with the arm folded, and unfold in two samples (the
 * forearm turned 40 degrees in one, the limit).
 */
const REACHES: readonly (readonly [number, number, number, number])[] = [
    [2, 0.28, 0, 0.05],
    [3.25, 0.08, 0.1, 0.03],
    [4.1, 0.05, 0.22, 0.01],
    [4.5, -0.02, 0.27, 0.004],
    [4.75, -0.055, 0.287, 0],
];

/**
 * A way in's rifle (`wayInKeys`): the hand that spins it and the one that
 * brought it, their grips, and the rifle and a hand's wrist at key `k`.
 */
function wayInRifle({ sign, spins }: Pick<Spin, "sign" | "spins">) {
    const brings = otherOf(spins);
    const [taken, lifted] = [GRIP[spins].under, GRIP[spins].over];
    const carried = GRIP[brings].under;
    const [pivot, home] = [onFlat(carried.on), onFlat(taken.on)];
    const KEYS = SPIN_KEYS;
    /** The way the rifle's muzzle points and its top faces at key `k`. */
    const axes = (k: number) => rifleSpun([0, 0, 0], 0, (sign * k) / KEYS);
    /** Where the spinning hand's grip point is: on its circle about the other hand, then brought to its own place. */
    const gripAt = (k: number): Vec3 => {
        const about = (x: number) =>
            add(pivot, mul(axes(x).bellAxis, taken.on - carried.on));
        if (k <= TAKES) return about(k);
        const u = eased((k - TAKES) / (HOME_BY - TAKES));
        return add(mul(about(TAKES), 1 - u), mul(home, u));
    };
    // the last key is the handover, level as the flats have the rifle, exactly
    const pieceAt = (k: number) =>
        rifleSpun(gripAt(k), taken.on, k === KEYS ? 0 : (sign * k) / KEYS);
    /** The wrist `side`'s hand key has with the rifle as it is at key `k`. */
    const wristOf = (side: Side, k: number, hand: MoveKey["right"]): Vec3 =>
        poseOfKey({ at: 0, piece: pieceAt(k), right: hand, left: hand })[side]
            .wrist;
    return {
        sign,
        spins,
        brings,
        taken,
        lifted,
        carried,
        pivot,
        home,
        pieceAt,
        wristOf,
    };
}
type WayIn = ReturnType<typeof wayInRifle>;

/** The spinning hand on a way in (`wayInKeys`): on top of its end, stepped back off it, up after its grip, and on it from `TAKES`. */
function spinningHand(way: WayIn) {
    const { sign, spins, taken, lifted, pivot, home, wristOf } = way;
    const KEYS = SPIN_KEYS;
    const [liftedTurn, settledTurn] = [
        turnOf(spins, { ...lifted, out: FLAT_ELBOW[spins] }),
        turnOf(
            spins,
            turningHand(spins, sign, HOME_BY / KEYS),
            rifleSpun(home, taken.on, (sign * HOME_BY) / KEYS),
        ),
    ];
    // as it takes the rifle: a little short of the turn it settles at
    const takenTurn = settledTurn - 12 * Math.sign(settledTurn - liftedTurn);
    /** On the rifle at key `k`: on the under face as it takes it, sunk as the spin has it by the half turn, and the spin's own from there. */
    const spinning = (k: number): OnHand => {
        if (k >= HOME_BY) return turningHand(spins, sign, k / KEYS);
        const u = (k - TAKES) / (HOME_BY - TAKES);
        const settled = turningHand(spins, sign, HOME_BY / KEYS);
        const hand = {
            ...settled,
            lift: (taken.lift ?? 0) * (1 - u) + (settled.lift ?? 0) * u,
        };
        // Turned nearly as the spin has it at the half turn, and all the
        // way by then: the palm that turn gives where the hand is now
        // (`turned`). The arm comes across the body as it brings the
        // grip home, and a palm held flat all the way would pass half a
        // turn from the arm's bend plane, where a hand's turn starts its
        // count again.
        const wrist = wristOf(spins, k, hand);
        const fingers = unit(hand.fingers ?? [0, 0, 1]);
        return {
            ...hand,
            palm: palmOf(spins, {
                elbow: elbowFor(SHOULDER[spins], wrist, FLAT_ELBOW[spins]),
                wrist,
                fingers,
                handTurn: takenTurn + (settledTurn - takenTurn) * u,
            }),
        };
    };
    const fingers = unit(taken.fingers ?? [0, 0, 1]);
    // toward the spinning hand's own side
    const outward = spins === "left" ? 1 : -1;
    /** Reaching for the rifle: its middle `[across, up, back]` from the other hand's grip (`REACHES`). */
    const reaching = (across: number, up: number, back: number): Free => ({
        wrist: sub(
            add(pivot, [outward * across, up, -back]),
            mul(fingers, PALM),
        ),
        fingers,
        palm: PALM_UP,
        out: FLAT_ELBOW[spins],
    });
    // stepped back off the end that comes up at it
    const lets: Free = {
        wrist: add(gripWrist(lifted), [0, 0, -0.035]),
        fingers: lifted.fingers ?? [0, 0, 1],
        palm: PALM_DOWN,
        out: FLAT_ELBOW[spins],
    };
    /** A free key of the spinning hand at key `k`, turned that far over on its way to its grip. */
    const turning = (k: number, hand: Free): Free =>
        turned(
            spins,
            hand,
            liftedTurn + ((takenTurn - liftedTurn) * k) / TAKES,
        );
    return { spinning, reaching, lets, turning };
}

/**
 * The hand that brought the rifle on a way in (`wayInKeys`): under it, the
 * rifle turning on it, until the other has it; down to the side; and back
 * under as the rifle comes level, where it waits for it.
 */
function bringingHand(way: WayIn) {
    const { sign, brings, carried, pieceAt, wristOf } = way;
    const KEYS = SPIN_KEYS;
    const [DOWN_BY, UP_FROM] = [HOME_BY, (9 * KEYS) / 16];
    const bringing = (k: number) => turningHand(brings, sign, k / KEYS);
    const side = SIDE_ARMS[brings] as Free;
    const under: Free = {
        wrist: gripWrist(carried),
        fingers: carried.fingers ?? [0, 0, 1],
        palm: PALM_UP,
        out: FLAT_ELBOW[brings],
    };
    const lower = (by: number): Free => ({
        ...under,
        wrist: add(under.wrist, [0, -by, 0]),
    });
    const leaves: Free = {
        ...under,
        wrist: wristOf(brings, TAKES, bringing(TAKES)),
    };
    const [leavesTurn, underTurn] = [
        turnOf(brings, bringing(TAKES), pieceAt(TAKES)),
        turnOf(brings, { ...carried, out: FLAT_ELBOW[brings] }),
    ];
    /** A free key of the hand that brought the rifle at key `k`. */
    const waiting = (k: number, hand: Free): Free =>
        turned(
            brings,
            hand,
            leavesTurn +
                ((underTurn - leavesTurn) * (k - TAKES)) / (KEYS - TAKES),
        );
    /** Where the hand that brought the rifle is at key `k`, once it has let go. */
    const waitingAt = (k: number): Free =>
        k < DOWN_BY
            ? freeBetween(leaves, side, (k - TAKES) / (DOWN_BY - TAKES))
            : k <= UP_FROM
              ? side
              : freeBetween(
                    side,
                    lower(0.03),
                    (k - UP_FROM) / (KEYS - 1 - UP_FROM),
                );
    return { bringing, waiting, waitingAt, leaves, lower };
}

/**
 * A spin's way in from the other flat, a count at one turn a count
 * (`SpinWays`): the rifle turns the spin's own way from the first click.
 *
 * In the other flat the hand that will spin the rifle lies on top of its
 * end, and the other is under it. The rifle starts turning about that
 * other hand, which stays where the flat has it (`turningHand`). The end
 * comes up at the hand on top of it, so that hand steps back toward the
 * body as it lets go and the rifle passes in front of it. A quarter turn
 * on, the rifle is upright and its under face is toward that hand's own
 * side: the hand follows it up, turning over as it goes, and takes it
 * there from its own side, on the grip it spins the rifle by. The first
 * hand lets go and drops to the side. Over the next quarter turn the
 * spinning hand brings its grip down to where its own flat has it, the
 * rifle laying over onto it, and from the half turn on this is the spin's
 * own turn. The first hand comes back under the rifle, where the other
 * flat had it, as the rifle comes level: the handover, both hands under.
 */
function wayInKeys(spin: Pick<Spin, "sign" | "spins">): MoveKey[] {
    const way = wayInRifle(spin);
    const { spins, brings, lifted, carried, pieceAt } = way;
    const KEYS = SPIN_KEYS;
    const { spinning, reaching, lets, turning } = spinningHand(way);
    const { bringing, waiting, waitingAt, leaves, lower } = bringingHand(way);
    const key = (
        k: number,
        spinningHand: MoveKey["right"],
        bringingHand: MoveKey["right"],
    ) =>
        ({
            at: k / KEYS,
            piece: pieceAt(k),
            [spins]: spinningHand,
            [brings]: bringingHand,
        }) as unknown as MoveKey;
    const keys: MoveKey[] = [
        key(0, { ...lifted, out: FLAT_ELBOW[spins] }, bringing(0)),
        key(0.25, turning(0.25, lets), bringing(0.25)),
    ];
    // Its way to the rifle, and a key on each sixteenth it passes on the
    // way, so the rifle keeps to its circle.
    const road: (readonly [number, Free])[] = [
        [0.25, lets],
        ...REACHES.map(
            ([k, ...at]) => [k, reaching(...at)] as readonly [number, Free],
        ),
    ];
    const stops = new Set(REACHES.map(([k]) => k));
    for (let k = 1; k < TAKES; k++) stops.add(k);
    for (const k of [...stops].sort((a, b) => a - b)) {
        const next = road.findIndex(([at]) => at >= k);
        const [before, after] = [road[next - 1], road[next]];
        const hand =
            after[0] === k
                ? after[1]
                : freeEvenly(
                      before[1],
                      after[1],
                      (k - before[0]) / (after[0] - before[0]),
                  );
        keys.push(key(k, turning(k, hand), bringing(k)));
    }
    keys.push(key(TAKES, spinning(TAKES), bringing(TAKES)));
    keys.push(
        key(
            TAKES + 0.25,
            spinning(TAKES + 0.25),
            waiting(TAKES + 0.25, leaves),
        ),
    );
    // A key every quarter of a sixteenth while the grip is brought home:
    // a hand on the rifle is turned as its key's palm has it where the
    // rifle is now, and the rifle goes a long way between two sixteenths.
    for (let k = TAKES + 0.5; k < HOME_BY; k += 0.25)
        keys.push(key(k, spinning(k), waiting(k, waitingAt(k))));
    for (let k = HOME_BY; k < KEYS; k++)
        keys.push(key(k, spinning(k), waiting(k, waitingAt(k))));
    keys.push(
        key(
            KEYS - 0.25,
            spinning(KEYS - 0.25),
            waiting(KEYS - 0.25, lower(0.004)),
        ),
    );
    keys.push(
        key(KEYS, spinning(KEYS), { ...carried, out: FLAT_ELBOW[brings] }),
    );
    return keys;
}

/**
 * A spin and its ways over the other flat (`SpinWays`): in from it
 * (`wayInKeys`, a count at one turn a count whatever the spin's own
 * speed, since a hand can't catch a rifle turning twice as fast from
 * behind), and out to it, a count of the spin's own turns about the hand
 * that is under the rifle there while the spinning hand goes from under
 * its grip to the side and back on top of its end.
 */
function spinOf(id: string, spin: Spin): GuardMove {
    const other = otherOf(spin.spins);
    return {
        id,
        family: "rifle",
        kind: "spin",
        lead: 0,
        loop: 1,
        plane: "toaster",
        enters: SPIN_ENTERS,
        keys: turnKeys(spin, spin.spins, "over", "over"),
        ways: {
            positions: [
                {
                    in: wayInKeys(spin),
                    out: turnKeys(spin, other, "under", "over"),
                },
            ],
            fromHandover: turnKeys(spin, spin.spins, "under", "over"),
            toHandover: turnKeys(spin, spin.spins, "over", "under"),
            betweenHandovers: turnKeys(spin, spin.spins, "under", "under"),
        },
    };
}

/**
 * The drop spin, a first take (2026-12-12): one turn a count right in
 * front of the body, the tip counterclockwise as the performer sees it
 * (owner, 2026-10-10). Out of right flat: the left hand pushes the nose
 * down, the rifle rolls over the right wrist at the neck and the right
 * hand has it again at the neck as the nose comes round; the right palm
 * goes horizontal, vertical, horizontal; the elbows stay still, and the
 * rifle turns at the waist, not the chest (`turnKeys`).
 *
 * What it does not show: the right hand stays at the neck all the way
 * round (one hand has to hold the rifle at every sample), so the letting
 * go and taking it again read only as the palm turning back.
 */
const DROP_SPIN = spinOf("rifle.dropSpin", {
    sign: 1,
    spins: "right",
    turns: 1,
});

/**
 * The left spin, a first take (2026-12-12): the drop spin's mirror, out of
 * left flat. The rifle turns in the left hand, a third of its length back
 * from the tip, the other way round (clockwise as the performer sees it):
 * the right hand pushes the butt down.
 *
 * The left palm stays flat under the rifle all the way round. In left
 * flat the model's left hand is already turned as far as its arm lets it
 * (172 degrees from its bend plane), so turning it on with the rifle, as
 * the drop spin's right palm turns, would wring the forearm.
 */
const LEFT_SPIN = spinOf("rifle.leftSpin", {
    sign: -1,
    spins: "left",
    turns: 1,
});

/**
 * Double time, a first take (2026-12-14): the drop spin at twice its
 * speed, two turns a count, out of right flat. The left hand pushes the
 * nose down on each count and its arm is by the side between (the owner's
 * drop spin rule, 2026-12-12, applied here: this file's reading).
 *
 * The written technique has double time's grips alternate bottom, top. A
 * hand that is under the rifle one turn and on top of it the next trades
 * faces with no second hand holding, which the format can't say, so only
 * the palm shows it: flat under the rifle on the count and on the "and",
 * on its edge a quarter turn after each.
 */
const DOUBLE_TIME = spinOf("rifle.doubleTime", {
    sign: 1,
    spins: "right",
    turns: 2,
});

/** Left double time, a first take (2026-12-14): the left spin at twice its speed, out of left flat. */
const LEFT_DOUBLE_TIME = spinOf("rifle.leftDoubleTime", {
    sign: -1,
    spins: "left",
    turns: 2,
});

/** Counts a flourish takes to change from a position into its first key before it turns, and back after. */
const FLOURISH_ENTERS = 0.5;
/**
 * How high the right hand has the rifle through a flourish, and how far
 * in front of the body. High, at the collarbone: the rifle is as long
 * below the hand as above it, and with the hand at the chest its low end
 * would come down onto a lifted knee.
 */
const FLOURISH_HEIGHT = 1.48;
const FLOURISH_FRONT = 0.3;
/**
 * How far to each side of the center line the hand is for that side's
 * loop: in front of its own shoulder for the right loop, and as far
 * across the body as the right arm reaches for the left one.
 */
const FLOURISH_RIGHT = -0.22;
const FLOURISH_LEFT = 0.12;
/**
 * How far each loop's plane is turned from straight front-to-back,
 * degrees: the end of the rifle that points forward points across the
 * body, and the end that points back goes out past that side's shoulder.
 * A rifle held at its balance point is as long behind the hand as in
 * front of it, so in a plane straight front-to-back the back end would go
 * through the body; turned this far, it passes outside the shoulder.
 */
const FLOURISH_TURN = 50;
/** Keys per loop of a flourish. */
const FLOURISH_KEYS = 16;

/** How far off the rifle's line the right hand's middle is, on the rifle's under face at the bolt plate: the wood's edge there and a little. */
const FLOURISH_LIFT = -0.033;
/** Sixteenths of a count the left hand takes from the fore-end down to the side, and back up to it. */
const FLOURISH_LEAVES = 5;

/** Sixteenths of a count in a flourish's figure eight: two loops. */
const FLOURISH_FIGURE = 2 * FLOURISH_KEYS;
/** The rifle and the right hand `i` sixteenths of a count into a flourish's figure (`flourishKeys`). */
function flourishTurning(i: number): Omit<MoveKey, "left"> {
    const n = FLOURISH_FIGURE;
    const [middle, half] = [
        (FLOURISH_RIGHT + FLOURISH_LEFT) / 2,
        (FLOURISH_RIGHT - FLOURISH_LEFT) / 2,
    ];
    // Round the eight: the first half is the right loop, the second
    // the left. The cue starts a quarter of the way round the right
    // loop, the muzzle pointing forward and across, so the rifle is
    // in front of the body, near level, when the performer changes
    // into the move and when they change back.
    const around = (2 * Math.PI * ((i + n / 8) % n)) / n;
    const swing = Math.sin(around);
    const side = swing >= 0 ? 1 : -1;
    // out to the loop's side for most of it, crossing over quickly while the rifle is upright
    const across = side * (1 - (1 - Math.abs(swing)) ** 3);
    // how far round its loop the muzzle is: up at 0, forward a quarter on, down at half
    const phase = 2 * around;
    // The plane turns out to the loop's side sooner than the hand
    // gets there: the rifle is upright as the hand crosses, and by
    // the time its butt comes back and down it must already point
    // out past the hanging left arm, not at it.
    const leaned = side * (1 - (1 - Math.abs(swing)) ** 10);
    const turn = (FLOURISH_TURN * leaned * Math.PI) / 180;
    // the way the muzzle points when it points forward: across the body, toward the other side
    const forward: Vec3 = [Math.sin(turn), 0, Math.cos(turn)];
    // The fingers reach across the rifle, square to the loop's plane
    // on each side and straight forward as the hand crosses over.
    const reach = (((90 - FLOURISH_TURN) * across) / 180) * Math.PI;
    const [up, along] = [Math.cos(phase), Math.sin(phase)];
    const point: Vec3 = [along * forward[0], up, along * forward[2]];
    const at: Vec3 = [middle + half * across, FLOURISH_HEIGHT, FLOURISH_FRONT];
    return {
        at: (2 * i) / n,
        piece: {
            origin: sub(at, mul(point, ON.bolt)),
            bellAxis: point,
            // in the loop's plane: the rifle's top up when the muzzle points forward
            capsAxis: [-up * forward[0], along, -up * forward[2]],
        },
        right: {
            on: ON.bolt,
            lift: FLOURISH_LIFT,
            fingers: [-Math.sin(reach), 0.1, Math.cos(reach)],
            palm: PALM_UP,
            out: FLAT_ELBOW_RIGHT,
        },
    };
}

/**
 * A flourish's two counts: a figure eight in the right hand, which has
 * the rifle at its balance point. One loop a count, the first on the
 * performer's right and the second on their left. In each the rifle
 * starts muzzle up, and the muzzle goes forward, down, back and up again,
 * one turn about the hand, in an upright plane turned out to that side
 * (`FLOURISH_TURN`): the two planes cross in front of the performer. The
 * hand is in front of the body on the loop's own side and crosses the
 * center line between the loops, with the rifle upright. The rifle turns
 * in a loose grip, the hand on its under face.
 *
 * The figure starts and ends with the left hand under the fore-end, as
 * left flat has it: it lets the rifle go as the muzzle drops, is by the
 * side for the two loops, and comes back up for the fore-end to come down
 * into at the end. With both hands under the rifle there, a performer
 * coming from any position has a hand on the rifle while the other
 * changes its grip.
 */
function flourishKeys(): MoveKey[] {
    const n = FLOURISH_FIGURE;
    // The left hand: under the fore-end on the figure's first and last
    // click, by the side between.
    const start = flourishTurning(0);
    const holds: OnHand = { ...LEFT_FLAT.left, out: FLAT_ELBOW_LEFT };
    const held = poseOfKey({ ...start, left: holds }).left;
    const holdsTurn = turnOf("left", holds, start.piece);
    const under: Free = {
        wrist: held.wrist,
        fingers: held.fingers,
        palm: PALM_UP,
        out: FLAT_ELBOW_LEFT,
    };
    // toward the left shoulder, square to the plane the rifle turns in there
    const aside: Vec3 = unit([
        start.piece.bellAxis[2],
        0,
        -start.piece.bellAxis[0],
    ]);
    /** Under its grip, `by` meters below it and `off` meters out of the rifle's plane. */
    const lower = (by: number, off = 0): Free => ({
        ...under,
        wrist: add(under.wrist, add([0, -by, 0], mul(aside, off))),
    });
    const side = SIDE_ARMS.left as Free;
    /** The left hand `i` sixteenths into the figure. */
    const left = (i: number): MoveKey["left"] => {
        if (i === 0 || i === n) return holds;
        // Out of the rifle's plane at once, ahead of the fore-end that
        // comes down at it, and on out and down from there.
        const [steps, clear] = [lower(0.004, 0.012), lower(0.03, 0.04)];
        const free =
            i <= 0.25
                ? steps
                : i <= 1
                  ? freeEvenly(steps, clear, (i - 0.25) / 0.75)
                  : i <= FLOURISH_LEAVES
                    ? freeBetween(clear, side, (i - 1) / (FLOURISH_LEAVES - 1))
                    : i < n - FLOURISH_LEAVES
                      ? side
                      : i <= n - 1
                        ? freeBetween(
                              side,
                              lower(0.03),
                              (i - (n - FLOURISH_LEAVES)) /
                                  (FLOURISH_LEAVES - 1),
                          )
                        : lower(0.004);
        // turned as it is under the rifle all the way (`turned`)
        return turned("left", free, holdsTurn);
    };
    const stops = [
        0,
        0.25,
        ...Array.from({ length: n - 1 }, (_, i) => i + 1),
        n - 0.25,
        n,
    ];
    return stops.map((i) => ({ ...flourishTurning(i), left: left(i) }));
}

/**
 * The flourish, a first take (2026-12-14) and an invented one: the
 * reference pack names a rifle flourish and describes none, so the form
 * here is the coordinator's call, not a move taken from a source or ruled
 * by the owner. A figure eight in the right hand at the rifle's balance
 * point, two counts a loop pair (`flourishKeys`), the sabre's flourish
 * for a piece with two long ends. The performer takes half a count to
 * change into its first key and half a count to change back (`enters`),
 * so a three-count cue is one whole figure eight and a shorter one never
 * turns: the cue value's `minLength` says so.
 */
const FLOURISH: GuardMove = {
    id: "rifle.flourish",
    family: "rifle",
    kind: "spin",
    lead: 0,
    loop: 2,
    // A label only (nothing reads it for a rifle): each loop is in an
    // upright plane turned out from front-to-back, which the format has
    // no name for.
    plane: "toaster",
    enters: FLOURISH_ENTERS,
    // sustained: its figure eights fill the cue, however long
    fills: true,
    keys: flourishKeys(),
};

export const RIFLE: GuardFamily = {
    positions: {
        "rifle.rightFlat": RIGHT_FLAT_HOLD,
        "rifle.leftFlat": LEFT_FLAT_HOLD,
        "rifle.vertical": RIFLE_VERTICAL,
        "rifle.rightShoulder": RIGHT_SHOULDER,
        "rifle.overheadFlat": OVERHEAD_FLAT_HOLD,
    },
    moves: {
        "rifle.toss": TOSS,
        "rifle.dropSpin": DROP_SPIN,
        "rifle.leftSpin": LEFT_SPIN,
        "rifle.doubleTime": DOUBLE_TIME,
        "rifle.leftDoubleTime": LEFT_DOUBLE_TIME,
        "rifle.flourish": FLOURISH,
        "rifle.parallelToss": PARALLEL_TOSS,
    },
    defaultPosition: "rifle.rightFlat",
};
