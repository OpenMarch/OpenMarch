/**
 * How a flag's silk moves (props-spec.md section 7): how it lies at a
 * moment, worked out from where its pole has been over the last 2 to 3
 * seconds. Nothing is kept from one drawn frame to the next, so a count
 * gives the same silk played, scrubbed, jumped to or exported.
 *
 * The cloth is a few strips down the hoist, each a few segments out to the
 * fly. A segment's direction is on a spring that swings: it is pulled toward
 * where its weight, the air and the sleeve would lay it, and toward the
 * segment before it, so a change starts at the sleeve and runs out to the
 * fly, and the cloth carries on past a stop and swings back. The springs are
 * replayed over the window every time, in fixed steps of show time, rather
 * than summed: only a replay can stop the cloth at the performer's body, at
 * the moment it got there, and let the rest of it go on around.
 *
 * The steps fall on fixed moments of the show, and so do the window's
 * starts, a second apart: a frame is a blend of the replays from two
 * starts, each with one short step of its own. Played through, each replay
 * goes on from the step before; jumped to, it is made again from its start.
 * Both come to the same numbers, so what is kept is a cache of a pure function.
 *
 * Space: the performer's own, in meters, but turned the way the field is,
 * so a performer who turns carries the pole through still air. Pure: no
 * three.js.
 */
import {
    carryBack,
    SILK_CARRY_FLOATS,
    silkCarry,
    silkCarryAt,
    turnWith,
    standUp,
    type SilkCarry,
} from "./silkCarry";
import { SILK_BODY } from "./silkSheet";

/** How a silk moves. First takes, tuned by eye against real guard work, not measured cloth. */
export const SILK_SPRINGS = {
    /** The replay's step, s, and how many at least a whole replay takes: 2 s, longer than a swing lasts. */
    step: 0.025,
    steps: 80,
    /** How many steps a replay's start stays put: the replays of two starts, that far apart, are blended over them. */
    stay: 40,
    /** m/s². */
    gravity: 9.81,
    /**
     * Each segment's spring, the sleeve's first and the fly's last: how
     * fast all its pulls at once would swing it, rad/s, and how fast its
     * swing dies, per second.
     */
    rate: [64, 39, 23.4, 13.3, 6.4],
    fade: [20, 18.3, 16.9, 15.2, 12.7],
    /**
     * The air takes more out of a fast swing: besides `fade`, its speed dies
     * at its own square over this, per second (rad²/s). A slow swing hardly
     * feels it; a snap is held back.
     */
    drag: 320,
    /** The speed at which the air on the cloth weighs half what the cloth does, m/s. */
    airSpeed: 1.25,
    /** The share of the performer's own travel the cloth feels: a walking performer's silk hangs, and leans. */
    travelAir: 0.25,
    /** How much of the pole's own acceleration the cloth feels: at 1 it would weigh nothing in a toss. */
    inertia: 0.21,
    /** The most of that, gravities. */
    inertiaMost: 2,
    /**
     * In a spin the cloth is flung out from the pole's middle, which it
     * turns about: `fling` of what that takes, and `trail` of it back along
     * its own way round, as the air holds it; `flingMost` the most it
     * counts for, gravities. At 120 a drop spin's fly feels 4 to 5.
     */
    fling: 1.2,
    trail: 0.8,
    flingMost: 2.5,
    /**
     * How much of the pole's turn a swing dies toward, not toward still: the
     * fly's spring alone turns about half as fast as a drop spin, and hung
     * back and down from it. And over how long the cloth gathers a spin, s;
     * it lets go of one as soon as the pole does.
     */
    carried: 0.93,
    gathers: 0.09,
    /**
     * A move whose silk stays in the plane its pole turns in
     * (`GuardMove.silkInPlane`) holds it flat there: how fast what leaves
     * that plane dies, per second, and from what turn of the pole it starts
     * to and does wholly, rad/s. Nothing made up pushes the cloth out of
     * the plane then.
     */
    flat: 22,
    flattens: [1, 3],
    /**
     * A silk that opens out (`GuardMove.silkOpens`) does from a pole's turn of
     * `fast`, rad/s: the air by the cloth goes round with it, or the fly's
     * spring would hang so far back it lay folded over; and the cloth is
     * too taut to stay folded: how far
     * a fold opens for each radian the pole turns, and from what bend between two segments it starts
     * to and does wholly (the cosine of it).
     */
    fast: [4, 7],
    unfolds: 1.1,
    folded: [0.7, 0],
    /**
     * A tossed flag's silk is spread wide open, square to its pole, so the
     * whole print can be read: how fast it comes to that while no hand has the
     * pole, per second, and from what turn of the pole it starts to and does
     * wholly, rad/s.
     */
    opensWide: 20,
    opensWideAt: [0.3, 1.2],
    /** The part of the lean around a hand (`bend`) one spread that way keeps. */
    bendWide: 0.5,
    /** How much harder it is flung out then: 1 is twice as hard. */
    steady: 1,
    /**
     * A loose sleeve (`SilkSpec.loose`) rolls round its pole to the side the
     * cloth trails on, and the silk goes round after it as one sheet. It is
     * carried there by its own way: how far ahead of the pole's braking and
     * turning back it goes, s; from what speed of the pole it does and does
     * wholly, m/s; how fast it closes on that side, per second, and the
     * fastest it goes round, rad/s. And how much of the pole's own
     * acceleration such a silk feels, how firmly its sleeve sets its side, and
     * its own `yields`: it comes at the body faster.
     */
    rollsAhead: 0.14,
    rollsAt: [0.8, 2.4],
    rollsTo: 16,
    rollsMost: 12,
    /** How much its weight has to say, against its own side, where the pole is slow. */
    rollsDown: 1,
    looseInertia: 0.6,
    looseSide: 3,
    looseYields: 14,
    /** And its springs' `rate`: the pull of a swing on the cloth holds it straighter, so the fly comes round with the sleeve. */
    looseRate: [64, 54, 47, 41, 36],
    /**
     * In the air it bends around a hand reaching through that plane, on past it the
     * way the hand reaches: how far a segment leans out of the plane, and
     * from how near the hand it starts to and does wholly, m.
     */
    bend: 0.5,
    bends: [0.6, 0.3],
    /** How light the pulls on the cloth are when it goes slack, gravities: it then keeps the way it was going. */
    slack: 1.94,
    /** How near its pole's line a segment may lie (the sine of the angle between), the sleeve's first. */
    narrow: [0.5, 0.35, 0.25, 0.2, 0.2],
    /** How far each strip moves with the middle of the hoist rather than its own place on it. */
    together: 0.31,
    /** What the sleeve takes out of the pull along the pole, by segment: the cloth leaves it square. */
    square: [1, 0.99, 0.94, 0.86, 0.69],
    /** The pull out across the pole, by segment. */
    open: [2.31, 1.21, 0.86, 0.66, 0.59],
    /** The part of that toward the fly's own side of the pole, and away from the performer. */
    ownSide: 0.5,
    /** From which lean of the pole its own side no longer holds the cloth up, and from which not at all (the squared sine of it). */
    leans: [0.02, 0.4],
    away: 0.78,
    /**
     * Those pulls never hold the cloth up into the air the performer travels
     * through: at `ahead`, m/s, the travel takes half of what would, and
     * wholly above it, and adds a pull `back` along their way. But where the
     * pole sweeps, its sweep is the wind and the travel is little of it: its
     * speed counts `sweep` times the travel's (squared), over `calm` (a
     * step's own bob), m/s, and dies away in the air over `gust` seconds.
     */
    ahead: 0.12,
    back: 0.05,
    sweep: 10,
    calm: 0.2,
    gust: 0.35,
    /** How much the weight and the air on the cloth, as they grow, outdo the pulls to its own side and away: 1 for wholly. */
    outdone: 0.4,
    /** How near the performer's upright a strip's root has to be for the pull to its own side, where that is through them, to let go, m, and where it has wholly. */
    through: [0.45, 0.2],
    /** The share of `square` and `open` left in still air, where the cloth falls down its pole; and the air that brings back half of the rest, m/s. */
    limp: 0.11,
    limpAir: 0.5,
    /** The pull toward the segment before: what carries a change out to the fly. */
    follow: [0, 1.86, 2.24, 2.48, 2.77],
    /** The pull toward the strips beside it: the cloth between them. */
    weave: 0.7,
    /** How near the body the cloth starts to be held off it, m, and how hard, gravities. */
    cushion: 0.05,
    cushionPull: 0.68,
    /** How far outside the body the springs' own cloth is kept, m: the surface between them bends nearer. */
    skin: 0.045,
    /** The fastest the body moves cloth out of itself, m/s: cloth caught on the far side slides around, it doesn't jump. */
    yields: 2.2,
    /** The fastest a free hand's last push moves it, m/s: any faster kinks cloth a spin has flung out. */
    handYields: 1.6,
    /** How far off its own pole each segment's end is kept, m, the sleeve's first. */
    clear: [0, 0.16, 0.27, 0.35, 0.43],
    /** The fastest that moves it, m/s: cloth caught across the pole slides around, it doesn't jump. */
    slides: 1.85,
    /** How far above the ground it lies, m, and how fast the turf takes its sliding, per second. */
    ground: 0.045,
    grip: 14,
    /** The fastest cloth that comes down on it moves out along it, m/s: it slides out, it doesn't jump. */
    spreads: 3,
} as const;

/**
 * What a silk goes around besides `SILK_BODY`'s trunk and legs,
 * as shares of the performer's height unless in meters: the head, a ball
 * drawn from down in the shoulders up to the crown and carried a little back,
 * and the arms, round along their bones. (As wide at the neck as it is at
 * the ears: cloth pressed into the crease under a round head has no way out.)
 */
export const SILK_LIMBS = {
    neck: 0.865,
    crown: 0.962,
    headSize: 0.068,
    headBack: 0.012,
    /** The upper arm's, the forearm's and the hand's radius. */
    arm: [0.037, 0.028, 0.043],
    /** How far down the hand from the wrist its ball is. */
    hand: 0.07,
    /** How near its pole a hand is holding it, m, and from how far it isn't: there the cloth starts, so it goes around no such hand. */
    holds: [0.06, 0.14],
    /** How far past an arm the cloth is still taken back to its side, m. */
    past: 0.15,
    /** How near an arm the cloth says which side of it it is on, m, and how firmly it keeps to the side it was on. */
    near: 0.4,
    keeps: 2,
    /** How much is said for the side away from the performer's upright: there is little room for cloth between. */
    outside: 1.5,
} as const;

/** Strips down the hoist and segments out to the fly, by detail. */
export interface SilkNet {
    rows: number;
    segments: number;
}
export const SILK_NET: SilkNet = { rows: 4, segments: 5 };
/** The low tier's: a little over half the work. */
export const SILK_NET_LOW: SilkNet = { rows: 3, segments: 4 };

/** Where the arms start in a read ({@link SILK_READ_FLOATS}), and how many floats an arm is. */
export const SILK_READ_ARMS = 14;
const ARMS = SILK_READ_ARMS;
const ARM = 12;
/**
 * Floats in one read of the pole: the top of the hoist (3), the way up the
 * pole (3) and out to the fly's side (3) as the frame has them, not unit
 * length; the heading's cosine and sine; the performer's travel over the
 * ground (x, z), m/s; how far the pole's move holds the silk in the plane
 * it turns in, 0 to 1 (`GuardMove.silkInPlane`), and to 2 where it opens
 * out there too (`GuardMove.silkOpens`); then each arm's shoulder, elbow, wrist and hand (3
 * each), the left's first; then where their legs have the rest of them
 * (`silkCarry.ts`). All in the performer's space as they faced then.
 */
export const SILK_READ_FLOATS = ARMS + 2 * ARM + SILK_CARRY_FLOATS;
/** Where that last part starts. */
export const SILK_READ_CARRY = ARMS + 2 * ARM;

/** Writes the pole as it was at show time `seconds` into `out` from `o` ({@link SILK_READ_FLOATS}). */
export type SilkReader = (
    seconds: number,
    out: Float64Array,
    o: number,
) => void;

/**
 * How far back a silk reads its pole, s: the longest a replay runs, and the
 * steps before it the air is taken over. What its performer did earlier
 * doesn't show in it.
 */
export const SILK_MEMORY_S =
    (SILK_SPRINGS.steps + SILK_SPRINGS.stay + 2) * SILK_SPRINGS.step;

