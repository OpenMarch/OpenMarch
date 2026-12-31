/**
 * The shapes a performer's lower body holds while they stand on their dot:
 * the Lower body cues (`posture.*`). Each is a {@link BodyPose}, where the
 * hips are, how far and which way the body leans and where each foot is,
 * worked out from the skeleton's own leg lengths; and so is every place on
 * the way from one shape to another ({@link poseBetween}), and through a
 * rond de jambe ({@link poseThrough}).
 *
 * **Shapes by name.** A {@link Posture} is a short text that says all of its
 * shape, so it names its own bake row, and two performers in the same shape
 * share one:
 *
 * | Posture              | Is                                                                |
 * | -------------------- | ----------------------------------------------------------------- |
 * | `stand`              | attention: the stance every other starts from                     |
 * | `pos1` ... `pos5l`   | a dance position, 1 to 6, and the foot in front (`l`, `r`) in 3 to 5 |
 * | `demi0`, `demi4l`    | a demi-plié in a position; 0 is the stance they stand in          |
 * | `grand2`             | a grand plié in a position                                        |
 * | `lunge90l`           | a lunge toward 90 degrees, onto the left foot                     |
 * | `bar90l`             | the same with the back and the straight leg in one line           |
 * | `kneel0l`            | a kneel, the left foot in front toward 0 degrees                  |
 *
 * **Directions** are degrees from the way the performer faces, 0 to 359:
 * 0 ahead, 90 to their left, 180 behind, 270 to their right, the way
 * Facing's angles go round. A lunge goes anywhere on that circle. A kneel's
 * front foot goes as far round as a hip opens ({@link KNEEL_ROUND}).
 *
 * One foot stays where it stands, so nobody slides: a lunge steps the other
 * out and a kneel steps it back. The Feet rows (`postureClip.ts`) and what
 * the hands do with a pole that would go into the ground
 * (`core/guard/lowered.ts`) are both made from this, so they can't disagree.
 *
 * In the performer's own space, meters: +X their left, +Y up, +Z forward,
 * the dot at 0. Every height class shares it: a performer is drawn to scale.
 * Pure: no three.js.
 */
import type { Vec3 } from "../instruments/mesh";

/** A shape of the lower body, by its name (the table above). */
export type Posture = string;
export const STAND: Posture = "stand";

export type Side = "left" | "right";
type Kind = "pos" | "demi" | "grand" | "lunge" | "bar" | "kneel";
interface Shape {
    kind: Kind;
    /** A dance position, 1 to 6 (0: as they stand), or a direction, degrees. */
    n: number;
    /** The foot in front, or the one the weight goes onto. */
    foot: Side;
}

const SHAPE = /^(pos|demi|grand|lunge|bar|kneel)(\d{1,3})([lr])?$/;
/** The positions with a foot in front. */
const FRONTED: ReadonlySet<number> = new Set([3, 4, 5]);

/** Posture `p`'s parts; null for standing and for a text that isn't one. */
function shapeOf(p: Posture): Shape | null {
    const m = SHAPE.exec(p);
    if (!m) return null;
    return {
        kind: m[1] as Kind,
        n: Number(m[2]),
        foot: m[3] === "r" ? "right" : "left",
    };
}
const nameOf = ({ kind, n, foot }: Shape): Posture =>
    kind === "lunge" || kind === "bar" || kind === "kneel" || FRONTED.has(n)
        ? `${kind}${n}${foot === "left" ? "l" : "r"}`
        : `${kind}${n}`;

/** Whether `p` names a posture. */
export const isPosture = (p: string): boolean =>
    p === STAND || shapeOf(p) !== null;

/** Directions are kept to these, degrees: nearer than anybody aims a lunge, and performers a hair apart share a row. */
const DIRECTION_STEP = 5;

