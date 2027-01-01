/**
 * The Animate timeline's consolidated rows: types.
 *
 * A row is about people (a section, a family, a saved group, the whole band, one person). For
 * one kind of cue it draws the shortest true description of what those people do, in two layers:
 *
 * - **held**: what they hold. A lasting value lasts until that person's next lasting cue, so the
 *   layer is cut where anyone in the row changes what they hold and nowhere else.
 * - **moves**: what ends (a toss, a spin, a momentary cue).
 *
 * Every description carries the exact data it was made from, so `expandRow` gives each person's
 * own history back. Nothing here reads the playhead, React, the database or translations: the
 * module returns structured data that the UI words.
 */
import type { Who } from "./who";

/** The key every default (home) value has, whoever's it is: "their own", whatever that is. */
export const DEFAULT_KEY = "default";

/** What is held or done: a cue value with its settings. */
export interface What {
    /**
     * Its identity: the value and its settings, so two tosses of different heights differ.
     * `DEFAULT_KEY` for a kind's default (flag set, horns up, neutral, visible, their own
     * instrument), which is one thing to hold however it differs from person to person.
     */
    readonly key: string;
    /**
     * The value's id. For the default, the person's own default; in a group of people whose
     * defaults differ (each section's own instrument), null.
     */
    readonly value: string | null;
    /** The kind's home value, which the UI draws quietly. */
    readonly isDefault: boolean;
    readonly settings?: Readonly<Record<string, unknown>>;
}

/** One person holding one thing over `[from, to)` counts. */
export interface HeldSpan {
    readonly from: number;
    readonly to: number;
    readonly what: What;
    /**
     * How many counts before `from` the change starts (a transition). It belongs to the change:
     * the person still holds what they held until `from`.
     */
    readonly lead: number;
    /**
     * The cues that set it, in order: the one that made the change, then any later cue that set
     * what they already held (which changes nothing and cuts nothing). None for the default.
     */
    readonly cueIds: readonly number[];
}

/** One thing a person does that ends, over `[from, to)` counts. */
export interface Move {
    readonly from: number;
    readonly to: number;
    readonly what: What;
    /** How many counts before `from` it starts changing (a transition). */
    readonly lead: number;
    readonly cueId: number;
}

/** One person's cues of one kind, as the two layers read them. */
export interface PersonHistory {
    /** Covers the whole show from count 0, in order, neighbors holding different things. */
    readonly held: readonly HeldSpan[];
    /** In order of `from`. */
    readonly moves: readonly Move[];
}

/** Everyone's history of one kind of cue. */
export type KindHistory = ReadonlyMap<number, PersonHistory>;

/**
 * The cue behind each person's part of something done together: one id when they share a cue,
 * else one per person, in the people's order.
 */
export type CueRefs = readonly number[];

// ---------------------------------------------------------------------------------- held layer

/** People who start holding a group's value where its block starts, by one change. */
export interface HeldJoin {
    /** In row order. */
    readonly people: readonly number[];
    readonly lead: number;
    readonly cueIds: readonly number[];
}

/** People in a row holding one thing over a block. */
export interface HeldGroup {
    readonly what: What;
    /** In row order. */
    readonly people: readonly number[];
    readonly who: Who;
    /**
     * Who starts holding it where the block starts, and how. Everyone else in the group held it
     * already.
     */
    readonly joins: readonly HeldJoin[];
    /**
     * What the people who join it were given, when that is one value and `what` cannot say it:
     * a home value reached by a cue ("Horns up") in a group whose homes differ. A change is named
     * by this, as the value that was picked.
     */
    readonly joined?: What;
}

/** A stretch over which nobody in the row changes what they hold. */
export interface HeldBlock {
    readonly from: number;
    readonly to: number;
    /** In the order of each group's first person in the row. */
    readonly groups: readonly HeldGroup[];
}

/** One step of a held ripple: these people change on `at`. */
export interface HeldStep {
    readonly at: number;
    /** In row order. */
    readonly people: readonly number[];
    readonly joins: readonly HeldJoin[];
}

interface HeldBase {
    readonly layer: "held";
    readonly from: number;
    readonly to: number;
    /** Every cue behind a change that lands in it. */
    readonly cueIds: readonly number[];
}

