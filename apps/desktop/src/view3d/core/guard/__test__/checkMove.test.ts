// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../instruments/mesh";
import { guardMoveById, holdOf } from "../index";
import type { Hold } from "../../instruments/holds";
import type { GuardMove } from "../move";
import { changePose, holdOfPose, poseOfHold, trackPose } from "../pose";
import { changeSample, sampleMove } from "../sample";
import { checkChange, checkMove } from "./checkMove";
import {
    ALONE_SPIN,
    CAUGHT,
    HIGH,
    LEVEL,
    SPIN,
    TOSS,
    tossWith,
} from "./fixtures";

const VERTICAL = holdOf("rifle", "rifle.vertical");
const RIGHT_FLAT = holdOf("rifle", "rifle.rightFlat");
const LEFT_FLAT = holdOf("rifle", "rifle.leftFlat");
const rifle = { from: LEVEL, to: LEVEL };

const level = (origin: Vec3) => ({ ...TOSS.keys[1].piece, origin });
/** The level hold with the rifle's origin at `origin`, hands and all. */
const levelAt = (origin: Vec3): Hold => ({
    ...LEVEL,
    right: { ...LEVEL.right, wrist: origin },
    left: { ...LEVEL.left, wrist: [origin[0] + 0.36, origin[1], origin[2]] },
    instrument: { ...LEVEL.instrument, origin },
});
/** The fixture toss released at `release`. */
const tossAt = (release: Vec3): GuardMove => ({
    ...TOSS,
    keys: [{ ...TOSS.keys[1], piece: level(release) }],
});
/** Out of the level hold, caught level at `caught`. */
const into = (caught: Vec3) => ({ from: LEVEL, to: levelAt(caught) });
const smooth = (u: number) => u * u * (3 - 2 * u);

