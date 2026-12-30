// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    cuesRowBeatAt,
    cuesRowMarks,
    cuesRowPath,
    CUES_ROW_MARK,
} from "../cuesRow";

/** Counts 0..7 are beats 10..17 */
const beatIds = [10, 11, 12, 13, 14, 15, 16, 17];
const countOfBeat = new Map(beatIds.map((id, count) => [id, count]));
const cue = (id: number, type: string, beatId: number) => ({
    id,
    type,
    beatId,
});
/** The view axis: one beat per count */
const viewBeatOf = (count: number) => count;

describe("the Cues row's marks", () => {
    it("has one mark per cue at its count, by kind in lane order", () => {
        const marks = cuesRowMarks(
            {
                cues: [
                    cue(1, "visible", 14),
                    cue(2, "equipment", 12),
                    cue(3, "facing", 10),
                    cue(4, "equipment", 10),
                    cue(5, "posture", 11),
                    cue(6, "position", 13),
                ],
                countOfBeat,
            },
            viewBeatOf,
        );
        expect(marks).toEqual([
            { kind: "position", beats: [3] },
            { kind: "posture", beats: [1] },
            { kind: "facing", beats: [0] },
            { kind: "equipment", beats: [0, 2] },
            { kind: "visible", beats: [4] },
        ]);
    });

    it("leaves out a kind with no cues, so its row takes no room", () => {
        const marks = cuesRowMarks(
            { cues: [cue(1, "facing", 13)], countOfBeat },
            viewBeatOf,
        );
        expect(marks.map((m) => m.kind)).toEqual(["facing"]);
    });

    it("draws cues of a kind on the same count as one mark", () => {
        const marks = cuesRowMarks(
            {
                cues: [
                    cue(1, "equipment", 12),
                    cue(2, "equipment", 12),
                    cue(3, "equipment", 11),
                ],
                countOfBeat,
            },
            viewBeatOf,
        );
        expect(marks).toEqual([{ kind: "equipment", beats: [1, 2] }]);
    });

    it("skips a cue on a beat with no count, and kinds with no lane", () => {
        const marks = cuesRowMarks(
            {
                cues: [cue(1, "equipment", 99), cue(2, "look", 12)],
                countOfBeat,
            },
            viewBeatOf,
        );
        expect(marks).toEqual([]);
    });

    it("is nothing for a show with no cues", () => {
        expect(cuesRowMarks({ cues: [], countOfBeat }, viewBeatOf)).toEqual([]);
    });
});

describe("the Cues row's drawing", () => {
    it("is one path for a kind: a small box at each count", () => {
        expect(
            cuesRowPath([0, 2], { pixelsPerBeat: 10, top: 6, height: 4 }),
        ).toBe(
            `M0 6h${CUES_ROW_MARK}v4h-${CUES_ROW_MARK}zM20 6h${CUES_ROW_MARK}v4h-${CUES_ROW_MARK}z`,
        );
    });

    it("is empty with no marks", () => {
        expect(cuesRowPath([], { pixelsPerBeat: 10, top: 6, height: 4 })).toBe(
            "",
        );
    });
});

describe("the count a click on the Cues row lands on", () => {
    const marks = [
        { kind: "equipment" as const, beats: [2, 12] },
        { kind: "facing" as const, beats: [6] },
    ];

    it("is the cue's own count for a click on or beside its mark", () => {
        // 10 px a beat: the mark at count 6 is at 60 px
        expect(cuesRowBeatAt(61, 10, marks)).toBe(6);
        expect(cuesRowBeatAt(55, 10, marks)).toBe(6);
        expect(cuesRowBeatAt(66, 10, marks)).toBe(6);
    });

    it("is the nearest whole count away from every mark", () => {
        expect(cuesRowBeatAt(87, 10, marks)).toBe(9);
        expect(cuesRowBeatAt(93, 10, marks)).toBe(9);
    });

    it("picks the nearest of two marks close together", () => {
        // 2 px a beat: counts 2 and 6 are 8 px apart
        expect(cuesRowBeatAt(7, 2, marks)).toBe(2);
        expect(cuesRowBeatAt(10, 2, marks)).toBe(6);
    });

    it("never lands before the first count", () => {
        expect(cuesRowBeatAt(-30, 10, [])).toBe(0);
    });
});
