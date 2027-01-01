// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    consolidateRow,
    createWhoNamer,
    exactMoves,
    type Description,
    type KindHistory,
} from "../../consolidate";
import {
    flags,
    ids,
    person,
    resetCues,
    roster,
    show,
    type Change,
    type Did,
} from "../../consolidate/__test__/fixtures";
import { isStartingHome } from "../list";
import {
    blockSentence,
    describe as say,
    lineWords,
    partWords,
    whoText,
} from "../words";
import { loadEnglish, t, words } from "./english";

/**
 * UI-39: one wording function turns a row's descriptions into what its blocks, tooltips and list
 * say. Each kind of description is made by the consolidator from a show written by hand, then
 * read in the app's own English.
 */

const COUNTS = 64;
const doing = (count: number, of: (id: number) => readonly Did[]) =>
    show(count, (id) => person(COUNTS, [], of(id)));
const holding = (count: number, of: (id: number) => readonly Change[]) =>
    show(count, (id) => person(COUNTS, of(id)));

/** The one move description of a row of flags, in words */
const move = (history: KindHistory, section?: string) => {
    const { moves } = flags(history);
    expect(moves).toHaveLength(1);
    return { kind: moves[0]!.kind, ...say(moves[0]!, words, section) };
};
/** The held description that starts on count 16 */
const held = (history: KindHistory, section?: string) => {
    const d = flags(history).held.find((block) => block.from === 16)!;
    return { kind: d.kind, ...say(d, words, section) };
};

beforeAll(loadEnglish);
beforeEach(resetCues);

describe("who, in words", () => {
    const BAND = roster(
        [
            ["Trumpet", "T", 6],
            ["Mellophone", "M", 4],
            ["Tuba", "U", 4],
            ["Snare", "S", 4],
            ["Color Guard", "G", 12],
        ],
        [{ id: 1, name: "Rifles", ids: [15, 17, 19, 28] }],
    );
    const everyone = ids(1, 30);
    const name = createWhoNamer(BAND, everyone);
    const who = (people: readonly number[], section?: string) => {
        const named = name(people);
        return [named.kind, whoText(named, words, section)];
    };

    it("says everyone in the row", () => {
        expect(who(everyone)).toEqual(["everyone", "everyone"]);
    });

    it("says whole sections by their names, and a whole family as the family", () => {
        expect(who(ids(1, 10))).toEqual(["sections", "Trumpet and Mellophone"]);
        expect(who(ids(1, 14))).toEqual(["sections", "Brass"]);
        expect(who(ids(1, 18))).toEqual(["sections", "Brass and Snare"]);
    });

    it("says a saved group by its name", () => {
        expect(who([15, 17, 19, 28])).toEqual(["tag", "Rifles"]);
    });

    it("says all but a few, of the row or of one section", () => {
        expect(who(everyone.filter((id) => id !== 3 && id !== 9))).toEqual([
            "allBut",
            "all but M3, T3",
        ]);
        expect(who(ids(19, 30).filter((id) => id !== 21))).toEqual([
            "allBut",
            "Color Guard except G3",
        ]);
    });

    it("says the odds or evens of a section, naming it only outside its own row", () => {
        const odds = [19, 21, 23, 25, 27, 29];
        expect(who(odds)).toEqual(["alternate", "Color Guard odds"]);
        expect(who(odds, "Color Guard")).toEqual(["alternate", "Odds"]);
        expect(who([20, 22, 24, 26, 28, 30], "Color Guard")).toEqual([
            "alternate",
            "Evens",
        ]);
        expect(who([20, 22, 24, 26, 28, 30])).toEqual([
            "alternate",
            "Color Guard evens",
        ]);
    });

    it("says runs of drill numbers, and one person as their number", () => {
        expect(who([19, 20, 21, 25])).toEqual(["ranges", "G1–3, G7"]);
        expect(who([22])).toEqual(["ranges", "G4"]);
    });

    it("says how many when nothing shorter is true", () => {
        expect(who([1, 4, 8, 12, 16, 20, 23, 27])).toEqual([
            "count",
            "8 performers",
        ]);
    });
});

