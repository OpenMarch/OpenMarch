// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
    expandRow,
    type ConsolidateOptions,
    type KindHistory,
    type MoveDescription,
} from "../index";
import {
    flags,
    ids,
    person,
    plain,
    resetCues,
    show,
    type Did,
} from "./fixtures";

const COUNTS = 64;
const kinds = (moves: readonly MoveDescription[]) =>
    moves.map((d) => `${d.kind} ${d.from}-${d.to}`);

/** A show of `count` flags where `of(id)` is each one's moves. */
const doing = (count: number, of: (id: number) => readonly Did[]) =>
    show(count, (id) => person(COUNTS, [], of(id)));

/** The row, checked to give everyone's own moves back. */
function row(history: KindHistory, options?: ConsolidateOptions) {
    const made = flags(history, options);
    const back = expandRow(made);
    for (const [id, own] of history)
        expect(plain(back.get(id)!)).toEqual(plain(own));
    return made;
}

beforeEach(resetCues);

describe("the moves layer", () => {
    it("says a move everyone does at once as one block", () => {
        const { moves } = row(doing(12, () => [[8, 2, "toss"]]));
        expect(moves).toHaveLength(1);
        expect(moves[0]).toMatchObject({
            kind: "all",
            from: 8,
            to: 10,
            move: { what: { key: "toss" }, cues: [1] },
            who: { kind: "everyone", count: 12 },
        });
    });

    it("says all but a few when the few do nothing over it", () => {
        const { moves } = row(
            doing(20, (id) => (id === 3 || id === 9 ? [] : [[8, 2, "toss"]])),
        );
        expect(moves).toHaveLength(1);
        expect(moves[0]).toMatchObject({
            kind: "allBut",
            except: [3, 9],
            exceptWho: { kind: "ranges" },
        });
        expect(moves[0]!.people).toHaveLength(18);
    });

    it("does not say all but a few when the few do something else: it names both groups", () => {
        const { moves } = row(
            doing(20, (id) =>
                id === 3 || id === 9 ? [[8, 2, "spin"]] : [[8, 2, "toss"]],
            ),
        );
        expect(moves).toHaveLength(1);
        const [split] = moves;
        if (split!.kind !== "groups") throw new Error("not groups");
        expect(
            split.groups.map((g) => [g.moves[0]!.what.key, g.people.length]),
        ).toEqual([
            ["toss", 18],
            ["spin", 2],
        ]);
        // The big group is still named as everyone but the two
        expect(split.groups[0]!.who.kind).toBe("allBut");
    });

    it("says some of the row together as one group, the rest doing nothing", () => {
        const { moves } = row(
            doing(12, (id) => (id <= 6 ? [[8, 2, "toss"]] : [])),
        );
        expect(moves[0]).toMatchObject({ kind: "groups" });
        if (moves[0]!.kind !== "groups") throw new Error("not groups");
        expect(moves[0]!.groups).toHaveLength(1);
        expect(moves[0]!.groups[0]!.who).toMatchObject({
            kind: "ranges",
            ranges: [{ prefix: "FL", from: 1, to: 6, count: 6 }],
        });
    });

    it("says two or three groups in one span as groups, and more as many parts", () => {
        const three = row(
            doing(12, (id) => [[8, 4, ["toss", "spin", "drop"][id % 3]!]]),
        );
        expect(kinds(three.moves)).toEqual(["groups 8-12"]);
        // Five pairs, each with a move of its own on a count of its own
        const five = row(
            doing(10, (id) => [[8 + (id % 5), 4, `move${id % 5}`]]),
        );
        expect(kinds(five.moves)).toEqual(["many 8-16"]);
        expect(five.moves[0]).toMatchObject({ parts: 5 });
        if (five.moves[0]!.kind !== "many") throw new Error("not many");
        expect(five.moves[0]!.events).toHaveLength(10);
    });

    describe("a ripple", () => {
        it("is the same move passed down the line", () => {
            // A four-count toss, each flag a count after the last: they overlap
            const { moves } = row(doing(8, (id) => [[8 + id - 1, 4, "toss"]]));
            expect(kinds(moves)).toEqual(["ripple 8-19"]);
            expect(moves[0]).toMatchObject({
                kind: "ripple",
                what: { key: "toss" },
                length: 4,
                even: true,
                inRowOrder: "ascending",
                who: { kind: "everyone" },
            });
            if (moves[0]!.kind !== "ripple") throw new Error("not a ripple");
            expect(moves[0]!.steps.map((s) => [s.at, s.people])).toEqual(
                ids(1, 8).map((id) => [8 + id - 1, [id]]),
            );
        });

        it("is found when the moves do not overlap: a two-count toss every four counts", () => {
            const { moves } = row(
                doing(8, (id) => [[8 + (id - 1) * 4, 2, "toss"]]),
            );
            expect(kinds(moves)).toEqual(["ripple 8-38"]);
            expect(moves[0]).toMatchObject({
                even: true,
                inRowOrder: "ascending",
            });
        });

        it("says which way it runs and whether it is even, and claims neither otherwise", () => {
            const reverse = row(
                doing(8, (id) => [[8 + (8 - id) * 2, 2, "toss"]]),
            );
            expect(reverse.moves[0]).toMatchObject({
                kind: "ripple",
                even: true,
                inRowOrder: "descending",
            });
            const uneven = row(
                doing(6, (id) => [
                    [8 + [0, 1, 3, 4, 8, 9][id - 1]!, 2, "toss"],
                ]),
            );
            expect(uneven.moves[0]).toMatchObject({
                kind: "ripple",
                even: false,
                inRowOrder: "ascending",
            });
            const shuffled = row(
                doing(6, (id) => [
                    [8 + [2, 0, 5, 1, 4, 3][id - 1]! * 2, 2, "toss"],
                ]),
            );
            expect(shuffled.moves[0]).toMatchObject({
                kind: "ripple",
                even: true,
                inRowOrder: null,
            });
        });

        it("goes several at a time", () => {
            const { moves } = row(
                doing(12, (id) => [
                    [8 + Math.floor((id - 1) / 4) * 2, 2, "toss"],
                ]),
            );
            expect(moves).toHaveLength(1);
            if (moves[0]!.kind !== "ripple") throw new Error("not a ripple");
            expect(moves[0]!.steps.map((s) => s.people)).toEqual([
                [1, 2, 3, 4],
                [5, 6, 7, 8],
                [9, 10, 11, 12],
            ]);
        });

        it("is not claimed when one person does it twice", () => {
            // F3 tosses on their turn and again with F6
            const history = doing(8, (id) =>
                id === 3
                    ? [
                          [10, 4, "toss"],
                          [14, 4, "toss"],
                      ]
                    : [[8 + id - 1, 4, "toss"]],
            );
            const { moves } = row(history);
            expect(moves.some((d) => d.kind === "ripple")).toBe(false);
            expect(moves[0]!.kind).toBe("many");
        });

        it("is not claimed for two starts, nor across a long rest", () => {
            const two = row(doing(8, (id) => [[id <= 4 ? 8 : 12, 2, "toss"]]));
            expect(kinds(two.moves)).toEqual(["groups 8-10", "groups 12-14"]);
            // 2 counts of toss, then 14 of nothing, is not one gesture
            const slow = row(doing(4, (id) => [[(id - 1) * 16, 2, "toss"]]));
            expect(slow.moves.map((d) => d.kind)).toEqual([
                "groups",
                "groups",
                "groups",
                "groups",
            ]);
            const off = row(
                doing(8, (id) => [[8 + id - 1, 4, "toss"]]),
                {
                    rules: { ripple: false },
                },
            );
            expect(kinds(off.moves)).toEqual(["many 8-19"]);
        });
    });

    describe("a phrase ripple (canon)", () => {
        /** Spin for two counts, then toss for two, with a two-count wait before a last spin */
        const phrase = (at: number): Did[] => [
            [at, 2, "spin"],
            [at + 2, 2, "toss"],
            [at + 6, 2, "spin"],
        ];

        it("is one phrase started on different counts by different people", () => {
            // Three voices of four, two counts apart: no two moves overlap, they only line up
            const history = doing(12, (id) =>
                phrase(8 + Math.floor((id - 1) / 4) * 2),
            );
            const { moves } = row(history);
            expect(kinds(moves)).toEqual(["canon 8-20"]);
            const [canon] = moves;
            if (canon!.kind !== "canon") throw new Error("not a canon");
            expect(
                canon.phrase.map((s) => [s.offset, s.length, s.what.key]),
            ).toEqual([
                [0, 2, "spin"],
                [2, 2, "toss"],
                [6, 2, "spin"],
            ]);
            expect(canon.voices.map((v) => [v.at, v.people])).toEqual([
                [8, [1, 2, 3, 4]],
                [10, [5, 6, 7, 8]],
                [12, [9, 10, 11, 12]],
            ]);
            expect(canon).toMatchObject({
                even: true,
                inRowOrder: "ascending",
            });
            // Without the rule the same counts take one description per moment
            const off = row(history, { rules: { canon: false } });
            expect(off.moves.length).toBeGreaterThan(4);
        });

        it("is found when the voices overlap, and when they are a rest apart", () => {
            const long = (at: number): Did[] => [
                [at, 4, "spin"],
                [at + 4, 4, "toss"],
            ];
            const overlapping = row(doing(6, (id) => long(8 + (id - 1))));
            expect(kinds(overlapping.moves)).toEqual(["canon 8-21"]);
            const apart = row(doing(3, (id) => long(8 + (id - 1) * 12)));
            expect(kinds(apart.moves)).toEqual(["canon 8-40"]);
        });

        it("is not claimed when one person is off by a count inside the phrase", () => {
            // F5's toss comes a count late: their phrase is a different phrase
            const history = doing(12, (id) => {
                const own = phrase(8 + Math.floor((id - 1) / 4) * 2);
                return id === 5
                    ? [own[0]!, [own[1]![0] + 1, 2, "toss"], own[2]!]
                    : own;
            });
            const { moves } = row(history);
            expect(moves.some((d) => d.kind === "canon")).toBe(false);
        });

        it("is not claimed for a phrase everyone does together: that is its moves, one by one", () => {
            const { moves } = row(doing(12, () => phrase(8)));
            expect(kinds(moves)).toEqual([
                "all 8-10",
                "all 10-12",
                "all 14-16",
            ]);
        });

        it("still holds when a whole voice starts a count off: it is uneven, not wrong", () => {
            const history = doing(12, (id) =>
                phrase(8 + [0, 2, 5][Math.floor((id - 1) / 4)]!),
            );
            const { moves } = row(history);
            expect(moves).toHaveLength(1);
            expect(moves[0]).toMatchObject({ kind: "canon", even: false });
        });
    });

    describe("a repeat", () => {
        it("is the same description back to back by the same people", () => {
            const { moves } = row(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 2, 2, "spin"] as const),
                ),
            );
            expect(kinds(moves)).toEqual(["repeat 8-16"]);
            expect(moves[0]).toMatchObject({
                kind: "repeat",
                times: 4,
                period: 2,
                who: { kind: "everyone" },
            });
            if (moves[0]!.kind !== "repeat") throw new Error("not a repeat");
            expect(moves[0]!.each.map((d) => d.kind)).toEqual([
                "all",
                "all",
                "all",
                "all",
            ]);
        });

        it("allows an even rest no longer than the move, and nothing longer", () => {
            const rested = row(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 4, 2, "toss"] as const),
                ),
            );
            expect(rested.moves).toHaveLength(1);
            expect(rested.moves[0]).toMatchObject({ times: 4, period: 4 });
            const apart = row(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 8, 2, "toss"] as const),
                ),
            );
            expect(apart.moves.map((d) => d.kind)).toEqual([
                "all",
                "all",
                "all",
                "all",
            ]);
            // Uneven: the first two are a repeat, the third is on its own
            const uneven = row(
                doing(12, () => [
                    [8, 2, "toss"],
                    [10, 2, "toss"],
                    [13, 2, "toss"],
                ]),
            );
            expect(kinds(uneven.moves)).toEqual(["repeat 8-12", "all 13-15"]);
        });

        it("wraps any description, and is not claimed when the people differ", () => {
            // The same two groups twice, then the same ripple twice
            const groups = row(
                doing(12, (id) => [
                    [8, 2, id <= 6 ? "toss" : "spin"],
                    [10, 2, id <= 6 ? "toss" : "spin"],
                ]),
            );
            expect(groups.moves).toHaveLength(1);
            expect(groups.moves[0]).toMatchObject({ kind: "repeat", times: 2 });
            const others = row(
                doing(12, (id) =>
                    id <= 6 ? [[8, 2, "toss"]] : [[10, 2, "toss"]],
                ),
            );
            expect(others.moves.map((d) => d.kind)).toEqual([
                "groups",
                "groups",
            ]);
            const off = row(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 2, 2, "spin"] as const),
                ),
                { rules: { repeat: false } },
            );
            expect(off.moves).toHaveLength(4);
        });
    });

    it("keeps each lead-in, and tells moves with different lead-ins apart", () => {
        const { moves } = row(
            doing(12, (id) => [[8, 2, "toss", id <= 6 ? 2 : 0]]),
        );
        expect(moves[0]!.kind).toBe("groups");
        if (moves[0]!.kind !== "groups") throw new Error("not groups");
        expect(moves[0]!.groups.map((g) => g.moves[0]!.lead)).toEqual([2, 0]);
    });
});
