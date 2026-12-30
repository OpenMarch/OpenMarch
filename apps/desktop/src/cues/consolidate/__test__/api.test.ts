// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
    DEFAULT_KEY,
    consolidateRow,
    createConsolidator,
    descriptionsIn,
    exactMoves,
    expandRow,
    levelOf,
    mapLevels,
    type KindHistory,
} from "../index";
import { ids, person, plain, resetCues, roster, show } from "./fixtures";

/**
 * Twelve flags (1–12) and four rifles (13–16) over four pages of 16 counts.
 *
 * - Page 1: the flags go to port on count 8; everyone tosses on count 12.
 * - Page 2: the flags ripple a spin from count 16, one a count; the rifles hold still.
 * - Page 3: F1–F6 toss while F7–F12 spin (count 36); R1 tosses alone on count 40.
 * - Page 4: nothing.
 */
const COUNTS = 64;
const FLAGS = ids(1, 12);
const RIFLES = ids(13, 16);
const ROSTER = roster([
    ["Flag", "FL", 12],
    ["Rifle", "R", 4],
]);
const PAGES = [0, 16, 32, 48].map((from) => ({ from, to: from + 16 }));

function history(): KindHistory {
    return show(16, (id) =>
        id <= 12
            ? person(
                  COUNTS,
                  [[8, "port"]],
                  [
                      [12, 2, "toss"],
                      [16 + id - 1, 2, "spin"],
                      [36, 2, id <= 6 ? "toss" : "spin"],
                  ],
              )
            : person(
                  COUNTS,
                  [],
                  [
                      [12, 2, "toss"],
                      ...(id === 13 ? [[40, 2, "toss"] as const] : []),
                  ],
              ),
    );
}
const ROWS = [
    { key: "flags", people: FLAGS },
    { key: "rifles", people: RIFLES },
    { key: "guard", people: [...FLAGS, ...RIFLES] },
];

beforeEach(resetCues);

describe("rows", () => {
    it("gives the descriptions that touch a stretch of counts, in order", () => {
        const row = consolidateRow(ROWS[0]!, history(), ROSTER);
        expect(row.moves.map((d) => `${d.kind} ${d.from}-${d.to}`)).toEqual([
            "all 12-14",
            "ripple 16-29",
            "groups 36-38",
        ]);
        expect(descriptionsIn(row.moves, 0, 16).map((d) => d.kind)).toEqual([
            "all",
        ]);
        expect(descriptionsIn(row.moves, 20, 37).map((d) => d.kind)).toEqual([
            "ripple",
            "groups",
        ]);
        // A description that only ends on the first count asked for is not in view
        expect(descriptionsIn(row.moves, 14, 16)).toEqual([]);
        expect(descriptionsIn(row.moves, 38, 64)).toEqual([]);
        // What is held covers every count
        expect(descriptionsIn(row.held, 30, 31)).toHaveLength(1);
        for (let count = 0; count < COUNTS; count++)
            expect(descriptionsIn(row.held, count, count + 1)).toHaveLength(1);
    });

    it("leaves out whoever takes no cue of the kind", () => {
        const some = new Map([...history()].filter(([id]) => id !== 5));
        const row = consolidateRow(ROWS[0]!, some, ROSTER);
        expect(row.people).toEqual(FLAGS.filter((id) => id !== 5));
        expect(row.moves[0]).toMatchObject({ kind: "all" });
    });

    it("uses the same rules whoever the row is about", () => {
        const guard = consolidateRow(ROWS[2]!, history(), ROSTER);
        // The toss is everyone's; the ripple is the flags'; the split is two groups of flags
        expect(guard.moves.map((d) => [d.kind, d.who.kind])).toEqual([
            ["all", "everyone"],
            ["ripple", "sections"],
            ["groups", "sections"],
            ["groups", "ranges"],
        ]);
        // The flags hold port and the rifles their default: two groups, named as sections
        expect(guard.held[1]).toMatchObject({
            kind: "groups",
            groups: [
                { what: { key: "port" }, who: { sections: ["Flag"] } },
                { what: { key: DEFAULT_KEY }, who: { sections: ["Rifle"] } },
            ],
        });
        const one = consolidateRow(
            { key: "F3", people: [3] },
            history(),
            ROSTER,
        );
        expect(one.moves.map((d) => d.kind)).toEqual(["all", "all", "all"]);
    });
});

describe("the map", () => {
    it("gives each page the most that happens in it, from the same descriptions", () => {
        const rows = ROWS.map((row) => consolidateRow(row, history(), ROSTER));
        const [flags, rifles, guard] = rows.map((row) => mapLevels(row, PAGES));
        // Together, a ripple, two groups, nothing
        expect(flags).toEqual([1, 3, 2, 0]);
        // Together on page 1; one rifle of four alone on page 3
        expect(rifles).toEqual([1, 0, 2, 0]);
        // The guard's port is only the flags', so page 1 is groups
        expect(guard).toEqual([2, 3, 2, 0]);
    });

    it("counts what is held where it changes, not where it goes on", () => {
        const held = show(8, () => person(COUNTS, [[20, "port"]]));
        const row = consolidateRow(
            { key: "flags", people: ids(1, 8) },
            held,
            roster([["Flag", "FL", 8]]),
        );
        expect(mapLevels(row, PAGES)).toEqual([0, 1, 0, 0]);
        expect(row.held.map(levelOf)).toEqual([1, 1]);
    });
});

