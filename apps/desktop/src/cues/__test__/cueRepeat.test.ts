// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { cuesAfterEdit } from "../cuePreview";
import {
    cueRepeatRoom,
    planCueRepeat,
    planCuesRepeat,
    repeatRoom,
    repeatTail,
} from "../cueRepeat";

const SPIN = "builtin:flag.dropSpin";
const PORT = "builtin:flag.port";
/** Beat ids are 100 + the count, and the show has 32 counts */
const SHOW_END = 32;
const countOf = (beatId: number) =>
    beatId >= 100 && beatId < 100 + SHOW_END ? beatId - 100 : undefined;
const beatIdAt = (count: number) =>
    count >= 0 && count < SHOW_END ? 100 + count : undefined;
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: 1,
    type: "position",
    beatId: 101,
    value: SPIN,
    settings: {},
    length: 2,
    transition: null,
    marcherIds: [1, 2, 3],
    label: "Guard",
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
const names = (ids: readonly number[]) => ids.join("+");
const repeat = (
    cues: DatabaseCue[],
    picked: DatabaseCue,
    copies: number,
    marcherIds: readonly number[] = picked.marcherIds,
) =>
    planCueRepeat({
        cues,
        cue: picked,
        marcherIds,
        copies,
        countOf,
        beatIdAt,
        showEnd: SHOW_END,
        relabelFor: names,
    });
const roomOf = (
    cues: DatabaseCue[],
    picked: DatabaseCue,
    marcherIds: readonly number[] = picked.marcherIds,
) =>
    cueRepeatRoom({
        cues,
        cue: picked,
        marcherIds,
        countOf,
        showEnd: SHOW_END,
    });
/** The cues after a repeat, as [count, value, length, who] in count order */
const after = (cues: DatabaseCue[], edit: ReturnType<typeof repeat>["edit"]) =>
    cuesAfterEdit(cues, edit)
        .map((c) => [countOf(c.beatId), c.value, c.length, c.marcherIds.join()])
        .sort((a, b) => (a[0] as number) - (b[0] as number));

describe("Same again (UI-40)", () => {
    it("writes the cue again back to back: a 2-count spin on count 1, 4 times, reaches count 9", () => {
        const spin = cue({});
        const { edit, copies, end } = repeat([spin], spin, 3);
        expect(copies).toBe(3);
        expect(end).toBe(9);
        expect(edit?.deletedCueIds).toEqual([]);
        expect(edit?.modifiedCues).toEqual([]);
        expect(
            edit?.newCues.map((c) => [c.beatId, c.value, c.length, c.label]),
        ).toEqual([
            [103, SPIN, 2, "Guard"],
            [105, SPIN, 2, "Guard"],
            [107, SPIN, 2, "Guard"],
        ]);
        expect(after([spin], edit)).toEqual([
            [1, SPIN, 2, "1,2,3"],
            [3, SPIN, 2, "1,2,3"],
            [5, SPIN, 2, "1,2,3"],
            [7, SPIN, 2, "1,2,3"],
        ]);
    });

    it("carries the cue's settings, and each copy is its own length", () => {
        const toss = cue({
            value: "builtin:rifle.toss2",
            length: 3,
            settings: { hand: "left" },
        });
        const { edit, end } = repeat([toss], toss, 2);
        expect(end).toBe(10);
        expect(edit?.newCues).toMatchObject([
            { beatId: 104, length: 3, settings: { hand: "left" } },
            { beatId: 107, length: 3, settings: { hand: "left" } },
        ]);
    });

    it("stops before the next cue any of them has in that lane", () => {
        const spin = cue({});
        // Performer 3 goes to port on count 6: a copy on 5 would run into it
        const port = cue({
            id: 2,
            beatId: 106,
            value: PORT,
            length: null,
            marcherIds: [3],
        });
        expect(roomOf([spin, port], spin)).toEqual({
            copies: 1,
            stoppedBy: "next",
            until: 6,
        });
        const { edit, copies, end } = repeat([spin, port], spin, 5);
        expect(copies).toBe(1);
        expect(end).toBe(5);
        expect(edit?.newCues.map((c) => c.beatId)).toEqual([103]);
        // A toss of theirs stops them as a lasting cue does
        const toss = { ...port, value: "builtin:flag.toss1", length: 2 };
        expect(roomOf([spin, toss], spin)?.copies).toBe(1);
    });

    it("isn't stopped by other performers' cues, other lanes, or cues before it", () => {
        const spin = cue({});
        const others = cue({
            id: 2,
            beatId: 103,
            value: PORT,
            marcherIds: [9],
        });
        const facing = cue({ id: 3, beatId: 103, type: "facing" });
        const earlier = cue({ id: 4, beatId: 100, value: PORT, length: null });
        expect(roomOf([spin, others, facing, earlier], spin)).toEqual({
            copies: 14,
            stoppedBy: "end",
            until: SHOW_END,
        });
    });

    it("stops at the end of the show, a copy written whole or not at all", () => {
        const spin = cue({ beatId: 100 + 27 });
        // Counts 27 to 29 and 29 to 31; one from 31 would end past the show
        expect(roomOf([spin], spin)).toEqual({
            copies: 1,
            stoppedBy: "end",
            until: SHOW_END,
        });
        const { edit, end } = repeat([spin], spin, 4);
        expect(edit?.newCues.map((c) => c.beatId)).toEqual([129]);
        expect(end).toBe(31);
    });

    it("has no room where the next cue is right after it, and writes nothing", () => {
        const spin = cue({});
        const next = cue({ id: 2, beatId: 103 });
        expect(roomOf([spin, next], spin)?.copies).toBe(0);
        const { edit, copies, end } = repeat([spin, next], spin, 3);
        expect(edit).toBeNull();
        expect(copies).toBe(0);
        expect(end).toBe(3);
    });

    it("is for the selected part of the cue's performers when asked (Only)", () => {
        const spin = cue({});
        // Performer 3's next cue doesn't stop a repeat for 1 and 2
        const port = cue({ id: 2, beatId: 105, value: PORT, marcherIds: [3] });
        expect(roomOf([spin, port], spin, [1, 2])?.stoppedBy).toBe("end");
        const { edit } = repeat([spin, port], spin, 2, [1, 2, 9]);
        expect(
            edit?.newCues.map((c) => [c.beatId, c.marcherIds, c.label]),
        ).toEqual([
            // Named for who they are: the cue's own name was for all three
            [103, [1, 2], "1+2"],
            [105, [1, 2], "1+2"],
        ]);
        // Nobody of the cue's: nothing to repeat
        expect(roomOf([spin], spin, [9])).toBeNull();
        expect(repeat([spin], spin, 2, [9]).edit).toBeNull();
    });

    it("joins a cue already there that sets the same thing, as a copy does", () => {
        const spin = cue({});
        const theirs = cue({ id: 2, beatId: 103, marcherIds: [9] });
        const { edit } = repeat([spin, theirs], spin, 1);
        expect(edit?.newCues).toEqual([]);
        expect(edit?.modifiedCues).toEqual([
            { id: 2, marcherIds: [1, 2, 3, 9], label: "1+2+3+9" },
        ]);
    });

    it("never repeats a lasting cue: it already holds until the next one", () => {
        const port = cue({ value: PORT, length: null });
        expect(roomOf([port], port)).toBeNull();
        expect(repeat([port], port, 3)).toEqual({
            edit: null,
            copies: 0,
            end: 1,
        });
    });

    it("asks for whole copies, and none for less than one", () => {
        const spin = cue({});
        expect(repeat([spin], spin, 0).edit).toBeNull();
        expect(repeat([spin], spin, -2).edit).toBeNull();
        expect(repeat([spin], spin, 2.9).copies).toBe(2);
    });

    it("measures room for something not written yet (the add menu's ×4)", () => {
        const port = cue({ id: 2, beatId: 109, value: PORT, marcherIds: [2] });
        expect(
            repeatRoom({
                cues: [port],
                type: "position",
                marcherIds: [1, 2],
                start: 1,
                length: 2,
                countOf,
                showEnd: SHOW_END,
            }),
        ).toEqual({ copies: 3, stoppedBy: "next", until: 9 });
    });
});

