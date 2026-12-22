/**
 * The swing flags: a swing flag, one short pole held in the right fist at
 * its end, and double swing flags, one in each hand. Two guard families
 * (`swingFlag`, `doubleSwingFlag`) that share their Position cue values
 * (`swing.*`), so a cue reads the same on one flag or two: each family
 * plays it its own way. Frame and landmarks as in `holds.ts`. Pure: no
 * three.js. The technique these follow, and what is a first take, is in
 * docs/3d/guard/swing.md.
 *
 * Swing flag work is flat to the audience (owner, 2026-12-21): the pole
 * turns in the plane across the body, so the whole silk shows, and the arm
 * is long on the outside and folds as the pole comes in. So every pose here
 * is one place on one wheel (`WHEEL`): the pole's angle in that plane says
 * where the wrist is and which way the elbow bends, and a position, a
 * circle and a sweep are the wheel held, turned and swung.
 *
 * A pair's second pole rides the left hand (`doubleSwingFlag` in
 * instruments/guard.ts), so the left hand's targets are its pole's place:
 * the mirror image of the same wheel, at an angle of its own.
 */
import { dot, elbowFor, sub, unit } from "../instruments/arm";
import type { ArmTargets, Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import { across, axisAngle, cross, rotate } from "./frame";
import type { GuardFamily, HoldRef } from "./index";
import { FOOT } from "./arc";
import type { GuardFamilyId, GuardMove, HandKey, MoveKey } from "./move";
import { PALM, SHOULDER, eased, holdOfPose, palmOf, poseOfKey } from "./pose";

const INCH = 0.0254;
/**
 * The swing flag's pole, meters along its +Z from the fist's wrist (the
 * model's origin, `swingFlag` in instruments/guard.ts): the butt 6 cm
 * below, the tip at the end of the 52 in pole. A test holds these to the
 * model.
 */
export const SWING_POLE = {
    butt: -0.06,
    tip: 52 * INCH - 0.06,
} as const;

/** One place on the wheel: the right wrist, how far the pole leans to the front (its unit direction's +Z) and the side the elbow bends to. */
interface Spoke {
    wrist: Vec3;
    lean: number;
    out: Vec3;
}
const spoke = (wrist: Vec3, lean: number, out: Vec3): Spoke => ({
    wrist,
    lean,
    out,
});
const DEG = Math.PI / 180;
/** Down 45's angle on the wheel, where a swing flag waits. */
const DOWN45 = -45;
/** Degrees between two of the wheel's spokes. */
const SPOKE = 22.5;
/**
 * The right arm for each angle of its pole, `SPOKE` apart from 0. The angle
 * is in the plane across the body: 0 out to the performer's right, 90
 * straight up, 180 across the front to their left, 270 straight down.
 *
 * Out to the side the arm is long with a soft elbow (140 degrees) that
 * sits back and down. Going over, the hand is above and in front of the
 * head; as the pole comes across the front the elbow folds (103 degrees)
 * and the hand passes the chest; at the bottom it is folded the most (80),
 * the hand near its own shoulder so the tip clears the turf, and it opens
 * again on the way out. The pole leans to the front, the most at the
 * bottom, clear of the legs. From footage of swing flag work, by eye; a
 * first take (2026-12-21).
 */
const WHEEL: readonly Spoke[] = [
    // out
    spoke([-0.615, 1.41, 0.1], 0.14, [-0.19, -0.71, -0.68]),
    spoke([-0.586, 1.565, 0.115], 0.128, [-0.42, -0.83, -0.36]),
    // up 45
    spoke([-0.485, 1.67, 0.13], 0.12, [-0.63, -0.77, -0.05]),
    spoke([-0.385, 1.73, 0.16], 0.12, [-0.78, -0.6, -0.1]),
    // straight up
    spoke([-0.27, 1.74, 0.2], 0.12, [-0.85, -0.5, -0.08]),
    spoke([-0.17, 1.71, 0.262], 0.12, [-0.85, -0.5, 0.15]),
    spoke([-0.1, 1.645, 0.31], 0.12, [-0.78, -0.5, 0.36]),
    spoke([-0.061, 1.568, 0.332], 0.115, [-0.76, -0.48, 0.42]),
    // across the front
    spoke([-0.05, 1.47, 0.33], 0.12, [-0.81, -0.41, 0.42]),
    spoke([-0.077, 1.408, 0.324], 0.154, [-0.91, -0.26, 0.32]),
    spoke([-0.13, 1.38, 0.31], 0.2, [-0.98, -0.09, 0.17]),
    spoke([-0.229, 1.395, 0.283], 0.28, [-0.98, 0.17, -0.14]),
    // straight down
    spoke([-0.35, 1.38, 0.25], 0.34, [-0.78, 0.4, -0.48]),
    spoke([-0.43, 1.32, 0.2], 0.33, [-0.61, 0.16, -0.77]),
    // down 45
    spoke([-0.49, 1.1, 0.1], 0.2, [-0.28, -0.2, -0.93]),
    spoke([-0.58, 1.25, 0.09], 0.161, [-0.12, -0.33, -0.94]),
];

/** One pose of a right arm and its flag, in body space. */
interface SwingPose {
    wrist: Vec3;
    /** The way the pole points, and the silk's face: toward the front, square to the pole. */
    pole: Vec3;
    caps: Vec3;
    /** The side the elbow bends to. */
    out: Vec3;
}

/**
 * How far the pole rolls in the fist at down 45 so the silk hangs a little
 * behind it, degrees: hanging straight in, it lay in front of the feet and
 * a performer marching at rest walked into it. It eases out within a quarter
 * turn, and the silk faces the front square on.
 */
const HANGS_BACK = 40;

/** The wheel at `angle` degrees, any number of turns: a smooth closed path through its spokes (Catmull-Rom). */
function wheelAt(angle: number): SwingPose {
    const x = angle / SPOKE;
    const i = Math.floor(x);
    const u = x - i;
    const n = WHEEL.length;
    const [a, b, c, d] = [-1, 0, 1, 2].map(
        (k) => WHEEL[(((i + k) % n) + n) % n],
    );
    const through = (get: (s: Spoke) => number): number => {
        const [p, q, r, s] = [get(a), get(b), get(c), get(d)];
        return (
            q +
            0.5 *
                u *
                (r -
                    p +
                    u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p)))
        );
    };
    const point = (get: (s: Spoke) => Vec3): Vec3 => [
        through((s) => get(s)[0]),
        through((s) => get(s)[1]),
        through((s) => get(s)[2]),
    ];
    const lean = through((s) => s.lean);
    const flat = Math.sqrt(1 - lean * lean);
    const a0 = angle * DEG;
    const back = Math.max(0, Math.cos(a0 - DOWN45 * DEG)) ** 4;
    const pole: Vec3 = [-Math.cos(a0) * flat, Math.sin(a0) * flat, lean];
    return {
        wrist: point((s) => s.wrist),
        pole,
        caps: rotate(
            axisAngle(pole, -back * HANGS_BACK * DEG),
            unit(across([0, 0, 1], pole)),
        ),
        out: unit(point((s) => s.out)),
    };
}

