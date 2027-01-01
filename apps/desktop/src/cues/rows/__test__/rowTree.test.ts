// @vitest-environment node
import { describe, expect, it } from "vitest";
import { roster } from "../../consolidate/__test__/fixtures";
import {
    BAND_KEY,
    GROUPS_KEY,
    SELECTED_KEY,
    buildRowTree,
    closedLaneRow,
    familiesStartOpen,
    rowsRoom,
    rowsRoomWith,
    selectionOnRows,
    shownRows,
} from "../rowTree";

/** A small band: two brass sections, one battery section, the guard, and two saved groups */
const SMALL = roster(
    [
        ["Snare", "S", 4],
        ["Color Guard", "G", 6],
        ["Mellophone", "M", 3],
        ["Trumpet", "T", 5],
    ],
    [
        { id: 7, name: "Soloists", ids: [16, 12] },
        { id: 9, name: "Nobody here", ids: [999] },
    ],
);

/** Thirteen sections in three families, with the guard */
const BIG = roster([
    ["Flute", "F", 10],
    ["Clarinet", "C", 10],
    ["Alto Sax", "A", 10],
    ["Tenor Sax", "X", 10],
    ["Trumpet", "T", 10],
    ["Mellophone", "M", 10],
    ["Trombone", "B", 10],
    ["Baritone", "R", 10],
    ["Tuba", "U", 10],
    ["Snare", "S", 10],
    ["Tenors", "Q", 10],
    ["Bass Drum", "D", 10],
    ["Color Guard", "G", 10],
]);

const keys = (rows: readonly { key: string }[]) => rows.map((row) => row.key);

describe("the rows of a lane", () => {
    it("are the families in the app's order, each holding its sections; a family of one section is that section", () => {
        const tree = buildRowTree(SMALL);
        expect(keys(tree.top)).toEqual([
            "family:Brass",
            "section:Snare",
            "section:Color Guard",
        ]);
        expect(keys(tree.top[0]!.children)).toEqual([
            "section:Trumpet",
            "section:Mellophone",
        ]);
        // Trumpets (ids 14–18) before mellophones (11–13), each in drill order
        expect(tree.top[0]!.people).toEqual([14, 15, 16, 17, 18, 11, 12, 13]);
        expect(tree.everyone).toHaveLength(18);
    });

    it("has a Groups row with a row per saved group that has anyone, in row order", () => {
        const tree = buildRowTree(SMALL);
        expect(tree.groups?.key).toBe(GROUPS_KEY);
        expect(keys(tree.groups!.children)).toEqual(["tag:7"]);
        expect(tree.groups!.children[0]).toMatchObject({
            name: "Soloists",
            people: [16, 12],
        });
        expect(buildRowTree(BIG).groups).toBeNull();
    });

    it("never has a row for one person", () => {
        const tree = buildRowTree(BIG);
        const all = [...tree.top, ...tree.top.flatMap((row) => row.children)];
        expect(all.every((row) => row.kind !== "selected")).toBe(true);
        expect(
            all.every(
                (row) => row.people.length === 10 || row.kind === "family",
            ),
        ).toBe(true);
    });

    it("leaves out whoever takes none of the lane's cues, and any row left empty", () => {
        // Only the guard and the first two trumpets take it
        const tree = buildRowTree(
            SMALL,
            (id) => (id >= 5 && id <= 10) || id === 14 || id === 15,
        );
        expect(keys(tree.top)).toEqual([
            "section:Trumpet",
            "section:Color Guard",
        ]);
        expect(tree.top[0]!.people).toEqual([14, 15]);
        expect(tree.groups).toBeNull();
    });
});

