/**
 * Shows written by hand for the consolidation tests: people's histories given directly, so a
 * test says exactly what each person holds and does.
 */
import {
    DEFAULT_KEY,
    consolidateRow,
    rosterOf,
    type ConsolidateOptions,
    type HeldSpan,
    type KindHistory,
    type Move,
    type PersonHistory,
    type Roster,
    type What,
} from "../index";
import type { WhoTag } from "../../whoName";

export const what = (key: string): What =>
    key === DEFAULT_KEY
        ? { key, value: "home", isDefault: true }
        : { key, value: key, isDefault: false };

/** A held change: on `at`, to `key`, with a lead-in of `lead` counts. */
export type Change = readonly [at: number, key: string, lead?: number];
/** A move: from `from`, `length` counts of `key`, with a lead-in of `lead` counts. */
export type Did = readonly [
    from: number,
    length: number,
    key: string,
    lead?: number,
];

let cues = new Map<string, number>();
export const resetCues = () => {
    cues = new Map();
};
/** One cue per different change or move, shared by everyone who makes it, as a cue made for them. */
function cueFor(key: string): number {
    let id = cues.get(key);
    if (id === undefined) {
        id = cues.size + 1;
        cues.set(key, id);
    }
    return id;
}

/**
 * One person: their held changes in order (the default from count 0 unless one is on 0) and
 * their moves in order.
 */
export function person(
    counts: number,
    changes: readonly Change[] = [],
    did: readonly Did[] = [],
): PersonHistory {
    const all: Change[] =
        changes[0]?.[0] === 0 ? [...changes] : [[0, DEFAULT_KEY], ...changes];
    const held: HeldSpan[] = all.map(([at, key, lead], i) => ({
        from: at,
        to: all[i + 1]?.[0] ?? counts,
        what: what(key),
        lead: lead ?? 0,
        cueIds:
            key === DEFAULT_KEY ? [] : [cueFor(`h|${at}|${key}|${lead ?? 0}`)],
    }));
    const moves: Move[] = did.map(([from, length, key, lead]) => ({
        from,
        to: from + length,
        what: what(key),
        lead: lead ?? 0,
        cueId: cueFor(`m|${from}|${length}|${key}|${lead ?? 0}`),
    }));
    return { held, moves };
}

/** A show of `count` people numbered from 1, each built by `of(id)`. */
export function show(
    count: number,
    of: (id: number) => PersonHistory,
): KindHistory {
    return new Map(
        Array.from({ length: count }, (_, i) => [i + 1, of(i + 1)] as const),
    );
}

export const ids = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** A roster of sections: `[name, prefix, size]`, ids running on from 1. */
export function roster(
    sections: readonly (readonly [string, string, number])[],
    tags: readonly WhoTag[] = [],
): Roster {
    let id = 1;
    return rosterOf(
        sections.flatMap(([section, prefix, size]) =>
            Array.from({ length: size }, (_, i) => ({
                id: id++,
                section,
                drill_prefix: prefix,
                drill_order: i + 1,
            })),
        ),
        tags,
    );
}

/** One row of everyone in `history`, in a roster of one section of flags. */
export function flags(history: KindHistory, options?: ConsolidateOptions) {
    const people = [...history.keys()];
    return consolidateRow(
        { key: "flags", people },
        history,
        roster([["Flag", "FL", people.length]]),
        options,
    );
}

/** A history as plain data, for comparing what was put in with what comes back. */
export const plain = (h: PersonHistory) => ({
    held: h.held.map((s) => [s.from, s.to, s.what.key, s.lead, ...s.cueIds]),
    moves: h.moves.map((m) => [m.from, m.to, m.what.key, m.lead, m.cueId]),
});