describe("what a row's moves say", () => {
    it("all: the move's name, whole", () => {
        expect(move(doing(12, () => [[8, 2, "toss"]]))).toEqual({
            kind: "all",
            labels: ["Toss"],
            text: "Toss",
        });
    });

    it("something held for its counts says its people go back (UI-41); a toss doesn't", () => {
        const kneel = flags(doing(12, () => [[8, 2, "kneel"]])).moves[0]!;
        const held = { ...words, back: () => true };
        expect(say(kneel, held)).toEqual({
            labels: ["Kneel, then back", "Kneel"],
            text: "Kneel, then back",
        });
        expect(say(kneel, words).text).toBe("Kneel");
        const but = flags(
            doing(20, (id) => (id === 3 ? [] : [[8, 2, "kneel"]])),
        ).moves[0]!;
        expect(say(but, held).text).toBe("Kneel, all but FL3, then back");
        expect(
            lineWords(
                exactMoves(flags(doing(12, () => [[8, 2, "kneel"]]))).find(
                    (line) => line.layer === "moves",
                )!,
                held,
            ).move,
        ).toBe("Kneel, then back");
    });

    it("all but: the move and who doesn't, shortest last", () => {
        expect(
            move(
                doing(20, (id) =>
                    id === 3 || id === 9 ? [] : [[8, 2, "toss"]],
                ),
            ),
        ).toEqual({
            kind: "allBut",
            labels: ["Toss · all but FL3, FL9", "Toss · all but 2", "Toss"],
            text: "Toss, all but FL3, FL9",
        });
    });

    it("one group: who, then what", () => {
        expect(
            move(
                doing(12, (id) => (id <= 6 ? [[8, 2, "toss"]] : [])),
                "Flag",
            ),
        ).toEqual({
            kind: "groups",
            // The move's name before a bare run of drill numbers (UI-43)
            labels: ["FL1–6 · Toss", "Toss · 6", "Toss", "FL1–6"],
            text: "FL1–6: Toss",
        });
        expect(
            move(
                doing(12, (id) => (id % 2 ? [[8, 2, "toss"]] : [])),
                "Flag",
            ).text,
        ).toBe("Odds: Toss");
    });

    it("two or three groups: no one label, each group said in the tooltip", () => {
        expect(
            move(
                doing(12, (id) => [[8, 4, id <= 6 ? "toss" : "spin"]]),
                "Flag",
            ),
        ).toEqual({
            kind: "groups",
            labels: [],
            text: "FL1–6: Toss; FL7–12: Spin",
        });
    });

    describe("a ripple", () => {
        const LABELS = ["Toss ripple", "Ripple"];

        it("is passed down the line every N counts when it runs in row order and evenly", () => {
            expect(
                move(doing(8, (id) => [[8 + (id - 1) * 2, 4, "toss"]])),
            ).toEqual({
                kind: "ripple",
                labels: LABELS,
                text: "Toss, passed down the line every 2 counts",
            });
            expect(move(doing(8, (id) => [[8 + id - 1, 4, "toss"]])).text).toBe(
                "Toss, passed down the line every count",
            );
        });

        it("is passed up the line when it runs against row order", () => {
            expect(
                move(doing(8, (id) => [[8 + (8 - id) * 2, 2, "toss"]])).text,
            ).toBe("Toss, passed up the line every 2 counts");
        });

        it("does not say every N counts when it is uneven", () => {
            expect(
                move(
                    doing(6, (id) => [
                        [8 + [0, 1, 3, 4, 8, 9][id - 1]!, 2, "toss"],
                    ]),
                ).text,
            ).toBe("Toss, passed down the line");
        });

        it("does not say down the line when it runs in no order", () => {
            expect(
                move(
                    doing(6, (id) => [
                        [8 + [2, 0, 5, 1, 4, 3][id - 1]! * 2, 2, "toss"],
                    ]),
                ),
            ).toEqual({
                kind: "ripple",
                labels: LABELS,
                text: "Toss ripple, 2 counts apart",
            });
        });

        it("names who when it is not the whole row", () => {
            expect(
                move(
                    doing(12, (id) =>
                        id <= 8 ? [[8 + (id - 1) * 2, 4, "toss"]] : [],
                    ),
                ).text,
            ).toBe("FL1–8: Toss, passed down the line every 2 counts");
        });
    });

    describe("a phrase ripple (canon)", () => {
        const phrase = (at: number): Did[] => [
            [at, 2, "spin"],
            [at + 2, 2, "toss"],
            [at + 6, 2, "spin"],
        ];

        it("names the phrase's moves once each, and how it is passed", () => {
            expect(
                move(
                    doing(12, (id) => phrase(8 + Math.floor((id - 1) / 4) * 2)),
                ),
            ).toEqual({
                kind: "canon",
                labels: ["Phrase ripple", "Ripple"],
                text: "Phrase passed down the line every 2 counts: Spin and Toss",
            });
        });

        it("does not say every N counts when a voice starts off the beat", () => {
            expect(
                move(
                    doing(12, (id) =>
                        phrase(8 + [0, 2, 5][Math.floor((id - 1) / 4)]!),
                    ),
                ).text,
            ).toBe("Phrase passed down the line: Spin and Toss");
        });
    });

    it("a repeat: what it repeats once, times how many", () => {
        expect(
            move(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 2, 2, "spin"] as const),
                ),
            ),
        ).toEqual({
            kind: "repeat",
            labels: ["Spin · 4 times", "4 times", "×4"],
            text: "Spin, 4 times, every 2 counts",
        });
        expect(
            move(
                doing(12, (id) =>
                    id <= 6
                        ? ids(0, 3).map((n) => [8 + n * 4, 2, "spin"] as const)
                        : [],
                ),
            ),
        ).toEqual({
            kind: "repeat",
            labels: [
                "FL1–6 · Spin · 4 times",
                "Spin · 4 times",
                "4 times",
                "×4",
            ],
            text: "FL1–6: Spin, 4 times, every 4 counts",
        });
    });

    it("a repeat of a value with words of its own says them, never a count on a count (UI-43)", () => {
        // As the app's own words say a toss: by how many, and what each is
        const tossed = {
            ...words,
            several: (what: { readonly key: string }, times: number) =>
                what.key === "toss"
                    ? [
                          t("cues.rows.label.tosses", { times, count: 4 }),
                          t("cues.rows.label.tossesShort", { times }),
                      ]
                    : null,
        };
        const row = (of: (id: number) => boolean) =>
            flags(
                doing(12, (id) =>
                    of(id)
                        ? ids(0, 1).map((n) => [8 + n * 8, 4, "toss"] as const)
                        : [],
                ),
            );
        const twice = (of: (id: number) => boolean) => row(of).moves;
        const all = twice(() => true);
        expect(all).toHaveLength(1);
        expect(say(all[0]!, tossed)).toEqual({
            labels: [
                "2 tosses · 4 rotations each",
                "2 tosses",
                "2 times",
                "×2",
            ],
            text: "2 tosses · 4 rotations each, every 8 counts",
        });
        const some = twice((id) => id <= 6);
        expect(say(some[0]!, tossed, "Flag")).toEqual({
            labels: [
                "FL1–6 · 2 tosses · 4 rotations each",
                "2 tosses · 4 rotations each",
                "FL1–6 · 2 tosses",
                "2 tosses",
                "2 times",
                "×2",
            ],
            text: "FL1–6: 2 tosses · 4 rotations each, every 8 counts",
        });
        // The list says it the same way; a spin has no words of its own
        expect(
            exactMoves(row(() => true))
                .filter((line) => !isStartingHome(line))
                .map((line) => lineWords(line, tossed, "Flag").move),
        ).toEqual(["2 tosses · 4 rotations each"]);
    });

    it("many: how many different parts, shortest last", () => {
        expect(
            move(doing(10, (id) => [[8 + (id % 5), 4, `move${id % 5}`]])),
        ).toEqual({
            kind: "many",
            labels: ["5 different parts", "5 parts", "5"],
            text: "5 different parts",
        });
    });

    describe("parts", () => {
        /** Six flutes, then a guard of eight flags and four rifles, both saved groups */
        const ROSTER = roster(
            [
                ["Flute", "F", 6],
                ["Color Guard", "G", 12],
            ],
            [
                { id: 1, name: "Flags", ids: ids(7, 14) },
                { id: 2, name: "Rifles", ids: ids(15, 18) },
            ],
        );
        const flagCanon = (id: number): Did[] => {
            const start = 16 + 2 * Math.floor((id - 7) / 2);
            return [
                [start, 2, "spin"],
                [start + 2, 2, "toss"],
            ];
        };
        const guard = () =>
            consolidateRow(
                { key: "section:Color Guard", people: ids(7, 18) },
                show(18, (id) =>
                    person(
                        COUNTS,
                        [],
                        id <= 6
                            ? []
                            : id <= 14
                              ? flagCanon(id)
                              : [
                                    [17, 3, "toss"],
                                    [23, 2, "toss"],
                                ],
                    ),
                ),
                ROSTER,
            );

        it("says each named part and what it does; the bands carry the labels", () => {
            const [d] = guard().moves;
            if (d!.kind !== "parts") throw new Error("not parts");
            expect(say(d!, words, "Color Guard")).toEqual({
                labels: [],
                text: "Flags: Phrase passed down the line every 2 counts: Spin and Toss; Rifles: Toss",
            });
            expect(
                d.parts.map((part) => partWords(part, words, "Color Guard")),
            ).toEqual([
                {
                    labels: [
                        "Flags · Phrase ripple",
                        "Phrase ripple · 8",
                        "Phrase ripple",
                        "Flags",
                    ],
                    text: "Flags: Phrase passed down the line every 2 counts: Spin and Toss",
                },
                {
                    labels: ["Rifles · Toss", "Toss · 4", "Toss", "Rifles"],
                    text: "Rifles: Toss",
                },
            ]);
        });

        it("says only how many when there are more parts than bands", () => {
            const [d] = guard().moves;
            if (d!.kind !== "parts") throw new Error("not parts");
            const four: Description = {
                ...d,
                parts: [...d.parts, ...d.parts],
            };
            expect(say(four, words).labels).toEqual(["4 parts"]);
        });

        it("lists the row's own lines by part, one person's by who is with them", () => {
            const row = guard();
            const lines = (people?: readonly number[]) =>
                exactMoves(row, people)
                    .filter((line) => !isStartingHome(line))
                    .map((line) => lineWords(line, words, "Color Guard"));
            expect(lines()).toEqual([
                { move: "Phrase ripple", who: "Flags" },
                { move: "Toss", who: "Rifles" },
                { move: "Toss", who: "Rifles" },
            ]);
            expect(lines([7])).toEqual([
                { move: "Spin", who: "With 1 other" },
                { move: "Toss", who: "With 1 other" },
            ]);
            expect(lines([15])).toEqual([
                { move: "Toss", who: "With 3 others" },
                { move: "Toss", who: "With 3 others" },
            ]);
            expect(lines([7, 8, 15])).toEqual([
                { move: "Spin", who: "G1–2" },
                { move: "Toss", who: "G9" },
                { move: "Toss", who: "G1–2" },
                { move: "Toss", who: "G9" },
            ]);
        });
    });
});