/** A stored direction as degrees, 0 to 359, on the step; `fallback` for one that isn't a number. */
export function directionOf(stored: unknown, fallback: number): number {
    const n =
        typeof stored === "string" && stored.trim() === ""
            ? Number.NaN
            : Number(stored ?? Number.NaN);
    const near = Number.isFinite(n) ? n : fallback;
    const on = Math.round(near / DIRECTION_STEP) * DIRECTION_STEP;
    return ((on % 360) + 360) % 360;
}

/** The foot that goes toward `direction` unless a cue says: the one on that side, the left straight ahead and the right straight back. */
const footToward = (direction: number): Side =>
    direction < 180 ? "left" : "right";

const sideOf = (stored: unknown): Side | null =>
    stored === "left" || stored === "right" ? stored : null;

const POSITIONS = ["standing", "1", "2", "3", "4", "5", "6"];

/** The posture a Lower body value asks for, its settings given; standing for one this build doesn't know. */
export function postureOf(
    value: string | null,
    settings: Readonly<Record<string, unknown>> = {},
): Posture {
    const directed = (kind: Kind, fallback: number) => {
        const n = directionOf(settings.direction, fallback);
        return nameOf({
            kind,
            n,
            foot: sideOf(settings.foot) ?? footToward(n),
        });
    };
    const placed = (kind: Kind, fallback: number) => {
        const at = POSITIONS.indexOf(String(settings.position));
        return nameOf({
            kind,
            n: at < 0 ? fallback : at,
            foot: sideOf(settings.foot) ?? "left",
        });
    };
    switch (value) {
        case "builtin:posture.position": {
            const p = placed("pos", 1);
            return p === "pos0" ? STAND : p;
        }
        case "builtin:posture.plie":
            return placed(settings.depth === "grand" ? "grand" : "demi", 0);
        case "builtin:posture.kneel":
            return directed("kneel", 0);
        case "builtin:posture.lunge":
            return directed("lunge", 90);
        case "builtin:posture.barLunge":
            return directed("bar", 90);
        default:
            return STAND;
    }
}

/** A bar lunge with the back straightened: the lunge under it. Any other posture as it is. */
export const upright = (p: Posture): Posture => p.replace(/^bar/, "lunge");

/** Whether `a` comes before `b` in the one order a change is baked in, from the first to the second. */
export const firstOf = (a: Posture, b: Posture): boolean =>
    a === STAND || (b !== STAND && a <= b);

/** A rond de jambe by name: which way round, along the ground or in the air, and the leg. */
export type Rond = `rond${"Out" | "In"}${"Ground" | "Air"}${"l" | "r"}`;
const ROND = /^rond(Out|In)(Ground|Air)([lr])$/;
export const isRond = (text: string): text is Rond => ROND.test(text);

/** The rond de jambe a Lower body value asks for; null for any other value. */
export function rondOf(
    value: string | null,
    settings: Readonly<Record<string, unknown>> = {},
): Rond | null {
    if (value !== "builtin:posture.rondDeJambe") return null;
    const way = settings.way === "inward" ? "In" : "Out";
    const height = settings.height === "air" ? "Air" : "Ground";
    return `rond${way}${height}${settings.foot === "right" ? "r" : "l"}`;
}

/** The legs as the standing clip has them (`postureClip.test.ts` checks it against the rig). */
export const LEGS = {
    /** The pelvis, which the body tips about. */
    pelvis: [0, 0.91, 0.008] as Vec3,
    /** The left hip joint from the pelvis; the right is its mirror. */
    hip: [0.094, 0.028, -0.008] as Vec3,
    /** The left ankle, and the way from it to the ball of the foot, turned out 45 degrees. */
    ankle: [0.044, 0.094, 0.024] as Vec3,
    ball: [0.0828, -0.0575, 0.0797] as Vec3,
    /** Hip to ankle, the knee straight, and the most of it a leg uses. */
    reach: 0.846,
} as const;

const DEG = Math.PI / 180;
const TURNED_OUT = 45 * DEG;

