// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { planVisibleSet, visibleAlready } from "../visible";
import { cueHistory, kindRows } from "../kindRows";
import { planCueChange } from "../equipment";
import { propShown } from "@/items/propTurns";
import { offFieldAt } from "../offField";

/** Two trumpets and a prop (marcher 20) over 16 counts; counts 0–15 are beat ids 100–115. */
const MARCHERS = [1, 2].map((id) => ({ id, section: "Trumpet" }));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 16 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;

let nextId = 1;
const stored = (
    count: number,
    on: boolean,
    marcherIds: number[],
): DatabaseCue => ({
    id: nextId++,
    type: "visible",
    beatId: beatOf(count),
    value: `builtin:visible.${on ? "on" : "off"}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
});

describe("Hide from playhead and Show from playhead (fork #1245)", () => {
    it("writes one lasting Visible cue for the selection", () => {
        const plan = planVisibleSet({
            cues: [],
            on: false,
            marcherIds: [1, 20],
            beatId: beatOf(4),
            labelFor: () => "T1, Riser",
        });
        expect(plan.newCues).toEqual([
            {
                type: "visible",
                beatId: beatOf(4),
                value: "builtin:visible.off",
                settings: {},
                marcherIds: [1, 20],
                label: "T1, Riser",
            },
        ]);
    });

    it("takes the selection out of its other Visible cue on that count", () => {
        const off = stored(4, false, [1, 2]);
        const plan = planVisibleSet({
            cues: [off],
            on: true,
            marcherIds: [2],
            beatId: beatOf(4),
            labelFor: () => null,
        });
        expect(plan.modifiedCues).toEqual([
            expect.objectContaining({ id: off.id, marcherIds: [1] }),
        ]);
        expect(plan.newCues).toHaveLength(1);
    });

    it("knows when everyone selected is already off, or on", () => {
        const cues = [stored(4, false, [1, 20])];
        const show = compileShowCues(MARCHERS, BEATS, cues, [], new Set([20]));
        const at = (on: boolean, ids: number[], count: number) =>
            visibleAlready({
                compiled: show.compiled,
                on,
                marcherIds: ids,
                count,
            });
        expect(at(false, [1, 20], 4)).toBe(true);
        expect(at(false, [1, 2], 4)).toBe(false);
        expect(at(true, [1, 20], 3)).toBe(true);
        expect(at(true, [], 3)).toBe(false);
    });
});

describe("props off the field in the 3D View (fork #1245)", () => {
    it("says a prop is off from its cue's count, and leaves out props with none", () => {
        const shown = propShown(BEATS, [stored(4, false, [20])], [20, 21]);
        const at = shown.get(20)!;
        // Count c is spec beat c + 1
        expect(at(4)).toBe(true);
        expect(at(5)).toBe(false);
        expect(shown.has(21)).toBe(false);
    });
});

describe("the Visible lane (fork #1245)", () => {
    /** The Visible lane's rows for `takers` (performers and props), with `selectedIds` selected */
    const rowsFor = (
        cues: ReturnType<typeof stored>[],
        takers: number[],
        propIds: number[],
        selectedIds: number[] = [],
    ) => {
        const show = compileShowCues(
            MARCHERS,
            BEATS,
            cues,
            [],
            new Set(propIds),
        );
        return kindRows({
            type: "visible",
            cues,
            history: cueHistory({
                type: "visible",
                compiled: show.compiled,
                usual: new Map(takers.map((id) => [id, "on" as const])),
            }),
            countOfBeat: show.countOfBeat,
            selectedIds,
            sections: [],
            tags: [],
        });
    };

    it("draws when the selected performers and props go off and come back on", () => {
        const off = stored(4, false, [1, 20]);
        const on = stored(10, true, [1, 20]);
        const rows = rowsFor([off, on], [1, 2, 20], [20], [1, 20]);
        // On the field before their first cue: nothing drawn there
        expect(rows.main.map((p) => [p.from, p.to, p.holds, p.cueId])).toEqual([
            [4, 10, "off", off.id],
            [10, 16, "on", on.id],
        ]);
        // With nobody selected the row is everyone's: Trumpet 2 is never hidden, so the cues
        // are for part of them, marked on their counts and drawn on a row of their own
        const everyone = rowsFor([off, on], [1, 2, 20], [20]);
        expect(everyone.main).toEqual([]);
        expect(everyone.marks.map((m) => m.count)).toEqual([4, 10]);
        expect(everyone.parts).toHaveLength(1);
        expect(everyone.parts[0]!.marcherIds).toEqual([1, 20]);
    });

    it("leaves out marchers that don't take Visible cues", () => {
        const rows = rowsFor([stored(4, false, [1, 2])], [1], []);
        expect(rows.subject).toEqual([1]);
        // Made for everyone who takes it here: their own bar, not a wider cue's
        expect(rows.main).toMatchObject([
            { from: 4, holds: "off", quiet: false },
        ]);
    });

    it("moving a Visible cue onto one that does the same joins it", () => {
        const a = stored(4, false, [1]);
        const b = stored(6, false, [2]);
        const plan = planCueChange({
            cues: [a, b],
            cueId: a.id,
            change: { beatId: beatOf(6) },
            relabelFor: () => null,
        });
        expect(plan.deletedCueIds).toEqual([b.id]);
        expect(plan.modifiedCues).toEqual([
            expect.objectContaining({
                id: a.id,
                beatId: beatOf(6),
                marcherIds: [1, 2],
            }),
        ]);
    });
});

describe("who's off the field at a beat, for the field and the exports (fork #1245)", () => {
    // Resolver beat b is the start of count b - 1 here: beat 0 is the fixed beat at 0
    const show = (cues: DatabaseCue[]) => ({
        ...compileShowCues(MARCHERS, BEATS, cues, [], new Set([20])),
        cues,
        marchers: MARCHERS,
        propIds: new Set([20]),
    });

    it("is null for a show with no Visible cue", () => {
        expect(offFieldAt(show([]), BEATS)).toBeNull();
    });

    it("puts performers and props off from their cue's count until they're back on", () => {
        const offAt = offFieldAt(
            show([stored(4, false, [1, 20]), stored(8, true, [1])]),
            BEATS,
        )!;
        const beatOfCount = (count: number) => count + 1;
        expect(offAt(1, beatOfCount(3))).toBe(false);
        expect(offAt(1, beatOfCount(4))).toBe(true);
        expect(offAt(20, beatOfCount(4))).toBe(true);
        expect(offAt(2, beatOfCount(4))).toBe(false);
        expect(offAt(1, beatOfCount(8))).toBe(false);
        expect(offAt(20, beatOfCount(12))).toBe(true);
        // Equipment and anyone else the show doesn't know take no Visible cue
        expect(offAt(99, beatOfCount(4))).toBe(false);
    });
});
