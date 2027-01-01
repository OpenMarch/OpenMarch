/**
 * What can be typed to add a cue (docs/timeline/ui.md, UI-40): "back 4", "rifle", "side 1 8",
 * "90° 4", "hide", "down 4", "toss 6". A name, then how many counts: the turn's length for a
 * facing, how long it lasts for equipment, the counts a position or posture changes over, or
 * the counts a toss or spin takes. Any kind can be typed from any tab; where a name fits more
 * than one, the open tab's wins. Pure, with the names passed in.
 *
 * Three things only a toss or spin does:
 *
 * - **Rotations** (a toss only): a number with "x" on its end. "toss 6" is a 6-count toss, which
 *   turns once a count, so it is a 6×; "toss 6x 8" and "6x toss 8" are 6× over 8 counts; "toss
 *   6x" is 6×, for the counts it is added over.
 * - **Times**: "x4" (or "×4"), the number after the "x" and a space before it, repeats it:
 *   "drop 2 x4" is four 2-count drop spins back to back. The two read as they are shown: a
 *   block says "Toss 6×", and a repeat "×4".
 * - Its word is every group's that has one. "toss" with flags and rifles chooses the flags'
 *   toss and the rifles' (`also`), where any other shared word ("set", "port") chooses the
 *   first group's in the tab's order.
 */
import { cueLibraryValue } from "@openmarch/core";
import type { CueChoice, CueKind } from "./cueChoice";
import { transitionForTurn } from "./cueEdges";
import {
    isMomentaryValue,
    isTossValue,
    ROTATIONS,
    transitionForLead,
} from "./libraryCues";

/** One thing that can be typed: a name (in the user's language) and what it chooses */
export interface CueWord {
    readonly text: string;
    readonly choice: CueChoice;
    /** What to say back, where `text` is a short form ("toss" is "Rifle single toss") */
    readonly name?: string;
}

/** What a matched word is said back as */
const saidOf = (word: CueWord): string => word.name ?? word.text;

export type ParsedCueText =
    | {
          readonly choice: CueChoice;
          /** The name it matched, to say back; null for an angle */
          readonly word: string | null;
          /** The counts typed, or null */
          readonly counts: number | null;
          /**
           * The same toss or spin for the other groups whose word this is too, in the words'
           * order, with what each is said back as. Empty for everything else
           */
          readonly also: readonly {
              readonly choice: CueChoice;
              readonly word: string;
          }[];
          /** How many times it is written, back to back ("x4"); 1 unless typed */
          readonly times: number;
          /** A toss's rotations, where typed ("6x"); null: one a count */
          readonly rotations: number | null;
      }
    /**
     * `noRepeat`: "x4" after something with no length of its own to repeat. `noRotations`: "6x"
     * with something that isn't a toss
     */
    | {
          readonly error: "unknown" | "noCounts" | "noRepeat" | "noRotations";
      };

const normal = (text: string) =>
    text
        .toLowerCase()
        .replaceAll("−", "-")
        .replace(/[…]/g, "")
        .replace(/\s+/g, " ")
        .trim();

/** Longest turn or length taken, so a slip ("back 4000") isn't written */
const MAX_COUNTS = 999;
/** Most times one entry repeats, so a slip ("toss x400") isn't written */
export const MAX_REPEAT = 64;

/** "x4" or "×4" at the end, after a space: how many times what is before it is written */
const REPEAT = /^(.+) [x×] ?(\d+)$/;

/**
 * "6x" or "6×": a number with the "x" on its end, first or after the name. A toss's rotations.
 * ("x4", the other way round, is how many times: `REPEAT`.)
 */
const ROTATIONS_TYPED = /(?:^| )(\d+)[x×](?= |$)/;
/** Most rotations read, so a slip isn't; each toss then has its own limit */
const MAX_ROTATIONS = 99;

/** Whether a choice is a toss: the one thing with rotations */
export const isTossChoice = (choice: CueChoice): boolean =>
    choice.kind === "position" && isTossValue(cueLibraryValue(choice.value));