describe("what a row holds says", () => {
    it("all: the value's name, the home value's too", () => {
        expect(held(holding(8, () => [[16, "rifle"]]))).toEqual({
            kind: "all",
            labels: ["Rifle"],
            text: "Rifle",
        });
        expect(
            held(
                holding(8, () => [
                    [8, "rifle"],
                    [16, "default"],
                ]),
            ),
        ).toEqual({
            kind: "all",
            labels: ["Flag"],
            text: "Flag",
        });
    });

    it("going home where people's home values differ: their own, or the value a cue picked", () => {
        const d = flags(
            holding(8, () => [
                [8, "rifle"],
                [16, "default"],
            ]),
        ).held.find((block) => block.from === 16)!;
        if (d.kind !== "all") throw new Error("expected everyone together");
        // Each to their own instrument: the default has no one value
        const own: Description = {
            ...d,
            group: { ...d.group, what: { ...d.group.what, value: null } },
        };
        expect(say(own, words)).toEqual({
            labels: ["Their own"],
            text: "Their own",
        });
        // A cue sent them there by one value: that is what the block says (UI-41)
        const picked: Description = {
            ...own,
            group: { ...own.group, joined: d.group.what },
        };
        expect(say(picked, words)).toEqual({ labels: ["Flag"], text: "Flag" });
    });

    it("all but: the value, who holds it, and what the few hold", () => {
        expect(
            held(
                holding(20, (id) => [
                    [16, id === 3 || id === 9 ? "port" : "rifle"],
                ]),
            ),
        ).toEqual({
            kind: "allBut",
            labels: [
                "Rifle · all but FL3, FL9 (Port)",
                "Rifle · all but FL3, FL9",
                "Rifle · all but 2",
                "Rifle",
            ],
            text: "Rifle, all but FL3, FL9 (Port)",
        });
    });

    it("all but, with most of them at home: only the few who aren't", () => {
        expect(
            held(
                holding(20, (id) =>
                    id === 3 || id === 9 ? [[16, "rifle"]] : [],
                ),
            ),
        ).toEqual({
            kind: "allBut",
            labels: ["FL3, FL9 · Rifle", "Rifle · 2", "FL3, FL9"],
            text: "FL3, FL9: Rifle",
        });
    });

    it("groups: each group and what it holds", () => {
        expect(
            held(holding(12, (id) => [[16, id <= 6 ? "rifle" : "sabre"]])),
        ).toEqual({
            kind: "groups",
            labels: [],
            text: "FL1–6: Rifle; FL7–12: Sabre",
        });
    });

    it("a ripple: the value moved to, passed the way its flags say", () => {
        expect(held(holding(8, (id) => [[16 + (id - 1) * 2, "port"]]))).toEqual(
            {
                kind: "ripple",
                labels: ["Port ripple", "Ripple"],
                text: "Port, passed down the line every 2 counts",
            },
        );
        expect(
            held(holding(8, (id) => [[16 + (8 - id) * 2, "port"]])).text,
        ).toBe("Port, passed up the line every 2 counts");
        expect(
            held(
                holding(8, (id) => [
                    [16 + [0, 3, 5, 1, 7, 2, 6, 4][id - 1]! * 2, "port"],
                ]),
            ).text,
        ).toBe("Port ripple, 2 counts apart");
        // FL7 and FL8 never move
        expect(
            held(
                holding(8, (id) =>
                    id > 6 ? [] : [[16 + Math.floor((id - 1) / 2) * 4, "port"]],
                ),
            ).text,
        ).toBe("Port, passed down the line every 4 counts, all but FL7–8");
    });

    it("many: how many different parts", () => {
        expect(
            held(
                holding(12, (id) => [
                    [16, ["a", "b", "c", "d"][id % 4]!],
                    [32, ["b", "c", "d", "a"][id % 4]!],
                ]),
            ),
        ).toEqual({
            kind: "many",
            labels: ["4 different parts", "4 parts", "4"],
            text: "4 different parts",
        });
    });
});