/** Where a foot is. */
export interface FootPose {
    /** The ankle over the ground, were the foot flat. */
    x: number;
    z: number;
    /** Which way the toes point, radians from straight ahead, + to the performer's left. */
    yaw: number;
    /** How far the heel is up about the ball of the foot, radians. */
    heel: number;
    /** How far the whole foot is off the ground. */
    lift: number;
    /** How much the toes point on from the foot, 0 (flat on the ground) to 1. */
    point: number;
    /**
     * How far the whole foot tips with a leg that is out, as a body leans
     * (`BodyPose.lean`): a pointed foot goes on down the line of the shin
     * whichever way the leg goes, and never breaks to a side at the ankle.
     */
    tilt: readonly [left: number, ahead: number];
}

/** A body on its legs. */
export interface BodyPose {
    /** How far the pelvis is from where it stands. */
    hips: Vec3;
    /** How far the whole body above the legs leans to the performer's left and ahead, radians. */
    lean: readonly [left: number, ahead: number];
    left: FootPose;
    right: FootPose;
}

const sideSign = (side: Side) => (side === "left" ? 1 : -1);
const otherOf = (side: Side): Side => (side === "left" ? "right" : "left");
const standingFoot = (side: Side): FootPose => ({
    x: sideSign(side) * LEGS.ankle[0],
    z: LEGS.ankle[2],
    yaw: sideSign(side) * TURNED_OUT,
    heel: 0,
    lift: 0,
    point: 0,
    tilt: [0, 0],
});

/** The axis (unit) and angle that lean the body `lean`. */
export function leanTurn([left, ahead]: BodyPose["lean"]): {
    axis: Vec3;
    angle: number;
} {
    const angle = Math.hypot(left, ahead);
    if (angle < 1e-9) return { axis: [1, 0, 0], angle: 0 };
    return { axis: [ahead / angle, 0, -left / angle], angle };
}

/** `v` leaned by `lean`, or stood up again from it. */
function leaned(v: Vec3, lean: BodyPose["lean"], back = false): Vec3 {
    const { axis, angle } = leanTurn(lean);
    if (angle === 0) return v;
    const c = Math.cos(angle);
    const s = back ? -Math.sin(angle) : Math.sin(angle);
    const [a, , b] = axis;
    const on = (a * v[0] + b * v[2]) * (1 - c);
    return [
        v[0] * c - b * v[1] * s + a * on,
        v[1] * c + (b * v[0] - a * v[2]) * s,
        v[2] * c + a * v[1] * s + b * on,
    ];
}

/** Where `pose` puts a hip joint. */
export function hipOf(pose: BodyPose, side: Side): Vec3 {
    const [x, y, z] = LEGS.hip;
    const from = leaned([sideSign(side) * x, y, z], pose.lean);
    return [0, 1, 2].map(
        (a) => LEGS.pelvis[a] + pose.hips[a] + from[a],
    ) as Vec3;
}

/** `v` of a foot at `f` in the performer's space, from the foot's own: +X out to its side, +Z the way its toes point, flat on the ground; `pitch` is how far it is up on its ball. */
function ofFoot(f: FootPose, side: Side, v: Vec3, pitch = f.heel): Vec3 {
    const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
    const out = sideSign(side) * v[0];
    const on = v[2] * c + v[1] * s;
    const [sin, cos] = [Math.sin(f.yaw), Math.cos(f.yaw)];
    return leaned(
        [out * cos + on * sin, v[1] * c - v[2] * s, on * cos - out * sin],
        f.tilt,
    );
}

/** From the ankle to the ball, in the foot's own space: it lies a hair to the outside. */
const TO_BALL: Vec3 = [
    LEGS.ball[0] * Math.cos(TURNED_OUT) - LEGS.ball[2] * Math.sin(TURNED_OUT),
    LEGS.ball[1],
    LEGS.ball[0] * Math.sin(TURNED_OUT) + LEGS.ball[2] * Math.cos(TURNED_OUT),
];

