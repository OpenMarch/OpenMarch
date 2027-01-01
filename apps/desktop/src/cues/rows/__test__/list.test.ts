// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_KEY, exactMoves, consolidateRow } from "../../consolidate";
import {
    person,
    resetCues,
    roster,
    show,
} from "../../consolidate/__test__/fixtures";
import {
    eachTime,
    findPeople,
    isStartingHome,
    itemAtCount,
    listItems,
    pinnedHeadings,
    rowLines,
    type KindLine,
} from "../list";

beforeEach(resetCues);

const ROSTER = roster(
    [
        ["Color Guard", "F", 8],
        ["Trumpet", "T", 4],
        ["Mellophone", "M", 2],
    ],
    [{ id: 3, name: "Rifle line", ids: [2, 4, 6] }],
);
const GUARD = [1, 2, 3, 4, 5, 6, 7, 8];
const PAGES = [
    { from: 0, to: 16, name: "1" },
    { from: 16, to: 32, name: "2" },
    { from: 32, to: 48, name: "3" },
];

/** The guard: everyone tosses on 4, three spin over the page turn, all change to rifle on 34 */
const guardRow = () =>
    consolidateRow(
        { key: "section:Color Guard", people: GUARD },
        show(8, (id) =>
            person(
                48,
                [[34, "rifle"]],
                [
                    [4, 2, "toss"],
                    ...(id <= 3 ? ([[14, 4, "spin"]] as const) : []),
                ],
            ),
        ),
        ROSTER,
    );

const kindLines = (
    lines: readonly KindLine["line"][],
): KindLine<"equipment">[] =>
    lines.map((line) => ({ kind: "equipment", line }));

describe("a repeat in the list", () => {
    /** Everyone spins for two counts four times back to back from count 4; F1 to F3 toss on 20 */
    const spins = () =>
        consolidateRow(
            { key: "section:Color Guard", people: GUARD },
            show(8, (id) =>
                person(
                    48,
                    [],
                    [
                        [4, 2, "spin"],
                        [6, 2, "spin"],
                        [8, 2, "spin"],
                        [10, 2, "spin"],
                        ...(id <= 3 ? ([[20, 2, "toss"]] as const) : []),
                    ],
                ),
            ),
            ROSTER,
        );

    it("is one block in the row and a line for each time in the list, each with its own cue", () => {
        const row = spins();
        expect(row.moves.map((move) => move.kind)).toEqual([
            "repeat",
            "groups",
        ]);
        const repeat = exactMoves(row).find((line) => line.times);
        expect(repeat).toMatchObject({ from: 4, to: 6, times: 4, period: 2 });
        const each = eachTime(repeat!);
        expect(each.map((line) => [line.from, line.to])).toEqual([
            [4, 6],
            [6, 8],
            [8, 10],
            [10, 12],
        ]);
        // One cue a time, none twice, and together the block's cues
        expect(each.every((line) => line.cueIds.length === 1)).toBe(true);
        expect(each.flatMap((line) => line.cueIds).sort()).toEqual(
            [...repeat!.cueIds].sort(),
        );
        expect(each.every((line) => line.times === undefined)).toBe(true);
        // The list lays them out as any other line, by count
        expect(
            listItems(kindLines(exactMoves(row)), PAGES).map((item) =>
                item.type === "line"
                    ? `${item.from}–${item.to} ${item.line.what?.key}`
                    : `${item.type} ${item.name}`,
            ),
        ).toEqual([
            "page 1",
            "5–6 spin",
            "7–8 spin",
            "9–10 spin",
            "11–12 spin",
            "page 2",
            "5–6 toss",
        ]);
    });

    it("leaves a line that is no repeat as it is", () => {
        const lines = exactMoves(guardRow());
        for (const line of lines) expect(eachTime(line)).toEqual([line]);
    });
});

