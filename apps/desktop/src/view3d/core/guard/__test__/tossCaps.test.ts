// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import { TOSS_PEAK } from "../arc";
import { GUARD_FAMILIES } from "../index";

/**
 * A toss thrown by its number has its highest number written twice: as the
 * `max` of its cue value's `turns` setting (packages/core, what an editor
 * offers) and as the length of the height table it plays (`air.peaks`, or
 * the rifle's `TOSS_PEAK` without one). The two must agree, for every
 * tossing move of every family.
 */
describe("a numbered toss's highest number", () => {
    const tosses = Object.values(GUARD_FAMILIES).flatMap(({ moves }) =>
        Object.values(moves).filter((m) => m.air?.turns === "setting"),
    );

    it("covers every numbered toss: the flag's three, the rifle's two, the sabre's two and the swing toss, once for a swing flag and once for a pair", () => {
        expect(tosses.map((m) => m.id).sort()).toEqual(
            [
                "flag.parallelToss",
                "flag.toss",
                "flag.toss45",
                "rifle.parallelToss",
                "rifle.toss",
                "sabre.bladeToss",
                "sabre.toss",
                "swing.toss",
                "swing.toss",
            ].sort(),
        );
    });

    it.each(tosses.map((m) => [m.id, m] as const))(
        "%s: the library's maximum is the length of the heights it plays",
        (id, move) => {
            const field = cueLibraryValue(`builtin:${id}`)?.settings?.find(
                (f) => f.key === "turns",
            );
            expect(field?.kind).toBe("number");
            const max = field?.kind === "number" ? field.max : undefined;
            expect(max).toBe((move.air!.peaks ?? TOSS_PEAK).length);
        },
    );
});