/** Everyone in the row holds the same thing. */
export interface HeldAll extends HeldBase {
    readonly kind: "all";
    readonly group: HeldGroup;
}

/** Everyone but a few holds one thing; the few hold another. Both are named. */
export interface HeldAllBut extends HeldBase {
    readonly kind: "allBut";
    readonly group: HeldGroup;
    readonly except: HeldGroup;
}

/** Two or three groups, each holding its own thing. */
export interface HeldGroups extends HeldBase {
    readonly kind: "groups";
    readonly groups: readonly HeldGroup[];
}

/**
 * People move from one value to another a few at a time, never back. The last of them move on
 * `to`, where the next description starts (`closing`).
 */
export interface HeldRipple extends HeldBase {
    readonly kind: "ripple";
    readonly source: What;
    readonly target: What;
    /** The steps inside `[from, to)`, in order. */
    readonly steps: readonly HeldStep[];
    /**
     * The step that ends it, on `to`. The description that starts there owns that change;
     * it is repeated here so the ripple can be drawn and worded whole.
     */
    readonly closing: {
        readonly at: number;
        readonly people: readonly number[];
    };
    /** Everyone who moves, steps then closing, in row order. */
    readonly people: readonly number[];
    readonly who: Who;
    /** Everyone in the row who changes nothing over it, by what they hold. */
    readonly still: readonly HeldGroup[];
    /** Whether the steps (the closing one too) are evenly spaced. */
    readonly even: boolean;
    /** Whether it runs down the row in order, or up it; null when it does neither. */
    readonly inRowOrder: "ascending" | "descending" | null;
}

/** The last resort: more parts than can be named in the space. Carries its blocks. */
export interface HeldMany extends HeldBase {
    readonly kind: "many";
    /** How many different sequences of held values the row's people have over it. */
    readonly parts: number;
    readonly blocks: readonly HeldBlock[];
}

export type HeldDescription =
    | HeldAll
    | HeldAllBut
    | HeldGroups
    | HeldRipple
    | HeldMany;

// --------------------------------------------------------------------------------- moves layer

/** One move by several people at once. */
export interface MovePart {
    readonly from: number;
    readonly to: number;
    readonly what: What;
    readonly lead: number;
    /** For the people it is listed with, in their order. */
    readonly cues: CueRefs;
}

/** People in a row who do the same moves on the same counts. */
export interface MoveGroup {
    /** In row order. */
    readonly people: readonly number[];
    readonly who: Who;
    /** In order; one, unless a neighbor's move bridges two of theirs. */
    readonly moves: readonly MovePart[];
}

/** One move of a phrase, from where the phrase starts. */
export interface PhraseStep {
    readonly offset: number;
    readonly length: number;
    readonly what: What;
    readonly lead: number;
}

/** The people who start a ripple's move, or a canon's phrase, on `at`. */
export interface MoveVoice {
    readonly at: number;
    /** In row order. */
    readonly people: readonly number[];
    /** Per phrase step (a ripple has one). */
    readonly cues: readonly CueRefs[];
}

/** One person's move, as stored. */
export interface MoveEvent {
    readonly person: number;
    readonly from: number;
    readonly to: number;
    readonly what: What;
    readonly lead: number;
    readonly cueId: number;
}

interface MoveBase {
    readonly layer: "moves";
    /** From the first move's start to the last one's end (lead-ins are not counted). */
    readonly from: number;
    readonly to: number;
    /** Everyone who does any of it, in row order. */
    readonly people: readonly number[];
    readonly who: Who;
    readonly cueIds: readonly number[];
}

/** Everyone in the row does the same move at once. */
export interface MoveAll extends MoveBase {
    readonly kind: "all";
    readonly move: MovePart;
}

/** Everyone but a few does the same move at once; the few do nothing over it. */
export interface MoveAllBut extends MoveBase {
    readonly kind: "allBut";
    readonly move: MovePart;
    /** In row order. */
    readonly except: readonly number[];
    readonly exceptWho: Who;
}

/**
 * One, two or three groups, each with its own moves, while the rest of the row does nothing.
 * One group is "some of the row together".
 */
export interface MoveGroups extends MoveBase {
    readonly kind: "groups";
    readonly groups: readonly MoveGroup[];
}

