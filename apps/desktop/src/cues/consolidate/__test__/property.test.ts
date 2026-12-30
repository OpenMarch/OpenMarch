// @vitest-environment node
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
    DEFAULT_KEY,
    consolidateRow,
    createConsolidator,
    descriptionsIn,
    exactMoves,
    expandRow,
    mapLevels,
    type ConsolidateOptions,
    type Description,
    type HeldSpan,
    type KindHistory,
    type Move,
    type PersonHistory,
    type RowInput,
} from "../index";
import { plain, roster, what } from "./fixtures";

/**
 * Random shows, made the way shows are written: a handful of gestures, each one thing given to
 * some people, either all at once or passed along (a ripple when it is one move, a canon when it
 * is a phrase), perhaps repeated. Few people, few values and a short show, so that gestures
 * collide, overlap and half-match all the time: the cases the rules have to fall through on.
 */
const COUNTS = 48;
const PAGE = 8;
const SECTIONS = [
    ["Flute", "F", 4],
    ["Trumpet", "T", 5],
    ["Color Guard", "G", 6],
] as const;
const PEOPLE = 15;
const ROSTER = roster(SECTIONS, [
    { id: 1, name: "Rifles", ids: [12, 13, 14, 15] },
    { id: 2, name: "Soloists", ids: [1, 5, 10] },
]);
const ROWS: readonly RowInput[] = [
    { key: "band", people: Array.from({ length: PEOPLE }, (_, i) => i + 1) },
    { key: "flutes", people: [1, 2, 3, 4] },
    { key: "trumpets", people: [5, 6, 7, 8, 9] },
    { key: "guard", people: [10, 11, 12, 13, 14, 15] },
    { key: "rifles", people: [12, 13, 14, 15] },
    { key: "soloists", people: [1, 5, 10] },
];
const PAGES = Array.from({ length: COUNTS / PAGE }, (_, i) => ({
    from: i * PAGE,
    to: (i + 1) * PAGE,
}));

interface Gesture {
    readonly layer: "held" | "moves";
    readonly at: number;
    /** What is held, or what the move is */
    readonly key: string;
    readonly move: string;
    readonly lead: number;
    /** Who takes it, in the order it is passed along */
    readonly who: readonly number[];
    /** Counts from one person's start to the next: 0 is everyone at once */
    readonly stagger: number;
    /** Moves: the phrase, as lengths with a rest after each, and how often it comes */
    readonly phrase: readonly (readonly [length: number, rest: number])[];
    readonly times: number;
    readonly gap: number;
}

const whoOf = fc.oneof(
    fc.constantFrom(...ROWS.map((row) => row.people)),
    fc.subarray(ROWS[0]!.people as number[], { minLength: 1 }),
    fc.shuffledSubarray(ROWS[3]!.people as number[], { minLength: 2 }),
);

const gesture: fc.Arbitrary<Gesture> = fc.record({
    layer: fc.constantFrom("held", "moves"),
    at: fc.integer({ min: 0, max: COUNTS - 1 }),
    key: fc.constantFrom("a", "a", "b", "b", "c", "d", DEFAULT_KEY),
    move: fc.constantFrom("a", "a", "b", "c"),
    lead: fc.constantFrom(0, 0, 0, 2),
    who: whoOf,
    stagger: fc.constantFrom(0, 0, 0, 1, 2, 3),
    phrase: fc.array(
        fc.tuple(
            fc.integer({ min: 1, max: 3 }),
            fc.integer({ min: 0, max: 2 }),
        ),
        { minLength: 1, maxLength: 3 },
    ),
    times: fc.constantFrom(1, 1, 2, 4),
    gap: fc.integer({ min: 0, max: 3 }),
});

/**
 * The histories the gestures make. Each cue is its own id; a later gesture wins where two
 * disagree, the way a later cue does: a held change on a count replaces one already there, a
 * move gives way to one already standing where it would go.
 */
