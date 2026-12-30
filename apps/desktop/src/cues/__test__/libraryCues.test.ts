// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CUE_LIBRARY, cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    carriesAt,
    fitsAt,
    groupsFor,
    isMomentaryValue,
    isTossValue,
    sharedCarry,
    leadCounts,
    leadRoom,
    libraryAlready,
    libraryGroups,
    libraryValues,
    planLibrarySet,
    poseToneOf,
    sharedSettingsAt,
    storedTransition,
    tossCounts,
    tossRotations,
    tossValueFor,
    tossesFor,
    transitionForLead,
    valueKey,
} from "../libraryCues";
import { compileShowCues } from "../showCues";

/** Trumpets 1–2, a snare 3 and guard 4–6, who hold a flag until a cue hands them something else */
const marchers = [
    { id: 1, section: "Trumpet" },
    { id: 2, section: "Trumpet" },
    { id: 3, section: "Snare" },
    { id: 4, section: "Color Guard" },
    { id: 5, section: "Color Guard" },
    { id: 6, section: "Color Guard" },
];
const beats = Array.from({ length: 33 }, (_, i) => ({
    id: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
}));
let nextId = 1;
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: 9,
    value: "builtin:horn.down",
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
const value = (id: string) => cueLibraryValue(`builtin:${id}`)!;
const compiledOf = (cues: DatabaseCue[]) =>
    compileShowCues(marchers, beats, cues).compiled;
/** Guard 6 takes a rifle on count 4, and guard 5 puts the flag down on count 16 */
const HANDED = [
    cue({
        type: "equipment",
        beatId: 16,
        value: "builtin:equipment.none",
        marcherIds: [5],
    }),
    cue({
        type: "equipment",
        beatId: 4,
        value: "builtin:equipment.rifle",
        marcherIds: [6],
    }),
];
const names = (ids: readonly number[]) => ids.join("+");

