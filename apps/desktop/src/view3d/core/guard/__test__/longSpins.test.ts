// @vitest-environment node
/**
 * A long spin, such as one that keeps on until the next cue, plays the row of
 * a short one with its middle loop over and over (`rowLength`, `rowBehind`).
 * Here the row, read where it is behind, against the whole move.
 */
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import { GUARD_FAMILIES, holdOf, valuePrefixOf, type HoldRef } from "..";
import type { GuardFamilyId } from "../move";
import type { Vec3 } from "../../instruments/mesh";
import { loopsLeftOut, rowBehind, rowLength, sampleMove } from "../sample";

const families = Object.keys(GUARD_FAMILIES) as GuardFamilyId[];
/** The moves a lasting cue may keep on. */
const kept = families.flatMap((family) =>
    Object.values(GUARD_FAMILIES[family].moves).filter(
        (m) => m.kind === "spin" && !cueLibraryValue(`builtin:${m.id}`)?.locked,
    ),
);
const apart = (a: Vec3, b: Vec3) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("a long spin's row", () => {
    it("covers every family's spins", () => {
        expect(new Set(kept.map((m) => valuePrefixOf(m.family)))).toEqual(
            new Set(["flag", "rifle", "sabre", "swing"]),
        );
    });

    for (const move of kept)
        it(`${move.family} ${move.id}: the middle loop repeated is the whole move`, () => {
            const refs = [
                "up",
                ...Object.keys(GUARD_FAMILIES[move.family].positions),
            ] as HoldRef[];
            let worst = 0;
            for (const ref of refs)
                for (const [from, to] of [
                    ["up", ref],
                    [ref, "up"],
                ] as const)
                    for (const length of [40, 41]) {
                        const ends = {
                            nudge: 0,
                            from: holdOf(move.family, from as HoldRef),
                            to: holdOf(move.family, to as HoldRef),
                        };
                        const short = rowLength(move, length);
                        expect(short).toBeLessThan(length);
                        for (let t = 0; t <= length + 1; t += 0.37) {
                            const whole = sampleMove(
                                move,
                                { ...ends, length },
                                t,
                            ).hold;
                            const row = sampleMove(
                                move,
                                { ...ends, length: short },
                                t - rowBehind(move, length, t),
                            ).hold;
                            worst = Math.max(
                                worst,
                                apart(
                                    whole.instrument.origin,
                                    row.instrument.origin,
                                ),
                                apart(
                                    whole.instrument.bellAxis,
                                    row.instrument.bellAxis,
                                ),
                                apart(
                                    whole.instrument.capsAxis,
                                    row.instrument.capsAxis,
                                ),
                                apart(whole.right.wrist, row.right.wrist),
                                apart(whole.left.wrist, row.left.wrist),
                            );
                        }
                    }
            // a hundredth of a millimeter
            expect(worst).toBeLessThan(1e-5);
        });

    it("is no longer for a spin all show than for one of twenty counts", () => {
        for (const move of kept)
            expect(rowLength(move, 400)).toBeLessThan(16 + 2 * move.loop!);
    });

    it("is the move's own for a short spin, and always for a toss", () => {
        for (const move of kept) expect(loopsLeftOut(move, 16)).toBe(0);
        const toss = GUARD_FAMILIES.rifle.moves["rifle.toss"];
        expect(rowLength(toss, 40)).toBe(40);
        expect(rowBehind(toss, 40, 30)).toBe(0);
    });

    it("is the whole move for a spin that fills its cue, whose loops play slower than written", () => {
        const filling = families.flatMap((family) =>
            Object.values(GUARD_FAMILIES[family].moves).filter((m) => m.fills),
        );
        expect(filling.map((m) => m.id).sort()).toEqual([
            "rifle.flourish",
            "sabre.flourish",
        ]);
        for (const move of filling) {
            expect(rowLength(move, 32)).toBe(32);
            expect(rowBehind(move, 32, 20)).toBe(0);
        }
    });
});
