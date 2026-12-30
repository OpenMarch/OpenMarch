import { useTranslate } from "@tolgee/react";
import { turnOf, useFieldViewStore } from "@/field/three/fieldView";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    getActionDefinition,
    NUDGE_ACTION_IDS,
    type ActionId,
    type NudgeArgs,
} from "../definitions";
import { nudgeOnScreen } from "../nudge";
import { useActionHandlerGroup } from "../useActionHandler";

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

/**
 * The arrow keys' handlers, for whatever they move: loose marchers, a placed shape, or the open
 * shape tool's shape. `run` gets the nudge as the field shows it (`nudgeOnScreen`). With the field
 * axis an arrow moves along locked (Lock X / Lock Y, as a drag honors them) the key does nothing:
 * the palette says why, and a refused key flashes the reason on the lock's button (`AlignmentTab`).
 */
export function useNudgeKeys(
    run: (nudge: NudgeArgs) => void,
    {
        enabled = true,
        disabledReason,
        locksApply = true,
    }: {
        enabled?: boolean;
        /** Why `enabled` is false */
        disabledReason?: string;
        /** False while the arrows do something other than move (step through split marks) */
        locksApply?: boolean;
    } = {},
): void {
    const { t } = useTranslate();
    const lockX = useUiSettingsStore((s) => s.uiSettings.lockX);
    const lockY = useUiSettingsStore((s) => s.uiSettings.lockY);
    // A field turned a quarter: Left and Right move marchers front to back (`nudgeOnScreen`)
    const sideways = useFieldViewStore((s) => turnOf(s) % 2 === 1);

    const press = (args: NudgeArgs) => {
        const nudge = nudgeOnScreen(args);
        // The handlers' enabled state follows the turn the field is going to; part of the way
        // round, the arrow moves along the axis it's drawn at, which may be the locked one
        const { lockX: lockedX, lockY: lockedY } =
            useUiSettingsStore.getState().uiSettings;
        const vertical = nudge.direction === "up" || nudge.direction === "down";
        if (locksApply && (vertical ? lockedY : lockedX)) return;
        run(nudge);
    };

    /** The options for the arrows that move along one field axis */
    const options = (fieldAxis: "x" | "y") => {
        const locked = locksApply && (fieldAxis === "x" ? lockX : lockY);
        return {
            enabled: enabled && !locked,
            disabledReason: !enabled
                ? disabledReason
                : fieldAxis === "x"
                  ? t("actions.movement.lockedX")
                  : t("actions.movement.lockedY"),
        };
    };

    useActionHandlerGroup(
        ACROSS_SCREEN_IDS,
        (_id, args) => press(args as unknown as NudgeArgs),
        options(sideways ? "y" : "x"),
    );
    useActionHandlerGroup(
        UP_SCREEN_IDS,
        (_id, args) => press(args as unknown as NudgeArgs),
        options(sideways ? "x" : "y"),
    );
}