/** The ankle of a foot at `f`, and the ball of it. */
export function footPoints(
    f: FootPose,
    side: Side,
): { ankle: Vec3; ball: Vec3 } {
    const flat = ofFoot({ ...f, tilt: [0, 0] }, side, TO_BALL, 0);
    const ball: Vec3 = [
        f.x + flat[0],
        LEGS.ankle[1] + flat[1] + f.lift,
        f.z + flat[2],
    ];
    // back up from the ball to the ankle, the heel lifted
    const down = ofFoot(f, side, TO_BALL);
    return {
        ball,
        ankle: [ball[0] - down[0], ball[1] - down[1], ball[2] - down[2]],
    };
}

/** How far the hips drop: a demi-plié with the heels down, a grand one, a lunge, and a kneel with a knee on the ground. */
export const PLIE_DEPTH = 0.15;
export const GRAND_DEPTH = 0.4;
export const LUNGE_DEPTH = 0.2;
export const KNEEL_DEPTH = 0.448;
/** How far a bar lunge leans, radians: the head, the back and the straight leg in one line to the ground. */
export const BAR_LEAN = 38 * DEG;
/** How far out from the dot a lunge steps, to the ankle. */
const LUNGE_STEP = 0.9;
/** The farthest round from straight ahead a kneel's front foot goes, degrees; past it the performer turns, with Facing. */
export const KNEEL_ROUND = 100;
/** How much further a toss's give takes each down, and the push out of it up. */
const GIVE: Record<"plie" | "lunge", readonly [down: number, up: number]> = {
    plie: [0.04, 0.07],
    lunge: [0.035, 0.05],
};
/** A leg this much short of straight reads as straight and never locks. */
const STRAIGHT = LEGS.reach * 0.999;

const standing = (): BodyPose => ({
    hips: [0, 0, 0],
    lean: [0, 0],
    left: standingFoot("left"),
    right: standingFoot("right"),
});

/** Down or up by `give` (-1 to 1). */
const given = (of: "plie" | "lunge", give: number) =>
    give * GIVE[of][give > 0 ? 0 : 1];

/** How far a hip turns out in the dance positions. */
const DANCE_TURNOUT = 62 * DEG;
/** How far out each ankle is in second position. */
const SECOND = 0.41;
/** How much lower the hips are in second with the legs straight, for a demi-plié to bend as far there. */
const SECOND_DROP =
    STRAIGHT - Math.sqrt(STRAIGHT ** 2 - (SECOND - LEGS.hip[0]) ** 2);
/** From the ankle back to the back of the heel. */
const HEEL = 0.05;

/** The feet in dance position `n`, `front` ahead where one is. */
function danceFeet(n: number, front: Side): Pick<BodyPose, Side> {
    const place = (side: Side, x: number, z: number, yaw = DANCE_TURNOUT) => ({
        ...standingFoot(side),
        x: sideSign(side) * x,
        z,
        yaw: sideSign(side) * yaw,
    });
    const both = (x: number, z: number, yaw?: number) => ({
        left: place("left", x, z, yaw),
        right: place("right", x, z, yaw),
    });
    // one ahead of the other: `x` is how far each ankle is out to its own side, `z` how far ahead or back
    const fronted = (x: number, z: number) => {
        const feet = both(x, 0);
        feet[front].z = LEGS.ankle[2] + z;
        feet[otherOf(front)].z = LEGS.ankle[2] - z;
        return feet;
    };
    switch (n) {
        case 1:
            // heels together, where they were
            return both(
                LEGS.ankle[0] +
                    HEEL * (Math.sin(DANCE_TURNOUT) - Math.sin(TURNED_OUT)),
                LEGS.ankle[2] +
                    HEEL * (Math.cos(DANCE_TURNOUT) - Math.cos(TURNED_OUT)),
            );
        case 2:
            // wide enough that a deep plié's knees are over the toes and not past them
            return both(SECOND, LEGS.ankle[2]);
        case 3:
            // the front heel at the back foot's arch
            return fronted(0, 0.068);
        case 4:
            // a foot's length between them
            return fronted(-0.01, 0.17);
        case 5:
            // the front heel at the back foot's toes
            return fronted(-0.05, 0.068);
        case 6:
            // side by side, straight ahead
            return both(0.055, LEGS.ankle[2], 3 * DEG);
        default:
            return both(LEGS.ankle[0], LEGS.ankle[2], TURNED_OUT);
    }
}