describe("a ripple in the list", () => {
    /**
     * A toss passed down the guard, a person every 2 counts from count 12, so it runs on into
     * page 2; the trumpets toss together on 14, in the middle of it
     */
    const EVERYONE = [...GUARD, 9, 10, 11, 12];
    const history = () =>
        show(12, (id) =>
            person(
                48,
                [],
                id <= 8 ? [[12 + (id - 1) * 2, 2, "toss"]] : [[14, 2, "toss"]],
            ),
        );
    const guard = () =>
        consolidateRow(
            { key: "section:Color Guard", people: GUARD },
            history(),
            ROSTER,
        );
    const shown = (lines: ReturnType<typeof rowLines>) =>
        lines.filter(({ line }) => !isStartingHome(line));
    /** The lines the list shows: not the home value everyone starts on */
    const said = (lines: ReturnType<typeof rowLines>) =>
        shown(lines).map(
            ({ line, under }) =>
                `${under === undefined ? "" : "  "}${line.kind} ${line.from} ${line.people.join(",")}`,
        );

    it("is one line, as the row draws one block, with each person's move under it", () => {
        const row = guard();
        expect(row.moves.map((move) => move.kind)).toEqual(["ripple"]);
        const lines = shown(rowLines(row));
        expect(said(lines)).toEqual([
            "ripple 12 1,2,3,4,5,6,7,8",
            "  move 12 1",
            "  move 14 2",
            "  move 16 3",
            "  move 18 4",
            "  move 20 5",
            "  move 22 6",
            "  move 24 7",
            "  move 26 8",
        ]);
        // Each has the one cue that is its own, and together they are the block's
        const made = lines.slice(1);
        expect(made.every(({ line }) => line.cueIds.length === 1)).toBe(true);
        expect(made.flatMap(({ line }) => line.cueIds).sort()).toEqual(
            [...lines[0]!.line.cueIds].sort(),
        );
        expect(made.every(({ under }) => under === 12)).toBe(true);
    });

    it("stays together, and its moves on the next page are under that page's heading", () => {
        const items = listItems(
            rowLines(guard()).map((line) => ({ kind: "equipment", ...line })),
            PAGES,
        );
        expect(
            items.map((item) =>
                item.type === "line"
                    ? `${item.inside ? "  " : ""}${item.from}–${item.to}`
                    : `${item.type} ${item.name}`,
            ),
        ).toEqual([
            "page 1",
            // The ripple ends on page 2
            "13–null",
            "  13–14",
            "  15–16",
            "page 2",
            "  1–2",
            "  3–4",
            "  5–6",
            "  7–8",
            "  9–10",
            "  11–12",
        ]);
        // Every item has a key of its own
        expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
        // A list opened at a count goes to the line listed there, not to a move under an
        // earlier line
        expect(itemAtCount(items, 12)).toBe(1);
    });

    it("lists the step that ends a held ripple under it, though the block after it owns that change", () => {
        // Rifles go down the guard two at a time, every 2 counts from 10: the last two on 16
        const row = consolidateRow(
            { key: "section:Color Guard", people: GUARD },
            show(8, (id) =>
                person(48, [[10 + Math.floor((id - 1) / 2) * 2, "rifle"]], []),
            ),
            ROSTER,
        );
        const ripple = row.held.find((held) => held.kind === "ripple");
        expect(ripple && [ripple.from, ripple.to]).toEqual([10, 16]);
        const lines = shown(rowLines(row));
        expect(said(lines)).toEqual([
            "ripple 10 1,2,3,4,5,6,7,8",
            "  change 10 1,2",
            "  change 12 3,4",
            "  change 14 5,6",
            "  change 16 7,8",
        ]);
    });

    it("says a step several people take together as one line of them all", () => {
        // A row of everyone: the trumpets toss on count 14 with F2, as one step of the ripple
        const row = consolidateRow(
            { key: "band", people: EVERYONE },
            history(),
            ROSTER,
        );
        expect(row.moves.map((move) => move.kind)).toEqual(["ripple"]);
        const lines = shown(rowLines(row));
        expect(lines[0]!.line.people).toEqual(EVERYONE);
        expect(lines.slice(1).map(({ line }) => line.people)).toEqual([
            [1],
            [2, 9, 10, 11, 12],
            [3],
            [4],
            [5],
            [6],
            [7],
            [8],
        ]);
        // Nobody is listed under a block they are not in, and nobody in it is left out
        const under = new Set(
            lines.slice(1).flatMap(({ line }) => line.people),
        );
        expect([...under].sort((a, b) => a - b)).toEqual(EVERYONE);
    });

    it("is not opened up in a list about some of the row's people, which is exact already", () => {
        const lines = rowLines(guard(), [1, 2]);
        expect(said(lines)).toEqual(["move 12 1", "move 14 2"]);
    });
});

