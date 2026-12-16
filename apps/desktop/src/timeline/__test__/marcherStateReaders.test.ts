// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    heldAt,
    isKeyframeAt,
    marcherStateAt,
    marcherStateOnPage,
    notDefinedAt,
    offKeyframeAt,
    readMarcherState,
    readMarcherStates,
    selectionKeyframes,
    type MarcherState,
    type NamedFlag,
    type StateSpan,
} from "../marcherState";
import { selectionHolds, type HoldBarKind } from "../timelineHoldBars";

/**
 * Every reader of a marcher's state gives the same answer (fork #1507): the field's look, the
 * timeline's diamonds, the info panel's line, the info panel's Held count and the timeline's hold
 * bars all read `marcherState.ts`.
 *
 * The case that could split them is a saved hold over a count where the marcher is also in a
 * move. A saved file never has it (`E-H1` at commit, the trim in `timelineHeldUpkeep`), but the
 * renderer sees it for a moment when the marks are older than the resolver (an undo or redo). A
 * move wins: the marcher is Moving, and Defined where the move lands.
 */

const SHOW_END = 32;
const FLAGS: NamedFlag[] = [
    { beat: 0, name: "1" },
    { beat: 8, name: "2" },
    { beat: 16, name: "3" },
    { beat: 24, name: "4" },
    { beat: 32, name: "5" },
];

const hold = (start: number, end: number): StateSpan => ({
    start,
    end,
    kind: "hold",
});
const move = (start: number, end: number): StateSpan => ({
    start,
    end,
    kind: "join",
    assignmentEnd: end,
});
const mark = (marcherId: number, start: number, end: number) => ({
    id: marcherId * 100 + start,
    marcherId,
    start,
    end,
});

type Show = {
    spans: Record<number, StateSpan[]>;
    marks: ReturnType<typeof mark>[];
};

/** What each reader says about marcher `id` at `beat`. */
function readers({ spans, marks }: Show, id: number, beat: number) {
    const ids = Object.keys(spans).map(Number);
    const spansOf = (marcherId: number) => spans[marcherId]!;
    const reads = readMarcherStates(ids, spansOf, marks);
    const state = marcherStateAt(reads.get(id)!, beat);
    // The timeline's hold bars: the bar over the count (`[start, end)` holds the counts after
    // `start`, up to `end`)
    const { bars } = selectionHolds({
        marcherIds: ids,
        spansOf,
        marks,
        showEnd: SHOW_END,
    });
    const over = bars.filter(
        (b) => b.marcherIds.includes(id) && b.start < beat && beat <= b.end,
    );
    return {
        state,
        // The info panel's Held count
        counted: heldAt(reads, beat).has(id),
        // The timeline's diamonds
        keyframe: isKeyframeAt(reads.get(id)!.keyframes, beat),
        // The field's look: dashed when Not defined, the quiet look off a keyframe
        dashed: notDefinedAt(reads, beat).has(id),
        offKeyframe: offKeyframeAt(reads, beat).has(id),
        bars: over.map((b) => b.kind),
    };
}

/** What every reader should say for a marcher in `state`. */
const expected = (state: MarcherState) => ({
    state,
    counted: state === "held",
    keyframe: state === "defined",
    dashed: state === "notDefined",
    offKeyframe: state !== "defined",
    bars: (state === "held" || state === "notDefined"
        ? [state]
        : []) satisfies HoldBarKind[],
});

// The first page (count 0) too: everyone is Defined there
const everyCount = Array.from({ length: SHOW_END + 1 }, (_, i) => i);

