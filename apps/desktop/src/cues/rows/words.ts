/**
 * The one place a consolidated row's descriptions become words (docs/timeline/ui.md, UI-39): a
 * block's label, its tooltip and accessible name, and a line of the exact-moves list all read
 * from here, so they can't say different things about the same cue.
 *
 * Pure: the description, what names a value, and a translate function go in; text comes out.
 * A ripple is only said to run "down the line" or "every N counts" where the description's own
 * flags say so (`inRowOrder`, `even`).
 */
import type {
    Description,
    ExactLine,
    HeldGroup,
    MoveDescription,
    MoveGroup,
    What,
    Who,
} from "../consolidate";

export type Translate = (
    key: string,
    params?: Record<string, string | number>,
) => string;

export interface RowWords {
    readonly t: Translate;
    /** A value's name ("Toss"); the home value's too */
    readonly value: (what: What) => string;
    /** A family's name on screen ("Brass") */
    readonly family: (name: string) => string;
    /** "a, b and c" in the app's language */
    readonly list: (items: readonly string[]) => string;
    /** "a, b, c" in the app's language: drill numbers */
    readonly series: (items: readonly string[]) => string;
    /**
     * Whether a move of this value is something held for its counts that people then go back
     * from ("Horns down" for two counts), which is said so (UI-41); not a toss or a spin, which
     * is over when it ends. Left out: no move says so.
     */
    readonly back?: (what: What) => boolean;
    /**
     * A value done several times over, in its own words, the fullest first ("2 tosses · 4
     * rotations each", "2 tosses": UI-43). Null or left out for a value with no words of its
     * own, which is said as "Spin · 4 times".
     */
    readonly several?: (what: What, times: number) => readonly string[] | null;
}

/**
 * Who, said naturally: "everyone", "Trumpet and Mellophone", a saved group's name, "all but F3,
 * F9", "Odds", "F1–14, F20", "12 performers". `section` is the row's own section when it is one
 * section's row, which the odds and evens then needn't name.
 */
export function whoText(who: Who, words: RowWords, section?: string): string {
    const { t } = words;
    switch (who.kind) {
        case "everyone":
            return t("cues.rows.who.everyone");
        case "sections":
            return words.list([
                ...who.families.map(words.family),
                ...who.sections,
            ]);
        case "tag":
            return who.name;
        case "allBut": {
            const except = whoText(who.except, words, section);
            return who.of.kind === "everyone"
                ? t("cues.rows.who.allBut", { who: except })
                : t("cues.rows.who.allButOf", {
                      of: whoText(who.of, words, section),
                      who: except,
                  });
        }
        case "alternate":
            if (who.section === section)
                return t(
                    who.parity === "odd"
                        ? "cues.rows.who.odds"
                        : "cues.rows.who.evens",
                );
            return t(
                who.parity === "odd"
                    ? "cues.rows.who.oddsOf"
                    : "cues.rows.who.evensOf",
                { section: who.section },
            );
        case "ranges":
            return words.series(
                who.ranges.map((r) =>
                    r.from === r.to
                        ? `${r.prefix}${r.from}`
                        : `${r.prefix}${r.from}–${r.to}`,
                ),
            );
        case "count":
            return t("cues.label.performers", { count: who.count });
    }
}

/** A description in words */
export interface Described {
    /**
     * What a block may say, the fullest first: the first that fits whole is drawn, and none when
     * none does
     */
    readonly labels: readonly string[];
    /** What happens and how, for a tooltip, an accessible name and the list */
    readonly text: string;
}

const unique = (items: readonly string[]) => [...new Set(items)];

/**
 * A held value by name, the home value too ("Horns up"): a cue that sends people back to it is
 * read as the value that was picked, never as "back to" something (UI-41). People whose home
 * values differ (each to their own instrument) have no one name for it: `words.value` then says
 * "Their own instrument", or "Their own".
 */
const heldName = (what: What, words: RowWords) => words.value(what);

/**
 * A move in full: a toss or a spin by its name; anything else, which is held for the move's
 * counts and then gives way to what was there (UI-41), as that ("Horns down, then back").
 */
const moveName = (what: What, words: RowWords) => {
    const name = words.value(what);
    return words.back?.(what)
        ? words.t("cues.rows.thenBack", { what: name })
        : name;
};

/** "a; b; c": things that happen side by side */
const sideBySide = (items: readonly string[], words: RowWords) =>
    items.reduce((all, item) =>
        words.t("cues.rows.both", { first: all, second: item }),
    );

