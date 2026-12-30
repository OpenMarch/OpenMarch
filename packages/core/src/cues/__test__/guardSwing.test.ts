import { describe, expect, it } from "vitest";
import { cueLibraryValue, defaultCueValue } from "../library";
import { SWING_TOSS_TURNS, values } from "../library/guardSwing";
import { values as flagValues } from "../library/guardFlag";

/**
 * The swing flags' Position cue ids, in the order `CUE_LIBRARY` lists
 * them: one set for a swing flag and for double swing flags. Shows store
 * these ids: never rename or remove one. A new value is a new line here
 * and in `library/guardSwing.ts`, in the same place in both.
 */
const IDS = [
    "builtin:swing.down45",
    "builtin:swing.up45",
    "builtin:swing.side",
    "builtin:swing.high",
    "builtin:swing.circle",
    "builtin:swing.reverseCircle",
    "builtin:swing.lowSweep",
    "builtin:swing.overTop",
    "builtin:swing.toss",
];

describe("the swing flags' cue values", () => {
    it("keep the same ids in the same order", () => {
        expect(values.map((v) => v.id)).toEqual(IDS);
    });

    it("fit swing flags and nothing else", () => {
        for (const v of values) expect(v.fits).toEqual(["swing"]);
        expect(cueLibraryValue("builtin:equipment.swingFlag")?.holds).toBe(
            "swing",
        );
        expect(
            cueLibraryValue("builtin:equipment.doubleSwingFlag")?.holds,
        ).toBe("swing");
    });

    it("down 45 is a swing flag's default", () => {
        expect(defaultCueValue("position", "swing")).toBe(
            "builtin:swing.down45",
        );
    });

    it("the circles are moves, four counts unless the cue says; the toss is thrown by its number, 1 or 2", () => {
        const moves = values.filter((v) => v.natural === "momentary");
        expect(moves.map((v) => [v.id, v.defaultLength])).toEqual([
            ["builtin:swing.circle", 4],
            ["builtin:swing.reverseCircle", 4],
            ["builtin:swing.lowSweep", 4],
            ["builtin:swing.overTop", 4],
            ["builtin:swing.toss", 1],
        ]);
        expect(SWING_TOSS_TURNS).toMatchObject({
            key: "turns",
            min: 1,
            max: 2,
        });
    });

    it("no 6 ft flag value fits a swing flag", () => {
        for (const v of flagValues) expect(v.fits).not.toContain("swing");
    });
});
