/**
 * The flag family: the 6 ft flag's holds, positions and moves, and the swing
 * flags' holds. Swing flags and a pair of swing flags are not a guard
 * family of their own: they keep their one hold whatever the flag does.
 * Frame and landmarks as in `holds.ts`. Pure: no three.js. The technique
 * these follow, and what is a first take, is in docs/3d/guard/flag.md.
 */
import {
    ELBOW_HEIGHT,
    add,
    dot,
    mul,
    round3,
    sub,
    unit,
} from "../instruments/arm";
import type { ArmTargets, Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily, HoldRef } from "./index";
import type { GuardMove, MoveKey } from "./move";
import { FOOT } from "./arc";
import { frameOf, instrumentOf } from "./frame";
import {
    KEY_ELBOW,
    SHOULDER,
    SIDE_ARMS,
    eased,
    holdOfPose,
    poseOfKey,
    type Side,
} from "./pose";

/**
 * Where a hand goes on the 6 ft flag's pole, meters up its +Z from the
 * model's origin (`flag6` in guard.ts: the pole runs from the bottom cap at
 * -0.6 to the tip at 1.23).
 */
const ON = {
    /** The very bottom of the pole. */
    bottom: -0.6,
    /** A hand cupping the bottom cap. */
    cap: -0.56,
    /** The upper hand in the two shoulders: half a meter above the cap, at mouth height with the cap at the belly button. */
    mouth: -0.16,
    /** The hands in front angle: the left a hand above the cap, the right a forearm above it. */
    frontLower: -0.45,
    frontUpper: -0.23,
    /** The hands in right and left angle. */
    sideLower: -0.35,
    sideUpper: -0.05,
    /** The hands in back angle: the left in front of the chest, the right just under the tab in front of the shoulder the pole lies over. */
    backLower: 0.05,
    backUpper: 0.3,
    /** The lower hand in a flat, a shoulder's width toward the cap from the tab. */
    flat: -0.14,
    /** The upper hand in a slam, in front of the left of the chest. */
    slam: 0,
    /** The hands in the overhead flat: the right 8 in below the tab, the left a shoulder's width toward the cap. */
    overheadUpper: 0.15,
    overheadLower: -0.29,
    /** The tape where the silk starts: the point a drop spin turns about. */
    tab: 0.345,
    /** A hand at the tab on the bottom cap's side: where the right hand holds the pole in carry, the flats and a slam. */
    belowTab: 0.3,
    /** The right hand in a spin: under the tab, touching the left hand, which is on it. */
    underTab: 0.255,
} as const;

const UPRIGHT: Vec3 = [0, 1, 0];
/**
 * The silk's face wherever the pole stands or lies across the body: toward
 * the front, so the silk leaves the pole to the performer's right of an
 * upright pole and trails it as it turns counterclockwise.
 */
const SILK_FACE: Vec3 = [0, 0, 1];

/**
 * The way the tip points for a pole in the plane across the body, `deg`
 * counterclockwise from upright as the performer sees it: 90 is level with
 * the tip to the performer's left, -90 level with the tip to their right.
 */
function acrossBody(deg: number): Vec3 {
    const a = (deg * Math.PI) / 180;
    return [Math.sin(a), Math.cos(a), 0];
}

/** The pole pointing along `toTip` with the point `on` meters up it at `point`. */
function poleThrough(point: Vec3, on: number, toTip: Vec3): Hold["instrument"] {
    const z = unit(toTip);
    return {
        origin: round3(sub(point, mul(z, on))),
        bellAxis: z,
        capsAxis: SILK_FACE,
    };
}

/**
 * Where the elbows go in every position but the two flats: out to the
 * side, down and a little back. The same in all of them, so no elbow
 * swings round to its other side in a change from one position to another.
 */
const ELBOW = {
    right: [-1, -0.6, -0.3],
    left: [1, -0.6, -0.3],
} as const satisfies Record<string, Vec3>;

/**
 * Where the elbows go in a flat: more down than in the other positions
 * (`ELBOW`). The pole is at elbow height, so the nearer the upper arms hang
 * the nearer level the forearms are: 7 and 13 degrees off it here, 13 and
 * 18 with the others' elbows. Hanging as far as the rifle's do (3 and 9
 * degrees) a pop out of the overhead flat turned the left upper arm 44
 * degrees in a sample (the limit is 40); it is 38 with these.
 */
const FLAT_ELBOW = {
    right: [-0.95, -1, -0.3],
    left: [0.95, -1, -0.3],
} as const satisfies Record<string, Vec3>;

/** The left arm hanging at the side, the hand off the pole. */
const LEFT_DOWN: MoveKey["left"] = {
    wrist: [0.22, 1.05, 0.08],
    fingers: [-0.3, -1, 0.5],
    out: ELBOW.left,
};

/** What each flag position was built from, its pole and grips as a key: what a spin's way out of it starts from and its way into it ends in (`wayKeys`). */
const POSITION_KEYS = new Map<Hold, MoveKey>();

/**
 * A flag position: the pole at `piece` and what each hand does, as a hold
 * of `state`. A hand on the pole wraps it from the side opposite the
 * silk's face, its fingers across the pole toward that face: from behind,
 * fingers forward, when the pole stands or lies across the body. The same
 * side of the pole in every position, so no hand turns over in a change
 * from one to another.
 */
const flagHold = (
    state: HoldRef,
    piece: Hold["instrument"],
    right: MoveKey["right"],
    left: MoveKey["left"],
): Hold => {
    const fingers = instrumentOf(frameOf(piece)).capsAxis;
    const key: MoveKey = {
        at: 0,
        piece,
        right: { fingers, out: ELBOW.right, ...right },
        left: { fingers, out: ELBOW.left, ...left },
    };
    const built = holdOfPose(poseOfKey(key), { family: "flag", state });
    POSITION_KEYS.set(built, key);
    return built;
};

/** The belly button, a fist off the body: where the bottom cap sits in the shoulders and the angles, and where a drop spin's hands work. */
const BELLY: Vec3 = [0, 1.13, 0.22];
/**
 * Carry, a first take (2026-12-12): the flag's default, and so how a flag
 * performer with no Position cue stands. The pole upright at the right
 * side, its bottom cap just off the ground, the right hand at the tab by
 * the hip with the arm hanging, the left arm down. The silk is above the
 * hand, beside the right shoulder and head.
 */
const carryHold = (state: HoldRef): Hold =>
    flagHold(
        state,
        poleThrough([-0.3, 0.1, 0.18], ON.bottom, UPRIGHT),
        { on: ON.belowTab },
        LEFT_DOWN,
    );
const CARRY = carryHold("up");

/** The pole with its bottom cap at the belly button, pointing along `toTip`: the two shoulders and the four angles. */
const fromBelly = (toTip: Vec3, cap: Vec3 = BELLY) =>
    poleThrough(cap, ON.bottom, toTip);

/**
 * Right shoulder, a first take: the pole upright on the body's center
 * line, the left hand on the bottom cap at the belly button, the right
 * hand up the pole at mouth height.
 */
const RIGHT_SHOULDER = flagHold(
    "flag.rightShoulder",
    fromBelly(UPRIGHT),
    { on: ON.mouth },
    { on: ON.cap },
);
/** Left shoulder, a first take: right shoulder with the hands traded, the right on the bottom cap and the left up the pole. */
const LEFT_SHOULDER = flagHold(
    "flag.leftShoulder",
    fromBelly(UPRIGHT),
    { on: ON.cap },
    { on: ON.mouth },
);
/**
 * The four angles, first takes: the pole tipped 45 degrees from the waist,
 * front and back forward and back, right and left to the performer's right
 * and left in the plane across the body. Front angle has the left hand just
 * above the bottom cap, at the belly button, and the right a forearm up
 * the pole.
 */
const FRONT_ANGLE = flagHold(
    "flag.frontAngle",
    poleThrough([0, 1.2, 0.25], ON.frontLower, [0, 1, 1]),
    { on: ON.frontUpper },
    { on: ON.frontLower },
);
/**
 * Back angle goes over the right shoulder: straight back from the belly
 * button the pole would pass through the chest and head. It leans 45
 * degrees, back and further out to the right past the shoulder. The hands
 * are in front of the chest, the right just under the tab, so the silk is
 * all behind the hands and the bare pole runs down in front. Further back,
 * or held lower on the pole, a toss thrown straight out of it (no time for
 * a prep) takes the tip through the head.
 */
const BACK_ANGLE = flagHold(
    "flag.backAngle",
    poleThrough([-0.08, 1.35, 0.38], ON.backLower, [-0.58, 0.705, -0.4]),
    { on: ON.backUpper },
    { on: ON.backLower },
);
/**
 * Right and left angle are mirror images. The hands hold the pole in front
 * of the chest, a quarter of a meter up from the cap: the lower hand is
 * the one on the side the pole leans away from, and the cap sits in front
 * of that hip.
 */