/** A toss with its rotations set */
export const withRotations = (
    choice: CueChoice,
    rotations: number,
): CueChoice =>
    choice.kind === "position"
        ? {
              ...choice,
              settings: { ...choice.settings, [ROTATIONS]: rotations },
          }
        : choice;

/** Whether a choice is a toss or a spin: the one sort with a length of its own */
export const isMomentaryChoice = (choice: CueChoice): boolean =>
    (choice.kind === "position" || choice.kind === "posture") &&
    isMomentaryValue(cueLibraryValue(choice.value));

/**
 * How well a typed name fits a word: exactly (4), as its start (2), as the start of one of its
 * parts (0), or not at all (null). Both as typed: this lowers their case and trims them.
 */
export function wordFit(name: string, word: string): number | null {
    const typed = normal(name);
    const text = normal(word);
    if (typed === "") return null;
    return text === typed
        ? 4
        : text.startsWith(typed)
          ? 2
          : text.split(" ").some((part) => part.startsWith(typed))
            ? 0
            : null;
}

/** The best match for a name: exact, then a word starting with it; the open tab's kind first */
function matchWord(
    name: string,
    words: readonly CueWord[],
    tab: CueKind,
): CueWord | null {
    if (name === "") return null;
    let best: { word: CueWord; score: number } | null = null;
    for (const word of words) {
        const fit = wordFit(name, word.text);
        if (fit === null) continue;
        const score = fit + (word.choice.kind === tab ? 1 : 0);
        if (!best || score > best.score) best = { word, score };
    }
    return best?.word ?? null;
}

const ANGLE = /^([+-]?\d+(?:\.\d+)?) ?(°|deg|degrees?)?$/;

/** An angle, when it's written as one, or a bare number typed in the Facing tab */
function angleOf(name: string, tab: CueKind): CueChoice | null {
    const match = ANGLE.exec(name);
    if (!match || (match[2] === undefined && tab !== "facing")) return null;
    return {
        kind: "facing",
        choice: { kind: "angle", degrees: Number(match[1]) },
    };
}

/**
 * `choice` for `counts` (a facing: turning over them). Null when that kind takes no counts: none
 * does now, and the callers still say so if one ever doesn't
 */
export function withCounts(
    choice: CueChoice,
    counts: number,
): CueChoice | null {
    switch (choice.kind) {
        case "equipment":
            return { ...choice, length: counts === 0 ? null : counts };
        case "facing":
            return { ...choice, transition: transitionForTurn(counts) };
        case "visible":
            return { ...choice, length: counts === 0 ? null : counts };
        case "position":
        case "posture":
            // For that many counts, whatever it is (UI-41): a toss or spin takes them, and any
            // other value is held for them and then what was there shows again. No counts is a
            // value that lasts, at once
            return counts === 0 &&
                !isMomentaryValue(cueLibraryValue(choice.value))
                ? { ...choice, transition: transitionForLead(0) }
                : { ...choice, length: Math.max(1, counts) };
    }
}

type Read =
    | {
          readonly choice: CueChoice;
          /** The word it matched; null for an angle */
          readonly matched: CueWord | null;
          readonly counts: number | null;
      }
    | { readonly error: "unknown" | "noCounts" };

/** A name and its counts, without the repeat */
function readEntry(
    typed: string,
    words: readonly CueWord[],
    tab: CueKind,
): Read {
    // The whole text first, so "side 1" is a side and not a one-count turn
    const exact = words.find(
        (w) => normal(w.text) === typed && w.choice.kind === tab,
    );
    const anyExact = exact ?? words.find((w) => normal(w.text) === typed);
    if (anyExact)
        return { choice: anyExact.choice, matched: anyExact, counts: null };
    const split = /^(.+) (\d+)$/.exec(typed);
    if (split) {
        const counts = Math.min(Number(split[2]), MAX_COUNTS);
        const word = matchWord(split[1]!, words, tab);
        const choice = word?.choice ?? angleOf(split[1]!, tab);
        if (choice) {
            const timed = withCounts(choice, counts);
            return timed
                ? { choice: timed, matched: word, counts }
                : { error: "noCounts" };
        }
    }
    const word = matchWord(typed, words, tab);
    const choice = word?.choice ?? angleOf(typed, tab);
    return choice
        ? { choice, matched: word, counts: null }
        : { error: "unknown" };
}