/** A dance position, the hips `drop` lower; the heels come up in a grand plié, but not in second. */
function dance(n: number, front: Side, drop: number, grand: boolean): BodyPose {
    const pose: BodyPose = { ...standing(), ...danceFeet(n, front) };
    // over the middle of the feet
    const mid = (pose.left.z + pose.right.z) / 2 - LEGS.ankle[2];
    pose.hips = [0, -drop, mid];
    if (grand && n !== 2) pose.left.heel = pose.right.heel = 38 * DEG;
    return within(pose);
}

/** How far round toward its own side from straight ahead `direction` is, degrees, -180 to 180. */
function roundOf(direction: number, side: Side): number {
    const round = direction > 180 ? direction - 360 : direction;
    // straight back is as far round to either side
    return round === 180 ? 180 : round * sideSign(side);
}

/** Which way the toes of a foot point, stepped `round` degrees to its own side: turned out everywhere, further the further round it goes, and less for a foot that crosses in front. */
function steppedYaw(round: number, side: Side): number {
    const turned =
        round < 0
            ? Math.max(45 + 0.3 * round, 20)
            : 45 + (20 * Math.min(round, 90)) / 90;
    return sideSign(side) * turned * DEG;
}

/** A lunge toward `direction` onto `side`: that knee bent over its toes, the other leg straight from where it stood, the body leaning `lean` that way. */
function lunge(
    direction: number,
    side: Side,
    lean: number,
    give: number,
): BodyPose {
    const way = [Math.sin(direction * DEG), Math.cos(direction * DEG)] as const;
    const other = otherOf(side);
    const pose = standing();
    pose.lean = [lean * way[0], lean * way[1]];
    const round = roundOf(direction, side);
    pose[side] = {
        ...standingFoot(side),
        // straight ahead or back, as wide as the hips
        x: way[0] * LUNGE_STEP + sideSign(side) * 0.05 * Math.abs(way[1]),
        z: way[1] * LUNGE_STEP + LEGS.ankle[2],
        yaw: steppedYaw(round, side),
    };
    // the straight leg stands on its ankle: how low the hip is says how far out it is
    const ankle = footPoints(pose[other], other).ankle;
    const hip = hipOf(pose, other);
    const down = given("lunge", give);
    const rise =
        lean > 0
            ? STRAIGHT * Math.cos(lean) - down
            : hip[1] - ankle[1] - LUNGE_DEPTH - down;
    const out = Math.sqrt(STRAIGHT ** 2 - rise ** 2);
    pose.hips = [
        ankle[0] + out * way[0] - hip[0],
        ankle[1] + rise - hip[1],
        ankle[2] + out * way[1] - hip[2],
    ];
    return within(pose);
}

/** How far the hip is behind the front ankle in a kneel, and in front of the back one. */
const KNEEL_FRONT = 0.354;
const KNEEL_BACK = 0.505;

