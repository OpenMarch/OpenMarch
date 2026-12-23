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
import {
    PALM,
    SHOULDER,
    clamped,
    eased,
    holdOfPose,
    palmOf,
    poseOfKey,
} from "./pose";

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

/** Keys a count of a figure is played with: enough that the piece cuts no corner worth seeing. */
const KEYS_PER_COUNT = 16;

/** Where a figure has its flags at a moment. */
interface FigurePose {
    /** The right flag's angle on the wheel, and in a pair the left's, each seen from its own side (0 out, 180 across the front). One's going up as the other's goes down is both turning the same way to the audience. */
    right: number;
    left: number;
    /** How far the right flag of the two is the one that leads, 0 to 1. */
    rightLeads: number;
}
/** A figure over a whole run of `loops` loops: where it is at each count of it. */
type Figure = (pair: boolean, loops: number) => (count: number) => FigurePose;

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

/**
 * A swing's momentum. Its speed goes as a pendulum's does, quickest through
 * the bottom and slowest over the top: the square of it `GRAVITY` more than
 * its middle at the bottom and as much less at the top. By eye from footage:
 * a circle floats out and up, falls over and whips through the bottom.
 */
const GRAVITY = 0.5;
/** Counts a turn takes to gather from rest, and to come to rest. */
const GATHERS = 0.9;
const SLOWS = 0.8;
/** A turn winds up first: how far it goes back the other way, degrees, and over how many counts. */
const WINDS_UP = 12;
const WIND_UP = 0.8;
/** The steps a turn is worked out in, a count. */
const STEPS = 64;

/**
 * A turn of `degrees` (its sign the way round) from rest to rest over
 * `counts`: how far round it is at each count. `heft` is the angle its
 * weight is at when it starts, seen as the wheel is, and `weight` how much
 * it feels it (a pair's two flags are a quarter turn apart, so together
 * they hang and float less than one).
 */
function swungTurn(
    degrees: number,
    counts: number,
    heft: number,
    weight: number,
): (count: number) => number {
    const n = Math.round(counts * STEPS);
    const total = Math.abs(degrees);
    const way = Math.sign(degrees);
    const short = Math.min(1, counts / (GATHERS + SLOWS));
    const turned = (speed: number): number[] => {
        const at = [0];
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / STEPS;
            const drive =
                eased(t / (GATHERS * short)) *
                eased((counts - t) / (SLOWS * short));
            const high = Math.sin((heft + way * at[i]) * DEG);
            const pace = Math.sqrt(1 - GRAVITY * weight * high);
            at.push(at[i] + (speed * drive * pace) / STEPS);
        }
        return at;
    };
    // the speed that gets it there on the count
    let [slow, fast] = [0, (8 * total) / counts];
    for (let k = 0; k < 40; k++) {
        const speed = (slow + fast) / 2;
        if (turned(speed)[n] < total) slow = speed;
        else fast = speed;
    }
    const at = turned(fast);
    const scale = total / at[n];
    return (count) => {
        const x = clamped(count / counts) * n;
        const i = Math.min(Math.floor(x), n - 1);
        const round = scale * (at[i] + (x - i) * (at[i + 1] - at[i]));
        const back = Math.sin(Math.PI * clamped(count / WIND_UP)) ** 2;
        return way * (round - WINDS_UP * back);
    };
}

/** Loops from which a turn is a steady one: it gathers over the first two and slows over the last two, and goes round the same way each time between. */
const STEADY_FROM = 5;

/**
 * A turn of `loops` whole circles, `loop` counts each, from rest to rest,
 * `STEADY_FROM` or more: however many there are, each circle but the first
 * two and the last two is the same, so one that keeps on until the next cue
 * can repeat it (`rowBehind`). The first two and the last two make up the
 * counts they lose from rest and to it by turning a little faster.
 */
