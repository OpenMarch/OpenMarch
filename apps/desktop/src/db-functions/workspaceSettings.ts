import { eq } from "drizzle-orm";
import * as z from "zod";
import { DbConnection, DbTransaction } from "./types";
import { editTransaction, withTimelineWriteLock } from "./history";
import { schema } from "@/global/database/db";
import { workspaceSettingsSchema } from "@/settings/workspaceSettings";

export type DatabaseWorkspaceSettings =
    typeof schema.workspace_settings.$inferSelect;

/**
 * Defines the editable fields of the workspace settings record.
 */
export interface ModifiedWorkspaceSettingsArgs {
    json_data?: string;
}

/**
 * Gets the workspace settings record from the database.
 * Since there's only ever one workspace settings record, this returns the single record or undefined.
 */
export async function getWorkspaceSettings({
    db,
}: {
    db: DbConnection;
}): Promise<DatabaseWorkspaceSettings | undefined> {
    // Initialize the workspace settings record if it doesn't exist
    await initializeWorkspaceSettings({ db });

    return await db.query.workspace_settings.findFirst();
}

/**
 * Updates the workspace settings record in the database.
 * Since there's only ever one workspace settings record, this updates the record with id = 1.
 * Note: This does NOT use history tracking (no undo/redo).
 */
export async function updateWorkspaceSettings({
    db,
    args,
}: {
    db: DbConnection;
    args: ModifiedWorkspaceSettingsArgs;
}): Promise<DatabaseWorkspaceSettings> {
    // Under the history lock: a settings write is its own transaction, and one started while an
    // edit's transaction is open (saving a new page length as pages are added, say) would fail
    return withTimelineWriteLock(async () => {
        // Initialize the workspace settings record if it doesn't exist
        await initializeWorkspaceSettingsUnderLock(db);

        return await editTransaction(db, async (tx: DbTransaction) => {
            await tx
                .update(schema.workspace_settings)
                .set({
                    ...args,
                    updated_at: new Date().toISOString(),
                })
                .where(eq(schema.workspace_settings.id, 1));

            const updatedSettings =
                await tx.query.workspace_settings.findFirst();
            if (!updatedSettings) {
                throw new Error(
                    "Workspace settings record not found after update",
                );
            }
            return updatedSettings;
        });
    });
}

/**
 * `initializeWorkspaceSettings` for a caller already inside `withTimelineWriteLock`, which would
 * wait for itself if it took the lock again.
 */
async function initializeWorkspaceSettingsUnderLock(
    db: DbConnection,
): Promise<DatabaseWorkspaceSettings> {
    const existingSettings = await db
        .select()
        .from(schema.workspace_settings)
        .get();
    if (existingSettings) return existingSettings;

    // Create the workspace settings record with default values
    const defaultSettings = workspaceSettingsSchema.parse({});
    // eslint-disable-next-line no-restricted-syntax -- every caller holds the write lock
    const [newSettings] = await db
        .insert(schema.workspace_settings)
        .values({
            id: 1,
            json_data: JSON.stringify(defaultSettings),
        })
        .returning();

    return newSettings;
}

/**
 * Initializes the workspace settings record if it doesn't exist.
 * This should be called during database setup/migration.
 */
export async function initializeWorkspaceSettings({
    db,
}: {
    db: DbConnection;
}): Promise<DatabaseWorkspaceSettings> {
    // Check if workspace settings record already exists
    const existingSettings = await db
        .select()
        .from(schema.workspace_settings)
        .get();
    if (existingSettings) {
        return existingSettings;
    }

    // Under the write lock: inside an open edit the new record would join it, and be lost if that
    // rolls back. Another first read may create it while this one waits, so it looks again
    return await withTimelineWriteLock(() =>
        initializeWorkspaceSettingsUnderLock(db),
    );
}

/**
 * Gets the workspace settings as parsed JSON data.
 */
export async function getWorkspaceSettingsJSON({
    db,
}: {
    db: DbConnection;
}): Promise<string> {
    const settings = await getWorkspaceSettings({ db });
    if (!settings) {
        throw new Error("Workspace settings not found");
    }
    return settings.json_data;
}

/**
 * Gets the workspace settings as parsed object.
 */
export async function getWorkspaceSettingsParsed({
    db,
}: {
    db: DbConnection;
}): Promise<z.infer<typeof workspaceSettingsSchema>> {
    const jsonData = await getWorkspaceSettingsJSON({ db });
    return workspaceSettingsSchema.parse(JSON.parse(jsonData));
}

/**
 * Updates the workspace settings JSON data.
 */
export async function updateWorkspaceSettingsJSON({
    db,
    jsonData,
}: {
    db: DbConnection;
    jsonData: string;
}): Promise<string> {
    // Validate the JSON data before storing
    try {
        const parsed = JSON.parse(jsonData);
        workspaceSettingsSchema.parse(parsed);
    } catch (error) {
        throw new Error(`Invalid workspace settings JSON: ${error}`);
    }

    await updateWorkspaceSettings({
        db,
        args: { json_data: jsonData },
    });

    return jsonData;
}

/**
 * Updates the workspace settings with a parsed object.
 */
export async function updateWorkspaceSettingsParsed({
    db,
    settings,
}: {
    db: DbConnection;
    settings: z.infer<typeof workspaceSettingsSchema>;
}): Promise<z.infer<typeof workspaceSettingsSchema>> {
    // Validate the settings object
    const validatedSettings = workspaceSettingsSchema.parse(settings);

    await updateWorkspaceSettings({
        db,
        args: { json_data: JSON.stringify(validatedSettings) },
    });

    return validatedSettings;
}
