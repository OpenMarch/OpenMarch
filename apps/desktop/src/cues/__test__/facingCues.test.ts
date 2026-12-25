// @vitest-environment node
import { describe, expect, it } from "vitest";
import { facingAt, travelHeadings } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { planCueChange, planCuesMove } from "../equipment";
import {
    facingAlready,
    facingLane,
    facingRowsFor,
    facingValueOf,
    planFacingSet,
    selectionAfterKeyClick,
    turnLabel,
} from "../facing";

/** Four trumpets over 32 counts. Beat 0 is the fixed first beat; counts 0–31 are ids 100–131. */
const MARCHERS = [1, 2, 3, 4].map((id) => ({ id, section: "Trumpet" }));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;

let nextId = 1;
const stored = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "facing",
    beatId: beatOf(count),
    value,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});
const label = () => null;

describe("setting a facing (#993)", () => {
    it("writes one lasting, instant cue at the playhead for the selection", () => {
        const plan = planFacingSet({
            cues: [],
            choice: { kind: "side2" },
            marcherIds: [1, 2],
            beatId: beatOf(8),
            labelFor: () => "Trumpets",
        });
        expect(plan.newCues).toEqual([
            {
                type: "facing",
                beatId: beatOf(8),
                value: "builtin:facing.side2",
                settings: {},
                marcherIds: [1, 2],
                label: "Trumpets",
            },
        ]);
    });

    it("stores Angle… as its exact degrees", () => {
        expect(facingValueOf({ kind: "angle", degrees: -270 })).toEqual({
            value: "builtin:facing.angle",
            settings: { degrees: -270 },
        });
    });

    it("takes the selection out of the other Facing cues on that count", () => {
        const back = stored(8, "builtin:facing.back", [1, 2, 3]);
        const plan = planFacingSet({
            cues: [back],
            choice: { kind: "side1" },
            marcherIds: [1, 2],
            beatId: beatOf(8),
            labelFor: label,
        });
        expect(plan.modifiedCues).toEqual([
            { id: back.id, marcherIds: [3], label: null },
        ]);
        expect(plan.newCues).toHaveLength(1);
    });

    it("joins a cue on that count that sets the same facing", () => {
        const side = stored(8, "builtin:facing.side1", [3]);
        const plan = planFacingSet({
            cues: [side],
            choice: { kind: "side1" },
            marcherIds: [1],
            beatId: beatOf(8),
            labelFor: label,
        });
        expect(plan.newCues).toEqual([]);
        expect(plan.modifiedCues).toEqual([
            { id: side.id, marcherIds: [1, 3], label: null },
        ]);
    });

    it("never joins an angle of other degrees", () => {
        const angle = stored(8, "builtin:facing.angle", [3], {
            settings: { degrees: 45 },
        });
        const plan = planFacingSet({
            cues: [angle],
            choice: { kind: "angle", degrees: 90 },
            marcherIds: [1],
            beatId: beatOf(8),
            labelFor: label,
        });
        expect(plan.newCues).toHaveLength(1);
        expect(plan.modifiedCues).toEqual([]);
    });

    it("says when everyone selected already faces that way, from any number of spins", () => {
        const cues = [
            stored(2, "builtin:facing.angle", [1], {
                settings: { degrees: 360 },
            }),
            stored(2, "builtin:facing.side2", [2]),
            stored(2, "builtin:facing.travel", [3]),
        ];
        const show = compileShowCues(MARCHERS, BEATS, cues);
        const at = (
            choice: Parameters<typeof facingAlready>[0]["choice"],
            ids: number[],
        ) =>
            facingAlready({
                compiled: show.compiled,
                choice,
                marcherIds: ids,
                count: 8,
            });
        expect(at({ kind: "front" }, [1])).toBe(true);
        expect(at({ kind: "front" }, [1, 2])).toBe(false);
        expect(at({ kind: "side2" }, [2])).toBe(true);
        expect(at({ kind: "turnLeft" }, [1])).toBe(false);
        expect(at({ kind: "angle", degrees: 360 }, [1])).toBe(true);
        expect(at({ kind: "angle", degrees: 0 }, [1])).toBe(false);
        expect(at({ kind: "front" }, [])).toBe(false);
        expect(at({ kind: "travel" }, [3])).toBe(true);
        expect(at({ kind: "travel" }, [2, 3])).toBe(false);
        expect(at({ kind: "front" }, [3])).toBe(false);
    });

    it("starts bass drums on side 2 in the editor's compile, so the menu checks Side 2", () => {
        const show = compileShowCues(
            [
                { id: 1, section: "Bass Drum" },
                { id: 2, section: "Trumpet" },
            ],
            BEATS,
            [],
        );
        expect(facingAt(show.compiled, 1, 0)).toBe(90);
        expect(facingAt(show.compiled, 2, 0)).toBe(0);
        const checked = (kind: "front" | "side2") =>
            facingAlready({
                compiled: show.compiled,
                choice: { kind },
                marcherIds: [1],
                count: 8,
            });
        expect(checked("side2")).toBe(true);
        expect(checked("front")).toBe(false);
    });
});

