/**
 * Consolidated rows for the Animate timeline: for one kind of cue, the shortest true description
 * of what a row's people do (`types.ts` says what a description is; `held.ts` and `moves.ts` how
 * each layer is cut and named; `who.ts` how people are named).
 *
 * One result, `RowConsolidation`, feeds the three things the timeline draws, so they cannot
 * disagree:
 *
 * - **rows**: `descriptionsIn(row.held, from, to)` and `descriptionsIn(row.moves, from, to)`;
 * - **the whole-show map**: `mapLevels(row, pages)`, a level per page read off the same
 *   descriptions;
 * - **the exact-moves list**: `exactMoves(row)` for the row as drawn, `exactMoves(row, people)`
 *   for some of its people or one person.
 *
 * `expandRow(row)` gives every person's own history back. Nothing here reads the playhead.
 */
import { describeHeld, heldBlocks } from "./held";
import { describeMoves, type MovesCache } from "./moves";
import type {
    ConsolidateOptions,
    Description,
    HeldDescription,
    KindHistory,
    MoveDescription,
    PersonHistory,
} from "./types";
import { createWhoNamer, type Roster, type WhoNamer } from "./who";

export * from "./types";
export * from "./who";
export { rosterOf, familyOfSection } from "./roster";
export {
    kindHistory,
    personHistory,
    samePersonHistory,
    type CueStart,
} from "./history";
export { expandRow, moveEventsOf, heldPiecesOf, cueAt } from "./expand";
export { exactMoves, type ExactLine, type ExactWith } from "./list";

/** A row to consolidate: who it is about. */
export interface RowInput {
    /** Stable while the row is the same row ("section:Trumpet"). */
    readonly key: string;
    /**
     * Its people in the order the row reads them: drill order within a section, sections in the
     * app's own order. Whoever takes no cue of the kind (is not in the history) is left out.
     */
    readonly people: readonly number[];
}

/** One row of one kind of cue, consolidated over the whole show. */
export interface RowConsolidation {
    readonly key: string;
    /** The row's people who take this kind of cue, in row order. */
    readonly people: readonly number[];
    /** What they hold: in order, covering the whole show, none overlapping. */
    readonly held: readonly HeldDescription[];
    /** What they do that ends: in order, none overlapping. */
    readonly moves: readonly MoveDescription[];
    /** Names any of the row's people the way the descriptions do. */
    readonly name: WhoNamer;
}

/**
 * One row, worked out from scratch. `cache` lets rows that are parts of one another share the
 * work (`createConsolidator` passes one).
 */
export function consolidateRow(
    row: RowInput,
    history: KindHistory,
    roster: Roster,
    options: ConsolidateOptions = {},
    cache?: MovesCache,
): RowConsolidation {
    const people = row.people.filter((id) => history.has(id));
    const name = createWhoNamer(roster, people);
    const moves = () =>
        describeMoves(people, history, roster, name, options, cache);
    return {
        key: row.key,
        people,
        held: describeHeld(
            heldBlocks(people, history, name),
            people,
            name,
            options,
        ),
        moves: cache ? cache(people, moves) : moves(),
        name,
    };
}

/**
 * Rows that are only worked out again when they have to be. A row's result is kept under its
 * `key` and reused while its people are the same people in the same order, each one's
 * `PersonHistory` is the very same object as before (`kindHistory` keeps the object of anyone an
 * edit didn't touch), and the roster and options are the same objects. So after an edit, only the
 * rows holding someone whose history changed are recomputed. The moves layer of a row's natural
 * parts (`MoveParts`) is kept the same way, by who they are, so the band's row reuses its
 * families' and they their sections'.
 *
 * One consolidator is for one kind of cue.
 */
export interface Consolidator {
    rows(
        rows: readonly RowInput[],
        history: KindHistory,
        roster: Roster,
        options?: ConsolidateOptions,
    ): RowConsolidation[];
    /** How many rows the last call worked out again. */
    readonly recomputed: number;
}

interface Kept {
    readonly people: readonly number[];
    readonly histories: readonly (PersonHistory | undefined)[];
    readonly roster: Roster;
    readonly options: ConsolidateOptions | undefined;
    readonly result: RowConsolidation;
}

interface KeptMoves {
    readonly histories: readonly (PersonHistory | undefined)[];
    readonly moves: MoveDescription[];
}

