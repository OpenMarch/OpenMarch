// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    cueEdgeDrag,
    cueNeighbours,
    endAtCount,
    transitionForTurn,
    turnCounts,
    turnStartDrag,
} from "../cueEdges";
import { compileShowCues } from "../showCues";
import { consolidateRow, kindHistory, rosterOf } from "../consolidate";

/** A cue on beat 10; the row's next cue starts on beat 30. */
const momentary = { start: 10, length: 8 };
const lasting = { start: 10, length: null };
const until = 30;

describe("dragging a cue's end edge (#992)", () => {
    it("changes a momentary cue's length", () => {
        expect(
            cueEdgeDrag({ edge: "end", cue: momentary, until, delta: 4 }),
        ).toEqual({ start: 10, length: 12, end: 22 });
        expect(
            cueEdgeDrag({ edge: "end", cue: momentary, until, delta: -3 }),
        ).toEqual({ start: 10, length: 5, end: 15 });
    });

    it("makes a lasting cue momentary, ending where it's dropped", () => {
        expect(
            cueEdgeDrag({ edge: "end", cue: lasting, until, delta: -12 }),
        ).toEqual({ start: 10, length: 8, end: 18 });
    });

    it("makes it lasting again on reaching or passing the row's next cue", () => {
        expect(
            cueEdgeDrag({ edge: "end", cue: momentary, until, delta: 12 }),
        ).toEqual({ start: 10, length: null, end: 30 });
        expect(
            cueEdgeDrag({ edge: "end", cue: momentary, until, delta: 40 }),
        ).toEqual({ start: 10, length: null, end: 30 });
        // A lasting cue dragged nowhere, or past its end, stays lasting
        expect(
            cueEdgeDrag({ edge: "end", cue: lasting, until, delta: 0 }),
        ).toEqual({ start: 10, length: null, end: 30 });
    });

    it("never ends before it starts: at least 1 count", () => {
        expect(
            cueEdgeDrag({ edge: "end", cue: momentary, until, delta: -50 }),
        ).toEqual({ start: 10, length: 1, end: 11 });
        expect(
            cueEdgeDrag({ edge: "end", cue: lasting, until, delta: -50 }),
        ).toEqual({ start: 10, length: 1, end: 11 });
    });
});

describe("dragging a cue's start edge (#992)", () => {
    it("moves a momentary cue's start and keeps its end", () => {
        expect(
            cueEdgeDrag({ edge: "start", cue: momentary, until, delta: 3 }),
        ).toEqual({ start: 13, length: 5, end: 18 });
        expect(
            cueEdgeDrag({ edge: "start", cue: momentary, until, delta: -4 }),
        ).toEqual({ start: 6, length: 12, end: 18 });
    });

    it("moves a lasting cue's start; it still lasts until the next cue", () => {
        expect(
            cueEdgeDrag({ edge: "start", cue: lasting, until, delta: 5 }),
        ).toEqual({ start: 15, length: null, end: 30 });
    });

    it("stops a count before the end, and no earlier than the first beat", () => {
        expect(
            cueEdgeDrag({ edge: "start", cue: momentary, until, delta: 20 }),
        ).toEqual({ start: 17, length: 1, end: 18 });
        expect(
            cueEdgeDrag({ edge: "start", cue: lasting, until, delta: 50 }),
        ).toEqual({ start: 29, length: null, end: 30 });
        expect(
            cueEdgeDrag({ edge: "start", cue: momentary, until, delta: -20 }),
        ).toEqual({ start: 1, length: 17, end: 18 });
    });
});

/** A real catalog item per cue id, so the compile reads them. */
const ITEMS = ["rifle", "sabre", "flag", "tuba", "trumpet", "snare"];
/** An Equipment cue for performers 1 and 2 on count `count` (beat ids are 100 + count). */
const cueAt = (
    id: number,
    count: number,
    length: number | null = null,
    marcherIds = [1, 2],
): DatabaseCue => ({
    id,
    type: "equipment",
    beatId: 100 + count,
    value: `builtin:equipment.${ITEMS[id - 1]}`,
    settings: {},
    length,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
});
const countOf = (beatId: number) => beatId - 100;
/** The show's last count */
const SHOW_END = 96;

