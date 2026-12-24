// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    FOREARM,
    HOLD_STATES,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    hold,
} from "../../instruments/holds";
import { add, dot, mul, sub } from "../../instruments/arm";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import type { MoveKey } from "../move";
import { PALM, palmOf, poseOfKey, turnOfArm } from "../pose";
import { RIFLE_GRIPS } from "../rifle";
import {
    GUARD_FAMILIES,
    guardMoveOf,
    guardPositionOf,
    holdOf,
    valuePrefixOf,
    type GuardFamilyId,
    type HoldRef,
} from "../index";
import { wholeLoopCounts } from "../sample";
import { checkChange, checkMove, movingShare, shortPreps } from "./checkMove";

const dist = (a: Vec3, b: Vec3) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("guard positions", () => {
    it("right flat is the rifle's up, carry and trail (owner, 2026-12-12)", () => {
        const flat = holdOf("rifle", "rifle.rightFlat");
        expect(holdOf("rifle", "up")).toBe(flat);
        for (const state of ["carry", "trail"] as const) {
            const { state: own, ...rest } = hold("rifle", state);
            const { state: _up, ...same } = flat;
            expect(own).toBe(state);
            expect(rest).toEqual(same);
        }
    });

    describe("the rifle's flats, on the line it has always had: level at the waist, butt past the right hip, tip to the performer's left", () => {
        const LENGTH = 0.91;
        const [BUTT, TIP] = [-0.3, 0.61];
        /** How far a wrist is above the rifle's line, along its top. */
        const above = (h: Hold, arm: Hold["right"]) =>
            dot(sub(arm.wrist, h.instrument.origin), h.instrument.capsAxis);
        /** How far up the rifle from the neck a hand's middle is. */
        const along = (h: Hold, arm: Hold["right"]) =>
            dot(
                sub(
                    add(arm.wrist, mul(arm.fingers, PALM)),
                    h.instrument.origin,
                ),
                h.instrument.bellAxis,
            );
        const level = (h: Hold) => {
            expect(Math.abs(h.instrument.bellAxis[1])).toBeLessThan(0.05);
            expect(h.instrument.bellAxis[0]).toBeGreaterThan(0.99); // tip to the performer's left
            expect(h.instrument.capsAxis[1]).toBeGreaterThan(0.99); // top up
            // where port arms had it: the neck in front of the right hip at the waist
            expect(dist(h.instrument.origin, [-0.15, 1.08, 0.22])).toBeLessThan(
                0.03,
            );
            const reach = UPPER_ARM + FOREARM + 1e-3;
            expect(dist(h.right.wrist, SHOULDER_R)).toBeLessThanOrEqual(reach);
            expect(dist(h.left.wrist, SHOULDER_L)).toBeLessThanOrEqual(reach);
        };

        it("right flat: the right hand under at the neck, palm up; the left on top of the edge of the tip, palm down; wrists below elbows", () => {
            const h = holdOf("rifle", "rifle.rightFlat");
            level(h);
            expect(above(h, h.right)).toBeLessThan(-0.02);
            expect(palmOf("right", h.right)[1]).toBeGreaterThan(0.9);
            expect(Math.abs(along(h, h.right))).toBeLessThan(0.01);
            expect(above(h, h.left)).toBeGreaterThan(0.02);
            expect(palmOf("left", h.left)[1]).toBeLessThan(-0.9);
            expect(along(h, h.left)).toBeLessThanOrEqual(TIP);
            expect(along(h, h.left)).toBeGreaterThanOrEqual(TIP - 0.05 - 1e-6);
            expect(h.right.wrist[1]).toBeLessThan(h.right.elbow[1]);
            expect(h.left.wrist[1]).toBeLessThan(h.left.elbow[1]);
        });

        it("left flat: the left hand under a third of the rifle back from the tip, palm up; the right on top of the butt, palm down", () => {
            const h = holdOf("rifle", "rifle.leftFlat");
            level(h);
            expect(h.state).toBe("rifle.leftFlat");
            expect(above(h, h.left)).toBeLessThan(-0.02);
            expect(palmOf("left", h.left)[1]).toBeGreaterThan(0.9);
            expect(along(h, h.left)).toBeCloseTo(TIP - LENGTH / 3, 2);
            expect(above(h, h.right)).toBeGreaterThan(0.02);
            expect(palmOf("right", h.right)[1]).toBeLessThan(-0.9);
            expect(along(h, h.right)).toBeGreaterThan(BUTT);
            expect(along(h, h.right)).toBeLessThan(BUTT + 0.08);
        });

        it("each flat's grips are the toss's: left flat's at its release, and right flat is the position it is caught in", () => {
            const toss = guardMoveOf("builtin:rifle.toss")!;
            const release = toss.keys[toss.keys.length - 1];
            // the grips, whatever way the elbows bend
            const grips = (k: Pick<MoveKey, "right" | "left">) => {
                const { out: _r, ...right } = k.right;
                const { out: _l, ...left } = k.left;
                return { right, left };
            };
            expect(grips(release)).toEqual(grips(RIFLE_GRIPS.leftFlat));
            // and all the way from the dip
            for (const key of toss.keys)
                expect(grips(key)).toEqual(grips(RIFLE_GRIPS.leftFlat));
            expect(toss.ends).toBe("rifle.rightFlat");
        });
    });

    it("vertical stands the rifle up on the center line", () => {
        const h = holdOf("rifle", "rifle.vertical");
        expect(h.instrument.bellAxis[1]).toBeGreaterThan(0.95); // +Z of the piece points up
        expect(Math.abs(h.instrument.origin[0])).toBeLessThan(0.05);
        expect(h.left.wrist[1]).toBeGreaterThan(h.right.wrist[1]);
    });

    it("a position of another family falls back on the family's up", () => {
        expect(holdOf("flag", "rifle.vertical")).toEqual(hold("flag", "up"));
    });

    it("a hold state still names the family's table", () => {
        expect(holdOf("rifle", "carry")).toEqual(hold("rifle", "carry"));
        expect(holdOf("trumpet", "up")).toEqual(hold("trumpet", "up"));
    });

    it("names positions from cue values", () => {
        expect(guardPositionOf("builtin:rifle.vertical")).toBe(
            "rifle.vertical",
        );
        expect(guardPositionOf("builtin:rifle.leftFlat")).toBe(
            "rifle.leftFlat",
        );
        expect(guardPositionOf("builtin:horn.up")).toBeNull();
        expect(guardPositionOf("builtin:rifle.toss1")).toBeNull();
        expect(guardPositionOf(null)).toBeNull();
    });

    it("names the rifle's renamed positions from the ids a show stored before (owner, 2026-12-12)", () => {
        expect(guardPositionOf("builtin:rifle.portArms")).toBe(
            "rifle.rightFlat",
        );
        expect(guardPositionOf("builtin:rifle.present")).toBe("rifle.vertical");
    });

    it("a value naming a key every object inherits is not a position", () => {
        expect(guardPositionOf("builtin:constructor.x")).toBeNull();
        expect(guardPositionOf("builtin:rifle.constructor")).toBeNull();
        expect(guardPositionOf("builtin:toString")).toBeNull();
        expect(holdOf("rifle", "rifle.constructor")).toEqual(
            hold("rifle", "up"),
        );
    });

    it("every hand of every guard position is within reach", () => {
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            for (const [name, h] of Object.entries(
                GUARD_FAMILIES[id].positions,
            )) {
                const reach = UPPER_ARM + FOREARM + 1e-3;
                expect(
                    dist(h.right.wrist, SHOULDER_R),
                    `${name} right`,
                ).toBeLessThanOrEqual(reach);
                expect(
                    dist(h.left.wrist, SHOULDER_L),
                    `${name} left`,
                ).toBeLessThanOrEqual(reach);
            }
        }
    });

    it("each position's hold is its family's, named by its id", () => {
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            const { positions, defaultPosition } = GUARD_FAMILIES[id];
            for (const [name, h] of Object.entries(positions)) {
                expect(name.startsWith(`${valuePrefixOf(id)}.`)).toBe(true);
                expect(h.family).toBe(id);
                // the default position is the family's "up" itself
                expect(h.state).toBe(name === defaultPosition ? "up" : name);
            }
        }
    });
});

