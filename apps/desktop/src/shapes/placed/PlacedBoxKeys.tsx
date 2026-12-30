import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NUDGE_ACTION_IDS, type NudgeArgs } from "@/shortcuts/definitions";
import { nudgeOnScreen } from "@/shortcuts/nudge";
import {
    useActionHandler,
    useActionHandlerGroup,
} from "@/shortcuts/useActionHandler";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { currentShapeField } from "../field/shapeFieldContext";
import { nudgePointsOf, shapeNudge, toolEnvFor } from "../tool/toolEnv";
import type { AnyToolKind } from "../tool/toolKind";
import { useBoxSelectionStore } from "./boxSelectionStore";
import { commitBox } from "./commitBox";
import { leaveBox, selectOnField } from "./boxSelection";
import tolgee from "@/global/singletons/Tolgee";
import { splitStops } from "./keyboardSplit";
import {
    clearLiveBoxSelection,
    endActiveKeyboardSplit,
    finishKeyboardSplit,
    startKeyboardSplit,
    stepKeyboardSplit,
    useKeyboardSplitStore,
} from "./liveBoxMode";
import { shapeSplitRefusal } from "./splitShape";
import { ungroupShape } from "./ungroupShape";
import { placedPickRefusal } from "./placedPick";
import { toggleMovePreview } from "../tool/movePreview";
import {
    canRedoPick,
    canUndoPick,
    redoPick,
    stopPicking,
    togglePicking,
    undoPick,
    usePickStore,
} from "../tool/pickByHand";
import { queueHistoryAction } from "@/shortcuts/handlers/historyQueue";

/** The number a kind's − and + step (a box's count across), if it has one */
export const steppedParam = (kind: AnyToolKind) =>
    kind.params.find((p) => p.primary && p.stepper);

/**
 * One less or more of the selected placed shape's stepped number (a box: one fewer or more
 * across the field, however it's turned), saved at once
 */
export function stepPlacedBoxFiles(
    delta: -1 | 1,
    queryClient: ReturnType<typeof useQueryClient>,
): void {
    const field = currentShapeField();
    const box = useBoxSelectionStore.getState().selected;
    const stepper = box && steppedParam(box.kind)?.stepper;
    if (!field || !box || !stepper) return;
    const params = stepper.by(box.params, box.spots, delta, toolEnvFor(field));
    if (params !== null && params !== box.params)
        void commitBox(box, params, queryClient);
}

/**
 * The keys a selected placed shape takes over (07-placed-boxes.md). Mounted only while a shape is
 * selected or you're inside one, on top of the editor's handlers.
 *
 * - The nudge keys move the whole shape through its kind, every member the same distance, so it
 *   keeps its form and its own rules (the shape's anchor lands on the grid, as a shape drag does).
 * - Escape with a handle selected (a Line's point, #557) clears that; inside a box it selects the
 *   whole box again, and on a box selected whole deselects it.
 * - Ungroup (shapeUngroup) ungroups the shape selected whole; its marchers stay selected.
 * - Split… (shapeSplit, #1358) shows the scissors on the shape's middle split mark; while they're
 *   shown the arrows step through the marks (Shift and an arrow move a circle's far end), Enter
 *   cuts and Escape puts them away.
 */
