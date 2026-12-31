// @vitest-environment node
import { describe, expect, it } from "vitest";
import { VISIBLE_OFF, VISIBLE_ON, type CueInput } from "@openmarch/core";
import { compileShowCues } from "../showCues";
import { selectionDoes } from "../selectionDoes";

/**
 * Trumpets 1–4, Tubas 5–8 and a Color Guard 9–12 over 48 counts, and a prop (id 50), which takes
 * Facing and Visible cues but no Equipment.
 */
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
const TRUMPETS = range(1, 4);
const TUBAS = range(5, 8);
const GUARD = range(9, 12);
const BRASS = [...TRUMPETS, ...TUBAS];
const PROP = 50;
const MARCHERS = [...BRASS, ...GUARD].map((id) => ({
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
const RIFLE = "builtin:equipment.rifle";
const NONE = "builtin:equipment.none";
const BACK = "builtin:facing.back";
const FRONT = "builtin:facing.front";
const DOWN = "builtin:horn.down";
const UP = "builtin:horn.up";
const KNEEL = "builtin:posture.kneel";
const NEUTRAL = "builtin:posture.neutral";
const TOSS = "builtin:flag.toss1";

const does = (
    cues: readonly CueInput[],
    selectedIds: readonly number[],
    count: number,
) => {
    const show = compileShowCues(MARCHERS, BEATS, cues, [], new Set([PROP]));
    return selectionDoes({
        compiled: show.compiled,
        usualValue: show.usualValue,
        facingIds: [...MARCHERS.map((m) => m.id), PROP],
        selectedIds,
        count,
    });
};

describe("selectionDoes: what the selection does at a count", () => {
    it("says nothing while every kind is on its default", () => {
        expect(does([], TRUMPETS, 0)).toEqual([]);
        // Before their first cue, too
        expect(
            does([cue("equipment", 8, RIFLE, TRUMPETS)], TRUMPETS, 4),
        ).toEqual([]);
    });

    it("names what a cue hands them, and the cue behind it", () => {
        const rifle = cue("equipment", 8, RIFLE, TRUMPETS);
        expect(does([rifle], TRUMPETS, 8)).toEqual([
            { kind: "equipment", state: "set", value: RIFLE, cueId: rifle.id },
        ]);
        const none = cue("equipment", 8, NONE, BRASS);
        expect(does([none], TRUMPETS, 20)).toEqual([
            { kind: "equipment", state: "set", value: NONE, cueId: none.id },
        ]);
    });

    it("reads an old double toss and the one toss as the same thing (UI-40)", () => {
        const rifles = cue("equipment", 2, RIFLE, GUARD);
        const double = cue("position", 10, "builtin:rifle.toss2", [9, 10], {
            length: 2,
        });
        const six = cue("position", 10, "builtin:rifle.toss1", [11, 12], {
            length: 6,
        });
        const pose = does([rifles, double, six], GUARD, 10).find(
            (entry) => entry.kind === "position",
        );
        // Not mixed: they all toss. No one cue is behind it
        expect(pose).toEqual({
            kind: "position",
            state: "set",
            value: "builtin:rifle.toss1",
            cueId: null,
        });
    });

    it("is quiet again once a momentary cue has ended", () => {
        const rifle = cue("equipment", 8, RIFLE, TRUMPETS, { length: 4 });
        expect(does([rifle], TRUMPETS, 10)).toHaveLength(1);
        expect(does([rifle], TRUMPETS, 12)).toEqual([]);
    });

    it("reads mixed when they hold different things, or only some of them changed", () => {
        const rifle = cue("equipment", 8, RIFLE, TRUMPETS);
        const none = cue("equipment", 8, NONE, TUBAS);
        expect(does([rifle, none], BRASS, 8)).toEqual([
            { kind: "equipment", state: "mixed" },
        ]);
        expect(does([rifle], BRASS, 8)).toEqual([
            { kind: "equipment", state: "mixed" },
        ]);
    });

    it("names no cue when two cues hand them the same thing", () => {
        const one = cue("equipment", 8, NONE, TRUMPETS);
        const two = cue("equipment", 12, NONE, TUBAS);
        expect(does([one, two], BRASS, 12)).toEqual([
            { kind: "equipment", state: "set", value: NONE, cueId: null },
        ]);
    });

    it("says where they face once a cue has turned them, and nothing when turned back", () => {
        const back = cue("facing", 8, BACK, TRUMPETS);
        const front = cue("facing", 24, FRONT, TRUMPETS);
        expect(does([back, front], TRUMPETS, 4)).toEqual([]);
        expect(does([back, front], TRUMPETS, 8)).toEqual([
            { kind: "facing", state: "set", degrees: 180, cueId: back.id },
        ]);
        expect(does([back, front], TRUMPETS, 24)).toEqual([]);
    });

    it("says where a turn takes them while it is under way", () => {
        const back = cue("facing", 16, BACK, TRUMPETS, { transition: 4 });
        expect(does([back], TRUMPETS, 14)).toEqual([
            { kind: "facing", state: "set", degrees: 180, cueId: back.id },
        ]);
    });

    it("reads mixed when they face different ways", () => {
        const back = cue("facing", 8, BACK, TRUMPETS);
        expect(does([back], BRASS, 8)).toEqual([
            { kind: "facing", state: "mixed" },
        ]);
    });

    it("says hidden while they're off the field, and nothing once they're back", () => {
        const off = cue("visible", 8, VISIBLE_OFF, GUARD);
        const on = cue("visible", 24, VISIBLE_ON, GUARD);
        expect(does([off, on], GUARD, 8)).toEqual([
            { kind: "visible", state: "set", cueId: off.id },
        ]);
        expect(does([off, on], GUARD, 24)).toEqual([]);
        expect(does([off, on], [1, ...GUARD], 8)).toEqual([
            { kind: "visible", state: "mixed" },
        ]);
    });

    it("lists the kinds in the toolbar's order", () => {
        const cues = [
            cue("visible", 8, VISIBLE_OFF, TRUMPETS),
            cue("facing", 8, BACK, TRUMPETS),
            cue("equipment", 8, RIFLE, TRUMPETS),
        ];
        expect(does(cues, TRUMPETS, 8).map((e) => e.kind)).toEqual([
            "facing",
            "equipment",
            "visible",
        ]);
        // Position and Posture come first, as their tabs do (UI-36)
        const all = [
            ...cues.slice(0, 2),
            cue("posture", 8, KNEEL, TRUMPETS),
            cue("position", 8, DOWN, TRUMPETS),
        ];
        expect(does(all, TRUMPETS, 8).map((e) => e.kind)).toEqual([
            "position",
            "posture",
            "facing",
            "visible",
        ]);
    });

    it("reads a prop for Facing and Visible, and leaves it out of Equipment", () => {
        const rifle = cue("equipment", 8, RIFLE, TRUMPETS);
        const back = cue("facing", 8, BACK, [...TRUMPETS, PROP]);
        expect(does([rifle, back], [...TRUMPETS, PROP], 8)).toEqual([
            { kind: "facing", state: "set", degrees: 180, cueId: back.id },
            { kind: "equipment", state: "set", value: RIFLE, cueId: rifle.id },
        ]);
        expect(does([rifle, back], [PROP], 8)).toEqual([
            { kind: "facing", state: "set", degrees: 180, cueId: back.id },
        ]);
    });

    it("says nothing with nobody selected", () => {
        expect(does([cue("equipment", 8, RIFLE, TRUMPETS)], [], 8)).toEqual([]);
    });
});

describe("selectionDoes: Position and Posture (UI-36)", () => {
    it("names a position that isn't the usual for what they hold, and its cue", () => {
        const down = cue("position", 8, DOWN, BRASS);
        expect(does([down], TRUMPETS, 8)).toEqual([
            { kind: "position", state: "set", value: DOWN, cueId: down.id },
        ]);
        // Before it, and once a cue brings the usual back, there is nothing to say
        const up = cue("position", 16, UP, BRASS);
        expect(does([down, up], TRUMPETS, 4)).toEqual([]);
        expect(does([down, up], TRUMPETS, 16)).toEqual([]);
    });

    it("keeps what was there until a change has landed", () => {
        const down = cue("position", 12, DOWN, TRUMPETS, { transition: 5 });
        expect(does([down], TRUMPETS, 10)).toEqual([]);
        expect(does([down], TRUMPETS, 12)).toMatchObject([{ value: DOWN }]);
    });

    it("names a toss for its own counts only", () => {
        const toss = cue("position", 8, TOSS, GUARD, { length: 2 });
        expect(does([toss], GUARD, 9)).toEqual([
            { kind: "position", state: "set", value: TOSS, cueId: toss.id },
        ]);
        expect(does([toss], GUARD, 10)).toEqual([]);
    });

    it("is mixed where only some have it, or they have two", () => {
        const down = cue("position", 8, DOWN, TRUMPETS);
        expect(does([down], BRASS, 8)).toEqual([
            { kind: "position", state: "mixed" },
        ]);
        const trail = cue("position", 8, "builtin:horn.trail", TUBAS);
        expect(does([down, trail], BRASS, 8)).toEqual([
            { kind: "position", state: "mixed" },
        ]);
    });

    it("says nothing of a mixed selection each on their own usual", () => {
        // Horns up and a flag at set are two values, and both the default
        expect(does([], [...TRUMPETS, ...GUARD], 8)).toEqual([]);
    });

    it("names a posture that isn't neutral", () => {
        const kneel = cue("posture", 8, KNEEL, TRUMPETS);
        const stand = cue("posture", 16, NEUTRAL, TRUMPETS);
        expect(does([kneel, stand], TRUMPETS, 8)).toEqual([
            { kind: "posture", state: "set", value: KNEEL, cueId: kneel.id },
        ]);
        expect(does([kneel, stand], TRUMPETS, 16)).toEqual([]);
        // A prop has no posture
        expect(does([kneel], [PROP], 8)).toEqual([]);
    });
});