/** The same move passed down the line: different people, different starts. */
export interface MoveRipple extends MoveBase {
    readonly kind: "ripple";
    readonly what: What;
    readonly length: number;
    readonly lead: number;
    /** In order of `at`; each person is in one. */
    readonly steps: readonly MoveVoice[];
    readonly even: boolean;
    readonly inRowOrder: "ascending" | "descending" | null;
}

/** The same run of moves started on different counts by different people. */
export interface MoveCanon extends MoveBase {
    readonly kind: "canon";
    readonly phrase: readonly PhraseStep[];
    /** In order of `at`; each person is in one. */
    readonly voices: readonly MoveVoice[];
    readonly even: boolean;
    readonly inRowOrder: "ascending" | "descending" | null;
}

/** The same description by the same people, again and again at one spacing. */
export interface MoveRepeat extends MoveBase {
    readonly kind: "repeat";
    readonly times: number;
    /** Counts from one start to the next. */
    readonly period: number;
    /** Each time, in order: alike but for their counts and cues. Never a repeat itself. */
    readonly each: readonly MoveDescription[];
}

/** One of a row's natural parts (a family, a section, a saved group), doing its own thing. */
export interface MovePartRow {
    /** Everyone in the part, in row order: who "all" means in its `moves`. */
    readonly people: readonly number[];
    /** The part, named in the row. */
    readonly who: Who;
    /**
     * What the part does over the description's counts, in order, said as if the part were the
     * row. None of them is itself in parts.
     */
    readonly moves: readonly MoveDescription[];
}

/**
 * The row's natural parts each doing their own thing over the same counts: the flags pass a
 * phrase along while the rifles toss together. Said part by part because that is shorter than
 * saying it of the row as one.
 */
export interface MoveParts extends MoveBase {
    readonly kind: "parts";
    /** The parts with a move in it, in row order. */
    readonly parts: readonly MovePartRow[];
}

/** The last resort: more parts than can be named in the space. Carries its moves. */
export interface MoveMany extends MoveBase {
    readonly kind: "many";
    /** How many different sequences of moves its people have. */
    readonly parts: number;
    readonly events: readonly MoveEvent[];
}

export type MoveDescription =
    | MoveAll
    | MoveAllBut
    | MoveGroups
    | MoveRipple
    | MoveCanon
    | MoveRepeat
    | MoveParts
    | MoveMany;

export type Description = HeldDescription | MoveDescription;

// ------------------------------------------------------------------------------------- options

/**
 * The rules, each of which can be switched off to measure what it earns. A rule that is off
 * falls through to the next weaker one, so every setting is still exact.
 */
export interface ConsolidateRules {
    /** "All but a few". Off: two groups. */
    readonly allBut: boolean;
    /** Ripples in both layers. Off: groups or many parts. */
    readonly ripple: boolean;
    /** Phrase ripples. Off: groups or many parts. */
    readonly canon: boolean;
    /** Repeats in time. Off: one description each time. */
    readonly repeat: boolean;
    /**
     * A row's natural parts each said on their own where that is shorter. Off: the row is only
     * ever said as one.
     */
    readonly parts: boolean;
}

export interface ConsolidateOptions {
    readonly rules?: Partial<ConsolidateRules>;
    /**
     * The longest rest, in counts, between one voice of a ripple or canon ending and the next
     * starting, and between repeats. 8 when omitted.
     */
    readonly maxRest?: number;
    /** The longest a ripple or canon found across neighbors runs, in counts. 64 when omitted. */
    readonly maxSpan?: number;
    /** The most counts between two steps of a held ripple. 16 when omitted. */
    readonly maxStep?: number;
}

export const ALL_RULES: ConsolidateRules = {
    allBut: true,
    ripple: true,
    canon: true,
    repeat: true,
    parts: true,
};

/** The smallest number of steps that reads as a ripple. */
export const MIN_RIPPLE_STEPS = 3;

/**
 * How many of `total` people may sit out of "all but a few": two, or a tenth of them, and never
 * more than a quarter.
 */
export function fewOf(total: number): number {
    return Math.min(Math.max(2, Math.floor(total / 10)), Math.floor(total / 4));
}
