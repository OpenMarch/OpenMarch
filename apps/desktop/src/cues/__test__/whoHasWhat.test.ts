// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    VISIBLE_OFF,
    VISIBLE_ON,
    type CompiledCues,
    type CueInput,
} from "@openmarch/core";
import { compileShowCues } from "../showCues";
import {
    OWN,
    choiceKey,
    equipmentPipsAt,
    NO_POSE,
    posePipsAt,
    idsWith,
    isSplit,
    segmentOn,
    whoHasWhat,
    type HasWhat,
} from "../whoHasWhat";
import type { CueKind } from "../cueChoice";

/**
 * Trumpets 1–4, Tubas 5–8 and a Color Guard 9–12 over 48 counts, and a prop (id 50), which takes
 * Facing and Visible cues but no Equipment.
 */
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
const TRUMPETS = range(1, 4);
const TUBAS = range(5, 8);
const GUARD = range(9, 12);
const PERFORMERS = [...TRUMPETS, ...TUBAS, ...GUARD];
const PROP = 50;
const MARCHERS = PERFORMERS.map((id) => ({
    id,
    section: id <= 4 ? "Trumpet" : id <= 8 ? "Tuba" : "Color Guard",
}));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 48 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];

let nextId = 1;
const cue = (
    type: CueInput["type"],
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<CueInput> = {},
): CueInput => ({
    id: nextId++,
    type,
    beatId: 100 + count,
    value,
    marcherIds,
    ...extra,
});
const FLAG = "builtin:equipment.flag";
const RIFLE = "builtin:equipment.rifle";
const TRUMPET = "builtin:equipment.trumpet";
const NONE = "builtin:equipment.none";
const USUAL = "builtin:equipment.usual";
const BACK = "builtin:facing.back";
const SIDE_1 = "builtin:facing.side1";
const ANGLE = "builtin:facing.angle";

const has = (
    kind: CueKind,
    cues: readonly CueInput[],
    count: number,
    selectedIds: readonly number[] = [],
): HasWhat => {
    const show = compileShowCues(MARCHERS, BEATS, cues, [], new Set([PROP]));
    return whoHasWhat({
        kind,
        compiled: show.compiled,
        cues,
        takers: kind === "equipment" ? PERFORMERS : [...PERFORMERS, PROP],
        selectedIds,
        count,
    });
};
/** Each group as [key, ids] */
const groups = (split: HasWhat) => split.groups.map((g) => [g.key, g.ids]);