/**
 * The other groups' toss or spin that `matched` is the word for too: every word spelled the same
 * whose choice is another toss or spin, each value once, with the counts typed.
 */
function sharedBy(
    matched: CueWord | null,
    counts: number | null,
    words: readonly CueWord[],
): { choice: CueChoice; word: string }[] {
    if (!matched || !isMomentaryChoice(matched.choice)) return [];
    const text = normal(matched.text);
    const seen = new Set([JSON.stringify(matched.choice)]);
    const also: { choice: CueChoice; word: string }[] = [];
    for (const word of words) {
        const key = JSON.stringify(word.choice);
        if (
            seen.has(key) ||
            normal(word.text) !== text ||
            word.choice.kind !== matched.choice.kind ||
            !isMomentaryChoice(word.choice)
        )
            continue;
        seen.add(key);
        const choice =
            counts === null ? word.choice : withCounts(word.choice, counts);
        if (choice) also.push({ choice, word: saidOf(word) });
    }
    return also;
}

/** What was typed, taken apart, before any name is looked up */
export interface TypedParts {
    /** The name and any counts after it, as typed: "side 1", "toss 8" */
    readonly whole: string;
    /** The name alone, where a number follows it; else all of `whole` */
    readonly name: string;
    /** The number after the name, or null: the counts, unless `whole` is itself a name */
    readonly counts: number | null;
    /** A toss's rotations ("6x"), or null */
    readonly rotations: number | null;
    /** How many times it is written ("x4"), or null */
    readonly times: number | null;
}

/**
 * `text` taken apart: its name, the counts after it, a toss's rotations and how many times. Null
 * while there is no name. A menu's filter box reads it to find the lines it means (UI-40).
 */
export function readCueText(text: string): TypedParts | null {
    const all = normal(text);
    if (all === "") return null;
    const repeat = REPEAT.exec(all);
    const once = repeat ? repeat[1]! : all;
    const turns = ROTATIONS_TYPED.exec(once);
    const whole = (turns ? once.replace(ROTATIONS_TYPED, "") : once)
        .trim()
        .replace(/ ?(counts?|cts?)$/, "");
    if (whole === "") return null;
    const split = /^(.+) (\d+)$/.exec(whole);
    return {
        whole,
        name: split ? split[1]! : whole,
        counts: split ? Math.min(Number(split[2]), MAX_COUNTS) : null,
        rotations: turns
            ? Math.min(Math.max(1, Number(turns[1])), MAX_ROTATIONS)
            : null,
        times: repeat
            ? Math.min(Math.max(1, Number(repeat[2])), MAX_REPEAT)
            : null,
    };
}

/** What `text` chooses, or why nothing; null while it's empty */
export function parseCueText(
    text: string,
    words: readonly CueWord[],
    tab: CueKind,
): ParsedCueText | null {
    const parts = readCueText(text);
    if (!parts) return null;
    const repeat = parts.times !== null;
    const read = readEntry(parts.whole, words, tab);
    if ("error" in read) return read;
    // Only something with a length of its own repeats: a lasting value holds until the next cue
    if (repeat && !isMomentaryChoice(read.choice)) return { error: "noRepeat" };
    // Only a toss has rotations
    if (parts.rotations !== null && !isTossChoice(read.choice))
        return { error: "noRotations" };
    const { rotations } = parts;
    const turned = (choice: CueChoice) =>
        rotations === null ? choice : withRotations(choice, rotations);
    return {
        choice: turned(read.choice),
        word: read.matched ? saidOf(read.matched) : null,
        counts: read.counts,
        also: sharedBy(read.matched, read.counts, words).map((other) => ({
            ...other,
            choice: turned(other.choice),
        })),
        times: parts.times ?? 1,
        rotations,
    };
}