/** A kneel with `side`'s foot flat in front, where it stood, toward `direction`, and the other knee down under its hip, the toes tucked. */
function kneel(direction: number, side: Side): BodyPose {
    const s = sideSign(side);
    const other = otherOf(side);
    const round = Math.min(
        Math.max(roundOf(direction, side), -20),
        KNEEL_ROUND,
    );
    const way = [s * Math.sin(round * DEG), Math.cos(round * DEG)] as const;
    const pose = standing();
    const wide = LEGS.ankle[0] - LEGS.hip[0];
    pose.hips = [
        -KNEEL_FRONT * way[0] + s * wide * Math.abs(way[0]),
        -KNEEL_DEPTH,
        -KNEEL_FRONT * way[1] + LEGS.ankle[2],
    ];
    pose[side].yaw = s * (15 + 50 * Math.max(way[0] * s, 0)) * DEG;
    // the knee on the ground turns in only a little, so its shin goes back
    const turned = s * Math.min(Math.max(round, 0) * 0.3, 25) * DEG;
    const hip = hipOf(pose, other);
    pose[other] = {
        ...standingFoot(other),
        x: hip[0] - KNEEL_BACK * Math.sin(turned) - s * -0.004,
        z: hip[2] - KNEEL_BACK * Math.cos(turned),
        yaw: turned,
        heel: 55 * DEG,
    };
    return pose;
}

/** Posture `p`, a toss's give (-1 to 1) working it deeper or up out of it. A kneel and a grand plié have nowhere to give. */
export function poseOf(p: Posture, give = 0): BodyPose {
    const shape = shapeOf(p);
    if (!shape) return standing();
    const { kind, n, foot } = shape;
    switch (kind) {
        case "pos":
            return dance(n, foot, Math.max(given("plie", give), 0), false);
        case "demi":
            return dance(
                n,
                foot,
                PLIE_DEPTH + given("plie", give) + (n === 2 ? SECOND_DROP : 0),
                false,
            );
        case "grand":
            return dance(n, foot, GRAND_DEPTH, true);
        case "lunge":
            return lunge(n, foot, 0, give);
        case "bar":
            return lunge(n, foot, BAR_LEAN, give);
        case "kneel":
            return kneel(n, foot);
    }
}

const smooth = (x: number) => {
    const u = Math.min(Math.max(x, 0), 1);
    return u * u * (3 - 2 * u);
};
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

/** How high a stepping foot is carried, m, and how far its heel leads it off, radians. */
const STEP_LIFT = 0.06;
const STEP_HEEL = 0.45;

const steps = (a: FootPose, b: FootPose) =>
    Math.hypot(a.x - b.x, a.z - b.z) > 0.05;

/** A foot `u` of the way from `a` to `b`: carried over the ground when it steps, turned on its heel when it doesn't. */
function footBetween(
    a: FootPose,
    b: FootPose,
    u: number,
    part: readonly [number, number],
): FootPose {
    const goes = steps(a, b);
    // a foot going all the way across takes the whole change, the hips over it
    const across = Math.hypot(a.x - b.x, a.z - b.z) > 1.1 * LUNGE_STEP;
    const [from, to] = across && part === ONE_STEP ? [0, 1] : part;
    const w = goes ? smooth((u - from) / (to - from)) : smooth(u);
    // (a short step is a low one)
    const far = Math.min(Math.hypot(a.x - b.x, a.z - b.z) / 0.3, 1);
    const up = goes ? Math.sin(Math.PI * w) * (0.5 + 0.5 * far) : 0;
    return {
        x: mix(a.x, b.x, w),
        z: mix(a.z, b.z, w),
        yaw: mix(a.yaw, b.yaw, w),
        // the toes tuck, and come untucked, as the weight goes down onto them and off
        heel: mix(a.heel, b.heel, smooth(w)) + STEP_HEEL * up,
        lift: mix(a.lift, b.lift, w) + STEP_LIFT * up,
        point: mix(a.point, b.point, w),
        tilt: [mix(a.tilt[0], b.tilt[0], w), mix(a.tilt[1], b.tilt[1], w)],
    };
}

/** The part of a change its one step takes, and the two parts of one that takes two, one foot at a time. */
const ONE_STEP = [0.04, 0.74] as const;
const TWO_STEPS = [
    [0, 0.5],
    [0.5, 1],
] as const;

/**
 * The body `u` (0 to 1) of the way from posture `a` to `b`. The feet step,
 * one at a time, a foot coming home before the other goes out; the hips go
 * along evenly, and no lower or further than both legs reach.
 */