/** One of {@link SILK_SPRINGS}' lists at segment `k` of `n`, between its own five. */
function along(list: readonly number[], k: number, n: number): number {
    const x = n > 1 ? (k / (n - 1)) * (list.length - 1) : 0;
    const i = Math.min(Math.floor(x), list.length - 2);
    return list[i] + (x - i) * (list[i + 1] - list[i]);
}

/** A segment's pulls and spring. */
interface Segment {
    rate: number;
    looseRate: number;
    fade: number;
    square: number;
    open: number;
    follow: number;
    narrow: number;
    clear: number;
}

const sq = (x: number) => x * x;

/** Smooth from 0 at `a` to 1 at `b`. */
function ramp(a: number, b: number, x: number): number {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
}

/**
 * The segment the helpers below look at: where it starts, and where its end
 * was a step ago (points in the body's own space: X across, Z out the front).
 * Kept here rather than passed: a number passed to a function that isn't
 * inlined is put on the heap, and these run for every segment of every step.
 */
const FROM = { x: 0, y: 0, z: 0 };
const WAS = { x: 0, y: 0, z: 0 };

/** Where {@link offBody} put the end of a segment, the way it pushed it (unit) and how far. */
const OFF = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, by: 0 };

/**
 * Keeps the segment from {@link FROM} to {@link OFF}'s point out of a body
 * `h` m tall: where it would pass through, its end goes along the surface
 * instead. The cloth is joined to its pole, so what decides the side is where
 * the segment comes from, and where its end was a step ago ({@link WAS}), not
 * how deep it is.
 */
function offBody(h: number, skin: number): void {
    const B = SILK_BODY;
    const { x: ax, y: ay, z: az } = FROM;
    const { x: bx, y: by, z: bz } = OFF;
    // the trunk and legs: an upright oval column with a rounded top
    const deepest = B.trunk[1] * h + skin;
    const top = B.shoulders * h;
    const roof = top + deepest;
    if (!(ay > roof && by > roof)) {
        // the part of it under the column's top
        let t0 = 0;
        let t1 = 1;
        if (ay > roof) t0 = (roof - ay) / (by - ay);
        else if (by > roof) t1 = (roof - ay) / (by - ay);
        // nearest the upright, in the column's own widths
        const wide = 1 / (B.trunk[0] * h + skin);
        const deep = 1 / deepest;
        const dx = (bx - ax) * wide;
        const dz = (bz - az) * deep;
        const dd = dx * dx + dz * dz;
        let t = dd > 1e-12 ? -(ax * wide * dx + az * deep * dz) / dd : t1;
        t = Math.min(Math.max(t, t0), t1);
        const y = ay + t * (by - ay);
        // how wide it is there: the legs', the trunk's, or its rounded top's
        const blend = ramp(B.hips[0] * h, B.hips[1] * h, y);
        let A = (B.legs[0] + (B.trunk[0] - B.legs[0]) * blend) * h + skin;
        let D = (B.legs[1] + (B.trunk[1] - B.legs[1]) * blend) * h + skin;
        if (y > top) {
            const round = Math.sqrt(Math.max(1 - sq((y - top) / deepest), 0));
            A *= round;
            D *= round;
        }
        if (A > 1e-4) pushOut(t, A, D);
    }
    offHead(h, skin);
}

/** A point of the body's, looked at once. */
const AT = { x: 0, y: 0, z: 0 };

/** {@link offBody} for a body its legs have carried off its dot: worked out as it stands, and carried back. */
function offCarried(carry: SilkCarry, h: number, skin: number): void {
    standUp(carry, FROM);
    standUp(carry, WAS);
    standUp(carry, OFF);
    const by = OFF.by;
    OFF.by = 0;
    offBody(h, skin);
    carryBack(carry, FROM);
    carryBack(carry, OFF);
    if (OFF.by > 0) {
        // the way it was pushed, turned with the body
        AT.x = OFF.nx;
        AT.y = OFF.ny;
        AT.z = OFF.nz;
        turnWith(carry, AT);
        OFF.nx = AT.x;
        OFF.ny = AT.y;
        OFF.nz = AT.z;
    }
    OFF.by = Math.max(OFF.by, by);
}

/** {@link offBody}'s push off the head, a ball as high up it as the segment passes it. */
function offHead(h: number, skin: number): void {
    const r = SILK_LIMBS.headSize * h + skin;
    // (from its own upright, a little behind the body's)
    const back = SILK_LIMBS.headBack * h;
    const { x: ax, y: ay } = FROM;
    const { x: wx, y: wy } = WAS;
    const az = FROM.z + back;
    const wz = WAS.z + back;
    OFF.z += back;
    const ex = OFF.x - ax;
    const ey = OFF.y - ay;
    const ez = OFF.z - az;
    const ee = ex * ex + ey * ey + ez * ez;
    const flat = ex * ex + ez * ez;
    const beside = Math.min(
        Math.max(flat > 1e-12 ? -(ax * ex + az * ez) / flat : 1, 0),
        1,
    );
    const cy = Math.min(
        Math.max(ay + beside * ey, SILK_LIMBS.neck * h),
        SILK_LIMBS.crown * h,
    );
    const gy = ay - cy;
    const t = Math.min(
        Math.max(ee > 1e-12 ? -(ax * ex + gy * ey + az * ez) / ee : 1, 0),
        1,
    );
    let nx = ax + t * ex;
    let ny = gy + t * ey;
    let nz = az + t * ez;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < r && t > 0.02) {
        const w = (1 - l / r) * SIDE_FROM_START;
        const la = Math.sqrt(ax * ax + gy * gy + az * az) || 1;
        const v = (1 - l / r) * SIDE_FROM_BEFORE;
        const lw = Math.sqrt(wx * wx + sq(wy - cy) + wz * wz) || 1;
        nx = nx / r + (w * ax) / la + (v * wx) / lw;
        ny = ny / r + (w * gy) / la + (v * (wy - cy)) / lw;
        nz = nz / r + (w * az) / la + (v * wz) / lw;
        const ln = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        const by = (r - l) / Math.max(t, 0.25);
        OFF.nx = nx / ln;
        OFF.ny = ny / ln;
        OFF.nz = nz / ln;
        OFF.x += by * OFF.nx;
        OFF.y += by * OFF.ny;
        OFF.z += by * OFF.nz;
        OFF.by = Math.max(OFF.by, by);
    }
    OFF.z -= back;
}

/** How much the side a segment comes from says which way it is pushed, the deeper it goes. */
const SIDE_FROM_START = 1.5;
/** And how much the side its end was on. */
const SIDE_FROM_BEFORE = 1;

/** {@link offBody}'s push off an upright oval `A` by `D`, the segment nearest its middle at `t`. */
function pushOut(t: number, A: number, D: number): void {
    const { x: ax, z: az } = FROM;
    const { x: wx, z: wz } = WAS;
    const cx = (ax + t * (OFF.x - ax)) / A;
    const cz = (az + t * (OFF.z - az)) / D;
    const l = Math.sqrt(cx * cx + cz * cz);
    if (l >= 1 || t < 0.02) return;
    const sx = ax / A;
    const sz = az / D;
    const ls = Math.sqrt(sx * sx + sz * sz) || 1;
    const w = (1 - l) * SIDE_FROM_START;
    const bx = wx / A;
    const bz = wz / D;
    const v =
        ((1 - l) * SIDE_FROM_BEFORE) / (Math.sqrt(bx * bx + bz * bz) || 1);
    let nx = cx + (w * sx) / ls + v * bx;
    let nz = cz + (w * sz) / ls + v * bz;
    const ln = Math.sqrt(nx * nx + nz * nz) || 1;
    nx /= ln;
    nz /= ln;
    // out until it just touches: |c + k n| = 1, k grown by how near the start the touch is
    const cn = cx * nx + cz * nz;
    const k =
        (-cn + Math.sqrt(Math.max(cn * cn + 1 - l * l, 0))) / Math.max(t, 0.25);
    const px = k * nx * A;
    const pz = k * nz * D;
    const by = Math.sqrt(px * px + pz * pz);
    if (by < 1e-9) return;
    OFF.x += px;
    OFF.z += pz;
    // the surface's own way out there
    const mx = nx / A;
    const mz = nz / D;
    const lm = Math.sqrt(mx * mx + mz * mz) || 1;
    OFF.nx = mx / lm;
    OFF.ny = 0;
    OFF.nz = mz / lm;
    OFF.by = Math.max(OFF.by, by);
}

/** The nearest of a segment and an arm's bone: how far along each, and the way from the bone to the segment. */
const NEAR = { t: 0, x: 0, y: 0, z: 0 };

/** The nearest points of the segment from {@link FROM} to {@link OFF}'s point and the bone from `p` (at `o` of `to`) to the point after it. Into {@link NEAR}. */
function nearest(to: Float64Array, o: number): void {
    const { x: ax, y: ay, z: az } = FROM;
    const { x: bx, y: by, z: bz } = OFF;
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = to[o + 3] - to[o];
    const vy = to[o + 4] - to[o + 1];
    const vz = to[o + 5] - to[o + 2];
    const wx = ax - to[o];
    const wy = ay - to[o + 1];
    const wz = az - to[o + 2];
    const a = ux * ux + uy * uy + uz * uz + 1e-12;
    const b = ux * vx + uy * vy + uz * vz;
    const c = vx * vx + vy * vy + vz * vz + 1e-12;
    const d = ux * wx + uy * wy + uz * wz;
    const e = vx * wx + vy * wy + vz * wz;
    const det = a * c - b * b;
    let t = det > 1e-9 ? Math.min(Math.max((b * e - c * d) / det, 0), 1) : 1;
    const k = Math.min(Math.max((b * t + e) / c, 0), 1);
    t = Math.min(Math.max((b * k - d) / a, 0), 1);
    NEAR.t = t;
    NEAR.x = wx + t * ux - k * vx;
    NEAR.y = wy + t * uy - k * vy;
    NEAR.z = wz + t * uz - k * vz;
}

/** Floats a limb takes in {@link limbsOf}: the way to the cloth's side of it, square to the bone (3); how far along that way the bone is; how much of it is along the pole; the bone's middle (3), half its length; and its radius, 0 for one the cloth doesn't go around. */
const LIMB = 10;
/** Where the two hands are among the limbs. */
const HAND_L = 2 * LIMB;
const HAND_R = 5 * LIMB;

/**
 * Writes the six limbs of the arms read at `o` of `to` into `out` for
 * {@link offArms}, a step's cloth at a time. An arm is thin, so the cloth
 * could be on either side of it: each arm has the side the cloth is on
 * (`side`, 3 floats an arm, from `so`). A hand that holds the pole is no
 * obstacle (`free`).
 */
function limbsOf(
    to: Float64Array,
    o: number,
    side: Float64Array,
    so: number,
    h: number,
    skin: number,
    free: ArrayLike<number>,
    out: Float64Array,
): void {
    for (let arm = 0; arm < 2; arm++) {
        const q = so + arm * 3;
        for (let limb = 0; limb < 3; limb++) {
            const p = o + ARMS + arm * ARM + limb * 3;
            const l = (arm * 3 + limb) * LIMB;
            const r =
                (SILK_LIMBS.arm[limb] * h + skin) *
                (limb === 2 ? free[arm] : 1);
            const bx = to[p + 3] - to[p];
            const by = to[p + 4] - to[p + 1];
            const bz = to[p + 5] - to[p + 2];
            const bone = bx * bx + by * by + bz * bz;
            let nx = side[q];
            let ny = side[q + 1];
            let nz = side[q + 2];
            const bb = (nx * bx + ny * by + nz * bz) / (bone + 1e-12);
            nx -= bb * bx;
            ny -= bb * by;
            nz -= bb * bz;
            const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
            out[l + 9] = r < 1e-3 || nl < 1e-3 ? 0 : r;
            if (out[l + 9] === 0) continue;
            out[l] = nx /= nl;
            out[l + 1] = ny /= nl;
            out[l + 2] = nz /= nl;
            out[l + 3] = nx * to[p] + ny * to[p + 1] + nz * to[p + 2];
            out[l + 4] = Math.abs(
                nx * to[o + 3] + ny * to[o + 4] + nz * to[o + 5],
            );
            out[l + 5] = to[p] + 0.5 * bx;
            out[l + 6] = to[p + 1] + 0.5 * by;
            out[l + 7] = to[p + 2] + 0.5 * bz;
            out[l + 8] = 0.5 * Math.sqrt(bone);
        }
    }
}

