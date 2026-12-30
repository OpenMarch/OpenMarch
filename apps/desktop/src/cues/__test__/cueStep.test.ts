// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { CueChoice } from "../cueChoice";
import { transitionForTurn } from "../cueEdges";
import { entryStep, stepCounts } from "../cueStep";
import { useCueStepStore } from "../cueStepStore";
import { transitionForLead } from "../libraryCues";

const rifle: CueChoice = { kind: "equipment", choice: "rifle" };
const back: CueChoice = { kind: "facing", choice: { kind: "back" } };
const hide: CueChoice = { kind: "visible", on: false };

describe("how far an entry steps (UI-34)", () => {
    it("is one count for a chip or a name typed alone, of any kind", () => {
        expect(stepCounts(rifle)).toBe(1);
        expect(stepCounts(back)).toBe(1);
        expect(stepCounts(hide)).toBe(1);
        expect(stepCounts({ kind: "visible", on: true })).toBe(1);
    });

    it("is the counts typed for how long equipment lasts", () => {
        expect(stepCounts({ ...rifle, length: 8 })).toBe(8);
        expect(stepCounts({ ...rifle, length: 2 })).toBe(2);
        // "rifle 0" is lasting, as a chip's is
        expect(stepCounts({ ...rifle, length: null })).toBe(1);
    });

    it("is one count for a lasting position or posture from a chip, and the counts typed", () => {
        const down: CueChoice = {
            kind: "position",
            value: "builtin:horn.down",
        };
        const kneel: CueChoice = {
            kind: "posture",
            value: "builtin:posture.kneel",
        };
        expect(stepCounts(down)).toBe(1);
        // A kneel's own change takes two counts, but a chip still steps one
        expect(stepCounts(kneel)).toBe(1);
        expect(stepCounts({ ...down, transition: transitionForLead(4) })).toBe(
            4,
        );
        expect(stepCounts({ ...kneel, transition: transitionForLead(8) })).toBe(
            8,
        );
        // "down 0" is a snap, as a chip's is
        expect(stepCounts({ ...down, transition: transitionForLead(0) })).toBe(
            1,
        );
    });

    it("is a toss or spin's own counts, from a chip too", () => {
        const toss: CueChoice = {
            kind: "position",
            value: "builtin:flag.toss1",
        };
        expect(stepCounts(toss)).toBe(2);
        expect(stepCounts({ ...toss, length: 4 })).toBe(4);
        expect(
            stepCounts({ kind: "position", value: "builtin:rifle.dropSpin" }),
        ).toBe(2);
    });

    it("is past the last of a toss or spin written several times (UI-37)", () => {
        const spin: CueChoice = {
            kind: "position",
            value: "builtin:flag.dropSpin",
            length: 2,
        };
        expect(stepCounts(spin, 4)).toBe(8);
        expect(stepCounts({ ...spin, length: undefined }, 3)).toBe(6);
        // Only a toss or spin is written several times: nothing else steps further
        expect(stepCounts(rifle, 4)).toBe(1);
        expect(
            stepCounts({ kind: "position", value: "builtin:horn.down" }, 4),
        ).toBe(1);
    });

    it("is the counts a typed turn takes", () => {
        expect(stepCounts({ ...back, transition: transitionForTurn(4) })).toBe(
            4,
        );
        expect(stepCounts({ ...back, transition: transitionForTurn(1) })).toBe(
            1,
        );
        // "back 0" is instant, as a chip's is
        expect(stepCounts({ ...back, transition: transitionForTurn(0) })).toBe(
            1,
        );
        expect(
            stepCounts({
                kind: "facing",
                choice: { kind: "angle", degrees: 90 },
                transition: transitionForTurn(6),
            }),
        ).toBe(6);
    });
});

