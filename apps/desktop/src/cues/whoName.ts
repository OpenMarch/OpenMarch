/**
 * How a set of performers is named wherever the app says who something is for (docs/timeline/ui.md,
 * UI-30): the who button, a cue lane's rows, a cue tab's "Adds to…" line and its Only/All switch.
 * One rule, so the same performers have the same name in each place:
 *
 * 1. one whole section, by its name ("Trumpet");
 * 2. exactly a saved group's (tag's) members, by the group's name ("Brass");
 * 3. the cue's own label, where there is one;
 * 4. otherwise as `describePerformers` names them: a few whole sections, a run of drill numbers,
 *    up to three drill numbers, or a count ("12 performers").
 *
 * Pure, with the words passed in.
 */
import {
    describePerformers,
    type LabelMarcher,
    type LabelWords,
} from "./cueLabel";

/** A saved group (tag): its name on screen, and who is in it. */
export interface WhoTag {
    readonly id: number;
    readonly name: string;
    readonly ids: readonly number[];
}

export interface WhoName {
    readonly name: string;
    /** How many they are */
    readonly count: number;
    /**
     * The name says how many already: a count ("12 performers") or their drill numbers ("T1, T2",
     * "G1–G6"). No number goes beside it
     */
    readonly counted: boolean;
}

export function whoName({
    ids,
    marchers,
    tags = [],
    words,
    label,
}: {
    ids: readonly number[];
    marchers: readonly LabelMarcher[];
    tags?: readonly WhoTag[];
    words: LabelWords;
    /** A cue's stored label, which names its performers when no section or group does */
    label?: string | null;
}): WhoName {
    const unique = [...new Set(ids)];
    const is = new Set(unique);
    const named = (name: string): WhoName => ({
        name,
        count: unique.length,
        counted: false,
    });
    const picked = marchers.filter((m) => is.has(m.id));
    const section = picked[0]?.section;
    if (
        section !== undefined &&
        section !== "" &&
        picked.length === unique.length &&
        picked.every((m) => m.section === section) &&
        marchers.every((m) => m.section !== section || is.has(m.id))
    )
        return named(section);
    const tag = tags.find(
        (tag) =>
            tag.ids.length === unique.length &&
            tag.ids.every((id) => is.has(id)),
    );
    if (tag && unique.length > 0) return named(tag.name);
    // As `describePerformers` names them. Whole sections take their number beside them
    // ("Trumpet, Tuba 18"); drill numbers and a count say how many already
    let counts = false;
    const described = describePerformers({
        ids: unique,
        marchers,
        words: {
            performers: (count) => {
                counts = true;
                return words.performers(count);
            },
        },
    });
    const sections = [...new Set(picked.map((m) => m.section))];
    const wholeSections =
        picked.length === unique.length &&
        sections.every((name) =>
            marchers.every((m) => m.section !== name || is.has(m.id)),
        ) &&
        described === sections.join(", ");
    // A label that says something else is a name of its own ("Rifles")
    if (label && label !== described) return named(label);
    return {
        name: described,
        count: unique.length,
        counted: counts || !wholeSections,
    };
}
