import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { cuesAfterEdit } from "../cuePreview";
import {
    choiceInEffect,
    editableCue,
    planCueChoice,
    type CueChoice,
} from "../cueChoice";
import { compileShowCues } from "../showCues";

const marchers = [1, 2, 3, 4].map((id) => ({ id, section: "Color Guard" }));
const beats = Array.from({ length: 33 }, (_, i) => ({
    id: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
}));
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: 1,
    type: "equipment",
    beatId: 5,
    value: "builtin:equipment.flag",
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
const showOf = (cues: DatabaseCue[]) => ({
    ...compileShowCues(marchers, beats, cues),
    cues,
});
const names = (ids: readonly number[]) => ids.join("+");
const plan = (
    cues: DatabaseCue[],
    choice: CueChoice,
    ids: number[],
    editing: DatabaseCue | null,
    beatId = 9,
) =>
    planCueChoice({
        cues,
        choice,
        ids,
        beatId,
        editing,
        labelFor: names,
        relabelFor: names,
    });
const rifle: CueChoice = { kind: "equipment", choice: "rifle" };
const RIFLE = "builtin:equipment.rifle";

describe("editableCue", () => {
    const cues = [cue({}), cue({ id: 2, beatId: 13, marcherIds: [1, 2, 3] })];
    const show = showOf(cues);
    const at = (beatId: number) => show.countOfBeat.get(beatId)!;
    const edit = (count: number, selectedIds: number[]) =>
        editableCue({ show, cue: cues[0]!, selectedIds, count })?.id ?? null;

    it("is the picked cue on its start, and on its end where a click leaves the playhead", () => {
        expect(edit(at(5), [])).toBe(1);
        expect(edit(at(13), [1, 2, 3])).toBe(1);
    });
    it("is no cue once the playhead moves on or someone else is selected", () => {
        expect(edit(at(8), [1, 2, 3])).toBeNull();
        expect(edit(at(5), [1, 4])).toBeNull();
    });
});

describe("planCueChoice", () => {
    it("adds a cue for the selection at the playhead, for the counts asked", () => {
        const edit = plan([], { ...rifle, length: 4 }, [1, 2], null)!;
        expect(edit.newCues).toEqual([
            expect.objectContaining({
                type: "equipment",
                beatId: 9,
                value: RIFLE,
                length: 4,
                marcherIds: [1, 2],
            }),
        ]);
    });
    it("changes the picked cue in place, keeping how long it lasts", () => {
        const flag = cue({ length: 8 });
        expect(plan([flag], rifle, [], flag)).toEqual({
            deletedCueIds: [],
            newCues: [],
            modifiedCues: [{ id: 1, value: RIFLE, settings: {}, length: 8 }],
        });
    });
    it("splits off the selected part of the picked cue", () => {
        const flag = cue({ length: 8 });
        const after = cuesAfterEdit([flag], plan([flag], rifle, [2], flag)!);
        expect(after.map((c) => [c.value, c.beatId, c.length, c.marcherIds]))
            // the rest keep the flag; both start and last as the cue did
            .toEqual([
                ["builtin:equipment.flag", 5, 8, [1, 3]],
                [RIFLE, 5, 8, [2]],
            ]);
    });
    it("turns over the typed counts, changing or adding a facing", () => {
        const turn: CueChoice = {
            kind: "facing",
            choice: { kind: "back" },
            transition: 5,
        };
        expect(plan([], turn, [1], null)!.newCues[0]).toMatchObject({
            value: "builtin:facing.back",
            transition: 5,
        });
        const front = cue({ type: "facing", value: "builtin:facing.front" });
        const after = cuesAfterEdit([front], plan([front], turn, [], front)!);
        expect(after).toEqual([
            expect.objectContaining({
                value: "builtin:facing.back",
                transition: 5,
                marcherIds: [1, 2, 3],
            }),
        ]);
    });
    it("adds a new cue when the picked cue is another kind", () => {
        const flag = cue({});
        const edit = plan([flag], { kind: "visible", on: false }, [1], flag)!;
        expect(edit.modifiedCues).toEqual([]);
        expect(edit.newCues[0]).toMatchObject({ type: "visible", beatId: 9 });
    });
    it("writes nothing for what's there already, or with nobody to change", () => {
        const flag = cue({});
        const again: CueChoice = { kind: "equipment", choice: "flag" };
        expect(plan([flag], again, [], flag)).toBeNull();
        expect(plan([flag], rifle, [], null)).toBeNull();
    });
});

describe("the preview of a choice", () => {
    it("compiles to what choosing it gives", () => {
        const cues = [cue({})];
        const show = showOf(cuesAfterEdit(cues, plan(cues, rifle, [1], null)!));
        const does = (ids: number[], choice: string, beatId: number) =>
            choiceInEffect({
                show,
                choice: { kind: "equipment", choice },
                ids,
                count: show.countOfBeat.get(beatId)!,
                usualValue: show.usualValue,
            });
        expect(does([1], "rifle", 9)).toBe(true);
        expect(does([1], "flag", 8)).toBe(true);
        expect(does([2, 3], "flag", 9)).toBe(true);
        expect(does([1, 2], "flag", 9)).toBe(false);
    });
});
