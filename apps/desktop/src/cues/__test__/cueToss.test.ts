// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { cuesAfterEdit } from "../cuePreview";
import {
    planToss,
    tossGroupsAt,
    tossLength,
    TOSS_CARRIES,
    TOSS_ROTATIONS,
} from "../cueToss";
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
const names = (ids: readonly number[]) => ids.join("+");
const groups = (count: number, rotations = 1, ids = EVERYONE) =>
    tossGroupsAt(compiledOf(HANDED), ids, count, rotations).map((group) => [
        group.held,
        group.value.id,
        group.marcherIds,
    ]);
const toss = (
    cues: DatabaseCue[],
    count: number,
    length?: number | null,
    rotations = 1,
    ids = EVERYONE,
) =>
    planToss({
        cues,
        groups: tossGroupsAt(compiledOf(cues), ids, count, rotations),
        // Beat `n` is count `n - 1`
        beatId: count + 1,
        length,
        labelFor: names,
    });

describe("the Toss tool (UI-38)", () => {
    it("knows what can be tossed, and how many turns, from the library", () => {
        expect(TOSS_CARRIES).toEqual(["flag", "rifle", "sabre"]);
        expect(TOSS_ROTATIONS).toEqual([1, 2]);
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
        expect(groups(8, 1, [1, 2, 8])).toEqual([]);
    });

    it("gives a double only to the group that has one", () => {
        expect(groups(8, 2)).toEqual([
            ["flag", "builtin:flag.toss1", [3, 4]],
            ["rifle", "builtin:rifle.toss2", [5, 6]],
            ["sabre", "builtin:sabre.toss1", [7]],
        ]);
        const [flag, rifle] = tossGroupsAt(compiledOf(HANDED), EVERYONE, 8);
        expect(flag?.hasDouble).toBe(false);
        expect(rifle?.hasDouble).toBe(true);
    });

    it("writes each group its own toss for the counts dragged, in one write", () => {
        const edit = toss(HANDED, 8, 3);
        expect(edit?.deletedCueIds).toEqual([]);
        expect(edit?.modifiedCues).toEqual([]);
        expect(
            edit?.newCues.map((c) => [
                c.type,
                c.beatId,
                c.value,
                c.length,
                c.transition,
                c.marcherIds,
                c.label,
            ]),
        ).toEqual([
            ["position", 9, "builtin:flag.toss1", 3, null, [3, 4], "3+4"],
            ["position", 9, "builtin:rifle.toss1", 3, null, [5, 6], "5+6"],
            ["position", 9, "builtin:sabre.toss1", 3, null, [7], "7"],
        ]);
    });

    it("writes the library's own length for a click, and at least one count for a drag", () => {
        expect(toss(HANDED, 8)?.newCues.map((c) => c.length)).toEqual([
            2, 2, 2,
        ]);
        expect(toss(HANDED, 8, null)?.newCues.map((c) => c.length)).toEqual([
            2, 2, 2,
        ]);
        expect(toss(HANDED, 8, 0)?.newCues.map((c) => c.length)).toEqual([
            1, 1, 1,
        ]);
        expect(tossLength(tossGroupsAt(compiledOf(HANDED), EVERYONE, 8))).toBe(
            2,
        );
    });

    it("never works the turns out from the counts", () => {
        // Eight counts with Rotations on 1× is still a single; one count on 2× still a double
        expect(toss(HANDED, 8, 8, 1, [5, 6])?.newCues[0]?.value).toBe(
            "builtin:rifle.toss1",
        );
        expect(toss(HANDED, 8, 1, 2, [5, 6])?.newCues[0]?.value).toBe(
            "builtin:rifle.toss2",
        );
    });

    it("lands as a Position write does: they leave their other toss there and join the same one", () => {
        // 3 and 4 already spin on count 8, and 5 has the toss 6 is about to get
        const spin = cue({ value: "builtin:flag.dropSpin" });
        const same = cue({
            value: "builtin:rifle.toss1",
            marcherIds: [5],
        });
        // A lasting cue on that count stays beside the toss
        const port = cue({
            value: "builtin:flag.port",
            length: null,
            marcherIds: [3, 4],
        });
        const cues = [...HANDED, spin, same, port];
        const edit = toss(cues, 8);
        expect(edit?.deletedCueIds).toEqual([spin.id]);
        expect(edit?.modifiedCues).toEqual([
            { id: same.id, marcherIds: [5, 6], label: "5+6" },
        ]);
        expect(
            cuesAfterEdit(cues, edit)
                .filter((c) => c.type === "position")
                .map((c) => [c.value, c.length, c.marcherIds.join()])
                .sort(),
        ).toEqual([
            ["builtin:flag.port", null, "3,4"],
            ["builtin:flag.toss1", 2, "3,4"],
            ["builtin:rifle.toss1", 2, "5,6"],
            ["builtin:sabre.toss1", 2, "7"],
        ]);
    });

    it("writes nothing when nobody selected can toss, or they all have it already", () => {
        expect(toss(HANDED, 8, 2, 1, [1, 2, 8])).toBeNull();
        const there = cue({ marcherIds: [3, 4] });
        expect(toss([...HANDED, there], 8, 2, 1, [3, 4])).toBeNull();
    });
});