/** The other side of the body's center plane. */
const mirror = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];

const poleFrame = (pose: SwingPose): Hold["instrument"] => ({
    origin: pose.wrist,
    bellAxis: pose.pole,
    capsAxis: pose.caps,
});
const rightArm = ({ wrist, pole, out }: SwingPose): ArmTargets => ({
    elbow: elbowFor(SHOULDER.right, wrist, out),
    wrist,
    fingers: pole,
});
const leftArm = ({ wrist, pole, out }: SwingPose): ArmTargets => ({
    elbow: elbowFor(SHOULDER.left, mirror(wrist), mirror(out)),
    wrist: mirror(wrist),
    fingers: mirror(pole),
});
/**
 * A single swing flag's free left arm at rest, relaxed at the side, the
 * fingers a touch out from straight down.
 */
const RELAXED_LEFT: ArmTargets = {
    elbow: [0.231, 1.202, -0.047],
    wrist: [0.25, 0.95, 0.03],
    fingers: unit([0.15, -1, 0.05]),
};
/**
 * The same arm while the flag works: long out to the side, below the
 * shoulder, the elbow soft. It finishes the line and stays out of the
 * flag's way, behind the pole as it comes across.
 */
const FREE_WRIST: Vec3 = [0.55, 1.2, 0.05];
const FREE_LEFT: ArmTargets = {
    elbow: elbowFor(SHOULDER.left, FREE_WRIST, [0.1, -0.5, -0.8]),
    wrist: FREE_WRIST,
    fingers: unit([0.94, -0.3, 0.12]),
};