describe("whoHasWhat: Equipment", () => {
    it("has everyone on their own instrument in a show with no cue: nothing to tell apart", () => {
        const split = has("equipment", [], 8);
        expect(split.subject).toEqual(PERFORMERS);
        expect(split.selected).toBe(false);
        expect(groups(split)).toEqual([[OWN, PERFORMERS]]);
        expect(isSplit(split)).toBe(false);
        // An unsplit subject gives the chips nothing to count
        expect(idsWith(split, [OWN])).toEqual([]);
    });

    it("counts each performer under what a cue hands them, the largest group first", () => {
        const cues = [
            cue("equipment", 4, FLAG, [1, 2, 9]),
            cue("equipment", 4, RIFLE, [3]),
            cue("equipment", 4, NONE, [5, 6]),
        ];
        const split = has("equipment", cues, 8);
        expect(isSplit(split)).toBe(true);
        expect(groups(split)).toEqual([
            [OWN, [4, 7, 8, 10, 11, 12]],
            [FLAG, [1, 2, 9]],
            [NONE, [5, 6]],
            [RIFLE, [3]],
        ]);
        // The groups are the subject, each performer once
        expect(
            split.groups.flatMap((g) => g.ids).sort((a, b) => a - b),
        ).toEqual(PERFORMERS);
    });

    it("reads the count the playhead is on: before a cue, on it, and after it ends", () => {
        const cues = [cue("equipment", 8, RIFLE, TRUMPETS, { length: 8 })];
        expect(groups(has("equipment", cues, 7))).toEqual([[OWN, PERFORMERS]]);
        expect(idsWith(has("equipment", cues, 8), [RIFLE])).toEqual(TRUMPETS);
        expect(idsWith(has("equipment", cues, 15), [RIFLE])).toEqual(TRUMPETS);
        expect(groups(has("equipment", cues, 16))).toEqual([[OWN, PERFORMERS]]);
    });

    it("counts a cue that says Their own instrument as their own", () => {
        const cues = [
            cue("equipment", 0, RIFLE, TRUMPETS),
            cue("equipment", 16, USUAL, [1, 2]),
        ];
        const split = has("equipment", cues, 20);
        expect(idsWith(split, [OWN])).toEqual([1, 2, ...TUBAS, ...GUARD]);
        expect(idsWith(split, [RIFLE])).toEqual([3, 4]);
    });

    it("counts a performer cued their own section's instrument under that instrument", () => {
        // As their bar in the lane says: a cue hands it to them
        const cues = [cue("equipment", 0, TRUMPET, [1, 5])];
        const split = has("equipment", cues, 4);
        expect(idsWith(split, [TRUMPET])).toEqual([1, 5]);
        expect(idsWith(split, [OWN])).toEqual([2, 3, 4, 6, 7, 8, ...GUARD]);
    });

    it("is about the selected performers only, and leaves a prop out of them", () => {
        const cues = [cue("equipment", 0, FLAG, [1, 2, 5])];
        const split = has("equipment", cues, 4, [...TRUMPETS, PROP]);
        expect(split.selected).toBe(true);
        expect(split.subject).toEqual(TRUMPETS);
        expect(groups(split)).toEqual([
            [FLAG, [1, 2]],
            [OWN, [3, 4]],
        ]);
    });

    it("is about everyone when only a prop is selected: nobody who holds anything", () => {
        const split = has("equipment", [], 4, [PROP]);
        expect(split.selected).toBe(false);
        expect(split.subject).toEqual(PERFORMERS);
    });

    it("gives a chip that stands for a menu the sum of its entries", () => {
        const cues = [
            cue("equipment", 0, FLAG, [9, 10]),
            cue("equipment", 0, RIFLE, [11]),
            cue("equipment", 0, NONE, [12]),
        ];
        const split = has("equipment", cues, 4, GUARD);
        expect(idsWith(split, [FLAG, RIFLE])).toEqual([9, 10, 11]);
        expect(idsWith(split, [FLAG, RIFLE, NONE, OWN])).toEqual(GUARD);
        // A value nobody has counts nobody
        expect(idsWith(split, ["builtin:equipment.sabre", null])).toEqual([]);
    });

    it("keeps equal groups in the subject's order", () => {
        const cues = [
            cue("equipment", 0, RIFLE, [3, 4]),
            cue("equipment", 0, FLAG, [1, 2]),
        ];
        expect(groups(has("equipment", cues, 4, TRUMPETS))).toEqual([
            [FLAG, [1, 2]],
            [RIFLE, [3, 4]],
        ]);
    });
});

describe("whoHasWhat: Facing", () => {
    it("has everyone facing the front before any cue", () => {
        const split = has("facing", [], 8);
        expect(split.subject).toEqual([...PERFORMERS, PROP]);
        expect(groups(split)).toEqual([["front", [...PERFORMERS, PROP]]]);
        expect(isSplit(split)).toBe(false);
    });

    it("counts each of the four directions, and an angle between them by itself", () => {
        const cues = [
            cue("facing", 0, BACK, TRUMPETS),
            cue("facing", 0, SIDE_1, [5, 6]),
            cue("facing", 0, ANGLE, [9], { settings: { degrees: 45 } }),
        ];
        const split = has("facing", cues, 8);
        expect(idsWith(split, ["back"])).toEqual(TRUMPETS);
        expect(idsWith(split, ["side1"])).toEqual([5, 6]);
        expect(idsWith(split, ["side2"])).toEqual([]);
        expect(idsWith(split, ["front"])).toEqual([7, 8, 10, 11, 12, PROP]);
        // The four chips leave the angle out; the readout still names it
        const angle = split.groups.find((g) => g.key === "angle:45");
        expect(angle?.ids).toEqual([9]);
        expect(angle?.degrees).toBe(45);
    });

    it("counts an angle that is one of the four directions under that direction", () => {
        const cues = [
            cue("facing", 0, ANGLE, [1], { settings: { degrees: 180 } }),
            cue("facing", 0, ANGLE, [2], { settings: { degrees: 540 } }),
        ];
        expect(idsWith(has("facing", cues, 4), ["back"])).toEqual([1, 2]);
    });

    it("counts someone mid-turn under where the turn takes them", () => {
        // A turn leads into its cue's count: over counts 13 to 16
        const cues = [cue("facing", 16, BACK, TRUMPETS, { transition: 4 })];
        expect(isSplit(has("facing", cues, 12))).toBe(false);
        expect(idsWith(has("facing", cues, 14), ["back"])).toEqual(TRUMPETS);
        expect(idsWith(has("facing", cues, 20), ["back"])).toEqual(TRUMPETS);
    });

    it("takes a selected prop with the performers", () => {
        const cues = [cue("facing", 0, BACK, [PROP])];
        const split = has("facing", cues, 4, [1, PROP]);
        expect(groups(split)).toEqual([
            ["front", [1]],
            ["back", [PROP]],
        ]);
    });
});

