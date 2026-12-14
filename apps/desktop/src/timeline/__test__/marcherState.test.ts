// @vitest-environment node
import { describe, expect, it } from "vitest";
import { holdReachBack } from "../holdExtent";
import {
    marcherStateAt,
    marcherStateOnPage,
    marksByMarcher,
    notDefinedAt,
    offKeyframeAt,
    readMarcherState,
    sharedPageState,
    type MarcherState,
    type NamedFlag,
    type StateSpan,
} from "../marcherState";

/**
 * A marcher's state (ADR 0012 §8.3, fork #1457): Defined, Moving, Held or Not defined, from its
 * own moves and saved holds alone. The timeline's diamonds, the field's look and the info panel's
 * line all read this one calculation.
 */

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
/** A move's span that stops at `end` because a later move takes over; its own end is `rowEnd` */
const cut = (start: number, end: number, rowEnd: number): StateSpan => ({
    start,
    end,
    kind: "join",
    assignmentEnd: rowEnd,
});

// Page 1 is home, at count 0; Page 2's flag is count 8, and so on
const FLAGS: NamedFlag[] = [
    { beat: 0, name: "1" },
    { beat: 8, name: "2" },
    { beat: 16, name: "3" },
    { beat: 24, name: "4" },
    { beat: 32, name: "5" },
];
const page = (name: string) => FLAGS.find((f) => f.name === name)!;

const statesAt = (
    read: ReturnType<typeof readMarcherState>,
    beats: readonly number[],
): MarcherState[] => beats.map((b) => marcherStateAt(read, b));

describe("the four states at a count (ADR 0012 §8.3)", () => {
    // Walks to Page 2 (0–8), stands, then one long move over Pages 4 and 5 (16–32)
    const spans = [move(0, 8), hold(8, 16), move(16, 32), hold(32, Infinity)];

    it("is Defined where a move of its own lands, and on the first page", () => {
        const read = readMarcherState(spans, []);
        expect(statesAt(read, [0, 8, 32])).toEqual([
            "defined",
            "defined",
            "defined",
        ]);
        expect(marcherStateAt(readMarcherState([], []), 0)).toBe("defined");
    });

    it("is Moving while it travels to a later landing, the flag it walks through too", () => {
        const read = readMarcherState(spans, []);
        expect(statesAt(read, [4, 17, 24, 31.5])).toEqual([
            "moving",
            "moving",
            "moving",
            "moving",
        ]);
    });

    it("is Held where a saved hold covers the count", () => {
        const read = readMarcherState(spans, [{ start: 8, end: 16 }]);
        expect(statesAt(read, [9, 12, 16])).toEqual(["held", "held", "held"]);
        // The landing the hold grows out of stays the keyframe
        expect(marcherStateAt(read, 8)).toBe("defined");
    });

    it("is Not defined where nothing has been said: standing with no saved hold", () => {
        const read = readMarcherState(spans, []);
        expect(statesAt(read, [9, 12, 16, 33, 40])).toEqual([
            "notDefined",
            "notDefined",
            "notDefined",
            "notDefined",
            "notDefined",
        ]);
    });

    it("is Not defined before its first move, and Moving from its first step", () => {
        const read = readMarcherState(
            [hold(-Infinity, 8), move(8, 16), hold(16, Infinity)],
            [],
        );
        expect(statesAt(read, [4, 8, 9, 16])).toEqual([
            "notDefined",
            "notDefined",
            "moving",
            "defined",
        ]);
    });

    it("is Defined where a stored move that goes nowhere ends (holds decision 13)", () => {
        const read = readMarcherState([hold(-Infinity, 8), move(8, 16)], []);
        expect(statesAt(read, [12, 16])).toEqual(["moving", "defined"]);
    });

    it("is Moving, not Defined, where a later move cuts in partway", () => {
        // A long move 0–24 cut at 8 by a breakaway 8–16, then resumed
        const read = readMarcherState(
            [cut(0, 8, 24), move(8, 16), move(16, 24), hold(24, Infinity)],
            [],
        );
        expect(statesAt(read, [4, 8, 12, 16, 24])).toEqual([
            "moving",
            "moving",
            "moving",
            "defined",
            "defined",
        ]);
    });

    it("is Not defined again after a hold that ends early", () => {
        const read = readMarcherState(
            [move(0, 8), hold(8, Infinity)],
            [{ start: 8, end: 16 }],
        );
        expect(statesAt(read, [16, 17, 24])).toEqual([
            "held",
            "notDefined",
            "notDefined",
        ]);
    });

    it("is Held under a hold with no end", () => {
        const read = readMarcherState(
            [move(0, 8), hold(8, Infinity)],
            [{ start: 8, end: Infinity }],
        );
        expect(statesAt(read, [8, 16, 1000])).toEqual([
            "defined",
            "held",
            "held",
        ]);
    });

    it("joins touching holds into one", () => {
        const read = readMarcherState(
            [move(0, 8), hold(8, Infinity)],
            [
                { start: 16, end: 24 },
                { start: 8, end: 16 },
            ],
        );
        expect(read.held).toEqual([{ start: 8, end: 24 }]);
    });
});