/**
 * What a block of some of a row's people may say, the fullest first: who and what; then what
 * alone with how many they are ("Spin · 8"), which says more than a bare run of drill numbers
 * where only one of the two fits (UI-43); then what; and who only where nothing else fits.
 */
const namedFirst = (
    who: string,
    what: string,
    people: number,
    words: RowWords,
): string[] =>
    unique([
        words.t("cues.rows.label.whoWhat", { who, what }),
        words.t("cues.rows.label.whatCount", { what, count: people }),
        what,
        who,
    ]);

/**
 * The one value a move description is of, and whose it is when it is some of the row's: what a
 * repeat of it can be said of in words ("2 tosses"). Null for anything with more to it.
 */
function soleMove(
    d: MoveDescription,
    words: RowWords,
    section?: string,
): { readonly what: What; readonly who: string | null } | null {
    if (d.kind === "all") return { what: d.move.what, who: null };
    if (d.kind !== "groups" || d.groups.length !== 1) return null;
    const group = d.groups[0]!;
    const keys = new Set(group.moves.map((move) => move.what.key));
    return keys.size === 1
        ? {
              what: group.moves[0]!.what,
              who: whoText(group.who, words, section),
          }
        : null;
}

/** One group of a row: who, and what they hold or do */
export function groupWords(
    group: HeldGroup | MoveGroup,
    words: RowWords,
    section?: string,
): Described {
    const who = whoText(group.who, words, section);
    const what =
        "moves" in group
            ? words.list(
                  unique(group.moves.map((move) => words.value(move.what))),
              )
            : heldName(group.joined ?? group.what, words);
    const text = words.t("cues.rows.whoWhat", { who, what });
    return {
        labels: namedFirst(who, what, group.people.length, words),
        // What a group holds only for its counts says that they go back (UI-41)
        text:
            "moves" in group &&
            group.moves.every((move) => words.back?.(move.what))
                ? words.t("cues.rows.thenBack", { what: text })
                : text,
    };
}

/** How a ripple or a phrase ripple runs, in the words its own flags allow */
function passed(
    base: "ripple" | "canon",
    d: {
        readonly even: boolean;
        readonly inRowOrder: "ascending" | "descending" | null;
    },
    every: number,
    what: string,
    words: RowWords,
): string {
    const order =
        d.inRowOrder === "ascending"
            ? "down"
            : d.inRowOrder === "descending"
              ? "up"
              : "any";
    const even = d.even && every > 0 ? "every" : "plain";
    return words.t(PASSED[base][order][even], { what, count: every });
}

/** Each way a ripple can be said, by what is known of it */
const PASSED = {
    ripple: {
        any: { plain: "cues.rows.ripple", every: "cues.rows.rippleEvery" },
        down: {
            plain: "cues.rows.rippleDown",
            every: "cues.rows.rippleDownEvery",
        },
        up: { plain: "cues.rows.rippleUp", every: "cues.rows.rippleUpEvery" },
    },
    canon: {
        any: { plain: "cues.rows.canon", every: "cues.rows.canonEvery" },
        down: {
            plain: "cues.rows.canonDown",
            every: "cues.rows.canonDownEvery",
        },
        up: { plain: "cues.rows.canonUp", every: "cues.rows.canonUpEvery" },
    },
} as const;

const spacing = (starts: readonly number[]) =>
    starts.length > 1 ? starts[1]! - starts[0]! : 0;

/**
 * A description in words. `section` is the row's own section when it is one section's row
 * (`whoText`).
 */
