import { useEffect, useMemo, useRef } from "react";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useQueryClient } from "@tanstack/react-query";
import {
    choicesOn,
    crossings,
    type AssignMarcher,
    type MenuChoice,
    type OrderChoice,
} from "../assign";
import { collisions } from "../geometry/segments";
import type { FlipAxis, Pivot } from "../frame/frame";
import { carryPivot } from "../frame/pivot";
import {
    currentShapeField,
    placedSources,
    shapeContextFor,
} from "../field/shapeFieldContext";
import {
    clearReleasedPreview,
    previewPlacedBox,
    releasePlacedBoxPreview,
    useBoxSelectionStore,
} from "../placed/boxSelectionStore";
import { originsAtStart } from "../field/previewContext";
import { commitBox } from "../placed/commitBox";
import { placedOrderChoice } from "../placed/placedOrder";
import {
    placedOrderRefusal,
    recalculatePlaced,
} from "../placed/placedWhoGoesWhere";
import {
    canCloseUp,
    closedUpParams,
    type PlacedBox,
} from "../placed/placedBox";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { toolEnvFor } from "../tool/toolEnv";
import { useDrawnOnPage } from "../placed/placedBoxText";
import {
    beginEdit,
    cancelGesture,
    clearPins,
    edit,
    canRecalculate,
    orderChoice,
    orderRefusal,
    setOrder,
    targetsOf,
    previewEdit,
    pickPivot,
    recalculate,
    release,
    setMirrorAxes,
    toggleMirror,
    type OrderRefusal,
    type ToolState,
} from "../tool/toolMachine";
import type { MirrorAxes } from "../tool/mirror";
import {
    updateTool,
    useShapeHidden,
    useShapeToolStore,
} from "../tool/shapeToolStore";
import type { AnyToolKind } from "../tool/toolKind";
import { useApplyShape } from "../tool/useShapeToolActions";

/**
 * What the floating editor edits (08-shape-system-ux.md, "The floating editor"): the shape the
 * tool has open, which waits for Place, or a selected placed shape, which saves each edit on
 * release. The editor itself doesn't know which, nor the shape's kind: it shows the numbers the
 * kind declares.
 */
export interface ShapeEditTarget {
    readonly kind: AnyToolKind;
    readonly params: unknown;
    /** Spots in the shape, holes included */
    readonly spots: number;
    /** Spots no member stands on any more (a placed shape's holes) */
    readonly empty: number;
    /** Place, for a new shape; absent for a placed one */
    readonly place?: () => void;
    /** Place keeping no shape (Shift+Enter, Shift-click on Place); absent for a placed one */
    readonly placeLoose?: () => void;
    /** "Page 3", when a placed shape was drawn on an earlier page than the one shown */
    readonly drawnOn: string | null;
    /** A number's drag starts, moves and ends: one change when it's kept */
    begin(): void;
    preview(params: unknown): void;
    end(keep: boolean): void;
    /** One change at once: a typed number, a button */
    apply(params: unknown): void;
    /**
     * One change worked out from the shape as it is now, not as the editor last drew it: a key
     * pressed twice before the editor redraws turns it twice (review). A placed shape takes no
     * new change while the last one is still being saved.
     */
    update(change: (params: unknown) => unknown): void;
    /**
     * The pivot picked in the pivot menu, as one change: the open shape keeps that it was moved
     * by hand (`pivotMoved`). Absent: an {@link update} setting it.
     */
    readonly pickPivot?: (pivot: Pivot) => void;
    /**
     * Recalculate who goes where (#429): the marchers on the shape's spots by least travel from
     * where they come from, as one change. Null when that changes nothing, so the button is
     * disabled; moving and turning keep who goes where until it's pressed.
     */
    readonly recalculate: (() => void) | null;
    /**
     * Who goes where is By hand (09-who-goes-where.md, owner 2026-11-30): picked or swapped, so
     * Recalculate keeps it. `clear` goes back to Least travel (the menu's Clear hand picks, on a
     * kind without options). Absent otherwise.
     */
    readonly byHand?: { readonly clear: () => void };
    /**
     * Close up (#392): a placed closed shape with holes laid out again for its members, as one
     * change. Absent for a new shape, and for a placed one with no holes or an open kind.
     */
    readonly closeUp?: () => void;
    /**
     * Who goes where (#528): the choice, the choices this kind lists (all of them with an order
     * along it, a Line; Best fit and Least travel without), why one doesn't fit, and picking
     * another, as one change.
     */
    readonly order?: {
        readonly current: OrderChoice;
        /** The choices the menu lists, in its order, before By hand ({@link choicesOn}) */
        readonly choices: readonly MenuChoice[];
        /**
         * Why a choice can't be picked here (09-who-goes-where.md), or null when it can: the menu
         * greys it out and says so
         */
        why(choice: OrderChoice): OrderWhy | null;
        pick(choice: OrderChoice): void;
        /**
         * What the current choice gives, on an open shape: the biggest step (null when the move
         * has no counts or nobody moves), how many walks cross, and how many pairs pass within a
         * step of each other on the way
         */
        readonly readout?: {
            readonly biggest: string | null;
            readonly crossings: number;
            readonly collisions: number;
        };
        /** Changes whenever anything the menu shows does, so a memoized bar redraws */
        readonly key: string;
    };
    /**
     * A mirrored paste (Paste mirrored): which ways it mirrors through its point, set by the
     * editor's Mirror choice, and switching one, which the Flip keys do instead of flipping.
     * Absent for any other shape.
     */
    readonly mirror?: {
        readonly across: boolean;
        readonly deep: boolean;
        toggle(axis: FlipAxis): void;
        /** The Mirror choice: side to side, front to back or both */
        set(axes: MirrorAxes): void;
    };
}