describe("the exact-moves list", () => {
    it("lists a row as it is drawn", () => {
        const row = consolidateRow(ROWS[0]!, history(), ROSTER);
        const lines = exactMoves(row);
        expect(
            lines.map((l) => [
                l.layer,
                l.kind,
                l.from,
                l.to,
                l.what?.key ?? null,
                l.who.kind,
            ]),
        ).toEqual([
            ["held", "change", 0, 8, DEFAULT_KEY, "everyone"],
            ["held", "change", 8, 64, "port", "everyone"],
            ["moves", "move", 12, 14, "toss", "everyone"],
            ["moves", "ripple", 16, 29, "spin", "everyone"],
            ["moves", "move", 36, 38, "toss", "ranges"],
            ["moves", "move", 36, 38, "spin", "ranges"],
        ]);
        // Each line knows the description it came from, to open or select it
        expect(lines[3]!.description).toBe(row.moves[1]);
    });

    it("lists some of the row's people, saying which of them do each move", () => {
        const row = consolidateRow(ROWS[0]!, history(), ROSTER);
        const lines = exactMoves(row, [5, 6, 7]).filter(
            (l) => l.layer === "moves",
        );
        expect(
            lines.map((l) => [l.from, l.what!.key, l.people, l.allOfThem]),
        ).toEqual([
            [12, "toss", [5, 6, 7], true],
            [20, "spin", [5], false],
            [21, "spin", [6], false],
            [22, "spin", [7], false],
            [36, "toss", [5, 6], false],
            [36, "spin", [7], false],
        ]);
        expect(lines[4]!.who).toMatchObject({
            kind: "ranges",
            ranges: [{ prefix: "FL", from: 5, to: 6 }],
        });
    });

    it("lists one person's every move, and who does it with them", () => {
        const guard = consolidateRow(ROWS[2]!, history(), ROSTER);
        const f3 = exactMoves(guard, [3]);
        expect(
            f3.map((l) => [l.layer, l.from, l.to, l.what!.key, l.with]),
        ).toEqual([
            ["held", 0, 8, DEFAULT_KEY, { kind: "everyone" }],
            [
                "held",
                8,
                64,
                "port",
                {
                    kind: "others",
                    count: 11,
                    ids: FLAGS.filter((id) => id !== 3),
                },
            ],
            ["moves", 12, 14, "toss", { kind: "everyone" }],
            ["moves", 18, 20, "spin", { kind: "alone" }],
            [
                "moves",
                36,
                38,
                "toss",
                { kind: "others", count: 5, ids: [1, 2, 4, 5, 6] },
            ],
        ]);
        // In the flags' own row, port is with the whole row
        const flags = consolidateRow(ROWS[0]!, history(), ROSTER);
        expect(exactMoves(flags, [3])[1]!.with).toEqual({ kind: "everyone" });
        // R1's lone toss
        const r1 = exactMoves(guard, [13]);
        expect(r1[r1.length - 1]).toMatchObject({
            from: 40,
            with: { kind: "alone" },
        });
    });

    it("is, for one person, exactly that person's own history", () => {
        const all = history();
        const guard = consolidateRow(ROWS[2]!, all, ROSTER);
        for (const [id, own] of all) {
            const lines = exactMoves(guard, [id]);
            expect(
                lines
                    .filter((l) => l.layer === "moves")
                    .map((l) => [
                        l.from,
                        l.to,
                        l.what!.key,
                        l.lead,
                        ...l.cueIds,
                    ]),
            ).toEqual(plain(own).moves);
            expect(
                lines
                    .filter((l) => l.layer === "held")
                    .map((l) => [
                        l.from,
                        l.to,
                        l.what!.key,
                        l.lead,
                        ...l.cueIds,
                    ]),
            ).toEqual(plain(own).held);
        }
    });
});

describe("working rows out again", () => {
    it("recomputes only the rows holding someone whose history changed", () => {
        const consolidator = createConsolidator();
        const before = history();
        const first = consolidator.rows(ROWS, before, ROSTER);
        expect(consolidator.recomputed).toBe(3);

        // Nothing changed: every row is the same object
        const again = consolidator.rows(ROWS, new Map(before), ROSTER);
        expect(consolidator.recomputed).toBe(0);
        expect(again).toEqual(first);
        again.forEach((row, i) => expect(row).toBe(first[i]));

        // R2 gets a toss: the rifles and the guard are worked out again, the flags are not
        const after = new Map(before);
        after.set(
            14,
            person(
                COUNTS,
                [],
                [
                    [12, 2, "toss"],
                    [44, 2, "toss"],
                ],
            ),
        );
        const edited = consolidator.rows(ROWS, after, ROSTER);
        expect(consolidator.recomputed).toBe(2);
        expect(edited[0]).toBe(first[0]);
        expect(edited[1]).not.toBe(first[1]);
        expect(edited[1]!.moves).toHaveLength(3);
        for (const row of edited) {
            const back = expandRow(row);
            for (const id of row.people)
                expect(plain(back.get(id)!)).toEqual(plain(after.get(id)!));
        }
    });

    it("recomputes a row whose people change", () => {
        const consolidator = createConsolidator();
        const all = history();
        consolidator.rows(ROWS, all, ROSTER);
        consolidator.rows(
            [ROWS[0]!, { key: "rifles", people: [13, 14] }, ROWS[2]!],
            all,
            ROSTER,
        );
        expect(consolidator.recomputed).toBe(1);
    });
});
