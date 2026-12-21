/**
 * A small toss and a small spin for the sampler's own tests. The real
 * moves live in the family files; these only exercise the player.
 */
import { unit } from "../../instruments/arm";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import type { GuardMove, MoveKey } from "../move";
import { holdOfPose, poseOfKey } from "../pose";

const level = (origin: Vec3): Hold["instrument"] => ({
    origin,
    bellAxis: [1, 0, 0], // the tip to the performer's left
    capsAxis: [0, 1, 0],
});
/**
 * A rifle held level at the waist with both hands' wrists on its line, the
 * right at the origin and the left 0.36 m up it, no roll said: the rifle's
 * `up` before right flat (owner, 2026-12-12). The checks' own tests use it,
 * so they test the checks and not the rifle's positions.
 */
export const LEVEL: Hold = {
    family: "rifle",
    state: "up",
    right: {
        elbow: [-0.276, 1.217, 0.033],
        wrist: [-0.15, 1.08, 0.22],
        fingers: unit([0.5, 0, 0.85]),
    },
    left: {
        elbow: [0.301, 1.23, 0.022],
        wrist: [0.21, 1.08, 0.22],
        fingers: unit([-0.5, 0, 0.85]),
    },
    instrument: {
        origin: [-0.15, 1.08, 0.22],
        bellAxis: [1, 0, 0],
        capsAxis: [0, 1, 0],
    },
};

/** Both hands where `LEVEL` has them: the right at the origin, the left 0.36 m up the piece. */
const BOTH = { right: { on: 0 }, left: { on: 0.36 } } as const;

export const RELEASE: Vec3 = [-0.18, 1.3, 0.3];
/** Where `CAUGHT` holds the piece. */
export const CATCH: Vec3 = [-0.18, 1.2, 0.3];
/** A position to catch the test toss in: `LEVEL`, moved to `CATCH`. */
export const CAUGHT: Hold = {
    ...LEVEL,
    state: "rifle.caught" as Hold["state"],
    right: { ...LEVEL.right, wrist: CATCH },
    left: { ...LEVEL.left, wrist: [CATCH[0] + 0.36, CATCH[1], CATCH[2]] },
    instrument: { ...LEVEL.instrument, origin: CATCH },
};
export const DIP: Vec3 = [-0.15, 1.0, 0.25];
export const BALANCE = 0.18;

/** One turn in the toaster plane from a level rifle, half a count of prep, caught in the position after. */
export const TOSS: GuardMove = {
    id: "test.toss",
    family: "rifle",
    kind: "toss",
    lead: 0.5,
    keys: [
        { at: -0.25, piece: level(DIP), ...BOTH },
        { at: 0, piece: level(RELEASE), ...BOTH },
    ],
    air: {
        turns: 1,
        plane: "toaster",
        balance: BALANCE,
        ready: {
            right: { wrist: [-0.2, 1.3, 0.28], fingers: [0, 1, 0] },
            left: { wrist: [0.2, 1.3, 0.28], fingers: [0, 1, 0] },
            head: { pitch: 25, roll: 0 },
        },
    },
};

export const tossWith = (air: Partial<NonNullable<GuardMove["air"]>>) => ({
    ...TOSS,
    air: { ...TOSS.air!, ...air },
});

export const SPIN_CENTER: Vec3 = [0, 1.1, 0.25];
/** A level rifle at the belly, turned `turns` counterclockwise as the performer sees it. */
const spinKey = (at: number, turns: number): MoveKey => {
    const a = 2 * Math.PI * turns;
    return {
        at,
        piece: {
            origin: SPIN_CENTER,
            // from the performer's left (+X) round to down (-Y)
            bellAxis: [Math.cos(a), -Math.sin(a), 0],
            capsAxis: [Math.sin(a), Math.cos(a), 0],
        },
        right: { on: -0.1 },
        left: { on: 0.1 },
    };
};

/**
 * Half a turn per count about the piece's origin, counterclockwise as the
 * performer sees it: the tip goes from the performer's left to down,
 * right, up, and left again over two counts.
 */
export const SPIN: GuardMove = {
    id: "test.spin",
    family: "rifle",
    kind: "spin",
    lead: 0,
    loop: 2,
    plane: "toaster",
    keys: [0, 0.5, 1, 1.5, 2].map((at) => spinKey(at, at / 2)),
};

/** How far above the test spin's center `HIGH` holds the piece. */
const HIGH_UP = 0.25;
/** A key of a way of the test spin: turned `turns` as `spinKey` turns it, `up` of the way from the spin's center to `HIGH`. */
const wayKey = (at: number, turns: number, up: number): MoveKey => {
    const key = spinKey(at, turns);
    return {
        ...key,
        piece: {
            ...key.piece,
            origin: [
                SPIN_CENTER[0],
                SPIN_CENTER[1] + HIGH_UP * up,
                SPIN_CENTER[2],
            ],
        },
    };
};
const WAY_AT = [0, 0.25, 0.5, 0.75, 1];
/**
 * The test spin with a way for one position and no `enters`: out of
 * `HIGH` (the rifle level, a quarter meter above the spin's center) it
 * comes down to the center over a count, turning once, and into `HIGH` it
 * goes back up the same way. The handover is the loop's own first key, so
 * the loops beside a way are the loop's own. Any other position has the
 * quarter-count blend, or with `entersFor` a plain change.
 */
export const WAY_SPIN: GuardMove = {
    ...SPIN,
    id: "test.waySpin",
    ways: {
        positions: [
            {
                in: WAY_AT.map((at) => wayKey(at, at, 1 - at)),
                out: WAY_AT.map((at) => wayKey(at, at, at)),
            },
        ],
        fromHandover: SPIN.keys,
        toHandover: SPIN.keys,
        betweenHandovers: SPIN.keys,
    },
};
/** The position `WAY_SPIN` has a way for: its way in's first key as a hold. */
export const HIGH: Hold = holdOfPose(
    poseOfKey(WAY_SPIN.ways!.positions[0].in[0]),
    { family: "rifle", state: "rifle.high" as Hold["state"] },
);

/**
 * `WAY_SPIN` with a way for when it is the only one: in, down from `HIGH`
 * over a count through the loop's first quarter turn, joining the loop a
 * count into it; out, the loop's last quarter turn going up to `HIGH`,
 * leaving the loop a count into it.
 */
export const ALONE_SPIN: GuardMove = {
    ...WAY_SPIN,
    id: "test.aloneSpin",
    ways: {
        ...WAY_SPIN.ways!,
        positions: [
            {
                ...WAY_SPIN.ways!.positions[0],
                inAlone: {
                    keys: WAY_AT.map((at) => wayKey(at, at / 2, 1 - at)),
                    joins: 1,
                },
                outAlone: {
                    keys: WAY_AT.map((at) => wayKey(at, 0.5 + at / 2, at)),
                    leaves: 1,
                },
            },
        ],
    },
};
