// @vitest-environment node
import type { CueInput, CueType } from "@openmarch/core";
import { beforeEach, describe, expect, it } from "vitest";
import { bigShowData } from "../../../../e2e/browser/bigShowSeed.mjs";
import {
    createConsolidator,
    type Description,
    type KindHistory,
    type PersonHistory,
    type RowInput,
} from "../index";
import { ids, person, resetCues, roster, show, type Did } from "./fixtures";
import { seedShow } from "./seedShows";

/**
 * A small edit must only change what is drawn near it. An edit is one person's history
 * changing over some counts; what may change is one unbroken run of descriptions around those
 * counts, in the rows that person is in. Everything before the run and after it is said exactly
 * as it was, and rows without the person are not worked out again at all.
 */

interface Span {
    readonly from: number;
    readonly to: number;
}

/** The counts over which one person's history differs, in one layer. */
function editedSpan(
    before: PersonHistory,
    after: PersonHistory,
    layer: "held" | "moves",
): Span | null {
    const said = (list: readonly unknown[]) =>
        new Set(list.map((entry) => JSON.stringify(entry)));
    const was = said(before[layer]);
    const is = said(after[layer]);
    const differing = [
        ...before[layer].filter((entry) => !is.has(JSON.stringify(entry))),
        ...after[layer].filter((entry) => !was.has(JSON.stringify(entry))),
    ];
    if (differing.length === 0) return null;
    return {
        from: Math.min(...differing.map((entry) => entry.from)),
        to: Math.max(...differing.map((entry) => entry.to)),
    };
}

/**
 * The counts covered by the descriptions that are not the same before and after: what is left
 * between the longest run they start with in common and the longest they end with in common.
 */
function changedSpan(
    before: readonly Description[],
    after: readonly Description[],
): Span | null {
    const was = before.map((d) => JSON.stringify(d));
    const is = after.map((d) => JSON.stringify(d));
    let head = 0;
    while (head < was.length && head < is.length && was[head] === is[head])
        head++;
    let tail = 0;
    while (
        tail < was.length - head &&
        tail < is.length - head &&
        was[was.length - 1 - tail] === is[is.length - 1 - tail]
    )
        tail++;
    const changed = [
        ...before.slice(head, before.length - tail),
        ...after.slice(head, after.length - tail),
    ];
    if (changed.length === 0) return null;
    return {
        from: Math.min(...changed.map((d) => d.from)),
        to: Math.max(...changed.map((d) => d.to)),
    };
}

/**
 * Checks one edit: rows without `who` are the same objects, and in the rows with them nothing
 * changes further than `reach` counts from where their own history did. Returns how many rows
 * changed.
 */
function expectLocal(
    rows: readonly RowInput[],
    rosterOfShow: Parameters<ReturnType<typeof createConsolidator>["rows"]>[2],
    before: KindHistory,
    after: KindHistory,
    who: number,
    reach: number,
): number {
    const consolidator = createConsolidator();
    const was = consolidator.rows(rows, before, rosterOfShow);
    const is = consolidator.rows(rows, after, rosterOfShow);
    let changed = 0;
    rows.forEach((row, i) => {
        if (!row.people.includes(who)) {
            expect(is[i], row.key).toBe(was[i]);
            return;
        }
        for (const layer of ["held", "moves"] as const) {
            const run = changedSpan(was[i]![layer], is[i]![layer]);
            if (!run) continue;
            changed++;
            const edit = editedSpan(before.get(who)!, after.get(who)!, layer);
            // Nothing changes in a layer the edit didn't touch
            expect(edit, `${row.key} ${layer}`).not.toBeNull();
            expect(run.from, `${row.key} ${layer}`).toBeGreaterThanOrEqual(
                edit!.from - reach,
            );
            expect(run.to, `${row.key} ${layer}`).toBeLessThanOrEqual(
                edit!.to + reach,
            );
        }
    });
    return changed;
}

