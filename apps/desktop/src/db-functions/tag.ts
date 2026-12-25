import { eq, inArray } from "drizzle-orm";
import {
    DbConnection,
    DbTransaction,
    transactionWithHistory,
} from "@/db-functions";
import { schema } from "@/global/database/db";
import {
    byTagAppearancePriority,
    type TagAppearanceIdsByPageId,
} from "@/services/appearance/tagAppearancePages";
import {
    AppearanceComponent,
    AppearanceComponentOptional,
    appearanceModelParsedToRawOptional,
    AppearanceComponentRaw,
    AppearanceComponentRawOptional,
    appearanceModelRawToParsed,
} from "@/entity-components/appearance";

// ============================================================================
// TAGS
// ============================================================================

/** How a tag is represented in the database */
export type DatabaseTag = typeof schema.tags.$inferSelect;

export const getTagName = (tag: { tag_id: number; name?: string | null }) =>
    tag.name != null && tag.name.trim().length > 0
        ? tag.name
        : `tag-${tag.tag_id}`;

export interface NewTagArgs {
    name?: string | null;
    description?: string | null;
    icon?: string | null;
    color_hex?: string | null;
}

export interface ModifiedTagArgs {
    id: number;
    name?: string | null;
    description?: string | null;
    icon?: string | null;
    color_hex?: string | null;
}

/**
 * Gets all tags from the database.
 */