export function poseBetween(a: Posture, b: Posture, u: number): BodyPose {
    // the one way round, so coming back is going there backward
    if (!firstOf(a, b)) return poseBetween(b, a, 1 - u);
    if (u <= 0) return poseOf(a);
    if (u >= 1) return poseOf(b);
    const [p, q] = [poseOf(a), poseOf(b)];
    const w = smooth(u);
    const both = steps(p.left, q.left) && steps(p.right, q.right);
    // out of a lunge or a kneel the foot that is out comes home first
    const home = (f: FootPose, side: Side) =>
        Math.hypot(f.x - standingFoot(side).x, f.z - standingFoot(side).z);
    const leftFirst = home(p.left, "left") >= home(p.right, "right");
    const part = (first: boolean) =>
        both ? TWO_STEPS[first ? 0 : 1] : ONE_STEP;
    const pose: BodyPose = {
        hips: [0, 1, 2].map((i) => mix(p.hips[i], q.hips[i], w)) as Vec3,
        lean: [mix(p.lean[0], q.lean[0], w), mix(p.lean[1], q.lean[1], w)],
        left: footBetween(p.left, q.left, u, part(leftFirst)),
        right: footBetween(p.right, q.right, u, part(!leftFirst)),
    };
    // over both feet in the middle of two steps
    if (both)
        pose.hips[1] +=
            0.5 * Math.min(-p.hips[1], -q.hips[1]) * (4 * w * (1 - w));
    return within(pose);
}

/** `pose` with its hips low enough for both feet to be where they are. */
function within(pose: BodyPose): BodyPose {
    let over = 0;
    for (const side of ["left", "right"] as const) {
        const hip = hipOf(pose, side);
        const { ankle } = footPoints(pose[side], side);
        const flat = Math.hypot(hip[0] - ankle[0], hip[2] - ankle[2]);
        const most = Math.sqrt(Math.max(STRAIGHT ** 2 - flat ** 2, 0));
        over = Math.max(over, hip[1] - ankle[1] - most);
    }
    pose.hips[1] -= over;
    return pose;
}

/** A rond de jambe: the share of it the foot takes going out from the other, and coming in again. */
const ROND_OUT = 0.23;
/** How far out the working foot goes in the air, from under its hip, m; on the ground, as far as its toes reach. */
const ROND_AIR = 0.57;
/** How late the foot points on its way out: with its toes on the ground most of the way, and leaving it. */
const ROND_POINTS = { Ground: 7, Air: 2 } as const;
/** The most a foot points, radians: its top goes on in the line of the shin. */
const POINTED = 70 * DEG;
/** How far the hips go over the standing leg, m. */
const ROND_OVER = 0.045;
/** Where the shoe can touch the ground, from the ankle, in the foot's own space (`ofFoot`): the sole, round the toes and their tips. */
const SHOE: readonly Vec3[] = [
    [0, -0.093, 0.039],
    [0.034, -0.083, 0.06],
    [-0.04, -0.081, 0.119],
    [0.01, -0.091, 0.13],
    [0.041, -0.065, 0.148],
    [-0.047, -0.055, 0.145],
    [-0.019, -0.084, 0.16],
    [-0.026, -0.058, 0.193],
    [0.003, -0.066, 0.204],
    [0.02, -0.046, 0.199],
    [-0.014, -0.034, 0.201],
];

/** The largest number up to `most` that `fits`, everything under it fitting too. */
function largest(most: number, fits: (x: number) => boolean): number {
    if (fits(most)) return most;
    let least = 0;
    for (let i = 0; i < 14; i++) {
        const mid = (least + most) / 2;
        if (fits(mid)) least = mid;
        else most = mid;
    }
    return least;
}

/** How high the ankle of a foot at `f` is with the lowest of its shoe on the ground. */
const overGround = (f: FootPose, side: Side) =>
    -Math.min(...SHOE.map((v) => ofFoot(f, side, v)[1]));

