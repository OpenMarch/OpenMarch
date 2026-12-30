// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CueInput } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { facingLane, facingRowsFor } from "../facing";
import {
    cueHistory,
    foldRows,
    keyRow,
    kindRows,
    MAX_PART_ROWS,
    partsOf,
    type KindRows,
    type RowGroup,
} from "../kindRows";

/**
 * The densest show the cue lanes have to stay clear and fast for (docs/timeline/ui.md, UI-33):
 * every performer has a cue of their own on every count.
 */
const range = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + i);

function denseShow(performers: number, counts: number) {
    const ids = range(1, performers);
    // Sections of 12, so a selection of 12 is one section
    const sectionOf = (id: number) => `Section ${Math.ceil(id / 12)}`;
    const marchers = ids.map((id) => ({ id, section: sectionOf(id) }));
    const sections: RowGroup[] = [];
    for (const id of ids) {
        const name = sectionOf(id);
        const last = sections[sections.length - 1];
        if (last?.name === name) (last.ids as number[]).push(id);
        else sections.push({ name, ids: [id] });
    }
    const beats = [
        { id: 1, position: 0, duration: 0 },
        ...range(1, counts).map((count) => ({
            id: 100 + count,
            position: count,
            duration: 0.5,
        })),
    ];
    const values = ["rifle", "flag", "sabre"];
    const directions = ["front", "side1", "back", "side2"];
    const inputs = (type: "equipment" | "facing"): CueInput[] => {
        const cues: CueInput[] = [];
        let id = type === "equipment" ? 1 : 10_000_000;
        for (let count = 1; count <= counts; count++)
            for (const marcher of ids)
                cues.push({
                    id: id++,
                    type,
                    beatId: 100 + count,
                    value:
                        type === "equipment"
                            ? `builtin:equipment.${values[(count + marcher) % 3]}`
                            : `builtin:facing.${directions[(count + marcher) % 4]}`,
                    marcherIds: [marcher],
                });
        return cues;
    };
    const stored = (cues: readonly CueInput[]): DatabaseCue[] =>
        cues.map((c) => ({
            ...c,
            settings: {},
            length: c.length ?? null,
            transition: null,
            marcherIds: [...c.marcherIds],
            label: null,
            notes: null,
            createdAt: "",
            updatedAt: "",
        }));
    return { ids, marchers, sections, beats, inputs, stored };
}

const timed = <T>(run: () => T): { result: T; ms: number } => {
    const start = performance.now();
    const result = run();
    return { result, ms: performance.now() - start };
};

/** The Equipment rows of a dense show, for nobody selected and for `selected` */
function equipmentRows(performers: number, counts: number, selected: number) {
    const show = denseShow(performers, counts);
    const inputs = show.inputs("equipment");
    const cues = show.stored(inputs);
    const compiled = timed(() =>
        compileShowCues(show.marchers, show.beats, inputs),
    );
    const history = timed(() =>
        cueHistory({
            type: "equipment",
            compiled: compiled.result.compiled,
            usual: compiled.result.usual,
        }),
    );
    const rowsFor = (selectedIds: readonly number[]) =>
        timed(() =>
            kindRows({
                type: "equipment",
                cues,
                history: history.result,
                countOfBeat: compiled.result.countOfBeat,
                selectedIds,
                sections: show.sections,
                tags: [],
            }),
        );
    return {
        cues: cues.length,
        compileMs: compiled.ms,
        historyMs: history.ms,
        nobody: rowsFor([]),
        some: rowsFor(show.ids.slice(0, selected)),
    };
}

describe("foldRows: a lane never unfolds more than eight rows", () => {
    const rows = (n: number) =>
        range(1, n).map((id) => ({ id, starts: [id, id + 1, 100] }));
    const startsOf = (row: { starts: number[] }) => row.starts;

    it("keeps every row up to eight", () => {
        expect(MAX_PART_ROWS).toBe(8);
        const eight = rows(8);
        expect(foldRows(eight, startsOf)).toEqual({ shown: eight, more: null });
        expect(foldRows([], startsOf)).toEqual({ shown: [], more: null });
    });

    it("draws the first seven of more, and sums up the rest as the eighth", () => {
        const { shown, more } = foldRows(rows(48), startsOf);
        expect(shown.map((row) => row.id)).toEqual(range(1, 7));
        expect(more!.rows).toBe(41);
        // Where the cues of rows 8 to 48 start: each count once, with how many
        expect(more!.changes[0]).toEqual({ count: 8, cues: 1 });
        expect(more!.changes[1]).toEqual({ count: 9, cues: 2 });
        expect(more!.changes.at(-1)).toEqual({ count: 100, cues: 41 });
        expect(more!.changes.map((change) => change.count)).toEqual([
            ...range(8, 42),
            100,
        ]);
    });
});

describe("partsOf: how a band's cues split who the row is about", () => {
    const who = new Map<number, number[]>([
        [1, [1]],
        [2, [2]],
        [3, [3]],
        [4, [1, 2]],
        [5, [1, 2, 3]],
        [6, [9]],
        [7, [1]],
    ]);
    const idsOf = (cueId: number) => who.get(cueId);

    it("says each differs when every one of them has cues of their own", () => {
        expect(partsOf([1, 2, 3, 7], idsOf, new Set([1, 2, 3]))).toEqual({
            parts: 3,
            each: true,
        });
    });

    it("counts the different parts otherwise", () => {
        expect(partsOf([1, 4, 7], idsOf, new Set([1, 2, 3]))).toEqual({
            parts: 2,
            each: false,
        });
        expect(partsOf([1, 2], idsOf, new Set([1, 2, 3]))).toEqual({
            parts: 2,
            each: false,
        });
    });

    it("leaves out cues for all of them, and cues for none of them", () => {
        expect(partsOf([5, 6], idsOf, new Set([1, 2, 3]))).toEqual({
            parts: 0,
            each: false,
        });
        // One performer is never split
        expect(partsOf([1, 7], idsOf, new Set([1]))).toEqual({
            parts: 0,
            each: false,
        });
    });
});