describe("stretching a turn (#993)", () => {
    it("sets how many counts a turn takes, and back to instant", () => {
        const turn = stored(8, "builtin:facing.back", [1]);
        const cues = [turn];
        const relabelFor = () => null;
        expect(
            planCueChange({
                cues,
                cueId: turn.id,
                change: { transition: 3 },
                relabelFor,
            }).modifiedCues,
        ).toEqual([{ id: turn.id, transition: 3 }]);
        // A transition of 3, counted inclusively: the turn leads into count 8 over 2 counts
        const stretched = { ...turn, transition: 3 };
        expect(
            planCueChange({
                cues: [stretched],
                cueId: turn.id,
                change: { transition: null },
                relabelFor,
            }).modifiedCues,
        ).toEqual([{ id: turn.id, transition: null }]);
        const show = compileShowCues(MARCHERS, BEATS, [stretched]);
        expect(facingAt(show.compiled, 1, 6)).toBe(0);
        expect(facingAt(show.compiled, 1, 7)).toBe(90);
        expect(facingAt(show.compiled, 1, 8)).toBe(180);
    });

    it("moves a turn onto a count where its performers have another: theirs is replaced", () => {
        const a = stored(8, "builtin:facing.back", [1, 2]);
        const b = stored(12, "builtin:facing.side1", [1]);
        const plan = planCueChange({
            cues: [a, b],
            cueId: a.id,
            change: { beatId: beatOf(12) },
            relabelFor: label,
        });
        expect(plan.deletedCueIds).toEqual([b.id]);
        expect(plan.modifiedCues).toEqual([{ id: a.id, beatId: beatOf(12) }]);
    });
});