/**
 * The body `u` (0 to 1) of the way through `rond`, from standing to standing:
 * the foot brushes out in front and points, goes round through the side to
 * the back and brushes home again, the leg straight all the way, or the
 * other way round.
 */
export function poseThrough(rond: Rond, u: number): BodyPose {
    const [, way, height, leg] = ROND.exec(rond)!;
    if (u <= 0 || u >= 1) return standing();
    // the other way round is the same, backward
    const v = way === "Out" ? u : 1 - u;
    const side: Side = leg === "l" ? "left" : "right";
    const s = sideSign(side);
    const out = smooth(Math.min(v, 1 - v) / ROND_OUT);
    const round = smooth((v - ROND_OUT) / (1 - 2 * ROND_OUT)) * 170 * DEG;
    const pose = standing();
    pose.hips = [-s * ROND_OVER * out, 0, 0];
    within(pose);
    const hip = hipOf(pose, side);
    const home = standingFoot(side);
    // the leg straight: how far out the ankle is from the hip says how high
    const upAt = (flat: number) =>
        hip[1] - Math.sqrt(Math.max(STRAIGHT ** 2 - flat ** 2, 0));
    // turned out all the way round, and the more it points the more it is in the leg's own line
    const pointing = (heel: number, dx: number, dz: number): FootPose => {
        const flat = Math.hypot(dx, dz);
        const off = Math.atan2(flat, hip[1] - upAt(flat)) / (flat || 1);
        const lined = (-off * heel) / POINTED;
        return {
            ...home,
            x: 0,
            z: 0,
            yaw: mix(home.yaw, s * DANCE_TURNOUT, out),
            heel,
            point: 1,
            tilt: [dx * lined, dz * lined],
        };
    };
    const toward = [s * Math.sin(round), Math.cos(round)] as const;
    // as far out as a foot pointed all the way, or nearly, still has its toes on the ground
    const touches = (r: number) =>
        [0.5, 0.6, 0.7, 0.8, 0.9, 1].some(
            (part) =>
                upAt(r) <
                overGround(
                    pointing(POINTED * part, r * toward[0], r * toward[1]),
                    side,
                ),
        );
    const far = height === "Air" ? ROND_AIR : largest(ROND_AIR, touches);
    const x = mix(home.x, hip[0] + far * toward[0], out);
    const z = mix(home.z, hip[2] + far * toward[1], out);
    const [dx, dz] = [x - hip[0], z - hip[2]];
    const up = upAt(Math.hypot(dx, dz));
    // the heel comes up evenly as the foot brushes out, the toes staying about on the ground
    const heel = POINTED * out ** ROND_POINTS[height as "Ground" | "Air"];
    const foot = pointing(heel, dx, dz);
    const { ankle } = footPoints(foot, side);
    pose[side] = {
        ...foot,
        x: x - ankle[0],
        z: z - ankle[2],
        lift: Math.max(up, overGround(foot, side)) - ankle[1],
    };
    return within(pose);
}

/** Where `pose` puts a point of the body above the legs that is at `at` standing. */
export function carriedBy(pose: BodyPose, at: Vec3): Vec3 {
    const from = leaned(
        [0, 1, 2].map((a) => at[a] - LEGS.pelvis[a]) as Vec3,
        pose.lean,
    );
    return [0, 1, 2].map(
        (a) => LEGS.pelvis[a] + pose.hips[a] + from[a],
    ) as Vec3;
}

/** The point at `at` in `pose`, as it is in the standing body: {@link carriedBy} undone. */
export function standingPoint(pose: BodyPose, at: Vec3): Vec3 {
    const from = leaned(
        [0, 1, 2].map((a) => at[a] - LEGS.pelvis[a] - pose.hips[a]) as Vec3,
        pose.lean,
        true,
    );
    return [0, 1, 2].map((a) => LEGS.pelvis[a] + from[a]) as Vec3;
}