describe("the row model of a show with a cue for every performer on every count", () => {
    /** What every size must give: checked on a small show, and again on the big one */
    const check = (
        rows: { nobody: KindRows; some: KindRows },
        performers: number,
        counts: number,
        selected: number,
    ) => {
        // Nobody selected: no cue is everyone's, so each count is a mark for all its cues, and
        // everyone is a part with a row of their own
        expect(rows.nobody.selected).toBe(false);
        expect(rows.nobody.subject).toHaveLength(performers);
        expect(rows.nobody.main).toEqual([]);
        expect(rows.nobody.marks).toHaveLength(counts);
        expect(rows.nobody.marks[0]!.cueIds).toHaveLength(performers);
        expect(rows.nobody.parts).toHaveLength(performers);
        expect(
            foldRows(rows.nobody.parts, (part) =>
                part.pieces.map((piece) => piece.from),
            ).more,
        ).toMatchObject({ rows: performers - 7 });
        // Some selected: a row for each of them, each with a bar on every count
        expect(rows.some.selected).toBe(true);
        expect(rows.some.subject).toHaveLength(selected);
        expect(rows.some.marks).toHaveLength(counts);
        expect(rows.some.marks[0]!.cueIds).toHaveLength(selected);
        expect(rows.some.parts).toHaveLength(selected);
        for (const part of rows.some.parts) {
            expect(part.pieces).toHaveLength(counts);
            // One count each, one after the other
            const first = part.pieces[0]!;
            expect(first.to - first.from).toBe(1);
            expect(part.pieces.at(-1)!.from).toBe(first.from + counts - 1);
        }
        // The lane draws seven of them and sums up the rest
        const { shown, more } = foldRows(rows.some.parts, (part) =>
            part.pieces.map((piece) => piece.from),
        );
        expect(shown).toHaveLength(Math.min(selected, 7));
        expect(more?.rows ?? 0).toBe(Math.max(0, selected - 7));
        if (more) {
            expect(more.changes).toHaveLength(counts);
            expect(more.changes[0]!.cues).toBe(selected - 7);
        }
    };

    it("is right for 48 performers over 64 counts", () => {
        const rows = equipmentRows(48, 64, 12);
        expect(rows.cues).toBe(48 * 64);
        check(
            { nobody: rows.nobody.result, some: rows.some.result },
            48,
            64,
            12,
        );
    });

    it("stays fast for 150 performers over 1,500 counts (225,000 cues)", () => {
        // Half the counts first, to see that the time grows with the cues and no faster
        const half = equipmentRows(150, 750, 12);
        const full = equipmentRows(150, 1500, 12);
        expect(full.cues).toBe(225_000);
        check(
            { nobody: full.nobody.result, some: full.some.result },
            150,
            1500,
            12,
        );
        // No tight limit: machines differ. The times are printed for the record
        const ms = (n: number) => `${n.toFixed(0)} ms`;
        process.stdout.write(
            [
                "Equipment row model, 150 performers:",
                `  112,500 cues: nobody selected ${ms(half.nobody.ms)}, 12 selected ${ms(half.some.ms)} (compile ${ms(half.compileMs)}, history ${ms(half.historyMs)})`,
                `  225,000 cues: nobody selected ${ms(full.nobody.ms)}, 12 selected ${ms(full.some.ms)} (compile ${ms(full.compileMs)}, history ${ms(full.historyMs)})`,
            ].join("\n") + "\n",
        );
        expect(full.nobody.ms).toBeLessThan(60_000);
        expect(full.some.ms).toBeLessThan(60_000);
    }, 300_000);

    it("keeps the Facing lane's rows fast too (225,000 cues)", () => {
        const show = denseShow(150, 1500);
        const inputs = show.inputs("facing");
        const cues = show.stored(inputs);
        const compiled = compileShowCues(show.marchers, show.beats, inputs);
        const lane = timed(() =>
            facingLane({
                compiled: compiled.compiled,
                cues,
                marcherIds: show.ids,
            }),
        );
        const keysFor = (selectedIds: readonly number[]) =>
            timed(() =>
                keyRow({
                    keys: lane.result.keys,
                    cues,
                    takers: show.ids,
                    selectedIds,
                }),
            );
        const nobody = keysFor([]);
        const twelve = show.ids.slice(0, 12);
        const some = keysFor(twelve);
        const rows = timed(() => facingRowsFor(lane.result.rows, twelve));
        expect(lane.result.keys).toHaveLength(1500);
        expect(lane.result.rows).toHaveLength(150);
        expect(nobody.result.keys).toHaveLength(1500);
        expect(nobody.result.keys[0]!.cueIds).toHaveLength(150);
        expect(some.result.keys).toHaveLength(1500);
        expect(some.result.keys[0]!.cueIds).toHaveLength(12);
        expect(rows.result).toHaveLength(12);
        const ms = (n: number) => `${n.toFixed(0)} ms`;
        process.stdout.write(
            `Facing row model, 225,000 cues: lane ${ms(lane.ms)}, one row nobody selected ${ms(nobody.ms)}, 12 selected ${ms(some.ms)}, their rows ${ms(rows.ms)}\n`,
        );
        expect(lane.ms).toBeLessThan(60_000);
    }, 300_000);
});
