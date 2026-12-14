/**
 * What Set order, Reverse and Clear order write (pathways step 4g): each one undo step, run in the
 * queue undo and redo run in, after what's queued before it.
 */
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import {
    ordersInForce,
    readOrderForms,
    rememberedOrderAt,
} from "@/db-functions/rememberedOrder";
import {
    clearMarcherOrder,
    setMarcherOrder,
} from "@/db-functions/marcherOrder";
import { historyKeys } from "@/hooks/queries/useHistory";
import { queueHistoryStep } from "@/shortcuts/handlers/historyQueue";
import { invalidatePlacedBoxes } from "@/shapes/placed/placedBoxStore";
import {
    endOrderSweep,
    showJustSet,
    useMarcherOrderStore,
    invalidateOrderForms,
    shownOrderOf,
} from "./marcherOrderStore";
import type { XY } from "./orderSweep";

const failure = () =>
    tolgee.t("pathways.order.error", "Error saving the line's order");

/** Refreshes what reads the recipes and the history after a write */
function written(queryClient: QueryClient | null) {
    invalidateOrderForms();
    invalidatePlacedBoxes();
    void queryClient?.invalidateQueries({ queryKey: historyKeys.all() });
}

/** Keeps the order Set order ends with, as one undo step; nothing when nobody was picked */
export function keepOrderSweep(queryClient: QueryClient | null): Promise<void> {
    // Kept or not, the order it ends with stays shown while they're selected (fork #1189)
    showJustSet(useMarcherOrderStore.getState().sweep?.ids ?? null);
    const kept = endOrderSweep();
    if (!kept) return Promise.resolve();
    return queueHistoryStep(async () => {
        try {
            await setMarcherOrder(db, kept);
        } catch (e) {
            console.error("Couldn't set the order", e);
            toast.error(failure());
            return;
        }
        written(queryClient);
    }, undefined);
}

/**
 * What Reverse keeps for `ids` at `beat`: the order shown (remembered, or else guessed from where
 * they stand, `at`) turned round, so the tail leads; null when they have none. The person's
 * Reverse and an agent's `set_marcher_order` both ask it.
 */
export async function reversedOrderAt(
    database: DbConnection | DbTransaction,
    ids: readonly number[],
    beat: number,
    at: ReadonlyMap<number, XY>,
): Promise<number[] | null> {
    const remembered = await rememberedOrderAt(database, ids, beat);
    const shown =
        remembered && remembered.length === ids.length
            ? remembered
            : (shownOrderOf(null, ids, beat, at)?.order ?? null);
    return shown ? [...shown].reverse() : null;
}

/**
 * Whether Clear order has something to clear for `ids` at `beat`: anyone of them in a line whose
 * order holds there. The person's Clear order and an agent's `set_marcher_order` both ask it.
 */
export async function orderToClearAt(
    database: DbConnection | DbTransaction,
    ids: readonly number[],
    beat: number,
): Promise<boolean> {
    const chosen = new Set(ids);
    return ordersInForce(await readOrderForms(database, ids), beat).some(
        (line) => line.order.some((id) => chosen.has(id)),
    );
}

/**
 * **Reverse**: the order shown for `ids` at `beat` (remembered, or else guessed from where they
 * stand, `at`) turned round and kept, so the tail leads. One undo step.
 */
export function reverseOrder(
    ids: readonly number[],
    beat: number,
    at: ReadonlyMap<number, XY>,
    queryClient: QueryClient | null,
): Promise<void> {
    return queueHistoryStep(async () => {
        try {
            const reversed = await reversedOrderAt(db, ids, beat, at);
            if (!reversed) {
                toast.info(
                    tolgee.t(
                        "pathways.order.noneToReverse",
                        "These marchers have no order to reverse: set one first",
                    ),
                );
                return;
            }
            await setMarcherOrder(db, {
                beat,
                order: reversed,
                at,
                operation: "reverseMarcherOrder",
            });
        } catch (e) {
            console.error("Couldn't reverse the order", e);
            toast.error(failure());
            return;
        }
        written(queryClient);
    }, undefined);
}

/**
 * **Clear order**: what's remembered for `ids` ends at `beat`, and their order is guessed again
 * from there on. Nothing is written when none of them is in a line whose order holds. One undo step.
 */
export function clearOrder(
    ids: readonly number[],
    beat: number,
    queryClient: QueryClient | null,
): Promise<void> {
    return queueHistoryStep(async () => {
        try {
            if (!(await orderToClearAt(db, ids, beat))) {
                toast.info(
                    tolgee.t(
                        "pathways.order.noneToClear",
                        "Nothing to clear: the order of these marchers is already guessed",
                    ),
                );
                return;
            }
            await clearMarcherOrder(db, { beat, marcherIds: ids });
        } catch (e) {
            console.error("Couldn't clear the order", e);
            toast.error(failure());
            return;
        }
        written(queryClient);
    }, undefined);
}
