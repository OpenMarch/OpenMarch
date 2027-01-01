import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { forEditAskedNow } from "@/db-functions/history";
import type { DbConnection } from "@/db-functions/types";
import type { QueryClient } from "@tanstack/react-query";
import {
    orderFields,
    type AssignMarcher,
    type OrderChoice,
    type OrderMode,
} from "../assign";
import type { XY } from "../types";
import {
    currentShapeField,
    placedSources,
    shapeContextFor,
} from "../field/shapeFieldContext";
import {
    planCanvasEdit,
    timelinePositionsSettled,
    type CanvasEditPlan,
} from "@/timeline/timelineCoordinateWrites";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { pickSubject, stopPicking } from "../tool/pickByHand";
import { partlyHeldAt, writePlacement } from "../tool/shapePlacement";
import { useHeldMarksStore } from "@/timeline/useHeldMarks";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { TimelineEditRefusedError } from "@/timeline/timelineEditRefusals";
import { liveTargets } from "./liveBox";
import type { PlacedBox } from "./placedBox";
import { placedOrderChoice } from "./placedOrder";
import { useSavingBoxStore } from "./boxSelectionStore";
import { placedBoxesAt, placedBoxesRead } from "./placedBoxStore";
import {
    historyStepsPending,
    queueHistoryStep,
} from "@/shortcuts/handlers/historyQueue";

/** Whether two recipe params say the same, whatever their key order (keys set to undefined are left out) */
export function sameParams(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b)
        return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const entries = (o: object) =>
        Object.entries(o).filter(([, v]) => v !== undefined);
    const ea = entries(a);
    const eb = new Map(entries(b));
    return (
        ea.length === eb.size &&
        ea.every(([k, v]) => eb.has(k) && sameParams(v, eb.get(k)))
    );
}

/**
 * Whether `plan` edits only a page `box` is carried onto: its whole window is past the box's own
 * move. A window reaching back over that move (Expert's start flag left on an earlier page) isn't.
 * Neither are homes and isolation, whose writes never set marchers left where they are
 */
export function carriedOnto(plan: CanvasEditPlan, box: PlacedBox): boolean {
    if (!plan.ok) return false;
    const { target } = plan;
    if (target.kind !== "range" && target.kind !== "point") return false;
    const start = target.kind === "range" ? target.start : target.box.start;
    return plan.beat > box.endBeat + 1e-9 && start >= box.endBeat - 1e-9;
}

/** Saves asked for and not yet read back */
let unsaved = 0;

/**
 * Who goes where as a placed shape's recipe saves it: a Line's order (#528), Best fit or By hand
 * on any kind, Least travel otherwise. Drill order is gone (#429); a kind without an order keeps
 * its stored reverse.
 */
export const recipeOrderFields = (
    box: PlacedBox,
    order: OrderChoice,
): { orderMode: OrderMode; reverse?: boolean } =>
    box.kind.ordered || order === "hand" || order === "fit"
        ? orderFields(order)
        : { orderMode: "nearest" };

/**
 * Saves a selected placed shape drawn with `params` through `writePlacement`: its members move to
 * their spots in it and its recipe is saved, as one edit at the edit window (a canvas edit). A
 * shape shown from an earlier move gets its own copy on this one, and the earlier one stays; a
 * shape Held there is edited where its hold grows out of, recipe and all, as dragging any Held
 * marcher does (owner, 2026-11-15). A shape only partly Held there is refused at once
 * (`partlyHeldAt`): its members' edits would go to two moves.
 *
 * The shape is shown as saved at once (`useSavingBoxStore`), and saves run one at a time: each
 * starts from the shape as the last one read it back, so quick edits add up. Each goes to the edit
 * window it was made in, even when it waited and the timeline moved on meanwhile.
 *
 * They run in the queue undo and redo presses do (`queueHistoryStep`), in the order they were
 * pressed: an undo pressed while saves wait undoes the last of them (#513). An edit is saved as it
 * was shown, even when an undo before it hadn't run yet.
 */
export function commitBox(
    box: PlacedBox,
    params: unknown,
    queryClient: QueryClient,
    /** Lay the members out again by least travel (Recalculate, Close up) */
    layOutAgain?: boolean,
    /** Where members come from when laid out again (Recalculate: the start flag) */
    origins?: ReadonlyMap<number, XY>,
    /** Who goes where, picked anew (#528): the recipe's otherwise */
    order: OrderChoice = placedOrderChoice(box),
    /**
     * Members' spots set by hand (By hand, 09-who-goes-where.md): each marcher's
     * slot, by id, in place of the one saved; the shape itself stays as it is
     */
    slots?: ReadonlyMap<number, number>,
): Promise<void> {
    const field = currentShapeField();
    if (!field) return Promise.resolve();
    // Laid out again from where they come from (an order picked, Recalculate): read as the open
    // shape reads them, the Line each stood on at the start flag included (09-who-goes-where.md)
    const sources =
        layOutAgain && origins ? placedSources(field, box) : undefined;
    const shown = liveTargets(
        withSlots(box, slots),
        params,
        shapeContextFor(field),
        layOutAgain,
        origins,
        order,
        sources,
    );
    const at: SaveAt = {
        plan: planCanvasEdit(),
        beat: displayedBeat(useTimelineSelectionStore.getState()),
        waits: unsaved > 0 || historyStepsPending(),
        database: forEditAskedNow(db),
    };
    const memberIds = box.recipe.members.map((m) => m.marcherId);
    if (partlyHeldAt(memberIds, at.plan, useHeldMarksStore.getState().marks)) {
        toastTimelineError(
            new TimelineEditRefusedError("shapePartlyHeld", {
                marcherIds: [...memberIds].sort((a, b) => a - b),
            }),
        );
        return Promise.resolve();
    }
    useSavingBoxStore.setState({
        // As it's stored now: a kept drag's box may be from before this page got its own copy
        box: savedAs(
            withSlots(storedBox(box, at.beat), slots),
            params,
            shown,
            order,
        ),
        // Isolation takes the playhead to the edit's end as it writes, so it's shown there too
        beats: at.plan.ok ? [at.beat, at.plan.beat] : [at.beat],
    });
    unsaved++;
    return queueHistoryStep(async () => {
        try {
            // What ran before it (a save, an undo) read back first, as it starts from that
            await timelinePositionsSettled();
            await placedBoxesRead();
            // Ungrouped meanwhile (or every member taken by another shape): nothing to edit
            if (!shownStill(box, at.beat)) return;
            await saveBox(
                withSlots(storedBox(box, at.beat), slots),
                params,
                at,
                queryClient,
                layOutAgain,
                origins,
                order,
                sources,
            );
        } catch (e) {
            console.error("Couldn't save the shape", e);
        } finally {
            unsaved--;
            // The box read back is the one selected again
            if (unsaved === 0)
                useSavingBoxStore.setState({ box: null, beats: [] });
        }
    }, undefined);
}

