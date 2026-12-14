import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useTranslate } from "@tolgee/react";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
} from "@/components/ui/popupClasses";
import { useSelectBy } from "@/selection/useSelectBy";
import { selectByGroups } from "@/selection/selectByGroups";
import type { ActionId } from "@/shortcuts/definitions";
import { isActionEnabled, runAction } from "@/shortcuts/registry";
import { isShiftHeld } from "@/stores/TouchModifierStore";

/**
 * Whether the pick that chose a Select entry adds to the selection, as in the Select tab: Shift
 * on the click or on Enter, or Add latched on the touch pill. Radix runs an entry's `onSelect`
 * after its own click (a key's pick clicks it too), so the modifiers are noted on the way.
 */
const pick = { key: false, click: false };
export const addPickProps = {
    onKeyDown: (event: React.KeyboardEvent) => {
        pick.key =
            event.shiftKey && (event.key === "Enter" || event.key === " ");
    },
    onClick: (event: React.MouseEvent) => {
        pick.click = isShiftHeld(event);
    },
};
/** Whether the last pick adds (`addPickProps`); reads it once */
export const pickAdds = (): boolean => {
    const add = pick.key || pick.click || isShiftHeld();
    pick.key = false;
    pick.click = false;
    return add;
};

/** Each list's action, and the note shown when it has nothing to pick */
const LISTS = {
    section: {
        action: "selectSection",
        none: "toolbar.select.noSectionsToSelect",
    },
    family: {
        action: "selectFamily",
        none: "toolbar.select.noFamiliesToSelect",
    },
    tag: { action: "selectTag", none: "toolbar.select.noTagsToSelect" },
} as const satisfies Record<string, { action: ActionId; none: string }>;

/**
 * One list of the field menu's Select submenu: the Select tab's "Select by" groups (sections,
 * families or tags) that someone is in, each running its action (`selectSection`…) with that
 * group, as the tab and the command palette do. Mounted only while its submenu is open.
 */
export default function SelectByMenuItems({
    by,
}: {
    by: "section" | "family" | "tag";
}) {
    const { t } = useTranslate();
    const select = useSelectBy();
    const { action, none } = LISTS[by];
    const groups =
        selectByGroups(select, t).find((list) => list.action === action)
            ?.groups ?? [];

    if (groups.length === 0)
        return (
            <DropdownMenu.Label
                data-testid={`field-menu-select-${by}-none`}
                className={MENU_LABEL_CLASS}
            >
                {t(none)}
            </DropdownMenu.Label>
        );
    const enabled = isActionEnabled(action);
    return groups.map((group) => (
        <DropdownMenu.Item
            key={group.id}
            data-testid={`field-menu-select-${by}-${group.id}`}
            disabled={!enabled}
            {...addPickProps}
            // Shift, or Add on the touch pill, adds the group to the selection
            onSelect={() =>
                runAction(action, { ...group.args, add: pickAdds() })
            }
            className={MENU_ITEM_CLASS}
        >
            {group.label}
        </DropdownMenu.Item>
    ));
}