function historyOf(gestures: readonly Gesture[]): KindHistory {
    const changes = new Map<number, Map<number, [string, number, number]>>();
    const moves = new Map<number, Move[]>();
    for (let id = 1; id <= PEOPLE; id++) {
        changes.set(id, new Map());
        moves.set(id, []);
    }
    let cue = 0;
    gestures.forEach((g) => {
        g.who.forEach((id, place) => {
            const start = g.at + place * g.stagger;
            if (g.layer === "held") {
                // Passed along, each start is a cue of its own; together, one cue for all
                const cueId = 1000 + cue * 20 + (g.stagger ? place : 0);
                if (start < COUNTS)
                    changes.get(id)!.set(start, [g.key, g.lead, cueId]);
                return;
            }
            let from = start;
            let step = 0;
            for (let time = 0; time < g.times; time++) {
                for (const [length, rest] of g.phrase) {
                    const to = from + length;
                    const own = moves.get(id)!;
                    if (
                        to <= COUNTS &&
                        !own.some((m) => m.from < to && from < m.to)
                    )
                        own.push({
                            from,
                            to,
                            what: what(g.move),
                            lead: g.lead,
                            cueId:
                                5000 +
                                cue * 400 +
                                (g.stagger ? place * 20 : 0) +
                                step,
                        });
                    from = to + rest;
                    step++;
                }
                from += g.gap;
            }
        });
        cue++;
    });
    const history = new Map<number, PersonHistory>();
    for (let id = 1; id <= PEOPLE; id++) {
        const held: HeldSpan[] = [
            {
                from: 0,
                to: COUNTS,
                what: what(DEFAULT_KEY),
                lead: 0,
                cueIds: [],
            },
        ];
        for (const [at, [key, lead, cueId]] of [...changes.get(id)!].sort(
            (a, b) => a[0] - b[0],
        )) {
            const last = held[held.length - 1]!;
            if (last.what.key === key) {
                // A cue for what is already held: listed on the span, cutting nothing
                held[held.length - 1] = {
                    ...last,
                    cueIds: [...last.cueIds, cueId],
                };
                continue;
            }
            if (last.from === at) held.pop();
            else held[held.length - 1] = { ...last, to: at };
            held.push({
                from: at,
                to: COUNTS,
                what: what(key),
                lead,
                cueIds: [cueId],
            });
        }
        history.set(id, {
            held,
            moves: moves.get(id)!.sort((a, b) => a.from - b.from),
        });
    }
    return history;
}

const options: fc.Arbitrary<ConsolidateOptions> = fc.record({
    rules: fc.record({
        allBut: fc.boolean(),
        ripple: fc.boolean(),
        canon: fc.boolean(),
        repeat: fc.boolean(),
        parts: fc.boolean(),
    }),
    maxRest: fc.constantFrom(8, 8, 2),
    maxSpan: fc.constantFrom(64, 64, 12),
    maxStep: fc.constantFrom(16, 16, 2),
});

const shows = fc.tuple(
    fc.array(gesture, { minLength: 0, maxLength: 9 }),
    fc.oneof(fc.constant<ConsolidateOptions>({}), options),
);

/** `CONSOLIDATE_RUNS=20` runs twenty times as many shows, for a long hunt. */
const runs = (count: number) => ({
    numRuns: count * Number(process.env.CONSOLIDATE_RUNS ?? 1),
});
const RUNS = runs(400);