describe("the exact-moves list", () => {
    it("is lines by page, then by count, each page with a line headed once", () => {
        const items = listItems(kindLines(exactMoves(guardRow())), PAGES);
        expect(
            items.map((item) =>
                item.type === "line"
                    ? `${item.from}–${item.to} ${item.line.what?.key}`
                    : `${item.type} ${item.name}`,
            ),
        ).toEqual([
            "page 1",
            "5–6 toss",
            // Ends on the next page, so its last count is not one of this page's
            "15–null spin",
            "page 3",
            // A change lasts until they next change: no last count
            "3–null rifle",
        ]);
    });

    it("heads a page with the rehearsal mark it has reached, once", () => {
        const items = listItems(kindLines(exactMoves(guardRow())), PAGES, [
            { count: 0, name: "Opener" },
            { count: 16, name: "A" },
            { count: 32, name: "Ballad" },
        ]);
        expect(
            items
                .filter((item) => item.type !== "line")
                .map((item) => `${item.type} ${item.name}`),
        ).toEqual([
            "mark Opener",
            "page 1",
            // "A" had no lines of its own: the list goes straight to the latest mark
            "mark Ballad",
            "page 3",
        ]);
    });

    it("lists the lines of only the people asked for, saying which of them", () => {
        const lines = exactMoves(guardRow(), [1, 5]).filter(
            (line) => !isStartingHome(line),
        );
        expect(
            lines.map((line) => [line.from, line.what?.key, line.people]),
        ).toEqual([
            [4, "toss", [1, 5]],
            [14, "spin", [1]],
            [34, "rifle", [1, 5]],
        ]);
    });

    it("lists one person's moves and who does each with them", () => {
        const lines = exactMoves(guardRow(), [2]).filter(
            (line) => !isStartingHome(line),
        );
        expect(lines.map((line) => [line.what?.key, line.with?.kind])).toEqual([
            ["toss", "everyone"],
            ["spin", "others"],
            ["rifle", "everyone"],
        ]);
    });

    it("reads counts no page names as one stretch, counted from where it starts", () => {
        // No pages at all: the map cuts the show into sixteens, the list does not
        const plain = [0, 16, 32].map((from) => ({ from, to: from + 16 }));
        const items = listItems(kindLines(exactMoves(guardRow())), plain);
        expect(
            items.map((item) =>
                item.type === "line"
                    ? `${item.from}–${item.to} ${item.line.what?.key}`
                    : `${item.type} ${item.name} ${item.type === "page" ? item.count : ""}`,
            ),
        ).toEqual([
            "page undefined 0",
            "5–6 toss",
            "15–18 spin",
            "35–null rifle",
        ]);
    });

    it("scrolls to the first line at or after a count, else the last line", () => {
        const items = listItems(kindLines(exactMoves(guardRow())), PAGES);
        expect(items[itemAtCount(items, 0)]).toMatchObject({
            type: "line",
            from: 5,
        });
        expect(items[itemAtCount(items, 10)]).toMatchObject({
            type: "line",
            from: 15,
        });
        expect(items[itemAtCount(items, 40)]).toMatchObject({
            type: "line",
            from: 3,
        });
        expect(itemAtCount([], 4)).toBe(0);
    });
});

describe("the find box", () => {
    const everyone = ROSTER.marchers.map((m) => m.id);

    it("finds nobody in particular for an empty box", () => {
        expect(findPeople("", ROSTER, everyone)).toBeNull();
        expect(findPeople(" , ", ROSTER, everyone)).toBeNull();
    });

    it("finds a drill number, and a run of them, whatever the capitals", () => {
        expect(findPeople("F7", ROSTER, everyone)).toEqual([7]);
        expect(findPeople("f1-3", ROSTER, everyone)).toEqual([1, 2, 3]);
        expect(findPeople("F6–F8", ROSTER, everyone)).toEqual([6, 7, 8]);
        expect(findPeople("t2", ROSTER, everyone)).toEqual([10]);
    });

    it("finds a number without a letter in every section", () => {
        expect(findPeople("2", ROSTER, everyone)).toEqual([2, 10, 14]);
    });

    it("finds a section, a family and a saved group by name, typed in part", () => {
        expect(findPeople("trumpet", ROSTER, everyone)).toEqual([
            9, 10, 11, 12,
        ]);
        expect(findPeople("trump", ROSTER, everyone)).toEqual([9, 10, 11, 12]);
        expect(findPeople("brass", ROSTER, everyone)).toEqual([
            9, 10, 11, 12, 13, 14,
        ]);
        expect(findPeople("Rifle line", ROSTER, everyone)).toEqual([2, 4, 6]);
        expect(findPeople("rif", ROSTER, everyone)).toEqual([2, 4, 6]);
    });

    it("finds a family by the name the app shows for it", () => {
        expect(
            findPeople("horn players", ROSTER, everyone, (family) =>
                family === "Brass" ? "Horn players" : family,
            ),
        ).toEqual([9, 10, 11, 12, 13, 14]);
    });

    it("takes several, split by commas, and keeps the row's order", () => {
        expect(findPeople("M1, F8, f1", ROSTER, everyone)).toEqual([1, 8, 13]);
    });

    it("only finds people the list is about, and nobody when nothing matches", () => {
        expect(findPeople("brass", ROSTER, GUARD)).toEqual([]);
        expect(findPeople("zz9", ROSTER, everyone)).toEqual([]);
    });
});