const RIGHT_ANGLE = flagHold(
    "flag.rightAngle",
    poleThrough([0.05, 1.2, 0.26], ON.sideLower, acrossBody(-45)),
    { on: ON.sideUpper },
    { on: ON.sideLower },
);
const LEFT_ANGLE = flagHold(
    "flag.leftAngle",
    poleThrough([-0.05, 1.2, 0.26], ON.sideLower, acrossBody(45)),
    { on: ON.sideLower },
    { on: ON.sideUpper },
);
/** How far in front of the body the two flats hold the pole. */
const FLAT_PLANE = 0.3;
/**
 * How far above level a flat's tip is, degrees. Not level: flat right and
 * flat left would then be exactly half a turn apart, and nothing would say
 * which way round the pole goes between them. This much up, it goes over
 * the top, in the plane across the body.
 */
const FLAT_TILT = 4;
/** How far to its side of the center line the hand at the tab is in a flat: in front of the hip. */
const FLAT_SIDE = 0.22;
/**
 * How high the hand at the tab is in a flat. The pole's line crosses the
 * body's center at elbow height (owner, 2026-12-15: "the flat should
 * always sit at elbow height"), and the hand is out toward the tip, so the
 * tilt has it 0.6 in higher. It was 1.15 m until then, the pole 2.3 in
 * under the elbow.
 */
const FLAT_HEIGHT =
    ELBOW_HEIGHT + FLAT_SIDE * Math.tan((FLAT_TILT * Math.PI) / 180);
/**
 * Flat right: the pole level across the front of the body at elbow
 * height, the tip to the performer's right. The right hand at the tab in
 * front of the right hip, the left a shoulder's width toward the cap. The
 * silk hangs under the pole on the performer's right.
 */
const FLAT_RIGHT = flagHold(
    "flag.flatRight",
    poleThrough(
        [-FLAT_SIDE, FLAT_HEIGHT, FLAT_PLANE],
        ON.belowTab,
        acrossBody(FLAT_TILT - 90),
    ),
    { on: ON.belowTab, out: FLAT_ELBOW.right },
    { on: ON.flat, out: FLAT_ELBOW.left },
);
/** Flat left: flat right's mirror image, the tip to the performer's left and the left hand at the tab. */
const FLAT_LEFT = flagHold(
    "flag.flatLeft",
    poleThrough(
        [FLAT_SIDE, FLAT_HEIGHT, FLAT_PLANE],
        ON.belowTab,
        acrossBody(90 - FLAT_TILT),
    ),
    { on: ON.flat, out: FLAT_ELBOW.right },
    { on: ON.belowTab, out: FLAT_ELBOW.left },
);
/**
 * How high the overhead flat holds the pole, 1.5 in over the top of the
 * head, and how far in front of the body's center, 8 in: forward of
 * straight up, as the rifle's is, so the arms stay bent and the wrists
 * pass in front of the shoulders on the way down to another position.
 */
const OVERHEAD_HEIGHT = 1.8;
const OVERHEAD_PLANE = 0.2;
/** The way the tip points in the overhead flat: to the performer's right, as flat right has it. */
const OVERHEAD_TIP: Vec3 = acrossBody(FLAT_TILT - 90);
/**
 * The overhead flat's grips: flat right's hands, 6 in nearer the bottom
 * cap. At flat right's own stations the right hand slides half a meter
 * along the pole in a change from front angle, which throws it out past
 * the arm's reach half way and flips the arm over (the right upper arm
 * turned 164 to 179 degrees in a sample).
 */
const OVERHEAD_GRIPS = {
    right: { on: ON.overheadUpper, fingers: SILK_FACE, out: ELBOW.right },
    left: { on: ON.overheadLower, fingers: SILK_FACE, out: ELBOW.left },
} as const satisfies Pick<MoveKey, "right" | "left">;
/**
 * Overhead flat, a first take (2026-12-14; the coordinator's call, not an
 * owner ruling): the pole level over the head, the tip to the performer's
 * right, both arms up and bent, each hand behind the pole as in every
 * position. The right hand is over the right shoulder, 8 in below the
 * tab, and the left a shoulder's width toward the cap; the silk hangs
 * under the pole outside the right hand. Where a parallel toss leaves from
 * and is caught.
 */
const OVERHEAD_FLAT = flagHold(
    "flag.overheadFlat",
    poleThrough(
        [-0.22, OVERHEAD_HEIGHT, OVERHEAD_PLANE],
        ON.overheadUpper,
        OVERHEAD_TIP,
    ),
    OVERHEAD_GRIPS.right,
    OVERHEAD_GRIPS.left,
);

/**
 * How far round from upright a slam's tip is, degrees clockwise as the
 * performer sees it: 35 below level. No further: a spin turns the other
 * way, and from more than 135 degrees round the short way into its first
 * quarter count would flip over on the way.
 */
const SLAM_ANGLE = 125;
/**
 * Slam, a first take: the pole across the front of the body with the tip
 * driven down to the performer's right, 35 degrees below level. The right
 * hand at the tab in front of the right hip, the left near the bottom cap,
 * up in front of the left shoulder.
 */
const SLAM = flagHold(
    "flag.slam",
    poleThrough(
        [-0.26, 1.12, FLAT_PLANE],
        ON.belowTab,
        acrossBody(-SLAM_ANGLE),
    ),
    { on: ON.belowTab },
    { on: ON.slam },
);

/**
 * The flag's holds: carry in every state. It was presented when up (the
 * pole leaning forward from the belly button) until carry became the
 * default (2026-12-12).
 */
export const FLAG_HOLDS: Record<HoldState, Hold> = {
    up: CARRY,
    carry: carryHold("carry"),
    trail: carryHold("trail"),
};

/**
 * Swing flags wait at down 45 (owner, 2026-10-09), ready to start
 * swinging: the arm straight, out and down at 45 degrees from the shoulder
 * and a little forward, the pole running on along the arm from a short tab
 * in the fist. The silk trails back from the pole and a little down, so its
 * fly clears the ground. One swing flag rides the right hand with the left
 * arm relaxed at the side; a pair puts one in each hand, mirrored.
 */
