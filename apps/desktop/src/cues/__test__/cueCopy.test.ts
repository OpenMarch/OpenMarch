// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { copiedCueIn, copyCovers, planCueCopy } from "../cueCopy";
import { cuesAfterEdit } from "../cuePreview";

const FLAG = "builtin:equipment.flag";
const RIFLE = "builtin:equipment.rifle";
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: 1,
    type: "equipment",
    beatId: 5,
    value: FLAG,
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2, 3],
    label: "Guard",
    notes: "watch the drum major",
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
const names = (ids: readonly number[]) => ids.join("+");
const copy = (
    cues: DatabaseCue[],
    picked: DatabaseCue,
    marcherIds: readonly number[] = picked.marcherIds,
    beatId = 13,
) => planCueCopy({ cues, cue: picked, marcherIds, beatId, relabelFor: names });

describe("Copy to playhead (UI-32)", () => {
    it("writes the cue again on the playhead's count: value, settings, length and turn", () => {
        const toss = cue({
            length: 4,
            settings: { spin: "double" },
            transition: 3,
        });
        const plan = copy([toss], toss);
        expect(plan.modifiedCues).toEqual([]);
        expect(plan.deletedCueIds).toEqual([]);
        expect(plan.newCues).toEqual([
            {
                type: "equipment",
                beatId: 13,
                value: FLAG,
                settings: { spin: "double" },
                length: 4,
                transition: 3,
                marcherIds: [1, 2, 3],
                // The same performers keep the cue's own name; its notes stay with it
                label: "Guard",
            },
        ]);
    });

    it("leaves a lasting cue's length and an instant cue's turn out", () => {
        const picked = cue({});
        const [made] = copy([picked], picked).newCues;
        expect(made).not.toHaveProperty("length");
        expect(made).not.toHaveProperty("transition");
    });

    it("is for only the selected part of the cue, named for who they are", () => {
        const picked = cue({});
        const plan = copy([picked], picked, [2, 3]);
        expect(plan.newCues).toHaveLength(1);
        expect(plan.newCues[0]!.marcherIds).toEqual([2, 3]);
        expect(plan.newCues[0]!.label).toBe("2+3");
        // The cue copied is left as it was
        expect(plan.modifiedCues).toEqual([]);
    });

    it("never reaches someone outside the cue", () => {
        const picked = cue({});
        expect(copy([picked], picked, [3, 4]).newCues[0]!.marcherIds).toEqual([
            3,
        ]);
        expect(copy([picked], picked, [4])).toEqual({
            modifiedCues: [],
            deletedCueIds: [],
            newCues: [],
        });
    });

    it("writes nothing on the cue's own count", () => {
        const picked = cue({});
        expect(copy([picked], picked, picked.marcherIds, 5).newCues).toEqual(
            [],
        );
    });

    it("takes them out of the other cues of that kind on the count, as setting it there does", () => {
        const picked = cue({});
        const cues = [
            picked,
            cue({ id: 2, beatId: 13, value: RIFLE, marcherIds: [1, 4] }),
            cue({ id: 3, beatId: 13, value: RIFLE, marcherIds: [2] }),
            // A momentary cue is another kind: it stays
            cue({ id: 4, beatId: 13, value: RIFLE, length: 2 }),
        ];
        const plan = copy(cues, picked);
        expect(plan.modifiedCues).toEqual([
            { id: 2, marcherIds: [4], label: "4" },
        ]);
        expect(plan.deletedCueIds).toEqual([3]);
        expect(plan.newCues).toHaveLength(1);
        const after = cuesAfterEdit(cues, plan);
        expect(after.find((c) => c.id === 4)!.marcherIds).toEqual([1, 2, 3]);
    });

    it("joins a cue that already sets the same thing there, rather than making a second", () => {
        const picked = cue({});
        const cues = [picked, cue({ id: 2, beatId: 13, marcherIds: [4] })];
        const plan = copy(cues, picked, [1, 2]);
        expect(plan.newCues).toEqual([]);
        expect(plan.modifiedCues).toEqual([
            { id: 2, marcherIds: [1, 2, 4], label: "1+2+4" },
        ]);
    });

    it("writes nothing when they are all in that same cue there already", () => {
        const picked = cue({});
        const cues = [picked, cue({ id: 2, beatId: 13 })];
        expect(copy(cues, picked)).toEqual({
            modifiedCues: [],
            deletedCueIds: [],
            newCues: [],
        });
    });

    it("makes its own cue beside one that sets it another way", () => {
        // The same value with another turn is another setting: no join
        const picked = cue({ type: "facing", value: "front" });
        const cues = [
            picked,
            cue({
                id: 2,
                type: "facing",
                value: "front",
                beatId: 13,
                transition: 5,
                marcherIds: [1, 2, 3, 4],
            }),
        ];
        const plan = copy(cues, picked);
        expect(plan.newCues).toHaveLength(1);
        expect(plan.modifiedCues).toEqual([
            { id: 2, marcherIds: [4], label: "4" },
        ]);
    });
});

describe("the cue a copy landed in", () => {
    const picked = cue({});
    const there = (other: DatabaseCue) => other.beatId === 13;

    it("is the newest cue there that sets the same thing and holds them all", () => {
        const cues = [
            picked,
            cue({ id: 2, beatId: 13 }),
            cue({ id: 6, beatId: 13 }),
            cue({ id: 9, beatId: 13, value: RIFLE }),
            cue({ id: 8, beatId: 21 }),
        ];
        expect(copiedCueIn(cues, picked, [1, 2, 3], there)?.id).toBe(6);
    });

    it("is never the cue copied, a cue of another length, or one missing someone", () => {
        expect(copiedCueIn([picked], picked, [1], () => true)).toBeNull();
        expect(
            copiedCueIn(
                [picked, cue({ id: 2, beatId: 13, length: 4 })],
                picked,
                [1],
                there,
            ),
        ).toBeNull();
        expect(
            copiedCueIn(
                [picked, cue({ id: 2, beatId: 13, marcherIds: [1, 2] })],
                picked,
                [1, 2, 3],
                there,
            ),
        ).toBeNull();
    });
});

describe("the counts a copy can't go to", () => {
    const span = { start: 8, end: 16 };

    it("a lasting cue covers its counts up to and on its end, where the next cue starts", () => {
        const lasting = { length: null };
        expect(copyCovers(lasting, span, 7)).toBe(false);
        expect(copyCovers(lasting, span, 8)).toBe(true);
        expect(copyCovers(lasting, span, 12)).toBe(true);
        // A click on its bar leaves the playhead here: a copy would replace the next cue
        expect(copyCovers(lasting, span, 16)).toBe(true);
        expect(copyCovers(lasting, span, 17)).toBe(false);
    });

    it("a momentary cue leaves its end free: the cue again, right after", () => {
        const momentary = { length: 8 };
        expect(copyCovers(momentary, span, 8)).toBe(true);
        expect(copyCovers(momentary, span, 15)).toBe(true);
        expect(copyCovers(momentary, span, 16)).toBe(false);
    });

    it("covers nothing with no playhead count or no counts of its own", () => {
        expect(copyCovers({ length: null }, span, null)).toBe(false);
        expect(copyCovers({ length: null }, null, 8)).toBe(false);
    });
});