/**
 * Swing flags wait at down 45 (owner, 2026-10-09), ready to start
 * swinging: the arm out and down with a soft elbow, the pole on down and
 * out from the fist and the silk hanging flat to the audience. One swing
 * flag rides the right hand with the left arm relaxed at the side; a pair
 * puts one in each hand, mirrored.
 */
const DOWN45_POSE = wheelAt(DOWN45);
const SWING_FLAG = (state: HoldState): Hold => ({
    family: "swingFlag",
    state,
    right: rightArm(DOWN45_POSE),
    left: RELAXED_LEFT,
    instrument: poleFrame(DOWN45_POSE),
});
const DOUBLE_SWING_FLAG = (state: HoldState): Hold => ({
    family: "doubleSwingFlag",
    state,
    right: rightArm(DOWN45_POSE),
    left: leftArm(DOWN45_POSE),
    instrument: poleFrame(DOWN45_POSE),
});
export const SWING_FLAG_HOLDS: Record<HoldState, Hold> = {
    up: SWING_FLAG("up"),
    carry: SWING_FLAG("carry"),
    trail: SWING_FLAG("trail"),
};
export const DOUBLE_SWING_FLAG_HOLDS: Record<HoldState, Hold> = {
    up: DOUBLE_SWING_FLAG("up"),
    carry: DOUBLE_SWING_FLAG("carry"),
    trail: DOUBLE_SWING_FLAG("trail"),
};

/** An arm as a move's key: its own targets, whatever the other hand does. */
const armKey = (arm: ArmTargets): HandKey => ({
    wrist: arm.wrist,
    fingers: arm.fingers,
    out: sub(arm.elbow, SHOULDER.left),
});
/**
 * A pair's left flag. The hand's roll is left to the arm: the pole is
 * fixed in this fist, and a palm held to the silk's face would wind the
 * wrist up once a circle.
 */
const leftOn = ({ wrist, pole, out }: SwingPose): HandKey => ({
    wrist: mirror(wrist),
    fingers: mirror(pole),
    out: mirror(out),
});
/** The left palm at down 45, seen from its pole and its silk's face there: degrees round the pole from the one to the other. */
const LEFT_PALM = (() => {
    const { fingers, ...arm } = leftArm(DOWN45_POSE);
    const palm = palmOf("left", { ...arm, fingers });
    const face = mirror(DOWN45_POSE.caps);
    return Math.atan2(dot(cross(face, palm), fingers), dot(face, palm));
})();
/** {@link leftOn} for a flag held still: the hand turned so the silk faces the front as the right one's does. */
const leftHeld = (pose: SwingPose): HandKey => {
    const pole = mirror(pose.pole);
    const palm = rotate(axisAngle(pole, LEFT_PALM), mirror(pose.caps));
    return { ...leftOn(pose), palm };
};
/** A key: the right flag's pose at `at`, the fist on its pole, and the left hand. */
const swingKey = (at: number, pose: SwingPose, left: HandKey): MoveKey => ({
    at,
    piece: poleFrame(pose),
    right: { on: PALM, fingers: pose.pole, out: pose.out },
    left,
});

/** Keys a figure plays a loop with: enough that the piece cuts no corner worth seeing. */
const KEYS_PER_LOOP = 32;

/** The angle of each flag on its own side of the wheel, a share of the way round the loop (0 to 1). */
interface Figure {
    /** One flag. */
    single: (phase: number) => number;
    /** Two: the right's and the left's, each seen from its own side (0 out, 180 across the front). One's going up as the other's goes down is both turning the same way to the audience. */
    pair: (phase: number) => [number, number];
    /** How far the right flag of the two is the one that leads, 0 to 1. Absent: 1. */
    rightLeads?: (phase: number) => number;
    entersFor?: GuardMove["entersFor"];
}