function steadyTurn(
    way: number,
    loops: number,
    loop: number,
    heft: number,
    weight: number,
): (count: number) => number {
    const [ends, n] = [2 * loop, 2 * loop * STEPS];
    /** Where a turn starting at the heft is at each step of `steps`, at `speed(t)` before its weight. */
    const turned = (steps: number, speed: (t: number) => number): number[] => {
        const at = [0];
        for (let i = 0; i < steps; i++) {
            const high = Math.sin((heft + way * at[i]) * DEG);
            const pace = Math.sqrt(1 - GRAVITY * weight * high);
            at.push(at[i] + (speed((i + 0.5) / STEPS) * pace) / STEPS);
        }
        return at;
    };
    /** `turned` at the size of speed that takes it `total` degrees round. */
    const solved = (
        steps: number,
        total: number,
        speed: (size: number, t: number) => number,
    ) => {
        let [low, high] = [0, (8 * total * STEPS) / steps];
        for (let k = 0; k < 40; k++) {
            const mid = (low + high) / 2;
            if (turned(steps, (t) => speed(mid, t))[steps] < total) low = mid;
            else high = mid;
        }
        const at = turned(steps, (t) => speed(high, t));
        return { size: high, at: at.map((x) => (x * total) / at[steps]) };
    };
    const steady = solved(loop * STEPS, 360, (size) => size);
    const swell = (t: number) => Math.sin((Math.PI * t) / ends) ** 2;
    const first = solved(
        n,
        720,
        (size, t) => eased(t / GATHERS) * (steady.size + size * swell(t)),
    );
    const last = solved(
        n,
        720,
        (size, t) =>
            eased((ends - t) / SLOWS) * (steady.size + size * swell(t)),
    );
    const read = (at: readonly number[], count: number) => {
        const x = Math.min(Math.max(count * STEPS, 0), at.length - 1);
        const i = Math.min(Math.floor(x), at.length - 2);
        return at[i] + (x - i) * (at[i + 1] - at[i]);
    };
    const stops = (loops - 2) * loop;
    return (count) => {
        if (count < ends) {
            const back = Math.sin(Math.PI * clamped(count / WIND_UP)) ** 2;
            return way * (read(first.at, count) - WINDS_UP * back);
        }
        if (count >= stops)
            return way * (360 * (loops - 2) + read(last.at, count - stops));
        const round = Math.floor(count / loop + 1e-9);
        return way * (360 * round + read(steady.at, count - round * loop));
    };
}

/** A swing from side to side through the ends given, one each count: a pendulum, still at each end and quickest between them. */
const swungBetween =
    (ends: readonly number[]) =>
    (count: number): number => {
        const i = Math.min(Math.max(Math.floor(count), 0), ends.length - 2);
        const u = clamped(count - i);
        return (
            ends[i] +
            ((ends[i + 1] - ends[i]) * (1 - Math.cos(Math.PI * u))) / 2
        );
    };

/** Counts a silk takes to come round to the side it trails on, and flat to the audience. */
const SILK_COMES_ROUND = 0.5;

/** A spin that plays `at`, a loop of `loop` counts. */
function figure(
    id: string,
    family: GuardFamilyId,
    loop: number,
    at: Figure,
    entersFor: GuardMove["entersFor"],
): GuardMove {
    const pair = family === "doubleSwingFlag";
    const runs = new Map<number, readonly MoveKey[]>();
    const run = (loops: number): readonly MoveKey[] => {
        const made = runs.get(loops);
        if (made) return made;
        const where = at(pair, loops);
        const keys = Array.from(
            { length: loops * loop * KEYS_PER_COUNT + 1 },
            (_, i) => {
                const count = i / KEYS_PER_COUNT;
                const { right, left, rightLeads } = where(count);
                return pair
                    ? swingKey(
                          count,
                          parted(right, rightLeads),
                          leftOn(parted(left, 1 - rightLeads)),
                      )
                    : swingKey(count, wheelAt(right), armKey(FREE_LEFT));
            },
        );
        runs.set(loops, keys);
        return keys;
    };
    return {
        id,
        family,
        kind: "spin",
        lead: 0,
        loop,
        plane: "toaster",
        silkInPlane: SILK_COMES_ROUND,
        keys: run(1),
        run,
        entersFor,
    };
}

/**
 * The other positions are far from down 45, where every figure starts from
 * rest: half a count into it and out of it, where the quarter-count blend
 * would snap the pole there and stop it dead.
 */
const FROM_REST: GuardMove["entersFor"] = {
    "swing.up45": 0.5,
    "swing.side": 0.5,
    "swing.high": 0.5,
};

/** Where a flag's weight is as it starts, and a pair's: straight down between the two, and the share of one flag's. */
const HEFT = { one: DOWN45, pair: -90, share: Math.SQRT1_2 };
/** A turn out of down 45: one flag's, or a pair's V as one. */
const turnOf = (pair: boolean, degrees: number, counts: number, from = 0) =>
    swungTurn(
        degrees,
        counts,
        (pair ? HEFT.pair : HEFT.one) + from,
        pair ? HEFT.share : 1,
    );
