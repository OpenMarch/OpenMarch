import { useCallback, useEffect, useSyncExternalStore } from "react";
import { T, useTranslate } from "@tolgee/react";
import { CrosshairSimpleIcon } from "@phosphor-icons/react";
import { Button } from "@openmarch/ui";
import { Tip } from "@/components/ui/Tip";
import { isMacPlatform } from "@/shortcuts/platform";
import { InspectorCollapsible } from "@/components/inspector/InspectorCollapsible";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useUnlockedOnly } from "@/items/lockedItems";
import {
    activeFieldEditor,
    subscribeActiveFieldEditor,
} from "@/field/editor/activeFieldEditor";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import { PivotGrid } from "@/shapes/editor/PivotGrid";
import { keepFocus } from "@/shapes/editor/keepFocus";
import { ArrangeButtons, distributeAtInterval } from "./MarcherEditor";
import { useQuery } from "@tanstack/react-query";
import {
    fieldPropertiesQueryOptions,
    useUpdateSelectedMarchersOnSelectedPage,
} from "@/hooks/queries";
import type { ActionArgs, ActionId } from "@/shortcuts/definitions";
import { askActionParams } from "@/shortcuts/palette/actionSource";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useRecordModeLock } from "@/pathways/recordModeLock";
import MarcherRotationInput from "./marcher/MarcherRotationInput";

/**
 * The tools that act on two or more selected marchers, at the top of the inspector: align and
 * flip, rotate around a pivot, distribute. On the field there are only the handles and the pivot
 * you drag; the commands live here (owner, 2026-11-14: a plain selection has no recipe, so no
 * floating editor; a shape keeps its own). Hidden while the show plays.
 */
export function ArrangeSection() {
    const { selectedMarchers } = useSelectedMarchers()!;
    const { isPlaying } = useIsPlaying()!;
    const editable = useUnlockedOnly(selectedMarchers);
    const shown = editable.length >= 2 && !isPlaying;
    useArrangeCommands(
        shown,
        isPlaying,
        selectedMarchers.length,
        editable.length,
    );
    if (!shown) return null;
    return (
        <InspectorCollapsible
            defaultOpen
            translatableTitle={{ keyName: "inspector.arrange.title" }}
            className="mt-12 flex flex-col gap-16"
        >
            <div className="flex flex-col gap-16" data-testid="arrange-section">
                <ArrangeButtons rotate={<RotateRow />} />
            </div>
        </InspectorCollapsible>
    );
}

/** The number a command was given under `key`, or undefined when it has yet to ask for it */
const given = (args: ActionArgs | undefined, key: string) => {
    const value = Number(args?.[key]);
    return args?.[key] !== undefined && Number.isFinite(value)
        ? value
        : undefined;
};

/**
 * The section's controls that take a number, as commands (#1500): the palette, and a key of the
 * user's own. **Rotate by angle…** turns the selection about its pivot and saves it, as typing in
 * the rotation box and leaving it does; **Distribute … at an interval…** does what a Distribute
 * button does with steps typed beside it (`distributeAtInterval`). Run with no number (the
 * palette, a key), each asks for it in the command bar. The box and the buttons keep their own
 * paths: a command run puts a held preview frame back on the playhead, and they never did.
 *
 * They're listed whether or not the section shows (`shown`), and are off, saying why, where it
 * doesn't: fewer than two unlocked marchers selected, or the show playing. Record mode makes the
 * Inspector inert, so they're off there too.
 */
function useArrangeCommands(
    shown: boolean,
    isPlaying: boolean,
    selectedCount: number,
    editableCount: number,
) {
    const { t } = useTranslate();
    const editor = useActiveEditor();
    const subscribe = useCallback(
        (listener: () => void) => editor?.subscribe(listener) ?? (() => {}),
        [editor],
    );
    // An open shape or a selected placed box keeps the selection from turning
    const locked = useSyncExternalStore(
        subscribe,
        () => editor?.selectionLocked() ?? false,
    );
    const { mutate: updateSelectedMarchers } =
        useUpdateSelectedMarchersOnSelectedPage();
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const recordLock = useRecordModeLock();
    const reason =
        recordLock ??
        (isPlaying
            ? t("inspector.marcher.playing")
            : !shown
              ? // Locked ones stay put: only locked ones, or too few of the others
                selectedCount > 0 && editableCount === 0
                  ? t("actions.alignment.lockedOnly")
                  : selectedCount >= 2
                    ? t("inspector.arrange.needsTwoUnlocked")
                    : t("inspector.arrange.needsTwo")
              : undefined);
    const on = shown && recordLock === undefined;

    useActionHandler(
        "rotateSelectionByAngle",
        (args) => {
            const degrees = given(args, "degrees");
            if (degrees === undefined) {
                askActionParams("rotateSelectionByAngle");
                return;
            }
            if (!editor) return;
            editor.rotateSelection(degrees);
            editor.endRotation();
        },
        {
            enabled: on && !!editor && selectedCount >= 2 && !locked,
            disabledReason:
                reason ??
                (locked ? t("inspector.arrange.rotateLocked") : undefined),
        },
    );
    const distribute =
        (id: ActionId, axis: "x" | "y") => (args: ActionArgs | undefined) => {
            const steps = given(args, "steps");
            if (steps === undefined) {
                askActionParams(id);
                return;
            }
            if (!fieldProperties || steps <= 0) return;
            updateSelectedMarchers(({ currentCoordinates }) =>
                distributeAtInterval(
                    currentCoordinates,
                    axis,
                    steps,
                    fieldProperties.pixelsPerStep,
                ),
            );
        };
    const distributeOptions = {
        enabled: on && !!fieldProperties,
        disabledReason: reason,
    };
    useActionHandler(
        "distributeHorizontallyAtInterval",
        distribute("distributeHorizontallyAtInterval", "x"),
        distributeOptions,
    );
    useActionHandler(
        "distributeVerticallyAtInterval",
        distribute("distributeVerticallyAtInterval", "y"),
        distributeOptions,
    );
}

