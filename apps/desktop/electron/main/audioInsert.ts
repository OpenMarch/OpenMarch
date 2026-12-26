import { basename } from "path";
import type AudioFile from "../../src/global/classes/AudioFile";
import * as DatabaseServices from "../database/database.services";
import { t } from "./i18n";

export function audioInsertError(
    message: string,
): DatabaseServices.LegacyDatabaseResponse<AudioFile[]> {
    return { success: false, error: { message } };
}

/**
 * Stores a picked audio file in the show that was open when the dialog came up. Edits go on saving
 * while it's up, and macOS can open another show under it (a double-click in Finder).
 */
export async function insertPickedAudio({
    pick,
    read,
    waitMs,
}: {
    /** Asks for a file: its path, or null when the person cancels */
    pick: () => Promise<string | null>;
    read: (filePath: string) => Promise<Uint8Array>;
    /** How long to wait for an open edit to end */
    waitMs?: number;
}): Promise<DatabaseServices.AudioInsertResponse> {
    if (!DatabaseServices.databaseIsReady()) {
        console.error("insertPickedAudio: Database is not ready");
        return audioInsertError(t("audio.insert.noFileOpen"));
    }
    const forShow = DatabaseServices.getConnectionPath();

    try {
        const filePath = await pick();
        if (!filePath) return { success: false, cancelled: true };
        const data = await read(filePath);

        if (!DatabaseServices.databaseIsReady()) {
            console.error("insertPickedAudio: Database became unavailable");
            return audioInsertError(t("audio.insert.databaseUnavailable"));
        }
        const response = await DatabaseServices.insertAudioFileBetweenEdits(
            { data, path: filePath, nickname: basename(filePath) },
            forShow,
            waitMs,
        );
        if (typeof response === "string") {
            console.error(`insertPickedAudio: Not stored (${response})`);
            return audioInsertError(
                response === "editOpen"
                    ? t("audio.insert.editOpen")
                    : t("audio.insert.otherShow"),
            );
        }
        return response;
    } catch (error) {
        console.error("Error inserting audio file:", error);
        return audioInsertError(
            error instanceof Error ? error.message : String(error),
        );
    }
}