const withField = (run: (ctx: ReturnType<typeof shapeContextFor>) => void) => {
    const field = currentShapeField();
    if (field) run(shapeContextFor(field));
};

/**
 * The open tool's shape, or null with none open, none drawn yet, or the shape waiting out of
 * sight (#416, `useShapeHidden`)
 */
export function useToolEditTarget(): ShapeEditTarget | null {
    const tool = useShapeToolStore((s) => s.tool);
    const away = useShapeHidden();
    const place = useApplyShape();
    // During a drag it isn't worked out (a full least-travel solve): it keeps what it last was,
    // so the button doesn't go off and flash back on around every drag (#429)
    const lastCan = useRef(false);
    return useMemo(() => {
        if (!tool || tool.params === null || away) return null;
        const can = tool.gesture ? lastCan.current : toolCanRecalculate(tool);
        lastCan.current = can;
        return {
            kind: tool.kind,
            params: tool.params,
            spots: tool.spots,
            empty: 0,
            place: () => void place(),
            placeLoose: () => void place(true),
            drawnOn: null,
            begin: () => updateTool(beginEdit),
            preview: (params) => updateTool((t) => previewEdit(t, params)),
            end: (keep) =>
                keep
                    ? withField((ctx) => updateTool((t) => release(t, ctx)))
                    : updateTool(cancelGesture),
            apply: (params) =>
                withField((ctx) => updateTool((t) => edit(t, params, ctx))),
            update: (change) =>
                withField((ctx) =>
                    updateTool((t) =>
                        t.params === null || t.gesture
                            ? t
                            : edit(t, change(t.params), ctx),
                    ),
                ),
            pickPivot: (pivot) =>
                withField((ctx) => updateTool((t) => pickPivot(t, pivot, ctx))),
            recalculate: can
                ? () =>
                      withField((ctx) => updateTool((t) => recalculate(t, ctx)))
                : null,
            ...(tool.mirror && {
                mirror: {
                    across: tool.mirror.across,
                    deep: tool.mirror.deep,
                    toggle: (axis: FlipAxis) =>
                        updateTool((t) => toggleMirror(t, axis)),
                    set: (axes: MirrorAxes) =>
                        updateTool((t) => setMirrorAxes(t, axes)),
                },
            }),
            order: toolOrder(tool),
            ...(tool.order === "hand" && {
                byHand: {
                    clear: () =>
                        withField((ctx) =>
                            updateTool((t) => clearPins(t, ctx)),
                        ),
                },
            }),
        };
    }, [tool, away, place]);
}

/** Why a choice can't be picked, on an open shape or a placed one alike */
export type OrderWhy = OrderRefusal;

