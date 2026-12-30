import { useRef } from "react";
import { useTranslate } from "@tolgee/react";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { isSnapOn, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useUpdateSelectedMarchersOnSelectedPage } from "@/hooks/queries";
import type { NudgeArgs } from "../definitions";
import { nudgedPositions } from "../nudge";
import { useEditorReadiness } from "./useEditorReadiness";
import { useNudgeKeys } from "./useNudgeKeys";

export function useNudgeActionHandlers() {
    const { t } = useTranslate();
    const {
        ready,
        fieldProperties,
        getSelectedMarcherPages,
        selectedMarchers,
    } = useEditorReadiness();
    const hasSelection = selectedMarchers.length > 0;
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const coordinateRounding = useUiSettingsStore(
        (s) => s.uiSettings.coordinateRounding,
    );
    const { mutateAsync: updateSelectedMarchersAsync } =
        useUpdateSelectedMarchersOnSelectedPage();
    const isUpdating = useRef(false);

    const run = (nudge: NudgeArgs) => {
        if (isUpdating.current || !fieldProperties) return;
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
    };

    // With nothing selected a nudge key does nothing, as in other editors, nor while the show plays
    // (#1550, owner decision), as holds, cues, paths and splits: pause first. Either way the palette
    // says why.
    useNudgeKeys(run, {
        enabled: ready && hasSelection && !isPlaying,
        disabledReason: !ready
            ? undefined
            : isPlaying
              ? t("actions.movement.paused")
              : t("actions.shape.noMarchersSelected"),
    });
}