describe("any show", () => {
    it("comes back from its descriptions exactly, person by person, in both layers", () => {
        fc.assert(
            fc.property(shows, ([gestures, opts]) => {
                const history = historyOf(gestures);
                for (const row of ROWS) {
                    const back = expandRow(
                        consolidateRow(row, history, ROSTER, opts),
                    );
                    expect([...back.keys()]).toEqual(row.people);
                    for (const id of row.people)
                        expect(plain(back.get(id)!)).toEqual(
                            plain(history.get(id)!),
                        );
                }
            }),
            RUNS,
        );
    });

    it("is described in order: what is held covers the show, and moves never overlap", () => {
        fc.assert(
            fc.property(shows, ([gestures, opts]) => {
                const history = historyOf(gestures);
                for (const row of ROWS) {
                    const { held, moves } = consolidateRow(
                        row,
                        history,
                        ROSTER,
                        opts,
                    );
                    expect(held[0]!.from).toBe(0);
                    expect(held[held.length - 1]!.to).toBe(COUNTS);
                    for (let i = 1; i < held.length; i++)
                        expect(held[i]!.from).toBe(held[i - 1]!.to);
                    for (const d of moves) expect(d.to).toBeGreaterThan(d.from);
                    for (let i = 1; i < moves.length; i++)
                        expect(moves[i]!.from).toBeGreaterThanOrEqual(
                            moves[i - 1]!.to,
                        );
                }
            }),
            RUNS,
        );
    });

    it("lists, for one person, exactly that person's own moves and changes", () => {
        fc.assert(
            fc.property(shows, ([gestures, opts]) => {
                const history = historyOf(gestures);
                for (const row of ROWS) {
                    const made = consolidateRow(row, history, ROSTER, opts);
                    for (const id of row.people) {
                        const own = history.get(id)!;
                        const lines = exactMoves(made, [id]);
                        expect(
                            lines
                                .filter((line) => line.layer === "moves")
                                .map((line) => [
                                    line.from,
                                    line.to,
                                    line.what!.key,
                                    line.lead,
                                    ...line.cueIds,
                                ]),
                        ).toEqual(plain(own).moves);
                        expect(
                            lines
                                .filter((line) => line.layer === "held")
                                .map((line) => [
                                    line.from,
                                    line.to,
                                    line.what!.key,
                                    line.lead,
                                    ...line.cueIds,
                                ]),
                        ).toEqual(
                            // A line's cues are in order of id
                            own.held.map((s) => [
                                s.from,
                                s.to,
                                s.what.key,
                                s.lead,
                                ...[...s.cueIds].sort((x, y) => x - y),
                            ]),
                        );
                        // Who does each with them is who really does
                        for (const line of lines) {
                            const same = row.people.filter((other) =>
                                line.layer === "moves"
                                    ? history
                                          .get(other)!
                                          .moves.some(
                                              (m) =>
                                                  m.from === line.from &&
                                                  m.to === line.to &&
                                                  m.lead === line.lead &&
                                                  m.what.key === line.what!.key,
                                          )
                                    : history
                                          .get(other)!
                                          .held.some(
                                              (s) =>
                                                  s.from === line.from &&
                                                  s.lead === line.lead &&
                                                  s.what.key === line.what!.key,
                                          ),
                            );
                            const others = same.filter((other) => other !== id);
                            expect(line.with).toEqual(
                                others.length === 0
                                    ? { kind: "alone" }
                                    : same.length === row.people.length
                                      ? { kind: "everyone" }
                                      : {
                                            kind: "others",
                                            count: others.length,
                                            ids: others,
                                        },
                            );
                        }
                    }
                }
            }),
            runs(150),
        );
    });

    it("gives rows, the map and the list from the same descriptions", () => {
        fc.assert(
            fc.property(
                shows,
                fc.integer({ min: 0, max: COUNTS }),
                fc.integer({ min: 0, max: COUNTS }),
                ([gestures, opts], a, b) => {
                    const history = historyOf(gestures);
                    const [from, to] = a < b ? [a, b] : [b, a + 1];
                    for (const row of ROWS) {
                        const made = consolidateRow(row, history, ROSTER, opts);
                        // A stretch of the row is the descriptions that touch it
                        const touching = <D extends Description>(
                            layer: readonly D[],
                        ) => layer.filter((d) => d.from < to && d.to > from);
                        expect(descriptionsIn(made.held, from, to)).toEqual(
                            touching(made.held),
                        );
                        expect(descriptionsIn(made.moves, from, to)).toEqual(
                            touching(made.moves),
                        );
                        // The map shows something wherever anyone moves or changes
                        const levels = mapLevels(made, PAGES);
                        PAGES.forEach((page, i) => {
                            const busy = row.people.some((id) => {
                                const own = history.get(id)!;
                                return (
                                    own.moves.some(
                                        (m) =>
                                            m.from < page.to &&
                                            m.to > page.from,
                                    ) ||
                                    own.held.some(
                                        (s) =>
                                            s.from > 0 &&
                                            s.from >= page.from &&
                                            s.from < page.to,
                                    )
                                );
                            });
                            if (busy) expect(levels[i]).toBeGreaterThan(0);
                        });
                        // Every cue of the row's people is on some line of the row's list
                        const listed = new Set(
                            exactMoves(made).flatMap((line) => line.cueIds),
                        );
                        for (const id of row.people) {
                            const own = history.get(id)!;
                            for (const m of own.moves)
                                expect(listed.has(m.cueId)).toBe(true);
                            for (const s of own.held)
                                for (const cue of s.cueIds)
                                    expect(listed.has(cue)).toBe(true);
                        }
                    }
                },
            ),
            runs(200),
        );
    });

    it("is described the same whether rows are worked out alone or together, sharing work", () => {
        fc.assert(
            fc.property(shows, shows, ([gestures, opts], [later]) => {
                const consolidator = createConsolidator();
                // Twice, so the second call reuses what the first kept
                for (const made of [gestures, [...gestures, ...later]]) {
                    const history = historyOf(made);
                    const together = consolidator.rows(
                        ROWS,
                        history,
                        ROSTER,
                        opts,
                    );
                    ROWS.forEach((row, i) => {
                        const alone = consolidateRow(
                            row,
                            history,
                            ROSTER,
                            opts,
                        );
                        expect(together[i]!.held).toEqual(alone.held);
                        expect(together[i]!.moves).toEqual(alone.moves);
                    });
                }
            }),
            runs(150),
        );
    });

    it("is described the same every time", () => {
        fc.assert(
            fc.property(shows, ([gestures, opts]) => {
                const history = historyOf(gestures);
                const again = historyOf(gestures);
                for (const row of ROWS) {
                    const one = consolidateRow(row, history, ROSTER, opts);
                    const two = consolidateRow(row, again, ROSTER, opts);
                    expect(two.held).toEqual(one.held);
                    expect(two.moves).toEqual(one.moves);
                }
            }),
            runs(100),
        );
    });
});
