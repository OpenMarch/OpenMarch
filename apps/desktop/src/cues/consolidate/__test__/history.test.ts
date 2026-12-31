// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CueInput, CueType } from "@openmarch/core";
import { compileShowCues } from "../../showCues";
import {
    DEFAULT_KEY,
    consolidateRow,
    expandRow,
    kindHistory,
    rosterOf,
    type KindHistory,
} from "../index";

/**
 * Trumpets 1–4, Tubas 5–6 and a Color Guard 7–10 over 64 counts, compiled by the app's own
 * compile. Count `c` is beat `100 + c`.
 */
const SECTIONS = [
    ["Trumpet", "T", [1, 2, 3, 4]],
    ["Tuba", "U", [5, 6]],
    ["Color Guard", "G", [7, 8, 9, 10]],
] as const;
const MARCHERS = SECTIONS.flatMap(([section, prefix, ids]) =>
    ids.map((id, i) => ({
        id,
        section,
        drill_prefix: prefix,
        drill_order: i + 1,
    })),
);
const EVERYONE = MARCHERS.map((m) => m.id);
const GUARD = [7, 8, 9, 10];
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 64 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const ROSTER = rosterOf(MARCHERS);

let nextId = 1;
const cue = (
    type: CueType,
    count: number,
    value: string,
    marcherIds: readonly number[],
    extra: Partial<CueInput> = {},
): CueInput => ({
    id: nextId++,
    type,
    beatId: 100 + count,
    value: `builtin:${value}`,
    marcherIds,
    ...extra,
});

function historyOf(
    type: CueType,
    cues: readonly CueInput[],
    previous?: KindHistory,
    hints = false,
    home?: string,
): KindHistory {
    const { compiled, countOfBeat } = compileShowCues(MARCHERS, BEATS, cues);
    const starts = new Map(cues.map((c) => [c.id, countOfBeat.get(c.beatId)!]));
    return kindHistory({
        type,
        compiled,
        ids: EVERYONE,
        previous,
        home,
        ...(hints && { cueStart: (id: number) => starts.get(id) }),
    });
}

const held = (history: KindHistory, id: number) =>
    history
        .get(id)!
        .held.map((s) => [s.from, s.to, s.what.key, s.lead, ...s.cueIds]);
const moves = (history: KindHistory, id: number) =>
    history
        .get(id)!
        .moves.map((m) => [m.from, m.to, m.what.key, m.lead, m.cueId]);

