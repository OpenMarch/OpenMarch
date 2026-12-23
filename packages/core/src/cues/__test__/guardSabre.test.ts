import { describe, expect, it } from "vitest";
import { compileCues } from "../compile";
import {
    CUE_LIBRARY,
    cueLibraryValue,
    currentCueValueId,
    defaultCueValue,
} from "../library";
import { TOSS_TURNS, cueSettingNumber } from "../library/define";
import { BLADE_TOSS_TURNS, values } from "../library/guardSabre";

/**
 * The sabre's Position cue ids, in the order `CUE_LIBRARY` lists them. Shows
 * store these ids: never rename or remove one. A new value is a new line
 * here and in `library/guardSabre.ts`, in the same place in both, and
 * touches no other family's file. The single toss became the toss, thrown
 * by its number (owner, 2026-12-12), and "set" became right flat
 * (2026-12-12, modern color guard names); the old ids resolve through
 * `CUE_VALUE_ALIASES`.
 */
const IDS = [
    "builtin:sabre.rightFlat",
    "builtin:sabre.leftFlat",
    "builtin:sabre.vertical",
    "builtin:sabre.dropSpin",
    "builtin:sabre.leftSpin",
    "builtin:sabre.flourish",
    "builtin:sabre.toss",
    "builtin:sabre.bladeToss",
];

describe("the sabre's cue values", () => {
    it("keep the same ids in the same order", () => {
        expect(values.map((v) => v.id)).toEqual(IDS);
    });

    it("name the positions in modern color guard terms", () => {
        expect(
            values
                .filter((v) => v.natural !== "momentary")
                .map((v) => [v.id, v.name, v.label]),
        ).toEqual([
            ["builtin:sabre.rightFlat", "Right flat", "R flat"],
            ["builtin:sabre.leftFlat", "Left flat", "L flat"],
            ["builtin:sabre.vertical", "Vertical", "Vert"],
        ]);
    });

    it("right flat is the sabre's default, and a show that stored set still opens as it", () => {
        expect(defaultCueValue("position", "sabre")).toBe(
            "builtin:sabre.rightFlat",
        );
        expect(CUE_LIBRARY.map((v) => v.id)).not.toContain("builtin:sabre.set");
        expect(currentCueValueId("builtin:sabre.set")).toBe(
            "builtin:sabre.rightFlat",
        );
        expect(cueLibraryValue("builtin:sabre.set")?.id).toBe(
            "builtin:sabre.rightFlat",
        );
    });

    it("compiles a stored set as right flat", () => {
        const compiled = compileCues({
            beats: Array.from({ length: 8 }, (_, i) => ({
                id: 100 + i,
                duration: 0.5,
            })),
            marchers: [{ id: 1, section: "Sabre", carries: "sabre" }],
            cues: [
                {
                    id: 1,
                    type: "position",
                    beatId: 102,
                    value: "builtin:sabre.set",
                    marcherIds: [1],
                },
            ],
            sections: [],
        });
        const values = compiled
            .segments(1, "position")
            .filter((s) => s.kind !== "default")
            .map((s) => s.value);
        expect(values.length).toBeGreaterThan(0);
        expect(new Set(values)).toEqual(new Set(["builtin:sabre.rightFlat"]));
    });

    it("has spins of two counts unless their cue says, which may also last", () => {
        for (const id of ["builtin:sabre.dropSpin", "builtin:sabre.leftSpin"]) {
            const value = cueLibraryValue(id);
            expect(value).toMatchObject({
                natural: "momentary",
                defaultLength: 2,
                fits: ["sabre"],
            });
            expect(value?.locked).toBeUndefined();
        }
    });

    it("has a flourish, momentary and locked, three counts unless its cue says", () => {
        expect(cueLibraryValue("builtin:sabre.flourish")).toMatchObject({
            name: "Sabre flourish",
            label: "Flourish",
            natural: "momentary",
            locked: true,
            defaultLength: 3,
            // shorter than this it has no time for one figure eight
            minLength: 3,
            fits: ["sabre"],
        });
    });

    it("has a hilt toss thrown by its number, 1 to 10, a count long unless its cue says", () => {
        expect(cueLibraryValue("builtin:sabre.toss")).toMatchObject({
            name: "Hilt toss",
            label: "Hilt",
            natural: "momentary",
            locked: true,
            defaultLength: 1,
            settings: [TOSS_TURNS],
        });
        expect(cueLibraryValue("builtin:sabre.toss1")?.id).toBe(
            "builtin:sabre.toss",
        );
    });

    it("has a blade toss thrown by its number, 1 to 3", () => {
        expect(cueLibraryValue("builtin:sabre.bladeToss")).toMatchObject({
            name: "Blade toss",
            label: "Blade",
            natural: "momentary",
            locked: true,
            defaultLength: 1,
            settings: [
                {
                    key: "turns",
                    kind: "number",
                    default: 1,
                    min: 1,
                    max: 3,
                    whole: true,
                },
            ],
        });
        expect(cueSettingNumber(BLADE_TOSS_TURNS, 7)).toBe(3);
        expect(cueSettingNumber(BLADE_TOSS_TURNS, "2")).toBe(2);
        expect(cueSettingNumber(BLADE_TOSS_TURNS, undefined)).toBe(1);
    });
});
