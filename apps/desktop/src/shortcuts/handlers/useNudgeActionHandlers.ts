import { useRef } from "react";
import { useTranslate } from "@tolgee/react";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { turnOf, useFieldViewStore } from "@/field/three/fieldView";
import { isSnapOn, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useUpdateSelectedMarchersOnSelectedPage } from "@/hooks/queries";
import {
    getActionDefinition,
    NUDGE_ACTION_IDS,
    type ActionId,
    type NudgeArgs,
} from "../definitions";
import { nudgeOnScreen, nudgedPositions } from "../nudge";
import { useActionHandlerGroup } from "../useActionHandler";
import { useEditorReadiness } from "./useEditorReadiness";

/** The nudge actions whose arrow points along the screen's x axis (Left, Right) or its y axis */
const nudgeIdsAlong = (screenAxis: "x" | "y"): ActionId[] =>
    NUDGE_ACTION_IDS.filter((id) => {
        const { direction } = getActionDefinition(id)
            .args as unknown as NudgeArgs;
        const across = direction === "left" || direction === "right";
        return across === (screenAxis === "x");
    });

const ACROSS_SCREEN_IDS = nudgeIdsAlong("x");
const UP_SCREEN_IDS = nudgeIdsAlong("y");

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
    const lockX = useUiSettingsStore((s) => s.uiSettings.lockX);
    const lockY = useUiSettingsStore((s) => s.uiSettings.lockY);
    // A field turned a quarter: Left and Right move marchers front to back (`nudgeOnScreen`)
    const sideways = useFieldViewStore((s) => turnOf(s) % 2 === 1);
    const { mutateAsync: updateSelectedMarchersAsync } =
        useUpdateSelectedMarchersOnSelectedPage();
    const isUpdating = useRef(false);

    const run = (args: NudgeArgs) => {
        if (isUpdating.current || !fieldProperties) return;
        const nudge = nudgeOnScreen(args);
        // The handlers' enabled state follows the turn the field is going to; part of the way
        // round, the arrow moves along the axis it's drawn at, which may be the locked one
        const { lockX: lockedX, lockY: lockedY } =
            useUiSettingsStore.getState().uiSettings;
        const vertical = nudge.direction === "up" || nudge.direction === "down";
        if (vertical ? lockedY : lockedX) return;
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

    /**
     * The handlers for the arrows along one screen axis. With nothing selected a nudge key does
     * nothing, as in other editors, nor while the show plays (#1550, owner decision), as holds,
     * cues, paths and splits: pause first. With the field axis it moves along locked (Lock X / Lock Y,
     * as a drag honors them) it does nothing either. Either way the palette says why, and a
     * refused key flashes the reason on the lock's button (`AlignmentTab`).
     */
    const options = (fieldAxis: "x" | "y") => {
        const locked = fieldAxis === "x" ? lockX : lockY;
        return {
            enabled: ready && hasSelection && !isPlaying && !locked,
            disabledReason: !ready
                ? undefined
                : isPlaying
                  ? t("actions.movement.paused")
                  : !hasSelection
                    ? t("actions.shape.noMarchersSelected")
                    : fieldAxis === "x"
                      ? t("actions.movement.lockedX")
                      : t("actions.movement.lockedY"),
        };
    };

    useActionHandlerGroup(
        ACROSS_SCREEN_IDS,
        (_id, args) => run(args as unknown as NudgeArgs),
        options(sideways ? "y" : "x"),
    );
    useActionHandlerGroup(
        UP_SCREEN_IDS,
        (_id, args) => run(args as unknown as NudgeArgs),
        options(sideways ? "x" : "y"),
    );
}
