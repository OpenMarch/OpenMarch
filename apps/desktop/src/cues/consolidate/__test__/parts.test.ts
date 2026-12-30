// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
    consolidateRow,
    createConsolidator,
    exactMoves,
    expandRow,
    levelOf,
    mapLevels,
    naturalParts,
    type ConsolidateOptions,
    type KindHistory,
    type MoveDescription,
    type RowInput,
} from "../index";
import {
    ids,
    person,
    plain,
    resetCues,
    roster,
    show,
    type Did,
} from "./fixtures";

/**
 * Six flutes (1–6), then a guard of eight flags (7–14) and four rifles (15–18), the flags and
 * the rifles being saved groups.
 */
const COUNTS = 64;
const FLUTES = ids(1, 6);
const FLAGS = ids(7, 14);
const RIFLES = ids(15, 18);
const GUARD = [...FLAGS, ...RIFLES];
const BAND = [...FLUTES, ...GUARD];
const ROSTER = roster(
    [
        ["Flute", "F", 6],
        ["Color Guard", "G", 12],
    ],
    [
        { id: 1, name: "Flags", ids: FLAGS },
        { id: 2, name: "Rifles", ids: RIFLES },
    ],
);
const ROWS: readonly RowInput[] = [
    { key: "band", people: BAND },
    { key: "guard", people: GUARD },
    { key: "flags", people: FLAGS },
    { key: "rifles", people: RIFLES },
    { key: "flutes", people: FLUTES },
];

/** The flags pass a spin and a toss along in pairs from count 16, two counts apart. */
const flagCanon = (id: number): Did[] => {
    const start = 16 + 2 * Math.floor((id - 7) / 2);
    return [
        [start, 2, "spin"],
        [start + 2, 2, "toss"],
    ];
};
/** Over it, the rifles toss together twice. */
const RIFLE_TOSSES: Did[] = [
    [17, 3, "toss"],
    [23, 2, "toss"],
];

const doing = (of: (id: number) => readonly Did[]) =>
    show(BAND.length, (id) => person(COUNTS, [], of(id)));

/** The guard's canon under the rifles' tosses, the flutes doing `flutes`. */
const canonOverTosses = (flutes: readonly Did[] = []) =>
    doing((id) => (id <= 6 ? flutes : id <= 14 ? flagCanon(id) : RIFLE_TOSSES));

/** The row, checked to give everyone's own moves back. */
function row(
    people: readonly number[],
    history: KindHistory,
    options?: ConsolidateOptions,
) {
    const made = consolidateRow(
        { key: "row", people },
        history,
        ROSTER,
        options,
    );
    const back = expandRow(made);
    for (const id of people)
        expect(plain(back.get(id)!)).toEqual(plain(history.get(id)!));
    return made;
}

const kinds = (moves: readonly MoveDescription[]) =>
    moves.map((d) => `${d.kind} ${d.from}-${d.to}`);

beforeEach(resetCues);

describe("a row's natural parts", () => {
    it("are its families when it spans several", () => {
        expect(naturalParts(ROSTER, BAND)).toEqual([FLUTES, GUARD]);
    });

    it("are its sections within one family", () => {
        const brass = roster([
            ["Trumpet", "T", 3],
            ["Tuba", "U", 2],
        ]);
        expect(naturalParts(brass, ids(1, 5))).toEqual([ids(1, 3), ids(4, 5)]);
    });

    it("are the saved groups inside one section, with whoever is left", () => {
        expect(naturalParts(ROSTER, GUARD)).toEqual([FLAGS, RIFLES]);
        const some = roster(
            [["Color Guard", "G", 6]],
            [
                { id: 1, name: "Rifles", ids: [5, 6] },
                // Shares a rifle with the bigger group, so it is not a part
                { id: 2, name: "Soloist", ids: [6] },
                // Reaches outside the row, so it is not a part of it
                { id: 3, name: "Everyone else", ids: [1, 2, 99] },
            ],
        );
        expect(naturalParts(some, ids(1, 6))).toEqual([ids(1, 4), [5, 6]]);
    });

    it("are none when the row is one part", () => {
        expect(naturalParts(ROSTER, FLUTES)).toBeNull();
        expect(naturalParts(ROSTER, FLAGS)).toBeNull();
    });
});