/** Drags `cue`'s `edge` by `delta` among `cues`, as the lane does. */
function drag(
    cues: DatabaseCue[],
    cue: DatabaseCue,
    edge: "start" | "end",
    delta: number,
) {
    const near = cueNeighbours({ cues, cue, countOf });
    return cueEdgeDrag({
        edge,
        cue: { start: countOf(cue.beatId), length: cue.length },
        until: near.nextLasting ?? SHOW_END,
        nextMomentary: near.nextMomentary,
        previous: near.previous,
        delta,
    });
}

// Review of #1041 (after d6c26b3d3): the bugs in the edge maths, each as its scenario
describe("cue edges among the performers' other cues (#992 review)", () => {
    it("a momentary cue after a lasting one stays momentary, and can be lengthened", () => {
        // Rifle lasting @10, Sabre momentary @20 for 4, Flag lasting @60
        const sabre = cueAt(2, 20, 4);
        const cues = [cueAt(1, 10), sabre, cueAt(3, 60)];
        expect(drag(cues, sabre, "end", 0)).toEqual({
            start: 20,
            length: 4,
            end: 24,
        });
        expect(drag(cues, sabre, "end", 2)).toEqual({
            start: 20,
            length: 6,
            end: 26,
        });
        // Only the next lasting cue makes it lasting again
        expect(drag(cues, sabre, "end", 40)).toEqual({
            start: 20,
            length: null,
            end: 60,
        });
    });

    it("reaching a momentary next cue stops there and stays momentary", () => {
        // Sabre momentary @10 for 4, Rifle momentary @30 for 2, nothing else
        const sabre = cueAt(1, 10, 4);
        const cues = [sabre, cueAt(2, 30, 2)];
        expect(drag(cues, sabre, "end", 16)).toEqual({
            start: 10,
            length: 20,
            end: 30,
        });
        expect(drag(cues, sabre, "end", 30)).toEqual({
            start: 10,
            length: 20,
            end: 30,
        });
    });

    it("a lasting cue's start edge stops just after the previous cue, keeping its end", () => {
        // Rifle lasting @5, Sabre lasting @10, Flag lasting @60
        const sabre = cueAt(2, 10);
        const cues = [cueAt(1, 5), sabre, cueAt(3, 60)];
        expect(drag(cues, sabre, "start", -7)).toEqual({
            start: 6,
            length: null,
            end: 60,
        });
    });

    it("End cue at playhead follows the same rule: refused past the next lasting cue", () => {
        // Rifle lasting @10, Sabre lasting @20, playhead on 30
        const rifle = cueAt(1, 10);
        const cues = [rifle, cueAt(2, 20)];
        expect(
            endAtCount({
                cues,
                cue: rifle,
                countOf,
                count: 30,
                showEnd: SHOW_END,
            }),
        ).toEqual({ refused: "pastNext" });
        expect(
            endAtCount({
                cues,
                cue: rifle,
                countOf,
                count: 15,
                showEnd: SHOW_END,
            }),
        ).toEqual({ length: 5 });
        // At the next lasting cue's count: it already ends there
        expect(
            endAtCount({
                cues,
                cue: rifle,
                countOf,
                count: 20,
                showEnd: SHOW_END,
            }),
        ).toEqual({ refused: "endsThere" });
        expect(
            endAtCount({
                cues,
                cue: rifle,
                countOf,
                count: 10,
                showEnd: SHOW_END,
            }),
        ).toEqual({ refused: "beforeStart" });
    });

    it("finds the neighbours among cues for any of the cue's performers, not other people's", () => {
        const cue = cueAt(5, 20, 4);
        const near = cueNeighbours({
            cues: [
                cueAt(1, 10),
                cueAt(2, 15, 2, [3]),
                cue,
                cueAt(3, 30, 2, [2]),
                cueAt(4, 50, null, [1]),
                cueAt(6, 40, null, [9]),
            ],
            cue,
            countOf,
        });
        expect(near).toEqual({
            previous: 10,
            nextLasting: 50,
            nextMomentary: 30,
        });
    });

    it("what the drags write is what the lane then shows", () => {
        const guard = [1, 2].map((id) => ({
            id,
            section: "Color Guard",
            drill_prefix: "G",
            drill_order: id,
        }));
        const beats = [
            { id: 1, position: 0, duration: 0 },
            ...Array.from({ length: 96 }, (_, c) => ({
                id: 100 + c,
                position: c + 1,
                duration: 0.5,
            })),
        ];
        // The guard's row as the lane reads it: what they hold, and what they do over it
        const pieces = (cues: DatabaseCue[]) => {
            const show = compileShowCues(guard, beats, cues);
            const row = consolidateRow(
                { key: "guard", people: [1, 2] },
                kindHistory({
                    type: "equipment",
                    compiled: show.compiled,
                    ids: [1, 2],
                }),
                rosterOf(guard),
            );
            return {
                held: row.held
                    .filter((d) => d.cueIds.length > 0)
                    .map((d) => [d.from, d.to, ...d.cueIds]),
                moves: row.moves.map((d) => [d.from, d.to, ...d.cueIds]),
            };
        };
        // Scenario 1, Sabre lengthened to 6 counts: a toss over the rifle, which they hold on
        const sabre = cueAt(2, 20, 4);
        const one = [cueAt(1, 10), sabre, cueAt(3, 60)];
        const longer = drag(one, sabre, "end", 2);
        expect(
            pieces([cueAt(1, 10), cueAt(2, 20, longer.length), cueAt(3, 60)]),
        ).toEqual({
            held: [
                [10, 60, 1],
                [60, 96, 3],
            ],
            moves: [[20, 26, 2]],
        });
        // Scenario 3, Sabre's start dragged back: it keeps counts 10 to 59
        const lasting = cueAt(2, 10);
        const three = [cueAt(1, 5), lasting, cueAt(3, 60)];
        const earlier = drag(three, lasting, "start", -7);
        expect(
            pieces([cueAt(1, 5), cueAt(2, earlier.start), cueAt(3, 60)]),
        ).toEqual({
            held: [
                [5, 6, 1],
                [6, 60, 2],
                [60, 96, 3],
            ],
            moves: [],
        });
    });
});