export function describe(
    d: Description,
    words: RowWords,
    section?: string,
): Described {
    const { t } = words;
    // Whose it is comes first, as a group's does ("Snare: Sticks in, passed down the line");
    // "all but" is said after, as it is of a block ("Toss ripple, all but G3")
    const withWho = (text: string, who: Who) =>
        who.kind === "everyone"
            ? text
            : t(
                  who.kind === "allBut"
                      ? "cues.rows.whatWho"
                      : "cues.rows.whoWhat",
                  { what: text, who: whoText(who, words, section) },
              );
    if (d.layer === "held") {
        switch (d.kind) {
            case "all": {
                const what = heldName(d.group.joined ?? d.group.what, words);
                return { labels: [what], text: what };
            }
            case "allBut": {
                // Most of them on the home value: what matters is the few who aren't
                if (d.group.what.isDefault && !d.except.what.isDefault) {
                    const few = groupWords(d.except, words, section);
                    // The block is the whole row's: the value alone would read as everyone's
                    const alone = heldName(
                        d.except.joined ?? d.except.what,
                        words,
                    );
                    return {
                        ...few,
                        labels: few.labels.filter((label) => label !== alone),
                    };
                }
                const what = heldName(d.group.joined ?? d.group.what, words);
                const who = whoText(d.group.who, words, section);
                const other = words.value(d.except.what);
                return {
                    labels: [
                        t("cues.rows.label.whatWhoOther", { what, who, other }),
                        t("cues.rows.label.whatWho", { what, who }),
                        // Short, and still true: how many it isn't
                        t("cues.rows.label.whatBut", {
                            what,
                            count: d.except.people.length,
                        }),
                        what,
                    ],
                    text: t("cues.rows.whatWhoOther", { what, who, other }),
                };
            }
            case "groups": {
                const groups = d.groups.map((group) =>
                    groupWords(group, words, section),
                );
                return {
                    labels: [],
                    text: sideBySide(
                        groups.map((group) => group.text),
                        words,
                    ),
                };
            }
            case "ripple": {
                const what = words.value(d.target);
                return {
                    labels: [
                        t("cues.rows.label.ripple", { what }),
                        t("cues.rows.label.rippleShort"),
                    ],
                    text: withWho(
                        passed(
                            "ripple",
                            d,
                            spacing([
                                ...d.steps.map((step) => step.at),
                                d.closing.at,
                            ]),
                            what,
                            words,
                        ),
                        d.who,
                    ),
                };
            }
            case "many":
                return manyWords(d.parts, words);
        }
    }
    switch (d.kind) {
        case "all": {
            const what = words.value(d.move.what);
            const full = moveName(d.move.what, words);
            return { labels: unique([full, what]), text: full };
        }
        case "allBut": {
            const what = words.value(d.move.what);
            const who = whoText(d.who, words, section);
            return {
                labels: [
                    t("cues.rows.label.whatWho", { what, who }),
                    t("cues.rows.label.whatBut", {
                        what,
                        count: d.except.length,
                    }),
                    what,
                ],
                // "Horns down, all but T3, then back": going back said last, of all of it
                text: words.back?.(d.move.what)
                    ? t("cues.rows.thenBack", {
                          what: t("cues.rows.whatWho", { what, who }),
                      })
                    : t("cues.rows.whatWho", { what, who }),
            };
        }
        case "groups": {
            const groups = d.groups.map((group) =>
                groupWords(group, words, section),
            );
            return {
                // One group is one block, which says who
                labels: groups.length === 1 ? groups[0]!.labels : [],
                text: sideBySide(
                    groups.map((group) => group.text),
                    words,
                ),
            };
        }
        case "ripple": {
            const what = words.value(d.what);
            return {
                labels: [
                    t("cues.rows.label.ripple", { what }),
                    t("cues.rows.label.rippleShort"),
                ],
                text: withWho(
                    passed(
                        "ripple",
                        d,
                        spacing(d.steps.map((step) => step.at)),
                        what,
                        words,
                    ),
                    d.who,
                ),
            };
        }
        case "canon": {
            const moves = words.list(
                unique(d.phrase.map((step) => words.value(step.what))),
            );
            return {
                labels: [
                    t("cues.rows.label.canon"),
                    t("cues.rows.label.rippleShort"),
                ],
                text: withWho(
                    passed(
                        "canon",
                        d,
                        spacing(d.voices.map((voice) => voice.at)),
                        moves,
                        words,
                    ),
                    d.who,
                ),
            };
        }
        case "repeat": {
            const each = describe(d.each[0]!, words, section);
            const times = d.times;
            const shortest = [
                t("cues.rows.label.timesOnly", { times }),
                t("cues.rows.label.times", { times }),
            ];
            // One value, again and again: said in words, never as "Toss 4× ×2" (UI-43)
            const sole = soleMove(d.each[0]!, words, section);
            if (sole) {
                const own = words.several?.(sole.what, times) ?? null;
                const names = own ?? [
                    t("cues.rows.label.repeat", {
                        what: words.value(sole.what),
                        times,
                    }),
                ];
                const { who } = sole;
                const all = t(
                    own ? "cues.rows.repeatOwn" : "cues.rows.repeat",
                    {
                        what: own ? names[0]! : words.value(sole.what),
                        times,
                        count: d.period,
                    },
                );
                return {
                    labels: unique([
                        ...names.flatMap((what) =>
                            who === null
                                ? [what]
                                : [
                                      t("cues.rows.label.whoWhat", {
                                          who,
                                          what,
                                      }),
                                      what,
                                  ],
                        ),
                        ...shortest,
                    ]),
                    text:
                        who === null
                            ? all
                            : t("cues.rows.whoWhat", { who, what: all }),
                };
            }
            return {
                labels: unique([
                    ...each.labels.map((what) =>
                        t("cues.rows.label.repeat", { what, times }),
                    ),
                    ...shortest,
                ]),
                text: t("cues.rows.repeat", {
                    what: each.text,
                    times,
                    count: d.period,
                }),
            };
        }
        case "parts": {
            const parts = d.parts.map((part) => {
                const who = whoText(part.who, words, section);
                return t("cues.rows.whoWhat", {
                    who,
                    what: sideBySide(
                        unique(
                            part.moves.map(
                                (move) => describe(move, words, section).text,
                            ),
                        ),
                        words,
                    ),
                });
            });
            return {
                labels:
                    d.parts.length > MAX_PART_BANDS
                        ? [
                              t("cues.rows.label.parts", {
                                  count: d.parts.length,
                              }),
                          ]
                        : [],
                text: sideBySide(parts, words),
            };
        }
        case "many":
            return manyWords(d.parts, words);
    }
}