describe("whoHasWhat: Visible", () => {
    it("splits those on the field from those off it", () => {
        const cues = [
            cue("visible", 0, VISIBLE_OFF, GUARD),
            cue("visible", 16, VISIBLE_ON, [9]),
        ];
        expect(groups(has("visible", cues, 8, [...TUBAS, ...GUARD]))).toEqual([
            ["on", TUBAS],
            ["off", GUARD],
        ]);
        expect(idsWith(has("visible", cues, 16), ["off"])).toEqual([
            10, 11, 12,
        ]);
        expect(isSplit(has("visible", [], 8))).toBe(false);
    });
});

describe("choiceKey: the group a chip stands for", () => {
    it("names an Equipment choice by the value its cue stores", () => {
        expect(choiceKey({ kind: "equipment", choice: "usual" })).toBe(OWN);
        expect(choiceKey({ kind: "equipment", choice: "none" })).toBe(NONE);
        expect(choiceKey({ kind: "equipment", choice: "flag" })).toBe(FLAG);
    });

    it("names a direction, an angle on one, and no group for a turn from where they are", () => {
        expect(choiceKey({ kind: "facing", choice: { kind: "side2" } })).toBe(
            "side2",
        );
        expect(
            choiceKey({
                kind: "facing",
                choice: { kind: "angle", degrees: 90 },
            }),
        ).toBe("side2");
        expect(
            choiceKey({
                kind: "facing",
                choice: { kind: "angle", degrees: 45 },
            }),
        ).toBe("angle:45");
        expect(
            choiceKey({ kind: "facing", choice: { kind: "left" } }),
        ).toBeNull();
    });

    it("names on and off the field", () => {
        expect(choiceKey({ kind: "visible", on: true })).toBe("on");
        expect(choiceKey({ kind: "visible", on: false })).toBe("off");
    });
});

describe("segmentOn", () => {
    const seg = (from: number, to: number, kind = "lasting") =>
        ({ from, to, kind }) as Parameters<typeof segmentOn>[0][number];

    it("finds the last segment that has started, and none before the first", () => {
        const segments = [seg(4, 8), seg(8, 20), seg(20, 48)];
        expect(segmentOn(segments, 3)).toBeUndefined();
        expect(segmentOn(segments, 4)).toBe(segments[0]);
        expect(segmentOn(segments, 19)).toBe(segments[1]);
        expect(segmentOn(segments, 47)).toBe(segments[2]);
        expect(segmentOn([], 4)).toBeUndefined();
    });

    it("reads past a change still under way, unless asked for the turn", () => {
        const segments = [seg(0, 8), seg(8, 12, "transition"), seg(12, 48)];
        expect(segmentOn(segments, 10)).toBe(segments[0]);
        expect(segmentOn(segments, 10, true)).toBe(segments[1]);
        expect(segmentOn(segments, 12)).toBe(segments[2]);
    });
});