export function createConsolidator(): Consolidator {
    let kept = new Map<string, Kept>();
    let recomputed = 0;
    /** Each set of people's moves layer, by who they are: rows, and the parts of rows */
    let keptMoves = new Map<string, KeptMoves>();
    let madeFor: { roster: Roster; options?: ConsolidateOptions } | null = null;
    return {
        rows(rows, history, roster, options) {
            const next = new Map<string, Kept>();
            recomputed = 0;
            if (madeFor?.roster !== roster || madeFor.options !== options)
                keptMoves = new Map();
            madeFor = { roster, options };
            const cache: MovesCache = (people, make) => {
                const key = people.join(",");
                const before = keptMoves.get(key);
                if (
                    before &&
                    people.every(
                        (id, i) => before.histories[i] === history.get(id),
                    )
                )
                    return before.moves;
                const entry = {
                    histories: people.map((id) => history.get(id)),
                    moves: make(),
                };
                keptMoves.set(key, entry);
                return entry.moves;
            };
            const out = rows.map((row) => {
                const before = kept.get(row.key);
                if (
                    before &&
                    before.roster === roster &&
                    before.options === options &&
                    before.people.length === row.people.length &&
                    row.people.every(
                        (id, i) =>
                            before.people[i] === id &&
                            before.histories[i] === history.get(id),
                    )
                ) {
                    next.set(row.key, before);
                    return before.result;
                }
                recomputed++;
                const result = consolidateRow(
                    row,
                    history,
                    roster,
                    options,
                    cache,
                );
                next.set(row.key, {
                    people: row.people,
                    histories: row.people.map((id) => history.get(id)),
                    roster,
                    options,
                    result,
                });
                return result;
            });
            kept = next;
            return out;
        },
        get recomputed() {
            return recomputed;
        },
    };
}

/**
 * The descriptions of one layer that touch `[from, to)` counts, in order. A layer's descriptions
 * are in order and never overlap, so this is a search, not a scan.
 */
export function descriptionsIn<D extends Description>(
    layer: readonly D[],
    from: number,
    to: number,
): D[] {
    let lo = 0;
    let hi = layer.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (layer[mid]!.to <= from) lo = mid + 1;
        else hi = mid;
    }
    let end = lo;
    while (end < layer.length && layer[end]!.from < to) end++;
    return layer.slice(lo, end);
}

/** How much is going on in a stretch of the map: nothing, together, groups, ripple or many. */
export type MapLevel = 0 | 1 | 2 | 3;

/**
 * One description's level: 1 when the whole row is together, 2 when it is in groups (some of the
 * row, all but a few, two or three groups), 3 for a ripple, a canon or many parts. A repeat is
 * what it repeats; a row in parts is in groups at least, and as much as its busiest part.
 */
export function levelOf(d: Description): MapLevel {
    switch (d.kind) {
        case "all":
            return 1;
        case "allBut":
        case "groups":
            return 2;
        case "repeat":
            return levelOf(d.each[0]!);
        case "parts": {
            let level: MapLevel = 2;
            for (const part of d.parts)
                for (const move of part.moves)
                    if (levelOf(move) > level) level = levelOf(move);
            return level;
        }
        default:
            return 3;
    }
}

/**
 * The map: for each page (any `[from, to)` stretches of counts), the most that happens in it.
 * A move counts wherever it runs. What is held counts where it changes: a held description
 * counts on the page it starts on (but for the show's first, where everyone only holds their
 * default), and a held ripple or many parts on every page it runs through. A page where the row
 * goes on holding what it held is level 0.
 */
export function mapLevels(
    row: Pick<RowConsolidation, "held" | "moves">,
    pages: readonly { readonly from: number; readonly to: number }[],
): MapLevel[] {
    return pages.map(({ from, to }) => {
        let level: MapLevel = 0;
        for (const d of descriptionsIn(row.moves, from, to)) {
            const own = levelOf(d);
            if (own > level) level = own;
        }
        for (const d of descriptionsIn(row.held, from, to)) {
            const starts = d.from >= from && d.from < to;
            const quietStart =
                d.from === 0 && d.kind === "all" && d.group.what.isDefault;
            const own = levelOf(d);
            if ((own === 3 || (starts && !quietStart)) && own > level)
                level = own;
        }
        return level;
    });
}