/**
 * How far a pair's hands part as their poles come across the middle, meters:
 * the flag that leads the way round goes to the front and the one that
 * follows nearer the body. The other way about, the leading silk trailed
 * back through the performer's head and the other arm. None out to the
 * sides.
 */
const PARTED = { leads: 0.07, follows: -0.12 };
/** And how far their poles lean apart overhead, where they cross: the leading one's to the front, of a unit way. */
const LEANS_APART = 0.06;
/** The wheel at `angle` for a pair's hand that leads (1), follows (0) or is changing from the one to the other. */
function parted(angle: number, leads: number): SwingPose {
    const pose = wheelAt(angle);
    // from a little before straight up: they cross overhead, on the way in
    const inward = (0.45 - Math.cos(angle * DEG)) / 0.8;
    const [x, y, z] = pose.wrist;
    const by = PARTED.follows + (PARTED.leads - PARTED.follows) * leads;
    const [px, py, pz] = pose.pole;
    const over = Math.max(0, Math.sin(angle * DEG)) * eased(inward);
    return {
        ...pose,
        wrist: [x, y, z + by * eased(inward)],
        pole: unit([px, py, pz + (2 * leads - 1) * LEANS_APART * over]),
    };
}

/** Counts a silk takes to come round to the side it trails on, and flat to the audience. */
const SILK_COMES_ROUND = 0.5;

/** A spin that plays `at` once a loop of `loop` counts. */
function figure(
    id: string,
    family: GuardFamilyId,
    loop: number,
    { single, pair, rightLeads = () => 1, entersFor }: Figure,
): GuardMove {
    const keys = Array.from({ length: KEYS_PER_LOOP + 1 }, (_, i) => {
        const phase = i / KEYS_PER_LOOP;
        if (family === "swingFlag")
            return swingKey(
                loop * phase,
                wheelAt(single(phase)),
                armKey(FREE_LEFT),
            );
        const [right, left] = pair(phase);
        const leads = rightLeads(phase);
        return swingKey(
            loop * phase,
            parted(right, leads),
            leftOn(parted(left, 1 - leads)),
        );
    });
    return {
        id,
        family,
        kind: "spin",
        lead: 0,
        loop,
        plane: "toaster",
        silkInPlane: SILK_COMES_ROUND,
        keys,
        ...(entersFor ? { entersFor } : {}),
    };
}

/**
 * The positions with the flag up are a quarter turn or more from where a
 * figure starts low or out to the side: they take half a count into it and
 * out of it, where the quarter-count blend would snap the pole round.
 */
const FROM_HIGH: GuardMove["entersFor"] = {
    "swing.up45": 0.5,
    "swing.high": 0.5,
};

const TURN = 2 * Math.PI;
/**
 * The figures. A pair works the same way round, one flag a quarter turn
 * behind the other, out of the V both wait in at down 45: the V turns as
 * one, so neither flag has to change into a figure or out of it. Each silk
 * trails back over the flag that follows. (Half a turn apart, both forearms
 * crossed the chest at once and both silks hung in front of the performer;
 * owner, 2026-12-21.)
 */
