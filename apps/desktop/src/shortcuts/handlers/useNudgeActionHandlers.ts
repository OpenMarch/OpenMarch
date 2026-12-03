import { useRef } from "react";
import { useTranslate } from "@tolgee/react";
import { isSnapOn, useUiSettingsStore } from "@/stores/UiSettingsStore";
import * as CoordinateActions from "@/utilities/CoordinateActions";
import { useUpdateSelectedMarchersOnSelectedPage } from "@/hooks/queries";
import { NUDGE_ACTION_IDS, type NudgeArgs } from "../definitions";
import { nudgeToNextLine, resolveNudgeDistance } from "../nudge";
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
            const nudge = args as unknown as NudgeArgs;
            // The Snap toggle off: no nudge snaps (modifier roles, version A)
            const snap = nudge.snap && isSnapOn();
            const marcherPages = getSelectedMarcherPages();
            // An axis rounded to the field's lines: on to the next line, exactly
            const toLine = nudgeToNextLine(
                { ...nudge, snap },
                coordinateRounding,
                marcherPages,
                CoordinateActions.roundingLinesOf(fieldProperties),
                fieldProperties.pixelsPerStep,
            );
            const distance =
                toLine ?? resolveNudgeDistance(nudge, coordinateRounding);
            isUpdating.current = true;
            const updatedPagesArray = CoordinateActions.moveMarchersXY({
                marcherPages,
                direction: nudge.direction,
                distance,
                snap: snap && toLine === null,
                fieldProperties,
                snapDenominatorX: 1.0 / distance,
                snapDenominatorY: 1.0 / distance,
            });
            // On a line, saved as rounding saves it: to thousandths, with no float noise
            const saved =
                toLine === null
                    ? updatedPagesArray
                    : updatedPagesArray.map((change) => ({
                          ...change,
                          x: CoordinateActions.roundToThousandths(change.x),
                          y: CoordinateActions.roundToThousandths(change.y),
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
