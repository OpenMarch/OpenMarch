import { useTranslate } from "@tolgee/react";
import {
    setCoordinateRoundingStep,
    useUiSettingsStore,
} from "@/stores/UiSettingsStore";
import { useRecordModeLock } from "@/pathways/recordModeLock";
import type { ActionArgs } from "../definitions";
import { askActionParams } from "../palette/actionSource";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { anchorPoint } from "@/field/editor/selectionPivot";
import { getCenterFromCoordinates } from "@/utilities/CoordinateActions";
import { boundsOf } from "@/field/editor/groupTransform";
import { runCommand } from "@/commands/runCommand";
import { swapMarchersCommand } from "@/commands/swapMarchers";
import { arrangePerformersCommand, type ArrangeOp } from "@/commands/arrange";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { useActionHandler } from "../useActionHandler";
import { useEditorReadiness } from "./useEditorReadiness";

/**
 * What Flip mirrors the marchers at `pages` about: the selection's pivot when it was moved off the
 * center (the Arrange section's pivot grid, or dragged onto a marcher or a spot), worked out from
 * the positions being flipped; undefined for their own center. A marcher outside the selection
 * stays where the field draws it.
 */
function pivotOf(
    pages: readonly { marcher_id: number; x: number; y: number }[],
): { x: number; y: number } | undefined {
    const editor = activeFieldEditor();
    const anchor = editor?.selectionPivotAnchor();
    const box = boundsOf(pages);
    if (!editor || !anchor || !box) return undefined;
    const byId = new Map(pages.map((p) => [p.marcher_id, p]));
    return anchorPoint(
        anchor,
        box,
        (id) => byId.get(id) ?? editor.selectionPivot()?.at,
    );
}

/**
 * What Flip mirrors the selection about: the pivot when one was set (`pivotOf`), else the center
 * of everything selected, locked items included, as Flip always did (the command leaves locked
 * items out of what it moves, not out of the center). `pin` pins a pivot set on a cell of the
 * box to that spot once the flip has been written, so flipping again or undoing goes about the
 * same line rather than the far edge of the flipped box.
 */
function flipAround(
    pages: readonly { marcher_id: number; x: number; y: number }[],
): { around: { x: number; y: number } | undefined; pin: () => void } {
    const pivot = pivotOf(pages);
    const around =
        pivot ??
        (pages.length > 0 ? getCenterFromCoordinates([...pages]) : undefined);
    return {
        around,
        pin: () => {
            const editor = activeFieldEditor();
            if (pivot && editor?.selectionPivotAnchor()?.kind === "box")
                editor.pinSelectionPivot(pivot);
        },
    };
}