/** The most parts, or groups, a block stacks as bands; more are one striped block */
export const MAX_PART_BANDS = 3;

function manyWords(count: number, words: RowWords): Described {
    const many = words.t("cues.rows.label.many", { count });
    return {
        labels: [
            many,
            words.t("cues.rows.label.parts", { count }),
            String(count),
        ],
        text: many,
    };
}

/** One of a row's natural parts, as its band says it: who, and what they do first */
export function partWords(
    part: {
        readonly who: Who;
        readonly people: readonly number[];
        readonly moves: readonly MoveDescription[];
    },
    words: RowWords,
    section?: string,
): Described {
    const who = whoText(part.who, words, section);
    const first = part.moves[0]
        ? describe(part.moves[0], words, section)
        : null;
    const what = first?.labels[0] ?? first?.text ?? "";
    return {
        labels: what ? namedFirst(who, what, part.people.length, words) : [who],
        text: words.t("cues.rows.whoWhat", {
            who,
            what: sideBySide(
                unique(
                    part.moves.map(
                        (move) => describe(move, words, section).text,
                    ),
                ),
                words,
            ),
        }),
    };
}

/**
 * A block's tooltip and accessible name: who, what, how and where ("Flags 28: Toss, passed down
 * the line every 2 counts. Page 12, counts 1–16").
 */
export function blockSentence(
    row: string,
    what: string,
    where: string,
    words: RowWords,
): string {
    return words.t("cues.rows.sentence", { row, what, where });
}

/** A line of the exact-moves list: the move in words, and who does it */
export function lineWords(
    line: ExactLine,
    words: RowWords,
    section?: string,
): { readonly move: string; readonly who: string } {
    const { t } = words;
    let move: string;
    switch (line.kind) {
        case "ripple":
            move = t("cues.rows.label.ripple", {
                what: line.what ? words.value(line.what) : "",
            });
            break;
        case "canon":
            move = t("cues.rows.label.canon");
            break;
        case "many":
            move = t("cues.rows.label.many", { count: line.parts ?? 0 });
            break;
        case "change":
            move = line.what ? heldName(line.what, words) : "";
            break;
        case "move":
            move = line.what ? moveName(line.what, words) : "";
            break;
    }
    if (line.times !== undefined && line.times > 1)
        move =
            (line.kind === "move" && line.what
                ? words.several?.(line.what, line.times)?.[0]
                : null) ??
            t("cues.rows.label.repeat", { what: move, times: line.times });
    let who: string;
    if (line.with)
        who =
            line.with.kind === "everyone"
                ? t("cues.rows.list.withEveryone")
                : line.with.kind === "alone"
                  ? t("cues.rows.list.alone")
                  : t("cues.rows.list.withOthers", { count: line.with.count });
    else if (line.who.kind === "everyone" && line.within)
        who = whoText(line.within, words, section);
    else if (line.allOfThem || line.who.kind === "everyone")
        who = t("cues.rows.list.all", { count: line.people.length });
    else who = whoText(line.who, words, section);
    return { move, who };
}