describe("history from the compile", () => {
    it("reads the default as a held value of its own, marked as the default", () => {
        const history = historyOf("position", []);
        expect(held(history, 1)).toEqual([[0, 64, DEFAULT_KEY, 0]]);
        expect(history.get(1)!.held[0]!.what).toMatchObject({
            isDefault: true,
            value: "builtin:horn.up",
        });
        expect(history.get(7)!.held[0]!.what.value).toBe("builtin:flag.set");
        expect(moves(history, 1)).toEqual([]);
    });

    it("reads a lasting cue as held until the next one, with its lead-in on the change", () => {
        const down = cue("position", 16, "horn.down", [1, 2, 3, 4], {
            transition: 4,
        });
        const up = cue("position", 40, "horn.trail", [1, 2]);
        const history = historyOf("position", [down, up]);
        // A change of four counts lands on 16 and starts three counts before it
        expect(held(history, 1)).toEqual([
            [0, 16, DEFAULT_KEY, 0],
            [16, 40, "builtin:horn.down", 3, down.id],
            [40, 64, "builtin:horn.trail", 0, up.id],
        ]);
        expect(held(history, 3)).toEqual([
            [0, 16, DEFAULT_KEY, 0],
            [16, 64, "builtin:horn.down", 3, down.id],
        ]);
        // The row says it as a designer would, and gives it back whole
        const row = consolidateRow(
            { key: "trumpets", people: [1, 2, 3, 4] },
            history,
            ROSTER,
        );
        expect(row.held.map((d) => `${d.kind} ${d.from}-${d.to}`)).toEqual([
            "all 0-16",
            "all 16-40",
            "groups 40-64",
        ]);
        expect(row.held[1]).toMatchObject({
            group: { joins: [{ lead: 3, people: [1, 2, 3, 4] }] },
        });
        expect(expandRow(row).get(1)).toEqual(history.get(1));
    });

    it("keeps what is held whole under a move", () => {
        const port = cue("position", 8, "flag.port", GUARD);
        const toss = cue("position", 20, "flag.toss1", GUARD, { length: 2 });
        const history = historyOf("position", [port, toss]);
        // The toss covers port for two counts; port is still one span
        expect(held(history, 7)).toEqual([
            [0, 8, DEFAULT_KEY, 0],
            [8, 64, "builtin:flag.port", 0, port.id],
        ]);
        // A toss's key carries its rotations, so a 2× is told from a 1× on a row
        expect(moves(history, 7)).toEqual([
            [20, 22, 'builtin:flag.toss1|[["rotations",1]]', 0, toss.id],
        ]);
    });

    it("puts a held change that lands under a move on its cue's own count when told it", () => {
        const toss = cue("position", 20, "flag.toss1", GUARD, { length: 4 });
        const port = cue("position", 22, "flag.port", GUARD);
        // Unaided, the change is where port first shows: when the toss ends
        expect(held(historyOf("position", [toss, port]), 7)).toEqual([
            [0, 24, DEFAULT_KEY, 0],
            [24, 64, "builtin:flag.port", 0, port.id],
        ]);
        expect(
            held(historyOf("position", [toss, port], undefined, true), 7),
        ).toEqual([
            [0, 22, DEFAULT_KEY, 0],
            [22, 64, "builtin:flag.port", 0, port.id],
        ]);
    });

    it("lists a cue that sets what is already held without cutting there", () => {
        const first = cue("position", 8, "horn.down", [1, 2, 3, 4]);
        const again = cue("position", 24, "horn.down", [1, 2]);
        const history = historyOf("position", [first, again]);
        expect(held(history, 1)).toEqual([
            [0, 8, DEFAULT_KEY, 0],
            [8, 64, "builtin:horn.down", 0, first.id, again.id],
        ]);
        const row = consolidateRow(
            { key: "trumpets", people: [1, 2, 3, 4] },
            history,
            ROSTER,
        );
        expect(row.held).toHaveLength(2);
        expect(row.held[1]!.cueIds).toEqual([first.id, again.id]);
        expect(expandRow(row).get(1)).toEqual(history.get(1));
    });

    it("tells two cues of one value apart by their settings, and reads a cue for the default as going home", () => {
        const high = cue("position", 8, "horn.up", [1, 2, 3, 4], {
            settings: { angle: "plus10" },
        });
        const box = cue("position", 24, "horn.up", [1, 2], {
            settings: { angle: "box" },
        });
        const history = historyOf("position", [high, box]);
        // Horns up at the usual angle is the trumpets' default: T1 is home again on 24
        expect(held(history, 1)).toEqual([
            [0, 8, DEFAULT_KEY, 0],
            [8, 24, 'builtin:horn.up|[["angle","plus10"]]', 0, high.id],
            [24, 64, DEFAULT_KEY, 0, box.id],
        ]);
        expect(history.get(1)!.held[2]!.what).toMatchObject({
            isDefault: true,
            value: "builtin:horn.up",
        });
        const row = consolidateRow(
            { key: "trumpets", people: [1, 2, 3, 4] },
            history,
            ROSTER,
        );
        expect(row.held.map((d) => d.kind)).toEqual(["all", "all", "groups"]);
    });

    it("reads a cue for the kind's one default as going home, for someone the compile never shows there", () => {
        // The guard is off the field from the show's first count, and comes on at 8
        const off = cue("visible", 0, "visible.off", GUARD);
        const on = cue("visible", 8, "visible.on", GUARD);
        // Nothing says what the guard's default is: on the field is a value like any other
        const unknown = historyOf("visible", [off, on]);
        expect(held(unknown, 7)).toEqual([
            [0, 8, "builtin:visible.off", 0, off.id],
            [8, 64, "builtin:visible.on", 0, on.id],
        ]);
        // Told that on the field is everyone's default, coming on is going home
        const history = historyOf(
            "visible",
            [off, on],
            undefined,
            false,
            "builtin:visible.on",
        );
        expect(held(history, 7)).toEqual([
            [0, 8, "builtin:visible.off", 0, off.id],
            [8, 64, DEFAULT_KEY, 0, on.id],
        ]);
        expect(held(history, 1)).toEqual([[0, 64, DEFAULT_KEY, 0]]);
    });

    it("says people's different defaults as one thing held: their own", () => {
        // Equipment: each section's own instrument
        const history = historyOf("equipment", []);
        const row = consolidateRow(
            { key: "band", people: EVERYONE },
            history,
            ROSTER,
        );
        expect(row.held).toHaveLength(1);
        expect(row.held[0]).toMatchObject({
            kind: "all",
            group: { what: { key: DEFAULT_KEY, value: null, isDefault: true } },
        });
        // One section's own is one value
        const trumpets = consolidateRow(
            { key: "trumpets", people: [1, 2, 3, 4] },
            history,
            ROSTER,
        );
        expect(trumpets.held[0]).toMatchObject({
            group: { what: { isDefault: true } },
        });
        expect(
            (trumpets.held[0] as { group: { what: { value: unknown } } }).group
                .what.value,
        ).not.toBeNull();
    });

    it("keeps the same object for whoever an edit didn't touch", () => {
        const down = cue("position", 16, "horn.down", [1, 2, 3, 4]);
        const before = historyOf("position", [down]);
        const toss = cue("position", 20, "flag.toss1", [7], { length: 2 });
        const after = historyOf("position", [down, toss], before);
        for (const id of EVERYONE)
            if (id === 7) expect(after.get(id)).not.toBe(before.get(id));
            else expect(after.get(id)).toBe(before.get(id));
    });
});