describe("checkMove", () => {
    it("passes a sound toss between any two positions", () => {
        checkMove(TOSS, rifle);
        checkMove(TOSS, { from: VERTICAL, to: LEVEL });
        checkMove(TOSS, { from: LEVEL, to: VERTICAL });
        checkMove(TOSS, { from: LEVEL, to: CAUGHT });
        checkMove(tossWith({ turns: 2 }), rifle);
        checkMove(tossWith({ turns: "setting", turnSign: -1 }), rifle);
    });

    it("passes a sound spin", () => {
        checkMove(SPIN, rifle);
        checkMove(SPIN, { from: VERTICAL, to: LEVEL });
    });

    it("says which move, length, tempo and count failed", () => {
        const high = tossAt([-0.18, 2.2, 0.3]);
        expect(() => checkMove(high, into([-0.18, 1.2, 0.3]))).toThrow(
            /^test\.toss L=1 0\.25s\/count t=-?\d+\.\d{3}: the right wrist is .* out of reach/,
        );
        // a numbered toss and a short prep are named too
        expect(() =>
            checkMove(
                { ...high, air: { ...high.air!, turns: "setting" } },
                { ...into([-0.18, 1.2, 0.3]), turns: [4], preps: [0.5] },
            ),
        ).toThrow(/^test\.toss L=1 number 4 prep 0\.5 0\.25s\/count t=/);
    });

    it("runs only the lengths it is given", () => {
        expect(() => checkMove(TOSS, { ...rifle, lengths: [] })).not.toThrow();
        const high = tossAt([-0.18, 2.2, 0.3]);
        expect(() =>
            checkMove(high, { ...into([-0.18, 1.2, 0.3]), lengths: [4] }),
        ).toThrow(/^test\.toss L=4 /);
    });

    it("fails a toss whose balance point goes through the head", () => {
        const close = tossAt([-0.18, 1.45, 0.12]);
        expect(() => checkMove(close, into([-0.18, 1.4, 0.12]))).toThrow(
            /inside the head/,
        );
    });

    /** The sampler under test: `sampleMove`, with the rifle's origin put through `shift` while `when`. */
    const shifted =
        (
            when: (t: number, inAir: boolean) => boolean,
            shift: (origin: Vec3) => Vec3,
        ): typeof sampleMove =>
        (move, ctx, t) => {
            const s = sampleMove(move, ctx, t);
            if (!when(t, s.inAir)) return s;
            const { instrument } = s.hold;
            return {
                ...s,
                hold: {
                    ...s.hold,
                    instrument: {
                        ...instrument,
                        origin: shift(instrument.origin),
                    },
                },
            };
        };

    it("fails a piece whose fore-end goes through the head, though its balance point is clear of it", () => {
        // in the air the rifle is at the eyes, its balance point 0.2 m to the right of the head
        const through = shifted(
            (_, inAir) => inAir,
            ([, , z]) => [-0.38, 1.62, z - 0.25],
        );
        expect(() => checkMove(TOSS, { ...rifle, sample: through })).toThrow(
            /the piece is inside the head, 0\.\d+ m up it from its origin/,
        );
    });

    it("fails a piece that is in the torso while it is in the air", () => {
        // in the air the rifle turns 5 cm off the chest
        const tight = shifted(
            (_, inAir) => inAir,
            ([x, y]) => [x, y, 0.05],
        );
        expect(() => checkMove(TOSS, { ...rifle, sample: tight })).toThrow(
            /t=0\.\d{3}: the piece is inside the torso/,
        );
    });

    /** `TOSS` with its dip key `gap` counts before the release, 0.3 m under it. */
    const rushed = (gap: number): GuardMove => ({
        ...TOSS,
        keys: [{ ...TOSS.keys[0], at: -gap }, TOSS.keys[1]],
    });

    it("fails a hand that moves further in one sample than any honest move does", () => {
        // 0.3 m in a twentieth of a count: 0.1 m a sample, where today's fastest hand does 0.06
        expect(() => checkMove(rushed(0.05), rifle)).toThrow(
            /the (right|left) wrist moves 0\.\d{3} m in one sample/,
        );
        // and in a fiftieth the piece is too fast as well
        expect(() => checkMove(rushed(0.02), rifle)).toThrow(
            /moves 0\.\d{3} m in one sample/,
        );
        checkMove(rushed(0.25), rifle);
    });

    it("fails a piece that jumps 3 cm in one sample, slow as it is", () => {
        // the rifle hops forward in its prep, and back a little later
        const hop = shifted(
            (t) => t >= -0.45 && t < -0.4,
            ([x, y, z]) => [x, y, z + 0.03],
        );
        expect(() => checkMove(TOSS, { ...rifle, sample: hop })).toThrow(
            /^test\.toss L=1 0\.25s\/count t=-0\.450: the piece jumps 0\.0[23]\d m/,
        );
    });

    it("fails a piece that turns too far in one sample", () => {
        // level to the performer's left, then 60 degrees up, in a twentieth of a count:
        // 20 degrees a sample, where today's fastest turn is 11.5. Hands by the origin,
        // so they don't go far.
        const a = (60 * Math.PI) / 180;
        const hands = { right: { on: 0 }, left: { on: 0.05 } };
        const swung: GuardMove = {
            ...TOSS,
            keys: [
                { ...TOSS.keys[1], ...hands, at: -0.05 },
                {
                    ...TOSS.keys[1],
                    ...hands,
                    piece: {
                        ...TOSS.keys[1].piece,
                        bellAxis: [Math.cos(a), Math.sin(a), 0],
                        capsAxis: [-Math.sin(a), Math.cos(a), 0],
                    },
                },
            ],
        };
        expect(() => checkMove(swung, rifle)).toThrow(
            /the piece turns 20 degrees in one sample/,
        );
    });

    it("fails a move out of a position with no hand on the piece", () => {
        // the level hold with both hands 0.15 m behind the rifle, at the belly
        const back = (wrist: Vec3): Vec3 => [
            wrist[0],
            wrist[1],
            wrist[2] - 0.15,
        ];
        const off: Hold = {
            ...LEVEL,
            right: { ...LEVEL.right, wrist: back(LEVEL.right.wrist) },
            left: { ...LEVEL.left, wrist: back(LEVEL.left.wrist) },
        };
        expect(() => checkMove(TOSS, { from: off, to: LEVEL })).toThrow(
            /^test\.toss L=1 0\.25s\/count t=-0\.500: no hand is on the piece/,
        );
    });

    it("fails a sampler that says a hand is on the piece while it is in the air", () => {
        const clinging: typeof sampleMove = (move, ctx, t) => {
            const s = sampleMove(move, ctx, t);
            return s.inAir ? { ...s, on: { ...s.on, right: true } } : s;
        };
        expect(() => checkMove(TOSS, { ...rifle, sample: clinging })).toThrow(
            /the right hand is on the piece in the air/,
        );
    });

    it("takes a lead of a count or more: a change of piece inside a prep leaves the move the prep there is", () => {
        // the fixture toss with a count more of prep: it stands in the position a count longer
        checkMove({ ...TOSS, lead: 1.5 }, rifle);
        checkMove(guardMoveById("rifle.toss")!, {
            from: RIGHT_FLAT,
            to: RIGHT_FLAT,
        });
        expect(guardMoveById("rifle.toss")!.lead).toBe(1.5);
    });

    it("fails a lead that is not a length of time", () => {
        expect(() => checkMove({ ...TOSS, lead: -0.5 }, rifle)).toThrow(
            /^test\.toss: its lead is -0\.5: a lead is a number of counts, 0 or more/,
        );
        expect(() => checkMove({ ...TOSS, lead: NaN }, rifle)).toThrow(
            /a lead is a number of counts, 0 or more/,
        );
        expect(() => checkMove({ ...TOSS, lead: Infinity }, rifle)).toThrow(
            /a lead is a number of counts, 0 or more/,
        );
    });

    it("fails a spin inside the torso", () => {
        const inside: GuardMove = {
            ...SPIN,
            keys: SPIN.keys.map((k) => ({
                ...k,
                piece: { ...k.piece, origin: [0, 1.2, 0.05] as Vec3 },
            })),
        };
        expect(() => checkMove(inside, rifle)).toThrow(/inside the torso/);
    });

    it("fails a move that lets go of the piece outside the air", () => {
        const free = {
            wrist: [0.2, 1.0, 0.1] as Vec3,
            fingers: [0, -1, 0] as Vec3,
        };
        const dropped: Hold = {
            ...LEVEL,
            right: { ...LEVEL.right, ...free },
            left: { ...LEVEL.left, ...free },
        };
        expect(() => checkMove(TOSS, { from: LEVEL, to: dropped })).toThrow(
            /^test\.toss into up: the catch position has no hand on the piece/,
        );
    });

    it("fails a hand in line with the piece but a meter past its tip", () => {
        // the rifle is off to the performer's right; the hands hold thin air on its line
        const beyond = { right: { on: 1.3 }, left: { on: 1.66 } };
        const far: GuardMove = {
            ...TOSS,
            keys: [
                {
                    ...TOSS.keys[1],
                    ...beyond,
                    piece: level([-1.48, 1.3, 0.3]),
                },
            ],
        };
        expect(() => checkMove(far, rifle)).toThrow(
            /the (right|left) hand is on the piece by the sample, but its wrist is \d\.\d{3} m from it/,
        );
    });

    it("fails a hand said to be on the piece that is past its end, though the other hand holds it", () => {
        // the right hand is on the fore-end; the left is on the rifle's line 0.4 m past the muzzle
        const hands = { right: { on: 0.3 }, left: { on: 1.0 } };
        const half: GuardMove = {
            ...TOSS,
            keys: [
                {
                    ...TOSS.keys[1],
                    ...hands,
                    piece: level([-0.5, 1.3, 0.3]),
                },
            ],
        };
        expect(() => checkMove(half, rifle)).toThrow(
            /the left hand is on the piece by the sample, but its wrist is \d\.\d{3} m from it/,
        );
    });

    it("fails a toss whose first key is at the start of its lead, where the position before would hide it", () => {
        const masked = {
            ...TOSS,
            keys: [{ ...TOSS.keys[0], at: -TOSS.lead }, TOSS.keys[1]],
        };
        expect(() => checkMove(masked, rifle)).toThrow(
            /^test\.toss: the first key must come after the lead starts/,
        );
        const early = {
            ...TOSS,
            keys: [{ ...TOSS.keys[0], at: -1 }, TOSS.keys[1]],
        };
        expect(() => checkMove(early, rifle)).toThrow(
            /^test\.toss: the first key must come after the lead starts/,
        );
    });

    it("fails a spin with a lead, which the player would ignore", () => {
        expect(() => checkMove({ ...SPIN, lead: 0.5 }, rifle)).toThrow(
            /^test\.spin: a spin has no prep: its lead must be 0/,
        );
    });

    it("fails keys half a turn apart, which could turn either way", () => {
        const coarse = {
            ...SPIN,
            keys: [SPIN.keys[0], SPIN.keys[2], SPIN.keys[4]],
        };
        expect(() => checkMove(coarse, rifle)).toThrow(
            /^test\.spin: keys 0 and 1 are half a turn apart/,
        );
    });

    it("fails a spin whose loop does not close", () => {
        const open = { ...SPIN, keys: SPIN.keys.slice(0, 4), loop: 1.5 };
        expect(() => checkMove(open, rifle)).toThrow(
            /^test\.spin: the loop's last key is not its first/,
        );
    });

    it("fails a catch half a turn round from the release, which could land either way", () => {
        const flipped: Hold = {
            ...LEVEL,
            instrument: { ...LEVEL.instrument, bellAxis: [-1, 0, 0] },
        };
        expect(() => checkMove(TOSS, { from: LEVEL, to: flipped })).toThrow(
            /^test\.toss into up: the catch is half a turn round from the release/,
        );
    });

    it("fails a toss that turns the wrong number of times", () => {
        // the sampler under test throws a 3 when a 2 is asked for: a 3 goes higher, too
        const numbered = tossWith({ turns: "setting" });
        const over: typeof sampleMove = (move, ctx, t) =>
            sampleMove(move, { ...ctx, turns: (ctx.turns ?? 1) + 1 }, t);
        expect(() =>
            checkMove(numbered, { ...rifle, turns: [2], sample: over }),
        ).toThrow(/the balance point is 0\.\d+ m off the arc/);
        // and one that says it turns twice as fast as it does
        const boasting: typeof sampleMove = (move, ctx, t) => {
            const s = sampleMove(move, ctx, t);
            return { ...s, turnRate: s.turnRate * 2 };
        };
        expect(() =>
            checkMove(numbered, { ...rifle, turns: [2], sample: boasting }),
        ).toThrow(/the turn rate is 4, not 2 turns over the air/);
    });

    it("fails turns that are not whole", () => {
        expect(() => checkMove(tossWith({ turns: 1.5 }), rifle)).toThrow(
            /^test\.toss: the turns are not whole/,
        );
    });

    it("fails a toss that is not caught the cue's length after its release", () => {
        // the sampler under test lands a count early
        const early: typeof sampleMove = (move, ctx, t) =>
            sampleMove(move, { ...ctx, length: ctx.length - 1 }, t);
        expect(() =>
            checkMove(TOSS, { ...rifle, lengths: [3], sample: early }),
        ).toThrow(/caught before its click|not the position after/);
    });

    it("fails a piece that comes into the hands faster than it fell: its last step before the catch at its natural length", () => {
        const toss = guardMoveById("rifle.toss")!;
        // a 6 at 0.25 s a count: 7 counts is its natural length
        const check = {
            from: RIGHT_FLAT,
            to: RIGHT_FLAT,
            turns: [6],
            preps: [toss.lead],
            lengths: [7],
        };
        checkMove(toss, check);
        // the sampler under test holds the rifle up and drops it in over the last sample
        const late: typeof sampleMove = (move, ctx, t) => {
            const length = Math.max(1, ctx.length);
            return sampleMove(
                move,
                ctx,
                t > length - 0.1 && t < length - 1 / 60 + 1e-9
                    ? length - 0.1
                    : t,
            );
        };
        expect(() => checkMove(toss, { ...check, sample: late })).toThrow(
            /the piece comes into the hands 0\.\d+ m in its last sample, more than 1\.25 times the 0\.\d+ m of a fall from its peak/,
        );
    });

    it("fails a hand that goes from on top of the rifle to under it through the wood, as a prep did before hands went round (2026-12-12)", () => {
        const toss = guardMoveById("rifle.toss")!;
        const first = toss.keys[0].at;
        // the sampler under test blends out of the position with the hands carried straight across
        const through: typeof sampleMove = (move, ctx, t) => {
            const s = sampleMove(move, ctx, t);
            if (!(t > -move.lead && t < first)) return s;
            const pose = changePose(
                poseOfHold(ctx.from),
                trackPose(move.keys, t),
                smooth((t + move.lead) / (first + move.lead)),
            );
            return { ...s, hold: holdOfPose(pose, ctx.to), on: pose.on };
        };
        const check = { from: RIGHT_FLAT, to: RIGHT_FLAT, preps: [toss.lead] };
        expect(() => checkMove(toss, { ...check, sample: through })).toThrow(
            /^rifle\.toss L=1 number 1 prep 1\.5 0\.25s\/count t=-1\.\d{3}: the (right|left) hand goes from (over|under) the piece to (under|over) it through the piece/,
        );
        checkMove(toss, check);
    });
});