describe("a line of the list", () => {
    const lines = (history: KindHistory, people?: readonly number[]) =>
        exactMoves(flags(history), people)
            .filter((line) => !isStartingHome(line))
            .map((line) => lineWords(line, words, "Flag"));

    it("says a move by everyone as all of them, counted", () => {
        expect(lines(doing(12, () => [[8, 2, "toss"]]))).toEqual([
            { move: "Toss", who: "All 12" },
        ]);
    });

    it("says a ripple, a repeat and many parts each as one line", () => {
        expect(
            lines(doing(8, (id) => [[8 + (id - 1) * 2, 4, "toss"]])),
        ).toEqual([{ move: "Toss ripple", who: "All 8" }]);
        expect(
            lines(
                doing(12, () =>
                    ids(0, 3).map((n) => [8 + n * 2, 2, "spin"] as const),
                ),
            ),
        ).toEqual([{ move: "Spin · 4 times", who: "All 12" }]);
        expect(
            lines(doing(10, (id) => [[8 + (id % 5), 4, `move${id % 5}`]])),
        ).toEqual([{ move: "5 different parts", who: "All 10" }]);
    });

    it("says a change home as going back, and who makes each change", () => {
        // The fixtures give a change home no cue, so it is told from the start by its count
        const changes = exactMoves(
            flags(
                holding(20, (id) => [
                    [16, id === 3 || id === 9 ? "port" : "rifle"],
                    [32, "default"],
                ]),
            ),
        )
            .filter((line) => line.from > 0)
            .map((line) => lineWords(line, words, "Flag"));
        expect(changes).toEqual([
            { move: "Rifle", who: "all but FL3, FL9" },
            { move: "Port", who: "FL3, FL9" },
            { move: "Flag", who: "All 20" },
        ]);
    });

    it("says for one person who does each move with them", () => {
        const history = doing(12, (id) => [
            [8, 2, "toss"],
            ...(id <= 3 ? ([[16, 2, "spin"]] as const) : []),
            ...(id === 2 ? ([[24, 2, "drop"]] as const) : []),
        ]);
        expect(lines(history, [2])).toEqual([
            { move: "Toss", who: "With the whole section" },
            { move: "Spin", who: "With 2 others" },
            { move: "Drop", who: "Alone" },
        ]);
    });
});

describe("a block's sentence", () => {
    it("says who, what, how and where", () => {
        expect(
            blockSentence(
                "Flags 28",
                "Toss, passed down the line every 2 counts",
                "Page 12, counts 1–16",
                words,
            ),
        ).toBe(
            "Flags 28: Toss, passed down the line every 2 counts. Page 12, counts 1–16",
        );
    });
});