/** The square of how near limb `l` of `limbs` ({@link limbsOf}) a point `reach` off it can be, from its middle; -1 for one the cloth doesn't go around. */
function nearSq(limbs: Float64Array, l: number, reach: number): number {
    const r = limbs[l + 9];
    return r > 0 ? sq(reach + limbs[l + 8] + r) : -1;
}

/** Whether {@link OFF}'s point is farther than the root of `near` from the middle of limb `l` of `limbs` ({@link limbsOf}). */
function far(limbs: Float64Array, l: number, near: number): boolean {
    return (
        sq(OFF.x - limbs[l + 5]) +
            sq(OFF.y - limbs[l + 6]) +
            sq(OFF.z - limbs[l + 7]) >
        near
    );
}

/** Half the way from {@link FROM} to {@link OFF}'s point. */
function halfOf(): number {
    return (
        0.5 *
        Math.sqrt(sq(OFF.x - FROM.x) + sq(OFF.y - FROM.y) + sq(OFF.z - FROM.z))
    );
}

/**
 * Keeps the segment from {@link FROM} to {@link OFF}'s point off the `limbs`
 * ({@link limbsOf}) of the arms read at `oB` of `to`: cloth that has gone
 * into one or just past it is taken back to its side. A strip answers for
 * the cloth halfway to the strips above and below it (`above` and `below`,
 * m, along the pole), so no arm slips between two.
 */
function offArms(
    to: Float64Array,
    oB: number,
    limbs: Float64Array,
    above: number,
    below: number,
    /** Which arms it may touch: 1 the left, 2 the right, 3 both. */
    near: number,
    /** Only the hands. */
    hands = false,
): void {
    const { past: PAST } = SILK_LIMBS;
    const { x: ax, y: ay, z: az } = FROM;
    const most = Math.max(above, below);
    let half = halfOf();
    for (let i = 0; i < 6; i++) {
        if (!(near & (i < 3 ? 1 : 2))) continue;
        const l = i * LIMB;
        const r = limbs[l + 9];
        if (r === 0 || (hands && i % 3 !== 2)) continue;
        const nx = limbs[l];
        const ny = limbs[l + 1];
        const nz = limbs[l + 2];
        // nearly all of the cloth is well on its side of an arm, or nowhere near it
        const clear = limbs[l + 3] + r + most * limbs[l + 4];
        if (
            ax * nx + ay * ny + az * nz > clear &&
            OFF.x * nx + OFF.y * ny + OFF.z * nz > clear
        )
            continue;
        if (
            sq(0.5 * (ax + OFF.x) - limbs[l + 5]) +
                sq(0.5 * (ay + OFF.y) - limbs[l + 6]) +
                sq(0.5 * (az + OFF.z) - limbs[l + 7]) >
            sq(half + limbs[l + 8] + r + PAST + most)
        )
            continue;
        const p = oB + ARMS + i * 3 + (i > 2 ? 3 : 0);
        nearest(to, p);
        const { t } = NEAR;
        let { x, y, z } = NEAR;
        const up = x * to[oB + 3] + y * to[oB + 4] + z * to[oB + 5];
        const less = up < 0 ? Math.max(up, -above) : Math.min(up, below);
        x -= less * to[oB + 3];
        y -= less * to[oB + 4];
        z -= less * to[oB + 5];
        const oo = x * x + y * y + z * z;
        if (t < 0.02 || oo > sq(r + PAST)) continue;
        const on = x * nx + y * ny + z * nz;
        if (on > 0 && oo >= r * r) continue;
        const room = on * on - oo + r * r;
        if (room <= 0) continue;
        const past = on < 0 ? 1 - ramp(r, r + PAST, Math.sqrt(oo)) : 1;
        const by = (past * (Math.sqrt(room) - on)) / Math.max(t, 0.25);
        OFF.x += by * nx;
        OFF.y += by * ny;
        OFF.z += by * nz;
        half = halfOf();
        if (by > OFF.by) {
            OFF.by = by;
            OFF.nx = nx;
            OFF.ny = ny;
            OFF.nz = nz;
        }
    }
}

/** What one silk is: its size, the bare pole below it, how tall its performer stands in their own space (m; 0 for no body), and whether the reads have their arms. */
export interface SilkCloth {
    fly: number;
    header: number;
    bare: number;
    /** Whether its sleeve rolls over on its pole in a spin (`SilkSpec.loose`). */
    loose?: boolean;
    body: number;
    arms?: boolean;
}

/** One silk's replays, kept between frames: from one start, and from the next. */
export interface SilkReplay {
    /** The step the two end at; NaN for none yet. */
    at: number;
    /** Directions, their speeds, and where each segment ends: 9 floats a segment; then each arm's side the cloth is on (3), the air the pole has stirred (m²/s²), the spin the cloth has gathered (3, rad/s), and the side of the pole a loose sleeve is on (3, 0 for none yet). */
    older: Float64Array;
    newer: Float64Array;
    /** Reads of the pole by step, in a ring, and the step each is of. */
    reads: Float64Array;
    readAt: Float64Array;
    /** Where replays were every {@link KEEP} steps, for going back over: those of the last {@link STARTS} starts, and how many steps each has; and whose they are. */
    marks: Float64Array;
    marked: Int32Array;
    starts: Float64Array;
}

/** How often a replay's state is kept, steps, and of how many starts: a scrub back goes on from the mark before it. */
const KEEP = 10;
const STARTS = 4;
/** The marks of one replay: at its start, and every {@link KEEP} steps of the most it runs. */
const MARKS = (SILK_SPRINGS.steps + SILK_SPRINGS.stay) / KEEP + 1;

/** Reads of the pole a replay keeps: the most steps it runs, and the few before it the air is taken over. */
const READS = SILK_SPRINGS.steps + SILK_SPRINGS.stay + 4;
/** Steps of the cloth falling still into its hang before a window starts: what {@link SilkSprings.hung} takes. */
export const SILK_SETTLE = 12;

/** Where the marks of the replay that starts at step `from` are kept. */
const startSlot = (from: number): number => {
    const k = Math.round(from / SILK_SPRINGS.stay) % STARTS;
    return k < 0 ? k + STARTS : k;
};

/** The last mark kept of the replay from `from` by step `to`; -1 for none. */
function markBefore(r: SilkReplay, from: number, to: number): number {
    const slot = startSlot(from);
    if (r.starts[slot] !== from) return -1;
    return Math.min(Math.floor((to - from) / KEEP), r.marked[slot] - 1);
}

/** Keeps `state`, the replay from `from` at step `i`, if that is the next mark. */
function mark(
    r: SilkReplay,
    from: number,
    i: number,
    state: Float64Array,
): void {
    const slot = startSlot(from);
    const k = (i - from) / KEEP;
    if (k !== r.marked[slot] || r.starts[slot] !== from) return;
    r.marks.set(state, (slot * MARKS + k) * state.length);
    r.marked[slot] = k + 1;
}

/** The square of how near a hand cloth bends around it, m² (a hair more: rounding decides nothing). */
const BENDS_BY = SILK_SPRINGS.bends[0] ** 2 * (1 + 1e-9);

/** Floats a strip takes in {@link SilkSprings}' `winds`: the pull on it (3), how strong that is, its part along the pole, the rest (3), and how much the air opens it. */
const WIND = 9;

/** Replays silks on one net. Its scratch is shared: one silk at a time. */
export class SilkSprings {
    readonly nodes: number;
    /** Floats of one replay's state ({@link SilkReplay.older}). */
    private readonly floats: number;
    private readonly segs: Segment[];
    private readonly frame: Float64Array;
    private readonly ends: Float64Array;
    private readonly now = new Float64Array(SILK_READ_FLOATS);
    private readonly before: Float64Array;
    /** Each strip's pull to its own side and away from the performer. */
    private readonly pulls: Float64Array;
    /** How far each hand is from holding the pole: 0 holding it, 1 free. */
    readonly free = new Float64Array(2);
    /** For {@link bendAt}, an arm: how free its hand is, and which way it reaches through the plane its pole sweeps. */
    private readonly hands = new Float64Array(4);
    /** An arm's upper arm and forearm for {@link sideOf}: twice its middle (3), and the square of twice how near that a segment is before it says anything of it. */
    private readonly bones = new Float64Array(8);
    /** The arms' limbs for a step ({@link limbsOf}), and whether they are this step's yet. */
    private readonly limbs = new Float64Array(6 * LIMB);
    private limbsRead = false;
    /** Where the performer's legs have the rest of them, at the read being solved for. */
    private readonly carry = silkCarry();
    /** A ball around each arm for a step, the way the field is turned: its middle (3) and the square of how near it a segment's middle is before the arm can matter to it. */
    private readonly balls = new Float64Array(8);
    /** Each strip's own share of a step's pull, {@link WIND} floats a strip: the same for all of its segments. */
    private readonly winds: Float64Array;
    /** The cloth turned the way its performer faces, for {@link sideOf}. */
    private readonly turned: Float64Array;
    /** What a step of `at` s leaves of what dies away: most steps are as long as the last. */
    private readonly dying: {
        at: number;
        fade: Float64Array;
        gathers: number;
        gust: number;
        grip: number;
        flat: number;
        rolls: number;
    };
    /** The last silk solved: the side of each arm it is on, in the performer's space. */
    readonly sides = new Float64Array(6);
    /** How many whole steps have been replayed: what the cache saves. */
    replayed = 0;
    /** The last silk solved: how fast its sleeve went through the air just before, m/s. */
    air = 0;

    constructor(readonly net: SilkNet = SILK_NET) {
        const { rows, segments } = net;
        this.nodes = rows * segments;
        const P = SILK_SPRINGS;
        this.segs = Array.from({ length: segments }, (_, k) => ({
            rate: along(P.rate, k, segments),
            looseRate: along(P.looseRate, k, segments),
            fade: along(P.fade, k, segments),
            square: along(P.square, k, segments),
            open: along(P.open, k, segments),
            follow: along(P.follow, k, segments),
            narrow: along(P.narrow, k, segments),
            clear: along(P.clear, k, segments),
        }));
        this.floats = this.nodes * 9 + 13;
        this.frame = new Float64Array(this.floats);
        this.ends = new Float64Array(this.nodes * 3);
        this.before = new Float64Array(this.nodes * 3);
        this.pulls = new Float64Array(rows * 3);
        this.winds = new Float64Array(rows * WIND);
        this.turned = new Float64Array(this.nodes * 3);
        this.dying = {
            at: NaN,
            fade: new Float64Array(segments),
            gathers: 0,
            gust: 0,
            grip: 0,
            flat: 0,
            rolls: 0,
        };
    }

    /** Room for one silk's replays. */
    replay(): SilkReplay {
        return {
            at: NaN,
            older: new Float64Array(this.floats),
            newer: new Float64Array(this.floats),
            reads: new Float64Array(READS * SILK_READ_FLOATS),
            readAt: new Float64Array(READS).fill(NaN),
            marks: new Float64Array(STARTS * MARKS * this.floats),
            marked: new Int32Array(STARTS),
            starts: new Float64Array(STARTS).fill(NaN),
        };
    }

    /** Forgets what `r` holds: where its pole was is to be read again. */
    static forget(r: SilkReplay): void {
        r.at = NaN;
        r.readAt.fill(NaN);
        r.starts.fill(NaN);
    }

    /**
     * Forgets what `r` holds from show time `seconds` on, where its pole was
     * is another than it was read as: what it did before stays. `stagger` as
     * in {@link solve}.
     */
    static forgetFrom(r: SilkReplay, seconds: number, stagger: number): void {
        const first = Math.floor(seconds / SILK_SPRINGS.step + stagger);
        if (r.at >= first) r.at = NaN;
        for (let i = 0; i < READS; i++)
            if (r.readAt[i] >= first) r.readAt[i] = NaN;
        for (let s = 0; s < STARTS; s++) {
            // the marks before it: at the start and every KEEP steps
            const kept = Math.ceil((first - r.starts[s]) / KEEP);
            if (!(kept > 0)) r.starts[s] = NaN;
            else r.marked[s] = Math.min(r.marked[s], kept);
        }
    }