describe("checkChange", () => {
    /** The level hold moved by `by`, hands and all. */
    const moved = (by: Vec3): Hold => {
        const at = (p: Vec3): Vec3 => [
            p[0] + by[0],
            p[1] + by[1],
            p[2] + by[2],
        ];
        return {
            ...LEVEL,
            right: { ...LEVEL.right, wrist: at(LEVEL.right.wrist) },
            left: { ...LEVEL.left, wrist: at(LEVEL.left.wrist) },
            instrument: {
                ...LEVEL.instrument,
                origin: at(LEVEL.instrument.origin),
            },
        };
    };

    it("passes a sound change, each way", () => {
        checkChange(LEVEL, VERTICAL);
        checkChange(VERTICAL, LEVEL);
    });

    it("says which change failed and how far through it", () => {
        // the rifle pushed half a meter further forward than the arms are long
        expect(() => checkChange(LEVEL, moved([0, 0, 0.5]))).toThrow(
            /^rifle up to up u=\d\.\d{3}: the (right|left) wrist is .* out of reach/,
        );
    });

    it("fails a change that takes the piece through the body", () => {
        // from in front of the waist to behind the back
        expect(() => checkChange(LEVEL, moved([0, 0, -0.42]))).toThrow(
            /the piece is inside the torso/,
        );
        // and up in front of the chest into the face
        expect(() => checkChange(LEVEL, moved([0, 0.54, -0.1]))).toThrow(
            /the piece is inside the head/,
        );
    });

    it("fails a hand the sampler says is on the piece when it is not", () => {
        // the sampler under test lifts the right hand off the rifle halfway
        const lifted: Parameters<typeof checkChange>[2] = (from, to, u) => {
            const h = u === 0 ? from : u === 1 ? to : LEVEL;
            const on = { right: true, left: true };
            if (u < 0.4 || u > 0.6) return { hold: h, on };
            const [x, y, z] = h.right.wrist;
            return {
                hold: { ...h, right: { ...h.right, wrist: [x, y + 0.15, z] } },
                on,
            };
        };
        expect(() => checkChange(LEVEL, LEVEL, lifted)).toThrow(
            /the right hand is on the piece by the sample, but its wrist is 0\.150 m from it/,
        );
    });

    it("fails a hand that keeps its face but is reported off the piece: only a hand trading faces may let go", () => {
        // right flat to vertical: neither hand trades faces. The sampler under test says the
        // left hand is off for the middle of it and lets it drift
        const drifting: Parameters<typeof checkChange>[2] = (from, to, u) => {
            const s = changeSample(from, to, u);
            if (!(u > 0.3 && u < 0.7)) return s;
            const [x, y, z] = s.hold.left.wrist;
            return {
                hold: {
                    ...s.hold,
                    left: { ...s.hold.left, wrist: [x, y + 0.2, z] },
                },
                on: { ...s.on, left: false },
            };
        };
        expect(() => checkChange(RIGHT_FLAT, VERTICAL, drifting)).toThrow(
            /u=0\.3\d\d: the left hand holds the piece at both ends on the same face, but the sample has it off/,
        );
        // a hand that does trade faces may be off on its way round
        checkChange(RIGHT_FLAT, LEFT_FLAT);
    });

    it("fails a change that lets go with both hands at once", () => {
        const dropped: Parameters<typeof checkChange>[2] = (from, to, u) => {
            const s = changeSample(from, to, u);
            return u > 0.4 && u < 0.6
                ? { ...s, on: { right: false, left: false } }
                : s;
        };
        // the flats trade both hands, so each may let go: but not both at once
        expect(() => checkChange(RIGHT_FLAT, LEFT_FLAT, dropped)).toThrow(
            /u=0\.4\d\d: a hand holds the piece at both ends, but none has it here/,
        );
    });

    it("fails a change between the rifle's flats that takes the hands through the wood, as every change did before hands went round (2026-12-12)", () => {
        // the sampler under test carries both hands straight from one face to the other
        const through: Parameters<typeof checkChange>[2] = (from, to, u) => {
            if (u <= 0 || u >= 1) return changeSample(from, to, u);
            const pose = changePose(
                poseOfHold(from),
                poseOfHold(to),
                smooth(u),
            );
            return { hold: holdOfPose(pose, to), on: pose.on };
        };
        for (const [from, to] of [
            [RIGHT_FLAT, LEFT_FLAT],
            [LEFT_FLAT, RIGHT_FLAT],
        ])
            expect(() => checkChange(from, to, through)).toThrow(
                /the (right|left) hand goes from (over|under) the piece to (under|over) it through the piece/,
            );
        checkChange(RIGHT_FLAT, LEFT_FLAT);
        checkChange(LEFT_FLAT, RIGHT_FLAT);
    });

    it("fails a hand that trades faces without going a hand's thickness clear of the wood", () => {
        // the sampler under test skips the middle of the change: each hand is on one face, then the other
        const skipped: Parameters<typeof checkChange>[2] = (from, to, u) =>
            changeSample(from, to, u <= 0 ? 0 : u < 1 ? 1 : 1);
        expect(() => checkChange(RIGHT_FLAT, LEFT_FLAT, skipped)).toThrow(
            /without going round, a hand's thickness clear/,
        );
    });
});

