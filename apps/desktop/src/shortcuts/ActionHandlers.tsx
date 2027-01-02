import { memo } from "react";
import { useTranslate } from "@tolgee/react";
import { useAlignmentActionHandlers } from "./handlers/useAlignmentActionHandlers";
import { useRecordPathActions } from "@/pathways/RecordPath";
import { useAppActionHandlers } from "./handlers/useAppActionHandlers";
import { useBatchEditActionHandlers } from "./handlers/useBatchEditActionHandlers";
import { useCursorActionHandlers } from "./handlers/useCursorActionHandlers";
import {
    useFileActionHandlers,
    useShowFileActionHandlers,
} from "./handlers/useFileActionHandlers";
import { useHistoryActionHandlers } from "./handlers/useHistoryActionHandlers";
import { useNavigationActionHandlers } from "./handlers/useNavigationActionHandlers";
import { useNudgeActionHandlers } from "./handlers/useNudgeActionHandlers";
import { useTimelineActionEffects } from "./handlers/useTimelineActionEffects";
import { useUiActionHandlers } from "./handlers/useUiActionHandlers";
import { useShapeToolActions } from "@/shapes/tool/useShapeToolActions";
import { useClipboardActions } from "@/shapes/clipboard/useClipboardActions";
import {
    DiscardedShapeKeys,
    ShapePickKeys,
    ShapeToolKeys,
} from "@/shapes/tool/ShapeToolKeys";
import { usePickStore } from "@/shapes/tool/pickByHand";
import {
    useShapeHidden,
    useShapeToolStore,
} from "@/shapes/tool/shapeToolStore";
import { PlacedBoxKeys, PlacedPickKeys } from "@/shapes/placed/PlacedBoxKeys";
import { useBoxSelectionStore } from "@/shapes/placed/boxSelectionStore";
import { useUnsetActionHandlers } from "./handlers/useUnsetActionHandlers";
import { useHoldActionHandlers } from "./handlers/useHoldActionHandlers";
import { useCueActionHandlers } from "./handlers/useCueActionHandlers";
import { PathPenKeys, usePathPenActions } from "@/pathways/usePathPen";
import { usePathPenStore } from "@/pathways/pathPenStore";
import {
    OrderSweepKeys,
    useMarcherOrderActions,
} from "@/pathways/useMarcherOrder";
import { useMarcherOrderStore } from "@/pathways/marcherOrderStore";
import { useDeleteMarchersActionHandler } from "./handlers/useDeleteMarchersActionHandler";
import { useItemActionHandlers } from "./handlers/useItemActionHandlers";
import { useFieldEditActionHandlers } from "./handlers/useFieldEditActionHandlers";
import {
    useFieldEditModeEntry,
    useFieldLineActions,
    useFieldPanelActions,
} from "@/field/editMode/useFieldEditModeActions";
import { useFieldEditModeStore } from "@/field/editMode/fieldEditModeStore";

/** Open and New: mount once, for the whole editor window (fork #1494). */
export function ShowFileActionHandlers() {
    useShowFileActionHandlers();
    return null;
}

/** Handlers available before a show is open (launch page). */
export function FileActionHandlers() {
    useFileActionHandlers();
    return null;
}

/**
 * Runs one set of handlers in a component of its own. A set works out its labels and reasons as it
 * renders, some without subscribing to the language, so a new language renders every set.
 */
function handlersOf(useHandlers: () => void) {
    return memo(function Handlers(): null {
        useTranslate();
        useHandlers();
        return null;
    });
}

/**
 * The editor's handlers, in the order they register. Each set is a component of its own, so a step
 * of the playhead renders only the sets that read it, not every action the editor has.
 */
const EDITOR_HANDLERS = [
    handlersOf(useAppActionHandlers),
    handlersOf(useHistoryActionHandlers),
    handlersOf(useNavigationActionHandlers),
    handlersOf(useRecordPathActions),
    handlersOf(useBatchEditActionHandlers),
    handlersOf(useNudgeActionHandlers),
    handlersOf(useAlignmentActionHandlers),
    handlersOf(useUiActionHandlers),
    handlersOf(useCursorActionHandlers),
    handlersOf(useShapeToolActions),
    handlersOf(useClipboardActions),
    handlersOf(useUnsetActionHandlers),
    handlersOf(useHoldActionHandlers),
    handlersOf(useCueActionHandlers),
    handlersOf(useFieldEditActionHandlers),
    handlersOf(useItemActionHandlers),
    handlersOf(useDeleteMarchersActionHandler),
    handlersOf(useFieldEditModeEntry),
    handlersOf(useTimelineActionEffects),
    handlersOf(usePathPenActions),
    handlersOf(useMarcherOrderActions),
];

/** Handlers that need an open show and editor contexts. */
export function EditorActionHandlers() {
    return (
        <>
            {EDITOR_HANDLERS.map((Handlers, i) => (
                <Handlers key={i} />
            ))}
            {/* After the handlers above, so the keys of whatever is open are on top */}
            <OpenToolKeys />
        </>
    );
}

/** The keys that what is open or selected takes over the editor's own */
function OpenToolKeys() {
    // A new language renders whichever keys are below, as in `handlersOf`
    useTranslate();
    // Mounted after the handlers above, so the open shape tool's keys are on top, and a selected
    // placed box's below them
    // An open shape waiting out of sight (#416) takes no keys: Escape, undo and the arrows act on
    // what is shown
    const shapeToolOpen = useShapeToolStore((s) => s.tool !== null);
    const shapeHidden = useShapeHidden();
    // Picking who goes where by hand takes the open shape's keys (09-who-goes-where.md)
    const picking = usePickStore((s) => s.session !== null);
    const boxSelected = useBoxSelectionStore(
        (s) => s.selected !== null || s.inside !== null,
    );
    const shapeDiscarded = useShapeToolStore((s) => s.discarded !== null);
    // The Field panel (#824) takes its keys over everything while it's open
    const fieldPanelOpen = useFieldEditModeStore((s) => s.active);
    // The path pen drawing, or a path active on the field, takes its keys over everything else
    // (pathways); a quiet path (closed) takes none but Enter (`usePathPenActions`)
    const pathOpen = usePathPenStore(
        (s) => s.session !== null && s.session.phase !== "closed",
    );
    // Set order (pathways step 4g) takes Enter and Escape over a path while it's on
    const sweeping = useMarcherOrderStore((s) => s.sweep !== null);
    if (fieldPanelOpen) return <FieldPanelKeys />;
    if (sweeping) return <OrderSweepKeys />;
    if (pathOpen) return <PathPenKeys />;
    if (shapeToolOpen && !shapeHidden)
        return picking ? <ShapePickKeys /> : <ShapeToolKeys />;
    return (
        <>
            {boxSelected && <PlacedBoxKeys />}
            {/* Picking who goes where by hand on it (09-who-goes-where.md), on top */}
            {boxSelected && picking && <PlacedPickKeys />}
            {/* Undo right after Escape brings the shape back, over a placed box's keys too */}
            {shapeDiscarded && <DiscardedShapeKeys />}
        </>
    );
}

/** The Field panel's keys while it's open, and Edit lines' while that's on (#824) */
function FieldPanelKeys() {
    useFieldPanelActions();
    const editingLines = useFieldEditModeStore((s) => s.lines);
    return editingLines ? <FieldLineKeys /> : null;
}

function FieldLineKeys(): null {
    useFieldLineActions();
    return null;
}