/** `box` with its members on `slots` (by marcher id) where it gives one */
function withSlots(
    box: PlacedBox,
    slots: ReadonlyMap<number, number> | undefined,
): PlacedBox {
    if (!slots) return box;
    return {
        ...box,
        recipe: {
            ...box.recipe,
            members: box.recipe.members.map((m) => ({
                ...m,
                slot: slots.get(m.marcherId) ?? m.slot,
            })),
        },
    };
}

/** Where a save goes: the edit window and beat it was made at */
interface SaveAt {
    readonly plan: CanvasEditPlan;
    readonly beat: number;
    /** It waits for an earlier save, so the timeline may have moved on by the time it runs */
    readonly waits: boolean;
    /** Its undo step remembers who was selected as it was made */
    readonly database: DbConnection;
}

/** `box` drawn with `params`, its members on the spots `targets` gives them, laid out by `order` */
function savedAs(
    box: PlacedBox,
    params: unknown,
    targets: ReturnType<typeof liveTargets>,
    order: OrderChoice,
): PlacedBox {
    const { members, spots } = targets;
    return {
        ...box,
        params,
        spots,
        recipe: {
            ...box.recipe,
            params: { ...(params as object), spots },
            // Who goes where as the save writes it, so what reads the shape meanwhile (picking
            // by hand asking whether it's By hand yet) sees it as saved
            ...recipeOrderFields(box, order),
            members,
        },
    };
}

/**
 * `box` as it's stored now: a save before this one moved it, or gave it its own copy on this move.
 * The same marchers find it; `box` itself when they don't (a save failed)
 */
export function storedBox(box: PlacedBox, beat: number): PlacedBox {
    const ids = new Set(box.recipe.members.map((m) => m.marcherId));
    return (
        placedBoxesAt(beat).find(
            (b) =>
                b.recipe.members.length === ids.size &&
                b.recipe.members.every((m) => ids.has(m.marcherId)),
        ) ?? box
    );
}

/** Whether any member of `box` is still in a shape shown at `beat` */
function shownStill(box: PlacedBox, beat: number): boolean {
    const ids = new Set(box.recipe.members.map((m) => m.marcherId));
    return placedBoxesAt(beat).some((b) =>
        b.recipe.members.some((m) => ids.has(m.marcherId)),
    );
}

async function saveBox(
    box: PlacedBox,
    params: unknown,
    at: SaveAt,
    queryClient: QueryClient,
    layOutAgain?: boolean,
    origins?: ReadonlyMap<number, XY>,
    order: OrderChoice = placedOrderChoice(box),
    sources?: readonly AssignMarcher[],
): Promise<void> {
    const field = currentShapeField();
    if (!field) return;
    const { members: targets, spots } = liveTargets(
        box,
        params,
        shapeContextFor(field),
        layOutAgain,
        origins,
        order,
        sources,
    );
    const next = { ...(params as object), spots };
    const wrote = await writePlacement(
        {
            recipe: {
                ...box.recipe,
                params: next,
                ...recipeOrderFields(box, order),
            },
            members: targets,
            replaces: box.recipe,
            // Changed on a later page it's carried onto: that page gets its own copy, even when
            // nobody moves (a pivot change), and the earlier page keeps its own
            setAll:
                carriedOnto(at.plan, box) &&
                !sameParams(next, box.recipe.params),
        },
        queryClient,
        tolgee.t("shapes.placed.editError", "Couldn't edit the shape"),
        // Every save goes where it was made, even when the page changed before it ran (#776)
        at.plan,
        // One that waited or was overtaken leaves the playhead where it was moved to
        at.waits ||
            displayedBeat(useTimelineSelectionStore.getState()) !== at.beat,
        at.database,
    );
    // A pair picked by hand that wasn't saved isn't an undo step: picking ends, or its undo would
    // take back the step before it instead
    if (!wrote && pickSubject()?.about === "placed") stopPicking();
    // Read back, positions and recipe both, before the next save starts from it
    await timelinePositionsSettled();
    await placedBoxesRead();
}
