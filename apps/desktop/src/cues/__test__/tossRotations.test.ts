// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { planCueRevalue } from "../cueChoice";
import { cuesAfterEdit } from "../cuePreview";
import { planCueChange } from "../equipment";
import { libraryWrite, offeredValues, planLibrarySet } from "../libraryCues";
import { libraryCueName, tossName } from "../libraryValueName";
import {
    clampRotations,
    followRotations,
    isOffered,
    isTossValue,
    offeredToss,
    rotationsFor,
    tossFor,
    tossRange,
    tossRotations,
    tossWrite,
} from "../tossRotations";

const value = (id: string) => cueLibraryValue(`builtin:${id}`)!;
const RIFLE = value("rifle.toss1");
const DOUBLE = value("rifle.toss2");
const FLAG = value("flag.toss1");
const SABRE = value("sabre.toss1");
const SPIN = value("rifle.dropSpin");
const names = (ids: readonly number[]) => ids.join("+");
let nextId = 1;
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: 9,
    value: RIFLE.id,
    settings: {},
    length: 2,
    transition: null,
    marcherIds: [5, 6],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
/** A translator with no translations: every name is its English fallback */
const say = (_key: string, fallback: string) => fallback;

describe("how many rotations a toss takes (UI-40)", () => {
    it("is from 1 to what its thing can be thrown for: a rifle 10, a sabre 6, a flag 4", () => {
        expect(tossRange(RIFLE)).toEqual({ min: 1, max: 10 });
        expect(tossRange(SABRE)).toEqual({ min: 1, max: 6 });
        expect(tossRange(FLAG)).toEqual({ min: 1, max: 4 });
        // Anything else has none to set
        expect(tossRange(SPIN)).toEqual({ min: 1, max: 1 });
        expect(tossRange(undefined)).toEqual({ min: 1, max: 1 });
    });

    it("holds a number to that range, as a whole number", () => {
        expect(clampRotations(RIFLE, 10)).toBe(10);
        expect(clampRotations(RIFLE, 14)).toBe(10);
        expect(clampRotations(FLAG, 10)).toBe(4);
        expect(clampRotations(SABRE, 0)).toBe(1);
        expect(clampRotations(RIFLE, 2.6)).toBe(3);
        expect(clampRotations(RIFLE, Number.NaN)).toBe(1);
    });

    it("turns once a count unless told otherwise, up to the most", () => {
        expect(rotationsFor(RIFLE, 10)).toBe(10);
        expect(rotationsFor(RIFLE, 16)).toBe(10);
        expect(rotationsFor(FLAG, 10)).toBe(4);
        expect(rotationsFor(SABRE, 3)).toBe(3);
    });

    it("reads a cue's own rotations, else the value's", () => {
        expect(tossRotations(RIFLE)).toBe(1);
        expect(tossRotations(RIFLE, { rotations: 6 })).toBe(6);
        // A stored number past the most reads as the most
        expect(tossRotations(FLAG, { rotations: 9 })).toBe(4);
        expect(tossRotations(SPIN, { rotations: 3 })).toBeNull();
        expect(tossRotations(undefined)).toBeNull();
    });
});