export function PlacedBoxKeys(): null {
    const queryClient = useQueryClient();
    const selected = useBoxSelectionStore((s) => s.selected !== null);
    const inside = useBoxSelectionStore((s) => s.inside !== null);
    const rounding = useUiSettingsStore((s) => s.uiSettings.coordinateRounding);
    const splitting = useKeyboardSplitStore((s) => s.active);

    useActionHandlerGroup(
        NUDGE_ACTION_IDS,
        (_id, args) => {
            const field = currentShapeField();
            const box = useBoxSelectionStore.getState().selected;
            if (!field || !box) return;
            const nudge = nudgeOnScreen(args as unknown as NudgeArgs);
            // Splitting from the keyboard, the arrows step through the marks: Shift (the fine
            // nudge) moves a circle's far end
            if (useKeyboardSplitStore.getState().active) {
                const back =
                    nudge.direction === "left" || nudge.direction === "up";
                stepKeyboardSplit(back ? -1 : 1, nudge.step === "quarter");
                return;
            }
            const { delta, env } = shapeNudge(
                field,
                nudge,
                rounding,
                nudgePointsOf(box.kind, box.params, box.spots),
            );
            const params = box.kind.move(box.params, box.spots, delta, env);
            void commitBox(box, params, queryClient);
        },
        { enabled: selected },
    );
    // On top of the app's Escape, so it must handle a box selected whole too: it deselects
    useActionHandler(
        "cancelAlignmentUpdates",
        () => {
            // A selected point first (#557), then the box
            if (clearLiveBoxSelection()) return;
            if (inside) leaveBox();
            else selectOnField([]);
        },
        { enabled: inside || selected },
    );
    // Who goes where by hand on the shape selected whole (09-who-goes-where.md):
    // greyed, saying why, where nobody walks into it
    const pickRefusal = () => {
        const box = useBoxSelectionStore.getState().selected;
        return box ? (placedPickRefusal(box) ?? undefined) : undefined;
    };
    const canPick = () => selected && !inside && pickRefusal() === undefined;
    useActionHandler("shapePickByHand", togglePicking, {
        enabled: canPick,
        disabledReason: pickRefusal,
    });
    useActionHandler("shapePreviewMove", toggleMovePreview, {
        enabled: canPick,
        disabledReason: pickRefusal,
    });
    useActionHandler(
        "shapeSplit",
        () => void startKeyboardSplit(),
        {
            enabled: () => splitStopsOfSelected() > 0,
            disabledReason: () => splitReasonOfSelected(),
            ignoreRepeat: true,
        },
        selected,
    );
    // Enter cuts where the keyboard's scissors are, only while they're shown
    useActionHandler(
        "applyShape",
        () => void finishKeyboardSplit(),
        {
            ignoreRepeat: true,
            label: () =>
                tolgee.t(
                    "actions.shape.splitAtScissors",
                    "Shape: Split at the scissors",
                ),
        },
        splitting,
    );
    // The keys going elsewhere (the shape put down, a path opened): the keyboard's split ends
    useEffect(() => () => endActiveKeyboardSplit(), []);
    useActionHandler(
        "shapeUngroup",
        () => {
            const box = useBoxSelectionStore.getState().selected;
            if (box) void ungroupShape(box, queryClient);
        },
        { enabled: selected, ignoreRepeat: true },
    );
    return null;
}

/**
 * The keys while picking who goes where by hand on the selected placed shape
 * (09-who-goes-where.md), on top of its own: Escape and Enter are Done, Backspace or Delete takes
 * back the last pick waiting for a partner (or, with none, the session's last change, through the
 * show's undo), W ends picking, and Space plays or pauses the move's preview instead of the show.
 * Undo takes back what Backspace does, so the session knows the change is gone and picking goes on
 * (each change is one of the show's undo steps); with nothing done this session it ends picking
 * and is the show's undo. Redo puts back what that undo took back; with nothing of the session's
 * to put back it ends picking and is the show's redo.
 */
export function PlacedPickKeys(): null {
    useActionHandler("cancelAlignmentUpdates", stopPicking);
    useActionHandler("applyShape", stopPicking);
    useActionHandler("shapeRemoveLastPoint", undoPick);
    useActionHandler("performUndo", () => {
        if (canUndoPick(usePickStore.getState().session)) undoPick();
        else {
            stopPicking();
            void queueHistoryAction("undo");
        }
    });
    useActionHandler("performRedo", () => {
        if (canRedoPick()) redoPick();
        else {
            stopPicking();
            void queueHistoryAction("redo");
        }
    });
    // Space plays the move's preview, or pauses it, instead of the show
    useActionHandler("playPause", toggleMovePreview);
    useActionHandler("shapePickByHand", togglePicking);
    return null;
}

/** How many places the selected shape can be split, from the keyboard (#1358) */
function splitStopsOfSelected(): number {
    const field = currentShapeField();
    const box = useBoxSelectionStore.getState().selected;
    if (!field || !box) return 0;
    return splitStops(box, toolEnvFor(field)).length;
}

/** Why Split… can't run on the selected shape, if it can't */
function splitReasonOfSelected(): string | undefined {
    const box = useBoxSelectionStore.getState().selected;
    if (!box) return undefined;
    const refused = shapeSplitRefusal(box);
    if (refused) return refused;
    if (splitStopsOfSelected() > 0) return undefined;
    return tolgee.t(
        "shapes.placed.splitNowhere",
        "This shape has nowhere to split: it needs two marchers or more",
    );
}
