/**
 * The cue tabs' typed box: "back 4", "rifle", "side 1 8", "90° 4", "hide", "down 4", "toss 4". A
 * name, then how many counts: the turn's length for a facing, how long it lasts for equipment,
 * the counts a position or posture changes over, or the counts a toss or spin takes. Any kind
 * can be typed from any tab; where a name fits more than one, the open tab's wins. Pure, with
 * the names passed in.
 *
 * Two things only a toss or spin does (docs/timeline/ui.md, UI-37, UI-38):
 *
 * - "x4" (or "×4") after it repeats it: "drop 2 x4" is four 2-count drop spins back to back.
 * - Its word is every group's that has one. "toss" with flags and rifles selected chooses the
 *   flags' toss and the rifles' (`also`), where any other shared word ("set", "port") chooses the
 *   first group's in the tab's order.
 */
import { cueLibraryValue } from "@openmarch/core";
import type { CueChoice, CueKind } from "./cueChoice";
import { transitionForTurn } from "./cueEdges";
import { isMomentaryValue, transitionForLead } from "./libraryCues";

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
      }
    /** `noRepeat`: "x4" after something with no length of its own to repeat */
    | { readonly error: "unknown" | "noCounts" | "noRepeat" };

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

/** Whether a choice is a toss or a spin: the one sort with a length of its own */
const isMomentaryChoice = (choice: CueChoice): boolean =>
    (choice.kind === "position" || choice.kind === "posture") &&
    isMomentaryValue(cueLibraryValue(choice.value));

/** The best match for a name: exact, then a word starting with it; the open tab's kind first */
function matchWord(
    name: string,
    words: readonly CueWord[],
    tab: CueKind,
): CueWord | null {
    if (name === "") return null;
    let best: { word: CueWord; score: number } | null = null;
    for (const word of words) {
        const text = normal(word.text);
        const fit =
            text === name
                ? 4
                : text.startsWith(name)
                  ? 2
                  : text.split(" ").some((part) => part.startsWith(name))
                    ? 0
                    : null;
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

/** `choice` over `counts`; null when that kind takes no counts */
function withCounts(choice: CueChoice, counts: number): CueChoice | null {
    switch (choice.kind) {
        case "equipment":
            return { ...choice, length: counts === 0 ? null : counts };
        case "facing":
            return { ...choice, transition: transitionForTurn(counts) };
        case "visible":
            return null;
        case "position":
        case "posture":
            // A toss or spin for that many counts; a lasting value over that many (UI-36)
            return isMomentaryValue(cueLibraryValue(choice.value))
                ? { ...choice, length: Math.max(1, counts) }
                : { ...choice, transition: transitionForLead(counts) };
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

/** What `text` chooses, or why nothing; null while it's empty */
export function parseCueText(
    text: string,
    words: readonly CueWord[],
    tab: CueKind,
): ParsedCueText | null {
    const all = normal(text);
    if (all === "") return null;
    const repeat = REPEAT.exec(all);
    const typed = (repeat ? repeat[1]! : all).replace(/ ?(counts?|cts?)$/, "");
    if (typed === "") return null;
    const read = readEntry(typed, words, tab);
    if ("error" in read) return read;
    // Only something with a length of its own repeats: a lasting value holds until the next cue
    if (repeat && !isMomentaryChoice(read.choice)) return { error: "noRepeat" };
    return {
        choice: read.choice,
        word: read.matched ? saidOf(read.matched) : null,
        counts: read.counts,
        also: sharedBy(read.matched, read.counts, words),
        times: repeat
            ? Math.min(Math.max(1, Number(repeat[2])), MAX_REPEAT)
            : 1,
    };
}