describe("the library's groups (UI-36)", () => {
    it("lists Position by what is held, in the tab's order, and Posture as one", () => {
        expect(libraryGroups("position").map((g) => g.key)).toEqual([
            "winds",
            "battery",
            "flag",
            "rifle",
            "sabre",
        ]);
        expect(libraryGroups("position")[0]!.values.map((v) => v.id)).toEqual([
            "builtin:horn.up",
            "builtin:horn.down",
            "builtin:horn.trail",
        ]);
        expect(libraryGroups("posture")).toEqual([
            { key: "posture", values: libraryValues("posture") },
        ]);
    });

    it("holds every Position and Posture value of the library, so a new one shows", () => {
        for (const kind of ["position", "posture"] as const) {
            const grouped = libraryGroups(kind).flatMap((g) => g.values);
            expect(new Set(grouped.map((v) => v.id))).toEqual(
                new Set(
                    CUE_LIBRARY.filter((v) => v.type === kind).map((v) => v.id),
                ),
            );
        }
    });

    it("keys a value by its id, for its text, test ids and action", () => {
        expect(valueKey("builtin:horn.up")).toBe("hornUp");
        expect(valueKey("builtin:battery.sticksIn")).toBe("batterySticksIn");
        expect(valueKey("builtin:posture.kneel")).toBe("postureKneel");
        const keys = [
            ...libraryValues("position"),
            ...libraryValues("posture"),
        ].map((v) => valueKey(v.id));
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("offers the groups of what the performers hold on a count", () => {
        const compiled = compiledOf(HANDED);
        const keysAt = (ids: number[], count: number) =>
            groupsFor("position", carriesAt(compiled, ids, count)).map(
                (g) => g.key,
            );
        expect(keysAt([1, 2], 8)).toEqual(["winds"]);
        expect(keysAt([1, 3], 8)).toEqual(["winds", "battery"]);
        expect(keysAt([4, 6], 8)).toEqual(["flag", "rifle"]);
        // Before the rifle is handed over they all hold flags
        expect(keysAt([4, 6], 2)).toEqual(["flag"]);
        // Holding nothing, no group fits
        expect(keysAt([5], 20)).toEqual([]);
        expect(keysAt([4, 5], 20)).toEqual(["flag"]);
        // Posture is the body's: one group, whatever they hold
        expect(
            groupsFor("posture", carriesAt(compiled, [5], 20)).map(
                (g) => g.key,
            ),
        ).toEqual(["posture"]);
    });

    it("fits a Position value only who holds its thing on that count", () => {
        const compiled = compiledOf(HANDED);
        const toss = value("flag.toss1");
        expect(
            [1, 4, 5, 6].filter((id) => fitsAt(compiled, toss, id, 8)),
        ).toEqual([4, 5]);
        expect(fitsAt(compiled, toss, 6, 2)).toBe(true);
        expect(fitsAt(compiled, toss, 5, 20)).toBe(false);
        expect(fitsAt(compiled, value("horn.down"), 1, 2)).toBe(true);
        // Posture fits everyone
        expect(fitsAt(compiled, value("posture.kneel"), 5, 20)).toBe(true);
    });
});

describe("what a set of performers all hold (UI-38)", () => {
    const compiled = compiledOf(HANDED);

    it("is the one thing they hold on that count", () => {
        expect(sharedCarry(compiled, [4, 5], 8)).toBe("flag");
        expect(sharedCarry(compiled, [6], 8)).toBe("rifle");
        expect(sharedCarry(compiled, [1, 2], 8)).toBe("winds");
        expect(sharedCarry(compiled, [3], 8)).toBe("battery");
        // Before guard 6 takes the rifle, all three hold flags
        expect(sharedCarry(compiled, [4, 5, 6], 2)).toBe("flag");
    });

    it("is nothing when they hold different things, hold nothing, or there is no count", () => {
        expect(sharedCarry(compiled, [4, 5, 6], 8)).toBeNull();
        expect(sharedCarry(compiled, [1, 4], 8)).toBeNull();
        // Guard 5 puts the flag down on count 16
        expect(sharedCarry(compiled, [5], 20)).toBeNull();
        expect(sharedCarry(compiled, [4, 5], 20)).toBeNull();
        expect(sharedCarry(compiled, [4], undefined)).toBeNull();
        expect(sharedCarry(compiled, [], 8)).toBeNull();
    });
});

describe("how long a value takes", () => {
    it("tells a toss or spin from a lasting value", () => {
        expect(isMomentaryValue(value("rifle.toss2"))).toBe(true);
        expect(isMomentaryValue(value("flag.dropSpin"))).toBe(true);
        expect(isMomentaryValue(value("horn.down"))).toBe(false);
        expect(isMomentaryValue(value("posture.kneel"))).toBe(false);
    });

    it("gives a toss its own counts unless its cue says", () => {
        expect(tossCounts(value("flag.toss1"), null)).toBe(2);
        expect(tossCounts(value("flag.toss1"), undefined)).toBe(2);
        expect(tossCounts(value("flag.toss1"), 4)).toBe(4);
        expect(tossCounts(value("flag.toss1"), 0)).toBe(1);
    });

    it("counts a change's lead-in as a turn's is: the transition less its landing count", () => {
        // Horns down is a snap by default, a kneel takes two counts before it lands
        expect(leadCounts(value("horn.down"), null)).toBe(0);
        expect(leadCounts(value("posture.kneel"), null)).toBe(2);
        expect(leadCounts(value("horn.down"), 5)).toBe(4);
        expect(leadCounts(value("posture.kneel"), 1)).toBe(0);
        expect(transitionForLead(0)).toBe(1);
        expect(transitionForLead(4)).toBe(5);
        expect(transitionForLead(-3)).toBe(1);
    });

    it("stores no transition where it is the value's own", () => {
        expect(storedTransition(value("horn.down"), 1)).toBeNull();
        expect(storedTransition(value("horn.down"), 5)).toBe(5);
        expect(storedTransition(value("posture.kneel"), 3)).toBeNull();
        expect(storedTransition(value("posture.kneel"), 1)).toBe(1);
        expect(storedTransition(value("posture.kneel"), null)).toBeNull();
    });
});

describe("a value's color", () => {
    it("is plain for each group's home value and for no value", () => {
        expect(poseToneOf("builtin:horn.up")).toBe("pose0");
        expect(poseToneOf("builtin:flag.set")).toBe("pose0");
        expect(poseToneOf("builtin:posture.neutral")).toBe("pose0");
        expect(poseToneOf(null)).toBe("pose0");
    });

    it("is different for every other value of a group", () => {
        for (const kind of ["position", "posture"] as const)
            for (const group of libraryGroups(kind)) {
                const tones = group.values.map((v) => poseToneOf(v.id));
                expect(tones.filter((t) => t === "pose0")).toHaveLength(1);
                expect(new Set(tones).size).toBe(tones.length);
            }
    });
});

describe("what they have already", () => {
    const down = cue({ beatId: 9 });
    const up10 = cue({
        beatId: 17,
        value: "builtin:horn.up",
        settings: { angle: "plus10" },
    });
    const compiled = compiledOf([down, up10]);

    it("is the value a cue set, and the default before any cue", () => {
        const at = (id: string, count: number, ids = [1, 2]) =>
            libraryAlready({
                compiled,
                value: value(id),
                marcherIds: ids,
                count,
            });
        expect(at("horn.up", 4)).toBe(true);
        expect(at("horn.down", 4)).toBe(false);
        expect(at("horn.down", 9)).toBe(true);
        expect(at("horn.up", 20)).toBe(true);
        // Nobody is nobody's
        expect(at("horn.up", 4, [])).toBe(false);
    });

    it("tells the same value set another way apart, defaults filled in", () => {
        const up = value("horn.up");
        const same = (settings: Record<string, unknown>, count: number) =>
            libraryAlready({
                compiled,
                value: up,
                settings,
                marcherIds: [1, 2],
                count,
            });
        expect(same({}, 4)).toBe(true);
        expect(same({ angle: "box" }, 4)).toBe(true);
        expect(same({ angle: "plus10" }, 4)).toBe(false);
        expect(same({ angle: "plus10" }, 20)).toBe(true);
        expect(same({}, 20)).toBe(false);
        expect(
            sharedSettingsAt({
                compiled,
                value: up,
                marcherIds: [1, 2],
                count: 20,
            }),
        ).toEqual({ angle: "plus10" });
        expect(
            sharedSettingsAt({
                compiled,
                value: up,
                marcherIds: [1, 2],
                count: 4,
            }),
        ).toEqual({ angle: "box" });
        // Not everyone has it on count 9
        expect(
            sharedSettingsAt({
                compiled,
                value: up,
                marcherIds: [1, 2],
                count: 9,
            }),
        ).toBeNull();
    });
});

describe("planLibrarySet", () => {
    const set = (
        cues: DatabaseCue[],
        id: string,
        marcherIds: number[],
        over: Partial<Parameters<typeof planLibrarySet>[0]> = {},
    ) =>
        planLibrarySet({
            cues,
            value: value(id),
            marcherIds,
            beatId: 9,
            labelFor: names,
            ...over,
        });

    it("makes a lasting cue with the value's own change, and no length", () => {
        const plan = set([], "posture.kneel", [1, 2]);
        expect(plan.newCues).toEqual([
            {
                type: "posture",
                beatId: 9,
                value: "builtin:posture.kneel",
                settings: {},
                marcherIds: [1, 2],
                label: "1+2",
            },
        ]);
        // A change of the value's own counts is stored as none
        expect(
            set([], "posture.kneel", [1], { transition: 3 }).newCues[0],
        ).not.toHaveProperty("transition");
        expect(
            set([], "posture.kneel", [1], { transition: 1 }).newCues[0],
        ).toMatchObject({ transition: 1 });
        expect(
            set([], "horn.down", [1], { transition: 5 }).newCues[0],
        ).toMatchObject({ transition: 5 });
    });

    it("makes a toss with its own counts, or the counts asked, and no transition", () => {
        const toss = set([], "flag.toss1", [4, 5]).newCues[0]!;
        expect(toss).toMatchObject({ value: "builtin:flag.toss1", length: 2 });
        expect(toss).not.toHaveProperty("transition");
        expect(
            set([], "flag.toss1", [4], { length: 4, transition: 6 }).newCues[0],
        ).toMatchObject({ length: 4 });
        expect(
            set([], "flag.toss1", [4], { length: 4, transition: 6 }).newCues[0],
        ).not.toHaveProperty("transition");
    });

    it("replaces their lasting cue on that count, and leaves the others in it", () => {
        const down = cue({ beatId: 9, marcherIds: [1, 2] });
        const plan = set([down], "horn.trail", [1]);
        expect(plan.modifiedCues).toEqual([
            { id: down.id, marcherIds: [2], label: "2" },
        ]);
        expect(plan.newCues).toHaveLength(1);
        const all = set([down], "horn.trail", [1, 2]);
        expect(all.deletedCueIds).toEqual([down.id]);
    });

    it("joins the cue there that sets the same thing the same way", () => {
        const down = cue({ beatId: 9, marcherIds: [1] });
        expect(set([down], "horn.down", [2])).toEqual({
            deletedCueIds: [],
            newCues: [],
            modifiedCues: [{ id: down.id, marcherIds: [1, 2], label: "1+2" }],
        });
        // Another lead-in is another cue
        expect(
            set([down], "horn.down", [2], { transition: 5 }).newCues,
        ).toHaveLength(1);
        // And other settings
        const up = cue({
            beatId: 9,
            value: "builtin:horn.up",
            marcherIds: [1],
        });
        expect(
            set([up], "horn.up", [2], { settings: { angle: "plus10" } })
                .newCues,
        ).toHaveLength(1);
    });

    it("keeps a toss beside the lasting cue on its count, and swaps another toss", () => {
        const port = cue({
            beatId: 9,
            value: "builtin:flag.port",
            marcherIds: [4, 5],
        });
        const spin = cue({
            beatId: 9,
            value: "builtin:flag.dropSpin",
            length: 2,
            marcherIds: [4, 5],
        });
        const plan = set([port, spin], "flag.toss1", [4, 5], { length: 4 });
        expect(plan.deletedCueIds).toEqual([spin.id]);
        expect(plan.modifiedCues).toEqual([]);
        expect(plan.newCues).toEqual([
            expect.objectContaining({ value: "builtin:flag.toss1", length: 4 }),
        ]);
    });

    it("writes nothing for nobody", () => {
        expect(set([], "horn.down", [])).toEqual({
            deletedCueIds: [],
            newCues: [],
            modifiedCues: [],
        });
    });
});

describe("which values are tosses (UI-38)", () => {
    it("tells a toss from a drop spin and from a lasting value", () => {
        expect(isTossValue(value("flag.toss1"))).toBe(true);
        expect(isTossValue(value("rifle.toss1"))).toBe(true);
        expect(isTossValue(value("rifle.toss2"))).toBe(true);
        expect(isTossValue(value("sabre.toss1"))).toBe(true);
        // A drop spin stays in the hands: momentary, but no toss
        expect(isTossValue(value("flag.dropSpin"))).toBe(false);
        expect(isTossValue(value("rifle.dropSpin"))).toBe(false);
        expect(isTossValue(value("rifle.portArms"))).toBe(false);
        expect(isTossValue(value("posture.kneel"))).toBe(false);
        expect(isTossValue(undefined)).toBe(false);
    });

    it("finds every toss in the library by the rule, none by name", () => {
        // Every momentary Position value is a toss or a drop spin: one added to the library
        // under another name would need this rule looked at
        const momentary = CUE_LIBRARY.filter(isMomentaryValue);
        expect(momentary.map((v) => [v.id, isTossValue(v)])).toEqual([
            ["builtin:flag.dropSpin", false],
            ["builtin:flag.toss1", true],
            ["builtin:rifle.dropSpin", false],
            ["builtin:rifle.toss1", true],
            ["builtin:rifle.toss2", true],
            ["builtin:sabre.toss1", true],
        ]);
    });

    it("reads a toss's turns from the library", () => {
        expect(tossRotations(value("rifle.toss1"))).toBe(1);
        expect(tossRotations(value("rifle.toss2"))).toBe(2);
        expect(tossRotations(value("rifle.dropSpin"))).toBeNull();
        expect(tossRotations(value("horn.down"))).toBeNull();
    });

    it("gives each thing held its own toss, a double only where it has one", () => {
        expect(tossesFor("rifle").map((v) => v.id)).toEqual([
            "builtin:rifle.toss1",
            "builtin:rifle.toss2",
        ]);
        expect(tossesFor("winds")).toEqual([]);
        expect(tossValueFor("flag")?.id).toBe("builtin:flag.toss1");
        expect(tossValueFor("rifle")?.id).toBe("builtin:rifle.toss1");
        expect(tossValueFor("sabre")?.id).toBe("builtin:sabre.toss1");
        expect(tossValueFor("rifle", 2)?.id).toBe("builtin:rifle.toss2");
        // Flags and sabres have no double: they get their single
        expect(tossValueFor("flag", 2)?.id).toBe("builtin:flag.toss1");
        expect(tossValueFor("sabre", 2)?.id).toBe("builtin:sabre.toss1");
        expect(tossValueFor("winds")).toBeUndefined();
        expect(tossValueFor("none")).toBeUndefined();
    });
});

describe("how far back a change can start (leadRoom)", () => {
    const countOf = (beatId: number) => beatId - 1;
    const room = (cues: DatabaseCue[], count: number, ids = [4, 5]) =>
        leadRoom({ cues, type: "position", marcherIds: ids, count, countOf });

    it("is back to the show's start with nothing before it", () => {
        expect(room([], 8)).toBe(8);
    });

    it("stops at a lasting cue's count, and where a toss or spin before it ends", () => {
        const port = cue({
            beatId: 5,
            value: "builtin:flag.port",
            marcherIds: [4, 5],
        });
        expect(room([port], 8)).toBe(4);
        // A toss on count 4 for 2 counts is in the air until count 6
        const toss = cue({
            beatId: 5,
            value: "builtin:flag.toss1",
            length: 2,
            marcherIds: [4, 5],
        });
        expect(room([toss], 8)).toBe(2);
        // The nearest of the two decides
        expect(room([port, toss], 8)).toBe(2);
        // A toss still in the air on the count leaves no room at all
        expect(room([{ ...toss, length: 6 }], 8)).toBe(0);
    });

    it("counts only their own cues of that kind, before the count, the cue itself left out", () => {
        const others = cue({
            beatId: 7,
            value: "builtin:flag.port",
            marcherIds: [6],
        });
        const facing = cue({ beatId: 7, type: "facing", marcherIds: [4] });
        const later = cue({
            beatId: 12,
            value: "builtin:flag.port",
            marcherIds: [4],
        });
        const own = cue({
            beatId: 9,
            value: "builtin:flag.port",
            marcherIds: [4, 5],
        });
        expect(room([others, facing, later, own], 8)).toBe(8);
        expect(
            leadRoom({
                cues: [own],
                type: "position",
                marcherIds: [4, 5],
                count: 10,
                countOf,
                except: own.id,
            }),
        ).toBe(10);
    });
});
