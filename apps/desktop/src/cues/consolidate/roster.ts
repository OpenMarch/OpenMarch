/**
 * The roster the consolidated rows name people from (`who.ts`): the show's marchers in the app's
 * own order, each with their section's family from `Sections.ts`, and the saved groups.
 */
import { FAMILIES, getSectionObjectByName } from "@/global/classes/Sections";
import type { LabelMarcher } from "../cueLabel";
import type { WhoTag } from "../whoName";
import type { Roster } from "./who";

/**
 * The family of a section the app knows ("Brass" for "Trumpet", the name `FAMILIES` lists it
 * under); none for any other name, nor for "Other", which is not a name people go by.
 */
export function familyOfSection(section: string): string | undefined {
    const known = getSectionObjectByName(section);
    if (known.name !== section || known.family === FAMILIES.Other)
        return undefined;
    return known.family.name;
}

export function rosterOf(
    marchers: readonly LabelMarcher[],
    tags: readonly WhoTag[] = [],
): Roster {
    const families = new Map<string, string | undefined>();
    return {
        marchers: marchers.map((m) => {
            if (!families.has(m.section))
                families.set(m.section, familyOfSection(m.section));
            const family = families.get(m.section);
            return family === undefined ? m : { ...m, family };
        }),
        tags,
    };
}
