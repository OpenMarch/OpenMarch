/**
 * Change model: a prop takes another model in place, as equipment does (`updateItems` with a
 * model and footprint), in one undo step (ADR 0010 D-9, amendment 2026-12-11).
 *
 * Its `items.model` changes and each of its Outline changes is resized, so the model's height is
 * the old Outline's (model props scale uniformly only, ADR 0010 amendment 2026-11-15). A prop with
 * no height (a drawn or Floor prop) takes the model's own size. Everything else stays: its surface
 * (Floor, Platform or obstacle) and roll-out, which the person can change after; the item's id, so its
 * hidden and name settings and its place in the list; its drill, with its name, moves, holds,
 * cues, tags and shape membership; its color and lock; and each Outline change's count and
 * transition. One undo brings the old model and Outline back.
 */
import { eq, inArray } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { hasModelHeight, proportionalSize } from "@/showAssets/libraryModels";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { updateItemsInTransaction, type DatabaseItem } from "./items";

/** A model's real size, or an Outline's, in meters */
export interface Size3 {
    width: number;
    depth: number;
    height: number;
}

/** One prop's new model */
export interface PropModelChange {
    itemId: number;
    /** The `items.model` value of the model, such as `library:<id>@<version hash>` */
    model: string;
    /** The model's real size (its sidecar's `sizeM`) */
    sizeM: Size3;
}

/**
 * The smallest side an Outline's footprint gets from a model, in meters (1 cm). An Outline needs
 * some width and depth (`item_geometry_size_check`), and a flat model, such as an imported
 * standing plane, has none on one side.
 */
export const MIN_MODEL_SIDE_M = 0.01;

const side = (n: number) =>
    Number.isFinite(n) && n > MIN_MODEL_SIDE_M ? n : MIN_MODEL_SIDE_M;
const height = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/**
 * The size a model draws at in place of an Outline: as tall as the Outline, its footprint in the
 * model's proportions. The model's own size for an Outline with no height (a Floor prop) or a
 * model with none (a flat one). No footprint side is below {@link MIN_MODEL_SIDE_M}.
 */
export function modelOutlineSize(outline: Size3, sizeM: Size3): Size3 {
    const sized =
        hasModelHeight(sizeM) && hasModelHeight(outline)
            ? proportionalSize(sizeM, "height", outline.height)
            : null;
    const out = sized
        ? { width: sized.width, depth: sized.depth, height: outline.height }
        : sizeM;
    return {
        width: side(out.width),
        depth: side(out.depth),
        height: height(out.height),
    };
}

/**
 * Changes each prop's model in place (above). A prop already wearing the model is left as it is.
 * Throws for an item that isn't a prop or doesn't exist, so nothing changes.
 *
 * @returns the props, in the order asked
 */
export async function changePropsModelInTransaction({
    tx,
    changes,
}: {
    tx: DbTransaction;
    changes: readonly PropModelChange[];
}): Promise<DatabaseItem[]> {
    const out: DatabaseItem[] = [];
    for (const { itemId, model, sizeM } of changes) {
        const item = await tx
            .select()
            .from(schema.items)
            .where(eq(schema.items.id, itemId))
            .get();
        if (!item) throw new Error(`No item with id ${itemId}`);
        if (item.kind !== "prop")
            throw new Error("Only a prop's model changes here");
        if (item.model === model) {
            out.push(item);
            continue;
        }
        // The surface stays as it was, roll-out included; the person can change it after
        await updateItemsInTransaction({
            tx,
            modifiedItems: [{ itemId, model }],
        });
        const outline = await tx
            .select()
            .from(schema.item_geometry)
            .where(eq(schema.item_geometry.item_id, itemId))
            .all();
        // Each row in place, so undo restores the same rows
        for (const row of outline)
            await tx
                .update(schema.item_geometry)
                .set({
                    // A model draws in its own outline, as a placed one does
                    outline_type: "rectangle",
                    custom_outline: null,
                    ...modelOutlineSize(row, sizeM),
                })
                .where(eq(schema.item_geometry.id, row.id))
                .run();
        out.push({ ...item, model });
    }
    return out;
}

/** `changePropsModelInTransaction` as one undo step; none when nothing would change. */
export async function changePropsModel({
    db,
    changes,
}: {
    db: DbConnection;
    changes: readonly PropModelChange[];
}): Promise<DatabaseItem[]> {
    if (changes.length === 0) return [];
    // An edit that writes nothing isn't an undo step (`transactionWithHistory` refuses one)
    const current = await db
        .select()
        .from(schema.items)
        .where(
            inArray(
                schema.items.id,
                changes.map((c) => c.itemId),
            ),
        )
        .all();
    const byId = new Map(current.map((item) => [item.id, item]));
    if (
        changes.every(
            (c) =>
                byId.get(c.itemId)?.model === c.model &&
                byId.get(c.itemId)?.kind === "prop",
        )
    )
        return changes.map((c) => byId.get(c.itemId)!);
    return transactionWithHistory(db, "changePropsModel", (tx) =>
        changePropsModelInTransaction({ tx, changes }),
    );
}