    /**
     * Where the silk's segments end at show time `seconds`, into `out`:
     * strip by strip from the top of the hoist, 3 floats a segment, in the
     * performer's space as they face now. `read` gives the pole at any
     * moment; `stagger` (0 or more) shifts the silk's steps, so a band's
     * replays don't all fall on one frame.
     */
    solve(
        cloth: SilkCloth,
        seconds: number,
        stagger: number,
        read: SilkReader,
        r: SilkReplay,
        out: Float64Array,
    ): void {
        const P = SILK_SPRINGS;
        const n = P.steps;
        const g = seconds / P.step + stagger;
        const m = Math.floor(g);
        const part = g - m;
        // (a read may only be asked for within the ring: the last `READS` steps)
        const pole = (i: number): number => {
            const slot = ((i % READS) + READS) % READS;
            const o = slot * SILK_READ_FLOATS;
            if (r.readAt[slot] !== i) {
                read((i - stagger) * P.step, r.reads, o);
                r.readAt[slot] = i;
            }
            return o;
        };
        const { stay } = P;
        const start = Math.floor(m / stay) * stay - n;
        this.catchUp(cloth, m, start, pole, r);
        this.air =
            (1 - part) *
                this.airOver(cloth, r.reads, pole(m - 2), pole(m - 1)) +
            part * this.airOver(cloth, r.reads, pole(m - 1), pole(m));
        read(seconds, this.now, 0);
        if (cloth.arms) this.freeHands(cloth, this.now, 0);
        // each goes on to the moment itself, and the silk from the one to the other
        const at = ramp(0, 1, (g - start - n) / stay);
        const h = part * P.step;
        const { ends, frame: f, sides } = this;
        ends.fill(0);
        sides.fill(0);
        for (let k = 0; k < 2; k++) {
            const weight = k ? at : 1 - at;
            if (weight === 0) continue;
            f.set(k ? r.newer : r.older);
            if (h > 1e-5)
                this.advance(
                    cloth,
                    r.reads,
                    pole(m - 1),
                    pole(m),
                    this.now,
                    0,
                    h,
                    f,
                );
            for (let i = 0, o = 0; i < this.nodes; i++, o += 3) {
                ends[o] += weight * f[i * 9 + 6];
                ends[o + 1] += weight * f[i * 9 + 7];
                ends[o + 2] += weight * f[i * 9 + 8];
            }
            for (let i = 0; i < 6; i++)
                sides[i] += weight * f[this.nodes * 9 + i];
        }
        this.face(out);
    }

    /**
     * The silk hanging still from its pole as it is at show time `seconds`,
     * into `out` as {@link solve} writes it: what stands in for a silk whose
     * replay is yet to be made, for a small part of its work.
     */
    hung(
        cloth: SilkCloth,
        seconds: number,
        read: SilkReader,
        out: Float64Array,
    ): void {
        const { ends, frame: f, sides } = this;
        read(seconds, this.now, 0);
        this.hang(cloth, this.now, 0, f);
        this.air = 0;
        for (let i = 0; i < this.nodes; i++)
            for (let a = 0; a < 3; a++) ends[i * 3 + a] = f[i * 9 + 6 + a];
        for (let i = 0; i < 6; i++) sides[i] = f[this.nodes * 9 + i];
        this.face(out);
    }

    /** Writes {@link ends} into `out`, turned from the field's way round to the performer's now. */
    private face(out: Float64Array): void {
        const { ends } = this;
        const c = this.now[9];
        const s = this.now[10];
        for (let i = 0, o = 0; i < this.nodes; i++, o += 3) {
            const x = ends[o];
            const z = ends[o + 2];
            out[o] = c * x - s * z;
            out[o + 1] = ends[o + 1];
            out[o + 2] = s * x + c * z;
        }
    }

    /** How many steps {@link solve} would replay of `r` for show time `seconds` and `stagger`, the settling of a new start included. */
    static behind(r: SilkReplay, seconds: number, stagger: number): number {
        const { step, stay, steps } = SILK_SPRINGS;
        const m = Math.floor(seconds / step + stagger);
        if (r.at === m) return 0;
        const start = Math.floor(m / stay) * stay - steps;
        const was = Math.floor(r.at / stay) * stay - steps;
        const again = (from: number) => {
            const k = markBefore(r, from, m);
            return m - from + (k < 0 ? SILK_SETTLE : -k * KEEP);
        };
        if (r.at < m && was === start) return 2 * (m - r.at);
        if (r.at < m && was === start - stay)
            return m - r.at + again(start + stay);
        return again(start) + again(start + stay);
    }

    /** Brings both of `r`'s replays to step `m`, the first from step `start` on. */
    private catchUp(
        cloth: SilkCloth,
        m: number,
        start: number,
        pole: (i: number) => number,
        r: SilkReplay,
    ): void {
        const { stay, steps } = SILK_SPRINGS;
        if (r.at === m) return;
        const was = Math.floor(r.at / stay) * stay - steps;
        // farther on from the step before, or from its start
        const on = (from: number, after: number, state: Float64Array) => {
            for (let i = after + 1; i <= m; i++)
                this.step(cloth, from, i, pole, r, state);
        };
        if (r.at < m && was === start) {
            on(start, r.at, r.older);
            on(start + stay, r.at, r.newer);
        } else if (r.at < m && was === start - stay) {
            const spare = r.older;
            r.older = r.newer;
            r.newer = spare;
            on(start, r.at, r.older);
            this.run(cloth, start + stay, m, pole, r, r.newer);
        } else {
            this.run(cloth, start, m, pole, r, r.older);
            this.run(cloth, start + stay, m, pole, r, r.newer);
        }
        r.at = m;
    }

    /**
     * Replays from step `from`, where the silk is taken as hanging still, to
     * step `to`, into `state`: on from the last mark before it, if this
     * replay has been there, which is to the same numbers.
     */
    private run(
        cloth: SilkCloth,
        from: number,
        to: number,
        pole: (i: number) => number,
        r: SilkReplay,
        state: Float64Array,
    ): void {
        const slot = startSlot(from);
        let at = from;
        const kept = markBefore(r, from, to);
        if (kept >= 0) {
            const n = state.length;
            const o = (slot * MARKS + kept) * n;
            for (let i = 0; i < n; i++) state[i] = r.marks[o + i];
            at = from + kept * KEEP;
        } else {
            this.hang(cloth, r.reads, pole(from), state);
            r.starts[slot] = from;
            r.marked[slot] = 0;
            mark(r, from, from, state);
        }
        for (let i = at + 1; i <= to; i++)
            this.step(cloth, from, i, pole, r, state);
    }

    /** Hangs `state` still from the pole read at `o`: let go from straight out of it, the springs dead. */
    private hang(
        cloth: SilkCloth,
        reads: Float64Array,
        o: number,
        state: Float64Array,
    ): void {
        this.start(cloth, reads, o, state);
        for (let k = 0; k < SILK_SETTLE; k++) {
            this.advance(
                cloth,
                reads,
                o,
                o,
                reads,
                o,
                SILK_SPRINGS.step,
                state,
            );
            for (let i = 0; i < this.nodes; i++)
                state[i * 9 + 3] = state[i * 9 + 4] = state[i * 9 + 5] = 0;
        }
    }

    /** Replays the step to `i` into `state`, of a window that started at `from`. */
    private step(
        cloth: SilkCloth,
        from: number,
        i: number,
        pole: (i: number) => number,
        r: SilkReplay,
        state: Float64Array,
    ): void {
        this.advance(
            cloth,
            r.reads,
            pole(Math.max(i - 2, from)),
            pole(i - 1),
            r.reads,
            pole(i),
            SILK_SPRINGS.step,
            state,
        );
        mark(r, from, i, state);
        this.replayed++;
    }

    /** How fast the middle of the hoist went through the air over the step between two reads, m/s. */
    private airOver(
        cloth: SilkCloth,
        reads: Float64Array,
        oA: number,
        oB: number,
    ): number {
        const P = SILK_SPRINGS;
        const half = 0.5 * cloth.header;
        const at = (o: number, k: number) =>
            reads[o + k] - half * reads[o + 3 + k];
        const ax = reads[oA + 9] * at(oA, 0) + reads[oA + 10] * at(oA, 2);
        const az = -reads[oA + 10] * at(oA, 0) + reads[oA + 9] * at(oA, 2);
        const bx = reads[oB + 9] * at(oB, 0) + reads[oB + 10] * at(oB, 2);
        const bz = -reads[oB + 10] * at(oB, 0) + reads[oB + 9] * at(oB, 2);
        const x = (bx - ax) / P.step + P.travelAir * reads[oB + 11];
        const y = (at(oB, 1) - at(oA, 1)) / P.step;
        const z = (bz - az) / P.step + P.travelAir * reads[oB + 12];
        return Math.sqrt(x * x + y * y + z * z);
    }

    /** Lays `state` straight out from the pole read at `o`, toward the fly's side and down. */
    private start(
        cloth: SilkCloth,
        reads: Float64Array,
        o: number,
        state: Float64Array,
    ): void {
        const { rows, segments } = this.net;
        const c = reads[o + 9];
        const s = reads[o + 10];
        const xl =
            Math.sqrt(sq(reads[o + 6]) + sq(reads[o + 7]) + sq(reads[o + 8])) ||
            1;
        const fx = (c * reads[o + 6] + s * reads[o + 8]) / xl;
        const fy = reads[o + 7] / xl;
        const fz = (-s * reads[o + 6] + c * reads[o + 8]) / xl;
        let dx = 0.6 * fx;
        let dy = 0.6 * fy - 0.8;
        let dz = 0.6 * fz;
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        dx /= l;
        dy /= l;
        dz /= l;
        const seg = cloth.fly / segments;
        for (let r = 0; r < rows; r++) {
            const down = (r / (rows - 1)) * cloth.header;
            const x = reads[o] - down * reads[o + 3];
            const y = reads[o + 1] - down * reads[o + 4];
            const z = reads[o + 2] - down * reads[o + 5];
            const sx = c * x + s * z;
            const sz = -s * x + c * z;
            for (let k = 0; k < segments; k++) {
                const i = (r * segments + k) * 9;
                state[i] = dx;
                state[i + 1] = dy;
                state[i + 2] = dz;
                state[i + 3] = state[i + 4] = state[i + 5] = 0;
                state[i + 6] = sx + (k + 1) * seg * dx;
                state[i + 7] = y + (k + 1) * seg * dy;
                state[i + 8] = sz + (k + 1) * seg * dz;
            }
        }
        // (no side yet: the one it is on)
        const q = this.nodes * 9;
        state.fill(0, q);
        if (!cloth.arms) return;
        this.sideOf(cloth, reads, o, state);
    }

    /** Writes {@link bones} for the arm at `p` of `to`, and segments reaching `reach` m from their middle. */
    private bonesOf(to: Float64Array, p: number, reach: number): void {
        const { bones } = this;
        for (let limb = 0; limb < 2; limb++) {
            const j = p + limb * 3;
            const b = limb * 4;
            bones[b] = to[j] + to[j + 3];
            bones[b + 1] = to[j + 1] + to[j + 4];
            bones[b + 2] = to[j + 2] + to[j + 5];
            bones[b + 3] =
                4 *
                sq(
                    SILK_LIMBS.near +
                        reach +
                        0.5 *
                            Math.sqrt(
                                sq(to[j + 3] - to[j]) +
                                    sq(to[j + 4] - to[j + 1]) +
                                    sq(to[j + 5] - to[j + 2]),
                            ),
                );
        }
    }