describe("changes between guard positions", () => {
    it("every change between two of a family's holds and positions passes the change checks", () => {
        let changes = 0;
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            // the three horn states' holds (up, carry, trail), then the family's positions
            const refs: HoldRef[] = [
                ...HOLD_STATES,
                ...(Object.keys(GUARD_FAMILIES[id].positions) as HoldRef[]),
            ];
            for (const from of refs)
                for (const to of refs) {
                    if (from === to) continue;
                    checkChange(holdOf(id, from), holdOf(id, to));
                    changes++;
                }
        }
        // at least the three holds of each of the three families, each way
        expect(changes).toBeGreaterThanOrEqual(18);
    });
});

describe("guard moves", () => {
    it("a toss or spin value names its move", () => {
        expect(guardMoveOf("builtin:rifle.toss")).toBe(
            GUARD_FAMILIES.rifle.moves["rifle.toss"],
        );
        expect(guardMoveOf("builtin:rifle.toss")?.id).toBe("rifle.toss");
        expect(guardMoveOf("builtin:flag.dropSpin")?.id).toBe("flag.dropSpin");
    });

    it("the single and double toss a show stored play the toss (owner, 2026-12-12)", () => {
        const toss = GUARD_FAMILIES.rifle.moves["rifle.toss"];
        expect(guardMoveOf("builtin:rifle.toss1")).toBe(toss);
        expect(guardMoveOf("builtin:rifle.toss2")).toBe(toss);
    });

    it("a move's end position is one of its family's", () => {
        for (const { positions, moves } of Object.values(GUARD_FAMILIES))
            for (const move of Object.values(moves))
                if (move.ends !== undefined)
                    expect(Object.keys(positions)).toContain(move.ends);
        expect(GUARD_FAMILIES.rifle.moves["rifle.toss"].ends).toBe(
            "rifle.rightFlat",
        );
    });

    it("every move is filed under its own id and family", () => {
        for (const [family, { moves }] of Object.entries(GUARD_FAMILIES))
            for (const [id, move] of Object.entries(moves)) {
                expect(move.id).toBe(id);
                expect(move.family).toBe(family);
                expect(
                    id.startsWith(`${valuePrefixOf(family as GuardFamilyId)}.`),
                ).toBe(true);
            }
    });

    it("every registered move passes the move checks out of each of its family's holds and positions: into its end position, or without one over each and to and from up, a toss with every prep down to its declared least", () => {
        // a family's own test checks more (the lengths its cues use, every pair it has);
        // this is the floor, for a move whose author forgot. A toss plays
        // with its whole prep and the shorter ones down to its least
        // (`shortPreps`): none, unless it declares one (`minPrep`).
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            const { positions, moves } = GUARD_FAMILIES[id];
            const refs: HoldRef[] = [
                ...HOLD_STATES,
                ...(Object.keys(positions) as HoldRef[]),
            ];
            const up = holdOf(id, "up");
            for (const move of Object.values(moves))
                for (const ref of refs) {
                    const under = holdOf(id, ref);
                    if (move.ends !== undefined) {
                        const to = holdOf(id, move.ends as HoldRef);
                        checkMove(move, { from: under, to });
                        continue;
                    }
                    checkMove(move, { from: under, to: under });
                    if (under === up) continue;
                    checkMove(move, { from: up, to: under });
                    checkMove(move, { from: under, to: up });
                }
        }
    });

    it("only the two parallel tosses declare a least prep, and every other toss passes with none", () => {
        const tosses = Object.values(GUARD_FAMILIES).flatMap(({ moves }) =>
            Object.values(moves).filter((m) => m.kind === "toss"),
        );
        expect(
            tosses.filter((m) => m.minPrep !== undefined).map((m) => m.id),
        ).toEqual(["flag.parallelToss", "rifle.parallelToss"]);
        for (const move of tosses) {
            if (move.minPrep !== undefined) {
                // no shorter than its least, and never none
                expect(shortPreps(move)).not.toContain(0);
                expect(move.minPrep).toBeLessThanOrEqual(move.lead);
                continue;
            }
            expect(shortPreps(move)).toContain(0);
            const { positions } = GUARD_FAMILIES[move.family];
            for (const ref of [
                ...HOLD_STATES,
                ...(Object.keys(positions) as HoldRef[]),
            ]) {
                const from = holdOf(move.family, ref);
                const to =
                    move.ends === undefined
                        ? from
                        : holdOf(move.family, move.ends as HoldRef);
                checkMove(move, { from, to, preps: [0] });
            }
        }
    });

    it("every spin and figure, cued for its whole-loop counts between any two of its family's holds and positions, has the piece moving for 80% of the cue at least", () => {
        // `wholeLoopCounts` is what the editor and the planner take a
        // whole turn to need. If a pair stood for part of that (a way at
        // one end and nothing beside it), the number would be a lie.
        // Measured 2026-12-15: 0.93 at worst, and no pair is exempt. The
        // swing flags' circles, 2026-12-19: 392 more pairs.
        let pairs = 0;
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            const { positions, moves } = GUARD_FAMILIES[id];
            const refs: HoldRef[] = [
                ...HOLD_STATES,
                ...(Object.keys(positions) as HoldRef[]),
            ];
            for (const move of Object.values(moves)) {
                if (move.kind !== "spin") continue;
                for (const a of refs)
                    for (const b of refs) {
                        const [from, to] = [holdOf(id, a), holdOf(id, b)];
                        const length = wholeLoopCounts(move, { from, to });
                        expect(length, `${move.id} ${a}>${b}`).toBeGreaterThan(
                            0,
                        );
                        expect(
                            movingShare(move, { from, to, length }),
                            `${move.id} ${a}>${b} at ${length} counts`,
                        ).toBeGreaterThanOrEqual(0.8);
                        pairs++;
                    }
            }
        }
        expect(pairs).toBe(1800);
    });

    it("a position, another kind of value and nothing give null", () => {
        expect(guardMoveOf("builtin:rifle.vertical")).toBeNull();
        expect(guardMoveOf("builtin:rifle.present")).toBeNull();
        expect(guardMoveOf("rifle.toss")).toBeNull();
        expect(guardMoveOf("builtin:trumpet.toss1")).toBeNull();
        expect(guardMoveOf("builtin:rifle.constructor")).toBeNull();
        expect(guardMoveOf("builtin:constructor.toss1")).toBeNull();
        expect(guardMoveOf("builtin:toss1")).toBeNull();
        expect(guardMoveOf("")).toBeNull();
        expect(guardMoveOf(null)).toBeNull();
    });
});

