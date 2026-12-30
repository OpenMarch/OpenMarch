/**
 * The shape of each hand of a performer who handles guard equipment
 * (`HandShape`, `core/marchers/hand.ts`), from where the piece lies in it.
 *
 * The holds put a piece's line through the middle of the hand, square to
 * the fingers but turned any way about them, since the bodies' mitts look
 * the same all round. A hand with fingers doesn't, so it is rolled about
 * its fingers' line until the piece lies across its palm. A piece fits two
 * ways round, half a turn apart: a hold that says where its palm faces
 * keeps it, and any other takes the way a forearm reaches ({@link REACH}).
 *
 * Through a move the hand keeps its way round as the piece turns in it, as
 * far as a wrist goes, then opens and takes the piece the other way round
 * ({@link handShapes}). A hand closes just before it has the piece and
 * opens as it lets go.
 */
import * as THREE from "three";
import { GUARD_FAMILIES } from "@/view3d/core/guard";
import { SHOULDER, poseOfHold, turnOfArm } from "@/view3d/core/guard/pose";
import { sectionOf } from "@/view3d/core/guard/section";
import { RIFLE_STATIONS } from "@/view3d/core/instruments/guard";
import type { Hold } from "@/view3d/core/instruments/holds";
import {
    BLADE_HAND,
    BLOCK,
    PALM_HALF,
    type HandShape,
} from "@/view3d/core/marchers/hand";
import type { ArmPose } from "./armPose";

const SWING_FAMILIES: ReadonlySet<string> = new Set([
    "swingFlag",
    "doubleSwingFlag",
]);

type Side = keyof typeof SHOULDER;
export type Hands = Record<Side, HandShape>;
/** A pose of a move, and which hands have the piece in it (`MoveSample`). */
export interface HandSample {
    hold: Hold;
    on: Record<Side, boolean>;
    pose: Pick<ArmPose, "handR" | "handL">;
}

const RAD = Math.PI / 180;
const HALF_TURN = Math.PI;
/** Where the hand's middle grips, meters from the wrist along the fingers. */
const GRIP_Y = 0.075;
/**
 * The middle of the rolls a hand reaches when its hold doesn't say where
 * the palm faces: from the arm's own bend a palm faces up, and a forearm
 * turns it over from there, half a turn, with the thumb up on the way.
 */
const REACH = -96 * RAD;
/** How far either side of the middle a hand rolls before it is past its reach, in a move. */
const REACH_HALF = 100 * RAD;
/** The most a hand tilts to a piece that isn't square to its fingers. */
const MAX_TILT = 25 * RAD;
/** The lift a palm may have: more would break the wrist. */
const MAX_LIFT = 0.028;
/** A swing flag's hand: the pole past the first finger and under the thumb, which is up. */
const WAND_ROLL = -90 * RAD;
/** How near to along the fingers a piece says nothing of the hand's roll. */
const ALONG = 0.8;
/** A rifle's half size along the fingers: as a pole to the first, a whole stock from the second. */
const STOCK_HALF = [0.0135, 0.017];
/** A rifle's butt rests on a palm it is this near to square to and to the end of, meters; how flat that hand is. */
const END_ON = 0.95;
const BUTT_END = RIFLE_STATIONS[0].z + 0.04;
const END_CLOSE = 0.12;

/** Whether `family`'s performers have hands with fingers: the guard's. */
export const handlesEquipment = (family: string | undefined): boolean =>
    family !== undefined && Object.hasOwn(GUARD_FAMILIES, family);

/** How a piece lies in a hand, in the hand bone's frame, the left's mirrored so the palm is toward -X in both. */
interface Lie {
    /** The way the piece runs. */
    along: THREE.Vector3;
    /** Its section's corners about the hand's grip. */
    corners: THREE.Vector3[];
    /** Whether the hold says where the palm faces. */
    palmSet: boolean;
    /** Its end rests on the palm (a rifle's butt). */
    end: boolean;
    /** In line with the arm, a swing flag. */
    wand: boolean;
    rifle: boolean;
}