const FIGURES: Readonly<Record<string, { loop: number; figure: Figure }>> = {
    /** Out, up, over the head, in across the front and down. */
    "swing.circle": {
        loop: 2,
        figure: {
            single: (p) => DOWN45 + 360 * p,
            pair: (p) => [DOWN45 + 360 * p, DOWN45 - 360 * p],
            entersFor: FROM_HIGH,
        },
    },
    /** The same wheel the other way: down and in across the front first. */
    "swing.reverseCircle": {
        loop: 2,
        figure: {
            single: (p) => DOWN45 - 360 * p,
            pair: (p) => [DOWN45 - 360 * p, DOWN45 + 360 * p],
            rightLeads: () => 0,
            entersFor: FROM_HIGH,
        },
    },
    /** A pendulum: down 45 on one side, through the bottom, to down 45 on the other and back. A pair's V rocks from side to side, neither flag crossing the other's side. */
    "swing.lowSweep": {
        loop: 2,
        figure: {
            single: (p) => -90 + 45 * Math.cos(TURN * p),
            pair: (p) => {
                const swing = 45 * Math.sin(TURN * p);
                return [DOWN45 + swing, DOWN45 - swing];
            },
            // from straight up it is half a turn down
            entersFor: { ...FROM_HIGH, "swing.high": 0.75 },
        },
    },
    /** From down 45 up and over the head to down 45 on the other side, and back over. A pair's V goes over with it, and back. */
    "swing.overTop": {
        loop: 4,
        figure: {
            single: (p) => 90 - 135 * Math.cos(TURN * p),
            pair: (p) => {
                const over = 135 - 135 * Math.cos(TURN * p);
                return [DOWN45 + over, DOWN45 - over];
            },
            // they trade as the two turn back, the left's hand up and out
            rightLeads: (p) =>
                1 - eased((p - 0.35) / 0.3) + eased((p - 0.95) / 0.05),
        },
    },
};

/** A swing toss's heights, the balance point above the floor: 8 and 11 ft for a 1 and a 2 (a first take). */
const TOSS_PEAKS = [8, 11].map((feet) => feet * FOOT);
/** Where a swing flag turns in the air: the middle of its pole, the silk's weight on it. */
const TOSS_BALANCE = 0.6;

/**
 * The swing toss: the arm dips in toward the bottom of the wheel, folded,
 * and swings out and up to let the pole go at up 45, turning up and over
 * toward the performer's left (counterclockwise as they see it), in the
 * plane across the body. Caught in down 45. The throwing hand waits out to
 * the side, open, on the way to the catch. A pair throws the right flag
 * and keeps the left at down 45.
 */
function swingToss(family: GuardFamilyId): GuardMove {
    const left =
        family === "doubleSwingFlag" ? leftOn(DOWN45_POSE) : armKey(FREE_LEFT);
    const key = (at: number, angle: number) =>
        swingKey(at, wheelAt(angle), left);
    const { wrist, out } = wheelAt(-10);
    return {
        id: "swing.toss",
        family,
        kind: "toss",
        lead: 1,
        keys: [key(-0.6, -70), key(-0.4, -50), key(-0.2, -10), key(0, 45)],
        ends: "swing.down45",
        air: {
            turns: "setting",
            turnSign: 1,
            plane: "toaster",
            balance: TOSS_BALANCE,
            peaks: TOSS_PEAKS,
            ready: {
                left,
                right: { wrist, fingers: unit([-0.9, 0.3, 0.3]), out },
            },
        },
    };
}

/** A position: the wheel held at `angle`, both flags of a pair mirrored. Built as a key, so it is the hold a figure's keys would make of it. */
function swingPosition(id: string, family: GuardFamilyId, angle: number): Hold {
    const pose = wheelAt(angle);
    const pair = family === "doubleSwingFlag";
    const key = swingKey(0, pose, pair ? leftHeld(pose) : armKey(FREE_LEFT));
    return holdOfPose(poseOfKey(key), { family, state: id as HoldRef });
}

function swingFamily(family: "swingFlag" | "doubleSwingFlag"): GuardFamily {
    const up =
        family === "swingFlag"
            ? SWING_FLAG_HOLDS.up
            : DOUBLE_SWING_FLAG_HOLDS.up;
    const position = (id: string, angle: number) =>
        swingPosition(id, family, angle);
    const moves = [
        ...Object.entries(FIGURES).map(([id, { loop, figure: f }]) =>
            figure(id, family, loop, f),
        ),
        swingToss(family),
    ];
    return {
        positions: {
            "swing.down45": up,
            "swing.up45": position("swing.up45", 45),
            "swing.side": position("swing.side", 0),
            "swing.high": position("swing.high", 90),
        },
        moves: Object.fromEntries(moves.map((m) => [m.id, m])),
        defaultPosition: "swing.down45",
    };
}

export const SWING: GuardFamily = swingFamily("swingFlag");
export const DOUBLE_SWING: GuardFamily = swingFamily("doubleSwingFlag");