    /** Takes each arm's side from where the cloth in `state` lies of it, as the arms are at `o` of `to`: the nearer the cloth, the more it says. */
    private sideOf(
        cloth: SilkCloth,
        to: Float64Array,
        o: number,
        state: Float64Array,
    ): void {
        const { rows, segments } = this.net;
        const L = SILK_LIMBS;
        const c = to[o + 9];
        const s = to[o + 10];
        const { turned, bones } = this;
        for (let i = 0, j = 0; j < turned.length; i += 9, j += 3) {
            turned[j] = c * state[i + 6] - s * state[i + 8];
            turned[j + 1] = state[i + 7];
            turned[j + 2] = s * state[i + 6] + c * state[i + 8];
        }
        // the outer half of a segment is no longer than this, and half of that is its reach
        const reach = (1.1 * cloth.fly) / segments / 4;
        for (let arm = 0; arm < 2; arm++) {
            const q = this.nodes * 9 + arm * 3;
            const p = o + ARMS + arm * ARM;
            // (out from the performer at the elbow)
            const ex = to[p + 3];
            const ez = to[p + 5];
            const el = L.outside / (Math.sqrt(ex * ex + ez * ez) || 1);
            this.bonesOf(to, p, reach);
            let sx = L.keeps * state[q] + el * ex;
            let sy = L.keeps * state[q + 1];
            let sz = L.keeps * state[q + 2] + el * ez;
            for (let r = 0; r < rows; r++) {
                // (the cloth at the sleeve is where its pole is, and chose no side)
                for (let k = 1; k < segments; k++) {
                    const i = (r * segments + k) * 3;
                    const bx = turned[i];
                    const by = turned[i + 1];
                    const bz = turned[i + 2];
                    const mx = 0.5 * (turned[i - 3] + bx);
                    const my = 0.5 * (turned[i - 2] + by);
                    const mz = 0.5 * (turned[i - 1] + bz);
                    for (let limb = 0; limb < 2; limb++) {
                        // (out of its reach)
                        const b = limb * 4;
                        if (
                            sq(mx + bx - bones[b]) +
                                sq(my + by - bones[b + 1]) +
                                sq(mz + bz - bones[b + 2]) >
                            bones[b + 3]
                        )
                            continue;
                        FROM.x = mx;
                        FROM.y = my;
                        FROM.z = mz;
                        OFF.x = bx;
                        OFF.y = by;
                        OFF.z = bz;
                        nearest(to, p + limb * 3);
                        const d = Math.sqrt(
                            sq(NEAR.x) + sq(NEAR.y) + sq(NEAR.z),
                        );
                        if (d >= L.near || d < 1e-6) continue;
                        const tells = (2 * k) / (segments - 1);
                        const w = (tells * sq(1 - d / L.near)) / d;
                        sx += w * NEAR.x;
                        sy += w * NEAR.y;
                        sz += w * NEAR.z;
                    }
                }
            }
            const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
            if (l < 1e-6) continue;
            state[q] = sx / l;
            state[q + 1] = sy / l;
            state[q + 2] = sz / l;
        }
    }

    /**
     * Rolls a loose sleeve's side, the 3 floats of `state` at `q`, round its
     * pole toward `toX`, `toY`, `toZ`, `closes` of the way there and no more
     * than `most` radians, and where that is the other way from it, round the
     * performer's front. `Y` is the way up the pole and `front` the way they
     * face.
     */
    private roll(
        state: Float64Array,
        q: number,
        toX: number,
        toY: number,
        toZ: number,
        Yx: number,
        Yy: number,
        Yz: number,
        frontX: number,
        frontZ: number,
        closes: number,
        most: number,
    ): void {
        // both square to the pole as it is now
        const tp = toX * Yx + toY * Yy + toZ * Yz;
        let tx = toX - tp * Yx;
        let ty = toY - tp * Yy;
        let tz = toZ - tp * Yz;
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (tl < 1e-6) return;
        tx /= tl;
        ty /= tl;
        tz /= tl;
        const sp = state[q] * Yx + state[q + 1] * Yy + state[q + 2] * Yz;
        let sx = state[q] - sp * Yx;
        let sy = state[q + 1] - sp * Yy;
        let sz = state[q + 2] - sp * Yz;
        const sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (sl < 1e-6) {
            state[q] = tx;
            state[q + 1] = ty;
            state[q + 2] = tz;
            return;
        }
        sx /= sl;
        sy /= sl;
        sz /= sl;
        // a quarter turn on round the pole
        const nx = Yy * sz - Yz * sy;
        const ny = Yz * sx - Yx * sz;
        const nz = Yx * sy - Yy * sx;
        let turn = Math.atan2(
            nx * tx + ny * ty + nz * tz,
            sx * tx + sy * ty + sz * tz,
        );
        // (nearly opposite: round the front, whichever way that is)
        if (Math.abs(turn) > 2.2) {
            const round = nx * frontX + nz * frontZ >= 0 ? 1 : -1;
            if (round * turn < 0) turn += round * 2 * Math.PI;
        }
        const goes = Math.min(Math.max(turn * closes, -most), most);
        const c = Math.cos(goes);
        const s = Math.sin(goes);
        state[q] = c * sx + s * nx;
        state[q + 1] = c * sy + s * ny;
        state[q + 2] = c * sz + s * nz;
    }

