/**
 * The cue tabs' typed box: "back 4", "rifle", "side 1 8", "90° 4", "hide". A name, then how many
 * counts: the turn's length for a facing, how long it lasts for equipment. Any kind can be typed
 * from any tab; where a name fits more than one, the open tab's wins. Pure, with the names passed in.
 */
import type { CueChoice, CueKind } from "./cueChoice";
import { transitionForTurn } from "./cueEdges";

/** One thing that can be typed: a name (in the user's language) and what it chooses */
export interface CueWord {
    readonly text: string;
    readonly choice: CueChoice;
}

export type ParsedCueText =
    | {
          readonly choice: CueChoice;
          /** The name it matched, to say back; null for an angle */
          readonly word: string | null;
          /** The counts typed, or null */
          readonly counts: number | null;
      }
    | { readonly error: "unknown" | "noCounts" };

const normal = (text: string) =>
    text
        .toLowerCase()
        .replaceAll("−", "-")
        .replace(/[…]/g, "")
        .replace(/\s+/g, " ")
        .trim();

/** Longest turn or length taken, so a slip ("back 4000") isn't written */
const MAX_COUNTS = 999;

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
    }
}

/** What `text` chooses, or why nothing; null while it's empty */
export function parseCueText(
    text: string,
    words: readonly CueWord[],
    tab: CueKind,
): ParsedCueText | null {
    const typed = normal(text).replace(/ ?(counts?|cts?)$/, "");
    if (typed === "") return null;
    // The whole text first, so "side 1" is a side and not a one-count turn
    const exact = words.find(
        (w) => normal(w.text) === typed && w.choice.kind === tab,
    );
    const anyExact = exact ?? words.find((w) => normal(w.text) === typed);
    if (anyExact)
        return { choice: anyExact.choice, word: anyExact.text, counts: null };
    const split = /^(.+) (\d+)$/.exec(typed);
    if (split) {
        const counts = Math.min(Number(split[2]), MAX_COUNTS);
        const word = matchWord(split[1]!, words, tab);
        const choice = word?.choice ?? angleOf(split[1]!, tab);
        if (choice) {
            const timed = withCounts(choice, counts);
            return timed
                ? { choice: timed, word: word?.text ?? null, counts }
                : { error: "noCounts" };
        }
    }
    const word = matchWord(typed, words, tab);
    const choice = word?.choice ?? angleOf(typed, tab);
    return choice
        ? { choice, word: word?.text ?? null, counts: null }
        : { error: "unknown" };
}
