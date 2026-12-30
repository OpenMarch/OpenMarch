import { describe, expect, it } from "vitest";
import {
    CUE_LIBRARY,
    CUE_VALUE_ALIASES,
    cueLibraryValue,
    currentCueValueId,
    defaultCueValue,
} from "../library";
import { values } from "../library/guardFlag";

/**
 * The flag's Position cue ids, in the order `CUE_LIBRARY` lists them. Shows
 * store these ids: never rename or remove one. A new value is a new line
 * here and in `library/guardFlag.ts`, in the same place in both, and
 * touches no other family's file.
 */
const IDS = [
    "builtin:flag.carry",
    "builtin:flag.rightShoulder",
    "builtin:flag.leftShoulder",
    "builtin:flag.frontAngle",
    "builtin:flag.backAngle",
    "builtin:flag.rightAngle",
    "builtin:flag.leftAngle",
    "builtin:flag.flatRight",
    "builtin:flag.flatLeft",
    "builtin:flag.slam",
    "builtin:flag.dropSpin",
    "builtin:flag.pop",
    "builtin:flag.toss",
    "builtin:flag.doubleTime",
    "builtin:flag.cone",
    "builtin:flag.carve",
    "builtin:flag.flutter",
    "builtin:flag.toss45",
    "builtin:flag.overheadFlat",
    "builtin:flag.parallelToss",
];

describe("the flag's cue values", () => {
    it("keep the same ids in the same order", () => {
        expect(values.map((v) => v.id)).toEqual(IDS);
    });
});

describe("the flag's spins", () => {
    it("are momentary: double time and a flutter two counts, a cone and a carve the four counts one takes", () => {
        const length = (id: string) => [
            cueLibraryValue(`builtin:flag.${id}`)?.natural,
            cueLibraryValue(`builtin:flag.${id}`)?.defaultLength,
        ];
        expect(length("doubleTime")).toEqual(["momentary", 2]);
        expect(length("cone")).toEqual(["momentary", 4]);
        expect(length("carve")).toEqual(["momentary", 4]);
        expect(length("flutter")).toEqual(["momentary", 2]);
    });
});

describe("the flag's overhead flat and parallel toss", () => {
    it("the overhead flat is a position, placeable on its own", () => {
        expect(cueLibraryValue("builtin:flag.overheadFlat")).toMatchObject({
            name: "Overhead flat",
            label: "Overhead",
        });
        expect(cueLibraryValue("builtin:flag.overheadFlat")?.natural).not.toBe(
            "momentary",
        );
    });

    it("the parallel toss is momentary, a count long unless its cue says, thrown by a number from 1 to 3", () => {
        const toss = cueLibraryValue("builtin:flag.parallelToss");
        expect(toss).toMatchObject({
            name: "Parallel toss",
            label: "Parallel",
            natural: "momentary",
            defaultLength: 1,
        });
        const turns = toss?.settings?.find((f) => f.key === "turns");
        expect(turns).toMatchObject({ kind: "number", min: 1, max: 3 });
    });
});

describe("the flag's renamed values", () => {
    it("carry is the flag's default position", () => {
        expect(defaultCueValue("position", "flag")).toBe("builtin:flag.carry");
    });

    it("are offered under their new ids only", () => {
        const ids = CUE_LIBRARY.map((v) => v.id);
        expect(ids).not.toContain("builtin:flag.set");
        expect(ids).not.toContain("builtin:flag.port");
    });

    it("still resolve from a show that stored the old ids: set is carry, port is right shoulder", () => {
        expect(CUE_VALUE_ALIASES).toMatchObject({
            "builtin:flag.set": "builtin:flag.carry",
            "builtin:flag.port": "builtin:flag.rightShoulder",
        });
        expect(currentCueValueId("builtin:flag.set")).toBe(
            "builtin:flag.carry",
        );
        expect(cueLibraryValue("builtin:flag.set")?.name).toBe("Carry");
        expect(cueLibraryValue("builtin:flag.port")?.id).toBe(
            "builtin:flag.rightShoulder",
        );
    });

    it("the toss is thrown by its number, 1 to 4, and the single toss a show stored is it", () => {
        const toss = cueLibraryValue("builtin:flag.toss1");
        expect(toss?.id).toBe("builtin:flag.toss");
        expect(toss?.settings).toEqual([
            {
                key: "turns",
                kind: "number",
                default: 1,
                min: 1,
                max: 4,
                whole: true,
            },
        ]);
        expect(cueLibraryValue("builtin:flag.pop")?.settings).toBeUndefined();
        expect(cueLibraryValue("builtin:flag.toss45")?.settings).toEqual(
            toss?.settings,
        );
    });
});