/** `loops` whole circles out of down 45, two counts each: one flag's, or a pair's V as one. */
const circlesOf = (pair: boolean, way: 1 | -1, loops: number) =>
    loops < STEADY_FROM
        ? turnOf(pair, way * 360 * loops, 2 * loops)
        : steadyTurn(
              way,
              loops,
              2,
              pair ? HEFT.pair : HEFT.one,
              pair ? HEFT.share : 1,
          );
/** Both flags `turned` degrees round from the V: a quarter turn apart all the way. */
const vAt = (turned: number, rightLeads: number): FigurePose => ({
    right: DOWN45 + turned,
    left: DOWN45 - turned,
    rightLeads,
});

/**
 * The low sweep's ends, degrees: past down 45 on the far side and a little
 * past it on the way back, as a swing carries on up. And the lift a pair's
 * left flag has while it waits for the right one to come over.
 */
const SWEEPS = { far: -145, near: -36, waits: -30 };

/**
 * The figures. A circle's pair works the same way round, one flag a quarter
 * turn behind the other, out of the V both wait in at down 45: the V turns
 * as one, so neither flag has to change into a figure or out of it. Each
 * silk trails back over the flag that follows. (Half a turn apart, both
 * forearms crossed the chest at once and both silks hung in front of the
 * performer; owner, 2026-12-21.) Each gathers from rest, falls and floats
 * with its weight, and slows to a stop (owner, 2026-12-22: the momentum
 * looked wrong when they turned at one speed).
 */
const FIGURES: Readonly<
    Record<
        string,
        { loop: number; figure: Figure; entersFor: GuardMove["entersFor"] }
    >
> = {
    /** Out, up, over the head, in across the front and down. */
    "swing.circle": {
        loop: 2,
        figure: (pair, loops) => {
            const turned = circlesOf(pair, 1, loops);
            return (count) => vAt(turned(count), 1);
        },
        entersFor: FROM_REST,
    },
    /** The same wheel the other way: down and in across the front first. */
    "swing.reverseCircle": {
        loop: 2,
        figure: (pair, loops) => {
            const turned = circlesOf(pair, -1, loops);
            return (count) => vAt(turned(count), 0);
        },
        entersFor: FROM_REST,
    },
    /**
     * A pendulum: from down 45 through the bottom, up on the other side and
     * back, a count each way. A pair's two swing the same way, side by side:
     * the right goes over on the first count while the left waits, they swing
     * together from then on, and on the last count the right comes back alone
     * and opens the V again.
     */
    "swing.lowSweep": {
        loop: 2,
        figure: (_, loops) => {
            const { far, near, waits } = SWEEPS;
            const n = 2 * loops;
            const right = Array.from({ length: n + 1 }, (_, i) =>
                i === 0 || i === n ? DOWN45 : i % 2 ? far : near,
            );
            const left = right.map((_, i) =>
                i === 0 || i === n
                    ? DOWN45
                    : i % 2 === 0
                      ? far
                      : i === 1 || i === n - 1
                        ? waits
                        : near,
            );
            const [r, l] = [swungBetween(right), swungBetween(left)];
            return (count) => ({
                right: r(count),
                left: l(count),
                rightLeads: 1,
            });
        },
        entersFor: { ...FROM_REST, "swing.high": 0.75 },
    },
    /** From down 45 up and over the head to down 45 on the other side, and back over, two counts each way. A pair's V goes over with it, and back. */
    "swing.overTop": {
        loop: 4,
        figure: (pair) => {
            const over = turnOf(pair, 270, 2);
            const back = turnOf(pair, -270, 2, 270);
            return (count) => {
                const x = count % 4;
                // they trade as the two turn back, the left's hand up and out
                const leads =
                    1 - eased((x - 1.4) / 1.2) + eased((x - 3.8) / 0.2);
                return vAt(x < 2 ? over(x) : 270 + back(x - 2), leads);
            };
        },
        entersFor: FROM_REST,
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
        lead: 1.5,
        // it gathers, and lets go no faster than the slowest toss turns in the
        // air: the drive (`DRIVE` in sample.ts) speeds it up to a bigger one
        keys: [
            key(-1.2, -68),
            key(-1, -54),
            key(-0.75, -31),
            key(-0.5, -4),
            key(-0.25, 22),
            key(0, 45),
        ],
        ends: "swing.down45",
        air: {
            turns: "setting",
            turnSign: 1,
            plane: "toaster",
            balance: TOSS_BALANCE,
            peaks: TOSS_PEAKS,
            drive: "right",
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
        ...Object.entries(FIGURES).map(([id, f]) =>
            figure(id, family, f.loop, f.figure, f.entersFor),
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