/** Who goes where on the open shape, with why each choice fits or not and what it gives */
function toolOrder(tool: ToolState): NonNullable<ShapeEditTarget["order"]> {
    const field = currentShapeField();
    const ctx = field ? shapeContextFor(field) : null;
    const walks =
        ctx && !tool.gesture
            ? targetsOf(tool, ctx).map((t) => ({ from: t.from, to: t.to }))
            : [];
    const longest = Math.max(
        0,
        ...walks.map((w) => Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y)),
    );
    const readout =
        walks.length > 0
            ? {
                  biggest:
                      longest > 1e-6 && ctx?.steps
                          ? ctx.steps.describe(longest)
                          : null,
                  crossings: crossings(walks),
                  collisions: ctx ? collisions(walks, ctx.stepPx) : 0,
              }
            : undefined;
    const why = (choice: OrderChoice) => orderRefusal(tool.marchers, choice);
    const choices = choicesOn(tool.kind);
    return {
        current: orderChoice(tool),
        choices,
        why,
        pick: (choice: OrderChoice) =>
            withField((ctx) => updateTool((t) => setOrder(t, choice, ctx))),
        ...(readout && { readout }),
        key: [
            orderChoice(tool),
            choices.map((c) => why(c) ?? "").join(","),
            readout?.biggest ?? "",
            readout?.crossings ?? "",
            readout?.collisions ?? "",
        ].join("|"),
    };
}

/** How long a saved drag's preview may outlast the save before the box is read back */
const PREVIEW_HOLD_MS = 1000;

/**
 * Runs a write of `box`, unless one started from it is still going: until it's read back, `box`
 * is the old one, and a change worked out from it would undo the last (review)
 */
export const oneWriteAtATime =
    (
        writing: { current: PlacedBox | null },
        queued: { current: Change[] },
        box: PlacedBox,
    ) =>
    (run: () => Promise<void>) => {
        if (writing.current === box) return;
        writing.current = box;
        const done = () => {
            if (writing.current !== box) return;
            writing.current = null;
            queued.current = [];
        };
        // The box read back normally moves on first (a new box), and the changes waiting for it
        // go on from there, however slow the read back is (a busy machine took over a second and
        // dropped the second of two quick Alt+R presses). A failed write mustn't stick, nor the
        // changes waiting for it; nor a write whose box never comes back
        void run().then(
            () => setTimeout(done, READ_BACK_LIMIT_MS),
            () => done(),
        );
    };

/** How long a saved shape may take to be read back before the presses waiting for it are dropped */
const READ_BACK_LIMIT_MS = 3000;

type Change = (params: unknown) => unknown;

/** The box read back after a write: the changes that waited for it, as one more change */
function useWaitingChanges(
    target: ShapeEditTarget | null,
    queued: { current: Change[] },
) {
    useEffect(() => {
        if (!target || queued.current.length === 0) return;
        const changes = queued.current;
        queued.current = [];
        target.update((params) =>
            changes.reduce<unknown>((p, change) => change(p), params),
        );
    }, [target, queued]);
}