describe("open and closed", () => {
    it("starts a small band's families open and a big band's closed", () => {
        // Brass + its two sections + snare + guard: five rows
        expect(familiesStartOpen(buildRowTree(SMALL))).toBe(true);
        // Three families and the guard, with twelve sections: sixteen rows
        expect(familiesStartOpen(buildRowTree(BIG))).toBe(false);
    });

    it("starts open at exactly ten family and section rows, closed at eleven", () => {
        const sections = [
            "Trumpet",
            "Mellophone",
            "Trombone",
            "Baritone",
            "Tuba",
            "Flute",
            "Clarinet",
            "Alto Sax",
        ] as const;
        const ten = roster(
            sections.map((name, i) => [name, String.fromCharCode(65 + i), 2]),
        );
        // Brass 1 + 5, Woodwind 1 + 3
        expect(familiesStartOpen(buildRowTree(ten))).toBe(true);
        const eleven = roster([
            ...sections.map(
                (name, i) => [name, String.fromCharCode(65 + i), 2] as const,
            ),
            ["Color Guard", "G", 2],
        ]);
        expect(familiesStartOpen(buildRowTree(eleven))).toBe(false);
    });

    it("shows a closed family as one row and an open one with its sections under it", () => {
        const tree = buildRowTree(BIG);
        const closed = shownRows(tree);
        expect(keys(closed)).toEqual([
            BAND_KEY,
            "family:Woodwind",
            "family:Brass",
            "family:Battery",
            "section:Color Guard",
        ]);
        // Everyone first: the whole band as one row (UI-41)
        expect(closed[0]).toMatchObject({
            kind: "band",
            people: tree.everyone,
            opens: 0,
            draws: true,
        });
        expect(closed[2]).toMatchObject({ opens: 5, open: false, depth: 0 });
        const open = shownRows(tree, { "family:Brass": true });
        expect(keys(open)).toEqual([
            BAND_KEY,
            "family:Woodwind",
            "family:Brass",
            "section:Trumpet",
            "section:Mellophone",
            "section:Trombone",
            "section:Baritone",
            "section:Tuba",
            "family:Battery",
            "section:Color Guard",
        ]);
        expect(open[3]).toMatchObject({ depth: 1, opens: 0, draws: true });
    });

    it("lets the user close a family that started open, and starts the Groups row closed", () => {
        const tree = buildRowTree(SMALL);
        expect(keys(shownRows(tree))).toEqual([
            BAND_KEY,
            "family:Brass",
            "section:Trumpet",
            "section:Mellophone",
            "section:Snare",
            "section:Color Guard",
            GROUPS_KEY,
        ]);
        expect(
            keys(
                shownRows(tree, { "family:Brass": false, [GROUPS_KEY]: true }),
            ),
        ).toEqual([
            BAND_KEY,
            "family:Brass",
            "section:Snare",
            "section:Color Guard",
            GROUPS_KEY,
            "tag:7",
        ]);
        expect(shownRows(tree).at(-1)).toMatchObject({
            draws: false,
            opens: 1,
        });
    });
});

describe("the selection on the rows", () => {
    const tree = buildRowTree(SMALL);
    const rows = shownRows(tree);

    it("pins nothing with nobody selected", () => {
        expect(selectionOnRows(tree, rows, [])).toMatchObject({
            pinned: [],
            exact: null,
        });
    });

    it("marks the row that is exactly the selection instead of pinning a Selected row", () => {
        const selection = selectionOnRows(tree, rows, [13, 11, 12]);
        expect(selection.exact).toBe("section:Mellophone");
        expect(selection.pinned).toEqual([]);
    });

    it("pins the selected people in row order when no row is exactly them, and counts them on the rows that hold some", () => {
        const selection = selectionOnRows(tree, rows, [1, 15, 14]);
        expect(selection.exact).toBeNull();
        expect(selection.pinned).toEqual([14, 15, 1]);
        expect([...selection.counts]).toEqual([
            ["family:Brass", 2],
            ["section:Trumpet", 2],
            ["section:Snare", 1],
        ]);
    });

    it("marks the Everyone row when everyone is selected, and counts nobody on it otherwise", () => {
        const all = selectionOnRows(tree, rows, tree.everyone);
        expect(all.exact).toBe(BAND_KEY);
        expect(all.pinned).toEqual([]);
        expect(selectionOnRows(tree, rows, [1]).counts.has(BAND_KEY)).toBe(
            false,
        );
    });

    it("has no Everyone row in a show of one row: that row is everyone", () => {
        const one = buildRowTree({
            ...SMALL,
            marchers: SMALL.marchers.filter((m) => m.section === "Trumpet"),
            tags: [],
        });
        expect(keys(shownRows(one))).toEqual(["section:Trumpet"]);
    });

    it("ignores selected people who are not in the lane's rows", () => {
        expect(selectionOnRows(tree, rows, [999]).pinned).toEqual([]);
    });

    it("draws a closed lane as the selection, else the whole band", () => {
        expect(closedLaneRow(tree, [])).toEqual({
            key: BAND_KEY,
            people: tree.everyone,
        });
        expect(closedLaneRow(tree, [2, 1])).toEqual({
            key: SELECTED_KEY,
            people: [1, 2],
        });
        expect(closedLaneRow(tree, [999]).key).toBe(BAND_KEY);
    });
});

describe("the room the rows get", () => {
    it("is three rows in a short window and eight at most, so the field keeps its room", () => {
        expect(rowsRoom(700)).toBe(3);
        expect(rowsRoom(768)).toBe(4);
        expect(rowsRoom(900)).toBe(6);
        expect(rowsRoom(2000)).toBe(8);
        expect(rowsRoom(400)).toBe(3);
    });

    it("takes a row for each lane Animate leaves out, only where the window has the height to spare", () => {
        // 1440×900: six rows, and three of the four lanes' rows (200 px over 700)
        expect(rowsRoomWith(900, 4)).toBe(9);
        expect(rowsRoomWith(900, 1)).toBe(7);
        expect(rowsRoomWith(900, 0)).toBe(6);
        // A short window gives the height to the field
        expect(rowsRoomWith(700, 4)).toBe(3);
        expect(rowsRoomWith(768, 4)).toBe(5);
    });
});
