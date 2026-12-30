/**
 * How the show's groups look in the 3D View (`view3d_looks`, ADR 0010
 * amendment 2026-12-22): one row, made on the first change.
 */
import { eq } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import {
    changeGroupLooksJson,
    groupLooksChangeSchema,
    parseGroupLooksJson,
    type GroupLooks,
} from "@/view3d/core/marchers/groupLooks";

const table = schema.view3d_looks;
const ROW_ID = 1;

const storedJson = async (db: DbConnection | DbTransaction) =>
    (await db.select().from(table).where(eq(table.id, ROW_ID)).get())
        ?.json_data;

/** The show's looks; empty when it has picked none. Never writes. */
export const getGroupLooks = async ({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<GroupLooks> => parseGroupLooksJson(await storedJson(db));

/**
 * Stores a `GroupLooksChange` on top of what is stored now, as one undoable
 * history group. Throws a ZodError if it is invalid.
 */
export async function updateGroupLooks({
    db,
    change,
}: {
    db: DbConnection;
    change: unknown;
}): Promise<void> {
    const valid = groupLooksChangeSchema.parse(change);
    await transactionWithHistory(db, "updateGroupLooks", async (tx) => {
        const json_data = changeGroupLooksJson(await storedJson(tx), valid);
        await tx
            .insert(table)
            .values({ id: ROW_ID, json_data })
            .onConflictDoUpdate({ target: table.id, set: { json_data } })
            .run();
    });
}