/** The selected placed shape, of any kind, or null with none selected */
export function usePlacedEditTarget(): ShapeEditTarget | null {
    const box = useBoxSelectionStore((s) => s.selected);
    const queryClient = useQueryClient();
    const drawnOn = useDrawnOnPage(box);
    const resolverVersion = useTimelineResolverStore((s) => s.version);
    /** The box a write started from, until a newer one is read back */
    const writing = useRef<PlacedBox | null>(null);
    /** Changes asked for while it was being written, for the box read back */
    const queued = useRef<Change[]>([]);
    // Where the members come from moves with the start flag
    const startFlag = useTimelineSelectionStore((s) =>
        s.isolation
            ? s.isolation.start
            : s.selection.kind === "range"
              ? s.selection.start
              : null,
    );
    const target = useMemo((): ShapeEditTarget | null => {
        if (!box) return null;
        const write = oneWriteAtATime(writing, queued, box);
        const save = (params: unknown) =>
            write(() =>
                commitBox(box, params, queryClient).finally(() =>
                    // Normally the box read back replaces the preview first (useShapeFieldModes)
                    setTimeout(clearReleasedPreview, PREVIEW_HOLD_MS, params),
                ),
            );
        return {
            kind: box.kind,
            params: box.params,
            spots: box.spots,
            empty: box.spots - box.recipe.members.length,
            drawnOn,
            begin: () => previewPlacedBox(box.params),
            preview: (params) =>
                previewPlacedBox(carryPivot(box.params, params)),
            end: (keep) => {
                const params = releasePlacedBoxPreview();
                if (keep && params && params !== box.params) save(params);
                else previewPlacedBox(null);
            },
            apply: (params) => {
                if (params !== box.params) save(carryPivot(box.params, params));
            },
            update: (change) => {
                // Mid-write, the change waits for the box read back, so presses add up
                if (writing.current === box) {
                    queued.current.push(change);
                    return;
                }
                const params = change(box.params);
                if (params !== box.params) save(carryPivot(box.params, params));
            },
            // With no start flag (at home) there's nowhere else to come from
            recalculate:
                startFlag !== null && placedCanRecalculate(box)
                    ? () =>
                          write(() =>
                              commitBox(
                                  box,
                                  box.params,
                                  queryClient,
                                  true,
                                  originsOf(box),
                              ),
                          )
                    : null,
            order: placedOrder(box, queryClient, write),
            ...(placedOrderChoice(box) === "hand" && {
                byHand: {
                    clear: () =>
                        write(() =>
                            commitBox(
                                box,
                                box.params,
                                queryClient,
                                true,
                                originsOf(box),
                                "nearest",
                            ),
                        ),
                },
            }),
            ...(canCloseUp(box) && {
                closeUp: () => closeUpPlaced(box, queryClient, write),
            }),
        };
        // `resolverVersion` changes whenever the resolver's answers may have: where members come
        // from moves with an undo or redo at the start flag too (review)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [box, queryClient, drawnOn, startFlag, resolverVersion]);
    useWaitingChanges(target, queued);
    return target;
}

/**
 * Close up (#392): the members left laid out again by least travel from where they stand, whatever
 * order it was laid out in (spec #385). A shape set By hand stays By hand (owner, 2026-12-02): the
 * marchers whose spots are still there keep them, and the rest fill the spots left
 */
const closeUpPlaced = (
    box: PlacedBox,
    queryClient: ReturnType<typeof useQueryClient>,
    write: ReturnType<typeof oneWriteAtATime>,
) => {
    const field = currentShapeField();
    if (!field) return;
    const params = closedUpParams(
        box,
        box.recipe.members.length,
        toolEnvFor(field),
    );
    if (params !== null)
        write(() =>
            commitBox(
                box,
                params,
                queryClient,
                true,
                undefined,
                placedOrderChoice(box) === "hand" ? "hand" : "nearest",
            ),
        );
};

/**
 * Who goes where on a placed shape: picking another lays it out again, saved at once (#528). A
 * Line's members are all on it, so its order can be kept; a kind without an order lists Best fit
 * and Least travel.
 */
const placedOrder = (
    box: PlacedBox,
    queryClient: ReturnType<typeof useQueryClient>,
    write: ReturnType<typeof oneWriteAtATime>,
): ShapeEditTarget["order"] => {
    // Read once, when the menu first asks
    let sources: readonly AssignMarcher[] | null | undefined;
    const sourcesOf = () => {
        if (sources === undefined) {
            const field = currentShapeField();
            sources = field ? placedSources(field, box) : null;
        }
        return sources;
    };
    return {
        current: placedOrderChoice(box),
        choices: choicesOn(box.kind),
        // The same choices as on the open shape, worked out from where the members come from
        // (`placedSources`): Inside out, Zipper and Within sections say why when they don't fit
        // them. Keep order and Reverse fall back to the order the shape keeps.
        why: (choice) => {
            if (choice === "keep" || choice === "reverse") return null;
            const why = placedOrderRefusal(box, choice, sourcesOf());
            return why === "notOnKind" ? null : why;
        },
        key: placedOrderChoice(box),
        pick: (choice) =>
            write(() =>
                commitBox(
                    box,
                    box.params,
                    queryClient,
                    true,
                    originsOf(box),
                    choice,
                ),
            ),
    };
};

const toolCanRecalculate = (tool: Parameters<typeof canRecalculate>[0]) => {
    const field = currentShapeField();
    return !!field && canRecalculate(tool, shapeContextFor(field));
};

/** Where a placed shape's members come from: the start flag */
const originsOf = (box: PlacedBox) =>
    originsAtStart(box.recipe.members.map((m) => m.marcherId));

const placedCanRecalculate = (box: PlacedBox) => {
    const field = currentShapeField();
    // A group's marchers stand where they were grouped, each on their own spot (#603)
    return (
        !!field &&
        !box.kind.asIs &&
        recalculatePlaced(box, shapeContextFor(field), {
            origins: originsOf(box),
            sources: placedSources(field, box),
        }) !== null
    );
};