describe("where the playhead goes after an entry (UI-34)", () => {
    // 64 counts, as the app stores them: spec beat 0 is home, and count n is beat n + 1
    const beatIds = Array.from({ length: 64 }, (_, i) => i + 1);
    const specOf = new Map([
        [0, 0],
        ...beatIds.map((id): [number, number] => [id, id]),
    ]);
    const END = 65;
    /** An entry with Step on, in Animate, paused, at count `count` */
    const step = (
        choice: CueChoice,
        count: number,
        over: Partial<Parameters<typeof entryStep>[0]> = {},
    ) =>
        entryStep({
            on: true,
            animate: true,
            playing: false,
            changesPicked: false,
            choice,
            count,
            from: count + 1,
            end: END,
            beatIds,
            specOf,
            ...over,
        });

    it("moves on by the entry's counts from the count it landed on", () => {
        // Count 12 is spec beat 13: a chip leaves the playhead on count 13
        expect(step(rifle, 12)).toEqual({ to: 14, counts: 1 });
        expect(step({ ...rifle, length: 8 }, 12)).toEqual({
            to: 21,
            counts: 8,
        });
        expect(step({ ...back, transition: transitionForTurn(4) }, 12)).toEqual(
            { to: 17, counts: 4 },
        );
        expect(step(hide, 12)).toEqual({ to: 14, counts: 1 });
    });

    it("steps from the first count, where the playhead is at home", () => {
        // Home and beat 1 are both count 0: the entry lands on beat 1
        expect(step(rifle, 0)).toEqual({ to: 2, counts: 1 });
    });

    it("never steps past the show's end: it stops there", () => {
        // Count 60, four counts before the end
        expect(step({ ...rifle, length: 8 }, 60)).toEqual({
            to: END,
            counts: 4,
        });
        expect(step({ ...rifle, length: 4 }, 60)).toEqual({
            to: END,
            counts: 4,
        });
        expect(step(rifle, 63)).toEqual({ to: END, counts: 1 });
    });

    it("stays at the show's end: the entry still lands, and nothing moves", () => {
        const stays = { to: null, counts: 0 };
        expect(step(rifle, 64)).toEqual(stays);
        expect(step({ ...rifle, length: 8 }, 64)).toEqual(stays);
        // A playhead already past the end is never brought back
        expect(step(rifle, 70)).toEqual(stays);
    });

    it("steps on past the stored counts while the end is unknown", () => {
        expect(step(rifle, 64, { end: null })).toEqual({ to: 66, counts: 1 });
        expect(step({ ...rifle, length: 8 }, 60, { end: null })).toEqual({
            to: 69,
            counts: 8,
        });
    });

    it("follows the compile's counts where a beat has none", () => {
        // Beat 5 has no duration, so the compile leaves it out: count 4 is beat 6
        const ids = beatIds.filter((id) => id !== 5);
        expect(step(rifle, 3, { beatIds: ids, from: 4 })).toEqual({
            to: 6,
            counts: 1,
        });
    });

    it("is off while Step entry is off, outside Animate and while the show plays", () => {
        expect(step(rifle, 12, { on: false })).toBeNull();
        expect(step(rifle, 12, { animate: false })).toBeNull();
        expect(step(rifle, 12, { playing: true })).toBeNull();
        expect(step({ ...rifle, length: 8 }, 12, { playing: true })).toBeNull();
    });

    it("leaves an entry that changes the picked cue as it was", () => {
        expect(step(rifle, 12, { changesPicked: true })).toBeNull();
        expect(
            step({ ...back, transition: transitionForTurn(4) }, 12, {
                changesPicked: true,
            }),
        ).toBeNull();
    });

    it("is off where the playhead is on no count", () => {
        expect(
            entryStep({
                on: true,
                animate: true,
                playing: false,
                changesPicked: false,
                choice: rifle,
                count: null,
                from: 5,
                end: END,
                beatIds,
                specOf,
            }),
        ).toBeNull();
    });
});

describe("the Step entry switch (UI-34)", () => {
    afterEach(() => useCueStepStore.getState().setOn(false));

    it("starts off", () => {
        expect(useCueStepStore.getInitialState().on).toBe(false);
        expect(useCueStepStore.getState().on).toBe(false);
    });

    it("toggles, and is set", () => {
        useCueStepStore.getState().toggle();
        expect(useCueStepStore.getState().on).toBe(true);
        useCueStepStore.getState().toggle();
        expect(useCueStepStore.getState().on).toBe(false);
        useCueStepStore.getState().setOn(true);
        expect(useCueStepStore.getState().on).toBe(true);
    });

    it("isn't saved: nothing of it is in storage", () => {
        useCueStepStore.getState().setOn(true);
        expect("persist" in useCueStepStore).toBe(false);
    });
});