/** The rotation, and the pivot grid picking what it turns around */
function RotateRow() {
    return (
        <div className="flex flex-col gap-8">
            <h5 className="text-h5">
                <T keyName="inspector.marcher.rotateHeading" />
            </h5>
            <div className="flex items-start gap-12">
                <SelectionPivotGrid />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-8">
                    <div className="w-full">
                        <MarcherRotationInput />
                    </div>
                    <SelectionPivotPick />
                </div>
            </div>
        </div>
    );
}

/**
 * The selection's pivot as a 3 × 3 grid: a cell sets it on that point of the selection's box,
 * and pointing at one shows where on the field. A pivot dragged onto a marcher or a free spot
 * lights none.
 */
function SelectionPivotGrid() {
    const editor = useActiveEditor();
    return editor ? <EditorPivotGrid editor={editor} /> : null;
}

/**
 * "Pick on field": the next click on the field sets the pivot, on a marcher or any spot. The way
 * there without a modifier key (taste: every action reachable without one); its tooltip names
 * the fast path, $mod-dragging the dot on the field.
 */
function SelectionPivotPick() {
    const editor = useActiveEditor();
    return editor ? <EditorPivotPick editor={editor} /> : null;
}

function EditorPivotPick({ editor }: { editor: FieldEditor }) {
    const { t } = useTranslate();
    const subscribe = useCallback(
        (listener: () => void) => editor.subscribe(listener),
        [editor],
    );
    const picking = useSyncExternalStore(subscribe, () =>
        editor.pickingPivot(),
    );
    const available = useSyncExternalStore(
        subscribe,
        () => editor.selectionPivot() !== null,
    );
    // Escape stops picking, before it reaches anything else (deselecting)
    useEffect(() => {
        if (!picking) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            editor.cancelPickingPivot();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [editor, picking]);
    // Folded away (or gone), nothing here hears Escape any more: stop picking with it
    useEffect(() => () => editor.cancelPickingPivot(), [editor]);
    return (
        <Tip
            label={t("inspector.arrange.pickPivot")}
            hint={t("inspector.arrange.pickPivotHint", {
                key: isMacPlatform() ? "⌘" : "Ctrl",
            })}
        >
            <Button
                variant={picking ? "primary" : "secondary"}
                size="compact"
                aria-pressed={picking}
                disabled={!available}
                onPointerDown={keepFocus}
                onClick={() =>
                    picking
                        ? editor.cancelPickingPivot()
                        : editor.startPickingPivot()
                }
                data-testid="arrange-pick-pivot"
                className="flex items-center gap-6"
            >
                <CrosshairSimpleIcon size={14} weight="bold" />
                <T keyName="inspector.arrange.pickPivotButton" />
            </Button>
        </Tip>
    );
}

function useActiveEditor(): FieldEditor | null {
    return useSyncExternalStore(subscribeActiveFieldEditor, activeFieldEditor);
}

function EditorPivotGrid({ editor }: { editor: FieldEditor }) {
    const { t } = useTranslate();
    const subscribe = useCallback(
        (listener: () => void) => editor.subscribe(listener),
        [editor],
    );
    // Null on a marcher or a free spot; the center with no pivot drawn
    const key = useSyncExternalStore(subscribe, () => {
        const pivot = editor.selectionPivot();
        return pivot ? pivot.key : "c";
    });
    // No pivot while a shape owns the selection: the Rotation box and Pick are off too
    const available = useSyncExternalStore(
        subscribe,
        () => editor.selectionPivot() !== null,
    );
    return (
        <PivotGrid
            // A pivot on a marcher or a free spot: no cell is lit
            pivot={key ?? { x: 0, y: 0 }}
            onPick={(k) => editor.setSelectionPivot(k)}
            onPreview={(k) => editor.previewSelectionPivot(k)}
            tip={(name) => t("inspector.arrange.pivotTip", { pivot: name })}
            disabled={!available}
            testId="arrange-pivot"
        />
    );
}