describe("every reader of a marcher's state agrees (fork #1507)", () => {
    // Marcher 1 walks to Page 2 (0–8), stands, walks again over 12–20 and stands to the end.
    // Marcher 2 never moves.
    const spans = {
        1: [move(0, 8), hold(8, 12), move(12, 20), hold(20, Infinity)],
        2: [hold(-Infinity, Infinity)],
    };

    it("in a saved show: a hold on each side of a move", () => {
        const show = { spans, marks: [mark(1, 8, 12), mark(1, 20, 24)] };
        const states = everyCount.map((beat) => readers(show, 1, beat).state);
        expect(states[0]).toBe("defined");
        expect(states.slice(1, 9)).toEqual([
            ...Array<MarcherState>(7).fill("moving"),
            "defined",
        ]);
        expect(states.slice(9, 13)).toEqual(Array(4).fill("held"));
        expect(states.slice(13, 21)).toEqual([
            ...Array<MarcherState>(7).fill("moving"),
            "defined",
        ]);
        expect(states.slice(21, 25)).toEqual(Array(4).fill("held"));
        expect(states.slice(25)).toEqual(Array(8).fill("notDefined"));
        for (const id of [1, 2])
            for (const beat of everyCount) {
                const read = readers(show, id, beat);
                expect(read, `marcher ${id}, count ${beat}`).toEqual(
                    expected(read.state),
                );
            }
    });

    it("with a saved hold over a move: Moving wins everywhere, and nothing says Held", () => {
        // One mark from Page 2's landing to Page 4's flag, over the move at 12–20
        const show = { spans, marks: [mark(1, 8, 24), mark(2, 0, 16)] };
        for (const beat of [13, 16, 19])
            expect(readers(show, 1, beat)).toEqual(expected("moving"));
        // Where the move lands is a keyframe, not the hold
        expect(readers(show, 1, 20)).toEqual(expected("defined"));
        // The hold is still there on each side of the move
        for (const beat of [9, 12, 21, 24])
            expect(readers(show, 1, beat)).toEqual(expected("held"));
        for (const id of [1, 2])
            for (const beat of everyCount) {
                const read = readers(show, id, beat);
                expect(read, `marcher ${id}, count ${beat}`).toEqual(
                    expected(read.state),
                );
            }

        // The Held count at Page 3's flag (count 16): marcher 2 only
        const reads = readMarcherStates([1, 2], (id) => spans[id as 1 | 2], [
            ...show.marks,
        ]);
        expect([...heldAt(reads, 16)]).toEqual([2]);
        // The info panel's line there: Moving, landing on Page 4
        expect(marcherStateOnPage(reads.get(1)!, 16, FLAGS)).toEqual({
            kind: "moving",
            landing: FLAGS[3],
        });
        // Page 4 has the move's landing in its counts, so the marcher is Defined on it
        expect(marcherStateOnPage(reads.get(1)!, 24, FLAGS)).toEqual({
            kind: "defined",
        });
        // The diamonds: the move's landings, and none for the hold
        expect(
            selectionKeyframes([reads.get(1)!.keyframes], [1]).map(
                (k) => k.beat,
            ),
        ).toEqual([8, 20]);
    });

    it("leaves the counts a move covers out of where the marcher is Held", () => {
        expect(
            readMarcherState(spans[1], [{ start: 8, end: 24 }]).held,
        ).toEqual([
            { start: 8, end: 12 },
            { start: 20, end: 24 },
        ]);
        // A consistent show reads as saved, touching holds joined
        expect(
            readMarcherState(spans[1], [
                { start: 20, end: 24 },
                { start: 24, end: 28 },
                { start: 8, end: 12 },
            ]).held,
        ).toEqual([
            { start: 8, end: 12 },
            { start: 20, end: 28 },
        ]);
    });

    it("says a hold after the move is since the page the move lands on, not the page the mark starts on", () => {
        // The mark runs from Page 2's landing to the end, over the move at 12–20
        const read = readMarcherState(spans[1], [{ start: 8, end: 32 }]);
        expect(marcherStateOnPage(read, 32, FLAGS)).toEqual({
            kind: "held",
            page: FLAGS[3],
            fromStart: false,
        });
    });

    it("draws the hold bars around the move, and none over it", () => {
        const { bars } = selectionHolds({
            marcherIds: [1],
            spansOf: () => spans[1],
            marks: [mark(1, 8, 24)],
            showEnd: SHOW_END,
        });
        expect(
            bars.map(({ start, end, kind }) => ({ start, end, kind })),
        ).toEqual([
            { start: 8, end: 12, kind: "held" },
            { start: 20, end: 24, kind: "held" },
            { start: 24, end: 32, kind: "notDefined" },
        ]);
    });

    it("keeps two saved holds that touch as two bars", () => {
        const { bars } = selectionHolds({
            marcherIds: [2],
            spansOf: () => spans[2],
            marks: [mark(2, 8, 16), mark(2, 16, 24)],
            showEnd: SHOW_END,
        });
        expect(
            bars.map(({ start, end, kind }) => ({ start, end, kind })),
        ).toEqual([
            { start: 0, end: 8, kind: "notDefined" },
            { start: 8, end: 16, kind: "held" },
            { start: 16, end: 24, kind: "held" },
            { start: 24, end: 32, kind: "notDefined" },
        ]);
    });
});