describe("equipmentPipsAt: the field's pips", () => {
    it("gives a pip, in the lane's tone, to each performer a cue hands something", () => {
        const cues = [
            cue("equipment", 0, FLAG, [1, 9]),
            cue("equipment", 0, NONE, [5]),
            cue("equipment", 0, TRUMPET, [6]),
            cue("equipment", 0, USUAL, [10]),
        ];
        const show = compileShowCues(MARCHERS, BEATS, cues);
        const pips = equipmentPipsAt({
            compiled: show.compiled,
            cues,
            usual: show.usual,
            count: 4,
        });
        expect([...pips].sort(([a], [b]) => a - b)).toEqual([
            [1, "flag"],
            [5, "none"],
            [6, "winds"],
            [9, "flag"],
        ]);
    });

    it("gives nobody a pip in a show with no Equipment cue", () => {
        const show = compileShowCues(MARCHERS, BEATS, []);
        expect(
            equipmentPipsAt({
                compiled: show.compiled,
                cues: [],
                usual: show.usual,
                count: 4,
            }).size,
        ).toBe(0);
    });
});

describe("the cost of a count", () => {
    it("reads a few segments per performer, however many cues the show has", () => {
        // The worst case: 150 performers, each with an Equipment cue and a Facing cue of their
        // own on every one of 256 counts. 76,800 cues
        const performers = range(1, 150);
        const counts = 256;
        const marchers = performers.map((id) => ({
            id,
            section: `Section ${Math.ceil(id / 12)}`,
        }));
        const beats = [
            { id: 1, position: 0, duration: 0 },
            ...range(1, counts).map((count) => ({
                id: 100 + count,
                position: count,
                duration: 0.5,
            })),
        ];
        const values = [FLAG, RIFLE, NONE];
        const directions = ["front", "side1", "back", "side2"];
        const cues: CueInput[] = [];
        let id = 1;
        for (let at = 1; at <= counts; at++)
            for (const marcher of performers) {
                cues.push({
                    id: id++,
                    type: "equipment",
                    beatId: 100 + at,
                    value: values[(at + marcher) % 3]!,
                    marcherIds: [marcher],
                });
                cues.push({
                    id: id++,
                    type: "facing",
                    beatId: 100 + at,
                    value: `builtin:facing.${directions[(at + marcher) % 4]}`,
                    marcherIds: [marcher],
                });
            }
        const show = compileShowCues(marchers, beats, cues);
        // Every segment read is counted
        let reads = 0;
        const counted = {
            segments: (marcher: number, type: string) =>
                new Proxy(show.compiled.segments(marcher, type), {
                    get(target, key, receiver) {
                        if (typeof key === "string" && /^\d+$/.test(key))
                            reads++;
                        return Reflect.get(target, key, receiver);
                    },
                }),
        } as unknown as CompiledCues;
        for (const kind of ["equipment", "facing"] as const) {
            reads = 0;
            const split = whoHasWhat({
                kind,
                compiled: counted,
                cues,
                takers: performers,
                selectedIds: [],
                count: 200,
            });
            expect(split.subject).toHaveLength(150);
            expect(split.groups.reduce((sum, g) => sum + g.ids.length, 0)).toBe(
                150,
            );
            // A binary search over 256 segments is nine reads; never one per cue
            expect(reads, kind).toBeLessThanOrEqual(150 * 12);
        }
        reads = 0;
        const pips = equipmentPipsAt({
            compiled: counted,
            cues,
            usual: show.usual,
            count: 200,
        });
        expect(pips.size).toBe(150);
        expect(reads).toBeLessThanOrEqual(150 * 12);
    });
});

