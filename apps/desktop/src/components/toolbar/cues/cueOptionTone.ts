import { isLibraryChoice } from "@/cues/cueChoice";
import { equipmentValueOfChoice } from "@/cues/equipment";
import { valueTone, type LaneTone } from "@/cues/kindRows";
import { poseToneOf } from "@/cues/libraryCues";
import type { CueOption } from "./useCueWords";

/**
 * The color the lanes draw a choice's bars in, or null for one with no color of its own: Facing,
 * "Their own instrument" (its bar takes each performer's own color) and a show's flag (which has
 * its picture). The cue tab's chips and the add menu's lines start with a dot of it.
 */
export function toneOf(option: CueOption): LaneTone | null {
    const { choice } = option;
    if (choice.kind === "visible") return choice.on ? "on" : "off";
    if (isLibraryChoice(choice)) return poseToneOf(choice.value);
    if (choice.kind !== "equipment" || choice.choice === "usual" || option.flag)
        return null;
    return valueTone(equipmentValueOfChoice(choice.choice)) ?? null;
}
