// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { tossGroupsAt, TOSS_CARRIES } from "../cueToss";
import { compileShowCues } from "../showCues";

/** Trumpets 1–2 and guard 3–8, who hold flags until a cue hands them something else */
const marchers = [
    { id: 1, section: "Trumpet" },
    { id: 2, section: "Trumpet" },
    ...[3, 4, 5, 6, 7, 8].map((id) => ({ id, section: "Color Guard" })),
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
    value: "builtin:flag.toss1",
    settings: {},
    length: 2,
    transition: null,
    marcherIds: [3, 4],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
/** From count 4: guard 5 and 6 hold rifles, 7 a sabre, and 8 nothing */
const HANDED = [
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.rifle",
        length: null,
        marcherIds: [5, 6],
    }),
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.sabre",
        length: null,
        marcherIds: [7],
    }),
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.none",
        length: null,
        marcherIds: [8],
    }),
];
const compiledOf = (cues: DatabaseCue[]) =>
    compileShowCues(marchers, beats, cues).compiled;
const EVERYONE = marchers.map((m) => m.id);
const groups = (count: number, ids = EVERYONE, cues = HANDED) =>
    tossGroupsAt(compiledOf(cues), ids, count).map((group) => [
        group.held,
        group.value.id,
        group.marcherIds,
    ]);

describe("who a toss is for, by what they hold (UI-40)", () => {
    it("knows what can be tossed from the library", () => {
        expect(TOSS_CARRIES).toEqual(["flag", "rifle", "sabre"]);
    });

    it("groups who can toss by what they hold on the release count", () => {
        // Before the hand-out the whole guard has flags; the trumpets never toss
        expect(groups(2)).toEqual([
            ["flag", "builtin:flag.toss1", [3, 4, 5, 6, 7, 8]],
        ]);
        // From count 4: flags, rifles and a sabre, in the tab's order, and 8 holds nothing
        expect(groups(8)).toEqual([
            ["flag", "builtin:flag.toss1", [3, 4]],
            ["rifle", "builtin:rifle.toss1", [5, 6]],
            ["sabre", "builtin:sabre.toss1", [7]],
        ]);
        expect(groups(8, [1, 2, 8])).toEqual([]);
    });

    it("gives every group the one toss, never the old double", () => {
        // A rifle that has an old double toss on that count is still offered the one toss
        const old = cue({
            value: "builtin:rifle.toss2",
            beatId: 9,
            marcherIds: [5, 6],
        });
        expect(groups(8, [5, 6], [...HANDED, old])).toEqual([
            ["rifle", "builtin:rifle.toss1", [5, 6]],
        ]);
    });

    it("keeps the order asked for inside a group", () => {
        expect(groups(8, [6, 4, 5, 3])).toEqual([
            ["flag", "builtin:flag.toss1", [4, 3]],
            ["rifle", "builtin:rifle.toss1", [6, 5]],
        ]);
    });
});
