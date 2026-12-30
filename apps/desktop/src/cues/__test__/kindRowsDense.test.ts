// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CueInput } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { facingLane, facingRowsFor } from "../facing";
import { foldRows, keyRow, MAX_PART_ROWS, partsOf } from "../kindRows";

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
    return { ids, marchers, beats, inputs, stored };
}

const timed = <T>(run: () => T): { result: T; ms: number } => {
    const start = performance.now();
    const result = run();
    return { result, ms: performance.now() - start };
};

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

describe("the Facing rows of a show with a cue for every performer on every count", () => {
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