describe("a shape that is only carried onto a page", () => {
    // A box set on Page 2 (its members' moves land at 8) and untouched on Pages 3 and 4. The
    // shape's mark is no input here: only the members' own moves and saved holds are.
    const member = [move(0, 8), hold(8, Infinity)];

    it("leaves its members Not defined on the pages that carry it", () => {
        const read = readMarcherState(member, []);
        expect(marcherStateAt(read, 8)).toBe("defined");
        expect(statesAt(read, [16, 24])).toEqual(["notDefined", "notDefined"]);
        expect(marcherStateOnPage(read, 16, FLAGS)).toEqual({
            kind: "notDefined",
            page: page("2"),
            fromStart: false,
        });
    });

    it("is Held on every page back to the landing once it is held on Page 4 (reach-back)", () => {
        // Hold from last keyframe on Page 4: the saved hold starts at the member's last landing
        const reach = holdReachBack({
            start: 16,
            rows: [{ start: 0, end: 8 }],
            marks: [],
            showStart: 0,
        });
        expect(reach).toEqual({ kind: "row", beat: 8 });
        const read = readMarcherState(member, [{ start: reach.beat, end: 24 }]);
        expect(statesAt(read, [8, 16, 24, 32])).toEqual([
            "defined",
            "held",
            "held",
            "notDefined",
        ]);
        expect(marcherStateOnPage(read, 16, FLAGS)).toEqual({
            kind: "held",
            page: page("2"),
            fromStart: false,
        });
    });

    it("holds only the members that were held", () => {
        const reads = new Map([
            [1, readMarcherState(member, [{ start: 8, end: 24 }])],
            [2, readMarcherState(member, [])],
        ]);
        expect([...notDefinedAt(reads, 16)]).toEqual([2]);
    });
});

describe("the field look", () => {
    // The holds demo's "9 · The field look": pages flag at 8, 16 and 24.
    // B1 waits on Page 1's spot, then walks 8–16 and 16–24
    const b1 = readMarcherState(
        [hold(-Infinity, 8), move(8, 16), move(16, 24), hold(24, Infinity)],
        [],
    );
    // B2 walks 0–8, then is Held through Page 4 (to 24)
    const b2 = readMarcherState(
        [move(0, 8), hold(8, Infinity)],
        [{ start: 8, end: 24 }],
    );
    // B3 never has a move
    const b3 = readMarcherState([hold(-Infinity, Infinity)], []);
    const reads = new Map([
        [1, b1],
        [2, b2],
        [3, b3],
    ]);

    it("draws only Not defined marchers dashed: B1 Moving and B2 Held are solid at count 12", () => {
        expect([...notDefinedAt(reads, 12)]).toEqual([3]);
    });

    it("bolds a label only on a keyframe", () => {
        expect([...offKeyframeAt(reads, 12)]).toEqual([1, 2, 3]);
        expect([...offKeyframeAt(reads, 16)]).toEqual([2, 3]);
        expect([...offKeyframeAt(reads, 8)]).toEqual([1, 3]);
    });

    it("leaves the first page Defined for everyone", () => {
        expect(notDefinedAt(reads, 0).size).toBe(0);
        expect(offKeyframeAt(reads, 0).size).toBe(0);
    });
});

