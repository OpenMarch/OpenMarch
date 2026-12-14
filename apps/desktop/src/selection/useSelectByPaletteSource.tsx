import { SelectionAllIcon } from "@phosphor-icons/react";
import { getActionDefinition } from "@/shortcuts/definitions";
import { getActionLabel } from "@/shortcuts/labels";
import {
    actionDisabledReason,
    hasActionHandler,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import {
    usePaletteSource,
    type PaletteItem,
} from "@/shortcuts/palette/sources";
import type { SelectBy } from "./useSelectBy";
import { selectByGroups } from "./selectByGroups";

/**
 * The command palette's Select section, Select family and Select tag (#1384): each a branch
 * listing the show's groups, as Shape › lists the shape kinds, so choosing one runs the action
 * with that group, as the field menu's Select › Section › Trumpet does. A branch with no group
 * isn't listed, nor one that can't run without saying why.
 */
export function useSelectByPaletteSource(by: SelectBy): void {
    usePaletteSource("selectBy", ({ t }) =>
        selectByGroups(by, t).flatMap(({ action, groups }): PaletteItem[] => {
            if (groups.length === 0 || !hasActionHandler(action)) return [];
            const enabled = isActionEnabled(action);
            const reason = enabled ? undefined : actionDisabledReason(action);
            if (!enabled && reason === undefined) return [];
            const def = getActionDefinition(action);
            const label = getActionLabel(action, t);
            return [
                {
                    id: `action:${action}`,
                    label,
                    group: t(`settings.shortcuts.category.${def.category}`),
                    icon: <SelectionAllIcon size={18} />,
                    keywords: def.keywordsKey
                        ? t(def.keywordsKey).split(/\s+/)
                        : [],
                    disabled: !enabled,
                    disabledReason: reason,
                    children: () =>
                        groups.map((group) => ({
                            id: `action:${action}:${group.id}`,
                            label: group.label,
                            group: label,
                            run: () => runAction(action, group.args, "palette"),
                        })),
                },
            ];
        }),
    );
}
