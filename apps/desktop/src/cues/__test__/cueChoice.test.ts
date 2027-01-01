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

    it("is the picked cue anywhere on its counts, from its start to its end (UI-43)", () => {
        expect(edit(at(5), [])).toBe(1);
        // A click on it leaves the playhead on the count clicked
        expect(edit(at(8), [1, 2, 3])).toBe(1);
        expect(edit(at(13), [1, 2, 3])).toBe(1);
    });
    it("is no cue once the playhead moves off it or someone else is selected", () => {
        expect(edit(at(4), [1, 2, 3])).toBeNull();
        expect(edit(at(14), [1, 2, 3])).toBeNull();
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

describe("Position and Posture choices (UI-36)", () => {
    const DOWN = "builtin:horn.down";
    const TRAIL = "builtin:horn.trail";
    const UP = "builtin:horn.up";
    const KNEEL = "builtin:posture.kneel";
    const TOSS = "builtin:flag.toss1";
    const PORT = "builtin:flag.port";
    const pose = (over: Partial<DatabaseCue>) =>
        cue({ type: "position", value: PORT, beatId: 9, ...over });
    const position = (value: string, over = {}): CueChoice => ({
        kind: "position",
        value,
        ...over,
    });

    it("adds a lasting cue at the playhead, and a toss with its counts", () => {
        expect(plan([], position(PORT), [1, 2], null)!.newCues).toEqual([
            {
                type: "position",
                beatId: 9,
                value: PORT,
                settings: {},
                marcherIds: [1, 2],
                label: "1+2",
            },
        ]);
        expect(
            plan([], position(TOSS, { length: 4 }), [1, 2], null)!.newCues[0],
        ).toMatchObject({ value: TOSS, length: 4 });
        expect(
            plan(
                [],
                { kind: "posture", value: KNEEL, transition: 5 },
                [1],
                null,
            )!.newCues[0],
        ).toMatchObject({ type: "posture", value: KNEEL, transition: 5 });
    });

    it("refuses a value of the other kind", () => {
        expect(
            plan([], { kind: "posture", value: PORT }, [1], null),
        ).toBeNull();
    });

    /** The picked cue as a plan leaves it: its own fields, with the plan's changes over them */
    const after = (
        cues: DatabaseCue[],
        choice: CueChoice,
        picked: DatabaseCue,
    ) => {
        const edit = plan(cues, choice, [], picked)!;
        expect(edit.newCues).toEqual([]);
        expect(edit.deletedCueIds).toEqual([]);
        expect(edit.modifiedCues).toHaveLength(1);
        return { ...picked, ...edit.modifiedCues[0] };
    };

    it("changes the picked cue in place, keeping how its change runs", () => {
        const down = pose({ value: DOWN, transition: 5 });
        expect(after([down], position(TRAIL), down)).toMatchObject({
            id: 1,
            value: TRAIL,
            transition: 5,
            length: null,
        });
        // Counts typed with it replace the cue's
        expect(
            after([down], position(TRAIL, { transition: 3 }), down),
        ).toMatchObject({ value: TRAIL, transition: 3 });
    });

    it("keeps the cue's own settings while it keeps its value, and takes new ones", () => {
        const up = pose({ value: UP, settings: { angle: "plus10" } });
        expect(after([up], position(UP, { transition: 3 }), up)).toMatchObject({
            transition: 3,
            settings: { angle: "plus10" },
        });
        expect(
            after([up], position(UP, { settings: {} }), up).settings,
        ).toEqual({});
        // Another value starts from its own
        expect(after([up], position(DOWN), up)).toMatchObject({
            value: DOWN,
            settings: {},
        });
    });

    it("turns a lasting cue into a toss, and a toss into a value held for its counts", () => {
        const port = pose({ transition: 5 });
        expect(after([port], position(TOSS), port)).toMatchObject({
            value: TOSS,
            length: 2,
            transition: null,
        });
        // A cue with counts keeps them, whatever it becomes (UI-41): a toss made Port arms is
        // Port arms for those counts, then back, with no change leading into it
        const toss = pose({ value: TOSS, length: 4 });
        expect(after([toss], position(PORT), toss)).toMatchObject({
            value: PORT,
            length: 4,
            transition: null,
        });
        // Another toss keeps the cue's counts
        expect(
            after([toss], position("builtin:flag.dropSpin"), toss),
        ).toMatchObject({ value: "builtin:flag.dropSpin", length: 4 });
    });

    it("adds a value held for counts as a cue of that length, a snap whatever its own change (UI-41)", () => {
        // Horns down for two counts: no transition stored, its own is a snap
        const down = plan([], position(DOWN, { length: 2 }), [1, 2], null)!;
        expect(down.newCues[0]).toMatchObject({ value: DOWN, length: 2 });
        expect(down.newCues[0]?.transition ?? null).toBeNull();
        // A kneel's own change takes counts before it: with counts it is stored as a snap
        const kneel = plan(
            [],
            { kind: "posture", value: KNEEL, length: 2 },
            [1],
            null,
        )!;
        expect(kneel.newCues[0]).toMatchObject({
            value: KNEEL,
            length: 2,
            transition: 1,
        });
        // A lasting cue and one with counts share a count: neither replaces the other
        const lasting = pose({ value: DOWN });
        const both = plan(
            [lasting],
            position(TRAIL, { length: 2 }),
            [1],
            null,
        )!;
        expect(both.deletedCueIds).toEqual([]);
        expect(both.modifiedCues).toEqual([]);
        expect(both.newCues).toHaveLength(1);
    });

    it("keeps a held cue's counts and lead-in as its value changes (UI-41)", () => {
        // Horns down for 2 counts, a snap: made a kneel it is still a snap, for 2 counts
        const down = pose({ value: DOWN, length: 2 });
        expect(after([down], position(TRAIL), down)).toMatchObject({
            value: TRAIL,
            length: 2,
            transition: null,
        });
        const stand = cue({
            type: "posture",
            value: "builtin:posture.neutral",
            beatId: 9,
            length: 2,
        });
        expect(
            after([stand], { kind: "posture", value: KNEEL }, stand),
        ).toMatchObject({ value: KNEEL, length: 2, transition: 1 });
        // A lead-in someone set stays, in counts
        const led = pose({ value: DOWN, length: 2, transition: 3 });
        expect(after([led], position(TRAIL), led)).toMatchObject({
            length: 2,
            transition: 3,
        });
    });

    it("hides for counts as a cue of that length, beside one that lasts", () => {
        const hide = plan(
            [],
            { kind: "visible", on: false, length: 4 },
            [1, 2],
            null,
        )!;
        expect(hide.newCues[0]).toMatchObject({
            type: "visible",
            length: 4,
            marcherIds: [1, 2],
        });
        const lasting = plan([], { kind: "visible", on: false }, [1], null)!;
        expect(lasting.newCues[0]?.length ?? null).toBeNull();
    });

    it("splits off the selected part of the picked cue", () => {
        const port = pose({ marcherIds: [1, 2, 3] });
        const edit = plan([port], position(TOSS), [1], port)!;
        expect(edit.modifiedCues).toMatchObject([
            { id: 1, marcherIds: [2, 3] },
        ]);
        expect(edit.newCues).toMatchObject([
            { value: TOSS, length: 2, marcherIds: [1] },
        ]);
    });

    it("is in effect when they all have the value, set the same way", () => {
        const cues = [
            pose({ id: 1, value: PORT, marcherIds: [1, 2] }),
            cue({
                id: 2,
                type: "posture",
                beatId: 9,
                value: KNEEL,
                transition: 1,
                marcherIds: [1],
            }),
        ];
        const show = showOf(cues);
        const inEffect = (choice: CueChoice, ids: number[], beatId: number) =>
            choiceInEffect({
                show,
                choice,
                ids,
                count: show.countOfBeat.get(beatId)!,
                usualValue: show.usualValue,
            });
        expect(inEffect(position(PORT), [1, 2], 9)).toBe(true);
        expect(inEffect(position(PORT), [1, 3], 9)).toBe(false);
        // The default counts, with no cue
        expect(inEffect(position("builtin:flag.set"), [3, 4], 9)).toBe(true);
        expect(inEffect(position("builtin:flag.set"), [1, 2], 4)).toBe(true);
        expect(inEffect({ kind: "posture", value: KNEEL }, [1], 9)).toBe(true);
        expect(inEffect({ kind: "posture", value: KNEEL }, [1, 2], 9)).toBe(
            false,
        );
        expect(
            inEffect(
                { kind: "posture", value: "builtin:posture.neutral" },
                [2, 3],
                9,
            ),
        ).toBe(true);
    });
});