describe("a small edit, by hand", () => {
    /**
     * Twelve flags and four rifles over six pages of 16: everyone tosses on each page's count
     * 4, the flags pass a spin along in pairs from count 8, and the rifles hold port from page 3 on.
     */
    const COUNTS = 96;
    const ROSTER = roster([
        ["Flag", "FL", 12],
        ["Rifle", "R", 4],
    ]);
    const ROWS: readonly RowInput[] = [
        { key: "guard", people: ids(1, 16) },
        { key: "flags", people: ids(1, 12) },
        { key: "rifles", people: ids(13, 16) },
    ];
    const movesOf = (id: number): Did[] =>
        [0, 16, 32, 48, 64, 80].flatMap((page): Did[] => [
            [page + 4, 2, "toss"],
            ...(id <= 12
                ? [[page + 8 + Math.floor((id - 1) / 2), 1, "spin"] as const]
                : []),
        ]);
    const base = () =>
        show(16, (id) =>
            person(COUNTS, id > 12 ? [[32, "port"]] : [], movesOf(id)),
        );
    const pageOf = (list: readonly Description[], page: number) =>
        list.filter((d) => d.from < page * 16 + 16 && d.to > page * 16);

    beforeEach(resetCues);

    it("changes only the descriptions on the edited move, in the rows with that person", () => {
        const before = base();
        // Flag 5 misses page 3's toss
        const after = new Map(before);
        after.set(
            5,
            person(
                COUNTS,
                [],
                movesOf(5).filter(([from]) => from !== 36),
            ),
        );
        const consolidator = createConsolidator();
        const was = consolidator.rows(ROWS, before, ROSTER);
        const is = consolidator.rows(ROWS, after, ROSTER);
        // The rifles' row is not worked out again
        expect(consolidator.recomputed).toBe(2);
        expect(is[2]).toBe(was[2]);
        for (const i of [0, 1]) {
            // What is held didn't change, so it is said as it was
            expect(is[i]!.held).toEqual(was[i]!.held);
            for (const page of [0, 1, 3, 4, 5])
                expect(pageOf(is[i]!.moves, page)).toEqual(
                    pageOf(was[i]!.moves, page),
                );
            // On page 3 only the toss is said differently; the ripple after it as it was
            const [toss, ...rest] = pageOf(is[i]!.moves, 2);
            expect(toss).not.toEqual(pageOf(was[i]!.moves, 2)[0]);
            expect(rest).toEqual(pageOf(was[i]!.moves, 2).slice(1));
        }
        expect(is[1]!.moves.find((d) => d.from === 36)).toMatchObject({
            kind: "allBut",
            except: [5],
        });
    });

    it("changes only the blocks over the counts where one person holds something else", () => {
        const before = base();
        // Rifle 14 goes to port a page late
        const after = new Map(before);
        after.set(14, person(COUNTS, [[48, "port"]], movesOf(14)));
        const consolidator = createConsolidator();
        const was = consolidator.rows(ROWS, before, ROSTER);
        const is = consolidator.rows(ROWS, after, ROSTER);
        expect(is[1]).toBe(was[1]);
        for (const i of [0, 2]) {
            expect(is[i]!.moves).toEqual(was[i]!.moves);
            expect(changedSpan(was[i]!.held, is[i]!.held)).toEqual({
                from: 32,
                to: COUNTS,
            });
            // Before count 32 it is said as it was
            expect(is[i]!.held[0]).toEqual(was[i]!.held[0]);
        }
        expect(is[2]!.held.map((d) => `${d.kind} ${d.from}-${d.to}`)).toEqual([
            "all 0-32",
            "allBut 32-48",
            "all 48-96",
        ]);
    });

    it("breaks a repeat only where it is broken", () => {
        const spins = (skip?: number): Did[] =>
            [8, 12, 16, 20, 24, 28]
                .filter((from) => from !== skip)
                .map((from) => [from, 2, "spin"]);
        const before = show(12, () =>
            person(COUNTS, [], [...spins(), [60, 2, "toss"]]),
        );
        const after = new Map(before);
        after.set(3, person(COUNTS, [], [...spins(20), [60, 2, "toss"]]));
        const consolidator = createConsolidator();
        const rows = [{ key: "flags", people: ids(1, 12) }];
        const [was] = consolidator.rows(rows, before, ROSTER);
        const [is] = consolidator.rows(rows, after, ROSTER);
        expect(was!.moves.map((d) => `${d.kind} ${d.from}-${d.to}`)).toEqual([
            "repeat 8-30",
            "all 60-62",
        ]);
        expect(is!.moves.map((d) => `${d.kind} ${d.from}-${d.to}`)).toEqual([
            "repeat 8-18",
            "allBut 20-22",
            "repeat 24-30",
            "all 60-62",
        ]);
        // The toss far from it is said as it was
        expect(is!.moves[3]).toEqual(was!.moves[1]);
    });
});

describe("a small edit, in the big show", () => {
    const big = seedShow(bigShowData());
    const compiled = big.compile();

    /**
     * Takes one person out of one cue, for a spread of cues of the kind, and checks each time
     * that the rows change only near it. The reach allowed is the furthest the moves layer
     * looks for something passed along (`maxSpan`, 64 counts); on this show no edit reaches
     * past 25.
     */
    function edits(type: CueType, count: number) {
        const history = big.history(type, compiled);
        const cues = big.cues.filter((cue) => cue.type === type);
        let changed = 0;
        for (let n = 0; n < count; n++) {
            const cue = cues[Math.floor(((n + 0.5) * cues.length) / count)]!;
            const who = cue.marcherIds[cue.marcherIds.length >> 1]!;
            const cut: CueInput[] = big.cues.map((other) =>
                other.id === cue.id
                    ? {
                          ...other,
                          marcherIds: other.marcherIds.filter(
                              (id) => id !== who,
                          ),
                      }
                    : other,
            );
            const after = big.history(type, big.compile(cut), history);
            // Only that person's history is a new object
            for (const id of big.everyone)
                if (id !== who) expect(after.get(id)).toBe(history.get(id));
            changed += expectLocal(
                big.rows,
                big.roster,
                history,
                after,
                who,
                64,
            );
        }
        // The edits did change something, so the check above checked something
        expect(changed).toBeGreaterThan(count);
    }

    it("changes Position rows only near the edit", () => edits("position", 8));
    it("changes Facing rows only near the edit", () => edits("facing", 5));
    it("changes Equipment rows only near the edit", () =>
        edits("equipment", 5));
});
