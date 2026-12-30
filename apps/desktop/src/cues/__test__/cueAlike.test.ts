// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { alikeCues, isAlike, planEach, sameWho } from "../cueAlike";
import { planCueChoice, type CueChoice } from "../cueChoice";
import { cuesAfterEdit } from "../cuePreview";
import { planCueChange } from "../equipment";
import { planFacingEdit } from "../facingSplit";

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
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
const names = (ids: readonly number[]) => ids.join("+");
const rifle: CueChoice = { kind: "equipment", choice: "rifle" };

describe("cues like the picked one (UI-32)", () => {
    const picked = cue({});

    it("set the same thing for exactly the same performers, wherever they are", () => {
        expect(isAlike(picked, cue({ id: 2, beatId: 21 }))).toBe(true);
        // In another order they are the same performers
        expect(isAlike(picked, cue({ id: 2, marcherIds: [3, 1, 2] }))).toBe(
            true,
        );
    });

    it("may last another length or turn over other counts", () => {
        expect(isAlike(picked, cue({ id: 2, beatId: 21, length: 4 }))).toBe(
            true,
        );
        const front = cue({
            type: "facing",
            value: "front",
            settings: { degrees: 0 },
        });
        expect(
            isAlike(front, {
                ...front,
                id: 2,
                beatId: 21,
                transition: 5,
            }),
        ).toBe(true);
    });

    it("aren't a cue for more, fewer or other performers", () => {
        expect(isAlike(picked, cue({ id: 2, marcherIds: [1, 2] }))).toBe(false);
        expect(isAlike(picked, cue({ id: 2, marcherIds: [1, 2, 3, 4] }))).toBe(
            false,
        );
        expect(isAlike(picked, cue({ id: 2, marcherIds: [1, 2, 4] }))).toBe(
            false,
        );
        expect(sameWho(picked, cue({ marcherIds: [2, 3, 1] }))).toBe(true);
        expect(sameWho(picked, cue({ marcherIds: [] }))).toBe(false);
    });

    it("aren't a cue that sets something else, or another type of cue", () => {
        expect(isAlike(picked, cue({ id: 2, value: RIFLE }))).toBe(false);
        expect(isAlike(picked, cue({ id: 2, type: "visible" }))).toBe(false);
        // A Facing cue's angle is in its settings: a turn to another angle is another thing
        const turn = cue({
            type: "facing",
            value: "angle",
            settings: { degrees: 90 },
        });
        expect(
            isAlike(turn, { ...turn, id: 2, settings: { degrees: 180 } }),
        ).toBe(false);
    });

    it("are every other such cue in the show, never the picked one", () => {
        const show = [
            cue({ id: 4, beatId: 9 }),
            picked,
            cue({ id: 2, beatId: 13, value: RIFLE }),
            cue({ id: 3, beatId: 17 }),
            cue({ id: 5, beatId: 21, marcherIds: [1] }),
        ];
        expect(alikeCues(show, picked).map((c) => c.id)).toEqual([4, 3]);
        expect(alikeCues([picked], picked)).toEqual([]);
    });
});

describe("one change to several cues, as one write (UI-32)", () => {
    const show = [
        cue({ id: 1, beatId: 5 }),
        cue({ id: 2, beatId: 13 }),
        cue({ id: 3, beatId: 21 }),
        cue({ id: 7, beatId: 21, value: RIFLE, marcherIds: [4] }),
    ];
    const choose = (ids: readonly number[], cueIds = [1, 2, 3]) =>
        planEach(show, cueIds, (now, one) =>
            planCueChoice({
                cues: now,
                choice: rifle,
                ids,
                beatId: 30,
                editing: one,
                labelFor: names,
                relabelFor: names,
            }),
        );

    it("changes every one of them for all their performers", () => {
        const edit = choose([])!;
        expect(edit.newCues).toEqual([]);
        expect(edit.deletedCueIds).toEqual([]);
        expect(edit.modifiedCues.map((c) => [c.id, c.value])).toEqual([
            [1, RIFLE],
            [2, RIFLE],
            [3, RIFLE],
        ]);
        // The cue nobody picked is left alone
        expect(cuesAfterEdit(show, edit).find((c) => c.id === 7)).toEqual(
            show[3],
        );
    });

    it("on Only, splits the selected off each cue, in the one write", () => {
        const edit = choose([1], [1, 2])!;
        expect(edit.deletedCueIds).toEqual([]);
        expect(
            edit.modifiedCues.map((c) => [c.id, c.marcherIds, c.label]),
        ).toEqual([
            [1, [2, 3], "2+3"],
            [2, [2, 3], "2+3"],
        ]);
        expect(
            edit.newCues.map((c) => [c.beatId, c.value, c.marcherIds, c.label]),
        ).toEqual([
            [5, RIFLE, [1], "1"],
            [13, RIFLE, [1], "1"],
        ]);
    });

    it("gives the same show as making the changes one at a time", () => {
        const together = cuesAfterEdit(show, choose([1])!);
        let apart: DatabaseCue[] = show;
        for (const id of [1, 2, 3]) {
            const one = apart.find((c) => c.id === id);
            if (!one) continue;
            const edit = planCueChoice({
                cues: apart,
                choice: rifle,
                ids: [1],
                beatId: 30,
                editing: one,
                labelFor: names,
                relabelFor: names,
            });
            if (edit) apart = cuesAfterEdit(apart, edit);
        }
        const told = (cues: readonly DatabaseCue[]) =>
            cues
                .map((c) => `${c.beatId} ${c.value} ${c.marcherIds.join(",")}`)
                .sort();
        expect(told(together)).toEqual(told(apart));
    });

    it("makes each split-off cue once, however many steps came before it", () => {
        // Three Facing cues, each losing performer 1 to a cue of their own with a 2-count turn
        const facing = [5, 13, 21].map((beatId, i) =>
            cue({
                id: i + 1,
                type: "facing",
                value: "front",
                settings: { degrees: 0 },
                beatId,
            }),
        );
        const edit = planEach(facing, [1, 2, 3], (now, one) =>
            planFacingEdit({
                cues: now,
                cueId: one.id,
                part: [1],
                change: { transition: 3 },
                relabelFor: names,
            }),
        )!;
        expect(edit.newCues.map((c) => [c.beatId, c.marcherIds])).toEqual([
            [5, [1]],
            [13, [1]],
            [21, [1]],
        ]);
        expect(edit.modifiedCues.map((c) => [c.id, c.marcherIds])).toEqual([
            [1, [2, 3]],
            [2, [2, 3]],
            [3, [2, 3]],
        ]);
        expect(edit.deletedCueIds).toEqual([]);
    });

    it("skips a cue an earlier change merged away, and one that isn't there", () => {
        // Two flag cues for the same performers on one count, one lasting and one for 4 counts:
        // making both last merges the second into the first
        const two = [cue({ id: 1 }), cue({ id: 2, length: 4 })];
        const edit = planEach(two, [2, 1, 99], (now, one) =>
            planCueChange({
                cues: now,
                cueId: one.id,
                change: { length: null },
                relabelFor: names,
            }),
        )!;
        const after = cuesAfterEdit(two, edit);
        expect(after).toHaveLength(1);
        expect(after[0]!.length).toBeNull();
        expect(after[0]!.marcherIds).toEqual([1, 2, 3]);
    });

    it("is nothing when no cue changes", () => {
        expect(planEach(show, [1, 2], () => null)).toBeNull();
        expect(planEach(show, [], () => ({}) as never)).toBeNull();
    });
});