describe("whoHasWhat: Position and Posture (UI-36)", () => {
    const DOWN = "builtin:horn.down";
    const UP = "builtin:horn.up";
    const SET = "builtin:flag.set";
    const TOSS = "builtin:flag.toss1";
    const KNEEL = "builtin:posture.kneel";
    const NEUTRAL = "builtin:posture.neutral";

    it("groups performers by the position they have, the default included", () => {
        const cues = [cue("position", 4, DOWN, [1, 2])];
        const split = has("position", cues, 8, [...TRUMPETS, ...GUARD]);
        expect(groups(split)).toEqual([
            [SET, GUARD],
            [DOWN, [1, 2]],
            [UP, [3, 4]],
        ]);
        expect(isSplit(split)).toBe(true);
        expect(idsWith(split, [DOWN])).toEqual([1, 2]);
        // Before the cue they are all on the default
        expect(groups(has("position", cues, 2, TRUMPETS))).toEqual([
            [UP, TRUMPETS],
        ]);
    });

    it("counts a toss for its own counts, then what was there again", () => {
        const cues = [cue("position", 10, TOSS, [9, 10], { length: 2 })];
        expect(groups(has("position", cues, 10, GUARD))).toEqual([
            [TOSS, [9, 10]],
            [SET, [11, 12]],
        ]);
        expect(groups(has("position", cues, 12, GUARD))).toEqual([
            [SET, GUARD],
        ]);
    });

    it("counts every toss under its thing's one Toss, an old double too (UI-40)", () => {
        const cues = [
            cue("equipment", 2, RIFLE, GUARD),
            cue("position", 10, "builtin:rifle.toss2", [9, 10], { length: 2 }),
            cue("position", 10, "builtin:rifle.toss1", [11], {
                length: 6,
                settings: { rotations: 6 },
            }),
        ];
        const split = has("position", cues, 10, GUARD);
        // The one chip counts all three: a double and a 6× are both a toss
        expect(groups(split)[0]).toEqual(["builtin:rifle.toss1", [9, 10, 11]]);
        expect(idsWith(split, ["builtin:rifle.toss1"])).toEqual([9, 10, 11]);
        expect(idsWith(split, ["builtin:rifle.toss2"])).toEqual([]);
    });

    it("keeps what was there while a change is still under way", () => {
        // Four counts of change land on count 12
        const cues = [cue("position", 12, DOWN, TRUMPETS, { transition: 5 })];
        expect(groups(has("position", cues, 10, TRUMPETS))).toEqual([
            [UP, TRUMPETS],
        ]);
        expect(groups(has("position", cues, 12, TRUMPETS))).toEqual([
            [DOWN, TRUMPETS],
        ]);
    });

    it("has a group of their own for who holds nothing, so has no position", () => {
        const cues = [cue("equipment", 4, NONE, [9, 10])];
        expect(groups(has("position", cues, 8, GUARD))).toEqual([
            [NO_POSE, [9, 10]],
            [SET, [11, 12]],
        ]);
    });

    it("groups Posture the same way, and leaves props out", () => {
        const cues = [cue("posture", 8, KNEEL, [1, 2, 3])];
        const split = whoHasWhat({
            kind: "posture",
            compiled: compileShowCues(MARCHERS, BEATS, cues).compiled,
            cues,
            takers: PERFORMERS,
            selectedIds: [...TRUMPETS, PROP],
            count: 8,
        });
        expect(split.subject).toEqual(TRUMPETS);
        expect(groups(split)).toEqual([
            [KNEEL, [1, 2, 3]],
            [NEUTRAL, [4]],
        ]);
    });

    it("keys a choice by its value", () => {
        expect(choiceKey({ kind: "position", value: DOWN })).toBe(DOWN);
        expect(
            choiceKey({ kind: "posture", value: KNEEL, transition: 5 }),
        ).toBe(KNEEL);
    });

    it("gives a field pip to whoever a cue has in something other than the usual", () => {
        const cues = [
            cue("position", 4, DOWN, [1, 2]),
            // The usual again, by a cue: no pip
            cue("position", 4, UP, [3]),
            cue("position", 4, TOSS, [9], { length: 2 }),
            cue("posture", 4, KNEEL, [5]),
            cue("posture", 4, NEUTRAL, [6]),
        ];
        const compiled = compileShowCues(MARCHERS, BEATS, cues).compiled;
        const pips = (kind: "position" | "posture", count: number) =>
            [...posePipsAt({ kind, compiled, ids: PERFORMERS, count })].sort(
                ([a], [b]) => a - b,
            );
        expect(pips("position", 4)).toEqual([
            [1, "pose1"],
            [2, "pose1"],
            [9, "pose3"],
        ]);
        // The toss is over
        expect(pips("position", 8)).toEqual([
            [1, "pose1"],
            [2, "pose1"],
        ]);
        expect(pips("position", 2)).toEqual([]);
        expect(pips("posture", 4)).toEqual([[5, "pose1"]]);
    });
});