function lieOf({ hold, pose }: HandSample, side: Side): Lie {
    const inverse = (side === "right" ? pose.handR : pose.handL)
        .clone()
        .invert();
    const mirror = (v: THREE.Vector3) => {
        if (side === "left") v.x = -v.x;
        return v;
    };
    const { origin, bellAxis, capsAxis } = hold.instrument;
    const o = mirror(new THREE.Vector3(...origin).applyMatrix4(inverse));
    const along = mirror(
        new THREE.Vector3(...bellAxis).transformDirection(inverse),
    );
    const up = mirror(
        new THREE.Vector3(...capsAxis).transformDirection(inverse),
    );
    up.addScaledVector(along, -up.dot(along)).normalize();
    const across = new THREE.Vector3().crossVectors(up, along);
    const at = new THREE.Vector3(0, GRIP_Y, 0).sub(o).dot(along);
    const middle = o.addScaledVector(along, at);
    const { top, bottom, half } = sectionOf(hold.family)!(at);
    const corners = [top, bottom].flatMap((y) =>
        [half, -half].map((x) =>
            middle.clone().addScaledVector(up, y).addScaledVector(across, x),
        ),
    );
    const palmSet = turnOfArm(side, hold[side]) !== undefined;
    return {
        along,
        corners,
        palmSet,
        end:
            hold.family === "rifle" &&
            at < BUTT_END &&
            Math.abs(along.x) > END_ON,
        wand: SWING_FAMILIES.has(hold.family),
        rifle: hold.family === "rifle",
    };
}

/** The hand's roll across the piece, one of the two ways round: from -90 to 90 degrees. */
function rollOf({ along }: Lie): number {
    const r = Math.atan2(along.x, along.z);
    return r > HALF_TURN / 2
        ? r - HALF_TURN
        : r <= -HALF_TURN / 2
          ? r + HALF_TURN
          : r;
}
/** The way round nearest `middle` for a roll of `r`. */
const nearest = (r: number, middle: number) =>
    r + HALF_TURN * Math.round((middle - r) / HALF_TURN);
const middleOf = (lie: Lie) => (lie.palmSet ? 0 : REACH);

/** The hand closed on the piece, rolled by `roll`. */
function gripShape(lie: Lie, roll: number): HandShape {
    if (lie.end) return [END_CLOSE, 0, 0, 0];
    const { along, corners } = lie;
    const back = Math.max(
        ...corners.map((p) => p.x * Math.cos(roll) - p.z * Math.sin(roll)),
    );
    const lift = Math.min(MAX_LIFT, Math.max(0, back + PALM_HALF));
    if (lie.wand) return [1, roll, -MAX_TILT, lift];
    const ys = corners.map((p) => p.y);
    const [pole, stock] = STOCK_HALF;
    const long = lie.rifle
        ? ((Math.max(...ys) - Math.min(...ys)) / 2 - pole) / (stock - pole)
        : 0;
    // the way along the piece that is the thumb's side
    const way = Math.sign(along.x * Math.sin(roll) + along.z * Math.cos(roll));
    const tilt = -Math.asin(Math.min(1, Math.max(-1, along.y * way)));
    return [
        1 - (1 - BLOCK) * Math.min(1, Math.max(0, long)),
        roll,
        Math.min(MAX_TILT, Math.max(-MAX_TILT, tilt)),
        lift,
    ];
}

/** A held pose's hands: closed on the piece the way round their arms reach, or flat. */
export function heldHands(sample: HandSample): Hands {
    const hand = (side: Side): HandShape => {
        if (!sample.on[side]) return BLADE_HAND;
        const lie = lieOf(sample, side);
        return gripShape(
            lie,
            lie.wand ? WAND_ROLL : nearest(rollOf(lie), middleOf(lie)),
        );
    };
    return withPair(sample.hold, { right: hand("right"), left: hand("left") });
}
/** A pair of swing flags: the left hand has its own, which the hold doesn't place, held as the right's. */
const withPair = (hold: Hold, hands: Hands): Hands =>
    hold.family === "doubleSwingFlag"
        ? { ...hands, left: [1, WAND_ROLL, -MAX_TILT, PAIR_LIFT] }
        : hands;