describe("the one toss each thing has (UI-40)", () => {
    it("offers every value but the old double when adding", () => {
        expect(isOffered(RIFLE)).toBe(true);
        expect(isOffered(DOUBLE)).toBe(false);
        expect(isOffered(SPIN)).toBe(true);
        const offered = offeredValues("position").map((v) => v.id);
        expect(offered).toContain(RIFLE.id);
        expect(offered).not.toContain(DOUBLE.id);
        // One toss for each thing that can be thrown
        expect(
            offeredValues("position")
                .filter(isTossValue)
                .map((v) => v.id),
        ).toEqual([FLAG.id, RIFLE.id, SABRE.id]);
    });

    it("finds a thing's toss by what is held", () => {
        expect(tossFor("flag")).toBe(FLAG);
        expect(tossFor("rifle")).toBe(RIFLE);
        expect(tossFor("sabre")).toBe(SABRE);
        expect(tossFor("winds")).toBeUndefined();
        expect(tossFor("none")).toBeUndefined();
    });

    it("reads an old double as the 2× toss it is", () => {
        expect(tossRotations(DOUBLE)).toBe(2);
        expect(tossRotations(DOUBLE, {})).toBe(2);
        expect(offeredToss(DOUBLE)).toBe(RIFLE);
        expect(offeredToss(RIFLE)).toBe(RIFLE);
        // Not a toss: itself
        expect(offeredToss(SPIN)).toBe(SPIN);
        expect(libraryCueName(DOUBLE.id, {}, say)).toBe("Toss 2×");
        expect(libraryCueName(RIFLE.id, { rotations: 2 }, say)).toBe("Toss 2×");
    });

    it("names a toss by its rotations, and plainly for one", () => {
        expect(tossName(1, say)).toBe("Toss");
        expect(tossName(10, say)).toBe("Toss 10×");
        expect(libraryCueName(RIFLE.id, {}, say)).toBe("Toss");
        expect(libraryCueName(RIFLE.id, { rotations: 10 }, say)).toBe(
            "Toss 10×",
        );
        // Anything else keeps its own name
        expect(libraryCueName(SPIN.id, {}, say)).toBe(SPIN.name);
    });
});

describe("how a toss is stored (UI-40)", () => {
    it("stores the rotations only where they aren't the value's own, and never an old double", () => {
        expect(tossWrite(RIFLE, 1)).toEqual({ value: RIFLE.id, settings: {} });
        expect(tossWrite(RIFLE, 6)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 6 },
        });
        // Past the most is the most
        expect(tossWrite(FLAG, 9)).toEqual({
            value: FLAG.id,
            settings: { rotations: 4 },
        });
        // An old double is written as the one toss with its two
        expect(tossWrite(DOUBLE, 2)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 2 },
        });
        expect(tossWrite(DOUBLE, 5, { rotations: 2, other: "kept" })).toEqual({
            value: RIFLE.id,
            settings: { other: "kept", rotations: 5 },
        });
    });

    it("gives a new toss one rotation a count, unless its rotations are given", () => {
        expect(libraryWrite(RIFLE, {}, 10)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 10 },
        });
        expect(libraryWrite(FLAG, {}, 10)).toEqual({
            value: FLAG.id,
            settings: { rotations: 4 },
        });
        expect(libraryWrite(RIFLE, { rotations: 6 }, 8)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 6 },
        });
        expect(libraryWrite(RIFLE, {}, 1)).toEqual({
            value: RIFLE.id,
            settings: {},
        });
        // An old double asked for by name keeps its two, written as the one toss
        expect(libraryWrite(DOUBLE, {}, 8)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 2 },
        });
        // Anything else is stored as given
        expect(libraryWrite(SPIN, {}, 4)).toEqual({
            value: SPIN.id,
            settings: {},
        });
    });

    it("writes a 10-count rifle toss as a 10×, and a flag's as its most", () => {
        const set = (toss: typeof RIFLE, length: number) =>
            planLibrarySet({
                cues: [],
                value: toss,
                length,
                marcherIds: [5, 6],
                beatId: 9,
                labelFor: names,
            }).newCues[0];
        expect(set(RIFLE, 10)).toMatchObject({
            value: RIFLE.id,
            length: 10,
            settings: { rotations: 10 },
        });
        expect(set(FLAG, 10)).toMatchObject({
            value: FLAG.id,
            length: 10,
            settings: { rotations: 4 },
        });
    });
});