describe("the headings pinned over a scrolled list", () => {
    const HEADING = 20;
    const LINE = 24;
    /** Items by type alone, laid out top to bottom */
    const laid = (types: readonly ("mark" | "page" | "line")[]) => {
        const items = types.map(
            (type, i) =>
                ({ type, key: `${type}:${i}` }) as ReturnType<
                    typeof listItems
                >[number],
        );
        let at = 0;
        const shown = items.map((item, index) => {
            const start = at;
            at += item.type === "line" ? LINE : HEADING;
            return { index, start, end: at };
        });
        return { items, shown };
    };
    const pinned = (
        types: readonly ("mark" | "page" | "line")[],
        top: number,
    ) => {
        const { items, shown } = laid(types);
        const { headings, y } = pinnedHeadings(items, shown, top, HEADING);
        return { keys: headings.map((item) => item.key), y };
    };
    // Page at 0, lines at 20 and 44, the next page at 68, its line at 88
    const TWO_PAGES = ["page", "line", "line", "page", "line"] as const;

    it("pins the page of the first line in view", () => {
        expect(pinned(TWO_PAGES, 30)).toEqual({ keys: ["page:0"], y: 0 });
    });

    it("is pushed up by the next page's heading, never laid over it", () => {
        // The next heading is 20 below the top: right under the pinned one
        expect(pinned(TWO_PAGES, 48)).toEqual({ keys: ["page:0"], y: 0 });
        // 4 px of the last line are left: the next heading has pushed the pinned one up 16
        expect(pinned(TWO_PAGES, 64)).toEqual({ keys: ["page:0"], y: -16 });
        // At the top, the next page is the one pinned
        expect(pinned(TWO_PAGES, 68)).toEqual({ keys: ["page:3"], y: 0 });
    });

    it("pins a mark with its first page, and only that page", () => {
        // Mark at 0, its page at 20, a line at 40, the next page at 64, its line at 84
        const types = ["mark", "page", "line", "page", "line"] as const;
        expect(pinned(types, 5)).toEqual({ keys: ["mark:0", "page:1"], y: 0 });
        expect(pinned(types, 30)).toEqual({
            keys: ["mark:0", "page:1"],
            y: -6,
        });
        expect(pinned(types, 64)).toEqual({ keys: ["page:3"], y: 0 });
    });

    it("pins nothing for a list with nothing laid out", () => {
        expect(pinnedHeadings([], [], 10, HEADING)).toEqual({
            headings: [],
            y: 0,
        });
    });
});

describe("a cue that changes nothing", () => {
    const TRUMPETS = [9, 10, 11, 12];
    /** The trumpets on their home value all show, with a cue on count 8 that sets it again */
    const row = () =>
        consolidateRow(
            { key: "section:Trumpet", people: TRUMPETS },
            new Map(
                TRUMPETS.map((id) => [
                    id,
                    {
                        held: [
                            {
                                from: 0,
                                to: 48,
                                what: {
                                    key: DEFAULT_KEY,
                                    value: "home",
                                    isDefault: true,
                                },
                                lead: 0,
                                cueIds: [7],
                            },
                        ],
                        moves: [],
                    },
                ]),
            ),
            ROSTER,
        );
    const said = (lines: ReturnType<typeof rowLines>) =>
        lines
            .filter(({ line }) => !isStartingHome(line))
            .map(
                ({ line }) =>
                    `${line.from} ${line.people.join(",")} cue ${line.cueIds.join(",")}`,
            );

    it("is listed on its own count, not on the start of the show", () => {
        // Read from the row alone it rides on the start, where the home value began
        expect(said(rowLines(row()))).toEqual(["0 9,10,11,12 cue 7"]);
        expect(
            said(
                rowLines(row(), undefined, {
                    start: () => 8,
                    people: () => TRUMPETS,
                }),
            ),
        ).toEqual(["8 9,10,11,12 cue 7"]);
    });

    it("is listed for the people it is for", () => {
        const lines = rowLines(row(), undefined, {
            start: () => 8,
            people: () => [9, 10],
        });
        expect(said(lines)).toEqual(["8 9,10 cue 7"]);
        expect(lines.at(-1)!.line.allOfThem).toBe(false);
    });

    it("stays where it is when it is the cue that started the line", () => {
        expect(
            said(
                rowLines(row(), undefined, {
                    start: () => 0,
                    people: () => TRUMPETS,
                }),
            ),
        ).toEqual(["0 9,10,11,12 cue 7"]);
    });
});
