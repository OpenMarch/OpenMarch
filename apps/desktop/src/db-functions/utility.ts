import { withTimelinePageRipple } from "./timelineRipple";
import { eq } from "drizzle-orm";
import { DbConnection, DbTransaction } from "./types";
import { schema } from "@/global/database/db";
import { transactionWithHistory, withTimelineWriteLock } from "./history";

export type DatabaseUtility = typeof schema.utility.$inferSelect;

/**
 * Defines the editable fields of the utility record.
 */
export interface ModifiedUtilityArgs {
    last_page_counts?: number;
}

/**
 * Gets the utility record from the database.
 * Since there's only ever one utility record, this returns the single record or undefined.
 */
export async function getUtility({
    db,
}: {
    db: DbConnection;
}): Promise<DatabaseUtility | undefined> {
    // Initialize the utility record if it doesn't exist
    await initializeUtility({ db });

    return await db.query.utility.findFirst();
}

/**
 * Updates the utility record within a transaction.
 * Since there's only ever one utility record, this updates the record with id = 0.
 * This function should be called from within an existing transaction.
 */
export async function updateUtilityInTransaction({
    tx,
    args,
}: {
    tx: DbTransaction;
    args: ModifiedUtilityArgs;
}): Promise<DatabaseUtility> {
    await tx
        .update(schema.utility)
        .set({
            ...args,
            updated_at: new Date().toISOString(),
        })
        .where(eq(schema.utility.id, 0));

    const updatedUtility = await tx.query.utility.findFirst();
    if (!updatedUtility) {
        throw new Error("Utility record not found after update");
    }
    return updatedUtility;
}

/**
 * Updates the utility record in the database.
 * Since there's only ever one utility record, this updates the record with id = 0.
 */
export async function updateUtility({
    db,
    args,
}: {
    db: DbConnection;
    args: ModifiedUtilityArgs;
}): Promise<DatabaseUtility> {
    // Initialize the utility record if it doesn't exist
    await initializeUtility({ db });

    return await transactionWithHistory(
        db,
        "updateUtility",
        async (tx: DbTransaction) =>
            await withTimelinePageRipple(tx, async () => {
                return await updateUtilityInTransaction({
                    tx,
                    args,
                });
            }),
    );
}

/**
 * Initializes the utility record if it doesn't exist.
 * This should be called during database setup/migration.
 */
export async function initializeUtility({
    db,
}: {
    db: DbConnection;
}): Promise<DatabaseUtility> {
    // Check if utility record already exists
    const existingUtility = await db.select().from(schema.utility).get();
    if (existingUtility) {
        return existingUtility;
    }

    // Create the utility record with default values. Under the write lock: inside an open edit it
    // would join it, and go when that rolls back or is undone
    return await withTimelineWriteLock(async () => {
        // Another first read may have created it while this one waited
        const created = await db.select().from(schema.utility).get();
        if (created) return created;
        const [newUtility] = await db
            .insert(schema.utility)
            .values({
                id: 0,
                last_page_counts: 8,
            })
            .returning();
        return newUtility;
    });
}