const PAIR_LIFT = sectionOf("doubleSwingFlag")!(0).half + PALM_HALF;

/** Samples a hand takes to close before it has the piece, and to open once it lets go. */
const CLOSING = 4;
const OPENING = 5;
/** Samples a free hand takes to roll back in line with its arm, and to roll out to its grip. */
const UNROLLING = 12;
/**
 * Samples either side of a hand's change to the other way round, and how
 * closed it stays then: looser with the other hand on the piece than when
 * it has it alone.
 */
const TURNING = 4;
const TURN_CLOSE = { both: 0.35, alone: 0.6 };
/** What changing the way round costs against being past reach: a radian past it for a quarter count. */
const TURN_COST = 7;

/**
 * Which way round the hand has the piece at each sample of a stretch it
 * holds it for: rolls that follow the piece, past the hand's reach as
 * little and changing over as seldom as they can. The ends `from` and `to`
 * are fixed when given.
 */
function followRolls(
    lies: readonly Lie[],
    from: number | null,
    to: number | null,
): number[] {
    const WAYS = [-2, -1, 0, 1, 2];
    const last = lies.length - 1;
    const roll = (i: number, w: number) =>
        rollOf(lies[i]) + WAYS[w] * HALF_TURN;
    const past = (i: number, w: number) => {
        const r = roll(i, w);
        for (const [at, end] of [
            [0, from],
            [last, to],
        ] as const)
            if (i === at && end !== null && Math.abs(r - end) > 1e-3)
                return Infinity;
        const over = Math.abs(r - middleOf(lies[i])) - REACH_HALF;
        // the least pull to the middle settles what is otherwise even
        return Math.max(0, over) + 1e-4 * Math.abs(over + REACH_HALF);
    };
    const best = [WAYS.map((_, w) => past(0, w))];
    const came: number[][] = [];
    for (let i = 1; i <= last; i++) {
        came.push([]);
        best.push(
            WAYS.map((_, w) => {
                let least = Infinity;
                WAYS.forEach((__, p) => {
                    const turned =
                        Math.abs(roll(i, w) - roll(i - 1, p)) > HALF_TURN / 2;
                    const cost = best[i - 1][p] + (turned ? TURN_COST : 0);
                    if (cost < least) {
                        least = cost;
                        came[i - 1][w] = p;
                    }
                });
                return least + past(i, w);
            }),
        );
    }
    let w = best[last].indexOf(Math.min(...best[last]));
    const out = [roll(last, w)];
    for (let i = last - 1; i >= 0; i--) out.unshift(roll(i, (w = came[i][w])));
    return out;
}

const lerpShape = (a: HandShape, b: HandShape, t: number) =>
    a.map((x, k) => x + (b[k] - x) * t) as unknown as HandShape;
const eased = (t: number) => t * t * (3 - 2 * t);

/** `shapes` evened out over the samples about each, but the first and last as they are. */
const settled = (shapes: readonly HandShape[]): HandShape[] =>
    shapes.map((_, i) => {
        const r = Math.min(SETTLE, i, shapes.length - 1 - i);
        const about = shapes.slice(i - r, i + r + 1);
        return [0, 1, 2, 3].map(
            (k) => about.reduce((sum, s) => sum + s[k], 0) / about.length,
        ) as unknown as HandShape;
    });
const SETTLE = 2;

