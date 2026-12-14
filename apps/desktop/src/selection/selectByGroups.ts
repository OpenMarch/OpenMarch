import { tagDisplayName } from "@/components/tags/tagDisplayName";
import type { ActionArgs, ActionId } from "@/shortcuts/definitions";
import type { Translate } from "@/shortcuts/labels";
import type { SelectBy } from "./useSelectBy";

/** One group to pick: its id in the palette, its name, and the action's `args` naming it */
type Group = { id: string | number; label: string; args: ActionArgs };

/**
 * The groups each Select-by action can pick, as the Select tab and the field menu's Select
 * submenu list them: only groups someone is in
 */
export function selectByGroups(
    by: SelectBy,
    t: Translate,
): { action: ActionId; groups: Group[] }[] {
    return [
        {
            action: "selectSection",
            groups: by.sections.map((section) => ({
                id: section.name,
                label: t(section.tName),
                args: { section: section.name },
            })),
        },
        {
            action: "selectFamily",
            groups: by.families.map((family) => ({
                id: family.name,
                label: t(family.tName),
                args: { family: family.name },
            })),
        },
        {
            action: "selectTag",
            groups: by.tags.map((tag) => ({
                id: tag.id,
                label: tagDisplayName({ tag_id: tag.id, name: tag.name }, t),
                args: { tag: tag.id },
            })),
        },
    ];
}