describe("the + after a picked run (repeatTail, UI-40)", () => {
    it("is after the one picked toss or spin, as long again", () => {
        const spin = cue({});
        expect(repeatTail([spin], countOf)).toEqual({
            cues: [spin],
            end: 3,
            length: 2,
            runs: 1,
        });
    });

    it("is after the last of a run written back to back, and counts them", () => {
        const run = [1, 3, 5, 7].map((count, i) =>
            cue({ id: i + 1, beatId: 100 + count }),
        );
        expect(repeatTail(run, countOf)).toEqual({
            cues: [run[3]],
            end: 9,
            length: 2,
            runs: 4,
        });
    });

    it("takes every picked cue that ends last: flags and rifles tossed as one", () => {
        const flags = cue({ id: 1, length: 4 });
        const rifles = cue({
            id: 2,
            length: 4,
            value: "builtin:rifle.toss1",
            marcherIds: [4, 5],
        });
        expect(repeatTail([flags, rifles], countOf)).toEqual({
            cues: [flags, rifles],
            end: 5,
            length: 4,
            // Two cues on one count are one of the run
            runs: 1,
        });
    });

    it("has none for a held value, or a cue whose count is gone", () => {
        expect(
            repeatTail([cue({ value: PORT, length: null })], countOf),
        ).toBeNull();
        expect(repeatTail([cue({ beatId: 5 })], countOf)).toBeNull();
        expect(repeatTail([], countOf)).toBeNull();
    });

    it("writes the tail again for each group in one edit (Same again)", () => {
        const flags = cue({ id: 1, length: 4, marcherIds: [1, 2] });
        const rifles = cue({
            id: 2,
            length: 4,
            value: "builtin:rifle.toss1",
            settings: { rotations: 4 },
            marcherIds: [4, 5],
        });
        const cues = [flags, rifles];
        const tail = repeatTail(cues, countOf)!;
        const edit = planCuesRepeat({
            cues,
            repeats: tail.cues.map((one) => ({
                cue: one,
                marcherIds: one.marcherIds,
            })),
            copies: 3,
            countOf,
            beatIdAt,
            showEnd: SHOW_END,
            relabelFor: names,
        });
        expect(edit?.deletedCueIds).toEqual([]);
        expect(edit?.newCues).toHaveLength(6);
        // Each copy is what it copies: the rifles' rotations with it
        expect(
            cuesAfterEdit(cues, edit)
                .filter((c) => c.value === "builtin:rifle.toss1")
                .map((c) => [countOf(c.beatId), c.length, c.settings]),
        ).toEqual([
            [1, 4, { rotations: 4 }],
            [5, 4, { rotations: 4 }],
            [9, 4, { rotations: 4 }],
            [13, 4, { rotations: 4 }],
        ]);
    });
});