describe("a way for when it is the only one", () => {
    const entry = ALONE_SPIN.ways!.positions[0];
    const withEntry = (
        change: Partial<typeof entry>,
        more: Partial<GuardMove> = {},
    ): GuardMove => ({
        ...ALONE_SPIN,
        ...more,
        ways: { ...ALONE_SPIN.ways!, positions: [{ ...entry, ...change }] },
    });
    const check = (move: GuardMove) =>
        checkMove(move, { from: HIGH, to: HIGH, lengths: [2] });

    it("passes as the fixture has it", () => {
        check(ALONE_SPIN);
    });

    it("must meet the loop's own pose at the count it says, inside the loop", () => {
        expect(() =>
            check(
                withEntry({
                    inAlone: { keys: entry.inAlone!.keys, joins: 1.5 },
                }),
            ),
        ).toThrow(/way in 0 alone does not end where it joins the loop/);
        expect(() =>
            check(
                withEntry({ inAlone: { keys: entry.inAlone!.keys, joins: 2 } }),
            ),
        ).toThrow(/must join inside the loop/);
        expect(() =>
            check(
                withEntry({
                    outAlone: { keys: entry.outAlone!.keys, leaves: 0.5 },
                }),
            ),
        ).toThrow(/way out 0 alone does not start where it leaves the loop/);
    });

    it("is not for a spin that enters", () => {
        expect(() => check(withEntry({}, { enters: 0.5 }))).toThrow(
            /only a spin without `enters`/,
        );
    });
});