describe("how the registry's hands say their roll", () => {
    it("no position or hold sets a roll a move can't blend from: use handTurn", () => {
        for (const [family, { positions }] of Object.entries(GUARD_FAMILIES))
            for (const [id, h] of [
                // a family's up, carry and trail holds are under moves too
                ...HOLD_STATES.map(
                    (state) =>
                        [state, hold(family as GuardFamilyId, state)] as const,
                ),
                ...Object.entries(positions),
            ])
                for (const side of ["right", "left"] as const) {
                    const arm = h[side];
                    const where = `${family} ${id}, ${side} arm`;
                    // these turn the upper arm off its bend plane, or mean
                    // nothing on a guard piece; a move blends hand turns only
                    expect(
                        arm.upperArm,
                        `${where}: upperArm isn't for guard positions; say the hand's roll with handTurn`,
                    ).toBeUndefined();
                    expect(
                        arm.halfTurn,
                        `${where}: halfTurn turns the upper arm too; use handTurn: 180`,
                    ).toBeUndefined();
                    expect(
                        arm.stick,
                        `${where}: stick isn't for guard positions`,
                    ).toBeUndefined();
                    // a palm more than a quarter turn from the bend plane
                    // makes the arm's own rule turn the upper arm over
                    if (arm.palm)
                        expect(
                            Math.abs(turnOfArm(side, arm)!),
                            `${where}: its palm is over a quarter turn from the bend plane's; use handTurn`,
                        ).toBeLessThan(85);
                }
    });

    it("no hand turns half a turn or more between two keys in a row that it is on the piece at", () => {
        // a turn goes straight from key to key, so half a turn apart is
        // the long way round: the hand would spin through the piece
        let pairs = 0;
        for (const { moves } of Object.values(GUARD_FAMILIES))
            for (const move of Object.values(moves)) {
                const runs: MoveKey[][] = [[...move.keys]];
                // the release and the catch are a toss's air apart: the hands let go between
                if (move.air) runs.push([move.air.catch]);
                for (const keys of runs)
                    for (let i = 1; i < keys.length; i++)
                        for (const side of ["right", "left"] as const) {
                            const [a, b] = [keys[i - 1], keys[i]];
                            if (!("on" in a[side] && "on" in b[side])) continue;
                            const turn = (k: MoveKey) =>
                                poseOfKey(k)[side].roll.handTurn ?? 0;
                            expect(
                                Math.abs(turn(b) - turn(a)),
                                `${move.id}: the ${side} hand between keys ${i - 1} and ${i}`,
                            ).toBeLessThan(180);
                            pairs++;
                        }
            }
        expect(pairs).toBeGreaterThan(4);
    });
});