// eslint-disable-next-line max-lines-per-function
export function useAlignmentActionHandlers() {
    const { t } = useTranslate();
    const {
        fieldProperties,
        ready,
        getSelectedMarcherPages,
        selectedMarchers,
        selectedEditable,
    } = useEditorReadiness();
    // Read when an action runs, so a settings change (such as a timeline zoom save) doesn't
    // re-render the handlers
    const setUiSettings = useUiSettingsStore((s) => s.setUiSettings);
    // Align, distribute and swap line up marchers and props alike; a locked item stays put
    const hasEditable = ready && selectedEditable.length > 0;
    // Why they're greyed out: nothing selected, or only locked items
    const noSelection = ready
        ? t("actions.shape.noMarchersSelected")
        : undefined;
    const noEditable =
        ready && selectedMarchers.length > 0
            ? t("actions.alignment.lockedOnly")
            : noSelection;
    const forEditable = {
        enabled: hasEditable,
        disabledReason: noEditable,
    };
    /**
     * Runs Arrange (`arrangePerformersCommand`, the command agents call too) on the selection
     * where the timeline edits; a refusal is toasted as these tools always did
     */
    const arrange = (
        op: ArrangeOp,
        pivotPixels?: { x: number; y: number },
        onWritten?: () => void,
    ) => {
        const pivot =
            pivotPixels && fieldProperties
                ? {
                      x_steps:
                          (pivotPixels.x -
                              fieldProperties.centerFrontPoint.xPixels) /
                          fieldProperties.pixelsPerStep,
                      y_steps:
                          (fieldProperties.centerFrontPoint.yPixels -
                              pivotPixels.y) /
                          fieldProperties.pixelsPerStep,
                  }
                : undefined;
        void runCommand(
            arrangePerformersCommand,
            { op, ...(pivot ? { pivot } : {}) },
            { surface: "person" },
        ).then(({ result, detail }) => {
            if (result.ok) {
                onWritten?.();
                return;
            }
            // Parameters come from the selection: a refusal of them (nothing editable left) is
            // no edit to report, as before. The timeline's refusals are toasted
            if (result.code !== "invalid_params" && detail !== undefined)
                toastTimelineError(detail, t("marcherPages.errors.move"));
        });
    };

    useActionHandler(
        "snapToNearestCustomFraction",
        () => arrange("round_to_grid"),
        // Nothing to round (nothing selected, or only locked items): greyed out, saying why
        forEditable,
    );

    useActionHandler("lockX", () => {
        const { uiSettings } = useUiSettingsStore.getState();
        setUiSettings({ ...uiSettings, lockX: !uiSettings.lockX }, "lockX");
    });

    useActionHandler("lockY", () => {
        const { uiSettings } = useUiSettingsStore.getState();
        setUiSettings({ ...uiSettings, lockY: !uiSettings.lockY }, "lockY");
    });

    useActionHandler("toggleSnap", () =>
        useUiSettingsStore.getState().setSnap(),
    );

    // #1500: the Coordinate Rounding popover's step sizes as commands, one for each axis. The
    // toolbar they sit in is inert in Record mode, so they're off there too
    const recordLock = useRecordModeLock();
    const setRoundingStep =
        (id: "setRoundingStepX" | "setRoundingStepY", axis: "X" | "Y") =>
        (args: ActionArgs | undefined) => {
            const steps = Number(args?.steps);
            // From a key: the command bar asks the step size first
            if (args?.steps === undefined || !Number.isFinite(steps)) {
                askActionParams(id);
                return;
            }
            setCoordinateRoundingStep(axis, steps);
        };
    const roundingOptions = {
        enabled: recordLock === undefined,
        disabledReason: recordLock,
    };
    useActionHandler(
        "setRoundingStepX",
        setRoundingStep("setRoundingStepX", "X"),
        roundingOptions,
    );
    useActionHandler(
        "setRoundingStepY",
        setRoundingStep("setRoundingStepY", "Y"),
        roundingOptions,
    );

    useActionHandler(
        "alignVertically",
        () => arrange("line_side_to_side"),
        forEditable,
    );

    useActionHandler(
        "alignHorizontally",
        () => arrange("line_front_to_back"),
        forEditable,
    );

    useActionHandler(
        "evenlyDistributeVertically",
        () => arrange("space_front_to_back"),
        forEditable,
    );

    useActionHandler(
        "evenlyDistributeHorizontally",
        () => arrange("space_side_to_side"),
        forEditable,
    );

    useActionHandler(
        "flipHorizontal",
        () => {
            const { around, pin } = flipAround(getSelectedMarcherPages());
            arrange("mirror_side_to_side", around, pin);
        },
        // Only locked items selected: nothing would flip, so it's greyed out, saying why
        forEditable,
    );

    useActionHandler(
        "flipVertical",
        () => {
            const { around, pin } = flipAround(getSelectedMarcherPages());
            arrange("mirror_front_to_back", around, pin);
        },
        // Only locked items selected: nothing would flip, so it's greyed out, saying why
        forEditable,
    );

    useActionHandler(
        "swapMarchers",
        () => {
            // Greyed out otherwise, saying why
            if (selectedEditable.length !== 2) return;
            // Each marcher takes the other's position where the selection edits: the command
            // agents call too (fork #1503), on the two selected
            void runCommand(
                swapMarchersCommand,
                {},
                { surface: "person" },
            ).then(({ result, detail }) => {
                // Refused by the selection or the timeline: say why, as the other tools do
                if (!result.ok && detail !== undefined)
                    toastTimelineError(detail, t("marcherPages.errors.move"));
            });
        },
        {
            enabled: ready && selectedEditable.length === 2,
            disabledReason: ready ? t("actions.swap.selectTwo") : undefined,
        },
    );
}
