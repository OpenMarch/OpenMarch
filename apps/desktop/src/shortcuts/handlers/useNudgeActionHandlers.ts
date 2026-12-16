import { useRef } from "react";
import { useTranslate } from "@tolgee/react";
import { isSnapOn, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useUpdateSelectedMarchersOnSelectedPage } from "@/hooks/queries";
import { NUDGE_ACTION_IDS, type NudgeArgs } from "../definitions";
import { nudgeOnScreen, nudgedPositions } from "../nudge";
import { useActionHandlerGroup } from "../useActionHandler";
import { useEditorReadiness } from "./useEditorReadiness";

export function useNudgeActionHandlers() {
    const { t } = useTranslate();
    const {
        ready,
        fieldProperties,
        getSelectedMarcherPages,
        selectedMarchers,
    } = useEditorReadiness();
    const hasSelection = selectedMarchers.length > 0;
    const coordinateRounding = useUiSettingsStore(
        (s) => s.uiSettings.coordinateRounding,
    );
    const { mutateAsync: updateSelectedMarchersAsync } =
        useUpdateSelectedMarchersOnSelectedPage();
    const isUpdating = useRef(false);

    useActionHandlerGroup(
        NUDGE_ACTION_IDS,
        (_id, args) => {
            if (isUpdating.current || !fieldProperties) return;
            const nudge = nudgeOnScreen(args as unknown as NudgeArgs);
            const marcherPages = getSelectedMarcherPages();
            // The drag's rules over the nudge's distance, so a group keeps its shape
            const moved = nudgedPositions({
                nudge,
                positions: marcherPages.map((page) => ({
                    id: page.marcher_id,
                    x: page.x,
                    y: page.y,
                })),
                rounding: coordinateRounding,
                field: fieldProperties,
                snapOn: isSnapOn(),
            });
            isUpdating.current = true;
            const saved = marcherPages.map((page, i) => ({
                marcher_id: page.marcher_id,
                page_id: page.page_id,
                x: moved[i].x,
                y: moved[i].y,
                notes: page.notes || undefined,
            }));
            updateSelectedMarchersAsync(() => saved)
                // The mutation toasts a failure or refusal itself
                .catch(() => undefined)
                .finally(() => {
                    isUpdating.current = false;
                });
        },
        // With nothing selected a nudge key does nothing, as in other editors; the palette says
        // why beside its greyed-out entries
        {
            enabled: ready && hasSelection,
            disabledReason: ready
                ? t("actions.shape.noMarchersSelected")
                : undefined,
        },
    );
}