    /**
     * Moves `state` on by `h` s, over which the pole went from the read at
     * `oA` of `reads` to the one at `oB` of `to`; `oP` is the read a whole
     * step before `oA` (or `oA` itself: it stood still).
     */
    // eslint-disable-next-line max-lines-per-function -- one pass over the cloth, its scalars kept off the heap
    private advance(
        cloth: SilkCloth,
        reads: Float64Array,
        oP: number,
        oA: number,
        to: Float64Array,
        oB: number,
        h: number,
        state: Float64Array,
    ): void {
        const P = SILK_SPRINGS;
        const { rows, segments } = this.net;
        const { segs, before } = this;
        const whole = cloth.fly / segments;
        const H = cloth.header;
        const tall = cloth.body;
        for (let i = 0; i < this.nodes; i++) {
            before[i * 3] = state[i * 9];
            before[i * 3 + 1] = state[i * 9 + 1];
            before[i * 3 + 2] = state[i * 9 + 2];
        }
        // the two reads turned the way the field is
        const dying = this.diesOver(h);
        const cA = reads[oA + 9];
        const sA = reads[oA + 10];
        const cB = to[oB + 9];
        const sB = to[oB + 10];
        const aTx = cA * reads[oA] + sA * reads[oA + 2];
        const aTy = reads[oA + 1];
        const aTz = -sA * reads[oA] + cA * reads[oA + 2];
        const aYx = cA * reads[oA + 3] + sA * reads[oA + 5];
        const aYy = reads[oA + 4];
        const aYz = -sA * reads[oA + 3] + cA * reads[oA + 5];
        const bTx = cB * to[oB] + sB * to[oB + 2];
        const bTy = to[oB + 1];
        const bTz = -sB * to[oB] + cB * to[oB + 2];
        const bYx = cB * to[oB + 3] + sB * to[oB + 5];
        const bYy = to[oB + 4];
        const bYz = -sB * to[oB + 3] + cB * to[oB + 5];
        const yl = 1 / (Math.sqrt(bYx * bYx + bYy * bYy + bYz * bYz) || 1);
        const Yx = bYx * yl;
        const Yy = bYy * yl;
        const Yz = bYz * yl;
        const Xx0 = cB * to[oB + 6] + sB * to[oB + 8];
        const Xy0 = to[oB + 7];
        const Xz0 = -sB * to[oB + 6] + cB * to[oB + 8];
        const xl = 1 / (Math.sqrt(Xx0 * Xx0 + Xy0 * Xy0 + Xz0 * Xz0) || 1);
        const Xx = Xx0 * xl;
        const Xy = Xy0 * xl;
        const Xz = Xz0 * xl;
        const vx = to[oB + 11];
        const vz = to[oB + 12];
        // the body off its dot or tipped, in a lunge or a kneel
        const { carry } = this;
        carry.on = false;
        if (tall > 0) silkCarryAt(to, oB + SILK_READ_CARRY, carry);
        const carried = carry.on;
        let trunkX = 0;
        let trunkZ = 0;
        if (carried) {
            // its chest, over the ground
            AT.x = AT.z = 0;
            AT.y = SILK_BODY.shoulders * tall;
            carryBack(carry, AT);
            trunkX = cB * AT.x + sB * AT.z;
            trunkZ = -sB * AT.x + cB * AT.z;
        }

        // the cloth's weight, less what the pole's own acceleration takes of
        // it: the acceleration of the pole's middle, which a spin turns about
        // and a toss carries
        const mid = 0.5 * (H + cloth.bare);
        const cP = reads[oP + 9];
        const sP = reads[oP + 10];
        const px = reads[oP] - mid * reads[oP + 3];
        const pz = reads[oP + 2] - mid * reads[oP + 5];
        const pMx = cP * px + sP * pz;
        const pMy = reads[oP + 1] - mid * reads[oP + 4];
        const pMz = -sP * px + cP * pz;
        const aMx = aTx - mid * aYx;
        const aMy = aTy - mid * aYy;
        const aMz = aTz - mid * aYz;
        const stood = oP === oA ? Infinity : P.step;
        const feels = cloth.loose
            ? P.inertia +
              (P.looseInertia - P.inertia) * Math.min(to[oB + 13], 1)
            : P.inertia;
        const span = feels / (P.gravity * 0.5 * (h + P.step));
        let gx =
            -span *
            ((bTx - mid * bYx - aMx) / h +
                vx -
                (aMx - pMx) / stood -
                reads[oA + 11]);
        let gy = -span * ((bTy - mid * bYy - aMy) / h - (aMy - pMy) / stood);
        let gz =
            -span *
            ((bTz - mid * bYz - aMz) / h +
                vz -
                (aMz - pMz) / stood -
                reads[oA + 12]);
        const gl = Math.sqrt(gx * gx + gy * gy + gz * gz);
        const most = 1 / Math.sqrt(1 + sq(gl / P.inertiaMost));
        gx *= most;
        gy = gy * most - 1;
        gz *= most;

        // how the pole turns, rad/s, and the spin the cloth has gathered of it
        const al = 1 / (Math.sqrt(aYx * aYx + aYy * aYy + aYz * aYz) || 1);
        const turnX = ((aYy * Yz - aYz * Yy) * al) / h;
        const turnY = ((aYz * Yx - aYx * Yz) * al) / h;
        const turnZ = ((aYx * Yy - aYy * Yx) * al) / h;
        const spin = this.nodes * 9 + 7;
        const { gathers } = dying;
        let Wx = state[spin] + gathers * (turnX - state[spin]);
        let Wy = state[spin + 1] + gathers * (turnY - state[spin + 1]);
        let Wz = state[spin + 2] + gathers * (turnZ - state[spin + 2]);
        let W2 = Wx * Wx + Wy * Wy + Wz * Wz;
        const turns = turnX * turnX + turnY * turnY + turnZ * turnZ;
        if (W2 > turns) {
            Wx = turnX;
            Wy = turnY;
            Wz = turnZ;
            W2 = turns;
        }
        state[spin] = Wx;
        state[spin + 1] = Wy;
        state[spin + 2] = Wz;
        // the way out of the plane the pole sweeps, and how firmly the cloth is held in it
        const turn = Math.sqrt(W2);
        const wl = 1 / (turn + 1e-6);
        const Nx = Wx * wl;
        const Ny = Wy * wl;
        const Nz = Wz * wl;
        const inPlane = Math.min(to[oB + 13], 1);
        let planar = inPlane * ramp(P.flattens[0], P.flattens[1], turn);
        const Mx = bTx - mid * bYx;
        const My = bTy - mid * bYy;
        const Mz = bTz - mid * bYz;

        // toward its own side of the pole, but never up: the sleeve turns
        // freely on a pole that leans, and the cloth falls to its low side
        // (but in the air a flat silk trails its pole whichever way that is,
        // and nothing pushes it away from the performer)
        const arms = cloth.arms === true && tall > 0;
        if (arms) this.freeHands(cloth, to, oB);
        // how far a tossed silk is held to the plane by nothing but the air: a
        // swing flag's whenever no hand has that one (its pair may be held)
        const flies = arms
            ? (cloth.loose ? 1 : inPlane) * Math.min(this.free[0], this.free[1])
            : 0;
        const held = 1 - flies;
        // square to the pole in that plane, on the side a silk trails a turning
        // pole on, and how firmly one in the air is spread that way
        const Sx = Nz * Yy - Ny * Yz;
        const Sy = Nx * Yz - Nz * Yx;
        const Sz = Ny * Yx - Nx * Yy;
        let opensBy =
            flies *
            (cloth.loose ? 1 : Math.max(to[oB + 13] - 1, 0)) *
            ramp(P.opensWideAt[0], P.opensWideAt[1], turn);
        const lean = 1 - Yy * Yy;
        const climbs =
            lean > 1e-6
                ? (held *
                      Math.max(Xy, 0) *
                      ramp(P.leans[0], P.leans[1], lean)) /
                  lean
                : 0;
        let ownX = Xx + climbs * Yy * Yx;
        let ownY = Xy - climbs * lean;
        let ownZ = Xz + climbs * Yy * Yz;
        if (cloth.loose) {
            const q = this.nodes * 9 + 10;
            // where its way carries it, square to the pole: back from where
            // the pole goes, and on past it as the pole brakes
            const ahead = P.rollsAhead;
            const inv = 1 / (0.5 * (h + P.step));
            const Vx = (Mx - aMx) / h;
            const Vy = (My - aMy) / h;
            const Vz = (Mz - aMz) / h;
            const Ax = (Vx - (aMx - pMx) / stood) * inv;
            const Ay = (Vy - (aMy - pMy) / stood) * inv;
            const Az = (Vz - (aMz - pMz) / stood) * inv;
            let cx = -Vx - ahead * Ax;
            let cy = -Vy - ahead * Ay;
            let cz = -Vz - ahead * Az;
            const cp = cx * Yx + cy * Yy + cz * Yz;
            cx -= cp * Yx;
            cy -= cp * Yy;
            cz -= cp * Yz;
            const cl = Math.sqrt(cx * cx + cy * cy + cz * cz) + 1e-6;
            const carried = inPlane * ramp(P.rollsAt[0], P.rollsAt[1], cl);
            // and where the pole is slow, its weight: to the pole's low side
            const falls = P.rollsDown;
            const w = 1 - carried;
            // (spread in the air, to that side all the way)
            const o = 1 - opensBy;
            this.roll(
                state,
                q,
                opensBy * Sx +
                    o * (carried * (cx / cl) + w * (ownX + falls * Yy * Yx)),
                opensBy * Sy +
                    o * (carried * (cy / cl) + w * (ownY - falls * lean)),
                opensBy * Sz +
                    o * (carried * (cz / cl) + w * (ownZ + falls * Yy * Yz)),
                Yx,
                Yy,
                Yz,
                sB,
                cB,
                dying.rolls,
                P.rollsMost * h,
            );
            // held flat only where it trails: going round its pole it is let go
            const trails =
                state[q] * (Ny * Yz - Nz * Yy) +
                state[q + 1] * (Nz * Yx - Nx * Yz) +
                state[q + 2] * (Nx * Yy - Ny * Yx);
            planar *= ramp(0, 0.7, -trails);
            planar = Math.max(planar, opensBy);
            const on = Math.max(inPlane, opensBy);
            ownX += on * (state[q] - ownX);
            ownY += on * (state[q + 1] - ownY);
            ownZ += on * (state[q + 2] - ownZ);
        }
        const flings = P.fling * (1 + planar * P.steady);
        const flingMost = P.flingMost * (1 + 0.5 * planar * P.steady);
        // (wholly or not at all, mostly)
        const stays =
            planar === 0
                ? 0
                : planar === 1
                  ? dying.flat
                  : 1 - Math.exp(-h * P.flat * planar);
        const taut =
            planar *
            Math.max(to[oB + 13] - 1, 0) *
            ramp(P.fast[0], P.fast[1], turn);
        // (not until it is there, or the replays from two starts could be spread
        // to either side)
        if (opensBy > 0) {
            let trails = 0;
            for (let r = 0; r < rows; r++) {
                const i = r * segments * 9;
                trails += state[i] * Sx + state[i + 1] * Sy + state[i + 2] * Sz;
            }
            opensBy *= ramp(0, 0.4, trails / rows);
        }
        const spread = 1 - Math.exp(-h * P.opensWide * opensBy);
        const { pulls, winds } = this;
        // how much the travel has of the air there is, over its own square:
        // the pole's sweep stirs up the rest
        const swept =
            (sq(bTx - mid * bYx - aMx) +
                sq(bTy - mid * bYy - aMy) +
                sq(bTz - mid * bYz - aMz)) /
            (h * h);
        const gust = this.nodes * 9 + 6;
        state[gust] = Math.max(state[gust] * dying.gust, swept - sq(P.calm), 0);
        const pace = vx * vx + vz * vz;
        const travels = 1 / (pace + sq(P.ahead) + P.sweep * state[gust]);
        for (let r = 0; r < rows; r++) {
            const down = (r / (rows - 1)) * H;
            const x = bTx - down * bYx - trunkX;
            const z = bTz - down * bYz - trunkZ;
            let side = cloth.loose
                ? P.ownSide + (P.looseSide - P.ownSide) * inPlane
                : P.ownSide;
            let out = 0;
            if (tall > 0) {
                // out from the performer, from where this strip hangs; and
                // not to its own side through them, right at them
                const far = Math.sqrt(x * x + z * z);
                const at = (-2 * (x * Xx + z * Xz)) / (far + 0.02);
                side *=
                    1 -
                    Math.min(Math.max(at, 0), 1) *
                        ramp(P.through[0], P.through[1], far);
                out = (held * P.away) / Math.sqrt(far * far + 0.04);
            }
            let px = side * ownX + out * x;
            let pz = side * ownZ + out * z;
            // none of it up into the air they travel through, which lays
            // the cloth back along their way
            const into =
                (Math.max(px * vx + pz * vz, 0) + P.back * pace) * travels;
            px -= into * vx;
            pz -= into * vz;
            const py = side * ownY;
            const leaves = planar * (px * Nx + py * Ny + pz * Nz);
            pulls[r * 3] = px - leaves * Nx;
            pulls[r * 3 + 1] = py - leaves * Ny;
            pulls[r * 3 + 2] = pz - leaves * Nz;
            // the air on this strip: against where its part of the sleeve goes
            const at = r / (rows - 1);
            const q = (at + (0.5 - at) * P.together) * H;
            const wx = (bTx - q * bYx - aTx + q * aYx) / h + P.travelAir * vx;
            const wy = (bTy - q * bYy - aTy + q * aYy) / h;
            const wz = (bTz - q * bYz - aTz + q * aYz) / h + P.travelAir * vz;
            const w = Math.sqrt(wx * wx + wy * wy + wz * wz) / P.airSpeed;
            const air = -w / ((1 + w) * P.airSpeed);
            const Fx = gx + air * wx;
            const Fy = gy + air * wy;
            const Fz = gz + air * wz;
            const Fp = Fx * Yx + Fy * Yy + Fz * Yz;
            const g = r * WIND;
            winds[g] = Fx;
            winds[g + 1] = Fy;
            winds[g + 2] = Fz;
            winds[g + 3] = Math.sqrt(Fx * Fx + Fy * Fy + Fz * Fz);
            winds[g + 4] = Fp;
            winds[g + 5] = Fx - Fp * Yx;
            winds[g + 6] = Fy - Fp * Yy;
            winds[g + 7] = Fz - Fp * Yz;
            winds[g + 8] = 1 / (1 + sq(P.limpAir / (w * P.airSpeed + 1e-6)));
        }
        const cushioned = sq(SILK_BODY.trunk[0] * tall + P.cushion + 1e-6);
        const swinging = cloth.loose ? inPlane : 0;
        const carries = P.carried + taut * (1 - P.carried);
        // (a hand in the way bends only cloth that is held in a plane)
        const bends = held < 1 && stays > 0;
        if (bends) this.bendsOf(to, oB, Nx, Ny, Nz);
        for (let k = 0; k < segments; k++) {
            const K = segs[k];
            const rate = K.rate + swinging * (K.looseRate - K.rate);
            const w2 = h * rate * rate;
            const dies = dying.fade[k];
            const goes = carries * (1 - dies);
            const all = 1 / (1 + K.open + (k > 0 ? K.follow : 0) + 2 * P.weave);
            for (let r = 0; r < rows; r++) {
                const i = (r * segments + k) * 9;
                const b = (r * segments + k) * 3;
                const ox = pulls[r * 3];
                const oy = pulls[r * 3 + 1];
                const oz = pulls[r * 3 + 2];
                const g = r * WIND;
                // a spin flings it out from the pole's middle, and it trails its own way round
                const rx = state[i + 6] - Mx;
                const ry = state[i + 7] - My;
                const rz = state[i + 8] - Mz;
                const rw = W2 > 1e-9 ? (rx * Wx + ry * Wy + rz * Wz) / W2 : 0;
                const ux = rx - rw * Wx;
                const uy = ry - rw * Wy;
                const uz = rz - rw * Wz;
                const ul = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-6;
                const load = (W2 * ul) / P.gravity;
                const C = load / Math.sqrt(1 + sq(load / flingMost));
                const out = (C * flings) / ul;
                const back = (-C * P.trail) / (ul * Math.sqrt(W2 + 1e-9));
                const Cx = out * ux + back * (Wy * uz - Wz * uy);
                const Cy = out * uy + back * (Wz * ux - Wx * uz);
                const Cz = out * uz + back * (Wx * uy - Wy * ux);
                const F = winds[g + 3] + Math.sqrt(Cx * Cx + Cy * Cy + Cz * Cz);
                // the body holds it off
                let hold = 0;
                let nx = 0;
                let nz = 0;
                if (tall > 0) {
                    const x = state[i + 6];
                    let y = state[i + 7];
                    const z = state[i + 8];
                    let bx = cB * x - sB * z;
                    let bz = sB * x + cB * z;
                    if (carried) {
                        AT.x = bx;
                        AT.y = y;
                        AT.z = bz;
                        standUp(carry, AT);
                        bx = AT.x;
                        y = AT.y;
                        bz = AT.z;
                    }
                    // (as wide as it is anywhere, and no nearer)
                    if (
                        y < tall + 0.1 &&
                        (carried ? bx * bx + bz * bz : x * x + z * z) <
                            cushioned
                    ) {
                        const A = SILK_BODY.trunk[0] * tall;
                        const D = SILK_BODY.trunk[1] * tall;
                        const size = Math.sqrt(sq(bx / A) + sq(bz / D));
                        const far = Math.sqrt(bx * bx + bz * bz);
                        const clear = size > 1e-6 ? far * (1 - 1 / size) : -D;
                        if (clear < P.cushion) {
                            hold =
                                P.cushionPull *
                                ramp(P.cushion, 0, clear) *
                                ramp(tall + 0.1, tall - 0.1, y);
                            const ex = bx / (A * A);
                            const ez = bz / (D * D);
                            const el =
                                hold / (Math.sqrt(ex * ex + ez * ez) || 1);
                            nx = el * (cB * ex + sB * ez);
                            nz = el * (-sB * ex + cB * ez);
                        }
                    }
                }
                // square to the pole at the sleeve, and open
                const Fp = winds[g + 4];
                const f = 1 / (F + P.slack);
                const own = 1 + P.outdone * ((1 + P.slack) * f - 1);
                let qx = winds[g + 5] * f + own * ox;
                let qy = winds[g + 6] * f + own * oy;
                let qz = winds[g + 7] * f + own * oz;
                const qp = qx * Yx + qy * Yy + qz * Yz;
                qx -= qp * Yx;
                qy -= qp * Yy;
                qz -= qp * Yz;
                const blown = winds[g + 8];
                // (a loose sleeve brings the cloth round to its side in still air too)
                const strays =
                    swinging > 0
                        ? swinging *
                          ramp(
                              0.2,
                              1,
                              1 -
                                  (before[b] * ownX +
                                      before[b + 1] * ownY +
                                      before[b + 2] * ownZ),
                          )
                        : 0;
                const firmly = P.limp + (1 - P.limp) * Math.max(blown, strays);
                const ql =
                    (firmly * K.open) /
                    Math.sqrt(qx * qx + qy * qy + qz * qz + 0.05);
                const sleeve = firmly * K.square * Fp;
                const Fx = (winds[g] - sleeve * Yx) * f;
                const Fy = (winds[g + 1] - sleeve * Yy) * f;
                const Fz = (winds[g + 2] - sleeve * Yz) * f;
                let Tx = Fx + Cx * f + ql * qx + nx;
                let Ty = Fy + Cy * f + ql * qy;
                let Tz = Fz + Cz * f + ql * qz + nz;
                let pull = F * f + K.open + hold;
                if (k > 0) {
                    Tx += K.follow * before[b - 3];
                    Ty += K.follow * before[b - 2];
                    Tz += K.follow * before[b - 1];
                    pull += K.follow;
                }
                const step = segments * 3;
                if (r > 0) {
                    Tx += P.weave * before[b - step];
                    Ty += P.weave * before[b - step + 1];
                    Tz += P.weave * before[b - step + 2];
                    pull += P.weave;
                }
                if (r < rows - 1) {
                    Tx += P.weave * before[b + step];
                    Ty += P.weave * before[b + step + 1];
                    Tz += P.weave * before[b + step + 2];
                    pull += P.weave;
                }
                // the pull turns it, and it swings on: a direction on a ball,
                // so it goes around its pole and never through it
                const dx = before[b];
                const dy = before[b + 1];
                const dz = before[b + 2];
                const firm = (Math.min(pull * all, 1) / pull) * w2;
                const Td = Tx * dx + Ty * dy + Tz * dz;
                // (dying toward the spin, not toward still)
                let sx =
                    (state[i + 3] + firm * (Tx - Td * dx)) * dies +
                    goes * (Wy * dz - Wz * dy);
                let sy =
                    (state[i + 4] + firm * (Ty - Td * dy)) * dies +
                    goes * (Wz * dx - Wx * dz);
                let sz =
                    (state[i + 5] + firm * (Tz - Td * dz)) * dies +
                    goes * (Wx * dy - Wy * dx);
                // (in a fast spin the air by the cloth goes round with it)
                const vsx = sx - taut * (Wy * dz - Wz * dy);
                const vsy = sy - taut * (Wz * dx - Wx * dz);
                const vsz = sz - taut * (Wx * dy - Wy * dx);
                const slows =
                    1 /
                    (1 + (h * (vsx * vsx + vsy * vsy + vsz * vsz)) / P.drag);
                sx *= slows;
                sy *= slows;
                sz *= slows;
                let ex = dx + h * sx;
                let ey = dy + h * sy;
                let ez = dz + h * sz;
                let bent = 0;
                if (stays > 0) {
                    // (what of its swing and its way leaves the plane the pole sweeps dies)
                    const swings = stays * (sx * Nx + sy * Ny + sz * Nz);
                    sx -= swings * Nx;
                    sy -= swings * Ny;
                    sz -= swings * Nz;
                    bent = bends
                        ? (1 - held) * this.bendAt(state, i, to, oB)
                        : 0;
                    const leaves = stays * (dx * Nx + dy * Ny + dz * Nz - bent);
                    ex = dx + h * sx - leaves * Nx;
                    ey = dy + h * sy - leaves * Ny;
                    ez = dz + h * sz - leaves * Nz;
                }
                if (spread > 0) {
                    // (and still around a hand in the way)
                    const around = P.bendWide * bent;
                    ex += spread * (Sx + around * Nx - ex);
                    ey += spread * (Sy + around * Ny - ey);
                    ez += spread * (Sz + around * Nz - ez);
                    // (and its swing goes with the pole's turn, or it would
                    // gather against this until it won)
                    sx += spread * (Wy * dz - Wz * dy - sx);
                    sy += spread * (Wz * dx - Wx * dz - sy);
                    sz += spread * (Wx * dy - Wy * dx - sz);
                }
                let el = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez);
                ex *= el;
                ey *= el;
                ez *= el;
                if (k > 0 && taut > 0) {
                    // a fold opens, toward the segment before it
                    const lx = before[b - 3];
                    const ly = before[b - 2];
                    const lz = before[b - 1];
                    const c = ex * lx + ey * ly + ez * lz;
                    const opens =
                        h *
                        P.unfolds *
                        turn *
                        taut *
                        ramp(-P.folded[0], -P.folded[1], -c);
                    if (opens > 0) {
                        // by way of the outside of the spin, where it is flung
                        const px = lx + ux / ul;
                        const py = ly + uy / ul;
                        const pz = lz + uz / ul;
                        const pe = px * ex + py * ey + pz * ez;
                        let tx = px - pe * ex;
                        let ty = py - pe * ey;
                        let tz = pz - pe * ez;
                        const off = tx * Nx + ty * Ny + tz * Nz;
                        tx -= off * Nx;
                        ty -= off * Ny;
                        tz -= off * Nz;
                        const tl =
                            1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 0.01);
                        tx *= tl;
                        ty *= tl;
                        tz *= tl;
                        // (and what it was folding with is gone)
                        const folds = Math.min(
                            (sx - Wy * dz + Wz * dy) * tx +
                                (sy - Wz * dx + Wx * dz) * ty +
                                (sz - Wx * dy + Wy * dx) * tz,
                            0,
                        );
                        const stops =
                            folds * Math.min(opens / (h * P.unfolds * turn), 1);
                        sx -= stops * tx;
                        sy -= stops * ty;
                        sz -= stops * tz;
                        ex += opens * tx;
                        ey += opens * ty;
                        ez += opens * tz;
                        el = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez);
                        ex *= el;
                        ey *= el;
                        ez *= el;
                    }
                }
                // not along the pole: around it
                const up = ex * Yx + ey * Yy + ez * Yz;
                let ax = ex - up * Yx;
                let ay = ey - up * Yy;
                let az = ez - up * Yz;
                const off = Math.sqrt(ax * ax + ay * ay + az * az);
                let { narrow } = K;
                if (k > 0 && taut > 0 && off < narrow) {
                    // (held flat, it has no way round: where it lies folded
                    // back over the segment before it, it unfolds straight past)
                    const p = before[b - 3] * Yx;
                    const pp = p + before[b - 2] * Yy + before[b - 1] * Yz;
                    const over =
                        ax * (before[b - 3] - pp * Yx) +
                        ay * (before[b - 2] - pp * Yy) +
                        az * (before[b - 1] - pp * Yz);
                    if (over < 0) narrow *= 1 - taut;
                }
                if (off < narrow) {
                    // (toward the side it opens to, the nearer the pole it is)
                    const lean = (narrow - off) / narrow;
                    ax += lean * lean * ox * 0.5;
                    ay += lean * lean * oy * 0.5;
                    az += lean * lean * oz * 0.5;
                    const ap = ax * Yx + ay * Yy + az * Yz;
                    ax -= ap * Yx;
                    ay -= ap * Yy;
                    az -= ap * Yz;
                    const al =
                        1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
                    ax *= al;
                    ay *= al;
                    az *= al;
                    const along =
                        Math.sign(up) * Math.sqrt(1 - narrow * narrow);
                    ex = narrow * ax + along * Yx;
                    ey = narrow * ay + along * Yy;
                    ez = narrow * az + along * Yz;
                    // what it was closing on the pole with is gone
                    const into = (sx * Yx + sy * Yy + sz * Yz) * Math.sign(up);
                    if (into > 0) {
                        sx -= into * Math.sign(up) * Yx;
                        sy -= into * Math.sign(up) * Yy;
                        sz -= into * Math.sign(up) * Yz;
                    }
                }
                // its speed stays across it
                el = sx * ex + sy * ey + sz * ez;
                state[i] = ex;
                state[i + 1] = ey;
                state[i + 2] = ez;
                state[i + 3] = sx - el * ex;
                state[i + 4] = sy - el * ey;
                state[i + 5] = sz - el * ez;
            }
        }

        // laid out from the pole, kept off the body and the ground
        const apart = (H / (rows - 1)) * 1.03;
        const yields = P.yields + swinging * (P.looseYields - P.yields);
        const { grip } = dying;
        this.limbsRead = false;
        // (a hand on the pole is in nobody's way)
        const hands = arms && (this.free[0] > 0 || this.free[1] > 0);
        // no segment is longer than this, however it is pushed
        const longest = 1.1 * whole;
        if (arms) this.ballsOf(to, oB, tall, longest / 2, apart / 2);
        const { balls } = this;
        // and one this far from the upright can't touch the body
        const wide = sq(
            (SILK_BODY.trunk[0] + SILK_LIMBS.headBack) * tall +
                P.skin +
                longest / 2,
        );
        for (let k = 0; k < segments; k++) {
            for (let r = 0; r < rows; r++) {
                const i = (r * segments + k) * 9;
                let ax: number;
                let ay: number;
                let az: number;
                if (k === 0) {
                    const down = (r / (rows - 1)) * H;
                    ax = bTx - down * bYx;
                    ay = bTy - down * bYy;
                    az = bTz - down * bYz;
                } else {
                    ax = state[i - 3];
                    ay = state[i - 2];
                    az = state[i - 1];
                }
                // where it was, over the ground
                const wasX = state[i + 6] - vx * h;
                const wasZ = state[i + 8] - vz * h;
                const wasY = state[i + 7];
                // (as far as the cloth reaches, bent from the segment before)
                const bent =
                    k === 0
                        ? 0
                        : 1 -
                          state[i] * state[i - 9] -
                          state[i + 1] * state[i - 8] -
                          state[i + 2] * state[i - 7];
                const seg = whole * (1 - bent / 12);
                let x = ax + seg * state[i];
                let y = ay + seg * state[i + 1];
                let z = az + seg * state[i + 2];
                let moved = false;
                const { clear } = segs[k];
                if (clear > 0) {
                    // off its own pole, on the side the cloth comes from
                    const qx = x - bTx;
                    const qy = y - bTy;
                    const qz = z - bTz;
                    const up = qx * Yx + qy * Yy + qz * Yz;
                    if (up < 0 && up > -H - cloth.bare) {
                        let nx = qx - up * Yx;
                        let ny = qy - up * Yy;
                        let nz = qz - up * Yz;
                        const off = Math.sqrt(nx * nx + ny * ny + nz * nz);
                        if (off < clear) {
                            const from = (clear - off) / clear;
                            const back =
                                (ax - bTx) * Yx +
                                (ay - bTy) * Yy +
                                (az - bTz) * Yz;
                            nx += from * (ax - bTx - back * Yx);
                            ny += from * (ay - bTy - back * Yy);
                            nz += from * (az - bTz - back * Yz);
                            const nl =
                                1 /
                                (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
                            nx *= nl;
                            ny *= nl;
                            nz *= nl;
                            const ex = bTx + up * Yx + clear * nx - x;
                            const ey = bTy + up * Yy + clear * ny - y;
                            const ez = bTz + up * Yz + clear * nz - z;
                            const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
                            const part = Math.min(1, (P.slides * h) / e);
                            x += part * ex;
                            y += part * ey;
                            z += part * ez;
                            this.stop(state, i, nx, ny, nz);
                            moved = true;
                        }
                    }
                }
                for (let pass = 0; pass < 2; pass++) {
                    let touched = false;
                    let byArms = 0;
                    let byBody = false;
                    if (tall > 0) {
                        const dx = x - ax;
                        const dy = y - ay;
                        const dz = z - az;
                        const mx = 0.5 * (ax + x);
                        const my = 0.5 * (ay + y);
                        const mz = 0.5 * (az + z);
                        const long =
                            dx * dx + dy * dy + dz * dz > longest * longest;
                        if (arms) {
                            const nearL =
                                sq(mx - balls[0]) +
                                    sq(my - balls[1]) +
                                    sq(mz - balls[2]) <
                                balls[3];
                            const nearR =
                                sq(mx - balls[4]) +
                                    sq(my - balls[5]) +
                                    sq(mz - balls[6]) <
                                balls[7];
                            byArms =
                                (long || nearL ? 1 : 0) +
                                (long || nearR ? 2 : 0);
                        }
                        byBody = long || carried || mx * mx + mz * mz < wide;
                    }
                    if (byArms > 0 || byBody) {
                        FROM.x = cB * ax - sB * az;
                        FROM.y = ay;
                        FROM.z = sB * ax + cB * az;
                        OFF.x = cB * x - sB * z;
                        OFF.y = y;
                        OFF.z = sB * x + cB * z;
                        OFF.by = 0;
                        if (byArms > 0)
                            offArms(
                                to,
                                oB,
                                this.limbsAt(to, oB, state, tall),
                                r > 0 ? apart / 2 : 0,
                                r < rows - 1 ? apart / 2 : 0,
                                byArms,
                            );
                        if (byBody || OFF.by > 0) {
                            WAS.x = cB * state[i + 6] - sB * state[i + 8];
                            WAS.y = wasY;
                            WAS.z = sB * state[i + 6] + cB * state[i + 8];
                            if (carried) offCarried(carry, tall, P.skin);
                            else offBody(tall, P.skin);
                        }
                        if (OFF.by > 0) {
                            touched = true;
                            // (no faster than cloth slides around)
                            const part = Math.min(1, (yields * h) / OFF.by);
                            x += part * (cB * OFF.x + sB * OFF.z - x);
                            y += part * (OFF.y - y);
                            z += part * (-sB * OFF.x + cB * OFF.z - z);
                            this.stop(
                                state,
                                i,
                                cB * OFF.nx + sB * OFF.nz,
                                OFF.ny,
                                -sB * OFF.nx + cB * OFF.nz,
                            );
                            const ex = x - ax;
                            const ey = y - ay;
                            const ez = z - az;
                            const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
                            if (e > seg) {
                                x = ax + (ex * seg) / e;
                                y = ay + (ey * seg) / e;
                                z = az + (ez * seg) / e;
                            }
                        }
                    }
                    if (y < P.ground) {
                        touched = true;
                        // it lies out along the ground the way it was going,
                        // its whole length
                        const drop = Math.min(Math.max(ay - P.ground, 0), seg);
                        const reach = Math.sqrt(seg * seg - drop * drop);
                        let lx =
                            x -
                            ax +
                            0.04 * seg * state[i + 3] +
                            0.1 * seg * pulls[r * 3];
                        let lz =
                            z -
                            az +
                            0.04 * seg * state[i + 5] +
                            0.1 * seg * pulls[r * 3 + 2];
                        // and drags: the turf holds what was lying on it
                        if (wasY < P.ground + 0.02) {
                            lx += grip * (wasX - ax - lx);
                            lz += grip * (wasZ - az - lz);
                        }
                        const ll = Math.sqrt(lx * lx + lz * lz) || 1;
                        // (no faster than cloth slides out along it)
                        const ex = ax + (reach * lx) / ll - x;
                        const ez = az + (reach * lz) / ll - z;
                        const e = Math.sqrt(ex * ex + ez * ez) || 1;
                        const part = Math.min(1, (P.spreads * h) / e);
                        x += part * ex;
                        y = P.ground;
                        z += part * ez;
                        this.stop(state, i, 0, 1, 0);
                        state[i + 3] *= 1 - grip;
                        state[i + 5] *= 1 - grip;
                    }
                    if (!touched) break;
                    moved = true;
                }
                if (moved) {
                    const ex = x - ax;
                    const ey = y - ay;
                    const ez = z - az;
                    const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
                    if (e > 1e-6) {
                        state[i] = ex / e;
                        state[i + 1] = ey / e;
                        state[i + 2] = ez / e;
                    }
                }
                state[i + 6] = x;
                state[i + 7] = y;
                state[i + 8] = z;
            }
            // the strips no farther apart than the cloth between them
            for (let r = 1; r < rows; r++) {
                const i = (r * segments + k) * 9;
                const j = i - segments * 9;
                const ex = state[i + 6] - state[j + 6];
                const ey = state[i + 7] - state[j + 7];
                const ez = state[i + 8] - state[j + 8];
                const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
                if (e <= apart) continue;
                const half = (0.5 * (e - apart)) / e;
                state[i + 6] -= half * ex;
                state[i + 7] -= half * ey;
                state[i + 8] -= half * ez;
                state[j + 6] += half * ex;
                state[j + 7] += half * ey;
                state[j + 8] += half * ez;
            }
            // nor any of them longer than it is
            for (let r = 0; r < rows; r++) {
                const i = (r * segments + k) * 9;
                const down = (r / (rows - 1)) * H;
                const ax = k ? state[i - 3] : bTx - down * bYx;
                const ay = k ? state[i - 2] : bTy - down * bYy;
                const az = k ? state[i - 1] : bTz - down * bYz;
                const ex = state[i + 6] - ax;
                const ey = state[i + 7] - ay;
                const ez = state[i + 8] - az;
                const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
                if (e <= whole) continue;
                state[i + 6] = ax + (whole * ex) / e;
                state[i + 7] = ay + (whole * ey) / e;
                state[i + 8] = az + (whole * ez) / e;
            }
            // and that tightening never draws one back into a hand: cloth
            // there has only the hand's side to go to
            if (hands)
                this.offHandsAfter(k, state, to, oB, cB, sB, H, whole, h, tall);
        }
        if (arms) this.sideOf(cloth, to, oB, state);
    }

    /**
     * Takes segment `k` of each strip of `state` back off the free hands, after
     * the strips have been drawn together: a hand reaching up into falling
     * cloth would otherwise end up between two strips, or in one. Only to
     * the hand's side of the cloth, as fast as cloth slides around it.
     */
    // eslint-disable-next-line max-lines-per-function -- its scalars are kept off the heap
    private offHandsAfter(
        k: number,
        state: Float64Array,
        to: Float64Array,
        oB: number,
        cB: number,
        sB: number,
        H: number,
        whole: number,
        h: number,
        tall: number,
    ): void {
        const { rows, segments } = this.net;
        const limbs = this.limbsAt(to, oB, state, tall);
        const apart = (H / (rows - 1)) * 1.03;
        const reach = whole + apart / 2 + SILK_LIMBS.past;
        const nearL = nearSq(limbs, HAND_L, reach);
        const nearR = nearSq(limbs, HAND_R, reach);
        if (nearL < 0 && nearR < 0) return;
        const bTx = cB * to[oB] + sB * to[oB + 2];
        const bTy = to[oB + 1];
        const bTz = -sB * to[oB] + cB * to[oB + 2];
        const bYx = cB * to[oB + 3] + sB * to[oB + 5];
        const bYy = to[oB + 4];
        const bYz = -sB * to[oB + 3] + cB * to[oB + 5];
        for (let r = 0; r < rows; r++) {
            const i = (r * segments + k) * 9;
            const down = (r / (rows - 1)) * H;
            const ax = k ? state[i - 3] : bTx - down * bYx;
            const ay = k ? state[i - 2] : bTy - down * bYy;
            const az = k ? state[i - 1] : bTz - down * bYz;
            let x = state[i + 6];
            let y = state[i + 7];
            let z = state[i + 8];
            OFF.x = cB * x - sB * z;
            OFF.y = y;
            OFF.z = sB * x + cB * z;
            if (far(limbs, HAND_L, nearL) && far(limbs, HAND_R, nearR))
                continue;
            OFF.by = 0;
            FROM.x = cB * ax - sB * az;
            FROM.y = ay;
            FROM.z = sB * ax + cB * az;
            offArms(
                to,
                oB,
                limbs,
                r > 0 ? apart / 2 : 0,
                r < rows - 1 ? apart / 2 : 0,
                3,
                true,
            );
            if (!(OFF.by > 0)) continue;
            // (OFF.by is the larger push; two hands can add up to more)
            const dx = cB * OFF.x + sB * OFF.z - x;
            const dy = OFF.y - y;
            const dz = -sB * OFF.x + cB * OFF.z - z;
            const by = Math.max(OFF.by, Math.sqrt(dx * dx + dy * dy + dz * dz));
            const part = Math.min(1, (SILK_SPRINGS.handYields * h) / by);
            x += part * dx;
            y += part * dy;
            z += part * dz;
            this.stop(
                state,
                i,
                cB * OFF.nx + sB * OFF.nz,
                OFF.ny,
                -sB * OFF.nx + cB * OFF.nz,
            );
            const ex = x - ax;
            const ey = y - ay;
            const ez = z - az;
            const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
            if (e < 1e-6) continue;
            const l = Math.min(e, whole) / e;
            state[i] = ex / e;
            state[i + 1] = ey / e;
            state[i + 2] = ez / e;
            state[i + 6] = ax + l * ex;
            state[i + 7] = ay + l * ey;
            state[i + 8] = az + l * ez;
        }
    }

    /** Writes {@link hands} for the arms at `o` of `to`, and the plane square to `N`. */
    private bendsOf(
        to: Float64Array,
        o: number,
        Nx: number,
        Ny: number,
        Nz: number,
    ): void {
        const { hands, free } = this;
        const c = to[o + 9];
        const s = to[o + 10];
        const nx = c * Nx - s * Nz;
        const nz = s * Nx + c * Nz;
        for (let arm = 0; arm < 2; arm++) {
            const p = o + ARMS + arm * ARM;
            const through =
                (to[p + 9] - to[p]) * nx +
                (to[p + 10] - to[p + 1]) * Ny +
                (to[p + 11] - to[p + 2]) * nz;
            hands[arm * 2] = free[arm];
            hands[arm * 2 + 1] = Math.sign(through);
        }
    }

    /**
     * How far out of the plane its pole sweeps the segment at `i` of `state`
     * bends around a free hand that reaches through it ({@link hands}), the
     * arms as they are at `o` of `to`: the way the hand reaches.
     */
    private bendAt(
        state: Float64Array,
        i: number,
        to: Float64Array,
        o: number,
    ): number {
        const { bend, bends } = SILK_SPRINGS;
        const { hands } = this;
        const c = to[o + 9];
        const s = to[o + 10];
        const x = c * state[i + 6] - s * state[i + 8];
        const z = s * state[i + 6] + c * state[i + 8];
        let most = 0;
        for (let arm = 0; arm < 2; arm++) {
            const p = o + ARMS + arm * ARM;
            const d2 =
                sq(x - to[p + 9]) +
                sq(state[i + 7] - to[p + 10]) +
                sq(z - to[p + 11]);
            if (d2 > BENDS_BY) continue;
            const near =
                hands[arm * 2] * (1 - ramp(bends[1], bends[0], Math.sqrt(d2)));
            if (near <= Math.abs(most)) continue;
            most = near * hands[arm * 2 + 1];
        }
        return bend * most;
    }

    /** What dies away over a step of `h` s. */
    private diesOver(h: number): SilkSprings["dying"] {
        const { dying: d, segs } = this;
        if (d.at === h) return d;
        const P = SILK_SPRINGS;
        d.at = h;
        for (let k = 0; k < segs.length; k++)
            d.fade[k] = Math.exp(-segs[k].fade * h);
        d.gathers = 1 - Math.exp(-h / P.gathers);
        d.gust = Math.exp(-h / P.gust);
        d.grip = 1 - Math.exp(-P.grip * h);
        d.flat = 1 - Math.exp(-h * P.flat);
        d.rolls = 1 - Math.exp(-P.rollsTo * h);
        return d;
    }

    /** The arms' limbs at `oB` of `to` ({@link limbsOf}), worked out once a step, if any of the cloth is near one. */
    private limbsAt(
        to: Float64Array,
        oB: number,
        state: Float64Array,
        tall: number,
    ): Float64Array {
        const { limbs, free } = this;
        if (this.limbsRead) return limbs;
        this.limbsRead = true;
        limbsOf(
            to,
            oB,
            state,
            this.nodes * 9,
            tall,
            SILK_SPRINGS.skin,
            free,
            limbs,
        );
        return limbs;
    }

    /**
     * Writes {@link balls} for the arms at `o` of `to`: a segment reaching
     * `half` m from its middle, and answering for `apart` m of cloth either
     * side, touches nothing of an arm whose ball its middle is outside.
     */
    private ballsOf(
        to: Float64Array,
        o: number,
        tall: number,
        half: number,
        apart: number,
    ): void {
        const { balls } = this;
        const c = to[o + 9];
        const s = to[o + 10];
        const { arm: thick, past } = SILK_LIMBS;
        // (the pole's way up isn't quite a unit long: `apart` is taken twice)
        const room = thick[2] * tall + SILK_SPRINGS.skin + past + 2 * apart;
        for (let arm = 0; arm < 2; arm++) {
            const p = o + ARMS + arm * ARM;
            const x = 0.5 * (to[p] + to[p + 9]);
            const y = 0.5 * (to[p + 1] + to[p + 10]);
            const z = 0.5 * (to[p + 2] + to[p + 11]);
            let most = 0;
            for (let j = p; j < p + ARM; j += 3)
                most = Math.max(
                    most,
                    sq(to[j] - x) + sq(to[j + 1] - y) + sq(to[j + 2] - z),
                );
            const b = arm * 4;
            balls[b] = c * x + s * z;
            balls[b + 1] = y;
            balls[b + 2] = -s * x + c * z;
            balls[b + 3] = sq(Math.sqrt(most) + room + half);
        }
    }

    /** Which hands hold the pole read at `o` of `to`, into {@link free}. */
    private freeHands(cloth: SilkCloth, to: Float64Array, o: number): void {
        const long = cloth.header + cloth.bare;
        // The baked pole axis need not be unit length. Project into the
        // pole's own coordinates before clamping to its tip and butt.
        const ux = to[o + 3];
        const uy = to[o + 4];
        const uz = to[o + 5];
        const lengthSq = ux * ux + uy * uy + uz * uz || 1;
        for (let arm = 0; arm < 2; arm++) {
            const h = o + ARMS + arm * ARM + 9;
            const x = to[h] - to[o];
            const y = to[h + 1] - to[o + 1];
            const z = to[h + 2] - to[o + 2];
            const down = -(x * ux + y * uy + z * uz) / lengthSq;
            const at = Math.min(Math.max(down, 0), long);
            const off = Math.sqrt(
                sq(x + at * ux) + sq(y + at * uy) + sq(z + at * uz),
            );
            const { holds } = SILK_LIMBS;
            this.free[arm] = ramp(holds[0], holds[1], off);
        }
    }

    /** Takes what the segment at `i` was swinging into a surface with out of its speed; the surface faces (nx, ny, nz). */
    private stop(
        state: Float64Array,
        i: number,
        nx: number,
        ny: number,
        nz: number,
    ): void {
        const into = state[i + 3] * nx + state[i + 4] * ny + state[i + 5] * nz;
        if (into >= 0) return;
        state[i + 3] -= into * nx;
        state[i + 4] -= into * ny;
        state[i + 5] -= into * nz;
    }
}