describe("where a Facing turn starts (#993)", () => {
    it("counts a turn's transition inclusively: L counts lead into the cue over L − 1", () => {
        expect(turnCounts(null)).toBe(0);
        expect(turnCounts(1)).toBe(0);
        expect(turnCounts(3)).toBe(2);
        expect(transitionForTurn(0)).toBeNull();
        expect(transitionForTurn(2)).toBe(3);
    });

    it("grows the turn backwards from the result, keeping the result on its count", () => {
        // A cue on count 10, the cue before it on count 4
        const at = (delta: number, transition: number | null = null) =>
            turnStartDrag({ count: 10, transition, floor: 4, delta });
        // From an instant cue: two counts left is a 2-count turn, stored as 3
        expect(at(-2)).toEqual({ transition: 3, start: 8 });
        // From a 2-count turn's start: one more count
        expect(at(-1, 3)).toEqual({ transition: 4, start: 7 });
        // Back to the cue's count, or past it: instant
        expect(at(2, 3)).toEqual({ transition: null, start: 10 });
        expect(at(5)).toEqual({ transition: null, start: 10 });
    });

    it("never starts the turn before the cue before it", () => {
        expect(
            turnStartDrag({ count: 10, transition: null, floor: 4, delta: -9 }),
        ).toEqual({ transition: 7, start: 4 });
    });
});