describe("rotations as a toss's counts change (UI-40)", () => {
    const follow = (
        settings: Record<string, unknown>,
        from: number,
        to: number,
        toss = RIFLE,
    ) => followRotations({ value: toss, settings, from, to });

    it("follow the counts while they match them", () => {
        // 6 counts and 6×: made 8 counts it is an 8×, made 4 a 4×
        expect(follow({ rotations: 6 }, 6, 8)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 8 },
        });
        expect(follow({ rotations: 6 }, 6, 4)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 4 },
        });
        // Down to one count the setting is the value's own, and isn't stored
        expect(follow({ rotations: 2 }, 2, 1)).toEqual({
            value: RIFLE.id,
            settings: {},
        });
    });

    it("stay as set once they were set by hand", () => {
        // 8 counts with 6×: someone chose six
        expect(follow({ rotations: 6 }, 8, 10)).toBeNull();
        expect(follow({ rotations: 6 }, 8, 4)).toBeNull();
        // A toss written before rotations were stored: one turn over two counts stays one
        expect(follow({}, 2, 6)).toBeNull();
    });

    it("match at the most too: past it they stay the most, and come back down with the counts", () => {
        // A 12-count rifle toss is a 10×; at 14 it is still 10×, so nothing is written
        expect(follow({ rotations: 10 }, 12, 14)).toBeNull();
        expect(follow({ rotations: 10 }, 12, 8)).toEqual({
            value: RIFLE.id,
            settings: { rotations: 8 },
        });
        expect(follow({ rotations: 4 }, 6, 3, FLAG)).toEqual({
            value: FLAG.id,
            settings: { rotations: 3 },
        });
    });

    it("leave anything that isn't a toss alone", () => {
        expect(
            followRotations({ value: SPIN, settings: {}, from: 2, to: 4 }),
        ).toBeNull();
        expect(
            followRotations({ value: undefined, settings: {}, from: 2, to: 4 }),
        ).toBeNull();
    });

    it("an old double whose counts match is written as the one toss as it follows", () => {
        expect(
            followRotations({ value: DOUBLE, settings: {}, from: 2, to: 5 }),
        ).toEqual({ value: RIFLE.id, settings: { rotations: 5 } });
        // Over four counts it was set apart from its counts: it stays a double
        expect(
            followRotations({ value: DOUBLE, settings: {}, from: 4, to: 5 }),
        ).toBeNull();
    });

    it("is what a change of length writes, in the one write (planCueChange)", () => {
        const change = (toss: DatabaseCue, length: number) => {
            const cues = [toss];
            return cuesAfterEdit(
                cues,
                planCueChange({
                    cues,
                    cueId: toss.id,
                    change: { length },
                    relabelFor: names,
                }),
            )[0];
        };
        // Matched: an edge dragged from 6 to 9 counts leaves a 9×
        expect(
            change(cue({ length: 6, settings: { rotations: 6 } }), 9),
        ).toMatchObject({ length: 9, settings: { rotations: 9 } });
        // Set by hand: 6× over 8 counts made 10 counts is still 6×
        expect(
            change(cue({ length: 8, settings: { rotations: 6 } }), 10),
        ).toMatchObject({ length: 10, settings: { rotations: 6 } });
        // A move to another count changes no rotations
        const moved = cue({ length: 6, settings: { rotations: 6 } });
        expect(
            cuesAfterEdit(
                [moved],
                planCueChange({
                    cues: [moved],
                    cueId: moved.id,
                    change: { beatId: 12 },
                    relabelFor: names,
                }),
            )[0],
        ).toMatchObject({ beatId: 12, length: 6, settings: { rotations: 6 } });
    });
});

describe("changing what a picked cue is (planCueRevalue, UI-40)", () => {
    const revalue = (target: DatabaseCue, to: string) => {
        const cues = [target];
        return cuesAfterEdit(
            cues,
            planCueRevalue(
                cues,
                target,
                { kind: "position", value: to },
                target.marcherIds,
                names,
            ),
        );
    };

    it("makes a spin a toss of its counts, turning once a count", () => {
        const [toss] = revalue(cue({ value: SPIN.id, length: 4 }), RIFLE.id);
        expect(toss).toMatchObject({
            value: RIFLE.id,
            length: 4,
            settings: { rotations: 4 },
        });
    });

    it("makes a toss a spin, and drops its rotations", () => {
        const [spin] = revalue(
            cue({ length: 6, settings: { rotations: 6 } }),
            SPIN.id,
        );
        expect(spin).toMatchObject({ value: SPIN.id, length: 6, settings: {} });
    });
});