describe("a row said in its parts", () => {
    it("gives a stretch to its parts when they say it in fewer things", () => {
        const history = canonOverTosses();
        // Said as one row, the canon is lost: three blocks of two or three groups each
        expect(
            kinds(row(GUARD, history, { rules: { parts: false } }).moves),
        ).toEqual(["groups 16-20", "groups 20-22", "groups 22-26"]);
        const { moves } = row(GUARD, history);
        expect(kinds(moves)).toEqual(["parts 16-26"]);
        const [said] = moves;
        if (said!.kind !== "parts") throw new Error("not parts");
        expect(
            said.parts.map((part) => [part.who.kind, kinds(part.moves)]),
        ).toEqual([
            ["tag", ["canon 16-26"]],
            ["tag", ["all 17-20", "all 23-25"]],
        ]);
        expect(said.parts[0]!.who).toMatchObject({ name: "Flags" });
        expect(said.people).toEqual(GUARD);
    });

    it("says each part exactly as that part's own row says it", () => {
        const history = canonOverTosses();
        const [said] = row(GUARD, history).moves;
        if (said!.kind !== "parts") throw new Error("not parts");
        expect(said.parts[0]!.moves).toEqual(row(FLAGS, history).moves);
        expect(said.parts[1]!.moves).toEqual(row(RIFLES, history).moves);
    });

    it("stays one row where everyone is together", () => {
        const history = doing(() => [[8, 2, "toss"]]);
        expect(row(BAND, history).moves).toMatchObject([
            { kind: "all", who: { kind: "everyone" } },
        ]);
        expect(row(GUARD, history).moves).toMatchObject([{ kind: "all" }]);
    });

    it("stays one row when the parts say no less", () => {
        // Flags toss while rifles spin: two groups either way
        const history = doing((id) =>
            id <= 6 ? [] : [[8, 2, id <= 14 ? "toss" : "spin"]],
        );
        expect(kinds(row(GUARD, history).moves)).toEqual(["groups 8-10"]);
    });

    it("is chosen stretch by stretch: only where the parts say it better", () => {
        const history = doing((id) =>
            id <= 6
                ? []
                : [
                      [4, 2, "toss"],
                      ...(id <= 14 ? flagCanon(id) : RIFLE_TOSSES),
                      [40, 2, "toss"],
                  ],
        );
        expect(kinds(row(GUARD, history).moves)).toEqual([
            "all 4-6",
            "parts 16-26",
            "all 40-42",
        ]);
    });

    it("gives the parts of a part directly, never parts inside parts", () => {
        const history = canonOverTosses([[18, 4, "spin"]]);
        const [said] = row(BAND, history).moves;
        if (said!.kind !== "parts") throw new Error("not parts");
        expect(
            said.parts.map((part) => [part.people, kinds(part.moves)]),
        ).toEqual([
            [FLUTES, ["all 18-22"]],
            [FLAGS, ["canon 16-26"]],
            [RIFLES, ["all 17-20", "all 23-25"]],
        ]);
        // Named as the band's row names anyone: the flutes are a section in it
        expect(said.parts[0]!.who).toMatchObject({ kind: "sections" });
    });

    it("is as busy on the map as its busiest part, and in groups at least", () => {
        const [canon] = row(GUARD, canonOverTosses()).moves;
        expect(levelOf(canon!)).toBe(3);
        // Flags toss twice while the rifles spin three times, at different counts
        const history = doing((id) =>
            id <= 6
                ? []
                : id <= 14
                  ? [
                        [16, 3, "toss"],
                        [21, 3, "toss"],
                    ]
                  : [
                        [17, 1, "spin"],
                        [19, 1, "spin"],
                        [22, 1, "spin"],
                    ],
        );
        const made = row(GUARD, history);
        expect(kinds(made.moves)).toEqual(["parts 16-24"]);
        expect(levelOf(made.moves[0]!)).toBe(2);
        expect(
            mapLevels(made, [
                { from: 0, to: 16 },
                { from: 16, to: 32 },
            ]),
        ).toEqual([0, 2]);
    });

    it("lists each part's lines, saying which part they are within", () => {
        const made = row(GUARD, canonOverTosses());
        const lines = exactMoves(made).filter((line) => line.layer === "moves");
        expect(
            lines.map((line) => [
                line.kind,
                line.from,
                line.to,
                (line.within as { name?: string }).name,
                line.allOfThem,
            ]),
        ).toEqual([
            ["canon", 16, 26, "Flags", true],
            ["move", 17, 20, "Rifles", true],
            ["move", 23, 25, "Rifles", true],
        ]);
        // One rifle's own list is still that rifle's own moves, with the other rifles
        expect(
            exactMoves(made, [15])
                .filter((line) => line.layer === "moves")
                .map((line) => [line.from, line.to, line.what!.key, line.with]),
        ).toEqual([
            [17, 20, "toss", { kind: "others", count: 3, ids: [16, 17, 18] }],
            [23, 25, "toss", { kind: "others", count: 3, ids: [16, 17, 18] }],
        ]);
    });

    it("shares each part's work between the rows that hold it", () => {
        const consolidator = createConsolidator();
        const history = canonOverTosses([[18, 4, "spin"]]);
        const [band, guard, flags] = consolidator.rows(ROWS, history, ROSTER);
        const [inBand] = band!.moves;
        const [inGuard] = guard!.moves;
        if (inBand!.kind !== "parts" || inGuard!.kind !== "parts")
            throw new Error("not parts");
        // The very descriptions of the flags' own row
        expect(inGuard.parts[0]!.moves[0]).toBe(flags!.moves[0]);
        expect(inBand.parts[1]!.moves[0]).toBe(flags!.moves[0]);

        // A flute's edit redoes the rows with flutes; the guard's are the ones kept
        const edited = new Map(history);
        edited.set(1, person(COUNTS, [], [[18, 4, "toss"]]));
        const [bandAfter, guardAfter, flagsAfter] = consolidator.rows(
            ROWS,
            edited,
            ROSTER,
        );
        expect(consolidator.recomputed).toBe(2);
        expect(guardAfter).toBe(guard);
        expect(flagsAfter).toBe(flags);
        const [after] = bandAfter!.moves;
        if (after!.kind !== "parts") throw new Error("not parts");
        expect(after.parts[1]!.moves[0]).toBe(flags!.moves[0]);
        expect(kinds(after.parts[0]!.moves)).toEqual(["groups 18-22"]);
    });
});