describe("one marcher's state on a page", () => {
    // Lands on Page 2, stands through Pages 3 and 4, lands again on Page 5
    const spans = [move(0, 8), hold(8, 24), move(24, 32), hold(32, Infinity)];
    const read = readMarcherState(spans, []);

    it("is Defined where its own move lands on the page's flag, and on the first page", () => {
        expect(marcherStateOnPage(read, 8, FLAGS)).toEqual({ kind: "defined" });
        expect(marcherStateOnPage(read, 32, FLAGS)).toEqual({
            kind: "defined",
        });
        expect(marcherStateOnPage(read, 0, FLAGS)).toEqual({ kind: "defined" });
    });

    it("is Not defined, showing the page it last landed on", () => {
        for (const flag of [16, 24])
            expect(marcherStateOnPage(read, flag, FLAGS)).toEqual({
                kind: "notDefined",
                page: page("2"),
                fromStart: false,
            });
    });

    it("is Not defined, showing the start, when it has never moved", () => {
        expect(
            marcherStateOnPage(
                readMarcherState([hold(-Infinity, Infinity)], []),
                24,
                FLAGS,
            ),
        ).toEqual({ kind: "notDefined", page: page("1"), fromStart: true });
    });

    it("is Held since the page its hold starts on", () => {
        const held = readMarcherState(spans, [{ start: 8, end: 24 }]);
        for (const flag of [16, 24])
            expect(marcherStateOnPage(held, flag, FLAGS)).toEqual({
                kind: "held",
                page: page("2"),
                fromStart: false,
            });
        const fromStart = readMarcherState(
            [hold(-Infinity, Infinity)],
            [{ start: 0, end: 16 }],
        );
        expect(marcherStateOnPage(fromStart, 16, FLAGS)).toEqual({
            kind: "held",
            page: page("1"),
            fromStart: true,
        });
    });

    it("is Moving on a page it walks through, and names the page it lands on", () => {
        // One move over Pages 3, 4 and 5
        const long = readMarcherState(
            [move(0, 8), move(8, 32), hold(32, Infinity)],
            [],
        );
        for (const flag of [16, 24])
            expect(marcherStateOnPage(long, flag, FLAGS)).toEqual({
                kind: "moving",
                landing: page("5"),
            });
        expect(marcherStateOnPage(long, 32, FLAGS)).toEqual({
            kind: "defined",
        });
    });

    it("is Moving with no page to name when the move lands after the last page", () => {
        const past = readMarcherState(
            [move(0, 8), move(24, 40), hold(40, Infinity)],
            [],
        );
        expect(marcherStateOnPage(past, 32, FLAGS)).toEqual({
            kind: "moving",
            landing: null,
        });
    });

    it("names the page a mid-page landing is on", () => {
        const midPage = readMarcherState(
            [move(0, 8), move(8, 28), hold(28, Infinity)],
            [],
        );
        expect(marcherStateOnPage(midPage, 16, FLAGS)).toEqual({
            kind: "moving",
            landing: page("5"),
        });
    });

    it("is Moving where a breakaway cuts a long move off on the page, with no diamond there", () => {
        // A long move 8–32 cut at 12 by a breakaway that lands on Page 4 (the old line said
        // "Moves here" on Page 3, where the marcher has no keyframe)
        const cutOff = readMarcherState(
            [move(0, 8), cut(8, 12, 32), move(12, 24), hold(24, Infinity)],
            [],
        );
        expect(marcherStateOnPage(cutOff, 16, FLAGS)).toEqual({
            kind: "moving",
            landing: page("4"),
        });
    });

    it("is Defined for a landing partway into the page, and Not defined since that page after", () => {
        const midPage = readMarcherState(
            [hold(-Infinity, 12), move(12, 14), hold(14, Infinity)],
            [],
        );
        expect(marcherStateOnPage(midPage, 16, FLAGS)).toEqual({
            kind: "defined",
        });
        expect(marcherStateOnPage(midPage, 24, FLAGS)).toEqual({
            kind: "notDefined",
            page: page("3"),
            fromStart: false,
        });
    });

    it("says nothing off a flag", () => {
        expect(marcherStateOnPage(read, 20, FLAGS)).toBeNull();
    });
});

describe("a selection's state on a page", () => {
    const defined = { kind: "defined" } as const;
    const since = (name: string) => ({ page: page(name), fromStart: false });
    const held2 = { kind: "held", ...since("2") } as const;
    const notDefined2 = { kind: "notDefined", ...since("2") } as const;
    const notDefined3 = { kind: "notDefined", ...since("3") } as const;
    const moving4 = { kind: "moving", landing: page("4") } as const;
    const moving5 = { kind: "moving", landing: page("5") } as const;

    it("is the state every marcher shares", () => {
        expect(sharedPageState([defined, defined])).toEqual(defined);
        expect(sharedPageState([held2, { ...held2 }])).toEqual(held2);
        expect(sharedPageState([moving4, { ...moving4 }])).toEqual(moving4);
        const nowhere = { kind: "moving", landing: null } as const;
        expect(sharedPageState([nowhere, { ...nowhere }])).toEqual(nowhere);
        expect(sharedPageState([nowhere, moving4])).toBeNull();
    });

    it("is nothing when they differ, or any says nothing", () => {
        expect(sharedPageState([defined, held2])).toBeNull();
        expect(sharedPageState([defined, moving4])).toBeNull();
        expect(sharedPageState([moving4, notDefined2])).toBeNull();
        expect(sharedPageState([notDefined2, notDefined3])).toBeNull();
        expect(sharedPageState([moving4, moving5])).toBeNull();
        expect(sharedPageState([held2, null])).toBeNull();
        expect(sharedPageState([])).toBeNull();
    });

    it("shares the page but names neither state for Held and Not defined together", () => {
        expect(sharedPageState([held2, notDefined2])).toEqual({
            kind: "standing",
            ...since("2"),
        });
    });
});

describe("marksByMarcher", () => {
    it("groups marks by marcher", () => {
        const byMarcher = marksByMarcher([
            { marcherId: 1, start: 0, end: 8 },
            { marcherId: 2, start: 0, end: 8 },
            { marcherId: 1, start: 16, end: 24 },
        ]);
        expect(byMarcher.get(1)).toHaveLength(2);
        expect(byMarcher.get(2)).toHaveLength(1);
        expect(byMarcher.get(3)).toBeUndefined();
    });
});