const DOWN45_RIGHT: ArmTargets = {
    elbow: [-0.327, 1.255, 0.036],
    wrist: [-0.5, 1.082, 0.086],
    fingers: unit([-0.69, -0.69, 0.2]),
};
/** The same targets on the other side of the body's center plane. */
const mirrorArm = (a: ArmTargets): ArmTargets => ({
    elbow: [-a.elbow[0], a.elbow[1], a.elbow[2]],
    wrist: [-a.wrist[0], a.wrist[1], a.wrist[2]],
    fingers: [-a.fingers[0], a.fingers[1], a.fingers[2]],
});
const DOWN45_LEFT = mirrorArm(DOWN45_RIGHT);
const SWING_INSTRUMENT: Hold["instrument"] = {
    origin: DOWN45_RIGHT.wrist,
    // the pole along the arm; the silk's face, so its fly (+X) trails back
    bellAxis: unit([-0.69, -0.69, 0.2]),
    capsAxis: [0.719, -0.687, 0.109],
};
const SWING_FLAG = (state: HoldState): Hold => ({
    family: "swingFlag",
    state,
    right: DOWN45_RIGHT,
    left: {
        elbow: [0.231, 1.202, -0.047],
        wrist: [0.25, 0.95, 0.03],
        fingers: unit([0, -1, 0]),
    },
    instrument: SWING_INSTRUMENT,
});
const DOUBLE_SWING_FLAG = (state: HoldState): Hold => ({
    family: "doubleSwingFlag",
    state,
    right: DOWN45_RIGHT,
    left: DOWN45_LEFT,
    instrument: SWING_INSTRUMENT,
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

/** How high the tab is while the pole spins about it: a little above the belly button. */
const SPIN_HEIGHT = 1.1;
/** How far in front of the body the pole turns, clear of the face. */
const SPIN_PLANE = 0.25;

/**
 * The pole in the plane across the body, `turns` counterclockwise from
 * upright as the performer sees it (a quarter: the tip to the performer's
 * left), its tab on the center line at the belly button's height. The
 * silk lies in the plane, trailing the pole.
 */
function poleAboutTab(
    turns: number,
    height = SPIN_HEIGHT,
    plane = SPIN_PLANE,
): Hold["instrument"] {
    const a = 2 * Math.PI * turns;
    // rounded at the eighth turns the spin was first keyed on, where rounding keeps the angle; exact between them
    const eighth = Number.isInteger(turns * 8);
    const exact: Vec3 = [Math.sin(a), Math.cos(a), 0];
    const toTip = eighth ? round3(exact) : exact;
    const at = sub([0, height, plane], mul(toTip, ON.tab));
    return {
        origin: eighth ? round3(at) : at,
        bellAxis: toTip,
        capsAxis: [0, 0, 1],
    };
}

/**
 * The choke: both hands touching at the tab. The left is on the tape
 * itself, two fingers in the silk and two out; the right is under it, on
 * the bare pole (written technique, docs/3d/guard/flag.md).
 */
const RIGHT_HOLDS: MoveKey["right"] = { on: ON.underTab };
const LEFT_HOLDS: MoveKey["left"] = { on: ON.tab };
/** A drop spin's key at count `at`: the pole half a turn on for every count, and what each hand does. */
const dropSpinKey = (
    at: number,
    right: MoveKey["right"],
    left: MoveKey["left"],
): MoveKey => ({ at, piece: poleAboutTab(at / 2), right, left });

/**
 * A hand off the pole: its arm by the performer's side (owner, 2026-12-12:
 * "the drop spin for flag and rifle, the free arm should be by their
 * side"). It starts down as it lets go, is there three eighths of a count
 * later, and comes back only to take the pole again.
 */
const RIGHT_WAITS: MoveKey["right"] = SIDE_ARMS.right;
const LEFT_WAITS: MoveKey["left"] = SIDE_ARMS.left;
const mixVec = (a: Vec3, b: Vec3, u: number): Vec3 => [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
];
/**
 * `side`'s hand `share` of its way from where `choke` has it down to the
 * performer's side (`SIDE_ARMS`), its elbow still out where the choke had
 * it and its hand not yet turned to the thigh.
 */
const loweredFrom = (
    choke: MoveKey,
    side: Side,
    share: number,
): MoveKey["right"] => {
    const waits = side === "right" ? RIGHT_WAITS : LEFT_WAITS;
    // the hand at the choke as it lets go
    const held = holdOfPose(poseOfKey(choke), { family: "flag", state: "up" })[
        side
    ];
    if ("on" in waits) return waits;
    return {
        wrist: mixVec(held.wrist, waits.wrist, share),
        fingers: mixVec(held.fingers, waits.fingers, share),
        // out to the hand's own side and down, as a hand on the pole bends
        out: KEY_ELBOW[side],
    };
};
/**
 * A drop spin's hand `share` of its way down to the side after it lets go
 * at count `at`: two thirds of the way a quarter count after. The trip
 * takes three eighths of a count and the hand turns over the last eighth.
 * All the way down in a quarter count, turning as it went, failed out of
 * left shoulder, whose left hand starts at mouth height: the wrist went
 * 0.088 m in a sample (the checks allow 0.085) and the left hand turned 44
 * to 49 degrees in one, or the upper arm 58 to 70 (the arms' limit is 40).
 */
const lowering = (side: Side, at: number, share = 2 / 3): MoveKey["right"] =>
    loweredFrom(dropSpinKey(at, RIGHT_HOLDS, LEFT_HOLDS), side, share);

/**
 * How far forward of the straight line a way out of the overhead flat or
 * into it carries the pole on the way past the face, meters (`FlagWay.clear`).
 * Straight, the pole crossed in front of the face and neck 5 in off the
 * skin, nearer than it is in the overhead flat itself (6.5 in); with this
 * it is 9 to 11 in off them, and never under 6 (2026-12-15, a first take).
 */
const OVERHEAD_CLEAR = 0.1;
const clearOf = (position: Hold) =>
    position === OVERHEAD_FLAT ? OVERHEAD_CLEAR : 0;

/** A way of a flag spin out of a position or into one (`wayKeys`). */
interface FlagWay {
    /** The spin's own loop, and its length in counts. */
    keys: readonly MoveKey[];
    loop: number;
    /** The position the way starts in (`in`) or ends in (`out`). */
    position: Hold;
    way: "in" | "out";
    /**
     * The way when it is the only one (`SpinWays.positions[].inAlone`,
     * `outAlone`): it covers the other end of the loop, the first of it
     * for a way in and the last for a way out, so the rest of the loop
     * plays beside it.
     */
    alone?: boolean;
    /** The way's length, counts: the last of the loop for a way in, the first of it for a way out (alone: the other way round). Both ends on a key of the loop's. */
    counts: number;
    /** The hand that keeps the pole all the way, and that the pole turns about. On the pole in the position and in every loop key the way covers. */
    pivot: Side;
    /** Counts from the position over which the pole's line comes round from the position's to the loop's. */
    turnOver: number;
    /** Counts from the position over which the pivot hand goes from where the position has it, in body space and along the pole, to where the loop does. */
    moveOver: number;
    /** Counts from the position over which the pivot hand slides along the pole to the loop's station, when that is longer than `moveOver`. */
    slideOver?: number;
    /**
     * How far forward of the straight line between the two the pivot hand
     * carries the pole, meters, at the middle of `moveOver`: round the
     * front of the face and neck, for a position over the head. Absent: 0.
     */
    clear?: number;
    /** Counts from the position over which the other hand goes from the position's grip to what the loop has it doing. Off the pole on the way. */
    handOver: number;
    /**
     * For a loop that turns evenly: the pole starts its way in from rest
     * and gathers to the loop's rate by the handover, and ends its way
     * out at rest, in place of the loop's own turn with the position's
     * line eased off it (`turnOver`). A hand on a pole that starts at the
     * loop's rate is snatched off its position.
     */
    fromRest?: boolean;
    /**
     * What the other hand does in the loop all through the way, in place
     * of the loop's own keys: for a loop whose keys send that hand down
     * to the side and back in those counts, where the way has it come
     * straight from the position's grip or go straight to it.
     */
    otherHolds?: MoveKey["right"];
}

/** How far round from upright a pole's line is in the plane across the body, radians counterclockwise as the performer sees it, and how far forward of that plane it leans. */
const lineOf = (toTip: Vec3): [number, number] => {
    const [x, y, z] = unit(toTip);
    return [Math.atan2(x, y), Math.asin(z)];
};
/**
 * A free wrist `u` of the way from `a` to `b`, going round its shoulder:
 * its direction from the shoulder turns evenly and its distance changes
 * evenly. Straight from over the head to the side or the belly it would
 * pass through the shoulder and fold the arm over.
 */
const swung = (side: Side, a: Vec3, b: Vec3, u: number): Vec3 => {
    const shoulder = SHOULDER[side];
    const [p, q] = [sub(a, shoulder), sub(b, shoulder)];
    const [lp, lq] = [Math.hypot(...p), Math.hypot(...q)];
    const [dp, dq] = [unit(p), unit(q)];
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(dp, dq))));
    if (angle < 1e-4 || angle > Math.PI - 1e-3) return mixVec(a, b, u);
    const dir = add(
        mul(dp, Math.sin((1 - u) * angle) / Math.sin(angle)),
        mul(dq, Math.sin(u * angle) / Math.sin(angle)),
    );
    return add(shoulder, mul(dir, lp + (lq - lp) * u));
};
/** The station of a hand that is on the pole. */
const stationOf = (hand: MoveKey["right"]): number => {
    if (!("on" in hand)) throw new Error("flag way: the pivot hand is free");
    return hand.on;
};

/**
 * A spin's way out of a position or into it (`GuardMove.ways`): the loop's
 * own keys over those counts, with the pole's line, the pivot hand and the
 * other hand each eased between what the position has and what the loop
 * has. The pole keeps turning the loop's way all through, about the pivot
 * hand, which carries it from the position's place to the loop's and
 * slides along it to the loop's station. The other hand comes off the
 * pole and goes straight to what the loop has it doing.
 *
 * The key at the position's end is the position's own, exactly (the
 * player knows a position by it), and the key at the other end is the
 * loop's own: its first for a way in, the handover.
 */
function wayKeys(plan: FlagWay): MoveKey[] {
    const { keys, loop, position, way, counts, pivot } = plan;
    const posed = POSITION_KEYS.get(position);
    if (!posed) throw new Error("flag way: not a flag position");
    const starts = (way === "in") === !plan.alone ? loop - counts : 0;
    const covered = keys.filter(
        (k) => k.at >= starts - 1e-9 && k.at <= starts + counts + 1e-9,
    );
    /** Counts from the position's end of the way. */
    const fromPosition = (k: MoveKey) =>
        way === "in" ? k.at - starts : starts + counts - k.at;
    const atPosition = covered.find((k) => Math.abs(fromPosition(k)) < 1e-9);
    if (!atPosition) throw new Error("flag way: no loop key at its end");
    const [turnP, leanP] = lineOf(posed.piece.bellAxis);
    // the short way round from the loop's line to the position's
    const off = shortWay(turnP - lineOf(atPosition.piece.bellAxis)[0]);
    const onP = stationOf(posed[pivot]);
    // how far the loop's own keys turn the pole over the way, the short way from each key to the next
    const loopTurn = covered
        .slice(1)
        .reduce(
            (sum, k, i) =>
                sum +
                shortWay(
                    lineOf(k.piece.bellAxis)[0] -
                        lineOf(covered[i].piece.bellAxis)[0],
                ),
            0,
        );
    const ends: WayEnds = {
        posed,
        other: pivot === "right" ? "left" : "right",
        starts,
        turnP,
        leanP,
        off,
        loopTurn,
        // from the position's line to the loop's at the handover (in), or back (out)
        wayTurn: way === "in" ? loopTurn - off : loopTurn + off,
        onP,
        pointP: add(posed.piece.origin, mul(unit(posed.piece.bellAxis), onP)),
    };
    return covered.map((own) => wayKey(plan, ends, own, fromPosition(own)));
}

