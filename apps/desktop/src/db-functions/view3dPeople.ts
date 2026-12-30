/**
 * Looks picked by hand for single performers in the 3D View (ADR 0010
 * amendment 2026-12-22), a row a performer in `view3d_people`. A performer
 * with nothing picked has no row.
 */
import { eq } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import {
    parsePersonJson,
    patchPerson,
    peopleChangeSchema,
    type PersonPicks,
} from "@/view3d/core/marchers/person";

const table = schema.view3d_people;

/** Every performer's picks, by marcher ID; those with none are left out. */
export async function getPeople({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<Record<number, PersonPicks>> {
    const rows = await db.select().from(table).all();
    return Object.fromEntries(
        rows.map((row) => [row.marcher_id, parsePersonJson(row.json_data)]),
    );
}

/** The stored object as it is, with anything only a later build reads. */
function storedObject(json: string | undefined): object {
    try {
        return json ? (JSON.parse(json) as object) : {};
    } catch {
        return {};
    }
}

/**
 * The rows `change` writes, each with its new JSON, or null to delete it. One
 * for a performer who is gone from the show, or whose picks stay as they are,
 * is left out. Throws a ZodError if `change` is invalid.
 */
async function plannedWrites(
    db: DbConnection | DbTransaction,
    change: unknown,
): Promise<Map<number, string | null>> {
    const patches = peopleChangeSchema.parse(change);
    const inShow = new Set(
        (await db.select({ id: schema.marchers.id }).from(schema.marchers)).map(
            (row) => row.id,
        ),
    );
    const stored = new Map(
        (await db.select().from(table)).map((row) => [
            row.marcher_id,
            row.json_data,
        ]),
    );
    const writes = new Map<number, string | null>();
    for (const { marcherId, patch } of patches) {
        if (!inShow.has(marcherId)) continue;
        const before = stored.get(marcherId);
        const next = patchPerson(storedObject(before), patch);
        const after =
            Object.keys(next).length === 0 ? null : JSON.stringify(next);
        if (after !== (before ?? null)) writes.set(marcherId, after);
    }
    return writes;
}

export async function updatePeopleInTransaction({
    tx,
    change,
}: {
    tx: DbTransaction;
    change: unknown;
}): Promise<void> {
    for (const [marcher_id, json_data] of await plannedWrites(tx, change))
        if (json_data === null)
            await tx
                .delete(table)
                .where(eq(table.marcher_id, marcher_id))
                .run();
        else
            await tx
                .insert(table)
                .values({ marcher_id, json_data })
                .onConflictDoUpdate({
                    target: table.marcher_id,
                    set: { json_data },
                })
                .run();
}

/**
 * Applies a patch to each performer named, as one undoable history group. A
 * change that changes nothing adds no undo step.
 */
export async function updatePeople({
    db,
    change,
}: {
    db: DbConnection;
    change: unknown;
}): Promise<void> {
    if ((await plannedWrites(db, change)).size === 0) return;
    await transactionWithHistory(
        db,
        "updatePeople",
        async (tx) => await updatePeopleInTransaction({ tx, change }),
    );
}
