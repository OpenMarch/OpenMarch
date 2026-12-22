import { app, BrowserWindow, dialog, type WebContents } from "electron";
import Store from "electron-store";
import { randomUUID } from "node:crypto";
import * as fs from "fs";
import * as path from "path";
import { t } from "../i18n";
import {
    keepExportRunning,
    type ExportingWindow,
} from "./video-export-keep-awake";

const store = new Store();

type VideoExportSession = {
    fileHandle: fs.promises.FileHandle;
    filePath: string;
    /** Lets the computer sleep and the window slow down again */
    release: () => void;
};

/** The exporting window: kept running, and the export ends if its page goes away */
export type VideoExportSender = ExportingWindow &
    Pick<WebContents, "once" | "removeListener">;

/**
 * Streams an MP4 file to disk for the renderer's video export.
 *
 * The renderer encodes the video with MediaBunny and forwards byte chunks with
 * explicit positions (MP4 rewrites earlier byte ranges, e.g. for Fast Start),
 * so chunks are written positionally rather than appended.
 */
export class VideoExportService {
    private static sessions = new Map<string, VideoExportSession>();

    /**
     * Prompt the user for a save location and open a file handle for writing.
     *
     * @param fileExtension - The extension of the output file (e.g. "mp4")
     * @param sender - The window exporting. Until the export ends, the computer doesn't sleep
     * and the window runs at full speed in the background; if its page closes, reloads or
     * crashes first, the export ends and its partial file is deleted.
     * @returns Session id and chosen file path, or null if the user cancelled
     */
    public static async start(
        fileExtension: string,
        sender?: VideoExportSender,
    ): Promise<{ sessionId: string; filePath: string } | null> {
        // Close any orphaned handles from previous failed exports
        await this.cleanupAll(false);

        const sessionId = randomUUID();
        let filePath: string;

        if (
            process.env.PLAYWRIGHT_SESSION === "true" &&
            process.env.PLAYWRIGHT_VIDEO_EXPORT_PATH
        ) {
            filePath = process.env.PLAYWRIGHT_VIDEO_EXPORT_PATH;
        } else {
            const date = new Date().toISOString().split("T")[0];
            const win = BrowserWindow.getFocusedWindow();
            const currentFileName = win
                ? win
                      .getTitle()
                      .replace(/^OpenMarch - /, "")
                      .replace(/\.[^/.]+$/, "")
                : "untitled";
            const currentFilePath = store.get("databasePath") as string;
            const baseDir = currentFilePath
                ? path.dirname(currentFilePath)
                : app.getPath("documents");

            const result = await dialog.showSaveDialog({
                title: t("exportCoordinates.saveDialog.videoTitle"),
                defaultPath: path.join(
                    baseDir,
                    `${currentFileName}-${date}.${fileExtension}`,
                ),
                filters: [
                    {
                        name: t("fileDialog.filters.video"),
                        extensions: [fileExtension],
                    },
                ],
                properties: ["showOverwriteConfirmation", "createDirectory"],
            });

            if (result.canceled || !result.filePath) return null;
            filePath = result.filePath;
        }

        const fileHandle = await fs.promises.open(filePath, "w");
        this.sessions.set(sessionId, {
            fileHandle,
            filePath,
            release: sender ? this.holdSender(sessionId, sender) : () => {},
        });
        return { sessionId, filePath };
    }

    /**
     * Write a chunk of bytes at the given byte offset in the output file.
     */
    public static async writeChunk(
        sessionId: string,
        data: Uint8Array,
        position: number,
    ): Promise<void> {
        const session = this.sessions.get(sessionId);
        if (!session) {
            throw new Error("Invalid or expired video export session");
        }

        let bufferOffset = 0;
        let filePosition = position;

        while (bufferOffset < data.byteLength) {
            const { bytesWritten } = await session.fileHandle.write(
                data,
                bufferOffset,
                data.byteLength - bufferOffset,
                filePosition,
            );
            if (bytesWritten === 0) {
                throw new Error("Failed to write video export chunk");
            }
            bufferOffset += bytesWritten;
            filePosition += bytesWritten;
        }
    }

    /**
     * Close the output file. On failure or cancellation, the partial file is
     * deleted.
     *
     * @param success - Whether the export completed successfully
     * @returns The final file path on success, otherwise null
     */
    public static async end(
        sessionId: string,
        success: boolean,
    ): Promise<string | null> {
        const session = this.sessions.get(sessionId);
        if (!session) {
            throw new Error("Invalid or expired video export session");
        }

        const finalPath = session.filePath;
        await this.cleanupSession(sessionId, success);
        return success ? finalPath : null;
    }

    private static holdSender(
        sessionId: string,
        sender: VideoExportSender,
    ): () => void {
        const releaseKeepAwake = keepExportRunning(sender);
        const pageGone = () => void this.cleanupSession(sessionId, false);
        sender.once("destroyed", pageGone);
        sender.once("render-process-gone", pageGone);
        sender.once("did-navigate", pageGone);
        return () => {
            releaseKeepAwake();
            if (sender.isDestroyed()) return;
            sender.removeListener("destroyed", pageGone);
            sender.removeListener("render-process-gone", pageGone);
            sender.removeListener("did-navigate", pageGone);
        };
    }

    private static async cleanupSession(
        sessionId: string,
        keepFile: boolean,
    ): Promise<void> {
        const session = this.sessions.get(sessionId);
        if (!session) return;

        session.release();
        await session.fileHandle.close().catch(() => undefined);
        if (!keepFile) {
            await fs.promises.unlink(session.filePath).catch(() => undefined);
        }
        this.sessions.delete(sessionId);
    }

    private static async cleanupAll(keepFile: boolean): Promise<void> {
        await Promise.all(
            [...this.sessions.keys()].map((sessionId) =>
                this.cleanupSession(sessionId, keepFile),
            ),
        );
    }
}