describe("the Facing lane (#993)", () => {
    it("draws a row per facing history: turns striped, holds solid", () => {
        const cues = [
            stored(8, "builtin:facing.side2", [1, 2], { transition: 3 }),
            stored(8, "builtin:facing.angle", [3], {
                settings: { degrees: 360 },
                transition: 3,
            }),
        ];
        const show = compileShowCues(MARCHERS, BEATS, cues);
        const lane = facingLane({
            compiled: show.compiled,
            cues,
            marcherIds: [1, 2, 3, 4],
        });
        expect(lane.rows.map((r) => r.marcherIds)).toEqual([[1, 2], [3]]);
        expect(
            lane.rows[0]!.pieces.map((p) => [
                p.from,
                p.to,
                p.kind,
                p.fromDegrees,
                p.degrees,
                p.cueId,
            ]),
        ).toEqual([
            // The turn leads into the cue's count, and the result holds from there
            [0, 6, "hold", 0, 0, null],
            [6, 8, "turn", 0, 90, cues[0]!.id],
            [8, 32, "hold", 90, 90, cues[0]!.id],
        ]);
        // an instant turn has no stripe: its hold starts on its count
        const instant = [stored(4, "builtin:facing.back", [4])];
        const one = facingLane({
            compiled: compileShowCues(MARCHERS, BEATS, instant).compiled,
            cues: instant,
            marcherIds: [4],
        });
        expect(one.rows[0]!.pieces.map((p) => [p.from, p.to, p.kind])).toEqual([
            [0, 4, "hold"],
            [4, 32, "hold"],
        ]);
    });

    it.each([null, 3])(
        "keeps performers who follow their own paths in one row, turning into them over %s counts",
        (transition) => {
            const cues = [
                stored(4, "builtin:facing.travel", [1, 2, 3, 4], {
                    transition,
                }),
            ];
            // each on a circle of another size
            const path = (id: number) =>
                travelHeadings(
                    32,
                    (c) => [
                        Math.sin(c / (5 + id)) * 9,
                        Math.cos(c / (5 + id)) * 9,
                    ],
                    0.01,
                );
            const lane = facingLane({
                compiled: compileShowCues(
                    MARCHERS,
                    BEATS,
                    cues,
                    [],
                    undefined,
                    path,
                ).compiled,
                cues,
                marcherIds: [1, 2, 3, 4],
            });
            expect(lane.rows.map((r) => r.marcherIds)).toEqual([[1, 2, 3, 4]]);
        },
    );

    it("draws a prop's turns in a row of its own, and leaves equipment out (2026-12-05)", () => {
        // Marcher 20 is a prop, 21 an equipment item: the compile has the props alone
        const cues = [
            stored(8, "builtin:facing.angle", [20, 21], {
                settings: { degrees: 90 },
                transition: 3,
            }),
        ];
        const show = compileShowCues(MARCHERS, BEATS, cues, [], new Set([20]));
        expect(facingAt(show.compiled, 20, 8)).toBe(90);
        expect(show.compiled.segments(21, "facing")).toEqual([]);
        const lane = facingLane({
            compiled: show.compiled,
            cues,
            marcherIds: [1, 2, 3, 4, 20],
        });
        expect(lane.rows.map((r) => r.marcherIds)).toEqual([[20]]);
        expect(lane.keys).toEqual([
            { count: 8, cueIds: [cues[0]!.id], marcherIds: [20] },
        ]);
    });

    it("names a turn by its angles, and a hold by its facing", () => {
        const names = {
            front: "Front",
            back: "Back",
            side1: "Side 1",
            side2: "Side 2",
        };
        expect(
            turnLabel({ kind: "turn", fromDegrees: 0, degrees: 90 }, names),
        ).toBe("0° → 90°");
        expect(
            turnLabel({ kind: "hold", fromDegrees: 90, degrees: 90 }, names),
        ).toBe("Side 2 · 90°");
        expect(
            turnLabel({ kind: "hold", fromDegrees: 360, degrees: 360 }, names),
        ).toBe("Front · 360°");
        expect(
            turnLabel({ kind: "hold", fromDegrees: 45, degrees: 45 }, names),
        ).toBe("45°");
        expect(
            turnLabel({ kind: "hold", fromDegrees: -90, degrees: -90 }, names),
        ).toBe("Side 1 · −90°");
    });
});