export async function getTags({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<DatabaseTag[]> {
    const result = await db.query.tags.findMany();
    return result;
}

/**
 * Gets a single tag by ID.
 */
export async function getTagById({
    db,
    id,
}: {
    db: DbConnection | DbTransaction;
    id: number;
}): Promise<DatabaseTag | undefined> {
    const result = await db.query.tags.findFirst({
        where: eq(schema.tags.id, id),
    });
    return result;
}

export const createTags = async ({
    newTags,
    db,
}: {
    newTags: NewTagArgs[];
    db: DbConnection;
}): Promise<DatabaseTag[]> => {
    const transactionResult = await transactionWithHistory(
        db,
        "createTags",
        async (tx) => {
            return await _createTagsInTransaction({ newTags, tx });
        },
    );
    return transactionResult;
};

export const _createTagsInTransaction = async ({
    newTags,
    tx,
}: {
    newTags: NewTagArgs[];
    tx: DbTransaction;
}): Promise<DatabaseTag[]> => {
    const createdTags = await tx
        .insert(schema.tags)
        .values(newTags)
        .returning();

    return createdTags;
};

export const updateTagsInTransaction = async ({
    modifiedTags,
    tx,
}: {
    modifiedTags: ModifiedTagArgs[];
    tx: DbTransaction;
}): Promise<DatabaseTag[]> => {
    const updatedTags: DatabaseTag[] = [];

    for (const modifiedTag of modifiedTags) {
        const { id, ...updateData } = modifiedTag;
        const updatedTag = await tx
            .update(schema.tags)
            .set(updateData)
            .where(eq(schema.tags.id, id))
            .returning()
            .get();
        updatedTags.push(updatedTag);
    }

    return updatedTags;
};

export const deleteTagsInTransaction = async ({
    tagIds,
    tx,
}: {
    tagIds: Set<number>;
    tx: DbTransaction;
}): Promise<DatabaseTag[]> => {
    const deletedTags = await tx
        .delete(schema.tags)
        .where(inArray(schema.tags.id, Array.from(tagIds)))
        .returning();

    return deletedTags;
};

// ============================================================================
// TAG APPEARANCES
// ============================================================================

/** How a tag appearance is represented in the database */
export interface TagAppearance extends AppearanceComponent {
    id: number;
    tag_id: number;
    start_page_id: number;
    priority: number;
    created_at: string;
    updated_at: string;
}

type DatabaseTagAppearance = typeof schema.tag_appearances.$inferSelect;

export const realDatabaseTagAppearanceToDatabaseTagAppearance = (
    item: DatabaseTagAppearance,
): TagAppearance => {
    return {
        ...item,
        ...appearanceModelRawToParsed(item),
    };
};

export interface NewTagAppearanceArgs extends Partial<AppearanceComponent> {
    tag_id: number;
    start_page_id: number;
    priority?: number;
}

interface RealNewTagAppearanceArgs extends Partial<AppearanceComponentRaw> {
    tag_id: number;
    start_page_id: number;
    priority?: number;
}

const newTagAppearanceArgsToRealNewTagAppearanceArgs = (
    args: NewTagAppearanceArgs,
): RealNewTagAppearanceArgs => {
    return {
        tag_id: args.tag_id,
        start_page_id: args.start_page_id,
        ...appearanceModelParsedToRawOptional({
            ...args,
            visible: true,
            label_visible: true,
        }),
    };
};

export interface ModifiedTagAppearanceArgs extends AppearanceComponentOptional {
    id: number;
    tag_id?: number;
    start_page_id?: number;
    priority?: number;
}

interface RealModifiedTagAppearanceArgs extends AppearanceComponentRawOptional {
    id: number;
    tag_id?: number;
    start_page_id?: number;
    priority?: number;
}

const modifiedTagAppearanceArgsToRealModifiedTagAppearanceArgs = (
    args: ModifiedTagAppearanceArgs,
): RealModifiedTagAppearanceArgs => {
    const result: RealModifiedTagAppearanceArgs = {
        id: args.id,
        ...appearanceModelParsedToRawOptional({
            ...args,
        }),
    };

    return result;
};

export {
    _calculateMapAllTagAppearanceIdsByPageId,
    type TagAppearanceIdsByPageId,
} from "@/services/appearance/tagAppearancePages";

/**
 * Gets all tag appearances from the database.
 */
export async function getTagAppearances({
    db,
}: {
    db: DbConnection;
}): Promise<TagAppearance[]> {
    const result = await db.query.tag_appearances.findMany();
    return result.map(realDatabaseTagAppearanceToDatabaseTagAppearance);
}

/**
 * Gets tag appearances by page ID.
 *
 * Note, you must provide the tag appearance IDs by page ID map.
 * This is because we only store the starting page ID of the tag appearance.
 */
export async function getResolvedTagAppearancesByPageId({
    db,
    pageId,
    tagAppearanceIdsByPageId,
}: {
    db: DbConnection;
    pageId: number;
    tagAppearanceIdsByPageId: TagAppearanceIdsByPageId;
}): Promise<TagAppearance[]> {
    const tagAppearanceIds = tagAppearanceIdsByPageId.get(pageId);
    if (!tagAppearanceIds) {
        console.debug(
            `No tag appearance IDs found for page ID ${pageId}. This should never happen.`,
        );
        return [];
    }
    const result = await db.query.tag_appearances.findMany({
        where: inArray(schema.tag_appearances.id, Array.from(tagAppearanceIds)),
    });
    return result.map(realDatabaseTagAppearanceToDatabaseTagAppearance);
}

export async function getTagAppearancesByStartPageId({
    db,
    pageId,
}: {
    db: DbConnection;
    pageId: number;
}): Promise<TagAppearance[]> {
    const result = await db.query.tag_appearances.findMany({
        where: eq(schema.tag_appearances.start_page_id, pageId),
    });
    return result.map(realDatabaseTagAppearanceToDatabaseTagAppearance);
}

/**
 * Creates new tag appearances in the database.
 */
export async function createTagAppearances({
    newItems,
    db,
}: {
    newItems: NewTagAppearanceArgs[];
    db: DbConnection;
}): Promise<TagAppearance[]> {
    if (newItems.length === 0) {
        console.warn("No new tag appearances to create");
        return [];
    }

    const transactionResult = await transactionWithHistory(
        db,
        "createTagAppearances",
        async (tx) => {
            return await createTagAppearancesInTransaction({
                newItems,
                tx,
            });
        },
    );
    return transactionResult;
}

export const createTagAppearancesInTransaction = async ({
    newItems,
    tx,
}: {
    newItems: NewTagAppearanceArgs[];
    tx: DbTransaction;
}): Promise<TagAppearance[]> => {
    const createdItems = await tx
        .insert(schema.tag_appearances)
        .values(newItems.map(newTagAppearanceArgsToRealNewTagAppearanceArgs))
        .returning();

    return createdItems.map(realDatabaseTagAppearanceToDatabaseTagAppearance);
};

/**
 * Starts a tag appearance on `pageId` that looks as `appearanceId` does, which holds there from an
 * earlier page. Nothing is drawn differently until it's edited.
 *
 * Of two equal priorities the newer appearance is drawn, and this one is the newest. So it goes one
 * down, with `appearanceId` and every appearance drawn under it, which keeps them all in the same
 * order. None goes up: one added or dragged to the top later has to be drawn over them.
 */
export async function carryTagAppearance({
    db,
    appearanceId,
    pageId,
}: {
    db: DbConnection;
    appearanceId: number;
    pageId: number;
}): Promise<TagAppearance> {
    return await transactionWithHistory(
        db,
        "carryTagAppearance",
        async (tx) => {
            const all = await tx.query.tag_appearances.findMany();
            const carried = all.find((a) => a.id === appearanceId);
            if (!carried)
                throw new Error(`No tag appearance with id ${appearanceId}`);
            for (const other of all)
                if (byTagAppearancePriority(other, carried) >= 0)
                    await tx
                        .update(schema.tag_appearances)
                        .set({ priority: other.priority - 1 })
                        .where(eq(schema.tag_appearances.id, other.id));
            const {
                id: _id,
                created_at: _createdAt,
                updated_at: _updatedAt,
                ...look
            } = carried;
            const created = await tx
                .insert(schema.tag_appearances)
                .values({
                    ...look,
                    start_page_id: pageId,
                    priority: carried.priority - 1,
                })
                .returning()
                .get();
            return realDatabaseTagAppearanceToDatabaseTagAppearance(created);
        },
    );
}

/**
 * Updates existing tag appearances in the database.
 */
export async function updateTagAppearances({
    db,
    modifiedItems,
}: {
    db: DbConnection;
    modifiedItems: ModifiedTagAppearanceArgs[];
}): Promise<TagAppearance[]> {
    const transactionResult = await transactionWithHistory(
        db,
        "updateTagAppearances",
        async (tx) => {
            return await updateTagAppearancesInTransaction({
                modifiedItems,
                tx,
            });
        },
    );
    return transactionResult;
}

export const updateTagAppearancesInTransaction = async ({
    modifiedItems,
    tx,
}: {
    modifiedItems: ModifiedTagAppearanceArgs[];
    tx: DbTransaction;
}): Promise<TagAppearance[]> => {
    const updatedItems: TagAppearance[] = [];
    const realModifiedItems = modifiedItems.map(
        modifiedTagAppearanceArgsToRealModifiedTagAppearanceArgs,
    );

    for (const modifiedItem of realModifiedItems) {
        const { id, ...updateData } = modifiedItem;
        const updatedItem = await tx
            .update(schema.tag_appearances)
            .set(updateData)
            .where(eq(schema.tag_appearances.id, id))
            .returning()
            .get();
        updatedItems.push(
            realDatabaseTagAppearanceToDatabaseTagAppearance(updatedItem),
        );
    }

    return updatedItems;
};

/**
 * Deletes tag appearances from the database.
 */
export async function deleteTagAppearances({
    itemIds,
    db,
}: {
    itemIds: Set<number>;
    db: DbConnection;
}): Promise<TagAppearance[]> {
    if (itemIds.size === 0) return [];

    const response = await transactionWithHistory(
        db,
        "deleteTagAppearances",
        async (tx) => {
            return await deleteTagAppearancesInTransaction({
                itemIds,
                tx,
            });
        },
    );
    return response;
}

const deleteTagAppearancesInTransaction = async ({
    itemIds,
    tx,
}: {
    itemIds: Set<number>;
    tx: DbTransaction;
}): Promise<TagAppearance[]> => {
    const deletedItems = await tx
        .delete(schema.tag_appearances)
        .where(inArray(schema.tag_appearances.id, Array.from(itemIds)))
        .returning();

    return deletedItems.map(realDatabaseTagAppearanceToDatabaseTagAppearance);
};

// ============================================================================
// MARCHER TAGS
// ============================================================================

/** How a marcher_tag is represented in the database */
export type DatabaseMarcherTag = typeof schema.marcher_tags.$inferSelect;

export interface NewMarcherTagArgs {
    marcher_id: number;
    tag_id: number;
}

export interface ModifiedMarcherTagArgs {
    id: number;
    marcher_id?: number;
    tag_id?: number;
}

/**
 * Gets all marcher_tags from the database.
 */
export async function getMarcherTags({
    db,
}: {
    db: DbConnection;
}): Promise<DatabaseMarcherTag[]> {
    const result = await db.query.marcher_tags.findMany();
    return result;
}

/** Map<tag_id, Array<marcher_id>> */
export type MarcherIdsByTagId = Map<number, Array<number>>;

/**
 * Gets a map of all marcher_ids by tag_id.
 *
 * ```typescript
 * {
 *     tag_id: [marcher_id, marcher_id, ...],
 *     tag_id: [marcher_id, marcher_id, ...],
 *     ...
 * }
 * ```
 *
 * @param db The database connection
 * @returns A map of tag_id to an array of marcher_ids that have that tag
 */
export async function getMarcherIdsByTagIdMap({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<MarcherIdsByTagId> {
    const allTagIds = await db.query.tags.findMany({
        columns: {
            id: true,
        },
    });
    const output: MarcherIdsByTagId = new Map();

    // Initialize the map with empty arrays for each tag_id
    for (const { id: tagId } of allTagIds) output.set(tagId, []);

    const allMarcherTags = await db.query.marcher_tags.findMany({
        columns: {
            tag_id: true,
            marcher_id: true,
        },
    });

    for (const { tag_id, marcher_id } of allMarcherTags) {
        const arr = output.get(tag_id);
        if (!arr) {
            console.error(
                `Tag ID ${tag_id} not found in output map. This should never happen.`,
            );
            continue;
        }
        arr.push(marcher_id);
    }

    return output;
}

export async function createNewTagFromMarcherIds({
    marcherIds,
    tagName,
    db,
}: {
    marcherIds: Set<number>;
    tagName: string | null;
    db: DbConnection;
}): Promise<{
    newTag: DatabaseTag;
    newMarcherTags: DatabaseMarcherTag[];
} | void> {
    if (marcherIds.size === 0) {
        console.warn("No new marcher_tags to create");
        return;
    }

    const transactionResult = await transactionWithHistory(
        db,
        "createMarcherTags",
        async (tx) => {
            const newTag = await _createTagsInTransaction({
                newTags: [{ name: tagName }],
                tx,
            });
            const newMarcherTags = await _createMarcherTagsInTransaction({
                newMarcherTags: Array.from(marcherIds).map((marcherId) => ({
                    marcher_id: marcherId,
                    tag_id: newTag[0].id,
                })),
                tx,
            });
            return { newTag: newTag[0], newMarcherTags };
        },
    );
    return transactionResult;
}

/**
 * Creates new marcher_tags in the database, leaving out marchers who already have the tag.
 */
export async function createMarcherTags({
    newMarcherTags,
    db,
}: {
    newMarcherTags: NewMarcherTagArgs[];
    db: DbConnection;
}): Promise<DatabaseMarcherTag[]> {
    if (newMarcherTags.length === 0) {
        console.warn("No new marcher_tags to create");
        return [];
    }
    const tagged = await db.query.marcher_tags.findMany({
        where: inArray(schema.marcher_tags.tag_id, [
            ...new Set(newMarcherTags.map((t) => t.tag_id)),
        ]),
    });
    const key = (t: { tag_id: number; marcher_id: number }) =>
        `${t.tag_id}:${t.marcher_id}`;
    const taggedKeys = new Set(tagged.map(key));
    const missing = newMarcherTags.filter((t) => !taggedKeys.has(key(t)));
    // An edit that changes nothing is refused
    if (missing.length === 0) return [];

    const transactionResult = await transactionWithHistory(
        db,
        "createMarcherTags",
        async (tx) => {
            return await _createMarcherTagsInTransaction({
                newMarcherTags: missing,
                tx,
            });
        },
    );
    return transactionResult;
}

export const _createMarcherTagsInTransaction = async ({
    newMarcherTags,
    tx,
}: {
    newMarcherTags: NewMarcherTagArgs[];
    tx: DbTransaction;
}): Promise<DatabaseMarcherTag[]> => {
    const createdMarcherTags = await tx
        .insert(schema.marcher_tags)
        .values(newMarcherTags)
        .returning();

    return createdMarcherTags;
};

/**
 * Updates existing marcher_tags in the database.
 */
export async function updateMarcherTags({
    db,
    modifiedMarcherTags,
}: {
    db: DbConnection;
    modifiedMarcherTags: ModifiedMarcherTagArgs[];
}): Promise<DatabaseMarcherTag[]> {
    const transactionResult = await transactionWithHistory(
        db,
        "updateMarcherTags",
        async (tx) => {
            return await _updateMarcherTagsInTransaction({
                modifiedMarcherTags,
                tx,
            });
        },
    );
    return transactionResult;
}

export const _updateMarcherTagsInTransaction = async ({
    modifiedMarcherTags,
    tx,
}: {
    modifiedMarcherTags: ModifiedMarcherTagArgs[];
    tx: DbTransaction;
}): Promise<DatabaseMarcherTag[]> => {
    const updatedMarcherTags: DatabaseMarcherTag[] = [];

    for (const modifiedMarcherTag of modifiedMarcherTags) {
        const { id, ...updateData } = modifiedMarcherTag;
        const updatedMarcherTag = await tx
            .update(schema.marcher_tags)
            .set(updateData)
            .where(eq(schema.marcher_tags.id, id))
            .returning()
            .get();
        updatedMarcherTags.push(updatedMarcherTag);
    }

    return updatedMarcherTags;
};

/**
 * The marcher_tags rows that take tag `tagId` off `marcherIds`: the Inspector's "Remove selected
 * from tag" and the `tag_marchers` agent command
 */
export const marcherTagIdsOf = (
    marcherTags: readonly Pick<
        DatabaseMarcherTag,
        "id" | "tag_id" | "marcher_id"
    >[],
    tagId: number,
    marcherIds: ReadonlySet<number>,
): number[] =>
    marcherTags
        .filter((mt) => mt.tag_id === tagId && marcherIds.has(mt.marcher_id))
        .map((mt) => mt.id);

/**
 * Deletes marcher_tags from the database.
 */
export async function deleteMarcherTags({
    marcherTagIds,
    db,
}: {
    marcherTagIds: Set<number>;
    db: DbConnection;
}): Promise<DatabaseMarcherTag[]> {
    if (marcherTagIds.size === 0) return [];

    const response = await transactionWithHistory(
        db,
        "deleteMarcherTags",
        async (tx) => {
            return await _deleteMarcherTagsInTransaction({
                marcherTagIds,
                tx,
            });
        },
    );
    return response;
}

export const _deleteMarcherTagsInTransaction = async ({
    marcherTagIds,
    tx,
}: {
    marcherTagIds: Set<number>;
    tx: DbTransaction;
}): Promise<DatabaseMarcherTag[]> => {
    const deletedMarcherTags = await tx
        .delete(schema.marcher_tags)
        .where(inArray(schema.marcher_tags.id, Array.from(marcherTagIds)))
        .returning();

    return deletedMarcherTags;
};
