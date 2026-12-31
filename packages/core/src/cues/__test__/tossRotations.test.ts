import { describe, expect, it } from "vitest";
import { CUE_LIBRARY, cueLibraryValue, cueSettings } from "../library";

const rotationsOf = (id: string) =>
    cueLibraryValue(id)?.settings?.find((field) => field.key === "rotations");

describe("a toss's rotations", () => {
    it("are a number setting of every toss, 1 unless its cue says, up to what the thing can be thrown for", () => {
        expect(rotationsOf("builtin:rifle.toss1")).toEqual({
            key: "rotations",
            kind: "number",
            default: 1,
            min: 1,
            max: 10,
        });
        expect(rotationsOf("builtin:sabre.toss1")).toMatchObject({
            default: 1,
            max: 6,
        });
        expect(rotationsOf("builtin:flag.toss1")).toMatchObject({
            default: 1,
            max: 4,
        });
    });

    it("keep the double a rifle had before rotations were stored: it reads as two", () => {
        const double = cueLibraryValue("builtin:rifle.toss2");
        expect(double).toMatchObject({ natural: "momentary", locked: true });
        expect(cueSettings(double)).toEqual({ rotations: 2 });
        // A cue's own setting wins over the value's
        expect(cueSettings(double, { rotations: 6 })).toEqual({ rotations: 6 });
    });

    it("are not a drop spin's, which stays in the hands", () => {
        expect(rotationsOf("builtin:rifle.dropSpin")).toBeUndefined();
        expect(rotationsOf("builtin:flag.dropSpin")).toBeUndefined();
    });

    it("belong to tosses only: no other value gains the setting", () => {
        const withRotations = CUE_LIBRARY.filter((value) =>
            value.settings?.some((field) => field.key === "rotations"),
        ).map((value) => value.id);
        expect(withRotations).toEqual([
            "builtin:flag.toss1",
            "builtin:rifle.toss1",
            "builtin:rifle.toss2",
            "builtin:sabre.toss1",
        ]);
    });
});
