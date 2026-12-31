/**
 * Writes an imported model to the show's asset store (fork #998). The editor is the show's only
 * writer (ADR 0010 D-4); the worker only returns bytes.
 *
 * The parts are hashed first, so the write gets a short transaction of its own under the write
 * lock, and an edit never waits for the hashing. It is outside undo history: the prop's
 * `items.model` reference is what an edit changes.
 */
import { editTransaction, withTimelineWriteLock } from "@/db-functions/history";
import {
    addShowAssetInTransaction,
    hashShowAsset,
    type NewShowAsset,
} from "@/db-functions/showAssets";
import type { DbConnection } from "@/db-functions/types";
import type { JsonObject } from "@/showAssets/hash";
import { showAssetRefValue, type ShowAssetRef } from "@/showAssets/ref";
import { MODEL_ASSET_KIND } from "./rules";
import { sidecarJson, type ImportedModel } from "./types";

export async function saveImportedModel({
    db,
    model,
}: {
    db: DbConnection;
    model: ImportedModel;
}): Promise<{
    ref: ShowAssetRef;
    /** False when the show already had this Version (a re-import) */
    added: boolean;
    /** `library:<id>@<version hash>`, for `items.model` */
    modelValue: string;
}> {
    const asset: NewShowAsset = {
        kind: MODEL_ASSET_KIND,
        name: model.name,
        parts: model.parts,
        sidecar: sidecarJson(model.sidecar),
        credits: model.credits as JsonObject,
    };
    const hashes = await hashShowAsset(asset);
    const { ref, added } = await withTimelineWriteLock(() =>
        editTransaction(db, (tx) =>
            addShowAssetInTransaction({ tx, asset, hashes }),
        ),
    );
    return { ref, added, modelValue: showAssetRefValue(ref) };
}
