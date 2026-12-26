/**
 * Locks (props epic, fork #1239, step 2; performers since): a lock keeps a marcher, prop or piece
 * of equipment from being edited by accident. A locked one can't be clicked, boxed, lassoed or
 * selected with Select all on the field, and no marcher tool moves it; it keeps its moves and is
 * wherever the timeline puts it. Unlocking it (its right-click menu, or its edit view) makes it
 * like any other. The rules are the same for all three; only where the flag is kept differs: a
 * performer's in `marchers.locked`, a prop's or equipment's in `items.locked`. Everything that
 * asks who is locked asks here or in `src/items/lockedItems.ts`, so none needs to know which.
 *
 * Before step 2 a lock also meant "one position for the whole show": a drag of a locked item set
 * its home and cleared its moves. That meaning is gone (owner, 2026-11-23): locking and unlocking
 * write nothing but the flag.
 *
 * The writes keep to it: a canvas edit leaves the locked ones out (`withoutLockedMovesInTransaction`,
 * called by `moveMarchersInTarget`), so a locked marcher or item that is still selected, from the
 * Props panel or a right-click, isn't moved by a nudge or a tool.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { transactionWithHistory } from "./history";
import type { DbConnection, DbTransaction } from "./types";

/** Those among `marcherIds` that are locked: performers, props and equipment. */
export async function lockedItemMarcherIdsInTransaction(
    tx: DbTransaction,
    marcherIds: readonly number[],
): Promise<Set<number>> {
    if (marcherIds.length === 0) return new Set();
    const ids = [...new Set(marcherIds)];
    const rows = await tx
        .select({
            id: schema.marchers.id,
            type: schema.marchers.type,
            performerLocked: schema.marchers.locked,
            itemLocked: schema.items.locked,
        })
        .from(schema.marchers)
        .leftJoin(schema.items, eq(schema.items.marcher_id, schema.marchers.id))
        .where(inArray(schema.marchers.id, ids))
        .all();
    return new Set(
        rows
            .filter((r) =>
                r.type === "item" ? r.itemLocked === true : r.performerLocked,
            )
            .map((r) => r.id),
    );
}

/** A canvas edit's moves without the locked marchers' and items' */
export async function withoutLockedMovesInTransaction<
    M extends { marcherId: number },
>(tx: DbTransaction, moves: readonly M[]): Promise<M[]> {
    const locked = await lockedItemMarcherIdsInTransaction(
        tx,
        moves.map((m) => m.marcherId),
    );
    return locked.size === 0
        ? [...moves]
        : moves.filter((m) => !locked.has(m.marcherId));
}

/** Locks or unlocks `marcherIds`, performers, props and equipment alike, in one undo step. */
export async function setLocked({
    db,
    marcherIds,
    locked,
}: {
    db: DbConnection;
    marcherIds: readonly number[];
    locked: boolean;
}): Promise<void> {
    if (marcherIds.length === 0) return;
    const ids = [...new Set(marcherIds)];
    await transactionWithHistory(db, "setLocked", async (tx) => {
        await tx
            .update(schema.marchers)
            .set({ locked })
            .where(
                and(
                    inArray(schema.marchers.id, ids),
                    ne(schema.marchers.type, "item"),
                    eq(schema.marchers.locked, !locked),
                ),
            );
        await tx
            .update(schema.items)
            .set({ locked })
            .where(
                and(
                    inArray(schema.items.marcher_id, ids),
                    eq(schema.items.locked, !locked),
                ),
            );
    });
}
