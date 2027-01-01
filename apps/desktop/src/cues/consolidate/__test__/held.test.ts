// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_KEY, expandRow, type HeldDescription } from "../index";
import { flags, ids, person, plain, resetCues, show } from "./fixtures";

const kinds = (held: readonly HeldDescription[]) =>
    held.map((d) => `${d.kind} ${d.from}-${d.to}`);

const COUNTS = 1600;

beforeEach(resetCues);

describe("the held layer", () => {
    it("names a home value a cue picked, in a row whose home values differ", () => {
        // Two on one home value all show; two leave theirs for port and a cue sends them back
        const home = (value: string) => ({
            key: DEFAULT_KEY,
            value,
            isDefault: true,
        });
        const row = flags(
            new Map([
                ...[1, 2].map(
                    (id) =>
                        [
                            id,
                            {
                                held: [
                                    {
                                        from: 0,
                                        to: 32,
                                        what: home("carry"),
                                        lead: 0,
                                        cueIds: [],
                                    },
                                ],
                                moves: [],
                            },
                        ] as const,
                ),
                ...[3, 4].map(
                    (id) =>
                        [
                            id,
                            {
                                held: [
                                    {
                                        from: 0,
                                        to: 8,
                                        what: home("up"),
                                        lead: 0,
                                        cueIds: [],
                                    },
                                    {
                                        from: 8,
                                        to: 16,
                                        what: {
                                            key: "port",
                                            value: "port",
                                            isDefault: false,
                                        },
                                        lead: 0,
                                        cueIds: [1],
                                    },
                                    {
                                        from: 16,
                                        to: 32,
                                        what: home("up"),
                                        lead: 0,
                                        cueIds: [2],
                                    },
                                ],
                                moves: [],
                            },
                        ] as const,
                ),
            ]),
        );
        const [start, , back] = row.held;
        // With no cue behind it the home value has no one name
        expect(start).toMatchObject({
            kind: "all",
            group: { what: { value: null, isDefault: true } },
        });
        expect(start!.kind === "all" && start.group.joined).toBeUndefined();
        // The cue's value is the name of the change
        expect(back).toMatchObject({
            kind: "all",
            from: 16,
            group: {
                what: { value: null, isDefault: true },
                joined: { value: "up", isDefault: true },
            },
        });
    });

    it("draws a value held for the whole show as one block, whatever else happens", () => {
        // Everyone goes to port on count 16 and never changes again, with tosses all through
        const history = show(12, () =>
            person(
                COUNTS,
                [[16, "port"]],
                ids(1, 90).map((n) => [n * 16, 2, "toss"] as const),
            ),
        );
        const row = flags(history);
        expect(kinds(row.held)).toEqual(["all 0-16", "all 16-1600"]);
        const [home, port] = row.held;
        expect(home).toMatchObject({
            kind: "all",
            group: { what: { key: DEFAULT_KEY, isDefault: true } },
        });
        expect(port).toMatchObject({ group: { what: { key: "port" } } });
    });

    it("ends a block exactly where who is with whom changes, and nowhere else", () => {
        // Port for all on 16; F1 to F4 go back to set on 800
        const history = show(12, (id) =>
            person(COUNTS, [
                [16, "port"],
                ...(id <= 4 ? [[800, "set"] as const] : []),
            ]),
        );
        const row = flags(history);
        expect(kinds(row.held)).toEqual([
            "all 0-16",
            "all 16-800",
            "groups 800-1600",
        ]);
        const split = row.held[2]!;
        if (split.kind !== "groups") throw new Error("not groups");
        expect(split.groups.map((g) => [g.what.key, g.people.length])).toEqual([
            ["set", 4],
            ["port", 8],
        ]);
        // Only the four who changed join on 800; the other eight held port already
        expect(split.groups[0]!.joins).toHaveLength(1);
        expect(split.groups[0]!.joins[0]!.people).toEqual([1, 2, 3, 4]);
        expect(split.groups[1]!.joins).toEqual([]);
        expect(split.groups[0]!.who).toMatchObject({
            kind: "ranges",
            ranges: [{ prefix: "FL", from: 1, to: 4 }],
        });
    });

    it("keeps a lead-in with its change, through expansion", () => {
        const history = show(6, (id) =>
            person(COUNTS, [[32, "port", id <= 3 ? 3 : 0]]),
        );
        const row = flags(history);
        const port = row.held[1]!;
        if (port.kind !== "all") throw new Error("not all");
        // One value, so one block, though half of them took three counts to get there
        expect(port.group.joins.map((j) => [j.lead, j.people.length])).toEqual([
            [3, 3],
            [0, 3],
        ]);
        const back = expandRow(row);
        expect(back.get(1)!.held[1]).toMatchObject({ from: 32, lead: 3 });
        expect(back.get(6)!.held[1]).toMatchObject({ from: 32, lead: 0 });
        for (const [id, own] of history)
            expect(plain(back.get(id)!)).toEqual(plain(own));
    });

    it("says all but a few, and names both, when a small minority holds something else", () => {
        const history = show(20, (id) =>
            person(COUNTS, [[16, id === 3 || id === 9 ? "set" : "port"]]),
        );
        const split = flags(history).held[1]!;
        expect(split).toMatchObject({
            kind: "allBut",
            group: { what: { key: "port" } },
            except: { what: { key: "set" }, people: [3, 9] },
        });
        if (split.kind !== "allBut") throw new Error("not all but");
        expect(split.group.who).toMatchObject({
            kind: "allBut",
            of: { kind: "everyone" },
            except: { kind: "ranges" },
        });
        // Too many to be "a few": two groups
        const half = show(20, (id) =>
            person(COUNTS, [[16, id <= 6 ? "set" : "port"]]),
        );
        expect(flags(half).held[1]!.kind).toBe("groups");
        // With the rule off it is two groups too
        expect(flags(history, { rules: { allBut: false } }).held[1]!.kind).toBe(
            "groups",
        );
    });

    it("says three groups as groups and four or more as many parts", () => {
        const three = show(12, (id) =>
            person(COUNTS, [[16, ["a", "b", "c"][id % 3]!]]),
        );
        expect(flags(three).held[1]).toMatchObject({ kind: "groups" });
        const four = show(12, (id) =>
            person(COUNTS, [
                [16, ["a", "b", "c", "d"][id % 4]!],
                [32, ["b", "c", "d", "a"][id % 4]!],
            ]),
        );
        const row = flags(four);
        // The two neighbors that are both many are one description, with its blocks kept
        expect(kinds(row.held)).toEqual(["all 0-16", "many 16-1600"]);
        expect(row.held[1]).toMatchObject({ kind: "many", parts: 4 });
        if (row.held[1]!.kind !== "many") throw new Error("not many");
        expect(row.held[1]!.blocks.map((b) => [b.from, b.to])).toEqual([
            [16, 32],
            [32, 1600],
        ]);
    });

    describe("a ripple", () => {
        /** F1 to F8 go from set (their default) to port one after another from count 16 */
        const oneByOne = (at: (id: number) => number) =>
            show(8, (id) => person(COUNTS, [[at(id), "port"]]));

        it("is people going from one value to another a few at a time", () => {
            const row = flags(oneByOne((id) => 16 + (id - 1) * 2));
            expect(kinds(row.held)).toEqual([
                "all 0-16",
                "ripple 16-30",
                "all 30-1600",
            ]);
            const ripple = row.held[1]!;
            if (ripple.kind !== "ripple") throw new Error("not a ripple");
            expect(ripple.source.key).toBe(DEFAULT_KEY);
            expect(ripple.target.key).toBe("port");
            expect(ripple.steps.map((s) => [s.at, s.people])).toEqual(
                ids(1, 7).map((id) => [16 + (id - 1) * 2, [id]]),
            );
            // The last of them moves where the next block starts
            expect(ripple.closing).toEqual({ at: 30, people: [8] });
            expect(ripple.people).toEqual(ids(1, 8));
            expect(ripple.who.kind).toBe("everyone");
            expect(ripple.still).toEqual([]);
            expect(ripple.even).toBe(true);
            expect(ripple.inRowOrder).toBe("ascending");
        });

        it("says which way it runs and whether it is even, and claims neither otherwise", () => {
            const reverse = flags(oneByOne((id) => 16 + (8 - id) * 2)).held[1]!;
            expect(reverse).toMatchObject({
                kind: "ripple",
                even: true,
                inRowOrder: "descending",
            });
            const uneven = flags(oneByOne((id) => 16 + (id - 1) * (id - 1)))
                .held[1]!;
            expect(uneven).toMatchObject({
                kind: "ripple",
                even: false,
                inRowOrder: "ascending",
            });
            const shuffled = flags(
                oneByOne((id) => 16 + [3, 0, 5, 1, 7, 2, 6, 4][id - 1]! * 2),
            ).held[1]!;
            expect(shuffled).toMatchObject({
                kind: "ripple",
                even: true,
                inRowOrder: null,
            });
        });

        it("moves several at a time, and may leave a few behind", () => {
            // Pairs every four counts; F7 and F8 never move
            const history = show(8, (id) =>
                person(
                    COUNTS,
                    id > 6 ? [] : [[16 + Math.floor((id - 1) / 2) * 4, "port"]],
                ),
            );
            const row = flags(history);
            expect(kinds(row.held)).toEqual([
                "all 0-16",
                "ripple 16-24",
                "allBut 24-1600",
            ]);
            const ripple = row.held[1]!;
            if (ripple.kind !== "ripple") throw new Error("not a ripple");
            expect(ripple.steps.map((s) => s.people)).toEqual([
                [1, 2],
                [3, 4],
            ]);
            expect(ripple.closing.people).toEqual([5, 6]);
            // The two who stay are said, with what they hold
            expect(ripple.still).toHaveLength(1);
            expect(ripple.still[0]).toMatchObject({
                people: [7, 8],
                what: { key: DEFAULT_KEY },
            });
            expect(row.held[2]).toMatchObject({
                kind: "allBut",
                except: { people: [7, 8] },
            });
        });

        it("is not claimed when someone goes back", () => {
            // F3 goes to port with the others, then back to their default on 21
            const history = show(8, (id) =>
                person(
                    COUNTS,
                    id === 3
                        ? [
                              [20, "port"],
                              [21, DEFAULT_KEY],
                          ]
                        : [[16 + (id - 1) * 2, "port"]],
                ),
            );
            const row = flags(history);
            // No ripple runs through count 21, where the change is a different one: what comes
            // before it and after it are said apart, with F3 standing still in the second
            expect(kinds(row.held)).toEqual([
                "all 0-16",
                "ripple 16-20",
                "groups 20-21",
                "allBut 21-22",
                "ripple 22-30",
                "allBut 30-1600",
            ]);
            const second = row.held[4]!;
            if (second.kind !== "ripple") throw new Error("not a ripple");
            expect(second.people).toEqual([4, 5, 6, 7, 8]);
            expect(second.still.map((g) => [g.what.key, g.people])).toEqual([
                ["port", [1, 2]],
                [DEFAULT_KEY, [3]],
            ]);
            for (const [id, own] of history)
                expect(plain(expandRow(row).get(id)!)).toEqual(plain(own));
        });

        it("is not claimed for two steps, nor across a long wait", () => {
            const two = show(8, (id) =>
                person(COUNTS, [[id <= 4 ? 16 : 20, "port"]]),
            );
            expect(kinds(flags(two).held)).toEqual([
                "all 0-16",
                "groups 16-20",
                "all 20-1600",
            ]);
            // A step every 40 counts is not one gesture
            const slow = flags(oneByOne((id) => 16 + (id - 1) * 40));
            expect(slow.held.some((d) => d.kind === "ripple")).toBe(false);
            // With the rule off, each block is said on its own
            const off = flags(
                oneByOne((id) => 16 + (id - 1) * 8),
                {
                    rules: { ripple: false },
                },
            );
            expect(off.held.some((d) => d.kind === "ripple")).toBe(false);
            expect(off.held).toHaveLength(9);
        });
    });
});