/** What each key of a way is worked out from (`wayKeys`). */
interface WayEnds {
    /** The position's own key (`POSITION_KEYS`). */
    posed: MoveKey;
    /** The hand that is not the pivot. */
    other: Side;
    /** The loop's count the way's first key is at. */
    starts: number;
    /** The pole's line in the position (`lineOf`). */
    turnP: number;
    leanP: number;
    /** The short way round from the loop's line to the position's, at the position's end of the way. */
    off: number;
    /** How far the loop's own keys turn the pole over the way, and how far the way turns it. */
    loopTurn: number;
    wayTurn: number;
    /** The pivot hand's station in the position, and its grip point there. */
    onP: number;
    pointP: Vec3;
}

/** `angle` taken the short way round, radians from -π to π. */
const shortWay = (angle: number) =>
    (((angle % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;

/**
 * A way from rest (`FlagWay.fromRest`): how far round the pole is from the
 * position's line, as a share of the way's turn, `u` of the way from the
 * position. Slow at 0, and at 1 `rate`, the loop's rate against the way's
 * mean.
 */
function gathered(u: number, rate: number): number {
    // half the way's own mean rate at the position, not none: from none it peaks too fast between
    const first = 0.5;
    return (
        first * u +
        (3 - 2 * first - rate) * u * u +
        (first + rate - 2) * u * u * u
    );
}

/**
 * A way's key at the position's end, at count `at` of the way: the
 * position's own pose, the other hand given by where it is and not by its
 * grip. A hand keyed on the pole is carried round with it until the next
 * key, and it lets go here.
 */
function positionKey(
    plan: FlagWay,
    { posed, other }: WayEnds,
    at: number,
): MoveKey {
    const hand = plan.position[other];
    return {
        ...posed,
        at,
        [other]: {
            wrist: hand.wrist,
            fingers: hand.fingers,
            out: posed[other].out ?? ELBOW[other],
        },
    };
}

/** The key the loop's key `own` becomes in a way, `gone` counts from the position's end (`wayKeys`). */
function wayKey(
    plan: FlagWay,
    ends: WayEnds,
    own: MoveKey,
    gone: number,
): MoveKey {
    const { position, pivot } = plan;
    const { posed, other } = ends;
    const elbowAt = (side: Side) => posed[side].out ?? ELBOW[side];
    const k: MoveKey = plan.otherHolds
        ? { ...own, [other]: plan.otherHolds }
        : own;
    const at = k.at - ends.starts;
    if (Math.abs(gone) < 1e-9) return positionKey(plan, ends, at);
    const [wTurn, wMove, wHand] = [
        plan.turnOver,
        plan.moveOver,
        plan.handOver,
    ].map((over) => 1 - eased(gone / over));
    if (
        wTurn === 0 &&
        wMove === 0 &&
        wHand === 0 &&
        gone >= (plan.slideOver ?? 0) &&
        !plan.fromRest
    )
        return { ...k, at, [other]: plan.otherHolds ?? k[other] };
    const { piece, on, wSlide } = wayPiece(plan, ends, k, gone, wTurn, wMove);
    // each hand as the loop has it, the pole where it is here
    const loops = holdOfPose(
        poseOfKey({
            at,
            piece,
            right: pivot === "right" ? { ...k.right, on } : k.right,
            left: pivot === "left" ? { ...k.left, on } : k.left,
        }),
        { family: "flag", state: "up" },
    );
    const elbow = (side: Side, w: number): Vec3 =>
        mixVec(k[side].out ?? KEY_ELBOW[side], elbowAt(side), w);
    const keeps: MoveKey["right"] =
        wMove === 0 && wSlide === 0
            ? k[pivot]
            : {
                  on,
                  // a position's fingers lie across the pole toward the silk's face; the loop's may not
                  fingers: unit(
                      mixVec(
                          loops[pivot].fingers,
                          instrumentOf(frameOf(piece)).capsAxis,
                          wMove,
                      ),
                  ),
                  out: elbow(pivot, wMove),
              };
    const free: MoveKey["right"] =
        wHand === 0
            ? k[other]
            : {
                  wrist: swung(
                      other,
                      loops[other].wrist,
                      position[other].wrist,
                      wHand,
                  ),
                  fingers: unit(
                      mixVec(
                          loops[other].fingers,
                          position[other].fingers,
                          wHand,
                      ),
                  ),
                  out: elbow(other, wHand),
              };
    return {
        at,
        piece,
        right: pivot === "right" ? keeps : free,
        left: pivot === "left" ? keeps : free,
    };
}

/**
 * The pole at a way's key `k`, `gone` counts from the position's end
 * (`wayKey`): its line `wTurn` of the way back to the position's and its
 * grip point `wMove` of the way, and the station the pivot hand holds it
 * at, `wSlide` of the way back to the position's.
 */
function wayPiece(
    plan: FlagWay,
    ends: WayEnds,
    k: MoveKey,
    gone: number,
    wTurn: number,
    wMove: number,
): { piece: Hold["instrument"]; on: number; wSlide: number } {
    const [turnS, leanS] = lineOf(k.piece.bellAxis);
    const turn = plan.fromRest
        ? ends.turnP +
          (plan.way === "in" ? 1 : -1) *
              ends.wayTurn *
              gathered(gone / plan.counts, ends.loopTurn / ends.wayTurn)
        : turnS + wTurn * ends.off;
    // the lean goes with the pivot hand: it is what takes the pole clear of the body
    const lean = leanS + wMove * (ends.leanP - leanS);
    const toTip: Vec3 = [
        Math.sin(turn) * Math.cos(lean),
        Math.cos(turn) * Math.cos(lean),
        Math.sin(lean),
    ];
    const onS = stationOf(k[plan.pivot]);
    // the hand slides along the pole after it has carried it clear
    const wSlide = 1 - eased(gone / (plan.slideOver ?? plan.moveOver));
    const on = onS + wSlide * (ends.onP - onS);
    const pointS = add(k.piece.origin, mul(unit(k.piece.bellAxis), onS));
    // round the front of the head: quick to get there, since the pole passes the face in the first of the way
    const round =
        (plan.clear ?? 0) *
        Math.sin(Math.PI * Math.min(1, gone / plan.moveOver));
    const carried = add(mixVec(pointS, ends.pointP, wMove), [0, 0, round]);
    return {
        piece: {
            origin: sub(carried, mul(toTip, on)),
            bellAxis: toTip,
            capsAxis: SILK_FACE,
        },
        on,
        wSlide,
    };
}

/**
 * The ways of a spin whose handover is its loop's own first key: one in
 * and one out for each position in `far`, and the loop's own keys beside
 * them.
 */
const waysOf = (
    keys: readonly MoveKey[],
    far: readonly Hold[],
    plan: (position: Hold, way: "in" | "out") => FlagWay,
    alone?: (position: Hold, way: "in" | "out") => FlagWay,
): NonNullable<GuardMove["ways"]> => ({
    positions: far.map((position) => {
        const [inAlone, outAlone] = [
            alone?.(position, "in"),
            alone?.(position, "out"),
        ];
        return {
            in: wayKeys(plan(position, "in")),
            out: wayKeys(plan(position, "out")),
            ...(inAlone && {
                inAlone: {
                    keys: wayKeys({ ...inAlone, alone: true }),
                    // a way longer than the loop joins it the next time round
                    joins: inAlone.counts % keys[keys.length - 1].at,
                },
            }),
            ...(outAlone && {
                outAlone: {
                    keys: wayKeys({ ...outAlone, alone: true }),
                    leaves: outAlone.loop - outAlone.counts,
                },
            }),
        };
    }),
    fromHandover: keys,
    toHandover: keys,
    betweenHandovers: keys,
});

/** The drop spin's loop, two counts: a key every quarter count. */
const DROP_SPIN_KEYS: readonly MoveKey[] = [
    // upright, both hands at the tab
    dropSpinKey(0, RIGHT_HOLDS, LEFT_HOLDS),
    // the left hand lets go and its arm drops toward the side; the right wrist turns the tip over to the performer's left
    dropSpinKey(0.25, RIGHT_HOLDS, lowering("left", 0)),
    // the left arm is down by the side
    dropSpinKey(0.375, RIGHT_HOLDS, LEFT_WAITS),
    // level, the tip to the performer's left
    dropSpinKey(0.5, RIGHT_HOLDS, LEFT_WAITS),
    // the tip swings down on the performer's left, the bottom cap up past the right shoulder; the left hand takes the pole next to the right
    dropSpinKey(0.75, RIGHT_HOLDS, LEFT_HOLDS),
    // silk down, both hands at the tab
    dropSpinKey(1, RIGHT_HOLDS, LEFT_HOLDS),
    // the right hand lets go and its arm drops toward the side; the left wrist turns the tip up on the performer's right
    dropSpinKey(1.25, lowering("right", 1), LEFT_HOLDS),
    // the right arm is down by the side
    dropSpinKey(1.375, RIGHT_WAITS, LEFT_HOLDS),
    // level, the tip to the performer's right
    dropSpinKey(1.5, RIGHT_WAITS, LEFT_HOLDS),
    // the tip swings up on the performer's right, the bottom cap down past the left hip; the right hand takes the pole back
    dropSpinKey(1.75, RIGHT_HOLDS, LEFT_HOLDS),
    // upright again, both hands at the tab
    dropSpinKey(2, RIGHT_HOLDS, LEFT_HOLDS),
];

/**
 * The loop's last half count for a way in: the right hand brings the pole
 * down from over the head to the choke and the left comes straight to it.
 */
const DROP_DOWN_KEYS: readonly MoveKey[] = Array.from({ length: 9 }, (_, i) =>
    dropSpinKey(1.5 + i / 16, RIGHT_HOLDS, LEFT_HOLDS),
);
/** The loop with a key an eighth of a count in, for the way in that is the only one: it curves round the head within the first quarter. */
const DROP_OVER_KEYS: readonly MoveKey[] = [
    DROP_SPIN_KEYS[0],
    dropSpinKey(0.125, RIGHT_HOLDS, lowering("left", 0, 1 / 3)),
    ...DROP_SPIN_KEYS.slice(1),
];
/**
 * The loop's keys for a way out: the first count its own, the left arm by
 * the side (owner, 2026-12-12), and from silk down the right hand keeps
 * the pole, where the loop has it let go, since it takes it up over the
 * head.
 */
const DROP_UP_KEYS: readonly MoveKey[] = [
    ...DROP_SPIN_KEYS.filter((k) => k.at <= 1),
    ...Array.from({ length: 16 }, (_, i) =>
        dropSpinKey(1 + (i + 1) / 16, RIGHT_HOLDS, LEFT_HOLDS),
    ),
];

/**
 * The drop spin: half a turn a count in the plane across the body,
 * counterclockwise as the performer sees it, silk-down on the odd counts
 * and upright on the even ones. The pole turns about its tab, which stays
 * at the belly button: upright the bottom cap is just off the ground,
 * silk-down it is overhead and the tip just off the ground. Both hands
 * work at the tab and pass the pole between them: the right turns it down
 * while the left lets go, the left takes it next to the right as it comes
 * to silk-down and brings it up while the right lets go. Nothing slides
 * through a hand; the hands travel along the pole only in the blend from
 * and to the position underneath.
 *
 * A key every quarter count: between keys the pole's origin goes in a
 * straight line, and with keys a quarter turn apart the tab would dip
 * 0.1 m off the belly button mid-way.
 */
const DROP_SPIN: GuardMove = {
    id: "flag.dropSpin",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: 2,
    plane: "toaster",
    // The arms come down from over the head: too far for the quarter-count
    // blend (an arm bone turned 57 degrees in a sample), so it has ways
    // (`ways`). Too short for them, half a count to the choke.
    entersFor: { "flag.overheadFlat": 0.5 },
    keys: DROP_SPIN_KEYS,
    ways: waysOf(
        DROP_SPIN_KEYS,
        [OVERHEAD_FLAT],
        // The overhead flat's line is the loop's own a count and a half in
        // (4 degrees off it), so the pole turns at the spin's rate all the
        // way: half a count down to the choke, a quarter turn, and a count
        // and a half from the choke back up over the head.
        (position, way) => ({
            keys: way === "in" ? DROP_DOWN_KEYS : DROP_UP_KEYS,
            loop: 2,
            position,
            way,
            counts: way === "in" ? 0.5 : 1.5,
            pivot: "right",
            turnOver: 0.5,
            moveOver: 0.5,
            handOver: 0.5,
            clear: clearOf(position),
        }),
        // The only way: the other count of the loop, so the loop's own
        // count plays beside it and a 2-count cue is one whole turn.
        (position, way) => ({
            keys: way === "in" ? DROP_OVER_KEYS : DROP_UP_KEYS,
            loop: 2,
            position,
            way,
            counts: 1,
            pivot: "right",
            turnOver: way === "in" ? 1 : 0.5,
            moveOver: way === "in" ? 1 : 0.5,
            // In, the left hand takes three quarters of the count to come
            // down from over the head to what the loop has it doing: over
            // half a count it was at the side by the "and" and reached back
            // up for a pole still high, the forearm turning 61 degrees in
            // a sample.
            handOver: way === "in" ? 0.75 : 0.5,
            clear: clearOf(position),
        }),
    ),
};

/**
 * The hands in double time: the choke's stations, each hand wrapping the
 * pole from behind with its fingers forward, as in the positions.
 */
const DOUBLE_RIGHT: MoveKey["right"] = {
    on: ON.underTab,
    fingers: SILK_FACE,
    out: ELBOW.right,
};
const DOUBLE_LEFT: MoveKey["left"] = {
    on: ON.tab,
    fingers: SILK_FACE,
    out: ELBOW.left,
};
/** How high the tab is in double time, and how far in front of the body: a little above and in front of the drop spin's, where every position's hands reach it. */
const DOUBLE_HEIGHT = 1.25;
const DOUBLE_PLANE = 0.27;
/** A double time key at count `at`: the pole a whole turn on for every count. */
const doubleTimeKey = (
    at: number,
    right: MoveKey["right"],
    left: MoveKey["left"],
): MoveKey => ({
    at,
    piece: poleAboutTab(at, DOUBLE_HEIGHT, DOUBLE_PLANE),
    right,
    left,
});

/** A hand off the pole in double time, `share` of its way from the choke down to the performer's side, as the drop spin's is on its way (`lowering`). */
const doubleLowering = (side: Side, share: number): MoveKey["right"] =>
    loweredFrom(doubleTimeKey(0, DOUBLE_RIGHT, DOUBLE_LEFT), side, share);

/** Double time's loop, one count: a key every eighth. */
const DOUBLE_TIME_KEYS: readonly MoveKey[] = [
    // the left hand lets go on the count, is by the side for three eighths of a count, and is back on the next
    doubleTimeKey(0, DOUBLE_RIGHT, DOUBLE_LEFT),
    doubleTimeKey(0.125, DOUBLE_RIGHT, doubleLowering("left", 1 / 3)),
    doubleTimeKey(0.25, DOUBLE_RIGHT, doubleLowering("left", 2 / 3)),
    doubleTimeKey(0.375, DOUBLE_RIGHT, LEFT_WAITS),
    doubleTimeKey(0.5, DOUBLE_RIGHT, LEFT_WAITS),
    doubleTimeKey(0.625, DOUBLE_RIGHT, LEFT_WAITS),
    doubleTimeKey(0.75, DOUBLE_RIGHT, doubleLowering("left", 2 / 3)),
    doubleTimeKey(0.875, DOUBLE_RIGHT, doubleLowering("left", 1 / 3)),
    doubleTimeKey(1, DOUBLE_RIGHT, DOUBLE_LEFT),
];
/** The positions double time has a way out of and into, a whole count each, turning from the first click and to the last. */
const DOUBLE_WAYS = [
    FRONT_ANGLE,
    LEFT_ANGLE,
    FLAT_RIGHT,
    FLAT_LEFT,
    SLAM,
    OVERHEAD_FLAT,
];
/**
 * The positions double time can't leave or reach in a quarter count while
 * it turns: it has a way in and a way out for each (`DOUBLE_WAYS`), and
 * in a cue too short for one, half a count to the choke first. At 240
 * bpm, turning from the click, the pole turned 17 degrees in a sample out
 * of flat right, the left wrist went 0.087 to 0.101 m in one out of flat
 * left and the overhead flat, and no hand could keep the pole out of
 * front angle, left angle and a slam.
 */
const DOUBLE_FAR = {
    "flag.frontAngle": 0.5,
    "flag.leftAngle": 0.5,
    "flag.flatRight": 0.5,
    "flag.flatLeft": 0.5,
    "flag.slam": 0.5,
    "flag.overheadFlat": 0.5,
};
/**
 * Double time, a first take (2026-12-14): the drop spin at twice the rate,
 * a whole turn a count in the plane across the body, upright on every
 * count and silk-down on every "and".
 *
 * The right hand keeps the pole, which turns in it, and the left pushes
 * it round on each count and is by the performer's side between (the
 * owner's drop spin rule, 2026-12-12, applied here on 2026-12-14: the
 * builder's reading, and how the rifle's double time has it). The left
 * hand is down three eighths of a count after it lets go, hangs for a
 * quarter, and takes three eighths to be back on the pole, on the count
 * (back in a quarter count, the left forearm turned 40 to 52 degrees in
 * a sample as the pole went back to its position at a cue's end).
 * Passing the pole every half turn, as the drop spin does, leaves a hand
 * off it for half a count at most, and the trip to the side and back
 * takes six eighths. Trading hands every whole turn instead makes a loop
 * of two counts, and a cue plays whole loops: a 2-count cue would not
 * turn at all.
 *
 * It turns from its first click: the pole comes out of the position
 * underneath over the first quarter count as it turns, as the drop spin
 * does, and a 2-count cue is two whole turns. (Until 2026-12-14 it
 * changed into the choke over half a count first, and back: in the app a
 * 2-count cue stood for half of it and turned once.)
 */
const DOUBLE_TIME: GuardMove = {
    id: "flag.doubleTime",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: 1,
    plane: "toaster",
    entersFor: DOUBLE_FAR,
    keys: DOUBLE_TIME_KEYS,
    ways: waysOf(DOUBLE_TIME_KEYS, DOUBLE_WAYS, (position, way) => ({
        keys: DOUBLE_TIME_KEYS,
        loop: 1,
        position,
        way,
        counts: 1,
        pivot: "right",
        turnOver: 1,
        moveOver: 0.375,
        slideOver: 0.6,
        handOver: 0.375,
        fromRest: true,
        clear: clearOf(position),
    })),
};

/** Where the lower hand holds the pole through a cone: front angle's, a hand above the cap at the belly button. The cone's apex. */
const CONE_APEX: Vec3 = [0, 1.2, 0.25];
/** How far the cone's axis leans forward of upright, and how far the pole leans from that axis, degrees: the pole is 45 forward at the front and 10 back at the back, where it passes over the head. */
const CONE_LEAN = 17.5;
const CONE_HALF = 27.5;
/** Counts for the tip to go once round. */
const CONE_COUNTS = 4;
/** The pole `round` of the way round the cone (0 the front, a quarter the performer's left), held as front angle holds it. */
function coneKey(at: number): MoveKey {
    const round = (2 * Math.PI * at) / CONE_COUNTS;
    const [lean, half] = [CONE_LEAN, CONE_HALF].map((d) => (d * Math.PI) / 180);
    // about the leaning axis: toward the front at 0, the performer's left a quarter round
    const axis: Vec3 = [0, Math.cos(lean), Math.sin(lean)];
    const front: Vec3 = [0, -Math.sin(lean), Math.cos(lean)];
    const toTip: Vec3 = [
        Math.sin(half) * Math.sin(round),
        axis[1] * Math.cos(half) + front[1] * Math.sin(half) * Math.cos(round),
        axis[2] * Math.cos(half) + front[2] * Math.sin(half) * Math.cos(round),
    ];
    // exactly front angle at the front, so a cone out of front angle starts on its click
    const piece =
        at % CONE_COUNTS === 0
            ? poleThrough(CONE_APEX, ON.frontLower, [0, 1, 1])
            : {
                  ...poleThrough(CONE_APEX, ON.frontLower, toTip),
                  origin: sub(CONE_APEX, mul(unit(toTip), ON.frontLower)),
              };
    const fingers = instrumentOf(frameOf(piece)).capsAxis;
    return {
        at,
        piece,
        right: { on: ON.frontUpper, fingers, out: ELBOW.right },
        left: { on: ON.frontLower, fingers, out: ELBOW.left },
    };
}

/**
 * The cone, a first take (2026-12-14): the tip goes round a circle over
 * and in front of the head while the lower hand stays where it is, a hand
 * above the cap at the belly button: the pole sweeps a cone with that
 * hand as its point. Once round in four counts, counterclockwise seen
 * from above: front on the first count, the performer's left on the
 * second, back on the third, right on the fourth. Its first key is front
 * angle; out of another position the pole comes out of it over the first
 * quarter count as it starts round.
 *
 * The cone leans forward: 45 degrees at the front and 10 at the back,
 * where the pole passes over the head. An even 45 all round would take
 * the pole through the chest and head at the back.
 */
const CONE: GuardMove = {
    id: "flag.cone",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: CONE_COUNTS,
    plane: "parallel",
    keys: Array.from({ length: CONE_COUNTS * 4 + 1 }, (_, i) => coneKey(i / 4)),
};

/** How far round from upright the tip swoops on each side in a carve, degrees: 40 below level. */
const CARVE_SWING = 130;
/** How far forward of the plane across the body the tip leans at the bottom of each swoop, degrees. */
const CARVE_REACH = 20;
/** How far to the side the hands go with each swoop, meters. */
const CARVE_SIDE = 0.08;
/** Counts for one carve: a swoop to each side. */
const CARVE_COUNTS = 4;
/** The pole `at` counts into a carve, held at the choke as double time holds it. */
function carveKey(at: number): MoveKey {
    const side = Math.sin((2 * Math.PI * at) / CARVE_COUNTS);
    const round = (CARVE_SWING * side * Math.PI) / 180;
    const reach = (CARVE_REACH * side * side * Math.PI) / 180;
    // upright and in the plane on the even counts: exactly the choke, where the carve starts
    const flat = Number.isInteger((at * 2) / CARVE_COUNTS);
    const toTip: Vec3 = flat
        ? UPRIGHT
        : [
              Math.sin(round) * Math.cos(reach),
              Math.cos(round) * Math.cos(reach),
              Math.sin(reach),
          ];
    const piece = flat
        ? poleAboutTab(0, DOUBLE_HEIGHT, DOUBLE_PLANE)
        : poleThrough(
              [CARVE_SIDE * side, DOUBLE_HEIGHT, DOUBLE_PLANE],
              ON.tab,
              toTip,
          );
    return { at, piece, right: DOUBLE_RIGHT, left: DOUBLE_LEFT };
}

/** The carve's loop, four counts: a key every quarter count. */
const CARVE_KEYS: readonly MoveKey[] = Array.from(
    { length: CARVE_COUNTS * 4 + 1 },
    (_, i) => carveKey(i / 4),
);
/**
 * The same loop keyed every eighth of a count, for its ways through the
 * overhead flat: they curve round the head within a quarter. The eighths
 * beside the bottom of each swoop are left out: with them the pole all but
 * stands there for a quarter count.
 */
const CARVE_OVER_KEYS: readonly MoveKey[] = Array.from(
    { length: CARVE_COUNTS * 8 + 1 },
    (_, i) => i / 8,
)
    .filter((at) => Math.abs((at % 2) - 1) !== 1 / 8)
    .map(carveKey);
const carveWayKeys = (position: Hold) =>
    position === OVERHEAD_FLAT ? CARVE_OVER_KEYS : CARVE_KEYS;
/**
 * The carve, a first take (2026-12-14): the flag swoops down to one side
 * and then the other, a figure eight with both hands at the tab. From
 * upright the tip falls to the performer's left, down past level and out
 * in front (the first count), comes back up over the top (the second),
 * and does the same to the right (the third and fourth). The hands go a
 * little to each side with it and keep their grip: the pole turns in
 * them. Heavy at the bottom of each swoop, light at the top.
 *
 * Its first key is the choke, as double time's is, and the pole comes out
 * of the position underneath over the first quarter count as it starts
 * to fall. Out of a slam or the overhead flat that is too far (the pole
 * turned 17 degrees in a sample at 240 bpm, the left wrist went 0.088 m):
 * it has a way in and a way out there, two counts each (`ways`). The way
 * in is the loop's swoop to the right, started from the position, and the
 * way out its swoop to the left, going on over the top into the position:
 * a 4-count cue over one of them is one whole carve. Too short for a way,
 * half a count to the choke (`entersFor`).
 */
const CARVE: GuardMove = {
    id: "flag.carve",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: CARVE_COUNTS,
    plane: "toaster",
    entersFor: { "flag.slam": 0.5, "flag.overheadFlat": 0.5 },
    keys: CARVE_KEYS,
    ways: waysOf(
        CARVE_KEYS,
        [SLAM, OVERHEAD_FLAT],
        (position, way) => ({
            keys: carveWayKeys(position),
            loop: CARVE_COUNTS,
            position,
            way,
            counts: 2,
            pivot: "right",
            turnOver: way === "in" ? 0.5 : 1,
            moveOver: 0.5,
            handOver: 1,
            clear: clearOf(position),
        }),
        // The only way: the other swoop, so the loop's own half plays
        // beside it and a 4-count cue is one whole carve.
        (position, way) => ({
            keys: carveWayKeys(position),
            loop: CARVE_COUNTS,
            position,
            way,
            counts: 2,
            pivot: "right",
            turnOver: way === "in" ? 1 : 0.5,
            moveOver: 0.5,
            handOver: 0.75,
            clear: clearOf(position),
        }),
    ),
};

/** How far the tip wags to each side in a flutter, and how far it leans forward at most and at least, degrees. */
const FLUTTER_SIDE = 32;
const FLUTTER_FORWARD = [14, -2] as const;
/** Where the lower hand, the right, holds the pole through a flutter: under the tab at the choke. The point the pole rocks about. */
const FLUTTER_PIVOT: Vec3 = [
    0,
    DOUBLE_HEIGHT - (ON.tab - ON.underTab),
    DOUBLE_PLANE,
];
/** The pole `at` counts into a flutter, held at the choke as double time holds it. */
function flutterKey(at: number): MoveKey {
    const [most, least] = FLUTTER_FORWARD;
    // the same pose on every count, exactly: a loop's last key is its first
    const round = 2 * Math.PI * (at % 1);
    // quick through the middle and slow at each side: a snap, not a sway
    const snap = Math.sin((Math.PI / 2) * Math.sin(round));
    const side = (FLUTTER_SIDE * snap * Math.PI) / 180;
    // forward and back twice for each wag to the side and back: the tip draws an eight
    const forward =
        (((most + least) / 2 + ((most - least) / 2) * Math.sin(2 * round)) *
            Math.PI) /
        180;
    const toTip: Vec3 = [
        Math.sin(side) * Math.cos(forward),
        Math.cos(side) * Math.cos(forward),
        Math.sin(forward),
    ];
    const piece = {
        ...poleThrough(FLUTTER_PIVOT, ON.underTab, toTip),
        origin: sub(FLUTTER_PIVOT, mul(unit(toTip), ON.underTab)),
    };
    return { at, piece, right: DOUBLE_RIGHT, left: DOUBLE_LEFT };
}

/** The flutter's loop, one count: a key every sixteenth. */
const FLUTTER_KEYS: readonly MoveKey[] = Array.from({ length: 17 }, (_, i) =>
    flutterKey(i / 16),
);
/** Two flutters end to end, for a way longer than one. */
const FLUTTER_TWICE: readonly MoveKey[] = Array.from({ length: 33 }, (_, i) =>
    flutterKey(i / 16),
);
/** A flutter's way out of `position` or into it, `counts` long: the wag goes on as the pole comes down to the choke or goes up from it, over half a count. */
const flutterWay = (
    position: Hold,
    way: "in" | "out",
    counts: number,
): FlagWay => ({
    keys: FLUTTER_TWICE,
    loop: 2,
    position,
    way,
    counts,
    pivot: "right",
    // quicker than the hands, so the first wag to the left shows and the last does
    turnOver: 0.375,
    moveOver: 0.5,
    // the left hand lets go where the wag is slowest, out at a side: in the middle of the snap it was thrown off the pole (the wrist jumped 0.012 m)
    handOver: way === "in" ? 0.5 : 0.75,
    clear: clearOf(position),
});
/**
 * The positions whose pole is tipped further from upright than the
 * flutter wags it (the angles, the flats, a slam): out of one or into it
 * the pole's own way up and back down is bigger than the wag, so one eight
 * reads as a lift, a wag and a drop. Two counts, two eights, is the least
 * that reads as a flutter (2026-12-15, a first take).
 */
const FLUTTER_FAR = {
    "flag.frontAngle": 2,
    "flag.backAngle": 2,
    "flag.rightAngle": 2,
    "flag.leftAngle": 2,
    "flag.flatRight": 2,
    "flag.flatLeft": 2,
    "flag.slam": 2,
};

/**
 * The flutter, a first take (2026-12-14): the pole stands near upright in
 * front of the body, both hands at the choke, and the lower hand rocks it
 * so the tip draws a figure eight, once a count: out to the
 * performer's left and back, out to the right and back, leaning a little
 * forward and coming back twice on the way. It snaps: quick through the
 * middle and slow at each side. Where the carve is a slow swoop to below
 * level, the flutter stays within 36 degrees of upright and takes a
 * quarter of the time. (Until 2026-12-14 it was an even 18 degrees each
 * way, which read in the app as the silk billowing on its own.)
 *
 * Its first key is the choke, as double time's is, and it wags from its
 * first click. Between two upright positions a count of it is whole; out
 * of or into any other two counts are (`wholeLoops`). Out of the overhead
 * flat the pole comes down wagging, and goes back up the same way
 * (`ways`); too short for that, it changes to the choke over half a count
 * (`entersFor`).
 */
const FLUTTER: GuardMove = {
    id: "flag.flutter",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: 1,
    plane: "toaster",
    wholeLoops: FLUTTER_FAR,
    entersFor: { "flag.overheadFlat": 0.5 },
    keys: FLUTTER_KEYS,
    ways: waysOf(
        FLUTTER_KEYS,
        [OVERHEAD_FLAT],
        (position, way) => flutterWay(position, way, 1),
        // The only way: a count and a half, so with the half of the loop
        // beside it a whole cue is two eights, as with a way at each end.
        (position, way) => flutterWay(position, way, 1.5),
    ),
};

/** How far in front of the body a toss turns: the flats' plane, clear of the face. */
const TOSS_PLANE = FLAT_PLANE;
/**
 * The point a tossed flag turns about and that follows the arc, meters up
 * the pole: the tab. A first take. The pole's middle is 0.03 m below it
 * and the silk's weight is above, so the real balance point is near here.
 */
const BALANCE = ON.tab;
/** How high each number's toss peaks, the tab above the floor: 8, 12, 16 and 20 ft for a 1 to a 4. First takes. The numbered tosses share it. */
const TOSS_PEAKS = [8, 12, 16, 20].map((feet) => feet * FOOT);

/** The pole in the plane a toss turns in, `deg` counterclockwise from upright as the performer sees it, the right hand's grip at `grip` (left of center, height). */
const tossPole = (deg: number, [side, height]: [number, number]) =>
    poleThrough([side, height, TOSS_PLANE], ON.belowTab, acrossBody(deg));

/**
 * The grips a toss leaves from: flat right's. The right hand, the release
 * hand, is just under the tab; the left, the push hand, is a shoulder's
 * width toward the bottom cap. On the flag the right hand is under and
 * the left over (written technique). Each wraps the pole from behind, as
 * in every position.
 */
const TOSS_GRIPS = {
    right: { on: ON.belowTab, fingers: SILK_FACE, out: FLAT_ELBOW.right },
    left: { on: ON.flat, fingers: SILK_FACE, out: FLAT_ELBOW.left },
} as const satisfies Pick<MoveKey, "right" | "left">;

/** Where the right hand's grip is in flat right, and when a toss leaves the hands: in front of the right of the chest. */
const FLAT_GRIP: [number, number] = [-FLAT_SIDE, FLAT_HEIGHT];
const RELEASE_GRIP: [number, number] = [-0.12, 1.38];
/** How far above level the tip is when a toss leaves the hands, degrees. */
const RELEASE_TILT = 35;

/**
 * The prep of the toss: its keys from the count before the release to the
 * release. On that count the pole is in flat right: level across the
 * front of the body at elbow height, the tip to the performer's right. Over
 * the count from there the left hand pushes the cap end down and the
 * right lifts the tab: the tip swings up on the performer's right, and
 * the pole leaves the hands on the click with the tip `RELEASE_TILT`
 * above level. The swing is the throw, so it gathers speed: the keys
 * follow the square of the time since it started.
 *
 * It does not dip below level first, as the rifle does. A swing from
 * below level to above passes the direction straight opposite flat left,
 * and a toss out of flat left with less than its whole prep would then
 * have its pole flip to the other way round on the way.
 */
function lockAndThrow(): MoveKey[] {
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const mix = (a: number, b: number) => a + (b - a) * through;
        return {
            at,
            piece: tossPole(mix(FLAT_TILT - 90, RELEASE_TILT - 90), [
                mix(FLAT_GRIP[0], RELEASE_GRIP[0]),
                mix(FLAT_GRIP[1], RELEASE_GRIP[1]),
            ]),
            ...TOSS_GRIPS,
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(swing);
}

/**
 * The toss, thrown by its number, a first take (2026-12-12): the cue's
 * `turns` setting is how many times the pole turns in the air, 1 to 4, and
 * sets how high it goes. It turns in the plane across the body, the way
 * the drop spin does (the tip up on the performer's right and over the
 * top: counterclockwise as the performer sees it), and is caught directly
 * in flat right, where the performer stays.
 *
 * The prep is a count and a half. Over the first half count the performer
 * leaves the position for flat right, which is hit on the count before
 * the release, and throws from there (`lockAndThrow`).
 *
 * The heights are first takes for the owner to tune: the tab 8, 12, 16 and
 * 20 ft above the floor for a 1 to a 4.
 */
const TOSS: GuardMove = {
    id: "flag.toss",
    family: "flag",
    kind: "toss",
    lead: 1.5,
    keys: lockAndThrow(),
    ends: "flag.flatRight",
    air: {
        turns: "setting",
        turnSign: 1,
        plane: "toaster",
        balance: BALANCE,
        peaks: TOSS_PEAKS,
        // the arms wait as every toss's do (`READY_ARMS`), the eyes on the flag
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/** `v` turned `deg` degrees about unit `axis`, right-handed. */
function turned(v: Vec3, axis: Vec3, deg: number): Vec3 {
    const a = (deg * Math.PI) / 180;
    const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    const c: Vec3 = [
        axis[1] * v[2] - axis[2] * v[1],
        axis[2] * v[0] - axis[0] * v[2],
        axis[0] * v[1] - axis[1] * v[0],
    ];
    return [0, 1, 2].map(
        (i) =>
            v[i] * Math.cos(a) +
            c[i] * Math.sin(a) +
            axis[i] * d * (1 - Math.cos(a)),
    ) as Vec3;
}
/** The 45 plane's axis (`PLANE_AXIS` in `sample.ts`): up and forward. */
const AXIS_45: Vec3 = [0, Math.SQRT1_2, Math.SQRT1_2];
/** How far the pole has turned in the 45 plane when it leaves the hands, degrees: the start of the turn it carries on in the air. */
const WIND_45 = 15;
/**
 * Where the right hand's grip is when a 45 toss leaves the hands: in front
 * of the right ribs. Lower and further right than the toss's: lifted to
 * the chest, a 45 toss with a short prep out of front angle straightens
 * the right arm.
 */
const RELEASE_GRIP_45: [number, number] = [-0.24, 1.3];
/**
 * The 45 toss's prep: from flat right on the count before the release,
 * the hands lift the pole and start it turning in the 45 plane, the tip
 * going up and back on the performer's right, gathering speed, and it
 * leaves them on the click.
 */
function lockAndTurn(): MoveKey[] {
    const flat = acrossBody(FLAT_TILT - 90);
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const mix = (a: number, b: number) => a + (b - a) * through;
        return {
            at,
            piece: poleThrough(
                [
                    mix(FLAT_GRIP[0], RELEASE_GRIP_45[0]),
                    mix(FLAT_GRIP[1], RELEASE_GRIP_45[1]),
                    TOSS_PLANE,
                ],
                ON.belowTab,
                at === -1 ? flat : turned(flat, AXIS_45, -WIND_45 * through),
            ),
            ...TOSS_GRIPS,
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(swing);
}
/**
 * The 45 toss, a first take (2026-12-14): the pole turns in the plane
 * halfway between upright and level, tilted back over the performer.
 * Thrown by its number as the toss is, to the same heights, from flat
 * right and into flat right, the arms waiting up and down.
 *
 * It turns clockwise seen from above: the tip, on the performer's right,
 * goes up and back first and the bottom cap forward and down, away from
 * the body. The other way round, the cap end comes back through the chest
 * in the first quarter turn.
 */
const TOSS_45: GuardMove = {
    id: "flag.toss45",
    family: "flag",
    kind: "toss",
    lead: 1.5,
    keys: lockAndTurn(),
    ends: "flag.flatRight",
    air: {
        turns: "setting",
        turnSign: -1,
        plane: "45",
        balance: BALANCE,
        peaks: TOSS_PEAKS,
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/** The parallel plane's axis: straight up. */
const AXIS_PARALLEL: Vec3 = [0, 1, 0];
/** How far a parallel toss is wound back on the count before its release, degrees: the tip forward, the cap end in. */
const PARALLEL_WIND = 10;
/** How high a parallel toss is wound, the pole level in front of the lower chest. */
const PARALLEL_LOW = 1.2;
/** How high each number's parallel toss peaks, the tab above the floor: 9, 13 and 17 ft for a 1 to a 3. First takes. A foot over the toss's: it leaves the hands at 6 ft, not at the chest. */
const PARALLEL_PEAKS = [9, 13, 17].map((feet) => feet * FOOT);
/**
 * The least prep a parallel toss is thrown with, counts. With half a
 * count the arms come up too fast out of the left-side positions (the
 * right upper arm turned 47 to 52 degrees in a sample out of left
 * shoulder and left angle; the limit is 40).
 */
const PARALLEL_MIN_PREP = 0.75;
/**
 * The parallel toss's prep from the count before its release: the pole
 * level in front of the lower chest in the overhead flat's grips, wound
 * back a little, then pushed up over the head and turned round into the
 * overhead flat's own line, gathering speed, where it leaves the hands on
 * the click.
 */
function lockAndPush(): MoveKey[] {
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const mix = (a: number, b: number) => a + (b - a) * through;
        return {
            at,
            piece: poleThrough(
                [
                    -0.22,
                    mix(PARALLEL_LOW, OVERHEAD_HEIGHT),
                    mix(TOSS_PLANE, OVERHEAD_PLANE),
                ],
                ON.overheadUpper,
                at === 0
                    ? OVERHEAD_TIP
                    : turned(
                          OVERHEAD_TIP,
                          AXIS_PARALLEL,
                          PARALLEL_WIND * (1 - through),
                      ),
            ),
            ...OVERHEAD_GRIPS,
        };
    };
    return [-1, -0.75, -0.5, -0.375, -0.25, -0.125, 0].map(swing);
}
/**
 * The parallel toss, a first take (2026-12-14; the coordinator's call,
 * not an owner ruling): the pole thrown flat and level, turning over the
 * head all the way. Thrown by its number, 1 to 3. It leaves the hands on
 * the overhead flat's line and is caught in the overhead flat, where the
 * performer stays.
 *
 * It turns clockwise seen from above: the tip, on the performer's right,
 * goes back first and the cap end forward.
 *
 * It is never thrown with less than three quarters of a count of prep
 * (`minPrep`; the planner makes the room or leaves the toss out). With
 * none it would leave from the position underneath, at the elbows, and a
 * level pole turning there goes through the body.
 */
const TOSS_PARALLEL: GuardMove = {
    id: "flag.parallelToss",
    family: "flag",
    kind: "toss",
    lead: 1.5,
    minPrep: PARALLEL_MIN_PREP,
    keys: lockAndPush(),
    ends: "flag.overheadFlat",
    air: {
        turns: "setting",
        turnSign: -1,
        plane: "parallel",
        balance: BALANCE,
        peaks: PARALLEL_PEAKS,
        ready: { head: { pitch: 25, roll: 0 } },
    },
};

/** Flat left's grips, which a pop leaves from: flat right's with the hands traded. */
const POP_GRIPS = {
    right: { on: ON.flat, fingers: SILK_FACE, out: FLAT_ELBOW.right },
    left: { on: ON.belowTab, fingers: SILK_FACE, out: FLAT_ELBOW.left },
} as const satisfies Pick<MoveKey, "right" | "left">;
/** How far above level the tip is when a pop leaves the hands, degrees. */
const POP_TILT = 20;
/** Where the left hand's grip is when a pop leaves the hands: lifted in front of the left of the chest. */
const POP_GRIP: [number, number] = [0.18, FLAT_HEIGHT + 0.15];
/** How high the tab goes in a pop: 18 in over the hands in a flat. */
const POP_PEAK = FLAT_HEIGHT + 0.45;

/** The pop's prep: from flat left on the count before the release, the left hand lifts the tab and the tip with it. */
function lockAndPop(): MoveKey[] {
    const swing = (at: number): MoveKey => {
        const through = (1 + at) ** 2;
        const mix = (a: number, b: number) => a + (b - a) * through;
        return {
            at,
            piece: poleThrough(
                [
                    mix(FLAT_SIDE, POP_GRIP[0]),
                    mix(FLAT_HEIGHT, POP_GRIP[1]),
                    TOSS_PLANE,
                ],
                ON.belowTab,
                acrossBody(mix(90 - FLAT_TILT, 90 - POP_TILT)),
            ),
            ...POP_GRIPS,
        };
    };
    return [-1, -0.5, -0.25, 0].map(swing);
}

/**
 * The pop, a first take (2026-12-12): a half turn that barely leaves the
 * hands. It leaves from flat left, the left hand lifting the tab; the tip
 * goes over the top, and the pole lands in flat right, where the
 * performer stays. The hands are the same shoulder's width apart in both
 * flats, so they stay where they are and the pole turns over between
 * them: they do not go up and down as a numbered toss's do. The tab peaks
 * 18 in over the hands (`POP_PEAK`), 5 ft 5 in above the floor.
 */
const POP: GuardMove = {
    id: "flag.pop",
    family: "flag",
    kind: "toss",
    lead: 1.5,
    keys: lockAndPop(),
    ends: "flag.flatRight",
    air: {
        // under half a turn from the release round to the catch, and no whole turns on top
        turns: 0,
        plane: "toaster",
        balance: BALANCE,
        peaks: [POP_PEAK],
        // the hands stay where they are: no drive into the release, no follow-through
        drive: false,
        ready: {
            right: {
                wrist: FLAT_RIGHT.right.wrist,
                fingers: FLAT_RIGHT.right.fingers,
                out: FLAT_ELBOW.right,
            },
            left: {
                wrist: FLAT_RIGHT.left.wrist,
                fingers: FLAT_RIGHT.left.fingers,
                out: FLAT_ELBOW.left,
            },
        },
    },
};

/** The flag's positions and moves. */
export const FLAG: GuardFamily = {
    positions: {
        "flag.carry": CARRY,
        "flag.rightShoulder": RIGHT_SHOULDER,
        "flag.leftShoulder": LEFT_SHOULDER,
        "flag.frontAngle": FRONT_ANGLE,
        "flag.backAngle": BACK_ANGLE,
        "flag.rightAngle": RIGHT_ANGLE,
        "flag.leftAngle": LEFT_ANGLE,
        "flag.flatRight": FLAT_RIGHT,
        "flag.flatLeft": FLAT_LEFT,
        "flag.slam": SLAM,
        "flag.overheadFlat": OVERHEAD_FLAT,
    },
    moves: {
        "flag.dropSpin": DROP_SPIN,
        "flag.doubleTime": DOUBLE_TIME,
        "flag.cone": CONE,
        "flag.carve": CARVE,
        "flag.flutter": FLUTTER,
        "flag.pop": POP,
        "flag.toss": TOSS,
        "flag.toss45": TOSS_45,
        "flag.parallelToss": TOSS_PARALLEL,
    },
    defaultPosition: "flag.carry",
};