describe("one row of keyframes (#1315)", () => {
    // Three sections: 1–2 turn to side 2 over 3 counts and 3 turns instantly, both landing on
    // count 8; 4 faces the back on count 16
    const sections = () => [
        stored(8, "builtin:facing.side2", [1, 2], { transition: 4 }),
        stored(8, "builtin:facing.back", [3]),
        stored(16, "builtin:facing.back", [4], { transition: 2 }),
    ];
    const laneOf = (cues: DatabaseCue[]) =>
        facingLane({
            compiled: compileShowCues(MARCHERS, BEATS, cues).compiled,
            cues,
            marcherIds: [1, 2, 3, 4],
        });

    it("gives each count one keyframe, shared by every cue on it whatever its turn", () => {
        const cues = sections();
        const lane = laneOf(cues);
        expect(lane.keys).toEqual([
            {
                count: 8,
                cueIds: [cues[0]!.id, cues[1]!.id],
                marcherIds: [1, 2, 3],
            },
            { count: 16, cueIds: [cues[2]!.id], marcherIds: [4] },
        ]);
        expect(lane.rows).toHaveLength(3);
    });

    it("draws rows only for the selection's groups", () => {
        const lane = laneOf(sections());
        expect(facingRowsFor(lane.rows, [])).toEqual([]);
        expect(facingRowsFor(lane.rows, [2]).map((r) => r.marcherIds)).toEqual([
            [1, 2],
        ]);
        expect(
            facingRowsFor(lane.rows, [2, 4]).map((r) => r.marcherIds),
        ).toEqual([[1, 2], [4]]);
    });

    it("selects who changes on a keyframe; Shift adds them, or takes them out when all are in", () => {
        const key = { marcherIds: [1, 2, 3] };
        expect(selectionAfterKeyClick([4], key, false)).toEqual([1, 2, 3]);
        expect(selectionAfterKeyClick([4, 1], key, true)).toEqual([4, 1, 2, 3]);
        expect(selectionAfterKeyClick([3, 4, 1, 2], key, true)).toEqual([4]);
    });

    it("moves every cue on a keyframe's count together, each keeping its turn", () => {
        const cues = sections();
        const plan = planCuesMove({
            cues,
            cueIds: [cues[0]!.id, cues[1]!.id],
            beatId: beatOf(10),
            relabelFor: label,
        });
        expect(plan.deletedCueIds).toEqual([]);
        expect(plan.modifiedCues).toEqual([
            { id: cues[0]!.id, beatId: beatOf(10) },
            { id: cues[1]!.id, beatId: beatOf(10) },
        ]);
        expect(
            planCuesMove({
                cues,
                cueIds: [cues[2]!.id],
                beatId: beatOf(16),
                relabelFor: label,
            }).modifiedCues,
        ).toEqual([]);
    });

    it("moving a keyframe onto another count wins there, as moving one cue does", () => {
        const cues = sections();
        // Count 8's cues onto count 16: 4's cue there keeps its own performers
        const plan = planCuesMove({
            cues,
            cueIds: [cues[0]!.id, cues[1]!.id],
            beatId: beatOf(16),
            relabelFor: label,
        });
        expect(plan.modifiedCues.map((m) => [m.id, m.beatId])).toEqual([
            [cues[0]!.id, beatOf(16)],
            [cues[1]!.id, beatOf(16)],
        ]);
        // One cue alone moves as it always has
        const merged = planCuesMove({
            cues: [cues[1]!, cues[2]!],
            cueIds: [cues[1]!.id],
            beatId: beatOf(16),
            relabelFor: label,
        });
        const single = planCueChange({
            cues: [cues[1]!, cues[2]!],
            cueId: cues[1]!.id,
            change: { beatId: beatOf(16) },
            relabelFor: label,
        });
        expect(merged.deletedCueIds).toEqual(single.deletedCueIds);
    });

    it("keeps the diamond of an instant cue whose hold the next turn swallows (#1384)", () => {
        // 1 faces the back at once on count 8, then turns to side 1 over counts 8–12: the turn
        // starts on count 8, so nothing of the instant cue is drawn in its row
        const instant = stored(8, "builtin:facing.back", [1], {
            transition: 0,
        });
        const turn = stored(12, "builtin:facing.side1", [1], {
            transition: 5,
        });
        const lane = laneOf([instant, turn]);
        expect(lane.rows[0]!.pieces.some((p) => p.cueId === instant.id)).toBe(
            false,
        );
        expect(lane.keys).toEqual([
            { count: 8, cueIds: [instant.id], marcherIds: [1] },
            { count: 12, cueIds: [turn.id], marcherIds: [1] },
        ]);
    });
});