/** One hand's shape closed on the piece at each sample of a stretch [`a`, `b`] it holds it for. */
function gripped(
    samples: readonly HandSample[],
    side: Side,
    a: number,
    b: number,
): HandShape[] {
    const lies = samples.slice(a, b + 1).map((s) => lieOf(s, side));
    if (lies[0].wand) return lies.map((l) => gripShape(l, WAND_ROLL));
    const pinned = (i: number, at: number) =>
        i === at ? nearest(rollOf(lies[i - a]), middleOf(lies[i - a])) : null;
    // where the piece runs along the fingers, the roll goes from the one before to the one after
    const last = lies.length - 1;
    const sure = lies.flatMap((l, i) =>
        i === 0 || i === last || Math.abs(l.along.y) < ALONG ? [i] : [],
    );
    const followed = followRolls(
        sure.map((i) => lies[i]),
        pinned(a, 0),
        pinned(b, samples.length - 1),
    );
    const rolls = lies.map((_, i) => {
        const k = sure.findIndex((j) => j >= i);
        if (sure[k] === i) return followed[k];
        const t = (i - sure[k - 1]) / (sure[k] - sure[k - 1]);
        return followed[k - 1] + (followed[k] - followed[k - 1]) * t;
    });
    const out = lies.map((l, i) => gripShape(l, rolls[i]));
    for (let i = 1; i < rolls.length; i++) {
        if (Math.abs(rolls[i] - rolls[i - 1]) < HALF_TURN / 2) continue;
        // opens, turns over and closes, but is as it was at the stretch's ends
        const [p, q] = [
            Math.max(0, i - TURNING),
            Math.min(rolls.length - 1, i - 1 + TURNING),
        ];
        const [from, to] = [out[p], out[q]];
        const other = side === "right" ? "left" : "right";
        const alone = samples.slice(a + p, a + q + 1).some((x) => !x.on[other]);
        const loose = TURN_CLOSE[alone ? "alone" : "both"];
        for (let k = p + 1; k < q; k++) {
            const t = (k - p) / (q - p);
            const s = lerpShape(from, to, eased(t));
            const open = Math.sin(Math.PI * t);
            out[k] = [s[0] * (1 - (1 - loose) * open), s[1], s[2], s[3]];
        }
    }
    return settled(out);
}

/** A free hand `gone` samples from the piece it held (or will hold) as `grip`, flat `room` samples from it at most. */
function letGo(
    grip: HandShape,
    gone: number,
    over: number,
    room: number,
): HandShape {
    const left = Math.max(0, 1 - gone / Math.min(over, room));
    const turned = eased(Math.max(0, 1 - gone / Math.min(UNROLLING, room)));
    return [
        grip[0] * left,
        grip[1] * turned,
        grip[2] * turned,
        grip[3] * eased(left),
    ];
}

/**
 * The hands at each sample of a move or change, a sample every 1 /
 * `SAMPLES_PER_COUNT` of a count: at its two ends as the held positions
 * there have them (`heldHands`).
 */
export function handShapes(samples: readonly HandSample[]): Hands[] {
    const last = samples.length - 1;
    const hand = (side: Side): HandShape[] => {
        const out: (HandShape | null)[] = samples.map(() => null);
        const stretches: [number, number][] = [];
        samples.forEach((s, i) => {
            if (!s.on[side]) return;
            const now = stretches[stretches.length - 1];
            if (now?.[1] === i - 1) now[1] = i;
            else stretches.push([i, i]);
        });
        for (const [a, b] of stretches)
            gripped(samples, side, a, b).forEach((s, k) => (out[a + k] = s));
        return out.map((s, i) => {
            if (s) return s;
            const before = stretches.filter(([, b]) => b < i).pop()?.[1];
            const after = stretches.find(([a]) => a > i)?.[0];
            const opened =
                before === undefined
                    ? BLADE_HAND
                    : letGo(
                          out[before]!,
                          i - before,
                          OPENING,
                          (after ?? last) - before,
                      );
            const closing =
                after === undefined
                    ? BLADE_HAND
                    : letGo(
                          out[after]!,
                          after - i,
                          CLOSING,
                          after - (before ?? 0),
                      );
            // a short time off the piece has some of both
            const t =
                before === undefined
                    ? 1
                    : after === undefined
                      ? 0
                      : eased((i - before) / (after - before));
            const s2 = lerpShape(opened, closing, t);
            return [Math.max(opened[0], closing[0]), s2[1], s2[2], s2[3]];
        });
    };
    const [right, left] = [hand("right"), hand("left")];
    return samples.map((s, i) =>
        withPair(s.hold, { right: right[i], left: left[i] }),
    );
}

/** A guard hold's hands at rest in `pose`; null for any other family's, which have none. */
export function handsOfHold(
    hold: Hold,
    pose: HandSample["pose"],
): Hands | undefined {
    if (!handlesEquipment(hold.family)) return undefined;
    return heldHands({ hold, pose, on: poseOfHold(hold).on });
}
